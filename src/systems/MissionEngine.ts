import { loadMissions } from '../core/ContentLoader';
import type { EventBus } from '../core/EventBus';
import type { SaveSystem } from '../core/SaveSystem';
import type {
  MissionObjective,
  MissionSpec,
  MissionWaypoint,
  MissionZone,
} from '../schemas/mission';

export type ObjectiveStatus = 'pending' | 'completed' | 'violated';

export interface ActiveObjectiveState {
  spec: MissionObjective;
  status: ObjectiveStatus;
}

export interface ActiveMissionSnapshot {
  spec: MissionSpec;
  objectives: readonly ActiveObjectiveState[];
  activeWaypoint: { objectiveId: string; waypoint: MissionWaypoint } | null;
  damageAccumulated: number;
  /** True for procedurally generated jobs (Packet Courier) that are never saved as published drafts. */
  adhoc: boolean;
}

/** Per-frame readout for the HUD (countdown, hum progress, elapsed time). */
export interface MissionLiveStatus {
  /** Seconds left on the tightest running countdown, or null when no time limit applies. */
  timeLeftSeconds: number | null;
  /** 0..1 progress of the hum objective currently in progress, or null. */
  humRatio: number | null;
  elapsedSeconds: number;
}

export interface MissionStartContext {
  currentVehicleId?: string | null;
  currentDistrictId?: string | null;
  /** Where the player stands when the draft starts ("return_to_start" brings them back here). */
  startX?: number;
  startY?: number;
}

/** Objective types that begin satisfied and can only be violated (or fail the draft for MUST). */
const CONSTRAINT_TYPES: readonly MissionObjective['type'][] = [
  'avoid_damage',
  'avoid_wanted',
  'time_limit',
  'speed_cap',
  'avoid_zone',
];

/** Rectangles of every "avoid_zone" objective of the running draft (used by GPS routing and map drawing). */
export function activeAvoidZones(mission: ActiveMissionSnapshot | null): readonly MissionZone[] {
  if (!mission) return [];
  const zones: MissionZone[] = [];
  for (const obj of mission.objectives) {
    if (obj.spec.type === 'avoid_zone' && obj.spec.zone) zones.push(obj.spec.zone);
  }
  return zones;
}

function insideZone(px: number, py: number, z: MissionZone): boolean {
  return px >= z.x && px <= z.x + z.w && py >= z.y && py <= z.y + z.h;
}

/**
 * Pure TypeScript BCP 14 Mission Engine (GDD §15–17, §28–29).
 * Completely decoupled from Phaser: listens solely to EventBus events.
 *
 * - MUST: Mandatory. All MUST objectives must complete to finish the mission.
 *         Getting busted by Network Enforcement fails the active mission cleanly.
 * - SHOULD: Recommended. Starts satisfied for constraint types (avoid_damage / avoid_wanted)
 *           or completes on threshold (reach_speed). Violating a SHOULD deducts 30% bonus
 *           without failing the mission!
 * - MAY: Optional. Completing any MAY objective awards +$100 bonus & MAY Means MAY trophy!
 */
export class MissionEngine {
  private static readonly SPEED_CAP_GRACE_MS = 3000;
  private readonly bus: EventBus;
  private readonly save: SaveSystem;
  private readonly catalog: readonly MissionSpec[];
  private activeSpec: MissionSpec | null = null;
  private objectiveStates: ActiveObjectiveState[] = [];
  private damageAccumulated = 0;
  private elapsedMs = 0;
  private humMs = 0;
  private activeIsAdhoc = false;
  private startPoint: { x: number; y: number } | null = null;
  private readonly dynamicWaypoints = new Map<string, MissionWaypoint>();
  private lastFailedMissionId: string | null = null;
  private sideOfferIndex = 0;
  private readonly unsubs: (() => void)[] = [];

  constructor(bus: EventBus, save: SaveSystem) {
    this.bus = bus;
    this.save = save;
    this.catalog = loadMissions();

    this.unsubs.push(
      bus.on('mission:waypoint_reached', ({ objectiveId }) => {
        this.markObjectiveCompleted(objectiveId);
      }),
      bus.on('spot:interacted', ({ kind }) => {
        if (!this.activeSpec) return;
        for (const obj of this.objectiveStates) {
          if (obj.status === 'pending' && obj.spec.type === 'interact_spot' && obj.spec.target === kind) {
            if (this.canCompleteObjectiveNow(obj)) {
              obj.status = 'completed';
              this.onStateChanged();
              return;
            }
          }
        }
      }),
      bus.on('zone:entered', ({ districtId }) => {
        if (!this.activeSpec) return;
        let changed = false;
        for (const obj of this.objectiveStates) {
          if (obj.status === 'pending' && obj.spec.type === 'visit_district' && obj.spec.target === districtId) {
            obj.status = 'completed';
            changed = true;
          }
        }
        if (changed) this.onStateChanged();
      }),
      bus.on('vehicle:entered', ({ vehicleId }) => {
        if (!this.activeSpec) return;
        this.evaluateVehicleObjective(vehicleId);
      }),
      bus.on('vehicle:damaged', ({ amount }) => {
        if (!this.activeSpec) return;
        this.damageAccumulated += amount;
        let changed = false;
        for (const obj of this.objectiveStates) {
          if (obj.spec.type === 'avoid_damage' && obj.status !== 'violated') {
            const limit = obj.spec.threshold ?? 35;
            if (this.damageAccumulated > limit) {
              obj.status = 'violated';
              changed = true;
              this.bus.emit('toast:show', {
                message: `SHOULD VIOLATED: ${obj.spec.label} (Mission continues!)`,
              });
            }
          }
        }
        if (changed) this.onStateChanged();
      }),
      bus.on('wanted:changed', ({ stars }) => {
        if (!this.activeSpec || stars <= 0) return;
        let changed = false;
        for (const obj of this.objectiveStates) {
          if (obj.spec.type === 'avoid_wanted' && obj.status !== 'violated') {
            obj.status = 'violated';
            changed = true;
            this.bus.emit('toast:show', {
              message: `SHOULD VIOLATED: ${obj.spec.label} (Mission continues!)`,
            });
          }
        }
        if (changed) this.onStateChanged();
      }),
      bus.on('speed:milestone', ({ speedKmh }) => {
        this.checkSpeed(speedKmh);
      }),
      bus.on('drift:ended', () => {
        this.completeMatchingType('complete_drift');
      }),
      bus.on('stunt:jumped', () => {
        this.completeMatchingType('stunt_jump');
      }),
      bus.on('pigeon:spotted', ({ isCourier }) => {
        if (isCourier) {
          this.completeMatchingType('spot_courier_pigeon');
        }
      }),
      bus.on('npc:talked', () => {
        this.completeMatchingType('talk_npc');
      }),
      bus.on('wanted:busted', () => {
        if (this.activeSpec) {
          this.failActiveMission('Connection terminated by Network Enforcement (MUST failed)');
        }
      }),
    );
  }

  getCatalog(): readonly MissionSpec[] {
    return this.catalog;
  }

  getMainMissions(): readonly MissionSpec[] {
    return this.catalog.filter((m) => m.category === 'main');
  }

  /**
   * Index (in catalog order) of the furthest main mission the player has published, or -1.
   * Using the furthest one (instead of requiring a perfect chain) keeps older, non-sequential saves valid.
   */
  private highestCompletedMainIndex(): number {
    const done = this.save.getData().completedMissions;
    let highest = -1;
    this.getMainMissions().forEach((m, idx) => {
      if (done.includes(m.id)) highest = idx;
    });
    return highest;
  }

  /**
   * Campaign gating: main drafts unlock one after the other, and the repeatable side jobs
   * open once MISSION 002 has been published. Already published drafts always stay open.
   */
  isUnlocked(missionId: string): boolean {
    const spec = this.catalog.find((m) => m.id === missionId);
    if (!spec) return false;
    if (this.isCompleted(missionId)) return true;
    const highest = this.highestCompletedMainIndex();
    if (spec.category === 'side') return highest >= 1;
    const idx = this.getMainMissions().findIndex((m) => m.id === missionId);
    return idx <= highest + 1;
  }

  /** Short explanation shown on a locked draft, or null when it is unlocked. */
  getLockHint(missionId: string): string | null {
    if (this.isUnlocked(missionId)) return null;
    const spec = this.catalog.find((m) => m.id === missionId);
    if (!spec) return null;
    if (spec.category === 'side') return 'Publish MISSION 002 to unlock side jobs.';
    const mains = this.getMainMissions();
    const idx = mains.findIndex((m) => m.id === missionId);
    const prev = mains[idx - 1];
    return prev ? `Publish ${prev.code} first.` : null;
  }

  /**
   * Draft a ringing phone should offer: the next unlocked main mission, or a rotating side job.
   * `preferSide` lets some phones favour side jobs once they are unlocked.
   */
  getNextOffer(preferSide = false): MissionSpec | null {
    const main =
      this.getMainMissions().find((m) => !this.isCompleted(m.id) && this.isUnlocked(m.id)) ?? null;
    const sides = this.catalog.filter((m) => m.category === 'side' && this.isUnlocked(m.id));
    const side = sides.length > 0 ? (sides[this.sideOfferIndex % sides.length] ?? null) : null;
    if (preferSide && side) return side;
    return main ?? side;
  }

  /** Starts a draft only when the campaign has unlocked it (used by every player-facing entry point). */
  tryStartMission(missionId: string, context?: MissionStartContext): boolean {
    if (!this.isUnlocked(missionId)) {
      this.bus.emit('toast:show', {
        message: `🔒 DRAFT IN REVIEW — ${this.getLockHint(missionId) ?? 'Not available yet.'}`,
      });
      return false;
    }
    return this.startMission(missionId, context);
  }

  getCompletedMissionIds(): readonly string[] {
    return this.save.getData().completedMissions;
  }

  isCompleted(missionId: string): boolean {
    return this.save.getData().completedMissions.includes(missionId);
  }

  /** Where the player stood when the active draft began, if known. */
  getStartPoint(): { x: number; y: number } | null {
    return this.activeSpec ? this.startPoint : null;
  }

  getActiveMission(): ActiveMissionSnapshot | null {
    if (!this.activeSpec) return null;
    return {
      spec: this.activeSpec,
      objectives: this.objectiveStates.map((o) => ({ ...o })),
      activeWaypoint: this.getActiveWaypoint(),
      damageAccumulated: this.damageAccumulated,
      adhoc: this.activeIsAdhoc,
    };
  }

  getActiveWaypoint(): { objectiveId: string; waypoint: MissionWaypoint } | null {
    if (!this.activeSpec) return null;
    for (const obj of this.objectiveStates) {
      if (obj.spec.level !== 'MUST' || obj.status !== 'pending') continue;
      const waypoint = obj.spec.waypoint ?? this.dynamicWaypoints.get(obj.spec.id);
      if (waypoint) return { objectiveId: obj.spec.id, waypoint };
    }
    return null;
  }

  /** Live countdown / hum / elapsed readout for the HUD, or null when no draft is running. */
  getLiveStatus(): MissionLiveStatus | null {
    if (!this.activeSpec) return null;
    let timeLeft: number | null = null;
    for (const obj of this.objectiveStates) {
      if (obj.spec.type !== 'time_limit' || obj.status === 'violated') continue;
      const left = Math.max(0, (obj.spec.threshold ?? 60) - this.elapsedMs / 1000);
      if (timeLeft === null || left < timeLeft) timeLeft = left;
    }
    const hum = this.getPendingHumObjective();
    const humRatio = hum
      ? Math.min(1, this.humMs / Math.max(1, (hum.spec.threshold ?? 4) * 1000))
      : null;
    return {
      timeLeftSeconds: timeLeft === null ? null : Math.ceil(timeLeft),
      humRatio,
      elapsedSeconds: Math.floor(this.elapsedMs / 1000),
    };
  }

  private getPendingHumObjective(): ActiveObjectiveState | null {
    return (
      this.objectiveStates.find(
        (o) => o.spec.type === 'hum_at_waypoint' && o.status === 'pending',
      ) ?? null
    );
  }

  startMission(missionId: string, context?: MissionStartContext): boolean {
    const spec = this.catalog.find((m) => m.id === missionId);
    if (!spec) return false;
    return this.beginMission(spec, context, false);
  }

  /**
   * Starts a procedurally generated job (Packet Courier). It behaves like any other draft
   * but is never written to the save as a published draft and cannot be retried from [J].
   */
  startAdhocMission(spec: MissionSpec, context?: MissionStartContext): boolean {
    return this.beginMission(spec, context, true);
  }

  private beginMission(
    spec: MissionSpec,
    context: MissionStartContext | undefined,
    adhoc: boolean,
  ): boolean {
    this.activeSpec = spec;
    this.activeIsAdhoc = adhoc;
    this.startPoint =
      context?.startX !== undefined && context.startY !== undefined
        ? { x: context.startX, y: context.startY }
        : null;
    this.damageAccumulated = 0;
    this.elapsedMs = 0;
    this.humMs = 0;
    this.dynamicWaypoints.clear();
    if (this.lastFailedMissionId === spec.id) this.lastFailedMissionId = null;
    if (!adhoc && spec.category === 'side') this.sideOfferIndex += 1;
    this.objectiveStates = spec.objectives.map((obj) => ({
      spec: obj,
      // Constraint objectives start clean (completed until violated)
      status: CONSTRAINT_TYPES.includes(obj.type) ? 'completed' : 'pending',
    }));

    // "Return to start": remember where the player stood when the draft began
    for (const obj of this.objectiveStates) {
      if (obj.spec.type !== 'return_to_start') continue;
      if (obj.spec.waypoint) continue;
      if (context?.startX !== undefined && context.startY !== undefined) {
        this.dynamicWaypoints.set(obj.spec.id, {
          x: context.startX,
          y: context.startY,
          radius: 90,
          label: 'BACK AT START',
        });
      } else {
        // Without a known start there is nothing to return to: never leave the draft unfinishable
        obj.status = 'completed';
      }
    }

    this.bus.emit('mission:started', {
      missionId: spec.id,
      code: spec.code,
      title: spec.title,
    });
    this.bus.emit('toast:show', {
      message: `📋 ${spec.code}: ${spec.title} ACCEPTED`,
    });

    if (context?.currentVehicleId) {
      this.evaluateVehicleObjective(context.currentVehicleId);
    }
    if (context?.currentDistrictId) {
      for (const obj of this.objectiveStates) {
        if (
          obj.status === 'pending' &&
          obj.spec.type === 'visit_district' &&
          obj.spec.target === context.currentDistrictId
        ) {
          obj.status = 'completed';
        }
      }
    }

    this.onStateChanged();
    return true;
  }

  private resetRuntime(): void {
    this.activeSpec = null;
    this.activeIsAdhoc = false;
    this.objectiveStates = [];
    this.damageAccumulated = 0;
    this.elapsedMs = 0;
    this.humMs = 0;
    this.dynamicWaypoints.clear();
  }

  abandonActiveMission(): void {
    if (!this.activeSpec) return;
    const ended = this.activeSpec;
    this.resetRuntime();
    this.bus.emit('mission:abandoned', { missionId: ended.id, title: ended.title });
    this.bus.emit('toast:show', { message: `DRAFT ABANDONED: ${ended.title} — FREE ROAM RESTORED` });
  }

  /**
   * Advances the draft clock. Called once per fixed simulation step while the world is running,
   * so countdowns freeze automatically when the game is paused.
   */
  step(dtMs: number): void {
    if (!this.activeSpec) return;
    this.elapsedMs += dtMs;

    let changed = false;
    for (const obj of this.objectiveStates) {
      if (obj.spec.type !== 'time_limit' || obj.status === 'violated') continue;
      const limitMs = (obj.spec.threshold ?? 60) * 1000;
      if (this.elapsedMs < limitMs) continue;

      if (obj.spec.level === 'MUST') {
        this.failActiveMission('TTL expired: packet dropped (MUST failed)');
        return;
      }
      obj.status = 'violated';
      changed = true;
      this.bus.emit('toast:show', {
        message: `SHOULD VIOLATED: ${obj.spec.label} (Mission continues!)`,
      });
    }
    if (changed) this.onStateChanged();
  }

  /**
   * Called every fixed step with the horn state. Holding the horn inside the ring of a
   * "hum_at_waypoint" objective builds rough consensus; leaving the ring or releasing it decays.
   */
  notifyHum(px: number, py: number, hornHeld: boolean, dtMs: number): void {
    const hum = this.getPendingHumObjective();
    const activeWp = this.getActiveWaypoint();
    // Only count the hum once it is the objective actually being worked on (earlier MUST steps done)
    if (!this.activeSpec || !hum || activeWp?.objectiveId !== hum.spec.id) {
      this.humMs = 0;
      return;
    }
    const wp = hum.spec.waypoint;
    const inRing = wp ? Math.hypot(px - wp.x, py - wp.y) <= wp.radius : false;
    if (inRing && hornHeld) {
      this.humMs += dtMs;
    } else {
      this.humMs = Math.max(0, this.humMs - dtMs * 1.5);
    }
    if (this.humMs >= (hum.spec.threshold ?? 4) * 1000) {
      this.humMs = 0;
      this.markObjectiveCompleted(hum.spec.id);
    }
  }

  checkSpeed(speedKmh: number): void {
    if (!this.activeSpec) return;
    let changed = false;
    for (const obj of this.objectiveStates) {
      if (obj.status === 'pending' && obj.spec.type === 'reach_speed') {
        const threshold = obj.spec.threshold ?? 110;
        if (speedKmh >= threshold) {
          obj.status = 'completed';
          changed = true;
        }
      } else if (
        obj.spec.type === 'speed_cap' &&
        obj.status !== 'violated' &&
        // Short grace period so starting a draft at full speed never instantly breaks the cap
        this.elapsedMs >= MissionEngine.SPEED_CAP_GRACE_MS &&
        speedKmh > (obj.spec.threshold ?? 100)
      ) {
        if (obj.spec.level === 'MUST') {
          this.failActiveMission('Connection reset: you exceeded the speed cap (MUST failed)');
          return;
        }
        obj.status = 'violated';
        changed = true;
        this.bus.emit('toast:show', {
          message: `429 TOO MANY REQUESTS! ${obj.spec.label} (Mission continues!)`,
        });
      }
    }
    if (changed) this.onStateChanged();
  }

  /** Called by WorldScene every step: completes waypoint objectives and watches restricted zones. */
  notifyPosition(px: number, py: number): void {
    if (this.activeSpec) {
      let zoneChanged = false;
      for (const obj of this.objectiveStates) {
        if (obj.spec.type !== 'avoid_zone' || obj.status === 'violated' || !obj.spec.zone) continue;
        if (!insideZone(px, py, obj.spec.zone)) continue;
        if (obj.spec.level === 'MUST') {
          this.failActiveMission('Entered a restricted zone (451 · MUST failed)');
          return;
        }
        obj.status = 'violated';
        zoneChanged = true;
        this.bus.emit('toast:show', {
          message: `451 UNAVAILABLE FOR LEGAL REASONS! ${obj.spec.label} (Mission continues!)`,
        });
      }
      if (zoneChanged) this.onStateChanged();
    }

    const activeWp = this.getActiveWaypoint();
    if (!activeWp) return;
    const obj = this.objectiveStates.find((o) => o.spec.id === activeWp.objectiveId);
    if (!obj || (obj.spec.type !== 'deliver_waypoint' && obj.spec.type !== 'return_to_start')) {
      return;
    }

    const dist = Math.hypot(px - activeWp.waypoint.x, py - activeWp.waypoint.y);
    if (dist <= activeWp.waypoint.radius) {
      this.bus.emit('mission:waypoint_reached', { objectiveId: activeWp.objectiveId });
    }
  }

  private canCompleteObjectiveNow(targetObj: ActiveObjectiveState): boolean {
    if (targetObj.spec.level !== 'MUST') return true;
    // Sequential MUST progression: earlier MUST objectives with waypoints must complete first
    for (const obj of this.objectiveStates) {
      if (obj === targetObj) return true;
      if (obj.spec.level === 'MUST' && obj.status === 'pending' && obj.spec.waypoint) {
        return false;
      }
    }
    return true;
  }

  private markObjectiveCompleted(objectiveId: string): void {
    if (!this.activeSpec) return;
    const obj = this.objectiveStates.find((o) => o.spec.id === objectiveId);
    if (!obj || obj.status !== 'pending') return;
    if (!this.canCompleteObjectiveNow(obj)) return;
    obj.status = 'completed';
    this.onStateChanged();
  }

  private evaluateVehicleObjective(vehicleId: string): void {
    let changed = false;
    for (const obj of this.objectiveStates) {
      if (obj.status === 'pending' && obj.spec.type === 'use_vehicle' && obj.spec.target) {
        const allowed = obj.spec.target.split('|');
        if (allowed.includes(vehicleId)) {
          obj.status = 'completed';
          changed = true;
        }
      }
    }
    if (changed) this.onStateChanged();
  }

  private completeMatchingType(type: MissionObjective['type']): void {
    if (!this.activeSpec) return;
    let changed = false;
    for (const obj of this.objectiveStates) {
      if (obj.status === 'pending' && obj.spec.type === type) {
        obj.status = 'completed';
        changed = true;
      }
    }
    if (changed) this.onStateChanged();
  }

  private onStateChanged(): void {
    if (!this.activeSpec) return;

    const allMustDone = this.objectiveStates
      .filter((o) => o.spec.level === 'MUST')
      .every((o) => o.status === 'completed');

    if (allMustDone) {
      this.completeActiveMission();
      return;
    }

    this.bus.emit('mission:updated', { missionId: this.activeSpec.id });
  }

  private completeActiveMission(): void {
    if (!this.activeSpec) return;
    const spec = this.activeSpec;

    const shouldObjs = this.objectiveStates.filter((o) => o.spec.level === 'SHOULD');
    const shouldRespected =
      shouldObjs.length === 0 || shouldObjs.every((o) => o.status === 'completed');

    const mayCompleted = this.objectiveStates
      .filter((o) => o.spec.level === 'MAY')
      .some((o) => o.status === 'completed');

    // Reward math: full base if SHOULD respected, 70% if SHOULD violated; +$100 if MAY completed
    const basePay = shouldRespected ? spec.reward : Math.round(spec.reward * 0.7);
    const totalReward = basePay + (mayCompleted ? 100 : 0);

    // Generated courier jobs are paid but never recorded as "published drafts"
    if (!this.activeIsAdhoc) {
      this.save.update((draft) => {
        if (!draft.completedMissions.includes(spec.id)) {
          draft.completedMissions.push(spec.id);
        }
        return draft;
      });
    }

    const elapsedSeconds = Math.round(this.elapsedMs / 1000);
    const showsClock = spec.objectives.some(
      (o) => o.type === 'time_limit' || o.type === 'return_to_start',
    );
    this.resetRuntime();

    this.bus.emit('mission:completed', {
      missionId: spec.id,
      title: spec.title,
      reward: totalReward,
      shouldRespected,
      mayCompleted,
      unlocksRfc: spec.unlocksRfc,
    });

    const bonusTag = [
      shouldRespected ? 'SHOULD ✓' : 'SHOULD VIOLATED (-30%)',
      mayCompleted ? 'MAY BONUS +$100' : null,
      showsClock ? `TIME ${elapsedSeconds}s` : null,
    ]
      .filter(Boolean)
      .join(' · ');

    this.bus.emit('toast:show', {
      message: `✅ ${spec.title.toUpperCase()} PUBLISHED! +$${totalReward} (${bonusTag})`,
    });
  }

  private failActiveMission(reason: string): void {
    if (!this.activeSpec) return;
    const spec = this.activeSpec;
    const adhoc = this.activeIsAdhoc;
    this.resetRuntime();
    // Generated jobs cannot be retried from [J]; a new one is offered at the courier depot instead
    this.lastFailedMissionId = adhoc ? null : spec.id;

    this.bus.emit('mission:failed', {
      missionId: spec.id,
      title: spec.title,
      reason,
    });
    this.bus.emit('toast:show', {
      message: adhoc
        ? `❌ JOB FAILED (${spec.title}): ${reason}`
        : `❌ MISSION FAILED (${spec.title}): ${reason} — press [{missions}] to RETRY`,
    });
  }

  /** Mission that most recently failed (e.g. busted) and can be retried in one click from [J]. */
  getLastFailedMissionId(): string | null {
    return this.lastFailedMissionId;
  }

  destroy(): void {
    for (const off of this.unsubs) off();
    this.unsubs.length = 0;
  }
}
