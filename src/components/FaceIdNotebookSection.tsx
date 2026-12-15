/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef } from 'react';
import {
  Users, ShieldCheck, Database, Search, Download, Check, AlertCircle,
  Trash2, History, Upload, X, ArrowLeft, CheckCircle, AlertTriangle,
  ScanFace, RefreshCw, UserCheck, Calendar, Link as LinkIcon
} from 'lucide-react';
import {
  Student, Department, FaceAngleKey, FaceAngleSampleRecord,
  FaceCollectionHistoryEntry, FaceRecognitionLog
} from '../types.ts';
import { extractCohort } from '../data.ts';
import { registerFace, deleteFace as deleteFaceOnServer, resolveFaceImageUrl } from '../lib/faceApi.ts';
import { analyzeUploadedFaceImage, readFileAsDataUrl, FaceImageQualityResult } from '../lib/faceImageQuality.ts';
import { exportTableToExcel } from '../lib/excelExport.ts';

/** Thu nhỏ ảnh mẫu (để lưu trong hồ sơ, tránh vượt giới hạn 1MB/bản ghi của Firestore). */
function shrinkDataUrl(dataUrl: string, maxSide = 240, quality = 0.72): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return resolve(dataUrl);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

const FACE_ANGLES: { key: FaceAngleKey; label: string; hint: string }[] = [
  { key: 'front', label: 'Ảnh chính diện', hint: 'Nhìn thẳng trực diện vào ống kính' },
  { key: 'left', label: 'Ảnh góc trái', hint: 'Nghiêng nhẹ khuôn mặt sang trái (~15-30°)' },
  { key: 'right', label: 'Ảnh góc phải', hint: 'Nghiêng nhẹ khuôn mặt sang phải (~15-30°)' },
  { key: 'top', label: 'Ảnh góc trên', hint: 'Ngẩng nhẹ mặt lên trên (~10-20°)' },
  { key: 'bottom', label: 'Ảnh góc dưới', hint: 'Cúi nhẹ mặt xuống dưới (~10-20°)' },
];

interface UploadedAngleState {
  dataUrl: string;
  fileName: string;
  analyzing: boolean;
  quality?: FaceImageQualityResult;
}

interface FaceIdNotebookSectionProps {
  students: Student[];
  departments: Department[];
  onUpdateStudent: (s: Student) => void;
  onDeleteFacePattern: (studentId: string) => void;
  onLogFaceRecognition?: (log: FaceRecognitionLog) => void;
  triggerConfirm: (title: string, message: string, onConfirm: () => void) => void;
  triggerAlert: (title: string, message: string) => void;
}

export default function FaceIdNotebookSection({
  students,
  departments,
  onUpdateStudent,
  onDeleteFacePattern,
  onLogFaceRecognition,
  triggerConfirm,
  triggerAlert,
}: FaceIdNotebookSectionProps) {
  // Search & filter states (Khoa, Khóa, Lớp, Từ khóa, Chưa có Face ID)
  const [searchQuery, setSearchQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [cohortFilter, setCohortFilter] = useState('');
  const [classFilter, setClassFilter] = useState('');
  const [unregisteredOnly, setUnregisteredOnly] = useState(false);

  // Active sub-mode: list view vs inline collection view
  const [collectingStudentId, setCollectingStudentId] = useState<string | null>(null);

  // Collection form states
  const [collectionDate, setCollectionDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [collectorName, setCollectorName] = useState('Cán bộ đào tạo (ADM-955)');
  const [uploadedAngles, setUploadedAngles] = useState<Partial<Record<FaceAngleKey, UploadedAngleState>>>({});
  const [isExtracting, setIsExtracting] = useState(false);
  const [highlightedFailedAngle, setHighlightedFailedAngle] = useState<FaceAngleKey | null>(null);
  const [collectionResult, setCollectionResult] = useState<{
    status: 'SUCCESS' | 'FAILED';
    message: string;
    reason?: string;
    failedAngleKey?: FaceAngleKey;
    featureSummary?: string;
  } | null>(null);

  // History modal state
  const [historyStudentId, setHistoryStudentId] = useState<string | null>(null);

  // Per-angle URL link inputs in Face ID collection view
  const [angleUrlInputs, setAngleUrlInputs] = useState<Partial<Record<FaceAngleKey, string>>>({});

  const angleCardRefs = useRef<Partial<Record<FaceAngleKey, HTMLDivElement | null>>>({});

  // Build dropdown options
  const availableDepts = Array.from(
    new Set([
      ...departments.map((d) => d.name),
      ...students.map((s) => s.department).filter(Boolean),
    ])
  ).sort((a, b) => a.localeCompare(b, 'vi'));

  const availableCohorts = Array.from(
    new Set(
      students
        .filter((s) => !deptFilter || s.department === deptFilter)
        .map((s) => extractCohort(s.classId, s.cohort))
        .filter(Boolean)
    )
  ).sort();

  const availableClasses = Array.from(
    new Set(
      students
        .filter((s) => {
          const matchDept = !deptFilter || s.department === deptFilter;
          const matchCohort = !cohortFilter || extractCohort(s.classId, s.cohort) === cohortFilter;
          return matchDept && matchCohort;
        })
        .map((s) => s.classId)
        .filter(Boolean)
    )
  ).sort((a, b) => a.localeCompare(b, 'vi'));

  const filteredStudents = students
    .filter((s) => {
      const q = searchQuery.trim().toLowerCase();
      const matchesQuery =
        !q ||
        s.name.toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q) ||
        s.classId.toLowerCase().includes(q);
      const matchesDept = !deptFilter || s.department === deptFilter;
      const matchesCohort = !cohortFilter || extractCohort(s.classId, s.cohort) === cohortFilter;
      const matchesClass = !classFilter || s.classId === classFilter;
      const matchesUnregistered = !unregisteredOnly || !s.facialTemplateRegistered;
      return matchesQuery && matchesDept && matchesCohort && matchesClass && matchesUnregistered;
    })
    .sort((a, b) => {
      const depCmp = (a.department || '').localeCompare(b.department || '', 'vi');
      if (depCmp !== 0) return depCmp;
      const clsCmp = (a.classId || '').localeCompare(b.classId || '', 'vi');
      if (clsCmp !== 0) return clsCmp;
      return (a.name || '').localeCompare(b.name || '', 'vi');
    });

  const totalStudentsCount = students.length;
  const registeredCount = students.filter((s) => s.facialTemplateRegistered).length;
  const registeredPercentage =
    totalStudentsCount > 0 ? Math.round((registeredCount / totalStudentsCount) * 100) : 0;

  // Export Face ID handbook to Excel (.xlsx)
  const handleExportFaceIdToExcel = async () => {
    await exportTableToExcel({
      fileName: `so_tay_face_id_ehpuni_${new Date().toISOString().split('T')[0]}`,
      sheetName: 'So tay Face ID',
      title: 'SỔ TAY FACE ID & TÌNH TRẠNG ĐĂNG KÝ KHUÔN MẶT SINH VIÊN',
      subtitle: `Tổng số bản ghi xuất: ${filteredStudents.length} sinh viên`,
      columns: [
        { header: 'STT', key: 'stt', align: 'center', minWidth: 8, maxWidth: 10 },
        { header: 'Mã sinh viên', key: 'id', align: 'center', minWidth: 15, maxWidth: 18 },
        { header: 'Họ và Tên', key: 'name', align: 'left', minWidth: 22, maxWidth: 32 },
        { header: 'Khóa', key: 'cohort', align: 'center', minWidth: 10, maxWidth: 12 },
        { header: 'Lớp hành chính', key: 'classId', align: 'center', minWidth: 16, maxWidth: 22 },
        { header: 'Khoa đào tạo', key: 'department', align: 'left', minWidth: 22, maxWidth: 32 },
        { header: 'Trạng thái Face ID', key: 'status', align: 'center', minWidth: 18, maxWidth: 22 },
        { header: 'Đặc trưng Face ID', key: 'feature', align: 'left', minWidth: 24, maxWidth: 32 },
        { header: 'Ngày thu mẫu', key: 'regDate', align: 'center', minWidth: 16, maxWidth: 20 },
      ],
      rows: filteredStudents.map((st, idx) => ({
        stt: idx + 1,
        id: st.id,
        name: st.name,
        cohort: extractCohort(st.classId, st.cohort) || '—',
        classId: st.classId || 'Chưa xếp lớp',
        department: st.department || '—',
        status: st.facialTemplateRegistered ? 'Đã đăng ký Face ID' : 'Chưa đăng ký Face ID',
        feature: st.facialTemplateRegistered ? '128-D Deep Embedding (5 góc)' : 'Chưa có dữ liệu mẫu',
        regDate: st.facialRegisteredAt
          ? new Date(st.facialRegisteredAt).toLocaleDateString('vi-VN')
          : 'Chưa có',
      })),
    });
    triggerAlert('Xuất Excel thành công', `Đã trích xuất ${filteredStudents.length} sinh viên từ Sổ tay Face ID.`);
  };

  // Start inline collection for a student
  const handleStartCollection = (student: Student) => {
    setCollectingStudentId(student.id);
    setCollectionDate(new Date().toISOString().split('T')[0]);
    setCollectorName('Cán bộ đào tạo (ADM-955)');
    setUploadedAngles({});
    setAngleUrlInputs({});
    setCollectionResult(null);
    setHighlightedFailedAngle(null);
    setIsExtracting(false);
  };

  // Handle single angle file upload + quality & face validation
  const handleAngleFileUpload = async (angleKey: FaceAngleKey, file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      triggerAlert('Định dạng không hợp lệ', 'Vui lòng chọn tệp hình ảnh (.jpg, .png, .webp).');
      return;
    }

    setHighlightedFailedAngle(null);
    setCollectionResult(null);

    try {
      const dataUrl = await readFileAsDataUrl(file);
      setUploadedAngles((prev) => ({
        ...prev,
        [angleKey]: { dataUrl, fileName: file.name, analyzing: true },
      }));

      const quality = await analyzeUploadedFaceImage(dataUrl);
      setUploadedAngles((prev) => ({
        ...prev,
        [angleKey]: {
          dataUrl,
          fileName: file.name,
          analyzing: false,
          quality,
        },
      }));
    } catch (err) {
      setUploadedAngles((prev) => {
        const next = { ...prev };
        delete next[angleKey];
        return next;
      });
      triggerAlert('Lỗi đọc ảnh', err instanceof Error ? err.message : 'Không thể đọc tệp ảnh.');
    }
  };

  // Handle single angle image link attachment + quality & face validation
  const handleAngleUrlUpload = async (angleKey: FaceAngleKey) => {
    const rawUrl = (angleUrlInputs[angleKey] || '').trim();
    if (!rawUrl) {
      triggerAlert('Thiếu liên kết ảnh', 'Vui lòng dán đường dẫn (URL) ảnh hợp lệ.');
      return;
    }
    if (!/^https?:\/\/.+/i.test(rawUrl) && !rawUrl.startsWith('data:image/')) {
      triggerAlert('Liên kết không hợp lệ', 'Đường dẫn ảnh phải bắt đầu bằng http://, https:// hoặc data:image/.');
      return;
    }

    setHighlightedFailedAngle(null);
    setCollectionResult(null);
    setUploadedAngles((prev) => ({
      ...prev,
      [angleKey]: { dataUrl: rawUrl, fileName: 'Liên kết ảnh', analyzing: true },
    }));

    try {
      const quality = await analyzeUploadedFaceImage(rawUrl);
      setUploadedAngles((prev) => ({
        ...prev,
        [angleKey]: {
          dataUrl: rawUrl,
          fileName: 'Liên kết ảnh',
          analyzing: false,
          quality,
        },
      }));
    } catch (err) {
      setUploadedAngles((prev) => {
        const next = { ...prev };
        delete next[angleKey];
        return next;
      });
      triggerAlert('Lỗi tải ảnh từ link', err instanceof Error ? err.message : 'Không thể tải ảnh từ liên kết đã nhập.');
    }
  };

  const handleRemoveAnglePhoto = (angleKey: FaceAngleKey) => {
    setUploadedAngles((prev) => {
      const next = { ...prev };
      delete next[angleKey];
      return next;
    });
    if (highlightedFailedAngle === angleKey) {
      setHighlightedFailedAngle(null);
    }
  };

  const buildHistoryEntry = (
    studentId: string,
    status: 'SUCCESS' | 'FAILED',
    reason?: string,
    featureSummary?: string
  ): FaceCollectionHistoryEntry => {
    const angles: FaceAngleSampleRecord[] = FACE_ANGLES.map((ang) => {
      const item = uploadedAngles[ang.key];
      const isValid = Boolean(item && item.quality?.valid);
      return {
        key: ang.key,
        label: ang.label,
        imageDataUrl: item?.dataUrl,
        qualityScore: item?.quality ? Math.min(100, Math.round((item.quality.sharpnessScore + 60) / 1.6)) : 0,
        sharpnessScore: item?.quality?.sharpnessScore ?? 0,
        status: isValid ? 'VALID' : 'INVALID',
        issue: !item
          ? 'Chưa tải ảnh lên'
          : item.quality && !item.quality.valid
          ? item.quality.issues.join(' ')
          : undefined,
      };
    });

    return {
      id: `FCH_${Date.now()}`,
      studentId,
      collectedAt: `${collectionDate}T${new Date().toTimeString().slice(0, 8)}`,
      collectedBy: collectorName.trim() || 'Cán bộ đào tạo',
      status,
      reason,
      sampleCount: FACE_ANGLES.filter((a) => Boolean(uploadedAngles[a.key])).length,
      featureSummary,
      angles,
    };
  };

  // Extract facial features & save template
  const handleExtractAndSave = async () => {
    const student = students.find((s) => s.id === collectingStudentId);
    if (!student) return;

    // 1. Ensure all 5 angles are uploaded
    for (const ang of FACE_ANGLES) {
      const uploaded = uploadedAngles[ang.key];
      if (!uploaded) {
        const reason = `Thiếu ảnh tại mục "${ang.label}". Vui lòng tải đủ cả 5 góc ảnh khuôn mặt.`;
        const historyEntry = buildHistoryEntry(student.id, 'FAILED', reason);
        onUpdateStudent({
          ...student,
          facialCollectionHistory: [historyEntry, ...(student.facialCollectionHistory || [])],
        });
        setCollectionResult({
          status: 'FAILED',
          message: 'Thu mẫu Face ID thất bại',
          reason,
          failedAngleKey: ang.key,
        });
        return;
      }
      if (uploaded.analyzing) {
        triggerAlert('Đang kiểm tra ảnh', 'Hệ thống đang kiểm tra chất lượng ảnh. Vui lòng đợi trong giây lát.');
        return;
      }
      if (!uploaded.quality?.valid) {
        const issueText = uploaded.quality?.issues.join(' ') || 'Ảnh chưa đạt chất lượng nhận diện.';
        const reason = `Ảnh "${ang.label}" không đạt yêu cầu: ${issueText}`;
        const historyEntry = buildHistoryEntry(student.id, 'FAILED', reason);
        onUpdateStudent({
          ...student,
          facialCollectionHistory: [historyEntry, ...(student.facialCollectionHistory || [])],
        });
        setCollectionResult({
          status: 'FAILED',
          message: 'Thu mẫu Face ID thất bại',
          reason,
          failedAngleKey: ang.key,
        });
        return;
      }
    }

    setIsExtracting(true);
    setCollectionResult(null);

    const orderedDataUrls = FACE_ANGLES.map((a) => uploadedAngles[a.key]!.dataUrl);
    let primaryImageUrl = uploadedAngles.front!.dataUrl;
    let registeredAt = `${collectionDate}T${new Date().toTimeString().slice(0, 8)}`;

    // 2. Call Python Face Server if reachable; reject if Python returns validation/duplicate error
    try {
      const controller = new AbortController();
      // Trình duyệt cần tải mô hình (lần đầu ~12MB) và phân tích 5 ảnh -> cho phép tối đa 90 giây
      const timeoutId = setTimeout(() => controller.abort(), 90000);
      const serverResp = await Promise.race([
        registerFace({
          studentId: student.id,
          studentName: student.name,
          imageDataUrls: orderedDataUrls,
        }),
        new Promise<null>((resolve) => {
          controller.signal.addEventListener('abort', () => resolve(null));
        }),
      ]);
      clearTimeout(timeoutId);

      // Không cho phép đánh dấu "đã đăng ký" nếu máy chủ chưa lưu được đặc trưng khuôn mặt
      const failResp =
        !serverResp
          ? { ok: false, detail: 'Phân tích khuôn mặt quá thời gian. Vui lòng kiểm tra mạng và thử lại.' }
          : !serverResp.ok
          ? { ok: false, detail: serverResp.detail || 'Máy chủ không lưu được dữ liệu Face ID. Vui lòng thử lại.' }
          : null;
      if (failResp) {
        {
          const detail = failResp.detail;
          // Try to detect which sample number failed (1..5)
          const matchIdx = detail.match(/mẫu số\s*(\d+)/i);
          const failedIdx = matchIdx ? Math.max(0, Math.min(4, Number(matchIdx[1]) - 1)) : 0;
          const failedKey = FACE_ANGLES[failedIdx].key;

          const historyEntry = buildHistoryEntry(student.id, 'FAILED', detail);
          onUpdateStudent({
            ...student,
            facialCollectionHistory: [historyEntry, ...(student.facialCollectionHistory || [])],
          });
          onLogFaceRecognition?.({
            id: `FLOG_${Date.now()}`,
            studentId: student.id,
            timestamp: new Date().toISOString(),
            success: false,
            reason: detail,
          });
          setIsExtracting(false);
          setCollectionResult({
            status: 'FAILED',
            message: 'Thu mẫu Face ID thất bại',
            reason: detail,
            failedAngleKey: failedKey,
          });
          return;
        }
      }
      registeredAt = serverResp!.registeredAt || registeredAt;
    } catch (err: any) {
      setIsExtracting(false);
      setCollectionResult({
        status: 'FAILED',
        message: 'Thu mẫu Face ID thất bại',
        reason: err?.message || 'Không phân tích được khuôn mặt. Vui lòng thử lại.',
        failedAngleKey: 'front',
      });
      return;
    }

    // Thu nhỏ ảnh trước khi lưu vào hồ sơ sinh viên
    primaryImageUrl = await shrinkDataUrl(primaryImageUrl, 320, 0.8);

    // 3. Build feature extraction summary & save sample
    const avgSharpness = Math.round(
      FACE_ANGLES.reduce((sum, a) => sum + (uploadedAngles[a.key]?.quality?.sharpnessScore || 0), 0) / 5
    );
    const featureSummary = `Đã trích xuất 5 vector đặc trưng khuôn mặt (128-D) · Độ rõ nét TB ${avgSharpness}/100`;

    const sampleMap: Partial<Record<FaceAngleKey, string>> = {};
    for (const a of FACE_ANGLES) {
      sampleMap[a.key] = await shrinkDataUrl(uploadedAngles[a.key]!.dataUrl);
    }

    const successHistory = buildHistoryEntry(student.id, 'SUCCESS', undefined, featureSummary);

    onUpdateStudent({
      ...student,
      facialTemplateRegistered: true,
      facialRegisteredAt: registeredAt,
      facialCapturedImage: primaryImageUrl,
      facialSampleImages: sampleMap,
      facialCollectionHistory: [successHistory, ...(student.facialCollectionHistory || [])],
    });

    onLogFaceRecognition?.({
      id: `FLOG_${Date.now()}`,
      studentId: student.id,
      timestamp: new Date().toISOString(),
      success: true,
      similarityPercent: 100,
    });

    setIsExtracting(false);
    setCollectionResult({
      status: 'SUCCESS',
      message: 'Thu mẫu & lưu đặc trưng khuôn mặt thành công!',
      featureSummary,
    });
  };

  // Focus & scroll back to the failed angle card
  const handleGoBackToFailedPart = () => {
    const targetKey = collectionResult?.failedAngleKey || 'front';
    setHighlightedFailedAngle(targetKey);
    setCollectionResult(null);
    setTimeout(() => {
      const el = angleCardRefs.current[targetKey];
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 80);
  };

  // Get history entries (including synthesized initial entry for pre-seeded students)
  const getStudentHistory = (student: Student): FaceCollectionHistoryEntry[] => {
    const existing = student.facialCollectionHistory || [];
    if (existing.length > 0) return existing;
    if (student.facialTemplateRegistered) {
      return [
        {
          id: `FCH_INIT_${student.id}`,
          studentId: student.id,
          collectedAt: student.facialRegisteredAt || new Date().toISOString(),
          collectedBy: 'Cán bộ đào tạo (Hệ thống)',
          status: 'SUCCESS',
          sampleCount: 5,
          featureSummary: '128-D Deep Embedding · Dữ liệu đồng bộ ban đầu',
          angles: student.facialCapturedImage
            ? [
                {
                  key: 'front',
                  label: 'Ảnh chính diện',
                  imageDataUrl: student.facialCapturedImage,
                  status: 'VALID',
                },
              ]
            : [],
        },
      ];
    }
    return [];
  };

  const collectingStudent = collectingStudentId
    ? students.find((s) => s.id === collectingStudentId) || null
    : null;

  const historyStudent = historyStudentId
    ? students.find((s) => s.id === historyStudentId) || null
    : null;

  // Compute current collection status text
  const uploadedCount = FACE_ANGLES.filter((a) => Boolean(uploadedAngles[a.key])).length;
  const allValid =
    uploadedCount === 5 && FACE_ANGLES.every((a) => Boolean(uploadedAngles[a.key]?.quality?.valid));
  const hasInvalid = FACE_ANGLES.some((a) => uploadedAngles[a.key]?.quality && !uploadedAngles[a.key]?.quality?.valid);

  const collectionStatusText = collectionResult
    ? collectionResult.status === 'SUCCESS'
      ? 'Thu mẫu thành công'
      : 'Thu mẫu thất bại'
    : isExtracting
    ? 'Đang trích xuất đặc trưng khuôn mặt...'
    : hasInvalid
    ? 'Có ảnh chưa đạt chất lượng'
    : allValid
    ? 'Đủ 5/5 ảnh đạt chuẩn - Sẵn sàng lưu mẫu'
    : `Đang tải ảnh (${uploadedCount}/5 góc ảnh)`;

  // ---------- RENDER INLINE FACE COLLECTION VIEW ----------
  if (collectingStudent) {
    return (
      <div className="space-y-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setCollectingStudentId(null)}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" />
              Quay lại Sổ tay Face ID
            </button>
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                Thu mẫu Face ID (Tải file ảnh đa góc)
              </h3>
              <p className="text-xs text-slate-500">
                Tải lên 5 góc ảnh khuôn mặt, hệ thống tự kiểm tra khuôn mặt, độ rõ nét và trích xuất đặc trưng
              </p>
            </div>
          </div>
        </div>

        {/* Metadata Summary Panel */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider border-b border-slate-100 pb-2">
            Thông tin phiên thu mẫu Face ID
          </h4>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
              <span className="text-[11px] text-slate-500 block">Mã sinh viên</span>
              <span className="font-mono font-bold text-slate-900 text-sm mt-0.5 block">
                {collectingStudent.id}
              </span>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
              <span className="text-[11px] text-slate-500 block">Họ và tên</span>
              <span className="font-bold text-slate-900 text-sm mt-0.5 block">
                {collectingStudent.name}
              </span>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
              <span className="text-[11px] text-slate-500 block">Lớp hành chính</span>
              <span className="font-bold text-slate-900 text-sm mt-0.5 block">
                {collectingStudent.classId}
              </span>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
              <span className="text-[11px] text-slate-500 block">Khoa đào tạo</span>
              <span className="font-bold text-slate-900 text-sm mt-0.5 block">
                {collectingStudent.department}
              </span>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-500 block">Ngày thu mẫu</label>
              <input
                type="date"
                value={collectionDate}
                onChange={(e) => setCollectionDate(e.target.value)}
                className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-500 block">Người thực hiện thu mẫu</label>
              <input
                type="text"
                value={collectorName}
                onChange={(e) => setCollectorName(e.target.value)}
                placeholder="Nhập tên cán bộ thu mẫu..."
                className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
              <span className="text-[11px] text-slate-500 block">Trạng thái thu mẫu</span>
              <span
                className={`font-bold text-xs mt-1 block ${
                  collectionResult?.status === 'SUCCESS'
                    ? 'text-emerald-700'
                    : collectionResult?.status === 'FAILED' || hasInvalid
                    ? 'text-red-600'
                    : allValid
                    ? 'text-blue-700'
                    : 'text-amber-700'
                }`}
              >
                {collectionStatusText}
              </span>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
              <span className="text-[11px] text-slate-500 block">Số lượng ảnh đã tải lên</span>
              <span className="font-mono font-extrabold text-slate-900 text-sm mt-0.5 block tabular-nums">
                {uploadedCount} / 5 ảnh
              </span>
            </div>
          </div>
        </div>

        {/* Result Notification Banner (when extraction completed or failed) */}
        {collectionResult && (
          <div
            className={`rounded-2xl border p-5 space-y-3 ${
              collectionResult.status === 'SUCCESS'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            <div className="flex items-start gap-3">
              {collectionResult.status === 'SUCCESS' ? (
                <CheckCircle className="h-6 w-6 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="h-6 w-6 text-red-600 shrink-0 mt-0.5" />
              )}
              <div className="space-y-1 flex-1">
                <h4 className="font-extrabold text-sm">{collectionResult.message}</h4>
                {collectionResult.featureSummary && (
                  <p className="text-xs text-emerald-800 font-mono">{collectionResult.featureSummary}</p>
                )}
                {collectionResult.reason && (
                  <p className="text-xs text-red-800 font-medium">
                    <span className="font-bold">Lý do: </span>
                    {collectionResult.reason}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-1">
              {collectionResult.status === 'SUCCESS' ? (
                <button
                  type="button"
                  onClick={() => setCollectingStudentId(null)}
                  className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-xl transition-colors cursor-pointer flex items-center gap-1.5"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Quay lại Sổ tay Face ID
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleGoBackToFailedPart}
                  className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-xl transition-colors cursor-pointer flex items-center gap-1.5"
                >
                  <RefreshCw className="h-4 w-4" />
                  Quay lại phần bị thất bại (
                  {FACE_ANGLES.find((a) => a.key === collectionResult.failedAngleKey)?.label || 'Kiểm tra ảnh'})
                </button>
              )}
            </div>
          </div>
        )}

        {/* 5 Angle Photo Upload Slots */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h4 className="text-sm font-bold text-slate-900">
                Tải lên 5 ảnh mẫu khuôn mặt theo góc độ
              </h4>
              <p className="text-xs text-slate-500">
                Mỗi ảnh tải lên được kiểm tra tự động khuôn mặt, độ rõ nét, ánh sáng và độ phân giải.
              </p>
            </div>
            <span className="text-xs font-mono font-bold text-slate-600 tabular-nums">
              Đã tải: {uploadedCount}/5 góc ảnh
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {FACE_ANGLES.map((angle, idx) => {
              const item = uploadedAngles[angle.key];
              const isHighlighted = highlightedFailedAngle === angle.key;
              const isInvalid = Boolean(item?.quality && !item.quality.valid);
              const isValid = Boolean(item?.quality?.valid);

              return (
                <div
                  key={angle.key}
                  ref={(el) => {
                    angleCardRefs.current[angle.key] = el;
                  }}
                  className={`rounded-2xl border p-3.5 flex flex-col justify-between gap-3 transition-all ${
                    isHighlighted
                      ? 'border-red-500 ring-2 ring-red-400 bg-red-50/40'
                      : isInvalid
                      ? 'border-red-300 bg-red-50/20'
                      : isValid
                      ? 'border-emerald-300 bg-emerald-50/20'
                      : 'border-slate-200 bg-slate-50/60'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <span className="text-xs font-bold text-slate-900">
                        {idx + 1}. {angle.label}
                      </span>
                      {isValid && <CheckCircle className="h-4 w-4 text-emerald-600 shrink-0" />}
                      {isInvalid && <AlertTriangle className="h-4 w-4 text-red-600 shrink-0" />}
                    </div>
                    <p className="text-[11px] text-slate-500 leading-snug">{angle.hint}</p>
                  </div>

                  {item ? (
                    <div className="space-y-2">
                      <div className="relative aspect-[4/3] rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
                        <img
                          src={item.dataUrl}
                          alt={angle.label}
                          className="w-full h-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => handleRemoveAnglePhoto(angle.key)}
                          title="Xóa ảnh này"
                          aria-label={`Xóa ${angle.label}`}
                          className="absolute top-1.5 right-1.5 h-6 w-6 rounded-full bg-slate-900/80 hover:bg-red-600 text-white flex items-center justify-center transition-colors cursor-pointer shadow"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      {item.analyzing ? (
                        <div className="text-[11px] text-blue-600 font-semibold flex items-center gap-1.5">
                          <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                          Đang kiểm tra khuôn mặt &amp; độ nét...
                        </div>
                      ) : item.quality ? (
                        <div className="space-y-1 text-[11px]">
                          <div className="flex items-center justify-between text-slate-600 font-mono">
                            <span>Rõ nét: {item.quality.sharpnessScore}/100</span>
                            <span>{item.quality.width}x{item.quality.height}</span>
                          </div>
                          {item.quality.valid ? (
                            <div className="text-emerald-700 font-semibold">
                              Đạt chuẩn khuôn mặt &amp; chất lượng
                            </div>
                          ) : (
                            <div className="text-red-600 font-semibold leading-snug">
                              {item.quality.issues[0]}
                            </div>
                          )}
                        </div>
                      ) : null}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <label className="aspect-[4/3] rounded-xl border-2 border-dashed border-slate-300 hover:border-blue-500 hover:bg-blue-50/40 transition-colors flex flex-col items-center justify-center p-3 text-center cursor-pointer">
                        <Upload className="h-5 w-5 text-slate-400 mb-1" />
                        <span className="text-xs font-bold text-slate-700">Tải ảnh lên</span>
                        <span className="text-[10px] text-slate-400 mt-0.5">JPG, PNG, WEBP</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            handleAngleFileUpload(angle.key, file);
                            e.target.value = '';
                          }}
                        />
                      </label>

                      <div className="flex items-center gap-1">
                        <div className="relative flex-1 min-w-0">
                          <LinkIcon className="absolute left-2 top-1/2 -translate-y-1/2 h-3 w-3 text-slate-400" />
                          <input
                            type="url"
                            placeholder="Hoặc dán link ảnh..."
                            value={angleUrlInputs[angle.key] || ''}
                            onChange={(e) =>
                              setAngleUrlInputs((prev) => ({ ...prev, [angle.key]: e.target.value }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAngleUrlUpload(angle.key);
                              }
                            }}
                            className="w-full pl-6 pr-2 py-1.5 text-[11px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => handleAngleUrlUpload(angle.key)}
                          className="px-2 py-1.5 bg-slate-800 hover:bg-slate-900 text-white text-[10px] font-bold rounded-lg shrink-0 cursor-pointer"
                        >
                          Gắn link
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <div className="text-xs text-slate-500">
              Hệ thống sẽ trích xuất vector đặc trưng khuôn mặt từ 5 góc ảnh và lưu mẫu sinh trắc học cho{' '}
              <strong className="text-slate-800">{collectingStudent.name}</strong>.
            </div>
            <div className="flex items-center gap-2.5 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setCollectingStudentId(null)}
                className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                disabled={isExtracting}
                onClick={handleExtractAndSave}
                className="flex-1 sm:flex-initial px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-400 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                {isExtracting ? (
                  <>
                    <RefreshCw className="h-4 w-4 animate-spin" />
                    Đang trích xuất &amp; lưu mẫu...
                  </>
                ) : (
                  <>
                    <ScanFace className="h-4 w-4" />
                    Thu mẫu &amp; Lưu mẫu
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ---------- RENDER MAIN SỔ TAY FACE ID DIRECTORY ----------
  return (
    <div className="space-y-6">
      {/* Quick dashboard metrics */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="bg-white border border-slate-200 rounded-2xl p-5 flex items-center justify-between">
          <div>
            <span className="text-slate-500 text-xs font-semibold block">Cơ sở dữ liệu sinh viên</span>
            <span className="text-2xl font-extrabold text-slate-900 block mt-1 tabular-nums">
              {totalStudentsCount} sinh viên
            </span>
            <span className="text-slate-500 text-xs block mt-0.5">Dữ liệu tài khoản chính quy</span>
          </div>
          <div className="p-3 bg-slate-100 rounded-xl text-slate-600">
            <Users className="h-6 w-6" />
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5 flex items-center justify-between">
          <div>
            <span className="text-slate-500 text-xs font-semibold block">Đã thu mẫu Face ID</span>
            <span className="text-2xl font-extrabold text-blue-600 block mt-1 tabular-nums">
              {registeredCount} khuôn mặt
            </span>
            <span className="text-slate-500 text-xs block mt-0.5">Mã hóa đặc trưng Vector Face ID</span>
          </div>
          <div className="p-3 bg-blue-50 text-blue-600 rounded-xl">
            <ShieldCheck className="h-6 w-6" />
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5 flex items-center justify-between">
          <div>
            <span className="text-slate-500 text-xs font-semibold block">Tỉ lệ phủ sinh trắc</span>
            <span className="text-2xl font-extrabold text-emerald-600 block mt-1 tabular-nums">
              {registeredPercentage}% hoàn tất
            </span>
            <span className="text-slate-500 text-xs block mt-0.5">Yêu cầu hoàn tất kỳ này đạt 100%</span>
          </div>
          <div className="p-3 bg-emerald-50 text-emerald-600 rounded-xl">
            <Database className="h-6 w-6" />
          </div>
        </div>
      </div>

      {/* Filter & Search Bar (Khoa, Khóa, Lớp, Tìm kiếm, Lọc chưa có Face ID, Xuất Excel) */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-slate-900 text-base">Sổ tay Face ID &amp; Thu thập mẫu khuôn mặt</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Tìm kiếm theo khoa, khóa, lớp hành chính và thực hiện thu mẫu, xem lịch sử hoặc xóa dữ liệu khuôn mặt
            </p>
          </div>

          <button
            type="button"
            onClick={() => void handleExportFaceIdToExcel()}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition-colors flex items-center gap-1.5 shrink-0 cursor-pointer self-start sm:self-auto"
          >
            <Download className="h-4 w-4" />
            Xuất file Excel
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-center">
          {/* Search query */}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              placeholder="Mã SV, Họ tên, Lớp..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-10 pl-9 pr-3 border border-slate-200 rounded-xl text-xs bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-800"
            />
          </div>

          {/* Khoa */}
          <select
            value={deptFilter}
            onChange={(e) => {
              setDeptFilter(e.target.value);
              setClassFilter('');
            }}
            className="w-full h-10 px-3 border border-slate-200 rounded-xl text-xs bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-slate-800"
          >
            <option value="">-- Tất cả Khoa --</option>
            {availableDepts.map((dep) => (
              <option key={dep} value={dep}>
                {dep}
              </option>
            ))}
          </select>

          {/* Khóa */}
          <select
            value={cohortFilter}
            onChange={(e) => {
              setCohortFilter(e.target.value);
              setClassFilter('');
            }}
            className="w-full h-10 px-3 border border-slate-200 rounded-xl text-xs bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-slate-800"
          >
            <option value="">-- Tất cả Khóa --</option>
            {availableCohorts.map((coh) => (
              <option key={coh} value={coh}>
                Khóa {coh}
              </option>
            ))}
          </select>

          {/* Lớp */}
          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className="w-full h-10 px-3 border border-slate-200 rounded-xl text-xs bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-slate-800"
          >
            <option value="">-- Tất cả Lớp --</option>
            {availableClasses.map((cls) => (
              <option key={cls} value={cls}>
                {cls}
              </option>
            ))}
          </select>

          {/* Unregistered filter */}
          <label className="h-10 flex items-center gap-2 px-3 border border-slate-200 hover:border-slate-300 rounded-xl bg-slate-50 text-slate-700 cursor-pointer text-xs select-none font-semibold">
            <input
              type="checkbox"
              checked={unregisteredOnly}
              onChange={(e) => setUnregisteredOnly(e.target.checked)}
              className="rounded text-blue-600 border-slate-300 focus:ring-blue-500 h-4 w-4 cursor-pointer"
            />
            <span className="truncate">Chưa có Face ID</span>
          </label>
        </div>
      </div>

      {/* Table Directory */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-center text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                <th className="px-4 py-3.5 w-32 text-center whitespace-nowrap">Mã sinh viên</th>
                <th className="px-4 py-3.5 min-w-[170px] text-center">Họ và Tên</th>
                <th className="px-4 py-3.5 min-w-[130px] text-center whitespace-nowrap">Khóa / Lớp</th>
                <th className="px-4 py-3.5 min-w-[150px] text-center">Khoa đào tạo</th>
                <th className="px-4 py-3.5 w-36 text-center whitespace-nowrap">Trạng thái Face ID</th>
                <th className="px-4 py-3.5 min-w-[190px] text-center">Đặc trưng Face ID</th>
                <th className="px-4 py-3.5 w-48 text-center whitespace-nowrap">Thao tác dữ liệu</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredStudents.map((st) => {
                const cohort = extractCohort(st.classId, st.cohort);
                const hasHistory = getStudentHistory(st).length > 0;
                return (
                  <tr key={st.id} className="hover:bg-slate-50/70 transition-colors text-slate-700">
                    <td className="px-4 py-3.5 align-middle text-center font-semibold font-mono text-slate-900 whitespace-nowrap">{st.id}</td>
                    <td className="px-4 py-3.5 align-middle text-center font-bold text-slate-900">{st.name}</td>
                    <td className="px-4 py-3.5 align-middle text-center text-slate-700 whitespace-nowrap">
                      <span className="font-semibold">{st.classId}</span>
                      {cohort && <span className="text-slate-400"> · {cohort}</span>}
                    </td>
                    <td className="px-4 py-3.5 align-middle text-center text-slate-600">{st.department}</td>
                    <td className="px-4 py-3.5 align-middle text-center whitespace-nowrap">
                      {st.facialTemplateRegistered ? (
                        <span className="inline-flex items-center justify-center gap-1 text-emerald-700 font-bold text-xs">
                          <Check className="h-3.5 w-3.5" />
                          Đã thu mẫu
                        </span>
                      ) : (
                        <span className="inline-flex items-center justify-center gap-1 text-amber-700 font-bold text-xs">
                          <AlertCircle className="h-3.5 w-3.5" />
                          Chưa đăng ký
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 align-middle text-center font-mono text-[11px] text-slate-500 whitespace-nowrap">
                      {st.facialTemplateRegistered ? (
                        <span className="text-blue-600 font-semibold">128-D Deep Embedding (5 góc)</span>
                      ) : (
                        <span>Chưa có dữ liệu mẫu</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 align-middle text-center whitespace-nowrap">
                      <div className="inline-flex items-center justify-center gap-2">
                        {st.facialTemplateRegistered ? (
                          <>
                            <button
                              type="button"
                              onClick={() => setHistoryStudentId(st.id)}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-semibold text-xs inline-flex items-center gap-1 cursor-pointer transition-colors"
                              title="Xem lịch sử thu mẫu Face ID"
                            >
                              <History className="h-3.5 w-3.5 text-blue-600" />
                              Lịch sử thu mẫu
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                triggerConfirm(
                                  'Xác nhận xóa mẫu Face ID',
                                  `Bạn có chắc chắn muốn xóa dữ liệu khuôn mặt Face ID của sinh viên ${st.name} (${st.id})? Sinh viên sẽ cần thu mẫu lại để điểm danh.`,
                                  () => {
                                    deleteFaceOnServer(st.id).catch(() => {});
                                    onDeleteFacePattern(st.id);
                                    triggerAlert('Đã xóa mẫu Face ID', `Đã xóa dữ liệu khuôn mặt của sinh viên ${st.name}.`);
                                  }
                                );
                              }}
                              className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-red-50 hover:border-red-200 text-slate-500 hover:text-red-600 cursor-pointer transition-colors"
                              title="Xóa mẫu khuôn mặt"
                              aria-label="Xóa mẫu khuôn mặt"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => handleStartCollection(st)}
                              className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg text-xs inline-flex items-center gap-1 cursor-pointer transition-colors"
                            >
                              <ScanFace className="h-3.5 w-3.5" />
                              Thu mẫu ngay
                            </button>
                            {hasHistory && (
                              <button
                                type="button"
                                onClick={() => setHistoryStudentId(st.id)}
                                className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 cursor-pointer transition-colors"
                                title="Xem lịch sử thu mẫu"
                              >
                                <History className="h-4 w-4" />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}

              {filteredStudents.length === 0 && (
                <tr>
                  <td colSpan={7} className="p-12 text-center text-slate-400">
                    <Users className="h-10 w-10 text-slate-300 mx-auto mb-2" />
                    <p className="font-semibold text-slate-500">Không tìm thấy sinh viên nào phù hợp bộ lọc!</p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal: Lịch sử thu mẫu Face ID */}
      {historyStudent && (
        <div
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4"
          onClick={() => setHistoryStudentId(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-2xl max-w-3xl w-full max-h-[85vh] flex flex-col overflow-hidden shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h4 className="text-sm font-extrabold text-slate-900">
                  Lịch sử thu mẫu Face ID · {historyStudent.name} ({historyStudent.id})
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  Lớp {historyStudent.classId} · Khoa {historyStudent.department}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryStudentId(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              {getStudentHistory(historyStudent).map((entry) => (
                <div
                  key={entry.id}
                  className={`rounded-xl border p-4 space-y-3 ${
                    entry.status === 'SUCCESS'
                      ? 'border-emerald-200 bg-emerald-50/30'
                      : 'border-red-200 bg-red-50/30'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 font-bold">
                      {entry.status === 'SUCCESS' ? (
                        <CheckCircle className="h-4 w-4 text-emerald-600" />
                      ) : (
                        <AlertTriangle className="h-4 w-4 text-red-600" />
                      )}
                      <span className={entry.status === 'SUCCESS' ? 'text-emerald-800' : 'text-red-800'}>
                        {entry.status === 'SUCCESS' ? 'Thu mẫu thành công' : 'Thu mẫu thất bại'}
                      </span>
                    </div>
                    <div className="text-slate-500 font-mono text-[11px]">
                      {new Date(entry.collectedAt).toLocaleString('vi-VN')}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs text-slate-600">
                    <div className="flex items-center gap-1.5">
                      <UserCheck className="h-3.5 w-3.5 text-slate-400" />
                      <span>Người thu: <strong className="text-slate-800">{entry.collectedBy}</strong></span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5 text-slate-400" />
                      <span>Số ảnh mẫu: <strong className="text-slate-800 font-mono">{entry.sampleCount}/5</strong></span>
                    </div>
                    {entry.featureSummary && (
                      <div className="text-[11px] font-mono text-slate-600 truncate" title={entry.featureSummary}>
                        {entry.featureSummary}
                      </div>
                    )}
                  </div>

                  {entry.reason && (
                    <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">
                      <strong>Lý do thất bại:</strong> {entry.reason}
                    </div>
                  )}

                  {entry.angles && entry.angles.length > 0 && (
                    <div className="grid grid-cols-5 gap-2 pt-1">
                      {entry.angles.map((ang) => (
                        <div key={ang.key} className="space-y-1">
                          <div className="aspect-square rounded-lg border border-slate-200 bg-slate-100 overflow-hidden flex items-center justify-center">
                            {ang.imageDataUrl ? (
                              <img
                                src={ang.imageDataUrl}
                                alt={ang.label}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <span className="text-[10px] text-slate-400">Trống</span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-600 text-center truncate">{ang.label}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}

              {getStudentHistory(historyStudent).length === 0 && (
                <div className="text-center py-8 text-xs text-slate-500">
                  Chưa có lịch sử thu mẫu nào được ghi nhận cho sinh viên này.
                </div>
              )}
            </div>

            <div className="p-4 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  const st = historyStudent;
                  setHistoryStudentId(null);
                  handleStartCollection(st);
                }}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl cursor-pointer"
              >
                Thu mẫu lại
              </button>
              <button
                type="button"
                onClick={() => setHistoryStudentId(null)}
                className="px-4 py-2 bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-bold rounded-xl cursor-pointer"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
