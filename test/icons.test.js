import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (f) => readFileSync(new URL("../public/" + f, import.meta.url));

test("home screen icons exist at the sizes they claim", () => {
  const size = (f) => { const b = read(f); assert.equal(b.toString("latin1", 1, 4), "PNG", f); return `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`; };
  for (const i of JSON.parse(read("manifest.webmanifest")).icons) assert.equal(size(i.src.slice(1)), i.sizes, i.src);
  assert.equal(size("apple-touch-icon.png"), "180x180");
});
