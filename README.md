# driftcheck

A local visual QA tool for comparing websites across environments and testing
against saved screenshot baselines. Run it against any reachable HTTP(S) site;
the site can use any framework and stays in its own repository.

It also measures lab Core Web Vitals for the same pages in both environments,
so one tool covers "does it look the same?" and "is it as fast?".

The HTML report has a before/after slider, overlay opacity, viewport/group
filters, and browser-local Accept/Reject review marks. Regression results use
pixel diffs with explicit tolerances. Review marks never update a baseline or
turn a failed test into a passing test.

## Install locally

Requires Node.js 24 or later and npm. Run `nvm use` in this repo to pick up `.nvmrc`.

```bash
git clone <repository-url> driftcheck
cd driftcheck
npm ci
npm run browsers
npm link
driftcheck --help
```

`npm link` installs the command from this checkout into your current Node
installation. You can also run `node path/to/driftcheck/bin/driftcheck.mjs`
from anywhere, or `npm run driftcheck -- ...` from this repo. It is not yet published
to npm.

## Create a project config

From the website's repository, run:

```bash
driftcheck init
```

Supply the current base URL, optional reference base URL, and page paths.
The command creates `driftcheck.config.json` in the current directory and refuses
to overwrite an existing file. You can paste different current/reference paths
as `/new -> /old`, or full URL pairs.

For noninteractive setup, create `qa-pages.txt` with one page per line:

```text
/
/pricing
/new-page -> /old-page
```

```bash
driftcheck init --name="My website" --urls-file=qa-pages.txt \
  --current-base=http://localhost:3000 --reference-base=https://example.com
```

Here is a complete config to adapt to your website:

```json
{
  "name": "My website",
  "currentBase": "http://localhost:3000",
  "referenceBase": "https://example.com",
  "viewports": ["desktop", "mobile"],
  "pixelThreshold": 0.1,
  "maxDiffRatio": 0,
  "pages": [
    { "id": "home", "path": "/", "group": "Marketing" },
    { "id": "pricing", "path": "/pricing", "group": "Marketing" }
  ]
}
```

Your application must already be running if you compare against localhost.
driftcheck does not start or modify the application. A remote QA URL can be the
current environment, so no local server is needed for a remote comparison.

## Compare two environments

```bash
driftcheck compare --config=driftcheck.config.json --open
```

Override URLs or select specific pages and viewports without editing the config:

```bash
driftcheck compare --config=driftcheck.config.json \
  --current-base=https://qa.example.com --reference-base=https://example.com \
  --viewports=desktop,mobile --pages=home --concurrency=2
```

Each run writes a separate HTML report, summary JSON, screenshots, captured text,
and pixel diff images under `.driftcheck/runs/` beside the config. The printed
`index.html` opens directly in a browser; no report server is required.
Reports include supporting text similarity without suppressing campaign or
product differences.

## Test against saved baselines

Capture the approved state first:

```bash
driftcheck baseline --config=driftcheck.config.json --open
```

After changing the website, test it:

```bash
driftcheck test --config=driftcheck.config.json --open
```

Review the screenshots and pixel diffs. If the changes are intentional, update
the selected baselines explicitly:

```bash
driftcheck baseline --config=driftcheck.config.json --update --pages=home
```

The baseline command captures **the current environment**. It creates missing
entries, but refuses to replace existing entries without `--update`. A missing
baseline makes `test` fail; tests never create or update baselines automatically.
All selected captures must succeed before any baseline manifest is changed.
Partial selections preserve other baseline entries. An exclusive write lock
prevents concurrent updates from losing entries; interruption may leave
`.write.lock` in the baseline directory. Remove it only after confirming no
baseline writer is running.

Baselines are scoped to the config's project name and page ID/viewport. The
manifest records a fingerprint of capture settings, the page path, platform,
architecture, and browser version. A mismatch fails as `incompatible-baseline`.
Review and explicitly recapture when changing these settings or upgrading
Chromium. Use the same machine/runtime for stable local comparisons.
Auth state is read at capture time; its contents are not copied into the manifest.

## Measure Core Web Vitals

`vitals` loads each page several times in both environments and reports lab
metrics instead of screenshots. Every run uses a fresh Chromium context (cold
cache); environments alternate run by run so network drift affects both sides
equally.

```bash
driftcheck vitals --config=driftcheck.config.json --runs=10 --throttle=mobile --open
```

Metrics per run: TTFB, FCP, LCP (with the LCP element or image URL), CLS
(session-window method), Total Blocking Time from long tasks, INP when a page
defines an `interaction` selector to click after load, navigation timing
milestones, and a resource summary (requests and transferred bytes by type,
first- vs third-party, and per host). The report shows median and p75 across
runs for both environments and the p75 delta; `summary.json` keeps every run.

Options and config fields:

- `--runs=N` / `"runs"`: measurements per page per environment (default 5).
- `--throttle=mobile|desktop|none` / `"throttle"`: Lighthouse-style CPU and
  network throttling via Chrome DevTools Protocol. Use `mobile` (4× CPU, slow
  4G) when comparing against field data; `none` (default) measures raw speed.
- `--trace`: saves a Chrome performance trace per run under `traces/`. Open
  it in Chrome DevTools → Performance → Load profile.
- `"interaction"` (config root or per page): selector clicked after load so
  INP is recorded. Omit it and INP reports `n/a`.
- `blockHosts` applies, so run the same URL with and without tag hosts blocked
  to measure third-party cost.

Lab numbers are for relative comparison under identical conditions; they do
not reproduce real-user devices or caches. Exit code 2 means an environment
produced no successful runs; `vitals` has no pass/fail thresholds.

### Track vitals over time

Every `vitals` run also refreshes `history.json` and `history.html` at the
root of the output directory. The history page groups runs by throttle and
environment pair, charts p75 LCP, FCP, and TBT per run for both environments,
lists every run's p75 values, and shows the average of the last five runs.
Rebuild it without measuring anything, for example after deleting old runs:

```bash
driftcheck history --config=driftcheck.config.json --open
```

The output directory is local and ignored by git. Point `outputRoot` at a
shared or synced folder if the log should outlive one machine.

## Make captures repeatable

These config fields apply to every page; `readySelector`, `maskSelectors`, and
`hideSelectors` can also be set on individual page objects:

| Field               | Default | Behavior                                                                        |
| ------------------- | ------- | ------------------------------------------------------------------------------- |
| `readySelector`     | None    | Wait for a visible element that signals application readiness.                  |
| `settleMs`          | `250`   | Delay after readiness, image loading, and font loading.                         |
| `maskSelectors`     | `[]`    | Cover matching regions in magenta, preserving geometry.                         |
| `hideSelectors`     | `[]`    | Hide matching elements with `visibility: hidden`, preserving geometry.          |
| `blockHosts`        | `[]`    | Block exact domains and their subdomains. No implicit tracker blocklist.        |
| `fullPage`          | `true`  | Capture the whole document.                                                     |
| `locale`            | `en-US` | Browser locale.                                                                 |
| `timezoneId`        | `UTC`   | Browser timezone.                                                               |
| `ignoreHTTPSErrors` | `false` | Opt in for development sites with invalid certificates.                         |
| `expectedStatus`    | `200`   | Required document response status; mismatches are capture errors.               |
| `timeout`           | `90000` | Navigation, locator, and screenshot timeout in milliseconds.                    |
| `concurrency`       | `1`     | Maximum concurrent captures; current/reference pages are captured sequentially. |

Captures use Chromium, light color scheme, device scale factor 1, reduced motion,
disabled screenshot animations, and a hidden caret. Lazy images and web fonts
are loaded before capture. Set a readiness selector for sites whose asynchronous
content arrives after the load event. Media, banners, and other volatile regions
are retained unless you configure them explicitly.

`pixelThreshold` is pixelmatch's per-pixel color sensitivity in `[0, 1]`;
smaller values detect subtler changes. `maxDiffRatio` is the allowed changed-pixel
fraction in `[0, 1]`, such as `0.001` for 0.1%. The default permits zero changed
pixels after pixelmatch's antialiasing exclusion. A screenshot dimension change
always fails, including when its added area is blank.

See the underlying [Playwright screenshot API](https://playwright.dev/docs/api/class-page#page-screenshot)
and [pixelmatch comparison options](https://github.com/mapbox/pixelmatch#api).

Built-in viewports are desktop (1366×900), tablet (768×1024 with touch/mobile
emulation), and mobile (390×844 with touch/mobile emulation). Define extra named
presets with `viewportPresets`, for example:

```json
{
  "viewportPresets": {
    "wide": { "width": 1920, "height": 1080, "isMobile": false }
  },
  "viewports": ["wide"]
}
```

This fragment extends a full config with bases and pages.

## Authentication and project-specific behavior

The `current` and `reference` config objects accept `storageState` (a Playwright
auth-state file path), `headers`, and `cookies`. Paths resolve relative to the
config file. For example, add this fragment to a full config:

```json
{
  "current": { "storageState": "auth/qa.storage-state.json" },
  "reference": { "storageState": "auth/reference.storage-state.json" }
}
```

Keep credential-bearing configs and auth state out of Git. Reports contain page
screenshots and visible text; `.driftcheck/` is ignored in this repository.
Add the same ignore rules when storing configs/output in another repo.

The engine has no site-specific defaults: consent banners, trackers, cookies,
and selectors always come from your config. Starting points in `examples/`:

- [basic.json](examples/basic.json): two environments, two pages.
- [advanced.json](examples/advanced.json): hidden consent banners, masked
  dynamic regions, blocked analytics hosts, a reference-only cookie, and a page
  whose path differs between environments.
- [vitals.json](examples/vitals.json): a Core Web Vitals comparison with
  mobile throttling.

Replace the example URLs and routes with your own.

## Config field aliases

`currentBase`/`referenceBase` and `currentPath`/`referencePath` are the
documented names. The older `localBase`/`prodBase`, `tenantName`,
`localPath`/`prodPath`, `localSlug`/`prodSlug`, and `localUrl`/`prodUrl` fields,
plus the `--local-base` and `--prod-base` CLI flags, are still accepted. `group`
sets report grouping (`template` is the older name); `--templates` selects groups.
`pathPrefix` prepends a shared path to every page.

Config and output paths may be absolute, so this works from any repository:

```bash
driftcheck compare --config=/absolute/path/to/project-qa.json
```

## Results and maintenance

| Exit code | Meaning                                                                                    |
| --------- | ------------------------------------------------------------------------------------------ |
| `0`       | Comparison/test passed, or baselines were saved.                                           |
| `1`       | Pixels differ beyond tolerance, dimensions changed, or baselines are missing/incompatible. |
| `2`       | Invalid inputs, HTTP/capture errors, or baseline save failure.                             |

The HTML and JSON report are still produced when individual page captures fail.
Configuration errors or Chromium launch failures occur before a report is available.

Rebuild an existing report without revisiting the website:

```bash
driftcheck report --summary=/absolute/path/to/run/summary.json --open
```

Rebuilding expects a driftcheck version 1 summary. It replaces that run's
`index.html` and retains the screenshots and JSON.

```bash
npm run check
```

The gate runs formatting, lint, unit tests, and real Chromium integration tests
against a local fixture server. It verifies changed/unchanged pixels, dimension
changes, baseline creation/update protection, failed HTTP responses, masks,
report image loading, keyboard slider control, saved review marks, filters,
and WCAG accessibility checks for the report. No external site or credentials
are needed for the test suite.

### Git hooks and CI

`npm install` sets up two lightweight [Husky](https://typicode.github.io/husky/)
hooks so local commits stay fast:

| Hook         | Runs                                   | Typical time |
| ------------ | -------------------------------------- | ------------ |
| `pre-commit` | `npm run format:check && npm run lint` | ~2 s         |
| `pre-push`   | `npm test` (unit tests)                | ~1 s         |

Run `npm run format` to fix formatting failures. The hooks skip the Chromium
integration and accessibility tests; GitHub Actions runs the full
`npm run check` on every pull request and push to `main`, so nothing broken
merges. Run it locally first to catch failures sooner. To skip hooks for a work-in-progress commit, use
`git commit --no-verify` or set `HUSKY=0`.
