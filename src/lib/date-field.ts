/**
 * Calendar maths and Thai text for `DateField` (TASK-0391). Every value is a `YYYY-MM-DD` calendar
 * date, the same string a native date input gives, read and built in local time so it never moves
 * by a day across time zones.
 */

import { formatThaiDate } from './date-format';

export const TH_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
export const TH_MONTHS_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
export const TH_WEEKDAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
export const TH_WEEKDAYS_SHORT = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];

/** Years are Buddhist era from here up; below it a 4-digit year is read as Christian era. */
const BE_FROM = 2400;
const BE_OFFSET = 543;
/** Christian-era years a typed date may land in (พ.ศ. 2443–2742); anything else is a typo. */
const YEAR_MIN = 1900;
const YEAR_MAX = 2199;
/** The first and last day the field can hold, by typing or from the calendar. */
export const DATE_FIELD_MIN = `${YEAR_MIN}-01-01`;
export const DATE_FIELD_MAX = `${YEAR_MAX}-12-31`;

/** A caller's `min`/`max` narrowed to the field's own range, so the calendar never offers a day typing rejects. */
export function boundRange(min?: string, max?: string): { min: string; max: string } {
  return {
    min: min && min > DATE_FIELD_MIN ? min : DATE_FIELD_MIN,
    max: max && max < DATE_FIELD_MAX ? max : DATE_FIELD_MAX,
  };
}

const pad = (value: number) => String(value).padStart(2, '0');

/** The calendar date of a `YYYY-MM-DD` string, or null when it is not a real date. */
export function isoToDate(iso: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  return realDate(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

export function dateToIso(date: Date): string {
  return `${String(date.getFullYear()).padStart(4, '0')}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function realDate(year: number, month: number, day: number): Date | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  const date = new Date(year, month, day);
  date.setFullYear(year);
  return date.getFullYear() === year && date.getMonth() === month && date.getDate() === day ? date : null;
}

/**
 * "7 ธ.ค. 2569", the app's `formatThaiDate`; empty for a missing or unreadable value. A real date outside
 * the field's range (bad stored data) is shown as its `YYYY-MM-DD` text, since `Date` and Intl would show
 * another day for it.
 */
export function formatDateField(iso: string): string {
  if (!isoToDate(iso)) return '';
  if (iso < DATE_FIELD_MIN || iso > DATE_FIELD_MAX) return iso;
  return formatThaiDate(iso, { fallback: '' });
}

/** "วันจันทร์ 7 ธันวาคม 2569", the name a day button is read out by. */
export function formatDateLong(iso: string): string {
  const date = isoToDate(iso);
  return date
    ? `วัน${TH_WEEKDAYS[date.getDay()]} ${date.getDate()} ${TH_MONTHS[date.getMonth()]} ${date.getFullYear() + BE_OFFSET}`
    : '';
}

/** The Christian-era year of a typed year, or NaN when it is outside `YEAR_MIN`..`YEAR_MAX`. */
function toChristianYear(year: number, digits: number): number {
  const christian = digits <= 2 ? 2500 + year - BE_OFFSET : year >= BE_FROM ? year - BE_OFFSET : year;
  return christian >= YEAR_MIN && christian <= YEAR_MAX ? christian : Number.NaN;
}

function monthFromName(name: string): number {
  const plain = name.replace(/\s+/g, '');
  const index = TH_MONTHS.indexOf(plain);
  if (index >= 0) return index;
  const short = TH_MONTHS_SHORT.findIndex((month) => month === plain || month.replace(/\./g, '') === plain.replace(/\./g, ''));
  return short;
}

/**
 * Reads what a person typed: `7/12/2569`, `7-12-2569`, `7.12.69`, `7/12/2026` or the field's own
 * "7 ธ.ค. 2569" / "7 ธันวาคม 2569". A 2-digit year is Buddhist era (25xx). Returns `YYYY-MM-DD`,
 * or null for text that is not one whole real date.
 */
export function parseDateText(text: string): string | null {
  const value = text.trim();
  const numeric = /^(\d{1,2})\s*[/\-.\s]\s*(\d{1,2})\s*[/\-.\s]\s*(\d{2}|\d{4})$/.exec(value);
  if (numeric) {
    const date = realDate(toChristianYear(Number(numeric[3]), numeric[3].length), Number(numeric[2]) - 1, Number(numeric[1]));
    return date ? dateToIso(date) : null;
  }
  const named = /^(\d{1,2})\s+([ก-๙.\s]+?)\s+(\d{2}|\d{4})$/.exec(value);
  if (named) {
    const month = monthFromName(named[2]);
    if (month < 0) return null;
    const date = realDate(toChristianYear(Number(named[3]), named[3].length), month, Number(named[1]));
    return date ? dateToIso(date) : null;
  }
  return null;
}

export const invalidDateMessage = (text: string) => `ไม่พบวันที่ “${text}” ลองพิมพ์ใหม่ เช่น 7/12/2569`;

/** Why a date is outside `min`/`max` (either may be empty), or null when it is inside. */
export function rangeMessage(iso: string, min?: string, max?: string): string | null {
  const below = !!min && iso < min;
  const above = !!max && iso > max;
  if (!below && !above) return null;
  if (min && max) return `เลือกได้ตั้งแต่ ${formatDateField(min)} ถึง ${formatDateField(max)}`;
  if (min) return `วันที่ต้องไม่ก่อน ${formatDateField(min)}`;
  return `วันที่ต้องไม่หลัง ${formatDateField(max as string)}`;
}

export const inRange = (iso: string, min?: string, max?: string) => rangeMessage(iso, min, max) === null;

/** `iso` moved into `min`..`max`. */
export function clampIso(iso: string, min?: string, max?: string): string {
  if (min && iso < min) return min;
  if (max && iso > max) return max;
  return iso;
}

export function addDays(iso: string, days: number): string {
  const date = isoToDate(iso);
  if (!date) return iso;
  return dateToIso(new Date(date.getFullYear(), date.getMonth(), date.getDate() + days));
}

/** Same day `months` later, or the month's last day when it has fewer (31 ม.ค. + 1 → 28/29 ก.พ.). */
export function addMonths(iso: string, months: number): string {
  const date = isoToDate(iso);
  if (!date) return iso;
  const first = new Date(date.getFullYear(), date.getMonth() + months, 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return dateToIso(new Date(first.getFullYear(), first.getMonth(), Math.min(date.getDate(), last)));
}

/** The 42 days (6 weeks, Sunday first) shown for a month; `month` is 0-11. */
export function monthGrid(year: number, month: number): string[] {
  const first = new Date(year, month, 1);
  const start = 1 - first.getDay();
  return Array.from({ length: 42 }, (_, index) => dateToIso(new Date(year, month, start + index)));
}

/**
 * Where a key moves the focused day in the grid, kept inside `min`/`max`; null for any other key.
 * Arrows ±1/±7 days, Home/End the week's Sunday/Saturday, PageUp/PageDown ±1 month (±1 year with Shift).
 */
export function moveByKey(iso: string, key: string, shiftKey: boolean, min?: string, max?: string): string | null {
  const date = isoToDate(iso);
  if (!date) return null;
  let next: string;
  switch (key) {
    case 'ArrowLeft': next = addDays(iso, -1); break;
    case 'ArrowRight': next = addDays(iso, 1); break;
    case 'ArrowUp': next = addDays(iso, -7); break;
    case 'ArrowDown': next = addDays(iso, 7); break;
    case 'Home': next = addDays(iso, -date.getDay()); break;
    case 'End': next = addDays(iso, 6 - date.getDay()); break;
    case 'PageUp': next = addMonths(iso, shiftKey ? -12 : -1); break;
    case 'PageDown': next = addMonths(iso, shiftKey ? 12 : 1); break;
    default: return null;
  }
  return clampIso(next, min, max);
}
