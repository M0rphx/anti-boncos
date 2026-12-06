import { toLocalDate, toLocalISO } from '../domain/period';
import type { Ctx } from '../domain/types';

/** randomUUID hanya ada di secure context; getRandomValues tetap ada lewat HTTP LAN. */
export function newId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function make_ctx(date = new Date()): Ctx {
  return { today: toLocalDate(date), now: toLocalISO(date), newId };
}
