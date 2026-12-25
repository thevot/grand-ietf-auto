export type CityEventId = 'packet_storm' | 'dns_failure' | 'routing_loop' | 'pigeon_takeover';

export type CheatCode =
  | '127.0.0.1'
  | '200OK'
  | '404'
  | '418'
  | 'PING'
  | 'RFC1149'
  | 'IPV6'
  | 'LOOPBACK'
  | 'LEGACY'
  | 'MAYHEM'
  | 'REBOOT'
  | 'RUNNINGCODE'
  | 'MUSTNOT'
  | 'NOHATS'
  | '1337';

export interface GameEventMap {
  'vehicle:entered': { vehicleId: string; vehicleName: string; protocolTag: string; hijacked: boolean };
  'vehicle:exited': { vehicleId: string };
  'vehicle:damaged': { vehicleId: string; amount: number; integrity: number; maxIntegrity: number };
  'vehicle:wrecked': { vehicleId: string; vehicleName: string };
  'vehicle:repaired': { vehicleId: string; integrity: number; fromWrecked?: boolean };
  'vehicle:resprayed': { vehicleId: string; colorHex: string; cost: number };
  'vehicle:horn': { vehicleId: string };
  'drift:ended': { vehicleId: string; points: number; durationMs: number };
  'stunt:jumped': { vehicleId: string; distanceMeters: number; points: number };
  'prop:hit': {
    propType: 'cone' | 'crate' | 'hydrant' | 'trash';
    broken: boolean;
    /** False when an NPC vehicle caused it; omitted/true means the player did. */
    byPlayer?: boolean;
  };
  'zone:entered': { districtId: string; districtName: string; subtitle: string; onFoot?: boolean };
  'npc:talked': { archetype: string; line: string };
  'npc:hit': { archetype: string; vehicleId: string; impactSpeed: number; byPlayer: boolean };
  'npc:punched': { archetype: string };
  'player:damaged': { amount: number; hp: number; maxHp: number; source: 'vehicle' };
  'player:ko': { fine: number; cause: 'vehicle' | 'water' };
  'patrol:rammed': { impactSpeed: number };
  'spot:interacted': { spotId: string; kind: string; message: string };
  'pigeon:spotted': { isCourier: boolean };
  'speed:milestone': { speedKmh: number };
  'chaos:routing_loop': { blockId: string };
  'chaos:action': { label: string; basePoints: number; totalScore: number; multiplier: number };
  'chaos:banked': { totalPoints: number; cashAwarded: number; isNewRecord: boolean };
  'wanted:changed': { stars: number; label: string; evading: boolean };
  'wanted:escaped': { maxStars: number; durationSeconds: number; bonusPoints: number };
  'wanted:busted': { fine: number; maxStars: number };
  'economy:changed': { money: number; delta: number; reason: string };
  'city_event:started': { id: CityEventId; title: string; description: string; durationMs: number };
  'city_event:ended': { id: CityEventId; title: string };
  'rfc:beacon_collected': { rfcNumber: number };
  'rfc:discovered': { number: number; title: string; category: string };
  'achievement:unlocked': { id: string; title: string; icon: string };
  'cheat:executed': { code: CheatCode; description: string; altersGameplay: boolean };
  'radio:changed': { stationId: string; stationName: string; ticker: string };
  'mission:waypoint_reached': { objectiveId: string };
  'mission:started': { missionId: string; code: string; title: string };
  'mission:updated': { missionId: string };
  'mission:completed': {
    missionId: string;
    title: string;
    reward: number;
    shouldRespected: boolean;
    mayCompleted: boolean;
    unlocksRfc: readonly number[];
  };
  'mission:failed': { missionId: string; title: string; reason: string };
  'mission:abandoned': { missionId: string; title: string };
  'record:broken': { label: string; valueText: string };
  'dispatcher:say': { text: string; kind: 'hint' | 'briefing' };
  'progress:rank': { rankIndex: number; rankName: string };
  'progress:verified': { missionId: string; title: string; bonus: number };
  'upgrade:purchased': { vehicleId: string; upgradeId: string; cost: number };
  'shop:open': { shopId: 'garage' };
  'toast:show': { message: string };
  'settings:changed': {
    muted: boolean;
    sfxVolume: number;
    radioVolume: number;
    reducedMotion: boolean;
    onFootControlMode: 'tank' | 'screen';
    showDebug: boolean;
  };
  /** `home`: the player went back to 127.0.0.1. `progress-reset`: the save was wiped. */
  'world:reset': { reason: 'home' | 'progress-reset' };
}

export type GameEventName = keyof GameEventMap;
type Listener<K extends GameEventName> = (payload: GameEventMap[K]) => void;

export class EventBus {
  private readonly listeners = new Map<GameEventName, Set<Listener<GameEventName>>>();

  on<K extends GameEventName>(event: K, listener: Listener<K>): () => void {
    let bucket = this.listeners.get(event);
    if (!bucket) {
      bucket = new Set();
      this.listeners.set(event, bucket);
    }
    const wrapped = listener as Listener<GameEventName>;
    bucket.add(wrapped);
    return () => this.off(event, listener);
  }

  once<K extends GameEventName>(event: K, listener: Listener<K>): () => void {
    const unsubscribe = this.on(event, (payload) => {
      unsubscribe();
      listener(payload);
    });
    return unsubscribe;
  }

  off<K extends GameEventName>(event: K, listener: Listener<K>): void {
    const bucket = this.listeners.get(event);
    if (!bucket) return;
    bucket.delete(listener as Listener<GameEventName>);
    if (bucket.size === 0) {
      this.listeners.delete(event);
    }
  }

  emit<K extends GameEventName>(event: K, payload: GameEventMap[K]): void {
    const bucket = this.listeners.get(event);
    if (!bucket || bucket.size === 0) return;
    for (const listener of Array.from(bucket)) {
      try {
        listener(payload);
      } catch (err) {
        console.error(`[EventBus] listener error on "${event}":`, err);
      }
    }
  }

  clear(): void {
    this.listeners.clear();
  }
}
