"use client";

import { useSyncExternalStore } from "react";
import { track } from "@/lib/track";

/** Chrome and Edge only. Safari has no event, so iPhone owners get written steps. */
type InstallEvent = Event & {
  prompt(): Promise<unknown>;
  readonly userChoice: Promise<{ readonly outcome: "accepted" | "dismissed" }>;
};

export type InstallState = "hidden" | "prompt" | "ios";

const KEY = "meems:install:v1";
const QUIET_MS = 14 * 86_400_000;
const listeners = new Set<() => void>();
let pending: InstallEvent | null = null;
let started = false;
let dismissed = false;

const isInstallEvent = (event: Event): event is InstallEvent => "prompt" in event;

export const isInstalled = (): boolean =>
  window.matchMedia("(display-mode: standalone)").matches ||
  ("standalone" in navigator && navigator.standalone === true);

const isIos = (): boolean =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);

function tell(): void {
  for (const listener of listeners) {
    listener();
  }
}

function snoozed(): boolean {
  try {
    return Date.now() - Number(window.localStorage.getItem(KEY) ?? 0) < QUIET_MS;
  } catch {
    return false;
  }
}

/** Call once from the app shell. Registers the service worker and listens for the install event. */
export function startApp(): void {
  if (started) {
    return;
  }
  started = true;
  dismissed = snoozed();
  if ("serviceWorker" in navigator && window.isSecureContext) {
    void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  }
  window.addEventListener("beforeinstallprompt", (event) => {
    if (isInstallEvent(event)) {
      event.preventDefault();
      pending = event;
      tell();
    }
  });
  window.addEventListener("appinstalled", () => {
    pending = null;
    tell();
  });
  if (isInstalled()) {
    track("opened_installed");
  }
  tell();
}

function state(): InstallState {
  if (!started || isInstalled()) {
    return "hidden";
  }
  return pending ? "prompt" : isIos() ? "ios" : "hidden";
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** What this device can do, whether or not the banner was dismissed. */
export const useInstall = (): InstallState =>
  useSyncExternalStore(subscribe, state, () => "hidden");

export const useInstallBanner = (): InstallState =>
  useSyncExternalStore(
    subscribe,
    () => (dismissed ? "hidden" : state()),
    () => "hidden",
  );

export function dismissInstall(): void {
  dismissed = true;
  try {
    window.localStorage.setItem(KEY, String(Date.now()));
  } catch {
    // Storage can be blocked. The banner stays away until the tab closes.
  }
  tell();
}

export async function install(): Promise<void> {
  const event = pending;
  if (!event) {
    return;
  }
  // The browser allows each event to be used once.
  pending = null;
  await event.prompt();
  if ((await event.userChoice).outcome === "accepted") {
    track("install_accepted");
  } else {
    dismissInstall();
  }
  tell();
}
