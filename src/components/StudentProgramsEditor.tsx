/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Khối "Chương trình đào tạo" trong hồ sơ sinh viên:
 *  - Chương trình 1 = Ngành học chính (bắt buộc).
 *  - Có thể thêm Chương trình 2, 3, ... cho sinh viên học thêm ngành.
 * Mỗi chương trình gồm: Khoa đào tạo, Chuyên ngành (nếu có), Khóa, Lớp hành chính (chỉ xem)
 * và Trạng thái học tập riêng. Nếu ngành học chính bị khóa (trừ "Đã tốt nghiệp")
 * thì các chương trình khác bị khóa theo.
 */
import React from 'react';
import { GraduationCap, Plus, Trash2, Lock } from 'lucide-react';
import { StudentAcademicStatus, StudentProgram } from '../types.ts';
import { STUDENT_ACADEMIC_STATUSES, isLockedByPrimaryProgram } from '../lib/accountLock.ts';
import { createEmptyProgram } from '../lib/studentPrograms.ts';

export interface PrimaryProgramState {
  department: string;
  major: string;
  cohort: string;
  classId: string;
  status: StudentAcademicStatus;
  statusReason: string;
}

interface StudentProgramsEditorProps {
  primary: PrimaryProgramState;
  onPrimaryChange: (patch: Partial<PrimaryProgramState>) => void;
  extras: StudentProgram[];
  onExtrasChange: (next: StudentProgram[]) => void;
  deptNames: string[];
  getMajorsForDept: (dept: string) => string[];
  disabled?: boolean;
  /** Bọc trong ô lưới 2 cột của form cha */
  className?: string;
}

const REASON_STATUSES: StudentAcademicStatus[] = ['Bảo lưu', 'Tạm nghỉ', 'Thôi học'];

const inputCls =
  'w-full bg-white border border-slate-200 rounded-xl px-3 py-2 disabled:bg-slate-100 disabled:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500';

function statusColor(status: StudentAcademicStatus, forcedLock: boolean) {
  if (forcedLock || status === 'Bảo lưu' || status === 'Thôi học') return 'text-red-700';
  if (status === 'Đã tốt nghiệp') return 'text-slate-600';
  if (status === 'Tạm nghỉ') return 'text-amber-700';
  return 'text-emerald-700';
}

interface ProgramCardProps {
  key?: string;
  title: string;
  badge?: React.ReactNode;
  department: string;
  major: string;
  cohort: string;
  classId: string;
  status: StudentAcademicStatus;
  statusReason: string;
  lockedByPrimary?: boolean;
  required?: boolean;
  disabled?: boolean;
  deptNames: string[];
  getMajorsForDept: (dept: string) => string[];
  onChange: (patch: {
    department?: string;
    major?: string;
    cohort?: string;
    status?: StudentAcademicStatus;
    statusReason?: string;
  }) => void;
  onRemove?: () => void;
}

function ProgramCard({
  title,
  badge,
  department,
  major,
  cohort,
  classId,
  status,
  statusReason,
  lockedByPrimary,
  required,
  disabled,
  deptNames,
  getMajorsForDept,
  onChange,
  onRemove,
}: ProgramCardProps) {
  const majors = getMajorsForDept(department);
  return (
    <div
      className={`border rounded-2xl p-4 space-y-3 ${
        lockedByPrimary ? 'border-red-200 bg-red-50/30' : 'border-slate-200 bg-slate-50/50'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-extrabold text-slate-800">
          <GraduationCap className="h-4 w-4 text-blue-600" />
          {title}
          {required && <span className="text-[10px] font-bold text-red-600">(bắt buộc)</span>}
          {badge}
        </div>
        {onRemove && !disabled && (
          <button
            type="button"
            onClick={onRemove}
            className="px-2.5 py-1 rounded-lg border border-red-200 bg-white text-red-600 hover:bg-red-600 hover:text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
          >
            <Trash2 className="h-3 w-3" />
            Xóa chương trình
          </button>
        )}
      </div>

      {lockedByPrimary && (
        <div className="text-[11px] font-semibold text-red-700 flex items-center gap-1.5">
          <Lock className="h-3 w-3" />
          Chương trình này đang bị khóa theo trạng thái của ngành học chính.
        </div>
      )}

      {/*
        Bố cục 2 cột:
          Trái : Khoa đào tạo  ->  Khóa | Lớp hành chính
          Phải : Chuyên ngành  ->  Trạng thái học tập (+ lý do)
      */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
        {/* Cột trái */}
        <div className="space-y-3">
          <div className="space-y-1">
            <label className="font-semibold text-slate-600 block">Khoa đào tạo</label>
            <select
              disabled={disabled}
              value={department}
              onChange={(e) => {
                const nextDept = e.target.value;
                const nextMajors = getMajorsForDept(nextDept);
                onChange({ department: nextDept, major: nextMajors.includes(major) ? major : '' });
              }}
              className={inputCls}
            >
              <option value="">-- Chọn Khoa --</option>
              {department && !deptNames.includes(department) && <option value={department}>{department}</option>}
              {deptNames.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] gap-3">
            <div className="space-y-1">
              <label className="font-semibold text-slate-600 block">Khóa</label>
              <input
                type="text"
                disabled={disabled}
                value={cohort}
                onChange={(e) => onChange({ cohort: e.target.value.toUpperCase() })}
                placeholder="VD: K26"
                className={`${inputCls} font-mono uppercase`}
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold text-slate-600 block">Lớp hành chính (Chỉ xem)</label>
              <input
                type="text"
                disabled
                readOnly
                value={classId || 'Chưa phân lớp'}
                title="Lớp hành chính được gán trong mục Quản lý Lớp"
                className={`w-full bg-slate-100 border border-slate-200 rounded-xl px-3 py-2 cursor-not-allowed ${
                  classId ? 'text-slate-700 font-mono' : 'text-slate-400 italic'
                }`}
              />
            </div>
          </div>
        </div>

        {/* Cột phải */}
        <div className="space-y-3">
          {majors.length > 0 && (
            <div className="space-y-1">
              <label className="font-semibold text-slate-600 block">Chuyên ngành</label>
              <select
                disabled={disabled}
                value={major}
                onChange={(e) => onChange({ major: e.target.value })}
                className={inputCls}
              >
                <option value="">-- Chọn chuyên ngành --</option>
                {major && !majors.includes(major) && <option value={major}>{major}</option>}
                {majors.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="space-y-1">
            <label className="font-semibold text-slate-600 block">Trạng thái học tập</label>
            <select
              disabled={disabled}
              value={status}
              onChange={(e) => {
                const next = e.target.value as StudentAcademicStatus;
                onChange({ status: next, ...(REASON_STATUSES.includes(next) ? {} : { statusReason: '' }) });
              }}
              className={`${inputCls} font-semibold ${statusColor(status, Boolean(lockedByPrimary))}`}
            >
              {STUDENT_ACADEMIC_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>
          {REASON_STATUSES.includes(status) && (
            <div className="space-y-1">
              <label className="font-semibold text-slate-600 block">Lý do {status.toLowerCase()} (nếu có)</label>
              <input
                type="text"
                disabled={disabled}
                value={statusReason}
                onChange={(e) => onChange({ statusReason: e.target.value })}
                placeholder="Nhập lý do (không bắt buộc)..."
                className={inputCls}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function StudentProgramsEditor({
  primary,
  onPrimaryChange,
  extras,
  onExtrasChange,
  deptNames,
  getMajorsForDept,
  disabled,
  className = 'sm:col-span-2',
}: StudentProgramsEditorProps) {
  const primaryLocksOthers = isLockedByPrimaryProgram(primary.status);

  return (
    <div className={`space-y-3 ${className}`}>
      <div className="flex items-center justify-between">
        <div className="font-extrabold text-slate-900 text-[13px]">Chương trình đào tạo</div>
        <span className="text-[11px] text-slate-500">
          {1 + extras.length} chương trình · Lớp hành chính được gán ở mục Quản lý Lớp
        </span>
      </div>

      <ProgramCard
        title="Ngành học chính"
        required
        disabled={disabled}
        department={primary.department}
        major={primary.major}
        cohort={primary.cohort}
        classId={primary.classId}
        status={primary.status}
        statusReason={primary.statusReason}
        deptNames={deptNames}
        getMajorsForDept={getMajorsForDept}
        onChange={(patch) =>
          onPrimaryChange({
            ...(patch.department !== undefined ? { department: patch.department } : {}),
            ...(patch.major !== undefined ? { major: patch.major } : {}),
            ...(patch.cohort !== undefined ? { cohort: patch.cohort } : {}),
            ...(patch.status !== undefined ? { status: patch.status } : {}),
            ...(patch.statusReason !== undefined ? { statusReason: patch.statusReason } : {}),
          })
        }
      />

      {extras.map((p, idx) => (
        <ProgramCard
          key={p.id}
          title={`Chương trình ${idx + 2}`}
          badge={
            <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-bold">Học thêm ngành</span>
          }
          disabled={disabled}
          department={p.department}
          major={p.major || ''}
          cohort={p.cohort || ''}
          classId={p.classId || ''}
          status={p.academicStatus || 'Đang học'}
          statusReason={p.academicStatusReason || ''}
          lockedByPrimary={primaryLocksOthers}
          deptNames={deptNames}
          getMajorsForDept={getMajorsForDept}
          onChange={(patch) =>
            onExtrasChange(
              extras.map((x) =>
                x.id === p.id
                  ? {
                      ...x,
                      ...(patch.department !== undefined ? { department: patch.department } : {}),
                      ...(patch.major !== undefined ? { major: patch.major } : {}),
                      ...(patch.cohort !== undefined ? { cohort: patch.cohort } : {}),
                      ...(patch.status !== undefined ? { academicStatus: patch.status } : {}),
                      ...(patch.statusReason !== undefined ? { academicStatusReason: patch.statusReason } : {}),
                    }
                  : x
              )
            )
          }
          onRemove={() => onExtrasChange(extras.filter((x) => x.id !== p.id))}
        />
      ))}

      {!disabled && (
        <button
          type="button"
          onClick={() => onExtrasChange([...extras, createEmptyProgram()])}
          className="w-full py-2.5 border-2 border-dashed border-indigo-200 hover:border-indigo-400 hover:bg-indigo-50/60 text-indigo-700 rounded-2xl font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
        >
          <Plus className="h-3.5 w-3.5" />
          Thêm chương trình thứ {extras.length + 2}
        </button>
      )}
    </div>
  );
}

/** Kiểm tra dữ liệu các chương trình trước khi lưu. Trả về thông báo lỗi hoặc ''. */
export function validatePrograms(
  primary: Pick<PrimaryProgramState, 'department' | 'major'>,
  extras: StudentProgram[],
  getMajorsForDept: (dept: string) => string[]
): string {
  if (!primary.department.trim()) return 'Vui lòng chọn Khoa đào tạo cho ngành học chính.';
  if (getMajorsForDept(primary.department).length > 0 && !primary.major.trim()) {
    return 'Vui lòng chọn chuyên ngành cho ngành học chính.';
  }
  const seen = new Set([`${primary.department.trim()}|${primary.major.trim()}`]);
  for (let i = 0; i < extras.length; i++) {
    const p = extras[i];
    const label = `Chương trình ${i + 2}`;
    if (!p.department.trim()) return `Vui lòng chọn Khoa đào tạo cho ${label}.`;
    if (getMajorsForDept(p.department).length > 0 && !(p.major || '').trim()) {
      return `Vui lòng chọn chuyên ngành cho ${label}.`;
    }
    const key = `${p.department.trim()}|${(p.major || '').trim()}`;
    if (seen.has(key)) return `${label} bị trùng Khoa/Chuyên ngành với một chương trình khác.`;
    seen.add(key);
  }
  return '';
}

/** Chuẩn hóa danh sách chương trình phụ trước khi lưu. */
export function cleanExtraPrograms(extras: StudentProgram[], getMajorsForDept: (dept: string) => string[]) {
  return extras.map((p) => {
    const reasonNeeded = REASON_STATUSES.includes(p.academicStatus || 'Đang học');
    return {
      id: p.id,
      department: p.department.trim(),
      major: getMajorsForDept(p.department).length > 0 ? (p.major || '').trim() : (p.major || '').trim() || undefined,
      cohort: (p.cohort || '').trim().toUpperCase() || undefined,
      classId: (p.classId || '').trim() || undefined,
      academicStatus: p.academicStatus || 'Đang học',
      academicStatusReason: reasonNeeded && (p.academicStatusReason || '').trim() ? (p.academicStatusReason || '').trim() : undefined,
    } as StudentProgram;
  });
}
