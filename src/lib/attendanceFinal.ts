/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Điểm danh chỉ HOÀN TẤT khi giảng viên (hoặc hệ thống, sau khi hết giờ học) chốt số liệu.
 * Bản ghi cũ (trước khi có trường finalized) được coi là đã hoàn tất.
 */
import type { AttendanceRecord } from '../types.ts';

export const isAttendanceFinalized = (r: Pick<AttendanceRecord, 'finalized'>) => r.finalized !== false;

export type CheckInStatus = 'PRESENT' | 'LATE' | 'ABSENT';

/** Trạng thái điểm danh ĐẦU GIỜ của một bản ghi; null = chưa điểm danh đầu giờ. */
export const getCheckInStatus = (
  r?: Pick<AttendanceRecord, 'checkInStatus' | 'status' | 'isExcused'> | null
): CheckInStatus | null => {
  if (!r) return null;
  if (r.checkInStatus) return r.checkInStatus;
  // Bản ghi chỉ có dấu tích cuối giờ (chưa có đầu giờ) được lưu không kèm checkInStatus
  if (r.status === 'ABSENT' && !r.isExcused) return null;
  return r.status as CheckInStatus;
};

/**
 * Quy tắc kết luận (đầu giờ + cuối giờ):
 *  - Đầu giờ có mặt  + cuối giờ có mặt   = Có mặt
 *  - Đầu giờ đến muộn + cuối giờ có mặt  = Đến muộn
 *  - Đầu giờ vắng có phép                = Vắng (có phép)
 *  - Mọi trường hợp còn lại               = Vắng (không phép)
 */
export const resolveAttendanceConclusion = (
  checkIn: CheckInStatus | null,
  checkInExcused: boolean,
  checkedOut: boolean
): { status: CheckInStatus; isExcused: boolean } => {
  if (checkIn === 'ABSENT' && checkInExcused) return { status: 'ABSENT', isExcused: true };
  if (checkedOut && checkIn === 'PRESENT') return { status: 'PRESENT', isExcused: false };
  if (checkedOut && checkIn === 'LATE') return { status: 'LATE', isExcused: false };
  return { status: 'ABSENT', isExcused: false };
};
