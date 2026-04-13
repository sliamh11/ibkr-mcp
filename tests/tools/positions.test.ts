/**
 * Positions tool tests.
 *
 * Tests position listing, P&L totals computation, rounding,
 * and empty state handling.
 */

import { describe, it, expect, vi } from "vitest";
import type { IBKRClient, Position } from "../../src/ibkr/client.js";

// ── Helpers ──────────────────────────────────────────────────

function mockClient(
  positions: Position[] = []
): IBKRClient {
  return {
    getAccountSummary: vi.fn(),
    getPositions: vi.fn().mockResolvedValue(positions),
    getOrders: vi.fn(),
    searchContract: vi.fn(),
    getQuote: vi.fn(),
    checkAuth: vi.fn(),
    reauthenticate: vi.fn(),
    startTickle: vi.fn(),
    stopTickle: vi.fn(),
  } as unknown as IBKRClient;
}

async function getPositionsHandler(client: IBKRClient) {
  const tools: { name: string; handler: Function }[] = [];
  const mockServer = {
    tool: (name: string, _desc: string, _schema: unknown, handler: Function) => {
      tools.push({ name, handler });
    },
  };
  const { registerPositionTools } = await import(
    "../../src/tools/positions.js"
  );
  registerPositionTools(mockServer as any, client);
  return tools.find((t) => t.name === "get_positions")!.handler;
}

function makePosition(overrides: Partial<Position> = {}): Position {
  return {
    acctId: "U1234567",
    conid: 265598,
    contractDesc: "AAPL",
    position: 100,
    mktPrice: 175.5,
    mktValue: 17550,
    avgCost: 150.25,
    avgPrice: 150.25,
    unrealizedPnl: 2525,
    realizedPnl: 0,
    currency: "USD",
    ...overrides,
  };
}

// ── Tests ────────────────────────────────────────────────────

describe("positions tool", () => {
  describe("empty state", () => {
    it("returns 'No open positions' message", async () => {
      const client = mockClient([]);
      const handler = await getPositionsHandler(client);
      const result = (await handler({})) as {
        content: { type: string; text: string }[];
      };

      expect(result.content).toHaveLength(1);
      expect(result.content[0].text).toBe("No open positions.");
    });
  });

  describe("single position", () => {
    it("returns position with correct fields", async () => {
      const client = mockClient([makePosition()]);
      const handler = await getPositionsHandler(client);
      const result = (await handler({})) as {
        content: { type: string; text: string }[];
      };

      const parsed = JSON.parse(result.content[0].text);
      expect(parsed.positions).toHaveLength(1);
      expect(parsed.positions[0].symbol).toBe("AAPL");
      expect(parsed.positions[0].qty).toBe(100);
      expect(parsed.positions[0].avgPrice).toBe(150.25);
      expect(parsed.positions[0].mktPrice).toBe(175.5);
      expect(parsed.positions[0].mktValue).toBe(17550);
      expect(parsed.positions[0].unrealizedPnl).toBe(2525);
      expect(parsed.positions[0].realizedPnl).toBe(0);
      expect(parsed.positions[0].currency).toBe("USD");
    });

    it("computes correct totals for single position", async () => {
      const client = mockClient([makePosition()]);
      const handler = await getPositionsHandler(client);
      const result = (await handler({})) as {
        content: { type: string; text: string }[];
      };

      const parsed = JSON.parse(result.content[0].text);
      expect(parsed.totals.marketValue).toBe(17550);
      expect(parsed.totals.unrealizedPnl).toBe(2525);
      expect(parsed.totals.realizedPnl).toBe(0);
      expect(parsed.totals.positionCount).toBe(1);
    });
  });

  describe("multiple positions", () => {
    it("sums totals across all positions", async () => {
      const positions = [
        makePosition({
          contractDesc: "AAPL",
          mktValue: 17550,
          unrealizedPnl: 2525,
          realizedPnl: 100,
        }),
        makePosition({
          contractDesc: "MSFT",
          conid: 272093,
          mktValue: 20500,
          unrealizedPnl: 1500,
          realizedPnl: 200,
        }),
        makePosition({
          contractDesc: "GOOGL",
          conid: 208813720,
          mktValue: 15000,
          unrealizedPnl: -750,
          realizedPnl: 50,
        }),
      ];

      const client = mockClient(positions);
      const handler = await getPositionsHandler(client);
      const result = (await handler({})) as {
        content: { type: string; text: string }[];
      };

      const parsed = JSON.parse(result.content[0].text);
      expect(parsed.totals.marketValue).toBe(53050); // 17550 + 20500 + 15000
      expect(parsed.totals.unrealizedPnl).toBe(3275); // 2525 + 1500 + (-750)
      expect(parsed.totals.realizedPnl).toBe(350); // 100 + 200 + 50
      expect(parsed.totals.positionCount).toBe(3);
    });
  });

  describe("rounding", () => {
    it("rounds values to 2 decimal places", async () => {
      const client = mockClient([
        makePosition({
          avgPrice: 150.256,
          mktPrice: 175.504,
          mktValue: 17550.4321,
          unrealizedPnl: 2525.1289,
          realizedPnl: -100.556,
        }),
      ]);

      const handler = await getPositionsHandler(client);
      const result = (await handler({})) as {
        content: { type: string; text: string }[];
      };

      const parsed = JSON.parse(result.content[0].text);
      const pos = parsed.positions[0];
      expect(pos.avgPrice).toBe(150.26);
      expect(pos.mktPrice).toBe(175.5);
      expect(pos.mktValue).toBe(17550.43);
      expect(pos.unrealizedPnl).toBe(2525.13);
      expect(pos.realizedPnl).toBe(-100.56);
    });

    it("rounds totals to 2 decimal places", async () => {
      const client = mockClient([
        makePosition({ mktValue: 100.111, unrealizedPnl: 50.555, realizedPnl: 25.999 }),
        makePosition({ mktValue: 200.222, unrealizedPnl: -30.333, realizedPnl: 10.001 }),
      ]);

      const handler = await getPositionsHandler(client);
      const result = (await handler({})) as {
        content: { type: string; text: string }[];
      };

      const parsed = JSON.parse(result.content[0].text);
      // 100.111 + 200.222 = 300.333 → 300.33
      expect(parsed.totals.marketValue).toBe(300.33);
      // 50.555 + (-30.333) = 20.222 → 20.22
      expect(parsed.totals.unrealizedPnl).toBe(20.22);
      // 25.999 + 10.001 = 36.0 → 36
      expect(parsed.totals.realizedPnl).toBe(36);
    });
  });

  describe("negative P&L", () => {
    it("handles positions with losses", async () => {
      const client = mockClient([
        makePosition({
          contractDesc: "LOSING_STOCK",
          unrealizedPnl: -5000,
          realizedPnl: -2000,
        }),
      ]);

      const handler = await getPositionsHandler(client);
      const result = (await handler({})) as {
        content: { type: string; text: string }[];
      };

      const parsed = JSON.parse(result.content[0].text);
      expect(parsed.positions[0].unrealizedPnl).toBe(-5000);
      expect(parsed.totals.unrealizedPnl).toBe(-5000);
      expect(parsed.totals.realizedPnl).toBe(-2000);
    });
  });
});
