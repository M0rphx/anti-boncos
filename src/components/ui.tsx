import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { formatRupiah, parse_amount_field } from '../domain/money';
import { CATEGORY_LABEL, type Category } from '../domain/types';
import { Icon, type IconName } from './icons';

const VARIANTS = {
  primary: 'bg-accent text-on-accent hover:bg-accent-hover',
  secondary: 'border border-line-strong bg-surface text-ink hover:bg-sunken',
  ghost: 'text-muted hover:bg-sunken hover:text-ink',
  danger: 'border border-danger bg-surface text-danger hover:bg-danger-soft',
} as const;

export function Button({
  variant = 'secondary',
  icon,
  className = '',
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof VARIANTS; icon?: IconName }) {
  return (
    <button
      type="button"
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-4 text-sm font-semibold transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-45 ${VARIANTS[variant]} ${className}`}
      {...props}
    >
      {icon && <Icon name={icon} className="size-4" />}
      {children}
    </button>
  );
}

export const IconButton = ({ icon, label, className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { icon: IconName; label: string }) => (
  <button
    type="button"
    aria-label={label}
    title={label}
    className={`inline-flex size-11 shrink-0 items-center justify-center rounded-md text-muted transition-colors duration-150 hover:bg-sunken hover:text-ink ${className}`}
    {...props}
  >
    <Icon name={icon} />
  </button>
);

export const Card = ({ className = '', children }: { className?: string; children: ReactNode }) => (
  <section className={`rounded-lg border border-line bg-surface p-4 sm:p-5 ${className}`}>{children}</section>
);

export const SectionTitle = ({ children, aside }: { children: ReactNode; aside?: ReactNode }) => (
  <div className="mb-3 flex items-baseline justify-between gap-3">
    <h2 className="text-base font-bold">{children}</h2>
    {aside && <div className="text-sm text-muted">{aside}</div>}
  </div>
);

export const Money = ({ value, className = '' }: { value: number; className?: string }) => (
  <span className={`num whitespace-nowrap ${className}`}>{formatRupiah(value)}</span>
);

export function Field({ label, hint, error, children }: { label: string; hint?: ReactNode; error?: string; children: (props: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }) => ReactNode }) {
  const id = useId();
  const noteId = `${id}-note`;
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1 block text-sm font-semibold">
        {label}
      </label>
      {children({ id, 'aria-describedby': error || hint ? noteId : undefined, 'aria-invalid': error ? true : undefined })}
      {(error || hint) && (
        <p id={noteId} className={`mt-1 text-sm ${error ? 'text-danger' : 'text-muted'}`}>
          {error || hint}
        </p>
      )}
    </div>
  );
}

/** Input nominal dengan gema hasil bacaan, jadi "54rb" kelihatan jadi Rp54.000. */
export function MoneyField({ label, value, onChange, error, hint, placeholder = '0' }: { label: string; value: string; onChange: (v: string) => void; error?: string; hint?: string; placeholder?: string }) {
  const parsed = parse_amount_field(value);
  return (
    <Field label={label} error={error} hint={parsed === null ? hint : <span className="num">{formatRupiah(parsed)}</span>}>
      {(props) => (
        <input {...props} className="control num" inputMode="numeric" autoComplete="off" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      )}
    </Field>
  );
}

const CATEGORY_COLOR: Record<Category, string> = {
  makanan_pokok: 'var(--cat-makan)',
  jajan_kopi: 'var(--cat-jajan)',
  transportasi: 'var(--cat-transport)',
  tagihan_wajib: 'var(--cat-tagihan)',
  belanja_lifestyle: 'var(--cat-lifestyle)',
  lainnya: 'var(--cat-lain)',
};

export const categoryColor = (c: Category) => CATEGORY_COLOR[c];

export const CategoryBadge = ({ category }: { category: Category }) => (
  <span className="inline-flex max-w-full items-center gap-1.5 rounded-sm border border-line px-1.5 py-0.5 text-xs font-medium text-muted">
    <span className="size-2 shrink-0 rounded-full" style={{ background: CATEGORY_COLOR[category] }} aria-hidden="true" />
    {CATEGORY_LABEL[category]}
  </span>
);

export const SavingBadge = ({ name }: { name: string }) => (
  <span className="inline-flex max-w-full items-center gap-1 rounded-sm bg-accent-soft px-1.5 py-0.5 text-xs font-semibold text-accent">
    <Icon name="tabungan" className="size-3 shrink-0" />
    <span className="truncate">Nabung: {name}</span>
  </span>
);

export const IncomeBadge = () => (
  <span className="inline-flex items-center gap-1 rounded-sm bg-accent-soft px-1.5 py-0.5 text-xs font-semibold text-accent">
    <Icon name="check" className="size-3" />
    Pemasukan
  </span>
);

export function Bar({ value, color = 'var(--accent)', label }: { value: number; color?: string; label: string }) {
  const pct = Math.min(Math.max(value, 0), 1) * 100;
  return (
    <div className="h-2 overflow-hidden rounded-full bg-sunken" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
      <div className="h-full rounded-full" style={{ width: `${pct}%`, background: color }} />
    </div>
  );
}

const TONES = {
  danger: { box: 'bg-danger-soft text-danger', icon: 'alert' },
  warn: { box: 'bg-warn-soft text-warn', icon: 'alert' },
  ok: { box: 'bg-accent-soft text-accent', icon: 'check' },
  info: { box: 'bg-sunken text-ink', icon: 'info' },
} as const;

export const Notice = ({ tone, children, action }: { tone: keyof typeof TONES; children: ReactNode; action?: ReactNode }) => (
  <div className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md px-3 py-2 text-sm font-medium ${TONES[tone].box}`}>
    <Icon name={TONES[tone].icon} className="size-4" />
    <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{children}</span>
    {action}
  </div>
);

export const EmptyState = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="rounded-lg border border-dashed border-line-strong px-4 py-8 text-center">
    <p className="font-bold">{title}</p>
    <p className="mx-auto mt-1 max-w-prose text-sm text-muted">{children}</p>
  </div>
);

/** <dialog> asli: fokus terperangkap dan Escape menutup tanpa library. */
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="m-auto mb-0 max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-xl border border-line bg-surface p-0 text-ink sm:mb-auto sm:w-[calc(100%-2rem)] sm:rounded-xl"
    >
      <div className="flex items-center justify-between gap-2 border-b border-line py-1 pr-2 pl-4">
        <h2 id={titleId} className="text-base font-bold">
          {title}
        </h2>
        <IconButton icon="close" label="Tutup" onClick={onClose} />
      </div>
      <div className="space-y-4 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">{children}</div>
    </dialog>
  );
}

export function ConfirmModal({ title, confirmLabel, onConfirm, onClose, children }: { title: string; confirmLabel: string; onConfirm: () => void; onClose: () => void; children: ReactNode }) {
  return (
    <Modal title={title} onClose={onClose}>
      <div className="text-sm text-muted">{children}</div>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Batal
        </Button>
        <Button
          variant="danger"
          onClick={() => {
            onConfirm();
            onClose();
          }}
        >
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}
