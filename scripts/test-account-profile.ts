import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BrowserManager } from "../packages/sync-engine/dist/browser/manager.js";
import { readCurrentQuizletProfile } from "../packages/sync-engine/dist/profile.js";
import { inspectPageAuth } from "../packages/data/src/auth/standaloneLogin";
import { mergeAccountProfile } from "../apps/webview2/src/account-profile";

async function main() {
  const known = {
    userId: "12345",
    name: "Tên cũ",
    username: "learner",
    avatarUrl: "https://example.com/old.png",
  };
  assert.equal(
    mergeAccountProfile(known, {
      userId: "12345",
      name: "Linh",
      avatarUrl: "//up.quizlet.com/new.png",
    })?.avatarUrl,
    "https://up.quizlet.com/new.png",
  );
  assert.equal(
    mergeAccountProfile(known, {
      userId: "12345",
      name: "",
      avatarUrl: "javascript:alert(1)",
    })?.avatarUrl,
    known.avatarUrl,
  );
  assert.equal(
    mergeAccountProfile(known, { userId: "99999", username: "another" })
      ?.avatarUrl,
    undefined,
  );
  assert.equal(mergeAccountProfile({ username: 'old_user', avatarUrl: known.avatarUrl }, { userId: '99999', username: 'new_user' })?.avatarUrl, undefined);
  assert.equal(
    mergeAccountProfile(known, { userId: 0, name: "Anonymous" }),
    undefined,
  );
  const dir = await mkdtemp(join(tmpdir(), "zth-profile-test-"));
  const manager = new BrowserManager({ headless: true, userDataDir: dir });
  try {
    await manager.launch();
    const page = await manager.getPage();
    await page.route("**/*", (route) =>
      route.fulfill({
        status: 200,
        contentType: "text/html",
        body: "<title>Quizlet</title>",
      }),
    );
    await page.goto("https://quizlet.com/11111/");
    const redux = {
      core: {
        user: {
          id: 12345,
          username: "linh",
          firstName: "Linh",
          lastName: "Nguyễn",
          _imageUrl: "https://up.quizlet.com/current.png",
        },
      },
      setPage: {
        creator: {
          id: 54321,
          name: "Wrong author",
          _imageUrl: "https://up.quizlet.com/author.png",
        },
      },
    };
    await page.setContent(
      `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { dehydratedReduxStateKey: JSON.stringify(redux) } } })}</script><img class="AssemblyAvatar" src="https://up.quizlet.com/author.png">`,
    );
    const profile = await readCurrentQuizletProfile(page);
    assert.deepEqual(profile, {
      userId: "12345",
      name: "Linh Nguyễn",
      username: "linh",
      avatarUrl: "https://up.quizlet.com/current.png",
    });
    const login = await inspectPageAuth(page);
    assert.equal(login.loggedIn, true);
    assert.equal(login.user?.name, profile?.name);
    assert.equal(login.user?.avatarUrl, profile?.avatarUrl);
    await page.setContent(
      '<img class="AssemblyAvatar" alt="author avatar" src="https://up.quizlet.com/author.png"><h1>Public set</h1>',
    );
    assert.equal(await readCurrentQuizletProfile(page), undefined);
    assert.equal((await inspectPageAuth(page)).loggedIn, false);
    await page.setContent(
      '<title>Just a moment</title><div id="challenge-form">Verify you are human</div>',
    );
    assert.equal(await readCurrentQuizletProfile(page), undefined);
    console.log(
      "PASS: profile normalization, safe avatar, account switch, current-user extraction, login parity, no author/avatar false login, challenge guard",
    );
  } finally {
    await manager.close();
  }
}
void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
