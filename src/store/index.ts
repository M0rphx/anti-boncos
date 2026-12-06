import { create } from 'zustand';
import { fail, type AppState, type Ctx, type Failure, type ServiceResult } from '../domain/types';
import { empty_state } from '../services/transactions';
import { parse_state } from '../storage/backup';
import { createLocalStorageRepo, STORAGE_KEY } from '../storage/localStorageRepo';
import type { Repository } from '../storage/repository';
import { apply_operation } from './apply';
import { make_ctx } from './ctx';

export interface Toast {
  id: number;
  message: string;
  tone: 'ok' | 'error';
  undoable: boolean;
}

interface Store {
  data: AppState;
  loadError: (Failure & { raw?: string }) | null;
  toast: Toast | null;
  undoPoint: { before: AppState; revision: number } | null;
  /** inlineError: pemanggil (mis. modal) menampilkan errornya sendiri. */
  run<T>(
    operation: (state: AppState, ctx: Ctx) => ServiceResult<T>,
    options?: { success?: string; undoable?: boolean; inlineError?: boolean },
  ): ServiceResult<T>;
  undo(): void;
  importData(json: string): { ok: true } | Failure;
  reload(): void;
  /** Dipakai sync: ganti state lokal dengan state dari cloud. */
  adoptState(state: AppState): { ok: true } | Failure;
  keepSafetyCopy(): { ok: true } | Failure;
  resetCorrupt(): void;
  notify(message: string, tone?: Toast['tone'], undoable?: boolean): void;
  dismissToast(): void;
}

// Akses window.localStorage sendiri bisa melempar error di sebagian mode privat.
const repo: Repository = createLocalStorageRepo({
  getItem: (k) => window.localStorage.getItem(k),
  setItem: (k, v) => window.localStorage.setItem(k, v),
  removeItem: (k) => window.localStorage.removeItem(k),
});

function loadInitial(): Pick<Store, 'data' | 'loadError'> {
  const loaded = repo.load();
  return loaded.ok ? { data: loaded.state ?? empty_state(), loadError: null } : { data: empty_state(), loadError: loaded };
}

let toastId = 0;

export const useStore = create<Store>()((set, get) => ({
  ...loadInitial(),
  toast: null,
  undoPoint: null,

  notify(message, tone = 'ok', undoable = false) {
    set({ toast: { id: ++toastId, message, tone, undoable } });
  },
  dismissToast() {
    set({ toast: null });
  },
  reload() {
    set({ ...loadInitial(), undoPoint: null });
  },

  run(operation, options = {}) {
    if (get().loadError) return fail('corrupt', 'Data bermasalah, tidak bisa menulis.');
    const before = get().data;
    const result = apply_operation(repo, before, (state) => operation(state, make_ctx()));
    if (!result.ok) {
      if (result.code === 'revision_conflict') get().reload();
      if (!options.inlineError) get().notify(result.message, 'error');
      return result;
    }
    set({ data: result.state, undoPoint: options.undoable ? { before, revision: result.state.revision } : null });
    if (options.success) get().notify(options.success, 'ok', options.undoable ?? false);
    else set({ toast: null });
    return result;
  },

  undo() {
    const { undoPoint, data } = get();
    if (!undoPoint || undoPoint.revision !== data.revision) return;
    const result = apply_operation(repo, data, () => ({ ok: true, state: undoPoint.before }));
    if (!result.ok) return get().notify(result.message, 'error');
    set({ data: result.state, undoPoint: null });
    get().notify('Dibatalkan.');
  },

  importData(json) {
    const parsed = parse_state(json);
    if (!parsed.ok) return parsed;
    const copy = repo.keepSafetyCopy();
    if (!copy.ok) return copy;
    const current = get().data;
    // Revisi harus naik supaya tab lain tahu datanya diganti.
    const revision = Math.max(current.revision, parsed.state.revision);
    const next = { ...parsed.state, revision: revision + 1 };
    const saved = repo.save(next, current.revision);
    if (!saved.ok) return saved;
    set({ data: next, loadError: null, undoPoint: null });
    get().notify('Backup berhasil diimpor.');
    return { ok: true };
  },

  adoptState(state) {
    if (get().loadError) return fail('corrupt', 'Data lokal bermasalah, tidak bisa menulis.');
    const saved = repo.save(state, get().data.revision);
    if (!saved.ok) return saved;
    set({ data: state, undoPoint: null });
    return { ok: true };
  },
  keepSafetyCopy: () => repo.keepSafetyCopy(),

  resetCorrupt() {
    if (!repo.keepSafetyCopy().ok) return;
    repo.reset();
    get().reload();
  },
}));

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY || event.key === null) useStore.getState().reload();
  });
}
