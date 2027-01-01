use std::io;
use std::os::windows::io::{AsRawHandle, OwnedHandle};
use std::os::windows::process::ExitStatusExt;
use std::process::ExitStatus;

use win32job::{ExtendedLimitInfo, Job};
use windows_sys::Win32::Foundation::{HANDLE, WAIT_OBJECT_0, WAIT_TIMEOUT};
use windows_sys::Win32::System::JobObjects::TerminateJobObject;
use windows_sys::Win32::System::Threading::{GetExitCodeProcess, WaitForSingleObject};

use super::spawn::spawn_in_job;
use super::venv::skip_launcher;
use super::{EngineCommand, EngineProcess};

const TERMINATED_EXIT_CODE: u32 = 1;

/// An engine in its own Job Object. Dropping it ends every process in the job.
pub struct JobProcess {
    process: OwnedHandle,
    job: Job,
}

impl JobProcess {
    pub fn start(mut command: EngineCommand) -> io::Result<Self> {
        skip_launcher(&mut command)?;
        let job = create_job()?;
        let program = command.program.clone();
        // The caller reads the code of the error, so the path goes to the log and not into the error.
        let process = spawn_in_job(command, &job)
            .inspect_err(|error| tracing::error!("cannot start {}: {error}", program.display()))?;
        Ok(Self { process, job })
    }
}

impl EngineProcess for JobProcess {
    fn terminate(&self) -> io::Result<()> {
        let job = self.job.handle() as HANDLE;
        // SAFETY: `self.job` keeps the handle open during the call.
        let succeeded = unsafe { TerminateJobObject(job, TERMINATED_EXIT_CODE) };
        if succeeded == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    }

    fn active_processes(&self) -> io::Result<u32> {
        let info = self.job.query_basic_and_io_accounting_info()?;
        Ok(info.active_processes)
    }

    fn contains(&self, process_id: u32) -> io::Result<bool> {
        let process_ids = self.job.query_process_id_list()?;
        Ok(process_ids.contains(&(process_id as usize)))
    }

    fn exit_status(&mut self) -> io::Result<Option<ExitStatus>> {
        let process = self.process.as_raw_handle();
        // SAFETY: `self.process` keeps the handle open during the call.
        match unsafe { WaitForSingleObject(process, 0) } {
            WAIT_OBJECT_0 => {}
            WAIT_TIMEOUT => return Ok(None),
            _ => return Err(io::Error::last_os_error()),
        }
        let mut code = 0;
        // SAFETY: `self.process` keeps the handle open, and `code` is valid.
        let succeeded = unsafe { GetExitCodeProcess(process, &mut code) };
        if succeeded == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(Some(ExitStatus::from_raw(code)))
    }
}

fn create_job() -> io::Result<Job> {
    let mut limits = ExtendedLimitInfo::new();
    limits.limit_kill_on_job_close();
    Ok(Job::create_with_limit_info(&limits)?)
}
