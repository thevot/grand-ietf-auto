import Phaser from 'phaser';
import { ASSET_KEYS } from '../../assets/AssetManifest';
import type { VehicleSpec } from '../../schemas/vehicle';
import {
  aimAlongRoute,
  chaseControls,
  CORNER_BRAKING_PX,
  CORNER_SPEED,
  isInView,
  patrolProfile,
  pickHiddenPoint,
  stepStuck,
  type ViewRect,
} from '../../systems/PatrolTactics';
import { getSurfaceType } from '../CityMap';
import { SAND_SPEED_FACTOR } from '../DrivingPhysics';
import { VehicleEntity } from '../entities/VehicleEntity';
import { computeRoadRoute, isConnectorClear, type NavPoint } from '../NavigationRouter';
import type { LaneEdge, RoadGraph } from '../RoadGraph';

/** How far beyond the screen edge a unit must be before it may appear, vanish or repair itself. */
const OFFSCREEN_MARGIN = 90;
const CHASE_START_GRACE_MS = 3000;
/** How often a chaser that cannot see you works out its way again. */
const ROUTE_REFRESH_MS = 400;
const ROUTE_LOOKAHEAD_PX = 110;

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
  backingMs: number;
  barkCooldownMs: number;
  engaged: boolean;
  /** The streets to the player, while they are out of sight. */
  route: readonly NavPoint[] | null;
  routeAgeMs: number;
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
  private reinforceMs = 0;
  private lastStars = 0;
  private lastPlayerPos: { x: number; y: number } | null = null;
  /** Places a reinforcement may appear: a few points along every lane */
  private readonly roadPoints: readonly { x: number; y: number; edge: LaneEdge }[];

  constructor(
    scene: Phaser.Scene,
    roadGraph: RoadGraph,
    onSpeechBubble: (x: number, y: number, text: string, color?: string) => void,
  ) {
    this.scene = scene;
    this.roadGraph = roadGraph;
    this.onSpeechBubble = onSpeechBubble;
    this.roadPoints = roadGraph.edges.flatMap((edge) =>
      [0.2, 0.5, 0.8].map((t) => ({
        x: edge.startX + (edge.endX - edge.startX) * t,
        y: edge.startY + (edge.endY - edge.startY) * t,
        edge,
      })),
    );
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
        backingMs: 0,
        barkCooldownMs: 2500 + i * 900,
        engaged: false,
        route: null,
        routeAgeMs: 0,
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
      u.backingMs = 0;
      u.route = null;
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

    // How hard the city comes after you scales with the stars (see PatrolTactics)
    const profile = patrolProfile(stars);
    const view = this.scene.cameras.main.worldView;
    const heading = this.lastPlayerPos
      ? { x: playerX - this.lastPlayerPos.x, y: playerY - this.lastPlayerPos.y }
      : { x: 0, y: 0 };
    this.lastPlayerPos = { x: playerX, y: playerY };

    // Backup never arrives the instant a chase starts
    if (stars > 0 && this.lastStars === 0) this.reinforceMs = CHASE_START_GRACE_MS;
    this.lastStars = stars;
    if (this.reinforceMs > 0) this.reinforceMs -= dtMs;

    // Manage temporary roadblocks at 4-5 stars (Network Lockdown / Critical Error)
    if (profile.roadblocks && !this.roadblocksActive) {
      this.spawnRoadblocks(playerX, playerY, view);
    } else if (!profile.roadblocks && this.roadblocksActive) {
      this.clearRoadblocks();
    }

    const activeChaserCount = Math.min(this.units.length, profile.chasers);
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
        if (dist > 950 && !isInView(v, view, OFFSCREEN_MARGIN)) {
          v.repair();
        } else {
          v.step({ throttle: 0, brake: 1, steer: 0, handbrake: false }, dtMs);
        }
        return;
      }

      const shouldChase = rank < activeChaserCount;
      unit.engaged = shouldChase;

      if (shouldChase) {
        // Send a unit that fell far behind back into the chase, always from outside the screen
        const farBehind = Math.max(1100, Math.hypot(view.width, view.height) / 2 + 500);
        if (
          profile.reinforceCooldownMs !== null &&
          this.reinforceMs <= 0 &&
          dist > farBehind &&
          !isInView(v, view, OFFSCREEN_MARGIN) &&
          this.dispatchReinforcement(unit, { x: playerX, y: playerY }, heading, view)
        ) {
          this.reinforceMs = profile.reinforceCooldownMs;
        }

        if (dist < nearestChasingDist) nearestChasingDist = dist;
        if (dist < profile.sightPx) spottedByPatrol = true;
        if (dist < (playerImmobilized ? 108 : 88) && (playerSpeed < 1.65 || playerImmobilized)) {
          pinnedByPatrol = true;
        }

        // Head for the player, or follow the streets; back up briefly if stuck on a wall
        const way = this.wayTo(unit, { x: playerX, y: playerY }, dist, profile.sightPx, dtMs);
        const desiredAngle = Math.atan2(way.target.y - v.y, way.target.x - v.x);
        const angleDiff = Phaser.Math.Angle.Wrap(desiredAngle - v.rotation);
        const body = v.getBody();
        const speed = Math.hypot(body.velocity.x, body.velocity.y);
        const drive = chaseControls({
          distance: way.distance,
          profile,
          forwardSpeed: body.velocity.x * Math.cos(v.rotation) + body.velocity.y * Math.sin(v.rotation),
          playerSpeed,
          speedLimit: way.toCorner < CORNER_BRAKING_PX ? CORNER_SPEED : undefined,
        });

        // Holding at standoff distance on purpose is not being stuck
        const stuck = stepStuck(unit, dtMs, speed < 0.55 && drive.desiredSpeed > 1.5);
        unit.stuckMs = stuck.stuckMs;
        unit.backingMs = stuck.backingMs;
        const reversingOut = stuck.backingUp;

        const steer = reversingOut
          ? angleDiff >= 0
            ? -1
            : 1
          : drive.desiredSpeed > 0
            ? Phaser.Math.Clamp(angleDiff * 2.5, -1, 1)
            : 0;
        const throttle = reversingOut ? 0 : drive.throttle;
        const brake = reversingOut ? 0.9 : Math.abs(angleDiff) > 1.7 && speed > 3 ? 0.6 : drive.brake;

        // Sand slows the police down as much as it slows you
        const sandFactor = getSurfaceType(v.x, v.y) === 'sand' ? SAND_SPEED_FACTOR : 1;
        v.step({ throttle, brake, steer, handbrake: false }, dtMs, 1, sandFactor);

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

  /** Where a chaser should head: straight at a player in sight, otherwise along the streets. */
  private wayTo(
    unit: PatrolUnit,
    player: { x: number; y: number },
    distance: number,
    sightPx: number,
    dtMs: number,
  ): { target: { x: number; y: number }; distance: number; toCorner: number } {
    const v = unit.vehicle;
    if (distance < sightPx && isConnectorClear(v.x, v.y, player.x, player.y)) {
      unit.route = null;
      return { target: player, distance, toCorner: Infinity };
    }
    unit.routeAgeMs += dtMs;
    if (!unit.route || unit.routeAgeMs >= ROUTE_REFRESH_MS) {
      unit.route = computeRoadRoute(v.x, v.y, player.x, player.y, v.rotation).points;
      unit.routeAgeMs = 0;
    }
    const aim = aimAlongRoute(unit.route, v, ROUTE_LOOKAHEAD_PX);
    return { target: aim.target, distance: Math.max(distance, aim.remaining), toCorner: aim.toCorner };
  }

  /** Moves a lagging unit to a road point that is off screen. Returns false if there is none. */
  private dispatchReinforcement(
    unit: PatrolUnit,
    player: { x: number; y: number },
    heading: { x: number; y: number },
    view: ViewRect,
  ): boolean {
    const idealDistance = Math.hypot(view.right - view.left, view.bottom - view.top) / 2 + 260;
    const spot = pickHiddenPoint(this.roadPoints, player, heading, view, {
      margin: OFFSCREEN_MARGIN,
      idealDistance,
      maxDistance: idealDistance + 900,
    });
    if (!spot) return false;

    unit.edge = spot.edge;
    unit.stuckMs = 0;
    unit.backingMs = 0;
    unit.route = null;
    unit.vehicle.sprite.setPosition(spot.x, spot.y);
    unit.vehicle.sprite.setVelocity(0, 0);
    unit.vehicle.sprite.setRotation(Math.atan2(player.y - spot.y, player.x - spot.x));
    return true;
  }

  private spawnRoadblocks(playerX: number, playerY: number, view: ViewRect): void {
    // Two arterial intersections ahead of the chase, never one the player is looking at
    const nodes = this.roadGraph.nodes
      .filter((n) => n.hasTrafficLight && !isInView(n, view, OFFSCREEN_MARGIN + 60))
      .sort(
        (a, b) =>
          Math.abs(Phaser.Math.Distance.Between(a.x, a.y, playerX, playerY) - 800) -
          Math.abs(Phaser.Math.Distance.Between(b.x, b.y, playerX, playerY) - 800),
      )
      .slice(0, 2);
    if (nodes.length === 0) return; // try again on a later tick
    this.roadblocksActive = true;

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
