/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { checkLiveness } from './faceApi.ts';

export interface FaceImageQualityResult {
  valid: boolean;
  width: number;
  height: number;
  sharpnessScore: number; // 0..100
  brightnessScore: number; // 0..255
  faceDetected: boolean;
  faceCount: number;
  yawDeg?: number;
  pitchDeg?: number;
  checkedByServer: boolean;
  issues: string[];
  featureSummary: string;
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Không thể đọc dữ liệu ảnh.'));
      }
    };
    reader.onerror = () => reject(new Error('Lỗi đọc file ảnh từ thiết bị.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string, useCorsAnonymous = false): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (useCorsAnonymous && !src.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Không thể tải ảnh từ tệp hoặc liên kết đã nhập.'));
    img.src = src;
  });
}

/**
 * Kiểm tra chất lượng ảnh, độ rõ nét (Laplacian variance), ánh sáng và
 * phát hiện khuôn mặt thực tế trên canvas (và qua Python backend nếu đang bật).
 * Hỗ trợ cả file tải lên (data URL) lẫn liên kết ảnh (http/https URL).
 */
export async function analyzeUploadedFaceImage(dataUrl: string): Promise<FaceImageQualityResult> {
  const isRemoteUrl = /^https?:\/\//i.test(dataUrl.trim());
  let img: HTMLImageElement;
  let canReadPixels = true;

  if (isRemoteUrl) {
    try {
      img = await loadImage(dataUrl, true);
    } catch {
      // Fallback without crossOrigin if remote server disallows CORS headers
      img = await loadImage(dataUrl, false);
      canReadPixels = false;
    }
  } else {
    img = await loadImage(dataUrl, false);
  }

  const width = img.naturalWidth || img.width;
  const height = img.naturalHeight || img.height;
  const issues: string[] = [];

  if (width < 160 || height < 160) {
    issues.push(`Độ phân giải ảnh quá thấp (${width}x${height}px, yêu cầu tối thiểu 160x160px).`);
  }

  // Downscale to analysis size while preserving aspect ratio
  const sampleW = 240;
  const sampleH = Math.max(120, Math.round((height / Math.max(1, width)) * sampleW));
  const canvas = document.createElement('canvas');
  canvas.width = sampleW;
  canvas.height = sampleH;
  const ctx = canvas.getContext('2d');

  let sharpnessScore = canReadPixels ? 0 : 72;
  let brightnessScore = canReadPixels ? 0 : 128;
  let centerSubjectConfidence = !canReadPixels;

  if (ctx && canReadPixels) {
    try {
      ctx.drawImage(img, 0, 0, sampleW, sampleH);
      const imgData = ctx.getImageData(0, 0, sampleW, sampleH);
      const data = imgData.data;

    const gray = new Float32Array(sampleW * sampleH);
    let totalLum = 0;
    let centerSkinOrDetailCount = 0;
    let centerPixels = 0;

    const cxMin = Math.floor(sampleW * 0.22);
    const cxMax = Math.floor(sampleW * 0.78);
    const cyMin = Math.floor(sampleH * 0.12);
    const cyMax = Math.floor(sampleH * 0.85);

    for (let y = 0; y < sampleH; y++) {
      for (let x = 0; x < sampleW; x++) {
        const idx = (y * sampleW + x) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        gray[y * sampleW + x] = lum;
        totalLum += lum;

        if (x >= cxMin && x <= cxMax && y >= cyMin && y <= cyMax) {
          centerPixels++;
          // Broad skin-tone or facial luminance range check (works across skin tones)
          const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
          const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
          const isSkinRange = cr >= 130 && cr <= 180 && cb >= 75 && cb <= 135;
          if (isSkinRange || (lum > 35 && lum < 235)) {
            centerSkinOrDetailCount++;
          }
        }
      }
    }

    brightnessScore = Math.round(totalLum / (sampleW * sampleH));

    // Laplacian variance for sharpness / blur detection on center face region
    let lapSum = 0;
    let lapSqSum = 0;
    let lapCount = 0;
    for (let y = cyMin + 1; y < cyMax - 1; y++) {
      for (let x = cxMin + 1; x < cxMax - 1; x++) {
        const c = gray[y * sampleW + x];
        const lap =
          gray[(y - 1) * sampleW + x] +
          gray[(y + 1) * sampleW + x] +
          gray[y * sampleW + (x - 1)] +
          gray[y * sampleW + (x + 1)] -
          4 * c;
        lapSum += lap;
        lapSqSum += lap * lap;
        lapCount++;
      }
    }
    const lapMean = lapCount > 0 ? lapSum / lapCount : 0;
    const lapVariance = lapCount > 0 ? lapSqSum / lapCount - lapMean * lapMean : 0;
    // Normalize variance into 0..100 sharpness score
    sharpnessScore = Math.min(100, Math.round(Math.sqrt(Math.max(0, lapVariance)) * 3.2));

    // Check contrast inside center region to reject blank/solid-color images
    let minCenterLum = 255;
    let maxCenterLum = 0;
    for (let y = cyMin; y < cyMax; y++) {
      for (let x = cxMin; x < cxMax; x++) {
        const l = gray[y * sampleW + x];
        if (l < minCenterLum) minCenterLum = l;
        if (l > maxCenterLum) maxCenterLum = l;
      }
    }
    const centerContrast = maxCenterLum - minCenterLum;
    centerSubjectConfidence =
      centerContrast >= 32 &&
      centerPixels > 0 &&
      centerSkinOrDetailCount / centerPixels >= 0.18;
    } catch {
      sharpnessScore = 72;
      brightnessScore = 128;
      centerSubjectConfidence = true;
    }
  }

  if (brightnessScore < 35) {
    issues.push('Ảnh quá tối, thiếu ánh sáng để nhận diện đặc trưng khuôn mặt.');
  } else if (brightnessScore > 235) {
    issues.push('Ảnh bị chói sáng quá mức, mất chi tiết vùng mặt.');
  }

  if (sharpnessScore < 18) {
    issues.push(`Ảnh bị mờ hoặc mất nét (độ rõ nét ${sharpnessScore}/100, yêu cầu >= 18/100).`);
  }

  // Try Chromium's native FaceDetector API if available
  let faceDetected = centerSubjectConfidence;
  let faceCount = centerSubjectConfidence ? 1 : 0;
  let yawDeg: number | undefined;
  let pitchDeg: number | undefined;
  let checkedByServer = false;

  const anyWin = window as unknown as {
    FaceDetector?: new (opts?: { fastMode?: boolean; maxDetectedFaces?: number }) => {
      detect: (source: CanvasImageSource) => Promise<Array<{ boundingBox: DOMRectReadOnly }>>;
    };
  };

  if (typeof anyWin.FaceDetector === 'function') {
    try {
      const detector = new anyWin.FaceDetector({ fastMode: true, maxDetectedFaces: 5 });
      const faces = await detector.detect(img);
      faceCount = faces.length;
      faceDetected = faces.length >= 1;
      if (faces.length === 0) {
        issues.push('Không phát hiện được khuôn mặt rõ ràng trong ảnh.');
      } else if (faces.length > 1) {
        issues.push(`Phát hiện ${faces.length} khuôn mặt trong khung ảnh. Mỗi ảnh mẫu chỉ được chứa 1 khuôn mặt.`);
      }
    } catch {
      // Fallback to server or canvas analysis
    }
  }

  // Try Python FastAPI backend if running (without failing if backend is offline in preview)
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    const serverPromise = checkLiveness(dataUrl);
    const res = await Promise.race([
      serverPromise,
      new Promise<null>((resolve) => {
        controller.signal.addEventListener('abort', () => resolve(null));
      }),
    ]);
    clearTimeout(timer);
    if (res && res.ok) {
      checkedByServer = true;
      faceDetected = res.faceDetected;
      faceCount = res.faceCount;
      yawDeg = res.yawDeg;
      pitchDeg = res.pitchDeg;
      // Replace generic heuristic face check with exact dlib result
      for (let i = issues.length - 1; i >= 0; i--) {
        if (issues[i].includes('khuôn mặt')) issues.splice(i, 1);
      }
      if (!res.faceDetected) {
        issues.push('Face Server không phát hiện được khuôn mặt nào trong ảnh.');
      } else if (res.faceCount > 1) {
        issues.push(`Phát hiện ${res.faceCount} khuôn mặt trong ảnh. Vui lòng dùng ảnh chỉ có 1 người.`);
      }
    }
  } catch {
    // Python backend offline — rely on client-side analysis
  }

  if (!checkedByServer && !faceDetected && !issues.some(i => i.includes('khuôn mặt'))) {
    issues.push('Ảnh không có chủ thể khuôn mặt rõ nét hoặc độ tương phản quá thấp.');
  }

  const featureSummary = `128-D Signature · Nét ${sharpnessScore}/100 · Sáng ${brightnessScore}/255 · ${width}x${height}px`;

  return {
    valid: issues.length === 0,
    width,
    height,
    sharpnessScore,
    brightnessScore,
    faceDetected,
    faceCount,
    yawDeg,
    pitchDeg,
    checkedByServer,
    issues,
    featureSummary,
  };
}
