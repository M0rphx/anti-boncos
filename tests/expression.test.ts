import { describe, expect, it } from 'vitest';
import { parse_input, segment_input } from '../src/agents/parser';
import { MAX_AMOUNT, evaluate_expression, parse_amount_field, parse_indonesian_currency } from '../src/domain/money';

const ctx = { today: '2026-12-04', now: '2026-12-04T10:00:00.000Z', known_buckets: [] as string[] };
const amountOf = (text: string) => parse_indonesian_currency(text).amount;

describe('ekspresi hitung nominal', () => {
  it.each([
    ['kopi 22rb*2', 44_000],
    ['kopi 22rb x 3', 66_000],
    ['kopi 22rb x3', 66_000],
    ['kopi 22rb×2', 44_000],
    ['makan 135rb/3', 45_000],
    ['jajan 15rb+8rb', 23_000],
    ['jajan 15rb + 8rb', 23_000],
    ['bensin 50rb-5rb', 45_000],
    ['bensin 50rb - 5rb', 45_000],
    ['makan 100000/3', 33_333],
    ['makan Rp135.000/3', 45_000],
    ['belanja 1,5jt/2', 750_000],
    ['belanja 2*1,5jt', 3_000_000],
    ['x 22rb*2+5rb', 49_000],
    ['makan 10rb+20rb*2', 50_000],
    ['makan 15.000+8.000', 23_000],
  ])('%s -> %i', (text, expected) => {
    const parsed = parse_indonesian_currency(text);
    expect(parsed.amount).toBe(expected);
    expect(parsed.issue).toBeUndefined();
    expect(parsed.needsConfirmation).toBe(false);
  });

  it('pembulatan Math.round ke rupiah bulat', () => {
    expect(amountOf('makan 100rb/3')).toBe(33_333);
    expect(amountOf('makan 100rb/6')).toBe(16_667);
    expect(amountOf('x 10rb*0,5')).toBe(5_000);
  });

  it('hasil harus positif dan dalam MAX_AMOUNT', () => {
    expect(parse_indonesian_currency('x 5rb-8rb').issue).toBe('invalid_amount');
    expect(parse_indonesian_currency('x 5rb-5rb').issue).toBe('invalid_amount');
    expect(parse_indonesian_currency('x 1jt*1000000000').issue).toBe('invalid_amount');
    expect(parse_indonesian_currency('x 1rb/0')).toMatchObject({ amount: null, issue: 'invalid_amount' });
    expect(MAX_AMOUNT).toBe(1_000_000_000_000);
  });

  it('bukan ekspresi: perilaku lama utuh', () => {
    expect(parse_indonesian_currency('kopi 2x 28rb')).toMatchObject({ amount: 28_000, candidates: [28_000, 56_000], needsConfirmation: true });
    expect(amountOf('kopi - 28rb')).toBe(28_000);
    expect(amountOf('pertamax 92 50000')).toBe(50_000);
    expect(evaluate_expression('2x 28rb')).toBeNull();
    expect(evaluate_expression('3/135rb')).toBeNull();
    expect(evaluate_expression('22rb*5rb')).toBeNull();
    expect(evaluate_expression('2026-12-03')).toBeNull();
    expect(evaluate_expression('15rb+8')).toBeNull();
    expect(evaluate_expression('0812-3456-7890')).toBeNull();
  });

  it('nama item bersih dari ekspresi', () => {
    const [kopi] = parse_input('kopi 22rb*2', ctx).items;
    expect(kopi).toMatchObject({ item_name: 'kopi', amount: 44_000, type: 'expense' });
    const [makan] = parse_input('makan 135rb/3', ctx).items;
    expect(makan).toMatchObject({ item_name: 'makan', amount: 45_000 });
  });
});

describe('"+" tetap pemisah item bila diikuti nama', () => {
  it('kopi 20rb + parkir 5rb jadi 2 transaksi', () => {
    const { items } = parse_input('kopi 20rb + parkir 5rb', ctx);
    expect(items.map((i) => [i.item_name, i.amount])).toEqual([['kopi', 20_000], ['parkir', 5_000]]);
  });
  it('tanpa spasi', () => {
    expect(parse_input('kopi 20rb+parkir 5rb', ctx).items).toHaveLength(2);
  });
  it('campuran ekspresi dan item', () => {
    const { items } = parse_input('jajan 15rb+8rb, parkir 5rb + kopi 20rb*2', ctx);
    expect(items.map((i) => [i.item_name, i.amount])).toEqual([['jajan', 23_000], ['parkir', 5_000], ['kopi', 40_000]]);
  });
  it('segmentasi tidak memecah ekspresi', () => {
    expect(segment_input('jajan 15rb+8rb')).toHaveLength(1);
  });
  it('setoran tabungan dengan ekspresi', () => {
    const [item] = parse_input('nabung hape 500rb+250rb', ctx).items;
    expect(item).toMatchObject({ type: 'saving_deposit', amount: 750_000 });
  });
  it('pemasukan dengan ekspresi', () => {
    expect(parse_input('freelance 300rb*2', ctx).items[0]).toMatchObject({ type: 'income', amount: 600_000 });
  });
});

describe('field nominal manual', () => {
  it('menerima ekspresi', () => {
    expect(parse_amount_field('22rb*2')).toBe(44_000);
    expect(parse_amount_field('15rb+8rb')).toBe(23_000);
    expect(parse_amount_field('28.000')).toBe(28_000);
    expect(parse_amount_field('abc*2')).toBeNull();
  });
});
