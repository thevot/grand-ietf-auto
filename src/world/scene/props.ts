import type Phaser from 'phaser';
import { ASSET_KEYS } from '../../assets/AssetManifest';
import { RFC_CITY_LAYOUT, type InteractiveSpot } from '../CityMap';
import { COLLISION_CAT } from '../entities/PlayerEntity';
import type { WorldScene } from '../WorldScene';

export interface RampZone {
  x: number;
  y: number;
  radius: number;
}

export interface HydrantProp {
  sprite: Phaser.Physics.Matter.Image;
  broken: boolean;
  emitter?: Phaser.GameObjects.Particles.ParticleEmitter;
}

export interface PhoneRing {
  spot: InteractiveSpot;
  ring: Phaser.GameObjects.Arc;
  label: Phaser.GameObjects.Text;
  ringing: boolean;
}

export type PropType = 'cone' | 'crate' | 'hydrant' | 'trash';

/** Ramps, landmark sprites and the street objects that can be knocked around. */
export function spawnInteractiveProps(scene: Phaser.Scene) {
  const ramps: RampZone[] = [];
  const phoneRings: PhoneRing[] = [];
  const dynamicProps: Phaser.Physics.Matter.Image[] = [];
  const hydrants: HydrantProp[] = [];

  // Ramps
  for (const r of RFC_CITY_LAYOUT.ramps) {
    scene.add.image(r.x, r.y, ASSET_KEYS.PROP_RAMP).setRotation(r.angleRad).setDepth(7);
    ramps.push({ x: r.x, y: r.y, radius: 34 });
  }

  // Landmark sprites for interactive spots
  for (const spot of RFC_CITY_LAYOUT.interactiveSpots) {
    if (spot.kind === 'dns_kiosk') {
      scene.add.image(spot.x, spot.y, ASSET_KEYS.PROP_DNS_KIOSK).setDepth(17);
    } else if (spot.kind === 'phone_booth') {
      scene.add.image(spot.x, spot.y, ASSET_KEYS.PROP_PHONE_BOOTH).setDepth(17);
      // Ringing indicator: pulsing gold ring + label, only visible while the phone has a mission to offer
      const ring = scene.add
        .circle(spot.x, spot.y, 30, 0xffd84d, 0.13)
        .setStrokeStyle(3, 0xffd84d, 0.95)
        .setDepth(16)
        .setVisible(false);
      const label = scene.add
        .text(spot.x, spot.y - 40, '☎ RINGING!', {
          fontFamily: 'Cascadia Mono, Consolas, monospace',
          fontSize: '11px',
          fontStyle: 'bold',
          color: '#ffd84d',
          stroke: '#0a0f15',
          strokeThickness: 3,
          backgroundColor: 'rgba(10, 15, 22, 0.9)',
          padding: { x: 5, y: 2 },
        })
        .setOrigin(0.5)
        .setDepth(70)
        .setVisible(false);
      phoneRings.push({ spot, ring, label, ringing: false });
    } else if (spot.kind === 'coffee_machine') {
      scene.add.image(spot.x, spot.y, ASSET_KEYS.PROP_COFFEE_MACHINE).setDepth(17);
    } else if (
      spot.kind === 'garage_shop' ||
      spot.kind === 'proxy_wash' ||
      spot.kind === 'courier_depot'
    ) {
      // Clearly marked service pads on the pavement: cyan tuning shop, violet proxy wash, amber courier depot
      const style =
        spot.kind === 'garage_shop'
          ? { tint: 0x57d6e6, text: '🔧 TUNING', color: '#9ff3ff' }
          : spot.kind === 'proxy_wash'
            ? { tint: 0xb48cff, text: '🕶 PROXY', color: '#d9c6ff' }
            : { tint: 0xf4a640, text: '📦 COURIER', color: '#ffd9a0' };
      scene.add
        .rectangle(spot.x, spot.y, 76, 44, style.tint, 0.2)
        .setStrokeStyle(3, style.tint, 0.9)
        .setDepth(10);
      scene.add
        .text(spot.x, spot.y, style.text, {
          fontFamily: 'Cascadia Mono, Consolas, monospace',
          fontSize: '11px',
          fontStyle: 'bold',
          color: style.color,
          stroke: '#0c1218',
          strokeThickness: 3,
        })
        .setOrigin(0.5)
        .setDepth(11);
    } else if (spot.kind === 'cafe_418' || spot.kind === 'home_127') {
      // Warm welcome doormat marker (distinct from cyan RFC collectible beacons)
      scene.add
        .rectangle(spot.x, spot.y, 26, 16, 0x69d18c, 0.28)
        .setStrokeStyle(2, 0xe7bf6d, 0.85)
        .setDepth(10);
    }
  }

  // World props (with collision categories so jumping players vault over low street props!)
  const propFilter = {
    category: COLLISION_CAT.PROP,
    mask: COLLISION_CAT.WALL | COLLISION_CAT.VEHICLE | COLLISION_CAT.PROP | COLLISION_CAT.PLAYER,
  };
  const wallFilter = {
    category: COLLISION_CAT.WALL,
    mask: COLLISION_CAT.WALL | COLLISION_CAT.VEHICLE | COLLISION_CAT.PROP | COLLISION_CAT.PLAYER,
  };
  const containerTints = [0xd64545, 0x2aa198, 0xe09f3e, 0x3b78b8] as const;
  let containerIdx = 0;

  for (const p of RFC_CITY_LAYOUT.props) {
    if (p.kind === 'cone') {
      const cone = scene.matter.add.image(p.x, p.y, ASSET_KEYS.PROP_CONE, undefined, {
        mass: 0.14,
        frictionAir: 0.08,
        restitution: 0.75,
        label: 'prop:cone',
        collisionFilter: propFilter,
      });
      cone.setDepth(16).setData('propType', 'cone');
      dynamicProps.push(cone);
    } else if (p.kind === 'crate') {
      const crate = scene.matter.add.image(p.x, p.y, ASSET_KEYS.PROP_CRATE, undefined, {
        mass: 0.28,
        frictionAir: 0.09,
        restitution: 0.5,
        label: 'prop:crate',
        collisionFilter: propFilter,
      });
      crate.setDepth(16).setData('propType', 'crate');
      dynamicProps.push(crate);
    } else if (p.kind === 'trash') {
      const trash = scene.matter.add.image(p.x, p.y, ASSET_KEYS.PROP_TRASH, undefined, {
        mass: 0.22,
        frictionAir: 0.1,
        restitution: 0.6,
        label: 'prop:trash',
        collisionFilter: propFilter,
      });
      trash.setDepth(16).setData('propType', 'trash');
      dynamicProps.push(trash);
    } else if (p.kind === 'hydrant') {
      const hydrantSprite = scene.matter.add.image(p.x, p.y, ASSET_KEYS.PROP_HYDRANT, undefined, {
        isStatic: true,
        label: 'prop:hydrant',
        collisionFilter: propFilter,
      });
      hydrantSprite.setDepth(17);
      const prop: HydrantProp = { sprite: hydrantSprite, broken: false };
      hydrantSprite.setData('propType', 'hydrant');
      hydrantSprite.setData('hydrantRef', prop);
      hydrants.push(prop);
    } else if (p.kind === 'container') {
      const container = scene.matter.add.image(p.x, p.y, ASSET_KEYS.PROP_CONTAINER, undefined, {
        isStatic: true,
        friction: 0,
        frictionStatic: 0,
        restitution: 0.25,
        label: 'prop:container',
        collisionFilter: wallFilter,
      });
      container
        .setRotation(p.angleRad ?? 0)
        .setTint(containerTints[containerIdx % containerTints.length]!)
        .setDepth(26);
      containerIdx += 1;
    } else if (p.kind === 'umbrella') {
      scene.add.image(p.x, p.y, ASSET_KEYS.PROP_UMBRELLA).setDepth(38);
    } else if (p.kind === 'tree') {
      scene.matter.add.circle(p.x, p.y, 10, {
        isStatic: true,
        label: 'prop:tree',
        collisionFilter: propFilter,
      });
      scene.add.image(p.x, p.y, ASSET_KEYS.PROP_TREE).setDepth(48);
    }
  }

  return { ramps, phoneRings, dynamicProps, hydrants };
}

export function breakHydrant(scene: WorldScene, hydrant: HydrantProp, byPlayer: boolean): void {
  if (hydrant.broken) return;
  hydrant.broken = true;
  hydrant.sprite.setTexture(ASSET_KEYS.PROP_HYDRANT_BROKEN);
  const body = hydrant.sprite.body as MatterJS.BodyType;
  body.isSensor = true;

  hydrant.emitter = scene.add
    .particles(hydrant.sprite.x, hydrant.sprite.y, ASSET_KEYS.FX_WATER, {
      speed: { min: 45, max: 135 },
      angle: { min: 0, max: 360 },
      lifespan: { min: 280, max: 520 },
      scale: { start: 1.1, end: 0.3 },
      alpha: { start: 0.9, end: 0 },
      frequency: 28,
      quantity: 2,
    })
    .setDepth(30);

  scene.services.audio.playHydrantBurst();
  smashProp(scene, 'hydrant', true, byPlayer);
  scene.effects.speechBubble(hydrant.sprite.x, hydrant.sprite.y - 16, 'HYDRANT BURST!', '#57d6e6');
}

/** Reports a knocked-over prop, counting it in the saved records when the player did it. */
export function smashProp(
  scene: WorldScene,
  propType: PropType,
  broken: boolean,
  byPlayer: boolean,
): void {
  scene.services.bus.emit('prop:hit', { propType, broken, byPlayer });
  // Only the player's own destruction counts toward the saved "props smashed" record
  if (!byPlayer) return;
  const next = scene.services.save.update((draft) => {
    draft.records.propsSmashed += 1;
    return draft;
  });
  scene.services.store.patch({ records: { ...next.records } });
}
