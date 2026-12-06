import type { SupabaseClient } from '@supabase/supabase-js';
import type { CloudApi, CloudResult } from './types';

const TABLE = 'user_states';

interface DbError {
  message?: string;
  code?: string;
  status?: number;
}

function failure(error: DbError): CloudResult<never> {
  const message = error.message ?? '';
  if (error.status === 0 || /failed to fetch|network|load failed|fetch failed/i.test(message)) {
    return { ok: false, kind: 'network', message: 'Tidak ada koneksi ke cloud. Data aman di browser ini dan dikirim saat online.' };
  }
  if (error.status === 401 || error.status === 403 || error.code === '42501' || error.code === 'PGRST301') {
    return { ok: false, kind: 'denied', message: 'Sesi login habis atau ditolak server. Masuk lagi.' };
  }
  return { ok: false, kind: 'error', message: 'Sync gagal. Coba lagi sebentar.' };
}

/** Semua query difilter user_id juga di klien; yang menjaga isolasi tetap RLS di server. */
export function createCloudApi(client: SupabaseClient, userId: string): CloudApi {
  const guard = async <T>(run: () => PromiseLike<CloudResult<T>>): Promise<CloudResult<T>> => {
    try {
      return await run();
    } catch (error) {
      return failure({ message: error instanceof Error ? error.message : String(error) });
    }
  };

  return {
    fetch: () =>
      guard(async () => {
        const { data, error } = await client.from(TABLE).select('revision,state').eq('user_id', userId).maybeSingle();
        if (error) return failure(error);
        return { ok: true, value: data ? { revision: data.revision as number, state: data.state as unknown } : null };
      }),
    insert: (state) =>
      guard(async () => {
        const { error } = await client.from(TABLE).insert({ user_id: userId, revision: state.revision, state });
        if (!error) return { ok: true, value: 'ok' as const };
        return error.code === '23505' ? { ok: true, value: 'conflict' as const } : failure(error);
      }),
    update: (state, expected) =>
      guard(async () => {
        const { data, error } = await client
          .from(TABLE)
          .update({ revision: state.revision, state })
          .eq('user_id', userId)
          .eq('revision', expected)
          .select('revision');
        if (error) return failure(error);
        return { ok: true, value: data.length === 1 ? ('ok' as const) : ('conflict' as const) };
      }),
  };
}
