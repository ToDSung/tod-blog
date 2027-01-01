use std::fmt;

use windows_sys::Win32::Foundation::SYSTEMTIME;
use windows_sys::Win32::System::SystemInformation::{GetLocalTime, GetSystemTime};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Date {
    pub year: u16,
    pub month: u16,
    pub day: u16,
}

impl Date {
    pub(super) fn is_valid(self) -> bool {
        if !(1..=9999).contains(&self.year) || !(1..=12).contains(&self.month) {
            return false;
        }
        let first_day = Date { day: 1, ..self };
        let next_month = if self.month == 12 {
            Date {
                year: self.year + 1,
                month: 1,
                day: 1,
            }
        } else {
            Date {
                month: self.month + 1,
                ..first_day
            }
        };
        let days_in_month = next_month.days_since(first_day);
        (1..=days_in_month).contains(&i64::from(self.day))
    }

    pub(super) fn days_since(self, earlier: Date) -> i64 {
        self.day_number() - earlier.day_number()
    }

    /// Only the difference between two day numbers has a meaning.
    fn day_number(self) -> i64 {
        // Counting the year from March puts the leap day at its end.
        let (year, month) = if self.month > 2 {
            (i64::from(self.year), i64::from(self.month) - 3)
        } else {
            (i64::from(self.year) - 1, i64::from(self.month) + 9)
        };
        // 153 days in every five months from March on, see "days_from_civil" by Howard Hinnant.
        let days_before_month = (153 * month + 2) / 5;
        year * 365 + year / 4 - year / 100 + year / 400 + days_before_month + i64::from(self.day)
    }
}

impl fmt::Display for Date {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{:04}-{:02}-{:02}", self.year, self.month, self.day)
    }
}

/// Displayed in the RFC 3339 format, for example `2026-01-31T09:05:00+08:00`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LocalTime {
    pub date: Date,
    pub hour: u16,
    pub minute: u16,
    pub second: u16,
    pub utc_offset_minutes: i64,
}

impl LocalTime {
    pub fn now() -> Self {
        Self::now_with_millisecond().0
    }

    /// The millisecond is from 0 to 999.
    pub(super) fn now_with_millisecond() -> (Self, u16) {
        let mut utc = SYSTEMTIME::default();
        let mut local = SYSTEMTIME::default();
        // SAFETY: both pointers are valid for the duration of the calls.
        unsafe {
            GetSystemTime(&mut utc);
            GetLocalTime(&mut local);
        }

        // Rounding hides the moment that passes between the two calls.
        let offset_seconds = seconds(&local) - seconds(&utc);
        let time = Self {
            date: date(&local),
            hour: local.wHour,
            minute: local.wMinute,
            second: local.wSecond,
            utc_offset_minutes: (offset_seconds + 30).div_euclid(60),
        };
        (time, local.wMilliseconds)
    }

    /// For example `2026-01-31T09:05:00.042+08:00`.
    pub(super) fn to_string_with(self, millisecond: u16) -> String {
        format!("{}.{millisecond:03}{}", self.date_and_time(), self.offset())
    }

    fn date_and_time(self) -> String {
        format!(
            "{}T{:02}:{:02}:{:02}",
            self.date, self.hour, self.minute, self.second
        )
    }

    fn offset(self) -> String {
        let sign = if self.utc_offset_minutes < 0 {
            '-'
        } else {
            '+'
        };
        let offset = self.utc_offset_minutes.abs();
        format!("{sign}{:02}:{:02}", offset / 60, offset % 60)
    }
}

impl fmt::Display for LocalTime {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}{}", self.date_and_time(), self.offset())
    }
}

fn date(time: &SYSTEMTIME) -> Date {
    Date {
        year: time.wYear,
        month: time.wMonth,
        day: time.wDay,
    }
}

fn seconds(time: &SYSTEMTIME) -> i64 {
    let hours = date(time).day_number() * 24 + i64::from(time.wHour);
    let minutes = hours * 60 + i64::from(time.wMinute);
    minutes * 60 + i64::from(time.wSecond)
}

#[cfg(test)]
mod tests {
    use std::time::{SystemTime, UNIX_EPOCH};

    use super::*;

    fn day(year: u16, month: u16, day: u16) -> Date {
        Date { year, month, day }
    }

    #[test]
    fn days_are_counted_across_months_and_leap_years() {
        assert_eq!(day(2026, 3, 1).days_since(day(2026, 2, 28)), 1);
        assert_eq!(day(2028, 3, 1).days_since(day(2028, 2, 28)), 2);
        assert_eq!(day(2100, 3, 1).days_since(day(2100, 2, 28)), 1);
        assert_eq!(day(2027, 1, 1).days_since(day(2026, 12, 31)), 1);
        assert_eq!(day(2000, 1, 1).days_since(day(1970, 1, 1)), 10_957);
    }

    #[test]
    fn dates_that_do_not_exist_are_invalid() {
        assert!(day(2026, 12, 31).is_valid());
        assert!(day(9999, 12, 31).is_valid());
        assert!(day(2028, 2, 29).is_valid());
        for invalid in [
            day(2026, 2, 29),
            day(2026, 4, 31),
            day(2026, 13, 1),
            day(2026, 0, 1),
            day(2026, 1, 0),
            day(0, 1, 1),
            day(10_000, 1, 1),
            day(65_535, 12, 1),
        ] {
            assert!(!invalid.is_valid(), "{invalid}");
        }
    }

    #[test]
    fn display_contains_the_utc_offset() {
        let mut time = LocalTime {
            date: day(2026, 1, 31),
            hour: 9,
            minute: 5,
            second: 0,
            utc_offset_minutes: 480,
        };
        assert_eq!(time.to_string(), "2026-01-31T09:05:00+08:00");
        assert_eq!(time.to_string_with(42), "2026-01-31T09:05:00.042+08:00");

        time.utc_offset_minutes = -210;
        assert_eq!(time.to_string(), "2026-01-31T09:05:00-03:30");
    }

    #[test]
    fn now_minus_the_offset_is_the_time_in_utc() {
        let now = LocalTime::now();
        let unix_time = SystemTime::now().duration_since(UNIX_EPOCH).unwrap();

        let days = now.date.days_since(day(1970, 1, 1));
        let minutes = (days * 24 + i64::from(now.hour)) * 60 + i64::from(now.minute);
        let utc_seconds = (minutes - now.utc_offset_minutes) * 60 + i64::from(now.second);

        let difference = unix_time.as_secs() as i64 - utc_seconds;
        assert!((0..=5).contains(&difference), "{difference}");
    }
}
