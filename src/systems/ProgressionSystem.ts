import { loadMissions } from '../core/ContentLoader';
import type { EventBus } from '../core/EventBus';
import type { SaveSystem } from '../core/SaveSystem';
import type { SaveData } from '../schemas/save';
import type { VehicleSpec } from '../schemas/vehicle';
import type { EconomySystem } from './EconomySystem';

type MissionSpec = ReturnType<typeof loadMissions>[number];

// ---------------------------------------------------------------------------
// Standards Track ranks (a parody of RFC maturity levels, see RFC 2026 / RFC 6410)
// ---------------------------------------------------------------------------

export interface RankSpec {
  name: string;
  minPoints: number;
}

export const RANKS: readonly RankSpec[] = [
  { name: 'INDIVIDUAL DRAFT', minPoints: 0 },
  { name: 'WG DRAFT', minPoints: 150 },
  { name: 'PROPOSED STANDARD', minPoints: 400 },
  { name: 'INTERNET STANDARD', minPoints: 800 },
];

export const POINTS_PER_MAIN_MISSION = 100;
export const POINTS_PER_SIDE_JOB = 25;
export const CHAOS_PER_STANDARDS_POINT = 200;

/**
 * Standards points = published main drafts + completed side jobs + a little chaos.
 * Works from the save alone so older saves are credited automatically.
 */
export function computeStandardsPoints(
  data: SaveData,
  catalog: readonly MissionSpec[],
): number {
  const done = new Set(data.completedMissions);
  const mains = catalog.filter((m) => m.category === 'main' && done.has(m.id)).length;
  const distinctSides = catalog.filter((m) => m.category === 'side' && done.has(m.id)).length;
  const sides = Math.max(data.progress.sideJobsDone, distinctSides);
  const chaos = Math.floor(data.progress.lifetimeChaos / CHAOS_PER_STANDARDS_POINT);
  return mains * POINTS_PER_MAIN_MISSION + sides * POINTS_PER_SIDE_JOB + chaos;
}

export function rankIndexForPoints(points: number): number {
  let idx = 0;
  RANKS.forEach((r, i) => {
    if (points >= r.minPoints) idx = i;
  });
  return idx;
}

// ---------------------------------------------------------------------------
// 503 Garage tuning upgrades
// ---------------------------------------------------------------------------

export interface UpgradeSpec {
  id: string;
  name: string;
  description: string;
  baseCost: number;
  /** Minimum rank index required to buy it. */
  requiredRank: number;
}

export const UPGRADES: readonly UpgradeSpec[] = [
  {
    id: 'tls-armor',
    name: 'TLS ARMOR',
    description: 'Encrypted plating: +35% chassis integrity.',
    baseCost: 400,
    requiredRank: 0,
  },
  {
    id: 'jumbo-frames',
    name: 'JUMBO FRAMES',
    description: 'MTU 9000 tyres: noticeably more grip in corners.',
    baseCost: 450,
    requiredRank: 1,
  },
  {
    id: 'bbr-engine',
    name: 'BBR ENGINE',
    description: 'Congestion-aware tuning: +8% top speed and +12% acceleration.',
    baseCost: 700,
    requiredRank: 2,
  },
];

/** Cheap buggies are cheaper to tune, supercars are not. */
const VEHICLE_PRICE_MULTIPLIER: Record<string, number> = {
  'udp-buggy': 0.9,
  'tcp-classic': 1,
  'packet-van': 1.2,
  'quic-gt': 1.5,
};

export function upgradePrice(vehicleId: string, upgrade: UpgradeSpec): number {
  const mult = VEHICLE_PRICE_MULTIPLIER[vehicleId] ?? 1;
  return Math.round((upgrade.baseCost * mult) / 10) * 10;
}

/** Returns a NEW spec with the owned upgrades applied; the base catalog spec is never mutated. */
export function applyUpgrades(spec: VehicleSpec, upgradeIds: readonly string[]): VehicleSpec {
  let next: VehicleSpec = { ...spec };
  if (upgradeIds.includes('tls-armor')) {
    next = { ...next, maxIntegrity: Math.round(spec.maxIntegrity * 1.35) };
  }
  if (upgradeIds.includes('jumbo-frames')) {
    // normalGrip is the lateral velocity kept per tick, so LOWER means grippier
    next = { ...next, normalGrip: Math.max(0.55, Math.round((spec.normalGrip - 0.05) * 1000) / 1000) };
  }
  if (upgradeIds.includes('bbr-engine')) {
    next = {
      ...next,
      maxSpeed: Math.round(spec.maxSpeed * 1.08 * 1000) / 1000,
      acceleration: Math.round(spec.acceleration * 1.12 * 1000) / 1000,
    };
  }
  return next;
}

export type ErratumStatus = 'none' | 'reported' | 'verified';

export interface MissionMedal {
  should: boolean;
  may: boolean;
}

export type BuyUpgradeResult =
  | { ok: true; cost: number }
  | { ok: false; reason: 'unknown' | 'owned' | 'rank' | 'funds' };

/**
 * Standards Track progression: rank, Errata (Reported/Verified) and garage upgrades.
 * Pure TypeScript, driven by EventBus events and the save file.
 */
export class ProgressionSystem {
  private readonly bus: EventBus;
  private readonly save: SaveSystem;
  private readonly economy: EconomySystem;
  private readonly catalog: readonly MissionSpec[];
  private readonly unsubs: (() => void)[] = [];
  private lastRankIndex: number;

  constructor(bus: EventBus, save: SaveSystem, economy: EconomySystem) {
    this.bus = bus;
    this.save = save;
    this.economy = economy;
    this.catalog = loadMissions();
    this.lastRankIndex = this.getRankIndex();

    this.unsubs.push(
      bus.on('mission:completed', ({ missionId, title, shouldRespected, mayCompleted }) => {
        this.recordCompletion(missionId, title, shouldRespected, mayCompleted);
      }),
      bus.on('chaos:banked', ({ totalPoints }) => {
        this.save.update((draft) => {
          draft.progress.lifetimeChaos += Math.max(0, Math.round(totalPoints));
          return draft;
        });
        this.checkRankUp();
      }),
      bus.on('world:reset', () => {
        // After a save reset (or going home) re-sync so future rank-ups are announced correctly
        this.lastRankIndex = this.getRankIndex();
      }),
    );
  }

  // ----- Rank ---------------------------------------------------------------

  getStandardsPoints(): number {
    return computeStandardsPoints(this.save.getData(), this.catalog);
  }

  getRankIndex(): number {
    return rankIndexForPoints(this.getStandardsPoints());
  }

  getRank(): RankSpec {
    return RANKS[this.getRankIndex()] ?? RANKS[0]!;
  }

  getRankLabel(): string {
    const points = this.getStandardsPoints();
    const idx = rankIndexForPoints(points);
    const next = RANKS[idx + 1];
    const name = RANKS[idx]?.name ?? RANKS[0]!.name;
    return next ? `${name} · ${points}/${next.minPoints} SP` : `${name} · MAX`;
  }

  private checkRankUp(): void {
    const idx = this.getRankIndex();
    if (idx > this.lastRankIndex) {
      this.lastRankIndex = idx;
      const rank = RANKS[idx]!;
      this.bus.emit('progress:rank', { rankIndex: idx, rankName: rank.name });
      this.bus.emit('toast:show', {
        message: `🎖 RANK UP: ${rank.name} — new garage upgrades may be available!`,
      });
    } else {
      this.lastRankIndex = idx;
    }
  }

  // ----- Errata / medals ------------------------------------------------------

  getMedal(missionId: string): MissionMedal | null {
    return this.save.getData().medals[missionId] ?? null;
  }

  getErratumStatus(missionId: string): ErratumStatus {
    const medal = this.getMedal(missionId);
    if (!medal) return 'none';
    return medal.should && medal.may ? 'verified' : 'reported';
  }

  private recordCompletion(
    missionId: string,
    title: string,
    shouldRespected: boolean,
    mayCompleted: boolean,
  ): void {
    const spec = this.catalog.find((m) => m.id === missionId);
    // Procedurally generated courier jobs are not catalog drafts: no medals, no side-job count
    if (!spec) return;
    const previous = this.getMedal(missionId) ?? { should: false, may: false };
    const wasVerified = previous.should && previous.may;
    const next: MissionMedal = {
      should: previous.should || shouldRespected,
      may: previous.may || mayCompleted,
    };

    this.save.update((draft) => {
      draft.medals[missionId] = next;
      if (spec?.category === 'side') draft.progress.sideJobsDone += 1;
      return draft;
    });

    if (!wasVerified && next.should && next.may) {
      const bonus = Math.round(spec.reward * 0.25);
      this.bus.emit('progress:verified', { missionId, title, bonus });
      this.bus.emit('toast:show', {
        message: `⚑ ERRATUM VERIFIED: ${title.toUpperCase()} (+$${bonus} bonus)`,
      });
    }
    this.checkRankUp();
  }

  // ----- Upgrades ---------------------------------------------------------------

  getOwnedUpgrades(vehicleId: string): readonly string[] {
    return this.save.getData().upgrades[vehicleId] ?? [];
  }

  buyUpgrade(vehicleId: string, upgradeId: string): BuyUpgradeResult {
    const upgrade = UPGRADES.find((u) => u.id === upgradeId);
    if (!upgrade) return { ok: false, reason: 'unknown' };
    if (this.getOwnedUpgrades(vehicleId).includes(upgradeId)) return { ok: false, reason: 'owned' };
    if (this.getRankIndex() < upgrade.requiredRank) return { ok: false, reason: 'rank' };

    const cost = upgradePrice(vehicleId, upgrade);
    if (!this.economy.spendMoney(cost, `Garage Upgrade: ${upgrade.name}`)) {
      return { ok: false, reason: 'funds' };
    }

    this.save.update((draft) => {
      const owned = draft.upgrades[vehicleId] ?? [];
      draft.upgrades[vehicleId] = [...owned, upgradeId];
      return draft;
    });
    this.bus.emit('upgrade:purchased', { vehicleId, upgradeId, cost });
    this.bus.emit('toast:show', { message: `🔧 INSTALLED ${upgrade.name} (-$${cost})` });
    return { ok: true, cost };
  }

  destroy(): void {
    for (const off of this.unsubs) off();
    this.unsubs.length = 0;
  }
}
