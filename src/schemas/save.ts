import { z } from 'zod';

export const CURRENT_SAVE_SCHEMA_VERSION = 1;

export const PlayerRecordsSchema = z.object({
  topSpeedKmh: z.number().min(0).default(0),
  bestDriftScore: z.number().int().min(0).default(0),
  longestJumpMeters: z.number().min(0).default(0),
  bestComboScore: z.number().int().min(0).default(0),
  longestChaseSeconds: z.number().min(0).default(0),
  propsSmashed: z.number().int().min(0).default(0),
});

export const KeyBindingSchema = z.object({
  code: z.number().int().min(1).max(255),
  label: z.string().min(1).max(12),
  chars: z.string().min(1).max(4).optional(),
});

export const SettingsSchema = z.object({
  muted: z.boolean().default(false),
  sfxVolume: z.number().min(0).max(1).default(0.7),
  radioVolume: z.number().min(0).max(1).default(0.6),
  reducedMotion: z.boolean().default(false),
  onFootControlMode: z.enum(['tank', 'screen']).default('tank'),
  /** Set once the one-time "back to classic tank controls" migration has run (see settingsMigration.ts). */
  controlSchemeReviewed: z.boolean().default(false),
  showDebug: z.boolean().default(false),
  /** Keys changed in Settings; actions not listed keep their defaults (see core/keyBindings.ts). */
  keyBindings: z.record(z.string(), z.array(KeyBindingSchema)).optional(),
});

/** Lifetime counters that feed the Standards Track rank (all optional for old saves). */
export const ProgressStatsSchema = z.object({
  sideJobsDone: z.number().int().min(0).default(0),
  lifetimeChaos: z.number().int().min(0).default(0),
});

/** Best result ever achieved on a published draft; drives the Errata (Reported / Verified) status. */
export const MissionMedalSchema = z.object({
  should: z.boolean().default(false),
  may: z.boolean().default(false),
});

export const SaveDataSchema = z.object({
  schemaVersion: z.literal(CURRENT_SAVE_SCHEMA_VERSION),
  money: z.number().int().min(0).default(150),
  discoveredRfcs: z.array(z.number().int().positive()).default([]),
  achievements: z.array(z.string().min(1)).default([]),
  completedMissions: z.array(z.string().min(1)).default([]),
  /** Dispatcher hint ids already shown once (onboarding never repeats itself). */
  seenHints: z.array(z.string().min(1)).default([]),
  progress: ProgressStatsSchema.default({}),
  /** missionId -> best SHOULD/MAY result ever achieved */
  medals: z.record(z.string(), MissionMedalSchema).default({}),
  /** vehicleId -> purchased upgrade ids (TLS Armor, Jumbo Frames, BBR Engine) */
  upgrades: z.record(z.string(), z.array(z.string().min(1))).default({}),
  records: PlayerRecordsSchema.default({}),
  settings: SettingsSchema.default({}),
});

export type PlayerRecords = z.infer<typeof PlayerRecordsSchema>;
export type GameSettings = z.infer<typeof SettingsSchema>;
export type SaveData = z.infer<typeof SaveDataSchema>;

export function createDefaultSaveData(): SaveData {
  return SaveDataSchema.parse({
    schemaVersion: CURRENT_SAVE_SCHEMA_VERSION,
  });
}
