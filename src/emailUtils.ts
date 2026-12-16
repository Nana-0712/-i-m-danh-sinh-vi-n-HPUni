/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { stripTeacherTitlePrefix } from './accountLock.ts';
import type { Department, Student, Teacher } from '../types.ts';

export const SCHOOL_EMAIL_DOMAIN = 'hpuni.edu.vn';
const LEGACY_SCHOOL_EMAIL_DOMAINS = ['dhhp.edu.vn'];

export const STUDENT_ID_LENGTH = 12;
export const TEACHER_ID_LENGTH = 4;

const EMAIL_FORMAT_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmailFormat(email?: string): boolean {
  const clean = (email || '').trim();
  return Boolean(clean && EMAIL_FORMAT_REGEX.test(clean));
}

export function isSchoolEmail(email?: string): boolean {
  const clean = (email || '').trim().toLowerCase();
  return (
    clean.endsWith(`@${SCHOOL_EMAIL_DOMAIN}`) ||
    LEGACY_SCHOOL_EMAIL_DOMAINS.some((domain) => clean.endsWith(`@${domain}`))
  );
}

export function isCurrentSchoolEmail(email?: string): boolean {
  const clean = (email || '').trim().toLowerCase();
  return clean.endsWith(`@${SCHOOL_EMAIL_DOMAIN}`);
}

function normalizeAsciiWords(rawText: string): string[] {
  return (rawText || '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .map((part) => part.replace(/[^a-z0-9]/g, ''))
    .filter(Boolean);
}

export function toAsciiSlugFromName(rawName: string): string {
  const stripped = stripTeacherTitlePrefix(rawName || '');
  return normalizeAsciiWords(stripped).join('');
}

/**
 * Tạo phần tên email theo quy tắc: <tên><chữ cái đầu họ và tên đệm>
 * Ví dụ: "Nguyễn Khánh Linh" -> "linhnk" -> "linhnk@hpuni.edu.vn"
 */
export function toSchoolEmailLocalFromName(rawName: string): string {
  const stripped = stripTeacherTitlePrefix(rawName || '');
  const words = normalizeAsciiWords(stripped);
  if (words.length === 0) return '';
  if (words.length === 1) return words[0];
  const givenName = words[words.length - 1];
  const initials = words
    .slice(0, -1)
    .map((w) => w[0])
    .join('');
  return `${givenName}${initials}`;
}

export function generateSchoolEmailFromName(rawName: string): string {
  const local = toSchoolEmailLocalFromName(rawName);
  return local ? `${local}@${SCHOOL_EMAIL_DOMAIN}` : '';
}

export function generateUniqueSchoolEmail(
  rawName: string,
  existingEmails: Array<string | undefined>,
  excludeEmail?: string
): string {
  const local = toSchoolEmailLocalFromName(rawName);
  if (!local) return '';
  const excludeNorm = (excludeEmail || '').trim().toLowerCase();
  const taken = new Set(
    existingEmails
      .map((e) => (e || '').trim().toLowerCase())
      .filter((e) => Boolean(e) && e !== excludeNorm)
  );

  let candidate = `${local}@${SCHOOL_EMAIL_DOMAIN}`;
  let suffix = 2;
  while (taken.has(candidate)) {
    candidate = `${local}${suffix}@${SCHOOL_EMAIL_DOMAIN}`;
    suffix += 1;
  }
  return candidate;
}

export function resolveRecoveryEmail(person: { email?: string; recoveryEmail?: string }): string {
  const rec = (person.recoveryEmail || '').trim();
  if (rec) return rec;
  const mail = (person.email || '').trim();
  if (mail && !isSchoolEmail(mail)) return mail;
  return '';
}

export function resolveSchoolEmail(person: {
  id?: string;
  name?: string;
  email?: string;
}): string {
  const current = (person.email || '').trim().toLowerCase();
  const idLocal = (person.id || '').trim().toLowerCase();
  const targetLocal = toSchoolEmailLocalFromName(person.name || '');
  const legacyFullSlug = toAsciiSlugFromName(person.name || '');

  if (current && current.endsWith(`@${SCHOOL_EMAIL_DOMAIN}`)) {
    const currentLocal = current.slice(0, current.indexOf('@'));
    const isLegacyIdSchoolEmail = Boolean(idLocal) && currentLocal === idLocal;
    const legacySlugMatch =
      legacyFullSlug && legacyFullSlug !== targetLocal
        ? currentLocal.match(new RegExp(`^${legacyFullSlug}(\\d*)$`))
        : null;

    if (!isLegacyIdSchoolEmail && !legacySlugMatch) {
      return current;
    }
    if (legacySlugMatch && targetLocal) {
      const suffix = legacySlugMatch[1] || '';
      return `${targetLocal}${suffix}@${SCHOOL_EMAIL_DOMAIN}`;
    }
  }

  const fromName = generateSchoolEmailFromName(person.name || '');
  return fromName || current;
}

export function resolveDepartmentSlug(
  departmentName?: string,
  departments?: Department[]
): string {
  // Phần khoa của tên đăng nhập lấy theo TÊN khoa (chữ cái đầu mỗi từ), không phụ thuộc mã khoa.
  // VD: "Công nghệ thông tin" -> "cntt", "Kinh tế" -> "kt"
  void departments;
  const cleanDept = (departmentName || '').trim();
  if (!cleanDept) return '';

  const words = normalizeAsciiWords(cleanDept);
  if (words.length === 0) return '';
  if (words.length === 1) return words[0];
  return words.map((w) => w[0]).join('');
}

/**
 * Tạo tên đăng nhập giảng viên theo quy tắc: <họ tên không dấu liền nhau>_<mã khoa>
 * Ví dụ: "Nguyễn Khánh Linh", khoa "Công nghệ thông tin" (CNTT) -> "nguyenkhanhlinh_cntt"
 */
export function generateTeacherUsername(
  rawName: string,
  departmentName?: string,
  departments?: Department[]
): string {
  const nameSlug = toAsciiSlugFromName(rawName);
  if (!nameSlug) return '';
  const deptSlug = resolveDepartmentSlug(departmentName, departments);
  return deptSlug ? `${nameSlug}_${deptSlug}` : nameSlug;
}

export function generateUniqueTeacherUsername(
  rawName: string,
  departmentName: string | undefined,
  departments: Department[] | undefined,
  existingUsernames: Array<string | undefined>,
  excludeUsername?: string
): string {
  const nameSlug = toAsciiSlugFromName(rawName);
  if (!nameSlug) return '';
  const deptSlug = resolveDepartmentSlug(departmentName, departments);
  const excludeNorm = (excludeUsername || '').trim().toLowerCase();
  const taken = new Set(
    existingUsernames
      .map((u) => (u || '').trim().toLowerCase())
      .filter((u) => Boolean(u) && u !== excludeNorm)
  );

  const formatCandidate = (suffix?: number) => {
    const namePart = suffix ? `${nameSlug}${suffix}` : nameSlug;
    return deptSlug ? `${namePart}_${deptSlug}` : namePart;
  };

  let candidate = formatCandidate();
  let suffix = 2;
  while (taken.has(candidate)) {
    candidate = formatCandidate(suffix);
    suffix += 1;
  }
  return candidate;
}

/**
 * Tên đăng nhập cũ được sinh tự động theo MÃ khoa (VD "nguyenthimai_2") -> đổi sang dạng theo tên khoa
 * ("nguyenthimai_cntt"). Tên đăng nhập do quản trị viên tự đặt khác dạng này thì giữ nguyên.
 */
export function upgradeLegacyTeacherUsername(
  username: string,
  teacher: Pick<Teacher, 'name' | 'department'>,
  departments?: Department[]
): string {
  const clean = (username || '').trim().toLowerCase();
  const nameSlug = toAsciiSlugFromName(teacher.name || '');
  const deptName = (teacher.department || '').trim();
  if (!clean || !nameSlug || !deptName) return clean;
  const nameDeptSlug = resolveDepartmentSlug(deptName);
  const matched = (departments || []).find((d) => d.name.trim().toLowerCase() === deptName.toLowerCase());
  const codeSlug = matched?.code ? normalizeAsciiWords(matched.code).join('') : '';
  if (!codeSlug || !nameDeptSlug || codeSlug === nameDeptSlug) return clean;
  const m = clean.match(new RegExp(`^${nameSlug}(\\d*)_${codeSlug}$`));
  return m ? `${nameSlug}${m[1]}_${nameDeptSlug}` : clean;
}

export function resolveTeacherUsername(
  teacher: Pick<Teacher, 'id' | 'name' | 'department' | 'username'>,
  departments?: Department[]
): string {
  const explicit = (teacher.username || '').trim().toLowerCase();
  if (explicit) return upgradeLegacyTeacherUsername(explicit, teacher, departments);
  const generated = generateTeacherUsername(teacher.name || '', teacher.department, departments);
  return generated || (teacher.id || '').trim().toLowerCase();
}

export function isValidStudentId(id?: string): boolean {
  return /^\d{12}$/.test((id || '').trim());
}

export function isValidTeacherId(id?: string): boolean {
  return /^\d{4}$/.test((id || '').trim());
}

export function generateUniqueStudentId(existingIds: Array<string | undefined>): string {
  const yearPrefix = String(new Date().getFullYear());
  const taken = new Set(existingIds.map((id) => (id || '').trim()).filter(Boolean));
  let seq = 1;
  for (const raw of taken) {
    if (/^\d{12}$/.test(raw) && raw.startsWith(yearPrefix)) {
      const tail = Number(raw.slice(4));
      if (Number.isFinite(tail) && tail >= seq) {
        seq = tail + 1;
      }
    }
  }
  let candidate = `${yearPrefix}${String(seq).padStart(8, '0')}`;
  while (taken.has(candidate)) {
    seq += 1;
    candidate = `${yearPrefix}${String(seq).padStart(8, '0')}`;
  }
  return candidate;
}

export function generateUniqueTeacherId(existingIds: Array<string | undefined>): string {
  const taken = new Set(existingIds.map((id) => (id || '').trim()).filter(Boolean));
  let num = 1001;
  for (const raw of taken) {
    if (/^\d{4}$/.test(raw)) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed >= num && parsed < 9999) {
        num = parsed + 1;
      }
    }
  }
  let candidate = String(num).padStart(4, '0');
  while (taken.has(candidate)) {
    num = num >= 9999 ? 1 : num + 1;
    candidate = String(num).padStart(4, '0');
  }
  return candidate;
}

export function normalizeStudentProfile(student: Student): Student {
  const recovery = resolveRecoveryEmail(student);
  const schoolEmail = resolveSchoolEmail(student);
  return {
    ...student,
    email: schoolEmail,
    recoveryEmail: recovery || undefined,
  };
}

export function normalizeTeacherProfile(
  teacher: Teacher,
  departments?: Department[]
): Teacher {
  const recovery = resolveRecoveryEmail(teacher);
  const schoolEmail = resolveSchoolEmail(teacher);
  const username = resolveTeacherUsername(teacher, departments) || undefined;
  return {
    ...teacher,
    username,
    email: schoolEmail,
    recoveryEmail: recovery || undefined,
  };
}

/** Che một phần email để hiển thị cho quản trị viên, VD: nguyenvanan@gmail.com -> ng*******n@gmail.com */
export function maskEmail(email?: string): string {
  const clean = (email || '').trim();
  const at = clean.lastIndexOf('@');
  if (at <= 0) return clean;
  const local = clean.slice(0, at);
  const domain = clean.slice(at + 1);
  if (local.length <= 2) return `${local[0]}*@${domain}`;
  const keepStart = local.length <= 4 ? 1 : 2;
  const hidden = Math.max(3, local.length - keepStart - 1);
  return `${local.slice(0, keepStart)}${'*'.repeat(hidden)}${local.slice(-1)}@${domain}`;
}
