import { spawn } from "node:child_process";
import { launchTarget } from "../apps/webview2/launch-target.mjs";
try {
  const app = launchTarget();
  console.log(`Mở ZerotoHero: ${app}`);
  const child = spawn(app, [], {
    stdio: "ignore",
    detached: true,
    windowsHide: false,
  });
  child.once("error", (e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
  child.unref();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
