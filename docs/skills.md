# Skills / Tools per Agent: Anti-Boncos

**Jenis:** `pure` = deterministik tanpa efek samping · `llm` = opsional, selalu punya fallback · `write` = mengubah state, hanya lewat Orchestrator setelah konfirmasi user.

## Parser Agent

| Fungsi | Signature | Jenis | Gagal |
|---|---|---|---|
| `split_input_segments` | `(raw: string) => string[]` | pure | array kosong |
| `parse_indonesian_currency` | `(segment: string) => { amount: number \| null; candidates: number[]; confidence: number; matched: string }` | pure | `missing_amount`, `ambiguous_amount` |
| `detect_intent` | `(segment: string) => "expense" \| "saving_deposit" \| "unsupported"` | pure | default `expense` |
| `extract_item_and_bucket` | `(segment: string, intent) => { item_name: string; target_bucket: string \| null }` | pure | `target_bucket: null` |
| `resolve_relative_date` | `(segment: string, today: LocalDate) => LocalDate` | pure | `today` |
| `llm_parse_fallback` | `(raw: string, ctx) => Promise<ParsedItem[]>` | llm | hasil rule |

## Categorizer Agent

| Fungsi | Signature | Jenis | Gagal |
|---|---|---|---|
| `normalize_keyword` | `(name: string) => string` | pure | string asli |
| `classify_transaction_or_saving` | `(item: ParsedItem, ctx: { rules; buckets }) => Classification` | pure (+llm) | `lainnya` |
| `match_savings_bucket` | `(name: string, buckets: SavingsBucket[]) => { bucket_id?: ID; suggestion?: string; kind: "exact" \| "fuzzy" \| "new" }` | pure | `new` |
| `learn_from_correction` | `(item, correction) => CategoryRule` | pure; disimpan oleh Orchestrator | - |

## Analyst Agent

| Fungsi | Signature | Jenis | Gagal |
|---|---|---|---|
| `resolve_period_bounds` | `(date: LocalDate, cutoff_start_day: number) => { start; end }` | pure | clamp akhir bulan |
| `calculate_period_summary` | `(period, transactions, ledger) => Summary` | pure | rasio `null` bila pembagi 0 |
| `calculate_period_burn_rate` | `(period, transactions, ledger, today) => { variable_burn_daily; safe_daily_limit; today_left; projected_end_remaining }` | pure | `days_left` minimal 1 |
| `calculate_bucket_balances` | `(ledger) => Record<ID, number>` | pure | - |
| `compare_with_previous_period` | `(current, previous, day_index) => Delta \| null` | pure | `null` |

## Advisor Agent

| Fungsi | Signature | Jenis | Gagal |
|---|---|---|---|
| `build_advisor_facts` | `(summary) => Record<string, number \| string>` | pure | - |
| `detect_spending_leaks` | `(summary, transactions) => Finding[]` | pure | `[]` |
| `generate_saving_tips` | `(facts, findings) => Promise<Tip[]>` | pure (+llm) | template rule |
| `validate_tips` | `(tips, facts) => Tip[]` | pure | buang tip invalid |

## Service Tulis (milik Orchestrator, bukan LLM)

| Fungsi | Signature | Prasyarat |
|---|---|---|
| `commit_transactions` | `(items) => Result` | semua item valid dan terkonfirmasi |
| `update_transaction` / `delete_transaction` | `(id, patch?) => Result` | periode aktif; saldo kantong tetap ≥ 0 |
| `update_period_thp` | `(period_id, thp) => Result` | periode aktif, thp ≥ 0 |
| `create_bucket` / `archive_bucket` | `(name \| id) => Result` | nama unik; arsip hanya saldo 0 |
| `set_opening_balance` | `(bucket_id, amount) => Result` | sekali per kantong |
| `withdraw_from_bucket` | `(bucket_id, amount, mode: "spend" \| "to_budget", note?) => Result` | amount ≤ saldo |
| `sweep_remaining_to_savings` | `(period_id, bucket_id) => SavingsLedger \| null` | sisa > 0; idempoten (maksimal 1 sweep per periode) |
| `close_period_and_open_next` | `(options: { disposition; bucket_id?; new_thp; new_start_date }) => Result` | satu commit atomik |
| `undo_close_period` | `() => Result` | periode baru masih kosong |
| `export_data` / `import_data` | `() => string` / `(json) => Result` | import lolos validasi skema |

`Result = { ok: true } | { ok: false; code: string; message: string }`

## Aturan Wajib
1. LLM tidak punya akses ke service tulis.
2. Semua fungsi tanggal menerima `today` sebagai parameter, supaya bisa diuji.
3. Semua nominal integer; pembagian dibulatkan ke bawah.
4. Setiap service tulis menaikkan `revision` dan menulis state sekali.
