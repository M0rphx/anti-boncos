import { useState } from 'react';
import { parse_amount_field } from '../domain/money';
import { formatDate, toLocalDate } from '../domain/period';
import { filter_transactions } from '../agents/analyst/aggregate';
import { CATEGORIES, CATEGORY_LABEL, type Category, type Period, type Transaction, type TxType } from '../domain/types';
import { delete_transaction, duplicate_transaction_today, update_transaction } from '../services/transactions';
import { useStore } from '../store';
import { BucketSelect, CategorySelect, RememberToggle, TypeToggle, type BucketChoice } from './fields';
import { Button, CategoryBadge, ConfirmModal, Field, Modal, Money, MoneyField, Notice, SavingBadge, IncomeBadge } from './ui';

export function TransactionList({
  transactions: all,
  editablePeriod,
  limit,
  searchable = false,
}: {
  transactions: Transaction[];
  editablePeriod?: Period;
  limit?: number;
  /** Kotak cari + filter jenis/kategori. Mati di halaman Catat supaya tetap ringkas. */
  searchable?: boolean;
}) {
  const buckets = useStore((s) => s.data.savings_buckets);
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | TxType>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | Category>('all');
  const filtering = searchable && (query.trim() !== '' || typeFilter !== 'all' || categoryFilter !== 'all');
  const transactions = searchable ? filter_transactions(all, { query, type: typeFilter, category: categoryFilter }) : all;
  const reset = () => {
    setQuery('');
    setTypeFilter('all');
    setCategoryFilter('all');
  };
  const [editing, setEditing] = useState<Transaction | null>(null);
  const today = toLocalDate(new Date());

  // Terbaru dulu; urutan input dipertahankan untuk tanggal yang sama.
  const sorted = [...transactions].reverse().sort((a, b) => b.local_date.localeCompare(a.local_date));
  const shown = limit ? sorted.slice(0, limit) : sorted;
  const days = [...new Set(shown.map((t) => t.local_date))];

  return (
    <div>
      {searchable && (
        <div className="mb-4 space-y-2">
          <input
            type="search"
            className="control"
            aria-label="Cari nama item"
            placeholder="Cari nama item"
            maxLength={80}
            autoComplete="off"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="grid grid-cols-2 gap-2">
            <select
              className="control"
              aria-label="Filter jenis"
              value={typeFilter}
              onChange={(e) => {
                const next = e.target.value as 'all' | TxType;
                setTypeFilter(next);
                if (next !== 'all' && next !== 'expense') setCategoryFilter('all');
              }}
            >
              <option value="all">Semua jenis</option>
              <option value="expense">Pengeluaran</option>
              <option value="saving_deposit">Nabung</option>
              <option value="income">Pemasukan</option>
            </select>
            <select className="control" aria-label="Filter kategori" disabled={typeFilter === 'saving_deposit' || typeFilter === 'income'} value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value as 'all' | Category)}>
              <option value="all">Semua kategori</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABEL[c]}
                </option>
              ))}
            </select>
          </div>
          {filtering && (
            <div className="flex items-center justify-between gap-3 text-sm text-muted" role="status">
              <span>
                <span className="num">{transactions.length}</span> dari <span className="num">{all.length}</span> transaksi cocok
              </span>
              <Button variant="ghost" className="min-h-11" onClick={reset}>
                Reset filter
              </Button>
            </div>
          )}
        </div>
      )}
      {searchable && transactions.length === 0 && all.length > 0 && <p className="py-6 text-center text-sm text-muted">Tidak ada transaksi yang cocok. Coba kata lain atau reset filter.</p>}
      {days.map((day) => {
        const items = shown.filter((t) => t.local_date === day);
        const spent = transactions.filter((t) => t.local_date === day && t.type === 'expense').reduce((a, t) => a + t.amount, 0);
        return (
          <div key={day} className="not-first:mt-4">
            <div className="flex justify-between gap-3 border-b border-line pb-1 text-sm font-semibold text-muted">
              <h3>{day === today ? 'Hari ini' : formatDate(day)}</h3>
              <span>
                Keluar <Money value={spent} />
              </span>
            </div>
            <ul className="divide-y divide-line">
              {items.map((t) => {
                const row = (
                  <>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{t.item_name}</span>
                      <span className="mt-1 flex min-w-0">
                        {t.type === 'expense' ? <CategoryBadge category={t.category!} /> : t.type === 'income' ? <IncomeBadge /> : <SavingBadge name={buckets.find((b) => b.id === t.bucket_id)?.name ?? '?'} />}
                      </span>
                    </span>
                    <span className={`num shrink-0 font-semibold ${t.type === 'expense' ? 'text-danger' : 'text-accent'}`}>
                      {t.type === 'expense' ? '-' : t.type === 'income' ? '+' : ''}
                      <Money value={t.amount} />
                    </span>
                  </>
                );
                return (
                  <li key={t.id}>
                    {editablePeriod ? (
                      <button
                        type="button"
                        onClick={() => setEditing(t)}
                        aria-label={`Ubah ${t.item_name}`}
                        className="flex w-full items-center gap-3 py-3 text-left transition-colors duration-150 hover:bg-sunken"
                      >
                        {row}
                      </button>
                    ) : (
                      <div className="flex items-center gap-3 py-3">{row}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
      {limit && sorted.length > limit && (
        <a href="#rincian" className="mt-3 inline-block text-sm font-semibold text-accent underline underline-offset-4">
          Lihat semua {sorted.length} transaksi
        </a>
      )}
      {editing && editablePeriod && <EditModal tx={editing} period={editablePeriod} onClose={() => setEditing(null)} />}
    </div>
  );
}

function EditModal({ tx, period, onClose }: { tx: Transaction; period: Period; onClose: () => void }) {
  const [type, setType] = useState<TxType>(tx.type);
  const [name, setName] = useState(tx.item_name);
  const [amount, setAmount] = useState(new Intl.NumberFormat('id-ID').format(tx.amount));
  const [category, setCategory] = useState(tx.category ?? 'lainnya');
  const [bucket, setBucket] = useState<BucketChoice>({ bucket_id: tx.bucket_id });
  const [date, setDate] = useState(tx.local_date);
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);

  const corrected = type === tx.type && type !== 'income' && (type === 'expense' ? category !== tx.category : bucket.bucket_id !== tx.bucket_id);
  const { run } = useStore.getState();

  const save = () => {
    const result = run(
      (state, ctx) =>
        update_transaction(state, ctx, tx.id, {
          type,
          item_name: name,
          amount: parse_amount_field(amount) ?? 0,
          ...(type === 'expense' ? { category } : type === 'income' ? {} : bucket),
          local_date: date,
          learn: corrected && remember,
        }),
      { success: 'Perubahan tersimpan', undoable: true, inlineError: true },
    );
    if (result.ok) onClose();
    else setError(result.message);
  };

  /** Salinan baru bertanggal hari ini; transaksi ini sendiri tidak disentuh. */
  const duplicate = () => {
    const result = run((state, ctx) => duplicate_transaction_today(state, ctx, tx.id), { success: 'Dicatat lagi untuk hari ini', undoable: true, inlineError: true });
    if (result.ok) onClose();
    else setError(result.message);
  };

  if (confirming) {
    return (
      <ConfirmModal
        title="Hapus transaksi?"
        confirmLabel="Hapus"
        onClose={onClose}
        onConfirm={() => run((s) => delete_transaction(s, tx.id), { success: 'Transaksi dihapus', undoable: true })}
      >
        <strong className="text-ink">{tx.item_name}</strong> sebesar <Money value={tx.amount} /> akan dihapus.
        {tx.type === 'saving_deposit' && ' Saldo kantongnya ikut berkurang.'}
      </ConfirmModal>
    );
  }

  return (
    <Modal title="Ubah transaksi" onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <TypeToggle value={type} onChange={setType} />
        <Field label="Nama">{(p) => <input {...p} className="control" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <MoneyField label="Nominal" value={amount} onChange={setAmount} />
        {type === 'expense' ? <CategorySelect value={category} onChange={setCategory} /> : type === 'income' ? null : <BucketSelect value={bucket} onChange={setBucket} />}
        <Field label="Tanggal">
          {(p) => <input {...p} type="date" className="control" min={period.start_date} max={toLocalDate(new Date())} value={date} onChange={(e) => setDate(e.target.value)} />}
        </Field>
        {corrected && <RememberToggle checked={remember} onChange={setRemember} />}
        {error && <Notice tone="danger">{error}</Notice>}
        <div className="flex flex-wrap justify-between gap-2">
          <Button variant="danger" icon="trash" onClick={() => setConfirming(true)}>
            Hapus
          </Button>
          <Button type="submit" variant="primary">
            Simpan perubahan
          </Button>
        </div>
        <Button variant="secondary" className="w-full" onClick={duplicate}>
          Catat lagi hari ini
        </Button>
      </form>
    </Modal>
  );
}
