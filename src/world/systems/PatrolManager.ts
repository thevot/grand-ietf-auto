import Phaser from 'phaser';
import { ASSET_KEYS } from '../../assets/AssetManifest';
import type { VehicleSpec } from '../../schemas/vehicle';
import { VehicleEntity } from '../entities/VehicleEntity';
import type { LaneEdge, RoadGraph } from '../RoadGraph';

export const PATROL_VEHICLE_SPEC: VehicleSpec = {
  id: 'patrol-cruiser',
  name: 'Enforcement Unit',
  protocolTag: 'RFC 2119 · MUST COMPLY',
  description: 'Network Enforcement high-speed interceptor.',
  rfcId: 2119,
  maxSpeed: 10.4,
  reverseSpeed: 3.8,
  acceleration: 0.34,
  brakeForce: 0.44,
  turnRate: 0.068,
  normalGrip: 0.78,
  driftGrip: 0.94,
  enginePitch: 1.12,
  mass: 2.6,
  maxIntegrity: 185,
  width: 26,
  height: 48,
  bodyColor: '#202b3a',
  accentColor: '#edf3f8',
  style: 'sedan',
};

interface PatrolUnit {
  vehicle: VehicleEntity;
  edge: LaneEdge;
  redGlow: Phaser.GameObjects.Arc;
  cyanGlow: Phaser.GameObjects.Arc;
  stuckMs: number;
  barkCooldownMs: number;
  engaged: boolean;
}

const PATROL_BARKS = [
  'PROTOCOL VIOLATION! PULL OVER!',
  'YOU MUST STOP IMMEDIATELY!',
  'NON-COMPLIANT DRIVER DETECTED!',
  'TERMINATING CONNECTION!',
  'RFC 2119 ENFORCEMENT IN PURSUIT!',
] as const;

export interface PatrolStepStatus {
  spottedByPatrol: boolean;
  pinnedByPatrol: boolean;
  nearestChasingProximity: number; // 0..1 for siren volume
}

export class PatrolManager {
  private readonly scene: Phaser.Scene;
  private readonly roadGraph: RoadGraph;
  private readonly onSpeechBubble: (x: number, y: number, text: string, color?: string) => void;
  private readonly units: PatrolUnit[] = [];
  private readonly roadblocks: Phaser.Physics.Matter.Image[] = [];
  private roadblocksActive = false;
  private flashClockMs = 0;

  constructor(
    scene: Phaser.Scene,
    roadGraph: RoadGraph,
    onSpeechBubble: (x: number, y: number, text: string, color?: string) => void,
  ) {
    this.scene = scene;
    this.roadGraph = roadGraph;
    this.onSpeechBubble = onSpeechBubble;
    this.spawnPatrolPool();
  }

  private spawnPatrolPool(): void {
    const edges = this.roadGraph.edges;
    const spawnIndices = [1, 7, 13, 19, 25];

    for (let i = 0; i < 5; i++) {
      const edge = edges[spawnIndices[i]! % edges.length]!;
      const x = (edge.startX + edge.endX) * 0.5;
      const y = (edge.startY + edge.endY) * 0.5;
      const angle = Math.atan2(edge.endY - edge.startY, edge.endX - edge.startX);

      const vehicle = new VehicleEntity(this.scene, PATROL_VEHICLE_SPEC, x, y, angle);
      vehicle.sprite.setData('isPatrol', true);

      const redGlow = this.scene.add.circle(x, y, 8, 0xff4252, 0).setDepth(28);
      const cyanGlow = this.scene.add.circle(x, y, 8, 0x57d6e6, 0).setDepth(28);

      this.units.push({
        vehicle,
        edge,
        redGlow,
        cyanGlow,
        stuckMs: 0,
        barkCooldownMs: 2500 + i * 900,
        engaged: false,
      });
    }
  }

  getPatrolVehicles(): readonly VehicleEntity[] {
    return this.units.map((u) => u.vehicle);
  }

  isPatrolVehicle(vehicle: VehicleEntity): boolean {
    return this.units.some((u) => u.vehicle === vehicle);
  }

  resetPatrols(playerX: number, playerY: number): void {
    this.clearRoadblocks();
    const edges = this.roadGraph.edges;
    this.units.forEach((u, idx) => {
      const edge = edges[(idx * 6 + 2) % edges.length]!;
      let mx = (edge.startX + edge.endX) * 0.5;
      let my = (edge.startY + edge.endY) * 0.5;
      if (Phaser.Math.Distance.Between(mx, my, playerX, playerY) < 600) {
        mx = 3780;
        my = 2560;
      }
      u.edge = edge;
      u.engaged = false;
      u.stuckMs = 0;
      u.vehicle.repair();
      u.vehicle.sprite.setPosition(mx, my);
      u.vehicle.sprite.setVelocity(0, 0);
      u.vehicle.sprite.setRotation(Math.atan2(edge.endY - edge.startY, edge.endX - edge.startX));
      u.redGlow.setAlpha(0);
      u.cyanGlow.setAlpha(0);
    });
  }

  step(
    dtMs: number,
    stars: number,
    playerX: number,
    playerY: number,
    playerSpeed: number,
    reducedMotion: boolean,
    playerImmobilized = false,
  ): PatrolStepStatus {
    this.flashClockMs = (this.flashClockMs + dtMs) % 440;
    const redOn = this.flashClockMs < 220;

    // Manage temporary roadblocks at 4-5 stars (Network Lockdown / Critical Error)
    if (stars >= 4 && !this.roadblocksActive) {
      this.spawnRoadblocks(playerX, playerY);
    } else if (stars < 4 && this.roadblocksActive) {
      this.clearRoadblocks();
    }

    const activeChaserCount = stars <= 0 ? 0 : Math.min(this.units.length, stars);
    let spottedByPatrol = false;
    let pinnedByPatrol = false;
    let nearestChasingDist = Infinity;

    // Sort indices by distance to player so closest patrols engage first
    const ordered = this.units
      .map((u) => ({
        unit: u,
        dist: Phaser.Math.Distance.Between(u.vehicle.x, u.vehicle.y, playerX, playerY),
      }))
      .sort((a, b) => a.dist - b.dist);

    ordered.forEach(({ unit, dist }, rank) => {
      const v = unit.vehicle;
      if (v.sinking) {
        unit.redGlow.setAlpha(0);
        unit.cyanGlow.setAlpha(0);
        return;
      }
      if (unit.barkCooldownMs > 0) unit.barkCooldownMs -= dtMs;

      // Auto-recover wrecked patrol once far off-screen
      if (v.isWrecked()) {
        unit.redGlow.setAlpha(0);
        unit.cyanGlow.setAlpha(0);
        if (dist > 950) {
          v.repair();
        } else {
          v.step({ throttle: 0, brake: 1, steer: 0, handbrake: false }, dtMs);
        }
        return;
      }

      const shouldChase = rank < activeChaserCount;
      unit.engaged = shouldChase;

      if (shouldChase) {
        // Relocate overly distant chaser to an avenue edge ~750px away so chases stay exciting!
        if (dist > 1350) {
          this.repositionPatrolNearPlayer(unit, playerX, playerY);
        }

        if (dist < nearestChasingDist) nearestChasingDist = dist;
        if (dist < 560) spottedByPatrol = true;
        if (dist < (playerImmobilized ? 108 : 88) && (playerSpeed < 1.65 || playerImmobilized)) {
          pinnedByPatrol = true;
        }

        // Steer directly toward player with slight lead; back up briefly if stuck on a wall
        const desiredAngle = Math.atan2(playerY - v.y, playerX - v.x);
        const angleDiff = Phaser.Math.Angle.Wrap(desiredAngle - v.rotation);
        const body = v.getBody();
        const speed = Math.hypot(body.velocity.x, body.velocity.y);
        const chaseCap = Math.min(PATROL_VEHICLE_SPEC.maxSpeed, 5.8 + stars * 0.92);

        if (speed < 0.55) {
          unit.stuckMs += dtMs;
        } else {
          unit.stuckMs = Math.max(0, unit.stuckMs - dtMs * 2);
        }

        const reversingOut = unit.stuckMs > 1100 && unit.stuckMs < 1750;
        if (unit.stuckMs >= 1750) unit.stuckMs = 0;

        const steer = reversingOut
          ? angleDiff >= 0
            ? -1
            : 1
          : Phaser.Math.Clamp(angleDiff * 2.5, -1, 1);
        const throttle = reversingOut ? 0 : speed < chaseCap ? 0.92 : 0.2;
        const brake = reversingOut ? 0.9 : Math.abs(angleDiff) > 1.7 && speed > 3 ? 0.6 : 0;

        v.step({ throttle, brake, steer, handbrake: false }, dtMs);

        // Occasional comedic enforcement bark
        if (dist < 320 && unit.barkCooldownMs <= 0) {
          unit.barkCooldownMs = 6000 + Math.random() * 3500;
          const bark = PATROL_BARKS[Math.floor(Math.random() * PATROL_BARKS.length)]!;
          this.onSpeechBubble(v.x, v.y - 26, bark, '#57d6e6');
        }

        // Roof lightbar flashing
        const cos = Math.cos(v.rotation);
        const sin = Math.sin(v.rotation);
        const rx = -sin;
        const ry = cos;
        unit.redGlow.setPosition(v.x + rx * 5, v.y + ry * 5);
        unit.cyanGlow.setPosition(v.x - rx * 5, v.y - ry * 5);
        if (reducedMotion) {
          unit.redGlow.setAlpha(0.45);
          unit.cyanGlow.setAlpha(0.45);
        } else {
          unit.redGlow.setAlpha(redOn ? 0.85 : 0.1);
          unit.cyanGlow.setAlpha(redOn ? 0.1 : 0.85);
        }
      } else {
        // Peaceful patrol cruise along road graph
        unit.redGlow.setAlpha(0);
        unit.cyanGlow.setAlpha(0);
        const dx = unit.edge.endX - v.x;
        const dy = unit.edge.endY - v.y;
        const distEnd = Math.hypot(dx, dy);
        if (distEnd < 54) {
          unit.edge = this.roadGraph.pickNextEdge(unit.edge);
        }
        const desiredAngle = Math.atan2(dy, dx);
        const angleDiff = Phaser.Math.Angle.Wrap(desiredAngle - v.rotation);
        const body = v.getBody();
        const speed = Math.hypot(body.velocity.x, body.velocity.y);
        v.step(
          {
            throttle: speed < 4.3 ? 0.65 : 0,
            brake: 0,
            steer: Phaser.Math.Clamp(angleDiff * 2.2, -1, 1),
            handbrake: false,
          },
          dtMs,
        );
      }
    });

    const nearestChasingProximity =
      nearestChasingDist < 850 ? Math.max(0, 1 - nearestChasingDist / 850) : 0;

    return { spottedByPatrol, pinnedByPatrol, nearestChasingProximity };
  }

  private repositionPatrolNearPlayer(unit: PatrolUnit, playerX: number, playerY: number): void {
    const candidates = this.roadGraph.edges.filter((e) => {
      const mx = (e.startX + e.endX) * 0.5;
      const my = (e.startY + e.endY) * 0.5;
      const d = Phaser.Math.Distance.Between(mx, my, playerX, playerY);
      return d >= 640 && d <= 1050;
    });
    const edge = candidates[Math.floor(Math.random() * candidates.length)] ?? this.roadGraph.edges[0]!;
    const mx = (edge.startX + edge.endX) * 0.5;
    const my = (edge.startY + edge.endY) * 0.5;
    unit.edge = edge;
    unit.stuckMs = 0;
    unit.vehicle.sprite.setPosition(mx, my);
    unit.vehicle.sprite.setVelocity(0, 0);
    unit.vehicle.sprite.setRotation(Math.atan2(playerY - my, playerX - mx));
  }

  private spawnRoadblocks(playerX: number, playerY: number): void {
    this.roadblocksActive = true;
    // Place temporary barricades on two arterial intersections ~500-900px away
    const nodes = this.roadGraph.nodes
      .filter((n) => n.hasTrafficLight)
      .sort(
        (a, b) =>
          Math.abs(Phaser.Math.Distance.Between(a.x, a.y, playerX, playerY) - 650) -
          Math.abs(Phaser.Math.Distance.Between(b.x, b.y, playerX, playerY) - 650),
      )
      .slice(0, 2);

    for (const node of nodes) {
      for (const offset of [-30, 30]) {
        const b = this.scene.matter.add.image(
          node.x + offset,
          node.y,
          ASSET_KEYS.PROP_BARRICADE,
          undefined,
          {
            mass: 0.9,
            frictionAir: 0.14,
            restitution: 0.35,
            label: 'prop:barricade',
          },
        );
        b.setDepth(18);
        this.roadblocks.push(b);
      }
    }
  }

  private clearRoadblocks(): void {
    this.roadblocksActive = false;
    for (const b of this.roadblocks) {
      b.destroy();
    }
    this.roadblocks.length = 0;
  }
}
