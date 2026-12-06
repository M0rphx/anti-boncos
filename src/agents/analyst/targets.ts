import type { ID, Period, SavingsLedger } from '../../domain/types';

export interface TargetProgress {
  target: number;
  balance: number;
  /** Persen tercapai, boleh lebih dari 100. */
  pct: number;
  remaining: number;
  reached: boolean;
  /** Rata-rata setoran masuk per periode, null jika belum ada dasar perhitungan. */
  avg_per_period: number | null;
  /** True jika dasarnya hanya periode berjalan (belum ada periode tertutup). */
  basis_partial: boolean;
  /** Estimasi periode lagi sampai target; null jika tidak bisa diperkirakan. */
  periods_left: number | null;
}

/** Hanya uang yang masuk karena disisihkan: setoran dan sweep. Saldo awal dan penarikan tidak dihitung. */
const isContribution = (l: SavingsLedger) => l.type === 'deposit' || l.type === 'sweep';

/**
 * Rata-rata setoran per periode untuk satu kantong.
 * Periode tertutup dihitung dari yang pertama kali ada setoran sampai yang terakhir, termasuk periode nol
 * (menabung bolong-bolong tidak boleh terlihat lebih cepat dari kenyataan).
 * Tanpa periode tertutup, jatuh ke periode berjalan dan ditandai sebagai perkiraan kasar.
 */
export function average_contribution(
  periods: readonly Pick<Period, 'id' | 'start_date' | 'status'>[],
  ledger: readonly SavingsLedger[],
  bucket_id: ID,
): { avg: number | null; partial: boolean } {
  const byPeriod = new Map<ID, number>();
  for (const l of ledger) if (l.bucket_id === bucket_id && isContribution(l)) byPeriod.set(l.period_id, (byPeriod.get(l.period_id) ?? 0) + l.amount);

  const closed = periods.filter((p) => p.status === 'closed').sort((a, b) => a.start_date.localeCompare(b.start_date));
  const first = closed.findIndex((p) => (byPeriod.get(p.id) ?? 0) > 0);
  if (first >= 0) {
    const window = closed.slice(first);
    const total = window.reduce((a, p) => a + (byPeriod.get(p.id) ?? 0), 0);
    return { avg: Math.floor(total / window.length), partial: false };
  }
  const active = periods.find((p) => p.status === 'active');
  const now = active ? (byPeriod.get(active.id) ?? 0) : 0;
  return now > 0 ? { avg: now, partial: true } : { avg: null, partial: false };
}

export function bucket_progress(
  target: number,
  balance: number,
  periods: readonly Pick<Period, 'id' | 'start_date' | 'status'>[],
  ledger: readonly SavingsLedger[],
  bucket_id: ID,
): TargetProgress {
  const remaining = Math.max(target - balance, 0);
  const { avg, partial } = average_contribution(periods, ledger, bucket_id);
  return {
    target,
    balance,
    pct: Math.floor((Math.max(balance, 0) / target) * 100),
    remaining,
    reached: balance >= target,
    avg_per_period: avg,
    basis_partial: partial,
    periods_left: remaining === 0 ? 0 : avg && avg > 0 ? Math.ceil(remaining / avg) : null,
  };
}
