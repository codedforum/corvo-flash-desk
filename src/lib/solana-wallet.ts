"use client";

import { VersionedTransaction } from "@solana/web3.js";
import bs58 from "bs58";

export interface WalletStandardAccount {
  address: string;
  publicKey?: Uint8Array;
  chains?: readonly string[];
  features?: readonly string[];
}

export interface WalletStandardWallet {
  name: string;
  icon?: string;
  chains?: readonly string[];
  accounts?: readonly WalletStandardAccount[];
  features?: Record<
    string,
    {
      connect?: (opts?: { silent?: boolean }) => Promise<{ accounts: readonly WalletStandardAccount[] }>;
      disconnect?: () => Promise<void>;
      signMessage?: (...inputs: Array<{ account: WalletStandardAccount; message: Uint8Array }>) => Promise<
        Array<{ signature: Uint8Array }>
      >;
      signAndSendTransaction?: (
        ...inputs: Array<{
          account: WalletStandardAccount;
          transaction: Uint8Array;
          chain: string;
        }>
      ) => Promise<Array<{ signature: Uint8Array }>>;
      signTransaction?: (
        ...inputs: Array<{
          account: WalletStandardAccount;
          transaction: Uint8Array;
          chain?: string;
        }>
      ) => Promise<Array<{ signedTransaction: Uint8Array }>>;
    }
  >;
}

export interface LegacySolanaProvider {
  publicKey?: { toBase58(): string; toString(): string } | null;
  isPhantom?: boolean;
  isSolflare?: boolean;
  isBackpack?: boolean;
  connect: () => Promise<{ publicKey?: { toBase58(): string; toString(): string } }>;
  disconnect?: () => Promise<void>;
  signMessage?: (
    message: Uint8Array,
    display?: string
  ) => Promise<{ signature: Uint8Array } | Uint8Array>;
  signAndSendTransaction?: (
    tx: VersionedTransaction
  ) => Promise<{ signature: string } | string>;
  signTransaction?: (tx: VersionedTransaction) => Promise<VersionedTransaction>;
}

export interface ConnectedSolanaSigner {
  id: string;
  name: string;
  address: string;
  signMessage?: (msgBytes: Uint8Array) => Promise<Uint8Array>;
  signAndSendTransaction?: (tx: VersionedTransaction) => Promise<string>;
}

interface WalletWindow extends Window {
  phantom?: { solana?: LegacySolanaProvider };
  solflare?: LegacySolanaProvider;
  backpack?: { solana?: LegacySolanaProvider } | LegacySolanaProvider;
  okxwallet?: { solana?: LegacySolanaProvider };
  coinbaseSolana?: LegacySolanaProvider;
  braveSolana?: LegacySolanaProvider;
  glowSolana?: LegacySolanaProvider;
  solana?: LegacySolanaProvider;
}

const discoveredStandardWallets = new Map<string, WalletStandardWallet>();
let standardInitialized = false;

function registerStandardWallet(wallet: WalletStandardWallet) {
  if (!wallet || !wallet.name) return;
  const hasSolanaChain =
    !wallet.chains ||
    wallet.chains.length === 0 ||
    wallet.chains.some((c) => c.startsWith("solana:"));
  const f = wallet.features || {};
  if (!hasSolanaChain || (!f["standard:connect"] && !f["solana:signAndSendTransaction"])) {
    return;
  }
  discoveredStandardWallets.set(wallet.name.toLowerCase(), wallet);
}

export function initWalletStandardDiscovery(onUpdate?: () => void) {
  if (typeof window === "undefined") return;
  const nav = window.navigator as Navigator & { wallets?: Array<WalletStandardWallet> };
  if (Array.isArray(nav.wallets)) {
    for (const w of nav.wallets) registerStandardWallet(w);
  }
  if (!standardInitialized) {
    standardInitialized = true;
    const handleRegister = (event: Event) => {
      const custom = event as CustomEvent<(cb: (w: WalletStandardWallet) => void) => void>;
      if (typeof custom.detail === "function") {
        custom.detail((wallet: WalletStandardWallet) => {
          registerStandardWallet(wallet);
          onUpdate?.();
        });
      }
    };
    window.addEventListener("wallet-standard:register-wallet", handleRegister);
    try {
      window.dispatchEvent(
        new CustomEvent("wallet-standard:app-ready", {
          detail: {
            register: (...wallets: WalletStandardWallet[]) => {
              for (const w of wallets) registerStandardWallet(w);
              onUpdate?.();
            },
          },
        })
      );
    } catch {
      // Ignore environments without CustomEvent detail support
    }
  }
}

export interface WalletOptionItem {
  id: string;
  label: string;
  detected: boolean;
}

export function listSolanaWalletOptions(): WalletOptionItem[] {
  if (typeof window === "undefined") {
    return [
      { id: "phantom", label: "Phantom", detected: false },
      { id: "solflare", label: "Solflare", detected: false },
      { id: "backpack", label: "Backpack", detected: false },
      { id: "okx", label: "OKX Wallet", detected: false },
    ];
  }
  initWalletStandardDiscovery();
  const w = window as WalletWindow;
  const hasStandard = (nameSub: string) =>
    Array.from(discoveredStandardWallets.keys()).some((k) => k.includes(nameSub));

  const baseOptions: WalletOptionItem[] = [
    {
      id: "phantom",
      label: "Phantom",
      detected: Boolean(w.phantom?.solana || w.solana?.isPhantom || hasStandard("phantom")),
    },
    {
      id: "solflare",
      label: "Solflare",
      detected: Boolean(w.solflare || w.solana?.isSolflare || hasStandard("solflare")),
    },
    {
      id: "backpack",
      label: "Backpack",
      detected: Boolean(w.backpack || w.solana?.isBackpack || hasStandard("backpack")),
    },
    {
      id: "okx",
      label: "OKX Wallet",
      detected: Boolean(w.okxwallet?.solana || hasStandard("okx")),
    },
  ];

  const extraStandard: WalletOptionItem[] = [];
  for (const [, wallet] of discoveredStandardWallets.entries()) {
    const low = wallet.name.toLowerCase();
    if (
      low.includes("phantom") ||
      low.includes("solflare") ||
      low.includes("backpack") ||
      low.includes("okx")
    ) {
      continue;
    }
    extraStandard.push({
      id: `std:${low}`,
      label: wallet.name,
      detected: true,
    });
  }

  if (
    extraStandard.length === 0 &&
    (w.braveSolana || w.coinbaseSolana || w.glowSolana || w.solana)
  ) {
    extraStandard.push({
      id: "browser",
      label: w.braveSolana
        ? "Brave Wallet"
        : w.coinbaseSolana
        ? "Coinbase Wallet"
        : "Browser Wallet",
      detected: true,
    });
  }

  return [...baseOptions, ...extraStandard];
}

function adaptStandardWallet(
  wallet: WalletStandardWallet,
  id: string,
  connectedAccount?: WalletStandardAccount
): ConnectedSolanaSigner {
  const connectFeat = wallet.features?.["standard:connect"];
  const msgFeat = wallet.features?.["solana:signMessage"];
  const sendFeat = wallet.features?.["solana:signAndSendTransaction"];
  const resolveAccount = () => connectedAccount || wallet.accounts?.[0];

  return {
    id,
    name: wallet.name,
    address: resolveAccount()?.address || "",
    signMessage: msgFeat?.signMessage
      ? async (msgBytes: Uint8Array) => {
          const account = resolveAccount();
          if (!account) throw new Error("No active account in Wallet Standard provider.");
          const res = await msgFeat.signMessage!({ account, message: msgBytes });
          const first = Array.isArray(res) ? res[0] : res;
          if (!first?.signature) throw new Error("Empty message signature returned.");
          return first.signature;
        }
      : undefined,
    signAndSendTransaction: sendFeat?.signAndSendTransaction
      ? async (tx: VersionedTransaction) => {
          const account = resolveAccount();
          if (!account) throw new Error("No active account in Wallet Standard provider.");
          const res = await sendFeat.signAndSendTransaction!({
            account,
            transaction: tx.serialize(),
            chain: "solana:mainnet",
          });
          const first = Array.isArray(res) ? res[0] : res;
          if (!first?.signature) throw new Error("No transaction signature returned.");
          return bs58.encode(first.signature);
        }
      : undefined,
  };
  void connectFeat;
}

function adaptLegacyProvider(provider: LegacySolanaProvider, id: string, name: string): ConnectedSolanaSigner {
  return {
    id,
    name,
    address: provider.publicKey?.toBase58?.() || provider.publicKey?.toString?.() || "",
    signMessage: provider.signMessage
      ? async (msgBytes: Uint8Array) => {
          const signed = await provider.signMessage!(msgBytes, "utf8");
          return signed instanceof Uint8Array ? signed : signed.signature;
        }
      : undefined,
    signAndSendTransaction: provider.signAndSendTransaction
      ? async (tx: VersionedTransaction) => {
          const sent = await provider.signAndSendTransaction!(tx);
          return typeof sent === "string" ? sent : sent.signature;
        }
      : undefined,
  };
}

export async function connectSolanaWalletById(walletId: string): Promise<ConnectedSolanaSigner> {
  if (typeof window === "undefined") {
    throw new Error("Wallet connection is only available in the browser.");
  }
  initWalletStandardDiscovery();
  const w = window as WalletWindow;

  const findStandard = (substr: string) => {
    for (const [k, val] of discoveredStandardWallets.entries()) {
      if (k.includes(substr)) return val;
    }
    return null;
  };

  let legacy: LegacySolanaProvider | null = null;
  let displayName = walletId;

  if (walletId === "phantom") {
    displayName = "Phantom";
    legacy = w.phantom?.solana ?? (w.solana?.isPhantom ? w.solana : null);
  } else if (walletId === "solflare") {
    displayName = "Solflare";
    legacy = w.solflare ?? (w.solana?.isSolflare ? w.solana : null);
  } else if (walletId === "backpack") {
    displayName = "Backpack";
    const bp = w.backpack;
    if (bp && "solana" in bp && bp.solana) legacy = bp.solana;
    else if (bp && "connect" in bp) legacy = bp as LegacySolanaProvider;
    else if (w.solana?.isBackpack) legacy = w.solana;
  } else if (walletId === "okx") {
    displayName = "OKX Wallet";
    legacy = w.okxwallet?.solana ?? null;
  } else if (walletId === "browser") {
    displayName = "Browser Wallet";
    legacy =
      w.okxwallet?.solana ??
      w.braveSolana ??
      w.coinbaseSolana ??
      w.glowSolana ??
      w.solana ??
      null;
  }

  if (legacy) {
    const res = await legacy.connect();
    const addr =
      res?.publicKey?.toBase58?.() ||
      legacy.publicKey?.toBase58?.() ||
      legacy.publicKey?.toString?.() ||
      "";
    if (!addr) throw new Error(`No Solana address returned from ${displayName}.`);
    const signer = adaptLegacyProvider(legacy, walletId, displayName);
    signer.address = addr;
    return signer;
  }

  const stdName = walletId.startsWith("std:") ? walletId.slice(4) : walletId;
  const stdWallet = findStandard(stdName);
  if (stdWallet) {
    const connectFeat = stdWallet.features?.["standard:connect"];
    if (!connectFeat?.connect) {
      throw new Error(`${stdWallet.name} does not expose standard:connect.`);
    }
    const res = await connectFeat.connect();
    const acc = res?.accounts?.[0] || stdWallet.accounts?.[0];
    const addr = acc?.address || "";
    if (!addr) throw new Error(`No Solana account returned from ${stdWallet.name}.`);
    const signer = adaptStandardWallet(stdWallet, walletId, acc);
    signer.address = addr;
    return signer;
  }

  throw new Error(`${displayName} wallet extension was not detected in this browser.`);
}

export function buildMobileWalletDeepLinks(currentUrl: string) {
  const encoded = encodeURIComponent(currentUrl);
  return {
    phantomUrl: `https://phantom.app/ul/browse/${encoded}?ref=${encoded}`,
    solflareUrl: `https://solflare.com/ul/v1/browse/${encoded}?ref=${encoded}`,
  };
}
