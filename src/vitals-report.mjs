import { metricDefinitions, thresholds } from "./vitals.mjs";
import { themeCss } from "./theme.mjs";

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function formatValue(value, unit) {
  if (value === null || value === undefined) return "n/a";
  if (unit === "bytes") {
    if (value >= 1024 * 1024) return `${(value / 1024 / 1024).toFixed(2)} MB`;
    if (value >= 1024) return `${(value / 1024).toFixed(1)} KB`;
    return `${value} B`;
  }
  if (unit === "ms") {
    return value >= 1000 ? `${(value / 1000).toFixed(2)} s` : `${value} ms`;
  }
  return String(value);
}

export function rating(key, value) {
  const bounds = thresholds[key];
  if (!bounds || value === null || value === undefined) return "";
  if (value <= bounds[0]) return "good";
  if (value <= bounds[1]) return "needs-improvement";
  return "poor";
}

// Changes smaller than this share of the reference value read as noise.
const NOISE_RATIO = 0.02;

const ratingLabels = {
  good: "good",
  "needs-improvement": "needs improvement",
  poor: "poor",
};

function formatDelta(delta, unit) {
  if (delta === null || delta === undefined) return "n/a";
  const sign = delta > 0 ? "+" : delta < 0 ? "−" : "";
  return `${sign}${formatValue(Math.abs(delta), unit)}`;
}

function hostOf(url) {
  try {
    return new URL(url).host;
  } catch {
    return String(url ?? "");
  }
}

function reportTitle(tenantName) {
  const name = String(tenantName ?? "Driftcheck")
    .replace(/\s*web vitals\s*$/i, "")
    .trim();
  return `${name || "Driftcheck"} Web Vitals`;
}

function cell(stats, field, key, unit, className) {
  const value = stats?.[field] ?? null;
  const tone = rating(key, value);
  const label = tone
    ? `<span class="sr-only"> (${ratingLabels[tone]})</span>`
    : "";
  return `<td class="${className}"><span class="metric${tone ? ` metric--${tone}` : ""}">${escapeHtml(formatValue(value, unit))}</span>${label}</td>`;
}

export function describeDelta(value, referenceValue) {
  if (value === null || value === undefined) return { tone: "", word: "" };
  const noise = Math.abs(referenceValue ?? 0) * NOISE_RATIO;
  if (value === 0 || Math.abs(value) < noise) {
    return { tone: "", word: "no real change" };
  }
  return value < 0
    ? { tone: "better", word: "faster" }
    : { tone: "worse", word: "slower" };
}

function deltaCell(delta, referenceStats, unit) {
  const value = delta?.p75 ?? null;
  const referenceValue = referenceStats?.p75 ?? null;
  const { tone, word } = describeDelta(value, referenceValue);
  const percent =
    value !== null && value !== 0 && referenceValue
      ? ` (${value > 0 ? "+" : "−"}${Math.abs((value / referenceValue) * 100).toFixed(0)}%)`
      : "";
  const detail = word
    ? `<span class="delta-word">${escapeHtml(word)}${escapeHtml(percent)}</span>`
    : "";
  return `<td class="col-delta"><span class="metric${tone ? ` metric--${tone}` : ""}">${escapeHtml(formatDelta(value, unit))}</span>${detail}</td>`;
}

function runTable(environment, label) {
  const rows = environment.runs
    .map((run) => {
      const m = run.metrics ?? {};
      return `<tr>
        <td>${run.run}</td>
        <td>${escapeHtml(run.statusCode ?? "ERR")}</td>
        ${["ttfb", "fcp", "lcp"].map((key) => `<td>${escapeHtml(formatValue(m[key], "ms"))}</td>`).join("")}
        <td>${escapeHtml(m.cls ?? "n/a")}</td>
        <td>${escapeHtml(formatValue(m.tbt, "ms"))}</td>
        <td>${escapeHtml(formatValue(m.inp, "ms"))}</td>
        <td>${escapeHtml(formatValue(m.totalBytes, "bytes"))}</td>
        <td>${run.lcpUrl ? `<code>${escapeHtml(run.lcpUrl.split("/").pop())}</code>` : escapeHtml(run.lcpElement ?? "n/a")}</td>
        <td>${run.tracePath ? `<a href="${escapeHtml(run.tracePath)}">trace</a>` : ""}${run.error ? `<pre>${escapeHtml(run.error)}</pre>` : ""}</td>
      </tr>`;
    })
    .join("");
  return `<details>
    <summary>${escapeHtml(label)} runs (${environment.successfulRuns} ok, ${environment.failedRuns} failed)</summary>
    <div class="table-wrap">
      <table>
        <caption class="sr-only">Per-run metrics for ${escapeHtml(label)}</caption>
        <thead><tr><th scope="col">Run</th><th scope="col">HTTP</th><th scope="col">TTFB</th><th scope="col">FCP</th><th scope="col">LCP</th><th scope="col">CLS</th><th scope="col">TBT</th><th scope="col">Interaction</th><th scope="col">Bytes</th><th scope="col">LCP element</th><th scope="col">Notes</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  </details>`;
}

function hostTable(environment, label) {
  const rows = environment.hosts
    .slice(0, 15)
    .map(
      (host) => `<tr>
        <td><code>${escapeHtml(host.hostname)}</code></td>
        <td>${host.firstParty ? "first" : "third"}</td>
        <td>${escapeHtml(host.requests)}</td>
        <td>${escapeHtml(formatValue(host.bytes, "bytes"))}</td>
        <td>${escapeHtml(formatValue(host.durationMs, "ms"))}</td>
      </tr>`,
    )
    .join("");
  return `<details>
    <summary>${escapeHtml(label)} hosts by transfer size (median per run)</summary>
    <div class="table-wrap">
      <table>
        <caption class="sr-only">Hosts for ${escapeHtml(label)}</caption>
        <thead><tr><th scope="col">Host</th><th scope="col">Party</th><th scope="col">Requests</th><th scope="col">Bytes</th><th scope="col">Total duration</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="5">No resource entries</td></tr>'}</tbody>
      </table>
    </div>
  </details>`;
}

function verdictNote(summary) {
  const verdict = summary.verdict;
  if (!verdict || verdict.status === "ok" || verdict.status === "error")
    return "";
  const unit = (metric) => (metric === "cls" ? "" : "ms");
  const lines = verdict.reasons.map((reason) => {
    if (!reason.metric) return reason.detail;
    const page = summary.pages.find(
      (item) => item.id === reason.page && item.viewport === reason.viewport,
    );
    const script = page?.delta?.scriptBytes?.p75;
    const growth =
      typeof script === "number" && script >= 10 * 1024
        ? `; script ${formatValue(script, "bytes")} more`
        : "";
    return `${reason.page} · ${reason.viewport} ${reason.metric.toUpperCase()} p75 ${formatValue(reason.currentP75, unit(reason.metric))} vs ${formatValue(reason.referenceP75, unit(reason.metric))} (${reason.detail})${growth}`;
  });
  return `<p class="notes">${escapeHtml(lines.join(". "))}.</p>`;
}

export function renderVitalsHtml(summary) {
  const sections = summary.pages
    .map((page) => {
      const rows = metricDefinitions
        .map(
          ({ key, label, unit }) => `<tr>
            <th scope="row">${escapeHtml(label)}</th>
            ${cell(page.current.stats[key], "median", key, unit, "col-current")}
            ${cell(page.current.stats[key], "p75", key, unit, "col-current")}
            ${cell(page.reference.stats[key], "median", key, unit, "col-reference col-group-start")}
            ${cell(page.reference.stats[key], "p75", key, unit, "col-reference")}
            ${deltaCell(page.delta[key], page.reference.stats[key], unit)}
          </tr>`,
        )
        .join("");
      const lcp = (environment) =>
        environment.lcpElements
          .map((item) => `${escapeHtml(item.label)} ×${item.count}`)
          .join(", ") || "n/a";
      return `<section class="vitals-card">
        <div class="vitals-header">
          <div>
            <h3>${escapeHtml(page.id)} · ${escapeHtml(page.viewport)}</h3>
            <ul class="env-legend">
              <li class="env env--current"><span class="env-name">Current</span> <a href="${escapeHtml(page.current.url)}" rel="noopener noreferrer" target="_blank">${escapeHtml(hostOf(page.current.url))}</a></li>
              <li class="env env--reference"><span class="env-name">Reference</span> <a href="${escapeHtml(page.reference.url)}" rel="noopener noreferrer" target="_blank">${escapeHtml(hostOf(page.reference.url))}</a></li>
            </ul>
          </div>
          <span class="pill">runs ok: ${escapeHtml(page.current.successfulRuns)} current · ${escapeHtml(page.reference.successfulRuns)} reference</span>
        </div>
        <div class="table-wrap">
          <table class="vitals-table">
            <caption class="sr-only">Metrics for ${escapeHtml(page.id)} on ${escapeHtml(page.viewport)}: current (${escapeHtml(hostOf(page.current.url))}) compared with reference (${escapeHtml(hostOf(page.reference.url))})</caption>
            <thead>
              <tr>
                <th scope="col" rowspan="2">Metric</th>
                <th scope="colgroup" colspan="2" class="col-current group-head">Current <small>${escapeHtml(hostOf(page.current.url))}</small></th>
                <th scope="colgroup" colspan="2" class="col-reference col-group-start group-head">Reference <small>${escapeHtml(hostOf(page.reference.url))}</small></th>
                <th scope="col" rowspan="2" class="col-delta">Change at p75<small>current − reference</small></th>
              </tr>
              <tr>
                <th scope="col" class="col-current">Median</th>
                <th scope="col" class="col-current">p75</th>
                <th scope="col" class="col-reference col-group-start">Median</th>
                <th scope="col" class="col-reference">p75</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
        <p class="notes">LCP element — current: ${lcp(page.current)}; reference: ${lcp(page.reference)}</p>
        ${runTable(page.current, "Current")}
        ${runTable(page.reference, "Reference")}
        ${hostTable(page.current, "Current")}
        ${hostTable(page.reference, "Reference")}
      </section>`;
    })
    .join("");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(reportTitle(summary.tenantName))}</title>
  <style>${themeCss}
    .vitals-card { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; margin-top: 20px; padding: 16px; }
    .vitals-header { align-items: flex-start; display: flex; gap: 16px; justify-content: space-between; margin-bottom: 12px; }
    .env-legend { display: flex; flex-wrap: wrap; gap: 6px 20px; list-style: none; margin: 6px 0 0; padding: 0; }
    .env { align-items: center; display: flex; gap: 8px; }
    .env::before { border-radius: 2px; content: ""; display: inline-block; height: 10px; width: 10px; }
    .env--current::before { background: var(--current); }
    .env--reference::before { background: var(--reference); }
    .env-name { font-weight: 650; }
    .env--current .env-name { color: var(--current); }
    .env--reference .env-name { color: var(--reference); }
    .env a { color: var(--muted); font-family: var(--mono); font-size: 13px; }
    .vitals-table thead .group-head { font-size: 13px; letter-spacing: 0.02em; }
    .vitals-table thead small { color: var(--muted); display: block; font-family: var(--mono); font-size: 11px; font-weight: 400; letter-spacing: 0; text-transform: none; }
    .vitals-table thead .col-current.group-head { border-top: 2px solid var(--current); color: var(--current); }
    .vitals-table thead .col-reference.group-head { border-top: 2px solid var(--reference); color: var(--reference); }
    .vitals-table .col-current { background: var(--current-tint); }
    .vitals-table thead .col-current { background: linear-gradient(var(--current-tint), var(--current-tint)), var(--panel2); }
    .vitals-table .col-group-start { border-left: 1px solid var(--line); }
    .vitals-table .col-delta { border-left: 2px solid var(--line); }
    .delta-word { color: var(--muted); display: block; font-size: 12px; margin-top: 2px; }
    .rating-legend { display: flex; flex-wrap: wrap; gap: 8px; list-style: none; margin: 8px 0 0; padding: 0; }
    @media (max-width: 900px) { .vitals-header { flex-direction: column; } }
  </style>
</head>
<body>
  <div class="page-shell">
    <header class="hero">
      <h1>${escapeHtml(reportTitle(summary.tenantName))}</h1>
      <p><strong>${escapeHtml(summary.mode)}: ${escapeHtml(summary.outcome)}</strong> · ${escapeHtml(summary.runs)} runs per environment · throttle: ${escapeHtml(summary.throttle)} · generated ${escapeHtml(summary.generatedAt)}</p>
      <dl class="hero-envs">
        <dt class="env--current">Current</dt><dd>${escapeHtml(summary.localBase)}</dd>
        <dt class="env--reference">Reference</dt><dd>${escapeHtml(summary.prodBase)}</dd>
      </dl>
    </header>
    <h2>Lab measurements</h2>
    <p class="notes">Median is the typical run; p75 is what field tools score. Each run uses a fresh browser context (cold cache). "Change at p75" is current minus reference: negative means current is faster. Changes under ${NOISE_RATIO * 100}% of the reference are treated as noise. The run fails when LCP, CLS, or total blocking time clears its floor and crosses a worse band or moves by 10% or more.</p>
    ${verdictNote(summary)}
    ${summary.throttle === "none" ? `<p class="notes">Unthrottled lab numbers are noisy. Rerun with <code>--throttle=mobile</code> when an agent should decide.</p>` : ""}
    <ul class="rating-legend" aria-label="Rating colours (Google Core Web Vitals thresholds)">
      <li><span class="metric metric--good">good</span></li>
      <li><span class="metric metric--needs-improvement">needs improvement</span></li>
      <li><span class="metric metric--poor">poor</span></li>
    </ul>
    ${sections}
  </div>
</body>
</html>`;
}
