import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? '';
const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? '';

/** Hanya HTTPS (atau localhost untuk Supabase lokal). */
const validUrl = /^https:\/\/[^/\s]+$/.test(url) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(url);

/**
 * Kunci anon memang publik; keamanan data dijaga RLS (supabase/schema.sql).
 * Env kosong atau salah = null = app jalan lokal murni seperti sebelumnya.
 */
export const supabase: SupabaseClient | null =
  validUrl && anonKey
    ? createClient(url, anonKey, { auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } })
    : null;

export const cloudConfigured = supabase !== null;
