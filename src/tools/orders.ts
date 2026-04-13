import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { IBKRClient } from "../ibkr/client.js";
import { z } from "zod";

export function registerOrderTools(
  server: McpServer,
  client: IBKRClient,
  allowOrders: boolean
) {
  server.tool(
    "get_orders",
    "Get all orders (open, filled, cancelled) for the current session",
    {},
    async () => {
      const orders = await client.getOrders();

      if (orders.length === 0) {
        return {
          content: [
            { type: "text" as const, text: "No orders in current session." },
          ],
        };
      }

      const formatted = orders.map((o) => ({
        orderId: o.orderId,
        symbol: o.ticker,
        side: o.side,
        type: o.orderType,
        qty: o.quantity,
        filled: o.filledQuantity,
        price: o.price,
        avgFillPrice: o.avgPrice,
        status: o.status,
        time: o.lastExecutionTime,
      }));

      return {
        content: [
          { type: "text" as const, text: JSON.stringify(formatted, null, 2) },
        ],
      };
    }
  );

  // Order placement tools — gated behind IBKR_ALLOW_ORDERS
  server.tool(
    "place_order",
    "Place an order (requires IBKR_ALLOW_ORDERS=true). Supports market, limit, stop, and stop-limit orders.",
    {
      symbol: z.string().describe("Stock symbol (e.g. AAPL)"),
      conid: z.number().describe("IBKR contract ID"),
      side: z.enum(["BUY", "SELL"]).describe("Order side"),
      orderType: z
        .enum(["MKT", "LMT", "STP", "STP_LMT"])
        .describe("Order type"),
      quantity: z.number().positive().describe("Number of shares"),
      price: z
        .number()
        .optional()
        .describe("Limit price (required for LMT and STP_LMT)"),
      stopPrice: z
        .number()
        .optional()
        .describe("Stop price (required for STP and STP_LMT)"),
      tif: z
        .enum(["DAY", "GTC", "IOC"])
        .default("DAY")
        .describe("Time in force"),
    },
    async (params) => {
      if (!allowOrders) {
        return {
          content: [
            {
              type: "text" as const,
              text: "Order placement is disabled. Set IBKR_ALLOW_ORDERS=true to enable.\n\nThis is a safety feature — ensure you are using a paper trading account before enabling.",
            },
          ],
          isError: true,
        };
      }

      return {
        content: [
          {
            type: "text" as const,
            text: `Order placement is implemented but requires approval flow integration.\n\nProposed order:\n${JSON.stringify(params, null, 2)}\n\nThis will be connected to the approval flow in Phase 2.`,
          },
        ],
      };
    }
  );
}
