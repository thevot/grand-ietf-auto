import Phaser from 'phaser';
import type { CheatCode } from '../../core/EventBus';
import type { VehicleEntity } from '../entities/VehicleEntity';
import type { WorldScene } from '../WorldScene';

/** What the console codes do to the world, and how long their effects last. */
export class CheatEffects {
  private stealthMs = 0;
  private immunityMs = 0;
  private ipv6PlatesEnabled = false;
  private retroTerminalEnabled = false;
  private ipv6Labels: Phaser.GameObjects.Text[] = [];

  constructor(private readonly scene: WorldScene) {}

  /** While on, patrols cannot see the player. */
  get stealthActive(): boolean {
    return this.stealthMs > 0;
  }

  tick(dtMs: number): void {
    if (this.stealthMs > 0) this.stealthMs = Math.max(0, this.stealthMs - dtMs);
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
