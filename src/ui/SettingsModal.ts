import type { RadioEngine } from '../audio/RadioEngine';
import type { SynthAudio } from '../audio/SynthAudio';
import type { EventBus } from '../core/EventBus';
import type { GameStore } from '../core/GameStore';
import {
  describeKey,
  effectiveBindings,
  isReservedKey,
  KEY_ACTIONS,
  KEYS_PER_ACTION,
  keysFor,
  rebind,
  type KeyAction,
} from '../core/keyBindings';
import type { SaveSystem } from '../core/SaveSystem';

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

export interface SettingsModalDeps {
  bus: EventBus;
  store: GameStore;
  save: SaveSystem;
  audio: SynthAudio;
  radio: RadioEngine;
  onResetAll: () => void;
  onClose: () => void;
}

export class SettingsModal {
  public readonly element: HTMLElement;
  private readonly deps: SettingsModalDeps;
  private readonly sfxSlider: HTMLInputElement;
  private readonly sfxValEl: HTMLElement;
  private readonly radioSlider: HTMLInputElement;
  private readonly radioValEl: HTMLElement;
  private readonly muteToggleBtn: HTMLButtonElement;
  private readonly motionToggleBtn: HTMLButtonElement;
  private readonly controlToggleBtn: HTMLButtonElement;
  private readonly resetBtn: HTMLButtonElement;
  private resetArmed = false;
  private readonly keyButtons: { action: KeyAction; slot: number; button: HTMLButtonElement }[] = [];
  private readonly keyStatusEl: HTMLElement;
  /** The key slot waiting for the next key press. */
  private capture: { action: KeyAction; slot: number; button: HTMLButtonElement } | null = null;
  private readonly onCaptureKey = (event: KeyboardEvent) => this.takeKey(event);

  constructor(deps: SettingsModalDeps) {
    this.deps = deps;
    this.element = el('div', 'hud-modal');

    const box = el('div', 'hud-modal-box hud-settings-box');
    const header = el('div', 'hud-modal-header');
    header.append(
      el('span', 'hud-title', 'SETTINGS & ACCESSIBILITY'),
      (() => {
        const closeBtn = el('button', 'hud-btn', 'CLOSE [ESC]');
        closeBtn.type = 'button';
        closeBtn.addEventListener('click', () => deps.onClose());
        return closeBtn;
      })(),
    );

    const grid = el('div', 'hud-settings-grid');

    // SFX Volume
    const sfxRow = el('div', 'hud-setting-row');
    sfxRow.append(el('span', 'hud-setting-label', 'SFX Volume'));
    const sfxCtrl = el('div', 'hud-setting-ctrl');
    this.sfxSlider = el('input', 'hud-slider');
    this.sfxSlider.type = 'range';
    this.sfxSlider.setAttribute('aria-label', 'Sound effects volume');
    this.sfxSlider.min = '0';
    this.sfxSlider.max = '100';
    this.sfxValEl = el('span', 'hud-setting-val', '70%');
    this.sfxSlider.addEventListener('input', () => {
      const vol = Number(this.sfxSlider.value) / 100;
      this.deps.audio.setVolume(vol);
      this.persistSettings((s) => {
        s.sfxVolume = vol;
      });
    });
    sfxCtrl.append(this.sfxSlider, this.sfxValEl);
    sfxRow.append(sfxCtrl);

    // Radio Volume
    const radioRow = el('div', 'hud-setting-row');
    radioRow.append(el('span', 'hud-setting-label', 'Radio Volume'));
    const radioCtrl = el('div', 'hud-setting-ctrl');
    this.radioSlider = el('input', 'hud-slider');
    this.radioSlider.type = 'range';
    this.radioSlider.setAttribute('aria-label', 'Radio volume');
    this.radioSlider.min = '0';
    this.radioSlider.max = '100';
    this.radioValEl = el('span', 'hud-setting-val', '60%');
    this.radioSlider.addEventListener('input', () => {
      const vol = Number(this.radioSlider.value) / 100;
      this.deps.radio.setVolume(vol);
      this.persistSettings((s) => {
        s.radioVolume = vol;
      });
    });
    radioCtrl.append(this.radioSlider, this.radioValEl);
    radioRow.append(radioCtrl);

    // Master Mute
    const muteRow = el('div', 'hud-setting-row');
    muteRow.append(el('span', 'hud-setting-label', 'Master Audio'));
    this.muteToggleBtn = el('button', 'hud-btn', 'ENABLED');
    this.muteToggleBtn.type = 'button';
    this.muteToggleBtn.addEventListener('click', () => {
      const next = !this.deps.store.getState().settings.muted;
      this.deps.audio.setMuted(next);
      this.deps.radio.setMuted(next);
      this.persistSettings((s) => {
        s.muted = next;
      });
    });
    muteRow.append(this.muteToggleBtn);

    // Reduced Motion
    const motionRow = el('div', 'hud-setting-row');
    motionRow.append(
      (() => {
        const wrap = el('div');
        wrap.append(
          el('div', 'hud-setting-label', 'Reduced Motion'),
          el('div', 'hud-subtitle', 'Disables screen shake, strobes & lowers 3D depth'),
        );
        return wrap;
      })(),
    );
    this.motionToggleBtn = el('button', 'hud-btn', 'FULL');
    this.motionToggleBtn.type = 'button';
    this.motionToggleBtn.addEventListener('click', () => {
      const next = !this.deps.store.getState().settings.reducedMotion;
      this.persistSettings((s) => {
        s.reducedMotion = next;
      });
    });
    motionRow.append(this.motionToggleBtn);

    // On-Foot Control Mode
    const ctrlRow = el('div', 'hud-setting-row');
    ctrlRow.append(
      (() => {
        const wrap = el('div');
        wrap.append(
          el('div', 'hud-setting-label', 'On-Foot Controls'),
          el('div', 'hud-subtitle', 'GTA 1 Tank (left/right turn) or Screen-Relative'),
        );
        return wrap;
      })(),
    );
    this.controlToggleBtn = el('button', 'hud-btn', 'GTA 1 TANK');
    this.controlToggleBtn.type = 'button';
    this.controlToggleBtn.addEventListener('click', () => {
      const cur = this.deps.store.getState().settings.onFootControlMode;
      const next = cur === 'tank' ? 'screen' : 'tank';
      this.persistSettings((s) => {
        s.onFootControlMode = next;
      });
    });
    ctrlRow.append(this.controlToggleBtn);

    // Which keys do what
    const keysRow = el('div', 'hud-setting-row hud-setting-row--keys');
    const keysHeading = el('div', 'hud-keys-heading');
    const keysTitle = el('div');
    keysTitle.append(
      el('div', 'hud-setting-label', 'Keys'),
      el('div', 'hud-subtitle', 'Click a key, then press the new one. Esc cancels.'),
    );
    const restoreKeysBtn = el('button', 'hud-btn', 'RESTORE DEFAULTS');
    restoreKeysBtn.type = 'button';
    restoreKeysBtn.addEventListener('click', () => {
      this.stopCapture();
      this.persistSettings((s) => {
        delete s.keyBindings;
      });
      this.keyStatusEl.textContent = 'Default keys restored.';
    });
    keysHeading.append(keysTitle, restoreKeysBtn);

    this.keyStatusEl = el('div', 'hud-keys-status');
    this.keyStatusEl.setAttribute('role', 'status');

    const keysList = el('div', 'hud-keys-list');
    for (const { id, label } of KEY_ACTIONS) {
      const item = el('div', 'hud-keys-item');
      item.append(el('span', 'hud-setting-label', label));
      for (let slot = 0; slot < KEYS_PER_ACTION; slot++) {
        const button = el('button', 'hud-btn hud-keys-key');
        button.type = 'button';
        button.addEventListener('click', () => this.startCapture(id, slot, button));
        this.keyButtons.push({ action: id, slot, button });
        item.append(button);
      }
      keysList.append(item);
    }
    keysRow.append(keysHeading, this.keyStatusEl, keysList);

    // Danger zone: two-step Reset Save Data
    const resetRow = el('div', 'hud-setting-row hud-setting-row--danger');
    resetRow.append(
      (() => {
        const wrap = el('div');
        wrap.append(
          el('div', 'hud-setting-label', 'Local Save Data'),
          el('div', 'hud-subtitle', 'Clears cash, records, RFC Dex, missions & trophies'),
        );
        return wrap;
      })(),
    );
    this.resetBtn = el('button', 'hud-btn hud-btn--danger', 'RESET PROGRESS');
    this.resetBtn.type = 'button';
    this.resetBtn.addEventListener('click', () => {
      if (!this.resetArmed) {
        this.resetArmed = true;
        this.resetBtn.textContent = 'CONFIRM RESET?';
        return;
      }
      this.resetArmed = false;
      this.resetBtn.textContent = 'RESET PROGRESS';
      this.deps.onResetAll();
      this.deps.onClose();
    });
    resetRow.append(this.resetBtn);

    grid.append(sfxRow, radioRow, muteRow, motionRow, ctrlRow, keysRow, resetRow);
    box.append(header, grid);
    // Clicking anywhere else gives up waiting for a key.
    box.addEventListener('click', (event) => {
      if (this.capture && event.target !== this.capture.button) this.stopCapture();
    });
    this.element.append(box);
  }

  setOpen(open: boolean): void {
    this.element.classList.toggle('hud-modal--open', open);
    if (open) {
      this.resetArmed = false;
      this.resetBtn.textContent = 'RESET PROGRESS';
      this.keyStatusEl.textContent = '';
      this.syncUI();
    } else {
      this.stopCapture();
    }
  }

  private startCapture(action: KeyAction, slot: number, button: HTMLButtonElement): void {
    this.stopCapture();
    this.capture = { action, slot, button };
    button.textContent = 'PRESS…';
    button.classList.add('hud-btn--active');
    this.keyStatusEl.textContent = `Press a key for "${actionLabel(action)}".`;
    // Capture phase: it must get the key before the game and the window shortcuts do.
    window.addEventListener('keydown', this.onCaptureKey, true);
  }

  private stopCapture(): void {
    if (!this.capture) return;
    window.removeEventListener('keydown', this.onCaptureKey, true);
    this.capture = null;
    this.keyStatusEl.textContent = '';
    this.syncKeys();
  }

  private takeKey(event: KeyboardEvent): void {
    if (!this.capture) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.repeat) return;
    if (event.key === 'Escape') {
      this.stopCapture();
      return;
    }
    if (isReservedKey(event.keyCode) || event.ctrlKey || event.altKey || event.metaKey) {
      this.keyStatusEl.textContent = 'That key is reserved. Press another one, or Esc to cancel.';
      return;
    }

    const { action, slot } = this.capture;
    const pressed = describeKey(event.keyCode, event.key);
    const saved = this.deps.save.getData().settings.keyBindings ?? {};
    const next = rebind(saved, action, slot, pressed);
    const before = effectiveBindings(saved);
    const after = effectiveBindings(next);
    // Whoever had the key before now has something else, or one key less.
    const other = KEY_ACTIONS.find(
      ({ id }) => id !== action && JSON.stringify(before[id]) !== JSON.stringify(after[id]),
    );
    this.stopCapture();
    this.persistSettings((s) => {
      if (Object.keys(next).length > 0) s.keyBindings = next;
      else delete s.keyBindings;
    });
    const taken = after[action][slot]?.label ?? pressed.label;
    const theirs = other ? after[other.id].map((k) => k.label).join(' / ') || 'no key' : '';
    this.keyStatusEl.textContent =
      `${taken} now does "${actionLabel(action)}".` +
      (other ? ` "${other.label}" now has ${theirs}.` : '');
  }

  private syncKeys(): void {
    for (const { action, slot, button } of this.keyButtons) {
      const label = keysFor(action)[slot]?.label;
      button.textContent = label ?? '—';
      button.classList.remove('hud-btn--active');
      button.setAttribute(
        'aria-label',
        `${actionLabel(action)}, key ${slot + 1}: ${label ?? 'none'}. Change`,
      );
    }
  }

  private persistSettings(mutate: (s: ReturnType<SaveSystem['getData']>['settings']) => void): void {
    const saved = this.deps.save.update((draft) => {
      mutate(draft.settings);
      return draft;
    });
    this.deps.store.patch({ settings: { ...saved.settings } });
    this.deps.bus.emit('settings:changed', saved.settings);
    this.syncUI();
  }

  private syncUI(): void {
    const s = this.deps.store.getState().settings;
    this.sfxSlider.value = String(Math.round(s.sfxVolume * 100));
    this.sfxValEl.textContent = `${Math.round(s.sfxVolume * 100)}%`;

    this.radioSlider.value = String(Math.round(s.radioVolume * 100));
    this.radioValEl.textContent = `${Math.round(s.radioVolume * 100)}%`;

    this.muteToggleBtn.textContent = s.muted ? 'MUTED' : 'ENABLED';
    this.muteToggleBtn.classList.toggle('hud-btn--active', !s.muted);

    this.motionToggleBtn.textContent = s.reducedMotion ? 'REDUCED' : 'FULL';
    this.motionToggleBtn.classList.toggle('hud-btn--active', s.reducedMotion);

    this.controlToggleBtn.textContent =
      s.onFootControlMode === 'tank' ? 'GTA 1 TANK' : 'SCREEN-RELATIVE';
    this.controlToggleBtn.classList.toggle('hud-btn--active', s.onFootControlMode === 'tank');
    this.syncKeys();
  }
}

function actionLabel(action: KeyAction): string {
  return KEY_ACTIONS.find(({ id }) => id === action)!.label;
}
