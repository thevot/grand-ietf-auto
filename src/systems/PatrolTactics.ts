/**
 * Pure, Phaser-free rules for how Network Enforcement behaves at each Wanted level.
 * Everything scales with the stars: 1★ is a warning that tails you, 5★ is a full lockdown.
 */

export interface PatrolProfile {
  /** Units actively pursuing. */
  chasers: number;
  /** Top chase speed in Matter units (x14 = km/h). Sprinting on foot is about 5.3. */
  speedCap: number;
  /** Distance a chaser tries to keep from you; 0 = it drives straight into you. */
  standoffPx: number;
  /** Range at which a chaser has you in sight, which blocks evasion. */
  sightPx: number;
  /** Wait between off-screen reinforcements; null = no extra unit is dispatched. */
  reinforceCooldownMs: number | null;
  roadblocks: boolean;
}

export const PATROL_PROFILES: readonly PatrolProfile[] = [
  { chasers: 0, speedCap: 0, standoffPx: 0, sightPx: 0, reinforceCooldownMs: null, roadblocks: false },
  // 1★ WARNING: one unit trails you at a distance, slower than a sprint
  { chasers: 1, speedCap: 4.6, standoffPx: 150, sightPx: 400, reinforceCooldownMs: null, roadblocks: false },
  // 2★ PROTOCOL VIOLATION: one unit closes in and may arrest
  { chasers: 1, speedCap: 6.2, standoffPx: 62, sightPx: 460, reinforceCooldownMs: 9000, roadblocks: false },
  // 3★ NON-COMPLIANT
  { chasers: 2, speedCap: 7.6, standoffPx: 34, sightPx: 520, reinforceCooldownMs: 6000, roadblocks: false },
  // 4★ NETWORK LOCKDOWN: ramming and roadblocks
  { chasers: 3, speedCap: 8.9, standoffPx: 0, sightPx: 580, reinforceCooldownMs: 4000, roadblocks: true },
  // 5★ CRITICAL ERROR: everything
  { chasers: 5, speedCap: 10.4, standoffPx: 0, sightPx: 640, reinforceCooldownMs: 2500, roadblocks: true },
];

export function patrolProfile(stars: number): PatrolProfile {
  return PATROL_PROFILES[Math.max(0, Math.min(5, Math.floor(stars)))]!;
}

/** Throttle and brake for a chaser that wants to close in up to its standoff distance. */
export function chaseControls(args: {
  distance: number;
  profile: PatrolProfile;
  forwardSpeed: number;
  playerSpeed: number;
}): { desiredSpeed: number; throttle: number; brake: number } {
  const { distance, profile, forwardSpeed, playerSpeed } = args;
  let desiredSpeed = profile.speedCap;
  if (profile.standoffPx > 0) {
    const gap = distance - profile.standoffPx;
    desiredSpeed =
      gap <= 0 ? 0 : Math.min(profile.speedCap, gap * 0.05 + Math.min(playerSpeed, profile.speedCap) * 0.8);
  }

  if (forwardSpeed < desiredSpeed - 0.15) return { desiredSpeed, throttle: 0.92, brake: 0 };
  // Braking below ~0.25 would engage reverse, so only brake while still rolling forward
  if (forwardSpeed > desiredSpeed + 0.8 && forwardSpeed > 0.6) return { desiredSpeed, throttle: 0, brake: 0.8 };
  // Above the wanted speed it coasts, so the cap really is a cap; just under it, a touch of throttle
  return { desiredSpeed, throttle: forwardSpeed < desiredSpeed ? 0.2 : 0, brake: 0 };
}

export interface Point {
  x: number;
  y: number;
}

/** The part of the world currently on screen. */
export interface ViewRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export function isInView(p: Point, view: ViewRect, margin: number): boolean {
  return (
    p.x >= view.left - margin &&
    p.x <= view.right + margin &&
    p.y >= view.top - margin &&
    p.y <= view.bottom + margin
  );
}

/**
 * Picks where a reinforcement may appear: never on screen, preferably not ahead of a moving player,
 * and as close as possible to `idealDistance`. Returns null when no candidate qualifies.
 */
export function pickHiddenPoint<T extends Point>(
  candidates: readonly T[],
  player: Point,
  heading: Point,
  view: ViewRect,
  options: { margin: number; idealDistance: number; maxDistance: number },
): T | null {
  const headingSpeed = Math.hypot(heading.x, heading.y);
  let best: T | null = null;
  let bestScore = Infinity;

  for (const c of candidates) {
    if (isInView(c, view, options.margin)) continue;
    const dx = c.x - player.x;
    const dy = c.y - player.y;
    const distance = Math.hypot(dx, dy);
    if (distance > options.maxDistance || distance === 0) continue;

    // "Ahead" = within 60 degrees of where the player is going
    const ahead = headingSpeed > 0.8 && (dx * heading.x + dy * heading.y) / (distance * headingSpeed) > 0.5;
    const score = Math.abs(distance - options.idealDistance) + (ahead ? 2000 : 0);
    if (score < bestScore) {
      best = c;
      bestScore = score;
    }
  }
  return best;
}

export interface MovingBody extends Point {
  vx: number;
  vy: number;
}

/** True when the player drove into the other car, as opposed to being rammed by it. */
export function isPlayerAtFault(player: MovingBody, other: MovingBody): boolean {
  const dx = other.x - player.x;
  const dy = other.y - player.y;
  const len = Math.hypot(dx, dy) || 1;
  const playerApproach = (player.vx * dx + player.vy * dy) / len;
  const otherApproach = -(other.vx * dx + other.vy * dy) / len;
  return playerApproach > 1.2 && playerApproach >= otherApproach;
}
