use std::collections::BTreeMap;
use std::ffi::{OsStr, OsString, c_void};
use std::fs::File;
use std::io;
use std::iter;
use std::os::windows::ffi::OsStrExt;
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use std::ptr;

use win32job::Job;
use windows_sys::Win32::Foundation::{HANDLE, HANDLE_FLAG_INHERIT, SetHandleInformation};
use windows_sys::Win32::System::Threading::{
    CREATE_NO_WINDOW, CREATE_UNICODE_ENVIRONMENT, CreateProcessW, DeleteProcThreadAttributeList,
    EXTENDED_STARTUPINFO_PRESENT, InitializeProcThreadAttributeList,
    PROC_THREAD_ATTRIBUTE_DESKTOP_APP_POLICY, PROC_THREAD_ATTRIBUTE_HANDLE_LIST,
    PROC_THREAD_ATTRIBUTE_JOB_LIST, PROCESS_INFORMATION, STARTF_USESTDHANDLES, STARTUPINFOEXW,
    UpdateProcThreadAttribute,
};

use super::EngineCommand;

/// `PROCESS_CREATION_DESKTOP_APP_BREAKAWAY_DISABLE_PROCESS_TREE` from the documentation of
/// `UpdateProcThreadAttribute`.
const KEEP_CHILDREN_OF_STORE_APPS: u32 = 2;

/// Creates the process inside the job. `std::process::Command` cannot do this in stable Rust.
pub fn spawn_in_job(command: EngineCommand, job: &Job) -> io::Result<OwnedHandle> {
    let program = wide(command.program.as_os_str())?;
    let mut command_line = command_line(command.program.as_os_str(), &command.arguments)?;
    let working_dir = wide(command.working_dir.as_os_str())?;
    let environment = environment_block(command.environment)?;
    let input = File::open("NUL")?;

    let job_handle = job.handle() as HANDLE;
    let inherited_handles = [input.as_raw_handle(), command.output.as_raw_handle()];
    for handle in inherited_handles {
        // SAFETY: `input` and `command.output` keep the handles open.
        let result =
            unsafe { SetHandleInformation(handle, HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT) };
        check(result)?;
    }

    let mut attributes = AttributeList::new(3)?;
    attributes.set(PROC_THREAD_ATTRIBUTE_JOB_LIST, &job_handle)?;
    attributes.set(PROC_THREAD_ATTRIBUTE_HANDLE_LIST, &inherited_handles)?;
    // A child of a program from the Microsoft Store leaves the job without this policy.
    attributes.set(
        PROC_THREAD_ATTRIBUTE_DESKTOP_APP_POLICY,
        &KEEP_CHILDREN_OF_STORE_APPS,
    )?;

    let mut startup = STARTUPINFOEXW::default();
    startup.StartupInfo.cb = size_of::<STARTUPINFOEXW>() as u32;
    startup.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
    startup.StartupInfo.hStdInput = input.as_raw_handle();
    startup.StartupInfo.hStdOutput = command.output.as_raw_handle();
    startup.StartupInfo.hStdError = command.output.as_raw_handle();
    startup.lpAttributeList = attributes.as_mut_ptr();
    let mut created = PROCESS_INFORMATION::default();
    // SAFETY: every pointer stays valid during the call, and every text ends with a zero.
    let result = unsafe {
        CreateProcessW(
            program.as_ptr(),
            command_line.as_mut_ptr(),
            ptr::null(),
            ptr::null(),
            1,
            // CREATE_NO_WINDOW also gives the engine its own console, so Ctrl+C does not reach it.
            EXTENDED_STARTUPINFO_PRESENT | CREATE_UNICODE_ENVIRONMENT | CREATE_NO_WINDOW,
            environment.as_ptr().cast(),
            working_dir.as_ptr(),
            (&raw const startup).cast(),
            &mut created,
        )
    };
    check(result)?;
    // SAFETY: both handles are valid and nothing else owns them.
    let (process, _thread) = unsafe {
        (
            OwnedHandle::from_raw_handle(created.hProcess),
            OwnedHandle::from_raw_handle(created.hThread),
        )
    };
    Ok(process)
}

struct AttributeList<'a> {
    // Windows keeps pointers in this memory, so it needs their alignment.
    memory: Vec<usize>,
    values: std::marker::PhantomData<&'a c_void>,
}

impl<'a> AttributeList<'a> {
    fn new(count: u32) -> io::Result<Self> {
        let mut size = 0;
        // SAFETY: without a list, the call only writes the needed size.
        unsafe { InitializeProcThreadAttributeList(ptr::null_mut(), count, 0, &mut size) };
        let mut memory = vec![0_usize; size.div_ceil(size_of::<usize>())];
        // SAFETY: `memory` has at least `size` bytes.
        let result = unsafe {
            InitializeProcThreadAttributeList(memory.as_mut_ptr().cast(), count, 0, &mut size)
        };
        check(result)?;
        Ok(Self {
            memory,
            values: std::marker::PhantomData,
        })
    }

    fn set<T>(&mut self, attribute: u32, value: &'a T) -> io::Result<()> {
        // SAFETY: the list is initialized, and `value` outlives it.
        let result = unsafe {
            UpdateProcThreadAttribute(
                self.as_mut_ptr(),
                0,
                attribute as usize,
                ptr::from_ref(value).cast(),
                size_of::<T>(),
                ptr::null_mut(),
                ptr::null(),
            )
        };
        check(result)
    }

    fn as_mut_ptr(&mut self) -> *mut c_void {
        self.memory.as_mut_ptr().cast()
    }
}

impl Drop for AttributeList<'_> {
    fn drop(&mut self) {
        // SAFETY: `new` initialized the list.
        unsafe { DeleteProcThreadAttributeList(self.as_mut_ptr()) };
    }
}

fn check(result: i32) -> io::Result<()> {
    if result == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

/// Ends with a zero.
fn wide(text: &OsStr) -> io::Result<Vec<u16>> {
    let mut units: Vec<u16> = text.encode_wide().collect();
    if units.contains(&0) {
        let message = "a program, folder, argument or variable contains a zero character";
        return Err(io::Error::new(io::ErrorKind::InvalidInput, message));
    }
    units.push(0);
    Ok(units)
}

/// Quotes by the rules of "Parsing C++ command-line arguments" in the Microsoft C++ documentation.
fn command_line(program: &OsStr, arguments: &[OsString]) -> io::Result<Vec<u16>> {
    let quote = u16::from(b'"');
    let backslash = u16::from(b'\\');

    let mut line = Vec::new();
    for part in iter::once(program).chain(arguments.iter().map(OsString::as_os_str)) {
        let mut units = wide(part)?;
        units.pop();
        line.push(quote);
        let mut backslashes = 0;
        for unit in units {
            if unit == quote {
                line.extend(iter::repeat_n(backslash, backslashes + 1));
            }
            backslashes = if unit == backslash {
                backslashes + 1
            } else {
                0
            };
            line.push(unit);
        }
        line.extend(iter::repeat_n(backslash, backslashes));
        line.push(quote);
        line.push(u16::from(b' '));
    }
    line.push(0);
    Ok(line)
}

/// The environment of the server with `additions`, as `name=value` texts that each end with a zero.
fn environment_block(additions: Vec<(OsString, OsString)>) -> io::Result<Vec<u16>> {
    // Windows ignores the case of names, and expects them in this order.
    let mut variables = BTreeMap::new();
    for (name, value) in std::env::vars_os().chain(additions) {
        variables.insert(name.to_ascii_uppercase(), (name, value));
    }

    let mut block = Vec::new();
    for (name, value) in variables.into_values() {
        let mut variable = name;
        variable.push("=");
        variable.push(value);
        block.extend(wide(&variable)?);
    }
    block.push(0);
    Ok(block)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn arguments_are_quoted() {
        let arguments = [
            "",
            "two words",
            r"C:\folder\",
            r#"say "hi""#,
            r#"slash\"quote"#,
        ];

        let line = command_line(OsStr::new("a.exe"), &arguments.map(OsString::from)).unwrap();

        let expected = r#""a.exe" "" "two words" "C:\folder\\" "say \"hi\"" "slash\\\"quote" "#;
        assert_eq!(String::from_utf16(&line).unwrap(), format!("{expected}\0"));
    }

    #[test]
    fn zero_characters_are_refused() {
        let addition = ("NAME".into(), "value\0OTHER=value".into());
        assert!(environment_block(vec![addition]).is_err());
    }

    #[test]
    fn additions_replace_variables_whatever_their_case() {
        let additions = vec![
            ("studio_case".into(), "old".into()),
            ("STUDIO_CASE".into(), "new".into()),
        ];
        let block = String::from_utf16(&environment_block(additions).unwrap()).unwrap();

        assert!(block.contains("\0STUDIO_CASE=new\0"), "{block}");
        assert!(!block.contains("=old\0"), "{block}");
        assert!(block.ends_with("\0\0"));
    }
}
