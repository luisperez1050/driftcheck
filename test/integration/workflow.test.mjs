import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";

const cli = fileURLToPath(new URL("../../bin/driftcheck.mjs", import.meta.url));

test(
  "real Chromium: compare, baseline lifecycle, failures, report controls and accessibility",
  { timeout: 180000 },
  async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "qa-workflow-"));
    let color = "#2244aa";
    let height = 220;
    let currentStatus = 200;
    const server = http.createServer((req, res) => {
      const reference = req.url.startsWith("/reference");
      res.writeHead(reference ? 200 : currentStatus, {
        "Content-Type": "text/html",
      });
      res.end(
        `<!doctype html><html lang="en"><head><title>QA fixture</title><style>body{margin:0;font:16px Arial}main{padding:24px}.card{background:${reference ? "#2244aa" : color};width:300px;height:${reference ? 220 : height}px;color:white}.volatile{background:red;width:100px;height:50px;overflow:hidden}.tall{height:3000px}</style></head><body><main><h1>Fixture</h1><div class="card">Visual card</div><div class="volatile">${Date.now()}</div><div class="tall"></div></main></body></html>`,
      );
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = `http://127.0.0.1:${server.address().port}`;
    const config = path.join(dir, "qa.json");
    const raw = {
      name: "Integration fixture",
      currentBase: base,
      referenceBase: base,
      viewports: ["desktop", "mobile"],
      settleMs: 0,
      maskSelectors: [".volatile"],
      pages: [
        { id: "home", currentPath: "/current", referencePath: "/reference" },
      ],
    };
    await fs.writeFile(config, JSON.stringify(raw));
    const invoke = async (command, extras = []) => {
      const child = spawn(
        process.execPath,
        [cli, command, `--config=${config}`, ...extras],
        { cwd: dir, stdio: ["ignore", "pipe", "pipe"] },
      );
      let output = "";
      child.stdout.on("data", (value) => {
        output += value;
      });
      child.stderr.on("data", (value) => {
        output += value;
      });
      const [code] = await once(child, "exit");
      const report = output.match(/Report: (.+)/)?.[1];
      const summary = report
        ? JSON.parse(
            await fs.readFile(
              path.join(path.dirname(report), "summary.json"),
              "utf8",
            ),
          )
        : null;
      return { code, output, report, summary };
    };
    let browser;
    try {
      const missing = await invoke("test");
      assert.equal(missing.code, 1, missing.output);
      assert.equal(missing.summary.pages[0].status, "missing-baseline");
      const comparison = await invoke("compare");
      assert.equal(comparison.code, 0, comparison.output);
      assert.equal(comparison.summary.pages.length, 2);
      assert.equal(comparison.summary.pages[0].diff.diffPixels, 0);
      const baseline = await invoke("baseline");
      assert.equal(baseline.code, 0, baseline.output);
      const manifestDir = path.join(dir, ".driftcheck", "baselines");
      const [project] = await fs.readdir(manifestDir);
      const manifestFile = path.join(manifestDir, project, "manifest.json");
      const original = await fs.readFile(manifestFile, "utf8");
      const unchanged = await invoke("test");
      assert.equal(unchanged.code, 0, unchanged.output);
      color = "#bb2244";
      const changed = await invoke("test");
      assert.equal(changed.code, 1, changed.output);
      assert.equal(changed.summary.pages[0].status, "different");
      assert.ok(changed.summary.pages[0].diff.diffPixels > 0);
      assert.equal(await fs.readFile(manifestFile, "utf8"), original);
      const overwrite = await invoke("baseline");
      assert.equal(overwrite.code, 2, overwrite.output);
      assert.equal(await fs.readFile(manifestFile, "utf8"), original);
      const update = await invoke("baseline", ["--update"]);
      assert.equal(update.code, 0, update.output);
      assert.equal((await invoke("test")).code, 0);
      const updated = await fs.readFile(manifestFile, "utf8");
      currentStatus = 403;
      const blocked = await invoke("baseline", ["--update"]);
      assert.equal(blocked.code, 2, blocked.output);
      assert.equal(await fs.readFile(manifestFile, "utf8"), updated);
      const blockedCompare = await invoke("compare");
      assert.equal(blockedCompare.code, 2, blockedCompare.output);
      assert.equal(blockedCompare.summary.pages[0].status, "capture-error");
      currentStatus = 200;
      color = "#2244aa";
      height = 1200;
      const resized = await invoke("compare");
      assert.equal(resized.code, 1, resized.output);
      assert.equal(resized.summary.pages[0].diff.dimensionMismatch, true);
      await fs.writeFile(config, JSON.stringify({ ...raw, fullPage: false }));
      const incompatible = await invoke("test");
      assert.equal(incompatible.code, 1, incompatible.output);
      assert.equal(
        incompatible.summary.pages[0].status,
        "incompatible-baseline",
      );
      assert.equal((await invoke("test", ["--update"])).code, 2);
      browser = await chromium.launch();
      const context = await browser.newContext({
        viewport: { width: 1440, height: 1000 },
      });
      const page = await context.newPage();
      await page.goto(pathToFileURL(changed.report).href);
      const canvas = page.locator(".comparison-canvas").first();
      await canvas.scrollIntoViewIfNeeded();
      await page.waitForFunction(
        () => document.querySelector(".comparison-image")?.naturalWidth > 0,
      );
      for (const comparison of await page.locator(".comparison-canvas").all()) {
        await comparison.scrollIntoViewIfNeeded();
      }
      await page.waitForFunction(() =>
        [...document.querySelectorAll("img")].every(
          (image) => image.complete && image.naturalWidth > 0,
        ),
      );
      assert.equal(
        await page
          .locator("img")
          .evaluateAll((images) =>
            images.every((image) => image.complete && image.naturalWidth > 0),
          ),
        true,
      );
      const slider = page
        .getByRole("slider", {
          name: "Drag to compare current and reference screenshots for home",
        })
        .first();
      await slider.focus();
      await slider.press("ArrowRight");
      assert.equal(await slider.getAttribute("aria-valuenow"), "52");
      const mobile = page.locator('.compare-row[data-viewport="mobile"]');
      const mobileCanvas = mobile.locator(".comparison-canvas");
      const inline = await mobileCanvas.boundingBox();
      const naturalWidth = await mobile
        .locator(".comparison-image")
        .first()
        .evaluate((image) => image.naturalWidth);
      // A tall full-page capture shows at its own width, not squeezed to fit the window height.
      assert.ok(
        Math.abs(inline.width - naturalWidth) <= 1,
        `${inline.width} vs ${naturalWidth}`,
      );
      const shell = await mobile.locator(".comparison-shell").boundingBox();
      assert.ok(inline.height > shell.height);
      assert.ok(shell.height < page.viewportSize().height);

      const expand = mobile.getByRole("button", { name: "Expand comparison" });
      await expand.click();
      const dialog = page.getByRole("dialog", { name: "home · mobile" });
      const expanded = await dialog.locator(".comparison-canvas").boundingBox();
      assert.ok(expanded.width > inline.width);
      const modalSlider = dialog.getByRole("slider", {
        name: /Drag to compare/,
      });
      await modalSlider.press("Home");
      await page.keyboard.press("Escape");
      await mobileCanvas.waitFor();
      assert.equal(
        await expand.evaluate((button) => document.activeElement === button),
        true,
      );
      assert.equal(
        await mobile
          .locator(".comparison-divider")
          .getAttribute("aria-valuenow"),
        "0",
      );
      assert.deepEqual(
        await mobileCanvas
          .boundingBox()
          .then(({ width, height }) => [width, height]),
        [inline.width, inline.height],
      );
      await page
        .getByRole("button", { name: "Accept", exact: true })
        .first()
        .click();
      assert.equal(await page.locator("#acceptedCount").innerText(), "1");
      assert.equal(await fs.readFile(manifestFile, "utf8"), updated);
      await page.reload();
      assert.equal(await page.locator("#acceptedCount").innerText(), "1");
      await page.locator("#reviewFilter").selectOption("pending");
      assert.equal(await page.locator("#visibleCount").innerText(), "1");
      await page.getByRole("button", { name: "Reset filters" }).click();
      await page.locator("#viewportFilter").selectOption("mobile");
      assert.equal(await page.locator("#visibleCount").innerText(), "1");
      await page.getByRole("button", { name: "Reset filters" }).click();
      const axe = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();
      assert.deepEqual(
        axe.violations.map((violation) => ({
          id: violation.id,
          nodes: violation.nodes.map((node) => node.target),
        })),
        [],
      );
      // Save a persistent preview separately; fixture test data is otherwise disposable.
      if (process.env.DRIFTCHECK_PREVIEW) {
        await fs.mkdir(process.env.DRIFTCHECK_PREVIEW, { recursive: true });
        await fs.cp(
          path.dirname(changed.report),
          path.join(process.env.DRIFTCHECK_PREVIEW, "demo"),
          { recursive: true },
        );
        await page.screenshot({
          path: path.join(process.env.DRIFTCHECK_PREVIEW, "report.png"),
          fullPage: false,
        });
      }
    } finally {
      await browser?.close();
      await new Promise((resolve) => server.close(resolve));
      await fs.rm(dir, { recursive: true, force: true });
    }
  },
);
