import { useEffect, useState } from 'react';
import { useStore } from '../store';
import { Icon } from './icons';
import { IconButton } from './ui';

/** Melayang (fixed), tidak pernah menggeser layout. */
export function Toast() {
  const toast = useStore((s) => s.toast);
  const { undo, dismissToast } = useStore.getState();
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (!toast || held) return;
    const timer = window.setTimeout(dismissToast, toast.undoable || toast.tone === 'error' ? 8000 : 4000);
    return () => window.clearTimeout(timer);
  }, [toast, held, dismissToast]);

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-3 bottom-[calc(9.5rem+env(safe-area-inset-bottom))] z-40 flex justify-center lg:inset-x-auto lg:right-6 lg:bottom-6"
    >
      {toast && (
        <div
          key={toast.id}
          onMouseEnter={() => setHeld(true)}
          onMouseLeave={() => setHeld(false)}
          onFocus={() => setHeld(true)}
          onBlur={() => setHeld(false)}
          className="toast-in pointer-events-auto flex w-full max-w-sm items-center gap-2 rounded-lg bg-ink py-1 pr-1 pl-3 text-sm font-semibold text-bg shadow-lg"
        >
          <Icon name={toast.tone === 'error' ? 'alert' : 'check'} className="size-4" />
          <span className="min-w-0 flex-1 py-2">{toast.message}</span>
          {toast.undoable && (
            <button type="button" onClick={undo} className="min-h-11 rounded-md px-3 font-bold underline underline-offset-4">
              Undo
            </button>
          )}
          <IconButton icon="close" label="Tutup notifikasi" onClick={dismissToast} className="!text-bg hover:!bg-transparent" />
        </div>
      )}
    </div>
  );
}
