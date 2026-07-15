"""
main.py
=======
Gecekondu hasar tespiti — FastAPI çıkarım servisi.

YOLOv8m-OBB modelini (best.pt) bellekte tutar, gönderilen kuşbakışı görüntüde
binaları döndürülmüş kutularla (OBB) tespit eder ve hasar sınıfını döner.
Panel bu servise Next.js API route'u üzerinden ulaşır (src/app/api/vision/).

Kullanım:
    python main.py                       # 127.0.0.1:8008
    ATA_MODEL_PATH=/yol/best.pt python main.py
    ATA_DEVICE=cpu python main.py        # GPU yoksa

GPL-3.0-only
"""

import io
import os
import time
from contextlib import asynccontextmanager
from pathlib import Path

import uvicorn
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image

from damage_classes import (
    CLASS_COLOR,
    CLASS_LABEL,
    CLASS_NAMES,
    DEFAULT_CONF,
    DEFAULT_IMGSZ,
    DEFAULT_IOU,
    priority_of,
)

# ─── Yapılandırma ────────────────────────────────────────────────────────────
REPO_ROOT = Path(__file__).resolve().parents[1]

MODEL_PATH = Path(os.getenv("ATA_MODEL_PATH", REPO_ROOT / "eklenecekler" / "best.pt"))
DEVICE = os.getenv("ATA_DEVICE", "")  # "" → ultralytics otomatik seçer (varsa CUDA)
HOST = os.getenv("ATA_VISION_HOST", "127.0.0.1")
PORT = int(os.getenv("ATA_VISION_PORT", "8008"))
CONF = float(os.getenv("ATA_CONF", DEFAULT_CONF))
IOU = float(os.getenv("ATA_IOU", DEFAULT_IOU))
IMGSZ = int(os.getenv("ATA_IMGSZ", DEFAULT_IMGSZ))

# Panel aynı origin'den (Next.js) proxy'liyor; yine de doğrudan erişim için açık.
ALLOWED_ORIGINS = os.getenv(
    "ATA_ALLOWED_ORIGINS", "http://localhost:4000,http://127.0.0.1:4000"
).split(",")

_model = None
_device_label = "unknown"


def _load_model() -> None:
    """Modeli bir kez yükle ve ısıt. Süreç ömrü boyunca bellekte kalır."""
    global _model, _device_label

    if not MODEL_PATH.exists():
        raise FileNotFoundError(f"Model bulunamadı: {MODEL_PATH}")

    import torch
    from ultralytics import YOLO

    _model = YOLO(str(MODEL_PATH))
    if DEVICE:
        _model.to(DEVICE)
        _device_label = DEVICE
    else:
        _device_label = "cuda:0" if torch.cuda.is_available() else "cpu"

    # Isıtma turu: ilk gerçek istek CUDA kernel derlemesini beklemesin.
    warm = Image.new("RGB", (IMGSZ, IMGSZ))
    _model.predict(source=warm, conf=CONF, iou=IOU, imgsz=IMGSZ, verbose=False)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    _load_model()
    print(f"[ata-vision] model hazır: {MODEL_PATH.name} @ {_device_label}")
    yield
    print("[ata-vision] kapanıyor")


app = FastAPI(title="Ata İHA — Gecekondu Hasar Tespiti", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


@app.get("/health")
def health() -> dict:
    """Panel bu ucu servisin ayakta olup olmadığını anlamak için yoklar."""
    return {
        "status": "ok" if _model is not None else "loading",
        "model": MODEL_PATH.name,
        "device": _device_label,
        "imgsz": IMGSZ,
        "conf": CONF,
        "iou": IOU,
        "classes": [
            {
                "cls": c,
                "label": CLASS_LABEL[c],
                "color": CLASS_COLOR[c],
                "priority": priority_of(c),
            }
            for c in CLASS_NAMES
        ],
    }


@app.post("/detect")
async def detect(file: UploadFile = File(...)) -> dict:
    """
    Tek bir kuşbakışı görüntüde hasar tespiti yapar.

    Dönen `corners` piksel uzayındadır (görüntünün sol-üstü 0,0). Coğrafi
    dönüşümü panel yapar — servis harita hakkında hiçbir şey bilmez.
    """
    if _model is None:
        raise HTTPException(status_code=503, detail="Model henüz yüklenmedi")

    raw = await file.read()
    try:
        image = Image.open(io.BytesIO(raw)).convert("RGB")
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Görüntü okunamadı: {exc}") from exc

    started = time.perf_counter()
    result = _model.predict(
        source=image, conf=CONF, iou=IOU, imgsz=IMGSZ, verbose=False
    )[0]
    elapsed_ms = round((time.perf_counter() - started) * 1000, 1)

    detections = []
    obb = result.obb

    if obb is not None and len(obb) > 0:
        corners_all = obb.xyxyxyxy.cpu().numpy()  # (N, 4, 2) piksel
        boxes_all = obb.xywhr.cpu().numpy()  # (N, 5) cx, cy, w, h, radyan
        cls_all = obb.cls.cpu().numpy().astype(int)
        conf_all = obb.conf.cpu().numpy()

        for i in range(len(corners_all)):
            cls_id = int(cls_all[i])
            cls_name = CLASS_NAMES[cls_id] if cls_id < len(CLASS_NAMES) else str(cls_id)
            cx, cy, w, h, rot = (float(v) for v in boxes_all[i])

            detections.append(
                {
                    "cls": cls_name,
                    "label": CLASS_LABEL.get(cls_name, cls_name),
                    "conf": round(float(conf_all[i]), 4),
                    "priority": priority_of(cls_name),
                    "corners": [[round(float(x), 2), round(float(y), 2)] for x, y in corners_all[i]],
                    "cx": round(cx, 2),
                    "cy": round(cy, 2),
                    "w": round(w, 2),
                    "h": round(h, 2),
                    "angle": round(rot, 4),
                }
            )

    # En acil önce (K → O), eşitlikte yüksek güven önce.
    detections.sort(key=lambda d: (d["priority"], -d["conf"]))

    counts = {c: 0 for c in CLASS_NAMES}
    for d in detections:
        counts[d["cls"]] = counts.get(d["cls"], 0) + 1

    return {
        "imgWidth": image.width,
        "imgHeight": image.height,
        "total": len(detections),
        "counts": counts,
        "elapsedMs": elapsed_ms,
        "detections": detections,
    }


if __name__ == "__main__":
    uvicorn.run(app, host=HOST, port=PORT, log_level="info")
