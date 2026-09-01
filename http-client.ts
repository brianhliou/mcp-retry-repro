import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { readFileSync, writeFileSync } from "node:fs";
const LEDGER = process.env.LEDGER!;
const TIMEOUT_MS = Number(process.env.TIMEOUT_MS ?? 1000);
const log = (m: string, o: unknown = {}) => console.log(`[client] ${m} ${JSON.stringify(o)}`);
writeFileSync(LEDGER, "");

const client = new Client({ name: "spike-http", version: "0.0.0" });
await client.connect(new StreamableHTTPClientTransport(new URL("http://127.0.0.1:41199/mcp")));
log("connected; server protocol", (client as any).getServerVersion?.());

log("attempt 1", { timeoutMs: TIMEOUT_MS });
try { await client.callTool({ name: "charge", arguments: { amount: 100 } }, undefined, { timeout: TIMEOUT_MS }); log("attempt 1 SUCCEEDED"); }
catch (e: any) { log("attempt 1 FAILED", { code: e?.code, message: e?.message }); }
log("retrying");
try { const r = await client.callTool({ name: "charge", arguments: { amount: 100 } }, undefined, { timeout: 30000 }); log("attempt 2 SUCCEEDED", r.content); }
catch (e: any) { log("attempt 2 FAILED", { code: e?.code, message: e?.message }); }

await new Promise((r) => setTimeout(r, 1500));
const lines = readFileSync(LEDGER, "utf8").trim().split("\n").filter(Boolean);
log("=== LEDGER ==="); lines.forEach((l) => console.log("   " + l));
log("RESULT", { logicalInvocations: 1, actualCharges: lines.length, doubleFired: lines.length > 1 });
process.exit(0);
