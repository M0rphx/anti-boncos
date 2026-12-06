import { useRef, useState } from 'react';
import { MAX_IMPORT_CHARS } from '../storage/backup';
import { useStore } from '../store';
import { Button, Modal, Notice } from './ui';

export function ImportButton({ replacesData }: { replacesData: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<{ name: string; text: string } | null>(null);
  const [error, setError] = useState('');

  const apply = (text: string) => {
    const result = useStore.getState().importData(text);
    setError(result.ok ? '' : result.message);
    setPending(null);
  };

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setError('');
    if (file.size > MAX_IMPORT_CHARS) return setError('File terlalu besar.');
    const text = await file.text();
    if (replacesData) setPending({ name: file.name, text });
    else apply(text);
  };

  return (
    <>
      <Button icon="upload" onClick={() => input.current?.click()}>
        Import backup
      </Button>
      <input
        ref={input}
        type="file"
        accept="application/json,.json"
        className="sr-only"
        tabIndex={-1}
        aria-label="Pilih file backup JSON"
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      {error && <Notice tone="danger">{error}</Notice>}
      {pending && (
        <Modal title="Ganti semua data?" onClose={() => setPending(null)}>
          <p className="text-sm text-muted">
            Seluruh data di perangkat ini diganti dengan isi <strong className="text-ink">{pending.name}</strong>. Ini bukan penggabungan.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setPending(null)}>
              Batal
            </Button>
            <Button variant="danger" onClick={() => apply(pending.text)}>
              Ganti data
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}
