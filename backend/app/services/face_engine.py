"""OpenCV YuNet + SFace face processing and Fernet biometric encryption engine.

Models are loaded lazily only when face endpoints are invoked to keep laptop memory
usage low during normal dashboard navigation.
"""

import base64
from collections import deque
import threading
from typing import Any
from cryptography.fernet import Fernet, InvalidToken
import cv2
import numpy as np

from app.core.config import get_settings

YUNET_FILENAME = "face_detection_yunet_2023mar.onnx"
SFACE_FILENAME = "face_recognition_sface_2021dec.onnx"
MODEL_LABEL = "sface_2021dec"
ENCRYPTION_VERSION = "fernet-v1"
MAX_IMAGE_BYTES = 4 * 1024 * 1024  # 4 MB cap per frame

_model_lock = threading.Lock()
_detector = None
_recognizer = None


def _get_cipher() -> Fernet:
    key = get_settings().validated_biometric_key.encode("ascii")
    try:
        return Fernet(key)
    except (ValueError, UnicodeEncodeError) as exc:
        raise RuntimeError("BIOMETRIC_ENCRYPTION_KEY is not a valid Fernet key.") from exc


def encrypt_embedding(embedding: np.ndarray) -> bytes:
    """Serialize float32 embedding array and encrypt with Fernet before DB storage."""
    arr = np.asarray(embedding, dtype=np.float32).reshape(1, -1)
    return _get_cipher().encrypt(arr.tobytes())


def decrypt_embedding(ciphertext: bytes) -> np.ndarray:
    """Decrypt stored biometric ciphertext into a temporary in-memory float32 vector."""
    try:
        raw = _get_cipher().decrypt(bytes(ciphertext))
    except InvalidToken as exc:
        raise RuntimeError("Failed to decrypt stored face embedding (key mismatch).") from exc
    return np.frombuffer(raw, dtype=np.float32).reshape(1, -1)


def get_face_models():
    """Lazily initialize YuNet detector and SFace recognizer once per process."""
    global _detector, _recognizer
    if _detector is not None and _recognizer is not None:
        return _detector, _recognizer

    with _model_lock:
        if _detector is not None and _recognizer is not None:
            return _detector, _recognizer
        model_dir = get_settings().resolved_model_dir
        yunet_path = model_dir / YUNET_FILENAME
        sface_path = model_dir / SFACE_FILENAME
        if not yunet_path.is_file() or not sface_path.is_file():
            raise RuntimeError(
                f"Required ONNX models missing under '{model_dir}'. "
                f"Expected {YUNET_FILENAME} and {SFACE_FILENAME}."
            )
        _detector = cv2.FaceDetectorYN.create(str(yunet_path), "", (320, 320), 0.9, 0.3, 5000)
        _recognizer = cv2.FaceRecognizerSF.create(str(sface_path), "")
        return _detector, _recognizer


def decode_base64_image(data_url: str) -> np.ndarray:
    """Safely decode a base64 JPEG/PNG data URL into an OpenCV BGR image."""
    raw_text = (data_url or "").strip()
    if not raw_text:
        raise ValueError("Empty image payload.")
    if "," in raw_text and raw_text.lower().startswith("data:image/"):
        _, raw_text = raw_text.split(",", 1)
    try:
        img_bytes = base64.b64decode(raw_text, validate=True)
    except Exception as exc:
        raise ValueError("Invalid base64 image encoding.") from exc
    if not img_bytes or len(img_bytes) > MAX_IMAGE_BYTES:
        raise ValueError("Image size must be between 1 byte and 4 MB.")
    np_buf = np.frombuffer(img_bytes, dtype=np.uint8)
    frame = cv2.imdecode(np_buf, cv2.IMREAD_COLOR)
    if frame is None or frame.size == 0:
        raise ValueError("Corrupted or unsupported image format.")
    return frame


def assess_face_crop_quality(face_crop: np.ndarray, confidence: float) -> tuple[str | None, float]:
    """Validate face size, detector confidence, brightness, and sharpness."""
    if face_crop is None or face_crop.size == 0:
        return "Empty face region detected.", 0.0
    h, w = face_crop.shape[:2]
    if min(w, h) < 80:
        return "Face is too small; move closer to the camera.", 0.0
    if float(confidence) < 0.9:
        return "Face detection confidence is too low; face the camera clearly.", 0.0

    gray = cv2.cvtColor(face_crop, cv2.COLOR_BGR2GRAY)
    brightness = float(np.mean(gray))
    if brightness < 40:
        return "Image is too dark; improve lighting.", 0.0
    if brightness > 220:
        return "Image is overexposed; reduce direct glare.", 0.0

    sharpness = float(cv2.Laplacian(gray, cv2.CV_64F).var())
    if sharpness < 25:
        return "Image is blurry; hold still and try again.", 0.0

    quality_score = round(min(100.0, (float(confidence) * 50.0) + min(sharpness, 200.0) * 0.25), 1)
    return None, quality_score


def detect_and_extract_single_face(frame: np.ndarray) -> tuple[np.ndarray, np.ndarray, float]:
    """Enforce exactly one high-quality face and return (face_box, embedding, quality_score)."""
    detector, recognizer = get_face_models()
    height, width = frame.shape[:2]
    with _model_lock:
        detector.setInputSize((width, height))
        _, faces = detector.detect(frame)

    if faces is None or len(faces) == 0:
        raise ValueError("No face detected. Ensure the employee's face is visible in the frame.")
    if len(faces) > 1:
        raise ValueError("Multiple faces detected. Only one person may be in the frame.")

    face = faces[0]
    x, y, w, h = face[:4].astype(int)
    mx, my = int(w * 0.15), int(h * 0.20)
    x1, y1 = max(0, x - mx), max(0, y - my)
    x2, y2 = min(width, x + w + mx), min(height, y + h + my)
    crop = frame[y1:y2, x1:x2]
    confidence = float(face[14]) if len(face) > 14 else 1.0

    issue, quality_score = assess_face_crop_quality(crop, confidence)
    if issue:
        raise ValueError(issue)

    with _model_lock:
        aligned = recognizer.alignCrop(frame, face)
        embedding = recognizer.feature(aligned)
    return face, embedding, quality_score


def cosine_similarity(emb_a: np.ndarray, emb_b: np.ndarray) -> float:
    _, recognizer = get_face_models()
    with _model_lock:
        return float(recognizer.match(emb_a, emb_b, cv2.FaceRecognizerSF_FR_COSINE))


def face_pose_offset(face: np.ndarray) -> float | None:
    """Measure normalized horizontal nose displacement from eye midpoint (YuNet landmarks)."""
    if face is None or len(face) < 10:
        return None
    right_eye_x = float(face[4])
    left_eye_x = float(face[6])
    nose_x = float(face[8])
    eye_dist = abs(left_eye_x - right_eye_x)
    if eye_dist <= 1e-6:
        return None
    midpoint = (right_eye_x + left_eye_x) / 2.0
    return (nose_x - midpoint) / eye_dist


def verify_head_turn_liveness(
    faces: list[np.ndarray],
    *,
    expected_direction: str = "any",
    turn_delta_min: float = 0.16,
    return_delta_max: float = 0.12,
) -> tuple[bool, str]:
    """Verify live 3-step head turn (center -> turn left/right -> return center).

    Rejects static photographs where landmark pose stays flat across all frames.
    """
    if len(faces) < 3:
        return False, "At least 3 live frames (center, turn, return) are required for liveness check."

    offsets = [face_pose_offset(f) for f in faces]
    if any(val is None for val in offsets):
        return False, "Facial landmarks were unclear during liveness check. Improve lighting and retry."

    center_start = float(offsets[0])  # type: ignore[arg-type]
    turn_peak_candidates = [float(v) for v in offsets[1:-1]]  # type: ignore[arg-type]
    center_end = float(offsets[-1])  # type: ignore[arg-type]

    if abs(center_start) > 0.22:
        return False, "First frame must face straight toward the camera."

    best_delta = max(turn_peak_candidates, key=lambda v: abs(v - center_start)) - center_start
    if abs(best_delta) < turn_delta_min:
        return False, "Liveness check failed: insufficient head turn detected (static image rejected)."
    if expected_direction == "left" and best_delta > -turn_delta_min:
        return False, "Liveness check failed: please turn your head slightly to the left."
    if expected_direction == "right" and best_delta < turn_delta_min:
        return False, "Liveness check failed: please turn your head slightly to the right."

    if abs(center_end - center_start) > return_delta_max:
        return False, "Liveness check failed: return to looking straight at the camera for the final frame."

    return True, "Head-turn liveness verified."


def face_pose_category(face: np.ndarray, baseline: float = 0.0, deadband: float = 0.13) -> str | None:
    """Classify head yaw pose relative to a straight-on baseline."""
    offset = face_pose_offset(face)
    if offset is None:
        return None
    relative = offset - baseline
    if relative < -deadband:
        return "left"
    if relative > deadband:
        return "right"
    return "center"


class LiveTurnChallenge:
    """Stateful 3-phase head-turn liveness tracker for live WebSocket frames.

    Requires consecutive frames looking straight (baseline), turning toward the
    randomized direction, and returning straight. Rejects static photos/screens.
    """

    def __init__(self, direction: str, *, required_samples: int = 2) -> None:
        if direction not in ("left", "right"):
            raise ValueError("direction must be 'left' or 'right'.")
        self.direction = direction
        self._sign = -1 if direction == "left" else 1
        self._required = required_samples
        self.reset()

    def reset(self) -> None:
        self.phase = "center"
        self.baseline_samples: list[float] = []
        self.baseline: float = 0.0
        self.phase_samples = 0

    @property
    def complete(self) -> bool:
        return self.phase == "complete"

    def observe(self, face: np.ndarray) -> str:
        if self.complete:
            return self.phase
        offset = face_pose_offset(face)
        if offset is None:
            self.reset()
            return self.phase

        if self.phase == "center":
            if abs(offset) <= 0.18:
                self.baseline_samples.append(offset)
                if len(self.baseline_samples) >= self._required:
                    self.baseline = sum(self.baseline_samples) / len(self.baseline_samples)
                    self.phase = "turn"
                    self.phase_samples = 0
            else:
                self.baseline_samples.clear()
        elif self.phase == "turn":
            if self._sign * (offset - self.baseline) >= 0.15:
                self.phase_samples += 1
                if self.phase_samples >= self._required:
                    self.phase = "return"
                    self.phase_samples = 0
            else:
                self.phase_samples = 0
        elif self.phase == "return":
            if abs(offset - self.baseline) <= 0.12:
                self.phase_samples += 1
                if self.phase_samples >= self._required:
                    self.phase = "complete"
            else:
                self.phase_samples = 0
        return self.phase

    @property
    def instruction(self) -> str:
        if self.phase == "center":
            return "Look straight at the camera."
        if self.phase == "turn":
            return f"Slowly turn your head slightly to the {self.direction.upper()}."
        if self.phase == "return":
            return "Good! Now look straight back at the camera."
        return "Liveness verified."


class MatchVoteWindow:
    """Rolling frame vote window to prevent single-frame false positives."""

    def __init__(self, window_size: int = 5, required_matches: int = 3) -> None:
        if window_size < 1 or required_matches < 1 or required_matches > window_size:
            raise ValueError("Invalid vote window configuration.")
        self.window_size = window_size
        self.required_matches = required_matches
        self._votes: deque[bool] = deque(maxlen=window_size)

    def add(self, matched: bool) -> bool:
        self._votes.append(bool(matched))
        return sum(self._votes) >= self.required_matches

    def reset(self) -> None:
        self._votes.clear()

    @property
    def match_count(self) -> int:
        return sum(self._votes)

    @property
    def sample_count(self) -> int:
        return len(self._votes)


def decode_raw_image_bytes(img_bytes: bytes) -> np.ndarray:
    """Decode raw binary JPEG/PNG bytes (from WebSocket binary frame) into BGR image."""
    if not img_bytes or len(img_bytes) > MAX_IMAGE_BYTES:
        raise ValueError("Image size must be between 1 byte and 4 MB.")
    np_buf = np.frombuffer(img_bytes, dtype=np.uint8)
    frame = cv2.imdecode(np_buf, cv2.IMREAD_COLOR)
    if frame is None or frame.size == 0:
        raise ValueError("Corrupted or unsupported image format.")
    return frame


def analyze_live_frame(frame: np.ndarray) -> dict[str, Any]:
    """Run fast YuNet detection + quality assessment for live WebSocket feedback."""
    detector, _ = get_face_models()
    height, width = frame.shape[:2]
    with _model_lock:
        detector.setInputSize((width, height))
        _, faces = detector.detect(frame)

    if faces is None or len(faces) == 0:
        return {
            "face_count": 0,
            "box": None,
            "face": None,
            "confidence": 0.0,
            "quality_issue": "No face detected. Position your face inside the frame.",
            "quality_score": 0.0,
        }

    if len(faces) > 1:
        return {
            "face_count": len(faces),
            "box": None,
            "face": None,
            "confidence": 0.0,
            "quality_issue": "Multiple faces detected. Only one person may be in view.",
            "quality_score": 0.0,
        }

    face = faces[0]
    x, y, w, h = [int(v) for v in face[:4]]
    x_clamped = max(0, x)
    y_clamped = max(0, y)
    w_clamped = max(0, min(w, width - x_clamped))
    h_clamped = max(0, min(h, height - y_clamped))

    mx, my = int(w_clamped * 0.15), int(h_clamped * 0.20)
    x1, y1 = max(0, x_clamped - mx), max(0, y_clamped - my)
    x2, y2 = min(width, x_clamped + w_clamped + mx), min(height, y_clamped + h_clamped + my)
    crop = frame[y1:y2, x1:x2]
    confidence = float(face[14]) if len(face) > 14 else 1.0
    issue, quality_score = assess_face_crop_quality(crop, confidence)

    return {
        "face_count": 1,
        "box": {
            "x": x_clamped,
            "y": y_clamped,
            "w": w_clamped,
            "h": h_clamped,
            "frame_w": width,
            "frame_h": height,
        },
        "face": face,
        "confidence": round(confidence, 3),
        "quality_issue": issue,
        "quality_score": quality_score,
    }


def extract_embedding_from_face(frame: np.ndarray, face: np.ndarray) -> np.ndarray:
    """Extract an SFace embedding using an already-detected YuNet face landmark row."""
    _, recognizer = get_face_models()
    with _model_lock:
        aligned = recognizer.alignCrop(frame, face)
        return recognizer.feature(aligned)


def check_duplicate_or_ambiguous(
    embedding: np.ndarray,
    other_employees_embeddings: list[tuple[str, np.ndarray]],
    *,
    threshold: float,
    margin: float = 0.05,
    target_best_score: float | None = None,
) -> tuple[str | None, float]:
    """Return (matching_employee_code, score) if another employee matches or competes closely.

    Blocks both duplicate face enrollments (score >= threshold) and ambiguous
    attendance matches where another employee scores within `margin` of target.
    """
    best_code: str | None = None
    best_other_score = -1.0
    for code, other_emb in other_employees_embeddings:
        score = cosine_similarity(embedding, other_emb)
        if score > best_other_score:
            best_other_score = score
            best_code = code

    if best_code is None:
        return None, -1.0
    if best_other_score >= threshold:
        return best_code, best_other_score
    if target_best_score is not None and (target_best_score - best_other_score) < margin:
        return best_code, best_other_score
    return None, best_other_score
