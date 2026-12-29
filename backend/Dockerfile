# Digital Duty Monitoring System FastAPI Backend – Production Container
FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

# Minimal runtime libs for OpenCV (headless/contrib), curl for model download
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl libglib2.0-0 libsm6 libxext6 libxrender1 libgl1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt .
RUN pip install --upgrade pip && pip install -r requirements.txt

# Download official OpenCV Zoo YuNet & SFace ONNX models for live face scanning
RUN mkdir -p /app/models \
    && curl -fsSL -o /app/models/face_detection_yunet_2023mar.onnx \
       "https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx" \
    && curl -fsSL -o /app/models/face_recognition_sface_2021dec.onnx \
       "https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/face_recognition_sface/face_recognition_sface_2021dec.onnx" \
    && test "$(wc -c < /app/models/face_detection_yunet_2023mar.onnx)" -gt 200000 \
    && test "$(wc -c < /app/models/face_recognition_sface_2021dec.onnx)" -gt 30000000

COPY . .

# Run as non-root user and prepare writable runtime directories
RUN useradd -m nexora \
    && mkdir -p /app/storage/face_samples /app/storage/reports /app/backups /app/models \
    && chown -R nexora:nexora /app
USER nexora

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=3)"

CMD ["sh", "-c", "alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers"]
