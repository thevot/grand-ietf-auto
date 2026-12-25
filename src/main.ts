import Phaser from 'phaser';
import { RadioEngine } from './audio/RadioEngine';
import { SynthAudio } from './audio/SynthAudio';
import { EventBus } from './core/EventBus';
import { GameStore } from './core/GameStore';
import { applyKeyBindings } from './core/keyBindings';
import { migrateControlScheme } from './core/settingsMigration';
import { applyDevFixtureFromUrl } from './dev/fixtures';
import { installDevTestHook } from './dev/testHook';
import { SaveSystem } from './core/SaveSystem';
import { AchievementSystem } from './systems/AchievementSystem';
import { ChaosSystem } from './systems/ChaosSystem';
import { CheatEngine } from './systems/CheatEngine';
import { DispatcherSystem } from './systems/DispatcherSystem';
import { EconomySystem } from './systems/EconomySystem';
import { MissionEngine } from './systems/MissionEngine';
import { ProgressionSystem } from './systems/ProgressionSystem';
import { RfcDexSystem } from './systems/RfcDexSystem';
import { SpontaneousEventSystem } from './systems/SpontaneousEventSystem';
import { WantedSystem } from './systems/WantedSystem';
import { HudOverlay } from './ui/HudOverlay';
import { followPageZoom } from './ui/pageZoom';
import { WorldScene, type WorldSceneServices } from './world/WorldScene';

function bootstrap(): void {
  const gameContainer = document.getElementById('game-container');
  const hudRoot = document.getElementById('hud-root');

  if (!gameContainer || !hudRoot) {
    throw new Error('Missing #game-container or #hud-root mount elements');
  }

  const bus = new EventBus();
  // Dev-server only (dead code in production builds): lets verification jump to late-game saves.
  // It MUST run synchronously, before SaveSystem reads localStorage.
  if (import.meta.env.DEV) {
    applyDevFixtureFromUrl();
  }
  const save = new SaveSystem();
  // One-time: make sure classic GTA 1 tank controls are active (Left/Right turn, Up walks forward)
  const controlMigration = migrateControlScheme(save.getData());
  if (controlMigration.changed) save.save(controlMigration.data);
  const initialSave = save.getData();
  const store = new GameStore(initialSave.money, initialSave.records, initialSave.settings);
  // Subscribed before the HUD and the world exist, so they always see the keys in use.
  let keyOverrides = initialSave.settings.keyBindings;
  applyKeyBindings(keyOverrides);
  store.subscribe((snap) => {
    if (snap.settings.keyBindings === keyOverrides) return;
    keyOverrides = snap.settings.keyBindings;
    applyKeyBindings(keyOverrides);
  });
  const audio = new SynthAudio(initialSave.settings.muted, initialSave.settings.sfxVolume);
  const radio = new RadioEngine(bus, initialSave.settings.muted, initialSave.settings.radioVolume);

  const cheats = new CheatEngine(bus);
  const recordsAllowed = () => !cheats.hasUsedGameplayCheats();
  const wanted = new WantedSystem(bus, save, recordsAllowed);
  const chaos = new ChaosSystem(bus, save, recordsAllowed);
  const economy = new EconomySystem(bus, save);
  const cityEvents = new SpontaneousEventSystem(bus);
  const rfcDex = new RfcDexSystem(bus, save);
  const achievements = new AchievementSystem(bus, save);
  const missions = new MissionEngine(bus, save);
  const dispatcher = new DispatcherSystem(bus, save);
  const progression = new ProgressionSystem(bus, save, economy);

  const rfcProg = rfcDex.getProgress();
  const achProg = achievements.getProgress();
  store.patch({
    rfcsDiscovered: rfcProg.discovered,
    rfcsTotal: rfcProg.total,
    achievementsUnlocked: achProg.unlocked,
    achievementsTotal: achProg.total,
    missionsCompletedCount: missions.getCompletedMissionIds().length,
    missionsTotalCount: missions.getCatalog().length,
  });

  const services: WorldSceneServices = {
    bus,
    store,
    save,
    audio,
    radio,
    wanted,
    chaos,
    economy,
    cityEvents,
    rfcDex,
    achievements,
    cheats,
    missions,
    dispatcher,
    progression,
  };
  const worldScene = new WorldScene(services);

  new HudOverlay(hudRoot, {
    bus,
    store,
    save,
    audio,
    radio,
    rfcDex,
    achievements,
    cheats,
    missions,
    progression,
    economy,
    getMissionStartContext: () => {
      const here = worldScene.getCurrentPosition();
      return {
        currentVehicleId: worldScene.getCurrentVehicleId(),
        currentDistrictId: worldScene.getCurrentDistrictId(),
        startX: here.x,
        startY: here.y,
      };
    },
    onModalToggle: (open, freezeSimulation) => worldScene.setInputPaused(open, freezeSimulation),
    onResetWorldBeacons: () => worldScene.syncBeaconVisibility(),
  });

  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: gameContainer,
    width: window.innerWidth,
    height: window.innerHeight,
    backgroundColor: '#0e141b',
    pixelArt: true,
    antialias: false,
    roundPixels: true,
    scale: {
      mode: Phaser.Scale.RESIZE,
      autoCenter: Phaser.Scale.CENTER_BOTH,
    },
    physics: {
      default: 'matter',
      matter: {
        gravity: { x: 0, y: 0 },
        enableSleeping: false,
        // The scene steps physics itself, together with the game logic (WorldScene.fixedUpdate).
        autoUpdate: false,
      },
    },
    scene: [worldScene],
  });

  followPageZoom((zoomed) => {
    document.documentElement.classList.toggle('page-zoomed', zoomed);
    if (game.input?.touch) game.input.touch.capture = !zoomed;
  });

  if (import.meta.env.DEV) {
    installDevTestHook({ game, scene: worldScene, services });
  }
}

bootstrap();
