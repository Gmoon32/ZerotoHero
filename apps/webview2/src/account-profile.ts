export interface AccountProfile {
  userId?: string;
  name?: string;
  username?: string;
  avatarUrl?: string;
  email?: string;
}
/** Preserve known fields for the same account; never carry another account's avatar. */
export function mergeAccountProfile(
  previous: AccountProfile | undefined,
  incoming: unknown,
): AccountProfile | undefined {
  if (!incoming || typeof incoming !== "object") return undefined;
  const raw = incoming as Record<string, unknown>;
  const userId = String(raw.userId ?? "");
  if (!/^\d+$/.test(userId) || Number(userId) <= 0) return undefined;
  const sameAccount = previous?.userId
    ? previous.userId === userId
    : Boolean(previous?.username && previous.username === raw.username);
  const merged: AccountProfile = sameAccount
    ? { ...previous, userId }
    : { userId };
  for (const field of ["name", "username"] as const) {
    const value =
      typeof raw[field] === "string" ? raw[field].trim().slice(0, 160) : "";
    if (value && !/^(Người dùng Quizlet|Tài khoản Quizlet)$/i.test(value))
      merged[field] = value;
  }
  if (typeof raw.avatarUrl === "string" && raw.avatarUrl.trim()) {
    try {
      const url = new URL(raw.avatarUrl, "https://quizlet.com");
      if (url.protocol === "https:" && !url.username && !url.password)
        merged.avatarUrl = url.href;
    } catch {
      /* Keep the known avatar if a new value is malformed. */
    }
  }
  return merged;
}
