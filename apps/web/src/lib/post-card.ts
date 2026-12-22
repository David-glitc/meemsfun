/**
 * Pictures for posts that arrive as words or pictures: a card that quotes a text post in the
 * style picked, and an X photo at full size with its author's handle and picture marked on it.
 * Both are our own drawings, not screenshots of another site.
 */
import type { PostAuthor } from "@/lib/api";
import type { Meem } from "@/lib/launchpad/types";

const SIZE = 1_080;
const EDGE = 96;
const AVATAR = 132;
const MAX_TWEET_SIDE = 4_096;
const MAX_FILE_BYTES = 9_500_000;

function wrap(ctx: CanvasRenderingContext2D, words: string, width: number): readonly string[] {
  return words.split("\n").flatMap((paragraph) => {
    const lines: string[] = [];
    let line = "";
    for (const word of paragraph.trim().split(/\s+/)) {
      if (word === "") {
        continue;
      }
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > width) {
        lines.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    return [...lines, line];
  });
}

export const CARD_FONTS = [
  { id: "bold", label: "Bold", weight: 800, family: null, tracking: -0.04 },
  {
    id: "serif",
    label: "Serif",
    weight: 700,
    family: "Georgia, 'Times New Roman', serif",
    tracking: -0.02,
  },
  {
    id: "mono",
    label: "Mono",
    weight: 700,
    family: "ui-monospace, Menlo, Consolas, monospace",
    tracking: 0,
  },
  {
    id: "round",
    label: "Round",
    weight: 800,
    family: "ui-rounded, 'Arial Rounded MT Bold', system-ui",
    tracking: -0.035,
  },
  {
    id: "condensed",
    label: "Condensed",
    weight: 900,
    family: "Impact, Haettenschweiler, 'Arial Narrow Bold', 'Helvetica Neue', sans-serif",
    tracking: -0.015,
  },
] as const;

export const CARD_LAYOUTS = [
  { id: "stack", label: "Stack" },
  { id: "center", label: "Center" },
  { id: "post", label: "Post" },
  { id: "corner", label: "Corner" },
] as const;

export const CARD_BACKS = [
  {
    id: "ink",
    label: "Ink",
    stops: ["#0B0B0C", "#141417"],
    text: "#F4F4F0",
    soft: "#A3A39C",
    mark: "#B6FF00",
    texture: "hatch",
  },
  {
    id: "acid",
    label: "Acid",
    stops: ["#B6FF00", "#93D600"],
    text: "#0B0B0C",
    soft: "#35450B",
    mark: "#0B0B0C",
    texture: "grid",
  },
  {
    id: "paper",
    label: "Paper",
    stops: ["#F4F4F0", "#E9E6DA"],
    text: "#0B0B0C",
    soft: "#64645F",
    mark: "#0B0B0C",
    texture: "dots",
  },
  {
    id: "dusk",
    label: "Dusk",
    stops: ["#2B1055", "#7597DE"],
    text: "#FFFFFF",
    soft: "#D7DBF5",
    mark: "#B6FF00",
    texture: "glow",
  },
  {
    id: "ember",
    label: "Ember",
    stops: ["#FF5F6D", "#FFC371"],
    text: "#180B08",
    soft: "#4A1F12",
    mark: "#180B08",
    texture: "rays",
  },
  {
    id: "terminal",
    label: "Terminal",
    stops: ["#04110A", "#0C2A1B"],
    text: "#E6FFEE",
    soft: "#7FB990",
    mark: "#B6FF00",
    texture: "scanlines",
  },
  {
    id: "cobalt",
    label: "Cobalt",
    stops: ["#0B1E5B", "#2563EB"],
    text: "#FFFFFF",
    soft: "#B9CCFF",
    mark: "#B6FF00",
    texture: "rings",
  },
] as const;

type CardFont = (typeof CARD_FONTS)[number]["id"];
type CardBack = (typeof CARD_BACKS)[number];
type CardLayout = (typeof CARD_LAYOUTS)[number]["id"];

export type CardStyle = {
  readonly font: CardFont;
  readonly back: CardBack["id"];
  readonly layout: CardLayout;
};

export const DEFAULT_CARD: CardStyle = { font: "bold", back: "ink", layout: "stack" };

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.decoding = "async";
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

async function jpegFile(canvas: HTMLCanvasElement, name: string): Promise<File> {
  for (const quality of [0.94, 0.86, 0.76, 0.64]) {
    const blob = await toBlob(canvas, "image/jpeg", quality);
    if (blob && blob.size <= MAX_FILE_BYTES) {
      return new File([blob], name, { type: "image/jpeg" });
    }
  }
  throw new Error("That picture is too large to save. Try a smaller one.");
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function goldCheck(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.save();
  ctx.fillStyle = "#F5C542";
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#1A1400";
  ctx.lineWidth = r * 0.28;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(x - r * 0.42, y + r * 0.02);
  ctx.lineTo(x - r * 0.1, y + r * 0.34);
  ctx.lineTo(x + r * 0.46, y - r * 0.3);
  ctx.stroke();
  ctx.restore();
}

function drawAvatar(
  ctx: CanvasRenderingContext2D,
  picture: HTMLImageElement | null,
  x: number,
  y: number,
  size: number,
  label: string,
  family: string,
  fallbackFill: string,
  fallbackText: string,
  ring: boolean,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
  ctx.clip();
  if (picture) {
    const scale = Math.max(size / picture.naturalWidth, size / picture.naturalHeight);
    const width = picture.naturalWidth * scale;
    const height = picture.naturalHeight * scale;
    ctx.drawImage(picture, x + (size - width) / 2, y + (size - height) / 2, width, height);
  } else {
    ctx.fillStyle = fallbackFill;
    ctx.fillRect(x, y, size, size);
    ctx.fillStyle = fallbackText;
    ctx.font = `800 ${Math.round(size * 0.4)}px ${family}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label.slice(0, 1).toUpperCase() || "@", x + size / 2, y + size / 2 + 1);
  }
  ctx.restore();
  if (ring) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x + size / 2, y + size / 2, size / 2 - 1, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.28)";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }
}

type Fitted = {
  readonly size: number;
  readonly lines: readonly string[];
  readonly lineHeight: number;
};

type FitOptions = {
  readonly width: number;
  readonly height: number;
  readonly family: string;
  readonly weight: number;
  readonly tracking: number;
  readonly max: number;
  readonly min: number;
  readonly lineRatio: number;
};

function setType(
  ctx: CanvasRenderingContext2D,
  size: number,
  family: string,
  weight: number,
  tracking: number,
): void {
  ctx.font = `${weight} ${size}px ${family}`;
  ctx.letterSpacing = tracking === 0 ? "0px" : `${(tracking * size).toFixed(1)}px`;
}

function fitBlock(ctx: CanvasRenderingContext2D, words: string, options: FitOptions): Fitted {
  let last: Fitted = {
    size: options.min,
    lines: [words],
    lineHeight: options.min * options.lineRatio,
  };
  for (let size = options.max; size >= options.min; size -= 4) {
    setType(ctx, size, options.family, options.weight, options.tracking);
    const lines = wrap(ctx, words, options.width);
    const lineHeight = size * options.lineRatio;
    last = { size, lines, lineHeight };
    if (lines.length * lineHeight <= options.height) {
      return last;
    }
  }
  // Fit as much as fits at the smallest size, ending on an ellipsis rather than a hard cut.
  setType(ctx, last.size, options.family, options.weight, options.tracking);
  const most = Math.max(1, Math.floor(options.height / last.lineHeight));
  if (last.lines.length <= most) {
    return last;
  }
  const lines = last.lines.slice(0, most);
  let tail = lines[lines.length - 1] ?? "";
  while (tail.length > 1 && ctx.measureText(`${tail}…`).width > options.width) {
    tail = tail.slice(0, -1).trimEnd();
  }
  lines[lines.length - 1] = `${tail}…`;
  return { ...last, lines };
}

type WordBox = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly align: "left" | "center";
  readonly valign?: "top" | "center" | "bottom";
};

function drawWords(
  ctx: CanvasRenderingContext2D,
  words: string,
  box: WordBox,
  font: (typeof CARD_FONTS)[number],
  back: CardBack,
  family: string,
  max: number,
): void {
  const lineRatio = font.id === "serif" ? 1.06 : 1.08;
  const fitted = fitBlock(ctx, words, {
    width: box.width,
    height: box.height,
    family,
    weight: font.weight,
    tracking: font.tracking,
    max,
    min: 26,
    lineRatio,
  });
  const total = fitted.lines.length * fitted.lineHeight;
  const y =
    box.valign === "center"
      ? box.y + Math.max(0, (box.height - total) / 2)
      : box.valign === "bottom"
        ? box.y + Math.max(0, box.height - total)
        : box.y;
  setType(ctx, fitted.size, family, font.weight, font.tracking);
  ctx.fillStyle = back.text;
  ctx.textAlign = box.align;
  ctx.textBaseline = "top";
  const x = box.align === "center" ? box.x + box.width / 2 : box.x;
  ctx.fillText(fitted.lines[0] ?? "", x, y, box.width);
  for (let i = 1; i < fitted.lines.length; i += 1) {
    ctx.fillText(fitted.lines[i] ?? "", x, y + i * fitted.lineHeight, box.width);
  }
}

function drawRule(
  ctx: CanvasRenderingContext2D,
  back: CardBack,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  ctx.save();
  ctx.fillStyle = back.mark;
  ctx.fillRect(x, y, width, height);
  ctx.restore();
}

function drawBack(ctx: CanvasRenderingContext2D, back: CardBack): void {
  const fill = ctx.createLinearGradient(0, 0, SIZE, SIZE);
  fill.addColorStop(0, back.stops[0]);
  fill.addColorStop(1, back.stops[1]);
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, SIZE, SIZE);

  ctx.save();
  switch (back.texture) {
    case "hatch": {
      ctx.strokeStyle = "rgba(244, 244, 240, 0.055)";
      ctx.lineWidth = 2;
      for (let x = -SIZE; x < SIZE * 2; x += 22) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x - SIZE, SIZE);
        ctx.stroke();
      }
      const glow = ctx.createRadialGradient(
        SIZE * 0.78,
        SIZE * 0.2,
        0,
        SIZE * 0.78,
        SIZE * 0.2,
        SIZE * 0.62,
      );
      glow.addColorStop(0, "rgba(139, 92, 246, 0.26)");
      glow.addColorStop(1, "rgba(139, 92, 246, 0)");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, SIZE, SIZE);
      break;
    }
    case "grid": {
      ctx.strokeStyle = "rgba(11, 11, 12, 0.14)";
      ctx.lineWidth = 1.5;
      for (let x = 72; x < SIZE; x += 72) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, SIZE);
        ctx.stroke();
      }
      for (let y = 72; y < SIZE; y += 72) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(SIZE, y);
        ctx.stroke();
      }
      ctx.fillStyle = "rgba(11, 11, 12, 0.13)";
      ctx.beginPath();
      ctx.moveTo(SIZE * 0.76, 0);
      ctx.lineTo(SIZE, 0);
      ctx.lineTo(SIZE, SIZE * 0.24);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case "dots": {
      ctx.fillStyle = "rgba(11, 11, 12, 0.14)";
      for (let row = 0, y = 26; y < SIZE; row += 1, y += 34) {
        for (let x = 26 + (row % 2 === 0 ? 0 : 17); x < SIZE; x += 34) {
          ctx.beginPath();
          ctx.arc(x, y, 2.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    }
    case "glow": {
      const top = ctx.createRadialGradient(
        SIZE * 0.82,
        SIZE * 0.16,
        0,
        SIZE * 0.82,
        SIZE * 0.16,
        SIZE * 0.75,
      );
      top.addColorStop(0, "rgba(255, 255, 255, 0.36)");
      top.addColorStop(0.45, "rgba(196, 181, 253, 0.14)");
      top.addColorStop(1, "rgba(255, 255, 255, 0)");
      ctx.fillStyle = top;
      ctx.fillRect(0, 0, SIZE, SIZE);
      const bottom = ctx.createRadialGradient(
        SIZE * 0.12,
        SIZE * 0.92,
        0,
        SIZE * 0.12,
        SIZE * 0.92,
        SIZE * 0.66,
      );
      bottom.addColorStop(0, "rgba(182, 255, 0, 0.24)");
      bottom.addColorStop(1, "rgba(182, 255, 0, 0)");
      ctx.fillStyle = bottom;
      ctx.fillRect(0, 0, SIZE, SIZE);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.075)";
      ctx.lineWidth = 2;
      for (let x = -420; x < SIZE + 320; x += 188) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x + 330, SIZE);
        ctx.stroke();
      }
      break;
    }
    case "rays": {
      ctx.save();
      ctx.translate(SIZE, 0);
      for (let i = 0; i < 18; i += 2) {
        const start = (i * Math.PI) / 18;
        const end = ((i + 1) * Math.PI) / 18;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, SIZE * 1.55, start, end);
        ctx.closePath();
        ctx.fillStyle = "rgba(24, 11, 8, 0.075)";
        ctx.fill();
      }
      ctx.restore();
      ctx.fillStyle = "rgba(24, 11, 8, 0.12)";
      for (let i = 0; i < 8; i += 1) {
        for (let j = 0; j < 4; j += 1) {
          ctx.beginPath();
          ctx.arc(50 + i * 28, SIZE - 46 - j * 28, 1.6 + (i + j) * 0.34, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    }
    case "scanlines": {
      for (let y = 0; y < SIZE; y += 8) {
        ctx.fillStyle = "rgba(230, 255, 238, 0.05)";
        ctx.fillRect(0, y, SIZE, 2);
      }
      ctx.strokeStyle = "rgba(182, 255, 0, 0.14)";
      ctx.lineWidth = 2;
      for (let x = 80; x < SIZE; x += 160) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, SIZE);
        ctx.stroke();
      }
      break;
    }
    case "rings": {
      ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
      ctx.lineWidth = 2;
      for (let radius = 86; radius < 1_600; radius += 84) {
        ctx.beginPath();
        ctx.arc(SIZE * 0.84, SIZE * 0.2, radius, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = "rgba(182, 255, 0, 0.24)";
      ctx.beginPath();
      ctx.arc(SIZE * 0.84, SIZE * 0.2, 42, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
  }
  const veil = ctx.createLinearGradient(0, SIZE * 0.54, 0, SIZE);
  veil.addColorStop(0, "rgba(0, 0, 0, 0)");
  veil.addColorStop(1, "rgba(0, 0, 0, 0.2)");
  ctx.fillStyle = veil;
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.restore();
}

function drawPostHeader(
  ctx: CanvasRenderingContext2D,
  meem: Meem,
  author: PostAuthor | null,
  picture: HTMLImageElement | null,
  back: CardBack,
  family: string,
): number {
  const name = meem.authorName ?? (meem.authorHandle ? `@${meem.authorHandle}` : null);
  if (!name && !picture) {
    return 0;
  }
  const size = 112;
  const top = EDGE - 6;
  drawAvatar(ctx, picture, EDGE, top, size, name ?? "", family, back.mark, back.text, true);
  const textX = EDGE + size + 28;
  const textRoom = SIZE - EDGE - textX;
  const shown = name ?? "";
  const showCheck = Boolean(author?.verified && meem.authorName);
  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = back.text;
  ctx.font = `700 44px ${family}`;
  ctx.letterSpacing = "-1.4px";
  const checkRoom = showCheck ? 52 : 0;
  const allowed = Math.max(40, textRoom - checkRoom);
  const nameWidth = Math.min(ctx.measureText(shown).width, allowed);
  ctx.fillText(shown, textX, top + 4, allowed);
  if (showCheck) {
    goldCheck(ctx, textX + nameWidth + 22, top + 26, 17);
  }
  if (meem.authorName && meem.authorHandle) {
    ctx.font = `500 31px ${family}`;
    ctx.letterSpacing = "0px";
    ctx.fillStyle = back.soft;
    ctx.fillText(`@${meem.authorHandle}`, textX, top + 60, textRoom);
  }
  ctx.restore();
  return top + size + 26;
}

function drawFooterByline(
  ctx: CanvasRenderingContext2D,
  meem: Meem,
  author: PostAuthor | null,
  picture: HTMLImageElement | null,
  back: CardBack,
  family: string,
): void {
  const name = meem.authorName ?? (meem.authorHandle ? `@${meem.authorHandle}` : null);
  if (!name && !picture) {
    return;
  }
  const base = SIZE - EDGE;
  const room = SIZE - EDGE * 2;
  const textRoom = room - (picture ? AVATAR + 32 : 0);
  ctx.save();
  ctx.letterSpacing = "0px";
  if (name) {
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.font = `700 40px ${family}`;
    ctx.fillStyle = back.text;
    const twoLines = Boolean(meem.authorHandle && meem.authorName);
    const nameY = twoLines ? base - 48 : base;
    const checkRoom = author?.verified && meem.authorName ? 56 : 0;
    const allowed = Math.max(40, textRoom - checkRoom);
    ctx.fillText(name, EDGE, nameY, allowed);
    if (author?.verified && meem.authorName) {
      const width = Math.min(ctx.measureText(name).width, allowed);
      goldCheck(ctx, EDGE + width + 28, nameY - 14, 18);
    }
    if (twoLines && meem.authorHandle) {
      ctx.font = `500 32px ${family}`;
      ctx.fillStyle = back.soft;
      ctx.fillText(`@${meem.authorHandle}`, EDGE, base, textRoom);
    }
  }
  if (picture) {
    drawAvatar(
      ctx,
      picture,
      SIZE - EDGE - AVATAR,
      base - AVATAR + 10,
      AVATAR,
      name ?? "",
      family,
      back.mark,
      back.text,
      false,
    );
  }
  ctx.restore();
}

function drawCenteredByline(
  ctx: CanvasRenderingContext2D,
  meem: Meem,
  author: PostAuthor | null,
  picture: HTMLImageElement | null,
  back: CardBack,
  family: string,
): void {
  const name = meem.authorName ?? (meem.authorHandle ? `@${meem.authorHandle}` : null);
  if (!name && !picture) {
    return;
  }
  const avatar = 108;
  const base = SIZE - EDGE;
  const avatarY = base - avatar;
  const twoLines = Boolean(meem.authorName && meem.authorHandle);
  const shown = name ?? "";
  const showCheck = Boolean(author?.verified && meem.authorName);
  ctx.save();
  ctx.textBaseline = "top";
  ctx.textAlign = "left";
  ctx.letterSpacing = "0px";
  ctx.font = `700 38px ${family}`;
  const nameWidth = Math.min(ctx.measureText(shown).width, 760);
  const checkRoom = showCheck ? 46 : 0;
  ctx.font = `500 28px ${family}`;
  const handle = meem.authorHandle && meem.authorName ? `@${meem.authorHandle}` : "";
  const handleWidth = handle ? Math.min(ctx.measureText(handle).width, 760) : 0;
  const textWidth = Math.max(nameWidth + checkRoom, handleWidth);
  const gap = picture ? 24 : 0;
  const total = (picture ? avatar : 0) + gap + textWidth;
  const start = Math.max(EDGE, (SIZE - total) / 2);
  if (picture) {
    drawAvatar(ctx, picture, start, avatarY, avatar, shown, family, back.mark, back.text, false);
  }
  const textX = start + (picture ? avatar + gap : 0);
  const blockHeight = twoLines ? 50 + 28 : 46;
  const top = avatarY + (avatar - blockHeight) / 2;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = back.text;
  ctx.font = `700 38px ${family}`;
  ctx.letterSpacing = "-1px";
  ctx.fillText(shown, textX, top, Math.max(40, textWidth - checkRoom));
  if (showCheck) {
    goldCheck(ctx, textX + nameWidth + 20, top + 19, 15);
  }
  if (twoLines && handle) {
    ctx.font = `500 28px ${family}`;
    ctx.letterSpacing = "0px";
    ctx.fillStyle = back.soft;
    ctx.fillText(handle, textX, top + 54, textWidth);
  }
  ctx.restore();
}

/** Our own card quoting the post, in the style picked, signed with who wrote it. */
export async function drawPost(
  meem: Meem,
  style: CardStyle = DEFAULT_CARD,
  author: PostAuthor | null = null,
): Promise<File> {
  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx || !meem.text) {
    throw new Error("Add a screenshot of the post instead.");
  }
  await document.fonts.ready;
  const font = CARD_FONTS.find(({ id }) => id === style.font) ?? CARD_FONTS[0];
  const back = CARD_BACKS.find(({ id }) => id === style.back) ?? CARD_BACKS[0];
  const layout = CARD_LAYOUTS.find(({ id }) => id === style.layout) ?? CARD_LAYOUTS[0];
  const family = font.family ?? getComputedStyle(document.body).fontFamily;
  const picture = author?.avatarUrl ? await loadImage(author.avatarUrl) : null;

  drawBack(ctx, back);
  const room = SIZE - EDGE * 2;
  const words = meem.text;
  const hasByline = Boolean(meem.authorName ?? meem.authorHandle ?? picture);

  if (layout.id === "center") {
    drawRule(ctx, back, SIZE / 2 - 36, EDGE + 18, 72, 12);
    drawWords(
      ctx,
      words,
      {
        x: EDGE + 24,
        y: 224,
        width: room - 48,
        height: 596,
        align: "center",
        valign: "center",
      },
      font,
      back,
      family,
      112,
    );
    if (hasByline) {
      drawCenteredByline(ctx, meem, author, picture, back, family);
    }
  } else if (layout.id === "post") {
    const headerBottom = drawPostHeader(ctx, meem, author, picture, back, family);
    const top = headerBottom > 0 ? headerBottom + 18 : EDGE;
    drawWords(
      ctx,
      words,
      {
        x: EDGE,
        y: top,
        width: room,
        height: SIZE - EDGE - 22 - top,
        align: "left",
      },
      font,
      back,
      family,
      102,
    );
    drawRule(ctx, back, EDGE, SIZE - EDGE - 6, 58, 6);
  } else if (layout.id === "corner") {
    ctx.save();
    ctx.fillStyle = back.mark;
    ctx.font = "900 320px Georgia, 'Times New Roman', serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText("“", EDGE - 16, EDGE - 96);
    ctx.restore();
    drawWords(
      ctx,
      words,
      {
        x: EDGE,
        y: 320,
        width: room,
        height: 514,
        align: "left",
        valign: "bottom",
      },
      font,
      back,
      family,
      116,
    );
    if (hasByline) {
      drawFooterByline(ctx, meem, author, picture, back, family);
    }
  } else {
    drawRule(ctx, back, EDGE, EDGE, 72, 14);
    drawWords(
      ctx,
      words,
      {
        x: EDGE,
        y: 208,
        width: room,
        height: 642,
        align: "left",
      },
      font,
      back,
      family,
      126,
    );
    if (hasByline) {
      drawFooterByline(ctx, meem, author, picture, back, family);
    }
  }

  return jpegFile(canvas, "post.jpg");
}

/** Marks the author's handle and picture in the bottom-right corner of an X picture. */
function drawTweetMark(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  handle: string,
  authorName: string | null,
  avatar: HTMLImageElement | null,
): void {
  const unit = Math.max(0.4, Math.min(4.5, Math.min(width, height) / 1_080));
  const family = getComputedStyle(document.body).fontFamily;
  const handleText = `@${handle}`;
  const fontSize = 34 * unit;
  const avatarSize = 66 * unit;
  const pillHeight = 88 * unit;
  const padLeft = 11 * unit;
  const gap = 16 * unit;
  const rightPad = 26 * unit;
  ctx.save();
  ctx.font = `700 ${fontSize}px ${family}`;
  ctx.letterSpacing = `${(-fontSize * 0.02).toFixed(1)}px`;
  const measured = ctx.measureText(handleText).width;
  const textWidth = Math.min(measured, width * 0.52);
  const pillWidth = padLeft + avatarSize + gap + textWidth + rightPad;
  const margin = Math.max(12, 34 * unit);
  const x = Math.max(8, width - margin - pillWidth);
  const y = Math.max(8, height - margin - pillHeight);

  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.45)";
  ctx.shadowBlur = 18 * unit;
  ctx.shadowOffsetY = 6 * unit;
  roundRect(ctx, x, y, pillWidth, pillHeight, pillHeight / 2);
  ctx.fillStyle = "rgba(9, 9, 11, 0.84)";
  ctx.fill();
  ctx.restore();

  roundRect(ctx, x, y, pillWidth, pillHeight, pillHeight / 2);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.24)";
  ctx.lineWidth = Math.max(1, 2 * unit);
  ctx.stroke();

  const avatarX = x + padLeft;
  const avatarY = y + (pillHeight - avatarSize) / 2;
  ctx.save();
  ctx.beginPath();
  ctx.arc(avatarX + avatarSize / 2, avatarY + avatarSize / 2, avatarSize / 2, 0, Math.PI * 2);
  ctx.clip();
  if (avatar) {
    const scale = Math.max(avatarSize / avatar.naturalWidth, avatarSize / avatar.naturalHeight);
    const drawWidth = avatar.naturalWidth * scale;
    const drawHeight = avatar.naturalHeight * scale;
    ctx.drawImage(
      avatar,
      avatarX + (avatarSize - drawWidth) / 2,
      avatarY + (avatarSize - drawHeight) / 2,
      drawWidth,
      drawHeight,
    );
  } else {
    ctx.fillStyle = "#B6FF00";
    ctx.fillRect(avatarX, avatarY, avatarSize, avatarSize);
    ctx.fillStyle = "#0B0B0C";
    ctx.font = `800 ${Math.round(avatarSize * 0.44)}px ${family}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(
      (authorName ?? handle).slice(0, 1).toUpperCase(),
      avatarX + avatarSize / 2,
      avatarY + avatarSize / 2 + 1 * unit,
    );
  }
  ctx.restore();

  ctx.beginPath();
  ctx.arc(avatarX + avatarSize / 2, avatarY + avatarSize / 2, avatarSize / 2 - 1, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.9)";
  ctx.lineWidth = Math.max(1.5, 2.5 * unit);
  ctx.stroke();

  const textX = avatarX + avatarSize + gap;
  ctx.font = `700 ${fontSize}px ${family}`;
  ctx.letterSpacing = `${(-fontSize * 0.02).toFixed(1)}px`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#F4F4F0";
  ctx.fillText(handleText, textX, y + pillHeight / 2 + 1 * unit, textWidth);

  ctx.beginPath();
  ctx.arc(textX + textWidth + 11 * unit, y + pillHeight / 2, 4 * unit, 0, Math.PI * 2);
  ctx.fillStyle = "#B6FF00";
  ctx.fill();
  ctx.restore();
}

/**
 * An X post's photo at full size, with the author's avatar and handle baked into the bottom right,
 * so the mark travels with the token rather than depending on the page that displays it.
 */
export async function drawTweetImage(meem: Meem, author: PostAuthor | null): Promise<File> {
  if (!meem.mediaUrl || !meem.authorHandle) {
    throw new Error("That post has no picture to mark.");
  }
  await document.fonts.ready;
  const picture = await loadImage(meem.mediaUrl);
  if (!picture || picture.naturalWidth <= 0 || picture.naturalHeight <= 0) {
    throw new Error("That picture did not load.");
  }
  const avatar = author?.avatarUrl ? await loadImage(author.avatarUrl) : null;
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, MAX_TWEET_SIDE / Math.max(picture.naturalWidth, picture.naturalHeight));
  let nextScale = scale;
  for (let pass = 0; pass < 4; pass += 1) {
    const width = Math.max(1, Math.round(picture.naturalWidth * nextScale));
    const height = Math.max(1, Math.round(picture.naturalHeight * nextScale));
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("That picture did not open.");
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.fillStyle = "#0B0B0C";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(picture, 0, 0, width, height);
    drawTweetMark(ctx, width, height, meem.authorHandle, meem.authorName, avatar);
    for (const quality of [0.94, 0.86, 0.77, 0.65]) {
      const blob = await toBlob(canvas, "image/jpeg", quality);
      if (blob && blob.size <= MAX_FILE_BYTES) {
        return new File([blob], `${meem.authorHandle}-meem.jpg`, { type: "image/jpeg" });
      }
    }
    nextScale *= 0.82;
    if (nextScale < 0.2) {
      break;
    }
  }
  throw new Error("That picture is too large to mark. Try a smaller one.");
}
