#!/usr/bin/env node
/**
 * fake-pi.mjs — Dronsuz test için sahte Raspberry Pi.
 *
 * Gerçek Pi servisini taklit eder: `public/scan/` karolarını sırayla canlı
 * kareymiş gibi `/api/ata/frame`'e POST eder, saatini de aynı şekilde hizalar.
 *
 * Böylece georeferans hattı bataryasız, uçuşsuz, tek laptopta uçtan uca
 * koşturulabilir. `npm run demo` ile birlikte kullanılır: mock telemetri
 * pozları üretir, bu script kareleri besler.
 *
 * Kullanım:
 *   npm run fake-pi
 *   GCS_URL=http://127.0.0.1:4000 INTERVAL_MS=2000 node scripts/fake-pi.mjs
 *
 * @license GPL-3.0-only
 */

import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const GCS_URL = process.env.GCS_URL ?? "http://127.0.0.1:4000";
const SESSION_ID = process.env.SESSION_ID ?? "default";
const DRONE_ID = process.env.DRONE_ID ?? "drone-1";
const INTERVAL_MS = Number(process.env.INTERVAL_MS ?? 2000);
const HFOV_DEG = Number(process.env.HFOV_DEG ?? 102);
// Paketlenmiş uygulamada karolar resources/ altındadır; Electron yolu verir.
const SCAN_DIR = process.env.SCAN_DIR ?? path.join(process.cwd(), "public", "scan");

// Karolar 1024×1024; gerçek Pi 1536×864 gönderir ama ayak izi hesabı en-boy
// oranını görüntüden okuduğu için bu fark hattı bozmaz.
const IMG_W = Number(process.env.IMG_W ?? 1024);
const IMG_H = Number(process.env.IMG_H ?? 1024);

/** Sunucunun epoch'u ile bizim monotonik saatimiz arasındaki fark. */
let monoToEpochOffset = Date.now() - Math.round(performance.now());

async function syncClock() {
  // Gerçek Pi'nin yaptığı NTP benzeri hizalama: min-RTT örneğini al.
  let best = null;
  for (let i = 0; i < 3; i++) {
    const t0 = performance.now();
    try {
      const res = await fetch(`${GCS_URL}/api/ata/time`);
      const { epochMs } = await res.json();
      const t3 = performance.now();
      const rtt = t3 - t0;
      if (!best || rtt < best.rtt) {
        best = { rtt, offset: epochMs - (t0 + t3) / 2 };
      }
    } catch {
      return; // GCS henüz ayakta değil; bir sonraki turda dener.
    }
  }
  if (best) monoToEpochOffset = best.offset;
}

async function loadTiles() {
  const files = (await readdir(SCAN_DIR))
    .filter((f) => /\.(png|jpe?g)$/i.test(f))
    .sort();
  if (files.length === 0) {
    console.error(`HATA: ${SCAN_DIR} boş — gönderilecek kare yok.`);
    process.exit(1);
  }
  return Promise.all(
    files.map(async (f) => ({ name: f, bytes: await readFile(path.join(SCAN_DIR, f)) }))
  );
}

async function main() {
  const tiles = await loadTiles();
  console.log(`[fake-pi] ${tiles.length} kare yüklendi (${SCAN_DIR})`);

  await syncClock();
  setInterval(() => void syncClock(), 60_000);

  // ─── Kare yükleme ────────────────────────────────────────────────────────
  let seq = 0;
  let inFlight = false;

  const sendFrame = async () => {
    // Gerçek servisteki backpressure: takılan bir yükleme kareleri yığmasın.
    if (inFlight) {
      console.log("[fake-pi] önceki yükleme sürüyor — kare atlandı");
      return;
    }
    inFlight = true;

    const tile = tiles[seq % tiles.length];
    const tCap = performance.now();
    const capturedAt = Math.round(tCap + monoToEpochOffset);

    try {
      const form = new FormData();
      form.append("file", new Blob([tile.bytes], { type: "image/jpeg" }), tile.name);
      form.append("droneId", DRONE_ID);
      form.append("sessionId", SESSION_ID);
      form.append("seq", String(seq));
      form.append("capturedAt", String(capturedAt));
      form.append("ageMs", String(Math.round(performance.now() - tCap)));
      form.append("imgW", String(IMG_W));
      form.append("imgH", String(IMG_H));
      form.append("hfovDeg", String(HFOV_DEG));

      const res = await fetch(`${GCS_URL}/api/ata/frame`, { method: "POST", body: form });
      if (!res.ok) {
        console.error(`[fake-pi] kare ${seq} reddedildi: HTTP ${res.status}`);
      } else {
        const { frame } = await res.json();
        console.log(`[fake-pi] kare ${seq} → ${frame.filename} (ts kaynağı: ${frame.tsSource})`);
      }
      seq++;
    } catch (err) {
      console.error(`[fake-pi] yükleme başarısız: ${err.message}`);
    } finally {
      inFlight = false;
    }
  };

  console.log(`[fake-pi] ${INTERVAL_MS} ms'de bir kare → ${GCS_URL}/api/ata/frame`);
  await sendFrame();
  setInterval(() => void sendFrame(), INTERVAL_MS);
}

main();
