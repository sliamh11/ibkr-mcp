/**
 * Account tools tests.
 *
 * Tests the MCP tool handlers for account_summary, auth_status,
 * and reauthenticate. Mocks the IBKRClient to test tool logic only.
 */

import { describe, it, expect, vi } from "vitest";
import type { IBKRClient } from "../../src/ibkr/client.js";

// ── Helper: create a mock client ─────────────────────────────

function mockClient(overrides: Partial<IBKRClient> = {}): IBKRClient {
  return {
    getAccountSummary: vi.fn(),
    getPositions: vi.fn(),
    getOrders: vi.fn(),
    searchContract: vi.fn(),
    getQuote: vi.fn(),
    checkAuth: vi.fn(),
    reauthenticate: vi.fn(),
    startTickle: vi.fn(),
    stopTickle: vi.fn(),
    ...overrides,
  } as unknown as IBKRClient;
}

// ── Tool handler extractor ───────────────────────────────────
// We extract tool handlers by intercepting server.tool() calls.

interface ToolRegistration {
  name: string;
  handler: (params: Record<string, unknown>) => Promise<unknown>;
}

function captureTools() {
  const tools: ToolRegistration[] = [];
  const mockServer = {
    tool: (
      name: string,
      _description: string,
      _schema: unknown,
      handler: (params: Record<string, unknown>) => Promise<unknown>
    ) => {
      tools.push({ name, handler });
    },
  };
  return { mockServer, tools };
}

async function getToolHandler(toolName: string, client: IBKRClient) {
  const { mockServer, tools } = captureTools();
  const { registerAccountTools } = await import(
    "../../src/tools/account.js"
  );
  registerAccountTools(mockServer as any, client);
  const tool = tools.find((t) => t.name === toolName);
  if (!tool) throw new Error(`Tool ${toolName} not registered`);
  return tool.handler;
}

// ── Tests ────────────────────────────────────────────────────

describe("account tools", () => {
  describe("account_summary", () => {
    it("returns formatted account summary JSON", async () => {
      const client = mockClient({
        getAccountSummary: vi.fn().mockResolvedValue({
          accountId: "U1234567",
          netLiquidation: 125000.5,
          equityWithLoanValue: 125000.5,
          availableFunds: 100000,
          buyingPower: 200000,
          excessLiquidity: 75000,
          totalCashValue: 45000.5,
          currency: "USD",
        }),
      });

      const handler = await getToolHandler("account_summary", client);
      const result = (await handler({})) as {
        content: { type: string; text: string }[];
      };

      expect(result.content).toHaveLength(1);
      expect(result.content[0].type).toBe("text");

      const parsed = JSON.parse(result.content[0].text);
      expect(parsed.accountId).toBe("U1234567");
      expect(parsed.netLiquidation).toBe(125000.5);
    });

    it("propagates client errors", async () => {
      const client = mockClient({
        getAccountSummary: vi
          .fn()
          .mockRejectedValue(new Error("IBKR API 401: Unauthorized")),
      });

      const handler = await getToolHandler("account_summary", client);
      await expect(handler({})).rejects.toThrow("IBKR API 401: Unauthorized");
    });
  });

  describe("auth_status", () => {
    it("returns authenticated state", async () => {
      const client = mockClient({
        checkAuth: vi.fn().mockResolvedValue({
          authenticated: true,
          competing: false,
        }),
      });

      const handler = await getToolHandler("auth_status", client);
      const result = (await handler({})) as {
        content: { type: string; text: string }[];
      };

      const parsed = JSON.parse(result.content[0].text);
      expect(parsed.authenticated).toBe(true);
      expect(parsed.competing).toBe(false);
    });

    it("returns unauthenticated state", async () => {
      const client = mockClient({
        checkAuth: vi.fn().mockResolvedValue({
          authenticated: false,
          competing: false,
        }),
      });

      const handler = await getToolHandler("auth_status", client);
      const result = (await handler({})) as {
        content: { type: string; text: string }[];
      };

      const parsed = JSON.parse(result.content[0].text);
      expect(parsed.authenticated).toBe(false);
    });

    it("reports competing sessions", async () => {
      const client = mockClient({
        checkAuth: vi.fn().mockResolvedValue({
          authenticated: true,
          competing: true,
        }),
      });

      const handler = await getToolHandler("auth_status", client);
      const result = (await handler({})) as {
        content: { type: string; text: string }[];
      };

      const parsed = JSON.parse(result.content[0].text);
      expect(parsed.competing).toBe(true);
    });
  });

  describe("reauthenticate", () => {
    it("returns success message when re-auth triggers", async () => {
      const client = mockClient({
        reauthenticate: vi.fn().mockResolvedValue(true),
      });

      const handler = await getToolHandler("reauthenticate", client);
      const result = (await handler({})) as {
        content: { type: string; text: string }[];
      };

      expect(result.content[0].text).toContain("Reauthentication triggered");
    });

    it("returns failure message when re-auth fails", async () => {
      const client = mockClient({
        reauthenticate: vi.fn().mockResolvedValue(false),
      });

      const handler = await getToolHandler("reauthenticate", client);
      const result = (await handler({})) as {
        content: { type: string; text: string }[];
      };

      expect(result.content[0].text).toContain("Reauthentication failed");
      expect(result.content[0].text).toContain("gateway UI");
    });
  });
});
