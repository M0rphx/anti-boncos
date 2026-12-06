export const CURRENT_SCHEMA = 1;

export function migrate(raw: unknown): unknown {
  const version = (raw as { schema_version?: unknown } | null)?.schema_version;
  if (version !== CURRENT_SCHEMA) throw new Error(`Versi data tidak didukung: ${String(version)}`);
  return raw;
}
