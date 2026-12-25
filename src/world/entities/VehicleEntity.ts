import Phaser from 'phaser';
import { vehicleTextureKey } from '../../assets/AssetManifest';
import { GAME_CONFIG } from '../../core/Config';
import type { VehicleSpec } from '../../schemas/vehicle';
import type { BuildingSpec } from '../CityMap';
import { isPointInWater } from '../CityMap';
import {
  applyChassisDamage,
  computeDrivingStep,
  createInitialJumpState,
  launchJump,
  stepJumpState,
  type DriveInput,
  type DrivingStepResult,
  type JumpState,
} from '../DrivingPhysics';
import { COLLISION_CAT } from './PlayerEntity';

export class VehicleEntity {
  /** Current effective spec (the catalog spec plus any purchased garage upgrades). */
  public spec: VehicleSpec;
  public readonly sprite: Phaser.Physics.Matter.Image;
  public readonly shadow: Phaser.GameObjects.Rectangle;
  public readonly headlightGlowL: Phaser.GameObjects.Triangle;
  public readonly headlightGlowR: Phaser.GameObjects.Triangle;
  public readonly brakeGlowL: Phaser.GameObjects.Arc;
  public readonly brakeGlowR: Phaser.GameObjects.Arc;
  public integrity: number;
  public jumpState: JumpState = createInitialJumpState();
  public driftPointsBuffer = 0;
  public driftDurationMs = 0;
  public wasDrifting = false;
  public lastRampCooldownMs = 0;
  public damageCooldownMs = 0;
  public isTrafficControlled = false;
  public sinking = false;
  public sinkProgress = 0;
  public readonly homeX: number;
  public readonly homeY: number;
  public readonly homeAngle: number;

  constructor(scene: Phaser.Scene, spec: VehicleSpec, x: number, y: number, angleRad = 0) {
    this.spec = spec;
    this.integrity = spec.maxIntegrity;
    this.homeX = x;
    this.homeY = y;
    this.homeAngle = angleRad;

    this.shadow = scene.add
      .rectangle(x + 4, y + 5, spec.height, spec.width, 0x000000, 0.34)
      .setDepth(18)
      .setRotation(angleRad);

    // Dual symmetric warm arcade headlight beams (non-negative local box [0..76] x [0..34] so origin (0, 0.5) centers apex at (0, 0)!)
    this.headlightGlowL = scene.add
      .triangle(x, y, 0, 17, 76, 0, 76, 34, 0xfff3b0, 0.13)
      .setOrigin(0, 0.5)
      .setDepth(19)
      .setVisible(false);
    this.headlightGlowR = scene.add
      .triangle(x, y, 0, 17, 76, 0, 76, 34, 0xfff3b0, 0.13)
      .setOrigin(0, 0.5)
      .setDepth(19)
      .setVisible(false);
    this.brakeGlowL = scene.add.circle(x, y, 3.2, 0xff2a3c, 0.92).setDepth(21).setVisible(false);
    this.brakeGlowR = scene.add.circle(x, y, 3.2, 0xff2a3c, 0.92).setDepth(21).setVisible(false);

    this.sprite = scene.matter.add.image(x, y, vehicleTextureKey(spec.id), undefined, {
      chamfer: { radius: 8 },
      frictionAir: 0.014,
      friction: 0,
      frictionStatic: 0,
      restitution: 0.28,
      mass: spec.mass,
      label: `vehicle:${spec.id}`,
      collisionFilter: {
        category: COLLISION_CAT.VEHICLE,
        mask: COLLISION_CAT.WALL | COLLISION_CAT.VEHICLE | COLLISION_CAT.PROP | COLLISION_CAT.PLAYER,
      },
    });

    this.sprite.setRotation(angleRad);
    this.sprite.setDepth(20);
    this.sprite.setData('entityType', 'vehicle');
    this.sprite.setData('vehicle', this);
  }

  get x(): number {
    return this.sprite.x;
  }

  get y(): number {
    return this.sprite.y;
  }

  get rotation(): number {
    return this.sprite.rotation;
  }

  getBody(): MatterJS.BodyType {
    return this.sprite.body as MatterJS.BodyType;
  }

  step(
    input: DriveInput,
    dtMs: number,
    surfaceSlipBoost = 1,
    surfaceSpeedFactor = 1,
  ): {
    physics: DrivingStepResult;
    driftFinished: { points: number; durationMs: number } | null;
    landedDistanceMeters: number | null;
  } {
    if (this.lastRampCooldownMs > 0) {
      this.lastRampCooldownMs = Math.max(0, this.lastRampCooldownMs - dtMs);
    }
    if (this.damageCooldownMs > 0) {
      this.damageCooldownMs = Math.max(0, this.damageCooldownMs - dtMs);
    }

    const body = this.getBody();
    const physics = computeDrivingStep({
      vx: body.velocity.x,
      vy: body.velocity.y,
      angle: this.sprite.rotation,
      spec: this.spec,
      input,
      airborne: this.jumpState.airborne,
      surfaceSlipBoost,
      surfaceSpeedFactor,
    });

    this.sprite.setVelocity(physics.vx, physics.vy);
    this.sprite.setAngularVelocity(0);
    this.sprite.setRotation(physics.angle);

    // Step airborne jump state
    const jumpStep = stepJumpState(this.jumpState, this.sprite.x, this.sprite.y);
    this.jumpState = jumpStep.next;

    // Visual airborne lift + shadow offset
    const liftScale = 1 + Math.min(0.45, this.jumpState.zHeight * 0.0085);
    this.sprite.setScale(liftScale);
    this.sprite.setDepth(this.jumpState.airborne ? 45 : 20);

    const shadowOffset = 4 + this.jumpState.zHeight * 0.42;
    this.shadow
      .setPosition(this.sprite.x + shadowOffset, this.sprite.y + shadowOffset + 1)
      .setRotation(this.sprite.rotation)
      .setAlpha(Math.max(0.14, 0.34 - this.jumpState.zHeight * 0.003));

    // Sync headlight cone & brake lights if active
    this.syncLights(false, false);

    // Drift scoring accumulator (never score drift while wrecked or being shoved at 0% integrity!)
    let driftFinished: { points: number; durationMs: number } | null = null;
    if (!this.isWrecked() && physics.isDrifting && !this.jumpState.airborne) {
      this.driftDurationMs += dtMs;
      this.driftPointsBuffer +=
        (GAME_CONFIG.DRIFT_POINTS_PER_SECOND * (dtMs / 1000)) *
        (0.6 + physics.driftIntensity * 0.9);
      this.wasDrifting = true;
    } else if (this.wasDrifting) {
      if (!this.isWrecked()) {
        const committed = Math.round(this.driftPointsBuffer);
        if (committed >= GAME_CONFIG.DRIFT_MIN_COMMIT_POINTS) {
          driftFinished = {
            points: committed,
            durationMs: Math.round(this.driftDurationMs),
          };
        }
      }
      this.driftPointsBuffer = 0;
      this.driftDurationMs = 0;
      this.wasDrifting = false;
    }

    return {
      physics,
      driftFinished,
      landedDistanceMeters: jumpStep.landedDistanceMeters,
    };
  }

  tryLaunchRamp(): boolean {
    if (this.jumpState.airborne || this.lastRampCooldownMs > 0 || this.isWrecked()) return false;
    const body = this.getBody();
    const speed = Math.hypot(body.velocity.x, body.velocity.y);
    const launched = launchJump(this.jumpState, this.sprite.x, this.sprite.y, speed);
    if (launched.airborne) {
      this.jumpState = launched;
      this.lastRampCooldownMs = 700;
      // Snappy arcade ramp turbo kick so stunt jumps feel thrilling!
      const boostFactor = Math.min(1.22, (this.spec.maxSpeed * 1.24) / Math.max(0.1, speed));
      if (boostFactor > 1) {
        this.sprite.setVelocity(body.velocity.x * boostFactor, body.velocity.y * boostFactor);
      }
      return true;
    }
    return false;
  }

  applyDamage(
    amount: number,
    ignoreCooldown = false,
  ): { applied: number; justWrecked: boolean } {
    if (!ignoreCooldown && this.damageCooldownMs > 0) {
      return { applied: 0, justWrecked: false };
    }
    const prev = this.integrity;
    const { nextIntegrity, justWrecked } = applyChassisDamage(prev, amount);
    this.integrity = nextIntegrity;
    const applied = prev - nextIntegrity;
    if (applied > 0 && !ignoreCooldown) {
      this.damageCooldownMs = 450;
    }

    if (justWrecked) {
      this.sprite.setTint(0x555c66);
    }

    // Cancel active unbanked drift on hard crash
    if (amount >= 8 || justWrecked) {
      this.driftPointsBuffer = 0;
      this.driftDurationMs = 0;
      this.wasDrifting = false;
    }
    return { applied, justWrecked };
  }

  isWrecked(): boolean {
    return this.integrity <= 0 || this.sinking;
  }

  /**
   * Swaps in an upgraded spec (TLS Armor, Jumbo Frames, BBR Engine), keeping the same
   * relative chassis condition so buying armor never repairs a wreck for free.
   */
  applyUpgradedSpec(next: VehicleSpec): void {
    if (next === this.spec) return;
    const ratio = this.spec.maxIntegrity > 0 ? this.integrity / this.spec.maxIntegrity : 1;
    this.spec = next;
    this.integrity = Math.min(next.maxIntegrity, Math.round(next.maxIntegrity * ratio));
  }

  startSinking(): boolean {
    if (this.sinking) return false;
    this.sinking = true;
    this.sinkProgress = 0;
    this.integrity = 0;
    this.driftPointsBuffer = 0;
    this.driftDurationMs = 0;
    this.wasDrifting = false;
    this.syncLights(false, false);
    this.sprite.setTint(0x1f7b99);
    this.sprite.setDepth(14);
    return true;
  }

  /** Animates vehicle sinking underwater; returns true once fully submerged. */
  stepSinking(dtMs: number): boolean {
    if (!this.sinking) return false;
    this.syncLights(false, false);
    const body = this.getBody();
    this.sprite.setVelocity(body.velocity.x * 0.86, body.velocity.y * 0.86);
    this.sprite.setAngularVelocity(0);

    this.sinkProgress = Math.min(1, this.sinkProgress + dtMs / 1500);
    const scale = 1 - this.sinkProgress * 0.52;
    const alpha = Math.max(0, 1 - this.sinkProgress);
    this.sprite.setScale(scale).setAlpha(alpha);
    this.shadow
      .setPosition(this.sprite.x + 2, this.sprite.y + 3)
      .setRotation(this.sprite.rotation)
      .setAlpha(alpha * 0.25);

    return this.sinkProgress >= 1;
  }

  restoreFromWater(x = this.homeX, y = this.homeY, angleRad = this.homeAngle): void {
    this.sinking = false;
    this.sinkProgress = 0;
    this.jumpState = createInitialJumpState();
    this.sprite
      .setPosition(x, y)
      .setVelocity(0, 0)
      .setAngularVelocity(0)
      .setRotation(angleRad)
      .setScale(1)
      .setAlpha(1)
      .setDepth(20);
    this.shadow.setAlpha(0.34);
    this.repair();
  }

  private paintTint: number | null = null;

  applyRespray(tintHex: number): void {
    this.paintTint = tintHex;
    this.integrity = this.spec.maxIntegrity;
    this.sprite.setTint(tintHex);
  }

  /** Restores the chassis, fully unless a lower integrity is given. */
  repair(integrity = this.spec.maxIntegrity): void {
    this.integrity = Math.min(this.spec.maxIntegrity, integrity);
    if (this.paintTint !== null) {
      this.sprite.setTint(this.paintTint);
    } else {
      this.sprite.clearTint();
    }
  }

  /** Returns rear wheel world positions for crisp dual skidmarks */
  getRearWheelPositions(): [{ x: number; y: number }, { x: number; y: number }] {
    const cos = Math.cos(this.sprite.rotation);
    const sin = Math.sin(this.sprite.rotation);
    const rx = -sin;
    const ry = cos;
    const rearOffset = -(this.spec.height * 0.34);
    const halfTrack = this.spec.width * 0.36;

    const cx = this.sprite.x + cos * rearOffset;
    const cy = this.sprite.y + sin * rearOffset;

    return [
      { x: cx + rx * halfTrack, y: cy + ry * halfTrack },
      { x: cx - rx * halfTrack, y: cy - ry * halfTrack },
    ];
  }

  syncLights(isPlayerDriven: boolean, braking: boolean): void {
    const showHeadlights = isPlayerDriven && !this.sinking && !this.isWrecked();
    if (!showHeadlights) {
      this.headlightGlowL.setVisible(false);
      this.headlightGlowR.setVisible(false);
      this.brakeGlowL.setVisible(false);
      this.brakeGlowR.setVisible(false);
      return;
    }

    const cos = Math.cos(this.sprite.rotation);
    const sin = Math.sin(this.sprite.rotation);
    const rx = -sin;
    const ry = cos;
    const frontOff = this.spec.height * 0.48;
    const rearOff = -this.spec.height * 0.48;
    const halfTrack = this.spec.width * 0.30;

    this.headlightGlowL
      .setVisible(true)
      .setPosition(
        this.sprite.x + cos * frontOff + rx * halfTrack,
        this.sprite.y + sin * frontOff + ry * halfTrack,
      )
      .setRotation(this.sprite.rotation);
    this.headlightGlowR
      .setVisible(true)
      .setPosition(
        this.sprite.x + cos * frontOff - rx * halfTrack,
        this.sprite.y + sin * frontOff - ry * halfTrack,
      )
      .setRotation(this.sprite.rotation);

    if (braking) {
      this.brakeGlowL
        .setVisible(true)
        .setPosition(
          this.sprite.x + cos * rearOff + rx * halfTrack,
          this.sprite.y + sin * rearOff + ry * halfTrack,
        );
      this.brakeGlowR
        .setVisible(true)
        .setPosition(
          this.sprite.x + cos * rearOff - rx * halfTrack,
          this.sprite.y + sin * rearOff - ry * halfTrack,
        );
    } else {
      this.brakeGlowL.setVisible(false);
      this.brakeGlowR.setVisible(false);
    }
  }

  /** Safe exit offset: tries driver left, passenger right, rear, then front to avoid walls or water */
  getExitPosition(buildings?: readonly BuildingSpec[]): { x: number; y: number } {
    const cos = Math.cos(this.sprite.rotation);
    const sin = Math.sin(this.sprite.rotation);
    const sideOff = this.spec.width * 0.5 + 22;
    const endOff = this.spec.height * 0.5 + 20;

    const candidates = [
      { x: this.sprite.x + sin * sideOff, y: this.sprite.y - cos * sideOff }, // Left
      { x: this.sprite.x - sin * sideOff, y: this.sprite.y + cos * sideOff }, // Right
      { x: this.sprite.x - cos * endOff, y: this.sprite.y - sin * endOff }, // Rear
      { x: this.sprite.x + cos * endOff, y: this.sprite.y + sin * endOff }, // Front
    ];

    const isClear = (pt: { x: number; y: number }, allowWater: boolean): boolean => {
      if (pt.x < 96 || pt.x > GAME_CONFIG.WORLD_WIDTH - 96 || pt.y < 96 || pt.y > GAME_CONFIG.WORLD_HEIGHT - 96) {
        return false;
      }
      if (!allowWater && isPointInWater(pt.x, pt.y)) return false;
      if (buildings) {
        for (const b of buildings) {
          if (
            Math.abs(pt.x - b.x) < b.w * 0.5 + 14 &&
            Math.abs(pt.y - b.y) < b.h * 0.5 + 14
          ) {
            return false;
          }
        }
      }
      return true;
    };

    for (const c of candidates) {
      if (isClear(c, false)) return c;
    }
    for (const c of candidates) {
      if (isClear(c, true)) return c;
    }
    return candidates[0]!;
  }
}
