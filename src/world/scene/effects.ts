import type Phaser from 'phaser';
import { ASSET_KEYS } from '../../assets/AssetManifest';
import { GAME_CONFIG } from '../../core/Config';

/** Particles, skid marks, ground rings and speech bubbles. */
export class Effects {
  readonly smoke: Phaser.GameObjects.Particles.ParticleEmitter;
  readonly sparks: Phaser.GameObjects.Particles.ParticleEmitter;
  readonly water: Phaser.GameObjects.Particles.ParticleEmitter;
  readonly sand: Phaser.GameObjects.Particles.ParticleEmitter;
  readonly grass: Phaser.GameObjects.Particles.ParticleEmitter;
  private readonly skidPool: Phaser.GameObjects.Image[] = [];
  private skidWriteIdx = 0;

  constructor(private readonly scene: Phaser.Scene) {
    // GPU-safe pooled skidmark ring buffer (zero giant framebuffer VRAM limit!)
    for (let i = 0; i < GAME_CONFIG.MAX_SKID_DECALS; i++) {
      const mark = scene.add
        .image(0, 0, ASSET_KEYS.FX_SKID)
        .setDepth(6)
        .setAlpha(0.48)
        .setVisible(false);
      this.skidPool.push(mark);
    }

    this.smoke = scene.add
      .particles(0, 0, ASSET_KEYS.FX_SMOKE, {
        lifespan: { min: 260, max: 460 },
        speed: { min: 10, max: 32 },
        scale: { start: 0.9, end: 2.2 },
        alpha: { start: 0.5, end: 0 },
        emitting: false,
      })
      .setDepth(19);

    this.sparks = scene.add
      .particles(0, 0, ASSET_KEYS.FX_SPARK, {
        lifespan: { min: 140, max: 280 },
        speed: { min: 60, max: 190 },
        scale: { start: 1.2, end: 0.2 },
        alpha: { start: 1, end: 0 },
        emitting: false,
      })
      .setDepth(35);

    this.water = scene.add
      .particles(0, 0, ASSET_KEYS.FX_WATER, {
        lifespan: { min: 260, max: 520 },
        speed: { min: 35, max: 145 },
        scale: { start: 1.3, end: 0.3 },
        alpha: { start: 0.9, end: 0 },
        emitting: false,
      })
      .setDepth(36);

    this.sand = scene.add
      .particles(0, 0, ASSET_KEYS.FX_SMOKE, {
        lifespan: { min: 220, max: 420 },
        speed: { min: 14, max: 44 },
        scale: { start: 0.85, end: 1.9 },
        alpha: { start: 0.52, end: 0 },
        tint: 0xe6c885,
        emitting: false,
      })
      .setDepth(19);

    this.grass = scene.add
      .particles(0, 0, ASSET_KEYS.FX_SMOKE, {
        lifespan: { min: 200, max: 380 },
        speed: { min: 12, max: 38 },
        scale: { start: 0.75, end: 1.6 },
        alpha: { start: 0.45, end: 0 },
        tint: 0x7bc286,
        emitting: false,
      })
      .setDepth(19);
  }

  stampSkid(x: number, y: number): void {
    const mark = this.skidPool[this.skidWriteIdx];
    if (!mark) return;
    mark.setPosition(x, y).setVisible(true);
    this.skidWriteIdx = (this.skidWriteIdx + 1) % this.skidPool.length;
  }

  clearSkids(): void {
    for (const mark of this.skidPool) {
      mark.setVisible(false);
    }
  }

  /** An expanding sonar circle (PING, beacons). */
  sonarRing(x: number, y: number, color: number): void {
    const ring = this.scene.add.circle(x, y, 16, color, 0.08).setStrokeStyle(3, color, 0.95).setDepth(75);
    this.scene.tweens.add({
      targets: ring,
      radius: 190,
      scaleX: 8,
      scaleY: 8,
      alpha: 0,
      duration: 1100,
      ease: 'Cubic.Out',
      onComplete: () => ring.destroy(),
    });
  }

  /** A ripple on water or a dust ring on the ground. */
  ring(x: number, y: number, color: number, endRadius: number, duration: number): void {
    const ring = this.scene.add.circle(x, y, 8, color, 0.05).setStrokeStyle(2, color, 0.72).setDepth(14);
    const scaleTarget = endRadius / 8;
    this.scene.tweens.add({
      targets: ring,
      scaleX: scaleTarget,
      scaleY: scaleTarget,
      alpha: 0,
      duration,
      ease: 'Cubic.Out',
      onComplete: () => ring.destroy(),
    });
  }

  speechBubble(x: number, y: number, text: string, color = '#f4eee3'): void {
    // Depth 120 renders cleanly ABOVE all 3D building roofs (depth 60) and roof signs (depth 62)
    const label = this.scene.add
      .text(x, y, text, {
        fontFamily: 'Cascadia Mono, Consolas, monospace',
        fontSize: '12px',
        fontStyle: 'bold',
        color,
        stroke: '#0a0f15',
        strokeThickness: 3,
        backgroundColor: 'rgba(10, 15, 22, 0.94)',
        padding: { x: 7, y: 4 },
      })
      .setOrigin(0.5)
      .setDepth(120);

    this.scene.tweens.add({
      targets: label,
      y: y - 28,
      duration: 1700,
      ease: 'Cubic.Out',
    });
    this.scene.tweens.add({
      targets: label,
      alpha: 0,
      delay: 1150,
      duration: 550,
      ease: 'Quad.In',
      onComplete: () => label.destroy(),
    });
  }
}
