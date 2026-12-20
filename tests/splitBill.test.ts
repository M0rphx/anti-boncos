import { describe, expect, it } from 'vitest';
import { formatRupiah } from '../src/domain/money';
import { allocate_proportional, split_by_item, split_equal, whatsapp_text, type Participant, type SplitItem } from '../src/domain/splitBill';

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const P = (...names: string[]): Participant[] => names.map((n) => ({ id: n, name: n }));
const I = (name: string, price: number, ...who: string[]): SplitItem => ({ id: name, name, price, participantIds: who });

describe('bagi rata', () => {
  it('habis dibagi', () => expect(split_equal(90_000, 3)).toEqual([30_000, 30_000, 30_000]));
  it('sisa Rp1 dibagikan, total persis', () => {
    const r = split_equal(100_000, 3);
    expect(r).toEqual([33_334, 33_333, 33_333]);
    expect(sum(r)).toBe(100_000);
  });
  it('sisa lebih dari 1 dibagi satu-satu', () => expect(split_equal(10, 4)).toEqual([3, 3, 2, 2]));
  it('input tak valid', () => {
    expect(split_equal(100, 0)).toEqual([]);
    expect(split_equal(-5, 2)).toEqual([0, 0]);
  });
});

describe('alokasi proporsional', () => {
  it('jumlah selalu persis', () => {
    for (const [amt, w] of [[100, [1, 1, 1]], [7, [3, 3, 1]], [1, [5, 5]], [12_345, [10_000, 33_333, 777]]] as const) {
      expect(sum(allocate_proportional(amt, [...w]))).toBe(amt);
    }
  });
  it('bobot nol tidak dapat bagian', () => expect(allocate_proportional(10, [0, 5, 5])).toEqual([0, 5, 5]));
  it('semua bobot nol -> nol semua', () => expect(allocate_proportional(10, [0, 0])).toEqual([0, 0]));
});

describe('per item', () => {
  it('item bersama dibagi, item pribadi tidak', () => {
    const r = split_by_item(P('Gua', 'Budi'), [I('Nasi', 30_000, 'Gua'), I('Pizza', 60_000, 'Gua', 'Budi')]);
    expect(r.people.map((p) => p.total)).toEqual([60_000, 30_000]);
    expect(r.grand_total).toBe(90_000);
  });
  it('PPN, service, diskon proporsional ke subtotal masing-masing', () => {
    // Gua 100rb, Budi 300rb. PPN 11% = 44rb, service 5% = 20rb, diskon 40rb.
    const r = split_by_item(P('Gua', 'Budi'), [I('A', 100_000, 'Gua'), I('B', 300_000, 'Budi')], {
      tax_amount: 44_000,
      service_amount: 20_000,
      discount_amount: 40_000,
    });
    const [g, b] = r.people as [(typeof r.people)[number], (typeof r.people)[number]];
    expect([g.tax, g.service, g.discount]).toEqual([11_000, 5_000, 10_000]);
    expect([b.tax, b.service, b.discount]).toEqual([33_000, 15_000, 30_000]);
    expect(g.total).toBe(106_000);
    expect(b.total).toBe(318_000);
    expect(r.grand_total).toBe(424_000);
    expect(sum(r.people.map((p) => p.total))).toBe(r.grand_total);
  });
  it('pembulatan: total orang selalu = grand total struk', () => {
    const items = [I('A', 33_333, 'Gua', 'Budi', 'Sari'), I('B', 17_501, 'Gua', 'Sari'), I('C', 9_999, 'Budi')];
    const r = split_by_item(P('Gua', 'Budi', 'Sari'), items, { tax_amount: 6_111, service_amount: 3_333, discount_amount: 7_777 });
    expect(r.grand_total).toBe(33_333 + 17_501 + 9_999 + 6_111 + 3_333 - 7_777);
    expect(sum(r.people.map((p) => p.total))).toBe(r.grand_total);
    expect(r.people.every((p) => Number.isInteger(p.total))).toBe(true);
  });
  it('item tanpa peserta dilaporkan, tidak ikut total orang', () => {
    const r = split_by_item(P('Gua'), [I('A', 10_000, 'Gua'), I('B', 5_000)], { tax_amount: 1_000 });
    expect(r.unassigned_total).toBe(5_000);
    expect(r.people[0]!.total).toBe(11_000);
    expect(r.grand_total).toBe(11_000);
  });
  it('peserta tanpa item tidak kena pajak/service', () => {
    const r = split_by_item(P('Gua', 'Budi'), [I('A', 10_000, 'Gua')], { tax_amount: 1_100 });
    expect(r.people[1]!.total).toBe(0);
    expect(r.people[0]!.total).toBe(11_100);
  });
  it('diskon tidak boleh melebihi harga item', () => {
    const r = split_by_item(P('Gua'), [I('A', 10_000, 'Gua')], { discount_amount: 99_000 });
    expect(r.people[0]!.total).toBe(0);
  });
  it('id peserta yang sudah dihapus diabaikan', () => {
    const r = split_by_item(P('Gua'), [I('A', 10_000, 'Gua', 'hantu')]);
    expect(r.people[0]!.total).toBe(10_000);
  });
});

describe('teks WhatsApp', () => {
  it('bagi rata', () => {
    const t = whatsapp_text({ mode: 'equal', total: 100_000, names: ['Gua', 'Budi', 'Sari'] });
    expect(t).toBe(
      ['*Split Bill* (bagi rata)', '', `- Gua: ${formatRupiah(33_334)}`, `- Budi: ${formatRupiah(33_333)}`, `- Sari: ${formatRupiah(33_333)}`, '', `Total: ${formatRupiah(100_000)}`].join('\n'),
    );
  });
  it('per item memuat rincian dan total', () => {
    const r = split_by_item(P('Gua', 'Budi'), [I('Nasi', 30_000, 'Gua'), I('Es teh', 10_000, 'Budi')], { tax_amount: 4_000 });
    const t = whatsapp_text({ mode: 'item', result: r });
    expect(t).toContain('*Split Bill* (per item)');
    expect(t).toContain(`*Gua*: ${formatRupiah(33_000)}`);
    expect(t).toContain(`  - Nasi ${formatRupiah(30_000)}`);
    expect(t).toContain(`PPN ${formatRupiah(3_000)}`);
    expect(t).toContain(`Total: ${formatRupiah(44_000)}`);
  });
});
