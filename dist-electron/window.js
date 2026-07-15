"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createMainWindow = createMainWindow;
const electron_1 = require("electron");
const path_1 = __importDefault(require("path"));
const EXTERNAL_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);
function isLocalAppUrl(url, port) {
    try {
        const parsed = new URL(url);
        return (parsed.protocol === "http:" &&
            parsed.hostname === "127.0.0.1" &&
            parsed.port === String(port));
    }
    catch {
        return false;
    }
}
function openExternalUrl(url) {
    try {
        const parsed = new URL(url);
        if (!EXTERNAL_PROTOCOLS.has(parsed.protocol))
            return;
        void electron_1.shell.openExternal(parsed.toString());
    }
    catch {
        // Ignore malformed navigation targets.
    }
}
function createMainWindow(port, options = {}) {
    const win = new electron_1.BrowserWindow({
        width: 1440,
        height: 900,
        minWidth: 1024,
        minHeight: 700,
        backgroundColor: "#0A0A0F",
        show: false,
        // macOS and Linux use the native title bar so the OS window controls sit in
        // their own bar and never overlap app content. Windows keeps a hidden title
        // bar paired with a custom overlay (set below).
        titleBarStyle: process.platform === "win32" ? "hidden" : "default",
        ...(process.platform === "win32" ? {
            titleBarOverlay: {
                color: "#0A0A0F",
                symbolColor: "#fafafa",
                height: 48,
            },
        } : {}),
        webPreferences: {
            preload: path_1.default.join(__dirname, "preload.js"),
            contextIsolation: true,
            nodeIntegration: false,
            // Required for WebSerial and WebUSB
            webSecurity: true,
        },
    });
    // Safety timeout: if ready-to-show never fires, force-show the window.
    const showTimeout = setTimeout(() => {
        if (!win.isDestroyed() && !win.isVisible()) {
            console.error("[window] ready-to-show timeout — forcing show");
            win.show();
            if (!electron_1.app.isPackaged) {
                win.webContents.openDevTools({ mode: "detach" });
            }
        }
    }, 10000);
    win.once("ready-to-show", () => {
        clearTimeout(showTimeout);
        win.show();
    });
    // Log page load events for diagnostics. Force-show the window on either
    // outcome so a renderer that loaded but never emitted ready-to-show, or a
    // page that failed to load, never leaves the user staring at a dock icon
    // with no window.
    win.webContents.on("did-finish-load", () => {
        console.log("[window] did-finish-load");
        if (!win.isDestroyed() && !win.isVisible()) {
            win.show();
        }
    });
    win.webContents.on("did-fail-load", (_e, code, desc, url) => {
        console.error(`[window] did-fail-load: ${code} ${desc} ${url}`);
        if (!win.isDestroyed() && !win.isVisible()) {
            win.show();
            if (!electron_1.app.isPackaged) {
                win.webContents.openDevTools({ mode: "detach" });
            }
        }
    });
    // Load the Next.js app
    win.loadURL(`http://127.0.0.1:${port}${options.route ?? ""}`);
    // Open external links in the default browser, not in Electron
    win.webContents.setWindowOpenHandler(({ url }) => {
        if (isLocalAppUrl(url, port)) {
            return { action: "allow" };
        }
        openExternalUrl(url);
        return { action: "deny" };
    });
    // Also handle navigation to external URLs
    win.webContents.on("will-navigate", (event, url) => {
        if (!isLocalAppUrl(url, port)) {
            event.preventDefault();
            openExternalUrl(url);
        }
    });
    return win;
}
//# sourceMappingURL=window.js.map