/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  Student,
  Teacher,
  StudentAcademicStatus,
  TeacherWorkStatus,
  OfficerPermissionKey,
} from '../types.ts';

export const STUDENT_ACADEMIC_STATUSES: StudentAcademicStatus[] = [
  'Đang học',
  'Bảo lưu',
  'Tạm nghỉ',
  'Thôi học',
  'Đã tốt nghiệp',
];

export const STUDENT_AUTO_LOCK_STATUSES: StudentAcademicStatus[] = [
  'Bảo lưu',
  'Thôi học',
  'Đã tốt nghiệp',
];

export const TEACHER_WORK_STATUSES: TeacherWorkStatus[] = [
  'Đang công tác',
  'Nghỉ phép',
  'Nghỉ thai sản',
  'Tạm ngừng giảng dạy',
  'Đã nghỉ việc',
];

export const TEACHER_AUTO_LOCK_STATUSES: TeacherWorkStatus[] = [
  'Tạm ngừng giảng dạy',
  'Đã nghỉ việc',
];

export const TEACHER_DEGREES: string[] = [
  'Giảng viên',
  'Thạc sĩ',
  'Tiến sĩ',
  'Phó Giáo sư - Tiến sĩ',
  'Giáo sư - Tiến sĩ',
];

export function normalizeTeacherDegree(degree?: string): string {
  const trimmed = (degree || '').trim();
  if (!trimmed) return 'Thạc sĩ';
  if (trimmed === 'Phó Giáo sư') return 'Phó Giáo sư - Tiến sĩ';
  if (trimmed === 'Giáo sư') return 'Giáo sư - Tiến sĩ';
  return trimmed;
}

export function getTeacherDegreePrefix(degree?: string): string {
  const normalized = normalizeTeacherDegree(degree);
  switch (normalized) {
    case 'Giảng viên':
      return 'GV.';
    case 'Thạc sĩ':
      return 'ThS.';
    case 'Tiến sĩ':
      return 'TS.';
    case 'Phó Giáo sư - Tiến sĩ':
      return 'PGS.TS.';
    case 'Giáo sư - Tiến sĩ':
      return 'GS.TS.';
    default:
      return '';
  }
}

export function stripTeacherTitlePrefix(name: string): string {
  let clean = (name || '').trim();
  // GV. (Giảng viên) bắt buộc có dấu chấm để không cắt nhầm tên thật bắt đầu bằng "Gv..."
  const prefixPattern = /^(?:(?:GV\.|(?:PGS\.?\s*TS|GS\.?\s*TS|PGS|GS|ThS|TS|CN|KS)\.?)\s*)+/i;
  clean = clean.replace(prefixPattern, '').trim();
  return clean;
}

export function formatTeacherNameWithTitle(rawName: string, degree?: string): string {
  const cleanName = stripTeacherTitlePrefix(rawName);
  if (!cleanName) return '';
  const prefix = getTeacherDegreePrefix(degree);
  return prefix ? `${prefix}${cleanName}` : cleanName;
}

export function isStudentStatusAutoLocked(status?: StudentAcademicStatus): boolean {
  const resolved = status || 'Đang học';
  return STUDENT_AUTO_LOCK_STATUSES.includes(resolved);
}

export function isTeacherStatusAutoLocked(status?: TeacherWorkStatus): boolean {
  const resolved = status || 'Đang công tác';
  return TEACHER_AUTO_LOCK_STATUSES.includes(resolved);
}

/**
 * Một chương trình phụ có bị khóa theo ngành học chính không:
 * ngành chính bị khóa vì Bảo lưu / Thôi học -> mọi chương trình khác khóa theo.
 * Riêng ngành chính "Đã tốt nghiệp" thì các chương trình khác vẫn giữ trạng thái riêng.
 */
export function isLockedByPrimaryProgram(primaryStatus?: StudentAcademicStatus): boolean {
  const resolved = primaryStatus || 'Đang học';
  return isStudentStatusAutoLocked(resolved) && resolved !== 'Đã tốt nghiệp';
}

export function computeStudentLockState(
  student: Pick<Student, 'academicStatus' | 'lockedManually' | 'isLocked'> & Partial<Pick<Student, 'extraPrograms'>>
) {
  const status: StudentAcademicStatus = student.academicStatus || 'Đang học';
  const hasActiveExtraProgram = (student.extraPrograms || []).some(
    (p) => !isStudentStatusAutoLocked(p.academicStatus || 'Đang học')
  );
  // Ngành chính đã tốt nghiệp nhưng vẫn còn chương trình khác đang học -> tài khoản vẫn hoạt động
  const statusAutoLocked =
    isStudentStatusAutoLocked(status) && !(status === 'Đã tốt nghiệp' && hasActiveExtraProgram);
  const lockedManually =
    student.lockedManually !== undefined
      ? Boolean(student.lockedManually)
      : Boolean(student.isLocked && !statusAutoLocked);
  const isLocked = lockedManually || statusAutoLocked;

  return {
    academicStatus: status,
    lockedManually,
    statusAutoLocked,
    isLocked,
  };
}

export function computeTeacherLockState(teacher: Pick<Teacher, 'workStatus' | 'lockedManually' | 'isLocked'>) {
  const status: TeacherWorkStatus = teacher.workStatus || 'Đang công tác';
  const statusAutoLocked = isTeacherStatusAutoLocked(status);
  const lockedManually =
    teacher.lockedManually !== undefined
      ? Boolean(teacher.lockedManually)
      : Boolean(teacher.isLocked && !statusAutoLocked);
  const isLocked = lockedManually || statusAutoLocked;

  return {
    workStatus: status,
    lockedManually,
    statusAutoLocked,
    isLocked,
  };
}

export function normalizeStudentLock(student: Student): Student {
  const state = computeStudentLockState(student);
  return {
    ...student,
    academicStatus: state.academicStatus,
    lockedManually: state.lockedManually,
    isLocked: state.isLocked,
  };
}

export function normalizeTeacherLock(teacher: Teacher): Teacher {
  const state = computeTeacherLockState(teacher);
  return {
    ...teacher,
    workStatus: state.workStatus,
    lockedManually: state.lockedManually,
    isLocked: state.isLocked,
  };
}

export interface OfficerPermissionDefinition {
  key: OfficerPermissionKey;
  label: string;
  description: string;
  group: string;
}

export const OFFICER_PERMISSION_DEFINITIONS: OfficerPermissionDefinition[] = [
  {
    key: 'face_id',
    label: 'Sổ tay Face ID & Thu mẫu',
    description: 'Quản lý dữ liệu khuôn mặt, ảnh thẻ và thu mẫu sinh trắc học sinh viên',
    group: 'Sinh trắc học',
  },
  {
    key: 'org_departments',
    label: 'Quản lý Khoa & Chuyên ngành',
    description: 'Thêm, sửa, khóa/mở khóa Khoa và quản lý danh sách chuyên ngành',
    group: 'Tổ chức & Hồ sơ',
  },
  {
    key: 'org_classes',
    label: 'Quản lý Lớp hành chính',
    description: 'Tạo lớp, gán cố vấn học tập, thêm/chuyển/gỡ sinh viên khỏi lớp',
    group: 'Tổ chức & Hồ sơ',
  },
  {
    key: 'profiles_students',
    label: 'Quản lý hồ sơ Sinh viên',
    description: 'Xem chi tiết, cập nhật trạng thái học tập, đặt lại mật khẩu và khóa/mở khóa SV',
    group: 'Tổ chức & Hồ sơ',
  },
  {
    key: 'profiles_teachers',
    label: 'Quản lý hồ sơ Giảng viên',
    description: 'Xem chi tiết, cập nhật bộ môn, học vị, trạng thái công tác và khóa/mở khóa GV',
    group: 'Tổ chức & Hồ sơ',
  },
  {
    key: 'permissions',
    label: 'Phân quyền Quản trị phụ',
    description: 'Tạo và phân quyền tài khoản cán bộ quản trị cấp dưới',
    group: 'Tổ chức & Hồ sơ',
  },
  {
    key: 'courses',
    label: 'Quản lý Học phần',
    description: 'Thiết lập danh mục môn học, tín chỉ theo Khoa và Khóa',
    group: 'Đào tạo',
  },
  {
    key: 'classes',
    label: 'Lớp học phần',
    description: 'Mở lớp học phần mới, phân công giảng viên và ghi danh sinh viên',
    group: 'Đào tạo',
  },
  {
    key: 'schedules',
    label: 'Lập lịch dạy',
    description: 'Sắp xếp buổi học, phòng học và kiểm tra trùng lịch giảng viên',
    group: 'Đào tạo',
  },
  {
    key: 'rooms',
    label: 'Quản lý Phòng học',
    description: 'Quản lý phòng lý thuyết, phòng thực hành và trạng thái bảo trì',
    group: 'Cơ sở vật chất',
  },
  {
    key: 'reports',
    label: 'Báo cáo Hệ thống',
    description: 'Xem toàn bộ 5 nhóm thống kê chuyên cần, Face ID và xuất báo cáo',
    group: 'Báo cáo',
  },
];