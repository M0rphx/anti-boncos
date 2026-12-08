import type { Category, CategoryRule, ID, SavingsBucket, TxType } from '../../domain/types';
import { titleCase } from '../../domain/text';
import { DICTIONARY, UNSURE_PHRASES } from './dictionary';

export type MatchedBy = 'user_rule' | 'dictionary' | 'fallback' | 'exact' | 'fuzzy' | 'new_bucket' | 'default_bucket' | 'user';

export interface Classification {
  category?: Category;
  bucket_id?: ID;
  new_bucket_name?: string;
  matched_by: MatchedBy;
  confidence: number;
  needs_confirmation: boolean;
}

export function normalize_keyword(name: string): string {
  const base = name.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').replace(/\s+/g, ' ').trim();
  const stripped = base.replace(/(?<![a-z0-9])(beli|bayar|byr)(?![a-z0-9])/g, ' ').replace(/\s+/g, ' ').trim();
  return stripped || base || name.trim().toLowerCase();
}

export const normalize_bucket_name = (name: string): string =>
  name.toLowerCase().replace(/(?<![a-z0-9])(ke|buat|untuk|utk)(?![a-z0-9])/g, ' ').replace(/\s+/g, ' ').trim() || name.trim().toLowerCase();

const containsPhrase = (haystack: string, phrase: string): boolean => ` ${haystack} `.includes(` ${phrase} `);

function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(previous[j]! + 1, current[j - 1]! + 1, previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = current;
  }
  return previous[b.length]!;
}

export function match_savings_bucket(
  name: string,
  buckets: ReadonlyArray<Pick<SavingsBucket, 'id' | 'normalized_name' | 'archived'>>,
): { bucket_id?: ID; suggestion?: string; kind: 'exact' | 'fuzzy' | 'new' } {
  const target = normalize_bucket_name(name);
  const exact = buckets.find((b) => b.normalized_name === target);
  if (exact) return { bucket_id: exact.id, kind: 'exact' };
  if (target === 'dana darurat' || target === 'darurat') {
    const emergency = buckets.find((b) => !b.archived && b.normalized_name === 'duit darurat');
    if (emergency) return { bucket_id: emergency.id, suggestion: titleCase(target), kind: 'fuzzy' };
  }
  if (target.length >= 5) {
    const near = buckets
      .filter((b) => !b.archived && b.normalized_name.length >= 5)
      .map((b) => ({ b, d: editDistance(target, b.normalized_name) }))
      .filter((x) => x.d <= 2)
      .sort((a, b) => a.d - b.d)[0];
    if (near) return { bucket_id: near.b.id, suggestion: titleCase(target), kind: 'fuzzy' };
  }
  return { suggestion: titleCase(target), kind: 'new' };
}

/** Dipakai Parser: apakah nama ini menunjuk kantong yang sudah ada (termasuk typo tipis dan alias)? */
export const matches_known_bucket = (name: string, known: readonly string[]): boolean =>
  match_savings_bucket(
    name,
    known.map((k) => ({ id: k, normalized_name: normalize_bucket_name(k), archived: false })),
  ).kind !== 'new';

const SPENDING_VERB = /^(bayar|byr|isi|jajan|belanja|top ?up|ongkos|biaya)(?![a-z])/;
const HABIT_SPENDING = /(?<![a-z])(rokok|sabun|sampo|shampoo|odol|deterjen|netflix|spotify|nonton|bioskop|diamond)(?![a-z])/;

/**
 * Dipakai Parser sebagai rem: niat nabung tidak boleh menular ke jajan/tagihan harian.
 * Barang belanja yang lazim jadi target tabungan (hape, sepatu) tidak dianggap konsumsi.
 */
export function looks_like_consumption(text: string): boolean {
  const s = text.toLowerCase().trim();
  if (SPENDING_VERB.test(s) || HABIT_SPENDING.test(s)) return true;
  const hit = lookupDictionary(s);
  // Bobot 1 di belanja = nama toko (indomaret, shopee).
  return Boolean(hit) && (hit!.category !== 'belanja_lifestyle' || hit!.weight === 1);
}

function findRule(keyword: string, type: TxType, rules: readonly CategoryRule[]): CategoryRule | undefined {
  const own = rules.filter((r) => r.target_type === type);
  return (
    own.find((r) => r.keyword === keyword) ??
    own
      .filter((r) => r.match === 'contains' && containsPhrase(keyword, r.keyword))
      .sort((a, b) => b.keyword.length - a.keyword.length)[0]
  );
}

function lookupDictionary(name: string) {
  const haystack = name.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').replace(/\s+/g, ' ').trim();
  return DICTIONARY.filter((e) => containsPhrase(haystack, e.phrase)).sort(
    (a, b) => b.weight - a.weight || b.phrase.length - a.phrase.length,
  )[0];
}

export function classify_transaction_or_saving(
  item: { type: TxType; item_name: string; target_bucket?: string | null },
  ctx: { rules: readonly CategoryRule[]; buckets: readonly SavingsBucket[] },
): Classification {
  if (item.type === 'income') return { matched_by: 'fallback', confidence: 1, needs_confirmation: false };
  const keyword = normalize_keyword(item.item_name);
  const rule = findRule(keyword, item.type, ctx.rules);

  if (item.type === 'expense') {
    if (rule?.category) return { category: rule.category, matched_by: 'user_rule', confidence: 1, needs_confirmation: false };
    const hit = lookupDictionary(item.item_name);
    if (hit) {
      const unsure = UNSURE_PHRASES.has(hit.phrase);
      return { category: hit.category, matched_by: 'dictionary', confidence: unsure ? 0.4 : 0.95, needs_confirmation: unsure };
    }
    return { category: 'lainnya', matched_by: 'fallback', confidence: 0.2, needs_confirmation: true };
  }

  if (rule?.bucket_id && ctx.buckets.some((b) => b.id === rule.bucket_id && !b.archived)) {
    return { bucket_id: rule.bucket_id, matched_by: 'user_rule', confidence: 1, needs_confirmation: false };
  }
  if (!item.target_bucket) {
    const fallback = ctx.buckets.find((b) => b.is_default_sweep);
    return {
      ...(fallback ? { bucket_id: fallback.id } : { new_bucket_name: 'Duit Darurat' }),
      matched_by: 'default_bucket',
      confidence: 0.4,
      needs_confirmation: true,
    };
  }
  const match = match_savings_bucket(item.target_bucket, ctx.buckets);
  if (match.kind === 'exact') return { bucket_id: match.bucket_id, matched_by: 'exact', confidence: 1, needs_confirmation: false };
  if (match.kind === 'fuzzy') {
    return { bucket_id: match.bucket_id, new_bucket_name: undefined, matched_by: 'fuzzy', confidence: 0.6, needs_confirmation: true };
  }
  return { new_bucket_name: match.suggestion, matched_by: 'new_bucket', confidence: 0.9, needs_confirmation: true };
}

/** Pure: hasilnya disimpan oleh service tulis setelah user konfirmasi. */
export function learn_from_correction(
  item: { type: TxType; item_name: string },
  correction: { category?: Category; bucket_id?: ID },
  rules: readonly CategoryRule[],
  ctx: { now: string; newId: () => ID },
): CategoryRule[] {
  const keyword = normalize_keyword(item.item_name);
  if (!keyword) return [...rules];
  const existing = rules.find((r) => r.keyword === keyword && r.target_type === item.type);
  const next: CategoryRule = {
    id: existing?.id ?? ctx.newId(),
    keyword,
    // Setoran hanya exact: rule "nabung" tidak boleh membajak "nabung beli hape".
    match: item.type === 'expense' ? 'contains' : 'exact',
    target_type: item.type,
    ...(item.type === 'expense' ? { category: correction.category } : { bucket_id: correction.bucket_id }),
    hits: (existing?.hits ?? 0) + 1,
    updated_at: ctx.now,
  };
  return [...rules.filter((r) => r !== existing), next];
}
