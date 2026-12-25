import { withKeys } from '../core/keyBindings';
import type { CheatEngine } from '../systems/CheatEngine';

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

export class CheatConsoleModal {
  public readonly element: HTMLElement;
  private readonly cheats: CheatEngine;
  private readonly onClose: () => void;
  private readonly logEl: HTMLElement;
  private readonly inputEl: HTMLInputElement;
  private closeBtn!: HTMLButtonElement;

  constructor(cheats: CheatEngine, onClose: () => void) {
    this.cheats = cheats;
    this.onClose = onClose;

    this.element = el('div', 'hud-modal');
    const box = el('div', 'hud-modal-box hud-console-box');

    const header = el('div', 'hud-modal-header');
    header.append(
      el('span', 'hud-title', 'RFC CITY TERMINAL — CHEAT CONSOLE'),
      (() => {
        this.closeBtn = el('button', 'hud-btn');
        this.closeBtn.type = 'button';
        this.closeBtn.addEventListener('click', () => this.onClose());
        return this.closeBtn;
      })(),
    );

    this.logEl = el('div', 'hud-console-log');
    this.logEl.setAttribute('role', 'log');
    this.appendLine('RFC City Interactive Terminal v0.4 — Type HELP for available codes.', 'info');

    const form = el('form', 'hud-console-form');
    const promptPrefix = el('span', 'hud-console-prefix', 'courier@127.0.0.1:~$');
    this.inputEl = el('input', 'hud-console-input');
    this.inputEl.type = 'text';
    this.inputEl.setAttribute('aria-label', 'Cheat code');
    this.inputEl.placeholder = 'Try: HELP, PING, 418, IPV6, RFC1149, 1337...';
    this.inputEl.autocomplete = 'off';
    this.inputEl.spellcheck = false;

    const runBtn = el('button', 'hud-btn', 'RUN');
    runBtn.type = 'submit';

    form.append(promptPrefix, this.inputEl, runBtn);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const raw = this.inputEl.value;
      if (!raw.trim()) return;
      this.appendLine(`> ${raw.trim()}`, 'cmd');
      const result = this.cheats.execute(raw);
      this.appendLine(result.output, result.ok ? 'ok' : 'err');
      this.inputEl.value = '';
    });

    box.append(header, this.logEl, form);
    this.element.append(box);
  }

  setOpen(open: boolean): void {
    this.element.classList.toggle('hud-modal--open', open);
    if (open) {
      this.closeBtn.textContent = withKeys('CLOSE [{console} / ESC]');
      window.setTimeout(() => this.inputEl.focus(), 20);
    } else {
      this.inputEl.blur();
    }
  }

  private appendLine(text: string, kind: 'info' | 'cmd' | 'ok' | 'err'): void {
    const line = el('div', `hud-console-line hud-console-line--${kind}`, text);
    this.logEl.append(line);
    while (this.logEl.children.length > 36) {
      this.logEl.firstElementChild?.remove();
    }
    this.logEl.scrollTop = this.logEl.scrollHeight;
  }
}
