/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { LogIn, ShieldAlert, Sparkles, User, Key, Check, AlertCircle, Eye, EyeOff } from 'lucide-react';
import { Student, Teacher, UserRole, SubAdminAccount, Department } from '../types.ts';
import { computeStudentLockState, computeTeacherLockState } from '../lib/accountLock.ts';
import {
  resolveRecoveryEmail,
  isValidEmailFormat,
  isSchoolEmail,
  resolveTeacherUsername,
} from '../lib/emailUtils.ts';

interface LoginScreenProps {
  students: Student[];
  teachers: Teacher[];
  departments?: Department[];
  subAdmins?: SubAdminAccount[];
  onLoginSuccess: (role: UserRole, id: string) => void;
  onEnsureFirebaseAuth?: () => void;
}

export default function LoginScreen({
  students,
  teachers,
  departments = [],
  subAdmins = [],
  onLoginSuccess,
  onEnsureFirebaseAuth,
}: LoginScreenProps) {
  const [role, setRole] = useState<UserRole>('STUDENT');
  const [username, setUsername] = useState(''); 
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Forgot password states
  const [isForgotOpen, setIsForgotOpen] = useState(false);
  const [forgotUsername, setForgotUsername] = useState('');
  const [forgotSuccess, setForgotSuccess] = useState('');
  const [forgotError, setForgotError] = useState('');
  const [forgotRole, setForgotRole] = useState<UserRole>('STUDENT');
  const [isSendingForgot, setIsSendingForgot] = useState(false);

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotError('');
    setForgotSuccess('');

    const cleanForgot = forgotUsername.trim();
    if (!cleanForgot) {
      setForgotError('Vui lòng điền mã sinh viên hoặc tên đăng nhập / mã giảng viên.');
      return;
    }

    const foundAccount =
      forgotRole === 'STUDENT'
        ? students.find(s => s.id.toUpperCase() === cleanForgot.toUpperCase())
        : teachers.find(
            t =>
              resolveTeacherUsername(t, departments).toLowerCase() === cleanForgot.toLowerCase() ||
              t.id.toUpperCase() === cleanForgot.toUpperCase()
          );

    if (!foundAccount) {
      setForgotError(
        forgotRole === 'STUDENT'
          ? 'Không tìm thấy tài khoản sinh viên này trong cơ sở dữ liệu!'
          : 'Không tìm thấy tài khoản giảng viên này trên hệ thống!'
      );
      return;
    }

    const targetEmail = resolveRecoveryEmail(foundAccount);
    if (!targetEmail || !isValidEmailFormat(targetEmail) || isSchoolEmail(targetEmail)) {
      setForgotError(
        'Tài khoản này chưa đăng ký Gmail khôi phục mật khẩu hợp lệ. Vui lòng cập nhật Gmail khôi phục trong hồ sơ cá nhân hoặc liên hệ Phòng đào tạo.'
      );
      return;
    }

    setIsSendingForgot(true);
    try {
      const response = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role: forgotRole,
          accountId: foundAccount.id,
          accountName: foundAccount.name,
          email: targetEmail,
          recoveredPassword: foundAccount.password || 'password',
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) {
        if (data.message) {
          setForgotError(data.message);
          return;
        }
        // Không nhận được JSON từ API gửi mail -> báo rõ mã lỗi để dễ xác định nguyên nhân
        const status = response.status;
        let hint = 'Vui lòng thử lại sau.';
        if (status === 404 || status === 405) {
          hint = 'Máy chủ chưa có API gửi mail (/api/auth/forgot-password). Kiểm tra thư mục api/ đã được đưa lên GitHub/Vercel chưa.';
        } else if (status === 504) {
          hint = 'Máy chủ gửi mail phản hồi quá thời gian (timeout). Xem mục Logs trên Vercel.';
        } else if (status >= 500) {
          hint = 'API gửi mail bị lỗi khi chạy. Xem mục Logs của Function trên Vercel (hoặc terminal khi chạy npm run dev).';
        }
        setForgotError(`Không thể gửi email khôi phục mật khẩu (mã lỗi HTTP ${status}). ${hint}`);
        return;
      }

      setForgotSuccess(
        `Mật khẩu tài khoản (${foundAccount.id}) đã được gửi về Gmail đã đăng ký: ${data.maskedEmail || targetEmail}. Vui lòng kiểm tra hộp thư đến (hoặc mục Spam/Thư rác) để xem mật khẩu.`
      );
    } catch {
      setForgotError(
        'Không kết nối được tới máy chủ gửi email. Vui lòng kiểm tra lại kết nối và thử lại.'
      );
    } finally {
      setIsSendingForgot(false);
    }
  };

  const handleRoleChange = (selectedRole: UserRole) => {
    setRole(selectedRole);
    setErrorMsg('');
    setUsername('');
    setPassword('');
  };

  const handleAutofill = (testId: string) => {
    setUsername(testId);
    setPassword('password');
    setErrorMsg('');
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (!username.trim()) {
      setErrorMsg('Vui lòng nhập mã tài khoản hoặc tên đăng nhập.');
      return;
    }
    if (!password) {
      setErrorMsg('Vui lòng điền mật khẩu.');
      return;
    }

    if (role === 'STUDENT') {
      const foundStudent = students.find(s => s.id.toLowerCase() === username.trim().toLowerCase());
      if (!foundStudent) {
        setErrorMsg('Không tìm thấy mã sinh viên này trong cơ sở dữ liệu.');
        return;
      }
      const studentLock = computeStudentLockState(foundStudent);
      if (studentLock.isLocked) {
        setErrorMsg(
          studentLock.statusAutoLocked && !studentLock.lockedManually
            ? `Tài khoản sinh viên đang bị KHÓA do trạng thái hồ sơ "${studentLock.academicStatus}". Vui lòng liên hệ Phòng đào tạo!`
            : 'Tài khoản sinh viên này hiện tại đang bị KHÓA. Vui lòng liên hệ Phòng đào tạo để làm việc!'
        );
        return;
      }
      if (password !== (foundStudent.password || 'password')) {
        setErrorMsg('Mật khẩu sinh viên chưa chính xác.');
        return;
      }
      setSuccessMsg(`Xin chào sinh viên: ${foundStudent.name}!`);
      setTimeout(() => {
        onLoginSuccess('STUDENT', foundStudent.id);
      }, 700);

    } else if (role === 'LECTURER') {
      const cleanLecturerUser = username.trim().toLowerCase();
      const foundTeacher = teachers.find(
        t => resolveTeacherUsername(t, departments).toLowerCase() === cleanLecturerUser
      );
      if (!foundTeacher) {
        const matchedById = teachers.find(t => t.id.toLowerCase() === cleanLecturerUser);
        setErrorMsg(
          matchedById
            ? `Vui lòng đăng nhập bằng tên đăng nhập giảng viên (${resolveTeacherUsername(matchedById, departments)}) thay cho mã giảng viên.`
            : 'Không tìm thấy tên đăng nhập giảng viên này trong hệ thống.'
        );
        return;
      }
      const teacherLock = computeTeacherLockState(foundTeacher);
      if (teacherLock.isLocked) {
        setErrorMsg(
          teacherLock.statusAutoLocked && !teacherLock.lockedManually
            ? `Tài khoản giảng viên đang bị KHÓA do trạng thái công tác "${teacherLock.workStatus}". Vui lòng liên hệ Phòng đào tạo!`
            : 'Tài khoản giảng viên này hiện tại đang bị KHÓA. Vui lòng liên hệ ban lãnh đạo Khoa hoặc Phòng đào tạo!'
        );
        return;
      }
      if (password !== (foundTeacher.password || 'password')) {
        setErrorMsg('Mật khẩu giảng viên chưa chính xác.');
        return;
      }
      setSuccessMsg(`Xin chào giảng viên: ${foundTeacher.name}!`);
      setTimeout(() => {
        onLoginSuccess('LECTURER', foundTeacher.id);
      }, 700);

    } else {
      // OFFICER Root Admin or Sub-Admin check
      const cleanUser = username.trim();
      if (cleanUser === 'admin' && password === '123456') {
        onEnsureFirebaseAuth?.();
        setSuccessMsg('Đăng nhập thành công với quyền Quản trị viên đào tạo!');
        setTimeout(() => {
          onLoginSuccess('OFFICER', 'ADMIN_CB01');
        }, 700);
        return;
      }

      const foundSubAdmin = subAdmins.find(
        (sa) => sa.username.toLowerCase() === cleanUser.toLowerCase()
      );
      if (foundSubAdmin) {
        if (foundSubAdmin.isLocked) {
          setErrorMsg('Tài khoản quản trị viên phụ này hiện đang bị KHÓA. Vui lòng liên hệ Quản trị viên cấp cao!');
          return;
        }
        if (password !== foundSubAdmin.password) {
          setErrorMsg('Mật khẩu quản trị viên phụ chưa chính xác.');
          return;
        }
        onEnsureFirebaseAuth?.();
        setSuccessMsg(`Đăng nhập thành công: ${foundSubAdmin.fullName} (${foundSubAdmin.roleTitle})!`);
        setTimeout(() => {
          onLoginSuccess('OFFICER', foundSubAdmin.id);
        }, 700);
        return;
      }

      setErrorMsg('Tài khoản cán bộ hoặc mật khẩu quản trị viên không hợp lệ.');
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-tr from-[#e0f2fe] via-[#f0f9ff] to-white flex items-center justify-center py-12 px-4 sm:px-6 lg:px-8 font-sans">
      <div className="max-w-md w-full space-y-6 bg-white border border-slate-200/80 rounded-3xl p-8 shadow-xl relative overflow-hidden transition-all">
        
        {/* Ambient Top Glow Effect */}
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-72 h-1 bg-gradient-to-r from-sky-400 via-blue-500 to-indigo-400 blur-sm opacity-80" />

        <div className="text-center relative">
          <img 
            src="https://i.postimg.cc/yYwqCX1t/DHHP.jpg" 
            alt="Đại học Hải Phòng Logo" 
            className="mx-auto h-20 w-20 object-contain mb-3 select-none rounded-full shadow border border-slate-100" 
            referrerPolicy="no-referrer"
          />
          <h2 className="text-xl font-black tracking-tight text-slate-900">
            TRƯỜNG ĐẠI HỌC HẢI PHÒNG
          </h2>
          <p className="mt-1 text-[11px] text-[#1e3a8a] uppercase tracking-wider font-extrabold font-sans">
            Hệ thống quản lý đào tạo &amp; Chuyên cần Sinh trắc học
          </p>
        </div>

        {/* Dynamic Role Tab Buttons */}
        <div className="bg-[#f1f5f9] rounded-2xl p-1.5 border border-slate-200 flex gap-1 justify-between shadow-inner">
          <button
            type="button"
            onClick={() => handleRoleChange('STUDENT')}
            className={`flex-1 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
              role === 'STUDENT'
                ? 'bg-blue-600 text-white shadow-md'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <User className="h-3.5 w-3.5" />
            Sinh viên
          </button>
          <button
            type="button"
            onClick={() => handleRoleChange('LECTURER')}
            className={`flex-1 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
              role === 'LECTURER'
                ? 'bg-teal-600 text-white shadow-md'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <User className="h-3.5 w-3.5" />
            Giảng viên
          </button>
          <button
            type="button"
            onClick={() => handleRoleChange('OFFICER')}
            className={`flex-1 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
              role === 'OFFICER'
                ? 'bg-amber-600 text-white shadow-md'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            Cán bộ đào tạo
          </button>
        </div>

        {/* Main Authentication Form */}
        <form noValidate className="mt-6 space-y-4" onSubmit={handleFormSubmit}>
          
          {/* Status Message Banners */}
          {errorMsg && (
            <div className="bg-rose-50 border border-rose-200 text-rose-800 p-3.5 rounded-xl text-xs flex items-start gap-2.5 shadow-sm animate-shake">
              <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-3.5 rounded-xl text-xs flex items-center gap-2.5 shadow-sm">
              <Check className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          <div className="space-y-3">
            {/* Account Username Input */}
            <div className="space-y-1">
              <label htmlFor="username" className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block font-sans">
                {role === 'STUDENT'
                  ? 'Mã số sinh viên (12 chữ số)'
                  : role === 'LECTURER'
                  ? 'Tên đăng nhập giảng viên (họ tên_khoa)'
                  : 'Mã số cán bộ (QTV)'}
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <User className="h-4 w-4" />
                </div>
                <input
                  id="username"
                  name="username"
                  type="text"
                  autoComplete="username"
                  autoCapitalize="off"
                  spellCheck={false}
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={
                    role === 'STUDENT'
                      ? 'VD: 202600000001'
                      : role === 'LECTURER'
                      ? 'VD: nguyenkhanhlinh_cntt'
                      : 'Ví dụ: admin'
                  }
                  className="block w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-250 rounded-xl text-sm text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
                />
              </div>
            </div>

            {/* Account Password Input */}
            <div className="space-y-1">
              <div className="flex justify-between items-center">
                <label htmlFor="password" className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block font-sans">
                  Mật khẩu tài khoản
                </label>
                <span className="text-[9px] text-slate-400 font-mono">Mặc định: password</span>
              </div>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Key className="h-4 w-4" />
                </div>
                <input
                  id="password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Nhập mật khẩu tài khoản"
                  className="block w-full pl-10 pr-10 py-2.5 bg-slate-50 border border-slate-250 rounded-xl text-sm text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            
            {/* Forgot password link */}
            <div className="flex justify-end pt-0.5">
              <button
                type="button"
                onClick={() => {
                  setForgotUsername('');
                  setForgotSuccess('');
                  setForgotError('');
                  setForgotRole(role === 'LECTURER' ? 'LECTURER' : 'STUDENT');
                  setIsForgotOpen(true);
                }}
                className="text-[11px] text-blue-600 hover:text-blue-700 font-bold transition hover:underline cursor-pointer focus:outline-none"
              >
                Quên mật khẩu?
              </button>
            </div>

          </div>

          <button
            type="submit"
            className="w-full relative flex justify-center py-2.5 px-4 rounded-xl text-xs font-black text-white bg-gradient-to-r from-blue-600 to-indigo-700 hover:from-blue-700 hover:to-indigo-800 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all shadow-md cursor-pointer active:scale-95 uppercase tracking-wider font-sans mt-2"
          >
            Đăng nhập hệ thống
          </button>
        </form>

      </div>

      {isForgotOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl border border-slate-100 relative text-slate-800 font-sans">
            <div className="text-center pb-3 border-b border-slate-150">
              <h3 className="font-sans font-black text-slate-800 text-xs uppercase tracking-wider">
                Khôi phục mật khẩu tài khoản
              </h3>
              <p className="text-[10px] text-slate-400 mt-1">
                Vui lòng điền mã sinh viên (12 số) hoặc tên đăng nhập giảng viên
              </p>
            </div>

            <form noValidate onSubmit={handleForgotSubmit} className="mt-4 space-y-4">
              {forgotError && (
                <div className="bg-rose-50 border border-rose-100 text-rose-800 p-3 rounded-xl text-[11px] flex gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 text-rose-500" />
                  <span>{forgotError}</span>
                </div>
              )}

              {forgotSuccess && (
                <div className="bg-emerald-50 border border-emerald-100 text-emerald-800 p-3.5 rounded-xl text-[11px] space-y-1">
                  <div className="flex gap-2 font-bold text-emerald-950">
                    <Check className="h-4 w-4 shrink-0 text-emerald-600 font-bold" />
                    <span>Gửi thành công!</span>
                  </div>
                  <p className="text-slate-600 font-sans leading-relaxed text-[11px] whitespace-pre-line">{forgotSuccess}</p>
                </div>
              )}

              {!forgotSuccess && (
                <>
                  <div className="space-y-1.5 text-left">
                    <label className="text-[9px] font-bold text-slate-500 uppercase block">Vai trò cần khôi phục:</label>
                    <select
                      value={forgotRole}
                      onChange={(e) => {
                        setForgotRole(e.target.value as any);
                        setForgotError('');
                      }}
                      className="w-full bg-slate-50 border border-slate-200 px-3 py-2 text-xs rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 font-bold text-slate-850"
                    >
                      <option value="STUDENT">Sinh viên</option>
                      <option value="LECTURER">Giảng viên</option>
                    </select>
                  </div>

                  <div className="space-y-1.5 text-left">
                    <label className="text-[11px] font-black text-slate-700 block">
                      {forgotRole === 'STUDENT'
                        ? 'Nhập mã sinh viên (12 chữ số):'
                        : 'Nhập tên đăng nhập hoặc mã giảng viên:'}
                    </label>
                    <input
                      type="text"
                      name="username"
                      autoComplete="username"
                      autoCapitalize="off"
                      spellCheck={false}
                      required
                      placeholder={
                        forgotRole === 'STUDENT'
                          ? 'VD: 202600000001'
                          : 'VD: nguyenkhanhlinh_cntt hoặc 1001'
                      }
                      value={forgotUsername}
                      onChange={(e) => setForgotUsername(e.target.value)}
                      className="w-full font-bold bg-slate-50 border border-slate-200 px-3 py-2 text-xs rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 font-sans text-slate-850"
                    />
                  </div>
                </>
              )}

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsForgotOpen(false)}
                  className="flex-1 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl text-xs font-bold transition cursor-pointer"
                >
                  Đóng lại
                </button>
                {!forgotSuccess && (
                  <button
                    type="submit"
                    disabled={isSendingForgot}
                    className="flex-1 py-2 bg-gradient-to-r from-blue-600 to-indigo-600 disabled:opacity-60 text-white rounded-xl text-xs font-bold transition shadow-md active:scale-95 cursor-pointer disabled:cursor-wait"
                  >
                    {isSendingForgot ? 'Đang gửi email...' : 'Gửi mật khẩu tới Gmail'}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}