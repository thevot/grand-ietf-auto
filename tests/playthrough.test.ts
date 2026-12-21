import { describe, expect, it } from 'vitest';
import { loadMissions } from '../src/core/ContentLoader';
import { EventBus } from '../src/core/EventBus';
import { SaveSystem, type StorageLike } from '../src/core/SaveSystem';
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

/**
 * Plays a mission to the end through the public engine API, the way WorldScene drives it:
 * handles waypoint-less MUST objectives first, then follows the active waypoint until the draft ends.
 * Returns the number of simulated seconds that passed.
 */
function autoPlay(missionId: string): { completed: boolean; seconds: number; steps: number } {
  const bus = new EventBus();
  const save = new SaveSystem(memStorage());
  const missions = new MissionEngine(bus, save);
  const startX = 700;
  const startY = 760;
  expect(missions.startMission(missionId, { startX, startY })).toBe(true);

  let seconds = 0;
  let steps = 0;
  while (missions.getActiveMission() && steps < 120) {
    steps += 1;
    const snap = missions.getActiveMission()!;
    const mustPending = snap.objectives.filter((o) => o.spec.level === 'MUST' && o.status === 'pending');

    // Waypoint-less MUST objectives
    for (const o of mustPending) {
      if (o.spec.waypoint) continue;
      if (o.spec.type === 'use_vehicle') {
        bus.emit('vehicle:entered', {
          vehicleId: o.spec.target!.split('|')[0]!,
          vehicleName: 'x',
          protocolTag: 'x',
          hijacked: false,
        });
      } else if (o.spec.type === 'spot_courier_pigeon') {
        bus.emit('pigeon:spotted', { isCourier: true });
      } else if (o.spec.type === 'talk_npc') {
        bus.emit('npc:talked', { archetype: 'citizen', line: 'hi' });
      }
    }
    if (!missions.getActiveMission()) break;

    const wp = missions.getActiveWaypoint();
    const before = missions.getActiveMission()!;
    const pending = before.objectives.find((o) => o.spec.id === wp?.objectiveId);
    if (!wp || !pending) break;

    seconds += 4;
    missions.step(4000);
    if (pending.spec.type === 'hum_at_waypoint') {
      for (let i = 0; i < 8; i++) missions.notifyHum(wp.waypoint.x, wp.waypoint.y, true, 1000);
      seconds += 8;
    } else if (pending.spec.type === 'interact_spot') {
      missions.notifyPosition(wp.waypoint.x, wp.waypoint.y);
      bus.emit('spot:interacted', { spotId: 's', kind: pending.spec.target!, message: '' });
    } else if (pending.spec.type === 'spot_courier_pigeon') {
      // In the game this event fires when the player gets close to the courier pigeon inside the ring
      missions.notifyPosition(wp.waypoint.x, wp.waypoint.y);
      bus.emit('pigeon:spotted', { isCourier: true });
    } else {
      missions.notifyPosition(wp.waypoint.x, wp.waypoint.y);
    }
  }
  return { completed: missions.isCompleted(missionId), seconds, steps };
}

describe('Every campaign draft can actually be finished (headless full playthrough)', () => {
  const catalog = loadMissions();

  it.each(catalog.map((m) => [m.id] as const))('%s completes when its objectives are followed in order', (id) => {
    const result = autoPlay(id);
    expect(result.completed, `${id} did not finish after ${result.steps} steps`).toBe(true);
  });

  it('finishes the timed drafts well inside their own time limits when played efficiently', () => {
    const timed = catalog.filter((m) => m.objectives.some((o) => o.type === 'time_limit' && o.level === 'MUST'));
    expect(timed.map((m) => m.id)).toContain('traceroute');
    for (const m of timed) {
      const limit = m.objectives.find((o) => o.type === 'time_limit')!.threshold!;
      const { completed, seconds } = autoPlay(m.id);
      expect(completed).toBe(true);
      // The simulated "drive" is only 4 s per waypoint, so this proves the clock is not stricter than the route
      expect(seconds).toBeLessThan(limit + 1);
    }
  });

  it('never places two consecutive MUST waypoints on top of each other (no free instant completions)', () => {
    for (const m of catalog) {
      const wps = m.objectives.filter((o) => o.level === 'MUST' && o.waypoint).map((o) => o.waypoint!);
      for (let i = 1; i < wps.length; i++) {
        const a = wps[i - 1]!;
        const b = wps[i]!;
        const apart = Math.hypot(a.x - b.x, a.y - b.y);
        // Same spot twice is only legitimate when the draft is meant to return (handshake ACK, MTU shuttle)
        if (apart < 40) {
          expect(['three-way-handshake', 'mtu-fragmentation'].includes(m.id), `${m.id} step ${i}`).toBe(true);
        }
      }
    }
  });
});
