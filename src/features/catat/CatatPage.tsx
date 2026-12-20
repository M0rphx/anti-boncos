import { useEffect, useRef, useState } from 'react';
import { build_dashboard, build_preview, preview_issues, to_commit_items } from '../../agents/orchestrator';
import { MAX_INPUT } from '../../agents/parser';
import { formatRupiah } from '../../domain/money';
import { commit_transactions } from '../../services/transactions';
import { useStore } from '../../store';
import { make_ctx } from '../../store/ctx';
import { useUi } from '../../store/ui';
import { Icon } from '../../components/icons';
import { PeriodAlerts, Summary, VaultStatus } from '../../components/Summary';
import { TransactionList } from '../../components/TransactionList';
import { Button, Card, EmptyState, Notice, SectionTitle } from '../../components/ui';
import { BillsPrompt } from '../tagihan/RecurringBills';
import { DailyNudge } from '../pengingat/DailyNudge';
import { SplitBillModal } from '../splitbill/SplitBillModal';
import { PreviewCard } from './PreviewCard';

export function CatatPage({ today }: { today: string }) {
  const data = useStore((s) => s.data);
  const { draft, preview, notices, depositConfirmed, setDraft, setPreview, confirmDeposit } = useUi();
  const previewTop = useRef<HTMLDivElement>(null);
  const [splitOpen, setSplitOpen] = useState(false);
  const dashboard = build_dashboard(data, today)!;
  const own = data.transactions.filter((t) => t.period_id === dashboard.period.id);

  const check = preview ? preview_issues(preview, data, { ...make_ctx(), today }, depositConfirmed) : null;
  // Pemasukan tidak ikut "Total" keluar; ditampilkan terpisah.
  const total = preview?.reduce((a, i) => a + (i.type === 'income' ? 0 : i.amount ?? 0), 0) ?? 0;
  const incomeTotal = preview?.reduce((a, i) => a + (i.type === 'income' ? i.amount ?? 0 : 0), 0) ?? 0;
  const hasPreview = preview !== null;

  useEffect(() => {
    if (hasPreview) previewTop.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [hasPreview]);

  const parse = () => {
    if (!draft.trim()) return;
    const result = build_preview(draft, data, make_ctx());
    if (!result.items.length && !result.notices.length) {
      useStore.getState().notify('Tidak ada yang bisa dicatat dari teks itu.', 'error');
    }
    setPreview(result.items.length ? result.items : null, result.notices);
  };

  const save = () => {
    if (!preview || !check?.canSave) return;
    const items = to_commit_items(preview, draft);
    const result = useStore.getState().run((state, ctx) => commit_transactions(state, ctx, items), {
      success: `${items.length} transaksi tersimpan`,
      undoable: true,
    });
    if (result.ok) {
      setDraft('');
      setPreview(null);
    }
  };

  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-6">
      <aside className="space-y-4 lg:sticky lg:top-6 lg:order-2" aria-label="Ringkasan">
        <Summary dashboard={dashboard} />
        <div className="hidden lg:block">
          <VaultStatus />
        </div>
      </aside>

      <div className="flex min-w-0 flex-col gap-4 lg:order-1">
        <PeriodAlerts dashboard={dashboard} />
        {!preview && <DailyNudge today={today} />}
        {!preview && <BillsPrompt today={today} />}

        {/* Mobile: menempel di bawah dalam jangkauan jempol. Desktop: di puncak kolom utama. */}
        <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 border-t border-line bg-surface p-2 lg:static lg:rounded-lg lg:border lg:p-3">
          {preview ? (
            <div className="flex items-center gap-2">
              <Button variant="ghost" onClick={() => setPreview(null)}>
                Batal
              </Button>
              <p className="min-w-0 flex-1 truncate text-right text-sm text-muted">
                Keluar <span className="num font-semibold text-ink">{formatRupiah(total)}</span>
                {incomeTotal > 0 && (
                  <>
                    {' · '}Masuk <span className="num font-semibold text-accent">+{formatRupiah(incomeTotal)}</span>
                  </>
                )}
              </p>
              <Button variant="primary" icon="check" disabled={!check?.canSave} onClick={save}>
                Simpan {preview.length} item
              </Button>
            </div>
          ) : (
            <form
              className="flex items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                parse();
              }}
            >
              <label className="sr-only" htmlFor="quick-input">
                Catat pengeluaran atau tabungan
              </label>
              <textarea
                id="quick-input"
                rows={1}
                maxLength={MAX_INPUT}
                enterKeyHint="send"
                className="control max-h-32 resize-none [field-sizing:content]"
                placeholder="kopi 28rb, nabung beli hape 500rb"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    parse();
                  }
                }}
              />
              <button
                type="submit"
                aria-label="Cek catatan"
                disabled={!draft.trim()}
                className="inline-flex size-11 shrink-0 items-center justify-center rounded-md bg-accent text-on-accent transition-colors duration-150 hover:bg-accent-hover disabled:opacity-45"
              >
                <Icon name="send" />
              </button>
            </form>
          )}
        </div>

        {!preview && (
          <div className="flex min-w-0 justify-end">
            <Button variant="secondary" icon="split" onClick={() => setSplitOpen(true)} className="max-w-full whitespace-nowrap">
              Split Bill
            </Button>
          </div>
        )}
        {splitOpen && <SplitBillModal onClose={() => setSplitOpen(false)} />}

        {notices.map((n) => (
          <Notice key={n} tone="info">
            {n}
          </Notice>
        ))}

        {preview && check && (
          <div ref={previewTop} className="scroll-mt-4 space-y-3">
            <SectionTitle aside="Belum tersimpan">Cek dulu</SectionTitle>
            <ul className="space-y-3">
              {preview.map((item) => (
                <PreviewCard key={item.temp_id} item={item} issues={check.byItem[item.temp_id] ?? []} />
              ))}
            </ul>
            {check.batch.map((issue) => (
              <Notice key={issue.code} tone="warn" action={<Button onClick={confirmDeposit}>Tetap simpan</Button>}>
                {issue.message}
              </Notice>
            ))}
          </div>
        )}

        {own.length ? (
          <Card>
            <TransactionList transactions={own} editablePeriod={dashboard.period} limit={15} />
          </Card>
        ) : (
          !preview && (
            <EmptyState title="Belum ada catatan periode ini">
              Ketik apa adanya, misalnya “bayar kos 1.5jt, nabung beli hape 500rb, bensin 50rb”.
            </EmptyState>
          )
        )}
      </div>
    </div>
  );
}
