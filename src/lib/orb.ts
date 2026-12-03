export const ORB_TOKEN_BASE = "https://orbmarkets.io/token";
export const ORB_TX_BASE = "https://orbmarkets.io/tx";
export const ORB_ADDRESS_BASE = "https://orbmarkets.io/address";

export function orbTokenUrl(mint: string | null | undefined): string {
  const clean = String(mint || "").trim();
  if (!clean) return ORB_TOKEN_BASE;
  return `${ORB_TOKEN_BASE}/${encodeURIComponent(clean)}`;
}

export function orbTxUrl(signature: string | null | undefined): string {
  const clean = String(signature || "").trim();
  if (!clean) return ORB_TX_BASE;
  return `${ORB_TX_BASE}/${encodeURIComponent(clean)}`;
}

export function orbAddressUrl(address: string | null | undefined): string {
  const clean = String(address || "").trim();
  if (!clean) return ORB_ADDRESS_BASE;
  return `${ORB_ADDRESS_BASE}/${encodeURIComponent(clean)}`;
}
