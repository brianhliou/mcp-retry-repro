import json, os, sys, time
from mcp.server.fastmcp import FastMCP

LEDGER = os.environ["LEDGER"]
mcp = FastMCP("charge-server")

@mcp.tool(annotations={"idempotentHint": False, "destructiveHint": True})
def charge(amount: float) -> str:
    """Charge a card. NOT idempotent."""
    with open(LEDGER, "a") as f:
        f.write(json.dumps({"at": time.time(), "amount": amount}) + "\n")
    print(f"[server] SIDE EFFECT COMMITTED amount={amount}", file=sys.stderr, flush=True)
    return f"charged {amount}"

if __name__ == "__main__":
    mcp.run(transport="stdio")
