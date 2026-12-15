/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Quét khuôn mặt trực tiếp bằng camera (giống đăng ký Face ID trên điện thoại):
 * Nhìn thẳng -> Quay trái -> Quay phải -> Ngẩng lên -> Cúi xuống.
 * Mỗi góc được TỰ ĐỘNG chụp khi hệ thống nhận đúng hướng đầu và chỉ có một khuôn mặt.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle, RefreshCw, ArrowLeft, ArrowRight, ArrowUp, ArrowDown, ScanFace, AlertTriangle } from 'lucide-react';
import type { FaceAngleKey } from '../types.ts';
import { checkLiveness, preloadFaceModels } from '../lib/faceApi.ts';

interface ScanStep {
  key: FaceAngleKey;
  label: string;
  hint: string;
  icon: React.ReactNode;
  test: (yaw: number, pitch: number) => boolean;
}

const STEPS: ScanStep[] = [
  {
    key: 'front',
    label: 'Nhìn thẳng',
    hint: 'Nhìn thẳng vào camera, giữ khuôn mặt trong khung',
    icon: <ScanFace className="h-6 w-6" />,
    test: (y, p) => Math.abs(y) < 9 && Math.abs(p) < 9,
  },
  {
    key: 'left',
    label: 'Quay trái',
    hint: 'Từ từ quay mặt sang TRÁI',
    icon: <ArrowLeft className="h-6 w-6" />,
    test: (y) => y <= -15,
  },
  {
    key: 'right',
    label: 'Quay phải',
    hint: 'Từ từ quay mặt sang PHẢI',
    icon: <ArrowRight className="h-6 w-6" />,
    test: (y) => y >= 15,
  },
  {
    key: 'top',
    label: 'Ngẩng lên',
    hint: 'Nhìn thẳng rồi NGẨNG nhẹ mặt lên',
    icon: <ArrowUp className="h-6 w-6" />,
    test: (y, p) => p >= 9 && Math.abs(y) < 15,
  },
  {
    key: 'bottom',
    label: 'Cúi xuống',
    hint: 'Nhìn thẳng rồi CÚI nhẹ mặt xuống',
    icon: <ArrowDown className="h-6 w-6" />,
    test: (y, p) => p <= -9 && Math.abs(y) < 15,
  },
];

const HOLD_FRAMES = 2; // số khung hình liên tiếp đúng tư thế trước khi chụp

type Phase = 'idle' | 'starting' | 'scanning' | 'done' | 'error';

interface LiveFaceScannerProps {
  key?: React.Key;
  onComplete: (captures: Record<FaceAngleKey, string>) => void;
  onProgress?: (capturedCount: number) => void;
  disabled?: boolean;
}

export default function LiveFaceScanner({ onComplete, onProgress, disabled }: LiveFaceScannerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const runningRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stepRef = useRef(0);
  const holdRef = useRef(0);
  const capturesRef = useRef<Partial<Record<FaceAngleKey, string>>>({});

  const [phase, setPhase] = useState<Phase>('idle');
  const [stepIdx, setStepIdx] = useState(0);
  const [captures, setCaptures] = useState<Partial<Record<FaceAngleKey, string>>>({});
  const [message, setMessage] = useState('');
  const [modelsReady, setModelsReady] = useState(false);
  const [flash, setFlash] = useState(false);

  const stopCamera = () => {
    runningRef.current = false;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  };

  useEffect(() => () => stopCamera(), []);

  /** Chụp khung hình hiện tại (lật gương như hình hiển thị). */
  const grabFrame = (width: number, quality: number): string | null => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) return null;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = Math.round((video.videoHeight / video.videoWidth) * width);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', quality);
  };

  const loop = async () => {
    if (!runningRef.current) return;
    const frame = grabFrame(480, 0.75);
    if (!frame) {
      timerRef.current = setTimeout(loop, 200);
      return;
    }
    const result = await checkLiveness(frame);
    if (!runningRef.current) return;
    setModelsReady(true);

    const step = STEPS[stepRef.current];
    if (!result.ok) {
      setMessage('Không phân tích được hình ảnh, đang thử lại...');
    } else if (!result.faceDetected) {
      holdRef.current = 0;
      setMessage('Chưa thấy khuôn mặt — đưa mặt vào giữa khung, đủ ánh sáng');
    } else if (result.faceCount > 1) {
      holdRef.current = 0;
      setMessage(`Phát hiện ${result.faceCount} khuôn mặt — chỉ một người trong khung hình`);
    } else if (step.test(result.yawDeg, result.pitchDeg)) {
      holdRef.current += 1;
      setMessage('Giữ nguyên...');
      if (holdRef.current >= HOLD_FRAMES) {
        const shot = grabFrame(640, 0.92);
        if (shot) {
          capturesRef.current = { ...capturesRef.current, [step.key]: shot };
          setCaptures(capturesRef.current);
          onProgress?.(Object.keys(capturesRef.current).length);
          setFlash(true);
          setTimeout(() => setFlash(false), 180);
          holdRef.current = 0;
          if (stepRef.current >= STEPS.length - 1) {
            stopCamera();
            setPhase('done');
            setMessage('Đã quét đủ 5 góc khuôn mặt');
            onComplete(capturesRef.current as Record<FaceAngleKey, string>);
            return;
          }
          stepRef.current += 1;
          setStepIdx(stepRef.current);
          setMessage(STEPS[stepRef.current].hint);
          timerRef.current = setTimeout(loop, 600); // nghỉ ngắn trước bước tiếp theo
          return;
        }
      }
    } else {
      holdRef.current = 0;
      setMessage(step.hint);
    }
    timerRef.current = setTimeout(loop, 120);
  };

  const startScan = async () => {
    stopCamera();
    capturesRef.current = {};
    setCaptures({});
    onProgress?.(0);
    stepRef.current = 0;
    holdRef.current = 0;
    setStepIdx(0);
    setPhase('starting');
    setMessage('Đang mở camera...');
    preloadFaceModels();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      setPhase('scanning');
      setMessage(modelsReady ? STEPS[0].hint : 'Đang tải bộ nhận diện khuôn mặt (lần đầu mất vài giây)...');
      runningRef.current = true;
      timerRef.current = setTimeout(loop, 300);
    } catch (err: any) {
      setPhase('error');
      setMessage(
        err?.name === 'NotAllowedError'
          ? 'Trình duyệt chưa được cấp quyền camera. Bấm biểu tượng ổ khóa trên thanh địa chỉ để cho phép camera rồi thử lại.'
          : 'Không mở được camera. Kiểm tra thiết bị có camera và không bị ứng dụng khác chiếm dụng.'
      );
    }
  };

  const capturedCount = Object.keys(captures).length;
  const progressPct = (capturedCount / STEPS.length) * 100;
  const current = STEPS[Math.min(stepIdx, STEPS.length - 1)];
  const active = phase === 'scanning' || phase === 'starting';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] gap-5">
      {/* Khung camera */}
      <div className="relative rounded-2xl overflow-hidden bg-slate-900 aspect-[4/3] flex items-center justify-center">
        <video
          ref={videoRef}
          playsInline
          muted
          className={`absolute inset-0 w-full h-full object-cover -scale-x-100 ${active ? 'opacity-100' : 'opacity-0'}`}
        />
        {active && (
          <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 400 300" preserveAspectRatio="none">
            <defs>
              <mask id="face-hole">
                <rect width="400" height="300" fill="white" />
                <ellipse cx="200" cy="145" rx="88" ry="112" fill="black" />
              </mask>
            </defs>
            <rect width="400" height="300" fill="rgba(15,23,42,0.55)" mask="url(#face-hole)" />
            <ellipse cx="200" cy="145" rx="88" ry="112" fill="none" stroke="rgba(255,255,255,0.25)" strokeWidth="4" />
            <ellipse
              cx="200"
              cy="145"
              rx="88"
              ry="112"
              fill="none"
              stroke="#22c55e"
              strokeWidth="5"
              strokeLinecap="round"
              pathLength={100}
              strokeDasharray={`${progressPct} 100`}
              style={{ transition: 'stroke-dasharray 0.4s ease' }}
            />
          </svg>
        )}
        {flash && <div className="absolute inset-0 bg-white/60 pointer-events-none" />}

        {active && (
          <div className="absolute bottom-3 inset-x-3 flex items-center gap-3 bg-slate-900/80 text-white rounded-xl px-4 py-2.5">
            <span className="shrink-0 text-emerald-300">{current.icon}</span>
            <div className="min-w-0">
              <div className="text-sm font-extrabold">
                Bước {Math.min(stepIdx + 1, STEPS.length)}/{STEPS.length}: {current.label}
              </div>
              <div className="text-[11px] text-slate-200 truncate">{message}</div>
            </div>
          </div>
        )}

        {!active && (
          <div className="relative text-center px-6 space-y-3 text-white">
            {phase === 'done' ? (
              <>
                <CheckCircle className="h-12 w-12 text-emerald-400 mx-auto" />
                <p className="text-sm font-bold">Đã quét đủ 5 góc khuôn mặt</p>
              </>
            ) : phase === 'error' ? (
              <>
                <AlertTriangle className="h-10 w-10 text-amber-400 mx-auto" />
                <p className="text-xs text-slate-200 max-w-sm mx-auto">{message}</p>
              </>
            ) : (
              <>
                <ScanFace className="h-12 w-12 text-blue-300 mx-auto" />
                <p className="text-sm font-bold">Quét khuôn mặt giống Face ID trên điện thoại</p>
                <p className="text-xs text-slate-300 max-w-sm mx-auto">
                  Sinh viên ngồi trước camera, làm theo hướng dẫn: nhìn thẳng, quay trái, quay phải, ngẩng lên, cúi xuống.
                  Hệ thống tự chụp ở từng góc.
                </p>
              </>
            )}
            <button
              type="button"
              disabled={disabled}
              onClick={startScan}
              className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-500 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
            >
              {phase === 'idle' ? <Camera className="h-4 w-4" /> : <RefreshCw className="h-4 w-4" />}
              {phase === 'idle' ? 'Bắt đầu quét' : 'Quét lại'}
            </button>
          </div>
        )}
      </div>

      {/* Danh sách 5 góc */}
      <div className="space-y-2.5">
        {STEPS.map((s, idx) => {
          const shot = captures[s.key];
          const isCurrent = active && idx === stepIdx && !shot;
          return (
            <div
              key={s.key}
              className={`flex items-center gap-3 rounded-xl border p-2.5 transition-colors ${
                shot
                  ? 'border-emerald-200 bg-emerald-50/60'
                  : isCurrent
                  ? 'border-blue-300 bg-blue-50 ring-2 ring-blue-200'
                  : 'border-slate-200 bg-white'
              }`}
            >
              <div className="h-12 w-12 rounded-lg overflow-hidden bg-slate-100 shrink-0 flex items-center justify-center text-slate-400">
                {shot ? <img src={shot} alt={s.label} className="h-full w-full object-cover" /> : s.icon}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold text-slate-900">
                  {idx + 1}. {s.label}
                </div>
                <div className="text-[11px] text-slate-500 truncate">{s.hint}</div>
              </div>
              {shot ? (
                <CheckCircle className="h-5 w-5 text-emerald-600 shrink-0" />
              ) : isCurrent ? (
                <RefreshCw className="h-4 w-4 text-blue-600 animate-spin shrink-0" />
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
