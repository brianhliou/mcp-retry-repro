# LangGraph 1.2.11 — framework-level retry double-fire

```
uv venv && uv pip install langgraph langchain-mcp-adapters mcp
LEDGER=$PWD/ledger.jsonl .venv/bin/python graph.py

# the server exits after the charge, before it replies: the client sees McpError
LEDGER=$PWD/ledger-exits.jsonl .venv/bin/python graph_server_exits.py
```

No LLM and no API key: the node calls the MCP tool directly, so the run is deterministic
and free. The failure is placed *after* the tool call — the realistic shape.

**Uses the DEFAULT `RetryPolicy`.** No `retry_on` override. `ConnectionError` is on
LangGraph's default retry list (`langgraph/_internal/_retry.py` checks it first, before the
exclusion list that would reject `RuntimeError`), and a dropped MCP transport is exactly a
`ConnectionError`. That is the whole point: nothing here is contrived.
