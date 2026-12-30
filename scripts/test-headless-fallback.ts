import assert from "node:assert/strict";
import {
  requestWithHeadedFallback,
  type SyncTransport,
} from "../apps/webview2/src/headless-fallback";
const make = (responses: any[]) => {
  let hidden = true,
    windows = 0;
  const requests: Array<{ type: string; payload: any }> = [];
  const transport: SyncTransport = {
    isHeadless: () => hidden,
    reopenHeaded: async () => {
      hidden = false;
      windows++;
    },
    request: async (type, payload) => {
      requests.push({ type, payload });
      const value = responses.shift();
      if (value instanceof Error) throw value;
      return value;
    },
  };
  return { transport, requests, windows: () => windows };
};
async function main() {
  const success = make([{ sets: [{ id: "1" }] }]);
  await requestWithHeadedFallback("fetchSets", {}, success.transport);
  assert.equal(success.windows(), 0);
  const challenge = make([
    Object.assign(new Error("CAPTCHA"), { code: "HEADLESS_CHALLENGE" }),
    { sets: [{ id: "1" }] },
  ]);
  assert.equal(
    (await requestWithHeadedFallback("fetchSets", {}, challenge.transport)).sets
      .length,
    1,
  );
  assert.equal(challenge.windows(), 1);
  const partial = make([
    {
      results: [
        { id: "1", status: "ready", terms: ["kept"] },
        { id: "2", status: "error", errorCode: "HEADLESS_CHALLENGE" },
        { id: "3", status: "error" },
      ],
    },
    {
      results: [
        { id: "2", status: "ready" },
        { id: "3", status: "ready" },
      ],
    },
  ]);
  const merged = await requestWithHeadedFallback(
    "fetchBatch",
    { setIds: ["1", "2", "3"] },
    partial.transport,
  );
  assert.deepEqual(partial.requests[1].payload.setIds, ["2", "3"]);
  assert.deepEqual(
    merged.results.map((r: any) => r.id),
    ["1", "2", "3"],
  );
  assert.deepEqual(merged.results[0].terms, ["kept"]);
  const limited = make([
    Object.assign(new Error("429"), { code: "RATE_LIMITED" }),
  ]);
  await assert.rejects(
    requestWithHeadedFallback("fetchSets", {}, limited.transport),
    { code: "RATE_LIMITED" },
  );
  assert.equal(limited.windows(), 0);
  const denied = make([
    Object.assign(new Error("403"), { code: "ACCESS_DENIED" }),
    Object.assign(new Error("403 again"), { code: "ACCESS_DENIED" }),
  ]);
  await assert.rejects(
    requestWithHeadedFallback("fetchSets", {}, denied.transport),
    { code: "ACCESS_DENIED" },
  );
  assert.equal(denied.windows(), 1);
  console.log(
    "PASS: hidden success, one headed fallback, preserve completed sets, no 429 fallback, no repeated window loop",
  );
}
void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
