import { fail } from '../domain/types';
import { parse_state } from './backup';
import type { KeyValue, Repository } from './repository';

export const STORAGE_KEY = 'anti-boncos:state';
export const SAFETY_KEY = 'anti-boncos:safety-copy';

const writeFailed = () => fail('storage_error', 'Gagal menyimpan (storage penuh atau diblokir). Export data lu sekarang.');

/** Satu key untuk seluruh state: satu setItem = semua tersimpan atau tidak sama sekali. */
export function createLocalStorageRepo(kv: KeyValue): Repository {
  return {
    load() {
      let raw: string | null;
      try {
        raw = kv.getItem(STORAGE_KEY);
      } catch {
        return fail('storage_error', 'Browser memblokir penyimpanan lokal.');
      }
      if (raw === null) return { ok: true, state: null };
      const parsed = parse_state(raw);
      // Data rusak tidak pernah ditimpa otomatis.
      return parsed.ok ? parsed : { ...parsed, code: 'corrupt', raw };
    },
    save(state, expectedRevision) {
      try {
        const raw = kv.getItem(STORAGE_KEY);
        const current = raw === null ? 0 : (JSON.parse(raw) as { revision?: number }).revision;
        if (current !== expectedRevision) return fail('revision_conflict', 'Data diubah di tab lain. Sudah dimuat ulang, coba lagi.');
        kv.setItem(STORAGE_KEY, JSON.stringify(state));
        return { ok: true };
      } catch {
        return writeFailed();
      }
    },
    keepSafetyCopy() {
      try {
        const raw = kv.getItem(STORAGE_KEY);
        if (raw !== null) kv.setItem(SAFETY_KEY, raw);
        return { ok: true };
      } catch {
        return writeFailed();
      }
    },
    reset() {
      kv.removeItem(STORAGE_KEY);
    },
  };
}
