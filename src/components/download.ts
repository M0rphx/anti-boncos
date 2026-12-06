import { toLocalISO } from '../domain/period';
import { backup_filename, export_data } from '../storage/backup';
import { useStore } from '../store';

export function downloadText(filename: string, content: string, mime = 'application/json') {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadBackup(): string {
  const filename = backup_filename(toLocalISO(new Date()));
  downloadText(filename, export_data(useStore.getState().data));
  return filename;
}
