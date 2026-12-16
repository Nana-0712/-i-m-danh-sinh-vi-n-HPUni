/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type UserRole = 'STUDENT' | 'LECTURER' | 'OFFICER';

export type FaceAngleKey = 'front' | 'left' | 'right' | 'top' | 'bottom';

export interface FaceAngleSampleRecord {
  key: FaceAngleKey;
  label: string;
  imageDataUrl?: string;
  qualityScore?: number;
  sharpnessScore?: number;
  status: 'VALID' | 'INVALID';
  issue?: string;
}

export interface FaceCollectionHistoryEntry {
  id: string;
  studentId: string;
  collectedAt: string; // ISO date string or YYYY-MM-DD HH:mm
  collectedBy: string;
  status: 'SUCCESS' | 'FAILED';
  reason?: string;
  sampleCount: number;
  featureSummary?: string;
  angles: FaceAngleSampleRecord[];
}

export interface FaceRecognitionLog {
  id: string;
  studentId: string;
  classSectionId?: string;
  timestamp: string;
  success: boolean;
  similarityPercent?: number;
  reason?: string;
}

export type StudentAcademicStatus =
  | 'Đang học'
  | 'Bảo lưu'
  | 'Tạm nghỉ'
  | 'Thôi học'
  | 'Đã tốt nghiệp';

export type TeacherWorkStatus =
  | 'Đang công tác'
  | 'Nghỉ phép'
  | 'Nghỉ thai sản'
  | 'Tạm ngừng giảng dạy'
  | 'Đã nghỉ việc';

export type OfficerPermissionKey =
  | 'face_id'
  | 'org_departments'
  | 'org_classes'
  | 'profiles_students'
  | 'profiles_teachers'
  | 'permissions'
  | 'courses'
  | 'classes'
  | 'schedules'
  | 'rooms'
  | 'reports';

export interface SubAdminAccount {
  id: string;
  username: string;
  fullName: string;
  email: string;
  phone?: string;
  roleTitle: string;
  departmentScope?: string; // 'ALL' hoặc tên Khoa
  password: string;
  permissions: OfficerPermissionKey[];
  isLocked?: boolean;
  createdAt?: string;
  createdBy?: string;
}

export interface Department {
  id: string;
  code: string;
  name: string;
  description?: string;
  majors?: string[]; // Danh sách chuyên ngành thuộc Khoa
  isLocked?: boolean;
  createdAt?: string;
}

export interface AdminClass {
  id: string; // Mã lớp hành chính (e.g. K21.CNTT.A)
  name: string; // Tên lớp
  department: string; // Khoa trực thuộc
  major?: string; // Chuyên ngành trực thuộc (nếu có)
  cohort: string; // Khóa sinh viên (e.g. K21)
  advisorTeacherId?: string; // Cố vấn học tập (Teacher.id)
  isLocked?: boolean; // Trạng thái hoạt động (false: Hoạt động, true: Đã khóa)
  createdAt?: string;
}

/** Chương trình đào tạo bổ sung (chương trình thứ 2, 3, ...) của sinh viên học thêm ngành. */
export interface StudentProgram {
  id: string; // Mã định danh nội bộ của chương trình (VD: P2-1734239000000)
  department: string; // Khoa đào tạo
  major?: string; // Chuyên ngành (nếu có)
  cohort?: string; // Khóa
  classId?: string; // Lớp hành chính (chỉ được gán qua mục Quản lý Lớp)
  academicStatus?: StudentAcademicStatus; // Trạng thái học tập riêng của chương trình
  academicStatusReason?: string;
}

export interface Student {
  id: string; // MSV: Mã sinh viên gồm 12 chữ số (e.g. 202600000001)
  name: string;
  email: string; // Email do trường cấp (vd: linhnk@hpuni.edu.vn)
  recoveryEmail?: string; // Gmail cá nhân dùng để khôi phục mật khẩu
  classId: string; // Lớp học (e.g. K21.CNTT.A)
  cohort?: string; // Khóa (e.g. K21)
  dob: string;
  phone: string;
  address: string; // Ghép từ địa chỉ cụ thể + xã + huyện + tỉnh
  province?: string;
  district?: string;
  ward?: string;
  streetDetail?: string;
  department: string; // Khoa (e.g. Công nghệ thông tin)
  major?: string; // Chuyên ngành (e.g. Công nghệ phần mềm)
  avatarUrl?: string;
  facialTemplateRegistered: boolean;
  facialRegisteredAt?: string;
  facialCapturedImage?: string; // Base64 or URL representing primary face
  facialSampleImages?: Partial<Record<FaceAngleKey, string>>;
  facialCollectionHistory?: FaceCollectionHistoryEntry[];
  trainingScore: number; // Điểm rèn luyện
  trainingGrade: string; // Xếp loại rèn luyện
  password?: string; // Mật khẩu tài khoản sinh viên
  needsPasswordReset?: boolean; // Yêu cầu đổi mật khẩu lần đầu đăng nhập
  needsProfileSetup?: boolean; // Yêu cầu khai báo email, sđt, địa chỉ khi đăng nhập lần đầu
  enrolledClassIds?: string[]; // Danh sách mã lớp học phần đăng ký học
  academicStatus?: StudentAcademicStatus; // Trạng thái học tập
  academicStatusReason?: string; // Lý do bảo lưu, tạm nghỉ hoặc thôi học (nếu có)
  extraPrograms?: StudentProgram[]; // Chương trình đào tạo thứ 2, 3, ... (ngành học chính dùng các trường department/major/cohort/classId/academicStatus ở trên)
  lockedManually?: boolean; // Cờ khóa tay bởi quản trị viên
  isLocked?: boolean; // Khóa tài khoản sinh viên (true nếu lockedManually || trạng thái tự khóa)
}

export interface Teacher {
  id: string; // MGV: Mã giảng viên gồm 4 chữ số (e.g. 1001)
  username?: string; // Tên đăng nhập dạng họ tên_khoa (vd: nguyenkhanhlinh_cntt)
  name: string;
  email: string; // Email do trường cấp (vd: linhnk@hpuni.edu.vn)
  recoveryEmail?: string; // Gmail cá nhân dùng để khôi phục mật khẩu
  department: string;
  division?: string; // Bộ môn
  degree?: string; // Học vị (Thạc sĩ, Tiến sĩ, Phó Giáo sư...)
  phone: string;
  dob?: string; // Ngày sinh (YYYY-MM-DD)
  password?: string; // Mật khẩu tài khoản giảng viên
  workStatus?: TeacherWorkStatus; // Trạng thái công tác
  lockedManually?: boolean; // Cờ khóa tay bởi quản trị viên
  isLocked?: boolean; // Khóa tài khoản giảng viên (true nếu lockedManually || trạng thái tự khóa)
  avatarUrl?: string; // Link ảnh đại diện tự dán
  address?: string;
  province?: string;
  district?: string;
  ward?: string;
  streetDetail?: string;
  needsPasswordReset?: boolean; // Yêu cầu đổi mật khẩu lần đầu đăng nhập
  needsProfileSetup?: boolean; // Yêu cầu khai báo thông tin khi đăng nhập lần đầu
}

export interface LessonSession {
  id: string;
  lessonNumber: number;
  date: string; // Định dạng YYYY-MM-DD
  timeSlot: string; // Ví dụ: "Tiết 1-3", "Tiết 4-6"
  periods?: number[]; // Lưu các tiết được chọn e.g. [1, 2, 3]
  topic: string; // Chủ đề bài học
  status: 'SCHEDULED' | 'COMPLETED'; // Trạng thái buổi học
  room?: string; // Phòng cụ thể cho buổi học này
  teacherId?: string; // Giảng viên cụ thể dạy buổi học này
}

export interface ClassSection {
  id: string; // Mã lớp học phần (e.g. LH-HP-CNT301)
  courseId: string; // Liên kết tới Học phần (e.g. HP-CNT301)
  name: string; // Tên lớp học phần
  credits: number;
  room: string; // Phòng mặc định thiết lập ban đầu
  scheduleString: string; // Thứ 2, Tiết 1-3
  teacherId: string;
  teacherIds?: string[]; // Danh sách giảng viên được phân công (teacherId là giảng viên phụ trách chính)
  learningFormat?: 'OFFLINE' | 'ONLINE'; // Hình thức học: trực tiếp / trực tuyến
  status?: 'OPEN' | 'CLOSED'; // Trạng thái lớp: đang mở / đã đóng
  totalSessions: number;
  lessonSessions?: LessonSession[];
  startDate?: string;
  endDate?: string;
  semester?: string; // Học kỳ e.g. "Học kỳ 1"
  academicYear?: string; // Năm học e.g. "2025 - 2026"
  maxCapacity?: number;
  department?: string; // Khoa phụ trách lớp học phần
  cohort?: string; // Khóa áp dụng (e.g. K21)
  targetClassId?: string; // Lớp hành chính mục tiêu (nếu có)
}

export interface PlayRoom {
  id: string;
  name: string;
  zone: 'Khu A' | 'Khu B' | 'Khu C';
  building: string;
  type: 'PRACTICE' | 'THEORY';
  status: 'ACTIVE' | 'MAINTENANCE';
}

export interface CourseRegistration {
  studentId: string;
  classSectionId: string;
  absentSessions: number;
  presentSessions: number;
  records: AttendanceRecord[];
}

export interface AttendanceRecord {
  id: string;
  studentId: string;
  classSectionId: string;
  timestamp: string;
  status: 'PRESENT' | 'ABSENT' | 'LATE';
  verifiedMethod: 'FACIAL_LIVENESS' | 'MANUAL_LECTURER';
  latitude: number;
  longitude: number;
  distanceMetres: number;
  photoCaptured: string;
  isExcused?: boolean;
  lateMinutes?: number;
  sessionDate?: string;
  sessionTimeSlot?: string;
  checkInStatus?: 'PRESENT' | 'ABSENT' | 'LATE';
  checkOutStatus?: 'PRESENT' | 'ABSENT';
  /** false = mới điểm danh đầu giờ, chưa chốt; true/undefined = buổi học đã chốt (hoàn tất) */
  finalized?: boolean;
  /** Số tiết vắng do giảng viên nhập ở cột Cuối giờ (0 / để trống = có mặt đủ) */
  absentPeriods?: number;
  /** Tổng số tiết của buổi học (lưu khi chốt để hiển thị "vắng k/n tiết") */
  totalPeriods?: number;
  /** Lý do vắng (với sinh viên vắng có phép từ đầu giờ) */
  excuseReason?: string;
}

export interface AcademicResult {
  id: string;
  studentId: string;
  courseName: string;
  credits: number;
  midtermGrade: number;
  finalGrade: number;
  averageGrade: number;
  letterGrade: string;
  semester: string;
}

export type CourseScopeType = 'DEPARTMENT' | 'SCHOOL_WIDE' | 'SELECTED_DEPARTMENTS';

export interface Course {
  id: string; // Mã học phần e.g. "HP-CNT301"
  name: string; // Tên học phần
  credits: number; // Số tín chỉ
  department?: string; // Thuộc khoa (khoa chuyên giảng dạy)
  scopeType?: CourseScopeType; // Phạm vi áp dụng: Theo khoa / Toàn trường / Chọn khoa cụ thể
  scopeDepartment?: string; // Khoa áp dụng khi phạm vi là Theo khoa
  scopeDepartments?: string[]; // Danh sách khoa khi Chọn khoa cụ thể
  cohort?: string; // Khóa đào tạo e.g. "K21"
  isLocked?: boolean; // Khóa học phần
}
