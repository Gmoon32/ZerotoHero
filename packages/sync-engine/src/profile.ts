/** Current account only. Set creators/recommendations are deliberately not scanned. */
import type { Page } from "playwright";
import { isCaptchaPage } from "./challenge/detector.js";
declare const document: any;
declare const window: any;
export interface QuizletProfile {
  userId: string;
  name?: string;
  username?: string;
  avatarUrl?: string;
}
export async function readCurrentQuizletProfile(
  page: Page,
): Promise<QuizletProfile | undefined> {
  try {
    if (
      new URL(page.url()).hostname !== "quizlet.com" ||
      (await isCaptchaPage(page))
    )
      return undefined;
    return await page.evaluate(() => {
      let props: any;
      try {
        props = JSON.parse(
          document.querySelector("#__NEXT_DATA__")?.textContent || "null",
        )?.props?.pageProps;
      } catch {}
      let state = props?.dehydratedReduxStateKey;
      if (typeof state === "string") {
        try {
          state = JSON.parse(state);
        } catch {
          state = null;
        }
      }
      const account = [
        state?.core?.user,
        state?.globalNav?.user,
        window.Quizlet?.coreData?.user,
        window.Quizlet?.userData,
        window.__INITIAL_STATE__?.user,
      ].find(
        (user) =>
          user && /^\d+$/.test(String(user.id ?? "")) && Number(user.id) > 0,
      );
      if (!account) return undefined;
      const name = String(
        account.name ||
          [account.firstName, account.lastName].filter(Boolean).join(" ") ||
          account.username ||
          "",
      ).trim();
      const avatar =
        account.avatarUrl ||
        account.imageUrl ||
        account._imageUrl ||
        account.profileImageUrl;
      return {
        userId: String(account.id),
        name: name || undefined,
        username:
          typeof account.username === "string" ? account.username : undefined,
        avatarUrl: typeof avatar === "string" ? avatar : undefined,
      };
    });
  } catch {
    return undefined;
  }
}
