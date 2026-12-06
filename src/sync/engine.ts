import { empty_state } from '../services/transactions';
import { parse_state } from '../storage/backup';
import type { KeyValue } from '../storage/repository';
import type { AppState } from '../domain/types';
import type { CloudApi, CloudRow, DataSummary, LocalPort, SyncChoice, SyncSnapshot, SyncStatus } from './types';

export const SYNC_META_KEY = 'anti-boncos:sync';
const DEBOUNCE_MS = 700;

interface Meta {
  user_id: string;
  /** Revision di cloud yang terakhir diketahui cocok dengan perangkat ini. 0 = belum ada baris. */
  synced: number;
}

const hasData = (s: AppState) => s.revision > 0 || s.periods.length > 0 || s.transactions.length > 0;
const summarize = (s: AppState): DataSummary => ({ revision: s.revision, transactions: s.transactions.length });

/**
 * Sinkronisasi satu user. Prinsip:
 * - LocalStorage tetap sumber utama (cache offline); cloud hanya menyalin.
 * - Menulis ke cloud selalu compare-and-swap terhadap revision terakhir yang diketahui.
 * - Dua versi berbeda tidak pernah digabung atau ditimpa otomatis: user yang memilih.
 */
export function createSyncEngine(deps: { api: CloudApi; kv: KeyValue; local: LocalPort; debounceMs?: number }) {
  const { api, kv, local } = deps;
  let userId: string | null = null;
  let reconciled = false;
  let busy = false;
  let adopting = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cloudCopy: { row: CloudRow; state: AppState } | null = null;
  let noticeId = 0;
  let snap: SyncSnapshot = { status: 'idle', choice: null, message: '', notice: null };
  const listeners = new Set<() => void>();

  const set = (status: SyncStatus, extra: Partial<SyncSnapshot> = {}) => {
    snap = { ...snap, status, choice: null, message: '', ...extra };
    listeners.forEach((l) => l());
  };
  const notice = (text: string) => ({ notice: { id: ++noticeId, text } });

  const readMeta = (): Meta | null => {
    try {
      const raw = kv.getItem(SYNC_META_KEY);
      const m = raw ? (JSON.parse(raw) as Partial<Meta>) : null;
      return m && typeof m.user_id === 'string' && Number.isInteger(m.synced) && m.synced! >= 0 ? (m as Meta) : null;
    } catch {
      return null;
    }
  };
  const writeMeta = (synced: number) => {
    try {
      kv.setItem(SYNC_META_KEY, JSON.stringify({ user_id: userId, synced }));
    } catch {
      /* tanpa meta, sync berikutnya jatuh ke pilihan manual: aman */
    }
  };

  const failure = (r: { kind: string; message: string }) => set(r.kind === 'network' ? 'offline' : 'error', { message: r.message });

  function adopt(state: AppState): boolean {
    adopting = true;
    try {
      const result = local.adopt(state);
      if (!result.ok) set('error', { message: result.message });
      return result.ok;
    } finally {
      adopting = false;
    }
  }

  async function reconcile(): Promise<void> {
    if (!userId) return;
    set('checking');
    const fetched = await api.fetch();
    if (!fetched.ok) return failure(fetched);

    let cloud: { row: CloudRow; state: AppState } | null = null;
    if (fetched.value) {
      const parsed = parse_state(JSON.stringify(fetched.value.state));
      if (!parsed.ok) return set('error', { message: 'Data di cloud tidak bisa dibaca. Tidak ada yang ditimpa.' });
      cloud = { row: fetched.value, state: parsed.state };
    }
    cloudCopy = cloud;
    reconciled = true;

    const current = local.get();
    const meta = readMeta();
    const foreign = meta !== null && meta.user_id !== userId;
    const mine = meta !== null && !foreign ? meta : null;

    if (!cloud) {
      if (foreign && hasData(current)) {
        // Data milik akun lain: jangan pernah diunggah ke akun ini.
        local.keepSafetyCopy();
        if (!adopt(empty_state())) return;
        writeMeta(0);
        return set('synced', notice('Data akun sebelumnya di browser ini dipindah ke cadangan lokal.'));
      }
      if (hasData(current)) return set('choice', { choice: { mode: 'upload', local: summarize(current) } });
      writeMeta(0);
      return set('synced');
    }

    const same = JSON.stringify(cloud.state) === JSON.stringify(current);
    if (same) {
      writeMeta(cloud.row.revision);
      return set('synced');
    }
    if (!hasData(current) || foreign) {
      if (foreign && hasData(current)) local.keepSafetyCopy();
      if (!adopt(cloud.state)) return;
      writeMeta(cloud.row.revision);
      return set('synced', foreign && hasData(current) ? notice('Data akun sebelumnya di browser ini dipindah ke cadangan lokal.') : {});
    }
    if (mine && mine.synced === cloud.row.revision) {
      if (current.revision > mine.synced) return void (await pushNow());
      return set('synced');
    }
    if (mine && current.revision <= mine.synced) {
      // Perangkat lain lebih baru, dan di sini tidak ada perubahan yang belum terkirim.
      if (!adopt(cloud.state)) return;
      writeMeta(cloud.row.revision);
      return set('synced', notice('Data diperbarui dari perangkat lain.'));
    }
    const choice: SyncChoice = { mode: 'pick', conflict: mine !== null, local: summarize(current), cloud: summarize(cloud.state) };
    set('choice', { choice });
  }

  async function pushNow(): Promise<void> {
    if (!userId || busy) return;
    busy = true;
    try {
      for (;;) {
        const meta = readMeta();
        if (!meta || meta.user_id !== userId) return;
        const current = local.get();
        if (current.revision <= meta.synced) return set('synced');
        set('syncing');
        const result = meta.synced === 0 ? await api.insert(current) : await api.update(current, meta.synced);
        if (!result.ok) return failure(result);
        if (result.value === 'conflict') {
          busy = false;
          return await reconcile();
        }
        writeMeta(current.revision);
        if (local.get().revision === current.revision) return set('synced');
      }
    } finally {
      busy = false;
    }
  }

  const gate = () => userId !== null && reconciled && snap.status !== 'choice' && snap.status !== 'checking';

  return {
    snapshot: () => snap,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    async attach(id: string) {
      if (userId === id && reconciled) return;
      userId = id;
      reconciled = false;
      await reconcile();
    },

    detach() {
      clearTimeout(timer);
      userId = null;
      reconciled = false;
      cloudCopy = null;
      set('idle');
    },

    /** Dipanggil setiap state lokal berubah. */
    notifyLocalChange() {
      if (adopting || !gate()) return;
      set('pending');
      clearTimeout(timer);
      timer = setTimeout(() => void pushNow(), deps.debounceMs ?? DEBOUNCE_MS);
    },

    /** Tombol "Sync sekarang", event online, atau tab kembali aktif. */
    async refresh() {
      if (!userId || snap.status === 'choice' || snap.status === 'checking' || snap.status === 'syncing') return;
      clearTimeout(timer);
      await (reconciled && snap.status !== 'offline' ? pushNowThenCheck() : reconcile());
    },

    async resolve(which: 'cloud' | 'local') {
      if (!userId || snap.status !== 'choice') return;
      const current = local.get();
      if (which === 'cloud') {
        if (!cloudCopy) return;
        if (hasData(current)) local.keepSafetyCopy();
        if (!adopt(cloudCopy.state)) return;
        writeMeta(cloudCopy.row.revision);
        return set('synced');
      }
      const cloudRevision = cloudCopy?.row.revision ?? 0;
      if (cloudCopy) local.keepSafetyCopy();
      if (!adopt({ ...current, revision: Math.max(current.revision, cloudRevision) + 1 })) return;
      writeMeta(cloudRevision);
      set('pending');
      await pushNow();
    },
  };

  async function pushNowThenCheck() {
    // Ada perubahan lokal: kirim dulu. Kalau bersih: tarik untuk melihat perubahan perangkat lain.
    const meta = readMeta();
    if (meta && local.get().revision > meta.synced) return pushNow();
    return reconcile();
  }
}

export type SyncEngine = ReturnType<typeof createSyncEngine>;
