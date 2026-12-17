# driftcheck

Before editing, read `~/code/luis-memories/driftcheck/MEMORY.md` (cross-session notes for this project).

Standalone Node.js CLI for local visual QA and regression testing. Use Node 24+ and npm.

- Keep project-specific URLs, cookies, selectors, and tracking hosts in config files. The engine must stay site-agnostic: no defaults, examples, or tests tied to a real company, product, or internal host.
- Preserve explicit baseline creation/update. Missing, incompatible, or failed captures must never silently update baselines or pass.
- `vitals` exits 1 for a lab regression in LCP, CLS, or total blocking time. Do not retune a page to silence that result. Field INP is not measured. Compare a preview deploy with production under `--throttle=mobile`. Loopback against a public host is inconclusive and exits 0.
- Report Accept/Reject marks are browser review notes, separate from regression status.
- Run `npm run check` before handing back changes. It includes formatting, lint, unit tests, real Chromium integration tests, and report accessibility checks. CI (`.github/workflows/check.yml`) runs the same gate on every pull request.
- Husky hooks are deliberately light (pre-commit: format check + lint; pre-push: unit tests), so they do not replace `npm run check`. Agents must let them run and never bypass them; humans may use `--no-verify` for work-in-progress commits.
- Use feature branches with a short descriptive kebab-case name (for example `lighter-git-hooks`), no prefix. Never force push or bypass checks.
- Do not commit auth state, credentials, screenshots, reports, or personal project configs. The one exception is `docs/images/`, generated from the fictional demo by `npm run docs:screenshots`. Generated artifacts belong under `.driftcheck/` by default.

The README owns CLI and config documentation. Add regression tests when changing failure handling, baseline persistence, configuration, or image comparison behavior.
