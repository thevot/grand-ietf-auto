import rawAchievements from '../../content/achievements.json';
import rawDialogues from '../../content/dialogues.json';
import rawMissions from '../../content/missions.json';
import rawRfcs from '../../content/rfcs.json';
import rawVehicles from '../../content/vehicles.json';
import { AchievementListSchema, type AchievementSpec } from '../schemas/achievement';
import { DialoguesSchema, type DialoguesData } from '../schemas/dialogue';
import { MissionListSchema, type MissionSpec } from '../schemas/mission';
import { RfcEntrySchema, type RfcEntry } from '../schemas/rfc';
import { VehicleListSchema, type VehicleSpec } from '../schemas/vehicle';
import { z } from 'zod';

const RfcListSchema = z.array(RfcEntrySchema).min(1);

let cachedVehicles: readonly VehicleSpec[] | null = null;
let cachedDialogues: DialoguesData | null = null;
let cachedRfcs: readonly RfcEntry[] | null = null;
let cachedAchievements: readonly AchievementSpec[] | null = null;
let cachedMissions: readonly MissionSpec[] | null = null;

export function loadVehicleSpecs(): readonly VehicleSpec[] {
  if (cachedVehicles) return cachedVehicles;
  cachedVehicles = Object.freeze(VehicleListSchema.parse(rawVehicles));
  return cachedVehicles;
}

export function getVehicleSpecById(id: string): VehicleSpec {
  const found = loadVehicleSpecs().find((spec) => spec.id === id);
  if (!found) throw new Error(`Unknown vehicle spec id: "${id}"`);
  return found;
}

export function loadDialogues(): DialoguesData {
  if (cachedDialogues) return cachedDialogues;
  cachedDialogues = DialoguesSchema.parse(rawDialogues);
  return cachedDialogues;
}

export function loadRfcEntries(): readonly RfcEntry[] {
  if (cachedRfcs) return cachedRfcs;
  cachedRfcs = Object.freeze(RfcListSchema.parse(rawRfcs));
  return cachedRfcs;
}

export function loadAchievements(): readonly AchievementSpec[] {
  if (cachedAchievements) return cachedAchievements;
  cachedAchievements = Object.freeze(AchievementListSchema.parse(rawAchievements));
  return cachedAchievements;
}

export function loadMissions(): readonly MissionSpec[] {
  if (cachedMissions) return cachedMissions;
  cachedMissions = Object.freeze(MissionListSchema.parse(rawMissions));
  return cachedMissions;
}
