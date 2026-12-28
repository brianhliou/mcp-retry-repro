import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { appendFileSync } from "node:fs";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";

const LEDGER = process.env.LEDGER!;
const DELAY_MS = Number(process.env.DELAY_MS ?? 3000);
const log = (m: string, o: unknown = {}) => process.stderr.write(`[server] ${m} ${JSON.stringify(o)}\n`);

const server = new Server({ name: "charge-http", version: "0.0.0" }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [{ name: "charge", description: "Charge a card. NOT idempotent.",
    inputSchema: { type: "object", properties: { amount: { type: "number" } }, required: ["amount"] },
    annotations: { idempotentHint: false, destructiveHint: true } }],
}));
server.setRequestHandler(CallToolRequestSchema, async (req, extra) => {
  const amount = (req.params.arguments as any)?.amount ?? 0;
  appendFileSync(LEDGER, JSON.stringify({ at: Date.now(), amount, reqId: String(extra.requestId) }) + "\n");
  log("SIDE EFFECT COMMITTED", { reqId: String(extra.requestId) });
  await new Promise((r) => setTimeout(r, DELAY_MS));
  log("handler finishing", { reqId: String(extra.requestId), aborted: extra.signal.aborted });
  return { content: [{ type: "text", text: `charged ${amount}` }] };
});

const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: () => randomUUID() });
await server.connect(transport);
createServer(async (req, res) => {
  let body: any;
  if (req.method === "POST") {
    const chunks: Buffer[] = []; for await (const c of req) chunks.push(c as Buffer);
    const raw = Buffer.concat(chunks).toString();
    body = raw ? JSON.parse(raw) : undefined;
    if (body) log("<<< INBOUND", body);
  }
  req.on("aborted", () => log("!!! HTTP REQUEST ABORTED BY CLIENT", {}));
  await transport.handleRequest(req as any, res as any, body);
}).listen(41199, "127.0.0.1", () => log("listening", { port: 41199, delayMs: DELAY_MS }));
