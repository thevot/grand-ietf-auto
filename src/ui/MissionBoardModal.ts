import { withKeys } from '../core/keyBindings';
import type { MissionEngine, MissionStartContext } from '../systems/MissionEngine';
import type { ProgressionSystem } from '../systems/ProgressionSystem';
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

export class MissionBoardModal {
  public readonly element: HTMLElement;
  private readonly missions: MissionEngine;
  private readonly progression: ProgressionSystem;
  private readonly getContext: () => MissionStartContext;
  private readonly onClose: (startedMission?: boolean) => void;

  private isOpen = false;
  private selectedMissionId: string;
  private readonly bodyEl: HTMLElement;
  private readonly headerTitleEl: HTMLElement;
  private readonly closeBtn: HTMLButtonElement;
  private readonly onKeyDown: (e: KeyboardEvent) => void;

  constructor(
    missions: MissionEngine,
    progression: ProgressionSystem,
    getContext: () => MissionStartContext,
    onClose: (startedMission?: boolean) => void,
  ) {
    this.missions = missions;
    this.progression = progression;
    this.getContext = getContext;
    this.onClose = onClose;
    this.selectedMissionId = missions.getCatalog()[0]?.id ?? 'hello-world';

    this.element = el('div', 'hud-modal');
    const box = el('div', 'hud-modal-box hud-dex-box');

    const header = el('div', 'hud-modal-header');
    this.headerTitleEl = el('span', 'hud-title', 'INTERNET-DRAFT DISPATCH · OPTIONAL MISSIONS');
    this.closeBtn = el('button', 'hud-btn');
    this.closeBtn.type = 'button';
    this.closeBtn.addEventListener('click', () => this.onClose());
    header.append(this.headerTitleEl, this.closeBtn);

    this.bodyEl = el('div', 'hud-dex-body');
    box.append(header, this.bodyEl);
    this.element.append(box);

    this.onKeyDown = (e: KeyboardEvent) => {
      if (!this.isOpen) return;
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;

      e.preventDefault();
      const catalog = this.missions.getCatalog();
      if (catalog.length === 0) return;

      const idx = catalog.findIndex((m) => m.id === this.selectedMissionId);
      const safeIdx = idx === -1 ? 0 : idx;
      const delta = e.key === 'ArrowDown' ? 1 : -1;
      const nextIdx = (safeIdx + delta + catalog.length) % catalog.length;
      this.selectedMissionId = catalog[nextIdx]!.id;
      this.render();
    };
    window.addEventListener('keydown', this.onKeyDown);
  }

  setOpen(open: boolean): void {
    this.isOpen = open;
    this.element.classList.toggle('hud-modal--open', open);
    if (open) {
      this.closeBtn.textContent = withKeys('CLOSE [{missions} / ESC]');
      const active = this.missions.getActiveMission();
      const failedId = this.missions.getLastFailedMissionId();
      if (active) this.selectedMissionId = active.spec.id;
      else if (failedId) this.selectedMissionId = failedId;
      this.render();
    }
  }

  render(): void {
    keepFocus(this.element, () => this.rebuild());
  }

  private rebuild(): void {
    const catalog = this.missions.getCatalog();
    const completedIds = this.missions.getCompletedMissionIds();
    const active = this.missions.getActiveMission();

    this.headerTitleEl.textContent = `INTERNET-DRAFT DISPATCH (${completedIds.length}/${catalog.length} PUBLISHED · 100% OPTIONAL)`;
    this.bodyEl.replaceChildren();

    const split = el('div', 'hud-dex-split');
    const listCol = el('div', 'hud-dex-list');
    const detailCol = el('div', 'hud-dex-detail');

    let selectedEl: HTMLButtonElement | null = null;
    for (const m of catalog) {
      const isSelected = m.id === this.selectedMissionId;
      const isRunning = active?.spec.id === m.id;
      const isDone = completedIds.includes(m.id);
      const isLocked = !this.missions.isUnlocked(m.id);

      const item = el(
        'button',
        `hud-dex-item${isSelected ? ' hud-dex-item--selected' : ''}${
          isLocked ? ' hud-dex-item--locked' : ''
        }`,
      );
      item.type = 'button';

      const statusTag = isRunning
        ? ' ● ACTIVE'
        : isDone
          ? this.progression.getErratumStatus(m.id) === 'verified'
            ? ' ★ VERIFIED'
            : ' ✓ PUBLISHED ⚑'
          : isLocked
            ? ' 🔒 IN REVIEW'
            : m.category === 'side' && !m.code.startsWith('SIDE')
              ? ' · SIDE'
              : '';

      item.append(
        el('span', 'hud-dex-num', `${m.code}${statusTag}`),
        el('span', 'hud-dex-name', m.title),
      );
      item.addEventListener('click', () => {
        this.selectedMissionId = m.id;
        this.render();
      });
      if (isSelected) selectedEl = item;
      listCol.append(item);
    }

    const selected = catalog.find((m) => m.id === this.selectedMissionId) ?? catalog[0];
    if (selected) {
      const isRunning = active?.spec.id === selected.id;
      const isDone = completedIds.includes(selected.id);

      const badgeRow = el('div', 'hud-dex-badges');
      badgeRow.append(
        el('span', 'hud-badge', selected.code),
        el('span', 'hud-badge hud-badge--drift', selected.concept.toUpperCase()),
        ...(selected.repeatable ? [el('span', 'hud-badge', 'REPEATABLE')] : []),
      );

      detailCol.append(
        badgeRow,
        el('h2', 'hud-dex-title', selected.title),
        el('p', 'hud-dex-copy', selected.description),
        el('div', 'hud-dex-sec-label', 'BCP 14 REQUIREMENTS (RFC 2119 / 8174)'),
      );

      const objList = el('div', 'hud-mission-obj-list');
      for (const obj of selected.objectives) {
        const row = el('div', 'hud-mission-obj-row');
        row.append(
          el('span', `hud-bcp-pill hud-bcp-pill--${obj.level.toLowerCase()}`, obj.level),
          el('span', 'hud-mission-obj-text', withKeys(obj.label)),
        );
        objList.append(row);
      }
      detailCol.append(objList);

      const rewardLine = el('div', 'hud-mission-reward-row');
      rewardLine.append(
        el('span', 'hud-money', `$${selected.reward}`),
        el(
          'span',
          'hud-subtitle',
          `Mandatory · Recommended · Optional (+$100 MAY bonus)${
            selected.unlocksRfc.length > 0
              ? ` · Unlocks RFC ${selected.unlocksRfc.join(', ')}`
              : ''
          }`,
        ),
      );
      detailCol.append(rewardLine);

      // Errata: best SHOULD / MAY result ever achieved on this draft (Reported -> Verified)
      const medal = this.progression.getMedal(selected.id);
      if (medal) {
        const verified = medal.should && medal.may;
        const medalRow = el('div', 'hud-medal-row');
        medalRow.append(
          el('span', 'hud-bcp-pill hud-bcp-pill--must', 'MUST ✓'),
          el(
            'span',
            `hud-bcp-pill hud-bcp-pill--should${medal.should ? '' : ' hud-bcp-pill--missed'}`,
            medal.should ? 'SHOULD ✓' : 'SHOULD ✗',
          ),
          el(
            'span',
            `hud-bcp-pill hud-bcp-pill--may${medal.may ? '' : ' hud-bcp-pill--missed'}`,
            medal.may ? 'MAY ✓' : 'MAY ✗',
          ),
          el(
            'span',
            'hud-subtitle',
            verified
              ? 'ERRATUM VERIFIED: flawless run, nothing left to report.'
              : 'ERRATUM REPORTED: replay it and satisfy every SHOULD and MAY to get it Verified (+25% bonus).',
          ),
        );
        detailCol.append(medalRow);
      }

      const actionsRow = el('div', 'hud-mission-actions');
      if (isRunning) {
        const abandonBtn = el('button', 'hud-btn hud-btn--danger', '✕ ABANDON DRAFT (RETURN TO FREE ROAM)');
        abandonBtn.type = 'button';
        abandonBtn.addEventListener('click', () => {
          this.missions.abandonActiveMission();
          this.render();
        });
        actionsRow.append(abandonBtn);
      } else if (!this.missions.isUnlocked(selected.id)) {
        const lockedBtn = el('button', 'hud-btn hud-btn--primary', '🔒 DRAFT IN REVIEW');
        lockedBtn.type = 'button';
        lockedBtn.disabled = true;
        actionsRow.append(
          lockedBtn,
          el('span', 'hud-subtitle', this.missions.getLockHint(selected.id) ?? ''),
        );
      } else {
        const isRetry = this.missions.getLastFailedMissionId() === selected.id;
        const acceptBtn = el(
          'button',
          'hud-btn hud-btn--primary',
          isRetry
            ? '↻ RETRY FAILED INTERNET-DRAFT'
            : isDone
              ? '↻ REPLAY INTERNET-DRAFT'
              : '▶ ACCEPT INTERNET-DRAFT',
        );
        acceptBtn.type = 'button';
        acceptBtn.addEventListener('click', () => {
          if (this.missions.tryStartMission(selected.id, this.getContext())) {
            this.onClose(true);
          } else {
            this.render();
          }
        });
        actionsRow.append(acceptBtn);
      }
      detailCol.append(actionsRow);
    }

    split.append(listCol, detailCol);
    this.bodyEl.append(split);
    selectedEl?.scrollIntoView({ block: 'nearest' });
  }

  destroy(): void {
    window.removeEventListener('keydown', this.onKeyDown);
  }
}
