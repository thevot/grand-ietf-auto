import Phaser from 'phaser';
import {
  DEFAULT_CAMERA_Z,
  FLOOR_HEIGHT_UNITS,
  getVisibleWalls,
  projectPoint3D,
  sortBuildingsBackToFront,
  type Point2D,
  type WallSide,
} from './BuildingProjection';
import type { BuildingSpec, FacadeStyle } from './CityMap';
import { COLLISION_CAT } from './entities/PlayerEntity';

interface FacadePalette {
  wallBase: number;
  wallTrim: number;
  pillar: number;
  windowFrame: number;
  windowGlass: number;
  windowHighlight: number;
  windowLit: number;
  shutter: number;
  roofBase: number;
  roofParapet: number;
}

const FACADE_PALETTES: Record<FacadeStyle, FacadePalette> = {
  ochre_brick: {
    wallBase: 0x9b7430,
    wallTrim: 0xc99c47,
    pillar: 0x73521e,
    windowFrame: 0x26292e,
    windowGlass: 0x4b87a8,
    windowHighlight: 0x9de0f5,
    windowLit: 0xf4cf72,
    shutter: 0x626b75,
    roofBase: 0x454a52,
    roofParapet: 0x806a45,
  },
  terracotta: {
    wallBase: 0x8f4c3d,
    wallTrim: 0xc9a882,
    pillar: 0x693429,
    windowFrame: 0x22262c,
    windowGlass: 0x4d7e9e,
    windowHighlight: 0x9bd7eb,
    windowLit: 0xf7d07a,
    shutter: 0x5c646d,
    roofBase: 0x464449,
    roofParapet: 0x7d4c41,
  },
  steel_glass: {
    wallBase: 0x3b536b,
    wallTrim: 0x7093b0,
    pillar: 0x293b4d,
    windowFrame: 0x16222e,
    windowGlass: 0x4da3c4,
    windowHighlight: 0xb0f0ff,
    windowLit: 0xffe494,
    shutter: 0x4b5d6e,
    roofBase: 0x34424f,
    roofParapet: 0x5a7691,
  },
  residential: {
    wallBase: 0x8e8368,
    wallTrim: 0xbcb092,
    pillar: 0x6b614b,
    windowFrame: 0x292d33,
    windowGlass: 0x578ea6,
    windowHighlight: 0xa6e1f2,
    windowLit: 0xfae08c,
    shutter: 0x5c5347,
    roofBase: 0x4f5259,
    roofParapet: 0x7c725a,
  },
  industrial: {
    wallBase: 0x57616b,
    wallTrim: 0x85929e,
    pillar: 0x3d454d,
    windowFrame: 0x1c2126,
    windowGlass: 0x51788a,
    windowHighlight: 0x8ac9db,
    windowLit: 0xf2c96b,
    shutter: 0x7b8590,
    roofBase: 0x383f47,
    roofParapet: 0x626c75,
  },
  neon_downtown: {
    wallBase: 0x2b2d47,
    wallTrim: 0xe05a9a,
    pillar: 0x1d1e33,
    windowFrame: 0x121324,
    windowGlass: 0x45b8d9,
    windowHighlight: 0x9cf7ff,
    windowLit: 0xff85c0,
    shutter: 0x434669,
    roofBase: 0x222438,
    roofParapet: 0x57d6e6,
  },
  coastal_white: {
    wallBase: 0xd8d2c1,
    wallTrim: 0xf4eee3,
    pillar: 0xb5ae9b,
    windowFrame: 0x293d4a,
    windowGlass: 0x47acc7,
    windowHighlight: 0xb8f3ff,
    windowLit: 0xffe494,
    shutter: 0x3b8ea5,
    roofBase: 0x8f5646,
    roofParapet: 0xe6decb,
  },
};

function shadeColor(hex: number, delta: number): number {
  const clamp = (v: number) => Math.max(0, Math.min(255, v));
  const r = clamp(((hex >> 16) & 0xff) + delta);
  const g = clamp(((hex >> 8) & 0xff) + delta);
  const b = clamp((hex & 0xff) + delta);
  return (r << 16) | (g << 8) | b;
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

interface BuildingSignGroup {
  spec: BuildingSpec;
  seed: number;
  sign: Phaser.GameObjects.Text;
  subSign?: Phaser.GameObjects.Text;
}

const DNS_SCRAMBLE_LABELS = [
  'NXDOMAIN',
  '404 DINER?',
  '301 MOVED →',
  'SERVFAIL',
  '127.0.0.1?',
  'WRONG.LOCAL',
  'CACHE MISS',
] as const;

export class Building3DRenderer {
  private readonly shadowGraphics: Phaser.GameObjects.Graphics;
  private readonly prismGraphics: Phaser.GameObjects.Graphics;
  private readonly entries: BuildingSignGroup[] = [];
  private dnsScrambled = false;

  constructor(scene: Phaser.Scene, buildings: readonly BuildingSpec[]) {
    // Cast shadows sit directly over sidewalks/streets, below cars and pedestrians
    this.shadowGraphics = scene.add.graphics().setDepth(8);
    // 3D extruded walls & roofs rise above cars, pedestrians, and trees
    this.prismGraphics = scene.add.graphics().setDepth(60);

    for (const spec of buildings) {
      // Solid ground footprint collision body (anchored at z = 0, friction: 0 so cars glide smoothly!)
      scene.matter.add.rectangle(spec.x, spec.y, spec.w, spec.h, {
        isStatic: true,
        friction: 0,
        frictionStatic: 0,
        restitution: 0.25,
        label: `building:${spec.id}`,
        collisionFilter: {
          category: COLLISION_CAT.WALL,
          mask: COLLISION_CAT.WALL | COLLISION_CAT.VEHICLE | COLLISION_CAT.PROP | COLLISION_CAT.PLAYER,
        },
      });

      const sign = scene.add
        .text(spec.x, spec.y, spec.label, {
          fontFamily: 'Cascadia Mono, Consolas, monospace',
          fontSize: '14px',
          fontStyle: 'bold',
          color: '#f4eee3',
          stroke: '#10161d',
          strokeThickness: 3,
        })
        .setOrigin(0.5)
        .setDepth(62);

      const subSign = spec.sublabel
        ? scene.add
            .text(spec.x, spec.y + 14, spec.sublabel, {
              fontFamily: 'Cascadia Mono, Consolas, monospace',
              fontSize: '10px',
              fontStyle: 'bold',
              color: '#f4d35e',
              stroke: '#10161d',
              strokeThickness: 2,
            })
            .setOrigin(0.5)
            .setDepth(62)
        : undefined;

      this.entries.push({
        spec,
        seed: hashSeed(spec.id),
        sign,
        subSign,
      });
    }
  }

  setDnsScrambled(scrambled: boolean): void {
    if (this.dnsScrambled === scrambled) return;
    this.dnsScrambled = scrambled;
    this.entries.forEach((entry, idx) => {
      if (scrambled) {
        entry.sign.setText(DNS_SCRAMBLE_LABELS[(idx + entry.seed) % DNS_SCRAMBLE_LABELS.length]!);
        entry.sign.setColor('#ef6363');
      } else {
        entry.sign.setText(entry.spec.label);
        entry.sign.setColor('#f4eee3');
      }
    });
  }

  render(camera: Phaser.Cameras.Scene2D.Camera, reducedMotion: boolean): void {
    this.shadowGraphics.clear();
    this.prismGraphics.clear();

    const view = camera.worldView;
    const camX = view.centerX;
    const camY = view.centerY;
    const margin = 220;

    // 1. Frustum cull visible buildings (only ~3-6 buildings are visible at once)
    const visible: BuildingSignGroup[] = [];
    for (const entry of this.entries) {
      const b = entry.spec;
      const inView =
        b.x + b.w * 0.5 >= view.left - margin &&
        b.x - b.w * 0.5 <= view.right + margin &&
        b.y + b.h * 0.5 >= view.top - margin &&
        b.y - b.h * 0.5 <= view.bottom + margin;

      if (inView) {
        visible.push(entry);
        entry.sign.setVisible(true);
        entry.subSign?.setVisible(true);
      } else {
        entry.sign.setVisible(false);
        entry.subSign?.setVisible(false);
      }
    }

    // 2. Painter's algorithm: sort visible buildings farthest -> nearest from camera
    const sorted = sortBuildingsBackToFront(
      visible.map((e) => ({ ...e.spec, _entry: e })),
      camX,
      camY,
    );

    const floorUnit = reducedMotion ? FLOOR_HEIGHT_UNITS * 0.58 : FLOOR_HEIGHT_UNITS;

    for (const item of sorted) {
      this.drawBuilding(item._entry, camX, camY, floorUnit);
    }
  }

  private drawBuilding(
    entry: BuildingSignGroup,
    camX: number,
    camY: number,
    floorUnit: number,
  ): void {
    const b = entry.spec;
    const palette = FACADE_PALETTES[b.facadeStyle];
    const left = b.x - b.w * 0.5;
    const right = b.x + b.w * 0.5;
    const top = b.y - b.h * 0.5;
    const bottom = b.y + b.h * 0.5;
    const totalHeight = b.floors * floorUnit;

    // --- A. Cast Ground Shadow (SE sun direction, GTA 1 look!) ---
    const shOff = Math.min(64, b.floors * 11 + 8);
    this.shadowGraphics.fillStyle(0x090d12, 0.34);
    this.shadowGraphics.fillRect(left + shOff, top + shOff, b.w, b.h);
    // Connect shadow corners smoothly to building base
    this.fillQuad(
      this.shadowGraphics,
      { x: right, y: top },
      { x: right + shOff, y: top + shOff },
      { x: right + shOff, y: bottom + shOff },
      { x: right, y: bottom },
    );
    this.fillQuad(
      this.shadowGraphics,
      { x: left, y: bottom },
      { x: right, y: bottom },
      { x: right + shOff, y: bottom + shOff },
      { x: left + shOff, y: bottom + shOff },
    );

    // --- B. Visible Side Walls (backface-culled, at most 2 walls!) ---
    const visibleWalls = getVisibleWalls(left, right, top, bottom, camX, camY);
    for (const side of visibleWalls) {
      this.drawWallFacade(
        side,
        left,
        right,
        top,
        bottom,
        b.floors,
        floorUnit,
        palette,
        entry.seed,
        camX,
        camY,
      );
    }

    // --- C. Projected 3D Rooftop + Parapet + Roof Details ---
    const rTL = projectPoint3D(left, top, totalHeight, camX, camY, DEFAULT_CAMERA_Z);
    const rTR = projectPoint3D(right, top, totalHeight, camX, camY, DEFAULT_CAMERA_Z);
    const rBR = projectPoint3D(right, bottom, totalHeight, camX, camY, DEFAULT_CAMERA_Z);
    const rBL = projectPoint3D(left, bottom, totalHeight, camX, camY, DEFAULT_CAMERA_Z);

    // Outer parapet wall border
    this.prismGraphics.fillStyle(palette.roofParapet, 1);
    this.fillQuad(this.prismGraphics, rTL, rTR, rBR, rBL);

    // Crisp outer rooftop edge outline
    this.prismGraphics.lineStyle(2, shadeColor(palette.wallTrim, 18), 0.9);
    this.strokeQuad(this.prismGraphics, rTL, rTR, rBR, rBL);

    // Recessed inner roof gravel deck
    const inset = 11;
    const iTL = projectPoint3D(left + inset, top + inset, totalHeight, camX, camY, DEFAULT_CAMERA_Z);
    const iTR = projectPoint3D(right - inset, top + inset, totalHeight, camX, camY, DEFAULT_CAMERA_Z);
    const iBR = projectPoint3D(right - inset, bottom - inset, totalHeight, camX, camY, DEFAULT_CAMERA_Z);
    const iBL = projectPoint3D(left + inset, bottom - inset, totalHeight, camX, camY, DEFAULT_CAMERA_Z);

    this.prismGraphics.fillStyle(palette.roofBase, 1);
    this.fillQuad(this.prismGraphics, iTL, iTR, iBR, iBL);
    this.prismGraphics.lineStyle(1.5, 0x161c22, 0.7);
    this.strokeQuad(this.prismGraphics, iTL, iTR, iBR, iBL);

    // Rooftop details (HVAC units / skylight / stairwell box)
    this.drawRoofDetails(b, entry.seed, totalHeight, camX, camY);

    // Position roof sign cleanly on the projected rooftop center
    const roofCenter = projectPoint3D(b.x, b.y, totalHeight, camX, camY, DEFAULT_CAMERA_Z);
    const roofScale = DEFAULT_CAMERA_Z / (DEFAULT_CAMERA_Z - Math.min(totalHeight, DEFAULT_CAMERA_Z * 0.44));
    const signScale = Phaser.Math.Clamp(roofScale * 0.92, 0.95, 1.28);

    entry.sign.setPosition(roofCenter.x, entry.subSign ? roofCenter.y - 8 : roofCenter.y);
    entry.sign.setScale(signScale);
    if (entry.subSign) {
      entry.subSign.setPosition(roofCenter.x, roofCenter.y + 11 * signScale);
      entry.subSign.setScale(signScale);
    }
  }

  private drawWallFacade(
    side: WallSide,
    left: number,
    right: number,
    top: number,
    bottom: number,
    floors: number,
    floorUnit: number,
    palette: FacadePalette,
    seed: number,
    camX: number,
    camY: number,
  ): void {
    // Wall endpoints at ground z = 0
    let ax = left;
    let ay = bottom;
    let bx = right;
    let by = bottom;
    let shadeDelta = 0;

    if (side === 'south') {
      ax = left;
      ay = bottom;
      bx = right;
      by = bottom;
      shadeDelta = -14;
    } else if (side === 'north') {
      ax = right;
      ay = top;
      bx = left;
      by = top;
      shadeDelta = 10;
    } else if (side === 'east') {
      ax = right;
      ay = top;
      bx = right;
      by = bottom;
      shadeDelta = -26;
    } else {
      // west
      ax = left;
      ay = bottom;
      bx = left;
      by = top;
      shadeDelta = 6;
    }

    const wallLength = Math.hypot(bx - ax, by - ay);
    const totalH = floors * floorUnit;

    const proj = (u: number, z: number): Point2D =>
      projectPoint3D(ax + (bx - ax) * u, ay + (by - ay) * u, z, camX, camY, DEFAULT_CAMERA_Z);

    // 1. Full wall base quad
    const g = this.prismGraphics;
    const baseWallColor = shadeColor(palette.wallBase, shadeDelta);
    const trimColor = shadeColor(palette.wallTrim, shadeDelta);
    const pillarColor = shadeColor(palette.pillar, shadeDelta);

    g.fillStyle(baseWallColor, 1);
    this.fillQuad(g, proj(0, 0), proj(1, 0), proj(1, totalH), proj(0, totalH));

    // 2. Ground-floor dark architectural plinth
    g.fillStyle(shadeColor(palette.pillar, shadeDelta - 10), 1);
    this.fillQuad(g, proj(0, 0), proj(1, 0), proj(1, floorUnit * 0.2), proj(0, floorUnit * 0.2));

    // 3. Number of window bays along this wall
    const bays = Math.max(2, Math.floor(wallLength / 48));
    const baySpan = 1 / bays;

    // Vertical masonry pilasters between bays (classic GTA 1 brick ribs!)
    g.fillStyle(pillarColor, 0.85);
    for (let i = 0; i <= bays; i++) {
      const uCenter = i * baySpan;
      const halfPil = Math.min(0.025, 4.5 / wallLength);
      const u0 = Math.max(0, uCenter - halfPil);
      const u1 = Math.min(1, uCenter + halfPil);
      this.fillQuad(g, proj(u0, 0), proj(u1, 0), proj(u1, totalH), proj(u0, totalH));
    }

    // 4. Floor-by-floor windows, cornices, and ground-floor shutters/doors
    for (let f = 0; f < floors; f++) {
      const zBot = f * floorUnit;
      const zTop = (f + 1) * floorUnit;

      // Horizontal floor cornice ledge
      g.fillStyle(trimColor, 0.92);
      this.fillQuad(
        g,
        proj(0, zTop - floorUnit * 0.12),
        proj(1, zTop - floorUnit * 0.12),
        proj(1, zTop),
        proj(0, zTop),
      );

      for (let bIdx = 0; bIdx < bays; bIdx++) {
        const u0 = bIdx * baySpan + baySpan * 0.16;
        const u1 = (bIdx + 1) * baySpan - baySpan * 0.16;

        if (f === 0) {
          // Ground floor: metal rolling shutters & recessed shopfront doors (GTA 1 Screenshot 2!)
          const isDoor = bIdx === Math.floor(bays / 2);
          const zW0 = zBot + floorUnit * 0.08;
          const zW1 = zBot + floorUnit * 0.78;
          g.fillStyle(palette.windowFrame, 1);
          this.fillQuad(g, proj(u0, zW0), proj(u1, zW0), proj(u1, zW1), proj(u0, zW1));

          const innerColor = isDoor
            ? shadeColor(palette.windowGlass, shadeDelta - 14)
            : shadeColor(palette.shutter, shadeDelta);
          const iu0 = u0 + baySpan * 0.05;
          const iu1 = u1 - baySpan * 0.05;
          g.fillStyle(innerColor, 1);
          this.fillQuad(
            g,
            proj(iu0, zW0 + floorUnit * 0.05),
            proj(iu1, zW0 + floorUnit * 0.05),
            proj(iu1, zW1 - floorUnit * 0.06),
            proj(iu0, zW1 - floorUnit * 0.06),
          );
        } else {
          // Upper stories: recessed dark window frame + reflective blue glass + highlight sheen
          const zW0 = zBot + floorUnit * 0.18;
          const zW1 = zBot + floorUnit * 0.78;

          // Recessed frame
          g.fillStyle(palette.windowFrame, 1);
          this.fillQuad(g, proj(u0, zW0), proj(u1, zW0), proj(u1, zW1), proj(u0, zW1));

          // Glass pane (deterministic warm lit interior ~20% of windows)
          const litHash = (seed + f * 31 + bIdx * 17 + side.charCodeAt(0)) % 11;
          const glassBase = litHash === 0 || litHash === 7 ? palette.windowLit : palette.windowGlass;
          const gu0 = u0 + baySpan * 0.06;
          const gu1 = u1 - baySpan * 0.06;
          const gz0 = zW0 + floorUnit * 0.08;
          const gz1 = zW1 - floorUnit * 0.08;

          g.fillStyle(shadeColor(glassBase, Math.floor(shadeDelta * 0.5)), 1);
          this.fillQuad(g, proj(gu0, gz0), proj(gu1, gz0), proj(gu1, gz1), proj(gu0, gz1));

          // Bright upper glass reflection sheen (GTA 1 signature window glint!)
          g.fillStyle(palette.windowHighlight, 0.55);
          this.fillQuad(
            g,
            proj(gu0, gz0 + (gz1 - gz0) * 0.55),
            proj(gu1, gz0 + (gz1 - gz0) * 0.55),
            proj(gu1, gz1),
            proj(gu0, gz1),
          );

          // Pale windowsill
          g.fillStyle(trimColor, 0.9);
          this.fillQuad(
            g,
            proj(u0 - baySpan * 0.02, zW0 - floorUnit * 0.06),
            proj(u1 + baySpan * 0.02, zW0 - floorUnit * 0.06),
            proj(u1 + baySpan * 0.02, zW0 + floorUnit * 0.03),
            proj(u0 - baySpan * 0.02, zW0 + floorUnit * 0.03),
          );
        }
      }
    }

    // Crisp wall corner border
    g.lineStyle(1.5, 0x11161c, 0.85);
    this.strokeQuad(g, proj(0, 0), proj(1, 0), proj(1, totalH), proj(0, totalH));
  }

  private drawRoofDetails(
    b: BuildingSpec,
    seed: number,
    totalHeight: number,
    camX: number,
    camY: number,
  ): void {
    const g = this.prismGraphics;
    const left = b.x - b.w * 0.5 + 22;
    const right = b.x + b.w * 0.5 - 22;
    const top = b.y - b.h * 0.5 + 22;
    const bottom = b.y + b.h * 0.5 - 22;

    if (right - left < 60 || bottom - top < 50) return;

    // HVAC / Mechanical box in one corner of the roof
    const boxW = Math.min(44, (right - left) * 0.22);
    const boxH = Math.min(30, (bottom - top) * 0.25);
    const bx = seed % 2 === 0 ? left + 8 : right - boxW - 8;
    const by = top + 6;
    const hvacZ = totalHeight + 8;

    const pTL = projectPoint3D(bx, by, hvacZ, camX, camY, DEFAULT_CAMERA_Z);
    const pTR = projectPoint3D(bx + boxW, by, hvacZ, camX, camY, DEFAULT_CAMERA_Z);
    const pBR = projectPoint3D(bx + boxW, by + boxH, hvacZ, camX, camY, DEFAULT_CAMERA_Z);
    const pBL = projectPoint3D(bx, by + boxH, hvacZ, camX, camY, DEFAULT_CAMERA_Z);

    g.fillStyle(0x6d7985, 1);
    this.fillQuad(g, pTL, pTR, pBR, pBL);
    g.lineStyle(1, 0x222a33, 0.9);
    this.strokeQuad(g, pTL, pTR, pBR, pBL);

    // Skylight panel in opposite corner for larger buildings
    if (b.w >= 240) {
      const sx = seed % 2 === 0 ? right - boxW - 10 : left + 10;
      const sy = bottom - boxH - 8;
      const sTL = projectPoint3D(sx, sy, totalHeight + 2, camX, camY, DEFAULT_CAMERA_Z);
      const sTR = projectPoint3D(sx + boxW, sy, totalHeight + 2, camX, camY, DEFAULT_CAMERA_Z);
      const sBR = projectPoint3D(sx + boxW, sy + boxH * 0.85, totalHeight + 2, camX, camY, DEFAULT_CAMERA_Z);
      const sBL = projectPoint3D(sx, sy + boxH * 0.85, totalHeight + 2, camX, camY, DEFAULT_CAMERA_Z);

      g.fillStyle(0x529cb8, 0.85);
      this.fillQuad(g, sTL, sTR, sBR, sBL);
      g.lineStyle(1, 0xa8e8f8, 0.8);
      this.strokeQuad(g, sTL, sTR, sBR, sBL);
    }
  }

  private fillQuad(
    g: Phaser.GameObjects.Graphics,
    a: Point2D,
    b: Point2D,
    c: Point2D,
    d: Point2D,
  ): void {
    g.beginPath();
    g.moveTo(a.x, a.y);
    g.lineTo(b.x, b.y);
    g.lineTo(c.x, c.y);
    g.lineTo(d.x, d.y);
    g.closePath();
    g.fillPath();
  }

  private strokeQuad(
    g: Phaser.GameObjects.Graphics,
    a: Point2D,
    b: Point2D,
    c: Point2D,
    d: Point2D,
  ): void {
    g.beginPath();
    g.moveTo(a.x, a.y);
    g.lineTo(b.x, b.y);
    g.lineTo(c.x, c.y);
    g.lineTo(d.x, d.y);
    g.closePath();
    g.strokePath();
  }
}
