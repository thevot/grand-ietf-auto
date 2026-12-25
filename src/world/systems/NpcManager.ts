import Phaser from 'phaser';
import { ASSET_KEYS } from '../../assets/AssetManifest';
import { GAME_CONFIG } from '../../core/Config';
import { loadDialogues } from '../../core/ContentLoader';
import { COURIER_PERCH, isPointInWater, RFC_CITY_LAYOUT } from '../CityMap';
import { isPointInOrientedBox } from '../DrivingPhysics';
import type { VehicleEntity } from '../entities/VehicleEntity';
import { HORN_FLEE_MS, HORN_FLEE_SPEED, HORN_RADIUS, hornFleeDirection } from '../hornReaction';

export type NpcArchetype = 'citizen' | 'engineer' | 'legacy';

interface PedestrianAgent {
  sprite: Phaser.GameObjects.Image;
  archetype: NpcArchetype;
  state: 'walking' | 'knocked_down';
  homeX: number;
  homeY: number;
  targetX: number;
  targetY: number;
  speed: number;
  pauseMs: number;
  dodgeCooldownMs: number;
  walkPhase: number;
  knockVx: number;
  knockVy: number;
  spinRate: number;
  downMs: number;
  /** Running away from a car horn */
  fleeMs: number;
  fleeVx: number;
  fleeVy: number;
}

interface PigeonAgent {
  sprite: Phaser.GameObjects.Image;
  isCourier: boolean;
  homeX: number;
  homeY: number;
  vx: number;
  vy: number;
  fleeMs: number;
  wanderTimerMs: number;
  spottedToastCooldownMs: number;
}

export interface NpcCallbacks {
  onSpeechBubble: (x: number, y: number, text: string, color?: string) => void;
  onPigeonFlutter: (x: number, y: number, isCourier: boolean) => void;
  onPedestrianHit: (info: {
    x: number;
    y: number;
    archetype: NpcArchetype;
    vehicle: VehicleEntity;
    impactSpeed: number;
  }) => void;
}

const KNOCKED_BARKS = [
  '503 SERVICE UNAVAILABLE!',
  'CONNECTION RESET BY PEER!',
  'PACKET DROPPED!!',
  '504 TIMEOUT!',
  'MY COFFEE!!',
] as const;

export class NpcManager {
  private readonly scene: Phaser.Scene;
  private readonly callbacks: NpcCallbacks;
  private readonly dialogues = loadDialogues();
  private readonly peds: PedestrianAgent[] = [];
  private hatless = false;
  private readonly pigeons: PigeonAgent[] = [];
  private readonly extraEventPigeons: PigeonAgent[] = [];
  private pigeonTakeoverActive = false;
  private readonly featherEmitter: Phaser.GameObjects.Particles.ParticleEmitter;
  private readonly hitBurstEmitter: Phaser.GameObjects.Particles.ParticleEmitter;

  constructor(scene: Phaser.Scene, callbacks: NpcCallbacks) {
    this.scene = scene;
    this.callbacks = callbacks;

    this.featherEmitter = scene.add
      .particles(0, 0, ASSET_KEYS.FX_FEATHER, {
        speed: { min: 25, max: 75 },
        lifespan: { min: 300, max: 600 },
        scale: { start: 1.1, end: 0.3 },
        alpha: { start: 0.9, end: 0 },
        emitting: false,
      })
      .setDepth(32);

    this.hitBurstEmitter = scene.add
      .particles(0, 0, ASSET_KEYS.FX_SPARK, {
        speed: { min: 55, max: 165 },
        lifespan: { min: 220, max: 420 },
        scale: { start: 1.5, end: 0.2 },
        alpha: { start: 1, end: 0 },
        emitting: false,
      })
      .setDepth(34);

    this.spawnPedestrians();
    this.spawnPigeons();
  }

  private spawnPedestrians(): void {
    const anchors: readonly { x: number; y: number; archetype: NpcArchetype }[] = [
      // Localhost
      { x: 480, y: 760, archetype: 'citizen' },
      { x: 860, y: 840, archetype: 'legacy' },
      { x: 1090, y: 790, archetype: 'citizen' },
      { x: 820, y: 1120, archetype: 'legacy' },
      // DNS Square Plaza
      { x: 1860, y: 730, archetype: 'engineer' },
      { x: 2140, y: 750, archetype: 'citizen' },
      { x: 2010, y: 940, archetype: 'engineer' },
      { x: 1800, y: 860, archetype: 'legacy' },
      { x: 2180, y: 890, archetype: 'citizen' },
      // Downtown Core
      { x: 2770, y: 690, archetype: 'citizen' },
      { x: 3190, y: 650, archetype: 'citizen' },
      { x: 3550, y: 690, archetype: 'engineer' },
      { x: 2780, y: 950, archetype: 'citizen' },
      { x: 3190, y: 1010, archetype: 'legacy' },
      { x: 3560, y: 960, archetype: 'citizen' },
      // Port 80 Waterfront
      { x: 4280, y: 580, archetype: 'citizen' },
      { x: 4280, y: 1040, archetype: 'engineer' },
      { x: 4290, y: 1880, archetype: 'citizen' },
      { x: 4280, y: 2200, archetype: 'legacy' },
      // Transport District
      { x: 820, y: 1620, archetype: 'engineer' },
      { x: 830, y: 2220, archetype: 'legacy' },
      { x: 1260, y: 1950, archetype: 'citizen' },
      // Packet Park
      { x: 1680, y: 1750, archetype: 'citizen' },
      { x: 1960, y: 1660, archetype: 'citizen' },
      { x: 2220, y: 2140, archetype: 'engineer' },
      { x: 2260, y: 2180, archetype: 'citizen' },
      // IETF Campus
      { x: 2940, y: 1840, archetype: 'engineer' },
      { x: 3180, y: 1860, archetype: 'engineer' },
      { x: 3420, y: 1850, archetype: 'engineer' },
      { x: 3180, y: 2080, archetype: 'legacy' },
      { x: 3360, y: 2110, archetype: 'engineer' },
      // BGP Container Yard
      { x: 780, y: 3020, archetype: 'engineer' },
      { x: 980, y: 3120, archetype: 'citizen' },
      // Loopback Heights
      { x: 1960, y: 3020, archetype: 'citizen' },
      { x: 2060, y: 3150, archetype: 'legacy' },
      { x: 1750, y: 3090, archetype: 'citizen' },
      // SYN-ACK Beach & Pier
      { x: 2900, y: 2980, archetype: 'citizen' },
      { x: 3320, y: 3020, archetype: 'citizen' },
      { x: 3195, y: 3200, archetype: 'engineer' },
      { x: 4220, y: 2980, archetype: 'citizen' },
    ];

    const limit = Math.min(GAME_CONFIG.MAX_PEDESTRIANS, anchors.length);
    for (let i = 0; i < limit; i++) {
      const a = anchors[i]!;
      this.createPedestrian(a.x, a.y, a.archetype);
    }
  }

  /** NOHATS code: passers-by lose their hats, or get them back. */
  setHatless(active: boolean): void {
    this.hatless = active;
    for (const ped of this.peds) ped.sprite.setTexture(this.pedestrianTexture(ped.archetype));
  }

  private pedestrianTexture(archetype: NpcArchetype): string {
    const [hatted, bare] =
      archetype === 'engineer'
        ? [ASSET_KEYS.NPC_ENGINEER, ASSET_KEYS.NPC_ENGINEER_BARE]
        : archetype === 'legacy'
          ? [ASSET_KEYS.NPC_LEGACY, ASSET_KEYS.NPC_LEGACY_BARE]
          : [ASSET_KEYS.NPC_CITIZEN, ASSET_KEYS.NPC_CITIZEN_BARE];
    return this.hatless ? bare : hatted;
  }

  spawnTemporaryPedestrian(x: number, y: number): void {
    if (this.peds.length >= GAME_CONFIG.MAX_PEDESTRIANS + 6) return;
    this.createPedestrian(x, y, 'citizen');
  }

  private createPedestrian(x: number, y: number, archetype: NpcArchetype): void {
    const sprite = this.scene.add.image(x, y, this.pedestrianTexture(archetype)).setDepth(21);
    const angle = Math.random() * Math.PI * 2;
    this.peds.push({
      sprite,
      archetype,
      state: 'walking',
      homeX: x,
      homeY: y,
      targetX: x + Math.cos(angle) * 75,
      targetY: y + Math.sin(angle) * 75,
      speed: 0.78 + Math.random() * 0.35,
      pauseMs: Math.random() * 1800,
      dodgeCooldownMs: 0,
      walkPhase: Math.random() * Math.PI * 2,
      knockVx: 0,
      knockVy: 0,
      spinRate: 0,
      downMs: 0,
      fleeMs: 0,
      fleeVx: 0,
      fleeVy: 0,
    });
  }

  /** A car horn sends nearby pedestrians and pigeons scurrying out of the way. */
  honk(x: number, y: number, heading: number): void {
    const car = { x, y };
    let someoneSpoke = false;
    for (const p of this.peds) {
      if (p.state !== 'walking') continue;
      if (Phaser.Math.Distance.Between(p.sprite.x, p.sprite.y, x, y) > HORN_RADIUS) continue;
      const startled = p.fleeMs <= 0;
      const dir = hornFleeDirection(p.sprite, car, heading);
      this.scene.tweens.killTweensOf(p.sprite);
      p.fleeVx = dir.x * HORN_FLEE_SPEED;
      p.fleeVy = dir.y * HORN_FLEE_SPEED;
      p.fleeMs = HORN_FLEE_MS;
      p.dodgeCooldownMs = HORN_FLEE_MS;
      if (startled && !someoneSpoke) {
        someoneSpoke = true;
        const line =
          this.dialogues.dodge[Math.floor(Math.random() * this.dialogues.dodge.length)] ?? 'Whoa!';
        // Shouted from where they are jumping to, so it does not cover the car's own "HONK!"
        this.callbacks.onSpeechBubble(
          p.sprite.x + dir.x * 50,
          p.sprite.y - 18 + dir.y * 50,
          line,
          '#f4eee3',
        );
      }
    }

    const pigeons = this.pigeonTakeoverActive
      ? [...this.pigeons, ...this.extraEventPigeons]
      : this.pigeons;
    for (const pg of pigeons) {
      if (Phaser.Math.Distance.Between(pg.sprite.x, pg.sprite.y, x, y) > HORN_RADIUS) continue;
      const dir = hornFleeDirection(pg.sprite, car, heading);
      pg.vx = dir.x * HORN_FLEE_SPEED;
      pg.vy = dir.y * HORN_FLEE_SPEED;
      pg.fleeMs = 950;
      this.featherEmitter.emitParticleAt(pg.sprite.x, pg.sprite.y, 3);
    }
  }

  private pickDryParkPoint(seed: number, isCourier = false): { x: number; y: number } {
    const park = RFC_CITY_LAYOUT.parkArea;
    if (isCourier) {
      // Courier pigeon perches on dry grass inside the Bird Mode waypoint ring, next to the pond
      return { x: COURIER_PERCH.x, y: COURIER_PERCH.y };
    }
    for (let attempt = 0; attempt < 24; attempt++) {
      const k = seed + attempt * 7;
      const px = park.x + 75 + ((k * 137) % (park.w - 150));
      const py = park.y + 75 + ((k * 193) % (park.h - 150));
      if (!isPointInWater(px, py)) {
        return { x: px, y: py };
      }
    }
    return { x: park.x + 140, y: park.y + 140 };
  }

  private spawnPigeons(): void {
    for (let i = 0; i < GAME_CONFIG.MAX_PIGEONS; i++) {
      const isCourier = i === 0;
      const { x: px, y: py } = this.pickDryParkPoint(i + 1, isCourier);

      const sprite = this.scene.add
        .image(px, py, isCourier ? ASSET_KEYS.NPC_PIGEON_COURIER : ASSET_KEYS.NPC_PIGEON)
        .setDepth(22);

      this.pigeons.push({
        sprite,
        isCourier,
        homeX: px,
        homeY: py,
        vx: 0,
        vy: 0,
        fleeMs: 0,
        wanderTimerMs: 600 + Math.random() * 1400,
        spottedToastCooldownMs: 0,
      });
    }

    // Pre-allocate 14 pooled extra pigeons for the Pigeon Takeover spontaneous event
    for (let i = 0; i < 14; i++) {
      const { x: px, y: py } = this.pickDryParkPoint(i + 40, false);
      const sprite = this.scene.add.image(px, py, ASSET_KEYS.NPC_PIGEON).setDepth(22).setVisible(false);
      this.extraEventPigeons.push({
        sprite,
        isCourier: false,
        homeX: px,
        homeY: py,
        vx: 0,
        vy: 0,
        fleeMs: 0,
        wanderTimerMs: 400 + Math.random() * 1000,
        spottedToastCooldownMs: 0,
      });
    }
  }

  setPigeonTakeover(active: boolean): void {
    this.pigeonTakeoverActive = active;
    for (const pg of this.extraEventPigeons) {
      pg.sprite.setVisible(active);
    }
  }

  step(
    dtMs: number,
    playerX: number,
    playerY: number,
    allVehicles: readonly VehicleEntity[],
  ): void {
    // 1. Update pedestrians
    for (const p of this.peds) {
      if (p.dodgeCooldownMs > 0) p.dodgeCooldownMs -= dtMs;
      const distPlayer = Phaser.Math.Distance.Between(p.sprite.x, p.sprite.y, playerX, playerY);

      // Handle knocked-down sliding & recovery state
      if (p.state === 'knocked_down') {
        p.sprite.x = Phaser.Math.Clamp(p.sprite.x + p.knockVx, 90, GAME_CONFIG.WORLD_WIDTH - 90);
        p.sprite.y = Phaser.Math.Clamp(p.sprite.y + p.knockVy, 90, GAME_CONFIG.WORLD_HEIGHT - 90);
        p.knockVx *= 0.89;
        p.knockVy *= 0.89;
        p.sprite.rotation += p.spinRate;
        p.spinRate *= 0.9;

        p.downMs -= dtMs;
        if (p.downMs <= 0 || distPlayer > 1250) {
          p.state = 'walking';
          p.sprite.setDepth(21);
          p.sprite.setScale(1, 1);
          p.sprite.clearTint();
          p.dodgeCooldownMs = 1200;
          if (distPlayer < 420) {
            this.callbacks.onSpeechBubble(p.sprite.x, p.sprite.y - 18, 'Reconnected!', '#69d18c');
          } else {
            // Reset smoothly back near home block when off-screen
            p.sprite.setPosition(p.homeX, p.homeY);
          }
        }
        continue;
      }

      if (distPlayer > 1150) continue;

      // Check real vehicle impact (OBB) or slow-car dodge
      let hitOrDodged = false;
      for (const v of allVehicles) {
        if (v.jumpState.airborne) continue;
        // Fast broadphase rejection before exact OBB check
        const d = Phaser.Math.Distance.Between(p.sprite.x, p.sprite.y, v.x, v.y);
        if (d > 68) continue;

        const body = v.getBody();
        const vSpeed = Math.hypot(body.velocity.x, body.velocity.y);
        if (vSpeed < 0.85) continue;

        // Real run-over collision when vehicle hull hits pedestrian at speed >= 1.85!
        const hitHull = isPointInOrientedBox(
          p.sprite.x,
          p.sprite.y,
          v.x,
          v.y,
          v.spec.height,
          v.spec.width,
          v.rotation,
          9,
        );

        if (hitHull && vSpeed >= 1.85) {
          this.knockDownPedestrian(p, v, body.velocity.x, body.velocity.y, vSpeed);
          hitOrDodged = true;
          break;
        }

        // Only gentle/slow cars allow pedestrians to hop aside
        if (vSpeed < 1.85 && p.dodgeCooldownMs <= 0 && d < 54) {
          const nx = body.velocity.x / vSpeed;
          const ny = body.velocity.y / vSpeed;
          const side = (p.sprite.x - v.x) * -ny + (p.sprite.y - v.y) * nx >= 0 ? 1 : -1;
          const jumpX = Phaser.Math.Clamp(
            p.sprite.x + -ny * side * 32,
            100,
            GAME_CONFIG.WORLD_WIDTH - 100,
          );
          const jumpY = Phaser.Math.Clamp(
            p.sprite.y + nx * side * 32,
            100,
            GAME_CONFIG.WORLD_HEIGHT - 100,
          );
          this.scene.tweens.add({
            targets: p.sprite,
            x: jumpX,
            y: jumpY,
            duration: 170,
          });
          p.dodgeCooldownMs = 1800;
          if (distPlayer < 420) {
            const line =
              this.dialogues.dodge[Math.floor(Math.random() * this.dialogues.dodge.length)] ??
              'Whoa!';
            this.callbacks.onSpeechBubble(p.sprite.x, p.sprite.y - 18, line, '#f4eee3');
          }
          hitOrDodged = true;
          break;
        }
      }
      if (hitOrDodged) continue;

      if (p.fleeMs > 0) {
        p.fleeMs -= dtMs;
        const awayX = Phaser.Math.Clamp(p.sprite.x + p.fleeVx, 90, GAME_CONFIG.WORLD_WIDTH - 90);
        const awayY = Phaser.Math.Clamp(p.sprite.y + p.fleeVy, 90, GAME_CONFIG.WORLD_HEIGHT - 90);
        // Stop at the water's edge or at a wall
        const intoWall = RFC_CITY_LAYOUT.buildings.some(
          (b) => Math.abs(awayX - b.x) < b.w / 2 && Math.abs(awayY - b.y) < b.h / 2,
        );
        if (!intoWall && !isPointInWater(awayX, awayY)) {
          p.sprite.x = awayX;
          p.sprite.y = awayY;
        }
        p.sprite.setRotation(Math.atan2(p.fleeVy, p.fleeVx));
        p.walkPhase += dtMs * 0.03;
        const hurry = 1 + Math.sin(p.walkPhase) * 0.1;
        p.sprite.setScale(hurry, 2 - hurry);
        if (p.fleeMs <= 0) {
          // Catch their breath, then stroll back home
          p.pauseMs = 900;
          p.targetX = p.homeX;
          p.targetY = p.homeY;
        }
        continue;
      }

      if (p.pauseMs > 0) {
        p.pauseMs -= dtMs;
        p.sprite.setScale(1, 1);
        continue;
      }

      const dx = p.targetX - p.sprite.x;
      const dy = p.targetY - p.sprite.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 10) {
        p.pauseMs = 1100 + Math.random() * 2400;
        for (let tries = 0; tries < 8; tries++) {
          const angle = Math.random() * Math.PI * 2;
          const r = 40 + Math.random() * 85;
          const candX = Phaser.Math.Clamp(p.homeX + Math.cos(angle) * r, 120, GAME_CONFIG.WORLD_WIDTH - 120);
          const candY = Phaser.Math.Clamp(p.homeY + Math.sin(angle) * r, 120, GAME_CONFIG.WORLD_HEIGHT - 120);
          if (!isPointInWater(candX, candY)) {
            p.targetX = candX;
            p.targetY = candY;
            break;
          }
        }
      } else {
        const nextX = p.sprite.x + (dx / dist) * p.speed;
        const nextY = p.sprite.y + (dy / dist) * p.speed;
        // Never allow pedestrians to wade into Packet Park pond or harbor bays
        if (isPointInWater(nextX, nextY)) {
          p.targetX = p.homeX;
          p.targetY = p.homeY;
        } else {
          p.sprite.x = nextX;
          p.sprite.y = nextY;
          p.sprite.setRotation(Math.atan2(dy, dx));
          p.walkPhase += dtMs * 0.012;
          const bob = 1 + Math.sin(p.walkPhase) * 0.06;
          p.sprite.setScale(bob, 2 - bob);
        }
      }
    }

    // 2. Update pigeons in Packet Park
    const park = RFC_CITY_LAYOUT.parkArea;
    const activePigeons = this.pigeonTakeoverActive
      ? [...this.pigeons, ...this.extraEventPigeons]
      : this.pigeons;
    for (const pg of activePigeons) {
      if (pg.spottedToastCooldownMs > 0) pg.spottedToastCooldownMs -= dtMs;
      const distPlayer = Phaser.Math.Distance.Between(pg.sprite.x, pg.sprite.y, playerX, playerY);
      if (distPlayer > 1100) continue;

      // The courier is "spotted" simply by getting close enough to see it (no need to scare it first)
      if (pg.isCourier && distPlayer < 175 && pg.spottedToastCooldownMs <= 0) {
        pg.spottedToastCooldownMs = 9000;
        this.callbacks.onPigeonFlutter(pg.sprite.x, pg.sprite.y, true);
      }

      if (distPlayer < 95 && pg.fleeMs <= 0) {
        const awayAngle =
          Math.atan2(pg.sprite.y - playerY, pg.sprite.x - playerX) + (Math.random() - 0.5) * 0.6;
        const fleeSpeed = pg.isCourier ? 3.2 : 2.8;
        pg.vx = Math.cos(awayAngle) * fleeSpeed;
        pg.vy = Math.sin(awayAngle) * fleeSpeed;
        pg.fleeMs = 950;
        this.featherEmitter.emitParticleAt(pg.sprite.x, pg.sprite.y, 4);

        if (pg.spottedToastCooldownMs <= 0) {
          pg.spottedToastCooldownMs = 9000;
          this.callbacks.onPigeonFlutter(pg.sprite.x, pg.sprite.y, pg.isCourier);
        }
      }

      if (pg.fleeMs > 0) {
        pg.fleeMs -= dtMs;
        pg.sprite.setDepth(36);
        pg.sprite.x += pg.vx;
        pg.sprite.y += pg.vy;
        pg.sprite.setRotation(Math.atan2(pg.vy, pg.vx));
        const wingScale = 1.15 + Math.sin(pg.fleeMs * 0.04) * 0.25;
        pg.sprite.setScale(wingScale);
      } else if (isPointInWater(pg.sprite.x, pg.sprite.y)) {
        // Keep fluttering cleanly over pond water back toward dry home perch — never stand on water!
        const toHome = Math.atan2(pg.homeY - pg.sprite.y, pg.homeX - pg.sprite.x);
        pg.vx = Math.cos(toHome) * 2.1;
        pg.vy = Math.sin(toHome) * 2.1;
        pg.sprite.setDepth(36);
        pg.sprite.x += pg.vx;
        pg.sprite.y += pg.vy;
        pg.sprite.setRotation(toHome);
        pg.sprite.setScale(1.18);
      } else {
        pg.sprite.setDepth(22);
        pg.sprite.setScale(1);
        pg.wanderTimerMs -= dtMs;
        if (pg.wanderTimerMs <= 0) {
          pg.wanderTimerMs = 900 + Math.random() * 1600;
          const a = Math.random() * Math.PI * 2;
          pg.vx = Math.cos(a) * 0.45;
          pg.vy = Math.sin(a) * 0.45;
        }
        const nextPx = pg.sprite.x + pg.vx;
        const nextPy = pg.sprite.y + pg.vy;
        if (isPointInWater(nextPx, nextPy)) {
          pg.vx = -pg.vx;
          pg.vy = -pg.vy;
        } else {
          pg.sprite.x = nextPx;
          pg.sprite.y = nextPy;
        }
        if (Math.hypot(pg.vx, pg.vy) > 0.05) {
          pg.sprite.setRotation(Math.atan2(pg.vy, pg.vx));
        }
      }

      pg.sprite.x = Phaser.Math.Clamp(pg.sprite.x, park.x + 40, park.x + park.w - 40);
      pg.sprite.y = Phaser.Math.Clamp(pg.sprite.y, park.y + 40, park.y + park.h - 40);
    }
  }

  private knockDownPedestrian(
    p: PedestrianAgent,
    vehicle: VehicleEntity,
    vx: number,
    vy: number,
    impactSpeed: number,
  ): void {
    p.state = 'knocked_down';
    p.downMs = 5800;

    // Launch forward along car momentum with slight outward scatter
    const scatter = (Math.random() - 0.5) * 2.4;
    const nx = vx / impactSpeed;
    const ny = vy / impactSpeed;
    const launch = Math.min(11, impactSpeed * 1.15 + 1.8);
    p.knockVx = nx * launch - ny * scatter;
    p.knockVy = ny * launch + nx * scatter;
    p.spinRate = (Math.random() > 0.5 ? 1 : -1) * (0.24 + Math.min(0.3, impactSpeed * 0.03));

    // Flatten sprite on pavement under wheels so cars can roll over cleanly
    p.sprite.setDepth(11);
    p.sprite.setScale(1.22, 0.72);
    p.sprite.setTint(0xd99b82);

    // Stylized retro impact ring + data-spark burst (slapstick RFC City tone)
    const impactMark = this.scene.add
      .circle(p.sprite.x, p.sprite.y, 10, 0x6f4e37, 0.42)
      .setDepth(7);
    this.scene.tweens.add({
      targets: impactMark,
      alpha: 0,
      scaleX: 1.6,
      scaleY: 1.6,
      duration: 5200,
      onComplete: () => impactMark.destroy(),
    });
    this.hitBurstEmitter.emitParticleAt(p.sprite.x, p.sprite.y, 9);

    const bark = KNOCKED_BARKS[Math.floor(Math.random() * KNOCKED_BARKS.length)] ?? '503 DOWN!';
    this.callbacks.onSpeechBubble(p.sprite.x, p.sprite.y - 20, bark, '#ef6363');

    this.callbacks.onPedestrianHit({
      x: p.sprite.x,
      y: p.sprite.y,
      archetype: p.archetype,
      vehicle,
      impactSpeed,
    });
  }

  findNearestNpc(x: number, y: number, radius: number): PedestrianAgent | null {
    let best: PedestrianAgent | null = null;
    let bestDist = radius;
    for (const p of this.peds) {
      if (p.state !== 'walking') continue;
      const d = Phaser.Math.Distance.Between(x, y, p.sprite.x, p.sprite.y);
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    }
    return best;
  }

  talkToNearestNpc(x: number, y: number, radius: number): { archetype: NpcArchetype; line: string } | null {
    const npc = this.findNearestNpc(x, y, radius);
    if (!npc) return null;

    const pool = this.dialogues[npc.archetype];
    const line = pool[Math.floor(Math.random() * pool.length)] ?? 'Hello, World!';
    this.callbacks.onSpeechBubble(npc.sprite.x, npc.sprite.y - 22, line, '#57d6e6');
    return { archetype: npc.archetype, line };
  }

  /**
   * Attempts to land a melee punch on the nearest pedestrian inside a forward cone.
   * Returns hit info if a pedestrian was knocked down.
   */
  punchPedestrianInCone(
    px: number,
    py: number,
    facingAngle: number,
    range = 40,
  ): { archetype: NpcArchetype; x: number; y: number } | null {
    const fx = Math.cos(facingAngle);
    const fy = Math.sin(facingAngle);
    let best: PedestrianAgent | null = null;
    let bestDist = range;

    for (const p of this.peds) {
      if (p.state !== 'walking') continue;
      const dx = p.sprite.x - px;
      const dy = p.sprite.y - py;
      const d = Math.hypot(dx, dy);
      if (d > bestDist || d < 0.01) continue;
      const dot = (dx * fx + dy * fy) / d;
      // Generous ~75-degree forward punch cone (or point-blank < 20px) so moving pedestrians are fun to hit
      if (dot >= 0.25 || d < 20) {
        bestDist = d;
        best = p;
      }
    }

    if (!best) return null;

    best.state = 'knocked_down';
    best.downMs = 4600;
    best.knockVx = fx * 5.2;
    best.knockVy = fy * 5.2;
    best.spinRate = (Math.random() > 0.5 ? 1 : -1) * 0.28;
    best.sprite.setDepth(11);
    best.sprite.setScale(1.18, 0.76);
    best.sprite.setTint(0xd99b82);
    this.hitBurstEmitter.emitParticleAt(best.sprite.x, best.sprite.y, 7);

    const punchBarks = [
      '400 BAD REQUEST!!',
      'HEY! READ RFC 2119!',
      'PACKET DROPPED!',
      '403 HANDS OFF!',
      'CONNECTION RESET!',
    ] as const;
    const bark = punchBarks[Math.floor(Math.random() * punchBarks.length)]!;
    this.callbacks.onSpeechBubble(best.sprite.x, best.sprite.y - 20, bark, '#f4d35e');

    return { archetype: best.archetype, x: best.sprite.x, y: best.sprite.y };
  }
}
