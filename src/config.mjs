import fs from "node:fs/promises";
import path from "node:path";
import { artifactName } from "./paths.mjs";

export const viewportPresets = {
  desktop: { width: 1366, height: 900, isMobile: false },
  tablet: { width: 768, height: 1024, isMobile: true, hasTouch: true },
  mobile: { width: 390, height: 844, isMobile: true, hasTouch: true },
};

function number(value, fallback, label, min, max, integer = false) {
  const n = value === undefined ? fallback : Number(value);
  if (
    !Number.isFinite(n) ||
    n < min ||
    n > max ||
    (integer && !Number.isInteger(n))
  )
    throw new Error(`Invalid ${label}: ${value}`);
  return n;
}

function strings(value, label) {
  if (value === undefined) return [];
  if (
    !Array.isArray(value) ||
    value.some((item) => typeof item !== "string" || !item.trim())
  )
    throw new Error(`${label} must be an array of nonempty strings`);
  return value;
}

export function httpUrl(value) {
  const url = new URL(value);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password
  )
    throw new Error("URLs must use HTTP(S) without embedded credentials");
  return url.href;
}

export function pageUrl(page, environment, config) {
  const legacy = environment === "current" ? "local" : "prod";
  const explicit = page[`${environment}Url`] ?? page[`${legacy}Url`];
  if (explicit) return httpUrl(explicit);
  const base = config[`${environment}Base`];
  if (!base) throw new Error(`Missing ${environment}Base for page ${page.id}`);
  const suffix =
    page[`${environment}Path`] ?? page[`${legacy}Path`] ?? page.path;
  const slug = page[`${legacy}Slug`] ?? page.slug;
  const route = suffix ?? (slug ? `${config.pathPrefix}/${slug}` : undefined);
  if (!route)
    throw new Error(`Missing path or ${environment}Url for page ${page.id}`);
  return httpUrl(`${base.replace(/\/+$/, "")}/${route.replace(/^\/+/, "")}`);
}

export function normalizeConfig(raw, filename, overrides = {}) {
  if (
    !raw ||
    typeof raw !== "object" ||
    !Array.isArray(raw.pages) ||
    !raw.pages.length
  )
    throw new Error("Config requires a nonempty pages array");
  const configDir = path.dirname(path.resolve(filename));
  const name = raw.name ?? raw.tenantName ?? "Driftcheck";
  if (typeof name !== "string" || !name.trim())
    throw new Error("name must be a nonempty string");
  const resolve = (value) => path.resolve(configDir, value);
  const currentBase =
    overrides["current-base"] ??
    overrides["local-base"] ??
    raw.currentBase ??
    raw.localBase;
  const referenceBase =
    overrides["reference-base"] ??
    overrides["prod-base"] ??
    raw.referenceBase ??
    raw.prodBase;
  const viewportDefinitions = { ...viewportPresets, ...raw.viewportPresets };
  for (const [key, viewport] of Object.entries(viewportDefinitions)) {
    if (!/^[a-z0-9_-]+$/i.test(key))
      throw new Error(`Unsafe viewport name: ${key}`);
    number(viewport.width, undefined, `${key}.width`, 1, 10000, true);
    number(viewport.height, undefined, `${key}.height`, 1, 10000, true);
  }
  const viewports = overrides.viewports
    ? overrides.viewports.split(",")
    : (raw.viewports ?? ["desktop"]);
  if (
    !Array.isArray(viewports) ||
    !viewports.length ||
    new Set(viewports).size !== viewports.length ||
    viewports.some((v) => !viewportDefinitions[v])
  )
    throw new Error("viewports must contain unique configured viewport names");
  const seen = new Set();
  const pages = raw.pages.map((page) => {
    if (typeof page === "string") page = { path: page };
    if (!page || typeof page !== "object")
      throw new Error("Each page must be a path string or object");
    const id =
      page.id ??
      page.localSlug ??
      page.slug ??
      page.currentPath ??
      page.localPath ??
      page.path ??
      page.currentUrl ??
      page.localUrl;
    if (typeof id !== "string" || !id.trim() || seen.has(id))
      throw new Error(`Missing or duplicate page id: ${id}`);
    seen.add(id);
    if (
      page.interaction !== undefined &&
      (typeof page.interaction !== "string" || !page.interaction.trim())
    )
      throw new Error(`page.interaction must be a selector string: ${id}`);
    return {
      ...page,
      id,
      template: page.group ?? page.template ?? "Pages",
      family: page.family ?? "default",
      maskSelectors: strings(page.maskSelectors, "page.maskSelectors"),
      hideSelectors: strings(page.hideSelectors, "page.hideSelectors"),
    };
  });
  const environment = (side) => {
    const value = raw[side] ?? {};
    if (value.cookies !== undefined && !Array.isArray(value.cookies))
      throw new Error(`${side}.cookies must be an array`);
    return {
      storageState: value.storageState
        ? resolve(value.storageState)
        : undefined,
      cookies: value.cookies ?? [],
      headers: value.headers ?? {},
    };
  };
  const settings = {
    name,
    configPath: path.resolve(filename),
    configDir,
    currentBase: currentBase ? httpUrl(currentBase) : undefined,
    referenceBase: referenceBase ? httpUrl(referenceBase) : undefined,
    pathPrefix: raw.pathPrefix ?? "",
    outputRoot: resolve(
      overrides.output ?? raw.outputRoot ?? ".driftcheck/runs",
    ),
    baselineDir: resolve(
      overrides["baseline-dir"] ??
        raw.baselineDir ??
        `.driftcheck/baselines/${artifactName(name)}`,
    ),
    pages,
    viewports,
    viewportDefinitions,
    timeout: number(
      overrides.timeout ?? raw.timeout,
      90000,
      "timeout",
      1,
      600000,
      true,
    ),
    concurrency: number(
      overrides.concurrency ?? raw.concurrency,
      1,
      "concurrency",
      1,
      32,
      true,
    ),
    settleMs: number(raw.settleMs, 250, "settleMs", 0, 60000, true),
    pixelThreshold: number(raw.pixelThreshold, 0.1, "pixelThreshold", 0, 1),
    maxDiffRatio: number(raw.maxDiffRatio, 0, "maxDiffRatio", 0, 1),
    maskSelectors: strings(raw.maskSelectors, "maskSelectors"),
    hideSelectors: strings(raw.hideSelectors, "hideSelectors"),
    blockHosts: strings(raw.blockHosts, "blockHosts"),
    readySelector: raw.readySelector,
    ignoreHTTPSErrors: raw.ignoreHTTPSErrors === true,
    fullPage: raw.fullPage !== false,
    locale: raw.locale ?? "en-US",
    timezoneId: raw.timezoneId ?? "UTC",
    expectedStatus: number(
      raw.expectedStatus,
      200,
      "expectedStatus",
      100,
      599,
      true,
    ),
    current: environment("current"),
    reference: environment("reference"),
    headed: overrides.headed === true,
    runs: number(overrides.runs ?? raw.runs, 5, "runs", 1, 100, true),
    throttle: overrides.throttle ?? raw.throttle ?? "none",
    trace: overrides.trace === true,
    interaction: raw.interaction,
  };
  if (!["none", "mobile", "desktop"].includes(settings.throttle))
    throw new Error(`throttle must be none, mobile, or desktop`);
  if (
    settings.interaction !== undefined &&
    (typeof settings.interaction !== "string" || !settings.interaction.trim())
  )
    throw new Error("interaction must be a selector string");
  if (
    settings.outputRoot === settings.baselineDir ||
    settings.outputRoot.startsWith(`${settings.baselineDir}${path.sep}`) ||
    settings.baselineDir.startsWith(`${settings.outputRoot}${path.sep}`)
  )
    throw new Error("Report output and baseline directories must be separate");
  const selected = (value) =>
    value?.split(",").map((v) => v.trim().toLowerCase());
  const ids = selected(overrides.pages);
  const groups = selected(overrides.templates);
  settings.pages = pages.filter(
    (page) =>
      (!ids || ids.includes(page.id.toLowerCase())) &&
      (!groups || groups.includes(page.template.toLowerCase())),
  );
  if (!settings.pages.length) throw new Error("No pages selected");
  for (const page of settings.pages) pageUrl(page, "current", settings);
  return settings;
}

export async function loadConfig(filename, overrides) {
  return normalizeConfig(
    JSON.parse(await fs.readFile(filename, "utf8")),
    filename,
    overrides,
  );
}
