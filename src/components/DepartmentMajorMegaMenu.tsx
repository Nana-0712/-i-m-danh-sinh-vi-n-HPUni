/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { ChevronDown, ChevronRight, X, Check } from 'lucide-react';
import { Department } from '../types.ts';

interface DepartmentMajorMegaMenuProps {
  departments: Department[];
  extraDeptNames?: string[];
  extraMajorsByDept?: Record<string, string[]>;
  selectedDept: string;
  selectedMajor: string;
  allValue?: string;
  onChange: (dept: string, major: string) => void;
  placeholder?: string;
  className?: string;
  /** Tùy biến nhãn để dùng menu 2 tầng cho mục khác (VD: trạng thái điểm danh) */
  allParentLabel?: string;
  selectedParentLabel?: (parent: string) => string;
  allChildrenLabel?: (parent: string) => string;
  clearTitle?: string;
  emptyText?: string;
  /** Giữ nguyên thứ tự truyền vào thay vì xếp A-Z */
  keepOrder?: boolean;
}

export default function DepartmentMajorMegaMenu({
  departments,
  extraDeptNames = [],
  extraMajorsByDept = {},
  selectedDept,
  selectedMajor,
  allValue = '',
  onChange,
  placeholder = '-- Tất cả Khoa & Chuyên ngành --',
  className = '',
  allParentLabel = 'Tất cả Khoa',
  selectedParentLabel = (p: string) => `Khoa: ${p}`,
  allChildrenLabel = (p: string) => `Tất cả ngành thuộc ${p}`,
  clearTitle = 'Xóa lọc Khoa & Ngành',
  emptyText = 'Chưa có dữ liệu Khoa.',
  keepOrder = false,
}: DepartmentMajorMegaMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [hoveredDept, setHoveredDept] = useState<string>('');
  const containerRef = useRef<HTMLDivElement>(null);

  const isDeptAll = !selectedDept || selectedDept === allValue;
  const isMajorAll = !selectedMajor || selectedMajor === allValue;

  const deptNames = useMemo(
    () =>
      Array.from(
        new Set([
          ...departments.map((d) => d.name).filter(Boolean),
          ...extraDeptNames.filter(Boolean),
        ])
      ).sort((a, b) => (keepOrder ? 0 : a.localeCompare(b, 'vi'))),
    [departments, extraDeptNames, keepOrder]
  );

  const majorsMap = useMemo(() => {
    const map: Record<string, string[]> = {};
    deptNames.forEach((deptName) => {
      const deptObj = departments.find((d) => d.name === deptName);
      const fromDept = deptObj?.majors || [];
      const fromExtra = extraMajorsByDept[deptName] || [];
      map[deptName] = Array.from(new Set([...fromDept, ...fromExtra].filter(Boolean))).sort((a, b) =>
        keepOrder ? 0 : a.localeCompare(b, 'vi')
      );
    });
    return map;
  }, [deptNames, departments, extraMajorsByDept, keepOrder]);

  // Initially display only the Department list when opened
  useEffect(() => {
    if (isOpen) {
      setHoveredDept('');
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isOpen]);

  const activePreviewMajors = hoveredDept ? majorsMap[hoveredDept] || [] : [];
  const hasRightPanel = Boolean(hoveredDept && activePreviewMajors.length > 0);

  const displayLabel = isDeptAll
    ? placeholder
    : isMajorAll
    ? selectedParentLabel(selectedDept)
    : `${selectedDept} › ${selectedMajor}`;

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <div
        role="button"
        tabIndex={0}
        onClick={() => setIsOpen((prev) => !prev)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setIsOpen((prev) => !prev);
          }
        }}
        className={`w-full px-3 py-2 border rounded-xl text-xs flex items-center justify-between gap-2 cursor-pointer select-none transition-colors ${
          !isDeptAll
            ? 'bg-blue-50/70 border-blue-300 text-slate-900 font-bold'
            : 'bg-white border-slate-200 text-slate-700 font-medium hover:border-slate-300'
        }`}
      >
        <span className="truncate">{displayLabel}</span>
        <div className="flex items-center gap-1 shrink-0">
          {!isDeptAll && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onChange(allValue, allValue);
                setIsOpen(false);
              }}
              title={clearTitle}
              className="p-0.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <ChevronDown
            className={`h-3.5 w-3.5 text-slate-400 transition-transform ${
              isOpen ? 'rotate-180' : ''
            }`}
          />
        </div>
      </div>

      {isOpen && (
        <div className="absolute left-0 top-full mt-1.5 z-50 flex flex-col sm:flex-row items-start gap-2 max-w-[92vw]">
          {/* Cột trái: Danh sách Khoa đào tạo (co gọn đúng số dòng, không thừa khoảng trắng) */}
          <div className="w-64 sm:w-64 max-w-[90vw] h-fit self-start max-h-80 overflow-y-auto bg-white border border-slate-200 rounded-2xl shadow-xl p-1.5 space-y-0.5">
            <button
              type="button"
              onMouseEnter={() => setHoveredDept('')}
              onClick={() => {
                onChange(allValue, allValue);
                setIsOpen(false);
              }}
              className={`w-full text-left px-3 py-2 rounded-xl text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                isDeptAll
                  ? 'bg-slate-900 text-white font-bold'
                  : 'text-slate-700 hover:bg-slate-100 font-medium'
              }`}
            >
              <span>{allParentLabel}</span>
              {isDeptAll && <Check className="h-3.5 w-3.5 shrink-0" />}
            </button>

            {deptNames.map((deptName) => {
              const isSelected = !isDeptAll && selectedDept === deptName;
              const majorsForDept = majorsMap[deptName] || [];
              const majorCount = majorsForDept.length;
              const isPreviewing = hasRightPanel && hoveredDept === deptName;

              return (
                <div
                  key={deptName}
                  onMouseEnter={() => setHoveredDept(majorCount > 0 ? deptName : '')}
                  className={`w-full rounded-xl text-xs flex items-center justify-between gap-1 transition-colors ${
                    isSelected
                      ? 'bg-blue-600 text-white font-bold'
                      : isPreviewing
                      ? 'bg-blue-50 text-blue-800 font-semibold'
                      : 'text-slate-700 hover:bg-slate-100 font-medium'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onChange(deptName, allValue);
                      setIsOpen(false);
                    }}
                    className="flex-1 text-left px-3 py-2 cursor-pointer truncate flex items-center justify-between gap-2"
                    title={keepOrder ? deptName : `Chọn Khoa ${deptName}`}
                  >
                    <span className="truncate">{deptName}</span>
                    {majorCount === 0 && isSelected && <Check className="h-3.5 w-3.5 shrink-0" />}
                  </button>
                  {majorCount > 0 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setHoveredDept((prev) => (prev === deptName ? '' : deptName));
                      }}
                      className={`px-2 py-2 cursor-pointer shrink-0 flex items-center gap-0.5 text-[10px] ${
                        isSelected ? 'text-blue-100 hover:text-white' : 'text-slate-400 hover:text-blue-600'
                      }`}
                      title={keepOrder ? "Xem mục chi tiết" : "Xem chuyên ngành trực thuộc"}
                    >
                      <span>{majorCount}</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              );
            })}

            {deptNames.length === 0 && (
              <div className="px-3 py-6 text-center text-xs text-slate-400">
                {emptyText}
              </div>
            )}
          </div>

          {/* Cột phải: Chỉ xổ ngang khi rê chuột hoặc nhấn vào Khoa có chuyên ngành */}
          {hasRightPanel && (
            <div className="w-64 sm:w-72 max-w-[90vw] h-fit self-start max-h-80 overflow-y-auto bg-white border border-slate-200 rounded-2xl shadow-xl p-1.5 space-y-0.5">
              <button
                type="button"
                onClick={() => {
                  onChange(hoveredDept, allValue);
                  setIsOpen(false);
                }}
                className={`w-full text-left px-3 py-2 rounded-xl text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                  !isDeptAll && selectedDept === hoveredDept && isMajorAll
                    ? 'bg-blue-600 text-white font-bold'
                    : 'text-blue-700 bg-blue-50/60 hover:bg-blue-50 font-semibold'
                }`}
              >
                <span className="truncate">{allChildrenLabel(hoveredDept)}</span>
                {!isDeptAll && selectedDept === hoveredDept && isMajorAll && (
                  <Check className="h-3.5 w-3.5 shrink-0" />
                )}
              </button>

              {activePreviewMajors.map((majorName) => {
                const isMajorSelected =
                  !isDeptAll &&
                  selectedDept === hoveredDept &&
                  !isMajorAll &&
                  selectedMajor === majorName;
                return (
                  <button
                    key={majorName}
                    type="button"
                    onClick={() => {
                      onChange(hoveredDept, majorName);
                      setIsOpen(false);
                    }}
                    className={`w-full text-left px-3 py-2 rounded-xl text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      isMajorSelected
                        ? 'bg-blue-600 text-white font-bold'
                        : 'text-slate-700 hover:bg-slate-100 font-medium'
                    }`}
                  >
                    <span className="truncate">{majorName}</span>
                    {isMajorSelected && <Check className="h-3.5 w-3.5 shrink-0" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
