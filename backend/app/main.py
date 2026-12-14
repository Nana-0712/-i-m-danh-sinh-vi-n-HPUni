"""
FastAPI Face Server cho he thong diem danh eHPUni - PHIEN BAN PYTHON.

Thay the hoan toan MediaPipe (chay tren trinh duyet) bang xu ly anh
THAT o backend Python, dung face_recognition (dlib 128-D embedding) +
OpenCV (uoc luong goc quay dau bang solvePnP).

Dang ky Face ID: chup 5 anh mau / sinh vien (nhin thang/trai/phai/len/
thang lan 2) de tang do on dinh so khop - moi anh la 1 embedding rieng,
luc verify so khop voi TOAN BO 5 embedding va lay % cao nhat.

Anh duoc luu theo thu muc RIENG cho moi sinh vien, dat ten theo dinh dang
"MaSinhVien_Ho Ten" (giu dau tieng Viet + khoang trang):
  uploads/faces/SV2021001_Nguyễn Văn A/sample_1.jpg ... sample_5.jpg
  uploads/attendance/SV2021001_Nguyễn Văn A/2026-06-28_071503.jpg

Endpoints chinh:
- POST /api/faces/register        Dang ky khuon mat (luu N anh + N embedding thuc)
- DELETE /api/faces/{student_id}  Xoa du lieu khuon mat da dang ky
- POST /api/faces/liveness-check  Kiem tra 1 frame: co khuon mat khong, goc quay bao nhieu
- POST /api/faces/verify          Xac thuc diem danh: so khop embedding >= 85%

Chay: uvicorn app.main:app --reload --port 8787
"""

import json
import time
from pathlib import Path
from typing import List, Optional

import numpy as np
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from app.face_engine import (
    MultipleFacesDetectedError,
    NoFaceDetectedError,
    analyze_face,
    compare_embeddings,
    compare_embedding_to_many,
    decode_base64_image,
    encode_image_to_jpeg_bytes,
    build_student_folder_name,
    MATCH_THRESHOLD_PERCENT,
)

# So anh mau toi thieu/toi da khi dang ky Face ID - theo yeu cau dung 5
# anh/lan dang ky de tang do chinh xac so khop.
REQUIRED_SAMPLE_COUNT = 5

# So lan resample anh khi tinh embedding cho dang ky/xac thuc (KHONG dung cho
# liveness-check vi do can chay realtime ~2 lan/giay). Gia tri cao hon giup
# embedding on dinh hon, giam hien tuong do tuong dong 70-84% ma KHONG can
# ha nguong chap nhan 85%.
NUM_JITTERS_HIGH_ACCURACY = 15

# ---------- Cau hinh duong dan luu du lieu THAT xuong dia ----------

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
UPLOADS_DIR = BASE_DIR / "uploads"
FACES_DIR = UPLOADS_DIR / "faces"
ATTENDANCE_DIR = UPLOADS_DIR / "attendance"
EMBEDDINGS_FILE = DATA_DIR / "face-embeddings.json"
ATTENDANCE_LOG_FILE = DATA_DIR / "attendance-log.json"

for d in (DATA_DIR, UPLOADS_DIR, FACES_DIR, ATTENDANCE_DIR):
    d.mkdir(parents=True, exist_ok=True)

app = FastAPI(title="eHPUni Face Server (Python)")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Cho phep truy cap truc tiep anh da luu qua URL /uploads/...
app.mount("/uploads", StaticFiles(directory=str(UPLOADS_DIR)), name="uploads")


# ---------- Luu tru embedding (file JSON tren dia, don gian, khong can DB) ----------


def _load_embeddings() -> dict:
    if not EMBEDDINGS_FILE.exists():
        return {}
    try:
        with open(EMBEDDINGS_FILE, "r", encoding="utf-8") as f:
            return json.load(f)
    except (json.JSONDecodeError, OSError):
        return {}


def _save_embeddings(data: dict) -> None:
    with open(EMBEDDINGS_FILE, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)


def _load_attendance_logs() -> list:
    if not ATTENDANCE_LOG_FILE.exists():
        return []
    try:
        with open(ATTENDANCE_LOG_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
            return data if isinstance(data, list) else []
    except (json.JSONDecodeError, OSError):
        return []


def _append_attendance_log(entry: dict) -> None:
    log = _load_attendance_logs()
    log.insert(0, entry)
    with open(ATTENDANCE_LOG_FILE, "w", encoding="utf-8") as f:
        json.dump(log, f, indent=2, ensure_ascii=False)


def _remove_dir_if_exists(dir_path: Path) -> None:
    """Xoa toan bo thu muc (va noi dung ben trong) neu ton tai, bo qua loi."""
    if not dir_path.exists():
        return
    try:
        for child in dir_path.iterdir():
            if child.is_file():
                child.unlink()
        dir_path.rmdir()
    except OSError:
        pass


# ---------- Pydantic models cho request body ----------


class RegisterFaceRequest(BaseModel):
    studentId: str
    studentName: str
    imageDataUrls: List[str]  # 5 anh mau (nhin thang/trai/phai/len/thang lan 2)


class LivenessCheckRequest(BaseModel):
    imageDataUrl: str


class VerifyFaceRequest(BaseModel):
    studentId: str
    classSectionId: str
    imageDataUrl: str


# ---------- Endpoints ----------


@app.get("/api/health")
def health_check():
    return {"ok": True, "message": "eHPUni Face Server (Python/FastAPI) dang hoat dong."}


@app.post("/api/faces/register")
def register_face(payload: RegisterFaceRequest):
    """
    Dang ky khuon mat THAT bang NHIEU anh mau (mac dinh 5 anh: nhin thang/
    trai/phai/len/thang lan 2) de tang do on dinh so khop. Moi anh duoc
    phan tich rieng, trich embedding 128-D thuc, kiem tra trung voi nguoi
    khac da dang ky (lay % khop CAO NHAT trong cac mau), roi luu toan bo
    anh + embedding xuong THU MUC RIENG cua sinh vien do.
    """
    if len(payload.imageDataUrls) < REQUIRED_SAMPLE_COUNT:
        raise HTTPException(
            status_code=400,
            detail=f"Cần đủ {REQUIRED_SAMPLE_COUNT} ảnh mẫu để đăng ký Face ID (hiện chỉ nhận được {len(payload.imageDataUrls)}).",
        )

    # Phan tich tat ca anh truoc, neu BAT KY anh nao loi (khong thay mat,
    # nhieu mat) thi dung lai ngay, khong luu gi xuong dia.
    analyses = []
    for idx, data_url in enumerate(payload.imageDataUrls[:REQUIRED_SAMPLE_COUNT]):
        try:
            image_rgb = decode_base64_image(data_url)
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Ảnh mẫu số {idx + 1} không hợp lệ: {exc}")

        try:
            analysis = analyze_face(image_rgb, num_jitters=NUM_JITTERS_HIGH_ACCURACY)
        except NoFaceDetectedError:
            raise HTTPException(
                status_code=400,
                detail=f"Không phát hiện được khuôn mặt ở ảnh mẫu số {idx + 1}. Vui lòng thử lại toàn bộ quy trình chụp.",
            )
        except MultipleFacesDetectedError as exc:
            raise HTTPException(status_code=400, detail=f"Ảnh mẫu số {idx + 1}: {exc}")

        analyses.append((image_rgb, analysis))

    embeddings_db = _load_embeddings()

    # Kiem tra trung khuon mat voi NGUOI KHAC da dang ky - so khop TUNG anh
    # mau moi (analyses) voi TOAN BO embedding da luu cua nguoi khac, lay %
    # cao nhat. Chi can 1 trong 5 anh trung voi nguoi khac la chan dang ky.
    for other_id, record in embeddings_db.items():
        if other_id == payload.studentId:
            continue
        other_embeddings = record.get("embeddings") or ([record["embedding"]] if "embedding" in record else [])
        for _img, analysis in analyses:
            similarity = compare_embedding_to_many(analysis.embedding, other_embeddings)
            if similarity >= MATCH_THRESHOLD_PERCENT:
                raise HTTPException(
                    status_code=409,
                    detail=(
                        f"Khuôn mặt này khớp {similarity:.1f}% với sinh viên đã đăng ký "
                        f"(MSV: {other_id}). Mỗi khuôn mặt thực chỉ được gắn với một tài khoản."
                    ),
                )

    # Xoa thu muc cu cua sinh vien nay (neu dang ky lai / doi ten) de khong
    # rac dia voi anh mau cu khong con dung.
    previous = embeddings_db.get(payload.studentId)
    if previous and previous.get("folderName"):
        _remove_dir_if_exists(FACES_DIR / previous["folderName"])

    folder_name = build_student_folder_name(payload.studentId, payload.studentName)
    student_dir = FACES_DIR / folder_name
    student_dir.mkdir(parents=True, exist_ok=True)

    saved_image_paths = []
    embeddings_list = []
    for idx, (image_rgb, analysis) in enumerate(analyses):
        sample_file_name = f"sample_{idx + 1}.jpg"
        sample_path = student_dir / sample_file_name
        sample_path.write_bytes(encode_image_to_jpeg_bytes(image_rgb))
        saved_image_paths.append(f"/uploads/faces/{folder_name}/{sample_file_name}")
        embeddings_list.append(analysis.embedding.tolist())

    registered_at = time.strftime("%Y-%m-%dT%H:%M:%S")

    embeddings_db[payload.studentId] = {
        "studentId": payload.studentId,
        "studentName": payload.studentName,
        "folderName": folder_name,
        "embeddings": embeddings_list,
        "imagePaths": saved_image_paths,
        "imagePath": saved_image_paths[0],  # tuong thich nguoc: anh dai dien
        "registeredAt": registered_at,
    }
    _save_embeddings(embeddings_db)

    return {
        "ok": True,
        "imagePath": saved_image_paths[0],
        "imagePaths": saved_image_paths,
        "sampleCount": len(saved_image_paths),
        "registeredAt": registered_at,
    }


@app.delete("/api/faces/{student_id}")
def delete_face(student_id: str):
    embeddings = _load_embeddings()
    record = embeddings.get(student_id)
    if record and record.get("folderName"):
        _remove_dir_if_exists(FACES_DIR / record["folderName"])
    elif record and record.get("imagePath"):
        # Tuong thich nguoc voi du lieu cu (truoc khi co thu muc rieng)
        old_path = UPLOADS_DIR / record["imagePath"].lstrip("/").replace("uploads/", "", 1)
        if old_path.exists():
            try:
                old_path.unlink()
            except OSError:
                pass
    embeddings.pop(student_id, None)
    _save_embeddings(embeddings)
    return {"ok": True}


@app.post("/api/faces/liveness-check")
def liveness_check(payload: LivenessCheckRequest):
    """
    Phan tich MOT frame camera (goi lien tuc ~2-3 frame/giay tu trinh
    duyet) bang OpenCV + face_recognition: tra ve co phat hien khuon mat
    khong va goc quay dau THAT (yaw/pitch) de frontend dieu khien tien
    trinh kiem tra thuc the (nhin thang -> trai -> phai -> ngang len).
    Khong luu anh, khong so khop - chi dung de do goc realtime.
    """
    try:
        image_rgb = decode_base64_image(payload.imageDataUrl)
    except Exception as exc:
        print(f"[liveness-check] Loi giai ma anh: {exc}")
        raise HTTPException(status_code=400, detail=f"Anh khong hop le: {exc}")

    h, w = image_rgb.shape[:2]
    try:
        # allow_multiple=True: van lay goc cua khuon mat lon nhat ke ca khi
        # co nguoi khac trong khung hinh, chi bao so luong qua faceCount de
        # frontend canh bao - khong chan hoan toan tien trinh liveness.
        analysis = analyze_face(image_rgb, allow_multiple=True)
    except NoFaceDetectedError:
        print(f"[liveness-check] KHONG phat hien khuon mat (anh {w}x{h})")
        return {"ok": True, "faceDetected": False, "faceCount": 0, "yawDeg": 0, "pitchDeg": 0}

    print(
        f"[liveness-check] Phat hien {analysis.face_count} khuon mat (anh {w}x{h}), "
        f"yaw={analysis.yaw_deg:.1f} pitch={analysis.pitch_deg:.1f}"
    )

    return {
        "ok": True,
        "faceDetected": True,
        "faceCount": analysis.face_count,
        "yawDeg": round(analysis.yaw_deg, 2),
        "pitchDeg": round(analysis.pitch_deg, 2),
    }


@app.get("/api/faces/stats")
def get_face_stats():
    logs = _load_attendance_logs()
    total_attempts = len(logs)
    success_count = sum(1 for item in logs if item.get("passed") is True)
    fail_count = total_attempts - success_count
    return {
        "ok": True,
        "totalAttempts": total_attempts,
        "successCount": success_count,
        "failCount": fail_count,
        "logs": logs[:200],
    }


@app.post("/api/faces/verify")
def verify_face(payload: VerifyFaceRequest):
    """
    Xac thuc diem danh: phan tich anh chup THAT, trich embedding THAT, so
    khop voi TOAN BO cac embedding mau da dang ky cua DUNG sinh vien dang
    dang nhap (lay % khop CAO NHAT trong cac mau). Nguong dat: >= 85%.
    Luu ket qua + anh vao thu muc rieng cua sinh vien trong attendance/.
    Ghi log ca truong hop thanh cong lan that bai (kem ly do).
    """
    now_iso = time.strftime("%Y-%m-%dT%H:%M:%S")
    try:
        image_rgb = decode_base64_image(payload.imageDataUrl)
    except Exception as exc:
        reason = f"Ảnh không hợp lệ: {exc}"
        _append_attendance_log(
            {
                "studentId": payload.studentId,
                "classSectionId": payload.classSectionId,
                "timestamp": now_iso,
                "similarityPercent": 0.0,
                "passed": False,
                "reason": reason,
            }
        )
        raise HTTPException(status_code=400, detail=reason)

    embeddings_db = _load_embeddings()
    registered = embeddings_db.get(payload.studentId)

    if not registered:
        reason = "Sinh viên chưa đăng ký khuôn mặt trên hệ thống."
        _append_attendance_log(
            {
                "studentId": payload.studentId,
                "classSectionId": payload.classSectionId,
                "timestamp": now_iso,
                "similarityPercent": 0.0,
                "passed": False,
                "reason": reason,
            }
        )
        raise HTTPException(status_code=404, detail=reason)

    try:
        analysis = analyze_face(image_rgb, num_jitters=NUM_JITTERS_HIGH_ACCURACY)
    except NoFaceDetectedError as exc:
        reason = str(exc)
        _append_attendance_log(
            {
                "studentId": payload.studentId,
                "classSectionId": payload.classSectionId,
                "timestamp": now_iso,
                "similarityPercent": 0.0,
                "passed": False,
                "reason": reason,
            }
        )
        raise HTTPException(status_code=400, detail=reason)
    except MultipleFacesDetectedError as exc:
        reason = str(exc)
        _append_attendance_log(
            {
                "studentId": payload.studentId,
                "classSectionId": payload.classSectionId,
                "timestamp": now_iso,
                "similarityPercent": 0.0,
                "passed": False,
                "reason": reason,
            }
        )
        raise HTTPException(status_code=400, detail=reason)

    registered_embeddings = registered.get("embeddings") or (
        [registered["embedding"]] if "embedding" in registered else []
    )
    similarity_percent = compare_embedding_to_many(analysis.embedding, registered_embeddings)
    passed = similarity_percent >= MATCH_THRESHOLD_PERCENT
    fail_reason = (
        None
        if passed
        else f"Độ tương đồng khuôn mặt {similarity_percent:.1f}% thấp hơn ngưỡng yêu cầu ({MATCH_THRESHOLD_PERCENT}%)."
    )

    folder_name = registered.get("folderName") or build_student_folder_name(
        payload.studentId, registered.get("studentName", payload.studentId)
    )
    student_attendance_dir = ATTENDANCE_DIR / folder_name
    student_attendance_dir.mkdir(parents=True, exist_ok=True)

    timestamp_str = time.strftime("%Y-%m-%d_%H%M%S")
    file_name = f"{timestamp_str}.jpg"
    file_path = student_attendance_dir / file_name
    file_path.write_bytes(encode_image_to_jpeg_bytes(image_rgb))
    image_path = f"/uploads/attendance/{folder_name}/{file_name}"

    _append_attendance_log(
        {
            "studentId": payload.studentId,
            "classSectionId": payload.classSectionId,
            "timestamp": now_iso,
            "similarityPercent": similarity_percent,
            "passed": passed,
            "reason": fail_reason,
            "imagePath": image_path,
        }
    )

    return {
        "ok": True,
        "passed": passed,
        "similarityPercent": similarity_percent,
        "threshold": MATCH_THRESHOLD_PERCENT,
        "reason": fail_reason,
        "imagePath": image_path,
    }
