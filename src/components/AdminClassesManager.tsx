/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  Users, Plus, Trash2, Lock, Search, Pencil,
  ArrowLeft, UserPlus, ArrowRightLeft, UserMinus, X, CheckCircle, Download
} from 'lucide-react';
import { AdminClass, Department, Student, Teacher } from '../types.ts';
import { extractCohort } from '../data.ts';
import { computeStudentLockState, formatTeacherNameWithTitle } from '../lib/accountLock.ts';
import { exportTableToExcel } from '../lib/excelExport.ts';
import {
  assignProgramClass,
  findProgramInClass,
  getEffectiveProgramStatus,
  getStudentPrograms,
  isStudentInClass,
  type StudentProgramView,
} from '../lib/studentPrograms.ts';
import DepartmentMajorMegaMenu from './DepartmentMajorMegaMenu.tsx';
import { naturalCompare, sortPeople, PERSON_SORT_OPTIONS, type PersonSortMode } from '../lib/sorting.ts';

interface AdminClassesManagerProps {
  adminClasses: AdminClass[];
  departments: Department[];
  students: Student[];
  teachers: Teacher[];
  onAddAdminClass: (cls: AdminClass) => void;
  onUpdateAdminClass: (cls: AdminClass, previousId?: string) => void;
  onDeleteAdminClass: (classId: string) => void;
  onUpdateStudent: (s: Student) => void;
  triggerConfirm: (title: string, message: string, onConfirm: () => void) => void;
  triggerAlert: (title: string, message: string, onClose?: () => void) => void;
}

export default function AdminClassesManager({
  adminClasses,
  departments,
  students,
  teachers,
  onAddAdminClass,
  onUpdateAdminClass,
  onDeleteAdminClass,
  onUpdateStudent,
  triggerConfirm,
  triggerAlert,
}: AdminClassesManagerProps) {
  // Add / Edit Class modal state
  const [showClassModal, setShowClassModal] = useState(false);
  // Thứ tự sinh viên trong chi tiết lớp: mặc định họ tên A → Z
  const [memberSort, setMemberSort] = useState<PersonSortMode>('NAME_ASC');
  const [editingClass, setEditingClass] = useState<AdminClass | null>(null);
  const [cId, setCId] = useState('');
  const [cName, setCName] = useState('');
  const [cDept, setCDept] = useState('');
  const [cMajor, setCMajor] = useState('');
  const [cCohort, setCCohort] = useState('');
  const [cAdvisorId, setCAdvisorId] = useState('');
  const [cIsLocked, setCIsLocked] = useState(false);

  // List filters: Search, Khoa & Chuyên ngành, Khóa
  const [searchQuery, setSearchQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [majorFilter, setMajorFilter] = useState('ALL');
  const [cohortFilter, setCohortFilter] = useState('ALL');

  // Selected class for Detail view
  const [selectedClassId, setSelectedClassId] = useState<string | null>(null);

  // Detail sub-modals: Add students (from same department) & Transfer class
  const [showAddStudentsModal, setShowAddStudentsModal] = useState(false);
  const [addStudentSearch, setAddStudentSearch] = useState('');
  const [selectedStudentIdsToAdd, setSelectedStudentIdsToAdd] = useState<string[]>([]);

  const [transferStudent, setTransferStudent] = useState<Student | null>(null);
  const [transferProgramId, setTransferProgramId] = useState<string>('');
  const [targetTransferClassId, setTargetTransferClassId] = useState('');

  const deptNames = Array.from(
    new Set([
      ...departments.map((d) => d.name),
      ...adminClasses.map((c) => c.department).filter(Boolean),
      ...students.map((s) => s.department).filter(Boolean),
    ])
  ).sort((a, b) => a.localeCompare(b, 'vi'));

  const getMajorsForDept = (deptName: string) => {
    const matched = departments.find((d) => d.name === deptName);
    const fromStudents = students
      .filter((s) => s.department === deptName && s.major)
      .map((s) => s.major as string);
    const fromClasses = adminClasses
      .filter((c) => c.department === deptName && c.major)
      .map((c) => c.major as string);
    return Array.from(
      new Set([...(matched?.majors || []), ...fromClasses, ...fromStudents].filter(Boolean))
    ).sort((a, b) => a.localeCompare(b, 'vi'));
  };

  const extraMajorsByDept: Record<string, string[]> = {};
  deptNames.forEach((dn) => {
    extraMajorsByDept[dn] = getMajorsForDept(dn);
  });

  const normClassKey = (v?: string) => (v || '').trim().toUpperCase();

  const availableCohorts = Array.from(
    new Set(
      adminClasses
        .filter((c) => deptFilter === 'ALL' || c.department === deptFilter)
        .map((c) => extractCohort(c.id, c.cohort))
        .filter(Boolean)
    )
  ).sort((a, b) => a.localeCompare(b, 'vi'));

  const openCreateClassModal = () => {
    setEditingClass(null);
    setCId('');
    setCName('');
    setCDept(deptNames[0] || '');
    setCMajor('');
    setCCohort('');
    setCAdvisorId(teachers[0]?.id || '');
    setCIsLocked(false);
    setShowClassModal(true);
  };

  const openEditClassModal = (cls: AdminClass) => {
    setEditingClass(cls);
    setCId(cls.id);
    setCName(cls.name);
    setCDept(cls.department || deptNames[0] || '');
    setCMajor(cls.major || '');
    setCCohort(cls.cohort || '');
    setCAdvisorId(cls.advisorTeacherId || '');
    setCIsLocked(Boolean(cls.isLocked));
    setShowClassModal(true);
  };

  const handleClassSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanId = cId.trim().toUpperCase();
    const cleanName = cName.trim();
    const cleanCohort = cCohort.trim().toUpperCase();

    if (!cleanId || !cleanName || !cDept.trim() || !cleanCohort) {
      triggerAlert(
        'Thiếu thông tin',
        'Vui lòng nhập đầy đủ Mã lớp, Tên lớp, Khoa trực thuộc và Khóa sinh viên.'
      );
      return;
    }

    const duplicate = adminClasses.some(
      (c) =>
        c.id.trim().toUpperCase() === cleanId &&
        (!editingClass || c.id !== editingClass.id)
    );
    if (duplicate) {
      triggerAlert(
        'Trùng mã lớp',
        `Mã lớp "${cleanId}" đã tồn tại trên hệ thống. Vui lòng nhập mã lớp khác.`
      );
      return;
    }

    if (editingClass) {
      const updated: AdminClass = {
        ...editingClass,
        id: cleanId,
        name: cleanName,
        department: cDept.trim(),
        major: cMajor.trim() || undefined,
        cohort: cleanCohort,
        advisorTeacherId: cAdvisorId || undefined,
        isLocked: cIsLocked,
      };
      onUpdateAdminClass(updated, editingClass.id);
      if (selectedClassId === editingClass.id) {
        setSelectedClassId(cleanId);
      }
      triggerAlert(
        'Lưu thành công',
        `Đã cập nhật thông tin lớp "${cleanName}" (${cleanId}).`,
        () => {
          setShowClassModal(false);
          setEditingClass(null);
        }
      );
    } else {
      const newCls: AdminClass = {
        id: cleanId,
        name: cleanName,
        department: cDept.trim(),
        major: cMajor.trim() || undefined,
        cohort: cleanCohort,
        advisorTeacherId: cAdvisorId || undefined,
        isLocked: cIsLocked,
        createdAt: new Date().toISOString().split('T')[0],
      };
      onAddAdminClass(newCls);
      triggerAlert(
        'Lưu thành công',
        `Đã tạo mới lớp "${cleanName}" (${cleanId}).`,
        () => {
          setShowClassModal(false);
          setEditingClass(null);
        }
      );
    }
  };

  const selectedClass = selectedClassId
    ? adminClasses.find((c) => c.id === selectedClassId) || null
    : null;

  const classStudents = selectedClass
    ? sortPeople(students.filter((s) => isStudentInClass(s, selectedClass.id)), memberSort)
    : [];

  // Các chương trình (ngành chính hoặc chương trình 2, 3...) thuộc Khoa của lớp và chưa nằm trong lớp này
  const eligibleStudentsToAdd: Array<{ st: Student; program: StudentProgramView; key: string }> = selectedClass
    ? students.flatMap((s) => {
        if (isStudentInClass(s, selectedClass.id)) return [];
        const q = addStudentSearch.trim().toLowerCase();
        const matchSearch =
          !q ||
          s.id.toLowerCase().includes(q) ||
          s.name.toLowerCase().includes(q) ||
          getStudentPrograms(s).some((p) => (p.classId || '').toLowerCase().includes(q));
        if (!matchSearch) return [];
        // Chỉ hiện chương trình CHƯA có lớp hành chính, cùng Khoa (và cùng chuyên ngành nếu lớp có chuyên ngành).
        // Sinh viên đã có lớp muốn sang lớp khác thì dùng nút "Chuyển lớp".
        return getStudentPrograms(s)
          .filter(
            (p) =>
              p.department === selectedClass.department &&
              !(p.classId || '').trim() &&
              (!selectedClass.major || !p.major || p.major === selectedClass.major)
          )
          .map((p) => ({ st: s, program: p, key: `${s.id}::${p.id}` }));
      })
    : [];

  const handleConfirmAddStudentsToClass = () => {
    if (!selectedClass) return;
    if (selectedStudentIdsToAdd.length === 0) {
      triggerAlert('Chưa chọn sinh viên', 'Vui lòng chọn ít nhất một sinh viên để thêm vào lớp.');
      return;
    }
    selectedStudentIdsToAdd.forEach((key) => {
      const [stId, programId] = key.split('::');
      const st = students.find((s) => s.id === stId);
      if (st) {
        onUpdateStudent(
          assignProgramClass(st, programId, {
            ...selectedClass,
            cohort: selectedClass.cohort || extractCohort(selectedClass.id, st.cohort),
          })
        );
      }
    });
    triggerAlert(
      'Thêm sinh viên thành công',
      `Đã thêm ${selectedStudentIdsToAdd.length} sinh viên vào lớp ${selectedClass.id}.`
    );
    setSelectedStudentIdsToAdd([]);
    setShowAddStudentsModal(false);
  };

  const handleConfirmTransferStudent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferStudent) return;
    if (!targetTransferClassId) {
      triggerAlert('Chưa chọn lớp đích', 'Vui lòng chọn lớp hành chính muốn chuyển sinh viên sang.');
      return;
    }
    const targetCls = adminClasses.find((c) => c.id === targetTransferClassId);
    if (!targetCls) return;

    onUpdateStudent(
      assignProgramClass(transferStudent, transferProgramId, {
        ...targetCls,
        cohort: targetCls.cohort || extractCohort(targetCls.id, transferStudent.cohort),
      })
    );

    triggerAlert(
      'Chuyển lớp thành công',
      `Đã chuyển sinh viên ${transferStudent.name} (${transferStudent.id}) sang lớp ${targetCls.id}.`
    );
    setTransferStudent(null);
    setTargetTransferClassId('');
  };

  const advisorFor = (advisorId?: string) =>
    teachers.find((t) => t.id === advisorId) || null;

  const filteredAdminClasses = adminClasses.filter((cls) => {
    const matchDept = deptFilter === 'ALL' || cls.department === deptFilter;
    const matchMajor =
      majorFilter === 'ALL' ||
      (cls.major || '') === majorFilter ||
      students.some(
        (s) =>
          (findProgramInClass(s, cls.id)?.major || '') === majorFilter
      );
    const clsCohort = extractCohort(cls.id, cls.cohort);
    const matchCohort = cohortFilter === 'ALL' || clsCohort === cohortFilter;
    const advisor = advisorFor(cls.advisorTeacherId);
    const q = searchQuery.trim().toLowerCase();
    const matchSearch =
      !q ||
      cls.id.toLowerCase().includes(q) ||
      cls.name.toLowerCase().includes(q) ||
      cls.department.toLowerCase().includes(q) ||
      (cls.major || '').toLowerCase().includes(q) ||
      (advisor && advisor.name.toLowerCase().includes(q));
    return matchDept && matchMajor && matchCohort && matchSearch;
  // Sắp xếp tự nhiên theo tên lớp: "CNTT 1 K24" đứng trước "CNTT 3 K24"
  }).sort((a, b) => naturalCompare(a.name, b.name) || naturalCompare(a.id, b.id));

  const handleExportAdminClassesExcel = async () => {
    await exportTableToExcel({
      fileName: `danh_sach_lop_hanh_chinh_${new Date().toISOString().split('T')[0]}`,
      sheetName: 'Lop hanh chinh',
      title: 'DANH SÁCH LỚP HÀNH CHÍNH',
      subtitle: `Tổng số lớp hành chính: ${filteredAdminClasses.length}`,
      columns: [
        { header: 'STT', key: 'stt', align: 'center', minWidth: 8, maxWidth: 10 },
        { header: 'Mã lớp', key: 'id', align: 'center', minWidth: 16, maxWidth: 22 },
        { header: 'Tên lớp', key: 'name', align: 'left', minWidth: 24, maxWidth: 34 },
        { header: 'Khoa trực thuộc', key: 'department', align: 'left', minWidth: 22, maxWidth: 32 },
        { header: 'Chuyên ngành', key: 'major', align: 'left', minWidth: 20, maxWidth: 30 },
        { header: 'Khóa', key: 'cohort', align: 'center', minWidth: 10, maxWidth: 14 },
        { header: 'Cố vấn học tập', key: 'advisor', align: 'left', minWidth: 22, maxWidth: 32 },
        { header: 'Sĩ số', key: 'count', align: 'center', minWidth: 10, maxWidth: 14 },
        { header: 'Trạng thái', key: 'status', align: 'center', minWidth: 15, maxWidth: 20 },
      ],
      rows: filteredAdminClasses.map((cls, idx) => {
        const advisor = advisorFor(cls.advisorTeacherId);
        const studentCount = students.filter(
          (s) => isStudentInClass(s, cls.id)
        ).length;
        return {
          stt: idx + 1,
          id: cls.id,
          name: cls.name,
          department: cls.department,
          major: cls.major || '—',
          cohort: cls.cohort,
          advisor: advisor ? formatTeacherNameWithTitle(advisor.name, advisor.degree) : 'Chưa phân công',
          count: studentCount,
          status: cls.isLocked ? 'Đã khóa' : 'Hoạt động',
        };
      }),
    });
    triggerAlert('Xuất Excel thành công', `Đã xuất danh sách ${filteredAdminClasses.length} lớp hành chính.`);
  };

  // ==================== DETAIL VIEW OF A SELECTED CLASS ====================
  if (selectedClass) {
    const advisor = advisorFor(selectedClass.advisorTeacherId);

    const handleExportClassStudentsExcel = async () => {
      await exportTableToExcel({
        fileName: `danh_sach_sinh_vien_lop_${selectedClass.id}_${new Date().toISOString().split('T')[0]}`,
        sheetName: `Lop ${selectedClass.id}`,
        title: `DANH SÁCH SINH VIÊN LỚP HÀNH CHÍNH ${selectedClass.name.toUpperCase()} (${selectedClass.id})`,
        subtitle: `Khoa: ${selectedClass.department} · Chuyên ngành: ${selectedClass.major || 'Không chia chuyên ngành'} · Khóa: ${selectedClass.cohort} · Sĩ số: ${classStudents.length} sinh viên`,
        columns: [
          { header: 'STT', key: 'stt', align: 'center', minWidth: 8, maxWidth: 10 },
          { header: 'Mã SV', key: 'id', align: 'center', minWidth: 14, maxWidth: 18 },
          { header: 'Họ và Tên', key: 'name', align: 'left', minWidth: 22, maxWidth: 32 },
          { header: 'Chuyên ngành', key: 'major', align: 'left', minWidth: 20, maxWidth: 30 },
          { header: 'Email trường cấp', key: 'email', align: 'left', minWidth: 24, maxWidth: 34 },
          { header: 'Số điện thoại', key: 'phone', align: 'center', minWidth: 14, maxWidth: 18 },
          { header: 'Trạng thái học tập', key: 'academicStatus', align: 'center', minWidth: 18, maxWidth: 24 },
          { header: 'Tài khoản', key: 'accountStatus', align: 'center', minWidth: 14, maxWidth: 18 },
        ],
        rows: classStudents.map((st, idx) => {
          const lockInfo = computeStudentLockState(st);
          const program = findProgramInClass(st, selectedClass.id);
          const programStatus = program ? getEffectiveProgramStatus(st, program) : null;
          return {
            stt: idx + 1,
            id: st.id,
            name: st.name,
            major: program?.major || selectedClass.major || '—',
            email: st.email || '—',
            phone: st.phone || '—',
            academicStatus: programStatus
              ? `${programStatus.status}${programStatus.lockedByPrimary ? ' (khóa theo ngành chính)' : ''}`
              : lockInfo.academicStatus,
            accountStatus: lockInfo.isLocked ? 'Đã khóa' : 'Hoạt động',
          };
        }),
      });
      triggerAlert('Xuất Excel thành công', `Đã xuất ${classStudents.length} sinh viên của lớp ${selectedClass.id}.`);
    };

    return (
      <div className="space-y-6">
        <div className="bg-white p-5 border border-slate-200 rounded-2xl flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div className="flex items-start gap-3">
            <button
              type="button"
              onClick={() => setSelectedClassId(null)}
              className="mt-0.5 p-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 cursor-pointer shrink-0"
              title="Quay lại danh sách lớp"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h3 className="text-lg font-extrabold text-slate-900">
                  Chi tiết lớp: {selectedClass.name}
                </h3>
                <span className="font-mono text-xs font-bold text-slate-600">
                  {selectedClass.id}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Khoa {selectedClass.department}
                {selectedClass.major ? ` · Ngành ${selectedClass.major}` : ''} · Khóa {selectedClass.cohort}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => void handleExportClassStudentsExcel()}
              className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Download className="h-3.5 w-3.5" />
              Xuất file Excel
            </button>
            <button
              type="button"
              onClick={() => {
                setAddStudentSearch('');
                setSelectedStudentIdsToAdd([]);
                setShowAddStudentsModal(true);
              }}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer"
            >
              <UserPlus className="h-4 w-4" />
              Thêm sinh viên
            </button>
          </div>
        </div>

        {/* General Class Info + Total Students */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <span className="text-[11px] font-semibold text-slate-500 block">Mã &amp; Tên lớp</span>
            <span className="text-sm font-extrabold text-slate-900 mt-1 block">{selectedClass.name}</span>
            <span className="text-xs font-mono text-slate-500 mt-0.5 block">{selectedClass.id}</span>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <span className="text-[11px] font-semibold text-slate-500 block">Khoa / Chuyên ngành / Khóa</span>
            <span className="text-sm font-bold text-slate-900 mt-1 block">{selectedClass.department}</span>
            <span className="text-xs text-slate-600 mt-0.5 block">
              Chuyên ngành: <strong className="text-slate-800">{selectedClass.major || 'Không chia chuyên ngành'}</strong>
            </span>
            <span className="text-xs text-slate-500 mt-0.5 block">
              Khóa {selectedClass.cohort}
            </span>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <span className="text-[11px] font-semibold text-slate-500 block">Cố vấn học tập</span>
            <span className="text-sm font-bold text-slate-900 mt-1 block">
              {advisor ? formatTeacherNameWithTitle(advisor.name, advisor.degree) : 'Chưa phân công'}
            </span>
            <span className="text-xs font-mono text-slate-500 mt-0.5 block">
              {advisor ? advisor.email || '—' : '—'}
            </span>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <span className="text-[11px] font-semibold text-slate-500 block">Tổng số sinh viên</span>
            <div className="flex items-baseline justify-between mt-1">
              <span className="text-2xl font-extrabold text-blue-600 tabular-nums">
                {classStudents.length}
              </span>
              <span className="text-xs font-medium text-slate-400">sinh viên</span>
            </div>
          </div>
        </div>

        {/* Students in Class Table */}
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="p-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between gap-2">
            <div className="text-xs font-bold text-slate-800">
              Danh sách sinh viên thuộc lớp {selectedClass.id} ({classStudents.length} sinh viên)
            </div>
            <select
              value={memberSort}
              onChange={(e) => setMemberSort(e.target.value as PersonSortMode)}
              className="px-3 py-1.5 border border-slate-200 bg-white rounded-lg text-xs font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
              title="Thứ tự sắp xếp"
            >
              {PERSON_SORT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>Sắp xếp: {o.label}</option>
              ))}
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-center text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                  <th className="px-4 py-3.5 w-28 text-center whitespace-nowrap">Mã SV</th>
                  <th className="px-4 py-3.5 min-w-[170px] text-center">Họ và Tên</th>
                  <th className="px-4 py-3.5 min-w-[160px] text-center">Chuyên ngành</th>
                  <th className="px-4 py-3.5 min-w-[200px] text-center">Email / SĐT</th>
                  <th className="px-4 py-3.5 w-40 text-center whitespace-nowrap">Trạng thái học tập</th>
                  <th className="px-4 py-3.5 w-32 text-center whitespace-nowrap">Tài khoản</th>
                  <th className="px-4 py-3.5 w-56 text-center whitespace-nowrap">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {classStudents.map((st) => {
                  const lockInfo = computeStudentLockState(st);
                  const program = findProgramInClass(st, selectedClass.id);
                  const programStatus = program ? getEffectiveProgramStatus(st, program) : null;
                  return (
                    <tr key={st.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3.5 align-middle text-center font-mono font-bold text-slate-900 whitespace-nowrap">{st.id}</td>
                      <td className="px-4 py-3.5 align-middle text-center font-bold text-slate-900">{st.name}</td>
                      <td className="px-4 py-3.5 align-middle text-center text-slate-600">
                        {program?.major || selectedClass.major || <span className="text-slate-400">—</span>}
                        {program && !program.isPrimary && (
                          <div className="text-[10px] font-bold text-indigo-600 mt-0.5">{program.label}</div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 align-middle text-center text-slate-600">
                        <div>{st.email || '—'}</div>
                        <div className="text-[11px] font-mono text-slate-400">{st.phone || '—'}</div>
                      </td>
                      <td className="px-4 py-3.5 align-middle text-center whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            programStatus?.isLocked
                              ? 'text-red-700'
                              : programStatus?.status === 'Tạm nghỉ'
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                          }`}
                        >
                          {programStatus?.status || lockInfo.academicStatus}
                        </span>
                        {programStatus?.lockedByPrimary && (
                          <div className="text-[10px] text-red-600 font-semibold">Khóa theo ngành chính</div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 align-middle text-center whitespace-nowrap">
                        <span className={`font-bold ${lockInfo.isLocked ? 'text-red-600' : 'text-emerald-700'}`}>
                          {lockInfo.isLocked ? 'Đã khóa' : 'Hoạt động'}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 align-middle text-center whitespace-nowrap">
                        <div className="inline-flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              const otherClasses = adminClasses.filter((c) => c.id !== selectedClass.id);
                              if (otherClasses.length === 0) {
                                triggerAlert(
                                  'Chưa có lớp khác',
                                  'Hiện tại chưa có lớp hành chính khác để chuyển sinh viên sang.'
                                );
                                return;
                              }
                              setTransferStudent(st);
                              setTransferProgramId(program?.id || 'PRIMARY');
                              setTargetTransferClassId(otherClasses[0].id);
                            }}
                            className="px-2.5 py-1 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-600 hover:text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <ArrowRightLeft className="h-3 w-3" />
                            Chuyển lớp
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              triggerConfirm(
                                'Xác nhận gỡ sinh viên khỏi lớp',
                                `Bạn có chắc chắn muốn gỡ sinh viên ${st.name} (${st.id}) khỏi lớp ${selectedClass.id}?`,
                                () => {
                                  onUpdateStudent(assignProgramClass(st, program?.id || 'PRIMARY', null));
                                  triggerAlert(
                                    'Đã gỡ sinh viên khỏi lớp',
                                    `Đã gỡ sinh viên ${st.name} (${st.id}) khỏi lớp ${selectedClass.id}.`
                                  );
                                }
                              );
                            }}
                            className="px-2.5 py-1 rounded-lg border border-red-200 bg-red-50 text-red-700 hover:bg-red-600 hover:text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <UserMinus className="h-3 w-3" />
                            Gỡ khỏi lớp
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}

                {classStudents.length === 0 && (
                  <tr>
                    <td colSpan={7} className="p-10 text-center text-slate-400">
                      Lớp hiện chưa có sinh viên nào. Nhấn &quot;Thêm sinh viên&quot; để bổ sung sinh viên thuộc khoa {selectedClass.department}.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Modal: Add students from same department */}
        {showAddStudentsModal && (
          <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white border border-slate-200 rounded-2xl max-w-2xl w-full p-6 shadow-2xl space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h4 className="text-sm font-extrabold text-slate-900">
                    Thêm sinh viên vào lớp {selectedClass.id}
                  </h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Chỉ hiển thị sinh viên thuộc khoa {selectedClass.department}
                    {selectedClass.major ? ` (chuyên ngành ${selectedClass.major})` : ''} chưa được phân lớp hành chính.
                    Sinh viên đã có lớp muốn sang lớp này: dùng nút &quot;Chuyển lớp&quot; ở lớp hiện tại.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAddStudentsModal(false)}
                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={addStudentSearch}
                  onChange={(e) => setAddStudentSearch(e.target.value)}
                  placeholder="Tìm sinh viên theo mã SV, họ tên, lớp hiện tại..."
                  className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="max-h-72 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
                {eligibleStudentsToAdd.map(({ st, program, key }) => {
                  const checked = selectedStudentIdsToAdd.includes(key);
                  const programStatus = getEffectiveProgramStatus(st, program);
                  return (
                    <label
                      key={key}
                      className="flex items-center justify-between gap-3 p-3 hover:bg-slate-50 cursor-pointer text-xs"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedStudentIdsToAdd((prev) => [...prev, key]);
                            } else {
                              setSelectedStudentIdsToAdd((prev) => prev.filter((id) => id !== key));
                            }
                          }}
                          className="h-4 w-4 rounded text-blue-600 cursor-pointer"
                        />
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900">
                            {st.name} <span className="font-mono text-slate-500">({st.id})</span>
                            <span
                              className={`ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                program.isPrimary ? 'bg-blue-50 text-blue-700' : 'bg-indigo-50 text-indigo-700'
                              }`}
                            >
                              {program.label}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {program.major ? `Chuyên ngành: ${program.major} · ` : ''}
                            {program.cohort ? `Khóa: ${program.cohort} · ` : ''}
                            Lớp hiện tại: {program.classId || 'Chưa phân lớp'} · Trạng thái: {programStatus.status}
                            {programStatus.lockedByPrimary ? ' (khóa theo ngành chính)' : ''}
                          </div>
                        </div>
                      </div>
                    </label>
                  );
                })}

                {eligibleStudentsToAdd.length === 0 && (
                  <div className="p-8 text-center text-xs text-slate-400">
                    Không còn sinh viên nào thuộc khoa {selectedClass.department} chưa được phân lớp.
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                <span className="text-xs text-slate-500">
                  Đã chọn <strong className="text-slate-900">{selectedStudentIdsToAdd.length}</strong> sinh viên
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddStudentsModal(false)}
                    className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmAddStudentsToClass}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold cursor-pointer"
                  >
                    Xác nhận thêm vào lớp
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Modal: Transfer student to another class */}
        {transferStudent && (
          <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
            <form
              noValidate
              onSubmit={handleConfirmTransferStudent}
              className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 text-xs"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h4 className="text-sm font-extrabold text-slate-900">Chuyển lớp sinh viên</h4>
                <button
                  type="button"
                  onClick={() => setTransferStudent(null)}
                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1">
                <div className="font-bold text-slate-900">
                  {transferStudent.name} ({transferStudent.id})
                </div>
                <div className="text-slate-500">
                  Lớp hiện tại: <strong className="text-slate-800">{selectedClass.id}</strong>
                </div>
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-slate-600 block">Chọn lớp đích</label>
                <select
                  required
                  value={targetTransferClassId}
                  onChange={(e) => setTargetTransferClassId(e.target.value)}
                  className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {adminClasses
                    .filter((c) => c.id !== selectedClass.id)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.id} - {c.name} ({c.department})
                      </option>
                    ))}
                </select>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setTransferStudent(null)}
                  className="px-4 py-2 border border-slate-200 rounded-xl font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold cursor-pointer"
                >
                  Xác nhận chuyển lớp
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Reuse Edit Class Modal when editing from detail screen */}
        {showClassModal && renderClassModal()}
      </div>
    );
  }

  function renderClassModal() {
    return (
      <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
        <div className="bg-white border border-slate-200 rounded-2xl max-w-xl w-full p-6 shadow-2xl space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h4 className="font-extrabold text-slate-900 text-sm">
              {editingClass ? `Cập nhật thông tin lớp: ${editingClass.id}` : 'Thêm lớp hành chính mới'}
            </h4>
            <button
              type="button"
              onClick={() => {
                setShowClassModal(false);
                setEditingClass(null);
              }}
              className="text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <form noValidate onSubmit={handleClassSubmit} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="font-semibold text-slate-600 block">Mã lớp</label>
                <input
                  type="text"
                  required
                  value={cId}
                  onChange={(e) => setCId(e.target.value)}
                  placeholder="VD: K21.CNTT.B"
                  className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-mono uppercase focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-slate-600 block">Khóa sinh viên</label>
                <input
                  type="text"
                  required
                  value={cCohort}
                  onChange={(e) => setCCohort(e.target.value.toUpperCase())}
                  placeholder="VD: K21"
                  className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-mono uppercase focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-slate-600 block">Tên lớp</label>
              <input
                type="text"
                required
                value={cName}
                onChange={(e) => setCName(e.target.value)}
                placeholder="VD: Công nghệ thông tin K21B"
                className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="font-semibold text-slate-600 block">Khoa trực thuộc</label>
                <select
                  required
                  value={cDept}
                  onChange={(e) => {
                    const nextDept = e.target.value;
                    setCDept(nextDept);
                    const nextMajors = getMajorsForDept(nextDept);
                    if (!nextMajors.includes(cMajor)) {
                      setCMajor('');
                    }
                  }}
                  className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">-- Chọn Khoa --</option>
                  {cDept && !deptNames.includes(cDept) && (
                    <option value={cDept}>{cDept}</option>
                  )}
                  {deptNames.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
                {deptNames.length === 0 && (
                  <p className="text-[11px] text-amber-700 font-medium">
                    Chưa có Khoa nào. Vui lòng tạo Khoa trong mục Quản lý Khoa trước.
                  </p>
                )}
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-slate-600 block">Chuyên ngành</label>
                <select
                  value={cMajor}
                  onChange={(e) => setCMajor(e.target.value)}
                  disabled={!cDept || (getMajorsForDept(cDept).length === 0 && !cMajor)}
                  className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-slate-50 disabled:text-slate-400"
                >
                  <option value="">
                    {getMajorsForDept(cDept).length > 0
                      ? '-- Chọn chuyên ngành (nếu có) --'
                      : '-- Khoa không chia chuyên ngành --'}
                  </option>
                  {cMajor && !getMajorsForDept(cDept).includes(cMajor) && (
                    <option value={cMajor}>{cMajor}</option>
                  )}
                  {getMajorsForDept(cDept).map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1 sm:col-span-2">
                <label className="font-semibold text-slate-600 block">Cố vấn học tập</label>
                <select
                  value={cAdvisorId}
                  onChange={(e) => setCAdvisorId(e.target.value)}
                  className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">-- Chưa chọn cố vấn --</option>
                  {teachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {formatTeacherNameWithTitle(t.name, t.degree)} ({t.department})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setShowClassModal(false);
                  setEditingClass(null);
                }}
                className="px-4 py-2 border border-slate-200 text-slate-600 rounded-xl font-semibold hover:bg-slate-50 cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl cursor-pointer"
              >
                {editingClass ? 'Lưu thay đổi' : 'Thêm lớp'}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  // ==================== CLASS LIST VIEW ====================
  return (
    <div className="space-y-6">
      <div className="bg-white p-5 border border-slate-200 rounded-2xl flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h3 className="text-lg font-extrabold text-slate-900">Quản lý Lớp hành chính</h3>
          <p className="text-xs text-slate-500 mt-1">
            Quản lý danh sách lớp sinh viên theo Khoa, Khóa, Cố vấn học tập và điều chuyển sinh viên giữa các lớp.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <button
            type="button"
            onClick={() => void handleExportAdminClassesExcel()}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
          >
            <Download className="h-4 w-4" />
            Xuất file Excel
          </button>
          <button
            type="button"
            onClick={openCreateClassModal}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <Plus className="h-4 w-4" />
            Thêm lớp
          </button>
        </div>
      </div>

      {/* Summary KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold text-slate-500 block">Tổng số Lớp</span>
            <span className="text-2xl font-extrabold text-slate-900 tabular-nums mt-0.5 block">
              {adminClasses.length}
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
              {adminClasses.filter((c) => !c.isLocked).length}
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
              {adminClasses.filter((c) => c.isLocked).length}
            </span>
          </div>
          <div className="p-2.5 bg-red-50 text-red-600 rounded-xl">
            <Lock className="h-5 w-5" />
          </div>
        </div>
      </div>

      {/* Filter Toolbar: Tìm kiếm, Khoa & Chuyên ngành, Khóa */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-center">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm mã lớp, tên lớp, cố vấn..."
              className="w-full pl-9 pr-3 py-2 border border-slate-200 bg-slate-50 focus:bg-white rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-slate-800"
            />
          </div>

          <DepartmentMajorMegaMenu
            departments={departments}
            extraDeptNames={deptNames}
            extraMajorsByDept={extraMajorsByDept}
            selectedDept={deptFilter}
            selectedMajor={majorFilter}
            allValue="ALL"
            onChange={(nextDept, nextMajor) => {
              setDeptFilter(nextDept);
              setMajorFilter(nextMajor);
              setCohortFilter('ALL');
            }}
            placeholder="-- Tất cả Khoa & Chuyên ngành --"
          />

          <select
            value={cohortFilter}
            onChange={(e) => setCohortFilter(e.target.value)}
            className="w-full px-3 py-2 border border-slate-200 bg-white rounded-xl text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-800"
          >
            <option value="ALL">-- Tất cả Khóa --</option>
            {availableCohorts.map((coh) => (
              <option key={coh} value={coh}>
                Khóa {coh}
              </option>
            ))}
          </select>

          <div className="flex items-center justify-between sm:justify-end gap-2 text-xs">
            <span className="text-slate-500 font-medium tabular-nums">
              Hiển thị <strong className="text-slate-900">{filteredAdminClasses.length}</strong>/{adminClasses.length} lớp
            </span>
            {(searchQuery || deptFilter !== 'ALL' || majorFilter !== 'ALL' || cohortFilter !== 'ALL') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setDeptFilter('ALL');
                  setMajorFilter('ALL');
                  setCohortFilter('ALL');
                }}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 font-bold cursor-pointer"
              >
                Đặt lại
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Classes Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-center text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                <th className="px-4 py-3.5 w-32 text-center whitespace-nowrap">Mã lớp</th>
                <th className="px-4 py-3.5 min-w-[170px] text-center">Tên lớp</th>
                <th className="px-4 py-3.5 min-w-[160px] text-center">Khoa</th>
                <th className="px-4 py-3.5 min-w-[170px] text-center">Chuyên ngành</th>
                <th className="px-4 py-3.5 w-24 text-center whitespace-nowrap">Khóa</th>
                <th className="px-4 py-3.5 min-w-[170px] text-center">Cố vấn học tập</th>
                <th className="px-4 py-3.5 w-20 text-center whitespace-nowrap">Sĩ số</th>
                <th className="px-4 py-3.5 w-32 text-center whitespace-nowrap">Trạng thái</th>
                <th className="px-4 py-3.5 w-48 text-center whitespace-nowrap">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredAdminClasses.map((cls) => {
                const advisor = advisorFor(cls.advisorTeacherId);
                const studentCount = students.filter(
                  (s) => isStudentInClass(s, cls.id)
                ).length;

                return (
                  <tr
                    key={cls.id}
                    onClick={() => setSelectedClassId(cls.id)}
                    className={`hover:bg-slate-50/80 cursor-pointer ${
                      cls.isLocked ? 'bg-red-50/20' : ''
                    }`}
                  >
                    <td className="px-4 py-3.5 align-middle text-center font-mono font-bold text-blue-700 whitespace-nowrap">{cls.id}</td>
                    <td className="px-4 py-3.5 align-middle text-center font-bold text-slate-900">{cls.name}</td>
                    <td className="px-4 py-3.5 align-middle text-center text-slate-700 font-medium">
                      {cls.department}
                    </td>
                    <td className="px-4 py-3.5 align-middle text-center text-slate-600">
                      {cls.major ? (
                        <span className="font-medium text-slate-700">{cls.major}</span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 align-middle text-center font-mono font-semibold text-slate-700 whitespace-nowrap">{cls.cohort}</td>
                    <td className="px-4 py-3.5 align-middle text-center text-slate-700">
                      {advisor ? formatTeacherNameWithTitle(advisor.name, advisor.degree) : 'Chưa phân công'}
                    </td>
                    <td className="px-4 py-3.5 align-middle text-center font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                      {studentCount}
                    </td>
                    <td className="px-4 py-3.5 align-middle text-center whitespace-nowrap">
                      {cls.isLocked ? (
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
                    <td
                      className="px-4 py-3.5 align-middle text-center whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditClassModal(cls)}
                          className="px-2.5 py-1 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-600 hover:text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                          title="Sửa thông tin lớp"
                        >
                          <Pencil className="h-3 w-3" />
                          Sửa
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const actionLabel = cls.isLocked ? 'mở khóa' : 'khóa';
                            triggerConfirm(
                              `${cls.isLocked ? 'Mở khóa' : 'Khóa'} lớp hành chính`,
                              `Bạn có chắc chắn muốn ${actionLabel} lớp "${cls.name}" (${cls.id})?`,
                              () => {
                                onUpdateAdminClass({ ...cls, isLocked: !cls.isLocked });
                                triggerAlert(
                                  'Cập nhật trạng thái lớp',
                                  `Đã ${actionLabel} lớp "${cls.name}" (${cls.id}).`
                                );
                              }
                            );
                          }}
                          className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer transition-colors ${
                            cls.isLocked
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-600 hover:text-white'
                              : 'border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-600 hover:text-white'
                          }`}
                        >
                          {cls.isLocked ? 'Mở khóa' : 'Khóa'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            triggerConfirm(
                              'Xác nhận xóa lớp',
                              `Bạn có chắc chắn muốn xóa lớp "${cls.name}" (${cls.id}) khỏi hệ thống?${
                                studentCount > 0
                                  ? ` Hiện có ${studentCount} sinh viên thuộc lớp này (sẽ chuyển sang chưa xếp lớp).`
                                  : ''
                              }`,
                              () => {
                                onDeleteAdminClass(cls.id);
                                triggerAlert('Đã xóa lớp', `Đã xóa lớp "${cls.name}" (${cls.id}).`);
                              }
                            );
                          }}
                          className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-red-600 hover:bg-red-50 hover:border-red-200 cursor-pointer transition-colors"
                          title="Xóa lớp"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}

              {filteredAdminClasses.length === 0 && (
                <tr>
                  <td colSpan={9} className="p-10 text-center text-slate-400">
                    {adminClasses.length === 0
                      ? 'Chưa có lớp hành chính nào trong hệ thống.'
                      : 'Không tìm thấy lớp hành chính nào phù hợp bộ lọc.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showClassModal && renderClassModal()}
    </div>
  );
}
