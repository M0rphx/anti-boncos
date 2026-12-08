import { edit_preview_item, was_corrected, type Issue, type PreviewEdit, type PreviewItem } from '../../agents/orchestrator';
import { formatRupiah } from '../../domain/money';
import { toLocalDate } from '../../domain/period';
import { useStore } from '../../store';
import { useUi } from '../../store/ui';
import { BucketSelect, CategorySelect, RememberToggle, TypeToggle } from '../../components/fields';
import { Button, Field, IconButton, MoneyField, Notice } from '../../components/ui';

export function PreviewCard({ item, issues }: { item: PreviewItem; issues: Issue[] }) {
  const data = useStore((s) => s.data);
  const { updateItem, removeItem } = useUi.getState();
  const edit = (change: PreviewEdit) => updateItem(edit_preview_item(item, change, data));
  const blocked = issues.some((i) => i.blocking);
  const amountIssue = issues.find((i) => i.code === 'invalid_amount' || i.code === 'missing_amount' || i.code === 'ambiguous_amount');
  const activeStart = data.periods.find((p) => p.status === 'active')?.start_date;

  const actionFor = (issue: Issue) => {
    const button = (label: string, change: PreviewEdit) => (
      <Button className="!min-h-10" onClick={() => edit(change)}>
        {label}
      </Button>
    );
    if (issue.code === 'large_amount') return button('Ya, benar', { field: 'confirm_large' });
    if (issue.code === 'confirm_bucket' && (item.bucket_id || item.new_bucket_name)) return button('Ya', { field: 'confirm_bucket' });
    if (issue.code === 'maybe_saving') return button('Jadikan nabung', { field: 'type', value: 'saving_deposit' });
    return undefined;
  };

  return (
    <li data-testid="preview-card" className={`rounded-lg border bg-surface p-3 sm:p-4 ${blocked ? 'border-warn' : 'border-line'}`}>
      <div className="flex min-w-0 items-center justify-between gap-2">
        <TypeToggle value={item.type} onChange={(value) => edit({ field: 'type', value })} />
        <IconButton icon="close" label={`Buang ${item.item_name || 'item'}`} onClick={() => removeItem(item.temp_id)} />
      </div>

      <div className="mt-3 grid grid-cols-2 items-start gap-x-2 gap-y-3 sm:gap-x-3">
        <Field label="Nama item" error={item.item_name.trim() ? undefined : 'Wajib diisi'}>
          {(p) => <input {...p} className="control" maxLength={80} value={item.item_name} onChange={(e) => edit({ field: 'name', value: e.target.value })} />}
        </Field>
        <MoneyField
          label="Nominal"
          value={item.amount_text}
          placeholder="Ketik nominal"
          onChange={(value) => edit({ field: 'amount_text', value })}
          error={item.amount === null && item.amount_text ? 'Tidak kebaca' : undefined}
        />
        {item.type === 'expense' ? (
          <CategorySelect value={item.category} onChange={(value) => edit({ field: 'category', value })} />
        ) : item.type === 'income' ? null : (
          <div className="col-span-2 min-w-0">
            <BucketSelect
              value={{ bucket_id: item.bucket_id, new_bucket_name: item.new_bucket_name }}
              suggestedName={item.suggested_new_name}
              onChange={(c) => edit({ field: 'bucket', value: c.bucket_id ? { bucket_id: c.bucket_id } : { new_bucket_name: c.new_bucket_name ?? '' } })}
            />
          </div>
        )}
        <Field label="Tanggal">
          {(p) => (
            <input {...p} type="date" className="control" min={activeStart} max={toLocalDate(new Date())} value={item.local_date} onChange={(e) => edit({ field: 'date', value: e.target.value })} />
          )}
        </Field>
      </div>

      {amountIssue && item.candidates.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Saran nominal">
          {item.candidates.map((c) => (
            <Button key={c} className="num" onClick={() => edit({ field: 'candidate', value: c })}>
              {formatRupiah(c)}
            </Button>
          ))}
        </div>
      )}

      {issues.length > 0 && (
        <div className="mt-3 space-y-2">
          {issues.map((issue) => (
            <Notice key={issue.code} tone={issue.blocking ? 'warn' : 'info'} action={actionFor(issue)}>
              {issue.message}
            </Notice>
          ))}
        </div>
      )}
      {was_corrected(item) && <RememberToggle checked={item.remember} onChange={(value) => edit({ field: 'remember', value })} />}
    </li>
  );
}
