import type { CheatCode, EventBus } from '../core/EventBus';

export interface CheatDefinition {
  code: CheatCode;
  description: string;
  altersGameplay: boolean;
}

export const CHEAT_CATALOG: readonly CheatDefinition[] = [
  { code: '127.0.0.1', description: 'Teleport straight home to Localhost.', altersGameplay: true },
  { code: '200OK', description: 'Instant 200 OK vehicle repair.', altersGameplay: true },
  { code: '404', description: '404 Not Found: stealth from patrols for 15s.', altersGameplay: true },
  { code: '418', description: 'Teapot party! Spawns celebratory tea cups (RFC 2324).', altersGameplay: false },
  { code: 'PING', description: 'Sonar ping revealing nearby RFC beacons & landmarks.', altersGameplay: false },
  { code: 'RFC1149', description: 'Trigger a Pigeon Takeover in Packet Park.', altersGameplay: false },
  { code: 'IPV6', description: 'Toggle absurdly long IPv6 license plates on nearby cars.', altersGameplay: false },
  { code: 'LOOPBACK', description: 'Return to where the active draft started.', altersGameplay: true },
  { code: 'LEGACY', description: 'Legacy mode: the traffic crawls, in sepia, for 30s.', altersGameplay: true },
  { code: 'MAYHEM', description: 'Double Chaos points and twice the combo time for 30s.', altersGameplay: true },
  { code: 'REBOOT', description: 'Clear Wanted stars and reset home motor pool.', altersGameplay: true },
  { code: 'RUNNINGCODE', description: 'Running code: 25% faster for 15s.', altersGameplay: true },
  { code: 'MUSTNOT', description: 'Disable Wanted stars for 30 seconds.', altersGameplay: true },
  { code: 'NOHATS', description: 'Toggle: nobody in the city wears a hat.', altersGameplay: false },
  { code: '1337', description: 'Toggle retro green-phosphor terminal display mode.', altersGameplay: false },
] as const;

export interface CheatResult {
  ok: boolean;
  output: string;
  code?: CheatCode;
}

/**
 * Safe allowlisted Cheat Console parser (GDD §21).
 * Zero eval, zero dynamic execution, protects competitive record integrity when gameplay cheats run.
 */
export class CheatEngine {
  private readonly bus: EventBus;
  private gameplayCheatsUsed = false;

  constructor(bus: EventBus) {
    this.bus = bus;
  }

  hasUsedGameplayCheats(): boolean {
    return this.gameplayCheatsUsed;
  }

  execute(rawInput: string): CheatResult {
    const normalized = rawInput.trim().toUpperCase().replace(/\s+/g, '');
    if (!normalized) {
      return { ok: false, output: 'Type HELP for available RFC City commands.' };
    }

    if (normalized === 'HELP' || normalized === '?') {
      const list = CHEAT_CATALOG.map((c) => c.code).join(' · ');
      return {
        ok: true,
        output: `AVAILABLE CODES: ${list}`,
      };
    }

    const match = CHEAT_CATALOG.find((c) => c.code === normalized);
    if (!match) {
      return {
        ok: false,
        output: `404 COMMAND NOT FOUND: "${normalized.slice(0, 24)}". Type HELP.`,
      };
    }

    if (match.altersGameplay) {
      this.gameplayCheatsUsed = true;
    }

    this.bus.emit('cheat:executed', {
      code: match.code,
      description: match.description,
      altersGameplay: match.altersGameplay,
    });

    return {
      ok: true,
      code: match.code,
      output: `200 OK [${match.code}] — ${match.description}`,
    };
  }
}
