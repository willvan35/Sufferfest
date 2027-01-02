// Minimal reader for .fit files (Garmin, Wahoo, Coros and friends). It reads time, heart rate
// and sport, and never touches GPS. Also opens the .zip Garmin wraps originals in.
import { kindFromFit } from "./activity.js";
import { histogram } from "./scoring.js";

const FIT_EPOCH = 631065600; // 1989-12-31T00:00:00Z
function readUint(view, at, size, little) {
  if (size === 1) return view.getUint8(at);
  if (size === 2) return view.getUint16(at, little);
  if (size === 4) return view.getUint32(at, little);
  return null;
}

export function parseFit(bytes, timezone) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerSize = bytes[0];
  if (bytes.length < 14 || String.fromCharCode(...bytes.subarray(8, 12)) !== ".FIT")
    throw new Error("That isn't a .fit file.");
  const stop = Math.min(headerSize + view.getUint32(4, true), bytes.length);

  const defs = {};
  const samples = [];
  let at = headerSize, lastTime = 0, offset = null, sport = null, sub = null, start = null, elapsed = null;

  while (at < stop) {
    const head = bytes[at++];
    const compressed = head & 0x80;
    const local = compressed ? (head >> 5) & 3 : head & 15;

    if (!compressed && head & 0x40) {
      if (at + 5 > stop) break;
      const little = bytes[at + 1] === 0;
      const def = { little, num: view.getUint16(at + 2, little), fields: [], size: 0 };
      const n = bytes[at + 4];
      at += 5;
      for (let i = 0; i < n; i++, at += 3) {
        def.fields.push({ id: bytes[at], size: bytes[at + 1], at: def.size });
        def.size += bytes[at + 1];
      }
      if (head & 0x20) {
        const dev = bytes[at++];
        for (let i = 0; i < dev; i++, at += 3) def.size += bytes[at + 1];
      }
      def.time = def.fields.find((f) => f.id === 253 && f.size === 4)?.at ?? -1;
      def.heart = def.num === 20 ? def.fields.find((f) => f.id === 3 && f.size === 1)?.at ?? -1 : -1;
      defs[local] = def;
      continue;
    }

    const def = defs[local];
    if (!def) throw new Error("That .fit file looks damaged.");
    if (at + def.size > stop) break;

    // Nearly every message is a once-a-second record, so those take a short path.
    if (def.num === 20) {
      let t = compressed ? lastTime + (((head & 31) - (lastTime & 31) + 32) & 31)
        : def.time < 0 ? 0 : view.getUint32(at + def.time, def.little);
      if (t === 0xffffffff) t = 0;
      if (t) {
        lastTime = t;
        start ??= t;
        const bpm = def.heart < 0 ? 255 : bytes[at + def.heart];
        if (bpm && bpm !== 255) samples.push({ t: t + FIT_EPOCH, bpm });
      }
      at += def.size;
      continue;
    }

    const get = (id) => {
      const f = def.fields.find((x) => x.id === id);
      if (!f) return null;
      const v = readUint(view, at + f.at, f.size, def.little);
      return v === 2 ** (8 * f.size) - 1 ? null : v;
    };

    let time = get(253);
    if (compressed) {
      const o = head & 31;
      time = lastTime + ((o - (lastTime & 31) + 32) & 31);
    }
    if (time) lastTime = time;

    if (def.num === 18) {
      sport ??= get(5);
      sub ??= get(6);
      if (get(2)) start = Math.min(start ?? Infinity, get(2));
      if (get(7)) elapsed = Math.max(elapsed ?? 0, get(7) / 1000);
    } else if (def.num === 34) {
      const wall = get(5);
      if (wall && time) offset = wall - time;
    }
    at += def.size;
  }

  if (start == null) throw new Error("That file has no workout in it.");
  const startTs = start + FIT_EPOCH;
  const last = samples.length ? samples[samples.length - 1].t : startTs;
  const endTs = Math.max(last, Math.round(startTs + (elapsed ?? 0)));
  if (endTs <= startTs) throw new Error("That file has no workout in it.");
  return {
    ext_id: "fit:" + startTs,
    kind: kindFromFit(sport, sub),
    sport, sub,
    local_date:
      offset != null && Math.abs(offset) <= 14 * 3600
        ? new Date((startTs + offset) * 1000).toISOString().slice(0, 10)
        : new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(startTs * 1000),
    start_ts: startTs,
    end_ts: endTs,
    hist: histogram(samples, startTs, endTs),
  };
}

const MAX_UNZIPPED = 30 * 1024 * 1024;

export const looksLikeFit = (b) => b.length > 13 && b[8] === 46 && b[9] === 70 && b[10] === 73 && b[11] === 84;
export const looksLikeZip = (b) => b[0] === 0x50 && b[1] === 0x4b && b[2] === 3;

/** Returns the .fit bytes, unzipping first if needed. */
export async function openFit(bytes) {
  if (!(bytes[0] === 0x50 && bytes[1] === 0x4b)) return bytes;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("That .zip looks damaged.");
  let at = view.getUint32(end + 16, true);
  for (let i = view.getUint16(end + 10, true); i > 0; i--) {
    const method = view.getUint16(at + 10, true);
    const packed = view.getUint32(at + 20, true);
    const nameLen = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLen));
    const local = view.getUint32(at + 42, true);
    if (/\.fit$/i.test(name)) {
      const from = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const data = bytes.subarray(from, from + packed);
      if (method === 0) return data;
      if (method !== 8) break;
      const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
      const chunks = [];
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > MAX_UNZIPPED) throw new Error("That file is too big.");
        chunks.push(value);
      }
      return new Uint8Array(await new Blob(chunks).arrayBuffer());
    }
    at += 46 + nameLen + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  throw new Error("There's no .fit file in that.");
}
