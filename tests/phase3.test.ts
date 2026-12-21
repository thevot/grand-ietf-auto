import { describe, expect, it } from 'vitest';
import { loadMissions, loadRfcEntries } from '../src/core/ContentLoader';
import { EventBus } from '../src/core/EventBus';
import { SaveSystem, type StorageLike } from '../src/core/SaveSystem';
import { MissionSpecSchema } from '../src/schemas/mission';
import {
  COURIER_STOPS,
  generateCourierJob,
} from '../src/systems/CourierJobSystem';
import { EconomySystem } from '../src/systems/EconomySystem';
import { activeAvoidZones, MissionEngine } from '../src/systems/MissionEngine';
import { ProgressionSystem } from '../src/systems/ProgressionSystem';
import { isPointInWater, RFC_CITY_LAYOUT, spotWorksFromVehicle } from '../src/world/CityMap';
import { computeRoadRoute } from '../src/world/NavigationRouter';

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
  const missions = new MissionEngine(bus, save);
  const progression = new ProgressionSystem(bus, save, economy);
  return { bus, save, economy, missions, progression };
}

function insideAnyBuilding(x: number, y: number): boolean {
  return RFC_CITY_LAYOUT.buildings.some(
    (b) => Math.abs(x - b.x) < b.w / 2 && Math.abs(y - b.y) < b.h / 2,
  );
}

const NEW_MISSION_IDS = [
  'three-way-handshake',
  'traceroute',
  'ping',
  'mtu-fragmentation',
  'too-many-requests',
  'unavailable-legal',
  'slow-loris',
  'hum-of-consensus',
];

describe('Phase 3: new teaching missions (content)', () => {
  it('adds the 8 missions after the existing campaign, each with MUST, SHOULD and MAY', () => {
    const missions = loadMissions();
    expect(missions.length).toBe(16);
    expect(missions.filter((m) => m.category === 'main').length).toBe(14);
    expect(missions.slice(8).map((m) => m.id)).toEqual(NEW_MISSION_IDS);
    // Existing saves stay valid: the original 6 mains keep their positions at the start of the chain
    expect(missions.slice(0, 6).map((m) => m.code)).toEqual([
      'MISSION 001',
      'MISSION 002',
      'MISSION 003',
      'MISSION 004',
      'MISSION 005',
      'MISSION 006',
    ]);
    for (const id of NEW_MISSION_IDS) {
      const m = missions.find((x) => x.id === id)!;
      const levels = new Set(m.objectives.map((o) => o.level));
      expect(levels.has('MUST')).toBe(true);
      expect(levels.has('SHOULD')).toBe(true);
      expect(levels.has('MAY')).toBe(true);
    }
  });

  it('places every waypoint on dry, open ground the player can actually reach', () => {
    for (const m of loadMissions()) {
      for (const o of m.objectives) {
        if (!o.waypoint) continue;
        expect(isPointInWater(o.waypoint.x, o.waypoint.y), `${m.id}/${o.id} is in water`).toBe(false);
        expect(
          insideAnyBuilding(o.waypoint.x, o.waypoint.y),
          `${m.id}/${o.id} is inside a building`,
        ).toBe(false);
      }
    }
  });

  it('only unlocks RFCs that exist, and ships the 4 new verified RFC entries', () => {
    const rfcs = loadRfcEntries();
    const numbers = new Set(rfcs.map((r) => r.number));
    expect(numbers.size).toBe(rfcs.length);
    for (const n of [791, 792, 6585, 7725]) {
      const entry = rfcs.find((r) => r.number === n);
      expect(entry, `RFC ${n}`).toBeDefined();
      expect(entry!.url).toBe(`https://www.rfc-editor.org/rfc/rfc${n}`);
    }
    for (const m of loadMissions()) {
      for (const n of m.unlocksRfc) expect(numbers.has(n), `${m.id} unlocks unknown RFC ${n}`).toBe(true);
    }
  });
});

describe('Phase 3: ordered checkpoints (Three-Way Handshake)', () => {
  it('only counts SYN, SYN-ACK and ACK in that exact order', () => {
    const { missions } = setup();
    missions.startMission('three-way-handshake');

    // Standing at the SYN-ACK server before SYN does nothing
    missions.notifyPosition(3780, 1000);
    expect(missions.getActiveWaypoint()?.objectiveId).toBe('syn');

    missions.notifyPosition(1420, 1000); // SYN at the client
    expect(missions.getActiveWaypoint()?.objectiveId).toBe('syn-ack');
    // The client spot is also the ACK spot, but ACK must wait for SYN-ACK
    missions.notifyPosition(1420, 1000);
    expect(missions.getActiveWaypoint()?.objectiveId).toBe('syn-ack');

    missions.notifyPosition(3780, 1000); // SYN-ACK
    expect(missions.getActiveWaypoint()?.objectiveId).toBe('ack');
    missions.notifyPosition(1420, 1000); // ACK
    expect(missions.getActiveMission()).toBeNull();
    expect(missions.isCompleted('three-way-handshake')).toBe(true);
  });
});

describe('Phase 3: TTL countdown (time_limit)', () => {
  it('fails a MUST time limit when the packet\'s TTL hits zero', () => {
    const { bus, missions } = setup();
    const toasts: string[] = [];
    bus.on('toast:show', ({ message }) => toasts.push(message));
    missions.startMission('traceroute');

    missions.step(44000);
    expect(missions.getActiveMission()).not.toBeNull();
    expect(missions.getLiveStatus()?.timeLeftSeconds).toBe(1);

    missions.step(1500);
    expect(missions.getActiveMission()).toBeNull();
    expect(missions.getLastFailedMissionId()).toBe('traceroute');
    expect(toasts.some((t) => t.includes('TTL expired'))).toBe(true);
  });

  it('reports the remaining time to the HUD and nothing for drafts without a limit', () => {
    const { missions } = setup();
    missions.startMission('traceroute');
    missions.step(10000);
    expect(missions.getLiveStatus()).toEqual({
      timeLeftSeconds: 35,
      humRatio: null,
      elapsedSeconds: 10,
    });
    missions.abandonActiveMission();
    expect(missions.getLiveStatus()).toBeNull();

    missions.startMission('hello-world');
    expect(missions.getLiveStatus()?.timeLeftSeconds).toBeNull();
  });

  it('only violates a SHOULD time limit (reduced pay) and lets the draft continue', () => {
    const { bus, missions } = setup();
    let shouldRespected: boolean | null = null;
    bus.on('mission:completed', (e) => {
      shouldRespected = e.shouldRespected;
    });
    missions.startMission('three-way-handshake');
    missions.step(56000);
    expect(missions.getActiveMission()).not.toBeNull();
    expect(
      missions.getActiveMission()!.objectives.find((o) => o.spec.id === 'fast-handshake')!.status,
    ).toBe('violated');

    for (const [x, y] of [[1420, 1000], [3780, 1000], [1420, 1000]] as const) {
      missions.notifyPosition(x, y);
    }
    expect(missions.isCompleted('three-way-handshake')).toBe(true);
    expect(shouldRespected).toBe(false);
  });

  it('freezes with the rest of the simulation: no step, no countdown', () => {
    const { missions } = setup();
    missions.startMission('traceroute');
    expect(missions.getLiveStatus()?.timeLeftSeconds).toBe(45);
    expect(missions.getLiveStatus()?.elapsedSeconds).toBe(0);
  });
});

describe('Phase 3: speed caps (429 and Slow Loris)', () => {
  it('ignores the cap during the 3 second grace period after starting', () => {
    const { missions } = setup();
    missions.startMission('slow-loris');
    missions.checkSpeed(120);
    expect(missions.getActiveMission()).not.toBeNull();
  });

  it('violates a SHOULD speed cap but keeps the draft running', () => {
    const { missions } = setup();
    missions.startMission('too-many-requests');
    missions.step(3100);
    missions.checkSpeed(95);
    expect(
      missions.getActiveMission()!.objectives.find((o) => o.spec.id === 'rate-cap')!.status,
    ).toBe('completed');
    missions.checkSpeed(130);
    expect(missions.getActiveMission()).not.toBeNull();
    expect(
      missions.getActiveMission()!.objectives.find((o) => o.spec.id === 'rate-cap')!.status,
    ).toBe('violated');
  });

  it('fails the draft when a MUST speed cap is exceeded', () => {
    const { missions } = setup();
    missions.startMission('slow-loris');
    missions.step(3100);
    missions.checkSpeed(25);
    expect(missions.getActiveMission()).not.toBeNull();
    missions.checkSpeed(45);
    expect(missions.getActiveMission()).toBeNull();
    expect(missions.getLastFailedMissionId()).toBe('slow-loris');
  });
});

describe('Phase 3: restricted zone (451)', () => {
  it('violates the SHOULD only when the player enters the blocked area', () => {
    const { missions } = setup();
    missions.startMission('unavailable-legal');
    const zones = activeAvoidZones(missions.getActiveMission());
    expect(zones).toHaveLength(1);

    missions.notifyPosition(2600, 280);
    expect(
      missions.getActiveMission()!.objectives.find((o) => o.spec.id === 'stay-out')!.status,
    ).toBe('completed');

    missions.notifyPosition(2600, 1340);
    expect(
      missions.getActiveMission()!.objectives.find((o) => o.spec.id === 'stay-out')!.status,
    ).toBe('violated');
    expect(missions.getActiveMission()).not.toBeNull();
  });

  it('makes GPS routes detour around the blocked area, while the plain route drives straight through', () => {
    const zone = { x: 2450, y: 1190, w: 300, h: 300 };
    const crosses = (route: ReturnType<typeof computeRoadRoute>): boolean => {
      for (let i = 0; i < route.points.length - 1; i++) {
        const a = route.points[i]!;
        const b = route.points[i + 1]!;
        const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 20);
        for (let s = 0; s <= steps; s++) {
          const t = steps === 0 ? 0 : s / steps;
          const x = a.x + (b.x - a.x) * t;
          const y = a.y + (b.y - a.y) * t;
          if (x >= zone.x && x <= zone.x + zone.w && y >= zone.y && y <= zone.y + zone.h) return true;
        }
      }
      return false;
    };

    const plain = computeRoadRoute(1420, 1340, 3780, 1340);
    expect(crosses(plain)).toBe(true);

    const detour = computeRoadRoute(1420, 1340, 3780, 1340, undefined, [zone]);
    expect(crosses(detour)).toBe(false);
    expect(detour.totalDistanceMeters).toBeGreaterThan(plain.totalDistanceMeters);
  });
});

describe('Phase 3: return to start (Ping)', () => {
  it('sends the player to the target and then back to exactly where the draft began', () => {
    const { missions } = setup();
    missions.startMission('ping', { startX: 700, startY: 760 });
    expect(missions.getActiveWaypoint()?.objectiveId).toBe('echo-request');

    missions.notifyPosition(3780, 280);
    const back = missions.getActiveWaypoint();
    expect(back?.objectiveId).toBe('echo-reply');
    expect(back?.waypoint).toMatchObject({ x: 700, y: 760, label: 'BACK AT START' });

    missions.notifyPosition(700, 760);
    expect(missions.isCompleted('ping')).toBe(true);
  });

  it('never leaves the draft unfinishable when the start position is unknown', () => {
    const { missions } = setup();
    missions.startMission('ping');
    missions.notifyPosition(3780, 280);
    expect(missions.isCompleted('ping')).toBe(true);
  });
});

describe('Phase 3: hum for consensus (hold the horn)', () => {
  it('only builds up inside the ring, while holding the horn, after the gate is reached', () => {
    const { missions } = setup();
    missions.startMission('hum-of-consensus');

    // Gate not reached yet: humming in the ring counts for nothing
    missions.notifyHum(3190, 1800, true, 3000);
    expect(missions.getLiveStatus()?.humRatio).toBe(0);

    missions.notifyPosition(2600, 1950);
    expect(missions.getActiveWaypoint()?.objectiveId).toBe('hum');

    // Outside the ring or without the horn: nothing
    missions.notifyHum(2600, 1950, true, 3000);
    missions.notifyHum(3190, 1800, false, 3000);
    expect(missions.getLiveStatus()?.humRatio).toBe(0);

    for (let i = 0; i < 4; i++) missions.notifyHum(3190, 1800, true, 1000);
    expect(missions.getLiveStatus()?.humRatio).toBeCloseTo(0.8, 2);

    // Letting go decays the hum faster than it builds (1.5x)
    missions.notifyHum(3190, 1800, false, 1000);
    expect(missions.getLiveStatus()?.humRatio).toBeCloseTo(0.5, 2);

    for (let i = 0; i < 4; i++) missions.notifyHum(3190, 1800, true, 1000);
    expect(missions.getActiveMission()).toBeNull();
    expect(missions.isCompleted('hum-of-consensus')).toBe(true);
  });
});

describe('Phase 3: Packet Courier jobs', () => {
  it('generates valid, fair, repeatable jobs', () => {
    for (const roll of [0, 0.2, 0.5, 0.8, 0.99]) {
      const plan = generateCourierJob({ x: 700, y: 760 }, () => roll);
      expect(() => MissionSpecSchema.parse(plan.spec)).not.toThrow();
      expect(plan.pickup.id).not.toBe(plan.dropoff.id);
      expect(
        Math.hypot(plan.pickup.x - plan.dropoff.x, plan.pickup.y - plan.dropoff.y),
      ).toBeGreaterThanOrEqual(900);
      expect(plan.ttlSeconds).toBeGreaterThanOrEqual(35);
      expect(plan.spec.reward).toBeGreaterThanOrEqual(60);
      expect(plan.spec.reward % 5).toBe(0);
      expect(plan.spec.category).toBe('side');
      expect(plan.spec.repeatable).toBe(true);
      expect(plan.spec.objectives.find((o) => o.type === 'time_limit')?.level).toBe('MUST');
    }
  });

  it('gives every job a unique id and picks the pickup among the nearest stops', () => {
    const a = generateCourierJob({ x: 4300, y: 600 }, () => 0);
    const b = generateCourierJob({ x: 4300, y: 600 }, () => 0);
    expect(a.spec.id).not.toBe(b.spec.id);
    const nearestIds = [...COURIER_STOPS]
      .filter((s) => Math.hypot(4300 - s.x, 600 - s.y) > 120)
      .sort((p, q) => Math.hypot(4300 - p.x, 600 - p.y) - Math.hypot(4300 - q.x, 600 - q.y))
      .slice(0, 4)
      .map((s) => s.id);
    expect(nearestIds).toContain(a.pickup.id);
  });

  it('only uses stops that are on dry land and clear of buildings', () => {
    for (const s of COURIER_STOPS) {
      expect(isPointInWater(s.x, s.y), s.label).toBe(false);
      expect(insideAnyBuilding(s.x, s.y), s.label).toBe(false);
    }
  });

  it('pays the reward without recording a published draft, medal or side-job count', () => {
    const { missions, save, economy } = setup();
    const plan = generateCourierJob({ x: 700, y: 760 }, () => 0.3);
    const before = economy.getBalance();

    expect(missions.startAdhocMission(plan.spec, { startX: 700, startY: 760 })).toBe(true);
    missions.notifyPosition(plan.pickup.x, plan.pickup.y);
    expect(missions.getActiveWaypoint()?.objectiveId).toBe('dropoff');
    missions.notifyPosition(plan.dropoff.x, plan.dropoff.y);

    expect(missions.getActiveMission()).toBeNull();
    // Reward plus the +$100 MAY bonus for staying off the radar
    expect(economy.getBalance()).toBe(before + plan.spec.reward + 100);
    expect(save.getData().completedMissions).not.toContain(plan.spec.id);
    expect(save.getData().medals[plan.spec.id]).toBeUndefined();
    expect(save.getData().progress.sideJobsDone).toBe(0);
  });

  it('drops the packet when the TTL expires and offers no retry from [J]', () => {
    const { missions, economy } = setup();
    const plan = generateCourierJob({ x: 700, y: 760 }, () => 0.3);
    const before = economy.getBalance();
    missions.startAdhocMission(plan.spec);
    missions.step((plan.ttlSeconds + 1) * 1000);
    expect(missions.getActiveMission()).toBeNull();
    expect(missions.getLastFailedMissionId()).toBeNull();
    expect(economy.getBalance()).toBe(before);
  });

  it('gives the three priorities different TTLs and payouts for the very same route', () => {
    const seq = (values: number[]) => {
      let i = 0;
      return () => values[Math.min(i++, values.length - 1)]!;
    };
    // Same pickup and dropoff picks (first two rolls), only the priority roll changes
    const best = generateCourierJob({ x: 700, y: 760 }, seq([0, 0.9, 0]));
    const qos = generateCourierJob({ x: 700, y: 760 }, seq([0, 0.9, 0.5]));
    const rush = generateCourierJob({ x: 700, y: 760 }, seq([0, 0.9, 0.99]));

    expect([best.priority, qos.priority, rush.priority]).toEqual([
      'BEST EFFORT',
      'QOS HIGH',
      'EXPEDITED',
    ]);
    expect(best.pickup.id).toBe(rush.pickup.id);
    expect(best.dropoff.id).toBe(rush.dropoff.id);

    expect(best.ttlSeconds).toBeGreaterThan(qos.ttlSeconds);
    expect(qos.ttlSeconds).toBeGreaterThan(rush.ttlSeconds);
    expect(best.spec.reward).toBeLessThan(qos.spec.reward);
    expect(qos.spec.reward).toBeLessThan(rush.spec.reward);
  });

  it('flags generated jobs as ad hoc and opens the depot to drivers', () => {
    const { missions } = setup();
    const plan = generateCourierJob({ x: 700, y: 760 }, () => 0.3);
    missions.startAdhocMission(plan.spec);
    expect(missions.getActiveMission()?.adhoc).toBe(true);
    missions.abandonActiveMission();
    missions.startMission('hello-world');
    expect(missions.getActiveMission()?.adhoc).toBe(false);

    const depot = RFC_CITY_LAYOUT.interactiveSpots.find((s) => s.kind === 'courier_depot')!;
    expect(depot).toBeDefined();
    expect(isPointInWater(depot.x, depot.y)).toBe(false);
    expect(insideAnyBuilding(depot.x, depot.y)).toBe(false);
    expect(spotWorksFromVehicle('courier_depot')).toBe(true);
  });
});

describe('Phase 3: campaign chain with the new drafts', () => {
  it('unlocks MISSION 007 only after MISSION 006, and keeps old saves valid', () => {
    const { save, missions } = setup();
    expect(missions.isUnlocked('three-way-handshake')).toBe(false);
    save.update((d) => {
      d.completedMissions.push('hello-world', 'whats-the-address', '404-not-found');
      d.completedMissions.push('fast-or-reliable', 'traffic-jam', 'rough-consensus');
      return d;
    });
    expect(missions.isUnlocked('three-way-handshake')).toBe(true);
    expect(missions.isUnlocked('traceroute')).toBe(false);
  });
});
