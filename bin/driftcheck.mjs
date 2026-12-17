#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { spawn } from "node:child_process";
import { loadConfig } from "../src/config.mjs";
import { run } from "../src/runner.mjs";
import { runVitals } from "../src/vitals.mjs";
import { writeHistory } from "../src/history.mjs";
import { init } from "../src/init.mjs";
import { renderHtml } from "../src/report.mjs";
import { renderVitalsHtml } from "../src/vitals-report.mjs";

const help = `driftcheck — local visual QA and regression tests

Usage:
  driftcheck init [--config=FILE --urls-file=FILE --current-base=URL --reference-base=URL]
  driftcheck compare --config=FILE
  driftcheck baseline --config=FILE [--update]
  driftcheck test --config=FILE
  driftcheck vitals --config=FILE [--runs=N --throttle=mobile --trace]
  driftcheck history --config=FILE
  driftcheck report --summary=FILE

Vitals options:
  --runs=N              Measurements per page and environment (default 5)
  --throttle=PRESET     none (default), mobile (4x CPU, slow 4G) or desktop
  --trace               Save a Chrome performance trace per run
  history               Rebuild history.html/json from every vitals run in the output directory

Options:
  --config=FILE          Default: ./driftcheck.config.json
  --current-base=URL    Override the current URL (alias: --local-base)
  --reference-base=URL  Override the reference URL (alias: --prod-base)
  --viewports=LIST      desktop,tablet,mobile or configured presets
  --pages=LIST          Select page IDs; --templates=LIST selects groups
  --output=DIR          Report directory, relative to the config
  --baseline-dir=DIR    Baseline directory, relative to the config
  --timeout=MS          Capture timeout; --concurrency=N limits open pages
  --headed              Show Chromium
  --open                Open the generated report
  --update              Explicitly replace selected baselines (baseline only)
  --name=NAME           Project display name for init
  --urls-file=FILE      Paths or current -> reference pairs for init
  --summary=FILE        Summary JSON for report
  --help, -h            Show this help

Exit codes: 0 passed, or vitals inconclusive (loopback compared with a public host);
1 visual differences, missing or incompatible baselines, or a lab vitals
regression in LCP, CLS, or total blocking time; 2 invalid configuration,
HTTP/capture failure, or baseline save failure.
Browser Accept/Reject marks are review notes; use baseline --update to save changes.
Vitals is a lab comparison. Compare a preview deploy with production, and pass
--throttle=mobile when an agent should decide. Field INP is not measured.
`;

async function openReport(filename) {
  const command =
    process.platform === "darwin"
      ? "open"
      : process.platform === "win32"
        ? "explorer.exe"
        : "xdg-open";
  await new Promise((resolve, reject) => {
    const child = spawn(command, [filename], { stdio: "ignore" });
    child.once("error", reject);
    child.once("exit", (code) =>
      code === 0
        ? resolve()
        : reject(new Error(`Could not open report (exit ${code})`)),
    );
  });
}

async function main() {
  const stringOptions = [
    "config",
    "current-base",
    "reference-base",
    "local-base",
    "prod-base",
    "viewports",
    "pages",
    "templates",
    "output",
    "baseline-dir",
    "timeout",
    "concurrency",
    "name",
    "urls-file",
    "summary",
    "runs",
    "throttle",
  ];
  const options = Object.fromEntries(
    stringOptions.map((key) => [key, { type: "string" }]),
  );
  for (const key of ["headed", "open", "update", "trace"])
    options[key] = { type: "boolean" };
  options.help = { type: "boolean", short: "h" };
  const { values, positionals } = parseArgs({
    options,
    allowPositionals: true,
  });
  if (values.help || !positionals.length) {
    console.log(help);
    return;
  }
  if (positionals.length !== 1) throw new Error("Expected a single command");
  const [command] = positionals;
  if (
    ![
      "init",
      "compare",
      "baseline",
      "test",
      "vitals",
      "history",
      "report",
    ].includes(command)
  )
    throw new Error(`Unknown command: ${command}`);
  if (values.update && command !== "baseline")
    throw new Error("--update is only valid with baseline");
  if ((values.runs || values.throttle || values.trace) && command !== "vitals")
    throw new Error(
      "--runs, --throttle and --trace are only valid with vitals",
    );
  if (command === "init") {
    await init(values);
    return;
  }
  if (command === "report") {
    if (!values.summary) throw new Error("report requires --summary=FILE");
    const filename = path.resolve(values.summary);
    const summary = JSON.parse(await fs.readFile(filename, "utf8"));
    if (summary.version !== 1 || !Array.isArray(summary.pages))
      throw new Error("Unsupported summary file");
    const report = path.join(path.dirname(filename), "index.html");
    await fs.writeFile(
      report,
      summary.mode === "vitals"
        ? renderVitalsHtml(summary)
        : renderHtml(summary),
    );
    console.log(`Report: ${report}`);
    if (values.open) await openReport(report);
    return;
  }
  const settings = await loadConfig(
    path.resolve(values.config ?? "driftcheck.config.json"),
    values,
  );
  if (command === "history") {
    const { historyPath } = await writeHistory(settings);
    if (values.open) await openReport(historyPath);
    return;
  }
  const result =
    command === "vitals"
      ? await runVitals(settings)
      : await run(command, settings, { update: values.update });
  process.exitCode = result.exitCode;
  if (values.open) await openReport(result.reportPath);
}

main().catch((error) => {
  console.error(`driftcheck: ${error.message}`);
  process.exitCode = 2;
});
