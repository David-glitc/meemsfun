/**
 * Two stand-in screens for the demo film: a social feed and a phone home screen. Neutral, made-up
 * designs: no real app's branding, no real person's account.
 */

const BASE = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
*{margin:0;box-sizing:border-box;-webkit-tap-highlight-color:transparent}
body{font-family:-apple-system,system-ui,"Segoe UI",Roboto,sans-serif;background:#000;color:#f4f4f0}
</style>`;

const POSTS = [
  [
    "Nadia",
    "nadia_builds",
    "#7C5CFF",
    "shipped the thing. it works on my machine. that's the whole announcement",
    "2m",
    "18",
    "212",
  ],
  [
    "gm daily",
    "gmdaily",
    "#2BB673",
    "gm to everyone except people who say gm at 4pm",
    "6m",
    "41",
    "1.2K",
  ],
  [
    "Ola",
    "olaonchain",
    "#FF8A3D",
    "bought the top again. consistency is a skill",
    "9m",
    "77",
    "903",
  ],
  [
    "Rae",
    "raecodes",
    "#3DA5FF",
    "my portfolio is just screenshots of my portfolio",
    "14m",
    "12",
    "388",
  ],
  [
    "Vic the Validator",
    "vicvalidates",
    "#B6FF00",
    "my validator has better uptime than my sleep schedule",
    "21m",
    "2.4K",
    "31K",
  ],
  [
    "Tunde",
    "tunde_eth",
    "#FF5F9E",
    "explaining blockchains to my mum: it's like a spreadsheet nobody can delete. she said that sounds like her group chat",
    "33m",
    "205",
    "4.1K",
  ],
  ["Mika", "mikamoves", "#F5C542", "touch grass? I staked it", "41m", "9", "240"],
] as const;

export const TARGET_POST = "https://x.com/vicvalidates/status/1869420000000000042";

const post = (
  [name, handle, color, text, ago, reposts, likes]: (typeof POSTS)[number],
  i: number,
) => `
<article class="post" data-i="${i}" ${handle === "vicvalidates" ? 'id="target"' : ""}>
  <div class="av" style="background:${color}">${name.charAt(0)}</div>
  <div class="body">
    <p class="who"><b>${name}</b>${handle === "vicvalidates" ? '<span class="tick"></span>' : ""} <span>@${handle} · ${ago}</span></p>
    <p class="text">${text}</p>
    <p class="acts"><span>↩ ${Math.max(1, Math.round(Number.parseFloat(reposts) / 3))}</span><span>⟲ ${reposts}</span><span>♡ ${likes}</span><button class="more" aria-label="More">⋯</button></p>
  </div>
</article>`;

export const FEED = `${BASE}<style>
header{position:sticky;top:0;z-index:2;background:rgb(0 0 0/.82);backdrop-filter:blur(14px);border-bottom:1px solid #1d1d22}
header h1{font-size:17px;text-align:center;padding:12px 0 4px}
.tabs{display:flex}.tabs span{flex:1;text-align:center;padding:12px 0;color:#7a7a80;font-weight:600;font-size:15px}
.tabs span.on{color:#f4f4f0;box-shadow:inset 0 -3px #f4f4f0}
.post{display:flex;gap:12px;padding:14px 16px;border-bottom:1px solid #16161a}
.av{flex:none;width:42px;height:42px;border-radius:50%;display:grid;place-items:center;color:#0b0b0c;font-weight:800;font-size:18px}
.body{flex:1;min-width:0}.who{font-size:15px;display:flex;align-items:center;gap:4px;white-space:nowrap;overflow:hidden}.who span{color:#7a7a80}
.tick{display:inline-block;width:16px;height:16px;border-radius:50%;background:#F5C542 url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M4.5 8.2l2.3 2.3 4.7-5' fill='none' stroke='%231a1400' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E")}
.text{font-size:16px;line-height:1.35;margin:3px 0 10px}
.acts{display:flex;gap:28px;color:#7a7a80;font-size:13px;align-items:center}
.more{margin-left:auto;background:none;border:0;color:#7a7a80;font-size:20px;line-height:1;padding:0 4px}
#sheet{position:fixed;inset:0;z-index:5;display:none;background:rgb(0 0 0/.5)}
#sheet.open{display:block}
#sheet ul{position:absolute;left:10px;right:10px;bottom:24px;list-style:none;padding:8px;border-radius:22px;background:#1b1b20;transform:translateY(30px);opacity:0;transition:.35s cubic-bezier(.2,.8,.2,1)}
#sheet.open ul{transform:none;opacity:1}
#sheet li{padding:16px 14px;font-size:17px;border-radius:14px}#sheet li+li{border-top:1px solid #26262c}
#toast{position:fixed;left:50%;bottom:110px;translate:-50% 20px;opacity:0;background:#f4f4f0;color:#0b0b0c;font-weight:600;font-size:15px;padding:12px 20px;border-radius:99px;transition:.35s}
#toast.on{opacity:1;translate:-50% 0}
</style>
<header><h1>Home</h1><div class="tabs"><span class="on">For you</span><span>Following</span></div></header>
${POSTS.map(post).join("")}${POSTS.slice(0, 3)
  .map((p, i) => post(p, i + 10))
  .join("")}
<div id="sheet"><ul><li id="copy">Copy link</li><li>Share post</li><li>Bookmark</li></ul></div>
<div id="toast">Link copied</div>
<script>
document.querySelectorAll(".more").forEach(b=>b.onclick=()=>document.getElementById("sheet").classList.add("open"));
document.getElementById("copy").onclick=()=>{document.getElementById("sheet").classList.remove("open");const t=document.getElementById("toast");t.classList.add("on");setTimeout(()=>t.classList.remove("on"),1600)};
</script>`;

const APPS = [
  ["Messages", "#34C759", "M5 6h14v9H9l-4 3z"],
  ["Camera", "#8E8E93", "M4 8h4l2-2h4l2 2h4v10H4z"],
  ["Photos", "#FF9F0A", "M12 4a4 4 0 010 8 4 4 0 010-8zm-7 14a7 4 0 0114 0z"],
  ["Maps", "#30B0C7", "M6 5l4 2 4-2 4 2v12l-4-2-4 2-4-2z"],
  ["Music", "#FF375F", "M9 17V6l9-2v11"],
  ["Notes", "#FFD60A", "M6 5h12v14H6zM8 9h8M8 13h8"],
  ["Weather", "#0A84FF", "M7 15a4 4 0 010-8 5 5 0 019 2 3 3 0 011 6z"],
  ["Clock", "#1C1C1E", "M12 5a7 7 0 100 14 7 7 0 000-14zm0 3v4l3 2"],
  ["Wallet", "#2C2C2E", "M4 7h16v11H4zM16 12h2"],
  ["Mail", "#0A84FF", "M4 7h16v10H4zl8 6 8-6"],
  ["Calendar", "#F2F2F7", "M5 6h14v13H5zM5 10h14"],
] as const;

const icon = ([label, color, d]: (typeof APPS)[number]) => `
<div class="app"><div class="ic" style="background:${color}"><svg viewBox="0 0 24 24"><path d="${d}" fill="none" stroke="${color === "#F2F2F7" || color === "#FFD60A" ? "#1c1c1e" : "#fff"}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/></svg></div><span>${label}</span></div>`;

export const HOME = `${BASE}<style>
body{height:100vh;overflow:hidden;background:radial-gradient(120% 80% at 20% 0%,#1d3b12 0%,#0b1708 38%,#050605 70%),#050605}
.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:26px 18px;padding:38px 26px 0}
.app{display:grid;justify-items:center;gap:7px}
.ic{width:64px;height:64px;border-radius:16px;display:grid;place-items:center;box-shadow:0 6px 18px rgb(0 0 0/.35)}
.ic svg{width:34px;height:34px}
.app span{font-size:12px;color:#f4f4f0;text-shadow:0 1px 3px rgb(0 0 0/.6)}
#meems .ic{background:#0b0b0c;border:1px solid rgb(182 255 0/.35);box-shadow:0 0 24px rgb(182 255 0/.25),0 6px 18px rgb(0 0 0/.4)}
#meems .ic img{width:44px}
.dock{position:absolute;left:12px;right:12px;bottom:20px;padding:16px 18px;border-radius:34px;background:rgb(255 255 255/.12);backdrop-filter:blur(20px);display:flex;justify-content:space-between}
.dock .app span{display:none}
.dots{position:absolute;bottom:126px;left:50%;translate:-50%;display:flex;gap:7px}.dots i{width:7px;height:7px;border-radius:50%;background:rgb(255 255 255/.35)}.dots i:first-child{background:#fff}
#zoom{position:fixed;z-index:9;background:#060607;border-radius:16px;opacity:0;pointer-events:none;transition:all .55s cubic-bezier(.3,.7,.1,1)}
#zoom.go{opacity:1;inset:0!important;width:100%!important;height:100%!important;border-radius:0}
</style>
<div class="grid">${APPS.slice(0, 7).map(icon).join("")}
<div class="app" id="meems"><div class="ic"><img src="/assets/art/logo-mark.svg" alt=""></div><span>MEEMS</span></div>
${APPS.slice(7, 8).map(icon).join("")}</div>
<div class="dots"><i></i><i></i></div>
<div class="dock">${APPS.slice(8).map(icon).join("")}${icon(APPS[0])}</div>
<div id="zoom"></div>
<script>
document.getElementById("meems").onclick=()=>{const r=document.querySelector("#meems .ic").getBoundingClientRect(),z=document.getElementById("zoom");
Object.assign(z.style,{left:r.left+"px",top:r.top+"px",width:r.width+"px",height:r.height+"px"});requestAnimationFrame(()=>requestAnimationFrame(()=>z.classList.add("go")));
setTimeout(()=>location.href="/launch",650)};
</script>`;
