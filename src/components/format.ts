export function formatPriceUsd(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "--";
  if (value === 0) return "$0.00";
  if (value >= 1000) {
    return `$${value.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }
  if (value >= 1) {
    return `$${value.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 4,
    })}`;
  }
  if (value >= 0.01) return `$${value.toFixed(4)}`;
  if (value >= 0.0001) return `$${value.toFixed(6)}`;
  return `$${value.toFixed(8)}`;
}

export function formatCompactUsd(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "--";
  const abs = Math.abs(value);
  if (abs < 0.005) return "$0.00";
  const sign = value < 0 ? "-" : "";
  if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(1)}K`;
  return `${sign}$${abs.toFixed(2)}`;
}

/** Format USD amounts for fill audits without dropping sub-cent costs into -$0.00. */
export function formatAuditUsd(value: number | null | undefined, signed = false): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "--";
  const abs = Math.abs(value);
  if (abs === 0) return "$0.00";
  const sign = value < 0 ? "-" : signed ? "+" : "";
  if (abs >= 0.01) {
    if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(2)}T`;
    if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
    if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
    if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(1)}K`;
    return `${sign}$${abs.toFixed(2)}`;
  }
  if (abs >= 0.0001) return `${sign}$${abs.toFixed(4)}`;
  return `${value < 0 ? "-" : ""}<$0.0001`;
}

export function formatCompactNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "--";
  if (value >= 1e9) return `${(value / 1e9).toFixed(2)}B`;
  if (value >= 1e6) return `${(value / 1e6).toFixed(2)}M`;
  if (value >= 1e3) return `${(value / 1e3).toFixed(1)}K`;
  return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

export function shortAddress(address: string, head = 4, tail = 4): string {
  if (!address) return "--";
  if (address.length <= head + tail + 3) return address;
  return `${address.slice(0, head)}...${address.slice(-tail)}`;
}

export function formatRatioPct(ratio: number | null | undefined, digits = 1): string {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return "--";
  return `${(ratio * 100).toFixed(digits)}%`;
}

export function formatDateTimeUtc(iso: string | null | undefined): string {
  if (!iso) return "--";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--";
  return d.toISOString().replace("T", " ").slice(0, 16) + " UTC";
}

export function formatShortDateTimeUtc(iso: string | null | undefined): string {
  if (!iso) return "--";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--";
  return d.toISOString().slice(5, 16).replace("T", " ");
}

export function formatDurationCompact(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes) || minutes < 0) {
    return "--";
  }
  if (minutes < 1) return "<1m";
  if (minutes < 60) return `${Math.round(minutes)}m`;
  const hrs = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  if (hrs < 24) return `${hrs}h ${mins}m`;
  const days = Math.floor(hrs / 24);
  return `${days}d ${hrs % 24}h`;
}

export function formatBotReason(reason: "PNL_CEILING" | "BALANCE_CEILING" | "TRADE_CEILING"): string {
  switch (reason) {
    case "PNL_CEILING":
      return "PnL > ceiling";
    case "BALANCE_CEILING":
      return "Balance > ceiling";
    case "TRADE_CEILING":
      return "Trades > ceiling";
  }
}

export function formatGateCheckValue(id: string, value: unknown): string {
  if (value === null || value === undefined) return "--";
  if (id === "mint_authority" || id === "freeze_authority") {
    const s = String(value).trim().toLowerCase();
    if (s === "no" || s === "false" || s === "revoked") return "Revoked";
    if (s === "yes" || s === "true" || s === "active") return "Active";
    return String(value);
  }
  if (id === "honeypot") {
    const s = String(value).trim().toLowerCase();
    if (s === "no" || s === "false") return "No";
    if (s === "yes" || s === "true") return "Flagged";
    return String(value);
  }
  if (typeof value !== "number") return String(value);
  if (!Number.isFinite(value)) return "--";
  if (id === "liquidity" || id === "size_vs_depth") return formatCompactUsd(value);
  if (id === "pool_age") return formatDurationCompact(value);
  if (id === "top10" || id === "dev_holding") return `${value.toFixed(value < 10 ? 2 : 1)}%`;
  return String(value);
}

export function decodeHtmlEntities(input: string | null | undefined): string {
  if (!input) return "";
  return input
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&apos;", "'");
}

export function formatFillBps(bps: number | null | undefined): string {
  if (bps === null || bps === undefined || !Number.isFinite(bps)) return "--";
  if (bps === 0) return "at market";
  return bps > 0 ? `${bps} bps worse than market` : `${-bps} bps better than market`;
}
