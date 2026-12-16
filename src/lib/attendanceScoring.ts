/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Module tính điểm chuyên cần và phân loại đi muộn dùng chung cho toàn hệ
 * thống eHPUni — tránh trùng lặp logic giữa StudentPortal/LecturerPortal.
 *
 * Quy tắc trừ điểm chuyên cần (theo yêu cầu thực tế của trường):
 *  - Cứ muộn mỗi 5 phút (làm tròn LÊN theo bậc 5 phút) trừ 0.2 điểm
 *    Ví dụ: muộn 1-5 phút -> -0.2đ; muộn 6-10 phút -> -0.4đ; muộn 7 phút
 *    vẫn tính như mốc 10 phút (-0.4đ) vì làm tròn lên theo bậc 5.
 *  - Từ 30 phút trở đi: trừ CỐ ĐỊNH 1.0 điểm (không tăng tiếp theo bậc).
 *  - Vắng không phép: trừ 1.0 điểm/buổi. Vắng có phép: trừ 0.5 điểm/buổi.
 *  - Từ phút thứ 30 trở đi, sinh viên không tự quét điểm danh được nữa
 *    (chỉ giảng viên can thiệp thủ công mới ghi nhận được).
 *  - Điểm chuyên cần hiển thị 0/10 khi sinh viên CHƯA điểm danh buổi nào;
 *    chỉ tính theo công thức 10 - tổng trừ điểm từ buổi điểm danh đầu tiên.
 */

import { getAttendanceWindowStatus } from './schedule.ts';

/** Số phút kể từ giờ học bắt đầu mà sinh viên còn được TỰ quét điểm danh. */
export const SELF_CHECKIN_LOCK_AFTER_MINUTES = 30;

/**
 * Tính số phút đi muộn THẬT, dựa trên giờ quét thật so với giờ bắt đầu
 * tiết học thật (đã tính đúng mùa hè/đông). Trả về 0 nếu quét trước/đúng
 * giờ học, hoặc null nếu không xác định được giờ học (dữ liệu thiếu).
 */
export function calculateLateMinutes(
  sessionDate: string,
  sessionTimeSlot: string,
  scanTime: Date = new Date(),
): number | null {
  const status = getAttendanceWindowStatus(sessionDate, sessionTimeSlot, scanTime);
  if (!status) return null;

  const diffMs = scanTime.getTime() - status.startAt.getTime();
  if (diffMs <= 0) return 0; // quét trước hoặc đúng giờ học -> không muộn

  return Math.floor(diffMs / 60000); // số phút muộn THẬT (phần thập phân bỏ qua)
}

/**
 * Sinh viên có còn được TỰ quét điểm danh không, dựa trên số phút đã trôi
 * qua kể từ giờ học bắt đầu. Sau SELF_CHECKIN_LOCK_AFTER_MINUTES phút,
 * chỉ giảng viên can thiệp thủ công mới ghi nhận được.
 */
export function isSelfCheckinLocked(lateMinutes: number | null): boolean {
  return lateMinutes !== null && lateMinutes >= SELF_CHECKIN_LOCK_AFTER_MINUTES;
}

/**
 * Tính điểm trừ chuyên cần (số dương) cho MỘT lần đi muộn, theo số phút
 * muộn THẬT. Làm tròn lên theo bậc 5 phút: ví dụ muộn 7 phút -> tính như
 * mốc 10 phút. Từ 30 phút trở lên: trừ cố định 1.0 điểm (chặn trên).
 */
export function calculateLateDeduction(lateMinutes: number): number {
  if (lateMinutes <= 0) return 0;
  if (lateMinutes >= SELF_CHECKIN_LOCK_AFTER_MINUTES) return 1.0;

  const roundedUpStep = Math.ceil(lateMinutes / 5); // bậc 5 phút, làm tròn lên
  const deduction = roundedUpStep * 0.2;
  return Math.round(deduction * 100) / 100; // tránh sai số dấu phẩy động
}

export const ABSENT_EXCUSED_DEDUCTION = 0.5;
export const ABSENT_UNEXCUSED_DEDUCTION = 1.0;

export interface AttendanceLikeRecord {
  status: 'PRESENT' | 'ABSENT' | 'LATE';
  isExcused?: boolean;
  lateMinutes?: number;
  /** Số tiết vắng trong buổi (khi sinh viên có mặt nhưng vắng một phần) */
  absentPeriods?: number;
  totalPeriods?: number;
}

/** Vắng một phần buổi học: trừ theo tỷ lệ số tiết vắng (VD vắng 2/4 tiết = 0,5 × 1,0đ). */
export function calculatePartialAbsenceDeduction(absentPeriods?: number, totalPeriods?: number): number {
  const k = Math.max(0, absentPeriods || 0);
  const n = Math.max(0, totalPeriods || 0);
  if (k === 0 || n === 0) return 0;
  return Math.round((Math.min(k, n) / n) * ABSENT_UNEXCUSED_DEDUCTION * 100) / 100;
}

/**
 * Tính điểm chuyên cần tổng hợp (thang 10) từ danh sách bản ghi điểm danh
 * của một sinh viên (cho một lớp/môn hoặc toàn bộ). Trả về 0/10 nếu chưa
 * có bản ghi nào (chưa điểm danh buổi nào).
 */
export function calculateAttendanceScore(records: AttendanceLikeRecord[]): number {
  if (records.length === 0) return 0;

  let totalDeduction = 0;
  for (const r of records) {
    if (r.status === 'LATE' || r.status === 'PRESENT') {
      if (r.status === 'LATE') totalDeduction += calculateLateDeduction(r.lateMinutes || 0);
      totalDeduction += calculatePartialAbsenceDeduction(r.absentPeriods, r.totalPeriods);
    } else if (r.status === 'ABSENT') {
      totalDeduction += r.isExcused ? ABSENT_EXCUSED_DEDUCTION : ABSENT_UNEXCUSED_DEDUCTION;
    }
  }

  const rawScore = 10 - totalDeduction;
  return Math.max(0, Math.min(10, Math.round(rawScore * 100) / 100));
}

/** Định dạng số phút muộn thành chuỗi hiển thị, ví dụ "7 phút". */
export function formatLateMinutes(mins: number | null | undefined): string {
  if (mins === null || mins === undefined) return '—';
  return `${mins} phút`;
}
