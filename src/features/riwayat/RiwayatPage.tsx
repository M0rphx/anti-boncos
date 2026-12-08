import { useState } from 'react';
import { calculate_period_summary } from '../../agents/analyst';
import { activePeriod, formatPeriod } from '../../domain/period';
import { CATEGORIES, CATEGORY_LABEL, type Period } from '../../domain/types';
import { can_undo_close, undo_close_period } from '../../services/closePeriod';
import { update_cutoff_day, update_period_end } from '../../services/transactions';
import { useStore } from '../../store';
import { downloadBackup, downloadText } from '../../components/download';
import { csv_filename, transactions_to_csv } from '../../lib/csv';
import { ImportButton } from '../../components/ImportButton';
import { TransactionList } from '../../components/TransactionList';
import { Button, Card, ConfirmModal, EmptyState, Field, Money, SectionTitle } from '../../components/ui';
import { ClosePeriodModal } from './ClosePeriodModal';
import { RecurringBillsCard } from '../tagihan/RecurringBills';
import { ReminderCard } from '../pengingat/ReminderCard';
import { ReportSection } from './ReportSection';

export function RiwayatPage({ today }: { today: string }) {
  const data = useStore((s) => s.data);
  const period = activePeriod(data)!;
  const [closing, setClosing] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const closed = data.periods.filter((p) => p.status === 'closed').sort((a, b) => b.start_date.localeCompare(a.start_date));
  const { remaining } = calculate_period_summary(period, data.transactions, data.savings_ledger);
  const canClose = today > period.start_date;

  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-6">
      <div className="min-w-0 space-y-4">
        <Card>
          <p className="text-sm font-semibold text-muted">Periode berjalan</p>
          <p className="text-lg font-bold">{formatPeriod(period)}</p>
          <p className="text-sm text-muted">
            Sisa <Money value={remaining} />
          </p>
          <Button variant="primary" className="mt-3 w-full sm:w-auto" disabled={!canClose} onClick={() => setClosing(true)}>
            Mulai Periode Selanjutnya
          </Button>
          {!canClose && <p className="mt-2 text-sm text-muted">Bisa ditutup mulai hari kedua periode.</p>}
        </Card>

        <RecurringBillsCard today={today} />

        <ReportSection today={today} />

        {closed.length ? (
          <ul className="space-y-3">
            {closed.map((p) => (
              <ClosedPeriod key={p.id} period={p} />
            ))}
          </ul>
        ) : (
          <EmptyState title="Belum ada periode yang ditutup">Laporan periode lalu muncul di sini setelah lu mulai periode baru.</EmptyState>
        )}
      </div>

      <aside className="space-y-4" aria-label="Data dan pengaturan">
        <Card>
          <SectionTitle>Cadangan data</SectionTitle>
          <p className="mb-3 text-sm text-muted">Data hanya ada di browser ini dan tidak terenkripsi. Simpan file backup di tempat yang aman.</p>
          <div className="flex flex-col gap-2">
            <Button
              icon="download"
              onClick={() => {
                const file = downloadBackup();
                useStore.getState().notify(`Diunduh: ${file}`);
              }}
            >
              Export backup
            </Button>
            <Button
              icon="download"
              disabled={data.transactions.length === 0}
              onClick={() => {
                const file = csv_filename(today);
                downloadText(file, transactions_to_csv(data), 'text/csv;charset=utf-8');
                useStore.getState().notify(`Diunduh: ${file}`);
              }}
            >
              Export CSV
            </Button>
            <ImportButton replacesData />
          </div>
        </Card>

        <Card>
          <SectionTitle>Pengaturan periode</SectionTitle>
          <div className="space-y-4">
            <Field label="Tanggal gajian" hint="Berlaku mulai periode berikutnya.">
              {(p) => (
                <select
                  {...p}
                  className="control"
                  value={data.settings.cutoff_start_day}
                  onChange={(e) => useStore.getState().run((s) => update_cutoff_day(s, Number(e.target.value)), { success: 'Tanggal gajian disimpan', undoable: true })}
                >
                  {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                    <option key={d} value={d}>
                      Tanggal {d}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Akhir periode berjalan">
              {(p) => (
                <input
                  {...p}
                  type="date"
                  className="control"
                  min={period.start_date}
                  value={period.end_date}
                  onChange={(e) => e.target.value && useStore.getState().run((s) => update_period_end(s, e.target.value), { success: 'Akhir periode diubah', undoable: true })}
                />
              )}
            </Field>
          </div>
        </Card>

        <ReminderCard />

        {can_undo_close(data) && (
          <Card>
            <SectionTitle>Salah tutup?</SectionTitle>
            <p className="mb-3 text-sm text-muted">Bisa dibatalkan selama periode baru belum punya catatan sendiri.</p>
            <Button variant="danger" onClick={() => setUndoing(true)}>
              Batalkan tutup periode
            </Button>
          </Card>
        )}
      </aside>

      {closing && <ClosePeriodModal today={today} onClose={() => setClosing(false)} />}
      {undoing && (
        <ConfirmModal
          title="Batalkan tutup periode?"
          confirmLabel="Ya, batalkan"
          onClose={() => setUndoing(false)}
          onConfirm={() => useStore.getState().run(undo_close_period, { success: 'Periode sebelumnya dibuka lagi' })}
        >
          Periode baru (termasuk THP-nya) dihapus, sweep atau penutup defisit dibalik, dan periode sebelumnya aktif lagi.
        </ConfirmModal>
      )}
    </div>
  );
}

function ClosedPeriod({ period }: { period: Period }) {
  const data = useStore((s) => s.data);
  const snapshot = period.closing_snapshot!;
  const summary = calculate_period_summary(period, data.transactions, data.savings_ledger);
  const own = data.transactions.filter((t) => t.period_id === period.id);
  const bucket = data.savings_buckets.find((b) => b.id === snapshot.sweep_bucket_id)?.name ?? '';
  const fate = {
    sweep: `Disapu ke ${bucket}`,
    rollover: 'Di-rollover',
    deficit_carried: 'Defisit dibawa',
    deficit_covered: `Defisit ditutup dari ${bucket}`,
    none: 'Pas, tanpa sisa',
  }[snapshot.disposition];

  const rows = [
    ['THP', period.thp],
    ['Bawaan periode sebelumnya / penyesuaian', summary.carry_in],
    ['Dicairkan dari tabungan', snapshot.total_withdraw_to_budget],
    ['Pemasukan tambahan', snapshot.total_income ?? 0],
    ['Pengeluaran konsumsi', snapshot.total_expense],
    ['Setoran tabungan', snapshot.total_deposit],
    ['Sisa akhir', snapshot.ending_remaining],
  ] as const;

  return (
    <li className="rounded-lg border border-line bg-surface">
      <details>
        <summary className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2">
          <span className="font-bold">{formatPeriod(period)}</span>
          <span className="text-sm text-muted">
            {fate} <Money value={snapshot.ending_remaining} className={snapshot.ending_remaining < 0 ? 'text-danger' : 'text-ink'} />
          </span>
        </summary>
        <div className="space-y-4 border-t border-line p-4">
          <dl className="space-y-1 text-sm">
            {rows.filter(([label, value]) => label !== 'Pemasukan tambahan' || value > 0).map(([label, value]) => (
              <div key={label} className="flex justify-between gap-3">
                <dt className="text-muted">{label}</dt>
                <dd>
                  <Money value={value} />
                </dd>
              </div>
            ))}
          </dl>
          {snapshot.total_expense > 0 && (
            <dl className="space-y-1 border-t border-line pt-3 text-sm">
              {CATEGORIES.filter((c) => summary.by_category[c] > 0).map((c) => (
                <div key={c} className="flex justify-between gap-3">
                  <dt className="text-muted">{CATEGORY_LABEL[c]}</dt>
                  <dd>
                    <Money value={summary.by_category[c]} />
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {own.length > 0 && <TransactionList transactions={own} searchable />}
        </div>
      </details>
    </li>
  );
}
