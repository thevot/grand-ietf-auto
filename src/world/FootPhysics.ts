import { GAME_CONFIG } from '../core/Config';

export const FOOT_TURN_RATE_RAD = 0.092;
export const FOOT_BACKWARD_MULTIPLIER = 0.68;
export const FOOT_SWIM_MULTIPLIER = 0.52;
export const FOOT_SPRINT_MULTIPLIER = 1.62;
export const FOOT_JUMP_VELOCITY = 5.4;
export const FOOT_GRAVITY = 0.42;
export const CAR_ROOF_HEIGHT = 10;

export const STAMINA_MAX = 100;
export const STAMINA_DRAIN_PER_SEC = 26;
export const STAMINA_REGEN_WALK_PER_SEC = 18;
export const STAMINA_REGEN_IDLE_PER_SEC = 24;
export const STAMINA_REGEN_DELAY_MS = 450;
export const STAMINA_EXHAUST_RECOVER_THRESHOLD = 30;

export interface StaminaState {
  value: number; // 0..100
  exhausted: boolean;
  regenDelayMs: number;
}

export function createInitialStaminaState(): StaminaState {
  return {
    value: STAMINA_MAX,
    exhausted: false,
    regenDelayMs: 0,
  };
}

/**
 * Pure 60Hz sprint stamina state machine.
 * Holding SHIFT while moving on dry land drains stamina; reaching 0 triggers `exhausted`
 * until stamina recovers to at least 30%, preventing spam micro-sprinting.
 */
export function stepStamina(
  state: StaminaState,
  wantSprint: boolean,
  isMoving: boolean,
  inWater: boolean,
  dtMs: number,
): { next: StaminaState; sprinting: boolean } {
  const dtSec = dtMs / 1000;
  const canSprint = wantSprint && isMoving && !inWater && !state.exhausted && state.value > 0;

  if (canSprint) {
    const nextVal = Math.max(0, state.value - STAMINA_DRAIN_PER_SEC * dtSec);
    const nowExhausted = nextVal <= 0;
    return {
      next: {
        value: nextVal,
        exhausted: nowExhausted,
        regenDelayMs: STAMINA_REGEN_DELAY_MS,
      },
      sprinting: !nowExhausted,
    };
  }

  let delay = Math.max(0, state.regenDelayMs - dtMs);
  let nextVal = state.value;
  if (delay <= 0 && nextVal < STAMINA_MAX) {
    const rate = isMoving ? STAMINA_REGEN_WALK_PER_SEC : STAMINA_REGEN_IDLE_PER_SEC;
    nextVal = Math.min(STAMINA_MAX, nextVal + rate * dtSec);
  }
  const stillExhausted = state.exhausted && nextVal < STAMINA_EXHAUST_RECOVER_THRESHOLD;
  if (nextVal >= STAMINA_MAX) delay = 0;

  return {
    next: {
      value: nextVal,
      exhausted: stillExhausted,
      regenDelayMs: delay,
    },
    sprinting: false,
  };
}

/** Swimming is free for a few seconds; after that it wears you out and then starts to drown you. */
export const SWIM_GRACE_MS = 5000;
export const SWIM_STAMINA_DRAIN_PER_SEC = 10;
export const DROWNING_HP_PER_SEC = 5;

/** One step of water exposure: stamina goes first, health only once stamina is gone. */
export function stepSwimFatigue(
  swimMs: number,
  stamina: StaminaState,
  inWater: boolean,
  dtMs: number,
): { swimMs: number; stamina: StaminaState; hpLoss: number } {
  if (!inWater) return { swimMs: 0, stamina, hpLoss: 0 };
  const nextSwimMs = swimMs + dtMs;
  if (nextSwimMs <= SWIM_GRACE_MS) return { swimMs: nextSwimMs, stamina, hpLoss: 0 };

  const dtSec = dtMs / 1000;
  const value = Math.max(0, stamina.value - SWIM_STAMINA_DRAIN_PER_SEC * dtSec);
  return {
    swimMs: nextSwimMs,
    // Keeping the regen delay armed stops stamina from recovering while still in the water
    stamina: { value, exhausted: stamina.exhausted || value <= 0, regenDelayMs: STAMINA_REGEN_DELAY_MS },
    hpLoss: stamina.value <= 0 ? DROWNING_HP_PER_SEC * dtSec : 0,
  };
}

/** Calculates HP damage dealt to the on-foot player when struck by a moving vehicle. */
export function calculatePlayerVehicleHitDamage(impactSpeed: number): number {
  if (impactSpeed < 1.7) return 0;
  return Math.min(38, Math.max(8, Math.round(8 + (impactSpeed - 1.7) * 5.2)));
}

export interface OnFootInput {
  angle: number;
  /** -1 = rotate left (CCW) or move West, +1 = rotate right (CW) or move East */
  turnInput: number;
  /** +1 = walk forward / North, -1 = walk backward / South */
  moveInput: number;
  /** True when swimming in water (slower movement and gentler turn rate) */
  inWater?: boolean;
  /** True when actively sprinting (SHIFT held with available stamina on dry land) */
  sprinting?: boolean;
  /** 'tank' = GTA 1 character-relative (default), 'screen' = directional accessibility option */
  controlMode?: 'tank' | 'screen';
  /** Temporary speed multiplier (the RUNNINGCODE code). */
  speedBoost?: number;
}

export interface OnFootStepResult {
  vx: number;
  vy: number;
  angle: number;
  speed: number;
  isMoving: boolean;
}

export interface FootJumpState {
  zHeight: number;
  zVelocity: number;
  airborne: boolean;
  onCarRoof: boolean;
}

export function createInitialFootJumpState(): FootJumpState {
  return {
    zHeight: 0,
    zVelocity: 0,
    airborne: false,
    onCarRoof: false,
  };
}

export function triggerFootJump(state: FootJumpState): FootJumpState {
  if (state.airborne) return state;
  return {
    zHeight: Math.max(state.zHeight, 0.5),
    zVelocity: FOOT_JUMP_VELOCITY,
    airborne: true,
    onCarRoof: false,
  };
}

/**
 * Pure 60Hz vertical hop step for the on-foot character.
 * Supports landing cleanly on top of a vehicle roof (CAR_ROOF_HEIGHT) or returning to ground (0).
 */
export function stepFootJump(
  state: FootJumpState,
  overlappingCarRoof: boolean,
): { next: FootJumpState; justLanded: boolean; landedOnCar: boolean } {
  const floorZ = overlappingCarRoof ? CAR_ROOF_HEIGHT : 0;

  // Walked off a car roof edge -> gently drop back down to ground
  if (!state.airborne && state.onCarRoof && !overlappingCarRoof) {
    return {
      next: {
        zHeight: CAR_ROOF_HEIGHT,
        zVelocity: -0.6,
        airborne: true,
        onCarRoof: false,
      },
      justLanded: false,
      landedOnCar: false,
    };
  }

  if (!state.airborne) {
    return { next: state, justLanded: false, landedOnCar: false };
  }

  const nextVel = state.zVelocity - FOOT_GRAVITY;
  const nextHeight = state.zHeight + nextVel;

  // Only land on roof when descending past roof height
  if (nextVel <= 0 && nextHeight <= floorZ) {
    return {
      next: {
        zHeight: floorZ,
        zVelocity: 0,
        airborne: false,
        onCarRoof: overlappingCarRoof,
      },
      justLanded: true,
      landedOnCar: overlappingCarRoof,
    };
  }

  return {
    next: {
      zHeight: nextHeight,
      zVelocity: nextVel,
      airborne: true,
      onCarRoof: false,
    },
    justLanded: false,
    landedOnCar: false,
  };
}

/**
 * Pure GTA 1 / GTA 2 character-relative (tank) movement step at 60Hz.
 * Left/Right rotate facing angle; Up/Down move forward/backward along facing angle.
 */
export function computeOnFootStep(input: OnFootInput): OnFootStepResult {
  const gait = input.inWater
    ? FOOT_SWIM_MULTIPLIER
    : input.sprinting
      ? FOOT_SPRINT_MULTIPLIER
      : 1.0;
  const speedMult = gait * (input.speedBoost ?? 1);

  if (input.controlMode === 'screen') {
    const mx = input.turnInput;
    const my = -input.moveInput; // Up (+1) -> North (-Y)
    const len = Math.hypot(mx, my);
    if (len < 0.01) {
      return { vx: 0, vy: 0, angle: input.angle, speed: 0, isMoving: false };
    }
    const speed = GAME_CONFIG.FOOT_SPEED * speedMult;
    const vx = (mx / len) * speed;
    const vy = (my / len) * speed;
    return {
      vx,
      vy,
      angle: Math.atan2(vy, vx),
      speed,
      isMoving: true,
    };
  }

  const turnMult = input.inWater ? 0.78 : 1.0;
  const nextAngle = input.angle + input.turnInput * FOOT_TURN_RATE_RAD * turnMult;
  let signedSpeed = 0;

  if (input.moveInput > 0) {
    signedSpeed = GAME_CONFIG.FOOT_SPEED * speedMult * Math.min(1, input.moveInput);
  } else if (input.moveInput < 0) {
    signedSpeed =
      GAME_CONFIG.FOOT_SPEED * speedMult * FOOT_BACKWARD_MULTIPLIER * Math.max(-1, input.moveInput);
  }

  const vx = Math.cos(nextAngle) * signedSpeed;
  const vy = Math.sin(nextAngle) * signedSpeed;
  const speed = Math.abs(signedSpeed);

  return {
    vx,
    vy,
    angle: nextAngle,
    speed,
    isMoving: speed > 0.05,
  };
}
