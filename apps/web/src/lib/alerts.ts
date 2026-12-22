"use client";

import { deviceStore } from "@/lib/device-store";

/** What somebody can be told about. The names match the server (server/push.ts). */
export type AlertKind = "endings" | "results" | "mine" | "follows" | "drafts";
export type AlertState = {
  readonly on: boolean;
  readonly kinds: Readonly<Record<AlertKind, boolean>>;
  /** Coins they asked about, whether or not they hold any. */
  readonly mints: readonly string[];
  readonly wallet: string | null;
};

const BLANK: AlertState = {
  on: false,
  kinds: { endings: true, results: true, mine: true, follows: true, drafts: true },
  mints: [],
  wallet: null,
};
const MAX_MINTS = 50;

const store = deviceStore("meems:alerts:v2", BLANK, (stored): AlertState => {
  const saved = typeof stored === "object" && stored !== null ? stored : {};
  const kinds: unknown = "kinds" in saved ? saved.kinds : null;
  const off = (kind: AlertKind): boolean =>
    typeof kinds === "object" && kinds !== null && Reflect.get(kinds, kind) === false;
  const mints: unknown = "mints" in saved ? saved.mints : [];
  return {
    on: "on" in saved && saved.on === true,
    kinds: {
      endings: !off("endings"),
      results: !off("results"),
      mine: !off("mine"),
      follows: !off("follows"),
      drafts: !off("drafts"),
    },
    mints: Array.isArray(mints) ? mints.filter((m): m is string => typeof m === "string") : [],
    wallet: "wallet" in saved && typeof saved.wallet === "string" ? saved.wallet : null,
  };
});

export const useAlerts = store.use;

/** iPhones only allow alerts once MEEMS is on the home screen. */
export type AlertSupport = "yes" | "install" | "no";
export function alertSupport(): AlertSupport {
  if (typeof window === "undefined") {
    return "no";
  }
  if ("PushManager" in window && "Notification" in window && "serviceWorker" in navigator) {
    return "yes";
  }
  return /iPhone|iPad|iPod/.test(navigator.userAgent) ? "install" : "no";
}

async function post(path: string, body: object): Promise<void> {
  const reply = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => null);
  if (!reply?.ok) {
    throw new Error("That did not save. Check your connection and try again.");
  }
}

async function subscription(): Promise<PushSubscription | null> {
  const worker = await navigator.serviceWorker.getRegistration();
  return (await worker?.pushManager.getSubscription()) ?? null;
}

/** Sends this device's choices, which replace whatever the server had for it. */
async function send(state: AlertState, hello = false): Promise<void> {
  const current = await subscription();
  if (!current) {
    throw new Error("Alerts were switched off in your browser. Turn them on again.");
  }
  const { kinds: alerts, mints, wallet } = state;
  await post("/api/push", { subscription: current.toJSON(), alerts, mints, wallet, hello });
}

async function subscribe(): Promise<void> {
  if ((await Notification.requestPermission()) !== "granted") {
    throw new Error("Your browser is blocking alerts from MEEMS. Allow them in its site settings.");
  }
  const worker = await navigator.serviceWorker.ready;
  if (await worker.pushManager.getSubscription()) {
    return;
  }
  const reply = await fetch("/api/push/key");
  const body: unknown = await reply.json().catch(() => null);
  if (typeof body !== "object" || body === null || !("key" in body)) {
    throw new Error("Alerts are not available right now. Try again later.");
  }
  await worker.pushManager
    .subscribe({ userVisibleOnly: true, applicationServerKey: String(body.key) })
    .catch(() => {
      throw new Error("Your browser could not set up alerts. Try another browser.");
    });
}

/** Saves on the server first, so a switch never shows something that is not true. */
async function change(next: AlertState): Promise<void> {
  if (next.on) {
    await send(next);
  }
  store.set(next);
}

export async function turnAlertsOn(wallet: string | null): Promise<void> {
  await subscribe();
  const next = { ...store.get(), on: true, wallet };
  await send(next, true);
  store.set(next);
}

export async function turnAlertsOff(): Promise<void> {
  const current = await subscription();
  if (current) {
    await post("/api/push/off", { endpoint: current.endpoint });
    await current.unsubscribe();
  }
  store.set({ ...store.get(), on: false });
}

export function setAlertKind(kind: AlertKind, wanted: boolean): Promise<void> {
  const state = store.get();
  return change({ ...state, kinds: { ...state.kinds, [kind]: wanted } });
}

/** The bell on a coin. The first one also turns alerts on. */
export async function toggleCoinAlert(mint: string, wallet: string | null): Promise<void> {
  const state = store.get();
  if (state.on && state.mints.includes(mint)) {
    return change({ ...state, mints: state.mints.filter((m) => m !== mint) });
  }
  await subscribe();
  const mints = [...state.mints.filter((m) => m !== mint), mint].slice(-MAX_MINTS);
  const next = { on: true, mints, wallet, kinds: { ...state.kinds, endings: true } };
  await send(next, !state.on);
  store.set(next);
}

/** Alerts follow whoever is signed in. Failing is fine: the next change sends everything again. */
export function followWallet(wallet: string): void {
  const state = store.get();
  if (state.on && state.wallet !== wallet) {
    void change({ ...state, wallet }).catch(() => undefined);
  }
}
