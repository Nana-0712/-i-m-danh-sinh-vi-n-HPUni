/**
 * Validation limits synchronized verbatim with firebase-blueprint.json & firestore.rules.
 */

import { normalizeAvatarUrl } from './imageUrl.ts';

export const DOC_ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

export const FIELD_LIMITS = {
  id: 128,
  code: 32,
  cohort: 32,
  phone: 32,
  dateShort: 32,
  timestamp: 64,
  email: 200,
  username: 120,
  shortName: 160,
  courseName: 200,
  className: 220,
  description: 500,
  reason: 500,
  address: 300,
  locationPart: 100,
  streetDetail: 200,
  url: 2000,
  scheduleString: 400,
  semester: 120,
  academicYear: 64,
  password: 128,
  degree: 80,
  status: 60,
  roleTitle: 120,
  maxMajors: 40,
  maxScopeDepartments: 50,
  maxTeachersPerClass: 20,
  maxLessonSessions: 60,
  maxEnrolledClasses: 100,
  maxFaceHistory: 30,
  maxPermissions: 20,
} as const;

export function toFirestoreDocId(rawId: string): string {
  const normalized = String(rawId || '')
    .trim()
    .replace(/\./g, '_dot_')
    .replace(/[^a-zA-Z0-9_-]/g, '_');
  const safe = normalized.length > 0 ? normalized : `doc_${Date.now()}`;
  return safe.slice(0, FIELD_LIMITS.id);
}

export function clampStr(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.slice(0, maxLen);
}

export function clampOptionalStr(val: unknown, maxLen: number): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.slice(0, maxLen);
  return trimmed;
}

export function sanitizeImageUrlForFirestore(val: unknown): string | undefined {
  if (typeof val !== 'string' || !val.trim()) return undefined;
  const trimmed = val.trim();
  if (trimmed.length > FIELD_LIMITS.url) {
    // Do not store oversized base64 blobs inside Firestore documents (1MB limit)
    return undefined;
  }
  const normalized = normalizeAvatarUrl(trimmed);
  if (!normalized || normalized.length > FIELD_LIMITS.url) {
    return undefined;
  }
  return normalized;
}

export function stripUndefinedDeep<T>(input: T): T {
  if (Array.isArray(input)) {
    return input
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (input && typeof input === 'object' && !(input instanceof Date)) {
    // Preserve Firestore FieldValue sentinels (like serverTimestamp())
    const proto = Object.getPrototypeOf(input);
    if (proto !== Object.prototype && proto !== null) {
      return input;
    }
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
      if (value !== undefined) {
        result[key] = stripUndefinedDeep(value);
      }
    }
    return result as T;
  }
  return input;
}
