export type ID = string;
export type LocalDate = string; // "YYYY-MM-DD", zona waktu device
export type ISODateTime = string;

export const CATEGORIES = [
  'makanan_pokok',
  'jajan_kopi',
  'transportasi',
  'tagihan_wajib',
  'belanja_lifestyle',
  'lainnya',
] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABEL: Record<Category, string> = {
  makanan_pokok: 'Makanan Pokok',
  jajan_kopi: 'Jajan & Kopi',
  transportasi: 'Transportasi',
  tagihan_wajib: 'Tagihan & Wajib',
  belanja_lifestyle: 'Belanja/Lifestyle',
  lainnya: 'Lainnya',
};

/** `income` = pemasukan tambahan di luar THP (freelance, bonus, jualan). Tanpa kategori dan tanpa kantong. */
export type TxType = 'expense' | 'saving_deposit' | 'income';
export type EntrySource = 'rule' | 'llm' | 'user';

export type Disposition = 'sweep' | 'rollover' | 'deficit_carried' | 'deficit_covered' | 'none';

export interface ClosingSnapshot {
  total_expense: number;
  total_deposit: number;
  /** Opsional: snapshot lama tanpa field ini tetap valid. */
  total_income?: number;
  total_withdraw_to_budget: number;
  ending_remaining: number;
  disposition: Disposition;
  sweep_bucket_id?: ID;
  /** Transaksi/ledger yang dipindah ke periode berikutnya saat ditutup. */
  moved_entry_ids: ID[];
  /** Ledger yang dibuat oleh proses tutup (sweep / penutup defisit). */
  closing_ledger_ids: ID[];
}

export interface Period {
  id: ID;
  start_date: LocalDate;
  end_date: LocalDate;
  thp: number;
  rollover_in: number;
  opening_adjustment: number;
  /** Diisi jika app mulai dipakai di tengah periode (dasar burn rate). */
  tracking_start?: LocalDate;
  status: 'active' | 'closed';
  closed_at?: ISODateTime;
  previous_end_date?: LocalDate;
  closing_snapshot?: ClosingSnapshot;
}

export interface Transaction {
  id: ID;
  period_id: ID;
  type: TxType;
  item_name: string;
  amount: number;
  category?: Category;
  bucket_id?: ID;
  local_date: LocalDate;
  created_at: ISODateTime;
  updated_at: ISODateTime;
  raw_input: string;
  source: EntrySource;
}

export interface SavingsBucket {
  id: ID;
  name: string;
  normalized_name: string;
  is_default_sweep: boolean;
  archived: boolean;
  created_at: ISODateTime;
  /** Opsional: data lama tanpa field ini tetap valid. */
  target_amount?: number;
}

export type LedgerType = 'opening_balance' | 'deposit' | 'sweep' | 'withdraw_spend' | 'withdraw_to_budget';

export interface SavingsLedger {
  id: ID;
  bucket_id: ID;
  period_id: ID;
  type: LedgerType;
  amount: number;
  transaction_id?: ID;
  note?: string;
  local_date: LocalDate;
  created_at: ISODateTime;
}

export interface CategoryRule {
  id: ID;
  keyword: string;
  match: 'exact' | 'contains';
  target_type: TxType;
  category?: Category;
  bucket_id?: ID;
  hits: number;
  updated_at: ISODateTime;
}

/** Pengeluaran wajib berulang (kos, wifi, cicilan). Hanya templat; transaksinya tetap `expense` biasa. */
export interface RecurringBill {
  id: ID;
  name: string;
  amount: number;
  category: Category;
  active: boolean;
  created_at: ISODateTime;
}

export interface AppState {
  schema_version: 1;
  revision: number;
  settings: { cutoff_start_day: number; llm_enabled: boolean };
  periods: Period[];
  transactions: Transaction[];
  savings_buckets: SavingsBucket[];
  savings_ledger: SavingsLedger[];
  category_rules: CategoryRule[];
  /** Opsional: tidak ada berarti []. Jangan diisi default agar data lama dan baru tetap identik saat sync. */
  recurring_bills?: RecurringBill[];
}

/** Semua hal non-deterministik disuntikkan supaya bisa diuji. */
export interface Ctx {
  today: LocalDate;
  now: ISODateTime;
  newId: () => ID;
}

export type Failure = { ok: false; code: string; message: string };
export type ServiceResult<T = Record<never, never>> = ({ ok: true; state: AppState } & T) | Failure;

export const fail = (code: string, message: string): Failure => ({ ok: false, code, message });
