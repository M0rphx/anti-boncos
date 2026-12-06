const KEY = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined)?.trim() ?? '';

/** Kunci publik VAPID P-256 = 65 byte = 87 karakter base64url. */
export const is_valid_vapid_key = (key: string): boolean => /^[A-Za-z0-9_-]{87}$/.test(key);

export const vapidPublicKey = is_valid_vapid_key(KEY) ? KEY : '';

export function urlBase64ToUint8Array(value: string): Uint8Array<ArrayBuffer> {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=');
  const raw = atob(base64);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export interface SubscriptionRow {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** Validasi hasil PushSubscription.toJSON() sebelum dikirim ke database. */
export function subscription_row(json: { endpoint?: string; keys?: Record<string, string> } | null | undefined): SubscriptionRow | null {
  const endpoint = json?.endpoint;
  const p256dh = json?.keys?.p256dh;
  const auth = json?.keys?.auth;
  if (!endpoint || !p256dh || !auth || !/^https:\/\//.test(endpoint) || endpoint.length > 2048) return null;
  return { endpoint, p256dh, auth };
}

/** Menit dari UTC (WIB = 420). Berbeda tanda dengan Date.getTimezoneOffset(). */
export const tz_offset_minutes = (date: Date = new Date()): number => {
  const offset = -date.getTimezoneOffset();
  return offset === 0 ? 0 : offset;
};

export const pushSupported = (): boolean => typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof window !== 'undefined' && 'PushManager' in window && 'Notification' in window;

export const formatHour = (hour: number): string => `${String(hour).padStart(2, '0')}:00`;
