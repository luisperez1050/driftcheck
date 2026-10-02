// Regenerates the README screenshots in docs/images/ from a fictional demo
// site, so the images never show a real company's pages.
// Usage: npm run docs:screenshots
import http from "node:http";
import { once } from "node:events";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cli = path.join(root, "bin", "driftcheck.mjs");
const outDir = path.join(root, "docs", "images");

// Two versions of the same page: the current one changes the call-to-action
// colour, a price, and adds a badge, so the diff has something to show.
function demoPage(version) {
  const current = version === "current";
  const accent = current ? "#0f766e" : "#4338ca";
  const plans = [
    ["Starter", "$9", "For personal projects"],
    ["Team", current ? "$24" : "$29", "For growing teams"],
    ["Business", "$79", "For organisations"],
  ];
  const cards = plans
    .map(
      ([name, price, blurb], index) => `<article class="plan">
        ${current && index === 1 ? '<span class="badge">Most popular</span>' : ""}
        <h3>${name}</h3><p class="price">${price}<small>/mo</small></p><p>${blurb}</p>
        <a class="button" href="#">Choose ${name}</a>
      </article>`,
    )
    .join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Acme — Plans</title>
  <link rel="stylesheet" href="/styles.css">
  <style>
    body { margin: 0; font: 16px/1.5 system-ui, sans-serif; color: #1f2937; background: #f8fafc; }
    header { align-items: center; background: #fff; border-bottom: 1px solid #e5e7eb; display: flex; justify-content: space-between; padding: 18px 48px; }
    header strong { font-size: 22px; }
    nav a { color: #4b5563; margin-left: 24px; text-decoration: none; }
    .hero { padding: 64px 48px 32px; text-align: center; }
    .hero h1 { font-size: 44px; margin: 0 0 12px; }
    .hero p { color: #4b5563; font-size: 19px; margin: 0 auto 28px; max-width: 560px; }
    .button { background: ${accent}; border-radius: 8px; color: #fff; display: inline-block; font-weight: 600; padding: 12px 22px; text-decoration: none; }
    .plans { display: grid; gap: 24px; grid-template-columns: repeat(3, 1fr); margin: 0 auto; max-width: 1040px; padding: 24px 48px 72px; }
    .plan { background: #fff; border: 1px solid #e5e7eb; border-radius: 12px; padding: 28px; position: relative; }
    .plan h3 { margin: 0; }
    .price { font-size: 36px; font-weight: 700; margin: 8px 0; }
    .price small { color: #6b7280; font-size: 16px; font-weight: 400; }
    .badge { background: #fef3c7; border-radius: 999px; color: #92400e; font-size: 13px; font-weight: 600; padding: 4px 10px; position: absolute; right: 20px; top: 20px; }
  </style></head><body>
  <header><strong>Acme</strong><nav><a href="#">Product</a><a href="#">Plans</a><a href="#">Docs</a><a href="#">Sign in</a></nav></header>
  <section class="hero"><h1>Plans that grow with you</h1>
    <p>Simple pricing for every stage. Start free and upgrade when you need more.</p>
    <a class="button" href="#">Start free trial</a></section>
  <section class="plans">${cards}</section>
  </body></html>`;
}

// Simulated server timings so the vitals demo looks like a real site: the
// current version serves its render-blocking stylesheet faster, so it paints
// sooner than the reference.
const timings = {
  current: { document: 120, stylesheet: 180 },
  reference: { document: 140, stylesheet: 520 },
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function serve(version, port) {
  const server = http.createServer(async (req, res) => {
    if (req.url === "/styles.css") {
      await sleep(timings[version].stylesheet);
      res.writeHead(200, { "content-type": "text/css" });
      res.end("/* demo stylesheet */");
      return;
    }
    await sleep(timings[version].document);
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(demoPage(version));
  });
  // Fixed ports keep the URLs in the screenshots readable; fall back to any
  // free port if one is taken.
  server.listen(port, "localhost");
  try {
    await once(server, "listening");
  } catch {
    server.listen(0, "localhost");
    await once(server, "listening");
  }
  return { server, base: `http://localhost:${server.address().port}` };
}

function run(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, ...args], { cwd: root });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    child.on("error", reject);
    child.on("close", () => {
      const report = /Report: (.+index\.html)/.exec(output)?.[1];
      if (!report) reject(new Error(`No report produced:\n${output}`));
      else resolve(report);
    });
  });
}

const work = await fs.mkdtemp(path.join(os.tmpdir(), "driftcheck-docs-"));
const current = await serve("current", 4100);
const reference = await serve("reference", 4200);
const browser = await chromium.launch();
try {
  const config = path.join(work, "driftcheck.config.json");
  await fs.writeFile(
    config,
    JSON.stringify({
      name: "Acme",
      currentBase: current.base,
      referenceBase: reference.base,
      viewports: ["desktop"],
      outputRoot: "runs",
      runs: 5,
      throttle: "mobile",
      pages: [{ id: "plans", path: "/", group: "Marketing" }],
    }),
  );

  await fs.mkdir(outDir, { recursive: true });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
    deviceScaleFactor: 2,
  });

  const compareReport = await run(["compare", `--config=${config}`]);
  await page.goto(`file://${compareReport}`);
  const canvas = page.locator(".comparison-canvas").first();
  await canvas.scrollIntoViewIfNeeded();
  await page.waitForFunction(() =>
    [...document.querySelectorAll(".comparison-image")].every(
      (image) => image.complete && image.naturalWidth > 0,
    ),
  );
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: path.join(outDir, "compare-report.png") });

  const vitalsReport = await run(["vitals", `--config=${config}`]);
  await page.goto(`file://${vitalsReport}`);
  await page.screenshot({ path: path.join(outDir, "vitals-report.png") });

  console.log(`Screenshots written to ${path.relative(root, outDir)}/`);
} finally {
  await browser.close();
  current.server.close();
  reference.server.close();
  await fs.rm(work, { recursive: true, force: true });
}
