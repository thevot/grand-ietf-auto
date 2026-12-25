import type Phaser from 'phaser';
import { isPlayerAtFault } from '../../systems/PatrolTactics';
import { calculateImpactDamage } from '../DrivingPhysics';
import type { VehicleEntity } from '../entities/VehicleEntity';
import type { WorldScene } from '../WorldScene';
import { breakHydrant, smashProp, type HydrantProp } from './props';

/** Reacts to what crashes into what: street props, patrol cars, walls and other vehicles. */
export function setupCollisions(scene: WorldScene): void {
  let lastImpactSoundMs = 0;

  scene.matter.world.on(
    'collisionstart',
    (event: Phaser.Physics.Matter.Events.CollisionStartEvent) => {
      for (const pair of event.pairs) {
        const bodyA = pair.bodyA;
        const bodyB = pair.bodyB;
        const goA = bodyA.gameObject as Phaser.GameObjects.GameObject | null;
        const goB = bodyB.gameObject as Phaser.GameObjects.GameObject | null;

        const relVx = bodyA.velocity.x - bodyB.velocity.x;
        const relVy = bodyA.velocity.y - bodyB.velocity.y;
        const impactSpeed = Math.hypot(relVx, relVy);

        const vehicleA = goA?.getData('vehicle') as VehicleEntity | undefined;
        const vehicleB = goB?.getData('vehicle') as VehicleEntity | undefined;
        const propTypeA = goA?.getData('propType') as 'cone' | 'crate' | 'hydrant' | 'trash' | undefined;
        const propTypeB = goB?.getData('propType') as 'cone' | 'crate' | 'hydrant' | 'trash' | undefined;

        if (vehicleA && propTypeB === 'hydrant') {
          breakHydrant(scene, goB!.getData('hydrantRef') as HydrantProp, vehicleA === scene.activeVehicle);
        } else if (vehicleB && propTypeA === 'hydrant') {
          breakHydrant(scene, goA!.getData('hydrantRef') as HydrantProp, vehicleB === scene.activeVehicle);
        }

        if (
          (vehicleA && (propTypeB === 'cone' || propTypeB === 'crate' || propTypeB === 'trash')) ||
          (vehicleB && (propTypeA === 'cone' || propTypeA === 'crate' || propTypeA === 'trash'))
        ) {
          if (impactSpeed > 1.4 && (vehicleA === scene.activeVehicle || vehicleB === scene.activeVehicle)) {
            const hitType = propTypeA ?? propTypeB ?? 'cone';
            smashProp(scene, hitType, false, true);
            if (hitType === 'trash') {
              const gx = vehicleA ? bodyB.position.x : bodyA.position.x;
              const gy = vehicleA ? bodyB.position.y : bodyA.position.y;
              scene.effects.speechBubble(gx, gy - 16, 'DROPPED PACKETS!', '#e7bf6d');
            }
          }
        }

        // Detect player ramming a Network Enforcement patrol cruiser. Being rammed BY one adds no heat,
        // otherwise every hit would raise the stars and make the police hit even harder.
        if (
          impactSpeed > 2.6 &&
          ((vehicleA === scene.activeVehicle && vehicleB && scene.patrolManager.isPatrolVehicle(vehicleB)) ||
            (vehicleB === scene.activeVehicle && vehicleA && scene.patrolManager.isPatrolVehicle(vehicleA)))
        ) {
          const [mine, theirs] = vehicleA === scene.activeVehicle ? [bodyA, bodyB] : [bodyB, bodyA];
          const atFault = isPlayerAtFault(
            { x: mine.position.x, y: mine.position.y, vx: mine.velocity.x, vy: mine.velocity.y },
            { x: theirs.position.x, y: theirs.position.y, vx: theirs.velocity.x, vy: theirs.velocity.y },
          );
          if (atFault) scene.services.bus.emit('patrol:rammed', { impactSpeed });
        }

        const hitVehicle = vehicleA ?? vehicleB;
        const otherProp = vehicleA ? propTypeB : propTypeA;
        if (hitVehicle && !otherProp && impactSpeed > 3.0) {
          const dmg = calculateImpactDamage(impactSpeed, hitVehicle.spec.mass);
          if (dmg > 0) {
            const { applied, justWrecked } = hitVehicle.applyDamage(dmg);
            if (applied > 0 && hitVehicle === scene.activeVehicle) {
              scene.services.bus.emit('vehicle:damaged', {
                vehicleId: hitVehicle.spec.id,
                amount: applied,
                integrity: hitVehicle.integrity,
                maxIntegrity: hitVehicle.spec.maxIntegrity,
              });
            }
            if (justWrecked) {
              scene.effects.sparks.emitParticleAt(hitVehicle.x, hitVehicle.y, 18);
              scene.effects.smoke.emitParticleAt(hitVehicle.x, hitVehicle.y, 10);
              scene.services.audio.playImpact(1);
              scene.effects.speechBubble(
                hitVehicle.x,
                hitVehicle.y - 30,
                '500 INTERNAL ENGINE ERROR!',
                '#ef6363',
              );
              if (hitVehicle === scene.activeVehicle) {
                scene.services.bus.emit('vehicle:wrecked', {
                  vehicleId: hitVehicle.spec.id,
                  vehicleName: hitVehicle.spec.name,
                });
                scene.services.bus.emit('toast:show', {
                  message: '500 ENGINE FAILURE (0%) · PRESS [{repair}] TO REPAIR OR [{car+}] TO EXIT',
                });
              }
            }
          }

          if (hitVehicle === scene.activeVehicle || vehicleA === scene.activeVehicle || vehicleB === scene.activeVehicle) {
            const now = scene.time.now;
            if (now - lastImpactSoundMs > 120) {
              lastImpactSoundMs = now;
              scene.services.audio.playImpact(impactSpeed / 10);
              const contactX = (bodyA.position.x + bodyB.position.x) * 0.5;
              const contactY = (bodyA.position.y + bodyB.position.y) * 0.5;
              scene.effects.sparks.emitParticleAt(contactX, contactY, Math.min(12, Math.ceil(impactSpeed * 1.4)));
              if (!scene.services.store.getState().settings.reducedMotion) {
                scene.cameras.main.shake(90, Math.min(0.008, impactSpeed * 0.0008));
              }
            }
          }
        }
      }
    },
  );

  // Anti-wedging wall-slide helper: gently pushes vehicles outward along static wall normals
  scene.matter.world.on(
    'collisionactive',
    (event: Phaser.Physics.Matter.Events.CollisionActiveEvent) => {
      for (const pair of event.pairs) {
        const bodyA = pair.bodyA;
        const bodyB = pair.bodyB;
        const goA = bodyA.gameObject as Phaser.GameObjects.GameObject | null;
        const goB = bodyB.gameObject as Phaser.GameObjects.GameObject | null;
        const vehicleA = goA?.getData('vehicle') as VehicleEntity | undefined;
        const vehicleB = goB?.getData('vehicle') as VehicleEntity | undefined;

        if (vehicleA && bodyB.isStatic) {
          const nx = pair.collision.normal.x;
          const ny = pair.collision.normal.y;
          vehicleA.sprite.setPosition(vehicleA.x - nx * 0.55, vehicleA.y - ny * 0.55);
        } else if (vehicleB && bodyA.isStatic) {
          const nx = pair.collision.normal.x;
          const ny = pair.collision.normal.y;
          vehicleB.sprite.setPosition(vehicleB.x + nx * 0.55, vehicleB.y + ny * 0.55);
        }
      }
    },
  );
}
