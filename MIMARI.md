# Altnautica Command — Mimari & Değişiklikler

Bu belge iki şeyi anlatır: (1) bu deponun `.deb`'ten nasıl türetildiği ve neyin
değiştiği, (2) uygulamanın çalışma zamanı mimarisi.

---

## 1. Değişiklikler — bu depo nasıl oluştu

Bu depo, `AltnauticaCommand-0.33.0-amd64.deb` paketinin **açılıp temizlenmiş**
halidir. Kaynak kod (`src/`, `electron/*.ts`) değil, **derlenmiş çıktı** içerir
(`dist-electron/*.js` + Next.js `standalone/` build'i). `.deb` minified olduğu
için tam kaynağa geri dönülemez.

### İçeri alınan / dışarıda bırakılan

| Girdi (repoda var) | Dışarıda (repoda yok) |
|--------------------|------------------------|
| `dist-electron/` (derlenmiş Electron ana süreç) | Kök `node_modules` (~900 MB) → `npm install` |
| `standalone/` (Next.js sunucu + `.next` build) | Electron runtime binary'leri (`altnautica-command` 206 MB, `*.so`, `*.pak`) |
| `vision-service/` (Python kaynak) | Uçuş çıktısı kareler (`public/ata-frames`), tarama dataset'i (`public/scan`) |
| `scripts/`, `packaging/DEBIAN/` | `standalone/node_modules` (git'te yok; diskte var / `npm install` ile gelir) |
| `model/best.pt` (**Git LFS**, 212 MB) | |

### GitHub deposu (`ye5il/ihapanel`) sıfırlama kayıt defteri

Bu oturumda depo tamamen yeniden düzenlendi:

- **Silindi:** eski `main` (yenipanel kaynağı), `deb-icerik` branch'i, Release
  `v0.33.0` + `.deb` asset'i + `v0.33.0` tag'i.
- **Yeni `main`:** yalnızca yukarıdaki temiz içerik (force-push).
- **Git LFS** devreye alındı; `best.pt` LFS ile tutulur (`.gitattributes`:
  `*.pt filter=lfs`).
- Doğrulandı: temiz klon → `git lfs pull` (model 212 MB tam iniyor) →
  `cd standalone && npm install && node server.js` → **HTTP 200**.

> Silinen içerik kaybolmadı: yenipanel kaynağı `emirhan-oner/AtaUav`
> upstream'inde ve yerelde `~/Desktop/yenipanel`'de; `.deb` yerelde duruyor.

---

## 2. Sistem mimarisi

Altnautica Command üç süreçten oluşan bir masaüstü uygulamasıdır: bir **Electron
kabuğu**, gömülü bir **Next.js sunucusu** (asıl panel) ve isteğe bağlı bir
**Python görüntü servisi** (hasar tespiti).

```mermaid
flowchart TD
    subgraph Electron["Electron ana süreç — dist-electron/main.js"]
        M[main.js<br/>yaşam döngüsü]
        S[server.js<br/>Next'i fork'lar]
        V[vision.js<br/>Python'u spawn'lar]
        W[window.js<br/>BrowserWindow]
        U[updater.js<br/>GitHub Releases]
    end

    subgraph Renderer["Pencere (Chromium)"]
        UI[Panel UI<br/>React/Next istemci]
        PRE[preload.js<br/>window.electronAPI]
    end

    subgraph Next["Next.js standalone — 127.0.0.1:4000"]
        SRV[server.js]
        API["/api/vision/*, /api/photos,<br/>/api/ata, /api/betaflight, /api/px4 ..."]
    end

    subgraph Py["Python servisi — 127.0.0.1:8008 (FastAPI)"]
        H["/health"]
        D["/detect"]
        MODEL[(best.pt<br/>YOLOv8m-OBB)]
    end

    M --> S --> SRV
    M --> V -.spawn.-> Py
    M --> W --> UI
    UI <-->|IPC| PRE <-->|contextBridge| M
    UI -->|HTTP| SRV
    API -->|VISION_SERVICE_URL| D
    D --> MODEL
    U -.güncelleme.-> UI
```

### 2.1 Süreçler ve portlar

| Süreç | Nasıl başlar | Adres | Görev |
|-------|--------------|-------|-------|
| Electron ana | uygulama girişi (`main`) | — | Pencere, süreç yaşam döngüsü, IPC |
| Next.js sunucu | ana süreç `fork(server.js)` | `127.0.0.1:4000`* | Panel + tüm `/api/*` route'ları |
| Python vision | ana süreç `spawn(python main.py)` | `127.0.0.1:8008` | YOLO hasar tespiti |

\* 4000 doluysa OS serbest bir port atar (`server.js: findFreePort`).

### 2.2 Başlatma akışı (`dist-electron/main.js`)

1. Tek örnek kilidi (`requestSingleInstanceLock`) — ikinci kopya mevcut pencereyi
   öne alır.
2. WebSerial/WebUSB izinleri kurulur (`permissions.js`).
3. **ATA modunda** (`--ata`) `startVision()` **paralel** başlar (model yüklemesi
   ~15 sn; panel beklemez).
4. `startServer()` Next standalone'u fork'lar, `waitForReady` ile 200 dönene
   kadar bekler.
5. `createMainWindow(port)` pencereyi açar; ATA modunda doğrudan
   `/ata-panel?immersive=1` rotasına gider.
6. Auto-updater sessizce GitHub Releases'i kontrol eder.
7. Kapanışta (`window-all-closed`) sunucu + vision düzgünce durdurulur.

Hata toleransı: vision başlamazsa **panel yine açılır**, sadece hasar taraması
"servis kapalı" der. Uçuş/telemetri modelden bağımsızdır.

### 2.3 Hasar tespiti veri akışı

```
Kuşbakışı kare (panel/uçuş)
   → POST /api/vision/detect        (Next.js, :4000)
     → POST {VISION_SERVICE_URL}/detect   (FastAPI, :8008)
       → YOLOv8m-OBB predict (best.pt)
       ← OBB tespitleri: köşeler(px), sınıf(K–O), güven, öncelik
     ← panel coğrafi dönüşümü + haritada çizim yapar
```

- Servis **harita bilmez**: `corners` piksel uzayındadır, coğrafi eşleme panelde.
- `/health` ucu: servis ayakta+model yüklü mü (`status: ok|loading`), cihaz
  (`cuda:0`/`cpu`), sınıf paleti.
- Çıkarım varsayılanları (`damage_classes.py`): `conf=0.45`, `iou=0.30`,
  `imgsz=1024`.

### 2.4 Hasar sınıfları (`vision-service/damage_classes.py`)

Sıra hem model index'i hem müdahale önceliğidir (K en acil):

| Kod | Etiket | Renk |
|-----|--------|------|
| K | Tamamen Yıkık | `#dc3232` |
| L | Ağır Hasarlı | `#e6821e` |
| M | Orta Hasarlı | `#dcc81e` |
| N | Hafif Hasarlı | `#78c850` |
| O | Sağlam | `#32b432` |

### 2.5 Vision servisi keşfi (`dist-electron/vision.js`)

- **Python** sırası: `ATA_VISION_PYTHON` → `~/.local/share/altnautica-ata/venv/bin/python`
  → `<resources>/vision-service/.venv/bin/python`.
- **Model** sırası: `ATA_MODEL_PATH` → `<resources>/model/best.pt` → `eklenecekler/best.pt`.
- Servis **zaten ayaktaysa** (örn. `npm run vision`) yeniden başlatılmaz; dışarıda
  başlatılan süreç kapanışta öldürülmez.
- torch/CUDA + `best.pt` makineye özgü olduğu için **pakete gömülmez**; kurulu
  değilse kurulum komutunu gösteren bir hata çıkar.

### 2.6 IPC yüzeyi (`preload.js` → `window.electronAPI`)

`getVersion`, `minimize`/`maximize`/`close`, `onUpdateAvailable`,
`onUpdateDownloaded`, `installUpdate`. `contextIsolation: true`,
`nodeIntegration: false` — renderer izole.

### 2.7 Çalışma modları

| Bayrak | Etki |
|--------|------|
| (yok) | Standart GCS kabuğu |
| `--ata` | Doğrudan hasar tespiti paneli (immersive), vision servisi açılır, dialout grubu uyarısı |
| `--demo` | `NEXT_PUBLIC_DEMO_MODE` mock uçuş motoru |
| `--ata --demo` | `fake-pi` (`scripts/fake-pi.mjs`) tarama karolarını canlı kamera gibi besler |

### 2.8 Panel API yüzeyi (`standalone/.next/server/app/api/`)

Vision dışı başlıca route'lar uygulamanın kapsamını gösterir: `photos`, `ata`,
`betaflight/{builds,options,targets}`, `px4/releases`, `firmware`,
`pid-analysis`, `auth`, `lan-pair`, çeşitli `*-manifest`. Yani bir İHA yer
kontrol istasyonu (firmware/PID/telemetri) + gecekondu hasar tespiti paneli.

### 2.9 Paketleme (`packaging/DEBIAN/`)

- `.deb` kurulumda `/opt/Altnautica Command/`'a açılır, `/usr/bin/altnautica-command`
  sembolik bağı (`update-alternatives`) kurulur.
- `postinst`: kullanıcı namespace'i yoksa `chrome-sandbox` SUID (4755), MIME/desktop
  veritabanı güncellemesi, Ubuntu 24+ için AppArmor profili (destekliyorsa).
- Bağımlılıklar: `libgtk-3-0, libnotify4, libnss3, libxss1, libxtst6, xdg-utils,
  libatspi2.0-0, libsecret-1-0`.

### 2.10 Dış bağımlılıklar

- **Convex** — backend/veri katmanı; URL ayarlı değilse ilgili özellikler sınırlı
  çalışır (sunucu yine ayağa kalkar).
- **Seri port** (`/dev/ttyUSB*`) — telemetri radyosu; kullanıcı `dialout` grubunda
  değilse portlar görünür ama açılmaz (ATA modunda uyarı verilir).
- **electron-updater** — GitHub Releases üzerinden otomatik güncelleme
  (`app-update.yml`).
