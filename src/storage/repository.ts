import type { AppState, Failure } from '../domain/types';

export interface KeyValue {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type LoadResult = { ok: true; state: AppState | null } | (Failure & { raw?: string });

export interface Repository {
  load(): LoadResult;
  /** Gagal dengan revision_conflict jika tab lain sudah menulis lebih dulu. */
  save(state: AppState, expectedRevision: number): { ok: true } | Failure;
  /** Salin data mentah sebelum operasi yang menimpa semuanya. */
  keepSafetyCopy(): { ok: true } | Failure;
  reset(): void;
}
