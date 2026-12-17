import fs from "node:fs/promises";
import path from "node:path";
import { artifactName, portable } from "./paths.mjs";
import { pageUrl } from "./config.mjs";

export async function capture(
  browser,
  pageDef,
  viewportName,
  environment,
  settings,
  runDir,
) {
  const directory = path.join(runDir, "screenshots", viewportName, environment);
  await fs.mkdir(directory, { recursive: true });
  const screenshot = path.join(directory, `${artifactName(pageDef.id)}.png`);
  const textFile = screenshot.replace(/\.png$/, ".txt");
  const url = pageUrl(pageDef, environment, settings);
  let context;
  let statusCode = null;
  let signature = null;
  let screenshotPath = "";
  let error = null;
  try {
    const viewport = settings.viewportDefinitions[viewportName];
    const auth = settings[environment];
    context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      isMobile: Boolean(viewport.isMobile),
      hasTouch: Boolean(viewport.hasTouch),
      deviceScaleFactor: 1,
      reducedMotion: "reduce",
      colorScheme: "light",
      locale: settings.locale,
      timezoneId: settings.timezoneId,
      ignoreHTTPSErrors: settings.ignoreHTTPSErrors,
      storageState: auth.storageState,
      extraHTTPHeaders: auth.headers,
      serviceWorkers: "block",
    });
    context.setDefaultTimeout(settings.timeout);
    if (auth.cookies.length) await context.addCookies(auth.cookies);
    if (settings.blockHosts.length) {
      await context.route("**/*", async (route) => {
        const hostname = new URL(route.request().url()).hostname;
        if (
          settings.blockHosts.some(
            (host) => hostname === host || hostname.endsWith(`.${host}`),
          )
        )
          await route.abort();
        else await route.continue();
      });
    }
    const page = await context.newPage();
    const response = await page.goto(url, {
      waitUntil: "load",
      timeout: settings.timeout,
    });
    statusCode = response?.status() ?? null;
    const readySelector = pageDef.readySelector ?? settings.readySelector;
    if (readySelector)
      await page.locator(readySelector).waitFor({ state: "visible" });
    const hideSelectors = [...settings.hideSelectors, ...pageDef.hideSelectors];
    if (hideSelectors.length)
      await page.addStyleTag({
        content: `${hideSelectors.join(",")} { visibility: hidden !important; }`,
      });
    await warmLazyImages(page);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(settings.settleMs);
    signature = await collectSignature(page);
    await fs.writeFile(textFile, `${signature.bodyText}\n`);
    await page.screenshot({
      path: screenshot,
      fullPage: settings.fullPage,
      animations: "disabled",
      caret: "hide",
      timeout: settings.timeout,
      mask: [...settings.maskSelectors, ...pageDef.maskSelectors].map(
        (selector) => page.locator(selector),
      ),
      maskColor: "#ff00ff",
    });
    screenshotPath = portable(path.relative(runDir, screenshot));
    if (statusCode !== settings.expectedStatus)
      error = `Expected HTTP ${settings.expectedStatus}; received ${statusCode}`;
  } catch (cause) {
    error = cause instanceof Error ? cause.message : String(cause);
  } finally {
    await context?.close();
  }
  return { url, statusCode, signature, screenshotPath, error };
}

export async function warmLazyImages(page) {
  await page
    .evaluate(async () => {
      const images = Array.from(document.images).filter(
        (image) => image.loading === "lazy" || image.naturalWidth === 0,
      );

      images.forEach((image) => {
        image.loading = "eager";
        image.removeAttribute("loading");
      });

      await Promise.all(
        images.map(async (image) => {
          if (image.complete && image.naturalWidth > 0) return;
          await new Promise((resolve) => {
            const finish = () => {
              image.removeEventListener("load", finish);
              image.removeEventListener("error", finish);
              resolve();
            };
            image.addEventListener("load", finish, { once: true });
            image.addEventListener("error", finish, { once: true });
            window.setTimeout(finish, 8_000);
          });
        }),
      );
    })
    .catch(() => undefined);
}

async function collectSignature(page) {
  return page.evaluate(() => {
    const visible = (element) => {
      const style = window.getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return (
        style.visibility !== "hidden" &&
        style.display !== "none" &&
        rect.width > 0 &&
        rect.height > 0
      );
    };
    const text = (element) => element.textContent.replace(/\s+/g, " ").trim();
    const all = (selector) =>
      Array.from(document.querySelectorAll(selector)).filter(visible);
    const headings = all("h1,h2,h3").map((element) => ({
      tag: element.tagName.toLowerCase(),
      text: text(element),
    }));
    const tabs = all(
      '[role="tab"], .nav-tabs a, .nav-tabs button, [data-bs-toggle="tab"]',
    )
      .map(text)
      .filter(Boolean);
    const buttons = all("a,button")
      .map((element) => ({
        text: text(element),
        href: element instanceof HTMLAnchorElement ? element.href : "",
      }))
      .filter((item) => item.text);
    const tables = all("table").map((table) => {
      const rows = Array.from(table.querySelectorAll("tr"));
      return {
        rows: rows.length,
        cols: Math.max(0, ...rows.map((row) => row.children.length)),
      };
    });

    return {
      title: document.title,
      path: location.pathname,
      bodyText: document.body?.innerText.replace(/\s+/g, "\n").trim() ?? "",
      headings,
      tabs,
      buttons,
      tables,
      metrics: {
        h1: headings.filter((heading) => heading.tag === "h1").length,
        h2: headings.filter((heading) => heading.tag === "h2").length,
        h3: headings.filter((heading) => heading.tag === "h3").length,
        tabs: tabs.length,
        buttons: buttons.length,
        tables: tables.length,
        forms: all("form").length,
        accordions: all(
          ".accordion, [data-bs-toggle='collapse'], [aria-expanded]",
        ).length,
        sections: all("main section, section, [class*='section' i]").length,
        images: all("img,picture").length,
      },
    };
  });
}
