import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export function stagePath(
  name = process.env.ZTH_WEBVIEW2_STAGE || "dist",
  root = dirname(fileURLToPath(import.meta.url)),
) {
  if (name !== "dist" && !/^\.staging[\\/][a-zA-Z0-9_-]+$/.test(name)) {
    throw new Error(
      "ZTH_WEBVIEW2_STAGE must be dist or .staging/<name> inside apps/webview2",
    );
  }
  return resolve(root, name);
}
