import test from "node:test";
import assert from "node:assert/strict";
import { formatSimilarity, renderHtml } from "../src/report.mjs";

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

test("text similarity renders as a whole percentage", () => {
  assert.equal(formatSimilarity(0.8918918918918919), "89%");
  assert.equal(formatSimilarity(1), "100%");
  assert.equal(formatSimilarity(0), "0%");
  assert.equal(formatSimilarity(undefined), "n/a");
  assert.equal(formatSimilarity(null), "n/a");
});

test("slider labels match the images: reference overlay on the left, current on the right", () => {
  const shot = (side) => ({
    url: `https://${side}.test/`,
    statusCode: 200,
    screenshotPath: `${side}.png`,
  });
  const html = renderHtml({
    tenantName: "Acme",
    generatedAt: "today",
    mode: "compare",
    outcome: "failed",
    maxDiffRatio: 0,
    localBase: "https://current.test/",
    prodBase: "https://reference.test/",
    clusters: [],
    pages: [
      {
        localKey: "home",
        prodKey: "home",
        template: "Pages",
        viewport: "desktop",
        status: "different",
        textSimilarity: 1,
        local: shot("current"),
        prod: shot("reference"),
        diff: { diffRatio: 0.1, diffPixels: 1, totalPixels: 10, passed: false },
      },
    ],
  });
  const labels =
    /comparison-label-row[^>]*>\s*<span>(\w+)<\/span>\s*<span>(\w+)<\/span>/.exec(
      html,
    );
  assert.deepEqual(labels?.slice(1), ["Reference", "Current"]);
  const overlay =
    /class="comparison-overlay"[^>]*>\s*<img[^>]*data-src="([^"]+)"/.exec(html);
  assert.equal(overlay?.[1], "reference.png");
});
