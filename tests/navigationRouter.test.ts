import { describe, expect, it } from 'vitest';
import { isPointInWater } from '../src/world/CityMap';
import { computeRoadRoute, isConnectorClear } from '../src/world/NavigationRouter';

describe('NavigationRouter GPS Engine', () => {
  it('routes along a straight arterial avenue without detours', () => {
    const route = computeRoadRoute(280, 1340, 2600, 1340, 0);
    expect(route.points.length).toBe(2);
    expect(route.points[0]?.onRoad).toBe(true);
    expect(route.points[1]?.onRoad).toBe(true);
    expect(route.nextTurn).toBe('straight');
    expect(route.totalDistanceMeters).toBe(Math.round((2600 - 280) / 24));
  });

  it('detects right and left turns accurately from road geometry', () => {
    // Heading East along y=1340, then turning South along x=2600 => RIGHT turn
    const rightRoute = computeRoadRoute(1420, 1340, 2600, 2560, 0);
    expect(rightRoute.nextTurn).toBe('right');
    expect(rightRoute.instructionText).toContain('RIGHT');

    // Heading East along y=1340, then turning North along x=2600 => LEFT turn
    const leftRoute = computeRoadRoute(1420, 1340, 2600, 280, 0);
    expect(leftRoute.nextTurn).toBe('left');
    expect(leftRoute.instructionText).toContain('LEFT');
  });

  it('triggers U-TURN when player faces opposite to the required street direction', () => {
    // Player is at (1420, 1340) facing West (Math.PI) while destination is East at (3780, 1340)
    const route = computeRoadRoute(1420, 1340, 3780, 1340, Math.PI);
    expect(route.nextTurn).toBe('uturn');
    expect(route.instructionText).toContain('U-TURN');
  });

  it('routes to Ping Pier from the dry North beach instead of crossing southern open ocean', () => {
    // Ping Pier spans y: 3060..3640; y=3800 is open ocean beyond the pier tip!
    expect(isConnectorClear(3195, 3250, 3195, 3800)).toBe(false);
    expect(isConnectorClear(3195, 3250, 3195, 2560)).toBe(true);

    const route = computeRoadRoute(2600, 2560, 3195, 3250, 0);
    // Final road point before Ping Pier must be on y=2560 (North beach road), NOT y=3620!
    const roadSnapBeforePier = route.points[route.points.length - 2]!;
    expect(roadSnapBeforePier.y).toBeCloseTo(2560, 0);
    // Confirm the final off-road leg stays out of open water (wooden pier + beach sand)
    for (let i = 1; i < 8; i++) {
      const t = i / 8;
      const sx = roadSnapBeforePier.x + (3195 - roadSnapBeforePier.x) * t;
      const sy = roadSnapBeforePier.y + (3250 - roadSnapBeforePier.y) * t;
      expect(isPointInWater(sx, sy)).toBe(false);
    }
  });

  it('routes through Localhost driveway and RFC Tunnel naturally', () => {
    // From 127.0.0.1 Home (700, 760) to RFC Tunnel (850, 1950)
    const route = computeRoadRoute(700, 760, 850, 1950, 0);
    expect(route.points.length).toBeGreaterThanOrEqual(3);
    expect(route.totalDistanceMeters).toBeGreaterThan(50);
    // Last point sits inside RFC Tunnel speedway (onRoad = true)
    expect(route.points[route.points.length - 1]?.onRoad).toBe(true);
  });

  it('returns direct arrival guidance when already very close to destination', () => {
    const route = computeRoadRoute(2890, 640, 2900, 640, 0);
    expect(route.nextTurn).toBe('arrive');
    expect(route.instructionText).toContain('ARRIVING');
  });
});
