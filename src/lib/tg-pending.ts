import "server-only";
import { randomBytes, timingSafeEqual } from "node:crypto";

interface PendingTgSession {
  code: string;
  secret: string;
  expiresAt: number;
  confirmedUser?: {
    tgUserId: string;
    username: string | null;
    firstName: string | null;
    authDate: number;
  };
}

const g = globalThis as typeof globalThis & {
  __corvoFlashTgSessions?: Map<string, PendingTgSession>;
  __corvoFlashTgUpdateOffset?: number;
  __corvoFlashTgBotUsername?: string;
};

const sessions = g.__corvoFlashTgSessions ?? new Map<string, PendingTgSession>();
g.__corvoFlashTgSessions = sessions;

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ234567";

function randomCode(len = 12): string {
  const bytes = randomBytes(len);
  let out = "";
  for (let i = 0; i < len; i += 1) {
    out += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return out;
}

function purgeExpired() {
  const now = Date.now();
  for (const [k, v] of sessions.entries()) {
    if (v.expiresAt < now - 60_000) {
      sessions.delete(k);
    }
  }
}

export async function resolveBotUsername(botToken: string, fallback = "CorvoFlashBot"): Promise<string> {
  if (g.__corvoFlashTgBotUsername) return g.__corvoFlashTgBotUsername;
  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/getMe`, {
      cache: "no-store",
    });
    const json = (await res.json()) as { ok?: boolean; result?: { username?: string } };
    if (json.ok && json.result?.username) {
      g.__corvoFlashTgBotUsername = json.result.username;
      return json.result.username;
    }
  } catch {
    // Fallback cleanly if network timeout
  }
  return fallback;
}

export function createDirectTgSession(ttlMs = 120_000): PendingTgSession {
  purgeExpired();
  const code = randomCode(12);
  const secret = randomBytes(24).toString("hex");
  const item: PendingTgSession = {
    code,
    secret,
    expiresAt: Date.now() + ttlMs,
  };
  sessions.set(code, item);
  return item;
}

export async function pollDirectTgSession(
  botToken: string,
  code: string,
  secret: string
): Promise<
  | { status: "pending" }
  | { status: "expired" }
  | { status: "ok"; user: NonNullable<PendingTgSession["confirmedUser"]> }
> {
  purgeExpired();
  const sess = sessions.get(code);
  if (!sess || Date.now() > sess.expiresAt) {
    sessions.delete(code);
    return { status: "expired" };
  }

  const a = Buffer.from(sess.secret);
  const b = Buffer.from(secret);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { status: "expired" };
  }

  if (sess.confirmedUser) {
    sessions.delete(code);
    return { status: "ok", user: sess.confirmedUser };
  }

  try {
    const offset = g.__corvoFlashTgUpdateOffset ?? 0;
    const qs = new URLSearchParams({
      timeout: "0",
      limit: "40",
      allowed_updates: JSON.stringify(["message"]),
    });
    if (offset > 0) qs.set("offset", String(offset));
    const res = await fetch(`https://api.telegram.org/bot${botToken}/getUpdates?${qs.toString()}`, {
      cache: "no-store",
    });
    const json = (await res.json()) as {
      ok?: boolean;
      result?: Array<{
        update_id: number;
        message?: {
          chat?: { id?: number };
          from?: { id?: number; username?: string; first_name?: string };
          text?: string;
          date?: number;
        };
      }>;
    };

    if (json.ok && Array.isArray(json.result)) {
      for (const upd of json.result) {
        if (upd.update_id >= (g.__corvoFlashTgUpdateOffset ?? 0)) {
          g.__corvoFlashTgUpdateOffset = upd.update_id + 1;
        }
        const txt = String(upd.message?.text || "").trim();
        const m = txt.match(/^\/start(?:@\w+)?\s+cf_([A-Z2-7]{12})$/);
        if (!m || !upd.message?.from?.id) continue;
        const target = sessions.get(m[1]);
        if (!target || Date.now() > target.expiresAt) continue;
        target.confirmedUser = {
          tgUserId: String(upd.message.from.id),
          username: upd.message.from.username ?? null,
          firstName: upd.message.from.first_name ?? null,
          authDate: upd.message.date ?? Math.floor(Date.now() / 1000),
        };
        if (upd.message.chat?.id) {
          fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              chat_id: upd.message.chat.id,
              text: "Corvo Flash web login confirmed. Return to your browser to trade.",
            }),
          }).catch(() => {});
        }
      }
    }
  } catch {
    // Ignore transient getUpdates errors while keeping session alive
  }

  const refreshed = sessions.get(code);
  if (refreshed?.confirmedUser) {
    sessions.delete(code);
    return { status: "ok", user: refreshed.confirmedUser };
  }
  return { status: "pending" };
}
