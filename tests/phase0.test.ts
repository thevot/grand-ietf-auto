import { describe, expect, it } from 'vitest';
import { loadMissions } from '../src/core/ContentLoader';
import { EventBus } from '../src/core/EventBus';
import { SaveSystem, type StorageLike } from '../src/core/SaveSystem';
import { ChaosSystem } from '../src/systems/ChaosSystem';
import { EconomySystem } from '../src/systems/EconomySystem';
import { MissionEngine } from '../src/systems/MissionEngine';
import { WantedSystem } from '../src/systems/WantedSystem';
import { COURIER_PERCH, isPointInWater, RFC_CITY_LAYOUT } from '../src/world/CityMap';

function memStorage(): StorageLike {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => {
      m.set(k, v);
    },
    removeItem: (k) => {
      m.delete(k);
    },
  };
}

describe('Phase 0 hotfix: Bird Mode (RFC 1149 courier pigeon)', () => {
  const bird = loadMissions().find((m) => m.id === 'bird-mode')!;
  const spotObjective = bird.objectives.find((o) => o.id === 'spot-pigeon')!;
  const wp = spotObjective.waypoint!;

  it('perches the courier on dry, open ground inside the mission waypoint ring', () => {
    expect(Math.hypot(COURIER_PERCH.x - wp.x, COURIER_PERCH.y - wp.y)).toBeLessThanOrEqual(wp.radius);
    expect(isPointInWater(COURIER_PERCH.x, COURIER_PERCH.y)).toBe(false);
    for (const b of RFC_CITY_LAYOUT.buildings) {
      const inside =
        Math.abs(COURIER_PERCH.x - b.x) < b.w / 2 && Math.abs(COURIER_PERCH.y - b.y) < b.h / 2;
      expect(inside).toBe(false);
    }
  });

  it('keeps the whole waypoint ring reachable (centre is dry land, not pond)', () => {
    expect(isPointInWater(wp.x, wp.y)).toBe(false);
  });

  it('completes the spot objective when the courier pigeon is sighted', () => {
    const bus = new EventBus();
    const missions = new MissionEngine(bus, new SaveSystem(memStorage()));
    missions.startMission('bird-mode');

    bus.emit('pigeon:spotted', { isCourier: false });
    let snap = missions.getActiveMission()!;
    expect(snap.objectives.find((o) => o.spec.id === 'spot-pigeon')!.status).toBe('pending');

    bus.emit('pigeon:spotted', { isCourier: true });
    snap = missions.getActiveMission()!;
    expect(snap.objectives.find((o) => o.spec.id === 'spot-pigeon')!.status).toBe('completed');
  });
});

describe('Phase 0 hotfix: arrests need 2+ stars and a slower bar', () => {
  it('never busts the player at 1 star, even when pinned for a long time', () => {
    const bus = new EventBus();
    const wanted = new WantedSystem(bus, new SaveSystem(memStorage()));
    wanted.addHeat(1.2);
    expect(wanted.getSnapshot().stars).toBe(1);

    let busted = false;
    for (let i = 0; i < 100; i++) {
      if (wanted.step(100, true, true).busted) busted = true;
    }
    expect(busted).toBe(false);
    expect(wanted.getSnapshot().bustProgress).toBe(0);
  });

  it('still busts at 2 stars, but not before the 2.6s arrest bar fills', () => {
    const bus = new EventBus();
    const wanted = new WantedSystem(bus, new SaveSystem(memStorage()));
    wanted.addHeat(2.2);

    // 2.0s pinned: the old 1.85s bar would already have fired
    for (let i = 0; i < 20; i++) {
      expect(wanted.step(100, true, true).busted).toBe(false);
    }
    let busted = false;
    for (let i = 0; i < 10; i++) {
      if (wanted.step(100, true, true).busted) busted = true;
    }
    expect(busted).toBe(true);
  });

  it('caps pure street brawling at 2 stars', () => {
    const bus = new EventBus();
    const wanted = new WantedSystem(bus, new SaveSystem(memStorage()));
    for (let i = 0; i < 12; i++) {
      bus.emit('npc:punched', { archetype: 'citizen' });
    }
    expect(wanted.getSnapshot().stars).toBe(2);
  });
});

describe('Phase 0 hotfix: props wrecked by NPC traffic are not the player\'s fault', () => {
  it('awards no chaos and no cash when an NPC vehicle smashes a prop', () => {
    const bus = new EventBus();
    const save = new SaveSystem(memStorage());
    const chaos = new ChaosSystem(bus, save);
    const economy = new EconomySystem(bus, save);
    const startMoney = economy.getBalance();

    bus.emit('prop:hit', { propType: 'hydrant', broken: true, byPlayer: false });
    bus.emit('prop:hit', { propType: 'trash', broken: false, byPlayer: false });
    expect(chaos.getSnapshot().score).toBe(0);
    expect(economy.getBalance()).toBe(startMoney);

    bus.emit('prop:hit', { propType: 'trash', broken: false, byPlayer: true });
    expect(chaos.getSnapshot().score).toBe(45);
    expect(economy.getBalance()).toBe(startMoney + 15);
  });

  it('counts hits without an explicit flag as the player\'s (backward compatible)', () => {
    const bus = new EventBus();
    const chaos = new ChaosSystem(bus, new SaveSystem(memStorage()));
    bus.emit('prop:hit', { propType: 'hydrant', broken: true });
    expect(chaos.getSnapshot().score).toBe(120);
  });
});

describe('Phase 0 hotfix: one-click mission retry after failure', () => {
  it('remembers the failed draft and forgets it once it is restarted', () => {
    const bus = new EventBus();
    const missions = new MissionEngine(bus, new SaveSystem(memStorage()));
    expect(missions.getLastFailedMissionId()).toBeNull();

    missions.startMission('hello-world');
    bus.emit('wanted:busted', { fine: 50, maxStars: 2 });
    expect(missions.getActiveMission()).toBeNull();
    expect(missions.getLastFailedMissionId()).toBe('hello-world');

    missions.startMission('hello-world');
    expect(missions.getLastFailedMissionId()).toBeNull();
    expect(missions.getActiveMission()?.spec.id).toBe('hello-world');
  });
});
