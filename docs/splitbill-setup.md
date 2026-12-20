# Split Bill: setup scan struk

Split Bill manual (Per Item / Bagi Rata) jalan tanpa setup apa pun. Hanya tombol **Scan Struk (Foto)** yang butuh Edge Function `scan-receipt` dan akun cloud.

## Yang disimpan dan tidak

- Data split bill hanya di memori + `localStorage` key `anti-boncos:splitbill`. Terpisah dari `AppState`, tidak ikut sync, tidak masuk backup JSON.
- Foto struk **tidak pernah** disimpan: dikecilkan di browser (lebar maks 1280px, JPEG), dikirim sekali ke Edge Function, lalu dibuang. Tidak ada Supabase Storage, tidak ada tabel.
- Tombol **Hapus / Reset** menghapus semua data split bill dan pratinjau foto.
- Edge Function tidak mengeluarkan log berisi base64 atau isi struk.

## 1. Pasang secrets (hanya di Supabase, bukan di repo / klien)

```fish
supabase secrets set VISION_API_KEY=sk-or-xxxxxxxx
supabase secrets set VISION_MODEL=google/gemini-2.0-flash-001
# opsional, default OpenRouter:
supabase secrets set VISION_API_URL=https://openrouter.ai/api/v1/chat/completions
```

| Secret | Wajib | Keterangan |
|---|---|---|
| `VISION_API_KEY` | ya | Kosong -> fungsi balas `503 {"error":"scanner_not_configured"}` |
| `VISION_API_URL` | tidak | Endpoint chat completions format OpenAI. Harus `https://`. Default OpenRouter |
| `VISION_MODEL` | tidak | Model yang mendukung input gambar |

`SUPABASE_URL` dan `SUPABASE_ANON_KEY` tersedia otomatis di Edge Functions. Jangan pernah taruh `service_role` di klien; fungsi ini juga tidak memakainya.

Provider lain (OpenAI, Groq, Together, Ollama gateway, dll.) cukup ganti `VISION_API_URL` + `VISION_MODEL` selama formatnya OpenAI-compatible dan modelnya bisa baca gambar.

## 2. Deploy

```fish
supabase functions deploy scan-receipt
```

Jangan pakai `--no-verify-jwt`. Fungsi ini wajib login: gateway memeriksa JWT, lalu kode memeriksa ulang lewat `auth.getUser()`. Tanpa token valid -> `401`.

## 3. Tes cepat

```fish
curl -i -X POST "$SUPABASE_URL/functions/v1/scan-receipt" -H "content-type: application/json" -d '{}'
# -> 401 (tanpa login)
```

Dari app: login, buka Catat -> Split Bill -> Scan Struk.

## Kontrak API

Request `POST` (header `Authorization: Bearer <access_token user>`):

```json
{ "imageBase64": "<base64 tanpa prefix data:>", "mimeType": "image/jpeg" }
```

`mimeType`: `image/jpeg` | `image/png` | `image/webp`. Maks ~4 MB base64.

Response 200:

```json
{ "items": [{ "name": "Nasi goreng", "price": 35000 }], "tax": 3850, "service": 0, "discount": 0 }
```

Harga selalu bilangan bulat positif (hasil model disanitasi, pagar markdown dibuang).

| Status | `error` | Arti |
|---|---|---|
| 400 | `invalid_body` / `unsupported_mime_type` / `missing_image` / `invalid_base64` | Payload salah |
| 401 | `unauthorized` | Belum login / token salah |
| 413 | `image_too_large` | Lebih dari ~4 MB |
| 429 | `rate_limited` | Provider menolak (kuota) |
| 502 | `scanner_failed` / `scanner_bad_output` | Provider error / output tak terbaca |
| 503 | `scanner_not_configured` | `VISION_API_KEY` kosong |
| 504 | `scanner_unreachable` | Provider timeout |

Di app, semua error ini jadi pesan jelas dan form tetap bisa diisi manual.

## CORS

Diizinkan: `https://anti-boncos.pages.dev`, preview `https://*.anti-boncos.pages.dev`, dan `localhost`/`127.0.0.1` (port 5173/4173). Domain lain: ubah `ALLOWED_ORIGINS` di `supabase/functions/scan-receipt/logic.ts`, lalu deploy ulang.

## Biaya

Setiap scan = 1 panggilan ke provider vision lu. Pasang limit/budget di dashboard provider. Fungsi ini belum punya rate limit sendiri per user.
