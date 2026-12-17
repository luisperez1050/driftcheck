# driftcheck

Local visual regression and Core Web Vitals comparison for any website,
powered by Playwright.

Point driftcheck at two versions of a site, for example your local build and
production, and it answers two questions in one HTML report:

- **Does it still look the same?** Full-page screenshots of every page and
  viewport, pixel-diffed, with a before/after slider.
- **Is it still as fast?** Lab Core Web Vitals (LCP, FCP, CLS, TBT, TTFB)
  measured over repeated runs, with medians, p75 and the change between them.

![Visual comparison report: a before/after slider over two versions of a demo page](docs/images/compare-report.png)

![Web Vitals report: current and reference medians and p75, with the change between them](docs/images/vitals-report.png)

<sub>Screenshots use a fictional demo site. Regenerate them with
`npm run docs:screenshots`.</sub>

## Why driftcheck

- **No tests to write.** List your pages in a config file; driftcheck does the
  rest. It works with any site and framework, because it only needs URLs.
- **Compare live environments.** Check a pull request preview against
  production, or localhost against staging, without saving screenshots first.
- **Looks and speed together.** The same pages, viewports and settings for
  visual diffs and performance, instead of two separate tools.
- **Runs on your machine.** Reports are plain HTML files; no account, service
  or report server.

## Quick start

Requires Node.js 24 or later.

```bash
npm install --save-dev github:luisperez1050/driftcheck
npx playwright install chromium
npx driftcheck init
npx driftcheck compare --open
```

`init` asks for the two base URLs and the page paths to check, then writes
`driftcheck.config.json` with the desktop, tablet and mobile presets selected.
`compare` captures every page at those sizes in both environments and opens
the report. If one side is `localhost`, start your app first:
driftcheck never starts or changes your application.

## Installation options

Use whichever fits how you work:

| Option                  | Command                                                  | Best for                                      |
| ----------------------- | -------------------------------------------------------- | --------------------------------------------- |
| Project dev dependency  | `npm install --save-dev github:luisperez1050/driftcheck` | Pinning a version per project; run with `npx` |
| One-off run, no install | `npx github:luisperez1050/driftcheck compare`            | Trying it out                                 |
| Clone and link globally | `git clone`, then `npm ci && npm link` (see below)       | Using one copy everywhere, or hacking on it   |

Every option also needs Chromium once per machine:
`npx playwright install chromium`.

To clone and link:

```bash
git clone https://github.com/luisperez1050/driftcheck.git
cd driftcheck
npm ci
npm run browsers
npm link
driftcheck --help
```

`npm link` puts the `driftcheck` command on your path, pointing at this
checkout. Commands below are written as `driftcheck …`; with a project
install, prefix them with `npx`.

## Key ideas

**Current and reference.** Every comparison has two sides. **Current** is the
version you are checking, such as your branch running on localhost or a
preview deploy. **Reference** is what you compare it against, such as
production. Reports always show current in blue and reference in grey.

**Two ways to check for visual changes:**

| Mode                | Commands                | Compares current against      | Use when                                         |
| ------------------- | ----------------------- | ----------------------------- | ------------------------------------------------ |
| Environment compare | `compare`               | Another live site, right now  | You have a second environment to compare against |
| Baseline test       | `baseline`, then `test` | Screenshots you saved earlier | You want to catch changes over time, or in CI    |

Performance measurement (`vitals`) always compares two live environments.

## Configuration

`driftcheck init` creates a starter config. A complete minimal config:

```json
{
  "name": "My website",
  "currentBase": "http://localhost:3000",
  "referenceBase": "https://example.com",
  "viewports": ["desktop", "tablet", "mobile"],
  "pages": [
    { "id": "home", "path": "/", "group": "Marketing" },
    { "id": "pricing", "path": "/pricing", "group": "Marketing" }
  ]
}
```

Commands read `./driftcheck.config.json` by default; pass `--config=FILE` to
use another file. Config and output paths may be absolute, so a config can
live outside the website's repository.

If a page lives at a different path in each environment, set `currentPath`
and `referencePath` instead of `path`.

To create a config without prompts, list pages in a text file, one per line,
using `/new -> /old` where the paths differ:

```text
/
/pricing
/plans -> /pricing-old
```

```bash
driftcheck init --name="My website" --urls-file=pages.txt \
  --current-base=http://localhost:3000 --reference-base=https://example.com
```

More starting points in [`examples/`](examples/):

- [basic.json](examples/basic.json): two environments, two pages.
- [advanced.json](examples/advanced.json): hidden consent banners, masked
  dynamic regions, blocked analytics hosts, a reference-only cookie, and a page
  whose path differs between environments.
- [vitals.json](examples/vitals.json): a Core Web Vitals comparison with
  mobile throttling.

## Compare two environments

```bash
driftcheck compare --open
```

Override URLs or narrow the run without editing the config:

```bash
driftcheck compare \
  --current-base=https://preview.example.com --reference-base=https://example.com \
  --viewports=mobile --pages=home --concurrency=2
```

Each run writes its own folder under `.driftcheck/runs/`, next to the config:
the HTML report, a `summary.json`, screenshots, captured page text and pixel
diff images. Open the printed `index.html` directly in a browser.

Mobile and tablet previews show captures at their actual width and scroll
within the comparison. Select **Expand comparison** for a larger view. Close
it or press Escape to return to the same comparison.

In the report you can drag the before/after slider, change overlay opacity,
filter by viewport and group, and mark each page Accept or Reject. Review marks
are notes saved in your browser; they never change a result or a baseline.

## Test against saved baselines

Save screenshots of the approved state, check later changes against them, and
update them on purpose when a change is intended:

```bash
driftcheck baseline --open
driftcheck test --open
driftcheck baseline --update --pages=home
```

How baselines behave:

- `baseline` captures the **current** environment. It adds missing entries but
  never replaces existing ones without `--update`.
- `test` never creates or updates baselines. A missing baseline is a failure.
- A baseline is only written when every selected capture succeeds, and
  updating some pages keeps the others.

**Baselines depend on the machine.** Fonts and anti-aliasing render
differently on macOS, Linux and Windows, so a baseline saved on one operating
system will not match captures from another. driftcheck records the platform,
architecture, browser version and capture settings with each baseline, and
reports a mismatch as `incompatible-baseline` instead of a misleading diff.
Save and test baselines on the same kind of machine, for example always in CI
or always inside the same Docker image, and recapture after upgrading
Chromium.

If a baseline update is interrupted, a `.write.lock` file may be left in the
baseline folder. Delete it once you are sure no other driftcheck process is
running.

## Measure Core Web Vitals

`vitals` loads each page several times in both environments and compares lab
performance instead of screenshots:

```bash
driftcheck vitals --runs=10 --throttle=mobile --open
```

Every run uses a fresh browser (cold cache), and the two environments take
turns run by run, so network changes affect both sides equally. The report
shows the median and p75 for each side, and the p75 change marked faster,
slower, or within noise.

Measured per run: TTFB, FCP, LCP (and the LCP element or image), CLS, total
blocking time, navigation timings, and requests and bytes by type, first- vs
third-party, and host. LCP is frozen after the page is ready, including lazy
images, and before any scripted click. Set `"interaction"` to a selector to
click after that, at the config root or per page. The click is reported as
**Scripted interaction**. It is not field INP. Total blocking time is the lab
stand-in for interactivity.

`vitals` exits `1` when LCP, CLS, or total blocking time at p75 is worse than
the reference by at least a floor (100ms, 0.05, or 50ms) and it also crosses
into a worse band or moves by 10% or more. A smaller move is noise. Exit `0`
means measured and within noise. Exit `2` means a side produced no successful
run.

Compare a preview deploy with production. If one side is localhost and the
other is a public host, the run is **inconclusive** and exits `0`: timing
between those origins does not say whether the branch got slower. Use
`compare` or `test` for a visual check on localhost. Pass `--throttle=mobile`
when an agent should decide. Unthrottled numbers stay available, and the
report says they are noisy.

```bash
npx driftcheck vitals --throttle=mobile --runs=5 \
  --current-base=https://preview.example.com \
  --reference-base=https://example.com \
  --pages=pricing
```

| Option                             | Config field | Default | Meaning                                                                                     |
| ---------------------------------- | ------------ | ------- | ------------------------------------------------------------------------------------------- |
| `--runs=N`                         | `runs`       | `5`     | Measurements per page per environment.                                                      |
| `--throttle=mobile\|desktop\|none` | `throttle`   | `none`  | CPU and network throttling. `mobile` (4× CPU, slow 4G) is closest to real-user mobile data. |
| `--trace`                          | —            | off     | Save a Chrome performance trace per run under `traces/`, for Chrome DevTools → Performance. |

Lab numbers are for comparing two versions under the same conditions; they do
not reproduce real users' devices. To measure third-party cost, run the same
URL with and without analytics hosts in `blockHosts`.

For a fair comparison, both sides should be built and configured the same
way. A preview deploy compared against production may differ in more than
your change, for example in build mode or analytics setup. Check the bytes
and hosts tables in the report first.

### Track vitals over time

Every `vitals` run also updates `history.html` in the output folder. It charts
p75 LCP, FCP and TBT across runs for each environment pair and shows the
average of the last five runs. To rebuild it without measuring:

```bash
driftcheck history --open
```

## Configuration reference

### Making captures repeatable

These fields apply to every page. `readySelector`, `maskSelectors` and
`hideSelectors` can also be set per page.

| Field               | Default | Behavior                                                                        |
| ------------------- | ------- | ------------------------------------------------------------------------------- |
| `readySelector`     | None    | Wait for a visible element that signals the page is ready.                      |
| `settleMs`          | `250`   | Extra delay after readiness, images and fonts have loaded.                      |
| `maskSelectors`     | `[]`    | Cover matching regions in magenta, keeping the layout.                          |
| `hideSelectors`     | `[]`    | Hide matching elements with `visibility: hidden`, keeping the layout.           |
| `blockHosts`        | `[]`    | Block these domains and their subdomains. Nothing is blocked by default.        |
| `fullPage`          | `true`  | Capture the whole page, not just the viewport.                                  |
| `locale`            | `en-US` | Browser locale.                                                                 |
| `timezoneId`        | `UTC`   | Browser timezone.                                                               |
| `ignoreHTTPSErrors` | `false` | Allow sites with invalid certificates, such as local development servers.       |
| `expectedStatus`    | `200`   | Required HTTP status; anything else is a capture error.                         |
| `timeout`           | `90000` | Navigation, wait and screenshot timeout in milliseconds.                        |
| `concurrency`       | `1`     | Pages captured at once; the two environments are always captured one at a time. |

Captures use Chromium with a light color scheme, device scale factor 1,
reduced motion, no animations and a hidden caret. Lazy images and web fonts
load before each capture. If content arrives after the page load event, set
`readySelector` or increase `settleMs`. Rotating banners, videos and live data
stay visible unless you hide or mask them.

### Diff sensitivity

- `pixelThreshold` (0 to 1, default `0.1`): how different a pixel's color must
  be to count as changed. Lower values catch subtler changes.
- `maxDiffRatio` (0 to 1, default `0`): the share of changed pixels allowed
  before a page fails, such as `0.001` for 0.1%.

A change in page height or width always fails. See the
[pixelmatch options](https://github.com/mapbox/pixelmatch#api) and the
[Playwright screenshot API](https://playwright.dev/docs/api/class-page#page-screenshot)
for the underlying behavior.

### Viewports

Built in: `desktop` (1366×900), `tablet` (768×1024, touch) and `mobile`
(390×844, touch). Add your own with `viewportPresets`:

```json
{
  "viewportPresets": {
    "wide": { "width": 1920, "height": 1080, "isMobile": false }
  },
  "viewports": ["wide", "mobile"]
}
```

### Authentication, headers and cookies

The `current` and `reference` objects accept `storageState` (a Playwright
saved-login file), `headers` and `cookies`. Paths resolve relative to the
config file:

```json
{
  "current": { "storageState": "auth/current.storage-state.json" },
  "reference": { "storageState": "auth/reference.storage-state.json" }
}
```

Keep auth files and any config containing credentials out of Git. Reports
contain screenshots and page text, so add `.driftcheck/` to your
`.gitignore`.

driftcheck has no site-specific defaults: consent banners, trackers, cookies
and selectors only come from your config.

## Using in CI

Every command exits with a code your pipeline can act on:

| Exit code | Meaning                                                                                                                                          |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `0`       | No visual changes beyond tolerance, baselines saved, or vitals within noise. Inconclusive vitals (loopback against a public host) also exit `0`. |
| `1`       | Visual changes, a page size change, a missing or incompatible baseline, or a lab vitals regression in LCP, CLS, or total blocking time.          |
| `2`       | Invalid config or input, an HTTP or capture error, or a failed baseline save.                                                                    |

Reports are still written when individual pages fail, so upload the
`.driftcheck/runs/` folder as a build artifact to review failures.

Example: test a pull request preview against saved baselines in GitHub Actions.

```yaml
- run: npm ci
- run: npx playwright install --with-deps chromium
- run: npx driftcheck test --current-base=${{ env.PREVIEW_URL }}
- if: always()
  uses: actions/upload-artifact@v4
  with:
    name: driftcheck-report
    path: .driftcheck/runs/
```

## Rebuilding a report

Regenerate a run's `index.html` from its saved data without visiting the site
again, for example after upgrading driftcheck:

```bash
driftcheck report --summary=.driftcheck/runs/<run>/summary.json --open
```

## Contributing

Bug reports and pull requests are welcome. See
[CONTRIBUTING.md](CONTRIBUTING.md) for setup, tests and the checks that run
on every pull request.

## License

[MIT](LICENSE)
