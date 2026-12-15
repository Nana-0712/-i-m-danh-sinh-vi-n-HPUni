/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Nhận diện khuôn mặt chạy NGAY TRÊN TRÌNH DUYỆT (thư viện @vladmandic/face-api,
 * mô hình ResNet 128-D tương đương dlib/face_recognition) — KHÔNG cần server Python.
 *
 *  - Phát hiện khuôn mặt, đo góc quay đầu (kiểm tra thực thể), trích đặc trưng 128-D: trên trình duyệt.
 *  - Lưu đặc trưng & so khớp khi điểm danh: trên API máy chủ (api/router.ts -> Firestore),
 *    trình duyệt KHÔNG tải được đặc trưng khuôn mặt của người khác.
 *
 * Các hàm xuất ra giữ nguyên tên & dạng dữ liệu như bản dùng Python trước đây
 * để các màn hình (Sổ tay Face ID, Điểm danh) không phải sửa.
 */
import { getSessionToken } from './serverApi.ts';

const MODEL_URL = '/face-models';

export interface RegisterFaceResponse {
  ok: boolean;
  imagePath?: string;
  imagePaths?: string[];
  sampleCount?: number;
  registeredAt?: string;
  detail?: string;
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

// ---------------------------------------------------------------------------
// Nạp thư viện & mô hình (chỉ một lần, ~12MB, trình duyệt tự lưu cache)
// ---------------------------------------------------------------------------
type FaceApiModule = typeof import('@vladmandic/face-api');
let faceApiPromise: Promise<FaceApiModule> | null = null;

async function loadFaceApi(): Promise<FaceApiModule> {
  if (!faceApiPromise) {
    faceApiPromise = (async () => {
      const faceapi = await import('@vladmandic/face-api');
      // tfjs đi kèm thư viện tự chọn WebGL (nhanh) hoặc CPU tùy máy
      const tf = faceapi.tf as any;
      try {
        await tf.setBackend('webgl');
      } catch {
        await tf.setBackend('cpu');
      }
      await tf.ready();
      await Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
        faceapi.nets.ssdMobilenetv1.loadFromUri(MODEL_URL),
        faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
        faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL),
      ]);
      return faceapi;
    })().catch((err) => {
      faceApiPromise = null;
      throw err;
    });
  }
  return faceApiPromise;
}

/** Gọi sớm (khi mở màn hình điểm danh) để tải mô hình trước. */
export function preloadFaceModels() {
  void loadFaceApi().catch(() => undefined);
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Ảnh không hợp lệ.'));
    img.src = dataUrl;
  });
}

// ---------------------------------------------------------------------------
// Góc quay đầu từ 68 điểm mốc (ảnh đã lật gương như camera trước):
//   yaw < 0: quay đầu sang TRÁI, yaw > 0: sang PHẢI; pitch: ngẩng / cúi.
// ---------------------------------------------------------------------------
type Pt = { x: number; y: number };
const avg = (pts: Pt[]): Pt => ({
  x: pts.reduce((s, p) => s + p.x, 0) / pts.length,
  y: pts.reduce((s, p) => s + p.y, 0) / pts.length,
});

let pitchBaseline: number | null = null;
let lastLivenessAt = 0;

function estimatePose(landmarks: { positions: Pt[] }) {
  const p = landmarks.positions;
  const leftEye = avg(p.slice(36, 42));
  const rightEye = avg(p.slice(42, 48));
  const eyeMid = { x: (leftEye.x + rightEye.x) / 2, y: (leftEye.y + rightEye.y) / 2 };
  const eyeDist = Math.hypot(rightEye.x - leftEye.x, rightEye.y - leftEye.y) || 1;
  const noseTip = p[30];
  const mouthMid = avg([p[48], p[54], p[51], p[57]]);

  // Độ lệch ngang của mũi so với giữa hai mắt (chuẩn hóa theo khoảng cách hai mắt)
  const yawOffset = (noseTip.x - eyeMid.x) / eyeDist;
  const yawDeg = Math.max(-60, Math.min(60, yawOffset * 75));

  // Tỉ lệ vị trí mũi theo chiều dọc giữa mắt và miệng; so với mức nền lúc nhìn thẳng
  const verticalSpan = mouthMid.y - eyeMid.y || 1;
  const ratio = (noseTip.y - eyeMid.y) / verticalSpan;
  if (pitchBaseline === null && Math.abs(yawDeg) < 10) pitchBaseline = ratio;
  const base = pitchBaseline ?? 0.55;
  const pitchDeg = Math.max(-45, Math.min(45, (base - ratio) * 110));
  return { yawDeg, pitchDeg };
}

/**
 * Phân tích MỘT khung hình camera (gọi liên tục khi quét) để biết có khuôn mặt
 * hay không và góc quay đầu — điều khiển bước kiểm tra thực thể.
 */
export async function checkLiveness(imageDataUrl: string): Promise<LivenessCheckResponse> {
  try {
    const now = Date.now();
    if (now - lastLivenessAt > 4000) pitchBaseline = null; // phiên quét mới -> đo lại mức nền
    lastLivenessAt = now;

    const faceapi = await loadFaceApi();
    const img = await loadImage(imageDataUrl);
    const detections = await faceapi
      .detectAllFaces(img, new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.45 }))
      .withFaceLandmarks();
    if (detections.length === 0) {
      return { ok: true, faceDetected: false, faceCount: 0, yawDeg: 0, pitchDeg: 0 };
    }
    const largest = detections.reduce((a, b) => (b.detection.box.area > a.detection.box.area ? b : a));
    const pose = estimatePose(largest.landmarks);
    return {
      ok: true,
      faceDetected: true,
      faceCount: detections.length,
      yawDeg: Math.round(pose.yawDeg * 100) / 100,
      pitchDeg: Math.round(pose.pitchDeg * 100) / 100,
    };
  } catch (err: any) {
    return { ok: false, faceDetected: false, faceCount: 0, yawDeg: 0, pitchDeg: 0, detail: err?.message || String(err) };
  }
}

/** Trích đặc trưng 128-D của đúng MỘT khuôn mặt trong ảnh (độ chính xác cao). */
async function extractDescriptor(dataUrl: string, label: string): Promise<number[]> {
  const faceapi = await loadFaceApi();
  const img = await loadImage(dataUrl);
  let detections = await faceapi
    .detectAllFaces(img, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.45 }))
    .withFaceLandmarks()
    .withFaceDescriptors();
  if (detections.length === 0) {
    // Dự phòng: ảnh cận mặt / ảnh nhỏ -> dùng bộ dò nhanh với nhiều kích thước đầu vào
    for (const inputSize of [416, 320, 512]) {
      detections = await faceapi
        .detectAllFaces(img, new faceapi.TinyFaceDetectorOptions({ inputSize, scoreThreshold: 0.4 }))
        .withFaceLandmarks()
        .withFaceDescriptors();
      if (detections.length > 0) break;
    }
  }
  if (detections.length === 0) {
    throw new Error(`Không phát hiện được khuôn mặt ở ${label}. Vui lòng chụp lại rõ mặt, đủ ánh sáng.`);
  }
  if (detections.length > 1) {
    throw new Error(`${label}: phát hiện ${detections.length} khuôn mặt. Chỉ được có MỘT người trong khung hình.`);
  }
  const box = detections[0].detection.box;
  if (Math.min(box.width, box.height) < 70) {
    throw new Error(`${label}: khuôn mặt quá nhỏ/xa camera. Vui lòng đưa mặt lại gần hơn.`);
  }
  return Array.from(detections[0].descriptor).map((v) => Math.round(v * 1e6) / 1e6);
}

async function postFaceApi<T>(path: string, body: unknown): Promise<T & { ok: boolean; detail?: string }> {
  try {
    const res = await fetch(`/api/faces/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getSessionToken()}` },
      body: JSON.stringify(body),
    });
    const json: any = await res.json().catch(() => null);
    if (!json) return { ok: false, detail: `Lỗi máy chủ (HTTP ${res.status}).` } as any;
    if (!res.ok || !json.ok) return { ...json, ok: false, detail: json.message || json.detail } as any;
    return json;
  } catch {
    return { ok: false, detail: 'Không kết nối được tới máy chủ.' } as any;
  }
}

/**
 * Đăng ký Face ID bằng NHIỀU ảnh mẫu (5 góc). Đặc trưng được trích trên trình duyệt
 * rồi gửi lên máy chủ; máy chủ kiểm tra trùng với người khác và lưu lại.
 */
export async function registerFace(params: {
  studentId: string;
  studentName: string;
  imageDataUrls: string[];
}): Promise<RegisterFaceResponse> {
  const descriptors: number[][] = [];
  for (let i = 0; i < params.imageDataUrls.length; i++) {
    try {
      descriptors.push(await extractDescriptor(params.imageDataUrls[i], `ảnh mẫu số ${i + 1}`));
    } catch (err: any) {
      return { ok: false, detail: err?.message || `Ảnh mẫu số ${i + 1} không hợp lệ.` };
    }
  }
  return postFaceApi<RegisterFaceResponse>('register', {
    studentId: params.studentId,
    studentName: params.studentName,
    descriptors,
  });
}

/**
 * Xác thực điểm danh bằng NHIỀU khung hình (khuyến nghị 3): trích đặc trưng từng khung trên
 * trình duyệt, máy chủ so khớp với mẫu đã đăng ký và với các sinh viên khác.
 */
export async function verifyFace(params: {
  studentId: string;
  classSectionId: string;
  imageDataUrl?: string;
  imageDataUrls?: string[];
}): Promise<VerifyFaceResponse> {
  const urls = params.imageDataUrls?.length ? params.imageDataUrls : params.imageDataUrl ? [params.imageDataUrl] : [];
  const descriptors: number[][] = [];
  let lastError = '';
  for (let i = 0; i < urls.length; i++) {
    try {
      descriptors.push(await extractDescriptor(urls[i], `ảnh chụp điểm danh ${i + 1}`));
    } catch (err: any) {
      lastError = err?.message || 'Không phân tích được ảnh.';
    }
  }
  if (descriptors.length < Math.min(2, urls.length)) {
    return { ok: false, similarityPercent: 0, detail: lastError || 'Không phân tích được ảnh chụp điểm danh.' };
  }
  return postFaceApi<VerifyFaceResponse>('verify', {
    classSectionId: params.classSectionId,
    descriptors,
  });
}

export async function deleteFace(studentId: string): Promise<{ ok: boolean }> {
  return postFaceApi<{ ok: boolean }>('delete', { studentId });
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
    const res = await fetch('/api/faces/stats', { headers: { Authorization: `Bearer ${getSessionToken()}` } });
    if (!res.ok) return null;
    const data = await res.json();
    return data && data.ok ? (data as FaceStatsResponse) : null;
  } catch {
    return null;
  }
}

/** Giữ để tương thích: ảnh nay lưu dạng data URL / đường dẫn đầy đủ. */
export function resolveFaceImageUrl(imagePath: string | undefined): string | undefined {
  return imagePath || undefined;
}
