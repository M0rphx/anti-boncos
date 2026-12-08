import { useState } from 'react';
import { parse_amount_field } from '../../domain/money';
import { activePeriod, addDays, formatDate, formatPeriod } from '../../domain/period';
import type { Disposition } from '../../domain/types';
import { close_period_and_open_next, preview_close_period } from '../../services/closePeriod';
import { useStore } from '../../store';
import { make_ctx } from '../../store/ctx';
import { downloadBackup } from '../../components/download';
import { Button, Field, Modal, Money, MoneyField, Notice } from '../../components/ui';

export function ClosePeriodModal({ today, onClose }: { today: string; onClose: () => void }) {
  const data = useStore((s) => s.data);
  // Dikunci saat modal dibuka: setelah commit, periode aktif sudah berganti.
  const [period] = useState(() => activePeriod(data)!);
  const nextDay = addDays(period.end_date, 1);
  const [startDate, setStartDate] = useState(nextDay <= today ? nextDay : today);
  const [thp, setThp] = useState('');
  const [choice, setChoice] = useState<Disposition>('sweep');
  const buckets = data.savings_buckets.filter((b) => !b.archived);
  const [bucketId, setBucketId] = useState(() => (buckets.find((b) => b.is_default_sweep) ?? buckets[0])?.id ?? '');
  const [step, setStep] = useState<'form' | 'confirm'>('form');
  const [error, setError] = useState('');
  const [backup, setBackup] = useState('');

  const preview = preview_close_period(data, { ...make_ctx(), today }, startDate);
  const remaining = preview.ok ? preview.summary.remaining : 0;
  const options: Array<[Disposition, string, string]> =
    remaining > 0
      ? [
          ['sweep', 'Reset: masukkan ke tabungan', 'Periode baru mulai bersih dari THP baru.'],
          ['rollover', 'Rollover', 'Sisa ditambahkan ke budget periode baru.'],
        ]
      : remaining < 0
        ? [
            ['deficit_carried', 'Bawa defisit', 'Budget periode baru dipotong sebesar minusnya.'],
            ['deficit_covered', 'Tutup dari tabungan', 'Saldo kantong dipakai untuk menutup minus.'],
          ]
        : [['none', 'Pas, tidak ada sisa', 'Tidak ada yang dipindahkan.']];
  const disposition = options.some(([d]) => d === choice) ? choice : options[0]![0];
  const needsBucket = disposition === 'sweep' || disposition === 'deficit_covered';
  const bucketName = buckets.find((b) => b.id === bucketId)?.name ?? '';
  const newThp = parse_amount_field(thp);
  const moved = preview.ok ? preview.moved_transactions.length + preview.moved_ledger.filter((l) => l.type !== 'deposit').length : 0;

  // Menutup sebelum cut-off: catatan sejak tanggal mulai baru keluar dari periode ini.
  const early = preview.ok && startDate <= period.end_date;
  const earlyWarning = early && (
    <Notice tone="warn">
      Ini sebelum cut-off ({formatDate(period.end_date)}).{' '}
      {moved > 0
        ? `${moved} catatan sejak ${formatDate(startDate)} pindah ke periode baru, jadi sisa periode lama terlihat lebih besar.`
        : 'Pastikan gaji baru memang sudah masuk.'}
    </Notice>
  );

  const review = () => {
    if (!preview.ok) return setError(preview.message);
    if (newThp === null) return setError('Isi THP periode baru. Boleh 0.');
    setError('');
    setStep('confirm');
  };

  const commit = () => {
    const result = useStore.getState().run(
      (state, ctx) =>
        close_period_and_open_next(state, ctx, {
          new_start_date: startDate,
          new_thp: newThp ?? 0,
          disposition,
          bucket_id: needsBucket ? bucketId : undefined,
          expected_remaining: remaining,
        }),
      { success: 'Periode baru dimulai', undoable: true, inlineError: true },
    );
    if (result.ok) onClose();
    else {
      setError(result.message);
      setStep('form');
    }
  };

  const outcome = {
    sweep: <>Sisa <Money value={remaining} /> disapu ke <strong>{bucketName}</strong> sebagai “Sweep Sisa Periode”.</>,
    rollover: <>Sisa <Money value={remaining} /> ditambahkan ke budget periode baru.</>,
    deficit_carried: <>Defisit <Money value={-remaining} /> dibawa ke periode baru.</>,
    deficit_covered: <>Defisit <Money value={-remaining} /> ditutup dari <strong>{bucketName}</strong>.</>,
    none: <>Tidak ada sisa yang dipindahkan.</>,
  }[disposition];

  return (
    <Modal title={step === 'form' ? 'Mulai periode selanjutnya' : 'Konfirmasi tutup periode'} onClose={onClose}>
      {step === 'form' ? (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            review();
          }}
        >
          <Field label="Tanggal mulai periode baru" error={preview.ok ? undefined : preview.message}>
            {(p) => <input {...p} type="date" className="control" min={addDays(period.start_date, 1)} max={today} value={startDate} onChange={(e) => setStartDate(e.target.value)} />}
          </Field>
          <MoneyField label="THP periode baru" value={thp} onChange={setThp} hint="Gaji + lembur + bonus. Bisa diubah lagi nanti." />
          {preview.ok && (
            <>
              <dl className="space-y-1 rounded-md bg-sunken p-3 text-sm">
                <div className="flex justify-between gap-3 font-semibold">
                  <dt>{formatPeriod(preview.period)}</dt>
                </div>
                {(
                  [
                    ['THP', preview.summary.thp],
                    ['Bawaan', preview.summary.carry_in],
                    ['Dicairkan dari tabungan', preview.summary.total_withdraw_to_budget],
                    ['Pemasukan tambahan', preview.summary.total_income],
                    ['Pengeluaran', -preview.summary.total_expense],
                    ['Disetor ke tabungan', -preview.summary.total_deposit],
                  ] as const
                )
                  .filter(([label, value]) => label === 'THP' || value !== 0)
                  .map(([label, value]) => (
                    <div key={label} className="flex justify-between gap-3">
                      <dt className="text-muted">{label}</dt>
                      <dd>
                        <Money value={value} />
                      </dd>
                    </div>
                  ))}
                <div className="flex justify-between gap-3 border-t border-line pt-1 font-bold">
                  <dt>Sisa akhir</dt>
                  <dd>
                    <Money value={remaining} className={remaining < 0 ? 'text-danger' : ''} />
                  </dd>
                </div>
              </dl>
              {earlyWarning ||
                (moved > 0 && (
                  <Notice tone="info">
                    {moved} catatan bertanggal mulai {formatDate(startDate)} dipindah ke periode baru.
                  </Notice>
                ))}
              <fieldset className="space-y-2">
                <legend className="mb-1 text-sm font-semibold">Sisa periode ini</legend>
                {options.map(([value, label, hint]) => (
                  <label key={value} className="flex cursor-pointer items-start gap-3 rounded-md border border-line-strong p-3 has-checked:border-accent has-checked:bg-accent-soft">
                    <input type="radio" name="disposition" className="mt-1 size-4 accent-(--accent)" checked={disposition === value} onChange={() => setChoice(value)} />
                    <span>
                      <span className="block text-sm font-bold">{label}</span>
                      <span className="block text-sm text-muted">{hint}</span>
                    </span>
                  </label>
                ))}
              </fieldset>
              {needsBucket && (
                <Field label="Kantong">
                  {(p) => (
                    <select {...p} className="control" value={bucketId} onChange={(e) => setBucketId(e.target.value)}>
                      {buckets.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
              )}
            </>
          )}
          {error && <Notice tone="danger">{error}</Notice>}
          <Button type="submit" variant="primary" className="w-full" disabled={!preview.ok}>
            Lanjut ke konfirmasi
          </Button>
        </form>
      ) : (
        preview.ok && (
          <>
            <p className="text-sm">{outcome}</p>
            {earlyWarning}
            <p className="text-sm text-muted">
              {formatPeriod(preview.period)} dikunci. Periode baru {formatPeriod({ start_date: startDate, end_date: preview.new_end_date })} dengan THP <Money value={newThp ?? 0} />.
            </p>
            <div className="space-y-2 rounded-md border border-line p-3">
              <p className="text-sm font-semibold">Simpan cadangan dulu</p>
              <Button icon="download" className="w-full" onClick={() => setBackup(downloadBackup())}>
                Export Backup JSON
              </Button>
              {backup && <p role="status" className="text-sm break-all text-muted">Diunduh: {backup}</p>}
            </div>
            {error && <Notice tone="danger">{error}</Notice>}
            <div className="flex justify-between gap-2">
              <Button variant="ghost" onClick={() => setStep('form')}>
                Kembali
              </Button>
              <Button variant="primary" onClick={commit}>
                Tutup periode
              </Button>
            </div>
          </>
        )
      )}
    </Modal>
  );
}
