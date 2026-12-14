/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  Student,
  Teacher,
  ClassSection,
  AcademicResult,
  AttendanceRecord,
  Course,
  LessonSession,
  Department,
  AdminClass,
  SubAdminAccount,
} from './types.ts';

export function extractCohort(classId?: string, explicitCohort?: string): string {
  if (explicitCohort && explicitCohort.trim()) return explicitCohort.trim();
  if (!classId) return '';
  const match = classId.match(/K\d+/i);
  return match ? match[0].toUpperCase() : '';
}

export const SAMPLE_RECORD_IDS = {
  departments: ['DEPT-CNTT', 'DEPT-KT', 'DEPT-NN', 'DEPT-DDT'],
  adminClasses: ['K21.CNTT.A'],
  courses: ['HP-CNT301', 'HP-CNT302', 'HP-CNT303', 'HP-CNT304'],
  teachers: ['GV101', 'GV102'],
  students: ['SV210344', 'SV210355', 'SV210366'],
  rooms: [
    'RM-A1-101',
    'RM-A1-205',
    'RM-B3-310',
    'RM-B3-312',
    'RM-C1-102',
    'RM-C1-105',
    'RM-D4-401',
  ],
  classes: ['LH-HP-CNT301', 'LH-HP-CNT302', 'LH-HP-CNT303', 'LH-HP-CNT304'],
  academicResults: ['AR001', 'AR002', 'AR003', 'AR004', 'AR005'],
} as const;

export const INITIAL_DEPARTMENTS: Department[] = [];

export const INITIAL_ADMIN_CLASSES: AdminClass[] = [];

export const INITIAL_SUB_ADMINS: SubAdminAccount[] = [];

// Central location of Hải Phòng University campus (171 Phan Đăng Lưu, Kiến An, Hải Phòng)
export const HPUNI_CAMPUS_GPS = {
  latitude: 20.80362,
  longitude: 106.61985,
  name: 'Đại học Hải Phòng'
};

export const MAX_DISTANCE_THRESHOLD_METRES = 500; // 500 meters is standard geofence boundary

// Haversine formula to compute great-circle distance between two points on sphere
export function calculateDistanceInMetres(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371e3; // Earth's radius in metres
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
  const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;

  const a =
    Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  const d = R * c; // in metres
  return Math.round(d);
}

// Initial Course List blueprints (Môn học) - bắt đầu trống để người dùng tự nhập
export const INITIAL_COURSES: Course[] = [];

// Initial Teachers list - bắt đầu trống để người dùng tự nhập
export const INITIAL_TEACHERS: Teacher[] = [];

// Initial Students list - bắt đầu trống để người dùng tự nhập
export const INITIAL_STUDENTS: Student[] = [];

// Initial Rooms list - bắt đầu trống để người dùng tự nhập
export const INITIAL_ROOMS: import('./types.ts').PlayRoom[] = [];

// Data for Province, District, Ward selection for administrative address registration
export interface LocationItem {
  code: string;
  name: string;
}

export const PROVINCES: LocationItem[] = [
  { code: 'HP', name: 'Thành phố Hải Phòng' },
  { code: 'HN', name: 'Thành phố Hà Nội' },
  { code: 'QN', name: 'Tỉnh Quảng Ninh' },
  { code: 'HD', name: 'Tỉnh Hải Dương' },
  { code: 'TB', name: 'Tỉnh Thái Bình' },
  { code: 'ND', name: 'Tỉnh Nam Định' },
  { code: 'HY', name: 'Tỉnh Hưng Yên' },
  { code: 'BN', name: 'Tỉnh Bắc Ninh' },
  { code: 'TN', name: 'Tỉnh Thái Nguyên' },
  { code: 'SG', name: 'Thành phố Hồ Chí Minh' },
  { code: 'DN', name: 'Thành phố Đà Nẵng' },
  { code: 'OTHER', name: 'Tỉnh/Thành phố khác...' }
];

export const DISTRICTS: Record<string, LocationItem[]> = {
  'HP': [
    { code: 'HP_KA', name: 'Quận Kiến An' },
    { code: 'HP_LC', name: 'Quận Lê Chân' },
    { code: 'HP_NQ', name: 'Quận Ngô Quyền' },
    { code: 'HP_HB', name: 'Quận Hồng Bàng' },
    { code: 'HP_TN', name: 'Huyện Thủy Nguyên' },
    { code: 'HP_AD', name: 'Huyện An Dương' },
    { code: 'OTHER_DIST', name: 'Quận/Huyện khác...' }
  ],
  'HN': [
    { code: 'HN_CG', name: 'Quận Cầu Giấy' },
    { code: 'HN_HK', name: 'Quận Hoàn Kiếm' },
    { code: 'HN_TX', name: 'Quận Thanh Xuân' },
    { code: 'OTHER_DIST', name: 'Quận/Huyện khác...' }
  ],
  'QN': [
    { code: 'QN_HL', name: 'Thành phố Hạ Long' },
    { code: 'QN_CP', name: 'Thành phố Cẩm Phả' },
    { code: 'QN_UB', name: 'Thành phố Uông Bí' },
    { code: 'OTHER_DIST', name: 'Quận/Huyện khác...' }
  ],
  'HD': [
    { code: 'HD_TP', name: 'Thành phố Hải Dương' },
    { code: 'HD_CH', name: 'Thị xã Chí Linh' },
    { code: 'OTHER_DIST', name: 'Quận/Huyện khác...' }
  ],
  'TB': [
    { code: 'TB_TP', name: 'Thành phố Thái Bình' },
    { code: 'TB_DH', name: 'Huyện Đông Hưng' },
    { code: 'TB_QP', name: 'Huyện Quỳnh Phụ' },
    { code: 'OTHER_DIST', name: 'Quận/Huyện khác...' }
  ],
  'ND': [
    { code: 'ND_TP', name: 'Thành phố Nam Định' },
    { code: 'ND_VH', name: 'Huyện Vụ Bản' },
    { code: 'OTHER_DIST', name: 'Quận/Huyện khác...' }
  ],
  'HY': [
    { code: 'HY_TP', name: 'Thành phố Hưng Yên' },
    { code: 'HY_MY', name: 'Huyện Mỹ Hào' },
    { code: 'OTHER_DIST', name: 'Quận/Huyện khác...' }
  ],
  'BN': [
    { code: 'BN_TP', name: 'Thành phố Bắc Ninh' },
    { code: 'BN_TS', name: 'Thị xã Từ Sơn' },
    { code: 'OTHER_DIST', name: 'Quận/Huyện khác...' }
  ],
  'TN': [
    { code: 'TN_TP', name: 'Thành phố Thái Nguyên' },
    { code: 'TN_SL', name: 'Thành phố Sông Công' },
    { code: 'OTHER_DIST', name: 'Quận/Huyện khác...' }
  ],
  'SG': [
    { code: 'SG_Q1', name: 'Quận 1' },
    { code: 'SG_Q3', name: 'Quận 3' },
    { code: 'SG_TD', name: 'Thành phố Thủ Đức' },
    { code: 'OTHER_DIST', name: 'Quận/Huyện khác...' }
  ],
  'DN': [
    { code: 'DN_HC', name: 'Quận Hải Châu' },
    { code: 'DN_TK', name: 'Quận Thanh Khê' },
    { code: 'OTHER_DIST', name: 'Quận/Huyện khác...' }
  ],
  'OTHER': [
    { code: 'OTHER_DIST', name: 'Quận/Huyện khác...' }
  ]
};

export const WARDS: Record<string, LocationItem[]> = {
  // Hải Phòng - Kiến An
  'HP_KA': [
    { code: 'HP_KA_BS', name: 'Phường Bắc Sơn' },
    { code: 'HP_KA_NS', name: 'Phường Ngọc Sơn' },
    { code: 'HP_KA_TTN', name: 'Phường Trần Thành Ngọ' },
    { code: 'HP_KA_QT', name: 'Phường Quán Trữ' },
    { code: 'HP_KA_LH', name: 'Phường Lãm Hà' },
    { code: 'OTHER_WARD', name: 'Phường/Xã khác...' }
  ],
  // Hải Phòng - Lê Chân
  'HP_LC': [
    { code: 'HP_LC_AC', name: 'Phường An Chân' },
    { code: 'HP_LC_CH', name: 'Phường Cát Dài' },
    { code: 'HP_LC_KB', name: 'Phường Kênh Dương' },
    { code: 'OTHER_WARD', name: 'Phường/Xã khác...' }
  ],
  // Hải Phòng - Ngô Quyền
  'HP_NQ': [
    { code: 'HP_NQ_MC', name: 'Phường Máy Chai' },
    { code: 'HP_NQ_LT', name: 'Phường Lạch Tray' },
    { code: 'HP_NQ_CH', name: 'Phường Cầu Đất' },
    { code: 'OTHER_WARD', name: 'Phường/Xã khác...' }
  ],
  // Hải Phòng - Hồng Bàng
  'HP_HB': [
    { code: 'HP_HB_HL', name: 'Phường Hạ Lý' },
    { code: 'HP_HB_PS', name: 'Phường Phan Bội Châu' },
    { code: 'HP_HB_MS', name: 'Phường Minh Khai' },
    { code: 'OTHER_WARD', name: 'Phường/Xã khác...' }
  ],
  // Hải Phòng - Thủy Nguyên
  'HP_TN': [
    { code: 'HP_TN_MD', name: 'Thị trấn Minh Đức' },
    { code: 'HP_TN_NL', name: 'Xã Ngũ Lão' },
    { code: 'HP_TN_LA', name: 'Xã Lâm Động' },
    { code: 'OTHER_WARD', name: 'Phường/Xã khác...' }
  ],
  // Hải Phòng - An Dương
  'HP_AD': [
    { code: 'HP_AD_TT', name: 'Thị trấn An Dương' },
    { code: 'HP_AD_AD', name: 'Xã An Đồng' },
    { code: 'HP_AD_NH', name: 'Xã Nam Sơn' },
    { code: 'OTHER_WARD', name: 'Phường/Xã khác...' }
  ],
  // Hà Nội - Cầu Giấy
  'HN_CG': [
    { code: 'HN_CG_DH', name: 'Phường Dịch Vọng Hậu' },
    { code: 'HN_CG_Yh', name: 'Phường Yên Hòa' },
    { code: 'HN_CG_Ngh', name: 'Phường Nghĩa Tân' },
    { code: 'OTHER_WARD', name: 'Phường/Xã khác...' }
  ],
  // Hà Nội - Hoàn Kiếm
  'HN_HK': [
    { code: 'HN_HK_HD', name: 'Phường Hàng Đào' },
    { code: 'HN_HK_TT', name: 'Phường Tràng Tiền' },
    { code: 'HN_HK_HK', name: 'Phường Hàng Bông' },
    { code: 'OTHER_WARD', name: 'Phường/Xã khác...' }
  ],
  // Hà Nội - Thanh Xuân
  'HN_TX': [
    { code: 'HN_TX_KT', name: 'Phường Khương Trung' },
    { code: 'HN_TX_TXB', name: 'Phường Thanh Xuân Bắc' },
    { code: 'HN_TX_NHT', name: 'Phường Nhân Chính' },
    { code: 'OTHER_WARD', name: 'Phường/Xã khác...' }
  ],
  // Quảng Ninh - Hạ Long
  'QN_HL': [
    { code: 'QN_HL_BC', name: 'Phường Bãi Cháy' },
    { code: 'QN_HL_HG', name: 'Phường Hồng Gai' },
    { code: 'QN_HL_HK', name: 'Phường Hồng Hà' },
    { code: 'OTHER_WARD', name: 'Phường/Xã khác...' }
  ],
  // Quảng Ninh - Cẩm Phả
  'QN_CP': [
    { code: 'QN_CP_CT', name: 'Phường Cẩm Thành' },
    { code: 'QN_CP_CP', name: 'Phường Cẩm Trung' },
    { code: 'QN_CP_CPH', name: 'Phường Cẩm Phú' },
    { code: 'OTHER_WARD', name: 'Phường/Xã khác...' }
  ],
  // Quảng Ninh - Uông Bí
  'QN_UB': [
    { code: 'QN_UB_QT', name: 'Phường Quang Trung' },
    { code: 'QN_UB_TS', name: 'Phường Thanh Sơn' },
    { code: 'QN_UB_TV', name: 'Phường Trưng Vương' },
    { code: 'OTHER_WARD', name: 'Phường/Xã khác...' }
  ],
  // Hải Dương - TP Hải Dương
  'HD_TP': [
    { code: 'HD_TP_TP', name: 'Phường Trần Phú' },
    { code: 'HD_TP_NT', name: 'Phường Nguyễn Trãi' },
    { code: 'HD_TP_LHg', name: 'Phường Lê Thanh Nghị' },
    { code: 'OTHER_WARD', name: 'Phường/Xã khác...' }
  ],
  // Hải Dương - Chí Linh
  'HD_CH': [
    { code: 'HD_CH_SD', name: 'Phường Sao Đỏ' },
    { code: 'HD_CH_CH', name: 'Phường Cộng Hòa' },
    { code: 'HD_CH_BL', name: 'Phường Bến Tắm' },
    { code: 'OTHER_WARD', name: 'Phường/Xã khác...' }
  ],
  // Thái Bình
  'TB_TP': [
    { code: 'TB_TP_LE', name: 'Phường Lê Hồng Phong' },
    { code: 'TB_TP_DE', name: 'Phường Đề Thám' },
    { code: 'OTHER_WARD', name: 'Phường/Xã khác...' }
  ],
  'TB_DH': [
    { code: 'TB_DH_TT', name: 'Thị trấn Đông Hưng' },
    { code: 'OTHER_WARD', name: 'Phường/Xã khác...' }
  ],
  'TB_QP': [
    { code: 'TB_QP_TT', name: 'Thị trấn Quỳnh Côi' },
    { code: 'OTHER_WARD', name: 'Phường/Xã khác...' }
  ],
  // Nam Định
  'ND_TP': [
    { code: 'ND_TP_VT', name: 'Phường Vị Hoàng' },
    { code: 'OTHER_WARD', name: 'Phường/Xã khác...' }
  ],
  'ND_VH': [
    { code: 'ND_VH_TT', name: 'Thị trấn Gôi' },
    { code: 'OTHER_WARD', name: 'Phường/Xã khác...' }
  ],
  // Hưng Yên
  'HY_TP': [
    { code: 'HY_TP_HP', name: 'Phường Hiến Nam' },
    { code: 'OTHER_WARD', name: 'Phường/Xã khác...' }
  ],
  'HY_MY': [
    { code: 'HY_MY_TT', name: 'Thị trấn Bần Yên Nhân' },
    { code: 'OTHER_WARD', name: 'Phường/Xã khác...' }
  ],
  // Bắc Ninh
  'BN_TP': [
    { code: 'BN_TP_VD', name: 'Phường Vệ An' },
    { code: 'OTHER_WARD', name: 'Phường/Xã khác...' }
  ],
  'BN_TS': [
    { code: 'BN_TS_DH', name: 'Phường Đồng Nguyên' },
    { code: 'OTHER_WARD', name: 'Phường/Xã khác...' }
  ],
  // Thái Nguyên
  'TN_TP': [
    { code: 'TN_TP_QD', name: 'Phường Quang Trung' },
    { code: 'OTHER_WARD', name: 'Phường/Xã khác...' }
  ],
  'TN_SL': [
    { code: 'TN_SL_BC', name: 'Phường Bách Quang' },
    { code: 'OTHER_WARD', name: 'Phường/Xã khác...' }
  ],
  // Hồ Chí Minh
  'SG_Q1': [
    { code: 'SG_Q1_BN', name: 'Phường Bến Nghé' },
    { code: 'SG_Q1_BT', name: 'Phường Bến Thành' },
    { code: 'OTHER_WARD', name: 'Phường/Xã khác...' }
  ],
  'SG_Q3': [
    { code: 'SG_Q3_VTS', name: 'Phường Võ Thị Sáu' },
    { code: 'OTHER_WARD', name: 'Phường/Xã khác...' }
  ],
  'SG_TD': [
    { code: 'SG_TD_TP', name: 'Phường Thảo Điền' },
    { code: 'OTHER_WARD', name: 'Phường/Xã khác...' }
  ],
  // Đà Nẵng
  'DN_HC': [
    { code: 'DN_HC_TB', name: 'Phường Thuận Phước' },
    { code: 'OTHER_WARD', name: 'Phường/Xã khác...' }
  ],
  'DN_TK': [
    { code: 'DN_TK_AC', name: 'Phường An Khê' },
    { code: 'OTHER_WARD', name: 'Phường/Xã khác...' }
  ],
  // Khác
  'OTHER_DIST': [
    { code: 'OTHER_WARD', name: 'Phường/Xã khác...' }
  ]
};

// Initial ClassSection List - bắt đầu trống để người dùng tự nhập
export const INITIAL_CLASSES: ClassSection[] = [];

// Initial Academic Results - bắt đầu trống
export const INITIAL_ACADEMIC_RESULTS: AcademicResult[] = [];

// Initial pre-populated attendance records
// Du lieu diem danh mau (demo) da duoc xoa theo yeu cau - he thong khoi
// dau khong co lich su diem danh nao, tat ca du lieu se duoc tao ra THAT
// tu viec sinh vien quet khuon mat / giang vien diem danh thu cong.
export const INITIAL_ATTENDANCE_RECORDS: AttendanceRecord[] = [];

function getDayOfWeekFromSchedule(scheduleStr: string): number {
  const norm = (scheduleStr || '').toLowerCase();
  if (norm.includes('thứ hai') || norm.includes('thử hai') || norm.includes('thứ 2')) return 1;
  if (norm.includes('thứ ba') || norm.includes('thử ba') || norm.includes('thứ 3')) return 2;
  if (norm.includes('thứ tư') || norm.includes('thử tư') || norm.includes('thứ 4')) return 3;
  if (norm.includes('thứ năm') || norm.includes('thử năm') || norm.includes('thứ 5')) return 4;
  if (norm.includes('thứ sáu') || norm.includes('thử sáu') || norm.includes('thứ 6')) return 5;
  if (norm.includes('thứ bảy') || norm.includes('thử bảy') || norm.includes('thứ 7')) return 6;
  if (norm.includes('chủ nhật') || norm.includes('chủ nhât') || norm.includes('cn')) return 0;
  return 1;
}

export function fillLessonSessions(cl: any): LessonSession[] {
  const sessions: LessonSession[] = [];
  const baseSessions = cl.lessonSessions || [];
  
  // Parse startDate
  const startStr = cl.startDate || '2026-06-08';
  const [startY, startM, startD] = startStr.split('-').map(Number);
  
  const totalSess = cl.totalSessions || 15;
  const schedParts = cl.scheduleString ? cl.scheduleString.split(';').map(p => p.trim()).filter(Boolean) : ['Thứ hai, Tiết 1-3'];
  
  // We want to generate sessions up to totalSess weeks or total sessions
  for (let week = 0; week < totalSess; week++) {
    let limitExceeded = false;
    schedParts.forEach((part, partIdx) => {
      if (limitExceeded) return;
      const targetDayOfWeek = getDayOfWeekFromSchedule(part);
      
      // Use clean midnight date calculation and timezone-independent formatting with 12 noon hour
      const baseDate = new Date(startY, startM - 1, startD, 12, 0, 0, 0);
      const currentDayOfWeek = baseDate.getDay();
      const diffDays = (targetDayOfWeek - currentDayOfWeek + 7) % 7;
      baseDate.setDate(baseDate.getDate() + diffDays + week * 7);
      
      const yr = baseDate.getFullYear();
      const mo = String(baseDate.getMonth() + 1).padStart(2, '0');
      const da = String(baseDate.getDate()).padStart(2, '0');
      const dateStr = `${yr}-${mo}-${da}`;
      
      const sessNum = week * schedParts.length + partIdx + 1;
      
      if (sessNum > totalSess) {
        limitExceeded = true;
        return;
      }
      
      let timeSlotStr = 'Tiết 1-3';
      const match = part.match(/Tiết\s+([0-9,]+)/i);
      if (match && match[1]) {
        const periodNums = match[1].split(',').map(Number).sort((a,b) => a-b);
        if (periodNums.length > 0) {
          if (periodNums.length === 1) {
            timeSlotStr = `Tiết ${periodNums[0]}`;
          } else {
            timeSlotStr = `Tiết ${periodNums[0]}-${periodNums[periodNums.length - 1]}`;
          }
        }
      } else if (part.includes(' - ')) {
        timeSlotStr = part.split(' - ')[1]?.split(' (')[0] || 'Tiết 1-3';
      } else {
        const parts = part.split(',');
        const tietPart = parts.find((p: string) => p.toLowerCase().includes('tiết'));
        if (tietPart) {
          timeSlotStr = tietPart.trim();
        } else {
          timeSlotStr = part;
        }
      }
      
      // Find if we already have it in baseSessions
      const existing = baseSessions.find(s => s.lessonNumber === sessNum);
      if (existing) {
        sessions.push({
          ...existing,
          date: dateStr,
          timeSlot: timeSlotStr
        });
      } else {
        const topic = `Bài học số ${sessNum}`;

        sessions.push({
          id: `SES_GEN_${cl.id}_${sessNum}`,
          lessonNumber: sessNum,
          date: dateStr,
          timeSlot: timeSlotStr,
          topic,
          status: 'SCHEDULED'
        });
      }
    });
  }
  return sessions;
}
