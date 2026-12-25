import type Phaser from 'phaser';
import type { WorldScene, WorldSceneServices } from '../world/WorldScene';

/**
 * Dev-server only: a handle the browser tests in `e2e/` use to read and drive the running game.
 * `main.ts` installs it behind `import.meta.env.DEV`, so production builds do not contain it.
 */
export interface DevTestHook {
  game: Phaser.Game;
  scene: WorldScene;
  services: WorldSceneServices;
}

declare global {
  interface Window {
    __rfcDev?: DevTestHook;
  }
}

export function installDevTestHook(hook: DevTestHook): void {
  if (!import.meta.env.DEV) return;
  window.__rfcDev = hook;
}
