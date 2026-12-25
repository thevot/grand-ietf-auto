import { GAME_CONFIG } from '../core/Config';
import { loadVehicleSpecs } from '../core/ContentLoader';
import type { EconomySystem } from '../systems/EconomySystem';
import {
  RANKS,
  UPGRADES,
  applyUpgrades,
  upgradePrice,
  type ProgressionSystem,
} from '../systems/ProgressionSystem';
import { keepFocus } from './dialog';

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

/** 503 Garage tuning shop: spend money on permanent per-model upgrades (TLS Armor, Jumbo Frames, BBR Engine). */
export class ShopModal {
  public readonly element: HTMLElement;
  private readonly progression: ProgressionSystem;
  private readonly economy: EconomySystem;
  private readonly onClose: () => void;
  private readonly bodyEl: HTMLElement;
  private readonly headerTitleEl: HTMLElement;
  private readonly vehicles = loadVehicleSpecs();
  private readonly onKeyDown: (e: KeyboardEvent) => void;
  private selectedVehicleId: string;
  private isOpen = false;

  constructor(progression: ProgressionSystem, economy: EconomySystem, onClose: () => void) {
    this.progression = progression;
    this.economy = economy;
    this.onClose = onClose;
    this.selectedVehicleId = this.vehicles[0]?.id ?? 'tcp-classic';

    this.element = el('div', 'hud-modal');
    const box = el('div', 'hud-modal-box hud-dex-box');

    const header = el('div', 'hud-modal-header');
    this.headerTitleEl = el('span', 'hud-title', '503 GARAGE · TUNING SHOP');
    const closeBtn = el('button', 'hud-btn', 'CLOSE [ESC]');
    closeBtn.type = 'button';
    closeBtn.addEventListener('click', () => this.onClose());
    header.append(this.headerTitleEl, closeBtn);

    this.bodyEl = el('div', 'hud-dex-body');
    box.append(header, this.bodyEl);
    this.element.append(box);

    this.onKeyDown = (e: KeyboardEvent) => {
      if (!this.isOpen) return;
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const idx = this.vehicles.findIndex((v) => v.id === this.selectedVehicleId);
      const delta = e.key === 'ArrowDown' ? 1 : -1;
      const next = (Math.max(0, idx) + delta + this.vehicles.length) % this.vehicles.length;
      this.selectedVehicleId = this.vehicles[next]!.id;
      this.render();
    };
    window.addEventListener('keydown', this.onKeyDown);
  }

  setOpen(open: boolean): void {
    this.isOpen = open;
    this.element.classList.toggle('hud-modal--open', open);
    if (open) this.render();
  }

  render(): void {
    keepFocus(this.element, () => this.rebuild());
  }

  private rebuild(): void {
    this.headerTitleEl.textContent = `503 GARAGE · TUNING SHOP · $${this.economy
      .getBalance()
      .toLocaleString('en-US')}`;
    this.bodyEl.replaceChildren();

    const split = el('div', 'hud-dex-split');
    const listCol = el('div', 'hud-dex-list');
    const detailCol = el('div', 'hud-dex-detail');

    for (const v of this.vehicles) {
      const owned = this.progression.getOwnedUpgrades(v.id).length;
      const item = el(
        'button',
        `hud-dex-item${v.id === this.selectedVehicleId ? ' hud-dex-item--selected' : ''}`,
      );
      item.type = 'button';
      item.append(
        el('span', 'hud-dex-num', `${v.protocolTag}${owned > 0 ? ` · ${owned}/${UPGRADES.length} MODS` : ''}`),
        el('span', 'hud-dex-name', v.name),
      );
      item.addEventListener('click', () => {
        this.selectedVehicleId = v.id;
        this.render();
      });
      listCol.append(item);
    }

    const base = this.vehicles.find((v) => v.id === this.selectedVehicleId) ?? this.vehicles[0];
    if (base) {
      const ownedIds = this.progression.getOwnedUpgrades(base.id);
      const now = applyUpgrades(base, ownedIds);

      detailCol.append(
        el('h2', 'hud-dex-title', base.name),
        el('p', 'hud-dex-copy', base.description),
        el('div', 'hud-subtitle', `RANK: ${this.progression.getRankLabel()}`),
        el('div', 'hud-dex-sec-label', 'CURRENT STATS (BASE → TUNED)'),
      );

      const statRows: readonly [string, string, string][] = [
        [
          'TOP SPEED',
          `${Math.round(base.maxSpeed * GAME_CONFIG.SPEED_TO_KMH)} km/h`,
          `${Math.round(now.maxSpeed * GAME_CONFIG.SPEED_TO_KMH)} km/h`,
        ],
        ['ACCELERATION', base.acceleration.toFixed(2), now.acceleration.toFixed(2)],
        ['CHASSIS', `${base.maxIntegrity} HP`, `${now.maxIntegrity} HP`],
        [
          'GRIP',
          `${Math.round(((0.98 - base.normalGrip) / 0.3) * 100)}`,
          `${Math.round(((0.98 - now.normalGrip) / 0.3) * 100)}`,
        ],
      ];
      for (const [label, from, to] of statRows) {
        const row = el('div', 'hud-shop-stat-row');
        row.append(
          el('span', 'hud-shop-stat-label', label),
          el('span', from === to ? 'hud-shop-stat-val' : 'hud-shop-stat-val hud-shop-stat-val--up', from === to ? from : `${from} → ${to}`),
        );
        detailCol.append(row);
      }

      detailCol.append(el('div', 'hud-dex-sec-label', 'AVAILABLE UPGRADES'));
      for (const up of UPGRADES) {
        const price = upgradePrice(base.id, up);
        const owned = ownedIds.includes(up.id);
        const rankMet = this.progression.getRankIndex() >= up.requiredRank;
        const missing = price - this.economy.getBalance();

        const card = el('div', 'hud-upgrade-card');
        const text = el('div', 'hud-upgrade-text');
        text.append(
          el('div', 'hud-upgrade-name', up.name),
          el('div', 'hud-subtitle', up.description),
        );

        const btn = el('button', 'hud-btn hud-btn--primary');
        btn.type = 'button';
        if (owned) {
          btn.textContent = '✓ INSTALLED';
          btn.disabled = true;
        } else if (!rankMet) {
          btn.textContent = `🔒 NEEDS ${RANKS[up.requiredRank]?.name ?? 'HIGHER RANK'}`;
          btn.disabled = true;
        } else if (missing > 0) {
          btn.textContent = `$${price} (NEED $${missing} MORE)`;
          btn.disabled = true;
        } else {
          btn.textContent = `BUY $${price}`;
          btn.addEventListener('click', () => {
            this.progression.buyUpgrade(base.id, up.id);
            this.render();
          });
        }
        card.append(text, btn);
        detailCol.append(card);
      }
    }

    split.append(listCol, detailCol);
    this.bodyEl.append(split);
  }

  destroy(): void {
    window.removeEventListener('keydown', this.onKeyDown);
  }
}
