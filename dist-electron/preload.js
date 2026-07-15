"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
electron_1.contextBridge.exposeInMainWorld("electronAPI", {
    isElectron: true,
    platform: process.platform,
    // App info
    getVersion: () => electron_1.ipcRenderer.invoke("app:version"),
    // Window controls (for custom title bar if needed)
    minimize: () => electron_1.ipcRenderer.invoke("window:minimize"),
    maximize: () => electron_1.ipcRenderer.invoke("window:maximize"),
    close: () => electron_1.ipcRenderer.invoke("window:close"),
    // Auto-update
    onUpdateAvailable: (callback) => {
        electron_1.ipcRenderer.on("update-available", (_event, info) => callback(info));
    },
    onUpdateDownloaded: (callback) => {
        electron_1.ipcRenderer.on("update-downloaded", (_event, info) => callback(info));
    },
    installUpdate: () => electron_1.ipcRenderer.invoke("update:install"),
});
//# sourceMappingURL=preload.js.map