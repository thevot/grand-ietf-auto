import Phaser from 'phaser';
import type { CheatCode } from '../../core/EventBus';
import type { VehicleEntity } from '../entities/VehicleEntity';
import type { WorldScene } from '../WorldScene';

const RUNNING_CODE_BOOST = 1.25;

/** What the console codes do to the world, and how long their effects last. */
export class CheatEffects {
  private stealthMs = 0;
  private immunityMs = 0;
  private legacyMs = 0;
  private mayhemMs = 0;
  private boostMs = 0;
  private hatless = false;
  private ipv6PlatesEnabled = false;
  private retroTerminalEnabled = false;
  private ipv6Labels: Phaser.GameObjects.Text[] = [];

  constructor(private readonly scene: WorldScene) {}

  /** While on, patrols cannot see the player. */
  get stealthActive(): boolean {
    return this.stealthMs > 0;
  }

  /** Speed multiplier for the player, on foot or at the wheel. */
  get speedBoost(): number {
    return this.boostMs > 0 ? RUNNING_CODE_BOOST : 1;
  }

  tick(dtMs: number): void {
    if (this.stealthMs > 0) this.stealthMs = Math.max(0, this.stealthMs - dtMs);
    if (this.boostMs > 0) this.boostMs = Math.max(0, this.boostMs - dtMs);
    if (this.legacyMs > 0) {
      this.legacyMs = Math.max(0, this.legacyMs - dtMs);
      if (this.legacyMs === 0) this.setLegacy(false);
    }
    if (this.mayhemMs > 0) {
      this.mayhemMs = Math.max(0, this.mayhemMs - dtMs);
      if (this.mayhemMs === 0) this.scene.services.chaos.setMayhem(false);
    }
    if (this.immunityMs > 0) {
      this.immunityMs = Math.max(0, this.immunityMs - dtMs);
      if (this.scene.services.wanted.getSnapshot().stars > 0) {
        this.scene.services.wanted.clearWanted();
      }
    }
  }

  apply(code: CheatCode): void {
    const px = this.scene.activeVehicle ? this.scene.activeVehicle.x : this.scene.player.x;
    const py = this.scene.activeVehicle ? this.scene.activeVehicle.y : this.scene.player.y;

    switch (code) {
      case '127.0.0.1':
        this.scene.resetToLocalhost();
        break;
      case '200OK':
        this.scene.player.healFull();
        if (this.scene.activeVehicle) {
          const wasWrecked = this.scene.activeVehicle.isWrecked();
          this.scene.activeVehicle.repair();
          this.scene.services.audio.playRepair();
          this.scene.services.bus.emit('vehicle:repaired', {
            vehicleId: this.scene.activeVehicle.spec.id,
            integrity: this.scene.activeVehicle.integrity,
            fromWrecked: wasWrecked,
          });
          this.scene.effects.speechBubble(px, py - 28, '200 OK · REPAIRED!', '#69d18c');
        } else {
          this.scene.services.audio.playRepair();
          this.scene.effects.speechBubble(px, py - 28, '200 OK · 100% HP!', '#69d18c');
        }
        break;
      case '404':
        this.stealthMs = 15000;
        this.scene.effects.speechBubble(px, py - 28, '404 NOT FOUND (STEALTH 15s)', '#57d6e6');
        break;
      case '418':
        for (let i = 0; i < 8; i++) {
          const ang = (i / 8) * Math.PI * 2;
          this.scene.effects.speechBubble(
            px + Math.cos(ang) * 48,
            py + Math.sin(ang) * 48,
            '🫖 418 TEAPOT!',
            '#f4d35e',
          );
        }
        break;
      case 'PING':
        this.scene.services.audio.playPingSonar();
        this.scene.effects.sonarRing(px, py, 0x57d6e6);
        for (const b of this.scene.beacons.uncollected()) {
          this.scene.effects.sonarRing(b.x, b.y, 0xf4d35e);
        }
        break;
      case 'RFC1149':
        this.scene.services.cityEvents.triggerEvent('pigeon_takeover');
        this.scene.services.audio.playPigeonCoo();
        break;
      case 'IPV6':
        this.ipv6PlatesEnabled = !this.ipv6PlatesEnabled;
        if (!this.ipv6PlatesEnabled) {
          for (const lbl of this.ipv6Labels) lbl.destroy();
          this.ipv6Labels = [];
        }
        break;
      case 'LOOPBACK':
        this.loopBack(px, py);
        break;
      case 'LEGACY':
        this.legacyMs = 30000;
        this.setLegacy(true);
        this.scene.effects.speechBubble(px, py - 28, 'LEGACY MODE (30s)', '#e7bf6d');
        break;
      case 'MAYHEM':
        this.mayhemMs = 30000;
        this.scene.services.chaos.setMayhem(true);
        this.scene.effects.speechBubble(px, py - 28, 'MAYHEM · DOUBLE CHAOS (30s)', '#ef6363');
        break;
      case 'RUNNINGCODE':
        this.boostMs = 15000;
        this.scene.effects.speechBubble(px, py - 28, 'RUNNING CODE · +25% SPEED (15s)', '#69d18c');
        break;
      case 'NOHATS':
        this.hatless = !this.hatless;
        this.scene.npcManager.setHatless(this.hatless);
        this.scene.effects.speechBubble(px, py - 28, this.hatless ? 'HATS OFF!' : 'HATS BACK ON', '#f4eee3');
        break;
      case 'REBOOT':
        this.scene.services.wanted.clearWanted();
        this.scene.patrolManager.resetPatrols(px, py);
        this.scene.effects.speechBubble(px, py - 28, 'SYSTEM REBOOTED', '#69d18c');
        break;
      case 'MUSTNOT':
        this.immunityMs = 30000;
        this.scene.services.wanted.clearWanted();
        this.scene.effects.speechBubble(px, py - 28, 'MUST NOT CHASE (30s)', '#69d18c');
        break;
      case '1337':
        this.retroTerminalEnabled = !this.retroTerminalEnabled;
        document.getElementById('app')?.classList.toggle('mode-1337', this.retroTerminalEnabled);
        this.scene.services.store.patch({ retroTerminalMode: this.retroTerminalEnabled });
        break;
    }

    this.scene.services.store.patch({ cheatsUsed: this.scene.services.cheats.hasUsedGameplayCheats() });
  }

  private setLegacy(active: boolean): void {
    this.scene.trafficManager.setLegacy(active);
    document.getElementById('app')?.classList.toggle('mode-legacy', active);
  }

  /** LOOPBACK code: back to where the active draft started, car included. */
  private loopBack(px: number, py: number): void {
    const start = this.scene.services.missions.getStartPoint();
    if (!start) {
      this.scene.effects.speechBubble(px, py - 28, 'NO ACTIVE DRAFT TO LOOP BACK TO', '#f4d35e');
      return;
    }
    const { activeVehicle, player } = this.scene;
    if (activeVehicle) {
      activeVehicle.sprite.setPosition(start.x, start.y).setVelocity(0, 0).setAngularVelocity(0);
    } else {
      player.teleport(start.x, start.y, player.angle);
    }
    this.scene.effects.speechBubble(start.x, start.y - 28, 'LOOPBACK · BACK AT THE START', '#57d6e6');
  }

  /** Keeps the IPv6 plates (IPV6 code) floating over nearby vehicles. */
  syncPlates(allVehicles: readonly VehicleEntity[], px: number, py: number): void {
    if (!this.ipv6PlatesEnabled) return;
    const nearby = allVehicles
      .filter((v) => Phaser.Math.Distance.Between(v.x, v.y, px, py) < 550)
      .slice(0, 8);
    while (this.ipv6Labels.length < nearby.length) {
      const idx = this.ipv6Labels.length;
      const lbl = this.scene.add
        .text(0, 0, `2001:0db8:85a3::8a2e:0370:733${idx}`, {
          fontFamily: 'Cascadia Mono, Consolas, monospace',
          fontSize: '9px',
          color: '#69d18c',
          backgroundColor: 'rgba(14, 20, 27, 0.85)',
          padding: { x: 3, y: 1 },
        })
        .setOrigin(0.5)
        .setDepth(42);
      this.ipv6Labels.push(lbl);
    }
    this.ipv6Labels.forEach((lbl, i) => {
      const v = nearby[i];
      if (!v) {
        lbl.setVisible(false);
        return;
      }
      lbl.setVisible(true).setPosition(v.x, v.y - 34);
    });
  }
}
