import { useState } from 'react';
import { bucket_progress, calculate_period_summary, vault_overview } from '../../agents/analyst';
import { signedAmount } from '../../domain/ledger';
import { formatRupiah, parse_amount_field } from '../../domain/money';
import { activePeriod, formatDate } from '../../domain/period';
import type { AppState, Ctx, LedgerType, SavingsBucket, ServiceResult } from '../../domain/types';
import { archive_bucket, create_bucket, delete_ledger_entry, rename_bucket, set_bucket_target, set_default_bucket, set_opening_balance, withdraw_from_bucket } from '../../services/savings';
import { commit_transactions } from '../../services/transactions';
import { useStore } from '../../store';
import { Bar, Button, Card, ConfirmModal, EmptyState, Field, IconButton, Modal, Money, MoneyField, Notice, SectionTitle } from '../../components/ui';

const LEDGER_LABEL: Record<LedgerType, string> = {
  opening_balance: 'Saldo awal',
  deposit: 'Setoran',
  sweep: 'Sweep Sisa Periode',
  withdraw_spend: 'Dipakai',
  withdraw_to_budget: 'Dicairkan ke budget',
};

type Action = { kind: 'deposit' | 'spend' | 'to_budget' | 'manage'; bucket: SavingsBucket } | { kind: 'new' };

type Operation = (state: AppState, ctx: Ctx) => ServiceResult<object>;

/** Jalankan service dari modal: tutup kalau sukses, tampilkan error di tempat kalau gagal. */
function useModalRun(onClose: () => void) {
  const [error, setError] = useState('');
  const run = (operation: Operation, success: string) => {
    const result = useStore.getState().run(operation, { success, undoable: true, inlineError: true });
    if (result.ok) onClose();
    else setError(result.message);
  };
  return { error, setError, run };
}

export function TabunganPage() {
  const data = useStore((s) => s.data);
  const [action, setAction] = useState<Action | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const { total, balances } = vault_overview(data);
  const buckets = data.savings_buckets.filter((b) => !b.archived);
  const period = activePeriod(data)!;
  const history = [...data.savings_ledger].reverse().slice(0, 30);
  const bucketName = (id: string) => data.savings_buckets.find((b) => b.id === id)?.name ?? '?';
  const close = () => setAction(null);

  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-6">
      <div className="min-w-0 space-y-4">
        <Card className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-muted">Total tabungan lintas periode</p>
            <p className="text-4xl font-bold text-accent">
              <Money value={total} />
            </p>
          </div>
          <Button variant="primary" icon="plus" onClick={() => setAction({ kind: 'new' })}>
            Kantong baru
          </Button>
        </Card>

        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {buckets.map((bucket) => {
            const balance = balances[bucket.id] ?? 0;
            return (
              <li key={bucket.id} className="rounded-lg border border-line bg-surface p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="truncate font-bold">{bucket.name}</h2>
                    {bucket.is_default_sweep && <p className="text-xs text-muted">Tujuan sweep utama</p>}
                  </div>
                  <Button variant="secondary" className="!min-h-10 shrink-0 whitespace-nowrap !px-3 text-sm" onClick={() => setAction({ kind: 'manage', bucket })} aria-label={`Kelola ${bucket.name}`}>
                    Kelola
                  </Button>
                </div>
                <p className="mt-3 text-2xl font-bold">
                  <Money value={balance} />
                </p>
                <TargetProgress bucket={bucket} balance={balance} onSet={() => setAction({ kind: 'manage', bucket })} />
                <div className="mt-3 grid grid-cols-3 gap-2">
                  <Button className="!px-2" onClick={() => setAction({ kind: 'deposit', bucket })}>
                    Setor
                  </Button>
                  <Button className="!px-2" disabled={balance === 0} onClick={() => setAction({ kind: 'spend', bucket })}>
                    Pakai
                  </Button>
                  <Button className="!px-2" disabled={balance === 0} onClick={() => setAction({ kind: 'to_budget', bucket })}>
                    Cairkan
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      <aside aria-label="Mutasi tabungan">
        {history.length ? (
          <Card>
            <SectionTitle>Mutasi terakhir</SectionTitle>
            <ul className="divide-y divide-line">
              {history.map((entry) => {
                const removable = entry.period_id === period.id && entry.type !== 'deposit' && entry.type !== 'sweep';
                const value = signedAmount(entry);
                return (
                  <li key={entry.id} className="flex items-center gap-2 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{bucketName(entry.bucket_id)}</p>
                      <p className="truncate text-xs text-muted">
                        {formatDate(entry.local_date)}, {LEDGER_LABEL[entry.type]}
                        {entry.note && entry.type !== 'sweep' ? `: ${entry.note}` : ''}
                      </p>
                    </div>
                    <span className={`num text-sm font-semibold ${value > 0 ? 'text-accent' : 'text-danger'}`}>
                      {value > 0 ? '+' : ''}
                      {formatRupiah(value)}
                    </span>
                    {removable && <IconButton icon="trash" label={`Hapus ${LEDGER_LABEL[entry.type]} ${bucketName(entry.bucket_id)}`} onClick={() => setRemoving(entry.id)} />}
                  </li>
                );
              })}
            </ul>
          </Card>
        ) : (
          <EmptyState title="Brankas masih kosong">Setor lewat tombol Setor, atau ketik “nabung 100rb” di tab Catat.</EmptyState>
        )}
      </aside>

      {action?.kind === 'new' && <NewBucketModal onClose={close} />}
      {action?.kind === 'deposit' && <DepositModal bucket={action.bucket} onClose={close} />}
      {(action?.kind === 'spend' || action?.kind === 'to_budget') && (
        <WithdrawModal bucket={action.bucket} mode={action.kind} balance={balances[action.bucket.id] ?? 0} onClose={close} />
      )}
      {action?.kind === 'manage' && <ManageModal bucket={action.bucket} onClose={close} />}
      {removing && (
        <ConfirmModal
          title="Hapus mutasi ini?"
          confirmLabel="Hapus"
          onClose={() => setRemoving(null)}
          onConfirm={() => useStore.getState().run((s) => delete_ledger_entry(s, removing), { success: 'Mutasi dihapus', undoable: true })}
        >
          Saldo kantong akan dihitung ulang.
        </ConfirmModal>
      )}
    </div>
  );
}

const periodsText = (n: number) => (n > 120 ? 'lebih dari 10 tahun' : `±${n} periode lagi`);

function TargetProgress({ bucket, balance, onSet }: { bucket: SavingsBucket; balance: number; onSet: () => void }) {
  const periods = useStore((s) => s.data.periods);
  const ledger = useStore((s) => s.data.savings_ledger);
  if (!bucket.target_amount) {
    return (
      <Button variant="secondary" className="mt-1 !min-h-10 !px-3 text-sm" onClick={onSet}>
        Atur target
      </Button>
    );
  }
  const p = bucket_progress(bucket.target_amount, balance, periods, ledger, bucket.id);
  return (
    <div className="mt-2 space-y-1.5">
      <Bar value={balance / p.target} label={`Progres target ${bucket.name}`} />
      <p className="flex flex-wrap justify-between gap-x-3 text-sm">
        <span className="num font-semibold">{p.pct}% tercapai</span>
        <span className="text-muted">
          Target <Money value={p.target} />
        </span>
      </p>
      {p.reached ? (
        <p className="text-sm font-semibold text-accent">✓ Target tercapai</p>
      ) : (
        <p className="text-sm text-muted">
          Kurang <Money value={p.remaining} />
          {p.periods_left !== null && p.avg_per_period !== null
            ? `, ${periodsText(p.periods_left)} dengan setoran rata-rata `
            : '. Estimasi muncul setelah ada setoran.'}
          {p.periods_left !== null && p.avg_per_period !== null && <Money value={p.avg_per_period} />}
          {p.basis_partial && p.periods_left !== null && ' (baru dari periode berjalan)'}
        </p>
      )}
    </div>
  );
}

function NewBucketModal({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('');
  const { error, run } = useModalRun(onClose);
  return (
    <Modal title="Kantong baru" onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          run((s, ctx) => create_bucket(s, ctx, name), 'Kantong dibuat');
        }}
      >
        <Field label="Nama kantong" error={error}>
          {(p) => <input {...p} className="control" maxLength={80} placeholder="Beli Hape" value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <Button type="submit" variant="primary" className="w-full">
          Buat kantong
        </Button>
      </form>
    </Modal>
  );
}

function DepositModal({ bucket, onClose }: { bucket: SavingsBucket; onClose: () => void }) {
  const data = useStore((s) => s.data);
  const [value, setValue] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const { error, setError, run } = useModalRun(onClose);
  const amount = parse_amount_field(value);
  const { remaining } = calculate_period_summary(activePeriod(data)!, data.transactions, data.savings_ledger);
  const exceeds = amount !== null && amount > remaining;

  return (
    <Modal title={`Setor ke ${bucket.name}`} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!amount) return setError('Isi nominal lebih dari nol.');
          run(
            (s, ctx) =>
              commit_transactions(s, ctx, [
                { type: 'saving_deposit', item_name: `nabung ${bucket.name.toLowerCase()}`, amount, bucket_id: bucket.id, local_date: ctx.today, raw_input: '', source: 'user' },
              ]),
            '1 transaksi tersimpan',
          );
        }}
      >
        <MoneyField label="Nominal setoran" value={value} onChange={(v) => { setValue(v); setConfirmed(false); setError(''); }} error={error} hint="Mengurangi sisa uang periode ini." />
        {exceeds && (
          <label className="flex items-center gap-2 rounded-md bg-warn-soft px-3 py-2 text-sm font-medium text-warn">
            <input type="checkbox" className="size-5" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
            Sisa periode jadi {formatRupiah(remaining - amount)}. Tetap setor.
          </label>
        )}
        <Button type="submit" variant="primary" className="w-full" disabled={exceeds && !confirmed}>
          Setor
        </Button>
      </form>
    </Modal>
  );
}

function WithdrawModal({ bucket, mode, balance, onClose }: { bucket: SavingsBucket; mode: 'spend' | 'to_budget'; balance: number; onClose: () => void }) {
  const [value, setValue] = useState('');
  const [note, setNote] = useState('');
  const { error, setError, run } = useModalRun(onClose);
  const spend = mode === 'spend';
  return (
    <Modal title={`${spend ? 'Pakai' : 'Cairkan'} dari ${bucket.name}`} onClose={onClose}>
      <p className="text-sm text-muted">
        {spend
          ? 'Uangnya langsung dibelanjakan. Sisa budget periode ini tidak berubah, dan tidak dihitung sebagai boros.'
          : 'Uangnya masuk lagi ke budget. Sisa uang periode ini bertambah.'}
      </p>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const amount = parse_amount_field(value);
          if (!amount) return setError('Isi nominal lebih dari nol.');
          run((s, ctx) => withdraw_from_bucket(s, ctx, bucket.id, amount, mode, note), spend ? 'Tabungan dipakai' : 'Dicairkan ke budget');
        }}
      >
        <MoneyField label={`Nominal (saldo ${formatRupiah(balance)})`} value={value} onChange={(v) => { setValue(v); setError(''); }} error={error} />
        <Button variant="secondary" className="!min-h-10 !px-3 text-sm" onClick={() => setValue(String(balance))}>
          Pakai semua saldo
        </Button>
        <Field label="Catatan (opsional)">
          {(p) => <input {...p} className="control" maxLength={80} placeholder={spend ? 'Beli hape' : 'Butuh buat bulan ini'} value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
        <Button type="submit" variant="primary" className="w-full">
          {spend ? 'Pakai tabungan' : 'Cairkan ke budget'}
        </Button>
      </form>
    </Modal>
  );
}

function ManageModal({ bucket, onClose }: { bucket: SavingsBucket; onClose: () => void }) {
  const hasOpening = useStore((s) => s.data.savings_ledger.some((l) => l.bucket_id === bucket.id && l.type === 'opening_balance'));
  const [name, setName] = useState(bucket.name);
  const [opening, setOpening] = useState('');
  const [target, setTarget] = useState(bucket.target_amount ? new Intl.NumberFormat('id-ID').format(bucket.target_amount) : '');
  const [confirming, setConfirming] = useState(false);
  const { error, setError, run } = useModalRun(onClose);

  if (confirming) {
    return (
      <ConfirmModal
        title="Arsipkan kantong?"
        confirmLabel="Arsipkan"
        onClose={onClose}
        onConfirm={() => useStore.getState().run((s) => archive_bucket(s, bucket.id), { success: 'Kantong diarsipkan', undoable: true })}
      >
        <strong className="text-ink">{bucket.name}</strong> disembunyikan. Riwayatnya tetap ada.
      </ConfirmModal>
    );
  }

  return (
    <Modal title={`Kelola ${bucket.name}`} onClose={onClose}>
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          run((s) => rename_bucket(s, bucket.id, name), 'Nama diperbarui');
        }}
      >
        <Field label="Nama kantong">{(p) => <input {...p} className="control" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <Button type="submit">Simpan nama</Button>
      </form>
      <form
        className="space-y-2 border-t border-line pt-4"
        onSubmit={(e) => {
          e.preventDefault();
          const amount = parse_amount_field(target);
          if (!amount) return setError('Isi target lebih dari nol, atau pakai Hapus target.');
          run((s) => set_bucket_target(s, bucket.id, amount), 'Target disimpan');
        }}
      >
        <MoneyField label="Target tabungan (opsional)" value={target} onChange={setTarget} hint="Misalnya Rp5.000.000 untuk Beli Hape." />
        <div className="flex flex-wrap gap-2">
          <Button type="submit">Simpan target</Button>
          {bucket.target_amount && (
            <Button variant="ghost" onClick={() => run((s) => set_bucket_target(s, bucket.id, null), 'Target dihapus')}>
              Hapus target
            </Button>
          )}
        </div>
      </form>
      {!hasOpening && (
        <form
          className="space-y-2 border-t border-line pt-4"
          onSubmit={(e) => {
            e.preventDefault();
            const amount = parse_amount_field(opening);
            if (!amount) return setError('Isi saldo awal lebih dari nol.');
            run((s, ctx) => set_opening_balance(s, ctx, bucket.id, amount), 'Saldo awal dicatat');
          }}
        >
          <MoneyField label="Saldo awal" value={opening} onChange={setOpening} hint="Uang yang sudah ada sebelum pakai app. Tidak mengurangi sisa budget." />
          <Button type="submit">Catat saldo awal</Button>
        </form>
      )}
      {error && <Notice tone="danger">{error}</Notice>}
      {!bucket.is_default_sweep && (
        <div className="flex flex-wrap gap-2 border-t border-line pt-4">
          <Button onClick={() => run((s) => set_default_bucket(s, bucket.id), 'Kantong sweep utama diganti')}>Jadikan tujuan sweep</Button>
          <Button variant="danger" onClick={() => setConfirming(true)}>
            Arsipkan
          </Button>
        </div>
      )}
    </Modal>
  );
}
