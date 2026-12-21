import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CAMERA_Z,
  getVisibleWalls,
  projectPoint3D,
  sortBuildingsBackToFront,
} from '../src/world/BuildingProjection';

describe('BuildingProjection (GTA 1 3D perspective math)', () => {
  it('projects roof vertices radially outward from camera center with height scaling', () => {
    const camX = 500;
    const camY = 500;
    const ground = projectPoint3D(600, 400, 0, camX, camY, DEFAULT_CAMERA_Z);
    expect(ground).toEqual({ x: 600, y: 400 });

    const roof = projectPoint3D(600, 400, 120, camX, camY, DEFAULT_CAMERA_Z);
    // scale = 480 / (480 - 120) = 1.3333...
    expect(roof.x).toBeGreaterThan(630);
    expect(roof.y).toBeLessThan(370);
  });

  it('performs exact backface culling so at most 2 side walls face the camera', () => {
    // Building footprint: x in [100..200], y in [100..200]
    // Camera to the South-East (350, 350) should see South and East walls only
    expect(getVisibleWalls(100, 200, 100, 200, 350, 350).sort()).toEqual(['east', 'south']);

    // Camera directly North (150, 20) should see only the North wall
    expect(getVisibleWalls(100, 200, 100, 200, 150, 20)).toEqual(['north']);

    // Camera directly overhead inside footprint sees 0 side walls (rooftop only)
    expect(getVisibleWalls(100, 200, 100, 200, 150, 150)).toEqual([]);
  });

  it('sorts buildings back-to-front by distance from camera for painter algorithm', () => {
    const near = { id: 'near', x: 520, y: 520, w: 100, h: 100 };
    const mid = { id: 'mid', x: 750, y: 500, w: 100, h: 100 };
    const far = { id: 'far', x: 1100, y: 900, w: 100, h: 100 };

    const sorted = sortBuildingsBackToFront([near, far, mid], 500, 500);
    expect(sorted.map((b) => b.id)).toEqual(['far', 'mid', 'near']);
  });
});
