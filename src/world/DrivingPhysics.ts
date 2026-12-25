import { GAME_CONFIG } from '../core/Config';
import type { VehicleSpec } from '../schemas/vehicle';

export interface DriveInput {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1..1 (left = -1, right = +1)
  handbrake: boolean;
}

export interface DrivingStepInput {
  vx: number;
  vy: number;
  angle: number;
  spec: VehicleSpec;
  input: DriveInput;
  airborne: boolean;
  /** Optional surface lateral slip multiplier (> 1.0 = looser off-road drift on beach sand). */
  surfaceSlipBoost?: number;
  /** Optional top speed and acceleration multiplier (< 1.0 = soft ground such as beach sand). */
  surfaceSpeedFactor?: number;
}

/** Cars are a little slower on beach sand. */
export const SAND_SPEED_FACTOR = 0.85;
/** How fast the excess speed bleeds off when a fast car rolls onto soft ground (per 60 Hz step). */
const SOFT_GROUND_BLEED = 0.09;

export interface DrivingStepResult {
  vx: number;
  vy: number;
  angle: number;
  forwardSpeed: number;
  lateralSpeed: number;
  speed: number;
  speedKmh: number;
  isDrifting: boolean;
  isHandbraking: boolean;
  driftIntensity: number; // 0..1
  skidIntensity: number; // 0..1 (drift OR rear-wheel handbrake lock)
}

export function computeDrivingStep(params: DrivingStepInput): DrivingStepResult {
  const { vx, vy, angle, spec, input, airborne } = params;

  const fx = Math.cos(angle);
  const fy = Math.sin(angle);
  const rx = -fy;
  const ry = fx;

  let forwardSpeed = vx * fx + vy * fy;
  let lateralSpeed = vx * rx + vy * ry;
  let nextAngle = angle;
  const entrySpeed = forwardSpeed;
  const speedFactor = params.surfaceSpeedFactor ?? 1;
  const acceleration = spec.acceleration * speedFactor;

  if (!airborne) {
    // 1. Longitudinal acceleration / braking / reverse / handbrake
    if (input.handbrake) {
      // Real arcade handbrake: strong longitudinal bite on rear wheel lock.
      // Holding throttle + steer keeps enough momentum for a powerslide;
      // pulling handbrake alone screeches quickly to a stop.
      const isPowersliding = input.throttle > 0 && input.steer !== 0;
      if (isPowersliding) {
        forwardSpeed += input.throttle * acceleration * 0.45;
        forwardSpeed *= 0.962;
      } else {
        const handbrakeDecel = spec.brakeForce * 1.15;
        if (forwardSpeed > 0) {
          forwardSpeed = Math.max(0, forwardSpeed - handbrakeDecel);
        } else if (forwardSpeed < 0) {
          forwardSpeed = Math.min(0, forwardSpeed + handbrakeDecel);
        }
        forwardSpeed *= 0.94;
      }
    } else {
      if (input.throttle > 0) {
        // Snappy arcade low-end torque
        const torqueBoost = forwardSpeed < spec.maxSpeed * 0.45 ? 1.3 : 1.0;
        forwardSpeed += input.throttle * acceleration * torqueBoost;
      }

      if (input.brake > 0) {
        if (forwardSpeed > 0.25) {
          forwardSpeed = Math.max(0, forwardSpeed - input.brake * spec.brakeForce);
        } else {
          forwardSpeed -= input.brake * (spec.acceleration * 0.72);
        }
      }

      // Natural rolling resistance when coasting
      if (input.throttle === 0 && input.brake === 0) {
        forwardSpeed *= 0.978;
      }
    }

    if (Math.abs(forwardSpeed) < 0.04) {
      forwardSpeed = 0;
    }

    // Clamp forward & reverse speed. Rolling onto soft ground at speed slows you down progressively
    // instead of snapping to the lower cap.
    const maxForward = spec.maxSpeed * speedFactor;
    const ceiling = speedFactor < 1 ? Math.max(maxForward, entrySpeed - SOFT_GROUND_BLEED) : maxForward;
    forwardSpeed = Math.max(-spec.reverseSpeed * speedFactor, Math.min(ceiling, forwardSpeed));

    // 2. Speed-dependent arcade steering (allow tiny low-speed unstuck turn when holding throttle/brake)
    const absFwd = Math.abs(forwardSpeed);
    const tryingToMove = input.throttle > 0 || input.brake > 0;
    if ((absFwd > 0.2 || tryingToMove) && input.steer !== 0) {
      const effectiveSpeed = Math.max(absFwd, tryingToMove ? 0.55 : 0);
      const speedRatio = Math.min(1, effectiveSpeed / (spec.maxSpeed * 0.35));
      const highSpeedDamp = absFwd > spec.maxSpeed * 0.7 ? 0.86 : 1.0;
      const driftTurnBoost = input.handbrake ? 1.42 : 1.0;
      const directionSign =
        absFwd > 0.12 ? (forwardSpeed >= 0 ? 1 : -1) : input.brake > 0 && input.throttle === 0 ? -1 : 1;
      nextAngle +=
        input.steer *
        spec.turnRate *
        speedRatio *
        highSpeedDamp *
        driftTurnBoost *
        directionSign;
    }

    // 3. Re-project velocity onto new heading and damp lateral slip
    const nextFx = Math.cos(nextAngle);
    const nextFy = Math.sin(nextAngle);
    const nextRx = -nextFy;
    const nextRy = nextFx;

    // Preserve momentum across the turn so steering naturally creates lateral slip!
    const worldVx = forwardSpeed * fx + lateralSpeed * rx;
    const worldVy = forwardSpeed * fy + lateralSpeed * ry;

    forwardSpeed = worldVx * nextFx + worldVy * nextFy;
    lateralSpeed = worldVx * nextRx + worldVy * nextRy;

    const baseGrip = input.handbrake ? spec.driftGrip : spec.normalGrip;
    const grip = Math.min(0.97, baseGrip * (params.surfaceSlipBoost ?? 1));
    lateralSpeed *= grip;
    if (Math.abs(lateralSpeed) < 0.03) {
      lateralSpeed = 0;
    }

    const finalVx = forwardSpeed * nextFx + lateralSpeed * nextRx;
    const finalVy = forwardSpeed * nextFy + lateralSpeed * nextRy;
    const speed = Math.hypot(finalVx, finalVy);
    const absLat = Math.abs(lateralSpeed);
    const isDrifting =
      absLat >= GAME_CONFIG.DRIFT_MIN_LATERAL_SPEED &&
      Math.abs(forwardSpeed) >= GAME_CONFIG.DRIFT_MIN_FORWARD_SPEED;
    const isHandbraking = input.handbrake && speed >= 0.8;
    const driftIntensity = isDrifting
      ? Math.min(1, (absLat - GAME_CONFIG.DRIFT_MIN_LATERAL_SPEED) / 3.4 + 0.25)
      : 0;
    const handbrakeSkid = isHandbraking ? Math.min(1, speed / (spec.maxSpeed * 0.75)) : 0;
    const skidIntensity = Math.max(driftIntensity, handbrakeSkid);

    return {
      vx: finalVx,
      vy: finalVy,
      angle: nextAngle,
      forwardSpeed,
      lateralSpeed,
      speed,
      speedKmh: Math.round(speed * GAME_CONFIG.SPEED_TO_KMH),
      isDrifting,
      isHandbraking,
      driftIntensity,
      skidIntensity,
    };
  }

  // Airborne: preserve horizontal momentum, tiny air drag, slight pitch-free yaw control
  const airVx = vx * 0.997;
  const airVy = vy * 0.997;
  const speed = Math.hypot(airVx, airVy);

  return {
    vx: airVx,
    vy: airVy,
    angle: nextAngle + input.steer * 0.012,
    forwardSpeed: airVx * fx + airVy * fy,
    lateralSpeed: airVx * rx + airVy * ry,
    speed,
    speedKmh: Math.round(speed * GAME_CONFIG.SPEED_TO_KMH),
    isDrifting: false,
    isHandbraking: false,
    driftIntensity: 0,
    skidIntensity: 0,
  };
}

export interface JumpState {
  zHeight: number;
  zVelocity: number;
  airborne: boolean;
  startX: number;
  startY: number;
}

export function createInitialJumpState(): JumpState {
  return {
    zHeight: 0,
    zVelocity: 0,
    airborne: false,
    startX: 0,
    startY: 0,
  };
}

export function launchJump(
  state: JumpState,
  x: number,
  y: number,
  launchSpeed: number,
): JumpState {
  if (state.airborne || launchSpeed < GAME_CONFIG.RAMP_MIN_LAUNCH_SPEED) {
    return state;
  }
  return {
    zHeight: 1,
    zVelocity: Math.min(10.5, launchSpeed * 0.95),
    airborne: true,
    startX: x,
    startY: y,
  };
}

export function stepJumpState(
  state: JumpState,
  currentX: number,
  currentY: number,
): { next: JumpState; landedDistanceMeters: number | null } {
  if (!state.airborne) {
    return { next: state, landedDistanceMeters: null };
  }

  const nextVel = state.zVelocity - GAME_CONFIG.GRAVITY_Z;
  const nextHeight = state.zHeight + nextVel;

  if (nextHeight <= 0) {
    const distPx = Math.hypot(currentX - state.startX, currentY - state.startY);
    const meters = Math.round((distPx / GAME_CONFIG.PIXELS_PER_METER) * 10) / 10;
    return {
      next: createInitialJumpState(),
      landedDistanceMeters: meters,
    };
  }

  return {
    next: {
      ...state,
      zHeight: nextHeight,
      zVelocity: nextVel,
    },
    landedDistanceMeters: null,
  };
}

export function calculateImpactDamage(impactSpeed: number, mass: number): number {
  if (impactSpeed < 3.4) return 0;
  const raw = (impactSpeed - 3.0) * (3.0 / Math.sqrt(mass));
  return Math.min(22, Math.max(1, Math.round(raw)));
}

export function applyChassisDamage(
  currentIntegrity: number,
  damage: number,
): { nextIntegrity: number; justWrecked: boolean } {
  if (damage <= 0 || currentIntegrity <= 0) {
    return { nextIntegrity: Math.max(0, currentIntegrity), justWrecked: false };
  }
  const nextIntegrity = Math.max(0, currentIntegrity - damage);
  return {
    nextIntegrity,
    justWrecked: currentIntegrity > 0 && nextIntegrity === 0,
  };
}

/**
 * Tests whether point (px, py) lies inside a rotated rectangle (oriented bounding box)
 * centered at (cx, cy), facing `angle` (+X axis = length, +Y local = width),
 * expanded by `padding` (e.g., pedestrian radius).
 */
export function isPointInOrientedBox(
  px: number,
  py: number,
  cx: number,
  cy: number,
  length: number,
  width: number,
  angle: number,
  padding = 0,
): boolean {
  const dx = px - cx;
  const dy = py - cy;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const localX = dx * cos + dy * sin;
  const localY = -dx * sin + dy * cos;
  return (
    Math.abs(localX) <= length * 0.5 + padding &&
    Math.abs(localY) <= width * 0.5 + padding
  );
}
