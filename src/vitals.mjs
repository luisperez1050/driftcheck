import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { chromium } from "playwright";
import { pageUrl } from "./config.mjs";
import { warmLazyImages } from "./capture.mjs";
import { artifactName, atomicJson, portable } from "./paths.mjs";
import { renderVitalsHtml } from "./vitals-report.mjs";
import { writeHistory } from "./history.mjs";

// Lighthouse's default throttling presets. Network values are bytes per second.
export const throttlePresets = {
  none: null,
  mobile: {
    cpuRate: 4,
    latency: 150,
    downloadThroughput: (1.6 * 1024 * 1024) / 8,
    uploadThroughput: (750 * 1024) / 8,
  },
  desktop: {
    cpuRate: 1,
    latency: 40,
    downloadThroughput: (10 * 1024 * 1024) / 8,
    uploadThroughput: (10 * 1024 * 1024) / 8,
  },
};

// Google's Core Web Vitals thresholds: [good upper bound, poor lower bound].
export const thresholds = {
  lcp: [2500, 4000],
  fcp: [1800, 3000],
  cls: [0.1, 0.25],
  inp: [200, 500],
  ttfb: [800, 1800],
  tbt: [200, 600],
};

export const metricDefinitions = [
  { key: "ttfb", label: "TTFB", unit: "ms" },
  { key: "fcp", label: "FCP", unit: "ms" },
  { key: "lcp", label: "LCP", unit: "ms" },
  { key: "cls", label: "CLS", unit: "" },
  { key: "tbt", label: "Total blocking time", unit: "ms" },
  { key: "inp", label: "Scripted interaction", unit: "ms" },
  { key: "domInteractive", label: "DOM interactive", unit: "ms" },
  { key: "domContentLoaded", label: "DOM content loaded", unit: "ms" },
  { key: "load", label: "Load event", unit: "ms" },
  { key: "longTaskCount", label: "Long tasks", unit: "" },
  { key: "requestCount", label: "Requests", unit: "" },
  { key: "thirdPartyRequests", label: "Third-party requests", unit: "" },
  { key: "totalBytes", label: "Transferred", unit: "bytes" },
  { key: "scriptBytes", label: "Script bytes", unit: "bytes" },
  { key: "cssBytes", label: "CSS bytes", unit: "bytes" },
  { key: "fontBytes", label: "Font bytes", unit: "bytes" },
  { key: "imageBytes", label: "Image bytes", unit: "bytes" },
  { key: "thirdPartyBytes", label: "Third-party bytes", unit: "bytes" },
];

// Registered before any page script runs so buffered entries are not missed.
const observerScript = `(() => {
  const vitals = { lcp: null, lcpElement: null, lcpUrl: null, lcpFrozen: false,
    fcp: null, clsWindows: [], longTasks: [], inp: null };
  window.__qaVitals = vitals;
  window.__qaFreezeLcp = () => { vitals.lcpFrozen = true; };
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") vitals.lcpFrozen = true;
  });
  const observe = (type, handler, extra = {}) => {
    try {
      new PerformanceObserver((list) => list.getEntries().forEach(handler))
        .observe({ type, buffered: true, ...extra });
    } catch (_error) { /* unsupported entry type */ }
  };
  observe("largest-contentful-paint", (entry) => {
    if (vitals.lcpFrozen) return;
    vitals.lcp = entry.startTime;
    const element = entry.element;
    vitals.lcpElement = element
      ? element.tagName + (element.id ? "#" + element.id : "")
      : null;
    vitals.lcpUrl = entry.url || null;
  });
  observe("paint", (entry) => {
    if (entry.name === "first-contentful-paint") vitals.fcp = entry.startTime;
  });
  let session = null;
  observe("layout-shift", (entry) => {
    if (entry.hadRecentInput) return;
    const fits = session && entry.startTime - session.last < 1000 &&
      entry.startTime - session.first < 5000;
    if (fits) {
      session.value += entry.value;
      session.last = entry.startTime;
    } else {
      session = { value: entry.value, first: entry.startTime, last: entry.startTime };
      vitals.clsWindows.push(session);
    }
  });
  observe("longtask", (entry) => {
    vitals.longTasks.push({ start: entry.startTime, duration: entry.duration });
  });
  observe("event", (entry) => {
    if (!entry.interactionId) return;
    vitals.inp = Math.max(vitals.inp ?? 0, entry.duration);
  }, { durationThreshold: 16 });
})();`;

function collectMetrics() {
  const vitals = window.__qaVitals ?? {};
  const [navigation] = performance.getEntriesByType("navigation");
  const pageHost = location.hostname;
  const rootDomain = pageHost.split(".").slice(-2).join(".");
  const isFirstParty = (hostname) =>
    hostname === pageHost || hostname.endsWith(`.${rootDomain}`);
  const bytesByType = {
    script: 0,
    css: 0,
    font: 0,
    img: 0,
    other: 0,
  };
  const hosts = new Map();
  let requestCount = 0;
  let thirdPartyRequests = 0;
  let totalBytes = 0;
  let thirdPartyBytes = 0;
  const typeOf = (entry) => {
    const name = entry.name.split("?")[0].toLowerCase();
    if (entry.initiatorType === "script" || /\.m?js$/.test(name))
      return "script";
    if (entry.initiatorType === "css" || /\.css$/.test(name)) return "css";
    if (/\.(woff2?|ttf|otf|eot)$/.test(name)) return "font";
    if (
      entry.initiatorType === "img" ||
      /\.(png|jpe?g|gif|webp|avif|svg|ico)$/.test(name)
    )
      return "img";
    return "other";
  };
  for (const entry of performance.getEntriesByType("resource")) {
    let hostname;
    try {
      hostname = new URL(entry.name).hostname;
    } catch (_error) {
      continue;
    }
    const bytes = entry.transferSize || 0;
    const type = typeOf(entry);
    requestCount += 1;
    totalBytes += bytes;
    bytesByType[type] += bytes;
    const firstParty = isFirstParty(hostname);
    if (!firstParty) {
      thirdPartyRequests += 1;
      thirdPartyBytes += bytes;
    }
    const host = hosts.get(hostname) ?? {
      hostname,
      firstParty,
      requests: 0,
      bytes: 0,
      durationMs: 0,
    };
    host.requests += 1;
    host.bytes += bytes;
    host.durationMs += entry.duration;
    hosts.set(hostname, host);
  }
  const fcp = vitals.fcp ?? null;
  const longTasks = vitals.longTasks ?? [];
  const tbt = longTasks
    .filter((task) => fcp === null || task.start + task.duration > fcp)
    .reduce((sum, task) => sum + Math.max(0, task.duration - 50), 0);
  const cls = Math.max(
    0,
    ...(vitals.clsWindows ?? []).map((window) => window.value),
  );
  const round = (value) =>
    value === null || value === undefined ? null : Math.round(value);
  return {
    metrics: {
      ttfb: round(navigation?.responseStart),
      fcp: round(fcp),
      lcp: round(vitals.lcp),
      cls: Number(cls.toFixed(4)),
      tbt: round(tbt),
      inp: round(vitals.inp),
      domInteractive: round(navigation?.domInteractive),
      domContentLoaded: round(navigation?.domContentLoadedEventEnd),
      load: round(navigation?.loadEventEnd),
      longTaskCount: longTasks.length,
      requestCount,
      thirdPartyRequests,
      totalBytes,
      scriptBytes: bytesByType.script,
      cssBytes: bytesByType.css,
      fontBytes: bytesByType.font,
      imageBytes: bytesByType.img,
      thirdPartyBytes,
    },
    lcpElement: vitals.lcpElement ?? null,
    lcpUrl: vitals.lcpUrl ?? null,
    documentBytes: navigation?.transferSize ?? null,
    hosts: [...hosts.values()]
      .sort((left, right) => right.bytes - left.bytes)
      .map((host) => ({ ...host, durationMs: Math.round(host.durationMs) })),
  };
}

export async function measure(
  browser,
  pageDef,
  viewportName,
  environment,
  settings,
  { throttle, tracePath } = {},
) {
  const url = pageUrl(pageDef, environment, settings);
  const viewport = settings.viewportDefinitions[viewportName];
  const auth = settings[environment];
  let context;
  const result = {
    url,
    statusCode: null,
    error: null,
    metrics: null,
    lcpElement: null,
    lcpUrl: null,
    documentBytes: null,
    hosts: [],
    tracePath: "",
  };
  try {
    context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      isMobile: Boolean(viewport.isMobile),
      hasTouch: Boolean(viewport.hasTouch),
      deviceScaleFactor: 1,
      reducedMotion: "reduce",
      colorScheme: "light",
      locale: settings.locale,
      timezoneId: settings.timezoneId,
      ignoreHTTPSErrors: settings.ignoreHTTPSErrors,
      storageState: auth.storageState,
      extraHTTPHeaders: auth.headers,
      serviceWorkers: "block",
    });
    context.setDefaultTimeout(settings.timeout);
    if (auth.cookies.length) await context.addCookies(auth.cookies);
    if (settings.blockHosts.length) {
      await context.route("**/*", async (route) => {
        const hostname = new URL(route.request().url()).hostname;
        if (
          settings.blockHosts.some(
            (host) => hostname === host || hostname.endsWith(`.${host}`),
          )
        )
          await route.abort();
        else await route.continue();
      });
    }
    await context.addInitScript(observerScript);
    const page = await context.newPage();
    const preset = throttlePresets[throttle];
    if (preset) {
      const session = await context.newCDPSession(page);
      await session.send("Network.enable");
      await session.send("Network.emulateNetworkConditions", {
        offline: false,
        latency: preset.latency,
        downloadThroughput: preset.downloadThroughput,
        uploadThroughput: preset.uploadThroughput,
      });
      await session.send("Emulation.setCPUThrottlingRate", {
        rate: preset.cpuRate,
      });
    }
    if (tracePath) await browser.startTracing(page, { path: tracePath });
    const response = await page.goto(url, {
      waitUntil: "load",
      timeout: settings.timeout,
    });
    result.statusCode = response?.status() ?? null;
    const readySelector = pageDef.readySelector ?? settings.readySelector;
    if (readySelector)
      await page.locator(readySelector).waitFor({ state: "visible" });
    const hideSelectors = [
      ...(settings.hideSelectors ?? []),
      ...(pageDef.hideSelectors ?? []),
    ];
    if (hideSelectors.length)
      await page.addStyleTag({
        content: `${hideSelectors.join(",")} { visibility: hidden !important; }`,
      });
    await warmLazyImages(page);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(settings.settleMs);
    // The largest-contentful-paint entry arrives on the frame after the
    // pixels are painted. Wait for that frame before freezing the value.
    await page.evaluate(
      () =>
        new Promise((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }),
    );
    // Freeze LCP before any scripted click. A click is an input, and input
    // ends the LCP window, so the click must not cut off a late hero image.
    await page.evaluate(() => window.__qaFreezeLcp?.());
    const interaction = pageDef.interaction ?? settings.interaction;
    if (interaction) {
      await page.locator(interaction).first().click();
      await page.waitForTimeout(500);
    }
    Object.assign(result, await page.evaluate(collectMetrics));
    if (tracePath) {
      await browser.stopTracing();
      result.tracePath = tracePath;
    }
    if (result.statusCode !== settings.expectedStatus)
      result.error = `Expected HTTP ${settings.expectedStatus}; received ${result.statusCode}`;
  } catch (cause) {
    result.error = cause instanceof Error ? cause.message : String(cause);
    if (tracePath) await browser.stopTracing().catch(() => undefined);
  } finally {
    await context?.close();
  }
  return result;
}

export function percentile(values, fraction) {
  if (!values.length) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const rank = (sorted.length - 1) * fraction;
  const lower = Math.floor(rank);
  const upper = Math.ceil(rank);
  const weight = rank - lower;
  return sorted[lower] * (1 - weight) + sorted[upper] * weight;
}

export function summarize(values) {
  const numbers = values.filter(
    (value) => typeof value === "number" && Number.isFinite(value),
  );
  if (!numbers.length) return null;
  const round = (value) => Number(value.toFixed(value < 10 ? 4 : 0));
  return {
    n: numbers.length,
    median: round(percentile(numbers, 0.5)),
    p75: round(percentile(numbers, 0.75)),
    mean: round(
      numbers.reduce((sum, value) => sum + value, 0) / numbers.length,
    ),
    min: round(Math.min(...numbers)),
    max: round(Math.max(...numbers)),
  };
}

export function aggregate(runs) {
  const successful = runs.filter((run) => !run.error && run.metrics);
  const stats = {};
  for (const { key } of metricDefinitions)
    stats[key] = summarize(successful.map((run) => run.metrics[key]));
  const hosts = new Map();
  for (const run of successful)
    for (const host of run.hosts) {
      const entry = hosts.get(host.hostname) ?? {
        hostname: host.hostname,
        firstParty: host.firstParty,
        requests: [],
        bytes: [],
        durationMs: [],
      };
      entry.requests.push(host.requests);
      entry.bytes.push(host.bytes);
      entry.durationMs.push(host.durationMs);
      hosts.set(host.hostname, entry);
    }
  const hostStats = [...hosts.values()]
    .map((entry) => ({
      hostname: entry.hostname,
      firstParty: entry.firstParty,
      runs: entry.bytes.length,
      requests: summarize(entry.requests).median,
      bytes: summarize(entry.bytes).median,
      durationMs: summarize(entry.durationMs).median,
    }))
    .sort((left, right) => right.bytes - left.bytes);
  const lcpElements = new Map();
  for (const run of successful) {
    const label = run.lcpUrl ?? run.lcpElement ?? "unknown";
    lcpElements.set(label, (lcpElements.get(label) ?? 0) + 1);
  }
  return {
    successfulRuns: successful.length,
    failedRuns: runs.length - successful.length,
    stats,
    hosts: hostStats,
    lcpElements: [...lcpElements.entries()]
      .map(([label, count]) => ({ label, count }))
      .sort((left, right) => right.count - left.count),
  };
}

// Lab gate. Field INP is not one of these; total blocking time stands in for it.
const gateMetrics = ["lcp", "cls", "tbt"];
const gateFloors = { lcp: 100, cls: 0.05, tbt: 50 };

function bandRank(key, value) {
  const bounds = thresholds[key];
  if (!bounds || value === null || value === undefined) return 0;
  if (value <= bounds[0]) return 1;
  if (value <= bounds[1]) return 2;
  return 3;
}

const bandNames = ["", "good", "needs improvement", "poor"];

export function isLoopback(url) {
  try {
    const host = new URL(url).hostname.replace(/^\[|\]$/g, "");
    return host === "localhost" || host === "127.0.0.1" || host === "::1";
  } catch {
    return false;
  }
}

export function judgePage(page) {
  const currentUrl = page.current?.url;
  const referenceUrl = page.reference?.url;
  if (
    currentUrl &&
    referenceUrl &&
    isLoopback(currentUrl) !== isLoopback(referenceUrl)
  ) {
    return {
      status: "inconclusive",
      reasons: [
        {
          page: page.id,
          viewport: page.viewport,
          metric: null,
          currentP75: null,
          referenceP75: null,
          delta: null,
          detail:
            "One side is loopback and the other is not. Compare a preview deploy with production.",
        },
      ],
    };
  }
  const reasons = [];
  for (const metric of gateMetrics) {
    const current = page.current?.stats?.[metric];
    const reference = page.reference?.stats?.[metric];
    const delta = page.delta?.[metric]?.p75;
    if (!current || !reference || typeof delta !== "number") continue;
    if (delta < gateFloors[metric]) continue;
    const currentRank = bandRank(metric, current.p75);
    const referenceRank = bandRank(metric, reference.p75);
    const relative = reference.p75 > 0 ? delta / reference.p75 : Infinity;
    if (currentRank <= referenceRank && relative < 0.1) continue;
    const element =
      metric === "lcp" ? page.current.lcpElements?.[0]?.label : null;
    reasons.push({
      page: page.id,
      viewport: page.viewport,
      metric,
      currentP75: current.p75,
      referenceP75: reference.p75,
      delta,
      detail: element
        ? `${bandNames[currentRank]}, was ${bandNames[referenceRank]}; element ${element}`
        : `${bandNames[currentRank]}, was ${bandNames[referenceRank]}`,
    });
  }
  return { status: reasons.length ? "regression" : "ok", reasons };
}

export function judgeRun(pages) {
  const reasons = pages.flatMap((page) => judgePage(page).reasons);
  const status = reasons.some((reason) => reason.metric)
    ? "regression"
    : reasons.length
      ? "inconclusive"
      : "ok";
  return { status, reasons };
}

export function describeReason(reason) {
  if (!reason.metric)
    return `${reason.page} ${reason.viewport}: ${reason.detail}`;
  const sign = reason.delta > 0 ? "+" : "";
  return `${reason.page} ${reason.viewport} ${reason.metric} p75 ${reason.currentP75} vs ${reason.referenceP75} (${sign}${reason.delta}): ${reason.detail}`;
}

export async function runVitals(settings, { log = console.log } = {}) {
  for (const page of settings.pages) pageUrl(page, "reference", settings);
  const stamp = `${new Date().toISOString().replace(/[:.]/g, "-")}-${crypto.randomUUID().slice(0, 8)}`;
  const runDir = path.join(settings.outputRoot, stamp);
  await fs.mkdir(runDir, { recursive: true });
  const environments = ["current", "reference"];
  const browser = await chromium.launch({ headless: !settings.headed });
  const pages = [];
  try {
    for (const viewport of settings.viewports)
      for (const page of settings.pages) {
        const runs = { current: [], reference: [] };
        // Alternate environments so network drift affects both sides equally.
        for (let index = 0; index < settings.runs; index += 1)
          for (const environment of environments) {
            let tracePath = "";
            if (settings.trace) {
              const traceDir = path.join(runDir, "traces", viewport);
              await fs.mkdir(traceDir, { recursive: true });
              tracePath = path.join(
                traceDir,
                `${artifactName(page.id)}-${environment}-${index + 1}.json`,
              );
            }
            const measurement = await measure(
              browser,
              page,
              viewport,
              environment,
              settings,
              { throttle: settings.throttle, tracePath },
            );
            if (measurement.tracePath)
              measurement.tracePath = portable(
                path.relative(runDir, measurement.tracePath),
              );
            runs[environment].push({ run: index + 1, ...measurement });
            const metrics = measurement.metrics;
            log(
              measurement.error
                ? `error ${viewport} ${page.id} ${environment} #${index + 1}: ${measurement.error}`
                : `${viewport} ${page.id} ${environment} #${index + 1}: LCP ${metrics.lcp ?? "–"}ms FCP ${metrics.fcp ?? "–"}ms TBT ${metrics.tbt}ms CLS ${metrics.cls}`,
            );
          }
        const summaries = Object.fromEntries(
          environments.map((environment) => [
            environment,
            {
              url: pageUrl(page, environment, settings),
              runs: runs[environment],
              ...aggregate(runs[environment]),
            },
          ]),
        );
        const delta = {};
        for (const { key } of metricDefinitions) {
          const current = summaries.current.stats[key];
          const reference = summaries.reference.stats[key];
          delta[key] =
            current && reference
              ? {
                  median: Number(
                    (current.median - reference.median).toFixed(4),
                  ),
                  p75: Number((current.p75 - reference.p75).toFixed(4)),
                }
              : null;
        }
        pages.push({
          id: page.id,
          template: page.template,
          viewport,
          current: summaries.current,
          reference: summaries.reference,
          delta,
        });
      }
  } finally {
    await browser.close();
  }
  const failed = pages.some(
    (page) =>
      page.current.successfulRuns === 0 || page.reference.successfulRuns === 0,
  );
  const verdict = failed ? { status: "error", reasons: [] } : judgeRun(pages);
  for (const reason of verdict.reasons)
    log(`${verdict.status}: ${describeReason(reason)}`);
  const summary = {
    version: 1,
    mode: "vitals",
    generatedAt: new Date().toISOString(),
    tenantName: settings.name,
    localBase: settings.currentBase ?? "Per-page URLs",
    prodBase: settings.referenceBase ?? "Per-page URLs",
    runs: settings.runs,
    throttle: settings.throttle,
    outcome: failed
      ? "error"
      : verdict.status === "ok"
        ? "measured"
        : verdict.status,
    verdict,
    pages,
  };
  await atomicJson(path.join(runDir, "summary.json"), summary);
  const reportPath = path.join(runDir, "index.html");
  await fs.writeFile(reportPath, renderVitalsHtml(summary));
  log(`Report: ${reportPath}`);
  await writeHistory(settings, { log });
  return {
    exitCode: failed ? 2 : verdict.status === "regression" ? 1 : 0,
    summary,
    reportPath,
    runDir,
  };
}
