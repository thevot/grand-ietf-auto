import type { RepairHint } from '../core/GameStore';
import {
  resetVirtualInput,
  virtualInput,
  type StickVector,
  type VirtualAction,
} from '../core/VirtualInput';
import { setStyle, setText } from './domPatch';

/** How far the joystick knob travels, and the pull below which it asks for nothing, in pixels. */
const JOY_RADIUS = 38;
const JOY_DEADZONE = 12;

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
  deadzone = JOY_DEADZONE,
): { up: boolean; down: boolean; left: boolean; right: boolean } {
  const dist = Math.hypot(dx, dy);
  if (dist < deadzone) {
    return { up: false, down: false, left: false, right: false };
  }
  const threshold = Math.max(deadzone * 0.6, dist * 0.52);
  return {
    up: dy < -threshold,
    down: dy > threshold,
    left: dx < -threshold,
    right: dx > threshold,
  };
}

/**
 * The same drag as a direction and a strength: a vector that reaches length 1 at the end of the knob's
 * travel, or null inside the dead zone. Exported for unit testing.
 */
export function resolveStickVector(dx: number, dy: number): StickVector | null {
  const dist = Math.hypot(dx, dy);
  if (dist < JOY_DEADZONE) return null;
  const scale = Math.min(1, dist / JOY_RADIUS) / dist;
  return { x: dx * scale, y: dy * scale };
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
  private readonly repairBtn: HTMLButtonElement;
  private readonly repairPriceEl: HTMLElement;

  private activeJoyPointerId: number | null = null;
  private joyOriginX = 0;
  private joyOriginY = 0;
  private mode: 'foot' | 'driving' = 'foot';
  private isOpen = true;

  private readonly onWindowBlur = () => this.releaseAll();

  constructor() {
    this.element = el('div', 'touch-controls');

    // Left: Virtual Joystick with subtle cardinal indicators
    this.joyBase = el('div', 'touch-joy-base');
    this.joyBase.append(
      el('span', 'touch-joy-arrow touch-joy-arrow--up', '▲'),
      el('span', 'touch-joy-arrow touch-joy-arrow--down', '▼'),
      el('span', 'touch-joy-arrow touch-joy-arrow--left', '◄'),
      el('span', 'touch-joy-arrow touch-joy-arrow--right', '►'),
    );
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
      virtualInput.up = false;
      virtualInput.down = false;
      virtualInput.left = false;
      virtualInput.right = false;
      virtualInput.stick = null;
    };
    this.joyBase.addEventListener('pointerup', endJoy);
    this.joyBase.addEventListener('pointercancel', endJoy);

    // Right: Contextual Action Buttons
    const actions = el('div', 'touch-actions');
    this.repairBtn = this.makeActionButton(
      'touch-btn touch-btn--small touch-btn--repair',
      'FIX',
      'repair',
    );
    this.repairPriceEl = el('span', 'touch-btn-price');
    this.repairBtn.append(this.repairPriceEl);
    this.repairBtn.style.display = 'none';
    this.useBtn = this.makeActionButton('touch-btn touch-btn--small touch-btn--use', 'USE', 'interact');
    this.enterBtn = this.makeActionButton('touch-btn touch-btn--enter', 'CAR', 'enter');
    this.sprintBtn = this.makeHoldButton('touch-btn touch-btn--small', 'RUN', 'shift');
    this.primaryActionBtn = this.makeActionButton(
      'touch-btn touch-btn--small',
      'HIT',
      'primary',
      'horn',
    );
    this.spaceBtn = this.makeActionButton(
      'touch-btn touch-btn--primary',
      'JUMP',
      'space',
      'space',
    );

    const topRow = el('div', 'touch-actions-row');
    // FIX comes first: the rows are right-aligned, so the other buttons stay put when it appears.
    topRow.append(this.repairBtn, this.useBtn, this.sprintBtn, this.primaryActionBtn);
    const bottomRow = el('div', 'touch-actions-row');
    bottomRow.append(this.enterBtn, this.spaceBtn);
    actions.append(topRow, bottomRow);

    this.element.append(this.joyBase, actions);
    window.addEventListener('blur', this.onWindowBlur);
  }

  private makeHoldButton(
    className: string,
    label: string,
    flag: 'shift' | 'space' | 'horn',
  ): HTMLButtonElement {
    const btn = el('button', className, label);
    btn.type = 'button';
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      btn.classList.add('touch-btn--pressed');
      btn.setPointerCapture(e.pointerId);
      navigator.vibrate?.(8);
      virtualInput[flag] = true;
    });
    const release = () => {
      btn.classList.remove('touch-btn--pressed');
      virtualInput[flag] = false;
    };
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    return btn;
  }

  private makeActionButton(
    className: string,
    label: string,
    action: VirtualAction,
    holdFlag?: 'space' | 'horn',
  ): HTMLButtonElement {
    const btn = el('button', className, label);
    btn.type = 'button';
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      btn.classList.add('touch-btn--pressed');
      btn.setPointerCapture(e.pointerId);
      navigator.vibrate?.(8);
      if (holdFlag) virtualInput[holdFlag] = true;
      virtualInput.onAction?.(action);
    });
    const release = () => {
      btn.classList.remove('touch-btn--pressed');
      if (holdFlag) virtualInput[holdFlag] = false;
    };
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    return btn;
  }

  private updateJoystick(clientX: number, clientY: number): void {
    const dx = clientX - this.joyOriginX;
    const dy = clientY - this.joyOriginY;
    const dist = Math.hypot(dx, dy);
    const clamped = dist > JOY_RADIUS ? JOY_RADIUS / dist : 1;
    this.joyKnob.style.transform = `translate(${dx * clamped}px, ${dy * clamped}px)`;

    const dirs = resolveJoystickDirections(dx, dy);
    virtualInput.up = dirs.up;
    virtualInput.down = dirs.down;
    virtualInput.left = dirs.left;
    virtualInput.right = dirs.right;
    virtualInput.stick = resolveStickVector(dx, dy);
  }

  public releaseAll(): void {
    resetVirtualInput();
    this.activeJoyPointerId = null;
    this.joyKnob.style.transform = 'translate(0px, 0px)';
  }

  public sync(opts: {
    visible: boolean;
    mode: 'foot' | 'driving';
    canEnterCar: boolean;
    canInteract: boolean;
    repair: RepairHint | null;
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
    this.syncRepair(opts.repair);
  }

  /** The FIX button shows up, with its price, only while a roadside repair is on offer. */
  private syncRepair(repair: RepairHint | null): void {
    setStyle(this.repairBtn, 'display', repair ? '' : 'none');
    if (!repair) {
      // Hidden under a finger, it may never hear the finger lift.
      this.repairBtn.classList.toggle('touch-btn--pressed', false);
      return;
    }
    setText(this.repairPriceEl, repair.cost > 0 ? `$${repair.cost}` : 'FREE');
    this.repairBtn.classList.toggle('touch-btn--highlight', !repair.inProgress);
    this.repairBtn.classList.toggle('touch-btn--busy', repair.inProgress);
    const label = repair.cost > 0 ? `Repair for $${repair.cost}` : 'Repair for free';
    if (this.repairBtn.getAttribute('aria-label') !== label) {
      this.repairBtn.setAttribute('aria-label', label);
    }
  }

  public destroy(): void {
    this.releaseAll();
    window.removeEventListener('blur', this.onWindowBlur);
  }
}
