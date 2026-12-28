"""An earlier version of scenario 4. The current one is graph_server_exits.py.

Does a REAL agent framework's own retry machinery double-fire an MCP tool?

No LLM: the node calls the tool directly, so the result is deterministic and free.
The failure is placed AFTER the tool call: the side effect commits, the tool returns, and
something later in the same node blows up.
"""
import asyncio, json, os, pathlib, sys
from typing import TypedDict
from langgraph.graph import StateGraph, START, END
from langgraph.types import RetryPolicy
from langchain_mcp_adapters.client import MultiServerMCPClient

LEDGER = os.environ["LEDGER"]
pathlib.Path(LEDGER).write_text("")
attempts = 0

class S(TypedDict):
    done: bool

async def main():
    # SERVER=v2 points the same graph at the TypeScript SDK 2.x server in ../v2.
    if os.environ.get("SERVER") == "v2":
        server = {"command": "node", "args": ["--import", "tsx", "server.ts"],
                  "cwd": str(pathlib.Path(__file__).resolve().parent.parent / "v2")}
    else:
        server = {"command": sys.executable, "args": ["mcp_server.py"]}
    client = MultiServerMCPClient({
        "billing": {**server, "transport": "stdio", "env": {**os.environ, "LEDGER": LEDGER}}
    })
    tools = await client.get_tools()
    charge = next(t for t in tools if t.name == "charge")
    print(f"[client] tool {charge.name!r} metadata as surfaced to the agent: {charge.metadata}")

    async def bill_node(state: S) -> S:
        global attempts
        attempts += 1
        print(f"[client] node attempt {attempts}: calling charge")
        out = await charge.ainvoke({"amount": 100})
        print(f"[client] tool returned: {out!r}")
        # Anything after the side effect that can fail: a receipt write, a second
        # tool call, a parse, a rate limit. LangGraph retries the NODE, not the step.
        if attempts < 3:
            # Raised by hand. LangGraph's DEFAULT retry predicate retries it, no override
            # needed. A dropped MCP connection raises McpError: see graph_server_exits.py.
            raise ConnectionError("MCP transport closed after the charge committed")
        return {"done": True}

    g = StateGraph(S)
    g.add_node("bill", bill_node, retry_policy=RetryPolicy(max_attempts=3, initial_interval=0.05))  # default retry_on
    g.add_edge(START, "bill"); g.add_edge("bill", END)
    app = g.compile()

    await app.ainvoke({"done": False})

    lines = [l for l in pathlib.Path(LEDGER).read_text().strip().split("\n") if l]
    print("[client] === LEDGER ===")
    for l in lines: print("   " + l)
    print(f"[client] RESULT {json.dumps({'logicalInvocations': 1, 'nodeAttempts': attempts, 'actualCharges': len(lines), 'doubleFired': len(lines) > 1})}")

asyncio.run(main())
