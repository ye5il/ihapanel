"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const child_process_1 = require("child_process");
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const electron_1 = require("electron");
const permissions_1 = require("./permissions");
const server_1 = require("./server");
const vision_1 = require("./vision");
const window_1 = require("./window");
const updater_1 = require("./updater");
// Enable Chromium features required by Command GCS
electron_1.app.commandLine.appendSwitch("enable-features", "WebSerial,WebUSB");
// Parse CLI flags
const isDemoMode = process.argv.includes("--demo");
/** ATA modu: pencere doğrudan hasar tespiti panelini açar, GCS kabuğu gizlenir. */
const isAtaMode = process.argv.includes("--ata");
/**
 * Linux'ta seri portlar (`/dev/ttyUSB*`) `root:dialout 0660`'tır. Kullanıcı bu
 * grupta değilse port listede GÖRÜNÜR ama açılmaz — panel yalnızca ham hatayı
 * gösterir. Ubuntu'da "telemetri çalışmıyor" şikayetinin bir numaralı sebebi
 * budur; sessiz kalmak yerine açılışta söyle.
 */
function warnIfNotInDialout() {
    if (process.platform !== "linux")
        return;
    try {
        const groups = (0, child_process_1.execFileSync)("id", ["-nG"], { encoding: "utf8" }).split(/\s+/);
        if (groups.includes("dialout"))
            return;
        electron_1.dialog.showMessageBoxSync({
            type: "warning",
            title: "Seri port izni yok",
            message: "Telemetri radyosuna bağlanamayabilirsiniz.",
            detail: "Kullanıcınız 'dialout' grubunda değil, bu yüzden /dev/ttyUSB* açılamaz.\n\n" +
                "Şunu çalıştırıp OTURUMU KAPATIP AÇIN:\n\n" +
                "  sudo usermod -aG dialout $USER\n\n" +
                "Panel yine açılacak; hasar taraması bundan etkilenmez.",
            buttons: ["Tamam"],
        });
    }
    catch {
        // `id` yoksa sessizce geç — bu bir kolaylık kontrolü, ölümcül değil.
    }
}
/**
 * Dronsuz demo: sahte Pi, tarama karolarını canlı kameradan geliyormuş gibi
 * besler. Mock uçuş motoru (NEXT_PUBLIC_DEMO_MODE) telemetriyi sağlar, bu da
 * kareleri — ikisi birlikte "dron varmış gibi" tam bir akış üretir.
 *
 * Paketlenmiş uygulamada da çalışır: script ve karolar resources/ altında
 * gelir. Yalnızca --demo ile açılır; gerçek uçuşta devreye girmez.
 */
let fakePi = null;
function startFakePi(port) {
    const script = electron_1.app.isPackaged
        ? path_1.default.join(process.resourcesPath, "scripts", "fake-pi.mjs")
        : path_1.default.join(__dirname, "..", "scripts", "fake-pi.mjs");
    const scanDir = electron_1.app.isPackaged
        ? path_1.default.join(process.resourcesPath, "standalone", "public", "scan")
        : path_1.default.join(__dirname, "..", "public", "scan");
    if (!fs_1.default.existsSync(script)) {
        console.warn(`[fake-pi] script yok: ${script}`);
        return;
    }
    if (!fs_1.default.existsSync(scanDir)) {
        console.warn(`[fake-pi] karo klasörü yok: ${scanDir}`);
        return;
    }
    fakePi = (0, child_process_1.fork)(script, [], {
        env: {
            ...process.env,
            GCS_URL: `http://127.0.0.1:${port}`,
            SCAN_DIR: scanDir,
        },
        stdio: "pipe",
    });
    fakePi.stdout?.on("data", (d) => console.log(`${d.toString().trim()}`));
    fakePi.on("exit", () => (fakePi = null));
}
// Windows installer events: exit early on Squirrel install/update/uninstall so
// the installer's silent process never lingers as a windowless background app.
if (process.platform === "win32") {
    const squirrelEvent = process.argv.find((a) => ["--squirrel-install", "--squirrel-updated", "--squirrel-uninstall", "--squirrel-obsolete"].includes(a));
    if (squirrelEvent) {
        electron_1.app.quit();
        process.exit(0);
    }
}
// Prevent multiple instances. The second-instance handler below focuses the
// existing window when the user re-launches.
const gotLock = electron_1.app.requestSingleInstanceLock();
if (!gotLock) {
    electron_1.app.quit();
    process.exit(0);
}
electron_1.app.whenReady().then(async () => {
    try {
        // Setup device permissions (WebSerial, WebUSB)
        (0, permissions_1.setupPermissions)();
        if (isAtaMode) {
            warnIfNotInDialout();
        }
        // Kareler userData'ya yazılır: paketlenmiş uygulamada cwd salt okunurdur.
        const ataFramesDir = path_1.default.join(electron_1.app.getPath("userData"), "ata-frames");
        fs_1.default.mkdirSync(ataFramesDir, { recursive: true });
        // Hasar tespiti servisi paralel başlar — modeli yüklemesi ~15 sn sürer,
        // bu sırada Next sunucusu da ayağa kalksın. Servis düşerse panel yine açılır.
        const visionReady = isAtaMode ? (0, vision_1.startVision)() : Promise.resolve();
        // Start the embedded Next.js standalone server
        const port = await (0, server_1.startServer)({
            demo: isDemoMode,
            ataFramesDir,
            visionUrl: vision_1.VISION_URL,
        });
        await visionReady;
        if (isAtaMode && isDemoMode) {
            startFakePi(port);
        }
        // In packaged builds, passively log /_next/static requests for diagnostics
        // (no interception — Chromium talks directly to the localhost server)
        if (electron_1.app.isPackaged) {
            const { session } = require("electron");
            const filter = { urls: ["http://127.0.0.1:*/_next/*"] };
            session.defaultSession.webRequest.onCompleted(filter, (details) => {
                console.log(`[req] ${details.statusCode} ${details.url.substring(0, 120)}`);
            });
            session.defaultSession.webRequest.onErrorOccurred(filter, (details) => {
                console.error(`[req] ERR ${details.error} ${details.url.substring(0, 120)}`);
            });
        }
        // Create the main browser window
        const win = (0, window_1.createMainWindow)(port, {
            // immersive=1: GCS navbar'ı gizlenir, panel tam ekranı kullanır.
            route: isAtaMode ? "/ata-panel?immersive=1" : "",
        });
        // IPC handlers for window controls
        electron_1.ipcMain.handle("window:minimize", () => win.minimize());
        electron_1.ipcMain.handle("window:maximize", () => {
            if (win.isMaximized()) {
                win.unmaximize();
            }
            else {
                win.maximize();
            }
        });
        electron_1.ipcMain.handle("window:close", () => win.close());
        electron_1.ipcMain.handle("app:version", () => electron_1.app.getVersion());
        // Setup auto-updater (silent check on startup)
        (0, updater_1.setupAutoUpdater)(win);
        // macOS: re-create window when dock icon clicked
        electron_1.app.on("activate", () => {
            if (!win.isDestroyed()) {
                win.show();
            }
        });
    }
    catch (err) {
        // Without this, a failed startup leaves a hidden process with no window —
        // the user sees a dock icon / Task Manager entry but nothing to interact
        // with. Surface the failure and exit cleanly instead.
        console.error("[main] startup failed:", err);
        const message = err?.stack || err?.message || String(err);
        try {
            electron_1.dialog.showErrorBox("Altnautica Command failed to start", `The embedded server did not start.\n\n${message}\n\nPlease report this with the log file.`);
        }
        catch {
            // dialog may be unavailable in some environments; fall through to quit
        }
        electron_1.app.quit();
    }
}).catch((err) => {
    console.error("[main] whenReady handler failed:", err);
    electron_1.app.quit();
});
electron_1.app.on("second-instance", () => {
    // Focus existing window if user tries to open another instance
    const wins = require("electron").BrowserWindow.getAllWindows();
    if (wins.length > 0) {
        if (wins[0].isMinimized())
            wins[0].restore();
        wins[0].focus();
    }
});
electron_1.app.on("window-all-closed", async () => {
    fakePi?.kill("SIGTERM");
    await Promise.all([(0, server_1.stopServer)(), (0, vision_1.stopVision)()]);
    electron_1.app.quit();
});
//# sourceMappingURL=main.js.map