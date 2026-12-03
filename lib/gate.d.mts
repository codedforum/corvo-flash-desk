export interface GateRules {
  mintRevoked?: boolean;
  freezeRevoked?: boolean;
  maxTop10Pct: number;
  maxDevPct: number;
  minPoolAgeMinutes: number;
  minLiquidityUsd: number;
}

export interface GateCheckItem {
  id: string;
  label: string;
  pass: boolean;
  value: string | number | boolean | null;
  limit: string | number | boolean | null;
  raw: unknown;
}

export interface GateVerdict {
  pass: boolean;
  checks: GateCheckItem[];
  failed: string[];
}

export const RULES: GateRules;

export function evaluate(
  input: {
    info?: Record<string, unknown>;
    pool?: Record<string, unknown>;
    sizeUsd?: number;
  },
  rules?: GateRules
): GateVerdict;
