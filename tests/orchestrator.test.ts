import { describe, expect, it } from 'vitest';
import { generate_saving_tips, type AdvisorFacts } from '../src/agents/advisor';
import { build_preview, edit_preview_item, preview_issues, to_commit_items, type PreviewItem } from '../src/agents/orchestrator';
import { commit_transactions } from '../src/services/transactions';
import type { AppState } from '../src/domain/types';
import { add, bucketId, ctxAt, deposit, freshState, unwrap } from './helpers';

const ctx = ctxAt('2026-12-04');
const first = (raw: string, state: AppState): PreviewItem => build_preview(raw, state, ctx).items[0]!;
const save = (state: AppState, items: PreviewItem[], raw: string) => unwrap(commit_transactions(state, ctx, to_commit_items(items, raw))).state;

describe('preview card bisa diedit manual', () => {
  it('nominal dan nama diketik langsung', () => {
    const state = freshState();
    let item = first('parkir 5', state);
    item = edit_preview_item(item, { field: 'amount_text', value: '4000' }, state);
    item = edit_preview_item(item, { field: 'name', value: 'bakso' }, state);
    expect(item).toMatchObject({ amount: 4000, item_name: 'bakso', category: 'makanan_pokok', candidates: [] });
    expect(preview_issues([item], state, ctx, false).canSave).toBe(true);
  });

  it('nama kosong atau nominal ngawur mengunci Simpan', () => {
    const state = freshState();
    const item = first('kopi 5rb', state);
    expect(preview_issues([edit_preview_item(item, { field: 'name', value: ' ' }, state)], state, ctx, false).canSave).toBe(false);
    expect(preview_issues([edit_preview_item(item, { field: 'amount_text', value: 'lima' }, state)], state, ctx, false).canSave).toBe(false);
  });

  it('kategori pilihan user tidak ditimpa saat nama diubah', () => {
    const state = freshState();
    let item = edit_preview_item(first('kopi 5rb', state), { field: 'category', value: 'lainnya' }, state);
    item = edit_preview_item(item, { field: 'name', value: 'bensin' }, state);
    expect(item.category).toBe('lainnya');
  });
});

describe('belajar dari koreksi', () => {
  it('kategori hasil koreksi dipakai lagi', () => {
    let state = freshState();
    const corrected = edit_preview_item(first('kopi kenangan 28rb', state), { field: 'category', value: 'lainnya' }, state);
    state = save(state, [corrected], 'x');
    expect(first('kopi kenangan 30rb', state).category).toBe('lainnya');
    expect(first('kopi tubruk 5rb', state).category).toBe('jajan_kopi');
  });

  it('tanpa "ingat", tidak ada rule', () => {
    let state = freshState();
    let item = edit_preview_item(first('kopi 5rb', state), { field: 'category', value: 'lainnya' }, state);
    item = edit_preview_item(item, { field: 'remember', value: false }, state);
    expect(save(state, [item], 'x').category_rules).toHaveLength(0);
  });

  it('koreksi "nabung" tidak membajak "nabung beli hape"', () => {
    let state = freshState(6_000_000, ['Liburan', 'Beli Hape']);
    const item = edit_preview_item(first('nabung 100rb', state), { field: 'bucket', value: { bucket_id: bucketId(state, 'Liburan') } }, state);
    state = save(state, [item], 'x');
    expect(first('nabung 100rb', state).bucket_id).toBe(bucketId(state, 'Liburan'));
    expect(first('nabung beli hape 100rb', state).bucket_id).toBe(bucketId(state, 'Beli Hape'));
  });
});

describe('kantong', () => {
  it('typo mirip minta konfirmasi, tidak membuat kantong kembar', () => {
    const state = freshState();
    const item = first('nabung duit darurt 100rb', state);
    expect(item.bucket_id).toBe(bucketId(state, 'Duit Darurat'));
    expect(preview_issues([item], state, ctx, false).canSave).toBe(false);
    const confirmed = edit_preview_item(item, { field: 'confirm_bucket' }, state);
    expect(save(state, [confirmed], 'x').savings_buckets).toHaveLength(1);
  });

  it('"dana darurat" ditawarkan ke Duit Darurat', () => {
    const state = freshState();
    expect(first('nabung dana darurat 100rb', state).bucket_id).toBe(bucketId(state, 'Duit Darurat'));
  });

  it('dua setoran ke kantong baru yang sama hanya membuat satu kantong', () => {
    const state = freshState();
    const { items } = build_preview('nabung beli hape 100rb, nabung beli hape 200rb', state, ctx);
    const confirmed = items.map((i) => edit_preview_item(i, { field: 'confirm_bucket' }, state));
    expect(save(state, confirmed, 'x').savings_buckets.map((b) => b.name)).toEqual(['Duit Darurat', 'Beli Hape']);
  });

  it('setoran melebihi sisa minta konfirmasi', () => {
    const state = freshState(100_000);
    const item = edit_preview_item(first('nabung duit darurat 200rb', state), { field: 'confirm_large' }, state);
    expect(preview_issues([item], state, ctx, false).batch.map((i) => i.code)).toContain('deposit_exceeds_remaining');
    expect(preview_issues([item], state, ctx, true).canSave).toBe(true);
  });

  it('duplikat dalam 2 menit hanya peringatan', () => {
    let state = freshState();
    state = add(state, '2026-12-04', deposit(state, 'Duit Darurat', 1000, '2026-12-04'));
    const item = first('nabung duit darurat 1000', state);
    const result = preview_issues([{ ...item, item_name: 'nabung duit darurat' }], state, ctx, false);
    expect(result.byItem[item.temp_id]!.map((i) => i.code)).toContain('possible_duplicate');
    expect(result.canSave).toBe(true);
  });
});

describe('Advisor', () => {
  const facts: AdvisorFacts = { remaining: 2_000_000, projected_end: 1_000_000, safe_daily_limit: 100_000, days_left: 20, total_deposit: 1_500_000, saving_rate_pct: 25, variable_total: 600_000, total_jajan_kopi: 250_000, transaction_count: 6 };

  it('data kurang: satu pesan jujur', () => {
    expect(generate_saving_tips({ ...facts, transaction_count: 2 }, []).map((t) => t.id)).toEqual(['R0']);
  });
  it('3 sampai 5 tips, tabungan dianggap positif', () => {
    const tips = generate_saving_tips(facts, [{ kind: 'top', category: 'jajan_kopi', count: 0, total: 250_000, previous: 0 }]);
    expect(tips.length).toBeGreaterThanOrEqual(3);
    expect(tips.length).toBeLessThanOrEqual(5);
    expect(tips.find((t) => t.id === 'R4')!.tone).toBe('positive');
  });
  it('periode lewat: tidak ada tips "tinggal N hari"', () => {
    const ids = generate_saving_tips({ ...facts, days_left: 0 }, []).map((t) => t.id);
    expect(ids).not.toContain('R7');
    expect(ids).not.toContain('R8');
  });
  it('proyeksi minus jadi prioritas pertama', () => {
    expect(generate_saving_tips({ ...facts, projected_end: -1 }, [])[0]!.id).toBe('R1');
  });
});
