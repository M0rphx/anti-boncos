// Logika murni scan-receipt (tanpa Deno API) supaya bisa diuji Vitest.
// JANGAN log isi gambar atau hasil struk di mana pun di file ini maupun index.ts.

export const MAX_BASE64_CHARS = 4_000_000; // ~3 MB biner
export const MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type MimeType = (typeof MIME_TYPES)[number];
export const DEFAULT_API_URL = 'https://openrouter.ai/api/v1/chat/completions';
export const DEFAULT_MODEL = 'google/gemini-2.0-flash-001';
export const MAX_ITEMS = 60;
const MAX_PRICE = 1_000_000_000;

export const SYSTEM_PROMPT =
  'You read photos of Indonesian restaurant/shop receipts. Reply with STRICT JSON only, no prose, no markdown: ' +
  '{"items":[{"name":string,"price":integer}],"tax":integer,"service":integer,"discount":integer}. ' +
  'All amounts are whole Rupiah as plain integers (no dots, commas, or currency symbols). ' +
  '"price" is the line total for that item (quantity already multiplied). ' +
  '"tax" is PPN/PB1, "service" is service charge, "discount" is a positive number for total discounts. ' +
  'Use 0 when absent. Do not include subtotal, total, payment, or change as items. If unreadable, return {"items":[],"tax":0,"service":0,"discount":0}.';

const ALLOWED_ORIGINS = [
  'https://anti-boncos.pages.dev',
  'http://localhost:5173',
  'http://localhost:4173',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:4173',
];
// Preview deployment Cloudflare Pages: https://<hash>.anti-boncos.pages.dev
const PREVIEW_ORIGIN = /^https:\/\/[a-z0-9-]+\.anti-boncos\.pages\.dev$/;

export function is_allowed_origin(origin: string | null): origin is string {
  return !!origin && (ALLOWED_ORIGINS.includes(origin) || PREVIEW_ORIGIN.test(origin));
}

export function cors_headers(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'access-control-allow-methods': 'POST, OPTIONS',
    'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
    'access-control-max-age': '600',
    vary: 'Origin',
  };
  if (is_allowed_origin(origin)) headers['access-control-allow-origin'] = origin;
  return headers;
}

export function bearer_token(header: string | null): string | null {
  const m = /^Bearer\s+([A-Za-z0-9._~+/-]+=*)$/i.exec(header?.trim() ?? '');
  return m?.[1] ?? null;
}

export type Validated = { ok: true; imageBase64: string; mimeType: MimeType } | { ok: false; status: number; error: string };

export function validate_payload(body: unknown): Validated {
  if (typeof body !== 'object' || body === null) return { ok: false, status: 400, error: 'invalid_body' };
  const { imageBase64, mimeType } = body as Record<string, unknown>;
  if (typeof mimeType !== 'string' || !(MIME_TYPES as readonly string[]).includes(mimeType)) {
    return { ok: false, status: 400, error: 'unsupported_mime_type' };
  }
  if (typeof imageBase64 !== 'string' || imageBase64.length === 0) return { ok: false, status: 400, error: 'missing_image' };
  if (imageBase64.length > MAX_BASE64_CHARS) return { ok: false, status: 413, error: 'image_too_large' };
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(imageBase64)) return { ok: false, status: 400, error: 'invalid_base64' };
  return { ok: true, imageBase64, mimeType: mimeType as MimeType };
}

/** Body chat completion format OpenAI (dipakai OpenRouter, OpenAI, Groq, Together, dsb.). */
export function build_request(model: string, imageBase64: string, mimeType: MimeType) {
  return {
    model,
    temperature: 0,
    max_tokens: 1500,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Extract this receipt as JSON.' },
          { type: 'image_url', image_url: { url: `data:${mimeType};base64,${imageBase64}` } },
        ],
      },
    ],
  };
}

export function valid_api_url(url: string): boolean {
  return /^https:\/\/[^\s/]+(\/[^\s]*)?$/.test(url);
}

export function message_content(response: unknown): string | null {
  const content = (response as { choices?: { message?: { content?: unknown } }[] })?.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    const text = content.map((p) => (typeof p?.text === 'string' ? p.text : '')).join('');
    return text || null;
  }
  return null;
}

export interface ScannedReceipt {
  items: { name: string; price: number }[];
  tax: number;
  service: number;
  discount: number;
}

function to_rupiah(value: unknown): number | null {
  let n: number;
  if (typeof value === 'number') n = value;
  else if (typeof value === 'string') {
    const s = value.replace(/rp\.?|\s/gi, '');
    // "12.500" / "12,500" = ribuan; model kadang mengirim string berformat.
    n = /^\d{1,3}([.,]\d{3})+$/.test(s) ? Number(s.replace(/[.,]/g, '')) : Number(s.replace(',', '.'));
  } else return null;
  if (!Number.isFinite(n)) return null;
  const r = Math.round(n);
  return r > 0 && r <= MAX_PRICE ? r : null;
}

function clean_name(value: unknown): string {
  if (typeof value !== 'string') return '';
  // Buang karakter kontrol dan tag/kurung sudut; batasi panjang.
  return value.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
}

/** Ambil JSON dari output model: buang pagar markdown, ambil objek terluar. */
export function parse_model_json(text: string): unknown {
  const stripped = text.replace(/```(?:json)?/gi, '').trim();
  const start = stripped.indexOf('{');
  const end = stripped.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('no_json');
  return JSON.parse(stripped.slice(start, end + 1));
}

/** Validasi + normalisasi keluaran model. Melempar kalau bentuknya tidak bisa dipakai. */
export function sanitize_receipt(raw: unknown): ScannedReceipt {
  if (typeof raw !== 'object' || raw === null) throw new Error('bad_shape');
  const obj = raw as Record<string, unknown>;
  const list = Array.isArray(obj.items) ? obj.items : [];
  const items: ScannedReceipt['items'] = [];
  for (const entry of list) {
    if (items.length >= MAX_ITEMS) break;
    const e = entry as Record<string, unknown> | null;
    const name = clean_name(e?.name);
    const price = to_rupiah(e?.price);
    if (name && price !== null) items.push({ name, price });
  }
  const extra = (v: unknown) => to_rupiah(v) ?? 0;
  return { items, tax: extra(obj.tax), service: extra(obj.service), discount: extra(obj.discount) };
}
