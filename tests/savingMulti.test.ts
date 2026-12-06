import { describe, expect, it } from 'vitest';
import { build_preview, preview_issues, to_commit_items } from '../src/agents/orchestrator';
import { parse_input } from '../src/agents/parser';
import { calculate_period_summary } from '../src/agents/analyst';
import { activePeriod } from '../src/domain/period';
import { commit_transactions } from '../src/services/transactions';
import { ctxAt, freshState, unwrap } from './helpers';

const TODAY = '2026-12-05';
const KNOWN = ['Duit Darurat', 'Beli Hape'];

/** [tipe, kantong atau nama item, nominal] */
const read = (raw: string, known = KNOWN) =>
  parse_input(raw, { today: TODAY, now: `${TODAY}T12:00:00+07:00`, known_buckets: known }).items.map((i) => [
    i.type === 'expense' ? 'expense' : 'saving',
    i.type === 'expense' ? i.item_name : i.target_bucket,
    i.amount,
  ]);

describe('multi-kantong dengan satu nominal di akhir', () => {
  it.each([
    ['nabung beli hape dan nabung duit darurat 500rb', ['Beli Hape', 'Duit Darurat']],
    ['nabung duit darurat dan beli hape 500rb', ['Duit Darurat', 'Beli Hape']],
    ['nabung duit darurat, beli hape 500rb', ['Duit Darurat', 'Beli Hape']],
    ['nabung duit darurat + beli hape masing-masing 500rb', ['Duit Darurat', 'Beli Hape']],
  ])('%s', (raw, buckets) => {
    expect(read(raw)).toEqual(buckets.map((b) => ['saving', b, 500_000]));
  });

  it('kantong yang belum ada tetap dipecah', () => {
    expect(read('nabung hape, laptop dan motor 100rb', [])).toEqual([
      ['saving', 'Hape', 100_000],
      ['saving', 'Laptop', 100_000],
      ['saving', 'Motor', 100_000],
    ]);
  });

  it('end to end: dua setoran tersimpan dan total Rp1.000.000 memotong sisa', () => {
    let state = freshState(6_000_000, ['Beli Hape']);
    const ctx = ctxAt(TODAY);
    const raw = 'nabung beli hape dan nabung duit darurat 500rb';
    const { items } = build_preview(raw, state, ctx);
    expect(preview_issues(items, state, ctx, false).canSave).toBe(true);
    state = unwrap(commit_transactions(state, ctx, to_commit_items(items, raw))).state;
    const summary = calculate_period_summary(activePeriod(state)!, state.transactions, state.savings_ledger);
    expect(summary.remaining).toBe(5_000_000);
    expect(state.savings_ledger.filter((e) => e.amount === 500_000)).toHaveLength(2);
  });

  it('nominal yang disebut sebagai total tidak digandakan, user diminta memilih', () => {
    const { items } = parse_input('nabung duit darurat dan beli hape total 1jt', { today: TODAY, now: '', known_buckets: KNOWN });
    expect(items.map((i) => [i.target_bucket, i.amount, i.candidates])).toEqual([
      ['Duit Darurat', null, [500_000, 1_000_000]],
      ['Beli Hape', null, [500_000, 1_000_000]],
    ]);
  });

  it('nominal di depan tidak disalin ke belakang', () => {
    expect(read('nabung 500rb buat beli hape dan duit darurat')).toEqual([
      ['saving', 'Beli Hape', 500_000],
      ['saving', 'Duit Darurat', null],
    ]);
  });

  it('tanggal relatif berlaku untuk semua kantong di kalimat itu', () => {
    for (const raw of ['kemarin nabung hape dan duit darurat 500rb', 'nabung hape dan duit darurat 500rb kemarin']) {
      const { items } = parse_input(raw, { today: TODAY, now: '', known_buckets: KNOWN });
      expect(items.map((i) => i.local_date)).toEqual(['2026-12-04', '2026-12-04']);
    }
  });
});

describe('niat nabung mengalir ke kantong berikutnya', () => {
  it('nabung ... dan beli hape = dua setoran', () => {
    expect(read('nabung duit darurat 1jt dan beli hape 500rb')).toEqual([
      ['saving', 'Duit Darurat', 1_000_000],
      ['saving', 'Beli Hape', 500_000],
    ]);
  });

  it('tanpa konteks nabung tetap pengeluaran', () => {
    expect(read('beli hape 3jt')).toEqual([['expense', 'beli hape', 3_000_000]]);
  });

  it('kantong yang belum ada ikut lewat "dan", tapi wajib dikonfirmasi', () => {
    const state = freshState();
    const ctx = ctxAt(TODAY);
    const { items } = build_preview('nabung duit darurat 1jt dan liburan 500rb', state, ctx);
    expect(items[1]).toMatchObject({ type: 'saving_deposit', new_bucket_name: 'Liburan' });
    expect(preview_issues(items, state, ctx, false).canSave).toBe(false);
  });

  it.each(['makan 25rb', 'kopi susu 18rb', 'bensin 50rb', 'bayar kos 1jt', 'rokok 30rb', 'indomaret 80rb', 'isi pulsa 50rb'])(
    'jajan dan tagihan tidak ketularan: %s',
    (tail) => {
      expect(read(`nabung duit darurat 1jt dan ${tail}`)[1]![0]).toBe('expense');
    },
  );

  it('koma setelah nominal: hanya ikut kalau cocok dengan kantong yang ada', () => {
    expect(read('nabung duit darurat 1jt, beli hape 500rb')[1]![0]).toBe('saving');
    expect(read('nabung duit darurat 1jt, liburan 500rb')[1]![0]).toBe('expense');
  });

  it.each(['\n', '; '])('baris baru / titik koma memutus konteks (%j)', (separator) => {
    expect(read(`nabung duit darurat 1jt${separator}beli hape 500rb`)[1]![0]).toBe('expense');
  });
});

describe('penggabungan segmen tanpa nominal', () => {
  it('tetap berlaku untuk pengeluaran, juga setelah setoran', () => {
    expect(read('nasi dan ayam 25rb')).toEqual([['expense', 'nasi dan ayam', 25_000]]);
    expect(read('nabung duit darurat dan nasi dan ayam 25rb')).toEqual([
      ['saving', 'Duit Darurat', null],
      ['expense', 'nasi dan ayam', 25_000],
    ]);
  });

  it('pengeluaran tanpa nominal tidak ditelan setoran', () => {
    expect(read('kopi dan nabung 5rb')).toEqual([
      ['expense', 'kopi', null],
      ['saving', null, 5000],
    ]);
  });

  it('nominal susulan, kata kerja saja, dan keterangan waktu tidak jadi item sendiri', () => {
    expect(read('nabung beli hape, 500rb')).toEqual([['saving', 'Beli Hape', 500_000]]);
    expect(read('nabung dan beli hape 500rb')).toEqual([['saving', 'Beli Hape', 500_000]]);
    expect(read('tadi, nabung 500rb')).toEqual([['saving', null, 500_000]]);
  });

  it('nama kantong yang mengandung "dan" tidak terbelah', () => {
    expect(read('nabung jalan dan jajan 200rb', ['Jalan dan Jajan'])).toEqual([['saving', 'Jalan Dan Jajan', 200_000]]);
  });

  it('penarikan memutus rantai, nominalnya tidak disalin', () => {
    expect(read('nabung beli hape dan tarik tabungan 100rb')).toEqual([['saving', 'Beli Hape', null]]);
  });
});
