import "server-only";
import { z } from "zod";

const EnvSchema = z.object({
  CG_API_KEY: z.string().min(1, "CG_API_KEY is required"),
  CG_BASE: z.string().url("CG_BASE must be a valid URL"),
  CG_HEADER: z.string().min(1, "CG_HEADER is required"),
  CG_WEBHOOKS: z.enum(["true", "false"]).optional().default("false").transform((v) => v === "true"),

  SOLANA_RPC_URL: z.string().url("SOLANA_RPC_URL must be a valid URL"),
  SOLANA_RPC_FALLBACK_1: z.string().url("SOLANA_RPC_FALLBACK_1 must be a valid URL"),
  SOLANA_RPC_FALLBACK_2: z.string().url().optional().default("https://api.mainnet-beta.solana.com"),
  SOLANA_RPC_URLS: z.string().optional().default(""),

  GECKOTERMINAL_BASE: z.string().url("GECKOTERMINAL_BASE must be a valid URL"),

  PORT: z.coerce.number().int().positive().optional().default(3200),
  CACHE_TTL_MS: z.coerce.number().int().positive().optional().default(60_000),
  RATE_LIMIT_PER_MIN: z.coerce.number().int().positive().optional().default(240),

  DEFAULT_VS_CURRENCY: z.string().min(2).max(10).optional().default("usd"),
  DEFAULT_MARKETS_PER_PAGE: z.coerce.number().int().positive().optional().default(25),
  MAX_MARKETS_PER_PAGE: z.coerce.number().int().positive().optional().default(100),
  OHLC_CACHE_TTL_MS: z.coerce.number().int().positive().optional().default(300_000),
  POOL_CACHE_TTL_MS: z.coerce.number().int().positive().optional().default(300_000),
  GLOBAL_CACHE_TTL_MS: z.coerce.number().int().positive().optional().default(60_000),
  CLIENT_POLL_INTERVAL_MS: z.coerce.number().int().positive().optional().default(30_000),
  UPSTREAM_TIMEOUT_MS: z.coerce.number().int().positive().optional().default(10_000),

  SOLANA_EXPLORER_TX_BASE: z.string().url().optional().default("https://orbmarkets.io/tx"),
  SOLANA_EXPLORER_ACCOUNT_BASE: z.string().url().optional().default("https://orbmarkets.io/address"),
  BASE_EXPLORER_TX_BASE: z.string().url().optional().default("https://basescan.org/tx"),
  COINGECKO_COIN_LINK_BASE: z.string().url().optional().default("https://www.coingecko.com/en/coins"),
  GECKOTERMINAL_POOL_LINK_BASE: z.string().url().optional().default("https://www.geckoterminal.com"),

  STUDY_DATA_PATH: z.string().optional().default("data/study.json"),
  STUDY_ENGINE_URL: z.string().optional().default(""),
  STUDY_SYNC_TOKEN: z.string().optional().default(""),
  BOT_PNL_CEILING_USD: z.coerce.number().positive().optional().default(1_000_000),
  BOT_BALANCE_CEILING: z.coerce.number().positive().optional().default(100_000_000),
  BOT_TRADE_CEILING: z.coerce.number().int().positive().optional().default(5_000),
  AUTOPSY_CACHE_TTL_MS: z.coerce.number().int().positive().optional().default(300_000),

  MAX_TOP10_PCT: z.coerce.number().positive().optional().default(60),
  MAX_DEV_PCT: z.coerce.number().positive().optional().default(10),
  MIN_POOL_AGE_MIN: z.coerce.number().nonnegative().optional().default(30),
  MIN_LIQUIDITY_USD: z.coerce.number().nonnegative().optional().default(15_000),
  MAX_ORDER_DEPTH_PCT: z.coerce.number().positive().optional().default(2),
  QUOTE_GAP_SIZE_DOWN_BPS: z.coerce.number().positive().optional().default(100),
  GATE_CACHE_TTL_MS: z.coerce.number().int().positive().optional().default(300_000),
  GRADE_CACHE_TTL_MS: z.coerce.number().int().positive().optional().default(86_400_000),
  UPSTREAM_RPM_CEILING: z.coerce.number().int().positive().optional().default(100),
  JUPITER_QUOTE_BASE: z.string().url().optional().default("https://lite-api.jup.ag/swap/v1"),
  COINGECKO_ATTRIBUTION_URL: z
    .string()
    .url()
    .optional()
    .default("https://www.coingecko.com/en/api"),

  RELAYSTATION_BASE_URL: z
    .string()
    .url()
    .optional()
    .default("https://relaystation.world/v1"),
  RELAYSTATION_API_KEY: z.string().optional().default(""),
  RELAYSTATION_MODEL: z.string().optional().default("r/gpt-5.6-luna"),
  RELAYSTATION_MODEL_FALLBACK: z.string().optional().default("r/gpt-5.6-terra"),
  RELAYSTATION_CACHE_TTL_MS: z.coerce.number().int().positive().optional().default(1_800_000),
  GROQ_API_KEY: z.string().optional().default(""),
  GROQ_MODEL: z.string().optional().default("openai/gpt-oss-120b"),
  GEMINI_API_KEY: z.string().optional().default(""),
  GEMINI_MODEL: z.string().optional().default("gemini-2.5-flash"),

  FLASH_API_BASE: z
    .string()
    .url()
    .optional()
    .default("https://flash.definitive.fi/v1"),
  FLASH_API_KEY: z.string().optional().default(""),
  FLASH_FEE_BPS: z.coerce.number().int().min(0).max(500).optional().default(0),
  FLASH_SUBMIT_ENABLED: z
    .enum(["true", "false"])
    .optional()
    .default("true")
    .transform((v) => v === "true"),
  FLASH_MAX_TRADE_USD: z.coerce.number().positive().optional().default(500),
  FLASH_DAILY_CAP_USD: z.coerce.number().positive().optional().default(2000),
  FLASH_MAX_SLIPPAGE_BPS: z.coerce.number().int().positive().max(2500).optional().default(300),
  FLASH_KILL_SWITCH: z
    .enum(["true", "false"])
    .optional()
    .default("false")
    .transform((v) => v === "true"),

  TG_BOT_TOKEN: z.string().optional().default(""),
  TG_BOT_USERNAME: z.string().optional().default(""),
  CORVO_AUTH_BASE: z.string().url().optional().default("http://127.0.0.1:3100"),
  WALLET_STORE_PATH: z.string().optional().default("data/wallets.json"),
  FILLS_STORE_PATH: z.string().optional().default("data/fills.json"),
  ORDERS_STORE_PATH: z.string().optional().default("data/orders.json"),
  RECEIPTS_STORE_PATH: z.string().optional().default("data/receipts.json"),
});

export type AppConfig = z.infer<typeof EnvSchema>;

let cachedConfig: AppConfig | null = null;

export function getConfig(): AppConfig {
  if (cachedConfig) {
    return cachedConfig;
  }

  const parsed = EnvSchema.safeParse({
    CG_API_KEY: process.env.CG_API_KEY,
    CG_BASE: process.env.CG_BASE,
    CG_HEADER: process.env.CG_HEADER,
    CG_WEBHOOKS: process.env.CG_WEBHOOKS || undefined,
    SOLANA_RPC_URL: process.env.SOLANA_RPC_URL,
    SOLANA_RPC_FALLBACK_1: process.env.SOLANA_RPC_FALLBACK_1,
    SOLANA_RPC_FALLBACK_2: process.env.SOLANA_RPC_FALLBACK_2 || undefined,
    SOLANA_RPC_URLS: process.env.SOLANA_RPC_URLS || "",
    GECKOTERMINAL_BASE: process.env.GECKOTERMINAL_BASE,
    PORT: process.env.PORT || undefined,
    CACHE_TTL_MS: process.env.CACHE_TTL_MS || undefined,
    RATE_LIMIT_PER_MIN: process.env.RATE_LIMIT_PER_MIN || undefined,
    DEFAULT_VS_CURRENCY: process.env.DEFAULT_VS_CURRENCY || undefined,
    DEFAULT_MARKETS_PER_PAGE: process.env.DEFAULT_MARKETS_PER_PAGE || undefined,
    MAX_MARKETS_PER_PAGE: process.env.MAX_MARKETS_PER_PAGE || undefined,
    OHLC_CACHE_TTL_MS: process.env.OHLC_CACHE_TTL_MS || undefined,
    POOL_CACHE_TTL_MS: process.env.POOL_CACHE_TTL_MS || undefined,
    GLOBAL_CACHE_TTL_MS: process.env.GLOBAL_CACHE_TTL_MS || undefined,
    CLIENT_POLL_INTERVAL_MS: process.env.CLIENT_POLL_INTERVAL_MS || undefined,
    UPSTREAM_TIMEOUT_MS: process.env.UPSTREAM_TIMEOUT_MS || undefined,
    SOLANA_EXPLORER_TX_BASE: process.env.SOLANA_EXPLORER_TX_BASE || undefined,
    SOLANA_EXPLORER_ACCOUNT_BASE: process.env.SOLANA_EXPLORER_ACCOUNT_BASE || undefined,
    BASE_EXPLORER_TX_BASE: process.env.BASE_EXPLORER_TX_BASE || undefined,
    COINGECKO_COIN_LINK_BASE: process.env.COINGECKO_COIN_LINK_BASE || undefined,
    GECKOTERMINAL_POOL_LINK_BASE: process.env.GECKOTERMINAL_POOL_LINK_BASE || undefined,
    STUDY_DATA_PATH: process.env.STUDY_DATA_PATH || process.env.STUDY_PATH || undefined,
    STUDY_ENGINE_URL: process.env.STUDY_ENGINE_URL || undefined,
    STUDY_SYNC_TOKEN: process.env.STUDY_SYNC_TOKEN || undefined,
    BOT_PNL_CEILING_USD: process.env.BOT_PNL_CEILING_USD || undefined,
    BOT_BALANCE_CEILING: process.env.BOT_BALANCE_CEILING || undefined,
    BOT_TRADE_CEILING: process.env.BOT_TRADE_CEILING || undefined,
    AUTOPSY_CACHE_TTL_MS: process.env.AUTOPSY_CACHE_TTL_MS || undefined,
    MAX_TOP10_PCT: process.env.MAX_TOP10_PCT || undefined,
    MAX_DEV_PCT: process.env.MAX_DEV_PCT || undefined,
    MIN_POOL_AGE_MIN: process.env.MIN_POOL_AGE_MIN || undefined,
    MIN_LIQUIDITY_USD: process.env.MIN_LIQUIDITY_USD || undefined,
    MAX_ORDER_DEPTH_PCT: process.env.MAX_ORDER_DEPTH_PCT || undefined,
    QUOTE_GAP_SIZE_DOWN_BPS: process.env.QUOTE_GAP_SIZE_DOWN_BPS || undefined,
    GATE_CACHE_TTL_MS: process.env.GATE_CACHE_TTL_MS || undefined,
    GRADE_CACHE_TTL_MS: process.env.GRADE_CACHE_TTL_MS || undefined,
    UPSTREAM_RPM_CEILING: process.env.UPSTREAM_RPM_CEILING || undefined,
    JUPITER_QUOTE_BASE: process.env.JUPITER_QUOTE_BASE || undefined,
    COINGECKO_ATTRIBUTION_URL: process.env.COINGECKO_ATTRIBUTION_URL || undefined,
    RELAYSTATION_BASE_URL: process.env.RELAYSTATION_BASE_URL || undefined,
    RELAYSTATION_API_KEY: process.env.RELAYSTATION_API_KEY || undefined,
    RELAYSTATION_MODEL: process.env.RELAYSTATION_MODEL || undefined,
    RELAYSTATION_MODEL_FALLBACK: process.env.RELAYSTATION_MODEL_FALLBACK || undefined,
    RELAYSTATION_CACHE_TTL_MS: process.env.RELAYSTATION_CACHE_TTL_MS || undefined,
    GROQ_API_KEY: process.env.GROQ_API_KEY || undefined,
    GROQ_MODEL: process.env.GROQ_MODEL || undefined,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY || undefined,
    GEMINI_MODEL: process.env.GEMINI_MODEL || undefined,
    FLASH_API_BASE: process.env.FLASH_API_BASE || undefined,
    FLASH_API_KEY: process.env.FLASH_API_KEY || undefined,
    FLASH_FEE_BPS: process.env.FLASH_FEE_BPS || undefined,
    FLASH_SUBMIT_ENABLED: process.env.FLASH_SUBMIT_ENABLED || undefined,
    FLASH_MAX_TRADE_USD: process.env.FLASH_MAX_TRADE_USD || undefined,
    FLASH_DAILY_CAP_USD: process.env.FLASH_DAILY_CAP_USD || undefined,
    FLASH_MAX_SLIPPAGE_BPS: process.env.FLASH_MAX_SLIPPAGE_BPS || undefined,
    FLASH_KILL_SWITCH: process.env.FLASH_KILL_SWITCH || undefined,
    TG_BOT_TOKEN: process.env.TG_BOT_TOKEN || undefined,
    TG_BOT_USERNAME: process.env.TG_BOT_USERNAME || undefined,
    CORVO_AUTH_BASE: process.env.CORVO_AUTH_BASE || undefined,
    WALLET_STORE_PATH: process.env.WALLET_STORE_PATH || undefined,
    FILLS_STORE_PATH: process.env.FILLS_STORE_PATH || undefined,
    ORDERS_STORE_PATH: process.env.ORDERS_STORE_PATH || undefined,
    RECEIPTS_STORE_PATH: process.env.RECEIPTS_STORE_PATH || undefined,
  });

  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid server environment configuration: ${issues}`);
  }

  cachedConfig = parsed.data;
  return cachedConfig;
}

export function getPublicClientSettings() {
  const cfg = getConfig();
  return {
    vsCurrency: cfg.DEFAULT_VS_CURRENCY,
    defaultPerPage: cfg.DEFAULT_MARKETS_PER_PAGE,
    maxPerPage: cfg.MAX_MARKETS_PER_PAGE,
    pollIntervalMs: cfg.CLIENT_POLL_INTERVAL_MS,
    cacheTtlMs: cfg.CACHE_TTL_MS,
  };
}
