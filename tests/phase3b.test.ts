import { describe, expect, it } from 'vitest';
import { loadMissions } from '../src/core/ContentLoader';
import { EventBus } from '../src/core/EventBus';
import { SaveSystem, type StorageLike } from '../src/core/SaveSystem';
import { createDefaultSaveData, SaveDataSchema } from '../src/schemas/save';
import {
  buildFixtureSave,
  FIXTURE_NAMES,
  isFixtureName,
} from '../src/dev/fixtures';
import { MissionEngine } from '../src/systems/MissionEngine';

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

describe('Phase 3B: dev-only save fixtures', () => {
  it('recognises only the documented fixture names', () => {
    for (const n of FIXTURE_NAMES) expect(isFixtureName(n)).toBe(true);
    expect(isFixtureName('cheat')).toBe(false);
    expect(isFixtureName(null)).toBe(false);
    expect(isFixtureName('')).toBe(false);
  });

  it('"fresh" wipes the save and every other fixture passes the real save schema', () => {
    const base = createDefaultSaveData();
    expect(buildFixtureSave('fresh', base)).toBeNull();
    for (const n of FIXTURE_NAMES.filter((f) => f !== 'fresh')) {
      const built = buildFixtureSave(n, base);
      expect(built).not.toBeNull();
      expect(() => SaveDataSchema.parse(built)).not.toThrow();
    }
  });

  it('"campaign-6" publishes exactly the first six drafts and unlocks MISSION 007 only', () => {
    const save = new SaveSystem(memStorage());
    const built = buildFixtureSave('campaign-6', save.getData())!;
    save.save(built);
    const missions = new MissionEngine(new EventBus(), save);

    expect(built.completedMissions).toEqual([
      'hello-world',
      'whats-the-address',
      '404-not-found',
      'fast-or-reliable',
      'traffic-jam',
      'rough-consensus',
    ]);
    expect(built.money).toBeGreaterThanOrEqual(3000);
    expect(missions.isUnlocked('three-way-handshake')).toBe(true);
    expect(missions.isUnlocked('traceroute')).toBe(false);
    expect(missions.isUnlocked('request-for-coffee')).toBe(true);
  });

  it('"campaign-all" publishes every draft and is rich enough to try the whole shop', () => {
    const built = buildFixtureSave('campaign-all', createDefaultSaveData())!;
    expect(built.completedMissions.length).toBe(loadMissions().length);
    expect(built.money).toBeGreaterThanOrEqual(20000);
  });

  it('never loses existing progress, never lowers money and never mutates the base save', () => {
    const base = createDefaultSaveData();
    base.money = 50000;
    base.discoveredRfcs = [2119];
    base.completedMissions = ['hello-world'];
    const snapshot = JSON.stringify(base);

    const built = buildFixtureSave('campaign-6', base)!;
    expect(built.money).toBe(50000);
    expect(built.discoveredRfcs).toEqual([2119]);
    expect(built.completedMissions[0]).toBe('hello-world');
    expect(built.completedMissions.filter((id) => id === 'hello-world')).toHaveLength(1);
    expect(JSON.stringify(base)).toBe(snapshot);

    expect(buildFixtureSave('rich', base)!.completedMissions).toEqual(['hello-world']);
  });
});
