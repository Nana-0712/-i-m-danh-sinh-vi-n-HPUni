"""
Module xu ly khuon mat THAT cho he thong diem danh eHPUni.

Su dung:
- face_recognition (dua tren dlib): trich embedding 128 chieu THAT cua
  khuon mat tu anh chup camera thuc. Day la deep embedding chinh xac cao,
  khac voi vector hinh hoc don gian truoc day.
- OpenCV (cv2.solvePnP): tinh goc quay dau THAT (yaw/pitch/roll) tu cac
  diem moc (landmark) 2D tren anh, dung de kiem tra liveness (yeu cau
  sinh vien thuc su quay dau trai/phai/ngang len).

Nguong so khop khuon mat: >= 85% (quy doi tu khoang cach Euclidean giua
2 embedding 128-D theo cong thuc cua face_recognition).
"""

import base64
import io
from dataclasses import dataclass
from typing import Optional

import cv2
import face_recognition
import numpy as np
from PIL import Image

# Nguong so khop khuon mat (%) - theo yeu cau cua nguoi dung he thong.
MATCH_THRESHOLD_PERCENT = 85.0

# Khoang cach Euclidean toi da giua 2 embedding 128-D de face_recognition
# coi la "cung mot nguoi" (gia tri chuan cua thu vien la 0.6). Chung ta se
# tu quy doi khoang cach nay sang % giong nhau de khop voi nguong 85%.
FACE_DISTANCE_AT_ZERO_PERCENT = 1.0  # khoang cach >= gia tri nay => 0%
FACE_DISTANCE_AT_HUNDRED_PERCENT = 0.0  # khoang cach == 0 => 100% giong nhau


class NoFaceDetectedError(Exception):
    """Khong tim thay khuon mat nao trong anh."""


class MultipleFacesDetectedError(Exception):
    """Tim thay nhieu hon mot khuon mat trong anh."""


@dataclass
class FaceAnalysisResult:
    embedding: np.ndarray  # vector 128 chieu (deep embedding thuc tu dlib)
    yaw_deg: float
    pitch_deg: float
    roll_deg: float
    face_location: tuple  # (top, right, bottom, left) tren anh, theo pixel
    face_count: int  # tong so khuon mat phat hien duoc trong anh


def decode_base64_image(data_url_or_b64: str) -> np.ndarray:
    """
    Giai ma chuoi base64 (co the la full data URL 'data:image/jpeg;base64,...'
    hoac chuoi base64 thuan) thanh anh numpy array dang RGB (chuan cho
    face_recognition).
    """
    if "," in data_url_or_b64 and data_url_or_b64.strip().startswith("data:"):
        b64_data = data_url_or_b64.split(",", 1)[1]
    else:
        b64_data = data_url_or_b64

    raw_bytes = base64.b64decode(b64_data)
    pil_image = Image.open(io.BytesIO(raw_bytes)).convert("RGB")
    return np.array(pil_image)


def encode_image_to_jpeg_bytes(image_rgb: np.ndarray, quality: int = 90) -> bytes:
    """Ma hoa anh numpy array (RGB) thanh JPEG bytes de luu file thuc xuong dia."""
    pil_image = Image.fromarray(image_rgb)
    buffer = io.BytesIO()
    pil_image.save(buffer, format="JPEG", quality=quality)
    return buffer.getvalue()


# Cac chi so landmark 2D (theo dinh dang tra ve cua face_recognition /
# dlib 68-point) dung de uoc luong pose dau bang cv2.solvePnP. Day la cac
# diem chuan: dau mui, cam, mat trai/phai, mep mieng trai/phai.
_POSE_LANDMARK_KEYS = {
    "nose_tip": ("nose_bridge", -1),  # diem cuoi cua nose_bridge la dau mui
    "chin": ("chin", 8),  # diem giua cam trong day 17 diem chin
    "left_eye_corner": ("left_eye", 0),
    "right_eye_corner": ("right_eye", 3),
    "left_mouth_corner": ("top_lip", 0),
    "right_mouth_corner": ("top_lip", 6),
}

# Mo hinh 3D chuan (don vi tuy y, mm) cua cac diem moc tren mat - dung
# trong thuat toan solvePnP de uoc luong huong xoay dau thuc trong khong
# gian 3D tu vi tri 2D tren anh. Day la mo hinh trung binh khuon mat nguoi
# duoc su dung pho bien trong cac bai toan head pose estimation.
_MODEL_POINTS_3D = np.array(
    [
        (0.0, 0.0, 0.0),  # dau mui
        (0.0, -330.0, -65.0),  # cam
        (-225.0, 170.0, -135.0),  # goc mat trai
        (225.0, 170.0, -135.0),  # goc mat phai
        (-150.0, -150.0, -125.0),  # goc mieng trai
        (150.0, -150.0, -125.0),  # goc mieng phai
    ],
    dtype=np.float64,
)


def _extract_pose_points_2d(landmarks: dict) -> Optional[np.ndarray]:
    """Lay 6 diem 2D can thiet tu landmarks cua face_recognition de dua vao solvePnP."""
    try:
        nose_tip = landmarks["nose_bridge"][-1]
        chin = landmarks["chin"][8]
        left_eye_corner = landmarks["left_eye"][0]
        right_eye_corner = landmarks["right_eye"][3]
        left_mouth_corner = landmarks["top_lip"][0]
        right_mouth_corner = landmarks["top_lip"][6]
    except (KeyError, IndexError):
        return None

    return np.array(
        [nose_tip, chin, left_eye_corner, right_eye_corner, left_mouth_corner, right_mouth_corner],
        dtype=np.float64,
    )


def estimate_head_pose(image_rgb: np.ndarray, landmarks: dict) -> tuple:
    """
    Uoc luong goc quay dau THAT (yaw, pitch, roll - don vi do) bang
    cv2.solvePnP, dua tren 6 diem landmark 2D thuc te phat hien duoc tren
    anh va mo hinh 3D chuan cua khuon mat nguoi.

    yaw > 0: quay dau sang phai (theo huong nhin cua nguoi, tren anh da lat)
    yaw < 0: quay dau sang trai
    pitch > 0: ngang dau len; pitch < 0: cui dau xuong
    """
    points_2d = _extract_pose_points_2d(landmarks)
    if points_2d is None:
        return 0.0, 0.0, 0.0

    h, w = image_rgb.shape[:2]
    focal_length = w
    center = (w / 2, h / 2)
    camera_matrix = np.array(
        [[focal_length, 0, center[0]], [0, focal_length, center[1]], [0, 0, 1]],
        dtype=np.float64,
    )
    dist_coeffs = np.zeros((4, 1))  # gia dinh khong co distortion ong kinh dang ke

    success, rotation_vector, _translation_vector = cv2.solvePnP(
        _MODEL_POINTS_3D,
        points_2d,
        camera_matrix,
        dist_coeffs,
        flags=cv2.SOLVEPNP_ITERATIVE,
    )

    if not success:
        return 0.0, 0.0, 0.0

    rotation_matrix, _ = cv2.Rodrigues(rotation_vector)

    # Phan ra goc Euler (yaw, pitch, roll) tu ma tran xoay 3x3 thuc.
    sy = np.sqrt(rotation_matrix[0, 0] ** 2 + rotation_matrix[1, 0] ** 2)
    singular = sy < 1e-6

    if not singular:
        pitch = np.degrees(np.arctan2(-rotation_matrix[2, 0], sy))
        yaw = np.degrees(np.arctan2(rotation_matrix[1, 0], rotation_matrix[0, 0]))
        roll = np.degrees(np.arctan2(rotation_matrix[2, 1], rotation_matrix[2, 2]))
    else:
        pitch = np.degrees(np.arctan2(-rotation_matrix[2, 0], sy))
        yaw = 0.0
        roll = np.degrees(np.arctan2(-rotation_matrix[1, 2], rotation_matrix[1, 1]))

    return float(yaw), float(pitch), float(roll)


def analyze_face(image_rgb: np.ndarray, allow_multiple: bool = False, num_jitters: int = 1) -> FaceAnalysisResult:
    """
    Phat hien khuon mat THAT trong anh, trich embedding 128-D THAT (dlib)
    va tinh goc quay dau THAT bang OpenCV. Neu co nhieu khuon mat, chon
    khuon mat LON NHAT (gan camera nhat = nguoi dang dung he thong).
    """
    # number_of_times_to_upsample=1: phong to anh len 1 lan truoc khi quet,
    # giup detector HOG de phat hien khuon mat nho/xa camera hon - danh doi
    # bang thoi gian xu ly cham hon mot chut (van du nhanh cho ~2 lan/giay).
    face_locations = face_recognition.face_locations(image_rgb, number_of_times_to_upsample=1, model="hog")

    if len(face_locations) == 0:
        raise NoFaceDetectedError("Khong phat hien duoc khuon mat nao trong anh.")

    if len(face_locations) > 1 and not allow_multiple:
        raise MultipleFacesDetectedError(
            f"Phat hien {len(face_locations)} khuon mat trong khung hinh. "
            "Vui long dam bao chi co MOT nguoi trong khung hinh khi quet."
        )

    # Chon khuon mat lon nhat (gan camera nhat) - tranh nham nguoi khac o nen.
    def face_area(loc):
        top, right, bottom, left = loc
        return (bottom - top) * (right - left)

    primary_location = max(face_locations, key=face_area)

    # num_jitters: so lan dlib resample anh khi tinh embedding roi lay trung binh.
    # Cao hon = embedding on dinh hon (giam hien tuong do tuong dong 'gan dat
    # nhung chua du' ma khong can ha nguong 85%). Mac dinh 1 cho liveness
    # realtime; dang ky/xac thuc dung gia tri cao hon (chay 1 lan, khong realtime).
    encodings = face_recognition.face_encodings(
        image_rgb, known_face_locations=[primary_location], num_jitters=num_jitters
    )
    if not encodings:
        raise NoFaceDetectedError("Khong trich xuat duoc dac trung khuon mat (anh qua mo hoac thieu sang).")

    embedding = encodings[0]

    landmarks_list = face_recognition.face_landmarks(image_rgb, face_locations=[primary_location])
    yaw_deg = pitch_deg = roll_deg = 0.0
    if landmarks_list:
        yaw_deg, pitch_deg, roll_deg = estimate_head_pose(image_rgb, landmarks_list[0])

    return FaceAnalysisResult(
        embedding=embedding,
        yaw_deg=yaw_deg,
        pitch_deg=pitch_deg,
        roll_deg=roll_deg,
        face_location=primary_location,
        face_count=len(face_locations),
    )


def compare_embeddings(embedding_a: np.ndarray, embedding_b: np.ndarray) -> float:
    """
    So sanh 2 embedding 128-D THAT bang khoang cach Euclidean (chuan cua
    face_recognition), quy doi ve % giong nhau (0-100).
    """
    distance = float(np.linalg.norm(embedding_a - embedding_b))

    # Quy doi tuyen tinh: khoang cach 0 -> 100%, khoang cach >= 1.0 -> 0%.
    # Diem ngat chuan cua face_recognition la 0.6 (~match), tuong ung ~40%
    # trong thang quy doi nay - nhung he thong nay dung nguong rieng 85%
    # (chat hon nguong mac dinh cua thu vien) theo yeu cau dam bao chinh xac.
    percent = (1.0 - min(distance, FACE_DISTANCE_AT_ZERO_PERCENT) / FACE_DISTANCE_AT_ZERO_PERCENT) * 100.0
    return round(max(0.0, min(100.0, percent)), 2)


def compare_embedding_to_many(embedding: np.ndarray, registered_embeddings: list) -> float:
    """
    So sanh MOT embedding (luc quet/diem danh) voi NHIEU embedding mau da
    dang ky (luc dang ky Face ID chup 5 anh -> 5 embedding). Tra ve %
    giong nhau CAO NHAT trong so do - chi can mot mau khop tot la du xac
    nhan dung nguoi, vi cac mau chup o cac goc/anh sang khac nhau.
    """
    if not registered_embeddings:
        return 0.0
    best = 0.0
    for stored in registered_embeddings:
        stored_arr = np.array(stored, dtype=np.float64)
        sim = compare_embeddings(embedding, stored_arr)
        if sim > best:
            best = sim
    return best


# Cac ky tu KHONG duoc phep xuat hien trong ten file/thu muc tren He dieu
# hanh Windows: \ / : * ? " < > |  (NTFS chan hoan toan). Dau tieng Viet
# va khoang trang van duoc giu nguyen vi Windows/macOS/Linux hien dai deu
# ho tro Unicode trong ten file/thu muc.
_UNSAFE_FILENAME_CHARS = '\\/:*?"<>|'


def build_student_folder_name(student_id: str, student_name: str) -> str:
    """
    Tao ten thu muc rieng cho moi sinh vien theo dinh dang
    "MaSinhVien_Ho Ten Sinh Vien", giu nguyen dau tieng Viet + khoang
    trang, chi loai bo cac ky tu thuc su khong hop le tren filesystem.
    Vi du: build_student_folder_name("SV2021001", "Nguyễn Văn A")
          -> "SV2021001_Nguyễn Văn A"
    """
    safe_name = "".join(c for c in student_name.strip() if c not in _UNSAFE_FILENAME_CHARS)
    safe_id = "".join(c for c in student_id.strip() if c not in _UNSAFE_FILENAME_CHARS)
    folder = f"{safe_id}_{safe_name}".strip()
    return folder or safe_id or "unknown_student"
