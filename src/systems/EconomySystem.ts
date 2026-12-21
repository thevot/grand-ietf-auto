import type { EventBus } from '../core/EventBus';
import type { SaveSystem } from '../core/SaveSystem';

/**
 * Pure TypeScript lightweight Economy System (GDD §13).
 * Zero grinding, zero soft-lock: money funds optional garage paint & repairs.
 */
export class EconomySystem {
  private readonly bus: EventBus;
  private readonly save: SaveSystem;
  private readonly unsubs: (() => void)[] = [];

  constructor(bus: EventBus, save: SaveSystem) {
    this.bus = bus;
    this.save = save;

    this.unsubs.push(
      bus.on('chaos:banked', ({ cashAwarded }) => {
        this.addMoney(cashAwarded, 'Chaos Combo');
      }),
      bus.on('prop:hit', ({ propType, byPlayer }) => {
        if (byPlayer === false) return;
        if (propType === 'trash') {
          this.addMoney(15, 'Dropped Packets');
        }
      }),
      bus.on('wanted:busted', ({ fine }) => {
        if (fine > 0) {
          this.spendMoney(fine, 'Non-Compliant Fine');
        }
      }),
      bus.on('mission:completed', ({ reward, title }) => {
        this.addMoney(reward, `Mission: ${title}`);
      }),
      bus.on('progress:verified', ({ bonus, title }) => {
        this.addMoney(bonus, `Erratum Verified: ${title}`);
      }),
    );
  }

  getBalance(): number {
    return this.save.getData().money;
  }

  addMoney(amount: number, reason: string): number {
    if (amount <= 0) return this.getBalance();
    const updated = this.save.update((draft) => {
      draft.money += Math.round(amount);
      return draft;
    });
    this.bus.emit('economy:changed', {
      money: updated.money,
      delta: Math.round(amount),
      reason,
    });
    return updated.money;
  }

  spendMoney(amount: number, reason: string): boolean {
    const cost = Math.max(0, Math.round(amount));
    if (cost === 0) return true;
    if (this.getBalance() < cost) return false;
    const updated = this.save.update((draft) => {
      draft.money = Math.max(0, draft.money - cost);
      return draft;
    });
    this.bus.emit('economy:changed', {
      money: updated.money,
      delta: -cost,
      reason,
    });
    return true;
  }

  destroy(): void {
    for (const off of this.unsubs) off();
    this.unsubs.length = 0;
  }
}
