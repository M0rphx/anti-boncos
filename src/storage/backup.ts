import { checkInvariants } from '../domain/invariants';
import { appStateSchema } from '../domain/schema';
import { fail, type AppState, type Failure } from '../domain/types';
import { migrate } from './migrations';

export const MAX_IMPORT_CHARS = 5_000_000;

export const export_data = (state: AppState): string => JSON.stringify(state, null, 2);

export const backup_filename = (now: string): string => `anti-boncos-backup-${now.slice(0, 10)}-${now.slice(11, 16).replace(':', '')}.json`;

/** Dipakai untuk load dan import: parse, migrasi, skema, invarian. */
export function parse_state(json: string): { ok: true; state: AppState } | Failure {
  if (json.length > MAX_IMPORT_CHARS) return fail('too_large', 'File terlalu besar.');
  try {
    const parsed = appStateSchema.safeParse(migrate(JSON.parse(json)));
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return fail('invalid_data', `Format data tidak valid (${issue?.path.join('.') ?? '?'}).`);
    }
    const broken = checkInvariants(parsed.data);
    if (broken.length > 0) return fail('invalid_data', `Data tidak konsisten: ${broken[0]}.`);
    return { ok: true, state: parsed.data };
  } catch (error) {
    return fail('invalid_data', error instanceof Error && error.message.startsWith('Versi') ? error.message : 'File bukan JSON yang valid.');
  }
}
