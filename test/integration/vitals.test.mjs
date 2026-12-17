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
import sharp from "sharp";

const cli = fileURLToPath(new URL("../../bin/driftcheck.mjs", import.meta.url));

test(
  "real Chromium: vitals measures both environments, aggregates runs, and renders an accessible report",
  { timeout: 180000 },
  async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "qa-vitals-"));
    const server = http.createServer((req, res) => {
      if (req.url.startsWith("/script.js")) {
        res.writeHead(200, { "Content-Type": "text/javascript" });
        res.end(
          "const start = performance.now(); while (performance.now() - start < 120) {}",
        );
        return;
      }
      const slow = req.url.startsWith("/slow");
      res.writeHead(slow ? 200 : 404, { "Content-Type": "text/html" });
      res.end(
        `<!doctype html><html lang="en"><head><title>Vitals fixture</title></head><body><main><h1>Fixture</h1><p>${"text ".repeat(200)}</p><button id="go">Go</button><script src="/script.js"></script></main></body></html>`,
      );
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = `http://127.0.0.1:${server.address().port}`;
    const config = path.join(dir, "qa.json");
    await fs.writeFile(
      config,
      JSON.stringify({
        name: "Vitals fixture",
        currentBase: base,
        referenceBase: base,
        viewports: ["mobile"],
        settleMs: 0,
        pages: [
          {
            id: "home",
            currentPath: "/slow",
            referencePath: "/slow-reference",
            interaction: "#go",
          },
        ],
      }),
    );
    const invoke = async (extras = []) => {
      const child = spawn(
        process.execPath,
        [cli, "vitals", `--config=${config}`, ...extras],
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
      const measured = await invoke(["--runs=2", "--trace"]);
      assert.equal(measured.code, 0, measured.output);
      const [page] = measured.summary.pages;
      assert.equal(measured.summary.mode, "vitals");
      assert.equal(page.current.successfulRuns, 2);
      assert.equal(page.current.stats.fcp.n, 2);
      assert.ok(page.current.stats.lcp.p75 > 0);
      assert.ok(page.current.stats.tbt.median >= 50, "long task recorded");
      assert.ok(page.current.stats.scriptBytes.median > 0);
      assert.equal(page.current.hosts[0].firstParty, true);
      assert.equal(typeof page.delta.lcp.p75, "number");
      for (const run of page.current.runs) {
        assert.equal(run.statusCode, 200);
        assert.match(run.tracePath, /^traces\/mobile\//);
        await fs.access(
          path.join(path.dirname(measured.report), run.tracePath),
        );
      }
      const history = JSON.parse(
        await fs.readFile(
          path.join(path.dirname(measured.report), "..", "history.json"),
          "utf8",
        ),
      );
      assert.equal(history.entries.length, 1);
      assert.equal(history.entries[0].pages[0].current.lcp.n, 2);
      const failing = await invoke([
        "--runs=1",
        `--reference-base=${base}/missing`,
      ]);
      assert.equal(failing.code, 2, failing.output);
      assert.equal(failing.summary.outcome, "error");
      assert.equal(failing.summary.pages[0].reference.successfulRuns, 0);
      assert.match(
        failing.summary.pages[0].reference.runs[0].error,
        /Expected HTTP 200/,
      );
      const rebuilt = await fs.readFile(
        path.join(path.dirname(measured.report), "..", "history.html"),
        "utf8",
      );
      assert.match(rebuilt, /2 vitals runs/);
      assert.match(rebuilt, /Average of last 5/);
      const invalid = await invoke(["--throttle=warp"]);
      assert.equal(invalid.code, 2);
      assert.match(invalid.output, /throttle must be/);
      browser = await chromium.launch();
      const context = await browser.newContext();
      const reportPage = await context.newPage();
      await reportPage.goto(pathToFileURL(measured.report).href);
      assert.match(
        await reportPage.locator("h1").innerText(),
        /Vitals fixture Web Vitals/,
      );
      await reportPage.getByText("Current runs (2 ok, 0 failed)").click();
      assert.equal((await reportPage.locator("tbody tr").count()) > 0, true);
      const axe = await new AxeBuilder({ page: reportPage })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();
      assert.deepEqual(
        axe.violations.map((violation) => ({
          id: violation.id,
          nodes: violation.nodes.map((node) => node.target),
        })),
        [],
      );
    } finally {
      await browser?.close();
      await new Promise((resolve) => server.close(resolve));
      await fs.rm(dir, { recursive: true, force: true });
    }
  },
);

test(
  "real Chromium: vitals keeps a late hero as LCP and fails a slower page",
  { timeout: 180000 },
  async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "qa-vitals-gate-"));
    const png = await sharp({
      create: {
        width: 400,
        height: 400,
        channels: 3,
        background: { r: 220, g: 30, b: 30 },
      },
    })
      .png()
      .toBuffer();
    const server = http.createServer((req, res) => {
      if (req.url.startsWith("/hero.png")) {
        res.writeHead(200, { "Content-Type": "image/png" });
        res.end(png);
        return;
      }
      if (req.url.startsWith("/script.js")) {
        res.writeHead(200, { "Content-Type": "text/javascript" });
        res.end(
          "const start = performance.now(); while (performance.now() - start < 120) {}",
        );
        return;
      }
      const late = req.url.startsWith("/late");
      const busy = req.url.startsWith("/busy");
      const fast = req.url.startsWith("/fast");
      if (!late && !busy && !fast) {
        res.writeHead(404, { "Content-Type": "text/html" });
        res.end("missing");
        return;
      }
      res.writeHead(200, { "Content-Type": "text/html" });
      if (late) {
        res.end(
          `<!doctype html><html lang="en"><head><title>Late</title></head><body><img id="hero" alt="" width="800" height="800"><h1>Early</h1><script>setTimeout(() => { document.getElementById("hero").src = "/hero.png"; }, 300);</script></body></html>`,
        );
        return;
      }
      res.end(
        `<!doctype html><html lang="en"><head><title>${busy ? "Busy" : "Fast"}</title></head><body><main><h1>${busy ? "Busy" : "Fast"}</h1><p>${"text ".repeat(80)}</p>${busy ? '<script src="/script.js"></script>' : ""}</main></body></html>`,
      );
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = `http://127.0.0.1:${server.address().port}`;
    const invoke = async (name, pages, extras = []) => {
      const config = path.join(dir, `${name}.json`);
      await fs.writeFile(
        config,
        JSON.stringify({
          name,
          currentBase: base,
          referenceBase: base,
          viewports: ["mobile"],
          settleMs: 0,
          pages,
        }),
      );
      const child = spawn(
        process.execPath,
        [cli, "vitals", `--config=${config}`, "--runs=2", ...extras],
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
      return { code, output, summary };
    };
    try {
      const late = await invoke("Late hero", [
        { id: "home", currentPath: "/late", referencePath: "/late" },
      ]);
      assert.equal(late.code, 0, late.output);
      assert.match(
        late.summary.pages[0].current.lcpElements[0].label,
        /hero\.png/,
      );
      const slower = await invoke("Slower page", [
        { id: "home", currentPath: "/busy", referencePath: "/fast" },
      ]);
      assert.equal(slower.code, 1, slower.output);
      assert.equal(slower.summary.outcome, "regression");
      assert.ok(
        slower.summary.verdict.reasons.some(
          (reason) => reason.metric === "tbt",
        ),
        slower.output,
      );
    } finally {
      await new Promise((resolve) => server.close(resolve));
      await fs.rm(dir, { recursive: true, force: true });
    }
  },
);
