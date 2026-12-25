import type { EventBus } from '../core/EventBus';
import type { SaveSystem } from '../core/SaveSystem';

export interface DispatcherContext {
  /** True once the player left the menus and actually controls the character. */
  playing: boolean;
  onFoot: boolean;
  moving: boolean;
  controlMode: 'tank' | 'screen';
}

interface QueuedMessage {
  id: string | null;
  text: string;
  kind: 'hint' | 'briefing';
}

/** Every onboarding line, in one place so the community can translate or extend it. */
export const DISPATCH_HINTS = {
  welcome:
    'Dispatcher Robustness here. Be conservative in what you send, liberal in what you accept. A phone is ringing near your driveway: walk over and press [{interact}] to answer.',
  firstVehicle:
    'Nice wheels. {jump} is the handbrake, {horn} honks the horn, {car+} gets you out. Mind the speed limit... or do not.',
  missionStarted:
    'Every draft has MUST (required), SHOULD (keep it for full pay) and MAY (optional extra $100). Only the MUST items end the mission.',
  wanted:
    'Network Enforcement is after you. Break line of sight and keep moving. A respray at the 503 Garage ([{interact}]) drops 2 stars.',
  wrecked:
    'That chassis is toast. Press [{repair}] for a roadside repair: two seconds, up to $60, or a free 30% patch if you are broke. Or step out with {car}.',
  lowHp:
    'Your HP is low. Coffee at the IETF Centre or tea at the 418 Café will patch you up. Standing at 127.0.0.1 helps too.',
  firstPublished:
    'Draft published! Keep an ear out: other phones around the city are ringing too. Side jobs open after MISSION 002.',
  controlsTip:
    'Tip: Settings > On-foot controls > SCREEN-RELATIVE gives direct 8-way movement. Tank controls are the classic GTA 1 feel.',
} as const;

export type DispatchHintId = keyof typeof DISPATCH_HINTS;

/**
 * "Dispatcher Robustness": the pager voice that guides new players one tip at a time.
 * Pure TypeScript, driven by EventBus events plus a small per-frame context.
 * Each hint is shown once and remembered in the save file (`seenHints`).
 */
export class DispatcherSystem {
  private readonly bus: EventBus;
  private readonly save: SaveSystem;
  private readonly queue: QueuedMessage[] = [];
  private readonly unsubs: (() => void)[] = [];
  private gapMs = 0;
  private playingMs = 0;
  private footMovingMs = 0;

  private static readonly MESSAGE_GAP_MS = 6500;
  private static readonly WELCOME_DELAY_MS = 3500;
  private static readonly CONTROLS_TIP_AFTER_MS = 30000;
  private static readonly LOW_HP = 35;

  constructor(bus: EventBus, save: SaveSystem) {
    this.bus = bus;
    this.save = save;

    this.unsubs.push(
      bus.on('vehicle:entered', () => this.say('firstVehicle')),
      bus.on('mission:started', () => this.say('missionStarted')),
      bus.on('wanted:changed', ({ stars }) => {
        if (stars > 0) this.say('wanted');
      }),
      bus.on('vehicle:wrecked', () => this.say('wrecked')),
      bus.on('player:damaged', ({ hp }) => {
        if (hp <= DispatcherSystem.LOW_HP) this.say('lowHp');
      }),
      bus.on('mission:completed', () => this.say('firstPublished')),
    );
  }

  hasSeen(id: DispatchHintId): boolean {
    return this.save.getData().seenHints.includes(id);
  }

  /** Queues a one-time hint (ignored if already shown or already waiting). */
  say(id: DispatchHintId): void {
    if (this.hasSeen(id)) return;
    if (this.queue.some((m) => m.id === id)) return;
    this.queue.push({ id, text: DISPATCH_HINTS[id], kind: 'hint' });
  }

  /** Reads a mission briefing aloud right away (briefings are never "seen once"). */
  brief(text: string): void {
    this.bus.emit('dispatcher:say', { text, kind: 'briefing' });
    this.gapMs = DispatcherSystem.MESSAGE_GAP_MS;
  }

  getQueuedCount(): number {
    return this.queue.length;
  }

  step(dtMs: number, ctx: DispatcherContext): void {
    if (!ctx.playing) return;

    this.playingMs += dtMs;
    const published = this.save.getData().completedMissions.length;

    if (published === 0 && this.playingMs >= DispatcherSystem.WELCOME_DELAY_MS) {
      this.say('welcome');
    }

    if (ctx.onFoot && ctx.moving) {
      this.footMovingMs += dtMs;
      if (
        ctx.controlMode === 'tank' &&
        this.footMovingMs >= DispatcherSystem.CONTROLS_TIP_AFTER_MS
      ) {
        this.say('controlsTip');
      }
    }

    this.gapMs = Math.max(0, this.gapMs - dtMs);
    if (this.gapMs > 0) return;
    const next = this.queue.shift();
    if (!next) return;

    if (next.id) {
      const id = next.id;
      this.save.update((draft) => {
        if (!draft.seenHints.includes(id)) draft.seenHints.push(id);
        return draft;
      });
    }
    this.bus.emit('dispatcher:say', { text: next.text, kind: next.kind });
    this.gapMs = DispatcherSystem.MESSAGE_GAP_MS;
  }

  destroy(): void {
    for (const off of this.unsubs) off();
    this.unsubs.length = 0;
  }
}
