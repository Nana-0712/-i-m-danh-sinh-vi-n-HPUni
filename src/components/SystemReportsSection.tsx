/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from 'react';
import {
  Users, CheckCircle, AlertTriangle, Download, ShieldCheck,
  Search, ArrowUpDown, ArrowLeft, X, ScanFace, Calendar
} from 'lucide-react';
import {
  Student, ClassSection, Course, Department, AdminClass,
  AttendanceRecord, FaceRecognitionLog
} from '../types.ts';
import { extractCohort } from '../data.ts';
import { computeStudentLockState } from '../lib/accountLock.ts';
import { fetchFaceStats, FaceStatsLogEntry } from '../lib/faceApi.ts';
import { PieDonutChart, VerticalBarChart, TrendLineChart, TrendPoint } from './ReportCharts.tsx';
import DepartmentMajorMegaMenu from './DepartmentMajorMegaMenu.tsx';
import { exportTableToExcel } from '../lib/excelExport.ts';
import { getClassSemesterParts } from '../lib/semester.ts';

export const ABSENCE_THRESHOLD_PERCENT = 20;
export const ABSENCE_WARNING_MIN_PERCENT = 15;

export type ReportSubTab = 'attendance' | 'departments' | 'faceid';
type TimelineGranularity = 'day' | 'week' | 'month';
type ConclusionStatus = 'ELIGIBLE' | 'WARNING' | 'BANNED' | 'NO_DATA';
type DetailSortKey =
  | 'studentId'
  | 'studentName'
  | 'classId'
  | 'department'
  | 'classSectionName'
  | 'term'
  | 'academicYear'
  | 'compliantCount'
  | 'absentPercent'
  | 'conclusion';

interface SystemReportsSectionProps {
  activeReportTab?: ReportSubTab;
  students: Student[];
  classes: ClassSection[];
  courses: Course[];
  departments: Department[];
  adminClasses?: AdminClass[];
  attendanceRecords: AttendanceRecord[];
  faceRecognitionLogs: FaceRecognitionLog[];
  triggerAlert: (title: string, message: string, onClose?: () => void) => void;
}

interface DetailReportRow {
  student: Student;
  classSection: ClassSection;
  presentCount: number;
  lateCount: number;
  excusedAbsentCount: number;
  unexcusedAbsentCount: number;
  compliantCount: number;
  recordedCount: number;
  occurredSessionsCount: number;
  absentPercent: number | null;
  compliantPercent: number | null;
  conclusion: ConclusionStatus;
  isBanned: boolean;
}

function toLocalIsoDate(d: Date): string {
  const yr = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const da = String(d.getDate()).padStart(2, '0');
  return `${yr}-${mo}-${da}`;
}

function getDaysAgoIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return toLocalIsoDate(d);
}

function formatDataTimestamp(d: Date): string {
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const yr = d.getFullYear();
  return `${hh}:${mm} ${dd}/${mo}/${yr}`;
}

function getIsoWeekLabel(dateStr: string): { key: string; label: string } {
  const date = new Date(`${dateStr}T12:00:00`);
  if (Number.isNaN(date.getTime())) return { key: dateStr, label: dateStr };
  const tmp = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = tmp.getUTCDay() || 7;
  tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((tmp.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  const yr = tmp.getUTCFullYear();
  return {
    key: `${yr}-W${String(weekNo).padStart(2, '0')}`,
    label: `Tuần ${weekNo}/${yr}`,
  };
}

function getRecordDateStr(rec: { sessionDate?: string; timestamp?: string }): string {
  if (rec.sessionDate && rec.sessionDate.trim()) return rec.sessionDate.trim();
  if (rec.timestamp && rec.timestamp.includes('T')) return rec.timestamp.split('T')[0];
  if (rec.timestamp && rec.timestamp.length >= 10) return rec.timestamp.slice(0, 10);
  return '';
}

function isStudentEligibleForAttendance(student: Student): boolean {
  const lock = computeStudentLockState(student);
  return !lock.isLocked && lock.academicStatus === 'Đang học';
}

function isCompliantRecord(r: AttendanceRecord): boolean {
  return r.status === 'PRESENT' || r.status === 'LATE' || (r.status === 'ABSENT' && Boolean(r.isExcused));
}

function computeBucketStats(recs: AttendanceRecord[]) {
  if (recs.length === 0) {
    return {
      recordCount: 0,
      attendedCount: 0,
      absentCount: 0,
      excusedAbsentCount: 0,
      unexcusedAbsentCount: 0,
      compliantCount: 0,
      compliantRate: null as number | null,
      absentRate: null as number | null,
    };
  }
  const attendedCount = recs.filter((r) => r.status === 'PRESENT' || r.status === 'LATE').length;
  const excusedAbsentCount = recs.filter((r) => r.status === 'ABSENT' && Boolean(r.isExcused)).length;
  const unexcusedAbsentCount = recs.filter((r) => r.status === 'ABSENT' && !r.isExcused).length;
  const absentCount = excusedAbsentCount + unexcusedAbsentCount;
  const compliantCount = attendedCount + excusedAbsentCount;
  return {
    recordCount: recs.length,
    attendedCount,
    absentCount,
    excusedAbsentCount,
    unexcusedAbsentCount,
    compliantCount,
    compliantRate: Math.round((compliantCount / recs.length) * 1000) / 10,
    absentRate: Math.round((unexcusedAbsentCount / recs.length) * 1000) / 10,
  };
}

export default function SystemReportsSection({
  activeReportTab = 'attendance',
  students,
  classes,
  courses,
  departments,
  adminClasses = [],
  attendanceRecords,
  faceRecognitionLogs,
  triggerAlert,
}: SystemReportsSectionProps) {
  const reportSubTab = activeReportTab;
  const todayStr = toLocalIsoDate(new Date());
  const dataAsOfLabel = useMemo(
    () => formatDataTimestamp(new Date()),
    [attendanceRecords.length, students.length, classes.length]
  );

  // ==================== 1. ATTENDANCE TAB FILTERS ====================
  const [attDeptFilter, setAttDeptFilter] = useState('ALL');
  const [attMajorFilter, setAttMajorFilter] = useState('ALL');
  const [attCohortFilter, setAttCohortFilter] = useState('ALL');
  const [attAdminClassFilter, setAttAdminClassFilter] = useState('ALL');
  const [attCourseFilter, setAttCourseFilter] = useState('ALL');
  const [attClassSectionFilter, setAttClassSectionFilter] = useState('ALL');
  const [attTermFilter, setAttTermFilter] = useState('ALL');
  const [attYearFilter, setAttYearFilter] = useState('ALL');

  const [timelineGranularity, setTimelineGranularity] = useState<TimelineGranularity>('day');
  const [timelineFromDate, setTimelineFromDate] = useState<string>(() => getDaysAgoIso(29));
  const [timelineToDate, setTimelineToDate] = useState<string>(() => toLocalIsoDate(new Date()));

  // Detail Student Table state
  const [detailSearchQuery, setDetailSearchQuery] = useState('');
  const [conclusionFilter, setConclusionFilter] = useState<'ALL' | ConclusionStatus>('ALL');
  const [onlyBanned, setOnlyBanned] = useState(false);
  const [sortKey, setSortKey] = useState<DetailSortKey>('absentPercent');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [detailPage, setDetailPage] = useState(1);
  const [detailPageSize, setDetailPageSize] = useState<20 | 50 | 100>(20);

  // ==================== 2. DEPARTMENTS & CLASSES TAB STATE ====================
  const [deptDrillSelectedDept, setDeptDrillSelectedDept] = useState<string | null>(null);
  const [deptDrillMajorFilter, setDeptDrillMajorFilter] = useState('ALL');
  const [deptDrillCohortFilter, setDeptDrillCohortFilter] = useState('ALL');
  const [deptDrillClassFilter, setDeptDrillClassFilter] = useState('ALL');
  const [showAllClassesModal, setShowAllClassesModal] = useState(false);
  const [allClassesPage, setAllClassesPage] = useState(1);

  // ==================== 3. FACE ID TAB FILTERS (Khoa/Ngành, Khóa, Lớp - BELOW registration chart) ====================
  const [faceDeptFilter, setFaceDeptFilter] = useState('ALL');
  const [faceMajorFilter, setFaceMajorFilter] = useState('ALL');
  const [faceCohortFilter, setFaceCohortFilter] = useState('ALL');
  const [faceAdminClassFilter, setFaceAdminClassFilter] = useState('ALL');
  const [unregFacePage, setUnregFacePage] = useState(1);

  // Backend Face Stats sync (for Face ID tab)
  const [backendFaceLogs, setBackendFaceLogs] = useState<FaceStatsLogEntry[] | null>(null);
  useEffect(() => {
    if (reportSubTab !== 'faceid') return;
    let active = true;
    void fetchFaceStats().then((res) => {
      if (active && res && Array.isArray(res.logs)) {
        setBackendFaceLogs(res.logs);
      }
    });
    return () => {
      active = false;
    };
  }, [reportSubTab]);

  useEffect(() => {
    setDetailPage(1);
  }, [
    attDeptFilter,
    attMajorFilter,
    attCohortFilter,
    attAdminClassFilter,
    attCourseFilter,
    attClassSectionFilter,
    attTermFilter,
    attYearFilter,
    detailSearchQuery,
    conclusionFilter,
    onlyBanned,
    detailPageSize,
    sortKey,
    sortDir,
  ]);

  useEffect(() => {
    setUnregFacePage(1);
  }, [faceDeptFilter, faceMajorFilter, faceCohortFilter, faceAdminClassFilter]);

  useEffect(() => {
    setAllClassesPage(1);
  }, [deptDrillSelectedDept, deptDrillMajorFilter, deptDrillCohortFilter, deptDrillClassFilter]);

  // Shared metadata maps
  const availableDepts = useMemo(
    () =>
      Array.from(
        new Set([
          ...departments.map((d) => d.name),
          ...students.map((s) => s.department).filter(Boolean),
          ...adminClasses.map((ac) => ac.department).filter(Boolean),
        ])
      ).sort((a, b) => a.localeCompare(b, 'vi')),
    [departments, students, adminClasses]
  );

  const studentMajorsByDept = useMemo(() => {
    const map: Record<string, string[]> = {};
    students.forEach((s) => {
      if (s.department && s.major) {
        if (!map[s.department]) map[s.department] = [];
        if (!map[s.department].includes(s.major)) map[s.department].push(s.major);
      }
    });
    return map;
  }, [students]);

  const classMap = useMemo(() => {
    const map = new Map<string, ClassSection>();
    classes.forEach((c) => map.set(c.id, c));
    return map;
  }, [classes]);

  const getOccurredSessions = (cls: ClassSection) =>
    (cls.lessonSessions || []).filter(
      (s) => s.status === 'COMPLETED' || Boolean(s.date && s.date <= todayStr)
    );

  const isOccurredAttendanceRecord = (rec: AttendanceRecord): boolean => {
    const recDate = getRecordDateStr(rec);
    if (!recDate) return false;
    const cls = classMap.get(rec.classSectionId);
    if (cls) {
      const matchingSession = (cls.lessonSessions || []).find((s) => s.date === recDate);
      if (matchingSession) {
        return matchingSession.status === 'COMPLETED' || matchingSession.date <= todayStr;
      }
    }
    return recDate <= todayStr;
  };

  // ==================== ATTENDANCE TAB DATA PIPELINE ====================
  const attAvailableCohorts = useMemo(
    () =>
      Array.from(
        new Set([
          ...students
            .filter((s) => attDeptFilter === 'ALL' || s.department === attDeptFilter)
            .map((s) => extractCohort(s.classId, s.cohort))
            .filter(Boolean),
          ...adminClasses
            .filter((ac) => attDeptFilter === 'ALL' || ac.department === attDeptFilter)
            .map((ac) => ac.cohort)
            .filter(Boolean),
        ])
      ).sort(),
    [students, adminClasses, attDeptFilter]
  );

  const attAvailableAdminClasses = useMemo(
    () =>
      Array.from(
        new Set([
          ...students
            .filter((s) => {
              const matchDept = attDeptFilter === 'ALL' || s.department === attDeptFilter;
              const matchMajor = attMajorFilter === 'ALL' || (s.major || '') === attMajorFilter;
              const matchCohort =
                attCohortFilter === 'ALL' || extractCohort(s.classId, s.cohort) === attCohortFilter;
              return matchDept && matchMajor && matchCohort;
            })
            .map((s) => s.classId)
            .filter(Boolean),
          ...adminClasses
            .filter((ac) => {
              const matchDept = attDeptFilter === 'ALL' || ac.department === attDeptFilter;
              const matchCohort = attCohortFilter === 'ALL' || ac.cohort === attCohortFilter;
              return attMajorFilter === 'ALL' && matchDept && matchCohort;
            })
            .map((ac) => ac.id)
            .filter(Boolean),
        ])
      ).sort((a, b) => a.localeCompare(b, 'vi')),
    [students, adminClasses, attDeptFilter, attMajorFilter, attCohortFilter]
  );

  const attAvailableCourses = useMemo(
    () =>
      courses.filter((co) => {
        if (attDeptFilter !== 'ALL') {
          const scope = co.scopeType || 'DEPARTMENT';
          const matchesDept =
            scope === 'SCHOOL_WIDE' ||
            (scope === 'DEPARTMENT' && (co.scopeDepartment || co.department) === attDeptFilter) ||
            (scope === 'SELECTED_DEPARTMENTS' && (co.scopeDepartments || []).includes(attDeptFilter)) ||
            co.department === attDeptFilter;
          if (!matchesDept) return false;
        }
        return true;
      }),
    [courses, attDeptFilter]
  );

  const matchesClassTermYear = (cls: ClassSection): boolean => {
    const parts = getClassSemesterParts(cls);
    if (attTermFilter !== 'ALL' && parts.term !== attTermFilter) return false;
    if (attYearFilter !== 'ALL' && parts.academicYear !== attYearFilter) return false;
    return true;
  };

  const attAvailableClassSections = useMemo(
    () =>
      classes.filter((c) => {
        if (attCourseFilter !== 'ALL' && c.courseId !== attCourseFilter) return false;
        return matchesClassTermYear(c);
      }),
    [classes, attCourseFilter, attTermFilter, attYearFilter]
  );

  const attAvailableTerms = useMemo(
    () =>
      Array.from(
        new Set(classes.map((c) => getClassSemesterParts(c).term).filter(Boolean))
      ).sort((a, b) => a.localeCompare(b, 'vi')),
    [classes]
  );

  const attAvailableYears = useMemo(
    () =>
      Array.from(
        new Set(classes.map((c) => getClassSemesterParts(c).academicYear).filter(Boolean))
      ).sort(),
    [classes]
  );

  const attFilteredStudents = useMemo(
    () =>
      students.filter((st) => {
        const matchDept = attDeptFilter === 'ALL' || st.department === attDeptFilter;
        const matchMajor = attMajorFilter === 'ALL' || (st.major || '') === attMajorFilter;
        const matchCohort =
          attCohortFilter === 'ALL' || extractCohort(st.classId, st.cohort) === attCohortFilter;
        const matchAdminClass = attAdminClassFilter === 'ALL' || st.classId === attAdminClassFilter;
        const hasMatchingCourseOrClass =
          attCourseFilter === 'ALL' &&
          attClassSectionFilter === 'ALL' &&
          attTermFilter === 'ALL' &&
          attYearFilter === 'ALL'
            ? true
            : (st.enrolledClassIds || []).some((clsId) => {
                const cls = classes.find((c) => c.id === clsId);
                if (!cls) return false;
                if (attCourseFilter !== 'ALL' && cls.courseId !== attCourseFilter) return false;
                if (attClassSectionFilter !== 'ALL' && cls.id !== attClassSectionFilter) return false;
                if (!matchesClassTermYear(cls)) return false;
                return true;
              });
        return matchDept && matchMajor && matchCohort && matchAdminClass && hasMatchingCourseOrClass;
      }),
    [
      students,
      attDeptFilter,
      attMajorFilter,
      attCohortFilter,
      attAdminClassFilter,
      attCourseFilter,
      attClassSectionFilter,
      attTermFilter,
      attYearFilter,
      classes,
    ]
  );

  const attActiveStudents = useMemo(
    () => attFilteredStudents.filter(isStudentEligibleForAttendance),
    [attFilteredStudents]
  );
  const attExcludedStudentsCount = attFilteredStudents.length - attActiveStudents.length;

  const attActiveStudentIds = useMemo(
    () => new Set(attActiveStudents.map((s) => s.id)),
    [attActiveStudents]
  );

  const attEnrolledClassIdsByActiveStudents = useMemo(() => {
    const ids = new Set<string>();
    attActiveStudents.forEach((s) => (s.enrolledClassIds || []).forEach((cid) => ids.add(cid)));
    return ids;
  }, [attActiveStudents]);

  const attFilteredClasses = useMemo(
    () =>
      classes.filter((cls) => {
        if (attCourseFilter !== 'ALL' && cls.courseId !== attCourseFilter) return false;
        if (attClassSectionFilter !== 'ALL' && cls.id !== attClassSectionFilter) return false;
        if (!matchesClassTermYear(cls)) return false;

        // When filtering by major or specific administrative class, match classes having enrolled students in scope
        if (attMajorFilter !== 'ALL' || attAdminClassFilter !== 'ALL') {
          return attEnrolledClassIdsByActiveStudents.has(cls.id);
        }

        const courseObj = courses.find((co) => co.id === cls.courseId);
        const clsDept = cls.department || courseObj?.department;
        const clsCohort = cls.cohort || courseObj?.cohort;
        const scope = courseObj?.scopeType || 'DEPARTMENT';

        if (attDeptFilter !== 'ALL') {
          const matchesDeptScope =
            clsDept === attDeptFilter ||
            scope === 'SCHOOL_WIDE' ||
            (scope === 'SELECTED_DEPARTMENTS' && (courseObj?.scopeDepartments || []).includes(attDeptFilter)) ||
            attEnrolledClassIdsByActiveStudents.has(cls.id);
          if (!matchesDeptScope) return false;
        }

        if (attCohortFilter !== 'ALL' && clsCohort && clsCohort !== attCohortFilter) {
          if (!attEnrolledClassIdsByActiveStudents.has(cls.id)) return false;
        }

        return true;
      }),
    [
      classes,
      courses,
      attCourseFilter,
      attClassSectionFilter,
      attTermFilter,
      attYearFilter,
      attMajorFilter,
      attAdminClassFilter,
      attDeptFilter,
      attCohortFilter,
      attEnrolledClassIdsByActiveStudents,
    ]
  );

  const attFilteredClassIds = useMemo(
    () => new Set(attFilteredClasses.map((c) => c.id)),
    [attFilteredClasses]
  );

  const attOccurredRecords = useMemo(
    () =>
      attendanceRecords.filter((r) => {
        if (!attActiveStudentIds.has(r.studentId)) return false;
        if (!attFilteredClassIds.has(r.classSectionId)) return false;
        return isOccurredAttendanceRecord(r);
      }),
    [attendanceRecords, attActiveStudentIds, attFilteredClassIds, classMap, todayStr]
  );

  const totalPresentExact = attOccurredRecords.filter((r) => r.status === 'PRESENT').length;
  const totalLate = attOccurredRecords.filter((r) => r.status === 'LATE').length;
  const totalExcusedAbsent = attOccurredRecords.filter((r) => r.status === 'ABSENT' && Boolean(r.isExcused)).length;
  const totalUnexcusedAbsent = attOccurredRecords.filter((r) => r.status === 'ABSENT' && !r.isExcused).length;
  const totalCompliantTurns = totalPresentExact + totalLate + totalExcusedAbsent;
  const totalRealRecords = attOccurredRecords.length;

  const avgAttendanceRate =
    totalRealRecords > 0 ? Math.round((totalCompliantTurns / totalRealRecords) * 1000) / 10 : null;

  // Detail Student Rows — synchronized formula: uses actual recorded sessions `recs.length` as denominator when recs exist
  const allDetailRows: DetailReportRow[] = useMemo(() => {
    const rows: DetailReportRow[] = [];
    attActiveStudents.forEach((st) => {
      const enrolled = attFilteredClasses.filter((c) => (st.enrolledClassIds || []).includes(c.id));
      enrolled.forEach((cls) => {
        const occurredSessions = getOccurredSessions(cls);
        const recs = attOccurredRecords.filter(
          (r) => r.studentId === st.id && r.classSectionId === cls.id
        );

        const presentCount = recs.filter((r) => r.status === 'PRESENT').length;
        const lateCount = recs.filter((r) => r.status === 'LATE').length;
        const excusedAbsentCount = recs.filter((r) => r.status === 'ABSENT' && Boolean(r.isExcused)).length;
        const unexcusedAbsentCount = recs.filter((r) => r.status === 'ABSENT' && !r.isExcused).length;
        const compliantCount = presentCount + lateCount + excusedAbsentCount;

        if (recs.length === 0) {
          rows.push({
            student: st,
            classSection: cls,
            presentCount: 0,
            lateCount: 0,
            excusedAbsentCount: 0,
            unexcusedAbsentCount: 0,
            compliantCount: 0,
            recordedCount: 0,
            occurredSessionsCount: occurredSessions.length,
            absentPercent: null,
            compliantPercent: null,
            conclusion: 'NO_DATA',
            isBanned: false,
          });
          return;
        }

        const denominator = recs.length;
        const absentPercent = Math.round((unexcusedAbsentCount / denominator) * 1000) / 10;
        const compliantPercent = Math.round((compliantCount / denominator) * 1000) / 10;
        let conclusion: ConclusionStatus = 'ELIGIBLE';
        if (absentPercent > ABSENCE_THRESHOLD_PERCENT) {
          conclusion = 'BANNED';
        } else if (absentPercent >= ABSENCE_WARNING_MIN_PERCENT) {
          conclusion = 'WARNING';
        }

        rows.push({
          student: st,
          classSection: cls,
          presentCount,
          lateCount,
          excusedAbsentCount,
          unexcusedAbsentCount,
          compliantCount,
          recordedCount: recs.length,
          occurredSessionsCount: Math.max(occurredSessions.length, recs.length),
          absentPercent,
          compliantPercent,
          conclusion,
          isBanned: conclusion === 'BANNED',
        });
      });
    });
    return rows;
  }, [attActiveStudents, attFilteredClasses, attOccurredRecords, todayStr]);

  // Student-level breakdown: Đủ điều kiện (<=20%) + Vượt ngưỡng (>20%) + Chưa có dữ liệu = attActiveStudents.length
  const studentOverviewBreakdown = useMemo(() => {
    let eligibleCount = 0;
    let exceededCount = 0;
    let noDataCount = 0;

    attActiveStudents.forEach((st) => {
      const stRows = allDetailRows.filter((row) => row.student.id === st.id && row.absentPercent !== null);
      if (stRows.length === 0) {
        noDataCount += 1;
      } else if (stRows.some((row) => row.isBanned)) {
        exceededCount += 1;
      } else {
        eligibleCount += 1;
      }
    });

    return { eligibleCount, exceededCount, noDataCount };
  }, [attActiveStudents, allDetailRows]);

  // Timeline Statistics (Xu hướng chuyên cần theo thời gian)
  const timelineScopedRecords = useMemo(
    () =>
      attOccurredRecords.filter((rec) => {
        const d = getRecordDateStr(rec);
        if (!d) return false;
        if (timelineFromDate && d < timelineFromDate) return false;
        if (timelineToDate && d > timelineToDate) return false;
        return true;
      }),
    [attOccurredRecords, timelineFromDate, timelineToDate]
  );

  const distinctAttendanceDaysCount = useMemo(
    () => new Set(timelineScopedRecords.map((r) => getRecordDateStr(r)).filter(Boolean)).size,
    [timelineScopedRecords]
  );

  const timelinePoints: TrendPoint[] = useMemo(() => {
    const timelineMap = new Map<string, { label: string; present: number; late: number; absent: number }>();
    timelineScopedRecords.forEach((rec) => {
      const rawDate = getRecordDateStr(rec);
      if (!rawDate) return;

      let key = rawDate;
      let label = rawDate;
      if (timelineGranularity === 'day') {
        const parts = rawDate.split('-');
        label = parts.length === 3 ? `${parts[2]}/${parts[1]}` : rawDate;
      } else if (timelineGranularity === 'week') {
        const wk = getIsoWeekLabel(rawDate);
        key = wk.key;
        label = wk.label;
      } else if (timelineGranularity === 'month') {
        key = rawDate.slice(0, 7);
        const [y, m] = key.split('-');
        label = m && y ? `T${m}/${y}` : key;
      }

      const bucket = timelineMap.get(key) || { label, present: 0, late: 0, absent: 0 };
      if (rec.status === 'PRESENT') bucket.present += 1;
      else if (rec.status === 'LATE') bucket.late += 1;
      else bucket.absent += 1;
      timelineMap.set(key, bucket);
    });

    return Array.from(timelineMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, val]) => {
        const total = val.present + val.late + val.absent;
        return {
          key,
          label: val.label,
          presentCount: val.present,
          lateCount: val.late,
          absentCount: val.absent,
          totalCount: total,
          presentRate: total > 0 ? Math.round((val.present / total) * 1000) / 10 : 0,
          lateRate: total > 0 ? Math.round((val.late / total) * 1000) / 10 : 0,
          absentRate: total > 0 ? Math.round((val.absent / total) * 1000) / 10 : 0,
        };
      });
  }, [timelineScopedRecords, timelineGranularity]);

  // Detail Table Filtering, Searching & Sorting
  const filteredAndSortedDetailRows = useMemo(() => {
    const q = detailSearchQuery.trim().toLowerCase();
    const filtered = allDetailRows.filter((row) => {
      if (onlyBanned && !row.isBanned) return false;
      if (conclusionFilter !== 'ALL' && row.conclusion !== conclusionFilter) return false;
      if (q) {
        const matchMsv = row.student.id.toLowerCase().includes(q);
        const matchName = row.student.name.toLowerCase().includes(q);
        if (!matchMsv && !matchName) return false;
      }
      return true;
    });

    const conclusionOrder: Record<ConclusionStatus, number> = {
      BANNED: 3,
      WARNING: 2,
      ELIGIBLE: 1,
      NO_DATA: 0,
    };

    return [...filtered].sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case 'studentId':
          cmp = a.student.id.localeCompare(b.student.id, 'vi');
          break;
        case 'studentName':
          cmp = a.student.name.localeCompare(b.student.name, 'vi');
          break;
        case 'classId':
          cmp = (a.student.classId || '').localeCompare(b.student.classId || '', 'vi');
          break;
        case 'department':
          cmp = (a.student.department || '').localeCompare(b.student.department || '', 'vi');
          break;
        case 'classSectionName':
          cmp = a.classSection.name.localeCompare(b.classSection.name, 'vi');
          break;
        case 'term':
          cmp = getClassSemesterParts(a.classSection).term.localeCompare(
            getClassSemesterParts(b.classSection).term,
            'vi'
          );
          break;
        case 'academicYear':
          cmp = getClassSemesterParts(a.classSection).academicYear.localeCompare(
            getClassSemesterParts(b.classSection).academicYear,
            'vi'
          );
          break;
        case 'compliantCount':
          cmp = a.compliantCount - b.compliantCount;
          break;
        case 'absentPercent': {
          const av = a.absentPercent ?? -1;
          const bv = b.absentPercent ?? -1;
          cmp = av - bv;
          break;
        }
        case 'conclusion':
          cmp = conclusionOrder[a.conclusion] - conclusionOrder[b.conclusion];
          break;
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [allDetailRows, onlyBanned, conclusionFilter, detailSearchQuery, sortKey, sortDir]);

  const totalDetailCount = filteredAndSortedDetailRows.length;
  const totalDetailPages = Math.max(1, Math.ceil(totalDetailCount / detailPageSize));
  const safeDetailPage = Math.min(detailPage, totalDetailPages);
  const paginatedDetailRows = filteredAndSortedDetailRows.slice(
    (safeDetailPage - 1) * detailPageSize,
    safeDetailPage * detailPageSize
  );
  const startResultNum = totalDetailCount === 0 ? 0 : (safeDetailPage - 1) * detailPageSize + 1;
  const endResultNum = Math.min(totalDetailCount, safeDetailPage * detailPageSize);

  const toggleSort = (key: DetailSortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'absentPercent' || key === 'conclusion' ? 'desc' : 'asc');
    }
  };

  // Excel (.xlsx) Export synchronized across all 3 report tabs
  const handleExportExcel = async () => {
    if (reportSubTab === 'departments') {
      if (deptDrillSelectedDept) {
        await exportTableToExcel({
          fileName: `Thong_ke_lop_khoa_${deptDrillSelectedDept}_${todayStr}`,
          sheetName: 'Thong_ke_lop',
          title: `BÁO CÁO CHUYÊN CẦN THEO LỚP HÀNH CHÍNH - KHOA ${deptDrillSelectedDept.toUpperCase()}`,
          subtitle: `Tổng số: ${deptDrillClassStats.length} lớp hành chính`,
          columns: [
            { header: 'STT', key: 'stt', align: 'center', minWidth: 8, maxWidth: 10 },
            { header: 'Mã lớp', key: 'classId', align: 'center', minWidth: 15, maxWidth: 20 },
            { header: 'Tên lớp', key: 'className', align: 'left', minWidth: 22, maxWidth: 32 },
            { header: 'Chuyên ngành', key: 'major', align: 'left', minWidth: 20, maxWidth: 30 },
            { header: 'Khóa', key: 'cohort', align: 'center', minWidth: 10, maxWidth: 14 },
            { header: 'Khoa đào tạo', key: 'department', align: 'left', minWidth: 22, maxWidth: 34 },
            { header: 'Tổng SV', key: 'totalStudents', align: 'center', minWidth: 12, maxWidth: 14 },
            { header: 'Lượt điểm danh', key: 'records', align: 'center', minWidth: 16, maxWidth: 18 },
            { header: 'Tỷ lệ chuyên cần', key: 'compliantRate', align: 'center', minWidth: 18, maxWidth: 22 },
            { header: 'Tỷ lệ vắng không phép', key: 'absentRate', align: 'center', minWidth: 20, maxWidth: 24 },
          ],
          rows: deptDrillClassStats.map((c, idx) => ({
            stt: idx + 1,
            classId: c.classId,
            className: c.className,
            major: c.displayMajor || '—',
            cohort: c.cohort || '—',
            department: c.department,
            totalStudents: c.totalStudentCount,
            records: c.recordCount,
            compliantRate: c.recordCount > 0 && c.compliantRate !== null ? `${c.compliantRate}%` : 'Chưa có dữ liệu',
            absentRate: c.recordCount > 0 && c.absentRate !== null ? `${c.absentRate}%` : 'Chưa có dữ liệu',
          })),
        });
        triggerAlert(
          'Xuất báo cáo thành công',
          `Đã xuất báo cáo Excel gồm ${deptDrillClassStats.length} lớp thuộc khoa ${deptDrillSelectedDept}.`
        );
        return;
      }

      await exportTableToExcel({
        fileName: `Thong_ke_khoa_${todayStr}`,
        sheetName: 'Thong_ke_khoa',
        title: 'BÁO CÁO CHUYÊN CẦN THEO KHOA ĐÀO TẠO - ĐẠI HỌC HẢI PHÒNG (eHPUni)',
        subtitle: `Tổng số: ${deptStats.length} khoa đào tạo`,
        columns: [
          { header: 'STT', key: 'stt', align: 'center', minWidth: 8, maxWidth: 10 },
          { header: 'Khoa đào tạo', key: 'name', align: 'left', minWidth: 24, maxWidth: 38 },
          { header: 'Số lớp', key: 'classCount', align: 'center', minWidth: 12, maxWidth: 14 },
          { header: 'Tổng SV', key: 'totalStudents', align: 'center', minWidth: 12, maxWidth: 14 },
          { header: 'Lượt điểm danh', key: 'records', align: 'center', minWidth: 16, maxWidth: 18 },
          { header: 'Tỷ lệ chuyên cần', key: 'compliantRate', align: 'center', minWidth: 18, maxWidth: 22 },
          { header: 'Tỷ lệ vắng không phép', key: 'absentRate', align: 'center', minWidth: 20, maxWidth: 24 },
        ],
        rows: deptStats.map((d, idx) => ({
          stt: idx + 1,
          name: d.name,
          classCount: d.classCount,
          totalStudents: d.totalStudentCount,
          records: d.recordCount,
          compliantRate: d.recordCount > 0 && d.compliantRate !== null ? `${d.compliantRate}%` : 'Chưa có dữ liệu',
          absentRate: d.recordCount > 0 && d.absentRate !== null ? `${d.absentRate}%` : 'Chưa có dữ liệu',
        })),
      });
      triggerAlert('Xuất báo cáo thành công', `Đã xuất báo cáo Excel gồm ${deptStats.length} khoa.`);
      return;
    }

    if (reportSubTab === 'faceid') {
      await exportTableToExcel({
        fileName: `Bao_cao_FaceID_${todayStr}`,
        sheetName: 'Hoat_dong_FaceID',
        title: 'BÁO CÁO TÌNH TRẠNG ĐĂNG KÝ & HOẠT ĐỘNG FACE ID - ĐẠI HỌC HẢI PHÒNG (eHPUni)',
        subtitle: `Tổng SV: ${faceFilteredStudents.length} · Đã đăng ký: ${faceRegisteredStudents.length} · Chưa đăng ký: ${faceUnregisteredStudents.length}`,
        columns: [
          { header: 'STT', key: 'stt', align: 'center', minWidth: 8, maxWidth: 10 },
          { header: 'Mã SV', key: 'id', align: 'center', minWidth: 14, maxWidth: 18 },
          { header: 'Họ và tên', key: 'name', align: 'left', minWidth: 22, maxWidth: 32 },
          { header: 'Khóa', key: 'cohort', align: 'center', minWidth: 10, maxWidth: 14 },
          { header: 'Lớp hành chính', key: 'classId', align: 'center', minWidth: 16, maxWidth: 20 },
          { header: 'Khoa đào tạo', key: 'department', align: 'left', minWidth: 22, maxWidth: 34 },
          { header: 'Trạng thái học tập', key: 'academicStatus', align: 'center', minWidth: 18, maxWidth: 24 },
          { header: 'Tình trạng Face ID', key: 'faceStatus', align: 'center', minWidth: 18, maxWidth: 22 },
          { header: 'Ngày đăng ký Face ID', key: 'faceDate', align: 'center', minWidth: 18, maxWidth: 22 },
        ],
        rows: faceFilteredStudents.map((st, idx) => ({
          stt: idx + 1,
          id: st.id,
          name: st.name,
          cohort: extractCohort(st.classId, st.cohort) || '—',
          classId: st.classId || '—',
          department: st.department || '—',
          academicStatus: st.academicStatus || 'Đang học',
          faceStatus: st.facialTemplateRegistered ? 'Đã đăng ký' : 'Chưa đăng ký',
          faceDate: st.facialRegisteredAt
            ? new Date(st.facialRegisteredAt).toLocaleDateString('vi-VN')
            : '—',
        })),
      });
      triggerAlert(
        'Xuất báo cáo thành công',
        `Đã xuất báo cáo Face ID gồm ${faceFilteredStudents.length} sinh viên.`
      );
      return;
    }

    await exportTableToExcel({
      fileName: `Bao_cao_chuyen_can_EHPU_${todayStr}`,
      sheetName: 'Thong_ke_chuyen_can',
      title: 'BÁO CÁO THỐNG KÊ CHUYÊN CẦN & KHẢO THÍ - ĐẠI HỌC HẢI PHÒNG (eHPUni)',
      subtitle: `Tổng số: ${filteredAndSortedDetailRows.length} bản ghi · Ngưỡng cấm thi: Vắng >${ABSENCE_THRESHOLD_PERCENT}%`,
      columns: [
        { header: 'STT', key: 'stt', align: 'center', minWidth: 8, maxWidth: 10 },
        { header: 'MSSV', key: 'studentId', align: 'center', minWidth: 14, maxWidth: 18 },
        { header: 'Họ và tên', key: 'studentName', align: 'left', minWidth: 22, maxWidth: 32 },
        { header: 'Khóa', key: 'cohort', align: 'center', minWidth: 10, maxWidth: 14 },
        { header: 'Lớp hành chính', key: 'classId', align: 'center', minWidth: 16, maxWidth: 20 },
        { header: 'Khoa/Viện', key: 'department', align: 'left', minWidth: 20, maxWidth: 32 },
        { header: 'Lớp học phần', key: 'classSection', align: 'left', minWidth: 24, maxWidth: 36 },
        { header: 'Học kỳ', key: 'term', align: 'center', minWidth: 14, maxWidth: 18 },
        { header: 'Năm học', key: 'academicYear', align: 'center', minWidth: 15, maxWidth: 20 },
        { header: 'Buổi đạt CC', key: 'compliantCount', align: 'center', minWidth: 14, maxWidth: 16 },
        { header: 'Buổi đã ĐD', key: 'recordedCount', align: 'center', minWidth: 14, maxWidth: 16 },
        { header: 'Tỉ lệ vắng (%)', key: 'absentPercent', align: 'center', minWidth: 15, maxWidth: 18 },
        { header: 'Kết luận khảo thí', key: 'conclusion', align: 'center', minWidth: 24, maxWidth: 30 },
      ],
      rows: filteredAndSortedDetailRows.map((r, idx) => {
        const statusText =
          r.conclusion === 'NO_DATA'
            ? 'Chưa có dữ liệu'
            : r.conclusion === 'BANNED'
            ? `CẤM THI (Vắng >${ABSENCE_THRESHOLD_PERCENT}%)`
            : r.conclusion === 'WARNING'
            ? `Sắp vượt ngưỡng (${ABSENCE_WARNING_MIN_PERCENT}-${ABSENCE_THRESHOLD_PERCENT}%)`
            : 'ĐỦ ĐIỀU KIỆN';
        const semParts = getClassSemesterParts(r.classSection);
        return {
          stt: idx + 1,
          studentId: r.student.id,
          studentName: r.student.name,
          cohort: extractCohort(r.student.classId, r.student.cohort) || '—',
          classId: r.student.classId,
          department: r.student.department || '—',
          classSection: `${r.classSection.name} (${r.classSection.id})`,
          term: semParts.term || '—',
          academicYear: semParts.academicYear || '—',
          compliantCount: r.compliantCount,
          recordedCount: r.recordedCount,
          absentPercent: r.absentPercent !== null ? `${r.absentPercent}%` : 'Chưa có dữ liệu',
          conclusion: statusText,
        };
      }),
    });
    triggerAlert(
      'Xuất báo cáo thành công',
      `Đã tải xuống báo cáo Excel gồm ${filteredAndSortedDetailRows.length} bản ghi.`
    );
  };

  const resetAttendanceFilters = () => {
    setAttDeptFilter('ALL');
    setAttMajorFilter('ALL');
    setAttCohortFilter('ALL');
    setAttAdminClassFilter('ALL');
    setAttCourseFilter('ALL');
    setAttClassSectionFilter('ALL');
    setAttTermFilter('ALL');
    setAttYearFilter('ALL');
    setDetailSearchQuery('');
    setConclusionFilter('ALL');
    setOnlyBanned(false);
  };

  // ==================== DEPARTMENTS & CLASSES TAB DATA PIPELINE (NO global filters) ====================
  const allOccurredRecordsSystemWide = useMemo(() => {
    const activeAllIds = new Set(students.filter(isStudentEligibleForAttendance).map((s) => s.id));
    return attendanceRecords.filter(
      (r) => activeAllIds.has(r.studentId) && isOccurredAttendanceRecord(r)
    );
  }, [students, attendanceRecords, classMap, todayStr]);

  const deptStats = useMemo(
    () =>
      availableDepts
        .map((deptName) => {
          const allDeptStudents = students.filter((s) => s.department === deptName);
          const activeIds = new Set(
            allDeptStudents.filter(isStudentEligibleForAttendance).map((s) => s.id)
          );
          const recs = allOccurredRecordsSystemWide.filter((r) => activeIds.has(r.studentId));
          const stats = computeBucketStats(recs);
          const deptClassCount = new Set([
            ...adminClasses.filter((ac) => ac.department === deptName).map((ac) => ac.id),
            ...allDeptStudents.map((s) => s.classId).filter(Boolean),
          ]).size;
          return {
            name: deptName,
            classCount: deptClassCount,
            totalStudentCount: allDeptStudents.length,
            activeStudentCount: activeIds.size,
            ...stats,
          };
        })
        .sort((a, b) => (b.absentRate ?? -1) - (a.absentRate ?? -1)),
    [availableDepts, students, adminClasses, allOccurredRecordsSystemWide]
  );

  const deptChartData = deptStats
    .filter((d) => d.compliantRate !== null)
    .map((d) => ({
      id: d.name,
      label: d.name,
      value: d.compliantRate!,
      countText: `${d.compliantCount}/${d.recordCount} lượt chuyên cần`,
      secondaryText: `${d.activeStudentCount} SV tính chuyên cần`,
      color: '#10b981',
    }));

  const totalSystemAdminClassesCount = useMemo(
    () =>
      new Set([
        ...adminClasses.map((ac) => ac.id).filter(Boolean),
        ...students.map((s) => s.classId).filter(Boolean),
      ]).size,
    [adminClasses, students]
  );

  // Selected Khoa -> all cohorts & all classes inside that Khoa
  const deptDrillClassesRaw = useMemo(() => {
    if (!deptDrillSelectedDept) return [];
    const map = new Map<
      string,
      { classId: string; className: string; major: string; studentMajors: string[]; cohort: string; department: string }
    >();

    adminClasses
      .filter((ac) => ac.department === deptDrillSelectedDept)
      .forEach((ac) => {
        map.set(ac.id, {
          classId: ac.id,
          className: ac.name || ac.id,
          major: ac.major?.trim() || '',
          studentMajors: [],
          cohort: ac.cohort || extractCohort(ac.id),
          department: ac.department,
        });
      });

    students
      .filter((s) => s.department === deptDrillSelectedDept && s.classId)
      .forEach((s) => {
        const studentMajor = s.major?.trim() || '';
        const existing = map.get(s.classId);
        if (!existing) {
          map.set(s.classId, {
            classId: s.classId,
            className: s.classId,
            major: studentMajor,
            studentMajors: studentMajor ? [studentMajor] : [],
            cohort: extractCohort(s.classId, s.cohort),
            department: s.department,
          });
        } else {
          if (!existing.major && studentMajor) {
            existing.major = studentMajor;
          }
          if (studentMajor && !existing.studentMajors.includes(studentMajor)) {
            existing.studentMajors.push(studentMajor);
          }
        }
      });

    return Array.from(map.values()).sort((a, b) => a.classId.localeCompare(b.classId, 'vi'));
  }, [deptDrillSelectedDept, adminClasses, students]);

  const deptDrillMajors = useMemo(() => {
    if (!deptDrillSelectedDept) return [];
    const deptObj = departments.find((d) => d.name === deptDrillSelectedDept);
    return Array.from(
      new Set(
        [
          ...(deptObj?.majors || []),
          ...deptDrillClassesRaw.map((c) => c.major).filter(Boolean),
          ...deptDrillClassesRaw.flatMap((c) => c.studentMajors).filter(Boolean),
        ].filter(Boolean)
      )
    ).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [deptDrillSelectedDept, departments, deptDrillClassesRaw]);

  const deptDrillCohorts = useMemo(
    () =>
      Array.from(
        new Set(
          deptDrillClassesRaw
            .filter(
              (c) =>
                deptDrillMajorFilter === 'ALL' ||
                c.major === deptDrillMajorFilter ||
                c.studentMajors.includes(deptDrillMajorFilter)
            )
            .map((c) => c.cohort)
            .filter(Boolean)
        )
      ).sort(),
    [deptDrillClassesRaw, deptDrillMajorFilter]
  );

  const deptDrillClassOptions = useMemo(
    () =>
      deptDrillClassesRaw
        .filter((c) => {
          const matchMajor =
            deptDrillMajorFilter === 'ALL' ||
            c.major === deptDrillMajorFilter ||
            c.studentMajors.includes(deptDrillMajorFilter);
          const matchCohort = deptDrillCohortFilter === 'ALL' || c.cohort === deptDrillCohortFilter;
          return matchMajor && matchCohort;
        })
        .map((c) => c.classId),
    [deptDrillClassesRaw, deptDrillMajorFilter, deptDrillCohortFilter]
  );

  const deptDrillClassStats = useMemo(() => {
    if (!deptDrillSelectedDept) return [];
    return deptDrillClassesRaw
      .filter((c) => {
        const matchMajor =
          deptDrillMajorFilter === 'ALL' ||
          c.major === deptDrillMajorFilter ||
          c.studentMajors.includes(deptDrillMajorFilter);
        const matchCohort = deptDrillCohortFilter === 'ALL' || c.cohort === deptDrillCohortFilter;
        const matchClass = deptDrillClassFilter === 'ALL' || c.classId === deptDrillClassFilter;
        return matchMajor && matchCohort && matchClass;
      })
      .map((c) => {
        const allClsStudents = students.filter((s) => {
          if (s.department !== deptDrillSelectedDept || s.classId !== c.classId) return false;
          if (deptDrillMajorFilter === 'ALL') return true;
          if (s.major) return s.major === deptDrillMajorFilter;
          return c.major === deptDrillMajorFilter;
        });
        const activeIds = new Set(
          allClsStudents.filter(isStudentEligibleForAttendance).map((s) => s.id)
        );
        const recs = allOccurredRecordsSystemWide.filter((r) => activeIds.has(r.studentId));
        const stats = computeBucketStats(recs);
        return {
          ...c,
          displayMajor: deptDrillMajorFilter !== 'ALL' ? deptDrillMajorFilter : c.major,
          totalStudentCount: allClsStudents.length,
          activeStudentCount: activeIds.size,
          ...stats,
        };
      })
      .sort((a, b) => (b.absentRate ?? -1) - (a.absentRate ?? -1));
  }, [
    deptDrillSelectedDept,
    deptDrillClassesRaw,
    deptDrillMajorFilter,
    deptDrillCohortFilter,
    deptDrillClassFilter,
    students,
    allOccurredRecordsSystemWide,
  ]);

  const top10AdminClassesChartData = deptDrillClassStats
    .filter((c) => c.absentRate !== null)
    .slice(0, 10)
    .map((c) => ({
      id: c.classId,
      label: c.classId,
      subLabel:
        c.displayMajor && c.cohort
          ? `${c.displayMajor} · ${c.cohort}`
          : c.displayMajor || (c.cohort ? `Khóa ${c.cohort}` : c.department),
      value: c.absentRate!,
      countText: `${c.unexcusedAbsentCount}/${c.recordCount} lượt vắng`,
      secondaryText: `${c.activeStudentCount} SV · Chuyên cần ${c.compliantRate}%`,
      color:
        c.absentRate! > ABSENCE_THRESHOLD_PERCENT
          ? '#ef4444'
          : c.absentRate! >= ABSENCE_WARNING_MIN_PERCENT
          ? '#f59e0b'
          : '#10b981',
    }));

  const modalPageSize = 20;
  const totalClassModalPages = Math.max(1, Math.ceil(deptDrillClassStats.length / modalPageSize));
  const safeClassModalPage = Math.min(allClassesPage, totalClassModalPages);
  const paginatedClassesModal = deptDrillClassStats.slice(
    (safeClassModalPage - 1) * modalPageSize,
    safeClassModalPage * modalPageSize
  );

  // ==================== FACE ID TAB DATA PIPELINE (NO Course/ClassSection/Semester filters) ====================
  const faceAvailableCohorts = useMemo(
    () =>
      Array.from(
        new Set(
          students
            .filter((s) => faceDeptFilter === 'ALL' || s.department === faceDeptFilter)
            .map((s) => extractCohort(s.classId, s.cohort))
            .filter(Boolean)
        )
      ).sort(),
    [students, faceDeptFilter]
  );

  const faceAvailableAdminClasses = useMemo(
    () =>
      Array.from(
        new Set(
          students
            .filter((s) => {
              const matchDept = faceDeptFilter === 'ALL' || s.department === faceDeptFilter;
              const matchMajor = faceMajorFilter === 'ALL' || (s.major || '') === faceMajorFilter;
              const matchCohort =
                faceCohortFilter === 'ALL' || extractCohort(s.classId, s.cohort) === faceCohortFilter;
              return matchDept && matchMajor && matchCohort;
            })
            .map((s) => s.classId)
            .filter(Boolean)
        )
      ).sort((a, b) => a.localeCompare(b, 'vi')),
    [students, faceDeptFilter, faceMajorFilter, faceCohortFilter]
  );

  const faceFilteredStudents = useMemo(
    () =>
      students.filter((st) => {
        const matchDept = faceDeptFilter === 'ALL' || st.department === faceDeptFilter;
        const matchMajor = faceMajorFilter === 'ALL' || (st.major || '') === faceMajorFilter;
        const matchCohort =
          faceCohortFilter === 'ALL' || extractCohort(st.classId, st.cohort) === faceCohortFilter;
        const matchAdminClass = faceAdminClassFilter === 'ALL' || st.classId === faceAdminClassFilter;
        return matchDept && matchMajor && matchCohort && matchAdminClass;
      }),
    [students, faceDeptFilter, faceMajorFilter, faceCohortFilter, faceAdminClassFilter]
  );

  const faceFilteredStudentIds = useMemo(
    () => new Set(faceFilteredStudents.map((s) => s.id)),
    [faceFilteredStudents]
  );

  const faceRegisteredStudents = useMemo(
    () => faceFilteredStudents.filter((s) => s.facialTemplateRegistered),
    [faceFilteredStudents]
  );
  const faceUnregisteredStudents = useMemo(
    () => faceFilteredStudents.filter((s) => !s.facialTemplateRegistered),
    [faceFilteredStudents]
  );

  const mergedFaceLogs = useMemo(() => {
    const clientItems: FaceStatsLogEntry[] = faceRecognitionLogs.map((l) => ({
      studentId: l.studentId,
      classSectionId: l.classSectionId,
      timestamp: l.timestamp,
      similarityPercent: l.similarityPercent ?? 0,
      passed: l.success,
      reason: l.reason || null,
    }));
    const serverItems = backendFaceLogs || [];
    const seen = new Set<string>();
    const combined: FaceStatsLogEntry[] = [];
    [...serverItems, ...clientItems].forEach((item) => {
      const k = `${item.studentId}|${item.timestamp}|${item.passed}`;
      if (!seen.has(k)) {
        seen.add(k);
        combined.push(item);
      }
    });
    return combined
      .filter((log) => faceFilteredStudentIds.has(log.studentId))
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  }, [faceRecognitionLogs, backendFaceLogs, faceFilteredStudentIds]);

  const livenessAttendanceRecords = useMemo(
    () =>
      allOccurredRecordsSystemWide.filter(
        (r) => r.verifiedMethod === 'FACIAL_LIVENESS' && faceFilteredStudentIds.has(r.studentId)
      ),
    [allOccurredRecordsSystemWide, faceFilteredStudentIds]
  );

  const faceSuccessCount =
    mergedFaceLogs.length > 0
      ? mergedFaceLogs.filter((l) => l.passed).length
      : livenessAttendanceRecords.length;
  const faceFailLogs = mergedFaceLogs.filter((l) => !l.passed);
  const faceFailCount = faceFailLogs.length;
  const faceTotalAttempts = faceSuccessCount + faceFailCount;

  const totalUnregFacePages = Math.max(1, Math.ceil(faceUnregisteredStudents.length / modalPageSize));
  const safeUnregFacePage = Math.min(unregFacePage, totalUnregFacePages);
  const paginatedUnregStudents = faceUnregisteredStudents.slice(
    (safeUnregFacePage - 1) * modalPageSize,
    safeUnregFacePage * modalPageSize
  );

  // Headings
  const pageHeadingTitle =
    reportSubTab === 'departments'
      ? 'Thống kê khoa và lớp'
      : reportSubTab === 'faceid'
      ? 'Hoạt động Face ID'
      : 'Thống kê chuyên cần';

  const pageHeadingSubtitle =
    reportSubTab === 'departments'
      ? 'Phân tích tỷ lệ chuyên cần và vắng mặt theo Khoa đào tạo, Chuyên ngành, Khóa và Lớp hành chính trên các buổi đã diễn ra.'
      : reportSubTab === 'faceid'
      ? 'Theo dõi tình trạng đăng ký khuôn mặt và nhật ký xác thực Face ID thành công / thất bại.'
      : 'Tổng quan chuyên cần sinh viên, xu hướng thời gian và điều kiện dự thi.';

  const hasActiveAttendanceFilters =
    attDeptFilter !== 'ALL' ||
    attMajorFilter !== 'ALL' ||
    attCohortFilter !== 'ALL' ||
    attAdminClassFilter !== 'ALL' ||
    attCourseFilter !== 'ALL' ||
    attClassSectionFilter !== 'ALL' ||
    attTermFilter !== 'ALL' ||
    attYearFilter !== 'ALL' ||
    onlyBanned ||
    conclusionFilter !== 'ALL' ||
    detailSearchQuery.trim() !== '';

  const attendancePieSlices = [
    { label: 'Có mặt đúng giờ', value: totalPresentExact, color: '#10b981' },
    { label: 'Đi muộn', value: totalLate, color: '#f59e0b' },
    ...(totalExcusedAbsent > 0
      ? [{ label: 'Vắng có phép', value: totalExcusedAbsent, color: '#0d9488' }]
      : []),
    {
      label: totalExcusedAbsent > 0 ? 'Vắng không phép' : 'Vắng mặt',
      value: totalUnexcusedAbsent,
      color: '#ef4444',
    },
  ];

  return (
    <div className="space-y-5">
      {/* Page Header + Timestamp + Export Button */}
      <div className="bg-white p-5 border border-slate-200 rounded-2xl flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h3 className="text-lg font-extrabold text-slate-900">{pageHeadingTitle}</h3>
          <p className="text-xs text-slate-500 mt-1">{pageHeadingSubtitle}</p>
          <p className="text-[11px] font-mono text-slate-500 mt-1.5 tabular-nums">
            Dữ liệu tính đến: <strong className="text-slate-700">{dataAsOfLabel}</strong>
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportExcel}
          className="px-4 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors whitespace-nowrap"
        >
          <Download className="h-4 w-4" />
          Xuất file Excel
        </button>
      </div>

      {/* ================= 1. THỐNG KÊ CHUYÊN CẦN ================= */}
      {reportSubTab === 'attendance' && (
        <div className="space-y-5">
          {/* Bộ lọc 2 hàng x 3 ô (gộp Khoa & Chuyên ngành bằng Mega Menu 2 cấp) */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="text-xs font-bold text-slate-800">
                Bộ lọc thống kê chuyên cần
              </div>
              {hasActiveAttendanceFilters && (
                <button
                  type="button"
                  onClick={resetAttendanceFilters}
                  className="text-xs font-bold text-red-600 hover:underline cursor-pointer"
                >
                  Xóa tất cả bộ lọc
                </button>
              )}
            </div>

            <div className="space-y-3.5 text-xs">
              {/* Hàng 1: Khoa & Chuyên ngành (Mega Menu) | Khóa | Lớp hành chính */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-slate-500 block">
                    Khoa &amp; Chuyên ngành
                  </label>
                  <DepartmentMajorMegaMenu
                    departments={departments}
                    extraDeptNames={availableDepts}
                    extraMajorsByDept={studentMajorsByDept}
                    selectedDept={attDeptFilter}
                    selectedMajor={attMajorFilter}
                    allValue="ALL"
                    onChange={(nextDept, nextMajor) => {
                      setAttDeptFilter(nextDept);
                      setAttMajorFilter(nextMajor);
                      setAttCohortFilter('ALL');
                      setAttAdminClassFilter('ALL');
                    }}
                    placeholder="-- Tất cả Khoa & Chuyên ngành --"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-slate-500 block">Khóa đào tạo</label>
                  <select
                    value={attCohortFilter}
                    onChange={(e) => {
                      setAttCohortFilter(e.target.value);
                      setAttAdminClassFilter('ALL');
                    }}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="ALL">Tất cả Khóa</option>
                    {attAvailableCohorts.map((c) => (
                      <option key={c} value={c}>
                        Khóa {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-slate-500 block">Lớp hành chính</label>
                  <select
                    value={attAdminClassFilter}
                    onChange={(e) => setAttAdminClassFilter(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="ALL">Tất cả Lớp hành chính</option>
                    {attAvailableAdminClasses.map((ac) => (
                      <option key={ac} value={ac}>
                        {ac}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Hàng 2: Học phần | Lớp học phần | Học kỳ | Năm học */}
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3.5">
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-slate-500 block">Học phần</label>
                  <select
                    value={attCourseFilter}
                    onChange={(e) => {
                      setAttCourseFilter(e.target.value);
                      setAttClassSectionFilter('ALL');
                    }}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="ALL">Tất cả Học phần</option>
                    {attAvailableCourses.map((co) => (
                      <option key={co.id} value={co.id}>
                        [{co.id}] {co.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-slate-500 block">Lớp học phần</label>
                  <select
                    value={attClassSectionFilter}
                    onChange={(e) => setAttClassSectionFilter(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="ALL">Tất cả Lớp học phần</option>
                    {attAvailableClassSections.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.id})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-slate-500 block">Học kỳ</label>
                  <select
                    value={attTermFilter}
                    onChange={(e) => setAttTermFilter(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="ALL">Tất cả Học kỳ</option>
                    {attAvailableTerms.map((term) => (
                      <option key={term} value={term}>
                        {term}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-slate-500 block">Năm học</label>
                  <select
                    value={attYearFilter}
                    onChange={(e) => setAttYearFilter(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="ALL">Tất cả Năm học</option>
                    {attAvailableYears.map((yr) => (
                      <option key={yr} value={yr}>
                        {yr}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          </div>

          {/* 4 thẻ thống kê + Dòng đối soát tổng sinh viên */}
          <div className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              <div className="bg-white border border-slate-200 rounded-2xl p-4 flex items-start gap-3.5">
                <div className="p-2.5 bg-blue-50 text-blue-700 rounded-xl shrink-0">
                  <Users className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <span className="text-[11px] font-semibold text-slate-500 block">Tổng sinh viên</span>
                  <span className="text-2xl font-extrabold text-slate-900 tabular-nums">
                    {attFilteredStudents.length}
                  </span>
                  <p className="text-[10px] text-slate-500 mt-1 leading-snug">
                    {attActiveStudents.length} đang học
                    {attExcludedStudentsCount > 0 ? ` · ${attExcludedStudentsCount} bị khóa/tạm ngưng` : ''}
                  </p>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-4 flex items-start gap-3.5">
                <div className="p-2.5 bg-emerald-50 text-emerald-700 rounded-xl shrink-0">
                  <CheckCircle className="h-5 w-5" />
                </div>
                <div>
                  <span className="text-[11px] font-semibold text-slate-500 block">Tỷ lệ chuyên cần</span>
                  <span className="text-2xl font-extrabold text-emerald-700 tabular-nums">
                    {avgAttendanceRate !== null ? `${avgAttendanceRate}%` : 'Chưa có dữ liệu'}
                  </span>
                  <p className="text-[10px] text-slate-400 mt-1">
                    {totalRealRecords > 0
                      ? `${totalCompliantTurns}/${totalRealRecords} lượt đạt`
                      : 'Chưa có lượt điểm danh'}
                  </p>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-4 flex items-start gap-3.5">
                <div className="p-2.5 bg-emerald-50 text-emerald-700 rounded-xl shrink-0">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div>
                  <span className="text-[11px] font-semibold text-slate-500 block">
                    Số sinh viên đủ điều kiện
                  </span>
                  <span className="text-2xl font-extrabold text-emerald-700 tabular-nums">
                    {studentOverviewBreakdown.eligibleCount}
                  </span>
                  <p className="text-[10px] text-slate-400 mt-1">
                    Vắng ≤{ABSENCE_THRESHOLD_PERCENT}% (gồm mức cảnh báo)
                  </p>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-4 flex items-start gap-3.5">
                <div className="p-2.5 bg-red-50 text-red-600 rounded-xl shrink-0">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div>
                  <span className="text-[11px] font-semibold text-slate-500 block">
                    Số sinh viên vượt ngưỡng vắng
                  </span>
                  <span className="text-2xl font-extrabold text-red-600 tabular-nums">
                    {studentOverviewBreakdown.exceededCount}
                  </span>
                  <p className="text-[10px] text-slate-500 mt-1">
                    Vắng &gt;{ABSENCE_THRESHOLD_PERCENT}% · Chưa có dữ liệu:{' '}
                    <strong className="text-slate-700">{studentOverviewBreakdown.noDataCount}</strong>
                  </p>
                </div>
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-2 text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2 tabular-nums">
              <span>
                Phân bổ: <strong className="text-emerald-700">{studentOverviewBreakdown.eligibleCount}</strong> Đủ điều kiện +{' '}
                <strong className="text-red-600">{studentOverviewBreakdown.exceededCount}</strong> Vượt ngưỡng +{' '}
                <strong className="text-slate-800">{studentOverviewBreakdown.noDataCount}</strong> Chưa có dữ liệu
                {attExcludedStudentsCount > 0 && (
                  <>
                    {' '}+ <strong className="text-amber-700">{attExcludedStudentsCount}</strong> Khóa/Tạm ngưng
                  </>
                )}{' '}
                = <strong className="text-slate-900">{attFilteredStudents.length}</strong> sinh viên
              </span>
            </div>
          </div>

          {/* Biểu đồ thu gọn Có mặt đúng giờ, Đi muộn & Vắng mặt — chú giải đặt bên cạnh */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
              <div className="lg:max-w-xs space-y-1">
                <h4 className="text-sm font-bold text-slate-900">
                  Tỷ lệ Có mặt đúng giờ, Đi muộn &amp; Vắng mặt
                </h4>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Tổng hợp từ <strong className="text-slate-800 tabular-nums">{totalRealRecords}</strong> lượt
                  điểm danh thực tế trên các buổi đã diễn ra.
                </p>
              </div>

              <div className="flex-1">
                <PieDonutChart
                  compact
                  slices={attendancePieSlices}
                  centerLabel="Chuyên cần"
                  centerValue={avgAttendanceRate !== null ? `${avgAttendanceRate}%` : 'Chưa có dữ liệu'}
                  emptyMessage="Chưa có dữ liệu điểm danh thực tế trên các buổi đã diễn ra."
                />
              </div>
            </div>
          </div>

          {/* Xu hướng chuyên cần theo thời gian */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
              <div>
                <h4 className="text-sm font-extrabold text-slate-900">
                  Xu hướng chuyên cần theo thời gian
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  Theo dõi diễn biến tỷ lệ có mặt, đi muộn và vắng mặt theo ngày, tuần hoặc tháng.
                </p>
              </div>
            </div>

            <div className="space-y-4">
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 flex flex-wrap items-end justify-between gap-3 text-xs">
                <div className="flex flex-wrap items-end gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-slate-500 block">Từ ngày</label>
                    <input
                      type="date"
                      value={timelineFromDate}
                      onChange={(e) => setTimelineFromDate(e.target.value)}
                      className="bg-white border border-slate-200 rounded-xl px-3 py-1.5 font-mono text-slate-800"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-slate-500 block">Đến ngày</label>
                    <input
                      type="date"
                      value={timelineToDate}
                      onChange={(e) => setTimelineToDate(e.target.value)}
                      className="bg-white border border-slate-200 rounded-xl px-3 py-1.5 font-mono text-slate-800"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setTimelineFromDate(getDaysAgoIso(29));
                      setTimelineToDate(toLocalIsoDate(new Date()));
                    }}
                    className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 font-bold text-slate-700 cursor-pointer"
                  >
                    30 ngày gần nhất
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTimelineFromDate('');
                      setTimelineToDate('');
                    }}
                    className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 font-semibold text-slate-600 cursor-pointer"
                  >
                    Toàn thời gian
                  </button>
                </div>

                <div className="flex bg-white p-1 rounded-xl border border-slate-200 gap-1">
                  {[
                    { id: 'day' as TimelineGranularity, label: 'Theo ngày' },
                    { id: 'week' as TimelineGranularity, label: 'Theo tuần' },
                    { id: 'month' as TimelineGranularity, label: 'Theo tháng' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setTimelineGranularity(opt.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                        timelineGranularity === opt.id
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5">
                  <span className="text-[11px] font-semibold text-slate-500 block">Tổng lượt điểm danh</span>
                  <span className="text-xl font-extrabold text-slate-900 tabular-nums mt-0.5 block">
                    {timelineScopedRecords.length}
                  </span>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5">
                  <span className="text-[11px] font-semibold text-slate-500 block">Số lượt có mặt &amp; muộn</span>
                  <span className="text-xl font-extrabold text-emerald-700 tabular-nums mt-0.5 block">
                    {timelineScopedRecords.filter((r) => r.status === 'PRESENT' || r.status === 'LATE').length}
                  </span>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5">
                  <span className="text-[11px] font-semibold text-slate-500 block">Số lượt vắng mặt</span>
                  <span className="text-xl font-extrabold text-red-600 tabular-nums mt-0.5 block">
                    {timelineScopedRecords.filter((r) => r.status === 'ABSENT').length}
                  </span>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5">
                  <span className="text-[11px] font-semibold text-slate-500 block">Số ngày có điểm danh</span>
                  <span className="text-xl font-extrabold text-blue-600 tabular-nums mt-0.5 block">
                    {distinctAttendanceDaysCount}
                  </span>
                </div>
              </div>

              {timelinePoints.length < 3 ? (
                <div className="h-44 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 flex flex-col items-center justify-center p-6 text-center space-y-1.5">
                  <Calendar className="h-7 w-7 text-slate-300" />
                  <p className="text-xs font-bold text-slate-600">Cần ít nhất 3 mốc để vẽ xu hướng</p>
                  <p className="text-[11px] text-slate-400">
                    Hiện có {timelinePoints.length} mốc thời gian trong khoảng lọc.
                  </p>
                </div>
              ) : (
                <TrendLineChart
                  points={timelinePoints}
                  emptyMessage="Chưa có dữ liệu điểm danh thực tế theo thời gian để vẽ biểu đồ đường."
                />
              )}

              {timelinePoints.length > 0 && (
                <div className="border border-slate-200 rounded-2xl overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-center text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-200">
                          <th className="px-4 py-3.5 min-w-[140px] text-center">Giai đoạn</th>
                          <th className="px-4 py-3.5 text-center whitespace-nowrap w-40">Tổng lượt điểm danh</th>
                          <th className="px-4 py-3.5 text-center whitespace-nowrap w-36">Có mặt</th>
                          <th className="px-4 py-3.5 text-center whitespace-nowrap w-36">Đi muộn</th>
                          <th className="px-4 py-3.5 text-center whitespace-nowrap w-36">Vắng mặt</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {timelinePoints.map((pt) => (
                          <tr key={pt.key} className="hover:bg-slate-50/70">
                            <td className="px-4 py-3.5 align-middle text-center font-mono font-bold text-slate-900 whitespace-nowrap">{pt.label}</td>
                            <td className="px-4 py-3.5 align-middle text-center font-mono tabular-nums">{pt.totalCount}</td>
                            <td className="px-4 py-3.5 align-middle text-center font-mono text-emerald-700 font-bold tabular-nums whitespace-nowrap">
                              {pt.presentCount} ({pt.presentRate}%)
                            </td>
                            <td className="px-4 py-3.5 align-middle text-center font-mono text-amber-600 font-bold tabular-nums whitespace-nowrap">
                              {pt.lateCount} ({pt.lateRate}%)
                            </td>
                            <td className="px-4 py-3.5 align-middle text-center font-mono text-red-600 font-bold tabular-nums whitespace-nowrap">
                              {pt.absentCount} ({pt.absentRate}%)
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Bảng danh sách sinh viên chi tiết & Điều kiện dự thi */}
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="p-4 bg-slate-50 border-b border-slate-200 space-y-3">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  Danh sách sinh viên chi tiết &amp; Điều kiện khảo thí
                </div>

                <label className="flex items-center gap-2 bg-white border border-red-200 rounded-xl px-3 py-1.5 cursor-pointer text-xs font-bold text-red-700 select-none self-start lg:self-auto">
                  <input
                    type="checkbox"
                    checked={onlyBanned}
                    onChange={(e) => setOnlyBanned(e.target.checked)}
                    className="h-4 w-4 rounded text-red-600 cursor-pointer"
                  />
                  <span>Chỉ hiện SV bị CẤM THI (&gt;{ABSENCE_THRESHOLD_PERCENT}% vắng)</span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={detailSearchQuery}
                    onChange={(e) => setDetailSearchQuery(e.target.value)}
                    placeholder="Tìm theo MSV hoặc họ tên..."
                    className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <select
                  value={conclusionFilter}
                  onChange={(e) => setConclusionFilter(e.target.value as 'ALL' | ConclusionStatus)}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="ALL">Tất cả kết luận khảo thí</option>
                  <option value="ELIGIBLE">Đủ điều kiện (&lt;{ABSENCE_WARNING_MIN_PERCENT}% vắng)</option>
                  <option value="WARNING">
                    Đủ điều kiện – Sắp vượt ngưỡng ({ABSENCE_WARNING_MIN_PERCENT}%–{ABSENCE_THRESHOLD_PERCENT}%)
                  </option>
                  <option value="BANNED">Cấm thi (&gt;{ABSENCE_THRESHOLD_PERCENT}% vắng)</option>
                  <option value="NO_DATA">Chưa có dữ liệu</option>
                </select>

                <div className="flex items-center justify-between sm:justify-end gap-2">
                  <span className="text-[11px] font-semibold text-slate-500">Số dòng/trang:</span>
                  <select
                    value={detailPageSize}
                    onChange={(e) => setDetailPageSize(Number(e.target.value) as 20 | 50 | 100)}
                    className="px-2.5 py-2 bg-white border border-slate-200 rounded-xl font-mono font-bold text-slate-700"
                  >
                    <option value={20}>20</option>
                    <option value={50}>50</option>
                    <option value={100}>100</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="overflow-auto max-h-[540px]">
              <table className="w-full text-center text-xs border-collapse">
                <thead className="sticky top-0 z-10 bg-slate-50 shadow-[0_1px_0_0_#e2e8f0]">
                  <tr className="text-slate-500 font-semibold">
                    {[
                      { key: 'studentId' as DetailSortKey, label: 'MSV', width: 'w-28' },
                      { key: 'studentName' as DetailSortKey, label: 'Sinh viên', width: 'min-w-[160px]' },
                      { key: 'classId' as DetailSortKey, label: 'Khóa / Lớp HC', width: 'min-w-[125px]' },
                      { key: 'department' as DetailSortKey, label: 'Khoa', width: 'min-w-[140px]' },
                      { key: 'classSectionName' as DetailSortKey, label: 'Lớp Học Phần', width: 'min-w-[180px]' },
                      { key: 'term' as DetailSortKey, label: 'Học kỳ', width: 'w-28' },
                      { key: 'academicYear' as DetailSortKey, label: 'Năm học', width: 'w-32' },
                      { key: 'compliantCount' as DetailSortKey, label: 'Đạt chuyên cần / Đã điểm danh', width: 'w-44' },
                      { key: 'absentPercent' as DetailSortKey, label: 'Tỉ lệ vắng', width: 'w-28' },
                      { key: 'conclusion' as DetailSortKey, label: 'Kết luận Khảo thí', width: 'w-44' },
                    ].map((col) => (
                      <th key={col.key} className={`px-4 py-3.5 whitespace-nowrap text-center ${col.width}`}>
                        <button
                          type="button"
                          onClick={() => toggleSort(col.key)}
                          className={`inline-flex items-center justify-center gap-1 hover:text-slate-900 cursor-pointer ${
                            sortKey === col.key ? 'text-slate-900 font-bold' : ''
                          }`}
                        >
                          <span>{col.label}</span>
                          <ArrowUpDown className="h-3 w-3 opacity-70" />
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {paginatedDetailRows.map((row, idx) => {
                    const semParts = getClassSemesterParts(row.classSection);
                    return (
                    <tr
                      key={`${row.student.id}-${row.classSection.id}-${idx}`}
                      className={`hover:bg-slate-50 ${
                        row.conclusion === 'BANNED'
                          ? 'bg-red-50/20'
                          : row.conclusion === 'WARNING'
                          ? 'bg-amber-50/20'
                          : ''
                      }`}
                    >
                      <td className="px-4 py-3.5 align-middle text-center font-mono font-bold text-slate-900 whitespace-nowrap">
                        {row.student.id}
                      </td>
                      <td className="px-4 py-3.5 align-middle text-center font-bold text-slate-900">{row.student.name}</td>
                      <td className="px-4 py-3.5 align-middle text-center text-slate-600 whitespace-nowrap">
                        {row.student.classId}
                        {extractCohort(row.student.classId, row.student.cohort) && (
                          <span className="text-slate-400">
                            {' '}
                            · {extractCohort(row.student.classId, row.student.cohort)}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 align-middle text-center text-slate-600">{row.student.department || '—'}</td>
                      <td className="px-4 py-3.5 align-middle text-center">
                        <div className="font-semibold text-slate-900">{row.classSection.name}</div>
                        <div className="text-[11px] text-slate-400 font-mono">
                          {row.classSection.id}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 align-middle text-center font-semibold text-slate-700 whitespace-nowrap">
                        {semParts.term || '—'}
                      </td>
                      <td className="px-4 py-3.5 align-middle text-center font-mono text-slate-600 whitespace-nowrap">
                        {semParts.academicYear || '—'}
                      </td>
                      <td className="px-4 py-3.5 align-middle text-center font-mono tabular-nums whitespace-nowrap">
                        {row.recordedCount > 0 ? (
                          <span>
                            <span className="font-bold text-emerald-700">{row.compliantCount}</span> /{' '}
                            <span className="text-slate-600">{row.recordedCount} buổi</span>
                          </span>
                        ) : (
                          <span className="text-slate-400">Chưa điểm danh</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 align-middle text-center font-mono font-bold tabular-nums whitespace-nowrap">
                        {row.absentPercent !== null ? (
                          <span
                            className={
                              row.conclusion === 'BANNED'
                                ? 'text-red-600'
                                : row.conclusion === 'WARNING'
                                ? 'text-amber-600'
                                : 'text-emerald-700'
                            }
                          >
                            {row.absentPercent}%
                          </span>
                        ) : (
                          <span className="text-slate-400 font-normal">Chưa có dữ liệu</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 align-middle text-center whitespace-nowrap">
                        {row.conclusion === 'NO_DATA' ? (
                          <span className="text-xs font-semibold text-slate-400">
                            Chưa có dữ liệu
                          </span>
                        ) : row.conclusion === 'BANNED' ? (
                          <span className="inline-flex items-center justify-center gap-1 text-[11px] font-bold text-white bg-red-600 px-2.5 py-1 rounded-md">
                            <AlertTriangle className="h-3.5 w-3.5" />
                            CẤM THI (&gt;{ABSENCE_THRESHOLD_PERCENT}%)
                          </span>
                        ) : row.conclusion === 'WARNING' ? (
                          <span className="inline-flex items-center justify-center gap-1 text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-300 px-2.5 py-1 rounded-md">
                            <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                            SẮP VƯỢT NGƯỠNG ({ABSENCE_WARNING_MIN_PERCENT}–{ABSENCE_THRESHOLD_PERCENT}%)
                          </span>
                        ) : (
                          <span className="inline-flex items-center justify-center gap-1 text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-md">
                            <CheckCircle className="h-3.5 w-3.5 text-emerald-600" />
                            ĐỦ ĐIỀU KIỆN
                          </span>
                        )}
                      </td>
                    </tr>
                    );
                  })}

                  {paginatedDetailRows.length === 0 && (
                    <tr>
                      <td colSpan={10} className="p-10 text-center text-slate-400">
                        Không tìm thấy bản ghi sinh viên nào phù hợp với bộ lọc hiện tại.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <span className="font-medium text-slate-600 tabular-nums">
                Hiển thị <strong>{startResultNum}–{endResultNum}</strong> trên <strong>{totalDetailCount}</strong> kết quả
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safeDetailPage <= 1}
                  onClick={() => setDetailPage((p) => Math.max(1, p - 1))}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-bold cursor-pointer disabled:opacity-40"
                >
                  Trước
                </button>
                <span className="px-3 py-1.5 font-mono font-bold text-slate-700 tabular-nums">
                  Trang {safeDetailPage}/{totalDetailPages}
                </span>
                <button
                  type="button"
                  disabled={safeDetailPage >= totalDetailPages}
                  onClick={() => setDetailPage((p) => Math.min(totalDetailPages, p + 1))}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-bold cursor-pointer disabled:opacity-40"
                >
                  Sau
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= 2. THỐNG KÊ KHOA VÀ LỚP (Bỏ toàn bộ bộ lọc ở cấp Khoa; khi Xem lớp chỉ lọc Khóa & Lớp) ================= */}
      {reportSubTab === 'departments' && (
        <div className="space-y-5">
          {deptDrillSelectedDept === null ? (
            /* Cấp Khoa: Không có bộ lọc */
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <span className="text-[11px] font-semibold text-slate-500 block">Tổng số Khoa</span>
                  <span className="text-2xl font-extrabold text-slate-900 tabular-nums mt-1 block">
                    {deptStats.length}
                  </span>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <span className="text-[11px] font-semibold text-slate-500 block">
                    Tổng số Lớp hành chính
                  </span>
                  <span className="text-2xl font-extrabold text-blue-600 tabular-nums mt-1 block">
                    {totalSystemAdminClassesCount}
                  </span>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <span className="text-[11px] font-semibold text-slate-500 block">Tổng sinh viên</span>
                  <span className="text-2xl font-extrabold text-teal-700 tabular-nums mt-1 block">
                    {students.length}
                  </span>
                </div>
              </div>

              {deptStats.length > 1 && deptChartData.length > 1 ? (
                <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
                  <div className="border-b border-slate-100 pb-3">
                    <h4 className="text-sm font-bold text-slate-900">Biểu đồ tỷ lệ chuyên cần theo Khoa</h4>
                    <p className="text-xs text-slate-500">
                      Bấm vào cột Khoa hoặc nút &quot;Xem lớp&quot; để xem toàn bộ các lớp và khóa trong khoa
                    </p>
                  </div>
                  <VerticalBarChart
                    data={deptChartData}
                    unit="%"
                    maxValue={100}
                    onBarClick={(bar) => {
                      setDeptDrillSelectedDept(bar.id);
                      setDeptDrillMajorFilter('ALL');
                      setDeptDrillCohortFilter('ALL');
                      setDeptDrillClassFilter('ALL');
                    }}
                    emptyMessage="Chưa có dữ liệu điểm danh thực tế theo khoa."
                  />
                </div>
              ) : (
                <div className="bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-xs text-slate-600">
                  {deptStats.length <= 1 || deptChartData.length === 1
                    ? 'Chỉ có 1 khoa có dữ liệu — hiển thị trực tiếp bằng bảng bên dưới.'
                    : 'Chưa có dữ liệu điểm danh thực tế theo khoa — xem chi tiết trong bảng bên dưới.'}
                </div>
              )}

              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                <div className="p-4 border-b border-slate-100 font-bold text-xs text-slate-800">
                  Bảng tổng hợp chuyên cần theo Khoa ({deptStats.length} khoa)
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-center text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-200">
                        <th className="px-4 py-3.5 min-w-[200px] text-center">Khoa đào tạo</th>
                        <th className="px-4 py-3.5 text-center whitespace-nowrap w-28">Số lớp</th>
                        <th className="px-4 py-3.5 text-center whitespace-nowrap w-28">Tổng SV</th>
                        <th className="px-4 py-3.5 text-center whitespace-nowrap w-36">Lượt điểm danh</th>
                        <th className="px-4 py-3.5 text-center whitespace-nowrap w-40">Tỷ lệ chuyên cần</th>
                        <th className="px-4 py-3.5 text-center whitespace-nowrap w-32">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {deptStats.map((d) => (
                        <tr key={d.name} className="hover:bg-slate-50">
                          <td className="px-4 py-3.5 align-middle text-center font-bold text-slate-900">{d.name}</td>
                          <td className="px-4 py-3.5 align-middle text-center font-mono tabular-nums">{d.classCount}</td>
                          <td className="px-4 py-3.5 align-middle text-center font-mono font-bold tabular-nums">
                            {d.totalStudentCount}
                          </td>
                          <td className="px-4 py-3.5 align-middle text-center font-mono tabular-nums">{d.recordCount}</td>
                          <td className="px-4 py-3.5 align-middle text-center font-mono font-bold tabular-nums whitespace-nowrap">
                            {d.recordCount > 0 && d.compliantRate !== null ? (
                              <span className={d.compliantRate >= 80 ? 'text-emerald-700' : 'text-amber-600'}>
                                {d.compliantRate}%
                              </span>
                            ) : (
                              <span className="text-slate-400 font-normal">Chưa có dữ liệu</span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 align-middle text-center whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                setDeptDrillSelectedDept(d.name);
                                setDeptDrillMajorFilter('ALL');
                                setDeptDrillCohortFilter('ALL');
                                setDeptDrillClassFilter('ALL');
                              }}
                              className="px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-600 text-blue-700 hover:text-white text-[11px] font-bold cursor-pointer transition-colors"
                            >
                              Xem lớp
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          ) : (
            /* Khi ấn Xem lớp: Hiện toàn bộ các lớp và khóa trong khoa + bộ lọc Ngành, Khóa & Lớp */
            <div className="space-y-5">
              <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setDeptDrillSelectedDept(null);
                        setDeptDrillMajorFilter('ALL');
                        setDeptDrillCohortFilter('ALL');
                        setDeptDrillClassFilter('ALL');
                      }}
                      className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      Quay lại Khoa
                    </button>
                    <div>
                      <h4 className="text-sm font-extrabold text-slate-900">
                        Khoa {deptDrillSelectedDept}
                      </h4>
                      <p className="text-xs text-slate-500">
                        Hiển thị toàn bộ {deptDrillClassesRaw.length} lớp thuộc {deptDrillCohorts.length} khóa
                        {deptDrillMajors.length > 0 ? ` · ${deptDrillMajors.length} ngành` : ''} trong khoa
                      </p>
                    </div>
                  </div>

                  {(deptDrillMajorFilter !== 'ALL' ||
                    deptDrillCohortFilter !== 'ALL' ||
                    deptDrillClassFilter !== 'ALL') && (
                    <button
                      type="button"
                      onClick={() => {
                        setDeptDrillMajorFilter('ALL');
                        setDeptDrillCohortFilter('ALL');
                        setDeptDrillClassFilter('ALL');
                      }}
                      className="text-xs font-bold text-red-600 hover:underline cursor-pointer self-start sm:self-center"
                    >
                      Xóa lọc Ngành, Khóa &amp; Lớp
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100 text-xs">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-slate-500 block">
                      Lọc theo Ngành
                    </label>
                    <select
                      value={deptDrillMajorFilter}
                      onChange={(e) => {
                        setDeptDrillMajorFilter(e.target.value);
                        setDeptDrillCohortFilter('ALL');
                        setDeptDrillClassFilter('ALL');
                      }}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-medium text-slate-800"
                    >
                      <option value="ALL">Tất cả Ngành ({deptDrillMajors.length})</option>
                      {deptDrillMajors.map((maj) => (
                        <option key={maj} value={maj}>
                          {maj}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-slate-500 block">
                      Lọc theo Khóa
                    </label>
                    <select
                      value={deptDrillCohortFilter}
                      onChange={(e) => {
                        setDeptDrillCohortFilter(e.target.value);
                        setDeptDrillClassFilter('ALL');
                      }}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-medium text-slate-800"
                    >
                      <option value="ALL">Tất cả Khóa ({deptDrillCohorts.length})</option>
                      {deptDrillCohorts.map((coh) => (
                        <option key={coh} value={coh}>
                          Khóa {coh}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-slate-500 block">
                      Lọc theo Lớp
                    </label>
                    <select
                      value={deptDrillClassFilter}
                      onChange={(e) => setDeptDrillClassFilter(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-medium text-slate-800"
                    >
                      <option value="ALL">Tất cả Lớp ({deptDrillClassOptions.length})</option>
                      {deptDrillClassOptions.map((clsId) => (
                        <option key={clsId} value={clsId}>
                          {clsId}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {deptDrillClassStats.length > 1 && top10AdminClassesChartData.length > 1 ? (
                <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                    <div>
                      <h4 className="text-sm font-bold text-slate-900">
                        Biểu đồ tỷ lệ vắng theo Lớp ({deptDrillSelectedDept})
                      </h4>
                      <p className="text-xs text-slate-500">
                        Tỷ lệ vắng không phép trên các buổi đã diễn ra (0% khác Chưa có dữ liệu)
                      </p>
                    </div>
                    {deptDrillClassStats.length > 10 && (
                      <button
                        type="button"
                        onClick={() => setShowAllClassesModal(true)}
                        className="px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer shrink-0"
                      >
                        Xem tất cả ({deptDrillClassStats.length} lớp)
                      </button>
                    )}
                  </div>

                  <VerticalBarChart
                    data={top10AdminClassesChartData}
                    unit="%"
                    maxValue={100}
                    onBarClick={(bar) => setDeptDrillClassFilter(bar.id)}
                    emptyMessage="Chưa có dữ liệu điểm danh theo lớp."
                  />
                </div>
              ) : (
                <div className="bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-xs text-slate-600">
                  {deptDrillClassStats.length <= 1 || top10AdminClassesChartData.length === 1
                    ? 'Chỉ có 1 lớp có dữ liệu trong phạm vi chọn — hiển thị trực tiếp bằng bảng bên dưới.'
                    : 'Chưa có dữ liệu điểm danh thực tế cho các lớp trong phạm vi chọn.'}
                </div>
              )}

              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                <div className="p-4 border-b border-slate-100 flex items-center justify-between">
                  <span className="font-bold text-xs text-slate-800">
                    Toàn bộ lớp hành chính trong khoa {deptDrillSelectedDept} ({deptDrillClassStats.length} lớp)
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-center text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-200">
                        <th className="px-4 py-3.5 w-32 text-center whitespace-nowrap">Mã lớp</th>
                        <th className="px-4 py-3.5 min-w-[170px] text-center">Tên lớp</th>
                        <th className="px-4 py-3.5 min-w-[150px] text-center">Ngành</th>
                        <th className="px-4 py-3.5 w-24 text-center whitespace-nowrap">Khóa</th>
                        <th className="px-4 py-3.5 w-24 text-center whitespace-nowrap">Tổng SV</th>
                        <th className="px-4 py-3.5 w-32 text-center whitespace-nowrap">Lượt điểm danh</th>
                        <th className="px-4 py-3.5 w-36 text-center whitespace-nowrap">Tỷ lệ chuyên cần</th>
                        <th className="px-4 py-3.5 w-28 text-center whitespace-nowrap">Tỷ lệ vắng</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {deptDrillClassStats.map((c) => (
                        <tr key={c.classId} className="hover:bg-slate-50">
                          <td className="px-4 py-3.5 align-middle text-center font-mono font-bold text-slate-900 whitespace-nowrap">{c.classId}</td>
                          <td className="px-4 py-3.5 align-middle text-center font-semibold text-slate-800">{c.className}</td>
                          <td className="px-4 py-3.5 align-middle text-center text-slate-600">{c.displayMajor || '—'}</td>
                          <td className="px-4 py-3.5 align-middle text-center font-mono text-slate-600 whitespace-nowrap">{c.cohort || '—'}</td>
                          <td className="px-4 py-3.5 align-middle text-center font-mono font-bold tabular-nums">
                            {c.totalStudentCount}
                          </td>
                          <td className="px-4 py-3.5 align-middle text-center font-mono tabular-nums">{c.recordCount}</td>
                          <td className="px-4 py-3.5 align-middle text-center font-mono font-bold tabular-nums whitespace-nowrap">
                            {c.recordCount > 0 && c.compliantRate !== null ? (
                              <span className={c.compliantRate >= 80 ? 'text-emerald-700' : 'text-amber-600'}>
                                {c.compliantRate}%
                              </span>
                            ) : (
                              <span className="text-slate-400 font-normal">Chưa có dữ liệu</span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 align-middle text-center font-mono font-bold tabular-nums whitespace-nowrap">
                            {c.recordCount > 0 && c.absentRate !== null ? (
                              <span
                                className={
                                  c.absentRate > ABSENCE_THRESHOLD_PERCENT ? 'text-red-600' : 'text-slate-700'
                                }
                              >
                                {c.absentRate}%
                              </span>
                            ) : (
                              <span className="text-slate-400 font-normal">Chưa có dữ liệu</span>
                            )}
                          </td>
                        </tr>
                      ))}
                      {deptDrillClassStats.length === 0 && (
                        <tr>
                          <td colSpan={8} className="p-8 text-center text-slate-400">
                            Không có lớp nào khớp bộ lọc Ngành / Khóa / Lớp hiện tại.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================= 3. HOẠT ĐỘNG FACE ID (Bảng lọc nằm dưới Tình trạng đăng ký Face ID; không có lọc Học phần/Lớp HP/Học kỳ) ================= */}
      {reportSubTab === 'faceid' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <span className="text-[11px] font-semibold text-slate-500 block">SV đã đăng ký Face ID</span>
              <span className="text-2xl font-extrabold text-emerald-700 tabular-nums mt-1 block">
                {faceRegisteredStudents.length}
              </span>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <span className="text-[11px] font-semibold text-slate-500 block">SV chưa đăng ký Face ID</span>
              <span className="text-2xl font-extrabold text-amber-600 tabular-nums mt-1 block">
                {faceUnregisteredStudents.length}
              </span>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <span className="text-[11px] font-semibold text-slate-500 block">Lượt nhận diện thành công</span>
              <span className="text-2xl font-extrabold text-emerald-700 tabular-nums mt-1 block">
                {faceSuccessCount}
              </span>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <span className="text-[11px] font-semibold text-slate-500 block">Lượt nhận diện thất bại</span>
              <span className="text-2xl font-extrabold text-red-600 tabular-nums mt-1 block">
                {faceFailCount}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
              <div className="border-b border-slate-100 pb-3">
                <h4 className="text-sm font-bold text-slate-900">
                  Biểu đồ tỷ lệ nhận diện Face ID thành công &amp; thất bại
                </h4>
                <p className="text-xs text-slate-500">
                  Thống kê từ các lượt xác thực khuôn mặt thực tế ({faceTotalAttempts} lượt)
                </p>
              </div>
              <PieDonutChart
                slices={[
                  { label: 'Nhận diện thành công', value: faceSuccessCount, color: '#10b981' },
                  { label: 'Nhận diện thất bại', value: faceFailCount, color: '#ef4444' },
                ]}
                centerLabel="Thành công"
                centerValue={
                  faceTotalAttempts > 0
                    ? `${Math.round((faceSuccessCount / faceTotalAttempts) * 100)}%`
                    : '—'
                }
                emptyMessage="Chưa có dữ liệu lượt nhận diện Face ID nào trên hệ thống."
              />
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
              <div className="border-b border-slate-100 pb-3">
                <h4 className="text-sm font-bold text-slate-900">
                  Tình trạng đăng ký Face ID của sinh viên
                </h4>
                <p className="text-xs text-slate-500">
                  Tổng hợp trên {faceFilteredStudents.length} sinh viên trong phạm vi lọc
                </p>
              </div>
              <PieDonutChart
                slices={[
                  { label: 'Đã đăng ký Face ID', value: faceRegisteredStudents.length, color: '#10b981' },
                  { label: 'Chưa đăng ký Face ID', value: faceUnregisteredStudents.length, color: '#f59e0b' },
                ]}
                centerLabel="Đã đăng ký"
                centerValue={
                  faceFilteredStudents.length > 0
                    ? `${Math.round((faceRegisteredStudents.length / faceFilteredStudents.length) * 100)}%`
                    : '—'
                }
                emptyMessage="Không có sinh viên nào trong phạm vi lọc."
              />
            </div>
          </div>

          {/* Bảng lọc đặt dưới Tình trạng đăng ký Face ID của Sinh viên (chỉ lọc Khoa/Chuyên ngành, Khóa, Lớp HC) */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
              <span className="text-xs font-bold text-slate-800">
                Bộ lọc sinh viên &amp; nhật ký Face ID
              </span>
              {(faceDeptFilter !== 'ALL' ||
                faceMajorFilter !== 'ALL' ||
                faceCohortFilter !== 'ALL' ||
                faceAdminClassFilter !== 'ALL') && (
                <button
                  type="button"
                  onClick={() => {
                    setFaceDeptFilter('ALL');
                    setFaceMajorFilter('ALL');
                    setFaceCohortFilter('ALL');
                    setFaceAdminClassFilter('ALL');
                  }}
                  className="text-xs font-bold text-red-600 hover:underline cursor-pointer"
                >
                  Đặt lại bộ lọc
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-500 block">
                  Khoa &amp; Chuyên ngành
                </label>
                <DepartmentMajorMegaMenu
                  departments={departments}
                  extraDeptNames={availableDepts}
                  extraMajorsByDept={studentMajorsByDept}
                  selectedDept={faceDeptFilter}
                  selectedMajor={faceMajorFilter}
                  allValue="ALL"
                  onChange={(nextDept, nextMajor) => {
                    setFaceDeptFilter(nextDept);
                    setFaceMajorFilter(nextMajor);
                    setFaceCohortFilter('ALL');
                    setFaceAdminClassFilter('ALL');
                  }}
                  placeholder="-- Tất cả Khoa & Chuyên ngành --"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-500 block">Khóa đào tạo</label>
                <select
                  value={faceCohortFilter}
                  onChange={(e) => {
                    setFaceCohortFilter(e.target.value);
                    setFaceAdminClassFilter('ALL');
                  }}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-medium text-slate-800"
                >
                  <option value="ALL">Tất cả Khóa</option>
                  {faceAvailableCohorts.map((coh) => (
                    <option key={coh} value={coh}>
                      Khóa {coh}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-500 block">Lớp hành chính</label>
                <select
                  value={faceAdminClassFilter}
                  onChange={(e) => setFaceAdminClassFilter(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-medium text-slate-800"
                >
                  <option value="ALL">Tất cả Lớp hành chính</option>
                  {faceAvailableAdminClasses.map((ac) => (
                    <option key={ac} value={ac}>
                      {ac}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Nhật ký nhận diện Face ID thất bại gần đây */}
          {faceFailLogs.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="p-4 border-b border-slate-100 font-bold text-xs text-red-700 flex items-center gap-2">
                <AlertTriangle className="h-4 w-4" />
                Nhật ký nhận diện Face ID thất bại gần đây ({faceFailLogs.length} lượt)
              </div>
              <div className="overflow-x-auto max-h-72">
                <table className="w-full text-center text-xs border-collapse">
                  <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                    <tr>
                      <th className="px-4 py-3.5 w-44 text-center whitespace-nowrap">Thời gian</th>
                      <th className="px-4 py-3.5 w-32 text-center whitespace-nowrap">MSV</th>
                      <th className="px-4 py-3.5 w-36 text-center whitespace-nowrap">Độ tương đồng</th>
                      <th className="px-4 py-3.5 min-w-[220px] text-center">Lý do thất bại</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {faceFailLogs.slice(0, 30).map((log, i) => (
                      <tr key={`${log.studentId}-${log.timestamp}-${i}`} className="hover:bg-slate-50">
                        <td className="px-4 py-3.5 align-middle text-center font-mono text-slate-500 whitespace-nowrap">
                          {new Date(log.timestamp).toLocaleString('vi-VN')}
                        </td>
                        <td className="px-4 py-3.5 align-middle text-center font-mono font-bold text-slate-900 whitespace-nowrap">{log.studentId}</td>
                        <td className="px-4 py-3.5 align-middle text-center font-mono text-red-600 font-bold tabular-nums whitespace-nowrap">
                          {Math.round((log.similarityPercent ?? 0) * 10) / 10}%
                        </td>
                        <td className="px-4 py-3.5 align-middle text-center text-slate-700">
                          {log.reason || 'Không đạt ngưỡng nhận diện khuôn mặt'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Danh sách Sinh viên chưa đăng ký Face ID */}
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                <ScanFace className="h-4 w-4 text-amber-600" />
                Sinh viên chưa đăng ký Face ID ({faceUnregisteredStudents.length} sinh viên)
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-center text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-200">
                    <th className="px-4 py-3.5 w-32 text-center whitespace-nowrap">Mã SV</th>
                    <th className="px-4 py-3.5 min-w-[170px] text-center">Họ và Tên</th>
                    <th className="px-4 py-3.5 w-24 text-center whitespace-nowrap">Khóa</th>
                    <th className="px-4 py-3.5 w-36 text-center whitespace-nowrap">Lớp hành chính</th>
                    <th className="px-4 py-3.5 min-w-[160px] text-center">Khoa đào tạo</th>
                    <th className="px-4 py-3.5 w-40 text-center whitespace-nowrap">Trạng thái học tập</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedUnregStudents.map((st) => (
                    <tr key={st.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3.5 align-middle text-center font-mono font-bold text-slate-900 whitespace-nowrap">{st.id}</td>
                      <td className="px-4 py-3.5 align-middle text-center font-bold text-slate-900">{st.name}</td>
                      <td className="px-4 py-3.5 align-middle text-center font-mono text-slate-600 whitespace-nowrap">
                        {extractCohort(st.classId, st.cohort) || '—'}
                      </td>
                      <td className="px-4 py-3.5 align-middle text-center font-medium text-slate-700 whitespace-nowrap">{st.classId || '—'}</td>
                      <td className="px-4 py-3.5 align-middle text-center text-slate-600">{st.department || '—'}</td>
                      <td className="px-4 py-3.5 align-middle text-center text-slate-700 whitespace-nowrap">{st.academicStatus || 'Đang học'}</td>
                    </tr>
                  ))}
                  {paginatedUnregStudents.length === 0 && (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-slate-400">
                        Tất cả sinh viên trong phạm vi lọc đã đăng ký Face ID.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {faceUnregisteredStudents.length > modalPageSize && (
              <div className="p-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs">
                <span className="text-slate-600 tabular-nums">
                  Trang {safeUnregFacePage}/{totalUnregFacePages} · {faceUnregisteredStudents.length} sinh viên
                </span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={safeUnregFacePage <= 1}
                    onClick={() => setUnregFacePage((p) => Math.max(1, p - 1))}
                    className="px-3 py-1 rounded-lg border border-slate-200 bg-white font-bold text-slate-700 cursor-pointer disabled:opacity-40"
                  >
                    Trước
                  </button>
                  <button
                    type="button"
                    disabled={safeUnregFacePage >= totalUnregFacePages}
                    onClick={() => setUnregFacePage((p) => Math.min(totalUnregFacePages, p + 1))}
                    className="px-3 py-1 rounded-lg border border-slate-200 bg-white font-bold text-slate-700 cursor-pointer disabled:opacity-40"
                  >
                    Sau
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= MODAL: XEM TẤT CẢ LỚP HÀNH CHÍNH ================= */}
      {showAllClassesModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowAllClassesModal(false)}
        >
          <div
            className="bg-white border border-slate-200 rounded-2xl max-w-4xl w-full max-h-[85vh] flex flex-col overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 border-b border-slate-200 flex items-center justify-between">
              <h4 className="text-sm font-extrabold text-slate-900">
                Tất cả lớp hành chính ({deptDrillClassStats.length} lớp)
              </h4>
              <button
                type="button"
                onClick={() => setShowAllClassesModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="overflow-auto flex-1">
              <table className="w-full text-center text-xs border-collapse">
                <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                  <tr>
                    <th className="px-3.5 py-3 w-36 text-center whitespace-nowrap">Lớp hành chính</th>
                    <th className="px-3.5 py-3 min-w-[140px] text-center">Ngành</th>
                    <th className="px-3.5 py-3 w-24 text-center whitespace-nowrap">Khóa</th>
                    <th className="px-3.5 py-3 min-w-[160px] text-center">Khoa</th>
                    <th className="px-3.5 py-3 w-28 text-center whitespace-nowrap">Tổng SV</th>
                    <th className="px-3.5 py-3 w-36 text-center whitespace-nowrap">Tỷ lệ chuyên cần</th>
                    <th className="px-3.5 py-3 w-32 text-center whitespace-nowrap">Tỷ lệ vắng</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedClassesModal.map((c) => (
                    <tr key={c.classId} className="hover:bg-slate-50">
                      <td className="px-3.5 py-3 align-middle text-center font-mono font-bold text-slate-900 whitespace-nowrap">{c.classId}</td>
                      <td className="px-3.5 py-3 align-middle text-center text-slate-600">{c.displayMajor || '—'}</td>
                      <td className="px-3.5 py-3 align-middle text-center font-mono text-slate-600 whitespace-nowrap">{c.cohort || '—'}</td>
                      <td className="px-3.5 py-3 align-middle text-center text-slate-600">{c.department}</td>
                      <td className="px-3.5 py-3 align-middle text-center font-mono font-bold tabular-nums">
                        {c.totalStudentCount}
                      </td>
                      <td className="px-3.5 py-3 align-middle text-center font-mono font-bold tabular-nums whitespace-nowrap">
                        {c.recordCount > 0 && c.compliantRate !== null ? (
                          <span className={c.compliantRate >= 80 ? 'text-emerald-700' : 'text-amber-600'}>
                            {c.compliantRate}%
                          </span>
                        ) : (
                          <span className="text-slate-400 font-normal">Chưa có dữ liệu</span>
                        )}
                      </td>
                      <td className="px-3.5 py-3 align-middle text-center font-mono font-bold tabular-nums whitespace-nowrap">
                        {c.recordCount > 0 && c.absentRate !== null ? (
                          <span
                            className={
                              c.absentRate > ABSENCE_THRESHOLD_PERCENT ? 'text-red-600' : 'text-slate-700'
                            }
                          >
                            {c.absentRate}%
                          </span>
                        ) : (
                          <span className="text-slate-400 font-normal">Chưa có dữ liệu</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="p-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs">
              <span className="text-slate-600 tabular-nums">
                Trang {safeClassModalPage}/{totalClassModalPages} · {deptDrillClassStats.length} lớp
              </span>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  disabled={safeClassModalPage <= 1}
                  onClick={() => setAllClassesPage((p) => Math.max(1, p - 1))}
                  className="px-3 py-1 rounded-lg border border-slate-200 bg-white font-bold text-slate-700 cursor-pointer disabled:opacity-40"
                >
                  Trước
                </button>
                <button
                  type="button"
                  disabled={safeClassModalPage >= totalClassModalPages}
                  onClick={() => setAllClassesPage((p) => Math.min(totalClassModalPages, p + 1))}
                  className="px-3 py-1 rounded-lg border border-slate-200 bg-white font-bold text-slate-700 cursor-pointer disabled:opacity-40"
                >
                  Sau
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
