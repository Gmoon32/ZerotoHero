import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { launchTarget, recordBuild } from "../apps/webview2/launch-target.mjs";

test("launcher follows completed builds and never silently returns an old build", () => {
  const root = mkdtempSync(resolve(tmpdir(), "zth-launch-"));
  const makeBuild = (stage) => {
    for (const file of [
      "ZerotoHero.exe",
      "sidecar.cjs",
      "worker.cjs",
      "runtime/node.exe",
      "ui/index.html",
    ]) {
      const target = resolve(root, stage, file);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, "");
    }
  };
  try {
    assert.throws(() => launchTarget("", root), /chưa đầy đủ/);
    makeBuild("dist");
    assert.equal(launchTarget("", root), resolve(root, "dist/ZerotoHero.exe"));
    makeBuild(".staging/profile");
    recordBuild(".staging/profile", root);
    assert.equal(
      launchTarget("", root),
      resolve(root, ".staging/profile/ZerotoHero.exe"),
    );
    assert.equal(
      launchTarget("dist", root),
      resolve(root, "dist/ZerotoHero.exe"),
    );
    const marker = readFileSync(resolve(root, ".last-build.json"), "utf8");
    assert.throws(
      () => recordBuild(".staging/incomplete", root),
      /chưa đầy đủ/,
    );
    assert.equal(
      readFileSync(resolve(root, ".last-build.json"), "utf8"),
      marker,
    );
    assert.throws(() => launchTarget("../outside", root), /must be dist/);
    writeFileSync(
      resolve(root, ".last-build.json"),
      JSON.stringify({ stage: "../outside" }),
    );
    assert.throws(() => launchTarget("", root), /must be dist/);
    writeFileSync(
      resolve(root, ".last-build.json"),
      JSON.stringify({ stage: ".staging/deleted" }),
    );
    assert.throws(() => launchTarget("", root), /chưa đầy đủ/);
    writeFileSync(resolve(root, ".last-build.json"), "{}");
    assert.throws(() => launchTarget("", root), /không hợp lệ/);
    recordBuild("dist", root);
    assert.equal(launchTarget("", root), resolve(root, "dist/ZerotoHero.exe"));
  } finally {
    // Only this test's fresh OS temporary directory is removed.
    rmSync(root, { recursive: true, force: true });
  }
});
