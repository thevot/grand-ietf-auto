export interface Point2D {
  x: number;
  y: number;
}

export type WallSide = 'north' | 'south' | 'west' | 'east';

export interface BuildingBounds {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  floors: number;
}

export const DEFAULT_CAMERA_Z = 480;
export const FLOOR_HEIGHT_UNITS = 27;

/**
 * True 1-point overhead perspective projection (GTA 1 style).
 * Points at height z > 0 project radially outward from the camera center (camX, camY).
 */
export function projectPoint3D(
  x: number,
  y: number,
  z: number,
  camX: number,
  camY: number,
  cameraZ = DEFAULT_CAMERA_Z,
): Point2D {
  const safeZ = Math.max(0, Math.min(z, cameraZ * 0.44));
  const scale = cameraZ / (cameraZ - safeZ);
  return {
    x: camX + (x - camX) * scale,
    y: camY + (y - camY) * scale,
  };
}

/**
 * Exact backface culling for an axis-aligned rectangular prism viewed from above at (camX, camY).
 * At most 2 side walls can ever face the camera simultaneously.
 */
export function getVisibleWalls(
  left: number,
  right: number,
  top: number,
  bottom: number,
  camX: number,
  camY: number,
): WallSide[] {
  const visible: WallSide[] = [];
  if (bottom < camY) visible.push('south');
  if (top > camY) visible.push('north');
  if (right < camX) visible.push('east');
  if (left > camX) visible.push('west');
  return visible;
}

/**
 * Squared distance from camera center to the nearest point on the building's ground footprint.
 * Used for artifact-free painter's algorithm sorting (farthest buildings drawn first).
 */
export function buildingDistanceSqToCamera(
  b: Pick<BuildingBounds, 'x' | 'y' | 'w' | 'h'>,
  camX: number,
  camY: number,
): number {
  const left = b.x - b.w * 0.5;
  const right = b.x + b.w * 0.5;
  const top = b.y - b.h * 0.5;
  const bottom = b.y + b.h * 0.5;
  const clampedX = Math.max(left, Math.min(camX, right));
  const clampedY = Math.max(top, Math.min(camY, bottom));
  const dx = camX - clampedX;
  const dy = camY - clampedY;
  return dx * dx + dy * dy;
}

export function sortBuildingsBackToFront<T extends Pick<BuildingBounds, 'x' | 'y' | 'w' | 'h'>>(
  buildings: readonly T[],
  camX: number,
  camY: number,
): T[] {
  return [...buildings].sort(
    (a, b) => buildingDistanceSqToCamera(b, camX, camY) - buildingDistanceSqToCamera(a, camX, camY),
  );
}
