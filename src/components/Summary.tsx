import { useState } from 'react';
import { vault_overview } from '../agents/analyst';
import type { build_dashboard } from '../agents/orchestrator';
import { parse_amount_field } from '../domain/money';
import { formatDate } from '../domain/period';
import { update_period_thp } from '../services/transactions';
import { useStore } from '../store';
import { Button, Modal, Money, MoneyField, Notice } from './ui';

type Dashboard = NonNullable<ReturnType<typeof build_dashboard>>;

/** Dua angka yang harus kebaca dalam sedetik. Tidak ada dekorasi di sekitarnya. */
export function Summary({ dashboard }: { dashboard: Dashboard }) {
  const { period, summary, burn, flags } = dashboard;
  const [editing, setEditing] = useState(false);
  const overdue = flags.includes('PERIOD_OVERDUE');
  const blown = burn.today_left < 0;

  return (
    <section aria-label="Ringkasan periode" className="rounded-lg border border-line bg-surface">
      <div className="p-4 sm:p-5">
        {overdue ? (
          <>
            <p className="text-sm font-semibold text-muted">Jatah hari ini</p>
            <p data-testid="today-left" className="text-2xl font-bold text-warn">
              Periode selesai
            </p>
            <p className="mt-1 text-sm text-muted">Mulai periode baru untuk dapat jatah harian lagi.</p>
          </>
        ) : (
          <>
            <p className="text-sm font-semibold text-muted">{blown ? 'Jatah hari ini kebablasan' : 'Sisa jatah hari ini'}</p>
            <p data-testid="today-left" className={`text-4xl font-bold ${blown ? 'text-danger' : 'text-accent'}`}>
              <Money value={burn.today_left} />
            </p>
            <p className="mt-1 text-sm text-muted">
              Dari jatah <Money value={burn.today_quota} />, sampai {formatDate(period.end_date)} ({burn.days_left} hari lagi)
            </p>
          </>
        )}
      </div>
      <div className="border-t border-line p-4 sm:p-5">
        <p className="text-sm font-semibold text-muted">Sisa uang periode ini</p>
        <p data-testid="remaining" className={`text-3xl font-bold ${summary.remaining < 0 ? 'text-danger' : ''}`}>
          <Money value={summary.remaining} />
        </p>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 text-sm text-muted">
          <span className="min-w-0">
            THP <Money value={period.thp} />
            {summary.total_income > 0 && (
              <>
                {' · '}Tambahan <span className="font-semibold text-accent">+<Money value={summary.total_income} /></span>
              </>
            )}
          </span>
          <Button variant="secondary" className="!min-h-10 shrink-0 whitespace-nowrap !px-3 text-sm" onClick={() => setEditing(true)}>
            Ubah THP
          </Button>
        </div>
      </div>
      {editing && <ThpModal thp={period.thp} onClose={() => setEditing(false)} />}
    </section>
  );
}

function ThpModal({ thp, onClose }: { thp: number; onClose: () => void }) {
  const [value, setValue] = useState(String(thp));
  const [error, setError] = useState('');
  const save = () => {
    const parsed = parse_amount_field(value);
    if (parsed === null) return setError('Isi nominal THP, contoh 6500000 atau 6,5jt.');
    const result = useStore.getState().run((s) => update_period_thp(s, parsed), { success: 'THP diperbarui', undoable: true, inlineError: true });
    if (result.ok) onClose();
    else setError(result.message);
  };
  return (
    <Modal title="Ubah THP periode aktif" onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <MoneyField label="THP (gaji + lembur + bonus)" value={value} onChange={setValue} error={error} />
        <Button type="submit" variant="primary" className="w-full">
          Simpan THP
        </Button>
      </form>
    </Modal>
  );
}

export function VaultStatus() {
  const data = useStore((s) => s.data);
  const vault = vault_overview(data);
  const buckets = data.savings_buckets.filter((b) => !b.archived);
  return (
    <section aria-label="Status Brankas Tabungan" className="rounded-lg border border-line bg-surface p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="min-w-0 text-sm font-semibold text-muted">Brankas Tabungan</h2>
        <a href="#tabungan" className="inline-flex min-h-10 shrink-0 items-center whitespace-nowrap rounded-md border border-line-strong bg-surface px-3 text-sm font-semibold text-ink transition-colors duration-150 hover:bg-sunken">
          Kelola
        </a>
      </div>
      <p className="text-2xl font-bold">
        <Money value={vault.total} />
      </p>
      <ul className="mt-3 divide-y divide-line border-t border-line text-sm">
        {buckets.map((b) => (
          <li key={b.id} className="flex items-center justify-between gap-3 py-2">
            <span className="truncate">{b.name}</span>
            <Money value={vault.balances[b.id] ?? 0} />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function PeriodAlerts({ dashboard }: { dashboard: Dashboard }) {
  const { flags, period, burn } = dashboard;
  return (
    <>
      {flags.includes('PERIOD_OVERDUE') && (
        <Notice
          tone="warn"
          action={
            <a href="#riwayat" className="font-bold underline underline-offset-4">
              Mulai periode baru
            </a>
          }
        >
          Periode ini berakhir {formatDate(period.end_date, true)}.
        </Notice>
      )}
      {flags.includes('OVERSPENT') && <Notice tone="danger">Sisa periode ini sudah minus.</Notice>}
      {flags.includes('PROJECTED_DEFICIT') && (
        <Notice tone="warn">
          Dengan ritme belanja sekarang, akhir periode diproyeksikan <Money value={burn.projected_end_remaining} />.
        </Notice>
      )}
    </>
  );
}
