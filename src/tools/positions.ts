import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { IBKRClient } from "../ibkr/client.js";

export function registerPositionTools(server: McpServer, client: IBKRClient) {
  server.tool(
    "get_positions",
    "Get all open positions with P&L, market value, and average cost",
    {},
    async () => {
      const positions = await client.getPositions();

      if (positions.length === 0) {
        return {
          content: [{ type: "text" as const, text: "No open positions." }],
        };
      }

      // Compute totals
      const totalUnrealized = positions.reduce(
        (sum, p) => sum + p.unrealizedPnl,
        0
      );
      const totalRealized = positions.reduce(
        (sum, p) => sum + p.realizedPnl,
        0
      );
      const totalMktValue = positions.reduce(
        (sum, p) => sum + p.mktValue,
        0
      );

      const summary = {
        positions: positions.map((p) => ({
          symbol: p.contractDesc,
          qty: p.position,
          avgPrice: round(p.avgPrice),
          mktPrice: round(p.mktPrice),
          mktValue: round(p.mktValue),
          unrealizedPnl: round(p.unrealizedPnl),
          realizedPnl: round(p.realizedPnl),
          currency: p.currency,
        })),
        totals: {
          marketValue: round(totalMktValue),
          unrealizedPnl: round(totalUnrealized),
          realizedPnl: round(totalRealized),
          positionCount: positions.length,
        },
      };

      return {
        content: [
          { type: "text" as const, text: JSON.stringify(summary, null, 2) },
        ],
      };
    }
  );
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}
