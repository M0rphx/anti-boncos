import { checkInvariants } from '../domain/invariants';
import { appStateSchema } from '../domain/schema';
import { fail, type AppState, type ServiceResult } from '../domain/types';
import type { Repository } from '../storage/repository';

/**
 * Satu-satunya gerbang tulis: jalankan service, cek skema + invarian,
 * lalu simpan sekali. Gagal di mana pun = tidak ada yang berubah.
 */
export function apply_operation<T>(
  repo: Repository,
  current: AppState,
  operation: (state: AppState) => ServiceResult<T>,
): ServiceResult<T> {
  const result = operation(current);
  if (!result.ok) return result;
  const next: AppState = { ...result.state, revision: current.revision + 1 };
  if (!appStateSchema.safeParse(next).success) return fail('invalid_data', 'Data tidak valid, perubahan dibatalkan.');
  const broken = checkInvariants(next);
  if (broken.length > 0) return fail('invariant', `Perubahan dibatalkan: ${broken[0]}.`);
  const saved = repo.save(next, current.revision);
  if (!saved.ok) return saved;
  return { ...result, state: next };
}
