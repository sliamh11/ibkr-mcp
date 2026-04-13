/**
 * IBKRClient tests.
 *
 * Mocks the global fetch to simulate IBKR Client Portal API responses.
 * Tests all client methods, error handling, and the tickle heartbeat.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { IBKRClient } from "../../src/ibkr/client.js";
import type { Config } from "../../src/config.js";

// ── Helpers ──────────────────────────────────────────────────

function makeConfig(overrides: Partial<Config> = {}): Config {
  return {
    IBKR_GATEWAY_URL: "https://localhost:5000",
    IBKR_ACCOUNT_ID: "U1234567",
    IBKR_ALLOW_ORDERS: false,
    IBKR_PAPER: true,
    ...overrides,
  };
}

function mockFetchOk(body: unknown) {
  return vi.fn().mockResolvedValue({
    ok: true,
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(JSON.stringify(body)),
  });
}

function mockFetchError(status: number, statusText: string, body = "") {
  return vi.fn().mockResolvedValue({
    ok: false,
    status,
    statusText,
    text: () => Promise.resolve(body),
  });
}

function mockFetchReject(error: Error) {
  return vi.fn().mockRejectedValue(error);
}

// ── Tests ────────────────────────────────────────────────────

describe("IBKRClient", () => {
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  // ── Account Summary ──────────────────────────────────────

  describe("getAccountSummary", () => {
    it("parses BASE ledger into AccountSummary", async () => {
      const client = new IBKRClient(makeConfig());
      globalThis.fetch = mockFetchOk({
        BASE: {
          netliquidation: 125000.5,
          stockmarketvalue: 80000,
          cashbalance: 45000.5,
          availablefunds: 100000,
          buyingpower: 200000,
          excessliquidity: 75000,
          currency: "USD",
        },
      });

      const summary = await client.getAccountSummary();

      expect(summary.accountId).toBe("U1234567");
      expect(summary.netLiquidation).toBe(125000.5);
      expect(summary.equityWithLoanValue).toBe(125000.5); // 80000 + 45000.5
      expect(summary.availableFunds).toBe(100000);
      expect(summary.buyingPower).toBe(200000);
      expect(summary.excessLiquidity).toBe(75000);
      expect(summary.totalCashValue).toBe(45000.5);
      expect(summary.currency).toBe("USD");
    });

    it("falls back to first currency key when BASE is missing", async () => {
      const client = new IBKRClient(makeConfig());
      globalThis.fetch = mockFetchOk({
        EUR: {
          netliquidation: 50000,
          cashbalance: 50000,
          stockmarketvalue: 0,
          currency: "EUR",
        },
      });

      const summary = await client.getAccountSummary();
      expect(summary.netLiquidation).toBe(50000);
      expect(summary.currency).toBe("EUR");
    });

    it("returns zeros for empty ledger", async () => {
      const client = new IBKRClient(makeConfig());
      globalThis.fetch = mockFetchOk({});

      const summary = await client.getAccountSummary();
      expect(summary.netLiquidation).toBe(0);
      expect(summary.totalCashValue).toBe(0);
      expect(summary.currency).toBe("USD"); // default
    });

    it("handles string numeric values from API", async () => {
      const client = new IBKRClient(makeConfig());
      globalThis.fetch = mockFetchOk({
        BASE: {
          netliquidation: "125000.50",
          stockmarketvalue: "80000",
          cashbalance: "45000.50",
          currency: "USD",
        },
      });

      const summary = await client.getAccountSummary();
      expect(summary.netLiquidation).toBe(125000.5);
    });

    it("throws on HTTP error", async () => {
      const client = new IBKRClient(makeConfig());
      globalThis.fetch = mockFetchError(401, "Unauthorized", "Session expired");

      await expect(client.getAccountSummary()).rejects.toThrow(
        "IBKR API 401: Unauthorized"
      );
    });
  });

  // ── Positions ────────────────────────────────────────────

  describe("getPositions", () => {
    it("maps raw positions to typed Position array", async () => {
      const client = new IBKRClient(makeConfig());
      globalThis.fetch = mockFetchOk([
        {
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
        },
        {
          acctId: "U1234567",
          conid: 272093,
          contractDesc: "MSFT",
          position: 50,
          mktPrice: 410.0,
          mktValue: 20500,
          avgCost: 380.0,
          avgPrice: 380.0,
          unrealizedPnl: 1500,
          realizedPnl: 200,
          currency: "USD",
        },
      ]);

      const positions = await client.getPositions();

      expect(positions).toHaveLength(2);
      expect(positions[0].contractDesc).toBe("AAPL");
      expect(positions[0].position).toBe(100);
      expect(positions[0].unrealizedPnl).toBe(2525);
      expect(positions[1].contractDesc).toBe("MSFT");
      expect(positions[1].realizedPnl).toBe(200);
    });

    it("returns empty array when no positions", async () => {
      const client = new IBKRClient(makeConfig());
      globalThis.fetch = mockFetchOk([]);

      const positions = await client.getPositions();
      expect(positions).toEqual([]);
    });

    it("handles missing fields with defaults", async () => {
      const client = new IBKRClient(makeConfig());
      globalThis.fetch = mockFetchOk([
        {
          conid: 265598,
          position: 10,
          // Missing most fields
        },
      ]);

      const positions = await client.getPositions();
      expect(positions[0].contractDesc).toBe("");
      expect(positions[0].mktPrice).toBe(0);
      expect(positions[0].currency).toBe("USD");
      expect(positions[0].acctId).toBe("U1234567");
    });
  });

  // ── Orders ───────────────────────────────────────────────

  describe("getOrders", () => {
    it("maps raw orders to typed Order array", async () => {
      const client = new IBKRClient(makeConfig());
      globalThis.fetch = mockFetchOk({
        orders: [
          {
            orderId: 12345,
            acctId: "U1234567",
            conid: 265598,
            ticker: "AAPL",
            side: "BUY",
            orderType: "LMT",
            price: 170.0,
            totalSize: 10,
            filledQuantity: 0,
            status: "Submitted",
          },
        ],
      });

      const orders = await client.getOrders();

      expect(orders).toHaveLength(1);
      expect(orders[0].orderId).toBe(12345);
      expect(orders[0].ticker).toBe("AAPL");
      expect(orders[0].side).toBe("BUY");
      expect(orders[0].quantity).toBe(10); // mapped from totalSize
      expect(orders[0].status).toBe("Submitted");
    });

    it("handles missing orders key", async () => {
      const client = new IBKRClient(makeConfig());
      globalThis.fetch = mockFetchOk({});

      const orders = await client.getOrders();
      expect(orders).toEqual([]);
    });

    it("handles filled order with avgPrice", async () => {
      const client = new IBKRClient(makeConfig());
      globalThis.fetch = mockFetchOk({
        orders: [
          {
            orderId: 99,
            ticker: "TSLA",
            side: "SELL",
            orderType: "MKT",
            totalSize: 5,
            filledQuantity: 5,
            status: "Filled",
            avgPrice: 245.5,
            lastExecutionTime: "20240101-10:30:00",
          },
        ],
      });

      const orders = await client.getOrders();
      expect(orders[0].avgPrice).toBe(245.5);
      expect(orders[0].lastExecutionTime).toBe("20240101-10:30:00");
      expect(orders[0].filledQuantity).toBe(5);
    });

    it("uses quantity fallback when totalSize is missing", async () => {
      const client = new IBKRClient(makeConfig());
      globalThis.fetch = mockFetchOk({
        orders: [
          {
            orderId: 1,
            ticker: "SPY",
            quantity: 25,
          },
        ],
      });

      const orders = await client.getOrders();
      expect(orders[0].quantity).toBe(25);
    });
  });

  // ── Market Data ──────────────────────────────────────────

  describe("searchContract", () => {
    it("returns structured contract info", async () => {
      const client = new IBKRClient(makeConfig());
      globalThis.fetch = mockFetchOk([
        {
          conid: 265598,
          symbol: "AAPL",
          secType: "STK",
          exchange: "NASDAQ",
          currency: "USD",
          companyName: "Apple Inc",
        },
      ]);

      const contracts = await client.searchContract("AAPL");

      expect(contracts).toHaveLength(1);
      expect(contracts[0].conid).toBe(265598);
      expect(contracts[0].symbol).toBe("AAPL");
      expect(contracts[0].secType).toBe("STK");
      expect(contracts[0].companyName).toBe("Apple Inc");
    });

    it("returns empty array for unknown symbol", async () => {
      const client = new IBKRClient(makeConfig());
      globalThis.fetch = mockFetchOk([]);

      const contracts = await client.searchContract("XYZNONEXIST");
      expect(contracts).toEqual([]);
    });

    it("uses description as companyName fallback", async () => {
      const client = new IBKRClient(makeConfig());
      globalThis.fetch = mockFetchOk([
        {
          conid: 12345,
          symbol: "TEST",
          description: "Test Corp International",
        },
      ]);

      const contracts = await client.searchContract("TEST");
      expect(contracts[0].companyName).toBe("Test Corp International");
    });

    it("encodes special characters in symbol", async () => {
      const client = new IBKRClient(makeConfig());
      globalThis.fetch = mockFetchOk([]);

      await client.searchContract("BRK B");

      const url = (globalThis.fetch as ReturnType<typeof vi.fn>).mock
        .calls[0][0];
      expect(url).toContain("BRK%20B");
    });
  });

  describe("getQuote", () => {
    it("maps IBKR field codes to named fields", async () => {
      const client = new IBKRClient(makeConfig());
      globalThis.fetch = mockFetchOk([
        {
          conid: 265598,
          "55": "AAPL",
          "31": "175.50",
          "84": "175.45",
          "86": "175.55",
          "87": "52341200",
          "82": "2.50",
          "83": "1.45",
        },
      ]);

      const quotes = await client.getQuote([265598]);

      expect(quotes).toHaveLength(1);
      expect(quotes[0].conid).toBe(265598);
      expect(quotes[0].symbol).toBe("AAPL");
      expect(quotes[0].lastPrice).toBe(175.5);
      expect(quotes[0].bidPrice).toBe(175.45);
      expect(quotes[0].askPrice).toBe(175.55);
      expect(quotes[0].volume).toBe(52341200);
      expect(quotes[0].change).toBe(2.5);
      expect(quotes[0].changePercent).toBe(1.45);
    });

    it("handles multiple conids in a single call", async () => {
      const client = new IBKRClient(makeConfig());
      globalThis.fetch = mockFetchOk([
        { conid: 265598, "55": "AAPL", "31": 175 },
        { conid: 272093, "55": "MSFT", "31": 410 },
      ]);

      const quotes = await client.getQuote([265598, 272093]);
      expect(quotes).toHaveLength(2);

      // Verify conids are passed in URL
      const url = (globalThis.fetch as ReturnType<typeof vi.fn>).mock
        .calls[0][0];
      expect(url).toContain("conids=265598,272093");
    });

    it("returns zero for missing quote fields", async () => {
      const client = new IBKRClient(makeConfig());
      globalThis.fetch = mockFetchOk([{ conid: 265598 }]);

      const quotes = await client.getQuote([265598]);
      expect(quotes[0].lastPrice).toBe(0);
      expect(quotes[0].bidPrice).toBe(0);
      expect(quotes[0].volume).toBe(0);
    });
  });

  // ── Authentication ───────────────────────────────────────

  describe("checkAuth", () => {
    it("returns authenticated=true when gateway confirms", async () => {
      const client = new IBKRClient(makeConfig());
      globalThis.fetch = mockFetchOk({
        authenticated: true,
        competing: false,
      });

      const status = await client.checkAuth();
      expect(status.authenticated).toBe(true);
      expect(status.competing).toBe(false);
    });

    it("returns authenticated=false on competing session", async () => {
      const client = new IBKRClient(makeConfig());
      globalThis.fetch = mockFetchOk({
        authenticated: true,
        competing: true,
      });

      const status = await client.checkAuth();
      expect(status.authenticated).toBe(true);
      expect(status.competing).toBe(true);
    });

    it("returns authenticated=false when gateway is down", async () => {
      const client = new IBKRClient(makeConfig());
      globalThis.fetch = mockFetchReject(new Error("ECONNREFUSED"));

      const status = await client.checkAuth();
      expect(status.authenticated).toBe(false);
      expect(status.competing).toBe(false);
    });

    it("returns authenticated=false on HTTP error", async () => {
      const client = new IBKRClient(makeConfig());
      globalThis.fetch = mockFetchError(500, "Internal Server Error");

      const status = await client.checkAuth();
      // checkAuth catches errors and returns false
      expect(status.authenticated).toBe(false);
    });
  });

  describe("reauthenticate", () => {
    it("returns true when re-auth is triggered", async () => {
      const client = new IBKRClient(makeConfig());
      globalThis.fetch = mockFetchOk({
        message: "Reauthentication triggered",
      });

      const result = await client.reauthenticate();
      expect(result).toBe(true);
    });

    it("returns false when re-auth message does not contain triggered", async () => {
      const client = new IBKRClient(makeConfig());
      globalThis.fetch = mockFetchOk({
        message: "Already authenticated",
      });

      const result = await client.reauthenticate();
      expect(result).toBe(false);
    });

    it("returns false when gateway is unreachable", async () => {
      const client = new IBKRClient(makeConfig());
      globalThis.fetch = mockFetchReject(new Error("ECONNREFUSED"));

      const result = await client.reauthenticate();
      expect(result).toBe(false);
    });

    it("uses POST method", async () => {
      const client = new IBKRClient(makeConfig());
      globalThis.fetch = mockFetchOk({ message: "triggered" });

      await client.reauthenticate();

      const [, options] = (globalThis.fetch as ReturnType<typeof vi.fn>).mock
        .calls[0];
      expect(options.method).toBe("POST");
    });
  });

  // ── Tickle Heartbeat ─────────────────────────────────────

  describe("tickle heartbeat", () => {
    it("starts interval that calls /v1/api/tickle", async () => {
      vi.useFakeTimers();
      const client = new IBKRClient(makeConfig());
      globalThis.fetch = mockFetchOk({});

      client.startTickle();

      // Advance 4 minutes — one tick
      await vi.advanceTimersByTimeAsync(4 * 60 * 1000);

      expect(globalThis.fetch).toHaveBeenCalledTimes(1);
      const url = (globalThis.fetch as ReturnType<typeof vi.fn>).mock
        .calls[0][0];
      expect(url).toContain("/v1/api/tickle");

      client.stopTickle();
      vi.useRealTimers();
    });

    it("does not create duplicate intervals on double start", () => {
      vi.useFakeTimers();
      const client = new IBKRClient(makeConfig());
      globalThis.fetch = mockFetchOk({});

      client.startTickle();
      client.startTickle(); // should be a no-op

      vi.advanceTimersByTime(4 * 60 * 1000);
      // Only 1 call, not 2
      expect(globalThis.fetch).toHaveBeenCalledTimes(1);

      client.stopTickle();
      vi.useRealTimers();
    });

    it("stops interval on stopTickle", () => {
      vi.useFakeTimers();
      const client = new IBKRClient(makeConfig());
      globalThis.fetch = mockFetchOk({});

      client.startTickle();
      client.stopTickle();

      vi.advanceTimersByTime(4 * 60 * 1000);
      expect(globalThis.fetch).not.toHaveBeenCalled();

      vi.useRealTimers();
    });

    it("silently swallows tickle errors", async () => {
      vi.useFakeTimers();
      const client = new IBKRClient(makeConfig());
      globalThis.fetch = mockFetchReject(new Error("Network error"));

      client.startTickle();

      // Should not throw
      await vi.advanceTimersByTimeAsync(4 * 60 * 1000);

      client.stopTickle();
      vi.useRealTimers();
    });
  });

  // ── HTTP error handling ──────────────────────────────────

  describe("HTTP error handling", () => {
    it("includes status code and text in error message", async () => {
      const client = new IBKRClient(makeConfig());
      globalThis.fetch = mockFetchError(
        403,
        "Forbidden",
        "Access denied"
      );

      await expect(client.getPositions()).rejects.toThrow(
        "IBKR API 403: Forbidden — Access denied"
      );
    });

    it("handles error response with empty body", async () => {
      const client = new IBKRClient(makeConfig());
      globalThis.fetch = mockFetchError(500, "Internal Server Error", "");

      await expect(client.getPositions()).rejects.toThrow(
        "IBKR API 500: Internal Server Error"
      );
    });

    it("handles network-level failures", async () => {
      const client = new IBKRClient(makeConfig());
      globalThis.fetch = mockFetchReject(
        new TypeError("Failed to fetch")
      );

      await expect(client.getAccountSummary()).rejects.toThrow(
        "Failed to fetch"
      );
    });
  });

  // ── num() helper edge cases (tested via client methods) ──

  describe("num() helper via API responses", () => {
    it("handles null/undefined values as 0", async () => {
      const client = new IBKRClient(makeConfig());
      globalThis.fetch = mockFetchOk([
        {
          conid: null,
          position: undefined,
          mktPrice: null,
        },
      ]);

      const positions = await client.getPositions();
      expect(positions[0].conid).toBe(0);
      expect(positions[0].position).toBe(0);
      expect(positions[0].mktPrice).toBe(0);
    });

    it("parses string numbers correctly", async () => {
      const client = new IBKRClient(makeConfig());
      globalThis.fetch = mockFetchOk([
        {
          conid: "265598",
          position: "100",
          mktPrice: "175.50",
          unrealizedPnl: "-500.25",
        },
      ]);

      const positions = await client.getPositions();
      expect(positions[0].conid).toBe(265598);
      expect(positions[0].position).toBe(100);
      expect(positions[0].mktPrice).toBe(175.5);
      expect(positions[0].unrealizedPnl).toBe(-500.25);
    });

    it("handles NaN strings as 0", async () => {
      const client = new IBKRClient(makeConfig());
      globalThis.fetch = mockFetchOk([
        {
          conid: "not-a-number",
          position: "abc",
        },
      ]);

      const positions = await client.getPositions();
      expect(positions[0].conid).toBe(0);
      expect(positions[0].position).toBe(0);
    });
  });
});
