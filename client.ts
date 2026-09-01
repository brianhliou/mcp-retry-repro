// Drives the server the way an agent framework does: call with a timeout, then retry.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { readFileSync, writeFileSync } from "node:fs";

const LEDGER = process.env.LEDGER!;
const DELAY_MS = process.env.DELAY_MS ?? "3000";
const TIMEOUT_MS = Number(process.env.TIMEOUT_MS ?? 1000);
const log = (m: string, o: unknown = {}) => console.log(`[client] ${m} ${JSON.stringify(o)}`);

writeFileSync(LEDGER, "");

const transport = new StdioClientTransport({
  command: "npx", args: ["tsx", "server.ts"],
  env: { ...process.env, LEDGER, DELAY_MS } as Record<string, string>,
  stderr: "inherit",
});
const client = new Client({ name: "spike-client", version: "0.0.0" });
await client.connect(transport);

const tools = await client.listTools();
log("tool annotations as received by client", tools.tools[0].annotations);

// ---- ONE logical invocation: charge $100 ----
log("attempt 1", { timeoutMs: TIMEOUT_MS });
try {
  await client.callTool({ name: "charge", arguments: { amount: 100 } }, undefined, { timeout: TIMEOUT_MS });
  log("attempt 1 SUCCEEDED");
} catch (e: any) {
  log("attempt 1 FAILED", { code: e?.code, message: e?.message });
}

// The agent layer sees a failure and retries. Nothing tells it the first one committed.
log("retrying (this is what every agent framework does)");
try {
  const r = await client.callTool({ name: "charge", arguments: { amount: 100 } }, undefined, { timeout: 30000 });
  log("attempt 2 SUCCEEDED", r.content);
} catch (e: any) {
  log("attempt 2 FAILED", { code: e?.code, message: e?.message });
}

await new Promise((r) => setTimeout(r, 1500));
const lines = readFileSync(LEDGER, "utf8").trim().split("\n").filter(Boolean);
log("=== LEDGER ===");
lines.forEach((l) => console.log("   " + l));
log("RESULT", { logicalInvocations: 1, actualCharges: lines.length, doubleFired: lines.length > 1 });
await client.close();
process.exit(0);
