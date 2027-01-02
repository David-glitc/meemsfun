import { describe, expect, test } from "bun:test";
import { addBigIntMethods } from "./buffer-bigint.ts";

/** Stands in for a Buffer without the 64-bit methods. */
class OldBuffer extends Uint8Array {}
addBigIntMethods(OldBuffer.prototype);

const call = (target: object, name: string, ...args: readonly unknown[]): unknown => {
  const method: unknown = Reflect.get(target, name);
  if (typeof method !== "function") {
    throw new Error(`${name} is missing`);
  }
  return Reflect.apply(method, target, args);
};

describe("addBigIntMethods", () => {
  test("writes and reads exactly as Node does", () => {
    const old = new OldBuffer(16);
    const node = Buffer.alloc(16);
    for (const [name, value, offset] of [
      ["writeBigUInt64LE", 18_446_744_073_709_551_615n, 0],
      ["writeBigInt64LE", -5n, 8],
    ] as const) {
      expect(call(old, name, value, offset)).toBe(offset + 8);
      node[name](value, offset);
    }
    expect([...old]).toEqual([...node]);
    expect(call(old, "readBigUInt64LE", 0)).toBe(18_446_744_073_709_551_615n);
    expect(call(old, "readBigInt64LE", 8)).toBe(-5n);
  });

  test("refuses an amount that does not fit instead of wrapping it", () => {
    expect(() => call(new OldBuffer(8), "writeBigUInt64LE", -1n)).toThrow(RangeError);
    expect(() => call(new OldBuffer(8), "writeBigUInt64LE", 1n << 64n)).toThrow(RangeError);
  });
});
