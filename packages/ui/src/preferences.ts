import type { AppPreferences } from "@zerotohero/shared";
import { api } from "./api";
import { useEffect, useState } from "react";
const defaults: AppPreferences = {
  displayName: "",
  avatarUrl: "",
  studyFolder: "",
  autoSync: true,
  autoUpdate: false,
};
let current = defaults;
let loaded: Promise<AppPreferences> | undefined;
const listeners = new Set<(p: AppPreferences) => void>();
export function loadPreferences() {
  return (loaded ??= (
    api.getPreferences ? api.getPreferences() : Promise.resolve(defaults)
  )
    .then((p) => {
      current = p || defaults;
      listeners.forEach((cb) => cb(current));
      return current;
    })
    .catch((error) => {
      loaded = undefined;
      throw error;
    }));
}
export async function savePreferences(input: AppPreferences) {
  if (!api.savePreferences)
    throw new Error("Chỉnh hồ sơ được hỗ trợ trong ứng dụng desktop.");
  current = await api.savePreferences(input);
  loaded = Promise.resolve(current);
  listeners.forEach((cb) => cb(current));
  return current;
}
export function usePreferences() {
  const [value, setValue] = useState(current);
  useEffect(() => {
    listeners.add(setValue);
    void loadPreferences().catch(() => {});
    return () => {
      listeners.delete(setValue);
    };
  }, []);
  return value;
}
