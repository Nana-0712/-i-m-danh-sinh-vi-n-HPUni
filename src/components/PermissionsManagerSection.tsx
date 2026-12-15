/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  ShieldCheck, Plus, Search, Lock, Unlock, Trash2, Eye, EyeOff,
  Key, X, CheckCircle, Save, Users, Pencil, Download
} from 'lucide-react';
import { SubAdminAccount, OfficerPermissionKey, Department } from '../types.ts';
import { OFFICER_PERMISSION_DEFINITIONS } from '../lib/accountLock.ts';
import { exportTableToExcel } from '../lib/excelExport.ts';

interface PermissionsManagerSectionProps {
  subAdmins: SubAdminAccount[];
  departments: Department[];
  onAddSubAdmin: (account: SubAdminAccount) => void;
  onUpdateSubAdmin: (account: SubAdminAccount) => void;
  onDeleteSubAdmin: (id: string) => void;
  triggerConfirm: (title: string, message: string, onConfirm: () => void) => void;
  triggerAlert: (title: string, message: string, onClose?: () => void) => void;
}

const ROLE_PRESETS: {
  label: string;
  roleTitle: string;
  permissions: OfficerPermissionKey[];
}[] = [
  {
    label: 'Giáo vụ Khoa',
    roleTitle: 'Giáo vụ Khoa',
    permissions: ['org_classes', 'profiles_students', 'courses', 'classes', 'schedules', 'reports'],
  },
  {
    label: 'Kỹ thuật viên Face ID',
    roleTitle: 'Chuyên viên sinh trắc học Face ID',
    permissions: ['face_id', 'profiles_students', 'reports'],
  },
  {
    label: 'Chuyên viên Đào tạo & Khảo thí',
    roleTitle: 'Chuyên viên Đào tạo & Khảo thí',
    permissions: ['courses', 'classes', 'schedules', 'rooms', 'reports'],
  },
];

export default function PermissionsManagerSection({
  subAdmins,
  departments,
  onAddSubAdmin,
  onUpdateSubAdmin,
  onDeleteSubAdmin,
  triggerConfirm,
  triggerAlert,
}: PermissionsManagerSectionProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'LOCKED'>('ALL');

  const [showModal, setShowModal] = useState(false);
  const [modalMode, setModalMode] = useState<'create' | 'view' | 'edit'>('create');
  const [editingAccount, setEditingAccount] = useState<SubAdminAccount | null>(null);
  const isViewOnly = modalMode === 'view';

  // Form fields
  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [roleTitle, setRoleTitle] = useState('');
  const [departmentScope, setDepartmentScope] = useState('ALL');
  const [password, setPassword] = useState('123456');
  const [showPassword, setShowPassword] = useState(false);
  const [permissions, setPermissions] = useState<OfficerPermissionKey[]>([]);
  const [isLocked, setIsLocked] = useState(false);

  const deptNames = Array.from(new Set(departments.map((d) => d.name))).sort((a, b) =>
    a.localeCompare(b, 'vi')
  );

  const openCreateModal = () => {
    setModalMode('create');
    setEditingAccount(null);
    setUsername('');
    setFullName('');
    setEmail('');
    setPhone('');
    setRoleTitle('Cán bộ đào tạo phụ');
    setDepartmentScope('ALL');
    setPassword('123456');
    setShowPassword(false);
    setPermissions(['face_id', 'reports']);
    setIsLocked(false);
    setShowModal(true);
  };

  const openDetailModal = (acc: SubAdminAccount, mode: 'view' | 'edit' = 'view') => {
    setModalMode(mode);
    setEditingAccount(acc);
    setUsername(acc.username);
    setFullName(acc.fullName);
    setEmail(acc.email);
    setPhone(acc.phone || '');
    setRoleTitle(acc.roleTitle);
    setDepartmentScope(acc.departmentScope || 'ALL');
    setPassword(''); // Mật khẩu không được gửi về trình duyệt; để trống = giữ nguyên
    setShowPassword(false);
    setPermissions([...acc.permissions]);
    setIsLocked(Boolean(acc.isLocked));
    setShowModal(true);
  };

  const togglePermission = (key: OfficerPermissionKey) => {
    setPermissions((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUsername = username.trim();
    const cleanFullName = fullName.trim();
    if (!cleanUsername || !cleanFullName) {
      triggerAlert('Thiếu thông tin', 'Vui lòng nhập Tên đăng nhập và Họ tên quản trị viên phụ.');
      return;
    }
    if (cleanUsername.toLowerCase() === 'admin') {
      triggerAlert('Tên đăng nhập không hợp lệ', 'Tên đăng nhập "admin" thuộc về Quản trị viên cấp cao.');
      return;
    }
    if (permissions.length === 0) {
      triggerAlert('Chưa chọn quyền hạn', 'Vui lòng cấp ít nhất một quyền chức năng cho tài khoản này.');
      return;
    }

    const duplicate = subAdmins.some(
      (a) =>
        a.username.toLowerCase() === cleanUsername.toLowerCase() &&
        (!editingAccount || a.id !== editingAccount.id)
    );
    if (duplicate) {
      triggerAlert('Trùng tên đăng nhập', `Tên đăng nhập "${cleanUsername}" đã tồn tại.`);
      return;
    }

    if (editingAccount) {
      const updated: SubAdminAccount = {
        ...editingAccount,
        username: cleanUsername,
        fullName: cleanFullName,
        email: email.trim() || `${cleanUsername.toLowerCase()}@hpuni.edu.vn`,
        phone: phone.trim(),
        roleTitle: roleTitle.trim() || 'Cán bộ đào tạo phụ',
        departmentScope,
        password: password.trim(), // trống -> máy chủ giữ nguyên mật khẩu cũ
        permissions,
        isLocked,
      };
      onUpdateSubAdmin(updated);
      triggerAlert(
        'Lưu thành công',
        `Đã lưu phân quyền cho tài khoản "${cleanFullName}".`,
        () => {
          setShowModal(false);
          setEditingAccount(null);
        }
      );
    } else {
      const created: SubAdminAccount = {
        id: `SUBADMIN-${Date.now().toString().slice(-5)}`,
        username: cleanUsername,
        fullName: cleanFullName,
        email: email.trim() || `${cleanUsername.toLowerCase()}@hpuni.edu.vn`,
        phone: phone.trim(),
        roleTitle: roleTitle.trim() || 'Cán bộ đào tạo phụ',
        departmentScope,
        password: password || '123456',
        permissions,
        isLocked,
        createdAt: new Date().toISOString().split('T')[0],
        createdBy: 'ADMIN_CB01',
      };
      onAddSubAdmin(created);
      triggerAlert(
        'Lưu thành công',
        `Đã tạo tài khoản "${cleanUsername}" với ${permissions.length} quyền được cấp.`,
        () => {
          setShowModal(false);
          setEditingAccount(null);
        }
      );
    }
  };

  const filteredSubAdmins = subAdmins.filter((a) => {
    const q = searchQuery.trim().toLowerCase();
    const matchSearch =
      !q ||
      a.username.toLowerCase().includes(q) ||
      a.fullName.toLowerCase().includes(q) ||
      a.roleTitle.toLowerCase().includes(q);
    const matchStatus =
      statusFilter === 'ALL' ||
      (statusFilter === 'ACTIVE' && !a.isLocked) ||
      (statusFilter === 'LOCKED' && Boolean(a.isLocked));
    return matchSearch && matchStatus;
  });

  const permissionGroups = Array.from(
    new Set(OFFICER_PERMISSION_DEFINITIONS.map((d) => d.group))
  );

  const handleExportPermissionsExcel = async () => {
    await exportTableToExcel({
      fileName: `danh_sach_phan_quyen_quan_tri_${new Date().toISOString().split('T')[0]}`,
      sheetName: 'Phan quyen',
      title: 'DANH SÁCH PHÂN QUYỀN QUẢN TRỊ HỆ THỐNG',
      subtitle: `Tổng số tài khoản quản trị phụ: ${filteredSubAdmins.length}`,
      columns: [
        { header: 'STT', key: 'stt', align: 'center', minWidth: 8, maxWidth: 10 },
        { header: 'Tên đăng nhập', key: 'username', align: 'left', minWidth: 18, maxWidth: 24 },
        { header: 'Họ và Tên', key: 'fullName', align: 'left', minWidth: 22, maxWidth: 32 },
        { header: 'Email', key: 'email', align: 'left', minWidth: 22, maxWidth: 34 },
        { header: 'Số điện thoại', key: 'phone', align: 'center', minWidth: 14, maxWidth: 18 },
        { header: 'Chức danh', key: 'roleTitle', align: 'left', minWidth: 20, maxWidth: 30 },
        { header: 'Phạm vi quản lý', key: 'scope', align: 'left', minWidth: 18, maxWidth: 28 },
        { header: 'Quyền được cấp', key: 'permissions', align: 'left', minWidth: 30, maxWidth: 48 },
        { header: 'Trạng thái', key: 'status', align: 'center', minWidth: 15, maxWidth: 18 },
      ],
      rows: filteredSubAdmins.map((acc, idx) => {
        const permLabels = acc.permissions
          .map((k) => OFFICER_PERMISSION_DEFINITIONS.find((d) => d.key === k)?.label)
          .filter(Boolean);
        return {
          stt: idx + 1,
          username: acc.username,
          fullName: acc.fullName,
          email: acc.email || '—',
          phone: acc.phone || '—',
          roleTitle: acc.roleTitle,
          scope:
            acc.departmentScope === 'ALL' || !acc.departmentScope
              ? 'Toàn trường'
              : `Khoa ${acc.departmentScope}`,
          permissions: `${acc.permissions.length}/${OFFICER_PERMISSION_DEFINITIONS.length} quyền:\n${permLabels.join(', ')}`,
          status: acc.isLocked ? 'Đã khóa' : 'Hoạt động',
        };
      }),
    });
    triggerAlert('Xuất Excel thành công', `Đã xuất ${filteredSubAdmins.length} tài khoản phân quyền.`);
  };

  return (
    <div className="space-y-6">
      <div className="bg-white p-5 border border-slate-200 rounded-2xl flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h3 className="text-lg font-extrabold text-slate-900">Phân quyền Quản trị hệ thống</h3>
          <p className="text-xs text-slate-500 mt-1">
            Nhấn vào từng tài khoản để xem chi tiết phân quyền hoặc dùng thao tác Sửa / Xóa.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <button
            type="button"
            onClick={() => void handleExportPermissionsExcel()}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
          >
            <Download className="h-4 w-4" />
            Xuất file Excel
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <Plus className="h-4 w-4" />
            Thêm quản trị viên phụ
          </button>
        </div>
      </div>

      {/* Summary KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold text-slate-500 block">Tổng quản trị viên phụ</span>
            <span className="text-2xl font-extrabold text-slate-900 tabular-nums mt-0.5 block">
              {subAdmins.length}
            </span>
          </div>
          <div className="p-2.5 bg-slate-100 text-slate-700 rounded-xl">
            <Users className="h-5 w-5" />
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4 flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold text-slate-500 block">Đang hoạt động</span>
            <span className="text-2xl font-extrabold text-emerald-700 tabular-nums mt-0.5 block">
              {subAdmins.filter((a) => !a.isLocked).length}
            </span>
          </div>
          <div className="p-2.5 bg-emerald-50 text-emerald-700 rounded-xl">
            <CheckCircle className="h-5 w-5" />
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4 flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold text-slate-500 block">Đang bị khóa</span>
            <span className="text-2xl font-extrabold text-red-600 tabular-nums mt-0.5 block">
              {subAdmins.filter((a) => a.isLocked).length}
            </span>
          </div>
          <div className="p-2.5 bg-red-50 text-red-600 rounded-xl">
            <Lock className="h-5 w-5" />
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-slate-100 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-3 flex-1">
            <div className="relative w-full sm:w-72">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm theo tên đăng nhập, họ tên, chức danh..."
                className="w-full pl-9 pr-3 py-2 border border-slate-200 bg-white rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'ACTIVE' | 'LOCKED')}
              className="px-3 py-2 border border-slate-200 bg-white rounded-xl font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="ALL">Tất cả trạng thái</option>
              <option value="ACTIVE">Đang hoạt động</option>
              <option value="LOCKED">Đã khóa</option>
            </select>
          </div>

          <span className="text-slate-500 font-mono tabular-nums">
            Quản trị viên cấp cao: <strong className="text-slate-900">admin</strong> (Toàn quyền)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-center text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-200">
                <th className="px-4 py-3.5 w-36 text-center whitespace-nowrap">Tên đăng nhập</th>
                <th className="px-4 py-3.5 min-w-[180px] text-center">Họ và Tên</th>
                <th className="px-4 py-3.5 min-w-[180px] text-center">Chức danh / Phạm vi</th>
                <th className="px-4 py-3.5 min-w-[240px] text-center">Phân quyền chức năng</th>
                <th className="px-4 py-3.5 w-32 text-center whitespace-nowrap">Trạng thái</th>
                <th className="px-4 py-3.5 w-40 text-center whitespace-nowrap">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredSubAdmins.map((acc) => {
                const permLabels = acc.permissions
                  .map((k) => OFFICER_PERMISSION_DEFINITIONS.find((d) => d.key === k)?.label)
                  .filter(Boolean);

                return (
                  <tr
                    key={acc.id}
                    onClick={() => openDetailModal(acc, 'view')}
                    className={`hover:bg-slate-50/70 cursor-pointer transition-colors ${acc.isLocked ? 'bg-red-50/20' : ''}`}
                  >
                    <td className="px-4 py-3.5 align-middle text-center font-mono font-bold text-slate-900 whitespace-nowrap">{acc.username}</td>
                    <td className="px-4 py-3.5 align-middle text-center">
                      <div className="font-bold text-slate-900">{acc.fullName}</div>
                      <div className="text-[11px] text-slate-500">{acc.email}</div>
                    </td>
                    <td className="px-4 py-3.5 align-middle text-center">
                      <div className="font-semibold text-slate-800">{acc.roleTitle}</div>
                      <div className="text-[11px] text-slate-500">
                        {acc.departmentScope === 'ALL' || !acc.departmentScope
                          ? 'Phạm vi: Toàn trường'
                          : `Khoa: ${acc.departmentScope}`}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 align-middle text-center max-w-xs text-slate-600">
                      <div className="font-bold text-slate-800 mb-0.5">
                        {acc.permissions.length}/{OFFICER_PERMISSION_DEFINITIONS.length} quyền
                      </div>
                      <div className="text-[11px] text-slate-500 leading-relaxed">
                        {permLabels.join(' · ')}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 align-middle text-center whitespace-nowrap">
                      {acc.isLocked ? (
                        <span className="inline-flex items-center justify-center gap-1 font-bold text-red-700">
                          <Lock className="h-3.5 w-3.5" />
                          Đã khóa
                        </span>
                      ) : (
                        <span className="inline-flex items-center justify-center gap-1 font-bold text-emerald-700">
                          <CheckCircle className="h-3.5 w-3.5" />
                          Hoạt động
                        </span>
                      )}
                    </td>
                    <td
                      className="px-4 py-3.5 align-middle text-center whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openDetailModal(acc, 'edit')}
                          className="px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-600 hover:text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                        >
                          <Pencil className="h-3 w-3" />
                          Sửa
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            triggerConfirm(
                              'Xác nhận xóa quản trị viên phụ',
                              `Bạn có chắc chắn muốn xóa tài khoản quản trị viên phụ "${acc.fullName}" (${acc.username})?`,
                              () => {
                                onDeleteSubAdmin(acc.id);
                                if (editingAccount?.id === acc.id) {
                                  setShowModal(false);
                                  setEditingAccount(null);
                                }
                                triggerAlert(
                                  'Đã xóa tài khoản',
                                  `Đã xóa tài khoản "${acc.username}" khỏi hệ thống.`
                                );
                              }
                            );
                          }}
                          className="px-2.5 py-1.5 rounded-lg border border-red-200 bg-red-50 text-red-700 hover:bg-red-600 hover:text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                        >
                          <Trash2 className="h-3 w-3" />
                          Xóa
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}

              {filteredSubAdmins.length === 0 && (
                <tr>
                  <td colSpan={6} className="p-10 text-center text-slate-400">
                    Chưa có tài khoản quản trị viên phụ nào. Nhấn &quot;Thêm quản trị viên phụ&quot; để cấp quyền cho cán bộ mới.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Add / Detail Edit Sub-Admin */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 shadow-2xl space-y-5">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h4 className="text-base font-extrabold text-slate-900">
                  {editingAccount
                    ? `Chi tiết & Phân quyền: ${editingAccount.fullName}`
                    : 'Thêm quản trị viên phụ & Phân quyền'}
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  Tài khoản này có thể đăng nhập tại cổng Cán bộ đào tạo với các quyền được cấp dưới đây.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowModal(false);
                  setEditingAccount(null);
                }}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form noValidate onSubmit={handleSubmit} className="space-y-5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="font-semibold text-slate-600 block">Tên đăng nhập</label>
                  <input
                    type="text"
                    required
                    disabled={Boolean(editingAccount) || isViewOnly}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="VD: cb_cntt"
                    className="w-full border border-slate-200 rounded-xl px-3 py-2 font-mono disabled:bg-slate-100 disabled:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-slate-600 block">Họ và Tên</label>
                  <input
                    type="text"
                    required
                    disabled={isViewOnly}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="VD: Trần Văn Minh"
                    className="w-full border border-slate-200 rounded-xl px-3 py-2 disabled:bg-slate-100 disabled:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-slate-600 block">Email</label>
                  <input
                    type="email"
                    disabled={isViewOnly}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full border border-slate-200 rounded-xl px-3 py-2 disabled:bg-slate-100 disabled:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-slate-600 block">Số điện thoại</label>
                  <input
                    type="text"
                    disabled={isViewOnly}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full border border-slate-200 rounded-xl px-3 py-2 font-mono disabled:bg-slate-100 disabled:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-slate-600 block">Chức danh / Vai trò</label>
                  <input
                    type="text"
                    disabled={isViewOnly}
                    value={roleTitle}
                    onChange={(e) => setRoleTitle(e.target.value)}
                    placeholder="VD: Giáo vụ Khoa CNTT"
                    className="w-full border border-slate-200 rounded-xl px-3 py-2 disabled:bg-slate-100 disabled:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-slate-600 block">Phạm vi quản lý</label>
                  <select
                    disabled={isViewOnly}
                    value={departmentScope}
                    onChange={(e) => setDepartmentScope(e.target.value)}
                    className="w-full border border-slate-200 rounded-xl px-3 py-2 disabled:bg-slate-100 disabled:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="ALL">Toàn trường</option>
                    {deptNames.map((d) => (
                      <option key={d} value={d}>
                        Khoa {d}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1 sm:col-span-2">
                  <label className="font-semibold text-slate-600 block">Mật khẩu đăng nhập</label>
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required={!editingAccount}
                        disabled={isViewOnly}
                        value={password}
                        placeholder={editingAccount ? 'Để trống nếu giữ nguyên mật khẩu hiện tại' : ''}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-3 pr-9 py-2 font-mono disabled:bg-slate-100 disabled:text-slate-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800 cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                    {!isViewOnly && (
                      <button
                        type="button"
                        onClick={() => {
                          setPassword('123456');
                          triggerAlert('Đặt lại mật khẩu', 'Mật khẩu sẽ được đặt về "123456" sau khi bạn bấm Lưu.');
                        }}
                        className="px-3 py-2 border border-teal-200 bg-teal-50 text-teal-700 hover:bg-teal-600 hover:text-white rounded-xl font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        <Key className="h-3.5 w-3.5" />
                        Đặt lại
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Lock toggle */}
              {editingAccount && (
                <div className="flex items-center justify-between border border-slate-200 rounded-xl p-3 bg-slate-50">
                  <div>
                    <div className="font-bold text-slate-900">
                      Trạng thái tài khoản: {isLocked ? 'ĐÃ KHÓA' : 'ĐANG HOẠT ĐỘNG'}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Khóa tài khoản sẽ ngăn quản trị viên phụ này đăng nhập vào hệ thống.
                    </div>
                  </div>
                  {!isViewOnly && (
                    <button
                      type="button"
                      onClick={() => setIsLocked((prev) => !prev)}
                      className={`px-3.5 py-2 rounded-xl font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                        isLocked
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                          : 'bg-red-600 hover:bg-red-700 text-white'
                      }`}
                    >
                      {isLocked ? (
                        <>
                          <Unlock className="h-3.5 w-3.5" />
                          Mở khóa
                        </>
                      ) : (
                        <>
                          <Lock className="h-3.5 w-3.5" />
                          Khóa tài khoản
                        </>
                      )}
                    </button>
                  )}
                </div>
              )}

              {/* Permission Checkboxes */}
              <div className="border border-slate-200 rounded-2xl p-4 space-y-4 bg-slate-50/50">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-3">
                  <div className="font-bold text-slate-900 flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4 text-blue-600" />
                    {isViewOnly
                      ? `Quyền chức năng được cấp (${permissions.length} quyền)`
                      : `Chọn quyền chức năng được phép truy cập (${permissions.length} quyền)`}
                  </div>
                  {!isViewOnly && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setPermissions(OFFICER_PERMISSION_DEFINITIONS.map((d) => d.key))
                        }
                        className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-bold text-slate-700 cursor-pointer"
                      >
                        Chọn tất cả
                      </button>
                      <button
                        type="button"
                        onClick={() => setPermissions([])}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-bold text-slate-600 cursor-pointer"
                      >
                        Bỏ chọn
                      </button>
                    </div>
                  )}
                </div>

                {/* Role Presets */}
                {!isViewOnly && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-semibold text-slate-500">Mẫu nhanh:</span>
                    {ROLE_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          setPermissions(preset.permissions);
                          if (!roleTitle.trim() || roleTitle === 'Cán bộ đào tạo phụ') {
                            setRoleTitle(preset.roleTitle);
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-600 hover:text-white text-[11px] font-bold cursor-pointer transition-colors"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                )}

                <div className="space-y-3">
                  {permissionGroups.map((group) => (
                    <div key={group} className="space-y-1.5">
                      <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                        {group}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {OFFICER_PERMISSION_DEFINITIONS.filter((d) => d.group === group).map(
                          (def) => {
                            const checked = permissions.includes(def.key);
                            return (
                              <label
                                key={def.key}
                                className={`flex items-start gap-2.5 p-2.5 rounded-xl border transition-colors ${
                                  isViewOnly ? 'cursor-default' : 'cursor-pointer'
                                } ${
                                  checked
                                    ? 'border-blue-300 bg-blue-50/70'
                                    : 'border-slate-200 bg-white'
                                } ${!isViewOnly && !checked ? 'hover:bg-slate-50' : ''}`}
                              >
                                <input
                                  type="checkbox"
                                  disabled={isViewOnly}
                                  checked={checked}
                                  onChange={() => {
                                    if (!isViewOnly) togglePermission(def.key);
                                  }}
                                  className="mt-0.5 h-4 w-4 rounded text-blue-600 disabled:opacity-70"
                                />
                                <div className="min-w-0">
                                  <div className="font-bold text-slate-900">{def.label}</div>
                                  <div className="text-[11px] text-slate-500 leading-snug">
                                    {def.description}
                                  </div>
                                </div>
                              </label>
                            );
                          }
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setShowModal(false);
                    setEditingAccount(null);
                  }}
                  className="px-4 py-2 border border-slate-200 text-slate-600 rounded-xl font-bold hover:bg-slate-50 cursor-pointer"
                >
                  Đóng
                </button>
                {!isViewOnly && (
                  <button
                    type="submit"
                    className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {editingAccount ? 'Lưu thay đổi' : 'Tạo quản trị viên phụ'}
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
