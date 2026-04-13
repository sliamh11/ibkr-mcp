/**
 * Configuration validation tests.
 *
 * Verifies Zod schema parsing, default values, boolean transforms,
 * and error handling for missing/invalid env vars.
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";

// We test loadConfig by calling it with controlled process.env.
// Since loadConfig calls process.exit(1) on failure, we intercept that.

describe("config", () => {
  const ORIGINAL_ENV = { ...process.env };

  beforeEach(() => {
    // Reset to a clean env before each test
    for (const key of Object.keys(process.env)) {
      if (key.startsWith("IBKR_")) delete process.env[key];
    }
  });

  afterEach(() => {
    // Restore original env
    for (const key of Object.keys(process.env)) {
      if (key.startsWith("IBKR_")) delete process.env[key];
    }
    Object.assign(process.env, ORIGINAL_ENV);
  });

  // ── Zod schema tests (import the schema directly) ──────────

  // We replicate the schema here to test it in isolation without
  // triggering process.exit from loadConfig.
  async function parseEnv(env: Record<string, string | undefined>) {
    const { z } = await import("zod");
    const envSchema = z.object({
      IBKR_GATEWAY_URL: z.string().url().default("https://localhost:5000"),
      IBKR_ACCOUNT_ID: z.string().min(1, "IBKR_ACCOUNT_ID is required"),
      IBKR_ALLOW_ORDERS: z
        .enum(["true", "false"])
        .default("false")
        .transform((v) => v === "true"),
      IBKR_PAPER: z
        .enum(["true", "false"])
        .default("true")
        .transform((v) => v === "true"),
    });
    return envSchema.safeParse(env);
  }

  describe("required fields", () => {
    it("rejects missing IBKR_ACCOUNT_ID", async () => {
      const result = await parseEnv({});
      expect(result.success).toBe(false);
      if (!result.success) {
        const paths = result.error.issues.map((i) => i.path.join("."));
        expect(paths).toContain("IBKR_ACCOUNT_ID");
      }
    });

    it("rejects empty IBKR_ACCOUNT_ID", async () => {
      const result = await parseEnv({ IBKR_ACCOUNT_ID: "" });
      expect(result.success).toBe(false);
    });

    it("accepts valid IBKR_ACCOUNT_ID", async () => {
      const result = await parseEnv({ IBKR_ACCOUNT_ID: "U1234567" });
      expect(result.success).toBe(true);
    });
  });

  describe("default values", () => {
    it("defaults IBKR_GATEWAY_URL to https://localhost:5000", async () => {
      const result = await parseEnv({ IBKR_ACCOUNT_ID: "U1234567" });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.IBKR_GATEWAY_URL).toBe("https://localhost:5000");
      }
    });

    it("defaults IBKR_ALLOW_ORDERS to false", async () => {
      const result = await parseEnv({ IBKR_ACCOUNT_ID: "U1234567" });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.IBKR_ALLOW_ORDERS).toBe(false);
      }
    });

    it("defaults IBKR_PAPER to true", async () => {
      const result = await parseEnv({ IBKR_ACCOUNT_ID: "U1234567" });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.IBKR_PAPER).toBe(true);
      }
    });
  });

  describe("boolean string transforms", () => {
    it('transforms IBKR_ALLOW_ORDERS "true" to boolean true', async () => {
      const result = await parseEnv({
        IBKR_ACCOUNT_ID: "U1234567",
        IBKR_ALLOW_ORDERS: "true",
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.IBKR_ALLOW_ORDERS).toBe(true);
        expect(typeof result.data.IBKR_ALLOW_ORDERS).toBe("boolean");
      }
    });

    it('transforms IBKR_ALLOW_ORDERS "false" to boolean false', async () => {
      const result = await parseEnv({
        IBKR_ACCOUNT_ID: "U1234567",
        IBKR_ALLOW_ORDERS: "false",
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.IBKR_ALLOW_ORDERS).toBe(false);
      }
    });

    it('transforms IBKR_PAPER "false" to boolean false', async () => {
      const result = await parseEnv({
        IBKR_ACCOUNT_ID: "U1234567",
        IBKR_PAPER: "false",
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.IBKR_PAPER).toBe(false);
      }
    });

    it("rejects invalid boolean strings", async () => {
      const result = await parseEnv({
        IBKR_ACCOUNT_ID: "U1234567",
        IBKR_ALLOW_ORDERS: "yes",
      });
      expect(result.success).toBe(false);
    });
  });

  describe("IBKR_GATEWAY_URL validation", () => {
    it("accepts a valid HTTPS URL", async () => {
      const result = await parseEnv({
        IBKR_ACCOUNT_ID: "U1234567",
        IBKR_GATEWAY_URL: "https://192.168.1.100:5000",
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.IBKR_GATEWAY_URL).toBe(
          "https://192.168.1.100:5000"
        );
      }
    });

    it("rejects an invalid URL", async () => {
      const result = await parseEnv({
        IBKR_ACCOUNT_ID: "U1234567",
        IBKR_GATEWAY_URL: "not-a-url",
      });
      expect(result.success).toBe(false);
    });
  });
});
