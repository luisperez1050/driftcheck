import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  collectHistory,
  historyEntry,
  renderHistoryHtml,
  rollingAverage,
} from "../src/history.mjs";

const summary = (generatedAt, lcp, extra = {}) => ({
  version: 1,
  mode: "vitals",
  generatedAt,
  tenantName: "Fixture",
  localBase: "http://localhost",
  prodBase: "https://example.test",
  runs: 3,
  throttle: "mobile",
  outcome: "measured",
  pages: [
    {
      id: "home",
      viewport: "mobile",
      current: { stats: { lcp: { median: lcp, p75: lcp + 100, n: 3 } } },
      reference: { stats: { lcp: { median: 2000, p75: 2100, n: 3 } } },
    },
  ],
  ...extra,
});

test("rollingAverage uses the last N numeric values", () => {
  assert.equal(rollingAverage([], 5), null);
  assert.equal(rollingAverage([null, 100, undefined, 300], 5), 200);
  assert.equal(rollingAverage([1000, 100, 300], 2), 200);
  assert.equal(rollingAverage([0.1, 0.3], 5), 0.2);
});

test("collectHistory reads vitals summaries in time order and skips other runs", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "qa-history-"));
  try {
    const write = async (name, value) => {
      await fs.mkdir(path.join(root, name));
      await fs.writeFile(
        path.join(root, name, "summary.json"),
        JSON.stringify(value),
      );
    };
    await write("b", summary("2026-10-02T00:00:00.000Z", 2500));
    await write("a", summary("2026-10-01T00:00:00.000Z", 3000));
    await write("c", { version: 1, mode: "compare", pages: [] });
    await fs.mkdir(path.join(root, "empty"));
    const entries = await collectHistory(root);
    assert.deepEqual(
      entries.map((entry) => entry.runDir),
      ["a", "b"],
    );
    assert.equal(entries[0].pages[0].current.lcp.p75, 3100);
    assert.equal(entries[0].pages[0].current.inp, null);
    assert.deepEqual(await collectHistory(path.join(root, "missing")), []);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("history report groups by environment pair, charts trends, and escapes", () => {
  const entries = [
    historyEntry(summary("2026-10-01T10:00:00.000Z", 3000), "run-1"),
    historyEntry(summary("2026-10-02T10:00:00.000Z", 2600), "run-2"),
    historyEntry(
      summary("2026-10-03T10:00:00.000Z", 1000, { throttle: "none" }),
      "run-3",
    ),
  ];
  const html = renderHistoryHtml(entries, { name: "<Fixture>", window: 2 });
  assert.match(html, /&lt;Fixture&gt; Web Vitals history/);
  assert.match(html, /3 vitals runs/);
  assert.equal((html.match(/class="history-card"/g) ?? []).length, 2);
  assert.match(html, /Average of last 2/);
  assert.match(html, /2\.90 s/); // mean of 3100 and 2700 p75 in the mobile series
  assert.match(html, /<svg[^>]*class="trend"/);
  assert.match(html, /href="run-2\/index\.html"/);
  assert.match(renderHistoryHtml([]), /No vitals runs found yet/);
});
