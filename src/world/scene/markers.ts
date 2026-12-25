import Phaser from 'phaser';
import { activeAvoidZones, type MissionEngine } from '../../systems/MissionEngine';
import type { WorldScene } from '../WorldScene';

interface RfcBeacon {
  rfcNumber: number;
  x: number;
  y: number;
  ring: Phaser.GameObjects.Arc;
  label: Phaser.GameObjects.Text;
  collected: boolean;
}

const RFC_BEACON_SPOTS: readonly { rfcNumber: number; x: number; y: number }[] = [
  { rfcNumber: 8200, x: 1090, y: 690 }, // Outside ::1 FLATS
  { rfcNumber: 2119, x: 1210, y: 760 }, // Localhost East shortcut alley
  { rfcNumber: 8174, x: 1840, y: 985 }, // DNS Square SW corner
  { rfcNumber: 9110, x: 3190, y: 715 }, // Hidden courtyard beside 404 Store
  { rfcNumber: 1149, x: 2010, y: 1950 }, // Packet Park central pond bridge
  { rfcNumber: 7282, x: 3190, y: 1880 }, // IETF Campus courtyard
  { rfcNumber: 9000, x: 4520, y: 580 }, // Port 80 Waterfront wooden pier
  { rfcNumber: 768, x: 3195, y: 3340 }, // SYN-ACK Beach pier tip!
];

/** The collectible RFC beacons lying around the city. */
export class RfcBeacons {
  private readonly beacons: RfcBeacon[];

  constructor(private readonly scene: WorldScene) {
    this.beacons = RFC_BEACON_SPOTS.map((spot) => {
      const discovered = this.scene.services.rfcDex.isDiscovered(spot.rfcNumber);
      const ring = scene.add
        .circle(spot.x, spot.y, 14, 0x57d6e6, 0.25)
        .setStrokeStyle(2, 0xf4d35e, 0.9)
        .setDepth(15)
        .setVisible(!discovered);

      const label = scene.add
        .text(spot.x, spot.y - 20, `RFC ${spot.rfcNumber}`, {
          fontFamily: 'Cascadia Mono, Consolas, monospace',
          fontSize: '10px',
          fontStyle: 'bold',
          color: '#f4d35e',
          backgroundColor: 'rgba(14, 20, 27, 0.78)',
          padding: { x: 4, y: 2 },
        })
        .setOrigin(0.5)
        .setDepth(15)
        .setVisible(!discovered);

      return {
        rfcNumber: spot.rfcNumber,
        x: spot.x,
        y: spot.y,
        ring,
        label,
        collected: discovered,
      };
    });
  }

  /** Shows only the beacons still to be found, e.g. after the progress was reset. */
  sync(): void {
    for (const b of this.beacons) {
      const discovered = this.scene.services.rfcDex.isDiscovered(b.rfcNumber);
      b.collected = discovered;
      b.ring.setVisible(!discovered);
      b.label.setVisible(!discovered);
    }
  }

  pulse(scale: number): void {
    for (const b of this.beacons) {
      if (!b.collected) b.ring.setScale(scale);
    }
  }

  uncollected(): readonly { x: number; y: number }[] {
    return this.beacons.filter((b) => !b.collected);
  }

  /** Picks up any beacon the player is standing on or driving over. */
  collect(px: number, py: number): void {
    for (const b of this.beacons) {
      if (b.collected) continue;
      if (Phaser.Math.Distance.Between(px, py, b.x, b.y) < 34) {
        b.collected = true;
        b.ring.setVisible(false);
        b.label.setVisible(false);
        this.scene.effects.sonarRing(b.x, b.y, 0x57d6e6);
        this.scene.services.bus.emit('rfc:beacon_collected', { rfcNumber: b.rfcNumber });
      }
    }
  }
}

/** The active draft's waypoint and, for some drafts, the restricted area on the street. */
export class MissionMarkers {
  private readonly ring: Phaser.GameObjects.Arc;
  private readonly label: Phaser.GameObjects.Text;
  private readonly zoneRect: Phaser.GameObjects.Rectangle;
  private readonly zoneLabel: Phaser.GameObjects.Text;

  constructor(scene: Phaser.Scene) {
    // 451 legal-block zone (hidden unless a draft with an "avoid_zone" objective is running)
    this.zoneRect = scene.add
      .rectangle(0, 0, 100, 100, 0xef4444, 0.2)
      .setStrokeStyle(4, 0xef4444, 0.85)
      .setDepth(11)
      .setVisible(false);
    this.zoneLabel = scene.add
      .text(0, 0, '451\nUNAVAILABLE FOR\nLEGAL REASONS', {
        fontFamily: 'Cascadia Mono, Consolas, monospace',
        fontSize: '15px',
        fontStyle: 'bold',
        color: '#ffb4b4',
        stroke: '#2a0a0a',
        strokeThickness: 4,
        align: 'center',
      })
      .setOrigin(0.5)
      .setDepth(12)
      .setVisible(false);

    // Mission active waypoint visual (hidden during Free Roam!)
    this.ring = scene.add
      .circle(0, 0, 44, 0xf4d35e, 0.16)
      .setStrokeStyle(3, 0xf4d35e, 0.95)
      .setDepth(16)
      .setVisible(false);
    this.label = scene.add
      .text(0, 0, '', {
        fontFamily: 'Cascadia Mono, Consolas, monospace',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#f4d35e',
        backgroundColor: 'rgba(14, 20, 27, 0.88)',
        padding: { x: 6, y: 3 },
      })
      .setOrigin(0.5)
      .setDepth(70)
      .setVisible(false);
  }

  show(active: ReturnType<MissionEngine['getActiveMission']>): void {
    // 451 "legal block": a red restricted area drawn on the street while the draft is running
    const zone = activeAvoidZones(active)[0];
    if (zone) {
      this.zoneRect
        .setPosition(zone.x + zone.w / 2, zone.y + zone.h / 2)
        .setSize(zone.w, zone.h)
        .setVisible(true);
      this.zoneLabel
        .setPosition(zone.x + zone.w / 2, zone.y + zone.h / 2)
        .setVisible(true);
    } else {
      this.zoneRect.setVisible(false);
      this.zoneLabel.setVisible(false);
    }
    if (active?.activeWaypoint) {
      const wp = active.activeWaypoint.waypoint;
      this.ring.setPosition(wp.x, wp.y).setRadius(Math.min(54, wp.radius * 0.65)).setVisible(true);
      this.label.setPosition(wp.x, wp.y - 46).setText(`★ ${wp.label}`).setVisible(true);
    } else {
      this.ring.setVisible(false);
      this.label.setVisible(false);
    }
  }

  pulse(clockMs: number): void {
    if (this.ring.visible) {
      this.ring.setScale(1 + Math.sin(clockMs * 0.007) * 0.12);
    }
  }
}
