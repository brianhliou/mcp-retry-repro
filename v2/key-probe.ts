// What reaches a tools/call handler on SDK 2.6.0, protocol 2026-07-28, when a key is attached?
// Cases 1 and 2 match ../key-probe.ts. Case 3 sends a server-issued requestState twice.
// Case 4 retries the same tool with plain callTool(), which starts over without it.
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { readFileSync, writeFileSync } from "node:fs";

const LEDGER = process.env.LEDGER!;
writeFileSync(LEDGER, "");
const count = () => readFileSync(LEDGER, "utf8").split("\n").filter(Boolean).length;
const env = { ...process.env, LEDGER, DELAY_MS: "1500" } as Record<string, string>;
const connect = async (autoFulfill: boolean) => {
  const c = new Client({ name: "probe", version: "0.0.0" }, {
    versionNegotiation: { mode: { pin: "2026-07-28" } }, inputRequired: { autoFulfill },
  });
  await c.connect(new StdioClientTransport({ command: "node", args: ["--import", "tsx", "server.ts"], env, stderr: "inherit" }));
  return c;
};
const mustTimeOut = async (p: Promise<unknown>) => {
  const code = await p.then(() => "SUCCEEDED", (e: any) => e?.code);
  if (code !== "REQUEST_TIMEOUT") { console.error(`INVALID RUN: ${code}`); process.exit(1); }
};
const client = await connect(false);

const call = { name: "charge", arguments: { amount: 100 } };
console.log("[client] 1. top-level idempotencyKey");
await client.callTool({ ...call, idempotencyKey: "k1" } as any);
console.log("[client] 2. private _meta key");
await client.callTool({ ...call, _meta: { "com.example/idempotency-key": "k1" } });

console.log("[client] 3. server-issued requestState, sent twice");
const before = count();
const send = (requestState?: string, timeout = 30000) => client.request(
  { method: "tools/call", params: { name: "charge-with-state", arguments: { amount: 100 }, ...(requestState && { requestState }) } },
  { allowInputRequired: true, timeout }) as Promise<any>;
const { requestState } = await send();
await mustTimeOut(send(requestState, 500));
const again = await send(requestState);
console.log("[client] RESULT", JSON.stringify({ case: 3, retry: again.content, actualCharges: count() - before }));
await client.close();

console.log("[client] 4. same tool, retried with plain callTool()");
const auto = await connect(true);
const start = count();
const stateful = { name: "charge-with-state", arguments: { amount: 100 } };
await mustTimeOut(auto.callTool(stateful, { timeout: 500 }));
await auto.callTool(stateful, { timeout: 30000 });
console.log("[client] RESULT", JSON.stringify({ case: 4, actualCharges: count() - start }));
await auto.close();
process.exit(0);
