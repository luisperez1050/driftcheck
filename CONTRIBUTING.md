# Contributing to driftcheck

Thanks for helping improve driftcheck. This guide covers local setup, the
checks your change needs to pass, and a few project rules.

## Setup

Requires Node.js 24 or later. Run `nvm use` to pick up `.nvmrc`.

```bash
git clone https://github.com/luisperez1050/driftcheck.git
cd driftcheck
npm ci
npm run browsers
npm link
```

`npm run browsers` downloads the Chromium build Playwright uses. `npm link`
makes the `driftcheck` command run your local checkout. You can also run
`npm run driftcheck -- <command>` from the repository.

## Checks

```bash
npm run check
```

This runs, in order:

| Step        | Command                    | What it covers                                                    |
| ----------- | -------------------------- | ----------------------------------------------------------------- |
| Formatting  | `npm run format:check`     | Prettier; fix with `npm run format`                               |
| Lint        | `npm run lint`             | ESLint                                                            |
| Unit tests  | `npm test`                 | Config parsing, baselines, pixel diffs, vitals maths, report HTML |
| Integration | `npm run test:integration` | The real CLI in Chromium against a local fixture server           |

The integration tests check changed and unchanged pixels, page size changes,
baseline creation and update protection, failed HTTP responses, masks, report
image loading, the keyboard-operable slider, saved review marks, filters, and
WCAG accessibility of the reports. They need no external site or credentials.

Run the full check before opening a pull request. GitHub Actions runs the same
check on every pull request and push to `main`.

## Git hooks

`npm ci` installs two lightweight [Husky](https://typicode.github.io/husky/)
hooks:

| Hook         | Runs                                   | Typical time |
| ------------ | -------------------------------------- | ------------ |
| `pre-commit` | `npm run format:check && npm run lint` | ~2 s         |
| `pre-push`   | `npm test` (unit tests)                | ~1 s         |

The hooks skip the Chromium tests to keep commits fast. To skip hooks for a
work-in-progress commit, use `git commit --no-verify` or set `HUSKY=0`.

## Project rules

- **Stay site-agnostic.** Project-specific URLs, cookies, selectors and
  tracking hosts belong in user config files. Don't add defaults, examples or
  tests tied to a real company, product or internal host.
- **Baselines change only on purpose.** Missing, incompatible or failed
  captures must never silently update a baseline or pass.
- **Review marks are notes.** Accept/Reject in the report never affects a
  result or a baseline.
- **Add regression tests** when changing failure handling, baseline storage,
  configuration or image comparison.
- **Don't commit generated output:** screenshots, reports, auth state or
  personal configs. They belong under `.driftcheck/`, which is ignored.
- **Branches** use a short descriptive kebab-case name, for example
  `fix-mask-geometry`.

The README documents the CLI and config; update it when you change either.
If you change how a report looks, regenerate the README screenshots with
`npm run docs:screenshots`. They come from a fictional demo site built into
the script, so they never show a real website.
