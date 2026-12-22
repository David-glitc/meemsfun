import type { EventName } from "../../server/ops.ts";

/** Counts that something happened. No wallet, no cookie, no device id. Never gets in the way. */
export function track(name: EventName): void {
  if (window.location.hostname === "localhost") {
    return;
  }
  void fetch("/api/events", {
    method: "POST",
    keepalive: true,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name, page: window.location.pathname }),
  }).catch(() => undefined);
}

let lastPath = "";
let watching = false;

/** Ref callback for an element keyed by path: one view per page, plus crashes nobody reports. */
export function trackView(): void {
  if (!watching) {
    watching = true;
    let crashes = 0;
    const crashed = () => {
      crashes += 1;
      if (crashes <= 3) {
        track("client_error");
      }
    };
    window.addEventListener("error", crashed);
    window.addEventListener("unhandledrejection", crashed);
  }
  if (lastPath !== window.location.pathname) {
    lastPath = window.location.pathname;
    track("view");
  }
}
