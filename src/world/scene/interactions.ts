import Phaser from 'phaser';
import { GAME_CONFIG } from '../../core/Config';
import { loadDialogues } from '../../core/ContentLoader';
import { generateCourierJob, type CourierJobPlan } from '../../systems/CourierJobSystem';
import type { MissionEngine } from '../../systems/MissionEngine';
import { RFC_CITY_LAYOUT, spotWorksFromVehicle, type InteractiveSpot } from '../CityMap';
import type { WorldScene } from '../WorldScene';
import type { PhoneRing } from './props';

const GARAGE_PAINT_PALETTE: readonly { name: string; hex: number; css: string }[] = [
  { name: 'CYBER CYAN', hex: 0x4cc9f0, css: '#4cc9f0' },
  { name: 'SYNTH MAGENTA', hex: 0xf72585, css: '#f72585' },
  { name: 'PACKET LIME', hex: 0x69d18c, css: '#69d18c' },
  { name: 'RFC GOLD', hex: 0xf4d35e, css: '#f4d35e' },
  { name: 'STANDARDS WHITE', hex: 0xf8f9fa, css: '#f8f9fa' },
];

export function findNearestSpot(x: number, y: number, maxRadius: number): InteractiveSpot | null {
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

/** What E does at landmarks and next to people, and the phones that ring with new drafts. */
export class Interactions {
  private readonly dialogues = loadDialogues();
  private dnsLookupIndex = 0;
  private cafeIndex = 0;
  private garagePaintIndex = 0;
  private phoneRingSoundMs = 0;

  constructor(
    private readonly scene: WorldScene,
    private readonly phoneRings: PhoneRing[],
  ) {}

  interact(): void {
    const px = this.scene.activeVehicle ? this.scene.activeVehicle.x : this.scene.player.x;
    const py = this.scene.activeVehicle ? this.scene.activeVehicle.y : this.scene.player.y;

    // 1. Check nearby interactive landmark spot (only 503 Garage works while seated inside a car!)
    const spot = findNearestSpot(px, py, GAME_CONFIG.INTERACT_RADIUS);
    if (spot && (!this.scene.activeVehicle || spotWorksFromVehicle(spot.kind))) {
      this.triggerSpot(spot);
      return;
    }

    // 2. Otherwise talk to nearest pedestrian when on foot
    if (!this.scene.activeVehicle) {
      const talked = this.scene.npcManager.talkToNearestNpc(px, py, GAME_CONFIG.INTERACT_RADIUS);
      if (talked) {
        this.scene.services.audio.playInteract();
        this.scene.services.bus.emit('npc:talked', talked);
      }
    }
  }

  private triggerSpot(spot: InteractiveSpot): void {
    let message = '';
    let offerToStart: ReturnType<MissionEngine['getNextOffer']> = null;
    let courierPlan: CourierJobPlan | null = null;
    let shouldOpenShop = false;
    if (spot.kind === 'dns_kiosk') {
      const activeMissionId = this.scene.services.missions.getActiveMission()?.spec.id;
      if (activeMissionId === 'whats-the-address') {
        message = 'DNS LOOKUP: store404.rfc.city -> 198.51.100.404 (TTL 60s)';
      } else {
        const lookups = this.dialogues.dnsLookups;
        message = lookups[this.dnsLookupIndex % lookups.length]!;
        this.dnsLookupIndex += 1;
      }
      this.scene.services.audio.playInteract();
    } else if (spot.kind === 'cafe_418') {
      const lines = this.dialogues.cafe418;
      const healed = this.scene.player.hp < this.scene.player.maxHp;
      this.scene.player.healFull();
      message = `${lines[this.cafeIndex % lines.length]!}${healed ? ' (+100% HP)' : ''}`;
      this.cafeIndex += 1;
      this.scene.services.audio.playInteract();
    } else if (spot.kind === 'phone_booth') {
      offerToStart = this.phoneOffer(spot);
      if (offerToStart) {
        message = `☎ DISPATCH · ${offerToStart.code}: ${offerToStart.title}`;
        this.scene.services.audio.playInteract();
      } else {
        message = '56K MODEM HANDSHAKE... CONNECT 33600/ARQ/V34!';
        this.scene.services.audio.playModem56k();
      }
    } else if (spot.kind === 'coffee_machine') {
      const healed = this.scene.player.hp < this.scene.player.maxHp;
      this.scene.player.healFull();
      message = healed
        ? 'COFFEE DISPENSED! (+100% HP & ROUGH CONSENSUS ENERGY)'
        : 'COFFEE DISPENSED! (+100% ROUGH CONSENSUS ENERGY)';
      this.scene.services.audio.playInteract();
    } else if (spot.kind === 'home_127') {
      const healed = this.scene.player.hp < this.scene.player.maxHp;
      this.scene.player.healFull();
      message = healed
        ? '127.0.0.1 HOME · RESTED & HEALED TO 100% HP!'
        : '127.0.0.1 HOME · THERE IS NO PLACE LIKE LOOPBACK.';
      this.scene.services.audio.playInteract();
    } else if (spot.kind === 'garage_503') {
      if (this.scene.activeVehicle) {
        const resprayCost = 50;
        if (this.scene.services.economy.spendMoney(resprayCost, '503 Garage Respray')) {
          const paint = GARAGE_PAINT_PALETTE[this.garagePaintIndex % GARAGE_PAINT_PALETTE.length]!;
          this.garagePaintIndex += 1;
          this.scene.activeVehicle.applyRespray(paint.hex);
          this.scene.services.audio.playRepair();
          this.scene.services.bus.emit('vehicle:resprayed', {
            vehicleId: this.scene.activeVehicle.spec.id,
            colorHex: paint.css,
            cost: resprayCost,
          });
          message = `503 GARAGE RESPRAY (${paint.name}) -$${resprayCost} · WANTED HEAT DROPPED!`;
        } else {
          this.scene.activeVehicle.repair();
          this.scene.services.audio.playRepair();
          message = '503 GARAGE · FREE EMERGENCY 200 OK REPAIR! ($50 FOR RESPRAY)';
        }
      } else {
        message = '503 GARAGE · DRIVE ANY CAR HERE FOR REPAIR & $50 RESPRAY!';
        this.scene.services.audio.playInteract();
      }
    } else if (spot.kind === 'garage_shop') {
      message = '503 GARAGE · TUNING SHOP: TLS ARMOR, JUMBO FRAMES, BBR ENGINE';
      this.scene.services.audio.playInteract();
      shouldOpenShop = true;
    } else if (spot.kind === 'courier_depot') {
      if (this.scene.services.missions.getActiveMission()) {
        message = 'COURIER DEPOT · FINISH OR ABANDON YOUR CURRENT DRAFT FIRST';
        this.scene.services.audio.playInteract();
      } else {
        const from = this.scene.getCurrentPosition();
        courierPlan = generateCourierJob(from);
        message = `📦 ${courierPlan.priority} PACKET · ${courierPlan.pickup.label} → ${courierPlan.dropoff.label} · TTL ${courierPlan.ttlSeconds}s · $${courierPlan.spec.reward}`;
        this.scene.services.audio.playInteract();
      }
    } else if (spot.kind === 'proxy_wash') {
      const stars = this.scene.services.wanted.getSnapshot().stars;
      const cost = stars * 60;
      if (stars <= 0) {
        message = 'PROXY PLAZA · NOTHING TO HIDE (0 STARS). COME BACK WHEN YOU ARE FAMOUS.';
        this.scene.services.audio.playInteract();
      } else if (this.scene.services.economy.spendMoney(cost, 'Proxy Wash')) {
        this.scene.services.wanted.clearWanted();
        this.scene.services.audio.playRepair();
        message = `PROXY WASH: -$${cost} · YOUR ${stars}★ IDENTITY IS NOW HIDDEN!`;
      } else {
        message = `PROXY PLAZA · YOU NEED $${cost} TO HIDE ${stars}★ (PROXIES ARE NOT FREE)`;
        this.scene.services.audio.playInteract();
      }
    }

    this.scene.effects.speechBubble(spot.x, spot.y - 26, message, '#57d6e6');
    this.scene.services.bus.emit('spot:interacted', { spotId: spot.id, kind: spot.kind, message });
    this.scene.services.bus.emit('toast:show', { message });
    if (shouldOpenShop) this.scene.services.bus.emit('shop:open', { shopId: 'garage' });

    // Start the offered draft AFTER announcing the interaction, so picking up the phone that offers a
    // draft can never instantly satisfy that draft's own "pick up a phone" MAY objective.
    if (offerToStart) {
      const here = this.scene.getCurrentPosition();
      const started = this.scene.services.missions.tryStartMission(offerToStart.id, {
        currentVehicleId: this.scene.activeVehicle?.spec.id ?? null,
        currentDistrictId: this.scene.getCurrentDistrictId(),
        startX: here.x,
        startY: here.y,
      });
      if (started) this.scene.services.dispatcher.brief(offerToStart.description);
    }

    if (courierPlan) {
      const here = this.scene.getCurrentPosition();
      const started = this.scene.services.missions.startAdhocMission(courierPlan.spec, {
        currentVehicleId: this.scene.activeVehicle?.spec.id ?? null,
        currentDistrictId: this.scene.getCurrentDistrictId(),
        startX: here.x,
        startY: here.y,
      });
      if (started) this.scene.services.dispatcher.brief(courierPlan.spec.description);
    }
  }

  /** Mission this phone would offer right now (null while a draft is active or nothing is unlocked). */
  phoneOffer(spot: InteractiveSpot): ReturnType<MissionEngine['getNextOffer']> {
    if (spot.kind !== 'phone_booth') return null;
    if (this.scene.services.missions.getActiveMission()) return null;
    return this.scene.services.missions.getNextOffer(spot.id === 'spot-phone-heights');
  }

  /** Animates the phones with a draft to offer and rings the nearest one. */
  updatePhones(
    dtMs: number,
    clockMs: number,
    playerX: number,
    playerY: number,
    reducedMotion: boolean,
  ): void {
    if (this.phoneRingSoundMs > 0) this.phoneRingSoundMs -= dtMs;
    let nearestRingingDist = Infinity;
    const wave = Math.sin(clockMs * 0.008);

    // Resolve the two possible offers once per frame instead of once per phone booth
    const draftActive = this.scene.services.missions.getActiveMission() !== null;
    const mainOffer = draftActive ? null : this.scene.services.missions.getNextOffer(false);
    const sideOffer = draftActive ? null : this.scene.services.missions.getNextOffer(true);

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

    if (nearestRingingDist < 560 && !this.scene.inputPaused) {
      if (this.phoneRingSoundMs <= 0) {
        this.phoneRingSoundMs = 3300;
        this.scene.services.audio.playPhoneRing(1 - nearestRingingDist / 620);
      }
    }
  }

  ringingPhones(): { x: number; y: number }[] {
    return this.phoneRings.filter((p) => p.ringing).map((p) => ({ x: p.spot.x, y: p.spot.y }));
  }
}
