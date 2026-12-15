/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Trang chuyển dữ liệu một lần: Firestore project cũ (AI Studio) -> project Firebase mới.
 * Đọc bằng Firebase SDK phía trình duyệt (Gmail chủ), ghi qua API máy chủ /api/admin/import.
 */
import { signInWithPopup } from 'firebase/auth';
import { collection, getDocs } from 'firebase/firestore';
import { auth, db, googleProvider, AUTHORIZED_FIREBASE_OWNER_EMAIL } from './firebase.ts';
import { getSessionToken, loginRequest } from './lib/serverApi.ts';

const COLLECTIONS = [
  'departments',
  'adminClasses',
  'courses',
  'rooms',
  'teachers',
  'subAdmins',
  'students',
  'classes',
  'attendanceRecords',
  'academicResults',
  'faceRecognitionLogs',
] as const;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const logEl = $('log');
let googleReady = false;
let serverReady = false;

function log(line: string) {
  if (logEl.textContent === 'Nhật ký sẽ hiện ở đây...') logEl.textContent = '';
  logEl.textContent += `${line}\n`;
  logEl.scrollTop = logEl.scrollHeight;
}

function setStatus(id: string, text: string, ok: boolean) {
  const el = $(id);
  el.textContent = text;
  el.className = `status ${ok ? 'ok' : 'err'}`;
}

function refreshButtons() {
  ($('btnMigrate') as HTMLButtonElement).disabled = !(googleReady && serverReady);
}

/** Chuyển Timestamp của Firestore thành chuỗi ISO, bỏ trường kiểm toán. */
function toPlain(value: any): any {
  if (value === null || value === undefined) return value;
  if (typeof value?.toDate === 'function') return value.toDate().toISOString();
  if (Array.isArray(value)) return value.map(toPlain);
  if (typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      if (k === 'syncedAt' || k === 'updatedByUid') continue;
      out[k] = toPlain(v);
    }
    return out;
  }
  return value;
}

$('btnGoogle').addEventListener('click', async () => {
  try {
    const cred = await signInWithPopup(auth, googleProvider);
    if ((cred.user.email || '').toLowerCase() !== AUTHORIZED_FIREBASE_OWNER_EMAIL) {
      setStatus('googleStatus', `Gmail ${cred.user.email} không phải Gmail chủ của project cũ.`, false);
      return;
    }
    googleReady = true;
    setStatus('googleStatus', `Đã đăng nhập: ${cred.user.email}`, true);
  } catch (err: any) {
    setStatus('googleStatus', `Đăng nhập Google thất bại: ${err?.code || err?.message || err}`, false);
  }
  refreshButtons();
});

$('btnAdmin').addEventListener('click', async () => {
  const user = ($('adminUser') as HTMLInputElement).value.trim();
  const pass = ($('adminPass') as HTMLInputElement).value;
  const res = await loginRequest('OFFICER', user, pass);
  if (!res.ok || res.data?.id !== 'ADMIN_CB01') {
    serverReady = false;
    setStatus('adminStatus', res.message || 'Cần đăng nhập bằng tài khoản quản trị viên GỐC.', false);
  } else {
    serverReady = true;
    setStatus('adminStatus', 'Đã đăng nhập máy chủ (quản trị viên gốc).', true);
  }
  refreshButtons();
});

async function postImport(col: string, docs: any[], overwrite: boolean) {
  const res = await fetch('/api/admin/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getSessionToken()}` },
    body: JSON.stringify({ collection: col, docs, overwrite }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.ok) throw new Error(json.message || `HTTP ${res.status}`);
  return json as { written: number; skipped: number };
}

$('btnMigrate').addEventListener('click', async () => {
  const btn = $('btnMigrate') as HTMLButtonElement;
  btn.disabled = true;
  const overwrite = ($('chkOverwrite') as HTMLInputElement).checked;
  let total = 0;
  let failed = 0;
  log(`=== Bắt đầu chuyển dữ liệu (${new Date().toLocaleString('vi-VN')}) ===`);
  for (const col of COLLECTIONS) {
    try {
      const snap = await getDocs(collection(db, col));
      const docs = snap.docs.map((d) => toPlain(d.data())).filter((d) => d && d.id);
      log(`• ${col}: đọc được ${docs.length} bản ghi`);
      // Chia lô theo số lượng (≤ 100) và dung lượng (≤ ~2MB) để không vượt giới hạn máy chủ
      let batch: any[] = [];
      let batchBytes = 0;
      const flush = async () => {
        if (batch.length === 0) return;
        const r = await postImport(col, batch, overwrite);
        total += r.written;
        log(`    → ghi ${r.written}, bỏ qua ${r.skipped}`);
        batch = [];
        batchBytes = 0;
      };
      for (const d of docs) {
        const size = JSON.stringify(d).length;
        if (batch.length >= 100 || batchBytes + size > 2_000_000) await flush();
        batch.push(d);
        batchBytes += size;
      }
      await flush();
    } catch (err: any) {
      failed += 1;
      log(`  ✗ ${col}: LỖI — ${err?.code || err?.message || err}`);
    }
  }
  log(`=== Hoàn tất: đã ghi ${total} bản ghi, ${failed} bảng bị lỗi ===`);
  setStatus(
    'migrateStatus',
    failed === 0 ? `Chuyển xong ${total} bản ghi. Bạn có thể mở web và đăng nhập bình thường.` : `Có ${failed} bảng bị lỗi, xem nhật ký bên dưới.`,
    failed === 0
  );
  btn.disabled = false;
});
