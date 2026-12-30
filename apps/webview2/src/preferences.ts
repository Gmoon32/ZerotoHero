import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  copyFileSync,
  constants,
  accessSync,
  realpathSync,
} from "node:fs";
import { join, isAbsolute, resolve } from "node:path";
import type { AppPreferences } from "../../../packages/shared/src/preferences";

/** Separate app settings; never changes the learning-data format or auth profile. */
export function preferencesStore(base: string) {
  const path = join(base, "preferences.json");
  let current: AppPreferences = {
    displayName: "",
    avatarUrl: "",
    studyFolder: base,
    autoSync: true,
    autoUpdate: false,
  };
  if (existsSync(path))
    current = { ...current, ...JSON.parse(readFileSync(path, "utf8")) };
  return {
    get: () => ({ ...current }),
    save(input: AppPreferences, flush: () => void) {
      if (
        !input ||
        typeof input.displayName !== "string" ||
        input.displayName.trim().length > 80 ||
        typeof input.avatarUrl !== "string" ||
        typeof input.studyFolder !== "string" ||
        typeof input.autoSync !== "boolean" ||
        typeof input.autoUpdate !== "boolean"
      )
        throw new Error("Thiết lập không hợp lệ");
      if (
        input.avatarUrl &&
        !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(
          input.avatarUrl,
        ) &&
        !/^https:\/\//.test(input.avatarUrl)
      )
        throw new Error("Avatar phải là ảnh PNG, JPEG, WebP hoặc URL HTTPS");
      if (input.avatarUrl.length > 3_000_000)
        throw new Error("Ảnh quá lớn (tối đa 2 MB)");
      if (!isAbsolute(input.studyFolder))
        throw new Error("Cần đường dẫn thư mục đầy đủ");
      const next = {
        ...input,
        displayName: input.displayName.trim(),
        studyFolder: resolve(input.studyFolder),
      };
      mkdirSync(next.studyFolder, { recursive: true });
      accessSync(next.studyFolder, constants.W_OK);
      // Resolve junctions/symlinks so aliases of the current folder are harmless.
      mkdirSync(current.studyFolder, { recursive: true });
      const changed =
        realpathSync(next.studyFolder).toLowerCase() !==
        realpathSync(current.studyFolder).toLowerCase();
      flush();
      if (changed) {
        const source = join(current.studyFolder, "sets.json"),
          target = join(next.studyFolder, "sets.json");
        if (existsSync(target))
          throw new Error(
            "Thư mục đã có sets.json. Chọn thư mục trống để tránh ghi đè học phần.",
          );
        if (existsSync(source))
          copyFileSync(source, target, constants.COPYFILE_EXCL);
      }
      mkdirSync(base, { recursive: true });
      writeFileSync(path + ".tmp", JSON.stringify(next), "utf8");
      renameSync(path + ".tmp", path);
      current = next;
      return { ...current };
    },
  };
}
