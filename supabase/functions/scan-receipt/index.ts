// Supabase Edge Function (Deno). Deploy: supabase functions deploy scan-receipt
// (JANGAN pakai --no-verify-jwt: fungsi ini hanya untuk user yang login.)
// Secrets: VISION_API_KEY (wajib), VISION_API_URL, VISION_MODEL. Lihat docs/splitbill-setup.md.
// Aturan privasi: tidak ada console.log berisi gambar, base64, atau isi struk.
import { createClient } from 'npm:@supabase/supabase-js@2';
import {
  bearer_token,
  build_request,
  cors_headers,
  DEFAULT_API_URL,
  DEFAULT_MODEL,
  message_content,
  parse_model_json,
  sanitize_receipt,
  valid_api_url,
  validate_payload,
} from './logic.ts';

const env = (name: string) => (Deno.env.get(name) ?? '').trim();

Deno.serve(async (request) => {
  const cors = cors_headers(request.headers.get('origin'));
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' } });

  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (request.method !== 'POST') return json(405, { error: 'method_not_allowed' });

  // 1) Auth: wajib JWT user Supabase yang valid.
  const token = bearer_token(request.headers.get('authorization'));
  if (!token) return json(401, { error: 'unauthorized' });
  const auth = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: user, error: authError } = await auth.auth.getUser(token);
  if (authError || !user?.user) return json(401, { error: 'unauthorized' });

  // 2) Config: gagal tertutup kalau secret belum dipasang.
  const apiKey = env('VISION_API_KEY');
  if (!apiKey) return json(503, { error: 'scanner_not_configured' });
  const apiUrl = env('VISION_API_URL') || DEFAULT_API_URL;
  if (!valid_api_url(apiUrl)) return json(503, { error: 'scanner_not_configured' });
  const model = env('VISION_MODEL') || DEFAULT_MODEL;

  // 3) Payload.
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json(400, { error: 'invalid_body' });
  }
  const payload = validate_payload(body);
  if (!payload.ok) return json(payload.status, { error: payload.error });

  // 4) Panggil provider (format OpenAI-compatible).
  let upstream: Response;
  try {
    upstream = await fetch(apiUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(build_request(model, payload.imageBase64, payload.mimeType)),
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    return json(504, { error: 'scanner_unreachable' });
  }
  if (upstream.status === 429) return json(429, { error: 'rate_limited' });
  if (!upstream.ok) return json(502, { error: 'scanner_failed' });

  // 5) Sanitasi keluaran model.
  try {
    const content = message_content(await upstream.json());
    if (!content) return json(502, { error: 'scanner_bad_output' });
    const receipt = sanitize_receipt(parse_model_json(content));
    return json(200, receipt);
  } catch {
    return json(502, { error: 'scanner_bad_output' });
  }
});
