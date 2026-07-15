"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.setupPermissions = setupPermissions;
const electron_1 = require("electron");
const ALLOWED_PERMISSIONS = new Set([
    "clipboard-read",
    "clipboard-sanitized-write",
    "fullscreen",
    "media",
    "notifications",
    "serial",
    "usb",
]);
function isTrustedOrigin(origin) {
    if (!origin)
        return false;
    try {
        const parsed = new URL(origin);
        return (parsed.protocol === "http:" &&
            (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost"));
    }
    catch {
        return false;
    }
}
function getOwnerWindow(webContents) {
    return electron_1.BrowserWindow.fromWebContents(webContents);
}
/**
 * Setup device permissions for WebSerial and WebUSB.
 * Electron requires explicit permission handling for these APIs.
 */
function setupPermissions() {
    const ses = electron_1.session.defaultSession;
    ses.setDevicePermissionHandler((details) => {
        return isTrustedOrigin(details.origin);
    });
    ses.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => {
        return ALLOWED_PERMISSIONS.has(permission) && isTrustedOrigin(requestingOrigin);
    });
    ses.setPermissionRequestHandler((webContents, permission, callback, details) => {
        let origin = webContents.getURL();
        try {
            if (details.requestingUrl)
                origin = new URL(details.requestingUrl).origin;
        }
        catch {
            origin = "";
        }
        callback(ALLOWED_PERMISSIONS.has(permission) && isTrustedOrigin(origin));
    });
    ses.on("select-serial-port", (event, portList, webContents, callback) => {
        event.preventDefault();
        if (portList.length === 0) {
            callback("");
            return;
        }
        const labels = portList.map((port) => port.displayName || port.portName || port.portId || "Unknown serial port");
        const ownerWindow = getOwnerWindow(webContents);
        const options = {
            type: "question",
            title: "Select serial device",
            message: "Choose the serial device Mission Control should use.",
            buttons: [...labels, "Cancel"],
            cancelId: labels.length,
            defaultId: labels.length,
            noLink: true,
        };
        const selection = ownerWindow
            ? electron_1.dialog.showMessageBoxSync(ownerWindow, options)
            : electron_1.dialog.showMessageBoxSync(options);
        if (selection >= 0 && selection < portList.length) {
            callback(portList[selection].portId);
            return;
        }
        callback("");
    });
    // Handle WebUSB device selection
    ses.on("select-usb-device", (event, details, callback) => {
        event.preventDefault();
        if (details.deviceList.length === 0) {
            callback();
            return;
        }
        const labels = details.deviceList.map((device) => device.productName || device.manufacturerName || device.deviceId || "Unknown USB device");
        const selection = electron_1.dialog.showMessageBoxSync({
            type: "question",
            title: "Select USB device",
            message: "Choose the USB device Mission Control should use.",
            buttons: [...labels, "Cancel"],
            cancelId: labels.length,
            defaultId: labels.length,
            noLink: true,
        });
        if (selection >= 0 && selection < details.deviceList.length) {
            callback(details.deviceList[selection].deviceId);
            return;
        }
        callback();
    });
}
//# sourceMappingURL=permissions.js.map