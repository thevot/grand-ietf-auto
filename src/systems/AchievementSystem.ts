import { loadAchievements, loadRfcEntries } from '../core/ContentLoader';
import type { EventBus } from '../core/EventBus';
import type { SaveSystem } from '../core/SaveSystem';
import type { AchievementSpec } from '../schemas/achievement';

/**
 * Pure TypeScript Achievement engine (15 GDD §22 achievements).
 */
export class AchievementSystem {
  private readonly bus: EventBus;
  private readonly save: SaveSystem;
  private readonly catalog: readonly AchievementSpec[];
  private readonly totalRfcs: number;
  private readonly unsubs: (() => void)[] = [];

  constructor(bus: EventBus, save: SaveSystem) {
    this.bus = bus;
    this.save = save;
    this.catalog = loadAchievements();
    this.totalRfcs = loadRfcEntries().length;

    this.unsubs.push(
      bus.on('spot:interacted', ({ kind }) => {
        if (kind === 'home_127') this.unlock('home-127');
        if (kind === 'coffee_machine' || kind === 'cafe_418') this.unlock('request-for-coffee');
        if (kind === 'phone_booth') this.unlock('dial-up-nostalgia');
      }),
      bus.on('world:reset', ({ reason }) => {
        // Wiping the save is not a visit home.
        if (reason === 'home') this.unlock('home-127');
      }),
      bus.on('vehicle:entered', ({ hijacked }) => {
        if (hijacked) this.unlock('grand-theft-auto');
      }),
      bus.on('prop:hit', ({ propType, byPlayer }) => {
        if (byPlayer === false) return;
        if (propType === 'crate' || propType === 'trash') this.unlock('packet-lost');
      }),
      bus.on('chaos:routing_loop', () => {
        this.unlock('routing-loop');
      }),
      bus.on('vehicle:repaired', ({ fromWrecked }) => {
        if (fromWrecked) this.unlock('status-200-ok');
      }),
      bus.on('wanted:changed', ({ stars }) => {
        if (stars >= 5) this.unlock('non-compliant');
      }),
      bus.on('wanted:escaped', () => {
        this.unlock('connection-restored');
      }),
      bus.on('speed:milestone', ({ speedKmh }) => {
        if (speedKmh >= 160) this.unlock('running-code');
      }),
      bus.on('rfc:discovered', () => {
        if (this.save.getData().discoveredRfcs.length >= this.totalRfcs) {
          this.unlock('rfc-archaeologist');
        }
      }),
      bus.on('cheat:executed', () => {
        this.unlock('works-on-my-machine');
      }),
      bus.on('pigeon:spotted', ({ isCourier }) => {
        if (isCourier) this.unlock('avian-carrier');
      }),
      bus.on('zone:entered', ({ districtId, onFoot }) => {
        if (districtId === 'packet-park' && onFoot) {
          this.unlock('touch-grass');
        }
      }),
      bus.on('stunt:jumped', ({ distanceMeters }) => {
        if (distanceMeters >= 8) this.unlock('stunt-packet');
      }),
      bus.on('mission:completed', ({ missionId, mayCompleted }) => {
        if (missionId === 'rough-consensus') this.unlock('rough-consensus');
        if (mayCompleted) this.unlock('may-means-may');
      }),
    );
  }

  getCatalog(): readonly AchievementSpec[] {
    return this.catalog;
  }

  isUnlocked(id: string): boolean {
    return this.save.getData().achievements.includes(id);
  }

  getProgress(): { unlocked: number; total: number } {
    return {
      unlocked: this.save.getData().achievements.length,
      total: this.catalog.length,
    };
  }

  unlock(id: string): boolean {
    const spec = this.catalog.find((a) => a.id === id);
    if (!spec || this.isUnlocked(id)) return false;

    this.save.update((draft) => {
      if (!draft.achievements.includes(id)) {
        draft.achievements.push(id);
      }
      return draft;
    });

    this.bus.emit('achievement:unlocked', {
      id: spec.id,
      title: spec.title,
      icon: spec.icon,
    });
    this.bus.emit('toast:show', {
      message: `🏆 ACHIEVEMENT: ${spec.icon} ${spec.title}`,
    });
    return true;
  }

  destroy(): void {
    for (const off of this.unsubs) off();
    this.unsubs.length = 0;
  }
}
