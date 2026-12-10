import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { normalizeConfig, pageUrl } from "../src/config.mjs";
import { init, pagesFromLines } from "../src/init.mjs";

const raw = {
  name: "Test",
  currentBase: "http://localhost:3000",
  referenceBase: "https://example.com",
  pages: ["/"],
};

test("paths resolve relative to the config, independent of invocation directory", () => {
  const config = normalizeConfig(raw, "/tmp/site/qa.json");
  assert.equal(config.outputRoot, "/tmp/site/.driftcheck/runs");
  assert.equal(
    pageUrl(config.pages[0], "current", config),
    "http://localhost:3000/",
  );
  assert.equal(
    pageUrl(config.pages[0], "reference", config),
    "https://example.com/",
  );
});

test("legacy local/prod field names and CLI aliases preserve different reference paths", () => {
  const config = normalizeConfig(
    {
      tenantName: "Old",
      localBase: "http://localhost:3000",
      prodBase: "https://example.com",
      pathPrefix: "/campaigns",
      pages: [{ localSlug: "new", prodSlug: "old", template: "PM" }],
    },
    "/tmp/old.json",
    { "local-base": "http://localhost:4000", templates: "pm" },
  );
  assert.equal(
    pageUrl(config.pages[0], "current", config),
    "http://localhost:4000/campaigns/new",
  );
  assert.equal(
    pageUrl(config.pages[0], "reference", config),
    "https://example.com/campaigns/old",
  );
});

test("full URLs work without base URLs", () => {
  const config = normalizeConfig(
    {
      pages: [
        {
          id: "home",
          currentUrl: "https://example.com/a",
          referenceUrl: "https://example.org/b",
        },
      ],
    },
    "/tmp/qa.json",
  );
  assert.equal(
    pageUrl(config.pages[0], "reference", config),
    "https://example.org/b",
  );
});

test("invalid thresholds, duplicates, empty selection and unsafe URLs are rejected", () => {
  for (const patch of [
    { maxDiffRatio: -1 },
    { pixelThreshold: 2 },
    { concurrency: 0 },
    { timeout: "no" },
    { pages: ["/", "/"] },
    { viewports: ["../oops"] },
    { viewports: [] },
    { maskSelectors: "div" },
    { currentBase: "file:///tmp" },
    { currentBase: "https://user:password@example.com" },
  ])
    assert.throws(() => normalizeConfig({ ...raw, ...patch }, "/tmp/qa.json"));
  assert.throws(
    () => normalizeConfig(raw, "/tmp/qa.json", { pages: "absent" }),
    /No pages/,
  );
  assert.throws(
    () =>
      normalizeConfig(
        { ...raw, outputRoot: "data", baselineDir: "data/baselines" },
        "/tmp/qa.json",
      ),
    /separate/,
  );
});

test("URL list initialization supports path pairs and explicit URLs", () => {
  const pages = pagesFromLines(
    "# comment\n/\n/new -> /old\nhttps://example.com/a -> https://example.org/b\n",
  );
  assert.equal(pages.length, 3);
  assert.equal(pages[1].referencePath, "/old");
  assert.equal(pages[2].currentUrl, "https://example.com/a");
});

test("init writes desktop, tablet and mobile into a new config", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "driftcheck-init-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await fs.writeFile(path.join(dir, "pages.txt"), "/\n");
  const filename = await init(
    { "urls-file": "pages.txt", "current-base": "https://example.com" },
    dir,
  );
  const config = JSON.parse(await fs.readFile(filename, "utf8"));
  assert.deepEqual(config.viewports, ["desktop", "tablet", "mobile"]);
});
