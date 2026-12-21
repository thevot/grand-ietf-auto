export interface TouchKeyDef {
  key: string;
  code: string;
  keyCode: number;
}

const KEYS: Record<string, TouchKeyDef> = {
  up: { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 },
  down: { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 },
  left: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
  right: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
  space: { key: ' ', code: 'Space', keyCode: 32 },
  shift: { key: 'Shift', code: 'ShiftLeft', keyCode: 16 },
  ctrl: { key: 'Control', code: 'ControlLeft', keyCode: 17 },
  f: { key: 'f', code: 'KeyF', keyCode: 70 },
  e: { key: 'e', code: 'KeyE', keyCode: 69 },
  h: { key: 'h', code: 'KeyH', keyCode: 72 },
};

function emitKey(def: TouchKeyDef, type: 'keydown' | 'keyup'): void {
  const evt = new KeyboardEvent(type, {
    key: def.key,
    code: def.code,
    bubbles: true,
    cancelable: true,
  });
  Object.defineProperty(evt, 'keyCode', { get: () => def.keyCode });
  Object.defineProperty(evt, 'which', { get: () => def.keyCode });
  window.dispatchEvent(evt);
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * Pure helper for converting a joystick drag delta into directional flags.
 * Exported for unit testing.
 */
export function resolveJoystickDirections(
  dx: number,
  dy: number,
  deadzone = 14,
): { up: boolean; down: boolean; left: boolean; right: boolean } {
  const dist = Math.hypot(dx, dy);
  if (dist < deadzone) {
    return { up: false, down: false, left: false, right: false };
  }
  const threshold = Math.max(deadzone * 0.6, dist * 0.38);
  return {
    up: dy < -threshold,
    down: dy > threshold,
    left: dx < -threshold,
    right: dx > threshold,
  };
}

export class TouchControlsOverlay {
  public readonly element: HTMLElement;
  private readonly joyBase: HTMLElement;
  private readonly joyKnob: HTMLElement;
  private readonly spaceBtn: HTMLButtonElement;
  private readonly primaryActionBtn: HTMLButtonElement;
  private readonly sprintBtn: HTMLButtonElement;
  private readonly enterBtn: HTMLButtonElement;
  private readonly useBtn: HTMLButtonElement;

  private activeJoyPointerId: number | null = null;
  private joyOriginX = 0;
  private joyOriginY = 0;
  private readonly heldKeys = new Set<string>();
  private mode: 'foot' | 'driving' = 'foot';
  private isOpen = true;

  private readonly onWindowBlur = () => this.releaseAll();

  constructor() {
    this.element = el('div', 'touch-controls');

    // Left: Virtual Joystick
    this.joyBase = el('div', 'touch-joy-base');
    this.joyKnob = el('div', 'touch-joy-knob');
    this.joyBase.append(this.joyKnob);

    this.joyBase.addEventListener('pointerdown', (e) => {
      if (this.activeJoyPointerId !== null) return;
      e.preventDefault();
      this.activeJoyPointerId = e.pointerId;
      this.joyBase.setPointerCapture(e.pointerId);
      const rect = this.joyBase.getBoundingClientRect();
      this.joyOriginX = rect.left + rect.width / 2;
      this.joyOriginY = rect.top + rect.height / 2;
      this.updateJoystick(e.clientX, e.clientY);
    });
    this.joyBase.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.activeJoyPointerId) return;
      e.preventDefault();
      this.updateJoystick(e.clientX, e.clientY);
    });
    const endJoy = (e: PointerEvent) => {
      if (e.pointerId !== this.activeJoyPointerId) return;
      this.activeJoyPointerId = null;
      this.joyKnob.style.transform = 'translate(0px, 0px)';
      this.setKeyHeld('up', false);
      this.setKeyHeld('down', false);
      this.setKeyHeld('left', false);
      this.setKeyHeld('right', false);
    };
    this.joyBase.addEventListener('pointerup', endJoy);
    this.joyBase.addEventListener('pointercancel', endJoy);

    // Right: Contextual Action Buttons
    const actions = el('div', 'touch-actions');
    this.useBtn = this.makeHoldButton('touch-btn touch-btn--small touch-btn--use', 'USE', 'e');
    this.enterBtn = this.makeHoldButton('touch-btn touch-btn--enter', 'CAR', 'f');
    this.sprintBtn = this.makeHoldButton('touch-btn touch-btn--small', 'RUN', 'shift');
    this.primaryActionBtn = this.makeHoldButton('touch-btn touch-btn--small', 'HIT', 'ctrl');
    this.spaceBtn = this.makeHoldButton('touch-btn touch-btn--primary', 'JUMP', 'space');

    const topRow = el('div', 'touch-actions-row');
    topRow.append(this.useBtn, this.sprintBtn, this.primaryActionBtn);
    const bottomRow = el('div', 'touch-actions-row');
    bottomRow.append(this.enterBtn, this.spaceBtn);
    actions.append(topRow, bottomRow);

    this.element.append(this.joyBase, actions);
    window.addEventListener('blur', this.onWindowBlur);
  }

  private makeHoldButton(className: string, label: string, keyName: string): HTMLButtonElement {
    const btn = el('button', className, label);
    btn.type = 'button';
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      btn.classList.add('touch-btn--pressed');
      btn.setPointerCapture(e.pointerId);
      const targetKey = keyName === 'ctrl' && this.mode === 'driving' ? 'h' : keyName;
      this.setKeyHeld(targetKey, true);
    });
    const release = () => {
      btn.classList.remove('touch-btn--pressed');
      this.setKeyHeld(keyName, false);
      if (keyName === 'ctrl') this.setKeyHeld('h', false);
    };
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    return btn;
  }

  private updateJoystick(clientX: number, clientY: number): void {
    const maxRadius = 38;
    const dx = clientX - this.joyOriginX;
    const dy = clientY - this.joyOriginY;
    const dist = Math.hypot(dx, dy);
    const clamped = dist > maxRadius ? maxRadius / dist : 1;
    this.joyKnob.style.transform = `translate(${dx * clamped}px, ${dy * clamped}px)`;

    const dirs = resolveJoystickDirections(dx, dy);
    this.setKeyHeld('up', dirs.up);
    this.setKeyHeld('down', dirs.down);
    this.setKeyHeld('left', dirs.left);
    this.setKeyHeld('right', dirs.right);
  }

  private setKeyHeld(name: string, down: boolean): void {
    const def = KEYS[name];
    if (!def) return;
    if (down && !this.heldKeys.has(name)) {
      this.heldKeys.add(name);
      emitKey(def, 'keydown');
    } else if (!down && this.heldKeys.has(name)) {
      this.heldKeys.delete(name);
      emitKey(def, 'keyup');
    }
  }

  public releaseAll(): void {
    for (const name of Array.from(this.heldKeys)) {
      const def = KEYS[name];
      if (def) emitKey(def, 'keyup');
    }
    this.heldKeys.clear();
    this.activeJoyPointerId = null;
    this.joyKnob.style.transform = 'translate(0px, 0px)';
  }

  public sync(opts: {
    visible: boolean;
    mode: 'foot' | 'driving';
    canEnterCar: boolean;
    canInteract: boolean;
  }): void {
    if (this.isOpen !== opts.visible) {
      this.isOpen = opts.visible;
      this.element.classList.toggle('touch-controls--hidden', !opts.visible);
      if (!opts.visible) this.releaseAll();
    }

    if (this.mode !== opts.mode) {
      this.mode = opts.mode;
      this.spaceBtn.textContent = opts.mode === 'driving' ? 'DRIFT' : 'JUMP';
      this.primaryActionBtn.textContent = opts.mode === 'driving' ? 'HORN' : 'HIT';
      this.enterBtn.textContent = opts.mode === 'driving' ? 'EXIT' : 'CAR';
      this.sprintBtn.style.display = opts.mode === 'driving' ? 'none' : '';
    }

    this.enterBtn.classList.toggle(
      'touch-btn--highlight',
      opts.mode === 'driving' || opts.canEnterCar,
    );
    this.useBtn.classList.toggle('touch-btn--highlight', opts.canInteract);
  }

  public destroy(): void {
    this.releaseAll();
    window.removeEventListener('blur', this.onWindowBlur);
  }
}
