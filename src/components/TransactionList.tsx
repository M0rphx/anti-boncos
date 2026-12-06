import { useState } from 'react';
import { parse_amount_field } from '../domain/money';
import { formatDate, toLocalDate } from '../domain/period';
import type { Period, Transaction, TxType } from '../domain/types';
import { delete_transaction, update_transaction } from '../services/transactions';
import { useStore } from '../store';
import { BucketSelect, CategorySelect, RememberToggle, TypeToggle, type BucketChoice } from './fields';
import { Button, CategoryBadge, ConfirmModal, Field, Modal, Money, MoneyField, Notice, SavingBadge } from './ui';

export function TransactionList({ transactions, editablePeriod, limit }: { transactions: Transaction[]; editablePeriod?: Period; limit?: number }) {
  const buckets = useStore((s) => s.data.savings_buckets);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const today = toLocalDate(new Date());

  // Terbaru dulu; urutan input dipertahankan untuk tanggal yang sama.
  const sorted = [...transactions].reverse().sort((a, b) => b.local_date.localeCompare(a.local_date));
  const shown = limit ? sorted.slice(0, limit) : sorted;
  const days = [...new Set(shown.map((t) => t.local_date))];

  return (
    <div>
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
                      <span className="mt-1 block">
                        {t.type === 'expense' ? <CategoryBadge category={t.category!} /> : <SavingBadge name={buckets.find((b) => b.id === t.bucket_id)?.name ?? '?'} />}
                      </span>
                    </span>
                    <Money value={t.amount} className={`font-semibold ${t.type === 'saving_deposit' ? 'text-accent' : ''}`} />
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

  const corrected = type === tx.type && (type === 'expense' ? category !== tx.category : bucket.bucket_id !== tx.bucket_id);
  const { run } = useStore.getState();

  const save = () => {
    const result = run(
      (state, ctx) =>
        update_transaction(state, ctx, tx.id, {
          type,
          item_name: name,
          amount: parse_amount_field(amount) ?? 0,
          ...(type === 'expense' ? { category } : bucket),
          local_date: date,
          learn: corrected && remember,
        }),
      { success: 'Perubahan tersimpan', undoable: true, inlineError: true },
    );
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
        {type === 'expense' ? <CategorySelect value={category} onChange={setCategory} /> : <BucketSelect value={bucket} onChange={setBucket} />}
        <Field label="Tanggal">
          {(p) => <input {...p} type="date" className="control" min={period.start_date} max={toLocalDate(new Date())} value={date} onChange={(e) => setDate(e.target.value)} />}
        </Field>
        {corrected && <RememberToggle checked={remember} onChange={setRemember} />}
        {error && <Notice tone="danger">{error}</Notice>}
        <div className="flex justify-between gap-2">
          <Button variant="danger" icon="trash" onClick={() => setConfirming(true)}>
            Hapus
          </Button>
          <Button type="submit" variant="primary">
            Simpan perubahan
          </Button>
        </div>
      </form>
    </Modal>
  );
}
