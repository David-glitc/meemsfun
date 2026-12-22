"use client";

import {
  PrivyProvider,
  useLogin,
  useLoginWithEmail,
  useLoginWithOAuth,
  usePrivy,
} from "@privy-io/react-auth";
import {
  toSolanaWalletConnectors,
  useConnectedStandardWallets,
  useCreateWallet,
} from "@privy-io/react-auth/solana";
import { createSolanaRpc, createSolanaRpcSubscriptions } from "@solana/kit";
import { useMutation, useQuery } from "@tanstack/react-query";
import WalletBackpack from "@web3icons/react/icons/wallets/WalletBackpack";
import WalletPhantom from "@web3icons/react/icons/wallets/WalletPhantom";
import WalletSolflare from "@web3icons/react/icons/wallets/WalletSolflare";
import Link from "next/link";
import { Component, type ErrorInfo, type ReactNode, useContext, useState } from "react";
import { Face } from "@/components/marks";
import { profileQuery } from "@/lib/api";
import { shortAddress } from "@/lib/format";
import { waitFor } from "@/lib/waiting";
import { PRIVY_OPTION, PrivyWalletContext, useWallet } from "@/lib/wallet";

const PRIVY_APP_ID = process.env["NEXT_PUBLIC_PRIVY_APP_ID"] ?? "";
/** Privy throws while rendering if the id has another length. */
const PRIVY_CONFIGURED = PRIVY_APP_ID.length === 25;
const MODAL_ID = "meems-auth-dialog";

type User = NonNullable<ReturnType<typeof usePrivy>["user"]>;

function displayHandleOf(user: User | null): string {
  return user?.twitter?.username ?? user?.google?.name ?? user?.email?.address.split("@")[0] ?? "";
}

/** Turns Privy's headless hooks into the plain value that lib/wallet.ts reads. */
function PrivyBridge({ children }: { readonly children: ReactNode }): ReactNode {
  const { ready, authenticated, user, logout, linkTwitter, getAccessToken } = usePrivy();
  const { wallets, ready: walletsReady } = useConnectedStandardWallets();
  const { createWallet } = useCreateWallet();
  const { login } = useLogin();
  const emailAuth = useLoginWithEmail({
    onComplete: () => {
      closeAuthDialog();
    },
  });
  const oauth = useLoginWithOAuth({
    onComplete: () => {
      closeAuthDialog();
    },
  });

  // Only wallets that are connected now and linked to this account: those can sign.
  const linked = new Set(
    (user?.linkedAccounts ?? []).flatMap((account) =>
      account.type === "wallet" && account.chainType === "solana" ? [account.address] : [],
    ),
  );
  const wallet = authenticated ? wallets.find(({ address }) => linked.has(address)) : undefined;

  // Privy only makes a wallet by itself inside its own window. Ours signs people in without it, so
  // anybody who came with Google, X or an email still needs one before they can do anything.
  const social = Boolean(user?.google ?? user?.twitter ?? user?.email);
  const hasOwn = (user?.linkedAccounts ?? []).some(
    (account) =>
      account.type === "wallet" &&
      account.chainType === "solana" &&
      account.walletClientType === "privy",
  );
  const needsWallet =
    ready && walletsReady && authenticated && social && !hasOwn && wallet === undefined;
  const setup = useQuery({
    queryKey: ["privy-first-wallet", user?.id ?? ""],
    queryFn: async () => (await createWallet()).wallet.address,
    enabled: needsWallet,
    staleTime: Number.POSITIVE_INFINITY,
    retry: 2,
  });

  return (
    <PrivyWalletContext
      value={{
        ready,
        authenticated,
        displayHandle: displayHandleOf(user),
        twitterHandle: user?.twitter?.username ?? null,
        accessToken: getAccessToken,
        login: () => login(),
        logout,
        sendEmailCode: async (email) => {
          await emailAuth.sendCode({ email });
        },
        verifyEmailCode: async (code) => {
          await emailAuth.loginWithCode({ code });
        },
        emailState: emailAuth.state.status,
        loginWithOAuth: async (provider) => {
          await oauth.initOAuth({ provider });
        },
        connectX: async () => {
          if (authenticated) {
            linkTwitter();
            return;
          }
          await oauth.initOAuth({ provider: "twitter" });
        },
        oauthLoading: oauth.loading,
        settingUp: needsWallet,
        setupError: setup.error,
        retrySetup: () => void setup.refetch(),
        fullName: user?.google?.name ?? user?.twitter?.name ?? null,
        session: wallet
          ? {
              address: wallet.address,
              walletName: wallet.standardWallet.name,
              signTransaction: async (transaction, cluster) => {
                const { signedTransaction } = await waitFor("Approve it in your wallet", () =>
                  wallet.signTransaction({
                    transaction,
                    chain: cluster === "devnet" ? "solana:devnet" : "solana:mainnet",
                  }),
                );
                return signedTransaction;
              },
              signMessage: async (message) =>
                (await waitFor("Approve it in your wallet", () => wallet.signMessage({ message })))
                  .signature,
            }
          : null,
      }}
    >
      {children}
    </PrivyWalletContext>
  );
}

type BoundaryProps = { readonly children: ReactNode; readonly fallback: ReactNode };

/** If Privy cannot start, the app renders without it and browser wallets still work. */
class PrivyBoundary extends Component<BoundaryProps, { readonly failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { readonly failed: boolean } {
    return { failed: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    // biome-ignore lint/suspicious/noConsole: keep Privy runtime failures visible in the browser console
    console.error("Privy failed to render", error, info.componentStack);
  }

  override render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

const solanaConnectors = toSolanaWalletConnectors();
/**
 * Privy's Solana approval modal reads these RPCs. Without them `signTransaction` throws while
 * opening its modal, which used to trip PrivyBoundary and drop the signed-in session.
 */
const solanaRpcs = {
  "solana:mainnet": {
    rpc: createSolanaRpc("https://solana-rpc.publicnode.com"),
    rpcSubscriptions: createSolanaRpcSubscriptions("wss://solana-rpc.publicnode.com"),
  },
  "solana:devnet": {
    rpc: createSolanaRpc("https://api.devnet.solana.com"),
    rpcSubscriptions: createSolanaRpcSubscriptions("wss://api.devnet.solana.com"),
  },
};

export function WalletProvider({ children }: { readonly children: ReactNode }): ReactNode {
  if (!PRIVY_CONFIGURED) {
    return children;
  }
  return (
    <PrivyBoundary fallback={children}>
      <PrivyProvider
        appId={PRIVY_APP_ID}
        config={{
          appearance: {
            theme: "dark",
            accentColor: "#B6FF00",
            logo: "/assets/meems-favicon.svg",
            walletChainType: "solana-only",
          },
          loginMethods: ["google", "twitter", "email", "wallet"],
          externalWallets: { solana: { connectors: solanaConnectors } },
          embeddedWallets: { solana: { createOnLogin: "users-without-wallets" } },
          solana: { rpcs: solanaRpcs },
        }}
      >
        <PrivyBridge>{children}</PrivyBridge>
      </PrivyProvider>
    </PrivyBoundary>
  );
}

export type MeemsAuthState = {
  readonly enabled: boolean;
  readonly ready: boolean;
  readonly authenticated: boolean;
  /** Empty until there is a wallet that can sign. */
  readonly solanaAddress: string;
  readonly displayHandle: string;
  readonly twitterHandle: string | null;
  readonly login: () => void;
  readonly logout: () => Promise<void>;
  readonly connectX: () => Promise<void>;
};

export function useMeemsAuth(): MeemsAuthState {
  const privy = useContext(PrivyWalletContext);
  const { session, disconnect } = useWallet();
  return {
    enabled: PRIVY_CONFIGURED,
    ready: privy?.ready ?? !PRIVY_CONFIGURED,
    authenticated: session !== null || (privy?.authenticated ?? false),
    solanaAddress: session?.address ?? "",
    displayHandle: privy?.displayHandle ?? "",
    twitterHandle: privy?.twitterHandle ?? null,
    login: openAuthDialog,
    logout: disconnect,
    connectX:
      privy?.connectX ??
      (async () => {
        openAuthDialog();
      }),
  };
}

function openAuthDialog(): void {
  const el = document.getElementById(MODAL_ID);
  if (el instanceof HTMLDialogElement && !el.open) {
    el.showModal();
  }
}

function closeAuthDialog(): void {
  const el = document.getElementById(MODAL_ID);
  if (el instanceof HTMLDialogElement && el.open) {
    el.close();
  }
}

/** Opens the custom headless MEEMS sign-in dialog. */
export function useSignIn(): () => void {
  return openAuthDialog;
}

function GoogleMark(): ReactNode {
  return (
    <svg
      viewBox="0 0 24 24"
      width={18}
      height={18}
      aria-hidden="true"
    >
      <path
        fill="#EA4335"
        d="M12 10.2v3.9h5.4c-.2 1.3-1.5 3.8-5.4 3.8-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.3 14.6 2.4 12 2.4 6.7 2.4 2.4 6.7 2.4 12S6.7 21.6 12 21.6c6.9 0 9.1-4.8 9.1-7.3 0-.5-.1-.9-.1-1.3H12z"
      />
    </svg>
  );
}

function XMark(): ReactNode {
  return (
    <svg
      viewBox="0 0 24 24"
      width={16}
      height={16}
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

function MeemsMiniMark(): ReactNode {
  return (
    <svg
      viewBox="0 0 64 64"
      width={24}
      height={24}
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M11.5 31.2C10.1 26.8 13.8 14.5 21.6 14.5C26.4 14.5 29.1 19.6 32 22.1C34.9 19.6 37.6 14.5 42.4 14.5C50.2 14.5 53.9 26.8 52.5 31.2C51.6 34.1 47.4 33.9 44.7 31.2C42.9 29.4 41.3 26.5 39.3 26.5C37.1 26.5 35.4 31.6 32 31.6C28.6 31.6 26.9 26.5 24.7 26.5C22.7 26.5 21.1 29.4 19.3 31.2C16.6 33.9 12.4 34.1 11.5 31.2Z"
        fill="#F4F4F0"
      />
      <path
        d="M12.2 40.8C13.6 36.1 20.6 34.8 26.4 37.6C29.4 39.1 31.1 41.6 30.8 43.2C30.5 44.4 28.6 44.1 26.4 43.1C22.7 41.4 18.8 41.2 17.5 42.3C18.9 44.4 23.8 45.7 28.1 46.2C30.1 46.4 31.2 47.6 30.4 49.4C28.8 52.8 21.4 53.6 15.8 50.4C12.3 48.4 11.1 44.3 12.2 40.8Z"
        fill="#B6FF00"
      />
      <path
        d="M51.8 40.8C50.4 36.1 43.4 34.8 37.6 37.6C34.6 39.1 32.9 41.6 33.2 43.2C33.5 44.4 35.4 44.1 37.6 43.1C41.3 41.4 45.2 41.2 46.5 42.3C45.1 44.4 40.2 45.7 35.9 46.2C33.9 46.4 32.8 47.6 33.6 49.4C35.2 52.8 42.6 53.6 48.2 50.4C51.7 48.4 52.9 44.3 51.8 40.8Z"
        fill="#B6FF00"
      />
    </svg>
  );
}

type AuthTab = "social" | "wallets";

const WALLET_INSTALLERS = [
  { name: "Phantom", href: "https://phantom.app", icon: WalletPhantom },
  { name: "Solflare", href: "https://solflare.com", icon: WalletSolflare },
  { name: "Backpack", href: "https://backpack.app", icon: WalletBackpack },
] as const;

function formatChipName(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    return "";
  }
  if (trimmed.includes(" ")) {
    return trimmed;
  }
  return trimmed.startsWith("@") ? trimmed : `@${trimmed}`;
}

export function ConnectWalletButton(): ReactNode {
  const privy = useContext(PrivyWalletContext);
  const { session, available, connect, disconnect } = useWallet();
  const profile = useQuery(profileQuery(session?.address ?? ""));
  const [selectedTab, setSelectedTab] = useState<AuthTab | null>(null);
  const [emailInput, setEmailInput] = useState("");
  const [otpInput, setOtpInput] = useState("");
  const [codeSentTo, setCodeSentTo] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const privyUnavailable = PRIVY_CONFIGURED && !privy;
  const notReadyMessage = privyUnavailable
    ? "Sign-in couldn't start. Reload the page and try again."
    : "Sign-in is warming up — try again in a second or connect a wallet.";

  const connecting = useMutation({
    mutationFn: connect,
    onMutate: () => setAuthError(null),
    onSuccess: closeAuthDialog,
    onError: (err) => setAuthError(err instanceof Error ? err.message : "Could not connect."),
  });

  const leaving = useMutation({
    mutationFn: disconnect,
    onSuccess: () => {
      setCodeSentTo(null);
      setOtpInput("");
      setAuthError(null);
      closeAuthDialog();
    },
  });

  const sendCodeMut = useMutation({
    mutationFn: async (email: string) => {
      if (!privy?.ready) {
        throw new Error(notReadyMessage);
      }
      await privy.sendEmailCode(email);
    },
    onMutate: () => setAuthError(null),
    onSuccess: (_, email) => {
      setCodeSentTo(email);
      setOtpInput("");
    },
    onError: (err) => setAuthError(err instanceof Error ? err.message : "Could not send code."),
  });

  const verifyCodeMut = useMutation({
    mutationFn: async (code: string) => {
      if (!privy?.ready) {
        throw new Error(notReadyMessage);
      }
      await privy.verifyEmailCode(code);
    },
    onMutate: () => setAuthError(null),
    onSuccess: () => {
      setCodeSentTo(null);
      setOtpInput("");
      closeAuthDialog();
    },
    onError: (err) => setAuthError(err instanceof Error ? err.message : "Invalid code. Try again."),
  });

  const oauthMut = useMutation({
    mutationFn: async (provider: "google" | "twitter") => {
      if (!privy?.ready) {
        throw new Error(notReadyMessage);
      }
      await privy.loginWithOAuth(provider);
    },
    onMutate: () => setAuthError(null),
    onError: (err) => setAuthError(err instanceof Error ? err.message : "Social sign-in failed."),
  });

  const browserWallets = available.filter(({ name }) => name !== PRIVY_OPTION.name);
  const signedInWithoutWallet = !session && (privy?.authenticated ?? false);
  const isSignedIn = session !== null || signedInWithoutWallet;
  const showSocialTab = PRIVY_CONFIGURED && !signedInWithoutWallet;
  const activeTab: AuthTab = showSocialTab ? (selectedTab ?? "social") : "wallets";

  const profileHandle =
    profile.data?.handle ??
    privy?.twitterHandle ??
    (privy?.displayHandle ? privy.displayHandle : null);

  const chipLabel = profileHandle
    ? formatChipName(profileHandle)
    : session
      ? shortAddress(session.address)
      : "Account";
  const isAddressFallback = !profileHandle && session !== null;
  const avatarSeed = session?.address ?? profileHandle ?? "meems-user";
  const avatarUrl = profile.data?.avatarUrl ?? null;

  async function copyAddress(): Promise<void> {
    if (!session?.address || typeof navigator === "undefined" || !navigator.clipboard) {
      return;
    }
    await navigator.clipboard.writeText(session.address);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

  const busy =
    connecting.isPending ||
    sendCodeMut.isPending ||
    verifyCodeMut.isPending ||
    oauthMut.isPending ||
    (privy?.oauthLoading ?? false);

  return (
    <>
      {isSignedIn ? (
        <button
          type="button"
          className="nav-user-chip meems-focusable"
          onClick={openAuthDialog}
          aria-label={`Account menu for ${chipLabel}`}
        >
          <span
            className="nav-user-avatar"
            aria-hidden="true"
          >
            <Face
              wallet={avatarSeed}
              avatarUrl={avatarUrl}
              size="small"
            />
            <span className="auth-live-dot nav-user-dot" />
          </span>
          <span className={`nav-user-name${isAddressFallback ? " meems-numeric" : ""}`}>
            {chipLabel}
          </span>
        </button>
      ) : (
        <button
          type="button"
          className="btn btn-small btn-light meems-focusable"
          onClick={openAuthDialog}
        >
          Sign in
        </button>
      )}

      <dialog
        id={MODAL_ID}
        className="auth-dialog"
        aria-labelledby="meems-auth-title"
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            closeAuthDialog();
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            closeAuthDialog();
          }
        }}
      >
        <div className="auth-dialog-card">
          <div className="auth-dialog-head">
            <div className="auth-dialog-brand">
              <span className="auth-dialog-icon">
                <MeemsMiniMark />
              </span>
              <div>
                <h2 id="meems-auth-title">{session ? "Connected" : "Sign in to MEEMS"}</h2>
                <p className="quiet">
                  {session ? session.walletName : "Trade and launch meemcoins on Solana."}
                </p>
              </div>
            </div>
            <button
              type="button"
              className="auth-dialog-close meems-focusable"
              aria-label="Close sign in"
              onClick={closeAuthDialog}
            >
              ×
            </button>
          </div>

          {session ? (
            <div className="auth-signed-in">
              <div className="auth-profile-row">
                <Face
                  wallet={avatarSeed}
                  avatarUrl={avatarUrl}
                  size="small"
                />
                <div className="auth-profile-meta">
                  <span className={`auth-profile-name${isAddressFallback ? " meems-numeric" : ""}`}>
                    {chipLabel}
                  </span>
                  <span className="quiet auth-profile-sub">{session.walletName}</span>
                </div>
              </div>
              <div className="auth-address-box meems-numeric">
                <span>{session.address}</span>
                <button
                  type="button"
                  className="btn btn-small btn-quiet meems-focusable"
                  onClick={() => void copyAddress()}
                >
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
              <div className="auth-signed-actions">
                <Link
                  href="/u"
                  className="btn btn-small btn-light meems-focusable"
                  onClick={closeAuthDialog}
                >
                  Open profile
                </Link>
                <button
                  type="button"
                  className="btn btn-small btn-quiet meems-focusable"
                  disabled={leaving.isPending}
                  onClick={() => leaving.mutate()}
                >
                  {leaving.isPending ? "Signing out..." : "Sign out"}
                </button>
              </div>
            </div>
          ) : (
            <div className="auth-flows">
              {signedInWithoutWallet && (
                <div
                  className="auth-notice"
                  role="status"
                >
                  Signed in{privy?.displayHandle ? ` as @${privy.displayHandle}` : ""}. Connect a
                  Solana wallet below to sign trades.
                </div>
              )}

              {showSocialTab && (
                <div
                  className="auth-tabs"
                  role="tablist"
                  aria-label="Sign-in method"
                >
                  <button
                    type="button"
                    role="tab"
                    id="auth-tab-social"
                    aria-selected={activeTab === "social"}
                    aria-controls="auth-panel-social"
                    className="auth-tab meems-focusable"
                    onClick={() => {
                      setSelectedTab("social");
                      setAuthError(null);
                    }}
                  >
                    Social &amp; Email
                  </button>
                  <button
                    type="button"
                    role="tab"
                    id="auth-tab-wallets"
                    aria-selected={activeTab === "wallets"}
                    aria-controls="auth-panel-wallets"
                    className="auth-tab meems-focusable"
                    onClick={() => {
                      setSelectedTab("wallets");
                      setAuthError(null);
                    }}
                  >
                    <span>Solana Wallets</span>
                    {browserWallets.length > 0 && (
                      <span className="auth-tab-badge meems-numeric">{browserWallets.length}</span>
                    )}
                  </button>
                </div>
              )}

              {activeTab === "social" && showSocialTab ? (
                <div
                  id="auth-panel-social"
                  role="tabpanel"
                  aria-labelledby="auth-tab-social"
                  className="auth-tab-panel"
                >
                  <div className="auth-social-stack">
                    <button
                      type="button"
                      className="auth-social-btn meems-focusable"
                      disabled={busy || !privy?.ready}
                      onClick={() => oauthMut.mutate("google")}
                    >
                      <GoogleMark />
                      <span>Continue with Google</span>
                    </button>
                    <button
                      type="button"
                      className="auth-social-btn meems-focusable"
                      disabled={busy || !privy?.ready}
                      onClick={() => oauthMut.mutate("twitter")}
                    >
                      <XMark />
                      <span>Continue with X</span>
                    </button>
                  </div>

                  <div className="auth-divider">
                    <span>or email code</span>
                  </div>

                  {!codeSentTo ? (
                    <form
                      className="auth-email-form"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const trimmed = emailInput.trim();
                        if (trimmed) {
                          sendCodeMut.mutate(trimmed);
                        }
                      }}
                    >
                      <label
                        htmlFor="meems-auth-email"
                        className="sr-only"
                      >
                        Email address
                      </label>
                      <div className="auth-email-row">
                        <input
                          id="meems-auth-email"
                          type="email"
                          required
                          autoComplete="email"
                          placeholder="you@domain.com"
                          value={emailInput}
                          onChange={(e) => setEmailInput(e.target.value)}
                          disabled={busy || !privy?.ready}
                        />
                        <button
                          type="submit"
                          className="btn btn-small btn-primary meems-focusable"
                          disabled={busy || !privy?.ready || emailInput.trim().length < 5}
                        >
                          {sendCodeMut.isPending ? "Sending..." : "Send code"}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <form
                      className="auth-email-form"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const code = otpInput.trim();
                        if (code.length >= 4) {
                          verifyCodeMut.mutate(code);
                        }
                      }}
                    >
                      <div className="auth-otp-head">
                        <label
                          htmlFor="meems-auth-otp"
                          className="auth-field-label"
                        >
                          Code sent to {codeSentTo}
                        </label>
                        <button
                          type="button"
                          className="auth-link-btn"
                          onClick={() => {
                            setCodeSentTo(null);
                            setOtpInput("");
                          }}
                        >
                          Change
                        </button>
                      </div>
                      <div className="auth-email-row">
                        <input
                          id="meems-auth-otp"
                          type="text"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          placeholder="6-digit code"
                          value={otpInput}
                          onChange={(e) => setOtpInput(e.target.value.replace(/[^0-9]/g, ""))}
                          disabled={busy}
                        />
                        <button
                          type="submit"
                          className="btn btn-small btn-primary meems-focusable"
                          disabled={busy || otpInput.trim().length < 4}
                        >
                          {verifyCodeMut.isPending ? "Checking..." : "Verify"}
                        </button>
                      </div>
                    </form>
                  )}

                  {privyUnavailable ? (
                    <p className="auth-status-note">
                      Sign-in couldn't start.{" "}
                      <button
                        type="button"
                        className="auth-link-btn"
                        onClick={() => window.location.reload()}
                      >
                        Reload
                      </button>
                    </p>
                  ) : !privy?.ready ? (
                    <p className="auth-status-note">Preparing sign-in…</p>
                  ) : null}
                </div>
              ) : (
                <div
                  id="auth-panel-wallets"
                  role="tabpanel"
                  aria-labelledby={showSocialTab ? "auth-tab-wallets" : undefined}
                  className="auth-tab-panel"
                >
                  <div className="auth-wallets">
                    {browserWallets.map(({ name, icon }) => (
                      <button
                        key={name}
                        type="button"
                        className="auth-wallet-btn meems-focusable"
                        disabled={busy}
                        onClick={() => connecting.mutate(name)}
                      >
                        {/* biome-ignore lint/performance/noImgElement: wallets supply data URLs */}
                        <img
                          src={icon}
                          alt=""
                          width={24}
                          height={24}
                        />
                        <span>{name}</span>
                        <span className="auth-wallet-tag">Detected</span>
                      </button>
                    ))}
                    {browserWallets.length === 0 && (
                      <div className="auth-no-wallet">
                        <p>No Solana wallet extension detected in this browser.</p>
                        <div className="auth-install-grid">
                          {WALLET_INSTALLERS.map(({ name, href, icon: Icon }) => (
                            <a
                              key={name}
                              href={href}
                              target="_blank"
                              rel="noreferrer"
                              className="auth-install-card meems-focusable"
                            >
                              <Icon
                                size={20}
                                variant="branded"
                                aria-hidden="true"
                              />
                              <span>{name}</span>
                              <span
                                className="auth-install-arrow"
                                aria-hidden="true"
                              >
                                ↗
                              </span>
                            </a>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {signedInWithoutWallet && (
                <button
                  type="button"
                  className="btn btn-small btn-quiet meems-focusable"
                  disabled={leaving.isPending}
                  onClick={() => leaving.mutate()}
                >
                  Sign out
                </button>
              )}
            </div>
          )}

          {authError && (
            <p
              className="auth-error"
              role="alert"
            >
              {authError}
            </p>
          )}
        </div>
      </dialog>
    </>
  );
}
