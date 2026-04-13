/**
 * Market data tools tests.
 *
 * Tests search_contract and get_quote tool handlers,
 * including the warm-up double-call behavior.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { IBKRClient, ContractInfo, MarketQuote } from "../../src/ibkr/client.js";

// ── Helpers ──────────────────────────────────────────────────

function mockClient(overrides: Partial<IBKRClient> = {}): IBKRClient {
  return {
    getAccountSummary: vi.fn(),
    getPositions: vi.fn(),
    getOrders: vi.fn(),
    searchContract: vi.fn().mockResolvedValue([]),
    getQuote: vi.fn().mockResolvedValue([]),
    checkAuth: vi.fn(),
    reauthenticate: vi.fn(),
    startTickle: vi.fn(),
    stopTickle: vi.fn(),
    ...overrides,
  } as unknown as IBKRClient;
}

interface CapturedTool {
  name: string;
  handler: (params: Record<string, unknown>) => Promise<unknown>;
}

async function registerAndCapture(
  client: IBKRClient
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
  const { registerMarketDataTools } = await import(
    "../../src/tools/market-data.js"
  );
  registerMarketDataTools(mockServer as any, client);
  return tools;
}

function makeContract(overrides: Partial<ContractInfo> = {}): ContractInfo {
  return {
    conid: 265598,
    symbol: "AAPL",
    secType: "STK",
    exchange: "NASDAQ",
    currency: "USD",
    companyName: "Apple Inc",
    ...overrides,
  };
}

function makeQuote(overrides: Partial<MarketQuote> = {}): MarketQuote {
  return {
    conid: 265598,
    symbol: "AAPL",
    lastPrice: 175.5,
    bidPrice: 175.45,
    askPrice: 175.55,
    volume: 52341200,
    open: 173.0,
    high: 176.2,
    low: 172.8,
    close: 173.0,
    change: 2.5,
    changePercent: 1.45,
    ...overrides,
  };
}

// ── Tests ────────────────────────────────────────────────────

describe("market data tools", () => {
  // ── search_contract ──────────────────────────────────────

  describe("search_contract", () => {
    it("returns contract search results", async () => {
      const client = mockClient({
        searchContract: vi.fn().mockResolvedValue([makeContract()]),
      });
      const tools = await registerAndCapture(client);
      const search = tools.find((t) => t.name === "search_contract")!;

      const result = (await search.handler({ symbol: "AAPL" })) as {
        content: { text: string }[];
      };

      const parsed = JSON.parse(result.content[0].text);
      expect(parsed).toHaveLength(1);
      expect(parsed[0].symbol).toBe("AAPL");
      expect(parsed[0].conid).toBe(265598);
      expect(parsed[0].secType).toBe("STK");
      expect(parsed[0].companyName).toBe("Apple Inc");
    });

    it("returns 'No contracts found' for unknown symbol", async () => {
      const client = mockClient({
        searchContract: vi.fn().mockResolvedValue([]),
      });
      const tools = await registerAndCapture(client);
      const search = tools.find((t) => t.name === "search_contract")!;

      const result = (await search.handler({
        symbol: "XYZNONEXIST",
      })) as { content: { text: string }[] };

      expect(result.content[0].text).toContain('No contracts found');
      expect(result.content[0].text).toContain("XYZNONEXIST");
    });

    it("passes symbol to client", async () => {
      const searchFn = vi.fn().mockResolvedValue([]);
      const client = mockClient({ searchContract: searchFn });
      const tools = await registerAndCapture(client);
      const search = tools.find((t) => t.name === "search_contract")!;

      await search.handler({ symbol: "TSLA" });

      expect(searchFn).toHaveBeenCalledWith("TSLA");
    });

    it("handles multiple results", async () => {
      const client = mockClient({
        searchContract: vi.fn().mockResolvedValue([
          makeContract({ conid: 1, symbol: "BRK", secType: "STK", companyName: "Berkshire A" }),
          makeContract({ conid: 2, symbol: "BRK", secType: "STK", companyName: "Berkshire B" }),
        ]),
      });
      const tools = await registerAndCapture(client);
      const search = tools.find((t) => t.name === "search_contract")!;

      const result = (await search.handler({ symbol: "BRK" })) as {
        content: { text: string }[];
      };

      const parsed = JSON.parse(result.content[0].text);
      expect(parsed).toHaveLength(2);
    });
  });

  // ── get_quote ────────────────────────────────────────────

  describe("get_quote", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("calls getQuote twice (warm-up pattern)", async () => {
      const quoteFn = vi.fn().mockResolvedValue([makeQuote()]);
      const client = mockClient({ getQuote: quoteFn });
      const tools = await registerAndCapture(client);
      const getQuote = tools.find((t) => t.name === "get_quote")!;

      const promise = getQuote.handler({ conids: [265598] });
      // Advance past the 1s delay
      await vi.advanceTimersByTimeAsync(1000);
      await promise;

      // Should have been called exactly twice
      expect(quoteFn).toHaveBeenCalledTimes(2);
    });

    it("returns data from the SECOND call (after warm-up)", async () => {
      const warmupQuote = makeQuote({ lastPrice: 0 }); // partial data
      const realQuote = makeQuote({ lastPrice: 175.5 });

      const quoteFn = vi
        .fn()
        .mockResolvedValueOnce([warmupQuote])
        .mockResolvedValueOnce([realQuote]);

      const client = mockClient({ getQuote: quoteFn });
      const tools = await registerAndCapture(client);
      const getQuote = tools.find((t) => t.name === "get_quote")!;

      const promise = getQuote.handler({ conids: [265598] });
      await vi.advanceTimersByTimeAsync(1000);
      const result = (await promise) as {
        content: { text: string }[];
      };

      const parsed = JSON.parse(result.content[0].text);
      expect(parsed[0].lastPrice).toBe(175.5); // from second call
    });

    it("has a 1-second delay between calls", async () => {
      const quoteFn = vi.fn().mockResolvedValue([makeQuote()]);
      const client = mockClient({ getQuote: quoteFn });
      const tools = await registerAndCapture(client);
      const getQuote = tools.find((t) => t.name === "get_quote")!;

      const promise = getQuote.handler({ conids: [265598] });

      // After first call but before delay completes
      expect(quoteFn).toHaveBeenCalledTimes(1);

      // Advance 500ms — still waiting
      await vi.advanceTimersByTimeAsync(500);
      expect(quoteFn).toHaveBeenCalledTimes(1);

      // Advance to 1000ms — second call happens
      await vi.advanceTimersByTimeAsync(500);
      await promise;
      expect(quoteFn).toHaveBeenCalledTimes(2);
    });

    it("passes conids to client", async () => {
      const quoteFn = vi.fn().mockResolvedValue([]);
      const client = mockClient({ getQuote: quoteFn });
      const tools = await registerAndCapture(client);
      const getQuote = tools.find((t) => t.name === "get_quote")!;

      const promise = getQuote.handler({ conids: [265598, 272093] });
      await vi.advanceTimersByTimeAsync(1000);
      await promise;

      expect(quoteFn).toHaveBeenCalledWith([265598, 272093]);
    });

    it("returns complete quote data", async () => {
      const quote = makeQuote();
      const quoteFn = vi.fn().mockResolvedValue([quote]);
      const client = mockClient({ getQuote: quoteFn });
      const tools = await registerAndCapture(client);
      const getQuote = tools.find((t) => t.name === "get_quote")!;

      const promise = getQuote.handler({ conids: [265598] });
      await vi.advanceTimersByTimeAsync(1000);
      const result = (await promise) as {
        content: { text: string }[];
      };

      const parsed = JSON.parse(result.content[0].text);
      expect(parsed[0]).toEqual(quote);
    });
  });

  // ── Tool registration ────────────────────────────────────

  describe("tool registration", () => {
    it("registers both search_contract and get_quote", async () => {
      const tools = await registerAndCapture(mockClient());
      const names = tools.map((t) => t.name);
      expect(names).toContain("search_contract");
      expect(names).toContain("get_quote");
    });
  });
});
