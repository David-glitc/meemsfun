# MEEMS design system

**Status:** Night direction in review · **Version:** 0.4 · **Canonical tokens:** `design/tokens.css`

Confirmed visual grammar (from [`brand-directions.md`](brand-directions.md)):
- **Primary:** **A · Instrument** — Signal on Ink, 1px hairlines, tabular numerals, acid used once per view.
- **Secondary:** **C · Ledger** — Warm bone paper (`data-surface="paper"`) for finished markets, archives and settlement reports.
- **Bounded gestures (max one per surface):** B's `--radius-sheet` + `--ease-spring` in the trade sheet only; E's `.meems-media-archived` duotone treatment on expired media only.

## 0. Night direction (v0.4, 2026-12-16)

Where this section disagrees with the rest of the document, this section wins. It replaces the v0.3 "Pocket Pet" direction, which was too playful for a product that handles money.

- **Demeanour:** quiet and certain. One cinematic object, one sentence, a lot of black. The humour lives in the memes and the copy of a story, never in the interface.
- **Colour:** void is now `#060607`. Surfaces step up in near-blacks. Acid is for the primary action and living time, ember only for the final tenth, red (`#FF4D5E`) for sells and falling prices, violet only as rim light in renders.
- **Shape:** soft edges (12 to 32px radii, pill buttons).
- **Type:** Onest throughout, weight 600 with tight tracking for headings, tabular figures for numbers.
- **Logo:** `logo.svg`. M, M, S are traced from the original brandboard; the leaf e's have a crossbar and an open mouth so the pair reads "ee". `emblem.svg` (M over two leaves) is for icons, avatars and coins.
- **Objects:** black coin with raised emblem, lit white from above, acid from below, violet from the left. Built in `design/film/src/coins.js`; render new angles there.
- **Characters:** the sticker set is for stories and headstones only, small, on dark surfaces. Not for navigation, buttons or the landing hero.
- **Motion:** things arrive once (rise plus blur, about 0.9s) and then hold still. Scroll draws the lifecycle. No bouncing UI. Everything is static under `prefers-reduced-motion`.
- **3D:** one object at a time, never a scene. Films lead with the real product on screen, not with 3D.
- **Downloads:** `/brand`, made by `design/brand/render.ts`.
- **Film:** cuts land on the beat, full-bleed colour appears only as a cut. Any interface or price shown on screen is labelled illustrative, and the end card carries the custody and exit-risk line.
- **Honesty:** concept coins never show prices. Sample headstones are labelled.

## 1. Brand idea

**A market with a visible end.**

MEEMS should feel like an instrument, not a casino. The interface is precise about time, amounts and state, and alive with the meme content itself. The expiry is not a warning sticker added to a launchpad; it is the organising idea of the product.

| Attribute | We are | We are not |
| --- | --- | --- |
| Tone | Exact, dry, quietly confident | Hype, moon talk, fake urgency |
| Energy | Meme-native, fast, cultural | Corporate fintech, sterile dashboard |
| Trust | Explicit about risk and custody | "Rug-proof", "guaranteed", "trustless" |
| Visual | Editorial grid, sharp type, signal colour | Neon gradients, glassmorphism, clip-art |
| Motion | State change, countdowns, settlement; one launch-success burst | Endless decoration, looping confetti |

### Brand assets

1. **Wordmark (`design/assets/meems-wordmark.jpg`):** `Meems` in bold geometric grotesk (Onest 700, tracking `-0.04em`), where the two lowercase `e` counters are sculpted as half-lidded eyes housing an acid lime (`#C7F464`) and an ember (`#FF5A36`) candlestick pupil.
2. **Emblem (`design/assets/meems-emblem.jpg`, `meems-emblem.svg`):** Architectural uppercase `M` framing the two lowercase `e` candlestick eyes with micro `ms` tucked beneath the right leg. Used as app icon, favicon and compact mobile header mark.
3. **Expiry mark:** `Tₑ` — compact symbol for the committed expiry. Used as a section mark and headline full stop: `Every market ends. Tₑ`
4. **Expiry rule (`.meems-expiry-rule`):** 1px horizontal rule ending in a 6px terminal tick.
5. **State chips:** the primary way the product communicates lifecycle.

### Logo rules

- Clear space: at least the cap height of the wordmark on all sides.
- Minimum size: 96px wide for the wordmark, 20px for the `Tₑ` mark.
- Monochrome only: bone on ink, or ink on bone. No gradients, shadows or outlines.
- Do not stretch, rotate, letterspace beyond the token, or place the wordmark over busy meme media.
- The `Tₑ` mark may sit at the end of a headline as a full stop: `Every market ends. Tₑ`

### Taglines

- **Primary:** Memes have a lifespan. Markets have an expiry.
- **Product:** Time-bounded meme markets.
- **Micro:** The end is part of the design.
- **Archive:** The market ended. The meme remains.

Do not use "last chance", "don't miss out", "guaranteed", "risk-free", "rug-proof" or "to the moon".

## 2. Colour

The palette is **Signal on Ink**: a near-black instrument surface, warm bone for editorial and archive pages, and three signal colours with one job each.

| Token | Hex | Role |
| --- | --- | --- |
| `--ink-950` | `#08090B` | Deepest background, page edges |
| `--ink-900` | `#0E1013` | Base surface |
| `--ink-800` | `#16191E` | Raised surface, cards |
| `--ink-700` | `#22262D` | Inputs, hover surface |
| `--line` | `#30353D` | Borders, dividers |
| `--paper` | `#F4F1E8` | Archive and editorial surface |
| `--paper-dim` | `#E6E0D2` | Paper borders, secondary surface |
| `--acid` | `#C7F464` | Live, primary action, positive signal |
| `--ember` | `#FF5A36` | Expiry, urgency, destructive signal |
| `--gold` | `#F5C542` | Tertiary accent, used very little: the king, the gold check, top earners. Never a button, never a price signal |
| `--ice` | `#8FB4FF` | Settling, informational signal |
| `--sand` | `#D8C9A8` | Archive accent, historical data |
| `--muted` | `#989DA7` | Secondary text on ink |

### Semantic mapping (dark surfaces)

| Meaning | Colour | Text on ink | Notes |
| --- | --- | --- | --- |
| Live / active | Acid | 15.0:1 | Primary CTA, live chip |
| Expiring / expiry pending | Ember | 6.1:1 | Countdown under 10%, expiry chip |
| Settling / in progress | Ice | 9.2:1 | Settlement progress, info |
| Expired / archived | Muted + sand | 7.0:1 | Never disabled-looking; it is a completed state |
| Halted | Ember + icon | 6.1:1 | Always paired with "Halted" and a reason link |
| Creator | Bone | 16.9:1 | Labels and values |
| Treasury / protocol | Sand | 11.7:1 | Secondary financial labels |

### Semantic mapping (paper surfaces)

Acid and ember do not have sufficient contrast as text on paper. Use the paper-mode inks:

| Meaning | Paper-mode colour | Contrast on paper |
| --- | --- | --- |
| Live | `#3F5D00` | 6.7:1 |
| Expiry | `#A52A12` | 6.3:1 |
| Info | `#1F4F9E` | 7.0:1 |
| Muted | `#5E625B` | 5.5:1 |

### Colour rules

- Acid is a signal, not a surface. Use it for the primary action, the live chip and key data. Do not fill large panels with it.
- Ember appears only when time is short, a market is halting, or an action is destructive. If everything is urgent, nothing is.
- Never communicate state by colour alone. Pair every state with a word and an icon.
- No gradients, glows, neon shadows or rainbow charts.
- The only permitted gradient is a 600ms desaturation/fade during the `SETTLING → EXPIRED` transition.
- Meme media supplies the colour. Chrome stays monochrome.

## 3. Typography

**Onest is the only product typeface.** It is a variable sans with a slightly humanist warmth that keeps the interface from feeling like a terminal. There is no second brand font.

| Role | Size | Weight | Line height | Tracking |
| --- | --- | --- | --- | --- |
| Display | `clamp(3rem, 7vw, 6.5rem)` | 700 | 0.95 | `-0.045em` |
| H1 | `clamp(2.25rem, 4vw, 3.5rem)` | 700 | 1.02 | `-0.035em` |
| H2 | `2rem` | 600 | 1.1 | `-0.025em` |
| H3 | `1.375rem` | 600 | 1.2 | `-0.015em` |
| Body | `1rem` | 400 | 1.55 | `0` |
| Body strong | `1rem` | 600 | 1.55 | `0` |
| Small | `0.875rem` | 400 | 1.45 | `0` |
| Micro / label | `0.75rem` | 600 | 1.2 | `0.09em` uppercase |
| Numeric | inherited | 500 | 1.1 | `0` + tabular |

### Numeric discipline

All amounts, percentages, timestamps, countdowns and hashes use:

```css
font-variant-numeric: tabular-nums slashed-zero;
```

This keeps columns aligned and makes a changing countdown stop jittering.

### Type rules

- Body text never below 16px. Micro labels never below 12px.
- Display and H1 use tight tracking; body never does.
- Uppercase only for micro labels and state chips, never for sentences.
- No more than three weights on one screen.
- Reading measure: 60–68 characters.
- Self-host Onest with `next/font`; no runtime request to a font CDN.
- Product surfaces use Onest for code-like strings too. Documentation may use a system monospace; the product does not.

## 4. Space, grid and layout

Base unit: **4px**.

| Token | Value |
| --- | --- |
| `--space-1` | 4px |
| `--space-2` | 8px |
| `--space-3` | 12px |
| `--space-4` | 16px |
| `--space-5` | 24px |
| `--space-6` | 32px |
| `--space-7` | 48px |
| `--space-8` | 64px |
| `--space-9` | 96px |
| `--space-10` | 128px |

- Max page width: 1440px. Content width: 1200px.
- 12-column grid, 24px gutter, 24px page margin on desktop; 16px on mobile.
- Breakpoints: 480, 768, 1024, 1280, 1536.
- Market grid: 1 column mobile, 2 tablet, 3 desktop, 4 wide.
- Market page: media and key facts left, trade panel right (sticky on desktop); single column on mobile with a sticky action bar.
- Vertical rhythm follows the spacing scale. Do not invent 13px or 27px gaps.

## 5. Shape and elevation

| Token | Value | Use |
| --- | --- | --- |
| `--radius-xs` | 2px | Chips, tags |
| `--radius-sm` | 6px | Inputs, small buttons |
| `--radius-md` | 10px | Cards, panels |
| `--radius-lg` | 16px | Modals, sheets |
| `--radius-pill` | 999px | Status pills only |

- Borders are 1px `--line` on ink, `--paper-dim` on paper.
- Shadows only for overlays: `0 24px 80px rgb(0 0 0 / 0.45)`.
- No glassmorphism, no inner glows, no double borders.
- The expiry rule uses a 1px line with a 6px terminal tick, not a decorative flourish.

## 6. Motion

| Token | Value | Use |
| --- | --- | --- |
| `--motion-fast` | 120ms | Hover, focus |
| `--motion-base` | 180ms | Menus, chips, page fade |
| `--motion-slow` | 280ms | Panels, sheets |
| `--motion-expiry` | 600ms | Settling to expired |
| `--ease-out` | `cubic-bezier(0.2, 0.8, 0.2, 1)` | Default |

Rules:

- Animate state changes, not decoration.
- Countdown ticks once per second, with no pulse or bounce. Update the digits, not the layout.
- On expiry, desaturate the market media and swap the state chip over 600ms. Do not flash red.
- Loading uses skeletons for content and a thin indeterminate bar for actions. No full-screen spinners.
- No looping background motion and no coin animations. A confirmed launch may play one acid-green confetti burst: it runs once, never loops, and is removed under `prefers-reduced-motion`.
- Respect `prefers-reduced-motion`: remove transforms and non-essential animation; keep the state change.

## 7. Components

### 7.1 State chip

Anatomy: 8px dot or 16px icon + uppercase label + optional time.

| State | Label | Dark treatment |
| --- | --- | --- |
| `LIVE` | LIVE | Acid text, acid 12% fill, acid border |
| `EXPIRY_PENDING` | EXPIRING | Ember text, ember 12% fill |
| `SETTLING` | SETTLING | Ice text, ice 12% fill |
| `EXPIRED` | EXPIRED | Muted text, line border |
| `HALTED` | HALTED | Ember text + warning icon |

The chip is never the only state signal. The market page also shows the absolute expiry and a sentence describing what happens next.

### 7.2 Trust badge

| Level | Label | Treatment |
| --- | --- | --- |
| `SERVER_MANAGED` | SERVER-MANAGED | Outline, muted; tooltip explains custody |
| `ONCHAIN_ENFORCED` | ONCHAIN-ENFORCED | Outline, ice; tooltip explains the program |
| `PROTOCOL_SETTLED` | PROTOCOL-SETTLED | Solid acid on ink; used sparingly |

The badge links to the disclosure. It is not a decorative checkmark.

### 7.3 Expiry display

- Always show the absolute time: `Expires 12 Dec 2026, 18:40 UTC`.
- Show the relative time as a secondary line: `in 4h 12m`.
- Use `<time dateTime="…">` with a machine-readable timestamp.
- Under one hour, show `mm:ss`; under one day, `h m`; above one day, `d h`.
- The countdown is derived from `expiresAt` and a shared clock. Never store "seconds remaining" in state.
- Do not use ember until the final 10% of the market's life or after expiry.
- Screen readers get the absolute time; the live region is `off` or `polite` with a coarse update (minute, not second).

### 7.4 Market card

Anatomy:

```
┌──────────────────────────────┐
│  media 1:1, 1px border       │
│  state chip top-left         │
│  trust badge bottom-right    │
├──────────────────────────────┤
│  Title                       │
│  Creator · 4h 12m remaining  │
│  $volume   $liquidity   #holders
└──────────────────────────────┘
```

- Media is the focus. Do not overlay gradients or large text on it.
- Title is two lines maximum.
- The expiry line is always present, even on the archive (where it reads `Expired …`).
- Hover raises the border contrast, not the card position. No lift-and-scale.
- The whole card is one link; inner links stop propagation.

### 7.5 Fee split bar

A single horizontal bar with four segments, labelled below. Acid = survival, bone = creator, sand = treasury, ice = community. The bar is backed by an accessible table with the same data. Do not rely on colour alone; each segment has a label and a percentage.

### 7.6 Trade panel

Order: side, amount, quote estimate, slippage, fee, expiry reminder, action.

- The primary action names the outcome: `Buy`, `Sell`, not `Confirm`.
- The expiry reminder is always visible: `Trading ends at expiry. MEEMS liquidity is withdrawn.`
- A transaction has pending, confirmed, failed and timeout states with the signature.
- Never display an estimated output as guaranteed.
- Disable the action with a reason, not a dead button.

### 7.7 Settlement report

A completed market shows:

- final state and timestamp
- LP principal returned (amount and destination)
- fees collected and the four-way split
- survival reserve, number of eligible wallets, dust
- reward root or ledger link
- residual-token policy and amount burned
- signatures for withdrawal, fee claim and settlement

The report is a record, not a celebration.

### 7.8 Archive row

Paper surface. A dense table: meme, creator, duration, volume, peak/final market cap, unique traders, reward paid, expiry date. The archive is an index, not a leaderboard of prices.

### 7.9 Buttons

| Variant | Use | Treatment |
| --- | --- | --- |
| Primary | One per view | Acid fill, ink text |
| Secondary | Supporting action | Transparent, 1px line |
| Ghost | Tertiary | Text only |
| Destructive | Halt, remove | Ember outline, never solid by default |

Minimum height 44px. Focus ring: 2px acid, 2px offset. Disabled: 40% opacity plus a reason in helper text.

### 7.10 Forms and tables

- Labels above inputs, always visible. No placeholder-only labels.
- Errors below the field, associated with `aria-describedby`.
- Tables use tabular numbers, sticky headers, 1px row dividers and a hover surface.
- Empty states explain what will appear and offer the next action.
- Loading uses skeletons sized to the final content.

## 8. Voice and microcopy

Voice: **dry, precise, human**. Explain the mechanism, not the excitement.

| Instead of | Write |
| --- | --- |
| Last chance! | Expires in 4h 12m |
| Don't miss out | Trading ends at 18:40 UTC |
| Rug-proof | Pool expiry is committed; custody is disclosed |
| Token burn | MEEMS market expired; residual tokens burned |
| Guaranteed rewards | Survival rewards from collected fees |
| Trustless | Onchain-enforced lifecycle (V1) / server-managed (V0) |
| Failed | Settlement attempt failed; retrying. Your funds are unchanged |

Rules:

- Use sentence case for prose, uppercase only for labels.
- Numbers are formatted with locale-aware separators and a clear unit.
- Say "may not be able to sell" when that is true.
- Never imply profit, yield or principal protection.
- Error messages say what happened, what is unaffected and what to do next.

## 9. Accessibility

- WCAG 2.2 AA minimum.
- Contrast: body text ≥ 4.5:1, large text ≥ 3:1, non-text UI ≥ 3:1.
- Focus is always visible; never remove the outline without a replacement.
- All interactive elements are keyboard reachable in a logical order.
- State is conveyed by text, icon and colour.
- Countdowns expose the absolute time and do not announce every second.
- Meme media needs creator-provided alt text; fall back to a factual description.
- Animated GIFs get a pause control or a static poster by default.
- Honour reduced motion, high contrast and 200% zoom.
- Touch targets are at least 44×44px.
- Modals trap focus, close on Escape, and restore focus.

## 10. Content presentation

- Aspect ratios: 1:1 for cards, 4:5 for the market hero on mobile, 16:9 for video or wide memes.
- `object-fit: cover` with a focal point; no stretching.
- 1px frame on media. No filters, no grain, no rounded blobs.
- Tokens without creator media use the deterministic typographic token art plate: one of eight mint-seeded patterns varying colour, geometric texture, typeface and glyph placement around the ticker, with one accent rule. Textures stay crisp and vector-clean (hatch, grid, halftone, glow, sunburst, scanlines, rings, checker) — never random noise or unrelated clip-art.
- A text-only post can be shown as our own drawn quote card, never a fake screenshot. The card keeps the words, author and verified mark, and offers five typefaces, seven textured plates and four text placements. The chosen style is baked into the uploaded image.
- An X post with a photo keeps the full-size picture and bakes the author's avatar and `@handle` into a bottom-right mark before upload; do not rely on the page to add identity later. If the avatar is missing, keep the handle in the mark.
- NSFW content is blurred by default with a clear reveal action and a report link.
- Every media item has a content hash and a report path in the UI.
- Do not render remote media directly; use the rehosted, validated asset.

### 10.1 Time-dependent media treatment (proposal, not normative)

Live markets show media unfiltered. A market that has settled may be duotoned and
grained, so the archive ages while live data stays sharp. This is the only place
texture is permitted, it applies to media only — never to text, chips or numbers —
and it must survive a 4.5:1 contrast check on any overlaid label. Until this is
accepted, the rule in §10 stands: no filters, no grain.

## 11. Implementation

- Tokens live in `design/tokens.css`. Components use variables, never raw hex.
- Tailwind, if used, maps to the same variables. Do not create a second palette in the config.
- Onest is loaded through `next/font` as a variable font, subset to Latin, `display: swap`.
- The dark theme is the default. Paper is a deliberate surface for the archive and editorial pages, not a global light mode toggle.
- No component library may override the type scale, colours or radii without a design review.

## 12. Do and don't

| Do | Don't |
| --- | --- |
| Show the absolute expiry everywhere | Show only a ticking countdown |
| Let meme media carry the colour | Add neon gradients behind it |
| Use acid for one primary action | Make every button acid |
| Say "pool expiry" | Say "token destruction" |
| Explain custody in one sentence | Hide it in a tooltip |
| Use tabular numbers | Let amounts jitter |
| Animate the state change | Animate the page constantly |
| Archive expired markets with dignity | Grey them out as failures |
