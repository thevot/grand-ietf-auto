import { withKeys } from '../core/keyBindings';
import { pickMenuTip } from './tips';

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

export interface MainMenuCallbacks {
  onPlay: () => void;
  onOpenDex: () => void;
  onOpenMissions: () => void;
  onOpenSettings: () => void;
}

export class MainMenuOverlay {
  public readonly element: HTMLElement;
  private readonly playBtn: HTMLButtonElement;
  private readonly missionsBtn: HTMLButtonElement;
  private readonly aboutBtn: HTMLButtonElement;
  private readonly aboutBoxEl: HTMLElement;
  private readonly modeTagEl: HTMLElement;
  private readonly tipEl: HTMLElement;
  private hasStartedOnce = false;
  private aboutOpen = false;

  constructor(
    hasExistingSaveProgress: boolean,
    callbacks: MainMenuCallbacks,
    notice: string | null = null,
  ) {
    this.element = el('div', 'hud-modal hud-menu-overlay hud-modal--open');

    const card = el('div', 'hud-menu-card');

    this.modeTagEl = el('div', 'hud-menu-kicker', 'AN UNOFFICIAL OPEN INTERNET GAME');
    const title = el('h1', 'hud-menu-title', 'GRAND IETF AUTO');
    const subtitle = el('div', 'hud-menu-subtitle', 'RFC City');
    const slogan = el('div', 'hud-menu-slogan', 'Open world. Open standards.');

    const bcpLine = el('div', 'hud-menu-bcp');
    bcpLine.append(
      el('span', 'hud-bcp-pill hud-bcp-pill--must', 'MUST'),
      document.createTextNode(' follow the rules · '),
      el('span', 'hud-bcp-pill hud-bcp-pill--should', 'SHOULD'),
      document.createTextNode(' behave · '),
      el('span', 'hud-bcp-pill hud-bcp-pill--may', 'MAY'),
      document.createTextNode(' cause chaos'),
    );

    this.playBtn = el(
      'button',
      'hud-menu-cta',
      hasExistingSaveProgress ? '▶ CONTINUE IN RFC CITY' : '▶ ENTER RFC CITY',
    );
    this.playBtn.type = 'button';
    const noticeEl = notice ? el('div', 'hud-menu-notice', `⚠ ${notice}`) : null;
    noticeEl?.setAttribute('role', 'status');
    this.playBtn.addEventListener('click', () => {
      this.hasStartedOnce = true;
      noticeEl?.remove();
      callbacks.onPlay();
    });

    const navRow = el('div', 'hud-menu-nav');
    const dexBtn = el('button', 'hud-btn', 'RFC DEX');
    dexBtn.type = 'button';
    dexBtn.addEventListener('click', () => callbacks.onOpenDex());

    this.missionsBtn = el('button', 'hud-btn');
    this.missionsBtn.type = 'button';
    this.missionsBtn.addEventListener('click', () => callbacks.onOpenMissions());

    const settingsBtn = el('button', 'hud-btn', 'SETTINGS');
    settingsBtn.type = 'button';
    settingsBtn.addEventListener('click', () => callbacks.onOpenSettings());

    this.aboutBtn = el('button', 'hud-btn', 'ABOUT / OPEN SOURCE');
    this.aboutBtn.type = 'button';
    this.aboutBtn.addEventListener('click', () => {
      this.aboutOpen = !this.aboutOpen;
      this.aboutBoxEl.style.display = this.aboutOpen ? 'block' : 'none';
      this.aboutBtn.classList.toggle('hud-btn--active', this.aboutOpen);
    });

    navRow.append(dexBtn, this.missionsBtn, settingsBtn, this.aboutBtn);

    this.aboutBoxEl = el('div', 'hud-menu-about');
    this.aboutBoxEl.style.display = 'none';
    const linksLine = el('p');
    linksLine.append(document.createTextNode('Created by '));
    const authorLink = el('a', undefined, 'thevot');
    authorLink.href = 'https://github.com/thevot';
    authorLink.target = '_blank';
    authorLink.rel = 'noopener noreferrer';
    linksLine.append(authorLink, document.createTextNode(' · '));
    const sponsorLink = el('a', undefined, 'Support on GitHub Sponsors');
    sponsorLink.href = 'https://github.com/sponsors/thevot';
    sponsorLink.target = '_blank';
    sponsorLink.rel = 'noopener noreferrer';
    linksLine.append(sponsorLink, document.createTextNode(' · '));
    const repoLink = el('a', undefined, 'Source Code (MIT)');
    repoLink.href = 'https://github.com/thevot/grand-ietf-auto';
    repoLink.target = '_blank';
    repoLink.rel = 'noopener noreferrer';
    linksLine.append(repoLink);

    this.aboutBoxEl.append(
      el(
        'p',
        undefined,
        'GRAND IETF AUTO: RFC City is an independent, unofficial open-source parody celebrating open Internet standards and IETF culture.',
      ),
      el(
        'p',
        undefined,
        '100% browser-based static app · Zero accounts · Zero tracking · LocalStorage saves · Data-driven JSON missions & RFCs ready for community pull requests.',
      ),
      linksLine,
    );

    this.tipEl = el('div', 'hud-menu-tip', withKeys(`💡 ${pickMenuTip()}`));

    const footer = el('div', 'hud-menu-footer');
    footer.append(
      document.createTextNode('DRAFT VERSION 01 — BY '),
      (() => {
        const a = el('a', undefined, 'thevot');
        a.href = 'https://github.com/thevot';
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        return a;
      })(),
      document.createTextNode(' · '),
      (() => {
        const a = el('a', undefined, 'SPONSOR');
        a.href = 'https://github.com/sponsors/thevot';
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        return a;
      })(),
    );

    card.append(
      this.modeTagEl,
      title,
      subtitle,
      slogan,
      bcpLine,
      ...(noticeEl ? [noticeEl] : []),
      this.playBtn,
      navRow,
      this.aboutBoxEl,
      this.tipEl,
      footer,
    );
    this.element.append(card);
  }

  /** Puts keyboard focus on Play / Resume. */
  focusPrimary(): void {
    this.playBtn.focus();
  }

  setOpen(open: boolean, isPause = false): void {
    this.element.classList.toggle('hud-modal--open', open);
    if (open) {
      this.aboutOpen = false;
      this.aboutBoxEl.style.display = 'none';
      this.aboutBtn.classList.remove('hud-btn--active');
      this.missionsBtn.textContent = withKeys('MISSIONS [{missions}]');
      this.tipEl.textContent = withKeys(`💡 ${pickMenuTip()}`);
      if (isPause || this.hasStartedOnce) {
        this.modeTagEl.textContent = 'PAUSED · RFC CITY';
        this.playBtn.textContent = '▶ RESUME RFC CITY';
      }
    }
  }
}
