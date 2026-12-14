/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Module thời khóa biểu dùng chung cho toàn hệ thống eHPUni.
 *
 * Quy tắc giờ học (theo yêu cầu thực tế của trường):
 *  - Mỗi tiết học = 50 phút, nghỉ giải lao giữa các tiết = 5 phút
 *    (=> mỗi tiết cách tiết sau đúng 55 phút từ giờ bắt đầu)
 *  - Giờ học MÙA HÈ áp dụng từ 16/4 đến 15/10 (hàng năm)
 *  - Giờ học MÙA ĐÔNG áp dụng từ 16/10 năm nay đến 15/4 năm sau (vắt qua năm)
 *  - Mở điểm danh khuôn mặt: trước giờ bắt đầu tiết học 15 phút
 *
 * Trước đây logic mùa hè/đông bị hard-code chỉ đúng cho năm 2025
 * (date >= '2025-04-16' && date <= '2025-10-15') và bị trùng lặp độc lập ở
 * cả StudentPortal.tsx và LecturerPortal.tsx — dễ lệch nhau khi sửa. Module
 * này thay thế toàn bộ, tính đúng theo NGÀY-THÁNG bất kể năm nào.
 */

export type Season = 'SUMMER' | 'WINTER';

/**
 * Xác định mùa học (hè/đông) của một ngày bất kỳ, dựa trên ngày-tháng
 * (không phụ thuộc năm). Mùa hè: 16/4 -> 15/10. Mùa đông: 16/10 -> 15/4
 * năm sau (vắt qua năm dương lịch).
 */
export function getSeasonForDate(date: Date): Season {
  const month = date.getMonth() + 1; // 1-12
  const day = date.getDate();
  const monthDay = month * 100 + day; // ví dụ 16/4 -> 416, 15/10 -> 1015

  const SUMMER_START = 416; // 16/4
  const SUMMER_END = 1015; // 15/10

  const isSummer = monthDay >= SUMMER_START && monthDay <= SUMMER_END;
  return isSummer ? 'SUMMER' : 'WINTER';
}

/** Tương thích ngược: nhận chuỗi 'YYYY-MM-DD' và trả về true nếu là mùa hè. */
export function isSummerDateString(dateStr: string): boolean {
  if (!dateStr) return true;
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return true;
  return getSeasonForDate(new Date(y, m - 1, d)) === 'SUMMER';
}

export interface PeriodTime {
  start: string; // 'HH:mm'
  end: string; // 'HH:mm'
}

// Tiết 1 mùa hè bắt đầu 07:00, tiết 1 mùa đông bắt đầu 07:15 (lùi 15 phút
// do mùa đông trời sáng muộn hơn). Mỗi tiết 50 phút, nghỉ 5 phút giữa các
// tiết liên tiếp trong cùng ca; riêng giữa tiết 5->6 và tiết 9->10 là nghỉ
// giữa ca (trưa/giải lao dài), giữ đúng mốc giờ thực tế của trường.
const SUMMER_PERIOD_TIMES: Record<number, PeriodTime> = {
  1: { start: '07:00', end: '07:50' },
  2: { start: '07:55', end: '08:45' },
  3: { start: '08:50', end: '09:40' },
  4: { start: '09:45', end: '10:35' },
  5: { start: '10:40', end: '11:30' },
  6: { start: '13:00', end: '13:50' },
  7: { start: '13:55', end: '14:45' },
  8: { start: '14:50', end: '15:40' },
  9: { start: '15:45', end: '16:35' },
  10: { start: '16:40', end: '17:30' },
  11: { start: '17:35', end: '18:25' },
  12: { start: '18:30', end: '19:20' },
};

const WINTER_PERIOD_TIMES: Record<number, PeriodTime> = {
  1: { start: '07:15', end: '08:05' },
  2: { start: '08:10', end: '09:00' },
  3: { start: '09:05', end: '09:55' },
  4: { start: '10:00', end: '10:50' },
  5: { start: '10:55', end: '11:45' },
  6: { start: '12:45', end: '13:35' },
  7: { start: '13:40', end: '14:30' },
  8: { start: '14:35', end: '15:25' },
  9: { start: '15:30', end: '16:20' },
  10: { start: '16:25', end: '17:15' },
  11: { start: '17:20', end: '18:10' },
  12: { start: '18:15', end: '19:05' },
};

export function getPeriodTimesForSeason(season: Season): Record<number, PeriodTime> {
  return season === 'SUMMER' ? SUMMER_PERIOD_TIMES : WINTER_PERIOD_TIMES;
}

/** Trả về giờ bắt đầu/kết thúc (PeriodTime) của một tiết cụ thể (1-12) theo mùa. */
export function getPeriodTime(period: number, season: Season): PeriodTime {
  const table = getPeriodTimesForSeason(season);
  return table[period] || table[1];
}

/**
 * Parse chuỗi khung giờ tiết học (ví dụ "Tiết 1-3", "1,2,3", "Tiết 7-9")
 * thành danh sách số tiết [1,2,3].
 */
export function getPeriodsFromTimeSlot(timeSlot: string): number[] {
  if (!timeSlot) return [];
  const norm = timeSlot.toLowerCase();

  const rangeMatch = norm.match(/(\d+)\s*-\s*(\d+)/);
  if (rangeMatch) {
    const start = parseInt(rangeMatch[1], 10);
    const end = parseInt(rangeMatch[2], 10);
    const periods: number[] = [];
    for (let i = start; i <= end; i++) {
      if (i >= 1 && i <= 12) periods.push(i);
    }
    return periods;
  }

  let textToParse = norm;
  if (norm.includes('(')) {
    textToParse = norm.split('(')[0];
  }
  const numbers = textToParse.match(/\d+/g);
  if (numbers) {
    return numbers.map((n) => parseInt(n, 10)).filter((n) => n >= 1 && n <= 12);
  }

  return [];
}

/**
 * Trả về chuỗi hiển thị khung giờ (ví dụ "07:00 - 09:40") cho một timeSlot
 * vào một ngày cụ thể (dùng ngày để xác định đúng mùa hè/đông).
 */
export function getPeriodTimeRangeForDate(timeSlot: string, dateStr: string): string {
  const season = getSeasonForDate(dateStr ? new Date(dateStr) : new Date());
  return getPeriodTimeRangeForSeason(timeSlot, season);
}

/** Giữ tương thích ngược với chữ ký cũ (isSummer: boolean) đang dùng trong UI hiện có. */
export function getPeriodTimeRangeForSeason(timeSlot: string, season: Season): string {
  const periods = getPeriodsFromTimeSlot(timeSlot);
  const table = getPeriodTimesForSeason(season);

  if (periods.length === 0) {
    return season === 'SUMMER' ? '07:00 - 09:40' : '07:15 - 09:55';
  }

  const startPeriod = Math.min(...periods);
  const endPeriod = Math.max(...periods);

  const startTime = table[startPeriod]?.start || table[1].start;
  const endTime = table[endPeriod]?.end || table[Math.max(...Object.keys(table).map(Number))].end;

  return `${startTime} - ${endTime}`;
}

/** Tương thích chữ ký cũ getPeriodTimeRange(timeSlot, isSummer: boolean). */
export function getPeriodTimeRange(timeSlot: string, isSummer: boolean): string {
  return getPeriodTimeRangeForSeason(timeSlot, isSummer ? 'SUMMER' : 'WINTER');
}

/**
 * Tính mốc thời gian Date thật (bắt đầu/kết thúc buổi học) cho một session,
 * dựa trên ngày diễn ra (để xác định mùa) + khung tiết. Dùng để so sánh với
 * giờ hiện tại, ví dụ kiểm soát mở/đóng điểm danh.
 */
export function getSessionStartEndDate(dateStr: string, timeSlot: string): { startAt: Date; endAt: Date } | null {
  if (!dateStr) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return null;

  const season = getSeasonForDate(new Date(y, m - 1, d));
  const periods = getPeriodsFromTimeSlot(timeSlot);
  if (periods.length === 0) return null;

  const startPeriod = Math.min(...periods);
  const endPeriod = Math.max(...periods);

  const startTime = getPeriodTime(startPeriod, season).start;
  const endTime = getPeriodTime(endPeriod, season).end;

  const [startH, startM] = startTime.split(':').map(Number);
  const [endH, endM] = endTime.split(':').map(Number);

  const startAt = new Date(y, m - 1, d, startH, startM, 0, 0);
  const endAt = new Date(y, m - 1, d, endH, endM, 0, 0);

  return { startAt, endAt };
}

/** Số phút được phép quét điểm danh khuôn mặt TRƯỚC giờ học bắt đầu. */
export const ATTENDANCE_OPEN_BEFORE_MINUTES = 15;

export interface AttendanceWindowStatus {
  isTooEarly: boolean;
  isTooLate: boolean;
  openAt: Date;
  startAt: Date;
  endAt: Date;
}

/**
 * Tính trạng thái cửa sổ điểm danh (mở quá sớm / đang mở / đã đóng) cho một
 * buổi học, dựa trên giờ tiết học THẬT theo đúng mùa hè/đông của ngày đó.
 */
export function getAttendanceWindowStatus(
  dateStr: string,
  timeSlot: string,
  now: Date = new Date(),
): AttendanceWindowStatus | null {
  const times = getSessionStartEndDate(dateStr, timeSlot);
  if (!times) return null;

  const { startAt, endAt } = times;
  const openAt = new Date(startAt.getTime() - ATTENDANCE_OPEN_BEFORE_MINUTES * 60 * 1000);

  return {
    isTooEarly: now.getTime() < openAt.getTime(),
    isTooLate: now.getTime() > endAt.getTime(),
    openAt,
    startAt,
    endAt,
  };
}
