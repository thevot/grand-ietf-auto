import { loadRfcEntries } from '../core/ContentLoader';
import type { EventBus } from '../core/EventBus';
import type { SaveSystem } from '../core/SaveSystem';
import type { RfcEntry } from '../schemas/rfc';

/**
 * Pure TypeScript collectible RFC Encyclopedia engine (GDD §18–19).
 * Unlocks authentic RFC cards organically through free-roam exploration, driving,
 * interacting with landmarks, witnessing city events, or experimenting with cheats.
 */
export class RfcDexSystem {
  private readonly bus: EventBus;
  private readonly save: SaveSystem;
  private readonly catalog: readonly RfcEntry[];
  private readonly unsubs: (() => void)[] = [];

  constructor(bus: EventBus, save: SaveSystem) {
    this.bus = bus;
    this.save = save;
    this.catalog = loadRfcEntries();

    this.unsubs.push(
      bus.on('rfc:beacon_collected', ({ rfcNumber }) => {
        this.discover(rfcNumber);
      }),
      bus.on('vehicle:entered', ({ vehicleId }) => {
        if (vehicleId === 'tcp-classic') this.discover(9293);
        if (vehicleId === 'udp-buggy') this.discover(768);
        if (vehicleId === 'quic-gt') this.discover(9000);
      }),
      bus.on('spot:interacted', ({ kind }) => {
        if (kind === 'home_127') this.discover(1122);
        if (kind === 'dns_kiosk') this.discover(1034);
        if (kind === 'cafe_418') this.discover(2324);
        if (kind === 'garage_503') this.discover(9110);
        if (kind === 'coffee_machine') this.discover(7282);
      }),
      bus.on('zone:entered', ({ districtId }) => {
        if (districtId === 'downtown') this.discover(9110);
        if (districtId === 'dns-square') this.discover(2119);
        if (districtId === 'ietf-centre') this.discover(7282);
      }),
      bus.on('pigeon:spotted', ({ isCourier }) => {
        if (isCourier) this.discover(1149);
      }),
      bus.on('city_event:started', ({ id }) => {
        if (id === 'dns_failure') this.discover(1034);
        if (id === 'pigeon_takeover') this.discover(1149);
      }),
      bus.on('wanted:changed', ({ stars }) => {
        if (stars >= 1) this.discover(2119);
        if (stars >= 2) this.discover(8174);
      }),
      bus.on('cheat:executed', ({ code }) => {
        if (code === '127.0.0.1') this.discover(1122);
        if (code === '418') this.discover(2324);
        if (code === 'RFC1149') this.discover(1149);
        if (code === 'IPV6') this.discover(8200);
        if (code === 'MUSTNOT') this.discover(8174);
      }),
      bus.on('mission:completed', ({ unlocksRfc }) => {
        for (const rfcNum of unlocksRfc) {
          this.discover(rfcNum);
        }
      }),
    );
  }

  getCatalog(): readonly RfcEntry[] {
    return this.catalog;
  }

  getDiscoveredNumbers(): readonly number[] {
    return this.save.getData().discoveredRfcs;
  }

  isDiscovered(rfcNumber: number): boolean {
    return this.save.getData().discoveredRfcs.includes(rfcNumber);
  }

  getProgress(): { discovered: number; total: number } {
    return {
      discovered: this.save.getData().discoveredRfcs.length,
      total: this.catalog.length,
    };
  }

  discover(rfcNumber: number): boolean {
    const entry = this.catalog.find((r) => r.number === rfcNumber);
    if (!entry) return false;
    if (this.isDiscovered(rfcNumber)) return false;

    this.save.update((draft) => {
      if (!draft.discoveredRfcs.includes(rfcNumber)) {
        draft.discoveredRfcs.push(rfcNumber);
        draft.discoveredRfcs.sort((a, b) => a - b);
      }
      return draft;
    });

    this.bus.emit('rfc:discovered', {
      number: entry.number,
      title: entry.title,
      category: entry.category,
    });
    this.bus.emit('toast:show', {
      message: `📘 RFC ${entry.number} DISCOVERED — ${entry.title} [{dex}]`,
    });
    return true;
  }

  destroy(): void {
    for (const off of this.unsubs) off();
    this.unsubs.length = 0;
  }
}
