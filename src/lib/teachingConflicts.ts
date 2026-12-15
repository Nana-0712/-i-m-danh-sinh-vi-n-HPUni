/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Kiểm tra trùng lịch giảng dạy theo NGÀY HỌC THỰC TẾ.
 * Một giảng viên được dạy nhiều môn / nhiều lớp, miễn là không có hai buổi học
 * rơi vào CÙNG MỘT NGÀY và TRÙNG TIẾT. Lớp học phần đã khóa (CLOSED) không tính.
 */
import type { ClassSection, Teacher } from '../types.ts';

const DAY_NAMES = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'];

function dayOfWeekFromText(text: string): number | null {
  const n = (text || '').toLowerCase();
  if (/thứ\s*(hai|2)\b/.test(n)) return 1;
  if (/thứ\s*(ba|3)\b/.test(n)) return 2;
  if (/thứ\s*(tư|4)\b/.test(n)) return 3;
  if (/thứ\s*(năm|5)\b/.test(n)) return 4;
  if (/thứ\s*(sáu|6)\b/.test(n)) return 5;
  if (/thứ\s*(bảy|7)\b/.test(n)) return 6;
  if (/chủ\s*nhật|\bcn\b/.test(n)) return 0;
  return null;
}

/** "Tiết 1,2,3" | "Tiết 1-3" | "Tiết 7-8, 10" -> [1,2,3] ... */
export function parsePeriods(text: string): number[] {
  const m = (text || '').toLowerCase().split('(')[0].match(/tiết\s*([\d\s,\-–]+)/);
  if (!m) return [];
  const out = new Set<number>();
  for (const part of m[1].split(',')) {
    const range = part.match(/(\d+)\s*[-–]\s*(\d+)/);
    if (range) {
      for (let i = Number(range[1]); i <= Number(range[2]); i++) out.add(i);
    } else {
      const num = part.match(/\d+/);
      if (num) out.add(Number(num[0]));
    }
  }
  return [...out].filter((p) => p >= 1 && p <= 15).sort((a, b) => a - b);
}

interface SessionSlot {
  date: string; // YYYY-MM-DD
  periods: number[];
}

/** Sinh các buổi học thực tế giống quy tắc tạo lịch (fillLessonSessions): mỗi tuần theo từng thứ trong lịch. */
export function expandClassSessions(cls: Pick<ClassSection, 'startDate' | 'totalSessions' | 'scheduleString'>): SessionSlot[] {
  const parts = (cls.scheduleString || '').split(';').map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0 || !cls.startDate) return [];
  const [y, m, d] = cls.startDate.split('-').map(Number);
  if (!y || !m || !d) return [];
  const total = Math.max(1, Number(cls.totalSessions) || 15);
  const out: SessionSlot[] = [];
  for (let week = 0; week < total; week++) {
    for (let i = 0; i < parts.length; i++) {
      const sessNum = week * parts.length + i + 1;
      if (sessNum > total) return out;
      const dow = dayOfWeekFromText(parts[i]);
      const periods = parsePeriods(parts[i]);
      if (dow === null || periods.length === 0) continue;
      const base = new Date(y, m - 1, d, 12, 0, 0, 0);
      base.setDate(base.getDate() + ((dow - base.getDay() + 7) % 7) + week * 7);
      const date = `${base.getFullYear()}-${String(base.getMonth() + 1).padStart(2, '0')}-${String(base.getDate()).padStart(2, '0')}`;
      out.push({ date, periods });
    }
  }
  return out;
}

export interface TeachingConflict {
  teacherId: string;
  teacherName: string;
  otherClass: ClassSection;
  date: string;
  dayName: string;
  periods: number[];
}

const teachersOf = (c: Pick<ClassSection, 'teacherId' | 'teacherIds'>) =>
  c.teacherIds && c.teacherIds.length > 0 ? c.teacherIds : c.teacherId ? [c.teacherId] : [];

/**
 * Tìm buổi trùng lịch đầu tiên của các giảng viên được phân công cho `candidate`
 * với các lớp học phần khác (bỏ qua lớp đã khóa và chính lớp đang sửa).
 */
export function findTeachingConflict(
  candidate: ClassSection,
  allClasses: ClassSection[],
  teachers: Teacher[],
  excludeClassIds: string[] = []
): TeachingConflict | null {
  if (candidate.status === 'CLOSED') return null;
  const exclude = new Set([candidate.id, ...excludeClassIds].map((x) => x.toUpperCase()));
  const myTeachers = teachersOf(candidate);
  if (myTeachers.length === 0) return null;
  const mySessions = expandClassSessions(candidate);
  if (mySessions.length === 0) return null;
  const myByDate = new Map<string, number[]>();
  for (const s of mySessions) myByDate.set(s.date, [...(myByDate.get(s.date) || []), ...s.periods]);

  for (const other of allClasses) {
    if (exclude.has(other.id.toUpperCase()) || other.status === 'CLOSED') continue;
    const shared = teachersOf(other).filter((t) => myTeachers.includes(t));
    if (shared.length === 0) continue;
    for (const s of expandClassSessions(other)) {
      const mine = myByDate.get(s.date);
      if (!mine) continue;
      const overlap = s.periods.filter((p) => mine.includes(p));
      if (overlap.length > 0) {
        const t = teachers.find((x) => x.id === shared[0]);
        const [yy, mm, dd] = s.date.split('-').map(Number);
        return {
          teacherId: shared[0],
          teacherName: t?.name || shared[0],
          otherClass: other,
          date: s.date,
          dayName: DAY_NAMES[new Date(yy, mm - 1, dd, 12).getDay()],
          periods: overlap,
        };
      }
    }
  }
  return null;
}

export function describeConflict(c: TeachingConflict): string {
  const [y, m, d] = c.date.split('-');
  return `Giảng viên ${c.teacherName} đã có lịch dạy lớp ${c.otherClass.id} (${c.otherClass.name}) vào ${c.dayName}, ngày ${d}/${m}/${y}, tiết ${c.periods.join(', ')}. Một giảng viên không thể dạy hai lớp trùng tiết trong cùng một ngày.`;
}
