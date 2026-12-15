/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Kết nối web với API máy chủ eHPUni (api/router.ts).
 * Thay thế việc đọc/ghi Firestore trực tiếp từ trình duyệt (trước đây bắt đăng nhập Gmail chủ).
 */
import type { UserRole } from '../types.ts';

export type ServerCollectionName =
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

const SESSION_KEY = 'ehpuni_session_token';

export interface ApiResult<T = Record<string, unknown>> {
  ok: boolean;
  status: number;
  message?: string;
  code?: string;
  data?: T;
}

export function getSessionToken(): string {
  try {
    return localStorage.getItem(SESSION_KEY) || '';
  } catch {
    return '';
  }
}

export function setSessionToken(token: string) {
  try {
    if (token) localStorage.setItem(SESSION_KEY, token);
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    // bỏ qua khi trình duyệt chặn localStorage
  }
}

type SessionExpiredListener = () => void;
const sessionExpiredListeners = new Set<SessionExpiredListener>();
export function onSessionExpired(listener: SessionExpiredListener) {
  sessionExpiredListeners.add(listener);
  return () => sessionExpiredListeners.delete(listener);
}

let pendingWrites = 0;
export const hasPendingWrites = () => pendingWrites > 0;

async function apiRequest<T = any>(path: string, init: { method?: 'GET' | 'POST'; body?: unknown } = {}): Promise<ApiResult<T>> {
  const token = getSessionToken();
  let response: Response;
  try {
    response = await fetch(`/api/${path}`, {
      method: init.method || 'GET',
      headers: {
        ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      cache: 'no-store',
    });
  } catch {
    return { ok: false, status: 0, message: 'Không kết nối được tới máy chủ. Vui lòng kiểm tra mạng và thử lại.' };
  }
  const json: any = await response.json().catch(() => null);
  if (!json) {
    const hint =
      response.status === 404 || response.status === 405
        ? 'Máy chủ chưa có API (kiểm tra file api/router.ts và vercel.json đã được đưa lên Vercel).'
        : response.status === 504
        ? 'Máy chủ phản hồi quá thời gian.'
        : 'Vui lòng thử lại sau.';
    return { ok: false, status: response.status, message: `Lỗi máy chủ (HTTP ${response.status}). ${hint}` };
  }
  if (response.status === 401 && json.code === 'SESSION_INVALID') {
    sessionExpiredListeners.forEach((l) => l());
  }
  return {
    ok: Boolean(response.ok && json.ok),
    status: response.status,
    message: json.message,
    code: json.code,
    data: json as T,
  };
}

// ---------------- Đăng nhập ----------------
export async function loginRequest(role: UserRole, username: string, password: string) {
  const res = await apiRequest<{ token: string; role: UserRole; id: string; displayName?: string }>('auth/login', {
    method: 'POST',
    body: { role, username, password },
  });
  if (res.ok && res.data?.token) setSessionToken(res.data.token);
  return res;
}

export function logoutRequest() {
  setSessionToken('');
}

export async function forgotPasswordRequest(role: UserRole, username: string) {
  return apiRequest<{ maskedEmail: string; accountId: string }>('auth/forgot-password', {
    method: 'POST',
    body: { role, username },
  });
}

export async function changeOwnPasswordRequest(params: {
  currentPassword?: string;
  newPassword: string;
  recoveryEmail?: string;
}) {
  return apiRequest('auth/change-password', { method: 'POST', body: params });
}

export async function adminResetPasswordRequest(collection: 'students' | 'teachers' | 'subAdmins', id: string) {
  return apiRequest<{ password: string }>('admin/reset-password', { method: 'POST', body: { collection, id } });
}

// ---------------- Dữ liệu ----------------
export interface ServerDataResponse {
  incremental: boolean;
  cursor: number;
  data: Partial<Record<ServerCollectionName, any[]>>;
  deletions: Array<{ collection: ServerCollectionName; id: string }>;
}

export async function fetchServerData(since?: number) {
  return apiRequest<ServerDataResponse>(since ? `data?since=${since}` : 'data');
}

function reportWriteError(res: ApiResult, action: string) {
  if (!res.ok) {
    console.warn(`[eHPUni] ${action} thất bại:`, res.message || res.status);
    if (res.status !== 401) {
      window.dispatchEvent(new CustomEvent('ehpuni:sync-error', { detail: res.message || 'Lưu dữ liệu thất bại.' }));
    }
  }
}

/** Lưu một bản ghi lên máy chủ. previousId dùng khi đổi mã (máy chủ tự chuyển dữ liệu và xóa bản cũ). */
export async function saveEntity<T extends { id: string }>(
  collection: ServerCollectionName,
  entity: T,
  previousId?: string
): Promise<boolean> {
  pendingWrites += 1;
  try {
    const res = await apiRequest('data/save', { method: 'POST', body: { collection, entity, previousId } });
    reportWriteError(res, `Lưu ${collection}/${entity.id}`);
    return res.ok;
  } finally {
    pendingWrites -= 1;
  }
}

export async function deleteEntity(collection: ServerCollectionName, id: string): Promise<boolean> {
  pendingWrites += 1;
  try {
    const res = await apiRequest('data/delete', { method: 'POST', body: { collection, id } });
    reportWriteError(res, `Xóa ${collection}/${id}`);
    return res.ok;
  } finally {
    pendingWrites -= 1;
  }
}
