import Phaser from 'phaser';
import { ASSET_KEYS } from '../../assets/AssetManifest';
import {
  computeOnFootStep,
  createInitialFootJumpState,
  createInitialStaminaState,
  stepFootJump,
  stepStamina,
  stepSwimFatigue,
  SWIM_GRACE_MS,
  triggerFootJump,
  type FootJumpState,
  type StaminaState,
} from '../FootPhysics';

/** Matter.js collision categories so jumping players vault OVER vehicles/props without clipping walls */
export const COLLISION_CAT = {
  WALL: 0x0001,
  VEHICLE: 0x0002,
  PROP: 0x0004,
  PLAYER: 0x0008,
} as const;

export class PlayerEntity {
  public readonly sprite: Phaser.Physics.Matter.Image;
  public jumpState: FootJumpState = createInitialFootJumpState();
  public staminaState: StaminaState = createInitialStaminaState();
  public isSwimming = false;
  public isSprinting = false;
  public hp = 100;
  public readonly maxHp = 100;
  public hurtInvulnMs = 0;
  /** Continuous time spent swimming; goes back to 0 on dry land */
  private swimMs = 0;
  private drowningAnnounced = false;

  private readonly shadow: Phaser.GameObjects.Ellipse;
  private readonly facingIndicator: Phaser.GameObjects.Triangle;
  private readonly punchArm: Phaser.GameObjects.Arc;
  private facingAngle = Math.PI / 2;
  private walkPhase = 0;
  private stunMs = 0;
  private knockVx = 0;
  private knockVy = 0;
  private punchCooldownMs = 0;
  private punchAnimMs = 0;
  private punchSide = 1;

  constructor(scene: Phaser.Scene, x: number, y: number) {
    this.shadow = scene.add.ellipse(x + 2, y + 3, 14, 10, 0x000000, 0.36).setDepth(22);

    this.sprite = scene.matter.add.image(x, y, ASSET_KEYS.PLAYER, undefined, {
      shape: { type: 'circle', radius: 8 },
      frictionAir: 0.25,
      friction: 0.05,
      mass: 0.6,
      label: 'player',
      collisionFilter: {
        category: COLLISION_CAT.PLAYER,
        mask: COLLISION_CAT.WALL | COLLISION_CAT.VEHICLE | COLLISION_CAT.PROP,
      },
    });

    this.sprite.setFixedRotation();
    this.sprite.setRotation(this.facingAngle);
    this.sprite.setDepth(24);
    this.sprite.setData('entityType', 'player');

    this.facingIndicator = scene.add
      .triangle(x, y, 0, -4, 7, 0, 0, 4, 0xf4d35e, 0.78)
      .setDepth(23);

    this.punchArm = scene.add
      .circle(x, y, 4.5, 0xf7d0a3, 1)
      .setStrokeStyle(1.5, 0x182028, 0.9)
      .setDepth(25)
      .setVisible(false);

    this.syncVisuals();
  }

  get x(): number {
    return this.sprite.x;
  }

  get y(): number {
    return this.sprite.y;
  }

  get angle(): number {
    return this.facingAngle;
  }

  isElevated(): boolean {
    return this.jumpState.airborne || this.jumpState.onCarRoof || this.jumpState.zHeight > 1;
  }

  setVisibleInWorld(visible: boolean): void {
    this.sprite.setVisible(visible);
    this.shadow.setVisible(visible);
    this.facingIndicator.setVisible(visible);
    if (!visible) {
      this.punchArm.setVisible(false);
    }
    const body = this.sprite.body as MatterJS.BodyType;
    body.isSensor = !visible;
    if (!visible) {
      this.sprite.setVelocity(0, 0);
      this.jumpState = createInitialFootJumpState();
      this.isSprinting = false;
      this.stunMs = 0;
      this.swimMs = 0;
      this.drowningAnnounced = false;
    }
  }

  teleport(x: number, y: number, angleRad?: number): void {
    this.sprite.setPosition(x, y);
    this.sprite.setVelocity(0, 0);
    if (angleRad !== undefined) {
      this.facingAngle = angleRad;
      this.sprite.setRotation(this.facingAngle);
    }
    this.syncVisuals();
  }

  tryJump(): boolean {
    if (this.jumpState.airborne || this.isSwimming || this.stunMs > 0) return false;
    this.jumpState = triggerFootJump(this.jumpState);
    this.applyCollisionMask();
    return true;
  }

  tryPunch(): boolean {
    if (this.punchCooldownMs > 0 || this.isSwimming || this.stunMs > 0) return false;
    this.punchCooldownMs = 340;
    this.punchAnimMs = 155;
    this.punchSide = -this.punchSide;
    this.syncVisuals();
    return true;
  }

  applyHitDamage(
    amount: number,
    knockVx: number,
    knockVy: number,
  ): { applied: number; justKnockedOut: boolean } {
    if (amount <= 0 || this.hurtInvulnMs > 0 || this.hp <= 0) {
      return { applied: 0, justKnockedOut: false };
    }
    const prev = this.hp;
    this.hp = Math.max(0, this.hp - amount);
    this.hurtInvulnMs = 1000;
    this.stunMs = 340;
    this.knockVx = knockVx;
    this.knockVy = knockVy;
    this.isSprinting = false;
    this.sprite.setTint(0xff6b6b);
    return {
      applied: prev - this.hp,
      justKnockedOut: prev > 0 && this.hp === 0,
    };
  }

  healFull(): void {
    this.hp = this.maxHp;
    this.staminaState = createInitialStaminaState();
    this.hurtInvulnMs = 0;
    this.stunMs = 0;
    this.swimMs = 0;
    this.drowningAnnounced = false;
    this.sprite.clearTint();
  }

  /**
   * Call once per step, after moving. Past a few seconds in the water the swimmer tires, and once
   * the stamina is gone they lose health. The flags are true only on the step where each phase starts.
   */
  applySwimFatigue(dtMs: number): { startedTiring: boolean; startedDrowning: boolean; knockedOut: boolean } {
    const wasTiring = this.swimMs > SWIM_GRACE_MS;
    const res = stepSwimFatigue(this.swimMs, this.staminaState, this.isSwimming, dtMs);
    this.swimMs = res.swimMs;
    this.staminaState = res.stamina;

    const prevHp = this.hp;
    this.hp = Math.max(0, this.hp - res.hpLoss);
    const startedDrowning = res.hpLoss > 0 && !this.drowningAnnounced;
    if (startedDrowning) this.drowningAnnounced = true;
    if (!this.isSwimming) this.drowningAnnounced = false;

    return {
      startedTiring: !wasTiring && this.swimMs > SWIM_GRACE_MS,
      startedDrowning,
      knockedOut: prevHp > 0 && this.hp <= 0,
    };
  }

  /** Passively recovers stamina even while seated inside a vehicle. */
  tickInVehicle(dtMs: number): void {
    if (this.hurtInvulnMs > 0) this.hurtInvulnMs = Math.max(0, this.hurtInvulnMs - dtMs);
    if (this.punchCooldownMs > 0) this.punchCooldownMs = Math.max(0, this.punchCooldownMs - dtMs);
    const res = stepStamina(this.staminaState, false, false, false, dtMs);
    this.staminaState = res.next;
    this.isSprinting = false;
  }

  stepOnFoot(
    turnInput: number,
    moveInput: number,
    dtMs: number,
    overlappingCarRoof: boolean,
    carrierVx = 0,
    carrierVy = 0,
    inWater = false,
    controlMode: 'tank' | 'screen' = 'tank',
    wantSprint = false,
    speedBoost = 1,
  ): { justLanded: boolean; landedOnCar: boolean; movingInWater: boolean; sprinting: boolean } {
    if (this.hurtInvulnMs > 0) {
      this.hurtInvulnMs = Math.max(0, this.hurtInvulnMs - dtMs);
      if (this.hurtInvulnMs <= 0) {
        this.sprite.clearTint();
      } else {
        // Subtle hurt flash feedback during i-frames
        const flashOn = Math.floor(this.hurtInvulnMs / 90) % 2 === 0;
        if (flashOn) this.sprite.setTint(0xff7777);
        else this.sprite.clearTint();
      }
    }
    if (this.punchCooldownMs > 0) {
      this.punchCooldownMs = Math.max(0, this.punchCooldownMs - dtMs);
    }
    if (this.punchAnimMs > 0) {
      this.punchAnimMs = Math.max(0, this.punchAnimMs - dtMs);
    }

    const swimmingNow = inWater && !this.isElevated();
    if (swimmingNow !== this.isSwimming) {
      this.isSwimming = swimmingNow;
      this.sprite.setTexture(swimmingNow ? ASSET_KEYS.PLAYER_SWIM : ASSET_KEYS.PLAYER);
    }

    // Brief knockback stun right after getting hit by a vehicle
    if (this.stunMs > 0) {
      this.stunMs = Math.max(0, this.stunMs - dtMs);
      this.sprite.setVelocity(this.knockVx, this.knockVy);
      this.knockVx *= 0.86;
      this.knockVy *= 0.86;
      const stamRes = stepStamina(this.staminaState, false, false, swimmingNow, dtMs);
      this.staminaState = stamRes.next;
      this.isSprinting = false;
      this.syncVisuals();
      return {
        justLanded: false,
        landedOnCar: false,
        movingInWater: swimmingNow,
        sprinting: false,
      };
    }

    const hasMoveInput =
      controlMode === 'screen'
        ? Math.abs(turnInput) > 0.01 || Math.abs(moveInput) > 0.01
        : Math.abs(moveInput) > 0.01;

    const stamRes = stepStamina(
      this.staminaState,
      wantSprint && !this.jumpState.airborne,
      hasMoveInput,
      swimmingNow,
      dtMs,
    );
    this.staminaState = stamRes.next;
    this.isSprinting = stamRes.sprinting;

    const step = computeOnFootStep({
      angle: this.facingAngle,
      turnInput,
      moveInput,
      inWater: swimmingNow,
      sprinting: this.isSprinting,
      controlMode,
      speedBoost,
    });

    this.facingAngle = step.angle;
    this.sprite.setRotation(this.facingAngle);

    // Carry player along with the vehicle if car-surfing on its roof!
    const roofHoverDamp =
      this.jumpState.airborne && this.jumpState.zVelocity <= 0 && overlappingCarRoof ? 0.52 : 1;
    const finalVx = step.vx * roofHoverDamp + (this.jumpState.onCarRoof ? carrierVx : 0);
    const finalVy = step.vy * roofHoverDamp + (this.jumpState.onCarRoof ? carrierVy : 0);
    this.sprite.setVelocity(finalVx, finalVy);

    // Advance vertical jump & car-roof state
    const jumpRes = stepFootJump(this.jumpState, overlappingCarRoof);
    this.jumpState = jumpRes.next;
    this.applyCollisionMask();

    const zLiftScale = 1 + Math.min(0.65, this.jumpState.zHeight * 0.024);
    if (swimmingNow) {
      this.walkPhase += dtMs * (step.isMoving ? 0.011 : 0.005);
      const bob = 0.94 + Math.sin(this.walkPhase) * 0.06;
      this.sprite.setScale(bob, bob);
    } else if (step.isMoving && !this.jumpState.airborne) {
      this.walkPhase += dtMs * (this.isSprinting ? 0.03 : 0.018);
      const bob = 1 + Math.sin(this.walkPhase) * (this.isSprinting ? 0.11 : 0.07);
      this.sprite.setScale(zLiftScale * bob, zLiftScale * (2 - bob));
    } else {
      this.sprite.setScale(zLiftScale, zLiftScale);
    }

    // Elevated player renders cleanly ABOVE cars (depth 20) and below 3D building roofs (depth 60)
    this.sprite.setDepth(this.isElevated() ? 46 : swimmingNow ? 15 : 24);
    this.syncVisuals();

    return {
      justLanded: jumpRes.justLanded,
      landedOnCar: jumpRes.landedOnCar,
      movingInWater: swimmingNow && step.isMoving,
      sprinting: this.isSprinting,
    };
  }

  private applyCollisionMask(): void {
    const body = this.sprite.body as MatterJS.BodyType;
    body.collisionFilter.category = COLLISION_CAT.PLAYER;
    // While airborne or on a car roof, clear vehicles & street props while staying blocked by walls!
    body.collisionFilter.mask = this.isElevated()
      ? COLLISION_CAT.WALL
      : COLLISION_CAT.WALL | COLLISION_CAT.VEHICLE | COLLISION_CAT.PROP;
  }

  private syncVisuals(): void {
    const z = this.jumpState.zHeight;
    const shadowOff = 2 + z * 0.55;
    this.shadow
      .setVisible(this.sprite.visible && !this.isSwimming)
      .setPosition(this.sprite.x + shadowOff, this.sprite.y + shadowOff + 1)
      .setScale(Math.max(0.65, 1 - z * 0.012))
      .setAlpha(Math.max(0.16, 0.36 - z * 0.006));

    const cos = Math.cos(this.facingAngle);
    const sin = Math.sin(this.facingAngle);
    const offset = 15 + z * 0.35;
    this.facingIndicator
      .setPosition(this.sprite.x + cos * offset, this.sprite.y + sin * offset)
      .setRotation(this.facingAngle)
      .setDepth(this.isElevated() ? 45 : 23);

    if (this.punchAnimMs > 0 && this.sprite.visible && !this.isSwimming) {
      const progress = 1 - this.punchAnimMs / 155; // 0..1
      const thrust = Math.sin(progress * Math.PI) * 14;
      const rx = -sin * this.punchSide * 5;
      const ry = cos * this.punchSide * 5;
      this.punchArm
        .setVisible(true)
        .setPosition(
          this.sprite.x + cos * (8 + thrust) + rx,
          this.sprite.y + sin * (8 + thrust) + ry,
        )
        .setDepth(this.isElevated() ? 47 : 26);
    } else {
      this.punchArm.setVisible(false);
    }
  }
}
