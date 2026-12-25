import Phaser from 'phaser';
import { ASSET_KEYS } from '../assets/AssetManifest';
import { generateProceduralAssets } from '../assets/ProceduralArt';
import type { RadioEngine } from '../audio/RadioEngine';
import type { SynthAudio } from '../audio/SynthAudio';
import { GAME_CONFIG } from '../core/Config';
import { resetVirtualInput, virtualInput } from '../core/VirtualInput';
import { getVehicleSpecById, loadDialogues, loadVehicleSpecs } from '../core/ContentLoader';
import type { CheatCode, EventBus } from '../core/EventBus';
import type { GameStore } from '../core/GameStore';
import type { SaveSystem } from '../core/SaveSystem';
import type { AchievementSystem } from '../systems/AchievementSystem';
import type { ChaosSystem } from '../systems/ChaosSystem';
import type { CheatEngine } from '../systems/CheatEngine';
import type { DispatcherSystem } from '../systems/DispatcherSystem';
import { generateCourierJob, type CourierJobPlan } from '../systems/CourierJobSystem';
import type { EconomySystem } from '../systems/EconomySystem';
import type { MissionEngine } from '../systems/MissionEngine';
import { activeAvoidZones } from '../systems/MissionEngine';
import { isPlayerAtFault } from '../systems/PatrolTactics';
import { applyUpgrades, type ProgressionSystem } from '../systems/ProgressionSystem';
import type { RfcDexSystem } from '../systems/RfcDexSystem';
import type { SpontaneousEventSystem } from '../systems/SpontaneousEventSystem';
import type { WantedSystem } from '../systems/WantedSystem';
import { Building3DRenderer } from './Building3DRenderer';
import {
  computeShorelineSegments,
  findDistrictAt,
  getSurfaceType,
  isPointInWater,
  RFC_CITY_LAYOUT,
  spotWorksFromVehicle,
  type InteractiveSpot,
} from './CityMap';
import {
  calculateImpactDamage,
  isPointInOrientedBox,
  SAND_SPEED_FACTOR,
  type DriveInput,
} from './DrivingPhysics';
import { COLLISION_CAT, PlayerEntity } from './entities/PlayerEntity';
import { VehicleEntity } from './entities/VehicleEntity';
import { calculatePlayerVehicleHitDamage } from './FootPhysics';
import { AVENUE_XS, AVENUE_YS, RoadGraph } from './RoadGraph';
import { NpcManager } from './systems/NpcManager';
import { PatrolManager } from './systems/PatrolManager';
import { TrafficManager } from './systems/TrafficManager';

interface RampZone {
  x: number;
  y: number;
  radius: number;
}

interface HydrantProp {
  sprite: Phaser.Physics.Matter.Image;
  broken: boolean;
  emitter?: Phaser.GameObjects.Particles.ParticleEmitter;
}

export interface WorldSceneServices {
  bus: EventBus;
  store: GameStore;
  save: SaveSystem;
  audio: SynthAudio;
  radio: RadioEngine;
  wanted: WantedSystem;
  chaos: ChaosSystem;
  economy: EconomySystem;
  cityEvents: SpontaneousEventSystem;
  rfcDex: RfcDexSystem;
  achievements: AchievementSystem;
  cheats: CheatEngine;
  missions: MissionEngine;
  dispatcher: DispatcherSystem;
  progression: ProgressionSystem;
}

interface PhoneRing {
  spot: InteractiveSpot;
  ring: Phaser.GameObjects.Arc;
  label: Phaser.GameObjects.Text;
  ringing: boolean;
}

interface RfcBeacon {
  rfcNumber: number;
  x: number;
  y: number;
  ring: Phaser.GameObjects.Arc;
  label: Phaser.GameObjects.Text;
  collected: boolean;
}

const RFC_BEACON_SPOTS: readonly { rfcNumber: number; x: number; y: number }[] = [
  { rfcNumber: 8200, x: 1090, y: 690 }, // Outside ::1 FLATS
  { rfcNumber: 2119, x: 1210, y: 760 }, // Localhost East shortcut alley
  { rfcNumber: 8174, x: 1840, y: 985 }, // DNS Square SW corner
  { rfcNumber: 9110, x: 3190, y: 715 }, // Hidden courtyard beside 404 Store
  { rfcNumber: 1149, x: 2010, y: 1950 }, // Packet Park central pond bridge
  { rfcNumber: 7282, x: 3190, y: 1880 }, // IETF Campus courtyard
  { rfcNumber: 9000, x: 4520, y: 580 }, // Port 80 Waterfront wooden pier
  { rfcNumber: 768, x: 3195, y: 3340 }, // SYN-ACK Beach pier tip!
];

const GARAGE_PAINT_PALETTE: readonly { name: string; hex: number; css: string }[] = [
  { name: 'CYBER CYAN', hex: 0x4cc9f0, css: '#4cc9f0' },
  { name: 'SYNTH MAGENTA', hex: 0xf72585, css: '#f72585' },
  { name: 'PACKET LIME', hex: 0x69d18c, css: '#69d18c' },
  { name: 'RFC GOLD', hex: 0xf4d35e, css: '#f4d35e' },
  { name: 'STANDARDS WHITE', hex: 0xf8f9fa, css: '#f8f9fa' },
];

export class WorldScene extends Phaser.Scene {
  private readonly services: WorldSceneServices;
  private readonly dialogues = loadDialogues();
  private roadGraph!: RoadGraph;
  private trafficManager!: TrafficManager;
  private patrolManager!: PatrolManager;
  private npcManager!: NpcManager;

  private player!: PlayerEntity;
  private parkedVehicles: VehicleEntity[] = [];
  private activeVehicle: VehicleEntity | null = null;
  private buildingRenderer!: Building3DRenderer;
  private ramps: RampZone[] = [];
  private phoneRings: PhoneRing[] = [];
  private phoneRingSoundMs = 0;
  private dynamicProps: Phaser.Physics.Matter.Image[] = [];
  private hydrants: HydrantProp[] = [];
  private beacons: RfcBeacon[] = [];
  private waterTiles: Phaser.GameObjects.TileSprite[] = [];
  private missionRing!: Phaser.GameObjects.Arc;
  private missionLabel!: Phaser.GameObjects.Text;
  private missionZoneRect!: Phaser.GameObjects.Rectangle;
  private missionZoneLabel!: Phaser.GameObjects.Text;
  private humHornCooldownMs = 0;
  private ipv6Labels: Phaser.GameObjects.Text[] = [];
  private pulseClockMs = 0;
  private simulationPaused = false;
  private skidPool: Phaser.GameObjects.Image[] = [];
  private skidWriteIdx = 0;
  private smokeEmitter!: Phaser.GameObjects.Particles.ParticleEmitter;
  private sparkEmitter!: Phaser.GameObjects.Particles.ParticleEmitter;
  private waterEmitter!: Phaser.GameObjects.Particles.ParticleEmitter;
  private sandEmitter!: Phaser.GameObjects.Particles.ParticleEmitter;
  private grassEmitter!: Phaser.GameObjects.Particles.ParticleEmitter;

  private keys!: {
    w: Phaser.Input.Keyboard.Key;
    a: Phaser.Input.Keyboard.Key;
    s: Phaser.Input.Keyboard.Key;
    d: Phaser.Input.Keyboard.Key;
    space: Phaser.Input.Keyboard.Key;
    shift: Phaser.Input.Keyboard.Key;
    f: Phaser.Input.Keyboard.Key;
    enter: Phaser.Input.Keyboard.Key;
    e: Phaser.Input.Keyboard.Key;
    h: Phaser.Input.Keyboard.Key;
    q: Phaser.Input.Keyboard.Key;
    r: Phaser.Input.Keyboard.Key;
    y: Phaser.Input.Keyboard.Key;
    cursors: Phaser.Types.Input.Keyboard.CursorKeys;
  };

  private accumulatorMs = 0;
  private camFocusX = RFC_CITY_LAYOUT.playerStart.x;
  private camFocusY = RFC_CITY_LAYOUT.playerStart.y;
  private hudSyncTimerMs = 0;
  private lastImpactSoundMs = 0;
  private currentDistrictId = 'localhost';
  private dnsLookupIndex = 0;
  private cafeIndex = 0;
  private garageCooldownMs = 0;
  private garagePaintIndex = 0;
  private bustedFreezeMs = 0;
  private koFreezeMs = 0;
  private prevWantedStars = 0;
  private recentIntersections: string[] = [];
  private lastIntersectionId: string | null = null;
  private routingLoopCooldownMs = 0;
  private inputPaused = false;
  private stealth404Ms = 0;
  private wantedImmunityMs = 0;
  private ipv6PlatesEnabled = false;
  private retroTerminalEnabled = false;
  private speedMilestoneFired = false;
  private swimRippleMs = 0;
  private carSurfBonusCooldownMs = 0;

  constructor(services: WorldSceneServices) {
    super({ key: 'WorldScene' });
    this.services = services;
  }

  create(): void {
    const vehicleSpecs = loadVehicleSpecs();
    generateProceduralAssets(this, vehicleSpecs);
    this.roadGraph = new RoadGraph();

    this.matter.world.setBounds(
      40,
      40,
      GAME_CONFIG.WORLD_WIDTH - 80,
      GAME_CONFIG.WORLD_HEIGHT - 80,
      64,
      true,
      true,
      true,
      true,
    );

    this.buildRfcCityEnvironment();
    this.setupDecalsAndParticles();
    this.spawnParkedVehiclesAndPlayer();
    this.syncAllVehicleUpgrades();
    this.services.bus.on('upgrade:purchased', () => this.syncAllVehicleUpgrades());
    this.spawnInteractiveProps();
    this.spawnRfcBeacons();
    this.setupLivingSystems();
    this.setupCollisions();
    this.setupControls();

    this.camFocusX = this.player.x;
    this.camFocusY = this.player.y;
    this.cameras.main.setBounds(0, 0, GAME_CONFIG.WORLD_WIDTH, GAME_CONFIG.WORLD_HEIGHT);
    this.cameras.main.setZoom(GAME_CONFIG.CAMERA_ZOOM_FOOT);
    this.cameras.main.centerOn(this.camFocusX, this.camFocusY);

    this.services.bus.on('world:reset', () => {
      this.resetToLocalhost();
    });

    this.services.bus.on('wanted:changed', ({ stars, label }) => {
      if (stars > this.prevWantedStars) {
        this.services.audio.playWantedUp();
        this.services.bus.emit('toast:show', {
          message: `★ ${'★'.repeat(stars)}${'☆'.repeat(5 - stars)} ${label}`,
        });
      }
      this.prevWantedStars = stars;
    });

    this.services.bus.on('wanted:busted', () => {
      this.services.audio.playBusted();
      this.bustedFreezeMs = 2600;
      this.services.audio.updateDrivingLoop(false, 0, 0);
      this.services.audio.updateSiren(false, 0, 16);
    });

    this.services.bus.on('chaos:banked', ({ totalPoints, cashAwarded }) => {
      this.services.audio.playComboBank();
      this.services.store.patch({
        records: { ...this.services.save.getData().records },
      });
      this.services.bus.emit('toast:show', {
        message: `CHAOS COMBO BANKED: ${totalPoints.toLocaleString('en-US')} PTS (+$${cashAwarded})`,
      });
    });

    this.services.bus.on('city_event:started', ({ id }) => {
      this.buildingRenderer.setDnsScrambled(id === 'dns_failure');
      this.npcManager.setPigeonTakeover(id === 'pigeon_takeover');
      this.trafficManager.setPacketStorm(id === 'packet_storm');
      this.trafficManager.setRoutingLoop(id === 'routing_loop');
    });

    this.services.bus.on('city_event:ended', () => {
      this.buildingRenderer.setDnsScrambled(false);
      this.npcManager.setPigeonTakeover(false);
      this.trafficManager.setPacketStorm(false);
      this.trafficManager.setRoutingLoop(false);
    });

    this.services.bus.on('rfc:discovered', () => {
      this.services.audio.playDiscovery();
      const prog = this.services.rfcDex.getProgress();
      this.services.store.patch({ rfcsDiscovered: prog.discovered, rfcsTotal: prog.total });
      this.syncBeaconVisibility();
    });

    this.services.bus.on('achievement:unlocked', () => {
      this.services.audio.playDiscovery();
      const prog = this.services.achievements.getProgress();
      this.services.store.patch({
        achievementsUnlocked: prog.unlocked,
        achievementsTotal: prog.total,
      });
    });

    this.services.bus.on('radio:changed', ({ stationName, ticker }) => {
      this.services.store.patch({ radioStationName: stationName, radioTicker: ticker });
    });

    this.services.bus.on('cheat:executed', ({ code }) => {
      this.applyCheatCode(code);
    });

    this.services.bus.on('mission:completed', () => {
      this.services.audio.playDiscovery();
      this.syncMissionSnapshot();
    });
    this.services.bus.on('mission:started', () => this.syncMissionSnapshot());
    this.services.bus.on('mission:updated', () => this.syncMissionSnapshot());
    this.services.bus.on('mission:failed', () => this.syncMissionSnapshot());
    this.services.bus.on('mission:abandoned', () => this.syncMissionSnapshot());

    this.input.keyboard?.on('keydown', () => this.services.audio.unlock());
    this.input.on('pointerdown', () => this.services.audio.unlock());

    this.setInputPaused(true);
    this.services.bus.emit('toast:show', {
      message: 'WELCOME TO RFC CITY · [J] MISSIONS · [TAB] RFC DEX · [`] CONSOLE · [R] RADIO',
    });
  }

  public getCurrentVehicleId(): string | null {
    return this.activeVehicle?.spec.id ?? null;
  }

  public getCurrentDistrictId(): string {
    return this.currentDistrictId;
  }

  /** Where the player (or their car) currently is; used as the start point of "return to start" drafts. */
  public getCurrentPosition(): { x: number; y: number } {
    return this.activeVehicle
      ? { x: this.activeVehicle.x, y: this.activeVehicle.y }
      : { x: this.player.x, y: this.player.y };
  }

  private syncMissionSnapshot(): void {
    const active = this.services.missions.getActiveMission();
    this.services.store.patch({
      activeMission: active,
      missionsCompletedCount: this.services.missions.getCompletedMissionIds().length,
      missionsTotalCount: this.services.missions.getCatalog().length,
    });

    // 451 "legal block": a red restricted area drawn on the street while the draft is running
    const zone = activeAvoidZones(active)[0];
    if (zone) {
      this.missionZoneRect
        .setPosition(zone.x + zone.w / 2, zone.y + zone.h / 2)
        .setSize(zone.w, zone.h)
        .setVisible(true);
      this.missionZoneLabel
        .setPosition(zone.x + zone.w / 2, zone.y + zone.h / 2)
        .setVisible(true);
    } else {
      this.missionZoneRect.setVisible(false);
      this.missionZoneLabel.setVisible(false);
    }
    if (active?.activeWaypoint) {
      const wp = active.activeWaypoint.waypoint;
      this.missionRing.setPosition(wp.x, wp.y).setRadius(Math.min(54, wp.radius * 0.65)).setVisible(true);
      this.missionLabel.setPosition(wp.x, wp.y - 46).setText(`★ ${wp.label}`).setVisible(true);
    } else {
      this.missionRing.setVisible(false);
      this.missionLabel.setVisible(false);
    }
  }

  public setInputPaused(paused: boolean, freezeSimulation = false): void {
    this.inputPaused = paused;
    this.simulationPaused = freezeSimulation;
    const keyboard = this.input.keyboard;
    if (keyboard) {
      // A key released while a window is open may never report it, so forget what was held.
      keyboard.resetKeys();
      keyboard.enabled = !paused;
      // With a window open, Enter, Space and the arrows belong to its buttons and fields.
      if (paused) keyboard.disableGlobalCapture();
      else keyboard.enableGlobalCapture();
    }
    resetVirtualInput();
    if (this.matter?.world) {
      if (freezeSimulation) {
        this.matter.world.pause();
        this.services.audio.updateDrivingLoop(false, 0, 0);
        this.services.audio.updateSiren(false, 0, 16);
      } else {
        this.matter.world.resume();
      }
    }
  }

  private getAllVehicles(): VehicleEntity[] {
    return [
      ...this.parkedVehicles,
      ...this.trafficManager.getTrafficVehicles(),
      ...this.patrolManager.getPatrolVehicles(),
    ];
  }

  private buildRfcCityEnvironment(): void {
    const w = GAME_CONFIG.WORLD_WIDTH;
    const h = GAME_CONFIG.WORLD_HEIGHT;
    const rw = GAME_CONFIG.ROAD_WIDTH;

    // 1. Base GTA 1 sandstone sidewalk ground across the entire expanded city
    this.add.tileSprite(w / 2, h / 2, w, h, ASSET_KEYS.TILE_SIDEWALK).setDepth(0);

    // 2. Varied District Biomes (Suburbs, Civic Plaza, Industrial Yards, Lush Park, Golden Beach, Harbor Water, Wooden Piers)
    // Localhost leafy residential lawns + driveway apron
    this.add.tileSprite(850, 810, 960, 880, ASSET_KEYS.TILE_GRASS).setDepth(1).setAlpha(0.75);
    this.add.tileSprite(715, 760, 440, 260, ASSET_KEYS.TILE_ASPHALT).setDepth(2);

    // DNS Square checkerboard civic plaza
    this.add.tileSprite(2010, 810, 980, 880, ASSET_KEYS.TILE_PLAZA).setDepth(1);

    // Industrial concrete yards (Transport District & BGP Container Yard)
    for (const ind of RFC_CITY_LAYOUT.industrialAreas) {
      this.add
        .tileSprite(ind.x + ind.w / 2, ind.y + ind.h / 2, ind.w, ind.h, ASSET_KEYS.TILE_INDUSTRIAL)
        .setDepth(1);
    }

    // Golden beach sand (SYN-ACK Beach & Lighthouse Cove)
    for (const sand of RFC_CITY_LAYOUT.sandAreas) {
      this.add
        .tileSprite(sand.x + sand.w / 2, sand.y + sand.h / 2, sand.w, sand.h, ASSET_KEYS.TILE_SAND)
        .setDepth(1);
    }

    // Shimmering waterfront bay ocean water + crisp seawall/foam edge
    this.waterTiles = [];
    for (const wat of RFC_CITY_LAYOUT.waterAreas) {
      const wt = this.add
        .tileSprite(wat.x + wat.w / 2, wat.y + wat.h / 2, wat.w, wat.h, ASSET_KEYS.TILE_WATER)
        .setDepth(1);
      // Anchor the wave pattern to world coordinates so adjoining blocks read as one continuous sea
      wt.setTilePosition(wat.x, wat.y);
      this.waterTiles.push(wt);
    }
    // Foam only where the sea meets land, never along the seam between two blocks of water
    const waterTrim = this.add.graphics().setDepth(2);
    waterTrim.lineStyle(5, 0x8ef2ff, 0.55);
    for (const s of computeShorelineSegments(RFC_CITY_LAYOUT.waterAreas, { width: w, height: h })) {
      const capX = s.y1 === s.y2 ? 2.5 : 0;
      const capY = s.x1 === s.x2 ? 2.5 : 0;
      waterTrim.lineBetween(s.x1 - capX, s.y1 - capY, s.x2 + capX, s.y2 + capY);
    }

    // Packet Park lush green lawns + central scenic pond + vibrant flowerbeds + paths
    const park = RFC_CITY_LAYOUT.parkArea;
    this.add
      .tileSprite(park.x + park.w / 2, park.y + park.h / 2, park.w, park.h, ASSET_KEYS.TILE_GRASS)
      .setDepth(1);

    const paths = this.add.graphics().setDepth(2);
    paths.lineStyle(48, 0x9c9b82, 1);
    paths.lineBetween(park.x, park.y + park.h / 2, park.x + park.w, park.y + park.h / 2);
    paths.lineBetween(park.x + park.w / 2, park.y, park.x + park.w / 2, park.y + park.h);

    // Scenic blue pond in Packet Park
    const pond = RFC_CITY_LAYOUT.pondArea;
    const pondTile = this.add
      .tileSprite(pond.x + pond.w / 2, pond.y + pond.h / 2, pond.w, pond.h, ASSET_KEYS.TILE_WATER)
      .setDepth(2);
    this.waterTiles.push(pondTile);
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
    const pierBorder = this.add.graphics().setDepth(3);
    for (const pier of RFC_CITY_LAYOUT.pierAreas) {
      this.add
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
      this.add.tileSprite(ax, maxRoadY / 2, rw, maxRoadY, ASSET_KEYS.TILE_ASPHALT).setDepth(3);
    }
    for (const ay of AVENUE_YS) {
      this.add.tileSprite(maxRoadX / 2, ay, maxRoadX, rw, ASSET_KEYS.TILE_ASPHALT).setDepth(3);
    }

    const roadMarks = this.add.graphics().setDepth(4);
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
    const coastGfx = this.add.graphics().setDepth(4);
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
    const lampGlows = this.add.graphics().setDepth(9);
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
    const garagePad = this.add.graphics().setDepth(10);
    garagePad.fillStyle(0x69d18c, 0.28);
    garagePad.fillRect(535, 1680, 110, 70);
    garagePad.lineStyle(3, 0x8affb0, 0.95);
    garagePad.strokeRect(535, 1680, 110, 70);

    // 4. Diegetic BCP 14 Street Markings & District Signage
    this.addFloorText(715, 675, '127.0.0.1 HOME · FREE MOTOR POOL', '#e7bf6d');
    this.addFloorText(1420, 1245, 'YOU MUST STOP', '#ef6363');
    this.addFloorText(2600, 1245, 'YOU MUST STOP', '#ef6363');
    this.addFloorText(3780, 1245, 'YOU MUST STOP', '#ef6363');
    this.addFloorText(2010, 735, 'DNS SQUARE · YOU SHOULD ASK', '#57d6e6');
    this.addFloorText(2010, 1510, 'PACKET PARK · YOU MAY EXPLORE', '#d7f3e3');
    this.addFloorText(850, 1765, 'TRANSPORT SPEEDWAY · TRY ALL 4 CARS', '#f4d35e');
    this.addFloorText(590, 1715, '200 OK REPAIR / RESPRAY', '#8affb0');
    this.addFloorText(3190, 1915, 'IETF CAMPUS · YOU SHOULD DRINK COFFEE', '#57d6e6');
    this.addFloorText(850, 3050, 'BGP CONTAINER YARD · DRIFT ARENA', '#f4d35e');
    this.addFloorText(3195, 2860, 'SYN-ACK BEACH · YOU MAY SURF', '#f4eee3');
    this.addFloorText(4520, 580, 'PORT 80 PIER', '#f4eee3');

    // 5. True GTA 1 Perspective 3D Buildings
    this.buildingRenderer = new Building3DRenderer(this, RFC_CITY_LAYOUT.buildings);

    // 6. RFC Tunnel (wide smooth-glide interior walls flush with visual canopy, friction: 0!)
    const t = RFC_CITY_LAYOUT.tunnel;
    const wallFilter = {
      category: COLLISION_CAT.WALL,
      mask: COLLISION_CAT.WALL | COLLISION_CAT.VEHICLE | COLLISION_CAT.PROP | COLLISION_CAT.PLAYER,
    };
    this.matter.add.rectangle(t.x, t.y - t.h / 2 + 6, t.w, 12, {
      isStatic: true,
      friction: 0,
      frictionStatic: 0,
      restitution: 0.25,
      label: 'tunnel:wall',
      collisionFilter: wallFilter,
    });
    this.matter.add.rectangle(t.x, t.y + t.h / 2 - 6, t.w, 12, {
      isStatic: true,
      friction: 0,
      frictionStatic: 0,
      restitution: 0.25,
      label: 'tunnel:wall',
      collisionFilter: wallFilter,
    });
    this.add.rectangle(t.x, t.y, t.w, t.h - 24, 0x121820, 0.72).setDepth(4);
    this.add
      .rectangle(t.x, t.y, t.w, t.h, 0x263442, 0.96)
      .setStrokeStyle(4, 0x57d6e6, 0.65)
      .setDepth(55);
    // Keep tunnel roof label right before border roadblocks
    const tunnelRoof = RFC_CITY_LAYOUT.tunnel;
    this.add
      .text(tunnelRoof.x, tunnelRoof.y, tunnelRoof.label, {
        fontFamily: 'Cascadia Mono, Consolas, monospace',
        fontSize: '13px',
        fontStyle: 'bold',
        color: '#57d6e6',
      })
      .setOrigin(0.5)
      .setDepth(56);

    // 7. Solid red-and-white roadblocks at all 18 world-border street stubs!
    this.spawnBorderRoadblocks();
  }

  private spawnBorderRoadblocks(): void {
    const w = GAME_CONFIG.WORLD_WIDTH;
    const h = GAME_CONFIG.WORLD_HEIGHT;
    const wallFilter = {
      category: COLLISION_CAT.WALL,
      mask: COLLISION_CAT.WALL | COLLISION_CAT.VEHICLE | COLLISION_CAT.PROP | COLLISION_CAT.PLAYER,
    };

    const placeHorizontalBlock = (cx: number, cy: number, signOffsetY: number) => {
      // Solid full-road static barrier across the 140px avenue width (friction: 0 so cars never wedge!)
      this.matter.add.rectangle(cx, cy, 148, 22, {
        isStatic: true,
        friction: 0,
        frictionStatic: 0,
        restitution: 0.25,
        label: 'border:roadblock',
        collisionFilter: wallFilter,
      });
      for (const ox of [-44, 0, 44]) {
        this.add.image(cx + ox, cy, ASSET_KEYS.PROP_BARRICADE).setDepth(22);
      }
      this.add.image(cx - 66, cy + signOffsetY * 0.35, ASSET_KEYS.PROP_CONE).setDepth(22);
      this.add.image(cx + 66, cy + signOffsetY * 0.35, ASSET_KEYS.PROP_CONE).setDepth(22);
      this.addFloorText(cx, cy + signOffsetY, '403 FORBIDDEN · CITY LIMIT', '#ef6363');
    };

    const placeVerticalBlock = (cx: number, cy: number, signOffsetX: number) => {
      this.matter.add.rectangle(cx, cy, 22, 148, {
        isStatic: true,
        friction: 0,
        frictionStatic: 0,
        restitution: 0.25,
        label: 'border:roadblock',
        collisionFilter: wallFilter,
      });
      for (const oy of [-44, 0, 44]) {
        this.add
          .image(cx, cy + oy, ASSET_KEYS.PROP_BARRICADE)
          .setRotation(Math.PI / 2)
          .setDepth(22);
      }
      this.add.image(cx + signOffsetX * 0.28, cy - 66, ASSET_KEYS.PROP_CONE).setDepth(22);
      this.add.image(cx + signOffsetX * 0.28, cy + 66, ASSET_KEYS.PROP_CONE).setDepth(22);
      this.addFloorText(cx + signOffsetX, cy, '403 FORBIDDEN\nCITY LIMIT', '#ef6363');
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
    const buoyGfx = this.add.graphics().setDepth(12);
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
    this.addFloorText(w - 210, 1950, '403 OPEN OCEAN\nEAST BOUNDARY', '#d8f8ff');
    this.addFloorText(2600, h - 135, '403 OPEN OCEAN · SOUTH BOUNDARY', '#d8f8ff');
  }

  private addFloorText(x: number, y: number, text: string, color: string): void {
    // Depth 10 sits cleanly ABOVE building cast shadows (depth 8) with crisp outline for readability
    this.add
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

  private setupDecalsAndParticles(): void {
    // GPU-safe pooled skidmark ring buffer (zero giant framebuffer VRAM limit!)
    this.skidPool = [];
    for (let i = 0; i < GAME_CONFIG.MAX_SKID_DECALS; i++) {
      const mark = this.add
        .image(0, 0, ASSET_KEYS.FX_SKID)
        .setDepth(6)
        .setAlpha(0.48)
        .setVisible(false);
      this.skidPool.push(mark);
    }
    this.skidWriteIdx = 0;

    this.smokeEmitter = this.add
      .particles(0, 0, ASSET_KEYS.FX_SMOKE, {
        lifespan: { min: 260, max: 460 },
        speed: { min: 10, max: 32 },
        scale: { start: 0.9, end: 2.2 },
        alpha: { start: 0.5, end: 0 },
        emitting: false,
      })
      .setDepth(19);

    this.sparkEmitter = this.add
      .particles(0, 0, ASSET_KEYS.FX_SPARK, {
        lifespan: { min: 140, max: 280 },
        speed: { min: 60, max: 190 },
        scale: { start: 1.2, end: 0.2 },
        alpha: { start: 1, end: 0 },
        emitting: false,
      })
      .setDepth(35);

    this.waterEmitter = this.add
      .particles(0, 0, ASSET_KEYS.FX_WATER, {
        lifespan: { min: 260, max: 520 },
        speed: { min: 35, max: 145 },
        scale: { start: 1.3, end: 0.3 },
        alpha: { start: 0.9, end: 0 },
        emitting: false,
      })
      .setDepth(36);

    this.sandEmitter = this.add
      .particles(0, 0, ASSET_KEYS.FX_SMOKE, {
        lifespan: { min: 220, max: 420 },
        speed: { min: 14, max: 44 },
        scale: { start: 0.85, end: 1.9 },
        alpha: { start: 0.52, end: 0 },
        tint: 0xe6c885,
        emitting: false,
      })
      .setDepth(19);

    this.grassEmitter = this.add
      .particles(0, 0, ASSET_KEYS.FX_SMOKE, {
        lifespan: { min: 200, max: 380 },
        speed: { min: 12, max: 38 },
        scale: { start: 0.75, end: 1.6 },
        alpha: { start: 0.45, end: 0 },
        tint: 0x7bc286,
        emitting: false,
      })
      .setDepth(19);
  }

  private spawnParkedVehiclesAndPlayer(): void {
    this.parkedVehicles = RFC_CITY_LAYOUT.parkedVehicles.map((spawn) => {
      const spec = getVehicleSpecById(spawn.vehicleId);
      return new VehicleEntity(this, spec, spawn.x, spawn.y, spawn.angleRad);
    });

    this.player = new PlayerEntity(
      this,
      RFC_CITY_LAYOUT.playerStart.x,
      RFC_CITY_LAYOUT.playerStart.y,
    );
  }

  private spawnInteractiveProps(): void {
    // Ramps
    for (const r of RFC_CITY_LAYOUT.ramps) {
      this.add.image(r.x, r.y, ASSET_KEYS.PROP_RAMP).setRotation(r.angleRad).setDepth(7);
      this.ramps.push({ x: r.x, y: r.y, radius: 34 });
    }

    // Landmark sprites for interactive spots
    for (const spot of RFC_CITY_LAYOUT.interactiveSpots) {
      if (spot.kind === 'dns_kiosk') {
        this.add.image(spot.x, spot.y, ASSET_KEYS.PROP_DNS_KIOSK).setDepth(17);
      } else if (spot.kind === 'phone_booth') {
        this.add.image(spot.x, spot.y, ASSET_KEYS.PROP_PHONE_BOOTH).setDepth(17);
        // Ringing indicator: pulsing gold ring + label, only visible while the phone has a mission to offer
        const ring = this.add
          .circle(spot.x, spot.y, 30, 0xffd84d, 0.13)
          .setStrokeStyle(3, 0xffd84d, 0.95)
          .setDepth(16)
          .setVisible(false);
        const label = this.add
          .text(spot.x, spot.y - 40, '☎ RINGING!', {
            fontFamily: 'Cascadia Mono, Consolas, monospace',
            fontSize: '11px',
            fontStyle: 'bold',
            color: '#ffd84d',
            stroke: '#0a0f15',
            strokeThickness: 3,
            backgroundColor: 'rgba(10, 15, 22, 0.9)',
            padding: { x: 5, y: 2 },
          })
          .setOrigin(0.5)
          .setDepth(70)
          .setVisible(false);
        this.phoneRings.push({ spot, ring, label, ringing: false });
      } else if (spot.kind === 'coffee_machine') {
        this.add.image(spot.x, spot.y, ASSET_KEYS.PROP_COFFEE_MACHINE).setDepth(17);
      } else if (
        spot.kind === 'garage_shop' ||
        spot.kind === 'proxy_wash' ||
        spot.kind === 'courier_depot'
      ) {
        // Clearly marked service pads on the pavement: cyan tuning shop, violet proxy wash, amber courier depot
        const style =
          spot.kind === 'garage_shop'
            ? { tint: 0x57d6e6, text: '🔧 TUNING', color: '#9ff3ff' }
            : spot.kind === 'proxy_wash'
              ? { tint: 0xb48cff, text: '🕶 PROXY', color: '#d9c6ff' }
              : { tint: 0xf4a640, text: '📦 COURIER', color: '#ffd9a0' };
        this.add
          .rectangle(spot.x, spot.y, 76, 44, style.tint, 0.2)
          .setStrokeStyle(3, style.tint, 0.9)
          .setDepth(10);
        this.add
          .text(spot.x, spot.y, style.text, {
            fontFamily: 'Cascadia Mono, Consolas, monospace',
            fontSize: '11px',
            fontStyle: 'bold',
            color: style.color,
            stroke: '#0c1218',
            strokeThickness: 3,
          })
          .setOrigin(0.5)
          .setDepth(11);
      } else if (spot.kind === 'cafe_418' || spot.kind === 'home_127') {
        // Warm welcome doormat marker (distinct from cyan RFC collectible beacons)
        this.add
          .rectangle(spot.x, spot.y, 26, 16, 0x69d18c, 0.28)
          .setStrokeStyle(2, 0xe7bf6d, 0.85)
          .setDepth(10);
      }
    }

    // World props (with collision categories so jumping players vault over low street props!)
    const propFilter = {
      category: COLLISION_CAT.PROP,
      mask: COLLISION_CAT.WALL | COLLISION_CAT.VEHICLE | COLLISION_CAT.PROP | COLLISION_CAT.PLAYER,
    };
    const wallFilter = {
      category: COLLISION_CAT.WALL,
      mask: COLLISION_CAT.WALL | COLLISION_CAT.VEHICLE | COLLISION_CAT.PROP | COLLISION_CAT.PLAYER,
    };
    const containerTints = [0xd64545, 0x2aa198, 0xe09f3e, 0x3b78b8] as const;
    let containerIdx = 0;

    for (const p of RFC_CITY_LAYOUT.props) {
      if (p.kind === 'cone') {
        const cone = this.matter.add.image(p.x, p.y, ASSET_KEYS.PROP_CONE, undefined, {
          mass: 0.14,
          frictionAir: 0.08,
          restitution: 0.75,
          label: 'prop:cone',
          collisionFilter: propFilter,
        });
        cone.setDepth(16).setData('propType', 'cone');
        this.dynamicProps.push(cone);
      } else if (p.kind === 'crate') {
        const crate = this.matter.add.image(p.x, p.y, ASSET_KEYS.PROP_CRATE, undefined, {
          mass: 0.28,
          frictionAir: 0.09,
          restitution: 0.5,
          label: 'prop:crate',
          collisionFilter: propFilter,
        });
        crate.setDepth(16).setData('propType', 'crate');
        this.dynamicProps.push(crate);
      } else if (p.kind === 'trash') {
        const trash = this.matter.add.image(p.x, p.y, ASSET_KEYS.PROP_TRASH, undefined, {
          mass: 0.22,
          frictionAir: 0.1,
          restitution: 0.6,
          label: 'prop:trash',
          collisionFilter: propFilter,
        });
        trash.setDepth(16).setData('propType', 'trash');
        this.dynamicProps.push(trash);
      } else if (p.kind === 'hydrant') {
        const hydrantSprite = this.matter.add.image(p.x, p.y, ASSET_KEYS.PROP_HYDRANT, undefined, {
          isStatic: true,
          label: 'prop:hydrant',
          collisionFilter: propFilter,
        });
        hydrantSprite.setDepth(17);
        const prop: HydrantProp = { sprite: hydrantSprite, broken: false };
        hydrantSprite.setData('propType', 'hydrant');
        hydrantSprite.setData('hydrantRef', prop);
        this.hydrants.push(prop);
      } else if (p.kind === 'container') {
        const container = this.matter.add.image(p.x, p.y, ASSET_KEYS.PROP_CONTAINER, undefined, {
          isStatic: true,
          friction: 0,
          frictionStatic: 0,
          restitution: 0.25,
          label: 'prop:container',
          collisionFilter: wallFilter,
        });
        container
          .setRotation(p.angleRad ?? 0)
          .setTint(containerTints[containerIdx % containerTints.length]!)
          .setDepth(26);
        containerIdx += 1;
      } else if (p.kind === 'umbrella') {
        this.add.image(p.x, p.y, ASSET_KEYS.PROP_UMBRELLA).setDepth(38);
      } else if (p.kind === 'tree') {
        this.matter.add.circle(p.x, p.y, 10, {
          isStatic: true,
          label: 'prop:tree',
          collisionFilter: propFilter,
        });
        this.add.image(p.x, p.y, ASSET_KEYS.PROP_TREE).setDepth(48);
      }
    }
  }

  private spawnRfcBeacons(): void {
    this.beacons = RFC_BEACON_SPOTS.map((spot) => {
      const discovered = this.services.rfcDex.isDiscovered(spot.rfcNumber);
      const ring = this.add
        .circle(spot.x, spot.y, 14, 0x57d6e6, 0.25)
        .setStrokeStyle(2, 0xf4d35e, 0.9)
        .setDepth(15)
        .setVisible(!discovered);

      const label = this.add
        .text(spot.x, spot.y - 20, `RFC ${spot.rfcNumber}`, {
          fontFamily: 'Cascadia Mono, Consolas, monospace',
          fontSize: '10px',
          fontStyle: 'bold',
          color: '#f4d35e',
          backgroundColor: 'rgba(14, 20, 27, 0.78)',
          padding: { x: 4, y: 2 },
        })
        .setOrigin(0.5)
        .setDepth(15)
        .setVisible(!discovered);

      return {
        rfcNumber: spot.rfcNumber,
        x: spot.x,
        y: spot.y,
        ring,
        label,
        collected: discovered,
      };
    });

    // 451 legal-block zone (hidden unless a draft with an "avoid_zone" objective is running)
    this.missionZoneRect = this.add
      .rectangle(0, 0, 100, 100, 0xef4444, 0.2)
      .setStrokeStyle(4, 0xef4444, 0.85)
      .setDepth(11)
      .setVisible(false);
    this.missionZoneLabel = this.add
      .text(0, 0, '451\nUNAVAILABLE FOR\nLEGAL REASONS', {
        fontFamily: 'Cascadia Mono, Consolas, monospace',
        fontSize: '15px',
        fontStyle: 'bold',
        color: '#ffb4b4',
        stroke: '#2a0a0a',
        strokeThickness: 4,
        align: 'center',
      })
      .setOrigin(0.5)
      .setDepth(12)
      .setVisible(false);

    // Mission active waypoint visual (hidden during Free Roam!)
    this.missionRing = this.add
      .circle(0, 0, 44, 0xf4d35e, 0.16)
      .setStrokeStyle(3, 0xf4d35e, 0.95)
      .setDepth(16)
      .setVisible(false);
    this.missionLabel = this.add
      .text(0, 0, '', {
        fontFamily: 'Cascadia Mono, Consolas, monospace',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#f4d35e',
        backgroundColor: 'rgba(14, 20, 27, 0.88)',
        padding: { x: 6, y: 3 },
      })
      .setOrigin(0.5)
      .setDepth(70)
      .setVisible(false);
  }

  public syncBeaconVisibility(): void {
    for (const b of this.beacons) {
      const discovered = this.services.rfcDex.isDiscovered(b.rfcNumber);
      b.collected = discovered;
      b.ring.setVisible(!discovered);
      b.label.setVisible(!discovered);
    }
  }

  private applyCheatCode(code: CheatCode): void {
    const px = this.activeVehicle ? this.activeVehicle.x : this.player.x;
    const py = this.activeVehicle ? this.activeVehicle.y : this.player.y;

    switch (code) {
      case '127.0.0.1':
        this.resetToLocalhost();
        break;
      case '200OK':
        this.player.healFull();
        if (this.activeVehicle) {
          const wasWrecked = this.activeVehicle.isWrecked();
          this.activeVehicle.repair();
          this.services.audio.playRepair();
          this.services.bus.emit('vehicle:repaired', {
            vehicleId: this.activeVehicle.spec.id,
            integrity: this.activeVehicle.integrity,
            fromWrecked: wasWrecked,
          });
          this.spawnSpeechBubble(px, py - 28, '200 OK · REPAIRED!', '#69d18c');
        } else {
          this.services.audio.playRepair();
          this.spawnSpeechBubble(px, py - 28, '200 OK · 100% HP!', '#69d18c');
        }
        break;
      case '404':
        this.stealth404Ms = 15000;
        this.spawnSpeechBubble(px, py - 28, '404 NOT FOUND (STEALTH 15s)', '#57d6e6');
        break;
      case '418':
        for (let i = 0; i < 8; i++) {
          const ang = (i / 8) * Math.PI * 2;
          this.spawnSpeechBubble(
            px + Math.cos(ang) * 48,
            py + Math.sin(ang) * 48,
            '🫖 418 TEAPOT!',
            '#f4d35e',
          );
        }
        break;
      case 'PING':
        this.services.audio.playPingSonar();
        this.spawnSonarRing(px, py, 0x57d6e6);
        for (const b of this.beacons) {
          if (!b.collected) this.spawnSonarRing(b.x, b.y, 0xf4d35e);
        }
        break;
      case 'RFC1149':
        this.services.cityEvents.triggerEvent('pigeon_takeover');
        this.services.audio.playPigeonCoo();
        break;
      case 'IPV6':
        this.ipv6PlatesEnabled = !this.ipv6PlatesEnabled;
        if (!this.ipv6PlatesEnabled) {
          for (const lbl of this.ipv6Labels) lbl.destroy();
          this.ipv6Labels = [];
        }
        break;
      case 'REBOOT':
        this.services.wanted.clearWanted();
        this.patrolManager.resetPatrols(px, py);
        this.spawnSpeechBubble(px, py - 28, 'SYSTEM REBOOTED', '#69d18c');
        break;
      case 'MUSTNOT':
        this.wantedImmunityMs = 30000;
        this.services.wanted.clearWanted();
        this.spawnSpeechBubble(px, py - 28, 'MUST NOT CHASE (30s)', '#69d18c');
        break;
      case '1337':
        this.retroTerminalEnabled = !this.retroTerminalEnabled;
        document.getElementById('app')?.classList.toggle('mode-1337', this.retroTerminalEnabled);
        this.services.store.patch({ retroTerminalMode: this.retroTerminalEnabled });
        break;
    }

    this.services.store.patch({ cheatsUsed: this.services.cheats.hasUsedGameplayCheats() });
  }

  private spawnSonarRing(x: number, y: number, color: number): void {
    const ring = this.add.circle(x, y, 16, color, 0.08).setStrokeStyle(3, color, 0.95).setDepth(75);
    this.tweens.add({
      targets: ring,
      radius: 190,
      scaleX: 8,
      scaleY: 8,
      alpha: 0,
      duration: 1100,
      ease: 'Cubic.Out',
      onComplete: () => ring.destroy(),
    });
  }

  private setupLivingSystems(): void {
    this.npcManager = new NpcManager(this, {
      onSpeechBubble: (x, y, text, color) => this.spawnSpeechBubble(x, y, text, color),
      onPigeonFlutter: (x, y, isCourier) => {
        this.services.audio.playPigeonCoo();
        this.services.bus.emit('pigeon:spotted', { isCourier });
        if (isCourier) {
          this.spawnSpeechBubble(x, y - 16, 'RFC 1149: AVIAN CARRIER!', '#57d6e6');
          this.services.bus.emit('toast:show', {
            message: '🐦 MYSTERIOUS COURIER PIGEON SPOTTED IN PACKET PARK! (RFC 1149)',
          });
        }
      },
      onPedestrianHit: ({ archetype, vehicle, impactSpeed }) => {
        const byPlayer = vehicle === this.activeVehicle;
        this.services.audio.playPedHit();
        if (byPlayer && !this.services.store.getState().settings.reducedMotion) {
          this.cameras.main.shake(75, 0.0045);
        }
        this.services.bus.emit('npc:hit', {
          archetype,
          vehicleId: vehicle.spec.id,
          impactSpeed,
          byPlayer,
        });
      },
    });

    this.trafficManager = new TrafficManager(this, this.roadGraph, {
      onSpeechBubble: (x, y, text, color) => this.spawnSpeechBubble(x, y, text, color),
      onTrafficHorn: () => this.services.audio.playHorn(0.88),
      onDriverEjected: (x, y) => this.npcManager.spawnTemporaryPedestrian(x, y),
    });

    this.patrolManager = new PatrolManager(this, this.roadGraph, (x, y, text, color) =>
      this.spawnSpeechBubble(x, y, text, color),
    );
  }

  private setupCollisions(): void {
    this.matter.world.on(
      'collisionstart',
      (event: Phaser.Physics.Matter.Events.CollisionStartEvent) => {
        for (const pair of event.pairs) {
          const bodyA = pair.bodyA;
          const bodyB = pair.bodyB;
          const goA = bodyA.gameObject as Phaser.GameObjects.GameObject | null;
          const goB = bodyB.gameObject as Phaser.GameObjects.GameObject | null;

          const relVx = bodyA.velocity.x - bodyB.velocity.x;
          const relVy = bodyA.velocity.y - bodyB.velocity.y;
          const impactSpeed = Math.hypot(relVx, relVy);

          const vehicleA = goA?.getData('vehicle') as VehicleEntity | undefined;
          const vehicleB = goB?.getData('vehicle') as VehicleEntity | undefined;
          const propTypeA = goA?.getData('propType') as 'cone' | 'crate' | 'hydrant' | 'trash' | undefined;
          const propTypeB = goB?.getData('propType') as 'cone' | 'crate' | 'hydrant' | 'trash' | undefined;

          if (vehicleA && propTypeB === 'hydrant') {
            this.breakHydrant(goB!.getData('hydrantRef') as HydrantProp, vehicleA === this.activeVehicle);
          } else if (vehicleB && propTypeA === 'hydrant') {
            this.breakHydrant(goA!.getData('hydrantRef') as HydrantProp, vehicleB === this.activeVehicle);
          }

          if (
            (vehicleA && (propTypeB === 'cone' || propTypeB === 'crate' || propTypeB === 'trash')) ||
            (vehicleB && (propTypeA === 'cone' || propTypeA === 'crate' || propTypeA === 'trash'))
          ) {
            if (impactSpeed > 1.4 && (vehicleA === this.activeVehicle || vehicleB === this.activeVehicle)) {
              const hitType = propTypeA ?? propTypeB ?? 'cone';
              this.onPropSmashed(hitType, false, true);
              if (hitType === 'trash') {
                const gx = vehicleA ? bodyB.position.x : bodyA.position.x;
                const gy = vehicleA ? bodyB.position.y : bodyA.position.y;
                this.spawnSpeechBubble(gx, gy - 16, 'DROPPED PACKETS!', '#e7bf6d');
              }
            }
          }

          // Detect player ramming a Network Enforcement patrol cruiser. Being rammed BY one adds no heat,
          // otherwise every hit would raise the stars and make the police hit even harder.
          if (
            impactSpeed > 2.6 &&
            ((vehicleA === this.activeVehicle && vehicleB && this.patrolManager.isPatrolVehicle(vehicleB)) ||
              (vehicleB === this.activeVehicle && vehicleA && this.patrolManager.isPatrolVehicle(vehicleA)))
          ) {
            const [mine, theirs] = vehicleA === this.activeVehicle ? [bodyA, bodyB] : [bodyB, bodyA];
            const atFault = isPlayerAtFault(
              { x: mine.position.x, y: mine.position.y, vx: mine.velocity.x, vy: mine.velocity.y },
              { x: theirs.position.x, y: theirs.position.y, vx: theirs.velocity.x, vy: theirs.velocity.y },
            );
            if (atFault) this.services.bus.emit('patrol:rammed', { impactSpeed });
          }

          const hitVehicle = vehicleA ?? vehicleB;
          const otherProp = vehicleA ? propTypeB : propTypeA;
          if (hitVehicle && !otherProp && impactSpeed > 3.0) {
            const dmg = calculateImpactDamage(impactSpeed, hitVehicle.spec.mass);
            if (dmg > 0) {
              const { applied, justWrecked } = hitVehicle.applyDamage(dmg);
              if (applied > 0 && hitVehicle === this.activeVehicle) {
                this.services.bus.emit('vehicle:damaged', {
                  vehicleId: hitVehicle.spec.id,
                  amount: applied,
                  integrity: hitVehicle.integrity,
                  maxIntegrity: hitVehicle.spec.maxIntegrity,
                });
              }
              if (justWrecked) {
                this.sparkEmitter.emitParticleAt(hitVehicle.x, hitVehicle.y, 18);
                this.smokeEmitter.emitParticleAt(hitVehicle.x, hitVehicle.y, 10);
                this.services.audio.playImpact(1);
                this.spawnSpeechBubble(
                  hitVehicle.x,
                  hitVehicle.y - 30,
                  '500 INTERNAL ENGINE ERROR!',
                  '#ef6363',
                );
                if (hitVehicle === this.activeVehicle) {
                  this.services.bus.emit('vehicle:wrecked', {
                    vehicleId: hitVehicle.spec.id,
                    vehicleName: hitVehicle.spec.name,
                  });
                  this.services.bus.emit('toast:show', {
                    message: '500 ENGINE FAILURE (0%) · PRESS [Y] TO REPAIR OR [F / ENTER] TO EXIT',
                  });
                }
              }
            }

            if (hitVehicle === this.activeVehicle || vehicleA === this.activeVehicle || vehicleB === this.activeVehicle) {
              const now = this.time.now;
              if (now - this.lastImpactSoundMs > 120) {
                this.lastImpactSoundMs = now;
                this.services.audio.playImpact(impactSpeed / 10);
                const contactX = (bodyA.position.x + bodyB.position.x) * 0.5;
                const contactY = (bodyA.position.y + bodyB.position.y) * 0.5;
                this.sparkEmitter.emitParticleAt(contactX, contactY, Math.min(12, Math.ceil(impactSpeed * 1.4)));
                if (!this.services.store.getState().settings.reducedMotion) {
                  this.cameras.main.shake(90, Math.min(0.008, impactSpeed * 0.0008));
                }
              }
            }
          }
        }
      },
    );

    // Anti-wedging wall-slide helper: gently pushes vehicles outward along static wall normals
    this.matter.world.on(
      'collisionactive',
      (event: Phaser.Physics.Matter.Events.CollisionActiveEvent) => {
        for (const pair of event.pairs) {
          const bodyA = pair.bodyA;
          const bodyB = pair.bodyB;
          const goA = bodyA.gameObject as Phaser.GameObjects.GameObject | null;
          const goB = bodyB.gameObject as Phaser.GameObjects.GameObject | null;
          const vehicleA = goA?.getData('vehicle') as VehicleEntity | undefined;
          const vehicleB = goB?.getData('vehicle') as VehicleEntity | undefined;

          if (vehicleA && bodyB.isStatic) {
            const nx = pair.collision.normal.x;
            const ny = pair.collision.normal.y;
            vehicleA.sprite.setPosition(vehicleA.x - nx * 0.55, vehicleA.y - ny * 0.55);
          } else if (vehicleB && bodyA.isStatic) {
            const nx = pair.collision.normal.x;
            const ny = pair.collision.normal.y;
            vehicleB.sprite.setPosition(vehicleB.x + nx * 0.55, vehicleB.y + ny * 0.55);
          }
        }
      },
    );
  }

  private breakHydrant(hydrant: HydrantProp, byPlayer: boolean): void {
    if (hydrant.broken) return;
    hydrant.broken = true;
    hydrant.sprite.setTexture(ASSET_KEYS.PROP_HYDRANT_BROKEN);
    const body = hydrant.sprite.body as MatterJS.BodyType;
    body.isSensor = true;

    hydrant.emitter = this.add
      .particles(hydrant.sprite.x, hydrant.sprite.y, ASSET_KEYS.FX_WATER, {
        speed: { min: 45, max: 135 },
        angle: { min: 0, max: 360 },
        lifespan: { min: 280, max: 520 },
        scale: { start: 1.1, end: 0.3 },
        alpha: { start: 0.9, end: 0 },
        frequency: 28,
        quantity: 2,
      })
      .setDepth(30);

    this.services.audio.playHydrantBurst();
    this.onPropSmashed('hydrant', true, byPlayer);
    this.spawnSpeechBubble(hydrant.sprite.x, hydrant.sprite.y - 16, 'HYDRANT BURST!', '#57d6e6');
  }

  private onPropSmashed(
    propType: 'cone' | 'crate' | 'hydrant' | 'trash',
    broken: boolean,
    byPlayer: boolean,
  ): void {
    this.services.bus.emit('prop:hit', { propType, broken, byPlayer });
    // Only the player's own destruction counts toward the saved "props smashed" record
    if (!byPlayer) return;
    const next = this.services.save.update((draft) => {
      draft.records.propsSmashed += 1;
      return draft;
    });
    this.services.store.patch({ records: { ...next.records } });
  }

  private setupControls(): void {
    const kb = this.input.keyboard!;
    kb.addCapture([
      Phaser.Input.Keyboard.KeyCodes.SPACE,
      Phaser.Input.Keyboard.KeyCodes.ENTER,
      Phaser.Input.Keyboard.KeyCodes.UP,
      Phaser.Input.Keyboard.KeyCodes.DOWN,
      Phaser.Input.Keyboard.KeyCodes.LEFT,
      Phaser.Input.Keyboard.KeyCodes.RIGHT,
    ]);
    this.keys = {
      w: kb.addKey(Phaser.Input.Keyboard.KeyCodes.W),
      a: kb.addKey(Phaser.Input.Keyboard.KeyCodes.A),
      s: kb.addKey(Phaser.Input.Keyboard.KeyCodes.S),
      d: kb.addKey(Phaser.Input.Keyboard.KeyCodes.D),
      space: kb.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE),
      shift: kb.addKey(Phaser.Input.Keyboard.KeyCodes.SHIFT, false),
      f: kb.addKey(Phaser.Input.Keyboard.KeyCodes.F),
      enter: kb.addKey(Phaser.Input.Keyboard.KeyCodes.ENTER),
      e: kb.addKey(Phaser.Input.Keyboard.KeyCodes.E),
      h: kb.addKey(Phaser.Input.Keyboard.KeyCodes.H),
      q: kb.addKey(Phaser.Input.Keyboard.KeyCodes.Q),
      r: kb.addKey(Phaser.Input.Keyboard.KeyCodes.R),
      y: kb.addKey(Phaser.Input.Keyboard.KeyCodes.Y),
      cursors: kb.createCursorKeys(),
    };

    this.keys.f.on('down', () => this.toggleVehicleEntry());
    this.keys.enter.on('down', () => this.toggleVehicleEntry());
    this.keys.space.on('down', () => {
      if (!this.activeVehicle && !this.inputPaused && this.bustedFreezeMs <= 0) {
        if (this.player.tryJump()) {
          this.services.audio.playFootJump();
        }
      }
    });
    this.keys.e.on('down', () => this.handleWorldInteract());
    const triggerHorn = () => {
      if (this.activeVehicle && !this.inputPaused && this.bustedFreezeMs <= 0 && this.koFreezeMs <= 0) {
        this.services.audio.playHorn(this.activeVehicle.spec.enginePitch);
        this.services.bus.emit('vehicle:horn', { vehicleId: this.activeVehicle.spec.id });
        this.spawnSpeechBubble(this.activeVehicle.x, this.activeVehicle.y - 26, 'HONK!', '#e7bf6d');
        this.npcManager.honk(this.activeVehicle.x, this.activeVehicle.y, this.activeVehicle.rotation);
      }
    };
    this.keys.h.on('down', triggerHorn);
    // Not CTRL: holding it while walking with W would close the browser tab.
    this.keys.q.on('down', () => this.performFootPunch());
    virtualInput.onAction = (action) => {
      if (action === 'enter') {
        this.toggleVehicleEntry();
      } else if (action === 'interact') {
        this.handleWorldInteract();
      } else if (action === 'space') {
        if (!this.activeVehicle && !this.inputPaused && this.bustedFreezeMs <= 0) {
          if (this.player.tryJump()) {
            this.services.audio.playFootJump();
          }
        }
      } else if (action === 'primary') {
        if (this.activeVehicle) {
          triggerHorn();
        } else {
          this.performFootPunch();
        }
      }
    };
    // Left-click directly on the game canvas also punches while on foot
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (pointer.leftButtonDown() && !this.activeVehicle) {
        this.performFootPunch();
      }
    });
    // [R] cycles RFC City Radio (GDD §25)
    this.keys.r.on('down', () => {
      const station = this.services.radio.cycleStation();
      this.services.bus.emit('toast:show', {
        message: `📻 ${station.name} — ${this.services.radio.getCurrentTicker()}`,
      });
    });
    // [Y] emergency quick repair (also works via 503 Garage or 200OK cheat)
    this.keys.y.on('down', () => {
      if (this.activeVehicle) {
        const wasWrecked = this.activeVehicle.isWrecked();
        this.activeVehicle.repair();
        this.services.audio.playRepair();
        this.services.bus.emit('vehicle:repaired', {
          vehicleId: this.activeVehicle.spec.id,
          integrity: this.activeVehicle.integrity,
          fromWrecked: wasWrecked,
        });
        this.spawnSpeechBubble(this.activeVehicle.x, this.activeVehicle.y - 28, '200 OK · REPAIRED', '#69d18c');
      }
    });
  }

  private handleWorldInteract(): void {
    const px = this.activeVehicle ? this.activeVehicle.x : this.player.x;
    const py = this.activeVehicle ? this.activeVehicle.y : this.player.y;

    // 1. Check nearby interactive landmark spot (only 503 Garage works while seated inside a car!)
    const spot = this.findNearestSpot(px, py, GAME_CONFIG.INTERACT_RADIUS);
    if (spot && (!this.activeVehicle || spotWorksFromVehicle(spot.kind))) {
      this.triggerSpotInteraction(spot);
      return;
    }

    // 2. Otherwise talk to nearest pedestrian when on foot
    if (!this.activeVehicle) {
      const talked = this.npcManager.talkToNearestNpc(px, py, GAME_CONFIG.INTERACT_RADIUS);
      if (talked) {
        this.services.audio.playInteract();
        this.services.bus.emit('npc:talked', talked);
      }
    }
  }

  private triggerSpotInteraction(spot: InteractiveSpot): void {
    let message = '';
    let offerToStart: ReturnType<MissionEngine['getNextOffer']> = null;
    let courierPlan: CourierJobPlan | null = null;
    let shouldOpenShop = false;
    if (spot.kind === 'dns_kiosk') {
      const activeMissionId = this.services.missions.getActiveMission()?.spec.id;
      if (activeMissionId === 'whats-the-address') {
        message = 'DNS LOOKUP: store404.rfc.city -> 198.51.100.404 (TTL 60s)';
      } else {
        const lookups = this.dialogues.dnsLookups;
        message = lookups[this.dnsLookupIndex % lookups.length]!;
        this.dnsLookupIndex += 1;
      }
      this.services.audio.playInteract();
    } else if (spot.kind === 'cafe_418') {
      const lines = this.dialogues.cafe418;
      const healed = this.player.hp < this.player.maxHp;
      this.player.healFull();
      message = `${lines[this.cafeIndex % lines.length]!}${healed ? ' (+100% HP)' : ''}`;
      this.cafeIndex += 1;
      this.services.audio.playInteract();
    } else if (spot.kind === 'phone_booth') {
      offerToStart = this.getPhoneOffer(spot);
      if (offerToStart) {
        message = `☎ DISPATCH · ${offerToStart.code}: ${offerToStart.title}`;
        this.services.audio.playInteract();
      } else {
        message = '56K MODEM HANDSHAKE... CONNECT 33600/ARQ/V34!';
        this.services.audio.playModem56k();
      }
    } else if (spot.kind === 'coffee_machine') {
      const healed = this.player.hp < this.player.maxHp;
      this.player.healFull();
      message = healed
        ? 'COFFEE DISPENSED! (+100% HP & ROUGH CONSENSUS ENERGY)'
        : 'COFFEE DISPENSED! (+100% ROUGH CONSENSUS ENERGY)';
      this.services.audio.playInteract();
    } else if (spot.kind === 'home_127') {
      const healed = this.player.hp < this.player.maxHp;
      this.player.healFull();
      message = healed
        ? '127.0.0.1 HOME · RESTED & HEALED TO 100% HP!'
        : '127.0.0.1 HOME · THERE IS NO PLACE LIKE LOOPBACK.';
      this.services.audio.playInteract();
    } else if (spot.kind === 'garage_503') {
      if (this.activeVehicle) {
        const resprayCost = 50;
        if (this.services.economy.spendMoney(resprayCost, '503 Garage Respray')) {
          const paint = GARAGE_PAINT_PALETTE[this.garagePaintIndex % GARAGE_PAINT_PALETTE.length]!;
          this.garagePaintIndex += 1;
          this.activeVehicle.applyRespray(paint.hex);
          this.services.audio.playRepair();
          this.services.bus.emit('vehicle:resprayed', {
            vehicleId: this.activeVehicle.spec.id,
            colorHex: paint.css,
            cost: resprayCost,
          });
          message = `503 GARAGE RESPRAY (${paint.name}) -$${resprayCost} · WANTED HEAT DROPPED!`;
        } else {
          this.activeVehicle.repair();
          this.services.audio.playRepair();
          message = '503 GARAGE · FREE EMERGENCY 200 OK REPAIR! ($50 FOR RESPRAY)';
        }
      } else {
        message = '503 GARAGE · DRIVE ANY CAR HERE FOR REPAIR & $50 RESPRAY!';
        this.services.audio.playInteract();
      }
    } else if (spot.kind === 'garage_shop') {
      message = '503 GARAGE · TUNING SHOP: TLS ARMOR, JUMBO FRAMES, BBR ENGINE';
      this.services.audio.playInteract();
      shouldOpenShop = true;
    } else if (spot.kind === 'courier_depot') {
      if (this.services.missions.getActiveMission()) {
        message = 'COURIER DEPOT · FINISH OR ABANDON YOUR CURRENT DRAFT FIRST';
        this.services.audio.playInteract();
      } else {
        const from = this.getCurrentPosition();
        courierPlan = generateCourierJob(from);
        message = `📦 ${courierPlan.priority} PACKET · ${courierPlan.pickup.label} → ${courierPlan.dropoff.label} · TTL ${courierPlan.ttlSeconds}s · $${courierPlan.spec.reward}`;
        this.services.audio.playInteract();
      }
    } else if (spot.kind === 'proxy_wash') {
      const stars = this.services.wanted.getSnapshot().stars;
      const cost = stars * 60;
      if (stars <= 0) {
        message = 'PROXY PLAZA · NOTHING TO HIDE (0 STARS). COME BACK WHEN YOU ARE FAMOUS.';
        this.services.audio.playInteract();
      } else if (this.services.economy.spendMoney(cost, 'Proxy Wash')) {
        this.services.wanted.clearWanted();
        this.services.audio.playRepair();
        message = `PROXY WASH: -$${cost} · YOUR ${stars}★ IDENTITY IS NOW HIDDEN!`;
      } else {
        message = `PROXY PLAZA · YOU NEED $${cost} TO HIDE ${stars}★ (PROXIES ARE NOT FREE)`;
        this.services.audio.playInteract();
      }
    }

    this.spawnSpeechBubble(spot.x, spot.y - 26, message, '#57d6e6');
    this.services.bus.emit('spot:interacted', { spotId: spot.id, kind: spot.kind, message });
    this.services.bus.emit('toast:show', { message });
    if (shouldOpenShop) this.services.bus.emit('shop:open', { shopId: 'garage' });

    // Start the offered draft AFTER announcing the interaction, so picking up the phone that offers a
    // draft can never instantly satisfy that draft's own "pick up a phone" MAY objective.
    if (offerToStart) {
      const here = this.getCurrentPosition();
      const started = this.services.missions.tryStartMission(offerToStart.id, {
        currentVehicleId: this.activeVehicle?.spec.id ?? null,
        currentDistrictId: this.currentDistrictId,
        startX: here.x,
        startY: here.y,
      });
      if (started) this.services.dispatcher.brief(offerToStart.description);
    }

    if (courierPlan) {
      const here = this.getCurrentPosition();
      const started = this.services.missions.startAdhocMission(courierPlan.spec, {
        currentVehicleId: this.activeVehicle?.spec.id ?? null,
        currentDistrictId: this.currentDistrictId,
        startX: here.x,
        startY: here.y,
      });
      if (started) this.services.dispatcher.brief(courierPlan.spec.description);
    }
  }

  /** Applies the player's purchased garage upgrades to one of their own vehicles. */
  private syncVehicleUpgrades(v: VehicleEntity): void {
    if (v.isTrafficControlled || this.patrolManager?.isPatrolVehicle(v)) return;
    const base = getVehicleSpecById(v.spec.id);
    v.applyUpgradedSpec(
      applyUpgrades(base, this.services.progression.getOwnedUpgrades(base.id)),
    );
  }

  private syncAllVehicleUpgrades(): void {
    for (const v of this.parkedVehicles) this.syncVehicleUpgrades(v);
  }

  /** Mission this phone would offer right now (null while a draft is active or nothing is unlocked). */
  private getPhoneOffer(spot: InteractiveSpot): ReturnType<MissionEngine['getNextOffer']> {
    if (spot.kind !== 'phone_booth') return null;
    if (this.services.missions.getActiveMission()) return null;
    return this.services.missions.getNextOffer(spot.id === 'spot-phone-heights');
  }

  private updateRingingPhones(playerX: number, playerY: number, reducedMotion: boolean): void {
    let nearestRingingDist = Infinity;
    const wave = Math.sin(this.pulseClockMs * 0.008);

    // Resolve the two possible offers once per frame instead of once per phone booth
    const draftActive = this.services.missions.getActiveMission() !== null;
    const mainOffer = draftActive ? null : this.services.missions.getNextOffer(false);
    const sideOffer = draftActive ? null : this.services.missions.getNextOffer(true);

    for (const p of this.phoneRings) {
      const ringing = (p.spot.id === 'spot-phone-heights' ? sideOffer : mainOffer) !== null;
      p.ringing = ringing;
      p.ring.setVisible(ringing);
      p.label.setVisible(ringing);
      if (!ringing) continue;
      const pulse = reducedMotion ? 1 : 1 + wave * 0.16;
      p.ring.setScale(pulse).setAlpha(reducedMotion ? 0.9 : 0.65 + (wave + 1) * 0.17);
      p.label.setY(p.spot.y - 40 + (reducedMotion ? 0 : wave * 2));
      nearestRingingDist = Math.min(
        nearestRingingDist,
        Phaser.Math.Distance.Between(playerX, playerY, p.spot.x, p.spot.y),
      );
    }

    if (nearestRingingDist < 560 && !this.inputPaused) {
      if (this.phoneRingSoundMs <= 0) {
        this.phoneRingSoundMs = 3300;
        this.services.audio.playPhoneRing(1 - nearestRingingDist / 620);
      }
    }
  }

  private toggleVehicleEntry(): void {
    if (this.activeVehicle) {
      const exitPos = this.activeVehicle.getExitPosition(RFC_CITY_LAYOUT.buildings);
      const exitAngle = this.activeVehicle.rotation;
      const vehicleId = this.activeVehicle.spec.id;
      this.activeVehicle.syncLights(false, false);
      this.activeVehicle = null;
      this.player.teleport(exitPos.x, exitPos.y, exitAngle);
      this.player.setVisibleInWorld(true);
      this.services.audio.playDoorToggle(false);
      this.services.bus.emit('vehicle:exited', { vehicleId });
      return;
    }

    if (this.player.isSwimming) {
      this.services.bus.emit('toast:show', {
        message: 'SWIM BACK TO SHORE OR PIER TO BOARD VEHICLES!',
      });
      return;
    }

    const nearest = this.findNearestVehicle(GAME_CONFIG.ENTER_VEHICLE_RADIUS);
    if (!nearest || this.patrolManager.isPatrolVehicle(nearest)) return;

    const hijacked = this.trafficManager.hijackVehicle(nearest);
    if (hijacked && !this.parkedVehicles.includes(nearest)) {
      this.parkedVehicles.push(nearest);
    }
    // Garage upgrades apply to every car of that model you drive, even one you just hijacked
    this.syncVehicleUpgrades(nearest);

    this.activeVehicle = nearest;
    this.player.setVisibleInWorld(false);
    this.services.audio.playDoorToggle(true);
    this.services.bus.emit('vehicle:entered', {
      vehicleId: nearest.spec.id,
      vehicleName: nearest.spec.name,
      protocolTag: nearest.spec.protocolTag,
      hijacked,
    });
    this.services.bus.emit('toast:show', {
      message: `${nearest.spec.name.toUpperCase()} — ${nearest.spec.protocolTag}`,
    });
  }

  private findNearestVehicle(maxRadius: number): VehicleEntity | null {
    let best: VehicleEntity | null = null;
    let bestDist = maxRadius;
    for (const v of this.getAllVehicles()) {
      if (v.sinking) continue;
      const d = Phaser.Math.Distance.Between(this.player.x, this.player.y, v.x, v.y);
      if (d < bestDist) {
        bestDist = d;
        best = v;
      }
    }
    return best;
  }

  private findNearestSpot(x: number, y: number, maxRadius: number): InteractiveSpot | null {
    let best: InteractiveSpot | null = null;
    let bestDist = maxRadius;
    for (const spot of RFC_CITY_LAYOUT.interactiveSpots) {
      const d = Phaser.Math.Distance.Between(x, y, spot.x, spot.y);
      if (d < bestDist) {
        bestDist = d;
        best = spot;
      }
    }
    return best;
  }

  private resetToLocalhost(): void {
    if (this.activeVehicle) {
      this.activeVehicle = null;
      this.player.setVisibleInWorld(true);
    }
    for (const mark of this.skidPool) {
      mark.setVisible(false);
    }
    // Reset starter TCP Classic & UDP Buggy at 127.0.0.1 Home
    for (let i = 0; i < Math.min(2, this.parkedVehicles.length); i++) {
      const spawn = RFC_CITY_LAYOUT.parkedVehicles[i]!;
      const v = this.parkedVehicles[i]!;
      v.sprite.setPosition(spawn.x, spawn.y);
      v.sprite.setVelocity(0, 0);
      v.sprite.setAngularVelocity(0);
      v.sprite.setRotation(spawn.angleRad);
      v.repair();
    }
    this.player.healFull();
    this.player.teleport(RFC_CITY_LAYOUT.playerStart.x, RFC_CITY_LAYOUT.playerStart.y, Math.PI / 2);
    this.patrolManager.resetPatrols(RFC_CITY_LAYOUT.playerStart.x, RFC_CITY_LAYOUT.playerStart.y);
    this.services.bus.emit('toast:show', { message: 'RECONNECTING TO 127.0.0.1 · HOME SWEET LOOPBACK' });
  }

  override update(_time: number, delta: number): void {
    const reducedMotion = this.services.store.getState().settings.reducedMotion;

    if (this.simulationPaused) {
      this.buildingRenderer.render(this.cameras.main, reducedMotion);
      return;
    }

    const clampedDelta = Math.min(delta, GAME_CONFIG.MAX_FRAME_DELTA_MS);
    this.accumulatorMs += clampedDelta;

    while (this.accumulatorMs >= GAME_CONFIG.FIXED_DT_MS) {
      this.fixedUpdate(GAME_CONFIG.FIXED_DT_MS);
      this.accumulatorMs -= GAME_CONFIG.FIXED_DT_MS;
    }

    // Subtle visual life: animated shimmering harbor/pond water & pulsing mission/RFC beacons
    this.pulseClockMs += clampedDelta;
    if (this.phoneRingSoundMs > 0) this.phoneRingSoundMs -= clampedDelta;
    this.updateRingingPhones(
      this.activeVehicle ? this.activeVehicle.x : this.player.x,
      this.activeVehicle ? this.activeVehicle.y : this.player.y,
      reducedMotion,
    );
    if (!reducedMotion) {
      for (const wt of this.waterTiles) {
        wt.tilePositionX += 0.16;
        wt.tilePositionY += 0.07;
      }
      const pulse = 1 + Math.sin(this.pulseClockMs * 0.0055) * 0.14;
      for (const b of this.beacons) {
        if (!b.collected) b.ring.setScale(pulse);
      }
      if (this.missionRing.visible) {
        this.missionRing.setScale(1 + Math.sin(this.pulseClockMs * 0.007) * 0.12);
      }
    }

    this.updateCamera();
    this.buildingRenderer.render(this.cameras.main, reducedMotion);
  }

  private fixedUpdate(dtMs: number): void {
    if (this.garageCooldownMs > 0) this.garageCooldownMs -= dtMs;
    if (this.routingLoopCooldownMs > 0) this.routingLoopCooldownMs -= dtMs;
    if (this.carSurfBonusCooldownMs > 0) this.carSurfBonusCooldownMs -= dtMs;
    if (this.swimRippleMs > 0) this.swimRippleMs -= dtMs;
    if (this.stealth404Ms > 0) this.stealth404Ms = Math.max(0, this.stealth404Ms - dtMs);
    if (this.wantedImmunityMs > 0) {
      this.wantedImmunityMs = Math.max(0, this.wantedImmunityMs - dtMs);
      if (this.services.wanted.getSnapshot().stars > 0) {
        this.services.wanted.clearWanted();
      }
    }

    // During NON-COMPLIANT busted or 502 KO reconnect sequence, pause player input briefly then respawn at 127.0.0.1
    if (this.bustedFreezeMs > 0) {
      this.bustedFreezeMs -= dtMs;
      if (this.bustedFreezeMs <= 0) {
        this.resetToLocalhost();
      }
      return;
    }
    if (this.koFreezeMs > 0) {
      this.koFreezeMs -= dtMs;
      if (this.koFreezeMs <= 0) {
        this.resetToLocalhost();
      }
      return;
    }

    const up =
      !this.inputPaused && (this.keys.w.isDown || this.keys.cursors.up.isDown || virtualInput.up);
    const down =
      !this.inputPaused &&
      (this.keys.s.isDown || this.keys.cursors.down.isDown || virtualInput.down);
    const left =
      !this.inputPaused &&
      (this.keys.a.isDown || this.keys.cursors.left.isDown || virtualInput.left);
    const right =
      !this.inputPaused &&
      (this.keys.d.isDown || this.keys.cursors.right.isDown || virtualInput.right);

    let currentSpeedKmh = 0;
    let isDrifting = false;
    let isHandbraking = false;
    let liveDriftPoints = 0;
    let isAirborne = false;

    const allVehicles = this.getAllVehicles();

    if (this.activeVehicle) {
      const wrecked = this.activeVehicle.isWrecked();
      const input: DriveInput = wrecked
        ? { throttle: 0, brake: 1, steer: 0, handbrake: false }
        : {
            throttle: up ? 1 : 0,
            brake: down ? 1 : 0,
            steer: (right ? 1 : 0) - (left ? 1 : 0),
            handbrake: this.keys.space.isDown || virtualInput.space,
          };

      const surface = getSurfaceType(this.activeVehicle.x, this.activeVehicle.y);
      const surfaceSlipBoost = surface === 'sand' ? 1.07 : 1.0;
      const surfaceSpeedFactor = surface === 'sand' ? SAND_SPEED_FACTOR : 1;
      const step = this.activeVehicle.step(input, dtMs, surfaceSlipBoost, surfaceSpeedFactor);
      // Dead engine brakes decisively to a halt instead of coasting forever at 0% WRECKED
      if (wrecked) {
        const b = this.activeVehicle.getBody();
        this.activeVehicle.sprite.setVelocity(b.velocity.x * 0.88, b.velocity.y * 0.88);
      }
      this.activeVehicle.syncLights(true, down || this.keys.space.isDown || virtualInput.space);
      currentSpeedKmh = wrecked
        ? Math.round(
            Math.hypot(
              this.activeVehicle.getBody().velocity.x,
              this.activeVehicle.getBody().velocity.y,
            ) * GAME_CONFIG.SPEED_TO_KMH,
          )
        : step.physics.speedKmh;
      isDrifting = !wrecked && step.physics.isDrifting;
      isHandbraking = !wrecked && step.physics.isHandbraking;
      liveDriftPoints = wrecked ? 0 : Math.round(this.activeVehicle.driftPointsBuffer);
      isAirborne = this.activeVehicle.jumpState.airborne;

      // Off-road golden sand & park grass dust plumes behind rear wheels!
      if (!isAirborne && !wrecked && step.physics.speed > 2.2 && (surface === 'sand' || surface === 'grass')) {
        if (Math.random() < 0.45) {
          const [lw, rw] = this.activeVehicle.getRearWheelPositions();
          const emitter = surface === 'sand' ? this.sandEmitter : this.grassEmitter;
          emitter.emitParticleAt(lw.x, lw.y, 1);
          emitter.emitParticleAt(rw.x, rw.y, 1);
        }
      }

      this.player.teleport(this.activeVehicle.x, this.activeVehicle.y);
      this.player.tickInVehicle(dtMs);

      this.services.audio.updateDrivingLoop(
        !wrecked,
        step.physics.speed / this.activeVehicle.spec.maxSpeed,
        step.physics.skidIntensity,
        this.activeVehicle.spec.enginePitch,
      );

      // Engine damage smoke when chassis <= 35% (heavier when wrecked at 0%)
      const integrityRatio = this.activeVehicle.integrity / this.activeVehicle.spec.maxIntegrity;
      if (integrityRatio <= 0.35 && Math.random() < (wrecked ? 0.35 : 0.14)) {
        const hoodOffset = this.activeVehicle.spec.height * 0.32;
        const hx = this.activeVehicle.x + Math.cos(this.activeVehicle.rotation) * hoodOffset;
        const hy = this.activeVehicle.y + Math.sin(this.activeVehicle.rotation) * hoodOffset;
        this.smokeEmitter.emitParticleAt(hx, hy, 1);
      }

      if ((isDrifting || isHandbraking) && !isAirborne) {
        const [leftWheel, rightWheel] = this.activeVehicle.getRearWheelPositions();
        this.stampSkid(leftWheel.x, leftWheel.y);
        this.stampSkid(rightWheel.x, rightWheel.y);
        if (Math.random() < (isHandbraking ? 0.55 : 0.4)) {
          this.smokeEmitter.emitParticleAt(leftWheel.x, leftWheel.y, 1);
          this.smokeEmitter.emitParticleAt(rightWheel.x, rightWheel.y, 1);
        }
      }

      // Auto drive-in repair at 503 Garage pad!
      if (
        this.garageCooldownMs <= 0 &&
        this.activeVehicle.integrity < this.activeVehicle.spec.maxIntegrity &&
        Phaser.Math.Distance.Between(this.activeVehicle.x, this.activeVehicle.y, 590, 1715) < 55
      ) {
        this.activeVehicle.repair();
        this.garageCooldownMs = 3000;
        this.services.audio.playRepair();
        this.spawnSpeechBubble(this.activeVehicle.x, this.activeVehicle.y - 28, '503 GARAGE · 200 OK!', '#69d18c');
      }

      // Stunt ramp launch
      if (!isAirborne) {
        for (const ramp of this.ramps) {
          const dist = Phaser.Math.Distance.Between(
            this.activeVehicle.x,
            this.activeVehicle.y,
            ramp.x,
            ramp.y,
          );
          if (dist < ramp.radius && this.activeVehicle.tryLaunchRamp()) {
            this.services.audio.playJumpLaunch();
            this.spawnWaterOrLandingRing(this.activeVehicle.x, this.activeVehicle.y, 0x57d6e6, 52, 420);
            this.spawnSpeechBubble(this.activeVehicle.x, this.activeVehicle.y - 24, 'AIRBORNE!', '#57d6e6');
            break;
          }
        }
      }

      if (step.driftFinished) {
        this.services.audio.playDriftReward();
        this.services.bus.emit('drift:ended', {
          vehicleId: this.activeVehicle.spec.id,
          points: step.driftFinished.points,
          durationMs: step.driftFinished.durationMs,
        });
        this.spawnSpeechBubble(
          this.activeVehicle.x,
          this.activeVehicle.y - 28,
          `+${step.driftFinished.points} DRIFT`,
          '#e7bf6d',
        );
        this.recordMetric('bestDriftScore', step.driftFinished.points, 'NEW DRIFT RECORD', `${step.driftFinished.points} PTS`);
      }

      if (step.landedDistanceMeters !== null && step.landedDistanceMeters >= 2) {
        const pts = Math.round(step.landedDistanceMeters * 25);
        this.services.audio.playJumpLand();
        this.sparkEmitter.emitParticleAt(this.activeVehicle.x, this.activeVehicle.y, 10);
        this.smokeEmitter.emitParticleAt(this.activeVehicle.x, this.activeVehicle.y, 8);
        this.spawnWaterOrLandingRing(this.activeVehicle.x, this.activeVehicle.y, 0xf4d35e, 64, 480);
        if (!this.services.store.getState().settings.reducedMotion) {
          this.cameras.main.shake(95, 0.0055);
        }
        this.services.bus.emit('stunt:jumped', {
          vehicleId: this.activeVehicle.spec.id,
          distanceMeters: step.landedDistanceMeters,
          points: pts,
        });
        this.spawnSpeechBubble(
          this.activeVehicle.x,
          this.activeVehicle.y - 30,
          `STUNT JUMP ${step.landedDistanceMeters}m!`,
          '#69d18c',
        );
        this.recordMetric(
          'longestJumpMeters',
          step.landedDistanceMeters,
          'NEW JUMP RECORD',
          `${step.landedDistanceMeters}m`,
        );
      }

      if (currentSpeedKmh >= 160 && !this.speedMilestoneFired) {
        this.speedMilestoneFired = true;
        this.services.bus.emit('speed:milestone', { speedKmh: currentSpeedKmh });
      }

      if (currentSpeedKmh > this.services.save.getData().records.topSpeedKmh + 4) {
        this.recordMetric('topSpeedKmh', currentSpeedKmh, 'NEW TOP SPEED', `${currentSpeedKmh} KM/H`);
      }
    } else {
      // GTA 1 character-relative tank controls + SPACE jump & car-roof surfing!
      const turnInput = (right ? 1 : 0) - (left ? 1 : 0);
      const moveInput = (up ? 1 : 0) - (down ? 1 : 0);

      let carrier: VehicleEntity | null = null;
      if (this.player.isElevated()) {
        for (const v of allVehicles) {
          if (v.sinking) continue;
          if (
            isPointInOrientedBox(
              this.player.x,
              this.player.y,
              v.x,
              v.y,
              v.spec.height,
              v.spec.width,
              v.rotation,
              12,
            )
          ) {
            carrier = v;
            break;
          }
        }
      }

      const cBody = carrier?.getBody();
      const playerInWater = isPointInWater(this.player.x, this.player.y);
      const wantSprint = !this.inputPaused && (this.keys.shift.isDown || virtualInput.shift);
      const usingTouchJoy =
        virtualInput.up || virtualInput.down || virtualInput.left || virtualInput.right;
      const effectiveControlMode = usingTouchJoy
        ? 'screen'
        : this.services.store.getState().settings.onFootControlMode;
      const footJump = this.player.stepOnFoot(
        turnInput,
        moveInput,
        dtMs,
        carrier !== null,
        cBody?.velocity.x ?? 0,
        cBody?.velocity.y ?? 0,
        playerInWater,
        effectiveControlMode,
        wantSprint,
      );
      isAirborne = this.player.jumpState.airborne;
      const pBody = this.player.sprite.body as MatterJS.BodyType;
      currentSpeedKmh = Math.round(Math.hypot(pBody.velocity.x, pBody.velocity.y) * 5.2);

      if (footJump.sprinting && !isAirborne && Math.random() < 0.24) {
        this.smokeEmitter.emitParticleAt(this.player.x, this.player.y + 4, 1);
      }

      // Check moving vehicle impacts against the on-foot player (deals real HP damage + knockback!)
      if (!this.player.isElevated() && this.player.hurtInvulnMs <= 0) {
        for (const v of allVehicles) {
          if (v.sinking || v.jumpState.airborne) continue;
          const dist = Phaser.Math.Distance.Between(this.player.x, this.player.y, v.x, v.y);
          if (dist > 64) continue;
          const vBody = v.getBody();
          const vSpeed = Math.hypot(vBody.velocity.x, vBody.velocity.y);
          if (vSpeed < 1.7) continue;
          if (
            isPointInOrientedBox(
              this.player.x,
              this.player.y,
              v.x,
              v.y,
              v.spec.height,
              v.spec.width,
              v.rotation,
              10,
            )
          ) {
            this.handlePlayerStruckByVehicle(v, vBody.velocity.x, vBody.velocity.y, vSpeed);
            break;
          }
        }
      }

      if (this.player.isSwimming) {
        if (this.swimRippleMs <= 0) {
          this.swimRippleMs = footJump.movingInWater ? 340 : 680;
          this.spawnWaterOrLandingRing(this.player.x, this.player.y, 0xcff7ff, 26, 620);
        }
        if (footJump.movingInWater && Math.random() < 0.28) {
          this.waterEmitter.emitParticleAt(this.player.x, this.player.y, 1);
        }
      }

      // Too long in the water: stamina drains first, then health
      const fatigue = this.player.applySwimFatigue(dtMs);
      if (fatigue.startedTiring) {
        this.spawnSpeechBubble(this.player.x, this.player.y - 24, 'GETTING TIRED · SWIM ASHORE', '#e7bf6d');
      }
      if (fatigue.startedDrowning) {
        this.services.bus.emit('toast:show', {
          message: 'EXHAUSTED! REACH A SHORE OR A PIER BEFORE YOU DROWN',
        });
      }
      if (fatigue.knockedOut) {
        this.spawnSpeechBubble(this.player.x, this.player.y - 26, '408 REQUEST TIMEOUT!', '#ef6363');
        this.knockOutPlayer('water');
      }

      if (footJump.justLanded) {
        this.services.audio.playFootLand(footJump.landedOnCar);
        if (footJump.landedOnCar) {
          if (this.carSurfBonusCooldownMs <= 0) {
            this.carSurfBonusCooldownMs = 4000;
            this.services.chaos.registerAction('CAR SURF', 100, true);
            this.spawnSpeechBubble(this.player.x, this.player.y - 24, 'CAR SURF! +100', '#f4d35e');
          } else {
            this.spawnSpeechBubble(this.player.x, this.player.y - 24, 'CAR SURF!', '#57d6e6');
          }
        }
      }

      this.services.audio.updateDrivingLoop(false, 0, 0);
    }

    // Water sinking check for ALL vehicles (cars sink cleanly; player ejects into swimming mode!)
    for (const v of allVehicles) {
      if (!v.sinking && !v.jumpState.airborne && isPointInWater(v.x, v.y)) {
        v.startSinking();
        this.services.audio.playWaterSplash();
        this.waterEmitter.emitParticleAt(v.x, v.y, 18);
        this.spawnSpeechBubble(v.x, v.y - 26, '504 GATEWAY SUBMERGED!', '#57d6e6');

        if (v === this.activeVehicle) {
          const ejectX = v.x;
          const ejectY = v.y;
          const ejectRot = v.rotation;
          const sunkId = v.spec.id;
          this.activeVehicle = null;
          this.player.teleport(ejectX, ejectY, ejectRot);
          this.player.setVisibleInWorld(true);
          this.services.bus.emit('vehicle:exited', { vehicleId: sunkId });
          this.services.bus.emit('toast:show', {
            message: 'SPLASH! 504 GATEWAY SUBMERGED · SWIM BACK TO SHORE OR PIER!',
          });
        }
      } else if (v.sinking) {
        if (Math.random() < 0.3) {
          this.waterEmitter.emitParticleAt(v.x, v.y, 1);
        }
        const finishedSinking = v.stepSinking(dtMs);
        if (finishedSinking) {
          // Respawn sunk vehicle cleanly back on dry land at its home parking bay
          v.restoreFromWater();
        }
      }
    }

    // Coast unoccupied parked vehicles cleanly
    for (const v of this.parkedVehicles) {
      if (v === this.activeVehicle || v.sinking) continue;
      v.step({ throttle: 0, brake: 0, steer: 0, handbrake: false }, dtMs);
    }

    // Step AI Traffic, Network Enforcement Patrols, Living NPCs & Meta-Systems
    const px = this.activeVehicle ? this.activeVehicle.x : this.player.x;
    const py = this.activeVehicle ? this.activeVehicle.y : this.player.y;
    const playerSpeed = this.activeVehicle
      ? Math.hypot(this.activeVehicle.getBody().velocity.x, this.activeVehicle.getBody().velocity.y)
      : Math.hypot(
          (this.player.sprite.body as MatterJS.BodyType).velocity.x,
          (this.player.sprite.body as MatterJS.BodyType).velocity.y,
        );

    this.trafficManager.step(dtMs, allVehicles, px, py, !this.activeVehicle);
    this.npcManager.step(dtMs, px, py, allVehicles);

    const stealthActive = this.stealth404Ms > 0;
    if (this.activeVehicle) {
      this.activeVehicle.sprite.setAlpha(stealthActive ? 0.42 : 1);
    } else {
      this.player.sprite.setAlpha(stealthActive ? 0.42 : 1);
    }

    const wantedBefore = this.services.wanted.getSnapshot();
    const patrolStatus = this.patrolManager.step(
      dtMs,
      stealthActive ? 0 : wantedBefore.stars,
      px,
      py,
      playerSpeed,
      this.services.store.getState().settings.reducedMotion,
      Boolean(this.activeVehicle?.isWrecked()),
    );
    this.services.wanted.step(
      dtMs,
      stealthActive ? false : patrolStatus.spottedByPatrol,
      stealthActive ? false : patrolStatus.pinnedByPatrol,
    );
    this.services.chaos.step(dtMs);
    this.services.cityEvents.step(dtMs);
    this.services.missions.notifyPosition(px, py);
    this.services.missions.step(dtMs);
    const hornHeld =
      Boolean(this.activeVehicle) &&
      !this.inputPaused &&
      (this.keys.h.isDown || virtualInput.horn);
    this.services.missions.notifyHum(px, py, hornHeld, dtMs);
    // Keep honking audibly while humming inside the IETF ring so the hum feels like a hum
    if (this.humHornCooldownMs > 0) this.humHornCooldownMs -= dtMs;
    if (hornHeld && this.humHornCooldownMs <= 0) {
      const live = this.services.missions.getLiveStatus();
      if (live && live.humRatio !== null && live.humRatio > 0) {
        this.humHornCooldownMs = 520;
        this.services.audio.playHorn(this.activeVehicle!.spec.enginePitch);
        this.npcManager.honk(this.activeVehicle!.x, this.activeVehicle!.y, this.activeVehicle!.rotation);
      }
    }
    this.services.dispatcher.step(dtMs, {
      playing: !this.inputPaused && this.bustedFreezeMs <= 0 && this.koFreezeMs <= 0,
      onFoot: !this.activeVehicle,
      moving: !this.activeVehicle && currentSpeedKmh > 3,
      controlMode: this.services.store.getState().settings.onFootControlMode,
    });
    if (this.activeVehicle) {
      this.services.missions.checkSpeed(currentSpeedKmh);
    }

    // Collectible RFC Beacons pickup check
    for (const b of this.beacons) {
      if (b.collected) continue;
      if (Phaser.Math.Distance.Between(px, py, b.x, b.y) < 34) {
        b.collected = true;
        b.ring.setVisible(false);
        b.label.setVisible(false);
        this.spawnSonarRing(b.x, b.y, 0x57d6e6);
        this.services.bus.emit('rfc:beacon_collected', { rfcNumber: b.rfcNumber });
      }
    }

    // Optional IPV6 cheat license plates floating over nearby vehicles
    if (this.ipv6PlatesEnabled) {
      this.syncIpv6Plates(allVehicles, px, py);
    }

    const wantedSnap = this.services.wanted.getSnapshot();
    this.services.audio.updateSiren(
      wantedSnap.stars > 0,
      patrolStatus.nearestChasingProximity,
      dtMs,
    );

    // Detect player Routing Loop (circling 4 intersections back to the starting intersection)
    if (this.activeVehicle && this.routingLoopCooldownMs <= 0) {
      this.checkPlayerRoutingLoop(px, py);
    }

    // Check district transitions (also emit when walking into Packet Park on foot for Touch Grass)
    const district = findDistrictAt(px, py);
    if (district.id !== this.currentDistrictId) {
      this.currentDistrictId = district.id;
      this.services.bus.emit('zone:entered', {
        districtId: district.id,
        districtName: district.name,
        subtitle: district.subtitle,
        onFoot: !this.activeVehicle,
      });
      this.services.bus.emit('toast:show', {
        message: `${district.name} — ${district.subtitle}`,
      });
    } else if (!this.activeVehicle && district.id === 'packet-park') {
      this.services.bus.emit('zone:entered', {
        districtId: district.id,
        districtName: district.name,
        subtitle: district.subtitle,
        onFoot: true,
      });
    }

    // Throttled HUD & Minimap sync (~15Hz)
    this.hudSyncTimerMs += dtMs;
    if (this.hudSyncTimerMs >= 65) {
      this.hudSyncTimerMs = 0;
      const nearbyVehicle =
        this.activeVehicle || this.player.isSwimming
          ? null
          : this.findNearestVehicle(GAME_CONFIG.ENTER_VEHICLE_RADIUS);
      const safeNearbyVehicle =
        nearbyVehicle && !this.patrolManager.isPatrolVehicle(nearbyVehicle) ? nearbyVehicle : null;
      const nearbySpot = this.findNearestSpot(px, py, GAME_CONFIG.INTERACT_RADIUS);
      const nearbyNpc = this.activeVehicle
        ? null
        : this.npcManager.findNearestNpc(px, py, GAME_CONFIG.INTERACT_RADIUS);

      let promptText: string | null = null;
      if (safeNearbyVehicle) {
        const verb = safeNearbyVehicle.isTrafficControlled ? 'HIJACK' : 'DRIVE';
        promptText = `[F / ENTER] ${verb} ${safeNearbyVehicle.spec.name.toUpperCase()}`;
      } else if (nearbySpot && (!this.activeVehicle || spotWorksFromVehicle(nearbySpot.kind))) {
        promptText =
          nearbySpot.kind === 'garage_503' && this.activeVehicle
            ? '[E] 503 GARAGE: REPAIR & $50 RESPRAY (DROPS WANTED)'
            : nearbySpot.kind === 'phone_booth' && this.getPhoneOffer(nearbySpot)
              ? '[E] ☎ ANSWER THE RINGING PHONE'
              : nearbySpot.prompt;
      } else if (nearbyNpc) {
        promptText = `[E] TALK TO ${nearbyNpc.archetype.toUpperCase()}`;
      }

      const vehicleDots = allVehicles.map((v) => ({
        x: v.x,
        y: v.y,
        color: v.spec.bodyColor,
        isTraffic: v.isTrafficControlled,
        isPatrol: this.patrolManager.isPatrolVehicle(v),
      }));

      const chaosSnap = this.services.chaos.getSnapshot();
      const activeEvent = this.services.cityEvents.getActiveEvent();

      this.services.store.patch({
        mode: this.activeVehicle ? 'driving' : 'foot',
        zoneName: district.name,
        zoneSubtitle: district.subtitle,
        vehicleSpec: this.activeVehicle?.spec ?? null,
        nearbyVehicleSpec: safeNearbyVehicle?.spec ?? null,
        speedKmh: currentSpeedKmh,
        integrity: this.activeVehicle?.integrity ?? 100,
        maxIntegrity: this.activeVehicle?.spec.maxIntegrity ?? 100,
        isDrifting,
        isHandbraking,
        liveDriftPoints,
        isAirborne,
        isCarSurfing: !this.activeVehicle && this.player.jumpState.onCarRoof,
        isSwimming: !this.activeVehicle && this.player.isSwimming,
        playerHp: this.player.hp,
        playerMaxHp: this.player.maxHp,
        stamina: Math.round(this.player.staminaState.value),
        isSprinting: !this.activeVehicle && this.player.isSprinting,
        isExhausted: this.player.staminaState.exhausted,
        money: this.services.economy.getBalance(),
        wantedStars: wantedSnap.stars,
        wantedLabel: wantedSnap.label,
        wantedEvading: wantedSnap.evading,
        bustProgress: wantedSnap.bustProgress,
        chaosScore: chaosSnap.score,
        chaosMultiplier: chaosSnap.multiplier,
        chaosTimerRatio: chaosSnap.timerRatio,
        chaosLastAction: chaosSnap.lastAction,
        activeCityEvent: activeEvent
          ? {
              id: activeEvent.def.id,
              title: activeEvent.def.title,
              description: activeEvent.def.description,
              remainingSeconds: Math.ceil(activeEvent.remainingMs / 1000),
            }
          : null,
        promptText,
        missionLive: this.services.missions.getLiveStatus(),
        rankLabel: this.services.progression.getRankLabel(),
        fps: Math.round(this.game.loop.actualFps),
        playerX: px,
        playerY: py,
        playerAngle: this.activeVehicle ? this.activeVehicle.rotation : this.player.angle,
        vehicleDots,
        ringingPhones: this.phoneRings
          .filter((p) => p.ringing)
          .map((p) => ({ x: p.spot.x, y: p.spot.y })),
        records: { ...this.services.save.getData().records },
      });
    }
  }

  private checkPlayerRoutingLoop(px: number, py: number): void {
    for (const node of this.roadGraph.nodes) {
      if (Phaser.Math.Distance.Between(px, py, node.x, node.y) < 110) {
        if (node.id === this.lastIntersectionId) return;
        this.lastIntersectionId = node.id;

        if (
          this.recentIntersections.length >= 4 &&
          this.recentIntersections[this.recentIntersections.length - 4] === node.id
        ) {
          this.recentIntersections = [node.id];
          this.routingLoopCooldownMs = 15000;
          this.services.bus.emit('chaos:routing_loop', { blockId: node.id });
          this.spawnSpeechBubble(px, py - 30, '+500 ROUTING LOOP!', '#57d6e6');
          return;
        }

        this.recentIntersections.push(node.id);
        if (this.recentIntersections.length > 6) {
          this.recentIntersections.shift();
        }
        return;
      }
    }
  }

  private stampSkid(x: number, y: number): void {
    const mark = this.skidPool[this.skidWriteIdx];
    if (!mark) return;
    mark.setPosition(x, y).setVisible(true);
    this.skidWriteIdx = (this.skidWriteIdx + 1) % this.skidPool.length;
  }

  private syncIpv6Plates(allVehicles: readonly VehicleEntity[], px: number, py: number): void {
    const nearby = allVehicles
      .filter((v) => Phaser.Math.Distance.Between(v.x, v.y, px, py) < 550)
      .slice(0, 8);
    while (this.ipv6Labels.length < nearby.length) {
      const idx = this.ipv6Labels.length;
      const lbl = this.add
        .text(0, 0, `2001:0db8:85a3::8a2e:0370:733${idx}`, {
          fontFamily: 'Cascadia Mono, Consolas, monospace',
          fontSize: '9px',
          color: '#69d18c',
          backgroundColor: 'rgba(14, 20, 27, 0.85)',
          padding: { x: 3, y: 1 },
        })
        .setOrigin(0.5)
        .setDepth(42);
      this.ipv6Labels.push(lbl);
    }
    this.ipv6Labels.forEach((lbl, i) => {
      const v = nearby[i];
      if (!v) {
        lbl.setVisible(false);
        return;
      }
      lbl.setVisible(true).setPosition(v.x, v.y - 34);
    });
  }

  private recordMetric(
    field: 'topSpeedKmh' | 'bestDriftScore' | 'longestJumpMeters',
    value: number,
    toastLabel: string,
    valueText: string,
  ): void {
    // GDD §21: Disable competitive record recording while gameplay-altering cheats are active
    if (this.services.cheats.hasUsedGameplayCheats()) return;
    const current = this.services.save.getData().records[field];
    if (value <= current) return;
    const next = this.services.save.update((draft) => {
      draft.records[field] = value;
      return draft;
    });
    this.services.store.patch({ records: { ...next.records } });
    this.services.bus.emit('record:broken', { label: toastLabel, valueText });
    this.services.bus.emit('toast:show', { message: `★ ${toastLabel}: ${valueText}` });
  }

  private updateCamera(): void {
    const cam = this.cameras.main;
    let targetX = this.player.x;
    let targetY = this.player.y;
    let targetZoom: number = GAME_CONFIG.CAMERA_ZOOM_FOOT;

    if (this.activeVehicle) {
      const body = this.activeVehicle.getBody();
      const speed = Math.hypot(body.velocity.x, body.velocity.y);
      const lookAhead = this.services.store.getState().settings.reducedMotion
        ? 0
        : GAME_CONFIG.CAMERA_LOOKAHEAD_FACTOR;

      targetX = this.activeVehicle.x + body.velocity.x * lookAhead;
      targetY = this.activeVehicle.y + body.velocity.y * lookAhead;

      const speedNorm = Math.min(1, speed / 13.4);
      targetZoom = Phaser.Math.Linear(
        GAME_CONFIG.CAMERA_ZOOM_DRIVE_MAX,
        GAME_CONFIG.CAMERA_ZOOM_DRIVE_MIN,
        speedNorm,
      );
    }

    this.camFocusX = Phaser.Math.Linear(this.camFocusX, targetX, GAME_CONFIG.CAMERA_LERP);
    this.camFocusY = Phaser.Math.Linear(this.camFocusY, targetY, GAME_CONFIG.CAMERA_LERP);
    cam.centerOn(this.camFocusX, this.camFocusY);
    cam.setZoom(Phaser.Math.Linear(cam.zoom, targetZoom, GAME_CONFIG.CAMERA_ZOOM_LERP));
  }

  private performFootPunch(): void {
    if (this.activeVehicle || this.inputPaused || this.bustedFreezeMs > 0 || this.koFreezeMs > 0) {
      return;
    }
    if (!this.player.tryPunch()) return;

    this.services.audio.playPunchSwing();
    const fx = Math.cos(this.player.angle);
    const fy = Math.sin(this.player.angle);
    const reachX = this.player.x + fx * 22;
    const reachY = this.player.y + fy * 22;

    // 1. Try punching nearest pedestrian in front cone
    const pedHit = this.npcManager.punchPedestrianInCone(
      this.player.x,
      this.player.y,
      this.player.angle,
      48,
    );
    if (pedHit) {
      this.services.audio.playPunchHit();
      this.services.bus.emit('npc:punched', { archetype: pedHit.archetype });
      return;
    }

    // 2. Try punching a hydrant (bursts it!) or dynamic street prop (cone/crate/trash)
    for (const h of this.hydrants) {
      if (!h.broken && Phaser.Math.Distance.Between(reachX, reachY, h.sprite.x, h.sprite.y) < 28) {
        this.services.audio.playPunchHit();
        this.breakHydrant(h, true);
        return;
      }
    }
    for (const prop of this.dynamicProps) {
      if (Phaser.Math.Distance.Between(reachX, reachY, prop.x, prop.y) < 30) {
        this.services.audio.playPunchHit();
        prop.setVelocity(fx * 6.5, fy * 6.5);
        this.sparkEmitter.emitParticleAt(prop.x, prop.y, 4);
        const kind = (prop.getData('propType') as 'cone' | 'crate' | 'trash' | undefined) ?? 'cone';
        this.onPropSmashed(kind, false, true);
        return;
      }
    }

    // 3. Try punching a nearby vehicle (small dent + alarm honk!)
    for (const v of this.getAllVehicles()) {
      if (v.sinking) continue;
      if (
        isPointInOrientedBox(
          reachX,
          reachY,
          v.x,
          v.y,
          v.spec.height,
          v.spec.width,
          v.rotation,
          10,
        )
      ) {
        this.services.audio.playPunchHit();
        this.services.audio.playHorn(v.spec.enginePitch);
        this.sparkEmitter.emitParticleAt(reachX, reachY, 5);
        v.applyDamage(4, true);
        if (this.patrolManager.isPatrolVehicle(v)) {
          this.services.bus.emit('patrol:rammed', { impactSpeed: 3 });
          this.spawnSpeechBubble(v.x, v.y - 26, '403 ASSAULT ON PATROL!', '#ef6363');
        } else {
          this.spawnSpeechBubble(v.x, v.y - 26, '403 HANDS OFF MY CAR!', '#f4d35e');
        }
        return;
      }
    }
  }

  private handlePlayerStruckByVehicle(
    vehicle: VehicleEntity,
    vx: number,
    vy: number,
    vSpeed: number,
  ): void {
    const dmg = calculatePlayerVehicleHitDamage(vSpeed);
    if (dmg <= 0) return;

    const nx = vx / vSpeed;
    const ny = vy / vSpeed;
    const knockForce = Math.min(8.5, vSpeed * 0.95 + 2.5);
    const { applied, justKnockedOut } = this.player.applyHitDamage(
      dmg,
      nx * knockForce,
      ny * knockForce,
    );
    if (applied <= 0) return;

    this.services.audio.playPlayerHurt();
    this.sparkEmitter.emitParticleAt(this.player.x, this.player.y, 8);
    if (!this.services.store.getState().settings.reducedMotion) {
      this.cameras.main.shake(110, 0.0065);
    }
    this.spawnSpeechBubble(this.player.x, this.player.y - 24, `OUCH! -${applied} HP`, '#ef6363');
    this.services.bus.emit('player:damaged', {
      amount: applied,
      hp: this.player.hp,
      maxHp: this.player.maxHp,
      source: 'vehicle',
    });

    if (justKnockedOut) {
      this.knockOutPlayer('vehicle');
      this.spawnSpeechBubble(vehicle.x, vehicle.y - 26, '502 BAD GATEWAY!', '#ef6363');
    }
  }

  /** Clinic reconnect: a small fine, Wanted cleared, then back to 127.0.0.1 after a short pause. */
  private knockOutPlayer(cause: 'vehicle' | 'water'): void {
    const fine = Math.min(this.services.economy.getBalance(), 50);
    if (fine > 0) {
      this.services.economy.spendMoney(fine, '502 Clinic Reconnect');
    }
    this.services.wanted.clearWanted();
    this.services.audio.playBusted();
    this.koFreezeMs = 2550;
    this.services.bus.emit('player:ko', { fine, cause });
  }

  private spawnWaterOrLandingRing(
    x: number,
    y: number,
    color: number,
    endRadius: number,
    duration: number,
  ): void {
    const ring = this.add.circle(x, y, 8, color, 0.05).setStrokeStyle(2, color, 0.72).setDepth(14);
    const scaleTarget = endRadius / 8;
    this.tweens.add({
      targets: ring,
      scaleX: scaleTarget,
      scaleY: scaleTarget,
      alpha: 0,
      duration,
      ease: 'Cubic.Out',
      onComplete: () => ring.destroy(),
    });
  }

  private spawnSpeechBubble(x: number, y: number, text: string, color = '#f4eee3'): void {
    // Depth 120 renders cleanly ABOVE all 3D building roofs (depth 60) and roof signs (depth 62)
    const label = this.add
      .text(x, y, text, {
        fontFamily: 'Cascadia Mono, Consolas, monospace',
        fontSize: '12px',
        fontStyle: 'bold',
        color,
        stroke: '#0a0f15',
        strokeThickness: 3,
        backgroundColor: 'rgba(10, 15, 22, 0.94)',
        padding: { x: 7, y: 4 },
      })
      .setOrigin(0.5)
      .setDepth(120);

    this.tweens.add({
      targets: label,
      y: y - 28,
      duration: 1700,
      ease: 'Cubic.Out',
    });
    this.tweens.add({
      targets: label,
      alpha: 0,
      delay: 1150,
      duration: 550,
      ease: 'Quad.In',
      onComplete: () => label.destroy(),
    });
  }
}
