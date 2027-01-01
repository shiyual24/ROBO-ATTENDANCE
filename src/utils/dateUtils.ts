import { CLUB_CONFIG } from '../config/clubConfig.ts';

const IST_TZ = CLUB_CONFIG.timezone;

/** Returns YYYY-MM-DD in India Standard Time (Asia/Kolkata) */
export function getTodayIsoDate(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: IST_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

/** Returns current 24h minutes since midnight in Asia/Kolkata */
export function getMinutesInIST(date: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: IST_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const m = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  return h * 60 + m;
}

/** Formats a Date/ISO timestamp as "12:56 PM" in Asia/Kolkata */
export function formatTimeIST(date: Date | string = new Date()): string {
  const dt = typeof date === 'string' ? new Date(date) : date;
  return new Intl.DateTimeFormat('en-US', {
    timeZone: IST_TZ,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(dt);
}

/** Returns current YYYY-MM in Asia/Kolkata */
export function getCurrentMonthKey(date: Date = new Date()): string {
  return getTodayIsoDate(date).slice(0, 7);
}

/** Converts YYYY-MM-DD to a local UTC-midnight Date safe for pure calendar arithmetic */
export function parseIsoDate(isoDate: string): Date {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
}

/** Formats YYYY-MM-DD as DD/MM/YY (matches Google Sheets main sheet format) */
export function formatSheetDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${(y ?? '').slice(-2)}`;
}

/** Formats YYYY-MM-DD as DD/MM/YYYY (for consolidated Excel export) */
export function formatSpreadsheetDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y}`;
}

export function formatDisplayDate(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return 'Not set';
  const dt = parseIsoDate(isoDate);
  return dt.toLocaleDateString('en-GB', {
    timeZone: 'UTC',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatLongDate(date: Date = new Date()): string {
  return date.toLocaleDateString('en-GB', {
    timeZone: IST_TZ,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export function formatShortChartDate(isoDate: string): string {
  const dt = parseIsoDate(isoDate);
  return dt.toLocaleDateString('en-GB', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
  });
}

export function formatDateTime(isoTimestamp: string): string {
  const dt = new Date(isoTimestamp);
  return dt.toLocaleString('en-GB', {
    timeZone: IST_TZ,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, 1));
  return dt.toLocaleDateString('en-GB', {
    timeZone: 'UTC',
    month: 'long',
    year: 'numeric',
  });
}

export function getTimeGreeting(date: Date = new Date()): string {
  const minutes = getMinutesInIST(date);
  const hour = Math.floor(minutes / 60);
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function formatTime24To12(hhmm: string): string {
  if (!hhmm || !/^\d{2}:\d{2}/.test(hhmm)) return 'Not set';
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr ?? '0');
  const m = Number(mStr ?? '0');
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${period}`;
}

export function addDays(isoDate: string, delta: number): string {
  const dt = parseIsoDate(isoDate);
  dt.setUTCDate(dt.getUTCDate() + delta);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Inclusive count of elapsed calendar days between startIso and endIso (0 if start > end). */
export function getElapsedCalendarDays(startIso: string, endIso: string): number {
  if (!startIso || !endIso || startIso > endIso) return 0;
  const startMs = parseIsoDate(startIso).getTime();
  const endMs = parseIsoDate(endIso).getTime();
  return Math.floor((endMs - startMs) / 86400000) + 1;
}

export function getDatesInRange(endIsoDate: string, days: number): string[] {
  const result: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    result.push(addDays(endIsoDate, -i));
  }
  return result;
}

export function getDatesInMonth(monthKey: string): string[] {
  const [y, m] = monthKey.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const dates: string[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    dates.push(`${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  }
  return dates;
}

export function getCalendarCells(year: number, monthIndex: number): Array<string | null> {
  const firstDay = new Date(Date.UTC(year, monthIndex, 1));
  // Monday-first grid (0 = Mon ... 6 = Sun)
  const leadingEmpty = (firstDay.getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const cells: Array<string | null> = [];
  for (let i = 0; i < leadingEmpty; i++) {
    cells.push(null);
  }
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push(
      `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    );
  }
  return cells;
}
