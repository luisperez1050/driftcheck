import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

export function digest(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function artifactName(value) {
  const slug =
    String(value)
      .replace(/[^a-z0-9_-]+/gi, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 70) || "page";
  return `${slug}-${digest(String(value)).slice(0, 12)}`;
}

export function inside(root, relative) {
  if (typeof relative !== "string" || !relative || path.isAbsolute(relative))
    throw new Error("Artifact path must be relative");
  const target = path.resolve(root, relative);
  const rel = path.relative(path.resolve(root), target);
  if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel))
    throw new Error("Artifact path escapes its directory");
  return target;
}

export async function existingArtifact(root, relative) {
  const target = await fs.realpath(inside(root, relative));
  const realRoot = await fs.realpath(root);
  inside(realRoot, path.relative(realRoot, target));
  return target;
}

export function portable(relative) {
  return relative.split(path.sep).join("/");
}

export async function atomicJson(filename, value) {
  await fs.mkdir(path.dirname(filename), { recursive: true });
  const temporary = `${filename}.${crypto.randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, {
      flag: "wx",
    });
    await fs.rename(temporary, filename);
  } finally {
    await fs.rm(temporary, { force: true });
  }
}
