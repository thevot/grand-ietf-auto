import { describe, expect, it } from 'vitest';
import { EventBus } from '../src/core/EventBus';
import { SaveSystem, type StorageLike } from '../src/core/SaveSystem';
import { ChaosSystem } from '../src/systems/ChaosSystem';
import { EconomySystem } from '../src/systems/EconomySystem';
import { SpontaneousEventSystem } from '../src/systems/SpontaneousEventSystem';
import { WantedSystem } from '../src/systems/WantedSystem';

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

describe('WantedSystem (Network Enforcement 5 Stars)', () => {
  it('escalates stars on hijack and patrol ram, decays when evading, and awards Escape Bonus', () => {
    const bus = new EventBus();
    const save = new SaveSystem(memStorage());
    const wanted = new WantedSystem(bus, save);

    let escapedBonus = 0;
    bus.on('wanted:escaped', ({ bonusPoints }) => {
      escapedBonus = bonusPoints;
    });

    bus.emit('vehicle:entered', {
      vehicleId: 'tcp-classic',
      vehicleName: 'TCP Classic',
      protocolTag: 'TCP',
      hijacked: true,
    });
    expect(wanted.getSnapshot().stars).toBe(1);
    expect(wanted.getSnapshot().label).toBe('WARNING');

    bus.emit('patrol:rammed', { impactSpeed: 6 });
    expect(wanted.getSnapshot().stars).toBe(2);
    expect(wanted.getSnapshot().label).toBe('PROTOCOL VIOLATION');

    // Out of sight for 5 seconds -> enters evading state
    for (let i = 0; i < 10; i++) {
      wanted.step(500, false, false);
    }
    expect(wanted.getSnapshot().evading).toBe(true);

    // Continue evading until heat fully clears
    for (let i = 0; i < 40; i++) {
      wanted.step(500, false, false);
    }
    expect(wanted.getSnapshot().stars).toBe(0);
    expect(escapedBonus).toBeGreaterThan(400);
    expect(save.getData().records.longestChaseSeconds).toBeGreaterThan(0);
  });

  it('busts player when pinned by patrol, deducts bounded fine, and clears stars', () => {
    const bus = new EventBus();
    const save = new SaveSystem(memStorage());
    const wanted = new WantedSystem(bus, save);
    const economy = new EconomySystem(bus, save);

    let bustedFine = -1;
    bus.on('wanted:busted', ({ fine }) => {
      bustedFine = fine;
    });

    wanted.addHeat(2.2);
    expect(wanted.getSnapshot().stars).toBe(2);

    // Pin for ~3 seconds -> triggers NON-COMPLIANT busted (arrest bar needs 2.6s)
    let busted = false;
    for (let i = 0; i < 30; i++) {
      if (wanted.step(120, true, true).busted) {
        busted = true;
        break;
      }
    }

    expect(busted).toBe(true);
    expect(wanted.getSnapshot().stars).toBe(0);
    expect(bustedFine).toBe(75);
    expect(economy.getBalance()).toBe(75); // 150 default - 75 fine
  });

  it('drops stars when vehicle is resprayed at 503 Garage', () => {
    const bus = new EventBus();
    const save = new SaveSystem(memStorage());
    const wanted = new WantedSystem(bus, save);

    wanted.addHeat(3.4);
    expect(wanted.getSnapshot().stars).toBe(3);

    bus.emit('vehicle:resprayed', { vehicleId: 'quic-gt', colorHex: '#4cc9f0', cost: 50 });
    expect(wanted.getSnapshot().stars).toBe(1);
  });
});

describe('ChaosSystem & EconomySystem', () => {
  it('chains drifts, stunts, and routing loops into multiplied combos and pays cash', () => {
    const bus = new EventBus();
    const save = new SaveSystem(memStorage());
    const chaos = new ChaosSystem(bus, save);
    const economy = new EconomySystem(bus, save);
    const initialMoney = economy.getBalance();

    bus.emit('drift:ended', { vehicleId: 'udp-buggy', points: 100, durationMs: 800 });
    bus.emit('stunt:jumped', { vehicleId: 'udp-buggy', distanceMeters: 10, points: 250 });
    bus.emit('chaos:routing_loop', { blockId: 'n_1_0' });

    const live = chaos.getSnapshot();
    expect(live.score).toBe(850);
    expect(live.multiplier).toBe(3);

    // Deliberately confirm hitting pedestrians adds ZERO chaos points (GDD §11)
    bus.emit('npc:hit', {
      archetype: 'citizen',
      vehicleId: 'udp-buggy',
      impactSpeed: 7,
      byPlayer: true,
    });
    expect(chaos.getSnapshot().score).toBe(850);

    // Expire combo timer -> banks 850 * 3 = 2550 points & awards cash
    chaos.step(6000);
    expect(chaos.getSnapshot().score).toBe(0);
    expect(save.getData().records.bestComboScore).toBe(2550);
    expect(economy.getBalance()).toBeGreaterThan(initialMoney);
  });
});

describe('SpontaneousEventSystem', () => {
  it('triggers one temporary localized city event at a time and cleans up after duration', () => {
    const bus = new EventBus();
    const events = new SpontaneousEventSystem(bus, 1000);

    const started: string[] = [];
    const ended: string[] = [];
    bus.on('city_event:started', ({ id }) => started.push(id));
    bus.on('city_event:ended', ({ id }) => ended.push(id));

    expect(events.getActiveEvent()).toBeNull();
    events.step(1100);
    expect(events.getActiveEvent()?.def.id).toBe('packet_storm');
    expect(started).toEqual(['packet_storm']);

    events.step(35000);
    expect(events.getActiveEvent()).toBeNull();
    expect(ended).toEqual(['packet_storm']);
  });
});

describe('records after gameplay cheats (GDD §21)', () => {
  it('still pays the combo and the escape, but records neither', () => {
    const bus = new EventBus();
    const save = new SaveSystem(memStorage());
    const chaos = new ChaosSystem(bus, save, () => false);
    const wanted = new WantedSystem(bus, save, () => false);
    const economy = new EconomySystem(bus, save);
    const initialMoney = economy.getBalance();
    let escaped = 0;
    bus.on('wanted:escaped', ({ bonusPoints }) => (escaped = bonusPoints));

    bus.emit('drift:ended', { vehicleId: 'udp-buggy', points: 100, durationMs: 800 });
    chaos.step(6000);
    bus.emit('patrol:rammed', { impactSpeed: 6 });
    for (let i = 0; i < 60; i++) wanted.step(500, false, false);

    expect(economy.getBalance()).toBeGreaterThan(initialMoney);
    expect(escaped).toBeGreaterThan(0);
    expect(save.getData().records.bestComboScore).toBe(0);
    expect(save.getData().records.longestChaseSeconds).toBe(0);
  });
});
