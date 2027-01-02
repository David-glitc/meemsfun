/**
 * Next's browser stand-in for Buffer is version 5, which has no 64-bit integer methods. The
 * transfer-hook code needs them, so selling a hooked coin threw "writeBigUInt64LE is not a
 * function". This adds the missing ones. Remove it once Next ships Buffer 6.
 */
import { Buffer as ImportedBuffer } from "buffer";

const LIMIT = 1n << 64n;
const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** DataView wraps a value that does not fit, which for an amount of money must be an error. */
function inRange(value: bigint, low: bigint, high: bigint): bigint {
  if (value < low || value >= high) {
    throw new RangeError("The number does not fit in 64 bits");
  }
  return value;
}

const METHODS = {
  writeBigUInt64LE(this: Uint8Array, value: bigint, offset = 0): number {
    view(this).setBigUint64(offset, inRange(value, 0n, LIMIT), true);
    return offset + 8;
  },
  writeBigInt64LE(this: Uint8Array, value: bigint, offset = 0): number {
    view(this).setBigInt64(offset, inRange(value, -(LIMIT / 2n), LIMIT / 2n), true);
    return offset + 8;
  },
  readBigUInt64LE(this: Uint8Array, offset = 0): bigint {
    return view(this).getBigUint64(offset, true);
  },
  readBigInt64LE(this: Uint8Array, offset = 0): bigint {
    return view(this).getBigInt64(offset, true);
  },
};

export function addBigIntMethods(prototype: object): void {
  for (const [name, value] of Object.entries(METHODS)) {
    if (!(name in prototype)) {
      Object.defineProperty(prototype, name, { value, writable: true, configurable: true });
    }
  }
}

// The injected global and an imported "buffer" can be two copies.
addBigIntMethods(Buffer.prototype);
addBigIntMethods(ImportedBuffer.prototype);
