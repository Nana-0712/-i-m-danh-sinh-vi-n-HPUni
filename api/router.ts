/**
 * eHPUni — API máy chủ duy nhất (Vercel Serverless Function + Express khi chạy local).
 *
 * Mọi yêu cầu /api/auth/*, /api/data/*, /api/admin/* đều đi qua file này
 * (vercel.json rewrite -> /api/router?path=...). Máy chủ dùng Firebase Admin SDK
 * để đọc/ghi Firestore, nên người dùng KHÔNG cần đăng nhập Gmail và trình duyệt
 * KHÔNG bao giờ nhận được mật khẩu của bất kỳ tài khoản nào.
 *
 * Biến môi trường:
 *  - FIREBASE_SERVICE_ACCOUNT : toàn bộ nội dung file JSON khóa service account (bắt buộc khi deploy)
 *  - FIRESTORE_DATABASE_ID    : (tuỳ chọn) mặc định "(default)" — database mặc định của project Firebase
 *  - SESSION_SECRET           : (khuyến nghị) chuỗi bí mật ký phiên đăng nhập
 *  - ADMIN_USERNAME / ADMIN_PASSWORD : tài khoản quản trị gốc (mặc định admin / 123456)
 *  - SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM : gửi mail quên mật khẩu
 *
 * Lưu ý: file này cố ý không import file nội bộ nào khác để Vercel đóng gói ổn định.
 */
import crypto from 'node:crypto';
import nodemailer from 'nodemailer';

// =====================================================================
// Cấu hình chung
// =====================================================================
const DEFAULT_FIRESTORE_DATABASE_ID = 'ai-studio-ehpuniattendance-2301eac7-3d43-4cc7-89c3-662bdfccd2ba';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 giờ
const MAX_ENTITY_BYTES = 900 * 1024;
const DELETIONS_COLLECTION = '_deletions';
const DEFAULT_USER_PASSWORD = 'password';
const DEFAULT_SUBADMIN_PASSWORD = '123456';
const ROOT_ADMIN_ID = 'ADMIN_CB01';

const COLLECTIONS = [
  'departments',
  'adminClasses',
  'courses',
  'classes',
  'rooms',
  'students',
  'teachers',
  'subAdmins',
  'attendanceRecords',
  'academicResults',
  'faceRecognitionLogs',
] as const;
type CollectionName = (typeof COLLECTIONS)[number];
const PUBLIC_COLLECTIONS: CollectionName[] = ['departments', 'adminClasses', 'courses', 'classes', 'rooms'];

type Role = 'STUDENT' | 'LECTURER' | 'OFFICER';
interface Session {
  role: Role;
  id: string; // mã SV / mã GV / ADMIN_CB01 / id quản trị viên phụ
  exp: number;
}
type Doc = Record<string, any>;

class HttpError extends Error {
  status: number;
  code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// =====================================================================
// Lớp truy cập dữ liệu (Firestore thật hoặc bộ nhớ khi chạy kiểm thử)
// =====================================================================
interface Db {
  get(col: string, docId: string): Promise<Doc | null>;
  set(col: string, docId: string, data: Doc): Promise<void>;
  update(col: string, docId: string, patch: Doc): Promise<void>;
  del(col: string, docId: string): Promise<void>;
  list(col: string): Promise<Doc[]>;
  where(col: string, field: string, op: '==' | 'in' | 'array-contains', value: any): Promise<Doc[]>;
  changedSince(col: string, sinceMs: number): Promise<Doc[]>;
}

function toDocId(rawId: string): string {
  const normalized = String(rawId || '')
    .trim()
    .replace(/\./g, '_dot_')
    .replace(/[^a-zA-Z0-9_-]/g, '_');
  const safe = normalized.length > 0 ? normalized : `doc_${Date.now()}`;
  return safe.slice(0, 128);
}

function stripUndefinedDeep<T>(input: T): T {
  if (Array.isArray(input)) {
    return input.filter((i) => i !== undefined).map((i) => stripUndefinedDeep(i)) as unknown as T;
  }
  if (input && typeof input === 'object') {
    const proto = Object.getPrototypeOf(input);
    if (proto !== Object.prototype && proto !== null) return input;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      if (v !== undefined) out[k] = stripUndefinedDeep(v);
    }
    return out as T;
  }
  return input;
}

function createMemoryDb(): Db {
  const g = globalThis as any;
  if (!g.__EHPUNI_MEMORY_DB__) g.__EHPUNI_MEMORY_DB__ = new Map<string, Map<string, Doc>>();
  const store: Map<string, Map<string, Doc>> = g.__EHPUNI_MEMORY_DB__;
  const seedPath = process.env.EHPUNI_MEMORY_SEED || '';
  if (seedPath && store.size === 0 && g.__EHPUNI_READ_SEED__) {
    const seed = g.__EHPUNI_READ_SEED__(seedPath) as Record<string, Doc[]>;
    for (const [c, docs] of Object.entries(seed)) {
      store.set(c, new Map(docs.map((d) => [toDocId(String(d.id)), { ...d, syncedAt: 1 }])));
    }
  }
  const colMap = (c: string) => {
    if (!store.has(c)) store.set(c, new Map());
    return store.get(c)!;
  };
  const clone = (d: Doc) => JSON.parse(JSON.stringify(d));
  const stamp = (d: Doc) => ({ ...d, syncedAt: Date.now() });
  return {
    async get(c, id) {
      const d = colMap(c).get(id);
      return d ? clone(d) : null;
    },
    async set(c, id, data) {
      colMap(c).set(id, stamp(clone(data)));
    },
    async update(c, id, patch) {
      const cur = colMap(c).get(id);
      if (!cur) throw new HttpError(404, 'Không tìm thấy dữ liệu cần cập nhật.');
      colMap(c).set(id, stamp({ ...cur, ...clone(patch) }));
    },
    async del(c, id) {
      colMap(c).delete(id);
    },
    async list(c) {
      return [...colMap(c).values()].map(clone);
    },
    async where(c, field, op, value) {
      return [...colMap(c).values()]
        .filter((d) =>
          op === '=='
            ? d[field] === value
            : op === 'in'
            ? (value as any[]).includes(d[field])
            : Array.isArray(d[field]) && d[field].includes(value)
        )
        .map(clone);
    },
    async changedSince(c, since) {
      return [...colMap(c).values()].filter((d) => Number(d.syncedAt || 0) > since).map(clone);
    },
  };
}

let realDbPromise: Promise<Db> | null = null;

async function createFirestoreDb(): Promise<Db> {
  const rawKey = process.env.FIREBASE_SERVICE_ACCOUNT || '';
  if (!rawKey.trim()) {
    throw new HttpError(
      503,
      'Máy chủ chưa được cấu hình khóa Firebase (biến môi trường FIREBASE_SERVICE_ACCOUNT). Vui lòng liên hệ quản trị viên.',
      'FIREBASE_NOT_CONFIGURED'
    );
  }
  let serviceAccount: any;
  try {
    serviceAccount = JSON.parse(rawKey);
  } catch {
    throw new HttpError(503, 'Giá trị FIREBASE_SERVICE_ACCOUNT không phải JSON hợp lệ.', 'FIREBASE_BAD_KEY');
  }
  if (typeof serviceAccount.private_key === 'string') {
    serviceAccount.private_key = serviceAccount.private_key.replace(/\\n/g, '\n');
  }
  const { initializeApp, getApps, cert } = await import('firebase-admin/app');
  const { getFirestore, FieldValue, Timestamp } = await import('firebase-admin/firestore');
  const app = getApps().find((a) => a.name === 'ehpuni-admin') || initializeApp({ credential: cert(serviceAccount) }, 'ehpuni-admin');
  // Project do AI Studio tạo dùng database riêng; project Firebase tự tạo dùng database "(default)"
  const databaseId = (
    process.env.FIRESTORE_DATABASE_ID ||
    (serviceAccount.project_id === 'linen-domain-06t0w' ? DEFAULT_FIRESTORE_DATABASE_ID : '(default)')
  ).trim();
  const fs = databaseId && databaseId !== '(default)' ? getFirestore(app, databaseId) : getFirestore(app);

  const fromSnap = (snap: any): Doc => {
    const data = snap.data() || {};
    const out: Doc = {};
    for (const [k, v] of Object.entries(data)) {
      out[k] = v && typeof (v as any).toMillis === 'function' ? (v as any).toMillis() : v;
    }
    return out;
  };
  const stamp = () => ({ syncedAt: FieldValue.serverTimestamp() });

  return {
    async get(c, id) {
      const snap = await fs.collection(c).doc(id).get();
      return snap.exists ? fromSnap(snap) : null;
    },
    async set(c, id, data) {
      await fs.collection(c).doc(id).set({ ...stripUndefinedDeep(data), ...stamp() });
    },
    async update(c, id, patch) {
      await fs.collection(c).doc(id).update({ ...stripUndefinedDeep(patch), ...stamp() });
    },
    async del(c, id) {
      await fs.collection(c).doc(id).delete();
    },
    async list(c) {
      const snap = await fs.collection(c).get();
      return snap.docs.map(fromSnap);
    },
    async where(c, field, op, value) {
      if (op === 'in') {
        const values = value as any[];
        if (values.length === 0) return [];
        const out: Doc[] = [];
        for (let i = 0; i < values.length; i += 30) {
          const snap = await fs.collection(c).where(field, 'in', values.slice(i, i + 30)).get();
          out.push(...snap.docs.map(fromSnap));
        }
        return out;
      }
      const snap = await fs.collection(c).where(field, op, value).get();
      return snap.docs.map(fromSnap);
    },
    async changedSince(c, since) {
      const snap = await fs.collection(c).where('syncedAt', '>', Timestamp.fromMillis(since)).get();
      return snap.docs.map(fromSnap);
    },
  };
}

async function getDb(): Promise<Db> {
  if (process.env.EHPUNI_MEMORY_DB === '1') return createMemoryDb();
  if (!realDbPromise) {
    realDbPromise = createFirestoreDb().catch((err) => {
      realDbPromise = null;
      throw err;
    });
  }
  return realDbPromise;
}

// =====================================================================
// Phiên đăng nhập (token ký HMAC, không cần lưu trên máy chủ)
// =====================================================================
function getSessionSecret(): string {
  const explicit = (process.env.SESSION_SECRET || '').trim();
  if (explicit) return explicit;
  const key = process.env.FIREBASE_SERVICE_ACCOUNT || '';
  if (key) return crypto.createHash('sha256').update(`ehpuni-session:${key}`).digest('hex');
  return 'ehpuni-dev-only-secret';
}

const b64url = (buf: Buffer | string) =>
  Buffer.from(buf).toString('base64').replace(/=+$/g, '').replace(/\+/g, '-').replace(/\//g, '_');

function signSession(role: Role, id: string): string {
  const payload: Session = { role, id, exp: Date.now() + SESSION_TTL_MS };
  const body = b64url(JSON.stringify(payload));
  const sig = b64url(crypto.createHmac('sha256', getSessionSecret()).update(body).digest());
  return `${body}.${sig}`;
}

function readSession(req: any): Session | null {
  const header = String(req.headers?.authorization || req.headers?.Authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  const expected = b64url(crypto.createHmac('sha256', getSessionSecret()).update(body).digest());
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) return null;
    if (!['STUDENT', 'LECTURER', 'OFFICER'].includes(parsed.role) || typeof parsed.id !== 'string') return null;
    return parsed as Session;
  } catch {
    return null;
  }
}

// =====================================================================
// Quy tắc nghiệp vụ dùng chung (sao chép từ src/lib để file độc lập)
// =====================================================================
const STUDENT_AUTO_LOCK = ['Bảo lưu', 'Thôi học', 'Đã tốt nghiệp'];
const TEACHER_AUTO_LOCK = ['Tạm ngừng giảng dạy', 'Đã nghỉ việc'];

function isStudentLocked(st: Doc): { locked: boolean; byStatus: boolean } {
  const status = st.academicStatus || 'Đang học';
  const hasActiveExtra = Array.isArray(st.extraPrograms)
    ? st.extraPrograms.some((p: Doc) => !STUDENT_AUTO_LOCK.includes(p?.academicStatus || 'Đang học'))
    : false;
  const byStatus = STUDENT_AUTO_LOCK.includes(status) && !(status === 'Đã tốt nghiệp' && hasActiveExtra);
  const manual = st.lockedManually !== undefined ? Boolean(st.lockedManually) : Boolean(st.isLocked && !byStatus);
  return { locked: manual || byStatus, byStatus };
}

function isTeacherLocked(t: Doc): { locked: boolean; byStatus: boolean } {
  const status = t.workStatus || 'Đang công tác';
  const byStatus = TEACHER_AUTO_LOCK.includes(status);
  const manual = t.lockedManually !== undefined ? Boolean(t.lockedManually) : Boolean(t.isLocked && !byStatus);
  return { locked: manual || byStatus, byStatus };
}

function asciiWords(raw: string): string[] {
  return (raw || '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .map((p) => p.replace(/[^a-z0-9]/g, ''))
    .filter(Boolean);
}

function stripTeacherTitlePrefix(name: string): string {
  return (name || '')
    .trim()
    .replace(/^(?:(?:GV\.|(?:PGS\.?\s*TS|GS\.?\s*TS|PGS|GS|ThS|TS|CN|KS)\.?)\s*)+/i, '')
    .trim();
}

// Tên đăng nhập giảng viên: <họ tên không dấu liền nhau>_<chữ cái đầu tên khoa> (không phụ thuộc mã khoa)
function departmentNameSlug(deptName: string): string {
  const w = asciiWords(deptName);
  return w.length === 1 ? w[0] : w.map((x) => x[0]).join('');
}

function resolveTeacherUsername(t: Doc, departments: Doc[]): string {
  const explicit = String(t.username || '').trim().toLowerCase();
  const nameSlug = asciiWords(stripTeacherTitlePrefix(t.name || '')).join('');
  const deptName = String(t.department || '').trim();
  const deptSlug = deptName ? departmentNameSlug(deptName) : '';
  if (explicit) {
    // Tên cũ sinh tự động theo MÃ khoa (VD nguyenthimai_2) -> dạng theo tên khoa (nguyenthimai_cntt)
    const matched = departments.find((d) => String(d.name || '').trim().toLowerCase() === deptName.toLowerCase());
    const codeSlug = matched?.code ? asciiWords(String(matched.code)).join('') : '';
    if (nameSlug && deptSlug && codeSlug && codeSlug !== deptSlug) {
      const m = explicit.match(new RegExp(`^${nameSlug}(\\d*)_${codeSlug}$`));
      if (m) return `${nameSlug}${m[1]}_${deptSlug}`;
    }
    return explicit;
  }
  if (!nameSlug) return String(t.id || '').trim().toLowerCase();
  return deptSlug ? `${nameSlug}_${deptSlug}` : nameSlug;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const isSchoolEmail = (e: string) => /@(hpuni|dhhp)\.edu\.vn$/i.test((e || '').trim());

function resolveRecoveryEmail(p: Doc): string {
  const rec = String(p.recoveryEmail || '').trim();
  if (rec) return rec;
  const mail = String(p.email || '').trim();
  return mail && !isSchoolEmail(mail) ? mail : '';
}

function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at <= 0) return email;
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  if (local.length <= 2) return `${local[0]}*@${domain}`;
  const keep = local.length <= 4 ? 1 : 2;
  return `${local.slice(0, keep)}${'*'.repeat(Math.max(3, local.length - keep - 1))}${local.slice(-1)}@${domain}`;
}

function passwordStrengthError(pw: string): string {
  const missing: string[] = [];
  if (pw.length < 8) missing.push('tối thiểu 8 ký tự');
  if (!/[A-Z]/.test(pw)) missing.push('ít nhất 1 chữ hoa (A–Z)');
  if (!/[a-z]/.test(pw)) missing.push('ít nhất 1 chữ thường (a–z)');
  if (!/[0-9]/.test(pw)) missing.push('ít nhất 1 chữ số (0–9)');
  if (!/[^\p{L}\p{N}\s]/u.test(pw)) missing.push('ít nhất 1 ký tự đặc biệt');
  return missing.length ? `Mật khẩu chưa đủ mạnh. Còn thiếu: ${missing.join('; ')}.` : '';
}

const PERMISSIONS_BY_COLLECTION: Partial<Record<CollectionName, string[]>> = {
  subAdmins: ['permissions'],
};

// =====================================================================
// Làm sạch dữ liệu trước khi gửi về trình duyệt
// =====================================================================
function stripMeta(d: Doc): Doc {
  const { updatedByUid, syncedAt, ...rest } = d;
  return rest;
}
function withoutPassword(d: Doc): Doc {
  const { password, ...rest } = stripMeta(d);
  return rest;
}
function teacherPublic(t: Doc): Doc {
  const { password, recoveryEmail, address, province, district, ward, streetDetail, dob, needsPasswordReset, needsProfileSetup, lockedManually, ...rest } =
    stripMeta(t);
  return rest;
}
function studentForLecturer(s: Doc): Doc {
  const { password, recoveryEmail, address, province, district, ward, streetDetail, needsPasswordReset, needsProfileSetup, ...rest } =
    stripMeta(s);
  return rest;
}

// =====================================================================
// Xác thực tài khoản đang đăng nhập
// =====================================================================
interface Actor {
  session: Session;
  doc: Doc | null; // hồ sơ SV / GV / quản trị viên phụ (null với quản trị gốc)
  permissions: string[] | 'ALL';
}

async function loadActor(db: Db, session: Session): Promise<Actor> {
  if (session.role === 'OFFICER') {
    if (session.id === ROOT_ADMIN_ID) return { session, doc: null, permissions: 'ALL' };
    const sa = await db.get('subAdmins', toDocId(session.id));
    if (!sa || sa.isLocked) throw new HttpError(401, 'Phiên đăng nhập không còn hợp lệ. Vui lòng đăng nhập lại.', 'SESSION_INVALID');
    return { session, doc: sa, permissions: Array.isArray(sa.permissions) ? sa.permissions : [] };
  }
  const col = session.role === 'STUDENT' ? 'students' : 'teachers';
  const doc = await db.get(col, toDocId(session.id));
  if (!doc) throw new HttpError(401, 'Tài khoản không còn tồn tại. Vui lòng đăng nhập lại.', 'SESSION_INVALID');
  const lock = session.role === 'STUDENT' ? isStudentLocked(doc) : isTeacherLocked(doc);
  if (lock.locked) throw new HttpError(403, 'Tài khoản đang bị KHÓA. Vui lòng liên hệ Phòng đào tạo.', 'ACCOUNT_LOCKED');
  return { session, doc, permissions: [] };
}

async function requireActor(db: Db, req: any): Promise<Actor> {
  const session = readSession(req);
  if (!session) throw new HttpError(401, 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.', 'SESSION_INVALID');
  return loadActor(db, session);
}

const hasPerm = (actor: Actor, perm: string) => actor.permissions === 'ALL' || actor.permissions.includes(perm);

// =====================================================================
// Đăng nhập
// =====================================================================
async function findLecturerByUsername(db: Db, username: string): Promise<{ teacher: Doc | null; byIdHint: Doc | null }> {
  const clean = username.trim().toLowerCase();
  const direct = await db.where('teachers', 'username', '==', clean);
  if (direct.length > 0) return { teacher: direct[0], byIdHint: null };
  const [all, departments] = await Promise.all([db.list('teachers'), db.list('departments')]);
  const found = all.find((t) => resolveTeacherUsername(t, departments) === clean) || null;
  const byIdHint = found ? null : all.find((t) => String(t.id || '').toLowerCase() === clean) || null;
  if (byIdHint) byIdHint.__username = resolveTeacherUsername(byIdHint, departments);
  return { teacher: found, byIdHint };
}

async function findStudentById(db: Db, rawId: string): Promise<Doc | null> {
  const id = rawId.trim();
  const direct = await db.get('students', toDocId(id));
  if (direct) return direct;
  const all = await db.list('students');
  return all.find((s) => String(s.id || '').toLowerCase() === id.toLowerCase()) || null;
}

async function handleLogin(db: Db, body: Doc) {
  const role = body.role as Role;
  const username = String(body.username || '').trim();
  const password = String(body.password || '');
  if (!['STUDENT', 'LECTURER', 'OFFICER'].includes(role)) throw new HttpError(400, 'Vai trò đăng nhập không hợp lệ.');
  if (!username) throw new HttpError(400, 'Vui lòng nhập mã tài khoản hoặc tên đăng nhập.');
  if (!password) throw new HttpError(400, 'Vui lòng điền mật khẩu.');
  if (username.length > 128 || password.length > 128) throw new HttpError(400, 'Thông tin đăng nhập không hợp lệ.');

  if (role === 'STUDENT') {
    const st = await findStudentById(db, username);
    if (!st) throw new HttpError(404, 'Không tìm thấy mã sinh viên này trong cơ sở dữ liệu.');
    const lock = isStudentLocked(st);
    if (lock.locked) {
      throw new HttpError(
        403,
        lock.byStatus && !st.lockedManually
          ? `Tài khoản sinh viên đang bị KHÓA do trạng thái hồ sơ "${st.academicStatus}". Vui lòng liên hệ Phòng đào tạo!`
          : 'Tài khoản sinh viên này hiện tại đang bị KHÓA. Vui lòng liên hệ Phòng đào tạo để làm việc!'
      );
    }
    if (password !== (st.password || DEFAULT_USER_PASSWORD)) throw new HttpError(401, 'Mật khẩu sinh viên chưa chính xác.');
    return { ok: true, token: signSession('STUDENT', st.id), role: 'STUDENT', id: st.id, displayName: st.name };
  }

  if (role === 'LECTURER') {
    const { teacher, byIdHint } = await findLecturerByUsername(db, username);
    if (!teacher) {
      throw new HttpError(
        404,
        byIdHint
          ? `Vui lòng đăng nhập bằng tên đăng nhập giảng viên (${byIdHint.__username}) thay cho mã giảng viên.`
          : 'Không tìm thấy tên đăng nhập giảng viên này trong hệ thống.'
      );
    }
    const lock = isTeacherLocked(teacher);
    if (lock.locked) {
      throw new HttpError(
        403,
        lock.byStatus && !teacher.lockedManually
          ? `Tài khoản giảng viên đang bị KHÓA do trạng thái công tác "${teacher.workStatus}". Vui lòng liên hệ Phòng đào tạo!`
          : 'Tài khoản giảng viên này hiện tại đang bị KHÓA. Vui lòng liên hệ ban lãnh đạo Khoa hoặc Phòng đào tạo!'
      );
    }
    if (password !== (teacher.password || DEFAULT_USER_PASSWORD)) throw new HttpError(401, 'Mật khẩu giảng viên chưa chính xác.');
    return { ok: true, token: signSession('LECTURER', teacher.id), role: 'LECTURER', id: teacher.id, displayName: teacher.name };
  }

  // OFFICER: quản trị gốc hoặc quản trị viên phụ
  const adminUser = (process.env.ADMIN_USERNAME || 'admin').trim();
  const adminPass = process.env.ADMIN_PASSWORD || '123456';
  if (username === adminUser) {
    if (password !== adminPass) throw new HttpError(401, 'Tài khoản cán bộ hoặc mật khẩu quản trị viên không hợp lệ.');
    return { ok: true, token: signSession('OFFICER', ROOT_ADMIN_ID), role: 'OFFICER', id: ROOT_ADMIN_ID, displayName: 'Cán bộ đào tạo' };
  }
  const subAdmins = await db.list('subAdmins');
  const sa = subAdmins.find((a) => String(a.username || '').toLowerCase() === username.toLowerCase());
  if (!sa) throw new HttpError(401, 'Tài khoản cán bộ hoặc mật khẩu quản trị viên không hợp lệ.');
  if (sa.isLocked) throw new HttpError(403, 'Tài khoản quản trị viên phụ này hiện đang bị KHÓA. Vui lòng liên hệ Quản trị viên cấp cao!');
  if (password !== sa.password) throw new HttpError(401, 'Mật khẩu quản trị viên phụ chưa chính xác.');
  return { ok: true, token: signSession('OFFICER', sa.id), role: 'OFFICER', id: sa.id, displayName: sa.fullName };
}

// =====================================================================
// Đọc dữ liệu theo vai trò (toàn bộ hoặc chỉ phần thay đổi từ "since")
// =====================================================================
function lecturerTeaches(cls: Doc, teacherId: string) {
  return cls.teacherId === teacherId || (Array.isArray(cls.teacherIds) && cls.teacherIds.includes(teacherId));
}

// =====================================================================
// Hệ thống tự CHỐT số liệu các buổi học đã hết giờ (kể cả khi giảng viên không mở web)
// =====================================================================
const PERIOD_END_SUMMER: Record<number, string> = { 1: '07:50', 2: '08:45', 3: '09:40', 4: '10:35', 5: '11:30', 6: '13:50', 7: '14:45', 8: '15:40', 9: '16:35', 10: '17:30', 11: '18:25', 12: '19:20' };
const PERIOD_END_WINTER: Record<number, string> = { 1: '08:05', 2: '09:00', 3: '09:55', 4: '10:50', 5: '11:45', 6: '13:35', 7: '14:30', 8: '15:25', 9: '16:20', 10: '17:15', 11: '18:10', 12: '19:05' };
const VN_OFFSET_HOURS = 7;
const AUTO_FINALIZE_LOOKBACK_DAYS = 3; // chỉ tự chốt các buổi kết thúc trong 3 ngày gần nhất
let lastAutoFinalizeAt = 0;

function dayOfWeekVN(text: string): number | null {
  const n = (text || '').toLowerCase();
  if (/thứ\s*(hai|2)\b/.test(n)) return 1;
  if (/thứ\s*(ba|3)\b/.test(n)) return 2;
  if (/thứ\s*(tư|4)\b/.test(n)) return 3;
  if (/thứ\s*(năm|5)\b/.test(n)) return 4;
  if (/thứ\s*(sáu|6)\b/.test(n)) return 5;
  if (/thứ\s*(bảy|7)\b/.test(n)) return 6;
  if (/chủ\s*nhật|\bcn\b/.test(n)) return 0;
  return null;
}

function periodsOf(text: string): number[] {
  const m = (text || '').toLowerCase().split('(')[0].match(/tiết\s*([\d\s,\-–]+)/);
  if (!m) return [];
  const out = new Set<number>();
  for (const part of m[1].split(',')) {
    const r = part.match(/(\d+)\s*[-–]\s*(\d+)/);
    if (r) for (let i = Number(r[1]); i <= Number(r[2]); i++) out.add(i);
    else {
      const x = part.match(/\d+/);
      if (x) out.add(Number(x[0]));
    }
  }
  return [...out].filter((p) => p >= 1 && p <= 12).sort((a, b) => a - b);
}

/** Các buổi học (theo lịch tuần) của một lớp, kèm thời điểm kết thúc (giờ Việt Nam). */
function classSessionsWithEnd(cls: Doc) {
  const parts = String(cls.scheduleString || '').split(';').map((p) => p.trim()).filter(Boolean);
  const [y, m, d] = String(cls.startDate || '').split('-').map(Number);
  if (!parts.length || !y || !m || !d) return [];
  const total = Math.max(1, Number(cls.totalSessions) || 15);
  const out: Array<{ lessonNumber: number; date: string; timeSlot: string; endAtMs: number; periodCount: number }> = [];
  for (let week = 0; week < total; week++) {
    for (let i = 0; i < parts.length; i++) {
      const lessonNumber = week * parts.length + i + 1;
      if (lessonNumber > total) return out;
      const dow = dayOfWeekVN(parts[i]);
      const periods = periodsOf(parts[i]);
      if (dow === null || !periods.length) continue;
      const base = new Date(Date.UTC(y, m - 1, d, 12));
      base.setUTCDate(base.getUTCDate() + ((dow - base.getUTCDay() + 7) % 7) + week * 7);
      const yy = base.getUTCFullYear(), mm = base.getUTCMonth() + 1, dd = base.getUTCDate();
      const md = mm * 100 + dd;
      const table = md >= 416 && md <= 1015 ? PERIOD_END_SUMMER : PERIOD_END_WINTER;
      const [eh, em] = (table[periods[periods.length - 1]] || '19:20').split(':').map(Number);
      const endAtMs = Date.UTC(yy, mm - 1, dd, eh - VN_OFFSET_HOURS, em);
      const timeSlot = periods.length === 1 ? `Tiết ${periods[0]}` : `Tiết ${periods[0]}-${periods[periods.length - 1]}`;
      out.push({ lessonNumber, date: `${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`, timeSlot, endAtMs, periodCount: periods.length });
    }
  }
  return out;
}

const recordDateVN = (r: Doc) => {
  if (r.sessionDate) return String(r.sessionDate);
  const t = Date.parse(String(r.timestamp || ''));
  return Number.isFinite(t) ? new Date(t + VN_OFFSET_HOURS * 3600 * 1000).toISOString().slice(0, 10) : '';
};

async function autoFinalizeEndedSessions(db: Db, force = false) {
  const now = Date.now();
  if (!force && now - lastAutoFinalizeAt < 3 * 60 * 1000) return;
  lastAutoFinalizeAt = now;
  const classes = await db.list('classes');
  for (const cls of classes) {
    if (cls.status === 'CLOSED') continue;
    const stored: Doc[] = Array.isArray(cls.lessonSessions) ? cls.lessonSessions : [];
    const due = classSessionsWithEnd(cls).filter((s) => {
      if (s.endAtMs > now || now - s.endAtMs > AUTO_FINALIZE_LOOKBACK_DAYS * 86400000) return false;
      const st = stored.find((x) => Number(x.lessonNumber) === s.lessonNumber);
      return !st || st.status !== 'COMPLETED';
    });
    if (!due.length) continue;

    const enrolled = (await db.where('students', 'enrolledClassIds', 'array-contains', cls.id)).filter((st) => !isStudentLocked(st).locked);
    const records = await db.where('attendanceRecords', 'classSectionId', '==', cls.id);
    const sessions = [...stored];
    for (const s of due) {
      for (const st of enrolled) {
        const rec = records.find((r) => r.studentId === st.id && recordDateVN(r) === s.date);
        const total = s.periodCount;
        if (rec) {
          if (rec.finalized !== false) continue; // đã chốt từ trước
          // Đầu giờ: null = chưa điểm danh đầu giờ (bản ghi chỉ có dữ liệu cuối giờ)
          const checkIn: string | null = rec.checkInStatus || (rec.status === 'ABSENT' && !rec.isExcused ? null : rec.status);
          const excused = checkIn === 'ABSENT' && Boolean(rec.isExcused);
          // Số tiết vắng giảng viên nhập ở cột Cuối giờ (để trống = 0 = có mặt đủ)
          const k = Math.max(0, Math.min(total, Math.floor(Number(rec.absentPeriods) || 0)));
          // Đầu giờ vắng / chưa điểm danh -> vắng cả buổi; vắng đủ số tiết -> vắng không phép
          let finalStatus: string;
          let absentPeriods: number;
          if (checkIn === null || checkIn === 'ABSENT') {
            finalStatus = 'ABSENT';
            absentPeriods = total;
          } else if (total > 0 && k >= total) {
            finalStatus = 'ABSENT';
            absentPeriods = total;
          } else {
            finalStatus = checkIn;
            absentPeriods = k;
          }
          await db.set('attendanceRecords', toDocId(String(rec.id)), {
            ...stripMeta(rec),
            status: finalStatus,
            lateMinutes: finalStatus === 'LATE' ? rec.lateMinutes ?? 0 : undefined,
            checkInStatus: checkIn || 'ABSENT',
            checkOutStatus: absentPeriods === 0 ? 'PRESENT' : 'ABSENT',
            isExcused: finalStatus === 'ABSENT' ? excused : undefined,
            excuseReason: finalStatus === 'ABSENT' && excused ? rec.excuseReason : undefined,
            absentPeriods,
            totalPeriods: total,
            sessionDate: s.date,
            finalized: true,
            updatedByUid: 'SYSTEM:auto-finalize',
          });
        } else {
          const id = `ATT_AUTO_${s.date.replace(/-/g, '')}_${cls.id}_${st.id}`.slice(0, 120);
          await db.set('attendanceRecords', toDocId(id), {
            id,
            studentId: st.id,
            classSectionId: cls.id,
            timestamp: new Date(s.endAtMs).toISOString(),
            status: 'ABSENT',
            isExcused: false,
            checkInStatus: 'ABSENT',
            checkOutStatus: 'ABSENT',
            absentPeriods: total,
            totalPeriods: total,
            verifiedMethod: 'MANUAL_LECTURER',
            latitude: 0,
            longitude: 0,
            distanceMetres: 0,
            photoCaptured: '',
            sessionDate: s.date,
            finalized: true,
            updatedByUid: 'SYSTEM:auto-finalize',
          });
        }
      }
      const idx = sessions.findIndex((x) => Number(x.lessonNumber) === s.lessonNumber);
      if (idx >= 0) sessions[idx] = { ...sessions[idx], status: 'COMPLETED' };
      else
        sessions.push({
          id: `SES_GEN_${cls.id}_${s.lessonNumber}`,
          lessonNumber: s.lessonNumber,
          date: s.date,
          timeSlot: s.timeSlot,
          topic: `Bài học số ${s.lessonNumber}`,
          status: 'COMPLETED',
        });
    }
    await db.set('classes', toDocId(String(cls.id)), { ...stripMeta(cls), lessonSessions: sessions, updatedByUid: 'SYSTEM:auto-finalize' });
  }
}

async function handleData(db: Db, actor: Actor, sinceRaw: unknown) {
  try {
    await autoFinalizeEndedSessions(db);
  } catch (err) {
    console.error('[auto-finalize] lỗi:', err);
  }
  const startedAt = Date.now();
  const since = Number(sinceRaw);
  const incremental = Number.isFinite(since) && since > 0;
  const { role, id } = actor.session;

  const fetchCol = (c: string) => (incremental ? db.changedSince(c, since) : db.list(c));
  const result: Record<string, Doc[]> = {};

  for (const c of PUBLIC_COLLECTIONS) result[c] = (await fetchCol(c)).map(stripMeta);

  if (role === 'OFFICER') {
    for (const c of ['students', 'teachers', 'subAdmins'] as const) result[c] = (await fetchCol(c)).map(withoutPassword);
    for (const c of ['attendanceRecords', 'academicResults', 'faceRecognitionLogs'] as const) result[c] = (await fetchCol(c)).map(stripMeta);
  } else if (role === 'LECTURER') {
    const teachers = await fetchCol('teachers');
    result.teachers = teachers.map((t) => (t.id === id ? withoutPassword(t) : teacherPublic(t)));
    result.students = (await fetchCol('students')).map(studentForLecturer);
    const myClasses = [
      ...(await db.where('classes', 'teacherId', '==', id)),
      ...(await db.where('classes', 'teacherIds', 'array-contains', id)),
    ];
    const myClassIds = new Set(myClasses.map((c) => c.id));
    result.attendanceRecords = (await fetchCol('attendanceRecords')).filter((r) => myClassIds.has(r.classSectionId)).map(stripMeta);
    result.faceRecognitionLogs = (await fetchCol('faceRecognitionLogs'))
      .filter((r) => !r.classSectionId || myClassIds.has(r.classSectionId))
      .map(stripMeta);
    result.academicResults = (await fetchCol('academicResults')).map(stripMeta);
    result.subAdmins = [];
  } else {
    // STUDENT: chỉ dữ liệu của chính mình
    result.teachers = (await fetchCol('teachers')).map(teacherPublic);
    if (incremental) {
      result.students = (await db.changedSince('students', since)).filter((s) => s.id === id).map(withoutPassword);
      result.attendanceRecords = (await db.changedSince('attendanceRecords', since)).filter((r) => r.studentId === id).map(stripMeta);
      result.academicResults = (await db.changedSince('academicResults', since)).filter((r) => r.studentId === id).map(stripMeta);
      result.faceRecognitionLogs = (await db.changedSince('faceRecognitionLogs', since)).filter((r) => r.studentId === id).map(stripMeta);
    } else {
      result.students = actor.doc ? [withoutPassword(actor.doc)] : [];
      result.attendanceRecords = (await db.where('attendanceRecords', 'studentId', '==', id)).map(stripMeta);
      result.academicResults = (await db.where('academicResults', 'studentId', '==', id)).map(stripMeta);
      result.faceRecognitionLogs = (await db.where('faceRecognitionLogs', 'studentId', '==', id)).map(stripMeta);
    }
    result.subAdmins = [];
  }

  let deletions: Array<{ collection: string; id: string }> = [];
  if (incremental) {
    deletions = (await db.changedSince(DELETIONS_COLLECTION, since)).map((d) => ({ collection: d.collection, id: d.id }));
  }

  // Lớp học phần đã bị KHÓA: coi như không tồn tại với sinh viên & giảng viên
  if (role !== 'OFFICER') {
    const closedIds = new Set((result.classes || []).filter((c) => c.status === 'CLOSED').map((c) => String(c.id)));
    if (!incremental) {
      // lần tải đầu: lấy danh sách lớp đã khóa đầy đủ để lọc điểm danh cũ
      for (const c of result.classes || []) if (c.status === 'CLOSED') closedIds.add(String(c.id));
    }
    if (closedIds.size > 0) {
      result.classes = (result.classes || []).filter((c) => !closedIds.has(String(c.id)));
      result.attendanceRecords = (result.attendanceRecords || []).filter((r) => !closedIds.has(String(r.classSectionId)));
      result.faceRecognitionLogs = (result.faceRecognitionLogs || []).filter((r) => !closedIds.has(String(r.classSectionId)));
      // lớp vừa bị khóa -> báo trình duyệt xóa khỏi danh sách đang hiển thị
      for (const id of closedIds) deletions.push({ collection: 'classes', id });
    }
  }

  return {
    ok: true,
    incremental,
    // lùi 15 giây để không bỏ sót bản ghi ghi đồng thời; dữ liệu trùng sẽ được ghép theo id
    cursor: startedAt - 15000,
    data: result,
    deletions,
  };
}

// =====================================================================
// Ghi dữ liệu có kiểm tra quyền
// =====================================================================
const STUDENT_SELF_FIELDS = [
  'phone', 'address', 'province', 'district', 'ward', 'streetDetail', 'recoveryEmail', 'avatarUrl',
  'facialTemplateRegistered', 'facialRegisteredAt', 'facialCapturedImage', 'facialSampleImages', 'facialCollectionHistory',
  'needsProfileSetup', 'enrolledClassIds',
];
const TEACHER_SELF_FIELDS = ['phone', 'address', 'province', 'district', 'ward', 'streetDetail', 'recoveryEmail', 'avatarUrl', 'needsProfileSetup'];

function pickFields(src: Doc, fields: string[]): Doc {
  const out: Doc = {};
  for (const f of fields) if (Object.prototype.hasOwnProperty.call(src, f)) out[f] = src[f];
  return out;
}

function validateRecoveryEmailIfPresent(patch: Doc) {
  if (patch.recoveryEmail === undefined || patch.recoveryEmail === null || patch.recoveryEmail === '') return;
  const e = String(patch.recoveryEmail).trim();
  if (!EMAIL_RE.test(e) || isSchoolEmail(e) || e.length > 200) {
    throw new HttpError(400, 'Gmail khôi phục mật khẩu không hợp lệ (phải là email cá nhân).');
  }
}

async function writeDeletionMarker(db: Db, col: string, entityId: string) {
  await db.set(DELETIONS_COLLECTION, toDocId(`${col}__${entityId}`), { collection: col, id: entityId });
}

async function handleSave(db: Db, actor: Actor, body: Doc) {
  const col = String(body.collection || '') as CollectionName;
  const entity = body.entity;
  const previousId = typeof body.previousId === 'string' ? body.previousId : '';
  if (!COLLECTIONS.includes(col)) throw new HttpError(400, 'Bảng dữ liệu không hợp lệ.');
  if (!entity || typeof entity !== 'object' || Array.isArray(entity)) throw new HttpError(400, 'Dữ liệu gửi lên không hợp lệ.');
  const entityId = String(entity.id || '').trim();
  if (!entityId || entityId.length > 128) throw new HttpError(400, 'Thiếu mã định danh (id) của bản ghi.');
  if (Buffer.byteLength(JSON.stringify(entity), 'utf8') > MAX_ENTITY_BYTES) {
    throw new HttpError(413, 'Dữ liệu quá lớn (ảnh quá nặng?). Vui lòng dùng ảnh nhỏ hơn.');
  }
  const { role, id: actorId } = actor.session;
  const docId = toDocId(entityId);
  const existing = await db.get(col, docId);
  const audit = { updatedByUid: `${role}:${actorId}` };

  // ---------------- CÁN BỘ ĐÀO TẠO ----------------
  if (role === 'OFFICER') {
    const needed = PERMISSIONS_BY_COLLECTION[col];
    if (needed && !needed.some((p) => hasPerm(actor, p))) {
      throw new HttpError(403, 'Tài khoản của bạn không có quyền chỉnh sửa mục này.');
    }
    const renaming = previousId && previousId !== entityId;
    const old = renaming ? await db.get(col, toDocId(previousId)) : null;
    const data: Doc = { ...entity };

    if (col === 'students' || col === 'teachers') {
      const prior = existing || old;
      if (prior) {
        // Mật khẩu chỉ đổi qua chức năng "Đặt lại" hoặc do chính người dùng đổi
        data.password = prior.password;
        data.needsPasswordReset = prior.needsPasswordReset;
      } else {
        data.password = typeof entity.password === 'string' && entity.password ? entity.password : DEFAULT_USER_PASSWORD;
        if (data.needsPasswordReset === undefined) data.needsPasswordReset = true;
      }
    } else if (col === 'subAdmins') {
      const prior = existing || old;
      const typed = typeof entity.password === 'string' ? entity.password.trim() : '';
      data.password = typed || prior?.password || DEFAULT_SUBADMIN_PASSWORD;
    }

    await db.set(col, docId, { ...data, ...audit });
    if (renaming && old && toDocId(previousId) !== docId) {
      await db.del(col, toDocId(previousId));
      await writeDeletionMarker(db, col, previousId);
    }
    return { ok: true };
  }

  // ---------------- SINH VIÊN ----------------
  if (role === 'STUDENT') {
    if (col === 'students') {
      if (entityId !== actorId || !existing) throw new HttpError(403, 'Bạn chỉ được cập nhật hồ sơ của chính mình.');
      const patch = pickFields(entity, STUDENT_SELF_FIELDS);
      if (patch.needsProfileSetup !== undefined) patch.needsProfileSetup = existing.needsProfileSetup && patch.needsProfileSetup;
      validateRecoveryEmailIfPresent(patch);
      await db.update(col, docId, { ...patch, ...audit });
      return { ok: true };
    }
    if (col === 'attendanceRecords' || col === 'faceRecognitionLogs') {
      if (entity.studentId !== actorId || (existing && existing.studentId !== actorId)) {
        throw new HttpError(403, 'Bạn chỉ được ghi dữ liệu điểm danh của chính mình.');
      }
      if (col === 'attendanceRecords') {
        const cls = entity.classSectionId ? await db.get('classes', toDocId(String(entity.classSectionId))) : null;
        if (!cls || cls.status === 'CLOSED') throw new HttpError(403, 'Lớp học phần này đã bị khóa hoặc không còn tồn tại.');
        if (existing && existing.finalized !== false) {
          throw new HttpError(403, 'Buổi học này đã được chốt số liệu, không thể điểm danh lại.');
        }
        // Sinh viên chỉ điểm danh ĐẦU GIỜ: không được tự đặt kết quả cuối giờ / chốt
        await db.set(col, docId, {
          ...entity,
          checkOutStatus: existing?.checkOutStatus,
          // Số tiết vắng, lý do vắng chỉ giảng viên nhập
          absentPeriods: existing?.absentPeriods,
          totalPeriods: existing?.totalPeriods,
          excuseReason: existing?.excuseReason,
          finalized: false,
          ...audit,
        });
        return { ok: true };
      }
      await db.set(col, docId, { ...entity, ...audit });
      return { ok: true };
    }
    throw new HttpError(403, 'Bạn không có quyền chỉnh sửa mục này.');
  }

  // ---------------- GIẢNG VIÊN ----------------
  if (col === 'teachers') {
    if (entityId !== actorId || !existing) throw new HttpError(403, 'Bạn chỉ được cập nhật hồ sơ của chính mình.');
    const patch = pickFields(entity, TEACHER_SELF_FIELDS);
    if (patch.needsProfileSetup !== undefined) patch.needsProfileSetup = existing.needsProfileSetup && patch.needsProfileSetup;
    validateRecoveryEmailIfPresent(patch);
    await db.update(col, docId, { ...patch, ...audit });
    return { ok: true };
  }
  if (col === 'classes') {
    if (!existing || !lecturerTeaches(existing, actorId)) throw new HttpError(403, 'Bạn chỉ được cập nhật lớp học phần mình phụ trách.');
    if (existing.status === 'CLOSED') throw new HttpError(403, 'Lớp học phần này đã bị khóa.');
    await db.set(col, docId, {
      ...existing,
      ...entity,
      id: existing.id,
      teacherId: existing.teacherId,
      teacherIds: existing.teacherIds,
      courseId: existing.courseId,
      ...audit,
    });
    return { ok: true };
  }
  if (col === 'attendanceRecords' || col === 'faceRecognitionLogs') {
    const classId = String(entity.classSectionId || existing?.classSectionId || '');
    const cls = classId ? await db.get('classes', toDocId(classId)) : null;
    if (col === 'attendanceRecords' && (!cls || !lecturerTeaches(cls, actorId))) {
      throw new HttpError(403, 'Bạn chỉ được điểm danh lớp học phần mình phụ trách.');
    }
    if (cls && cls.status === 'CLOSED') throw new HttpError(403, 'Lớp học phần này đã bị khóa.');
    if (col === 'faceRecognitionLogs' && cls && !lecturerTeaches(cls, actorId)) {
      throw new HttpError(403, 'Bạn chỉ được ghi nhật ký lớp học phần mình phụ trách.');
    }
    // Buổi học đã chốt: nhật ký bị khóa, chỉ được xem
    if (col === 'attendanceRecords' && existing && existing.finalized !== false) {
      throw new HttpError(403, 'Buổi học này đã được chốt số liệu, nhật ký điểm danh chỉ được xem.');
    }
    await db.set(col, docId, { ...entity, ...audit });
    return { ok: true };
  }
  if (col === 'academicResults') {
    await db.set(col, docId, { ...entity, ...audit });
    return { ok: true };
  }
  throw new HttpError(403, 'Bạn không có quyền chỉnh sửa mục này.');
}

async function handleDelete(db: Db, actor: Actor, body: Doc) {
  const col = String(body.collection || '') as CollectionName;
  const entityId = String(body.id || '').trim();
  if (!COLLECTIONS.includes(col) || !entityId) throw new HttpError(400, 'Yêu cầu xóa không hợp lệ.');
  if (actor.session.role !== 'OFFICER') throw new HttpError(403, 'Chỉ cán bộ đào tạo mới được xóa dữ liệu.');
  const needed = PERMISSIONS_BY_COLLECTION[col];
  if (needed && !needed.some((p) => hasPerm(actor, p))) throw new HttpError(403, 'Tài khoản của bạn không có quyền xóa mục này.');
  await db.del(col, toDocId(entityId));
  await writeDeletionMarker(db, col, entityId);
  return { ok: true };
}

// =====================================================================
// Mật khẩu: tự đổi, quản trị đặt lại, quên mật khẩu
// =====================================================================
async function handleChangePassword(db: Db, actor: Actor, body: Doc) {
  const { role, id } = actor.session;
  if (role === 'OFFICER') throw new HttpError(400, 'Tài khoản cán bộ không đổi mật khẩu tại đây.');
  const col = role === 'STUDENT' ? 'students' : 'teachers';
  const doc = actor.doc!;
  const current = doc.password || DEFAULT_USER_PASSWORD;
  const newPassword = String(body.newPassword || '');
  const currentPassword = String(body.currentPassword || '');

  // Lần kích hoạt đầu tiên (needsPasswordReset) không cần nhập lại mật khẩu cũ vì vừa đăng nhập xong
  if (!doc.needsPasswordReset && currentPassword !== current) {
    throw new HttpError(400, 'Mật khẩu hiện tại không đúng.', 'WRONG_CURRENT_PASSWORD');
  }
  const strength = passwordStrengthError(newPassword);
  if (strength) throw new HttpError(400, strength);
  if (newPassword === current || newPassword === DEFAULT_USER_PASSWORD) {
    throw new HttpError(400, 'Mật khẩu mới không được trùng với mật khẩu mặc định/hiện tại.');
  }
  const patch: Doc = { password: newPassword, needsPasswordReset: false, updatedByUid: `${role}:${id}` };
  if (body.recoveryEmail !== undefined && body.recoveryEmail !== '') {
    patch.recoveryEmail = String(body.recoveryEmail).trim();
    validateRecoveryEmailIfPresent(patch);
  }
  await db.update(col, toDocId(id), patch);
  return { ok: true };
}

async function handleAdminResetPassword(db: Db, actor: Actor, body: Doc) {
  if (actor.session.role !== 'OFFICER') throw new HttpError(403, 'Chỉ cán bộ đào tạo mới được đặt lại mật khẩu.');
  const col = String(body.collection || '');
  const targetId = String(body.id || '').trim();
  const perm = col === 'students' ? 'profiles_students' : col === 'teachers' ? 'profiles_teachers' : col === 'subAdmins' ? 'permissions' : '';
  if (!perm || !targetId) throw new HttpError(400, 'Yêu cầu đặt lại mật khẩu không hợp lệ.');
  if (!hasPerm(actor, perm)) throw new HttpError(403, 'Tài khoản của bạn không có quyền đặt lại mật khẩu này.');
  const docId = toDocId(targetId);
  const existing = await db.get(col, docId);
  if (!existing) throw new HttpError(404, 'Không tìm thấy tài khoản cần đặt lại mật khẩu.');
  const newPassword = col === 'subAdmins' ? DEFAULT_SUBADMIN_PASSWORD : DEFAULT_USER_PASSWORD;
  const patch: Doc = { password: newPassword, updatedByUid: `OFFICER:${actor.session.id}` };
  if (col !== 'subAdmins') patch.needsPasswordReset = true;
  await db.update(col, docId, patch);
  return { ok: true, password: newPassword };
}

// =====================================================================
// Face ID: lưu đặc trưng 128-D & so khớp (đặc trưng được trích trên trình duyệt)
// =====================================================================
const FACE_COLLECTION = 'faceTemplates';
const FACE_MATCH_DISTANCE = 0.4; // khoảng cách Euclid tối đa để coi là cùng người (tương ứng 60%). 65% -> 0.35, 70% -> 0.3
const FACE_OTHER_MARGIN = 0.03; // giống người khác hơn chủ tài khoản quá mức này -> từ chối
const FACE_DUPLICATE_DISTANCE = 0.42; // chặn đăng ký nếu giống người khác hơn mức này

function parseDescriptor(raw: unknown): number[] | null {
  if (!Array.isArray(raw) || raw.length !== 128) return null;
  const out = raw.map((v) => Number(v));
  return out.every((v) => Number.isFinite(v) && Math.abs(v) < 10) ? out : null;
}

function euclid(a: number[], b: number[]): number {
  let sum = 0;
  for (let i = 0; i < 128; i++) sum += (a[i] - b[i]) ** 2;
  return Math.sqrt(sum);
}

const distanceToPercent = (d: number) => Math.round(Math.max(0, Math.min(100, (1 - Math.min(d, 1)) * 100)) * 100) / 100;

function templateDescriptors(doc: Doc | null): number[][] {
  if (!doc || !Array.isArray(doc.descriptors)) return [];
  return doc.descriptors.map((d: any) => parseDescriptor(d?.v)).filter((d: number[] | null): d is number[] => d !== null);
}

async function handleFaceRegister(db: Db, actor: Actor, body: Doc) {
  if (actor.session.role !== 'OFFICER' || !(hasPerm(actor, 'face_id') || hasPerm(actor, 'profiles_students'))) {
    throw new HttpError(403, 'Bạn không có quyền đăng ký Face ID.');
  }
  const studentId = String(body.studentId || '').trim();
  const descriptors = Array.isArray(body.descriptors) ? body.descriptors.map(parseDescriptor) : [];
  if (!studentId) throw new HttpError(400, 'Thiếu mã sinh viên.');
  if (descriptors.length < 1 || descriptors.length > 10 || descriptors.some((d) => !d)) {
    throw new HttpError(400, 'Dữ liệu đặc trưng khuôn mặt không hợp lệ.');
  }
  const student = await db.get('students', toDocId(studentId));
  if (!student) throw new HttpError(404, 'Không tìm thấy sinh viên.');

  const clean = descriptors as number[][];
  const others = await db.list(FACE_COLLECTION);
  for (const other of others) {
    if (other.studentId === studentId) continue;
    for (const stored of templateDescriptors(other)) {
      for (const d of clean) {
        const dist = euclid(d, stored);
        if (dist <= FACE_DUPLICATE_DISTANCE) {
          throw new HttpError(
            409,
            `Khuôn mặt này khớp ${distanceToPercent(dist).toFixed(1)}% với sinh viên đã đăng ký (MSV: ${other.studentId}). Mỗi khuôn mặt thực chỉ được gắn với một tài khoản.`
          );
        }
      }
    }
  }
  const registeredAt = new Date().toISOString().slice(0, 19);
  await db.set(FACE_COLLECTION, toDocId(studentId), {
    id: studentId,
    studentId,
    studentName: String(body.studentName || student.name || ''),
    descriptors: clean.map((v) => ({ v })), // Firestore không cho mảng lồng mảng
    registeredAt,
    updatedByUid: `OFFICER:${actor.session.id}`,
  });
  faceTemplateCache = null;
  return { ok: true, sampleCount: clean.length, registeredAt };
}

// Bộ nhớ đệm mẫu khuôn mặt (giảm số lần đọc Firestore khi nhiều sinh viên điểm danh cùng lúc)
let faceTemplateCache: { at: number; docs: Doc[] } | null = null;
async function getAllFaceTemplates(db: Db): Promise<Doc[]> {
  if (faceTemplateCache && Date.now() - faceTemplateCache.at < 5 * 60 * 1000) return faceTemplateCache.docs;
  const docs = await db.list(FACE_COLLECTION);
  faceTemplateCache = { at: Date.now(), docs };
  return docs;
}

/** Khoảng cách tới một người = trung bình 2 mẫu gần nhất (ổn định hơn so với chỉ lấy 1 mẫu). */
function distanceToPerson(d: number[], templates: number[][]): number {
  const dists = templates.map((t) => euclid(d, t)).sort((x, y) => x - y);
  if (dists.length === 0) return Infinity;
  return dists.length === 1 ? dists[0] : (dists[0] + dists[1]) / 2;
}

async function handleFaceVerify(db: Db, actor: Actor, body: Doc) {
  if (actor.session.role !== 'STUDENT') throw new HttpError(403, 'Chỉ sinh viên mới điểm danh bằng khuôn mặt.');
  if (body.classSectionId) {
    const cls = await db.get('classes', toDocId(String(body.classSectionId)));
    if (!cls || cls.status === 'CLOSED') throw new HttpError(403, 'Lớp học phần này đã bị khóa hoặc không còn tồn tại.');
  }
  const rawList = Array.isArray(body.descriptors) ? body.descriptors : body.descriptor ? [body.descriptor] : [];
  const descriptors = rawList.slice(0, 5).map(parseDescriptor).filter((d: number[] | null): d is number[] => d !== null);
  if (descriptors.length === 0) {
    throw new HttpError(400, 'Không nhận được khung hình rõ mặt để xác thực. Vui lòng giữ mặt trong khung và thử lại.');
  }
  // 3 khung -> cần 2 khớp; 2 khung -> cần 2; 1 khung (bản web cũ) -> cần chính khung đó khớp
  const ownId = actor.session.id;
  const ownTemplate = await db.get(FACE_COLLECTION, toDocId(ownId));
  const own = templateDescriptors(ownTemplate);
  if (own.length === 0) {
    throw new HttpError(404, 'Sinh viên chưa đăng ký khuôn mặt trên hệ thống. Vui lòng liên hệ Phòng đào tạo để thu mẫu Face ID.');
  }
  const others = (await getAllFaceTemplates(db))
    .filter((t) => t.studentId !== ownId)
    .map((t) => ({ id: String(t.studentId), templates: templateDescriptors(t) }))
    .filter((t) => t.templates.length > 0);

  let passCount = 0;
  let closerToOther: string | null = null;
  const ownDists: number[] = [];
  for (const d of descriptors) {
    const ownDist = distanceToPerson(d, own);
    ownDists.push(ownDist);
    let bestOther = Infinity;
    let bestOtherId = '';
    for (const o of others) {
      const dist = distanceToPerson(d, o.templates);
      if (dist < bestOther) {
        bestOther = dist;
        bestOtherId = o.id;
      }
    }
    const looksLikeOther = bestOther + FACE_OTHER_MARGIN < ownDist;
    if (looksLikeOther) closerToOther = bestOtherId;
    if (ownDist <= FACE_MATCH_DISTANCE && !looksLikeOther) passCount += 1;
  }
  const required = Math.ceil((descriptors.length * 2) / 3);
  const median = [...ownDists].sort((x, y) => x - y)[Math.floor(ownDists.length / 2)];
  const similarityPercent = distanceToPercent(median);
  const threshold = distanceToPercent(FACE_MATCH_DISTANCE);
  const passed = passCount >= required;
  let reason: string | null = null;
  if (!passed) {
    reason = closerToOther
      ? 'Khuôn mặt không khớp với chủ tài khoản (giống một sinh viên khác đã đăng ký hơn).'
      : `Độ tương đồng khuôn mặt ${similarityPercent.toFixed(1)}% thấp hơn ngưỡng yêu cầu (${threshold}%).`;
  }
  return { ok: true, passed, similarityPercent, threshold, matchedFrames: passCount, totalFrames: descriptors.length, reason };
}

async function handleFaceDelete(db: Db, actor: Actor, body: Doc) {
  if (actor.session.role !== 'OFFICER' || !(hasPerm(actor, 'face_id') || hasPerm(actor, 'profiles_students'))) {
    throw new HttpError(403, 'Bạn không có quyền xóa Face ID.');
  }
  const studentId = String(body.studentId || '').trim();
  if (!studentId) throw new HttpError(400, 'Thiếu mã sinh viên.');
  await db.del(FACE_COLLECTION, toDocId(studentId));
  faceTemplateCache = null;
  return { ok: true };
}

async function handleFaceStats(db: Db, actor: Actor) {
  if (actor.session.role !== 'OFFICER') throw new HttpError(403, 'Bạn không có quyền xem thống kê.');
  const logs = (await db.list('faceRecognitionLogs'))
    .map((l) => ({
      studentId: l.studentId,
      classSectionId: l.classSectionId,
      timestamp: l.timestamp,
      similarityPercent: Number(l.similarityPercent || 0),
      passed: Boolean(l.success),
      reason: l.reason || null,
    }))
    .sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')));
  const successCount = logs.filter((l) => l.passed).length;
  return { ok: true, totalAttempts: logs.length, successCount, failCount: logs.length - successCount, logs: logs.slice(0, 200) };
}

/** Nhập dữ liệu hàng loạt (chỉ quản trị gốc) — dùng cho trang chuyển dữ liệu từ project cũ. */
async function handleAdminImport(db: Db, actor: Actor, body: Doc) {
  if (actor.session.role !== 'OFFICER' || actor.session.id !== ROOT_ADMIN_ID) {
    throw new HttpError(403, 'Chỉ quản trị viên gốc mới được nhập dữ liệu.');
  }
  const col = String(body.collection || '') as CollectionName;
  const docs = Array.isArray(body.docs) ? body.docs : null;
  if (!COLLECTIONS.includes(col) || !docs) throw new HttpError(400, 'Dữ liệu nhập không hợp lệ.');
  if (docs.length > 200) throw new HttpError(400, 'Mỗi lần chỉ nhập tối đa 200 bản ghi.');
  const overwrite = body.overwrite !== false;
  let written = 0;
  let skipped = 0;
  for (const raw of docs) {
    if (!raw || typeof raw !== 'object' || !String(raw.id || '').trim()) {
      skipped += 1;
      continue;
    }
    const { updatedByUid, syncedAt, ...clean } = raw as Doc;
    const docId = toDocId(String(clean.id));
    if (!overwrite && (await db.get(col, docId))) {
      skipped += 1;
      continue;
    }
    await db.set(col, docId, { ...clean, updatedByUid: 'IMPORT' });
    written += 1;
  }
  return { ok: true, written, skipped };
}

const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function checkRateLimit(key: string, max = 5, windowMs = 10 * 60 * 1000): boolean {
  const now = Date.now();
  const b = rateBuckets.get(key);
  if (!b || now > b.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (b.count >= max) return false;
  b.count += 1;
  return true;
}

const escapeHtml = (v: string) =>
  v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function getClientIp(req: any): string {
  const fwd = String(req.headers?.['x-forwarded-for'] || '');
  if (fwd) return fwd.split(',')[0].trim();
  return req.ip || req.socket?.remoteAddress || 'local';
}

async function handleForgotPassword(db: Db, req: any, body: Doc) {
  const role = body.role === 'STUDENT' || body.role === 'LECTURER' ? body.role : '';
  const username = String(body.username || '').trim();
  if (!role || !username || username.length > 128) throw new HttpError(400, 'Vui lòng điền mã sinh viên hoặc tên đăng nhập / mã giảng viên.');
  if (!checkRateLimit(`${getClientIp(req)}:${username.toUpperCase()}`)) {
    throw new HttpError(429, 'Bạn đã gửi quá nhiều yêu cầu khôi phục mật khẩu. Vui lòng thử lại sau 10 phút.');
  }

  let account: Doc | null = null;
  if (role === 'STUDENT') {
    account = await findStudentById(db, username);
    if (!account) throw new HttpError(404, 'Không tìm thấy tài khoản sinh viên này trong cơ sở dữ liệu!');
  } else {
    const { teacher, byIdHint } = await findLecturerByUsername(db, username);
    account = teacher || byIdHint;
    if (!account) throw new HttpError(404, 'Không tìm thấy tài khoản giảng viên này trên hệ thống!');
  }

  const email = resolveRecoveryEmail(account);
  if (!email || !EMAIL_RE.test(email) || isSchoolEmail(email)) {
    throw new HttpError(
      400,
      'Tài khoản này chưa đăng ký Gmail khôi phục mật khẩu hợp lệ. Vui lòng cập nhật Gmail khôi phục trong hồ sơ cá nhân hoặc liên hệ Phòng đào tạo.'
    );
  }

  const smtpHost = (process.env.SMTP_HOST || 'smtp.gmail.com').trim();
  const smtpPort = Number(process.env.SMTP_PORT || 465);
  const smtpUser = (process.env.SMTP_USER || '').trim();
  const rawPass = process.env.SMTP_PASS || '';
  const smtpPass = smtpHost.toLowerCase().includes('gmail') ? rawPass.replace(/\s+/g, '') : rawPass.trim();
  const smtpFrom = (process.env.SMTP_FROM || smtpUser).trim();
  if (!smtpUser || !smtpPass) {
    throw new HttpError(
      503,
      'Hệ thống chưa cấu hình tài khoản Gmail gửi thư (SMTP_USER / SMTP_PASS). Vui lòng liên hệ quản trị viên.',
      'SMTP_NOT_CONFIGURED'
    );
  }

  const accountId = String(account.id);
  const accountName = String(account.name || accountId);
  const password = String(account.password || DEFAULT_USER_PASSWORD);
  const roleLabel = role === 'STUDENT' ? 'Sinh viên' : 'Giảng viên';
  const mailOptions = {
    from: `"eHPUni Attendance Portal" <${smtpFrom}>`,
    to: email,
    subject: `[eHPUni] Khôi phục mật khẩu tài khoản ${accountId}`,
    text: [
      `Xin chào ${accountName},`,
      '',
      `Hệ thống eHPUni đã nhận được yêu cầu khôi phục mật khẩu cho tài khoản ${roleLabel} (${accountId}).`,
      '',
      `Mật khẩu hiện tại của bạn là: ${password}`,
      '',
      'Vui lòng đăng nhập và đổi mật khẩu mới để đảm bảo an toàn tài khoản.',
    ].join('\n'),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; background: #ffffff;">
        <div style="background: #1e3a8a; color: #ffffff; padding: 20px 24px;">
          <h2 style="margin: 0; font-size: 16px;">TRƯỜNG ĐẠI HỌC HẢI PHÒNG — eHPUni</h2>
          <p style="margin: 4px 0 0; font-size: 12px; color: #bfdbfe;">Thông báo khôi phục mật khẩu tài khoản</p>
        </div>
        <div style="padding: 24px; color: #1e293b; font-size: 14px; line-height: 1.6;">
          <p style="margin-top: 0;">Xin chào <strong>${escapeHtml(accountName)}</strong>,</p>
          <p>Hệ thống đã nhận yêu cầu xem lại mật khẩu cho tài khoản <strong>${roleLabel}</strong> mã số <strong>${escapeHtml(accountId)}</strong>.</p>
          <div style="margin: 18px 0; padding: 14px 18px; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 10px;">
            <div style="font-size: 12px; color: #64748b; text-transform: uppercase; font-weight: bold;">Mật khẩu tài khoản hiện tại</div>
            <div style="margin-top: 6px; font-family: monospace; font-size: 18px; font-weight: bold; color: #0f172a;">${escapeHtml(password)}</div>
          </div>
          <p style="font-size: 12px; color: #64748b; margin-bottom: 0;">Vì lý do bảo mật, bạn nên đăng nhập và thay đổi mật khẩu nếu phát hiện truy cập bất thường.</p>
        </div>
      </div>`,
  };

  if (process.env.EHPUNI_MEMORY_DB === '1' && process.env.EHPUNI_FAKE_MAIL === '1') {
    return { ok: true, maskedEmail: maskEmail(email), accountId };
  }

  const createMailer = (port: number, secure: boolean) =>
    nodemailer.createTransport({
      host: smtpHost,
      port,
      secure,
      requireTLS: !secure,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
      auth: { user: smtpUser, pass: smtpPass },
    });
  try {
    try {
      await createMailer(smtpPort, smtpPort === 465).sendMail(mailOptions);
    } catch (primaryErr: any) {
      const code = primaryErr?.code || '';
      if (!(smtpPort === 465 && ['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'ECONNREFUSED'].includes(code))) throw primaryErr;
      await createMailer(587, false).sendMail(mailOptions);
    }
  } catch (err: any) {
    console.error('[forgot-password] Send email failed:', err?.code || 'UNKNOWN', err?.responseCode || '');
    if (err?.code === 'EAUTH' || err?.responseCode === 535 || err?.responseCode === 534) {
      throw new HttpError(502, 'Xác thực Gmail SMTP thất bại. Vui lòng kiểm tra lại SMTP_USER và App Password.', 'SMTP_AUTH_FAILED');
    }
    throw new HttpError(502, 'Không thể gửi email tới Gmail vào lúc này. Vui lòng thử lại sau.', 'SMTP_SEND_FAILED');
  }
  return { ok: true, maskedEmail: maskEmail(email), accountId };
}

// =====================================================================
// Bộ định tuyến
// =====================================================================
function parseBody(raw: unknown): Doc {
  if (raw && typeof raw === 'object' && !Buffer.isBuffer(raw)) return raw as Doc;
  const text = Buffer.isBuffer(raw) ? raw.toString('utf8') : typeof raw === 'string' ? raw : '';
  if (!text) return {};
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function resolveRoute(req: any): string {
  const q = req.query?.path;
  const fromQuery = Array.isArray(q) ? q.join('/') : typeof q === 'string' ? q : '';
  if (fromQuery) return fromQuery.replace(/^\/+|\/+$/g, '');
  const url = String(req.originalUrl || req.url || '');
  const pathname = url.split('?')[0];
  return pathname.replace(/^\/?api\/?/, '').replace(/^router\/?/, '').replace(/^\/+|\/+$/g, '');
}

function getQueryParam(req: any, name: string): string {
  if (req.query && typeof req.query[name] === 'string') return req.query[name];
  try {
    return new URL(String(req.originalUrl || req.url || ''), 'http://localhost').searchParams.get(name) || '';
  } catch {
    return '';
  }
}

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');
  const route = resolveRoute(req);
  const method = String(req.method || 'GET').toUpperCase();
  try {
    const body = method === 'POST' ? parseBody(req.body) : {};

    if (route === 'health') {
      return res.status(200).json({ ok: true, firebaseConfigured: Boolean(process.env.FIREBASE_SERVICE_ACCOUNT) || process.env.EHPUNI_MEMORY_DB === '1' });
    }
    if (method !== 'POST' && method !== 'GET') throw new HttpError(405, 'Method Not Allowed');

    const db = await getDb();

    if (route === 'auth/login' && method === 'POST') return res.status(200).json(await handleLogin(db, body));
    if (route === 'auth/forgot-password' && method === 'POST') return res.status(200).json(await handleForgotPassword(db, req, body));

    const actor = await requireActor(db, req);
    if (route === 'auth/me') return res.status(200).json({ ok: true, role: actor.session.role, id: actor.session.id });
    if (route === 'data' && method === 'GET') return res.status(200).json(await handleData(db, actor, getQueryParam(req, 'since')));
    if (route === 'data/save' && method === 'POST') return res.status(200).json(await handleSave(db, actor, body));
    if (route === 'data/delete' && method === 'POST') return res.status(200).json(await handleDelete(db, actor, body));
    if (route === 'auth/change-password' && method === 'POST') return res.status(200).json(await handleChangePassword(db, actor, body));
    if (route === 'faces/register' && method === 'POST') return res.status(200).json(await handleFaceRegister(db, actor, body));
    if (route === 'faces/verify' && method === 'POST') return res.status(200).json(await handleFaceVerify(db, actor, body));
    if (route === 'faces/delete' && method === 'POST') return res.status(200).json(await handleFaceDelete(db, actor, body));
    if (route === 'faces/stats') return res.status(200).json(await handleFaceStats(db, actor));
    if (route === 'admin/import' && method === 'POST') return res.status(200).json(await handleAdminImport(db, actor, body));
    if (route === 'admin/reset-password' && method === 'POST') return res.status(200).json(await handleAdminResetPassword(db, actor, body));

    throw new HttpError(404, `Không tìm thấy API: /api/${route}`);
  } catch (err: any) {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ ok: false, message: err.message, code: err.code });
    }
    console.error('[api/router] Unexpected error:', err);
    return res.status(500).json({ ok: false, message: 'Máy chủ gặp lỗi khi xử lý yêu cầu. Vui lòng thử lại sau.', code: 'SERVER_ERROR' });
  }
}
