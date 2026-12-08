import { useState } from 'react';
import { useStore } from '../../store';
import { downloadText } from '../../components/download';
import { ImportButton } from '../../components/ImportButton';
import { Button, Card, ConfirmModal, Notice } from '../../components/ui';

/** Data tersimpan tidak bisa dibaca: jangan timpa apa pun tanpa izin. */
export function Recovery() {
  const error = useStore((s) => s.loadError)!;
  const [confirming, setConfirming] = useState(false);
  return (
    <main className="mx-auto grid min-h-dvh max-w-lg grid-cols-1 content-center px-4">
      <Card className="space-y-4">
        <h1 className="text-xl font-bold">Data tidak bisa dibuka</h1>
        <Notice tone="danger">{error.message}</Notice>
        <p className="text-sm text-muted">Tidak ada yang ditimpa. Unduh dulu data mentahnya, lalu import backup atau mulai dari kosong.</p>
        <div className="flex flex-col gap-2">
          {error.raw !== undefined && (
            <Button icon="download" onClick={() => downloadText('anti-boncos-data-rusak.json', error.raw!)}>
              Unduh data mentah
            </Button>
          )}
          <ImportButton replacesData />
          <Button variant="danger" onClick={() => setConfirming(true)}>
            Mulai dari kosong
          </Button>
        </div>
      </Card>
      {confirming && (
        <ConfirmModal title="Mulai dari kosong?" confirmLabel="Kosongkan" onClose={() => setConfirming(false)} onConfirm={() => useStore.getState().resetCorrupt()}>
          Data lama disalin sekali sebagai cadangan di browser ini, lalu aplikasi dimulai ulang.
        </ConfirmModal>
      )}
    </main>
  );
}
