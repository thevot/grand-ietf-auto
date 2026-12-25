import type { EventBus } from '../core/EventBus';
import type { SaveSystem } from '../core/SaveSystem';

export const WANTED_LEVEL_LABELS = [
  '',
  'WARNING',
  'PROTOCOL VIOLATION',
  'NON-COMPLIANT',
  'NETWORK LOCKDOWN',
  'CRITICAL ERROR',
] as const;

export interface WantedSnapshot {
  stars: number;
  label: string;
  evading: boolean;
  bustProgress: number; // 0..1
  chaseDurationSeconds: number;
}

/**
 * Pure TypeScript 5-star Network Enforcement pursuit state machine.
 * Decoupled from Phaser — listens to world events and tracks sight/evasion/arrest.
 */
export class WantedSystem {
  private readonly bus: EventBus;
  private readonly save: SaveSystem;
  private heat = 0; // 0..5.5
  private stars = 0; // 0..5
  private maxStarsThisChase = 0;
  private timeUnseenMs = 0;
  private chaseDurationMs = 0;
  private bustMeterMs = 0;
  private propIncidentBurst = 0;
  private propDecayMs = 0;
  private readonly unsubs: (() => void)[] = [];

  private static readonly EVADE_DELAY_MS = 4200;
  private static readonly HEAT_DECAY_PER_SEC = 0.34;
  private static readonly BUST_DURATION_MS = 2600;
  /** Minimum star level at which Network Enforcement is allowed to actually arrest the player. */
  private static readonly MIN_ARREST_STARS = 2;
  private static readonly PUNCH_HEAT_CAP = 2.0;

  /** False once gameplay cheats have been used: personal bests stop being recorded (GDD §21). */
  private readonly recordsAllowed: () => boolean;

  constructor(bus: EventBus, save: SaveSystem, recordsAllowed: () => boolean = () => true) {
    this.bus = bus;
    this.save = save;
    this.recordsAllowed = recordsAllowed;

    this.unsubs.push(
      bus.on('vehicle:entered', ({ hijacked }) => {
        if (hijacked) {
          this.addHeat(1.25);
        }
      }),
      bus.on('npc:hit', ({ byPlayer }) => {
        if (byPlayer) {
          this.addHeat(0.95);
        }
      }),
      bus.on('npc:punched', () => {
        // Street brawling alone can only ever raise 2 stars; a single punch never snowballs into a felony
        if (this.heat < WantedSystem.PUNCH_HEAT_CAP) {
          this.addHeat(Math.min(0.65, WantedSystem.PUNCH_HEAT_CAP - this.heat));
        }
      }),
      bus.on('patrol:rammed', ({ impactSpeed }) => {
        this.addHeat(impactSpeed > 5 ? 1.25 : 0.85);
      }),
      bus.on('prop:hit', ({ propType, byPlayer }) => {
        // Props wrecked by NPC traffic are never the player's fault
        if (byPlayer === false) return;
        // Gentle tolerance per GDD §10: one cone isn't an instant felony; repeated rampage draws heat
        this.propIncidentBurst += propType === 'hydrant' ? 2 : 1;
        this.propDecayMs = 3500;
        if (this.propIncidentBurst >= 4) {
          this.propIncidentBurst = 0;
          this.addHeat(0.55);
        }
      }),
      bus.on('vehicle:resprayed', () => {
        // Classic Pay 'n' Spray heat drop!
        this.reduceStars(2);
      }),
      bus.on('world:reset', () => {
        this.clearWanted();
      }),
    );
  }

  getSnapshot(): WantedSnapshot {
    return {
      stars: this.stars,
      label: WANTED_LEVEL_LABELS[this.stars] ?? '',
      evading: this.stars > 0 && this.timeUnseenMs >= WantedSystem.EVADE_DELAY_MS,
      bustProgress: Math.min(1, this.bustMeterMs / WantedSystem.BUST_DURATION_MS),
      chaseDurationSeconds: Math.round((this.chaseDurationMs / 1000) * 10) / 10,
    };
  }

  addHeat(amount: number): void {
    if (amount <= 0) return;
    this.heat = Math.min(5.35, this.heat + amount);
    this.timeUnseenMs = 0;
    this.syncStars();
  }

  reduceStars(count: number): void {
    if (this.stars <= 0) return;
    this.heat = Math.max(0, this.heat - count);
    this.bustMeterMs = 0;
    this.syncStars();
  }

  clearWanted(): void {
    const hadStars = this.stars > 0;
    this.heat = 0;
    this.stars = 0;
    this.maxStarsThisChase = 0;
    this.timeUnseenMs = 0;
    this.chaseDurationMs = 0;
    this.bustMeterMs = 0;
    if (hadStars) {
      this.bus.emit('wanted:changed', { stars: 0, label: '', evading: false });
    }
  }

  /**
   * Advances pursuit timers.
   * @param dtMs Fixed timestep in ms
   * @param spottedByPatrol True if any active patrol is within visual pursuit range
   * @param pinnedByPatrol True if a patrol has pinned the player at low speed within arrest range
   */
  step(dtMs: number, spottedByPatrol: boolean, pinnedByPatrol: boolean): { busted: boolean } {
    if (this.propDecayMs > 0) {
      this.propDecayMs -= dtMs;
      if (this.propDecayMs <= 0) this.propIncidentBurst = 0;
    }

    if (this.stars <= 0) {
      this.bustMeterMs = 0;
      return { busted: false };
    }

    this.chaseDurationMs += dtMs;

    // Arrest / bust progress (1-star WARNING is only a warning: no arrest possible)
    if (pinnedByPatrol && this.stars >= WantedSystem.MIN_ARREST_STARS) {
      this.bustMeterMs += dtMs;
      if (this.bustMeterMs >= WantedSystem.BUST_DURATION_MS) {
        return this.triggerBusted();
      }
    } else {
      this.bustMeterMs = Math.max(0, this.bustMeterMs - dtMs * 1.4);
    }

    // Line-of-sight & evasion decay
    const wasEvading = this.timeUnseenMs >= WantedSystem.EVADE_DELAY_MS;
    if (spottedByPatrol) {
      this.timeUnseenMs = 0;
    } else {
      this.timeUnseenMs += dtMs;
      if (this.timeUnseenMs >= WantedSystem.EVADE_DELAY_MS) {
        this.heat = Math.max(0, this.heat - WantedSystem.HEAT_DECAY_PER_SEC * (dtMs / 1000));
      }
    }

    const nowEvading = this.timeUnseenMs >= WantedSystem.EVADE_DELAY_MS;
    const prevStars = this.stars;
    this.syncStars();

    if (prevStars > 0 && this.stars === 0) {
      this.triggerEscaped();
    } else if (wasEvading !== nowEvading && this.stars > 0) {
      this.bus.emit('wanted:changed', {
        stars: this.stars,
        label: WANTED_LEVEL_LABELS[this.stars] ?? '',
        evading: nowEvading,
      });
    }

    return { busted: false };
  }

  private syncStars(): void {
    const nextStars = Math.min(5, Math.floor(this.heat));
    if (nextStars > this.maxStarsThisChase) {
      this.maxStarsThisChase = nextStars;
    }
    if (nextStars !== this.stars) {
      this.stars = nextStars;
      this.bus.emit('wanted:changed', {
        stars: this.stars,
        label: WANTED_LEVEL_LABELS[this.stars] ?? '',
        evading: this.stars > 0 && this.timeUnseenMs >= WantedSystem.EVADE_DELAY_MS,
      });
    }
  }

  private triggerEscaped(): void {
    const durationSec = Math.round((this.chaseDurationMs / 1000) * 10) / 10;
    const maxStars = Math.max(1, this.maxStarsThisChase);
    const bonusPoints = maxStars * 250 + Math.round(durationSec * 8);

    // Save longest chase record
    if (this.recordsAllowed() && durationSec > this.save.getData().records.longestChaseSeconds) {
      this.save.update((draft) => {
        draft.records.longestChaseSeconds = durationSec;
        return draft;
      });
      this.bus.emit('record:broken', {
        label: 'LONGEST ESCAPE',
        valueText: `${durationSec}s`,
      });
    }

    this.maxStarsThisChase = 0;
    this.chaseDurationMs = 0;
    this.timeUnseenMs = 0;
    this.bustMeterMs = 0;

    this.bus.emit('wanted:escaped', {
      maxStars,
      durationSeconds: durationSec,
      bonusPoints,
    });
    this.bus.emit('toast:show', {
      message: `CONNECTION RESTORED! ESCAPED ${maxStars}★ (+${bonusPoints} CHAOS)`,
    });
  }

  private triggerBusted(): { busted: boolean } {
    const currentMoney = this.save.getData().money;
    const fine = Math.min(currentMoney, this.maxStarsThisChase * 25 + 25);
    const maxStars = this.maxStarsThisChase;

    this.clearWanted();
    this.bus.emit('wanted:busted', { fine, maxStars });
    return { busted: true };
  }

  destroy(): void {
    for (const off of this.unsubs) off();
    this.unsubs.length = 0;
  }
}
