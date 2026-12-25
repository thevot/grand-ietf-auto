import type { CityEventId, EventBus } from '../core/EventBus';

export interface CityEventDefinition {
  id: CityEventId;
  title: string;
  description: string;
  durationMs: number;
}

export const MVP_CITY_EVENTS: readonly CityEventDefinition[] = [
  {
    id: 'packet_storm',
    title: 'PACKET STORM',
    description: 'Heavy Packet Van surge flooding Downtown avenues!',
    durationMs: 32000,
  },
  {
    id: 'dns_failure',
    title: 'DNS FAILURE',
    description: 'Street signs & building labels are resolving to wrong addresses!',
    durationMs: 28000,
  },
  {
    id: 'routing_loop',
    title: 'ROUTING LOOP',
    description: 'Traffic around DNS Square is looping endlessly (TTL=1)!',
    durationMs: 30000,
  },
  {
    id: 'pigeon_takeover',
    title: 'PIGEON TAKEOVER',
    description: 'RFC 1149 flock descending on Packet Park!',
    durationMs: 30000,
  },
] as const;

export interface ActiveCityEventState {
  def: CityEventDefinition;
  remainingMs: number;
}

/**
 * Pure TypeScript localized spontaneous city event scheduler (GDD §7).
 * Ensures at most 1 temporary event runs at a time with calm cooldowns between them.
 */
export class SpontaneousEventSystem {
  private readonly bus: EventBus;
  private active: ActiveCityEventState | null = null;
  private cooldownMs: number;
  private readonly rng: () => number;
  /** The events still to come in this round, in random order. */
  private bag: CityEventId[] = [];
  private lastId: CityEventId | null = null;

  private static readonly FIRST_EVENT_DELAY_MS = 22000;
  private static readonly BETWEEN_EVENTS_MS = 38000;

  constructor(
    bus: EventBus,
    initialDelayMs = SpontaneousEventSystem.FIRST_EVENT_DELAY_MS,
    rng: () => number = Math.random,
  ) {
    this.bus = bus;
    this.cooldownMs = initialDelayMs;
    this.rng = rng;
  }

  getActiveEvent(): ActiveCityEventState | null {
    return this.active;
  }

  isEventActive(id: CityEventId): boolean {
    return this.active?.def.id === id;
  }

  triggerEvent(id: CityEventId): void {
    const def = MVP_CITY_EVENTS.find((e) => e.id === id);
    if (!def) return;
    if (this.active) {
      this.endActiveEvent();
    }
    this.active = { def, remainingMs: def.durationMs };
    this.lastId = def.id;
    this.bus.emit('city_event:started', {
      id: def.id,
      title: def.title,
      description: def.description,
      durationMs: def.durationMs,
    });
    this.bus.emit('toast:show', {
      message: `⚡ CITY EVENT: ${def.title} — ${def.description}`,
    });
  }

  step(dtMs: number): void {
    if (this.active) {
      this.active.remainingMs -= dtMs;
      if (this.active.remainingMs <= 0) {
        this.endActiveEvent();
      }
      return;
    }

    this.cooldownMs -= dtMs;
    if (this.cooldownMs <= 0) this.triggerEvent(this.drawEvent());
  }

  /** Every event once per round, shuffled, and never the same one twice in a row. */
  private drawEvent(): CityEventId {
    if (!this.bag.some((id) => id !== this.lastId)) {
      const round = MVP_CITY_EVENTS.map((event) => event.id);
      for (let i = round.length - 1; i > 0; i--) {
        const j = Math.floor(this.rng() * (i + 1));
        [round[i], round[j]] = [round[j]!, round[i]!];
      }
      this.bag.push(...round);
    }
    const [id] = this.bag.splice(
      this.bag.findIndex((candidate) => candidate !== this.lastId),
      1,
    );
    return id!;
  }

  private endActiveEvent(): void {
    if (!this.active) return;
    const ended = this.active.def;
    this.active = null;
    this.cooldownMs = SpontaneousEventSystem.BETWEEN_EVENTS_MS;
    this.bus.emit('city_event:ended', { id: ended.id, title: ended.title });
  }
}
