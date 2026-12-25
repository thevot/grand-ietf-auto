import type { RadioEngine } from '../audio/RadioEngine';
import type { SynthAudio } from '../audio/SynthAudio';
import type { EventBus } from '../core/EventBus';
import type { GameStore, HudSnapshot } from '../core/GameStore';
import {
  actionForEvent,
  bindingsVersion,
  keysFor,
  withKeys,
  type KeyAction,
} from '../core/keyBindings';
import type { SaveSystem } from '../core/SaveSystem';
import { describeSaveProblem } from '../core/saveRecovery';
import type { VehicleSpec } from '../schemas/vehicle';
import type { AchievementSystem } from '../systems/AchievementSystem';
import type { CheatEngine } from '../systems/CheatEngine';
import type { EconomySystem } from '../systems/EconomySystem';
import type { MissionEngine, MissionStartContext } from '../systems/MissionEngine';
import { activeAvoidZones } from '../systems/MissionEngine';
import type { ProgressionSystem } from '../systems/ProgressionSystem';
import type { RfcDexSystem } from '../systems/RfcDexSystem';
import { computeRoadRoute, type NavRoute } from '../world/NavigationRouter';
import { CheatConsoleModal } from './CheatConsoleModal';
import { markDialog, trapTab } from './dialog';
import { setClass, setStyle, setText } from './domPatch';
import { MainMenuOverlay } from './MainMenuOverlay';
import { renderCityMapCanvas } from './MinimapRenderer';
import { MissionBoardModal } from './MissionBoardModal';
import { RfcDexModal } from './RfcDexModal';
import { SettingsModal } from './SettingsModal';
import { ShopModal } from './ShopModal';
import { TouchControlsOverlay } from './TouchControlsOverlay';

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

/** "↑/↓ (W/S)": the first keys of two opposite actions, then their second ones. */
function pairOfKeys(a: KeyAction, b: KeyAction): string {
  const [first, second] = [0, 1].map((slot) => {
    const labels = [keysFor(a)[slot]?.label, keysFor(b)[slot]?.label].filter(Boolean);
    return labels.join('/');
  });
  return second ? `${first} (${second})` : (first ?? '');
}

/** "WASD / ARROWS" for the screen-relative controls. */
function eightWayKeys(): string {
  return [1, 0]
    .map((slot) => {
      const labels = (['up', 'left', 'down', 'right'] as const)
        .map((action) => keysFor(action)[slot]?.label)
        .filter((label) => label !== undefined);
      if (labels.join('') === '↑←↓→') return 'ARROWS';
      return labels.join(labels.every((label) => label.length === 1) ? '' : ' ');
    })
    .filter(Boolean)
    .join(' / ');
}

export interface HudOverlayDeps {
  bus: EventBus;
  store: GameStore;
  save: SaveSystem;
  audio: SynthAudio;
  radio: RadioEngine;
  rfcDex: RfcDexSystem;
  achievements: AchievementSystem;
  cheats: CheatEngine;
  missions: MissionEngine;
  progression: ProgressionSystem;
  economy: EconomySystem;
  getMissionStartContext: () => MissionStartContext;
  onModalToggle: (open: boolean, freezeSimulation: boolean) => void;
  onResetWorldBeacons: () => void;
}

type ActiveModal =
  | 'none'
  | 'menu'
  | 'map'
  | 'dex'
  | 'console'
  | 'missions'
  | 'settings'
  | 'shop';

export class HudOverlay {
  private readonly root: HTMLElement;
  private readonly deps: HudOverlayDeps;

  private readonly zoneTitleEl: HTMLElement;
  private readonly vehicleSubEl: HTMLElement;
  private readonly speedValueEl: HTMLElement;
  private readonly driftBadgeEl: HTMLElement;
  private readonly integrityTextEl: HTMLElement;
  private readonly integrityFillEl: HTMLElement;
  private readonly integrityWrapEl: HTMLElement;
  private readonly footVitalsWrapEl: HTMLElement;
  private readonly hpTextEl: HTMLElement;
  private readonly hpFillEl: HTMLElement;
  private readonly staminaTextEl: HTMLElement;
  private readonly staminaFillEl: HTMLElement;
  private readonly vehicleStatsEl: HTMLElement;
  private readonly fpsEl: HTMLElement;

  private readonly moneyEl: HTMLElement;
  private readonly wantedStarsEl: HTMLElement;
  private readonly wantedLabelEl: HTMLElement;
  private readonly bustBarWrapEl: HTMLElement;
  private readonly bustBarFillEl: HTMLElement;
  private readonly chaosBoxEl: HTMLElement;
  private readonly chaosScoreEl: HTMLElement;
  private readonly chaosMultEl: HTMLElement;
  private readonly chaosActionEl: HTMLElement;
  private readonly chaosTimerFillEl: HTMLElement;
  private readonly eventPillEl: HTMLElement;
  private readonly bustedOverlayEl: HTMLElement;
  private readonly bustedTitleEl: HTMLElement;
  private readonly bustedSubEl: HTMLElement;
  private readonly bustedFineEl: HTMLElement;
  private readonly radioBarEl: HTMLButtonElement;

  private readonly promptEl: HTMLElement;
  private readonly pagerEl: HTMLElement;
  private readonly pagerTitleEl: HTMLElement;
  private readonly pagerBodyEl: HTMLElement;
  private pagerTimer: number | null = null;
  /** Screen readers hear only what goes through here, not every HUD refresh. */
  private readonly announcerEl: HTMLElement;
  private readonly focusMemory = new Map<ActiveModal, HTMLElement>();
  private fpsShownAt = 0;
  private vehicleStatsKey = '';
  private objectivesKey = '';
  private recordsKey = '';
  private readonly toastStackEl: HTMLElement;
  private readonly recordsEl: HTMLElement;
  private readonly minimapCardEl: HTMLElement;
  private readonly minimapCanvas: HTMLCanvasElement;
  private readonly gpsBarEl: HTMLElement;
  private readonly fullMapModalEl: HTMLElement;
  private readonly fullMapCanvas: HTMLCanvasElement;
  private readonly rfcDexModal: RfcDexModal;
  private readonly cheatConsoleModal: CheatConsoleModal;
  private readonly missionBoardModal: MissionBoardModal;
  private readonly shopModal: ShopModal;
  private readonly rankEl: HTMLElement;
  private unsubscribeShop: (() => void) | null = null;
  private readonly mainMenuOverlay: MainMenuOverlay;
  private readonly settingsModal: SettingsModal;
  private readonly touchControls: TouchControlsOverlay;
  private readonly activeMissionCardEl: HTMLElement;
  private readonly activeMissionCodeEl: HTMLElement;
  private readonly activeMissionTitleEl: HTMLElement;
  private readonly activeMissionObjEl: HTMLElement;
  private readonly activeMissionDistEl: HTMLElement;
  private readonly activeMissionTimerEl: HTMLElement;
  private readonly activeMissionHumWrapEl: HTMLElement;
  private readonly activeMissionHumFillEl: HTMLElement;
  private readonly activeMissionHumTextEl: HTMLElement;

  private readonly menuBtn: HTMLButtonElement;
  private readonly missionsBtn: HTMLButtonElement;
  private readonly dexBtn: HTMLButtonElement;
  private readonly consoleBtn: HTMLButtonElement;
  private readonly mapBtn: HTMLButtonElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly keysCardEl: HTMLElement;

  /** Phones and tablets have buttons on screen instead of keys (same query as in hud.css). */
  private readonly touchScreen = window.matchMedia('(pointer: coarse)');
  private activeModal: ActiveModal = 'menu';
  private hasEnteredGame = false;
  private returnToMenuOnClose = false;
  private lastKeysLegendMode = '';
  private keyHintsVersion = -1;
  private mapCloseBtn!: HTMLButtonElement;
  private unsubscribeStore: (() => void) | null = null;
  private unsubscribeToast: (() => void) | null = null;
  private unsubscribeBusted: (() => void) | null = null;
  private unsubscribeKo: (() => void) | null = null;
  private unsubscribePager: (() => void) | null = null;
  private readonly onKeyDown: (e: KeyboardEvent) => void;

  constructor(root: HTMLElement, deps: HudOverlayDeps) {
    this.root = root;
    this.deps = deps;

    this.root.replaceChildren();

    // TOP ROW
    const topRow = el('div', 'hud-row');

    const statusCard = el('div', 'hud-card');
    const titleLine = el('div');
    this.zoneTitleEl = el('span', 'hud-title', 'LOCALHOST');
    this.driftBadgeEl = el('span', 'hud-badge hud-badge--drift');
    this.driftBadgeEl.style.display = 'none';
    titleLine.append(this.zoneTitleEl, this.driftBadgeEl);

    this.vehicleSubEl = el('div', 'hud-subtitle', 'ON FOOT · 127.0.0.1 · Residential');
    this.rankEl = el('div', 'hud-rank', 'INDIVIDUAL DRAFT');

    const metricsRow = el('div', 'hud-metrics');
    const speedBox = el('div');
    this.speedValueEl = el('span', 'hud-speed', '0');
    speedBox.append(this.speedValueEl, el('span', 'hud-speed-unit', 'KM/H'));

    this.integrityWrapEl = el('div', 'hud-integrity-wrap');
    const barLabel = el('div', 'hud-bar-label');
    barLabel.append(
      el('span', undefined, 'CHASSIS'),
      (this.integrityTextEl = el('span', undefined, '100%')),
    );
    const barOuter = el('div', 'hud-bar');
    this.integrityFillEl = el('div', 'hud-bar-fill');
    barOuter.append(this.integrityFillEl);
    this.integrityWrapEl.append(barLabel, barOuter);

    this.footVitalsWrapEl = el('div', 'hud-vitals-wrap');
    const hpLabel = el('div', 'hud-bar-label');
    hpLabel.append(
      el('span', undefined, 'HP'),
      (this.hpTextEl = el('span', undefined, '100%')),
    );
    const hpOuter = el('div', 'hud-bar');
    this.hpFillEl = el('div', 'hud-bar-fill');
    hpOuter.append(this.hpFillEl);

    const stamLabel = el('div', 'hud-bar-label hud-bar-label--tight');
    stamLabel.append(
      el('span', undefined, 'STAMINA'),
      (this.staminaTextEl = el('span', undefined, '100%')),
    );
    const stamOuter = el('div', 'hud-bar');
    this.staminaFillEl = el('div', 'hud-bar-fill hud-bar-fill--stamina');
    stamOuter.append(this.staminaFillEl);
    this.footVitalsWrapEl.append(hpLabel, hpOuter, stamLabel, stamOuter);

    metricsRow.append(speedBox, this.integrityWrapEl, this.footVitalsWrapEl);

    this.vehicleStatsEl = el('div', 'hud-veh-stats');
    this.vehicleStatsEl.style.display = 'none';

    this.fpsEl = el('div', 'hud-fps', '60 FPS · RFC CITY');
    statusCard.append(
      titleLine,
      this.rankEl,
      this.vehicleSubEl,
      metricsRow,
      this.vehicleStatsEl,
      this.fpsEl,
    );

    // Active Internet-Draft Floating Card (hidden completely in Free Roam!)
    const topLeftCol = el('div', 'hud-top-left');
    this.activeMissionCardEl = el('div', 'hud-card hud-draft-card');
    this.activeMissionCardEl.style.display = 'none';
    const draftHead = el('div', 'hud-draft-head');
    this.activeMissionCodeEl = el('span', 'hud-draft-code', 'INTERNET-DRAFT');
    const draftAbandonBtn = el('button', 'hud-draft-abandon', '✕ ABANDON');
    draftAbandonBtn.type = 'button';
    draftAbandonBtn.addEventListener('click', () => {
      this.deps.missions.abandonActiveMission();
      draftAbandonBtn.blur();
    });
    draftHead.append(this.activeMissionCodeEl, draftAbandonBtn);
    this.activeMissionTitleEl = el('div', 'hud-draft-title', '');
    this.activeMissionObjEl = el('div', 'hud-draft-objs');
    this.activeMissionDistEl = el('div', 'hud-draft-dist', '');

    this.activeMissionTimerEl = el('div', 'hud-draft-timer', '');
    this.activeMissionTimerEl.style.display = 'none';

    this.activeMissionHumWrapEl = el('div', 'hud-draft-hum');
    this.activeMissionHumWrapEl.style.display = 'none';
    this.activeMissionHumTextEl = el('div', 'hud-draft-hum-label', 'HUM');
    const humTrack = el('div', 'hud-bar');
    this.activeMissionHumFillEl = el('div', 'hud-bar-fill hud-bar-fill--stamina');
    humTrack.append(this.activeMissionHumFillEl);
    this.activeMissionHumWrapEl.append(this.activeMissionHumTextEl, humTrack);

    this.activeMissionCardEl.append(
      draftHead,
      this.activeMissionTitleEl,
      this.activeMissionObjEl,
      this.activeMissionTimerEl,
      this.activeMissionHumWrapEl,
      this.activeMissionDistEl,
    );
    topLeftCol.append(statusCard, this.activeMissionCardEl);

    // Center: Event Pill + Chaos Combo + Non-overlapping Toast Stack
    const topCenter = el('div', 'hud-top-center');
    this.eventPillEl = el('div', 'hud-event-pill');
    this.eventPillEl.style.display = 'none';

    this.chaosBoxEl = el('div', 'hud-card hud-chaos-card');
    this.chaosBoxEl.style.display = 'none';
    const chaosTop = el('div', 'hud-chaos-top');
    this.chaosScoreEl = el('span', 'hud-chaos-score', '0');
    this.chaosMultEl = el('span', 'hud-chaos-mult', '×1');
    chaosTop.append(el('span', 'hud-chaos-label', 'CHAOS COMBO'), this.chaosScoreEl, this.chaosMultEl);
    this.chaosActionEl = el('div', 'hud-chaos-action', '');
    const chaosTimerTrack = el('div', 'hud-bar');
    this.chaosTimerFillEl = el('div', 'hud-bar-fill hud-bar-fill--warn');
    chaosTimerTrack.append(this.chaosTimerFillEl);
    this.chaosBoxEl.append(chaosTop, this.chaosActionEl, chaosTimerTrack);

    this.toastStackEl = el('div', 'hud-toast-stack');
    topCenter.append(this.eventPillEl, this.chaosBoxEl, this.toastStackEl);

    // Right: Quick Buttons + Cash/Wanted Card
    const topRight = el('div', 'hud-top-right');
    const controlsPanel = el('div', 'hud-controls-panel');

    this.menuBtn = el('button', 'hud-btn', 'MENU [ESC]');
    this.menuBtn.type = 'button';
    this.menuBtn.addEventListener('click', () => {
      this.toggleModal('menu');
      this.menuBtn.blur();
    });

    this.missionsBtn = el('button', 'hud-btn', 'MISSIONS');
    this.missionsBtn.type = 'button';
    this.missionsBtn.addEventListener('click', () => {
      this.toggleModal('missions');
      this.missionsBtn.blur();
    });

    this.dexBtn = el('button', 'hud-btn', 'RFC DEX');
    this.dexBtn.type = 'button';
    this.dexBtn.addEventListener('click', () => {
      this.toggleModal('dex');
      this.dexBtn.blur();
    });

    this.consoleBtn = el('button', 'hud-btn', '~');
    this.consoleBtn.type = 'button';
    this.consoleBtn.setAttribute('aria-label', 'Cheat console');
    this.consoleBtn.addEventListener('click', () => {
      this.toggleModal('console');
      this.consoleBtn.blur();
    });

    this.mapBtn = el('button', 'hud-btn', 'MAP');
    this.mapBtn.type = 'button';
    this.mapBtn.addEventListener('click', () => {
      this.toggleModal('map');
      this.mapBtn.blur();
    });

    this.muteBtn = el('button', 'hud-btn', '🔊');
    this.muteBtn.type = 'button';
    this.muteBtn.title = 'Toggle SFX & Radio Mute';
    this.muteBtn.setAttribute('aria-label', 'Mute sound');
    this.muteBtn.addEventListener('click', () => {
      const nextMuted = !this.deps.store.getState().settings.muted;
      this.deps.audio.setMuted(nextMuted);
      this.deps.radio.setMuted(nextMuted);
      const saved = this.deps.save.update((draft) => {
        draft.settings.muted = nextMuted;
        return draft;
      });
      this.deps.store.patch({ settings: { ...saved.settings } });
      this.deps.bus.emit('settings:changed', saved.settings);
      this.muteBtn.blur();
    });

    const resetBtn = el('button', 'hud-btn', '🏠');
    resetBtn.type = 'button';
    resetBtn.title = 'Teleport home to 127.0.0.1';
    resetBtn.setAttribute('aria-label', 'Go home to 127.0.0.1');
    resetBtn.addEventListener('click', () => {
      this.deps.bus.emit('world:reset', { reason: 'home' });
      resetBtn.blur();
    });

    controlsPanel.append(
      this.missionsBtn,
      this.dexBtn,
      this.mapBtn,
      this.consoleBtn,
      this.muteBtn,
      resetBtn,
      this.menuBtn,
    );

    const statusRightCard = el('div', 'hud-card hud-economy-wanted');
    this.moneyEl = el('div', 'hud-money', '$150');

    const wantedWrap = el('div', 'hud-wanted');
    this.wantedStarsEl = el('div', 'hud-wanted-stars', '☆☆☆☆☆');
    this.wantedLabelEl = el('div', 'hud-wanted-label', 'FREE ROAM · COMPLIANT');
    this.bustBarWrapEl = el('div', 'hud-bust-wrap');
    this.bustBarWrapEl.style.display = 'none';
    const bustTrack = el('div', 'hud-bar');
    this.bustBarFillEl = el('div', 'hud-bar-fill hud-bar-fill--crit');
    bustTrack.append(this.bustBarFillEl);
    this.bustBarWrapEl.append(el('div', 'hud-bust-label', 'TERMINATING CONNECTION...'), bustTrack);

    wantedWrap.append(this.wantedStarsEl, this.wantedLabelEl, this.bustBarWrapEl);
    statusRightCard.append(this.moneyEl, wantedWrap);

    topRight.append(controlsPanel, statusRightCard);
    topRow.append(topLeftCol, topCenter, topRight);

    this.promptEl = el('div', 'hud-prompt');

    // BOTTOM ROW (Radio + Controls on Left; Records + Minimap on Right)
    const bottomRow = el('div', 'hud-row hud-row--bottom');

    const leftBottomWrap = el('div', 'hud-bottom-left');
    this.radioBarEl = el('button', 'hud-card hud-radio-bar', '📻 RADIO OFF');
    this.radioBarEl.type = 'button';
    this.radioBarEl.addEventListener('click', () => {
      this.deps.audio.unlock();
      this.deps.radio.cycleStation();
      this.radioBarEl.blur();
    });

    this.keysCardEl = el('div', 'hud-card hud-keys');
    this.renderKeysLegend('foot', 'tank');
    leftBottomWrap.append(this.radioBarEl, this.keysCardEl);

    const rightBottomWrap = el('div', 'hud-bottom-right');
    const recordsCard = el('div', 'hud-card hud-records');
    this.recordsEl = el('div');
    recordsCard.append(this.recordsEl);

    this.minimapCardEl = el('div', 'hud-card hud-minimap-card');
    this.minimapCanvas = el('canvas', 'hud-minimap');
    this.minimapCanvas.width = 210;
    this.minimapCanvas.height = 158;
    this.gpsBarEl = el('div', 'hud-gps-bar', '');
    this.gpsBarEl.style.display = 'none';
    this.minimapCardEl.append(this.minimapCanvas, this.gpsBarEl);
    this.minimapCardEl.addEventListener('click', () => this.toggleModal('map'));

    rightBottomWrap.append(recordsCard, this.minimapCardEl);
    bottomRow.append(leftBottomWrap, rightBottomWrap);

    // MODALS: Map [M], RFC Dex [TAB], Cheat Console [`], Busted Overlay
    this.fullMapModalEl = el('div', 'hud-modal');
    const mapBox = el('div', 'hud-modal-box');
    const mapHeader = el('div', 'hud-modal-header');
    mapHeader.append(
      el('span', 'hud-title', 'RFC CITY — TACTICAL MAP (5200×3900 · 10 ZONES)'),
      (() => {
        this.mapCloseBtn = el('button', 'hud-btn');
        this.mapCloseBtn.type = 'button';
        this.mapCloseBtn.addEventListener('click', () => this.setActiveModal('none'));
        return this.mapCloseBtn;
      })(),
    );
    this.fullMapCanvas = el('canvas', 'hud-map-full');
    this.fullMapCanvas.width = 720;
    this.fullMapCanvas.height = 540;
    const mapFooter = el(
      'div',
      'hud-subtitle',
      'Yellow Arrow: You · Gold Line: Mission GPS Route · Cyan Dots: Landmarks · Red/Cyan Squares: Enforcement · Gray: Traffic',
    );
    mapBox.append(mapHeader, this.fullMapCanvas, mapFooter);
    this.fullMapModalEl.append(mapBox);

    this.rfcDexModal = new RfcDexModal(deps.rfcDex, deps.achievements, () =>
      this.closeSubmodal(),
    );
    this.cheatConsoleModal = new CheatConsoleModal(deps.cheats, () => this.closeSubmodal());
    this.missionBoardModal = new MissionBoardModal(
      deps.missions,
      deps.progression,
      deps.getMissionStartContext,
      (startedMission) => {
        if (startedMission) {
          deps.audio.unlock();
          this.returnToMenuOnClose = false;
          this.setActiveModal('none');
        } else {
          this.closeSubmodal();
        }
      },
    );
    this.shopModal = new ShopModal(deps.progression, deps.economy, () => this.setActiveModal('none'));

    const saved = deps.save.getData();
    const hasProgress =
      saved.discoveredRfcs.length > 0 ||
      saved.completedMissions.length > 0 ||
      saved.records.topSpeedKmh > 0;
    const damaged = deps.save.getLoadProblem();
    const saveNotice = damaged ? describeSaveProblem(damaged.problem, damaged.backedUp) : null;

    this.mainMenuOverlay = new MainMenuOverlay(hasProgress, {
      onPlay: () => {
        deps.audio.unlock();
        this.returnToMenuOnClose = false;
        this.setActiveModal('none');
      },
      onOpenDex: () => {
        this.returnToMenuOnClose = true;
        this.setActiveModal('dex');
      },
      onOpenMissions: () => {
        this.returnToMenuOnClose = true;
        this.setActiveModal('missions');
      },
      onOpenSettings: () => {
        this.returnToMenuOnClose = true;
        this.setActiveModal('settings');
      },
    }, saveNotice);

    this.settingsModal = new SettingsModal({
      bus: deps.bus,
      store: deps.store,
      save: deps.save,
      audio: deps.audio,
      radio: deps.radio,
      onResetAll: () => {
        const fresh = deps.save.reset();
        deps.audio.setMuted(fresh.settings.muted);
        deps.audio.setVolume(fresh.settings.sfxVolume);
        deps.radio.setMuted(fresh.settings.muted);
        deps.radio.setVolume(fresh.settings.radioVolume);
        deps.missions.abandonActiveMission();
        deps.store.patch({
          money: fresh.money,
          records: { ...fresh.records },
          settings: { ...fresh.settings },
          rfcsDiscovered: 0,
          achievementsUnlocked: 0,
          missionsCompletedCount: 0,
          activeMission: null,
        });
        deps.onResetWorldBeacons();
        deps.bus.emit('world:reset', { reason: 'progress-reset' });
        deps.bus.emit('toast:show', { message: 'SAVE DATA RESET · FRESH START AT 127.0.0.1' });
      },
      onClose: () => this.setActiveModal('menu'),
    });

    this.bustedOverlayEl = el('div', 'hud-busted-overlay');
    const bustedCard = el('div', 'hud-busted-card');
    bustedCard.append(
      (this.bustedTitleEl = el('div', 'hud-busted-title', 'NON-COMPLIANT')),
      (this.bustedSubEl = el('div', 'hud-busted-sub', 'Your connection has been terminated.')),
      (this.bustedFineEl = el('div', 'hud-busted-fine', '')),
      el('div', 'hud-busted-reconnect', 'RECONNECTING TO 127.0.0.1...'),
    );
    this.bustedOverlayEl.append(bustedCard);

    this.pagerEl = el('div', 'hud-pager');
    this.pagerTitleEl = el('div', 'hud-pager-title', '📟 DISPATCH · ROBUSTNESS');
    this.pagerBodyEl = el('div', 'hud-pager-body');
    this.pagerEl.append(this.pagerTitleEl, this.pagerBodyEl);

    this.announcerEl = el('div', 'hud-sr-only');
    this.announcerEl.setAttribute('aria-live', 'polite');

    this.touchControls = new TouchControlsOverlay();
    this.root.append(
      topRow,
      this.promptEl,
      this.pagerEl,
      bottomRow,
      this.touchControls.element,
      this.fullMapModalEl,
      this.rfcDexModal.element,
      this.cheatConsoleModal.element,
      this.missionBoardModal.element,
      this.shopModal.element,
      this.settingsModal.element,
      this.mainMenuOverlay.element,
      this.bustedOverlayEl,
      this.announcerEl,
    );
    markDialog(this.fullMapModalEl, 'City map');
    markDialog(this.rfcDexModal.element, 'RFC Dex and achievements');
    markDialog(this.cheatConsoleModal.element, 'Cheat console');
    markDialog(this.missionBoardModal.element, 'Mission board');
    markDialog(this.shopModal.element, 'Garage tuning shop');
    markDialog(this.settingsModal.element, 'Settings and accessibility');
    markDialog(this.mainMenuOverlay.element, 'Main menu');
    this.mainMenuOverlay.focusPrimary();

    this.onKeyDown = (e: KeyboardEvent) => {
      const action = actionForEvent(e);
      const inInput =
        document.activeElement instanceof HTMLInputElement ||
        document.activeElement instanceof HTMLTextAreaElement;

      if (e.key === 'Escape') {
        e.preventDefault();
        if (this.activeModal === 'none') {
          this.setActiveModal('menu');
        } else if (this.activeModal === 'menu') {
          deps.audio.unlock();
          this.returnToMenuOnClose = false;
          this.setActiveModal('none');
        } else {
          this.closeSubmodal();
        }
        return;
      }

      if (this.activeModal === 'menu' && !inInput && (e.key === 'Enter' || e.key === ' ')) {
        const active = document.activeElement;
        const onInteractive =
          active instanceof HTMLAnchorElement ||
          (active instanceof HTMLButtonElement && !active.classList.contains('hud-menu-cta'));
        if (!onInteractive) {
          e.preventDefault();
          deps.audio.unlock();
          this.returnToMenuOnClose = false;
          this.setActiveModal('none');
          return;
        }
      }

      // In a window, Tab cycles through its controls, whatever it does in play.
      const dialog = e.key === 'Tab' ? this.dialogFor(this.activeModal) : null;
      if (dialog) {
        trapTab(dialog, e);
        return;
      }

      if (action === 'console') {
        // AltGr is how some layouts type the console key; Ctrl or Command alone are shortcuts.
        const shortcut = e.metaKey || (e.ctrlKey && !e.altKey);
        // While typing, only a symbol closes the console: letters, digits and spaces are text.
        if (shortcut || (inInput && !/^[^\p{L}\p{N}\s]$/u.test(e.key))) return;
        e.preventDefault();
        this.toggleModal('console');
        return;
      }

      if (inInput || e.ctrlKey || e.altKey || e.metaKey) return;
      if (action === 'dex' || action === 'map' || action === 'missions') {
        e.preventDefault();
        this.toggleModal(action);
      }
    };
    window.addEventListener('keydown', this.onKeyDown);

    this.unsubscribeStore = deps.store.subscribe((snap) => this.render(snap));
    // Messages name keys as {action}; the current key names are filled in when they are shown.
    this.unsubscribeToast = deps.bus.on('toast:show', ({ message }) =>
      this.showToast(withKeys(message)),
    );
    this.unsubscribeBusted = deps.bus.on('wanted:busted', ({ fine }) => {
      this.setActiveModal('none');
      this.bustedTitleEl.textContent = 'NON-COMPLIANT';
      this.bustedSubEl.textContent = 'Your connection has been terminated.';
      this.bustedFineEl.textContent =
        fine > 0 ? `PROTOCOL FINE: -$${fine} · ALL DISCOVERIES PRESERVED` : 'ALL DISCOVERIES PRESERVED';
      this.bustedOverlayEl.classList.add('hud-busted-overlay--open');
      this.announceOverlay();
      window.setTimeout(() => {
        this.bustedOverlayEl.classList.remove('hud-busted-overlay--open');
      }, 2550);
    });
    this.unsubscribeShop = deps.bus.on('shop:open', () => {
      this.returnToMenuOnClose = false;
      this.setActiveModal('shop');
    });
    this.unsubscribePager = deps.bus.on('dispatcher:say', ({ text, kind }) =>
      this.showPager(withKeys(text), kind),
    );
    this.unsubscribeKo = deps.bus.on('player:ko', ({ fine, cause }) => {
      this.setActiveModal('none');
      this.bustedTitleEl.textContent = cause === 'water' ? '408 REQUEST TIMEOUT' : '502 BAD GATEWAY';
      this.bustedSubEl.textContent =
        cause === 'water'
          ? 'Connection lost — You stayed in the water too long.'
          : 'Connection lost — Knocked out by traffic.';
      this.bustedFineEl.textContent =
        fine > 0
          ? `CLINIC RECONNECT: -$${fine} · ALL DISCOVERIES PRESERVED`
          : 'ALL DISCOVERIES PRESERVED';
      this.bustedOverlayEl.classList.add('hud-busted-overlay--open');
      this.announceOverlay();
      window.setTimeout(() => {
        this.bustedOverlayEl.classList.remove('hud-busted-overlay--open');
      }, 2500);
    });
  }

  private announceOverlay(): void {
    const lines = [this.bustedTitleEl, this.bustedSubEl, this.bustedFineEl];
    this.announce(lines.map((line) => line.textContent).join('. '));
  }

  private closeSubmodal(): void {
    if (this.returnToMenuOnClose || this.activeModal === 'settings') {
      this.returnToMenuOnClose = false;
      this.setActiveModal('menu');
    } else {
      this.setActiveModal('none');
    }
  }

  private toggleModal(target: Exclude<ActiveModal, 'none'>): void {
    if (this.activeModal === target) {
      this.closeSubmodal();
      return;
    }
    this.returnToMenuOnClose = this.activeModal === 'menu';
    this.setActiveModal(target);
  }

  private dialogFor(modal: ActiveModal): HTMLElement | null {
    switch (modal) {
      case 'none':
        return null;
      case 'map':
        return this.fullMapModalEl;
      case 'dex':
        return this.rfcDexModal.element;
      case 'console':
        return this.cheatConsoleModal.element;
      case 'missions':
        return this.missionBoardModal.element;
      case 'shop':
        return this.shopModal.element;
      case 'settings':
        return this.settingsModal.element;
      case 'menu':
        return this.mainMenuOverlay.element;
    }
  }

  /** Notes which control had focus, so that returning to this window can restore it. */
  private rememberFocus(): void {
    const dialog = this.dialogFor(this.activeModal);
    const focused = document.activeElement;
    if (dialog && focused instanceof HTMLElement && focused !== dialog && dialog.contains(focused)) {
      this.focusMemory.set(this.activeModal, focused);
    }
  }

  private moveFocus(next: ActiveModal): void {
    const dialog = this.dialogFor(next);
    if (!dialog) {
      // Back to play: a focused HUD button would be pressed again by Space.
      this.focusMemory.clear();
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && this.root.contains(focused)) focused.blur();
      return;
    }
    const remembered = this.focusMemory.get(next);
    if (remembered && dialog.contains(remembered) && remembered.getClientRects().length > 0) {
      remembered.focus();
    } else if (next === 'menu') {
      this.mainMenuOverlay.focusPrimary();
    } else {
      dialog.focus();
    }
  }

  private setActiveModal(next: ActiveModal): void {
    const wasPlaying = this.activeModal === 'none';
    this.rememberFocus();
    if (next === 'none') {
      this.hasEnteredGame = true;
      this.returnToMenuOnClose = false;
    }
    this.activeModal = next;
    this.fullMapModalEl.classList.toggle('hud-modal--open', next === 'map');
    this.rfcDexModal.setOpen(next === 'dex');
    this.cheatConsoleModal.setOpen(next === 'console');
    this.missionBoardModal.setOpen(next === 'missions');
    this.shopModal.setOpen(next === 'shop');
    this.settingsModal.setOpen(next === 'settings');
    this.mainMenuOverlay.setOpen(next === 'menu', wasPlaying || this.hasEnteredGame);

    this.menuBtn.classList.toggle('hud-btn--active', next === 'menu' || next === 'settings');
    this.mapBtn.classList.toggle('hud-btn--active', next === 'map');
    this.dexBtn.classList.toggle('hud-btn--active', next === 'dex');
    this.consoleBtn.classList.toggle('hud-btn--active', next === 'console');
    this.missionsBtn.classList.toggle('hud-btn--active', next === 'missions');

    if (next === 'map') {
      renderCityMapCanvas(this.fullMapCanvas, this.deps.store.getState(), true);
    }

    // Keep live ambient traffic rolling behind the initial title screen,
    // then genuinely freeze simulation whenever paused or inspecting modals in-game.
    const freezeSimulation = next !== 'none' && this.hasEnteredGame;
    this.deps.onModalToggle(next !== 'none', freezeSimulation);
    this.moveFocus(next);
  }

  private renderKeysLegend(
    mode: 'foot' | 'driving',
    onFootControlMode: 'tank' | 'screen',
  ): void {
    const modeKey = mode === 'driving' ? 'driving' : `foot-${onFootControlMode}`;
    if (this.lastKeysLegendMode === modeKey) return;
    this.lastKeysLegendMode = modeKey;

    const windows: [string, string][] = [
      ['{missions}', 'Missions'],
      ['{dex}', 'RFC Dex'],
      ['{map}', 'Map'],
    ];
    const onFoot: [string, string][] = [
      ['{sprint}', 'Run'],
      ['{jump}', 'Jump'],
      ['{punch} / CLICK', 'Punch'],
      ['{car+}', 'Car'],
      ['{interact}', 'Interact'],
      ...windows,
    ];
    const legend: [string, string][] =
      mode === 'driving'
        ? [
            [pairOfKeys('up', 'down'), 'Gas/Rev'],
            [pairOfKeys('left', 'right'), 'Steer'],
            ['{jump}', 'Handbrake'],
            ['{horn}', 'Horn'],
            ['{car+}', 'Exit'],
            ['{interact}', 'Garage'],
            ['{repair}', 'Repair'],
            ['{radio}', 'Radio'],
            ...windows,
          ]
        : onFootControlMode === 'screen'
          ? [[eightWayKeys(), 'Move (8-Way)'], ...onFoot]
          : [[pairOfKeys('up', 'down'), 'Move'], [pairOfKeys('left', 'right'), 'Turn'], ...onFoot];

    this.keysCardEl.replaceChildren();
    for (const [keys, label] of legend) {
      const item = el('span');
      item.append(el('span', 'hud-key', withKeys(keys)), document.createTextNode(label));
      this.keysCardEl.append(item);
    }
  }

  private renderVehicleStats(spec: VehicleSpec | null): void {
    if (!spec) {
      setStyle(this.vehicleStatsEl, 'display', 'none');
      return;
    }
    setStyle(this.vehicleStatsEl, 'display', 'grid');

    const speedPct = Math.round((spec.maxSpeed / 14) * 100);
    const accelPct = Math.round((spec.acceleration / 0.56) * 100);
    const steerPct = Math.round((spec.turnRate / 0.088) * 100);
    const gripPct = Math.round(((0.98 - spec.normalGrip) / 0.3) * 100);

    const rows: readonly [string, number][] = [
      ['SPD', Math.min(100, Math.max(15, speedPct))],
      ['ACC', Math.min(100, Math.max(15, accelPct))],
      ['STR', Math.min(100, Math.max(15, steerPct))],
      ['GRP', Math.min(100, Math.max(15, gripPct))],
    ];

    const key = rows.join('|');
    if (key === this.vehicleStatsKey) return;
    this.vehicleStatsKey = key;
    this.vehicleStatsEl.replaceChildren();

    for (const [label, pct] of rows) {
      const cell = el('div', 'hud-stat-cell');
      cell.append(el('span', 'hud-stat-label', label));
      const track = el('div', 'hud-stat-track');
      const fill = el('div', 'hud-stat-fill');
      fill.style.width = `${pct}%`;
      track.append(fill);
      cell.append(track);
      this.vehicleStatsEl.append(cell);
    }
  }

  /** Rewrites the key names on screen after the keys were changed. */
  private refreshKeyHints(): void {
    this.consoleBtn.title = withKeys('Developer Console [{console}]');
    setText(this.mapBtn, withKeys('MAP [{map}]'));
    setText(this.mapCloseBtn, withKeys('CLOSE [{map} / ESC]'));
    this.minimapCardEl.title = withKeys('Click or press {map} for full RFC City map');
    this.lastKeysLegendMode = '';
    this.objectivesKey = '';
  }

  private render(snap: HudSnapshot): void {
    if (this.keyHintsVersion !== bindingsVersion()) {
      this.keyHintsVersion = bindingsVersion();
      this.refreshKeyHints();
    }
    setText(this.zoneTitleEl, snap.zoneName);
    setText(this.rankEl, snap.rankLabel);

    if (snap.mode === 'driving' && snap.vehicleSpec) {
      const { name, protocolTag } = snap.vehicleSpec;
      setText(this.vehicleSubEl, `${name.toUpperCase()} · ${protocolTag}`);
      setText(this.speedValueEl, String(snap.speedKmh));
      setStyle(this.integrityWrapEl, 'display', 'block');
      setStyle(this.footVitalsWrapEl, 'display', 'none');

      const pct = Math.max(0, Math.min(100, Math.round((snap.integrity / snap.maxIntegrity) * 100)));
      setText(this.integrityTextEl, pct === 0 ? '0% WRECKED' : `${pct}%`);
      setStyle(this.integrityFillEl, 'width', `${pct}%`);
      setClass(
        this.integrityFillEl,
        pct <= 30
          ? 'hud-bar-fill hud-bar-fill--crit'
          : pct <= 60
            ? 'hud-bar-fill hud-bar-fill--warn'
            : 'hud-bar-fill',
      );
      this.renderVehicleStats(snap.vehicleSpec);
    } else {
      setText(
        this.vehicleSubEl,
        snap.nearbyVehicleSpec
          ? `NEAR ${snap.nearbyVehicleSpec.name.toUpperCase()} · ${snap.nearbyVehicleSpec.protocolTag}`
          : `ON FOOT · ${snap.zoneSubtitle}`,
      );
      setText(this.speedValueEl, String(snap.speedKmh));
      setStyle(this.integrityWrapEl, 'display', 'none');
      setStyle(this.footVitalsWrapEl, 'display', 'block');

      const hpPct = Math.max(0, Math.min(100, Math.round((snap.playerHp / snap.playerMaxHp) * 100)));
      setText(this.hpTextEl, `${hpPct}%`);
      setStyle(this.hpFillEl, 'width', `${hpPct}%`);
      setClass(
        this.hpFillEl,
        hpPct <= 30
          ? 'hud-bar-fill hud-bar-fill--crit'
          : hpPct <= 60
            ? 'hud-bar-fill hud-bar-fill--warn'
            : 'hud-bar-fill',
      );

      const stamPct = Math.max(0, Math.min(100, snap.stamina));
      setText(this.staminaTextEl, snap.isExhausted ? 'WINDED' : `${stamPct}%`);
      setStyle(this.staminaFillEl, 'width', `${stamPct}%`);
      setClass(
        this.staminaFillEl,
        snap.isExhausted ? 'hud-bar-fill hud-bar-fill--crit' : 'hud-bar-fill hud-bar-fill--stamina',
      );

      this.renderVehicleStats(snap.nearbyVehicleSpec);
    }

    const repair = snap.mode === 'driving' ? snap.roadsideRepair : null;
    const repairOffer = repair && repair.cost > 0 ? `REPAIR $${repair.cost}` : 'FREE PATCH';
    // On a touch screen the FIX button does the job, so no key is named.
    const repairKey = this.touchScreen.matches ? '' : withKeys('[{repair}] ');
    if (repair?.inProgress) {
      setStyle(this.driftBadgeEl, 'display', 'inline-block');
      setText(this.driftBadgeEl, repair.cost > 0 ? `REPAIRING · $${repair.cost}` : 'REPAIRING · FREE');
    } else if (snap.mode === 'driving' && snap.integrity <= 0) {
      setStyle(this.driftBadgeEl, 'display', 'inline-block');
      const wrecked = repair ? `500 WRECKED · ${repairKey}${repairOffer}` : '500 WRECKED';
      setText(this.driftBadgeEl, wrecked);
    } else if (repair) {
      setStyle(this.driftBadgeEl, 'display', 'inline-block');
      setText(this.driftBadgeEl, `${repairKey}${repairOffer}`);
    } else if (snap.isSwimming) {
      setStyle(this.driftBadgeEl, 'display', 'inline-block');
      setText(this.driftBadgeEl, 'SWIMMING');
    } else if (snap.isCarSurfing) {
      setStyle(this.driftBadgeEl, 'display', 'inline-block');
      setText(this.driftBadgeEl, 'CAR SURFING');
    } else if (snap.isAirborne) {
      setStyle(this.driftBadgeEl, 'display', 'inline-block');
      setText(this.driftBadgeEl, 'AIRBORNE');
    } else if (snap.isSprinting) {
      setStyle(this.driftBadgeEl, 'display', 'inline-block');
      setText(this.driftBadgeEl, 'SPRINTING');
    } else if (snap.mode === 'foot' && snap.isExhausted) {
      setStyle(this.driftBadgeEl, 'display', 'inline-block');
      setText(this.driftBadgeEl, 'WINDED');
    } else if (snap.isDrifting && snap.liveDriftPoints > 0) {
      setStyle(this.driftBadgeEl, 'display', 'inline-block');
      setText(this.driftBadgeEl, `DRIFT +${snap.liveDriftPoints}`);
    } else if (snap.isHandbraking) {
      setStyle(this.driftBadgeEl, 'display', 'inline-block');
      setText(this.driftBadgeEl, 'HANDBRAKE');
    } else {
      setStyle(this.driftBadgeEl, 'display', 'none');
    }

    setText(this.dexBtn, withKeys(`RFC DEX ${snap.rfcsDiscovered}/${snap.rfcsTotal} [{dex}]`));
    setText(
      this.missionsBtn,
      withKeys(
        snap.activeMission
          ? 'DRAFT ACTIVE [{missions}]'
          : `MISSIONS ${snap.missionsCompletedCount}/${snap.missionsTotalCount} [{missions}]`,
      ),
    );

    // Render active Internet-Draft card ONLY when a mission is active!
    if (snap.activeMission) {
      setStyle(this.activeMissionCardEl, 'display', 'block');
      setText(this.activeMissionCodeEl, `INTERNET-DRAFT · ${snap.activeMission.spec.code}`);
      setText(this.activeMissionTitleEl, snap.activeMission.spec.title.toUpperCase());
      const { objectives } = snap.activeMission;
      const objectivesKey = objectives.map((obj) => `${obj.status} ${obj.spec.label}`).join('|');
      if (objectivesKey !== this.objectivesKey) {
        this.objectivesKey = objectivesKey;
        this.activeMissionObjEl.replaceChildren();
        for (const obj of objectives) {
          const row = el('div', `hud-draft-obj hud-draft-obj--${obj.status}`);
          const mark = obj.status === 'completed' ? '✓' : obj.status === 'violated' ? '✕' : '○';
          row.append(
            el('span', `hud-bcp-pill hud-bcp-pill--${obj.spec.level.toLowerCase()}`, obj.spec.level),
            el('span', 'hud-draft-obj-label', `${mark} ${withKeys(obj.spec.label)}`),
          );
          this.activeMissionObjEl.append(row);
        }
      }

      const live = snap.missionLive;
      if (live && live.timeLeftSeconds !== null) {
        setStyle(this.activeMissionTimerEl, 'display', 'block');
        setText(this.activeMissionTimerEl, `⏱ TTL ${live.timeLeftSeconds}s`);
        this.activeMissionTimerEl.classList.toggle(
          'hud-draft-timer--urgent',
          live.timeLeftSeconds <= 12,
        );
      } else {
        setStyle(this.activeMissionTimerEl, 'display', 'none');
      }
      if (live && live.humRatio !== null) {
        setStyle(this.activeMissionHumWrapEl, 'display', 'block');
        const humPct = Math.round(live.humRatio * 100);
        setStyle(this.activeMissionHumFillEl, 'width', `${humPct}%`);
        setText(this.activeMissionHumTextEl, `🎺 HUM FOR CONSENSUS ${humPct}%`);
      } else {
        setStyle(this.activeMissionHumWrapEl, 'display', 'none');
      }

      const wp = snap.activeMission.activeWaypoint?.waypoint;
      let navRoute: NavRoute | null = null;
      if (wp) {
        navRoute = computeRoadRoute(
          snap.playerX,
          snap.playerY,
          wp.x,
          wp.y,
          snap.playerAngle,
          activeAvoidZones(snap.activeMission),
        );
        setText(this.activeMissionDistEl, `★ ${wp.label} · ${navRoute.instructionText}`);
        setStyle(this.activeMissionDistEl, 'display', 'block');
      } else {
        setStyle(this.activeMissionDistEl, 'display', 'none');
      }
      this.syncGpsMinimapUi(snap, navRoute);
    } else {
      setStyle(this.activeMissionCardEl, 'display', 'none');
      this.syncGpsMinimapUi(snap, null);
    }

    // Money & Wanted
    setText(this.moneyEl, `$${snap.money.toLocaleString('en-US')}`);
    const filled = '★'.repeat(snap.wantedStars);
    const empty = '☆'.repeat(5 - snap.wantedStars);
    setText(this.wantedStarsEl, `${filled}${empty}`);
    this.wantedStarsEl.classList.toggle('hud-wanted-stars--active', snap.wantedStars > 0);
    this.wantedStarsEl.classList.toggle(
      'hud-wanted-stars--evading',
      snap.wantedStars > 0 && snap.wantedEvading && !snap.settings.reducedMotion,
    );
    setText(
      this.wantedLabelEl,
      snap.wantedStars > 0
        ? `${snap.wantedLabel}${snap.wantedEvading ? ' · EVADING' : ''}`
        : snap.cheatsUsed
          ? 'FREE ROAM · CHEATS ON'
          : 'FREE ROAM · COMPLIANT',
    );

    if (snap.bustProgress > 0.05) {
      setStyle(this.bustBarWrapEl, 'display', 'block');
      setStyle(this.bustBarFillEl, 'width', `${Math.round(snap.bustProgress * 100)}%`);
    } else {
      setStyle(this.bustBarWrapEl, 'display', 'none');
    }

    // Chaos Combo
    if (snap.chaosScore > 0) {
      setStyle(this.chaosBoxEl, 'display', 'block');
      setText(this.chaosScoreEl, (snap.chaosScore * snap.chaosMultiplier).toLocaleString('en-US'));
      setText(this.chaosMultEl, `×${snap.chaosMultiplier}`);
      setText(this.chaosActionEl, snap.chaosLastAction ?? '');
      setStyle(this.chaosTimerFillEl, 'width', `${Math.round(snap.chaosTimerRatio * 100)}%`);
    } else {
      setStyle(this.chaosBoxEl, 'display', 'none');
    }

    // City Event
    if (snap.activeCityEvent) {
      setStyle(this.eventPillEl, 'display', 'block');
      const { title, remainingSeconds } = snap.activeCityEvent;
      setText(this.eventPillEl, `⚡ ${title} · ${remainingSeconds}s`);
    } else {
      setStyle(this.eventPillEl, 'display', 'none');
    }

    // Radio Ticker
    setText(this.radioBarEl, withKeys(`📻 ${snap.radioStationName} · ${snap.radioTicker}`));

    this.touchControls.sync({
      visible: this.activeModal === 'none',
      mode: snap.mode,
      canEnterCar: snap.nearbyVehicleSpec !== null,
      canInteract: snap.canInteract,
      repair,
    });

    if (snap.promptText) {
      setText(this.promptEl, snap.promptText);
      this.promptEl.classList.add('hud-prompt--visible');
    } else {
      this.promptEl.classList.remove('hud-prompt--visible');
    }

    // The frame rate jitters constantly; once a second is enough to read it.
    const now = performance.now();
    if (now - this.fpsShownAt >= 1000) {
      this.fpsShownAt = now;
      const trophies = `${snap.achievementsUnlocked}/${snap.achievementsTotal}`;
      setText(this.fpsEl, `${snap.fps} FPS · 🏆 ${trophies}`);
    }

    setText(this.muteBtn, snap.settings.muted ? '🔇' : '🔊');
    this.muteBtn.classList.toggle('hud-btn--active', !snap.settings.muted);
    const pressed = String(snap.settings.muted);
    if (this.muteBtn.getAttribute('aria-pressed') !== pressed) {
      this.muteBtn.setAttribute('aria-pressed', pressed);
    }
    this.renderKeysLegend(snap.mode, snap.settings.onFootControlMode);

    const lines: readonly [string, string][] = [
      ['BEST COMBO ', `${snap.records.bestComboScore.toLocaleString('en-US')} pts`],
      ['TOP SPEED ', `${snap.records.topSpeedKmh} km/h`],
      ['BEST DRIFT ', `${snap.records.bestDriftScore} pts`],
      ['BEST JUMP ', `${snap.records.longestJumpMeters} m`],
      ['LONGEST ESCAPE ', `${snap.records.longestChaseSeconds} s`],
    ];
    const recordsKey = lines.join('|');
    if (recordsKey === this.recordsKey) return;
    this.recordsKey = recordsKey;
    this.recordsEl.replaceChildren();
    for (const [label, val] of lines) {
      const row = el('div');
      row.append(document.createTextNode(label), el('strong', undefined, val));
      this.recordsEl.append(row);
    }
  }

  private syncGpsMinimapUi(snap: HudSnapshot, route: NavRoute | null): void {
    this.minimapCardEl.classList.toggle('hud-minimap-card--gps', route !== null);
    if (route) {
      setStyle(this.gpsBarEl, 'display', 'block');
      setText(this.gpsBarEl, route.instructionText);
    } else {
      setStyle(this.gpsBarEl, 'display', 'none');
    }

    renderCityMapCanvas(this.minimapCanvas, snap, false, route);
    if (this.activeModal === 'map') {
      renderCityMapCanvas(this.fullMapCanvas, snap, true, route);
    }
  }

  private showPager(text: string, kind: 'hint' | 'briefing'): void {
    this.pagerTitleEl.textContent =
      kind === 'briefing' ? '☎ DISPATCH · INCOMING DRAFT' : '📟 DISPATCH · ROBUSTNESS';
    this.pagerBodyEl.textContent = text;
    this.pagerEl.classList.add('hud-pager--visible');
    this.announce(`Dispatch: ${text}`);
    if (this.pagerTimer !== null) window.clearTimeout(this.pagerTimer);
    const durationMs = Math.min(15000, 4500 + text.length * 55);
    this.pagerTimer = window.setTimeout(() => {
      this.pagerEl.classList.remove('hud-pager--visible');
      this.pagerTimer = null;
    }, durationMs);
  }

  private showToast(message: string): void {
    while (this.toastStackEl.children.length >= 3) {
      this.toastStackEl.firstElementChild?.remove();
    }
    const toast = el('div', 'hud-toast', message);
    this.toastStackEl.append(toast);
    this.announce(message);
    window.setTimeout(() => {
      toast.remove();
    }, 3600);
  }

  private announce(text: string): void {
    const line = el('div', undefined, text);
    this.announcerEl.append(line);
    window.setTimeout(() => line.remove(), 8000);
  }

  destroy(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    this.rfcDexModal.destroy();
    this.missionBoardModal.destroy();
    this.shopModal.destroy();
    this.unsubscribeShop?.();
    this.unsubscribeStore?.();
    this.unsubscribeToast?.();
    this.unsubscribeBusted?.();
    this.unsubscribeKo?.();
    this.unsubscribePager?.();
    if (this.pagerTimer !== null) window.clearTimeout(this.pagerTimer);
    this.root.replaceChildren();
  }
}
