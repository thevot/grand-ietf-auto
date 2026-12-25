import type { EventBus } from '../core/EventBus';
import type { SaveSystem } from '../core/SaveSystem';

export interface ChaosSnapshot {
  score: number;
  multiplier: number;
  timerRatio: number; // 0..1
  lastAction: string | null;
}

/**
 * Pure TypeScript Chaos Score & Combo Engine (GDD §11).
 * Rewards stunts, drifts, prop mayhem, routing loops, and police escapes.
 * Deliberately awards ZERO points for hitting pedestrians.
 */
export class ChaosSystem {
  private readonly bus: EventBus;
  private readonly save: SaveSystem;
  private score = 0;
  private multiplier = 1;
  private timerMs = 0;
  private lastAction: string | null = null;
  private mayhem = false;
  private readonly unsubs: (() => void)[] = [];

  private static readonly COMBO_WINDOW_MS = 5500;
  private static readonly MAX_MULTIPLIER = 8;

  /** False once gameplay cheats have been used: personal bests stop being recorded (GDD §21). */
  private readonly recordsAllowed: () => boolean;

  constructor(bus: EventBus, save: SaveSystem, recordsAllowed: () => boolean = () => true) {
    this.bus = bus;
    this.save = save;
    this.recordsAllowed = recordsAllowed;

    this.unsubs.push(
      bus.on('drift:ended', ({ points }) => {
        this.registerAction('PERFECT DRIFT', points, true);
      }),
      bus.on('stunt:jumped', ({ points }) => {
        this.registerAction('STUNT JUMP', points, true);
      }),
      bus.on('prop:hit', ({ propType, byPlayer }) => {
        if (byPlayer === false) return;
        if (propType === 'hydrant') {
          this.registerAction('HYDRANT BURST', 120, true);
        } else if (propType === 'trash') {
          this.registerAction('TRASH SMASH', 45, false);
        } else {
          this.registerAction('PROP SMASH', 25, false);
        }
      }),
      bus.on('chaos:routing_loop', () => {
        this.registerAction('ROUTING LOOP', 500, true);
      }),
      bus.on('wanted:escaped', ({ bonusPoints }) => {
        this.registerAction('ESCAPE BONUS', bonusPoints, true);
      }),
      bus.on('wanted:busted', () => {
        this.cancelCombo();
      }),
      bus.on('world:reset', () => {
        this.cancelCombo();
      }),
    );
  }

  getSnapshot(): ChaosSnapshot {
    return {
      score: this.score,
      multiplier: this.multiplier,
      timerRatio: this.score > 0 ? Math.max(0, this.timerMs / this.comboWindowMs()) : 0,
      lastAction: this.lastAction,
    };
  }

  registerAction(label: string, basePoints: number, bumpMultiplier: boolean): void {
    if (basePoints <= 0) return;
    if (this.score > 0 && bumpMultiplier) {
      this.multiplier = Math.min(ChaosSystem.MAX_MULTIPLIER, this.multiplier + 1);
    }
    const points = this.mayhem ? basePoints * 2 : basePoints;
    this.score += points;
    this.timerMs = this.comboWindowMs();
    this.lastAction = `+${points} ${label}`;

    this.bus.emit('chaos:action', {
      label,
      basePoints: points,
      totalScore: this.score * this.multiplier,
      multiplier: this.multiplier,
    });
  }

  /** MAYHEM code: every action is worth double and the combo lasts twice as long. */
  setMayhem(active: boolean): void {
    if (active === this.mayhem) return;
    this.mayhem = active;
    // The combo under way keeps the same share of its time.
    this.timerMs = active ? this.timerMs * 2 : this.timerMs / 2;
  }

  private comboWindowMs(): number {
    return ChaosSystem.COMBO_WINDOW_MS * (this.mayhem ? 2 : 1);
  }

  cancelCombo(): void {
    this.score = 0;
    this.multiplier = 1;
    this.timerMs = 0;
    this.lastAction = null;
  }

  step(dtMs: number): void {
    if (this.score <= 0) return;
    this.timerMs -= dtMs;
    if (this.timerMs <= 0) {
      this.bankCombo();
    }
  }

  private bankCombo(): void {
    const totalPoints = this.score * this.multiplier;
    const cashAwarded = Math.max(5, Math.min(400, Math.round(totalPoints * 0.08)));

    const prevBest = this.save.getData().records.bestComboScore;
    const isNewRecord = this.recordsAllowed() && totalPoints > prevBest;
    if (isNewRecord) {
      this.save.update((draft) => {
        draft.records.bestComboScore = totalPoints;
        return draft;
      });
      this.bus.emit('record:broken', {
        label: 'NEW CHAOS COMBO',
        valueText: `${totalPoints.toLocaleString('en-US')} PTS`,
      });
    }

    this.cancelCombo();

    this.bus.emit('chaos:banked', {
      totalPoints,
      cashAwarded,
      isNewRecord,
    });
  }

  destroy(): void {
    for (const off of this.unsubs) off();
    this.unsubs.length = 0;
  }
}
