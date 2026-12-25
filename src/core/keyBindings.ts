/**
 * Key assignments (GDD §25): up to two keys per action, changeable in Settings, and the one place
 * where on-screen hints learn which key to show. Keys are identified by their DOM keyCode, as
 * Phaser does, so letters follow the player's keyboard layout.
 */
export const KEY_ACTIONS = [
  { id: 'up', label: 'Forward / accelerate' },
  { id: 'down', label: 'Back / brake' },
  { id: 'left', label: 'Turn / steer left' },
  { id: 'right', label: 'Turn / steer right' },
  { id: 'jump', label: 'Jump / handbrake' },
  { id: 'sprint', label: 'Run' },
  { id: 'car', label: 'Get in or out of a car' },
  { id: 'interact', label: 'Interact' },
  { id: 'horn', label: 'Horn' },
  { id: 'punch', label: 'Punch' },
  { id: 'radio', label: 'Change radio station' },
  { id: 'repair', label: 'Roadside repair' },
  { id: 'missions', label: 'Missions' },
  { id: 'map', label: 'City map' },
  { id: 'dex', label: 'RFC Dex' },
  { id: 'console', label: 'Cheat console' },
] as const;

export type KeyAction = (typeof KEY_ACTIONS)[number]['id'];

export interface KeyBinding {
  code: number;
  label: string;
  /** Match the typed character instead of the key, for symbols that move between layouts. */
  chars?: string;
}

/** Only the actions the player changed; the others keep their defaults. */
export type KeyOverrides = Record<string, KeyBinding[]>;

export const KEYS_PER_ACTION = 2;

const key = (code: number, label: string): KeyBinding => ({ code, label });

export const DEFAULT_BINDINGS: Readonly<Record<KeyAction, readonly KeyBinding[]>> = {
  up: [key(38, '↑'), key(87, 'W')],
  down: [key(40, '↓'), key(83, 'S')],
  left: [key(37, '←'), key(65, 'A')],
  right: [key(39, '→'), key(68, 'D')],
  jump: [key(32, 'SPACE')],
  sprint: [key(16, 'SHIFT')],
  car: [key(70, 'F'), key(13, 'ENTER')],
  interact: [key(69, 'E')],
  horn: [key(72, 'H')],
  punch: [key(81, 'Q')],
  radio: [key(82, 'R')],
  repair: [key(89, 'Y')],
  missions: [key(74, 'J')],
  map: [key(77, 'M')],
  dex: [key(9, 'TAB')],
  console: [
    { code: 192, label: '`', chars: '`~' },
    // Where Italian keyboards, which lack a backquote, have the key left of 1.
    { code: 220, label: '\\', chars: '\\|' },
  ],
};

const KEY_NAMES: Readonly<Record<number, string>> = {
  8: 'BACKSPACE',
  9: 'TAB',
  13: 'ENTER',
  16: 'SHIFT',
  19: 'PAUSE',
  20: 'CAPS LOCK',
  32: 'SPACE',
  33: 'PAGE UP',
  34: 'PAGE DOWN',
  35: 'END',
  36: 'HOME',
  37: '←',
  38: '↑',
  39: '→',
  40: '↓',
  45: 'INSERT',
  46: 'DELETE',
  106: 'NUM *',
  107: 'NUM +',
  109: 'NUM -',
  110: 'NUM .',
  111: 'NUM /',
};

/** Keys kept for the game menu, the browser and the operating system. */
export function isReservedKey(code: number): boolean {
  return (
    code === 0 ||
    code === 27 || // Esc
    (code >= 112 && code <= 135) || // F1–F24
    code === 17 || // Ctrl
    code === 18 || // Alt
    (code >= 91 && code <= 93) || // Windows / Command and context menu
    code === 224 ||
    code === 225 || // AltGr
    code === 229 // text being composed
  );
}

/** Names a pressed key; `typed` (the event's `key`) labels the symbols that vary by layout. */
export function describeKey(code: number, typed: string): KeyBinding {
  let label = KEY_NAMES[code];
  if (!label) {
    if ((code >= 48 && code <= 57) || (code >= 65 && code <= 90)) label = String.fromCharCode(code);
    else if (code >= 96 && code <= 105) label = `NUM ${code - 96}`;
    else label = typed.length === 1 ? typed.toUpperCase() : `KEY ${code}`;
  }
  return { code, label };
}

/** Whether two assignments would answer to the same key press. */
function sameKey(a: KeyBinding, b: KeyBinding): boolean {
  // The console goes by character: it clashes only with a key that types it, whatever the code.
  // (The Italian "ò" shares the code of the American backquote.)
  if (a.chars || b.chars) return Boolean(a.chars?.includes(b.label) || b.chars?.includes(a.label));
  return a.code === b.code;
}

function isKeyAction(id: string): id is KeyAction {
  return KEY_ACTIONS.some((action) => action.id === id);
}

/** Defaults plus the player's changes, with every key given to one action only. */
export function effectiveBindings(overrides: KeyOverrides = {}): Record<KeyAction, KeyBinding[]> {
  const taken: KeyBinding[] = [];
  const claim = (keys: readonly KeyBinding[]) =>
    keys.slice(0, KEYS_PER_ACTION).filter((candidate) => {
      if (isReservedKey(candidate.code) || taken.some((t) => sameKey(t, candidate))) return false;
      taken.push(candidate);
      return true;
    });
  const result = {} as Record<KeyAction, KeyBinding[]>;
  // The player's choices first, so that a default never takes a key they gave to something else.
  for (const { id } of KEY_ACTIONS) {
    const chosen = overrides[id];
    if (chosen) result[id] = claim(chosen);
  }
  for (const { id } of KEY_ACTIONS) result[id] ??= claim(DEFAULT_BINDINGS[id]);
  return result;
}

/**
 * Gives `pressed` to one slot of an action. Whoever had that key receives the key the slot had, so
 * conflicts swap. Returns the overrides to save.
 */
export function rebind(
  overrides: KeyOverrides,
  action: KeyAction,
  slot: number,
  pressed: KeyBinding,
): KeyOverrides {
  const keys = effectiveBindings(overrides);
  const previous = keys[action][slot];
  for (const { id } of KEY_ACTIONS) {
    const index = keys[id].findIndex((k) => sameKey(k, pressed));
    if (index < 0) continue;
    // Already on this slot, or moving a key into an empty slot of its own action: nothing to do.
    if (id === action && (index === slot || !previous)) return overrides;
    if (previous) keys[id][index] = previous;
    else keys[id].splice(index, 1);
  }
  keys[action][Math.min(slot, keys[action].length)] = pressed;

  // Actions this version does not know (saved by a newer one) are carried along.
  const next: KeyOverrides = Object.fromEntries(
    Object.entries(overrides).filter(([id]) => !isKeyAction(id)),
  );
  for (const { id } of KEY_ACTIONS) {
    const usual = DEFAULT_BINDINGS[id];
    const changed =
      keys[id].length !== usual.length ||
      keys[id].some((k, i) => k.code !== usual[i]!.code || k.label !== usual[i]!.label);
    if (changed) next[id] = keys[id];
  }
  return next;
}

let current = effectiveBindings();
let version = 0;

/** Makes the player's saved choices the ones in use. */
export function applyKeyBindings(overrides?: KeyOverrides): void {
  const next = effectiveBindings(overrides);
  if (JSON.stringify(next) === JSON.stringify(current)) return;
  current = next;
  version += 1;
}

/** Changes whenever the keys do, for whatever caches them or their names. */
export function bindingsVersion(): number {
  return version;
}

export function keysFor(action: KeyAction): readonly KeyBinding[] {
  return current[action];
}

/** Replaces `{interact}` with the first key of the action and `{car+}` with all of them. */
export function withKeys(text: string): string {
  return text.replace(/\{([a-z]+)(\+?)\}/g, (token, id: string, all: string) => {
    if (!isKeyAction(id)) return token;
    const labels = current[id].map((k) => k.label);
    return (all ? labels.join(' / ') : labels[0]) || '—';
  });
}

/** The action a keyboard event is assigned to, if any. */
export function actionForEvent(event: { keyCode: number; key: string }): KeyAction | null {
  const matches = (k: KeyBinding) =>
    k.chars ? event.key.length === 1 && k.chars.includes(event.key) : k.code === event.keyCode;
  return KEY_ACTIONS.find(({ id }) => current[id].some(matches))?.id ?? null;
}
