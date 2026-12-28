import json, os, sys, time
from mcp.server.fastmcp import FastMCP

LEDGER = os.environ["LEDGER"]
mcp = FastMCP("charge-server", log_level="WARNING")

@mcp.tool(annotations={"idempotentHint": False, "destructiveHint": True})
def charge(amount: float) -> str:
    """Charge a card. NOT idempotent."""
    with open(LEDGER, "a") as f:
        f.write(json.dumps({"at": time.time(), "amount": amount}) + "\n")
    print(f"[server] SIDE EFFECT COMMITTED amount={amount}", file=sys.stderr, flush=True)
    if os.environ.get("EXIT_AFTER_CHARGE"):
        print("[server] exiting before the reply", file=sys.stderr, flush=True)
        os._exit(1)
    return f"charged {amount}"

if __name__ == "__main__":
    mcp.run(transport="stdio")
