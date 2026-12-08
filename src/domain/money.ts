export const MAX_AMOUNT = 1_000_000_000_000;

export function formatRupiah(n: number): string {
  const digits = Math.abs(Math.trunc(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${n < 0 ? '-' : ''}Rp${digits}`;
}

export const isAmount = (n: unknown): n is number => Number.isInteger(n) && (n as number) > 0 && (n as number) <= MAX_AMOUNT;
export const isMoneyOrZero = (n: unknown): n is number => n === 0 || isAmount(n);

export interface CurrencyParse {
  amount: number | null;
  candidates: number[];
  confidence: number;
  matched: string;
  /** Posisi teks nominal, dipakai untuk membuang nominal dari nama item. */
  spans: Array<[number, number]>;
  needsConfirmation: boolean;
  issue?: 'missing_amount' | 'ambiguous_amount' | 'invalid_amount';
}

interface Found {
  start: number;
  end: number;
  value: number;
  strong: boolean; // bersufiks / berawalan Rp / kata nominal
  bare?: number; // angka mentah tanpa sufiks
  alternatives?: number[];
  confirm?: boolean;
}

const SUFFIX: Record<string, number> = { rb: 1e3, ribu: 1e3, k: 1e3, jt: 1e6, juta: 1e6 };
const UNIT_AFTER = /^\s*(kg|gr|gram|g|gb|mb|liter|ltr|l|ml|cm|km|pcs|pax|hari|bulan|bln|minggu|jam|menit|tahun|thn|orang|bungkus|porsi|cup|botol|buah|biji|%)(?![a-z])/;

function plainNumber(raw: string): number {
  // "25.000", "Rp25,000", "1.500.000,00"
  const grouped = raw.match(/^(\d{1,3}(?:[.,]\d{3})+)(?:[.,]\d{1,2})?$/);
  if (grouped) return Number(grouped[1]!.replace(/[.,]/g, ''));
  return Math.round(Number(raw.replace(',', '.')));
}

/* ------------------------------------------------------- ekspresi hitung */

const OPERAND = String.raw`(?:rp\.?\s*)?\d+(?:[.,]\d+)*(?:\s*(?:ribu|rb|juta|jt|k)(?![a-wy-z]))?`;
const EXPRESSION = new RegExp(String.raw`(?<![a-z0-9.,])${OPERAND}(?:\s*(?:[*×/+\-]|x(?=\s*\d))\s*${OPERAND})+`, 'g');
const OPERATOR_OR_OPERAND = new RegExp(String.raw`(${OPERAND})|([*×/+\-]|x)`, 'g');

interface Operand {
  value: number;
  /** Nominal uang (bersufiks, Rp, atau ribuan), bukan sekadar pengali. */
  money: boolean;
}

function parse_operand(raw: string): Operand | null {
  const m = raw.trim().match(/^(rp\.?\s*)?(\d+(?:[.,]\d+)*)\s*(ribu|rb|juta|jt|k)?$/);
  if (!m) return null;
  const [, rp, num, suffix] = m;
  if (suffix) {
    if (/^\d{1,3}([.,]\d{3})+$/.test(num!)) return null; // "1.500k" ambigu: biar jalur biasa yang menanyakan
    return { value: Number(num!.replace(',', '.')) * SUFFIX[suffix]!, money: true };
  }
  if (rp) return { value: plainNumber(num!), money: true };
  if (/^\d{1,3}(\.\d{3})+$/.test(num!)) return { value: plainNumber(num!), money: true };
  if (/^[1-9]\d{3,8}$/.test(num!)) return { value: Number(num), money: true };
  const value = Number(num!.replace(',', '.'));
  return Number.isFinite(value) ? { value, money: false } : null;
}

/**
 * Menghitung "22rb*2", "135rb/3", "15rb+8rb", "50rb-5rb" (urutan operator biasa: * / dulu, lalu + -).
 * Null bila bentuknya bukan perhitungan uang yang masuk akal, supaya teks biasa tidak salah baca.
 */
export function evaluate_expression(text: string): number | null {
  const tokens = [...text.toLowerCase().matchAll(OPERATOR_OR_OPERAND)].map((m) => (m[1] !== undefined ? parse_operand(m[1]) : (m[2] as string)));
  if (tokens.length < 3 || tokens.some((t) => t === null)) return null;

  const terms: Array<{ sign: 1 | -1; factors: Operand[]; ops: string[] }> = [{ sign: 1, factors: [], ops: [] }];
  let expectOperand = true;
  for (const token of tokens as Array<Operand | string>) {
    if (typeof token === 'string') {
      if (expectOperand) return null;
      if (token === '+' || token === '-') terms.push({ sign: token === '-' ? -1 : 1, factors: [], ops: [] });
      else terms[terms.length - 1]!.ops.push(token);
      expectOperand = true;
    } else {
      if (!expectOperand) return null;
      terms[terms.length - 1]!.factors.push(token);
      expectOperand = false;
    }
  }
  if (expectOperand) return null;

  let total = 0;
  for (const term of terms) {
    const moneyCount = term.factors.filter((f) => f.money).length;
    if (moneyCount !== 1) return null; // tepat satu nominal per suku; pengali tidak boleh uang
    const first = term.factors[0]!;
    // "2x 28rb" tetap jumlah porsi (jalur QUANTITY); "x" hanya sah dengan nominal di depan.
    if (term.ops.includes('x') && !first.money) return null;
    // Pembagi tidak boleh uang ("3/135rb").
    if (term.ops.includes('/') && !first.money) return null;
    let value = first.value;
    term.ops.forEach((op, i) => {
      const next = term.factors[i + 1]!.value;
      if (op === '/') value = value / next; // bagi nol -> Infinity -> ditolak sebagai nominal tidak valid
      else value *= next;
    });
    total += term.sign * value;
  }
  return Number.isFinite(total) ? Math.round(total) : Number.NaN;
}

/** Posisi ekspresi hitung yang valid di teks (huruf kecil). Dipakai parser untuk tidak memecah di tanda "+". */
export function find_expressions(text: string): Array<{ start: number; end: number; value: number }> {
  const out: Array<{ start: number; end: number; value: number }> = [];
  for (const m of text.matchAll(EXPRESSION)) {
    const value = evaluate_expression(m[0]);
    if (value !== null) out.push({ start: m.index, end: m.index + m[0].length, value });
  }
  return out;
}

function collect(text: string): Found[] {
  const found: Found[] = [];
  const taken = (s: number, e: number) => found.some((f) => s < f.end && e > f.start);
  const push = (f: Found) => {
    if (!taken(f.start, f.end)) found.push(f);
  };

  // Ekspresi hitung dulu, supaya operatornya tidak terbaca sebagai nominal negatif atau pemisah.
  for (const e of find_expressions(text)) push({ start: e.start, end: e.end, value: e.value, strong: true });

  // Kata nominal: "setengah juta", "1 setengah juta", "sejuta", "seribu"
  for (const m of text.matchAll(/(?<![a-z0-9])(?:(\d+)\s+)?setengah\s+(juta|jt)(?![a-z])/g)) {
    push({ start: m.index, end: m.index + m[0].length, value: Math.round((Number(m[1] ?? 0) + 0.5) * 1e6), strong: true });
  }
  for (const m of text.matchAll(/(?<![a-z])(sejuta|seribu|serebu)(?![a-z])/g)) {
    push({ start: m.index, end: m.index + m[0].length, value: m[1] === 'sejuta' ? 1e6 : 1e3, strong: true });
  }

  // Majemuk: "1jt 200rb", "1jt500rb", "1jt500", "2jt5"
  const compound = /(?<![a-z0-9.,])(rp\.?\s*)?(\d+(?:[.,]\d+)?)\s*(?:jt|juta)(?:\s*(\d{1,3})\s*(?:rb|ribu|k)(?![a-z])|(\d{1,3})(?![a-z0-9.,])|\s+(\d{3})(?![a-z0-9.,]))/g;
  for (const m of text.matchAll(compound)) {
    const [, , major, withSuffix, glued, spaced] = m;
    const base = Math.round(Number(major!.replace(',', '.')) * 1e6);
    let value: number;
    let confirm = false;
    if (withSuffix) value = base + Number(withSuffix) * 1e3;
    else if (glued) {
      value = base + Number(glued.padEnd(3, '0')) * 1e3; // 1jt500 = 1.500.000, 2jt5 = 2.500.000
      confirm = glued.length < 3;
    } else {
      if (UNIT_AFTER.test(text.slice(m.index + m[0].length))) continue;
      value = base + Number(spaced) * 1e3;
      confirm = true;
    }
    push({ start: m.index, end: m.index + m[0].length, value, strong: true, confirm });
  }

  // Bersufiks: "28rb", "1,5 juta", "1.500k"
  const suffixed = /(?<![a-z0-9.,])(-)?(rp\.?\s*)?(\d+(?:[.,]\d+)*)\s*(ribu|rb|juta|jt|k)(?![a-z])/g;
  for (const m of text.matchAll(suffixed)) {
    const [whole, minus, , num, suf] = m;
    const mult = SUFFIX[suf!]!;
    const span = { start: m.index, end: m.index + whole.length, strong: true };
    if (/^\d{1,3}([.,]\d{3})+$/.test(num!)) {
      // "1.500k": 1.500 (ribuan) atau 1,5 (desimal)?
      const asThousands = Number(num!.replace(/[.,]/g, '')) * mult;
      const asDecimal = Math.round(Number(num!.replace(',', '.')) * mult);
      const alternatives = Number.isFinite(asDecimal) ? [asDecimal, asThousands] : [asThousands];
      push({ ...span, value: asThousands, alternatives: alternatives.length > 1 ? alternatives : undefined });
    } else {
      const value = Math.round(Number(num!.replace(',', '.')) * mult);
      push({ ...span, value: minus ? -value : value });
    }
  }

  // Tanpa sufiks: "25.000", "Rp5000", "parkir 5"
  const bare = /(?<![a-z0-9.,])(-)?(rp\.?\s*)?(\d+(?:[.,]\d+)*)(?![a-z0-9])/g;
  for (const m of text.matchAll(bare)) {
    const [whole, minus, rp, num] = m;
    const end = m.index + whole.length;
    if (!rp && UNIT_AFTER.test(text.slice(end))) continue;
    const value = plainNumber(num!) * (minus ? -1 : 1);
    push({ start: m.index, end, value, strong: Boolean(rp), bare: value });
  }

  return found.sort((a, b) => a.start - b.start);
}

/** "kopi 2x 28rb": jumlah porsi, bukan nominal. */
const QUANTITY = /(?<![a-z0-9])(?:(\d{1,2})\s*x|x\s*(\d{1,2}))(?![a-z0-9])/;

export function parse_indonesian_currency(segment: string): CurrencyParse {
  const original = segment.toLowerCase();
  const expressions = find_expressions(original);
  const overlaps = (start: number, end: number) => expressions.some((e) => start < e.end && end > e.start);
  const qty = [...original.matchAll(new RegExp(QUANTITY.source, 'g'))].find((m) => !overlaps(m.index, m.index + m[0].length)) ?? null;
  // Kosongkan penanda jumlah tanpa menggeser index.
  const text = qty ? original.slice(0, qty.index) + ' '.repeat(qty[0].length) + original.slice(qty.index + qty[0].length) : original;
  const all = collect(text);
  const strong = all.filter((f) => f.strong);
  const result = (r: Partial<CurrencyParse>, used: Found[]): CurrencyParse => ({
    amount: null,
    candidates: [],
    confidence: 0,
    needsConfirmation: false,
    spans: used.map((f) => [f.start, f.end]),
    matched: used.map((f) => segment.slice(f.start, f.end)).join(' '),
    ...r,
  });

  let pool = strong;
  if (pool.length === 0) pool = all.filter((f) => Math.abs(f.value) >= 1000 || f.value <= 0);
  if (pool.length === 0) {
    if (all.length === 0) return result({ issue: 'missing_amount' }, []);
    const last = all[all.length - 1]!;
    // "parkir 5": tawarkan 5.000 atau 5
    return result({ candidates: [last.value * 1000, last.value], confidence: 0.3, issue: 'ambiguous_amount' }, [last]);
  }
  if (pool.length > 1) {
    const values = [...new Set(pool.map((f) => f.value).filter((v) => v > 0))];
    return result({ candidates: values, confidence: 0.4, issue: 'ambiguous_amount' }, pool);
  }

  const f = pool[0]!;
  if (f.alternatives) return result({ candidates: f.alternatives, confidence: 0.4, issue: 'ambiguous_amount' }, [f]);
  if (!isAmount(f.value)) return result({ confidence: 0, issue: 'invalid_amount' }, [f]);

  const quantity = Number(qty?.[1] ?? qty?.[2] ?? 1);
  if (quantity > 1) {
    return result({ amount: f.value, candidates: [f.value, f.value * quantity], confidence: 0.7, needsConfirmation: true }, [f]);
  }
  if (f.confirm) return result({ amount: f.value, candidates: [f.value], confidence: 0.6, needsConfirmation: true }, [f]);
  return result({ amount: f.value, candidates: [f.value], confidence: f.strong ? 0.98 : 0.9 }, [f]);
}

/** Posisi semua nominal bersufiks/Rp/kata, untuk memecah "kopi 28rb parkir 5rb". */
export function strongAmountSpans(segment: string): Array<[number, number]> {
  return collect(segment.toLowerCase())
    .filter((f) => f.strong)
    .map((f) => [f.start, f.end]);
}

export const hasAnyNumber = (segment: string): boolean => collect(segment.toLowerCase()).length > 0;

/**
 * Untuk field nominal yang diketik manual: angka polos dipakai apa adanya,
 * selain itu ("54rb", "1,5jt") lewat parser.
 */
export function parse_amount_field(value: string): number | null {
  const text = value.trim().toLowerCase().replace(/^rp\.?\s*/, '');
  if (text === '') return null;
  // Hanya digit dan pemisah: semua pemisah = ribuan, supaya "28.000" + "0" tetap kebaca 280000.
  if (/^\d[\d.,]*$/.test(text)) {
    const withoutCents = /^\d{1,3}(\.\d{3})+,\d{2}$|^\d{1,3}(,\d{3})+\.\d{2}$/.test(text) ? text.slice(0, -3) : text;
    return Number(withoutCents.replace(/[.,]/g, ''));
  }
  const parsed = parse_indonesian_currency(text);
  const leftover = parsed.spans.reduce((acc, [s, e]) => acc - (e - s), text.length);
  return parsed.amount !== null && leftover === 0 ? parsed.amount : null;
}
