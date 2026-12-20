import { describe, expect, it } from 'vitest';
import {
  bearer_token,
  build_request,
  cors_headers,
  MAX_BASE64_CHARS,
  message_content,
  parse_model_json,
  sanitize_receipt,
  valid_api_url,
  validate_payload,
} from '../supabase/functions/scan-receipt/logic';

describe('scan-receipt logic', () => {
  it('CORS: hanya origin yang diizinkan', () => {
    expect(cors_headers('https://anti-boncos.pages.dev')['access-control-allow-origin']).toBe('https://anti-boncos.pages.dev');
    expect(cors_headers('http://localhost:5173')['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(cors_headers('https://abc123.anti-boncos.pages.dev')['access-control-allow-origin']).toBeDefined();
    expect(cors_headers('https://evil.example')['access-control-allow-origin']).toBeUndefined();
    expect(cors_headers('https://anti-boncos.pages.dev.evil.com')['access-control-allow-origin']).toBeUndefined();
    expect(cors_headers(null)['access-control-allow-origin']).toBeUndefined();
  });

  it('bearer token', () => {
    expect(bearer_token('Bearer abc.def.ghi')).toBe('abc.def.ghi');
    expect(bearer_token('Basic abc')).toBeNull();
    expect(bearer_token(null)).toBeNull();
  });

  it('payload: validasi mime, ukuran, base64', () => {
    expect(validate_payload({ imageBase64: 'QUJD', mimeType: 'image/jpeg' }).ok).toBe(true);
    expect(validate_payload({ imageBase64: 'QUJD', mimeType: 'image/gif' })).toMatchObject({ ok: false, status: 400 });
    expect(validate_payload({ imageBase64: 'A'.repeat(MAX_BASE64_CHARS + 1), mimeType: 'image/png' })).toMatchObject({ ok: false, status: 413 });
    expect(validate_payload({ imageBase64: 'data:image/png;base64,QUJD', mimeType: 'image/png' })).toMatchObject({ ok: false, status: 400 });
    expect(validate_payload({ mimeType: 'image/png' })).toMatchObject({ ok: false });
    expect(validate_payload(null)).toMatchObject({ ok: false });
  });

  it('request format OpenAI-compatible', () => {
    const r = build_request('m', 'QUJD', 'image/webp');
    expect(r.model).toBe('m');
    expect(r.messages[0]!.role).toBe('system');
    expect(JSON.stringify(r.messages[1])).toContain('data:image/webp;base64,QUJD');
  });

  it('API URL harus https', () => {
    expect(valid_api_url('https://openrouter.ai/api/v1/chat/completions')).toBe(true);
    expect(valid_api_url('http://x.com/v1')).toBe(false);
    expect(valid_api_url('file:///etc/passwd')).toBe(false);
  });

  it('ambil konten pesan (string / array)', () => {
    expect(message_content({ choices: [{ message: { content: 'hi' } }] })).toBe('hi');
    expect(message_content({ choices: [{ message: { content: [{ text: 'a' }, { text: 'b' }] } }] })).toBe('ab');
    expect(message_content({})).toBeNull();
  });

  it('buang pagar markdown dan teks pembuka', () => {
    const out = parse_model_json('Ini hasilnya:\n```json\n{"items":[{"name":"Nasi","price":15000}],"tax":0,"service":0,"discount":0}\n```');
    expect(sanitize_receipt(out).items).toEqual([{ name: 'Nasi', price: 15000 }]);
    expect(() => parse_model_json('maaf tidak bisa')).toThrow();
  });

  it('sanitasi: harga jadi bilangan bulat positif', () => {
    const r = sanitize_receipt({
      items: [
        { name: 'A', price: 12500.6 },
        { name: 'B', price: '12.500' },
        { name: 'C', price: 'Rp 8,000' },
        { name: 'D', price: -5 },
        { name: 'E', price: 0 },
        { name: 'F', price: 'abc' },
        { name: '', price: 100 },
        { name: 'G', price: 1e15 },
        null,
      ],
      tax: 1100.4,
      service: -3,
      discount: '2.000',
    });
    expect(r.items).toEqual([
      { name: 'A', price: 12501 },
      { name: 'B', price: 12500 },
      { name: 'C', price: 8000 },
    ]);
    expect(r).toMatchObject({ tax: 1100, service: 0, discount: 2000 });
  });

  it('sanitasi: nama dibersihkan, item dibatasi, bentuk salah ditolak', () => {
    const r = sanitize_receipt({ items: [{ name: '<b>Es\nTeh</b>' + 'x'.repeat(200), price: 5000 }] });
    expect(r.items[0]!.name).not.toMatch(/[<>\n]/);
    expect(r.items[0]!.name.length).toBeLessThanOrEqual(60);
    expect(sanitize_receipt({ items: Array.from({ length: 200 }, () => ({ name: 'x', price: 1 })) }).items).toHaveLength(60);
    expect(() => sanitize_receipt('x')).toThrow();
    expect(sanitize_receipt({}).items).toEqual([]);
  });
});
