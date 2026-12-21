import type { MissionSpec } from '../schemas/mission';
import { computeRoadRoute } from '../world/NavigationRouter';

export interface CourierStop {
  id: string;
  label: string;
  x: number;
  y: number;
}

/** Places a packet can be collected from or delivered to. All are known drivable spots used by the campaign. */
export const COURIER_STOPS: readonly CourierStop[] = [
  { id: 'home', label: '127.0.0.1 HOME', x: 610, y: 660 },
  { id: 'ttl', label: 'TTL DELIVERY', x: 1120, y: 1730 },
  { id: 'tunnel', label: 'RFC TUNNEL', x: 850, y: 1950 },
  { id: 'bgp', label: 'BGP EXCHANGE', x: 760, y: 3020 },
  { id: 'motel', label: '301 MOTEL', x: 1730, y: 620 },
  { id: 'kiosk', label: 'DNS KIOSK', x: 2010, y: 800 },
  { id: 'diner', label: '200 OK DINER', x: 2900, y: 640 },
  { id: 'store', label: '404 STORE', x: 3190, y: 715 },
  { id: 'cafe', label: '418 CAFÉ', x: 2330, y: 2210 },
  { id: 'ietf', label: 'IETF CENTRE', x: 3190, y: 1800 },
  { id: 'heights', label: 'LOOPBACK HEIGHTS', x: 2010, y: 2980 },
  { id: 'port80', label: 'PORT 80 PIER', x: 4420, y: 580 },
  { id: 'ping-pier', label: 'PING PIER', x: 3195, y: 3250 },
];

export type CourierPriority = 'BEST EFFORT' | 'QOS HIGH' | 'EXPEDITED';

interface PriorityTier {
  name: CourierPriority;
  /** Multiplier applied to the comfortable delivery time (lower = tighter TTL). */
  ttlFactor: number;
  /** Multiplier applied to the payout. */
  payFactor: number;
}

const PRIORITIES: readonly PriorityTier[] = [
  { name: 'BEST EFFORT', ttlFactor: 1.35, payFactor: 1 },
  { name: 'QOS HIGH', ttlFactor: 1.0, payFactor: 1.5 },
  { name: 'EXPEDITED', ttlFactor: 0.78, payFactor: 2.2 },
];

/**
 * Realistic average speed in meters per second used to size the TTL. A live playtest finished a ~100 m
 * job in 25 s (traffic lights, corners, traffic), so a comfortable pace is far below the cars' top speed.
 * With this value the three priority tiers actually produce different TTLs instead of all hitting the minimum.
 */
const COMFORT_SPEED_MPS = 6;
const MIN_TTL_SECONDS = 35;
const MIN_LEG_PIXELS = 900;

let jobCounter = 0;

export interface CourierJobPlan {
  spec: MissionSpec;
  pickup: CourierStop;
  dropoff: CourierStop;
  priority: CourierPriority;
  ttlSeconds: number;
  routeMeters: number;
}

function dist(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Generates one Packet Courier job starting from the player's position.
 * Pure and deterministic for a given `rng`, so it is easy to unit test.
 * The pickup is one of the nearest stops, the dropoff is a different stop far enough away.
 */
export function generateCourierJob(
  from: { x: number; y: number },
  rng: () => number = Math.random,
): CourierJobPlan {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rng() * list.length) % list.length]!;

  // Pickup: one of the 4 nearest stops (never the very same spot the player stands on)
  const nearest = [...COURIER_STOPS]
    .filter((s) => dist(from, s) > 120)
    .sort((a, b) => dist(from, a) - dist(from, b))
    .slice(0, 4);
  const pickup = pick(nearest.length > 0 ? nearest : COURIER_STOPS);

  const farEnough = COURIER_STOPS.filter((s) => s.id !== pickup.id && dist(s, pickup) >= MIN_LEG_PIXELS);
  const dropoff = pick(
    farEnough.length > 0 ? farEnough : COURIER_STOPS.filter((s) => s.id !== pickup.id),
  );

  const priority = pick(PRIORITIES);

  const toPickup = computeRoadRoute(from.x, from.y, pickup.x, pickup.y).totalDistanceMeters;
  const delivery = computeRoadRoute(pickup.x, pickup.y, dropoff.x, dropoff.y).totalDistanceMeters;
  const routeMeters = toPickup + delivery;

  const ttlSeconds = Math.max(
    MIN_TTL_SECONDS,
    Math.round((routeMeters / COMFORT_SPEED_MPS) * priority.ttlFactor + 15),
  );
  const reward = Math.round(((60 + delivery * 1.6) * priority.payFactor) / 5) * 5;

  jobCounter += 1;
  const spec: MissionSpec = {
    id: `courier-job-${jobCounter}`,
    code: 'COURIER JOB',
    category: 'side',
    repeatable: true,
    title: `Packet: ${pickup.label} to ${dropoff.label}`.slice(0, 60),
    concept: `${priority.name} · TTL ${ttlSeconds}s`,
    description: `Collect a ${priority.name} packet at ${pickup.label} and deliver it to ${dropoff.label} before its TTL expires. Late packets are simply dropped.`,
    objectives: [
      {
        id: 'pickup',
        level: 'MUST',
        type: 'deliver_waypoint',
        label: `Collect the packet at ${pickup.label}`,
        waypoint: { x: pickup.x, y: pickup.y, radius: 90, label: `PICKUP: ${pickup.label}`.slice(0, 60) },
      },
      {
        id: 'dropoff',
        level: 'MUST',
        type: 'deliver_waypoint',
        label: `Deliver it to ${dropoff.label}`,
        waypoint: { x: dropoff.x, y: dropoff.y, radius: 90, label: `DROP: ${dropoff.label}`.slice(0, 60) },
      },
      {
        id: 'ttl',
        level: 'MUST',
        type: 'time_limit',
        label: `Beat the TTL: ${ttlSeconds}s until the packet is dropped`,
        threshold: ttlSeconds,
      },
      {
        id: 'fragile',
        level: 'SHOULD',
        type: 'avoid_damage',
        label: 'Fragile packet: keep damage under 40 HP',
        threshold: 40,
      },
      {
        id: 'low-profile',
        level: 'MAY',
        type: 'avoid_wanted',
        label: 'Stay off the radar of Network Enforcement',
      },
    ],
    reward,
    unlocksRfc: [],
  };

  return { spec, pickup, dropoff, priority: priority.name, ttlSeconds, routeMeters };
}
