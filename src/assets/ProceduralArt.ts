import type Phaser from 'phaser';
import type { VehicleSpec } from '../schemas/vehicle';
import { ASSET_KEYS, vehicleTextureKey } from './AssetManifest';

function createPixelCanvas(
  scene: Phaser.Scene,
  key: string,
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
): void {
  if (scene.textures.exists(key)) {
    return;
  }
  const canvasTex = scene.textures.createCanvas(key, width, height);
  if (!canvasTex) return;
  const ctx = canvasTex.getContext();
  ctx.imageSmoothingEnabled = false;
  draw(ctx, width, height);
  canvasTex.refresh();
}

function shadeHex(hex: string, delta: number): string {
  const num = parseInt(hex.slice(1), 16);
  const clamp = (v: number) => Math.max(0, Math.min(255, v));
  const r = clamp(((num >> 16) & 0xff) + delta);
  const g = clamp(((num >> 8) & 0xff) + delta);
  const b = clamp((num & 0xff) + delta);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

function drawVehicleSprite(ctx: CanvasRenderingContext2D, spec: VehicleSpec): void {
  const len = spec.height;
  const wid = spec.width;
  const dark = shadeHex(spec.bodyColor, -42);
  const light = shadeHex(spec.bodyColor, 28);

  // Tires
  ctx.fillStyle = '#14181f';
  const wheelLen = Math.max(7, Math.floor(len * 0.2));
  ctx.fillRect(6, 0, wheelLen, 3);
  ctx.fillRect(len - 6 - wheelLen, 0, wheelLen, 3);
  ctx.fillRect(6, wid - 3, wheelLen, 3);
  ctx.fillRect(len - 6 - wheelLen, wid - 3, wheelLen, 3);

  // Chassis base
  ctx.fillStyle = dark;
  ctx.fillRect(2, 2, len - 4, wid - 4);

  // Main body
  ctx.fillStyle = spec.bodyColor;
  ctx.fillRect(3, 3, len - 6, wid - 6);

  // Side bevel highlight
  ctx.fillStyle = light;
  ctx.fillRect(5, 4, len - 10, 2);

  if (spec.style === 'buggy') {
    ctx.fillStyle = spec.accentColor;
    ctx.fillRect(4, Math.floor(wid / 2) - 2, len - 8, 4);
    ctx.fillStyle = '#1c2430';
    ctx.fillRect(Math.floor(len * 0.28), 5, Math.floor(len * 0.36), wid - 10);
    ctx.fillStyle = '#dce6f2';
    ctx.fillRect(Math.floor(len * 0.3), 5, 2, wid - 10);
    ctx.fillRect(Math.floor(len * 0.56), 5, 2, wid - 10);
  } else if (spec.style === 'coupe') {
    ctx.fillStyle = spec.accentColor;
    ctx.fillRect(3, Math.floor(wid / 2) - 3, len - 6, 2);
    ctx.fillRect(3, Math.floor(wid / 2) + 1, len - 6, 2);
    ctx.fillStyle = '#182533';
    ctx.fillRect(Math.floor(len * 0.28), 5, Math.floor(len * 0.38), wid - 10);
    ctx.fillStyle = '#57d6e6';
    ctx.fillRect(Math.floor(len * 0.58), 6, 4, wid - 12);
    ctx.fillStyle = dark;
    ctx.fillRect(Math.floor(len * 0.32), 6, Math.floor(len * 0.22), wid - 12);
  } else if (spec.style === 'van') {
    ctx.fillStyle = spec.accentColor;
    ctx.fillRect(5, 4, Math.floor(len * 0.62), wid - 8);
    ctx.fillStyle = '#f4eee3';
    ctx.fillRect(9, 7, Math.floor(len * 0.5), wid - 14);
    ctx.fillStyle = '#223548';
    ctx.fillRect(Math.floor(len * 0.72), 5, 6, wid - 10);
    ctx.fillStyle = '#6ec8e0';
    ctx.fillRect(Math.floor(len * 0.75), 6, 2, wid - 12);
  } else {
    ctx.fillStyle = '#1d2d3e';
    ctx.fillRect(Math.floor(len * 0.24), 5, Math.floor(len * 0.48), wid - 10);
    ctx.fillStyle = '#7bd3e8';
    ctx.fillRect(Math.floor(len * 0.62), 6, 4, wid - 12);
    ctx.fillStyle = light;
    ctx.fillRect(Math.floor(len * 0.32), 6, Math.floor(len * 0.26), wid - 12);
    ctx.fillStyle = spec.accentColor;
    ctx.fillRect(4, Math.floor(wid / 2) - 1, 6, 2);
  }

  // Headlights (+X) & Taillights (-X)
  ctx.fillStyle = '#fff6b8';
  ctx.fillRect(len - 4, 4, 3, 4);
  ctx.fillRect(len - 4, wid - 8, 3, 4);
  ctx.fillStyle = '#ff495c';
  ctx.fillRect(1, 4, 2, 4);
  ctx.fillRect(1, wid - 8, 2, 4);
}

function drawTopDownHuman(
  ctx: CanvasRenderingContext2D,
  jacketColor: string,
  hatColor: string | null,
  accentColor?: string,
): void {
  ctx.fillStyle = 'rgba(0,0,0,0.32)';
  ctx.fillRect(2, 3, 13, 13);
  ctx.fillStyle = jacketColor;
  ctx.fillRect(4, 3, 8, 12);
  if (accentColor) {
    ctx.fillStyle = accentColor;
    ctx.fillRect(5, 4, 3, 10);
  }
  ctx.fillStyle = '#f2c9a0';
  ctx.fillRect(7, 5, 6, 8);
  if (hatColor === null) return; // bare head (the NOHATS code)
  ctx.fillStyle = hatColor;
  ctx.fillRect(6, 5, 6, 8);
}

export function generateProceduralAssets(
  scene: Phaser.Scene,
  vehicles: readonly VehicleSpec[],
): void {
  for (const spec of vehicles) {
    createPixelCanvas(
      scene,
      vehicleTextureKey(spec.id),
      spec.height,
      spec.width,
      (ctx) => drawVehicleSprite(ctx, spec),
    );
  }

  // Network Enforcement Patrol Cruiser (48x26, black-and-white interceptor + lightbar)
  createPixelCanvas(scene, ASSET_KEYS.VEHICLE_PATROL, 48, 26, (ctx) => {
    const len = 48;
    const wid = 26;
    // Tires
    ctx.fillStyle = '#11151b';
    ctx.fillRect(6, 0, 9, 3);
    ctx.fillRect(len - 15, 0, 9, 3);
    ctx.fillRect(6, wid - 3, 9, 3);
    ctx.fillRect(len - 15, wid - 3, 9, 3);
    // Dark interceptor body
    ctx.fillStyle = '#161e29';
    ctx.fillRect(2, 2, len - 4, wid - 4);
    ctx.fillStyle = '#202b3a';
    ctx.fillRect(3, 3, len - 6, wid - 6);
    // White police doors & roof center
    ctx.fillStyle = '#edf3f8';
    ctx.fillRect(14, 3, 18, wid - 6);
    // Windshield
    ctx.fillStyle = '#182533';
    ctx.fillRect(28, 5, 7, wid - 10);
    ctx.fillStyle = '#6fd3e8';
    ctx.fillRect(32, 6, 3, wid - 12);
    // Roof lightbar (red + cyan)
    ctx.fillStyle = '#ff4252';
    ctx.fillRect(20, 5, 4, 7);
    ctx.fillStyle = '#57d6e6';
    ctx.fillRect(20, 14, 4, 7);
    // Headlights & taillights
    ctx.fillStyle = '#fff6b8';
    ctx.fillRect(len - 4, 4, 3, 4);
    ctx.fillRect(len - 4, wid - 8, 3, 4);
    ctx.fillStyle = '#ff495c';
    ctx.fillRect(1, 4, 2, 4);
    ctx.fillRect(1, wid - 8, 2, 4);
  });

  // Temporary roadblock barricade (42x16)
  createPixelCanvas(scene, ASSET_KEYS.PROP_BARRICADE, 42, 16, (ctx) => {
    ctx.fillStyle = '#1f262e';
    ctx.fillRect(0, 0, 42, 16);
    for (let x = 2; x < 40; x += 10) {
      ctx.fillStyle = (x / 10) % 2 === 0 ? '#ef6363' : '#f4eee3';
      ctx.fillRect(x, 2, 8, 12);
    }
  });

  // Player (Courier facing +X)
  createPixelCanvas(scene, ASSET_KEYS.PLAYER, 18, 18, (ctx) => {
    drawTopDownHuman(ctx, '#2d9cdb', '#1f2d3d', '#e7bf6d');
    ctx.fillStyle = '#e7bf6d';
    ctx.fillRect(11, 6, 4, 6);
  });

  // Player swimming (head + cap + subtle white water ripple ring — body submerged!)
  createPixelCanvas(scene, ASSET_KEYS.PLAYER_SWIM, 18, 18, (ctx) => {
    // Pale foam ripple ring around neck
    ctx.fillStyle = 'rgba(180, 245, 255, 0.55)';
    ctx.fillRect(3, 3, 12, 12);
    ctx.fillStyle = 'rgba(27, 111, 140, 0.8)';
    ctx.fillRect(5, 5, 8, 8);
    // Head + cap visor facing +X (only head above surface!)
    ctx.fillStyle = '#f2c9a0';
    ctx.fillRect(6, 5, 6, 8);
    ctx.fillStyle = '#1f2d3d';
    ctx.fillRect(5, 5, 6, 8);
    ctx.fillStyle = '#e7bf6d';
    ctx.fillRect(11, 6, 4, 6);
  });

  // NPC Archetypes
  createPixelCanvas(scene, ASSET_KEYS.NPC_CITIZEN, 16, 16, (ctx) => {
    drawTopDownHuman(ctx, '#6c8ea4', '#3a2f28');
  });
  createPixelCanvas(scene, ASSET_KEYS.NPC_ENGINEER, 16, 16, (ctx) => {
    drawTopDownHuman(ctx, '#2f9e8f', '#242c37', '#f4eee3');
  });
  createPixelCanvas(scene, ASSET_KEYS.NPC_LEGACY, 16, 16, (ctx) => {
    drawTopDownHuman(ctx, '#9c6644', '#c9d1d9');
  });
  createPixelCanvas(scene, ASSET_KEYS.NPC_CITIZEN_BARE, 16, 16, (ctx) => {
    drawTopDownHuman(ctx, '#6c8ea4', null);
  });
  createPixelCanvas(scene, ASSET_KEYS.NPC_ENGINEER_BARE, 16, 16, (ctx) => {
    drawTopDownHuman(ctx, '#2f9e8f', null, '#f4eee3');
  });
  createPixelCanvas(scene, ASSET_KEYS.NPC_LEGACY_BARE, 16, 16, (ctx) => {
    drawTopDownHuman(ctx, '#9c6644', null);
  });

  // Normal Pigeon (12x12)
  createPixelCanvas(scene, ASSET_KEYS.NPC_PIGEON, 12, 12, (ctx) => {
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(2, 4, 7, 6);
    ctx.fillStyle = '#8b9bb0';
    ctx.fillRect(2, 3, 6, 6);
    ctx.fillStyle = '#5c7089';
    ctx.fillRect(3, 2, 4, 2);
    ctx.fillRect(3, 8, 4, 2);
    ctx.fillStyle = '#b9c8d8';
    ctx.fillRect(7, 4, 3, 4);
    ctx.fillStyle = '#e7bf6d';
    ctx.fillRect(10, 5, 2, 2);
  });

  // RFC 1149 Courier Pigeon carrying tiny glowing letter (14x14)
  createPixelCanvas(scene, ASSET_KEYS.NPC_PIGEON_COURIER, 14, 14, (ctx) => {
    ctx.fillStyle = 'rgba(87, 214, 230, 0.35)';
    ctx.fillRect(1, 1, 12, 12);
    ctx.fillStyle = '#9fb4cc';
    ctx.fillRect(2, 4, 7, 6);
    ctx.fillStyle = '#f4eee3';
    ctx.fillRect(4, 5, 4, 4);
    ctx.fillStyle = '#e63946';
    ctx.fillRect(5, 6, 2, 2);
    ctx.fillStyle = '#e7bf6d';
    ctx.fillRect(10, 6, 3, 2);
  });

  // Ground tiles (GTA 1 inspired slate-indigo tarmac + warm stone tiled sidewalks!)
  createPixelCanvas(scene, ASSET_KEYS.TILE_ASPHALT, 64, 64, (ctx, w, h) => {
    ctx.fillStyle = '#383e4e';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 110; i++) {
      const gx = (i * 37 + 11) % w;
      const gy = (i * 53 + 7) % h;
      ctx.fillStyle = i % 3 === 0 ? '#444c5e' : i % 3 === 1 ? '#2f3543' : '#4e5669';
      ctx.fillRect(gx, gy, 2, 2);
    }
  });

  createPixelCanvas(scene, ASSET_KEYS.TILE_SIDEWALK, 64, 64, (ctx, w, h) => {
    // Classic GTA 1 warm sandstone square paving tiles with subtle bevels
    ctx.fillStyle = '#8b8a72';
    ctx.fillRect(0, 0, w, h);
    for (const ty of [0, 32]) {
      for (const tx of [0, 32]) {
        ctx.fillStyle = '#9c9b82';
        ctx.fillRect(tx + 2, ty + 2, 28, 28);
        ctx.fillStyle = '#aead94';
        ctx.fillRect(tx + 2, ty + 2, 28, 2);
        ctx.fillRect(tx + 2, ty + 2, 2, 28);
        ctx.fillStyle = '#6c6b58';
        ctx.fillRect(tx + 2, ty + 29, 28, 2);
        ctx.fillRect(tx + 29, ty + 2, 2, 28);
      }
    }
  });

  createPixelCanvas(scene, ASSET_KEYS.TILE_GRASS, 64, 64, (ctx, w, h) => {
    ctx.fillStyle = '#2d5a3f';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 45; i++) {
      const gx = (i * 29 + 5) % w;
      const gy = (i * 41 + 13) % h;
      ctx.fillStyle = i % 2 === 0 ? '#376c4c' : '#254c34';
      ctx.fillRect(gx, gy, 2, 3);
    }
  });

  createPixelCanvas(scene, ASSET_KEYS.TILE_PLAZA, 64, 64, (ctx, w, h) => {
    ctx.fillStyle = '#6c757d';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#7b858e';
    ctx.fillRect(2, 2, 28, 28);
    ctx.fillRect(34, 34, 28, 28);
    ctx.fillStyle = '#5f6870';
    ctx.fillRect(34, 2, 28, 28);
    ctx.fillRect(2, 34, 28, 28);
  });

  // Shimmering coastal bay / harbor water (64x64)
  createPixelCanvas(scene, ASSET_KEYS.TILE_WATER, 64, 64, (ctx, w, h) => {
    ctx.fillStyle = '#1b6f8c';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#2382a3';
    for (let y = 4; y < h; y += 16) {
      ctx.fillRect((y * 3) % 44, y, 18, 3);
      ctx.fillRect((y * 7 + 22) % 48, y + 8, 12, 2);
    }
    ctx.fillStyle = '#6fe3f7';
    ctx.fillRect(10, 12, 8, 2);
    ctx.fillRect(42, 38, 10, 2);
    ctx.fillRect(22, 54, 7, 2);
  });

  // Golden beach sand (64x64)
  createPixelCanvas(scene, ASSET_KEYS.TILE_SAND, 64, 64, (ctx, w, h) => {
    ctx.fillStyle = '#d9bf82';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 80; i++) {
      const gx = (i * 43 + 7) % w;
      const gy = (i * 29 + 11) % h;
      ctx.fillStyle = i % 2 === 0 ? '#e5ce96' : '#c6ab6e';
      ctx.fillRect(gx, gy, 2, 2);
    }
  });

  // Weathered timber boardwalk / pier planks (64x64)
  createPixelCanvas(scene, ASSET_KEYS.TILE_WOOD_PIER, 64, 64, (ctx, w, h) => {
    ctx.fillStyle = '#6e4e32';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 8) {
      ctx.fillStyle = y % 16 === 0 ? '#855f3d' : '#785536';
      ctx.fillRect(0, y + 1, w, 6);
      ctx.fillStyle = '#4a331f';
      ctx.fillRect((y * 5 + 14) % 56, y + 2, 2, 2);
    }
  });

  // Industrial concrete yard slabs (64x64)
  createPixelCanvas(scene, ASSET_KEYS.TILE_INDUSTRIAL, 64, 64, (ctx, w, h) => {
    ctx.fillStyle = '#4a525c';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#363d45';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, 62, 62);
    ctx.fillStyle = '#565f6b';
    ctx.fillRect(6, 6, 52, 52);
  });

  // Freight shipping container (84x34)
  createPixelCanvas(scene, ASSET_KEYS.PROP_CONTAINER, 84, 34, (ctx, w, h) => {
    ctx.fillStyle = '#19212a';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#b84237';
    ctx.fillRect(2, 2, w - 4, h - 4);
    for (let x = 6; x < w - 6; x += 8) {
      ctx.fillStyle = '#913027';
      ctx.fillRect(x, 3, 3, h - 6);
      ctx.fillStyle = '#d45a4e';
      ctx.fillRect(x + 3, 3, 2, h - 6);
    }
    ctx.fillStyle = '#f4eee3';
    ctx.fillRect(14, 12, 22, 10);
    ctx.fillStyle = '#19212a';
    ctx.fillRect(17, 15, 16, 4);
  });

  // Colorful beach umbrella (36x36)
  createPixelCanvas(scene, ASSET_KEYS.PROP_UMBRELLA, 36, 36, (ctx) => {
    ctx.fillStyle = 'rgba(0,0,0,0.24)';
    ctx.fillRect(6, 8, 26, 26);
    ctx.fillStyle = '#e63946';
    ctx.fillRect(4, 4, 28, 28);
    ctx.fillStyle = '#f4eee3';
    ctx.fillRect(4, 14, 28, 8);
    ctx.fillRect(14, 4, 8, 28);
    ctx.fillStyle = '#f4d35e';
    ctx.fillRect(15, 15, 6, 6);
  });

  // Props
  createPixelCanvas(scene, ASSET_KEYS.PROP_CONE, 14, 14, (ctx) => {
    ctx.fillStyle = '#c84b14';
    ctx.fillRect(2, 2, 10, 10);
    ctx.fillStyle = '#ff6b1a';
    ctx.fillRect(3, 3, 8, 8);
    ctx.fillStyle = '#f4eee3';
    ctx.fillRect(5, 5, 4, 4);
  });

  createPixelCanvas(scene, ASSET_KEYS.PROP_CRATE, 22, 22, (ctx) => {
    ctx.fillStyle = '#7c5330';
    ctx.fillRect(0, 0, 22, 22);
    ctx.fillStyle = '#b9824f';
    ctx.fillRect(2, 2, 18, 18);
    ctx.fillStyle = '#e7bf6d';
    ctx.fillRect(9, 2, 4, 18);
    ctx.fillStyle = '#f4eee3';
    ctx.fillRect(3, 4, 5, 5);
  });

  createPixelCanvas(scene, ASSET_KEYS.PROP_HYDRANT, 16, 16, (ctx) => {
    ctx.fillStyle = '#262e38';
    ctx.fillRect(3, 3, 10, 10);
    ctx.fillStyle = '#d93838';
    ctx.fillRect(4, 4, 8, 8);
    ctx.fillStyle = '#f4eee3';
    ctx.fillRect(2, 6, 2, 4);
    ctx.fillRect(12, 6, 2, 4);
  });

  createPixelCanvas(scene, ASSET_KEYS.PROP_HYDRANT_BROKEN, 16, 16, (ctx) => {
    ctx.fillStyle = '#2f3a45';
    ctx.fillRect(4, 4, 8, 8);
    ctx.fillStyle = '#57d6e6';
    ctx.fillRect(6, 6, 4, 4);
  });

  createPixelCanvas(scene, ASSET_KEYS.PROP_TRASH, 18, 18, (ctx) => {
    ctx.fillStyle = '#263038';
    ctx.fillRect(2, 2, 14, 14);
    ctx.fillStyle = '#475966';
    ctx.fillRect(3, 3, 12, 12);
    ctx.fillStyle = '#8fa3b0';
    ctx.fillRect(5, 5, 8, 2);
    ctx.fillRect(5, 9, 8, 2);
  });

  createPixelCanvas(scene, ASSET_KEYS.PROP_TREE, 48, 48, (ctx) => {
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(10, 12, 32, 32);
    ctx.fillStyle = '#1f4d32';
    ctx.fillRect(6, 6, 36, 36);
    ctx.fillStyle = '#2d6e47';
    ctx.fillRect(10, 8, 28, 28);
    ctx.fillStyle = '#3f8c5c';
    ctx.fillRect(14, 12, 18, 18);
    ctx.fillStyle = '#58ad76';
    ctx.fillRect(16, 14, 8, 8);
  });

  createPixelCanvas(scene, ASSET_KEYS.PROP_PHONE_BOOTH, 22, 22, (ctx) => {
    ctx.fillStyle = '#1b2631';
    ctx.fillRect(1, 1, 20, 20);
    ctx.fillStyle = '#c0392b';
    ctx.fillRect(2, 2, 18, 18);
    ctx.fillStyle = '#57d6e6';
    ctx.fillRect(5, 5, 12, 12);
    ctx.fillStyle = '#f4eee3';
    ctx.fillRect(8, 8, 6, 6);
  });

  createPixelCanvas(scene, ASSET_KEYS.PROP_COFFEE_MACHINE, 24, 20, (ctx) => {
    ctx.fillStyle = '#2c221e';
    ctx.fillRect(1, 1, 22, 18);
    ctx.fillStyle = '#6f4e37';
    ctx.fillRect(3, 3, 18, 14);
    ctx.fillStyle = '#e7bf6d';
    ctx.fillRect(5, 5, 14, 4);
    ctx.fillStyle = '#69d18c';
    ctx.fillRect(16, 11, 3, 3);
  });

  createPixelCanvas(scene, ASSET_KEYS.PROP_DNS_KIOSK, 38, 38, (ctx) => {
    ctx.fillStyle = 'rgba(87, 214, 230, 0.25)';
    ctx.fillRect(0, 0, 38, 38);
    ctx.fillStyle = '#1b2b3a';
    ctx.fillRect(4, 4, 30, 30);
    ctx.fillStyle = '#57d6e6';
    ctx.fillRect(7, 7, 24, 24);
    ctx.fillStyle = '#0e141b';
    ctx.fillRect(10, 10, 18, 18);
    ctx.fillStyle = '#e7bf6d';
    ctx.fillRect(13, 14, 12, 3);
    ctx.fillRect(13, 20, 8, 3);
  });

  createPixelCanvas(scene, ASSET_KEYS.PROP_RAMP, 72, 44, (ctx, w, h) => {
    ctx.fillStyle = '#384350';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#4e5d6e';
    ctx.fillRect(2, 3, w - 4, h - 6);
    ctx.fillStyle = '#e7bf6d';
    ctx.fillRect(0, 0, w, 3);
    ctx.fillRect(0, h - 3, w, 3);
    ctx.fillStyle = '#f4d35e';
    for (const cx of [14, 34, 54]) {
      ctx.fillRect(cx, 10, 4, 4);
      ctx.fillRect(cx + 4, 14, 4, 4);
      ctx.fillRect(cx + 8, 18, 4, 8);
      ctx.fillRect(cx + 4, 26, 4, 4);
      ctx.fillRect(cx, 30, 4, 4);
    }
    ctx.fillStyle = '#57d6e6';
    ctx.fillRect(w - 4, 3, 4, h - 6);
  });

  // FX
  createPixelCanvas(scene, ASSET_KEYS.FX_SMOKE, 8, 8, (ctx) => {
    ctx.fillStyle = '#d7e2ec';
    ctx.fillRect(1, 1, 6, 6);
  });
  createPixelCanvas(scene, ASSET_KEYS.FX_SPARK, 4, 4, (ctx) => {
    ctx.fillStyle = '#ffe066';
    ctx.fillRect(0, 0, 4, 4);
  });
  createPixelCanvas(scene, ASSET_KEYS.FX_WATER, 6, 6, (ctx) => {
    ctx.fillStyle = '#6fe3f7';
    ctx.fillRect(1, 1, 4, 4);
  });
  createPixelCanvas(scene, ASSET_KEYS.FX_SKID, 4, 4, (ctx) => {
    ctx.fillStyle = '#0d1116';
    ctx.fillRect(0, 0, 4, 4);
  });
  createPixelCanvas(scene, ASSET_KEYS.FX_FEATHER, 5, 3, (ctx) => {
    ctx.fillStyle = '#e8eff5';
    ctx.fillRect(0, 0, 5, 3);
  });
}
