/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { 
  Users, User, Upload, CheckSquare, Clock, MapPin, Eye, EyeOff, Search, AlertCircle, 
  Settings, Check, X, ShieldAlert, Award, ChevronDown, ListFilter,
  Calendar, Key, Download, CheckCircle, Info, LogOut, Lock
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Teacher, Student, ClassSection, AttendanceRecord, PlayRoom, Course, Department } from '../types.ts';
import PortalSidebarLayout from './PortalSidebarLayout.tsx';
import AvatarImage from './AvatarImage.tsx';
import PasswordStrengthChecklist from './PasswordStrengthChecklist.tsx';
import { changeOwnPasswordRequest } from '../lib/serverApi.ts';
import { isAttendanceFinalized, getCheckInStatus, resolveAttendanceConclusion } from '../lib/attendanceFinal.ts';
import { getPasswordStrengthError, isStrongPassword } from '../lib/passwordStrength.ts';
import { formatTeacherNameWithTitle } from '../lib/accountLock.ts';
import {
  resolveRecoveryEmail,
  resolveSchoolEmail,
  resolveTeacherUsername,
  isSchoolEmail,
  isValidEmailFormat,
} from '../lib/emailUtils.ts';
import {
  useVnLocations,
  normalizeLegacyProvinceCode,
  resolveDistrictCodeInList,
  resolveWardCodeInList,
} from '../lib/vnLocations.ts';
import { normalizeAvatarUrl, compressAvatarFileToDataUrl } from '../lib/imageUrl.ts';
import {
  getPeriodsFromTimeSlot,
  getPeriodTimeRange,
  getSeasonForDate,
  getAttendanceWindowStatus,
} from '../lib/schedule.ts';
import {
  calculateLateMinutes,
  calculateLateDeduction,
  calculateAttendanceScore,
  SELF_CHECKIN_LOCK_AFTER_MINUTES,
} from '../lib/attendanceScoring.ts';
import { exportTableToExcel } from '../lib/excelExport.ts';
import { getClassSemesterParts } from '../lib/semester.ts';

export { getPeriodsFromTimeSlot, getPeriodTimeRange };

interface LecturerPortalProps {
  teacher: Teacher;
  classes: ClassSection[];
  departments?: Department[];
  courses?: Course[];
  rooms?: PlayRoom[];
  students: Student[];
  attendanceRecords: AttendanceRecord[];
  onUpdateAttendanceStatus: (recId: string, status: 'PRESENT' | 'ABSENT' | 'LATE', isExcused?: boolean, lateMinutes?: number) => void;
  onAddManualAttendance: (record: AttendanceRecord) => void;
  onUpdateTeacher?: (updated: Teacher) => void;
  onUpdateClass?: (updated: ClassSection) => void;
  onLogout: () => void;
}

export default function LecturerPortal({
  teacher,
  classes,
  departments = [],
  courses = [],
  rooms = [],
  students,
  attendanceRecords,
  onUpdateAttendanceStatus,
  onAddManualAttendance,
  onUpdateTeacher,
  onUpdateClass,
  onLogout
}: LecturerPortalProps) {
  // Navigation internal tab
  const [activeSubTab, setActiveSubTab] = useState<'dashboard' | 'history' | 'timetable' | 'profile'>('dashboard');

  // Zoomed snapshot image focus
  const [zoomedPhoto, setZoomedPhoto] = useState<string | null>(null);

  // Filter logs by class selection for quick dashboard
  const [selectedClassId, setSelectedClassId] = useState<string>(
    classes.filter(c => c.teacherId === teacher.id || (c.teacherIds || []).includes(teacher.id))[0]?.id || ''
  );
  
  // Detailed log state filters
  const [filterSubjectId, setFilterSubjectId] = useState('');
  const [filterClassId, setFilterClassId] = useState('');
  const [searchStudentTerm, setSearchStudentTerm] = useState('');

  // Find classes taught by this lecturer (primary or co-lecturer)
  const myClasses = classes.filter(c => c.teacherId === teacher.id || (c.teacherIds || []).includes(teacher.id));
  const activeClassDetails =
  classes.find(c => c.id === selectedClassId) ??
  myClasses[0] ??
  null;

  // Live clock tick (15s) to gate class table open time and trigger auto-finalization after endAt
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowTick(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);

  const nowDate = new Date(nowTick);
  const todayStrGlobal = nowDate.toISOString().split('T')[0];
  const todaySessionOfActiveClass = activeClassDetails?.lessonSessions?.find(s => s.date === todayStrGlobal) || null;
  const todayWindow = todaySessionOfActiveClass
    ? getAttendanceWindowStatus(todaySessionOfActiveClass.date, todaySessionOfActiveClass.timeSlot, nowDate)
    : null;
  const isTodaySessionFinalized = todaySessionOfActiveClass?.status === 'COMPLETED';
  const isClassSessionStarted = Boolean(todaySessionOfActiveClass && todayWindow && nowTick >= todayWindow.startAt.getTime());

  // Filter attendance logs matching the current lecturer's classes
  const lecturerClassIds = myClasses.map(c => c.id);
  // Nhật ký / thống kê chỉ tính các buổi đã CHỐT số liệu
  const myAttendanceRecords = attendanceRecords.filter(r => lecturerClassIds.includes(r.classSectionId) && isAttendanceFinalized(r));
  /*
  if (!activeClassDetails && myClasses.length === 0) {
  return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="bg-white p-8 rounded-2xl shadow-lg text-center">
        <h2 className="text-xl font-bold text-slate-800">
          Chưa được phân công giảng dạy
        </h2>
        <p className="text-slate-500 mt-2">
          Hiện tại cán bộ đào tạo chưa phân công lớp học phần cho giảng viên này.
        </p>

        <button
          onClick={onLogout}
          className="mt-4 px-4 py-2 bg-blue-600 text-white rounded-xl"
        >
          Đăng xuất
        </button>
      </div>
    </div>
  );
}
*/

 // Get student helper
  const getStudentInfo = (id: string) => {
    return students.find(s => s.id === id);
  };

  // Helper formatting dates in local Vietnamese style
  const formatDateTime = (isoString: string) => {
    const d = new Date(isoString);
    return `${d.toLocaleTimeString('vi-VN')} - ${d.toLocaleDateString('vi-VN')}`;
  };

  // End of class manual check-in checkboxes
  const [endClassChecked, setEndClassChecked] = useState<Record<string, boolean>>({});
  // Danh dau "co phep" cho tung sinh vien trong bang tong hop kiem duyet
  const [excusedMarkMap, setExcusedMarkMap] = useState<Record<string, boolean>>({});
  const [endClassSavingMsg, setEndClassSavingMsg] = useState('');
  // Bảng tổng hợp kiểm diện: lọc sinh viên chưa điểm danh đầu giờ + phóng to ảnh điểm danh khuôn mặt
  const [onlyNotCheckedIn, setOnlyNotCheckedIn] = useState(false);
  const [zoomPhoto, setZoomPhoto] = useState<{ url: string; name: string; id: string; time: string } | null>(null);
  const syncedClassKeyRef = useRef('');
  const autoFinalizedSessionKeysRef = useRef<Set<string>>(new Set());

  // Lecturer onboarding wizard local states
  const [wizStep, setWizStep] = useState<1 | 2>(teacher.needsPasswordReset ? 1 : 2);
  const [wizNewPass, setWizNewPass] = useState('');
  const [wizConfPass, setWizConfPass] = useState('');
  const [showWizNewPass, setShowWizNewPass] = useState(false);
  const [showWizConfPass, setShowWizConfPass] = useState(false);
  const [wizPassErr, setWizPassErr] = useState('');
  const [wizPhone, setWizPhone] = useState(teacher.phone || '');
  const [wizRecoveryEmail, setWizRecoveryEmail] = useState(() => resolveRecoveryEmail(teacher));
  const [wizProvince, setWizProvince] = useState(() => normalizeLegacyProvinceCode(teacher.province));
  const [wizCustomProvince, setWizCustomProvince] = useState('');
  const [wizDistrict, setWizDistrict] = useState(teacher.district || '');
  const [wizCustomDistrict, setWizCustomDistrict] = useState('');
  const [wizWard, setWizWard] = useState(teacher.ward || '');
  const [wizCustomWard, setWizCustomWard] = useState('');
  const [wizStreet, setWizStreet] = useState(teacher.streetDetail || '');
  const [wizProfileErr, setWizProfileErr] = useState('');

  // Form profile edits for Lecturer
  const schoolEmail = resolveSchoolEmail(teacher);
  const teacherUsername = resolveTeacherUsername(teacher, departments);
  const [phone, setPhone] = useState(teacher.phone || '');
  const [recoveryEmail, setRecoveryEmail] = useState(() => resolveRecoveryEmail(teacher));
  const [avatarUrl, setAvatarUrl] = useState(teacher.avatarUrl || '');
  const [avatarPreviewStatus, setAvatarPreviewStatus] = useState<'empty' | 'loading' | 'loaded' | 'error'>('empty');
  const [isUpdatingProfile, setIsUpdatingProfile] = useState(false);
  const [profileSuccessMsg, setProfileSuccessMsg] = useState('');
  const [profileErrorMsg, setProfileErrorMsg] = useState('');

  const [province, setProvince] = useState(() => normalizeLegacyProvinceCode(teacher.province));
  const [customProvince, setCustomProvince] = useState('');
  const [district, setDistrict] = useState(teacher.district || '');
  const [customDistrict, setCustomDistrict] = useState('');
  const [ward, setWard] = useState(teacher.ward || '');
  const [customWard, setCustomWard] = useState('');
  const [streetDetail, setStreetDetail] = useState(teacher.streetDetail || '');

  // Lecturer password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showProfilePass, setShowProfilePass] = useState(false);
  const [showProfileNewPass, setShowProfileNewPass] = useState(false);
  const [showProfileConfirmPass, setShowProfileConfirmPass] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [passwordSuccess, setPasswordSuccess] = useState('');

  const {
    provinces: wizProvinces,
    districts: wizDistricts,
    wards: wizWards,
  } = useVnLocations(wizProvince, wizDistrict);

  const {
    provinces,
    districts,
    wards,
  } = useVnLocations(province, district);

  useEffect(() => {
    const resolvedRecovery = resolveRecoveryEmail(teacher);
    setPhone(teacher.phone || '');
    setRecoveryEmail(resolvedRecovery);
    setAvatarUrl(teacher.avatarUrl || '');
    setStreetDetail(teacher.streetDetail || '');
    setWizPhone(teacher.phone || '');
    setWizRecoveryEmail(resolvedRecovery);
    setWizStreet(teacher.streetDetail || '');

    const normProv = normalizeLegacyProvinceCode(teacher.province);
    setProvince(normProv);
    setCustomProvince('');
    setDistrict(teacher.district || '');
    setCustomDistrict('');
    setWard(teacher.ward || '');
    setCustomWard('');

    setWizProvince(normProv);
    setWizCustomProvince('');
    setWizDistrict(teacher.district || '');
    setWizCustomDistrict('');
    setWizWard(teacher.ward || '');
    setWizCustomWard('');
  }, [teacher.id]);

  useEffect(() => {
    if (provinces.length === 0) return;
    if (province && province !== 'OTHER' && !provinces.some(p => p.code === province)) {
      setCustomProvince(province);
      setProvince('OTHER');
    }
    if (wizProvince && wizProvince !== 'OTHER' && !provinces.some(p => p.code === wizProvince)) {
      setWizCustomProvince(wizProvince);
      setWizProvince('OTHER');
    }
  }, [provinces]);

  useEffect(() => {
    if (districts.length === 0 || !district) return;
    const resolved = resolveDistrictCodeInList(teacher.province || province, district, districts);
    if (resolved.code !== district || resolved.custom) {
      setDistrict(resolved.code);
      setCustomDistrict(resolved.custom);
    }
  }, [districts]);

  useEffect(() => {
    if (wards.length === 0 || !ward) return;
    const resolved = resolveWardCodeInList(teacher.district || district, ward, wards);
    if (resolved.code !== ward || resolved.custom) {
      setWard(resolved.code);
      setCustomWard(resolved.custom);
    }
  }, [wards]);

  useEffect(() => {
    if (wizDistricts.length === 0 || !wizDistrict) return;
    const resolved = resolveDistrictCodeInList(teacher.province || wizProvince, wizDistrict, wizDistricts);
    if (resolved.code !== wizDistrict || resolved.custom) {
      setWizDistrict(resolved.code);
      setWizCustomDistrict(resolved.custom);
    }
  }, [wizDistricts]);

  useEffect(() => {
    if (wizWards.length === 0 || !wizWard) return;
    const resolved = resolveWardCodeInList(teacher.district || wizDistrict, wizWard, wizWards);
    if (resolved.code !== wizWard || resolved.custom) {
      setWizWard(resolved.code);
      setWizCustomWard(resolved.custom);
    }
  }, [wizWards]);

  // Synchronize end-of-class & excused states ONLY when switching class or day (never auto-check from check-in updates)
  useEffect(() => {
    if (!activeClassDetails) return;
    const classStudents = students.filter(s => (s.enrolledClassIds || []).includes(activeClassDetails.id));
    const initialChecked: Record<string, boolean> = {};
    const initialExcused: Record<string, boolean> = {};

    classStudents.forEach(stu => {
      const todayLogs = attendanceRecords.filter(r => r.studentId === stu.id && r.classSectionId === activeClassDetails.id);
      const todayRec = todayLogs.find(r => r.sessionDate === todayStrGlobal || new Date(r.timestamp).toISOString().split('T')[0] === todayStrGlobal);

      initialChecked[stu.id] = todayRec?.checkOutStatus === 'PRESENT';
      initialExcused[stu.id] = Boolean(todayRec?.status === 'ABSENT' && todayRec.isExcused);
    });

    setEndClassChecked(initialChecked);
    setExcusedMarkMap(initialExcused);
    syncedClassKeyRef.current = `${activeClassDetails.id}_${todayStrGlobal}`;
  }, [activeClassDetails?.id, todayStrGlobal]);

  const finalizeTodaySession = (isAuto = false) => {
    if (!activeClassDetails) return;
    if (isTodaySessionFinalized) return;
    setEndClassSavingMsg(
      isAuto
        ? 'Đã hết giờ học — hệ thống tự động chốt số liệu buổi học...'
        : 'Đang xử lý chốt danh sách điểm danh cuối giờ...'
    );

    const classStudents = students.filter(s => (s.enrolledClassIds || []).includes(activeClassDetails.id));
    const todayStr = new Date().toISOString().split('T')[0];
    const todaySession = activeClassDetails.lessonSessions?.find(s => s.date === todayStr);
    const currentCheckedSnapshot = { ...endClassChecked };

    classStudents.forEach(stu => {
      if (stu.isLocked) return;

      const isChecked = Boolean(currentCheckedSnapshot[stu.id]);
      const checkOutStatus: 'PRESENT' | 'ABSENT' = isChecked ? 'PRESENT' : 'ABSENT';
      const todayLogs = attendanceRecords.filter(r => r.studentId === stu.id && r.classSectionId === activeClassDetails.id);
      const todayRec = todayLogs.find(r => r.sessionDate === todayStr || new Date(r.timestamp).toISOString().split('T')[0] === todayStr);

      const checkIn = getCheckInStatus(todayRec);
      const checkInExcused = Boolean(todayRec && checkIn === 'ABSENT' && todayRec.isExcused);
      const result = resolveAttendanceConclusion(checkIn, checkInExcused, isChecked);

      if (todayRec) {
        onAddManualAttendance({
          ...todayRec,
          status: result.status,
          isExcused: result.status === 'ABSENT' ? result.isExcused : undefined,
          lateMinutes: result.status === 'LATE' ? (todayRec.lateMinutes ?? 0) : undefined,
          checkInStatus: checkIn ?? 'ABSENT',
          checkOutStatus,
          sessionDate: todayStr,
          finalized: true,
        });
      } else {
        onAddManualAttendance({
          id: `ATT_END_ABS_${Date.now().toString().slice(-4)}_${stu.id}`,
          studentId: stu.id,
          classSectionId: activeClassDetails.id,
          timestamp: new Date().toISOString(),
          status: 'ABSENT',
          isExcused: false,
          checkInStatus: 'ABSENT',
          checkOutStatus,
          verifiedMethod: 'MANUAL_LECTURER',
          latitude: 0,
          longitude: 0,
          distanceMetres: 0,
          photoCaptured: '',
          sessionDate: todayStr,
          finalized: true,
        });
      }
    });

    if (todaySession && onUpdateClass) {
      const updatedSessions = (activeClassDetails.lessonSessions || []).map(s =>
        s.id === todaySession.id ? { ...s, status: 'COMPLETED' as const } : s
      );
      onUpdateClass({ ...activeClassDetails, lessonSessions: updatedSessions });
    }

    setEndClassChecked(currentCheckedSnapshot);
    setTimeout(() => {
      setEndClassSavingMsg(
        isAuto
          ? 'Đã hết giờ học — hệ thống đã tự động chốt số liệu và khóa bảng kiểm diện!'
          : 'Đã chốt số liệu cuối buổi học thành công! Bảng tổng hợp đã được khóa.'
      );
      setTimeout(() => setEndClassSavingMsg(''), 4000);
    }, 300);
  };

  // Auto-finalize session once class end time passes if lecturer hasn't clicked finalize
  useEffect(() => {
    if (!activeClassDetails || !todaySessionOfActiveClass) return;
    if (todaySessionOfActiveClass.status === 'COMPLETED') return;
    if (!todayWindow || nowTick < todayWindow.endAt.getTime()) return;
    if (syncedClassKeyRef.current !== `${activeClassDetails.id}_${todayStrGlobal}`) return;

    const sessionKey = `${activeClassDetails.id}_${todaySessionOfActiveClass.id}`;
    if (autoFinalizedSessionKeysRef.current.has(sessionKey)) return;
    autoFinalizedSessionKeysRef.current.add(sessionKey);
    finalizeTodaySession(true);
  }, [activeClassDetails?.id, todaySessionOfActiveClass?.id, todaySessionOfActiveClass?.status, nowTick]);

  // INTERCEPT: FIRST TIME LOGIN PASSWORD RESET & PROFILE SETUP WIZARD FOR LECTURERS
  // Lý lịch cá nhân BẮT BUỘC khi kích hoạt. Khi admin chỉ đặt lại mật khẩu cho người đã có lý lịch
  // -> chỉ cần đặt lại mật khẩu + Gmail (không hiện bước lý lịch).
  const profileIncomplete = !(teacher.phone || '').trim() || !(teacher.address || '').trim();
  const mustSetupProfile = Boolean(teacher.needsProfileSetup || (teacher.needsPasswordReset && profileIncomplete));
  if (teacher.needsPasswordReset || teacher.needsProfileSetup) {
    const handleWizPassSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      setWizPassErr('');
      const cleanRecovery = wizRecoveryEmail.trim();
      if (!cleanRecovery) {
        setWizPassErr('Vui lòng nhập Gmail khôi phục mật khẩu.');
        return;
      }
      if (!isValidEmailFormat(cleanRecovery)) {
        setWizPassErr('Gmail khôi phục mật khẩu không đúng định dạng (VD: giangvien@gmail.com).');
        return;
      }
      if (isSchoolEmail(cleanRecovery)) {
        setWizPassErr('Gmail khôi phục mật khẩu phải là email cá nhân, không trùng email trường (@hpuni.edu.vn).');
        return;
      }
      const strengthErr = getPasswordStrengthError(wizNewPass);
      if (strengthErr) {
        setWizPassErr(strengthErr);
        return;
      }
      if (wizNewPass === 'password') {
        setWizPassErr('Mật khẩu mới không được trùng với mật khẩu mặc định/hiện tại.');
        return;
      }
      if (wizNewPass !== wizConfPass) {
        setWizPassErr('Mật khẩu xác nhận không trùng khớp.');
        return;
      }

      const res = await changeOwnPasswordRequest({ newPassword: wizNewPass, recoveryEmail: cleanRecovery });
      if (!res.ok) {
        setWizPassErr(res.message || 'Không lưu được mật khẩu mới. Vui lòng thử lại.');
        return;
      }

      setRecoveryEmail(cleanRecovery);
      if (onUpdateTeacher) {
        onUpdateTeacher({
          ...teacher,
          email: schoolEmail,
          recoveryEmail: cleanRecovery,
          needsPasswordReset: false,
          needsProfileSetup: mustSetupProfile
        });
      }

      if (mustSetupProfile) {
        setWizStep(2);
      }
    };

    const handleWizProfileSubmit = (e: React.FormEvent) => {
      e.preventDefault();
      setWizProfileErr('');

      const cleanPhone = wizPhone.trim();
      const provValue = wizProvince === 'OTHER' ? wizCustomProvince.trim() : wizProvince;
      const distValue = wizDistrict === 'OTHER_DIST' ? wizCustomDistrict.trim() : wizDistrict;
      const wardValue = wizWard === 'OTHER_WARD' ? wizCustomWard.trim() : wizWard;
      const cleanStreet = wizStreet.trim();

      if (!cleanPhone) {
        setWizProfileErr('Vui lòng nhập số điện thoại liên hệ.');
        return;
      }
      if (!provValue) {
        setWizProfileErr('Vui lòng chọn hoặc nhập Tỉnh / Thành phố.');
        return;
      }
      if (!distValue) {
        setWizProfileErr('Vui lòng chọn hoặc nhập Quận / Huyện.');
        return;
      }
      if (!wardValue) {
        setWizProfileErr('Vui lòng chọn hoặc nhập Phường / Xã.');
        return;
      }
      if (!cleanStreet) {
        setWizProfileErr('Vui lòng nhập địa chỉ cụ thể (số nhà, đường/thôn/xóm).');
        return;
      }

      const provName = wizProvince === 'OTHER' ? wizCustomProvince.trim() : (wizProvinces.find(p => p.code === wizProvince)?.name || wizProvince);
      const distName = wizDistrict === 'OTHER_DIST' ? wizCustomDistrict.trim() : (wizDistricts.find(d => d.code === wizDistrict)?.name || wizDistrict);
      const wardName = wizWard === 'OTHER_WARD' ? wizCustomWard.trim() : (wizWards.find(w => w.code === wizWard)?.name || wizWard);
      const combinedAddress = [cleanStreet, wardName, distName, provName].filter(Boolean).join(', ');

      if (onUpdateTeacher) {
        onUpdateTeacher({
          ...teacher,
          email: schoolEmail,
          phone: cleanPhone,
          address: combinedAddress,
          province: provValue,
          district: distValue,
          ward: wardValue,
          streetDetail: cleanStreet,
          needsProfileSetup: false
        });
      }

      setPhone(cleanPhone);
      setProvince(wizProvince);
      setCustomProvince(wizProvince === 'OTHER' ? wizCustomProvince.trim() : '');
      setDistrict(wizDistrict);
      setCustomDistrict(wizDistrict === 'OTHER_DIST' ? wizCustomDistrict.trim() : '');
      setWard(wizWard);
      setCustomWard(wizWard === 'OTHER_WARD' ? wizCustomWard.trim() : '');
      setStreetDetail(cleanStreet);
    };

    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center p-4 md:p-8 font-sans">
        <div className="max-w-2xl w-full bg-slate-950 border border-slate-800 rounded-3xl p-6 md:p-8 shadow-2xl space-y-6 relative overflow-hidden">
          {/* Top aesthetic neon bar */}
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-80 h-1 bg-gradient-to-r from-teal-500 via-indigo-600 to-amber-400 blur-md opacity-80" />

          <div className="text-center">
            <span className="bg-teal-900/45 text-teal-400 border border-teal-800/60 text-[10px] px-3 py-1 rounded-full font-extrabold uppercase tracking-widest font-mono">
              eHPUni Lecturer Vault
            </span>
            <h2 className="text-xl md:text-2xl font-black text-white mt-3 tracking-tight uppercase">
              KÍCH HOẠT TÀI KHOẢN GIẢNG VIÊN
            </h2>
            <p className="text-slate-400 text-xs mt-1">
              Hệ thống phát hiện tài khoản đăng nhập lần đầu tiên hoặc vừa được khôi phục mật khẩu mặc định. Vui lòng đặt mật khẩu mới và Gmail khôi phục mật khẩu.
            </p>
          </div>

          {/* Stepper Display */}
          <div className="flex items-center justify-center gap-2 md:gap-4 pb-2">
            <div className={`flex items-center gap-2 ${wizStep === 1 ? 'text-teal-400' : 'text-emerald-500'}`}>
              <span className={`h-6 w-6 rounded-full flex items-center justify-center text-xs font-bold ${wizStep === 1 ? 'bg-teal-600 text-white' : 'bg-emerald-600 text-white'}`}>
                {wizStep === 2 || !teacher.needsPasswordReset ? <Check className="h-3.5 w-3.5" /> : '1'}
              </span>
              <span className="text-[11px] font-bold">Đặt mật khẩu &amp; Gmail</span>
            </div>
            
            <div className="h-0.5 w-8 bg-slate-800" />

            <div className={`flex items-center gap-2 ${wizStep === 2 ? 'text-teal-400' : 'text-slate-500'}`}>
              <span className={`h-6 w-6 rounded-full flex items-center justify-center text-xs font-bold ${wizStep === 2 ? 'bg-teal-600 text-white' : 'bg-slate-800 text-slate-400'}`}>
                2
              </span>
              <span className="text-[11px] font-bold">Lý lịch cá nhân</span>
            </div>
          </div>

          {/* STEP 1: PASSWORD SETTINGS + RECOVERY GMAIL */}
          {wizStep === 1 && teacher.needsPasswordReset ? (
            <form onSubmit={handleWizPassSubmit} noValidate className="space-y-4">
              <div className="md:p-4 bg-slate-900/60 border border-slate-800/60 rounded-2xl p-3 text-slate-300 text-[11px] flex gap-2.5 items-start">
                <ShieldAlert className="h-5 w-5 shrink-0 text-teal-500 mt-0.5" />
                <div>
                  <div className="font-bold text-slate-100">Đặt mật khẩu mới &amp; Gmail khôi phục mật khẩu</div>
                  <p className="text-slate-400 mt-0.5">Mật khẩu mới phải là mật khẩu mạnh (tối thiểu 8 ký tự, gồm chữ hoa, chữ thường, chữ số và ký tự đặc biệt) và điền Gmail cá nhân bắt buộc để phục vụ khôi phục mật khẩu.</p>
                </div>
              </div>

              {wizPassErr && (
                <div className="bg-red-950/40 border border-red-900 text-red-300 p-3 rounded-xl text-xs flex items-center gap-2">
                  <span className="h-1.5 w-1.5 rounded-full bg-red-500"></span>
                  {wizPassErr}
                </div>
              )}

              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="space-y-1">
                    <label className="font-bold text-slate-400 block uppercase tracking-wider text-[10px]">
                      Email trường cấp (Mặc định theo họ tên)
                    </label>
                    <input
                      type="email"
                      readOnly
                      disabled
                      value={schoolEmail || 'Chưa cấp'}
                      className="w-full bg-slate-900/50 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-slate-400 font-mono cursor-not-allowed"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-bold text-slate-400 block uppercase tracking-wider text-[10px]">
                      Gmail khôi phục mật khẩu <span className="text-rose-400">*</span>
                    </label>
                    <input
                      type="email"
                      required
                      placeholder="giangvien@gmail.com..."
                      value={wizRecoveryEmail}
                      onChange={(e) => setWizRecoveryEmail(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                    />
                  </div>
                </div>

                <div className="space-y-1 text-xs">
                  <label className="font-bold text-slate-400 block uppercase tracking-wider text-[10px]">Nhập Mật khẩu bảo mật mới <span className="text-rose-400">*</span></label>
                  <div className="relative">
                    <input
                      type={showWizNewPass ? 'text' : 'password'}
                      required
                      placeholder="VD: Hpu@2026..."
                      value={wizNewPass}
                      onChange={(e) => setWizNewPass(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-800 rounded-xl pl-3.5 pr-10 py-2.5 text-xs text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowWizNewPass(v => !v)}
                      aria-label={showWizNewPass ? 'Ẩn mật khẩu mới' : 'Hiện mật khẩu mới'}
                      className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-200 cursor-pointer"
                    >
                      {showWizNewPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  <PasswordStrengthChecklist password={wizNewPass} variant="dark" />
                </div>

                <div className="space-y-1 text-xs">
                  <label className="font-bold text-slate-400 block uppercase tracking-wider text-[10px]">Xác nhận Mật khẩu mới <span className="text-rose-400">*</span></label>
                  <div className="relative">
                    <input
                      type={showWizConfPass ? 'text' : 'password'}
                      required
                      placeholder="Xác thực khớp với mật khẩu mới vừa nhập..."
                      value={wizConfPass}
                      onChange={(e) => setWizConfPass(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-800 rounded-xl pl-3.5 pr-10 py-2.5 text-xs text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowWizConfPass(v => !v)}
                      aria-label={showWizConfPass ? 'Ẩn xác nhận mật khẩu' : 'Hiện xác nhận mật khẩu'}
                      className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-200 cursor-pointer"
                    >
                      {showWizConfPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  {wizConfPass && wizNewPass !== wizConfPass && (
                    <p className="text-[11px] text-rose-400 font-semibold mt-1">
                      Mật khẩu xác nhận không trùng khớp với mật khẩu mới.
                    </p>
                  )}
                </div>
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={!isStrongPassword(wizNewPass) || wizNewPass !== wizConfPass}
                  className="w-full py-3 bg-teal-600 hover:bg-teal-500 text-white font-bold rounded-xl text-xs shadow-md shadow-teal-900/20 active:scale-95 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-teal-600 disabled:active:scale-100"
                >
                  {teacher.needsProfileSetup ? 'Tiếp tục bước kế tiếp' : 'Hoàn Tất Kích Hoạt Tài Khoản'}
                </button>
              </div>
            </form>
          ) : (
            /* STEP 2: PROFILE SETUP */
            <form onSubmit={handleWizProfileSubmit} noValidate className="space-y-4 text-xs text-slate-300">
              <div className="bg-slate-900/60 p-4 border border-slate-800/60 rounded-2xl space-y-1">
                <h3 className="font-bold text-slate-200">Khai báo hồ sơ lý lịch Giảng Viên</h3>
                <p className="text-slate-400 text-[11px]">Vui lòng điền số điện thoại và địa chỉ liên hệ trước khi bấm Hoàn Tất Khai Báo (bắt buộc).</p>
              </div>

              {wizProfileErr && (
                <div className="bg-red-950/50 border border-red-800 text-red-300 p-3.5 rounded-xl flex items-center gap-2 text-[11px]">
                  <AlertCircle className="h-4 w-4 shrink-0 text-red-500" />
                  {wizProfileErr}
                </div>
              )}

              <div className="space-y-1">
                <label className="font-bold text-slate-400 block uppercase text-[10px]">
                  Số điện thoại giảng dạy <span className="text-rose-400">*</span>
                </label>
                <input
                  type="tel"
                  required
                  placeholder="Nhập số điện thoại di động cá nhân..."
                  value={wizPhone}
                  onChange={(e) => setWizPhone(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>

              <div className="space-y-3 border-t border-slate-800/80 pt-3.5">
                <h4 className="font-bold text-slate-300 uppercase tracking-wide text-[10px]">Địa chỉ liên hệ (Cấu trúc phân cấp)</h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <label className="text-slate-400 font-semibold block text-[10px]">
                      Tỉnh / Thành phố <span className="text-rose-400">*</span>
                    </label>
                    <select
                      required
                      value={wizProvince}
                      onChange={(e) => {
                        setWizProvince(e.target.value);
                        setWizDistrict('');
                        setWizWard('');
                        setWizCustomProvince('');
                        setWizCustomDistrict('');
                        setWizCustomWard('');
                      }}
                      className="w-full bg-slate-900 border border-slate-800 rounded-xl px-2.5 py-2 text-xs text-slate-200 focus:outline-none focus:ring-2 focus:ring-teal-500 cursor-pointer"
                    >
                      <option value="">-- Chọn Tỉnh / Thành --</option>
                      {wizProvinces.map(p => (
                        <option key={p.code} value={p.code}>{p.name}</option>
                      ))}
                    </select>
                    {wizProvince === 'OTHER' && (
                      <input
                        type="text"
                        placeholder="Nhập tên Tỉnh/Thành..."
                        value={wizCustomProvince}
                        onChange={(e) => setWizCustomProvince(e.target.value)}
                        className="mt-1 w-full bg-slate-900 border border-slate-800 rounded-xl px-2.5 py-1.5 text-xs text-white focus:ring-2 focus:ring-teal-500 focus:outline-none"
                      />
                    )}
                  </div>

                  <div className="space-y-1">
                    <label className="text-slate-400 font-semibold block text-[10px]">
                      Quận / Huyện <span className="text-rose-400">*</span>
                    </label>
                    <select
                      required
                      disabled={!wizProvince}
                      value={wizDistrict}
                      onChange={(e) => {
                        setWizDistrict(e.target.value);
                        setWizWard('');
                        setWizCustomDistrict('');
                        setWizCustomWard('');
                      }}
                      className="w-full bg-slate-900 border border-slate-800 rounded-xl px-2.5 py-2 text-xs text-slate-200 focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <option value="">-- Chọn Quận / Huyện --</option>
                      {wizDistricts.map(d => (
                        <option key={d.code} value={d.code}>{d.name}</option>
                      ))}
                    </select>
                    {wizDistrict === 'OTHER_DIST' && (
                      <input
                        type="text"
                        placeholder="Nhập tên Quận/Huyện..."
                        value={wizCustomDistrict}
                        onChange={(e) => setWizCustomDistrict(e.target.value)}
                        className="mt-1 w-full bg-slate-900 border border-slate-800 rounded-xl px-2.5 py-1.5 text-xs text-white focus:ring-2 focus:ring-teal-500 focus:outline-none"
                      />
                    )}
                  </div>

                  <div className="space-y-1">
                    <label className="text-slate-400 font-semibold block text-[10px]">
                      Phường / Xã <span className="text-rose-400">*</span>
                    </label>
                    <select
                      required
                      disabled={!wizDistrict}
                      value={wizWard}
                      onChange={(e) => {
                        setWizWard(e.target.value);
                        setWizCustomWard('');
                      }}
                      className="w-full bg-slate-900 border border-slate-800 rounded-xl px-2.5 py-2 text-xs text-slate-200 focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <option value="">-- Chọn Phường / Xã --</option>
                      {wizWards.map(w => (
                        <option key={w.code} value={w.code}>{w.name}</option>
                      ))}
                    </select>
                    {wizWard === 'OTHER_WARD' && (
                      <input
                        type="text"
                        placeholder="Nhập tên Phường/Xã..."
                        value={wizCustomWard}
                        onChange={(e) => setWizCustomWard(e.target.value)}
                        className="mt-1 w-full bg-slate-900 border border-slate-800 rounded-xl px-2.5 py-1.5 text-xs text-white focus:ring-2 focus:ring-teal-500 focus:outline-none"
                      />
                    )}
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-slate-400 font-semibold block text-[10px]">
                    Địa chỉ cụ thể <span className="text-rose-400">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ví dụ: Số 171 Phan Đăng Lưu"
                    value={wizStreet}
                    onChange={(e) => setWizStreet(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 pt-4 border-t border-slate-900">
                <button
                  type="submit"
                  className="py-2.5 bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold rounded-xl shadow-md cursor-pointer transition active:scale-95 text-center"
                >
                  Hoàn Tất Khai Báo
                </button>
              </div>
            </form>
          )}

          <div className="text-center pt-2">
            <button
              type="button"
              onClick={onLogout}
              className="text-slate-500 hover:text-white transition flex items-center justify-center gap-1.5 mx-auto text-[10px] font-bold uppercase tracking-wider cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
              Đăng xuất tài khoản
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleUpdateLecturerInfo = (e: React.FormEvent) => {
    e.preventDefault();
    setProfileSuccessMsg('');
    setProfileErrorMsg('');

    const cleanRecovery = recoveryEmail.trim();
    if (cleanRecovery && !isValidEmailFormat(cleanRecovery)) {
      setProfileErrorMsg('Gmail khôi phục mật khẩu không đúng định dạng.');
      return;
    }
    if (cleanRecovery && isSchoolEmail(cleanRecovery)) {
      setProfileErrorMsg('Gmail khôi phục mật khẩu phải là email cá nhân, không trùng email trường (@hpuni.edu.vn).');
      return;
    }

    const rawAvatar = avatarUrl.trim();
    const normalizedAvatar = normalizeAvatarUrl(rawAvatar);
    if (rawAvatar && !normalizedAvatar) {
      setProfileErrorMsg('Link ảnh thẻ không hợp lệ. Vui lòng dán URL ảnh bắt đầu bằng https:// hoặc tải ảnh trực tiếp.');
      return;
    }

    setIsUpdatingProfile(true);
    setTimeout(() => {
      const provValue = province === 'OTHER' ? customProvince.trim() : province;
      const distValue = district === 'OTHER_DIST' ? customDistrict.trim() : district;
      const wardValue = ward === 'OTHER_WARD' ? customWard.trim() : ward;

      const provName = province === 'OTHER' ? customProvince.trim() : (provinces.find(p => p.code === province)?.name || province);
      const distName = district === 'OTHER_DIST' ? customDistrict.trim() : (districts.find(d => d.code === district)?.name || district);
      const wardName = ward === 'OTHER_WARD' ? customWard.trim() : (wards.find(w => w.code === ward)?.name || ward);
      const constructedAddress = [streetDetail.trim(), wardName, distName, provName].filter(Boolean).join(', ');

      setAvatarUrl(normalizedAvatar);
      if (onUpdateTeacher) {
        onUpdateTeacher({
          ...teacher,
          email: schoolEmail,
          recoveryEmail: cleanRecovery || undefined,
          phone: phone.trim(),
          avatarUrl: normalizedAvatar,
          province: provValue,
          district: distValue,
          ward: wardValue,
          streetDetail: streetDetail.trim(),
          address: constructedAddress
        });
      }
      setIsUpdatingProfile(false);
      setProfileSuccessMsg('Cập nhật thông tin giảng viên thành công!');
      setTimeout(() => setProfileSuccessMsg(''), 3000);
    }, 500);
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError('');
    setPasswordSuccess('');

    if (!currentPassword || !newPassword || !confirmPassword) {
      setPasswordError('Vui lòng nhập đầy đủ các trường yêu cầu.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setPasswordError('Xác nhận mật khẩu mới không khớp.');
      return;
    }

    const strengthErr = getPasswordStrengthError(newPassword);
    if (strengthErr) {
      setPasswordError(strengthErr);
      return;
    }

    setIsUpdatingProfile(true);
    // Máy chủ kiểm tra mật khẩu hiện tại và lưu mật khẩu mới
    const res = await changeOwnPasswordRequest({ currentPassword, newPassword });
    setIsUpdatingProfile(false);
    if (!res.ok) {
      setPasswordError(res.message || 'Đổi mật khẩu thất bại. Vui lòng thử lại.');
      return;
    }
    setPasswordSuccess('Đổi mật khẩu tài khoản thành công!');
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
  };

  // EXPORT TO REAL XLSX WITH TITLE & AUTO ROW HEIGHT
  const handleExportExcel = async () => {
    const expLogs = myAttendanceRecords
      .filter(rec => {
        const cls = classes.find(c => c.id === rec.classSectionId);
        const studentObj = getStudentInfo(rec.studentId);
        const q = searchStudentTerm.trim().toLowerCase();

        const matchSubject = !filterSubjectId || (cls && cls.courseId === filterSubjectId);
        const matchClass = !filterClassId || rec.classSectionId === filterClassId;
        const matchSearch =
          !q ||
          (studentObj &&
            (studentObj.name.toLowerCase().includes(q) ||
              studentObj.id.toLowerCase().includes(q) ||
              (studentObj.classId || '').toLowerCase().includes(q))) ||
          (cls && (cls.name.toLowerCase().includes(q) || cls.id.toLowerCase().includes(q)));

        return matchSubject && matchClass && matchSearch;
      })
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

    const teacherDisplay = formatTeacherNameWithTitle(teacher.name, teacher.degree) || teacher.name;

    await exportTableToExcel({
      fileName: `NhatKy_DiemDanh_${teacher.id}_${new Date().toISOString().split('T')[0]}`,
      sheetName: 'NhatKy_DiemDanh',
      title: 'NHẬT KÝ ĐIỂM DANH CHI TIẾT - ĐẠI HỌC HẢI PHÒNG (eHPUni)',
      subtitle: `Giảng viên: ${teacherDisplay} (${teacher.id}) · Số bản ghi: ${expLogs.length}`,
      columns: [
        { header: 'STT', key: 'stt', align: 'center', minWidth: 8, maxWidth: 10 },
        { header: 'Mã Sinh viên', key: 'studentId', align: 'center', minWidth: 14, maxWidth: 18 },
        { header: 'Họ và Tên', key: 'studentName', align: 'left', minWidth: 22, maxWidth: 32 },
        { header: 'Lớp học phần', key: 'classSection', align: 'left', minWidth: 24, maxWidth: 36 },
        { header: 'Học kỳ', key: 'term', align: 'center', minWidth: 12, maxWidth: 16 },
        { header: 'Năm học', key: 'academicYear', align: 'center', minWidth: 14, maxWidth: 18 },
        { header: 'Ngày điểm danh', key: 'sessionDate', align: 'center', minWidth: 15, maxWidth: 18 },
        { header: 'Giờ vào lớp', key: 'timeIn', align: 'center', minWidth: 13, maxWidth: 16 },
        { header: 'Phương thức xác minh', key: 'method', align: 'left', minWidth: 24, maxWidth: 30 },
        { header: 'Trạng thái', key: 'status', align: 'center', minWidth: 16, maxWidth: 22 },
        { header: 'Muộn (Phút)', key: 'lateMinutes', align: 'center', minWidth: 13, maxWidth: 15 },
        { header: 'Vắng có phép', key: 'isExcused', align: 'center', minWidth: 14, maxWidth: 18 },
      ],
      rows: expLogs.map((rec, idx) => {
        const studentObj = getStudentInfo(rec.studentId);
        const cls = classes.find(c => c.id === rec.classSectionId);
        const semParts = cls ? getClassSemesterParts(cls) : { term: '', academicYear: '' };
        const statusVN = rec.status === 'PRESENT' ? 'Có mặt' : rec.status === 'LATE' ? 'Đi muộn' : 'Vắng mặt';
        const methodVN = rec.verifiedMethod === 'FACIAL_LIVENESS' ? 'Nhận dạng khuôn mặt FaceID' : 'Giảng viên duyệt tay';
        return {
          stt: idx + 1,
          studentId: rec.studentId,
          studentName: studentObj ? studentObj.name : 'Chưa cập nhật',
          classSection: cls ? `${cls.name} (${cls.id})` : rec.classSectionId,
          term: semParts.term || '—',
          academicYear: semParts.academicYear || '—',
          sessionDate: rec.sessionDate || new Date(rec.timestamp).toLocaleDateString('vi-VN'),
          timeIn: new Date(rec.timestamp).toLocaleTimeString('vi-VN'),
          method: methodVN,
          status: statusVN,
          lateMinutes: rec.status === 'LATE' ? (rec.lateMinutes || 0) : 0,
          isExcused: rec.status === 'ABSENT' ? (rec.isExcused ? 'Có phép' : 'Không phép') : '—',
        };
      }),
    });
  };

  return (
    <PortalSidebarLayout
      portalTitle="Cổng thông tin Giảng viên"
      portalSubtitle="Quản lý Lớp học & Chuyên cần"
      roleLabel="Giảng viên eHPUni"
      accentTheme="teal"
      userName={formatTeacherNameWithTitle(teacher.name, teacher.degree) || teacher.name}
      userMeta={teacher.department}
      userAvatarUrl={teacher.avatarUrl}
      userFallbackIcon={<Users className="h-4 w-4" />}
      navItems={[
        { id: 'dashboard', label: 'Tổng quan lớp & Điểm danh', icon: <Users className="h-4 w-4" /> },
        { id: 'history', label: 'Nhật ký điểm danh chi tiết', icon: <Clock className="h-4 w-4" /> },
        { id: 'timetable', label: 'Lịch dạy tuần', icon: <Calendar className="h-4 w-4" /> },
        { id: 'profile', label: 'Thông tin cá nhân', icon: <Settings className="h-4 w-4" /> },
      ]}
      activeTab={activeSubTab}
      onSelectTab={(tabId) => setActiveSubTab(tabId as 'dashboard' | 'history' | 'timetable' | 'profile')}
      onLogout={onLogout}
    >
      <div className="space-y-6">
        
        {/* TAB 1: DASHBOARD & ACTIVE SELECTION LOGGING */}
        {activeSubTab === 'dashboard' && (
          <div className="space-y-6">
            
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm flex items-center justify-between">
                <div>
                  <span className="text-slate-400 text-xs block font-semibold uppercase">Lớp giảng dạy</span>
                  <span className="text-2xl font-black text-teal-700 font-mono mt-1 inline-block">{myClasses.length} lớp học</span>
                  <p className="text-slate-500 text-[10px] mt-0.5">Sinh viên đang hoạt động kì học này</p>
                </div>
                <div className="p-3 bg-teal-50 rounded-xl text-teal-600">
                  <CheckSquare className="h-6 w-6" />
                </div>
              </div>

              <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm flex items-center justify-between">
                <div>
                  <span className="text-slate-400 text-xs block font-semibold uppercase">Tổng lượt điểm danh</span>
                  <span className="text-2xl font-black text-blue-700 font-mono mt-1 inline-block">{myAttendanceRecords.length} lượt</span>
                  <p className="text-slate-400 text-[10px] mt-0.5">Bao gồm xác thực camera &amp; phê duyệt tay</p>
                </div>
                <div className="p-3 bg-blue-50 rounded-xl text-blue-600">
                  <Users className="h-6 w-6" />
                </div>
              </div>

              <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm flex items-center justify-between col-span-1 md:col-span-1">
                <div>
                  <span className="text-slate-400 text-xs block font-semibold uppercase">Chế độ ghi nhận</span>
                  <span className="text-sm font-bold text-emerald-700 font-sans mt-2 inline-block flex items-center gap-1.5">
                    Đồng bộ trực tiếp GPS &amp; FaceID
                  </span>
                  <p className="text-slate-400 text-[10px] mt-0.5">Phạm vi định vị trường học &le; 500 mét</p>
                </div>
                <div className="p-3 bg-emerald-50 rounded-xl text-emerald-600">
                  <MapPin className="h-6 w-6" />
                </div>
              </div>
            </div>

            {/* Main Action area */}
            {/* Main Action area in single column full-width for neatness */}
            <div className="w-full space-y-6">
              
              {/* Class selector */}
              <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                  <div>
                    <h3 className="font-bold text-slate-900 text-lg">Chọn học phần lớp đang giảng dạy</h3>
                    <p className="text-xs text-slate-500">Giảng viên được phân công giảng dạy cho nhiều lớp không trùng tiết trùng ngày</p>
                  </div>

                  <div className="flex items-center gap-2 w-full sm:w-auto">
                    <ListFilter className="h-4 w-4 text-slate-400" />
                    <select
                      value={selectedClassId}
                      onChange={(e) => setSelectedClassId(e.target.value)}
                      className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-semibold focus:outline-none cursor-pointer"
                    >
                      {myClasses.map((cl) => (
                        <option key={cl.id} value={cl.id}>{cl.name} ({cl.id})</option>
                      ))}
                    </select>
                  </div>
                </div>

                {activeClassDetails && (
                  <div className="bg-slate-50 rounded-xl border border-slate-200/50 p-4 grid grid-cols-2 md:grid-cols-5 gap-4 text-xs font-sans">
                    <div>
                      <span className="text-slate-400 block font-semibold text-[10px] uppercase">Lớp học phần:</span>
                      <strong className="text-slate-800 text-sm block leading-snug">{activeClassDetails.name}</strong>
                      <span className="font-mono text-slate-500 text-[11px] block mt-0.5">Mã LHP: {activeClassDetails.id}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block font-semibold text-[10px] uppercase">Thời gian dạy:</span>
                      <strong className="text-slate-800">{activeClassDetails.scheduleString}</strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block font-semibold text-[10px] uppercase">Hình thức học:</span>
                      <strong className="text-teal-700">
                        {activeClassDetails.learningFormat === 'ONLINE' ? 'Trực tuyến (Online)' : 'Trực tiếp (Offline)'}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block font-semibold text-[10px] uppercase">Địa điểm phòng:</span>
                      <strong className="text-slate-100 font-mono bg-teal-800 px-1.5 py-0.5 rounded text-[11px] inline-block mt-0.5">
                        {rooms.find(r => r.id === activeClassDetails.room || r.name === activeClassDetails.room)?.name || activeClassDetails.room}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block font-semibold text-[10px] uppercase">Số tín chỉ:</span>
                      <strong className="text-slate-800">{activeClassDetails.credits} Tín chỉ</strong>
                    </div>
                  </div>
                )}
              </div>

              {/* UNIFIED BOARD: ENROLLMENT LIST & END-OF-CLASS ATTENDANCE MERGED */}
              {activeClassDetails && (
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-4">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-slate-100 pb-4">
                    <div>
                      <h4 className="font-extrabold text-slate-900 text-base flex items-center gap-2">
                        <CheckSquare className="h-5.5 w-5.5 text-teal-600" />
                        Bảng Tổng Hợp Kiểm Diện Lớp Học (Gộp Đầu giờ &amp; Cuối giờ)
                      </h4>
                      <p className="text-xs text-slate-500 mt-1">
                        Cập nhật đầu giờ chỉ cập nhật cột <strong>Đầu giờ</strong>; giảng viên tự tích chọn sinh viên ở cột <strong>Cuối giờ</strong> khi tan học. Khi hết giờ học, hệ thống tự động chốt số liệu nếu chưa bấm chốt.
                      </p>
                    </div>
                    
                    <div className="flex items-center gap-2 shrink-0 ml-auto flex-wrap">
                      <button
                        type="button"
                        disabled={isTodaySessionFinalized || !isClassSessionStarted}
                        onClick={() => {
                          const classStudents = students.filter(s => (s.enrolledClassIds || []).includes(activeClassDetails.id));
                          const todayStr = new Date().toISOString().split('T')[0];
                          const nowIso = new Date().toISOString();
                          const nextEndChecked: Record<string, boolean> = { ...endClassChecked };
                          let markedCount = 0;

                          classStudents.forEach(stu => {
                            if (stu.isLocked) return;
                            const todayLogs = attendanceRecords.filter(
                              r => r.studentId === stu.id && r.classSectionId === activeClassDetails.id
                            );
                            const todayRec = todayLogs.find(
                              r =>
                                r.sessionDate === todayStr ||
                                new Date(r.timestamp).toISOString().split('T')[0] === todayStr
                            );
                            onAddManualAttendance({
                              studentId: stu.id,
                              classSectionId: activeClassDetails.id,
                              timestamp: nowIso,
                              ...(todayRec && getCheckInStatus(todayRec) && getCheckInStatus(todayRec) !== 'ABSENT'
                                ? {
                                    // Giữ nguyên kết quả đầu giờ đã có (có mặt / đến muộn, ảnh khuôn mặt)
                                    ...todayRec,
                                    checkInStatus: getCheckInStatus(todayRec)!,
                                  }
                                : {
                                    status: 'PRESENT' as const,
                                    checkInStatus: 'PRESENT' as const,
                                    isExcused: undefined,
                                    lateMinutes: undefined,
                                    verifiedMethod: 'MANUAL_LECTURER' as const,
                                    latitude: 0,
                                    longitude: 0,
                                    distanceMetres: 1,
                                    photoCaptured: '',
                                  }),
                              id: todayRec?.id || `ATT_ALL_${Date.now().toString().slice(-4)}_${stu.id}`,
                              checkOutStatus: 'PRESENT',
                              sessionDate: todayStr,
                              finalized: false,
                            });
                            nextEndChecked[stu.id] = true;
                            markedCount += 1;
                          });

                          setEndClassChecked(nextEndChecked);
                          setEndClassSavingMsg(
                            `Đã điểm danh có mặt tất cả (${markedCount} sinh viên) trong lớp!`
                          );
                          setTimeout(() => setEndClassSavingMsg(''), 3500);
                        }}
                        className="px-4 py-2.5 bg-emerald-50 hover:bg-emerald-600 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed text-emerald-700 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer border border-emerald-200"
                        title="Điểm danh có mặt toàn bộ sinh viên trong lớp"
                      >
                        <CheckCircle className="h-3.5 w-3.5" />
                        Điểm danh tất cả
                      </button>

                      <button
                        type="button"
                        onClick={() => finalizeTodaySession(false)}
                        disabled={isTodaySessionFinalized || !isClassSessionStarted}
                        className="px-5 py-2.5 bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 disabled:cursor-not-allowed text-white rounded-xl text-xs font-bold shadow-md transition active:scale-95 flex items-center gap-1.5 cursor-pointer"
                      >
                        {isTodaySessionFinalized ? (
                          <>
                            <Lock className="h-4 w-4 text-slate-100" />
                            Đã chốt số liệu buổi này
                          </>
                        ) : (
                          <>
                            <Check className="h-4 w-4 text-teal-200" />
                            Chốt số liệu cuối buổi học
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {!todaySessionOfActiveClass ? (
                    (() => {
                      const isCourseEnded = Boolean(activeClassDetails.endDate && todayStrGlobal > activeClassDetails.endDate);
                      return (
                        <div className="bg-slate-50 border border-slate-200 rounded-xl p-6 text-center space-y-2">
                          <div className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-slate-200/70 text-slate-500 mx-auto">
                            {isCourseEnded ? <CheckCircle className="h-5 w-5 text-slate-600" /> : <Lock className="h-5 w-5" />}
                          </div>
                          <p className="text-sm font-bold text-slate-700">
                            {isCourseEnded
                              ? 'Học phần này đã kết thúc'
                              : `Hôm nay (${todayStrGlobal.split('-').reverse().join('/')}) lớp ${activeClassDetails.name} không có lịch học`}
                          </p>
                          <p className="text-xs text-slate-500 max-w-md mx-auto">
                            {isCourseEnded
                              ? `Thời gian đào tạo của lớp học phần đã kết thúc vào ngày ${new Date(activeClassDetails.endDate!).toLocaleDateString('vi-VN')}.`
                              : 'Bảng tổng hợp kiểm diện lớp học chỉ mở khi đến đúng ngày và giờ bắt đầu buổi học theo lịch phân bổ.'}
                          </p>
                        </div>
                      );
                    })()
                  ) : !isClassSessionStarted ? (
                    <div className="bg-amber-50 border border-amber-200 rounded-xl p-6 text-center space-y-2">
                      <div className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-amber-100 text-amber-700 mx-auto">
                        <Clock className="h-5 w-5" />
                      </div>
                      <p className="text-sm font-bold text-amber-900">
                        Chưa đến giờ học — Bảng tổng hợp kiểm diện đang khóa
                      </p>
                      <p className="text-xs text-amber-800 max-w-lg mx-auto">
                        Buổi học hôm nay ({todaySessionOfActiveClass.timeSlot}) sẽ bắt đầu lúc{' '}
                        <strong className="font-mono">
                          {todayWindow?.startAt.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}
                        </strong>{' '}
                        và kết thúc lúc{' '}
                        <strong className="font-mono">
                          {todayWindow?.endAt.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}
                        </strong>
                        . Bảng kiểm diện sẽ tự động mở đúng giờ vào lớp.
                      </p>
                    </div>
                  ) : (
                    <>
                      {isTodaySessionFinalized && (
                        <div className="bg-slate-100 border border-slate-300 rounded-xl p-3.5 text-xs text-slate-600 font-semibold flex items-start gap-2">
                          <Lock className="h-4 w-4 shrink-0 mt-0.5 text-slate-500" />
                          <div>
                            Buổi học hôm nay <strong>{todayStrGlobal.split('-').reverse().join('/')}</strong> đã chốt số liệu — bảng tổng hợp đã khóa vĩnh viễn và không thể chỉnh sửa.
                          </div>
                        </div>
                      )}

                      {zoomPhoto && (
                        <div
                          className="fixed inset-0 z-[80] bg-slate-950/75 flex items-center justify-center p-4"
                          onClick={() => setZoomPhoto(null)}
                        >
                          <div
                            className="bg-white rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden"
                            onClick={e => e.stopPropagation()}
                          >
                            <div className="px-5 py-3 border-b border-slate-100">
                              <p className="text-sm font-extrabold text-slate-900">Ảnh điểm danh đầu giờ</p>
                              <p className="text-xs text-slate-500">
                                {zoomPhoto.name} ({zoomPhoto.id}) — lúc{' '}
                                {new Date(zoomPhoto.time).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                              </p>
                            </div>
                            <img src={zoomPhoto.url} alt={`Ảnh điểm danh ${zoomPhoto.name}`} className="w-full max-h-[65vh] object-contain bg-slate-900" />
                            <div className="p-3 flex justify-end">
                              <button
                                type="button"
                                onClick={() => setZoomPhoto(null)}
                                className="px-5 py-2 bg-teal-700 hover:bg-teal-800 text-white rounded-xl text-xs font-bold cursor-pointer"
                              >
                                Đóng
                              </button>
                            </div>
                          </div>
                        </div>
                      )}

                      {endClassSavingMsg && (
                        <div className="bg-teal-50 border border-teal-200 rounded-xl p-3 text-xs text-teal-900 font-semibold flex items-center gap-2">
                          <CheckCircle className="h-4 w-4 text-teal-600 shrink-0" />
                          {endClassSavingMsg}
                        </div>
                      )}

                      {(() => {
                        const todayKey = new Date().toISOString().split('T')[0];
                        const notCheckedInCount = students.filter(
                          stu =>
                            (stu.enrolledClassIds || []).includes(activeClassDetails.id) &&
                            !stu.isLocked &&
                            getCheckInStatus(
                              attendanceRecords.find(
                                r =>
                                  r.studentId === stu.id &&
                                  r.classSectionId === activeClassDetails.id &&
                                  (r.sessionDate === todayKey || new Date(r.timestamp).toISOString().split('T')[0] === todayKey)
                              )
                            ) === null
                        ).length;
                        return (
                          <div className="flex items-center gap-2 flex-wrap">
                            <button
                              type="button"
                              onClick={() => setOnlyNotCheckedIn(false)}
                              className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer ${
                                !onlyNotCheckedIn ? 'bg-teal-700 text-white border-teal-700' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                              }`}
                            >
                              Tất cả sinh viên
                            </button>
                            <button
                              type="button"
                              onClick={() => setOnlyNotCheckedIn(true)}
                              className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer flex items-center gap-1.5 ${
                                onlyNotCheckedIn ? 'bg-red-600 text-white border-red-600' : 'bg-white text-red-600 border-red-200 hover:bg-red-50'
                              }`}
                            >
                              <ListFilter className="h-3.5 w-3.5" />
                              Chưa điểm danh đầu giờ ({notCheckedInCount})
                            </button>
                          </div>
                        );
                      })()}

                      <div className="overflow-x-auto rounded-xl border border-slate-100">
                        <table className="w-full text-center text-xs border-collapse">
                          <thead>
                            <tr className="bg-slate-50 text-slate-500 font-bold border-b border-slate-100 uppercase tracking-widest text-[10px]">
                              <th className="px-4 py-3.5 w-28 text-center whitespace-nowrap">Mã sinh viên</th>
                              <th className="px-4 py-3.5 min-w-[170px] text-center">Họ và Tên sinh viên</th>
                              <th className="px-4 py-3.5 min-w-[140px] text-center">Khoa</th>
                              <th className="px-4 py-3.5 w-32 text-center whitespace-nowrap">Lớp gốc</th>
                              <th className="px-4 py-3.5 w-40 text-center whitespace-nowrap">Đầu giờ</th>
                              <th className="px-4 py-3.5 w-28 text-center whitespace-nowrap">Cuối giờ</th>
                              <th className="px-4 py-3.5 w-44 text-center whitespace-nowrap">Kết luận tự động</th>
                              <th className="px-4 py-3.5 w-44 text-center whitespace-nowrap">Cập nhật nhanh đầu giờ</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 text-slate-700">
                            {(() => {
                              const classStudents = students.filter(s => (s.enrolledClassIds || []).includes(activeClassDetails.id));
                              const todayStr = new Date().toISOString().split('T')[0];

                              if (classStudents.length === 0) {
                                return (
                                  <tr>
                                    <td colSpan={8} className="p-10 text-center text-slate-400 font-semibold italic">
                                      Học phần lớp chưa có sinh viên nào ghi danh!
                                    </td>
                                  </tr>
                                );
                              }

                              const findTodayRec = (sid: string) =>
                                attendanceRecords.find(
                                  r =>
                                    r.studentId === sid &&
                                    r.classSectionId === activeClassDetails.id &&
                                    (r.sessionDate === todayStr || new Date(r.timestamp).toISOString().split('T')[0] === todayStr)
                                );
                              const rows = onlyNotCheckedIn
                                ? classStudents.filter(stu => !stu.isLocked && getCheckInStatus(findTodayRec(stu.id)) === null)
                                : classStudents;
                              if (rows.length === 0) {
                                return (
                                  <tr>
                                    <td colSpan={8} className="p-8 text-center text-emerald-600 font-semibold">
                                      Tất cả sinh viên đã điểm danh đầu giờ.
                                    </td>
                                  </tr>
                                );
                              }

                              return rows.map(stu => {
                                const todayRec = findTodayRec(stu.id);

                                const checkIn = getCheckInStatus(todayRec);
                                const headStatus: 'PRESENT' | 'LATE' | 'ABSENT' = checkIn ?? 'ABSENT';
                                const isEndChecked = Boolean(endClassChecked[stu.id]);
                                const isRowLocked = Boolean(stu.isLocked) || isTodaySessionFinalized;
                                const isAbsentExcused = Boolean(todayRec && checkIn === 'ABSENT' && todayRec.isExcused);
                                const liveLateMins = todaySessionOfActiveClass
                                  ? calculateLateMinutes(todaySessionOfActiveClass.date, todaySessionOfActiveClass.timeSlot, new Date(nowTick))
                                  : null;
                                const displayLateMins = liveLateMins !== null && liveLateMins > 0 ? liveLateMins : 1;

                                const result = isTodaySessionFinalized && todayRec
                                  ? { status: todayRec.status as 'PRESENT' | 'LATE' | 'ABSENT', isExcused: Boolean(todayRec.isExcused) }
                                  : resolveAttendanceConclusion(checkIn, isAbsentExcused, isEndChecked);
                                let conclusionText = 'Vắng mặt (Không phép)';
                                let conclusionColor = 'bg-red-50 text-red-700 border-red-200';
                                if (result.status === 'PRESENT') {
                                  conclusionText = 'Có mặt';
                                  conclusionColor = 'bg-emerald-50 text-emerald-700 border-emerald-200';
                                } else if (result.status === 'LATE') {
                                  conclusionText = `Đến muộn (${todayRec?.lateMinutes ?? 0} phút)`;
                                  conclusionColor = 'bg-amber-50 text-amber-700 border-amber-200';
                                } else if (result.isExcused) {
                                  conclusionText = 'Vắng mặt (Có phép)';
                                  conclusionColor = 'bg-slate-100 text-slate-700 border-slate-300';
                                }
                                const facePhoto =
                                  todayRec && todayRec.verifiedMethod === 'FACIAL_LIVENESS' && checkIn && checkIn !== 'ABSENT'
                                    ? todayRec.photoCaptured
                                    : '';

                                return (
                                  <tr key={stu.id} className={`hover:bg-slate-50/50 ${isRowLocked ? 'opacity-65' : ''}`}>
                                    <td className="px-4 py-3.5 align-middle text-center font-mono font-bold text-[11px] text-slate-500 whitespace-nowrap">{stu.id}</td>
                                    <td className="px-4 py-3.5 align-middle text-center">
                                      <div className="font-bold text-slate-950 text-sm">{stu.name}</div>
                                      <div className="text-[10px] text-slate-450 mt-0.5">{stu.phone || 'Không có sđt'}</div>
                                      {stu.isLocked && (
                                        <div className="text-[10px] text-red-600 font-bold mt-1 flex items-center justify-center gap-1">
                                          <Lock className="h-3 w-3" /> Đã khóa tài khoản
                                        </div>
                                      )}
                                    </td>
                                    <td className="px-4 py-3.5 align-middle text-center font-medium text-slate-650">{stu.department}</td>
                                    <td className="px-4 py-3.5 align-middle text-center font-mono text-slate-650 font-semibold whitespace-nowrap">{stu.classId || 'N/A'}</td>
                                    <td className="px-4 py-3.5 align-middle text-center whitespace-nowrap">
                                      {facePhoto && (
                                        <button
                                          type="button"
                                          onClick={() => setZoomPhoto({ url: facePhoto, name: stu.name, id: stu.id, time: todayRec!.timestamp })}
                                          className="block mx-auto mb-1.5 rounded-lg overflow-hidden border-2 border-emerald-300 hover:border-teal-600 transition cursor-zoom-in"
                                          title="Ấn để phóng to ảnh điểm danh"
                                        >
                                          <img src={facePhoto} alt={`Ảnh điểm danh ${stu.name}`} className="h-12 w-12 object-cover" />
                                        </button>
                                      )}
                                      {checkIn ? (
                                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                                          headStatus === 'PRESENT'
                                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                            : headStatus === 'LATE'
                                            ? 'bg-amber-50 text-amber-700 border-amber-200'
                                            : 'bg-red-50 text-red-700 border-red-200'
                                        }`}>
                                          {headStatus === 'PRESENT'
                                            ? '✓ CÓ MẶT'
                                            : headStatus === 'LATE'
                                            ? `⏰ MUỘN (${todayRec!.lateMinutes ?? 0}p)`
                                            : todayRec!.isExcused
                                            ? '✖ VẮNG (Có phép)'
                                            : '✖ VẮNG'}
                                        </span>
                                      ) : (
                                        <span className="bg-red-50 text-red-600 px-2 py-0.5 rounded border border-red-100 text-[10px] font-bold">
                                          ✖ CHƯA ĐIỂM DANH
                                        </span>
                                      )}
                                    </td>
                                    <td className="px-4 py-3.5 align-middle text-center whitespace-nowrap">
                                      <label className={`flex items-center justify-center gap-1 ${isRowLocked ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
                                        <input
                                          type="checkbox"
                                          checked={isEndChecked}
                                          disabled={isRowLocked}
                                          onChange={(e) => {
                                            const checked = e.target.checked;
                                            setEndClassChecked(prev => ({
                                              ...prev,
                                              [stu.id]: checked
                                            }));
                                            // Lưu ngay dấu tích cuối giờ lên máy chủ (để hệ thống tự chốt đúng nếu giảng viên rời trang)
                                            onAddManualAttendance(
                                              todayRec
                                                ? { ...todayRec, checkOutStatus: checked ? 'PRESENT' : 'ABSENT', finalized: false }
                                                : {
                                                    id: `ATT_END_${Date.now().toString().slice(-4)}_${stu.id}`,
                                                    studentId: stu.id,
                                                    classSectionId: activeClassDetails.id,
                                                    timestamp: new Date().toISOString(),
                                                    status: 'ABSENT',
                                                    isExcused: false,
                                                    // chưa có điểm danh đầu giờ -> không đặt checkInStatus
                                                    checkOutStatus: checked ? 'PRESENT' : 'ABSENT',
                                                    verifiedMethod: 'MANUAL_LECTURER',
                                                    latitude: 0,
                                                    longitude: 0,
                                                    distanceMetres: 0,
                                                    photoCaptured: '',
                                                    sessionDate: todayStr,
                                                    finalized: false,
                                                  }
                                            );
                                          }}
                                          className="h-4 w-4 text-teal-600 border-slate-300 rounded focus:ring-teal-500 cursor-pointer disabled:cursor-not-allowed"
                                        />
                                        <span className="text-[10px] text-slate-500 font-medium">Có mặt</span>
                                      </label>
                                    </td>
                                    <td className="px-4 py-3.5 align-middle text-center whitespace-nowrap">
                                      <span className={`px-2.5 py-1 rounded-full text-xs font-bold border inline-block ${conclusionColor}`}>
                                        {conclusionText}
                                      </span>
                                    </td>
                                    <td className="px-4 py-3.5 align-middle text-center">
                                      {stu.isLocked ? (
                                        <div className="text-[10px] text-red-600 font-bold bg-red-50 border border-red-200 rounded-lg py-2 px-2 max-w-[130px] mx-auto">
                                          Đã khóa tài khoản — không thể điểm danh
                                        </div>
                                      ) : (
                                      <div className="flex flex-col gap-1 w-full max-w-[130px] mx-auto">
                                        <button
                                          type="button"
                                          disabled={isRowLocked}
                                          onClick={() => {
                                            onAddManualAttendance({
                                              id: `ATT_MAN_${Date.now().toString().slice(-4)}_${stu.id}`,
                                              studentId: stu.id,
                                              classSectionId: activeClassDetails.id,
                                              timestamp: new Date().toISOString(),
                                              status: 'PRESENT',
                                              checkInStatus: 'PRESENT',
                                              checkOutStatus: todayRec?.checkOutStatus,
                                              isExcused: undefined,
                                              lateMinutes: undefined,
                                              verifiedMethod: 'MANUAL_LECTURER',
                                              latitude: 0,
                                              longitude: 0,
                                              distanceMetres: 1,
                                              photoCaptured: '',
                                              sessionDate: todayStr,
                                              finalized: false
                                            });
                                          }}
                                          className="w-full py-1 bg-emerald-50 hover:bg-emerald-600 disabled:opacity-40 disabled:cursor-not-allowed text-emerald-700 hover:text-white border border-emerald-200 rounded text-[10px] font-bold cursor-pointer transition text-center uppercase tracking-tight"
                                          title="Ghi nhận đúng giờ đầu buổi"
                                        >
                                          ✓ Có mặt
                                        </button>
                                        <button
                                          type="button"
                                          disabled={isRowLocked}
                                          onClick={() => {
                                            const clickTime = new Date();
                                            const computedMins = todaySessionOfActiveClass
                                              ? calculateLateMinutes(todaySessionOfActiveClass.date, todaySessionOfActiveClass.timeSlot, clickTime)
                                              : 0;
                                            const lateMinsToSave = computedMins !== null && computedMins > 0 ? computedMins : 1;
                                            onAddManualAttendance({
                                              id: `ATT_MAN_${Date.now().toString().slice(-4)}_${stu.id}`,
                                              studentId: stu.id,
                                              classSectionId: activeClassDetails.id,
                                              timestamp: clickTime.toISOString(),
                                              status: 'LATE',
                                              checkInStatus: 'LATE',
                                              checkOutStatus: todayRec?.checkOutStatus,
                                              lateMinutes: lateMinsToSave,
                                              isExcused: undefined,
                                              verifiedMethod: 'MANUAL_LECTURER',
                                              latitude: 0,
                                              longitude: 0,
                                              distanceMetres: 1,
                                              photoCaptured: '',
                                              sessionDate: todayStr,
                                              finalized: false
                                            });
                                          }}
                                          className="w-full py-1 bg-amber-50 hover:bg-amber-600 disabled:opacity-40 disabled:cursor-not-allowed text-amber-700 hover:text-white border border-amber-200 rounded text-[10px] font-bold cursor-pointer transition text-center uppercase tracking-tight"
                                          title={`Ghi nhận đi muộn (${displayLateMins} phút tính từ giờ vào lớp)`}
                                        >
                                          ⏰ Đi muộn ({displayLateMins}p)
                                        </button>
                                        <button
                                          type="button"
                                          disabled={isRowLocked}
                                          onClick={() => {
                                            const currentExcused = todayRec?.status === 'ABSENT'
                                              ? Boolean(todayRec.isExcused)
                                              : Boolean(excusedMarkMap[stu.id]);
                                            onAddManualAttendance({
                                              id: `ATT_MAN_${Date.now().toString().slice(-4)}_${stu.id}`,
                                              studentId: stu.id,
                                              classSectionId: activeClassDetails.id,
                                              timestamp: new Date().toISOString(),
                                              status: 'ABSENT',
                                              checkInStatus: 'ABSENT',
                                              checkOutStatus: todayRec?.checkOutStatus,
                                              isExcused: currentExcused,
                                              lateMinutes: undefined,
                                              verifiedMethod: 'MANUAL_LECTURER',
                                              latitude: 0,
                                              longitude: 0,
                                              distanceMetres: 1,
                                              photoCaptured: '',
                                              sessionDate: todayStr,
                                              finalized: false
                                            });
                                          }}
                                          className="w-full py-1 bg-red-50 hover:bg-red-600 disabled:opacity-40 disabled:cursor-not-allowed text-red-700 hover:text-white border border-red-200 rounded text-[10px] font-bold cursor-pointer transition text-center uppercase tracking-tight"
                                          title="Đánh dấu vắng mặt đầu giờ"
                                        >
                                          ✖ Vắng mặt
                                        </button>
                                        {todayRec?.status === 'ABSENT' && (
                                          <label
                                            className={`flex items-center justify-center gap-1.5 pt-0.5 ${isRowLocked ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                                            title="Tích nếu sinh viên vắng học CÓ PHÉP (chỉ trừ 0.5đ thay vì 1.0đ chuyên cần)"
                                          >
                                            <input
                                              type="checkbox"
                                              disabled={isRowLocked}
                                              checked={Boolean(todayRec.isExcused)}
                                              onChange={(e) => {
                                                const nextExcused = e.target.checked;
                                                setExcusedMarkMap(prev => ({
                                                  ...prev,
                                                  [stu.id]: nextExcused
                                                }));
                                                onUpdateAttendanceStatus(todayRec.id, 'ABSENT', nextExcused);
                                              }}
                                              className="h-3.5 w-3.5 text-teal-600 border-slate-300 rounded focus:ring-teal-500 cursor-pointer disabled:cursor-not-allowed"
                                            />
                                            <span className="text-[9.5px] text-slate-600 font-semibold">Vắng có phép</span>
                                          </label>
                                        )}
                                      </div>
                                      )}
                                    </td>
                                  </tr>
                                );
                              });
                            })()}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </div>
              )}

            </div>
          </div>
        )}

        {/* TAB 2: DETAILED HISTORY LOGS & SEARCH STATS LIMITS */}
        {activeSubTab === 'history' && (
          <div className="space-y-6">
            
            {/* Expanded search and filter blocks */}
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
              <div className="flex justify-between items-center border-b border-slate-100 pb-3">
                <div>
                  <h3 className="font-bold text-slate-900 text-base">Công cụ Bộ lọc nâng rộng &amp; Truy vấn tìm kiếm sinh viên</h3>
                  <p className="text-slate-500 text-xs">Hỗ trợ tìm kiếm theo Mã sinh viên để xem báo cáo thống kê gọn tỉ lệ chuyên cần.</p>
                </div>
                
                <button
                  onClick={handleExportExcel}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition shadow active:scale-95 cursor-pointer"
                  title="Xuất cơ sở dữ liệu điểm danh ra tập tin Excel (.xlsx)"
                >
                  <Download className="h-4 w-4" />
                  Xuất file Excel
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-4 text-xs font-sans">
                {/* Subject filter */}
                <div className="space-y-1">
                  <label className="text-slate-500 font-bold block uppercase text-[10px]">Học phần:</label>
                  <select
                    value={filterSubjectId}
                    onChange={(e) => {
                      setFilterSubjectId(e.target.value);
                      setFilterClassId('');
                    }}
                    className="w-full bg-slate-50 border border-slate-200 p-2.5 rounded-xl font-medium focus:outline-none focus:ring-1 focus:ring-teal-500 text-slate-700"
                  >
                    <option value="">-- Tất cả học phần --</option>
                    {(() => {
                      const courseIds = Array.from(new Set(myClasses.map(c => c.courseId)));
                      return courseIds.map(cId => {
                        const courseObj = courses.find(co => co.id === cId);
                        const courseName =
                          courseObj?.name ||
                          classes.find(c => c.courseId === cId)?.name?.split(' - ')[1] ||
                          cId;
                        return <option key={cId} value={cId}>{courseName} ({cId})</option>;
                      });
                    })()}
                  </select>
                </div>

                {/* Class section filter */}
                <div className="space-y-1">
                  <label className="text-slate-500 font-bold block uppercase text-[10px]">Lớp học phần:</label>
                  <select
                    value={filterClassId}
                    onChange={(e) => setFilterClassId(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 p-2.5 rounded-xl font-medium focus:outline-none focus:ring-1 focus:ring-teal-500 text-slate-700"
                  >
                    <option value="">-- Tất cả các Lớp học phần --</option>
                    {myClasses
                      .filter(cl => !filterSubjectId || cl.courseId === filterSubjectId)
                      .map(cl => (
                        <option key={cl.id} value={cl.id}>{cl.name} ({cl.id})</option>
                      ))}
                  </select>
                </div>

                {/* Search student code */}
                <div className="space-y-1 md:col-span-2">
                  <label className="text-slate-500 font-bold block uppercase text-[10px]">Tra mã Sinh viên / Tên / Từ khóa:</label>
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Nhập mã sinh viên (VD: 202600000001), tên hoặc từ khóa..."
                      value={searchStudentTerm}
                      onChange={(e) => setSearchStudentTerm(e.target.value)}
                      className="w-full pl-9 pr-4 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-teal-500"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* IF EXACT SEARCH FOR STUDENT ID WAS DONE, SHOW THE GỌN STAT PANEL */}
            {(() => {
              const cleanedTerm = searchStudentTerm.trim().toLowerCase();
              // Check if we matched exactly one student by ID or if term is quite specific
              if (cleanedTerm.length >= 3) {
                const targetStu = students.find(s => s.id.toLowerCase() === cleanedTerm || s.name.toLowerCase() === cleanedTerm);
                if (targetStu) {
                  // Ap dung dung bo loc mon/lop da chon o tren - tranh tinh gop
                  // diem chuyen can cua nhieu lop khac nhau (vi du giang vien
                  // day sinh vien nay ca 2 mon, lich hoc khac nhau nen so buoi
                  // di muon/vang cua moi mon la doc lap, khong duoc cong chung).
                  const studentRecords = myAttendanceRecords.filter(r => {
                    if (r.studentId !== targetStu.id) return false;
                    const cls = classes.find(c => c.id === r.classSectionId);
                    const matchSubject = !filterSubjectId || (cls && cls.courseId === filterSubjectId);
                    const matchClass = !filterClassId || r.classSectionId === filterClassId;
                    return matchSubject && matchClass;
                  });
                  const hasSpecificClassFilter = !!filterClassId || !!filterSubjectId;
                  const presentCount = studentRecords.filter(r => r.status === 'PRESENT').length;
                  const lateCount = studentRecords.filter(r => r.status === 'LATE').length;
                  const excusedAbsentCount = studentRecords.filter(r => r.status === 'ABSENT' && r.isExcused).length;
                  const unexcusedAbsentCount = studentRecords.filter(r => r.status === 'ABSENT' && !r.isExcused).length;

                  let lateDeductions = 0;
                  studentRecords.forEach(r => {
                    if (r.status === 'LATE') {
                      lateDeductions += calculateLateDeduction(r.lateMinutes || 0);
                    }
                  });

                  const score = calculateAttendanceScore(studentRecords);

                  return (
                    <motion.div 
                      initial={{ opacity: 0, y: -10 }} 
                      animate={{ opacity: 1, y: 0 }}
                      className="bg-teal-900 text-white p-5 rounded-2xl shadow-md border border-teal-800 grid grid-cols-1 md:grid-cols-4 gap-6 items-center"
                    >
                      <div className="border-r border-teal-700/60 pr-4">
                        <span className="text-teal-300 text-[10px] font-bold uppercase tracking-wider block">Tổng hợp Chuyên cần Sinh Viên</span>
                        <h4 className="text-lg font-extrabold mt-1">{targetStu.name}</h4>
                        <p className="text-xs text-teal-200 mt-0.5 font-mono">MSV: {targetStu.id} | Lớp: {targetStu.classId}</p>
                      </div>

                      <div className="grid grid-cols-2 gap-4 col-span-2">
                        <div className="bg-white/10 p-3 rounded-xl">
                          <span className="text-[10px] text-teal-200 block font-semibold">CÓ MẶT - MUỘN</span>
                          <span className="text-base font-black font-mono block mt-1">{presentCount} buổi / {lateCount} muộn</span>
                        </div>
                        <div className="bg-white/10 p-3 rounded-xl">
                          <span className="text-[10px] text-teal-200 block font-semibold">VẮNG CÓ PHÉP - KHÔNG</span>
                          <span className="text-base font-black font-mono block mt-1">{excusedAbsentCount} phép / {unexcusedAbsentCount} vắng</span>
                        </div>
                      </div>

                      <div className="bg-emerald-950 border border-emerald-800 text-center p-4 rounded-xl">
                        <span className="text-[9px] text-emerald-300 block font-bold uppercase tracking-wider">ĐIỂM CHUYÊN CẦN QUY ĐỔI</span>
                        {hasSpecificClassFilter ? (
                          <>
                            <span className="text-2xl font-black font-mono text-emerald-400 mt-1 inline-block">{score} / 10đ</span>
                            <span className="text-[10px] text-amber-200 block mt-0.5">Tỷ lệ: {studentRecords.length > 0 ? Math.round(((presentCount+lateCount)/studentRecords.length)*100) : 100}%</span>
                          </>
                        ) : (
                          <span className="text-[10px] text-amber-200 font-semibold block mt-2 leading-snug">
                            Vui lòng chọn Môn học hoặc Lớp cụ thể ở trên để xem điểm chuyên cần đúng (mỗi môn tính riêng)
                          </span>
                        )}
                      </div>
                    </motion.div>
                  );
                }
              }
              return null;
            })()}

            {/* List log container table */}
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
              <div className="overflow-x-auto">
                <table className="w-full text-center text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase tracking-wider text-[10px]">
                      <th className="px-4 py-3.5 min-w-[170px] text-center">Sinh viên</th>
                      <th className="px-4 py-3.5 min-w-[200px] text-center">Học phần / Thời gian dạy</th>
                      <th className="px-4 py-3.5 min-w-[200px] text-center">Điểm danh đầu giờ / Phương thức xác minh</th>
                      <th className="px-4 py-3.5 w-36 text-center whitespace-nowrap">Điểm danh cuối giờ</th>
                      <th className="px-4 py-3.5 w-44 text-center whitespace-nowrap">Kết luận trạng thái</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(() => {
                      const filteredLogs = myAttendanceRecords
                        .filter(rec => {
                          const cls = classes.find(c => c.id === rec.classSectionId);
                          const studentObj = getStudentInfo(rec.studentId);
                          const q = searchStudentTerm.trim().toLowerCase();

                          const matchSubject = !filterSubjectId || (cls && cls.courseId === filterSubjectId);
                          const matchClass = !filterClassId || rec.classSectionId === filterClassId;
                          const matchSearch =
                            !q ||
                            (studentObj &&
                              (studentObj.name.toLowerCase().includes(q) ||
                                studentObj.id.toLowerCase().includes(q) ||
                                (studentObj.classId || '').toLowerCase().includes(q))) ||
                            (cls && (cls.name.toLowerCase().includes(q) || cls.id.toLowerCase().includes(q)));

                          return matchSubject && matchClass && matchSearch;
                        })
                        .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

                      if (filteredLogs.length === 0) {
                        return (
                          <tr>
                            <td colSpan={5} className="p-12 text-center text-slate-400 italic">
                              Chưa tìm thấy nhật ký điểm danh nào tương quan trong tệp dữ liệu.
                            </td>
                          </tr>
                        );
                      }

                      return filteredLogs.map((rec) => {
                        const studentObj = getStudentInfo(rec.studentId);
                        const clsObj = classes.find(c => c.id === rec.classSectionId);
                        const headRecStatus = rec.checkInStatus || rec.status;
                        const hasCheckOutPresent = rec.checkOutStatus
                          ? rec.checkOutStatus === 'PRESENT'
                          : rec.status !== 'ABSENT';

                        return (
                          <tr key={rec.id} className="hover:bg-slate-50 text-slate-800">
                            <td className="px-4 py-3.5 align-middle text-center">
                              {studentObj ? (
                                <div>
                                  <div className="font-bold text-slate-900 text-sm">{studentObj.name}</div>
                                  <div className="text-[10px] text-slate-400 font-mono">MSV: {studentObj.id} | Lớp: {studentObj.classId}</div>
                                </div>
                              ) : (
                                <span className="text-slate-400">Không rõ</span>
                              )}
                            </td>
                            <td className="px-4 py-3.5 align-middle text-center leading-normal font-sans">
                              <span className="font-mono bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded border border-indigo-100 font-bold inline-block mx-auto mb-1 text-[10px]">
                                {clsObj?.name || rec.classSectionId}
                              </span>
                              <div className="text-[10px] text-slate-500 font-medium font-mono">{formatDateTime(rec.timestamp)}</div>
                            </td>
                            <td className="px-4 py-3.5 align-middle text-center">
                              <div className="font-bold mb-1">
                                {headRecStatus === 'PRESENT' ? (
                                  <span className="text-emerald-700">✓ Có mặt đúng giờ</span>
                                ) : headRecStatus === 'LATE' ? (
                                  <span className="text-amber-700">⏰ Đi muộn ({rec.lateMinutes ?? 0} phút)</span>
                                ) : (
                                  <span className="text-red-700">✖ Vắng mặt {rec.isExcused ? '(Có phép)' : ''}</span>
                                )}
                              </div>
                              {rec.verifiedMethod === 'FACIAL_LIVENESS' ? (
                                <span className="text-[10px] text-blue-600 inline-flex items-center justify-center gap-1">
                                  <span className="h-1 w-1 rounded-full bg-blue-500 animate-pulse"></span>
                                  FaceID 3D Liveness
                                </span>
                              ) : (
                                <span className="text-[10px] text-amber-600 inline-flex items-center justify-center gap-1">
                                  <span className="h-1 w-1 rounded-full bg-amber-550"></span>
                                  Chấm công giảng viên
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3.5 align-middle text-center font-bold whitespace-nowrap">
                              {hasCheckOutPresent ? (
                                <span className="text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded text-[10px] border border-emerald-150">✓ Có mặt</span>
                              ) : (
                                <span className="text-red-600 bg-red-50 px-2 py-0.5 rounded text-[10px] border border-red-150">✖ Vắng mặt</span>
                              )}
                            </td>
                            <td className="px-4 py-3.5 align-middle text-center whitespace-nowrap">
                              <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold border inline-block ${
                                rec.status === 'PRESENT'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-250'
                                  : rec.status === 'LATE'
                                  ? 'bg-amber-50 text-amber-700 border-amber-250'
                                  : 'bg-red-50 text-red-700 border-red-250'
                              }`}>
                                {rec.status === 'PRESENT'
                                  ? 'Có mặt'
                                  : rec.status === 'LATE'
                                  ? `Đi muộn (${rec.lateMinutes ?? 0} phút)`
                                  : rec.isExcused
                                  ? 'Vắng mặt (Có phép)'
                                  : 'Vắng mặt (Không phép)'}
                              </span>
                            </td>
                          </tr>
                        );
                      });
                    })()}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: TIMETABLE WEEK-BY-WEEK seq */}
        {activeSubTab === 'timetable' && (
          <div className="bg-white p-6 border border-slate-200 rounded-2xl shadow-sm space-y-6">
            <div>
              <h3 className="font-bold text-slate-900 text-lg">Lịch giảng dạy &amp; Lịch dạy học phần phân công</h3>
              <p className="text-xs text-slate-500 mt-1">Chi tiết thời gian, địa điểm, phòng học được phân hệ đào tạo eHPUni thiết kế cho giảng viên ({formatTeacherNameWithTitle(teacher.name, teacher.degree) || teacher.name}).</p>
            </div>

            {/* Weekly chunk calculation identical to student */}
            {(() => {
              const allTeachingSessions: { session: any; classSection: ClassSection }[] = [];
              myClasses.forEach(cls => {
                if (cls.lessonSessions) {
                  cls.lessonSessions.forEach(sess => {
                    allTeachingSessions.push({ session: sess, classSection: cls });
                  });
                }
              });

              if (allTeachingSessions.length === 0) {
                return (
                  <div className="p-12 text-center text-slate-400 italic bg-slate-50 rounded-xl border border-slate-100">
                    Không có lịch dạy giảng dạy được ghi nhận phân công.
                  </div>
                );
              }

              // Sort chronologically
              allTeachingSessions.sort((a, b) => a.session.date.localeCompare(b.session.date));

              // Monday represent of Week 1 using safe local parts constructor
              const firstDateStr = allTeachingSessions[0].session.date;
              const [fY, fM, fD] = firstDateStr.split('-').map(Number);
              const firstDateLocal = new Date(fY, fM - 1, fD, 12, 0, 0, 0);
              const fDay = firstDateLocal.getDay();
              const fDiff = firstDateLocal.getDate() - fDay + (fDay === 0 ? -6 : 1);
              const firstMonday = new Date(firstDateLocal.getFullYear(), firstDateLocal.getMonth(), fDiff, 12, 0, 0, 0);
              firstMonday.setHours(0, 0, 0, 0);

              // Group
              const weeksMap: Record<number, { session: any, classSection: ClassSection }[]> = {};
              allTeachingSessions.forEach(item => {
                const [sY, sM, sD] = item.session.date.split('-').map(Number);
                const sDate = new Date(sY, sM - 1, sD, 12, 0, 0, 0);
                sDate.setHours(0, 0, 0, 0);
                const deltaMs = sDate.getTime() - firstMonday.getTime();
                const weekIdx = Math.max(1, Math.round(deltaMs / (7 * 24 * 3600 * 1000)) + 1);
                if (!weeksMap[weekIdx]) weeksMap[weekIdx] = [];
                weeksMap[weekIdx].push(item);
              });

              const weekNumbers = Object.keys(weeksMap).map(Number).sort((a, b) => a - b);

              return (
                <div className="space-y-8">
                  {weekNumbers.map(wkNum => {
                    const weekMon = new Date(firstMonday.getTime() + (wkNum - 1) * 7 * 24 * 3600 * 1000);
                    const weekSessions = weeksMap[wkNum];

                    return (
                      <div key={wkNum} className="border border-slate-200 rounded-2xl p-5 bg-white space-y-4 shadow-sm hover:shadow-md transition">
                        <h4 className="font-extrabold text-teal-700 text-sm border-b border-teal-50 pb-2 uppercase">
                          🗓️ TUẦN DẠY HỌC SỐ {wkNum} <span className="text-slate-400 font-normal font-mono text-xs">({weekMon.toLocaleDateString('vi-VN')} - {new Date(weekMon.getTime() + 6 * 24 * 3600 * 1000).toLocaleDateString('vi-VN')})</span>
                        </h4>

                        <div className="grid grid-cols-1 md:grid-cols-7 gap-3">
                          {[1, 2, 3, 4, 5, 6, 0].map((dayOffset, idx) => {
                            const thisDay = new Date(weekMon.getTime() + idx * 24 * 3600 * 1000);
                            const tY = thisDay.getFullYear();
                            const tM = String(thisDay.getMonth() + 1).padStart(2, '0');
                            const tD = String(thisDay.getDate()).padStart(2, '0');
                            const dStr = `${tY}-${tM}-${tD}`;
                            const dName = dayOffset === 0 ? 'Chủ Nhật' : `Thứ ${dayOffset + 1}`;

                            const daysSessions = weekSessions.filter(s => s.session.date === dStr);

                            return (
                              <div key={dayOffset} className={`rounded-xl p-3 border min-h-[240px] h-auto pb-4 flex flex-col justify-between transition ${daysSessions.length > 0 ? 'bg-teal-50/40 border-teal-200' : 'bg-slate-50/50 border-slate-100 border-dashed'}`}>
                                <div>
                                  <div className={`font-bold text-[10px] uppercase tracking-wider ${daysSessions.length > 0 ? 'text-teal-700' : 'text-slate-400'}`}>
                                    {dName}
                                  </div>
                                  <div className="text-[10px] text-slate-400 font-mono mt-0.5">{thisDay.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })}</div>

                                  {daysSessions.length > 0 ? (
                                    <div className="mt-2.5 space-y-1.5">
                                      {daysSessions.map(ds => {
                                        const isSummer = getSeasonForDate(new Date(ds.session.date)) === 'SUMMER';
                                        const periodTimeMsg = getPeriodTimeRange(ds.session.timeSlot, isSummer);
                                        const roomCode = ds.session.room || ds.classSection.room;
                                        const roomDisplayName = rooms.find(r => r.id === roomCode || r.name === roomCode)?.name || roomCode;

                                        return (
                                          <div key={ds.session.id} className="bg-white border border-teal-100 p-2 rounded-lg shadow-sm">
                                            <div className="font-extrabold text-[10px] text-slate-800 line-clamp-2 leading-tight" title={ds.classSection.name}>
                                              {ds.classSection.name}
                                            </div>
                                            <div className="text-[8.5px] text-slate-500 font-mono mt-0.5 flex items-center justify-between gap-1">
                                              <span className="truncate">Mã: {ds.classSection.id}</span>
                                              <span className="shrink-0 font-bold">{ds.classSection.credits} TC</span>
                                            </div>
                                            <div className="text-[9px] text-teal-700 font-mono mt-0.5 font-bold">{ds.session.timeSlot}</div>
                                            <span className="text-[8.5px] text-slate-400 font-mono tracking-tighter leading-none">{periodTimeMsg}</span>
                                            <div className="text-[8.5px] mt-0.5 block bg-slate-100 text-slate-600 px-1 rounded-sm w-max font-mono font-bold" title={roomDisplayName}>{roomDisplayName}</div>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  ) : (
                                    <div className="text-[9px] text-slate-300 italic mt-8 text-center select-none">
                                      Không có giờ dạy
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        )}

        {/* TAB 4: PERSONAL INFORMATION & RE-PASSWORD */}
        {activeSubTab === 'profile' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-4 space-y-6">
              
              <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm text-center">
                <div className="relative w-32 h-32 mx-auto rounded-2xl overflow-hidden border-2 border-slate-200 shadow-md flex items-center justify-center bg-teal-50">
                  <AvatarImage
                    src={avatarUrl.trim() || teacher.avatarUrl}
                    alt={teacher.name}
                    className="w-full h-full object-cover"
                    fallback={
                      <div className="w-full h-full flex flex-col items-center justify-center text-teal-600 bg-teal-50">
                        <User className="h-12 w-12" />
                        <span className="text-[10px] font-bold mt-1 text-teal-600">Chưa có ảnh thẻ</span>
                      </div>
                    }
                  />
                </div>

                <h3 className="font-bold text-slate-900 text-lg mt-4">{formatTeacherNameWithTitle(teacher.name, teacher.degree) || teacher.name}</h3>
                <p className="text-slate-500 text-xs font-mono mt-1">Mã giảng viên: {teacher.id}</p>
                
                <div className="mt-4 inline-flex items-center gap-1.5 px-3 py-1 bg-teal-100 text-teal-800 text-xs rounded-full font-medium">
                  {teacher.department} • Khoa phân phối
                </div>

                <div className="mt-6 border-t border-slate-100 pt-4 text-left space-y-2.5 text-xs text-slate-600">
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-400 font-semibold">Tài khoản:</span>
                    <span className="font-mono">{teacherUsername}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400 font-semibold">Học vị / Chức danh:</span>
                    <span className="font-medium">{teacher.degree || 'Giảng viên cơ hữu'}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="lg:col-span-8 space-y-6">
              
              {/* Form 1: Contacts updates */}
              <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
                <h3 className="font-extrabold text-slate-900 border-b border-slate-100 pb-3 mb-5 flex items-center gap-2 text-base">
                  <span className="p-1 px-1.5 bg-teal-50 text-teal-600 rounded">🛈</span>
                  Thông tin cá nhân &amp; Danh tính giảng viên
                </h3>

                {profileErrorMsg && (
                  <div className="bg-rose-50 border border-rose-200 text-rose-800 text-xs p-3.5 rounded-xl mb-4 flex items-center gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    {profileErrorMsg}
                  </div>
                )}

                {profileSuccessMsg && (
                  <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs p-3.5 rounded-xl mb-4 flex items-center gap-2">
                    <CheckCircle className="h-4 w-4" />
                    {profileSuccessMsg}
                  </div>
                )}

                <form noValidate onSubmit={handleUpdateLecturerInfo} className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs font-sans">
                  <div className="space-y-1">
                    <label className="text-slate-400 font-semibold uppercase block text-[10px]">Họ và tên giảng viên</label>
                    <input
                      type="text"
                      disabled
                      value={formatTeacherNameWithTitle(teacher.name, teacher.degree) || teacher.name}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-400 text-xs cursor-not-allowed"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-slate-400 font-semibold uppercase block text-[10px]">Mã giảng viên (4 số)</label>
                    <input
                      type="text"
                      disabled
                      value={teacher.id}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-400 text-xs cursor-not-allowed font-mono"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-slate-400 font-semibold uppercase block text-[10px]">
                      Tên đăng nhập (họ tên_khoa)
                    </label>
                    <input
                      type="text"
                      disabled
                      readOnly
                      value={teacherUsername}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-500 text-xs cursor-not-allowed font-mono"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-slate-400 font-semibold uppercase block text-[10px]">
                      Email trường cấp (@hpuni.edu.vn)
                    </label>
                    <input
                      type="email"
                      disabled
                      readOnly
                      value={schoolEmail}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-500 text-xs cursor-not-allowed font-mono"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-slate-400 font-semibold uppercase block text-[10px]">Khoa trực thuộc giảng dạy</label>
                    <input
                      type="text"
                      disabled
                      value={teacher.department}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-400 text-xs cursor-not-allowed font-medium"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-slate-400 font-semibold uppercase block text-[10px]">Học vị / Chức danh</label>
                    <input
                      type="text"
                      disabled
                      value={teacher.degree || 'Giảng viên cơ hữu'}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-400 text-xs cursor-not-allowed font-medium"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-slate-600 font-bold uppercase block text-[10px]">
                      Gmail khôi phục mật khẩu (được sửa)
                    </label>
                    <input
                      type="email"
                      value={recoveryEmail}
                      onChange={(e) => setRecoveryEmail(e.target.value)}
                      placeholder="giangvien@gmail.com"
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs focus:ring-1 focus:ring-teal-500 focus:outline-none font-mono"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-slate-600 font-bold uppercase block text-[10px]">Số điện thoại liên lạc (Sinh viên đối soát)</label>
                    <input
                      type="text"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs focus:ring-1 focus:ring-teal-500 focus:outline-none"
                      placeholder="0912.xxx.xxx"
                    />
                  </div>

                  <div className="space-y-2 md:col-span-2">
                    <label className="text-slate-600 font-bold uppercase block text-[10px]">Ảnh thẻ giảng viên (Tải ảnh hoặc dán link ảnh)</label>
                    <div className="flex flex-wrap sm:flex-nowrap items-center gap-3">
                      <div className="w-12 h-12 rounded-xl overflow-hidden border border-slate-200 bg-slate-50 shrink-0 flex items-center justify-center">
                        <AvatarImage
                          src={avatarUrl.trim() || teacher.avatarUrl}
                          alt={teacher.name}
                          className="w-full h-full object-cover"
                          onStatusChange={setAvatarPreviewStatus}
                          fallback={<User className="h-5 w-5 text-slate-400" />}
                        />
                      </div>
                      <input
                        type="text"
                        value={avatarUrl}
                        onChange={(e) => setAvatarUrl(e.target.value)}
                        onBlur={() => {
                          const normalized = normalizeAvatarUrl(avatarUrl);
                          if (normalized) setAvatarUrl(normalized);
                        }}
                        className="flex-1 min-w-0 bg-white border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:ring-1 focus:ring-teal-500 focus:outline-none font-mono"
                        placeholder="Dán đường dẫn ảnh thẻ hoặc tải ảnh trực tiếp..."
                      />
                      <label className="px-3.5 py-2.5 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-700 border border-teal-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition">
                        <Upload className="h-3.5 w-3.5" />
                        Tải ảnh thẻ
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (!file) return;
                            setProfileErrorMsg('');
                            setProfileSuccessMsg('');
                            try {
                              const compressed = await compressAvatarFileToDataUrl(file);
                              setAvatarUrl(compressed);
                              if (onUpdateTeacher) {
                                onUpdateTeacher({
                                  ...teacher,
                                  avatarUrl: compressed,
                                });
                              }
                              setProfileSuccessMsg('Đã cập nhật ảnh thẻ giảng viên thành công!');
                              setTimeout(() => setProfileSuccessMsg(''), 3500);
                            } catch (err) {
                              setProfileErrorMsg(
                                err instanceof Error ? err.message : 'Không thể xử lý tệp ảnh đã chọn.'
                              );
                            }
                          }}
                        />
                      </label>
                    </div>
                    {avatarUrl.trim() && avatarPreviewStatus === 'error' && (
                      <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5">
                        Không tải được ảnh từ đường dẫn này. Nếu dùng Google Drive hãy bật quyền chia sẻ &ldquo;Bất kỳ ai có đường liên kết&rdquo;, hoặc dùng nút Tải ảnh thẻ bên cạnh.
                      </p>
                    )}
                  </div>

                  {/* HIERARCHIC ADDRESS DROPDOWN SELECTION */}
                  <div className="md:col-span-2 grid grid-cols-1 md:grid-cols-3 gap-4 border-t border-slate-100 pt-4 mt-2">
                    <div className="space-y-1">
                      <label className="text-slate-600 font-bold uppercase block text-[10px]">Tỉnh / Thành phố</label>
                      <select
                        value={province}
                        onChange={(e) => {
                          setProvince(e.target.value);
                          setCustomProvince('');
                          setDistrict('');
                          setCustomDistrict('');
                          setWard('');
                          setCustomWard('');
                        }}
                        className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs focus:ring-1 focus:ring-teal-500 focus:outline-none"
                      >
                        <option value="">-- Chọn Tỉnh / Thành --</option>
                        {provinces.map(p => (
                          <option key={p.code} value={p.code}>{p.name}</option>
                        ))}
                      </select>
                      {province === 'OTHER' && (
                        <input
                          type="text"
                          placeholder="Nhập tên Tỉnh/Thành..."
                          value={customProvince}
                          onChange={(e) => setCustomProvince(e.target.value)}
                          className="mt-1.5 w-full bg-white border border-slate-250 rounded-xl px-3 py-1.5 text-xs text-slate-800 focus:ring-1 focus:ring-teal-500 focus:outline-none"
                        />
                      )}
                    </div>

                    <div className="space-y-1">
                      <label className="text-slate-600 font-bold uppercase block text-[10px]">Quận / Huyện</label>
                      <select
                        value={district}
                        disabled={!province}
                        onChange={(e) => {
                          setDistrict(e.target.value);
                          setCustomDistrict('');
                          setWard('');
                          setCustomWard('');
                        }}
                        className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs focus:ring-1 focus:ring-teal-500 focus:outline-none disabled:bg-slate-50 disabled:text-slate-400"
                      >
                        <option value="">-- Chọn Quận / Huyện --</option>
                        {districts.map(d => (
                          <option key={d.code} value={d.code}>{d.name}</option>
                        ))}
                      </select>
                      {district === 'OTHER_DIST' && (
                        <input
                          type="text"
                          placeholder="Nhập tên Quận/Huyện..."
                          value={customDistrict}
                          onChange={(e) => setCustomDistrict(e.target.value)}
                          className="mt-1.5 w-full bg-white border border-slate-250 rounded-xl px-3 py-1.5 text-xs text-slate-800 focus:ring-1 focus:ring-teal-500 focus:outline-none"
                        />
                      )}
                    </div>

                    <div className="space-y-1">
                      <label className="text-slate-600 font-bold uppercase block text-[10px]">Phường / Xã</label>
                      <select
                        value={ward}
                        disabled={!district}
                        onChange={(e) => {
                          setWard(e.target.value);
                          setCustomWard('');
                        }}
                        className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs focus:ring-1 focus:ring-teal-500 focus:outline-none disabled:bg-slate-50 disabled:text-slate-400"
                      >
                        <option value="">-- Chọn Phường / Xã --</option>
                        {wards.map(w => (
                          <option key={w.code} value={w.code}>{w.name}</option>
                        ))}
                      </select>
                      {ward === 'OTHER_WARD' && (
                        <input
                          type="text"
                          placeholder="Nhập tên Phường/Xã..."
                          value={customWard}
                          onChange={(e) => setCustomWard(e.target.value)}
                          className="mt-1.5 w-full bg-white border border-slate-250 rounded-xl px-3 py-1.5 text-xs text-slate-800 focus:ring-1 focus:ring-teal-500 focus:outline-none"
                        />
                      )}
                    </div>
                  </div>

                  <div className="space-y-1 md:col-span-2">
                    <label className="text-slate-600 font-bold uppercase block text-[10px]">Địa chỉ cụ thể (Thôn, xóm, số nhà, đường)</label>
                    <input
                      type="text"
                      value={streetDetail}
                      onChange={(e) => setStreetDetail(e.target.value)}
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:ring-1 focus:ring-teal-500 focus:outline-none"
                      placeholder="Số 171 Phan Đăng Lưu,..."
                    />
                  </div>

                  <div className="space-y-1 md:col-span-2 text-[11px] text-slate-400 bg-slate-50 p-3 rounded-lg border border-slate-200 flex items-center gap-1">
                    <MapPin className="h-4 w-4 text-slate-400 shrink-0" />
                    <span>Địa chỉ phân giải tự động: <strong className="text-slate-700 font-medium">
                      {[
                        streetDetail.trim(),
                        ward === 'OTHER_WARD' ? customWard.trim() : (wards.find(w => w.code === ward)?.name || ''),
                        district === 'OTHER_DIST' ? customDistrict.trim() : (districts.find(d => d.code === district)?.name || ''),
                        province === 'OTHER' ? customProvince.trim() : (provinces.find(p => p.code === province)?.name || ''),
                      ].filter(Boolean).join(', ') || 'Chưa thiết lập'}
                    </strong></span>
                  </div>

                  <div className="md:col-span-2 flex justify-end pt-2">
                    <button
                      type="submit"
                      disabled={isUpdatingProfile}
                      className="px-5 py-2.5 bg-teal-700 hover:bg-teal-800 text-white rounded-xl text-xs font-bold transition active:scale-95 shadow cursor-pointer"
                    >
                      Lưu thông tin cá nhân
                    </button>
                  </div>
                </form>
              </div>

              {/* Form 2: Password Modifying */}
              <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
                <h3 className="font-extrabold text-slate-900 border-b border-slate-100 pb-3 mb-5 flex items-center gap-2 text-base">
                  <Key className="h-5 w-5 text-teal-600" />
                  Thay đổi mật khẩu tài khoản
                </h3>

                {passwordError && (
                  <div className="bg-red-50 border border-red-200 text-red-800 text-xs p-3.5 rounded-xl mb-4 flex items-center gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    {passwordError}
                  </div>
                )}

                {passwordSuccess && (
                  <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs p-3.5 rounded-xl mb-4 flex items-center gap-2">
                    <CheckCircle className="h-4 w-4 text-emerald-600 shrink-0" />
                    {passwordSuccess}
                  </div>
                )}

                <form noValidate onSubmit={handleChangePassword} className="space-y-4 text-xs">
                  <div className="space-y-1">
                    <label className="text-slate-500 font-bold uppercase block text-[10px]">Mật khẩu hiện tại:</label>
                    <div className="relative">
                      <input
                        type={showProfilePass ? 'text' : 'password'}
                        required
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        className="w-full bg-white border border-slate-200 rounded-xl pl-3 pr-10 py-2 text-xs focus:outline-none focus:ring-1 focus:ring-teal-500 font-mono"
                        placeholder="••••••••"
                      />
                      <button
                        type="button"
                        onClick={() => setShowProfilePass(v => !v)}
                        className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        {showProfilePass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="text-slate-500 font-bold uppercase block text-[10px]">Mật khẩu mới:</label>
                      <div className="relative">
                        <input
                          type={showProfileNewPass ? 'text' : 'password'}
                          required
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-xl pl-3 pr-10 py-2 text-xs focus:outline-none focus:ring-1 focus:ring-teal-500 font-mono"
                          placeholder="••••••••"
                        />
                        <button
                          type="button"
                          onClick={() => setShowProfileNewPass(v => !v)}
                          className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer"
                          title={showProfileNewPass ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                        >
                          {showProfileNewPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="text-slate-500 font-bold uppercase block text-[10px]">Nhập lại mật khẩu mới:</label>
                      <div className="relative">
                        <input
                          type={showProfileConfirmPass ? 'text' : 'password'}
                          required
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-xl pl-3 pr-10 py-2 text-xs focus:outline-none focus:ring-1 focus:ring-teal-500 font-mono"
                          placeholder="••••••••"
                        />
                        <button
                          type="button"
                          onClick={() => setShowProfileConfirmPass(v => !v)}
                          className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer"
                          title={showProfileConfirmPass ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                        >
                          {showProfileConfirmPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>
                  </div>
                  <PasswordStrengthChecklist password={newPassword} variant="light" />

                  <div className="flex justify-end pt-2">
                    <button
                      type="submit"
                      disabled={isUpdatingProfile}
                      className="px-5 py-2.5 bg-teal-700 hover:bg-teal-800 text-white rounded-xl text-xs font-bold uppercase tracking-wider transition active:scale-95 shadow cursor-pointer"
                    >
                      Ấn đổi mật khẩu
                    </button>
                  </div>
                </form>
              </div>

            </div>
          </div>
        )}

      </div>

      {zoomedPhoto && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-[100] flex items-center justify-center p-4" onClick={() => setZoomedPhoto(null)}>
          <div className="relative bg-white p-3 rounded-2xl max-w-2xl w-full overflow-hidden shadow-2xl transition-all" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-center pb-2.5 mb-2.5 border-b border-slate-100">
              <h4 className="text-slate-900 font-bold text-xs uppercase tracking-wider">Chi tiết ảnh kiểm diện camera liveness</h4>
              <button 
                onClick={() => setZoomedPhoto(null)}
                className="bg-slate-100 hover:bg-slate-200 text-slate-700 p-1.5 rounded-full cursor-pointer transition"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="overflow-hidden rounded-xl bg-slate-50 border border-slate-100 max-h-[80vh] flex items-center justify-center">
              <img src={zoomedPhoto} alt="Zoomed Live FaceID" className="max-w-full max-h-[70vh] object-contain rounded-lg" />
            </div>
            <div className="mt-3 text-center text-[10px] text-slate-400 italic">
              Ảnh quét sinh trắc học ngày kiểm diện, được áp dụng quy chuẩn vector mã hoád bảo mật eHPUni.
            </div>
          </div>
        </div>
      )}

    </PortalSidebarLayout>
  );
}
