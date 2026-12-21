import { GAME_CONFIG } from '../core/Config';
import { isPointInWater, RFC_CITY_LAYOUT } from './CityMap';
import { AVENUE_XS, AVENUE_YS } from './RoadGraph';

export interface NavPoint {
  x: number;
  y: number;
  /** True when this point lies on a drivable road / alley / tunnel segment. */
  onRoad: boolean;
}

export type TurnInstruction = 'straight' | 'left' | 'right' | 'uturn' | 'arrive';

export interface NavRoute {
  /** Ordered polyline from player (index 0) along roads to destination (last index). */
  points: readonly NavPoint[];
  /** Total path length along the route in meters (1m = 24px). */
  totalDistanceMeters: number;
  /** Next turn instruction for the live GPS strip. */
  nextTurn: TurnInstruction;
  /** Distance in meters to the next turn (or destination if straight/arriving). */
  distanceToTurnMeters: number;
  /** Human-readable compact GPS guidance label (e.g. "↱ RIGHT 95m"). */
  instructionText: string;
}

interface RoadSegment {
  id: string;
  aIdx: number;
  bIdx: number;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  length: number;
}

interface GraphNode {
  x: number;
  y: number;
  onRoad: boolean;
}

interface AdjEdge {
  to: number;
  cost: number;
}

const PIXELS_PER_METER = 24;
const OFFROAD_COST_MULTIPLIER = 1.65;
const BLOCKED_CONNECTOR_PENALTY = 2800;
/** Extra cost for a road leg that crosses a blocked zone: large enough to force any available detour. */
const BLOCKED_ZONE_PENALTY = 9000;

function segmentCrossesRects(
  a: { x: number; y: number },
  b: { x: number; y: number },
  rects: readonly { x: number; y: number; w: number; h: number }[],
): boolean {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const steps = Math.max(2, Math.ceil(len / 40));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const px = a.x + (b.x - a.x) * t;
    const py = a.y + (b.y - a.y) * t;
    for (const r of rects) {
      if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) return true;
    }
  }
  return false;
}

/**
 * Static drivable street graph of RFC City:
 * - All 5x4 arterial avenues (AVENUE_XS x AVENUE_YS)
 * - Localhost residential driveway (280,760 <-> 1420,760)
 * - Transport District RFC Tunnel speedway (280,1950 <-> 1420,1950)
 */
interface BaseRoadNetwork {
  nodes: readonly GraphNode[];
  segments: readonly RoadSegment[];
  adj: readonly (readonly AdjEdge[])[];
}

let cachedNetwork: BaseRoadNetwork | null = null;

function buildBaseRoadNetwork(): BaseRoadNetwork {
  if (cachedNetwork) return cachedNetwork;

  const nodes: GraphNode[] = [];
  const adj: AdjEdge[][] = [];
  const segments: RoadSegment[] = [];
  const nodeKeyToIdx = new Map<string, number>();

  const getOrAddNode = (x: number, y: number): number => {
    const key = `${Math.round(x)},${Math.round(y)}`;
    const existing = nodeKeyToIdx.get(key);
    if (existing !== undefined) return existing;
    const idx = nodes.length;
    nodes.push({ x, y, onRoad: true });
    adj.push([]);
    nodeKeyToIdx.set(key, idx);
    return idx;
  };

  const addUndirectedSegment = (aIdx: number, bIdx: number) => {
    if (aIdx === bIdx) return;
    const a = nodes[aIdx]!;
    const b = nodes[bIdx]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 1) return;
    adj[aIdx]!.push({ to: bIdx, cost: length });
    adj[bIdx]!.push({ to: aIdx, cost: length });
    segments.push({
      id: `${aIdx}-${bIdx}`,
      aIdx,
      bIdx,
      ax: a.x,
      ay: a.y,
      bx: b.x,
      by: b.y,
      length,
    });
  };

  // Horizontal avenues (4 rows x 4 spans)
  for (let r = 0; r < AVENUE_YS.length; r++) {
    const y = AVENUE_YS[r]!;
    for (let c = 0; c < AVENUE_XS.length - 1; c++) {
      const a = getOrAddNode(AVENUE_XS[c]!, y);
      const b = getOrAddNode(AVENUE_XS[c + 1]!, y);
      addUndirectedSegment(a, b);
    }
  }

  // Vertical avenues — split col 0 (x=280) and col 1 (x=1420) cleanly at y=760 (Localhost alley)
  // and y=1950 (RFC Tunnel speedway) so GPS routes seamlessly through both!
  for (let c = 0; c < AVENUE_XS.length; c++) {
    const x = AVENUE_XS[c]!;
    const yStops: number[] = [...AVENUE_YS];
    if (c === 0 || c === 1) {
      yStops.push(760, 1950);
      yStops.sort((a, b) => a - b);
    }
    for (let i = 0; i < yStops.length - 1; i++) {
      const a = getOrAddNode(x, yStops[i]!);
      const b = getOrAddNode(x, yStops[i + 1]!);
      addUndirectedSegment(a, b);
    }
  }

  // Localhost residential driveway & Transport District RFC Tunnel speedway
  addUndirectedSegment(getOrAddNode(280, 760), getOrAddNode(1420, 760));
  addUndirectedSegment(getOrAddNode(280, 1950), getOrAddNode(1420, 1950));

  cachedNetwork = { nodes, segments, adj };
  return cachedNetwork;
}

function projectPointOnSegment(
  px: number,
  py: number,
  seg: RoadSegment,
): { x: number; y: number; t: number; dist: number } {
  const dx = seg.bx - seg.ax;
  const dy = seg.by - seg.ay;
  const lenSq = dx * dx + dy * dy;
  const rawT = lenSq > 0 ? ((px - seg.ax) * dx + (py - seg.ay) * dy) / lenSq : 0;
  const t = Math.max(0, Math.min(1, rawT));
  const x = seg.ax + dx * t;
  const y = seg.ay + dy * t;
  return { x, y, t, dist: Math.hypot(px - x, py - y) };
}

function isPointInsideBuilding(x: number, y: number, pad = 6): boolean {
  for (const b of RFC_CITY_LAYOUT.buildings) {
    if (Math.abs(x - b.x) < b.w * 0.5 + pad && Math.abs(y - b.y) < b.h * 0.5 + pad) {
      return true;
    }
  }
  // Treat the RFC Tunnel north & south structural side walls as solid obstacles
  // so GPS connectors enter cleanly via the West/East portals, never across the roof!
  const t = RFC_CITY_LAYOUT.tunnel;
  if (Math.abs(x - t.x) < t.w * 0.5 + 4) {
    const northWallY = t.y - t.h * 0.5;
    const southWallY = t.y + t.h * 0.5;
    if (Math.abs(y - northWallY) < 16 || Math.abs(y - southWallY) < 16) {
      return true;
    }
  }
  return false;
}

/**
 * Checks whether a straight off-road connector segment crosses water or a solid 3D building.
 * Used to prefer dry, unobstructed road approaches (e.g., Ping Pier from the North, Port 80 Pier from the West).
 */
export function isConnectorClear(ax: number, ay: number, bx: number, by: number): boolean {
  const dist = Math.hypot(bx - ax, by - ay);
  if (dist < 16) return true;
  const steps = Math.max(4, Math.min(18, Math.ceil(dist / 42)));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const sx = ax + (bx - ax) * t;
    const sy = ay + (by - ay) * t;
    if (isPointInWater(sx, sy) || isPointInsideBuilding(sx, sy, 4)) {
      return false;
    }
  }
  return true;
}

function clampWorld(v: number, max: number): number {
  return Math.max(0, Math.min(max, v));
}

function simplifyRoutePoints(raw: readonly NavPoint[]): NavPoint[] {
  if (raw.length <= 2) return [...raw];

  // 1. Drop near-duplicate consecutive vertices (preserving onRoad flag when snapped directly onto a street)
  const deduped: NavPoint[] = [{ ...raw[0]! }];
  for (let i = 1; i < raw.length; i++) {
    const prev = deduped[deduped.length - 1]!;
    const cur = raw[i]!;
    if (Math.hypot(cur.x - prev.x, cur.y - prev.y) < 8) {
      prev.onRoad = prev.onRoad || cur.onRoad;
      if (i === raw.length - 1) {
        prev.x = cur.x;
        prev.y = cur.y;
      }
    } else {
      deduped.push({ ...cur });
    }
  }

  if (deduped.length <= 2) return deduped;

  // 2. Collapse collinear intermediate road vertices so turn detection finds true intersections
  const out: NavPoint[] = [deduped[0]!];
  for (let i = 1; i < deduped.length - 1; i++) {
    const prev = out[out.length - 1]!;
    const cur = deduped[i]!;
    const next = deduped[i + 1]!;

    const v1x = cur.x - prev.x;
    const v1y = cur.y - prev.y;
    const v2x = next.x - cur.x;
    const v2y = next.y - cur.y;
    const l1 = Math.hypot(v1x, v1y);
    const l2 = Math.hypot(v2x, v2y);

    if (l1 < 1 || l2 < 1) continue;

    const dot = (v1x * v2x + v1y * v2y) / (l1 * l2);
    const sameRoadKind = prev.onRoad === cur.onRoad && cur.onRoad === next.onRoad;
    if (sameRoadKind && dot > 0.985) {
      continue;
    }
    out.push(cur);
  }
  out.push(deduped[deduped.length - 1]!);
  return out;
}

function computeTurnGuidance(
  points: readonly NavPoint[],
  totalDistanceMeters: number,
  playerAngle?: number,
): { nextTurn: TurnInstruction; distanceToTurnMeters: number; instructionText: string } {
  if (totalDistanceMeters <= 32 || points.length < 2) {
    return {
      nextTurn: 'arrive',
      distanceToTurnMeters: totalDistanceMeters,
      instructionText: `★ ARRIVING (${totalDistanceMeters}m)`,
    };
  }

  const p0 = points[0]!;
  const p1 = points[1]!;
  const firstDx = p1.x - p0.x;
  const firstDy = p1.y - p0.y;
  const firstLen = Math.hypot(firstDx, firstDy);

  // Check if player is currently heading sharply opposite to the initial GPS leg
  if (playerAngle !== undefined && firstLen > 75) {
    const fwdX = Math.cos(playerAngle);
    const fwdY = Math.sin(playerAngle);
    const align = (fwdX * firstDx + fwdY * firstDy) / firstLen;
    if (align < -0.62) {
      return {
        nextTurn: 'uturn',
        distanceToTurnMeters: Math.round(firstLen / PIXELS_PER_METER),
        instructionText: `↺ U-TURN · ROUTE ${totalDistanceMeters}m`,
      };
    }
  }

  // Find the first genuine corner (direction change > ~28 degrees) along the route
  let accumPx = 0;
  for (let i = 0; i < points.length - 2; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const c = points[i + 2]!;
    const v1x = b.x - a.x;
    const v1y = b.y - a.y;
    const v2x = c.x - b.x;
    const v2y = c.y - b.y;
    const l1 = Math.hypot(v1x, v1y);
    const l2 = Math.hypot(v2x, v2y);
    accumPx += l1;
    if (l1 < 8 || l2 < 8) continue;

    const dot = (v1x * v2x + v1y * v2y) / (l1 * l2);
    if (dot < 0.88) {
      // Screen coords (+X East, +Y South): cross > 0 is driver RIGHT turn, cross < 0 is LEFT turn
      const cross = v1x * v2y - v1y * v2x;
      const distTurnM = Math.max(5, Math.round(accumPx / PIXELS_PER_METER));
      if (cross >= 0) {
        return {
          nextTurn: 'right',
          distanceToTurnMeters: distTurnM,
          instructionText: `↱ RIGHT ${distTurnM}m · ${totalDistanceMeters}m`,
        };
      }
      return {
        nextTurn: 'left',
        distanceToTurnMeters: distTurnM,
        instructionText: `↰ LEFT ${distTurnM}m · ${totalDistanceMeters}m`,
      };
    }
  }

  return {
    nextTurn: 'straight',
    distanceToTurnMeters: totalDistanceMeters,
    instructionText: `↑ STRAIGHT · ${totalDistanceMeters}m`,
  };
}

/**
 * Computes the shortest drivable GPS road path from (startX, startY) to (goalX, goalY)
 * across RFC City's road network using Dijkstra's algorithm with obstacle-aware road entry/exit.
 */
export function computeRoadRoute(
  startX: number,
  startY: number,
  goalX: number,
  goalY: number,
  playerAngle?: number,
  avoidRects: readonly { x: number; y: number; w: number; h: number }[] = [],
): NavRoute {
  const sx = clampWorld(startX, GAME_CONFIG.WORLD_WIDTH);
  const sy = clampWorld(startY, GAME_CONFIG.WORLD_HEIGHT);
  const gx = clampWorld(goalX, GAME_CONFIG.WORLD_WIDTH);
  const gy = clampWorld(goalY, GAME_CONFIG.WORLD_HEIGHT);

  const directDist = Math.hypot(gx - sx, gy - sy);
  if (directDist < 24) {
    return {
      points: [
        { x: sx, y: sy, onRoad: false },
        { x: gx, y: gy, onRoad: false },
      ],
      totalDistanceMeters: Math.round(directDist / PIXELS_PER_METER),
      nextTurn: 'arrive',
      distanceToTurnMeters: Math.round(directDist / PIXELS_PER_METER),
      instructionText: `★ ARRIVING (${Math.round(directDist / PIXELS_PER_METER)}m)`,
    };
  }

  const base = buildBaseRoadNetwork();
  const nodes: GraphNode[] = [...base.nodes];
  const adj: AdjEdge[][] = base.adj.map((list) => [...list]);

  const addTempNode = (x: number, y: number, onRoad: boolean): number => {
    const idx = nodes.length;
    nodes.push({ x, y, onRoad });
    adj.push([]);
    return idx;
  };

  const addEdge = (u: number, v: number, cost: number) => {
    adj[u]!.push({ to: v, cost });
    adj[v]!.push({ to: u, cost });
  };

  const startIdx = addTempNode(sx, sy, false);
  const goalIdx = addTempNode(gx, gy, false);

  // If already in the same courtyard / road block with unobstructed line-of-sight, allow direct approach
  if (directDist <= 480 && isConnectorClear(sx, sy, gx, gy)) {
    addEdge(startIdx, goalIdx, directDist);
  }

  // Attach start & goal to their nearest candidate road segments (penalizing water/building crossings)
  const startProjs = new Map<string, { nodeIdx: number; x: number; y: number }>();

  const attachToRoads = (
    anchorIdx: number,
    ax: number,
    ay: number,
    recordMap?: Map<string, { nodeIdx: number; x: number; y: number }>,
    sharedMap?: Map<string, { nodeIdx: number; x: number; y: number }>,
  ) => {
    const scored = base.segments
      .map((seg) => {
        const proj = projectPointOnSegment(ax, ay, seg);
        const onThisRoad = proj.dist <= 45;
        const clear = onThisRoad || isConnectorClear(ax, ay, proj.x, proj.y);
        const penalty = clear ? 0 : BLOCKED_CONNECTOR_PENALTY;
        const connectorCost = onThisRoad
          ? proj.dist
          : proj.dist * OFFROAD_COST_MULTIPLIER + penalty;
        return { seg, proj, onThisRoad, cost: connectorCost };
      })
      .sort((a, b) => a.cost - b.cost);

    // If the point is already on a road, only connect to segments within 55px (no bogus cross-block leaps!)
    const onRoadAnchor = scored[0]?.onThisRoad ?? false;
    const candidates = onRoadAnchor
      ? scored.filter((c) => c.proj.dist <= 55).slice(0, 4)
      : scored.slice(0, 8);

    for (const c of candidates) {
      const { seg, proj, cost } = c;
      const projIdx = addTempNode(proj.x, proj.y, true);
      addEdge(anchorIdx, projIdx, cost);

      const dA = Math.hypot(proj.x - seg.ax, proj.y - seg.ay);
      const dB = Math.hypot(proj.x - seg.bx, proj.y - seg.by);
      addEdge(projIdx, seg.aIdx, dA);
      addEdge(projIdx, seg.bIdx, dB);

      if (recordMap) {
        recordMap.set(seg.id, { nodeIdx: projIdx, x: proj.x, y: proj.y });
      }
      if (sharedMap) {
        const other = sharedMap.get(seg.id);
        if (other) {
          addEdge(projIdx, other.nodeIdx, Math.hypot(proj.x - other.x, proj.y - other.y));
        }
      }
    }
  };

  attachToRoads(startIdx, sx, sy, startProjs);
  attachToRoads(goalIdx, gx, gy, undefined, startProjs);

  // Dijkstra's algorithm on the small (~40 node) graph with gentle heading-alignment preference at start
  const n = nodes.length;
  const dist = new Float64Array(n);
  dist.fill(Infinity);
  const prev = new Int32Array(n);
  prev.fill(-1);
  const visited = new Uint8Array(n);

  dist[startIdx] = 0;

  for (let iter = 0; iter < n; iter++) {
    let u = -1;
    let bestD = Infinity;
    for (let i = 0; i < n; i++) {
      if (!visited[i] && dist[i]! < bestD) {
        bestD = dist[i]!;
        u = i;
      }
    }
    if (u === -1 || u === goalIdx) break;
    visited[u] = 1;

    const uNode = nodes[u]!;
    const nearStart = playerAngle !== undefined && Math.hypot(uNode.x - sx, uNode.y - sy) < 28;

    for (const edge of adj[u]!) {
      if (visited[edge.to]) continue;
      let turnTieBreaker = 0;
      if (nearStart) {
        const vNode = nodes[edge.to]!;
        const dx = vNode.x - uNode.x;
        const dy = vNode.y - uNode.y;
        const len = Math.hypot(dx, dy);
        if (len >= 12) {
          const dot = (Math.cos(playerAngle!) * dx + Math.sin(playerAngle!) * dy) / len;
          if (dot < -0.5) turnTieBreaker = 90;
          else if (dot < 0.5) turnTieBreaker = 45;
        }
      }
      // Roads that cross a blocked area (e.g. a 451 legal block) are strongly avoided
      const blockedPenalty =
        avoidRects.length > 0 && segmentCrossesRects(uNode, nodes[edge.to]!, avoidRects)
          ? BLOCKED_ZONE_PENALTY
          : 0;
      const alt = bestD + edge.cost + turnTieBreaker + blockedPenalty;
      if (alt < dist[edge.to]!) {
        dist[edge.to] = alt;
        prev[edge.to] = u;
      }
    }
  }

  // Reconstruct path
  const rawPoints: NavPoint[] = [];
  if (prev[goalIdx] !== -1) {
    let cur = goalIdx;
    while (cur !== -1) {
      const nd = nodes[cur]!;
      rawPoints.push({ x: nd.x, y: nd.y, onRoad: nd.onRoad });
      cur = prev[cur]!;
    }
    rawPoints.reverse();
  } else {
    rawPoints.push({ x: sx, y: sy, onRoad: false }, { x: gx, y: gy, onRoad: false });
  }

  const points = simplifyRoutePoints(rawPoints);

  let totalPx = 0;
  for (let i = 0; i < points.length - 1; i++) {
    totalPx += Math.hypot(points[i + 1]!.x - points[i]!.x, points[i + 1]!.y - points[i]!.y);
  }
  const totalDistanceMeters = Math.max(1, Math.round(totalPx / PIXELS_PER_METER));
  const guidance = computeTurnGuidance(points, totalDistanceMeters, playerAngle);

  return {
    points,
    totalDistanceMeters,
    ...guidance,
  };
}
