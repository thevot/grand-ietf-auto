import { GAME_CONFIG } from '../core/Config';

export type Axis = 'NS' | 'EW';
export type CardinalDir = 'N' | 'S' | 'E' | 'W';
export type LightColor = 'green' | 'yellow' | 'red';

export interface RoadNode {
  id: string;
  col: number;
  row: number;
  x: number;
  y: number;
  hasTrafficLight: boolean;
}

export interface LaneEdge {
  id: string;
  fromId: string;
  toId: string;
  dir: CardinalDir;
  axis: Axis;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  length: number;
}

export const AVENUE_XS = [280, 1420, 2600, 3780] as const;
export const AVENUE_YS = [280, 1340, 2560] as const;

export class RoadGraph {
  public readonly nodes: readonly RoadNode[];
  public readonly edges: readonly LaneEdge[];
  private readonly nodeMap = new Map<string, RoadNode>();
  private readonly outgoing = new Map<string, LaneEdge[]>();
  private lightClockMs = 0;

  constructor() {
    const nodes: RoadNode[] = [];
    for (let r = 0; r < AVENUE_YS.length; r++) {
      for (let c = 0; c < AVENUE_XS.length; c++) {
        const id = `n_${c}_${r}`;
        const x = AVENUE_XS[c]!;
        const y = AVENUE_YS[r]!;
        // Interior arterial junctions carry working traffic lights
        const hasTrafficLight =
          (c >= 1 && c <= 2 && (r === 1 || r === 2)) || (r === 0 && c === 2) || (r === 1 && c === 3);
        const node: RoadNode = { id, col: c, row: r, x, y, hasTrafficLight };
        nodes.push(node);
        this.nodeMap.set(id, node);
        this.outgoing.set(id, []);
      }
    }

    const edges: LaneEdge[] = [];
    const offset = GAME_CONFIG.LANE_OFFSET;

    const addDirectedEdge = (from: RoadNode, to: RoadNode, dir: CardinalDir) => {
      const axis: Axis = dir === 'N' || dir === 'S' ? 'NS' : 'EW';
      let ox = 0;
      let oy = 0;
      if (dir === 'E') oy = offset;
      else if (dir === 'W') oy = -offset;
      else if (dir === 'S') ox = -offset;
      else if (dir === 'N') ox = offset;

      const startX = from.x + ox;
      const startY = from.y + oy;
      const endX = to.x + ox;
      const endY = to.y + oy;
      const edge: LaneEdge = {
        id: `${from.id}->${to.id}`,
        fromId: from.id,
        toId: to.id,
        dir,
        axis,
        startX,
        startY,
        endX,
        endY,
        length: Math.hypot(endX - startX, endY - startY),
      };
      edges.push(edge);
      this.outgoing.get(from.id)!.push(edge);
    };

    for (const node of nodes) {
      const east = this.nodeMap.get(`n_${node.col + 1}_${node.row}`);
      if (east) {
        addDirectedEdge(node, east, 'E');
        addDirectedEdge(east, node, 'W');
      }
      const south = this.nodeMap.get(`n_${node.col}_${node.row + 1}`);
      if (south) {
        addDirectedEdge(node, south, 'S');
        addDirectedEdge(south, node, 'N');
      }
    }

    this.nodes = nodes;
    this.edges = edges;
  }

  getNode(id: string): RoadNode | undefined {
    return this.nodeMap.get(id);
  }

  getOutgoingEdges(nodeId: string): readonly LaneEdge[] {
    return this.outgoing.get(nodeId) ?? [];
  }

  pickNextEdge(currentEdge: LaneEdge, rng: () => number = Math.random): LaneEdge {
    const candidates = this.getOutgoingEdges(currentEdge.toId);
    if (candidates.length === 0) return currentEdge;
    const nonUTurn = candidates.filter((e) => e.toId !== currentEdge.fromId);
    const pool = nonUTurn.length > 0 ? nonUTurn : candidates;
    const idx = Math.floor(rng() * pool.length) % pool.length;
    return pool[idx]!;
  }

  stepLights(dtMs: number): void {
    const fullCycle = GAME_CONFIG.TRAFFIC_LIGHT_CYCLE_MS * 2;
    this.lightClockMs = (this.lightClockMs + dtMs) % fullCycle;
  }

  getLightColor(axis: Axis): LightColor {
    const half = GAME_CONFIG.TRAFFIC_LIGHT_CYCLE_MS;
    const yellowWindow = 1100;
    const nsActive = this.lightClockMs < half;
    const timeInPhase = nsActive ? this.lightClockMs : this.lightClockMs - half;
    const isMyAxis = (axis === 'NS' && nsActive) || (axis === 'EW' && !nsActive);

    if (!isMyAxis) return 'red';
    return timeInPhase >= half - yellowWindow ? 'yellow' : 'green';
  }

  getLightClockMs(): number {
    return this.lightClockMs;
  }
}
