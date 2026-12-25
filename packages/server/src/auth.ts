import { createHmac, scryptSync, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import type { FastifyRequest } from 'fastify';

export const SESSION_COOKIE = 'evdnt_session';
export const SESSION_SECONDS = 30 * 24 * 3600;
export const MIN_PASSWORD_LENGTH = 12;

/** Signs sessions with a key made from the password, so a new password ends every session. */
export class Sessions {
  readonly #key: Buffer;
  readonly #password: string;

  constructor(password: string) {
    // Slow on purpose: a stolen cookie must not be a fast way to guess the password.
    this.#key = scryptSync(password, 'evdnt session key', 32);
    this.#password = this.#sign(`password ${password}`);
  }

  create(): string {
    const expires = String(Date.now() + SESSION_SECONDS * 1000);
    return `${expires}.${this.#sign(expires)}`;
  }

  isValid(cookie: string | undefined): boolean {
    const [expires = '', signature = '', ...rest] = (cookie ?? '').split('.');
    if (rest.length > 0 || !/^\d{1,15}$/.test(expires)) return false;
    return isSame(signature, this.#sign(expires)) && Number(expires) > Date.now();
  }

  isPassword(value: string): boolean {
    return isSame(this.#sign(`password ${value.trim()}`), this.#password);
  }

  #sign(text: string): string {
    return createHmac('sha256', this.#key).update(text).digest('base64url');
  }
}

function isSame(a: string, b: string): boolean {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
}

const MAX_TRIES = 5;
const BLOCK_MS = 15 * 60_000;
/** Enough for any real use; keeps an attack from many addresses from filling the memory. */
const MAX_ADDRESSES = 50_000;

/** Counts wrong passwords per address, so guessing blocks only the one who guesses. */
export class LoginGuard {
  readonly #tries = new Map<string, { count: number; until: number }>();

  /** Seconds until this address may try again, or 0. */
  blockedFor(address: string): number {
    const entry = this.#current(address);
    return entry && entry.count >= MAX_TRIES ? Math.ceil((entry.until - Date.now()) / 1000) : 0;
  }

  /** Returns how many tries are left. */
  addFailure(address: string): number {
    const count = (this.#current(address)?.count ?? 0) + 1;
    // Set again, so that the map stays in order of the last try.
    this.#tries.delete(address);
    this.#tries.set(address, { count, until: Date.now() + BLOCK_MS });
    for (const [key, { until }] of this.#tries) {
      if (until > Date.now() && this.#tries.size <= MAX_ADDRESSES) break;
      this.#tries.delete(key);
    }
    return Math.max(0, MAX_TRIES - count);
  }

  clear(address: string): void {
    this.#tries.delete(address);
  }

  #current(address: string) {
    const entry = this.#tries.get(address);
    return entry && entry.until > Date.now() ? entry : undefined;
  }
}

/**
 * The header in which the hosting proxy puts the visitor's address, if there is one. It has to be a
 * header that the proxy always replaces. X-Forwarded-For is never used: a visitor can send one, and
 * how many proxies add to it is not fixed.
 */
export function findIpHeader(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const custom = env.EVDNT_IP_HEADER?.trim().toLowerCase();
  if (custom) return custom;
  if (env.RAILWAY_ENVIRONMENT_ID || env.RAILWAY_ENVIRONMENT_NAME) return 'x-real-ip';
  if (env.FLY_APP_NAME) return 'fly-client-ip';
  return undefined;
}

/** The address to count tries for: the connection's own, unless a trusted header is set. */
export function visitorAddress(request: FastifyRequest, ipHeader: string | undefined): string {
  const value = ipHeader ? request.headers[ipHeader] : undefined;
  // Two headers of one name arrive joined with a comma, which is not an address.
  const given = typeof value === 'string' && isIP(value.trim()) ? value.trim() : undefined;
  const address = (given ?? request.socket.remoteAddress ?? 'unknown').toLowerCase();
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(address)?.[1];
  if (v4) return v4;
  return isIP(address) === 6 ? network(address) : address;
}

/** One home or phone has a whole /64 of IPv6 addresses, so all of them count as one. */
function network(address: string): string {
  const [head = '', tail] = address.replace(/%.*$/, '').split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const zeros = tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length);
  const groups = [...left, ...Array<string>(zeros).fill('0'), ...right];
  return groups.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, '')).join(':');
}
