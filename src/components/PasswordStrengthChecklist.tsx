import React from 'react';
import { Check, X } from 'lucide-react';
import { checkPasswordRules } from '../lib/passwordStrength.ts';

interface PasswordStrengthChecklistProps {
  password: string;
  /** 'dark' cho màn hình kích hoạt (nền tối), 'light' cho trang hồ sơ (nền sáng) */
  variant?: 'dark' | 'light';
}

export default function PasswordStrengthChecklist({ password, variant = 'dark' }: PasswordStrengthChecklistProps) {
  const results = checkPasswordRules(password);
  const passedCount = results.filter((r) => r.passed).length;
  const total = results.length;
  const isDark = variant === 'dark';

  const levelLabel =
    password.length === 0 ? 'Chưa nhập'
    : passedCount === total ? 'Mạnh'
    : passedCount >= 3 ? 'Trung bình'
    : 'Yếu';

  const barColor =
    passedCount === total ? 'bg-emerald-500'
    : passedCount >= 3 ? 'bg-amber-500'
    : 'bg-rose-500';

  const levelColor =
    password.length === 0 ? (isDark ? 'text-slate-500' : 'text-slate-400')
    : passedCount === total ? 'text-emerald-500'
    : passedCount >= 3 ? 'text-amber-500'
    : 'text-rose-500';

  return (
    <div
      className={`mt-2 rounded-xl border p-3 space-y-2 ${
        isDark ? 'bg-slate-900/60 border-slate-800' : 'bg-slate-50 border-slate-200'
      }`}
      aria-live="polite"
    >
      <div className="flex items-center justify-between text-[11px]">
        <span className={`font-bold ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
          Yêu cầu mật khẩu ({passedCount}/{total} đạt)
        </span>
        <span className={`font-extrabold ${levelColor}`}>{levelLabel}</span>
      </div>

      <div className="flex gap-1">
        {results.map((_, i) => (
          <div
            key={i}
            className={`h-1 flex-1 rounded-full transition-colors ${
              i < passedCount ? barColor : isDark ? 'bg-slate-800' : 'bg-slate-200'
            }`}
          />
        ))}
      </div>

      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1">
        {results.map((rule) => (
          <li
            key={rule.id}
            className={`flex items-center gap-1.5 text-[11px] transition-colors ${
              rule.passed
                ? 'text-emerald-500 font-semibold'
                : isDark ? 'text-slate-400' : 'text-slate-500'
            }`}
          >
            <span
              className={`h-4 w-4 shrink-0 rounded-full flex items-center justify-center ${
                rule.passed
                  ? 'bg-emerald-500/15'
                  : isDark ? 'bg-slate-800' : 'bg-slate-200'
              }`}
            >
              {rule.passed ? <Check className="h-3 w-3" /> : <X className="h-3 w-3 opacity-60" />}
            </span>
            {rule.label}
          </li>
        ))}
      </ul>
    </div>
  );
}
