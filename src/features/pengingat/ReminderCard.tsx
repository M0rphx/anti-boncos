import { useEffect } from 'react';
import { build_reminder_ics } from '../../lib/ics';
import { formatHour } from '../../lib/push';
import { useSync } from '../../store/sync';
import { pushStatus, useReminder, type PushStatus } from '../../store/reminder';
import { downloadText } from '../../components/download';
import { Button, Card, Field, SectionTitle } from '../../components/ui';

const STATUS_TEXT: Record<PushStatus, string> = {
  unsupported: 'Browser ini tidak mendukung notifikasi. Pakai pengingat kalender di bawah.',
  denied: 'Notifikasi diblokir di browser. Izinkan lewat pengaturan situs, atau pakai pengingat kalender.',
  'no-key': 'Web Push belum aktif: VITE_VAPID_PUBLIC_KEY belum diisi. Pakai pengingat kalender di bawah.',
  'no-cloud': 'Web Push butuh akun cloud (Supabase) yang belum disetel. Pakai pengingat kalender di bawah.',
  'needs-login': 'Web Push butuh login. Masuk lewat menu akun, atau pakai pengingat kalender di bawah.',
  ready: 'Siap. Nyalakan untuk menerima notifikasi harian di perangkat ini.',
  active: 'Aktif. Notifikasi dikirim server tiap hari di jam yang dipilih.',
  error: 'Gagal menyimpan langganan ke server. Coba lagi saat online.',
};

const HOURS = Array.from({ length: 24 }, (_, h) => h);

export function ReminderCard() {
  const r = useReminder();
  const email = useSync((s) => s.email);
  const status = pushStatus(r);
  const canPush = status === 'ready' || status === 'active' || status === 'error';

  useEffect(() => {
    void useReminder.getState().refresh();
  }, [email]);

  const downloadIcs = () => downloadText('pengingat-anti-boncos.ics', build_reminder_ics(r.hour), 'text/calendar;charset=utf-8');

  return (
    <Card>
      <SectionTitle>Pengingat harian</SectionTitle>
      <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-sm font-medium">
        <span>Ingatkan saya mencatat</span>
        <input
          type="checkbox"
          role="switch"
          className="size-5 accent-[var(--accent)]"
          checked={r.enabled}
          disabled={r.busy || status === 'unsupported'}
          onChange={() => void (r.enabled ? r.disable() : r.enable())}
        />
      </label>

      <div className="mt-2">
        <Field label="Jam (zona waktu perangkat)">
          {(props) => (
            <select {...props} className="control" value={r.hour} onChange={(e) => void r.setHour(Number(e.target.value))}>
              {HOURS.map((h) => (
                <option key={h} value={h}>
                  {formatHour(h)}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>

      <p className="mt-3 text-sm text-muted" role="status">
        {r.message && r.message !== 'error' ? r.message : STATUS_TEXT[status]}
      </p>

      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="secondary" disabled={status === 'unsupported' || status === 'denied'} onClick={() => void r.test()}>
          Tes notifikasi
        </Button>
        <Button variant="secondary" onClick={downloadIcs}>
          Tambah pengingat ke Kalender (.ics)
        </Button>
      </div>
      {!canPush && <p className="mt-2 text-xs text-muted">File .ics membuat acara harian berulang di jam {formatHour(r.hour)}, tanpa server.</p>}
    </Card>
  );
}
