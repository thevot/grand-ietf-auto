import { describe, expect, it, vi } from 'vitest';
import { EventBus } from '../src/core/EventBus';
import { SaveSystem, type StorageLike } from '../src/core/SaveSystem';

function createMemoryStorage(): StorageLike {
  const store = new Map<string, string>();
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

describe('EventBus', () => {
  it('delivers typed payloads and supports unsubscribe and once', () => {
    const bus = new EventBus();
    const received: string[] = [];

    const off = bus.on('toast:show', ({ message }) => received.push(`on:${message}`));
    bus.once('toast:show', ({ message }) => received.push(`once:${message}`));

    bus.emit('toast:show', { message: 'hello' });
    bus.emit('toast:show', { message: 'world' });
    off();
    bus.emit('toast:show', { message: 'ignored' });

    expect(received).toEqual(['on:hello', 'once:hello', 'on:world']);
  });

  it('isolates listener errors so subsequent subscribers still run', () => {
    const bus = new EventBus();
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let secondCalled = false;

    bus.on('vehicle:horn', () => {
      throw new Error('boom');
    });
    bus.on('vehicle:horn', () => {
      secondCalled = true;
    });

    bus.emit('vehicle:horn', { vehicleId: 'tcp-classic' });

    expect(secondCalled).toBe(true);
    expect(spy).toHaveBeenCalledOnce();
    spy.mockRestore();
  });
});

describe('SaveSystem', () => {
  it('persists and reloads valid records and settings', () => {
    const storage = createMemoryStorage();
    const saveA = new SaveSystem(storage);

    saveA.update((draft) => {
      draft.records.topSpeedKmh = 142;
      draft.settings.reducedMotion = true;
      return draft;
    });

    const saveB = new SaveSystem(storage);
    expect(saveB.getData().records.topSpeedKmh).toBe(142);
    expect(saveB.getData().settings.reducedMotion).toBe(true);
  });

  it('falls back safely to defaults when storage contains corrupted or invalid JSON', () => {
    const storage = createMemoryStorage();
    storage.setItem('grand-ietf-auto:save:v1', '{not-valid-json');

    const saveFromGarbage = new SaveSystem(storage);
    expect(saveFromGarbage.getData().records.topSpeedKmh).toBe(0);

    storage.setItem('grand-ietf-auto:save:v1', JSON.stringify({ schemaVersion: 999, money: -50 }));
    const saveFromInvalidSchema = new SaveSystem(storage);
    expect(saveFromInvalidSchema.getData().schemaVersion).toBe(1);
    expect(saveFromInvalidSchema.getData().money).toBe(150);
  });

  it('resets stored progress cleanly', () => {
    const storage = createMemoryStorage();
    const save = new SaveSystem(storage);
    save.update((draft) => {
      draft.money = 500;
      return draft;
    });
    expect(save.getData().money).toBe(500);

    save.reset();
    expect(save.getData().money).toBe(150);
    expect(storage.getItem('grand-ietf-auto:save:v1')).toBeNull();
  });

  it('migrates earlier v1 saves cleanly with Phase 6 audio/accessibility defaults', () => {
    const storage = createMemoryStorage();
    storage.setItem(
      'grand-ietf-auto:save:v1',
      JSON.stringify({
        schemaVersion: 1,
        money: 420,
        discoveredRfcs: [2119],
        settings: { muted: false, reducedMotion: true },
      }),
    );

    const save = new SaveSystem(storage);
    const data = save.getData();
    expect(data.money).toBe(420);
    expect(data.discoveredRfcs).toEqual([2119]);
    expect(data.settings.reducedMotion).toBe(true);
    expect(data.settings.sfxVolume).toBe(0.7);
    expect(data.settings.radioVolume).toBe(0.6);
    expect(data.settings.onFootControlMode).toBe('tank');
  });
});
