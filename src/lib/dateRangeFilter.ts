/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Module loc thoi gian dung chung cho nhat ky diem danh (Giang vien va
 * Sinh vien) - ho tro tim kiem theo Ngay cu the, Tuan (Thu 2 -> Chu nhat
 * chua mot ngay duoc chon), hoac Hoc ky (dua vao field `semester` cua
 * ClassSection).
 */

import { parseSemesterAndYear } from './semester.ts';

export type DateRangeFilterMode = 'ALL' | 'DAY' | 'WEEK' | 'SEMESTER';

export interface DateRangeFilterState {
  mode: DateRangeFilterMode;
  /** Dung cho mode = 'DAY' hoac 'WEEK' (ngay dai dien, format 'YYYY-MM-DD'). */
  anchorDate: string;
  /** Dung cho mode = 'SEMESTER' - gia tri Hoc ky (vd: 'Học kỳ 1'). */
  semester: string;
  /** Dung cho mode = 'SEMESTER' - gia tri Nam hoc (vd: '2025 - 2026'). */
  academicYear: string;
}

export const DEFAULT_DATE_RANGE_FILTER: DateRangeFilterState = {
  mode: 'ALL',
  anchorDate: '',
  semester: '',
  academicYear: '',
}

/** Tra ve { start, end } (Date, gom ca 2 dau mut) cua tuan Thu 2 -> Chu
 * nhat chua ngay `anchorDate`. */
export function getWeekRange(anchorDateStr: string): { start: Date; end: Date } | null {
  if (!anchorDateStr) return null;
  const [y, m, d] = anchorDateStr.split('-').map(Number);
  if (!y || !m || !d) return null;

  const anchor = new Date(y, m - 1, d);
  const dayOfWeek = anchor.getDay(); // 0 = Chu nhat, 1 = Thu 2, ... 6 = Thu 7
  // Quy doi ve so ngay lui lai de toi Thu 2 cua tuan do (Chu nhat tinh la cuoi tuan)
  const diffToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;

  const start = new Date(anchor);
  start.setDate(anchor.getDate() - diffToMonday);
  start.setHours(0, 0, 0, 0);

  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  end.setHours(23, 59, 59, 999);

  return { start, end };
}

/**
 * Kiem tra MOT ban ghi (co timestamp ISO) co khop voi bo loc thoi gian
 * hien tai khong. Ho tro tach rieng Hoc ky va Nam hoc (tuong thich ca
 * ClassSection cu luu gop trong field `semester`).
 */
export function matchesDateRangeFilter(
  recordTimestamp: string,
  filter: DateRangeFilterState,
  classSectionSemester?: string,
  classSectionAcademicYear?: string,
): boolean {
  if (filter.mode === 'ALL') return true;

  const recordDate = new Date(recordTimestamp);

  if (filter.mode === 'DAY') {
    if (!filter.anchorDate) return true;
    const recordDateStr = `${recordDate.getFullYear()}-${String(recordDate.getMonth() + 1).padStart(2, '0')}-${String(recordDate.getDate()).padStart(2, '0')}`;
    return recordDateStr === filter.anchorDate;
  }

  if (filter.mode === 'WEEK') {
    const range = getWeekRange(filter.anchorDate);
    if (!range) return true;
    return recordDate.getTime() >= range.start.getTime() && recordDate.getTime() <= range.end.getTime();
  }

  if (filter.mode === 'SEMESTER') {
    if (!filter.semester && !filter.academicYear) return true;
    const parsed = parseSemesterAndYear(classSectionSemester, classSectionAcademicYear);
    const matchTerm = !filter.semester || parsed.term === filter.semester;
    const matchYear = !filter.academicYear || parsed.academicYear === filter.academicYear;
    return matchTerm && matchYear;
  }

  return true;
}

/** Hien thi mo ta ngan cho bo loc dang chon, dung cho UI. */
export function describeDateRangeFilter(filter: DateRangeFilterState): string {
  if (filter.mode === 'ALL') return 'Toàn bộ thời gian';
  if (filter.mode === 'DAY') return filter.anchorDate ? `Ngày ${filter.anchorDate.split('-').reverse().join('/')}` : 'Chọn ngày...';
  if (filter.mode === 'WEEK') {
    const range = getWeekRange(filter.anchorDate);
    if (!range) return 'Chọn tuần...';
    const fmt = (d: Date) => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
    return `Tuần ${fmt(range.start)} - ${fmt(range.end)}`;
  }
  if (filter.mode === 'SEMESTER') {
    const parts = [
      filter.semester,
      filter.academicYear ? `Năm học ${filter.academicYear}` : '',
    ].filter(Boolean);
    return parts.length > 0 ? parts.join(' · ') : 'Chọn học kỳ / năm học...';
  }
  return '';
}
