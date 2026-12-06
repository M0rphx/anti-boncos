import { useState } from 'react';
import { needs_daily_nudge } from '../../pwa/payload';
import { useStore } from '../../store';
import { Button, Notice } from '../../components/ui';

const KEY = 'anti-boncos:nudge-dismissed';

const dismissedOn = (today: string): boolean => {
  try {
    return window.sessionStorage.getItem(KEY) === today;
  } catch {
    return false;
  }
};

/** Banner ringan di tab Catat: muncul selama belum ada catatan hari ini. */
export function DailyNudge({ today }: { today: string }) {
  const transactions = useStore((s) => s.data.transactions);
  const [hidden, setHidden] = useState(() => dismissedOn(today));
  if (hidden || !needs_daily_nudge(transactions, today)) return null;
  return (
    <Notice
      tone="info"
      action={
        <Button
          variant="ghost"
          onClick={() => {
            try {
              window.sessionStorage.setItem(KEY, today);
            } catch {
              /* hanya kenyamanan */
            }
            setHidden(true);
          }}
        >
          Tutup
        </Button>
      }
    >
      Belum ada catatan hari ini. Ketik pengeluaranmu di bawah.
    </Notice>
  );
}
