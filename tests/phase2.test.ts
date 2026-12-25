import { describe, expect, it } from 'vitest';
import { getVehicleSpecById, loadMissions } from '../src/core/ContentLoader';
import { EventBus } from '../src/core/EventBus';
import { SaveSystem, type StorageLike } from '../src/core/SaveSystem';
import { createDefaultSaveData } from '../src/schemas/save';
import { EconomySystem } from '../src/systems/EconomySystem';
import {
  applyUpgrades,
  computeStandardsPoints,
  ProgressionSystem,
  rankIndexForPoints,
  RANKS,
  UPGRADES,
  upgradePrice,
} from '../src/systems/ProgressionSystem';
import { GAME_CONFIG } from '../src/core/Config';
import { isPointInWater, RFC_CITY_LAYOUT, spotWorksFromVehicle } from '../src/world/CityMap';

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

function setup() {
  const bus = new EventBus();
  const save = new SaveSystem(memStorage());
  const economy = new EconomySystem(bus, save);
  const progression = new ProgressionSystem(bus, save, economy);
  return { bus, save, economy, progression };
}

function publish(save: SaveSystem, ...ids: string[]): void {
  save.update((draft) => {
    for (const id of ids) {
      if (!draft.completedMissions.includes(id)) draft.completedMissions.push(id);
    }
    return draft;
  });
}

const MAINS = ['hello-world', 'whats-the-address', '404-not-found', 'fast-or-reliable', 'traffic-jam', 'rough-consensus'];

function completed(
  bus: EventBus,
  missionId: string,
  shouldRespected: boolean,
  mayCompleted: boolean,
): void {
  // reward 0 so the economy only reacts to the Verified bonus, never to the (fake) mission payout
  bus.emit('mission:completed', {
    missionId,
    title: missionId,
    reward: 0,
    shouldRespected,
    mayCompleted,
    unlocksRfc: [],
  });
}

describe('Phase 2: Standards Track rank', () => {
  it('turns published drafts, side jobs and chaos into standards points and a rank', () => {
    const catalog = loadMissions();
    const data = createDefaultSaveData();
    expect(computeStandardsPoints(data, catalog)).toBe(0);
    expect(rankIndexForPoints(0)).toBe(0);

    data.completedMissions = ['hello-world', 'whats-the-address'];
    expect(computeStandardsPoints(data, catalog)).toBe(200);
    expect(RANKS[rankIndexForPoints(200)]!.name).toBe('WG DRAFT');

    data.completedMissions = MAINS.slice(0, 4);
    expect(RANKS[rankIndexForPoints(computeStandardsPoints(data, catalog))]!.name).toBe(
      'PROPOSED STANDARD',
    );

    data.completedMissions = [...MAINS, 'request-for-coffee', 'bird-mode'];
    data.progress.lifetimeChaos = 30000; // +150 points
    expect(computeStandardsPoints(data, catalog)).toBe(600 + 50 + 150);
    expect(RANKS[rankIndexForPoints(800)]!.name).toBe('INTERNET STANDARD');
  });

  it('credits older saves automatically and shows a progress label', () => {
    const { save, progression } = setup();
    expect(progression.getRankLabel()).toBe('INDIVIDUAL DRAFT · 0/150 SP');
    publish(save, 'hello-world', 'whats-the-address');
    expect(progression.getRank().name).toBe('WG DRAFT');
    expect(progression.getRankLabel()).toBe('WG DRAFT · 200/400 SP');

    save.update((d) => {
      d.completedMissions.push(...MAINS.slice(2), 'bird-mode', 'request-for-coffee');
      d.progress.lifetimeChaos = 30000;
      return d;
    });
    expect(progression.getRankLabel()).toBe('INTERNET STANDARD · MAX');
  });

  it('announces each rank-up once, and again after a save reset', () => {
    const { bus, save, progression } = setup();
    const ranks: string[] = [];
    bus.on('progress:rank', ({ rankName }) => ranks.push(rankName));

    publish(save, 'hello-world', 'whats-the-address');
    completed(bus, 'whats-the-address', false, false);
    expect(ranks).toEqual(['WG DRAFT']);
    completed(bus, 'whats-the-address', false, false);
    expect(ranks).toEqual(['WG DRAFT']);

    save.reset();
    bus.emit('world:reset', { reason: 'progress-reset' });
    expect(progression.getRank().name).toBe('INDIVIDUAL DRAFT');
    publish(save, 'hello-world', 'whats-the-address');
    completed(bus, 'whats-the-address', false, false);
    expect(ranks).toEqual(['WG DRAFT', 'WG DRAFT']);
  });

  it('counts banked chaos toward lifetime progress', () => {
    const { bus, save } = setup();
    bus.emit('chaos:banked', { totalPoints: 1234, cashAwarded: 50, isNewRecord: false });
    bus.emit('chaos:banked', { totalPoints: 766, cashAwarded: 20, isNewRecord: false });
    expect(save.getData().progress.lifetimeChaos).toBe(2000);
  });
});

describe('Phase 2: Errata (Reported / Verified)', () => {
  it('marks a published draft Reported until every SHOULD and MAY has been satisfied', () => {
    const { bus, save, progression } = setup();
    expect(progression.getErratumStatus('hello-world')).toBe('none');

    publish(save, 'hello-world');
    completed(bus, 'hello-world', true, false);
    expect(progression.getErratumStatus('hello-world')).toBe('reported');
    expect(progression.getMedal('hello-world')).toEqual({ should: true, may: false });

    // Medals merge across runs: SHOULD from run 1, MAY from run 2 -> Verified
    completed(bus, 'hello-world', false, true);
    expect(progression.getErratumStatus('hello-world')).toBe('verified');
  });

  it('pays a one-time +25% bonus on first Verified, never downgrades, and never pays twice', () => {
    const { bus, save, economy } = setup();
    const bonuses: number[] = [];
    bus.on('progress:verified', ({ bonus }) => bonuses.push(bonus));
    publish(save, 'hello-world');
    const before = economy.getBalance();

    completed(bus, 'hello-world', true, true);
    const hello = loadMissions().find((m) => m.id === 'hello-world')!;
    expect(bonuses).toEqual([Math.round(hello.reward * 0.25)]);
    expect(economy.getBalance()).toBe(before + Math.round(hello.reward * 0.25));

    completed(bus, 'hello-world', false, false);
    completed(bus, 'hello-world', true, true);
    expect(bonuses).toHaveLength(1);
    expect(save.getData().medals['hello-world']).toEqual({ should: true, may: true });
  });

  it('counts completed side jobs for the rank', () => {
    const { bus, save } = setup();
    publish(save, 'request-for-coffee');
    completed(bus, 'request-for-coffee', true, true);
    completed(bus, 'request-for-coffee', true, true);
    expect(save.getData().progress.sideJobsDone).toBe(2);
  });
});

describe('Phase 2: 503 Garage tuning upgrades', () => {
  const tcp = getVehicleSpecById('tcp-classic');

  it('applies TLS Armor, Jumbo Frames and BBR Engine without touching the base spec', () => {
    const snapshot = JSON.stringify(tcp);
    const armored = applyUpgrades(tcp, ['tls-armor']);
    expect(armored.maxIntegrity).toBe(Math.round(tcp.maxIntegrity * 1.35));

    const grippy = applyUpgrades(tcp, ['jumbo-frames']);
    expect(grippy.normalGrip).toBeCloseTo(tcp.normalGrip - 0.05, 5);

    const fast = applyUpgrades(tcp, ['bbr-engine']);
    expect(fast.maxSpeed).toBeCloseTo(tcp.maxSpeed * 1.08, 2);
    expect(fast.acceleration).toBeCloseTo(tcp.acceleration * 1.12, 2);

    const all = applyUpgrades(tcp, UPGRADES.map((u) => u.id));
    expect(all.maxIntegrity).toBe(armored.maxIntegrity);
    expect(all.normalGrip).toBe(grippy.normalGrip);
    expect(all.maxSpeed).toBe(fast.maxSpeed);

    expect(JSON.stringify(tcp)).toBe(snapshot);
    expect(applyUpgrades(tcp, [])).toEqual(tcp);
  });

  it('never lets grip drop below the physical floor', () => {
    const slippery = { ...tcp, normalGrip: 0.56 };
    expect(applyUpgrades(slippery, ['jumbo-frames']).normalGrip).toBe(0.55);
  });

  it('prices upgrades per model: buggies are cheap, the QUIC GT is not', () => {
    const tls = UPGRADES.find((u) => u.id === 'tls-armor')!;
    expect(upgradePrice('udp-buggy', tls)).toBe(360);
    expect(upgradePrice('tcp-classic', tls)).toBe(400);
    expect(upgradePrice('packet-van', tls)).toBe(480);
    expect(upgradePrice('quic-gt', tls)).toBe(600);
  });

  it('charges money, remembers the purchase and announces it', () => {
    const { bus, save, economy, progression } = setup();
    const events: string[] = [];
    bus.on('upgrade:purchased', ({ vehicleId, upgradeId }) => events.push(`${vehicleId}:${upgradeId}`));

    expect(progression.buyUpgrade('tcp-classic', 'tls-armor')).toEqual({ ok: false, reason: 'funds' });
    economy.addMoney(1000, 'test');
    const before = economy.getBalance();

    const result = progression.buyUpgrade('tcp-classic', 'tls-armor');
    expect(result).toEqual({ ok: true, cost: 400 });
    expect(economy.getBalance()).toBe(before - 400);
    expect(progression.getOwnedUpgrades('tcp-classic')).toEqual(['tls-armor']);
    expect(save.getData().upgrades['tcp-classic']).toEqual(['tls-armor']);
    expect(events).toEqual(['tcp-classic:tls-armor']);

    expect(progression.buyUpgrade('tcp-classic', 'tls-armor')).toEqual({ ok: false, reason: 'owned' });
    expect(progression.getOwnedUpgrades('udp-buggy')).toEqual([]);
    expect(progression.buyUpgrade('tcp-classic', 'nope')).toEqual({ ok: false, reason: 'unknown' });
  });

  it('gates stronger upgrades behind rank, even for rich players', () => {
    const { bus, save, economy, progression } = setup();
    economy.addMoney(20000, 'test');

    expect(progression.buyUpgrade('tcp-classic', 'jumbo-frames')).toEqual({ ok: false, reason: 'rank' });
    expect(progression.buyUpgrade('tcp-classic', 'bbr-engine')).toEqual({ ok: false, reason: 'rank' });

    publish(save, ...MAINS.slice(0, 2));
    completed(bus, 'whats-the-address', true, true);
    expect(progression.buyUpgrade('tcp-classic', 'jumbo-frames').ok).toBe(true);
    expect(progression.buyUpgrade('tcp-classic', 'bbr-engine')).toEqual({ ok: false, reason: 'rank' });

    publish(save, ...MAINS.slice(0, 4));
    expect(progression.buyUpgrade('tcp-classic', 'bbr-engine').ok).toBe(true);
  });

  it('does not charge anything when a purchase is refused', () => {
    const { economy, progression } = setup();
    economy.addMoney(300, 'test');
    const before = economy.getBalance();
    progression.buyUpgrade('quic-gt', 'tls-armor');
    expect(economy.getBalance()).toBe(before);
  });
});

describe('Phase 2: save compatibility and new places', () => {
  it('loads a pre-Phase-2 save and fills in empty progression data', () => {
    const storage = memStorage();
    storage.setItem(
      GAME_CONFIG.SAVE_STORAGE_KEY,
      JSON.stringify({ schemaVersion: 1, money: 900, completedMissions: ['hello-world'] }),
    );
    const save = new SaveSystem(storage);
    expect(save.getData().money).toBe(900);
    expect(save.getData().progress).toEqual({ sideJobsDone: 0, lifetimeChaos: 0 });
    expect(save.getData().medals).toEqual({});
    expect(save.getData().upgrades).toEqual({});
  });

  it('places the tuning shop next to the garage and the proxy wash by Proxy Plaza, on dry open ground', () => {
    const shop = RFC_CITY_LAYOUT.interactiveSpots.find((s) => s.id === 'spot-garage-shop')!;
    const wash = RFC_CITY_LAYOUT.interactiveSpots.find((s) => s.id === 'spot-proxy-wash')!;
    const garage = RFC_CITY_LAYOUT.interactiveSpots.find((s) => s.kind === 'garage_503')!;
    expect(shop.kind).toBe('garage_shop');
    expect(wash.kind).toBe('proxy_wash');
    expect(Math.hypot(shop.x - garage.x, shop.y - garage.y)).toBeLessThan(200);
    // The garage pad and the shop must be distinguishable so the nearest spot wins cleanly
    expect(Math.hypot(shop.x - garage.x, shop.y - garage.y)).toBeGreaterThan(90);

    for (const spot of [shop, wash]) {
      expect(isPointInWater(spot.x, spot.y)).toBe(false);
      for (const b of RFC_CITY_LAYOUT.buildings) {
        const inside =
          Math.abs(spot.x - b.x) < b.w / 2 + 10 && Math.abs(spot.y - b.y) < b.h / 2 + 10;
        expect(inside).toBe(false);
      }
    }
  });

  it('lets the garage, shop and proxy wash be used from inside a car, but not a phone or kiosk', () => {
    expect(spotWorksFromVehicle('garage_503')).toBe(true);
    expect(spotWorksFromVehicle('garage_shop')).toBe(true);
    expect(spotWorksFromVehicle('proxy_wash')).toBe(true);
    expect(spotWorksFromVehicle('phone_booth')).toBe(false);
    expect(spotWorksFromVehicle('dns_kiosk')).toBe(false);
  });
});
