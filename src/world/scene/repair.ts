import { GAME_CONFIG } from '../../core/Config';
import type { RepairHint } from '../../core/GameStore';
import { quoteRepair, type RepairQuote } from '../../systems/RepairSystem';
import type { VehicleEntity } from '../entities/VehicleEntity';
import type { WorldScene } from '../WorldScene';

export const REPAIR_DURATION_MS = 2000;
/** Up to this speed the car counts as standing still. */
const STOPPED_KMH = 4;

/** The [Y] key: a roadside repair that takes a moment and needs the car to stand still. */
export class RoadsideRepair {
  private vehicle: VehicleEntity | null = null;
  private remainingMs = 0;

  constructor(private readonly scene: WorldScene) {}

  /** Starts repairing the car being driven, if it is stopped and there is something to fix. */
  request(): void {
    const vehicle = this.scene.activeVehicle;
    if (!vehicle || vehicle.sinking || this.vehicle === vehicle) return;
    const quote = this.quote(vehicle);
    if (quote.kind === 'intact') {
      this.say(vehicle, 'NOTHING TO REPAIR', '#f4eee3');
    } else if (quote.kind === 'unaffordable') {
      this.say(vehicle, `NEED $${quote.cost} · THE 503 GARAGE IS FREE`, '#ef6363');
    } else if (!isStopped(vehicle)) {
      this.say(vehicle, 'STOP TO REPAIR', '#f4d35e');
    } else {
      this.vehicle = vehicle;
      this.remainingMs = REPAIR_DURATION_MS;
      this.say(vehicle, 'REPAIRING · HOLD STILL', '#57d6e6');
    }
  }

  /** Forgets a repair in progress without a word, e.g. when the player is sent home. */
  abort(): void {
    this.vehicle = null;
  }

  tick(dtMs: number): void {
    const vehicle = this.vehicle;
    if (!vehicle) return;
    if (this.scene.activeVehicle !== vehicle || vehicle.sinking || !isStopped(vehicle)) {
      this.vehicle = null;
      this.say(vehicle, 'REPAIR CANCELLED', '#f4d35e');
      return;
    }
    this.remainingMs -= dtMs;
    if (this.remainingMs <= 0) {
      this.vehicle = null;
      this.finish(vehicle);
    }
  }

  /** What the HUD offers for [Y] right now: a price (0 for a free patch), or a repair under way. */
  hint(): RepairHint | null {
    const vehicle = this.scene.activeVehicle;
    if (!vehicle || vehicle.sinking) return null;
    const quote = this.quote(vehicle);
    if (quote.kind === 'intact') return null;
    const inProgress = this.vehicle === vehicle;
    if (!inProgress && !vehicle.isWrecked() && !isStopped(vehicle)) return null;
    return { cost: quote.kind === 'patch' ? 0 : quote.cost, inProgress };
  }

  private quote(vehicle: VehicleEntity): RepairQuote {
    const money = this.scene.services.economy.getBalance();
    return quoteRepair(vehicle.integrity, vehicle.spec.maxIntegrity, money);
  }

  private finish(vehicle: VehicleEntity): void {
    // Asked again: the damage or the wallet may have changed while waiting.
    const quote = this.quote(vehicle);
    if (quote.kind === 'intact' || quote.kind === 'unaffordable') return;
    const { economy, audio, bus } = this.scene.services;
    if (quote.kind === 'paid' && !economy.spendMoney(quote.cost, 'Roadside Repair')) return;

    const fromWrecked = vehicle.isWrecked();
    vehicle.repair(quote.integrity);
    audio.playRepair();
    bus.emit('vehicle:repaired', {
      vehicleId: vehicle.spec.id,
      integrity: vehicle.integrity,
      fromWrecked,
    });
    this.say(
      vehicle,
      quote.kind === 'paid' ? `200 OK · REPAIRED -$${quote.cost}` : 'FREE PATCH · HEAD FOR THE 503 GARAGE',
      '#69d18c',
    );
  }

  private say(vehicle: VehicleEntity, text: string, color: string): void {
    this.scene.effects.speechBubble(vehicle.x, vehicle.y - 28, text, color);
  }
}

function isStopped(vehicle: VehicleEntity): boolean {
  const { velocity } = vehicle.getBody();
  return Math.hypot(velocity.x, velocity.y) * GAME_CONFIG.SPEED_TO_KMH <= STOPPED_KMH;
}
