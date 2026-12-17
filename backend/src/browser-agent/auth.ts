import { timingSafeEqual } from 'node:crypto';

/** Constant-time comparison of the bearer secret (unequal lengths are simply different). */
export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
