import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import {
  digest,
  artifactName,
  atomicJson,
  existingArtifact,
} from "./paths.mjs";
import { fileExists } from "./diff.mjs";

export async function readBaseline(directory) {
  const manifest = path.join(directory, "manifest.json");
  if (!(await fileExists(manifest))) return { version: 1, entries: {} };
  const value = JSON.parse(await fs.readFile(manifest, "utf8"));
  if (
    value.version !== 1 ||
    !value.entries ||
    typeof value.entries !== "object" ||
    Array.isArray(value.entries)
  )
    throw new Error("Unsupported or invalid baseline manifest");
  return value;
}

export function baselineKey(id, viewport) {
  return JSON.stringify([id, viewport]);
}

export function captureFingerprint(settings, page, viewport, browserVersion) {
  return digest(
    JSON.stringify({
      version: 1,
      browserVersion,
      platform: process.platform,
      architecture: process.arch,
      viewport: settings.viewportDefinitions[viewport],
      fullPage: settings.fullPage,
      locale: settings.locale,
      timezoneId: settings.timezoneId,
      settleMs: settings.settleMs,
      readySelector: page.readySelector ?? settings.readySelector,
      maskSelectors: [...settings.maskSelectors, ...page.maskSelectors],
      hideSelectors: [...settings.hideSelectors, ...page.hideSelectors],
      blockHosts: settings.blockHosts,
      ignoreHTTPSErrors: settings.ignoreHTTPSErrors,
      expectedStatus: settings.expectedStatus,
      path:
        page.currentPath ??
        page.localPath ??
        page.path ??
        page.currentUrl ??
        page.localUrl ??
        page.localSlug ??
        page.slug,
    }),
  );
}

export async function baselineCapture(
  manifest,
  id,
  viewport,
  fingerprint,
  directory,
  runDir,
) {
  const entry = manifest.entries[baselineKey(id, viewport)];
  if (!entry)
    return {
      url: "",
      statusCode: null,
      error:
        "Missing baseline; create one explicitly with the baseline command",
      screenshotPath: "",
      signature: null,
      baselineStatus: "missing-baseline",
    };
  if (entry.fingerprint !== fingerprint)
    return {
      url: "",
      statusCode: null,
      error:
        "Baseline capture settings, page path, browser version, or platform changed; review and explicitly update the baseline",
      screenshotPath: "",
      signature: null,
      baselineStatus: "incompatible-baseline",
    };
  const source = await existingArtifact(directory, entry.screenshotPath);
  const relative = `screenshots/${viewport}/baseline/${artifactName(id)}.png`;
  const destination = path.join(runDir, relative);
  await fs.mkdir(path.dirname(destination), { recursive: true });
  await fs.copyFile(source, destination);
  return {
    url: "",
    statusCode: entry.statusCode,
    signature: entry.signature,
    screenshotPath: relative,
    error: null,
  };
}

export async function saveBaselines(results, settings, runDir, update) {
  if (
    results.some((result) => result.local.error || !result.local.screenshotPath)
  )
    throw new Error(
      "Baseline was not saved because one or more captures failed",
    );
  await fs.mkdir(settings.baselineDir, { recursive: true });
  // The exclusive lock prevents concurrent updates from silently losing entries.
  const lock = path.join(settings.baselineDir, ".write.lock");
  const handle = await fs.open(lock, "wx");
  try {
    const manifest = await readBaseline(settings.baselineDir);
    for (const result of results) {
      const key = baselineKey(result.localKey, result.viewport);
      if (!update && manifest.entries[key])
        throw new Error(
          `Baseline already exists for ${result.localKey} / ${result.viewport}; use baseline --update after review`,
        );
    }
    const generation = crypto.randomUUID();
    const generationDir = path.join(
      settings.baselineDir,
      "captures",
      generation,
    );
    await fs.mkdir(generationDir, { recursive: true });
    for (const result of results) {
      const name = `${artifactName(baselineKey(result.localKey, result.viewport))}.png`;
      await fs.copyFile(
        await existingArtifact(runDir, result.local.screenshotPath),
        path.join(generationDir, name),
      );
      manifest.entries[baselineKey(result.localKey, result.viewport)] = {
        fingerprint: result.fingerprint,
        screenshotPath: `captures/${generation}/${name}`,
        signature: result.local.signature,
        statusCode: result.local.statusCode,
        updatedAt: new Date().toISOString(),
      };
    }
    manifest.name = settings.name;
    await atomicJson(
      path.join(settings.baselineDir, "manifest.json"),
      manifest,
    );
  } finally {
    await handle.close();
    await fs.rm(lock, { force: true });
  }
}
