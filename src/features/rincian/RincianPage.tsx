import { daily_series } from '../../agents/analyst/aggregate';
import { build_dashboard } from '../../agents/orchestrator';
import { CATEGORIES, CATEGORY_LABEL } from '../../domain/types';
import { useStore } from '../../store';
import { Icon } from '../../components/icons';
import { CategoryDonutChart, DailyTrendChart } from '../../components/Charts';
import { PeriodAlerts, Summary, VaultStatus } from '../../components/Summary';
import { TransactionList } from '../../components/TransactionList';
import { Bar, Card, categoryColor, EmptyState, Money, SectionTitle } from '../../components/ui';

const percent = (v: number | null) => (v === null ? '-' : `${Math.round(v * 100)}%`);

export function RincianPage({ today }: { today: string }) {
  const data = useStore((s) => s.data);
  const dashboard = build_dashboard(data, today)!;
  const { period, summary, burn, delta, tips } = dashboard;
  const own = data.transactions.filter((t) => t.period_id === period.id);
  const scale = Math.max(summary.available, summary.total_expense + summary.total_deposit, 1);
  const segments = [
    { label: 'Terpakai', value: summary.total_expense, share: summary.pct_spent, color: 'var(--ink)' },
    { label: 'Ditabung', value: summary.total_deposit, share: summary.pct_saved, color: 'var(--accent)' },
    { label: 'Sisa', value: Math.max(summary.remaining, 0), share: summary.available > 0 ? Math.max(summary.remaining, 0) / summary.available : null, color: 'var(--line-strong)' },
  ];
  const categories = CATEGORIES.filter((c) => summary.by_category[c] > 0).sort((a, b) => summary.by_category[b] - summary.by_category[a]);
  const deposits = Object.entries(summary.deposits_by_bucket).sort((a, b) => b[1] - a[1]);

  const overdue = dashboard.flags.includes('PERIOD_OVERDUE');
  const metrics = [
    ['Batas aman per hari', overdue ? 'Periode selesai' : <Money value={burn.safe_daily_limit} />],
    ['Rata-rata harian, tanpa tagihan', <Money value={burn.variable_burn_daily} />],
    ['Proyeksi sisa akhir periode', overdue ? 'Periode selesai' : <Money value={burn.projected_end_remaining} className={burn.projected_end_remaining < 0 ? 'text-danger' : ''} />],
    ['Hari tersisa', <span className="num">{overdue ? 0 : burn.days_left} dari {burn.days_total}</span>],
  ] as const;

  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-6">
      <aside className="space-y-4 lg:order-2" aria-label="Ringkasan">
        <Summary dashboard={dashboard} />
        <div className="hidden lg:block">
          <VaultStatus />
        </div>
      </aside>

      <div className="min-w-0 space-y-4 lg:order-1">
        <PeriodAlerts dashboard={dashboard} />

        <Card>
          <SectionTitle aside={<>Dana periode <Money value={summary.available} /></>}>Komposisi</SectionTitle>
          <div className="flex h-4 gap-0.5 overflow-hidden rounded-sm bg-sunken" aria-hidden="true">
            {segments.map((s) => s.value > 0 && <div key={s.label} style={{ width: `${(s.value / scale) * 100}%`, background: s.color }} />)}
          </div>
          <dl className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
            {segments.map((s) => (
              <div key={s.label} className="flex items-center justify-between gap-2 sm:block">
                <dt className="flex items-center gap-2 text-sm text-muted">
                  <span className="size-2.5 rounded-sm" style={{ background: s.color }} aria-hidden="true" />
                  {s.label} <span className="num">{percent(s.share)}</span>
                </dt>
                <dd className="font-bold">
                  <Money value={s.value} />
                </dd>
              </div>
            ))}
          </dl>
          <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-line pt-4">
            {metrics.map(([label, value]) => (
              <div key={label}>
                <dt className="text-sm text-muted">{label}</dt>
                <dd className="font-bold">{value}</dd>
              </div>
            ))}
          </dl>
        </Card>

        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
          <Card>
            <SectionTitle aside={<Money value={summary.total_expense} />}>Ke mana uangnya pergi</SectionTitle>
            {categories.length ? (
              <div className="mb-4">
                <CategoryDonutChart totals={summary.by_category} legend={false} />
              </div>
            ) : null}
            {categories.length ? (
              <ul className="space-y-3">
                {categories.map((c) => (
                  <li key={c}>
                    <div className="mb-1 flex justify-between gap-2 text-sm">
                      <span className="font-medium">{CATEGORY_LABEL[c]}</span>
                      <span>
                        <Money value={summary.by_category[c]} /> <span className="num text-muted">{percent(summary.by_category[c] / summary.total_expense)}</span>
                      </span>
                    </div>
                    <Bar value={summary.by_category[c] / summary.total_expense} color={categoryColor(c)} label={CATEGORY_LABEL[c]} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">Belum ada pengeluaran konsumsi.</p>
            )}
            {delta && delta.total_previous > 0 && (
              <p className="mt-4 border-t border-line pt-3 text-sm text-muted">
                Di hari ke-{delta.day_index} periode lalu totalnya <Money value={delta.total_previous} />, sekarang <Money value={delta.total_now} />.
              </p>
            )}
          </Card>

          <Card>
            <SectionTitle aside={<>Saving rate <span className="num">{percent(summary.saving_rate)}</span></>}>Disisihkan periode ini</SectionTitle>
            {deposits.length ? (
              <ul className="space-y-3">
                {deposits.map(([id, amount]) => {
                  const name = data.savings_buckets.find((b) => b.id === id)?.name ?? '?';
                  return (
                    <li key={id}>
                      <div className="mb-1 flex justify-between gap-2 text-sm">
                        <span className="min-w-0 truncate font-medium" title={name}>{name}</span>
                        <Money value={amount} className="shrink-0 text-accent" />
                      </div>
                      <Bar value={amount / summary.total_deposit} label={name} />
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-sm text-muted">Belum ada setoran. Coba ketik “nabung 100rb”.</p>
            )}
          </Card>
        </div>

        <Card>
          <SectionTitle aside={overdue ? undefined : <>Batas aman <Money value={burn.safe_daily_limit} /></>}>Tren Pengeluaran Harian</SectionTitle>
          <DailyTrendChart days={daily_series(own, period.start_date, period.end_date)} {...(overdue ? {} : { limit: burn.safe_daily_limit })} label="Pengeluaran tanpa tagihan wajib" />
          <p className="mt-2 text-sm text-muted">Tagihan wajib tidak dihitung, sama seperti batas aman.</p>
        </Card>

        <Card>
          <SectionTitle>Tips dari data lu</SectionTitle>
          <ul className="divide-y divide-line">
            {tips.map((tip) => (
              <li key={tip.id} className="flex gap-3 py-3 first:pt-0 last:pb-0">
                <Icon
                  name={tip.tone === 'warning' ? 'alert' : tip.tone === 'positive' ? 'check' : 'info'}
                  className={`mt-0.5 size-5 ${tip.tone === 'warning' ? 'text-warn' : tip.tone === 'positive' ? 'text-accent' : 'text-muted'}`}
                />
                <div>
                  <h3 className="font-bold">{tip.title}</h3>
                  <p className="max-w-prose text-sm text-muted">{tip.body}</p>
                </div>
              </li>
            ))}
          </ul>
        </Card>

        {own.length ? (
          <Card>
            <SectionTitle aside={`${own.length} item`}>Semua transaksi</SectionTitle>
            <TransactionList transactions={own} editablePeriod={period} searchable />
          </Card>
        ) : (
          <EmptyState title="Belum ada transaksi">Catatan dari tab Catat muncul di sini.</EmptyState>
        )}
      </div>
    </div>
  );
}
