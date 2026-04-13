/**
 * Order tools tests — CRITICAL safety tests.
 *
 * These are the most important tests in the suite. They verify:
 * - place_order is DISABLED by default
 * - Disabled place_order returns a descriptive error, not a crash
 * - Enabled place_order validates parameters
 * - get_orders handles various states
 */

import { describe, it, expect, vi } from "vitest";
import type { IBKRClient, Order } from "../../src/ibkr/client.js";

// ── Helpers ──────────────────────────────────────────────────

function mockClient(orders: Order[] = []): IBKRClient {
  return {
    getAccountSummary: vi.fn(),
    getPositions: vi.fn(),
    getOrders: vi.fn().mockResolvedValue(orders),
    searchContract: vi.fn(),
    getQuote: vi.fn(),
    checkAuth: vi.fn(),
    reauthenticate: vi.fn(),
    startTickle: vi.fn(),
    stopTickle: vi.fn(),
  } as unknown as IBKRClient;
}

interface CapturedTool {
  name: string;
  handler: (params: Record<string, unknown>) => Promise<unknown>;
}

async function registerAndCapture(
  client: IBKRClient,
  allowOrders: boolean
): Promise<CapturedTool[]> {
  const tools: CapturedTool[] = [];
  const mockServer = {
    tool: (
      name: string,
      _desc: string,
      _schema: unknown,
      handler: (params: Record<string, unknown>) => Promise<unknown>
    ) => {
      tools.push({ name, handler });
    },
  };
  const { registerOrderTools } = await import("../../src/tools/orders.js");
  registerOrderTools(mockServer as any, client, allowOrders);
  return tools;
}

function makeOrder(overrides: Partial<Order> = {}): Order {
  return {
    orderId: 12345,
    acctId: "U1234567",
    conid: 265598,
    ticker: "AAPL",
    side: "BUY",
    orderType: "LMT",
    price: 170.0,
    quantity: 10,
    filledQuantity: 0,
    status: "Submitted",
    ...overrides,
  };
}

// ── Tests ────────────────────────────────────────────────────

describe("order tools", () => {
  // ════════════════════════════════════════════════════════════
  //  TRADE EXECUTION SAFETY — CRITICAL
  // ════════════════════════════════════════════════════════════

  describe("place_order safety gate", () => {
    it("is DISABLED by default (allowOrders=false)", async () => {
      const tools = await registerAndCapture(mockClient(), false);
      const placeOrder = tools.find((t) => t.name === "place_order")!;

      const result = (await placeOrder.handler({
        symbol: "AAPL",
        conid: 265598,
        side: "BUY",
        orderType: "MKT",
        quantity: 10,
        tif: "DAY",
      })) as { content: { text: string }[]; isError?: boolean };

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain(
        "Order placement is disabled"
      );
      expect(result.content[0].text).toContain("IBKR_ALLOW_ORDERS=true");
    });

    it("returns descriptive error, not a crash, when disabled", async () => {
      const tools = await registerAndCapture(mockClient(), false);
      const placeOrder = tools.find((t) => t.name === "place_order")!;

      // Should NOT throw — it returns an error result
      const result = (await placeOrder.handler({
        symbol: "AAPL",
        conid: 265598,
        side: "BUY",
        orderType: "MKT",
        quantity: 10,
        tif: "DAY",
      })) as { content: { text: string }[]; isError?: boolean };

      expect(result).toBeDefined();
      expect(result.content).toBeDefined();
      expect(result.content).toHaveLength(1);
      expect(result.isError).toBe(true);
    });

    it("warns about paper trading safety", async () => {
      const tools = await registerAndCapture(mockClient(), false);
      const placeOrder = tools.find((t) => t.name === "place_order")!;

      const result = (await placeOrder.handler({
        symbol: "AAPL",
        conid: 265598,
        side: "BUY",
        orderType: "MKT",
        quantity: 10,
        tif: "DAY",
      })) as { content: { text: string }[] };

      expect(result.content[0].text).toContain("paper trading");
    });

    it("allows orders when IBKR_ALLOW_ORDERS=true", async () => {
      const tools = await registerAndCapture(mockClient(), true);
      const placeOrder = tools.find((t) => t.name === "place_order")!;

      const result = (await placeOrder.handler({
        symbol: "AAPL",
        conid: 265598,
        side: "BUY",
        orderType: "LMT",
        quantity: 10,
        price: 170.0,
        tif: "DAY",
      })) as { content: { text: string }[]; isError?: boolean };

      // Should NOT have isError when orders are enabled
      expect(result.isError).toBeUndefined();
      expect(result.content[0].text).toContain("Proposed order");
    });
  });

  describe("place_order parameter validation (when enabled)", () => {
    it("accepts BUY side", async () => {
      const tools = await registerAndCapture(mockClient(), true);
      const placeOrder = tools.find((t) => t.name === "place_order")!;

      const result = (await placeOrder.handler({
        symbol: "AAPL",
        conid: 265598,
        side: "BUY",
        orderType: "MKT",
        quantity: 10,
        tif: "DAY",
      })) as { content: { text: string }[] };

      const text = result.content[0].text;
      expect(text).toContain('"side": "BUY"');
    });

    it("accepts SELL side", async () => {
      const tools = await registerAndCapture(mockClient(), true);
      const placeOrder = tools.find((t) => t.name === "place_order")!;

      const result = (await placeOrder.handler({
        symbol: "AAPL",
        conid: 265598,
        side: "SELL",
        orderType: "MKT",
        quantity: 5,
        tif: "DAY",
      })) as { content: { text: string }[] };

      const text = result.content[0].text;
      expect(text).toContain('"side": "SELL"');
    });

    it("accepts all supported order types", async () => {
      const tools = await registerAndCapture(mockClient(), true);
      const placeOrder = tools.find((t) => t.name === "place_order")!;

      for (const orderType of ["MKT", "LMT", "STP", "STP_LMT"]) {
        const result = (await placeOrder.handler({
          symbol: "AAPL",
          conid: 265598,
          side: "BUY",
          orderType,
          quantity: 1,
          price: orderType === "LMT" || orderType === "STP_LMT" ? 170 : undefined,
          stopPrice: orderType === "STP" || orderType === "STP_LMT" ? 165 : undefined,
          tif: "DAY",
        })) as { content: { text: string }[]; isError?: boolean };

        expect(result.isError).toBeUndefined();
      }
    });

    it("includes all parameters in proposed order output", async () => {
      const tools = await registerAndCapture(mockClient(), true);
      const placeOrder = tools.find((t) => t.name === "place_order")!;

      const params = {
        symbol: "TSLA",
        conid: 76792991,
        side: "BUY",
        orderType: "STP_LMT",
        quantity: 25,
        price: 245.0,
        stopPrice: 240.0,
        tif: "GTC",
      };

      const result = (await placeOrder.handler(params)) as {
        content: { text: string }[];
      };

      const text = result.content[0].text;
      expect(text).toContain('"symbol": "TSLA"');
      expect(text).toContain('"quantity": 25');
      expect(text).toContain('"price": 245');
      expect(text).toContain('"stopPrice": 240');
      expect(text).toContain('"tif": "GTC"');
    });

    it("accepts all time-in-force values", async () => {
      const tools = await registerAndCapture(mockClient(), true);
      const placeOrder = tools.find((t) => t.name === "place_order")!;

      for (const tif of ["DAY", "GTC", "IOC"]) {
        const result = (await placeOrder.handler({
          symbol: "AAPL",
          conid: 265598,
          side: "BUY",
          orderType: "MKT",
          quantity: 1,
          tif,
        })) as { content: { text: string }[]; isError?: boolean };

        expect(result.isError).toBeUndefined();
      }
    });
  });

  describe("place_order tool registration", () => {
    it("is always registered (even when disabled)", async () => {
      const tools = await registerAndCapture(mockClient(), false);
      const placeOrder = tools.find((t) => t.name === "place_order");
      expect(placeOrder).toBeDefined();
    });

    it("registers both get_orders and place_order", async () => {
      const tools = await registerAndCapture(mockClient(), false);
      const names = tools.map((t) => t.name);
      expect(names).toContain("get_orders");
      expect(names).toContain("place_order");
    });
  });

  // ════════════════════════════════════════════════════════════
  //  get_orders
  // ════════════════════════════════════════════════════════════

  describe("get_orders", () => {
    it("returns 'No orders' for empty session", async () => {
      const tools = await registerAndCapture(mockClient([]), false);
      const getOrders = tools.find((t) => t.name === "get_orders")!;

      const result = (await getOrders.handler({})) as {
        content: { text: string }[];
      };

      expect(result.content[0].text).toBe("No orders in current session.");
    });

    it("formats orders with correct field mapping", async () => {
      const orders = [
        makeOrder({
          orderId: 100,
          ticker: "AAPL",
          side: "BUY",
          orderType: "LMT",
          quantity: 10,
          filledQuantity: 0,
          price: 170.0,
          status: "Submitted",
        }),
      ];

      const tools = await registerAndCapture(mockClient(orders), false);
      const getOrders = tools.find((t) => t.name === "get_orders")!;

      const result = (await getOrders.handler({})) as {
        content: { text: string }[];
      };

      const parsed = JSON.parse(result.content[0].text);
      expect(parsed).toHaveLength(1);
      expect(parsed[0].orderId).toBe(100);
      expect(parsed[0].symbol).toBe("AAPL");
      expect(parsed[0].side).toBe("BUY");
      expect(parsed[0].type).toBe("LMT");
      expect(parsed[0].qty).toBe(10);
      expect(parsed[0].filled).toBe(0);
      expect(parsed[0].price).toBe(170.0);
      expect(parsed[0].status).toBe("Submitted");
    });

    it("includes avgFillPrice for filled orders", async () => {
      const orders = [
        makeOrder({
          status: "Filled",
          filledQuantity: 10,
          avgPrice: 172.35,
          lastExecutionTime: "20240115-14:30:00",
        }),
      ];

      const tools = await registerAndCapture(mockClient(orders), false);
      const getOrders = tools.find((t) => t.name === "get_orders")!;

      const result = (await getOrders.handler({})) as {
        content: { text: string }[];
      };

      const parsed = JSON.parse(result.content[0].text);
      expect(parsed[0].avgFillPrice).toBe(172.35);
      expect(parsed[0].time).toBe("20240115-14:30:00");
    });

    it("handles multiple orders of different statuses", async () => {
      const orders = [
        makeOrder({ orderId: 1, status: "Submitted" }),
        makeOrder({ orderId: 2, status: "Filled", filledQuantity: 10 }),
        makeOrder({ orderId: 3, status: "Cancelled" }),
      ];

      const tools = await registerAndCapture(mockClient(orders), false);
      const getOrders = tools.find((t) => t.name === "get_orders")!;

      const result = (await getOrders.handler({})) as {
        content: { text: string }[];
      };

      const parsed = JSON.parse(result.content[0].text);
      expect(parsed).toHaveLength(3);
      expect(parsed.map((o: { status: string }) => o.status)).toEqual([
        "Submitted",
        "Filled",
        "Cancelled",
      ]);
    });
  });
});
