import { describe, expect, it } from 'vitest';
import { loadAchievements, loadRfcEntries } from '../src/core/ContentLoader';
import { EventBus } from '../src/core/EventBus';
import { SaveSystem, type StorageLike } from '../src/core/SaveSystem';
import { AchievementSystem } from '../src/systems/AchievementSystem';
import { CheatEngine } from '../src/systems/CheatEngine';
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

describe('Phase 4 Content (RFCs & Achievements)', () => {
  it('validates all 16 authentic RFCs with unique numbers and rfc-editor.org URLs', () => {
    const rfcs = loadRfcEntries();
    expect(rfcs.length).toBe(16);
    const nums = new Set(rfcs.map((r) => r.number));
    expect(nums.size).toBe(16);
    for (const r of rfcs) {
      expect(r.url).toBe(`https://www.rfc-editor.org/rfc/rfc${r.number}`);
    }
  });

  it('validates all 17 MVP achievements with unique IDs', () => {
    const achs = loadAchievements();
    expect(achs.length).toBe(17);
    const ids = new Set(achs.map((a) => a.id));
    expect(ids.size).toBe(17);
  });
});

describe('RfcDexSystem, AchievementSystem & CheatEngine', () => {
  it('discovers RFCs organically from gameplay events and persists them', () => {
    const bus = new EventBus();
    const save = new SaveSystem(memStorage());
    const dex = new RfcDexSystem(bus, save);

    expect(dex.getProgress()).toEqual({ discovered: 0, total: 16 });

    bus.emit('vehicle:entered', {
      vehicleId: 'tcp-classic',
      vehicleName: 'TCP Classic',
      protocolTag: 'TCP',
      hijacked: false,
    });
    bus.emit('pigeon:spotted', { isCourier: true });
    bus.emit('spot:interacted', { spotId: 'spot-cafe-418', kind: 'cafe_418', message: 'Tea' });

    expect(dex.isDiscovered(9293)).toBe(true);
    expect(dex.isDiscovered(1149)).toBe(true);
    expect(dex.isDiscovered(2324)).toBe(true);
    expect(dex.getProgress().discovered).toBe(3);

    // Duplicate discovery returns false and does not duplicate entries
    expect(dex.discover(1149)).toBe(false);
    expect(dex.getProgress().discovered).toBe(3);
  });

  it('validates allowlisted cheat codes, rejects unknown commands, and flags gameplay cheats', () => {
    const bus = new EventBus();
    const save = new SaveSystem(memStorage());
    const dex = new RfcDexSystem(bus, save);
    const achs = new AchievementSystem(bus, save);
    const cheats = new CheatEngine(bus);

    const help = cheats.execute('help');
    expect(help.ok).toBe(true);
    expect(help.output).toContain('RFC1149');

    const bad = cheats.execute('<script>alert(1)</script>');
    expect(bad.ok).toBe(false);
    expect(bad.output).toContain('404 COMMAND NOT FOUND');

    // Cosmetic/humor cheat (418) does NOT flag competitive gameplay cheat lock
    const tea = cheats.execute(' 418 ');
    expect(tea.ok).toBe(true);
    expect(cheats.hasUsedGameplayCheats()).toBe(false);
    expect(dex.isDiscovered(2324)).toBe(true);
    expect(achs.isUnlocked('works-on-my-machine')).toBe(true);

    // Gameplay-altering cheat (MUSTNOT) sets gameplayCheatsUsed flag and unlocks RFC 8174
    const immunity = cheats.execute('mustnot');
    expect(immunity.ok).toBe(true);
    expect(cheats.hasUsedGameplayCheats()).toBe(true);
    expect(dex.isDiscovered(8174)).toBe(true);
  });

  it('unlocks RFC Archaeologist automatically when all 16 RFCs are discovered', () => {
    const bus = new EventBus();
    const save = new SaveSystem(memStorage());
    const dex = new RfcDexSystem(bus, save);
    const achs = new AchievementSystem(bus, save);

    for (const r of dex.getCatalog()) {
      dex.discover(r.number);
    }

    expect(dex.getProgress()).toEqual({ discovered: 16, total: 16 });
    expect(achs.isUnlocked('rfc-archaeologist')).toBe(true);
  });
});
