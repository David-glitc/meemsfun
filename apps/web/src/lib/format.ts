/** Display formatting. Amounts stay integers until the last step, which is text. */

const LAMPORT_DECIMALS = 9;

export function toBigInt(value: string | null | undefined): bigint {
  return value && /^-?\d+$/.test(value) ? BigInt(value) : 0n;
}

/** Groups the whole part and trims the fraction; truncates, never rounds up. */
export function formatUnits(amount: bigint, decimals: number, places: number): string {
  const negative = amount < 0n;
  const digits = (negative ? -amount : amount).toString().padStart(decimals + 1, "0");
  const whole = digits.slice(0, digits.length - decimals).replace(/\B(?=(\d{3})+$)/g, ",");
  const fraction =
    decimals === 0 ? "" : digits.slice(-decimals).slice(0, places).replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""}`;
}

/** Lamports as SOL. Small amounts get more places, so a fee never reads as zero. */
export function formatSol(lamports: bigint): string {
  const size = lamports < 0n ? -lamports : lamports;
  if (size >= 100_000_000_000n) {
    return formatUnits(lamports, LAMPORT_DECIMALS, 1);
  }
  if (size >= 1_000_000_000n) {
    return formatUnits(lamports, LAMPORT_DECIMALS, 2);
  }
  return formatUnits(lamports, LAMPORT_DECIMALS, size >= 10_000_000n ? 3 : 6);
}

export function formatSignedSol(lamports: bigint): string {
  return `${lamports > 0n ? "+" : ""}${formatSol(lamports)}`;
}

export function formatTokenAmount(base: bigint, decimals: number): string {
  const whole = base / 10n ** BigInt(decimals);
  if (whole >= 1_000_000_000n) {
    return `${formatUnits(whole, 9, 2)}B`;
  }
  if (whole >= 1_000_000n) {
    return `${formatUnits(whole, 6, 2)}M`;
  }
  if (whole >= 10_000n) {
    return `${formatUnits(whole, 3, 1)}K`;
  }
  return formatUnits(base, decimals, 3);
}

/** Parses what a person typed. Null when it is not a plain positive decimal. */
export function parseUnits(input: string, decimals: number): bigint | null {
  const match = /^(\d*)(?:\.(\d*))?$/.exec(input.trim());
  const whole = match?.[1] ?? "";
  const fraction = match?.[2] ?? "";
  if (!match || (!whole && !fraction) || fraction.length > decimals) {
    return null;
  }
  return BigInt(`${whole || "0"}${fraction.padEnd(decimals, "0")}`);
}

export function formatCompactUsd(amount: number): string {
  if (amount >= 1_000_000_000) {
    return `$${(amount / 1_000_000_000).toFixed(2)}B`;
  }
  if (amount >= 1_000_000) {
    return `$${(amount / 1_000_000).toFixed(2)}M`;
  }
  if (amount >= 1_000) {
    return `$${(amount / 1_000).toFixed(1)}K`;
  }
  return `$${amount.toFixed(0)}`;
}

const SUBSCRIPTS = "₀₁₂₃₄₅₆₇₈₉";

/** Tiny prices keep their significant digits: 0.0000431 reads $0.0₄431. */
export function formatPrice(priceUsd: string | null): string | null {
  const n = Number(priceUsd ?? "");
  if (!Number.isFinite(n) || n <= 0) {
    return null;
  }
  if (n >= 1) {
    return `$${n.toLocaleString("en-US", { maximumFractionDigits: 3 })}`;
  }
  if (n >= 0.001) {
    return `$${n.toPrecision(3)}`;
  }
  const [digits = "", exponent = "0"] = n.toExponential(2).split("e-");
  const zeros = Number(exponent) - 1;
  const small = [...zeros.toString()].map((d) => SUBSCRIPTS[Number(d)] ?? "").join("");
  return `$0.0${small}${digits.replace(".", "")}`;
}

export function formatPct(value: number): string {
  const size = Math.abs(value);
  const sign = value > 0 ? "+" : value < 0 ? "-" : "";
  return `${sign}${size.toFixed(size >= 100 ? 0 : 1)}%`;
}

export function formatBps(bps: number): string {
  return `${(bps / 100).toFixed(bps % 100 === 0 ? 0 : 1)}%`;
}

export function shortAddress(address: string): string {
  return address.length > 10 ? `${address.slice(0, 4)}…${address.slice(-4)}` : address;
}

export function personName(person: {
  readonly wallet: string;
  readonly handle: string | null;
}): string {
  return person.handle ? `@${person.handle}` : shortAddress(person.wallet);
}

/** The API may send seconds or milliseconds; everything past here is seconds. */
export function toSeconds(at: number): number {
  return Math.floor(at > 100_000_000_000 ? at / 1_000 : at);
}

/** A clock for the time left: 03:12, 2h 41m, 5d 3h. */
export function formatRemaining(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 3_600) {
    return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  }
  if (s < 86_400) {
    return `${Math.floor(s / 3_600)}h ${String(Math.floor((s % 3_600) / 60)).padStart(2, "0")}m`;
  }
  return `${Math.floor(s / 86_400)}d ${Math.floor((s % 86_400) / 3_600)}h`;
}

/** A length of time, short enough to set large: 58s, 41m 10s, 6h 12m, 5d 3h. */
export function formatHeld(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) {
    return `${s}s`;
  }
  if (s < 3_600) {
    return `${Math.floor(s / 60)}m ${s % 60}s`;
  }
  if (s < 86_400) {
    return `${Math.floor(s / 3_600)}h ${Math.floor((s % 3_600) / 60)}m`;
  }
  return `${Math.floor(s / 86_400)}d ${Math.floor((s % 86_400) / 3_600)}h`;
}

const UTC = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});

export function formatUtc(seconds: number): string {
  return `${UTC.format(new Date(seconds * 1_000))} UTC`;
}

/** How long ago a coin was made, short enough for a card: 12m, 3h, 5d, 4mo, 2y. */
export function formatAge(createdAt: number, now: number | null): string | null {
  if (createdAt <= 0 || now === null) {
    return null;
  }
  const minutes = Math.max(1, Math.floor((now - toSeconds(createdAt)) / 60));
  const days = Math.floor(minutes / 1_440);
  if (minutes < 60) {
    return `${minutes}m`;
  }
  if (days < 1) {
    return `${Math.floor(minutes / 60)}h`;
  }
  return days < 60
    ? `${days}d`
    : days < 730
      ? `${Math.floor(days / 30)}mo`
      : `${Math.floor(days / 365)}y`;
}

export function formatAgo(at: number, now: number | null): string {
  const then = toSeconds(at);
  if (now === null) {
    return formatUtc(then);
  }
  const s = Math.max(0, now - then);
  if (s < 60) {
    return "just now";
  }
  if (s < 3_600) {
    return `${Math.floor(s / 60)}m ago`;
  }
  if (s < 86_400) {
    return `${Math.floor(s / 3_600)}h ago`;
  }
  return `${Math.floor(s / 86_400)}d ago`;
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;
}
