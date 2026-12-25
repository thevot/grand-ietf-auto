import { GAME_CONFIG } from '../../core/Config';
import { withKeys } from '../../core/keyBindings';
import type { WantedSystem } from '../../systems/WantedSystem';
import { spotWorksFromVehicle, type DistrictZone } from '../CityMap';
import type { VehicleEntity } from '../entities/VehicleEntity';
import type { WorldScene } from '../WorldScene';
import { findNearestSpot } from './interactions';

/** What the current step computed that the HUD shows. */
export interface HudFrame {
  px: number;
  py: number;
  district: DistrictZone;
  allVehicles: readonly VehicleEntity[];
  wantedSnap: ReturnType<WantedSystem['getSnapshot']>;
  currentSpeedKmh: number;
  isDrifting: boolean;
  isHandbraking: boolean;
  liveDriftPoints: number;
  isAirborne: boolean;
}

/** Sends the HUD and the minimap a fresh snapshot of the world. */
export function publishHud(scene: WorldScene, frame: HudFrame): void {
  const { px, py, district, allVehicles, wantedSnap } = frame;
  const { currentSpeedKmh, isDrifting, isHandbraking, liveDriftPoints, isAirborne } = frame;
  const nearbyVehicle =
    scene.activeVehicle || scene.player.isSwimming
      ? null
      : scene.findNearestVehicle(GAME_CONFIG.ENTER_VEHICLE_RADIUS);
  const safeNearbyVehicle =
    nearbyVehicle && !scene.patrolManager.isPatrolVehicle(nearbyVehicle) ? nearbyVehicle : null;
  const nearbySpot = findNearestSpot(px, py, GAME_CONFIG.INTERACT_RADIUS);
  const nearbyNpc = scene.activeVehicle
    ? null
    : scene.npcManager.findNearestNpc(px, py, GAME_CONFIG.INTERACT_RADIUS);

  let prompt: string | null = null;
  let canInteract = false;
  if (safeNearbyVehicle) {
    const verb = safeNearbyVehicle.isTrafficControlled ? 'HIJACK' : 'DRIVE';
    prompt = `[{car+}] ${verb} ${safeNearbyVehicle.spec.name.toUpperCase()}`;
  } else if (nearbySpot && (!scene.activeVehicle || spotWorksFromVehicle(nearbySpot.kind))) {
    prompt =
      nearbySpot.kind === 'garage_503' && scene.activeVehicle
        ? '[{interact}] 503 GARAGE: REPAIR & $50 RESPRAY (DROPS WANTED)'
        : nearbySpot.kind === 'phone_booth' && scene.interactions.phoneOffer(nearbySpot)
          ? '[{interact}] ☎ ANSWER THE RINGING PHONE'
          : nearbySpot.prompt;
    canInteract = true;
  } else if (nearbyNpc) {
    prompt = `[{interact}] TALK TO ${nearbyNpc.archetype.toUpperCase()}`;
    canInteract = true;
  }
  const promptText = prompt === null ? null : withKeys(prompt);

  const vehicleDots = allVehicles.map((v) => ({
    x: v.x,
    y: v.y,
    color: v.spec.bodyColor,
    isTraffic: v.isTrafficControlled,
    isPatrol: scene.patrolManager.isPatrolVehicle(v),
  }));

  const chaosSnap = scene.services.chaos.getSnapshot();
  const activeEvent = scene.services.cityEvents.getActiveEvent();

  scene.services.store.patch({
    mode: scene.activeVehicle ? 'driving' : 'foot',
    zoneName: district.name,
    zoneSubtitle: district.subtitle,
    vehicleSpec: scene.activeVehicle?.spec ?? null,
    nearbyVehicleSpec: safeNearbyVehicle?.spec ?? null,
    speedKmh: currentSpeedKmh,
    integrity: scene.activeVehicle?.integrity ?? 100,
    maxIntegrity: scene.activeVehicle?.spec.maxIntegrity ?? 100,
    isDrifting,
    isHandbraking,
    liveDriftPoints,
    isAirborne,
    roadsideRepair: scene.roadsideRepair.hint(),
    isCarSurfing: !scene.activeVehicle && scene.player.jumpState.onCarRoof,
    isSwimming: !scene.activeVehicle && scene.player.isSwimming,
    playerHp: scene.player.hp,
    playerMaxHp: scene.player.maxHp,
    stamina: Math.round(scene.player.staminaState.value),
    isSprinting: !scene.activeVehicle && scene.player.isSprinting,
    isExhausted: scene.player.staminaState.exhausted,
    money: scene.services.economy.getBalance(),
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
    canInteract,
    missionLive: scene.services.missions.getLiveStatus(),
    rankLabel: scene.services.progression.getRankLabel(),
    fps: Math.round(scene.game.loop.actualFps),
    playerX: px,
    playerY: py,
    playerAngle: scene.activeVehicle ? scene.activeVehicle.rotation : scene.player.angle,
    vehicleDots,
    ringingPhones: scene.interactions.ringingPhones(),
    records: { ...scene.services.save.getData().records },
  });
}
