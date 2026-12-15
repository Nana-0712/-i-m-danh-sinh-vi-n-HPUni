import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, AUTHORIZED_FIREBASE_OWNER_EMAIL, db, handleFirestoreError, OperationType } from '../firebase.ts';
import type {
  AcademicResult,
  AdminClass,
  AttendanceRecord,
  ClassSection,
  Course,
  Department,
  FaceRecognitionLog,
  PlayRoom,
  Student,
  SubAdminAccount,
  Teacher,
} from '../types.ts';
import {
  clampOptionalStr,
  clampStr,
  FIELD_LIMITS,
  sanitizeImageUrlForFirestore,
  stripUndefinedDeep,
  toFirestoreDocId,
} from './firebaseValidation.ts';

export type FirestoreCollectionName =
  | 'departments'
  | 'adminClasses'
  | 'courses'
  | 'classes'
  | 'rooms'
  | 'students'
  | 'teachers'
  | 'subAdmins'
  | 'attendanceRecords'
  | 'academicResults'
  | 'faceRecognitionLogs';

export interface AppDatabaseSnapshot {
  departments: Department[];
  adminClasses: AdminClass[];
  courses: Course[];
  classes: ClassSection[];
  rooms: PlayRoom[];
  students: Student[];
  teachers: Teacher[];
  subAdmins: SubAdminAccount[];
  attendanceRecords: AttendanceRecord[];
  academicResults: AcademicResult[];
  faceRecognitionLogs: FaceRecognitionLog[];
}

export function isAuthorizedAdminFirebaseEmail(email?: string | null, emailVerified?: boolean): boolean {
  if (!email || !emailVerified) return false;
  return email.toLowerCase() === AUTHORIZED_FIREBASE_OWNER_EMAIL.toLowerCase();
}

function getAuditMeta(uid: string) {
  return {
    updatedByUid: uid,
    syncedAt: serverTimestamp(),
  };
}

function serializeDepartment(item: Department, uid: string) {
  return stripUndefinedDeep({
    id: clampStr(item.id, FIELD_LIMITS.id),
    code: clampStr(item.code, FIELD_LIMITS.code),
    name: clampStr(item.name, FIELD_LIMITS.shortName),
    description: clampOptionalStr(item.description, FIELD_LIMITS.description),
    majors: Array.isArray(item.majors)
      ? item.majors.slice(0, FIELD_LIMITS.maxMajors).map((m) => clampStr(m, FIELD_LIMITS.shortName))
      : undefined,
    isLocked: typeof item.isLocked === 'boolean' ? item.isLocked : undefined,
    createdAt: clampOptionalStr(item.createdAt, FIELD_LIMITS.dateShort),
    ...getAuditMeta(uid),
  });
}

function serializeAdminClass(item: AdminClass, uid: string) {
  return stripUndefinedDeep({
    id: clampStr(item.id, FIELD_LIMITS.id),
    name: clampStr(item.name, FIELD_LIMITS.shortName),
    department: clampStr(item.department, FIELD_LIMITS.shortName),
    major: clampOptionalStr(item.major, FIELD_LIMITS.shortName),
    cohort: clampStr(item.cohort, FIELD_LIMITS.cohort),
    advisorTeacherId: clampOptionalStr(item.advisorTeacherId, FIELD_LIMITS.id),
    isLocked: typeof item.isLocked === 'boolean' ? item.isLocked : undefined,
    createdAt: clampOptionalStr(item.createdAt, FIELD_LIMITS.dateShort),
    ...getAuditMeta(uid),
  });
}

function serializeCourse(item: Course, uid: string) {
  return stripUndefinedDeep({
    id: clampStr(item.id, FIELD_LIMITS.id),
    name: clampStr(item.name, FIELD_LIMITS.courseName),
    credits: Number(item.credits) || 0,
    department: clampOptionalStr(item.department, FIELD_LIMITS.shortName),
    scopeType: item.scopeType,
    scopeDepartment: clampOptionalStr(item.scopeDepartment, FIELD_LIMITS.shortName),
    scopeDepartments: Array.isArray(item.scopeDepartments)
      ? item.scopeDepartments
          .slice(0, FIELD_LIMITS.maxScopeDepartments)
          .map((d) => clampStr(d, FIELD_LIMITS.shortName))
      : undefined,
    cohort: clampOptionalStr(item.cohort, FIELD_LIMITS.cohort),
    isLocked: typeof item.isLocked === 'boolean' ? item.isLocked : undefined,
    ...getAuditMeta(uid),
  });
}

function serializeClassSection(item: ClassSection, uid: string) {
  return stripUndefinedDeep({
    id: clampStr(item.id, FIELD_LIMITS.id),
    courseId: clampStr(item.courseId, FIELD_LIMITS.id),
    name: clampStr(item.name, FIELD_LIMITS.className),
    credits: Number(item.credits) || 0,
    room: clampStr(item.room, FIELD_LIMITS.shortName),
    scheduleString: clampStr(item.scheduleString, FIELD_LIMITS.scheduleString),
    teacherId: clampStr(item.teacherId, FIELD_LIMITS.id),
    teacherIds: Array.isArray(item.teacherIds)
      ? item.teacherIds.slice(0, FIELD_LIMITS.maxTeachersPerClass).map((t) => clampStr(t, FIELD_LIMITS.id))
      : undefined,
    learningFormat: item.learningFormat,
    status: item.status,
    totalSessions: Math.max(1, Math.min(100, Number(item.totalSessions) || 15)),
    lessonSessions: Array.isArray(item.lessonSessions)
      ? item.lessonSessions.slice(0, FIELD_LIMITS.maxLessonSessions)
      : undefined,
    startDate: clampOptionalStr(item.startDate, FIELD_LIMITS.dateShort),
    endDate: clampOptionalStr(item.endDate, FIELD_LIMITS.dateShort),
    semester: clampOptionalStr(item.semester, FIELD_LIMITS.semester),
    academicYear: clampOptionalStr(item.academicYear, FIELD_LIMITS.academicYear),
    maxCapacity: typeof item.maxCapacity === 'number' ? item.maxCapacity : undefined,
    department: clampOptionalStr(item.department, FIELD_LIMITS.shortName),
    cohort: clampOptionalStr(item.cohort, FIELD_LIMITS.cohort),
    targetClassId: clampOptionalStr(item.targetClassId, FIELD_LIMITS.id),
    ...getAuditMeta(uid),
  });
}

function serializePlayRoom(item: PlayRoom, uid: string) {
  return stripUndefinedDeep({
    id: clampStr(item.id, FIELD_LIMITS.id),
    name: clampStr(item.name, FIELD_LIMITS.shortName),
    zone: item.zone,
    building: clampStr(item.building, FIELD_LIMITS.code),
    type: item.type,
    status: item.status,
    ...getAuditMeta(uid),
  });
}

function serializeStudent(item: Student, uid: string) {
  let safeSamples: Record<string, string> | undefined;
  if (item.facialSampleImages && typeof item.facialSampleImages === 'object') {
    const entries: Record<string, string> = {};
    for (const [k, v] of Object.entries(item.facialSampleImages)) {
      const cleaned = sanitizeImageUrlForFirestore(v);
      if (cleaned) entries[k] = cleaned;
    }
    if (Object.keys(entries).length > 0) safeSamples = entries;
  }

  const safeHistory = Array.isArray(item.facialCollectionHistory)
    ? item.facialCollectionHistory.slice(0, FIELD_LIMITS.maxFaceHistory).map((entry) => ({
        ...entry,
        angles: (entry.angles || []).map((ang) => ({
          ...ang,
          imageDataUrl: sanitizeImageUrlForFirestore(ang.imageDataUrl),
        })),
      }))
    : undefined;

  return stripUndefinedDeep({
    id: clampStr(item.id, FIELD_LIMITS.id),
    name: clampStr(item.name, FIELD_LIMITS.shortName),
    email: clampStr(item.email, FIELD_LIMITS.email),
    recoveryEmail: clampOptionalStr(item.recoveryEmail, FIELD_LIMITS.email),
    classId: clampStr(item.classId, FIELD_LIMITS.id),
    cohort: clampOptionalStr(item.cohort, FIELD_LIMITS.cohort),
    dob: clampStr(item.dob, FIELD_LIMITS.dateShort),
    phone: clampStr(item.phone, FIELD_LIMITS.phone),
    address: clampStr(item.address, FIELD_LIMITS.address),
    province: clampOptionalStr(item.province, FIELD_LIMITS.locationPart),
    district: clampOptionalStr(item.district, FIELD_LIMITS.locationPart),
    ward: clampOptionalStr(item.ward, FIELD_LIMITS.locationPart),
    streetDetail: clampOptionalStr(item.streetDetail, FIELD_LIMITS.streetDetail),
    department: clampStr(item.department, FIELD_LIMITS.shortName),
    major: clampOptionalStr(item.major, FIELD_LIMITS.shortName),
    extraPrograms: Array.isArray(item.extraPrograms)
      ? item.extraPrograms.slice(0, 10).map((p) => ({
          id: clampStr(p.id, FIELD_LIMITS.id),
          department: clampStr(p.department, FIELD_LIMITS.shortName),
          major: clampOptionalStr(p.major, FIELD_LIMITS.shortName),
          cohort: clampOptionalStr(p.cohort, FIELD_LIMITS.cohort),
          classId: clampOptionalStr(p.classId, FIELD_LIMITS.id),
          academicStatus: clampOptionalStr(p.academicStatus, FIELD_LIMITS.status),
          academicStatusReason: clampOptionalStr(p.academicStatusReason, 500),
        }))
      : undefined,
    avatarUrl: sanitizeImageUrlForFirestore(item.avatarUrl),
    facialTemplateRegistered: Boolean(item.facialTemplateRegistered),
    facialRegisteredAt: clampOptionalStr(item.facialRegisteredAt, FIELD_LIMITS.timestamp),
    facialCapturedImage: sanitizeImageUrlForFirestore(item.facialCapturedImage),
    facialSampleImages: safeSamples,
    facialCollectionHistory: safeHistory,
    trainingScore: Number(item.trainingScore) || 0,
    trainingGrade: clampStr(item.trainingGrade, 40),
    password: clampOptionalStr(item.password, FIELD_LIMITS.password),
    needsPasswordReset: typeof item.needsPasswordReset === 'boolean' ? item.needsPasswordReset : undefined,
    needsProfileSetup: typeof item.needsProfileSetup === 'boolean' ? item.needsProfileSetup : undefined,
    enrolledClassIds: Array.isArray(item.enrolledClassIds)
      ? item.enrolledClassIds.slice(0, FIELD_LIMITS.maxEnrolledClasses).map((cid) => clampStr(cid, FIELD_LIMITS.id))
      : undefined,
    academicStatus: clampOptionalStr(item.academicStatus, 40),
    academicStatusReason: clampOptionalStr(item.academicStatusReason, FIELD_LIMITS.reason),
    lockedManually: typeof item.lockedManually === 'boolean' ? item.lockedManually : undefined,
    isLocked: typeof item.isLocked === 'boolean' ? item.isLocked : undefined,
    ...getAuditMeta(uid),
  });
}

function serializeTeacher(item: Teacher, uid: string) {
  return stripUndefinedDeep({
    id: clampStr(item.id, FIELD_LIMITS.id),
    username: clampOptionalStr(item.username, FIELD_LIMITS.username),
    name: clampStr(item.name, FIELD_LIMITS.shortName),
    email: clampStr(item.email, FIELD_LIMITS.email),
    recoveryEmail: clampOptionalStr(item.recoveryEmail, FIELD_LIMITS.email),
    department: clampStr(item.department, FIELD_LIMITS.shortName),
    division: clampOptionalStr(item.division, FIELD_LIMITS.shortName),
    degree: clampOptionalStr(item.degree, FIELD_LIMITS.degree),
    phone: clampStr(item.phone, FIELD_LIMITS.phone),
    dob: clampOptionalStr(item.dob, FIELD_LIMITS.dateShort),
    password: clampOptionalStr(item.password, FIELD_LIMITS.password),
    workStatus: clampOptionalStr(item.workStatus, FIELD_LIMITS.status),
    lockedManually: typeof item.lockedManually === 'boolean' ? item.lockedManually : undefined,
    isLocked: typeof item.isLocked === 'boolean' ? item.isLocked : undefined,
    avatarUrl: sanitizeImageUrlForFirestore(item.avatarUrl),
    address: clampOptionalStr(item.address, FIELD_LIMITS.address),
    province: clampOptionalStr(item.province, FIELD_LIMITS.locationPart),
    district: clampOptionalStr(item.district, FIELD_LIMITS.locationPart),
    ward: clampOptionalStr(item.ward, FIELD_LIMITS.locationPart),
    streetDetail: clampOptionalStr(item.streetDetail, FIELD_LIMITS.streetDetail),
    needsPasswordReset: typeof item.needsPasswordReset === 'boolean' ? item.needsPasswordReset : undefined,
    needsProfileSetup: typeof item.needsProfileSetup === 'boolean' ? item.needsProfileSetup : undefined,
    ...getAuditMeta(uid),
  });
}

function serializeSubAdmin(item: SubAdminAccount, uid: string) {
  return stripUndefinedDeep({
    id: clampStr(item.id, FIELD_LIMITS.id),
    username: clampStr(item.username, FIELD_LIMITS.degree),
    fullName: clampStr(item.fullName, FIELD_LIMITS.shortName),
    email: clampStr(item.email, FIELD_LIMITS.email),
    phone: clampOptionalStr(item.phone, FIELD_LIMITS.phone),
    roleTitle: clampStr(item.roleTitle, FIELD_LIMITS.roleTitle),
    departmentScope: clampOptionalStr(item.departmentScope, FIELD_LIMITS.shortName),
    password: clampStr(item.password, FIELD_LIMITS.password),
    permissions: (item.permissions || []).slice(0, FIELD_LIMITS.maxPermissions).map((p) => clampStr(p, 40)),
    isLocked: typeof item.isLocked === 'boolean' ? item.isLocked : undefined,
    createdAt: clampOptionalStr(item.createdAt, FIELD_LIMITS.dateShort),
    createdBy: clampOptionalStr(item.createdBy, FIELD_LIMITS.id),
    ...getAuditMeta(uid),
  });
}

function serializeAttendanceRecord(item: AttendanceRecord, uid: string) {
  return stripUndefinedDeep({
    id: clampStr(item.id, FIELD_LIMITS.id),
    studentId: clampStr(item.studentId, FIELD_LIMITS.id),
    classSectionId: clampStr(item.classSectionId, FIELD_LIMITS.id),
    timestamp: clampStr(item.timestamp, FIELD_LIMITS.timestamp),
    status: item.status,
    verifiedMethod: item.verifiedMethod,
    latitude: Number(item.latitude) || 0,
    longitude: Number(item.longitude) || 0,
    distanceMetres: Number(item.distanceMetres) || 0,
    photoCaptured: sanitizeImageUrlForFirestore(item.photoCaptured) || '',
    isExcused: typeof item.isExcused === 'boolean' ? item.isExcused : undefined,
    lateMinutes: typeof item.lateMinutes === 'number' ? item.lateMinutes : undefined,
    sessionDate: clampOptionalStr(item.sessionDate, FIELD_LIMITS.dateShort),
    sessionTimeSlot: clampOptionalStr(item.sessionTimeSlot, FIELD_LIMITS.timestamp),
    checkInStatus: clampOptionalStr(item.checkInStatus, 16),
    checkOutStatus: clampOptionalStr(item.checkOutStatus, 16),
    ...getAuditMeta(uid),
  });
}

function serializeAcademicResult(item: AcademicResult, uid: string) {
  return stripUndefinedDeep({
    id: clampStr(item.id, FIELD_LIMITS.id),
    studentId: clampStr(item.studentId, FIELD_LIMITS.id),
    courseName: clampStr(item.courseName, FIELD_LIMITS.courseName),
    credits: Number(item.credits) || 0,
    midtermGrade: Number(item.midtermGrade) || 0,
    finalGrade: Number(item.finalGrade) || 0,
    averageGrade: Number(item.averageGrade) || 0,
    letterGrade: clampStr(item.letterGrade, 8),
    semester: clampStr(item.semester, FIELD_LIMITS.semester),
    ...getAuditMeta(uid),
  });
}

function serializeFaceLog(item: FaceRecognitionLog, uid: string) {
  return stripUndefinedDeep({
    id: clampStr(item.id, FIELD_LIMITS.id),
    studentId: clampStr(item.studentId, FIELD_LIMITS.id),
    classSectionId: clampOptionalStr(item.classSectionId, FIELD_LIMITS.id),
    timestamp: clampStr(item.timestamp, FIELD_LIMITS.timestamp),
    success: Boolean(item.success),
    similarityPercent: typeof item.similarityPercent === 'number' ? item.similarityPercent : undefined,
    reason: clampOptionalStr(item.reason, 300),
    ...getAuditMeta(uid),
  });
}

function stripAuditFields<T extends Record<string, any>>(docData: T): Omit<T, 'updatedByUid' | 'syncedAt'> {
  const { updatedByUid: _u, syncedAt: _s, ...rest } = docData;
  return rest;
}

function getAuthenticatedAdminUid(): string | null {
  const user = auth.currentUser;
  if (!user) return null;
  if (!isAuthorizedAdminFirebaseEmail(user.email, user.emailVerified)) return null;
  return user.uid;
}

export async function ensureAdminRecord(): Promise<void> {
  const user = auth.currentUser;
  const uid = getAuthenticatedAdminUid();
  if (!user || !uid) return;
  const path = `admins/${uid}`;
  try {
    await setDoc(
      doc(db, 'admins', uid),
      stripUndefinedDeep({
        uid,
        email: clampStr(user.email || '', FIELD_LIMITS.email),
        role: 'OWNER_ADMIN',
        displayName: clampOptionalStr(user.displayName || 'Quản trị viên hệ thống', 120),
        ...getAuditMeta(uid),
      }),
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function checkBootstrapExists(): Promise<boolean> {
  const uid = getAuthenticatedAdminUid();
  if (!uid) return false;
  const path = 'systemMeta/bootstrap';
  try {
    const snap = await getDoc(doc(db, 'systemMeta', 'bootstrap'));
    return snap.exists() && Boolean(snap.data()?.initialized);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function syncSnapshotToFirestore(snapshot: AppDatabaseSnapshot): Promise<void> {
  const uid = getAuthenticatedAdminUid();
  if (!uid) return;

  await ensureAdminRecord();

  const writes: Array<{ col: FirestoreCollectionName; docId: string; payload: Record<string, unknown> }> = [
    ...snapshot.departments.map((d) => ({ col: 'departments' as const, docId: toFirestoreDocId(d.id), payload: serializeDepartment(d, uid) })),
    ...snapshot.adminClasses.map((c) => ({ col: 'adminClasses' as const, docId: toFirestoreDocId(c.id), payload: serializeAdminClass(c, uid) })),
    ...snapshot.courses.map((c) => ({ col: 'courses' as const, docId: toFirestoreDocId(c.id), payload: serializeCourse(c, uid) })),
    ...snapshot.classes.map((c) => ({ col: 'classes' as const, docId: toFirestoreDocId(c.id), payload: serializeClassSection(c, uid) })),
    ...snapshot.rooms.map((r) => ({ col: 'rooms' as const, docId: toFirestoreDocId(r.id), payload: serializePlayRoom(r, uid) })),
    ...snapshot.students.map((s) => ({ col: 'students' as const, docId: toFirestoreDocId(s.id), payload: serializeStudent(s, uid) })),
    ...snapshot.teachers.map((t) => ({ col: 'teachers' as const, docId: toFirestoreDocId(t.id), payload: serializeTeacher(t, uid) })),
    ...snapshot.subAdmins.map((sa) => ({ col: 'subAdmins' as const, docId: toFirestoreDocId(sa.id), payload: serializeSubAdmin(sa, uid) })),
    ...snapshot.attendanceRecords.map((a) => ({ col: 'attendanceRecords' as const, docId: toFirestoreDocId(a.id), payload: serializeAttendanceRecord(a, uid) })),
    ...snapshot.academicResults.map((ar) => ({ col: 'academicResults' as const, docId: toFirestoreDocId(ar.id), payload: serializeAcademicResult(ar, uid) })),
    ...snapshot.faceRecognitionLogs.map((fl) => ({ col: 'faceRecognitionLogs' as const, docId: toFirestoreDocId(fl.id), payload: serializeFaceLog(fl, uid) })),
  ];

  // Firestore batch supports up to 500 operations per batch
  const CHUNK_SIZE = 400;
  try {
    for (let i = 0; i < writes.length; i += CHUNK_SIZE) {
      const chunk = writes.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const item of chunk) {
        batch.set(doc(db, item.col, item.docId), item.payload);
      }
      await batch.commit();
    }

    await setDoc(
      doc(db, 'systemMeta', 'bootstrap'),
      stripUndefinedDeep({
        id: 'bootstrap',
        initialized: true,
        ownerEmail: AUTHORIZED_FIREBASE_OWNER_EMAIL,
        version: 1,
        ...getAuditMeta(uid),
      })
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'systemMeta/bootstrap');
  }
}

export async function saveEntityToFirestore<T extends { id: string }>(
  colName: FirestoreCollectionName,
  entity: T
): Promise<void> {
  const uid = getAuthenticatedAdminUid();
  if (!uid) return;
  const docId = toFirestoreDocId(entity.id);
  const path = `${colName}/${docId}`;

  let payload: Record<string, unknown>;
  switch (colName) {
    case 'departments':
      payload = serializeDepartment(entity as unknown as Department, uid);
      break;
    case 'adminClasses':
      payload = serializeAdminClass(entity as unknown as AdminClass, uid);
      break;
    case 'courses':
      payload = serializeCourse(entity as unknown as Course, uid);
      break;
    case 'classes':
      payload = serializeClassSection(entity as unknown as ClassSection, uid);
      break;
    case 'rooms':
      payload = serializePlayRoom(entity as unknown as PlayRoom, uid);
      break;
    case 'students':
      payload = serializeStudent(entity as unknown as Student, uid);
      break;
    case 'teachers':
      payload = serializeTeacher(entity as unknown as Teacher, uid);
      break;
    case 'subAdmins':
      payload = serializeSubAdmin(entity as unknown as SubAdminAccount, uid);
      break;
    case 'attendanceRecords':
      payload = serializeAttendanceRecord(entity as unknown as AttendanceRecord, uid);
      break;
    case 'academicResults':
      payload = serializeAcademicResult(entity as unknown as AcademicResult, uid);
      break;
    case 'faceRecognitionLogs':
      payload = serializeFaceLog(entity as unknown as FaceRecognitionLog, uid);
      break;
  }

  try {
    await setDoc(doc(db, colName, docId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteEntityFromFirestore(
  colName: FirestoreCollectionName,
  rawId: string
): Promise<void> {
  const uid = getAuthenticatedAdminUid();
  if (!uid) return;
  const docId = toFirestoreDocId(rawId);
  const path = `${colName}/${docId}`;
  try {
    await deleteDoc(doc(db, colName, docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function purgeSampleRecordsFromFirestore(
  sampleMap: Partial<Record<FirestoreCollectionName, readonly string[]>>
): Promise<void> {
  const uid = getAuthenticatedAdminUid();
  if (!uid) return;

  const targets: Array<{ col: FirestoreCollectionName; docId: string }> = [];
  for (const [col, ids] of Object.entries(sampleMap) as Array<
    [FirestoreCollectionName, readonly string[] | undefined]
  >) {
    if (!ids) continue;
    for (const rawId of ids) {
      targets.push({ col, docId: toFirestoreDocId(rawId) });
    }
  }
  if (targets.length === 0) return;

  try {
    const CHUNK_SIZE = 400;
    for (let i = 0; i < targets.length; i += CHUNK_SIZE) {
      const batch = writeBatch(db);
      for (const t of targets.slice(i, i + CHUNK_SIZE)) {
        batch.delete(doc(db, t.col, t.docId));
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'samplePurgeBatch');
  }
}

export interface SnapshotCallbacks {
  onDepartments: (items: Department[]) => void;
  onAdminClasses: (items: AdminClass[]) => void;
  onCourses: (items: Course[]) => void;
  onClasses: (items: ClassSection[]) => void;
  onRooms: (items: PlayRoom[]) => void;
  onStudents: (items: Student[]) => void;
  onTeachers: (items: Teacher[]) => void;
  onSubAdmins: (items: SubAdminAccount[]) => void;
  onAttendanceRecords: (items: AttendanceRecord[]) => void;
  onAcademicResults: (items: AcademicResult[]) => void;
  onFaceRecognitionLogs: (items: FaceRecognitionLog[]) => void;
  onSyncError?: (error: unknown) => void;
}

export function subscribeToAllCollections(callbacks: SnapshotCallbacks): Unsubscribe {
  const unsubscribes: Unsubscribe[] = [];

  const attach = <T>(
    colName: FirestoreCollectionName,
    maxDocs: number,
    handler: (items: T[]) => void
  ) => {
    const q = query(collection(db, colName), limit(maxDocs));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const items = snap.docs.map((d) => stripAuditFields(d.data()) as unknown as T);
        handler(items);
      },
      (error) => {
        if (callbacks.onSyncError) {
          callbacks.onSyncError(error);
        }
        handleFirestoreError(error, OperationType.LIST, colName);
      }
    );
    unsubscribes.push(unsub);
  };

  attach<Department>('departments', 100, callbacks.onDepartments);
  attach<AdminClass>('adminClasses', 200, callbacks.onAdminClasses);
  attach<Course>('courses', 200, callbacks.onCourses);
  attach<ClassSection>('classes', 200, callbacks.onClasses);
  attach<PlayRoom>('rooms', 200, callbacks.onRooms);
  attach<Student>('students', 500, callbacks.onStudents);
  attach<Teacher>('teachers', 300, callbacks.onTeachers);
  attach<SubAdminAccount>('subAdmins', 100, callbacks.onSubAdmins);
  attach<AttendanceRecord>('attendanceRecords', 500, callbacks.onAttendanceRecords);
  attach<AcademicResult>('academicResults', 500, callbacks.onAcademicResults);
  attach<FaceRecognitionLog>('faceRecognitionLogs', 300, callbacks.onFaceRecognitionLogs);

  return () => {
    unsubscribes.forEach((u) => u());
  };
}