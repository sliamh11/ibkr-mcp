import { z } from "zod";

const envSchema = z.object({
  IBKR_GATEWAY_URL: z
    .string()
    .url()
    .default("https://localhost:5000"),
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

export type Config = z.infer<typeof envSchema>;

export function loadConfig(): Config {
  const result = envSchema.safeParse(process.env);
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `  ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    console.error(`Configuration error:\n${issues}\n\nSee .env.example for required variables.`);
    process.exit(1);
  }
  return result.data;
}
