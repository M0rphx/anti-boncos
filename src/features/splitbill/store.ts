import { create } from 'zustand';
import { SELF, type Participant } from '../../domain/splitBill';

/**
 * Data split bill SEMENTARA. Sengaja terpisah dari AppState: tidak ikut sync cloud,
 * tidak masuk backup, dan foto struk tidak pernah disimpan di sini.
 */
export const SPLIT_KEY = 'anti-boncos:splitbill';

export interface DraftItem {
  id: string;
  name: string;
  price: string;
  participantIds: string[];
}

export interface SplitDraft {
  mode: 'item' | 'equal';
  total: string;
  participants: Participant[];
  items: DraftItem[];
  tax: string;
  service: string;
  discount: string;
}

export const SELF_ID = 'self';
const uid = () => Math.random().toString(36).slice(2, 9);

export const fresh_draft = (): SplitDraft => ({
  mode: 'item',
  total: '',
  participants: [{ id: SELF_ID, name: SELF }],
  items: [],
  tax: '',
  service: '',
  discount: '',
});

const isStr = (v: unknown): v is string => typeof v === 'string';

function load(): SplitDraft {
  try {
    const raw = window.localStorage.getItem(SPLIT_KEY);
    if (!raw) return fresh_draft();
    const d = JSON.parse(raw) as Partial<SplitDraft>;
    const participants = (Array.isArray(d.participants) ? d.participants : [])
      .filter((p) => p && isStr(p.id) && isStr(p.name))
      .slice(0, 30)
      .map((p) => ({ id: p.id, name: p.name.slice(0, 30) }));
    if (!participants.some((p) => p.id === SELF_ID)) participants.unshift({ id: SELF_ID, name: SELF });
    const items = (Array.isArray(d.items) ? d.items : [])
      .filter((i) => i && isStr(i.id) && isStr(i.name) && isStr(i.price) && Array.isArray(i.participantIds))
      .slice(0, 100)
      .map((i) => ({ id: i.id, name: i.name.slice(0, 60), price: i.price.slice(0, 40), participantIds: i.participantIds.filter(isStr) }));
    return {
      mode: d.mode === 'equal' ? 'equal' : 'item',
      total: isStr(d.total) ? d.total.slice(0, 40) : '',
      participants,
      items,
      tax: isStr(d.tax) ? d.tax.slice(0, 40) : '',
      service: isStr(d.service) ? d.service.slice(0, 40) : '',
      discount: isStr(d.discount) ? d.discount.slice(0, 40) : '',
    };
  } catch {
    return fresh_draft();
  }
}

function save(draft: SplitDraft) {
  try {
    window.localStorage.setItem(SPLIT_KEY, JSON.stringify(draft));
  } catch {
    /* mode privat / penuh: data tetap hidup di memori */
  }
}

interface Store {
  draft: SplitDraft;
  patch(p: Partial<SplitDraft>): void;
  add_participant(name: string): void;
  remove_participant(id: string): void;
  rename_participant(id: string, name: string): void;
  add_item(item?: Partial<Omit<DraftItem, 'id'>>): void;
  update_item(id: string, p: Partial<DraftItem>): void;
  remove_item(id: string): void;
  toggle(itemId: string, personId: string): void;
  reset(): void;
}

export const useSplit = create<Store>()((set, get) => {
  const commit = (draft: SplitDraft) => {
    save(draft);
    set({ draft });
  };
  return {
    draft: load(),
    patch: (p) => commit({ ...get().draft, ...p }),
    add_participant(name) {
      const d = get().draft;
      const clean = name.trim().slice(0, 30);
      if (!clean || d.participants.length >= 30) return;
      commit({ ...d, participants: [...d.participants, { id: uid(), name: clean }] });
    },
    remove_participant(id) {
      const d = get().draft;
      if (id === SELF_ID) return;
      commit({
        ...d,
        participants: d.participants.filter((p) => p.id !== id),
        items: d.items.map((i) => ({ ...i, participantIds: i.participantIds.filter((x) => x !== id) })),
      });
    },
    rename_participant(id, name) {
      const d = get().draft;
      commit({ ...d, participants: d.participants.map((p) => (p.id === id ? { ...p, name: name.slice(0, 30) } : p)) });
    },
    add_item(item = {}) {
      const d = get().draft;
      if (d.items.length >= 100) return;
      commit({
        ...d,
        items: [...d.items, { id: uid(), name: '', price: '', participantIds: d.participants.map((p) => p.id), ...item }],
      });
    },
    update_item(id, p) {
      const d = get().draft;
      commit({ ...d, items: d.items.map((i) => (i.id === id ? { ...i, ...p } : i)) });
    },
    remove_item(id) {
      const d = get().draft;
      commit({ ...d, items: d.items.filter((i) => i.id !== id) });
    },
    toggle(itemId, personId) {
      const d = get().draft;
      commit({
        ...d,
        items: d.items.map((i) =>
          i.id !== itemId
            ? i
            : { ...i, participantIds: i.participantIds.includes(personId) ? i.participantIds.filter((x) => x !== personId) : [...i.participantIds, personId] },
        ),
      });
    },
    reset() {
      try {
        window.localStorage.removeItem(SPLIT_KEY);
      } catch {
        /* abaikan */
      }
      set({ draft: fresh_draft() });
    },
  };
});
