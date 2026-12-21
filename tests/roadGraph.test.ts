import { describe, expect, it } from 'vitest';
import { GAME_CONFIG } from '../src/core/Config';
import { findDistrictAt, isPointInWater, RFC_CITY_LAYOUT } from '../src/world/CityMap';
import { RoadGraph } from '../src/world/RoadGraph';

describe('RoadGraph & Open-Ocean Coastal RFC City Layout', () => {
  it('builds a fully connected 4x3 inland road grid (12 nodes, 34 edges) with no dead ends and avoids instant U-turns', () => {
    const graph = new RoadGraph();
    expect(graph.nodes.length).toBe(12);
    expect(graph.edges.length).toBe(34);

    for (const node of graph.nodes) {
      expect(graph.getOutgoingEdges(node.id).length).toBeGreaterThanOrEqual(2);
    }

    for (const edge of graph.edges) {
      const next = graph.pickNextEdge(edge, () => 0);
      expect(next.fromId).toBe(edge.toId);
      expect(next.toId).not.toBe(edge.fromId);
    }
  });

  it('alternates traffic lights safely between NS and EW axes with yellow transition', () => {
    const graph = new RoadGraph();
    expect(graph.getLightColor('NS')).toBe('green');
    expect(graph.getLightColor('EW')).toBe('red');

    graph.stepLights(GAME_CONFIG.TRAFFIC_LIGHT_CYCLE_MS - 500);
    expect(graph.getLightColor('NS')).toBe('yellow');
    expect(graph.getLightColor('EW')).toBe('red');

    graph.stepLights(1000);
    expect(graph.getLightColor('NS')).toBe('red');
    expect(graph.getLightColor('EW')).toBe('green');
  });

  it('maps every expanded RFC City zone and includes waterfront, beach, pier, and industrial biomes', () => {
    expect(findDistrictAt(700, 700).id).toBe('localhost');
    expect(findDistrictAt(2010, 800).id).toBe('dns-square');
    expect(findDistrictAt(3190, 800).id).toBe('downtown');
    expect(findDistrictAt(4350, 800).id).toBe('port-80');
    expect(findDistrictAt(700, 1950).id).toBe('transport');
    expect(findDistrictAt(2010, 1950).id).toBe('packet-park');
    expect(findDistrictAt(3190, 1950).id).toBe('ietf-centre');
    expect(findDistrictAt(700, 3100).id).toBe('bgp-yard');
    expect(findDistrictAt(2010, 3100).id).toBe('loopback-heights');
    expect(findDistrictAt(3200, 3100).id).toBe('syn-ack-beach');

    expect(RFC_CITY_LAYOUT.buildings.length).toBeGreaterThanOrEqual(30);
    expect(RFC_CITY_LAYOUT.waterAreas.length).toBeGreaterThanOrEqual(4);
    expect(RFC_CITY_LAYOUT.sandAreas.length).toBeGreaterThanOrEqual(2);
    expect(RFC_CITY_LAYOUT.pierAreas.length).toBeGreaterThanOrEqual(6);
  });

  it('accurately detects continuous East & South open ocean while keeping wooden piers and park bridges dry', () => {
    // Open ocean along East horizon & entire South horizon + Packet Park pond corner
    expect(isPointInWater(4600, 900)).toBe(true);
    expect(isPointInWater(5050, 120)).toBe(true);
    expect(isPointInWater(5050, 3800)).toBe(true);
    expect(isPointInWater(400, 3700)).toBe(true);
    expect(isPointInWater(1800, 3700)).toBe(true);
    expect(isPointInWater(1880, 1840)).toBe(true);
    // Wooden piers (Port 80, BGP Cargo, Loopback Jetty, Ping Pier) & Packet Park bridge stay dry!
    expect(isPointInWater(4520, 580)).toBe(false);
    expect(isPointInWater(660, 3580)).toBe(false);
    expect(isPointInWater(2010, 3600)).toBe(false);
    expect(isPointInWater(3195, 3400)).toBe(false);
    expect(isPointInWater(2010, 1950)).toBe(false);
    // Dry land at Localhost Home
    expect(isPointInWater(700, 760)).toBe(false);
  });
});
