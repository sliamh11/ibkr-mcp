import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { IBKRClient } from "../ibkr/client.js";

export function registerAccountTools(server: McpServer, client: IBKRClient) {
  server.tool(
    "account_summary",
    "Get account summary: net liquidation, buying power, cash, excess liquidity",
    {},
    async () => {
      const summary = await client.getAccountSummary();
      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(summary, null, 2),
          },
        ],
      };
    }
  );

  server.tool(
    "auth_status",
    "Check if the IBKR gateway session is authenticated and active",
    {},
    async () => {
      const status = await client.checkAuth();
      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(status, null, 2),
          },
        ],
      };
    }
  );

  server.tool(
    "reauthenticate",
    "Trigger reauthentication with the IBKR gateway",
    {},
    async () => {
      const ok = await client.reauthenticate();
      return {
        content: [
          {
            type: "text" as const,
            text: ok
              ? "Reauthentication triggered. Wait a few seconds and check auth_status."
              : "Reauthentication failed. You may need to log in via the gateway UI.",
          },
        ],
      };
    }
  );
}
