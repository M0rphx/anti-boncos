import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../../components/icons';
import { Button, Field, IconButton, Modal, MoneyField, Notice } from '../../components/ui';
import { CATEGORIES, CATEGORY_LABEL, type Category } from '../../domain/types';
import { formatRupiah, parse_amount_field } from '../../domain/money';
import { split_by_item, split_equal, whatsapp_text, type SplitSummary } from '../../domain/splitBill';
import { compress_image } from '../../lib/image';
import { scan_receipt } from '../../lib/scanReceipt';
import { cloudConfigured } from '../../lib/supabase';
import { commit_transactions } from '../../services/transactions';
import { useStore } from '../../store';
import { useSync } from '../../store/sync';
import { SELF_ID, useSplit } from './store';

const amount = (s: string) => parse_amount_field(s) ?? 0;

async function copy_text(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Fallback iOS/WebView lama.
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px';
    document.body.append(ta);
    ta.select();
    try {
      return document.execCommand('copy');
    } finally {
      ta.remove();
    }
  }
}

export function SplitBillModal({ onClose }: { onClose: () => void }) {
  const { draft, patch, add_participant, remove_participant, rename_participant, add_item, update_item, remove_item, toggle, reset } = useSplit();
  const email = useSync((s) => s.email);
  const [newName, setNewName] = useState('');
  const [category, setCategory] = useState<Category>('makanan_pokok');
  const [txName, setTxName] = useState('Split bill');
  const [recorded, setRecorded] = useState<number | null>(null);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'danger' | 'info'; text: string } | null>(null);
  const [scanning, setScanning] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Preview foto hanya di memori; dilepas saat modal ditutup atau di-reset.
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const { participants, items, mode } = draft;
  const names = participants.map((p) => p.name.trim() || 'Tanpa nama');
  const total_equal = amount(draft.total);

  const summary: SplitSummary = useMemo(() => {
    if (mode === 'equal') return { mode: 'equal', total: total_equal, names };
    const result = split_by_item(
      participants.map((p, i) => ({ id: p.id, name: names[i] ?? p.name })),
      items.map((i) => ({ id: i.id, name: i.name.trim() || 'Item', price: amount(i.price), participantIds: i.participantIds })),
      { tax_amount: amount(draft.tax), service_amount: amount(draft.service), discount_amount: amount(draft.discount) },
    );
    return { mode: 'item', result };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);

  const rows =
    summary.mode === 'equal'
      ? split_equal(summary.total, names.length).map((v, i) => ({ id: participants[i]?.id ?? String(i), name: names[i] ?? '', total: v }))
      : summary.result.people.map((p) => ({ id: p.id, name: p.name, total: p.total }));
  const grand = summary.mode === 'equal' ? summary.total : summary.result.grand_total;
  const mine = rows.find((r) => r.id === SELF_ID)?.total ?? 0;
  const unassigned = summary.mode === 'item' ? summary.result.unassigned_total : 0;

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setNotice(null);
    setScanning(true);
    try {
      const img = await compress_image(file);
      setPreview(URL.createObjectURL(img.blob));
      const out = await scan_receipt(img.base64, img.mimeType);
      if (!out.ok) {
        setNotice({ tone: 'danger', text: out.message });
        return;
      }
      const r = out.receipt;
      if (!r.items.length) {
        setNotice({ tone: 'danger', text: 'Nggak ada item yang kebaca. Isi manual aja.' });
        return;
      }
      const all = participants.map((p) => p.id);
      patch({
        mode: 'item',
        items: [...items, ...r.items.map((i) => ({ id: Math.random().toString(36).slice(2, 9), name: i.name, price: String(i.price), participantIds: all }))],
        tax: r.tax ? String(r.tax) : draft.tax,
        service: r.service ? String(r.service) : draft.service,
        discount: r.discount ? String(r.discount) : draft.discount,
      });
      setNotice({ tone: 'ok', text: `${r.items.length} item kebaca. Cek lagi harganya sebelum dibagi.` });
    } catch {
      setNotice({ tone: 'danger', text: 'Fotonya nggak bisa diproses. Coba foto lain atau isi manual.' });
    } finally {
      setScanning(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const startScan = () => {
    if (!cloudConfigured || !email) {
      setNotice({ tone: 'danger', text: 'Login dulu (tab Pengaturan) untuk scan struk. Isi manual tetap bisa.' });
      return;
    }
    fileRef.current?.click();
  };

  const copy = async () => {
    const ok = await copy_text(whatsapp_text(summary));
    setNotice(ok ? { tone: 'ok', text: 'Tersalin. Tinggal tempel di WhatsApp.' } : { tone: 'danger', text: 'Gagal menyalin. Tahan teks dan salin manual.' });
  };

  const record = () => {
    const r = useStore.getState().run(
      (state, ctx) =>
        commit_transactions(state, ctx, [
          { type: 'expense', item_name: txName.trim() || 'Split bill', amount: mine, category, local_date: ctx.today, raw_input: 'split bill', source: 'user' },
        ]),
      { success: `Porsi lu ${formatRupiah(mine)} tercatat`, undoable: true, inlineError: true },
    );
    if (r.ok) setRecorded(mine);
    else setNotice({ tone: 'danger', text: r.message });
  };

  const doReset = () => {
    reset();
    setPreview(null);
    setNotice(null);
    setRecorded(null);
    setNewName('');
    if (fileRef.current) fileRef.current.value = '';
  };

  const canRecord = mine > 0 && recorded !== mine;

  return (
    <Modal title="Split Bill" onClose={onClose}>
      <div className="grid grid-cols-2 gap-1 rounded-md bg-sunken p-1" role="group" aria-label="Mode">
        {(['item', 'equal'] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            onClick={() => patch({ mode: m })}
            className={`min-h-11 min-w-0 truncate rounded-md px-2 text-sm font-semibold transition-colors duration-150 ${mode === m ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink'}`}
          >
            {m === 'item' ? 'Per Item' : 'Bagi Rata'}
          </button>
        ))}
      </div>

      {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}

      {mode === 'item' && (
        <div className="space-y-2">
          <input ref={fileRef} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-label="Pilih foto struk" onChange={(e) => void onFile(e.target.files?.[0])} />
          <div className="flex min-w-0 items-center gap-3">
            <Button icon="upload" onClick={startScan} disabled={scanning} className="min-w-0 truncate">
              {scanning ? 'Membaca struk…' : 'Scan Struk (Foto)'}
            </Button>
            {preview && <img src={preview} alt="Pratinjau foto struk" className="size-11 shrink-0 rounded-md border border-line object-cover" />}
          </div>
          <p className="text-sm text-muted">Foto dikecilkan di HP, dikirim sekali untuk dibaca, lalu dibuang. Nggak disimpan.</p>
        </div>
      )}

      <section className="space-y-2" aria-label="Peserta">
        <h3 className="text-sm font-bold">Peserta ({participants.length})</h3>
        <ul className="space-y-2">
          {participants.map((p) => (
            <li key={p.id} className="flex min-w-0 items-center gap-2">
              <input
                className="control min-w-0 flex-1"
                aria-label={`Nama peserta ${p.name}`}
                maxLength={30}
                value={p.name}
                onChange={(e) => rename_participant(p.id, e.target.value)}
              />
              {p.id !== SELF_ID && <IconButton icon="trash" label={`Hapus ${p.name}`} onClick={() => remove_participant(p.id)} />}
            </li>
          ))}
        </ul>
        <form
          className="flex min-w-0 items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            add_participant(newName);
            setNewName('');
          }}
        >
          <input className="control min-w-0 flex-1" aria-label="Nama peserta baru" placeholder="Nama teman" maxLength={30} value={newName} onChange={(e) => setNewName(e.target.value)} />
          <Button type="submit" icon="plus" disabled={!newName.trim()}>
            Tambah
          </Button>
        </form>
      </section>

      {mode === 'equal' ? (
        <MoneyField label="Total tagihan" value={draft.total} onChange={(v) => patch({ total: v })} hint="Boleh pakai 150rb atau 90000+60000" />
      ) : (
        <>
          <section className="space-y-3" aria-label="Item">
            <h3 className="text-sm font-bold">Item ({items.length})</h3>
            {items.length === 0 && <p className="text-sm text-muted">Belum ada item. Tambah manual atau scan struk.</p>}
            <ul className="space-y-3">
              {items.map((it, idx) => (
                <li key={it.id} className="min-w-0 space-y-2 rounded-lg border border-line p-3">
                  <div className="flex min-w-0 items-start gap-2">
                    <div className="grid min-w-0 flex-1 grid-cols-1 gap-2 sm:grid-cols-2">
                      <Field label={`Item ${idx + 1}`}>
                        {(p) => <input {...p} className="control" maxLength={60} placeholder="Nasi goreng" value={it.name} onChange={(e) => update_item(it.id, { name: e.target.value })} />}
                      </Field>
                      <MoneyField label="Harga" value={it.price} onChange={(v) => update_item(it.id, { price: v })} />
                    </div>
                    <IconButton icon="trash" label={`Hapus item ${it.name || idx + 1}`} onClick={() => remove_item(it.id)} className="mt-6" />
                  </div>
                  <div className="flex min-w-0 flex-wrap gap-1.5" role="group" aria-label="Dibagi ke">
                    {participants.map((p, i) => {
                      const on = it.participantIds.includes(p.id);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          aria-pressed={on}
                          onClick={() => toggle(it.id, p.id)}
                          className={`min-h-9 max-w-full truncate rounded-md border px-3 text-sm font-semibold transition-colors duration-150 ${on ? 'border-accent bg-accent-soft text-accent' : 'border-line text-muted hover:text-ink'}`}
                        >
                          {on ? '✓ ' : ''}
                          {names[i]}
                        </button>
                      );
                    })}
                  </div>
                </li>
              ))}
            </ul>
            <Button icon="plus" onClick={() => add_item()}>
              Tambah item
            </Button>
          </section>

          <section className="grid grid-cols-1 gap-3 sm:grid-cols-3" aria-label="Biaya tambahan">
            <MoneyField label="PPN" value={draft.tax} onChange={(v) => patch({ tax: v })} />
            <MoneyField label="Service" value={draft.service} onChange={(v) => patch({ service: v })} />
            <MoneyField label="Diskon" value={draft.discount} onChange={(v) => patch({ discount: v })} />
          </section>
        </>
      )}

      <section className="space-y-2 rounded-lg bg-sunken p-3" aria-label="Hasil">
        <h3 className="text-sm font-bold">Per orang</h3>
        <ul className="space-y-1.5">
          {rows.map((r) => (
            <li key={r.id} className="flex min-w-0 items-baseline justify-between gap-3">
              <span className="min-w-0 truncate">{r.name}</span>
              <span className="num shrink-0 font-semibold">{formatRupiah(r.total)}</span>
            </li>
          ))}
        </ul>
        <div className="flex min-w-0 items-baseline justify-between gap-3 border-t border-line pt-2 text-sm">
          <span className="text-muted">Total struk</span>
          <span className="num shrink-0 font-bold">{formatRupiah(grand)}</span>
        </div>
        {unassigned > 0 && <p className="text-sm text-warn">{formatRupiah(unassigned)} belum dibagi ke siapa pun.</p>}
      </section>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Nama transaksi">{(p) => <input {...p} className="control" maxLength={60} value={txName} onChange={(e) => setTxName(e.target.value)} />}</Field>
        <Field label="Kategori">
          {(p) => (
            <select {...p} className="control" value={category} onChange={(e) => setCategory(e.target.value as Category)}>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABEL[c]}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        <Button variant="primary" onClick={() => void copy()} disabled={grand <= 0}>
          Salin untuk WA
        </Button>
        <Button onClick={record} disabled={!canRecord}>
          <span className="min-w-0 truncate">{recorded === mine && mine > 0 ? 'Porsi gua sudah dicatat' : `Catat porsi gua${mine > 0 ? ` (${formatRupiah(mine)})` : ''}`}</span>
        </Button>
        <Button variant="danger" onClick={doReset}>
          <Icon name="trash" className="size-4" />
          Hapus / Reset
        </Button>
      </div>
    </Modal>
  );
}
