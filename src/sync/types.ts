import type { AppState, Failure } from '../domain/types';

export interface CloudRow {
  revision: number;
  /** Tidak dipercaya: selalu lewat parse_state sebelum dipakai. */
  state: unknown;
}

export type CloudResult<T> = { ok: true; value: T } | { ok: false; kind: 'network' | 'denied' | 'error'; message: string };

/** Satu baris per user; isolasi antar user dijaga RLS di server, bukan di sini. */
export interface CloudApi {
  fetch(): Promise<CloudResult<CloudRow | null>>;
  /** 'conflict' = baris sudah ada (perangkat lain sudah upload lebih dulu). */
  insert(state: AppState): Promise<CloudResult<'ok' | 'conflict'>>;
  /** Compare-and-swap: hanya menimpa kalau revision di cloud masih `expected`. */
  update(state: AppState, expected: number): Promise<CloudResult<'ok' | 'conflict'>>;
}

export interface LocalPort {
  get(): AppState;
  /** Ganti state lokal apa adanya (revision boleh lebih rendah), tanpa melewati service tulis. */
  adopt(state: AppState): { ok: true } | Failure;
  keepSafetyCopy(): { ok: true } | Failure;
}

export type SyncStatus = 'idle' | 'checking' | 'synced' | 'pending' | 'syncing' | 'offline' | 'error' | 'choice';

export interface DataSummary {
  revision: number;
  transactions: number;
}

export type SyncChoice =
  | { mode: 'upload'; local: DataSummary }
  | { mode: 'pick'; conflict: boolean; local: DataSummary; cloud: DataSummary };

export interface SyncSnapshot {
  status: SyncStatus;
  choice: SyncChoice | null;
  /** Penjelasan error / offline. */
  message: string;
  /** Kejadian yang perlu diberi tahu ke user sekali (mis. data diganti dari perangkat lain). */
  notice: { id: number; text: string } | null;
}
