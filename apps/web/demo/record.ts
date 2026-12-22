/**
 * Taps through the demo server like a person and records the screen.
 * bun apps/web/demo/record.ts <phone|desktop|story> <outDir>
 * story: one person's whole day on a phone, from a feed to a paid pot.   (start demo/server.ts first)
 * Writes numbered JPEGs and times.json: when each frame was shown, and when each chapter began.
 */
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TARGET_POST } from "./scenes.ts";

const [device = "phone", out = ""] = Bun.argv.slice(2);
if (!out) {
  throw new Error("usage: record.ts <phone|desktop|story> <outDir>");
}
const SITE = process.env["SITE"] ?? "http://localhost:8877";
const phone = device !== "desktop";
const view = phone
  ? // The story shows the page under a 59 point status bar, as Safari does: 793 + 59 = 852.
    { width: 393, height: device === "story" ? 793 : 852, scale: 2.5 }
  : { width: 1440, height: 900, scale: 1.5 };
mkdirSync(out, { recursive: true });

const port = 9_600 + Math.floor(Math.random() * 200);
const chrome = Bun.spawn(
  [
    process.env["CHROME"] ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "--headless=new",
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${mkdtempSync(join(tmpdir(), "demo-"))}`,
    "--no-first-run",
    "--use-angle=metal",
    "--hide-scrollbars",
    "about:blank",
  ],
  { stderr: "ignore", stdout: "ignore" },
);

/** Only the parts of Chrome's replies and events that this script reads. */
type Evaluated = {
  readonly result?: { readonly value?: { readonly x: number; readonly y: number } };
  readonly exceptionDetails?: { readonly exception?: { readonly description?: string } };
};
type Message = {
  readonly id?: number;
  readonly method?: string;
  readonly result?: Evaluated;
  readonly params?: Evaluated & {
    readonly sessionId: number;
    readonly data: string;
    readonly metadata: { readonly timestamp: number };
    readonly requestId: string;
    readonly request: { readonly url: string };
  };
};
let address = "";
for (let i = 0; i < 300 && !address; i += 1) {
  await Bun.sleep(200);
  const pages: { type: string; webSocketDebuggerUrl: string }[] = await fetch(
    `http://127.0.0.1:${port}/json`,
  )
    .then((reply) => reply.json())
    .catch(() => []);
  address = pages.find(({ type }) => type === "page")?.webSocketDebuggerUrl ?? "";
}
const socket = new WebSocket(address);
await new Promise((resolve) => socket.addEventListener("open", resolve));
let id = 0;
const waiting = new Map<number, (result: Evaluated) => void>();
const send = (method: string, params: object = {}): Promise<Evaluated> =>
  new Promise((resolve) => {
    id += 1;
    waiting.set(id, resolve);
    socket.send(JSON.stringify({ id, method, params }));
  });

const frames: { file: string; at: number }[] = [];
const chapters: { name: string; at: number }[] = [];
/** When each finger press landed, so the film can put a click under it. */
const taps: number[] = [];
let rolling = false;
const base64 = (words: string): string => Buffer.from(words).toString("base64");
socket.addEventListener("message", async ({ data }) => {
  const message: Message = JSON.parse(String(data));
  const { params } = message;
  if (message.id) {
    waiting.get(message.id)?.(message.result ?? {});
    waiting.delete(message.id);
    return;
  }
  if (!params) {
    return;
  }
  if (message.method === "Page.screencastFrame") {
    void send("Page.screencastFrameAck", { sessionId: params.sessionId });
    if (rolling) {
      const file = `${String(frames.length).padStart(5, "0")}.jpg`;
      frames.push({ file, at: params.metadata.timestamp });
      await Bun.write(`${out}/${file}`, Buffer.from(params.data, "base64"));
    }
  } else if (message.method === "Fetch.requestPaused") {
    const { requestId, request } = params;
    // Nothing leaves this machine: prices come from the demo server and the rest is refused.
    if (request.url.includes("geckoterminal.com") && request.url.includes("tokens/multi")) {
      const body = await fetch(`${SITE}/demo/tokens`).then((reply) => reply.text());
      void send("Fetch.fulfillRequest", {
        requestId,
        responseCode: 200,
        responseHeaders: [
          { name: "content-type", value: "application/json" },
          { name: "access-control-allow-origin", value: "*" },
        ],
        body: base64(body),
      });
    } else if (/coin-images\.coingecko|static\.datapi\.jup/.test(request.url)) {
      void send("Fetch.continueRequest", { requestId });
    } else {
      void send("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" });
    }
  } else if (message.method === "Runtime.exceptionThrown") {
    const { exceptionDetails } = params;
    process.stdout.write(`EXC ${exceptionDetails.exception?.description?.slice(0, 240)}\n`);
  }
});

const ev = async (expression: string): Promise<{ readonly x: number; readonly y: number }> => {
  const reply = await send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (reply.exceptionDetails) {
    throw new Error(reply.exceptionDetails.exception?.description ?? expression);
  }
  return reply.result?.value ?? { x: 0, y: 0 };
};
const me = await fetch(`${SITE}/demo/me`).then((reply) => reply.json());

/** A wallet that says yes after a moment, and a dot that shows where the finger is. */
const INSIDE = `(() => {
  const me = ${JSON.stringify(me)};
  localStorage.setItem("meems:wallet:v1", "Demo wallet");
  localStorage.setItem("meems:install-dismissed", "1");
  const account = { address: me.address, publicKey: new Uint8Array(me.key), chains: ["solana:mainnet"],
    features: ["solana:signTransaction", "solana:signMessage"] };
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const wallet = { version: "1.0.0", name: "Demo wallet", icon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>",
    chains: ["solana:mainnet"], accounts: [account], features: {
      "standard:connect": { version: "1.0.0", connect: async () => ({ accounts: [account] }) },
      "standard:events": { version: "1.0.0", on: () => () => {} },
      "solana:signTransaction": { version: "1.0.0", supportedTransactionVersions: ["legacy", 0],
        signTransaction: async ({ transaction }) => { await pause(700);
          const reply = await fetch("/demo/sign", { method: "POST", body: transaction });
          return [{ signedTransaction: new Uint8Array(await reply.arrayBuffer()) }]; } },
      "solana:signMessage": { version: "1.0.0",
        signMessage: async ({ message }) => { await pause(500); return [{ signedMessage: message, signature: new Uint8Array(64) }]; } },
    } };
  const give = ({ register }) => register(wallet);
  addEventListener("wallet-standard:app-ready", (event) => give(event.detail));
  addEventListener("DOMContentLoaded", () => {
    dispatchEvent(new CustomEvent("wallet-standard:register-wallet", { detail: give }));
    const style = document.createElement("style");
    style.textContent = ".install-banner{display:none!important}";
    document.head.append(style);
  });
  window.__dot = (x, y, down) => {
    let dot = document.getElementById("demo-dot");
    if (!dot) { dot = document.createElement("div"); dot.id = "demo-dot"; dot.popover = "manual"; document.body.append(dot);
      dot.style.cssText = "position:fixed;margin:0;inset:auto;padding:0;width:${phone ? 44 : 26}px;height:${phone ? 44 : 26}px;border-radius:50%;border:2px solid rgb(255 255 255/.9);background:rgb(255 255 255/.32);box-shadow:0 2px 14px rgb(0 0 0/.5);pointer-events:none;translate:-50% -50%;transition:left .38s cubic-bezier(.3,.7,.2,1),top .38s cubic-bezier(.3,.7,.2,1),scale .14s,opacity .25s;opacity:0;left:50%;top:80%"; }
    try { dot.hidePopover(); } catch {} dot.showPopover();
    dot.getBoundingClientRect();
    dot.style.left = x + "px"; dot.style.top = y + "px"; dot.style.opacity = 1; dot.style.scale = down ? .72 : 1;
  };
  window.__hide = () => { const dot = document.getElementById("demo-dot"); if (dot) dot.style.opacity = 0; };
  window.__glide = (to, ms) => new Promise((done) => { const from = scrollY, start = performance.now();
    const step = (now) => { const k = Math.min(1, (now - start) / ms), e = k < .5 ? 4*k*k*k : 1 - (-2*k+2)**3/2;
      scrollTo({ top: from + (to - from) * e, behavior: "instant" }); k < 1 ? requestAnimationFrame(step) : done(true); };
    requestAnimationFrame(step); });
  window.__pick = (selector, words) => [...document.querySelectorAll(selector)].filter((e) => e.getClientRects().length && (!words || e.textContent.trim().includes(words)))[0];
})()`;

const wait = (seconds: number): Promise<void> => Bun.sleep(seconds * 1_000);
const pick = (selector: string, words = ""): string =>
  `__pick(${JSON.stringify(selector)}, ${JSON.stringify(words)})`;
async function until(expression: string, seconds = 40): Promise<void> {
  for (let i = 0; i < seconds * 5; i += 1) {
    if (
      await ev(`(${expression}) ? { x: 1, y: 0 } : null`).then(
        ({ x }) => x === 1,
        () => false,
      )
    ) {
      return;
    }
    await wait(0.2);
  }
  await still("stuck");
  const said = await ev(
    `[...document.querySelectorAll("[role=alert],[aria-live],.error,.form-error")].map((e) => e.textContent).join(" | ")`,
  ).catch(() => "");
  process.stdout.write(`page says: ${JSON.stringify(said)}\n`);
  throw new Error(`never happened: ${expression}`);
}
async function go(path: string, ready: string): Promise<void> {
  rolling = false;
  await send("Page.navigate", { url: SITE + path });
  await wait(1);
  await until(ready);
  await wait(1.2);
}
function chapter(name: string): void {
  rolling = true;
  chapters.push({ name, at: Date.now() / 1_000 });
  process.stdout.write(`${name}\n`);
}
async function tap(selector: string, words = ""): Promise<void> {
  const found = pick(selector, words);
  await until(`${found} && !${found}.disabled`);
  const at = await ev(`(() => { const b = ${found}.getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
  await ev(`__dot(${at.x}, ${at.y}, false)`);
  await wait(0.5);
  await ev(`__dot(${at.x}, ${at.y}, true)`);
  taps.push(Date.now() / 1_000);
  for (const type of ["mousePressed", "mouseReleased"]) {
    await send("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
  }
  await wait(0.16);
  await ev(`__dot(${at.x}, ${at.y}, false)`);
  await wait(0.3);
  await ev("__hide()");
}
/** Scrolls so the element sits at this share of the screen's height. */
async function show(selector: string, words = "", at = 0.4, ms = 900): Promise<void> {
  await until(pick(selector, words));
  await ev(`(() => { const b = ${pick(selector, words)}.getBoundingClientRect();
    return __glide(Math.max(0, scrollY + b.top - innerHeight * ${at}), ${ms}); })()`);
}
async function type(words: string, pause = 0.07): Promise<void> {
  for (const letter of words) {
    await send("Input.insertText", { text: letter });
    await wait(pause);
  }
}
async function still(name: string): Promise<void> {
  const { data } = await send("Page.captureScreenshot", { format: "jpeg", quality: 70 });
  await Bun.write(`${out}/still-${name}.jpg`, Buffer.from(String(data), "base64"));
}
/** Feed, copy, home screen, launch, the climb, zero, the payout. Slow on purpose. */
async function story(): Promise<void> {
  await go("/demo/scene/feed", pick("#target"));
  chapter("scroll");
  await wait(1);
  await show("#target", "", 0.36, 4_200);
  await wait(1.6);
  await tap("#target .more");
  await wait(0.9);
  await tap("#copy");
  await wait(1.8);
  await still("copied");

  await go("/demo/scene/home", pick("#meems"));
  chapter("home");
  await wait(1.4);
  await tap("#meems");
  await until(pick(".door"), 30);
  await wait(1.2);

  chapter("paste");
  await tap(".door");
  await wait(0.6);
  await tap("textarea");
  await send("Input.insertText", { text: TARGET_POST });
  await wait(1);
  await tap("button", "Make it a coin");
  await until(pick(".ticket img"));
  await wait(2.2);
  await still("card");

  chapter("name");
  await tap("button", "Round");
  await wait(1.2);
  await rename("Name", "Validator Uptime");
  await rename("Ticker", "UPTIME");
  await wait(1.4);

  // Let the ticker field go first: its blur re-renders the form and can swallow the tap.
  await ev("(document.activeElement?.blur(), { x: 0, y: 0 })");
  await wait(0.6);
  chapter("launch");
  await tap(".launch-bar .btn-primary");
  await wait(2.5);
  const started = await ev(
    `(${pick(".born h1")} || !${pick(".launch-bar .btn-primary", "Launch $")}) ? { x: 1, y: 0 } : { x: 0, y: 0 }`,
  );
  if (started.x === 0) {
    await tap(".launch-bar .btn-primary");
  }
  await until(pick(".born h1"), 90);
  await wait(2.6);
  await still("born");

  const listed: { coins: { mint: string }[] } = await server("/api/coins").then((r) => r.json());
  const mint = listed.coins[0]?.mint ?? "";
  await server(`/demo/ends-in?mint=${mint}&s=17`);
  await go(`/coin?mint=${mint}`, pick(".coin-page, main h1, main"));
  chapter("climb");
  for (const usd of [60, 140, 90, 220, 120, 300, 180, 260]) {
    await server(`/demo/pump?mint=${mint}&x=1.16&usd=${usd}`);
    await wait(1.25);
  }
  await still("climb");
  chapter("zero");
  await wait(5.5);
  await server(`/demo/end?mint=${mint}`);
  await wait(3.4);
  await still("zero");

  await go("/earn", pick(".earn-list"));
  chapter("paid");
  await wait(0.6);
  await show(".earn-list", "", 0.3, 1_600);
  await wait(3.2);
  await still("paid");

  await go("/markets", pick("a[href*='/coin']"));
  chapter("moments");
  await wait(0.8);
  await ev("__glide(900, 5200)");
  await wait(1.2);
  await still("moments");
}
/** Clears a field and types into it like a person. */
async function rename(label: string, words: string): Promise<void> {
  const field = `input[aria-label=${JSON.stringify(label)}]`;
  await show(field, "", 0.45, 700);
  await tap(field);
  await ev(`(${pick(field)}.select(), { x: 0, y: 0 })`);
  await type(words, 0.085);
  await wait(0.5);
}
const server = (path: string, body?: unknown): Promise<Response> =>
  fetch(SITE + path, body === undefined ? {} : { method: "POST", body: JSON.stringify(body) });

try {
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Fetch.enable", { patterns: [{ urlPattern: "https://*" }] });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: INSIDE });
  await send("Emulation.setDeviceMetricsOverride", {
    width: view.width,
    height: view.height,
    deviceScaleFactor: view.scale,
    mobile: phone,
  });
  await server("/demo/reset");
  await send("Page.startScreencast", { format: "jpeg", quality: 92, everyNthFrame: 1 });

  if (device === "story") {
    await story();
  } else {
    if (phone) {
      await go("/launch", pick(".door"));
      chapter("paste");
      await wait(0.6);
      await tap(".door");
      await wait(0.4);
      await tap("textarea");
      await send("Input.insertText", { text: "https://x.com/pondlord/status/342" });
      await wait(0.7);
      await tap("button", "Make it a coin");
      await until(pick(".ticket img"));
      await wait(1.6);
      await still("paste");

      chapter("fees");
      await show(".fee-presets", "", 0.28);
      await wait(0.5);
      await tap(".fee-presets button", "survivors");
      await wait(0.8);
      await tap(".fee-presets button", "even");
      await wait(1);
      await still("fees");

      chapter("buy-first");
      await show(".pairs", "", 0.16);
      await wait(1);
      await tap(".spend input");
      await type("25", 0.16);
      await wait(0.8);
      await still("first");

      chapter("launch");
      await tap(".launch-bar .btn-primary");
      await until(pick(".born h1"), 90);
      await wait(2.4);
      await still("born");
    }

    await go("/markets", pick(".wall, .piece, [class*=wall]"));
    chapter("wall");
    await wait(0.8);
    await ev("__glide(520, 1300)");
    await wait(0.3);
    await show("a[href*='/coin']", "WICK", 0.3, 900);
    await wait(0.4);
    await still("wall");
    await tap("a[href*='/coin']", "WICK");
    await until(pick("h1, h2, strong", "WICK"));
    await wait(1.6);

    chapter("coin");
    await ev("__glide(0, 10)");
    await wait(1.8);
    await still("coin");
    await server("/demo/next-trade", [me.wick, "BUY", 25]);

    chapter("buy");
    if (phone) {
      await tap(".trade-dock .btn-primary");
      await wait(0.5);
    }
    await tap("button", "$25");
    await wait(1.2);
    await still("buy");
    if (!phone) {
      await show("form.trade", "", 0.14, 700);
      await wait(0.5);
    }
    await tap("form.trade button[type=submit]");
    await until(`document.body.textContent.includes("Confirmed on Solana")`, 60);
    await wait(2.4);
    await still("bought");
    if (phone) {
      await tap("button", "Close").catch(() => undefined);
      await wait(0.8);
    }
    await show(".position", "", 0.3, 900).catch(() => undefined);
    await wait(1.2);
    await still("position");
    await tap("[role=tab], button", "Holders").catch(() => undefined);
    await show(".holders-summary", "", 0.25, 900).catch(() => undefined);
    await wait(1.2);
    await still("holders");

    if (!phone) {
      chapter("trades");
      await show(".tape", "", 0.3, 1_100);
      await wait(2.4);
      await still("trades");
    }

    await server("/demo/ends-in?s=11");
    await go(`/coin?mint=${me.wick}`, pick("h1, h2, strong", "WICK"));
    chapter("zero");
    await wait(8.2);
    await server("/demo/end");
    await wait(3);
    await still("zero");

    await go("/earn", pick(".earn-list"));
    chapter("paid");
    await wait(0.4);
    await show(".earn-list", "", 0.3, 1_100);
    await wait(2.6);
    await still("paid");
  }
  rolling = false;
} finally {
  await Bun.write(
    `${out}/times.json`,
    JSON.stringify({ view, frames, chapters, taps, end: Date.now() / 1_000 }),
  );
  process.stdout.write(`${frames.length} frames\n`);
  chrome.kill();
}
process.exit(0);
