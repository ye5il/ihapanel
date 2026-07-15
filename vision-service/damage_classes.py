"""
damage_classes.py
=================
Gecekondu hasar sınıfları — tek doğruluk kaynağı.

Sınıf kodları (K..O) modelin eğitildiği sırayla, yani model index'i = listedeki sıra.
Aynı sıra aynı zamanda müdahale önceliğidir: K en acil, O en sağlam.

GPL-3.0-only
"""

CLASS_NAMES = ["K", "L", "M", "N", "O"]

CLASS_LABEL = {
    "K": "Tamamen Yıkık",
    "L": "Ağır Hasarlı",
    "M": "Orta Hasarlı",
    "N": "Hafif Hasarlı",
    "O": "Sağlam",
}

# Kırmızıdan yeşile — panel ile aynı palet (src/lib/vision/damage-classes.ts)
CLASS_COLOR = {
    "K": "#dc3232",
    "L": "#e6821e",
    "M": "#dcc81e",
    "N": "#78c850",
    "O": "#32b432",
}

# Çıkarım varsayılanları (ahal/config.py ile aynı)
DEFAULT_CONF = 0.45
DEFAULT_IOU = 0.30
DEFAULT_IMGSZ = 1024


def priority_of(cls_name: str) -> int:
    """Müdahale önceliği: 0 = en acil (K). Bilinmeyen sınıf en sona."""
    try:
        return CLASS_NAMES.index(cls_name)
    except ValueError:
        return len(CLASS_NAMES)
