import type { SaveData } from '../schemas/save';

/**
 * One-time settings migration.
 *
 * Players asked for classic GTA 1 "tank" controls on foot (Left/Right rotate, Up/Down walk along the
 * facing direction), the same way cars are driven. The SCREEN-RELATIVE option is an accessibility
 * alternative, and in some saves it was left switched on by testing. The first time this migration
 * runs it puts the controls back to TANK, then remembers it ran so a player who later chooses
 * SCREEN-RELATIVE on purpose is never overridden again.
 *
 * Pure: returns a new object when something changes, otherwise the very same reference.
 */
export function migrateControlScheme(data: SaveData): { data: SaveData; changed: boolean } {
  if (data.settings.controlSchemeReviewed) return { data, changed: false };
  return {
    data: {
      ...data,
      settings: {
        ...data.settings,
        onFootControlMode: 'tank',
        controlSchemeReviewed: true,
      },
    },
    changed: true,
  };
}
