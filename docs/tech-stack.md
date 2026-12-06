# Tech Stack & Struktur Folder: Anti-Boncos MVP

## 1. Rekomendasi

| Lapisan | Pilihan | Alasan |
|---|---|---|
| Build | Vite + React + TypeScript | Cepat, SPA statis, tanpa server |
| Styling | Tailwind CSS | Mobile-first tanpa banyak file CSS |
| State | Zustand | Kecil, mudah dihubungkan ke repository |
| Validasi | Zod | Validasi output LLM dan file import |
| Storage | LocalStorage, **satu key** berisi seluruh `AppState` | Satu `setItem` menyimpan semua atau tidak sama sekali |
| PWA | vite-plugin-pwa | Bisa dipasang di home screen, jalan offline |
| Grafik | Progress bar CSS | Tidak perlu library chart |
| Test | Vitest | Parser dan rumus wajib dites |
| Hosting | Static hosting (Cloudflare Pages / sejenis) | Murah, HTTPS otomatis |
| LLM (opsional) | 1 serverless function sebagai proxy | API key tidak pernah sampai ke browser |

**Kenapa bukan SQLite/Next.js dulu:** SQLite butuh server (plus auth dan backup) atau WASM di browser (lebih berat, tetap tidak sinkron). Akses storage dibungkus interface `Repository`, jadi bisa diganti IndexedDB atau API tanpa menyentuh logika agent.

**Pindah dari LocalStorage kalau:** butuh sync antar-device, data mendekati batas kuota (sekitar 5 MB per origin), atau menyimpan lampiran.

**Risiko LocalStorage:** data bisa hilang karena user menghapus data situs atau browser membersihkan storage. Mitigasi: pengingat export tiap tutup periode dan `navigator.storage.persist()` bila didukung.

## 2. Keamanan

| Ancaman | Kontrol |
|---|---|
| API key bocor | Hanya di env server proxy; jangan pakai variabel `VITE_*` untuk secret |
| Proxy disalahgunakan orang lain | Autentikasi (mis. access gate di depan app), rate limit, batas ukuran input, system prompt dikunci di server |
| XSS membaca seluruh data keuangan | Render teks biasa, tanpa `dangerouslySetInnerHTML`; CSP ketat; dependency minim |
| Supply chain | Lockfile, `npm audit`, tanpa script CDN pihak ketiga |
| Import file jahat/rusak | Batas ukuran, validasi Zod, cek invarian, backup state lama sebelum replace |
| Prompt injection | LLM tanpa akses tulis; output divalidasi skema |
| Data ke pihak ketiga | LLM nonaktif secara default; Advisor hanya menerima agregat |
| CSV formula injection (jika export CSV ditambah) | Escape sel berawalan `= + - @` |
| HP dipinjam orang | Di luar MVP; data **tidak terenkripsi** |

## 3. Struktur Folder

```text
anti-boncos/
├─ docs/
│  ├─ PRD.md
│  ├─ agent.md
│  ├─ skills.md
│  └─ tech-stack.md
├─ public/
│  └─ icons/
├─ server/
│  └─ llm-proxy.ts          # opsional
├─ src/
│  ├─ main.tsx
│  ├─ App.tsx               # shell + bottom nav
│  ├─ domain/
│  │  ├─ types.ts
│  │  ├─ schema.ts          # Zod
│  │  ├─ period.ts
│  │  ├─ money.ts           # format & parse rupiah
│  │  └─ invariants.ts
│  ├─ agents/
│  │  ├─ orchestrator.ts
│  │  ├─ parser/
│  │  ├─ categorizer/       # termasuk dictionary.ts
│  │  ├─ analyst/
│  │  ├─ advisor/           # termasuk templates.ts
│  │  └─ llm/               # client, prompts, fallback
│  ├─ services/
│  │  ├─ transactions.ts
│  │  ├─ savings.ts
│  │  └─ closePeriod.ts
│  ├─ storage/
│  │  ├─ repository.ts
│  │  ├─ localStorageRepo.ts
│  │  ├─ migrations.ts
│  │  └─ backup.ts
│  ├─ store/
│  ├─ features/
│  │  ├─ catat/
│  │  ├─ rincian/
│  │  ├─ tabungan/
│  │  └─ riwayat/
│  └─ components/
├─ tests/
│  ├─ parser.test.ts
│  ├─ analyst.test.ts
│  └─ closePeriod.test.ts
├─ index.html
├─ package.json
├─ tsconfig.json
└─ vite.config.ts
```

## 4. Urutan Build (Fase 2)

1. `domain/` + test rumus dan periode
2. Parser + Categorizer + eval set (`agent.md` §7)
3. Storage + service tulis + test invarian dan tutup periode
4. UI 4 tab
5. Advisor template, export/import, PWA
6. Proxy LLM (opsional, terakhir)

## 5. Setup Lokal

Lihat `README.md`.

## 6. Penyimpangan dari Rencana (Fase 2)

- Proxy LLM (§4 langkah 6), `agents/llm`, `llm_parse_fallback`, `validate_tips` tidak dibangun. Semua agent rule-based.
- `Period` punya `tracking_start` dan `previous_end_date`; `closing_snapshot` punya `moved_entry_ids` dan `closing_ledger_ids`.
- Burn rate dibagi hari yang benar-benar dicatat bila mulai di tengah periode (perbandingan periode kosong).
- Tanggal gajian yang jaraknya kurang dari 15 hari dilewati saat menghitung akhir periode.
- Advisor punya tips pengisi (R8/R9) agar selalu ada minimal 3.
- `delete_ledger_entry` berlaku untuk entri saldo awal/penarikan di periode aktif.
