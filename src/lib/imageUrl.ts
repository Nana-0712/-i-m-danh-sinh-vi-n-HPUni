/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

const DANGEROUS_SCHEME_RE = /^\s*(javascript|vbscript|data:text\/html):/i;
const SAFE_PROTOCOL_RE = /^(https?:\/\/|data:image\/|\/uploads\/|blob:)/i;

/**
 * Trích xuất Google Drive File ID nếu là URL Google Drive/lh3.
 */
export function extractGoogleDriveFileId(raw?: string | null): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const lh3Match = trimmed.match(/lh3\.googleusercontent\.com\/d\/([a-zA-Z0-9_-]+)/i);
  if (lh3Match?.[1]) return lh3Match[1];
  const driveFileMatch = trimmed.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i);
  if (driveFileMatch?.[1]) return driveFileMatch[1];
  const driveIdMatch = trimmed.match(/drive\.google\.com\/(?:open|uc|thumbnail)\?(?:[^#]*&)?id=([a-zA-Z0-9_-]+)/i);
  if (driveIdMatch?.[1]) return driveIdMatch[1];
  return '';
}

/**
 * Nén ảnh thẻ tải lên từ máy thành data URL JPEG <= 1900 ký tự
 * để tương thích giới hạn 2000 ký tự của Firestore và hiển thị sắc nét ở khung ảnh thẻ.
 */
export async function compressAvatarFileToDataUrl(file: File, maxLength = 1900): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Không thể đọc tệp ảnh đã chọn.'));
      image.src = objectUrl;
    });

    const sizes = [120, 96, 80, 64, 52];
    const qualities = [0.75, 0.6, 0.45, 0.35, 0.25];
    let lastDataUrl = '';

    for (const size of sizes) {
      const ratio = Math.min(1, size / Math.max(img.width, img.height, 1));
      const w = Math.max(32, Math.round(img.width * ratio));
      const h = Math.max(32, Math.round(img.height * ratio));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);

      for (const q of qualities) {
        const dataUrl = canvas.toDataURL('image/jpeg', q);
        lastDataUrl = dataUrl;
        if (dataUrl.length <= maxLength) {
          return dataUrl;
        }
      }
    }

    if (lastDataUrl.length <= maxLength) return lastDataUrl;
    throw new Error('Ảnh quá lớn để lưu trữ trực tiếp. Vui lòng chọn ảnh nhỏ hơn hoặc dán URL ảnh.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Chuẩn hóa đường dẫn ảnh thẻ từ nhiều nguồn (link trực tiếp, Google Drive share link, Dropbox...)
 * để hiển thị ổn định trong thẻ <img>.
 */
export function normalizeAvatarUrl(raw?: string | null): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (DANGEROUS_SCHEME_RE.test(trimmed)) return '';

  let url = trimmed;

  // Nếu người dùng dán domain thiếu giao thức (vd: i.imgur.com/abc.jpg)
  if (!SAFE_PROTOCOL_RE.test(url) && !url.startsWith('/') && /^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(url)) {
    url = `https://${url}`;
  }

  // Chuyển Google Drive share link -> link ảnh hiển thị trực tiếp
  const driveId = extractGoogleDriveFileId(url);
  if (driveId) {
    return `https://lh3.googleusercontent.com/d/${driveId}`;
  }

  // Chuyển Dropbox ?dl=0 -> ?raw=1
  if (/dropbox\.com\//i.test(url)) {
    if (/([?&])dl=0(&|$)/i.test(url)) {
      url = url.replace(/([?&])dl=0(&|$)/i, '$1raw=1$2');
    } else if (!/[?&]raw=1/i.test(url)) {
      url += (url.includes('?') ? '&' : '?') + 'raw=1';
    }
  }

  return SAFE_PROTOCOL_RE.test(url) ? url : '';
}
