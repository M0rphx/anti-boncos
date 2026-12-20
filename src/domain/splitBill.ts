// Split bill: fungsi murni, tidak menyentuh AppState. Semua angka Rupiah bulat.
import { formatRupiah } from './money';

export const SELF = 'Gua';
export const MAX_PEOPLE = 30;

export interface SplitItem {
  id: string;
  name: string;
  price: number;
  participantIds: string[];
}

export interface Participant {
  id: string;
  name: string;
}

export interface Extras {
  tax_amount: number;
  service_amount: number;
  discount_amount: number;
}

export interface PersonShare {
  id: string;
  name: string;
  subtotal: number;
  tax: number;
  service: number;
  discount: number;
  total: number;
  items: { name: string; amount: number }[];
}

export interface ItemSplitResult {
  people: PersonShare[];
  items_total: number;
  grand_total: number;
  /** Harga item yang belum dibagi ke siapa pun; tidak ikut ke total orang. */
  unassigned_total: number;
  extras: Extras;
}

const whole = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0);

/**
 * Bagi `amount` mengikuti `weights` (largest remainder). Jumlah hasil selalu persis `amount`
 * selama ada bobot positif; sisa Rp1 diberikan ke pecahan terbesar, seri -> urutan awal.
 */
export function allocate_proportional(amount: number, weights: number[]): number[] {
  const total = whole(amount);
  const w = weights.map((x) => (x > 0 ? x : 0));
  const sum = w.reduce((a, b) => a + b, 0);
  if (total === 0 || sum === 0) return w.map(() => 0);
  const raw = w.map((x) => (total * x) / sum);
  const out = raw.map(Math.floor);
  let left = total - out.reduce((a, b) => a + b, 0);
  const order = raw
    .map((r, i) => ({ i, frac: r - Math.floor(r), eligible: (w[i] ?? 0) > 0 }))
    .filter((x) => x.eligible)
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; left > 0; k = (k + 1) % order.length, left--) out[order[k]!.i]!++;
  return out;
}

/** Bagi rata: sisa Rp1 diberikan ke orang-orang pertama, jumlah persis total. */
export function split_equal(total: number, people: number): number[] {
  const n = Math.floor(people);
  if (!(n >= 1)) return [];
  const t = whole(total);
  const base = Math.floor(t / n);
  const rest = t - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < rest ? 1 : 0));
}

export function split_by_item(participants: Participant[], items: SplitItem[], extras: Partial<Extras> = {}): ItemSplitResult {
  const ids = new Set(participants.map((p) => p.id));
  const subtotal = new Map<string, number>(participants.map((p) => [p.id, 0]));
  const lines = new Map<string, { name: string; amount: number }[]>(participants.map((p) => [p.id, []]));
  let items_total = 0;
  let unassigned_total = 0;

  for (const item of items) {
    const price = whole(item.price);
    items_total += price;
    const who = [...new Set(item.participantIds)].filter((id) => ids.has(id));
    if (!who.length) {
      unassigned_total += price;
      continue;
    }
    const shares = split_equal(price, who.length);
    who.forEach((id, i) => {
      const share = shares[i] ?? 0;
      subtotal.set(id, (subtotal.get(id) ?? 0) + share);
      lines.get(id)?.push({ name: item.name, amount: share });
    });
  }

  const assigned = items_total - unassigned_total;
  const tax_amount = whole(extras.tax_amount ?? 0);
  const service_amount = whole(extras.service_amount ?? 0);
  // Diskon tidak boleh melebihi harga item yang sudah terbagi.
  const discount_amount = Math.min(whole(extras.discount_amount ?? 0), assigned);
  const weights = participants.map((p) => subtotal.get(p.id) ?? 0);
  const tax = allocate_proportional(tax_amount, weights);
  const service = allocate_proportional(service_amount, weights);
  const discount = allocate_proportional(discount_amount, weights);

  const people = participants.map<PersonShare>((p, i) => ({
    id: p.id,
    name: p.name,
    subtotal: weights[i] ?? 0,
    tax: tax[i] ?? 0,
    service: service[i] ?? 0,
    discount: discount[i] ?? 0,
    total: (weights[i] ?? 0) + (tax[i] ?? 0) + (service[i] ?? 0) - (discount[i] ?? 0),
    items: lines.get(p.id) ?? [],
  }));
  const sub_sum = weights.reduce((a, b) => a + b, 0);
  const has_weight = sub_sum > 0;
  return {
    people,
    items_total,
    unassigned_total,
    grand_total: has_weight ? assigned + tax_amount + service_amount - discount_amount : 0,
    extras: { tax_amount: has_weight ? tax_amount : 0, service_amount: has_weight ? service_amount : 0, discount_amount },
  };
}

export type SplitSummary =
  | { mode: 'equal'; total: number; names: string[] }
  | { mode: 'item'; result: ItemSplitResult };

/** Teks rapi untuk ditempel ke WhatsApp (*bold* versi WA). */
export function whatsapp_text(summary: SplitSummary, title = 'Split Bill'): string {
  const out: string[] = [];
  if (summary.mode === 'equal') {
    const parts = split_equal(summary.total, summary.names.length);
    out.push(`*${title}* (bagi rata)`, '');
    summary.names.forEach((n, i) => out.push(`- ${n}: ${formatRupiah(parts[i] ?? 0)}`));
    out.push('', `Total: ${formatRupiah(summary.total)}`);
    return out.join('\n');
  }
  const r = summary.result;
  out.push(`*${title}* (per item)`, '');
  for (const p of r.people) {
    if (p.total <= 0 && !p.items.length) continue;
    out.push(`*${p.name}*: ${formatRupiah(p.total)}`);
    for (const it of p.items) out.push(`  - ${it.name} ${formatRupiah(it.amount)}`);
    const extra: string[] = [];
    if (p.tax) extra.push(`PPN ${formatRupiah(p.tax)}`);
    if (p.service) extra.push(`Service ${formatRupiah(p.service)}`);
    if (p.discount) extra.push(`Diskon -${formatRupiah(p.discount)}`);
    if (extra.length) out.push(`  - ${extra.join(', ')}`);
  }
  out.push('', `Total: ${formatRupiah(r.grand_total)}`);
  if (r.unassigned_total > 0) out.push(`(Belum terbagi: ${formatRupiah(r.unassigned_total)})`);
  return out.join('\n');
}
