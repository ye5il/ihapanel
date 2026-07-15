"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.startServer = startServer;
exports.stopServer = stopServer;
const child_process_1 = require("child_process");
const net_1 = require("net");
const path_1 = __importDefault(require("path"));
const fs_1 = __importDefault(require("fs"));
const http_1 = __importDefault(require("http"));
const electron_1 = require("electron");
let serverProcess = null;
let serverPort = 4000;
/** Find a free port, starting with the preferred one. */
async function findFreePort(preferred) {
    return new Promise((resolve, reject) => {
        const srv = (0, net_1.createServer)();
        srv.listen(preferred, "127.0.0.1", () => {
            srv.close(() => resolve(preferred));
        });
        srv.on("error", () => {
            // Preferred port taken — let OS assign one
            const srv2 = (0, net_1.createServer)();
            srv2.listen(0, "127.0.0.1", () => {
                const addr = srv2.address();
                if (addr && typeof addr === "object") {
                    srv2.close(() => resolve(addr.port));
                }
                else {
                    reject(new Error("Could not find free port"));
                }
            });
            srv2.on("error", reject);
        });
    });
}
/** Resolve path to the standalone server.js. */
function getServerPath() {
    if (electron_1.app.isPackaged) {
        return path_1.default.join(process.resourcesPath, "standalone", "server.js");
    }
    return path_1.default.join(__dirname, "..", ".next", "standalone", "server.js");
}
/** Get the static files directory (for diagnostic logging only). */
function getStaticDir() {
    if (electron_1.app.isPackaged) {
        return path_1.default.join(process.resourcesPath, "standalone", ".next", "static");
    }
    return path_1.default.join(__dirname, "..", ".next", "static");
}
/** Wait for the server to respond to HTTP requests. */
async function waitForReady(port, timeoutMs = 15000) {
    const start = Date.now();
    const interval = 200;
    return new Promise((resolve, reject) => {
        const check = () => {
            if (Date.now() - start > timeoutMs) {
                reject(new Error(`Server did not start within ${timeoutMs}ms`));
                return;
            }
            const req = http_1.default.get(`http://127.0.0.1:${port}`, (res) => {
                if (res.statusCode && res.statusCode < 500) {
                    resolve();
                }
                else {
                    setTimeout(check, interval);
                }
                res.resume();
            });
            req.on("error", () => {
                setTimeout(check, interval);
            });
            req.setTimeout(1000, () => {
                req.destroy();
                setTimeout(check, interval);
            });
        };
        check();
    });
}
/**
 * Start the Next.js standalone server. Returns the port.
 *
 * The standalone server serves static files natively when .next/static/
 * is present in the standalone directory. No proxy needed.
 */
async function startServer(options = {}) {
    const port = await findFreePort(4000);
    const serverPath = getServerPath();
    const staticDir = getStaticDir();
    const env = {
        ...(process.env || {}),
        PORT: String(port),
        HOSTNAME: "127.0.0.1",
        NODE_ENV: "production",
    };
    if (options.demo) {
        env.NEXT_PUBLIC_DEMO_MODE = "true";
    }
    if (options.ataFramesDir) {
        env.ATA_FRAMES_DIR = options.ataFramesDir;
    }
    if (options.visionUrl) {
        env.VISION_SERVICE_URL = options.visionUrl;
    }
    // Diagnostic: verify static directory exists in packaged builds
    if (electron_1.app.isPackaged) {
        try {
            const entries = fs_1.default.readdirSync(staticDir);
            console.log(`[electron] Static dir OK: ${entries.join(", ")}`);
        }
        catch (err) {
            console.error(`[electron] Static dir MISSING: ${staticDir}`, err.message);
        }
    }
    serverProcess = (0, child_process_1.fork)(serverPath, [], {
        env,
        stdio: "pipe",
        cwd: electron_1.app.isPackaged
            ? path_1.default.join(process.resourcesPath, "standalone")
            : path_1.default.join(__dirname, ".."),
    });
    serverProcess.stdout?.on("data", (data) => {
        console.log(`[server] ${data.toString().trim()}`);
    });
    serverProcess.stderr?.on("data", (data) => {
        console.error(`[server] ${data.toString().trim()}`);
    });
    serverProcess.on("exit", (code) => {
        console.log(`[server] exited with code ${code}`);
        serverProcess = null;
    });
    await waitForReady(port);
    serverPort = port;
    console.log(`[server] ready on port ${serverPort}`);
    return serverPort;
}
/** Gracefully stop the server. */
async function stopServer() {
    if (serverProcess) {
        serverProcess.kill("SIGTERM");
        // Wait up to 5 seconds for graceful shutdown
        await new Promise((resolve) => {
            const timeout = setTimeout(() => {
                if (serverProcess) {
                    serverProcess.kill("SIGKILL");
                }
                resolve();
            }, 5000);
            serverProcess.on("exit", () => {
                clearTimeout(timeout);
                resolve();
            });
        });
        serverProcess = null;
    }
}
//# sourceMappingURL=server.js.map