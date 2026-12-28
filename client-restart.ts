// Scenario 2: restart and retry over stdio, as the 2026-07-28 spec advises. This script runs
// on 2025-11-25, which gives no advice for a server that dies mid-call.
// "If the server process exits unexpectedly, the client SHOULD restart it. Because the
//  protocol is stateless, any in-flight requests are simply lost and the client can retry
//  them against the fresh process."
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { readFileSync, writeFileSync } from "node:fs";

const LEDGER = process.env.LEDGER!;
const log = (m: string, o: unknown = {}) => console.log(`[client] ${m} ${JSON.stringify(o)}`);
writeFileSync(LEDGER, "");

const spawn = async () => {
  const t = new StdioClientTransport({
    command: "node", args: ["--import", "tsx", "server.ts"],
    env: { ...process.env, LEDGER, DELAY_MS: "4000" } as Record<string, string>,
    stderr: "inherit",
  });
  const c = new Client({ name: "spike-client", version: "0.0.0" });
  await c.connect(t);
  console.log(`[client] spawned server pid=${(t as any).pid}`);
  return { c, t };
};

let { c, t } = await spawn();
log("attempt 1 — will crash the server mid-flight, AFTER the effect commits");
const inflight = c.callTool({ name: "charge", arguments: { amount: 100 } }, undefined, { timeout: 30000 })
  .then(() => log("attempt 1 resolved"))
  .catch((e: any) => log("attempt 1 FAILED", { code: e?.code, message: e?.message }));

await new Promise((r) => setTimeout(r, 1500)); // effect has committed by now
log("SIGKILL the server process (models a crash / OOM / deploy)");
process.kill((t as any).pid, "SIGKILL");
await inflight;

// Spec: restart and retry. Nothing says the in-flight request may have committed.
log("restarting per spec guidance and retrying");
({ c, t } = await spawn());
const r = await c.callTool({ name: "charge", arguments: { amount: 100 } }, undefined, { timeout: 30000 });
log("attempt 2 SUCCEEDED", r.content);

await new Promise((r) => setTimeout(r, 500));
const lines = readFileSync(LEDGER, "utf8").trim().split("\n").filter(Boolean);
log("=== LEDGER ===");
lines.forEach((l) => console.log("   " + l));
log("RESULT", { logicalInvocations: 1, actualCharges: lines.length, doubleFired: lines.length > 1 });
await c.close();
process.exit(0);
