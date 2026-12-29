import test from "node:test";
import assert from "node:assert/strict";
import { shortName } from "../public/common.js";

test("first names only, with just enough more to tell two people apart", () => {
  const short = (...all) => all.map((n) => shortName(n, all));
  assert.deepEqual(short("Sam Okafor", "Maya Chen", "Cher"), ["Sam", "Maya", "Cher"]);
  assert.deepEqual(short("Sam Okafor", "sam van Park", "Maya Chen"), ["Sam O.", "sam P.", "Maya"]);
  assert.deepEqual(short("Sam", "Sam Okafor"), ["Sam", "Sam O."]);
  assert.deepEqual(short("Sam Park", "Sam Pell"), ["Sam Park", "Sam Pell"]); // the initial doesn't help
});
