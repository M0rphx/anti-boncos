import { useState } from 'react';
import { available_years, daily_series, savings_trend, month_range, monthly_series, MONTH_LONG, summarize_transactions, transactions_in } from '../../agents/analyst/aggregate';
import { AssetTrendChart, CategoryDonutChart, DailyTrendChart, MonthlyTrendChart } from '../../components/Charts';
import { TransactionList } from '../../components/TransactionList';
import { Card, EmptyState, Field, Money, SectionTitle } from '../../components/ui';
import { useStore } from '../../store';

/** Laporan tahunan (bulan = null) atau bulanan, dari semua transaksi lintas periode. */
export function ReportSection({ today }: { today: string }) {
  const transactions = useStore((s) => s.data.transactions);
  const periods = useStore((s) => s.data.periods);
  const ledger = useStore((s) => s.data.savings_ledger);
  const years = available_years(transactions, periods, today);
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const [month, setMonth] = useState<number | null>(null);

  const scope = transactions_in(transactions, year, month);
  const summary = summarize_transactions(scope);
  const range = month === null ? null : month_range(year, month);
  const title = month === null ? `Laporan tahunan ${year}` : `Laporan ${MONTH_LONG[month - 1]} ${year}`;

  const rows =
    month === null
      ? ([
          ['Total keluar', summary.total_expense],
          ['Total nabung', summary.total_saving],
          ...(summary.total_income > 0 ? ([['Pemasukan tambahan', summary.total_income]] as const) : []),
          ['Rata-rata keluar per bulan', summary.avg_expense_per_month],
        ] as const)
      : ([
          ['Total keluar', summary.total_expense],
          ['Total nabung', summary.total_saving],
          ...(summary.total_income > 0 ? ([['Pemasukan tambahan', summary.total_income]] as const) : []),
        ] as const);

  const trend = savings_trend(ledger, today);

  return (
    <>
      <Card>
        <SectionTitle>Tren Brankas Tabungan</SectionTitle>
        {trend.length >= 2 ? (
          <AssetTrendChart points={trend} />
        ) : (
          <EmptyState title="Belum ada riwayat tabungan">Grafik muncul setelah ada setoran atau saldo awal kantong.</EmptyState>
        )}
      </Card>

      <Card>
        <SectionTitle>{title}</SectionTitle>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Tahun">
            {(p) => (
              <select {...p} className="control" value={year} onChange={(e) => setYear(Number(e.target.value))}>
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Bulan">
            {(p) => (
              <select {...p} className="control" value={month ?? 'all'} onChange={(e) => setMonth(e.target.value === 'all' ? null : Number(e.target.value))}>
                <option value="all">Semua bulan (Tahunan)</option>
                {MONTH_LONG.map((name, i) => (
                  <option key={name} value={i + 1}>
                    {name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>

        {summary.count === 0 ? (
          <div className="mt-4">
            <EmptyState title="Belum ada catatan">Tidak ada transaksi di {month === null ? `tahun ${year}` : `${MONTH_LONG[month - 1]} ${year}`}.</EmptyState>
          </div>
        ) : (
          <>
            <dl className={`mt-4 grid gap-x-4 gap-y-3 border-t border-line pt-4 ${rows.length === 3 ? 'sm:grid-cols-3' : 'grid-cols-2'}`}>
              {rows.map(([label, value]) => (
                <div key={label}>
                  <dt className="text-sm text-muted">{label}</dt>
                  <dd className="font-bold">
                    <Money value={value} className={label === 'Total nabung' ? 'text-accent' : ''} />
                  </dd>
                </div>
              ))}
            </dl>
            {month === null && summary.active_months > 0 && (
              <p className="mt-2 text-sm text-muted">Rata-rata dihitung dari {summary.active_months} bulan yang ada catatannya.</p>
            )}
            <div className="mt-4 border-t border-line pt-4">
              {month === null ? (
                <MonthlyTrendChart months={monthly_series(transactions, year)} />
              ) : (
                <DailyTrendChart days={daily_series(scope, range!.start, range!.end)} label="Pengeluaran" />
              )}
            </div>
          </>
        )}
      </Card>

      {summary.total_expense > 0 && (
        <Card>
          <SectionTitle aside={<Money value={summary.total_expense} />}>Pengeluaran per kategori</SectionTitle>
          <CategoryDonutChart totals={summary.by_category} />
        </Card>
      )}

      {month !== null && scope.length > 0 && (
        <Card>
          <SectionTitle aside={`${scope.length} item`}>Transaksi {MONTH_LONG[month - 1]}</SectionTitle>
          <TransactionList transactions={scope} searchable />
        </Card>
      )}
    </>
  );
}
