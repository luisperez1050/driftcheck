import { themeCss } from "./theme.mjs";
function unique(values) {
  return [...new Set(values.filter(Boolean).map(String))].sort((left, right) =>
    left.localeCompare(right),
  );
}

// Text similarity is a 0–1 ratio; show it as a whole percentage.
export function formatSimilarity(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "n/a";
  return `${Math.round(value * 100)}%`;
}

function statusLink(label, captureResult) {
  const status = captureResult.statusCode ?? "ERR";
  if (!captureResult.url) {
    return `<span class="status-link" title="HTTP ${escapeAttr(status)}">${escapeHtml(label)} (${escapeHtml(status)})</span>`;
  }

  return `<a class="status-link" href="${escapeAttr(captureResult.url)}" target="_blank" rel="noopener noreferrer" title="HTTP ${escapeAttr(status)}">${escapeHtml(label)} (${escapeHtml(status)})</a>`;
}

export function renderHtml(summary) {
  const templateOptions = unique(summary.pages.map((result) => result.template))
    .map(
      (template) =>
        `<option value="${escapeAttr(String(template).toLowerCase())}">${escapeHtml(template)}</option>`,
    )
    .join("");
  const viewportOptions = unique(summary.pages.map((result) => result.viewport))
    .map(
      (viewport) =>
        `<option value="${escapeAttr(String(viewport).toLowerCase())}">${escapeHtml(viewport)}</option>`,
    )
    .join("");
  const rows = summary.pages
    .map((result) => {
      const localShot = result.local.screenshotPath;
      const prodShot = result.prod.screenshotPath;
      const pageId = `${result.viewport}:${result.template}:${result.localKey}`;
      const errorDetails = unique([
        result.error,
        result.local.error,
        result.prod.error,
      ]).join("\n");
      const localStatus = statusLink("Current", result.local);
      const prodStatus = statusLink("Reference", result.prod);
      const comparisonBody =
        localShot && prodShot
          ? `
              <div class="comparison-slot">
                <div class="comparison-viewer">
                  <div class="comparison-toolbar">
                    <label>
                      <span>Opacity</span>
                      <input class="comparison-opacity" type="range" min="0" max="100" value="100" aria-label="Set reference overlay opacity for ${escapeAttr(result.localKey)}">
                    </label>
                  </div>
                  <div class="comparison-frame">
                    <div class="comparison-label-row" aria-hidden="true">
                      <span>Reference</span>
                      <span>Current</span>
                    </div>
                    <div class="comparison-shell">
                      <div class="comparison-canvas" aria-busy="true">
                        <img class="comparison-image" data-src="${escapeAttr(localShot)}" alt="Current ${escapeAttr(result.localKey)}" draggable="false" loading="lazy" decoding="async">
                        <div class="comparison-overlay">
                          <img class="comparison-image" data-src="${escapeAttr(prodShot)}" alt="Reference ${escapeAttr(result.prodKey)}" draggable="false" loading="lazy" decoding="async">
                        </div>
                        <div class="comparison-divider" role="slider" tabindex="0" aria-label="Drag to compare current and reference screenshots for ${escapeAttr(result.localKey)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="50"></div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            `
          : `
              <div class="capture-error">
                <strong>Comparison capture failed.</strong>
                <pre>${escapeHtml(errorDetails || "No error details available.")}</pre>
              </div>
            `;
      return `
        <tr class="summary-row" data-page-row data-page-id="${escapeAttr(pageId)}" data-template="${escapeAttr(String(result.template).toLowerCase())}" data-viewport="${escapeAttr(String(result.viewport).toLowerCase())}" data-review-state="pending">
          <td>
            <strong>${escapeHtml(result.localKey)}</strong><br>
            <small>${escapeHtml(result.qaRole)}${result.aliasOf ? ` of ${escapeHtml(result.aliasOf)}` : ""}</small>
            <div class="review-actions" aria-label="Review ${escapeAttr(result.localKey)}">
              <button type="button" class="review-button review-button--accept" data-review-action="accepted">Accept</button>
              <button type="button" class="review-button review-button--reject" data-review-action="rejected">Reject</button>
              <button type="button" class="review-button review-button--reset" data-review-action="pending">Reset</button>
            </div>
          </td>
          <td>${escapeHtml(result.viewport)}</td>
          <td>${escapeHtml(result.template)}</td>
          <td>${localStatus}</td>
          <td>${prodStatus}</td>
          <td><span class="metric">${escapeHtml(formatSimilarity(result.textSimilarity))}</span></td>
          <td><span class="metric">${result.diff ? escapeHtml((result.diff.diffRatio * 100).toFixed(3) + "%") : "n/a"}</span></td>
          <td>${escapeHtml(result.status)}${errorDetails ? `<pre>${escapeHtml(errorDetails)}</pre>` : ""}${result.diff?.dimensionMismatch ? "<br>Dimensions changed" : ""}</td>
        </tr>
        <tr class="compare-row" data-page-row data-page-id="${escapeAttr(pageId)}" data-template="${escapeAttr(String(result.template).toLowerCase())}" data-viewport="${escapeAttr(String(result.viewport).toLowerCase())}" data-review-state="pending">
          <td colspan="8">
            <div class="comparison">
              <div class="comparison-header">
                <div>
                  <h3>${escapeHtml(result.localKey)}</h3>
                  <p>${escapeHtml(result.prodKey)} reference</p>
                </div>
                <div class="comparison-links">
                  ${localShot && prodShot ? `<button type="button" class="expand-comparison" aria-haspopup="dialog">Expand comparison</button>` : ""}
                  ${localShot ? `<a href="${escapeAttr(localShot)}" target="_blank" rel="noopener noreferrer">Current screenshot</a>` : ""}
                  ${result.diffPath ? `<a href="${escapeAttr(result.diffPath)}" target="_blank" rel="noopener noreferrer">Pixel diff</a>` : ""}
                  ${prodShot ? `<a href="${escapeAttr(prodShot)}" target="_blank" rel="noopener noreferrer">Reference screenshot</a>` : ""}
                </div>
              </div>
              ${comparisonBody}
            </div>
          </td>
        </tr>
      `;
    })
    .join("");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(summary.tenantName ?? "Driftcheck")} Visual Comparison</title>
  <style>${themeCss}
    .cluster-grid { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); }
    .cluster-card { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 16px; }
    .cluster-card p { color: var(--muted); margin: 10px 0 0; }
    .cluster-card__header { align-items: center; display: flex; gap: 12px; justify-content: space-between; }
    .report-controls { align-items: end; background: var(--panel); border: 1px solid var(--line); border-radius: 8px; display: grid; gap: 12px; grid-template-columns: repeat(3, minmax(150px, 210px)) auto 1fr; margin-bottom: 12px; padding: 14px; }
    .report-controls label { display: grid; gap: 5px; min-width: 0; }
    .report-controls label span { color: var(--muted); font-size: 11px; font-weight: 800; letter-spacing: .04em; text-transform: uppercase; }
    .report-controls select, .report-controls button { background: var(--bg); border: 1px solid var(--line); border-radius: 999px; color: var(--ink); font: inherit; min-height: 38px; padding: 8px 14px; }
    .report-controls select { appearance: none; -webkit-appearance: none; background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8'%3E%3Cpath d='M1 1.5l5 5 5-5' fill='none' stroke='%239aa3ae' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E"); background-position: right 16px center; background-repeat: no-repeat; background-size: 12px 8px; cursor: pointer; min-width: 0; padding-right: 42px; width: 100%; }
    .report-controls select:focus-visible { outline: 2px solid var(--current); outline-offset: 2px; }
    .report-controls button { color: var(--pink); cursor: pointer; font-weight: 700; }
    .review-counts { align-items: center; color: var(--muted); display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; }
    .review-counts span { background: var(--panel2); border: 1px solid var(--line); border-radius: 999px; color: var(--ink); padding: 6px 10px; }
    th { position: sticky; top: 0; z-index: 1; }
    .summary-row td { background: var(--panel); }
    .summary-row[data-review-state="accepted"] td { background: rgba(124, 200, 159, 0.08); }
    .summary-row[data-review-state="rejected"] td { background: rgba(229, 140, 140, 0.08); }
    .summary-row.is-filtered, .compare-row.is-filtered, .compare-row.is-collapsed { display: none; }
    .summary-row strong { font-size: 15px; }
    .compare-row td { background: var(--bg); padding: 0 14px 22px; }
    .review-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
    .review-button { background: var(--bg); border: 1px solid var(--line); border-radius: 999px; color: var(--ink); cursor: pointer; font-size: 12px; font-weight: 700; padding: 5px 10px; }
    .review-button--accept { color: var(--cyan); }
    .review-button--reject { color: var(--pink-soft); }
    .review-button--reset { color: var(--muted); }
    .summary-row[data-review-state="accepted"] .review-button--accept,
    .summary-row[data-review-state="rejected"] .review-button--reject,
    .summary-row[data-review-state="pending"] .review-button--reset { box-shadow: inset 0 0 0 2px currentColor; }
    .comparison { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; margin-top: 2px; padding: 14px; }
    .comparison-header { align-items: center; display: flex; gap: 16px; justify-content: space-between; margin-bottom: 10px; }
    .comparison-header p { color: var(--muted); margin: 4px 0 0; }
    .comparison-toolbar { align-items: end; display: grid; gap: 12px; grid-template-columns: 1fr; margin-bottom: 10px; }
    .comparison-toolbar label { display: grid; gap: 5px; }
    .comparison-toolbar span { color: var(--muted); font-size: 12px; font-weight: 800; text-transform: uppercase; }
    .comparison-opacity { accent-color: var(--pink); width: 100%; }
    .comparison-label-row { color: var(--muted); display: flex; font-size: 12px; font-weight: 800; justify-content: space-between; letter-spacing: .04em; margin-bottom: 6px; text-transform: uppercase; }
    .comparison-frame { margin-inline: auto; max-width: 100%; }
    .compare-row:is([data-viewport="mobile"], [data-viewport="tablet"]) .comparison-frame { width: min(var(--capture-width, 100%), calc(68dvh * var(--capture-ratio, 1))); }
    .comparison-shell { background: var(--bg); border-radius: 6px; max-height: 780px; overflow: auto; }
    .comparison-canvas { --position: 50%; cursor: ew-resize; display: grid; grid-template-columns: minmax(0, 1fr); line-height: 0; min-height: 320px; position: relative; touch-action: pan-y; user-select: none; }
    .comparison-canvas > .comparison-image, .comparison-overlay { grid-area: 1 / 1; }
    .comparison-canvas::before { align-items: center; bottom: 0; color: var(--muted); content: "Comparison images load as you scroll"; display: flex; font-size: 14px; justify-content: center; left: 0; line-height: 1.5; position: absolute; right: 0; top: 0; }
    .comparison-canvas.has-image { min-height: 0; }
    .comparison-canvas.has-image::before { display: none; }
    .comparison-image { align-self: start; display: block; height: auto; user-select: none; width: 100%; }
    .comparison-overlay { background: var(--bg); clip-path: inset(0 calc(100% - var(--position)) 0 0); }
    .comparison-divider { background: var(--cyan); bottom: 0; cursor: ew-resize; left: var(--position); position: absolute; top: 0; transform: translateX(-50%); width: 3px; }
    .comparison-divider::after { background: var(--bg); border: 2px solid var(--cyan); border-radius: 999px; content: ""; height: 28px; left: 50%; position: absolute; top: 22px; transform: translateX(-50%); width: 28px; }
    .comparison-divider:focus-visible::after { outline: 3px solid var(--current); outline-offset: 2px; }
    .comparison-links { display: flex; flex-wrap: wrap; gap: 10px; }
    .comparison-links a, .expand-comparison, .comparison-dialog button { background: var(--bg); border: 1px solid var(--line); border-radius: 999px; color: var(--pink); cursor: pointer; font: 700 13px var(--sans); padding: 6px 12px; text-decoration: none; }
    .comparison-dialog { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; color: var(--ink); max-height: 96dvh; padding: 16px; width: 96vw; }
    .comparison-dialog::backdrop { background: rgb(0 0 0 / 75%); }
    .comparison-dialog header { align-items: center; display: flex; gap: 12px; justify-content: space-between; margin-bottom: 10px; }
    .comparison-dialog h2 { margin: 0; }
    .comparison-dialog .comparison-frame { width: calc(var(--capture-width, 100%) * 1.5); }
    .comparison-dialog .comparison-shell { max-height: calc(96dvh - 150px); }
    .compare-row:is([data-viewport="mobile"], [data-viewport="tablet"]) .comparison-shell { max-height: none; }
    body:has(.comparison-dialog[open]) { overflow: hidden; }
    .notes { margin: 14px 0 0; }
    @media (max-width: 900px) { .report-controls, .comparison-toolbar { grid-template-columns: 1fr; } .review-counts { justify-content: flex-start; } .comparison-header { align-items: flex-start; flex-direction: column; } }
  </style>
</head>
<body>
  <div class="page-shell">
    <header class="hero">
      <h1>${escapeHtml(summary.tenantName ?? "Driftcheck")} Visual Comparison</h1>
      <p><strong>${escapeHtml(summary.mode)}: ${escapeHtml(summary.outcome)}</strong> · allowed difference: ${escapeHtml((summary.maxDiffRatio * 100).toFixed(3))}% · generated ${escapeHtml(summary.generatedAt)}</p>
      <dl class="hero-envs">
        <dt class="env--current">Current</dt><dd>${escapeHtml(summary.localBase)}</dd>
        <dt class="env--reference">Reference</dt><dd>${escapeHtml(summary.prodBase)}</dd>
      </dl>
      ${summary.baselineError ? `<div class="capture-error" role="alert">${escapeHtml(summary.baselineError)}</div>` : ""}
    </header>
    <h2>Page Comparisons</h2>
    <section class="report-controls" aria-label="Report filters">
      <label>
        <span>Group</span>
        <select id="templateFilter">
          <option value="all">All groups</option>
          ${templateOptions}
        </select>
      </label>
      <label>
        <span>Viewport</span>
        <select id="viewportFilter">
          <option value="all">All viewports</option>
          ${viewportOptions}
        </select>
      </label>
      <label>
        <span>Review</span>
        <select id="reviewFilter">
          <option value="all">All review states</option>
          <option value="pending">Pending</option>
          <option value="accepted">Accepted</option>
          <option value="rejected">Rejected</option>
        </select>
      </label>
      <button type="button" id="resetFilters">Reset filters</button>
      <div class="review-counts" aria-live="polite">
        <span><strong id="visibleCount">0</strong> visible</span>
        <span><strong id="pendingCount">0</strong> pending</span>
        <span><strong id="acceptedCount">0</strong> accepted</span>
        <span><strong id="rejectedCount">0</strong> rejected</span>
      </div>
    </section>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Page</th>
            <th>Viewport</th>
            <th>Group</th>
            <th>Current</th>
            <th>Reference</th>
            <th>Text</th>
            <th>Pixel difference</th>
            <th>Notes</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <p class="notes"><small>Pixel difference is the percentage of changed pixels. Dimension changes always fail. Text similarity is a supporting signal. Accept and Reject save review notes in this browser; they do not update baselines or change the test result.</small></p>
    <p class="notes"><small>Mode: ${escapeHtml(summary.mode)} · Result: ${escapeHtml(summary.outcome)} · Allowed difference: ${escapeHtml((summary.maxDiffRatio * 100).toFixed(3))}%</small></p>
  </div>
  <dialog class="comparison-dialog" aria-labelledby="dialogTitle">
    <header>
      <h2 id="dialogTitle"></h2>
      <form method="dialog"><button autofocus>Close</button></form>
    </header>
  </dialog>
  <script>
    const reviewStoreKey = "driftcheckReview:" + location.pathname;
    const filterStoreKey = "driftcheckFilters:" + location.pathname;
    const reviewState = readSaved(reviewStoreKey);
    const filters = readSaved(filterStoreKey);
    function readSaved(key) { try { return JSON.parse(localStorage.getItem(key) || "{}") || {}; } catch { return {}; } }
    function saveValue(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Review state is optional when browser storage is unavailable. */ } }
    const templateFilter = document.getElementById("templateFilter");
    const viewportFilter = document.getElementById("viewportFilter");
    const reviewFilter = document.getElementById("reviewFilter");
    const resetFilters = document.getElementById("resetFilters");
    const visibleCount = document.getElementById("visibleCount");
    const pendingCount = document.getElementById("pendingCount");
    const acceptedCount = document.getElementById("acceptedCount");
    const rejectedCount = document.getElementById("rejectedCount");
    const summaryRows = Array.from(document.querySelectorAll(".summary-row"));
    const comparisonCanvases = Array.from(document.querySelectorAll(".comparison-canvas"));

    templateFilter.value = filters.template || "all";
    viewportFilter.value = filters.viewport || "all";
    reviewFilter.value = filters.review || "all";

    function saveReviewState() {
      saveValue(reviewStoreKey, reviewState);
    }

    function saveFilters() {
      saveValue(
        filterStoreKey,
        {
          template: templateFilter.value,
          viewport: viewportFilter.value,
          review: reviewFilter.value,
        },
      );
    }

    function pageRows(pageId) {
      return Array.from(document.querySelectorAll('[data-page-id="' + CSS.escape(pageId) + '"]'));
    }

    function setReviewState(pageId, state) {
      if (state === "pending") delete reviewState[pageId];
      else reviewState[pageId] = state;
      for (const row of pageRows(pageId)) {
        row.dataset.reviewState = state;
        if (row.classList.contains("compare-row")) {
          row.classList.toggle("is-collapsed", state !== "pending");
        }
      }
    }

    function applyFilters() {
      const template = templateFilter.value;
      const viewport = viewportFilter.value;
      const review = reviewFilter.value;
      let visible = 0;
      const counts = { pending: 0, accepted: 0, rejected: 0 };

      for (const row of summaryRows) {
        const pageId = row.dataset.pageId;
        const state = row.dataset.reviewState || "pending";
        counts[state] += 1;
        const matches =
          (template === "all" || row.dataset.template === template) &&
          (viewport === "all" || row.dataset.viewport === viewport) &&
          (review === "all" || state === review);
        if (matches) visible += 1;
        for (const pairedRow of pageRows(pageId)) {
          pairedRow.classList.toggle("is-filtered", !matches);
        }
      }

      visibleCount.textContent = visible;
      pendingCount.textContent = counts.pending;
      acceptedCount.textContent = counts.accepted;
      rejectedCount.textContent = counts.rejected;
      saveFilters();
    }

    for (const row of summaryRows) {
      const pageId = row.dataset.pageId;
      setReviewState(pageId, ["pending", "accepted", "rejected"].includes(reviewState[pageId]) ? reviewState[pageId] : "pending");
    }

    for (const control of [templateFilter, viewportFilter, reviewFilter]) {
      control.addEventListener("change", applyFilters);
    }

    resetFilters.addEventListener("click", () => {
      templateFilter.value = "all";
      viewportFilter.value = "all";
      reviewFilter.value = "all";
      applyFilters();
    });

    for (const button of document.querySelectorAll("[data-review-action]")) {
      button.addEventListener("click", () => {
        const pageId = button.closest("[data-page-id]").dataset.pageId;
        setReviewState(pageId, button.dataset.reviewAction);
        saveReviewState();
        applyFilters();
      });
    }

    const dialog = document.querySelector(".comparison-dialog");
    let activeSlot;
    dialog.addEventListener("close", () => {
      activeSlot.append(dialog.querySelector(".comparison-viewer"));
      activeSlot.style.height = "";
      activeSlot = null;
    });

    for (const canvas of comparisonCanvases) {
      const comparison = canvas.closest(".comparison");
      const viewer = canvas.closest(".comparison-viewer");
      const slot = viewer.parentElement;
      comparison.querySelector(".expand-comparison").addEventListener("click", () => {
        activeSlot = slot;
        slot.style.height = slot.getBoundingClientRect().height + "px";
        dialog.querySelector("h2").textContent = comparison.querySelector("h3").textContent + " · " + comparison.closest(".compare-row").dataset.viewport;
        dialog.append(viewer);
        dialog.showModal();
        loadComparisonImages(canvas);
      });
      const opacity = comparison.querySelector(".comparison-opacity");
      const overlay = comparison.querySelector(".comparison-overlay");
      const baseImage = canvas.querySelector(":scope > .comparison-image");
      const overlayImage = overlay.querySelector(".comparison-image");
      const divider = comparison.querySelector(".comparison-divider");
      let position = 50;
      let dragging = false;

      const setPosition = (nextPosition) => {
        position = Math.min(100, Math.max(0, nextPosition));
        canvas.style.setProperty("--position", position + "%");
        divider.setAttribute("aria-valuenow", String(Math.round(position)));
      };

      const sizePair = () => {
        const width = Math.max(baseImage.naturalWidth, overlayImage.naturalWidth);
        const height = Math.max(baseImage.naturalHeight, overlayImage.naturalHeight);
        if (!width || !height) return;
        viewer.style.setProperty("--capture-width", width + "px");
        viewer.style.setProperty("--capture-ratio", String(width / height));
        for (const image of [baseImage, overlayImage]) {
          if (image.naturalWidth) image.style.width = (100 * image.naturalWidth / width) + "%";
        }
        canvas.classList.add("has-image");
        canvas.setAttribute("aria-busy", String(!(baseImage.naturalWidth && overlayImage.naturalWidth)));
      };

      const updateFromPointer = (event) => {
        const rect = canvas.getBoundingClientRect();
        if (rect.width === 0) return;
        setPosition(((event.clientX - rect.left) / rect.width) * 100);
      };

      canvas.addEventListener("pointerdown", (event) => {
        if (event.button !== 0) return;
        dragging = true;
        canvas.setPointerCapture(event.pointerId);
        updateFromPointer(event);
      });
      canvas.addEventListener("pointermove", (event) => {
        if (dragging) updateFromPointer(event);
      });
      canvas.addEventListener("pointerup", (event) => {
        dragging = false;
        if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
      });
      canvas.addEventListener("pointercancel", () => {
        dragging = false;
      });
      divider.addEventListener("keydown", (event) => {
        const keySteps = {
          ArrowLeft: -2,
          ArrowDown: -2,
          ArrowRight: 2,
          ArrowUp: 2,
          PageDown: -10,
          PageUp: 10,
        };
        if (event.key === "Home") {
          event.preventDefault();
          setPosition(0);
        } else if (event.key === "End") {
          event.preventDefault();
          setPosition(100);
        } else if (event.key in keySteps) {
          event.preventDefault();
          setPosition(position + keySteps[event.key]);
        }
      });
      opacity.addEventListener("input", () => {
        overlay.style.opacity = String(Number(opacity.value) / 100);
      });
      baseImage.addEventListener("load", sizePair);
      overlayImage.addEventListener("load", sizePair);
      sizePair();
    }

    function loadComparisonImages(canvas) {
      if (canvas.dataset.imagesLoaded === "true") return;
      canvas.dataset.imagesLoaded = "true";
      for (const image of canvas.querySelectorAll("[data-src]")) {
        image.src = image.dataset.src;
        image.removeAttribute("data-src");
      }
    }

    if ("IntersectionObserver" in window) {
      const imageObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            loadComparisonImages(entry.target);
            imageObserver.unobserve(entry.target);
          }
        },
        { rootMargin: "600px 0px" },
      );
      for (const canvas of comparisonCanvases) imageObserver.observe(canvas);
    } else {
      for (const canvas of comparisonCanvases) loadComparisonImages(canvas);
    }

    applyFilters();
  </script>
</body>
</html>`;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function escapeAttr(value) {
  return escapeHtml(value);
}
