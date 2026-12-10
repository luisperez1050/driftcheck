import fs from "node:fs/promises";
import path from "node:path";
import readline from "node:readline/promises";
import { httpUrl, normalizeConfig, viewportPresets } from "./config.mjs";

export function pagesFromLines(text) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => {
      const [current, reference] = line.split(/\s+(?:->|=>|\|)\s+/);
      const field = (value, side) =>
        /^https?:\/\//i.test(value)
          ? { [`${side}Url`]: httpUrl(value) }
          : { [`${side}Path`]: value };
      return {
        id: current,
        ...field(current, "current"),
        ...field(reference || current, "reference"),
      };
    });
}

export async function init(values, cwd = process.cwd()) {
  const filename = path.resolve(cwd, values.config ?? "driftcheck.config.json");
  let currentBase = values["current-base"] ?? values["local-base"];
  let referenceBase = values["reference-base"] ?? values["prod-base"];
  let lines;
  if (values["urls-file"])
    lines = await fs.readFile(path.resolve(cwd, values["urls-file"]), "utf8");
  else {
    if (!process.stdin.isTTY)
      throw new Error(
        "Use init --urls-file=FILE when input is not interactive",
      );
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    try {
      currentBase ??=
        (
          await rl.question("Current base URL [http://localhost:3000]: ")
        ).trim() || "http://localhost:3000";
      referenceBase ??=
        (
          await rl.question(
            "Reference base URL (optional for baseline testing): ",
          )
        ).trim() || undefined;
      console.log(
        "Paste page paths or current -> reference pairs, one per line. Submit an empty line to finish.",
      );
      const entries = [];
      let line;
      while ((line = (await rl.question("> ")).trim())) entries.push(line);
      lines = entries.join("\n");
    } finally {
      rl.close();
    }
  }
  const pages = pagesFromLines(lines);
  if (!pages.length) throw new Error("No page URLs or paths supplied");
  const config = {
    name: values.name ?? "My project",
    currentBase: currentBase ? httpUrl(currentBase) : undefined,
    referenceBase: referenceBase ? httpUrl(referenceBase) : undefined,
    viewports: Object.keys(viewportPresets),
    maxDiffRatio: 0,
    pixelThreshold: 0.1,
    pages,
  };
  normalizeConfig(config, filename);
  await fs.mkdir(path.dirname(filename), { recursive: true });
  await fs.writeFile(filename, `${JSON.stringify(config, null, 2)}\n`, {
    flag: "wx",
  });
  console.log(`Config: ${filename}`);
  return filename;
}
