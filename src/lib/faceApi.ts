/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Client API goi toi Python Face Server (FastAPI + face_recognition +
 * OpenCV) chay tai backend/. Thay the hoan toan MediaPipe (truoc day chay
 * tren trinh duyet) - moi viec phan tich khuon mat THAT (phat hien, trich
 * embedding 128-D, do goc quay dau) deu duoc xu ly o Python backend.
 */

const FACE_SERVER_BASE = import.meta.env.VITE_FACE_SERVER_URL || '';

export interface RegisterFaceResponse {
  ok: boolean;
  imagePath?: string;
  imagePaths?: string[];
  sampleCount?: number;
  registeredAt?: string;
  detail?: string; // FastAPI tra loi qua key "detail" khi co HTTPException
}

export interface LivenessCheckResponse {
  ok: boolean;
  faceDetected: boolean;
  faceCount: number;
  yawDeg: number;
  pitchDeg: number;
  detail?: string;
}

export interface VerifyFaceResponse {
  ok: boolean;
  passed?: boolean;
  similarityPercent?: number;
  threshold?: number;
  reason?: string;
  imagePath?: string;
  detail?: string;
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${FACE_SERVER_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return { ok: false, ...data } as T;
  }
  return { ok: true, ...data } as T;
}

/**
 * Dang ky Face ID bang NHIEU anh mau (mac dinh 5 anh: nhin thang/trai/
 * phai/len/thang lan 2) de tang do on dinh so khop sau nay - thay cho
 * viec chi dung 1 anh duy nhat truoc day.
 */
export function registerFace(params: {
  studentId: string;
  studentName: string;
  imageDataUrls: string[];
}): Promise<RegisterFaceResponse> {
  return postJson<RegisterFaceResponse>('/api/faces/register', params);
}

/**
 * Goi lien tuc (~2-3 lan/giay) trong luc dang quet camera de lay goc quay
 * dau THAT (do bang OpenCV solvePnP o backend Python) va biet co dang
 * thay khuon mat trong khung hinh khong - dung de dieu khien tien trinh
 * kiem tra thuc the (nhin thang -> trai -> phai -> ngang len).
 */
export function checkLiveness(imageDataUrl: string): Promise<LivenessCheckResponse> {
  return postJson<LivenessCheckResponse>('/api/faces/liveness-check', { imageDataUrl });
}

export function verifyFace(params: {
  studentId: string;
  classSectionId: string;
  imageDataUrl: string;
}): Promise<VerifyFaceResponse> {
  return postJson<VerifyFaceResponse>('/api/faces/verify', params);
}

export async function deleteFace(studentId: string): Promise<{ ok: boolean }> {
  const res = await fetch(`${FACE_SERVER_BASE}/api/faces/${encodeURIComponent(studentId)}`, {
    method: 'DELETE',
  });
  return res.json().catch(() => ({ ok: false }));
}

export interface FaceStatsLogEntry {
  studentId: string;
  classSectionId?: string;
  timestamp: string;
  similarityPercent: number;
  passed: boolean;
  reason?: string | null;
  imagePath?: string;
}

export interface FaceStatsResponse {
  ok: boolean;
  totalAttempts: number;
  successCount: number;
  failCount: number;
  logs: FaceStatsLogEntry[];
}

export async function fetchFaceStats(): Promise<FaceStatsResponse | null> {
  try {
    const res = await fetch(`${FACE_SERVER_BASE}/api/faces/stats`);
    if (!res.ok) return null;
    const data = await res.json();
    if (!data || !data.ok) return null;
    return data as FaceStatsResponse;
  } catch {
    return null;
  }
}

/** Quy doi duong dan anh tuong doi (/uploads/...) do server tra ve thanh URL day du. */
export function resolveFaceImageUrl(imagePath: string | undefined): string | undefined {
  if (!imagePath) return undefined;
  if (imagePath.startsWith('http')) return imagePath;
  return `${FACE_SERVER_BASE}${imagePath}`;
}
