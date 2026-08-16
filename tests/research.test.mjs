import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("research and curriculum artifacts contain required distinctions", async () => {
  const research = await readFile(new URL("../RESEARCH.md", import.meta.url), "utf8");
  const curriculum = await readFile(new URL("../CURRICULUM.md", import.meta.url), "utf8");
  assert.match(research, /2026-08-16/);
  assert.match(research, /Confirmed official information/);
  assert.match(research, /Educational recommendations/);
  assert.match(research, /Product-design assumptions/);
  assert.match(research, /205–805/);
  assert.match(curriculum, /Prerequisites/);
  assert.match(curriculum, /Full simulations/);
});
