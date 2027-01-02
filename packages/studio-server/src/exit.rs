//! How the user ends the server, and whether that deletes the data (FR-9.10).

use std::io;

use tokio::signal::windows::{self, CtrlC, CtrlClose};
use windows_sys::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_SHUTTINGDOWN};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ExitReason {
    CtrlC,
    WindowClosed,
}

/// Notices Ctrl+C and the closing of the window from its creation on.
pub struct ExitSignals {
    ctrl_c: CtrlC,
    window_close: CtrlClose,
}

impl ExitSignals {
    pub fn listen() -> io::Result<Self> {
        Ok(Self {
            ctrl_c: windows::ctrl_c()?,
            window_close: windows::ctrl_close()?,
        })
    }

    pub async fn wait(&mut self) -> ExitReason {
        tokio::select! {
            _ = self.ctrl_c.recv() => ExitReason::CtrlC,
            _ = self.window_close.recv() => ExitReason::WindowClosed,
        }
    }
}

/// A logoff or a shutdown also closes the window, but then the user did not choose to end Studio.
pub fn clears_data(reason: ExitReason, is_session_ending: bool, clear_on_exit: bool) -> bool {
    match reason {
        ExitReason::CtrlC => clear_on_exit,
        ExitReason::WindowClosed => clear_on_exit && !is_session_ending,
    }
}

/// Whether Windows is logging the user off or shutting down.
pub fn is_session_ending() -> bool {
    // SAFETY: the function takes no pointer and has no precondition.
    unsafe { GetSystemMetrics(SM_SHUTTINGDOWN) != 0 }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_deliberate_end_with_the_setting_clears_the_data() {
        use ExitReason::{CtrlC, WindowClosed};
        for (reason, is_session_ending, clear_on_exit, expected) in [
            (CtrlC, false, true, true),
            (CtrlC, true, true, true),
            (WindowClosed, false, true, true),
            (WindowClosed, true, true, false),
            (CtrlC, false, false, false),
            (CtrlC, true, false, false),
            (WindowClosed, false, false, false),
            (WindowClosed, true, false, false),
        ] {
            let clears = clears_data(reason, is_session_ending, clear_on_exit);
            assert_eq!(clears, expected, "{reason:?} {is_session_ending}");
        }
    }

    #[test]
    fn session_is_not_ending_during_a_test() {
        assert!(!is_session_ending());
    }
}
