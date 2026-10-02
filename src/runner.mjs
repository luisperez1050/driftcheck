import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { chromium } from "playwright";
import { capture } from "./capture.mjs";
import { compareImages, textSimilarity } from "./diff.mjs";
import {
  readBaseline,
  baselineCapture,
  captureFingerprint,
  saveBaselines,
} from "./baseline.mjs";
import { artifactName, atomicJson, existingArtifact } from "./paths.mjs";
import { pageUrl } from "./config.mjs";
import { renderHtml } from "./report.mjs";

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  async function work() {
    while (next < items.length) {
      const index = next++;
      results[index] = await worker(items[index]);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, work),
  );
  return results;
}

const emptyCapture = () => ({
  url: "",
  statusCode: null,
  error: null,
  screenshotPath: "",
  signature: null,
});

export async function run(
  mode,
  settings,
  { update = false, log = console.log } = {},
) {
  if (mode === "compare")
    for (const page of settings.pages) pageUrl(page, "reference", settings);
  const manifest =
    mode === "test" ? await readBaseline(settings.baselineDir) : null;
  const stamp = `${new Date().toISOString().replace(/[:.]/g, "-")}-${crypto.randomUUID().slice(0, 8)}`;
  const runDir = path.join(settings.outputRoot, stamp);
  await fs.mkdir(path.join(runDir, "diffs"), { recursive: true });
  const browser = await chromium.launch({ headless: !settings.headed });
  let results;
  try {
    const tasks = settings.viewports.flatMap((viewport) =>
      settings.pages.map((page) => ({ page, viewport })),
    );
    results = await mapLimit(
      tasks,
      settings.concurrency,
      async ({ page, viewport }) => {
        const result = {
          localKey: page.id,
          prodKey: mode === "test" ? "Saved baseline" : page.id,
          template: page.template,
          qaRole: "",
          viewport,
          fingerprint: captureFingerprint(
            settings,
            page,
            viewport,
            browser.version(),
          ),
          local: emptyCapture(),
          prod: emptyCapture(),
          textSimilarity: null,
          diff: null,
          diffPath: "",
          status: "capture-error",
        };
        try {
          result.local = await capture(
            browser,
            page,
            viewport,
            "current",
            settings,
            runDir,
          );
          if (mode === "compare")
            result.prod = await capture(
              browser,
              page,
              viewport,
              "reference",
              settings,
              runDir,
            );
          if (mode === "test")
            result.prod = await baselineCapture(
              manifest,
              page.id,
              viewport,
              result.fingerprint,
              settings.baselineDir,
              runDir,
            );
          if (result.local.error) result.error = result.local.error;
          else if (mode === "baseline") result.status = "captured";
          else if (result.prod.baselineStatus)
            result.status = result.prod.baselineStatus;
          else if (result.prod.error) result.error = result.prod.error;
          else {
            result.diffPath = `diffs/${artifactName(JSON.stringify([page.id, viewport]))}.png`;
            result.diff = await compareImages(
              await existingArtifact(runDir, result.local.screenshotPath),
              await existingArtifact(runDir, result.prod.screenshotPath),
              path.join(runDir, result.diffPath),
              settings,
            );
            result.textSimilarity = textSimilarity(
              result.local.signature?.bodyText,
              result.prod.signature?.bodyText,
            );
            result.status = result.diff.passed ? "passed" : "different";
          }
        } catch (error) {
          result.error = error.message;
          result.status = "capture-error";
          result.diffPath = "";
        }
        log(`${result.status} ${viewport} ${page.id}`);
        return result;
      },
    );
  } finally {
    await browser.close();
  }
  let baselineError = null;
  if (mode === "baseline") {
    try {
      await saveBaselines(results, settings, runDir, update);
      for (const result of results) {
        result.status = "baseline-saved";
        result.prod = { ...result.local };
      }
    } catch (error) {
      baselineError = error.message;
    }
  }
  const captureFailed =
    baselineError ||
    results.some((result) => result.status === "capture-error");
  const failed = results.some((result) =>
    ["different", "missing-baseline", "incompatible-baseline"].includes(
      result.status,
    ),
  );
  const exitCode = captureFailed ? 2 : failed ? 1 : 0;
  const summary = {
    version: 1,
    mode,
    generatedAt: new Date().toISOString(),
    tenantName: settings.name,
    localBase: settings.currentBase ?? "Per-page URLs",
    prodBase:
      mode === "compare"
        ? (settings.referenceBase ?? "Per-page URLs")
        : "Saved baseline",
    maxDiffRatio: settings.maxDiffRatio,
    pixelThreshold: settings.pixelThreshold,
    outcome: exitCode === 0 ? "passed" : exitCode === 1 ? "failed" : "error",
    baselineError,
    pages: results,
    clusters: [],
  };
  await atomicJson(path.join(runDir, "summary.json"), summary);
  const reportPath = path.join(runDir, "index.html");
  await fs.writeFile(reportPath, renderHtml(summary));
  log(`Report: ${reportPath}`);
  if (baselineError) log(`Baseline: ${baselineError}`);
  return { exitCode, summary, reportPath, runDir };
}
