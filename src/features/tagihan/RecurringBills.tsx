import { useState } from 'react';
import { calculate_period_burn_rate, calculate_period_summary } from '../../agents/analyst';
import { formatRupiah, parse_amount_field } from '../../domain/money';
import { activePeriod } from '../../domain/period';
import { CATEGORY_LABEL, type Category, type RecurringBill } from '../../domain/types';
import { add_bill, bills_of, delete_bill, pending_bills, recorded_bill_ids, record_recurring_bills, update_bill } from '../../services/recurring';
import { useStore } from '../../store';
import { make_ctx } from '../../store/ctx';
import { CategorySelect } from '../../components/fields';
import { Button, Card, CategoryBadge, ConfirmModal, EmptyState, Field, Modal, Money, MoneyField, Notice, SectionTitle } from '../../components/ui';

const DISMISS_KEY = 'anti-boncos:bills-prompt-dismissed';

function dismissedFor(periodId: string): boolean {
  try {
    return window.sessionStorage.getItem(DISMISS_KEY) === periodId;
  } catch {
    return false;
  }
}

/** Pengingat di tab Catat: hanya muncul kalau ada tagihan aktif yang belum tercatat di periode ini. */
export function BillsPrompt({ today }: { today: string }) {
  const data = useStore((s) => s.data);
  const period = activePeriod(data);
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(() => (period ? dismissedFor(period.id) : false));
  const pending = pending_bills(data);
  if (!period || pending.length === 0 || hidden) return null;
  const total = pending.reduce((a, b) => a + b.amount, 0);

  return (
    <>
      <Notice
        tone="info"
        action={
          <span className="flex gap-1">
            <Button
              variant="ghost"
              onClick={() => {
                try {
                  window.sessionStorage.setItem(DISMISS_KEY, period.id);
                } catch {
                  /* hanya kenyamanan */
                }
                setHidden(true);
              }}
            >
              Nanti
            </Button>
            <Button variant="primary" onClick={() => setOpen(true)}>
              Catat
            </Button>
          </span>
        }
      >
        {pending.length} tagihan rutin belum tercatat periode ini (<span className="num">{formatRupiah(total)}</span>).
      </Notice>
      {open && <RecordBillsModal today={today} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Checklist tagihan yang belum tercatat, dengan dampaknya ke sisa uang dan jatah hari ini. */
export function RecordBillsModal({ today, onClose }: { today: string; onClose: () => void }) {
  const data = useStore((s) => s.data);
  const pending = pending_bills(data);
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');
  const chosen = pending.filter((b) => !skipped.has(b.id));
  const total = chosen.reduce((a, b) => a + b.amount, 0);
  const period = activePeriod(data)!;

  const before = calculate_period_summary(period, data.transactions, data.savings_ledger).remaining;
  const burnBefore = calculate_period_burn_rate(period, data.transactions, data.savings_ledger, today);
  const simulated = chosen.length ? record_recurring_bills(data, { ...make_ctx(), today }, chosen.map((b) => b.id)) : null;
  const burnAfter = simulated?.ok ? calculate_period_burn_rate(period, simulated.state.transactions, simulated.state.savings_ledger, today) : null;
  const after = before - total;

  const toggle = (id: string) =>
    setSkipped((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const record = () => {
    const ids = chosen.map((b) => b.id);
    const result = useStore.getState().run((s, ctx) => record_recurring_bills(s, ctx, ids), { success: `${ids.length} tagihan rutin tercatat`, undoable: true, inlineError: true });
    if (result.ok) onClose();
    else setError(result.message);
  };

  return (
    <Modal title="Catat tagihan rutin" onClose={onClose}>
      {pending.length === 0 ? (
        <p className="text-sm text-muted">Semua tagihan rutin aktif sudah tercatat di periode ini.</p>
      ) : (
        <>
          <ul className="divide-y divide-line rounded-md border border-line">
            {pending.map((b) => (
              <li key={b.id}>
                <label className="flex min-h-12 cursor-pointer items-center gap-3 px-3 py-2">
                  <input type="checkbox" className="size-5" checked={!skipped.has(b.id)} onChange={() => toggle(b.id)} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{b.name}</span>
                    <span className="text-xs text-muted">{CATEGORY_LABEL[b.category]}</span>
                  </span>
                  <Money value={b.amount} className="font-semibold" />
                </label>
              </li>
            ))}
          </ul>
          <dl className="space-y-1 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Sisa uang periode ini</dt>
              <dd>
                <Money value={before} /> → <Money value={after} className={after < 0 ? 'font-bold text-danger' : 'font-bold'} />
              </dd>
            </div>
            {burnAfter && (
              <div className="flex justify-between gap-3">
                <dt className="text-muted">Sisa jatah hari ini</dt>
                <dd>
                  <Money value={burnBefore.today_left} /> → <Money value={burnAfter.today_left} className="font-bold" />
                </dd>
              </div>
            )}
          </dl>
          {after < 0 && <Notice tone="warn">Sisa uang jadi minus setelah tagihan ini dicatat.</Notice>}
          <p className="text-sm text-muted">Dicatat hari ini sebagai pengeluaran biasa. Kalau nominal bulan ini beda, ubah dari daftar transaksi.</p>
          {error && <Notice tone="danger">{error}</Notice>}
          <Button variant="primary" className="w-full" disabled={chosen.length === 0} onClick={record}>
            Catat {chosen.length} tagihan
          </Button>
        </>
      )}
    </Modal>
  );
}

type BillModal = { kind: 'new' } | { kind: 'edit'; bill: RecurringBill } | { kind: 'record' } | null;

/** Kelola daftar tagihan rutin (tab Riwayat). */
export function RecurringBillsCard({ today }: { today: string }) {
  const data = useStore((s) => s.data);
  const bills = bills_of(data);
  const recorded = recorded_bill_ids(data);
  const pending = pending_bills(data);
  const [modal, setModal] = useState<BillModal>(null);
  const activeTotal = bills.filter((b) => b.active).reduce((a, b) => a + b.amount, 0);

  return (
    <Card>
      <SectionTitle aside={bills.length ? <>Aktif <Money value={activeTotal} /></> : undefined}>Tagihan rutin</SectionTitle>
      {bills.length === 0 ? (
        <EmptyState title="Belum ada tagihan rutin">Daftarkan kos, wifi, listrik, atau cicilan sekali, lalu catat semuanya sekali klik tiap periode gajian.</EmptyState>
      ) : (
        <ul className="divide-y divide-line">
          {bills.map((b) => (
            <li key={b.id} className="flex items-center gap-3 py-2">
              <div className="min-w-0 flex-1">
                <p className={`truncate font-semibold ${b.active ? '' : 'text-muted line-through'}`}>{b.name}</p>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
                  <CategoryBadge category={b.category} />
                  {b.active && recorded.has(b.id) && <span className="font-semibold text-accent">✓ Tercatat periode ini</span>}
                  {!b.active && <span>Nonaktif</span>}
                </p>
              </div>
              <Money value={b.amount} className="font-semibold" />
              <label className="flex min-h-11 items-center gap-1.5 text-sm">
                <input
                  type="checkbox"
                  className="size-5"
                  checked={b.active}
                  aria-label={`Aktifkan ${b.name}`}
                  onChange={(e) => useStore.getState().run((s) => update_bill(s, b.id, { active: e.target.checked }), { success: e.target.checked ? 'Tagihan diaktifkan' : 'Tagihan dinonaktifkan', undoable: true })}
                />
                <span className="sr-only sm:not-sr-only">Aktif</span>
              </label>
              <Button variant="ghost" aria-label={`Ubah ${b.name}`} onClick={() => setModal({ kind: 'edit', bill: b })}>
                Ubah
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button icon="plus" onClick={() => setModal({ kind: 'new' })}>
          Tambah tagihan
        </Button>
        <Button variant="primary" disabled={pending.length === 0} onClick={() => setModal({ kind: 'record' })}>
          Catat tagihan rutin periode ini
        </Button>
      </div>
      {bills.length > 0 && pending.length === 0 && <p className="mt-2 text-sm text-muted">Semua tagihan aktif sudah tercatat di periode ini.</p>}

      {modal?.kind === 'record' && <RecordBillsModal today={today} onClose={() => setModal(null)} />}
      {(modal?.kind === 'new' || modal?.kind === 'edit') && <BillFormModal bill={modal.kind === 'edit' ? modal.bill : undefined} onClose={() => setModal(null)} />}
    </Card>
  );
}

function BillFormModal({ bill, onClose }: { bill?: RecurringBill; onClose: () => void }) {
  const [name, setName] = useState(bill?.name ?? '');
  const [amount, setAmount] = useState(bill ? new Intl.NumberFormat('id-ID').format(bill.amount) : '');
  const [category, setCategory] = useState<Category>(bill?.category ?? 'tagihan_wajib');
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);

  const save = () => {
    const value = parse_amount_field(amount) ?? 0;
    const result = useStore.getState().run(
      (s, ctx) => (bill ? update_bill(s, bill.id, { name, amount: value, category }) : add_bill(s, ctx, { name, amount: value, category })),
      { success: bill ? 'Tagihan diperbarui' : 'Tagihan ditambahkan', undoable: true, inlineError: true },
    );
    if (result.ok) onClose();
    else setError(result.message);
  };

  if (confirming && bill) {
    return (
      <ConfirmModal title="Hapus tagihan rutin?" confirmLabel="Hapus" onClose={onClose} onConfirm={() => useStore.getState().run((s) => delete_bill(s, bill.id), { success: 'Tagihan dihapus', undoable: true })}>
        <strong className="text-ink">{bill.name}</strong> dihapus dari daftar. Transaksi yang sudah tercatat tidak ikut terhapus.
      </ConfirmModal>
    );
  }

  return (
    <Modal title={bill ? 'Ubah tagihan rutin' : 'Tagihan rutin baru'} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <Field label="Nama">{(p) => <input {...p} className="control" maxLength={80} placeholder="Kosan" value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <MoneyField label="Nominal per periode" value={amount} onChange={setAmount} />
        <CategorySelect value={category} onChange={setCategory} />
        {error && <Notice tone="danger">{error}</Notice>}
        <div className="flex justify-between gap-2">
          {bill ? (
            <Button variant="danger" icon="trash" onClick={() => setConfirming(true)}>
              Hapus
            </Button>
          ) : (
            <span />
          )}
          <Button type="submit" variant="primary">
            Simpan
          </Button>
        </div>
      </form>
    </Modal>
  );
}
