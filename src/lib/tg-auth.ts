import "server-only";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import bs58 from "bs58";
import { getConfig } from "./config";

export interface VerifiedTelegramUser {
  tgUserId: string;
  username: string | null;
  firstName: string | null;
  authDate: number;
}

interface StoredTgWalletRecord {
  tgUserId: string;
  username: string | null;
  address: string;
  secretPkcs8B64: string;
  createdAt: string;
}

const MAX_INIT_DATA_AGE_SEC = 86_400;

export function verifyTelegramInitData(
  rawInitData: string,
  botToken: string
): { ok: true; user: VerifiedTelegramUser } | { ok: false; error: string } {
  if (!botToken) {
    return { ok: false, error: "Telegram auth is not configured on this server." };
  }
  const raw = String(rawInitData || "").trim();
  if (!raw) {
    return { ok: false, error: "Missing Telegram initData signature." };
  }

  const params = new URLSearchParams(raw);
  const hash = params.get("hash");
  if (!hash || !/^[0-9a-fA-F]{64}$/.test(hash)) {
    return { ok: false, error: "Invalid Telegram initData hash format." };
  }

  const authDate = Number(params.get("auth_date") || "0");
  const nowSec = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(authDate) || authDate <= 0 || nowSec - authDate > MAX_INIT_DATA_AGE_SEC) {
    return { ok: false, error: "Expired Telegram session. Reopen from Telegram." };
  }

  const pairs: string[] = [];
  for (const [k, v] of params.entries()) {
    if (k !== "hash") pairs.push(`${k}=${v}`);
  }
  pairs.sort((a, b) => a.localeCompare(b));
  const dataCheckString = pairs.join("\n");

  const secretKey = crypto
    .createHmac("sha256", "WebAppData")
    .update(botToken)
    .digest();
  const computed = crypto
    .createHmac("sha256", secretKey)
    .update(dataCheckString)
    .digest("hex");

  const a = Buffer.from(computed, "hex");
  const b = Buffer.from(hash.toLowerCase(), "hex");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, error: "Invalid Telegram initData HMAC signature." };
  }

  const userRaw = params.get("user");
  if (!userRaw) {
    return { ok: false, error: "Telegram initData is missing user payload." };
  }

  try {
    const u = JSON.parse(userRaw) as {
      id?: number | string;
      username?: string;
      first_name?: string;
    };
    const id = u?.id != null ? String(u.id).trim() : "";
    if (!id || !/^\d+$/.test(id)) {
      return { ok: false, error: "Invalid Telegram user ID." };
    }
    return {
      ok: true,
      user: {
        tgUserId: id,
        username: u.username ? String(u.username) : null,
        firstName: u.first_name ? String(u.first_name) : null,
        authDate,
      },
    };
  } catch {
    return { ok: false, error: "Malformed Telegram user JSON." };
  }
}

export interface TelegramWidgetAuthPayload {
  id: number | string;
  first_name?: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
  auth_date: number | string;
  hash: string;
}

export function verifyTelegramLoginWidget(
  payload: TelegramWidgetAuthPayload,
  botToken: string
): { ok: true; user: VerifiedTelegramUser } | { ok: false; error: string } {
  if (!botToken) {
    return { ok: false, error: "Telegram auth is not configured on this server." };
  }
  const hash = String(payload?.hash || "").trim();
  if (!/^[0-9a-fA-F]{64}$/.test(hash)) {
    return { ok: false, error: "Invalid Telegram widget HMAC hash." };
  }
  const authDate = Number(payload.auth_date || 0);
  const nowSec = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(authDate) || authDate <= 0 || nowSec - authDate > MAX_INIT_DATA_AGE_SEC) {
    return { ok: false, error: "Expired Telegram login widget payload." };
  }
  const id = String(payload.id || "").trim();
  if (!/^\d+$/.test(id)) {
    return { ok: false, error: "Invalid Telegram user ID." };
  }

  const fields: Record<string, string> = {
    auth_date: String(payload.auth_date),
    id,
  };
  if (payload.first_name) fields.first_name = String(payload.first_name);
  if (payload.last_name) fields.last_name = String(payload.last_name);
  if (payload.photo_url) fields.photo_url = String(payload.photo_url);
  if (payload.username) fields.username = String(payload.username);

  const dataCheckString = Object.keys(fields)
    .sort()
    .map((k) => `${k}=${fields[k]}`)
    .join("\n");

  const secretKey = crypto.createHash("sha256").update(botToken).digest();
  const computed = crypto
    .createHmac("sha256", secretKey)
    .update(dataCheckString)
    .digest("hex");

  const a = Buffer.from(computed, "hex");
  const b = Buffer.from(hash.toLowerCase(), "hex");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, error: "Invalid Telegram login widget HMAC signature." };
  }

  return {
    ok: true,
    user: {
      tgUserId: id,
      username: payload.username ? String(payload.username) : null,
      firstName: payload.first_name ? String(payload.first_name) : null,
      authDate,
    },
  };
}

function resolveWalletStorePath(): string {
  const cfg = getConfig();
  return path.isAbsolute(cfg.WALLET_STORE_PATH)
    ? cfg.WALLET_STORE_PATH
    : path.resolve(process.cwd(), cfg.WALLET_STORE_PATH);
}

function readWalletDb(filePath: string): Record<string, StoredTgWalletRecord> {
  try {
    if (!fs.existsSync(filePath)) return {};
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, StoredTgWalletRecord>)
      : {};
  } catch {
    return {};
  }
}

export function getOrProvisionTelegramWallet(user: VerifiedTelegramUser): {
  address: string;
  tgUserId: string;
  username: string | null;
  created: boolean;
} {
  const filePath = resolveWalletStorePath();
  const db = readWalletDb(filePath);
  const existing = db[user.tgUserId];
  if (existing && typeof existing.address === "string" && existing.address.length >= 32) {
    return {
      address: existing.address,
      tgUserId: user.tgUserId,
      username: user.username ?? existing.username,
      created: false,
    };
  }

  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const rawPub = publicKey.export({ type: "spki", format: "der" }).subarray(-32);
  const address = bs58.encode(rawPub);
  const secretPkcs8B64 = privateKey
    .export({ type: "pkcs8", format: "der" })
    .toString("base64");

  db[user.tgUserId] = {
    tgUserId: user.tgUserId,
    username: user.username,
    address,
    secretPkcs8B64,
    createdAt: new Date().toISOString(),
  };

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, filePath);
  try {
    fs.chmodSync(filePath, 0o600);
  } catch {
    // ignore chmod failures on filesystems without posix perms
  }

  return {
    address,
    tgUserId: user.tgUserId,
    username: user.username,
    created: true,
  };
}
