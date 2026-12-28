// Scenarios 1-3 on the v2 SDK, pinned to protocol 2026-07-28 (a pin never falls back).
//   SCENARIO=1  stdio, client times out, then retries
//   SCENARIO=2  stdio, server SIGKILLed after the write commits, restarted, retried
//   SCENARIO=3  Streamable HTTP, client times out, then retries
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const SCENARIO = process.env.SCENARIO ?? "1";
const LEDGER = process.env.LEDGER!;
const TIMEOUT_MS = Number(process.env.TIMEOUT_MS ?? 1000);
const PORT = "41199";
const log = (m: string, o: unknown = {}) => console.log(`[client] ${m} ${JSON.stringify(o)}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fail = (m: string) => { console.error(`INVALID RUN: ${m}`); http?.kill(); process.exit(1); };
writeFileSync(LEDGER, "");

const env = { ...process.env, LEDGER } as Record<string, string>;
const args = ["--import", "tsx", "server.ts"];
const http = SCENARIO === "3" ? spawn("node", args, { env: { ...env, HTTP_PORT: PORT }, stdio: "inherit" }) : undefined;
if (http) await sleep(2000);

const connect = async () => {
  const t = http
    ? new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${PORT}/mcp`))
    : new StdioClientTransport({ command: "node", args, env, stderr: "inherit" });
  const c = new Client({ name: "spike-client", version: "0.0.0" }, { versionNegotiation: { mode: { pin: "2026-07-28" } } });
  await c.connect(t);
  log("connected", { protocol: c.getNegotiatedProtocolVersion() });
  return { c, t };
};
const call = { name: "charge", arguments: { amount: 100 } };

let { c, t } = await connect();
if (SCENARIO !== "2") log("tool annotations as received by client", (await c.listTools()).tools[0].annotations);

// ---- ONE logical invocation: charge $100 ----
const expected = SCENARIO === "2" ? "CONNECTION_CLOSED" : "REQUEST_TIMEOUT";
log("attempt 1", { timeoutMs: SCENARIO === "2" ? 30000 : TIMEOUT_MS });
const first = c.callTool(call, { timeout: SCENARIO === "2" ? 30000 : TIMEOUT_MS })
  .then(() => "SUCCEEDED", (e: any) => { log("attempt 1 FAILED", { code: e?.code, message: e?.message }); return e?.code; });
if (SCENARIO === "2") {
  await sleep(1500); // the effect has committed by now
  log("SIGKILL the server process");
  process.kill((t as StdioClientTransport).pid!, "SIGKILL");
}
// Do not count anything unless the injected fault landed.
const outcome = await first;
if (outcome !== expected) fail(`attempt 1 was ${outcome}, expected ${expected}`);

log("retrying");
if (SCENARIO === "2") ({ c, t } = await connect());
const r = await c.callTool(call, { timeout: 30000 });
log("attempt 2 SUCCEEDED", r.content);

await sleep(1500);
const lines = readFileSync(LEDGER, "utf8").trim().split("\n").filter(Boolean);
lines.forEach((l) => console.log("   " + l));
log("RESULT", { scenario: Number(SCENARIO), logicalInvocations: 1, actualCharges: lines.length });
await c.close();
http?.kill();
process.exit(0);
