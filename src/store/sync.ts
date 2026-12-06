import { create } from 'zustand';
import { cloudConfigured, supabase } from '../lib/supabase';
import { createCloudApi } from '../sync/cloudApi';
import { createSyncEngine, type SyncEngine } from '../sync/engine';
import type { SyncSnapshot } from '../sync/types';
import { useStore } from './index';
import { reminderOnSignOut } from './reminder';

const LOCAL_ONLY_KEY = 'anti-boncos:local-only';

const readLocalOnly = (): boolean => {
  try {
    return window.localStorage.getItem(LOCAL_ONLY_KEY) === '1';
  } catch {
    return false;
  }
};

interface SyncStore extends SyncSnapshot {
  configured: boolean;
  /** Sesi login sudah dibaca dari storage. */
  ready: boolean;
  email: string | null;
  localOnly: boolean;
  init(): void;
  signIn(email: string, password: string): Promise<{ ok: true } | { ok: false; message: string }>;
  signUp(email: string, password: string): Promise<{ ok: true; needsConfirmation: boolean } | { ok: false; message: string }>;
  signOut(): Promise<void>;
  useLocalOnly(value: boolean): void;
  syncNow(): void;
  resolve(which: 'cloud' | 'local'): void;
}

let engine: SyncEngine | null = null;
let unsubscribeEngine: (() => void) | null = null;
let attachedUser: string | null = null;
let initialized = false;

export const useSync = create<SyncStore>()((set) => {
  const attach = (userId: string, email: string | null) => {
    if (!supabase || attachedUser === userId) return;
    attachedUser = userId;
    unsubscribeEngine?.();
    engine = createSyncEngine({
      api: createCloudApi(supabase, userId),
      kv: { getItem: (k) => window.localStorage.getItem(k), setItem: (k, v) => window.localStorage.setItem(k, v), removeItem: (k) => window.localStorage.removeItem(k) },
      local: {
        get: () => useStore.getState().data,
        adopt: (state) => useStore.getState().adoptState(state),
        keepSafetyCopy: () => useStore.getState().keepSafetyCopy(),
      },
    });
    unsubscribeEngine = engine.subscribe(() => set({ ...engine!.snapshot() }));
    set({ email });
    void engine.attach(userId);
  };

  const detach = () => {
    unsubscribeEngine?.();
    unsubscribeEngine = null;
    engine?.detach();
    engine = null;
    attachedUser = null;
    set({ email: null, status: 'idle', choice: null, message: '', notice: null });
  };

  return {
    configured: cloudConfigured,
    ready: !cloudConfigured,
    email: null,
    localOnly: cloudConfigured && readLocalOnly(),
    status: 'idle',
    choice: null,
    message: '',
    notice: null,

    init() {
      if (!supabase || initialized) return;
      initialized = true;
      // Callback auth tidak boleh memanggil supabase secara sinkron (deadlock), jadi tunda.
      supabase.auth.onAuthStateChange((event, session) => {
        setTimeout(() => {
          if (session?.user) attach(session.user.id, session.user.email ?? null);
          else if (event === 'SIGNED_OUT') detach();
          set({ ready: true });
        }, 0);
      });
      void supabase.auth.getSession().then(({ data }) => {
        if (data.session?.user) attach(data.session.user.id, data.session.user.email ?? null);
        set({ ready: true });
      });

      // Setiap perubahan data lokal (mutasi, undo, import) dikirim ke cloud setelah jeda singkat.
      useStore.subscribe((state, previous) => {
        if (state.data !== previous.data) engine?.notifyLocalChange();
      });
      window.addEventListener('online', () => void engine?.refresh());
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void engine?.refresh();
      });
    },

    async signIn(email, password) {
      if (!supabase) return { ok: false, message: 'Login belum dikonfigurasi.' };
      try {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (!error) return { ok: true };
        // Pesan sengaja generik: tidak membocorkan email mana yang terdaftar.
        return { ok: false, message: error.status === 0 || /fetch|network/i.test(error.message) ? 'Tidak ada koneksi. Coba lagi saat online.' : error.status === 429 ? 'Terlalu banyak percobaan. Tunggu sebentar.' : 'Email atau password salah.' };
      } catch {
        return { ok: false, message: 'Tidak ada koneksi. Coba lagi saat online.' };
      }
    },

    async signUp(email, password) {
      if (!supabase) return { ok: false, message: 'Login belum dikonfigurasi.' };
      try {
        const { data, error } = await supabase.auth.signUp({ email: email.trim(), password });
        if (error) {
          return { ok: false, message: error.status === 429 ? 'Terlalu banyak percobaan. Tunggu sebentar.' : /password/i.test(error.message) ? error.message : 'Pendaftaran gagal. Cek email dan password lu.' };
        }
        return { ok: true, needsConfirmation: data.session === null };
      } catch {
        return { ok: false, message: 'Tidak ada koneksi. Coba lagi saat online.' };
      }
    },

    async signOut() {
      // Hapus langganan push dari akun ini selagi sesi masih valid.
      await reminderOnSignOut();
      detach();
      // Hanya sesi di browser ini; data lokal tetap ada sebagai cache.
      await supabase?.auth.signOut({ scope: 'local' });
    },

    useLocalOnly(value) {
      try {
        if (value) window.localStorage.setItem(LOCAL_ONLY_KEY, '1');
        else window.localStorage.removeItem(LOCAL_ONLY_KEY);
      } catch {
        /* hanya preferensi */
      }
      set({ localOnly: value });
    },

    syncNow() {
      void engine?.refresh();
    },
    resolve(which) {
      void engine?.resolve(which);
    },
  };
});
