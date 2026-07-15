"use strict";
/**
 * Python hasar tespiti servisinin (YOLOv8-OBB) yaşam döngüsü.
 *
 * Ağırlıklar ve torch/CUDA makineye özgüdür — pakete gömülmezler. Uygulama
 * makinede kurulu bir venv arar; bulamazsa kurulum komutunu gösterir.
 *
 * Servis ZATEN ayaktaysa ikinci bir kopya başlatılmaz: `npm run vision` açıkken
 * uygulamayı başlatmak, "port 8008 dolu" hatasıyla ölmek yerine mevcut servisi
 * kullanır.
 *
 * GPL-3.0-only
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.VISION_URL = void 0;
exports.startVision = startVision;
exports.stopVision = stopVision;
const child_process_1 = require("child_process");
const fs_1 = __importDefault(require("fs"));
const http_1 = __importDefault(require("http"));
const os_1 = __importDefault(require("os"));
const path_1 = __importDefault(require("path"));
const electron_1 = require("electron");
const VISION_PORT = 8008;
exports.VISION_URL = `http://127.0.0.1:${VISION_PORT}`;
/** İlk model yüklemesi + ısıtma GPU'da ~15 sn; cömert davran. */
const READY_TIMEOUT_MS = 90_000;
let visionProcess = null;
/** Servisi biz başlatmadıysak kapatırken de öldürmemeliyiz. */
let weStartedIt = false;
/** Servis ayakta ve modeli yüklü mü? */
function probeHealth(timeoutMs = 1500) {
    return new Promise((resolve) => {
        const req = http_1.default.get(`${exports.VISION_URL}/health`, (res) => {
            let body = "";
            res.on("data", (c) => (body += c));
            res.on("end", () => {
                try {
                    resolve(JSON.parse(body).status === "ok");
                }
                catch {
                    resolve(false);
                }
            });
        });
        req.on("error", () => resolve(false));
        req.setTimeout(timeoutMs, () => {
            req.destroy();
            resolve(false);
        });
    });
}
/** Paketlenmiş uygulamada kaynaklar resources/ altında, dev'de repo kökünde. */
function resourceRoot() {
    return electron_1.app.isPackaged ? process.resourcesPath : path_1.default.join(__dirname, "..");
}
function findPython() {
    const candidates = [
        process.env.ATA_VISION_PYTHON,
        path_1.default.join(os_1.default.homedir(), ".local", "share", "altnautica-ata", "venv", "bin", "python"),
        path_1.default.join(resourceRoot(), "vision-service", ".venv", "bin", "python"),
    ].filter((p) => Boolean(p));
    return candidates.find((p) => fs_1.default.existsSync(p)) ?? null;
}
function findModel() {
    const candidates = [
        process.env.ATA_MODEL_PATH,
        path_1.default.join(resourceRoot(), "model", "best.pt"), // paketlenmiş
        path_1.default.join(resourceRoot(), "eklenecekler", "best.pt"), // dev
    ].filter((p) => Boolean(p));
    return candidates.find((p) => fs_1.default.existsSync(p)) ?? null;
}
/**
 * Servisi hazır hâle getirir. Başarısızlık ölümcül değildir: panel açılır,
 * hasar taraması "servis kapalı" der. Uçuş/telemetri modelden bağımsız çalışır.
 */
async function startVision() {
    if (await probeHealth()) {
        console.log("[vision] servis zaten ayakta — yeniden başlatılmıyor");
        weStartedIt = false;
        return;
    }
    const python = findPython();
    if (!python) {
        electron_1.dialog.showErrorBox("Hasar tespiti servisi başlatılamadı", "Python ortamı bulunamadı.\n\n" +
            "Model (YOLOv8 + torch + CUDA) makineye özgü olduğu için kuruluma dahil " +
            "edilmez. Bir kez şunu çalıştırın:\n\n" +
            "  python3 -m venv ~/.local/share/altnautica-ata/venv\n" +
            "  ~/.local/share/altnautica-ata/venv/bin/pip install -r vision-service/requirements.txt\n\n" +
            "Panel yine açılacak, ancak hasar taraması çalışmayacak.");
        return;
    }
    const model = findModel();
    if (!model) {
        electron_1.dialog.showErrorBox("Model ağırlığı bulunamadı", "best.pt bulunamadı. ATA_MODEL_PATH ile yolunu verebilirsiniz.\n\n" +
            "Panel açılacak, ancak hasar taraması çalışmayacak.");
        return;
    }
    const mainPy = path_1.default.join(resourceRoot(), "vision-service", "main.py");
    console.log(`[vision] başlatılıyor: ${python} ${mainPy}`);
    visionProcess = (0, child_process_1.spawn)(python, [mainPy], {
        env: {
            ...process.env,
            ATA_MODEL_PATH: model,
            ATA_VISION_PORT: String(VISION_PORT),
        },
        stdio: "pipe",
    });
    weStartedIt = true;
    visionProcess.stdout?.on("data", (d) => console.log(`[vision] ${d.toString().trim()}`));
    visionProcess.stderr?.on("data", (d) => console.error(`[vision] ${d.toString().trim()}`));
    visionProcess.on("exit", (code) => {
        console.log(`[vision] çıktı (kod ${code})`);
        visionProcess = null;
    });
    const start = Date.now();
    while (Date.now() - start < READY_TIMEOUT_MS) {
        if (!visionProcess) {
            console.error("[vision] süreç açılışta çöktü");
            return;
        }
        if (await probeHealth()) {
            console.log(`[vision] hazır (${Math.round((Date.now() - start) / 1000)} sn)`);
            return;
        }
        await new Promise((r) => setTimeout(r, 1000));
    }
    console.error("[vision] zaman aşımı — servis hazır olmadı");
}
async function stopVision() {
    // Bizim başlatmadığımız bir servisi öldürmek, kullanıcının ayrı terminalde
    // çalıştırdığı süreci arkasından kapatmak olurdu.
    if (!visionProcess || !weStartedIt)
        return;
    visionProcess.kill("SIGTERM");
    await new Promise((resolve) => {
        const timer = setTimeout(() => {
            visionProcess?.kill("SIGKILL");
            resolve();
        }, 5000);
        visionProcess.on("exit", () => {
            clearTimeout(timer);
            resolve();
        });
    });
    visionProcess = null;
}
//# sourceMappingURL=vision.js.map