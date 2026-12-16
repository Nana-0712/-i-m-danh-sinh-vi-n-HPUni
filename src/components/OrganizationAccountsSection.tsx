/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  Building2, Plus, Trash2, Lock, Search, X, CheckCircle, Download
} from 'lucide-react';
import {
  Student,
  Teacher,
  Department,
  Course,
  AdminClass,
  ClassSection,
  SubAdminAccount,
} from '../types.ts';
import AdminClassesManager from './AdminClassesManager.tsx';
import ProfileDirectorySection from './ProfileDirectorySection.tsx';
import PermissionsManagerSection from './PermissionsManagerSection.tsx';
import { exportTableToExcel } from '../lib/excelExport.ts';
import { naturalCompare } from '../lib/sorting.ts';

export type OrganizationAccountViewMode =
  | 'departments'
  | 'admin_classes'
  | 'student_accounts'
  | 'teacher_accounts'
  | 'permissions';

interface OrganizationAccountsSectionProps {
  activeViewMode: OrganizationAccountViewMode;
  departments: Department[];
  onAddDepartment: (dept: Department) => void;
  onUpdateDepartment: (dept: Department, previousName?: string) => void;
  onDeleteDepartment: (deptId: string) => void;
  adminClasses: AdminClass[];
  onAddAdminClass: (cls: AdminClass) => void;
  onUpdateAdminClass: (cls: AdminClass, previousId?: string) => void;
  onDeleteAdminClass: (classId: string) => void;
  students: Student[];
  teachers: Teacher[];
  courses: Course[];
  classSections: ClassSection[];
  onAddStudent: (s: Student) => void;
  onUpdateStudent: (s: Student, previousId?: string) => void;
  onDeleteStudent: (id: string) => void;
  onAddTeacher: (t: Teacher) => void;
  onUpdateTeacher: (t: Teacher, previousId?: string) => void;
  onDeleteTeacher: (id: string) => void;
  subAdmins: SubAdminAccount[];
  onAddSubAdmin: (account: SubAdminAccount) => void;
  onUpdateSubAdmin: (account: SubAdminAccount) => void;
  onDeleteSubAdmin: (id: string) => void;
  triggerConfirm: (title: string, message: string, onConfirm: () => void) => void;
  triggerAlert: (title: string, message: string, onClose?: () => void) => void;
}

export default function OrganizationAccountsSection({
  activeViewMode,
  departments,
  onAddDepartment,
  onUpdateDepartment,
  onDeleteDepartment,
  adminClasses,
  onAddAdminClass,
  onUpdateAdminClass,
  onDeleteAdminClass,
  students,
  teachers,
  courses,
  classSections,
  onAddStudent,
  onUpdateStudent,
  onDeleteStudent,
  onAddTeacher,
  onUpdateTeacher,
  onDeleteTeacher,
  subAdmins,
  onAddSubAdmin,
  onUpdateSubAdmin,
  onDeleteSubAdmin,
  triggerConfirm,
  triggerAlert,
}: OrganizationAccountsSectionProps) {
  // --- DEPARTMENT MANAGEMENT STATE ---
  const [deptSearch, setDeptSearch] = useState('');
  const [deptStatusFilter, setDeptStatusFilter] = useState<'ALL' | 'ACTIVE' | 'LOCKED'>('ALL');
  const [showDeptForm, setShowDeptForm] = useState(false);
  const [editingDept, setEditingDept] = useState<Department | null>(null);
  const [dCode, setDCode] = useState('');
  const [dName, setDName] = useState('');
  const [dMajors, setDMajors] = useState<string[]>([]);
  const [newMajorInput, setNewMajorInput] = useState('');

  if (activeViewMode === 'admin_classes') {
    return (
      <AdminClassesManager
        adminClasses={adminClasses}
        departments={departments}
        students={students}
        teachers={teachers}
        onAddAdminClass={onAddAdminClass}
        onUpdateAdminClass={onUpdateAdminClass}
        onDeleteAdminClass={onDeleteAdminClass}
        onUpdateStudent={onUpdateStudent}
        triggerConfirm={triggerConfirm}
        triggerAlert={triggerAlert}
      />
    );
  }

  if (activeViewMode === 'student_accounts' || activeViewMode === 'teacher_accounts') {
    return (
      <ProfileDirectorySection
        mode={activeViewMode === 'teacher_accounts' ? 'teacher' : 'student'}
        students={students}
        teachers={teachers}
        departments={departments}
        adminClasses={adminClasses}
        classSections={classSections}
        onAddStudent={onAddStudent}
        onUpdateStudent={onUpdateStudent}
        onDeleteStudent={onDeleteStudent}
        onAddTeacher={onAddTeacher}
        onUpdateTeacher={onUpdateTeacher}
        onDeleteTeacher={onDeleteTeacher}
        triggerConfirm={triggerConfirm}
        triggerAlert={triggerAlert}
      />
    );
  }

  if (activeViewMode === 'permissions') {
    return (
      <PermissionsManagerSection
        subAdmins={subAdmins}
        departments={departments}
        onAddSubAdmin={onAddSubAdmin}
        onUpdateSubAdmin={onUpdateSubAdmin}
        onDeleteSubAdmin={onDeleteSubAdmin}
        triggerConfirm={triggerConfirm}
        triggerAlert={triggerAlert}
      />
    );
  }

  // --- DEPARTMENT HANDLERS ---
  const openDeptCreate = () => {
    setEditingDept(null);
    setDCode('');
    setDName('');
    setDMajors([]);
    setNewMajorInput('');
    setShowDeptForm(true);
  };

  const openDeptEdit = (dept: Department) => {
    setEditingDept(dept);
    setDCode(dept.code);
    setDName(dept.name);
    setDMajors(dept.majors ? [...dept.majors] : []);
    setNewMajorInput('');
    setShowDeptForm(true);
  };

  const handleAddMajorItem = () => {
    const clean = newMajorInput.trim();
    if (!clean) return;
    if (dMajors.some((m) => m.toLowerCase() === clean.toLowerCase())) {
      triggerAlert('Trùng chuyên ngành', `Chuyên ngành "${clean}" đã có trong danh sách của Khoa.`);
      return;
    }
    setDMajors((prev) => [...prev, clean]);
    setNewMajorInput('');
  };

  const handleRemoveMajorItem = (majorName: string) => {
    setDMajors((prev) => prev.filter((m) => m !== majorName));
  };

  const handleDeptSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = dCode.trim().toUpperCase();
    const cleanName = dName.trim();
    if (!cleanCode || !cleanName) {
      triggerAlert('Thiếu thông tin', 'Vui lòng nhập đầy đủ Mã khoa và Tên khoa.');
      return;
    }

    // Include pending typed major if user forgot to click (+)
    const finalMajors = [...dMajors];
    const pendingMajor = newMajorInput.trim();
    if (
      pendingMajor &&
      !finalMajors.some((m) => m.toLowerCase() === pendingMajor.toLowerCase())
    ) {
      finalMajors.push(pendingMajor);
    }

    if (editingDept) {
      const codeConflict = departments.some(
        (d) => d.id !== editingDept.id && d.code.toUpperCase() === cleanCode
      );
      if (codeConflict) {
        triggerAlert('Trùng mã khoa', `Mã khoa "${cleanCode}" đã tồn tại ở đơn vị khác.`);
        return;
      }
      const nameConflict = departments.some(
        (d) => d.id !== editingDept.id && d.name.toLowerCase() === cleanName.toLowerCase()
      );
      if (nameConflict) {
        triggerAlert('Trùng tên khoa', `Tên khoa "${cleanName}" đã tồn tại trên hệ thống.`);
        return;
      }

      onUpdateDepartment(
        {
          ...editingDept,
          code: cleanCode,
          name: cleanName,
          majors: finalMajors,
        },
        editingDept.name
      );
      triggerAlert(
        'Lưu thành công',
        `Đã cập nhật thông tin Khoa "${cleanName}".`,
        () => {
          setShowDeptForm(false);
          setEditingDept(null);
          setNewMajorInput('');
        }
      );
    } else {
      const duplicate = departments.some(
        (d) => d.code.toUpperCase() === cleanCode || d.name.toLowerCase() === cleanName.toLowerCase()
      );
      if (duplicate) {
        triggerAlert('Trùng dữ liệu', `Khoa có mã "${cleanCode}" hoặc tên "${cleanName}" đã tồn tại.`);
        return;
      }

      onAddDepartment({
        id: `DEPT-${cleanCode}-${Date.now().toString().slice(-4)}`,
        code: cleanCode,
        name: cleanName,
        majors: finalMajors,
        isLocked: false,
        createdAt: new Date().toISOString().split('T')[0],
      });
      triggerAlert(
        'Lưu thành công',
        `Đã thêm Khoa "${cleanName}" (${cleanCode}) vào cơ cấu tổ chức.`,
        () => {
          setShowDeptForm(false);
          setEditingDept(null);
          setNewMajorInput('');
        }
      );
    }
  };

  const filteredDepartments = departments.filter((d) => {
    const q = deptSearch.trim().toLowerCase();
    const majorsList = d.majors || [];
    const matchSearch =
      !q ||
      d.code.toLowerCase().includes(q) ||
      d.name.toLowerCase().includes(q) ||
      majorsList.some((m) => m.toLowerCase().includes(q));
    const matchStatus =
      deptStatusFilter === 'ALL' ||
      (deptStatusFilter === 'ACTIVE' && !d.isLocked) ||
      (deptStatusFilter === 'LOCKED' && Boolean(d.isLocked));
    return matchSearch && matchStatus;
  // Sắp xếp theo mã khoa (số so như số: 1, 2, ..., 10)
  }).sort((a, b) => naturalCompare(a.code, b.code) || naturalCompare(a.name, b.name));

  const handleExportDepartmentsExcel = async () => {
    await exportTableToExcel({
      fileName: `danh_sach_khoa_dao_tao_${new Date().toISOString().split('T')[0]}`,
      sheetName: 'Danh sach Khoa',
      title: 'DANH SÁCH KHOA ĐÀO TẠO VÀ CHUYÊN NGÀNH',
      subtitle: `Tổng số Khoa xuất dữ liệu: ${filteredDepartments.length}`,
      columns: [
        { header: 'STT', key: 'stt', align: 'center', minWidth: 8, maxWidth: 10 },
        { header: 'Mã khoa', key: 'code', align: 'center', minWidth: 14, maxWidth: 18 },
        { header: 'Tên khoa đào tạo', key: 'name', align: 'left', minWidth: 24, maxWidth: 34 },
        { header: 'Chuyên ngành trực thuộc', key: 'majors', align: 'left', minWidth: 28, maxWidth: 44 },
        { header: 'Số sinh viên', key: 'students', align: 'center', minWidth: 14, maxWidth: 16 },
        { header: 'Số giảng viên', key: 'teachers', align: 'center', minWidth: 14, maxWidth: 16 },
        { header: 'Số học phần', key: 'courses', align: 'center', minWidth: 14, maxWidth: 16 },
        { header: 'Trạng thái', key: 'status', align: 'center', minWidth: 16, maxWidth: 20 },
      ],
      rows: filteredDepartments.map((dept, idx) => {
        const svCount = students.filter((s) => s.department === dept.name).length;
        const gvCount = teachers.filter((t) => t.department === dept.name).length;
        const hpCount = courses.filter((c) => c.department === dept.name).length;
        const majorsList = dept.majors || [];
        return {
          stt: idx + 1,
          code: dept.code,
          name: dept.name,
          majors: majorsList.length > 0 ? majorsList.map((m, i) => `${i + 1}. ${m}`).join('\n') : '—',
          students: svCount,
          teachers: gvCount,
          courses: hpCount,
          status: dept.isLocked ? 'Đã khóa' : 'Hoạt động',
        };
      }),
    });
    triggerAlert('Xuất Excel thành công', `Đã xuất danh sách ${filteredDepartments.length} Khoa đào tạo.`);
  };

  // ==================== QUẢN LÝ KHOA ====================
  return (
    <div className="space-y-6">
      <div className="bg-white p-5 border border-slate-200 rounded-2xl flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h3 className="text-lg font-extrabold text-slate-900">Quản lý Khoa đào tạo</h3>
          <p className="text-xs text-slate-500 mt-1">
            Thêm mới, cập nhật thông tin, quản lý chuyên ngành trực thuộc, khóa/mở khóa hoặc xóa Khoa trong hệ thống.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <button
            type="button"
            onClick={() => void handleExportDepartmentsExcel()}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
          >
            <Download className="h-4 w-4" />
            Xuất file Excel
          </button>
          <button
            type="button"
            onClick={openDeptCreate}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <Plus className="h-4 w-4" />
            Thêm khoa mới
          </button>
        </div>
      </div>

      {/* Summary KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold text-slate-500 block">Tổng số Khoa</span>
            <span className="text-2xl font-extrabold text-slate-900 tabular-nums mt-0.5 block">
              {departments.length}
            </span>
          </div>
          <div className="p-2.5 bg-slate-100 text-slate-700 rounded-xl">
            <Building2 className="h-5 w-5" />
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4 flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold text-slate-500 block">Đang hoạt động</span>
            <span className="text-2xl font-extrabold text-emerald-700 tabular-nums mt-0.5 block">
              {departments.filter((d) => !d.isLocked).length}
            </span>
          </div>
          <div className="p-2.5 bg-emerald-50 text-emerald-700 rounded-xl">
            <CheckCircle className="h-5 w-5" />
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4 flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold text-slate-500 block">Đã khóa</span>
            <span className="text-2xl font-extrabold text-red-600 tabular-nums mt-0.5 block">
              {departments.filter((d) => d.isLocked).length}
            </span>
          </div>
          <div className="p-2.5 bg-red-50 text-red-600 rounded-xl">
            <Lock className="h-5 w-5" />
          </div>
        </div>
      </div>

      {/* Add / Edit Department Form (with Chuyên ngành + (+) button) */}
      {showDeptForm && (
        <div className="bg-white border border-slate-300 rounded-2xl p-5 max-w-xl mx-auto space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h4 className="font-bold text-slate-900 text-sm">
              {editingDept ? `Chỉnh sửa thông tin Khoa: ${editingDept.name}` : 'Thêm Khoa đào tạo mới'}
            </h4>
            <button
              type="button"
              onClick={() => {
                setShowDeptForm(false);
                setEditingDept(null);
              }}
              className="text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <form noValidate onSubmit={handleDeptSubmit} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1">
                <label className="font-semibold text-slate-600 block">Mã Khoa</label>
                <input
                  type="text"
                  required
                  value={dCode}
                  onChange={(e) => setDCode(e.target.value)}
                  placeholder="VD: CNTT"
                  className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-mono uppercase focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <label className="font-semibold text-slate-600 block">Tên Khoa đào tạo</label>
                <input
                  type="text"
                  required
                  value={dName}
                  onChange={(e) => setDName(e.target.value)}
                  placeholder="VD: Công nghệ thông tin"
                  className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            {/* Chuyên ngành section with (+) button */}
            <div className="space-y-2">
              <label className="font-semibold text-slate-600 block">Chuyên ngành</label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={newMajorInput}
                  onChange={(e) => setNewMajorInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddMajorItem();
                    }
                  }}
                  placeholder="Nhập tên chuyên ngành và ấn (+) để thêm..."
                  className="flex-1 bg-white border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <button
                  type="button"
                  onClick={handleAddMajorItem}
                  className="h-9 w-9 rounded-xl bg-blue-600 hover:bg-blue-700 text-white flex items-center justify-center cursor-pointer shrink-0 transition-colors"
                  title="Thêm chuyên ngành"
                  aria-label="Thêm chuyên ngành"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>

              {dMajors.length > 0 ? (
                <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 bg-slate-50/70">
                  {dMajors.map((major, idx) => (
                    <div
                      key={major}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                    >
                      <span className="font-semibold text-slate-800">
                        {idx + 1}. {major}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveMajorItem(major)}
                        className="p-1 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                        title="Xóa chuyên ngành"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-slate-400">
                  Chưa thêm chuyên ngành nào. Nhập tên chuyên ngành và ấn dấu (+) ở trên để thêm.
                </p>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setShowDeptForm(false);
                  setEditingDept(null);
                }}
                className="px-4 py-2 border border-slate-200 text-slate-600 rounded-xl font-semibold hover:bg-slate-50 cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl cursor-pointer"
              >
                {editingDept ? 'Lưu thay đổi' : 'Thêm khoa mới'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Department Toolbar + Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-slate-100 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 flex-1">
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={deptSearch}
                onChange={(e) => setDeptSearch(e.target.value)}
                placeholder="Tìm theo mã khoa, tên khoa, chuyên ngành..."
                className="w-full pl-9 pr-3 py-2 border border-slate-200 bg-white rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-slate-800"
              />
            </div>

            <select
              value={deptStatusFilter}
              onChange={(e) => setDeptStatusFilter(e.target.value as 'ALL' | 'ACTIVE' | 'LOCKED')}
              className="px-3 py-2 border border-slate-200 bg-white rounded-xl text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-800"
            >
              <option value="ALL">Tất cả trạng thái</option>
              <option value="ACTIVE">Đang hoạt động</option>
              <option value="LOCKED">Đã khóa</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-center text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                <th className="px-4 py-3.5 w-28 text-center whitespace-nowrap">Mã khoa</th>
                <th className="px-4 py-3.5 min-w-[180px] text-center">Tên khoa đào tạo</th>
                <th className="px-4 py-3.5 min-w-[200px] text-center">Chuyên ngành</th>
                <th className="px-4 py-3.5 w-24 text-center whitespace-nowrap">Sinh viên</th>
                <th className="px-4 py-3.5 w-24 text-center whitespace-nowrap">Giảng viên</th>
                <th className="px-4 py-3.5 w-24 text-center whitespace-nowrap">Học phần</th>
                <th className="px-4 py-3.5 w-36 text-center whitespace-nowrap">Trạng thái hoạt động</th>
                <th className="px-4 py-3.5 w-44 text-center whitespace-nowrap">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredDepartments.map((dept) => {
                const svCount = students.filter((s) => s.department === dept.name).length;
                const gvCount = teachers.filter((t) => t.department === dept.name).length;
                const hpCount = courses.filter((c) => c.department === dept.name).length;
                const majorsList = dept.majors || [];

                return (
                  <tr key={dept.id} className={`hover:bg-slate-50/70 ${dept.isLocked ? 'bg-red-50/20' : ''}`}>
                    <td className="px-4 py-3.5 align-middle text-center font-mono font-bold text-slate-900 whitespace-nowrap">{dept.code}</td>
                    <td className="px-4 py-3.5 align-middle text-center font-bold text-slate-900">{dept.name}</td>
                    <td className="px-4 py-3.5 align-middle text-center text-slate-600 max-w-xs">
                      {majorsList.length > 0 ? (
                        <div className="space-y-0.5 text-slate-700 leading-relaxed">
                          {majorsList.map((majorName) => (
                            <div key={majorName}>{majorName}</div>
                          ))}
                        </div>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 align-middle text-center font-mono font-semibold text-slate-700 tabular-nums whitespace-nowrap">
                      {svCount}
                    </td>
                    <td className="px-4 py-3.5 align-middle text-center font-mono font-semibold text-slate-700 tabular-nums whitespace-nowrap">
                      {gvCount}
                    </td>
                    <td className="px-4 py-3.5 align-middle text-center font-mono font-semibold text-slate-700 tabular-nums whitespace-nowrap">
                      {hpCount}
                    </td>
                    <td className="px-4 py-3.5 align-middle text-center whitespace-nowrap">
                      {dept.isLocked ? (
                        <span className="inline-flex items-center justify-center gap-1 text-red-700 font-bold">
                          <Lock className="h-3.5 w-3.5" />
                          Đã khóa
                        </span>
                      ) : (
                        <span className="inline-flex items-center justify-center gap-1 text-emerald-700 font-bold">
                          <CheckCircle className="h-3.5 w-3.5" />
                          Hoạt động
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 align-middle text-center whitespace-nowrap">
                      <div className="inline-flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openDeptEdit(dept)}
                          className="px-2.5 py-1 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-600 hover:text-white text-[11px] font-bold cursor-pointer transition-colors"
                          title="Sửa thông tin khoa"
                        >
                          Sửa
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const actionLabel = dept.isLocked ? 'mở khóa' : 'khóa';
                            triggerConfirm(
                              `${dept.isLocked ? 'Mở khóa' : 'Khóa'} khoa đào tạo`,
                              `Bạn có chắc chắn muốn ${actionLabel} Khoa "${dept.name}" (${dept.code})?`,
                              () => {
                                onUpdateDepartment({ ...dept, isLocked: !dept.isLocked });
                                triggerAlert(
                                  'Cập nhật trạng thái khoa',
                                  `Đã ${actionLabel} Khoa "${dept.name}" thành công.`
                                );
                              }
                            );
                          }}
                          className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer transition-colors ${
                            dept.isLocked
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-600 hover:text-white'
                              : 'border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-600 hover:text-white'
                          }`}
                        >
                          {dept.isLocked ? 'Mở khóa' : 'Khóa'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            triggerConfirm(
                              'Xác nhận xóa khoa',
                              `Bạn có chắc chắn muốn xóa Khoa "${dept.name}" (${dept.code}) khỏi hệ thống?${
                                svCount + gvCount + hpCount > 0
                                  ? ` Lưu ý: Hiện có ${svCount} SV, ${gvCount} GV và ${hpCount} học phần đang gắn với tên khoa này.`
                                  : ''
                              }`,
                              () => {
                                onDeleteDepartment(dept.id);
                                triggerAlert('Đã xóa khoa', `Đã xóa Khoa "${dept.name}" khỏi hệ thống.`);
                              }
                            );
                          }}
                          className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-red-600 hover:bg-red-50 hover:border-red-200 cursor-pointer transition-colors"
                          title="Xóa khoa"
                          aria-label="Xóa khoa"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}

              {filteredDepartments.length === 0 && (
                <tr>
                  <td colSpan={8} className="p-10 text-center text-slate-400">
                    Không tìm thấy khoa nào phù hợp bộ lọc.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
