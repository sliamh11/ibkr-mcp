import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { IBKRClient } from "../ibkr/client.js";

export function registerMarketDataTools(
  server: McpServer,
  client: IBKRClient
) {
  server.tool(
    "search_contract",
    "Search for a contract by symbol. Returns contract IDs needed for other tools.",
    {
      symbol: z.string().describe("Stock symbol to search for (e.g. AAPL, MSFT)"),
    },
    async ({ symbol }) => {
      const contracts = await client.searchContract(symbol);

      if (contracts.length === 0) {
        return {
          content: [
            {
              type: "text" as const,
              text: `No contracts found for "${symbol}".`,
            },
          ],
        };
      }

      return {
        content: [
          { type: "text" as const, text: JSON.stringify(contracts, null, 2) },
        ],
      };
    }
  );

  server.tool(
    "get_quote",
    "Get real-time market quote for one or more contracts by conid",
    {
      conids: z
        .array(z.number())
        .min(1)
        .max(20)
        .describe("Array of contract IDs (use search_contract to find them)"),
    },
    async ({ conids }) => {
      // IBKR market data requires a subscription "warm-up" — first call
      // may return partial data. We call twice with a short delay.
      await client.getQuote(conids);
      await new Promise((r) => setTimeout(r, 1000));
      const quotes = await client.getQuote(conids);

      return {
        content: [
          { type: "text" as const, text: JSON.stringify(quotes, null, 2) },
        ],
      };
    }
  );
}
