"use client";

/**
 * One wallet session for the whole app, from two sources:
 * - wallets installed in the browser (Wallet Standard: Phantom, Solflare, Backpack and others)
 * - Privy (Google, X, email), passed in through PrivyWalletContext when it loads
 * The session address always belongs to the key that signs. Nothing here holds a private key.
 */
import type {
  SolanaSignMessageFeature,
  SolanaSignTransactionFeature,
} from "@solana/wallet-standard-features";
import { getWallets } from "@wallet-standard/app";
import type { Wallet, WalletAccount } from "@wallet-standard/base";
import type {
  StandardConnectFeature,
  StandardDisconnectFeature,
  StandardEventsFeature,
} from "@wallet-standard/features";
import { createContext, useContext, useSyncExternalStore } from "react";
import type { Cluster } from "./launchpad/types.ts";

export type WalletSession = {
  readonly address: string;
  readonly walletName: string;
  /** Takes and returns a serialized transaction. Never sends it. */
  readonly signTransaction: (transaction: Uint8Array, cluster: Cluster) => Promise<Uint8Array>;
  readonly signMessage: (message: Uint8Array) => Promise<Uint8Array>;
};

export type WalletOption = { readonly name: string; readonly icon: string };

export type PrivyWallet = {
  readonly ready: boolean;
  readonly authenticated: boolean;
  readonly displayHandle: string;
  readonly twitterHandle: string | null;
  /** Short-lived proof of this sign-in, for our own server. */
  readonly accessToken: () => Promise<string | null>;
  /** Null until the embedded session holds a wallet that can sign. */
  readonly session: WalletSession | null;
  readonly login: () => void;
  readonly logout: () => Promise<void>;
  readonly sendEmailCode: (email: string) => Promise<void>;
  readonly verifyEmailCode: (code: string) => Promise<void>;
  readonly emailState: string;
  readonly loginWithOAuth: (provider: "google" | "twitter") => Promise<void>;
  readonly connectX: () => Promise<void>;
  readonly oauthLoading: boolean;
  /** Signed in, but the wallet that came with the account is not ready yet. */
  readonly settingUp: boolean;
  readonly setupError: Error | null;
  readonly retrySetup: () => void;
  /** From Google or X, to save typing at sign-up. Never taken from an email address. */
  readonly fullName: string | null;
};

/** Null when Privy is not configured or failed to load. Browser wallets still work. */
export const PrivyWalletContext = createContext<PrivyWallet | null>(null);

export const PRIVY_OPTION: WalletOption = {
  name: "Google, X or email",
  icon: "/assets/meems-favicon.svg",
};

type SigningWallet = Wallet & {
  readonly features: StandardConnectFeature &
    SolanaSignTransactionFeature &
    Partial<StandardDisconnectFeature & StandardEventsFeature & SolanaSignMessageFeature>;
};

type Snapshot = {
  readonly session: WalletSession | null;
  readonly available: readonly WalletOption[];
};

const STORAGE_KEY = "meems:wallet:v1";
const EMPTY: Snapshot = { session: null, available: [] };
const PREFERRED = ["Phantom", "Solflare", "Backpack"];

const listeners = new Set<() => void>();
let snapshot: Snapshot = EMPTY;
let started = false;
let activeWallet: SigningWallet | null = null;
let stopAccountEvents: (() => void) | null = null;

function canSign(wallet: Wallet): wallet is SigningWallet {
  return (
    wallet.chains.some((chain) => chain.startsWith("solana:")) &&
    "standard:connect" in wallet.features &&
    "solana:signTransaction" in wallet.features
  );
}

function signingWallets(): readonly SigningWallet[] {
  const rank = (name: string) => {
    const index = PREFERRED.indexOf(name);
    return index === -1 ? PREFERRED.length : index;
  };
  return getWallets()
    .get()
    .filter(canSign)
    .sort((a, b) => rank(a.name) - rank(b.name));
}

function publish(session: WalletSession | null): void {
  snapshot = {
    session,
    available: signingWallets().map(({ name, icon }) => ({ name, icon })),
  };
  for (const listener of listeners) {
    listener();
  }
}

function remember(name: string | null): void {
  try {
    if (name) {
      window.localStorage.setItem(STORAGE_KEY, name);
    } else {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Private browsing can block storage. The wallet still works for this visit.
  }
}

function remembered(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function sessionFor(wallet: SigningWallet, account: WalletAccount): WalletSession {
  return {
    address: account.address,
    walletName: wallet.name,
    signTransaction: async (transaction, cluster) => {
      const [output] = await wallet.features["solana:signTransaction"].signTransaction({
        account,
        transaction,
        chain: cluster === "devnet" ? "solana:devnet" : "solana:mainnet",
      });
      if (!output) {
        throw new Error(`${wallet.name} did not return a signed transaction.`);
      }
      return output.signedTransaction;
    },
    signMessage: async (message) => {
      const feature = wallet.features["solana:signMessage"];
      if (!feature) {
        throw new Error(`${wallet.name} cannot sign messages. Use another wallet.`);
      }
      const [output] = await feature.signMessage({ account, message });
      if (!output) {
        throw new Error(`${wallet.name} did not return a signature.`);
      }
      return output.signature;
    },
  };
}

function solanaAccount(accounts: readonly WalletAccount[]): WalletAccount | undefined {
  return accounts.find((account) => account.chains.some((chain) => chain.startsWith("solana:")));
}

function clearActive(): void {
  stopAccountEvents?.();
  stopAccountEvents = null;
  activeWallet = null;
  publish(null);
}

async function open(wallet: SigningWallet, silent: boolean): Promise<WalletSession | null> {
  const { accounts } = await wallet.features["standard:connect"].connect(
    silent ? { silent: true } : undefined,
  );
  const account = solanaAccount(accounts.length > 0 ? accounts : wallet.accounts);
  if (!account) {
    return null;
  }
  stopAccountEvents?.();
  activeWallet = wallet;
  const session = sessionFor(wallet, account);
  // Follow account switches inside the wallet, so the address shown is the one that signs.
  stopAccountEvents =
    wallet.features["standard:events"]?.on("change", ({ accounts: changed }) => {
      if (!changed) {
        return;
      }
      const next = solanaAccount(changed);
      if (next) {
        publish(sessionFor(wallet, next));
      } else {
        clearActive();
      }
    }) ?? null;
  remember(wallet.name);
  publish(session);
  return session;
}

function start(): void {
  if (started || typeof window === "undefined") {
    return;
  }
  started = true;
  let pending = remembered();
  const refresh = () => {
    publish(snapshot.session);
    const wallet = pending ? signingWallets().find(({ name }) => name === pending) : undefined;
    if (wallet && !activeWallet) {
      pending = null;
      // A silent reconnect that fails leaves the person signed out. They can connect again.
      open(wallet, true).catch(() => undefined);
    }
  };
  getWallets().on("register", refresh);
  getWallets().on("unregister", refresh);
  refresh();
}

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  start();
  return () => {
    listeners.delete(onChange);
  };
}

/** Connects an installed wallet. Without a name it uses the current one, or the first installed. */
export async function connectInstalledWallet(name?: string): Promise<WalletSession> {
  start();
  if (snapshot.session && (!name || name === activeWallet?.name)) {
    return snapshot.session;
  }
  const wallets = signingWallets();
  const wallet = name ? wallets.find((candidate) => candidate.name === name) : wallets[0];
  if (!wallet) {
    throw new Error(
      name
        ? `${name} is not installed in this browser.`
        : "No Solana wallet found. Install Phantom, Solflare or Backpack, then reload.",
    );
  }
  let session: WalletSession | null;
  try {
    session = await open(wallet, false);
  } catch {
    throw new Error(`${wallet.name} did not connect. Open it and try again.`);
  }
  if (!session) {
    throw new Error(`${wallet.name} has no Solana account. Add one in the wallet first.`);
  }
  return session;
}

async function disconnectInstalledWallet(): Promise<void> {
  const wallet = activeWallet;
  remember(null);
  clearActive();
  await wallet?.features["standard:disconnect"]?.disconnect().catch(() => undefined);
}

export type WalletState = {
  readonly session: WalletSession | null;
  readonly available: readonly WalletOption[];
  readonly connect: (name: string) => Promise<void>;
  readonly disconnect: () => Promise<void>;
};

/** A wallet the person picked directly wins over the Privy one, until they disconnect. */
export function useWallet(): WalletState {
  const installed = useSyncExternalStore(
    subscribe,
    () => snapshot,
    () => EMPTY,
  );
  const privy = useContext(PrivyWalletContext);
  return {
    session: installed.session ?? privy?.session ?? null,
    available: privy?.ready ? [PRIVY_OPTION, ...installed.available] : installed.available,
    connect: async (name) => {
      if (name !== PRIVY_OPTION.name) {
        await connectInstalledWallet(name);
        return;
      }
      if (!privy?.ready) {
        throw new Error("Sign-in is not available right now. Use a browser wallet.");
      }
      await disconnectInstalledWallet();
      if (!privy.authenticated) {
        privy.login();
      }
    },
    disconnect: async () => {
      await disconnectInstalledWallet();
      if (privy?.authenticated) {
        await privy.logout();
      }
    },
  };
}
