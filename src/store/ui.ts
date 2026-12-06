import { create } from 'zustand';
import type { PreviewItem } from '../agents/orchestrator';

/** State layar yang tidak disimpan: draft tetap ada saat pindah tab. */
interface UiStore {
  draft: string;
  preview: PreviewItem[] | null;
  notices: string[];
  depositConfirmed: boolean;
  setDraft(draft: string): void;
  setPreview(preview: PreviewItem[] | null, notices?: string[]): void;
  updateItem(item: PreviewItem): void;
  removeItem(id: string): void;
  confirmDeposit(): void;
}

export const useUi = create<UiStore>()((set) => ({
  draft: '',
  preview: null,
  notices: [],
  depositConfirmed: false,
  setDraft: (draft) => set({ draft }),
  setPreview: (preview, notices = []) => set({ preview, notices, depositConfirmed: false }),
  updateItem: (item) =>
    set((s) => ({ preview: s.preview?.map((p) => (p.temp_id === item.temp_id ? item : p)) ?? null, depositConfirmed: false })),
  removeItem: (id) =>
    set((s) => {
      const rest = s.preview?.filter((p) => p.temp_id !== id) ?? [];
      return { preview: rest.length ? rest : null, depositConfirmed: false };
    }),
  confirmDeposit: () => set({ depositConfirmed: true }),
}));
