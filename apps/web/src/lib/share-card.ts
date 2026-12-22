import { type ListedCoin, safeMedia, VENUE_NAMES } from "@/lib/coins";
import {
  formatBps,
  formatCompactUsd,
  formatHeld,
  formatPrice,
  formatRemaining,
  formatSignedSol,
  formatSol,
  formatUtc,
  personName,
  plural,
  toBigInt,
  toSeconds,
} from "@/lib/format";
import type { Holding, King, Meem, Profile } from "@/lib/launchpad/types";
import { loadTokens, moneyText, WSOL } from "@/lib/money";

/** Every figure on a card comes from these records. A card with no figure for something omits it. */
export type CardSubject =
  | { readonly type: "coin"; readonly coin: ListedCoin }
  | { readonly type: "launch"; readonly coin: ListedCoin }
  | { readonly type: "restream"; readonly coin: ListedCoin }
  | { readonly type: "obituary"; readonly coin: ListedCoin }
  | { readonly type: "king"; readonly coin: ListedCoin; readonly king: King }
  | { readonly type: "survivor"; readonly profile: Profile }
  | { readonly type: "pnl"; readonly holding: Holding; readonly who: string };

export const CARD_WIDTH = 1_200;
export const CARD_HEIGHT = 675;
const SITE = "https://meems.fun";

export type HoldingResult = {
  readonly cost: bigint;
  readonly value: bigint | null;
  readonly realised: bigint;
  /** Realised, plus the paper result on what is still held when there is a price for it. */
  readonly total: bigint;
};

export function resultOf(holding: Holding): HoldingResult {
  const cost = toBigInt(holding.costLamports);
  const realised = toBigInt(holding.realisedLamports);
  const value = holding.valueLamports === null ? null : toBigInt(holding.valueLamports);
  return { cost, value, realised, total: realised + (value === null ? 0n : value - cost) };
}

/** Null when there is no price: the card then says SOL. */
const solPrice = (): Promise<bigint | null> =>
  loadTokens([WSOL]).then(
    ([sol]) => sol?.price ?? null,
    () => null,
  );

/* ---------- Canvas helpers ---------- */

type Pen = {
  readonly ctx: CanvasRenderingContext2D;
  readonly color: (token: string) => string;
  readonly font: (size: number, weight?: number) => void;
};

function makePen(ctx: CanvasRenderingContext2D): Pen {
  const root = getComputedStyle(document.documentElement);
  const family = getComputedStyle(document.body).fontFamily;
  return {
    ctx,
    color: (token) => root.getPropertyValue(token).trim(),
    font: (size, weight = 600) => {
      ctx.font = `${weight} ${size}px ${family}`;
      ctx.letterSpacing = size > 40 ? `${(-size * 0.04).toFixed(1)}px` : "0px";
    },
  };
}

function fill(pen: Pen, token: string): void {
  pen.ctx.fillStyle = pen.color(token);
  pen.ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
}

/** Shrinks type until one line fits. */
function fitLine(pen: Pen, text: string, size: number, width: number, least = 24): number {
  let next = size;
  pen.font(next);
  while (next > least && pen.ctx.measureText(text).width > width) {
    next -= 4;
    pen.font(next);
  }
  return next;
}

function wrap(pen: Pen, text: string, width: number): readonly string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && pen.ctx.measureText(next).width > width) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  return line ? [...lines, line] : lines;
}

type Box = { readonly x: number; readonly y: number; readonly w: number; readonly h: number };

/** Sets wrapped text as large as the box allows. Returns the y after the last line. */
function setText(pen: Pen, text: string, box: Box, size: number, least: number, leading = 1.12) {
  let next = size;
  pen.font(next);
  let lines = wrap(pen, text, box.w);
  const tooBig = (): boolean =>
    lines.length * next * leading > box.h ||
    lines.some((line) => pen.ctx.measureText(line).width > box.w);
  while (next > least && tooBig()) {
    next -= 2;
    pen.font(next);
    lines = wrap(pen, text, box.w);
  }
  const room = Math.max(1, Math.floor(box.h / (next * leading)));
  let y = box.y + next * 0.86;
  for (const [i, line] of lines.slice(0, room).entries()) {
    pen.ctx.fillText(i === room - 1 && lines.length > room ? `${line}…` : line, box.x, y);
    y += next * leading;
  }
  return y;
}

async function picture(url: string | null): Promise<HTMLImageElement | null> {
  const src = safeMedia(url);
  if (!src) {
    return null;
  }
  // Most token pictures sit on sites that don't let us draw them, so ours fetches those for us.
  const tries = src.startsWith("https://")
    ? [src, `/api/picture?url=${encodeURIComponent(src)}`]
    : [src];
  for (const from of tries) {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.src = from;
    try {
      await image.decode();
      return image;
    } catch {
      // Try the next one. With none left the card shows a letter, so it can still be saved.
    }
  }
  return null;
}

function clipRound(ctx: CanvasRenderingContext2D, box: Box, radius: number): void {
  ctx.beginPath();
  ctx.roundRect(box.x, box.y, box.w, box.h, radius);
  ctx.clip();
}

/** Places a picture at its own shape inside a box, left-aligned and vertically centred. */
function contain(image: HTMLImageElement, box: Box): Box {
  const scale = Math.min(box.w / image.naturalWidth, box.h / image.naturalHeight);
  const w = image.naturalWidth * scale;
  const h = image.naturalHeight * scale;
  return { x: box.x, y: box.y + (box.h - h) / 2, w, h };
}

function cover(ctx: CanvasRenderingContext2D, image: HTMLImageElement, box: Box): void {
  const scale = Math.max(box.w / image.naturalWidth, box.h / image.naturalHeight);
  const w = box.w / scale;
  const h = box.h / scale;
  ctx.drawImage(
    image,
    (image.naturalWidth - w) / 2,
    (image.naturalHeight - h) / 2,
    w,
    h,
    box.x,
    box.y,
    box.w,
    box.h,
  );
}

async function drawMeem(pen: Pen, meem: Meem, name: string, box: Box, ink: string): Promise<void> {
  const image = await picture(meem.mediaUrl);
  if (image) {
    const place = contain(image, box);
    pen.ctx.save();
    clipRound(pen.ctx, place, 26);
    pen.ctx.drawImage(image, place.x, place.y, place.w, place.h);
    pen.ctx.restore();
    return;
  }
  pen.ctx.fillStyle = pen.color(ink);
  setText(pen, meem.text ?? name, box, 84, 26);
}

async function signOff(pen: Pen, light: boolean, x = 64, y = 602): Promise<void> {
  const logo = await picture(`/assets/art/${light ? "logo-on-light" : "logo"}.svg`);
  if (logo) {
    pen.ctx.drawImage(logo, x, y, 163, 24);
  }
}

/** The meemcoin's own logo in a circle, or its first letter when there is no picture. */
async function drawLogo(pen: Pen, coin: ListedCoin, box: Box): Promise<void> {
  const { ctx } = pen;
  const image = await picture(coin.meem.mediaUrl);
  ctx.save();
  clipRound(ctx, box, box.w / 2);
  if (image) {
    cover(ctx, image, box);
  } else {
    ctx.fillStyle = pen.color("--acid");
    ctx.fillRect(box.x, box.y, box.w, box.h);
    ctx.fillStyle = pen.color("--ink-950");
    pen.font(box.w * 0.56, 800);
    ctx.textAlign = "center";
    ctx.fillText(coin.symbol.charAt(0), box.x + box.w / 2, box.y + box.h * 0.7);
    ctx.textAlign = "left";
  }
  ctx.restore();
}

function small(pen: Pen, text: string, x: number, y: number, token: string, size = 24): void {
  pen.font(size, 400);
  pen.ctx.fillStyle = pen.color(token);
  pen.ctx.fillText(text, x, y);
}

/* ---------- Layouts ---------- */

/** Exhibition: the meem hung on the left, its label beside it, its life along the floor. */
async function drawCoin(pen: Pen, coin: ListedCoin): Promise<void> {
  const { ctx } = pen;
  fill(pen, "--ink-950");
  await drawMeem(pen, coin.meem, coin.name, { x: 64, y: 64, w: 640, h: 440 }, "--paper");
  ctx.fillStyle = pen.color("--paper");
  const end = setText(pen, coin.name, { x: 764, y: 176, w: 372, h: 130 }, 56, 30, 1.04);
  small(pen, `$${coin.symbol}`, 764, end + 6, "--muted", 30);
  await drawLogo(pen, coin, { x: 764, y: 64, w: 92, h: 92 });
  const price = formatPrice(coin.priceUsd);
  if (price) {
    fitLine(pen, price, 60, 372);
    ctx.fillStyle = pen.color("--paper");
    ctx.fillText(price, 764, 440);
  }
  if (coin.marketCapUsd !== null) {
    small(pen, `${formatCompactUsd(coin.marketCapUsd)} market cap`, 764, 486, "--muted");
  }
  if (coin.run && coin.alive) {
    const starts = toSeconds(coin.run.startedAt);
    const ends = toSeconds(coin.run.endsAt);
    const left = Math.max(0, ends - Math.floor(Date.now() / 1_000));
    const share = Math.min(1, left / Math.max(1, ends - starts));
    const token = share <= 0.1 ? "--ember" : "--acid";
    ctx.fillStyle = pen.color("--line-strong");
    ctx.fillRect(64, 560, 1_072, 3);
    ctx.fillStyle = pen.color(token);
    ctx.fillRect(64 + 1_072 * (1 - share), 558, 1_072 * share, 7);
    ctx.textAlign = "right";
    small(pen, `${formatRemaining(left)} left when this was shared`, 1_136, 622, "--paper");
    ctx.textAlign = "left";
  } else if (coin.venue !== "MEEMS") {
    ctx.textAlign = "right";
    small(pen, `A ${VENUE_NAMES[coin.venue]} coin`, 1_136, 622, "--muted");
    ctx.textAlign = "left";
  }
  await signOff(pen, false);
}

/** Birth notice: a full field of acid, the ticker as large as it will go. */
async function drawLaunch(pen: Pen, coin: ListedCoin): Promise<void> {
  const { ctx } = pen;
  fill(pen, "--acid");
  ctx.fillStyle = pen.color("--ink-950");
  const ticker = `$${coin.symbol}`;
  const size = fitLine(pen, ticker, 300, 1_080, 90);
  ctx.fillText(ticker, 56, 64 + size * 0.8);
  const top = 64 + size * 0.8 + 56;
  const tall = 560 - top;
  await drawMeem(pen, coin.meem, coin.name, { x: 740, y: top, w: 400, h: tall }, "--ink-950");
  ctx.fillStyle = pen.color("--ink-950");
  setText(pen, `${coin.name} is alive.`, { x: 64, y: top, w: 620, h: 190 }, 68, 36, 1.05);
  if (coin.run) {
    small(
      pen,
      `Its clock runs out ${formatUtc(toSeconds(coin.run.endsAt))}`,
      64,
      548,
      "--ink-950",
      28,
    );
  }
  await signOff(pen, true);
}

/** Half dead, half alive: one picture, its left side drained, its right side back. */
async function drawRestream(pen: Pen, coin: ListedCoin): Promise<void> {
  const { ctx } = pen;
  fill(pen, "--ink-950");
  const image = await picture(coin.meem.mediaUrl);
  const box: Box = { x: 0, y: 0, w: CARD_WIDTH, h: 400 };
  const seam = 520;
  if (image) {
    ctx.save();
    ctx.filter = "grayscale(1) brightness(0.42)";
    cover(ctx, image, box);
    ctx.restore();
    ctx.save();
    ctx.beginPath();
    ctx.rect(seam, 0, CARD_WIDTH - seam, box.h);
    ctx.clip();
    cover(ctx, image, box);
    ctx.restore();
  } else {
    ctx.fillStyle = pen.color("--line-strong");
    const words = coin.meem.text ?? coin.name;
    setText(pen, words, { x: 64, y: 56, w: 1_072, h: 310 }, 96, 30);
    ctx.save();
    ctx.beginPath();
    ctx.rect(seam, 0, CARD_WIDTH - seam, box.h);
    ctx.clip();
    ctx.fillStyle = pen.color("--paper");
    setText(pen, words, { x: 64, y: 56, w: 1_072, h: 310 }, 96, 30);
    ctx.restore();
  }
  ctx.fillStyle = pen.color("--acid");
  ctx.fillRect(seam - 2, 0, 4, box.h);
  ctx.fillStyle = pen.color("--paper");
  const line = `$${coin.symbol} got up again.`;
  const size = fitLine(pen, line, 92, 1_072);
  ctx.fillText(line, 64, 424 + size);
  if (coin.run) {
    ctx.textAlign = "right";
    small(
      pen,
      `Run ${coin.run.number}, until ${formatUtc(toSeconds(coin.run.endsAt))}`,
      1_136,
      622,
      "--paper",
    );
    ctx.textAlign = "left";
  }
  await signOff(pen, false);
}

/** A newspaper notice on paper, with the facts and no price. */
async function drawObituary(pen: Pen, coin: ListedCoin): Promise<void> {
  const { ctx } = pen;
  fill(pen, "--archive-paper");
  ctx.fillStyle = pen.color("--ink-950");
  ctx.fillRect(64, 112, 1_072, 2);
  ctx.fillRect(64, 118, 1_072, 1);
  pen.font(30);
  ctx.fillText("Deaths", 64, 92);
  const ended = coin.run ? toSeconds(coin.run.endsAt) : null;
  if (ended !== null) {
    ctx.textAlign = "right";
    small(pen, formatUtc(ended), 1_136, 92, "--muted-paper");
    ctx.textAlign = "left";
  }
  const image = await picture(coin.meem.mediaUrl);
  const textWidth = image ? 620 : 1_072;
  ctx.fillStyle = pen.color("--ink-950");
  const end = setText(pen, coin.name, { x: 64, y: 156, w: textWidth, h: 190 }, 92, 44, 1.02);
  const life = coin.run ? toSeconds(coin.run.endsAt) - toSeconds(coin.run.startedAt) : null;
  const sentences = [
    life === null
      ? `$${coin.symbol} has died.`
      : `$${coin.symbol} died on schedule, aged ${formatHeld(life).replace(/ 0[msh]$/, "")}.`,
    coin.run && coin.run.number > 1
      ? `It had already been brought back ${plural(coin.run.number - 1, "time")}.`
      : "",
    coin.king ? `${personName(coin.king)} was with it the longest.` : "",
    coin.run && toBigInt(coin.run.potLamports) > 0n
      ? `It leaves ${formatSol(toBigInt(coin.run.potLamports))} SOL to the people who held.`
      : "",
    "No flowers. It is off the wall for good.",
  ].filter(Boolean);
  pen.font(28, 400);
  ctx.letterSpacing = "0px";
  ctx.fillStyle = pen.color("--ink-950");
  let y = end + 22;
  for (const line of wrap(pen, sentences.join(" "), textWidth - 20)) {
    ctx.fillText(line, 64, y);
    y += 40;
  }
  if (image) {
    const place = contain(image, { x: 744, y: 156, w: 392, h: 392 });
    ctx.save();
    ctx.filter = "grayscale(1) contrast(1.15)";
    ctx.drawImage(image, 1_136 - place.w, 156, place.w, place.h);
    ctx.restore();
  }
  await signOff(pen, true);
}

const CROWN =
  "M3 14.6C1.7 9.6 1.5 5.2 3 3.2C4.9 5.8 6.900 7.700 8.600 7.400C10.100 7.100 11 4 12 1.200C13 4 13.900 7.100 15.400 7.400C17.100 7.700 19.100 5.800 21 3.200C22.500 5.200 22.300 9.600 21 14.600C15 13.300 9 13.300 3 14.600Z";

/** Coronation: the crown sits on the meem itself. */
async function drawKing(pen: Pen, coin: ListedCoin, king: King): Promise<void> {
  const { ctx } = pen;
  fill(pen, "--ink-950");
  await drawMeem(pen, coin.meem, coin.name, { x: 720, y: 210, w: 416, h: 380 }, "--paper");
  ctx.save();
  ctx.translate(690, 40);
  ctx.rotate(-0.12);
  ctx.scale(9, 9);
  ctx.fillStyle = pen.color("--paper");
  ctx.fill(new Path2D(CROWN));
  ctx.restore();
  ctx.fillStyle = pen.color("--paper");
  const name = personName(king);
  const end = setText(
    pen,
    `${name}, King of $${coin.symbol}`,
    { x: 64, y: 72, w: 580, h: 290 },
    84,
    40,
    1.03,
  );
  small(pen, `Held for ${formatHeld(king.heldSeconds)}.`, 64, end + 20, "--paper", 34);
  small(
    pen,
    `${formatBps(king.shareBps)} of all the time in this run.`,
    64,
    end + 66,
    "--muted",
    28,
  );
  await signOff(pen, false);
}

/** Tally marks scratched on a wall, one for every run survived. */
async function drawSurvivor(pen: Pen, profile: Profile): Promise<void> {
  const { ctx } = pen;
  fill(pen, "--ink-950");
  const count = Math.min(profile.runsSurvived, 60);
  const gates = Math.ceil(count / 5);
  const perRow = gates <= 4 ? 4 : 6;
  const gate = 1_072 / perRow;
  const rows = Math.max(1, Math.ceil(gates / perRow));
  const height = Math.min(230, 330 / rows - 24);
  ctx.strokeStyle = pen.color("--paper");
  ctx.lineCap = "round";
  ctx.lineWidth = perRow === 4 ? 15 : 10;
  for (let i = 0; i < count; i += 1) {
    const group = Math.floor(i / 5);
    const x = 80 + (group % perRow) * gate;
    const y = 76 + Math.floor(group / perRow) * (height + 24);
    const step = (gate * 0.62) / 4;
    const wobble = ((i * 37) % 9) - 4;
    ctx.beginPath();
    if (i % 5 === 4) {
      ctx.moveTo(x - 14, y + height * 0.78 + wobble);
      ctx.lineTo(x + step * 3 + 22, y + height * 0.2);
    } else {
      ctx.moveTo(x + (i % 5) * step + wobble, y);
      ctx.lineTo(x + (i % 5) * step - wobble, y + height);
    }
    ctx.stroke();
  }
  ctx.fillStyle = pen.color("--paper");
  const line = `${personName(profile)} survived ${plural(profile.runsSurvived, "run")}.`;
  const size = fitLine(pen, line, 72, 1_072, 34);
  ctx.fillText(line, 64, 432 + size);
  if (profile.longestHoldSeconds > 0) {
    ctx.textAlign = "right";
    small(pen, `Longest hold ${formatHeld(profile.longestHoldSeconds)}`, 1_136, 622, "--paper", 28);
    ctx.textAlign = "left";
  }
  await signOff(pen, false);
}

/** Up: the number is the whole card, set so large it runs off the edge. */
async function drawWin(pen: Pen, holding: Holding, who: string, result: HoldingResult) {
  const { ctx } = pen;
  fill(pen, "--ink-950");
  const image = await picture(holding.mediaUrl);
  if (image) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(1_010, 170, 250, 0, Math.PI * 2);
    ctx.clip();
    cover(ctx, image, { x: 760, y: -80, w: 500, h: 500 });
    ctx.restore();
  }
  const figure = moneyText(result.total, await solPrice(), true);
  const size = fitLine(pen, figure, 400, 1_210, 120);
  ctx.fillStyle = pen.color("--acid");
  ctx.fillText(figure, 40, 500);
  ctx.fillStyle = pen.color("--paper");
  pen.font(44);
  ctx.fillText(`on $${holding.symbol}`, 64, 500 - size * 0.82);
  ctx.textAlign = "right";
  small(
    pen,
    result.value === null || result.value === 0n
      ? `${who}, sold`
      : `${who}, part of it still on paper`,
    1_136,
    622,
    "--paper",
  );
  ctx.textAlign = "left";
  await signOff(pen, false);
}

const RECEIPT_NOTES = [
  "No refunds on conviction.",
  "Thank you for your liquidity.",
  "Please keep this for your tax advisor.",
  "Goods were funny when sold.",
] as const;

/** Down: a till receipt. The till is polite about it. */
async function drawLoss(pen: Pen, holding: Holding, who: string, result: HoldingResult) {
  const { ctx } = pen;
  const price = await solPrice();
  fill(pen, "--ink-950");
  const image = await picture(holding.mediaUrl);
  ctx.fillStyle = pen.color("--paper");
  setText(
    pen,
    `I have paid for my time with $${holding.symbol}.`,
    { x: 64, y: 72, w: 490, h: 300 },
    68,
    36,
    1.05,
  );
  if (image) {
    const place = contain(image, { x: 64, y: 390, w: 300, h: 170 });
    ctx.save();
    clipRound(ctx, place, 18);
    ctx.filter = "grayscale(0.8)";
    ctx.drawImage(image, place.x, place.y, place.w, place.h);
    ctx.restore();
  }
  ctx.save();
  ctx.translate(890, 40);
  ctx.rotate(0.035);
  ctx.fillStyle = pen.color("--archive-paper");
  ctx.beginPath();
  ctx.moveTo(-240, 0);
  ctx.lineTo(240, 0);
  ctx.lineTo(240, 580);
  for (let i = 0; i < 24; i += 1) {
    ctx.lineTo(240 - i * 20 - 10, i % 2 === 0 ? 592 : 580);
  }
  ctx.lineTo(-240, 580);
  ctx.fill();
  ctx.fillStyle = pen.color("--ink-950");
  ctx.textAlign = "center";
  pen.font(34);
  ctx.fillText("Receipt", 0, 66);
  small(pen, `Served: ${who}`, 0, 104, "--muted-paper", 22);
  const rows: readonly (readonly [string, string])[] = [
    [`1 bag of $${holding.symbol}`, moneyText(result.cost, price)],
    ["Worth now", result.value === null ? "no price" : moneyText(result.value, price)],
    ["Banked earlier", moneyText(result.realised, price, true)],
  ];
  let y = 178;
  for (const [label, amount] of rows) {
    ctx.textAlign = "left";
    small(pen, label, -204, y, "--ink-950", 26);
    ctx.textAlign = "right";
    small(pen, amount, 204, y, "--ink-950", 26);
    y += 50;
  }
  ctx.fillRect(-204, y - 16, 408, 2);
  ctx.textAlign = "left";
  pen.font(30);
  ctx.fillText("Total", -204, y + 44);
  const total = moneyText(result.total, price, true);
  const size = fitLine(pen, total, 84, 408, 40);
  ctx.textAlign = "right";
  ctx.fillText(total, 204, y + 62 + size);
  ctx.textAlign = "center";
  const note = RECEIPT_NOTES[holding.symbol.length % RECEIPT_NOTES.length] ?? RECEIPT_NOTES[0];
  small(pen, note, 0, 536, "--muted-paper", 24);
  ctx.restore();
  await signOff(pen, false);
}

/* ---------- Public ---------- */

async function draw(pen: Pen, subject: CardSubject): Promise<void> {
  switch (subject.type) {
    case "coin":
      return drawCoin(pen, subject.coin);
    case "launch":
      return drawLaunch(pen, subject.coin);
    case "restream":
      return drawRestream(pen, subject.coin);
    case "obituary":
      return drawObituary(pen, subject.coin);
    case "king":
      return drawKing(pen, subject.coin, subject.king);
    case "survivor":
      return drawSurvivor(pen, subject.profile);
    case "pnl": {
      const result = resultOf(subject.holding);
      return result.total >= 0n
        ? drawWin(pen, subject.holding, subject.who, result)
        : drawLoss(pen, subject.holding, subject.who, result);
    }
  }
}

export async function renderCard(subject: CardSubject): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("This browser cannot draw the card.");
  }
  await document.fonts.ready;
  await draw(makePen(ctx), subject);
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("This browser cannot save the card."))),
      "image/png",
    );
  });
}

export type CardWords = { readonly text: string; readonly url: string; readonly alt: string };

/** What goes next to the picture. Plain facts, no calls to buy. */
export function cardWords(subject: CardSubject): CardWords {
  switch (subject.type) {
    case "survivor": {
      const { profile } = subject;
      const text = `I survived ${plural(profile.runsSurvived, "run")} on MEEMS.`;
      return { text, url: `${SITE}/u?id=${encodeURIComponent(profile.wallet)}`, alt: text };
    }
    case "pnl": {
      const total = formatSignedSol(resultOf(subject.holding).total);
      const text = `${total} SOL on $${subject.holding.symbol}.`;
      return {
        text,
        url: `${SITE}/coin?mint=${encodeURIComponent(subject.holding.mint)}`,
        alt: `${subject.who}: ${text}`,
      };
    }
    default: {
      const { coin } = subject;
      const lines = {
        coin: `${coin.name}, $${coin.symbol}.`,
        launch: `$${coin.symbol} is alive on MEEMS.`,
        restream: `$${coin.symbol} is back from the dead.`,
        obituary: `$${coin.symbol} is dead. It had a good run.`,
        king: `King of $${coin.symbol}.`,
      } as const;
      const text = lines[subject.type];
      return { text, url: `${SITE}/coin?mint=${encodeURIComponent(coin.mint)}`, alt: text };
    }
  }
}
