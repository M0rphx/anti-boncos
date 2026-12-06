import { useEffect, useState } from 'react';
import { Button, Modal, Notice } from '../../components/ui';
import type { IconName } from '../../components/icons';
import { useSync } from '../../store/sync';
import type { SyncStatus } from '../../sync/types';

const LABEL: Record<SyncStatus, [string, IconName]> = {
  idle: ['Belum sync', 'info'],
  checking: ['Memeriksa…', 'info'],
  synced: ['Tersinkron', 'check'],
  pending: ['Menunggu sync', 'upload'],
  syncing: ['Menyinkronkan…', 'upload'],
  offline: ['Offline', 'alert'],
  error: ['Sync gagal', 'alert'],
  choice: ['Perlu keputusan', 'alert'],
};

/** Tombol status sync + akun. Tidak tampil kalau Supabase tidak dikonfigurasi. */
export function AccountMenu() {
  const s = useSync();
  const [open, setOpen] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [dismissedChoice, setDismissedChoice] = useState(false);
  useEffect(() => {
    if (s.status !== 'choice') setDismissedChoice(false);
  }, [s.status]);
  if (!s.configured) return null;

  if (!s.email) {
    return (
      <Button variant="ghost" onClick={() => s.useLocalOnly(false)}>
        Masuk
      </Button>
    );
  }

  const [label, icon] = LABEL[s.status];
  const unsynced = s.status === 'pending' || s.status === 'offline' || s.status === 'error' || s.status === 'choice';
  const showChoice = s.status === 'choice' && s.choice !== null && !dismissedChoice;

  return (
    <>
      <Button variant="ghost" icon={icon} onClick={() => setOpen(true)} aria-label={`Status sync: ${label}`}>
        {label}
      </Button>

      {open && (
        <Modal title="Akun & sync" onClose={() => { setOpen(false); setConfirmSignOut(false); }}>
          <p className="text-sm">
            Masuk sebagai <strong className="break-all">{s.email}</strong>
          </p>
          <p className="text-sm text-muted" role="status">
            {label}
            {s.message ? `. ${s.message}` : ''}
          </p>
          {confirmSignOut ? (
            <>
              {unsynced && <Notice tone="warn">Ada perubahan yang belum sampai ke cloud. Data tetap ada di browser ini; Export backup dulu kalau ragu.</Notice>}
              <p className="text-sm text-muted">Setelah keluar, data lokal tetap ada di browser ini. Login akun lain di sini tidak akan memakainya.</p>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setConfirmSignOut(false)}>
                  Batal
                </Button>
                <Button variant="danger" onClick={() => { void s.signOut(); setOpen(false); setConfirmSignOut(false); }}>
                  Keluar
                </Button>
              </div>
            </>
          ) : (
            <div className="flex flex-wrap justify-end gap-2">
              <Button onClick={() => s.syncNow()} disabled={s.status === 'syncing' || s.status === 'checking' || s.status === 'choice'}>
                Sync sekarang
              </Button>
              <Button variant="danger" onClick={() => setConfirmSignOut(true)}>
                Keluar
              </Button>
            </div>
          )}
        </Modal>
      )}

      {showChoice && s.choice && (
        <Modal title={s.choice.mode === 'upload' ? 'Upload data lokal ke cloud?' : s.choice.conflict ? 'Data berbeda di dua tempat' : 'Pilih data yang dipakai'} onClose={() => setDismissedChoice(true)}>
          {s.choice.mode === 'upload' ? (
            <p className="text-sm text-muted">
              Cloud untuk akun ini masih kosong, tapi di browser ini ada {s.choice.local.transactions} transaksi. Upload supaya bisa dibuka dari perangkat lain.
            </p>
          ) : (
            <>
              <p className="text-sm text-muted">
                {s.choice.conflict ? 'Cloud dan browser ini sama-sama berubah sejak sync terakhir.' : 'Akun ini sudah punya data di cloud, dan browser ini punya data yang berbeda.'} Tidak digabung otomatis: yang tidak dipilih akan tertimpa.
              </p>
              <dl className="grid grid-cols-2 gap-2 text-sm">
                <div className="rounded-md bg-sunken p-3">
                  <dt className="font-semibold">Browser ini</dt>
                  <dd className="num text-muted">{s.choice.local.transactions} transaksi</dd>
                </div>
                <div className="rounded-md bg-sunken p-3">
                  <dt className="font-semibold">Cloud</dt>
                  <dd className="num text-muted">{s.choice.cloud.transactions} transaksi</dd>
                </div>
              </dl>
              <p className="text-sm text-muted">Salinan data browser ini disimpan sekali sebagai cadangan sebelum ditimpa.</p>
            </>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => setDismissedChoice(true)}>
              Nanti
            </Button>
            {s.choice.mode === 'pick' && (
              <Button variant={s.choice.conflict ? 'secondary' : 'primary'} onClick={() => s.resolve('cloud')}>
                Pakai data cloud
              </Button>
            )}
            <Button variant={s.choice.mode === 'upload' ? 'primary' : 'danger'} onClick={() => s.resolve('local')}>
              {s.choice.mode === 'upload' ? 'Upload data lokal' : 'Timpa cloud dengan data ini'}
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}
