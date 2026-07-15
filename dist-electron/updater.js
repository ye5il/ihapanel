"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.setupAutoUpdater = setupAutoUpdater;
const electron_1 = require("electron");
const electron_updater_1 = require("electron-updater");
/** Setup auto-updater with GitHub Releases. */
function setupAutoUpdater(win) {
    // Don't auto-download — let the user decide
    electron_updater_1.autoUpdater.autoDownload = false;
    electron_updater_1.autoUpdater.autoInstallOnAppQuit = true;
    // Suppress errors in dev (no published releases to check)
    electron_updater_1.autoUpdater.logger = null;
    electron_updater_1.autoUpdater.on("update-available", (info) => {
        if (!win.isDestroyed()) {
            win.webContents.send("update-available", { version: info.version });
        }
    });
    electron_updater_1.autoUpdater.on("update-downloaded", (info) => {
        if (!win.isDestroyed()) {
            win.webContents.send("update-downloaded", { version: info.version });
        }
    });
    // IPC handler for user-triggered install
    electron_1.ipcMain.handle("update:install", () => {
        electron_updater_1.autoUpdater.quitAndInstall();
    });
    // Check for updates silently on startup (ignore errors)
    electron_updater_1.autoUpdater.checkForUpdates().catch(() => { });
}
//# sourceMappingURL=updater.js.map