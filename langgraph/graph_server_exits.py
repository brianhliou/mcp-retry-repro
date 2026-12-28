"""Scenario 4 with a server that really exits after charging.

graph.py raises ConnectionError by hand after the tool has returned. Here nothing is
raised by hand: the server writes the charge and exits before it replies, so the
client gets whatever error the MCP stack gives for a lost connection.
"""
import asyncio, json, os, pathlib, sys
from typing import TypedDict
from langgraph.graph import StateGraph, START, END
from langgraph.types import RetryPolicy
from langchain_mcp_adapters.client import MultiServerMCPClient

# Line-buffered, so these lines and the server's stderr interleave as they happen.
sys.stdout.reconfigure(line_buffering=True)

LEDGER = os.environ["LEDGER"]
pathlib.Path(LEDGER).write_text("")
errors: list[Exception] = []
returned = 0

class S(TypedDict):
    done: bool

async def main():
    # SERVER=v2 points the same graph at the TypeScript SDK 2.x server in ../v2.
    here = pathlib.Path(__file__).resolve().parent
    if os.environ.get("SERVER") == "v2":
        server = {"command": "node", "args": ["--import", "tsx", "server.ts"], "cwd": str(here.parent / "v2")}
    else:
        server = {"command": sys.executable, "args": ["mcp_server.py"], "cwd": str(here)}
    env = {**os.environ, "LEDGER": LEDGER, "EXIT_AFTER_CHARGE": "1"}
    client = MultiServerMCPClient({"billing": {**server, "transport": "stdio", "env": env}})
    charge = next(t for t in await client.get_tools() if t.name == "charge")
    print(f"[client] tool {charge.name!r} metadata as surfaced to the agent: {charge.metadata}")

    async def bill_node(state: S) -> S:
        global returned
        attempt = len(errors) + 1
        print(f"[client] node attempt {attempt}: calling charge")
        try:
            await charge.ainvoke({"amount": 100})
        except Exception as exc:
            errors.append(exc)
            print(f"[client] node attempt {attempt} FAILED {type(exc).__name__}: {exc}")
            raise
        returned += 1
        return {"done": True}

    g = StateGraph(S)
    g.add_node("bill", bill_node, retry_policy=RetryPolicy(max_attempts=3, initial_interval=0.05))  # default retry_on
    g.add_edge(START, "bill"); g.add_edge("bill", END)
    try:
        await g.compile().ainvoke({"done": False})
        outcome = "finished"
    except Exception as exc:
        outcome = f"raised {type(exc).__name__}"

    lines = [l for l in pathlib.Path(LEDGER).read_text().strip().split("\n") if l]
    print("[client] === LEDGER ===")
    for l in lines: print("   " + l)
    # The fault has to have landed: no call returned, and every failed one had charged.
    if returned or not errors or len(errors) != len(lines):
        sys.exit(f"[client] INVALID RUN: {returned} calls returned, {len(errors)} failed, {len(lines)} charges")
    print(f"[client] RESULT {json.dumps({'logicalInvocations': 1, 'nodeAttempts': len(errors), 'actualCharges': len(lines), 'doubleFired': len(lines) > 1, 'errorSeen': type(errors[0]).__name__, 'graph': outcome})}")

asyncio.run(main())
