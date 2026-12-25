import { expect, type Locator, type Page } from '@playwright/test';
import type { CheatCode, GameEventName } from '../src/core/EventBus';
import { GAME_CONFIG } from '../src/core/Config';
import { createDefaultSaveData, type SaveData } from '../src/schemas/save';
import type { DevTestHook } from '../src/dev/testHook';

/** The hook as seen from inside the page; private scene members are reachable at runtime. */
export type Hook = DevTestHook;

/** Uncaught exceptions and console errors, to assert that a flow stays clean. */
export function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    const url = message.location().url;
    // The game ships no favicon, and the browser asks for one anyway.
    if (message.type() === 'error' && !url.endsWith('/favicon.ico')) {
      errors.push(`${message.text()} ${url}`);
    }
  });
  return errors;
}

/** A valid save with the given changes, for seeding before the game boots. */
export function saveWith(change: (save: SaveData) => void): SaveData {
  const save = createDefaultSaveData();
  change(save);
  return save;
}

/** Writes raw text under the game's storage key before the first page load of this test. */
export async function seedStorage(page: Page, raw: string): Promise<void> {
  await page.addInitScript(
    ([key, value]) => {
      if (sessionStorage.getItem('e2e:seeded')) return;
      localStorage.setItem(key!, value!);
      sessionStorage.setItem('e2e:seeded', '1');
    },
    [GAME_CONFIG.SAVE_STORAGE_KEY, raw],
  );
}

export async function readStoredSave(page: Page): Promise<string | null> {
  return page.evaluate((key) => localStorage.getItem(key), GAME_CONFIG.SAVE_STORAGE_KEY);
}

/**
 * Loads the game and waits until the city scene is running.
 *
 * Drawing is switched off unless a test asks for it. The game limits how much one frame may
 * simulate, so a machine that renders slowly (a CI runner has no graphics card) plays the whole city
 * in slow motion, and checks with a time limit fail. The tests that leave it off read only the game
 * state and the page, never the pixels.
 */
export async function openGame(page: Page, { draw = false } = {}): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(() => {
    const scene = window.__rfcDev?.scene;
    return Boolean(scene && scene.sys?.settings.status === 5 && scene['player']);
  });
  if (!draw) await stopDrawing(page);
}

/** Empties the renderer's three calls per frame; simulation, camera and HUD carry on. */
async function stopDrawing(page: Page): Promise<void> {
  await page.evaluate(() => {
    const { renderer } = window.__rfcDev!.game;
    renderer.preRender = () => {};
    renderer.render = () => {};
    renderer.postRender = () => {};
  });
}

/** Leaves the title screen. */
export async function enterCity(page: Page): Promise<void> {
  await page.getByRole('button', { name: /(ENTER|CONTINUE IN) RFC CITY/ }).click();
  await expect(page.locator('.hud-modal--open')).toHaveCount(0);
}

export interface Point {
  x: number;
  y: number;
}

/** Where the player (or the car being driven) is in world coordinates. */
export async function playerPosition(page: Page): Promise<Point> {
  return page.evaluate(() => window.__rfcDev!.scene.getCurrentPosition());
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Waits for the game loop to run a few times, however slow the machine is. */
export async function waitFrames(page: Page, count = 3): Promise<void> {
  const from = await page.evaluate(() => window.__rfcDev!.game.loop.frame);
  await page.waitForFunction((target) => window.__rfcDev!.game.loop.frame >= target, from + count);
}

/** Why a button cannot be seen or clicked. Empty when it is fine. */
export async function obstructions(button: Locator): Promise<string[]> {
  return button.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return ['not rendered'];
    const problems: string[] = [];
    if (rect.left < 0 || rect.top < 0 || rect.right > innerWidth || rect.bottom > innerHeight) {
      problems.push('partly off screen');
    }
    // Cards let clicks through, so a card drawn over the button only shows up as an overlap.
    for (const card of document.querySelectorAll<HTMLElement>('#hud-root .hud-card')) {
      const style = getComputedStyle(card);
      if (card.contains(element) || style.visibility === 'hidden' || style.opacity === '0') continue;
      const other = card.getBoundingClientRect();
      const overlapX = Math.min(rect.right, other.right) - Math.max(rect.left, other.left);
      const overlapY = Math.min(rect.bottom, other.bottom) - Math.max(rect.top, other.top);
      if (overlapX > 1 && overlapY > 1) problems.push(`overlapped by ${card.className}`);
    }
    const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    if (!top || !element.contains(top)) problems.push('clicks land on something else');
    return problems;
  });
}

/** Stands the player next to a parked car and gets in. */
export async function enterNearestCar(page: Page): Promise<void> {
  await page.evaluate(() => {
    const scene = window.__rfcDev!.scene;
    const car = scene['parkedVehicles'][0]!;
    scene['player'].teleport(car.x + 40, car.y);
  });
  await waitFrames(page);
  await page.keyboard.press('f');
  await page.waitForFunction(() => window.__rfcDev!.scene.getCurrentVehicleId() !== null);
}

/** Runs a cheat code as if typed in the console. */
export async function cheat(page: Page, code: CheatCode) {
  return page.evaluate((value) => window.__rfcDev!.services.cheats.execute(value), code);
}

/** Holds a key long enough for the game loop to act on it. */
export async function holdKey(page: Page, key: string, ms: number): Promise<void> {
  await page.keyboard.down(key);
  await page.waitForTimeout(ms);
  await page.keyboard.up(key);
}

/** The parts of the HUD snapshot the tests look at; the game publishes it about 15 times a second. */
export async function hudState(page: Page) {
  return page.evaluate(() => {
    const state = window.__rfcDev!.services.store.getState();
    return {
      mode: state.mode,
      speedKmh: state.speedKmh,
      vehicleId: state.vehicleSpec?.id ?? null,
      prompt: state.promptText,
      money: state.money,
      wantedStars: state.wantedStars,
      isSwimming: state.isSwimming,
      playerHp: state.playerHp,
      activeMissionId: state.activeMission?.spec.id ?? null,
      radio: state.radioStationName,
    };
  });
}

export interface RecordedEvent {
  name: GameEventName;
  payload: unknown;
}

/** Logs the named game events from now on; read them with `recordedEvents`. */
export async function recordEvents(page: Page, ...names: GameEventName[]): Promise<void> {
  await page.evaluate((list) => {
    const log: RecordedEvent[] = [];
    (window as unknown as { gameLog: RecordedEvent[] }).gameLog = log;
    for (const name of list) {
      window.__rfcDev!.services.bus.on(name, (payload) => log.push({ name, payload }));
    }
  }, names);
}

export async function recordedEvents(page: Page): Promise<RecordedEvent[]> {
  return page.evaluate(() => (window as unknown as { gameLog: RecordedEvent[] }).gameLog);
}

/** Puts the player on foot somewhere, facing `angle` (0 is east). */
export async function teleport(page: Page, x: number, y: number, angle = 0): Promise<void> {
  await page.evaluate(
    ([px, py, a]) => window.__rfcDev!.scene['player'].teleport(px, py, a),
    [x, y, angle] as const,
  );
  await waitFrames(page);
}

/** Moves the car being driven and stops it, facing `angle` (0 is east). */
export async function moveCar(page: Page, x: number, y: number, angle = 0): Promise<void> {
  await page.evaluate(
    ([px, py, a]) => {
      const car = window.__rfcDev!.scene['activeVehicle']!;
      car.sprite.setPosition(px, py).setRotation(a).setVelocity(0, 0);
    },
    [x, y, angle] as const,
  );
  await waitFrames(page);
}
