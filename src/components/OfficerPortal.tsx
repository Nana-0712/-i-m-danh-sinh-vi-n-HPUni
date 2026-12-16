/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import { 
  ShieldCheck, UserPlus, Users, Settings, Camera, Check, 
  Trash2, Search, Sliders, AlertCircle, RefreshCw, Cpu, Database,
  BookOpen, Calendar, Key, Award, UserCheck, Plus, X, Edit, BarChart3, Download,
  AlertTriangle, CheckCircle, HelpCircle, Video, Lock, Unlock, LogOut,
  Building2, ScanFace
} from 'lucide-react';
import {
  Student,
  Teacher,
  ClassSection,
  AttendanceRecord,
  LessonSession,
  PlayRoom,
  Course,
  CourseScopeType,
  Department,
  FaceRecognitionLog,
  AdminClass,
  SubAdminAccount,
  OfficerPermissionKey,
} from '../types.ts';
import { extractCohort } from '../data.ts';
import { computeStudentLockState, formatTeacherNameWithTitle } from '../lib/accountLock.ts';
import PortalSidebarLayout, { SidebarNavItem } from './PortalSidebarLayout.tsx';
import FaceIdNotebookSection from './FaceIdNotebookSection.tsx';
import OrganizationAccountsSection from './OrganizationAccountsSection.tsx';
import SystemReportsSection, { ReportSubTab } from './SystemReportsSection.tsx';
import DepartmentMajorMegaMenu from './DepartmentMajorMegaMenu.tsx';
import { exportTableToExcel } from '../lib/excelExport.ts';
import { findTeachingConflict, describeConflict } from '../lib/teachingConflicts.ts';
import {
  parseSemesterAndYear,
  cleanAcademicYearString,
  getClassSemesterParts,
} from '../lib/semester.ts';
import { naturalCompare } from '../lib/sorting.ts';

function formatToDateVN(d?: string): string {
  if (!d) return '';
  const parts = d.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return d;
}

// Parse period numbers from timeSlot string (e.g. "Tiết 1-3" -> [1, 2, 3], "Tiết 7-8" -> [7, 8])
export function getPeriodsFromTimeSlot(timeSlot: string): number[] {
  if (!timeSlot) return [];
  const norm = timeSlot.toLowerCase();
  
  // Find ranges like "1-3" or "1-4" or "7-8" or "10-12"
  const rangeMatch = norm.match(/(\d+)\s*-\s*(\d+)/);
  if (rangeMatch) {
    const start = parseInt(rangeMatch[1], 10);
    const end = parseInt(rangeMatch[2], 10);
    const periods: number[] = [];
    for (let i = start; i <= end; i++) {
      periods.push(i);
    }
    return periods;
  }
  
  // Find lists or commas like "1,2,3" or "4,5"
  let textToParse = norm;
  if (norm.includes('(')) {
    textToParse = norm.split('(')[0]; // Drop times in details like "Tiết 1-3 (7:00 - 9:30)"
  }
  
  const numbers = textToParse.match(/\d+/g);
  if (numbers) {
    const parsed = numbers.map(n => parseInt(n, 10)).filter(n => n >= 1 && n <= 15);
    if (parsed.length > 0) {
      return parsed;
    }
  }

  // Fallback direct checks
  if (norm.includes('1-3')) return [1, 2, 3];
  if (norm.includes('4-5')) return [4, 5];
  if (norm.includes('4-6')) return [4, 5, 6];
  if (norm.includes('7-8')) return [7, 8];
  if (norm.includes('7-9')) return [7, 8, 9];
  if (norm.includes('10-12')) return [10, 11, 12];
  if (norm.includes('1-4')) return [1, 2, 3, 4];
  if (norm.includes('1-5')) return [1, 2, 3, 4, 5];
  if (norm.includes('7-12')) return [7, 8, 9, 10, 11, 12];

  return [];
}

// Check if two timeSlots (periods) are overlapping
export function areTimeSlotsOverlapping(slotA: string, slotB: string): boolean {
  if (!slotA || !slotB) return false;
  const periodsA = getPeriodsFromTimeSlot(slotA);
  const periodsB = getPeriodsFromTimeSlot(slotB);
  if (periodsA.length === 0 || periodsB.length === 0) {
    // If parsing fails, fall back to exact match
    return slotA.trim().toUpperCase() === slotB.trim().toUpperCase();
  }
  return periodsA.some(p => periodsB.includes(p));
}

interface OfficerPortalProps {
  students: Student[];
  teachers: Teacher[];
  classes: ClassSection[];
  courses: Course[];
  departments: Department[];
  adminClasses: AdminClass[];
  onAddAdminClass: (cls: AdminClass) => void;
  onUpdateAdminClass: (cls: AdminClass, previousId?: string) => void;
  onDeleteAdminClass: (classId: string) => void;
  subAdmins: SubAdminAccount[];
  onAddSubAdmin: (account: SubAdminAccount) => void;
  onUpdateSubAdmin: (account: SubAdminAccount) => void;
  onDeleteSubAdmin: (id: string) => void;
  currentOfficerId?: string;
  onAddDepartment: (d: Department) => void;
  onUpdateDepartment: (d: Department, previousName?: string) => void;
  onDeleteDepartment: (id: string) => void;
  faceRecognitionLogs: FaceRecognitionLog[];
  onLogFaceRecognition?: (log: FaceRecognitionLog) => void;
  onAddCourse: (c: Course) => void;
  onUpdateCourse: (c: Course, previousId?: string) => void;
  onDeleteCourse: (id: string) => void;
  attendanceRecords: AttendanceRecord[];
  rooms: PlayRoom[];
  onAddRoom: (r: PlayRoom) => void;
  onUpdateRoom: (r: PlayRoom) => void;
  onDeleteRoom: (id: string) => void;
  onRegisterFace: (studentId: string, imageUri: string) => void;
  onDeleteFacePattern: (studentId: string) => void;
  onAddStudent: (s: Student) => void;
  onUpdateStudent: (s: Student, previousId?: string) => void;
  onDeleteStudent: (id: string) => void;
  onAddTeacher: (t: Teacher) => void;
  onUpdateTeacher: (t: Teacher, previousId?: string) => void;
  onDeleteTeacher: (id: string) => void;
  onAddClass: (c: ClassSection) => void;
  onUpdateClass: (c: ClassSection, previousId?: string) => void;
  onDeleteClass: (id: string) => void;
  onLogout: () => void;
}

type OfficerTabId =
  | 'students'
  | 'org_departments'
  | 'org_classes'
  | 'accounts_students'
  | 'accounts_teachers'
  | 'accounts_permissions'
  | 'courses'
  | 'schedules'
  | 'classes'
  | 'rooms'
  | 'reports_attendance'
  | 'reports_departments'
  | 'reports_faceid';

const TAB_TO_PERMISSION: Record<OfficerTabId, OfficerPermissionKey> = {
  students: 'face_id',
  org_departments: 'org_departments',
  org_classes: 'org_classes',
  accounts_students: 'profiles_students',
  accounts_teachers: 'profiles_teachers',
  accounts_permissions: 'permissions',
  courses: 'courses',
  classes: 'classes',
  schedules: 'schedules',
  rooms: 'rooms',
  reports_attendance: 'reports',
  reports_departments: 'reports',
  reports_faceid: 'reports',
};

export default function OfficerPortal({
  students,
  teachers = [],
  classes = [],
  courses = [],
  departments = [],
  adminClasses = [],
  onAddAdminClass,
  onUpdateAdminClass,
  onDeleteAdminClass,
  subAdmins = [],
  onAddSubAdmin,
  onUpdateSubAdmin,
  onDeleteSubAdmin,
  currentOfficerId = 'ADMIN_CB01',
  onAddDepartment,
  onUpdateDepartment,
  onDeleteDepartment,
  faceRecognitionLogs = [],
  onLogFaceRecognition,
  onAddCourse,
  onUpdateCourse,
  onDeleteCourse,
  attendanceRecords = [],
  rooms = [],
  onAddRoom,
  onUpdateRoom,
  onDeleteRoom,
  onRegisterFace,
  onDeleteFacePattern,
  onAddStudent,
  onUpdateStudent,
  onDeleteStudent,
  onAddTeacher,
  onUpdateTeacher,
  onDeleteTeacher,
  onAddClass,
  onUpdateClass,
  onDeleteClass,
  onLogout,
}: OfficerPortalProps) {
  const currentSubAdmin =
    currentOfficerId !== 'ADMIN_CB01'
      ? subAdmins.find((sa) => sa.id === currentOfficerId) || null
      : null;

  const hasPermission = (perm: OfficerPermissionKey): boolean => {
    if (currentOfficerId === 'ADMIN_CB01') return true; // Quản trị gốc có toàn quyền
    if (!currentSubAdmin) return false; // Không tìm thấy tài khoản phân quyền -> không cấp quyền
    return currentSubAdmin.permissions.includes(perm);
  };

  // Navigation tabs (Quản lý Khoa, Lớp, Hồ sơ, Phân quyền & 5 mục con Báo cáo nằm ở thanh bên trái)
  const [activeTab, setActiveTab] = useState<OfficerTabId>('students');

  // Ensure activeTab stays within permitted tabs if logged in as a sub-admin
  useEffect(() => {
    const requiredPerm = TAB_TO_PERMISSION[activeTab];
    if (!hasPermission(requiredPerm)) {
      const firstAllowed = (Object.keys(TAB_TO_PERMISSION) as OfficerTabId[]).find((tab) =>
        hasPermission(TAB_TO_PERMISSION[tab])
      );
      if (firstAllowed) {
        setActiveTab(firstAllowed);
      }
    }
  }, [currentOfficerId, subAdmins, activeTab]);

  // Custom dialog/confirm states to bypass iframe confirm/alert restrictions
  const [confirmDialog, setConfirmDialog] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
  } | null>(null);

  const [alertDialog, setAlertDialog] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    onClose?: () => void;
  } | null>(null);

  const triggerConfirm = (title: string, message: string, onConfirm: () => void) => {
    setConfirmDialog({ isOpen: true, title, message, onConfirm });
  };

  const triggerAlert = (title: string, message: string, onClose?: () => void) => {
    setAlertDialog({ isOpen: true, title, message, onClose });
  };

  // Course management state, filters (Khoa, Khóa) & form state
  const [courseSearchQuery, setCourseSearchQuery] = useState('');
  const [courseDeptFilter, setCourseDeptFilter] = useState('');
  const [courseCohortFilter, setCourseCohortFilter] = useState('');
  const [showCourseForm, setShowCourseForm] = useState(false);
  const [coId, setCoId] = useState('');
  const [coName, setCoName] = useState('');
  const [coCredits, setCoCredits] = useState(3);
  const [coDept, setCoDept] = useState('');
  const [coScopeType, setCoScopeType] = useState<CourseScopeType>('DEPARTMENT');
  const [coScopeDept, setCoScopeDept] = useState('');
  const [coScopeDepts, setCoScopeDepts] = useState<string[]>([]);
  const [coCohort, setCoCohort] = useState('');
  const [editingCourseId, setEditingCourseId] = useState<string | null>(null);

  // CLASS & SCHEDULING STATE + Filters (Khoa, Khóa, Học phần, Lớp)
  const [classSearchQuery, setClassSearchQuery] = useState('');
  const [classDeptFilter, setClassDeptFilter] = useState('');
  const [classCohortFilter, setClassCohortFilter] = useState('');
  const [classCourseFilter, setClassCourseFilter] = useState('');
  const [classAdminFilter, setClassAdminFilter] = useState('');
  const [classStatusFilter, setClassStatusFilter] = useState<'ALL' | 'OPEN' | 'NOT_STARTED' | 'ENDED' | 'CLOSED'>('ALL');
  const [showClassForm, setShowClassForm] = useState(false);
  const [editingClass, setEditingClass] = useState<ClassSection | null>(null);
  
  // Class Form States (3 sections: Thông tin lớp học phần, Phân công giảng viên, Thông tin tổ chức lớp)
  const [cId, setCId] = useState('');
  const [cName, setCName] = useState('');
  const [cCredits, setCCredits] = useState(3);
  const [cDept, setCDept] = useState('');
  const [cCohort, setCCohort] = useState('');
  const [cRoom, setCRoom] = useState('');
  const [cSchedule, setCSchedule] = useState('');
  const [cTeacherId, setCTeacherId] = useState(''); // Giảng viên phụ trách chính
  const [cTeacherIds, setCTeacherIds] = useState<string[]>([]); // Một hoặc nhiều giảng viên được phân công
  const [teacherAssignDeptFilter, setTeacherAssignDeptFilter] = useState('');
  const [teacherAssignSearch, setTeacherAssignSearch] = useState('');
  const [cLearningFormat, setCLearningFormat] = useState<'OFFLINE' | 'ONLINE'>('OFFLINE');
  const [cStatus, setCStatus] = useState<'OPEN' | 'CLOSED'>('OPEN');
  const [cTotalWeeks, setCTotalWeeks] = useState(15);
  const [teachingSlots, setTeachingSlots] = useState<{ dayOfWeek: string; selectedPeriods: number[] }[]>([
    { dayOfWeek: 'Thứ hai', selectedPeriods: [] }
  ]);
  const [cStartDate, setCStartDate] = useState('');
  const [cEndDate, setCEndDate] = useState('');
  const [cCourseId, setCCourseId] = useState('');
  const [cTerm, setCTerm] = useState('Học kỳ 1');
  const [cYear, setCYear] = useState('2025 - 2026');
  const [cMaxCapacity, setCMaxCapacity] = useState(50);

  // Student Enrollment & Class Students Viewing state (Phân lớp học & Xem DS sinh viên lớp học phần)
  const [enrollingClass, setEnrollingClass] = useState<ClassSection | null>(null);
  const [selectedAdminClassesToEnroll, setSelectedAdminClassesToEnroll] = useState<string[]>([]);
  const [enrollStudentSearch, setEnrollStudentSearch] = useState('');
  const [viewingClassStudents, setViewingClassStudents] = useState<ClassSection | null>(null);
  const [viewingClassStudentSearch, setViewingClassStudentSearch] = useState('');

  // SỬA: Lịch dạy - Chỉ xem (Chọn Khoa, Ngành, Môn học, GV, Lớp)
  const [filterScheduleDept, setFilterScheduleDept] = useState('');
  const [filterScheduleMajor, setFilterScheduleMajor] = useState('');
  const [filterCourseId, setFilterCourseId] = useState('');
  const [filterTeacherId, setFilterTeacherId] = useState('');
  const [filterClassId, setFilterClassId] = useState('');

  // CLASSROOMS MANAGEMENT STATE
  const [selectedZoneFilter, setSelectedZoneFilter] = useState<string>('ALL');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<string>('ALL');
  const [editingRoomId, setEditingRoomId] = useState<string | null>(null);
  const [newRoomName, setNewRoomName] = useState('');
  const [newRoomZone, setNewRoomZone] = useState('Khu A');
  const [newRoomBuilding, setNewRoomBuilding] = useState('A1');
  const [newRoomType, setNewRoomType] = useState<'THEORY' | 'PRACTICE'>('PRACTICE');
  const [showAddRoomForm, setShowAddRoomForm] = useState(false);
  const [roomSuccessMessage, setRoomSuccessMessage] = useState('');

  // Tự tính ngày kết thúc khi ngày bắt đầu hoặc số tuần thay đổi
  useEffect(() => {
    if (!cStartDate || !cTotalWeeks) return;

    const parts = cStartDate.split('-').map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return;
    const d = new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
    if (Number.isNaN(d.getTime())) return;

    d.setDate(d.getDate() + (Math.max(1, Number(cTotalWeeks)) - 1) * 7);
    const yr = d.getFullYear();
    const mo = String(d.getMonth() + 1).padStart(2, '0');
    const da = String(d.getDate()).padStart(2, '0');
    setCEndDate(`${yr}-${mo}-${da}`);
  }, [cStartDate, cTotalWeeks]);

  // CLASSROOMS CRUD HANDLERS
  const openRoomEdit = (roomObj: PlayRoom) => {
    setRoomSuccessMessage('');
    setEditingRoomId(roomObj.id);
    setNewRoomName(roomObj.name);
    const normalizedZone = (roomObj.zone as string) === 'Khu D' ? 'Khu C' : roomObj.zone;
    setNewRoomZone(normalizedZone);
    setNewRoomBuilding((roomObj.zone as string) === 'Khu D' ? 'C1' : roomObj.building);
    setNewRoomType(roomObj.type);
    setShowAddRoomForm(true);
  };

  const handleAddNewRoomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setRoomSuccessMessage('');
    if (!newRoomName.trim()) {
      triggerAlert('Thiếu tên phòng', 'Vui lòng nhập tên phòng học.');
      return;
    }

    if (editingRoomId) {
      const existing = rooms.find(r => r.id === editingRoomId);
      onUpdateRoom({
        id: editingRoomId,
        name: newRoomName.trim(),
        zone: newRoomZone as PlayRoom['zone'],
        building: newRoomBuilding,
        type: newRoomType,
        status: existing?.status || 'ACTIVE'
      });
      triggerAlert('Lưu thành công', 'Đã cập nhật thông tin phòng học thành công!', () => {
        setEditingRoomId(null);
        setNewRoomName('');
        setShowAddRoomForm(false);
      });
      return;
    }

    const newId = `RM-${newRoomBuilding}-${Math.floor(100 + Math.random() * 900)}`;
    const newRoomObj: PlayRoom = {
      id: newId,
      name: newRoomName.trim(),
      zone: newRoomZone as PlayRoom['zone'],
      building: newRoomBuilding,
      type: newRoomType,
      status: 'ACTIVE'
    };

    onAddRoom(newRoomObj);
    triggerAlert('Lưu thành công', 'Đã thêm phòng học mới thành công!', () => {
      setNewRoomName('');
      setShowAddRoomForm(false);
    });
  };

  const handleToggleRoomStatus = (roomObj: PlayRoom) => {
    const updatedStatus = roomObj.status === 'ACTIVE' ? 'MAINTENANCE' : 'ACTIVE';
    onUpdateRoom({
      ...roomObj,
      status: updatedStatus
    });
  };

  const handleConfirmDeleteRoom = (roomId: string) => {
    triggerConfirm(
      'Xác nhận xóa phòng học',
      'Bạn có chắc chắn muốn xoá vĩnh viễn phòng học này khỏi hệ thống cơ sở vật chất?',
      () => {
        onDeleteRoom(roomId);
        triggerAlert('Hoàn thành', 'Phòng học đã được xóa thành công khỏi danh sách.');
      }
    );
  };

  // CLASS ACTION IMPLEMENTATIONS
  const openClassCreate = () => {
    const defaultCourse = courses[0];
    const defaultTeacherId = teachers[0]?.id || '';
    const todayStr = new Date().toISOString().split('T')[0];

    setEditingClass(null);
    setCId('');
    setCCourseId(defaultCourse?.id || '');
    setCName(defaultCourse ? defaultCourse.name : '');
    setCCredits(defaultCourse?.credits || 3);
    setCDept(defaultCourse?.department || allDepartmentNames[0] || '');
    setCCohort(defaultCourse?.cohort || allCohorts[0] || '');
    setCRoom(rooms.find(r => r.status === 'ACTIVE')?.id || rooms[0]?.id || '');
    setCSchedule('');
    setCTeacherId(defaultTeacherId);
    setCTeacherIds(defaultTeacherId ? [defaultTeacherId] : []);
    setTeacherAssignDeptFilter('');
    setTeacherAssignSearch('');
    setCLearningFormat('OFFLINE');
    setCStatus('OPEN');
    setCTotalWeeks(15);
    setTeachingSlots([{ dayOfWeek: 'Thứ hai', selectedPeriods: [1, 2, 3] }]);
    setCStartDate(todayStr);
    const end = new Date(todayStr);
    end.setDate(end.getDate() + 14 * 7);
    setCEndDate(end.toISOString().split('T')[0]);
    setCTerm('Học kỳ 1');
    setCYear('2025 - 2026');
    setCMaxCapacity(50);
    setShowClassForm(true);
  };

  const openClassEdit = (cls: ClassSection) => {
    const matchedCourse = courses.find(c => c.id === cls.courseId);
    const rawAssignedIds =
      cls.teacherIds && cls.teacherIds.length > 0
        ? cls.teacherIds
        : cls.teacherId
        ? [cls.teacherId]
        : [];
    const validTeacherIds = rawAssignedIds.filter(id => teachers.some(t => t.id === id));
    const matchedRoom = rooms.find(r => r.id === cls.room || r.name === cls.room);
    const resolvedFormat: 'OFFLINE' | 'ONLINE' =
      cls.learningFormat || (cls.room === 'Trực tuyến (Online)' ? 'ONLINE' : 'OFFLINE');
    const resolvedRoomValue = matchedRoom
      ? matchedRoom.id
      : cls.room === 'Trực tuyến (Online)'
      ? ''
      : (cls.room || '');

    setEditingClass(cls);
    setCId(cls.id);
    setCName(cls.name);
    setCCredits(cls.credits);
    setCDept(cls.department || matchedCourse?.department || '');
    setCCohort(cls.cohort || matchedCourse?.cohort || '');
    setCRoom(resolvedRoomValue);
    setCSchedule(cls.scheduleString);
    setCTeacherIds(validTeacherIds);
    setCTeacherId(
      cls.teacherId && validTeacherIds.includes(cls.teacherId)
        ? cls.teacherId
        : (validTeacherIds[0] || '')
    );
    setTeacherAssignDeptFilter('');
    setTeacherAssignSearch('');
    setCLearningFormat(resolvedFormat);
    setCStatus(cls.status || 'OPEN');
    setCTotalWeeks(cls.totalSessions || 15);
    
    // Parse schedule string like: "Thứ hai, Tiết 1,2; Thứ năm, Tiết 3"
    let initialSlots: { dayOfWeek: string; selectedPeriods: number[] }[] = [];
    if (cls.scheduleString) {
      const parts = cls.scheduleString.split(';');
      parts.forEach(part => {
        const subparts = part.split(',');
        const dayPart = subparts[0]?.trim();
        let finalDay = 'Thứ hai';
        ['Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy', 'Chủ nhật'].forEach(day => {
          if (dayPart && dayPart.toLowerCase().includes(day.toLowerCase())) {
            finalDay = day;
          }
        });
        
        let periodsList: number[] = [];
        const regex = /(\d+)/g;
        let match;
        while ((match = regex.exec(part)) !== null) {
          const num = parseInt(match[0]);
          if (num >= 1 && num <= 12 && !periodsList.includes(num)) {
            periodsList.push(num);
          }
        }
        if (periodsList.length > 0) {
          initialSlots.push({ dayOfWeek: finalDay, selectedPeriods: periodsList.sort((a,b)=>a-b) });
        }
      });
    }
    if (initialSlots.length === 0) {
      initialSlots = [{ dayOfWeek: 'Thứ hai', selectedPeriods: [] }];
    }
    setTeachingSlots(initialSlots);

    setCStartDate(cls.startDate || new Date().toISOString().split('T')[0]);
    if (cls.endDate) {
      setCEndDate(cls.endDate);
    } else {
      const end = new Date();
      end.setMonth(end.getMonth() + 3);
      setCEndDate(end.toISOString().split('T')[0]);
    }
    setCCourseId(cls.courseId || '');
    setCMaxCapacity(cls.maxCapacity || 50);
    const semParts = parseSemesterAndYear(cls.semester, cls.academicYear);
    const normalizedTerm =
      semParts.term === 'Học kỳ Hè' ? 'Học kỳ phụ - Hè' : (semParts.term || 'Học kỳ 1');
    setCTerm(normalizedTerm);
    setCYear(semParts.academicYear || '2025 - 2026');
    setShowClassForm(true);
  };

  const toggleTeacherAssignment = (teacherId: string) => {
    setCTeacherIds(prev => {
      if (prev.includes(teacherId)) {
        const next = prev.filter(id => id !== teacherId);
        if (cTeacherId === teacherId) {
          setCTeacherId(next[0] || '');
        }
        return next;
      }
      const next = [...prev, teacherId];
      if (!cTeacherId) {
        setCTeacherId(teacherId);
      }
      return next;
    });
  };

  const handleClassSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanClassId = cId.trim().toUpperCase();
    if (!cleanClassId) {
      triggerAlert('Thiếu mã lớp học phần', 'Vui lòng nhập Mã lớp học phần.');
      return;
    }
    if (!cCourseId) {
      triggerAlert('Thiếu môn học gốc', 'Vui lòng chọn Môn học gốc từ danh mục học phần.');
      return;
    }
    if (cTeacherIds.length === 0) {
      triggerAlert('Chưa phân công giảng viên', 'Vui lòng chọn ít nhất 1 giảng viên giảng dạy lớp học phần.');
      return;
    }
    const primaryTeacherId = cTeacherId && cTeacherIds.includes(cTeacherId) ? cTeacherId : cTeacherIds[0];

    const matchedCourse = courses.find(c => c.id === cCourseId);
    const resolvedName = cName.trim() || (matchedCourse ? `Lớp ${cleanClassId} - ${matchedCourse.name}` : `Lớp ${cleanClassId}`);
    const cleanYear = cleanAcademicYearString(cYear) || '2025 - 2026';
    const resolvedTerm = cTerm.trim() || 'Học kỳ 1';
    
    // Convert teaching slots to string like: "Thứ hai, Tiết 1,2; Thứ năm, Tiết 3"
    const activeSlots = teachingSlots.filter(s => s.selectedPeriods.length > 0);
    const resolvedScheduleString = activeSlots.length > 0 
      ? activeSlots.map(s => `${s.dayOfWeek}, Tiết ${s.selectedPeriods.join(',')}`).join('; ')
      : (cSchedule || 'Chưa thiết lập');

    const firstTimeSlot = activeSlots.length > 0 
      ? `Tiết ${activeSlots[0].selectedPeriods.join(',')}`
      : 'Tiết 1-3';

    const totalWeeks = Math.max(1, Number(cTotalWeeks) || 15);

    const calculatedEndDate = cEndDate || (() => {
      const parts = cStartDate ? cStartDate.split('-').map(Number) : [];
      const parsed =
        parts.length === 3 && !parts.some(Number.isNaN)
          ? new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0)
          : new Date();
      const safeDate = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
      safeDate.setDate(safeDate.getDate() + (totalWeeks - 1) * 7);
      return safeDate.toISOString().split('T')[0];
    })();

    if (cLearningFormat === 'OFFLINE' && rooms.length > 0 && !cRoom.trim() && !editingClass?.room) {
      triggerAlert('Thiếu phòng học', 'Vui lòng chọn Phòng học cho lớp học phần hình thức Trực tiếp.');
      return;
    }

    const payload: ClassSection = {
      id: cleanClassId,
      courseId: cCourseId,
      name: resolvedName,
      credits: matchedCourse ? matchedCourse.credits : Number(cCredits),
      room: cLearningFormat === 'ONLINE' && !cRoom ? 'Trực tuyến (Online)' : (cRoom || editingClass?.room || 'Chưa phân phòng'),
      scheduleString: resolvedScheduleString,
      teacherId: primaryTeacherId,
      teacherIds: cTeacherIds,
      learningFormat: cLearningFormat,
      status: cStatus,
      totalSessions: totalWeeks,
      startDate: cStartDate,
      endDate: calculatedEndDate,
      semester: resolvedTerm,
      academicYear: cleanYear,
      maxCapacity: Math.max(1, Number(cMaxCapacity) || 50),
      department: cDept || matchedCourse?.department || editingClass?.department,
      cohort: cCohort.trim().toUpperCase() || matchedCourse?.cohort || editingClass?.cohort,
      targetClassId: editingClass?.targetClassId,
      lessonSessions: editingClass ? (editingClass.lessonSessions || []) : [
        { id: `SES-${cleanClassId}-1`, lessonNumber: 1, date: cStartDate || new Date().toISOString().split('T')[0], timeSlot: firstTimeSlot, topic: 'Giới thiệu đề cương học phần', status: 'SCHEDULED' }
      ]
    };

    // Kiểm tra trùng lịch theo NGÀY học thực tế (bỏ qua lớp đã khóa và chính lớp đang sửa)
    const teacherConflict = findTeachingConflict(payload, classes, teachers, editingClass ? [editingClass.id] : []);
    if (teacherConflict) {
      triggerAlert('Trùng lịch giảng viên', describeConflict(teacherConflict));
      return;
    }

    if (editingClass) {
      if (
        classes.some(
          (x) => x.id.toUpperCase() === cleanClassId && x.id !== editingClass.id
        )
      ) {
        triggerAlert('Lỗi trùng mã', `Thất bại: Đã tồn tại lớp học phần có mã lớp ${cleanClassId}!`);
        return;
      }
      onUpdateClass(payload, editingClass.id);
      triggerAlert('Lưu thành công', `Đã cập nhật lớp học phần ${cleanClassId} thành công!`, () => {
        setShowClassForm(false);
        setEditingClass(null);
      });
    } else {
      if (classes.some(x => x.id.toUpperCase() === cleanClassId)) {
        triggerAlert('Lỗi trùng mã', `Thất bại: Đã tồn tại lớp học phần có mã lớp ${cleanClassId}!`);
        return;
      }
      onAddClass(payload);
      triggerAlert('Lưu thành công', `Đã tạo mới lớp học phần ${cleanClassId} và phân công giảng viên thành công!`, () => {
        setShowClassForm(false);
        setEditingClass(null);
      });
    }
  };

  // SV COURSE REGISTRATION BATCH MAPPING (Phân lớp học)
  const openEnrollClassPanel = (cls: ClassSection) => {
    setEnrollingClass(cls);
    setSelectedAdminClassesToEnroll([]);
    setEnrollStudentSearch('');
  };

  const checkStudentScheduleConflict = (
    student: Student,
    targetClass: ClassSection
  ): string | null => {
    if (!targetClass.lessonSessions || targetClass.lessonSessions.length === 0) return null;
    const enrolledIds = student.enrolledClassIds || [];
    for (const targetSess of targetClass.lessonSessions) {
      for (const alreadyEnrolledId of enrolledIds) {
        if (alreadyEnrolledId === targetClass.id) continue;
        const enrolledClass = classes.find((c) => c.id === alreadyEnrolledId);
        if (enrolledClass && enrolledClass.lessonSessions) {
          for (const existsSess of enrolledClass.lessonSessions) {
            if (
              targetSess.date === existsSess.date &&
              areTimeSlotsOverlapping(targetSess.timeSlot, existsSess.timeSlot)
            ) {
              return `Sinh viên ${student.name} (${student.id}) đã học lớp "${enrolledClass.name}" vào ngày ${existsSess.date} (${existsSess.timeSlot}), trùng với lớp "${targetClass.name}" (${targetSess.timeSlot}).`;
            }
          }
        }
      }
    }
    return null;
  };

  const toggleStudentClassEnrollment = (studentId: string, classId: string) => {
    const student = students.find(s => s.id === studentId);
    if (!student) return;

    let updatedList = [...(student.enrolledClassIds || [])];
    if (updatedList.includes(classId)) {
      updatedList = updatedList.filter(id => id !== classId);
    } else {
      const targetClass = classes.find(c => c.id === classId);
      if (targetClass) {
        const conflictMsg = checkStudentScheduleConflict(student, targetClass);
        if (conflictMsg) {
          triggerAlert('Trùng lịch học sinh viên', conflictMsg);
          return;
        }
      }
      updatedList.push(classId);
    }

    onUpdateStudent({
      ...student,
      enrolledClassIds: updatedList
    });
  };

  const enrollStudentsBatch = (candidateStudentIds: string[], emptySelectionMsg: string) => {
    if (!enrollingClass) return;
    const targetClass = classes.find((c) => c.id === enrollingClass.id) || enrollingClass;
    const uniqueCandidateIds = Array.from(new Set(candidateStudentIds));
    if (uniqueCandidateIds.length === 0) {
      triggerAlert('Chưa có sinh viên', emptySelectionMsg);
      return;
    }

    const maxCap = Math.max(1, Number(targetClass.maxCapacity) || 50);
    let currentEnrolledCount = students.filter((s) =>
      (s.enrolledClassIds || []).includes(targetClass.id)
    ).length;

    let addedCount = 0;
    let skippedDuplicate = 0;
    let skippedConflict = 0;
    let skippedCapacity = 0;

    uniqueCandidateIds.forEach((studentId) => {
      const st = students.find((s) => s.id === studentId);
      if (!st) return;
      const currentIds = st.enrolledClassIds || [];
      if (currentIds.includes(targetClass.id)) {
        skippedDuplicate += 1;
        return;
      }
      if (checkStudentScheduleConflict(st, targetClass)) {
        skippedConflict += 1;
        return;
      }
      if (currentEnrolledCount >= maxCap) {
        skippedCapacity += 1;
        return;
      }
      onUpdateStudent({
        ...st,
        enrolledClassIds: [...currentIds, targetClass.id],
      });
      addedCount += 1;
      currentEnrolledCount += 1;
    });

    const reasonParts: string[] = [];
    if (skippedDuplicate > 0) {
      reasonParts.push(`bỏ qua ${skippedDuplicate} sinh viên đã có trong lớp`);
    }
    if (skippedConflict > 0) {
      reasonParts.push(`bỏ qua ${skippedConflict} sinh viên bị trùng lịch học`);
    }
    if (skippedCapacity > 0) {
      reasonParts.push(`bỏ qua ${skippedCapacity} sinh viên do đã đạt sức chứa tối đa (${maxCap} SV)`);
    }

    if (addedCount > 0) {
      const detail = reasonParts.length > 0 ? `, ${reasonParts.join(', ')}` : '';
      triggerAlert('Lưu thành công', `Đã thêm ${addedCount} sinh viên mới vào lớp ${targetClass.id}${detail}.`);
    } else {
      const detail = reasonParts.length > 0 ? `: ${reasonParts.join(', ')}` : '';
      triggerAlert('Không thể phân lớp', `Không có sinh viên nào được thêm vào lớp ${targetClass.id}${detail}.`);
    }
  };

  const getOrderedAssignedTeachers = (cls: ClassSection): Teacher[] => {
    const orderedIds = Array.from(
      new Set([
        ...(cls.teacherId ? [cls.teacherId] : []),
        ...(cls.teacherIds || []),
      ].filter(Boolean))
    );
    return orderedIds
      .map((id) => teachers.find((t) => t.id === id))
      .filter((t): t is Teacher => Boolean(t));
  };

  const filteredCoursesList = courses.filter((co) => {
    const matchSearch =
      !courseSearchQuery.trim() ||
      co.id.toLowerCase().includes(courseSearchQuery.toLowerCase()) ||
      co.name.toLowerCase().includes(courseSearchQuery.toLowerCase());
    const scope = co.scopeType || 'DEPARTMENT';
    const resolvedScopeDept = co.scopeDepartment || co.department;
    const matchDept =
      !courseDeptFilter ||
      co.department === courseDeptFilter ||
      scope === 'SCHOOL_WIDE' ||
      (scope === 'SELECTED_DEPARTMENTS' &&
        (co.scopeDepartments || []).includes(courseDeptFilter)) ||
      (scope === 'DEPARTMENT' && resolvedScopeDept === courseDeptFilter);
    const matchCohort = !courseCohortFilter || co.cohort === courseCohortFilter;
    return matchSearch && matchDept && matchCohort;
  });

  const filteredRoomsList = rooms.filter((room) => {
    if (selectedZoneFilter !== 'ALL' && room.zone !== selectedZoneFilter) return false;
    if (selectedStatusFilter !== 'ALL' && room.status !== selectedStatusFilter) return false;
    return true;
  // Sắp xếp theo Toà rồi đến Phòng học
  }).sort((a, b) => naturalCompare(a.building, b.building) || naturalCompare(a.name, b.name) || naturalCompare(a.id, b.id));

  const handleExportCoursesExcel = async () => {
    const todayStr = new Date().toISOString().split('T')[0];
    await exportTableToExcel({
      fileName: `Danh_muc_hoc_phan_${todayStr}`,
      sheetName: 'Hoc_phan',
      title: 'DANH MỤC HỌC PHẦN - ĐẠI HỌC HẢI PHÒNG (eHPUni)',
      subtitle: `Tổng số: ${filteredCoursesList.length} học phần`,
      columns: [
        { header: 'STT', key: 'stt', align: 'center', minWidth: 8, maxWidth: 10 },
        { header: 'Mã học phần', key: 'id', align: 'center', minWidth: 14, maxWidth: 18 },
        { header: 'Tên học phần', key: 'name', align: 'left', minWidth: 24, maxWidth: 40 },
        { header: 'Thuộc khoa', key: 'department', align: 'left', minWidth: 20, maxWidth: 32 },
        { header: 'Phạm vi áp dụng', key: 'scope', align: 'left', minWidth: 22, maxWidth: 38 },
        { header: 'Khóa', key: 'cohort', align: 'center', minWidth: 10, maxWidth: 14 },
        { header: 'Số tín chỉ', key: 'credits', align: 'center', minWidth: 12, maxWidth: 14 },
        { header: 'Trạng thái', key: 'status', align: 'center', minWidth: 14, maxWidth: 18 },
      ],
      rows: filteredCoursesList.map((co, idx) => {
        const scope = co.scopeType || 'DEPARTMENT';
        const scopeText =
          scope === 'SCHOOL_WIDE'
            ? 'Toàn trường'
            : scope === 'SELECTED_DEPARTMENTS'
            ? `Chọn khoa: ${(co.scopeDepartments || []).join(', ') || '—'}`
            : `Theo khoa: ${co.scopeDepartment || co.department || '—'}`;
        return {
          stt: idx + 1,
          id: co.id,
          name: co.name,
          department: co.department || '—',
          scope: scopeText,
          cohort: co.cohort || '—',
          credits: `${co.credits} TC`,
          status: co.isLocked ? 'Đang khóa' : 'Hoạt động',
        };
      }),
    });
    triggerAlert('Xuất Excel thành công', `Đã xuất ${filteredCoursesList.length} học phần.`);
  };

  const handleExportCourseClassesExcel = async () => {
    const todayStr = new Date().toISOString().split('T')[0];
    await exportTableToExcel({
      fileName: `Danh_sach_lop_hoc_phan_${todayStr}`,
      sheetName: 'Lop_hoc_phan',
      title: 'DANH SÁCH LỚP HỌC PHẦN - ĐẠI HỌC HẢI PHÒNG (eHPUni)',
      subtitle: `Tổng số: ${filteredClasses.length} lớp học phần`,
      columns: [
        { header: 'STT', key: 'stt', align: 'center', minWidth: 8, maxWidth: 10 },
        { header: 'Mã lớp HP', key: 'id', align: 'center', minWidth: 16, maxWidth: 22 },
        { header: 'Tên lớp học phần', key: 'name', align: 'left', minWidth: 24, maxWidth: 38 },
        { header: 'Mã HP', key: 'courseId', align: 'center', minWidth: 12, maxWidth: 16 },
        { header: 'Tên môn học', key: 'courseName', align: 'left', minWidth: 22, maxWidth: 34 },
        { header: 'Khoa', key: 'department', align: 'left', minWidth: 18, maxWidth: 28 },
        { header: 'Khóa', key: 'cohort', align: 'center', minWidth: 10, maxWidth: 14 },
        { header: 'Học kỳ', key: 'term', align: 'center', minWidth: 14, maxWidth: 18 },
        { header: 'Năm học', key: 'academicYear', align: 'center', minWidth: 15, maxWidth: 20 },
        { header: 'Giảng viên giảng dạy', key: 'teachers', align: 'left', minWidth: 24, maxWidth: 38 },
        { header: 'Phòng học', key: 'room', align: 'center', minWidth: 14, maxWidth: 20 },
        { header: 'Lịch học', key: 'schedule', align: 'left', minWidth: 22, maxWidth: 34 },
        { header: 'Hình thức', key: 'format', align: 'center', minWidth: 12, maxWidth: 16 },
        { header: 'Sĩ số', key: 'enrolled', align: 'center', minWidth: 10, maxWidth: 12 },
        { header: 'Tối đa', key: 'maxCapacity', align: 'center', minWidth: 10, maxWidth: 12 },
        { header: 'Trạng thái', key: 'status', align: 'center', minWidth: 12, maxWidth: 16 },
      ],
      rows: filteredClasses.map((cls, idx) => {
        const courseObj = courses.find((co) => co.id === cls.courseId);
        const assignedTeachers = getOrderedAssignedTeachers(cls);
        const teacherNames =
          assignedTeachers.length > 0
            ? assignedTeachers.map((t) => formatTeacherNameWithTitle(t.name, t.degree)).join('\n')
            : 'Chưa phân công';
        const matchRoom = rooms.find((r) => r.id === cls.room || r.name === cls.room);
        const displayRoomName = matchRoom ? matchRoom.name : cls.room || 'Chưa chọn phòng';
        const classEnrollCount = students.filter((st) => (st.enrolledClassIds || []).includes(cls.id)).length;
        const semParts = getClassSemesterParts(cls);
        return {
          stt: idx + 1,
          id: cls.id,
          name: cls.name,
          courseId: cls.courseId,
          courseName: courseObj?.name || '—',
          department: cls.department || courseObj?.department || '—',
          cohort: cls.cohort || courseObj?.cohort || '—',
          term: semParts.term || '—',
          academicYear: semParts.academicYear || '—',
          teachers: teacherNames,
          room: displayRoomName,
          schedule: cls.scheduleString || '—',
          format: cls.learningFormat === 'ONLINE' ? 'Trực tuyến' : 'Trực tiếp',
          enrolled: classEnrollCount,
          maxCapacity: cls.maxCapacity || 50,
          status: getClassLifecycleStatus(cls).label,
        };
      }),
    });
    triggerAlert(
      'Xuất file Excel thành công',
      `Đã tải xuống danh sách gồm ${filteredClasses.length} lớp học phần.`
    );
  };

  const handleExportClassStudentsExcel = async (cls: ClassSection, studentList: Student[]) => {
    const todayStr = new Date().toISOString().split('T')[0];
    const semParts = getClassSemesterParts(cls);
    await exportTableToExcel({
      fileName: `Danh_sach_SV_${cls.id}_${todayStr}`,
      sheetName: 'Sinh_vien_LHP',
      title: `DANH SÁCH SINH VIÊN LỚP HỌC PHẦN: ${cls.name} (${cls.id})`,
      subtitle: `${semParts.term || '—'}${semParts.academicYear ? ` · Năm học ${semParts.academicYear}` : ''} · Tổng số: ${studentList.length} sinh viên`,
      columns: [
        { header: 'STT', key: 'stt', align: 'center', minWidth: 8, maxWidth: 10 },
        { header: 'Mã SV', key: 'id', align: 'center', minWidth: 14, maxWidth: 18 },
        { header: 'Họ và tên', key: 'name', align: 'left', minWidth: 22, maxWidth: 32 },
        { header: 'Lớp hành chính', key: 'classId', align: 'center', minWidth: 16, maxWidth: 20 },
        { header: 'Khoa', key: 'department', align: 'left', minWidth: 20, maxWidth: 32 },
        { header: 'Chuyên ngành', key: 'major', align: 'left', minWidth: 20, maxWidth: 32 },
        { header: 'Trạng thái học tập', key: 'academicStatus', align: 'center', minWidth: 18, maxWidth: 24 },
        { header: 'Face ID', key: 'faceId', align: 'center', minWidth: 14, maxWidth: 18 },
      ],
      rows: studentList.map((st, idx) => {
        const lockInfo = computeStudentLockState(st);
        return {
          stt: idx + 1,
          id: st.id,
          name: st.name,
          classId: st.classId,
          department: st.department || '—',
          major: st.major || '—',
          academicStatus: lockInfo.academicStatus,
          faceId: st.facialTemplateRegistered ? 'Đã đăng ký' : 'Chưa',
        };
      }),
    });
    triggerAlert(
      'Xuất file Excel thành công',
      `Đã tải xuống danh sách gồm ${studentList.length} sinh viên của lớp ${cls.id}.`
    );
  };

  const handleExportSchedulesExcel = async (scheduleList: ClassSection[]) => {
    const todayStr = new Date().toISOString().split('T')[0];
    await exportTableToExcel({
      fileName: `Lich_giang_day_${todayStr}`,
      sheetName: 'Lich_day',
      title: 'LỊCH GIẢNG DẠY ĐÃ PHÂN BỔ - ĐẠI HỌC HẢI PHÒNG (eHPUni)',
      subtitle: `Tổng số: ${scheduleList.length} lớp học phần`,
      columns: [
        { header: 'STT', key: 'stt', align: 'center', minWidth: 8, maxWidth: 10 },
        { header: 'Mã HP', key: 'courseId', align: 'center', minWidth: 12, maxWidth: 16 },
        { header: 'Môn học', key: 'courseName', align: 'left', minWidth: 22, maxWidth: 34 },
        { header: 'Khoa', key: 'department', align: 'left', minWidth: 18, maxWidth: 28 },
        { header: 'Mã lớp HP', key: 'classId', align: 'center', minWidth: 15, maxWidth: 20 },
        { header: 'Tên lớp học phần', key: 'className', align: 'left', minWidth: 22, maxWidth: 34 },
        { header: 'Giảng viên phụ trách', key: 'teachers', align: 'left', minWidth: 24, maxWidth: 38 },
        { header: 'Học kỳ', key: 'term', align: 'center', minWidth: 14, maxWidth: 18 },
        { header: 'Năm học', key: 'academicYear', align: 'center', minWidth: 15, maxWidth: 20 },
        { header: 'Phòng học', key: 'room', align: 'center', minWidth: 14, maxWidth: 20 },
        { header: 'Lịch học', key: 'schedule', align: 'left', minWidth: 22, maxWidth: 34 },
        { header: 'Từ ngày', key: 'startDate', align: 'center', minWidth: 13, maxWidth: 16 },
        { header: 'Đến ngày', key: 'endDate', align: 'center', minWidth: 13, maxWidth: 16 },
        { header: 'Tổng số tiết', key: 'totalPeriods', align: 'center', minWidth: 14, maxWidth: 16 },
      ],
      rows: scheduleList.map((cls, idx) => {
        const courseObj = courses.find((co) => co.id === cls.courseId);
        const assignedTeachers = getOrderedAssignedTeachers(cls);
        const primaryTeacher = teachers.find((t) => t.id === cls.teacherId) || assignedTeachers[0];
        const orderedTeachers = primaryTeacher
          ? [primaryTeacher, ...assignedTeachers.filter((t) => t.id !== primaryTeacher.id)]
          : assignedTeachers;
        const teacherLines =
          orderedTeachers.length > 0
            ? orderedTeachers
                .map((t, i) => `${formatTeacherNameWithTitle(t.name, t.degree)} (${i === 0 ? 'Chính' : 'Đồng giảng'})`)
                .join('\n')
            : 'Chưa phân công';
        const matchRoom = rooms.find((r) => r.id === cls.room || r.name === cls.room);
        const displayRoomName = matchRoom ? matchRoom.name : cls.room;
        const displayDept = cls.department || courseObj?.department || primaryTeacher?.department || '—';
        const semParts = getClassSemesterParts(cls);
        return {
          stt: idx + 1,
          courseId: cls.courseId || '—',
          courseName: courseObj ? courseObj.name : 'Chưa phân định',
          department: displayDept,
          classId: cls.id,
          className: cls.name,
          teachers: teacherLines,
          term: semParts.term || '—',
          academicYear: semParts.academicYear || '—',
          room: displayRoomName || '—',
          schedule: cls.scheduleString || '—',
          startDate: formatToDateVN(cls.startDate) || '—',
          endDate: formatToDateVN(cls.endDate) || '—',
          totalPeriods: `${cls.totalSessions * cls.credits} tiết`,
        };
      }),
    });
    triggerAlert('Xuất Excel thành công', `Đã xuất ${scheduleList.length} lịch giảng dạy.`);
  };

  const handleExportRoomsExcel = async () => {
    const todayStr = new Date().toISOString().split('T')[0];
    await exportTableToExcel({
      fileName: `Danh_sach_phong_hoc_${todayStr}`,
      sheetName: 'Phong_hoc',
      title: 'DANH SÁCH PHÒNG HỌC & CƠ SỞ VẬT CHẤT - ĐẠI HỌC HẢI PHÒNG (eHPUni)',
      subtitle: `Tổng số: ${filteredRoomsList.length} phòng học`,
      columns: [
        { header: 'STT', key: 'stt', align: 'center', minWidth: 8, maxWidth: 10 },
        { header: 'Mã phòng', key: 'id', align: 'center', minWidth: 16, maxWidth: 22 },
        { header: 'Tên phòng học', key: 'name', align: 'left', minWidth: 26, maxWidth: 40 },
        { header: 'Khu vực', key: 'zone', align: 'center', minWidth: 12, maxWidth: 16 },
        { header: 'Tòa nhà', key: 'building', align: 'center', minWidth: 12, maxWidth: 16 },
        { header: 'Loại phòng', key: 'type', align: 'center', minWidth: 20, maxWidth: 24 },
        { header: 'Số buổi đã xếp', key: 'scheduled', align: 'center', minWidth: 16, maxWidth: 18 },
        { header: 'Trạng thái', key: 'status', align: 'center', minWidth: 14, maxWidth: 18 },
      ],
      rows: filteredRoomsList.map((room, idx) => {
        const scheduledCount = classes.flatMap((c) => c.lessonSessions || []).filter((s) => s.room === room.id).length;
        return {
          stt: idx + 1,
          id: room.id,
          name: room.name,
          zone: room.zone,
          building: room.building,
          type: room.type === 'PRACTICE' ? 'Thực hành máy tính' : 'Lý thuyết',
          scheduled: scheduledCount,
          status: room.status === 'ACTIVE' ? 'Sẵn sàng' : 'Bảo trì',
        };
      }),
    });
    triggerAlert('Xuất Excel thành công', `Đã xuất ${filteredRoomsList.length} phòng học.`);
  };

  // Department & Cohort options for filters and forms
  const allDepartmentNames = Array.from(
    new Set([
      ...departments.map(d => d.name),
      ...adminClasses.map(ac => ac.department).filter(Boolean),
      ...courses.map(c => c.department).filter(Boolean) as string[],
      ...students.map(s => s.department).filter(Boolean),
    ])
  ).sort((a, b) => a.localeCompare(b, 'vi'));

  // Khoa lấy đúng theo mục Quản lý Khoa (bỏ khoa đã khoá), xếp theo mã khoa
  const managedDepartmentNames = [...departments]
    .filter(d => !d.isLocked && d.name)
    .sort((a, b) => naturalCompare(a.code, b.code) || naturalCompare(a.name, b.name))
    .map(d => d.name);

  const allCohorts = Array.from(
    new Set([
      ...adminClasses.map(ac => ac.cohort).filter(Boolean),
      ...courses.map(c => c.cohort).filter(Boolean) as string[],
      ...students.map(s => extractCohort(s.classId, s.cohort)).filter(Boolean),
      ...classes.map(c => c.cohort).filter(Boolean) as string[],
    ])
  ).sort();

  const allAdminClassesForFilter = Array.from(
    new Set([
      ...adminClasses.map(ac => ac.id).filter(Boolean),
      ...students.map(s => s.classId).filter(Boolean),
      ...classes.map(c => c.targetClassId).filter(Boolean) as string[],
    ])
  ).sort((a, b) => a.localeCompare(b, 'vi'));

  const getClassLifecycleStatus = (cls: ClassSection) => {
    const todayStr = new Date().toISOString().split('T')[0];
    if (cls.status === 'CLOSED') {
      return {
        code: 'CLOSED' as const,
        label: 'Đã khóa',
        textClass: 'text-red-600',
      };
    }
    if (cls.endDate && todayStr > cls.endDate) {
      return {
        code: 'ENDED' as const,
        label: 'Đã kết thúc học phần',
        textClass: 'text-slate-600',
      };
    }
    if (cls.startDate && todayStr < cls.startDate) {
      return {
        code: 'NOT_STARTED' as const,
        label: 'Chưa mở',
        textClass: 'text-amber-700',
      };
    }
    return {
      code: 'OPEN' as const,
      label: 'Đang mở',
      textClass: 'text-emerald-700',
    };
  };

  const filteredClasses = classes.filter(c => {
    const courseObj = courses.find(co => co.id === c.courseId);
    const effectiveDept = c.department || courseObj?.department || '';
    const effectiveCohort = c.cohort || courseObj?.cohort || '';

    const matchSearch =
      !classSearchQuery.trim() ||
      c.name.toLowerCase().includes(classSearchQuery.toLowerCase()) ||
      c.id.toLowerCase().includes(classSearchQuery.toLowerCase());
    const matchDept = !classDeptFilter || effectiveDept === classDeptFilter;
    const matchCohort = !classCohortFilter || effectiveCohort === classCohortFilter;
    const matchCourse = !classCourseFilter || c.courseId === classCourseFilter;

    let matchAdminClass = true;
    if (classAdminFilter) {
      const enrolledMatch = students.some(
        st => st.classId === classAdminFilter && (st.enrolledClassIds || []).includes(c.id)
      );
      matchAdminClass = c.targetClassId === classAdminFilter || enrolledMatch || c.id === classAdminFilter;
    }

    const matchStatus =
      classStatusFilter === 'ALL' || getClassLifecycleStatus(c).code === classStatusFilter;

    return matchSearch && matchDept && matchCohort && matchCourse && matchAdminClass && matchStatus;
  });

  // Build left-sidebar navigation items respecting sub-admin permissions
  const profileSubItems: SidebarNavItem[] = [
    ...(hasPermission('profiles_students')
      ? [{ id: 'accounts_students', label: 'Sinh viên', icon: <UserCheck className="h-3.5 w-3.5" /> }]
      : []),
    ...(hasPermission('profiles_teachers')
      ? [{ id: 'accounts_teachers', label: 'Giảng viên', icon: <Users className="h-3.5 w-3.5" /> }]
      : []),
    ...(hasPermission('permissions')
      ? [{ id: 'accounts_permissions', label: 'Phân quyền', icon: <ShieldCheck className="h-3.5 w-3.5" /> }]
      : []),
  ];

  const orgChildren: SidebarNavItem[] = [
    ...(hasPermission('org_departments')
      ? [{ id: 'org_departments', label: 'Quản lý Khoa', icon: <Building2 className="h-3.5 w-3.5" /> }]
      : []),
    ...(hasPermission('org_classes')
      ? [{ id: 'org_classes', label: 'Quản lý Lớp', icon: <Users className="h-3.5 w-3.5" /> }]
      : []),
    ...(profileSubItems.length > 0
      ? [
          {
            id: 'accounts_group',
            label: 'Quản lý Hồ sơ',
            icon: <UserPlus className="h-3.5 w-3.5" />,
            defaultSelectId: profileSubItems[0].id,
            children: profileSubItems,
          },
        ]
      : []),
  ];

  const sidebarNavItems: SidebarNavItem[] = [
    ...(hasPermission('face_id')
      ? [{ id: 'students', label: 'Sổ tay Face ID', icon: <ScanFace className="h-4 w-4" /> }]
      : []),
    ...(orgChildren.length > 0
      ? [
          {
            id: 'org_group',
            label: 'Tổ chức & Tài khoản',
            icon: <Building2 className="h-4 w-4" />,
            defaultSelectId:
              orgChildren[0].id === 'accounts_group'
                ? profileSubItems[0]?.id
                : orgChildren[0].id,
            children: orgChildren,
          },
        ]
      : []),
    ...(hasPermission('courses')
      ? [{ id: 'courses', label: 'Học phần', icon: <Award className="h-4 w-4" /> }]
      : []),
    ...(hasPermission('classes')
      ? [{ id: 'classes', label: 'Lớp học phần', icon: <BookOpen className="h-4 w-4" /> }]
      : []),
    ...(hasPermission('schedules')
      ? [{ id: 'schedules', label: 'Lịch dạy', icon: <Calendar className="h-4 w-4" /> }]
      : []),
    ...(hasPermission('rooms')
      ? [{ id: 'rooms', label: 'Quản lý Phòng học', icon: <Database className="h-4 w-4" /> }]
      : []),
    ...(hasPermission('reports')
      ? [
          {
            id: 'reports_group',
            label: 'Báo cáo Hệ thống',
            icon: <BarChart3 className="h-4 w-4" />,
            defaultSelectId: 'reports_attendance',
            children: [
              { id: 'reports_attendance', label: 'Thống kê chuyên cần', icon: <BarChart3 className="h-3.5 w-3.5" /> },
              { id: 'reports_departments', label: 'Thống kê khoa và lớp', icon: <Building2 className="h-3.5 w-3.5" /> },
              { id: 'reports_faceid', label: 'Hoạt động Face ID', icon: <ScanFace className="h-3.5 w-3.5" /> },
            ],
          },
        ]
      : []),
  ];

  const reportTabMap: Record<string, ReportSubTab> = {
    reports_attendance: 'attendance',
    reports_departments: 'departments',
    reports_faceid: 'faceid',
  };
  const activeReportSubTab = reportTabMap[activeTab];

  return (
    <PortalSidebarLayout
      portalTitle="Cổng quản lý Đào tạo"
      portalSubtitle="Quản trị Dữ liệu Sinh trắc học & Đào tạo Học phần"
      roleLabel={currentSubAdmin ? currentSubAdmin.roleTitle : 'Cán bộ đào tạo'}
      accentTheme="slate"
      userName={currentSubAdmin ? currentSubAdmin.fullName : 'Cán bộ đào tạo'}
      userMeta={currentSubAdmin ? `TK: ${currentSubAdmin.username}` : 'ID: ADM-955'}
      userFallbackIcon={<Cpu className="h-4 w-4" />}
      navItems={sidebarNavItems}
      activeTab={activeTab}
      onSelectTab={(tabId) => setActiveTab(tabId as OfficerTabId)}
      onLogout={onLogout}
    >
      <div className="space-y-6">
        
        {/* TAB 1: SỔ TAY FACE ID (Gộp chung Thu mẫu Face ID bằng tải file ảnh) */}
        {activeTab === 'students' && (
          <FaceIdNotebookSection
            students={students}
            departments={departments}
            onUpdateStudent={onUpdateStudent}
            onDeleteFacePattern={onDeleteFacePattern}
            onLogFaceRecognition={onLogFaceRecognition}
            triggerConfirm={triggerConfirm}
            triggerAlert={triggerAlert}
          />
        )}

        {/* TAB 2: COURSE BLUEPRINTS (Danh mục Học phần - thêm lọc theo Khoa, Khóa) */}
        {activeTab === 'courses' && (
          <div className="space-y-6 font-sans">
            <div className="bg-white p-5 border border-slate-200 rounded-2xl flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
              <div>
                <h3 className="text-lg font-extrabold text-slate-900">Quản Lý Đề Cương &amp; Danh Mục Học Phần</h3>
                <p className="text-xs text-slate-500 mt-1">Định nghĩa danh sách môn học theo Khoa, Khóa và số tín chỉ làm khuôn mẫu phân lớp.</p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportCoursesExcel}
                  className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer transition-all"
                >
                  <Download className="h-4 w-4" />
                  Xuất file Excel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCoId(`HP-${Math.floor(100 + Math.random() * 899)}`);
                    setCoName('');
                    setCoCredits(3);
                    const defaultDept = allDepartmentNames[0] || '';
                    setCoDept(defaultDept);
                    setCoScopeType('DEPARTMENT');
                    setCoScopeDept(defaultDept);
                    setCoScopeDepts([]);
                    setCoCohort(allCohorts[0] || '');
                    setEditingCourseId(null);
                    setShowCourseForm(!showCourseForm);
                  }}
                  className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl flex items-center gap-1 cursor-pointer transition-all"
                >
                  <Plus className="h-4 w-4" />
                  Thêm học phần mới
                </button>
              </div>
            </div>

            {showCourseForm && (
              <div className="bg-white border border-slate-300 rounded-2xl p-5 max-w-xl mx-auto space-y-4">
                <div className="flex justify-between items-center border-b border-slate-100 pb-2">
                  <span className="font-bold text-blue-700 text-xs uppercase tracking-wider">
                    {editingCourseId ? 'Cập nhật đề cương học phần' : 'Khai báo thông số học phần mới'}
                  </span>
                  <button onClick={() => { setShowCourseForm(false); setEditingCourseId(null); }} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <form noValidate onSubmit={(e) => {
                  e.preventDefault();
                  if (!coId.trim() || !coName.trim()) {
                    triggerAlert('Thiếu thông tin', 'Vui lòng điền đủ mã học phần và tên môn học!');
                    return;
                  }
                  if (!coDept.trim()) {
                    triggerAlert('Thiếu thông tin', 'Vui lòng chọn Khoa chuyên giảng dạy (Thuộc khoa) cho học phần!');
                    return;
                  }
                  if (coScopeType === 'DEPARTMENT' && !coScopeDept.trim()) {
                    triggerAlert('Thiếu thông tin', 'Vui lòng chọn Khoa áp dụng trong phần Phạm vi áp dụng!');
                    return;
                  }
                  if (coScopeType === 'SELECTED_DEPARTMENTS' && coScopeDepts.length === 0) {
                    triggerAlert('Thiếu thông tin', 'Vui lòng chọn ít nhất một khoa áp dụng!');
                    return;
                  }

                  const resolvedDept = coDept.trim();
                  const resolvedScopeDept =
                    coScopeType === 'DEPARTMENT' ? coScopeDept.trim() : undefined;
                  const resolvedScopeDepts =
                    coScopeType === 'SELECTED_DEPARTMENTS' ? [...coScopeDepts] : undefined;

                  if (editingCourseId) {
                    const nextCourseId = coId.toUpperCase().trim();
                    if (
                      courses.some(
                        (c) => c.id.toUpperCase() === nextCourseId && c.id !== editingCourseId
                      )
                    ) {
                      triggerAlert('Lỗi trùng mã', 'Mã học phần này đã tồn tại trong danh mục!');
                      return;
                    }
                    onUpdateCourse(
                      {
                        id: nextCourseId,
                        name: coName.trim(),
                        credits: Number(coCredits),
                        department: resolvedDept,
                        scopeType: coScopeType,
                        scopeDepartment: resolvedScopeDept,
                        scopeDepartments: resolvedScopeDepts,
                        cohort: coCohort.trim().toUpperCase() || undefined,
                        isLocked: courses.find(c => c.id === editingCourseId)?.isLocked
                      },
                      editingCourseId
                    );
                    triggerAlert('Lưu thành công', 'Đã cập nhật học phần thành công!', () => {
                      setShowCourseForm(false);
                      setEditingCourseId(null);
                    });
                  } else {
                    if (courses.some(c => c.id.toUpperCase() === coId.toUpperCase().trim())) {
                      triggerAlert('Lỗi trùng mã', 'Mã học phần này đã tồn tại trong danh mục!');
                      return;
                    }
                    onAddCourse({
                      id: coId.toUpperCase().trim(),
                      name: coName.trim(),
                      credits: Number(coCredits),
                      department: resolvedDept,
                      scopeType: coScopeType,
                      scopeDepartment: resolvedScopeDept,
                      scopeDepartments: resolvedScopeDepts,
                      cohort: coCohort.trim().toUpperCase() || undefined,
                    });
                    triggerAlert('Lưu thành công', 'Đã thêm học phần mới thành công!', () => {
                      setShowCourseForm(false);
                      setEditingCourseId(null);
                    });
                  }
                }} className="space-y-4 text-xs text-slate-700">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="font-semibold text-slate-500">Mã Học Phần</label>
                      <input
                        type="text"
                        required
                        placeholder="Ví dụ: HP-101, HP-201..."
                        value={coId}
                        onChange={(e) => setCoId(e.target.value)}
                        className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-mono uppercase"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="font-semibold text-slate-500">Tên môn học / học phần</label>
                      <input
                        type="text"
                        required
                        placeholder="Ví dụ: Thiết kế Web nâng cao..."
                        value={coName}
                        onChange={(e) => setCoName(e.target.value)}
                        className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="font-semibold text-slate-500">Số tín chỉ</label>
                      <input
                        type="number"
                        min="1"
                        max="10"
                        required
                        value={coCredits}
                        onChange={(e) => setCoCredits(Number(e.target.value))}
                        className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-mono font-bold"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="font-semibold text-slate-500">Khóa đào tạo</label>
                      <input
                        type="text"
                        placeholder="VD: K21"
                        value={coCohort}
                        onChange={(e) => setCoCohort(e.target.value.toUpperCase())}
                        className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-mono uppercase"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="font-semibold text-slate-500 block">
                      Thuộc khoa <span className="text-slate-400 font-normal">(Khoa chuyên giảng dạy)</span>
                    </label>
                    <select
                      required
                      value={coDept}
                      onChange={(e) => setCoDept(e.target.value)}
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-medium"
                    >
                      <option value="">-- Chọn Khoa chuyên giảng dạy --</option>
                      {coDept && !allDepartmentNames.includes(coDept) && (
                        <option value={coDept}>{coDept}</option>
                      )}
                      {allDepartmentNames.map(d => (
                        <option key={d} value={d}>{d}</option>
                      ))}
                    </select>
                    {allDepartmentNames.length === 0 && (
                      <p className="text-[11px] text-amber-700 font-medium">
                        Chưa có Khoa nào. Vui lòng tạo Khoa trong mục Tổ chức &amp; Tài khoản → Quản lý Khoa trước.
                      </p>
                    )}
                  </div>

                  <div className="space-y-2 border border-slate-200 rounded-xl p-3.5 bg-slate-50/50">
                    <label className="font-semibold text-slate-600 block">Phạm vi áp dụng</label>
                    <div className="grid grid-cols-3 gap-2">
                      {[
                        { value: 'DEPARTMENT' as CourseScopeType, label: 'Theo khoa' },
                        { value: 'SCHOOL_WIDE' as CourseScopeType, label: 'Toàn trường' },
                        { value: 'SELECTED_DEPARTMENTS' as CourseScopeType, label: 'Chọn khoa cụ thể' },
                      ].map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setCoScopeType(opt.value)}
                          className={`px-3 py-2 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                            coScopeType === opt.value
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    {coScopeType === 'DEPARTMENT' && (
                      <div className="space-y-1 pt-2">
                        <label className="font-semibold text-slate-500 block">Khoa áp dụng</label>
                        <select
                          required
                          value={coScopeDept}
                          onChange={(e) => setCoScopeDept(e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-medium"
                        >
                          <option value="">-- Chọn Khoa áp dụng --</option>
                          {coScopeDept && !allDepartmentNames.includes(coScopeDept) && (
                            <option value={coScopeDept}>{coScopeDept}</option>
                          )}
                          {allDepartmentNames.map(d => (
                            <option key={d} value={d}>{d}</option>
                          ))}
                        </select>
                      </div>
                    )}

                    {coScopeType === 'SCHOOL_WIDE' && (
                      <div className="pt-2 text-xs text-slate-600">
                        Học phần áp dụng chung cho tất cả các khoa trong toàn trường.
                      </div>
                    )}

                    {coScopeType === 'SELECTED_DEPARTMENTS' && (
                      <div className="space-y-2 pt-2">
                        <div className="flex items-center justify-between">
                          <label className="font-semibold text-slate-500">
                            Chọn các khoa áp dụng ({coScopeDepts.length} khoa đã chọn)
                          </label>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto">
                          {allDepartmentNames.map((d) => {
                            const checked = coScopeDepts.includes(d);
                            return (
                              <label
                                key={d}
                                className={`flex items-center gap-2 px-3 py-2 rounded-xl border cursor-pointer text-xs ${
                                  checked
                                    ? 'border-blue-300 bg-blue-50 text-blue-900 font-semibold'
                                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(e) => {
                                    if (e.target.checked) {
                                      setCoScopeDepts((prev) => [...prev, d]);
                                    } else {
                                      setCoScopeDepts((prev) => prev.filter((item) => item !== d));
                                    }
                                  }}
                                  className="h-4 w-4 rounded text-blue-600 cursor-pointer"
                                />
                                <span className="truncate">{d}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => { setShowCourseForm(false); setEditingCourseId(null); }}
                      className="px-4 py-2 border border-slate-200 text-slate-600 rounded-xl cursor-pointer"
                    >
                      Huỷ
                    </button>
                    <button
                      type="submit"
                      className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl cursor-pointer transition"
                    >
                      {editingCourseId ? 'Lưu Thay Đổi' : 'Tạo học phần'}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* Course Blueprints List Filter (Tìm kiếm, Khoa, Khóa) & Directory */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="relative">
                  <Search className="absolute left-3.5 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Tìm theo tên hoặc mã học phần..."
                    value={courseSearchQuery}
                    onChange={(e) => setCourseSearchQuery(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-4 py-2 text-xs focus:ring-1 focus:outline-none"
                  />
                </div>

                <select
                  value={courseDeptFilter}
                  onChange={(e) => setCourseDeptFilter(e.target.value)}
                  className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-slate-700"
                >
                  <option value="">-- Tất cả Khoa --</option>
                  {allDepartmentNames.map(dep => (
                    <option key={dep} value={dep}>{dep}</option>
                  ))}
                </select>

                <select
                  value={courseCohortFilter}
                  onChange={(e) => setCourseCohortFilter(e.target.value)}
                  className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-slate-700"
                >
                  <option value="">-- Tất cả Khóa --</option>
                  {allCohorts.map(coh => (
                    <option key={coh} value={coh}>Khóa {coh}</option>
                  ))}
                </select>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-100">
                <table className="w-full text-center text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-200">
                      <th className="px-4 py-3.5 w-28 text-center whitespace-nowrap">Mã Học Phần</th>
                      <th className="px-4 py-3.5 min-w-[180px] text-center">Tên Học Phần</th>
                      <th className="px-4 py-3.5 min-w-[150px] text-center">Thuộc khoa</th>
                      <th className="px-4 py-3.5 min-w-[160px] text-center">Phạm vi áp dụng</th>
                      <th className="px-4 py-3.5 w-20 text-center whitespace-nowrap">Khóa</th>
                      <th className="px-4 py-3.5 w-28 text-center whitespace-nowrap">Số Tín Chỉ</th>
                      <th className="px-4 py-3.5 w-28 text-center whitespace-nowrap">Trạng thái</th>
                      <th className="px-4 py-3.5 w-44 text-center whitespace-nowrap">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {filteredCoursesList
                      .map(co => {
                        const scope = co.scopeType || 'DEPARTMENT';
                        const selectedScopeDepts = co.scopeDepartments || [];
                        const resolvedScopeDept = co.scopeDepartment || co.department;
                        return (
                        <tr key={co.id} className={`hover:bg-slate-50/70 ${co.isLocked ? 'bg-red-50/10' : ''}`}>
                          <td className="px-4 py-3.5 align-middle text-center font-mono font-bold text-purple-700 whitespace-nowrap">{co.id}</td>
                          <td className="px-4 py-3.5 align-middle text-center font-bold text-slate-900">
                            <span className="inline-flex items-center justify-center gap-1.5 flex-wrap">
                              {co.name}
                              {co.isLocked && (
                                <span className="bg-rose-100 text-rose-800 text-[10px] px-1.5 py-0.5 rounded font-bold">Đã khóa</span>
                              )}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 align-middle text-center font-medium text-slate-700">{co.department || '—'}</td>
                          <td className="px-4 py-3.5 align-middle text-center text-slate-600">
                            {scope === 'SCHOOL_WIDE' ? (
                              <span className="font-semibold text-blue-700">Toàn trường</span>
                            ) : scope === 'SELECTED_DEPARTMENTS' ? (
                              <div className="space-y-0.5">
                                <div className="text-[11px] font-semibold text-slate-500">Chọn khoa cụ thể:</div>
                                {selectedScopeDepts.length > 0 ? (
                                  selectedScopeDepts.map((d) => (
                                    <div key={d} className="text-slate-700 font-medium">{d}</div>
                                  ))
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </div>
                            ) : (
                              <div>
                                <span className="text-slate-400">Theo khoa: </span>
                                <span className="font-medium text-slate-700">{resolvedScopeDept || '—'}</span>
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3.5 align-middle text-center font-mono font-semibold text-slate-700 whitespace-nowrap">{co.cohort || '—'}</td>
                          <td className="px-4 py-3.5 align-middle text-center font-bold font-mono text-slate-800 tabular-nums whitespace-nowrap">{co.credits} TC</td>
                          <td className="px-4 py-3.5 align-middle text-center whitespace-nowrap">
                            <span className={`inline-flex items-center justify-center gap-1 text-xs font-bold ${co.isLocked ? 'text-rose-700' : 'text-emerald-700'}`}>
                              {co.isLocked ? 'Đang khóa' : 'Hoạt động'}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 align-middle text-center whitespace-nowrap">
                            <div className="inline-flex items-center justify-center gap-1.5">
                              <button
                                onClick={() => {
                                  const resolvedScope: CourseScopeType = co.scopeType || 'DEPARTMENT';
                                  setCoId(co.id);
                                  setCoName(co.name);
                                  setCoCredits(co.credits);
                                  setCoDept(co.department || '');
                                  setCoScopeType(resolvedScope);
                                  setCoScopeDept(co.scopeDepartment || co.department || '');
                                  setCoScopeDepts(co.scopeDepartments ? [...co.scopeDepartments] : []);
                                  setCoCohort(co.cohort || '');
                                  setEditingCourseId(co.id);
                                  setShowCourseForm(true);
                                }}
                                className="px-2.5 py-1 bg-blue-50 text-blue-700 hover:bg-blue-600 hover:text-white rounded border border-blue-100 font-bold cursor-pointer transition text-[11px]"
                                title="Chỉnh sửa thông số học phần"
                              >
                                Sửa
                              </button>
                              <button
                                onClick={() => {
                                  onUpdateCourse({
                                    ...co,
                                    isLocked: !co.isLocked
                                  });
                                  triggerAlert('Học phần', co.isLocked ? `Đã mở khóa học phần: ${co.name}` : `Đã khóa học phần: ${co.name}`);
                                }}
                                className={`px-2.5 py-1 font-bold rounded border cursor-pointer transition text-[11px] ${
                                  co.isLocked
                                    ? 'bg-slate-100 text-slate-700 hover:bg-slate-700 hover:text-white border-slate-200'
                                    : 'bg-amber-50 text-amber-700 hover:bg-amber-600 hover:text-white border-amber-200'
                                }`}
                                title={co.isLocked ? "Mở khóa học phần" : "Khóa học phần"}
                              >
                                {co.isLocked ? 'Mở Khóa' : 'Khóa'}
                              </button>
                              <button
                                onClick={() => {
                                  triggerConfirm(
                                    'Xóa học phần',
                                    `Bạn chắc chắn muốn xóa học phần [${co.id} - ${co.name}] này?`,
                                    () => {
                                      onDeleteCourse(co.id);
                                      triggerAlert('Thông báo', 'Đã xóa học phần thành công!');
                                    }
                                  );
                                }}
                                className="px-2.5 py-1 bg-rose-50 text-rose-700 hover:bg-rose-600 hover:text-white rounded border border-rose-100 font-bold cursor-pointer transition text-[11px]"
                                title="Xóa học phần"
                              >
                                Xóa
                              </button>
                            </div>
                          </td>
                        </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: QUẢN LÝ TỔ CHỨC, LỚP, HỒ SƠ & PHÂN QUYỀN */}
        {(activeTab === 'org_departments' ||
          activeTab === 'org_classes' ||
          activeTab === 'accounts_students' ||
          activeTab === 'accounts_teachers' ||
          activeTab === 'accounts_permissions') && (
          <OrganizationAccountsSection
            activeViewMode={
              activeTab === 'org_departments'
                ? 'departments'
                : activeTab === 'org_classes'
                ? 'admin_classes'
                : activeTab === 'accounts_teachers'
                ? 'teacher_accounts'
                : activeTab === 'accounts_permissions'
                ? 'permissions'
                : 'student_accounts'
            }
            departments={departments}
            onAddDepartment={onAddDepartment}
            onUpdateDepartment={onUpdateDepartment}
            onDeleteDepartment={onDeleteDepartment}
            adminClasses={adminClasses}
            onAddAdminClass={onAddAdminClass}
            onUpdateAdminClass={onUpdateAdminClass}
            onDeleteAdminClass={onDeleteAdminClass}
            students={students}
            teachers={teachers}
            courses={courses}
            classSections={classes}
            onAddStudent={onAddStudent}
            onUpdateStudent={onUpdateStudent}
            onDeleteStudent={onDeleteStudent}
            onAddTeacher={onAddTeacher}
            onUpdateTeacher={onUpdateTeacher}
            onDeleteTeacher={onDeleteTeacher}
            subAdmins={subAdmins}
            onAddSubAdmin={onAddSubAdmin}
            onUpdateSubAdmin={onUpdateSubAdmin}
            onDeleteSubAdmin={onDeleteSubAdmin}
            triggerConfirm={triggerConfirm}
            triggerAlert={triggerAlert}
          />
        )}

        {/* TAB 4: CLASSES & SECTIONS (Học phần & phân công lớp) */}
        {activeTab === 'classes' && (
          <div className="space-y-6">
            <div className="bg-white p-5 border border-slate-200 rounded-2xl shadow-sm flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Môn học học phần &amp; Phân công Học viện</h3>
                <p className="text-xs text-slate-500 mt-1">Cài đặt môn học lý thuyết và thực hành, phân công giảng viên giảng dạy và lập danh sách học phần.</p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportCourseClassesExcel}
                  className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer transition-all active:scale-95 shadow-sm"
                >
                  <Download className="h-4 w-4" />
                  Xuất file Excel
                </button>
                <button
                  type="button"
                  onClick={openClassCreate}
                  className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl flex items-center gap-1 cursor-pointer transition-all active:scale-95 shadow-sm"
                >
                  <Plus className="h-4 w-4" />
                  Mở lớp học phần mới
                </button>
              </div>
            </div>

            {/* Enrolling Mapping Modal (Phân lớp học: Chọn nhiều lớp hành chính + Điền MSV tìm & thêm SV bổ sung + Chống trùng) */}
            {enrollingClass && (() => {
              const activeEnrollingClass = classes.find((c) => c.id === enrollingClass.id) || enrollingClass;
              const enrolledStudentsInClass = students.filter((st) =>
                (st.enrolledClassIds || []).includes(activeEnrollingClass.id)
              );

              const normKey = (v?: string) => (v || '').trim().toUpperCase();
              const allAdminClassMap = new Map<
                string,
                { id: string; name: string; department: string; cohort: string; students: Student[] }
              >();
              adminClasses.forEach((ac) => {
                const key = normKey(ac.id);
                if (!key) return;
                allAdminClassMap.set(key, {
                  id: ac.id,
                  name: ac.name || ac.id,
                  department: ac.department || '',
                  cohort: ac.cohort || '',
                  students: [],
                });
              });
              students.forEach((st) => {
                const key = normKey(st.classId);
                if (!key) return;
                const existing = allAdminClassMap.get(key);
                if (existing) {
                  existing.students.push(st);
                } else {
                  allAdminClassMap.set(key, {
                    id: st.classId,
                    name: st.classId,
                    department: st.department || '',
                    cohort: extractCohort(st.classId, st.cohort),
                    students: [st],
                  });
                }
              });
              const adminClassEnrollOptions = Array.from(allAdminClassMap.values()).sort((a, b) =>
                a.id.localeCompare(b.id, 'vi')
              );

              const normalizedEnrollSearch = enrollStudentSearch.trim().toLowerCase();
              const supplementalMatches = normalizedEnrollSearch
                ? students
                    .filter((st) => st.id.trim().toLowerCase().includes(normalizedEnrollSearch))
                    .sort((a, b) => {
                      const aExact = a.id.trim().toLowerCase() === normalizedEnrollSearch ? 0 : 1;
                      const bExact = b.id.trim().toLowerCase() === normalizedEnrollSearch ? 0 : 1;
                      if (aExact !== bExact) return aExact - bExact;
                      return a.id.localeCompare(b.id, 'vi');
                    })
                : [];

              const selectedClassesStudentIds = adminClassEnrollOptions
                .filter((ac) => selectedAdminClassesToEnroll.includes(ac.id))
                .flatMap((ac) => ac.students.map((s) => s.id));

              return (
                <div
                  className="fixed inset-0 bg-slate-900/70 z-50 flex items-center justify-center p-4"
                  onClick={() => setEnrollingClass(null)}
                >
                  <div
                    className="bg-white border border-slate-200 rounded-2xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="px-5 py-4 border-b border-slate-200 flex justify-between items-start gap-3 bg-white shrink-0">
                      <div>
                        <h4 className="font-bold text-slate-900 text-sm">
                          Phân lớp học: <span className="text-blue-700">{activeEnrollingClass.name} ({activeEnrollingClass.id})</span>
                        </h4>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Chọn một hoặc nhiều lớp hành chính để đưa toàn bộ sinh viên vào lớp học phần, hoặc điền mã sinh viên để tìm và thêm sinh viên bổ sung.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setEnrollingClass(null)}
                        className="p-1.5 hover:bg-slate-100 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer shrink-0"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="p-5 overflow-y-auto space-y-5 flex-1">
                      {/* Block 1: Chọn một hoặc nhiều lớp hành chính */}
                      <div className="border border-slate-200 rounded-2xl p-4 bg-slate-50/50 space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <h5 className="text-xs font-extrabold text-slate-900">
                              1. Thêm theo Lớp hành chính (Chọn một hoặc nhiều lớp)
                            </h5>
                            <p className="text-[11px] text-slate-500">
                              Đã chọn {selectedAdminClassesToEnroll.length} lớp ({selectedClassesStudentIds.length} sinh viên)
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={selectedAdminClassesToEnroll.length === 0}
                            onClick={() => {
                              enrollStudentsBatch(
                                selectedClassesStudentIds,
                                'Các lớp hành chính đã chọn hiện chưa có sinh viên nào.'
                              );
                              setSelectedAdminClassesToEnroll([]);
                            }}
                            className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs font-bold rounded-xl cursor-pointer transition shrink-0"
                          >
                            Đưa toàn bộ SV các lớp đã chọn vào lớp học phần
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-52 overflow-y-auto p-0.5">
                          {adminClassEnrollOptions.map((ac) => {
                            const isChecked = selectedAdminClassesToEnroll.includes(ac.id);
                            const alreadyInCount = ac.students.filter((st) =>
                              (st.enrolledClassIds || []).includes(activeEnrollingClass.id)
                            ).length;
                            const remainingToEnrollCount = ac.students.length - alreadyInCount;
                            return (
                              <label
                                key={ac.id}
                                className={`p-3 rounded-xl border cursor-pointer flex items-start justify-between gap-2 text-xs transition-colors ${
                                  isChecked
                                    ? 'bg-blue-50 border-blue-400 text-blue-950'
                                    : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700'
                                }`}
                              >
                                <div className="flex items-start gap-2.5 min-w-0">
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={(e) => {
                                      if (e.target.checked) {
                                        setSelectedAdminClassesToEnroll((prev) => [...prev, ac.id]);
                                      } else {
                                        setSelectedAdminClassesToEnroll((prev) =>
                                          prev.filter((id) => id !== ac.id)
                                        );
                                      }
                                    }}
                                    className="mt-0.5 h-4 w-4 rounded text-blue-600 cursor-pointer shrink-0"
                                  />
                                  <div className="min-w-0">
                                    <div className="font-mono font-bold text-slate-900 truncate">{ac.id}</div>
                                    <div className="text-[11px] text-slate-500 truncate">
                                      {ac.department || 'Chưa rõ khoa'} {ac.cohort ? `· ${ac.cohort}` : ''}
                                    </div>
                                  </div>
                                </div>
                                <div className="text-right shrink-0 text-[10px]">
                                  <div className="font-bold text-slate-800">{ac.students.length} SV</div>
                                  {alreadyInCount > 0 ? (
                                    <div className="text-emerald-700 font-semibold">
                                      {alreadyInCount} đã có{remainingToEnrollCount > 0 ? ` · ${remainingToEnrollCount} chưa có` : ''}
                                    </div>
                                  ) : (
                                    <div className="text-slate-400">0 đã có</div>
                                  )}
                                </div>
                              </label>
                            );
                          })}
                          {adminClassEnrollOptions.length === 0 && (
                            <div className="col-span-full py-4 text-center text-xs text-slate-400">
                              Chưa có dữ liệu lớp hành chính.
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Block 2: Thêm sinh viên bổ sung bằng Mã sinh viên */}
                      <div className="border border-slate-200 rounded-2xl p-4 space-y-3">
                        <div>
                          <h5 className="text-xs font-extrabold text-slate-900">
                            2. Thêm sinh viên bổ sung
                          </h5>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            Điền mã sinh viên để tìm sinh viên, sau đó nhấn <strong>Thêm sinh viên</strong> để đưa vào lớp học phần.
                          </p>
                        </div>

                        <div className="flex flex-col sm:flex-row gap-2">
                          <div className="relative flex-1">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                            <input
                              type="text"
                              value={enrollStudentSearch}
                              onChange={(e) => setEnrollStudentSearch(e.target.value)}
                              placeholder="Điền mã sinh viên để tìm..."
                              className="w-full pl-9 pr-3 py-2 bg-slate-50 focus:bg-white border border-slate-200 rounded-xl text-xs font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                            />
                          </div>
                          {enrollStudentSearch.trim() && (
                            <button
                              type="button"
                              onClick={() => setEnrollStudentSearch('')}
                              className="px-3 py-2 border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-xs font-semibold rounded-xl cursor-pointer shrink-0"
                            >
                              Xóa tìm kiếm
                            </button>
                          )}
                        </div>

                        {!normalizedEnrollSearch ? (
                          <div className="py-5 px-4 text-center text-xs text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                            Nhập mã sinh viên vào ô phía trên để tìm sinh viên cần bổ sung.
                          </div>
                        ) : supplementalMatches.length === 0 ? (
                          <div className="py-5 px-4 text-center text-xs text-slate-500 bg-slate-50 rounded-xl border border-slate-200">
                            Không tìm thấy sinh viên nào có mã chứa &quot;<span className="font-mono font-bold text-slate-800">{enrollStudentSearch.trim()}</span>&quot;.
                          </div>
                        ) : (
                          <div className="space-y-2 max-h-56 overflow-y-auto pr-0.5">
                            {supplementalMatches.map((st) => {
                              const isEnrolled = (st.enrolledClassIds || []).includes(activeEnrollingClass.id);
                              return (
                                <div
                                  key={st.id}
                                  className="p-3 rounded-xl border border-slate-200 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                                >
                                  <div className="flex items-center gap-3 min-w-0">
                                    <div className="h-9 w-9 rounded-lg overflow-hidden bg-slate-100 shrink-0 border border-slate-200">
                                      <img
                                        src={
                                          st.avatarUrl ||
                                          'https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=80&auto=format&fit=crop&q=60'
                                        }
                                        alt={st.name}
                                        className="w-full h-full object-cover"
                                      />
                                    </div>
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-2 flex-wrap">
                                        <span className="font-mono font-extrabold text-xs text-blue-700">{st.id}</span>
                                        <span className="font-bold text-xs text-slate-900 truncate">{st.name}</span>
                                      </div>
                                      <div className="text-[11px] text-slate-500 truncate mt-0.5">
                                        Lớp HC: <span className="font-mono font-semibold text-slate-700">{st.classId || '—'}</span> · {st.department}
                                      </div>
                                    </div>
                                  </div>

                                  {isEnrolled ? (
                                    <span className="px-3 py-1.5 rounded-lg bg-blue-50 text-blue-700 border border-blue-200 text-xs font-bold shrink-0 self-start sm:self-center">
                                      Đã có trong lớp
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        enrollStudentsBatch(
                                          [st.id],
                                          'Không tìm thấy sinh viên để thêm vào lớp.'
                                        )
                                      }
                                      className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl cursor-pointer transition shrink-0 flex items-center gap-1.5 self-start sm:self-center"
                                    >
                                      <Plus className="h-3.5 w-3.5" />
                                      Thêm sinh viên
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {/* Block 3: Danh sách sinh viên hiện đang có trong lớp học phần */}
                      <div className="border border-slate-200 rounded-2xl overflow-hidden">
                        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                          <span className="font-bold text-slate-800">
                            3. Danh sách sinh viên trong lớp học phần ({enrolledStudentsInClass.length}/
                            {activeEnrollingClass.maxCapacity || 50} SV)
                          </span>
                        </div>
                        <div className="overflow-x-auto max-h-60">
                          <table className="w-full text-center text-xs border-collapse">
                            <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                              <tr>
                                <th className="px-3.5 py-3 w-28 text-center whitespace-nowrap">Mã SV</th>
                                <th className="px-3.5 py-3 min-w-[160px] text-center">Họ và tên</th>
                                <th className="px-3.5 py-3 w-36 text-center whitespace-nowrap">Lớp hành chính</th>
                                <th className="px-3.5 py-3 min-w-[170px] text-center">Khoa / Chuyên ngành</th>
                                <th className="px-3.5 py-3 w-32 text-center whitespace-nowrap">Thao tác</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {enrolledStudentsInClass.map((st) => (
                                <tr key={st.id} className="hover:bg-slate-50">
                                  <td className="px-3.5 py-3 align-middle text-center font-mono font-bold text-slate-900 whitespace-nowrap">{st.id}</td>
                                  <td className="px-3.5 py-3 align-middle text-center font-semibold text-slate-900">{st.name}</td>
                                  <td className="px-3.5 py-3 align-middle text-center font-mono text-slate-700 whitespace-nowrap">{st.classId}</td>
                                  <td className="px-3.5 py-3 align-middle text-center text-slate-600">
                                    {st.department}
                                    {st.major ? ` · ${st.major}` : ''}
                                  </td>
                                  <td className="px-3.5 py-3 align-middle text-center whitespace-nowrap">
                                    <button
                                      type="button"
                                      onClick={() => toggleStudentClassEnrollment(st.id, activeEnrollingClass.id)}
                                      className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 text-[11px] font-bold cursor-pointer transition"
                                    >
                                      Gỡ khỏi lớp
                                    </button>
                                  </td>
                                </tr>
                              ))}
                              {enrolledStudentsInClass.length === 0 && (
                                <tr>
                                  <td colSpan={5} className="p-6 text-center text-slate-400">
                                    Chưa có sinh viên nào được phân vào lớp học phần này.
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </div>

                    <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex justify-end gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          triggerAlert(
                            'Lưu thành công',
                            'Cấu hình phân lớp học phần đã được lưu và đồng bộ thành công!',
                            () => setEnrollingClass(null)
                          );
                        }}
                        className="px-5 py-2 bg-slate-900 text-white hover:bg-slate-800 font-bold rounded-xl text-xs cursor-pointer"
                      >
                        Lưu &amp; Đóng phân lớp học
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Class Creator Form (3 structured sections) */}
            {showClassForm && (
              <div className="bg-white border border-slate-300 rounded-2xl p-6 shadow-sm max-w-4xl mx-auto space-y-6">
                <div className="flex justify-between items-center border-b border-slate-200 pb-3">
                  <div>
                    <h4 className="font-extrabold text-slate-900 text-base">
                      {editingClass ? `Cấu hình lớp học phần: ${cName}` : 'Mở lớp biên chế học phần mới'}
                    </h4>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Hoàn thiện thông tin lớp học phần, phân công giảng viên và thông tin tổ chức lớp.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowClassForm(false)}
                    className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <form noValidate onSubmit={handleClassSubmit} className="space-y-6 text-xs text-slate-700">
                  {/* SECTION 1: THÔNG TIN LỚP HỌC PHẦN */}
                  <div className="border border-slate-200 rounded-2xl p-5 bg-slate-50/40 space-y-4">
                    <h5 className="font-extrabold text-slate-900 text-sm border-b border-slate-200 pb-2">
                      1. Thông tin lớp học phần
                    </h5>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      <div className="space-y-1">
                        <label className="font-semibold text-slate-600 block">Môn học gốc (Danh mục học phần)</label>
                        <select
                          required
                          value={cCourseId}
                          onChange={(e) => {
                            const courseId = e.target.value;
                            const prevMatched = courses.find(c => c.id === cCourseId);
                            setCCourseId(courseId);
                            const matched = courses.find(c => c.id === courseId);
                            if (matched) {
                              setCCredits(matched.credits);
                              if (!editingClass) {
                                const prevAutoWithCode = prevMatched && cId.trim() ? `Lớp ${cId.trim()} - ${prevMatched.name}` : '';
                                if (!cName.trim() || cName === prevMatched?.name || cName === prevAutoWithCode) {
                                  setCName(cId.trim() ? `Lớp ${cId.trim()} - ${matched.name}` : matched.name);
                                }
                              } else {
                                setCName(`Lớp ${cId} - ${matched.name}`);
                              }
                              if (matched.scopeType === 'DEPARTMENT' && (matched.scopeDepartment || matched.department)) {
                                setCDept(matched.scopeDepartment || matched.department || '');
                              } else if (matched.scopeType === 'SELECTED_DEPARTMENTS' && matched.scopeDepartments?.length) {
                                setCDept(matched.scopeDepartments[0]);
                              } else if (matched.department) {
                                setCDept(matched.department);
                              }
                              if (matched.cohort) setCCohort(matched.cohort);
                            }
                          }}
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
                        >
                          <option value="">-- Chọn học phần gốc --</option>
                          {cCourseId && !courses.some(c => c.id === cCourseId) && (
                            <option value={cCourseId}>[{cCourseId}] {cName || cCourseId}</option>
                          )}
                          {courses.map(c => (
                            <option key={c.id} value={c.id}>
                              [{c.id}] {c.name} ({c.credits} TC)
                            </option>
                          ))}
                        </select>
                        {courses.length === 0 && (
                          <p className="text-[11px] text-amber-700 font-medium">
                            Chưa có học phần nào. Vui lòng khai báo ở mục Học phần trước.
                          </p>
                        )}
                      </div>

                      <div className="space-y-1">
                        <label className="font-semibold text-slate-600 block">
                          Mã lớp học phần <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          placeholder="VD: LH-CNT301-01"
                          value={cId}
                          onChange={(e) => {
                            setCId(e.target.value.toUpperCase());
                          }}
                          className="w-full bg-white text-slate-800 border border-slate-200 rounded-xl px-3 py-2 font-mono font-bold focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="font-semibold text-slate-600 block">Tên lớp học phần</label>
                        <input
                          type="text"
                          required
                          placeholder="Cho phép chỉnh sửa tên lớp học phần..."
                          value={cName}
                          onChange={(e) => setCName(e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="font-semibold text-slate-600 block">Khoa</label>
                        <select
                          required
                          value={cDept}
                          onChange={(e) => setCDept(e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
                        >
                          <option value="">-- Chọn Khoa --</option>
                          {cDept && !managedDepartmentNames.includes(cDept) && (
                            <option value={cDept}>{cDept}</option>
                          )}
                          {managedDepartmentNames.map(d => (
                            <option key={d} value={d}>{d}</option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1">
                        <label className="font-semibold text-slate-600 block">Khóa</label>
                        <input
                          type="text"
                          list="ehpuni-cohort-list"
                          required
                          placeholder="VD: K21, K22..."
                          value={cCohort}
                          onChange={(e) => setCCohort(e.target.value.toUpperCase())}
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-mono uppercase focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                        <datalist id="ehpuni-cohort-list">
                          {allCohorts.map(coh => (
                            <option key={coh} value={coh} />
                          ))}
                        </datalist>
                      </div>

                      <div className="space-y-1">
                        <label className="font-semibold text-slate-600 block">Học kỳ</label>
                        <select
                          required
                          value={cTerm}
                          onChange={(e) => setCTerm(e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-semibold"
                        >
                          <option value="Học kỳ 1">Học kỳ 1</option>
                          <option value="Học kỳ 2">Học kỳ 2</option>
                          <option value="Học kỳ 3">Học kỳ 3</option>
                          <option value="Học kỳ 4">Học kỳ 4</option>
                          <option value="Học kỳ 5">Học kỳ 5</option>
                          <option value="Học kỳ 6">Học kỳ 6</option>
                          <option value="Học kỳ 7">Học kỳ 7</option>
                          <option value="Học kỳ 8">Học kỳ 8</option>
                          <option value="Học kỳ phụ - Hè">Học kỳ Hè</option>
                          {cTerm &&
                            ![
                              'Học kỳ 1',
                              'Học kỳ 2',
                              'Học kỳ 3',
                              'Học kỳ 4',
                              'Học kỳ 5',
                              'Học kỳ 6',
                              'Học kỳ 7',
                              'Học kỳ 8',
                              'Học kỳ phụ - Hè',
                            ].includes(cTerm) && <option value={cTerm}>{cTerm}</option>}
                        </select>
                      </div>

                      <div className="space-y-1">
                        <label className="font-semibold text-slate-600 block">Năm học</label>
                        <input
                          type="text"
                          required
                          placeholder="VD: 2025 - 2026"
                          value={cYear}
                          onChange={(e) => setCYear(e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="font-semibold text-slate-600 block">Sức chứa tối đa (Sinh viên)</label>
                        <input
                          type="number"
                          min="1"
                          max="500"
                          required
                          value={cMaxCapacity}
                          onChange={(e) => setCMaxCapacity(Number(e.target.value))}
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-bold font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>
                    </div>
                  </div>

                  {/* SECTION 2: PHÂN CÔNG GIẢNG VIÊN */}
                  <div className="border border-slate-200 rounded-2xl p-5 bg-slate-50/40 space-y-4">
                    <h5 className="font-extrabold text-slate-900 text-sm border-b border-slate-200 pb-2">
                      2. Phân công giảng viên
                    </h5>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="font-semibold text-slate-600 block">Khoa giảng viên</label>
                        <select
                          value={teacherAssignDeptFilter}
                          onChange={(e) => setTeacherAssignDeptFilter(e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-medium"
                        >
                          <option value="">-- Tất cả Khoa --</option>
                          {allDepartmentNames.map(d => (
                            <option key={d} value={d}>{d}</option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1">
                        <label className="font-semibold text-slate-600 block">Tìm kiếm theo mã hoặc tên giảng viên</label>
                        <div className="relative">
                          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                          <input
                            type="text"
                            placeholder="Nhập MGV hoặc họ tên giảng viên..."
                            value={teacherAssignSearch}
                            onChange={(e) => setTeacherAssignSearch(e.target.value)}
                            className="w-full bg-white border border-slate-200 rounded-xl pl-9 pr-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                      {/* Multi-select lecturer picker */}
                      <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2">
                        <div className="text-[11px] font-bold text-slate-600 border-b border-slate-100 pb-1.5">
                          Chọn một hoặc nhiều giảng viên
                        </div>
                        <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                          {teachers
                            .filter(t => {
                              const matchDept = !teacherAssignDeptFilter || t.department === teacherAssignDeptFilter;
                              const q = teacherAssignSearch.trim().toLowerCase();
                              const matchSearch =
                                !q ||
                                t.id.toLowerCase().includes(q) ||
                                t.name.toLowerCase().includes(q);
                              return matchDept && matchSearch;
                            })
                            .map(t => {
                              const isSelected = cTeacherIds.includes(t.id);
                              return (
                                <label
                                  key={t.id}
                                  className={`flex items-center justify-between gap-2 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                                    isSelected
                                      ? 'bg-blue-50 border-blue-300 text-blue-950'
                                      : 'bg-slate-50/70 border-slate-200 hover:bg-slate-100 text-slate-700'
                                  }`}
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <input
                                      type="checkbox"
                                      checked={isSelected}
                                      onChange={() => toggleTeacherAssignment(t.id)}
                                      className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                    />
                                    <div className="min-w-0">
                                      <div className="font-bold truncate">
                                        {formatTeacherNameWithTitle(t.name, t.degree)}
                                      </div>
                                      <div className="text-[11px] text-slate-500 truncate">
                                        {t.department}
                                      </div>
                                    </div>
                                  </div>
                                </label>
                              );
                            })}
                          {teachers.length === 0 && (
                            <div className="py-6 text-center text-xs text-amber-700">
                              Chưa có giảng viên nào. Vui lòng tạo hồ sơ giảng viên trước khi mở lớp.
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Assigned lecturers list + Primary lecturer selector */}
                      <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
                          <span className="text-[11px] font-bold text-slate-600">
                            Danh sách giảng viên đã phân công ({cTeacherIds.length})
                          </span>
                          <span className="text-[11px] text-blue-700 font-semibold">
                            Chọn giảng viên phụ trách chính
                          </span>
                        </div>

                        {cTeacherIds.length === 0 ? (
                          <div className="py-8 text-center text-slate-400 text-xs">
                            Chưa chọn giảng viên nào. Vui lòng tích chọn giảng viên ở danh sách bên trái.
                          </div>
                        ) : (
                          <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                            {cTeacherIds.map(tid => {
                              const t = teachers.find(item => item.id === tid);
                              if (!t) return null;
                              const isPrimary = cTeacherId === tid;
                              return (
                                <div
                                  key={tid}
                                  className={`flex items-center justify-between gap-2 p-2.5 rounded-lg border ${
                                    isPrimary
                                      ? 'border-emerald-300 bg-emerald-50/50'
                                      : 'border-slate-200 bg-slate-50/50'
                                  }`}
                                >
                                  <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                                    <input
                                      type="radio"
                                      name="primaryTeacherRadio"
                                      checked={isPrimary}
                                      onChange={() => setCTeacherId(tid)}
                                      className="h-4 w-4 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                                    />
                                    <div className="min-w-0">
                                      <div className="font-bold text-slate-900 truncate">
                                        {formatTeacherNameWithTitle(t.name, t.degree)}
                                      </div>
                                      <div className="text-[11px] text-slate-500 truncate">
                                        {isPrimary ? 'Phụ trách chính' : 'Đồng giảng dạy'}
                                      </div>
                                    </div>
                                  </label>

                                  <button
                                    type="button"
                                    onClick={() => toggleTeacherAssignment(tid)}
                                    className="p-1 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer shrink-0"
                                    title="Bỏ phân công giảng viên này"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* SECTION 3: THÔNG TIN TỔ CHỨC LỚP */}
                  <div className="border border-slate-200 rounded-2xl p-5 bg-slate-50/40 space-y-4">
                    <h5 className="font-extrabold text-slate-900 text-sm border-b border-slate-200 pb-2">
                      3. Thông tin tổ chức lớp
                    </h5>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-1">
                        <label className="font-semibold text-slate-600 block">Phòng học</label>
                        <select
                          required={cLearningFormat === 'OFFLINE'}
                          value={cRoom}
                          onChange={(e) => setCRoom(e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                        >
                          <option value="">
                            {cLearningFormat === 'ONLINE' ? '-- Trực tuyến (Không cố định phòng) --' : '-- Chọn phòng học --'}
                          </option>
                          {cRoom && !rooms.some(r => r.id === cRoom) && (
                            <option value={cRoom}>{cRoom}</option>
                          )}
                          {[...rooms].sort((a, b) => naturalCompare(a.building, b.building) || naturalCompare(a.name, b.name)).map(r => (
                            <option key={r.id} value={r.id} disabled={r.status === 'MAINTENANCE' && r.id !== cRoom}>
                              {r.name} ({r.id}) {r.status === 'MAINTENANCE' ? '[BẢO TRÌ]' : ''}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1">
                        <label className="font-semibold text-slate-600 block">Hình thức học</label>
                        <div className="grid grid-cols-2 gap-2 p-1 bg-white border border-slate-200 rounded-xl">
                          <button
                            type="button"
                            onClick={() => setCLearningFormat('OFFLINE')}
                            className={`py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                              cLearningFormat === 'OFFLINE'
                                ? 'bg-slate-900 text-white'
                                : 'text-slate-600 hover:bg-slate-100'
                            }`}
                          >
                            Trực tiếp
                          </button>
                          <button
                            type="button"
                            onClick={() => setCLearningFormat('ONLINE')}
                            className={`py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                              cLearningFormat === 'ONLINE'
                                ? 'bg-blue-600 text-white'
                                : 'text-slate-600 hover:bg-slate-100'
                            }`}
                          >
                            Trực tuyến
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Tổng số tuần & Lịch học (Thứ, tiết học) */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                      <div className="space-y-1">
                        <label className="font-semibold text-slate-600 block">Tổng số tuần giảng dạy</label>
                        <input
                          type="number"
                          min="1"
                          max="30"
                          required
                          value={cTotalWeeks}
                          onChange={(e) => setCTotalWeeks(Number(e.target.value))}
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-bold font-mono text-slate-700"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="font-semibold text-slate-600 block">
                          Tổng số tiết giảng dạy <span className="text-slate-400 font-normal">(Chỉ xem)</span>
                        </label>
                        <input
                          type="text"
                          readOnly
                          disabled
                          value={`${cTotalWeeks * cCredits} tiết (${cCredits} TC)`}
                          className="w-full bg-slate-100 border border-slate-200 text-slate-600 rounded-xl px-3 py-2 font-bold font-mono cursor-not-allowed select-none"
                        />
                      </div>
                    </div>

                    <div className="space-y-3 bg-white p-4 rounded-xl border border-slate-200">
                      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
                        <span className="font-bold text-slate-800 text-xs">
                          Lịch học (Thứ, tiết học)
                        </span>
                        <div className="text-xs font-semibold">
                          <span className="text-slate-500">Số tiết tuần đã chọn: </span>
                          <span
                            className={`font-mono font-bold ${
                              teachingSlots.reduce((sum, slot) => sum + slot.selectedPeriods.length, 0) === cCredits
                                ? 'text-emerald-700'
                                : 'text-amber-700'
                            }`}
                          >
                            {teachingSlots.reduce((sum, slot) => sum + slot.selectedPeriods.length, 0)}/{cCredits} tiết/tuần
                          </span>
                        </div>
                      </div>

                      {teachingSlots.map((slot, sIdx) => {
                        const totalSelectedCurrent = teachingSlots.reduce((sum, s) => sum + s.selectedPeriods.length, 0);
                        return (
                          <div key={sIdx} className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3 relative">
                            {teachingSlots.length > 1 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setTeachingSlots(prev => prev.filter((_, i) => i !== sIdx));
                                }}
                                className="absolute top-2 right-2 text-red-500 hover:text-red-700 p-1.5 rounded-lg hover:bg-red-50 transition cursor-pointer"
                                title="Xóa lịch học này"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            )}

                            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                              <div className="space-y-1">
                                <label className="text-[11px] font-semibold text-slate-600">Chọn thứ</label>
                                <select
                                  value={slot.dayOfWeek}
                                  onChange={(e) => {
                                    const updated = [...teachingSlots];
                                    updated[sIdx].dayOfWeek = e.target.value;
                                    setTeachingSlots(updated);
                                  }}
                                  className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-2 text-xs font-semibold text-slate-700"
                                >
                                  <option value="Thứ hai">Thứ hai</option>
                                  <option value="Thứ ba">Thứ ba</option>
                                  <option value="Thứ tư">Thứ tư</option>
                                  <option value="Thứ năm">Thứ năm</option>
                                  <option value="Thứ sáu">Thứ sáu</option>
                                  <option value="Thứ bảy">Thứ bảy</option>
                                  <option value="Chủ nhật">Chủ nhật</option>
                                </select>
                              </div>

                              <div className="space-y-1 md:col-span-2">
                                <label className="text-[11px] font-semibold text-slate-600">Chọn tiết học</label>
                                <div className="flex flex-wrap gap-1.5">
                                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(pNum => {
                                    const isChecked = slot.selectedPeriods.includes(pNum);
                                    return (
                                      <button
                                        type="button"
                                        key={pNum}
                                        onClick={() => {
                                          const updated = [...teachingSlots];
                                          const idxOfP = updated[sIdx].selectedPeriods.indexOf(pNum);
                                          if (idxOfP > -1) {
                                            updated[sIdx].selectedPeriods.splice(idxOfP, 1);
                                            setTeachingSlots(updated);
                                          } else {
                                            if (totalSelectedCurrent >= cCredits) {
                                              triggerAlert('Giới hạn số tiết', `Môn học này có ${cCredits} tín chỉ. Bạn chỉ được chọn tối đa ${cCredits} tiết dạy một tuần.`);
                                              return;
                                            }
                                            updated[sIdx].selectedPeriods.push(pNum);
                                            updated[sIdx].selectedPeriods.sort((a,b)=>a-b);
                                            setTeachingSlots(updated);
                                          }
                                        }}
                                        className={`w-8 h-8 flex items-center justify-center rounded-lg font-bold text-xs transition border cursor-pointer ${
                                          isChecked
                                            ? 'bg-slate-900 text-white border-slate-900'
                                            : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-200'
                                        }`}
                                      >
                                        {pNum}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })}

                      <button
                        type="button"
                        onClick={() => {
                          setTeachingSlots(prev => [...prev, { dayOfWeek: 'Thứ hai', selectedPeriods: [] }]);
                        }}
                        className="w-full py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold border border-dashed border-slate-300 rounded-xl transition flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Thêm buổi học trong tuần
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                      <div className="space-y-1">
                        <label className="font-semibold text-slate-600 block">Thời gian bắt đầu</label>
                        <input
                          type="date"
                          required
                          value={cStartDate}
                          onChange={(e) => setCStartDate(e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="font-semibold text-slate-600 block">Thời gian kết thúc (Tự tính)</label>
                        <input
                          type="date"
                          readOnly
                          value={cEndDate}
                          className="w-full bg-slate-100 border border-slate-200 text-slate-600 rounded-xl px-3 py-2 font-mono cursor-not-allowed"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setShowClassForm(false)}
                      className="px-4 py-2 border border-slate-200 text-slate-600 rounded-xl font-semibold hover:bg-slate-50 cursor-pointer"
                    >
                      Huỷ
                    </button>
                    <button
                      type="submit"
                      className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl cursor-pointer transition"
                    >
                      {editingClass ? 'Lưu chỉnh sửa lớp' : 'Mở lớp học phần'}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* Search & Multi-Filters Panel (Khoa, Khóa, Học phần, Lớp, Trạng thái) */}
            <div className="bg-white p-4 border border-slate-200 rounded-2xl space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-center">
                <div className="relative">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Tên lớp hoặc mã lớp HP..."
                    value={classSearchQuery}
                    onChange={(e) => setClassSearchQuery(e.target.value)}
                    className="pl-9 pr-3 py-2 w-full bg-slate-50 focus:bg-white text-xs font-medium border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-slate-800"
                  />
                </div>

                <select
                  value={classDeptFilter}
                  onChange={(e) => setClassDeptFilter(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-700"
                >
                  <option value="">-- Tất cả Khoa --</option>
                  {allDepartmentNames.map(d => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>

                <select
                  value={classCohortFilter}
                  onChange={(e) => setClassCohortFilter(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-700"
                >
                  <option value="">-- Tất cả Khóa --</option>
                  {allCohorts.map(coh => (
                    <option key={coh} value={coh}>Khóa {coh}</option>
                  ))}
                </select>

                <select
                  value={classCourseFilter}
                  onChange={(e) => setClassCourseFilter(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-700"
                >
                  <option value="">-- Tất cả Học phần --</option>
                  {courses.map(co => (
                    <option key={co.id} value={co.id}>[{co.id}] {co.name}</option>
                  ))}
                </select>

                <select
                  value={classAdminFilter}
                  onChange={(e) => setClassAdminFilter(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-700"
                >
                  <option value="">-- Tất cả Lớp --</option>
                  {allAdminClassesForFilter.map(ac => (
                    <option key={ac} value={ac}>{ac}</option>
                  ))}
                </select>

                <select
                  value={classStatusFilter}
                  onChange={(e) => setClassStatusFilter(e.target.value as 'ALL' | 'OPEN' | 'NOT_STARTED' | 'ENDED' | 'CLOSED')}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-700"
                >
                  <option value="ALL">-- Tất cả trạng thái --</option>
                  <option value="OPEN">Đang mở</option>
                  <option value="NOT_STARTED">Chưa mở</option>
                  <option value="ENDED">Đã kết thúc học phần</option>
                  <option value="CLOSED">Đã khóa</option>
                </select>
              </div>

              {(classSearchQuery || classDeptFilter || classCohortFilter || classCourseFilter || classAdminFilter || classStatusFilter !== 'ALL') && (
                <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
                  <span>Hiển thị <strong className="text-slate-900">{filteredClasses.length}</strong> / {classes.length} lớp học phần</span>
                  <button
                    type="button"
                    onClick={() => {
                      setClassSearchQuery('');
                      setClassDeptFilter('');
                      setClassCohortFilter('');
                      setClassCourseFilter('');
                      setClassAdminFilter('');
                      setClassStatusFilter('ALL');
                    }}
                    className="font-bold text-red-600 hover:underline cursor-pointer"
                  >
                    Xóa bộ lọc
                  </button>
                </div>
              )}
            </div>

            {/* List grid courses */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {filteredClasses.map(cls => {
                const assignedTeachers = getOrderedAssignedTeachers(cls);
                const primaryTeacher =
                  teachers.find(t => t.id === cls.teacherId) || assignedTeachers[0];
                const coTeachers = assignedTeachers.filter(t => t.id !== primaryTeacher?.id);
                const classEnrollCount = students.filter(st => (st.enrolledClassIds || []).includes(cls.id)).length;
                const matchRoom = rooms.find(r => r.id === cls.room || r.name === cls.room);
                const displayRoomName = matchRoom ? matchRoom.name : cls.room || 'Chưa chọn phòng';
                const courseObj = courses.find(co => co.id === cls.courseId);
                const displayDept = cls.department || courseObj?.department || '—';
                const displayCohort = cls.cohort || courseObj?.cohort || '—';
                const isClosed = cls.status === 'CLOSED';
                const lifecycle = getClassLifecycleStatus(cls);
                const isOnline = cls.learningFormat === 'ONLINE';
                return (
                  <div
                    key={cls.id}
                    onClick={() => {
                      setViewingClassStudents(cls);
                      setViewingClassStudentSearch('');
                    }}
                    className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4 cursor-pointer hover:border-blue-300 hover:shadow-sm transition-all"
                  >
                    <div className="flex justify-between items-start gap-3">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <span className="font-mono font-bold text-slate-800">{cls.id}</span>
                          <span aria-hidden="true">·</span>
                          <span>{isOnline ? 'Trực tuyến' : 'Trực tiếp'}</span>
                          <span aria-hidden="true">·</span>
                          <span className={`font-bold ${lifecycle.textClass}`}>
                            {lifecycle.label}
                          </span>
                        </div>
                        <h4 className="font-sans font-bold text-slate-900 text-base leading-snug">{cls.name}</h4>
                        <div className="text-xs text-slate-500">
                          {displayDept} · Khóa {displayCohort} · {cls.courseId}
                        </div>
                        <p className="text-xs text-slate-600">
                          Phòng: <span className="font-semibold text-slate-800">{displayRoomName}</span> ·{' '}
                          <span className="font-semibold text-slate-800">{cls.scheduleString}</span>
                        </p>
                        <div className="text-xs text-slate-500 space-y-0.5 pt-1">
                          {cls.startDate && cls.endDate && (
                            <div>
                              Thời gian: <span className="font-mono font-semibold text-slate-800">{formatToDateVN(cls.startDate)} → {formatToDateVN(cls.endDate)}</span>
                            </div>
                          )}
                          {(() => {
                            const semParts = getClassSemesterParts(cls);
                            if (!semParts.term && !semParts.academicYear) return null;
                            return (
                              <div className="flex flex-wrap gap-x-4 gap-y-0.5">
                                {semParts.term && (
                                  <span>
                                    Học kỳ: <span className="font-semibold text-slate-800">{semParts.term}</span>
                                  </span>
                                )}
                                {semParts.academicYear && (
                                  <span>
                                    Năm học: <span className="font-semibold text-slate-800">{semParts.academicYear}</span>
                                  </span>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      </div>

                      <div className="flex gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const nextStatus = isClosed ? 'OPEN' : 'CLOSED';
                            if (nextStatus === 'OPEN') {
                              // Mở khóa lại: lớp sẽ được tính lịch dạy trở lại -> kiểm tra trùng
                              const reopenConflict = findTeachingConflict({ ...cls, status: 'OPEN' }, classes, teachers);
                              if (reopenConflict) {
                                triggerAlert('Không thể mở khóa lớp', describeConflict(reopenConflict));
                                return;
                              }
                            }
                            onUpdateClass({
                              ...cls,
                              status: nextStatus,
                            });
                            triggerAlert(
                              'Lớp học phần',
                              nextStatus === 'CLOSED'
                                ? `Đã khóa lớp học phần: ${cls.name}`
                                : `Đã mở khóa lớp học phần: ${cls.name}`
                            );
                          }}
                          className={`p-1.5 rounded-lg transition cursor-pointer ${
                            isClosed
                              ? 'text-emerald-600 hover:bg-emerald-50'
                              : 'text-amber-600 hover:bg-amber-50'
                          }`}
                          title={isClosed ? 'Mở khóa lớp học phần' : 'Khóa lớp học phần'}
                        >
                          {isClosed ? <Unlock className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openClassEdit(cls);
                          }}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition cursor-pointer"
                          title="Sửa học phần"
                        >
                          <Edit className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            triggerConfirm(
                              'Hủy bỏ lớp học phần',
                              `Bạn muốn hủy bỏ vĩnh viễn lớp học phần ${cls.name}? Toàn bộ dữ liệu điểm danh liên quan sẽ bị giải phóng.`,
                              () => {
                                onDeleteClass(cls.id);
                                triggerAlert('Thành công', 'Đã hủy bỏ lớp học phần thành công!');
                              }
                            );
                          }}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition cursor-pointer"
                          title="Xóa học phần"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <div className="border-t border-slate-100 pt-3.5 flex flex-col sm:flex-row justify-between items-start sm:items-center text-xs text-slate-600 gap-2">
                      <div className="space-y-1">
                        <div>
                          Phụ trách chính:{' '}
                          <span className="font-bold text-slate-900">
                            {primaryTeacher
                              ? formatTeacherNameWithTitle(primaryTeacher.name, primaryTeacher.degree)
                              : 'Chưa phân công'}
                          </span>
                        </div>
                        {coTeachers.length > 0 && (
                          <div className="text-slate-600">
                            Đồng giảng dạy:{' '}
                            <span className="font-medium text-slate-800">
                              {coTeachers
                                .map((t) => formatTeacherNameWithTitle(t.name, t.degree))
                                .join(', ')}
                            </span>
                          </div>
                        )}
                        <div>
                          Sức chứa: <span className="font-bold text-slate-900 font-mono tabular-nums">{classEnrollCount}/{cls.maxCapacity || 50}</span>{' '}
                          <span className="text-slate-400 text-[11px]">(tối đa {cls.maxCapacity || 50} SV · bấm thẻ để xem DS)</span>
                        </div>
                      </div>

                      <div className="flex gap-1.5 w-full sm:w-auto justify-end">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openEnrollClassPanel(cls);
                          }}
                          className="px-3 py-1.5 bg-blue-50 text-blue-700 hover:bg-blue-100 rounded-lg text-[11px] font-bold border border-blue-100 flex items-center gap-1 shrink-0 cursor-pointer"
                        >
                          <UserCheck className="h-3.5 w-3.5" />
                          Phân lớp học
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Modal xem danh sách sinh viên thuộc lớp học phần khi bấm vào thẻ lớp */}
            {viewingClassStudents && (() => {
              const activeViewingClass =
                classes.find((c) => c.id === viewingClassStudents.id) || viewingClassStudents;
              const enrolledList = students.filter((st) =>
                (st.enrolledClassIds || []).includes(activeViewingClass.id)
              );
              const q = viewingClassStudentSearch.trim().toLowerCase();
              const visibleList = q
                ? enrolledList.filter(
                    (st) =>
                      st.id.toLowerCase().includes(q) ||
                      st.name.toLowerCase().includes(q) ||
                      st.classId.toLowerCase().includes(q)
                  )
                : enrolledList;

              return (
                <div
                  className="fixed inset-0 bg-slate-900/70 z-50 flex items-center justify-center p-4"
                  onClick={() => setViewingClassStudents(null)}
                >
                  <div
                    className="bg-white border border-slate-200 rounded-2xl max-w-4xl w-full max-h-[88vh] flex flex-col overflow-hidden shadow-2xl"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="p-5 border-b border-slate-100 flex items-start justify-between gap-3">
                      <div>
                        <span className="text-[11px] font-mono font-bold text-blue-700">
                          {activeViewingClass.id} · {activeViewingClass.courseId}
                        </span>
                        <h4 className="font-extrabold text-slate-900 text-base mt-0.5">
                          Danh sách sinh viên: {activeViewingClass.name}
                        </h4>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Sĩ số hiện tại:{' '}
                          <strong className="text-slate-900">
                            {enrolledList.length}/{activeViewingClass.maxCapacity || 50}
                          </strong>{' '}
                          sinh viên
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setViewingClassStudents(null)}
                        className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="p-4 border-b border-slate-100 bg-slate-50 flex flex-col sm:flex-row gap-2.5">
                      <div className="relative flex-1">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                        <input
                          type="text"
                          value={viewingClassStudentSearch}
                          onChange={(e) => setViewingClassStudentSearch(e.target.value)}
                          placeholder="Tìm theo MSV, họ tên hoặc lớp hành chính..."
                          className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => handleExportClassStudentsExcel(activeViewingClass, visibleList)}
                        className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl inline-flex items-center justify-center gap-1.5 cursor-pointer transition shrink-0"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Xuất file Excel
                      </button>
                    </div>

                    <div className="overflow-y-auto flex-1">
                      <table className="w-full text-center text-xs border-collapse">
                        <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                          <tr>
                            <th className="px-3.5 py-3 w-28 text-center whitespace-nowrap">Mã SV</th>
                            <th className="px-3.5 py-3 min-w-[160px] text-center">Họ và tên</th>
                            <th className="px-3.5 py-3 w-36 text-center whitespace-nowrap">Lớp hành chính</th>
                            <th className="px-3.5 py-3 min-w-[170px] text-center">Khoa / Chuyên ngành</th>
                            <th className="px-3.5 py-3 w-36 text-center whitespace-nowrap">Trạng thái học tập</th>
                            <th className="px-3.5 py-3 w-28 text-center whitespace-nowrap">Face ID</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-slate-700">
                          {visibleList.map((st) => {
                            const lockInfo = computeStudentLockState(st);
                            return (
                              <tr key={st.id} className="hover:bg-slate-50">
                                <td className="px-3.5 py-3 align-middle text-center font-mono font-bold text-slate-900 whitespace-nowrap">{st.id}</td>
                                <td className="px-3.5 py-3 align-middle text-center font-semibold text-slate-900">{st.name}</td>
                                <td className="px-3.5 py-3 align-middle text-center font-mono text-slate-700 whitespace-nowrap">{st.classId}</td>
                                <td className="px-3.5 py-3 align-middle text-center text-slate-600">
                                  <div>{st.department}</div>
                                  {st.major && (
                                    <div className="text-[10px] text-slate-400">{st.major}</div>
                                  )}
                                </td>
                                <td className="px-3.5 py-3 align-middle text-center whitespace-nowrap">
                                  <span
                                    className={`font-semibold ${
                                      lockInfo.isLocked ? 'text-amber-700' : 'text-emerald-700'
                                    }`}
                                  >
                                    {lockInfo.academicStatus}
                                  </span>
                                </td>
                                <td className="px-3.5 py-3 align-middle text-center whitespace-nowrap">
                                  <span
                                    className={`font-semibold ${
                                      st.facialTemplateRegistered ? 'text-emerald-700' : 'text-slate-400'
                                    }`}
                                  >
                                    {st.facialTemplateRegistered ? 'Đã đăng ký' : 'Chưa'}
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                          {visibleList.length === 0 && (
                            <tr>
                              <td colSpan={6} className="p-10 text-center text-slate-400">
                                {enrolledList.length === 0
                                  ? 'Chưa có sinh viên nào trong lớp học phần này.'
                                  : 'Không có sinh viên nào khớp từ khóa tìm kiếm.'}
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>

                    <div className="p-4 border-t border-slate-100 bg-slate-50 flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setViewingClassStudents(null)}
                        className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold rounded-xl cursor-pointer"
                      >
                        Đóng
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        {/* TAB 5: LESSON SESSIONS & SYLLABUS CALENDAR (Xem lịch Giảng dạy Đã phân bổ) */}
        {activeTab === 'schedules' && (() => {
          const scheduleMajorsByDept: Record<string, string[]> = {};
          allDepartmentNames.forEach((deptName) => {
            const majorsFromDept = departments.find((d) => d.name === deptName)?.majors || [];
            const majorsFromStudents = students
              .filter((s) => s.department === deptName && s.major)
              .map((s) => s.major as string);
            scheduleMajorsByDept[deptName] = Array.from(
              new Set([...majorsFromDept, ...majorsFromStudents])
            ).sort((a, b) => a.localeCompare(b, 'vi'));
          });

          const scheduleFilteredClasses = classes.filter(cls => {
            const courseObj = courses.find(co => co.id === cls.courseId);
            const assignedTeachers = getOrderedAssignedTeachers(cls);
            const assignedIds = Array.from(
              new Set([...(cls.teacherId ? [cls.teacherId] : []), ...(cls.teacherIds || [])].filter(Boolean))
            );
            const scope = courseObj?.scopeType || 'DEPARTMENT';

            const matchDept =
              !filterScheduleDept ||
              cls.department === filterScheduleDept ||
              scope === 'SCHOOL_WIDE' ||
              (scope === 'DEPARTMENT' && (courseObj?.scopeDepartment || courseObj?.department) === filterScheduleDept) ||
              (scope === 'SELECTED_DEPARTMENTS' &&
                (courseObj?.scopeDepartments || []).includes(filterScheduleDept)) ||
              courseObj?.department === filterScheduleDept ||
              assignedTeachers.some(t => t.department === filterScheduleDept);

            let matchMajor = true;
            if (filterScheduleMajor) {
              const enrolledStudents = students.filter(s => (s.enrolledClassIds || []).includes(cls.id));
              const targetClassStudents = cls.targetClassId
                ? students.filter(s => s.classId === cls.targetClassId)
                : [];
              const relatedStudents = [...enrolledStudents, ...targetClassStudents];
              const majorMatchedByStudent = relatedStudents.some(s => s.major === filterScheduleMajor);
              const majorMatchedByMeta =
                (courseObj?.name || '').toLowerCase().includes(filterScheduleMajor.toLowerCase()) ||
                cls.name.toLowerCase().includes(filterScheduleMajor.toLowerCase());
              matchMajor = majorMatchedByStudent || majorMatchedByMeta;
            }

            const matchCourse = !filterCourseId || cls.courseId === filterCourseId;
            const matchTeacher = !filterTeacherId || assignedIds.includes(filterTeacherId);
            const matchClass = !filterClassId || cls.id === filterClassId;
            return matchDept && matchMajor && matchCourse && matchTeacher && matchClass;
          });

          return (
          <div className="space-y-6">
            <div className="bg-white p-5 border border-slate-200 rounded-2xl shadow-sm">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-lg font-bold text-slate-900">Xem Lịch Giảng Dạy Đã Phân Bổ (Chỉ Xem)</h3>
                  <p className="text-xs text-slate-500 mt-1">Hệ thống phân lịch phân bổ theo khoa, ngành, môn học, giảng viên phụ trách và lớp học phần tương ứng.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
                  <button
                    type="button"
                    onClick={() => handleExportSchedulesExcel(scheduleFilteredClasses)}
                    className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer transition-all"
                  >
                    <Download className="h-4 w-4" />
                    Xuất file Excel
                  </button>
                  {(filterScheduleDept || filterScheduleMajor || filterCourseId || filterTeacherId || filterClassId) && (
                    <button
                      type="button"
                      onClick={() => {
                        setFilterScheduleDept('');
                        setFilterScheduleMajor('');
                        setFilterCourseId('');
                        setFilterTeacherId('');
                        setFilterClassId('');
                      }}
                      className="px-3 py-2 border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 text-xs font-bold rounded-xl cursor-pointer"
                    >
                      Đặt lại bộ lọc
                    </button>
                  )}
                </div>
              </div>
              
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mt-5">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-500 uppercase">Khoa &amp; Chuyên ngành</label>
                  <DepartmentMajorMegaMenu
                    departments={departments}
                    extraDeptNames={allDepartmentNames}
                    extraMajorsByDept={scheduleMajorsByDept}
                    selectedDept={filterScheduleDept}
                    selectedMajor={filterScheduleMajor}
                    allValue=""
                    onChange={(nextDept, nextMajor) => {
                      setFilterScheduleDept(nextDept);
                      setFilterScheduleMajor(nextMajor);
                      setFilterClassId('');
                    }}
                    placeholder="-- Tất cả Khoa & Chuyên ngành --"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-500 uppercase">Chọn môn học</label>
                  <select
                    value={filterCourseId}
                    onChange={(e) => {
                      setFilterCourseId(e.target.value);
                      setFilterClassId(''); // Reset selected class filter when course changes
                    }}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs focus:ring-2 focus:ring-slate-800 focus:outline-none font-bold"
                  >
                    <option value="">-- Tất cả Môn học --</option>
                    {courses
                      .filter(co => {
                        if (!filterScheduleDept) return true;
                        const scope = co.scopeType || 'DEPARTMENT';
                        return (
                          scope === 'SCHOOL_WIDE' ||
                          (scope === 'DEPARTMENT' && (co.scopeDepartment || co.department) === filterScheduleDept) ||
                          (scope === 'SELECTED_DEPARTMENTS' &&
                            (co.scopeDepartments || []).includes(filterScheduleDept)) ||
                          co.department === filterScheduleDept
                        );
                      })
                      .map(co => (
                        <option key={co.id} value={co.id}>[{co.id}] {co.name}</option>
                      ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-500 uppercase">Chọn Giảng Viên Phụ Trách</label>
                  <select
                    value={filterTeacherId}
                    onChange={(e) => setFilterTeacherId(e.target.value)}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs focus:ring-2 focus:ring-slate-800 focus:outline-none font-bold"
                  >
                    <option value="">-- Tất cả Giảng viên --</option>
                    {teachers
                      .filter(t => !filterScheduleDept || t.department === filterScheduleDept)
                      .map(t => (
                        <option key={t.id} value={t.id}>
                          {formatTeacherNameWithTitle(t.name, t.degree)} ({t.department})
                        </option>
                      ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-500 uppercase">Chọn Lớp Học Phần</label>
                  <select
                    value={filterClassId}
                    onChange={(e) => setFilterClassId(e.target.value)}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs focus:ring-2 focus:ring-slate-800 focus:outline-none font-bold"
                  >
                    <option value="">-- Tất cả Lớp học phần --</option>
                    {classes
                      .filter(cls => !filterCourseId || cls.courseId === filterCourseId)
                      .map(c => (
                        <option key={c.id} value={c.id}>{c.name} ({c.id})</option>
                      ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-4 space-y-4">
              <div className="overflow-x-auto rounded-xl">
                <table className="w-full text-center text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200 uppercase tracking-wider text-[10px]">
                      <th className="px-4 py-3.5 min-w-[180px] text-center">Môn Học (Học Phần)</th>
                      <th className="px-4 py-3.5 min-w-[170px] text-center">Lớp Học Phần</th>
                      <th className="px-4 py-3.5 min-w-[200px] text-center">Giảng Viên</th>
                      <th className="px-4 py-3.5 w-28 text-center whitespace-nowrap">Học Kỳ</th>
                      <th className="px-4 py-3.5 w-32 text-center whitespace-nowrap">Năm Học</th>
                      <th className="px-4 py-3.5 w-32 text-center whitespace-nowrap">Phòng Học</th>
                      <th className="px-4 py-3.5 min-w-[210px] text-center">Thời Gian &amp; Thời Hạn</th>
                      <th className="px-4 py-3.5 w-28 text-center whitespace-nowrap">Tổng Số Tiết</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {scheduleFilteredClasses.map(cls => {
                      const courseObj = courses.find(co => co.id === cls.courseId);
                      const assignedTeachers = getOrderedAssignedTeachers(cls);
                      const primaryTeacher =
                        teachers.find(t => t.id === cls.teacherId) || assignedTeachers[0];
                      const orderedTeachers = primaryTeacher
                        ? [primaryTeacher, ...assignedTeachers.filter(t => t.id !== primaryTeacher.id)]
                        : assignedTeachers;
                      const matchRoom = rooms.find(r => r.id === cls.room || r.name === cls.room);
                      const displayRoomName = matchRoom ? matchRoom.name : cls.room;
                      const displayDept = cls.department || courseObj?.department || primaryTeacher?.department || '';
                      const semParts = getClassSemesterParts(cls);
                      return (
                        <tr key={cls.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3.5 align-middle text-center">
                            <div className="font-bold text-slate-950">{courseObj ? courseObj.name : 'Chưa phân định'}</div>
                            <div className="text-[10px] text-purple-700 font-mono font-bold">{cls.courseId || 'N/A'}</div>
                            {displayDept && (
                              <div className="text-[10px] text-slate-400 mt-0.5">Khoa: {displayDept}</div>
                            )}
                          </td>
                          <td className="px-4 py-3.5 align-middle text-center">
                            <div className="font-bold text-slate-900">{cls.name}</div>
                            <div className="text-[10px] text-slate-500 font-mono">Mã lớp: {cls.id}</div>
                          </td>
                          <td className="px-4 py-3.5 align-middle text-center font-semibold text-slate-800">
                            {orderedTeachers.length > 0 ? (
                              <div className="space-y-1.5">
                                {orderedTeachers.map((teacherItem, idx) => (
                                  <div key={teacherItem.id} className={idx > 0 ? 'pt-1 border-t border-slate-100' : ''}>
                                    <div className="font-bold text-slate-900">
                                      {formatTeacherNameWithTitle(teacherItem.name, teacherItem.degree)}
                                    </div>
                                    <div className="text-[10px] text-slate-500 font-normal">
                                      {orderedTeachers.length > 1
                                        ? `${idx === 0 ? 'Phụ trách chính' : 'Đồng giảng dạy'} · Khoa: ${teacherItem.department}`
                                        : `Khoa: ${teacherItem.department}`}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <span className="text-red-500 font-semibold">Chưa phân công</span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 align-middle text-center font-bold text-amber-800 font-sans whitespace-nowrap">
                            {semParts.term || '—'}
                          </td>
                          <td className="px-4 py-3.5 align-middle text-center font-mono font-semibold text-slate-700 whitespace-nowrap">
                            {semParts.academicYear || '—'}
                          </td>
                          <td className="px-4 py-3.5 align-middle text-center font-sans font-bold text-slate-700 whitespace-nowrap">{displayRoomName}</td>
                          <td className="px-4 py-3.5 align-middle text-center space-y-1">
                            <div>Thứ/Kế hoạch: <span className="font-bold text-slate-800">{cls.scheduleString}</span></div>
                            <div className="text-[10px] text-blue-700 font-mono bg-blue-50 px-1.5 py-0.5 rounded border border-blue-100 inline-block">
                              📅 Hạn: Từ {formatToDateVN(cls.startDate)} Đến {formatToDateVN(cls.endDate)}
                            </div>
                          </td>
                          <td className="px-4 py-3.5 align-middle text-center font-bold font-mono text-purple-950 whitespace-nowrap">{cls.totalSessions * cls.credits} tiết</td>
                        </tr>
                      );
                    })}
                    {scheduleFilteredClasses.length === 0 && (
                      <tr>
                        <td colSpan={8} className="p-12 text-center text-slate-400 font-semibold">
                          Không tìm thấy lịch dạy nào khớp với tiêu chí lựa chọn! Lọc lại để xem thông tin chi tiết.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
          );
        })()}

        {/* TAB: CLASSROOMS MANAGEMENT (Quản lý phòng học) */}
        {activeTab === 'rooms' && (
          <div className="space-y-6">
            <div className="bg-white p-5 border border-slate-200 rounded-2xl shadow-sm flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Quản lý Phòng Học &amp; Cơ Sở Vật Chất</h3>
                <p className="text-xs text-slate-500 mt-1">Điều khiển trạng thái hoạt động của cơ sở phòng thực hành thông minh và phòng học lý thuyết khu campus eHPUni.</p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleExportRoomsExcel}
                  className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 transition-all cursor-pointer shadow active:scale-95"
                >
                  <Download className="h-4 w-4" />
                  Xuất file Excel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRoomSuccessMessage('');
                    if (showAddRoomForm) {
                      setShowAddRoomForm(false);
                      setEditingRoomId(null);
                      setNewRoomName('');
                    } else {
                      setEditingRoomId(null);
                      setNewRoomName('');
                      setNewRoomZone('Khu A');
                      setNewRoomBuilding('A1');
                      setNewRoomType('PRACTICE');
                      setShowAddRoomForm(true);
                    }
                  }}
                  className="px-4 py-2 bg-slate-800 text-white hover:bg-slate-700 text-xs font-bold rounded-xl flex items-center gap-1.5 transition-all cursor-pointer shadow active:scale-95 text-center shrink-0"
                >
                  {showAddRoomForm ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                  {showAddRoomForm ? 'Thoát form khai báo' : 'Khai báo Phòng học mới'}
                </button>
              </div>
            </div>

            {roomSuccessMessage && (
              <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-3.5 rounded-2xl text-xs font-bold flex items-center gap-2">
                <CheckCircle className="h-4 w-4 text-emerald-600" />
                {roomSuccessMessage}
              </div>
            )}

            {/* Expanded custom form */}
            {showAddRoomForm && (
              <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm max-w-xl mx-auto space-y-4">
                <h4 className="font-bold text-slate-900 text-xs text-blue-700 uppercase tracking-wide">
                  {editingRoomId ? `Cập nhật thông tin phòng học (${editingRoomId})` : 'Khai báo thông số phòng học eHPUni'}
                </h4>
                <form noValidate onSubmit={handleAddNewRoomSubmit} className="space-y-4 text-xs text-slate-700">
                  <div className="space-y-1">
                    <label className="font-semibold uppercase text-slate-500">Tên phòng học</label>
                    <input
                      type="text"
                      required
                      placeholder="Ví dụ: Phòng thực hành chuyên sâu B3-314"
                      value={newRoomName}
                      onChange={(e) => setNewRoomName(e.target.value)}
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs focus:ring-1 focus:ring-slate-800 focus:outline-none"
                    />
                  </div>
                  
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <label className="font-semibold uppercase text-slate-500">Khu campus (Zone)</label>
                      <select
                        value={newRoomZone}
                        onChange={(e) => {
                          setNewRoomZone(e.target.value);
                          // Preset default building based on zone
                          if (e.target.value === 'Khu A') setNewRoomBuilding('A1');
                          else if (e.target.value === 'Khu B') setNewRoomBuilding('B1');
                          else setNewRoomBuilding('C1');
                        }}
                        className="w-full bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-semibold cursor-pointer"
                      >
                        <option value="Khu A">Khu A</option>
                        <option value="Khu B">Khu B</option>
                        <option value="Khu C">Khu C</option>
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="font-semibold uppercase text-slate-500">Toà học (Building)</label>
                      <select
                        value={newRoomBuilding}
                        onChange={(e) => setNewRoomBuilding(e.target.value)}
                        className="w-full bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-semibold cursor-pointer"
                      >
                        {newRoomZone === 'Khu A' && ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'A9'].map(b => (
                          <option key={b} value={b}>{b}</option>
                        ))}
                        {newRoomZone === 'Khu B' && ['B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'B8', 'B9'].map(b => (
                          <option key={b} value={b}>{b}</option>
                        ))}
                        {newRoomZone === 'Khu C' && ['C1', 'C2', 'C3', 'C4', 'C5', 'C6'].map(b => (
                          <option key={b} value={b}>{b}</option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="font-semibold uppercase text-slate-500">Loại phòng</label>
                      <select
                        value={newRoomType}
                        onChange={(e) => setNewRoomType(e.target.value as 'THEORY' | 'PRACTICE')}
                        className="w-full bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-semibold cursor-pointer"
                      >
                        <option value="THEORY">Lý thuyết</option>
                        <option value="PRACTICE">Thực hành máy tính</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 pt-1 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => {
                        setShowAddRoomForm(false);
                        setEditingRoomId(null);
                        setNewRoomName('');
                      }}
                      className="px-3 py-1.5 border border-slate-200 text-slate-500 rounded-lg cursor-pointer"
                    >
                      Bỏ qua
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-1.5 bg-blue-600 font-bold hover:bg-blue-700 text-white rounded-lg active:scale-95 transition-all text-xs cursor-pointer"
                    >
                      {editingRoomId ? 'Lưu thay đổi' : 'Lưu và Khởi tạo phòng'}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* Filter Toolbar for Rooms */}
            <div className="bg-white p-4 border border-slate-200 rounded-2xl shadow-sm flex flex-wrap gap-4 items-center">
              <span className="text-xs text-slate-500 font-bold uppercase tracking-wider">Bộ lọc danh mục:</span>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedZoneFilter('ALL')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${selectedZoneFilter === 'ALL' ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                >
                  Tất cả các khu
                </button>
                {['Khu A', 'Khu B', 'Khu C'].map(zone => (
                  <button
                    key={zone}
                    type="button"
                    onClick={() => setSelectedZoneFilter(zone)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${selectedZoneFilter === zone ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                  >
                    {zone}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 border-l border-slate-200 pl-4">
                <span className="text-xs text-slate-400 font-semibold text-slate-500">Trạng thái:</span>
                <select
                  value={selectedStatusFilter}
                  onChange={(e) => setSelectedStatusFilter(e.target.value)}
                  className="bg-white border border-slate-200 rounded-lg text-xs py-1 px-2.5 font-medium focus:ring-0 focus:outline-none cursor-pointer"
                >
                  <option value="ALL">Tất cả trạng thái</option>
                  <option value="ACTIVE">● Đang hoạt động / Sẵn sàng</option>
                  <option value="MAINTENANCE">● Đang tạm bảo trì (Tạm khóa)</option>
                </select>
              </div>
            </div>

            {/* GRID OF CLASSROOMS */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredRoomsList
                .map(room => {
                  const scheduledCount = classes.flatMap(c => c.lessonSessions || []).filter(s => s.room === room.id).length;
                  return (
                    <div
                      key={room.id}
                      className={`bg-white border rounded-2xl p-4 shadow-sm relative transition-all ${room.status === 'MAINTENANCE' ? 'border-amber-300 bg-amber-50/20' : 'border-slate-200'}`}
                    >
                      <div className="flex justify-between items-start">
                        <div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className={`inline-block text-[9px] font-black px-2 py-0.5 rounded-full uppercase ${room.type === 'PRACTICE' ? 'bg-blue-50 text-blue-700 border border-blue-200/50' : 'bg-purple-50 text-purple-700 border border-purple-200/50'}`}>
                              {room.type === 'PRACTICE' ? 'Thực hành máy' : 'Phòng Lý thuyết'}
                            </span>
                            {room.status === 'MAINTENANCE' && (
                              <span className="bg-red-550 text-red-750 font-black text-[9px] px-2 py-0.5 rounded-full uppercase border border-red-200 animate-pulse bg-red-100 flex items-center gap-0.5">
                                🔒 ĐÃ KHÓA
                              </span>
                            )}
                          </div>
                          <h4 className="font-extrabold text-slate-800 mt-2 text-sm leading-tight flex items-center gap-1.5">
                            <Database className="h-4 w-4 shrink-0 text-indigo-650" />
                            {room.name}
                          </h4>
                          <span className="text-[11px] font-mono font-bold text-slate-450 block mt-1">Mã: {room.id} • {room.zone} • Tòa {room.building}</span>
                        </div>

                        <div className="text-right">
                          <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold ${room.status === 'ACTIVE' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>
                            <span className={`h-1.5 w-1.5 rounded-full ${room.status === 'ACTIVE' ? 'bg-emerald-500' : 'bg-red-500'}`}></span>
                            {room.status === 'ACTIVE' ? 'Sẵn sàng' : 'Bảo trì'}
                          </span>
                        </div>
                      </div>

                      <div className="border-t border-slate-100 mt-4 pt-3 flex justify-between items-center gap-2">
                        <span className="text-[10px] text-slate-500 font-medium">Lịch học đã xếp: <strong className="text-slate-800 font-bold">{scheduledCount}</strong></span>
                        
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openRoomEdit(room)}
                            className="p-1 px-2 border border-blue-200 text-blue-700 bg-blue-50 hover:bg-blue-600 hover:text-white transition rounded-lg flex items-center gap-1 cursor-pointer text-[10px] font-bold"
                            title="Sửa thông tin phòng học"
                          >
                            <Edit className="h-3 w-3" />
                            Sửa
                          </button>

                          <button
                            type="button"
                            onClick={() => handleToggleRoomStatus(room)}
                            className={`p-1 px-2 border transition rounded-lg flex items-center gap-1 cursor-pointer text-[10px] font-bold ${room.status === 'ACTIVE' ? 'border-amber-250 text-amber-700 bg-amber-50/40 hover:bg-amber-50' : 'border-emerald-250 text-emerald-700 bg-emerald-50/40 hover:bg-emerald-50'}`}
                            title="Bấm để Chuyển đổi Khóa / Mở phòng học"
                          >
                            {room.status === 'ACTIVE' ? '🔒 Khóa phòng' : '🔓 Mở khóa'}
                          </button>

                          <button
                            type="button"
                            onClick={() => handleConfirmDeleteRoom(room.id)}
                            className="p-1 px-2 border border-slate-200 hover:border-red-200 text-slate-400 hover:text-red-700 transition rounded-lg hover:bg-red-50 flex items-center gap-1 cursor-pointer text-[10px]"
                            title="Xóa vĩnh viễn phòng này"
                          >
                            <Trash2 className="h-3 w-3" />
                            Xóa
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}

              {filteredRoomsList.length === 0 && (
                <div className="col-span-full bg-slate-50 border border-slate-200 border-dashed text-center p-12 rounded-3xl text-slate-400 font-medium whitespace-pre">
                  Không tìm thấy phòng học nào hoạt động phù hợp bộ lọc hiện thời!
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 6: GLOBAL REPORT CHUYÊN CẦN SYSTEM-WIDE (3 mục con ở thanh bên trái) */}
        {activeReportSubTab && (
          <SystemReportsSection
            activeReportTab={activeReportSubTab}
            students={students}
            classes={classes}
            courses={courses}
            departments={departments}
            adminClasses={adminClasses}
            attendanceRecords={attendanceRecords}
            faceRecognitionLogs={faceRecognitionLogs}
            triggerAlert={triggerAlert}
          />
        )}
      
      </div>

      {/* CUSTOM DIALOG CONFIRMATION MODAL */}
      {confirmDialog && confirmDialog.isOpen && (
        <div className="fixed inset-0 bg-slate-900/80 z-[70] flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-3xl p-6 max-w-sm w-full space-y-4 shadow-2xl text-slate-800">
            <h4 className="font-bold text-slate-900 text-sm border-b border-slate-100 pb-2 flex items-center gap-2">
              ⚠️ {confirmDialog.title}
            </h4>
            <div className="text-xs text-slate-500 leading-relaxed">
              {confirmDialog.message}
            </div>
            <div className="flex justify-end gap-2 text-xs pt-2">
              <button
                type="button"
                onClick={() => setConfirmDialog(null)}
                className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold rounded-xl transition cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                onClick={() => {
                  confirmDialog.onConfirm();
                  setConfirmDialog(null);
                }}
                className="px-3.5 py-2 bg-red-600 hover:bg-red-700 text-white font-bold rounded-xl transition cursor-pointer"
              >
                Chấp nhận
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CUSTOM ALERT DIALOG MODAL */}
      {alertDialog && alertDialog.isOpen && (
        <div className="fixed inset-0 bg-slate-900/80 z-[70] flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-3xl p-6 max-w-md w-full space-y-4 shadow-2xl text-slate-800">
            <h4 className="font-bold text-slate-900 text-sm border-b border-slate-100 pb-2 flex items-center gap-2">
              ℹ️ {alertDialog.title}
            </h4>
            <div className="text-xs text-slate-600 leading-relaxed whitespace-pre-line max-h-[60vh] overflow-y-auto">
              {alertDialog.message}
            </div>
            <div className="flex justify-end text-xs pt-2">
              <button
                type="button"
                onClick={() => {
                  const closeCb = alertDialog.onClose;
                  setAlertDialog(null);
                  closeCb?.();
                }}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl transition cursor-pointer"
              >
                Đồng ý
              </button>
            </div>
          </div>
        </div>
      )}

    </PortalSidebarLayout>
  );
}
