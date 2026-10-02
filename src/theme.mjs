// Shared report theme: deep indigo surfaces with muted accents, system fonts,
// no network fetches.
// Semantic tokens: --current / --reference identify the two environments in
// every report; --good / --warn / --bad carry ratings and regressions.
// --pink / --cyan / --pink-soft are legacy aliases kept for older selectors.
export const themeCss = `
    :root {
      color-scheme: dark;
      --bg: #0d0221; --panel: #160b33; --panel2: #1f1147; --line: #3b2a73;
      --ink: #e4e7eb; --muted: #9aa3ae;
      --current: #8ab4f8; --current-tint: rgba(138, 180, 248, 0.07);
      --reference: #b4bac3;
      --good: #7cc89f; --warn: #d9b46c; --bad: #e58c8c;
      --pink: var(--current); --cyan: var(--reference); --pink-soft: var(--bad);
      --sans: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      --mono: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
      --heading: var(--sans);
    }
    * { box-sizing: border-box; }
    body { background: var(--bg); color: var(--ink); font-family: var(--sans); font-size: 14px; line-height: 1.5; margin: 0; }
    a { color: var(--current); }
    .page-shell { margin: 0 auto; max-width: 1440px; padding: 28px; }
    .hero { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 20px 24px; }
    .hero h1 { color: var(--ink); font-size: 24px; font-weight: 650; line-height: 1.2; margin: 0 0 8px; }
    .hero p { color: var(--muted); margin: 0 0 4px; }
    .hero strong { color: var(--ink); }
    .hero-envs { display: grid; gap: 2px 12px; grid-template-columns: max-content 1fr; margin: 12px 0 0; }
    .hero-envs dt { font-weight: 650; }
    .hero-envs dd { color: var(--muted); font-family: var(--mono); margin: 0; overflow-wrap: anywhere; }
    .hero-envs .env--current { color: var(--current); }
    .hero-envs .env--reference { color: var(--reference); }
    .hero .capture-error { margin-top: 12px; }
    h2 { color: var(--ink); font-size: 18px; font-weight: 650; margin: 28px 0 8px; }
    h3 { color: var(--ink); font-size: 16px; font-weight: 650; margin: 0; }
    .pill { background: var(--panel2); border: 1px solid var(--line); border-radius: 999px; color: var(--muted); font-size: 12px; font-weight: 600; padding: 3px 10px; white-space: nowrap; }
    .table-wrap { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; overflow: auto; }
    table { border-collapse: collapse; width: 100%; }
    th, td { border-top: 1px solid var(--line); padding: 10px 12px; text-align: left; vertical-align: top; }
    thead th { background: var(--panel2); color: var(--muted); font-size: 12px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; }
    tbody th { font-weight: 600; }
    .metric, .status-link { border-radius: 4px; color: var(--ink); display: inline-block; font-family: var(--mono); font-variant-numeric: tabular-nums; font-weight: 600; padding: 2px 8px; }
    .status-link { background: var(--panel2); border: 1px solid var(--line); font-family: var(--sans); }
    .metric--good, .metric--better { background: rgba(124, 200, 159, 0.12); color: var(--good); }
    .metric--needs-improvement { background: rgba(217, 180, 108, 0.12); color: var(--warn); }
    .metric--poor, .metric--worse { background: rgba(229, 140, 140, 0.12); color: var(--bad); }
    details { margin-top: 12px; }
    summary { color: var(--current); cursor: pointer; font-weight: 600; }
    code, pre { background: var(--panel2); border-radius: 4px; color: var(--ink); font-family: var(--mono); padding: 2px 4px; }
    pre { margin: 4px 0 0; overflow: auto; padding: 12px; white-space: pre-wrap; }
    small, .notes { color: var(--muted); }
    .notes { margin: 12px 0 0; }
    .capture-error { background: var(--panel2); border: 1px solid var(--bad); border-radius: 8px; color: var(--bad); padding: 16px; }
    .capture-error pre { background: transparent; color: var(--bad); margin: 8px 0 0; padding: 0; }
    .sr-only { clip: rect(0 0 0 0); clip-path: inset(50%); height: 1px; overflow: hidden; position: absolute; white-space: nowrap; width: 1px; }
    @media (max-width: 900px) { .page-shell { padding: 16px; } .hero h1 { font-size: 20px; } th, td { padding: 8px; } }
`;
