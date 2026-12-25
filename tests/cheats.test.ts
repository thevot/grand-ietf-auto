import { describe, expect, it } from 'vitest';
import { EventBus } from '../src/core/EventBus';
import { SaveSystem, type StorageLike } from '../src/core/SaveSystem';
import { ChaosSystem } from '../src/systems/ChaosSystem';
import { CHEAT_CATALOG, CheatEngine } from '../src/systems/CheatEngine';
import { MissionEngine } from '../src/systems/MissionEngine';
import { computeOnFootStep } from '../src/world/FootPhysics';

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

describe('cheat catalog', () => {
  it('blocks records only for the codes that change the game', () => {
    const blocking = CHEAT_CATALOG.filter((c) => c.altersGameplay).map((c) => c.code);
    expect(blocking).toEqual([
      '127.0.0.1',
      '200OK',
      '404',
      'LOOPBACK',
      'LEGACY',
      'MAYHEM',
      'REBOOT',
      'RUNNINGCODE',
      'MUSTNOT',
    ]);
  });

  it('accepts the newer codes in any case and lists them in HELP', () => {
    const cheats = new CheatEngine(new EventBus());
    expect(cheats.execute('nohats')).toMatchObject({ ok: true, code: 'NOHATS' });
    expect(cheats.hasUsedGameplayCheats()).toBe(false);
    expect(cheats.execute('RunningCode')).toMatchObject({ ok: true, code: 'RUNNINGCODE' });
    expect(cheats.hasUsedGameplayCheats()).toBe(true);
    const help = cheats.execute('help').output;
    for (const code of ['LOOPBACK', 'LEGACY', 'MAYHEM', 'RUNNINGCODE', 'NOHATS']) {
      expect(help).toContain(code);
    }
  });
});

describe('MAYHEM', () => {
  it('doubles the points and the combo time, keeping the share of time already left', () => {
    const chaos = new ChaosSystem(new EventBus(), new SaveSystem(memStorage()));
    chaos.registerAction('PROP SMASH', 25, false);
    chaos.step(2750);
    chaos.setMayhem(true);
    expect(chaos.getSnapshot().timerRatio).toBeCloseTo(0.5);

    chaos.registerAction('PROP SMASH', 25, false);
    expect(chaos.getSnapshot()).toMatchObject({
      score: 75,
      lastAction: '+50 PROP SMASH',
      timerRatio: 1,
    });
    chaos.step(6000); // longer than the usual window
    expect(chaos.getSnapshot().score).toBe(75);

    chaos.setMayhem(false);
    expect(chaos.getSnapshot().timerRatio).toBeCloseTo(5000 / 11000);
    chaos.step(2600);
    expect(chaos.getSnapshot().score).toBe(0);
  });
});

describe('RUNNINGCODE on foot', () => {
  it('walks a quarter faster', () => {
    const walk = { angle: 0, turnInput: 0, moveInput: 1, controlMode: 'tank' as const };
    expect(computeOnFootStep({ ...walk, speedBoost: 1.25 }).speed).toBeCloseTo(
      computeOnFootStep(walk).speed * 1.25,
    );
  });
});

describe('LOOPBACK origin', () => {
  it('is where the active draft began, and nothing without one', () => {
    const missions = new MissionEngine(new EventBus(), new SaveSystem(memStorage()));
    expect(missions.getStartPoint()).toBeNull();
    expect(missions.startMission('hello-world', { startX: 100, startY: 200 })).toBe(true);
    expect(missions.getStartPoint()).toEqual({ x: 100, y: 200 });
    missions.abandonActiveMission();
    expect(missions.getStartPoint()).toBeNull();
  });
});
