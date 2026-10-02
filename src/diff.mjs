import fs from "node:fs/promises";
import sharp from "sharp";
import pixelmatch from "pixelmatch";

sharp.cache(false);
sharp.concurrency(1);

export async function compareImages(
  currentFile,
  referenceFile,
  diffFile,
  settings,
) {
  const [current, reference] = await Promise.all([
    sharp(currentFile).metadata(),
    sharp(referenceFile).metadata(),
  ]);
  const width = Math.max(current.width, reference.width);
  const height = Math.max(current.height, reference.height);
  const padded = (filename, dimensions) =>
    sharp(filename)
      .ensureAlpha()
      .extend({
        top: 0,
        left: 0,
        right: width - dimensions.width,
        bottom: height - dimensions.height,
        background: "#ffffff",
      })
      .raw()
      .toBuffer();
  const [left, right] = await Promise.all([
    padded(currentFile, current),
    padded(referenceFile, reference),
  ]);
  const diff = Buffer.alloc(width * height * 4);
  const diffPixels = pixelmatch(left, right, diff, width, height, {
    threshold: settings.pixelThreshold,
    includeAA: false,
  });
  await sharp(diff, { raw: { width, height, channels: 4 } })
    .png()
    .toFile(diffFile);
  const diffRatio = diffPixels / (width * height);
  const dimensionMismatch =
    current.width !== reference.width || current.height !== reference.height;
  return {
    diffPixels,
    totalPixels: width * height,
    diffRatio,
    dimensionMismatch,
    currentDimensions: { width: current.width, height: current.height },
    referenceDimensions: { width: reference.width, height: reference.height },
    passed: !dimensionMismatch && diffRatio <= settings.maxDiffRatio,
  };
}

export function textSimilarity(left = "", right = "") {
  const tokens = (text) =>
    new Set(
      text
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .split(/\s+/)
        .filter(Boolean),
    );
  const a = tokens(left),
    b = tokens(right);
  const union = new Set([...a, ...b]);
  return union.size
    ? [...a].filter((word) => b.has(word)).length / union.size
    : 1;
}

export async function fileExists(filename) {
  try {
    await fs.access(filename);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}
