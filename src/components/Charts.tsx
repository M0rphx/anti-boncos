import { useEffect, useRef, useState, type ReactNode } from 'react';
import { compact_rupiah, MONTH_LONG, MONTH_SHORT, nice_ceiling, type DayPoint, type MonthPoint, type TrendPoint } from '../agents/analyst/aggregate';
import { formatRupiah } from '../domain/money';
import { formatDate } from '../domain/period';
import { CATEGORIES, CATEGORY_LABEL, type Category } from '../domain/types';
import { categoryColor } from './ui';

/** SVG murni. Warna lewat CSS variables tema, jadi terang/gelap ikut otomatis. */

const HINT = 'Arahkan atau sentuh untuk lihat angkanya.';
const fill = (color: string) => ({ fill: color });

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(Math.floor(el.clientWidth));
    const observer = new ResizeObserver(([entry]) => entry && setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Hover (mouse/fokus) sementara, tap mengunci; tap lagi melepas. */
function useActive() {
  const [hover, setHover] = useState<number | null>(null);
  const [locked, setLocked] = useState<number | null>(null);
  return {
    active: hover ?? locked,
    props: (i: number) => ({
      onPointerEnter: () => setHover(i),
      onPointerLeave: () => setHover(null),
      onFocus: () => setHover(i),
      onBlur: () => setHover(null),
      onClick: () => setLocked((v) => (v === i ? null : i)),
      onKeyDown: (e: React.KeyboardEvent) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          setLocked((v) => (v === i ? null : i));
        }
      },
    }),
  };
}

function Info({ children }: { children: ReactNode }) {
  return (
    <p className="mt-2 min-h-10 text-sm text-muted" aria-live="polite">
      {children}
    </p>
  );
}

function LegendItem({ swatch, children }: { swatch: ReactNode; children: ReactNode }) {
  return (
    <li className="flex items-center gap-2">
      {swatch}
      {children}
    </li>
  );
}

const Box = ({ color }: { color: string }) => <span className="size-2.5 rounded-sm" style={{ background: color }} aria-hidden="true" />;

/* ------------------------------------------------------------------ donut */

export function CategoryDonutChart({ totals, legend = true }: { totals: Record<Category, number>; legend?: boolean }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const { active, props } = useActive();
  const entries = CATEGORIES.filter((c) => totals[c] > 0).sort((a, b) => totals[b] - totals[a]);
  const total = entries.reduce((a, c) => a + totals[c], 0);
  if (total === 0) return null;

  const size = Math.max(Math.min(width, 208), 120);
  const stroke = size * 0.17;
  const radius = (size - stroke) / 2 - 2;
  const circumference = 2 * Math.PI * radius;
  const center = size / 2;
  const pct = (c: Category) => Math.round((totals[c] / total) * 100);
  const selected = active === null ? null : entries[active];
  let offset = 0;

  return (
    <figure>
      <div ref={ref} className="flex justify-center" style={{ minHeight: size }}>
        {width > 0 && (
          <svg width={size} height={size} role="group" aria-label={`Proporsi pengeluaran per kategori, total ${formatRupiah(total)}`}>
            <circle cx={center} cy={center} r={radius} fill="none" strokeWidth={stroke} style={{ stroke: 'var(--sunken)' }} />
            {entries.map((c, i) => {
              const length = (totals[c] / total) * circumference;
              const gap = entries.length > 1 ? Math.min(2, length * 0.3) : 0;
              const circle = (
                <circle
                  key={c}
                  cx={center}
                  cy={center}
                  r={radius}
                  fill="none"
                  role="img"
                  tabIndex={0}
                  aria-label={`${CATEGORY_LABEL[c]}: ${formatRupiah(totals[c])}, ${pct(c)}%`}
                  strokeWidth={active === i ? stroke + 4 : stroke}
                  strokeDasharray={`${Math.max(length - gap, 0.01)} ${circumference}`}
                  strokeDashoffset={-offset}
                  transform={`rotate(-90 ${center} ${center})`}
                  className="cursor-pointer outline-offset-2 transition-[stroke-width] duration-150 focus-visible:outline-2 focus-visible:outline-[var(--ink)]"
                  style={{ stroke: categoryColor(c), opacity: active === null || active === i ? 1 : 0.45 }}
                  {...props(i)}
                />
              );
              offset += length;
              return circle;
            })}
            <text x={center} y={center - 2} textAnchor="middle" pointerEvents="none" className="num font-bold" style={{ ...fill('var(--ink)'), fontSize: size * 0.12 }}>
              {selected ? `${pct(selected)}%` : compact_rupiah(total)}
            </text>
            <text x={center} y={center + size * 0.1} textAnchor="middle" pointerEvents="none" style={{ ...fill('var(--muted)'), fontSize: size * 0.065 }}>
              {selected ? compact_rupiah(totals[selected]) : 'total'}
            </text>
          </svg>
        )}
      </div>
      <figcaption>
        <Info>{selected ? `${CATEGORY_LABEL[selected]}: ${formatRupiah(totals[selected])} (${pct(selected)}%)` : HINT}</Info>
        {legend && (
          <ul className="mt-1 space-y-1.5 text-sm">
            {entries.map((c, i) => (
              <li key={c} className="flex items-center justify-between gap-3" onPointerEnter={() => props(i).onPointerEnter()} onPointerLeave={() => props(i).onPointerLeave()}>
                <span className="flex items-center gap-2">
                  <Box color={categoryColor(c)} />
                  {CATEGORY_LABEL[c]}
                </span>
                <span className="num text-muted">
                  {formatRupiah(totals[c])} · {pct(c)}%
                </span>
              </li>
            ))}
          </ul>
        )}
      </figcaption>
    </figure>
  );
}

/* ------------------------------------------------------------------ axes */

const M = { left: 40, right: 4, top: 12, bottom: 22 };

function YAxis({ max, plotH, plotW }: { max: number; plotH: number; plotW: number }) {
  return (
    <>
      {[0, 0.5, 1].map((f) => {
        const y = M.top + plotH - f * plotH;
        return (
          <g key={f}>
            <line x1={M.left} x2={M.left + plotW} y1={y} y2={y} strokeWidth={1} style={{ stroke: 'var(--line)' }} />
            <text x={M.left - 6} y={y + 4} textAnchor="end" className="num" style={{ ...fill('var(--muted)'), fontSize: 10 }}>
              {f === 0 ? '0' : compact_rupiah(max * f)}
            </text>
          </g>
        );
      })}
    </>
  );
}

/* ------------------------------------------------------------ daily trend */

export function DailyTrendChart({ days, limit, height = 190, label = 'Pengeluaran' }: { days: DayPoint[]; limit?: number; height?: number; label?: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const { active, props } = useActive();
  const values = days.map((d) => d.variable);
  const max = nice_ceiling(Math.max(...values, limit ?? 0, 1) * 1.05);
  const plotW = Math.max(width - M.left - M.right, 10);
  const plotH = height - M.top - M.bottom;
  const step = plotW / Math.max(days.length, 1);
  const barW = Math.max(Math.min(step * 0.7, 28), 2);
  const labelEvery = Math.max(Math.ceil(days.length / Math.max(Math.floor(plotW / 30), 1)), 1);
  const over = (v: number) => limit !== undefined && limit > 0 && v > limit;
  const y = (v: number) => M.top + plotH - (v / max) * plotH;
  const day = active === null ? null : days[active];

  return (
    <figure>
      <div ref={ref} style={{ minHeight: height }}>
        {width > 0 && (
          <svg width={width} height={height} role="group" aria-label={`${label} per hari, ${days.length} hari`}>
            <YAxis max={max} plotH={plotH} plotW={plotW} />
            {days.map((d, i) => {
              const x = M.left + i * step;
              const h = (d.variable / max) * plotH;
              const exceeded = over(d.variable);
              return (
                <g key={d.date}>
                  {active === i && <rect x={x} y={M.top} width={step} height={plotH} style={{ fill: 'var(--sunken)' }} />}
                  <rect x={x + (step - barW) / 2} y={M.top + plotH - h} width={barW} height={h} rx={Math.min(2, barW / 2)} style={fill(exceeded ? 'var(--danger)' : 'var(--accent)')} />
                  {exceeded && <circle cx={x + step / 2} cy={Math.max(y(d.variable) - 5, 4)} r={2.5} style={fill('var(--danger)')} />}
                  {i % labelEvery === 0 && (
                    <text x={x + step / 2} y={height - 6} textAnchor="middle" className="num" style={{ ...fill('var(--muted)'), fontSize: 10 }}>
                      {Number(d.date.slice(8))}
                    </text>
                  )}
                  <rect
                    x={x}
                    y={M.top}
                    width={step}
                    height={plotH}
                    fill="transparent"
                    role="img"
                    tabIndex={0}
                    aria-label={`${formatDate(d.date)}: ${formatRupiah(d.variable)}${exceeded ? ', melewati batas aman' : ''}`}
                    className="cursor-pointer outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-[var(--ink)]"
                    {...props(i)}
                  />
                </g>
              );
            })}
            {limit !== undefined && limit > 0 && limit <= max && (
              <line x1={M.left} x2={M.left + plotW} y1={y(limit)} y2={y(limit)} strokeWidth={1.5} strokeDasharray="5 4" style={{ stroke: 'var(--ink)' }} pointerEvents="none" />
            )}
          </svg>
        )}
      </div>
      <figcaption>
        <Info>
          {day
            ? `${formatDate(day.date)}: ${formatRupiah(day.variable)}${over(day.variable) ? `, lewat batas ${formatRupiah(day.variable - limit!)}` : ''}`
            : HINT}
        </Info>
        {limit !== undefined && limit > 0 && (
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
            <LegendItem swatch={<Box color="var(--accent)" />}>Dalam batas</LegendItem>
            <LegendItem swatch={<span className="size-2.5 rounded-full" style={{ background: 'var(--danger)' }} aria-hidden="true" />}>Lewat batas</LegendItem>
            <LegendItem
              swatch={
                <svg width="18" height="4" aria-hidden="true">
                  <line x1="0" x2="18" y1="2" y2="2" strokeWidth="1.5" strokeDasharray="4 3" style={{ stroke: 'var(--ink)' }} />
                </svg>
              }
            >
              Batas aman <span className="num">{formatRupiah(limit)}</span>
            </LegendItem>
          </ul>
        )}
      </figcaption>
    </figure>
  );
}

/* ---------------------------------------------------------- monthly trend */

export function MonthlyTrendChart({ months, height = 210 }: { months: MonthPoint[]; height?: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const { active, props } = useActive();
  const max = nice_ceiling(Math.max(...months.flatMap((m) => [m.expense, m.saving]), 1) * 1.05);
  const plotW = Math.max(width - M.left - M.right, 10);
  const plotH = height - M.top - M.bottom;
  const step = plotW / 12;
  const barW = Math.max(Math.min(step * 0.34, 16), 3);
  const narrow = step < 30;
  const month = active === null ? null : months[active];

  return (
    <figure>
      <div ref={ref} style={{ minHeight: height }}>
        {width > 0 && (
          <svg width={width} height={height} role="group" aria-label="Pengeluaran dan tabungan per bulan">
            <YAxis max={max} plotH={plotH} plotW={plotW} />
            {months.map((m, i) => {
              const x = M.left + i * step;
              const mid = x + step / 2;
              const bar = (value: number, dx: number, color: string) => {
                const h = (value / max) * plotH;
                return <rect x={mid + dx} y={M.top + plotH - h} width={barW} height={h} rx={Math.min(2, barW / 2)} style={fill(color)} />;
              };
              return (
                <g key={m.month}>
                  {active === i && <rect x={x} y={M.top} width={step} height={plotH} style={{ fill: 'var(--sunken)' }} />}
                  {bar(m.expense, -barW - 0.5, 'var(--ink)')}
                  {bar(m.saving, 0.5, 'var(--accent)')}
                  <text x={mid} y={height - 6} textAnchor="middle" style={{ ...fill('var(--muted)'), fontSize: 10 }}>
                    {narrow ? MONTH_SHORT[i]![0] : MONTH_SHORT[i]}
                  </text>
                  <rect
                    x={x}
                    y={M.top}
                    width={step}
                    height={plotH}
                    fill="transparent"
                    role="img"
                    tabIndex={0}
                    aria-label={`${MONTH_LONG[i]}: keluar ${formatRupiah(m.expense)}, nabung ${formatRupiah(m.saving)}`}
                    className="cursor-pointer outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-[var(--ink)]"
                    {...props(i)}
                  />
                </g>
              );
            })}
          </svg>
        )}
      </div>
      <figcaption>
        <Info>{month ? `${MONTH_LONG[month.month - 1]}: keluar ${formatRupiah(month.expense)}, nabung ${formatRupiah(month.saving)}` : HINT}</Info>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
          <LegendItem swatch={<Box color="var(--ink)" />}>Keluar</LegendItem>
          <LegendItem swatch={<Box color="var(--accent)" />}>Nabung</LegendItem>
        </ul>
      </figcaption>
    </figure>
  );
}

/* ------------------------------------------------------ tren brankas tabungan */

const dayNumber = (date: string) => Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))) / 86_400_000;

/** Garis pertumbuhan total saldo Brankas Tabungan. Sumbu x mengikuti tanggal sebenarnya. */
export function AssetTrendChart({ points, height = 200 }: { points: TrendPoint[]; height?: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const [locked, setLocked] = useState<number | null>(null);
  const active = hover ?? locked;
  // Langkah lebih halus dari nice_ceiling supaya garis tidak menempel di dasar (2,4jt -> 4jt, bukan 5jt+).
  const top = Math.max(...points.map((p) => p.total), 1) * 1.05;
  const power = 10 ** Math.floor(Math.log10(top));
  const max = (([1, 2, 4, 5, 6, 8, 10] as const).find((s) => s * power >= top) ?? 10) * power;
  const plotW = Math.max(width - M.left - M.right - 6, 10);
  const plotH = height - M.top - M.bottom;
  const first = dayNumber(points[0]!.date);
  const span = Math.max(dayNumber(points[points.length - 1]!.date) - first, 1);
  const x = (i: number) => M.left + 3 + ((dayNumber(points[i]!.date) - first) / span) * plotW;
  const y = (v: number) => M.top + plotH - (Math.max(v, 0) / max) * plotH;

  const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(p.total).toFixed(1)}`).join(' ');
  const area = `${line} L${x(points.length - 1).toFixed(1)} ${M.top + plotH} L${x(0).toFixed(1)} ${M.top + plotH} Z`;
  const nearest = (clientX: number, rect: DOMRect) => {
    const px = clientX - rect.left;
    let best = 0;
    for (let i = 1; i < points.length; i++) if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i;
    return best;
  };
  const current = active === null ? null : points[active];
  const latest = points[points.length - 1]!;
  const showDots = points.length <= 24;

  return (
    <figure>
      <div ref={ref} style={{ minHeight: height }}>
        {width > 0 && (
          <svg width={width} height={height} role="group" aria-label={`Tren total tabungan, ${points.length} titik, terakhir ${formatRupiah(latest.total)}`} style={{ touchAction: 'pan-y' }}>
            <YAxis max={max} plotH={plotH} plotW={plotW + 6} />
            <path d={area} style={{ fill: 'var(--accent-soft)' }} pointerEvents="none" />
            <path d={line} fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" style={{ stroke: 'var(--accent)' }} pointerEvents="none" />
            {showDots &&
              points.map((p, i) => <circle key={p.date} cx={x(i)} cy={y(p.total)} r={2.5} style={{ fill: 'var(--surface)', stroke: 'var(--accent)', strokeWidth: 1.5 }} pointerEvents="none" />)}
            {active !== null && current && (
              <g pointerEvents="none">
                <line x1={x(active)} x2={x(active)} y1={M.top} y2={M.top + plotH} strokeWidth={1} style={{ stroke: 'var(--ink)', opacity: 0.35 }} />
                <circle cx={x(active)} cy={y(current.total)} r={5} style={{ fill: 'var(--accent)', stroke: 'var(--surface)', strokeWidth: 2 }} />
              </g>
            )}
            <text x={M.left} y={height - 6} textAnchor="start" className="num" style={{ ...fill('var(--muted)'), fontSize: 10 }}>
              {formatDate(points[0]!.date, true)}
            </text>
            <text x={M.left + plotW + 6} y={height - 6} textAnchor="end" className="num" style={{ ...fill('var(--muted)'), fontSize: 10 }}>
              {formatDate(latest.date, true)}
            </text>
            <rect
              x={M.left}
              y={M.top}
              width={plotW + 6}
              height={plotH}
              fill="transparent"
              tabIndex={0}
              role="img"
              aria-label={`Tren total tabungan. ${current ? `${formatDate(current.date, true)}: ${formatRupiah(current.total)}` : 'Gunakan panah kiri dan kanan untuk memilih titik.'}`}
              className="cursor-pointer outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-[var(--ink)]"
              onPointerMove={(e) => setHover(nearest(e.clientX, e.currentTarget.getBoundingClientRect()))}
              onPointerLeave={() => setHover(null)}
              onClick={(e) => {
                const i = nearest(e.clientX, e.currentTarget.getBoundingClientRect());
                setLocked((v) => (v === i ? null : i));
              }}
              onBlur={() => setHover(null)}
              onKeyDown={(e) => {
                if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
                e.preventDefault();
                setHover((v) => Math.min(Math.max((v ?? locked ?? points.length - 1) + (e.key === 'ArrowRight' ? 1 : -1), 0), points.length - 1));
              }}
            />
          </svg>
        )}
      </div>
      <figcaption>
        <Info>{current ? `${formatDate(current.date, true)}: ${formatRupiah(current.total)}` : `Sekarang ${formatRupiah(latest.total)}. ${HINT}`}</Info>
      </figcaption>
    </figure>
  );
}
