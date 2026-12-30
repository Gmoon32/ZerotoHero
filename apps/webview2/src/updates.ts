import type { UpdateInfo } from "../../../packages/shared/src/preferences";
import {
  checkForUpdates as checkSharedUpdates,
  DEFAULT_GITHUB_REPO,
  DEFAULT_RELEASES_URL,
  parseSemver,
} from "../../../packages/shared/src/update";
import { version } from "../../../package.json";

export const RELEASES = DEFAULT_RELEASES_URL;

export function releaseVersion(tag: string): number[] | null {
  const parsed = parseSemver(tag);
  return parsed ? [parsed.major, parsed.minor, parsed.patch] : null;
}

export async function checkForUpdates(
  fetcher: typeof fetch = fetch,
): Promise<UpdateInfo> {
  return checkSharedUpdates({
    repo: DEFAULT_GITHUB_REPO,
    currentVersion: version,
    platform: "windows-x64",
    fetcher,
  });
}
