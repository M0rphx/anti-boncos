import { find_expressions, hasAnyNumber, parse_indonesian_currency, strongAmountSpans, type CurrencyParse } from '../../domain/money';
import { addDays } from '../../domain/period';
import { titleCase } from '../../domain/text';
import type { LocalDate, TxType } from '../../domain/types';
import { looks_like_consumption, matches_known_bucket } from '../categorizer';

export const MAX_INPUT = 1000;
const MAX_SEGMENTS = 40;

export type ParseIssueCode = 'missing_amount' | 'ambiguous_amount' | 'invalid_amount' | 'unsupported_intent' | 'maybe_saving' | 'input_too_long';

export interface ParsedItem {
  temp_id: string;
  type: TxType;
  item_name: string;
  amount: number | null;
  candidates: number[];
  needs_amount_confirmation: boolean;
  target_bucket: string | null;
  local_date: LocalDate;
  timestamp: string;
  confidence: number;
  raw_segment: string;
  issues: ParseIssueCode[];
}

export interface ParseResult {
  items: ParsedItem[];
  issues: Array<{ code: ParseIssueCode; segment: string; message: string }>;
}

const SAVING = /(?<![a-z])(nabung|nabungin|menabung|tabung(?!\s*(?:gas|elpiji|lpg|oksigen|\d+\s*kg(?![a-z])))|sisihin|sisihkan|setor(?:an)?\s+(?:ke\s+)?tabungan|simpen\s+ke|simpan\s+ke)(?![a-z])/;
const GAS_CYLINDER = /(?<![a-z])(isi|beli|tukar|ganti)\s+tabung(?![a-z])/;
/** Gaji pokok = THP: diatur lewat Edit THP, bukan dicatat sebagai transaksi. */
const SALARY = /^(?:(?:kemarin|kemaren|tadi|barusan|kmrn)\s+)*(gajian|gaji\s+(?:masuk|cair))(?![a-z])/;
/**
 * Pemasukan tambahan. Hanya dikenali di AWAL segmen ("freelance desain 500rb", "dapet duit 200rb"),
 * supaya "kasih thr ponakan 200rb" atau "tiket masuk 20rb" tetap pengeluaran.
 */
const EXTRA_INCOME =
  /^(?:(?:kemarin|kemaren|tadi|barusan|kmrn)\s+)*(?:(?:hasil|dari|ada)\s+)?(?:(?:dapet|dapat|dpt|terima)(?!\s+kasih)(?![a-z])|(?:freelancer?|pemasukan|bonus|komisi|thr|cuan|jualan|refund|cashback|(?:duit|uang|dana)\s+masuk|masuk(?!\s+angin))(?![a-z]))/;
const WITHDRAW = /(?<![a-z])(tarik|ambil|pakai|pake|cairin|cairkan)(?![a-z])/;
const VAULT_WORDS = /(?<![a-z])(tabungan|duit darurat|dana darurat)(?![a-z])/;

/** "kopi 28rb parkir 5rb" (tanpa koma) dipecah per nominal, hanya untuk gaya nama-dulu. */
function splitRunOn(segment: string): string[] {
  const spans = strongAmountSpans(segment);
  if (spans.length < 2) return [segment];
  const gaps = spans.map(([start], i) => segment.slice(i === 0 ? 0 : spans[i - 1]![1], start));
  if (!gaps.every((g) => /[a-z]{2,}/i.test(g))) return [segment];
  return spans.map(([, end], i) => segment.slice(i === 0 ? 0 : spans[i - 1]![1], i === spans.length - 1 ? undefined : end).trim());
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 'dan' menyambung kalimat, 'list' hanya menjajarkan, 'break' (baris baru, ";") memutus konteks. */
type Link = 'start' | 'list' | 'dan' | 'break';
const LINK_STRENGTH: Record<Link, number> = { start: 0, list: 1, dan: 2, break: 3 };
// Koma diapit angka ("1,5jt") bukan pemisah.
const DELIMITER = /\n|;|\+|\s+dan\s+|\s+terus\s+|,(?!\d)|(?<!\d),/gi;

interface Part {
  text: string;
  link: Link;
  /** Teks pemisah asli, dipakai kalau potongan digabung lagi. */
  glue: string;
}

export interface Segment {
  text: string;
  link: Link;
  intent: TxType | 'unsupported';
  /** Niat nabung diwarisi dari segmen sebelumnya. */
  inherited: boolean;
}

const linkOf = (delimiter: string): Link => (/[\n;]/.test(delimiter) ? 'break' : /dan/i.test(delimiter) ? 'dan' : 'list');

function tokenize(raw: string, knownBuckets: string[]): Part[] {
  // Nama kantong yang mengandung pemisah ("Jalan dan Jajan") tidak boleh terbelah.
  const protectedSpans: Array<readonly [number, number]> = knownBuckets
    .filter((name) => name.search(DELIMITER) >= 0)
    .flatMap((name) => [...raw.matchAll(new RegExp(escapeRegex(name), 'gi'))].map((m) => [m.index, m.index + m[0].length] as const));

  // "jajan 15rb+8rb": "+" yang mengapit dua nominal adalah tambah, bukan pemisah item.
  protectedSpans.push(...find_expressions(raw.toLowerCase()).map((e) => [e.start, e.end] as const));

  const parts: Part[] = [];
  let cursor = 0;
  let end = 0; // akhir potongan terakhir; glue = semua teks asli sesudahnya, termasuk spasi
  let link: Link = 'start';
  const push = (until: number) => {
    const slice = raw.slice(cursor, until);
    const text = slice.trim();
    if (text === '') return;
    const start = cursor + slice.indexOf(text);
    const glue = raw.slice(end, start);
    splitRunOn(text).forEach((piece, i) => parts.push(i === 0 ? { text: piece, link, glue } : { text: piece, link: 'list', glue: ' ' }));
    end = start + text.length;
    link = 'start';
  };
  for (const m of raw.matchAll(DELIMITER)) {
    if (protectedSpans.some(([from, to]) => m.index >= from && m.index < to)) continue;
    push(m.index);
    const kind = linkOf(m[0]);
    if (LINK_STRENGTH[kind] > LINK_STRENGTH[link]) link = kind;
    cursor = m.index + m[0].length;
  }
  push(raw.length);
  return parts;
}

/** Sisa teks setelah nominal dan keterangan waktu dibuang; kosong berarti tidak menyebut apa pun. */
const nameOnly = (text: string): string => extract_item_and_bucket(text, 'expense', parse_indonesian_currency(text).spans).item_name;

function inherits_saving(text: string, link: Link, previous: Segment, knownBuckets: string[]): boolean {
  if (previous.intent !== 'saving_deposit' || link === 'break') return false;
  const bucket = extract_item_and_bucket(text, 'saving_deposit', parse_indonesian_currency(text).spans).target_bucket;
  if (!bucket) return false;
  if (matches_known_bucket(bucket, knownBuckets)) return true;
  if (looks_like_consumption(nameOnly(text))) return false;
  return link === 'dan' || !hasAnyNumber(previous.text);
}

/**
 * Memecah input jadi segmen beserta niatnya.
 * Potongan tanpa nominal hanya digabung ke depan untuk pengeluaran ("nasi dan ayam 25rb");
 * setoran tabungan selalu berdiri sendiri, satu per kantong.
 */
export function segment_input(raw: string, knownBuckets: string[] = []): Segment[] {
  const parts = tokenize(raw, knownBuckets);
  const segments: Segment[] = [];
  let held: Part | null = null;

  parts.forEach((part, i) => {
    const text: string = held ? held.text + part.glue + part.text : part.text;
    const link: Link = held ? held.link : part.link;
    const glue: string = held ? held.glue : part.glue;
    held = null;
    const previous = segments[segments.length - 1];

    // "nabung hape, 500rb": nominal susulan milik segmen sebelumnya, bukan setoran kedua.
    if (previous && link !== 'break' && !hasAnyNumber(previous.text) && hasAnyNumber(text) && nameOnly(text) === '') {
      previous.text += glue + text;
      return;
    }

    let intent = detect_intent(text, knownBuckets);
    const inherited = intent === 'expense' && previous !== undefined && inherits_saving(text, link, previous, knownBuckets);
    if (inherited) intent = 'saving_deposit';

    const next = parts[i + 1];
    if (next && next.link !== 'break' && !hasAnyNumber(text)) {
      const onlyTimeWords = nameOnly(text) === '';
      const onlyVerb = intent === 'saving_deposit' && !extract_item_and_bucket(text, intent, []).target_bucket;
      const spendingName = intent !== 'saving_deposit' && detect_intent(next.text, knownBuckets) !== 'saving_deposit';
      if (onlyTimeWords || onlyVerb || spendingName) {
        // "nabung dan beli hape": kata "dan" setelah kata kerja bukan bagian nama kantong.
        if (onlyVerb) next.glue = ' ';
        held = { text, link, glue };
        return;
      }
    }
    segments.push({ text, link, intent, inherited });
  });
  return segments;
}

export const split_input_segments = (raw: string, knownBuckets: string[] = []): string[] =>
  segment_input(raw, knownBuckets).map((s) => s.text);

export function detect_intent(segment: string, knownBuckets: string[] = []): TxType | 'unsupported' {
  const s = segment.toLowerCase().trim();
  if (SALARY.test(s)) return 'unsupported';
  if (WITHDRAW.test(s)) {
    const namesBucket = knownBuckets.some((b) => new RegExp(`(?<![a-z0-9])${escapeRegex(b.toLowerCase())}(?![a-z0-9])`).test(s));
    if (VAULT_WORDS.test(s) || namesBucket) return 'unsupported';
  }
  if (EXTRA_INCOME.test(s)) return 'income';
  if (SAVING.test(s) && !GAS_CYLINDER.test(s)) return 'saving_deposit';
  return 'expense';
}

export function resolve_relative_date(segment: string, today: LocalDate): LocalDate {
  const s = segment.toLowerCase();
  if (/(?<![a-z])(kemarin lusa|kemaren lusa|lusa kemarin)(?![a-z])/.test(s)) return addDays(today, -2);
  if (/(?<![a-z])(kemarin|kemaren|kmrn|kmarin)(?![a-z])/.test(s)) return addDays(today, -1);
  return today;
}

const DATE_WORDS = /(?<![a-z])(kemarin lusa|kemaren lusa|lusa kemarin|kemarin|kemaren|kmrn|kmarin|hari ini|barusan|tadi pagi|tadi siang|tadi malam|tadi)(?![a-z])/gi;
const TRAILING_FILLER = /(?:\s+|^)(seharga|harga|sebesar|senilai|rp\.?|aja|doang|nih|dulu|lagi)$/i;

const tidy = (s: string): string => {
  let out = s.replace(/\s+/g, ' ').replace(/^[\s\-:=.,@]+|[\s\-:=.,@]+$/g, '');
  for (let prev = ''; prev !== out; ) {
    prev = out;
    out = out.replace(TRAILING_FILLER, '').replace(/[\s\-:=.,@]+$/g, '');
  }
  return out;
};

/** Keterangan pembagian nominal, bukan bagian dari nama kantong. */
const SHARE_WORDS = /(?<![a-z])(masing[\s-]*masing|masing2|per kantong|tiap kantong|tiap|juga|totalnya|total|dibagi(\s+(dua|2|rata))?|bagi\s+(dua|2|rata))(?![a-z0-9])/gi;
/** Nominal bersama yang jelas berupa total tidak boleh disalin utuh ke tiap kantong. */
const SPLIT_TOTAL = /(?<![a-z])(total|totalnya|dibagi|bagi\s+(dua|2|rata))(?![a-z])/i;

export function extract_item_and_bucket(
  segment: string,
  intent: TxType,
  spans: CurrencyParse['spans'],
): { item_name: string; target_bucket: string | null } {
  let rest = '';
  let cursor = 0;
  for (const [start, end] of spans) {
    rest += segment.slice(cursor, start) + ' ';
    cursor = end;
  }
  rest += segment.slice(cursor);
  const withoutDate = rest.replace(DATE_WORDS, ' ');
  if (intent !== 'saving_deposit') return { item_name: tidy(withoutDate), target_bucket: null };
  const item_name = tidy(withoutDate.replace(SHARE_WORDS, ' '));

  const bucket = tidy(
    item_name
      .toLowerCase()
      .replace(new RegExp(SAVING.source, 'g'), ' ')
      .replace(/(?<![a-z])(duit|uang)(?=\s*$|\s+(?:ke|buat|untuk|utk|di)(?![a-z]))/g, ' ')
      .replace(/(?<![a-z])(ke|buat|untuk|utk|di|dalam|kantong|tabungan)(?![a-z])/g, ' '),
  );
  return { item_name, target_bucket: bucket ? titleCase(bucket) : null };
}

const MESSAGES: Partial<Record<ParseIssueCode, string>> = {
  unsupported_intent: 'Ini penarikan tabungan atau gaji. Pakai tab Tabungan (Pakai/Cairkan) atau Edit THP. Pemasukan tambahan: tulis "freelance desain 500rb".',
  input_too_long: `Maksimal ${MAX_INPUT} karakter sekali catat.`,
};

interface Draft extends Segment {
  money: CurrencyParse;
  /** Nominal sendiri sudah dipakai untuk membuang teks nominal dari nama. */
  spans: CurrencyParse['spans'];
  date: LocalDate | null;
  /** Setoran yang berbagi satu nominal punya nomor grup yang sama. */
  group: number;
}

/**
 * "nabung A dan B 500rb": setoran tanpa angka mengambil nominal dari setoran berikutnya yang tersambung.
 * Hanya mundur; nominal di depan tidak pernah disalin ke belakang.
 */
function share_amounts(drafts: Draft[]): void {
  for (let i = drafts.length - 2; i >= 0; i--) {
    const current = drafts[i]!;
    const next = drafts[i + 1]!;
    if (current.intent !== 'saving_deposit' || next.intent !== 'saving_deposit' || next.link === 'break') continue;
    if (current.money.issue !== 'missing_amount' || next.money.issue === 'missing_amount') continue;
    current.money = next.money;
    current.group = next.group;
  }

  for (const group of new Set(drafts.map((d) => d.group))) {
    const members = drafts.filter((d) => d.group === group);
    if (members.length < 2) continue;
    const date = members.find((d) => d.date)?.date ?? null;
    for (const member of members) member.date ??= date;

    const { amount } = members[0]!.money;
    if (amount === null || !members.some((d) => SPLIT_TOTAL.test(d.text))) continue;
    const money: CurrencyParse = {
      ...members[0]!.money,
      amount: null,
      candidates: [Math.floor(amount / members.length), amount],
      needsConfirmation: false,
      confidence: 0.4,
      issue: 'ambiguous_amount',
    };
    for (const member of members) member.money = money;
  }

  // "kemarin nabung A 1jt dan B 500rb": segmen warisan ikut tanggal kalimatnya.
  for (let i = 1; i < drafts.length; i++) {
    if (drafts[i]!.inherited) drafts[i]!.date ??= drafts[i - 1]!.date;
  }
}

/** Teks user murni data: parser tidak punya jalur untuk mengubah state. */
export function parse_input(raw: string, ctx: { today: LocalDate; now: string; known_buckets: string[] }): ParseResult {
  if (raw.length > MAX_INPUT) return { items: [], issues: [{ code: 'input_too_long', segment: '', message: MESSAGES.input_too_long! }] };
  const result: ParseResult = { items: [], issues: [] };

  const drafts: Draft[] = segment_input(raw, ctx.known_buckets)
    .slice(0, MAX_SEGMENTS)
    .map((segment, group) => {
      const money = parse_indonesian_currency(segment.text);
      const date = segment.text.match(DATE_WORDS) ? resolve_relative_date(segment.text, ctx.today) : null;
      return { ...segment, money, spans: money.spans, date, group };
    });
  share_amounts(drafts);

  for (const { text, intent, money, spans, date } of drafts) {
    if (intent === 'unsupported') {
      result.issues.push({ code: 'unsupported_intent', segment: text, message: MESSAGES.unsupported_intent! });
      continue;
    }
    const { item_name, target_bucket } = extract_item_and_bucket(text, intent, spans);
    const issues: ParseIssueCode[] = money.issue ? [money.issue] : [];
    if (intent === 'expense' && ctx.known_buckets.some((b) => b.toLowerCase() === item_name.toLowerCase())) {
      issues.push('maybe_saving');
    }
    result.items.push({
      temp_id: `t${result.items.length + 1}`,
      type: intent,
      item_name,
      amount: money.amount,
      candidates: money.candidates,
      needs_amount_confirmation: money.needsConfirmation,
      target_bucket,
      local_date: date ?? ctx.today,
      timestamp: ctx.now,
      confidence: money.confidence,
      raw_segment: text,
      issues,
    });
  }
  return result;
}
