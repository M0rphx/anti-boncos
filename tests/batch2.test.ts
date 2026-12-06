import { describe, expect, it } from 'vitest';
import { average_contribution, bucket_progress, calculate_period_burn_rate, calculate_period_summary } from '../src/agents/analyst';
import { checkInvariants } from '../src/domain/invariants';
import { activePeriod } from '../src/domain/period';
import { appStateSchema } from '../src/domain/schema';
import type { AppState, SavingsLedger } from '../src/domain/types';
import { close_period_and_open_next, preview_close_period } from '../src/services/closePeriod';
import { add_bill, BILL_MARKER, delete_bill, pending_bills, record_recurring_bills, update_bill } from '../src/services/recurring';
import { set_bucket_target } from '../src/services/savings';
import { delete_transaction, update_transaction } from '../src/services/transactions';
import { export_data, parse_state } from '../src/storage/backup';
import { createSyncEngine } from '../src/sync/engine';
import type { CloudApi } from '../src/sync/types';
import { add, bucketId, ctxAt, deepFreeze, deposit, expense, freshState, memoryKv, unwrap } from './helpers';

const TODAY = '2026-11-26';
const ctx = ctxAt(TODAY);
const remaining = (s: AppState) => calculate_period_summary(activePeriod(s)!, s.transactions, s.savings_ledger).remaining;

function withBills(state = freshState()) {
  let s = state;
  for (const [name, amount] of [['Kosan', 1_500_000], ['WiFi', 350_000], ['Listrik', 200_000]] as const) {
    s = unwrap(add_bill(s, ctx, { name, amount, category: 'tagihan_wajib' })).state;
  }
  return s;
}

describe('kompatibilitas data lama', () => {
  it('state tanpa field baru tetap valid, tanpa migrasi, dan tidak diberi default', () => {
    const old = freshState(6_000_000, ['Beli Hape']);
    expect(old).not.toHaveProperty('recurring_bills');
    expect(old.savings_buckets.every((b) => !('target_amount' in b))).toBe(true);
    expect(appStateSchema.safeParse(old).success).toBe(true);
    const parsed = parse_state(JSON.stringify(old));
    expect(parsed).toEqual({ ok: true, state: old });
    // round-trip identik byte per byte: sync tidak melihat "perbedaan" palsu
    expect(export_data((parsed as { state: AppState }).state)).toBe(export_data(old));
  });

  it('service lama dan baru jalan di data lama', () => {
    const old = freshState();
    expect(pending_bills(old)).toEqual([]);
    const s = unwrap(add_bill(old, ctx, { name: 'Kosan', amount: 1_000_000, category: 'tagihan_wajib' })).state;
    expect(s.recurring_bills).toHaveLength(1);
    expect(parse_state(export_data(s))).toEqual({ ok: true, state: s });
    expect(schemaVersion(s)).toBe(1);
  });

  it('field baru yang rusak tetap ditolak', () => {
    const s = withBills(freshState());
    const bad = (mut: (x: AppState) => AppState) => appStateSchema.safeParse(mut(structuredClone(s))).success;
    expect(bad((x) => ({ ...x, recurring_bills: [{ ...x.recurring_bills![0]!, amount: -1 }] }))).toBe(false);
    expect(bad((x) => ({ ...x, recurring_bills: [{ ...x.recurring_bills![0]!, category: 'ngawur' as never }] }))).toBe(false);
    expect(bad((x) => ({ ...x, savings_buckets: x.savings_buckets.map((b) => ({ ...b, target_amount: 1.5 })) }))).toBe(false);
    expect(bad((x) => ({ ...x, recurring_bills: [x.recurring_bills![0]!, x.recurring_bills![0]!] }))).toBe(true); // skema lolos...
    expect(checkInvariants({ ...s, recurring_bills: [s.recurring_bills![0]!, s.recurring_bills![0]!] })).toContain('id tagihan rutin ganda'); // ...invarian menolak
  });

  it('sync: data lama di cloud dan data baru di lokal tidak dianggap sama diam-diam', async () => {
    // Cloud berisi state lama (tanpa field baru); lokal sudah punya tagihan. Harus jadi pilihan, bukan timpa otomatis.
    const oldState = { ...freshState(), revision: 3 };
    const local = { ...withBills(oldState), revision: 4 };
    let row: { revision: number; state: unknown } | null = { revision: 3, state: JSON.parse(JSON.stringify(oldState)) };
    const api: CloudApi = {
      fetch: async () => ({ ok: true, value: row }),
      insert: async () => ({ ok: true, value: 'conflict' }),
      update: async (state, expected) => {
        if (!row || row.revision !== expected) return { ok: true, value: 'conflict' };
        row = { revision: state.revision, state: JSON.parse(JSON.stringify(state)) };
        return { ok: true, value: 'ok' };
      },
    };
    const kv = memoryKv();
    kv.setItem('anti-boncos:sync', JSON.stringify({ user_id: 'u', synced: 3 }));
    let state = local;
    const engine = createSyncEngine({ api, kv, local: { get: () => state, adopt: (s) => ((state = s), { ok: true }), keepSafetyCopy: () => ({ ok: true }) } });
    await engine.attach('u');
    // lokal lebih baru dari synced (4 > 3) dan cloud masih di 3: harus dikirim, bukan konflik
    expect(engine.snapshot().status).toBe('synced');
    expect(row!.revision).toBe(4);
    expect(parse_state(JSON.stringify(row!.state))).toMatchObject({ ok: true, state: { recurring_bills: expect.any(Array) } });
  });
});

const schemaVersion = (s: AppState) => s.schema_version;

describe('target kantong tabungan', () => {
  const base = () => freshState(6_000_000, ['Beli Hape']);

  it('atur, ubah, dan hapus target', () => {
    let s = base();
    const id = bucketId(s, 'Beli Hape');
    s = unwrap(set_bucket_target(s, id, 5_000_000)).state;
    expect(s.savings_buckets.find((b) => b.id === id)!.target_amount).toBe(5_000_000);
    s = unwrap(set_bucket_target(s, id, 6_000_000)).state;
    expect(s.savings_buckets.find((b) => b.id === id)!.target_amount).toBe(6_000_000);
    s = unwrap(set_bucket_target(s, id, null)).state;
    expect(s.savings_buckets.find((b) => b.id === id)).not.toHaveProperty('target_amount');
    expect(JSON.stringify(s)).not.toContain('target_amount');
  });

  it('menolak target tidak valid atau kantong tidak ada; tidak mengubah saldo', () => {
    const s = deepFreeze(base());
    const id = bucketId(s, 'Beli Hape');
    for (const bad of [0, -5, 1.5, Number.NaN]) expect(set_bucket_target(s, id, bad)).toMatchObject({ ok: false, code: 'invalid_amount' });
    expect(set_bucket_target(s, 'nope', 1000)).toMatchObject({ ok: false, code: 'not_found' });
    const withTarget = unwrap(set_bucket_target(s, id, 1000)).state;
    expect(withTarget.savings_ledger).toEqual(s.savings_ledger);
  });

  it('target ikut bertahan setelah tutup periode', () => {
    let s = base();
    s = unwrap(set_bucket_target(s, bucketId(s, 'Beli Hape'), 5_000_000)).state;
    s = withBills(s);
    const c = ctxAt('2026-12-26');
    const preview = preview_close_period(s, c, '2026-12-25');
    if (!preview.ok) throw new Error(preview.code);
    const closed = unwrap(
      close_period_and_open_next(s, c, { new_start_date: '2026-12-25', new_thp: 6_000_000, disposition: 'sweep', bucket_id: bucketId(s, 'Duit Darurat'), expected_remaining: preview.summary.remaining }),
    ).state;
    expect(closed.savings_buckets.find((b) => b.name === 'Beli Hape')!.target_amount).toBe(5_000_000);
    expect(closed.recurring_bills).toHaveLength(3);
  });
});

describe('progres dan estimasi target', () => {
  const periods = [
    { id: 'p1', start_date: '2026-09-25', status: 'closed' as const },
    { id: 'p2', start_date: '2026-10-25', status: 'closed' as const },
    { id: 'p3', start_date: '2026-11-25', status: 'closed' as const },
    { id: 'p4', start_date: '2026-12-25', status: 'active' as const },
  ];
  const entry = (period_id: string, amount: number, type: SavingsLedger['type'] = 'deposit', bucket_id = 'b'): SavingsLedger => ({
    id: `${period_id}${type}${amount}${bucket_id}`, bucket_id, period_id, type, amount, local_date: '2026-01-01', created_at: '',
  });

  it('persen, sisa, dan target tercapai', () => {
    expect(bucket_progress(5_000_000, 1_250_000, periods, [], 'b')).toMatchObject({ pct: 25, remaining: 3_750_000, reached: false, periods_left: null, avg_per_period: null });
    expect(bucket_progress(1_000_000, 1_000_000, periods, [], 'b')).toMatchObject({ pct: 100, remaining: 0, reached: true, periods_left: 0 });
    expect(bucket_progress(1_000_000, 1_500_000, periods, [], 'b')).toMatchObject({ pct: 150, remaining: 0, reached: true });
  });

  it('rata-rata dari periode tertutup sejak setoran pertama, termasuk periode nol', () => {
    // p1 kosong (sebelum mulai), p2 = 600rb, p3 = 0 -> rata-rata 300rb
    const ledger = [entry('p2', 600_000), entry('p4', 9_999_999)];
    expect(average_contribution(periods, ledger, 'b')).toEqual({ avg: 300_000, partial: false });
    expect(bucket_progress(3_000_000, 600_000, periods, ledger, 'b')).toMatchObject({ remaining: 2_400_000, periods_left: 8 });
  });

  it('sweep dihitung, saldo awal dan penarikan tidak; kantong lain diabaikan', () => {
    const ledger = [entry('p2', 200_000, 'sweep'), entry('p2', 5_000_000, 'opening_balance'), entry('p3', 100_000, 'withdraw_spend'), entry('p3', 777, 'deposit', 'other')];
    expect(average_contribution(periods, ledger, 'b')).toEqual({ avg: 100_000, partial: false });
  });

  it('tanpa periode tertutup, jatuh ke periode berjalan dan ditandai kasar', () => {
    expect(average_contribution([periods[3]!], [entry('p4', 400_000)], 'b')).toEqual({ avg: 400_000, partial: true });
    expect(bucket_progress(1_000_000, 400_000, [periods[3]!], [entry('p4', 400_000)], 'b')).toMatchObject({ periods_left: 2, basis_partial: true });
  });

  it('tidak pernah menyetor: tidak ada estimasi, tidak ada pembagian nol', () => {
    expect(average_contribution(periods, [], 'b')).toEqual({ avg: null, partial: false });
  });
});

describe('tagihan rutin: kelola', () => {
  it('tambah, validasi, ubah, nonaktifkan, hapus', () => {
    let s = freshState();
    expect(add_bill(s, ctx, { name: ' ', amount: 1000, category: 'tagihan_wajib' })).toMatchObject({ ok: false, code: 'missing_name' });
    expect(add_bill(s, ctx, { name: 'Kos', amount: 0, category: 'tagihan_wajib' })).toMatchObject({ ok: false, code: 'invalid_amount' });
    expect(add_bill(s, ctx, { name: 'Kos', amount: 1.5, category: 'tagihan_wajib' })).toMatchObject({ ok: false, code: 'invalid_amount' });
    s = withBills(s);
    expect(add_bill(s, ctx, { name: '  kosan ', amount: 1000, category: 'tagihan_wajib' })).toMatchObject({ ok: false, code: 'duplicate_bill' });
    const id = s.recurring_bills![0]!.id;
    s = unwrap(update_bill(s, id, { amount: 1_600_000 })).state;
    expect(s.recurring_bills![0]!.amount).toBe(1_600_000);
    expect(update_bill(s, id, { name: 'wifi' })).toMatchObject({ ok: false, code: 'duplicate_bill' });
    s = unwrap(update_bill(s, id, { active: false })).state;
    expect(pending_bills(s).map((b) => b.name)).toEqual(['WiFi', 'Listrik']);
    s = unwrap(delete_bill(s, id)).state;
    expect(s.recurring_bills).toHaveLength(2);
    expect(delete_bill(s, 'nope')).toMatchObject({ ok: false, code: 'not_found' });
  });

  it('batas jumlah tagihan', () => {
    let s = freshState();
    for (let i = 0; i < 50; i++) s = unwrap(add_bill(s, ctx, { name: `T${i}`, amount: 1000, category: 'lainnya' })).state;
    expect(add_bill(s, ctx, { name: 'satu lagi', amount: 1000, category: 'lainnya' })).toMatchObject({ ok: false, code: 'too_many' });
  });
});

describe('tagihan rutin: pencatatan', () => {
  it('semua tagihan aktif jadi expense biasa, memotong sisa uang', () => {
    const s0 = deepFreeze(withBills());
    const result = unwrap(record_recurring_bills(s0, ctx));
    const s = result.state;
    expect(result.ids).toHaveLength(3);
    expect(s.transactions.map((t) => [t.type, t.item_name, t.amount, t.category, t.source, t.local_date])).toEqual([
      ['expense', 'Kosan', 1_500_000, 'tagihan_wajib', 'user', TODAY],
      ['expense', 'WiFi', 350_000, 'tagihan_wajib', 'user', TODAY],
      ['expense', 'Listrik', 200_000, 'tagihan_wajib', 'user', TODAY],
    ]);
    expect(s.transactions.every((t) => t.raw_input.startsWith(BILL_MARKER))).toBe(true);
    expect(remaining(s)).toBe(6_000_000 - 2_050_000);
    expect(calculate_period_summary(activePeriod(s)!, s.transactions, s.savings_ledger).by_category.tagihan_wajib).toBe(2_050_000);
    expect(s.savings_ledger).toEqual(s0.savings_ledger);
  });

  it('idempoten: panggilan kedua tidak menggandakan', () => {
    const once = unwrap(record_recurring_bills(withBills(), ctx)).state;
    expect(record_recurring_bills(once, ctx)).toMatchObject({ ok: false, code: 'nothing_to_record' });
    expect(once.transactions).toHaveLength(3);
  });

  it('hanya yang aktif dan yang dipilih', () => {
    let s = withBills();
    s = unwrap(update_bill(s, s.recurring_bills![1]!.id, { active: false })).state;
    const only = unwrap(record_recurring_bills(s, ctx, [s.recurring_bills![0]!.id, s.recurring_bills![1]!.id])).state;
    expect(only.transactions.map((t) => t.item_name)).toEqual(['Kosan']); // WiFi nonaktif, Listrik tidak dipilih
    expect(pending_bills(only).map((b) => b.name)).toEqual(['Listrik']);
  });

  it('diedit tetap dianggap tercatat; dihapus jadi belum tercatat lagi', () => {
    let s = unwrap(record_recurring_bills(withBills(), ctx)).state;
    const kos = s.transactions.find((t) => t.item_name === 'Kosan')!;
    s = unwrap(update_transaction(s, ctx, kos.id, { type: 'expense', item_name: 'Kosan Desember', amount: 1_550_000, category: 'tagihan_wajib', local_date: kos.local_date })).state;
    expect(pending_bills(s)).toEqual([]);
    s = unwrap(delete_transaction(s, kos.id)).state;
    expect(pending_bills(s).map((b) => b.name)).toEqual(['Kosan']);
  });

  it('ketikan user yang kebetulan bernama sama tidak dianggap tagihan tercatat', () => {
    const s = add(withBills(), TODAY, expense('Kosan', 1_500_000, TODAY, 'tagihan_wajib'));
    expect(pending_bills(s)).toHaveLength(3);
  });

  it('periode baru: tagihan muncul lagi, yang lama tetap utuh', () => {
    const s = unwrap(record_recurring_bills(withBills(), ctx)).state;
    const c = ctxAt('2026-12-26');
    const preview = preview_close_period(s, c, '2026-12-25');
    if (!preview.ok) throw new Error(preview.code);
    const next = unwrap(
      close_period_and_open_next(s, c, { new_start_date: '2026-12-25', new_thp: 6_000_000, disposition: 'sweep', bucket_id: bucketId(s, 'Duit Darurat'), expected_remaining: preview.summary.remaining }),
    ).state;
    expect(pending_bills(next)).toHaveLength(3);
    const again = unwrap(record_recurring_bills(next, c)).state;
    expect(again.transactions).toHaveLength(6);
    expect(again.transactions.filter((t) => t.period_id === activePeriod(again)!.id)).toHaveLength(3);
  });

  it('menstabilkan jatah: sisa jatah hari ini turun sesuai tagihan tercatat, dihitung dari data yang sama', () => {
    const s = withBills();
    const before = calculate_period_burn_rate(activePeriod(s)!, s.transactions, s.savings_ledger, TODAY);
    const after = calculate_period_burn_rate(activePeriod(unwrap(record_recurring_bills(s, ctx)).state)!, unwrap(record_recurring_bills(s, ctx)).state.transactions, s.savings_ledger, TODAY);
    expect(after.today_quota).toBeLessThan(before.today_quota);
    // tagihan wajib tidak dihitung sebagai pengeluaran variabel, jadi tidak membuat "boros hari ini"
    expect(after.spent_today_variable).toBe(0);
  });

  it('periode tidak aktif / tanpa tagihan', () => {
    expect(record_recurring_bills(freshState(), ctx)).toMatchObject({ ok: false, code: 'nothing_to_record' });
  });

  it('hasil lolos invarian dan sync-round-trip', () => {
    const s = unwrap(record_recurring_bills(withBills(), ctx)).state;
    expect(checkInvariants(s)).toEqual([]);
    expect(parse_state(export_data(s))).toEqual({ ok: true, state: s });
    // deposit + tagihan di periode yang sama tidak saling mengganggu
    const mixed = add(s, TODAY, deposit(s, 'Duit Darurat', 100_000, TODAY));
    expect(remaining(mixed)).toBe(6_000_000 - 2_050_000 - 100_000);
  });
});
