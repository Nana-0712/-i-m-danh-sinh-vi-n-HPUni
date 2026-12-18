/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Điểm danh chỉ HOÀN TẤT khi giảng viên (hoặc hệ thống, sau khi hết giờ học) chốt số liệu.
 * Bản ghi cũ (trước khi có trường finalized) được coi là đã hoàn tất.
 */
import type { AttendanceRecord } from '../types.ts';
import { parsePeriods } from './teachingConflicts.ts';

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

/** Số tiết của một buổi học theo khung giờ ("Tiết 3,4" -> 2, "Tiết 1-3" -> 3). */
export const countSessionPeriods = (timeSlot?: string): number => parsePeriods(timeSlot || '').length;

/**
 * Kiểm tra ô "số tiết vắng" giảng viên nhập ở cột Cuối giờ.
 * Để trống hoặc 0 = có mặt đủ. Chỉ nhận số nguyên không âm, không vượt quá tổng số tiết.
 */
export const parseAbsentPeriodsInput = (
  raw: string,
  totalPeriods: number
): { ok: true; value: number } | { ok: false; error: string } => {
  const text = String(raw ?? '').trim();
  if (text === '') return { ok: true, value: 0 };
  if (!/^\d+$/.test(text)) return { ok: false, error: 'Chỉ nhập số nguyên không âm.' };
  const value = Number(text);
  if (totalPeriods > 0 && value > totalPeriods) {
    return { ok: false, error: `Không được vượt quá ${totalPeriods} tiết.` };
  }
  return { ok: true, value };
};

export interface AttendanceConclusion {
  status: CheckInStatus;
  isExcused: boolean;
  /** Số tiết vắng của buổi (vắng cả buổi = tổng số tiết). */
  absentPeriods: number;
}

/**
 * Quy tắc kết luận:
 *  - Đầu giờ vắng (có phép / không phép) hoặc chưa điểm danh  -> vắng cả buổi (n/n tiết), giữ có phép nếu có.
 *  - Đầu giờ có mặt / đến muộn:
 *      + số tiết vắng ở cuối giờ = 0 (hoặc để trống) -> Có mặt / Đến muộn
 *      + 0 < số tiết vắng < tổng số tiết             -> Có mặt / Đến muộn, ghi rõ vắng k/n tiết
 *      + số tiết vắng = tổng số tiết                  -> Vắng không phép (n/n tiết)
 */
export const resolveAttendanceConclusion = (
  checkIn: CheckInStatus | null,
  checkInExcused: boolean,
  absentPeriods: number | undefined,
  totalPeriods: number
): AttendanceConclusion => {
  const total = Math.max(0, totalPeriods || 0);
  if (checkIn === null || checkIn === 'ABSENT') {
    return { status: 'ABSENT', isExcused: checkIn === 'ABSENT' && checkInExcused, absentPeriods: total };
  }
  const k = Math.max(0, Math.min(total || Infinity, Math.floor(Number(absentPeriods) || 0)));
  if (total > 0 && k >= total) return { status: 'ABSENT', isExcused: false, absentPeriods: total };
  return { status: checkIn, isExcused: false, absentPeriods: k };
};

export type ConclusionTone = 'present' | 'late' | 'excused' | 'absent';

/**
 * Câu kết luận hiển thị, VD: "Có mặt, vắng 2/4 tiết – Lý do: đi khám", "Đi muộn 7 phút", "Vắng có phép 4/4 tiết – Lý do: ốm".
 * Lý do (không bắt buộc) được ghi cho vắng có phép và cho trường hợp vắng một số tiết cuối giờ.
 * Dùng chung cho bảng kiểm diện, nhật ký điểm danh chi tiết và nhật ký của sinh viên.
 */
export const describeAttendance = (
  r: Pick<AttendanceRecord, 'status' | 'isExcused' | 'lateMinutes' | 'absentPeriods' | 'totalPeriods' | 'excuseReason'>,
  fallbackTotalPeriods = 0
): { text: string; tone: ConclusionTone } => {
  const total = r.totalPeriods || fallbackTotalPeriods || 0;
  const frac = (k: number) => (total > 0 ? ` ${k}/${total} tiết` : '');
  if (r.status === 'ABSENT') {
    const k = total > 0 ? Math.min(total, r.absentPeriods ?? total) : 0;
    if (r.isExcused) {
      const reason = (r.excuseReason || '').trim();
      return { text: `Vắng có phép${frac(k)}${reason ? ` – Lý do: ${reason}` : ''}`, tone: 'excused' };
    }
    const reason = (r.excuseReason || '').trim();
    return { text: `Vắng không phép${frac(k)}${reason ? ` – Lý do: ${reason}` : ''}`, tone: 'absent' };
  }
  const k = Math.max(0, r.absentPeriods || 0);
  const reason = k > 0 ? (r.excuseReason || '').trim() : '';
  const partial = k > 0 ? (total > 0 ? `, vắng ${k}/${total} tiết` : `, vắng ${k} tiết`) : '';
  const reasonText = reason ? ` – Lý do: ${reason}` : '';
  if (r.status === 'LATE') return { text: `Đi muộn ${r.lateMinutes ?? 0} phút${partial}${reasonText}`, tone: 'late' };
  return { text: `Có mặt${partial}${reasonText}`, tone: 'present' };
};

export const CONCLUSION_TONE_CLASS: Record<ConclusionTone, string> = {
  present: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  late: 'bg-amber-50 text-amber-700 border-amber-200',
  excused: 'bg-sky-50 text-sky-700 border-sky-200',
  absent: 'bg-red-50 text-red-700 border-red-200',
};
