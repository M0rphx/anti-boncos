const PATHS = {
  catat: 'M4 20h4L19 9l-4-4L4 16v4ZM13.5 6.5l4 4',
  rincian: 'M5 20V11M12 20V4M19 20v-6',
  tabungan: 'M4 10l8-6 8 6M6 10v8m4-8v8m4-8v8m4-8v8M4 20h16',
  riwayat: 'M4 12a8 8 0 1 0 2.5-5.8M4 4v4h4M12 8v4l3 2',
  send: 'M12 19V5M6 11l6-6 6 6',
  close: 'M6 6l12 12M18 6L6 18',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4L19 5',
  moon: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z',
  alert: 'M12 4l9 16H3L12 4ZM12 10v4m0 3v.01',
  check: 'M5 13l4 4L19 7',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 11v5m0-8v.01',
  plus: 'M12 5v14M5 12h14',
  download: 'M12 4v11m-5-4 5 5 5-5M5 20h14',
  upload: 'M12 16V5m-5 4 5-5 5 5M5 20h14',
  split: 'M6 3h12v18l-3-2-3 2-3-2-3 2V3ZM9 8h6M9 12h6',
  trash: 'M5 7h14M10 7V5h4v2m-7 0 1 13h8l1-13',
} as const;

export type IconName = keyof typeof PATHS;

export const Icon = ({ name, className = 'size-5' }: { name: IconName; className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`} aria-hidden="true">
    <path d={PATHS[name]} />
  </svg>
);
