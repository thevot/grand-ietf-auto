import { GAME_CONFIG } from '../core/Config';
import type { HudSnapshot } from '../core/GameStore';
import { activeAvoidZones } from '../systems/MissionEngine';
import { RFC_CITY_LAYOUT } from '../world/CityMap';
import { computeRoadRoute, type NavRoute } from '../world/NavigationRouter';
import { AVENUE_XS, AVENUE_YS } from '../world/RoadGraph';

const GPS_VIEW_WIDTH = 2340;
const GPS_VIEW_HEIGHT = 1755;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function drawGpsRoute(
  ctx: CanvasRenderingContext2D,
  route: NavRoute,
  toX: (wx: number) => number,
  toY: (wy: number) => number,
  detailed: boolean,
  reducedMotion: boolean,
): void {
  const pts = route.points;
  if (pts.length < 2) return;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 1. Dark outer road casing so GPS path pops cleanly over asphalt, buildings & sand
  ctx.strokeStyle = 'rgba(8, 12, 18, 0.9)';
  ctx.lineWidth = detailed ? 7.5 : 6.5;
  ctx.beginPath();
  ctx.moveTo(toX(pts[0]!.x), toY(pts[0]!.y));
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(toX(pts[i]!.x), toY(pts[i]!.y));
  }
  ctx.stroke();

  // 2. Main route segments: solid vibrant gold along paved roads, dashed cyan-gold for off-road courtyard approach
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const pavedLeg = a.onRoad && b.onRoad;

    ctx.beginPath();
    ctx.moveTo(toX(a.x), toY(a.y));
    ctx.lineTo(toX(b.x), toY(b.y));

    if (pavedLeg) {
      ctx.setLineDash([]);
      ctx.strokeStyle = '#ffd84d';
      ctx.lineWidth = detailed ? 4.2 : 3.6;
    } else {
      ctx.setLineDash(detailed ? [6, 5] : [4, 4]);
      ctx.strokeStyle = '#57d6e6';
      ctx.lineWidth = detailed ? 3.0 : 2.6;
    }
    ctx.stroke();
  }

  // 3. Subtle animated forward flow chevrons/dashes along the full route toward destination
  if (!reducedMotion) {
    const nowMs = typeof performance !== 'undefined' ? performance.now() : 0;
    ctx.setLineDash(detailed ? [5, 14] : [3, 10]);
    ctx.lineDashOffset = -(nowMs * 0.022);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = detailed ? 1.8 : 1.4;
    ctx.beginPath();
    ctx.moveTo(toX(pts[0]!.x), toY(pts[0]!.y));
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(toX(pts[i]!.x), toY(pts[i]!.y));
    }
    ctx.stroke();
  }

  // 4. Crisp turn-node markers at intermediate intersections
  ctx.setLineDash([]);
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i]!;
    ctx.fillStyle = '#0c1219';
    ctx.beginPath();
    ctx.arc(toX(p.x), toY(p.y), detailed ? 4.2 : 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff3b0';
    ctx.beginPath();
    ctx.arc(toX(p.x), toY(p.y), detailed ? 2.4 : 1.8, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

export function renderCityMapCanvas(
  canvas: HTMLCanvasElement,
  snap: HudSnapshot,
  detailed: boolean,
  precomputedRoute?: NavRoute | null,
): NavRoute | null {
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const w = canvas.width;
  const h = canvas.height;
  const activeWp = snap.activeMission?.activeWaypoint?.waypoint;

  const route = activeWp
    ? precomputedRoute ??
      computeRoadRoute(
        snap.playerX,
        snap.playerY,
        activeWp.x,
        activeWp.y,
        snap.playerAngle,
        activeAvoidZones(snap.activeMission),
      )
    : null;

  // During an active mission, switch the corner minimap into zoomed GPS Navigator mode centered on the player!
  const gpsZoomed = !detailed && route !== null;
  const viewW = gpsZoomed ? GPS_VIEW_WIDTH : GAME_CONFIG.WORLD_WIDTH;
  const viewH = gpsZoomed ? GPS_VIEW_HEIGHT : GAME_CONFIG.WORLD_HEIGHT;
  const viewX = gpsZoomed
    ? clamp(snap.playerX - viewW * 0.5, 0, GAME_CONFIG.WORLD_WIDTH - viewW)
    : 0;
  const viewY = gpsZoomed
    ? clamp(snap.playerY - viewH * 0.5, 0, GAME_CONFIG.WORLD_HEIGHT - viewH)
    : 0;

  const sx = w / viewW;
  const sy = h / viewH;
  const toX = (wx: number) => (wx - viewX) * sx;
  const toY = (wy: number) => (wy - viewY) * sy;

  // Base background
  ctx.fillStyle = '#111820';
  ctx.fillRect(0, 0, w, h);

  // Subtle district color tinting
  for (const d of RFC_CITY_LAYOUT.districts) {
    ctx.fillStyle = d.color;
    ctx.globalAlpha = detailed ? 0.13 : 0.1;
    ctx.fillRect(toX(d.x), toY(d.y), d.w * sx, d.h * sy);
  }
  ctx.globalAlpha = 1;

  // Industrial yards
  ctx.fillStyle = '#2d3540';
  for (const ind of RFC_CITY_LAYOUT.industrialAreas) {
    ctx.fillRect(toX(ind.x), toY(ind.y), ind.w * sx, ind.h * sy);
  }

  // Golden beach sand
  ctx.fillStyle = '#a89056';
  for (const sand of RFC_CITY_LAYOUT.sandAreas) {
    ctx.fillRect(toX(sand.x), toY(sand.y), sand.w * sx, sand.h * sy);
  }

  // Shimmering waterfront bay & harbor water
  ctx.fillStyle = '#1b6f8c';
  for (const wat of RFC_CITY_LAYOUT.waterAreas) {
    ctx.fillRect(toX(wat.x), toY(wat.y), wat.w * sx, wat.h * sy);
  }

  // Packet Park green & central blue pond
  const park = RFC_CITY_LAYOUT.parkArea;
  ctx.fillStyle = '#245238';
  ctx.fillRect(toX(park.x), toY(park.y), park.w * sx, park.h * sy);

  const pond = RFC_CITY_LAYOUT.pondArea;
  ctx.fillStyle = '#2382a3';
  ctx.fillRect(toX(pond.x), toY(pond.y), pond.w * sx, pond.h * sy);

  // Wooden piers & pond bridges
  ctx.fillStyle = '#855f3d';
  for (const pier of RFC_CITY_LAYOUT.pierAreas) {
    ctx.fillRect(toX(pier.x), toY(pier.y), Math.max(2, pier.w * sx), Math.max(2, pier.h * sy));
  }

  // Arterial avenues (stop cleanly at East & South Coastal Highways so roads never cross into open ocean!)
  ctx.fillStyle = '#333d4a';
  const rwX = Math.max(3.5, GAME_CONFIG.ROAD_WIDTH * sx);
  const rwY = Math.max(3.5, GAME_CONFIG.ROAD_WIDTH * sy);
  const maxRoadX = AVENUE_XS[AVENUE_XS.length - 1]! + GAME_CONFIG.ROAD_WIDTH * 0.5;
  const maxRoadY = AVENUE_YS[AVENUE_YS.length - 1]! + GAME_CONFIG.ROAD_WIDTH * 0.5;
  for (const ax of AVENUE_XS) {
    ctx.fillRect(toX(ax) - rwX / 2, toY(0), rwX, maxRoadY * sy);
  }
  for (const ay of AVENUE_YS) {
    ctx.fillRect(toX(0), toY(ay) - rwY / 2, maxRoadX * sx, rwY);
  }

  // Localhost residential driveway & Transport speedway connector
  const alleyH = Math.max(2.5, 58 * sy);
  ctx.fillRect(toX(280), toY(760) - alleyH / 2, (1420 - 280) * sx, alleyH);
  ctx.fillRect(toX(280), toY(1950) - rwY * 0.45, (1420 - 280) * sx, rwY * 0.9);

  // 3D buildings footprint
  ctx.fillStyle = '#536475';
  for (const b of RFC_CITY_LAYOUT.buildings) {
    ctx.fillRect(
      toX(b.x - b.w / 2),
      toY(b.y - b.h / 2),
      Math.max(2, b.w * sx),
      Math.max(2, b.h * sy),
    );
  }

  // Tunnel highlight
  const t = RFC_CITY_LAYOUT.tunnel;
  ctx.fillStyle = '#57d6e6';
  ctx.globalAlpha = 0.55;
  ctx.fillRect(toX(t.x - t.w / 2), toY(t.y - t.h / 2), t.w * sx, t.h * sy);
  ctx.globalAlpha = 1;

  // 451 legal blocks: restricted areas shown in red so the GPS detour makes sense
  for (const z of activeAvoidZones(snap.activeMission)) {
    ctx.fillStyle = 'rgba(239, 68, 68, 0.32)';
    ctx.fillRect(toX(z.x), toY(z.y), z.w * sx, z.h * sy);
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = detailed ? 2 : 1.4;
    ctx.strokeRect(toX(z.x), toY(z.y), z.w * sx, z.h * sy);
  }

  // GPS Road-Following Navigator Route (drawn cleanly over roads & under player/target markers)
  if (route) {
    drawGpsRoute(ctx, route, toX, toY, detailed, snap.settings.reducedMotion);
  }

  // Vehicle dots (patrols flash red/cyan!)
  for (const v of snap.vehicleDots) {
    const vx = toX(v.x);
    const vy = toY(v.y);
    if (vx < -6 || vx > w + 6 || vy < -6 || vy > h + 6) continue;
    if (v.isPatrol) {
      ctx.fillStyle = snap.wantedStars > 0 ? '#ef6363' : '#57d6e6';
      const pSize = detailed ? 5 : gpsZoomed ? 4 : 3;
      ctx.fillRect(vx - pSize / 2, vy - pSize / 2, pSize, pSize);
      continue;
    }
    ctx.fillStyle = v.isTraffic ? '#9fb0bf' : v.color;
    const size = detailed ? 3.5 : gpsZoomed ? 3 : 2;
    ctx.fillRect(vx - size / 2, vy - size / 2, size, size);
  }

  // Detailed district & POI labels on full map [M]
  if (detailed) {
    ctx.font = 'bold 11px Cascadia Mono, Consolas, monospace';
    ctx.textAlign = 'center';
    for (const d of RFC_CITY_LAYOUT.districts) {
      const cx = toX(d.x + d.w / 2);
      const cy = toY(d.y) + 16;
      ctx.fillStyle = d.color;
      ctx.fillText(d.name, cx, cy);
    }

    // Secondary waterfront sub-label so the southern Port 80 Harbor Promenade reads clearly
    ctx.fillStyle = '#3ec6d6';
    ctx.globalAlpha = 0.85;
    ctx.fillText('HARBOR PROMENADE', toX(4490), toY(1340) + 16);
    ctx.globalAlpha = 1;

    ctx.font = '10px Cascadia Mono, Consolas, monospace';
    for (const spot of RFC_CITY_LAYOUT.interactiveSpots) {
      const lx = toX(spot.x);
      const ly = toY(spot.y);
      ctx.fillStyle = '#57d6e6';
      ctx.beginPath();
      ctx.arc(lx, ly, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f4eee3';
      // Offset crowded neighbours below their dot so labels never overlap (DNS phone vs kiosk, tuning shop vs garage)
      const labelBelow = spot.id === 'spot-phone-dns' || spot.id === 'spot-garage-shop';
      const labelY = labelBelow ? ly + 13 : ly - 7;
      ctx.fillText(spot.label, lx, labelY);
    }
  }

  // Ringing phone booths: pulsing gold "pick me up" markers (only exist while no draft is active)
  if (snap.ringingPhones.length > 0) {
    const nowMs = typeof performance !== 'undefined' ? performance.now() : 0;
    const wave = snap.settings.reducedMotion ? 0 : (Math.sin(nowMs * 0.008) + 1) / 2;
    for (const ph of snap.ringingPhones) {
      const phx = toX(ph.x);
      const phy = toY(ph.y);
      if (phx < -8 || phx > w + 8 || phy < -8 || phy > h + 8) continue;
      ctx.strokeStyle = '#ffd84d';
      ctx.lineWidth = detailed ? 2 : 1.6;
      ctx.beginPath();
      ctx.arc(phx, phy, (detailed ? 6 : 4) + wave * (detailed ? 4 : 3), 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#ffd84d';
      ctx.beginPath();
      ctx.arc(phx, phy, detailed ? 3 : 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Active mission target beacon (or clamped radar-edge pointer when off-screen in zoomed GPS mode!)
  if (activeWp) {
    const wx = toX(activeWp.x);
    const wy = toY(activeWp.y);
    const inBounds = wx >= 8 && wx <= w - 8 && wy >= 8 && wy <= h - 8;

    if (inBounds) {
      ctx.strokeStyle = '#ffd84d';
      ctx.lineWidth = detailed ? 2.5 : 2.2;
      ctx.beginPath();
      ctx.arc(wx, wy, detailed ? 10 : 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#ef6363';
      ctx.beginPath();
      ctx.arc(wx, wy, detailed ? 4.5 : 3.5, 0, Math.PI * 2);
      ctx.fill();
      if (detailed) {
        ctx.font = 'bold 11px Cascadia Mono, Consolas, monospace';
        ctx.fillStyle = '#f4d35e';
        ctx.textAlign = 'center';
        ctx.fillText(`★ ${activeWp.label}`, wx, wy - 14);
      }
    } else if (gpsZoomed) {
      // Clamp glowing destination arrow onto the minimap rim pointing toward target
      const px = toX(snap.playerX);
      const py = toY(snap.playerY);
      const ang = Math.atan2(wy - py, wx - px);
      const edgeX = clamp(wx, 10, w - 10);
      const edgeY = clamp(wy, 10, h - 10);
      ctx.save();
      ctx.translate(edgeX, edgeY);
      ctx.rotate(ang);
      ctx.fillStyle = '#ffd84d';
      ctx.strokeStyle = '#0c1219';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(7, 0);
      ctx.lineTo(-5, -5);
      ctx.lineTo(-2.5, 0);
      ctx.lineTo(-5, 5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  // Player directional marker (crisp dark outline so it stands out over bright GPS lines!)
  const px = toX(snap.playerX);
  const py = toY(snap.playerY);
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(snap.playerAngle);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#0b1016';
  ctx.lineWidth = 2;
  ctx.beginPath();
  const r = detailed ? 7.5 : gpsZoomed ? 6.5 : 5;
  ctx.moveTo(r, 0);
  ctx.lineTo(-r * 0.78, -r * 0.68);
  ctx.lineTo(-r * 0.4, 0);
  ctx.lineTo(-r * 0.78, r * 0.68);
  ctx.closePath();
  ctx.stroke();
  ctx.fillStyle = '#ffd84d';
  ctx.fill();
  ctx.restore();

  // Compact GPS mode pill on the corner minimap during missions
  if (gpsZoomed) {
    ctx.fillStyle = 'rgba(10, 16, 24, 0.86)';
    ctx.strokeStyle = 'rgba(255, 216, 77, 0.85)';
    ctx.lineWidth = 1;
    ctx.fillRect(6, 6, 46, 15);
    ctx.strokeRect(6, 6, 46, 15);
    ctx.font = 'bold 9px Cascadia Mono, Consolas, monospace';
    ctx.fillStyle = '#ffd84d';
    ctx.textAlign = 'left';
    ctx.fillText('● GPS', 11, 16.5);
  }

  return route;
}
