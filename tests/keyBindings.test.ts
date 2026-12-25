import { afterEach, describe, expect, it } from 'vitest';
import {
  actionForEvent,
  applyKeyBindings,
  DEFAULT_BINDINGS,
  describeKey,
  effectiveBindings,
  isReservedKey,
  KEY_ACTIONS,
  rebind,
  withKeys,
  type KeyAction,
} from '../src/core/keyBindings';

const T = describeKey(84, 't');
const labels = (keys: ReturnType<typeof effectiveBindings>, action: KeyAction) =>
  keys[action].map((k) => k.label);

afterEach(() => applyKeyBindings());

describe('key bindings', () => {
  it('give every action its keys, and no key to two actions', () => {
    const keys = effectiveBindings();
    expect(Object.keys(keys)).toEqual(KEY_ACTIONS.map((action) => action.id));
    expect(keys).toEqual(DEFAULT_BINDINGS);
    const codes = Object.values(keys)
      .flat()
      .map((k) => k.code);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('name keys by the keyboard layout, and symbols by what they type', () => {
    expect(describeKey(87, 'w')).toEqual({ code: 87, label: 'W' });
    expect(describeKey(87, 'ц')).toEqual({ code: 87, label: 'W' });
    expect(describeKey(49, '!')).toEqual({ code: 49, label: '1' });
    expect(describeKey(97, '1')).toEqual({ code: 97, label: 'NUM 1' });
    expect(describeKey(192, 'ò')).toEqual({ code: 192, label: 'Ò' });
    expect(describeKey(38, 'ArrowUp').label).toBe('↑');
    expect(describeKey(186, 'Dead').label).toBe('KEY 186');
  });

  it('keep the keys of the menu, the browser and the system', () => {
    for (const code of [0, 17, 18, 27, 91, 93, 112, 123, 224, 225, 229]) {
      expect(isReservedKey(code)).toBe(true);
    }
    for (const code of [9, 13, 16, 32, 65, 192]) expect(isReservedKey(code)).toBe(false);
  });

  it('swap when the new key was already in use', () => {
    const next = rebind({}, 'interact', 0, describeKey(72, 'h'));
    const keys = effectiveBindings(next);
    expect(labels(keys, 'interact')).toEqual(['H']);
    expect(labels(keys, 'horn')).toEqual(['E']);
    expect(Object.keys(next).sort()).toEqual(['horn', 'interact']);
  });

  it('swap the two keys of one action, and take a free key into an empty slot', () => {
    const swapped = effectiveBindings(rebind({}, 'car', 0, describeKey(13, 'Enter')));
    expect(labels(swapped, 'car')).toEqual(['ENTER', 'F']);
    const added = effectiveBindings(rebind({}, 'interact', 1, T));
    expect(labels(added, 'interact')).toEqual(['E', 'T']);
  });

  it('take the key away from another action when the slot had none to give back', () => {
    const keys = effectiveBindings(rebind({}, 'interact', 1, describeKey(87, 'w')));
    expect(labels(keys, 'interact')).toEqual(['E', 'W']);
    expect(labels(keys, 'up')).toEqual(['↑']);
  });

  it('leave the console alone when a key only shares its code', () => {
    const keys = effectiveBindings(rebind({}, 'interact', 0, describeKey(192, 'ò')));
    expect(labels(keys, 'interact')).toEqual(['Ò']);
    expect(labels(keys, 'console')).toEqual(['`', '\\']);
    const taken = effectiveBindings(rebind({}, 'interact', 0, describeKey(220, '\\')));
    expect(labels(taken, 'console')).toEqual(['`', 'E']);
  });

  it('store nothing once the defaults are back', () => {
    const changed = rebind({}, 'interact', 0, T);
    expect(rebind(changed, 'interact', 0, describeKey(69, 'e'))).toEqual({});
  });

  it('carry along the changes of actions from a newer version', () => {
    expect(rebind({ teleport: [T] }, 'interact', 0, describeKey(85, 'u')).teleport).toEqual([T]);
  });

  it('let a default give way to the player, as when an update adds one', () => {
    const keys = effectiveBindings({ interact: [describeKey(74, 'j')] });
    expect(labels(keys, 'interact')).toEqual(['J']);
    expect(labels(keys, 'missions')).toEqual([]);
  });

  it('fill key names into messages', () => {
    expect(withKeys('[{interact}] [{car+}] {jump}')).toBe('[E] [F / ENTER] SPACE');
    expect(withKeys('costs {money}')).toBe('costs {money}');
    applyKeyBindings(rebind({}, 'interact', 0, T));
    expect(withKeys('[{interact}]')).toBe('[T]');
  });

  it('find the action of a key press, by character for the console', () => {
    expect(actionForEvent({ keyCode: 74, key: 'j' })).toBe('missions');
    expect(actionForEvent({ keyCode: 192, key: '`' })).toBe('console');
    expect(actionForEvent({ keyCode: 223, key: '`' })).toBe('console'); // UK keyboards
    expect(actionForEvent({ keyCode: 220, key: '\\' })).toBe('console');
    expect(actionForEvent({ keyCode: 192, key: 'ò' })).toBeNull();
    expect(actionForEvent({ keyCode: 192, key: 'Dead' })).toBeNull();
  });
});
