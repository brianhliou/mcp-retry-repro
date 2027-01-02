# mcp-retry-repro

Reproductions of duplicate tool execution over the Model Context Protocol.

A tool call that fails on the client can still have completed on the server. If the
caller retries, the tool runs twice. MCP reserves no field for a client's deduplication key, so
a server has no standard way to recognize the second call as a repeat of the first.

Four scenarios, all with a tool that declares `idempotentHint: false`:

| # | Scenario | Transport | Retry issued by | Calls | Effects |
|---|---|---|---|---|---|
| 1 | Client timeout, then cancel | stdio | test harness | 1 | 2 |
| 2 | Server SIGKILL, restart | stdio | test harness | 1 | 2 |
| 3 | Client timeout, then cancel | Streamable HTTP | test harness | 1 | 2 |
| 4 | Server exits after charging, before it replies | stdio | LangGraph, default policy | 1 | 3 |

Scenarios 1 to 3 use a retry written by the harness. Scenario 4 uses LangGraph's default
`RetryPolicy`, with no `retry_on` override. The server writes the charge and exits before it
replies, so the client can't tell that it charged. The lost connection arrives as
`McpError: Connection closed`. LangGraph retries any error it doesn't recognize, so the node
runs again, and each attempt starts a new server, which charges and exits. After the third,
the graph raises `McpError`: the caller is told the run failed, and the ledger has three
charges.

Writeup: <https://brianhliou.com/posts/mcp-retry-safety/>

## Running

No API keys and no model calls. The "side effect" is a line appended to a ledger file. In
scenarios 1 to 3 the tool writes it and then sleeps. In scenario 4 the server writes it and
exits. The write comes first each time, so any later failure leaves it in place.

```bash
npm i @modelcontextprotocol/sdk@1.32.0 zod@4 tsx@4

# 1: client times out at 1s against a 3s tool, then retries
LEDGER=$PWD/ledger.jsonl DELAY_MS=3000 TIMEOUT_MS=1000 node --import tsx client.ts

# 2: SIGKILL the server after the write commits, restart, retry
LEDGER=$PWD/ledger2.jsonl node --import tsx client-restart.ts

# 3: same as 1, over Streamable HTTP on 127.0.0.1:41199 (the sleep lets the server start)
LEDGER=$PWD/ledger3.jsonl DELAY_MS=3000 node --import tsx http-server.ts &
sleep 2
LEDGER=$PWD/ledger3.jsonl TIMEOUT_MS=1000 node --import tsx http-client.ts
kill $!

# 4: the server exits after charging, LangGraph retries
cd langgraph
uv venv && uv pip install langgraph==1.2.11 langchain-mcp-adapters==0.3.2 mcp==1.29.1
LEDGER=$PWD/ledger.jsonl .venv/bin/python graph_server_exits.py
cd ..
```

[`langgraph/`](langgraph/) also has `graph.py`, an earlier version of scenario 4 where the
node raises `ConnectionError` itself after the tool returns. It charges three times too.

### On SDK 2.6.0 and protocol 2026-07-28

The 2.x SDK ships as separate packages (`@modelcontextprotocol/client` and
`@modelcontextprotocol/server`). [`v2/`](v2/) has scenarios 1 to 3 on them, with the client
pinned to 2026-07-28, and the server that scenario 4 calls here. Effects are unchanged: 2, 2, 2
and 3.

```bash
cd v2 && npm install
SCENARIO=1 LEDGER=$PWD/ledger1.jsonl node --import tsx client.ts
SCENARIO=2 LEDGER=$PWD/ledger2.jsonl node --import tsx client.ts
SCENARIO=3 LEDGER=$PWD/ledger3.jsonl node --import tsx client.ts

# 4: the same graph against the 2.6.0 server. langchain-mcp-adapters 0.3.2 requires
# mcp<2, so this one negotiates 2025-11-25.
cd ../langgraph && SERVER=v2 LEDGER=$PWD/ledger-v2.jsonl .venv/bin/python graph_server_exits.py
```

`key-probe.ts` (1.32.0) and `v2/key-probe.ts` (2.6.0) print what a `tools/call` handler
receives when the client attaches a key. Both SDKs drop an unknown top-level field and
deliver a private `_meta` key. On 2026-07-28 a server can also issue its own key as
`requestState` and recognize it when the client sends it again: that retry charges once. A
retry through plain `callTool()` starts over, gets a new value and charges twice.

## Versions

Pinned, because all of this moves weekly.

| Component | Version |
|---|---|
| `@modelcontextprotocol/sdk` | 1.32.0 |
| `mcp` (Python) | 1.29.1 |
| `langgraph` | 1.2.11 |
| `langchain-mcp-adapters` | 0.3.2 |
| Negotiated protocol version | 2025-11-25 |
| Node | 26.7.0 |

`LATEST_PROTOCOL_VERSION` in `@modelcontextprotocol/sdk` is `2025-11-25`, so the 1.x client
cannot negotiate the 2026-07-28 revision. These run on 2025-11-25. The scripts in `v2/`
pin their own versions and run on 2026-07-28. Every script here was last run on 2026-12-27,
on Node 26.11.1, with the same counts. Scenarios 1 to 3 and `key-probe.ts` were run again on
2027-01-01 on SDK 1.32.0, with the same results as on 1.30.0.

## If you extend this

Assert that the injected fault actually landed before counting anything.

An early version of scenario 2 spawned the server as `npx tsx server.ts`. That makes the
transport's child process `npx` and the server a grandchild, so the SIGKILL hit `npx`,
the server survived, attempt 1 succeeded, and the harness retried a successful call. It
reported two effects and proved nothing. Spawn `node --import tsx server.ts` so the child
is the server, and check that attempt 1 fails with `-32000 Connection closed` and that no
`handler finishing` line appears for the killed process.

A fault-injection harness that cannot prove its fault landed will manufacture the result
it was built to find.

## Related

- [SEP-3182: Request Idempotency](https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3182), closed 2026-08-23
- [MCP 2026-07-28 changelog](https://modelcontextprotocol.io/specification/2026-07-28/changelog)
- Sajjad Khan, [Resume Means Resume](https://arxiv.org/abs/2608.03836) (2026), conformance
  contract for checkpoint/interrupt/resume in workflow persistence layers

## License

MIT
