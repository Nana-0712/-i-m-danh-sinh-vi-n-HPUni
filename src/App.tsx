/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { AlertTriangle } from 'lucide-react';
import { onAuthStateChanged, signInWithPopup, signOut, type User as FirebaseUser } from 'firebase/auth';
import {
  Student,
  Teacher,
  ClassSection,
  AttendanceRecord,
  AcademicResult,
  UserRole,
  PlayRoom,
  Course,
  Department,
  FaceRecognitionLog,
  AdminClass,
  SubAdminAccount,
} from './types.ts';
import {
  INITIAL_STUDENTS,
  INITIAL_TEACHERS,
  INITIAL_CLASSES,
  INITIAL_ATTENDANCE_RECORDS,
  INITIAL_ACADEMIC_RESULTS,
  INITIAL_ROOMS,
  INITIAL_COURSES,
  INITIAL_DEPARTMENTS,
  INITIAL_ADMIN_CLASSES,
  INITIAL_SUB_ADMINS,
  SAMPLE_RECORD_IDS,
  fillLessonSessions,
} from './data.ts';
import { normalizeStudentLock, normalizeTeacherLock } from './lib/accountLock.ts';
import {
  generateTeacherUsername,
  generateUniqueTeacherUsername,
  normalizeStudentProfile,
  normalizeTeacherProfile,
} from './lib/emailUtils.ts';
import { auth, AUTHORIZED_FIREBASE_OWNER_EMAIL, googleProvider } from './firebase.ts';
import {
  checkBootstrapExists,
  deleteEntityFromFirestore,
  isAuthorizedAdminFirebaseEmail,
  purgeSampleRecordsFromFirestore,
  saveEntityToFirestore,
  subscribeToAllCollections,
  syncSnapshotToFirestore,
} from './lib/firebaseSync.ts';

import StudentPortal from './components/StudentPortal.tsx';
import LecturerPortal from './components/LecturerPortal.tsx';
import OfficerPortal from './components/OfficerPortal.tsx';
import LoginScreen from './components/LoginScreen.tsx';

const SAMPLE_PURGED_STORAGE_KEY = 'ehpuni_sample_purged_v1';
const FIRESTORE_SAMPLE_PURGED_STORAGE_KEY = 'ehpuni_firestore_sample_purged_v1';

function purgeSampleRecordsFromLocalStorageOnce() {
  try {
    if (localStorage.getItem(SAMPLE_PURGED_STORAGE_KEY) === 'true') return;

    const stripIds = (key: string, ids: readonly string[]) => {
      const raw = localStorage.getItem(key);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const idSet = new Set(ids);
        const filtered = parsed.filter((item: any) => !item || !idSet.has(String(item.id || '')));
        localStorage.setItem(key, JSON.stringify(filtered));
      }
    };

    stripIds('ehpuni_departments', SAMPLE_RECORD_IDS.departments);
    stripIds('ehpuni_admin_classes', SAMPLE_RECORD_IDS.adminClasses);
    stripIds('ehpuni_courses', SAMPLE_RECORD_IDS.courses);
    stripIds('ehpuni_teachers', SAMPLE_RECORD_IDS.teachers);
    stripIds('ehpuni_students', SAMPLE_RECORD_IDS.students);
    stripIds('ehpuni_rooms', SAMPLE_RECORD_IDS.rooms);
    stripIds('ehpuni_classes', SAMPLE_RECORD_IDS.classes);
    stripIds('ehpuni_academic_results', SAMPLE_RECORD_IDS.academicResults);

    const savedStudentId = localStorage.getItem('ehpuni_selected_student_id');
    if (savedStudentId && (SAMPLE_RECORD_IDS.students as readonly string[]).includes(savedStudentId)) {
      localStorage.removeItem('ehpuni_selected_student_id');
    }

    const savedTeacherId = localStorage.getItem('ehpuni_selected_teacher_id');
    if (savedTeacherId && (SAMPLE_RECORD_IDS.teachers as readonly string[]).includes(savedTeacherId)) {
      localStorage.removeItem('ehpuni_selected_teacher_id');
    }

    localStorage.setItem(SAMPLE_PURGED_STORAGE_KEY, 'true');
  } catch {
    // Ignore storage errors or invalid JSON
  }
}

purgeSampleRecordsFromLocalStorageOnce();

export default function App() {
  // --- Persistent Database State (localStorage + Cloud Firestore Sync) ---
  const [departments, setDepartments] = useState<Department[]>(() => {
    const saved = localStorage.getItem('ehpuni_departments');
    return saved ? JSON.parse(saved) : INITIAL_DEPARTMENTS;
  });
  const departmentsRef = useRef<Department[]>(departments);
  departmentsRef.current = departments;

  const [students, setStudents] = useState<Student[]>(() => {
    const saved = localStorage.getItem('ehpuni_students');
    const raw: Student[] = saved ? JSON.parse(saved) : INITIAL_STUDENTS;
    return raw.map((s) => normalizeStudentLock(normalizeStudentProfile(s)));
  });

  const [teachers, setTeachers] = useState<Teacher[]>(() => {
    const saved = localStorage.getItem('ehpuni_teachers');
    const raw: Teacher[] = saved ? JSON.parse(saved) : INITIAL_TEACHERS;
    return raw.map((t) => normalizeTeacherLock(normalizeTeacherProfile(t, departments)));
  });

  const [classes, setClasses] = useState<ClassSection[]>(() => {
    const saved = localStorage.getItem('ehpuni_classes');
    const rawClasses = saved ? JSON.parse(saved) : INITIAL_CLASSES;
    return rawClasses.map((c: any) => ({
      ...c,
      lessonSessions: fillLessonSessions(c),
    }));
  });

  const [courses, setCourses] = useState<Course[]>(() => {
    const saved = localStorage.getItem('ehpuni_courses');
    return saved ? JSON.parse(saved) : INITIAL_COURSES;
  });

  const [attendanceRecords, setAttendanceRecords] = useState<AttendanceRecord[]>(() => {
    const saved = localStorage.getItem('ehpuni_attendance_recs');
    return saved ? JSON.parse(saved) : INITIAL_ATTENDANCE_RECORDS;
  });

  const [academicResults, setAcademicResults] = useState<AcademicResult[]>(() => {
    const saved = localStorage.getItem('ehpuni_academic_results');
    return saved ? JSON.parse(saved) : INITIAL_ACADEMIC_RESULTS;
  });

  const [rooms, setRooms] = useState<PlayRoom[]>(() => {
    const saved = localStorage.getItem('ehpuni_rooms');
    return saved ? JSON.parse(saved) : INITIAL_ROOMS;
  });

  const [adminClasses, setAdminClasses] = useState<AdminClass[]>(() => {
    const saved = localStorage.getItem('ehpuni_admin_classes');
    return saved ? JSON.parse(saved) : INITIAL_ADMIN_CLASSES;
  });

  const [subAdmins, setSubAdmins] = useState<SubAdminAccount[]>(() => {
    const saved = localStorage.getItem('ehpuni_sub_admins');
    return saved ? JSON.parse(saved) : INITIAL_SUB_ADMINS;
  });

  const [faceRecognitionLogs, setFaceRecognitionLogs] = useState<FaceRecognitionLog[]>(() => {
    const saved = localStorage.getItem('ehpuni_face_logs');
    return saved ? JSON.parse(saved) : [];
  });

  // --- Firebase Auth & Firestore Synchronization State (silent background sync) ---
  const [firebaseAuthReady, setFirebaseAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [firebaseBootstrapDone, setFirebaseBootstrapDone] = useState(false);
  const autoSyncAttemptedRef = useRef(false);

  const isAuthorizedFirebaseSession = Boolean(
    firebaseUser && isAuthorizedAdminFirebaseEmail(firebaseUser.email, firebaseUser.emailVerified)
  );

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setFirebaseAuthReady(true);

      if (!user) {
        setFirebaseBootstrapDone(false);
        return;
      }

      if (!isAuthorizedAdminFirebaseEmail(user.email, user.emailVerified)) {
        setFirebaseBootstrapDone(false);
        return;
      }

      try {
        if (localStorage.getItem(FIRESTORE_SAMPLE_PURGED_STORAGE_KEY) !== 'true') {
          await purgeSampleRecordsFromFirestore(SAMPLE_RECORD_IDS);
          localStorage.setItem(FIRESTORE_SAMPLE_PURGED_STORAGE_KEY, 'true');
        }
        const bootstrapped = await checkBootstrapExists();
        if (!bootstrapped && !autoSyncAttemptedRef.current) {
          autoSyncAttemptedRef.current = true;
          await syncSnapshotToFirestore({
            departments,
            adminClasses,
            courses,
            classes,
            rooms,
            students,
            teachers,
            subAdmins,
            attendanceRecords,
            academicResults,
            faceRecognitionLogs,
          });
          setFirebaseBootstrapDone(true);
        } else {
          setFirebaseBootstrapDone(bootstrapped);
        }
      } catch {
        // Silent fallback to local state when offline or unauthorized
      }
    });

    return unsubscribe;
  }, []);

  // Subscribe to real-time Firestore collections strictly when auth is ready & verified owner is signed in
  useEffect(() => {
    if (!firebaseAuthReady || !firebaseUser || !isAuthorizedFirebaseSession || !firebaseBootstrapDone) {
      return;
    }

    const unsubscribe = subscribeToAllCollections({
      onDepartments: (items) => {
        departmentsRef.current = items;
        setDepartments(items);
        setTeachers((prev) =>
          prev.map((t) => (t.username ? t : normalizeTeacherLock(normalizeTeacherProfile(t, items))))
        );
      },
      onAdminClasses: (items) => setAdminClasses(items),
      onCourses: (items) => setCourses(items),
      onClasses: (items) => {
        setClasses(items.map((c) => ({ ...c, lessonSessions: fillLessonSessions(c) })));
      },
      onRooms: (items) => setRooms(items),
      onStudents: (items) =>
        setStudents(items.map((s) => normalizeStudentLock(normalizeStudentProfile(s)))),
      onTeachers: (items) =>
        setTeachers(
          items.map((t) => normalizeTeacherLock(normalizeTeacherProfile(t, departmentsRef.current)))
        ),
      onSubAdmins: (items) => setSubAdmins(items),
      onAttendanceRecords: (items) => setAttendanceRecords(items),
      onAcademicResults: (items) => setAcademicResults(items),
      onFaceRecognitionLogs: (items) => setFaceRecognitionLogs(items),
      onSyncError: () => {
        // Keep silent in UI; local state remains active
      },
    });

    return unsubscribe;
  }, [firebaseAuthReady, firebaseUser?.uid, isAuthorizedFirebaseSession, firebaseBootstrapDone]);

  const handleSilentConnectFirebase = async () => {
    if (auth.currentUser) {
      if (!isAuthorizedAdminFirebaseEmail(auth.currentUser.email, auth.currentUser.emailVerified)) {
        await signOut(auth).catch(() => {});
      }
      return;
    }
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      if (!isAuthorizedAdminFirebaseEmail(cred.user.email, cred.user.emailVerified)) {
        await signOut(auth);
        return;
      }
      if (localStorage.getItem(FIRESTORE_SAMPLE_PURGED_STORAGE_KEY) !== 'true') {
        await purgeSampleRecordsFromFirestore(SAMPLE_RECORD_IDS);
        localStorage.setItem(FIRESTORE_SAMPLE_PURGED_STORAGE_KEY, 'true');
      }
      const bootstrapped = await checkBootstrapExists();
      if (!bootstrapped) {
        await syncSnapshotToFirestore({
          departments,
          adminClasses,
          courses,
          classes,
          rooms,
          students,
          teachers,
          subAdmins,
          attendanceRecords,
          academicResults,
          faceRecognitionLogs,
        });
      }
      setFirebaseBootstrapDone(true);
    } catch {
      // Silent background auth attempt
    }
  };

  // Save changes to localStorage for local cache
  useEffect(() => {
    localStorage.setItem('ehpuni_students', JSON.stringify(students));
  }, [students]);

  useEffect(() => {
    localStorage.setItem('ehpuni_teachers', JSON.stringify(teachers));
  }, [teachers]);

  useEffect(() => {
    localStorage.setItem('ehpuni_classes', JSON.stringify(classes));
  }, [classes]);

  useEffect(() => {
    localStorage.setItem('ehpuni_courses', JSON.stringify(courses));
  }, [courses]);

  useEffect(() => {
    localStorage.setItem('ehpuni_attendance_recs', JSON.stringify(attendanceRecords));
  }, [attendanceRecords]);

  useEffect(() => {
    localStorage.setItem('ehpuni_academic_results', JSON.stringify(academicResults));
  }, [academicResults]);

  useEffect(() => {
    localStorage.setItem('ehpuni_rooms', JSON.stringify(rooms));
  }, [rooms]);

  useEffect(() => {
    localStorage.setItem('ehpuni_departments', JSON.stringify(departments));
  }, [departments]);

  useEffect(() => {
    localStorage.setItem('ehpuni_admin_classes', JSON.stringify(adminClasses));
  }, [adminClasses]);

  useEffect(() => {
    localStorage.setItem('ehpuni_sub_admins', JSON.stringify(subAdmins));
  }, [subAdmins]);

  useEffect(() => {
    localStorage.setItem('ehpuni_face_logs', JSON.stringify(faceRecognitionLogs));
  }, [faceRecognitionLogs]);

  // --- Administrative Handlers (State + Firestore Cloud Persistence) ---
  const handleAddDepartment = (newDept: Department) => {
    setDepartments((prev) => [...prev, newDept]);
    if (isAuthorizedFirebaseSession) {
      void saveEntityToFirestore('departments', newDept);
    }
  };

  const handleUpdateDepartment = (updatedDept: Department, previousName?: string) => {
    const existingDept = departments.find((d) => d.id === updatedDept.id);
    const oldDeptName = previousName || existingDept?.name || updatedDept.name;
    const isNameChanged = Boolean(previousName && previousName !== updatedDept.name);
    const isCodeChanged = Boolean(
      existingDept && existingDept.code.trim().toUpperCase() !== updatedDept.code.trim().toUpperCase()
    );
    const nextDepartments = departments.map((d) => (d.id === updatedDept.id ? updatedDept : d));

    setDepartments(nextDepartments);
    if (isAuthorizedFirebaseSession) {
      void saveEntityToFirestore('departments', updatedDept);
    }

    if (isNameChanged || isCodeChanged) {
      const updatedTeachersList: Teacher[] = [];
      const nextTeachers = teachers.map((t) => {
        if (t.department !== oldDeptName && t.department !== updatedDept.name) return t;
        const oldAutoBase = generateTeacherUsername(t.name, oldDeptName, departments);
        const currentUsername = (t.username || '').trim().toLowerCase();
        const shouldAutoRefreshUsername =
          !currentUsername ||
          (oldAutoBase &&
            (currentUsername === oldAutoBase ||
              new RegExp(`^${oldAutoBase.split('_')[0]}\\d*_${oldAutoBase.split('_')[1] || ''}$`).test(
                currentUsername
              )));
        const nextUsername = shouldAutoRefreshUsername
          ? generateUniqueTeacherUsername(
              t.name,
              updatedDept.name,
              nextDepartments,
              teachers.filter((other) => other.id !== t.id).map((other) => other.username),
              t.username
            )
          : t.username;
        const nextT: Teacher = {
          ...t,
          department: updatedDept.name,
          username: nextUsername,
        };
        updatedTeachersList.push(nextT);
        return nextT;
      });

      if (updatedTeachersList.length > 0) {
        setTeachers(nextTeachers);
        if (isAuthorizedFirebaseSession) {
          updatedTeachersList.forEach((t) => void saveEntityToFirestore('teachers', t));
        }
      }
    }

    if (isNameChanged && previousName) {
      const updatedStudents = students
        .filter((s) => s.department === previousName)
        .map((s) => ({ ...s, department: updatedDept.name }));
      const updatedCourses = courses
        .filter((c) => c.department === previousName)
        .map((c) => ({ ...c, department: updatedDept.name }));
      const updatedClasses = classes
        .filter((c) => c.department === previousName)
        .map((c) => ({ ...c, department: updatedDept.name }));
      const updatedAdminClasses = adminClasses
        .filter((ac) => ac.department === previousName)
        .map((ac) => ({ ...ac, department: updatedDept.name }));

      setStudents((prev) =>
        prev.map((s) => (s.department === previousName ? { ...s, department: updatedDept.name } : s))
      );
      setCourses((prev) =>
        prev.map((c) => (c.department === previousName ? { ...c, department: updatedDept.name } : c))
      );
      setClasses((prev) =>
        prev.map((c) => (c.department === previousName ? { ...c, department: updatedDept.name } : c))
      );
      setAdminClasses((prev) =>
        prev.map((ac) => (ac.department === previousName ? { ...ac, department: updatedDept.name } : ac))
      );

      if (isAuthorizedFirebaseSession) {
        updatedStudents.forEach((s) => void saveEntityToFirestore('students', s));
        updatedCourses.forEach((c) => void saveEntityToFirestore('courses', c));
        updatedClasses.forEach((c) => void saveEntityToFirestore('classes', c));
        updatedAdminClasses.forEach((ac) => void saveEntityToFirestore('adminClasses', ac));
      }
    }
  };

  const handleDeleteDepartment = (deptId: string) => {
    setDepartments((prev) => prev.filter((d) => d.id !== deptId));
    if (isAuthorizedFirebaseSession) {
      void deleteEntityFromFirestore('departments', deptId);
    }
  };

  const handleAddAdminClass = (newCls: AdminClass) => {
    setAdminClasses((prev) => [...prev, newCls]);
    if (isAuthorizedFirebaseSession) {
      void saveEntityToFirestore('adminClasses', newCls);
    }
  };

  const handleUpdateAdminClass = (updatedCls: AdminClass, previousId?: string) => {
    const targetOldId = previousId || updatedCls.id;
    setAdminClasses((prev) => prev.map((c) => (c.id === targetOldId ? updatedCls : c)));
    if (isAuthorizedFirebaseSession) {
      if (previousId && previousId !== updatedCls.id) {
        void deleteEntityFromFirestore('adminClasses', previousId);
      }
      void saveEntityToFirestore('adminClasses', updatedCls);
    }
    if (previousId) {
      const affectedStudents = students
        .filter((s) => s.classId === targetOldId)
        .map((s) => ({
          ...s,
          classId: updatedCls.id,
          cohort: updatedCls.cohort || s.cohort,
          department: updatedCls.department || s.department,
          major: updatedCls.major !== undefined ? updatedCls.major : s.major,
        }));
      setStudents((prev) =>
        prev.map((s) =>
          s.classId === targetOldId
            ? {
                ...s,
                classId: updatedCls.id,
                cohort: updatedCls.cohort || s.cohort,
                department: updatedCls.department || s.department,
                major: updatedCls.major !== undefined ? updatedCls.major : s.major,
              }
            : s
        )
      );
      if (isAuthorizedFirebaseSession) {
        affectedStudents.forEach((s) => void saveEntityToFirestore('students', s));
      }
    }
  };

  const handleDeleteAdminClass = (classId: string) => {
    const affectedStudents = students.filter((s) => s.classId === classId).map((s) => ({ ...s, classId: '' }));
    setAdminClasses((prev) => prev.filter((c) => c.id !== classId));
    setStudents((prev) => prev.map((s) => (s.classId === classId ? { ...s, classId: '' } : s)));
    if (isAuthorizedFirebaseSession) {
      void deleteEntityFromFirestore('adminClasses', classId);
      affectedStudents.forEach((s) => void saveEntityToFirestore('students', s));
    }
  };

  const handleAddSubAdmin = (account: SubAdminAccount) => {
    setSubAdmins((prev) => [...prev, account]);
    if (isAuthorizedFirebaseSession) {
      void saveEntityToFirestore('subAdmins', account);
    }
  };

  const handleUpdateSubAdmin = (updated: SubAdminAccount) => {
    setSubAdmins((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
    if (isAuthorizedFirebaseSession) {
      void saveEntityToFirestore('subAdmins', updated);
    }
  };

  const handleDeleteSubAdmin = (id: string) => {
    setSubAdmins((prev) => prev.filter((a) => a.id !== id));
    if (isAuthorizedFirebaseSession) {
      void deleteEntityFromFirestore('subAdmins', id);
    }
  };

  const handleLogFaceRecognition = (log: FaceRecognitionLog) => {
    setFaceRecognitionLogs((prev) => [log, ...prev]);
    if (isAuthorizedFirebaseSession) {
      void saveEntityToFirestore('faceRecognitionLogs', log);
    }
  };

  const handleAddRoom = (newR: PlayRoom) => {
    setRooms((prev) => [...prev, newR]);
    if (isAuthorizedFirebaseSession) {
      void saveEntityToFirestore('rooms', newR);
    }
  };

  const handleUpdateRoom = (updatedR: PlayRoom) => {
    setRooms((prev) => prev.map((r) => (r.id === updatedR.id ? updatedR : r)));
    if (isAuthorizedFirebaseSession) {
      void saveEntityToFirestore('rooms', updatedR);
    }
  };

  const handleDeleteRoom = (roomId: string) => {
    setRooms((prev) => prev.filter((r) => r.id !== roomId));
    if (isAuthorizedFirebaseSession) {
      void deleteEntityFromFirestore('rooms', roomId);
    }
  };

  const handleAddStudent = (newS: Student) => {
    const normalized = normalizeStudentLock(
      normalizeStudentProfile({
        ...newS,
        password: newS.password || 'password',
        enrolledClassIds: newS.enrolledClassIds || [],
      })
    );
    setStudents((prev) => [...prev, normalized]);
    if (isAuthorizedFirebaseSession) {
      void saveEntityToFirestore('students', normalized);
    }
  };

  const handleDeleteStudent = (studentId: string) => {
    setStudents((prev) => prev.filter((s) => s.id !== studentId));
    if (isAuthorizedFirebaseSession) {
      void deleteEntityFromFirestore('students', studentId);
    }
  };

  const handleAddTeacher = (newT: Teacher) => {
    const normalized = normalizeTeacherLock(
      normalizeTeacherProfile({ ...newT, password: newT.password || 'password' }, departments)
    );
    setTeachers((prev) => [...prev, normalized]);
    if (isAuthorizedFirebaseSession) {
      void saveEntityToFirestore('teachers', normalized);
    }
  };

  const handleEditTeacher = (updatedT: Teacher, previousId?: string) => {
    const normalized = normalizeTeacherLock(normalizeTeacherProfile(updatedT, departments));
    const targetOldId = previousId || normalized.id;
    const isIdChanged = Boolean(previousId && previousId !== normalized.id);

    setTeachers((prev) => prev.map((t) => (t.id === targetOldId ? normalized : t)));

    if (isIdChanged && previousId) {
      if (selectedTeacherId === previousId) {
        setSelectedTeacherId(normalized.id);
      }
      const affectedClasses = classes
        .filter(
          (c) =>
            c.teacherId === previousId ||
            (c.teacherIds || []).includes(previousId) ||
            (c.lessonSessions || []).some((s) => s.teacherId === previousId)
        )
        .map((c) => ({
          ...c,
          teacherId: c.teacherId === previousId ? normalized.id : c.teacherId,
          teacherIds: c.teacherIds?.map((id) => (id === previousId ? normalized.id : id)),
          lessonSessions: c.lessonSessions?.map((s) =>
            s.teacherId === previousId ? { ...s, teacherId: normalized.id } : s
          ),
        }));
      const affectedAdminClasses = adminClasses
        .filter((ac) => ac.advisorTeacherId === previousId)
        .map((ac) => ({ ...ac, advisorTeacherId: normalized.id }));

      if (affectedClasses.length > 0) {
        setClasses((prev) =>
          prev.map((c) =>
            c.teacherId === previousId ||
            (c.teacherIds || []).includes(previousId) ||
            (c.lessonSessions || []).some((s) => s.teacherId === previousId)
              ? {
                  ...c,
                  teacherId: c.teacherId === previousId ? normalized.id : c.teacherId,
                  teacherIds: c.teacherIds?.map((id) => (id === previousId ? normalized.id : id)),
                  lessonSessions: c.lessonSessions?.map((s) =>
                    s.teacherId === previousId ? { ...s, teacherId: normalized.id } : s
                  ),
                }
              : c
          )
        );
      }
      if (affectedAdminClasses.length > 0) {
        setAdminClasses((prev) =>
          prev.map((ac) =>
            ac.advisorTeacherId === previousId ? { ...ac, advisorTeacherId: normalized.id } : ac
          )
        );
      }

      if (isAuthorizedFirebaseSession) {
        void deleteEntityFromFirestore('teachers', previousId);
        void saveEntityToFirestore('teachers', normalized);
        affectedClasses.forEach((c) => void saveEntityToFirestore('classes', c));
        affectedAdminClasses.forEach((ac) => void saveEntityToFirestore('adminClasses', ac));
      }
      return;
    }

    if (isAuthorizedFirebaseSession) {
      void saveEntityToFirestore('teachers', normalized);
    }
  };

  const handleDeleteTeacher = (teacherId: string) => {
    setTeachers((prev) => prev.filter((t) => t.id !== teacherId));
    if (isAuthorizedFirebaseSession) {
      void deleteEntityFromFirestore('teachers', teacherId);
    }
  };

  const handleAddCourse = (newCourse: Course) => {
    const created: Course = { ...newCourse, isLocked: false };
    setCourses((prev) => [...prev, created]);
    if (isAuthorizedFirebaseSession) {
      void saveEntityToFirestore('courses', created);
    }
  };

  const handleUpdateCourse = (updatedCourse: Course, previousId?: string) => {
    const targetOldId = previousId || updatedCourse.id;
    const isIdChanged = Boolean(previousId && previousId !== updatedCourse.id);

    setCourses((prev) => prev.map((c) => (c.id === targetOldId ? updatedCourse : c)));

    if (isIdChanged && previousId) {
      const affectedClasses = classes
        .filter((c) => c.courseId === previousId)
        .map((c) => ({ ...c, courseId: updatedCourse.id }));
      if (affectedClasses.length > 0) {
        setClasses((prev) =>
          prev.map((c) => (c.courseId === previousId ? { ...c, courseId: updatedCourse.id } : c))
        );
      }
      if (isAuthorizedFirebaseSession) {
        void deleteEntityFromFirestore('courses', previousId);
        void saveEntityToFirestore('courses', updatedCourse);
        affectedClasses.forEach((c) => void saveEntityToFirestore('classes', c));
      }
      return;
    }

    if (isAuthorizedFirebaseSession) {
      void saveEntityToFirestore('courses', updatedCourse);
    }
  };

  const handleDeleteCourse = (courseId: string) => {
    setCourses((prev) => prev.filter((c) => c.id !== courseId));
    if (isAuthorizedFirebaseSession) {
      void deleteEntityFromFirestore('courses', courseId);
    }
  };

  const handleAddClass = (newC: ClassSection) => {
    const hydrated = { ...newC, lessonSessions: fillLessonSessions(newC) };
    setClasses((prev) => [...prev, hydrated]);
    if (isAuthorizedFirebaseSession) {
      void saveEntityToFirestore('classes', hydrated);
    }
  };

  const handleEditClass = (updatedC: ClassSection, previousId?: string) => {
    const hydrated = { ...updatedC, lessonSessions: fillLessonSessions(updatedC) };
    const targetOldId = previousId || hydrated.id;
    const isIdChanged = Boolean(previousId && previousId !== hydrated.id);

    setClasses((prev) => prev.map((c) => (c.id === targetOldId ? hydrated : c)));

    if (isIdChanged && previousId) {
      const affectedStudents = students
        .filter((s) => (s.enrolledClassIds || []).includes(previousId))
        .map((s) => ({
          ...s,
          enrolledClassIds: (s.enrolledClassIds || []).map((id) =>
            id === previousId ? hydrated.id : id
          ),
        }));
      const affectedAttendance = attendanceRecords
        .filter((r) => r.classSectionId === previousId)
        .map((r) => ({ ...r, classSectionId: hydrated.id }));
      const affectedFaceLogs = faceRecognitionLogs
        .filter((fl) => fl.classSectionId === previousId)
        .map((fl) => ({ ...fl, classSectionId: hydrated.id }));

      if (affectedStudents.length > 0) {
        setStudents((prev) =>
          prev.map((s) =>
            (s.enrolledClassIds || []).includes(previousId)
              ? {
                  ...s,
                  enrolledClassIds: (s.enrolledClassIds || []).map((id) =>
                    id === previousId ? hydrated.id : id
                  ),
                }
              : s
          )
        );
      }
      if (affectedAttendance.length > 0) {
        setAttendanceRecords((prev) =>
          prev.map((r) =>
            r.classSectionId === previousId ? { ...r, classSectionId: hydrated.id } : r
          )
        );
      }
      if (affectedFaceLogs.length > 0) {
        setFaceRecognitionLogs((prev) =>
          prev.map((fl) =>
            fl.classSectionId === previousId ? { ...fl, classSectionId: hydrated.id } : fl
          )
        );
      }

      if (isAuthorizedFirebaseSession) {
        void deleteEntityFromFirestore('classes', previousId);
        void saveEntityToFirestore('classes', hydrated);
        affectedStudents.forEach((s) => void saveEntityToFirestore('students', s));
        affectedAttendance.forEach((r) => void saveEntityToFirestore('attendanceRecords', r));
        affectedFaceLogs.forEach((fl) => void saveEntityToFirestore('faceRecognitionLogs', fl));
      }
      return;
    }

    if (isAuthorizedFirebaseSession) {
      void saveEntityToFirestore('classes', hydrated);
    }
  };

  const handleDeleteClass = (classId: string) => {
    const affectedStudents = students
      .filter((s) => (s.enrolledClassIds || []).includes(classId))
      .map((s) => ({
        ...s,
        enrolledClassIds: (s.enrolledClassIds || []).filter((id) => id !== classId),
      }));

    setClasses((prev) => prev.filter((c) => c.id !== classId));
    if (affectedStudents.length > 0) {
      setStudents((prev) =>
        prev.map((s) =>
          (s.enrolledClassIds || []).includes(classId)
            ? { ...s, enrolledClassIds: (s.enrolledClassIds || []).filter((id) => id !== classId) }
            : s
        )
      );
    }
    if (isAuthorizedFirebaseSession) {
      void deleteEntityFromFirestore('classes', classId);
      affectedStudents.forEach((s) => void saveEntityToFirestore('students', s));
    }
  };

  // --- Demo Camera Configuration ---
  const [simulatedDeviceCamera] = useState(false);

  // --- Active Session Switcher ---
  const [isLoggedIn, setIsLoggedIn] = useState<boolean>(() => {
    const saved = localStorage.getItem('ehpuni_is_logged_in');
    return saved ? JSON.parse(saved) : false;
  });
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);

  const [activeRole, setActiveRole] = useState<UserRole>(() => {
    const saved = localStorage.getItem('ehpuni_active_role');
    return (saved as UserRole) || 'STUDENT';
  });

  const [selectedStudentId, setSelectedStudentId] = useState<string>(() => {
    const saved = localStorage.getItem('ehpuni_selected_student_id');
    return saved || '';
  });

  const [selectedTeacherId, setSelectedTeacherId] = useState<string>(() => {
    const saved = localStorage.getItem('ehpuni_selected_teacher_id');
    return saved || '';
  });

  const [selectedOfficerId, setSelectedOfficerId] = useState<string>(() => {
    const saved = localStorage.getItem('ehpuni_selected_officer_id');
    return saved || 'ADMIN_CB01';
  });

  useEffect(() => {
    localStorage.setItem('ehpuni_is_logged_in', JSON.stringify(isLoggedIn));
  }, [isLoggedIn]);

  useEffect(() => {
    localStorage.setItem('ehpuni_active_role', activeRole);
  }, [activeRole]);

  useEffect(() => {
    localStorage.setItem('ehpuni_selected_student_id', selectedStudentId);
  }, [selectedStudentId]);

  useEffect(() => {
    localStorage.setItem('ehpuni_selected_teacher_id', selectedTeacherId);
  }, [selectedTeacherId]);

  useEffect(() => {
    localStorage.setItem('ehpuni_selected_officer_id', selectedOfficerId);
  }, [selectedOfficerId]);

  const handleLoginSuccess = (role: UserRole, id: string) => {
    setActiveRole(role);
    if (role === 'STUDENT') {
      setSelectedStudentId(id);
    } else if (role === 'LECTURER') {
      setSelectedTeacherId(id);
    } else if (role === 'OFFICER') {
      setSelectedOfficerId(id || 'ADMIN_CB01');
    }
    setIsLoggedIn(true);
  };

  // Get active student or teacher details from state
  const currentStudentObj =
    students.find((s) => s.id === selectedStudentId) || students[0] || null;
  const currentTeacherObj =
    teachers.find((t) => t.id === selectedTeacherId) || teachers[0] || null;

  useEffect(() => {
    if (!isLoggedIn) return;
    if ((activeRole === 'STUDENT' && !currentStudentObj) || (activeRole === 'LECTURER' && !currentTeacherObj)) {
      setIsLoggedIn(false);
    }
  }, [isLoggedIn, activeRole, currentStudentObj, currentTeacherObj]);

  // --- Core CRUD Handlers passed as Props ---
  const handleRegisterFace = (studentId: string, imageUri: string) => {
    const existing = students.find((s) => s.id === studentId);
    const updated: Student | null = existing
      ? {
          ...existing,
          facialTemplateRegistered: true,
          facialRegisteredAt: new Date().toISOString(),
          facialCapturedImage: imageUri,
        }
      : null;

    setStudents((prev) =>
      prev.map((s) => {
        if (s.id === studentId) {
          return {
            ...s,
            facialTemplateRegistered: true,
            facialRegisteredAt: updated?.facialRegisteredAt || new Date().toISOString(),
            facialCapturedImage: imageUri,
          };
        }
        return s;
      })
    );
    if (updated && isAuthorizedFirebaseSession) {
      void saveEntityToFirestore('students', updated);
    }
  };

  const handleDeleteFacePattern = (studentId: string) => {
    const existing = students.find((s) => s.id === studentId);
    const updated: Student | null = existing
      ? {
          ...existing,
          facialTemplateRegistered: false,
          facialRegisteredAt: undefined,
          facialCapturedImage: undefined,
          facialSampleImages: undefined,
        }
      : null;

    setStudents((prev) =>
      prev.map((s) => {
        if (s.id === studentId) {
          return {
            ...s,
            facialTemplateRegistered: false,
            facialRegisteredAt: undefined,
            facialCapturedImage: undefined,
            facialSampleImages: undefined,
          };
        }
        return s;
      })
    );
    if (updated && isAuthorizedFirebaseSession) {
      void saveEntityToFirestore('students', updated);
    }
  };

  const handleAddAttendance = (record: AttendanceRecord) => {
    const recordDate = record.sessionDate || new Date(record.timestamp).toISOString().split('T')[0];
    const existing = attendanceRecords.find(
      (r) =>
        r.studentId === record.studentId &&
        r.classSectionId === record.classSectionId &&
        (r.sessionDate === recordDate ||
          (r.timestamp && new Date(r.timestamp).toISOString().split('T')[0] === recordDate))
    );

    const resolvedRecord: AttendanceRecord = existing
      ? { ...existing, ...record, id: existing.id }
      : record;

    setAttendanceRecords((prev) => {
      const existingIdx = prev.findIndex(
        (r) =>
          r.studentId === record.studentId &&
          r.classSectionId === record.classSectionId &&
          (r.sessionDate === recordDate ||
            (r.timestamp && new Date(r.timestamp).toISOString().split('T')[0] === recordDate))
      );

      if (existingIdx !== -1) {
        const copy = [...prev];
        copy[existingIdx] = {
          ...copy[existingIdx],
          ...record,
          id: copy[existingIdx].id,
        };
        return copy;
      }
      return [record, ...prev];
    });

    if (isAuthorizedFirebaseSession) {
      void saveEntityToFirestore('attendanceRecords', resolvedRecord);
    }
  };

  const handleUpdateAttendanceStatus = (
    recId: string,
    status: 'PRESENT' | 'ABSENT' | 'LATE',
    isExcused?: boolean,
    lateMinutes?: number
  ) => {
    const existing = attendanceRecords.find((r) => r.id === recId);
    const updated: AttendanceRecord | null = existing
      ? {
          ...existing,
          status,
          isExcused: status === 'ABSENT' ? isExcused : undefined,
          lateMinutes: status === 'LATE' ? lateMinutes : undefined,
        }
      : null;

    setAttendanceRecords((prev) =>
      prev.map((r) => {
        if (r.id === recId) {
          return {
            ...r,
            status,
            isExcused: status === 'ABSENT' ? isExcused : undefined,
            lateMinutes: status === 'LATE' ? lateMinutes : undefined,
          };
        }
        return r;
      })
    );

    if (updated && isAuthorizedFirebaseSession) {
      void saveEntityToFirestore('attendanceRecords', updated);
    }
  };

  const handleUpdateStudent = (updatedStudent: Student, previousId?: string) => {
    const normalized = normalizeStudentLock(normalizeStudentProfile(updatedStudent));
    const targetOldId = previousId || normalized.id;
    const isIdChanged = Boolean(previousId && previousId !== normalized.id);

    setStudents((prev) =>
      prev.map((s) => {
        if (s.id === targetOldId) {
          return normalized;
        }
        return s;
      })
    );

    if (isIdChanged && previousId) {
      if (selectedStudentId === previousId) {
        setSelectedStudentId(normalized.id);
      }
      const affectedAttendance = attendanceRecords
        .filter((r) => r.studentId === previousId)
        .map((r) => ({ ...r, studentId: normalized.id }));
      const affectedResults = academicResults
        .filter((ar) => ar.studentId === previousId)
        .map((ar) => ({ ...ar, studentId: normalized.id }));
      const affectedFaceLogs = faceRecognitionLogs
        .filter((fl) => fl.studentId === previousId)
        .map((fl) => ({ ...fl, studentId: normalized.id }));

      if (affectedAttendance.length > 0) {
        setAttendanceRecords((prev) =>
          prev.map((r) => (r.studentId === previousId ? { ...r, studentId: normalized.id } : r))
        );
      }
      if (affectedResults.length > 0) {
        setAcademicResults((prev) =>
          prev.map((ar) => (ar.studentId === previousId ? { ...ar, studentId: normalized.id } : ar))
        );
      }
      if (affectedFaceLogs.length > 0) {
        setFaceRecognitionLogs((prev) =>
          prev.map((fl) => (fl.studentId === previousId ? { ...fl, studentId: normalized.id } : fl))
        );
      }

      if (isAuthorizedFirebaseSession) {
        void deleteEntityFromFirestore('students', previousId);
        void saveEntityToFirestore('students', normalized);
        affectedAttendance.forEach((r) => void saveEntityToFirestore('attendanceRecords', r));
        affectedResults.forEach((ar) => void saveEntityToFirestore('academicResults', ar));
        affectedFaceLogs.forEach((fl) => void saveEntityToFirestore('faceRecognitionLogs', fl));
      }
      return;
    }

    if (isAuthorizedFirebaseSession) {
      void saveEntityToFirestore('students', normalized);
    }
  };

  return (
    <div className="bg-slate-50 min-h-screen text-slate-900">
      <main className="min-h-screen">
        {!isLoggedIn || (activeRole === 'STUDENT' && !currentStudentObj) || (activeRole === 'LECTURER' && !currentTeacherObj) ? (
          <LoginScreen
            students={students}
            teachers={teachers}
            departments={departments}
            subAdmins={subAdmins}
            onLoginSuccess={handleLoginSuccess}
            onEnsureFirebaseAuth={handleSilentConnectFirebase}
          />
        ) : (
          <>
            {activeRole === 'STUDENT' && currentStudentObj && (
              <StudentPortal
                student={currentStudentObj}
                classes={classes}
                teachers={teachers}
                departments={departments}
                rooms={rooms}
                academicResults={academicResults}
                attendanceRecords={attendanceRecords}
                onAddAttendance={handleAddAttendance}
                onUpdateStudent={handleUpdateStudent}
                onLogFaceRecognition={handleLogFaceRecognition}
                simulatedDeviceCamera={simulatedDeviceCamera}
                onLogout={() => setShowLogoutConfirm(true)}
              />
            )}

            {activeRole === 'LECTURER' && currentTeacherObj && (
              <LecturerPortal
                teacher={currentTeacherObj}
                departments={departments}
                classes={classes}
                courses={courses}
                rooms={rooms}
                students={students}
                attendanceRecords={attendanceRecords}
                onUpdateAttendanceStatus={handleUpdateAttendanceStatus}
                onAddManualAttendance={handleAddAttendance}
                onUpdateTeacher={handleEditTeacher}
                onUpdateClass={handleEditClass}
                onLogout={() => setShowLogoutConfirm(true)}
              />
            )}

            {activeRole === 'OFFICER' && (
              <OfficerPortal
                students={students}
                teachers={teachers}
                classes={classes}
                courses={courses}
                departments={departments}
                adminClasses={adminClasses}
                onAddAdminClass={handleAddAdminClass}
                onUpdateAdminClass={handleUpdateAdminClass}
                onDeleteAdminClass={handleDeleteAdminClass}
                subAdmins={subAdmins}
                onAddSubAdmin={handleAddSubAdmin}
                onUpdateSubAdmin={handleUpdateSubAdmin}
                onDeleteSubAdmin={handleDeleteSubAdmin}
                currentOfficerId={selectedOfficerId}
                onAddDepartment={handleAddDepartment}
                onUpdateDepartment={handleUpdateDepartment}
                onDeleteDepartment={handleDeleteDepartment}
                faceRecognitionLogs={faceRecognitionLogs}
                onLogFaceRecognition={handleLogFaceRecognition}
                onAddCourse={handleAddCourse}
                onUpdateCourse={handleUpdateCourse}
                onDeleteCourse={handleDeleteCourse}
                attendanceRecords={attendanceRecords}
                rooms={rooms}
                onAddRoom={handleAddRoom}
                onUpdateRoom={handleUpdateRoom}
                onDeleteRoom={handleDeleteRoom}
                onRegisterFace={handleRegisterFace}
                onDeleteFacePattern={handleDeleteFacePattern}
                onAddStudent={handleAddStudent}
                onUpdateStudent={handleUpdateStudent}
                onDeleteStudent={handleDeleteStudent}
                onAddTeacher={handleAddTeacher}
                onUpdateTeacher={handleEditTeacher}
                onDeleteTeacher={handleDeleteTeacher}
                onAddClass={handleAddClass}
                onUpdateClass={handleEditClass}
                onDeleteClass={handleDeleteClass}
                onLogout={() => setShowLogoutConfirm(true)}
              />
            )}
          </>
        )}
      </main>

      {/* Logout Confirmation Modal */}
      {showLogoutConfirm && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowLogoutConfirm(false)}
        >
          <div
            className="bg-white border border-slate-200 rounded-2xl max-w-sm w-full p-6 shadow-2xl space-y-4 text-slate-800"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-red-50 text-red-600 shrink-0">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-extrabold text-slate-900">Xác nhận đăng xuất</h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Bạn có chắc chắn muốn đăng xuất khỏi hệ thống?
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowLogoutConfirm(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowLogoutConfirm(false);
                  setIsLoggedIn(false);
                }}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-xs font-bold text-white cursor-pointer"
              >
                Đăng xuất
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
