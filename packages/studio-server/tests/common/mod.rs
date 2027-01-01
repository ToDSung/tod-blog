use std::fs::{self, OpenOptions};
use std::os::windows::ffi::OsStrExt;
use std::os::windows::fs::OpenOptionsExt;
use std::os::windows::io::AsRawHandle;
use std::path::Path;
use std::ptr;

use windows_sys::Win32::Storage::FileSystem::{
    FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT,
};
use windows_sys::Win32::System::IO::DeviceIoControl;
use windows_sys::Win32::System::Ioctl::FSCTL_SET_REPARSE_POINT;
use windows_sys::Win32::System::SystemServices::IO_REPARSE_TAG_MOUNT_POINT;

/// Follows the mount point form of `REPARSE_DATA_BUFFER` in the Windows driver documentation.
pub fn create_junction(link: &Path, target: &Path) {
    fs::create_dir(link).unwrap();
    let directory = OpenOptions::new()
        .write(true)
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT)
        .open(link)
        .unwrap();

    let target: Vec<u16> = target.as_os_str().encode_wide().collect();
    let mut substitute_name: Vec<u16> = r"\??\".encode_utf16().collect();
    substitute_name.extend(target);
    let name_bytes = substitute_name.len() as u16 * 2;
    // The offset and length of both names, then the names, each with a final zero.
    let mut data = vec![0, name_bytes, name_bytes + 2, 0];
    data.extend(substitute_name);
    data.extend([0, 0]);

    let mut buffer = IO_REPARSE_TAG_MOUNT_POINT.to_le_bytes().to_vec();
    buffer.extend((data.len() as u16 * 2).to_le_bytes());
    buffer.extend([0, 0]);
    buffer.extend(data.iter().flat_map(|unit| unit.to_le_bytes()));

    let mut returned = 0;
    // SAFETY: the handle and the buffer stay valid for the whole call, which is not overlapped.
    let result = unsafe {
        DeviceIoControl(
            directory.as_raw_handle(),
            FSCTL_SET_REPARSE_POINT,
            buffer.as_ptr().cast(),
            buffer.len() as u32,
            ptr::null_mut(),
            0,
            &mut returned,
            ptr::null_mut(),
        )
    };
    assert_ne!(result, 0, "{}", std::io::Error::last_os_error());
    drop(directory);
    assert!(fs::symlink_metadata(link).unwrap().is_symlink());
}
