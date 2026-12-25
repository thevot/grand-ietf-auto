import Phaser from 'phaser';
import { bindingsVersion, keysFor, type KeyAction } from '../../core/keyBindings';
import { virtualInput } from '../../core/VirtualInput';

/** What the keys, the touch buttons and clicks on the game can make happen. */
export interface ControlActions {
  isDriving(): boolean;
  toggleVehicle(): void;
  jump(): void;
  interact(): void;
  honk(): void;
  punch(): void;
  cycleRadio(): void;
  repair(): void;
}

export interface GameKeys {
  /** Whether a key of the action is held down. */
  isDown(action: KeyAction): boolean;
  /** Takes up keys changed in Settings. */
  sync(inputPaused: boolean): void;
}

/** Actions that matter for as long as their key is held. */
const HELD_ACTIONS: readonly KeyAction[] = ['up', 'down', 'left', 'right', 'jump', 'sprint', 'horn'];

/** Wires keyboard, touch and pointer input to the actions. */
export function bindControls(scene: Phaser.Scene, actions: ControlActions): GameKeys {
  const kb = scene.input.keyboard!;
  const { SPACE, ENTER, UP, DOWN, LEFT, RIGHT, SHIFT } = Phaser.Input.Keyboard.KeyCodes;
  const onPress: Partial<Record<KeyAction, () => void>> = {
    car: () => actions.toggleVehicle(),
    jump: () => actions.jump(),
    interact: () => actions.interact(),
    horn: () => actions.honk(),
    // Not CTRL by default: holding it while walking with W would close the browser tab.
    punch: () => actions.punch(),
    radio: () => actions.cycleRadio(),
    repair: () => actions.repair(),
  };
  const gameplay = [...new Set([...HELD_ACTIONS, ...(Object.keys(onPress) as KeyAction[])])];
  let bound = new Map<KeyAction, Phaser.Input.Keyboard.Key[]>();
  let version = -1;

  // Until a frame ends, Phaser reads its queue of key events again from the start each time a new one
  // arrives, so on a slow machine one press would act twice (in the car, then straight out).
  const oncePerEvent = (press: () => void) => {
    const handled = new WeakSet<KeyboardEvent>();
    return (_key: Phaser.Input.Keyboard.Key, event: KeyboardEvent) => {
      if (handled.has(event)) return;
      handled.add(event);
      press();
    };
  };

  const bind = (inputPaused: boolean) => {
    for (const keys of bound.values()) {
      for (const phaserKey of keys) kb.removeKey(phaserKey, true, true);
    }
    // Whatever they are assigned to, these must not scroll the page or press a focused button.
    kb.addCapture([SPACE, ENTER, UP, DOWN, LEFT, RIGHT]);
    bound = new Map(
      gameplay.map((action) => [
        action,
        keysFor(action).map(({ code }) => {
          // Shift is left to the browser.
          const phaserKey = kb.addKey(code, code !== SHIFT);
          const press = onPress[action];
          if (press) phaserKey.on('down', oncePerEvent(press));
          return phaserKey;
        }),
      ]),
    );
    // Adding captures switches them back on, but a window that is open needs its keys.
    if (inputPaused) kb.disableGlobalCapture();
    version = bindingsVersion();
  };
  bind(false);

  virtualInput.onAction = (action) => {
    if (action === 'enter') {
      actions.toggleVehicle();
    } else if (action === 'interact') {
      actions.interact();
    } else if (action === 'space') {
      actions.jump();
    } else if (action === 'repair') {
      actions.repair();
    } else if (action === 'primary') {
      if (actions.isDriving()) {
        actions.honk();
      } else {
        actions.punch();
      }
    }
  };
  // Left-click directly on the game canvas also punches while on foot
  scene.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
    if (pointer.leftButtonDown() && !actions.isDriving()) {
      actions.punch();
    }
  });

  return {
    isDown: (action) => bound.get(action)?.some((phaserKey) => phaserKey.isDown) ?? false,
    sync: (inputPaused) => {
      if (version !== bindingsVersion()) bind(inputPaused);
    },
  };
}
