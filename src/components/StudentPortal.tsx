/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import { 
  User, Upload, BookOpen, Calendar, Award, CheckCircle, MapPin, 
  Key, RefreshCw, Search, Check, AlertTriangle, Video, 
  HelpCircle, ShieldCheck, ArrowRight, ArrowLeft, Eye, EyeOff,
  Clock, X, LogOut, Lock
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Student, Teacher, ClassSection, AttendanceRecord, AcademicResult, FaceRecognitionLog, PlayRoom, Department } from '../types.ts';
import PortalSidebarLayout from './PortalSidebarLayout.tsx';
import AvatarImage from './AvatarImage.tsx';
import PasswordStrengthChecklist from './PasswordStrengthChecklist.tsx';
import { changeOwnPasswordRequest } from '../lib/serverApi.ts';
import { isAttendanceFinalized, describeAttendance, countSessionPeriods, CONCLUSION_TONE_CLASS } from '../lib/attendanceFinal.ts';
import { getPasswordStrengthError, isStrongPassword } from '../lib/passwordStrength.ts';
import { formatTeacherNameWithTitle, isLockedByPrimaryProgram } from '../lib/accountLock.ts';
import {
  resolveRecoveryEmail,
  resolveSchoolEmail,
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
import { checkLiveness, verifyFace, preloadFaceModels } from '../lib/faceApi.ts';
import {
  getPeriodsFromTimeSlot,
  getPeriodTimeRange,
  getAttendanceWindowStatus,
  getSeasonForDate,
} from '../lib/schedule.ts';
import {
  calculateLateMinutes,
  isSelfCheckinLocked,
  calculateAttendanceScore,
  calculateLateDeduction,
  calculatePartialAbsenceDeduction,
  SELF_CHECKIN_LOCK_AFTER_MINUTES,
} from '../lib/attendanceScoring.ts';
import { compareSessionTime, firstPeriodOf } from '../lib/sorting.ts';

export { getPeriodsFromTimeSlot, getPeriodTimeRange };

interface StudentPortalProps {
  student: Student;
  classes: ClassSection[];
  teachers?: Teacher[];
  departments?: Department[];
  rooms?: PlayRoom[];
  academicResults: AcademicResult[];
  attendanceRecords: AttendanceRecord[];
  onAddAttendance: (record: AttendanceRecord) => void;
  onUpdateStudent: (updated: Student) => void;
  onLogFaceRecognition?: (log: FaceRecognitionLog) => void;
  simulatedDeviceCamera: boolean; // toggle if we simulate webcam detection or use real one
  onLogout: () => void;
}

export default function StudentPortal({
  student,
  classes,
  teachers = [],
  departments = [],
  rooms = [],
  academicResults,
  attendanceRecords,
  onAddAttendance,
  onUpdateStudent,
  onLogFaceRecognition,
  simulatedDeviceCamera,
  onLogout
}: StudentPortalProps) {
  // Navigation active tab
  const [activeTab, setActiveTab] = useState<'profile' | 'courses' | 'timetable' | 'logs'>('courses');
  
  // Search query for courses
  const [courseSearch, setCourseSearch] = useState('');

  // First-time login registration states
  const [wizStep, setWizStep] = useState<1 | 2>(student.needsPasswordReset ? 1 : 2);
  const [wizNewPass, setWizNewPass] = useState('');
  const [wizConfPass, setWizConfPass] = useState('');
  const [showWizNewPass, setShowWizNewPass] = useState(false);
  const [showWizConfPass, setShowWizConfPass] = useState(false);
  const [wizPassErr, setWizPassErr] = useState('');

  const [wizRecoveryEmail, setWizRecoveryEmail] = useState(() => resolveRecoveryEmail(student));
  const [wizPhone, setWizPhone] = useState(student.phone || '');
  const [wizProvince, setWizProvince] = useState(() => normalizeLegacyProvinceCode(student.province));
  const [wizCustomProvince, setWizCustomProvince] = useState('');
  const [wizDistrict, setWizDistrict] = useState(student.district || '');
  const [wizCustomDistrict, setWizCustomDistrict] = useState('');
  const [wizWard, setWizWard] = useState(student.ward || '');
  const [wizCustomWard, setWizCustomWard] = useState('');
  const [wizStreet, setWizStreet] = useState(student.streetDetail || '');
  const [wizProfileErr, setWizProfileErr] = useState('');

  // Local state for personal profile edits
  const schoolEmail = resolveSchoolEmail(student);
  const [phone, setPhone] = useState(student.phone || '');
  const [recoveryEmail, setRecoveryEmail] = useState(() => resolveRecoveryEmail(student));
  const [province, setProvince] = useState(() => normalizeLegacyProvinceCode(student.province));
  const [customProvince, setCustomProvince] = useState('');
  const [district, setDistrict] = useState(student.district || '');
  const [customDistrict, setCustomDistrict] = useState('');
  const [ward, setWard] = useState(student.ward || '');
  const [customWard, setCustomWard] = useState('');
  const [streetDetail, setStreetDetail] = useState(student.streetDetail || '');
  const [dob, setDob] = useState(student.dob || '');
  const [avatarUrl, setAvatarUrl] = useState(student.avatarUrl || '');
  const [avatarPreviewStatus, setAvatarPreviewStatus] = useState<'empty' | 'loading' | 'loaded' | 'error'>('empty');
  const [isUpdatingProfile, setIsUpdatingProfile] = useState(false);
  const [profileSuccessMsg, setProfileSuccessMsg] = useState('');
  const [profileErrorMsg, setProfileErrorMsg] = useState('');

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
    const resolvedRecovery = resolveRecoveryEmail(student);
    setPhone(student.phone || '');
    setRecoveryEmail(resolvedRecovery);
    setStreetDetail(student.streetDetail || '');
    setDob(student.dob || '');
    setAvatarUrl(student.avatarUrl || '');
    setWizPhone(student.phone || '');
    setWizRecoveryEmail(resolvedRecovery);
    setWizStreet(student.streetDetail || '');

    const normProv = normalizeLegacyProvinceCode(student.province);
    setProvince(normProv);
    setCustomProvince('');
    setDistrict(student.district || '');
    setCustomDistrict('');
    setWard(student.ward || '');
    setCustomWard('');

    setWizProvince(normProv);
    setWizCustomProvince('');
    setWizDistrict(student.district || '');
    setWizCustomDistrict('');
    setWizWard(student.ward || '');
    setWizCustomWard('');
  }, [student.id]);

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
    const resolved = resolveDistrictCodeInList(student.province || province, district, districts);
    if (resolved.code !== district || resolved.custom) {
      setDistrict(resolved.code);
      setCustomDistrict(resolved.custom);
    }
  }, [districts]);

  useEffect(() => {
    if (wards.length === 0 || !ward) return;
    const resolved = resolveWardCodeInList(student.district || district, ward, wards);
    if (resolved.code !== ward || resolved.custom) {
      setWard(resolved.code);
      setCustomWard(resolved.custom);
    }
  }, [wards]);

  useEffect(() => {
    if (wizDistricts.length === 0 || !wizDistrict) return;
    const resolved = resolveDistrictCodeInList(student.province || wizProvince, wizDistrict, wizDistricts);
    if (resolved.code !== wizDistrict || resolved.custom) {
      setWizDistrict(resolved.code);
      setWizCustomDistrict(resolved.custom);
    }
  }, [wizDistricts]);

  useEffect(() => {
    if (wizWards.length === 0 || !wizWard) return;
    const resolved = resolveWardCodeInList(student.district || wizDistrict, wizWard, wizWards);
    if (resolved.code !== wizWard || resolved.custom) {
      setWizWard(resolved.code);
      setWizCustomWard(resolved.custom);
    }
  }, [wizWards]);

  // Personal detailed logs states
  const [logSubjectFilter, setLogSubjectFilter] = useState('');
  const [zoomedPhoto, setZoomedPhoto] = useState<string | null>(null);
  const [noticeModal, setNoticeModal] = useState<{ title: string; message: string } | null>(null);

  // Password change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [showNewPass, setShowNewPass] = useState(false);
  const [showConfirmPass, setShowConfirmPass] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [passwordSuccess, setPasswordSuccess] = useState('');

  // Attendance operation state
  const [activeAttendanceClass, setActiveAttendanceClass] = useState<ClassSection | null>(null);
  const [attendanceStep, setAttendanceStep] = useState<'idle' | 'scanning'>('idle');
  const [livenessStage, setLivenessStage] = useState<'LOOK_STRAIGHT' | 'TURN_LEFT' | 'TURN_RIGHT' | 'LOOK_UP' | 'SUCCESS'>('LOOK_STRAIGHT');
  const [livenessProgress, setLivenessProgress] = useState(0);
  const [scanningMessage, setScanningMessage] = useState('Đang khởi tạo camera...');
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  // Giu ban sao moi nhat cua cameraStream trong ref de stopCamera() khi
  // component unmount luon dung dung stream hien tai, khong bi "ket" o
  // gia tri null cua lan render dau (do effect cleanup unmount chi dang
  // ky 1 lan, xem effect "Clean camera up" o duoi).
  const cameraStreamRef = useRef<MediaStream | null>(null);
  useEffect(() => {
    cameraStreamRef.current = cameraStream;
  }, [cameraStream]);
  const [livenessError, setLivenessError] = useState('');

  // Trang thai do tu Python backend (face_recognition + OpenCV), goi lien
  // tuc ~2 lan/giay trong luc quet de lay goc quay dau THAT.
  const [liveFaceDetected, setLiveFaceDetected] = useState(false);
  const [detectedFaceCount, setDetectedFaceCount] = useState(0);
  const [currentYawDeg, setCurrentYawDeg] = useState(0);
  const [currentPitchDeg, setCurrentPitchDeg] = useState(0);
  const [isVerifyingOnServer, setIsVerifyingOnServer] = useState(false);
  const [attendanceSuccess, setAttendanceSuccess] = useState<{
    className: string;
    classId: string;
    time: string;
    isLate: boolean;
    lateMinutes: number;
    similarityPercent?: number;
  } | null>(null);
  const [noFaceHintVisible, setNoFaceHintVisible] = useState(false);
  const noFaceSinceRef = useRef<number | null>(null);
  const stageHoldCountRef = useRef(0);
  // Ảnh mặt CHÍNH DIỆN chụp lúc hoàn thành bước "Nhìn thẳng" - dùng làm ảnh điểm danh cho giảng viên xem
  const frontalFrameRef = useRef<string | null>(null);
  const isPollingRef = useRef(false);
  const livenessPollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Nguong goc quay dau (do) coi la "da thuc hien dong tac", do THAT bang
  // OpenCV solvePnP o Python backend - khong phai gia tri gia dinh.
  const YAW_THRESHOLD_DEG = 12;
  const PITCH_THRESHOLD_DEG = 8;
  const REQUIRED_HOLD_COUNT = 3; // so lan lien tiep server xac nhan dung goc

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animationFrameRef = useRef<number | null>(null);

  // Handle personal profile update
  const handleUpdateProfile = (e: React.FormEvent) => {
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
      setProfileErrorMsg('Link ảnh thẻ không hợp lệ. Vui lòng dán URL ảnh bắt đầu bằng https://, link Google Drive đã chia sẻ công khai, hoặc tải ảnh trực tiếp.');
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
      onUpdateStudent({
        ...student,
        phone: phone.trim(),
        email: schoolEmail,
        recoveryEmail: cleanRecovery || undefined,
        province: provValue,
        district: distValue,
        ward: wardValue,
        streetDetail: streetDetail.trim(),
        address: constructedAddress,
        avatarUrl: normalizedAvatar
      });
      setIsUpdatingProfile(false);
      setProfileSuccessMsg('Cập nhật thông tin liên hệ và địa chỉ thường trú thành công!');
      setTimeout(() => setProfileSuccessMsg(''), 4500);
    }, 500);
  };

  // Handle password change
  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError('');
    setPasswordSuccess('');

    if (!currentPassword) {
      setPasswordError('Vui lòng nhập mật khẩu hiện tại.');
      return;
    }
    const strengthErr = getPasswordStrengthError(newPassword);
    if (strengthErr) {
      setPasswordError(strengthErr);
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('Xác nhận mật khẩu mới không khớp.');
      return;
    }

    // Máy chủ kiểm tra mật khẩu hiện tại và lưu mật khẩu mới
    const res = await changeOwnPasswordRequest({ currentPassword, newPassword });
    if (!res.ok) {
      setPasswordError(res.message || 'Đổi mật khẩu thất bại. Vui lòng thử lại.');
      return;
    }

      setPasswordSuccess('Đã đổi mật khẩu thành công!');

      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');

      setTimeout(() => setPasswordSuccess(''), 4000);
  };

  // Turn off camera helper - dung cameraStreamRef (khong phai state truc
  // tiep) de luon dung dung stream moi nhat, an toan khi ham nay duoc goi
  // tu cleanup function cua effect chi dang ky 1 lan luc mount.
  const stopCamera = () => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach(track => track.stop());
      cameraStreamRef.current = null;
      setCameraStream(null);
    }
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
    if (livenessPollTimerRef.current) {
      clearTimeout(livenessPollTimerRef.current);
      livenessPollTimerRef.current = null;
    }
    isPollingRef.current = false;
    setLiveFaceDetected(false);
  };

  // Chup 1 khung hinh hien tai tu video THAT thanh JPEG data URL (dung de
  // gui len Python backend phan tich - ca cho liveness-check lien tuc va
  // cho buoc verify cuoi cung).
  //
  // Kich thuoc 480px va chat luong 0.75 (truoc la 320px/0.6) - anh qua nho
  // se khien detector HOG cua dlib kho phat hien khuon mat on dinh, gay
  // hien tuong "khong nhan dien duoc khuon mat" du nguoi dung da dua mat
  // vao khung hinh dung cach.
  const captureFrameAsDataUrl = (quality: number = 0.75): string | null => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) return null;
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = Math.round((video.videoHeight / video.videoWidth) * 480) || 360;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1); // lat ngang de khop chieu hien thi guong cua video
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', quality);
  };

  // Vong lap goi lien tuc toi Python backend (~2 lan/giay) de lay goc quay
  // dau THAT (do bang OpenCV solvePnP tren landmark cua dlib) va biet co
  // dang phat hien khuon mat trong khung hinh khong. Day la nguon du lieu
  // DUY NHAT dieu khien tien trinh kiem tra thuc the - khong con timer gia.
  const pollLivenessOnce = async () => {
    if (!isPollingRef.current) return;
    const dataUrl = captureFrameAsDataUrl(0.75);
    if (!dataUrl) {
      livenessPollTimerRef.current = setTimeout(pollLivenessOnce, 400);
      return;
    }
    try {
      const result = await checkLiveness(dataUrl);
      if (!isPollingRef.current) return; // da huy giua luc dang cho server tra loi

      if (!result.ok) {
        console.warn('[liveness-check] Server tra ve loi:', result.detail || result);
        setLiveFaceDetected(false);
      } else {
        setLiveFaceDetected(result.faceDetected);
        setDetectedFaceCount(result.faceCount);
        if (result.faceDetected) {
          setCurrentYawDeg(result.yawDeg);
          setCurrentPitchDeg(result.pitchDeg);
        }
      }
    } catch (err) {
      console.error('[liveness-check] Loi ket noi/exception khi goi Python backend:', err);
      setLiveFaceDetected(false);
    }
    if (isPollingRef.current) {
      livenessPollTimerRef.current = setTimeout(pollLivenessOnce, 400);
    }
  };

  // Start face scanning
  const startAttendanceFlow = (cls: ClassSection) => {
    if (!student.facialTemplateRegistered) {
      setNoticeModal({
        title: 'Chưa đăng ký khuôn mặt',
        message: `Sinh viên ${student.name} chưa đăng ký khuôn mặt trên hệ thống eHPUni. Vui lòng liên hệ Cán bộ đào tạo để thu thập dữ liệu khuôn mặt trước.`,
      });
      return;
    }
    const todayStr = new Date().toISOString().split('T')[0];
    const termNotStarted = cls.startDate && todayStr < cls.startDate;
    if (termNotStarted && cls.startDate) {
      setNoticeModal({
        title: 'Lớp học phần chưa bắt đầu',
        message: `Học kỳ môn học "${cls.name}" chưa chính thức bắt đầu (Ngày bắt đầu khóa học: ${new Date(cls.startDate).toLocaleDateString('vi-VN')}). Bạn không thể quét điểm danh trước hạn.`,
      });
      return;
    }
    setActiveAttendanceClass(cls);
    setAttendanceStep('scanning');
    setLivenessStage('LOOK_STRAIGHT');
    frontalFrameRef.current = null;
    setLivenessProgress(0);
    setLivenessError('');
    stageHoldCountRef.current = 0;
    noFaceSinceRef.current = null;
    setNoFaceHintVisible(false);
    setScanningMessage('Vui lòng cho phép quyền truy cập camera nếu trình duyệt yêu cầu...');

    if (simulatedDeviceCamera) {
      setLivenessError(
        'Thiết bị đang ở chế độ camera mô phỏng (do Cán bộ đào tạo cấu hình). Hệ thống điểm danh khuôn mặt thật yêu cầu camera thật — vui lòng tắt chế độ mô phỏng để tiếp tục.'
      );
      return;
    }

    preloadFaceModels(); // tải sẵn mô hình nhận diện trong lúc mở camera
    navigator.mediaDevices
      .getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' } })
      .then((stream) => {
        cameraStreamRef.current = stream;
        setCameraStream(stream);
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(err => console.log('Video play interrupted', err));
        }
        setScanningMessage('Nhìn thẳng vào camera của bạn');
        isPollingRef.current = true;
        livenessPollTimerRef.current = setTimeout(pollLivenessOnce, 600);
      })
      .catch((err) => {
        console.warn('Quyền truy cập Camera bị từ chối hoặc không có webcam.', err);
        setLivenessError(
          'Không truy cập được camera thật. Vui lòng cấp quyền camera cho trình duyệt rồi thử lại.'
        );
      });
  };

  // Tien trinh liveness THAT: cu 200ms kiem tra goc quay dau moi nhat do
  // duoc tu Python backend (cap nhat lien tuc boi pollLivenessOnce). Nguoi
  // dung phai thuc su quay dau vuot nguong goc va GIU trong vai lan kiem
  // tra lien tiep (REQUIRED_HOLD_COUNT) moi duoc tinh la da hoan thanh
  // buoc do - khong con dem thoi gian gia.
  useEffect(() => {
    if (attendanceStep !== 'scanning' || livenessStage === 'SUCCESS' || livenessError) return;

    const checkInterval = setInterval(() => {
      if (!liveFaceDetected) {
        setLivenessProgress(0);
        stageHoldCountRef.current = 0;

        // Theo doi thoi gian lien tuc KHONG phat hien duoc khuon mat; neu
        // keo dai qua lau du camera dang chay, day thuong la do anh sang
        // qua yeu/qua nguoc sang, camera bi che, hoac mat o ngoai khung
        // hinh - khong phai loi he thong. Hien goi y sau ~4 giay.
        if (noFaceSinceRef.current === null) {
          noFaceSinceRef.current = Date.now();
        } else if (Date.now() - noFaceSinceRef.current > 4000) {
          setNoFaceHintVisible(true);
        }
        return;
      }

      noFaceSinceRef.current = null;
      setNoFaceHintVisible(false);

      let stageConditionMet = false;

      if (livenessStage === 'LOOK_STRAIGHT') {
        stageConditionMet = Math.abs(currentYawDeg) < YAW_THRESHOLD_DEG && Math.abs(currentPitchDeg) < YAW_THRESHOLD_DEG;
      } else if (livenessStage === 'TURN_LEFT') {
        stageConditionMet = currentYawDeg <= -YAW_THRESHOLD_DEG;
      } else if (livenessStage === 'TURN_RIGHT') {
        stageConditionMet = currentYawDeg >= YAW_THRESHOLD_DEG;
      } else if (livenessStage === 'LOOK_UP') {
        stageConditionMet = Math.abs(currentPitchDeg) >= PITCH_THRESHOLD_DEG;
      }

      if (stageConditionMet) {
        stageHoldCountRef.current += 1;
      } else {
        stageHoldCountRef.current = Math.max(0, stageHoldCountRef.current - 1);
      }

      const progressPercent = Math.min(100, Math.round((stageHoldCountRef.current / REQUIRED_HOLD_COUNT) * 100));
      setLivenessProgress(progressPercent);

      if (stageHoldCountRef.current >= REQUIRED_HOLD_COUNT) {
        stageHoldCountRef.current = 0;
        setLivenessProgress(0);

        if (livenessStage === 'LOOK_STRAIGHT') {
          frontalFrameRef.current = captureFrameAsDataUrl(0.85);
          setLivenessStage('TURN_LEFT');
          setScanningMessage('Nhiệm vụ: Quay chậm đầu sang TRÁI (←)');
        } else if (livenessStage === 'TURN_LEFT') {
          setLivenessStage('TURN_RIGHT');
          setScanningMessage('Nhiệm vụ: Quay chậm đầu sang PHẢI (→)');
        } else if (livenessStage === 'TURN_RIGHT') {
          setLivenessStage('LOOK_UP');
          setScanningMessage('Nhiệm vụ: Ngẩng mặt lên TRÊN (↑) hoặc Cúi đầu xuống DƯỚI (↓)');
        } else if (livenessStage === 'LOOK_UP') {
          setLivenessStage('SUCCESS');
          setScanningMessage('Kiểm tra thực thể hoàn tất! Đang chụp ảnh và xác thực với server...');
        }
      }
    }, 200);

    return () => clearInterval(checkInterval);
  }, [attendanceStep, livenessStage, livenessError, liveFaceDetected, currentYawDeg, currentPitchDeg]);

  // Khi liveness hoan tat (SUCCESS), chup anh thuc + goi verifyFace len
  // Python backend de so khop voi khuon mat da dang ky.
  useEffect(() => {
    if (attendanceStep === 'scanning' && livenessStage === 'SUCCESS') {
      completeAttendance();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [livenessStage]);

  // Clean raw face scanning canvas animation
  useEffect(() => {
    if (attendanceStep !== 'scanning' || livenessStage === 'SUCCESS') {
      if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current);
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let angle = 0;
    const drawScanLine = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      
      const width = canvas.width;
      const height = canvas.height;
      const scanY = Math.sin(angle) * (height / 2) + (height / 2);
      
      // Draw circular boundary/face tracker guides
      ctx.strokeStyle = '#22c55e';
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 15]);
      ctx.beginPath();
      ctx.arc(width / 2, height / 2 - 20, 110, 0, Math.PI * 2);
      ctx.stroke();

      // Face lock crosshairs in corners
      ctx.setLineDash([]);
      ctx.strokeStyle = livenessError ? '#ef4444' : '#3b82f6';
      ctx.lineWidth = 3;
      
      const margin = 50;
      const len = 25;
      
      // Top Left Corner
      ctx.beginPath();
      ctx.moveTo(margin, margin + len); ctx.lineTo(margin, margin); ctx.lineTo(margin + len, margin); ctx.stroke();
      // Top Right Corner
      ctx.beginPath();
      ctx.moveTo(width - margin, margin + len); ctx.lineTo(width - margin, margin); ctx.lineTo(width - margin - len, margin); ctx.stroke();
      // Bottom Left Corner
      ctx.beginPath();
      ctx.moveTo(margin, height - margin - len); ctx.lineTo(margin, height - margin); ctx.lineTo(margin + len, height - margin); ctx.stroke();
      // Bottom Right Corner
      ctx.beginPath();
      ctx.moveTo(width - margin, height - margin - len); ctx.lineTo(width - margin, height - margin); ctx.lineTo(width - margin - len, height - margin); ctx.stroke();

      // Draw real-time dynamic laser scanning lines
      if (!livenessError) {
        ctx.strokeStyle = 'rgba(34, 197, 94, 0.6)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(margin, scanY);
        ctx.lineTo(width - margin, scanY);
        ctx.stroke();

        // Shadow laser line
        const grad = ctx.createLinearGradient(0, scanY - 20, 0, scanY + 20);
        grad.addColorStop(0, 'rgba(34, 197, 94, 0)');
        grad.addColorStop(0.5, 'rgba(34, 197, 94, 0.15)');
        grad.addColorStop(1, 'rgba(34, 197, 94, 0)');
        ctx.fillStyle = grad;
        ctx.fillRect(margin, scanY - 20, width - margin * 2, 40);
      }

      // Vung quet doi mau theo trang thai THAT (co dang phat hien khuon
      // mat hay khong, do Python backend tra ve) - khong con ve diem
      // landmark gia dinh cung theo tung giai doan nhu truoc.
      if (!livenessError) {
        ctx.strokeStyle = 'rgba(34, 197, 94, 0.6)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(margin, scanY);
        ctx.lineTo(width - margin, scanY);
        ctx.stroke();

        // Shadow laser line
        const grad = ctx.createLinearGradient(0, scanY - 20, 0, scanY + 20);
        grad.addColorStop(0, 'rgba(34, 197, 94, 0)');
        grad.addColorStop(0.5, 'rgba(34, 197, 94, 0.15)');
        grad.addColorStop(1, 'rgba(34, 197, 94, 0)');
        ctx.fillStyle = grad;
        ctx.fillRect(margin, scanY - 20, width - margin * 2, 40);
      }

      angle += 0.04;
      animationFrameRef.current = requestAnimationFrame(drawScanLine);
    };

    drawScanLine();

    return () => {
      if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current);
    };
  }, [attendanceStep, livenessStage, livenessError]);

  // Clean camera up khi component THAT SU unmount (khong phu thuoc
  // cameraStream - truoc day dependency [cameraStream] khien effect nay
  // chay lai cleanup MOI LAN cameraStream doi, vo tinh goi stopCamera()
  // ngay sau khi vua bat camera/polling, gay mat lien lac voi backend
  // hoan toan ma khong co loi nao hien ra).
  useEffect(() => {
    return () => stopCamera();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Submit and create finalized attendance record - goi Python backend
  // THAT de so khop khuon mat (>= 85%) truoc khi ghi nhan diem danh.
  const completeAttendance = async () => {
    if (!activeAttendanceClass) return;

    // Dung polling lien tuc truoc khi chup anh cuoi cung de verify, tranh
    // hai request cung luc tranh tai nguyen camera/backend.
    isPollingRef.current = false;
    if (livenessPollTimerRef.current) {
      clearTimeout(livenessPollTimerRef.current);
      livenessPollTimerRef.current = null;
    }

    // Chụp 3 khung hình liên tiếp (cách nhau ~0,35 giây) để xác thực chắc chắn hơn 1 ảnh
    const verifyFrames: string[] = [];
    for (let i = 0; i < 3; i++) {
      const frame = captureFrameAsDataUrl(0.9);
      if (frame) verifyFrames.push(frame);
      if (i < 2) await new Promise((r) => setTimeout(r, 350));
    }
    const liveCapturedUrl = verifyFrames[0] || null;

    if (!liveCapturedUrl) {
      setLivenessError('Không chụp được ảnh thật từ camera. Vui lòng thử lại.');
      stopCamera();
      return;
    }

    setIsVerifyingOnServer(true);

    try {
      const verifyResult = await verifyFace({
        studentId: student.id,
        classSectionId: activeAttendanceClass.id,
        imageDataUrls: verifyFrames,
      });

      setIsVerifyingOnServer(false);

      if (!verifyResult.ok) {
        onLogFaceRecognition?.({
          id: `FLOG_${Date.now()}`,
          studentId: student.id,
          classSectionId: activeAttendanceClass.id,
          timestamp: new Date().toISOString(),
          success: false,
          similarityPercent: verifyResult.similarityPercent ?? 0,
          reason: verifyResult.detail || verifyResult.reason || 'Lỗi xác thực khuôn mặt',
        });
        setLivenessError(verifyResult.detail || 'Lỗi không xác định khi xác thực khuôn mặt trên server.');
        stopCamera();
        return;
      }

      if (!verifyResult.passed) {
        onLogFaceRecognition?.({
          id: `FLOG_${Date.now()}`,
          studentId: student.id,
          classSectionId: activeAttendanceClass.id,
          timestamp: new Date().toISOString(),
          success: false,
          similarityPercent: verifyResult.similarityPercent ?? 0,
          reason: verifyResult.reason || 'Độ tương đồng chưa đạt ngưỡng',
        });
        setLivenessError(
          `KHÔNG KHỚP KHUÔN MẶT: Độ tương đồng đo được chỉ ${verifyResult.similarityPercent?.toFixed(1)}%, cần tối thiểu ${verifyResult.threshold}% để điểm danh hợp lệ. Vui lòng đảm bảo đủ ánh sáng và đúng người đã đăng ký.`
        );
        stopCamera();
        return;
      }

      onLogFaceRecognition?.({
        id: `FLOG_${Date.now()}`,
        studentId: student.id,
        classSectionId: activeAttendanceClass.id,
        timestamp: new Date().toISOString(),
        success: true,
        similarityPercent: verifyResult.similarityPercent,
      });

      // Tinh so phut di muon THAT dua tren gio hoc bat dau thuc cua buoi
      // hoc hom nay (theo dung mua he/dong), khong con gia tri co dinh.
      const nowTime = new Date();
      const todayStrForVerify = nowTime.toISOString().split('T')[0];
      const todaySessionForVerify = activeAttendanceClass.lessonSessions?.find(s => s.date === todayStrForVerify);
      const lateMins = todaySessionForVerify
        ? calculateLateMinutes(todaySessionForVerify.date, todaySessionForVerify.timeSlot, nowTime)
        : 0;

      // Qua SELF_CHECKIN_LOCK_AFTER_MINUTES phut thi khong duoc tu diem
      // danh nua, du da quet khuon mat thanh cong (chan o buoc cuoi de
      // dam bao chac chan, vi nut bam co the da hien tu truoc khi het han).
      if (isSelfCheckinLocked(lateMins)) {
        setLivenessError(
          `Đã quá ${SELF_CHECKIN_LOCK_AFTER_MINUTES} phút kể từ giờ học bắt đầu. Bạn không thể tự điểm danh nữa — vui lòng liên hệ giảng viên để được điểm danh thủ công.`
        );
        stopCamera();
        return;
      }

      // Khop khuon mat thuc (>= 85%) - ghi nhan diem danh.
      // Khong con thu thap GPS (theo yeu cau bo tinh nang dinh vi), gan
      // gia tri mac dinh 0 de khop voi type AttendanceRecord hien co.
      const isLate = (lateMins ?? 0) > 0;
      const newRec: AttendanceRecord = {
        id: `ATT_${Date.now().toString().slice(-6)}`,
        studentId: student.id,
        classSectionId: activeAttendanceClass.id,
        timestamp: new Date().toISOString(),
        status: isLate ? 'LATE' : 'PRESENT',
        lateMinutes: isLate ? (lateMins ?? 0) : undefined,
        verifiedMethod: 'FACIAL_LIVENESS',
        latitude: 0,
        longitude: 0,
        distanceMetres: 0,
        photoCaptured: frontalFrameRef.current || liveCapturedUrl,
        sessionDate: todayStrForVerify,
        checkInStatus: isLate ? 'LATE' : 'PRESENT',
        // Chỉ là điểm danh ĐẦU GIỜ - hoàn tất khi giảng viên/hệ thống chốt số liệu cuối buổi
        finalized: false,
      };

      onAddAttendance(newRec);
      stopCamera();
      setAttendanceSuccess({
        className: activeAttendanceClass.name,
        classId: activeAttendanceClass.id,
        time: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
        isLate,
        lateMinutes: lateMins ?? 0,
        similarityPercent: verifyResult.similarityPercent,
      });
    } catch (err) {
      console.error('Lỗi khi xác thực khuôn mặt:', err);
      setIsVerifyingOnServer(false);
      setLivenessError('Không xác thực được khuôn mặt do lỗi kết nối. Vui lòng kiểm tra mạng và thử lại.');
      stopCamera();
    }
  };

  const handleCancelAttendance = () => {
    stopCamera();
    setAttendanceStep('idle');
    setActiveAttendanceClass(null);
  };

  // INTERCEPT: FIRST TIME LOGIN PASSWORD RESET & PROFILE SETUP WIZARD
  // Lý lịch cá nhân BẮT BUỘC khi kích hoạt. Khi admin chỉ đặt lại mật khẩu cho người đã có lý lịch
  // -> chỉ cần đặt lại mật khẩu + Gmail (không hiện bước lý lịch).
  const profileIncomplete = !(student.phone || '').trim() || !(student.address || '').trim();
  const mustSetupProfile = Boolean(student.needsProfileSetup || (student.needsPasswordReset && profileIncomplete));
  if (student.needsPasswordReset || student.needsProfileSetup) {
    const handleWizPassSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      setWizPassErr('');
      const cleanRecovery = wizRecoveryEmail.trim();
      if (!cleanRecovery) {
        setWizPassErr('Vui lòng nhập Gmail khôi phục mật khẩu.');
        return;
      }
      if (!isValidEmailFormat(cleanRecovery)) {
        setWizPassErr('Gmail khôi phục mật khẩu không đúng định dạng (VD: tenban@gmail.com).');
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
      onUpdateStudent({
        ...student,
        email: schoolEmail,
        recoveryEmail: cleanRecovery,
        needsPasswordReset: false,
          needsProfileSetup: mustSetupProfile
      });
      
      // If profile setup is also required, move to step 2; otherwise it will resolve automatically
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
        setWizProfileErr('Vui lòng nhập số điện thoại di động.');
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

      const addressComponents = [cleanStreet, wardName, distName, provName].filter(Boolean);
      const combinedAddress = addressComponents.join(', ');

      onUpdateStudent({
        ...student,
        email: schoolEmail,
        phone: cleanPhone,
        address: combinedAddress,
        province: provValue,
        district: distValue,
        ward: wardValue,
        streetDetail: cleanStreet,
        needsProfileSetup: false
      });

      // Update state for direct access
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
          {/* Top glow */}
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-80 h-1 bg-gradient-to-r from-blue-500 via-indigo-600 to-teal-400 blur-md opacity-80" />

          <div className="text-center">
            <span className="bg-blue-900/40 text-blue-400 border border-blue-800/60 text-[10px] px-3 py-1 rounded-full font-extrabold uppercase tracking-widest font-mono">
              eHPUni Security Vault
            </span>
            <h2 className="text-xl md:text-2xl font-black text-white mt-3 tracking-tight">
              KÍCH HOẠT TÀI KHOẢN SINH VIÊN
            </h2>
            <p className="text-slate-400 text-xs mt-1">
              Bạn đang đăng nhập lần đầu tiên. Vui lòng thiết lập mật khẩu mới kèm Gmail khôi phục mật khẩu, sau đó khai báo lý lịch cá nhân (bắt buộc).
            </p>
          </div>

          {/* Stepper Display */}
          <div className="flex items-center justify-center gap-2 md:gap-4 pb-2">
            <div className={`flex items-center gap-2 ${wizStep === 1 ? 'text-blue-400' : 'text-emerald-500'}`}>
              <span className={`h-6 w-6 rounded-full flex items-center justify-center text-xs font-bold ${wizStep === 1 ? 'bg-blue-600 text-white' : 'bg-emerald-600 text-white'}`}>
                {wizStep === 2 || !student.needsPasswordReset ? <Check className="h-3.5 w-3.5" /> : '1'}
              </span>
              <span className="text-xs font-extrabold font-sans">Đặt mật khẩu &amp; Gmail</span>
            </div>
            <div className="h-0.5 w-12 bg-slate-800" />
            <div className={`flex items-center gap-2 ${wizStep === 2 ? 'text-blue-400' : 'text-slate-500'}`}>
              <span className={`h-6 w-6 rounded-full flex items-center justify-center text-xs font-bold ${wizStep === 2 ? 'bg-blue-600 text-white' : 'bg-slate-800 text-slate-400'}`}>
                2
              </span>
              <span className="text-xs font-extrabold font-sans">Lý lịch cá nhân</span>
            </div>
          </div>

          {wizStep === 1 && student.needsPasswordReset ? (
            /* STEP 1 FORM: PASSWORD RESET + RECOVERY GMAIL */
            <form onSubmit={handleWizPassSubmit} noValidate className="space-y-4 text-xs text-slate-300">
              <div className="bg-slate-900/60 p-4 border border-slate-800/60 rounded-2xl relative space-y-2">
                <h3 className="font-bold text-slate-200">Đặt mật khẩu mới &amp; Gmail khôi phục</h3>
                <p className="text-slate-400 text-[11px]">
                  Để bảo vệ an toàn danh tính, bạn bắt buộc phải đổi mật khẩu mặc định (<code className="bg-slate-800 px-1 py-0.5 rounded font-mono">password</code>) và khai báo Gmail cá nhân để khôi phục mật khẩu khi cần.
                </p>
              </div>

              {wizPassErr && (
                <div className="bg-red-950/50 border border-red-800 text-red-300 p-3.5 rounded-xl flex items-center gap-2 text-[11px]">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-red-500" />
                  {wizPassErr}
                </div>
              )}

              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="font-bold text-slate-400 block uppercase text-[10px]">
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
                    <label className="font-bold text-slate-400 block uppercase text-[10px]">
                      Gmail khôi phục mật khẩu <span className="text-rose-400">*</span>
                    </label>
                    <input
                      type="email"
                      required
                      placeholder="tensinhvien@gmail.com..."
                      value={wizRecoveryEmail}
                      onChange={(e) => setWizRecoveryEmail(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="font-bold text-slate-400 block uppercase text-[10px]">Mật khẩu mới <span className="text-rose-400">*</span></label>
                  <div className="relative">
                    <input
                      type={showWizNewPass ? 'text' : 'password'}
                      required
                      placeholder="Nhập mật khẩu riêng tư của bạn"
                      value={wizNewPass}
                      onChange={(e) => setWizNewPass(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-800 rounded-xl pl-3.5 pr-10 py-2.5 text-xs text-white focus:outline-none focus:ring-2 focus:ring-blue-500 lg:text-sm"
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
                <div className="space-y-1">
                  <label className="font-bold text-slate-400 block uppercase text-[10px]">Xác nhận mật khẩu mới <span className="text-rose-400">*</span></label>
                  <div className="relative">
                    <input
                      type={showWizConfPass ? 'text' : 'password'}
                      required
                      placeholder="Nhập lại chính xác mật khẩu"
                      value={wizConfPass}
                      onChange={(e) => setWizConfPass(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-800 rounded-xl pl-3.5 pr-10 py-2.5 text-xs text-white focus:outline-none focus:ring-2 focus:ring-blue-500 lg:text-sm"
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
                      Mật khẩu nhập lại không khớp với mật khẩu mới.
                    </p>
                  )}
                </div>
              </div>

              <div className="pt-2 flex justify-end">
                <button
                  type="submit"
                  disabled={!isStrongPassword(wizNewPass) || wizNewPass !== wizConfPass}
                  className="px-6 py-3 bg-blue-600 hover:bg-blue-700 text-white font-extrabold rounded-xl transition shadow-md flex items-center gap-1.5 active:scale-95 cursor-pointer text-xs disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-blue-600 disabled:active:scale-100"
                >
                  Lưu &amp; Tiếp Tục
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </form>
          ) : (
            /* STEP 2 FORM: PROFILE SETUP */
            <form onSubmit={handleWizProfileSubmit} noValidate className="space-y-4 text-xs text-slate-300">
              <div className="bg-slate-900/60 p-4 border border-slate-800/60 rounded-2xl space-y-1.5">
                <h3 className="font-bold text-slate-200">Khai báo lý lịch sinh viên</h3>
                <p className="text-slate-400 text-[11px]">Vui lòng điền số điện thoại và địa chỉ thường trú trước khi bấm Hoàn Tất Khai Báo (bắt buộc).</p>
              </div>

              {wizProfileErr && (
                <div className="bg-red-950/50 border border-red-800 text-red-300 p-3.5 rounded-xl flex items-center gap-2 text-[11px]">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-red-500" />
                  {wizProfileErr}
                </div>
              )}

              <div className="space-y-1">
                <label className="font-bold text-slate-400 block uppercase text-[10px]">
                  Số điện thoại di động <span className="text-rose-400">*</span>
                </label>
                <input
                  type="tel"
                  required
                  placeholder="09xx.xxx.xxx hoặc 03xx.xxx.xxx"
                  value={wizPhone}
                  onChange={(e) => setWizPhone(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="space-y-3.5 border-t border-slate-800/80 pt-3.5">
                <h4 className="font-bold text-slate-300 uppercase tracking-wide text-[10px]">Địa chỉ thường trú (Cấu trúc phân cấp)</h4>
                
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
                      className="w-full bg-slate-900 border border-slate-800 rounded-xl px-2.5 py-2 text-xs text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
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
                        className="mt-1 w-full bg-slate-900 border border-slate-800 rounded-xl px-2.5 py-1.5 text-xs text-white focus:ring-2 focus:ring-blue-500 focus:outline-none"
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
                      className="w-full bg-slate-900 border border-slate-800 rounded-xl px-2.5 py-2 text-xs text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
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
                        className="mt-1 w-full bg-slate-900 border border-slate-800 rounded-xl px-2.5 py-1.5 text-xs text-white focus:ring-2 focus:ring-blue-500 focus:outline-none"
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
                      className="w-full bg-slate-900 border border-slate-800 rounded-xl px-2.5 py-2 text-xs text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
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
                        className="mt-1 w-full bg-slate-900 border border-slate-800 rounded-xl px-2.5 py-1.5 text-xs text-white focus:ring-2 focus:ring-blue-500 focus:outline-none"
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
                    placeholder="Ví dụ: Số 24 ngõ 180 đường Phan Đăng Lưu"
                    value={wizStreet}
                    onChange={(e) => setWizStreet(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-800/80 flex justify-between items-center gap-3">
                {student.needsPasswordReset ? (
                  <button
                    type="button"
                    onClick={() => setWizStep(1)}
                    className="flex items-center gap-1 text-slate-400 hover:text-white transition cursor-pointer text-[11px]"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Quay lại đổi mật khẩu
                  </button>
                ) : <div />}

                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    className="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold rounded-xl transition shadow-md active:scale-95 cursor-pointer text-xs flex items-center gap-1"
                  >
                    <Check className="h-4 w-4" />
                    Hoàn Tất Khai Báo
                  </button>
                </div>
              </div>
            </form>
          )}

        </div>
      </div>
    );
  }

  // Filter courses by search string & enrolled state (Phân SV vào lớp)
  const filteredClasses = classes.filter(
  cls =>
    (student.enrolledClassIds || []).includes(cls.id) &&
    (
      cls.id.toLowerCase().includes(courseSearch.toLowerCase()) ||
      cls.name.toLowerCase().includes(courseSearch.toLowerCase())
    )
);

  return (
    <PortalSidebarLayout
      portalTitle="Cổng thông tin Sinh viên"
      portalSubtitle="Hệ thống Điểm danh Khuôn mặt Thời gian thực"
      roleLabel="Sinh viên eHPUni"
      accentTheme="blue"
      userName={student.name}
      userMeta={`${student.id} · ${student.classId}`}
      userAvatarUrl={student.avatarUrl}
      userFallbackIcon={<User className="h-4 w-4" />}
      navItems={[
        { id: 'courses', label: 'Điểm danh học phần', icon: <BookOpen className="h-4 w-4" /> },
        { id: 'logs', label: 'Nhật ký điểm danh', icon: <Clock className="h-4 w-4" /> },
        { id: 'timetable', label: 'Thời khóa biểu', icon: <Calendar className="h-4 w-4" /> },
        { id: 'profile', label: 'Thông tin cá nhân', icon: <User className="h-4 w-4" /> },
      ]}
      activeTab={activeTab}
      onSelectTab={(tabId) => {
        setActiveTab(tabId as 'profile' | 'courses' | 'timetable' | 'logs');
        handleCancelAttendance();
      }}
      onLogout={onLogout}
    >
      <div className="space-y-6">
        
        {/* Outer Tabs Routing switch */}
        <AnimatePresence mode="wait">
          
          {/* TAB 1: COURSE LIST & LIVE ATTENDANCE SCRIPTS */}
          {activeTab === 'courses' && (
            <motion.div
              key="courses-tab"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              transition={{ duration: 0.25 }}
              className="space-y-6"
            >
              {attendanceSuccess && (
                <div className="fixed inset-0 z-[70] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
                  <div className="bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl text-center space-y-4">
                    <div className="mx-auto h-16 w-16 rounded-full bg-emerald-100 flex items-center justify-center">
                      <CheckCircle className="h-9 w-9 text-emerald-600" />
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-lg font-extrabold text-slate-900">Điểm danh đầu giờ thành công!</h3>
                      <p className="text-sm text-slate-600">
                        {attendanceSuccess.className} <span className="font-mono text-xs text-slate-400">({attendanceSuccess.classId})</span>
                      </p>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3 text-xs text-left space-y-1.5">
                      <div className="flex justify-between">
                        <span className="text-slate-500">Thời gian</span>
                        <span className="font-bold text-slate-900">{attendanceSuccess.time}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Trạng thái</span>
                        <span className={`font-bold ${attendanceSuccess.isLate ? 'text-amber-600' : 'text-emerald-600'}`}>
                          {attendanceSuccess.isLate ? `Đi muộn ${attendanceSuccess.lateMinutes} phút` : 'Có mặt đúng giờ'}
                        </span>
                      </div>
                      {typeof attendanceSuccess.similarityPercent === 'number' && (
                        <div className="flex justify-between">
                          <span className="text-slate-500">Độ khớp khuôn mặt</span>
                          <span className="font-bold text-slate-900">{attendanceSuccess.similarityPercent.toFixed(1)}%</span>
                        </div>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      Kết quả buổi học được hoàn tất khi giảng viên điểm danh cuối giờ và chốt số liệu. Khi đó buổi học mới hiện trong Nhật ký điểm danh.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setAttendanceSuccess(null);
                        handleCancelAttendance();
                      }}
                      className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold cursor-pointer"
                    >
                      Đóng
                    </button>
                  </div>
                </div>
              )}

              {attendanceStep === 'scanning' && activeAttendanceClass ? (
                /* ACTIVE FACE LIVENESS MULTI-STAGE SCANNER */
                <div className="bg-slate-900 text-white rounded-3xl border border-slate-700 shadow-2xl p-6 md:p-8 max-w-3xl mx-auto">
                  <div className="flex justify-between items-center border-b border-slate-800 pb-4 mb-6">
                    <div>
                      <h2 className="text-lg font-bold text-white flex items-center gap-2">
                        <Video className="h-5 w-5 text-blue-400" />
                        Điểm danh: {activeAttendanceClass.name}
                      </h2>
                      <p className="text-slate-400 text-xs mt-1 font-mono">
                        Học phần: {activeAttendanceClass.id} | Giảng viên:{' '}
                        {(() => {
                          const targetCls = classes.find(c => c.id === activeAttendanceClass.id);
                          const ids = targetCls?.teacherIds?.length
                            ? targetCls.teacherIds
                            : targetCls?.teacherId
                            ? [targetCls.teacherId]
                            : [];
                          const names = ids
                            .map((tid) => {
                              const found = teachers.find((t) => t.id === tid);
                              return found ? formatTeacherNameWithTitle(found.name, found.degree) : '';
                            })
                            .filter(Boolean);
                          return names.length > 0 ? names.join(', ') : 'Chưa phân công';
                        })()}
                      </p>
                    </div>
                    <button
                      onClick={handleCancelAttendance}
                      className="px-4 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs rounded-xl font-medium transition-all text-slate-300"
                    >
                      Hủy điểm danh
                    </button>
                  </div>

                  {/* Trang thai he thong THAT: camera, Python backend */}
                  <div className="bg-blue-950/40 border border-blue-900 placeholder:text-blue-200 p-3.5 rounded-xl text-xs mb-6 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                    <div className="flex items-center gap-2.5">
                      <ShieldCheck className="h-5 w-5 text-emerald-400 shrink-0" />
                      <div>
                        <div className="font-semibold text-emerald-300">Công nghệ Liveness Check (Python: face_recognition + OpenCV)</div>
                        <div className="text-slate-400 mt-0.5">Hệ thống đo góc quay đầu thật từ camera; yêu cầu quay trái/phải/lên thật để xác nhận bạn không dùng ảnh tĩnh.</div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 flex-wrap">
                      <span className={`px-2 py-1 rounded-md text-[10px] font-bold flex items-center gap-1 ${
                        liveFaceDetected ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'
                      }`}>
                        {liveFaceDetected ? <Check className="h-3 w-3" /> : <RefreshCw className="h-3 w-3 animate-spin" />}
                        {liveFaceDetected ? 'Đang nhận diện' : 'Chờ khuôn mặt'}
                      </span>
                    </div>
                  </div>

                  {noFaceHintVisible && !livenessError && cameraStream && (
                    <div className="bg-amber-950/40 border border-amber-900 text-amber-300 text-xs p-3 rounded-xl mb-4 flex items-start gap-2">
                      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-bold">Hệ thống chưa phát hiện được khuôn mặt trong khung hình.</div>
                        <div className="mt-1 text-amber-200/90">
                          Vui lòng kiểm tra: đủ ánh sáng (tránh ngồi ngược sáng cửa sổ), camera không bị che,
                          khuôn mặt nằm giữa khung hình, và giữ khoảng cách vừa phải với màn hình (~40-60cm).
                        </div>
                      </div>
                    </div>
                  )}

                  {detectedFaceCount > 1 && !livenessError && cameraStream && (
                    <div className="bg-amber-950/40 border border-amber-900 text-amber-300 text-xs p-3 rounded-xl mb-4 flex items-start gap-2">
                      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-bold">Phát hiện nhiều hơn 1 khuôn mặt trong khung hình ({detectedFaceCount} người).</div>
                        <div className="mt-1 text-amber-200/90">
                          Để tránh nhận diện chập chờn, vui lòng đảm bảo chỉ có MỘT người trong khung hình khi điểm danh.
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Central interactive screen */}
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
                    
                    {/* Combined Camera display / scan graphics */}
                    <div className="md:col-span-7 flex justify-center">
                      <div className="relative w-full max-w-[400px] aspect-[4/3] bg-black rounded-2xl overflow-hidden border border-slate-700 shadow-inner flex items-center justify-center">
                        
                        {/* Real video tag for WebRTC stream */}
                        <video
                          ref={videoRef}
                          playsInline
                          muted
                          className={`absolute inset-0 w-full h-full object-cover transform -scale-x-100 ${
                            cameraStream ? 'opacity-100' : 'opacity-0'
                          }`}
                        />

                        {/* Overlay trang thai THAT khi camera chua san sang (khong con avatar gia lap) */}
                        {!cameraStream && (
                          <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950 p-6 text-center">
                            {livenessStage === 'SUCCESS' ? (
                              <div className="p-4 bg-emerald-500/20 rounded-full border border-emerald-500/30 text-emerald-400 animate-bounce">
                                <Check className="h-10 w-10" />
                              </div>
                            ) : (
                              <div className="relative w-28 h-28 rounded-full border border-blue-500/30 flex items-center justify-center animate-pulse">
                                <Video className="h-12 w-12 text-blue-400" />
                              </div>
                            )}
                            <span className="text-xs text-blue-300 mt-4 uppercase tracking-widest font-mono">
                              Đang khởi động camera thật...
                            </span>
                          </div>
                        )}

                        {/* Chi bao phat hien khuon mat THAT tu Python backend khi camera dang chay */}
                        {cameraStream && !livenessError && (
                          <div className="absolute top-2 left-2 z-20">
                            {liveFaceDetected ? (
                              <span className="px-2 py-1 rounded-full bg-emerald-500/90 text-white text-[10px] font-bold flex items-center gap-1">
                                <Check className="h-3 w-3" />
                                Khuôn mặt thật
                              </span>
                            ) : (
                              <span className="px-2 py-1 rounded-full bg-slate-700/90 text-white text-[10px] font-bold flex items-center gap-1">
                                <AlertTriangle className="h-3 w-3" />
                                Chưa thấy mặt
                              </span>
                            )}
                          </div>
                        )}

                        {/* Interactive HUD Guide overlay on webcam canvas */}
                        <canvas
                          ref={canvasRef}
                          className="absolute inset-0 w-full h-full pointer-events-none z-10"
                          width={400}
                          height={300}
                        />

                        {/* Center movement state guides HUD elements */}
                        {livenessStage !== 'SUCCESS' && !livenessError && (
                          <div className="absolute top-4 left-1/2 -translate-x-1/2 bg-blue-600/90 backdrop-blur-md text-white font-bold text-xs px-3 py-1 rounded-full px-4 text-center z-20 shadow-md">
                            {livenessStage === 'LOOK_STRAIGHT' && '• GIỮ THẲNG MẶT •'}
                            {livenessStage === 'TURN_LEFT' && '← QUAY ĐẦU SANG TRÁI ←'}
                            {livenessStage === 'TURN_RIGHT' && '→ QUAY ĐẦU SANG PHẢI →'}
                            {livenessStage === 'LOOK_UP' && '↑ NGẨNG CAO ĐẦU LÊN ↑'}
                          </div>
                        )}

                        {/* Fraud error warning block inside camera screen */}
                        {livenessError && (
                          <div className="absolute inset-0 bg-red-950/95 backdrop-blur-sm z-20 p-6 flex flex-col items-center justify-center text-center">
                            <AlertTriangle className="h-12 w-12 text-red-500 mb-3 animate-bounce" />
                            <h4 className="text-red-400 font-bold text-sm uppercase">Cảnh báo điểm danh không hợp lệ</h4>
                            <p className="text-slate-300 text-xs mt-2 max-w-xs">{livenessError}</p>
                            <button
                              onClick={() => {
                                setLivenessError('');
                                startAttendanceFlow(activeAttendanceClass);
                              }}
                              className="mt-4 px-4 py-1.5 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-lg transition-all"
                            >
                              Thử lại
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Checklists and instructions panels */}
                    <div className="md:col-span-5 space-y-4">
                      <div className="bg-slate-800/60 p-4 rounded-2xl border border-slate-700/60 space-y-3.5">
                        <div className="text-xs text-slate-400 uppercase tracking-wider font-semibold font-mono">
                          Trình tự kiểm tra thực thể
                        </div>

                        {/* Guided motion steps indicator list */}
                        <div className="space-y-2 text-xs">
                          <div className="flex items-center justify-between p-2 rounded-lg bg-slate-900/50">
                            <span className="flex items-center gap-2">
                              <span className={`h-4 w-4 rounded-full flex items-center justify-center text-[10px] font-bold ${
                                livenessStage !== 'LOOK_STRAIGHT' ? 'bg-emerald-500/20 text-emerald-400' : 'bg-blue-500 text-white'
                              }`}>1</span>
                              Nhìn thẳng máy ảnh
                            </span>
                            {livenessStage !== 'LOOK_STRAIGHT' ? (
                              <Check className="h-4 w-4 text-emerald-400" />
                            ) : (
                              <span className="text-[10px] text-blue-400 font-mono font-bold">{livenessProgress}%</span>
                            )}
                          </div>

                          <div className="flex items-center justify-between p-2 rounded-lg bg-slate-900/50">
                            <span className="flex items-center gap-2">
                              <span className={`h-4 w-4 rounded-full flex items-center justify-center text-[10px] font-bold ${
                                livenessStage === 'TURN_RIGHT' || livenessStage === 'LOOK_UP' || livenessStage === 'SUCCESS'
                                  ? 'bg-emerald-500/20 text-emerald-400' 
                                  : livenessStage === 'TURN_LEFT' ? 'bg-blue-500 text-white' : 'bg-slate-700 text-slate-400'
                              }`}>2</span>
                              Quay đầu sang trái
                            </span>
                            {livenessStage === 'TURN_RIGHT' || livenessStage === 'LOOK_UP' || livenessStage === 'SUCCESS' ? (
                              <Check className="h-4 w-4 text-emerald-400" />
                            ) : livenessStage === 'TURN_LEFT' ? (
                              <span className="text-[10px] text-blue-400 font-mono font-bold animate-pulse">{livenessProgress}%</span>
                            ) : null}
                          </div>

                          <div className="flex items-center justify-between p-2 rounded-lg bg-slate-900/50">
                            <span className="flex items-center gap-2">
                              <span className={`h-4 w-4 rounded-full flex items-center justify-center text-[10px] font-bold ${
                                livenessStage === 'LOOK_UP' || livenessStage === 'SUCCESS'
                                  ? 'bg-emerald-500/20 text-emerald-400' 
                                  : livenessStage === 'TURN_RIGHT' ? 'bg-blue-500 text-white' : 'bg-slate-700 text-slate-400'
                              }`}>3</span>
                              Quay đầu sang phải
                            </span>
                            {livenessStage === 'LOOK_UP' || livenessStage === 'SUCCESS' ? (
                              <Check className="h-4 w-4 text-emerald-400" />
                            ) : livenessStage === 'TURN_RIGHT' ? (
                              <span className="text-[10px] text-blue-400 font-mono font-bold animate-pulse">{livenessProgress}%</span>
                            ) : null}
                          </div>

                          <div className="flex items-center justify-between p-2 rounded-lg bg-slate-900/50">
                            <span className="flex items-center gap-2">
                              <span className={`h-4 w-4 rounded-full flex items-center justify-center text-[10px] font-bold ${
                                livenessStage === 'SUCCESS' 
                                  ? 'bg-emerald-500/20 text-emerald-400' 
                                  : livenessStage === 'LOOK_UP' ? 'bg-blue-500 text-white' : 'bg-slate-700 text-slate-400'
                              }`}>4</span>
                              Ngẩng cao đầu lên
                            </span>
                            {livenessStage === 'SUCCESS' ? (
                              <Check className="h-4 w-4 text-emerald-400" />
                            ) : livenessStage === 'LOOK_UP' ? (
                              <span className="text-[10px] text-blue-400 font-mono font-bold animate-pulse">{livenessProgress}%</span>
                            ) : null}
                          </div>
                        </div>
                      </div>

                      <div className="bg-slate-800/60 p-4 rounded-2xl border border-slate-700/60 space-y-2 text-xs">
                        <div className="text-xs text-slate-200 uppercase tracking-wider font-semibold font-mono flex items-center justify-between border-b border-slate-700 pb-1.5">
                          <span>Chỉ số đo thật từ camera</span>
                          <span className={`text-[10px] flex items-center gap-1 ${liveFaceDetected ? 'text-emerald-400' : 'text-slate-500'}`}>
                            <span className={`h-1.5 w-1.5 rounded-full animate-pulse ${liveFaceDetected ? 'bg-emerald-500' : 'bg-slate-500'}`}></span>
                            {liveFaceDetected ? 'ĐANG NHẬN DIỆN' : 'CHỜ KHUÔN MẶT'}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
                          <div className="p-2 bg-slate-900/50 rounded-lg">
                            <div className="text-slate-400 text-[10px]">Góc quay ngang (Yaw)</div>
                            <div className="font-bold text-emerald-400 mt-0.5">{currentYawDeg.toFixed(1)}°</div>
                          </div>
                          <div className="p-2 bg-slate-900/50 rounded-lg">
                            <div className="text-slate-400 text-[10px]">Góc ngẩng/cúi (Pitch)</div>
                            <div className="font-bold text-emerald-400 mt-0.5">{currentPitchDeg.toFixed(1)}°</div>
                          </div>
                          <div className="p-2 bg-slate-900/50 rounded-lg">
                            <div className="text-slate-200 text-[10px]">Công nghệ nhận diện</div>
                            <div className="font-bold text-indigo-400 mt-0.5">dlib 128-D Embedding</div>
                          </div>
                          <div className="p-2 bg-slate-900/50 rounded-lg">
                            <div className="text-slate-400 text-[10px]">Ngưỡng khớp khuôn mặt</div>
                            <div className="font-bold text-blue-400 mt-0.5">≥ 85%</div>
                          </div>
                        </div>
                      </div>

                      {/* Displaying Live instructions message */}
                      <div className="border border-slate-800 p-3.5 rounded-xl bg-slate-950 text-[11px] text-slate-400">
                        <div className="text-slate-200 font-semibold mb-1">Hướng dẫn điểm danh:</div>
                        Góc quét camera phải đủ ánh sáng, không đội mũ bảo hiểm hoặc kính râm tối màu. Giữ tư thế ổn định và chuyển hướng đầu theo đúng chỉ thị màu lam trên khuôn hình.
                      </div>
                    </div>
                  </div>

                  {/* Processing Status Bottom bar */}
                  <div className="mt-6 border-t border-slate-800 pt-5 flex items-center justify-between text-xs text-slate-400 font-mono">
                    <span className="flex items-center gap-2 text-blue-300">
                      <span className="h-2 w-2 rounded-full bg-blue-500 animate-ping"></span>
                      {isVerifyingOnServer ? 'Đang xác thực khuôn mặt (3 khung hình)...' : scanningMessage}
                    </span>
                    <span>face_recognition + OpenCV</span>
                  </div>
                </div>
              ) : (
                /* STANDBY COURSE FINDING & DISCOVER LAYOUT */
                <div className="space-y-6">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
                    <div>
                      <h2 className="text-lg font-bold text-slate-900">Danh mục đăng ký học phần kì này</h2>
                      <p className="text-sm text-slate-500 mt-0.5">Tìm học phần đã đăng ký và nhấn điểm danh đúng thời gian quy định</p>
                    </div>

                    <div className="relative w-full sm:w-72">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                      <input
                        type="text"
                        placeholder="Mã học phần, tên môn học..."
                        value={courseSearch}
                        onChange={(e) => setCourseSearch(e.target.value)}
                        className="w-full pl-9 pr-4 py-2 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  </div>

                  {/* Class Grid Items listing */}
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {filteredClasses.map((cls) => {
                      // Calculate the count of attendance logs for this user & class
                      const myClassRecs = attendanceRecords.filter(r => r.studentId === student.id && r.classSectionId === cls.id);
                      const isAlreadyPres = myClassRecs.some(r =>
                        (r.status === 'PRESENT' || r.status === 'LATE') &&
                        new Date(r.timestamp).toDateString() === new Date().toDateString()
                      );
                      const todayStr = new Date().toISOString().split('T')[0];
                      const termEnded = Boolean(cls.endDate && todayStr > cls.endDate);
                      const termNotStarted = Boolean(cls.startDate && todayStr < cls.startDate);
                      const isClassClosed = cls.status === 'CLOSED';

                      return (
                        <div key={cls.id} className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm hover:shadow-md transition-all flex flex-col justify-between">
                          <div className="p-5">
                            {/* Class status bar wrapper */}
                            <div className="flex justify-between items-start mb-4">
                              <span className="bg-slate-100 text-slate-700 font-mono text-xs px-2.5 py-1 rounded-md font-semibold border border-slate-200">
                                {cls.id}
                              </span>
                              {isAlreadyPres ? (
                                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                                  {myClassRecs.some(r => !isAttendanceFinalized(r) && new Date(r.timestamp).toDateString() === new Date().toDateString()) ? 'ĐÃ ĐIỂM DANH ĐẦU GIỜ' : 'ĐÃ ĐIỂM DANH HÔM NAY'}
                                </span>
                              ) : !termEnded && !termNotStarted && !isClassClosed ? (
                                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 animate-pulse">
                                  CHƯA ĐIỂM DANH
                                </span>
                              ) : null}
                            </div>

                            <h3 className="font-bold text-slate-900 text-base leading-snug line-clamp-2 min-h-[3rem]">
                              {cls.name}
                            </h3>

                            {/* Class Details summary lists */}
                            <div className="mt-4 space-y-2 text-xs text-slate-600 font-sans">
                              <div className="flex items-center gap-2">
                                <span className="text-slate-400 font-semibold w-16">Thời gian:</span>
                                <span className="text-slate-800">{cls.scheduleString}</span>
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="text-slate-400 font-semibold w-16">Địa điểm:</span>
                                <span className="text-slate-800 font-mono">
                                  {rooms.find(r => r.id === cls.room || r.name === cls.room)?.name || cls.room}
                                </span>
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="text-slate-400 font-semibold w-16">Số tín chỉ:</span>
                                <span className="text-slate-800 font-semibold">{cls.credits} TC</span>
                              </div>
                            </div>
                          </div>

                          {/* Action footer control per class item */}
                          <div className="p-4 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-3">
                            <div className="text-xs">
                              <span className="text-slate-500 block">Tỉ lệ tham dự</span>
                              <span className="font-bold text-slate-800">
                                {myClassRecs.filter(r => r.status === 'PRESENT').length} / {cls.totalSessions} buổi ({cls.totalSessions > 0 ? Math.round((myClassRecs.filter(r => r.status === 'PRESENT').length / cls.totalSessions) * 100) : 0}%)
                              </span>
                            </div>

                             {(() => {
                               if (isAlreadyPres) {
                                 const todayLateRec = myClassRecs.find(r =>
                                   r.status === 'LATE' && new Date(r.timestamp).toDateString() === new Date().toDateString()
                                 );
                                 return (
                                   <button
                                     disabled
                                     className={`px-4 py-2 rounded-xl text-xs font-bold border flex items-center gap-1.5 cursor-not-allowed ${
                                       todayLateRec
                                         ? 'bg-amber-100 text-amber-700 border-amber-200'
                                         : 'bg-emerald-100 text-emerald-700 border-emerald-200'
                                     }`}
                                   >
                                     <CheckCircle className="h-4 w-4" />
                                     {todayLateRec ? `Đã điểm danh (Muộn ${todayLateRec.lateMinutes ?? ''}p)` : 'Đã gửi'}
                                   </button>
                                 );
                               }

                               if (isClassClosed) {
                                 return (
                                   <button
                                     disabled
                                     className="px-4 py-2.5 bg-red-50 text-red-600 border border-red-200 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-not-allowed uppercase text-[10px]"
                                     title="Lớp học phần đã bị quản trị viên khóa."
                                   >
                                     <Lock className="h-4 w-4" />
                                     Lớp đã khóa
                                   </button>
                                 );
                               }

                               if (termEnded) {
                                 return (
                                   <button
                                     disabled
                                     className="px-4 py-2.5 bg-slate-100/80 text-slate-500 border border-slate-200 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-not-allowed uppercase text-[10px]"
                                     title={`Học phần đã kết thúc từ ngày ${new Date(cls.endDate!).toLocaleDateString('vi-VN')}.`}
                                   >
                                     <CheckCircle className="h-4 w-4 text-slate-400" />
                                     Đã kết thúc học phần
                                   </button>
                                 );
                               }

                               if (termNotStarted) {
                                 return (
                                   <button
                                     disabled
                                     className="px-4 py-2.5 bg-amber-50 text-amber-600 border border-amber-200 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-not-allowed uppercase text-[10px]"
                                     title={`Học kì dự kiến bắt đầu từ ngày ${new Date(cls.startDate!).toLocaleDateString('vi-VN')}. Chưa đến kì hạn.`}
                                   >
                                     <Calendar className="h-4 w-4" />
                                     Chưa mở lớp
                                   </button>
                                 );
                               }

                               // Check daily scheduled sessions to implement timing locking
                               const todaySession = cls.lessonSessions?.find(s => s.date === todayStr);
                               if (!todaySession) {
                                 return (
                                   <button
                                     disabled
                                     className="px-4 py-2.5 bg-slate-100/80 text-slate-400 border border-slate-200 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-not-allowed uppercase text-[10px]"
                                     title="Môn học không có lịch dạy nào được xếp lịch vào ngày hôm nay."
                                   >
                                     <Clock className="h-4 w-4 text-slate-400" />
                                     Không có tiết hôm nay
                                   </button>
                                 );
                               }

                               // Tính trạng thái cửa sổ điểm danh dùng giờ tiết học THẬT
                               // (đúng theo mùa hè 16/4-15/10 hoặc mùa đông 16/10-15/4 năm sau)
                               const now = new Date();
                               const windowStatus = getAttendanceWindowStatus(todayStr, todaySession.timeSlot, now);

                               if (!windowStatus) {
                                 return (
                                   <button
                                     disabled
                                     className="px-4 py-2.5 bg-slate-100/80 text-slate-400 border border-slate-200 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-not-allowed uppercase text-[10px]"
                                     title="Không xác định được khung giờ tiết học hợp lệ cho buổi học này."
                                   >
                                     <Clock className="h-4 w-4 text-slate-400" />
                                     Lỗi khung giờ tiết học
                                   </button>
                                 );
                               }

                               const { isTooEarly, isTooLate, openAt, startAt } = windowStatus;

                               if (isTooEarly) {
                                 const openH = String(openAt.getHours()).padStart(2, '0');
                                 const openM = String(openAt.getMinutes()).padStart(2, '0');
                                 const startH = String(startAt.getHours()).padStart(2, '0');
                                 const startM = String(startAt.getMinutes()).padStart(2, '0');
                                 return (
                                   <button
                                     disabled
                                     className="px-4 py-2.5 bg-amber-50 text-amber-700 border border-amber-200 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-not-allowed"
                                     title={`Hệ thống chỉ cho phép quét mặt điểm danh trước giờ học 15 phút. Lớp học bắt đầu lúc ${startH}:${startM}. Giờ mở điểm danh: ${openH}:${openM}.`}
                                   >
                                     <Lock className="h-4 w-4" />
                                     Sắp mở ({openH}:{openM})
                                   </button>
                                 );
                               }

                               // Sau SELF_CHECKIN_LOCK_AFTER_MINUTES phut ke tu gio hoc bat dau,
                               // sinh vien khong duoc TU quet diem danh nua - chi giang vien
                               // can thiep thu cong moi ghi nhan duoc (tranh diem danh muon tuy y).
                               const minsSinceStart = Math.floor((now.getTime() - startAt.getTime()) / 60000);
                               const isSelfCheckinClosed = minsSinceStart >= SELF_CHECKIN_LOCK_AFTER_MINUTES;

                               if (!isTooLate && isSelfCheckinClosed) {
                                 return (
                                   <button
                                     disabled
                                     className="px-4 py-2.5 bg-rose-50 text-rose-600 border border-rose-200 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-not-allowed"
                                     title={`Đã quá ${SELF_CHECKIN_LOCK_AFTER_MINUTES} phút kể từ giờ học bắt đầu. Bạn không thể tự điểm danh nữa — vui lòng liên hệ giảng viên để được điểm danh thủ công.`}
                                   >
                                     <Lock className="h-4 w-4" />
                                     Đã khóa (Quá {SELF_CHECKIN_LOCK_AFTER_MINUTES} phút)
                                   </button>
                                 );
                               }

                               if (isTooLate) {
                                 return (
                                   <button
                                     disabled
                                     className="px-4 py-2.5 bg-rose-50 text-rose-600 border border-rose-200 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-not-allowed"
                                     title="Buổi học đã chính thức kết thúc thời gian biểu. Hệ thống đã khóa điểm danh tự động."
                                   >
                                     <Clock className="h-4 w-4 text-rose-400" />
                                     Đã khóa (Quá giờ)
                                   </button>
                                 );
                               }

                               return (
                                 <button
                                   onClick={() => startAttendanceFlow(cls)}
                                   className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all shadow-sm flex items-center gap-1.5 cursor-pointer active:scale-95 animate-pulse"
                                   title="Nhấn để mở hệ thống FaceID 3D quét sinh trắc học thực tế"
                                 >
                                   <Video className="h-4 w-4" />
                                   Quét vân tay / FaceID ngay
                                 </button>
                               );
                             })()}
                          </div>
                        </div>
                      );
                    })}

                    {filteredClasses.length === 0 && (
                      <div className="col-span-1 md:col-span-3 bg-white p-12 text-center rounded-2xl border border-slate-200 space-y-3">
                        <BookOpen className="h-10 w-10 text-slate-300 mx-auto" />
                        <h4 className="font-bold text-slate-900">Không tìm thấy học phần thích hợp</h4>
                        <p className="text-slate-500 text-xs">Vui lòng kiểm tra lại từ khóa tìm kiếm của bạn</p>
                      </div>
                    )}
                  </div>

                  {/* HIGH-RES DIALOG ZOOM POPUP */}
                  {zoomedPhoto && (
                    <div className="fixed inset-0 bg-slate-950/80 z-50 flex items-center justify-center p-4 animate-fade-in">
                      <div className="bg-slate-900 border border-slate-700 rounded-3xl p-5 max-w-md w-full relative space-y-4 shadow-2xl">
                        <div className="flex justify-between items-center text-white border-b border-slate-800 pb-2">
                          <span className="text-xs font-bold uppercase tracking-wider text-teal-400">Xác thực khuôn mặt camera sinh trắc học</span>
                          <button onClick={() => setZoomedPhoto(null)} className="text-slate-400 hover:text-white p-1">
                            <X className="h-5 w-5" />
                          </button>
                        </div>
                        <div className="aspect-[4/3] bg-black rounded-2xl overflow-hidden border border-slate-800 relative">
                          <img src={zoomedPhoto} alt="" className="w-full h-full object-cover" />
                          <div className="absolute top-3 right-3 bg-emerald-600/90 text-white text-[9px] font-mono px-2 py-0.5 rounded-full uppercase tracking-widest font-black">
                            PASSED LIVENESS
                          </div>
                        </div>
                        <p className="text-[10px] text-slate-400 italic text-center">Thu nhận từ luồng camera của sinh viên tại thời điểm quét liveness chống gian lận.</p>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </motion.div>
          )}

          {/* TAB: DETAILED ATTENDANCE LOGS AS SEPARATE TAB SHEET */}
          {activeTab === 'logs' && (
            <motion.div
              key="logs-tab"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              className="space-y-6"
            >
              <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-6 space-y-6">
                <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 border-b border-slate-100 pb-4">
                  <div>
                    <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                      <Clock className="h-5 w-5 text-indigo-600" />
                      Nhật ký điểm danh học phần &amp; Chuyên cần chi tiết
                    </h3>
                    <p className="text-slate-500 text-xs mt-0.5 font-sans">Quản lý, theo dõi lịch sử điểm danh sinh học liveness và mức độ chuyên cần tổng quát của sinh viên.</p>
                  </div>

                  {/* Dropdown subject choice */}
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full lg:w-auto">
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-slate-400 font-semibold uppercase whitespace-nowrap">Lọc môn học:</span>
                      <select
                        value={logSubjectFilter}
                        onChange={(e) => setLogSubjectFilter(e.target.value)}
                        className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs text-slate-700 font-semibold focus:outline-none"
                      >
                        <option value="">-- Tất cả các môn học --</option>
                        {classes
                          .filter(c =>
                            (student.enrolledClassIds || []).includes(c.id) ||
                            attendanceRecords.some(r => r.studentId === student.id && r.classSectionId === c.id)
                          )
                          .map(c => (
                            <option key={c.id} value={c.id}>{c.name} ({c.id})</option>
                          ))}
                      </select>
                    </div>
                  </div>
                </div>

                {/* Calculating specific statistical properties */}
                {(() => {
                  const todayStr = new Date().toISOString().split('T')[0];
                  let isClassNotStarted = false;
                  let selectedClassObj = null;
                  if (logSubjectFilter) {
                    selectedClassObj = classes.find(c => c.id === logSubjectFilter);
                    if (selectedClassObj && selectedClassObj.startDate && todayStr < selectedClassObj.startDate) {
                      isClassNotStarted = true;
                    }
                  }

                  if (isClassNotStarted && selectedClassObj) {
                    return (
                      <div className="bg-amber-50 border border-amber-200 rounded-2xl p-6 text-center space-y-3">
                        <div className="w-12 h-12 bg-amber-100 rounded-full flex items-center justify-center mx-auto text-amber-600">
                          <Clock className="w-6 h-6" />
                        </div>
                        <div>
                          <h4 className="font-bold text-amber-900 text-sm">Lớp chưa mở - Chưa thể tính điểm chuyên cần</h4>
                          <p className="text-amber-700 text-xs mt-1 font-sans">
                            Học phần "{selectedClassObj.name}" dự kiến chính thức bắt đầu từ ngày <strong className="font-mono">{new Date(selectedClassObj.startDate!).toLocaleDateString('vi-VN')}</strong>.
                          </p>
                          <p className="text-slate-500 text-xs mt-1 font-sans">
                            Tính năng tổng hợp dữ liệu chuyên cần và điểm số sẽ được tự động kích hoạt khi học phần chính thức diễn ra.
                          </p>
                        </div>
                      </div>
                    );
                  }

                  // Nhật ký chỉ gồm các buổi giảng viên / hệ thống đã CHỐT số liệu
                  const personalMasterRecs = attendanceRecords.filter(r => r.studentId === student.id && isAttendanceFinalized(r));
                  const filteredLogs = personalMasterRecs.filter(r => {
                    if (logSubjectFilter && r.classSectionId !== logSubjectFilter) return false;
                    return true;
                  });

                  const totalActive = filteredLogs.length;
                  const presentCount = filteredLogs.filter(r => r.status === 'PRESENT').length;
                  const lateCount = filteredLogs.filter(r => r.status === 'LATE').length;
                  const excusedAbsentCount = filteredLogs.filter(r => r.status === 'ABSENT' && r.isExcused).length;
                  const unexcusedAbsentCount = filteredLogs.filter(r => r.status === 'ABSENT' && !r.isExcused).length;

                  // Deductions - dung module dung chung (cong thuc moi: muon
                  // tinh theo bac 5 phut, -0.2d/bac; tu 30 phut tro di -1.0d co dinh)
                  const lateDeductions = filteredLogs
                    .filter(r => r.status === 'LATE')
                    .reduce((sum, r) => sum + calculateLateDeduction(r.lateMinutes || 0), 0);

                  // Unexcused: -1.0; Excused: -0.5
                  // Quy tac: chua diem danh lan nao => 0/10 (chua co du lieu
                  // de tinh chuyen can). Ngay sau lan diem danh dau tien,
                  // diem bat dau tu 10 roi tru dan theo vi pham.
                  const finalScore = calculateAttendanceScore(filteredLogs);
                  // Trừ do vắng: vắng cả buổi (1,0 / 0,5 có phép) + vắng một phần số tiết (theo tỷ lệ)
                  const absenceDeductions =
                    Math.round(
                      (unexcusedAbsentCount * 1.0 +
                        excusedAbsentCount * 0.5 +
                        filteredLogs
                          .filter(r => r.status !== 'ABSENT')
                          .reduce((sum, r) => sum + calculatePartialAbsenceDeduction(r.absentPeriods, r.totalPeriods), 0)) *
                        100
                    ) / 100;

                  const attendanceRate = totalActive > 0 ? Math.round(((presentCount + lateCount) / totalActive) * 100) : 100;

                  return (
                    <>
                      {/* Mini Grid counters summary */}
                      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                        <div className="bg-emerald-50 border border-emerald-100 rounded-xl p-3 text-center">
                          <span className="text-[10px] text-emerald-600 block font-bold uppercase">Có mặt</span>
                          <span className="text-xl font-black text-emerald-800 font-mono inline-block mt-1">{presentCount} buổi</span>
                        </div>
                        <div className="bg-amber-50 border border-amber-100 rounded-xl p-3 text-center">
                          <span className="text-[10px] text-amber-600 block font-bold uppercase">Đi muộn</span>
                          <span className="text-xl font-black text-amber-800 font-mono inline-block mt-1">{lateCount} buổi</span>
                        </div>
                        <div className="bg-teal-50 border border-teal-100 rounded-xl p-3 text-center">
                          <span className="text-[10px] text-teal-600 block font-bold uppercase">Vắng có phép</span>
                          <span className="text-xl font-black text-teal-800 font-mono inline-block mt-1">{excusedAbsentCount} buổi</span>
                        </div>
                        <div className="bg-red-50 border border-red-100 rounded-xl p-3 text-center">
                          <span className="text-[10px] text-red-600 block font-bold uppercase">Vắng không phép</span>
                          <span className="text-xl font-black text-red-800 font-mono inline-block mt-1">{unexcusedAbsentCount} buổi</span>
                        </div>
                        <div className="bg-indigo-50 border border-indigo-100 rounded-xl p-3 text-center col-span-2 md:col-span-1">
                          <span className="text-[10px] text-indigo-600 block font-bold uppercase">Điểm chuyên cần</span>
                          {logSubjectFilter ? (
                            <span className={`text-xl font-black font-mono inline-block mt-1 ${finalScore >= 8 ? 'text-emerald-700' : finalScore >= 5 ? 'text-amber-700' : 'text-red-700'}`}>{finalScore} / 10</span>
                          ) : (
                            <span className="text-[10px] text-slate-400 font-semibold italic inline-block mt-1.5 leading-snug">
                              Chọn 1 môn học cụ thể để xem điểm chuyên cần
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="bg-slate-50 border border-slate-100 rounded-xl p-3.5 text-[11px] text-slate-500 flex items-center justify-between flex-wrap gap-2">
                        <span>Tỷ lệ lên lớp thực tế (Có mặt + Đi muộn): <strong className="text-slate-800 font-bold">{attendanceRate}%</strong></span>
                        {logSubjectFilter ? (
                          <span>Trừ chuyên cần đi muộn: <strong className="text-slate-800 font-mono">-{lateDeductions}đ</strong> | Trừ vắng học: <strong className="text-slate-800 font-mono">-{absenceDeductions}đ</strong></span>
                        ) : (
                          <span className="text-amber-600 font-semibold flex items-center gap-1">
                            <AlertTriangle className="h-3.5 w-3.5" />
                            Điểm chuyên cần được tính riêng theo từng môn học (lịch học khác nhau giữa các môn) — vui lòng chọn 1 môn cụ thể ở trên để xem điểm chính xác.
                          </span>
                        )}
                      </div>

                      {/* Attendance Table */}
                      <div className="overflow-x-auto rounded-xl border border-slate-100 bg-white shadow-sm">
                        <table className="w-full text-center text-xs border-collapse">
                          <thead>
                            <tr className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-100 uppercase tracking-wider text-[10px]">
                              <th className="px-4 py-3.5 min-w-[180px] text-center">Môn học học phần</th>
                              <th className="px-4 py-3.5 w-32 text-center whitespace-nowrap">Ngày học</th>
                              <th className="px-4 py-3.5 w-24 text-center whitespace-nowrap">Giờ vào</th>
                              <th className="px-4 py-3.5 min-w-[170px] text-center">Điểm danh đầu giờ / Mô tả</th>
                              <th className="px-4 py-3.5 w-44 text-center whitespace-nowrap">Điểm danh cuối giờ</th>
                              <th className="px-4 py-3.5 w-44 text-center whitespace-nowrap">Kết quả điểm danh</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 text-slate-700">
                            {filteredLogs.map(rec => {
                              const clsObj = classes.find(c => c.id === rec.classSectionId);
                              const formattedTime = new Date(rec.timestamp).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
                              const formattedDate = new Date(rec.timestamp).toLocaleDateString('vi-VN');
                              const recDate = rec.sessionDate || formattedDate;
                              const totalP =
                                rec.totalPeriods ||
                                countSessionPeriods(clsObj?.lessonSessions?.find(x => x.date === rec.sessionDate)?.timeSlot || rec.sessionTimeSlot);
                              const conclusion = describeAttendance(rec, totalP);
                              const headStatus = rec.checkInStatus || rec.status;
                              const absentP = rec.absentPeriods || 0;

                              return (
                                <tr key={rec.id} className="hover:bg-slate-50/40">
                                  <td className="px-4 py-3.5 align-middle text-center font-bold text-slate-900">{clsObj ? clsObj.name : rec.classSectionId}</td>
                                  <td className="px-4 py-3.5 align-middle text-center font-mono whitespace-nowrap">{recDate}</td>
                                  <td className="px-4 py-3.5 align-middle text-center text-indigo-700 font-bold font-mono whitespace-nowrap">{formattedTime}</td>
                                  <td className="px-4 py-3.5 align-middle text-center text-slate-600 text-[11px]">
                                    {headStatus === 'ABSENT' ? (
                                      <span className="text-red-500 font-semibold block">✖ Vắng đầu giờ{rec.isExcused ? ' (có phép)' : ''}</span>
                                    ) : (
                                      <div className="space-y-0.5">
                                        <span className={`${headStatus === 'LATE' ? 'text-amber-700' : 'text-emerald-700'} font-semibold block`}>
                                          {headStatus === 'LATE' ? `⏰ Đi muộn ${rec.lateMinutes ?? 0} phút` : '✓ Có mặt đầu giờ'}
                                        </span>
                                        <span className="text-slate-400 text-[10px] block italic text-center">
                                          ({rec.verifiedMethod === 'FACIAL_LIVENESS' ? 'Nhận diện khuôn mặt' : 'Giảng viên điểm danh'})
                                        </span>
                                      </div>
                                    )}
                                  </td>
                                  <td className="px-4 py-3.5 align-middle text-center text-slate-600 whitespace-nowrap">
                                    {headStatus === 'ABSENT' ? (
                                      <span className="text-slate-400 font-semibold">Vắng cả buổi</span>
                                    ) : rec.status === 'ABSENT' || absentP > 0 ? (
                                      <span className="text-red-500 font-semibold">
                                        ✖ Vắng {rec.status === 'ABSENT' ? totalP || '' : absentP}{totalP ? `/${totalP}` : ''} tiết
                                      </span>
                                    ) : (
                                      <span className="text-emerald-700 font-semibold">✓ Có mặt đủ{totalP ? ` ${totalP}/${totalP} tiết` : ''}</span>
                                    )}
                                  </td>
                                  <td className="px-4 py-3.5 align-middle text-center whitespace-nowrap">
                                    <span className={`inline-block px-2.5 py-1 rounded-md text-[10px] font-bold border whitespace-normal leading-snug ${CONCLUSION_TONE_CLASS[conclusion.tone]}`}>
                                      {conclusion.text}
                                    </span>
                                  </td>
                                </tr>
                              );
                            })}

                            {filteredLogs.length === 0 && (
                              <tr>
                                <td colSpan={6} className="text-center p-8 text-slate-400 italic">Không có dữ liệu nhật ký điểm danh nào tương ứng.</td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </>
                  );
                })()}
              </div>
            </motion.div>
          )}

          {/* TAB 2: PERSONAL INFORMATION & PASS CONTROLS */}
          {activeTab === 'profile' && (
            <motion.div
              key="profile-tab"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              className="grid grid-cols-1 lg:grid-cols-12 gap-8"
            >
              {(() => {
                const studentDeptObj = departments.find(d => d.name === student.department);
                const hasDepartmentMajors = Boolean(studentDeptObj && studentDeptObj.majors && studentDeptObj.majors.length > 0);
                const displayStudentAvatar = avatarUrl.trim() || student.avatarUrl || student.facialCapturedImage || '';

                return (
                  <>
                    <div className="lg:col-span-4 space-y-6">
                      {/* Visual student profile card with registered facial ID image */}
                      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm text-center">
                        <div className="relative w-32 h-32 mx-auto rounded-2xl overflow-hidden border-2 border-slate-200 shadow-md bg-blue-50 flex items-center justify-center">
                          <AvatarImage
                            src={displayStudentAvatar}
                            alt={student.name}
                            className="w-full h-full object-cover"
                            fallback={
                              <div className="w-full h-full flex flex-col items-center justify-center text-blue-600 bg-blue-50">
                                <User className="h-12 w-12" />
                                <span className="text-[10px] font-bold mt-1 text-blue-500">Chưa có ảnh thẻ</span>
                              </div>
                            }
                          />
                        </div>

                        <h3 className="font-bold text-slate-900 text-lg mt-4">{student.name}</h3>
                        <p className="text-slate-500 text-xs font-mono mt-1">MSV: {student.id}</p>
                        
                        <div className="mt-4 inline-flex items-center gap-1.5 px-3 py-1 bg-blue-100 text-blue-800 text-xs rounded-full font-medium">
                          {student.classId} • Lớp Chính quy
                        </div>

                        {student.department && (
                          <div className="mt-3 text-xs text-slate-600 space-y-0.5">
                            <div>
                              Khoa: <strong className="text-slate-800">{student.department}</strong>
                            </div>
                            {hasDepartmentMajors && (
                              <div>
                                Chuyên ngành: <strong className="text-blue-700">{student.major || 'Chưa cập nhật'}</strong>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Registered Face ID detail status */}
                        <div className="mt-6 border-t border-slate-100 pt-5 space-y-3.5 text-left">
                          <div className="flex justify-between items-center text-xs">
                            <span className="text-slate-400 font-semibold font-sans">Trực Thể Khuôn Mặt:</span>
                            {student.facialTemplateRegistered ? (
                              <span className="bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-md border border-emerald-200 font-bold text-[10px]">
                                ĐÃ KÝ DANH (ACTIVE)
                              </span>
                            ) : (
                              <span className="bg-amber-50 text-amber-700 px-2 py-0.5 rounded-md border border-amber-200 font-bold text-[10px]">
                                CHƯA CÓ DỮ LIỆU
                              </span>
                            )}
                          </div>
                          {student.facialRegisteredAt && (
                            <div className="text-[10px] text-slate-400 font-mono flex justify-between">
                              <span>Thời điểm thu thập:</span>
                              <span>{new Date(student.facialRegisteredAt).toLocaleDateString('vi-VN')}</span>
                            </div>
                          )}

                          {student.facialCapturedImage && (
                            <div className="mt-3">
                              <span className="text-slate-400 text-xs font-semibold block mb-2">Ảnh mẫu thu thập (Cán bộ quản lý):</span>
                              <div className="w-full h-32 rounded-xl bg-slate-50 border border-slate-200 overflow-hidden relative group">
                                <img
                                  src={student.facialCapturedImage}
                                  alt="Registered face ID"
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover grayscale brightness-90 group-hover:grayscale-0 transition-all duration-300"
                                />
                                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 to-transparent flex items-end p-2.5">
                                  <span className="text-[9px] text-slate-200 font-mono tracking-wider flex items-center gap-1">
                                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                                    ENC_VECTOR_LOCK_256B
                                  </span>
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Personal Edit Info Actions */}
                    <div className="lg:col-span-8 space-y-6">
                      
                      {/* Form 1: General Student Details Editing */}
                      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
                        <h3 className="font-bold text-slate-900 border-b border-slate-100 pb-3 mb-5 flex items-center gap-2 text-base">
                          <User className="h-5 w-5 text-blue-600" />
                          Cập nhật thông tin sinh viên
                        </h3>

                        {profileErrorMsg && (
                          <div className="bg-rose-50 border border-rose-200 text-rose-800 text-xs p-3.5 rounded-xl mb-4 flex items-center gap-2">
                            <AlertTriangle className="h-4 w-4 shrink-0" />
                            {profileErrorMsg}
                          </div>
                        )}

                        {profileSuccessMsg && (
                          <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs p-3.5 rounded-xl mb-4 flex items-center gap-2">
                            <CheckCircle className="h-4 w-4" />
                            {profileSuccessMsg}
                          </div>
                        )}

                        <form noValidate onSubmit={handleUpdateProfile} className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div className="space-y-1">
                            <label className="text-xs text-slate-400 font-semibold uppercase">Họ và tên</label>
                            <input
                              type="text"
                              disabled
                              value={student.name}
                              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm text-slate-400 cursor-not-allowed"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="text-xs text-slate-400 font-semibold uppercase">Tên đăng nhập (Mã sinh viên)</label>
                            <input
                              type="text"
                              disabled
                              readOnly
                              value={student.id}
                              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm text-slate-500 font-mono cursor-not-allowed"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="text-xs text-slate-400 font-semibold uppercase">Ngày sinh (Không được sửa)</label>
                            <input
                              type="date"
                              disabled
                              value={dob}
                              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm text-slate-400 cursor-not-allowed"
                            />
                          </div>
                          <div className={hasDepartmentMajors ? 'space-y-1' : 'space-y-1 md:col-span-2'}>
                            <label className="text-xs text-slate-400 font-semibold uppercase">Khoa đào tạo</label>
                            <input
                              type="text"
                              disabled
                              value={student.department || '—'}
                              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm text-slate-500 cursor-not-allowed"
                            />
                          </div>
                          {hasDepartmentMajors && (
                            <div className="space-y-1">
                              <label className="text-xs text-slate-400 font-semibold uppercase">Chuyên ngành</label>
                              <input
                                type="text"
                                disabled
                                value={student.major || 'Chưa cập nhật'}
                                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm text-slate-500 cursor-not-allowed"
                              />
                            </div>
                          )}
                          {(student.extraPrograms || []).length > 0 && (
                            <div className="space-y-2 md:col-span-2">
                              <label className="text-xs text-slate-400 font-semibold uppercase">Chương trình học thêm</label>
                              <div className="space-y-2">
                                {(student.extraPrograms || []).map((p, idx) => {
                                  const lockedByMain = isLockedByPrimaryProgram(student.academicStatus);
                                  return (
                                    <div
                                      key={p.id}
                                      className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm text-slate-600 flex flex-wrap items-center gap-x-3 gap-y-1"
                                    >
                                      <span className="font-bold text-indigo-700">Chương trình {idx + 2}</span>
                                      <span>Khoa: {p.department}</span>
                                      {p.major && <span>Chuyên ngành: {p.major}</span>}
                                      {p.cohort && <span>Khóa: {p.cohort}</span>}
                                      <span>Lớp: {p.classId || 'Chưa phân lớp'}</span>
                                      <span className={lockedByMain ? 'text-red-600 font-semibold' : 'font-semibold'}>
                                        {lockedByMain ? 'Khóa theo ngành chính' : p.academicStatus || 'Đang học'}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                          <div className="space-y-1">
                            <label className="text-xs text-slate-400 font-semibold uppercase">Email trường cấp (@hpuni.edu.vn)</label>
                            <input
                              type="email"
                              disabled
                              readOnly
                              value={schoolEmail}
                              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm text-slate-500 font-mono cursor-not-allowed"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="text-xs text-slate-400 font-semibold uppercase">Gmail khôi phục mật khẩu (được sửa)</label>
                            <input
                              type="email"
                              value={recoveryEmail}
                              onChange={(e) => setRecoveryEmail(e.target.value)}
                              className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono"
                              placeholder="tensinhvien@gmail.com"
                            />
                          </div>
                          <div className="space-y-1 md:col-span-2">
                            <label className="text-xs text-slate-400 font-semibold uppercase">Số điện thoại (được sửa)</label>
                            <input
                              type="text"
                              value={phone}
                              onChange={(e) => setPhone(e.target.value)}
                              className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                              placeholder="091xxxxxxx"
                            />
                          </div>
                          
                          <div className="space-y-2 md:col-span-2">
                            <label className="text-xs text-slate-400 font-semibold uppercase">Ảnh thẻ sinh viên (Tải ảnh hoặc dán link ảnh)</label>
                            <div className="flex flex-wrap sm:flex-nowrap items-center gap-3">
                              <div className="w-12 h-12 rounded-xl overflow-hidden border border-slate-200 bg-slate-50 shrink-0 flex items-center justify-center">
                                <AvatarImage
                                  src={displayStudentAvatar}
                                  alt={student.name}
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
                                className="flex-1 min-w-0 bg-white border border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono"
                                placeholder="Dán đường dẫn ảnh thẻ hoặc tải ảnh trực tiếp..."
                              />
                              <label className="px-3.5 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition">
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
                                      onUpdateStudent({
                                        ...student,
                                        avatarUrl: compressed,
                                      });
                                      setProfileSuccessMsg('Đã cập nhật ảnh thẻ sinh viên thành công!');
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
                        <label className="text-xs text-slate-400 font-semibold uppercase">Tỉnh / Thành phố</label>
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
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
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
                            className="mt-1.5 w-full bg-white border border-slate-250 rounded-xl px-3 py-1.5 text-xs text-slate-800 focus:ring-2 focus:ring-blue-500 focus:outline-none"
                          />
                        )}
                      </div>

                      <div className="space-y-1">
                        <label className="text-xs text-slate-400 font-semibold uppercase">Quận / Huyện</label>
                        <select
                          value={district}
                          disabled={!province}
                          onChange={(e) => {
                            setDistrict(e.target.value);
                            setCustomDistrict('');
                            setWard('');
                            setCustomWard('');
                          }}
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-slate-50 disabled:text-slate-400"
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
                            className="mt-1.5 w-full bg-white border border-slate-250 rounded-xl px-3 py-1.5 text-xs text-slate-800 focus:ring-2 focus:ring-blue-500 focus:outline-none"
                          />
                        )}
                      </div>

                      <div className="space-y-1">
                        <label className="text-xs text-slate-400 font-semibold uppercase">Phường / Xã</label>
                        <select
                          value={ward}
                          disabled={!district}
                          onChange={(e) => {
                            setWard(e.target.value);
                            setCustomWard('');
                          }}
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-slate-50 disabled:text-slate-400"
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
                            className="mt-1.5 w-full bg-white border border-slate-250 rounded-xl px-3 py-1.5 text-xs text-slate-800 focus:ring-2 focus:ring-blue-500 focus:outline-none"
                          />
                        )}
                      </div>
                    </div>

                    <div className="space-y-1 md:col-span-2">
                      <label className="text-xs text-slate-400 font-semibold uppercase">Địa chỉ cụ thể (Thôn, xóm, số nhà, đường)</label>
                      <input
                        type="text"
                        value={streetDetail}
                        onChange={(e) => setStreetDetail(e.target.value)}
                        className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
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

                    <div className="md:col-span-2 pt-3 flex justify-end">
                      <button
                        type="submit"
                        disabled={isUpdatingProfile}
                        className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all shadow-sm flex items-center gap-2 active:scale-95 cursor-pointer"
                      >
                        {isUpdatingProfile ? <RefreshCw className="h-4 w-4 animate-spin" /> : null}
                        Lưu thay đổi liên lạc
                      </button>
                    </div>
                  </form>
                </div>

                {/* Form 2: Password Modifying */}
                <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
                  <h3 className="font-bold text-slate-900 border-b border-slate-100 pb-3 mb-5 flex items-center gap-2 text-base">
                    <Key className="h-5 w-5 text-blue-600" />
                    Thay đổi mật khẩu tài khoản
                  </h3>

                  {passwordError && (
                    <div className="bg-red-50 border border-red-200 text-red-800 text-xs p-3.5 rounded-xl mb-4 flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      {passwordError}
                    </div>
                  )}

                  {passwordSuccess && (
                    <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs p-3.5 rounded-xl mb-4 flex items-center gap-2">
                      <CheckCircle className="h-4 w-4 text-emerald-600 shrink-0" />
                      {passwordSuccess}
                    </div>
                  )}

                  <form noValidate onSubmit={handleChangePassword} className="space-y-4">
                    <div className="space-y-1 relative">
                      <label className="text-xs text-slate-400 font-semibold uppercase block">Mật khẩu hiện tại</label>
                      <input
                        type={showPass ? 'text' : 'password'}
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 pr-10"
                        placeholder="••••••••"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPass(!showPass)}
                        className="absolute right-3 top-8 text-slate-400 hover:text-slate-600"
                      >
                        {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-1">
                        <label className="text-xs text-slate-400 font-semibold uppercase">Mật khẩu mới</label>
                        <div className="relative">
                          <input
                            type={showNewPass ? 'text' : 'password'}
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                            placeholder="Tối thiểu 8 ký tự, đủ loại ký tự"
                          />
                          <button
                            type="button"
                            onClick={() => setShowNewPass((v) => !v)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                            title={showNewPass ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                          >
                            {showNewPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                        </div>
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs text-slate-400 font-semibold uppercase">Nhập lại mật khẩu mới</label>
                        <div className="relative">
                          <input
                            type={showConfirmPass ? 'text' : 'password'}
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                            placeholder="Mật khẩu khớp nhau"
                          />
                          <button
                            type="button"
                            onClick={() => setShowConfirmPass((v) => !v)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                            title={showConfirmPass ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                          >
                            {showConfirmPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                        </div>
                      </div>
                    </div>
                    <PasswordStrengthChecklist password={newPassword} variant="light" />

                    <div className="pt-2 flex justify-end">
                      <button
                        type="submit"
                        className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all shadow-sm active:scale-95 cursor-pointer"
                      >
                        Đổi mật khẩu
                      </button>
                    </div>
                  </form>
                </div>

              </div>
                  </>
                );
              })()}
            </motion.div>
          )}

          {/* TAB 3: WEEKLY TIMETABLE SCHEDULE & TEACHER CALENDAR */}
          {activeTab === 'timetable' && (
            <motion.div
              key="timetable-tab"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              className="space-y-6"
            >
              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
                <h3 className="font-bold text-slate-900 text-lg">Thời khóa biểu tuần chính quy</h3>
                <p className="text-xs text-slate-500 mt-1">Lịch học chi tiết được chia theo từng tuần thực học của sinh viên ({student.name}) trong học kỳ.</p>
                
                {/* Weekly calculated schedule groupings */}
                {(() => {
                  const enrolledClasses = classes.filter(c => (student.enrolledClassIds || []).includes(c.id));
                  const allSessions: { session: any; classSection: ClassSection }[] = [];
                  
                  enrolledClasses.forEach(cls => {
                    if (cls.lessonSessions) {
                      cls.lessonSessions.forEach(sess => {
                        allSessions.push({ session: sess, classSection: cls });
                      });
                    }
                  });

                  if (allSessions.length === 0) {
                    return (
                      <div className="p-12 text-center text-slate-400 italic bg-slate-50 mt-4 rounded-xl border border-slate-100">
                        Không có lịch học nào được phân bổ trong cơ sở dữ liệu.
                      </div>
                    );
                  }

                  // Sort by date
                  allSessions.sort((a, b) => compareSessionTime(a.session, b.session));

                  // Calculate relative Mon for Week 1 using safe local parts constructor
                  const firstDateStr = allSessions[0].session.date;
                  const [fY, fM, fD] = firstDateStr.split('-').map(Number);
                  const firstDateLocal = new Date(fY, fM - 1, fD, 12, 0, 0, 0);
                  const fDay = firstDateLocal.getDay();
                  const fDiff = firstDateLocal.getDate() - fDay + (fDay === 0 ? -6 : 1);
                  const firstMonday = new Date(firstDateLocal.getFullYear(), firstDateLocal.getMonth(), fDiff, 12, 0, 0, 0);
                  firstMonday.setHours(0, 0, 0, 0);

                  // Group by week relative to firstMonday
                  const weeksMap: Record<number, { session: any, classSection: ClassSection }[]> = {};
                  allSessions.forEach(item => {
                    const [sY, sM, sD] = item.session.date.split('-').map(Number);
                    const sDate = new Date(sY, sM - 1, sD, 12, 0, 0, 0);
                    sDate.setHours(0, 0, 0, 0);
                    const deltaMs = sDate.getTime() - firstMonday.getTime();
                    const weekIdx = Math.max(1, Math.round(deltaMs / (7 * 24 * 3600 * 1000)) + 1);
                    if (!weeksMap[weekIdx]) weeksMap[weekIdx] = [];
                    weeksMap[weekIdx].push(item);
                  });

                  const sortedWeekNumbers = Object.keys(weeksMap).map(Number).sort((a, b) => a - b);

                  return (
                    <div className="space-y-8 mt-6">
                      {sortedWeekNumbers.map(wkNum => {
                        const weekSessions = weeksMap[wkNum];
                        
                        // Calculate dates for Mon to Sun of this week
                        const weekMon = new Date(firstMonday.getTime() + (wkNum - 1) * 7 * 24 * 3600 * 1000);
                        
                        return (
                          <div key={wkNum} className="border border-slate-200 rounded-2xl p-5 bg-white space-y-4 shadow-sm hover:shadow-md transition">
                            <h4 className="font-extrabold text-blue-700 text-sm border-b border-blue-50 pb-2">
                              📅 TUẦN THỰC HỌC SỐ {wkNum} <span className="text-slate-400 font-normal font-mono text-xs">({weekMon.toLocaleDateString('vi-VN')} - {new Date(weekMon.getTime() + 6 * 24 * 3600 * 1000).toLocaleDateString('vi-VN')})</span>
                            </h4>

                            <div className="grid grid-cols-1 md:grid-cols-7 gap-4">
                              {[2, 3, 4, 5, 6, 7, 8].map((dayNum, realIdx) => {
                                const thisDay = new Date(weekMon.getTime() + realIdx * 24 * 3600 * 1000);
                                const y = thisDay.getFullYear();
                                const m = String(thisDay.getMonth() + 1).padStart(2, '0');
                                const d = String(thisDay.getDate()).padStart(2, '0');
                                const dateStr = `${y}-${m}-${d}`;
                                const dayName = realIdx === 6 ? 'Chủ Nhật' : `Thứ ${dayNum}`;
                                
                                // Find and sort matching sessions strictly by timeslot sequentially
                                const daysSessions = weekSessions
                                  .filter(s => s.session.date === dateStr)
                                  .sort((a, b) => firstPeriodOf(a.session.timeSlot) - firstPeriodOf(b.session.timeSlot));

                                return (
                                  <div key={realIdx} className={`rounded-xl p-3 border min-h-[240px] h-auto pb-4 flex flex-col justify-between transition ${daysSessions.length > 0 ? 'bg-indigo-50/40 border-indigo-200' : 'bg-slate-50/50 border-slate-100 border-dashed'}`}>
                                    <div>
                                      <div className={`font-bold text-[10px] uppercase tracking-wider ${daysSessions.length > 0 ? 'text-indigo-700' : 'text-slate-400'}`}>
                                        {dayName}
                                      </div>
                                      <div className="text-[10px] text-slate-400 font-mono mt-0.5">{thisDay.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })}</div>
                                      
                                      {daysSessions.length > 0 ? (
                                        <div className="mt-2.5 space-y-1.5">
                                          {daysSessions.map(ds => {
                                            const isSummer = getSeasonForDate(new Date(ds.session.date)) === 'SUMMER';
                                            const periodTimeMsg = getPeriodTimeRange(ds.session.timeSlot, isSummer);
                                            const roomCode = ds.session.room || ds.classSection.room;
                                            const roomDisplayName = rooms.find(r => r.id === roomCode || r.name === roomCode)?.name || roomCode;
                                            const tid = ds.classSection.teacherId;
                                            const foundTeacher = teachers.find((t) => t.id === tid);

                                            return (
                                              <div key={ds.session.id} className="bg-white border border-indigo-100 p-2 rounded-lg shadow-sm space-y-0.5">
                                                <div className="font-extrabold text-[10px] text-slate-800 line-clamp-2 leading-tight" title={ds.classSection.name}>
                                                  {ds.classSection.name}
                                                </div>
                                                <div className="flex items-center justify-between gap-1 text-[8px] font-mono text-slate-500">
                                                  <span>Mã: {ds.classSection.id}</span>
                                                  <span>{ds.classSection.credits} TC</span>
                                                </div>
                                                <div className="text-[9px] text-indigo-700 font-mono font-bold">{ds.session.timeSlot}</div>
                                                <div className="text-[9px] text-slate-400 font-mono leading-none">{periodTimeMsg}</div>
                                                <div className="text-[9px] pt-0.5 flex flex-wrap items-center gap-1">
                                                  <span className="bg-slate-100 text-slate-600 px-1 rounded font-mono font-bold tracking-wider" title={roomDisplayName}>
                                                    {roomDisplayName}
                                                  </span>
                                                </div>
                                                <div className="text-[8px] text-slate-400 truncate pt-0.5">
                                                  GV: {foundTeacher ? formatTeacherNameWithTitle(foundTeacher.name, foundTeacher.degree) : '—'}
                                                </div>
                                              </div>
                                            );
                                          })}
                                        </div>
                                      ) : (
                                        <div className="text-[9px] text-slate-300 italic mt-8 text-center select-none">
                                          Không có lịch học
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
            </motion.div>
          )}

        </AnimatePresence>
      </div>

      {zoomedPhoto && (
        <div 
          className="fixed inset-0 bg-black/80 backdrop-blur-md z-[100] flex items-center justify-center p-4" 
          onClick={() => setZoomedPhoto(null)}
        >
          <div 
            className="relative bg-white p-3 rounded-2xl max-w-2xl w-full overflow-hidden shadow-2xl transition-all" 
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-center pb-2.5 mb-2.5 border-b border-slate-100">
              <h4 className="text-slate-900 font-bold text-xs uppercase tracking-wider">Chi tiết ảnh điểm danh sinh viên</h4>
              <button 
                onClick={() => setZoomedPhoto(null)}
                className="bg-slate-100 hover:bg-slate-200 text-slate-700 p-1.5 rounded-full cursor-pointer transition"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="overflow-hidden rounded-xl bg-slate-50 border border-slate-100 max-h-[80vh] flex items-center justify-center">
              <img src={zoomedPhoto} alt="Zoomed live FaceID representation" className="max-w-full max-h-[70vh] object-contain rounded-lg" />
            </div>
            <div className="mt-3 text-center text-[10px] text-slate-400 italic">
              Ảnh quét sinh trắc học ngày kiểm diện của sinh viên, được áp dụng quy chuẩn vector mã hoád bảo mật eHPUni.
            </div>
          </div>
        </div>
      )}

      {noticeModal && (
        <div
          className="fixed inset-0 bg-slate-900/70 z-[100] flex items-center justify-center p-4"
          onClick={() => setNoticeModal(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-2xl max-w-sm w-full p-6 shadow-2xl space-y-4 text-slate-800"
            onClick={(e) => e.stopPropagation()}
          >
            <h4 className="font-bold text-slate-900 text-sm border-b border-slate-100 pb-2">
              {noticeModal.title}
            </h4>
            <p className="text-xs text-slate-600 leading-relaxed">{noticeModal.message}</p>
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setNoticeModal(null)}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl cursor-pointer transition"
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
