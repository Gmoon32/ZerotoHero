/** One visibility fallback, preserving results already fetched in the hidden session. */
export interface SyncTransport {
  isHeadless(): boolean;
  reopenHeaded(): Promise<void>;
  request(type: string, payload: any): Promise<any>;
}
const requiresWindow = (code?: string) =>
  code === "HEADLESS_CHALLENGE" || code === "ACCESS_DENIED";
export async function requestWithHeadedFallback(
  type: string,
  payload: any,
  transport: SyncTransport,
): Promise<any> {
  let first: any;
  try {
    first = await transport.request(type, payload);
  } catch (e) {
    if (
      !transport.isHeadless() ||
      !requiresWindow((e as { code?: string }).code)
    )
      throw e;
    await transport.reopenHeaded();
    return transport.request(type, payload);
  }
  const rows: any[] = first?.results ?? first?.data?.results ?? [];
  if (
    type !== "fetchBatch" ||
    !transport.isHeadless() ||
    !rows.some((row) => requiresWindow(row.errorCode))
  )
    return first;
  const ready = new Map(
    rows
      .filter((row) => row.status === "ready")
      .map((row) => [String(row.id), row]),
  );
  const remaining = payload.setIds.filter((id: string) => !ready.has(id));
  await transport.reopenHeaded();
  const second = await transport.request(type, {
    ...payload,
    setIds: remaining,
  });
  for (const row of second?.results ?? second?.data?.results ?? [])
    ready.set(String(row.id), row);
  const results = payload.setIds.map(
    (id: string) => ready.get(id) ?? rows.find((row) => String(row.id) === id),
  );
  return { ...second, results, data: { results, count: results.length } };
}
