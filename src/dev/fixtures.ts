import { loadMissions } from '../core/ContentLoader';
import { GAME_CONFIG } from '../core/Config';
import { SaveDataSchema, type SaveData } from '../schemas/save';

/**
 * Developer-only save fixtures used to verify late-game content without replaying the whole campaign.
 *
 *   http://localhost:5173/?fixture=campaign-6
 *
 * They only run in the Vite dev server (`import.meta.env.DEV`). In a production build that flag is a
 * compile-time `false`, so this code is removed from the bundle and players never see it.
 */
export type FixtureName = 'fresh' | 'campaign-6' | 'campaign-all' | 'rich';

export const FIXTURE_NAMES: readonly FixtureName[] = ['fresh', 'campaign-6', 'campaign-all', 'rich'];

export function isFixtureName(value: string | null): value is FixtureName {
  return value !== null && (FIXTURE_NAMES as readonly string[]).includes(value);
}

/**
 * Pure: returns the save a fixture describes (starting from `base`), or null for `fresh`
 * (meaning "wipe the save"). Always returns data that passes the real save schema.
 */
export function buildFixtureSave(name: FixtureName, base: SaveData): SaveData | null {
  if (name === 'fresh') return null;

  const catalog = loadMissions();
  const mains = catalog.filter((m) => m.category === 'main').map((m) => m.id);
  const sides = catalog.filter((m) => m.category === 'side').map((m) => m.id);

  const next: SaveData = structuredClone(base);
  const publish = (ids: readonly string[]): void => {
    for (const id of ids) {
      if (!next.completedMissions.includes(id)) next.completedMissions.push(id);
    }
  };

  if (name === 'campaign-6') {
    publish(mains.slice(0, 6));
    next.money = Math.max(next.money, 3000);
  } else if (name === 'campaign-all') {
    publish([...mains, ...sides]);
    next.money = Math.max(next.money, 20000);
  } else {
    next.money = Math.max(next.money, 20000);
  }

  return SaveDataSchema.parse(next);
}

/** Applies `?fixture=<name>` from the page URL to localStorage. Dev server only. Returns what it did. */
export function applyDevFixtureFromUrl(): FixtureName | null {
  if (!import.meta.env.DEV || typeof window === 'undefined') return null;

  const requested = new URLSearchParams(window.location.search).get('fixture');
  if (!isFixtureName(requested)) return null;

  const key = GAME_CONFIG.SAVE_STORAGE_KEY;
  try {
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? SaveDataSchema.safeParse(JSON.parse(raw)) : null;
    const base = parsed?.success ? parsed.data : SaveDataSchema.parse({ schemaVersion: 1 });
    const result = buildFixtureSave(requested, base);
    if (result === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(result));
    console.info(`[dev] applied save fixture "${requested}"`);
    return requested;
  } catch (err) {
    console.warn('[dev] could not apply save fixture', err);
    return null;
  }
}
