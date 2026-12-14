/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ClassSection } from '../types.ts';

export interface ParsedSemesterAndYear {
  term: string;
  academicYear: string;
}

export function cleanAcademicYearString(raw?: string): string {
  const cleaned = (raw || '')
    .trim()
    .replace(/^Năm\s*học\s*:?\s*/i, '')
    .replace(/\s*[-–]\s*/g, ' - ')
    .trim();
  return cleaned;
}

/**
 * Tách riêng "Học kỳ" và "Năm học" từ dữ liệu ClassSection (hỗ trợ cả bản ghi cũ lưu gộp
 * dạng "Học kỳ 1 - Năm học 2025 - 2026" và bản ghi mới tách riêng 2 trường).
 */
export function parseSemesterAndYear(
  semester?: string,
  academicYear?: string
): ParsedSemesterAndYear {
  const rawSem = (semester || '').trim();
  const explicitYear = cleanAcademicYearString(academicYear);

  if (explicitYear) {
    const strippedTerm = rawSem
      .replace(/\s*[-–]\s*(?:Năm\s*học\s*)?\d{4}\s*[-–]\s*\d{4}\s*$/i, '')
      .replace(/\s*(?:Năm\s*học\s*)?\d{4}\s*[-–]\s*\d{4}\s*$/i, '')
      .trim();
    return {
      term: strippedTerm || rawSem || 'Học kỳ 1',
      academicYear: explicitYear,
    };
  }

  // Try matching combined string e.g. "Học kỳ 1 - Năm học 2025 - 2026"
  const match = rawSem.match(/^(.*?)\s*[-–]\s*(?:Năm\s*học\s*)?(\d{4}\s*[-–]\s*\d{4})\s*$/i);
  if (match) {
    return {
      term: match[1].trim() || 'Học kỳ 1',
      academicYear: cleanAcademicYearString(match[2]),
    };
  }

  const inlineYearMatch = rawSem.match(/(?:Năm\s*học\s*)(\d{4}\s*[-–]\s*\d{4})/i);
  if (inlineYearMatch) {
    const termPart = rawSem.replace(inlineYearMatch[0], '').replace(/[-–\s]+$/, '').trim();
    return {
      term: termPart || 'Học kỳ 1',
      academicYear: cleanAcademicYearString(inlineYearMatch[1]),
    };
  }

  return {
    term: rawSem,
    academicYear: '',
  };
}

export function formatSemesterAndYearLabel(
  semester?: string,
  academicYear?: string
): string {
  const { term, academicYear: year } = parseSemesterAndYear(semester, academicYear);
  if (term && year) return `${term} - Năm học ${year}`;
  if (term) return term;
  if (year) return `Năm học ${year}`;
  return '';
}

export function getClassSemesterParts(
  cls: Pick<ClassSection, 'semester' | 'academicYear'>
): ParsedSemesterAndYear {
  return parseSemesterAndYear(cls.semester, cls.academicYear);
}
