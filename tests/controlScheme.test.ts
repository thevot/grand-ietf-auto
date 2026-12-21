import { describe, expect, it } from 'vitest';
import { GAME_CONFIG } from '../src/core/Config';
import { SaveSystem, type StorageLike } from '../src/core/SaveSystem';
import { migrateControlScheme } from '../src/core/settingsMigration';
import { createDefaultSaveData } from '../src/schemas/save';
import { computeOnFootStep, FOOT_TURN_RATE_RAD } from '../src/world/FootPhysics';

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

describe('On-foot control scheme: GTA 1 tank controls are the default', () => {
  it('a brand new save uses TANK controls and still needs its one-time review', () => {
    const fresh = createDefaultSaveData();
    expect(fresh.settings.onFootControlMode).toBe('tank');
    expect(fresh.settings.controlSchemeReviewed).toBe(false);
  });

  it('puts an old save left on SCREEN-RELATIVE back to TANK exactly once', () => {
    const data = createDefaultSaveData();
    data.settings.onFootControlMode = 'screen';

    const first = migrateControlScheme(data);
    expect(first.changed).toBe(true);
    expect(first.data.settings.onFootControlMode).toBe('tank');
    expect(first.data.settings.controlSchemeReviewed).toBe(true);
    // the input is never mutated
    expect(data.settings.onFootControlMode).toBe('screen');

    // The player now deliberately picks SCREEN-RELATIVE: it must be respected from now on
    const chosen = structuredClone(first.data);
    chosen.settings.onFootControlMode = 'screen';
    const second = migrateControlScheme(chosen);
    expect(second.changed).toBe(false);
    expect(second.data).toBe(chosen);
    expect(second.data.settings.onFootControlMode).toBe('screen');
  });

  it('keeps every other setting untouched', () => {
    const data = createDefaultSaveData();
    data.settings.onFootControlMode = 'screen';
    data.settings.sfxVolume = 0.2;
    data.settings.reducedMotion = true;
    const { data: next } = migrateControlScheme(data);
    expect(next.settings.sfxVolume).toBe(0.2);
    expect(next.settings.reducedMotion).toBe(true);
    expect(next.money).toBe(data.money);
  });

  it('loads a save written before this setting existed and migrates it cleanly', () => {
    const storage = memStorage();
    storage.setItem(
      GAME_CONFIG.SAVE_STORAGE_KEY,
      JSON.stringify({ schemaVersion: 1, settings: { onFootControlMode: 'screen' } }),
    );
    const save = new SaveSystem(storage);
    expect(save.getData().settings.controlSchemeReviewed).toBe(false);
    const { data, changed } = migrateControlScheme(save.getData());
    expect(changed).toBe(true);
    save.save(data);
    expect(new SaveSystem(storage).getData().settings.onFootControlMode).toBe('tank');
    expect(new SaveSystem(storage).getData().settings.controlSchemeReviewed).toBe(true);
  });

  it('tank mode: Left/Right only rotate, Up walks along the facing direction, Down walks backwards', () => {
    const facingSouth = Math.PI / 2;

    const left = computeOnFootStep({ angle: facingSouth, turnInput: -1, moveInput: 0, controlMode: 'tank' });
    expect(left.angle).toBeCloseTo(facingSouth - FOOT_TURN_RATE_RAD, 6); // counter-clockwise
    expect(left.vx).toBeCloseTo(0, 6);
    expect(left.vy).toBeCloseTo(0, 6);

    const right = computeOnFootStep({ angle: facingSouth, turnInput: 1, moveInput: 0, controlMode: 'tank' });
    expect(right.angle).toBeCloseTo(facingSouth + FOOT_TURN_RATE_RAD, 6); // clockwise
    expect(right.speed).toBe(0);

    // Facing south, Up walks SOUTH (+y) on screen: it follows the character, not the screen
    const up = computeOnFootStep({ angle: facingSouth, turnInput: 0, moveInput: 1, controlMode: 'tank' });
    expect(up.vy).toBeGreaterThan(2.5);
    expect(Math.abs(up.vx)).toBeLessThan(1e-6);

    // Facing east, Up walks EAST
    const east = computeOnFootStep({ angle: 0, turnInput: 0, moveInput: 1, controlMode: 'tank' });
    expect(east.vx).toBeGreaterThan(2.5);

    const back = computeOnFootStep({ angle: facingSouth, turnInput: 0, moveInput: -1, controlMode: 'tank' });
    expect(back.vy).toBeLessThan(0);
  });

  it('treats an unspecified control mode as TANK, never as screen-relative', () => {
    const step = computeOnFootStep({ angle: Math.PI / 2, turnInput: -1, moveInput: 0 });
    expect(step.vx).toBe(0);
    expect(step.vy).toBe(0);
    expect(step.angle).toBeLessThan(Math.PI / 2);
  });
});
