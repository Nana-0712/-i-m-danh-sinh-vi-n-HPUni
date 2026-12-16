/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Các hàm sắp xếp dùng chung.
 *  - naturalCompare: so sánh chuỗi theo kiểu "tự nhiên" (số so như số): "CNTT 2" < "CNTT 10".
 *  - compareVietnameseName: so họ tên theo cách xếp danh sách của Việt Nam (theo TÊN trước, rồi họ đệm).
 */

const collator = new Intl.Collator('vi', { numeric: true, sensitivity: 'base' });

export const naturalCompare = (a?: string | number | null, b?: string | number | null): number =>
  collator.compare(String(a ?? '').trim(), String(b ?? '').trim());

/** "Nguyễn Văn An" -> ["An", "Nguyễn Văn"] */
const splitName = (fullName?: string) => {
  const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
  const given = parts.pop() || '';
  return [given, parts.join(' ')];
};

/** Xếp theo tên (chữ cuối), trùng tên thì xếp theo họ đệm. */
export const compareVietnameseName = (a?: string, b?: string): number => {
  const [ga, ra] = splitName(a);
  const [gb, rb] = splitName(b);
  return naturalCompare(ga, gb) || naturalCompare(ra, rb);
};

export type PersonSortMode = 'NAME_ASC' | 'NAME_DESC' | 'ID_ASC' | 'ID_DESC';

export const PERSON_SORT_OPTIONS: { value: PersonSortMode; label: string }[] = [
  { value: 'NAME_ASC', label: 'Họ tên A → Z' },
  { value: 'NAME_DESC', label: 'Họ tên Z → A' },
  { value: 'ID_ASC', label: 'Mã thấp → cao' },
  { value: 'ID_DESC', label: 'Mã cao → thấp' },
];

/** Sắp xếp danh sách người (sinh viên / giảng viên) theo chế độ đã chọn. Không làm thay đổi mảng gốc. */
export function sortPeople<T extends { id: string; name?: string }>(list: T[], mode: PersonSortMode): T[] {
  const out = [...list];
  out.sort((x, y) => {
    switch (mode) {
      case 'NAME_DESC':
        return compareVietnameseName(y.name, x.name) || naturalCompare(y.id, x.id);
      case 'ID_ASC':
        return naturalCompare(x.id, y.id);
      case 'ID_DESC':
        return naturalCompare(y.id, x.id);
      case 'NAME_ASC':
      default:
        return compareVietnameseName(x.name, y.name) || naturalCompare(x.id, y.id);
    }
  });
  return out;
}

/** Tiết bắt đầu của một khung giờ ("Tiết 3,4" -> 3, "Tiết 11-12" -> 11). Không đọc được thì đưa xuống cuối. */
export const firstPeriodOf = (timeSlot?: string): number => {
  const m = String(timeSlot || '').match(/ti[eế]t\s*(\d+)/i) || String(timeSlot || '').match(/(\d+)/);
  return m ? Number(m[1]) : 99;
};

/** So sánh hai buổi học: theo ngày, rồi theo tiết bắt đầu. */
export const compareSessionTime = (
  a: { date?: string; timeSlot?: string },
  b: { date?: string; timeSlot?: string }
): number => String(a.date || '').localeCompare(String(b.date || '')) || firstPeriodOf(a.timeSlot) - firstPeriodOf(b.timeSlot);

const WEEKDAY_ORDER: Array<[RegExp, number]> = [
  [/th[uứ]\s*(hai|2)\b/i, 1],
  [/th[uứ]\s*(ba|3)\b/i, 2],
  [/th[uứ]\s*(t[uư]|4)\b/i, 3],
  [/th[uứ]\s*(n[aă]m|5)\b/i, 4],
  [/th[uứ]\s*(s[aá]u|6)\b/i, 5],
  [/th[uứ]\s*(b[aả]y|7)\b/i, 6],
  [/ch[uủ]\s*nh[aậ]t|\bcn\b/i, 7],
];
const weekdayRank = (text: string) => WEEKDAY_ORDER.find(([re]) => re.test(text))?.[1] ?? 9;

/**
 * Tách chuỗi lịch học tuần thành từng dòng, xếp theo thứ rồi theo tiết.
 * VD: "Thứ tư, Tiết 3,4; Thứ ba, Tiết 11,12" -> ["Thứ ba, Tiết 11,12", "Thứ tư, Tiết 3,4"]
 */
export const splitScheduleString = (scheduleString?: string): string[] =>
  String(scheduleString || '')
    .split(';')
    .map((p) => p.trim())
    .filter(Boolean)
    .sort((a, b) => weekdayRank(a) - weekdayRank(b) || firstPeriodOf(a) - firstPeriodOf(b));
