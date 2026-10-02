import test from "node:test";
import assert from "node:assert/strict";
import { renderHtml } from "../src/report.mjs";

test("report escapes page names and errors, shows diff result, and separates review from baseline approval", () => {
  const capture = {
    url: "https://example.com",
    statusCode: 200,
    screenshotPath: "screenshots/home.png",
    error: "<script>alert(1)</script>",
  };
  const html = renderHtml({
    tenantName: "<img>",
    generatedAt: "today",
    mode: "test",
    outcome: "failed",
    maxDiffRatio: 0,
    localBase: "http://localhost",
    prodBase: "Baseline",
    clusters: [],
    pages: [
      {
        localKey: "<script>",
        prodKey: "home",
        viewport: "desktop",
        template: "Test",
        qaRole: "",
        local: capture,
        prod: capture,
        status: "different",
        diff: { diffRatio: 0.01 },
        diffPath: "diffs/home.png",
      },
    ],
  });
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(html, /1\.000%/);
  assert.match(html, /Pixel diff/);
  assert.match(html, /do not update baselines/);
});
