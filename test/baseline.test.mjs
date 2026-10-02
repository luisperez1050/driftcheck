import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { artifactName, existingArtifact, inside } from "../src/paths.mjs";
import { baselineKey, saveBaselines, readBaseline } from "../src/baseline.mjs";

test("artifact names avoid collisions and paths reject traversal and symlink escape", async () => {
  assert.notEqual(artifactName("/a/b"), artifactName("/a-b"));
  assert.throws(() => inside("/tmp/root", "../outside"));
  assert.throws(() => inside("/tmp/root", "/outside"));
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "qa-path-"));
  try {
    await fs.mkdir(path.join(dir, "root"));
    await fs.writeFile(path.join(dir, "secret"), "outside");
    await fs.symlink(path.join(dir, "secret"), path.join(dir, "root", "link"));
    await assert.rejects(
      existingArtifact(path.join(dir, "root"), "link"),
      /escapes/,
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("baseline saves are explicit, merge selected pages, and preserve prior manifest on capture failure", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "qa-baseline-"));
  try {
    await fs.writeFile(path.join(dir, "image.png"), "fixture");
    const settings = { name: "Test", baselineDir: path.join(dir, "baselines") };
    const result = (id) => ({
      localKey: id,
      viewport: "desktop",
      fingerprint: "stable",
      local: {
        error: null,
        screenshotPath: "image.png",
        statusCode: 200,
        signature: null,
      },
    });
    await saveBaselines([result("a")], settings, dir, false);
    await assert.rejects(
      saveBaselines([result("a")], settings, dir, false),
      /already exists/,
    );
    await saveBaselines([result("b")], settings, dir, false);
    assert.equal(
      Object.keys((await readBaseline(settings.baselineDir)).entries).length,
      2,
    );
    const prior = await fs.readFile(
      path.join(settings.baselineDir, "manifest.json"),
      "utf8",
    );
    await assert.rejects(
      saveBaselines(
        [{ ...result("a"), local: { error: "403" } }],
        settings,
        dir,
        true,
      ),
      /captures failed/,
    );
    assert.equal(
      await fs.readFile(
        path.join(settings.baselineDir, "manifest.json"),
        "utf8",
      ),
      prior,
    );
    await saveBaselines([result("a")], settings, dir, true);
    assert.equal(
      (await readBaseline(settings.baselineDir)).entries[
        baselineKey("b", "desktop")
      ].fingerprint,
      "stable",
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
