import { describe, expect, it } from 'vitest';
import { loadMissions } from '../src/core/ContentLoader';
import { EventBus } from '../src/core/EventBus';
import { SaveSystem, type StorageLike } from '../src/core/SaveSystem';
import { AchievementSystem } from '../src/systems/AchievementSystem';
import { EconomySystem } from '../src/systems/EconomySystem';
import { MissionEngine } from '../src/systems/MissionEngine';
import { RfcDexSystem } from '../src/systems/RfcDexSystem';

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

describe('Mission Content & BCP 14 MissionEngine', () => {
  it('validates all 16 data-driven missions (14 main + 2 repeatable side) with MUST, SHOULD, MAY', () => {
    const missions = loadMissions();
    expect(missions.length).toBe(16);
    expect(missions.filter((m) => m.category === 'main').length).toBe(14);
    expect(missions.filter((m) => m.category === 'side' && m.repeatable).length).toBe(2);

    for (const m of missions) {
      const levels = new Set(m.objectives.map((o) => o.level));
      expect(levels.has('MUST')).toBe(true);
      expect(levels.has('SHOULD')).toBe(true);
      expect(levels.has('MAY')).toBe(true);
    }
  });

  it('completes a mission with full SHOULD + MAY bonus, paying cash and unlocking RFCs & MAY Means MAY', () => {
    const bus = new EventBus();
    const save = new SaveSystem(memStorage());
    const economy = new EconomySystem(bus, save);
    const rfcDex = new RfcDexSystem(bus, save);
    const achievements = new AchievementSystem(bus, save);
    const missions = new MissionEngine(bus, save);

    const startBalance = economy.getBalance();
    expect(missions.startMission('hello-world')).toBe(true);
    expect(missions.getActiveMission()?.spec.id).toBe('hello-world');

    // Complete optional MAY objective (visit DNS Square)
    bus.emit('zone:entered', {
      districtId: 'dns-square',
      districtName: 'DNS SQUARE',
      subtitle: 'Plaza',
    });

    // Reach MUST delivery waypoint at 200 OK Diner (2900, 640)
    missions.notifyPosition(2900, 640);

    expect(missions.getActiveMission()).toBeNull();
    expect(missions.isCompleted('hello-world')).toBe(true);
    // Base reward $200 + $100 MAY bonus = +$300
    expect(economy.getBalance()).toBe(startBalance + 300);
    expect(rfcDex.isDiscovered(2119)).toBe(true);
    expect(rfcDex.isDiscovered(1122)).toBe(true);
    expect(achievements.isUnlocked('may-means-may')).toBe(true);
  });

  it('allows mission success with reduced payout when a SHOULD recommendation is violated', () => {
    const bus = new EventBus();
    const save = new SaveSystem(memStorage());
    const economy = new EconomySystem(bus, save);
    const missions = new MissionEngine(bus, save);

    const startBalance = economy.getBalance();
    missions.startMission('hello-world');

    // Exceed 35 HP damage threshold -> SHOULD violated, mission still continues!
    bus.emit('vehicle:damaged', {
      vehicleId: 'tcp-classic',
      amount: 45,
      integrity: 105,
      maxIntegrity: 150,
    });
    const active = missions.getActiveMission();
    expect(active).not.toBeNull();
    expect(active?.objectives.find((o) => o.spec.level === 'SHOULD')?.status).toBe('violated');

    // Complete MUST anyway -> succeeds at 70% reward ($140) without MAY bonus
    missions.notifyPosition(2900, 640);
    expect(missions.isCompleted('hello-world')).toBe(true);
    expect(economy.getBalance()).toBe(startBalance + 140);
  });

  it('fails cleanly on busted and supports sequential MUST waypoints + voluntary abandon', () => {
    const bus = new EventBus();
    const save = new SaveSystem(memStorage());
    const missions = new MissionEngine(bus, save);

    missions.startMission('whats-the-address');
    expect(missions.getActiveWaypoint()?.objectiveId).toBe('query-dns');

    // Interacting with DNS Kiosk advances waypoint to 404 Store
    bus.emit('spot:interacted', { spotId: 'spot-dns', kind: 'dns_kiosk', message: 'DNS OK' });
    expect(missions.getActiveWaypoint()?.objectiveId).toBe('find-404');

    // Getting busted fails active mission cleanly
    let failed = false;
    bus.on('mission:failed', () => {
      failed = true;
    });
    bus.emit('wanted:busted', { fine: 50, maxStars: 2 });
    expect(failed).toBe(true);
    expect(missions.getActiveMission()).toBeNull();

    // Voluntary abandon restores Free Roam cleanly
    missions.startMission('whats-the-address');
    missions.abandonActiveMission();
    expect(missions.getActiveMission()).toBeNull();
  });

  it('unlocks Rough Consensus trophy and RFC 7282 upon completing the main finale', () => {
    const bus = new EventBus();
    const save = new SaveSystem(memStorage());
    const rfcDex = new RfcDexSystem(bus, save);
    const achievements = new AchievementSystem(bus, save);
    const missions = new MissionEngine(bus, save);

    missions.startMission('rough-consensus');
    bus.emit('spot:interacted', { spotId: 'spot-dns', kind: 'dns_kiosk', message: 'OK' });
    bus.emit('spot:interacted', { spotId: 'spot-cafe-418', kind: 'cafe_418', message: 'Tea' });
    bus.emit('spot:interacted', { spotId: 'spot-coffee-ietf', kind: 'coffee_machine', message: 'Coffee' });

    expect(missions.isCompleted('rough-consensus')).toBe(true);
    expect(rfcDex.isDiscovered(7282)).toBe(true);
    expect(achievements.isUnlocked('rough-consensus')).toBe(true);
  });
});
