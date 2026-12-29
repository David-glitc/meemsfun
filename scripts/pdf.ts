/**
 * Makes the two PDFs the site hosts: the pitch deck from the built /deck page, and the litepaper
 * from docs/litepaper.md. Needs Google Chrome. Run after a build, then build again to ship them:
 *   bun run build && bun scripts/pdf.ts && bun run build
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const OUT = join(ROOT, "apps/web/out");
const PUBLIC = join(ROOT, "apps/web/public");
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const REPO = "https://github.com/David-glitc/meemsfun/blob/main/docs/";

const source = await Bun.file(join(ROOT, "docs/litepaper.md")).text();
// Markdown would eat the backslashes in TeX, so formulas are set aside and put back afterwards.
// A dollar amount such as $5M never matches: a formula's closing $ follows a non-space.
const formulas: string[] = [];
const keep = (tex: string, display: boolean): string => {
  const safe = tex.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  formulas.push(`<span class="math" data-display="${display}">${safe}</span>`);
  return `MATH${formulas.length - 1}END`;
};
const guarded = source.replace(
  /(```[\s\S]*?```|`[^`\n]*`)|\$\$([\s\S]+?)\$\$|(?<![\\\w$])\$(?=\S)([^$\n]*?[^\s$\\])\$(?![\w$])/g,
  (match: string, code?: string, block?: string, inline?: string) => {
    if (code !== undefined) {
      return match;
    }
    return block === undefined ? keep(inline ?? "", false) : keep(block, true);
  },
);
const body = Bun.markdown
  .html(guarded, { tables: true })
  .replace(/MATH(\d+)END/g, (_match: string, index: string) => formulas[Number(index)] ?? "")
  .replace(
    /<pre><code class="language-mermaid">([\s\S]*?)<\/code><\/pre>/g,
    '<pre class="mermaid">$1</pre>',
  )
  .replace(/href="(?!https?:|#)([^"]+)"/g, `href="${REPO}$1"`);

const litepaper = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>MEEMS litepaper</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Onest:wght@400;600;800&display=block">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css">
<style>
  @page { size: A4; margin: 18mm 17mm; }
  body { font: 10.5pt/1.55 Onest, sans-serif; color: #101012; }
  h1, h2, h3 { line-height: 1.2; letter-spacing: -0.02em; break-after: avoid; }
  h1 { font-size: 22pt; } h2 { font-size: 15pt; margin-top: 2em; } h3 { font-size: 12pt; }
  a { color: #2f5d00; }
  table { width: 100%; border-collapse: collapse; font-size: 9pt; }
  th, td { padding: 5px 7px; border-bottom: 1px solid #ddd; text-align: left; vertical-align: top; }
  tr, pre, .mermaid { break-inside: avoid; }
  code { font-size: 9pt; overflow-wrap: anywhere; }
  pre { white-space: pre-wrap; background: #f5f5f1; padding: 10px; border-radius: 6px; }
  pre.mermaid { background: none; text-align: center; }
  .mermaid svg { max-width: 100%; max-height: 220mm; }
  hr { border: 0; border-top: 1px solid #ddd; }
</style></head><body>${body}
<script src="https://cdn.jsdelivr.net/npm/mermaid@11.4.1/dist/mermaid.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js"></script>
<script>for (const el of document.querySelectorAll(".math")) katex.render(el.textContent, el, { displayMode: el.dataset.display === "true", throwOnError: false });</script>
<script>mermaid.initialize({ startOnLoad: true, theme: "neutral" });</script>
</body></html>`;

const server = Bun.serve({
  port: 0,
  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === "/litepaper") {
      return new Response(litepaper, { headers: { "content-type": "text/html; charset=utf-8" } });
    }
    for (const path of [pathname, `${pathname}.html`]) {
      const file = Bun.file(join(OUT, path));
      if (await file.exists()) {
        return new Response(file);
      }
    }
    return new Response("Not found", { status: 404 });
  },
});

const profile = mkdtempSync(join(tmpdir(), "meems-pdf-"));
try {
  for (const [path, name] of [
    ["deck", "meems-deck.pdf"],
    ["litepaper", "litepaper.pdf"],
  ] as const) {
    const target = join(PUBLIC, name);
    rmSync(target, { force: true });
    const chrome = Bun.spawn(
      [
        CHROME,
        "--headless",
        "--disable-gpu",
        `--user-data-dir=${profile}`,
        "--no-pdf-header-footer",
        "--virtual-time-budget=20000",
        `--print-to-pdf=${target}`,
        `${server.url}${path}`,
      ],
      { stdout: "ignore", stderr: "ignore" },
    );
    const timer = setTimeout(() => chrome.kill(), 90_000);
    await chrome.exited;
    clearTimeout(timer);
    if (!(await Bun.file(target).exists())) {
      throw new Error(`Chrome did not write ${name}.`);
    }
    writeFileSync(1, `${name}: ${Bun.file(target).size} bytes\n`);
  }
} finally {
  server.stop(true);
  rmSync(profile, { recursive: true, force: true });
}
