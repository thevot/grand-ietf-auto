import type { StickVector } from '../core/VirtualInput';
import type { VehicleSpec } from '../schemas/vehicle';
import { computeDrivingStep, type DriveInput } from './DrivingPhysics';

const DEG = Math.PI / 180;

/** How the touch stick drives, in one place, to be tuned by playing on a phone. */
export const HEADING_DRIVE = {
  /** The angle still to turn at which the steering is at full lock. */
  fullLock: 30 * DEG,
  /** A push further behind than this turns the car back: it brakes, then manoeuvres. */
  turnBack: 120 * DEG,
  /** The manoeuvre stops reversing once less than this is left to turn. */
  forwardAgain: 75 * DEG,
  /** The manoeuvre is over, and the car picks up speed again, within this. */
  aligned: 20 * DEG,
  /** Near straight behind, the side once chosen is kept, so that a shaky thumb cannot flip it. */
  keepSide: 150 * DEG,
  /** Below this forward speed the car may start to reverse. */
  crawlSpeed: 1,
  /** Speeds of the manoeuvre, forwards and back: a hit under 3.4 does no damage. */
  manoeuvreSpeed: 3,
  reverseSpeed: 2.7,
  /** Sharp turns are taken at the speed that turns within about this radius. */
  cornerRadius: 70,
  cornerFrom: 30 * DEG,
  cornerAt: 90 * DEG,
  /** Stick travel: the gentlest push, the one that asks for top speed, and the least share asked for. */
  gentlePush: 0.3,
  fullPush: 0.85,
  minShare: 0.3,
  /** With the handbrake held, this close to the heading it brakes instead of sliding. */
  straight: 2 * DEG,
  /** Blocked: moving less than this for this long, with this much still to turn... */
  blockedPx: 4,
  blockedMs: 350,
  blockedTurn: 40 * DEG,
  /** ...it tries the other gear for this long. */
  otherGearMs: 500,
} as const;

export interface HeadingDriveState {
  turningBack: boolean;
  reversing: boolean;
  /** Which way round it last turned: -1 or 1, and 0 before the first step. */
  side: number;
  /** At the last step the push was behind the car. */
  behind: boolean;
  otherGearMs: number;
  blockedMs: number;
  blockedAt: { x: number; y: number } | null;
}

export function createHeadingDriveState(): HeadingDriveState {
  return {
    turningBack: false,
    reversing: false,
    side: 0,
    behind: false,
    otherGearMs: 0,
    blockedMs: 0,
    blockedAt: null,
  };
}

export interface HeadingDriveParams {
  stick: StickVector;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  spec: VehicleSpec;
  handbrake: boolean;
  airborne: boolean;
  /** What the physics multiplies top speed and acceleration by (sand, cheats). */
  speedFactor: number;
  dtMs: number;
}

/**
 * Touch driving: the stick shows where to go, and each step this turns it into the throttle, brake and
 * steering that the keys would give. Pure, so that it can be tried against the driving physics.
 */
export function computeHeadingDrive(
  state: HeadingDriveState,
  params: HeadingDriveParams,
): { input: DriveInput; state: HeadingDriveState } {
  const T = HEADING_DRIVE;
  const { stick, x, y, vx, vy, angle, spec, handbrake, airborne, speedFactor, dtMs } = params;

  const toTurn = wrapAngle(Math.atan2(stick.y, stick.x) - angle);
  const off = Math.abs(toTurn);
  const forward = vx * Math.cos(angle) + vy * Math.sin(angle);
  // The side is kept only once the push is behind: a flick from ahead still turns the short way.
  const side = off > T.keepSide && state.behind ? state.side : Math.sign(toTurn) || 1;

  // The handbrake is the player's own way round: no manoeuvre while it is held.
  const turningBack = !handbrake && (off > T.turnBack || (state.turningBack && off > T.aligned));

  let reversing = state.reversing;
  let otherGearMs = Math.max(0, state.otherGearMs - dtMs);
  if (handbrake) {
    reversing = false;
    otherGearMs = 0;
  } else if (otherGearMs === 0) {
    reversing = reversing ? off > T.forwardAgain : off > T.turnBack && forward < T.crawlSpeed;
  }
  /** Still rolling forward with the stick behind: stop before turning. */
  const stopping = turningBack && !reversing && otherGearMs === 0 && off > T.turnBack;

  const top = spec.maxSpeed * speedFactor;
  const push = Math.min(1, Math.hypot(stick.x, stick.y));
  const share = clamp((push - T.gentlePush) / (T.fullPush - T.gentlePush), T.minShare, 1);
  let throttle = 0;
  let brake = 0;
  if (handbrake) {
    // The handbrake overrides the brake; the throttle keeps a slide going while steering.
    throttle = 1;
  } else if (reversing) {
    const wanted = Math.min(spec.reverseSpeed * speedFactor * share, T.reverseSpeed);
    // Gradual, like the throttle: an on and off brake would blink the stop lights.
    brake = clamp((wanted * 1.02 + forward) / (spec.acceleration * 0.72), 0, 1);
  } else {
    const corner = Math.min(top, T.cornerRadius * spec.turnRate);
    const sharpness = clamp((off - T.cornerFrom) / (T.cornerAt - T.cornerFrom), 0, 1);
    let wanted = Math.min(top * share, top + (corner - top) * sharpness);
    if (turningBack) wanted = stopping ? 0 : Math.min(wanted, T.manoeuvreSpeed);
    // With nothing holding it back it is a held accelerator: the physics sets the speed, also on sand.
    if (!turningBack && wanted >= top) throttle = 1;
    else if (forward > wanted + 0.5) brake = 1;
    else throttle = clamp((wanted * 1.02 - forward) / (spec.acceleration * speedFactor), 0, 1);
  }

  const turn = handbrake && off < T.straight ? 0 : side * Math.min(1, off / T.fullLock);
  // It stops in a straight line: steering at speed would throw the car against the buildings.
  let steer = stopping && forward >= T.crawlSpeed ? 0 : turn;
  if (steer !== 0) {
    // Rolling back, the same steering turns the other way: ask the physics rather than copy its rule.
    const trial = computeDrivingStep({
      vx,
      vy,
      angle,
      spec,
      airborne,
      surfaceSpeedFactor: speedFactor,
      input: { throttle, brake, steer, handbrake },
    });
    if (wrapAngle(trial.angle - angle) * steer < 0) steer = -steer;
  }

  const wedged =
    (throttle > 0 || brake > 0) &&
    off > T.blockedTurn &&
    state.blockedAt !== null &&
    Math.hypot(x - state.blockedAt.x, y - state.blockedAt.y) < T.blockedPx;
  let blockedMs = wedged ? state.blockedMs + dtMs : 0;
  if (blockedMs >= T.blockedMs) {
    reversing = !reversing;
    otherGearMs = T.otherGearMs;
    blockedMs = 0;
  }

  return {
    input: { throttle, brake, steer, handbrake },
    state: {
      turningBack,
      reversing,
      side,
      behind: off > T.turnBack,
      otherGearMs,
      blockedMs,
      blockedAt: wedged ? state.blockedAt : { x, y },
    },
  };
}

function wrapAngle(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
