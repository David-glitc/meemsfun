/**
 * Cuts the recordings into a film: an iPhone or a browser window, one caption at a time, 30 fps.
 * bun apps/web/demo/cut.ts <tall|wide> <phoneDir> <desktopDir> <outDir> [--at 3,9]
 * bun apps/web/demo/cut.ts story <storyDir> <storyDir> <outDir>   the calm phone film; also writes cues.json
 *   for design/film/calm-score.ts
 */
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [shape = "tall", phoneDir = "", desktopDir = "", out = ""] = Bun.argv.slice(2);
const at = Bun.argv.includes("--at") ? Bun.argv[Bun.argv.indexOf("--at") + 1] : undefined;
const story = shape === "story";
const tall = shape !== "wide";
const [W, H] = tall ? [1_080, 1_920] : [1_920, 1_080];
const FPS = 30;
mkdirSync(out, { recursive: true });

type Take = {
  readonly frames: readonly { readonly file: string; readonly at: number }[];
  readonly chapters: readonly { readonly name: string; readonly at: number }[];
  readonly taps?: readonly number[];
  readonly end: number;
};
const load = async (dir: string): Promise<Take> => Bun.file(`${dir}/times.json`).json();
const takes = { phone: await load(phoneDir), desktop: await load(desktopDir) };

type Clip = {
  readonly on: "phone" | "desktop";
  readonly chapter: string;
  /** Seconds into the chapter, or before its end when negative. Speed above 1 hurries. */
  readonly from?: number;
  readonly length: number;
  readonly speed?: number;
  readonly say: string;
  /** A sound cue this many seconds into the clip. */
  readonly hit?: { readonly name: "launch" | "zero"; readonly at: number };
};
const wide = tall ? "phone" : "desktop";
/** The story. Cuts land every two beats of a 120 bpm track, so each length is a whole second. */
const FAST: readonly Clip[] = [
  { on: "phone", chapter: "paste", from: 0.3, length: 5, speed: 1.15, say: "Paste a post." },
  { on: "phone", chapter: "fees", from: 0.2, length: 4, speed: 1.1, say: "Pick who gets paid." },
  { on: "phone", chapter: "buy-first", length: 3, speed: 1.35, say: "Go in first." },
  { on: "phone", chapter: "launch", from: 0.1, length: 2, speed: 1.2, say: "Launch it." },
  { on: "phone", chapter: "launch", from: -2.7, length: 3, say: "It’s a coin." },
  { on: wide, chapter: "wall", from: 0.4, length: 4, speed: 1.3, say: "Or find one ticking." },
  { on: wide, chapter: "buy", length: 3, speed: 1.1, say: "Buy in dollars." },
  { on: wide, chapter: "buy", from: -2.2, length: 2, say: "You’re in." },
  ...(tall
    ? []
    : [{ on: wide, chapter: "trades", length: 3, speed: 1.1, say: "See every trade." } as const]),
  { on: wide, chapter: "zero", from: 4.5, length: 6, say: "Now don’t sell." },
  { on: wide, chapter: "paid", from: 0.3, length: 4, say: "You split the pot." },
];
/** The calm film: one person's day, from a feed to a paid pot. Longer shots, fewer words. */
const CALM: readonly Clip[] = [
  { on: "phone", chapter: "scroll", from: 0.8, length: 6, speed: 1.5, say: "You see a post." },
  { on: "phone", chapter: "scroll", from: 7, length: 4, say: "Copy the link." },
  { on: "phone", chapter: "home", from: 0.6, length: 3.5, say: "Open MEEMS." },
  { on: "phone", chapter: "paste", length: 5, speed: 1.4, say: "Paste it." },
  { on: "phone", chapter: "name", length: 5, speed: 1.8, say: "Name it." },
  { on: "phone", chapter: "launch", length: 2.5, speed: 1.2, say: "Launch." },
  {
    on: "phone",
    chapter: "launch",
    from: -3.2,
    length: 3,
    say: "It’s live.",
    hit: { name: "launch", at: 0 },
  },
  { on: "phone", chapter: "climb", from: 0.3, length: 5, speed: 1.8, say: "People pile in." },
  {
    on: "phone",
    chapter: "zero",
    from: 2.5,
    length: 6,
    say: "Then the clock hits zero.",
    hit: { name: "zero", at: 3 },
  },
  {
    on: "phone",
    chapter: "paid",
    from: 0.4,
    length: 4.5,
    speed: 1.3,
    say: "Holders split the pot.",
  },
  {
    on: "phone",
    chapter: "moments",
    from: 0.5,
    length: 4.5,
    speed: 1.2,
    say: "Every meme has a moment.",
  },
];
const STORY = story ? CALM : FAST;
const OPEN = story ? 1 : 2;
const CLOSE = story ? 5 : 4;
const body = STORY.reduce((sum, { length }) => sum + length, 0);
const total = (OPEN + body + CLOSE) * FPS;

/** Where the music should click and swell: every finger press shown, the launch, zero, the card. */
function cues(): { total: number; taps: number[]; hits: Record<string, number> } {
  const taps: number[] = [];
  const hits: Record<string, number> = { card: OPEN + body };
  let begins = OPEN;
  for (const clip of STORY) {
    const take = takes[clip.on];
    const index = take.chapters.findIndex(({ name }) => name === clip.chapter);
    const start = take.chapters[index]?.at ?? 0;
    const stop = (take.chapters[index + 1]?.at ?? take.end) - 0.05;
    const { from = 0, speed = 1 } = clip;
    const base = (from < 0 ? stop : start) + from;
    for (const pressed of take.taps ?? []) {
      const into = (pressed - base) / speed;
      if (into >= 0 && into < clip.length && pressed <= stop) {
        taps.push(Number((begins + into).toFixed(3)));
      }
    }
    if (clip.hit) {
      hits[clip.hit.name] = begins + clip.hit.at;
    }
    begins += clip.length;
  }
  return { total: total / FPS, taps, hits };
}
await Bun.write(`${out}/cues.json`, JSON.stringify(cues()));

function frameFor(clip: Clip, seconds: number): string {
  const take = takes[clip.on];
  const index = take.chapters.findIndex(({ name }) => name === clip.chapter);
  const start = take.chapters[index]?.at;
  if (start === undefined) {
    throw new Error(`no chapter ${clip.chapter} on ${clip.on}`);
  }
  // Hold the chapter's last frame rather than run into the next one.
  const stop = (take.chapters[index + 1]?.at ?? take.end) - 0.05;
  const { from = 0 } = clip;
  const when = Math.min(stop, (from < 0 ? stop : start) + from + seconds * (clip.speed ?? 1));
  let found = take.frames[0]?.file ?? "";
  for (const { file, at: shown } of take.frames) {
    if (shown > when) {
      break;
    }
    if (shown >= start - 0.4) {
      found = file;
    }
  }
  return `/${clip.on}/${found}`;
}

/** An iPhone 14 Pro drawn in CSS: devices.css, MIT, demo/vendor/devices-css.LICENSE. */
const FRAME = story
  ? await Bun.file(new URL("./vendor/devices-iphone-14-pro.css", import.meta.url)).text()
  : "";
const PAGE = `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:Onest;src:url(/font);font-weight:100 900}
*{margin:0;box-sizing:border-box}
body{width:${W}px;height:${H}px;background:#060607;color:#f4f4f0;font-family:Onest;overflow:hidden;position:relative}
#say{position:absolute;font-weight:800;letter-spacing:-.06em;line-height:.9;white-space:pre-wrap;
 ${tall ? "left:70px;right:70px;top:104px;font-size:108px;text-align:center" : "left:96px;top:70px;font-size:104px"}}
#note{position:absolute;color:#8e8e8a;font-weight:500;font-size:${tall ? 26 : 22}px;${tall ? "left:0;right:0;bottom:44px;text-align:center" : "right:96px;top:108px"}}
.gear{position:absolute;transform-origin:50% 50%}
#phone{background:#17171b;box-shadow:0 0 0 2px #3a3a42,0 0 0 5px #0c0c0e,0 60px 140px rgb(0 0 0/.8)}
#phone>div:not([class*=device-]),#browser>div{position:absolute;overflow:hidden;background:#060607}
#phone img,#browser img{position:absolute;left:0;width:100%;display:block}
#island{position:absolute;background:#000;border-radius:99px}
#bar{position:absolute;left:0;right:0;top:0;color:#f4f4f0;font-weight:600;display:flex;justify-content:space-between;align-items:center}
#browser{background:#17171b;border-radius:26px;box-shadow:0 0 0 1.500px #33333b,0 60px 140px rgb(0 0 0/.8)}
#card{position:absolute;inset:0;background:#060607;display:grid;place-content:center;justify-items:center;text-align:center;gap:${tall ? 60 : 44}px}
#card img{height:${tall ? 110 : 104}px}
#card p{font-weight:800;letter-spacing:-.06em;line-height:.9;font-size:${tall ? 150 : 168}px}
#card p span{color:#b6ff00}
#card small{color:#8e8e8a;font-size:${tall ? 30 : 26}px;line-height:1.45;font-weight:500}
#card b{font-size:${tall ? 48 : 44}px;font-weight:700;letter-spacing:-.03em}
${
  story
    ? `${FRAME}
#phone.device{background:none;box-shadow:none;border-radius:0;filter:drop-shadow(0 50px 70px rgb(0 0 0/.7)) drop-shadow(0 0 90px rgb(182 255 0/.07))}
#phone.device .device-frame{position:relative}#phone.device .device-screen{position:relative;background:#060607}
#phone.device .device-frame{height:884px}#phone.device .device-screen{height:846px;overflow:hidden}
#phone.device #island{display:none}#phone.device .device-header,#phone.device .device-sensors{z-index:3}
body{background:radial-gradient(70% 38% at 50% 34%,rgb(182 255 0/.09),transparent 72%),radial-gradient(90% 50% at 50% 110%,rgb(120 90 255/.08),transparent 70%),#050506}
#say{font-size:78px;font-weight:700;letter-spacing:-.035em;line-height:1.02;top:118px}
#card p{font-size:118px;font-weight:700;letter-spacing:-.04em;line-height:1}`
    : ""
}</style><div id="say"></div><div id="note">Sample data</div>
<div id="phone" class="gear${story ? " device device-iphone-14-pro" : ""}">${story ? '<div class="device-frame">' : ""}<div id="screen"${story ? ' class="device-screen"' : ""}><img id="a"><img id="p"><div id="bar"><span>3:42</span><svg width="62" height="22" viewBox="0 0 62 22" fill="#f4f4f0"><rect x="0" y="12" width="4" height="8" rx="1.500"/><rect x="6" y="8" width="4" height="12" rx="1.500"/><rect x="12" y="4" width="4" height="16" rx="1.500"/><rect x="30" y="4" width="27" height="15" rx="4.500" fill="none" stroke="#f4f4f0" stroke-width="1.800"/><rect x="33" y="7" width="18" height="9" rx="2"/><rect x="58.500" y="9" width="2.500" height="5" rx="1"/></svg></div></div>${story ? '</div><div class="device-stripe"></div><div class="device-header"></div><div class="device-sensors"></div><div class="device-btns"></div><div class="device-power"></div>' : ""}<div id="island"></div></div>
<div id="browser" class="gear"><div id="pane"><img id="b"></div></div>
<div id="card"><img src="/logo.svg"><p>Hold to zero.<br><span>Split the pot.</span></p><b id="where">meems.fun</b><small id="fine">Shown with sample data. MEEMS runs the clock and the payouts.<br>Meemcoins can go to nothing. Not financial advice.</small></div>
<script>
const $=(id)=>document.getElementById(id),out=(k)=>1-Math.pow(1-Math.min(1,Math.max(0,k)),4);
const tall=${tall};
// iPhone proportions: the screen is 393 x 852 points with a 59 point status area above the page.
const framed=${story};
// The CSS phone is 428 points wide with a 390 point screen; it is zoomed to the film's size.
const pw=framed?390:tall?618:440, u=pw/393, ph=(852+59)*u, edge=13*u;
if(framed){const z=650/428;Object.assign($("phone").style,{zoom:z,left:(${W}/2/z-214)+"px",top:(250/z)+"px",height:"884px"});}
else{Object.assign($("phone").style,{width:pw+edge*2+"px",height:ph+edge*2+"px",borderRadius:66*u+"px",left:(tall?${W}/2-(pw+edge*2)/2:1230)+"px",top:(tall?262:20)+"px"});
Object.assign($("screen").style,{inset:edge+"px",borderRadius:54*u+"px"});}
$("a").style.top=59*u+"px";
Object.assign($("island").style,{width:124*u+"px",height:36*u+"px",top:edge+11*u+"px",left:edge+(393-124)/2*u+"px"});
Object.assign($("bar").style,{height:59*u+"px",padding:"0 "+30*u+"px 0 "+46*u+"px",fontSize:17*u+"px",background:"#060607"});
$("bar").querySelector("svg").style.zoom=u*.95;
const bw=1330,bh=bw*900/1440,bar=0;
Object.assign($("browser").style,{width:bw+20+"px",height:bh+20+"px",left:(${W}-bw-20)/2+"px",top:"206px"});
Object.assign($("pane").style,{inset:"10px",borderRadius:"17px"});
if(${story}){const p=$("card").querySelector("p");p.innerHTML="Every meme<br>has a moment.<br><span>Catch it live.</span>";}
window.show=async({src,on,say,k,left,card,c,last,fresh,prev,t})=>{
 $("card").style.display=card?"grid":"none";
 if(card){const enter=out(c/.7);$("card").style.opacity=1;
  for(const [i,e] of [...$("card").children].entries()){const g=out((c-i*.12)/.7);e.style.opacity=last?g:(i<2?1:0)*1;e.style.translate=last?"0 "+(1-g)*50+"px":"0 0";}
  $("where").style.display=$("fine").style.display=last?"":"none";
  return;}
 for(const [id,name] of [["phone","phone"],["browser","desktop"]]) $(id).style.display=name===on?"":"none";
 const img=$(on==="phone"?"a":"b"); if(img.getAttribute("src")!==src){img.src=src;await img.decode();}
 const g=fresh?out(k/(${story}?.9:.55)):1, gear=$(on==="phone"?"phone":"browser");
 const drift=${story}?Math.sin((t||0)*.45)*6:0;
 gear.style.translate="0 "+((1-g)*46+drift)+"px"; gear.style.opacity=.25+.75*g;
 const pv=$("p"); if(on==="phone"&&prev&&k<.45){if(pv.getAttribute("src")!==prev){pv.src=prev;await pv.decode();} pv.style.top=$("a").style.top; pv.style.display=""; pv.style.opacity=1-out(k/.45);} else pv.style.display="none";
 if(!tall) Object.assign($("say").style,on==="phone"?{top:"390px",fontSize:"176px",width:"1000px"}:{top:"70px",fontSize:"104px",width:"1500px"});
 if(!tall) Object.assign($("note").style,on==="phone"?{left:"102px",right:"auto",top:"auto",bottom:"70px"}:{left:"auto",right:"96px",top:"108px",bottom:"auto"});
 $("say").textContent=say; const s=out(k/(${story}?.7:.4)); $("say").style.opacity=s*Math.min(1,left/.12); $("say").style.translate="0 "+(1-s)*34+"px";
};
</script>`;

const fontCss = await Bun.file(
  [
    ...new Bun.Glob("*.css").scanSync(
      new URL("../out/_next/static/chunks", import.meta.url).pathname,
    ),
  ]
    .map((file) => new URL(`../out/_next/static/chunks/${file}`, import.meta.url).pathname)
    .join("\n")
    .split("\n")[0] ?? "",
)
  .text()
  .catch(() => "");
const fonts = [
  ...new Bun.Glob("**/*.woff2").scanSync(new URL("../out/_next/static", import.meta.url).pathname),
];
const font =
  process.env["FONT"] ??
  new URL(
    `../out/_next/static/${fonts.find((file) => fontCss.includes(file.split("/").at(-1) ?? "-") && file.includes("-s.p")) ?? fonts.find((file) => file.includes("-s.p")) ?? fonts[0]}`,
    import.meta.url,
  ).pathname;

const site = Bun.serve({
  port: 0,
  fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === "/") {
      return new Response(PAGE, { headers: { "content-type": "text/html" } });
    }
    if (pathname === "/font") {
      return new Response(Bun.file(font));
    }
    if (pathname === "/logo.svg") {
      return new Response(Bun.file(new URL("../public/assets/art/logo.svg", import.meta.url)));
    }
    const [, on, file] = pathname.split("/");
    if (!file) {
      return new Response(null, { status: 404 });
    }
    return new Response(Bun.file(`${on === "phone" ? phoneDir : desktopDir}/${file}`));
  },
});

const port = 9_300 + Math.floor(Math.random() * 90);
const chrome = Bun.spawn(
  [
    process.env["CHROME"] ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "--headless=new",
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${mkdtempSync(join(tmpdir(), "cut-"))}`,
    "--no-first-run",
    "about:blank",
  ],
  { stderr: "ignore", stdout: "ignore" },
);
try {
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
  const waiting = new Map<
    number,
    (result: { data?: string; exceptionDetails?: unknown }) => void
  >();
  socket.addEventListener("message", ({ data }) => {
    const message = JSON.parse(String(data));
    waiting.get(message.id)?.(message.result ?? {});
    waiting.delete(message.id);
  });
  const send = (method: string, params: object = {}) =>
    new Promise<{ data?: string; exceptionDetails?: unknown }>((resolve) => {
      id += 1;
      waiting.set(id, resolve);
      socket.send(JSON.stringify({ id, method, params }));
    });
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", {
    width: W,
    height: H,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send("Page.navigate", { url: `http://localhost:${site.port}/` });
  await Bun.sleep(1_500);
  const list = at
    ? at.split(",").map((second) => Math.round(Number(second) * FPS))
    : Array.from({ length: total }, (_, i) => i);
  for (const f of list) {
    const t = f / FPS;
    let rest = t - OPEN;
    let state: object = { card: true, c: t, last: false };
    if (rest >= body) {
      state = { card: true, c: rest - body, last: true };
    } else if (rest >= 0) {
      for (const [i, clip] of STORY.entries()) {
        if (rest < clip.length) {
          state = {
            src: frameFor(clip, rest),
            on: clip.on,
            say: clip.say,
            k: rest,
            // The device arrives once. After that only the words change.
            fresh: STORY[i - 1]?.on !== clip.on,
            left: clip.length - rest,
            // The last picture of the shot before, fading out over this one's first moment.
            prev:
              story && STORY[i - 1]?.on === clip.on
                ? frameFor(STORY[i - 1] as Clip, (STORY[i - 1] as Clip).length - 0.04)
                : undefined,
            t,
          };
          break;
        }
        rest -= clip.length;
      }
    }
    const reply = await send("Runtime.evaluate", {
      expression: `document.fonts.load("800 40px Onest").then(() => show(${JSON.stringify(state)}))`,
      awaitPromise: true,
    });
    if (reply.exceptionDetails) {
      throw new Error(JSON.stringify(reply.exceptionDetails).slice(0, 400));
    }
    const { data } = await send("Page.captureScreenshot", { format: "jpeg", quality: 94 });
    await Bun.write(`${out}/${String(f).padStart(5, "0")}.jpg`, Buffer.from(data ?? "", "base64"));
  }
  process.stdout.write(`${list.length} of ${total} frames\n`);
} finally {
  chrome.kill();
  site.stop(true);
}
