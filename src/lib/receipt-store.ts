import "server-only";
import fs from "node:fs";
import path from "node:path";
import { getConfig } from "./config";

// A transaction that has been read once does not need to be read again. Public
// nodes prune old signatures, so a receipt verified today can become
// unverifiable tomorrow purely because the history moved on. Keeping the signer
// set makes verification a permanent fact of the desk rather than a function of
// whichever node happens to still hold the block.
export interface CachedReceipt {
  sig: string;
  signers: string[];
  failed: boolean;
  slot: number | null;
  blockTime: number | null;
  verifiedAt: string;
}

const MAX_RECEIPTS = 4000;
const mem = new Map<string, CachedReceipt>();
let loadedFromDisk = false;

function storePath(): string {
  const configured = getConfig().RECEIPTS_STORE_PATH;
  return path.isAbsolute(configured)
    ? configured
    : path.resolve(process.cwd(), configured);
}

function readAll(): CachedReceipt[] {
  try {
    const raw = fs.readFileSync(storePath(), "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CachedReceipt[]) : [];
  } catch {
    return [];
  }
}

function writeAll(rows: CachedReceipt[]): void {
  const file = storePath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(rows, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

function hydrate(): void {
  if (loadedFromDisk) return;
  for (const row of readAll()) {
    if (row && typeof row.sig === "string") mem.set(row.sig, row);
  }
  loadedFromDisk = true;
}

export function getCachedReceipt(sig: string): CachedReceipt | null {
  hydrate();
  return mem.get(sig) ?? null;
}

export function saveCachedReceipt(entry: CachedReceipt): void {
  hydrate();
  mem.set(entry.sig, entry);
  const rows = Array.from(mem.values())
    .sort((a, b) => (a.verifiedAt < b.verifiedAt ? 1 : -1))
    .slice(0, MAX_RECEIPTS);
  try {
    writeAll(rows);
  } catch {
    // the in-memory copy is still authoritative for this process
  }
}

// Reported on /api/health: how many signatures are settled facts of the desk
// rather than dependent on a node still holding the block.
export function receiptCacheStats(): { cached: number } {
  hydrate();
  return { cached: mem.size };
}
