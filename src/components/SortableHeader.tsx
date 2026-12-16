/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Tiêu đề cột bấm để sắp xếp (kiểu "MSV ⇅"):
 *  - Cột chưa được chọn: biểu tượng ⇅ mờ.
 *  - Bấm lần 1: tăng dần (↑), bấm lần nữa: giảm dần (↓), cứ thế đổi chiều.
 */

import React from 'react';
import { ArrowUpDown, ArrowUp, ArrowDown } from 'lucide-react';
import type { PersonSortMode } from '../lib/sorting.ts';

type SortField = 'ID' | 'NAME';

interface SortableHeaderProps {
  label: React.ReactNode;
  field: SortField;
  mode: PersonSortMode;
  onChange: (mode: PersonSortMode) => void;
  className?: string;
}

export default function SortableHeader({ label, field, mode, onChange, className = '' }: SortableHeaderProps) {
  const active = mode.startsWith(field + '_');
  const asc = mode === `${field}_ASC`;
  const next: PersonSortMode = active && asc ? `${field}_DESC` : `${field}_ASC`;
  const title =
    field === 'NAME'
      ? active && asc
        ? 'Đang xếp họ tên A → Z (bấm để đổi Z → A)'
        : active
        ? 'Đang xếp họ tên Z → A (bấm để đổi A → Z)'
        : 'Sắp xếp theo họ tên'
      : active && asc
      ? 'Đang xếp mã thấp → cao (bấm để đổi cao → thấp)'
      : active
      ? 'Đang xếp mã cao → thấp (bấm để đổi thấp → cao)'
      : 'Sắp xếp theo mã';
  const Icon = !active ? ArrowUpDown : asc ? ArrowUp : ArrowDown;

  return (
    <th className={className} aria-sort={active ? (asc ? 'ascending' : 'descending') : 'none'}>
      <button
        type="button"
        onClick={() => onChange(next)}
        title={title}
        className={`inline-flex items-center gap-1 cursor-pointer select-none hover:text-slate-900 transition-colors ${
          active ? 'text-slate-900' : ''
        }`}
      >
        <span>{label}</span>
        <Icon className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-slate-700' : 'text-slate-400'}`} />
      </button>
    </th>
  );
}
