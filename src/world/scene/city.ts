import type Phaser from 'phaser';
import { ASSET_KEYS } from '../../assets/AssetManifest';
import { GAME_CONFIG } from '../../core/Config';
import { Building3DRenderer } from '../Building3DRenderer';
import { computeShorelineSegments, isPointInWater, RFC_CITY_LAYOUT } from '../CityMap';
import { COLLISION_CAT } from '../entities/PlayerEntity';
import { AVENUE_XS, AVENUE_YS } from '../RoadGraph';

/**
 * Everything that does not move: ground, water, roads, signs, moored boats, the tunnel and the
 * border roadblocks. Returns what the scene animates afterwards.
 */
export function buildCity(scene: Phaser.Scene): {
  waterTiles: Phaser.GameObjects.TileSprite[];
  buildings: Building3DRenderer;
} {
  const w = GAME_CONFIG.WORLD_WIDTH;
  const h = GAME_CONFIG.WORLD_HEIGHT;
  const rw = GAME_CONFIG.ROAD_WIDTH;

  // 1. Base GTA 1 sandstone sidewalk ground across the entire expanded city
  scene.add.tileSprite(w / 2, h / 2, w, h, ASSET_KEYS.TILE_SIDEWALK).setDepth(0);

  // 2. Varied District Biomes (Suburbs, Civic Plaza, Industrial Yards, Lush Park, Golden Beach, Harbor Water, Wooden Piers)
  // Localhost leafy residential lawns + driveway apron
  scene.add.tileSprite(850, 810, 960, 880, ASSET_KEYS.TILE_GRASS).setDepth(1).setAlpha(0.75);
  scene.add.tileSprite(715, 760, 440, 260, ASSET_KEYS.TILE_ASPHALT).setDepth(2);

  // DNS Square checkerboard civic plaza
  scene.add.tileSprite(2010, 810, 980, 880, ASSET_KEYS.TILE_PLAZA).setDepth(1);

  // Industrial concrete yards (Transport District & BGP Container Yard)
  for (const ind of RFC_CITY_LAYOUT.industrialAreas) {
    scene.add
      .tileSprite(ind.x + ind.w / 2, ind.y + ind.h / 2, ind.w, ind.h, ASSET_KEYS.TILE_INDUSTRIAL)
      .setDepth(1);
  }

  // Golden beach sand (SYN-ACK Beach & Lighthouse Cove)
  for (const sand of RFC_CITY_LAYOUT.sandAreas) {
    scene.add
      .tileSprite(sand.x + sand.w / 2, sand.y + sand.h / 2, sand.w, sand.h, ASSET_KEYS.TILE_SAND)
      .setDepth(1);
  }

  // Shimmering waterfront bay ocean water + crisp seawall/foam edge
  const waterTiles: Phaser.GameObjects.TileSprite[] = [];
  for (const wat of RFC_CITY_LAYOUT.waterAreas) {
    const wt = scene.add
      .tileSprite(wat.x + wat.w / 2, wat.y + wat.h / 2, wat.w, wat.h, ASSET_KEYS.TILE_WATER)
      .setDepth(1);
    // Anchor the wave pattern to world coordinates so adjoining blocks read as one continuous sea
    wt.setTilePosition(wat.x, wat.y);
    waterTiles.push(wt);
  }
  // Foam only where the sea meets land, never along the seam between two blocks of water
  const waterTrim = scene.add.graphics().setDepth(2);
  waterTrim.lineStyle(5, 0x8ef2ff, 0.55);
  for (const s of computeShorelineSegments(RFC_CITY_LAYOUT.waterAreas, { width: w, height: h })) {
    const capX = s.y1 === s.y2 ? 2.5 : 0;
    const capY = s.x1 === s.x2 ? 2.5 : 0;
    waterTrim.lineBetween(s.x1 - capX, s.y1 - capY, s.x2 + capX, s.y2 + capY);
  }

  // Packet Park lush green lawns + central scenic pond + vibrant flowerbeds + paths
  const park = RFC_CITY_LAYOUT.parkArea;
  scene.add
    .tileSprite(park.x + park.w / 2, park.y + park.h / 2, park.w, park.h, ASSET_KEYS.TILE_GRASS)
    .setDepth(1);

  const paths = scene.add.graphics().setDepth(2);
  paths.lineStyle(48, 0x9c9b82, 1);
  paths.lineBetween(park.x, park.y + park.h / 2, park.x + park.w, park.y + park.h / 2);
  paths.lineBetween(park.x + park.w / 2, park.y, park.x + park.w / 2, park.y + park.h);

  // Scenic blue pond in Packet Park
  const pond = RFC_CITY_LAYOUT.pondArea;
  const pondTile = scene.add
    .tileSprite(pond.x + pond.w / 2, pond.y + pond.h / 2, pond.w, pond.h, ASSET_KEYS.TILE_WATER)
    .setDepth(2);
  waterTiles.push(pondTile);
  paths.lineStyle(6, 0x7b858e, 1);
  paths.strokeRect(pond.x, pond.y, pond.w, pond.h);

  // Colorful pixel flowerbeds in Packet Park & IETF Campus quad
  const flowerSpots = [
    [1640, 1740, 0xf72585],
    [2340, 1740, 0xf4d35e],
    [1640, 2160, 0x57d6e6],
    [2260, 2140, 0xff7b54],
    [3010, 1850, 0xf4d35e],
    [3370, 1850, 0x57d6e6],
  ] as const;
  for (const [fx, fy, col] of flowerSpots) {
    paths.fillStyle(0x214a32, 1);
    paths.fillRect(fx - 24, fy - 12, 48, 24);
    paths.fillStyle(col, 0.92);
    for (let i = -18; i <= 18; i += 9) {
      paths.fillRect(fx + i - 2, fy - 6, 4, 4);
      paths.fillRect(fx + i + 2, fy + 2, 4, 4);
    }
  }

  // Wooden boardwalk piers & Packet Park bridges (above water so players & cars cross smoothly!)
  const pierBorder = scene.add.graphics().setDepth(3);
  for (const pier of RFC_CITY_LAYOUT.pierAreas) {
    scene.add
      .tileSprite(pier.x + pier.w / 2, pier.y + pier.h / 2, pier.w, pier.h, ASSET_KEYS.TILE_WOOD_PIER)
      .setDepth(2);
    pierBorder.lineStyle(3, 0x4a331f, 0.9);
    pierBorder.strokeRect(pier.x, pier.y, pier.w, pier.h);
  }

  // Secret residential alley through Localhost East
  paths.lineStyle(54, 0x383e4e, 1);
  paths.lineBetween(820, 760, 1420, 760);

  // 3. Arterial Avenues (stop cleanly at East & South Coastal Highways so roads never cross into open ocean!)
  const halfRw = rw * 0.5;
  const maxRoadX = AVENUE_XS[AVENUE_XS.length - 1]! + halfRw;
  const maxRoadY = AVENUE_YS[AVENUE_YS.length - 1]! + halfRw;

  for (const ax of AVENUE_XS) {
    scene.add.tileSprite(ax, maxRoadY / 2, rw, maxRoadY, ASSET_KEYS.TILE_ASPHALT).setDepth(3);
  }
  for (const ay of AVENUE_YS) {
    scene.add.tileSprite(maxRoadX / 2, ay, maxRoadX, rw, ASSET_KEYS.TILE_ASPHALT).setDepth(3);
  }

  const roadMarks = scene.add.graphics().setDepth(4);
  roadMarks.lineStyle(3, 0xd8dde6, 0.72);
  for (const ax of AVENUE_XS) {
    let segStart = 0;
    for (const ay of AVENUE_YS) {
      const segEnd = ay - halfRw;
      if (segEnd > segStart) {
        roadMarks.lineBetween(ax - halfRw, segStart, ax - halfRw, segEnd);
        roadMarks.lineBetween(ax + halfRw, segStart, ax + halfRw, segEnd);
      }
      segStart = ay + halfRw;
    }
  }
  for (const ay of AVENUE_YS) {
    let segStart = 0;
    for (const ax of AVENUE_XS) {
      const segEnd = ax - halfRw;
      if (segEnd > segStart) {
        roadMarks.lineBetween(segStart, ay - halfRw, segEnd, ay - halfRw);
        roadMarks.lineBetween(segStart, ay + halfRw, segEnd, ay + halfRw);
      }
      segStart = ax + halfRw;
    }
  }

  // Yellow dashed centerlines
  roadMarks.lineStyle(3, 0xf2c94c, 0.85);
  for (const ax of AVENUE_XS) {
    for (let py = 80; py < maxRoadY - 40; py += 44) {
      if (AVENUE_YS.some((ay) => Math.abs(py - ay) < rw * 0.62)) continue;
      roadMarks.lineBetween(ax, py, ax, py + 22);
    }
  }
  for (const ay of AVENUE_YS) {
    for (let px = 80; px < maxRoadX - 40; px += 44) {
      if (AVENUE_XS.some((ax) => Math.abs(px - ax) < rw * 0.62)) continue;
      roadMarks.lineBetween(px, ay, px + 22, ay);
    }
  }

  // Crosswalk zebra stripes at intersections
  roadMarks.fillStyle(0xf4eee3, 0.55);
  for (const ax of AVENUE_XS) {
    for (const ay of AVENUE_YS) {
      for (let s = -48; s <= 48; s += 16) {
        roadMarks.fillRect(ax + s - 3, ay - rw * 0.5 - 14, 6, 12);
        if (ay < AVENUE_YS[AVENUE_YS.length - 1]!) {
          roadMarks.fillRect(ax + s - 3, ay + rw * 0.5 + 2, 6, 12);
        }
        roadMarks.fillRect(ax - rw * 0.5 - 14, ay + s - 3, 12, 6);
        if (ax < AVENUE_XS[AVENUE_XS.length - 1]!) {
          roadMarks.fillRect(ax + rw * 0.5 + 2, ay + s - 3, 12, 6);
        }
      }
    }
  }

  // Shoreline wave foam, harbor seawalls & moored coastal boats in East & South Open Ocean!
  const coastGfx = scene.add.graphics().setDepth(4);
  // Concrete harbor seawalls (East Port 80 wharf & SW BGP Cargo Port)
  coastGfx.lineStyle(7, 0x6c7a89, 0.95);
  coastGfx.lineBetween(4390, 0, 4390, 2645);
  coastGfx.lineBetween(0, 3440, 1420, 3440);
  // Soft turquoise-white surf foam along golden beaches (Loopback Cove & SYN-ACK Beach)
  coastGfx.lineStyle(8, 0xd8f8ff, 0.45);
  coastGfx.lineBetween(1420, 3480, 2600, 3480);
  coastGfx.lineBetween(2600, 3240, 4390, 3240);
  coastGfx.lineStyle(3, 0xffffff, 0.55);
  coastGfx.lineBetween(1420, 3476, 2600, 3476);
  coastGfx.lineBetween(2600, 3236, 4390, 3236);

  // Decorative moored boats & cargo barges floating peacefully offshore in the open ocean
  const mooredVessels: readonly { x: number; y: number; w: number; h: number; color: number; cabin: number }[] = [
    { x: 4680, y: 310, w: 92, h: 34, color: 0xc94a4a, cabin: 0xe8edf2 }, // Port 80 Cargo Barge
    { x: 4720, y: 820, w: 68, h: 24, color: 0xf4eee3, cabin: 0x3c78b8 }, // Cable Maintenance Boat
    { x: 4700, y: 1580, w: 46, h: 18, color: 0xf4eee3, cabin: 0xe7bf6d }, // Marina Yacht 1
    { x: 4740, y: 2150, w: 44, h: 18, color: 0x57d6e6, cabin: 0xf4eee3 }, // Marina Yacht 2
    { x: 960, y: 3630, w: 120, h: 42, color: 0x2f5d8a, cabin: 0xe67e22 }, // BGP Freight Ship
    { x: 2380, y: 3670, w: 40, h: 16, color: 0xf4eee3, cabin: 0x69d18c }, // Fishing Skiff
    { x: 3620, y: 3560, w: 50, h: 20, color: 0xf4eee3, cabin: 0xe05a7a }, // Beach Catamaran
  ];
  for (const v of mooredVessels) {
    coastGfx.fillStyle(0x0c2e42, 0.35);
    coastGfx.fillRoundedRect(v.x - v.w / 2 + 4, v.y - v.h / 2 + 5, v.w, v.h, 8);
    coastGfx.fillStyle(v.color, 0.95);
    coastGfx.fillRoundedRect(v.x - v.w / 2, v.y - v.h / 2, v.w, v.h, 8);
    coastGfx.fillStyle(v.cabin, 0.95);
    coastGfx.fillRoundedRect(v.x - v.w * 0.24, v.y - v.h * 0.3, v.w * 0.38, v.h * 0.6, 4);
  }

  // Warm GTA 2-style intersection streetlamp glow pools (subtle ambient warmth, 0 FPS cost!)
  const lampGlows = scene.add.graphics().setDepth(9);
  const cornerOff = rw * 0.5 + 16;
  for (const ax of AVENUE_XS) {
    for (const ay of AVENUE_YS) {
      const isDowntown = ax >= 2500 && ax <= 3850 && ay <= 1450;
      const glowColor = isDowntown ? 0x57d6e6 : 0xffd57a;
      const poleColor = isDowntown ? 0x9cf0ff : 0xffe8a6;
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          const lx = ax + sx * cornerOff;
          const ly = ay + sy * cornerOff;
          if (isPointInWater(lx, ly)) continue;
          lampGlows.fillStyle(glowColor, isDowntown ? 0.14 : 0.11);
          lampGlows.fillCircle(lx, ly, 26);
          lampGlows.fillStyle(poleColor, 0.72);
          lampGlows.fillCircle(lx, ly, 3.2);
        }
      }
    }
  }

  // 503 Garage drive-in glowing repair/respray pad (depth 10: sits cleanly above building shadow!)
  const garagePad = scene.add.graphics().setDepth(10);
  garagePad.fillStyle(0x69d18c, 0.28);
  garagePad.fillRect(535, 1680, 110, 70);
  garagePad.lineStyle(3, 0x8affb0, 0.95);
  garagePad.strokeRect(535, 1680, 110, 70);

  // 4. Diegetic BCP 14 Street Markings & District Signage
  addFloorText(scene, 715, 675, '127.0.0.1 HOME · FREE MOTOR POOL', '#e7bf6d');
  addFloorText(scene, 1420, 1245, 'YOU MUST STOP', '#ef6363');
  addFloorText(scene, 2600, 1245, 'YOU MUST STOP', '#ef6363');
  addFloorText(scene, 3780, 1245, 'YOU MUST STOP', '#ef6363');
  addFloorText(scene, 2010, 735, 'DNS SQUARE · YOU SHOULD ASK', '#57d6e6');
  addFloorText(scene, 2010, 1510, 'PACKET PARK · YOU MAY EXPLORE', '#d7f3e3');
  addFloorText(scene, 850, 1765, 'TRANSPORT SPEEDWAY · TRY ALL 4 CARS', '#f4d35e');
  addFloorText(scene, 590, 1715, '200 OK REPAIR / RESPRAY', '#8affb0');
  addFloorText(scene, 3190, 1915, 'IETF CAMPUS · YOU SHOULD DRINK COFFEE', '#57d6e6');
  addFloorText(scene, 850, 3050, 'BGP CONTAINER YARD · DRIFT ARENA', '#f4d35e');
  addFloorText(scene, 3195, 2860, 'SYN-ACK BEACH · YOU MAY SURF', '#f4eee3');
  addFloorText(scene, 4520, 580, 'PORT 80 PIER', '#f4eee3');

  // 5. True GTA 1 Perspective 3D Buildings
  const buildings = new Building3DRenderer(scene, RFC_CITY_LAYOUT.buildings);

  // 6. RFC Tunnel (wide smooth-glide interior walls flush with visual canopy, friction: 0!)
  const t = RFC_CITY_LAYOUT.tunnel;
  const wallFilter = {
    category: COLLISION_CAT.WALL,
    mask: COLLISION_CAT.WALL | COLLISION_CAT.VEHICLE | COLLISION_CAT.PROP | COLLISION_CAT.PLAYER,
  };
  scene.matter.add.rectangle(t.x, t.y - t.h / 2 + 6, t.w, 12, {
    isStatic: true,
    friction: 0,
    frictionStatic: 0,
    restitution: 0.25,
    label: 'tunnel:wall',
    collisionFilter: wallFilter,
  });
  scene.matter.add.rectangle(t.x, t.y + t.h / 2 - 6, t.w, 12, {
    isStatic: true,
    friction: 0,
    frictionStatic: 0,
    restitution: 0.25,
    label: 'tunnel:wall',
    collisionFilter: wallFilter,
  });
  scene.add.rectangle(t.x, t.y, t.w, t.h - 24, 0x121820, 0.72).setDepth(4);
  scene.add
    .rectangle(t.x, t.y, t.w, t.h, 0x263442, 0.96)
    .setStrokeStyle(4, 0x57d6e6, 0.65)
    .setDepth(55);
  // Keep tunnel roof label right before border roadblocks
  const tunnelRoof = RFC_CITY_LAYOUT.tunnel;
  scene.add
    .text(tunnelRoof.x, tunnelRoof.y, tunnelRoof.label, {
      fontFamily: 'Cascadia Mono, Consolas, monospace',
      fontSize: '13px',
      fontStyle: 'bold',
      color: '#57d6e6',
    })
    .setOrigin(0.5)
    .setDepth(56);

  // 7. Solid red-and-white roadblocks at all 18 world-border street stubs!
  spawnBorderRoadblocks(scene);

  return { waterTiles, buildings };
}

function spawnBorderRoadblocks(scene: Phaser.Scene): void {
  const w = GAME_CONFIG.WORLD_WIDTH;
  const h = GAME_CONFIG.WORLD_HEIGHT;
  const wallFilter = {
    category: COLLISION_CAT.WALL,
    mask: COLLISION_CAT.WALL | COLLISION_CAT.VEHICLE | COLLISION_CAT.PROP | COLLISION_CAT.PLAYER,
  };

  const placeHorizontalBlock = (cx: number, cy: number, signOffsetY: number) => {
    // Solid full-road static barrier across the 140px avenue width (friction: 0 so cars never wedge!)
    scene.matter.add.rectangle(cx, cy, 148, 22, {
      isStatic: true,
      friction: 0,
      frictionStatic: 0,
      restitution: 0.25,
      label: 'border:roadblock',
      collisionFilter: wallFilter,
    });
    for (const ox of [-44, 0, 44]) {
      scene.add.image(cx + ox, cy, ASSET_KEYS.PROP_BARRICADE).setDepth(22);
    }
    scene.add.image(cx - 66, cy + signOffsetY * 0.35, ASSET_KEYS.PROP_CONE).setDepth(22);
    scene.add.image(cx + 66, cy + signOffsetY * 0.35, ASSET_KEYS.PROP_CONE).setDepth(22);
    addFloorText(scene, cx, cy + signOffsetY, '403 FORBIDDEN · CITY LIMIT', '#ef6363');
  };

  const placeVerticalBlock = (cx: number, cy: number, signOffsetX: number) => {
    scene.matter.add.rectangle(cx, cy, 22, 148, {
      isStatic: true,
      friction: 0,
      frictionStatic: 0,
      restitution: 0.25,
      label: 'border:roadblock',
      collisionFilter: wallFilter,
    });
    for (const oy of [-44, 0, 44]) {
      scene.add
        .image(cx, cy + oy, ASSET_KEYS.PROP_BARRICADE)
        .setRotation(Math.PI / 2)
        .setDepth(22);
    }
    scene.add.image(cx + signOffsetX * 0.28, cy - 66, ASSET_KEYS.PROP_CONE).setDepth(22);
    scene.add.image(cx + signOffsetX * 0.28, cy + 66, ASSET_KEYS.PROP_CONE).setDepth(22);
    addFloorText(scene, cx + signOffsetX, cy, '403 FORBIDDEN\nCITY LIMIT', '#ef6363');
  };

  // North land border road ends (4 avenues)
  for (const ax of AVENUE_XS) {
    placeHorizontalBlock(ax, 66, 46);
  }
  // West land border road ends (3 avenues)
  for (const ay of AVENUE_YS) {
    placeVerticalBlock(66, ay, 82);
  }

  // Floating maritime channel buoys along the open East & South ocean perimeter!
  const buoyGfx = scene.add.graphics().setDepth(12);
  const drawBuoy = (bx: number, by: number) => {
    buoyGfx.fillStyle(0xffffff, 0.28);
    buoyGfx.fillCircle(bx, by, 13);
    buoyGfx.fillStyle(0xff6b35, 0.95);
    buoyGfx.fillCircle(bx, by, 6);
    buoyGfx.fillStyle(0xffffff, 0.95);
    buoyGfx.fillCircle(bx, by, 2.5);
  };
  for (let by = 220; by <= h - 140; by += 360) {
    drawBuoy(w - 92, by);
  }
  for (let bx = 220; bx <= w - 220; bx += 380) {
    drawBuoy(bx, h - 92);
  }
  addFloorText(scene, w - 210, 1950, '403 OPEN OCEAN\nEAST BOUNDARY', '#d8f8ff');
  addFloorText(scene, 2600, h - 135, '403 OPEN OCEAN · SOUTH BOUNDARY', '#d8f8ff');
}

function addFloorText(scene: Phaser.Scene, x: number, y: number, text: string, color: string): void {
  // Depth 10 sits cleanly ABOVE building cast shadows (depth 8) with crisp outline for readability
  scene.add
    .text(x, y, text, {
      fontFamily: 'Cascadia Mono, Consolas, monospace',
      fontSize: '13px',
      fontStyle: 'bold',
      color,
      stroke: '#0c1218',
      strokeThickness: 3,
      align: 'center',
    })
    .setOrigin(0.5)
    .setAlpha(0.92)
    .setDepth(10);
}
