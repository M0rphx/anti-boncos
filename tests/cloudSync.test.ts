import { describe, expect, it } from 'vitest';
import { expense, add, freshState as baseState, memoryKv } from './helpers';
import { createSyncEngine, SYNC_META_KEY } from '../src/sync/engine';
import type { CloudApi, CloudResult, CloudRow, LocalPort } from '../src/sync/types';
import { empty_state } from '../src/services/transactions';
import type { AppState } from '../src/domain/types';

/** Seperti state nyata: sudah melewati apply_operation, jadi revision >= 1. */
const freshState = (): AppState => ({ ...baseState(), revision: 1 });

const ok = <T,>(value: T): CloudResult<T> => ({ ok: true, value });

/** Server palsu dengan semantik yang sama dengan RLS + trigger di supabase/schema.sql. */
function fakeServer() {
  const rows = new Map<string, CloudRow>();
  const calls = { fetch: 0, insert: 0, update: 0 };
  let offline = false;
  const api = (user: string): CloudApi => ({
    async fetch() {
      calls.fetch++;
      return offline ? { ok: false, kind: 'network', message: 'offline' } : ok(rows.get(user) ?? null);
    },
    async insert(state) {
      calls.insert++;
      if (offline) return { ok: false, kind: 'network', message: 'offline' };
      if (rows.has(user)) return ok('conflict');
      rows.set(user, { revision: state.revision, state: JSON.parse(JSON.stringify(state)) });
      return ok('ok');
    },
    async update(state, expected) {
      calls.update++;
      if (offline) return { ok: false, kind: 'network', message: 'offline' };
      const row = rows.get(user);
      if (!row || row.revision !== expected) return ok('conflict');
      if (state.revision <= row.revision) throw new Error('trigger: revision harus naik');
      rows.set(user, { revision: state.revision, state: JSON.parse(JSON.stringify(state)) });
      return ok('ok');
    },
  });
  return { rows, calls, api, setOffline: (v: boolean) => void (offline = v) };
}

/** Satu "perangkat": LocalStorage sendiri + state lokal. */
function device(server: ReturnType<typeof fakeServer>, user: string, initial: AppState = empty_state(), kv = memoryKv()) {
  let state = initial;
  let safety = 0;
  const local: LocalPort = {
    get: () => state,
    adopt: (s) => ((state = s), { ok: true }),
    keepSafetyCopy: () => (safety++, { ok: true }),
  };
  const engine = createSyncEngine({ api: server.api(user), kv, local, debounceMs: 0 });
  /** Mutasi seperti apply_operation: revision +1, lalu beri tahu engine. */
  const mutate = (fn: (s: AppState) => AppState) => {
    state = { ...fn(state), revision: state.revision + 1 };
    engine.notifyLocalChange();
  };
  return { engine, kv, mutate, get state() { return state; }, get safety() { return safety; } };
}

const settle = () => new Promise((r) => setTimeout(r, 15));
const withKopi = (s: AppState) => add(s, '2026-12-04', expense('kopi', 5000, '2026-12-04'));

describe('cloud sync', () => {
  it('cloud kosong + lokal kosong: sinkron, mutasi pertama di-insert', async () => {
    const server = fakeServer();
    const d = device(server, 'u1');
    await d.engine.attach('u1');
    expect(d.engine.snapshot().status).toBe('synced');
    d.mutate(() => freshState());
    await settle();
    expect(server.calls.insert).toBe(1);
    expect(server.rows.get('u1')!.revision).toBe(d.state.revision);
    expect(d.engine.snapshot().status).toBe('synced');
  });

  it('cloud kosong tapi ada data lokal: menawarkan upload, tidak upload sendiri', async () => {
    const server = fakeServer();
    const d = device(server, 'u1', freshState());
    await d.engine.attach('u1');
    expect(d.engine.snapshot()).toMatchObject({ status: 'choice', choice: { mode: 'upload' } });
    expect(server.rows.size).toBe(0);
    await d.engine.resolve('local');
    expect(server.rows.get('u1')!.revision).toBe(d.state.revision);
    expect(d.engine.snapshot().status).toBe('synced');
  });

  it('perangkat baru mengambil data cloud', async () => {
    const server = fakeServer();
    const a = device(server, 'u1', withKopi(freshState()));
    await a.engine.attach('u1');
    await a.engine.resolve('local');
    const b = device(server, 'u1');
    await b.engine.attach('u1');
    expect(b.state).toEqual(a.state);
    expect(b.engine.snapshot().status).toBe('synced');
  });

  it('perubahan lokal tanpa perubahan di cloud di-push dengan CAS', async () => {
    const server = fakeServer();
    const d = device(server, 'u1', freshState());
    await d.engine.attach('u1');
    await d.engine.resolve('local');
    d.mutate(withKopi);
    d.mutate((s) => add(s, '2026-12-04', expense('parkir', 2000, '2026-12-04')));
    await settle();
    expect(server.rows.get('u1')!.revision).toBe(d.state.revision);
    expect(server.calls.update).toBeGreaterThanOrEqual(1);
  });

  it('dua perangkat berubah: tidak ada yang tertimpa diam-diam, user memilih', async () => {
    const server = fakeServer();
    const a = device(server, 'u1', freshState());
    await a.engine.attach('u1');
    await a.engine.resolve('local');
    const b = device(server, 'u1');
    await b.engine.attach('u1');

    a.mutate((s) => add(s, '2026-12-04', expense('dari A', 1000, '2026-12-04')));
    await settle();
    const cloudAfterA = JSON.stringify(server.rows.get('u1'));

    b.mutate((s) => add(s, '2026-12-04', expense('dari B', 2000, '2026-12-04')));
    await settle();
    expect(b.engine.snapshot()).toMatchObject({ status: 'choice', choice: { mode: 'pick', conflict: true } });
    expect(JSON.stringify(server.rows.get('u1'))).toBe(cloudAfterA);

    await b.engine.resolve('cloud');
    expect(b.state.transactions.map((t) => t.item_name)).toEqual(['dari A']);
    expect(b.safety).toBeGreaterThan(0);
  });

  it('memilih data lokal saat konflik menaikkan revision di atas cloud', async () => {
    const server = fakeServer();
    const a = device(server, 'u1', freshState());
    await a.engine.attach('u1');
    await a.engine.resolve('local');
    const b = device(server, 'u1');
    await b.engine.attach('u1');
    a.mutate(withKopi);
    await settle();
    b.mutate((s) => add(s, '2026-12-04', expense('dari B', 2000, '2026-12-04')));
    await settle();
    await b.engine.resolve('local');
    expect(server.rows.get('u1')!.revision).toBe(b.state.revision);
    expect(b.state.revision).toBeGreaterThan(a.state.revision);
    expect(b.engine.snapshot().status).toBe('synced');
  });

  it('perangkat bersih mengikuti perubahan perangkat lain saat refresh', async () => {
    const server = fakeServer();
    const a = device(server, 'u1', freshState());
    await a.engine.attach('u1');
    await a.engine.resolve('local');
    const b = device(server, 'u1');
    await b.engine.attach('u1');
    a.mutate(withKopi);
    await settle();
    await b.engine.refresh();
    expect(b.state).toEqual(a.state);
    expect(b.engine.snapshot().notice?.text).toMatch(/perangkat lain/);
  });

  it('offline: data lokal aman, terkirim setelah online', async () => {
    const server = fakeServer();
    const d = device(server, 'u1', freshState());
    await d.engine.attach('u1');
    await d.engine.resolve('local');
    server.setOffline(true);
    d.mutate(withKopi);
    await settle();
    expect(d.engine.snapshot().status).toBe('offline');
    expect(d.state.transactions).toHaveLength(1);
    server.setOffline(false);
    await d.engine.refresh();
    expect(d.engine.snapshot().status).toBe('synced');
    expect(server.rows.get('u1')!.revision).toBe(d.state.revision);
  });

  it('data lokal milik akun lain tidak pernah diunggah ke akun ini', async () => {
    const server = fakeServer();
    const kv = memoryKv();
    const a = device(server, 'userA', freshState(), kv);
    await a.engine.attach('userA');
    await a.engine.resolve('local');
    a.engine.detach();

    // Browser yang sama, akun B (cloud kosong)
    const b = device(server, 'userB', a.state, kv);
    await b.engine.attach('userB');
    expect(server.rows.has('userB')).toBe(false);
    expect(b.state.revision).toBe(0);
    expect(b.engine.snapshot()).toMatchObject({ status: 'synced' });
    expect(b.safety).toBeGreaterThan(0);
  });

  it('data cloud yang rusak tidak diadopsi dan tidak ditimpa', async () => {
    const server = fakeServer();
    server.rows.set('u1', { revision: 5, state: { schema_version: 1, bukan: 'state' } });
    const d = device(server, 'u1', freshState());
    await d.engine.attach('u1');
    expect(d.engine.snapshot().status).toBe('error');
    expect(d.state.revision).toBeGreaterThan(0);
    expect(server.rows.get('u1')!.revision).toBe(5);
  });

  it('meta sync rusak jatuh ke pilihan manual, bukan timpa', async () => {
    const server = fakeServer();
    const a = device(server, 'u1', withKopi(freshState()));
    await a.engine.attach('u1');
    await a.engine.resolve('local');
    const kv = memoryKv();
    kv.setItem(SYNC_META_KEY, '{bukan json');
    const b = device(server, 'u1', freshState(), kv);
    await b.engine.attach('u1');
    expect(b.engine.snapshot()).toMatchObject({ status: 'choice', choice: { mode: 'pick', conflict: false } });
  });

  it('selama menunggu keputusan, mutasi lokal tidak dikirim', async () => {
    const server = fakeServer();
    const d = device(server, 'u1', freshState());
    await d.engine.attach('u1');
    d.mutate(withKopi);
    await settle();
    expect(server.calls.insert + server.calls.update).toBe(0);
    expect(d.engine.snapshot().status).toBe('choice');
  });
});
