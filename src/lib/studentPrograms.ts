/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Tiện ích cho "chương trình đào tạo" của sinh viên.
 * - Chương trình 1 (ngành học chính) dùng các trường gốc của Student:
 *   department / major / cohort / classId / academicStatus / academicStatusReason.
 * - Chương trình 2, 3, ... lưu trong student.extraPrograms.
 */
import { AdminClass, Student, StudentAcademicStatus, StudentProgram } from '../types.ts';
import { isLockedByPrimaryProgram, isStudentStatusAutoLocked } from './accountLock.ts';

export const PRIMARY_PROGRAM_ID = 'PRIMARY';

export interface StudentProgramView extends StudentProgram {
  index: number; // 0 = ngành học chính
  isPrimary: boolean;
  label: string; // "Ngành học chính" | "Chương trình 2" ...
}

const normKey = (v?: string) => (v || '').trim().toUpperCase();

export function createEmptyProgram(): StudentProgram {
  return {
    id: `P-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    department: '',
    major: '',
    cohort: '',
    classId: '',
    academicStatus: 'Đang học',
    academicStatusReason: '',
  };
}

export function getStudentPrograms(st: Student): StudentProgramView[] {
  const primary: StudentProgramView = {
    id: PRIMARY_PROGRAM_ID,
    index: 0,
    isPrimary: true,
    label: 'Ngành học chính',
    department: st.department || '',
    major: st.major,
    cohort: st.cohort,
    classId: st.classId,
    academicStatus: st.academicStatus || 'Đang học',
    academicStatusReason: st.academicStatusReason,
  };
  const extras = (st.extraPrograms || []).map((p, i) => ({
    ...p,
    index: i + 1,
    isPrimary: false,
    label: `Chương trình ${i + 2}`,
  }));
  return [primary, ...extras];
}

/** Trạng thái thực tế của một chương trình (chương trình phụ có thể bị khóa theo ngành chính). */
export function getEffectiveProgramStatus(st: Student, program: StudentProgramView) {
  const own: StudentAcademicStatus = program.academicStatus || 'Đang học';
  const lockedByPrimary = !program.isPrimary && isLockedByPrimaryProgram(st.academicStatus);
  return {
    status: own,
    lockedByPrimary,
    isLocked: lockedByPrimary || isStudentStatusAutoLocked(own),
  };
}

export function findProgramInClass(st: Student, classId: string): StudentProgramView | null {
  const key = normKey(classId);
  if (!key) return null;
  return getStudentPrograms(st).find((p) => normKey(p.classId) === key) || null;
}

export function isStudentInClass(st: Student, classId: string): boolean {
  return findProgramInClass(st, classId) !== null;
}

/** Cập nhật một chương trình (theo id) và trả về Student mới. */
export function updateStudentProgram(
  st: Student,
  programId: string,
  patch: Partial<StudentProgram>
): Student {
  if (programId === PRIMARY_PROGRAM_ID) {
    return {
      ...st,
      ...(patch.department !== undefined ? { department: patch.department } : {}),
      ...(patch.major !== undefined ? { major: patch.major } : {}),
      ...(patch.cohort !== undefined ? { cohort: patch.cohort } : {}),
      ...(patch.classId !== undefined ? { classId: patch.classId } : {}),
      ...(patch.academicStatus !== undefined ? { academicStatus: patch.academicStatus } : {}),
      ...(patch.academicStatusReason !== undefined ? { academicStatusReason: patch.academicStatusReason } : {}),
    };
  }
  return {
    ...st,
    extraPrograms: (st.extraPrograms || []).map((p) => (p.id === programId ? { ...p, ...patch } : p)),
  };
}

/** Gán / gỡ lớp hành chính cho một chương trình của sinh viên. */
export function assignProgramClass(st: Student, programId: string, cls: AdminClass | null): Student {
  if (!cls) return updateStudentProgram(st, programId, { classId: '' });
  const program = getStudentPrograms(st).find((p) => p.id === programId);
  return updateStudentProgram(st, programId, {
    classId: cls.id,
    cohort: cls.cohort || program?.cohort || '',
    department: cls.department,
    major: cls.major || program?.major || '',
  });
}

/** Đổi mã lớp (khi sửa mã lớp) hoặc gỡ lớp (newClassId = '') trên mọi chương trình đang thuộc lớp cũ. */
export function replaceClassOnAllPrograms(
  st: Student,
  oldClassId: string,
  newClassId: string,
  cls?: Partial<AdminClass>
): Student | null {
  const programs = getStudentPrograms(st).filter((p) => normKey(p.classId) === normKey(oldClassId));
  if (programs.length === 0) return null;
  let next = st;
  for (const p of programs) {
    next = updateStudentProgram(next, p.id, {
      classId: newClassId,
      ...(newClassId && cls
        ? {
            cohort: cls.cohort || p.cohort || '',
            department: cls.department || p.department,
            major: cls.major !== undefined ? cls.major : p.major,
          }
        : {}),
    });
  }
  return next;
}