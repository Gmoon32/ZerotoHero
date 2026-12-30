import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { stagePath } from "./stage-path.mjs";

const appRoot = dirname(fileURLToPath(import.meta.url));
const required = [
  "ZerotoHero.exe",
  "sidecar.cjs",
  "worker.cjs",
  "runtime/node.exe",
  "ui/index.html",
];

function checkBuild(stage, root) {
  const directory = stagePath(stage, root);
  const missing = required.filter(
    (file) => !existsSync(resolve(directory, file)),
  );
  if (missing.length) {
    throw new Error(
      `Bản build ${stage} chưa đầy đủ (${missing.join(", ")}). Chạy pnpm build:webview2:native trước.`,
    );
  }
  return resolve(directory, "ZerotoHero.exe");
}

// Publish only after resources and native compilation have both succeeded.
export function recordBuild(
  stage = process.env.ZTH_WEBVIEW2_STAGE || "dist",
  root = appRoot,
) {
  checkBuild(stage, root);
  const marker = resolve(root, ".last-build.json");
  const temporary = `${marker}.${process.pid}.tmp`;
  writeFileSync(temporary, JSON.stringify({ stage }) + "\n");
  renameSync(temporary, marker);
}

export function launchTarget(
  override = process.env.ZTH_WEBVIEW2_STAGE,
  root = appRoot,
) {
  let stage = override;
  const marker = resolve(root, ".last-build.json");
  if (!stage && existsSync(marker)) {
    const saved = JSON.parse(readFileSync(marker, "utf8"));
    if (typeof saved.stage !== "string" || !saved.stage)
      throw new Error(
        "Thông tin bản build không hợp lệ. Chạy pnpm build:webview2:native để tạo lại.",
      );
    stage = saved.stage;
  }
  return checkBuild(stage || "dist", root);
}
