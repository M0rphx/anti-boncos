import { formatRupiah as rp } from '../../domain/money';
import { CATEGORY_LABEL, type Category } from '../../domain/types';

export interface Tip {
  id: string;
  title: string;
  body: string;
  tone: 'positive' | 'warning' | 'info';
}

export const TEMPLATES = {
  R0: (): Tip => ({ id: 'R0', tone: 'info', title: 'Data belum cukup', body: 'Catat minimal 3 transaksi di periode ini biar sarannya berdasarkan pola lu, bukan tebakan.' }),
  R1_over: (minus: number): Tip => ({ id: 'R1', tone: 'warning', title: 'Budget udah jebol', body: `Sisa periode ini minus ${rp(minus)}. Tahan belanja non-wajib, atau cairkan tabungan kalau memang darurat.` }),
  R1: (projected: number, daily: number): Tip => ({ id: 'R1', tone: 'warning', title: 'Kalau ritmenya gini, bakal boncos', body: `Proyeksi akhir periode minus ${rp(-projected)}. Rem di maksimal ${rp(daily)} per hari.` }),
  R2: (total: number, pct: number, saved: number): Tip => ({ id: 'R2', tone: 'warning', title: 'Bocor halus di jajan & kopi', body: `${rp(total)}, ${pct}% dari belanja harian. Pangkas 30% aja udah hemat ${rp(saved)}.` }),
  R3: (category: Category, count: number, total: number): Tip => ({ id: 'R3', tone: 'warning', title: 'Receh yang numpuk', body: `${count} transaksi di bawah Rp30.000 di ${CATEGORY_LABEL[category]}, totalnya ${rp(total)}. Coba kasih jatah mingguan.` }),
  R6: (category: Category, now: number, previous: number): Tip => ({ id: 'R6', tone: 'warning', title: `${CATEGORY_LABEL[category]} lagi naik`, body: `Udah ${rp(now)}, padahal di hari yang sama periode lalu ${rp(previous)}. Cek apa yang beda.` }),
  R7: (days: number, remaining: number): Tip => ({ id: 'R7', tone: 'info', title: 'Periode mau habis', body: `Tinggal ${days} hari dan masih ada ${rp(remaining)}. Siapin: mau disapu ke tabungan atau di-rollover.` }),
  R5: (suggestion: number): Tip => ({ id: 'R5', tone: 'info', title: 'Belum ada setoran', body: `Mulai kecil aja, misalnya ${rp(suggestion)} ke Duit Darurat, sebelum kepakai buat yang lain.` }),
  R4: (pct: number, total: number): Tip => ({ id: 'R4', tone: 'positive', title: 'Tabungan on track', body: `${rp(total)} (${pct}% THP) udah diamankan. Itu bukan boros, pertahanin.` }),
  R8: (daily: number, days: number): Tip => ({ id: 'R8', tone: 'info', title: 'Jaga ritme harian', body: `Sisa ${days} hari, usahain maksimal ${rp(daily)} per hari.` }),
  R9: (category: Category, total: number): Tip => ({ id: 'R9', tone: 'info', title: `Pos terbesar: ${CATEGORY_LABEL[category]}`, body: `${rp(total)} periode ini (di luar tagihan wajib). Kalau mau hemat, mulai dari sini.` }),
};
