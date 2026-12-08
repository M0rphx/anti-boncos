import { describe, expect, it } from 'vitest';
import html from '../index.html?raw';

const sources = import.meta.glob('../src/**/*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

/**
 * `grid` tanpa grid-cols dasar membuat kolom implisit selebar min-content anak-anaknya.
 * Nama panjang (kantong, item) lalu melebarkan halaman, layout viewport Android membesar, dan layar "nge-zoom out".
 * Aturan: setiap `grid` yang hanya punya grid-cols berprefiks breakpoint wajib punya `grid-cols-1` dasar.
 */
describe('guard layout mobile', () => {
  it('semua grid punya kolom dasar', () => {
    const bad: string[] = [];
    for (const [file, code] of Object.entries(sources)) {
      for (const m of code.matchAll(/className="([^"]*)"/g)) {
        const c = m[1]!.split(/\s+/);
        if (c.includes('grid') && c.some((x) => x.includes('grid-cols')) && !c.some((x) => /^grid-cols-/.test(x))) bad.push(`${file}: ${m[1]}`);
      }
    }
    expect(Object.keys(sources).length).toBeGreaterThan(10);
    expect(bad).toEqual([]);
  });

  it('viewport meta tanpa pembatasan zoom yang merusak aksesibilitas', () => {
    expect(html).toMatch(/width=device-width, initial-scale=1/);
    expect(html).not.toMatch(/maximum-scale|user-scalable=no/);
  });
});
