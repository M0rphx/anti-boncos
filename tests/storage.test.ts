import { describe, expect, it, vi } from 'vitest';
import { export_data, parse_state } from '../src/storage/backup';
import { createLocalStorageRepo, SAFETY_KEY, STORAGE_KEY } from '../src/storage/localStorageRepo';
import { update_period_thp } from '../src/services/transactions';
import { apply_operation } from '../src/store/apply';
import { add, deposit, expense, freshState, memoryKv } from './helpers';

function populated() {
  let state = freshState();
  state = add(state, '2026-12-04', expense('kopi', 5000, '2026-12-04'), deposit(state, 'Beli Hape', 100_000, '2026-12-04'));
  return state;
}

describe('storage dan backup', () => {
  it('export lalu import menghasilkan state identik', () => {
    const state = populated();
    expect(parse_state(export_data(state))).toEqual({ ok: true, state });
  });

  it('import menolak data rusak atau tidak konsisten', () => {
    const state = populated();
    expect(parse_state('bukan json')).toMatchObject({ ok: false });
    expect(parse_state(JSON.stringify({ ...state, schema_version: 9 }))).toMatchObject({ ok: false });
    expect(parse_state(JSON.stringify({ ...state, savings_ledger: [] }))).toMatchObject({ ok: false });
    expect(parse_state(JSON.stringify({ ...state, transactions: [{ ...state.transactions[0], amount: 1.5 }] }))).toMatchObject({ ok: false });
    expect(parse_state('x'.repeat(5_000_001))).toMatchObject({ ok: false, code: 'too_large' });
  });

  it('data rusak tidak ditimpa', () => {
    const kv = memoryKv();
    kv.map.set(STORAGE_KEY, '{rusak');
    const repo = createLocalStorageRepo(kv);
    expect(repo.load()).toMatchObject({ ok: false, code: 'corrupt', raw: '{rusak' });
    expect(repo.save(populated(), 0)).toMatchObject({ ok: false });
    expect(kv.map.get(STORAGE_KEY)).toBe('{rusak');
    repo.keepSafetyCopy();
    expect(kv.map.get(SAFETY_KEY)).toBe('{rusak');
  });

  it('konflik antar-tab terdeteksi lewat revision', () => {
    const kv = memoryKv();
    const repo = createLocalStorageRepo(kv);
    const base = freshState();
    expect(repo.save(base, 0)).toEqual({ ok: true });
    const tabA = apply_operation(repo, base, (s) => update_period_thp(s, 7_000_000));
    expect(tabA).toMatchObject({ ok: true, state: { revision: 1 } });
    expect(apply_operation(repo, base, (s) => update_period_thp(s, 8_000_000))).toMatchObject({ ok: false, code: 'revision_conflict' });
  });
});

describe('store: jalur tulis yang dipakai UI', () => {
  async function loadStore(kv = memoryKv()) {
    vi.resetModules();
    vi.stubGlobal('window', { localStorage: kv, addEventListener: () => {} });
    const { useStore } = await import('../src/store');
    return { useStore, kv };
  }

  it('import mengganti data, menyimpan salinan lama, dan export-nya identik', async () => {
    const source = populated();
    const { useStore, kv } = await loadStore();
    kv.map.set(STORAGE_KEY, JSON.stringify(freshState()));
    useStore.getState().reload();
    const old = kv.map.get(STORAGE_KEY);
    expect(useStore.getState().importData(export_data(source))).toEqual({ ok: true });
    expect(kv.map.get(SAFETY_KEY)).toBe(old);
    const roundTrip = JSON.parse(export_data(useStore.getState().data));
    expect({ ...roundTrip, revision: source.revision }).toEqual(source);
  });

  it('Undo mengembalikan keadaan sebelumnya, revision tetap naik', async () => {
    const { useStore } = await loadStore();
    expect(useStore.getState().importData(export_data(populated())).ok).toBe(true);
    const before = useStore.getState().data;
    useStore.getState().run((s) => update_period_thp(s, 9_000_000), { success: 'ok', undoable: true });
    useStore.getState().undo();
    const after = useStore.getState().data;
    expect(after.periods).toEqual(before.periods);
    expect(after.revision).toBe(before.revision + 2);
  });

  it('import gagal tidak menyentuh data', async () => {
    const { useStore, kv } = await loadStore();
    useStore.getState().importData(export_data(populated()));
    const stored = kv.map.get(STORAGE_KEY);
    expect(useStore.getState().importData('{"schema_version":1}').ok).toBe(false);
    expect(kv.map.get(STORAGE_KEY)).toBe(stored);
  });
});
