import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { IBKRClient } from "./ibkr/client.js";
import { loadConfig } from "./config.js";
import { registerAccountTools } from "./tools/account.js";
import { registerPositionTools } from "./tools/positions.js";
import { registerOrderTools } from "./tools/orders.js";
import { registerMarketDataTools } from "./tools/market-data.js";

export function createServer() {
  const config = loadConfig();

  const server = new McpServer({
    name: "ibkr-mcp",
    version: "0.1.0",
  });

  const client = new IBKRClient(config);

  // Register all tool groups
  registerAccountTools(server, client);
  registerPositionTools(server, client);
  registerOrderTools(server, client, config.IBKR_ALLOW_ORDERS);
  registerMarketDataTools(server, client);

  // Keep the gateway session alive
  client.startTickle();

  // Log mode on startup
  const mode = config.IBKR_PAPER ? "PAPER" : "LIVE";
  const orders = config.IBKR_ALLOW_ORDERS ? "ENABLED" : "DISABLED";
  console.error(
    `ibkr-mcp started — mode: ${mode}, orders: ${orders}, account: ${config.IBKR_ACCOUNT_ID}`
  );

  return { server, client };
}
