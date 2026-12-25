import { describe, expect, it } from 'vitest';
import { withKeys } from '../src/core/keyBindings';
import { GAME_CONFIG } from '../src/core/Config';
import { EventBus } from '../src/core/EventBus';
import { SaveSystem, type StorageLike } from '../src/core/SaveSystem';
import { DispatcherSystem, type DispatcherContext } from '../src/systems/DispatcherSystem';
import { MissionEngine } from '../src/systems/MissionEngine';
import { MENU_TIPS, pickMenuTip } from '../src/ui/tips';
import { isPointInWater, RFC_CITY_LAYOUT } from '../src/world/CityMap';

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

function publish(save: SaveSystem, ...ids: string[]): void {
  save.update((draft) => {
    for (const id of ids) {
      if (!draft.completedMissions.includes(id)) draft.completedMissions.push(id);
    }
    return draft;
  });
}

function makeEngine() {
  const bus = new EventBus();
  const save = new SaveSystem(memStorage());
  const missions = new MissionEngine(bus, save);
  return { bus, save, missions };
}

describe('Phase 1: campaign gating', () => {
  it('starts with only MISSION 001 open; later drafts and side jobs are "in review"', () => {
    const { missions } = makeEngine();
    expect(missions.isUnlocked('hello-world')).toBe(true);
    expect(missions.isUnlocked('whats-the-address')).toBe(false);
    expect(missions.isUnlocked('rough-consensus')).toBe(false);
    expect(missions.isUnlocked('request-for-coffee')).toBe(false);
    expect(missions.getLockHint('whats-the-address')).toContain('MISSION 001');
    expect(missions.getLockHint('request-for-coffee')).toContain('MISSION 002');
    expect(missions.getLockHint('hello-world')).toBeNull();
  });

  it('refuses to start a locked draft with a toast, but the raw engine call stays available for tests', () => {
    const { bus, missions } = makeEngine();
    const toasts: string[] = [];
    bus.on('toast:show', ({ message }) => toasts.push(message));

    expect(missions.tryStartMission('whats-the-address')).toBe(false);
    expect(missions.getActiveMission()).toBeNull();
    expect(toasts.some((t) => t.includes('IN REVIEW'))).toBe(true);

    expect(missions.tryStartMission('hello-world')).toBe(true);
    expect(missions.getActiveMission()?.spec.id).toBe('hello-world');
  });

  it('unlocks main drafts one at a time and side jobs only after MISSION 002', () => {
    const { save, missions } = makeEngine();
    publish(save, 'hello-world');
    expect(missions.isUnlocked('whats-the-address')).toBe(true);
    expect(missions.isUnlocked('404-not-found')).toBe(false);
    expect(missions.isUnlocked('bird-mode')).toBe(false);

    publish(save, 'whats-the-address');
    expect(missions.isUnlocked('404-not-found')).toBe(true);
    expect(missions.isUnlocked('bird-mode')).toBe(true);
    expect(missions.isUnlocked('request-for-coffee')).toBe(true);
  });

  it('keeps older non-sequential saves valid (furthest published draft opens the ones before it)', () => {
    const { save, missions } = makeEngine();
    publish(save, 'whats-the-address', 'fast-or-reliable');
    expect(missions.isUnlocked('hello-world')).toBe(true);
    expect(missions.isUnlocked('404-not-found')).toBe(true);
    expect(missions.isUnlocked('traffic-jam')).toBe(true);
    expect(missions.isUnlocked('rough-consensus')).toBe(false);
    expect(missions.isUnlocked('bird-mode')).toBe(true);
  });

  it('never re-locks a draft that was already published', () => {
    const { save, missions } = makeEngine();
    publish(save, 'rough-consensus');
    expect(missions.isUnlocked('rough-consensus')).toBe(true);
  });
});

describe('Phase 1: what a ringing phone offers', () => {
  it('offers MISSION 001 on a fresh save, even to phones that prefer side jobs', () => {
    const { missions } = makeEngine();
    expect(missions.getNextOffer()?.id).toBe('hello-world');
    expect(missions.getNextOffer(true)?.id).toBe('hello-world');
  });

  it('offers the next main draft normally and a side job to side-preferring phones once unlocked', () => {
    const { save, missions } = makeEngine();
    publish(save, 'hello-world', 'whats-the-address');
    expect(missions.getNextOffer()?.id).toBe('404-not-found');
    expect(missions.getNextOffer(true)?.category).toBe('side');
  });

  it('falls back to side jobs after the campaign and rotates between them', () => {
    const { save, missions } = makeEngine();
    publish(
      save,
      ...missions.getMainMissions().map((m) => m.id),
    );
    const first = missions.getNextOffer();
    expect(first?.category).toBe('side');

    missions.startMission(first!.id);
    missions.abandonActiveMission();
    const second = missions.getNextOffer();
    expect(second?.category).toBe('side');
    expect(second?.id).not.toBe(first?.id);
  });
});

describe('Phase 1: Dispatcher Robustness pager', () => {
  const playing: DispatcherContext = {
    playing: true,
    onFoot: true,
    moving: false,
    controlMode: 'tank',
  };

  function makeDispatcher() {
    const bus = new EventBus();
    const save = new SaveSystem(memStorage());
    const dispatcher = new DispatcherSystem(bus, save);
    const said: { text: string; kind: string }[] = [];
    bus.on('dispatcher:say', (m) => said.push(m));
    return { bus, save, dispatcher, said };
  }

  it('welcomes a brand new player once, after a short delay, and only while actually playing', () => {
    const { save, dispatcher, said } = makeDispatcher();

    dispatcher.step(10000, { ...playing, playing: false });
    expect(said).toHaveLength(0);

    dispatcher.step(3000, playing);
    expect(said).toHaveLength(0);
    dispatcher.step(600, playing);
    expect(said).toHaveLength(1);
    expect(said[0]!.text).toContain('phone is ringing');
    expect(save.getData().seenHints).toContain('welcome');

    dispatcher.step(60000, playing);
    expect(said.filter((m) => m.text.includes('phone is ringing'))).toHaveLength(1);
  });

  it('never repeats a hint across sessions (it is remembered in the save)', () => {
    const bus = new EventBus();
    const save = new SaveSystem(memStorage());
    const first = new DispatcherSystem(bus, save);
    first.step(4000, playing);
    expect(first.hasSeen('welcome')).toBe(true);
    first.destroy();

    const said: string[] = [];
    bus.on('dispatcher:say', (m) => said.push(m.text));
    const second = new DispatcherSystem(bus, save);
    second.step(60000, playing);
    expect(said).toHaveLength(0);
  });

  it('skips the welcome for veterans who already published a draft', () => {
    const bus = new EventBus();
    const save = new SaveSystem(memStorage());
    publish(save, 'hello-world');
    const dispatcher = new DispatcherSystem(bus, save);
    const said: string[] = [];
    bus.on('dispatcher:say', (m) => said.push(m.text));
    dispatcher.step(20000, playing);
    expect(said).toHaveLength(0);
  });

  it('spaces queued hints at least 6.5s apart instead of spamming the player', () => {
    const { bus, dispatcher, said } = makeDispatcher();
    dispatcher.step(4000, playing); // welcome
    expect(said).toHaveLength(1);

    bus.emit('vehicle:entered', {
      vehicleId: 'tcp-classic',
      vehicleName: 'TCP Classic',
      protocolTag: 'TCP',
      hijacked: false,
    });
    bus.emit('mission:started', { missionId: 'hello-world', code: 'MISSION 001', title: 'Hello' });
    expect(dispatcher.getQueuedCount()).toBe(2);

    dispatcher.step(6000, playing);
    expect(said).toHaveLength(1);
    dispatcher.step(600, playing);
    expect(said).toHaveLength(2);
    expect(withKeys(said[1]!.text)).toContain('SPACE is the handbrake');
    dispatcher.step(6600, playing);
    expect(said).toHaveLength(3);
    expect(said[2]!.text).toContain('MUST');
  });

  it('reads mission briefings immediately and every time', () => {
    const { dispatcher, said } = makeDispatcher();
    dispatcher.brief('Deliver the packet.');
    dispatcher.brief('Deliver the packet.');
    expect(said).toHaveLength(2);
    expect(said.every((m) => m.kind === 'briefing')).toBe(true);
  });

  it('reacts to wanted stars, a low HP warning and the SCREEN-RELATIVE tip (tank controls only)', () => {
    const { bus, dispatcher, said } = makeDispatcher();
    dispatcher.step(4000, playing);
    bus.emit('wanted:changed', { stars: 2, label: 'PROTOCOL VIOLATION', evading: false });
    bus.emit('wanted:changed', { stars: 3, label: 'NON-COMPLIANT', evading: false });
    bus.emit('player:damaged', { amount: 30, hp: 20, maxHp: 100, source: 'vehicle' });
    // Wanted + low HP are queued exactly once each
    expect(dispatcher.getQueuedCount()).toBe(2);

    const walking: DispatcherContext = { ...playing, moving: true };
    for (let i = 0; i < 3; i++) dispatcher.step(10000, walking);
    expect(said.some((m) => m.text.includes('SCREEN-RELATIVE'))).toBe(true);
  });

  it('does not show the SCREEN-RELATIVE tip to players already using it', () => {
    const { dispatcher, said } = makeDispatcher();
    const screenMode: DispatcherContext = { ...playing, moving: true, controlMode: 'screen' };
    for (let i = 0; i < 6; i++) dispatcher.step(10000, screenMode);
    expect(said.some((m) => m.text.includes('SCREEN-RELATIVE'))).toBe(false);
  });
});

describe('Phase 1: save compatibility, phones and menu tips', () => {
  it('loads a pre-Phase-1 save (no seenHints) and fills in an empty list', () => {
    const storage = memStorage();
    storage.setItem(
      GAME_CONFIG.SAVE_STORAGE_KEY,
      JSON.stringify({ schemaVersion: 1, money: 777, completedMissions: ['hello-world'] }),
    );
    const save = new SaveSystem(storage);
    expect(save.getData().money).toBe(777);
    expect(save.getData().completedMissions).toEqual(['hello-world']);
    expect(save.getData().seenHints).toEqual([]);
  });

  it('places a home phone right next to the spawn point, on dry open ground', () => {
    const phone = RFC_CITY_LAYOUT.interactiveSpots.find((s) => s.id === 'spot-phone-home')!;
    expect(phone.kind).toBe('phone_booth');
    const start = RFC_CITY_LAYOUT.playerStart;
    expect(Math.hypot(phone.x - start.x, phone.y - start.y)).toBeLessThan(220);
    expect(isPointInWater(phone.x, phone.y)).toBe(false);
    for (const b of RFC_CITY_LAYOUT.buildings) {
      const inside = Math.abs(phone.x - b.x) < b.w / 2 + 12 && Math.abs(phone.y - b.y) < b.h / 2 + 12;
      expect(inside).toBe(false);
    }
  });

  it('has several phone booths so offers are spread across the city', () => {
    const phones = RFC_CITY_LAYOUT.interactiveSpots.filter((s) => s.kind === 'phone_booth');
    expect(phones.length).toBeGreaterThanOrEqual(4);
    expect(phones.some((p) => p.id === 'spot-phone-heights')).toBe(true);
  });

  it('rotates through non-empty menu tips', () => {
    expect(MENU_TIPS.length).toBeGreaterThanOrEqual(15);
    for (const tip of MENU_TIPS) expect(tip.trim().length).toBeGreaterThan(10);
    expect(pickMenuTip(() => 0)).toBe(MENU_TIPS[0]);
    expect(pickMenuTip(() => 0.999999)).toBe(MENU_TIPS[MENU_TIPS.length - 1]);
  });
});
