import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { preferencesStore } from "../apps/webview2/src/preferences";
import { checkForUpdates, RELEASES } from "../apps/webview2/src/updates";

async function main() {
  const base = mkdtempSync(join(tmpdir(), "zth-preferences-"));
  const store = preferencesStore(base);
  assert.equal(store.get().autoSync, true);
  assert.equal(store.get().autoUpdate, false);
  const data = JSON.stringify([
    {
      id: "fixture",
      cards: [{ term: "tea", definition: "trà", starred: true }],
    },
  ]);
  writeFileSync(join(base, "sets.json"), data);
  const next = {
    ...store.get(),
    displayName: " My profile ",
    autoSync: false,
    autoUpdate: true,
    studyFolder: join(base, "Học phần"),
  };
  let flushed = false;
  store.save(next, () => {
    flushed = true;
  });
  assert.ok(flushed);
  assert.equal(readFileSync(join(next.studyFolder, "sets.json"), "utf8"), data);
  assert.equal(readFileSync(join(base, "sets.json"), "utf8"), data);
  assert.equal(preferencesStore(base).get().displayName, "My profile");
  assert.equal(preferencesStore(base).get().autoSync, false);
  assert.equal(preferencesStore(base).get().autoUpdate, true);
  const occupied = join(base, "occupied");
  mkdirSync(occupied);
  writeFileSync(join(occupied, "sets.json"), "[]");
  assert.throws(
    () => store.save({ ...next, studyFolder: occupied }, () => {}),
    /đã có/,
  );
  assert.equal(readFileSync(join(occupied, "sets.json"), "utf8"), "[]");
  assert.equal(store.get().studyFolder, next.studyFolder);
  assert.throws(
    () => store.save({ ...next, studyFolder: "relative" }, () => {}),
    /đầy đủ/,
  );
  assert.throws(
    () => store.save({ ...next, avatarUrl: "javascript:bad" }, () => {}),
    /Avatar/,
  );
  assert.throws(
    () => store.save({ ...next, displayName: "a".repeat(81) }, () => {}),
    /không hợp lệ/,
  );
  const response = (status: number, tag = "v0.2.0", extra = {}) =>
    (async () =>
      new Response(
        JSON.stringify({
          tag_name: tag,
          html_url: RELEASES + "/tag/" + tag,
          assets: [{
            name: "ZerotoHero-WebView2-Windows-x64.zip",
            browser_download_url: RELEASES + "/download/" + tag + "/ZerotoHero-WebView2-Windows-x64.zip",
          }],
          ...extra,
        }),
        { status },
      )) as typeof fetch;
  assert.ok((await checkForUpdates(response(200))).available);
  assert.equal((await checkForUpdates(response(200, "v0.2.0", { assets: [] }))).available, false);
  await assert.rejects(
    checkForUpdates(response(200, "v0.2.0", { assets: [{
      name: "ZerotoHero-WebView2-Windows-x64.zip",
      browser_download_url: "https://untrusted.test/update.zip",
    }] })),
    /hợp lệ/,
  );
  assert.ok((await checkForUpdates(response(200, "v0.10.0"))).available);
  assert.equal(
    (await checkForUpdates(response(200, "v0.1.0"))).available,
    false,
  );
  assert.equal(
    (await checkForUpdates(response(200, "v0.0.9"))).available,
    false,
  );
  assert.match((await checkForUpdates(response(404))).message, /Chưa có/);
  await assert.rejects(checkForUpdates(response(403)), /giới hạn/);
  await assert.rejects(checkForUpdates(response(429)), /giới hạn/);
  await assert.rejects(checkForUpdates(response(500)), /Không thể/);
  await assert.rejects(checkForUpdates(response(200, "v1.0.0-beta")), /hợp lệ/);
  await assert.rejects(
    checkForUpdates(response(200, "v1.0.0", { prerelease: true })),
    /hợp lệ/,
  );
  await assert.rejects(
    checkForUpdates(
      response(200, "v1.0.0", { html_url: "https://untrusted.test/" }),
    ),
    /hợp lệ/,
  );
  await assert.rejects(
    checkForUpdates((async () => {
      throw new Error("offline");
    }) as typeof fetch),
    /offline/,
  );
  console.log(
    "PASS preferences persistence, non-destructive folder copy, validation, stable version ordering and GitHub errors; temporary store only",
  );
}
void main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
