import Phaser from 'phaser';
import { virtualInput } from '../../core/VirtualInput';

export interface ControlKeys {
  w: Phaser.Input.Keyboard.Key;
  a: Phaser.Input.Keyboard.Key;
  s: Phaser.Input.Keyboard.Key;
  d: Phaser.Input.Keyboard.Key;
  space: Phaser.Input.Keyboard.Key;
  shift: Phaser.Input.Keyboard.Key;
  f: Phaser.Input.Keyboard.Key;
  enter: Phaser.Input.Keyboard.Key;
  e: Phaser.Input.Keyboard.Key;
  h: Phaser.Input.Keyboard.Key;
  q: Phaser.Input.Keyboard.Key;
  r: Phaser.Input.Keyboard.Key;
  y: Phaser.Input.Keyboard.Key;
  cursors: Phaser.Types.Input.Keyboard.CursorKeys;
}

/** What the keys, the touch buttons and clicks on the game can make happen. */
export interface ControlActions {
  isDriving(): boolean;
  toggleVehicle(): void;
  jump(): void;
  interact(): void;
  honk(): void;
  punch(): void;
  cycleRadio(): void;
  quickRepair(): void;
}

/** Wires keyboard, touch and pointer input to the actions; held keys are read from the result. */
export function bindControls(scene: Phaser.Scene, actions: ControlActions): ControlKeys {
  const kb = scene.input.keyboard!;
  kb.addCapture([
    Phaser.Input.Keyboard.KeyCodes.SPACE,
    Phaser.Input.Keyboard.KeyCodes.ENTER,
    Phaser.Input.Keyboard.KeyCodes.UP,
    Phaser.Input.Keyboard.KeyCodes.DOWN,
    Phaser.Input.Keyboard.KeyCodes.LEFT,
    Phaser.Input.Keyboard.KeyCodes.RIGHT,
  ]);
  const keys: ControlKeys = {
    w: kb.addKey(Phaser.Input.Keyboard.KeyCodes.W),
    a: kb.addKey(Phaser.Input.Keyboard.KeyCodes.A),
    s: kb.addKey(Phaser.Input.Keyboard.KeyCodes.S),
    d: kb.addKey(Phaser.Input.Keyboard.KeyCodes.D),
    space: kb.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE),
    shift: kb.addKey(Phaser.Input.Keyboard.KeyCodes.SHIFT, false),
    f: kb.addKey(Phaser.Input.Keyboard.KeyCodes.F),
    enter: kb.addKey(Phaser.Input.Keyboard.KeyCodes.ENTER),
    e: kb.addKey(Phaser.Input.Keyboard.KeyCodes.E),
    h: kb.addKey(Phaser.Input.Keyboard.KeyCodes.H),
    q: kb.addKey(Phaser.Input.Keyboard.KeyCodes.Q),
    r: kb.addKey(Phaser.Input.Keyboard.KeyCodes.R),
    y: kb.addKey(Phaser.Input.Keyboard.KeyCodes.Y),
    cursors: kb.createCursorKeys(),
  };

  keys.f.on('down', () => actions.toggleVehicle());
  keys.enter.on('down', () => actions.toggleVehicle());
  keys.space.on('down', () => actions.jump());
  keys.e.on('down', () => actions.interact());
  keys.h.on('down', () => actions.honk());
  // Not CTRL: holding it while walking with W would close the browser tab.
  keys.q.on('down', () => actions.punch());
  virtualInput.onAction = (action) => {
    if (action === 'enter') {
      actions.toggleVehicle();
    } else if (action === 'interact') {
      actions.interact();
    } else if (action === 'space') {
      actions.jump();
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
  // [R] cycles RFC City Radio (GDD §25)
  keys.r.on('down', () => actions.cycleRadio());
  // [Y] emergency quick repair (also works via 503 Garage or 200OK cheat)
  keys.y.on('down', () => actions.quickRepair());
  return keys;
}
