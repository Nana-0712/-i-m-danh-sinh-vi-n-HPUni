/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  Search, Sliders, Plus, Eye, EyeOff, Key, Lock, Unlock,
  X, CheckCircle, ScanFace, BookOpen, Trash2, Save, User, MapPin,
  Pencil, Download, Upload
} from 'lucide-react';
import {
  Student,
  Teacher,
  Department,
  ClassSection,
  AdminClass,
  StudentAcademicStatus,
  TeacherWorkStatus,
} from '../types.ts';
import { extractCohort } from '../data.ts';
import {
  STUDENT_ACADEMIC_STATUSES,
  TEACHER_WORK_STATUSES,
  TEACHER_DEGREES,
  isStudentStatusAutoLocked,
  isTeacherStatusAutoLocked,
  computeStudentLockState,
  computeTeacherLockState,
  formatTeacherNameWithTitle,
  normalizeTeacherDegree,
  stripTeacherTitlePrefix,
} from '../lib/accountLock.ts';
import DepartmentMajorMegaMenu from './DepartmentMajorMegaMenu.tsx';
import AvatarImage from './AvatarImage.tsx';
import { exportTableToExcel } from '../lib/excelExport.ts';
import { normalizeAvatarUrl, compressAvatarFileToDataUrl } from '../lib/imageUrl.ts';
import {
  STUDENT_ID_LENGTH,
  TEACHER_ID_LENGTH,
  generateUniqueSchoolEmail,
  generateUniqueStudentId,
  generateUniqueTeacherId,
  generateUniqueTeacherUsername,
  isCurrentSchoolEmail,
  isSchoolEmail,
  isValidEmailFormat,
  isValidStudentId,
  isValidTeacherId,
  resolveRecoveryEmail,
  maskEmail,
  resolveSchoolEmail,
  resolveTeacherUsername,
} from '../lib/emailUtils.ts';

interface ProfileDirectorySectionProps {
  mode: 'student' | 'teacher';
  students: Student[];
  teachers: Teacher[];
  departments: Department[];
  adminClasses: AdminClass[];
  classSections: ClassSection[];
  onAddStudent: (s: Student) => void;
  onUpdateStudent: (s: Student, previousId?: string) => void;
  onDeleteStudent: (id: string) => void;
  onAddTeacher: (t: Teacher) => void;
  onUpdateTeacher: (t: Teacher, previousId?: string) => void;
  onDeleteTeacher: (id: string) => void;
  triggerConfirm: (title: string, message: string, onConfirm: () => void) => void;
  triggerAlert: (title: string, message: string, onClose?: () => void) => void;
}

export default function ProfileDirectorySection({
  mode,
  students,
  teachers,
  departments,
  adminClasses,
  classSections,
  onAddStudent,
  onUpdateStudent,
  onDeleteStudent,
  onAddTeacher,
  onUpdateTeacher,
  onDeleteTeacher,
  triggerConfirm,
  triggerAlert,
}: ProfileDirectorySectionProps) {
  // Search & Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [majorFilter, setMajorFilter] = useState('ALL');
  const [cohortFilter, setCohortFilter] = useState('ALL');
  const [classFilter, setClassFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [lockFilter, setLockFilter] = useState<'ALL' | 'OPEN' | 'LOCKED'>('ALL');

  // Create Modal state
  const [showCreateModal, setShowCreateModal] = useState(false);

  // Student Create Form
  const [newSId, setNewSId] = useState('');
  const [newSName, setNewSName] = useState('');
  const [newSEmail, setNewSEmail] = useState('');
  const [newSEmailEdited, setNewSEmailEdited] = useState(false);
  const [newSRecoveryEmail, setNewSRecoveryEmail] = useState('');
  const [newSPhone, setNewSPhone] = useState('');
  const [newSAddress, setNewSAddress] = useState('');
  const [newSDept, setNewSDept] = useState('');
  const [newSMajor, setNewSMajor] = useState('');
  const [newSCohort, setNewSCohort] = useState('K21');
  const [newSClassId, setNewSClassId] = useState('');
  const [newSDob, setNewSDob] = useState('2003-01-01');
  const [newSStatus, setNewSStatus] = useState<StudentAcademicStatus>('Đang học');
  const [newSStatusReason, setNewSStatusReason] = useState('');
  const [newSPassword, setNewSPassword] = useState('password');

  // Teacher Create Form
  const [newTId, setNewTId] = useState('');
  const [newTUsername, setNewTUsername] = useState('');
  const [newTUsernameEdited, setNewTUsernameEdited] = useState(false);
  const [newTName, setNewTName] = useState('');
  const [newTEmail, setNewTEmail] = useState('');
  const [newTEmailEdited, setNewTEmailEdited] = useState(false);
  const [newTRecoveryEmail, setNewTRecoveryEmail] = useState('');
  const [newTPhone, setNewTPhone] = useState('');
  const [newTDob, setNewTDob] = useState('');
  const [newTAddress, setNewTAddress] = useState('');
  const [newTDept, setNewTDept] = useState('');
  const [newTDegree, setNewTDegree] = useState('Thạc sĩ');
  const [newTStatus, setNewTStatus] = useState<TeacherWorkStatus>('Đang công tác');
  const [newTPassword, setNewTPassword] = useState('password');

  // Detail Modal State ('view' = row click read-only, 'edit' = Sửa action)
  const [detailMode, setDetailMode] = useState<'view' | 'edit'>('view');
  const [detailStudent, setDetailStudent] = useState<Student | null>(null);
  const [detailTeacher, setDetailTeacher] = useState<Teacher | null>(null);
  const isViewOnly = detailMode === 'view';

  // Detail Modal Editable Fields (Student)
  const [dSId, setDSId] = useState('');
  const [dSName, setDSName] = useState('');
  const [dSDob, setDSDob] = useState('');
  const [dSAddress, setDSAddress] = useState('');
  const [dSEmail, setDSEmail] = useState('');
  const [dSEmailEdited, setDSEmailEdited] = useState(false);
  const [dSRecoveryEmail, setDSRecoveryEmail] = useState('');
  const [dSRecoveryChanging, setDSRecoveryChanging] = useState(false);
  const [dSPhone, setDSPhone] = useState('');
  const [dSDept, setDSDept] = useState('');
  const [dSMajor, setDSMajor] = useState('');
  const [dSClassId, setDSClassId] = useState('');
  const [dSCohort, setDSCohort] = useState('');
  const [dSAvatarUrl, setDSAvatarUrl] = useState('');
  const [dSStatus, setDSStatus] = useState<StudentAcademicStatus>('Đang học');
  const [dSStatusReason, setDSStatusReason] = useState('');
  const [dSPassword, setDSPassword] = useState('password');
  const [dSLockedManually, setDSLockedManually] = useState(false);

  // Detail Modal Editable Fields (Teacher)
  const [dTId, setDTId] = useState('');
  const [dTUsername, setDTUsername] = useState('');
  const [dTUsernameEdited, setDTUsernameEdited] = useState(false);
  const [dTName, setDTName] = useState('');
  const [dTAddress, setDTAddress] = useState('');
  const [dTDob, setDTDob] = useState('');
  const [dTEmail, setDTEmail] = useState('');
  const [dTEmailEdited, setDTEmailEdited] = useState(false);
  const [dTRecoveryEmail, setDTRecoveryEmail] = useState('');
  const [dTRecoveryChanging, setDTRecoveryChanging] = useState(false);
  const [dTPhone, setDTPhone] = useState('');
  const [dTDept, setDTDept] = useState('');
  const [dTDegree, setDTDegree] = useState('');
  const [dTAvatarUrl, setDTAvatarUrl] = useState('');
  const [dTStatus, setDTStatus] = useState<TeacherWorkStatus>('Đang công tác');
  const [dTPassword, setTDetailPassword] = useState('password');
  const [dTLockedManually, setDTLockedManually] = useState(false);

  const [showNewSPassword, setShowNewSPassword] = useState(false);
  const [showNewTPassword, setShowNewTPassword] = useState(false);

  const allExistingEmails = [
    ...students.map((s) => s.email),
    ...teachers.map((t) => t.email),
  ];
  const allExistingTeacherUsernames = teachers.map((t) =>
    resolveTeacherUsername(t, departments)
  );

  const deptNames = Array.from(
    new Set([
      ...departments.map((d) => d.name),
      ...students.map((s) => s.department).filter(Boolean),
      ...teachers.map((t) => t.department).filter(Boolean),
    ])
  ).sort((a, b) => a.localeCompare(b, 'vi'));

  const getMajorsForDept = (deptName: string): string[] =>
    departments.find((d) => d.name === deptName)?.majors || [];

  const studentMajorsByDept = students.reduce<Record<string, string[]>>((acc, s) => {
    if (s.department && s.major) {
      if (!acc[s.department]) acc[s.department] = [];
      if (!acc[s.department].includes(s.major)) acc[s.department].push(s.major);
    }
    return acc;
  }, {});

  const cohortFilterOptions = Array.from(
    new Set([
      ...adminClasses.map((c) => c.cohort).filter(Boolean),
      ...students.map((s) => extractCohort(s.classId, s.cohort)).filter(Boolean),
    ])
  ).sort();

  const classFilterOptions = Array.from(
    new Set([
      ...adminClasses
        .filter(
          (c) =>
            (deptFilter === 'ALL' || c.department === deptFilter) &&
            (cohortFilter === 'ALL' || c.cohort === cohortFilter)
        )
        .map((c) => c.id),
      ...students
        .filter(
          (s) =>
            (deptFilter === 'ALL' || s.department === deptFilter) &&
            (cohortFilter === 'ALL' || extractCohort(s.classId, s.cohort) === cohortFilter)
        )
        .map((s) => s.classId)
        .filter(Boolean),
    ])
  ).sort((a, b) => a.localeCompare(b, 'vi'));

  const openCreateModal = () => {
    if (mode === 'student') {
      setNewSId(generateUniqueStudentId(students.map((s) => s.id)));
      setNewSName('');
      setNewSEmail('');
      setNewSEmailEdited(false);
      setNewSRecoveryEmail('');
      setNewSPhone('');
      setNewSAddress('');
      const firstDept = deptNames[0] || '';
      setNewSDept(firstDept);
      setNewSMajor('');
      setNewSCohort('');
      const matchingCls = firstDept ? adminClasses.find((c) => c.department === firstDept) : undefined;
      setNewSClassId(matchingCls?.id || '');
      setNewSDob('2003-01-01');
      setNewSStatus('Đang học');
      setNewSStatusReason('');
      setNewSPassword('password');
      setShowNewSPassword(false);
    } else {
      setNewTId(generateUniqueTeacherId(teachers.map((t) => t.id)));
      setNewTUsername('');
      setNewTUsernameEdited(false);
      setNewTName('');
      setNewTEmail('');
      setNewTEmailEdited(false);
      setNewTRecoveryEmail('');
      setNewTPhone('');
      setNewTDob('');
      setNewTAddress('');
      setNewTDept(deptNames[0] || '');
      setNewTDegree('Thạc sĩ');
      setNewTStatus('Đang công tác');
      setNewTPassword('password');
      setShowNewTPassword(false);
    }
    setShowCreateModal(true);
  };

  const handleCreateStudentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanId = newSId.replace(/\D/g, '').trim();
    const cleanName = newSName.trim();
    if (!cleanId || !cleanName) {
      triggerAlert('Thiếu thông tin', 'Vui lòng nhập đầy đủ Mã sinh viên (12 số) và Họ tên.');
      return;
    }
    if (!isValidStudentId(cleanId)) {
      triggerAlert(
        'Mã sinh viên không hợp lệ',
        `Mã sinh viên phải gồm đúng ${STUDENT_ID_LENGTH} chữ số (VD: 202600000001).`
      );
      return;
    }
    if (!newSDept.trim()) {
      triggerAlert('Thiếu thông tin Khoa', 'Vui lòng chọn Khoa đào tạo cho sinh viên (tạo Khoa trước nếu chưa có).');
      return;
    }
    const dupStudent = students.some((s) => s.id.trim().toUpperCase() === cleanId);
    const dupTeacher = teachers.some((t) => t.id.trim().toUpperCase() === cleanId);
    if (dupStudent || dupTeacher) {
      triggerAlert(
        'Trùng mã tài khoản',
        dupStudent
          ? `Mã sinh viên "${cleanId}" đã tồn tại trên hệ thống.`
          : `Mã "${cleanId}" đã được sử dụng cho hồ sơ Giảng viên. Không được trùng mã sinh viên và giảng viên.`
      );
      return;
    }

    const deptMajors = getMajorsForDept(newSDept.trim());
    if (deptMajors.length > 0 && !newSMajor.trim()) {
      triggerAlert(
        'Thiếu chuyên ngành',
        `Khoa "${newSDept.trim()}" đã cấu hình chuyên ngành. Vui lòng chọn chuyên ngành cho sinh viên.`
      );
      return;
    }

    const cleanSchoolEmail = (
      newSEmail.trim() || generateUniqueSchoolEmail(cleanName, allExistingEmails)
    ).toLowerCase();
    if (cleanSchoolEmail && (!isValidEmailFormat(cleanSchoolEmail) || !isCurrentSchoolEmail(cleanSchoolEmail))) {
      triggerAlert('Email trường cấp không hợp lệ', 'Vui lòng nhập đúng định dạng email trường cấp (VD: linhnk@hpuni.edu.vn).');
      return;
    }

    const cleanRecoveryEmail = newSRecoveryEmail.trim();
    if (cleanRecoveryEmail && (!isValidEmailFormat(cleanRecoveryEmail) || isSchoolEmail(cleanRecoveryEmail))) {
      triggerAlert('Gmail khôi phục không hợp lệ', 'Gmail khôi phục mật khẩu phải là email cá nhân hợp lệ (không dùng email @hpuni.edu.vn).');
      return;
    }

    const needsReason =
      newSStatus === 'Bảo lưu' || newSStatus === 'Tạm nghỉ' || newSStatus === 'Thôi học';
    const autoLocked = isStudentStatusAutoLocked(newSStatus);
    const created: Student = {
      id: cleanId,
      name: cleanName,
      email: cleanSchoolEmail,
      recoveryEmail: cleanRecoveryEmail || undefined,
      classId: newSClassId.trim(),
      cohort: extractCohort(newSClassId, newSCohort) || newSCohort.trim().toUpperCase(),
      dob: newSDob,
      phone: newSPhone.trim(),
      address: newSAddress.trim(),
      department: newSDept.trim(),
      major: deptMajors.length > 0 ? newSMajor.trim() : undefined,
      facialTemplateRegistered: false,
      trainingScore: 80,
      trainingGrade: 'Tốt',
      password: newSPassword || 'password',
      academicStatus: newSStatus,
      academicStatusReason: needsReason && newSStatusReason.trim() ? newSStatusReason.trim() : undefined,
      lockedManually: false,
      isLocked: autoLocked,
      needsPasswordReset: true,
      needsProfileSetup: true,
      enrolledClassIds: [],
    };
    onAddStudent(created);
    triggerAlert(
      'Lưu thành công',
      `Đã thêm hồ sơ sinh viên ${cleanName} (${cleanId}).\n• Email trường cấp: ${cleanSchoolEmail || '—'}`,
      () => setShowCreateModal(false)
    );
  };

  const handleCreateTeacherSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanId = newTId.replace(/\D/g, '').trim();
    const cleanName = newTName.trim();
    if (!cleanId || !cleanName) {
      triggerAlert('Thiếu thông tin', 'Vui lòng nhập đầy đủ Mã giảng viên (4 số) và Họ tên.');
      return;
    }
    if (!isValidTeacherId(cleanId)) {
      triggerAlert(
        'Mã giảng viên không hợp lệ',
        `Mã giảng viên phải gồm đúng ${TEACHER_ID_LENGTH} chữ số (VD: 1001).`
      );
      return;
    }
    if (!newTDept.trim()) {
      triggerAlert('Thiếu thông tin Khoa', 'Vui lòng chọn Khoa công tác cho giảng viên (tạo Khoa trước nếu chưa có).');
      return;
    }
    const dupTeacher = teachers.some((t) => t.id.trim().toUpperCase() === cleanId);
    const dupStudent = students.some((s) => s.id.trim().toUpperCase() === cleanId);
    if (dupTeacher || dupStudent) {
      triggerAlert(
        'Trùng mã tài khoản',
        dupTeacher
          ? `Mã giảng viên "${cleanId}" đã tồn tại trên hệ thống.`
          : `Mã "${cleanId}" đã được sử dụng cho hồ sơ Sinh viên. Không được trùng mã sinh viên và giảng viên.`
      );
      return;
    }

    const cleanUsername = (
      newTUsername.trim().replace(/\s+/g, '') ||
      generateUniqueTeacherUsername(
        cleanName,
        newTDept.trim(),
        departments,
        allExistingTeacherUsernames
      )
    ).toLowerCase();
    if (!cleanUsername) {
      triggerAlert('Thiếu tên đăng nhập', 'Vui lòng nhập Tên đăng nhập cho giảng viên.');
      return;
    }
    const dupUsername = teachers.some(
      (t) => resolveTeacherUsername(t, departments) === cleanUsername
    );
    if (dupUsername) {
      triggerAlert(
        'Trùng tên đăng nhập',
        `Tên đăng nhập "${cleanUsername}" đã được sử dụng cho giảng viên khác.`
      );
      return;
    }

    const cleanSchoolEmail = (
      newTEmail.trim() || generateUniqueSchoolEmail(cleanName, allExistingEmails)
    ).toLowerCase();
    if (cleanSchoolEmail && (!isValidEmailFormat(cleanSchoolEmail) || !isCurrentSchoolEmail(cleanSchoolEmail))) {
      triggerAlert('Email trường cấp không hợp lệ', 'Vui lòng nhập đúng định dạng email trường cấp (VD: linhnk@hpuni.edu.vn).');
      return;
    }

    const cleanRecoveryEmail = newTRecoveryEmail.trim();
    if (cleanRecoveryEmail && (!isValidEmailFormat(cleanRecoveryEmail) || isSchoolEmail(cleanRecoveryEmail))) {
      triggerAlert('Gmail khôi phục không hợp lệ', 'Gmail khôi phục mật khẩu phải là email cá nhân hợp lệ (không dùng email @hpuni.edu.vn).');
      return;
    }

    const normalizedDegree = normalizeTeacherDegree(newTDegree);
    const formattedName = formatTeacherNameWithTitle(cleanName, normalizedDegree) || cleanName;
    const autoLocked = isTeacherStatusAutoLocked(newTStatus);
    const created: Teacher = {
      id: cleanId,
      username: cleanUsername,
      name: formattedName,
      email: cleanSchoolEmail,
      recoveryEmail: cleanRecoveryEmail || undefined,
      department: newTDept.trim(),
      degree: normalizedDegree,
      phone: newTPhone.trim(),
      address: newTAddress.trim(),
      dob: newTDob || undefined,
      password: newTPassword || 'password',
      workStatus: newTStatus,
      lockedManually: false,
      isLocked: autoLocked,
      needsPasswordReset: true,
      needsProfileSetup: true,
    };
    onAddTeacher(created);
    triggerAlert(
      'Lưu thành công',
      `Đã thêm hồ sơ giảng viên ${formattedName} (Mã GV: ${cleanId}).\n• Tên đăng nhập: ${cleanUsername}\n• Email trường cấp: ${cleanSchoolEmail || '—'}`,
      () => setShowCreateModal(false)
    );
  };

  const openStudentDetail = (st: Student, modalMode: 'view' | 'edit' = 'view') => {
    const lockInfo = computeStudentLockState(st);
    setDetailMode(modalMode);
    setDetailTeacher(null);
    setDetailStudent(st);
    setDSId(st.id || '');
    setDSName(st.name || '');
    setDSDob(st.dob || '');
    setDSAddress(st.address || '');
    setDSEmail(resolveSchoolEmail(st));
    setDSEmailEdited(false);
    setDSRecoveryEmail(resolveRecoveryEmail(st));
    setDSRecoveryChanging(false);
    setDSPhone(st.phone || '');
    setDSDept(st.department || '');
    setDSMajor(st.major || '');
    setDSClassId(st.classId || '');
    setDSCohort(extractCohort(st.classId, st.cohort));
    setDSAvatarUrl(st.avatarUrl || '');
    setDSStatus(lockInfo.academicStatus);
    setDSStatusReason(st.academicStatusReason || '');
    setDSPassword(st.password || 'password');
    setDSLockedManually(lockInfo.lockedManually);
  };

  const openTeacherDetail = (tc: Teacher, modalMode: 'view' | 'edit' = 'view') => {
    const lockInfo = computeTeacherLockState(tc);
    setDetailMode(modalMode);
    setDetailStudent(null);
    setDetailTeacher(tc);
    setDTId(tc.id || '');
    setDTUsername(resolveTeacherUsername(tc, departments));
    setDTUsernameEdited(false);
    setDTName(stripTeacherTitlePrefix(tc.name) || tc.name);
    setDTAddress(tc.address || '');
    setDTDob(tc.dob || '');
    setDTEmail(resolveSchoolEmail(tc));
    setDTEmailEdited(false);
    setDTRecoveryEmail(resolveRecoveryEmail(tc));
    setDTRecoveryChanging(false);
    setDTPhone(tc.phone || '');
    setDTDept(tc.department || '');
    setDTDegree(normalizeTeacherDegree(tc.degree));
    setDTAvatarUrl(tc.avatarUrl || '');
    setDTStatus(lockInfo.workStatus);
    setTDetailPassword(tc.password || 'password');
    setDTLockedManually(lockInfo.lockedManually);
  };

  const handleSaveStudentDetail = (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailStudent) return;
    const cleanId = dSId.replace(/\D/g, '').trim();
    const cleanName = dSName.trim();
    if (!cleanId || !cleanName) {
      triggerAlert('Thiếu thông tin', 'Vui lòng nhập đầy đủ Mã sinh viên (12 số) và Họ và tên.');
      return;
    }
    if (!isValidStudentId(cleanId)) {
      triggerAlert(
        'Mã sinh viên không hợp lệ',
        `Mã sinh viên phải gồm đúng ${STUDENT_ID_LENGTH} chữ số (VD: 202600000001).`
      );
      return;
    }
    const dupStudent = students.some(
      (s) => s.id !== detailStudent.id && s.id.trim().toUpperCase() === cleanId
    );
    const dupTeacher = teachers.some((t) => t.id.trim().toUpperCase() === cleanId);
    if (dupStudent || dupTeacher) {
      triggerAlert(
        'Trùng mã tài khoản',
        dupStudent
          ? `Mã sinh viên "${cleanId}" đã tồn tại trên hệ thống.`
          : `Mã "${cleanId}" đã được sử dụng cho hồ sơ Giảng viên. Không được trùng mã sinh viên và giảng viên.`
      );
      return;
    }

    const deptMajors = getMajorsForDept(dSDept.trim());
    if (deptMajors.length > 0 && !dSMajor.trim()) {
      triggerAlert(
        'Thiếu chuyên ngành',
        `Khoa "${dSDept.trim()}" đã cấu hình chuyên ngành. Vui lòng chọn chuyên ngành cho sinh viên.`
      );
      return;
    }

    const cleanSchoolEmail = (
      dSEmail.trim() ||
      generateUniqueSchoolEmail(cleanName, allExistingEmails, detailStudent.email)
    ).toLowerCase();
    if (cleanSchoolEmail && (!isValidEmailFormat(cleanSchoolEmail) || !isCurrentSchoolEmail(cleanSchoolEmail))) {
      triggerAlert('Email trường cấp không hợp lệ', 'Vui lòng nhập đúng định dạng email trường cấp (VD: linhnk@hpuni.edu.vn).');
      return;
    }

    const cleanRecoveryEmail = dSRecoveryEmail.trim();
    if (cleanRecoveryEmail && (!isValidEmailFormat(cleanRecoveryEmail) || isSchoolEmail(cleanRecoveryEmail))) {
      triggerAlert('Gmail khôi phục không hợp lệ', 'Gmail khôi phục mật khẩu phải là email cá nhân hợp lệ (không dùng email @hpuni.edu.vn).');
      return;
    }

    const trimmedAvatar = dSAvatarUrl.trim();
    const normalizedAvatar = trimmedAvatar ? normalizeAvatarUrl(trimmedAvatar) : '';
    if (trimmedAvatar && !normalizedAvatar) {
      triggerAlert('Đường dẫn ảnh không hợp lệ', 'Vui lòng nhập link ảnh hợp lệ hoặc sử dụng nút Tải ảnh thẻ.');
      return;
    }

    const needsReason =
      dSStatus === 'Bảo lưu' || dSStatus === 'Tạm nghỉ' || dSStatus === 'Thôi học';
    const statusAutoLocked = isStudentStatusAutoLocked(dSStatus);
    const effectiveIsLocked = dSLockedManually || statusAutoLocked;
    const preservedClassId = detailStudent.classId || '';
    const resolvedCohort =
      dSCohort.trim().toUpperCase() || extractCohort(preservedClassId, detailStudent.cohort);

    const updated: Student = {
      ...detailStudent,
      id: cleanId,
      name: cleanName,
      dob: dSDob,
      address: dSAddress.trim(),
      email: cleanSchoolEmail,
      recoveryEmail: cleanRecoveryEmail || undefined,
      phone: dSPhone.trim(),
      department: dSDept.trim(),
      major: deptMajors.length > 0 ? dSMajor.trim() : dSMajor.trim() || undefined,
      classId: preservedClassId,
      cohort: resolvedCohort,
      avatarUrl: normalizedAvatar || undefined,
      academicStatus: dSStatus,
      academicStatusReason: needsReason && dSStatusReason.trim() ? dSStatusReason.trim() : undefined,
      password: dSPassword || 'password',
      lockedManually: dSLockedManually,
      isLocked: effectiveIsLocked,
    };

    const prevLockInfo = computeStudentLockState(detailStudent);
    const prevCohort = extractCohort(detailStudent.classId, detailStudent.cohort);
    const prevRecovery = resolveRecoveryEmail(detailStudent);
    const prevSchoolEmail = resolveSchoolEmail(detailStudent);
    const changes: string[] = [];

    if (detailStudent.id !== updated.id) {
      changes.push(`Mã sinh viên: ${detailStudent.id} → ${updated.id}`);
    }
    if ((detailStudent.name || '').trim() !== updated.name) {
      changes.push(`Họ và tên: ${detailStudent.name || 'Trống'} → ${updated.name}`);
    }
    if ((detailStudent.dob || '') !== (updated.dob || '')) {
      changes.push(`Ngày sinh: ${detailStudent.dob || 'Trống'} → ${updated.dob || 'Trống'}`);
    }
    if ((detailStudent.email || '').trim() !== updated.email) {
      changes.push(`Email trường cấp: ${detailStudent.email || prevSchoolEmail || 'Trống'} → ${updated.email || 'Trống'}`);
    }
    if (prevRecovery !== (updated.recoveryEmail || '')) {
      changes.push(`Gmail khôi phục: ${maskEmail(prevRecovery) || 'Trống'} → ${maskEmail(updated.recoveryEmail) || 'Trống'}`);
    }
    if ((detailStudent.phone || '').trim() !== (updated.phone || '')) {
      changes.push(`Số điện thoại: ${detailStudent.phone || 'Trống'} → ${updated.phone || 'Trống'}`);
    }
    if ((detailStudent.department || '').trim() !== (updated.department || '')) {
      changes.push(`Khoa đào tạo: ${detailStudent.department || 'Trống'} → ${updated.department || 'Trống'}`);
    }
    if ((detailStudent.major || '').trim() !== (updated.major || '')) {
      changes.push(`Chuyên ngành: ${detailStudent.major || 'Trống'} → ${updated.major || 'Trống'}`);
    }
    if (prevCohort !== (updated.cohort || '')) {
      changes.push(`Khóa: ${prevCohort || 'Trống'} → ${updated.cohort || 'Trống'}`);
    }
    if (prevLockInfo.academicStatus !== dSStatus) {
      changes.push(`Trạng thái học tập: ${prevLockInfo.academicStatus} → ${dSStatus}`);
    }
    if ((detailStudent.academicStatusReason || '').trim() !== (updated.academicStatusReason || '')) {
      changes.push(`Lý do trạng thái: ${detailStudent.academicStatusReason || 'Trống'} → ${updated.academicStatusReason || 'Trống'}`);
    }
    if ((detailStudent.password || 'password') !== (updated.password || 'password')) {
      changes.push('Mật khẩu tài khoản: Đã cập nhật mật khẩu mới');
    }
    if ((detailStudent.address || '').trim() !== (updated.address || '')) {
      changes.push(`Địa chỉ: ${detailStudent.address || 'Trống'} → ${updated.address || 'Trống'}`);
    }
    if ((detailStudent.avatarUrl || '') !== (updated.avatarUrl || '')) {
      changes.push(updated.avatarUrl ? 'Ảnh thẻ: Đã cập nhật ảnh thẻ mới' : 'Ảnh thẻ: Đã xóa ảnh thẻ');
    }
    if (prevLockInfo.lockedManually !== dSLockedManually) {
      changes.push(
        `Khóa tài khoản thủ công: ${prevLockInfo.lockedManually ? 'Bật' : 'Tắt'} → ${
          dSLockedManually ? 'Bật' : 'Tắt'
        }`
      );
    }

    onUpdateStudent(updated, detailStudent.id);
    setDetailStudent(updated);
    const changeSummary =
      changes.length > 0
        ? `Đã cập nhật hồ sơ sinh viên ${updated.name} (${updated.id}).\n\nCác mục đã chỉnh sửa:\n${changes
            .map((item) => `• ${item}`)
            .join('\n')}`
        : `Hồ sơ sinh viên ${updated.name} (${updated.id}) không có mục nào thay đổi.`;
    triggerAlert('Lưu thành công', changeSummary, () => setDetailStudent(null));
  };

  const handleSaveTeacherDetail = (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailTeacher) return;
    const cleanId = dTId.replace(/\D/g, '').trim();
    const cleanBaseName = stripTeacherTitlePrefix(dTName.trim()) || dTName.trim();
    if (!cleanId || !cleanBaseName) {
      triggerAlert('Thiếu thông tin', 'Vui lòng nhập đầy đủ Mã giảng viên (4 số) và Họ và tên giảng viên.');
      return;
    }
    if (!isValidTeacherId(cleanId)) {
      triggerAlert(
        'Mã giảng viên không hợp lệ',
        `Mã giảng viên phải gồm đúng ${TEACHER_ID_LENGTH} chữ số (VD: 1001).`
      );
      return;
    }
    const dupTeacher = teachers.some(
      (t) => t.id !== detailTeacher.id && t.id.trim().toUpperCase() === cleanId
    );
    const dupStudent = students.some((s) => s.id.trim().toUpperCase() === cleanId);
    if (dupTeacher || dupStudent) {
      triggerAlert(
        'Trùng mã tài khoản',
        dupTeacher
          ? `Mã giảng viên "${cleanId}" đã tồn tại trên hệ thống.`
          : `Mã "${cleanId}" đã được sử dụng cho hồ sơ Sinh viên. Không được trùng mã sinh viên và giảng viên.`
      );
      return;
    }

    const prevUsername = resolveTeacherUsername(detailTeacher, departments);
    const cleanUsername = (
      dTUsername.trim().replace(/\s+/g, '') ||
      generateUniqueTeacherUsername(
        cleanBaseName,
        dTDept.trim(),
        departments,
        allExistingTeacherUsernames,
        prevUsername
      )
    ).toLowerCase();
    if (!cleanUsername) {
      triggerAlert('Thiếu tên đăng nhập', 'Vui lòng nhập Tên đăng nhập cho giảng viên.');
      return;
    }
    const dupUsername = teachers.some(
      (t) => t.id !== detailTeacher.id && resolveTeacherUsername(t, departments) === cleanUsername
    );
    if (dupUsername) {
      triggerAlert(
        'Trùng tên đăng nhập',
        `Tên đăng nhập "${cleanUsername}" đã được sử dụng cho giảng viên khác.`
      );
      return;
    }

    const cleanSchoolEmail = (
      dTEmail.trim() ||
      generateUniqueSchoolEmail(cleanBaseName, allExistingEmails, detailTeacher.email)
    ).toLowerCase();
    if (cleanSchoolEmail && (!isValidEmailFormat(cleanSchoolEmail) || !isCurrentSchoolEmail(cleanSchoolEmail))) {
      triggerAlert('Email trường cấp không hợp lệ', 'Vui lòng nhập đúng định dạng email trường cấp (VD: linhnk@hpuni.edu.vn).');
      return;
    }

    const cleanRecoveryEmail = dTRecoveryEmail.trim();
    if (cleanRecoveryEmail && (!isValidEmailFormat(cleanRecoveryEmail) || isSchoolEmail(cleanRecoveryEmail))) {
      triggerAlert('Gmail khôi phục không hợp lệ', 'Gmail khôi phục mật khẩu phải là email cá nhân hợp lệ (không dùng email @hpuni.edu.vn).');
      return;
    }

    const trimmedAvatar = dTAvatarUrl.trim();
    const normalizedAvatar = trimmedAvatar ? normalizeAvatarUrl(trimmedAvatar) : '';
    if (trimmedAvatar && !normalizedAvatar) {
      triggerAlert('Đường dẫn ảnh không hợp lệ', 'Vui lòng nhập link ảnh hợp lệ hoặc sử dụng nút Tải ảnh thẻ.');
      return;
    }
    const statusAutoLocked = isTeacherStatusAutoLocked(dTStatus);
    const effectiveIsLocked = dTLockedManually || statusAutoLocked;
    const normalizedDegree = normalizeTeacherDegree(dTDegree);
    const formattedName =
      formatTeacherNameWithTitle(cleanBaseName, normalizedDegree) || detailTeacher.name;

    const updated: Teacher = {
      ...detailTeacher,
      id: cleanId,
      username: cleanUsername,
      name: formattedName,
      address: dTAddress.trim(),
      dob: dTDob || undefined,
      email: cleanSchoolEmail,
      recoveryEmail: cleanRecoveryEmail || undefined,
      phone: dTPhone.trim(),
      department: dTDept.trim(),
      degree: normalizedDegree,
      avatarUrl: normalizedAvatar || undefined,
      workStatus: dTStatus,
      password: dTPassword || 'password',
      lockedManually: dTLockedManually,
      isLocked: effectiveIsLocked,
    };

    const prevLockInfo = computeTeacherLockState(detailTeacher);
    const prevBaseName = stripTeacherTitlePrefix(detailTeacher.name) || detailTeacher.name;
    const prevDegree = normalizeTeacherDegree(detailTeacher.degree);
    const prevRecovery = resolveRecoveryEmail(detailTeacher);
    const prevSchoolEmail = resolveSchoolEmail(detailTeacher);
    const changes: string[] = [];

    if (detailTeacher.id !== updated.id) {
      changes.push(`Mã giảng viên: ${detailTeacher.id} → ${updated.id}`);
    }
    if (prevUsername !== cleanUsername) {
      changes.push(`Tên đăng nhập: ${prevUsername || 'Trống'} → ${cleanUsername}`);
    }
    if (prevBaseName.trim() !== cleanBaseName) {
      changes.push(`Họ và tên: ${prevBaseName.trim()} → ${cleanBaseName}`);
    }
    if ((detailTeacher.email || '').trim() !== updated.email) {
      changes.push(`Email trường cấp: ${detailTeacher.email || prevSchoolEmail || 'Trống'} → ${updated.email || 'Trống'}`);
    }
    if (prevRecovery !== (updated.recoveryEmail || '')) {
      changes.push(`Gmail khôi phục: ${maskEmail(prevRecovery) || 'Trống'} → ${maskEmail(updated.recoveryEmail) || 'Trống'}`);
    }
    if ((detailTeacher.phone || '').trim() !== (updated.phone || '')) {
      changes.push(`Số điện thoại: ${detailTeacher.phone || 'Trống'} → ${updated.phone || 'Trống'}`);
    }
    if ((detailTeacher.department || '').trim() !== (updated.department || '')) {
      changes.push(`Khoa công tác: ${detailTeacher.department || 'Trống'} → ${updated.department || 'Trống'}`);
    }
    if (prevDegree !== normalizedDegree) {
      changes.push(`Học vị: ${prevDegree} → ${normalizedDegree}`);
    }
    if (prevLockInfo.workStatus !== dTStatus) {
      changes.push(`Trạng thái công tác: ${prevLockInfo.workStatus} → ${dTStatus}`);
    }
    if ((detailTeacher.password || 'password') !== (updated.password || 'password')) {
      changes.push('Mật khẩu tài khoản: Đã cập nhật mật khẩu mới');
    }
    if ((detailTeacher.address || '').trim() !== (updated.address || '')) {
      changes.push(`Địa chỉ: ${detailTeacher.address || 'Trống'} → ${updated.address || 'Trống'}`);
    }
    if ((detailTeacher.avatarUrl || '') !== (updated.avatarUrl || '')) {
      changes.push(updated.avatarUrl ? 'Ảnh thẻ: Đã cập nhật ảnh thẻ mới' : 'Ảnh thẻ: Đã xóa ảnh thẻ');
    }
    if (prevLockInfo.lockedManually !== dTLockedManually) {
      changes.push(
        `Khóa tài khoản thủ công: ${prevLockInfo.lockedManually ? 'Bật' : 'Tắt'} → ${
          dTLockedManually ? 'Bật' : 'Tắt'
        }`
      );
    }

    onUpdateTeacher(updated, detailTeacher.id);
    setDetailTeacher(updated);
    const changeSummary =
      changes.length > 0
        ? `Đã cập nhật hồ sơ giảng viên ${updated.name} (${updated.id}).\n\nCác mục đã chỉnh sửa:\n${changes
            .map((item) => `• ${item}`)
            .join('\n')}`
        : `Hồ sơ giảng viên ${updated.name} (${updated.id}) không có mục nào thay đổi.`;
    triggerAlert('Lưu thành công', changeSummary, () => setDetailTeacher(null));
  };

  // Filtered Lists
  const filteredStudents = students.filter((st) => {
    const lockInfo = computeStudentLockState(st);
    const stCohort = extractCohort(st.classId, st.cohort);
    const q = searchQuery.trim().toLowerCase();
    const matchSearch =
      !q ||
      st.id.toLowerCase().includes(q) ||
      st.name.toLowerCase().includes(q) ||
      (st.classId || '').toLowerCase().includes(q) ||
      (st.department || '').toLowerCase().includes(q) ||
      (st.major || '').toLowerCase().includes(q);
    const matchDept = deptFilter === 'ALL' || st.department === deptFilter;
    const matchMajor = majorFilter === 'ALL' || (st.major || '') === majorFilter;
    const matchCohort = cohortFilter === 'ALL' || stCohort === cohortFilter;
    const matchClass = classFilter === 'ALL' || (st.classId || '') === classFilter;
    const matchStatus = statusFilter === 'ALL' || lockInfo.academicStatus === statusFilter;
    const matchLock =
      lockFilter === 'ALL' ||
      (lockFilter === 'OPEN' && !lockInfo.isLocked) ||
      (lockFilter === 'LOCKED' && lockInfo.isLocked);
    return (
      matchSearch &&
      matchDept &&
      matchMajor &&
      matchCohort &&
      matchClass &&
      matchStatus &&
      matchLock
    );
  });

  const filteredTeachers = teachers.filter((tc) => {
    const lockInfo = computeTeacherLockState(tc);
    const q = searchQuery.trim().toLowerCase();
    const resolvedUsername = resolveTeacherUsername(tc, departments).toLowerCase();
    const matchSearch =
      !q ||
      tc.id.toLowerCase().includes(q) ||
      resolvedUsername.includes(q) ||
      tc.name.toLowerCase().includes(q) ||
      (tc.department || '').toLowerCase().includes(q);
    const matchDept = deptFilter === 'ALL' || tc.department === deptFilter;
    const matchStatus = statusFilter === 'ALL' || lockInfo.workStatus === statusFilter;
    const matchLock =
      lockFilter === 'ALL' ||
      (lockFilter === 'OPEN' && !lockInfo.isLocked) ||
      (lockFilter === 'LOCKED' && lockInfo.isLocked);
    return matchSearch && matchDept && matchStatus && matchLock;
  });

  const getTeacherClasses = (teacherId: string) =>
    classSections.filter(
      (c) => c.teacherId === teacherId || (c.teacherIds || []).includes(teacherId)
    );

  const getTeacherAdvisorClasses = (teacherId: string) =>
    adminClasses.filter((ac) => ac.advisorTeacherId === teacherId);

  const detailStudentLockEffective =
    dSLockedManually || isStudentStatusAutoLocked(dSStatus);
  const detailTeacherLockEffective =
    dTLockedManually || isTeacherStatusAutoLocked(dTStatus);

  const handleExportProfilesExcel = async () => {
    const today = new Date().toISOString().split('T')[0];
    if (mode === 'student') {
      await exportTableToExcel({
        fileName: `danh_sach_ho_so_sinh_vien_${today}`,
        sheetName: 'Ho so Sinh vien',
        title: 'DANH SÁCH HỒ SƠ SINH VIÊN',
        subtitle: `Tổng số bản ghi xuất: ${filteredStudents.length} sinh viên`,
        columns: [
          { header: 'STT', key: 'stt', align: 'center', minWidth: 8, maxWidth: 10 },
          { header: 'Mã SV', key: 'id', align: 'center', minWidth: 14, maxWidth: 18 },
          { header: 'Họ và Tên', key: 'name', align: 'left', minWidth: 22, maxWidth: 32 },
          { header: 'Ngày sinh', key: 'dob', align: 'center', minWidth: 14, maxWidth: 16 },
          { header: 'Khóa', key: 'cohort', align: 'center', minWidth: 10, maxWidth: 12 },
          { header: 'Lớp hành chính', key: 'classId', align: 'center', minWidth: 16, maxWidth: 22 },
          { header: 'Khoa đào tạo', key: 'department', align: 'left', minWidth: 22, maxWidth: 32 },
          { header: 'Chuyên ngành', key: 'major', align: 'left', minWidth: 20, maxWidth: 30 },
          { header: 'Email trường cấp', key: 'email', align: 'left', minWidth: 24, maxWidth: 34 },
          { header: 'Gmail khôi phục', key: 'recoveryEmail', align: 'left', minWidth: 24, maxWidth: 34 },
          { header: 'Số điện thoại', key: 'phone', align: 'center', minWidth: 14, maxWidth: 18 },
          { header: 'Địa chỉ', key: 'address', align: 'left', minWidth: 24, maxWidth: 40 },
          { header: 'Trạng thái học tập', key: 'academicStatus', align: 'center', minWidth: 18, maxWidth: 24 },
          { header: 'Tài khoản', key: 'accountLock', align: 'center', minWidth: 14, maxWidth: 18 },
          { header: 'Face ID', key: 'faceId', align: 'center', minWidth: 16, maxWidth: 20 },
        ],
        rows: filteredStudents.map((st, idx) => {
          const lockInfo = computeStudentLockState(st);
          return {
            stt: idx + 1,
            id: st.id,
            name: st.name,
            dob: st.dob || '—',
            cohort: extractCohort(st.classId, st.cohort) || '—',
            classId: st.classId || 'Chưa xếp lớp',
            department: st.department || '—',
            major: st.major || '—',
            email: resolveSchoolEmail(st) || '—',
            recoveryEmail: maskEmail(resolveRecoveryEmail(st)) || '—',
            phone: st.phone || '—',
            address: st.address || 'Chưa cập nhật',
            academicStatus: lockInfo.academicStatus,
            accountLock: lockInfo.isLocked ? 'Đã khóa' : 'Hoạt động',
            faceId: st.facialTemplateRegistered ? 'Đã đăng ký' : 'Chưa đăng ký',
          };
        }),
      });
      triggerAlert('Xuất Excel thành công', `Đã xuất ${filteredStudents.length} hồ sơ sinh viên.`);
      return;
    }

    await exportTableToExcel({
      fileName: `danh_sach_ho_so_giang_vien_${today}`,
      sheetName: 'Ho so Giang vien',
      title: 'DANH SÁCH HỒ SƠ GIẢNG VIÊN',
      subtitle: `Tổng số bản ghi xuất: ${filteredTeachers.length} giảng viên`,
      columns: [
        { header: 'STT', key: 'stt', align: 'center', minWidth: 8, maxWidth: 10 },
        { header: 'Mã GV', key: 'id', align: 'center', minWidth: 12, maxWidth: 14 },
        { header: 'Tên đăng nhập', key: 'username', align: 'left', minWidth: 22, maxWidth: 30 },
        { header: 'Họ và Tên', key: 'name', align: 'left', minWidth: 24, maxWidth: 34 },
        { header: 'Học vị', key: 'degree', align: 'left', minWidth: 18, maxWidth: 26 },
        { header: 'Khoa công tác', key: 'department', align: 'left', minWidth: 22, maxWidth: 32 },
        { header: 'Email trường cấp', key: 'email', align: 'left', minWidth: 24, maxWidth: 34 },
        { header: 'Gmail khôi phục', key: 'recoveryEmail', align: 'left', minWidth: 24, maxWidth: 34 },
        { header: 'Số điện thoại', key: 'phone', align: 'center', minWidth: 14, maxWidth: 18 },
        { header: 'Địa chỉ', key: 'address', align: 'left', minWidth: 24, maxWidth: 40 },
        { header: 'Số lớp đang dạy', key: 'classCount', align: 'center', minWidth: 16, maxWidth: 18 },
        { header: 'Trạng thái công tác', key: 'workStatus', align: 'center', minWidth: 20, maxWidth: 24 },
        { header: 'Tài khoản', key: 'accountLock', align: 'center', minWidth: 14, maxWidth: 18 },
      ],
      rows: filteredTeachers.map((tc, idx) => {
        const lockInfo = computeTeacherLockState(tc);
        return {
          stt: idx + 1,
          id: tc.id,
          username: resolveTeacherUsername(tc, departments) || '—',
          name: formatTeacherNameWithTitle(tc.name, tc.degree) || tc.name,
          degree: normalizeTeacherDegree(tc.degree),
          department: tc.department || '—',
          email: resolveSchoolEmail(tc) || '—',
          recoveryEmail: maskEmail(resolveRecoveryEmail(tc)) || '—',
          phone: tc.phone || '—',
          address: tc.address || 'Chưa cập nhật',
          classCount: getTeacherClasses(tc.id).length,
          workStatus: lockInfo.workStatus,
          accountLock: lockInfo.isLocked ? 'Đã khóa' : 'Hoạt động',
        };
      }),
    });
    triggerAlert('Xuất Excel thành công', `Đã xuất ${filteredTeachers.length} hồ sơ giảng viên.`);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white p-5 border border-slate-200 rounded-2xl flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h3 className="text-lg font-extrabold text-slate-900">
            {mode === 'student' ? 'Quản lý hồ sơ Sinh viên' : 'Quản lý hồ sơ Giảng viên'}
          </h3>
          <p className="text-xs text-slate-500 mt-1">
            {mode === 'student'
              ? 'Nhấn vào từng sinh viên để xem chi tiết hồ sơ hoặc dùng thao tác Sửa / Xóa.'
              : 'Nhấn vào từng giảng viên để xem chi tiết hồ sơ hoặc dùng thao tác Sửa / Xóa.'}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <button
            type="button"
            onClick={() => void handleExportProfilesExcel()}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
          >
            <Download className="h-4 w-4" />
            Xuất file Excel
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <Plus className="h-4 w-4" />
            {mode === 'student' ? 'Thêm hồ sơ Sinh viên' : 'Thêm hồ sơ Giảng viên'}
          </button>
        </div>
      </div>

      {/* Filter Toolbar & Table */}
      <div className="bg-white border border-slate-200 rounded-2xl">
        <div className="p-4 border-b border-slate-100 bg-slate-50 rounded-t-2xl space-y-3">
          <div className="flex items-center justify-between gap-2 text-xs font-bold text-slate-800">
            <span className="flex items-center gap-1.5">
              <Sliders className="h-4 w-4 text-slate-500" />
              Danh sách hồ sơ {mode === 'student' ? 'Sinh viên' : 'Giảng viên'}
            </span>
            <span className="font-mono text-slate-500 tabular-nums">
              Hiển thị {mode === 'student' ? filteredStudents.length : filteredTeachers.length} /{' '}
              {mode === 'student' ? students.length : teachers.length}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  mode === 'student'
                    ? 'Tìm theo mã SV, họ tên, lớp, khoa...'
                    : 'Tìm theo mã GV, tên đăng nhập, họ tên, khoa...'
                }
                className="w-full pl-9 pr-3 py-2 border border-slate-200 bg-white rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            {mode === 'student' ? (
              <DepartmentMajorMegaMenu
                departments={departments}
                extraDeptNames={deptNames}
                extraMajorsByDept={studentMajorsByDept}
                selectedDept={deptFilter}
                selectedMajor={majorFilter}
                allValue="ALL"
                onChange={(nextDept, nextMajor) => {
                  setDeptFilter(nextDept);
                  setMajorFilter(nextMajor);
                  setClassFilter('ALL');
                }}
                placeholder="-- Tất cả Khoa & Chuyên ngành --"
              />
            ) : (
              <select
                value={deptFilter}
                onChange={(e) => {
                  setDeptFilter(e.target.value);
                  setMajorFilter('ALL');
                  setClassFilter('ALL');
                }}
                className="w-full px-3 py-2 border border-slate-200 bg-white rounded-xl font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="ALL">-- Tất cả Khoa --</option>
                {deptNames.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            )}

            {mode === 'student' && (
              <>
                <select
                  value={cohortFilter}
                  onChange={(e) => {
                    setCohortFilter(e.target.value);
                    setClassFilter('ALL');
                  }}
                  className="w-full px-3 py-2 border border-slate-200 bg-white rounded-xl font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="ALL">-- Tất cả Khóa --</option>
                  {cohortFilterOptions.map((coh) => (
                    <option key={coh} value={coh}>
                      Khóa {coh}
                    </option>
                  ))}
                </select>

                <select
                  value={classFilter}
                  onChange={(e) => setClassFilter(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 bg-white rounded-xl font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="ALL">-- Tất cả Lớp --</option>
                  {classFilterOptions.map((clsId) => (
                    <option key={clsId} value={clsId}>
                      {clsId}
                    </option>
                  ))}
                </select>
              </>
            )}

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 bg-white rounded-xl font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="ALL">
                -- {mode === 'student' ? 'Tất cả trạng thái học tập' : 'Tất cả trạng thái công tác'} --
              </option>
              {(mode === 'student' ? STUDENT_ACADEMIC_STATUSES : TEACHER_WORK_STATUSES).map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>

            <select
              value={lockFilter}
              onChange={(e) => setLockFilter(e.target.value as 'ALL' | 'OPEN' | 'LOCKED')}
              className="w-full px-3 py-2 border border-slate-200 bg-white rounded-xl font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="ALL">-- Trạng thái tài khoản --</option>
              <option value="OPEN">Đang hoạt động (Mở)</option>
              <option value="LOCKED">Đang bị khóa</option>
            </select>

            {mode === 'student' &&
              (searchQuery ||
                deptFilter !== 'ALL' ||
                majorFilter !== 'ALL' ||
                cohortFilter !== 'ALL' ||
                classFilter !== 'ALL' ||
                statusFilter !== 'ALL' ||
                lockFilter !== 'ALL') && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setDeptFilter('ALL');
                    setMajorFilter('ALL');
                    setCohortFilter('ALL');
                    setClassFilter('ALL');
                    setStatusFilter('ALL');
                    setLockFilter('ALL');
                  }}
                  className="px-3 py-2 border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 font-bold rounded-xl cursor-pointer"
                >
                  Đặt lại bộ lọc
                </button>
              )}
          </div>
        </div>

        <div className="overflow-x-auto">
          {mode === 'student' ? (
            <table className="w-full text-center text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-200">
                  <th className="px-4 py-3.5 w-20 text-center whitespace-nowrap">Ảnh thẻ</th>
                  <th className="px-4 py-3.5 w-28 text-center whitespace-nowrap">Mã SV</th>
                  <th className="px-4 py-3.5 min-w-[160px] text-center">Họ tên</th>
                  <th className="px-4 py-3.5 w-32 text-center whitespace-nowrap">Lớp</th>
                  <th className="px-4 py-3.5 min-w-[180px] text-center">Khoa / Chuyên ngành</th>
                  <th className="px-4 py-3.5 w-36 text-center whitespace-nowrap">Trạng thái học tập</th>
                  <th className="px-4 py-3.5 w-28 text-center whitespace-nowrap">Tài khoản</th>
                  <th className="px-4 py-3.5 w-32 text-center whitespace-nowrap">Face ID</th>
                  <th className="px-4 py-3.5 w-40 text-center whitespace-nowrap">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredStudents.map((st) => {
                  const lockInfo = computeStudentLockState(st);
                  return (
                    <tr
                      key={st.id}
                      onClick={() => openStudentDetail(st, 'view')}
                      className={`hover:bg-slate-50/80 text-slate-700 cursor-pointer transition-colors ${
                        lockInfo.isLocked ? 'bg-red-50/20' : ''
                      }`}
                    >
                      <td className="px-4 py-3.5 align-middle text-center">
                        <AvatarImage
                          src={st.avatarUrl}
                          alt={`Ảnh thẻ ${st.name}`}
                          className="h-11 w-11 rounded-lg object-cover border border-slate-200 bg-slate-100 mx-auto"
                          fallback={
                            <div
                              className="h-11 w-11 rounded-lg border border-dashed border-slate-200 bg-slate-50 flex items-center justify-center text-slate-300 mx-auto"
                              title="Sinh viên chưa cập nhật ảnh thẻ"
                            >
                              <User className="h-5 w-5" />
                            </div>
                          }
                        />
                      </td>
                      <td className="px-4 py-3.5 align-middle text-center font-mono font-bold text-slate-900 whitespace-nowrap">{st.id}</td>
                      <td className="px-4 py-3.5 align-middle text-center font-bold text-slate-900">{st.name}</td>
                      <td className="px-4 py-3.5 align-middle text-center font-medium text-slate-700 whitespace-nowrap">
                        {st.classId || <span className="text-slate-400">Chưa xếp lớp</span>}
                      </td>
                      <td className="px-4 py-3.5 align-middle text-center text-slate-600">
                        <div>{st.department || '—'}</div>
                        {st.major && (
                          <div className="text-[11px] text-slate-400">{st.major}</div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 align-middle text-center">
                        <span
                          className={`font-semibold whitespace-nowrap ${
                            lockInfo.statusAutoLocked
                              ? 'text-red-700'
                              : lockInfo.academicStatus === 'Tạm nghỉ'
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                          }`}
                        >
                          {lockInfo.academicStatus}
                        </span>
                        {st.academicStatusReason &&
                          (lockInfo.academicStatus === 'Bảo lưu' ||
                            lockInfo.academicStatus === 'Tạm nghỉ' ||
                            lockInfo.academicStatus === 'Thôi học') && (
                            <div className="text-[11px] text-slate-400 mt-0.5 max-w-[180px] mx-auto truncate" title={st.academicStatusReason}>
                              Lý do: {st.academicStatusReason}
                            </div>
                          )}
                      </td>
                      <td className="px-4 py-3.5 align-middle text-center whitespace-nowrap">
                        {lockInfo.isLocked ? (
                          <span className="inline-flex items-center justify-center gap-1 font-bold text-red-700">
                            <Lock className="h-3.5 w-3.5" />
                            Đã khóa
                          </span>
                        ) : (
                          <span className="inline-flex items-center justify-center gap-1 font-bold text-emerald-700">
                            <CheckCircle className="h-3.5 w-3.5" />
                            Hoạt động
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 align-middle text-center whitespace-nowrap">
                        {st.facialTemplateRegistered ? (
                          <span className="inline-flex items-center justify-center gap-1 font-semibold text-blue-700">
                            <ScanFace className="h-3.5 w-3.5" />
                            Đã đăng ký
                          </span>
                        ) : (
                          <span className="text-slate-400">Chưa đăng ký</span>
                        )}
                      </td>
                      <td
                        className="px-4 py-3.5 align-middle text-center whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openStudentDetail(st, 'edit')}
                            className="px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-600 hover:text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <Pencil className="h-3 w-3" />
                            Sửa
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              triggerConfirm(
                                'Xác nhận xóa hồ sơ sinh viên',
                                `Bạn có chắc chắn muốn xóa vĩnh viễn hồ sơ sinh viên ${st.name} (${st.id})?`,
                                () => {
                                  onDeleteStudent(st.id);
                                  if (detailStudent?.id === st.id) setDetailStudent(null);
                                  triggerAlert('Đã xóa hồ sơ', `Đã xóa sinh viên ${st.name} (${st.id}) khỏi hệ thống.`);
                                }
                              );
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-red-200 bg-red-50 text-red-700 hover:bg-red-600 hover:text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <Trash2 className="h-3 w-3" />
                            Xóa
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}

                {filteredStudents.length === 0 && (
                  <tr>
                    <td colSpan={9} className="p-10 text-center text-slate-400">
                      Không tìm thấy hồ sơ sinh viên nào phù hợp bộ lọc.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-center text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-200">
                  <th className="px-4 py-3.5 w-20 text-center whitespace-nowrap">Ảnh thẻ</th>
                  <th className="px-4 py-3.5 w-24 text-center whitespace-nowrap">Mã GV</th>
                  <th className="px-4 py-3.5 min-w-[170px] text-center whitespace-nowrap">Tên đăng nhập</th>
                  <th className="px-4 py-3.5 min-w-[180px] text-center">Họ tên</th>
                  <th className="px-4 py-3.5 min-w-[160px] text-center">Khoa</th>
                  <th className="px-4 py-3.5 w-40 text-center whitespace-nowrap">Trạng thái công tác</th>
                  <th className="px-4 py-3.5 w-32 text-center whitespace-nowrap">Số lớp đang dạy</th>
                  <th className="px-4 py-3.5 w-28 text-center whitespace-nowrap">Tài khoản</th>
                  <th className="px-4 py-3.5 w-40 text-center whitespace-nowrap">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredTeachers.map((tc) => {
                  const lockInfo = computeTeacherLockState(tc);
                  const teachingCount = getTeacherClasses(tc.id).length;
                  const formattedTeacherName = formatTeacherNameWithTitle(tc.name, tc.degree) || tc.name;
                  const resolvedUsername = resolveTeacherUsername(tc, departments);

                  return (
                    <tr
                      key={tc.id}
                      onClick={() => openTeacherDetail(tc, 'view')}
                      className={`hover:bg-slate-50/80 text-slate-700 cursor-pointer transition-colors ${
                        lockInfo.isLocked ? 'bg-red-50/20' : ''
                      }`}
                    >
                      <td className="px-4 py-3.5 align-middle text-center">
                        <AvatarImage
                          src={tc.avatarUrl}
                          alt={`Ảnh thẻ ${formattedTeacherName}`}
                          className="h-11 w-11 rounded-lg object-cover border border-slate-200 bg-slate-100 mx-auto"
                          fallback={
                            <div
                              className="h-11 w-11 rounded-lg border border-dashed border-slate-200 bg-slate-50 flex items-center justify-center text-slate-300 mx-auto"
                              title="Giảng viên chưa cập nhật ảnh thẻ"
                            >
                              <User className="h-5 w-5" />
                            </div>
                          }
                        />
                      </td>
                      <td className="px-4 py-3.5 align-middle text-center font-mono font-bold text-slate-900 whitespace-nowrap">{tc.id}</td>
                      <td className="px-4 py-3.5 align-middle text-center font-mono text-slate-700 whitespace-nowrap">{resolvedUsername}</td>
                      <td className="px-4 py-3.5 align-middle text-center font-bold text-slate-900">{formattedTeacherName}</td>
                      <td className="px-4 py-3.5 align-middle text-center text-slate-600">{tc.department || '—'}</td>
                      <td className="px-4 py-3.5 align-middle text-center whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            lockInfo.statusAutoLocked
                              ? 'text-red-700'
                              : lockInfo.workStatus === 'Nghỉ phép' || lockInfo.workStatus === 'Nghỉ thai sản'
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                          }`}
                        >
                          {lockInfo.workStatus}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 align-middle text-center font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                        {teachingCount}
                      </td>
                      <td className="px-4 py-3.5 align-middle text-center whitespace-nowrap">
                        {lockInfo.isLocked ? (
                          <span className="inline-flex items-center justify-center gap-1 font-bold text-red-700">
                            <Lock className="h-3.5 w-3.5" />
                            Đã khóa
                          </span>
                        ) : (
                          <span className="inline-flex items-center justify-center gap-1 font-bold text-emerald-700">
                            <CheckCircle className="h-3.5 w-3.5" />
                            Hoạt động
                          </span>
                        )}
                      </td>
                      <td
                        className="px-4 py-3.5 align-middle text-center whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openTeacherDetail(tc, 'edit')}
                            className="px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-600 hover:text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <Pencil className="h-3 w-3" />
                            Sửa
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              triggerConfirm(
                                'Xác nhận xóa hồ sơ giảng viên',
                                `Bạn có chắc chắn muốn xóa vĩnh viễn hồ sơ giảng viên ${formattedTeacherName} (${tc.id})?`,
                                () => {
                                  onDeleteTeacher(tc.id);
                                  if (detailTeacher?.id === tc.id) setDetailTeacher(null);
                                  triggerAlert('Đã xóa hồ sơ', `Đã xóa giảng viên ${formattedTeacherName} (${tc.id}) khỏi hệ thống.`);
                                }
                              );
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-red-200 bg-red-50 text-red-700 hover:bg-red-600 hover:text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <Trash2 className="h-3 w-3" />
                            Xóa
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}

                {filteredTeachers.length === 0 && (
                  <tr>
                    <td colSpan={9} className="p-10 text-center text-slate-400">
                      Không tìm thấy hồ sơ giảng viên nào phù hợp bộ lọc.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* ================= MODAL XEM CHI TIẾT SINH VIÊN ================= */}
      {detailStudent && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 shadow-2xl space-y-5">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h4 className="text-base font-extrabold text-slate-900">
                  {isViewOnly
                    ? `Hồ sơ chi tiết Sinh viên: ${detailStudent.name}`
                    : `Chỉnh sửa hồ sơ Sinh viên: ${detailStudent.name}`}
                </h4>
                <p className="text-xs font-mono text-slate-500 mt-0.5">
                  Mã SV: {detailStudent.id}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailStudent(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form noValidate onSubmit={handleSaveStudentDetail} className="space-y-5 text-xs">
              {/* Centered Student Card Photo */}
              <div className="flex flex-col items-center text-center gap-3 p-4 rounded-2xl border border-slate-200 bg-slate-50/70">
                <AvatarImage
                  src={dSAvatarUrl}
                  alt={`Ảnh thẻ ${detailStudent.name}`}
                  className="h-24 w-24 rounded-2xl object-cover border border-slate-200 bg-white shadow-xs"
                  fallback={
                    <div className="h-24 w-24 rounded-2xl border border-dashed border-slate-300 bg-white flex items-center justify-center text-slate-300">
                      <User className="h-9 w-9" />
                    </div>
                  }
                />
                {isViewOnly ? (
                  <div className="space-y-1 max-w-md">
                    <div className="font-bold text-slate-900">Ảnh thẻ sinh viên (Chỉ xem)</div>
                    <p className="text-[11px] text-slate-500">
                      {detailStudent.avatarUrl
                        ? 'Ảnh thẻ do sinh viên tự cung cấp trên tài khoản cá nhân.'
                        : 'Sinh viên chưa cập nhật ảnh thẻ từ tài khoản cá nhân.'}
                    </p>
                  </div>
                ) : (
                  <div className="w-full max-w-md space-y-2">
                    <div className="font-bold text-slate-900">Ảnh thẻ sinh viên</div>
                    <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                      <input
                        type="text"
                        value={dSAvatarUrl}
                        onChange={(e) => setDSAvatarUrl(e.target.value)}
                        onBlur={() => {
                          const normalized = normalizeAvatarUrl(dSAvatarUrl);
                          if (normalized) setDSAvatarUrl(normalized);
                        }}
                        placeholder="Dán link ảnh thẻ hoặc tải ảnh trực tiếp..."
                        className="flex-1 min-w-0 bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      <label className="px-3 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition">
                        <Upload className="h-3.5 w-3.5" />
                        Tải ảnh
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (!file) return;
                            try {
                              const compressed = await compressAvatarFileToDataUrl(file);
                              setDSAvatarUrl(compressed);
                            } catch (err) {
                              triggerAlert(
                                'Lỗi tải ảnh',
                                err instanceof Error ? err.message : 'Không thể xử lý tệp ảnh đã chọn.'
                              );
                            }
                          }}
                        />
                      </label>
                      {dSAvatarUrl && (
                        <button
                          type="button"
                          onClick={() => setDSAvatarUrl('')}
                          className="px-2.5 py-2 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 font-bold cursor-pointer shrink-0"
                        >
                          Xóa
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="font-semibold text-slate-600 block">
                    Mã sinh viên ({STUDENT_ID_LENGTH} chữ số)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={STUDENT_ID_LENGTH}
                    required
                    disabled={isViewOnly}
                    value={dSId}
                    onChange={(e) =>
                      setDSId(e.target.value.replace(/\D/g, '').slice(0, STUDENT_ID_LENGTH))
                    }
                    placeholder="VD: 202600000001"
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-mono disabled:bg-slate-100 disabled:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="font-semibold text-slate-600 block">Họ và tên sinh viên</label>
                  <input
                    type="text"
                    required
                    disabled={isViewOnly}
                    value={dSName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDSName(val);
                      if (!dSEmailEdited && detailStudent) {
                        const suggested = generateUniqueSchoolEmail(
                          val,
                          allExistingEmails,
                          detailStudent.email
                        );
                        if (suggested) setDSEmail(suggested);
                      }
                    }}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 disabled:bg-slate-100 disabled:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="font-semibold text-slate-600 block">Ngày sinh</label>
                  <input
                    type="date"
                    disabled={isViewOnly}
                    value={dSDob}
                    onChange={(e) => setDSDob(e.target.value)}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 disabled:bg-slate-100 disabled:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="font-semibold text-slate-600 block">Số điện thoại</label>
                  <input
                    type="text"
                    disabled={isViewOnly}
                    value={dSPhone}
                    onChange={(e) => setDSPhone(e.target.value)}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-mono disabled:bg-slate-100 disabled:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="space-y-1 sm:col-span-2">
                  <label className="font-semibold text-slate-600 flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-slate-400" />
                    Địa chỉ liên hệ
                  </label>
                  <input
                    type="text"
                    disabled={isViewOnly}
                    value={dSAddress}
                    onChange={(e) => setDSAddress(e.target.value)}
                    placeholder={isViewOnly ? 'Sinh viên chưa cập nhật địa chỉ' : 'Nhập địa chỉ liên hệ...'}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 disabled:bg-slate-100 disabled:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="space-y-1 sm:col-span-2">
                  <label className="font-semibold text-slate-600 block">Email trường cấp (@hpuni.edu.vn)</label>
                  <input
                    type="email"
                    disabled={isViewOnly}
                    value={dSEmail}
                    onChange={(e) => {
                      setDSEmail(e.target.value);
                      setDSEmailEdited(true);
                    }}
                    placeholder="linhnk@hpuni.edu.vn"
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-mono disabled:bg-slate-100 disabled:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.6fr)] gap-4 items-start">
                  <div className="space-y-2">
                    <div className="space-y-1">
                      <label className="font-semibold text-slate-600 block">Khoa đào tạo</label>
                      <select
                        disabled={isViewOnly}
                        value={dSDept}
                        onChange={(e) => {
                          const nextDept = e.target.value;
                          setDSDept(nextDept);
                          const nextMajors = getMajorsForDept(nextDept);
                          if (!nextMajors.includes(dSMajor)) {
                            setDSMajor('');
                          }
                        }}
                        className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 disabled:bg-slate-100 disabled:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      >
                        <option value="">-- Chọn Khoa --</option>
                        {dSDept && !deptNames.includes(dSDept) && (
                          <option value={dSDept}>{dSDept}</option>
                        )}
                        {deptNames.map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                      </select>
                    </div>
                    {getMajorsForDept(dSDept).length > 0 && (
                      <div className="space-y-1">
                        <label className="font-semibold text-slate-600 block">Chuyên ngành</label>
                        <select
                          disabled={isViewOnly}
                          value={dSMajor}
                          onChange={(e) => setDSMajor(e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 disabled:bg-slate-100 disabled:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                        >
                          <option value="">-- Chọn chuyên ngành --</option>
                          {dSMajor && !getMajorsForDept(dSDept).includes(dSMajor) && (
                            <option value={dSMajor}>{dSMajor}</option>
                          )}
                          {getMajorsForDept(dSDept).map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                  <div className="space-y-1">
                    <label className="font-semibold text-slate-600 block">Khóa</label>
                    <input
                      type="text"
                      disabled={isViewOnly}
                      value={dSCohort}
                      onChange={(e) => setDSCohort(e.target.value.toUpperCase())}
                      placeholder="K21"
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-mono uppercase disabled:bg-slate-100 disabled:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-semibold text-slate-600 block">
                      Lớp hành chính (Chỉ xem)
                    </label>
                    <input
                      type="text"
                      disabled
                      readOnly
                      value={dSClassId || 'Chưa xếp lớp'}
                      className="w-full bg-slate-100 border border-slate-200 rounded-xl px-3 py-2 text-slate-600 cursor-not-allowed"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="font-semibold text-slate-600 block">Tên đăng nhập (= Mã sinh viên)</label>
                  <input
                    type="text"
                    disabled
                    readOnly
                    value={dSId}
                    className="w-full bg-slate-100 border border-slate-200 rounded-xl px-3 py-2 font-mono text-slate-600 cursor-not-allowed"
                  />
                </div>

                <div className="space-y-1">
                  <label className="font-semibold text-slate-600 block">Mật khẩu tài khoản</label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="password"
                      disabled
                      readOnly
                      value="••••••••"
                      title="Quản trị viên không được xem mật khẩu của người dùng"
                      className="flex-1 min-w-0 bg-slate-100 border border-slate-200 rounded-xl px-3 py-2 font-mono text-slate-500 cursor-not-allowed"
                    />
                    {!isViewOnly && (
                      <button
                        type="button"
                        onClick={() => {
                          setDSPassword('password');
                          const resetStudent: Student = {
                            ...detailStudent,
                            password: 'password',
                            needsPasswordReset: true,
                          };
                          setDetailStudent(resetStudent);
                          onUpdateStudent(resetStudent, detailStudent.id);
                          triggerAlert(
                            'Đã đặt lại mật khẩu',
                            `Đã khôi phục về mật khẩu ban đầu cho tài khoản ${detailStudent.id} (sinh viên ${detailStudent.name}). Mật khẩu: password`
                          );
                        }}
                        className="px-2.5 py-2 border border-teal-200 bg-teal-50 hover:bg-teal-600 hover:text-white text-teal-700 rounded-xl font-bold inline-flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
                      >
                        <Key className="h-3.5 w-3.5" />
                        Đặt lại
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400">Mật khẩu được ẩn. Bấm "Đặt lại" để đưa về mật khẩu ban đầu.</p>
                </div>

                <div className="space-y-1 sm:col-span-2">
                  <label className="font-semibold text-slate-600 block">Gmail khôi phục mật khẩu</label>
                  {dSRecoveryChanging && !isViewOnly ? (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="email"
                        autoFocus
                        value={dSRecoveryEmail}
                        onChange={(e) => setDSRecoveryEmail(e.target.value)}
                        placeholder="Nhập Gmail khôi phục mới, VD: sinhvien@gmail.com"
                        className="flex-1 min-w-0 bg-white border border-slate-200 rounded-xl px-3 py-2 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setDSRecoveryEmail(resolveRecoveryEmail(detailStudent));
                          setDSRecoveryChanging(false);
                        }}
                        className="px-2.5 py-2 border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 rounded-xl font-bold cursor-pointer shrink-0"
                      >
                        Hủy đổi
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        disabled
                        readOnly
                        value={maskEmail(dSRecoveryEmail) || 'Sinh viên chưa đăng ký Gmail khôi phục'}
                        className="flex-1 min-w-0 bg-slate-100 border border-slate-200 rounded-xl px-3 py-2 font-mono text-slate-600 cursor-not-allowed"
                      />
                      {!isViewOnly && (
                        <button
                          type="button"
                          onClick={() => {
                            setDSRecoveryEmail('');
                            setDSRecoveryChanging(true);
                          }}
                          className="px-2.5 py-2 border border-blue-200 bg-blue-50 hover:bg-blue-600 hover:text-white text-blue-700 rounded-xl font-bold cursor-pointer shrink-0 transition-colors"
                        >
                          Đổi Gmail
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="space-y-1">
                  <label className="font-semibold text-slate-600 block">Trạng thái học tập</label>
                  <select
                    disabled={isViewOnly}
                    value={dSStatus}
                    onChange={(e) => {
                      const next = e.target.value as StudentAcademicStatus;
                      setDSStatus(next);
                      if (next !== 'Bảo lưu' && next !== 'Tạm nghỉ' && next !== 'Thôi học') {
                        setDSStatusReason('');
                      }
                    }}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-semibold disabled:bg-slate-100 disabled:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    {STUDENT_ACADEMIC_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                {(dSStatus === 'Bảo lưu' || dSStatus === 'Tạm nghỉ' || dSStatus === 'Thôi học') && (
                  <div className="space-y-1 sm:col-span-2">
                    <label className="font-semibold text-slate-600 block">
                      Lý do {dSStatus.toLowerCase()} (nếu có)
                    </label>
                    <input
                      type="text"
                      disabled={isViewOnly}
                      value={dSStatusReason}
                      onChange={(e) => setDSStatusReason(e.target.value)}
                      placeholder="Nhập lý do (không bắt buộc)..."
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 disabled:bg-slate-100 disabled:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                )}
              </div>

              {/* Dual-Flag Lock Control Panel */}
              <div
                className={`border rounded-2xl p-4 space-y-3 ${
                  detailStudentLockEffective
                    ? 'border-red-200 bg-red-50/40'
                    : 'border-emerald-200 bg-emerald-50/40'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="font-bold text-slate-900 flex items-center gap-1.5">
                      {detailStudentLockEffective ? (
                        <>
                          <Lock className="h-4 w-4 text-red-600" />
                          <span>Trạng thái tài khoản: ĐANG BỊ KHÓA</span>
                        </>
                      ) : (
                        <>
                          <Unlock className="h-4 w-4 text-emerald-700" />
                          <span>Trạng thái tài khoản: ĐANG HOẠT ĐỘNG</span>
                        </>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-600 mt-1 space-y-0.5">
                      <div>
                        • Khóa tay (lockedManually):{' '}
                        <strong className={dSLockedManually ? 'text-red-700' : 'text-slate-800'}>
                          {dSLockedManually ? 'Đang bật' : 'Đang tắt'}
                        </strong>
                      </div>
                      <div>
                        • Trạng thái hồ sơ ({dSStatus}):{' '}
                        <strong
                          className={
                            isStudentStatusAutoLocked(dSStatus) ? 'text-red-700' : 'text-emerald-700'
                          }
                        >
                          {isStudentStatusAutoLocked(dSStatus)
                            ? 'Tự động khóa tài khoản'
                            : 'Cho phép đăng nhập'}
                        </strong>
                      </div>
                      {dSLockedManually && !isStudentStatusAutoLocked(dSStatus) && (
                        <div className="text-amber-700 font-semibold">
                          Lưu ý: Tài khoản vẫn bị khóa do cờ khóa tay đang bật.
                        </div>
                      )}
                    </div>
                  </div>

                  {!isViewOnly && (
                    <button
                      type="button"
                      onClick={() => setDSLockedManually((prev) => !prev)}
                      className={`px-3.5 py-2 rounded-xl font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors ${
                        dSLockedManually
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                          : 'bg-red-600 hover:bg-red-700 text-white'
                      }`}
                    >
                      {dSLockedManually ? (
                        <>
                          <Unlock className="h-3.5 w-3.5" />
                          Mở khóa tay
                        </>
                      ) : (
                        <>
                          <Lock className="h-3.5 w-3.5" />
                          Khóa tài khoản
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>

              {/* Face ID Section for Student */}
              <div className="border border-slate-200 rounded-2xl p-4 bg-slate-50/60 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900 flex items-center gap-1.5">
                    <ScanFace className="h-4 w-4 text-blue-600" />
                    Thông tin sinh trắc học Face ID
                  </span>
                  <span
                    className={`font-bold ${
                      detailStudent.facialTemplateRegistered ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {detailStudent.facialTemplateRegistered ? 'Đã đăng ký mẫu khuôn mặt' : 'Chưa đăng ký Face ID'}
                  </span>
                </div>
                <div className="flex items-center gap-3 pt-1">
                  {detailStudent.facialCapturedImage ? (
                    <img
                      src={detailStudent.facialCapturedImage}
                      alt={detailStudent.name}
                      referrerPolicy="no-referrer"
                      className="h-14 w-14 rounded-xl object-cover border border-slate-200 shrink-0"
                    />
                  ) : (
                    <div className="h-14 w-14 rounded-xl bg-slate-200 flex items-center justify-center text-slate-400 shrink-0">
                      <ScanFace className="h-6 w-6" />
                    </div>
                  )}
                  <div className="text-[11px] text-slate-600 space-y-1">
                    <div>
                      Ngày thu mẫu:{' '}
                      <strong className="text-slate-900">
                        {detailStudent.facialRegisteredAt
                          ? new Date(detailStudent.facialRegisteredAt).toLocaleString('vi-VN')
                          : 'Chưa thu mẫu'}
                      </strong>
                    </div>
                    <div>
                      Số lịch sử thu mẫu:{' '}
                      <strong className="text-slate-900">
                        {detailStudent.facialCollectionHistory?.length || 0} lần
                      </strong>
                    </div>
                  </div>
                </div>
              </div>

              {/* Footer Actions */}
              <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setDetailStudent(null)}
                  className="px-4 py-2 border border-slate-200 text-slate-600 rounded-xl font-bold hover:bg-slate-50 cursor-pointer"
                >
                  Đóng
                </button>
                {!isViewOnly && (
                  <button
                    type="submit"
                    className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Save className="h-3.5 w-3.5" />
                    Lưu thay đổi
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL XEM CHI TIẾT GIẢNG VIÊN ================= */}
      {detailTeacher && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 shadow-2xl space-y-5">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h4 className="text-base font-extrabold text-slate-900">
                  {isViewOnly
                    ? `Hồ sơ chi tiết Giảng viên: ${formatTeacherNameWithTitle(detailTeacher.name, detailTeacher.degree) || detailTeacher.name}`
                    : `Chỉnh sửa hồ sơ Giảng viên: ${formatTeacherNameWithTitle(detailTeacher.name, detailTeacher.degree) || detailTeacher.name}`}
                </h4>
                <p className="text-xs font-mono text-slate-500 mt-0.5">
                  Mã GV: {detailTeacher.id} · Tên đăng nhập: {resolveTeacherUsername(detailTeacher, departments)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailTeacher(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form noValidate onSubmit={handleSaveTeacherDetail} className="space-y-5 text-xs">
              {/* Centered Teacher Card Photo */}
              <div className="flex flex-col items-center text-center gap-3 p-4 rounded-2xl border border-slate-200 bg-slate-50/70">
                <AvatarImage
                  src={dTAvatarUrl}
                  alt={`Ảnh thẻ ${detailTeacher.name}`}
                  className="h-24 w-24 rounded-2xl object-cover border border-slate-200 bg-white shadow-xs"
                  fallback={
                    <div className="h-24 w-24 rounded-2xl border border-dashed border-slate-300 bg-white flex items-center justify-center text-slate-300">
                      <User className="h-9 w-9" />
                    </div>
                  }
                />
                {isViewOnly ? (
                  <div className="space-y-1 max-w-md">
                    <div className="font-bold text-slate-900">Ảnh thẻ giảng viên (Chỉ xem)</div>
                    <p className="text-[11px] text-slate-500">
                      {detailTeacher.avatarUrl
                        ? 'Ảnh thẻ do giảng viên tự cung cấp trên tài khoản cá nhân.'
                        : 'Giảng viên chưa cập nhật ảnh thẻ từ tài khoản cá nhân.'}
                    </p>
                  </div>
                ) : (
                  <div className="w-full max-w-md space-y-2">
                    <div className="font-bold text-slate-900">Ảnh thẻ giảng viên</div>
                    <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                      <input
                        type="text"
                        value={dTAvatarUrl}
                        onChange={(e) => setDTAvatarUrl(e.target.value)}
                        onBlur={() => {
                          const normalized = normalizeAvatarUrl(dTAvatarUrl);
                          if (normalized) setDTAvatarUrl(normalized);
                        }}
                        placeholder="Dán link ảnh thẻ hoặc tải ảnh trực tiếp..."
                        className="flex-1 min-w-0 bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      <label className="px-3 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition">
                        <Upload className="h-3.5 w-3.5" />
                        Tải ảnh
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (!file) return;
                            try {
                              const compressed = await compressAvatarFileToDataUrl(file);
                              setDTAvatarUrl(compressed);
                            } catch (err) {
                              triggerAlert(
                                'Lỗi tải ảnh',
                                err instanceof Error ? err.message : 'Không thể xử lý tệp ảnh đã chọn.'
                              );
                            }
                          }}
                        />
                      </label>
                      {dTAvatarUrl && (
                        <button
                          type="button"
                          onClick={() => setDTAvatarUrl('')}
                          className="px-2.5 py-2 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 font-bold cursor-pointer shrink-0"
                        >
                          Xóa
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="font-semibold text-slate-600 block">
                    Mã giảng viên ({TEACHER_ID_LENGTH} chữ số)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={TEACHER_ID_LENGTH}
                    required
                    disabled={isViewOnly}
                    value={dTId}
                    onChange={(e) =>
                      setDTId(e.target.value.replace(/\D/g, '').slice(0, TEACHER_ID_LENGTH))
                    }
                    placeholder="VD: 1001"
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-mono disabled:bg-slate-100 disabled:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="font-semibold text-slate-600 block">
                    Họ và tên giảng viên
                  </label>
                  <input
                    type="text"
                    required
                    disabled={isViewOnly}
                    value={dTName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDTName(val);
                      if (!dTEmailEdited && detailTeacher) {
                        const suggested = generateUniqueSchoolEmail(
                          val,
                          allExistingEmails,
                          detailTeacher.email
                        );
                        if (suggested) setDTEmail(suggested);
                      }
                      if (!dTUsernameEdited && detailTeacher) {
                        const suggestedUser = generateUniqueTeacherUsername(
                          val,
                          dTDept,
                          departments,
                          allExistingTeacherUsernames,
                          resolveTeacherUsername(detailTeacher, departments)
                        );
                        if (suggestedUser) setDTUsername(suggestedUser);
                      }
                    }}
                    placeholder="VD: Nguyễn Khánh Linh"
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 disabled:bg-slate-100 disabled:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="font-semibold text-slate-600 block">Ngày sinh</label>
                  <input
                    type="date"
                    disabled={isViewOnly}
                    value={dTDob}
                    onChange={(e) => setDTDob(e.target.value)}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 disabled:bg-slate-100 disabled:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="font-semibold text-slate-600 block">Số điện thoại</label>
                  <input
                    type="text"
                    disabled={isViewOnly}
                    value={dTPhone}
                    onChange={(e) => setDTPhone(e.target.value)}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-mono disabled:bg-slate-100 disabled:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="space-y-1 sm:col-span-2">
                  <label className="font-semibold text-slate-600 flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-slate-400" />
                    Địa chỉ liên hệ
                  </label>
                  <input
                    type="text"
                    disabled={isViewOnly}
                    value={dTAddress}
                    onChange={(e) => setDTAddress(e.target.value)}
                    placeholder={isViewOnly ? 'Giảng viên chưa cập nhật địa chỉ' : 'Nhập địa chỉ liên hệ...'}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 disabled:bg-slate-100 disabled:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="space-y-1 sm:col-span-2">
                  <label className="font-semibold text-slate-600 block">Email trường cấp (@hpuni.edu.vn)</label>
                  <input
                    type="email"
                    disabled={isViewOnly}
                    value={dTEmail}
                    onChange={(e) => {
                      setDTEmail(e.target.value);
                      setDTEmailEdited(true);
                    }}
                    placeholder="linhnk@hpuni.edu.vn"
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-mono disabled:bg-slate-100 disabled:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="font-semibold text-slate-600 block">Khoa</label>
                  <select
                    disabled={isViewOnly}
                    value={dTDept}
                    onChange={(e) => {
                      const nextDept = e.target.value;
                      setDTDept(nextDept);
                      if (!dTUsernameEdited && detailTeacher) {
                        const suggestedUser = generateUniqueTeacherUsername(
                          dTName,
                          nextDept,
                          departments,
                          allExistingTeacherUsernames,
                          resolveTeacherUsername(detailTeacher, departments)
                        );
                        if (suggestedUser) setDTUsername(suggestedUser);
                      }
                    }}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 disabled:bg-slate-100 disabled:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="">-- Chọn Khoa --</option>
                    {dTDept && !deptNames.includes(dTDept) && (
                      <option value={dTDept}>{dTDept}</option>
                    )}
                    {deptNames.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="font-semibold text-slate-600 block">Học vị</label>
                  <select
                    disabled={isViewOnly}
                    value={dTDegree}
                    onChange={(e) => setDTDegree(e.target.value)}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 disabled:bg-slate-100 disabled:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    {TEACHER_DEGREES.map((deg) => (
                      <option key={deg} value={deg}>
                        {deg}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="font-semibold text-slate-600 block">
                    Tên đăng nhập (họ tên_khoa)
                  </label>
                  <input
                    type="text"
                    required
                    disabled={isViewOnly}
                    value={dTUsername}
                    onChange={(e) => {
                      setDTUsername(e.target.value.toLowerCase().replace(/\s+/g, ''));
                      setDTUsernameEdited(true);
                    }}
                    placeholder="VD: nguyenkhanhlinh_cntt"
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-mono disabled:bg-slate-100 disabled:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="font-semibold text-slate-600 block">Mật khẩu tài khoản</label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="password"
                      disabled
                      readOnly
                      value="••••••••"
                      title="Quản trị viên không được xem mật khẩu của người dùng"
                      className="flex-1 min-w-0 bg-slate-100 border border-slate-200 rounded-xl px-3 py-2 font-mono text-slate-500 cursor-not-allowed"
                    />
                    {!isViewOnly && (
                      <button
                        type="button"
                        onClick={() => {
                          setTDetailPassword('password');
                          const resetTeacher: Teacher = {
                            ...detailTeacher,
                            password: 'password',
                            needsPasswordReset: true,
                          };
                          setDetailTeacher(resetTeacher);
                          onUpdateTeacher(resetTeacher, detailTeacher.id);
                          triggerAlert(
                            'Đã đặt lại mật khẩu',
                            `Đã khôi phục về mật khẩu ban đầu cho tài khoản ${resolveTeacherUsername(detailTeacher, departments)} (giảng viên ${detailTeacher.name}). Mật khẩu: password`
                          );
                        }}
                        className="px-2.5 py-2 border border-teal-200 bg-teal-50 hover:bg-teal-600 hover:text-white text-teal-700 rounded-xl font-bold inline-flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
                      >
                        <Key className="h-3.5 w-3.5" />
                        Đặt lại
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400">Mật khẩu được ẩn. Bấm "Đặt lại" để đưa về mật khẩu ban đầu.</p>
                </div>

                <div className="space-y-1 sm:col-span-2">
                  <label className="font-semibold text-slate-600 block">Gmail khôi phục mật khẩu</label>
                  {dTRecoveryChanging && !isViewOnly ? (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="email"
                        autoFocus
                        value={dTRecoveryEmail}
                        onChange={(e) => setDTRecoveryEmail(e.target.value)}
                        placeholder="Nhập Gmail khôi phục mới, VD: giangvien@gmail.com"
                        className="flex-1 min-w-0 bg-white border border-slate-200 rounded-xl px-3 py-2 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setDTRecoveryEmail(resolveRecoveryEmail(detailTeacher));
                          setDTRecoveryChanging(false);
                        }}
                        className="px-2.5 py-2 border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 rounded-xl font-bold cursor-pointer shrink-0"
                      >
                        Hủy đổi
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        disabled
                        readOnly
                        value={maskEmail(dTRecoveryEmail) || 'Giảng viên chưa đăng ký Gmail khôi phục'}
                        className="flex-1 min-w-0 bg-slate-100 border border-slate-200 rounded-xl px-3 py-2 font-mono text-slate-600 cursor-not-allowed"
                      />
                      {!isViewOnly && (
                        <button
                          type="button"
                          onClick={() => {
                            setDTRecoveryEmail('');
                            setDTRecoveryChanging(true);
                          }}
                          className="px-2.5 py-2 border border-blue-200 bg-blue-50 hover:bg-blue-600 hover:text-white text-blue-700 rounded-xl font-bold cursor-pointer shrink-0 transition-colors"
                        >
                          Đổi Gmail
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="space-y-1">
                  <label className="font-semibold text-slate-600 block">Trạng thái công tác</label>
                  <select
                    disabled={isViewOnly}
                    value={dTStatus}
                    onChange={(e) => setDTStatus(e.target.value as TeacherWorkStatus)}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-semibold disabled:bg-slate-100 disabled:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    {TEACHER_WORK_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Dual-Flag Lock Control Panel */}
              <div
                className={`border rounded-2xl p-4 space-y-3 ${
                  detailTeacherLockEffective
                    ? 'border-red-200 bg-red-50/40'
                    : 'border-emerald-200 bg-emerald-50/40'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="font-bold text-slate-900 flex items-center gap-1.5">
                      {detailTeacherLockEffective ? (
                        <>
                          <Lock className="h-4 w-4 text-red-600" />
                          <span>Trạng thái tài khoản: ĐANG BỊ KHÓA</span>
                        </>
                      ) : (
                        <>
                          <Unlock className="h-4 w-4 text-emerald-700" />
                          <span>Trạng thái tài khoản: ĐANG HOẠT ĐỘNG</span>
                        </>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-600 mt-1 space-y-0.5">
                      <div>
                        • Khóa tay (lockedManually):{' '}
                        <strong className={dTLockedManually ? 'text-red-700' : 'text-slate-800'}>
                          {dTLockedManually ? 'Đang bật' : 'Đang tắt'}
                        </strong>
                      </div>
                      <div>
                        • Trạng thái công tác ({dTStatus}):{' '}
                        <strong
                          className={
                            isTeacherStatusAutoLocked(dTStatus) ? 'text-red-700' : 'text-emerald-700'
                          }
                        >
                          {isTeacherStatusAutoLocked(dTStatus)
                            ? 'Tự động khóa tài khoản'
                            : 'Vẫn cho phép đăng nhập'}
                        </strong>
                      </div>
                      {dTLockedManually && !isTeacherStatusAutoLocked(dTStatus) && (
                        <div className="text-amber-700 font-semibold">
                          Lưu ý: Tài khoản vẫn bị khóa do cờ khóa tay đang bật.
                        </div>
                      )}
                    </div>
                  </div>

                  {!isViewOnly && (
                    <button
                      type="button"
                      onClick={() => setDTLockedManually((prev) => !prev)}
                      className={`px-3.5 py-2 rounded-xl font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors ${
                        dTLockedManually
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                          : 'bg-red-600 hover:bg-red-700 text-white'
                      }`}
                    >
                      {dTLockedManually ? (
                        <>
                          <Unlock className="h-3.5 w-3.5" />
                          Mở khóa tay
                        </>
                      ) : (
                        <>
                          <Lock className="h-3.5 w-3.5" />
                          Khóa tài khoản
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>

              {/* Assigned Classes List for Teacher */}
              <div className="border border-slate-200 rounded-2xl p-4 bg-slate-50/60 space-y-3">
                <div className="font-bold text-slate-900 flex items-center gap-1.5">
                  <BookOpen className="h-4 w-4 text-blue-600" />
                  Danh sách lớp đang phụ trách
                </div>

                {(() => {
                  const teachingClasses = getTeacherClasses(detailTeacher.id);
                  const advisorClasses = getTeacherAdvisorClasses(detailTeacher.id);

                  return (
                    <div className="space-y-3">
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-semibold text-slate-500">
                          Lớp học phần đang giảng dạy ({teachingClasses.length})
                        </div>
                        {teachingClasses.length > 0 ? (
                          <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl bg-white">
                            {teachingClasses.map((cls) => (
                              <div key={cls.id} className="p-2.5 flex items-center justify-between gap-2">
                                <div>
                                  <div className="font-bold text-slate-900">{cls.name}</div>
                                  <div className="text-[11px] text-slate-500 font-mono">
                                    {cls.id} · {cls.scheduleString} · {cls.room}
                                  </div>
                                </div>
                                <span className="text-[11px] font-semibold text-slate-600 shrink-0">
                                  {cls.teacherId === detailTeacher.id ? 'Phụ trách chính' : 'Đồng giảng dạy'}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="text-slate-400 text-[11px]">Chưa được phân công lớp học phần nào.</div>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        <div className="text-[11px] font-semibold text-slate-500">
                          Lớp hành chính cố vấn ({advisorClasses.length})
                        </div>
                        {advisorClasses.length > 0 ? (
                          <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl bg-white">
                            {advisorClasses.map((ac) => (
                              <div key={ac.id} className="p-2.5 flex items-center justify-between gap-2">
                                <div>
                                  <div className="font-bold text-slate-900">
                                    {ac.name} <span className="font-mono text-slate-500">({ac.id})</span>
                                  </div>
                                  <div className="text-[11px] text-slate-500">
                                    Khoa {ac.department} · Khóa {ac.cohort}
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="text-slate-400 text-[11px]">Chưa làm cố vấn lớp hành chính nào.</div>
                        )}
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Footer Actions */}
              <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setDetailTeacher(null)}
                  className="px-4 py-2 border border-slate-200 text-slate-600 rounded-xl font-bold hover:bg-slate-50 cursor-pointer"
                >
                  Đóng
                </button>
                {!isViewOnly && (
                  <button
                    type="submit"
                    className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Save className="h-3.5 w-3.5" />
                    Lưu thay đổi
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL TẠO HỒ SƠ MỚI ================= */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h4 className="font-extrabold text-slate-900 text-sm">
                {mode === 'student' ? 'Thêm hồ sơ Sinh viên mới' : 'Thêm hồ sơ Giảng viên mới'}
              </h4>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {mode === 'student' ? (
              <form noValidate onSubmit={handleCreateStudentSubmit} className="space-y-4 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="font-semibold text-slate-600 block">
                      Mã sinh viên ({STUDENT_ID_LENGTH} chữ số)
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={STUDENT_ID_LENGTH}
                      required
                      value={newSId}
                      onChange={(e) =>
                        setNewSId(e.target.value.replace(/\D/g, '').slice(0, STUDENT_ID_LENGTH))
                      }
                      placeholder="VD: 202600000001"
                      className="w-full border border-slate-200 rounded-xl px-3 py-2 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="font-semibold text-slate-600 block">Họ và Tên</label>
                    <input
                      type="text"
                      required
                      value={newSName}
                      onChange={(e) => {
                        const val = e.target.value;
                        setNewSName(val);
                        if (!newSEmailEdited) {
                          setNewSEmail(generateUniqueSchoolEmail(val, allExistingEmails));
                        }
                      }}
                      placeholder="VD: Nguyễn Khánh Linh"
                      className="w-full border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="font-semibold text-slate-600 block">Ngày sinh</label>
                    <input
                      type="date"
                      value={newSDob}
                      onChange={(e) => setNewSDob(e.target.value)}
                      className="w-full border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="font-semibold text-slate-600 block">Số điện thoại</label>
                    <input
                      type="text"
                      value={newSPhone}
                      onChange={(e) => setNewSPhone(e.target.value)}
                      className="w-full border border-slate-200 rounded-xl px-3 py-2 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div className="space-y-1 sm:col-span-2">
                    <label className="font-semibold text-slate-600 flex items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5 text-slate-400" />
                      Địa chỉ liên hệ
                    </label>
                    <input
                      type="text"
                      value={newSAddress}
                      onChange={(e) => setNewSAddress(e.target.value)}
                      placeholder="Nhập địa chỉ liên hệ..."
                      className="w-full border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div className="space-y-1 sm:col-span-2">
                    <label className="font-semibold text-slate-600 block">
                      Email trường cấp (@hpuni.edu.vn)
                    </label>
                    <input
                      type="email"
                      value={newSEmail}
                      onChange={(e) => {
                        setNewSEmail(e.target.value);
                        setNewSEmailEdited(true);
                      }}
                      placeholder="linhnk@hpuni.edu.vn"
                      className="w-full border border-slate-200 rounded-xl px-3 py-2 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.6fr)] gap-4 items-start">
                    <div className="space-y-2">
                      <div className="space-y-1">
                        <label className="font-semibold text-slate-600 block">Khoa đào tạo</label>
                        <select
                          required
                          value={newSDept}
                          onChange={(e) => {
                            setNewSDept(e.target.value);
                            setNewSMajor('');
                          }}
                          className="w-full border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                        >
                          <option value="">-- Chọn Khoa --</option>
                          {deptNames.map((d) => (
                            <option key={d} value={d}>
                              {d}
                            </option>
                          ))}
                        </select>
                        {deptNames.length === 0 && (
                          <p className="text-[11px] text-amber-700 font-medium">
                            Chưa có Khoa nào. Vui lòng tạo Khoa trong mục Quản lý Khoa trước.
                          </p>
                        )}
                      </div>
                      {getMajorsForDept(newSDept).length > 0 && (
                        <div className="space-y-1">
                          <label className="font-semibold text-slate-600 block">Chuyên ngành</label>
                          <select
                            required
                            value={newSMajor}
                            onChange={(e) => setNewSMajor(e.target.value)}
                            className="w-full border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                          >
                            <option value="">-- Chọn chuyên ngành --</option>
                            {getMajorsForDept(newSDept).map((m) => (
                              <option key={m} value={m}>
                                {m}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                    <div className="space-y-1">
                      <label className="font-semibold text-slate-600 block">Khóa</label>
                      <input
                        type="text"
                        value={newSCohort}
                        onChange={(e) => setNewSCohort(e.target.value.toUpperCase())}
                        className="w-full border border-slate-200 rounded-xl px-3 py-2 font-mono uppercase focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="font-semibold text-slate-600 block">Lớp hành chính</label>
                      <input
                        type="text"
                        value={newSClassId}
                        onChange={(e) => {
                          setNewSClassId(e.target.value);
                          const autoC = extractCohort(e.target.value);
                          if (autoC) setNewSCohort(autoC);
                        }}
                        className="w-full border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="font-semibold text-slate-600 block">Tên đăng nhập (= Mã sinh viên)</label>
                    <input
                      type="text"
                      disabled
                      readOnly
                      value={newSId || ''}
                      className="w-full bg-slate-100 border border-slate-200 rounded-xl px-3 py-2 font-mono text-slate-600 cursor-not-allowed"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="font-semibold text-slate-600 block">Mật khẩu khởi tạo</label>
                    <div className="relative">
                      <input
                        type={showNewSPassword ? 'text' : 'password'}
                        value={newSPassword}
                        onChange={(e) => setNewSPassword(e.target.value)}
                        className="w-full border border-slate-200 rounded-xl pl-3 pr-9 py-2 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewSPassword((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800 cursor-pointer"
                        title={showNewSPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                      >
                        {showNewSPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1 sm:col-span-2">
                    <label className="font-semibold text-slate-600 block">
                      Gmail khôi phục (SV tự điền khi kích hoạt)
                    </label>
                    <input
                      type="email"
                      value={newSRecoveryEmail}
                      onChange={(e) => setNewSRecoveryEmail(e.target.value)}
                      placeholder="Để trống nếu SV tự nhập khi kích hoạt..."
                      className="w-full border border-slate-200 rounded-xl px-3 py-2 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="font-semibold text-slate-600 block">Trạng thái học tập</label>
                    <select
                      value={newSStatus}
                      onChange={(e) => {
                        const next = e.target.value as StudentAcademicStatus;
                        setNewSStatus(next);
                        if (next !== 'Bảo lưu' && next !== 'Tạm nghỉ' && next !== 'Thôi học') {
                          setNewSStatusReason('');
                        }
                      }}
                      className="w-full border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      {STUDENT_ACADEMIC_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>

                  {(newSStatus === 'Bảo lưu' || newSStatus === 'Tạm nghỉ' || newSStatus === 'Thôi học') && (
                    <div className="space-y-1 sm:col-span-2">
                      <label className="font-semibold text-slate-600 block">
                        Lý do {newSStatus.toLowerCase()} (nếu có)
                      </label>
                      <input
                        type="text"
                        value={newSStatusReason}
                        onChange={(e) => setNewSStatusReason(e.target.value)}
                        placeholder="Nhập lý do (không bắt buộc)..."
                        className="w-full border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  )}
                </div>
                <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setShowCreateModal(false)}
                    className="px-4 py-2 border border-slate-200 rounded-xl font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold cursor-pointer"
                  >
                    Tạo hồ sơ
                  </button>
                </div>
              </form>
            ) : (
              <form noValidate onSubmit={handleCreateTeacherSubmit} className="space-y-4 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="font-semibold text-slate-600 block">
                      Mã giảng viên ({TEACHER_ID_LENGTH} chữ số)
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={TEACHER_ID_LENGTH}
                      required
                      value={newTId}
                      onChange={(e) =>
                        setNewTId(e.target.value.replace(/\D/g, '').slice(0, TEACHER_ID_LENGTH))
                      }
                      placeholder="VD: 1001"
                      className="w-full border border-slate-200 rounded-xl px-3 py-2 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="font-semibold text-slate-600 block">Họ và Tên</label>
                    <input
                      type="text"
                      required
                      value={newTName}
                      onChange={(e) => {
                        const val = e.target.value;
                        setNewTName(val);
                        if (!newTEmailEdited) {
                          setNewTEmail(generateUniqueSchoolEmail(val, allExistingEmails));
                        }
                        if (!newTUsernameEdited) {
                          setNewTUsername(
                            generateUniqueTeacherUsername(
                              val,
                              newTDept,
                              departments,
                              allExistingTeacherUsernames
                            )
                          );
                        }
                      }}
                      placeholder="VD: Nguyễn Khánh Linh"
                      className="w-full border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    {newTName.trim() && (
                      <p className="text-[11px] text-slate-500">
                        Hiển thị kèm chức vị:{' '}
                        <strong className="text-slate-800">
                          {formatTeacherNameWithTitle(newTName, newTDegree)}
                        </strong>
                      </p>
                    )}
                  </div>

                  <div className="space-y-1">
                    <label className="font-semibold text-slate-600 block">Ngày sinh</label>
                    <input
                      type="date"
                      value={newTDob}
                      onChange={(e) => setNewTDob(e.target.value)}
                      className="w-full border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="font-semibold text-slate-600 block">Số điện thoại</label>
                    <input
                      type="text"
                      value={newTPhone}
                      onChange={(e) => setNewTPhone(e.target.value)}
                      className="w-full border border-slate-200 rounded-xl px-3 py-2 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div className="space-y-1 sm:col-span-2">
                    <label className="font-semibold text-slate-600 flex items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5 text-slate-400" />
                      Địa chỉ liên hệ
                    </label>
                    <input
                      type="text"
                      value={newTAddress}
                      onChange={(e) => setNewTAddress(e.target.value)}
                      placeholder="Nhập địa chỉ liên hệ..."
                      className="w-full border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div className="space-y-1 sm:col-span-2">
                    <label className="font-semibold text-slate-600 block">Email trường cấp (@hpuni.edu.vn)</label>
                    <input
                      type="email"
                      value={newTEmail}
                      onChange={(e) => {
                        setNewTEmail(e.target.value);
                        setNewTEmailEdited(true);
                      }}
                      placeholder="linhnk@hpuni.edu.vn"
                      className="w-full border border-slate-200 rounded-xl px-3 py-2 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="font-semibold text-slate-600 block">Khoa</label>
                    <select
                      required
                      value={newTDept}
                      onChange={(e) => {
                        const nextDept = e.target.value;
                        setNewTDept(nextDept);
                        if (!newTUsernameEdited) {
                          setNewTUsername(
                            generateUniqueTeacherUsername(
                              newTName,
                              nextDept,
                              departments,
                              allExistingTeacherUsernames
                            )
                          );
                        }
                      }}
                      className="w-full border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="">-- Chọn Khoa --</option>
                      {deptNames.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                    {deptNames.length === 0 && (
                      <p className="text-[11px] text-amber-700 font-medium">
                        Chưa có Khoa nào. Vui lòng tạo Khoa trong mục Quản lý Khoa trước.
                      </p>
                    )}
                  </div>

                  <div className="space-y-1">
                    <label className="font-semibold text-slate-600 block">Học vị</label>
                    <select
                      value={newTDegree}
                      onChange={(e) => setNewTDegree(e.target.value)}
                      className="w-full border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      {TEACHER_DEGREES.map((deg) => (
                        <option key={deg} value={deg}>
                          {deg}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="font-semibold text-slate-600 block">
                      Tên đăng nhập (họ tên_khoa)
                    </label>
                    <input
                      type="text"
                      required
                      value={newTUsername}
                      onChange={(e) => {
                        setNewTUsername(e.target.value.toLowerCase().replace(/\s+/g, ''));
                        setNewTUsernameEdited(true);
                      }}
                      placeholder="nguyenkhanhlinh_cntt"
                      className="w-full border border-slate-200 rounded-xl px-3 py-2 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="font-semibold text-slate-600 block">Mật khẩu khởi tạo</label>
                    <div className="relative">
                      <input
                        type={showNewTPassword ? 'text' : 'password'}
                        value={newTPassword}
                        onChange={(e) => setNewTPassword(e.target.value)}
                        className="w-full border border-slate-200 rounded-xl pl-3 pr-9 py-2 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewTPassword((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800 cursor-pointer"
                        title={showNewTPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                      >
                        {showNewTPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1 sm:col-span-2">
                    <label className="font-semibold text-slate-600 block">Gmail khôi phục (GV tự điền khi kích hoạt)</label>
                    <input
                      type="email"
                      value={newTRecoveryEmail}
                      onChange={(e) => setNewTRecoveryEmail(e.target.value)}
                      placeholder="Để trống nếu GV tự nhập khi kích hoạt..."
                      className="w-full border border-slate-200 rounded-xl px-3 py-2 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="font-semibold text-slate-600 block">Trạng thái công tác</label>
                    <select
                      value={newTStatus}
                      onChange={(e) => setNewTStatus(e.target.value as TeacherWorkStatus)}
                      className="w-full border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      {TEACHER_WORK_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setShowCreateModal(false)}
                    className="px-4 py-2 border border-slate-200 rounded-xl font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold cursor-pointer"
                  >
                    Tạo hồ sơ
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
