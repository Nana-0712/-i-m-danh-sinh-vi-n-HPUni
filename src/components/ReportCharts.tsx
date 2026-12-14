/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { BarChart3 } from 'lucide-react';

export interface PieSlice {
  label: string;
  value: number;
  color: string;
}

export function PieDonutChart({
  slices,
  centerLabel,
  centerValue,
  emptyMessage,
  compact = false,
}: {
  slices: PieSlice[];
  centerLabel: string;
  centerValue: string;
  emptyMessage: string;
  compact?: boolean;
}) {
  const [hoveredLabel, setHoveredLabel] = useState<string | null>(null);
  const total = slices.reduce((sum, s) => sum + s.value, 0);

  if (total <= 0) {
    return (
      <div
        className={`${
          compact ? 'h-40' : 'h-60'
        } rounded-xl border border-dashed border-slate-200 bg-slate-50/70 flex flex-col items-center justify-center p-5 text-center`}
      >
        <BarChart3 className="h-7 w-7 text-slate-300 mb-2" />
        <p className="text-xs font-semibold text-slate-500">{emptyMessage}</p>
      </div>
    );
  }

  const radius = compact ? 54 : 64;
  const strokeWidth = compact ? 19 : 24;
  const viewBoxSize = compact ? 150 : 180;
  const centerCoord = viewBoxSize / 2;
  const circumference = 2 * Math.PI * radius;
  let cumulativePercent = 0;

  const activeSlice = hoveredLabel ? slices.find((s) => s.label === hoveredLabel) : null;
  const activePct = activeSlice ? Math.round((activeSlice.value / total) * 1000) / 10 : 0;

  return (
    <div className={compact ? 'space-y-2' : 'space-y-3'}>
      <div
        className={`flex flex-col sm:flex-row items-center ${
          compact ? 'justify-between gap-5 py-1' : 'justify-center gap-6 py-2'
        }`}
      >
        <div className={`relative shrink-0 ${compact ? 'w-32 h-32' : 'w-44 h-44'}`}>
          <svg
            viewBox={`0 0 ${viewBoxSize} ${viewBoxSize}`}
            className="w-full h-full -rotate-90"
          >
            {slices.map((slice) => {
              if (slice.value <= 0) return null;
              const fraction = slice.value / total;
              const dashArray = `${fraction * circumference} ${circumference}`;
              const dashOffset = -cumulativePercent * circumference;
              cumulativePercent += fraction;
              const isHovered = hoveredLabel === slice.label;
              return (
                <circle
                  key={slice.label}
                  cx={centerCoord}
                  cy={centerCoord}
                  r={radius}
                  fill="transparent"
                  stroke={slice.color}
                  strokeWidth={isHovered ? strokeWidth + 3 : strokeWidth}
                  strokeDasharray={dashArray}
                  strokeDashoffset={dashOffset}
                  opacity={hoveredLabel && !isHovered ? 0.55 : 1}
                  className="transition-all duration-150 cursor-pointer"
                  onMouseEnter={() => setHoveredLabel(slice.label)}
                  onMouseLeave={() => setHoveredLabel(null)}
                />
              );
            })}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-3">
            <span className="text-[10px] font-semibold text-slate-500 truncate max-w-full">
              {activeSlice ? activeSlice.label : centerLabel}
            </span>
            <span
              className={`${
                compact ? 'text-lg' : 'text-xl'
              } font-extrabold text-slate-900 tabular-nums leading-tight`}
            >
              {activeSlice ? `${activePct}%` : centerValue}
            </span>
            {activeSlice && (
              <span className="text-[10px] font-mono text-slate-500 tabular-nums">
                {activeSlice.value} lượt
              </span>
            )}
          </div>
        </div>

        <div
          className={`w-full ${
            compact
              ? 'flex-1 grid grid-cols-1 gap-1.5 min-w-[200px]'
              : 'sm:w-auto space-y-2 min-w-[220px]'
          }`}
        >
          {slices.map((slice) => {
            const pct = Math.round((slice.value / total) * 1000) / 10;
            const isHovered = hoveredLabel === slice.label;
            return (
              <div
                key={slice.label}
                onMouseEnter={() => setHoveredLabel(slice.label)}
                onMouseLeave={() => setHoveredLabel(null)}
                className={`flex items-center justify-between gap-4 text-xs px-2.5 ${
                  compact ? 'py-1.5 border border-slate-100' : 'py-1.5'
                } rounded-lg transition-colors cursor-pointer ${
                  isHovered ? 'bg-slate-100' : 'hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="h-2.5 w-2.5 rounded-sm shrink-0"
                    style={{ backgroundColor: slice.color }}
                  />
                  <span className="font-semibold text-slate-700 truncate">{slice.label}</span>
                </div>
                <div className="font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                  {slice.value} <span className="text-slate-400 font-normal">({pct}%)</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {!compact && activeSlice && (
        <div className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 flex items-center justify-between gap-2">
          <span className="font-bold flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: activeSlice.color }} />
            {activeSlice.label}
          </span>
          <span className="font-mono font-bold tabular-nums">
            {activeSlice.value} / {total} lượt ({activePct}%)
          </span>
        </div>
      )}
    </div>
  );
}

export interface BarDatum {
  id: string;
  label: string;
  subLabel?: string;
  value: number; // 0..100 for percentages, or count
  countText?: string;
  secondaryText?: string;
  color?: string;
}

export function VerticalBarChart({
  data,
  unit = '%',
  maxValue = 100,
  emptyMessage,
  onBarClick,
}: {
  data: BarDatum[];
  unit?: string;
  maxValue?: number;
  emptyMessage: string;
  onBarClick?: (bar: BarDatum) => void;
}) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  if (data.length === 0) {
    return (
      <div className="h-64 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 flex flex-col items-center justify-center p-6 text-center">
        <BarChart3 className="h-8 w-8 text-slate-300 mb-2" />
        <p className="text-xs font-semibold text-slate-500">{emptyMessage}</p>
      </div>
    );
  }

  const effectiveMax = maxValue > 0 ? maxValue : Math.max(1, ...data.map((d) => d.value));
  const hoveredBar = hoveredId ? data.find((d) => d.id === hoveredId) : null;

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto pb-2">
        <div
          className="h-64 flex items-end gap-4 pt-8 pb-2 px-3 border-b border-slate-200 relative min-w-full"
          style={{ minWidth: `${Math.max(480, data.length * 88)}px` }}
        >
          {/* Horizontal reference gridlines */}
          {[0, 25, 50, 75, 100].map((tick) => (
            <div
              key={tick}
              className="absolute left-0 right-0 border-t border-dashed border-slate-100 pointer-events-none flex items-center"
              style={{ bottom: `calc(${tick}% * 0.78 + 32px)` }}
            >
              <span className="text-[10px] font-mono text-slate-400 bg-white pr-1 -mt-2">
                {Math.round((tick / 100) * effectiveMax)}
                {unit}
              </span>
            </div>
          ))}

          {data.map((bar) => {
            const pctHeight = Math.max(2, Math.min(100, (bar.value / effectiveMax) * 100));
            const isHovered = hoveredId === bar.id;
            return (
              <div
                key={bar.id}
                onMouseEnter={() => setHoveredId(bar.id)}
                onMouseLeave={() => setHoveredId(null)}
                onClick={() => onBarClick?.(bar)}
                className={`flex-1 min-w-[68px] max-w-[120px] h-full flex flex-col items-center justify-end relative z-10 ${
                  onBarClick ? 'cursor-pointer' : ''
                }`}
              >
                <div className="text-[11px] font-mono font-bold text-slate-800 mb-1 tabular-nums">
                  {bar.value}
                  {unit}
                </div>
                <div className="w-full flex items-end justify-center h-[78%]">
                  <div
                    className="w-10 sm:w-12 rounded-t-lg transition-all duration-200"
                    style={{
                      height: `${pctHeight}%`,
                      backgroundColor: bar.color || '#10b981',
                      opacity: hoveredId && !isHovered ? 0.65 : 1,
                    }}
                    title={`${bar.label}: ${bar.value}${unit}${bar.countText ? ` · ${bar.countText}` : ''}${
                      bar.secondaryText ? ` (${bar.secondaryText})` : ''
                    }`}
                  />
                </div>
                <div className="mt-2 text-center w-full h-8 flex flex-col justify-start">
                  <div className="text-[11px] font-bold text-slate-700 truncate px-1" title={bar.label}>
                    {bar.label}
                  </div>
                  {bar.subLabel && (
                    <div className="text-[10px] text-slate-400 truncate px-1" title={bar.subLabel}>
                      {bar.subLabel}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {hoveredBar && (
        <div className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="font-bold text-slate-900">{hoveredBar.label}</span>
            {hoveredBar.subLabel && <span className="text-slate-500"> · {hoveredBar.subLabel}</span>}
          </div>
          <div className="font-mono font-bold text-slate-900 tabular-nums">
            {hoveredBar.value}
            {unit}
            {hoveredBar.countText ? ` · ${hoveredBar.countText}` : ''}
            {hoveredBar.secondaryText ? ` · ${hoveredBar.secondaryText}` : ''}
          </div>
        </div>
      )}
    </div>
  );
}

export interface TrendPoint {
  key: string;
  label: string;
  presentRate: number;
  lateRate: number;
  absentRate: number;
  presentCount: number;
  lateCount: number;
  absentCount: number;
  totalCount: number;
}

export function TrendLineChart({
  points,
  emptyMessage,
}: {
  points: TrendPoint[];
  emptyMessage: string;
}) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  if (points.length === 0) {
    return (
      <div className="h-64 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 flex flex-col items-center justify-center p-6 text-center">
        <BarChart3 className="h-8 w-8 text-slate-300 mb-2" />
        <p className="text-xs font-semibold text-slate-500">{emptyMessage}</p>
      </div>
    );
  }

  const width = 680;
  const height = 240;
  const padLeft = 44;
  const padRight = 24;
  const padTop = 20;
  const padBottom = 38;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;

  const getX = (idx: number) => {
    if (points.length === 1) return padLeft + innerW / 2;
    return padLeft + (idx / (points.length - 1)) * innerW;
  };
  const getY = (val: number) => padTop + innerH - (Math.max(0, Math.min(100, val)) / 100) * innerH;

  const presentPath = points
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(1)} ${getY(pt.presentRate).toFixed(1)}`)
    .join(' ');
  const latePath = points
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(1)} ${getY(pt.lateRate).toFixed(1)}`)
    .join(' ');
  const absentPath = points
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(1)} ${getY(pt.absentRate).toFixed(1)}`)
    .join(' ');

  const hovered = activeIndex !== null ? points[activeIndex] : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
            Có mặt (%)
          </span>
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
            Đi muộn (%)
          </span>
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
            <span className="h-2.5 w-2.5 rounded-full bg-red-500" />
            Vắng mặt (%)
          </span>
        </div>
        {hovered && (
          <div className="font-mono text-slate-700 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-lg tabular-nums">
            <strong>{hovered.label}</strong> ({hovered.totalCount} lượt): Có mặt{' '}
            <span className="text-emerald-700 font-bold">
              {hovered.presentCount} ({hovered.presentRate}%)
            </span>{' '}
            · Đi muộn{' '}
            <span className="text-amber-700 font-bold">
              {hovered.lateCount} ({hovered.lateRate}%)
            </span>{' '}
            · Vắng{' '}
            <span className="text-red-600 font-bold">
              {hovered.absentCount} ({hovered.absentRate}%)
            </span>
          </div>
        )}
      </div>

      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full min-w-[520px] h-60">
          {[0, 25, 50, 75, 100].map((tick) => {
            const y = getY(tick);
            return (
              <g key={tick}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke="#e2e8f0"
                  strokeDasharray="4 4"
                />
                <text x={padLeft - 8} y={y + 4} textAnchor="end" fontSize="10" fill="#64748b">
                  {tick}%
                </text>
              </g>
            );
          })}

          {points.length > 1 && (
            <>
              <path d={presentPath} fill="none" stroke="#10b981" strokeWidth="2.5" />
              <path d={latePath} fill="none" stroke="#f59e0b" strokeWidth="2" />
              <path d={absentPath} fill="none" stroke="#ef4444" strokeWidth="2.5" />
            </>
          )}

          {points.map((pt, idx) => {
            const cx = getX(idx);
            const py = getY(pt.presentRate);
            const ly = getY(pt.lateRate);
            const ay = getY(pt.absentRate);
            return (
              <g
                key={pt.key}
                onMouseEnter={() => setActiveIndex(idx)}
                onMouseLeave={() => setActiveIndex(null)}
                className="cursor-pointer"
              >
                <circle cx={cx} cy={py} r={activeIndex === idx ? 5.5 : 4} fill="#10b981" stroke="#fff" strokeWidth="1.5" />
                <circle cx={cx} cy={ly} r={activeIndex === idx ? 5 : 3.5} fill="#f59e0b" stroke="#fff" strokeWidth="1.5" />
                <circle cx={cx} cy={ay} r={activeIndex === idx ? 5.5 : 4} fill="#ef4444" stroke="#fff" strokeWidth="1.5" />
                <text x={cx} y={height - 12} textAnchor="middle" fontSize="10" fill="#475569">
                  {pt.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
