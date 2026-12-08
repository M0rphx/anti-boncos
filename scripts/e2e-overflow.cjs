// Audit overflow horizontal / auto-zoom di layar sempit (default 360px).
// Prasyarat: `npm run build && npx vite preview --port 4173`, dan `npx playwright` tersedia.
// Pakai: W=360 node scripts/e2e-overflow.cjs   (STRESS=1 untuk nama/nominal sangat panjang)
// Mendeteksi layout viewport yang melebar (penyebab browser Android "nge-zoom out") dan elemen yang keluar layar.
const { chromium } = require('playwright');
const problems = [];
const WIDTHS = [Number(process.env.W||360)];
async function audit(page, label) {
  await page.waitForTimeout(250);
  await page.evaluate((w) => (window.__W = w), Number(process.env.W || 360));
  const r = await page.evaluate(() => {
    const vw = Number(window.__W);
    const out = [];
    const clipped = (el) => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p); if (/(auto|scroll|hidden|clip)/.test(o.overflowX) && p.clientWidth < p.scrollWidth + 1 && p.getBoundingClientRect().right <= vw + 1) return true; } return false; };
    for (const el of document.querySelectorAll('body *')) {
      const b = el.getBoundingClientRect();
      if (b.width === 0 || b.height === 0) continue;
      if ((b.right > vw + 1 || b.left < -1) && !clipped(el) && getComputedStyle(el).position !== 'fixed' ) out.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)} [${Math.round(b.left)}..${Math.round(b.right)}] "${(el.textContent || '').slice(0, 30)}"`);
    }
    const grown = Math.max(window.innerWidth, document.documentElement.clientWidth) !== vw || (window.visualViewport && window.visualViewport.scale < 0.999);
    return { grown, inner: window.innerWidth, vw, sw: document.documentElement.scrollWidth, bsw: document.body.scrollWidth, out: out.slice(0, 6) };
  });
  if (r.grown) problems.push(`[${label}] layout viewport melebar: inner=${r.inner} (harusnya ${r.vw})`);
  if (r.sw > r.vw || r.bsw > r.vw || r.out.length) problems.push(`[${label}] vw=${r.vw} sw=${r.sw} bsw=${r.bsw} :: ${r.out.join(' | ')}`);
}
process.on('unhandledRejection', (e) => { console.log(problems.join('\n')); console.log('CRASH', String(e).slice(0, 200)); process.exit(1); });
(async () => {
  const browser = await chromium.launch();
  for (const w of WIDTHS) {
    const ctx = await browser.newContext({ viewport: { width: w, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, timezoneId: 'Asia/Jakarta', locale: 'id-ID' });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => problems.push(`[pageerror ${w}] ${e.message}`));
    await page.clock.setFixedTime(new Date('2026-12-04T14:00:00+07:00'));
    await page.goto('http://localhost:4173/');
    await audit(page, `${w} onboarding`);
    await page.getByLabel('THP periode ini').fill('6000000');
    await page.getByLabel('Saldo Duit Darurat saat ini (opsional)').fill('2jt');
    await page.getByRole('button', { name: 'Mulai catat' }).click();
    await page.getByTestId('remaining').first().waitFor();
    await audit(page, `${w} catat kosong`);
    const input = page.getByLabel('Catat pengeluaran atau tabungan');
    await input.fill(process.env.STRESS ? 'a'.repeat(78)+' 100rb, freelance '+'b'.repeat(60)+' 900rb, nabung '+'c'.repeat(70)+' 50rb' : 'pembayaran cicilan motor honda pcx 160 bulan ke delapan belas 1,5jt, freelance desain logo perusahaan besar sekali 2,5jt, nabung dana liburan keluarga besar ke bali 500rb, kopi 28rb');
    await page.getByRole('button', { name: /^(Catat|Proses|Cek|Lihat)/ }).first().click().catch(() => {});
    await page.waitForTimeout(400);
    await audit(page, `${w} preview`);
    if (await page.getByTestId('preview-card').count()) {
      await page.screenshot({ path: `${process.env.OUT || '/tmp'}/ov-${w}-preview.png`, fullPage: true });
      // simpan semua
      const save = page.getByRole('button', { name: /Simpan/ }).last();
      for (const c of await page.getByRole('button', { name: /^(Ya|Yakin.*|Benar|Konfirmasi)$/ }).all()) await c.click({ timeout: 1500 }).catch(() => {});
      await save.click({ timeout: 2000 }).catch(() => {});
      await page.waitForTimeout(400);
    }
    await audit(page, `${w} catat terisi`);
    for (const tab of ['rincian', 'tabungan', 'riwayat']) {
      await page.locator(`nav a[href="#${tab}"]`).click();
      await audit(page, `${w} ${tab}`);
      await page.screenshot({ path: `${process.env.OUT || '/tmp'}/ov-${w}-${tab}.png`, fullPage: true });
    }
    // modal edit transaksi dari Riwayat/Rincian
    await page.locator('nav a[href="#rincian"]').click();
    const row = page.getByRole('button', { name: /^Ubah / }).first();
    if (await row.count()) { await row.click(); await audit(page, `${w} modal ubah`); await page.keyboard.press('Escape'); }
    await ctx.close();
  }
  console.log(problems.length ? problems.join('\n') : 'TIDAK ADA OVERFLOW');
  await browser.close();
})();
