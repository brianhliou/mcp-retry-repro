// Minimal MCP server whose tool has an observable, non-idempotent side effect.
// Models the realistic shape: the effect COMMITS first, slow work follows.
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { appendFileSync } from "node:fs";

const LEDGER = process.env.LEDGER!;
const DELAY_MS = Number(process.env.DELAY_MS ?? 3000);
const log = (m: string, o: unknown = {}) =>
  process.stderr.write(`[server] ${m} ${JSON.stringify(o)}\n`);

const server = new Server({ name: "charge-server", version: "0.0.0" }, { capabilities: { tools: {} } });

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [{
    name: "charge",
    description: "Charge a card. NOT idempotent.",
    inputSchema: { type: "object", properties: { amount: { type: "number" } }, required: ["amount"] },
    // Declared per spec (2025-03-26). Nothing is expected to read it.
    annotations: { idempotentHint: false, destructiveHint: true, readOnlyHint: false },
  }],
}));

server.setRequestHandler(CallToolRequestSchema, async (req, extra) => {
  const amount = (req.params.arguments as any)?.amount ?? 0;
  // ---- THE SIDE EFFECT. Commits immediately, before any slow work. ----
  appendFileSync(LEDGER, JSON.stringify({ at: Date.now(), amount, reqId: String(extra.requestId) }) + "\n");
  log("SIDE EFFECT COMMITTED", { reqId: String(extra.requestId), amount });

  // Slow work after the commit (settlement, receipt generation, whatever).
  await new Promise((r) => setTimeout(r, DELAY_MS));

  log("handler finishing", { reqId: String(extra.requestId), aborted: extra.signal.aborted });
  return { content: [{ type: "text", text: `charged ${amount}` }] };
});

const transport = new StdioServerTransport();
// Wire tap: log every inbound JSON-RPC message so cancellation is visible.
await server.connect(transport);
const origOnMessage = transport.onmessage!;
transport.onmessage = (msg: any, extra?: any) => {
  log("<<< INBOUND", msg);
  return origOnMessage.call(transport, msg, extra);
};
log("ready", { delayMs: DELAY_MS, ledger: LEDGER });
