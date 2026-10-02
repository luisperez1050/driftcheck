import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { compareImages } from "../src/diff.mjs";

test("pixel comparison detects changes, honors tolerance, and fails size changes", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "qa-diff-"));
  try {
    const a = path.join(dir, "a.png"),
      b = path.join(dir, "b.png"),
      diff = path.join(dir, "diff.png");
    const image = (file, color, width = 10) =>
      sharp({ create: { width, height: 10, channels: 4, background: color } })
        .png()
        .toFile(file);
    await image(a, "red");
    await image(b, "red");
    assert.equal(
      (
        await compareImages(a, b, diff, {
          pixelThreshold: 0.1,
          maxDiffRatio: 0,
        })
      ).passed,
      true,
    );
    await image(b, "blue");
    const changed = await compareImages(a, b, diff, {
      pixelThreshold: 0.1,
      maxDiffRatio: 0,
    });
    assert.equal(changed.diffPixels, 100);
    assert.equal(changed.passed, false);
    assert.equal(
      (
        await compareImages(a, b, diff, {
          pixelThreshold: 0.1,
          maxDiffRatio: 1,
        })
      ).passed,
      true,
    );
    await image(a, "white");
    await image(b, "white", 11);
    const resized = await compareImages(a, b, diff, {
      pixelThreshold: 0.1,
      maxDiffRatio: 1,
    });
    assert.equal(resized.diffPixels, 0);
    assert.equal(resized.dimensionMismatch, true);
    assert.equal(resized.passed, false);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
