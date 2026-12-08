import { useState } from 'react';
import { parse_amount_field } from '../../domain/money';
import { formatPeriod, isValidLocalDate, resolve_period_bounds } from '../../domain/period';
import { setup_onboarding } from '../../services/transactions';
import { useStore } from '../../store';
import { ImportButton } from '../../components/ImportButton';
import { Button, Card, Field, MoneyField, Notice } from '../../components/ui';

export function Onboarding({ today }: { today: string }) {
  const [day, setDay] = useState(25);
  const [thp, setThp] = useState('');
  const [remaining, setRemaining] = useState('');
  const [opening, setOpening] = useState('');
  const [extra, setExtra] = useState('');
  const [error, setError] = useState('');
  const bounds = isValidLocalDate(today) ? resolve_period_bounds(today, day) : null;
  const midPeriod = bounds !== null && today > bounds.start;

  const submit = () => {
    const parsedThp = parse_amount_field(thp);
    if (parsedThp === null) return setError('Isi THP periode ini, contoh 6000000 atau 6jt.');
    const optional = (value: string) => (value.trim() ? parse_amount_field(value) : null);
    if ((remaining.trim() && optional(remaining) === null) || (opening.trim() && optional(opening) === null)) {
      return setError('Ada nominal yang tidak kebaca.');
    }
    const result = useStore.getState().run(
      (state, ctx) =>
        setup_onboarding(state, ctx, {
          cutoff_start_day: day,
          thp: parsedThp,
          remaining_now: midPeriod ? optional(remaining) : null,
          emergency_opening: optional(opening),
          extra_buckets: extra.split(','),
        }),
      { inlineError: true },
    );
    if (!result.ok) return setError(result.message);
    // Minta browser tidak membersihkan storage ini otomatis (kalau didukung).
    void navigator.storage?.persist?.();
  };

  return (
    <main className="mx-auto grid min-h-dvh max-w-5xl content-center grid-cols-1 gap-8 px-4 py-8 lg:grid-cols-2 lg:gap-12">
      <header className="self-center">
        <h1 className="text-4xl font-extrabold tracking-tight lg:text-5xl">Anti-Boncos</h1>
        <p className="mt-3 max-w-prose text-lg text-muted">Catat duit keluar pakai bahasa sehari-hari, dihitung dari tanggal gajian ke tanggal gajian. Tabungan dipisah di brankasnya sendiri.</p>
        <p className="num mt-6 rounded-lg border border-line bg-surface p-4 text-sm">bayar kos 1.5jt, nabung beli hape 500rb, bensin 50rb</p>
      </header>

      <Card>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <Field label="Tanggal gajian" hint={bounds ? `Periode sekarang: ${formatPeriod({ start_date: bounds.start, end_date: bounds.end })}` : undefined}>
            {(p) => (
              <select {...p} className="control" value={day} onChange={(e) => setDay(Number(e.target.value))}>
                {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                  <option key={d} value={d}>
                    Tanggal {d}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <MoneyField label="THP periode ini" value={thp} onChange={setThp} placeholder="6000000" />
          {midPeriod && (
            <MoneyField label="Uang yang tersisa sekarang (opsional)" value={remaining} onChange={setRemaining} hint="Isi kalau sebagian THP sudah terpakai. Jangan catat ulang pengeluaran sebelum hari ini." />
          )}
          <MoneyField label="Saldo Duit Darurat saat ini (opsional)" value={opening} onChange={setOpening} />
          <Field label="Kantong lain (opsional)" hint="Pisahkan dengan koma.">
            {(p) => <input {...p} className="control" placeholder="Beli Hape, Liburan" value={extra} onChange={(e) => setExtra(e.target.value)} />}
          </Field>
          {error && <Notice tone="danger">{error}</Notice>}
          <Button type="submit" variant="primary" className="w-full">
            Mulai catat
          </Button>
        </form>
        <div className="mt-4 flex flex-col gap-2 border-t border-line pt-4">
          <p className="text-sm text-muted">Pindah dari perangkat lain?</p>
          <ImportButton replacesData={false} />
        </div>
      </Card>
    </main>
  );
}
