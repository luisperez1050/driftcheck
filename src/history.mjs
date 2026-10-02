import fs from "node:fs/promises";
import path from "node:path";
import { atomicJson, portable } from "./paths.mjs";
import { formatValue } from "./vitals-report.mjs";
import { themeCss } from "./theme.mjs";

export const historyMetrics = [
  { key: "lcp", label: "LCP", unit: "ms", chart: true },
  { key: "fcp", label: "FCP", unit: "ms", chart: true },
  { key: "tbt", label: "TBT", unit: "ms", chart: true },
  { key: "ttfb", label: "TTFB", unit: "ms" },
  { key: "cls", label: "CLS", unit: "" },
  { key: "inp", label: "INP", unit: "ms" },
  { key: "totalBytes", label: "Bytes", unit: "bytes" },
  { key: "thirdPartyRequests", label: "3p req", unit: "" },
];

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function pick(stats) {
  return Object.fromEntries(
    historyMetrics.map(({ key }) => [
      key,
      stats?.[key]
        ? { median: stats[key].median, p75: stats[key].p75, n: stats[key].n }
        : null,
    ]),
  );
}

export function historyEntry(summary, runDir) {
  return {
    generatedAt: summary.generatedAt,
    runDir,
    runs: summary.runs,
    throttle: summary.throttle,
    localBase: summary.localBase,
    prodBase: summary.prodBase,
    outcome: summary.outcome,
    pages: summary.pages.map((page) => ({
      id: page.id,
      viewport: page.viewport,
      current: pick(page.current.stats),
      reference: pick(page.reference.stats),
    })),
  };
}

export async function collectHistory(outputRoot) {
  let directories = [];
  try {
    directories = (await fs.readdir(outputRoot, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const entries = [];
  for (const name of directories) {
    const file = path.join(outputRoot, name, "summary.json");
    let summary;
    try {
      summary = JSON.parse(await fs.readFile(file, "utf8"));
    } catch (_error) {
      continue;
    }
    if (summary.version !== 1 || summary.mode !== "vitals") continue;
    entries.push(historyEntry(summary, portable(name)));
  }
  entries.sort((left, right) =>
    left.generatedAt.localeCompare(right.generatedAt),
  );
  return entries;
}

export function seriesKey(entry) {
  return `${entry.throttle} · ${entry.localBase} vs ${entry.prodBase}`;
}

export function rollingAverage(values, window) {
  const numbers = values
    .filter((value) => typeof value === "number")
    .slice(-window);
  if (!numbers.length) return null;
  const mean = numbers.reduce((sum, value) => sum + value, 0) / numbers.length;
  return Number(mean.toFixed(mean < 10 ? 4 : 0));
}

function chart(points, unit) {
  const width = 640;
  const height = 160;
  const pad = { top: 10, right: 12, bottom: 24, left: 56 };
  const values = points.flatMap((point) =>
    [point.current, point.reference].filter((v) => typeof v === "number"),
  );
  if (!values.length) return "";
  const max = Math.max(...values) * 1.1 || 1;
  const x = (index) =>
    points.length === 1
      ? width / 2
      : pad.left +
        (index * (width - pad.left - pad.right)) / (points.length - 1);
  const y = (value) =>
    height - pad.bottom - (value / max) * (height - pad.top - pad.bottom);
  const line = (field) =>
    points
      .map((point, index) =>
        typeof point[field] === "number"
          ? `${index === 0 || typeof points[index - 1][field] !== "number" ? "M" : "L"}${x(index).toFixed(1)},${y(point[field]).toFixed(1)}`
          : "",
      )
      .join(" ");
  const dots = (field, tone) =>
    points
      .map((point, index) =>
        typeof point[field] === "number"
          ? `<circle cx="${x(index).toFixed(1)}" cy="${y(point[field]).toFixed(1)}" r="3.5" class="${tone}"><title>${escapeHtml(point.label)}: ${escapeHtml(formatValue(point[field], unit))}</title></circle>`
          : "",
      )
      .join("");
  const ticks = [0, 0.5, 1]
    .map((fraction) => {
      const value = max * fraction;
      return `<text x="${pad.left - 8}" y="${(y(value) + 4).toFixed(1)}" text-anchor="end" class="tick">${escapeHtml(formatValue(Math.round(value * 1000) / 1000, unit))}</text><line x1="${pad.left}" x2="${width - pad.right}" y1="${y(value).toFixed(1)}" y2="${y(value).toFixed(1)}" class="grid"/>`;
    })
    .join("");
  return `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Trend of p75 values across runs" class="trend">
    ${ticks}
    <path d="${line("reference")}" class="line line--reference"/>
    <path d="${line("current")}" class="line line--current"/>
    ${dots("reference", "dot dot--reference")}
    ${dots("current", "dot dot--current")}
    <text x="${pad.left}" y="${height - 6}" class="tick">${escapeHtml(points[0].label)}</text>
    <text x="${width - pad.right}" y="${height - 6}" text-anchor="end" class="tick">${escapeHtml(points.at(-1).label)}</text>
  </svg>`;
}

export function renderHistoryHtml(
  entries,
  { name = "Driftcheck", window = 5 } = {},
) {
  const groups = new Map();
  for (const entry of entries)
    for (const page of entry.pages) {
      const key = `${page.id}\u0000${page.viewport}\u0000${seriesKey(entry)}`;
      const group = groups.get(key) ?? {
        id: page.id,
        viewport: page.viewport,
        series: seriesKey(entry),
        rows: [],
      };
      group.rows.push({ entry, page });
      groups.set(key, group);
    }
  const sections = [...groups.values()]
    .sort((left, right) =>
      `${left.id} ${left.viewport} ${left.series}`.localeCompare(
        `${right.id} ${right.viewport} ${right.series}`,
      ),
    )
    .map((group) => {
      const label = (entry) => entry.generatedAt.slice(0, 16).replace("T", " ");
      const charts = historyMetrics
        .filter((metric) => metric.chart)
        .map((metric) => {
          const points = group.rows.map(({ entry, page }) => ({
            label: label(entry),
            current: page.current[metric.key]?.p75 ?? null,
            reference: page.reference[metric.key]?.p75 ?? null,
          }));
          const svg = chart(points, metric.unit);
          return svg
            ? `<figure><figcaption>${escapeHtml(metric.label)} p75 · <span class="legend legend--current">current</span> <span class="legend legend--reference">reference</span></figcaption>${svg}</figure>`
            : "";
        })
        .join("");
      const header = historyMetrics
        .map(
          ({ label }) =>
            `<th scope="col">${escapeHtml(label)} cur</th><th scope="col">${escapeHtml(label)} ref</th>`,
        )
        .join("");
      const rows = group.rows
        .map(
          ({ entry, page }) => `<tr>
            <th scope="row"><a href="${escapeHtml(`${entry.runDir}/index.html`)}">${escapeHtml(label(entry))}</a><br><small>${escapeHtml(entry.runs)} run${entry.runs === 1 ? "" : "s"}</small></th>
            ${historyMetrics
              .map(
                ({ key, unit }) =>
                  `<td>${escapeHtml(formatValue(page.current[key]?.p75 ?? null, unit))}</td><td>${escapeHtml(formatValue(page.reference[key]?.p75 ?? null, unit))}</td>`,
              )
              .join("")}
          </tr>`,
        )
        .join("");
      const averages = historyMetrics
        .map(({ key, unit }) => {
          const current = rollingAverage(
            group.rows.map(({ page }) => page.current[key]?.p75 ?? null),
            window,
          );
          const reference = rollingAverage(
            group.rows.map(({ page }) => page.reference[key]?.p75 ?? null),
            window,
          );
          return `<td>${escapeHtml(formatValue(current, unit))}</td><td>${escapeHtml(formatValue(reference, unit))}</td>`;
        })
        .join("");
      return `<section class="history-card">
        <h3>${escapeHtml(group.id)} · ${escapeHtml(group.viewport)}</h3>
        <p class="notes">${escapeHtml(group.series)} · ${group.rows.length} run${group.rows.length === 1 ? "" : "s"}</p>
        <div class="charts">${charts}</div>
        <div class="table-wrap">
          <table>
            <caption class="sr-only">p75 per run for ${escapeHtml(group.id)} on ${escapeHtml(group.viewport)}</caption>
            <thead><tr><th scope="col">Run</th>${header}</tr></thead>
            <tbody>${rows}<tr class="average"><th scope="row">Average of last ${window}</th>${averages}</tr></tbody>
          </table>
        </div>
      </section>`;
    })
    .join("");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(name)} Web Vitals history</title>
  <style>${themeCss}
    .history-card { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; margin-top: 20px; padding: 16px; }
    .charts { display: grid; gap: 16px; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); margin: 12px 0; }
    figure { margin: 0; }
    figcaption { color: var(--muted); font-size: 12px; font-weight: 700; margin-bottom: 4px; text-transform: uppercase; }
    .legend::before { border-radius: 999px; content: ""; display: inline-block; height: 8px; margin: 0 4px 0 8px; width: 8px; }
    .legend--current::before { background: var(--pink); }
    .legend--reference::before { background: var(--cyan); }
    .trend { background: var(--bg); border: 1px solid var(--line); border-radius: 6px; width: 100%; }
    .grid { stroke: var(--line); stroke-width: 1; }
    .tick { fill: var(--muted); font-size: 11px; }
    .line { fill: none; stroke-width: 2; }
    .line--current { stroke: var(--pink); }
    .line--reference { stroke: var(--cyan); stroke-dasharray: 4 3; }
    .dot--current { fill: var(--pink); }
    .dot--reference { fill: var(--cyan); }
    th, td { font-size: 13px; padding: 8px 10px; white-space: nowrap; }
    thead th { font-size: 11px; }
    .average th, .average td { background: var(--panel2); color: var(--cyan); font-weight: 700; }
    .notes { margin: 6px 0 0; }
  </style>
</head>
<body>
  <div class="page-shell">
    <header class="hero">
      <h1>${escapeHtml(name)} Web Vitals history</h1>
      <p>${entries.length} vitals run${entries.length === 1 ? "" : "s"} · each row is one <code>vitals</code> run; values are p75 across that run's samples. Runs are grouped by throttle and environment pair so averages compare like with like.</p>
    </header>
    ${sections || '<p class="notes">No vitals runs found yet. Run <code>driftcheck vitals</code> first.</p>'}
  </div>
</body>
</html>`;
}

export async function writeHistory(settings, { log = console.log } = {}) {
  const entries = await collectHistory(settings.outputRoot);
  await fs.mkdir(settings.outputRoot, { recursive: true });
  await atomicJson(path.join(settings.outputRoot, "history.json"), {
    version: 1,
    generatedAt: new Date().toISOString(),
    tenantName: settings.name,
    entries,
  });
  const historyPath = path.join(settings.outputRoot, "history.html");
  await fs.writeFile(
    historyPath,
    renderHistoryHtml(entries, { name: settings.name }),
  );
  log(`History: ${historyPath}`);
  return { entries, historyPath };
}
