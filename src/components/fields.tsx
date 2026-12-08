import { useId } from 'react';
import { CATEGORIES, CATEGORY_LABEL, type Category, type TxType } from '../domain/types';
import { useStore } from '../store';
import { Field } from './ui';

export function TypeToggle({ value, onChange }: { value: TxType; onChange: (t: TxType) => void }) {
  const name = useId();
  return (
    <fieldset className="inline-flex min-w-0 max-w-full rounded-md border border-line-strong p-0.5">
      <legend className="sr-only">Jenis</legend>
      {(
        [
          ['expense', 'Pengeluaran'],
          ['saving_deposit', 'Nabung'],
          ['income', 'Pemasukan'],
        ] as const
      ).map(([type, label]) => (
        <label
          key={type}
          className="flex min-h-10 min-w-0 cursor-pointer items-center rounded-sm px-2 text-[13px] font-semibold sm:px-3 sm:text-sm text-muted has-checked:bg-accent has-checked:text-on-accent has-focus-visible:outline-2 has-focus-visible:outline-accent"
        >
          <input type="radio" name={name} className="sr-only" checked={value === type} onChange={() => onChange(type)} />
          {label}
        </label>
      ))}
    </fieldset>
  );
}

export const CategorySelect = ({ value, onChange }: { value: Category; onChange: (c: Category) => void }) => (
  <Field label="Kategori">
    {(props) => (
      <select {...props} className="control" value={value} onChange={(e) => onChange(e.target.value as Category)}>
        {CATEGORIES.map((c) => (
          <option key={c} value={c}>
            {CATEGORY_LABEL[c]}
          </option>
        ))}
      </select>
    )}
  </Field>
);

export interface BucketChoice {
  bucket_id?: string;
  new_bucket_name?: string;
}

const CUSTOM = '__custom__';

export function BucketSelect({ value, suggestedName, onChange }: { value: BucketChoice; suggestedName?: string; onChange: (c: BucketChoice) => void }) {
  const buckets = useStore((s) => s.data.savings_buckets);
  const isSuggestion = !value.bucket_id && Boolean(suggestedName) && value.new_bucket_name === suggestedName;
  const isCustom = !value.bucket_id && value.new_bucket_name !== undefined && !isSuggestion;
  const selected = value.bucket_id ?? (isSuggestion ? 'suggested' : isCustom ? CUSTOM : '');

  return (
    <div className="min-w-0 space-y-2">
      <Field label="Kantong">
        {(props) => (
          <select
            {...props}
            className="control"
            value={selected}
            onChange={(e) => {
              const v = e.target.value;
              if (v === 'suggested') onChange({ new_bucket_name: suggestedName });
              else if (v === CUSTOM) onChange({ new_bucket_name: '' });
              else onChange({ bucket_id: v });
            }}
          >
            {selected === '' && <option value="">Pilih kantong</option>}
            {suggestedName && <option value="suggested">Buat baru: {suggestedName}</option>}
            {buckets
              .filter((b) => !b.archived || b.id === value.bucket_id)
              .map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            <option value={CUSTOM}>Kantong baru lain…</option>
          </select>
        )}
      </Field>
      {isCustom && (
        <Field label="Nama kantong baru">
          {(props) => <input {...props} className="control" maxLength={80} value={value.new_bucket_name} onChange={(e) => onChange({ new_bucket_name: e.target.value })} />}
        </Field>
      )}
    </div>
  );
}

export const RememberToggle = ({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) => (
  <label className="flex min-h-11 items-center gap-2 text-sm">
    <input type="checkbox" className="size-5 accent-(--accent)" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    Ingat pilihan ini untuk nama yang sama
  </label>
);
