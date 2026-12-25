import type { GameSettings, PlayerRecords } from '../schemas/save';
import type { VehicleSpec } from '../schemas/vehicle';
import type { ActiveMissionSnapshot, MissionLiveStatus } from '../systems/MissionEngine';

export interface MinimapPhoneDot {
  x: number;
  y: number;
}

export interface MinimapVehicleDot {
  x: number;
  y: number;
  color: string;
  isTraffic: boolean;
  isPatrol?: boolean;
}

export interface ActiveEventSnapshot {
  id: string;
  title: string;
  description: string;
  remainingSeconds: number;
}

/** What the [Y] roadside repair offers: a price (0 for a free patch) or a repair under way. */
export interface RepairHint {
  cost: number;
  inProgress: boolean;
}

export interface HudSnapshot {
  mode: 'foot' | 'driving';
  zoneName: string;
  zoneSubtitle: string;
  vehicleSpec: VehicleSpec | null;
  nearbyVehicleSpec: VehicleSpec | null;
  speedKmh: number;
  integrity: number;
  maxIntegrity: number;
  isDrifting: boolean;
  isHandbraking: boolean;
  liveDriftPoints: number;
  isAirborne: boolean;
  roadsideRepair: RepairHint | null;
  isCarSurfing: boolean;
  isSwimming: boolean;
  playerHp: number;
  playerMaxHp: number;
  stamina: number; // 0..100
  isSprinting: boolean;
  isExhausted: boolean;
  money: number;
  wantedStars: number;
  wantedLabel: string;
  wantedEvading: boolean;
  bustProgress: number; // 0..1
  chaosScore: number;
  chaosMultiplier: number;
  chaosTimerRatio: number; // 0..1
  chaosLastAction: string | null;
  activeCityEvent: ActiveEventSnapshot | null;
  rfcsDiscovered: number;
  rfcsTotal: number;
  achievementsUnlocked: number;
  achievementsTotal: number;
  radioStationName: string;
  radioTicker: string;
  cheatsUsed: boolean;
  retroTerminalMode: boolean;
  activeMission: ActiveMissionSnapshot | null;
  /** Live countdown / hum progress of the running draft (updated ~15 times per second). */
  missionLive: MissionLiveStatus | null;
  missionsCompletedCount: number;
  missionsTotalCount: number;
  /** Standards Track rank + progress, e.g. "WG DRAFT · 220/400 SP". */
  rankLabel: string;
  promptText: string | null;
  /** Whether the prompt is for something the interact key would do (lights up the touch button). */
  canInteract: boolean;
  fps: number;
  playerX: number;
  playerY: number;
  playerAngle: number;
  vehicleDots: readonly MinimapVehicleDot[];
  /** Phone booths that currently ring with a mission offer (empty during an active mission). */
  ringingPhones: readonly MinimapPhoneDot[];
  records: PlayerRecords;
  settings: GameSettings;
}

type StoreListener = (snapshot: HudSnapshot) => void;

export class GameStore {
  private state: HudSnapshot;
  private readonly listeners = new Set<StoreListener>();

  constructor(initialMoney: number, initialRecords: PlayerRecords, initialSettings: GameSettings) {
    this.state = {
      mode: 'foot',
      zoneName: 'LOCALHOST',
      zoneSubtitle: '127.0.0.1 · Residential',
      vehicleSpec: null,
      nearbyVehicleSpec: null,
      speedKmh: 0,
      integrity: 100,
      maxIntegrity: 100,
      isDrifting: false,
      isHandbraking: false,
      liveDriftPoints: 0,
      roadsideRepair: null,
      isAirborne: false,
      isCarSurfing: false,
      isSwimming: false,
      playerHp: 100,
      playerMaxHp: 100,
      stamina: 100,
      isSprinting: false,
      isExhausted: false,
      money: initialMoney,
      wantedStars: 0,
      wantedLabel: '',
      wantedEvading: false,
      bustProgress: 0,
      chaosScore: 0,
      chaosMultiplier: 1,
      chaosTimerRatio: 0,
      chaosLastAction: null,
      activeCityEvent: null,
      rfcsDiscovered: 0,
      rfcsTotal: 12,
      achievementsUnlocked: 0,
      achievementsTotal: 15,
      radioStationName: 'RADIO OFF',
      radioTicker: 'Press [{radio}] to tune RFC City Radio',
      cheatsUsed: false,
      retroTerminalMode: false,
      activeMission: null,
      missionLive: null,
      missionsCompletedCount: 0,
      missionsTotalCount: 8,
      rankLabel: 'INDIVIDUAL DRAFT',
      promptText: null,
      canInteract: false,
      fps: 60,
      playerX: 645,
      playerY: 760,
      playerAngle: Math.PI / 2,
      vehicleDots: [],
      ringingPhones: [],
      records: { ...initialRecords },
      settings: { ...initialSettings },
    };
  }

  getState(): Readonly<HudSnapshot> {
    return this.state;
  }

  patch(partial: Partial<HudSnapshot>): void {
    this.state = { ...this.state, ...partial };
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  subscribe(listener: StoreListener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
