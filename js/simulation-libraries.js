import RAPIER from "../vendor/node_modules/@dimforge/rapier3d-compat/dist/rapier.es.js";
import * as YUKA from "../vendor/node_modules/yuka/build/yuka.module.js";

export async function initializeSimulationLibraries() {
    await RAPIER.init();

    const physicsWorld = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    physicsWorld.timestep = 1 / 60;

    const entityManager = new YUKA.EntityManager();
    const commanderVehicle = new YUKA.Vehicle();
    commanderVehicle.maxSpeed = 9;
    entityManager.add(commanderVehicle);

    let accumulator = 0;
    const fixedStep = 1 / 60;

    return {
        RAPIER,
        physicsWorld,
        entityManager,
        commanderVehicle,
        update(delta, playerPosition) {
            accumulator += Math.min(delta, 0.05);
            let steps = 0;
            while (accumulator >= fixedStep && steps < 3) {
                commanderVehicle.position.set(playerPosition.x, playerPosition.y, playerPosition.z);
                entityManager.update(fixedStep);
                physicsWorld.step();
                accumulator -= fixedStep;
                steps++;
            }
            if (steps === 3 && accumulator > fixedStep * 3) accumulator = 0;
        },
        createDynamicBody(position, halfExtents) {
            const bodyDesc = RAPIER.RigidBodyDesc.dynamic().setTranslation(position.x, position.y, position.z);
            const body = physicsWorld.createRigidBody(bodyDesc);
            const collider = RAPIER.ColliderDesc.cuboid(halfExtents.x, halfExtents.y, halfExtents.z);
            physicsWorld.createCollider(collider, body);
            return body;
        }
    };
}
