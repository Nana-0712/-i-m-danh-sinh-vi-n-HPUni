/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import ExcelJS from 'exceljs';

export interface ExcelColumnDef {
  header: string;
  key: string;
  align?: 'left' | 'center' | 'right';
  minWidth?: number;
  maxWidth?: number;
}

export type ExcelCellValue = string | number | boolean | null | undefined;

export interface ExportExcelOptions {
  fileName: string;
  sheetName?: string;
  title: string;
  subtitle?: string;
  columns: ExcelColumnDef[];
  rows: Array<Record<string, ExcelCellValue>>;
}

function getColumnLetter(colNumber: number): string {
  let n = colNumber;
  let letter = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    letter = String.fromCharCode(65 + rem) + letter;
    n = Math.floor((n - 1) / 26);
  }
  return letter;
}

function computeWrappedLines(text: string, colWidth: number): number {
  const clean = text.trim();
  if (!clean) return 1;
  const charCapacity = Math.max(8, Math.floor(colWidth * 0.92) - 2);
  const paragraphs = clean.split(/\r?\n/);
  let totalLines = 0;
  for (const p of paragraphs) {
    const len = p.trim().length;
    totalLines += Math.max(1, Math.ceil(len / charCapacity));
  }
  return Math.max(1, totalLines);
}

function sanitizeSheetName(raw: string): string {
  const cleaned = raw.replace(/[\\/*?:[\]]/g, ' ').trim();
  return (cleaned || 'Du_lieu').slice(0, 31);
}

function sanitizeFileName(raw: string): string {
  const base = raw
    .replace(/\.xlsx$/i, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `${base || 'bao_cao_ehpuni'}.xlsx`;
}

export async function exportTableToExcel(options: ExportExcelOptions): Promise<void> {
  const {
    fileName,
    sheetName = 'Danh sach',
    title,
    subtitle,
    columns,
    rows,
  } = options;

  if (columns.length === 0) return;

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'eHPUni Attendance Portal';
  workbook.created = new Date();

  const worksheet = workbook.addWorksheet(sanitizeSheetName(sheetName), {
    views: [{ state: 'frozen', ySplit: 4 }],
  });

  // 1. Compute optimal column widths from headers + data
  const colWidths = columns.map((col) => {
    const minW = col.minWidth ?? 12;
    const maxW = col.maxWidth ?? 44;
    let longest = Math.max(
      ...col.header.split(/\r?\n/).map((line) => line.length),
      0
    );

    rows.forEach((row) => {
      const rawVal = row[col.key];
      const strVal = rawVal === null || rawVal === undefined ? '' : String(rawVal);
      strVal.split(/\r?\n/).forEach((line) => {
        if (line.length > longest) longest = line.length;
      });
    });

    return Math.min(maxW, Math.max(minW, longest + 4));
  });

  worksheet.columns = columns.map((col, idx) => ({
    key: col.key,
    width: colWidths[idx],
  }));

  const totalWidth = colWidths.reduce((acc, w) => acc + w, 0);
  const lastColLetter = getColumnLetter(columns.length);

  // 2. Title banner row (Row 1)
  const titleRow = worksheet.getRow(1);
  titleRow.getCell(1).value = title;
  worksheet.mergeCells(`A1:${lastColLetter}1`);
  titleRow.getCell(1).font = {
    name: 'Calibri',
    size: 14,
    bold: true,
    color: { argb: 'FF0F172A' },
  };
  titleRow.getCell(1).fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFE2E8F0' },
  };
  titleRow.getCell(1).alignment = {
    horizontal: 'center',
    vertical: 'middle',
    wrapText: true,
  };
  titleRow.getCell(1).border = {
    top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  };
  const titleLines = computeWrappedLines(title, Math.max(24, totalWidth * 0.85));
  titleRow.height = Math.max(32, titleLines * 20 + 10);

  // 3. Subtitle / metadata row (Row 2)
  const defaultSubtitle = `Ngày xuất: ${new Date().toLocaleString('vi-VN')} · Tổng số dòng: ${rows.length}`;
  const subtitleText = subtitle ? `${subtitle} · Ngày xuất: ${new Date().toLocaleString('vi-VN')}` : defaultSubtitle;
  const subRow = worksheet.getRow(2);
  subRow.getCell(1).value = subtitleText;
  worksheet.mergeCells(`A2:${lastColLetter}2`);
  subRow.getCell(1).font = {
    name: 'Calibri',
    size: 10,
    italic: true,
    color: { argb: 'FF475569' },
  };
  subRow.getCell(1).fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFF8FAFC' },
  };
  subRow.getCell(1).alignment = {
    horizontal: 'center',
    vertical: 'middle',
    wrapText: true,
  };
  const subLines = computeWrappedLines(subtitleText, Math.max(24, totalWidth * 0.92));
  subRow.height = Math.max(22, subLines * 15 + 6);

  // 4. Spacer row (Row 3)
  worksheet.getRow(3).height = 8;

  // 5. Header row (Row 4)
  const headerRow = worksheet.getRow(4);
  let maxHeaderLines = 1;
  columns.forEach((col, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = col.header;
    cell.font = {
      name: 'Calibri',
      size: 11,
      bold: true,
      color: { argb: 'FFFFFFFF' },
    };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF1E293B' },
    };
    cell.alignment = {
      horizontal: col.align || 'center',
      vertical: 'middle',
      wrapText: true,
    };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF334155' } },
      left: { style: 'thin', color: { argb: 'FF334155' } },
      right: { style: 'thin', color: { argb: 'FF334155' } },
      bottom: { style: 'medium', color: { argb: 'FF0F172A' } },
    };
    const lines = computeWrappedLines(col.header, colWidths[idx]);
    if (lines > maxHeaderLines) maxHeaderLines = lines;
  });
  headerRow.height = Math.max(26, maxHeaderLines * 16 + 10);

  // 6. Data rows with auto-expanded row height ("tự giãn dòng")
  rows.forEach((rowData, rowIdx) => {
    const excelRow = worksheet.getRow(5 + rowIdx);
    const isEven = rowIdx % 2 === 1;
    let maxRowLines = 1;

    columns.forEach((col, colIdx) => {
      const cell = excelRow.getCell(colIdx + 1);
      const rawVal = rowData[col.key];
      const normalizedVal =
        rawVal === null || rawVal === undefined
          ? ''
          : typeof rawVal === 'boolean'
          ? rawVal
            ? 'Có'
            : 'Không'
          : rawVal;

      cell.value = normalizedVal;
      cell.font = {
        name: 'Calibri',
        size: 10.5,
        color: { argb: 'FF0F172A' },
      };
      if (isEven) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFF8FAFC' },
        };
      }
      cell.alignment = {
        horizontal: col.align || 'left',
        vertical: 'middle',
        wrapText: true,
      };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      };

      const lines = computeWrappedLines(String(normalizedVal), colWidths[colIdx]);
      if (lines > maxRowLines) maxRowLines = lines;
    });

    excelRow.height = Math.max(22, maxRowLines * 15.5 + 8);
  });

  // 7. Write buffer and trigger download
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', sanitizeFileName(fileName));
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
