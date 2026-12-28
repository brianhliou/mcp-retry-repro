// What reaches a tools/call handler on SDK 1.30.0 when the client attaches a key?
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { CallToolRequestSchema } from "@modelcontextprotocol/sdk/types.js";

const server = new Server({ name: "probe", version: "0.0.0" }, { capabilities: { tools: {} } });
let seen: unknown;
server.setRequestHandler(CallToolRequestSchema, async (req) => { seen = req.params; return { content: [] }; });
const client = new Client({ name: "probe", version: "0.0.0" });
const [a, b] = InMemoryTransport.createLinkedPair();
await Promise.all([server.connect(a), client.connect(b)]);

const call = { name: "charge", arguments: { amount: 100 } };
await client.callTool({ ...call, idempotencyKey: "k1" } as any);
console.log("top-level idempotencyKey:", JSON.stringify(seen));
await client.callTool({ ...call, _meta: { "com.example/idempotency-key": "k1" } });
console.log("private _meta key:       ", JSON.stringify(seen));
process.exit(0);
