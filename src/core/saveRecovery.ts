import { z } from 'zod';
import {
  CURRENT_SAVE_SCHEMA_VERSION,
  SaveDataSchema,
  createDefaultSaveData,
  type SaveData,
} from '../schemas/save';

/** What was wrong with a stored save. */
export type SaveProblem =
  | { kind: 'unreadable' }
  | { kind: 'repaired'; fields: readonly string[] }
  | { kind: 'newer'; version: number };

export type SaveMigration = (data: Record<string, unknown>) => Record<string, unknown>;

/**
 * Changes to the save layout, keyed by the version they start from. Add one (and raise
 * CURRENT_SAVE_SCHEMA_VERSION) only for a change that field defaults cannot absorb.
 */
export const SAVE_MIGRATIONS: Readonly<Record<number, SaveMigration>> = {};

export interface SaveReadResult {
  data: SaveData;
  /** Null when the stored save was used exactly as it was. */
  problem: SaveProblem | null;
}

/** Reads stored text, keeping every value that is still usable. Never throws. */
export function readSave(
  raw: string,
  migrations: Readonly<Record<number, SaveMigration>> = SAVE_MIGRATIONS,
): SaveReadResult {
  const unreadable: SaveReadResult = {
    data: createDefaultSaveData(),
    problem: { kind: 'unreadable' },
  };

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return unreadable;
  }
  if (!isPlainObject(parsed)) return unreadable;

  let candidate = parsed;
  const version = typeof candidate.schemaVersion === 'number' ? candidate.schemaVersion : null;
  if (version !== null) {
    for (let from = version; from < CURRENT_SAVE_SCHEMA_VERSION; from += 1) {
      candidate = migrations[from]?.(candidate) ?? candidate;
    }
  }

  const lost: string[] = version === null ? ['schemaVersion'] : [];
  const salvaged = salvage(
    SaveDataSchema,
    { ...candidate, schemaVersion: CURRENT_SAVE_SCHEMA_VERSION },
    '',
    lost,
  );
  const checked = SaveDataSchema.safeParse(salvaged);
  if (!checked.success) return unreadable;

  let problem: SaveProblem | null = null;
  if (version !== null && version > CURRENT_SAVE_SCHEMA_VERSION) {
    problem = { kind: 'newer', version };
  } else if (lost.length > 0) {
    problem = { kind: 'repaired', fields: lost };
  }
  return { data: checked.data, problem };
}

/** Player-facing wording for the title screen. */
export function describeSaveProblem(problem: SaveProblem, backedUp: boolean): string {
  if (!backedUp) {
    return 'Your saved game is damaged and could not be copied aside. It was left untouched, so this session will not be saved.';
  }
  switch (problem.kind) {
    case 'unreadable':
      return 'Your saved game could not be read, so this is a fresh start. A backup copy of it was kept in this browser.';
    case 'newer':
      return 'Your saved game comes from a newer version. What this version understands was loaded, and a backup copy was kept.';
    case 'repaired':
      return 'Part of your saved game was damaged and has been reset. The rest was kept, along with a backup copy of the original.';
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Walks the schema alongside the data: keeps what validates, drops only the list items and map
 * entries that do not, and leaves single bad values undefined so their default applies.
 */
function salvage(schema: z.ZodTypeAny, input: unknown, path: string, lost: string[]): unknown {
  const whole = schema.safeParse(input);
  if (whole.success) return whole.data;

  const inner: z.ZodTypeAny =
    schema instanceof z.ZodDefault
      ? (schema.removeDefault() as z.ZodTypeAny)
      : schema instanceof z.ZodOptional
        ? (schema.unwrap() as z.ZodTypeAny)
        : schema;

  if (inner instanceof z.ZodObject && isPlainObject(input)) {
    const shape = inner.shape as Record<string, z.ZodTypeAny>;
    return Object.fromEntries(
      Object.entries(shape).map(([key, child]) => [
        key,
        salvage(child, input[key], path ? `${path}.${key}` : key, lost),
      ]),
    );
  }

  if (inner instanceof z.ZodArray && Array.isArray(input)) {
    const element = inner.element as z.ZodTypeAny;
    return input.filter((item, index) => {
      const ok = element.safeParse(item).success;
      if (!ok) lost.push(`${path}[${index}]`);
      return ok;
    });
  }

  if (inner instanceof z.ZodRecord && isPlainObject(input)) {
    const valueSchema = inner.valueSchema as z.ZodTypeAny;
    const kept: [string, unknown][] = [];
    for (const [key, value] of Object.entries(input)) {
      const result = salvage(valueSchema, value, `${path}.${key}`, lost);
      if (result !== undefined) kept.push([key, result]);
    }
    return Object.fromEntries(kept);
  }

  lost.push(path);
  return undefined;
}
