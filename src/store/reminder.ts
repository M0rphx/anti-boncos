import { create } from 'zustand';
import { subscription_row, tz_offset_minutes, urlBase64ToUint8Array, vapidPublicKey, pushSupported } from '../lib/push';
import { supabase } from '../lib/supabase';

const KEY = 'anti-boncos:reminder';
export const DEFAULT_HOUR = 21;

interface Prefs {
  enabled: boolean;
  hour: number;
}

function read(): Prefs {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? 'null') as Partial<Prefs> | null;
    const hour = Number.isInteger(raw?.hour) && (raw!.hour as number) >= 0 && (raw!.hour as number) <= 23 ? (raw!.hour as number) : DEFAULT_HOUR;
    return { enabled: raw?.enabled === true, hour };
  } catch {
    return { enabled: false, hour: DEFAULT_HOUR };
  }
}

function write(prefs: Prefs) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    /* hanya preferensi */
  }
}

/** Status Web Push untuk perangkat ini. */
export type PushStatus = 'unsupported' | 'denied' | 'no-key' | 'no-cloud' | 'needs-login' | 'ready' | 'active' | 'error';

interface ReminderStore extends Prefs {
  permission: NotificationPermission | 'unsupported';
  subscribed: boolean;
  signedIn: boolean;
  busy: boolean;
  message: string;
  refresh(): Promise<void>;
  /** Harus dipanggil langsung dari klik (izin notifikasi butuh gestur pengguna). */
  enable(): Promise<void>;
  disable(): Promise<void>;
  setHour(hour: number): Promise<void>;
  test(): Promise<void>;
}

export function pushStatus(s: Pick<ReminderStore, 'permission' | 'subscribed' | 'signedIn' | 'message'>): PushStatus {
  if (s.permission === 'unsupported') return 'unsupported';
  if (s.permission === 'denied') return 'denied';
  if (!vapidPublicKey) return 'no-key';
  if (!supabase) return 'no-cloud';
  if (!s.signedIn) return 'needs-login';
  if (s.message === 'error') return 'error';
  return s.subscribed ? 'active' : 'ready';
}

const registration = async (): Promise<ServiceWorkerRegistration | null> => {
  if (!pushSupported()) return null;
  try {
    return (await navigator.serviceWorker.getRegistration()) ?? null;
  } catch {
    return null;
  }
};

async function sessionUser(): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

/** Simpan langganan + jam + offset zona waktu terbaru. false = gagal. */
async function upsertRow(sub: PushSubscription, hour: number): Promise<boolean> {
  const userId = await sessionUser();
  const row = subscription_row(sub.toJSON() as { endpoint?: string; keys?: Record<string, string> });
  if (!supabase || !userId || !row) return false;
  const { error } = await supabase
    .from('push_subscriptions')
    .upsert({ user_id: userId, ...row, remind_hour: hour, timezone_offset: tz_offset_minutes() }, { onConflict: 'user_id,endpoint' });
  return !error;
}

export const useReminder = create<ReminderStore>()((set, get) => ({
  ...read(),
  permission: pushSupported() ? Notification.permission : 'unsupported',
  subscribed: false,
  signedIn: false,
  busy: false,
  message: '',

  async refresh() {
    const reg = await registration();
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    const userId = await sessionUser();
    set({ permission: pushSupported() ? Notification.permission : 'unsupported', subscribed: sub !== null, signedIn: userId !== null });
    // Zona waktu bisa berubah (perjalanan/DST): segarkan baris tiap app dibuka.
    if (sub && userId && get().enabled) await upsertRow(sub, get().hour);
  },

  async enable() {
    if (!pushSupported()) {
      set({ message: 'Browser ini tidak mendukung notifikasi.' });
      return;
    }
    set({ busy: true, message: '' });
    try {
      const permission = await Notification.requestPermission();
      set({ permission });
      if (permission !== 'granted') return;
      const next = { enabled: true, hour: get().hour };
      write(next);
      set(next);
      const reg = await registration();
      const userId = await sessionUser();
      if (reg && userId && vapidPublicKey) {
        const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(vapidPublicKey) }));
        const ok = await upsertRow(sub, get().hour);
        set({ subscribed: true, message: ok ? '' : 'error' });
      }
    } catch {
      set({ message: 'error' });
    } finally {
      set({ busy: false });
      await get().refresh();
    }
  },

  async disable() {
    set({ busy: true, message: '' });
    try {
      const next = { enabled: false, hour: get().hour };
      write(next);
      set(next);
      const reg = await registration();
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      if (sub) {
        // Hapus baris dulu (butuh sesi), baru lepas langganan di browser.
        if (supabase && (await sessionUser())) await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
        await sub.unsubscribe();
      }
      set({ subscribed: false });
    } catch {
      set({ message: 'error' });
    } finally {
      set({ busy: false });
    }
  },

  async setHour(hour) {
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) return;
    const next = { enabled: get().enabled, hour };
    write(next);
    set(next);
    if (!get().enabled) return;
    const reg = await registration();
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    if (sub) set({ message: (await upsertRow(sub, hour)) ? '' : 'error' });
  },

  async test() {
    const reg = await registration();
    if (!reg) {
      set({ message: 'Service worker belum aktif. Muat ulang halaman lalu coba lagi.' });
      return;
    }
    if (Notification.permission !== 'granted') {
      const permission = await Notification.requestPermission();
      set({ permission });
      if (permission !== 'granted') return;
    }
    await reg.showNotification('Anti-Boncos', { body: 'Sudah catat pengeluaran hari ini?', icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', tag: 'daily-reminder', data: { url: '/' } });
    set({ message: '' });
  },
}));

/** Dipanggil sebelum sign out: lepas baris push akun ini selagi sesi masih valid. */
export async function reminderOnSignOut(): Promise<void> {
  try {
    const reg = await registration();
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    if (sub && supabase && (await sessionUser())) await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
    useReminder.setState({ signedIn: false });
  } catch {
    /* sign out tidak boleh gagal karena ini */
  }
}
