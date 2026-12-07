import "server-only";
import fs from "node:fs";
import path from "node:path";
import { getConfig } from "./config";

export interface PersistedFillRecord {
  id: string;
  pool: string;
  sig: string;
  symbol: string | null;
  kind: string | null;
  paidPriceUsd: number | null;
  referencePriceUsd: number | null;
  referenceSource: string;
  peerTrades: number;
  bps: number | null;
  grade: string | null;
  txUrl: string;
  gradedAt: string;
  volumeUsd: number | null;
}

export interface PersistedOrderRecord {
  id: string;
  venue: "definitive-flash" | "jupiter" | "paper";
  orderType: "market" | "limit";
  side: "buy" | "sell";
  token: string;
  symbol: string;
  wallet: string;
  sizeUsd: number;
  maxSlippageBps: number;
  orderId: string | null;
  signature: string | null;
  status: string;
  quotedOutUi: string | null;
  feeBps: number | null;
  createdAt: string;
}

function resolveStorePath(configured: string): string {
  return path.isAbsolute(configured)
    ? configured
    : path.resolve(process.cwd(), configured);
}

function readJsonArray<T>(filePath: string): T[] {
  try {
    if (!fs.existsSync(filePath)) return [];
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function writeJsonAtomic(filePath: string, payload: unknown): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, filePath);
}

export function listPersistedFills(limit = 30): PersistedFillRecord[] {
  const cfg = getConfig();
  const filePath = resolveStorePath(cfg.FILLS_STORE_PATH);
  const items = readJsonArray<PersistedFillRecord>(filePath);
  return items.slice(0, Math.max(1, Math.min(200, limit)));
}

export function savePersistedFill(entry: PersistedFillRecord): PersistedFillRecord[] {
  const cfg = getConfig();
  const filePath = resolveStorePath(cfg.FILLS_STORE_PATH);
  const current = readJsonArray<PersistedFillRecord>(filePath);
  const filtered = current.filter(
    (item) => !(item.sig === entry.sig && item.pool === entry.pool)
  );
  const next = [entry, ...filtered].slice(0, 200);
  writeJsonAtomic(filePath, next);
  return next;
}

export function listPersistedOrders(
  wallet?: string,
  limit = 40
): PersistedOrderRecord[] {
  const cfg = getConfig();
  const filePath = resolveStorePath(cfg.ORDERS_STORE_PATH);
  const items = readJsonArray<PersistedOrderRecord>(filePath);
  const filtered = wallet
    ? items.filter((o) => o.wallet === wallet)
    : items.filter((o) => o.venue === "paper");
  return filtered.slice(0, Math.max(1, Math.min(200, limit)));
}

export function listAllPersistedOrders(limit = 200): PersistedOrderRecord[] {
  const cfg = getConfig();
  const items = readJsonArray<PersistedOrderRecord>(resolveStorePath(cfg.ORDERS_STORE_PATH));
  return items.slice(0, Math.max(1, Math.min(500, limit)));
}

const MAX_STORED_ORDERS = 250;
// Paper rows are anonymous, so they get their own small budget and can never push real fills out of the store.
const MAX_STORED_PAPER_ORDERS = 40;

export function savePersistedOrder(entry: PersistedOrderRecord): PersistedOrderRecord[] {
  const cfg = getConfig();
  const filePath = resolveStorePath(cfg.ORDERS_STORE_PATH);
  const current = readJsonArray<PersistedOrderRecord>(filePath);
  const filtered = current.filter(
    (item) => item.id !== entry.id && !(entry.signature && item.signature === entry.signature)
  );
  let paperKept = 0;
  const next = [entry, ...filtered]
    .filter((item) => item.venue !== "paper" || ++paperKept <= MAX_STORED_PAPER_ORDERS)
    .slice(0, MAX_STORED_ORDERS);
  writeJsonAtomic(filePath, next);
  return next;
}

// Only server-submitted Flash orders and on-chain verified swaps count against the daily cap,
// so anonymous unverified rows cannot exhaust it.
export function countsTowardDailyCap(o: PersistedOrderRecord): boolean {
  if (o.venue === "paper") return false;
  return o.status !== "UNVERIFIED" && o.status !== "FAILED_ONCHAIN";
}

export function todaysCountedSpendUsd(): number {
  const todayPrefix = new Date().toISOString().slice(0, 10);
  return listAllPersistedOrders(500)
    .filter((o) => typeof o.createdAt === "string" && o.createdAt.startsWith(todayPrefix) && countsTowardDailyCap(o))
    .reduce((sum, o) => sum + (Number.isFinite(o.sizeUsd) ? o.sizeUsd : 0), 0);
}
