# Altnautica Command — Kurulum & Çalıştırma

Bu depo, `AltnauticaCommand-0.33.0-amd64.deb` paketinin **içinden çıkarılmış,
derlenmiş/paketlenmiş** halidir (`.deb` extract'i). Buradan düzenleyip
çalıştırabilir, gerekirse yeniden paketleyebilirsin.

> **Not:** Burada **kaynak kod (`src/`, `electron/*.ts`) yoktur** — yalnızca
> derlenmiş çıktı vardır (`dist-electron/*.js` ve Next.js `standalone/` build'i).
> `.deb` minified/derlenmiş olduğu için bu tam kaynağa geri dönülemez.

## İçerik

| Klasör | Nedir |
|--------|-------|
| `dist-electron/` | Derlenmiş Electron ana süreci (`main.js` giriş noktası) |
| `standalone/` | Next.js standalone sunucusu — kendi `node_modules`'ı ile çalışır |
| `vision-service/` | Python hasar tespiti servisi (FastAPI + YOLO) |
| `scripts/` | Yardımcı scriptler (`fake-pi.mjs` demo için) |
| `packaging/DEBIAN/` | `.deb` kontrol dosyaları (yeniden paketleme için) |
| `model/best.pt` | YOLOv8m-OBB hasar tespiti modeli (**Git LFS**, ~212 MB) |
| `package.json` | Electron kabuğunun bağımlılıkları |

**Depoya girmeyenler:** kök `node_modules` (`npm install` ile gelir),
Electron runtime binary'leri, uçuş çıktısı kareler, tarama dataset'i.

## Klonlama (model dahil)

Model Git LFS ile tutulur; klonlarken LFS gerekir:

```bash
git lfs install
git clone https://github.com/ye5il/ihapanel.git
cd ihapanel
git lfs pull        # best.pt'yi indirir (~212 MB)
```

## Çalıştırma

### 1) Web paneli (Electron'suz — en sağlam yol)

> **Not:** `node_modules` depoya dahil değil (git temiz kalsın diye). Taze bir
> klonda önce bağımlılıkları kurman gerekir:

```bash
cd standalone
npm install                       # ilk sefer; node_modules'ı oluşturur
PORT=4000 HOSTNAME=127.0.0.1 NODE_ENV=production node server.js
```

Tarayıcıda aç: <http://localhost:4000>  *(doğrulandı: node_modules mevcutken HTTP 200)*

`~/Desktop/ata-deb/ihapanel/` içindeki yerel çalışma kopyanda `node_modules`
zaten diskte olduğu için `npm install` olmadan direkt `node server.js` çalışır.

### 2) Hasar tespiti (vision) servisi

```bash
python3 -m venv vision-service/.venv
vision-service/.venv/bin/pip install -r vision-service/requirements.txt
#  torch CUDA istersen önce:
#  vision-service/.venv/bin/pip install torch --index-url https://download.pytorch.org/whl/cu130

export ATA_MODEL_PATH="$PWD/model/best.pt"
ATA_VISION_PORT=8008 vision-service/.venv/bin/python vision-service/main.py
```

Paneli vision'a bağlamak için sunucuyu şu env ile başlat:

```bash
cd standalone
VISION_SERVICE_URL=http://127.0.0.1:8008 PORT=4000 node server.js
```

### 3) Electron kabuğu (masaüstü pencere)

```bash
npm install     # kök package.json (electron dahil)
```

`dist-electron/main.js` giriş noktasıdır; ancak **paketlenmiş** düzen için
yazılmıştır (`process.resourcesPath` altında `standalone/`, `scripts/`, `model/`
bekler). Masaüstü pencere için en temiz yol, `.deb`'i kurmaktır.

## Yeniden `.deb` paketleme

`packaging/DEBIAN/` içindeki `control`, `postinst`, `postrm` dosyaları paketi
yeniden üretmek için buradadır. Tam bir `.deb` için Electron runtime + `best.pt`
+ `node_modules`'ın `opt/Altnautica Command/` düzenine yerleştirilmesi gerekir.

Lisans: GPL-3.0-only
