// The same charge server as ../server.ts and ../http-server.ts, on the v2 SDK packages.
// `node --import tsx server.ts` serves stdio; `HTTP_PORT=41199 node --import tsx server.ts`
// serves Streamable HTTP on 127.0.0.1. Both accept 2026-07-28 and 2025-era clients.
import { createMcpHandler, inputRequired, Server } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { toNodeHandler } from "@modelcontextprotocol/node";
import { appendFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";

const LEDGER = process.env.LEDGER!;
const DELAY_MS = Number(process.env.DELAY_MS ?? 3000);
const log = (m: string, o: unknown = {}) => process.stderr.write(`[server] ${m} ${JSON.stringify(o)}\n`);

const annotations = { idempotentHint: false, destructiveHint: true, readOnlyHint: false };
const inputSchema = { type: "object" as const, properties: { amount: { type: "number" } }, required: ["amount"] };
const done = new Map<string, string>(); // only used by charge-with-state

const buildServer = ({ era }: { era: string }) => {
  const server = new Server({ name: "charge-server", version: "0.0.0" }, { capabilities: { tools: {} } });
  server.setRequestHandler("tools/list", async () => ({
    tools: [
      { name: "charge", description: "Charge a card. NOT idempotent.", inputSchema, annotations },
      { name: "charge-with-state", description: "Charges once per requestState it issued.", inputSchema, annotations },
    ],
  }));
  server.setRequestHandler("tools/call", async (req, ctx) => {
    const reqId = String(ctx.mcpReq.id);
    const amount = (req.params.arguments as any)?.amount ?? 0;
    const state = ctx.mcpReq.requestState<string>();
    log("handler sees", { era, reqId, params: req.params, _meta: ctx.mcpReq._meta, requestState: state });
    if (req.params.name === "charge-with-state") {
      // A real server must sign this value: it comes back as untrusted input.
      if (!state) return inputRequired({ requestState: randomUUID() });
      if (done.has(state)) return { content: [{ type: "text", text: done.get(state)! }] };
      done.set(state, `charged ${amount}`);
    }
    // ---- THE SIDE EFFECT. Commits immediately, before any slow work. ----
    appendFileSync(LEDGER, JSON.stringify({ at: Date.now(), amount, reqId }) + "\n");
    log("SIDE EFFECT COMMITTED", { reqId, amount });
    if (process.env.EXIT_AFTER_CHARGE) {
      log("exiting before the reply");
      process.exit(1);
    }
    await new Promise((r) => setTimeout(r, DELAY_MS));
    log("handler finishing", { reqId, aborted: ctx.mcpReq.signal.aborted });
    return { content: [{ type: "text", text: `charged ${amount}` }] };
  });
  return server;
};

if (process.env.HTTP_PORT) {
  const port = Number(process.env.HTTP_PORT);
  const handler = toNodeHandler(createMcpHandler(buildServer));
  createServer((req, res) => void handler(req, res)).listen(port, "127.0.0.1", () => log("listening", { port }));
} else {
  serveStdio(buildServer);
}
