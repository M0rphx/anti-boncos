import { cloudConfigured, supabase } from './supabase';

export interface ScanResult {
  items: { name: string; price: number }[];
  tax: number;
  service: number;
  discount: number;
}

export type ScanOutcome = { ok: true; receipt: ScanResult } | { ok: false; message: string };

const MESSAGES: Record<string, string> = {
  unauthorized: 'Sesi login habis. Login lagi di tab Pengaturan, atau isi manual.',
  scanner_not_configured: 'Fitur scan belum diaktifkan di server. Isi manual dulu ya.',
  rate_limited: 'Batas scan lagi penuh. Tunggu sebentar atau isi manual.',
  image_too_large: 'Fotonya kegedean. Coba foto ulang lebih dekat.',
  scanner_bad_output: 'Struknya nggak kebaca. Coba foto lebih terang dan lurus, atau isi manual.',
  scanner_failed: 'Layanan scan lagi bermasalah. Isi manual dulu.',
  scanner_unreachable: 'Layanan scan nggak merespons. Isi manual dulu.',
};

/** Foto dikirim sekali ke Edge Function lalu dibuang; tidak ada yang disimpan di sisi klien. */
export async function scan_receipt(imageBase64: string, mimeType: 'image/jpeg'): Promise<ScanOutcome> {
  if (!cloudConfigured || !supabase) return { ok: false, message: 'Scan butuh akun cloud. Isi manual aja.' };
  const { data: session } = await supabase.auth.getSession();
  if (!session.session) return { ok: false, message: 'Login dulu untuk pakai scan struk. Isi manual tetap bisa.' };
  const { data, error } = await supabase.functions.invoke('scan-receipt', { body: { imageBase64, mimeType } });
  if (error) {
    let code = '';
    try {
      const body = await (error as { context?: Response }).context?.json();
      code = typeof body?.error === 'string' ? body.error : '';
    } catch {
      /* body bukan JSON */
    }
    return { ok: false, message: MESSAGES[code] ?? 'Scan gagal. Isi manual aja.' };
  }
  const r = data as ScanResult | null;
  if (!r || !Array.isArray(r.items)) return { ok: false, message: 'Struknya nggak kebaca. Isi manual aja.' };
  return { ok: true, receipt: r };
}
