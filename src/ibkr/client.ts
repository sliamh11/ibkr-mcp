/**
 * IBKR Client Portal API client.
 *
 * Wraps the REST endpoints exposed by the CP Gateway at localhost:5000.
 * The gateway handles authentication — we just make HTTP calls.
 *
 * Reference: https://www.interactivebrokers.com/campus/ibkr-api-page/cpapi-v1/
 */

import type { Config } from "../config.js";

export interface Position {
  acctId: string;
  conid: number;
  contractDesc: string;
  position: number;
  mktPrice: number;
  mktValue: number;
  avgCost: number;
  avgPrice: number;
  unrealizedPnl: number;
  realizedPnl: number;
  currency: string;
}

export interface AccountSummary {
  accountId: string;
  netLiquidation: number;
  equityWithLoanValue: number;
  availableFunds: number;
  buyingPower: number;
  excessLiquidity: number;
  totalCashValue: number;
  currency: string;
}

export interface Order {
  orderId: number;
  acctId: string;
  conid: number;
  ticker: string;
  side: string;
  orderType: string;
  price: number;
  quantity: number;
  filledQuantity: number;
  status: string;
  lastExecutionTime?: string;
  avgPrice?: number;
}

export interface MarketQuote {
  conid: number;
  symbol: string;
  lastPrice: number;
  bidPrice: number;
  askPrice: number;
  volume: number;
  open: number;
  high: number;
  low: number;
  close: number;
  change: number;
  changePercent: number;
}

export interface ContractInfo {
  conid: number;
  symbol: string;
  secType: string;
  exchange: string;
  currency: string;
  companyName: string;
}

export class IBKRClient {
  private baseUrl: string;
  private accountId: string;
  private tickleInterval: ReturnType<typeof setInterval> | null = null;

  constructor(config: Config) {
    this.baseUrl = config.IBKR_GATEWAY_URL;
    this.accountId = config.IBKR_ACCOUNT_ID;
  }

  /**
   * Start the tickle heartbeat to keep the CP Gateway session alive.
   * The gateway drops the session after ~5 minutes of inactivity.
   */
  startTickle(): void {
    if (this.tickleInterval) return;
    this.tickleInterval = setInterval(() => {
      this.post("/v1/api/tickle").catch(() => {
        /* session may have expired — next real call will surface the error */
      });
    }, 4 * 60 * 1000); // every 4 minutes
  }

  stopTickle(): void {
    if (this.tickleInterval) {
      clearInterval(this.tickleInterval);
      this.tickleInterval = null;
    }
  }

  // ── Account ──────────────────────────────────────────────

  async getAccountSummary(): Promise<AccountSummary> {
    const ledger = await this.get<Record<string, Record<string, unknown>>>(
      `/v1/api/portfolio/${this.accountId}/ledger`
    );

    // Ledger returns keyed by currency — BASE is the consolidated view
    const base = ledger["BASE"] ?? Object.values(ledger)[0] ?? {};

    return {
      accountId: this.accountId,
      netLiquidation: num(base["netliquidation"]),
      equityWithLoanValue: num(base["stockmarketvalue"]) + num(base["cashbalance"]),
      availableFunds: num(base["availablefunds"]),
      buyingPower: num(base["buyingpower"]),
      excessLiquidity: num(base["excessliquidity"]),
      totalCashValue: num(base["cashbalance"]),
      currency: String(base["currency"] ?? "USD"),
    };
  }

  // ── Positions ────────────────────────────────────────────

  async getPositions(): Promise<Position[]> {
    const raw = await this.get<Record<string, unknown>[]>(
      `/v1/api/portfolio/${this.accountId}/positions/0`
    );

    return raw.map((p) => ({
      acctId: String(p["acctId"] ?? this.accountId),
      conid: num(p["conid"]),
      contractDesc: String(p["contractDesc"] ?? ""),
      position: num(p["position"]),
      mktPrice: num(p["mktPrice"]),
      mktValue: num(p["mktValue"]),
      avgCost: num(p["avgCost"]),
      avgPrice: num(p["avgPrice"]),
      unrealizedPnl: num(p["unrealizedPnl"]),
      realizedPnl: num(p["realizedPnl"]),
      currency: String(p["currency"] ?? "USD"),
    }));
  }

  // ── Orders ───────────────────────────────────────────────

  async getOrders(): Promise<Order[]> {
    const raw = await this.get<{ orders?: Record<string, unknown>[] }>(
      "/v1/api/iserver/account/orders"
    );

    return (raw.orders ?? []).map((o) => ({
      orderId: num(o["orderId"]),
      acctId: String(o["acctId"] ?? this.accountId),
      conid: num(o["conid"]),
      ticker: String(o["ticker"] ?? ""),
      side: String(o["side"] ?? ""),
      orderType: String(o["orderType"] ?? ""),
      price: num(o["price"]),
      quantity: num(o["totalSize"] ?? o["quantity"]),
      filledQuantity: num(o["filledQuantity"]),
      status: String(o["status"] ?? ""),
      lastExecutionTime: o["lastExecutionTime"]
        ? String(o["lastExecutionTime"])
        : undefined,
      avgPrice: o["avgPrice"] != null ? num(o["avgPrice"]) : undefined,
    }));
  }

  // ── Market Data ──────────────────────────────────────────

  async searchContract(symbol: string): Promise<ContractInfo[]> {
    const raw = await this.get<Record<string, unknown>[]>(
      `/v1/api/iserver/secdef/search?symbol=${encodeURIComponent(symbol)}`
    );

    return raw.map((c) => ({
      conid: num(c["conid"]),
      symbol: String(c["symbol"] ?? symbol),
      secType: String(c["secType"] ?? ""),
      exchange: String(c["exchange"] ?? ""),
      currency: String(c["currency"] ?? "USD"),
      companyName: String(c["companyName"] ?? c["description"] ?? ""),
    }));
  }

  async getQuote(conids: number[]): Promise<MarketQuote[]> {
    const fields = "31,84,85,86,87,88,7221,7222,7223,7224,7225";
    const raw = await this.get<Record<string, unknown>[]>(
      `/v1/api/iserver/marketdata/snapshot?conids=${conids.join(",")}&fields=${fields}`
    );

    return raw.map((q) => ({
      conid: num(q["conid"]),
      symbol: String(q["55"] ?? q["symbol"] ?? ""),
      lastPrice: num(q["31"]),
      bidPrice: num(q["84"]),
      askPrice: num(q["86"]),
      volume: num(q["87"]),
      open: num(q["7295"] ?? q["open"]),
      high: num(q["7296"] ?? q["high"]),
      low: num(q["7297"] ?? q["low"]),
      close: num(q["7291"] ?? q["close"]),
      change: num(q["82"]),
      changePercent: num(q["83"]),
    }));
  }

  // ── Session ──────────────────────────────────────────────

  async checkAuth(): Promise<{ authenticated: boolean; competing: boolean }> {
    try {
      const status = await this.get<Record<string, unknown>>(
        "/v1/api/iserver/auth/status"
      );
      return {
        authenticated: Boolean(status["authenticated"]),
        competing: Boolean(status["competing"]),
      };
    } catch {
      return { authenticated: false, competing: false };
    }
  }

  async reauthenticate(): Promise<boolean> {
    try {
      const result = await this.post<Record<string, unknown>>(
        "/v1/api/iserver/reauthenticate"
      );
      return Boolean(result?.["message"]?.toString().includes("triggered"));
    } catch {
      return false;
    }
  }

  // ── HTTP primitives ──────────────────────────────────────

  private async get<T>(path: string): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
      // CP Gateway uses a self-signed cert — NODE_TLS_REJECT_UNAUTHORIZED=0
      // must be set in the environment for HTTPS to work
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(
        `IBKR API ${res.status}: ${res.statusText}${body ? ` — ${body}` : ""}`
      );
    }

    return res.json() as Promise<T>;
  }

  private async post<T>(
    path: string,
    body?: unknown
  ): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(
        `IBKR API ${res.status}: ${res.statusText}${text ? ` — ${text}` : ""}`
      );
    }

    return res.json() as Promise<T>;
  }
}

function num(v: unknown): number {
  if (typeof v === "number") return v;
  if (typeof v === "string") {
    const n = parseFloat(v);
    return isNaN(n) ? 0 : n;
  }
  return 0;
}
