import type { AchievementSystem } from '../systems/AchievementSystem';
import type { RfcDexSystem } from '../systems/RfcDexSystem';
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

export class RfcDexModal {
  public readonly element: HTMLElement;
  private readonly rfcDex: RfcDexSystem;
  private readonly achievements: AchievementSystem;
  private readonly onClose: () => void;

  private activeTab: 'rfcs' | 'achievements' = 'rfcs';
  private selectedRfcNumber: number;
  private isOpen = false;
  private readonly tabRfcBtn: HTMLButtonElement;
  private readonly tabAchBtn: HTMLButtonElement;
  private readonly bodyEl: HTMLElement;
  private readonly onKeyDown: (e: KeyboardEvent) => void;

  constructor(
    rfcDex: RfcDexSystem,
    achievements: AchievementSystem,
    onClose: () => void,
  ) {
    this.rfcDex = rfcDex;
    this.achievements = achievements;
    this.onClose = onClose;
    this.selectedRfcNumber = rfcDex.getCatalog()[0]?.number ?? 2119;

    this.element = el('div', 'hud-modal');
    const box = el('div', 'hud-modal-box hud-dex-box');

    const header = el('div', 'hud-modal-header');
    const tabs = el('div', 'hud-tabs');
    this.tabRfcBtn = el('button', 'hud-btn hud-btn--active', 'RFC DEX');
    this.tabRfcBtn.type = 'button';
    this.tabRfcBtn.addEventListener('click', () => {
      this.activeTab = 'rfcs';
      this.render();
    });

    this.tabAchBtn = el('button', 'hud-btn', 'ACHIEVEMENTS');
    this.tabAchBtn.type = 'button';
    this.tabAchBtn.addEventListener('click', () => {
      this.activeTab = 'achievements';
      this.render();
    });
    tabs.append(this.tabRfcBtn, this.tabAchBtn);

    const closeBtn = el('button', 'hud-btn', 'CLOSE [ESC]');
    closeBtn.type = 'button';
    closeBtn.addEventListener('click', () => this.onClose());

    header.append(tabs, closeBtn);

    this.bodyEl = el('div', 'hud-dex-body');
    box.append(header, this.bodyEl);
    this.element.append(box);

    this.onKeyDown = (e: KeyboardEvent) => {
      if (!this.isOpen) return;

      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        this.activeTab = this.activeTab === 'rfcs' ? 'achievements' : 'rfcs';
        this.render();
        return;
      }

      if (this.activeTab !== 'rfcs') return;
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;

      e.preventDefault();
      const catalog = this.rfcDex.getCatalog();
      if (catalog.length === 0) return;

      const currentIdx = catalog.findIndex((r) => r.number === this.selectedRfcNumber);
      const safeIdx = currentIdx === -1 ? 0 : currentIdx;
      const delta = e.key === 'ArrowDown' ? 1 : -1;
      const nextIdx = (safeIdx + delta + catalog.length) % catalog.length;
      this.selectedRfcNumber = catalog[nextIdx]!.number;
      this.render();
    };
    window.addEventListener('keydown', this.onKeyDown);
  }

  setOpen(open: boolean): void {
    this.isOpen = open;
    this.element.classList.toggle('hud-modal--open', open);
    if (open) {
      this.render();
    }
  }

  destroy(): void {
    window.removeEventListener('keydown', this.onKeyDown);
  }

  render(): void {
    keepFocus(this.element, () => this.rebuild());
  }

  private rebuild(): void {
    const rfcProg = this.rfcDex.getProgress();
    const achProg = this.achievements.getProgress();
    this.tabRfcBtn.textContent = `RFC DEX (${rfcProg.discovered}/${rfcProg.total})`;
    this.tabAchBtn.textContent = `ACHIEVEMENTS (${achProg.unlocked}/${achProg.total})`;
    this.tabRfcBtn.classList.toggle('hud-btn--active', this.activeTab === 'rfcs');
    this.tabAchBtn.classList.toggle('hud-btn--active', this.activeTab === 'achievements');

    this.bodyEl.replaceChildren();
    if (this.activeTab === 'rfcs') {
      this.renderRfcView();
    } else {
      this.renderAchievementsView();
    }
  }

  private renderRfcView(): void {
    const split = el('div', 'hud-dex-split');
    const listCol = el('div', 'hud-dex-list');
    const detailCol = el('div', 'hud-dex-detail');

    const catalog = this.rfcDex.getCatalog();
    let selectedItemEl: HTMLButtonElement | null = null;
    for (const entry of catalog) {
      const unlocked = this.rfcDex.isDiscovered(entry.number);
      const isSelected = entry.number === this.selectedRfcNumber;
      const item = el(
        'button',
        `hud-dex-item${isSelected ? ' hud-dex-item--selected' : ''}${unlocked ? '' : ' hud-dex-item--locked'}`,
      );
      item.type = 'button';
      item.append(
        el('span', 'hud-dex-num', `RFC ${entry.number}`),
        el('span', 'hud-dex-name', unlocked ? entry.title : 'Undiscovered · Explore RFC City'),
      );
      item.addEventListener('click', () => {
        this.selectedRfcNumber = entry.number;
        this.render();
      });
      if (isSelected) selectedItemEl = item;
      listCol.append(item);
    }

    const selected = catalog.find((r) => r.number === this.selectedRfcNumber) ?? catalog[0];
    if (selected) {
      const unlocked = this.rfcDex.isDiscovered(selected.number);
      const badgeRow = el('div', 'hud-dex-badges');
      badgeRow.append(
        el('span', 'hud-badge', selected.category.toUpperCase()),
        el('span', 'hud-badge hud-badge--drift', String(selected.year)),
      );
      detailCol.append(
        badgeRow,
        el('h2', 'hud-dex-title', `RFC ${selected.number}: ${unlocked ? selected.title : '???'}`),
      );

      if (unlocked) {
        detailCol.append(
          el('div', 'hud-dex-sec-label', 'IN 10 SECONDS'),
          el('p', 'hud-dex-copy', selected.shortSummary),
          el('div', 'hud-dex-sec-label', 'IN RFC CITY'),
          el('p', 'hud-dex-copy', selected.inGameConnection),
        );

        const details = el('details', 'hud-dex-tech');
        details.append(
          el('summary', undefined, 'Under the Hood (Technical Note)'),
          el('p', 'hud-dex-copy', selected.technicalNote),
        );
        detailCol.append(details);

        const link = el('a', 'hud-dex-link', `Read original RFC ${selected.number} on rfc-editor.org ↗`);
        link.href = selected.url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        detailCol.append(link);
      } else {
        detailCol.append(
          el('div', 'hud-dex-sec-label', 'HOW TO DISCOVER'),
          el('p', 'hud-dex-copy', selected.inGameConnection),
          el(
            'p',
            'hud-subtitle',
            'Tip: Use cheat code PING in the console (`) to highlight nearby undiscovered RFC beacons!',
          ),
        );
      }
    }

    split.append(listCol, detailCol);
    this.bodyEl.append(split);
    selectedItemEl?.scrollIntoView({ block: 'nearest' });
  }

  private renderAchievementsView(): void {
    const grid = el('div', 'hud-ach-grid');
    for (const ach of this.achievements.getCatalog()) {
      const unlocked = this.achievements.isUnlocked(ach.id);
      const card = el('div', `hud-ach-card${unlocked ? ' hud-ach-card--unlocked' : ''}`);
      card.append(
        el('div', 'hud-ach-icon', unlocked ? ach.icon : '🔒'),
        (() => {
          const info = el('div');
          info.append(
            el('div', 'hud-ach-title', ach.title),
            el('div', 'hud-ach-desc', ach.description),
          );
          return info;
        })(),
      );
      grid.append(card);
    }
    this.bodyEl.append(grid);
  }
}
