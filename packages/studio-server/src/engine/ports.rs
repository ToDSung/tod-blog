use std::io;
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use std::ptr;
use std::slice;

use windows_sys::Win32::Foundation::{ERROR_INSUFFICIENT_BUFFER, INVALID_HANDLE_VALUE, NO_ERROR};
use windows_sys::Win32::NetworkManagement::IpHelper::{
    GetExtendedTcpTable, MIB_TCP6ROW_OWNER_PID, MIB_TCPROW_OWNER_PID, TCP_TABLE_OWNER_PID_LISTENER,
};
use windows_sys::Win32::Networking::WinSock::{AF_INET, AF_INET6};
use windows_sys::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS,
};

/// A program that listens on a port, on any IPv4 or IPv6 address.
#[derive(Debug, PartialEq)]
pub struct Listener {
    pub port: u16,
    pub process_id: u32,
}

pub fn listeners() -> io::Result<Vec<Listener>> {
    // SAFETY: Windows fills the IPv4 table with this row type.
    let ipv4_rows: Vec<MIB_TCPROW_OWNER_PID> = unsafe { listener_rows(AF_INET) }?;
    // SAFETY: Windows fills the IPv6 table with this row type.
    let ipv6_rows: Vec<MIB_TCP6ROW_OWNER_PID> = unsafe { listener_rows(AF_INET6) }?;

    Ok(listeners_in(&ipv4_rows, &ipv6_rows))
}

/// Keeps every address, because a listener on any of them can keep an engine from using the port.
fn listeners_in(
    ipv4_rows: &[MIB_TCPROW_OWNER_PID],
    ipv6_rows: &[MIB_TCP6ROW_OWNER_PID],
) -> Vec<Listener> {
    let ipv4 = ipv4_rows
        .iter()
        .map(|row| listener(row.dwLocalPort, row.dwOwningPid));
    let ipv6 = ipv6_rows
        .iter()
        .map(|row| listener(row.dwLocalPort, row.dwOwningPid));
    ipv4.chain(ipv6).collect()
}

fn listener(port_field: u32, process_id: u32) -> Listener {
    Listener {
        // The lower 16 bits hold the port in network byte order.
        port: u16::from_be(port_field as u16),
        process_id,
    }
}

/// # Safety
/// `Row` must be the row type of the listener table of `family`.
unsafe fn listener_rows<Row: Copy>(family: u16) -> io::Result<Vec<Row>> {
    let mut size = 0;
    let mut buffer: Vec<u32> = Vec::new();
    loop {
        // SAFETY: `size` is the size of `buffer` in bytes.
        let result = unsafe {
            GetExtendedTcpTable(
                buffer.as_mut_ptr().cast(),
                &mut size,
                0,
                family.into(),
                TCP_TABLE_OWNER_PID_LISTENER,
                0,
            )
        };
        match result {
            NO_ERROR => break,
            // The table can grow between two calls, so this can happen more than once.
            ERROR_INSUFFICIENT_BUFFER => {
                buffer = vec![0; size.div_ceil(4) as usize];
                size = (buffer.len() * 4) as u32;
            }
            error => return Err(io::Error::from_raw_os_error(error as i32)),
        }
    }
    let Some((&count, rows)) = buffer.split_first() else {
        return Ok(Vec::new());
    };
    // SAFETY: the first field is the number of rows after it, and every row consists of u32 fields.
    let rows = unsafe { slice::from_raw_parts(rows.as_ptr().cast::<Row>(), count as usize) };
    Ok(rows.to_vec())
}

/// Returns `None` when the process has ended.
pub fn process_name(process_id: u32) -> io::Result<Option<String>> {
    // SAFETY: the call takes no pointers.
    let handle = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) };
    if ptr::eq(handle, INVALID_HANDLE_VALUE) {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: the handle is valid and nothing else owns it.
    let snapshot = unsafe { OwnedHandle::from_raw_handle(handle) };

    let mut entry = PROCESSENTRY32W {
        dwSize: size_of::<PROCESSENTRY32W>() as u32,
        ..Default::default()
    };
    // SAFETY: the snapshot is open and `entry` has its size set.
    let mut found = unsafe { Process32FirstW(snapshot.as_raw_handle(), &mut entry) };
    while found != 0 {
        if entry.th32ProcessID == process_id {
            let name = entry.szExeFile.split(|&unit| unit == 0).next();
            return Ok(name.map(String::from_utf16_lossy));
        }
        // SAFETY: the snapshot is open and `entry` has its size set.
        found = unsafe { Process32NextW(snapshot.as_raw_handle(), &mut entry) };
    }
    Ok(None)
}

#[cfg(test)]
mod tests {
    use std::net::{Ipv4Addr, Ipv6Addr};

    use super::*;

    // Made-up rows, because a test that listens on these addresses would open a firewall dialog.
    #[test]
    fn listeners_on_every_address_are_found() {
        let ipv4_rows = [Ipv4Addr::UNSPECIFIED, Ipv4Addr::new(192, 0, 2, 1)].map(|address| {
            MIB_TCPROW_OWNER_PID {
                dwLocalAddr: u32::from_ne_bytes(address.octets()),
                dwLocalPort: 8188_u16.to_be().into(),
                dwOwningPid: 4,
                ..Default::default()
            }
        });
        let ipv6_rows =
            [Ipv6Addr::UNSPECIFIED, Ipv6Addr::LOCALHOST].map(|address| MIB_TCP6ROW_OWNER_PID {
                ucLocalAddr: address.octets(),
                dwLocalPort: 8080_u16.to_be().into(),
                dwOwningPid: 5,
                ..Default::default()
            });

        let found = listeners_in(&ipv4_rows, &ipv6_rows);

        let expected = [(8188, 4), (8188, 4), (8080, 5), (8080, 5)]
            .map(|(port, process_id)| Listener { port, process_id });
        assert_eq!(found, expected);
    }
}
