import test from "node:test";
import assert from "node:assert/strict";
import { aggregate, percentile, summarize } from "../src/vitals.mjs";
import {
  describeDelta,
  formatValue,
  rating,
  renderVitalsHtml,
} from "../src/vitals-report.mjs";

test("percentile interpolates and summarize ignores missing values", () => {
  assert.equal(percentile([], 0.5), null);
  assert.equal(percentile([10], 0.75), 10);
  assert.equal(percentile([1, 2, 3, 4], 0.5), 2.5);
  assert.equal(percentile([100, 200, 300, 400, 500], 0.75), 400);
  const stats = summarize([300, null, 100, undefined, 200, Number.NaN]);
  assert.deepEqual(stats, {
    n: 3,
    median: 200,
    p75: 250,
    mean: 200,
    min: 100,
    max: 300,
  });
  assert.equal(summarize([null, undefined]), null);
  assert.equal(summarize([0.05, 0.1]).median, 0.075);
});

test("aggregate excludes failed runs and ranks hosts and LCP elements", () => {
  const run = (lcp, hosts, error = null) => ({
    error,
    metrics: error ? null : { lcp, fcp: 500, cls: 0, tbt: 0, totalBytes: 10 },
    hosts,
    lcpUrl: error ? null : "https://a.test/hero.webp",
    lcpElement: "IMG",
  });
  const aggregated = aggregate([
    run(2000, [
      {
        hostname: "a.test",
        firstParty: true,
        requests: 2,
        bytes: 100,
        durationMs: 50,
      },
      {
        hostname: "tag.example",
        firstParty: false,
        requests: 1,
        bytes: 900,
        durationMs: 300,
      },
    ]),
    run(3000, [
      {
        hostname: "a.test",
        firstParty: true,
        requests: 2,
        bytes: 120,
        durationMs: 60,
      },
    ]),
    run(null, [], "HTTP 500"),
  ]);
  assert.equal(aggregated.successfulRuns, 2);
  assert.equal(aggregated.failedRuns, 1);
  assert.equal(aggregated.stats.lcp.median, 2500);
  assert.equal(aggregated.stats.inp, null);
  assert.equal(aggregated.hosts[0].hostname, "tag.example");
  assert.equal(aggregated.hosts[1].bytes, 110);
  assert.deepEqual(aggregated.lcpElements, [
    { label: "https://a.test/hero.webp", count: 2 },
  ]);
});

test("vitals report formats units, rates thresholds, and escapes content", () => {
  assert.equal(formatValue(null, "ms"), "n/a");
  assert.equal(formatValue(950, "ms"), "950 ms");
  assert.equal(formatValue(2512, "ms"), "2.51 s");
  assert.equal(formatValue(2048, "bytes"), "2.0 KB");
  assert.equal(formatValue(3 * 1024 * 1024, "bytes"), "3.00 MB");
  assert.equal(rating("lcp", 2400), "good");
  assert.equal(rating("lcp", 3000), "needs-improvement");
  assert.equal(rating("cls", 0.3), "poor");
  assert.equal(rating("requestCount", 50), "");
  const environment = (lcp) => ({
    url: "https://example.test/",
    runs: [
      {
        run: 1,
        statusCode: 200,
        error: null,
        metrics: {
          lcp,
          fcp: 900,
          ttfb: 200,
          cls: 0,
          tbt: 10,
          inp: null,
          totalBytes: 1,
        },
        lcpElement: "<b>",
        lcpUrl: null,
        tracePath: "",
      },
    ],
    successfulRuns: 1,
    failedRuns: 0,
    stats: { lcp: summarize([lcp]) },
    hosts: [],
    lcpElements: [{ label: "<b>", count: 1 }],
  });
  const html = renderVitalsHtml({
    tenantName: "<img>",
    generatedAt: "today",
    mode: "vitals",
    outcome: "measured",
    runs: 1,
    throttle: "none",
    localBase: "http://localhost",
    prodBase: "https://example.test",
    pages: [
      {
        id: "<script>",
        viewport: "mobile",
        template: "Pages",
        current: environment(3100),
        reference: environment(2100),
        delta: { lcp: { median: 1000, p75: 1000 } },
      },
    ],
  });
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;b&gt;/);
  assert.match(html, /metric--needs-improvement/);
  assert.match(html, /metric--worse/);
  assert.match(html, /\+1\.00 s/);
});

test("deltas inside the noise band read as no real change", () => {
  assert.deepEqual(describeDelta(-2, 244), {
    tone: "",
    word: "no real change",
  });
  assert.deepEqual(describeDelta(0, 0), { tone: "", word: "no real change" });
  assert.deepEqual(describeDelta(-51, 5160), {
    tone: "",
    word: "no real change",
  });
  assert.deepEqual(describeDelta(-449, 2520), {
    tone: "better",
    word: "faster",
  });
  assert.deepEqual(describeDelta(1000, 2100), {
    tone: "worse",
    word: "slower",
  });
  assert.deepEqual(describeDelta(null, 100), { tone: "", word: "" });
});

test("report title does not repeat Web Vitals and labels both environments", () => {
  const html = renderVitalsHtml({
    tenantName: "Acme web vitals",
    generatedAt: "today",
    mode: "vitals",
    outcome: "measured",
    runs: 1,
    throttle: "mobile",
    localBase: "https://pr-1.example.test/",
    prodBase: "https://ref.example.test/",
    pages: [],
  });
  assert.match(html, /<h1>Acme Web Vitals<\/h1>/);
  assert.match(html, /Current<\/dt><dd>https:\/\/pr-1\.example\.test\//);
  assert.match(html, /Reference<\/dt><dd>https:\/\/ref\.example\.test\//);
});
