import Phaser from 'phaser';
import { GAME_CONFIG } from '../../core/Config';
import { loadDialogues, loadVehicleSpecs } from '../../core/ContentLoader';
import { isPointInWater } from '../CityMap';
import { VehicleEntity } from '../entities/VehicleEntity';
import type { LaneEdge, RoadGraph } from '../RoadGraph';

interface TrafficAgent {
  vehicle: VehicleEntity;
  edge: LaneEdge;
  cruiseSpeed: number;
  stuckMs: number;
  honkCooldownMs: number;
}

interface LightIndicator {
  nsLampA: Phaser.GameObjects.Arc;
  nsLampB: Phaser.GameObjects.Arc;
  ewLampA: Phaser.GameObjects.Arc;
  ewLampB: Phaser.GameObjects.Arc;
}

export interface TrafficCallbacks {
  onSpeechBubble: (x: number, y: number, text: string, color?: string) => void;
  onTrafficHorn: (x: number, y: number) => void;
  onDriverEjected: (x: number, y: number) => void;
}

export class TrafficManager {
  private readonly scene: Phaser.Scene;
  private readonly roadGraph: RoadGraph;
  private readonly callbacks: TrafficCallbacks;
  private readonly agents: TrafficAgent[] = [];
  private readonly lights: LightIndicator[] = [];
  private readonly dialogues = loadDialogues();
  private packetStormActive = false;
  private routingLoopActive = false;
  private legacyActive = false;

  setPacketStorm(active: boolean): void {
    this.packetStormActive = active;
  }

  setRoutingLoop(active: boolean): void {
    this.routingLoopActive = active;
  }

  /** LEGACY code: the other drivers crawl. */
  setLegacy(active: boolean): void {
    this.legacyActive = active;
  }

  constructor(scene: Phaser.Scene, roadGraph: RoadGraph, callbacks: TrafficCallbacks) {
    this.scene = scene;
    this.roadGraph = roadGraph;
    this.callbacks = callbacks;

    this.buildTrafficLightVisuals();
    this.spawnInitialTraffic();
  }

  private buildTrafficLightVisuals(): void {
    const offset = GAME_CONFIG.ROAD_WIDTH * 0.5 + 10;
    for (const node of this.roadGraph.nodes) {
      if (!node.hasTrafficLight) continue;

      // Four signal posts around the intersection corners
      const nsLampA = this.scene.add.circle(node.x - offset, node.y - offset, 6, 0x69d18c).setDepth(32);
      const nsLampB = this.scene.add.circle(node.x + offset, node.y + offset, 6, 0x69d18c).setDepth(32);
      const ewLampA = this.scene.add.circle(node.x + offset, node.y - offset, 6, 0xef6363).setDepth(32);
      const ewLampB = this.scene.add.circle(node.x - offset, node.y + offset, 6, 0xef6363).setDepth(32);

      // Pole housings
      for (const [px, py] of [
        [node.x - offset, node.y - offset],
        [node.x + offset, node.y + offset],
        [node.x + offset, node.y - offset],
        [node.x - offset, node.y + offset],
      ] as const) {
        this.scene.add.circle(px, py, 9, 0x182028).setDepth(31);
      }

      this.lights.push({ nsLampA, nsLampB, ewLampA, ewLampB });
    }
  }

  private spawnInitialTraffic(): void {
    const specs = loadVehicleSpecs();
    const edges = this.roadGraph.edges;
    const count = Math.min(GAME_CONFIG.MAX_TRAFFIC_VEHICLES, edges.length);

    for (let i = 0; i < count; i++) {
      const edge = edges[(i * 3) % edges.length]!;
      const t = 0.22 + ((i * 0.17) % 0.55);
      const x = Phaser.Math.Linear(edge.startX, edge.endX, t);
      const y = Phaser.Math.Linear(edge.startY, edge.endY, t);
      const angle = Math.atan2(edge.endY - edge.startY, edge.endX - edge.startX);

      // Mix vehicles naturally (more TCP Classics & Packet Vans, fewer QUIC GTs)
      const pickRoll = i % 7;
      const spec =
        pickRoll === 6
          ? specs.find((s) => s.id === 'quic-gt') ?? specs[0]!
          : pickRoll === 4 || pickRoll === 5
            ? specs.find((s) => s.id === 'packet-van') ?? specs[0]!
            : pickRoll === 3
              ? specs.find((s) => s.id === 'udp-buggy') ?? specs[0]!
              : specs.find((s) => s.id === 'tcp-classic') ?? specs[0]!;

      const vehicle = new VehicleEntity(this.scene, spec, x, y, angle);
      vehicle.isTrafficControlled = true;
      // Tasteful urban traffic paint variety so streets feel rich and alive
      const urbanTints = [null, 0xdbe6f2, 0xe8d5b7, 0xb8d8ba, 0xf2c57c, 0xc7c3e6, 0xe6b8b8] as const;
      const tint = urbanTints[i % urbanTints.length];
      if (tint !== null && tint !== undefined) {
        vehicle.applyRespray(tint);
      }

      this.agents.push({
        vehicle,
        edge,
        cruiseSpeed: Math.min(spec.maxSpeed * 0.56, 4.4 + (i % 3) * 0.45),
        stuckMs: 0,
        honkCooldownMs: 1200 + (i % 4) * 500,
      });
    }
  }

  getTrafficVehicles(): readonly VehicleEntity[] {
    return this.agents.map((a) => a.vehicle);
  }

  isTrafficControlled(vehicle: VehicleEntity): boolean {
    return this.agents.some((a) => a.vehicle === vehicle);
  }

  /** Releases a traffic car into player control, ejecting its driver! */
  hijackVehicle(vehicle: VehicleEntity): boolean {
    const idx = this.agents.findIndex((a) => a.vehicle === vehicle);
    if (idx === -1) return false;

    const [agent] = this.agents.splice(idx, 1);
    if (!agent) return false;
    vehicle.isTrafficControlled = false;

    const exit = vehicle.getExitPosition();
    this.callbacks.onDriverEjected(exit.x, exit.y);
    const bark =
      this.dialogues.driverHijacked[
        Math.floor(Math.random() * this.dialogues.driverHijacked.length)
      ] ?? '401 Unauthorized!!';
    this.callbacks.onSpeechBubble(exit.x, exit.y - 22, bark, '#ef6363');
    return true;
  }

  step(
    dtMs: number,
    allVehicles: readonly VehicleEntity[],
    playerX: number,
    playerY: number,
    playerOnFoot: boolean,
  ): void {
    this.roadGraph.stepLights(dtMs);
    this.updateTrafficLightColors();

    for (const agent of this.agents) {
      const v = agent.vehicle;
      if (v.sinking) continue;
      if (agent.honkCooldownMs > 0) {
        agent.honkCooldownMs -= dtMs;
      }

      const targetX = agent.edge.endX;
      const targetY = agent.edge.endY;
      const edgeDx = targetX - agent.edge.startX;
      const edgeDy = targetY - agent.edge.startY;
      const edgeLen = Math.max(1, agent.edge.length);
      const ux = edgeDx / edgeLen;
      const uy = edgeDy / edgeLen;

      // Project onto lane centerline to steer smoothly toward a 140px carrot point (keeps AI strictly on roads!)
      const relX = v.x - agent.edge.startX;
      const relY = v.y - agent.edge.startY;
      const along = relX * ux + relY * uy;
      const lateralErr = Math.abs(-relX * uy + relY * ux);
      const distToEnd = edgeLen - along;

      // If bumped way off-road onto a sidewalk/park, recycle cleanly when off-screen
      if (lateralErr > 110 && Phaser.Math.Distance.Between(v.x, v.y, playerX, playerY) > 720) {
        this.relocateToClearEdge(agent, playerX, playerY, allVehicles);
        continue;
      }

      // Advance to next road edge upon reaching intersection
      if (distToEnd < 54) {
        if (this.routingLoopActive) {
          // Force clockwise circling around DNS Square during Routing Loop event!
          const outgoing = this.roadGraph.getOutgoingEdges(agent.edge.toId);
          const loopOrder: Record<string, string> = {
            n_1_0: 'n_2_0',
            n_2_0: 'n_2_1',
            n_2_1: 'n_1_1',
            n_1_1: 'n_1_0',
          };
          const loopTarget = loopOrder[agent.edge.toId];
          const loopEdge = loopTarget ? outgoing.find((e) => e.toId === loopTarget) : undefined;
          agent.edge = loopEdge ?? this.roadGraph.pickNextEdge(agent.edge);
          if (loopEdge && agent.honkCooldownMs <= 0) {
            agent.honkCooldownMs = 4200;
            this.callbacks.onSpeechBubble(v.x, v.y - 24, 'TTL=1! ROUTING LOOP!', '#57d6e6');
          }
        } else {
          agent.edge = this.roadGraph.pickNextEdge(agent.edge);
        }
        agent.stuckMs = 0;
        continue;
      }

      const lookAhead = Math.min(edgeLen, Math.max(0, along) + 145);
      const carrotX = agent.edge.startX + ux * lookAhead;
      const carrotY = agent.edge.startY + uy * lookAhead;
      const desiredAngle = Math.atan2(carrotY - v.y, carrotX - v.x);
      const angleDiff = Phaser.Math.Angle.Wrap(desiredAngle - v.rotation);
      let steer = Phaser.Math.Clamp(angleDiff * 2.4, -1, 1);

      // Active water-avoidance probe: civilian NPC drivers brake & steer away from ponds/ocean!
      // (Chasing police cruisers intentionally omit this so they can plunge into water by mistake.)
      const waterProbe = this.probeWaterAhead(v);

      // 1. Check destination traffic light (stop right before crosswalk)
      const destNode = this.roadGraph.getNode(agent.edge.toId);
      let shouldStopForLight = false;
      if (destNode?.hasTrafficLight && distToEnd > 82 && distToEnd < 165) {
        const color = this.roadGraph.getLightColor(agent.edge.axis);
        if (color === 'red' || color === 'yellow') {
          shouldStopForLight = true;
        }
      }

      // 2. Check obstacle ahead (other vehicles or on-foot player)
      const blockedByObstacle = this.isBlockedAhead(
        v,
        allVehicles,
        playerX,
        playerY,
        playerOnFoot,
      );

      const body = v.getBody();
      const speed = Math.hypot(body.velocity.x, body.velocity.y);
      const mustStop = shouldStopForLight || blockedByObstacle;

      let throttle = 0;
      let brake = 0;
      const pace = (this.packetStormActive ? 1.32 : 1) * (this.legacyActive ? 0.45 : 1);
      const targetSpeed = agent.cruiseSpeed * pace;
      if (v.isWrecked()) {
        brake = speed > 0.2 ? 1 : 0;
      } else if (waterProbe === 'imminent') {
        // Emergency brake & reverse away from shoreline/pond edge
        throttle = 0;
        brake = 1;
        steer = this.pickDryEscapeSteer(v);
      } else if (waterProbe === 'left' || waterProbe === 'right') {
        // Steer firmly away from nearby shoreline at gentle speed
        steer = waterProbe === 'left' ? 1 : -1;
        throttle = speed < 2.2 ? 0.4 : 0;
        brake = speed > 2.8 ? 0.7 : 0;
      } else if (mustStop) {
        brake = speed > 0.3 ? 1 : 0;
      } else if (speed < targetSpeed) {
        throttle = this.packetStormActive ? 0.9 : 0.72;
      }

      v.step({ throttle, brake, steer, handbrake: false }, dtMs);

      // 3. Stuck detection, comedic honking, and anti-deadlock recycle
      if (blockedByObstacle && speed < 0.45) {
        agent.stuckMs += dtMs;
        const distToPlayer = Phaser.Math.Distance.Between(v.x, v.y, playerX, playerY);

        if (agent.stuckMs > 2200 && agent.honkCooldownMs <= 0 && distToPlayer < 480) {
          agent.honkCooldownMs = 4500 + Math.random() * 2500;
          const bark =
            this.dialogues.driverHonk[
              Math.floor(Math.random() * this.dialogues.driverHonk.length)
            ] ?? '504 Gateway Timeout!';
          this.callbacks.onSpeechBubble(v.x, v.y - 24, bark, '#f4d35e');
          this.callbacks.onTrafficHorn(v.x, v.y);
        }

        // Anti-deadlock: off-screen stuck cars recycle smoothly onto a clear distant edge
        if (agent.stuckMs > GAME_CONFIG.TRAFFIC_STUCK_REROUTE_MS) {
          if (distToPlayer > 780) {
            this.relocateToClearEdge(agent, playerX, playerY, allVehicles);
          } else {
            // Gently reset timer so jam feels alive on-screen without permanent freeze
            agent.stuckMs = 1500;
          }
        }
      } else {
        agent.stuckMs = Math.max(0, agent.stuckMs - dtMs * 2);
      }
    }
  }

  private probeWaterAhead(self: VehicleEntity): 'none' | 'imminent' | 'left' | 'right' {
    const rot = self.rotation;
    const sample = (angOffset: number, dist: number): boolean => {
      const a = rot + angOffset;
      return isPointInWater(self.x + Math.cos(a) * dist, self.y + Math.sin(a) * dist);
    };

    if (sample(0, 44) || sample(0, 74) || sample(-0.22, 58) || sample(0.22, 58)) {
      return 'imminent';
    }
    const wetLeft = sample(-0.42, 85) || sample(-0.38, 125);
    const wetRight = sample(0.42, 85) || sample(0.38, 125);
    if (wetLeft && wetRight) return 'imminent';
    if (wetLeft) return 'left';
    if (wetRight) return 'right';
    return 'none';
  }

  private pickDryEscapeSteer(self: VehicleEntity): number {
    const rot = self.rotation;
    const leftWet = isPointInWater(
      self.x + Math.cos(rot - 0.85) * 90,
      self.y + Math.sin(rot - 0.85) * 90,
    );
    const rightWet = isPointInWater(
      self.x + Math.cos(rot + 0.85) * 90,
      self.y + Math.sin(rot + 0.85) * 90,
    );
    if (leftWet && !rightWet) return 1;
    if (rightWet && !leftWet) return -1;
    return 1;
  }

  private isBlockedAhead(
    self: VehicleEntity,
    allVehicles: readonly VehicleEntity[],
    playerX: number,
    playerY: number,
    playerOnFoot: boolean,
  ): boolean {
    const fx = Math.cos(self.rotation);
    const fy = Math.sin(self.rotation);
    const rx = -fy;
    const ry = fx;

    const checkPoint = (tx: number, ty: number, minDist: number): boolean => {
      const dx = tx - self.x;
      const dy = ty - self.y;
      const fwd = dx * fx + dy * fy;
      if (fwd < 16 || fwd > minDist) return false;
      const lat = Math.abs(dx * rx + dy * ry);
      return lat < 34;
    };

    if (playerOnFoot && checkPoint(playerX, playerY, 92)) {
      return true;
    }

    for (const other of allVehicles) {
      if (other === self) continue;
      if (checkPoint(other.x, other.y, 118)) {
        return true;
      }
    }
    return false;
  }

  private relocateToClearEdge(
    agent: TrafficAgent,
    playerX: number,
    playerY: number,
    allVehicles: readonly VehicleEntity[],
  ): void {
    const edges = this.roadGraph.edges;
    for (let attempt = 0; attempt < 8; attempt++) {
      const edge = edges[Math.floor(Math.random() * edges.length)]!;
      const mx = (edge.startX + edge.endX) * 0.5;
      const my = (edge.startY + edge.endY) * 0.5;
      if (Phaser.Math.Distance.Between(mx, my, playerX, playerY) < 750) continue;

      const clear = allVehicles.every(
        (other) =>
          other === agent.vehicle ||
          Phaser.Math.Distance.Between(mx, my, other.x, other.y) > 120,
      );
      if (!clear) continue;

      agent.edge = edge;
      agent.stuckMs = 0;
      const angle = Math.atan2(edge.endY - edge.startY, edge.endX - edge.startX);
      agent.vehicle.sprite.setPosition(mx, my);
      agent.vehicle.sprite.setVelocity(0, 0);
      agent.vehicle.sprite.setRotation(angle);
      return;
    }
  }

  private updateTrafficLightColors(): void {
    const colorToHex = (c: 'green' | 'yellow' | 'red'): number =>
      c === 'green' ? 0x69d18c : c === 'yellow' ? 0xf4d35e : 0xef6363;

    const nsHex = colorToHex(this.roadGraph.getLightColor('NS'));
    const ewHex = colorToHex(this.roadGraph.getLightColor('EW'));

    for (const l of this.lights) {
      l.nsLampA.setFillStyle(nsHex);
      l.nsLampB.setFillStyle(nsHex);
      l.ewLampA.setFillStyle(ewHex);
      l.ewLampB.setFillStyle(ewHex);
    }
  }
}
