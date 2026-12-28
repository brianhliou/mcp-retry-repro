# Scenario 4: LangGraph 1.2.11's default retry policy

```bash
uv venv && uv pip install langgraph==1.2.11 langchain-mcp-adapters==0.3.2 mcp==1.29.1
LEDGER=$PWD/ledger.jsonl .venv/bin/python graph_server_exits.py
```

A node calls the MCP tool directly. There is no LLM and no API key, so the run is
deterministic and free. The server writes the charge and exits before it replies. The client
raises `McpError: Connection closed`, and LangGraph runs the node again. Three attempts, three
charges, and then the graph raises `McpError`.

The script prints a result only if the fault landed: no call returned, and every failed call
had charged.

The node uses the default `RetryPolicy` with no `retry_on` override. The one setting changed is
`initial_interval`, to shorten the wait between attempts. The default rule, in
`langgraph/_internal/_retry.py`, returns `False` for a list of ordinary Python errors
(`ValueError`, `TypeError`, `RuntimeError` and others) and for `httpx` errors below 500.
Everything else gets `True`, and `McpError` isn't on the list.

## The earlier version

```bash
LEDGER=$PWD/ledger-graph.jsonl .venv/bin/python graph.py
```

In `graph.py` the tool returns, and then the node raises `ConnectionError` itself on the first
two attempts. The default rule retries `ConnectionError` by name. The third attempt succeeds, so
the graph finishes, with three charges.
