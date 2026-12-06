import "server-only";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { getConfig } from "./config";
import { getStudyOverview } from "./study-service";

export const StudySnapshotSchema = z.object({
  generated: z.string().min(10),
  calls: z.number().nonnegative().optional().default(0),
  tokens: z
    .array(
      z.object({
        token: z.string().min(20).max(64),
        symbol: z.string().min(1).max(48),
        pool: z.string().min(20).max(64),
        created: z.string().min(8),
        status: z.number().int().optional(),
        traders: z.number().int().min(0),
        winners: z.number().int().min(0).optional(),
        tracked: z.number().int().min(0).optional(),
        totalProfit: z.number().finite().optional(),
        top1Share: z.number().finite().optional(),
        top5Share: z.number().finite().optional(),
      })
    )
    .min(1),
  rows: z.array(
    z.object({
      token: z.string().min(20).max(64),
      symbol: z.string().min(1).max(48),
      address: z.string().min(20).max(64),
      realized: z.number().finite(),
      unrealized: z.number().finite().optional().default(0),
      buys: z.number().int().min(0).optional().default(0),
      sells: z.number().int().min(0).optional().default(0),
      balance: z.number().finite().optional().default(0),
      avgBuy: z.number().finite().optional().default(0),
      avgSell: z.number().finite().optional().default(0),
      bot: z.boolean().optional(),
      win: z.boolean().optional(),
    })
  ),
  wallets: z.array(z.unknown()).optional(),
  summary: z.record(z.string(), z.unknown()).optional(),
});

export type ValidatedStudySnapshot = z.infer<typeof StudySnapshotSchema>;

export interface PublicStudyEngineTelemetry {
  ok: boolean;
  mode: "automated-engine" | "local-snapshot";
  liveEngineConnected: boolean;
  engineStatus: "running" | "idle" | "offline";
  generated: string;
  ageMinutes: number;
  totalTokensPolled: number;
  tokensWithTraderData: number;
  rawTraderRows: number;
  cleanWallets: number;
  cyclesCompleted: number | null;
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastAddedTokens: number | null;
}

interface RemoteEngineHealthPayload {
  ok?: boolean;
  running?: boolean;
  generated?: string;
  cyclesCompleted?: number;
  lastRunAt?: string | null;
  nextRunAt?: string | null;
  lastAdded?: number;
}

const globalForEngineSync = globalThis as unknown as {
  __studyEngineCache?: {
    checkedAt: number;
    remote: RemoteEngineHealthPayload | null;
  };
  __studyPullInFlight?: Promise<boolean> | null;
};

export function verifyStudySyncToken(provided: string | null | undefined): boolean {
  const expected = getConfig().STUDY_SYNC_TOKEN.trim();
  const token = (provided ?? "").trim();
  if (!expected || !token) return false;
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(token, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function resolveStudyDataPath(): string {
  const cfg = getConfig();
  return path.isAbsolute(cfg.STUDY_DATA_PATH)
    ? cfg.STUDY_DATA_PATH
    : path.resolve(process.cwd(), cfg.STUDY_DATA_PATH);
}

export function writeStudySnapshotAtomic(payload: ValidatedStudySnapshot): {
  tokens: number;
  tokensWithTraders: number;
  rows: number;
  generated: string;
} {
  const target = resolveStudyDataPath();
  const dir = path.dirname(target);
  fs.mkdirSync(dir, { recursive: true });

  if (fs.existsSync(target) && !fs.existsSync(`${target}.seed.bak`)) {
    try {
      fs.copyFileSync(target, `${target}.seed.bak`);
    } catch {
      // Non-fatal backup step
    }
  }

  const tmp = `${target}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(payload), "utf8");
  fs.renameSync(tmp, target);

  return {
    tokens: payload.tokens.length,
    tokensWithTraders: payload.tokens.filter((t) => t.traders > 0).length,
    rows: payload.rows.length,
    generated: payload.generated,
  };
}

async function fetchRemoteHealth(force = false): Promise<RemoteEngineHealthPayload | null> {
  const cfg = getConfig();
  const base = cfg.STUDY_ENGINE_URL.trim().replace(/\/+$/, "");
  if (!base) return null;

  const now = Date.now();
  const cached = globalForEngineSync.__studyEngineCache;
  if (!force && cached && now - cached.checkedAt < 15_000) {
    return cached.remote;
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 1_800);
  try {
    const headers: Record<string, string> = { accept: "application/json" };
    if (cfg.STUDY_SYNC_TOKEN) {
      headers["x-study-sync-token"] = cfg.STUDY_SYNC_TOKEN;
    }
    const res = await fetch(`${base}/health`, {
      headers,
      signal: ctrl.signal,
      cache: "no-store",
    });
    if (!res.ok) {
      globalForEngineSync.__studyEngineCache = { checkedAt: now, remote: null };
      return null;
    }
    const json = (await res.json()) as RemoteEngineHealthPayload;
    globalForEngineSync.__studyEngineCache = { checkedAt: now, remote: json };
    return json;
  } catch {
    globalForEngineSync.__studyEngineCache = { checkedAt: now, remote: null };
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function pullSnapshotFromEngineIfNewer(localGeneratedIso: string): Promise<boolean> {
  const cfg = getConfig();
  const base = cfg.STUDY_ENGINE_URL.trim().replace(/\/+$/, "");
  if (!base || !cfg.STUDY_SYNC_TOKEN) return false;

  if (globalForEngineSync.__studyPullInFlight) {
    return globalForEngineSync.__studyPullInFlight;
  }

  const task = (async () => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6_000);
    try {
      const res = await fetch(`${base}/study.json`, {
        headers: {
          accept: "application/json",
          "x-study-sync-token": cfg.STUDY_SYNC_TOKEN,
        },
        signal: ctrl.signal,
        cache: "no-store",
      });
      if (!res.ok) return false;
      const raw = await res.json();
      const parsed = StudySnapshotSchema.safeParse(raw);
      if (!parsed.success) return false;
      const remoteMs = Date.parse(parsed.data.generated);
      const localMs = Date.parse(localGeneratedIso);
      if (Number.isFinite(remoteMs) && Number.isFinite(localMs) && remoteMs <= localMs) {
        return false;
      }
      writeStudySnapshotAtomic(parsed.data);
      return true;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
      globalForEngineSync.__studyPullInFlight = null;
    }
  })();

  globalForEngineSync.__studyPullInFlight = task;
  return task;
}

export async function triggerRemoteEngineCycle(): Promise<boolean> {
  const cfg = getConfig();
  const base = cfg.STUDY_ENGINE_URL.trim().replace(/\/+$/, "");
  if (!base || !cfg.STUDY_SYNC_TOKEN) return false;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2_500);
  try {
    const res = await fetch(`${base}/trigger`, {
      method: "POST",
      headers: {
        accept: "application/json",
        "x-study-sync-token": cfg.STUDY_SYNC_TOKEN,
      },
      signal: ctrl.signal,
      cache: "no-store",
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function getStudyEngineTelemetry(forceCheck = false): Promise<PublicStudyEngineTelemetry> {
  let overview = getStudyOverview();
  const remote = await fetchRemoteHealth(forceCheck);

  if (remote?.generated) {
    const remoteMs = Date.parse(remote.generated);
    const localMs = Date.parse(overview.generated);
    if (Number.isFinite(remoteMs) && (!Number.isFinite(localMs) || remoteMs > localMs)) {
      const pulled = await pullSnapshotFromEngineIfNewer(overview.generated);
      if (pulled) {
        overview = getStudyOverview();
      }
    }
  }

  const generatedMs = Date.parse(overview.generated);
  const ageMinutes = Number.isFinite(generatedMs)
    ? Math.max(0, Math.round((Date.now() - generatedMs) / 60_000))
    : 0;

  return {
    ok: true,
    mode: remote ? "automated-engine" : "local-snapshot",
    liveEngineConnected: Boolean(remote?.ok),
    engineStatus: remote?.ok ? (remote.running ? "running" : "idle") : "offline",
    generated: overview.generated,
    ageMinutes,
    totalTokensPolled: overview.counts.totalTokensPolled,
    tokensWithTraderData: overview.counts.tokensWithTraderData,
    rawTraderRows: overview.counts.rawTraderRows,
    cleanWallets: overview.counts.cleanWallets,
    cyclesCompleted: typeof remote?.cyclesCompleted === "number" ? remote.cyclesCompleted : null,
    lastRunAt: remote?.lastRunAt ?? null,
    nextRunAt: remote?.nextRunAt ?? null,
    lastAddedTokens: typeof remote?.lastAdded === "number" ? remote.lastAdded : null,
  };
}
