/** How people and pigeons react to a car horn. Pure, so it can be tested without Phaser. */

/** Everyone within this distance of the car gets out of the way. */
export const HORN_RADIUS = 170;
export const HORN_FLEE_MS = 650;
export const HORN_FLEE_SPEED = 2.6;

/**
 * Unit vector someone should run along: straight away from the car, plus a strong side-step
 * when they are in front of it, so they clear its path instead of running down the road.
 */
export function hornFleeDirection(
  person: { x: number; y: number },
  car: { x: number; y: number },
  heading: number,
): { x: number; y: number } {
  const fx = Math.cos(heading);
  const fy = Math.sin(heading);
  const dx = person.x - car.x;
  const dy = person.y - car.y;
  const distance = Math.hypot(dx, dy);
  const ax = distance > 0 ? dx / distance : -fy;
  const ay = distance > 0 ? dy / distance : fx;

  const ahead = ax * fx + ay * fy; // 1 = dead ahead
  if (ahead <= 0) return { x: ax, y: ay };

  // Step toward the side of the car they are already on
  const side = ax * -fy + ay * fx >= 0 ? 1 : -1;
  const mx = ax - fy * side * 2 * ahead;
  const my = ay + fx * side * 2 * ahead;
  const length = Math.hypot(mx, my) || 1;
  return { x: mx / length, y: my / length };
}
