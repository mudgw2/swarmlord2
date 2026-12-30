import * as THREE from "three";

const MATERIALS = {
    deer: {
        coat: new THREE.MeshStandardMaterial({ color: 0x98704a, roughness: 0.94 }),
        dark: new THREE.MeshStandardMaterial({ color: 0x493323, roughness: 1 }),
        light: new THREE.MeshStandardMaterial({ color: 0xd8c5a3, roughness: 1 }),
        nose: new THREE.MeshStandardMaterial({ color: 0x211a16, roughness: 0.8 })
    },
    rabbit: {
        coat: new THREE.MeshStandardMaterial({ color: 0xaaa18a, roughness: 1 }),
        dark: new THREE.MeshStandardMaterial({ color: 0x5b5145, roughness: 1 }),
        light: new THREE.MeshStandardMaterial({ color: 0xe1cfc0, roughness: 1 }),
        nose: new THREE.MeshStandardMaterial({ color: 0x9d6867, roughness: 0.8 })
    }
};

const sphereGeometry = new THREE.SphereGeometry(1, 12, 9);
const legGeometry = new THREE.CylinderGeometry(0.055, 0.075, 1, 8);
const earGeometry = new THREE.CapsuleGeometry(0.075, 0.42, 4, 8);
const dummy = new THREE.Object3D();

function hash(x, z, salt) {
    let value = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263) ^ salt;
    value = Math.imul(value ^ (value >>> 13), 1274126177);
    return ((value ^ (value >>> 16)) >>> 0) / 4294967295;
}

function addPart(parent, geometry, material, position, scale, rotation = null) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...position);
    mesh.scale.set(...scale);
    if (rotation) mesh.rotation.set(...rotation);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
}

function createLeg(parent, material, x, z, length) {
    const pivot = new THREE.Group();
    pivot.position.set(x, length * 0.88, z);
    parent.add(pivot);
    const leg = addPart(pivot, legGeometry, material, [0, -length * 0.48, 0], [1, length, 1]);
    addPart(pivot, sphereGeometry, material, [0, -length + 0.04, 0.035], [0.09, 0.07, 0.13]);
    return { pivot, leg };
}

function createAnimalModel(species) {
    const material = MATERIALS[species];
    const root = new THREE.Group();
    const rig = new THREE.Group();
    root.add(rig);

    const isDeer = species === "deer";
    const bodyY = isDeer ? 0.98 : 0.43;
    const bodyScale = isDeer ? [0.78, 0.34, 0.29] : [0.37, 0.25, 0.24];
    addPart(rig, sphereGeometry, material.coat, [0, bodyY, 0], bodyScale);
    addPart(rig, sphereGeometry, material.light, [0.05, bodyY - bodyScale[1] * 0.55, 0], [bodyScale[0] * 0.72, bodyScale[1] * 0.42, bodyScale[2] * 0.83]);

    const neck = new THREE.Group();
    neck.position.set(isDeer ? 0.48 : 0.23, isDeer ? 1.05 : 0.48, 0);
    rig.add(neck);
    addPart(neck, sphereGeometry, material.coat, [0.12, isDeer ? 0.20 : 0.06, 0], isDeer ? [0.22, 0.40, 0.18] : [0.17, 0.16, 0.15], [0, 0, -0.32]);
    const headY = isDeer ? 0.48 : 0.13;
    addPart(neck, sphereGeometry, material.coat, [0.25, headY, 0], isDeer ? [0.24, 0.21, 0.19] : [0.19, 0.18, 0.17]);
    addPart(neck, sphereGeometry, material.light, [0.39, headY - 0.08, 0], [0.13, 0.09, 0.13]);
    addPart(neck, sphereGeometry, material.nose, [0.49, headY - 0.01, 0], [0.055, 0.045, 0.065]);

    for (const side of [-1, 1]) {
        addPart(neck, sphereGeometry, material.nose, [0.32, headY + 0.055, side * 0.145], [0.035, 0.04, 0.025]);
        if (isDeer) {
            const ear = addPart(neck, earGeometry, material.dark, [0.02, headY + 0.18, side * 0.17], [0.65, 0.55, 0.7], [0, 0, side * -0.65]);
            ear.material = material.dark;
            const antler = new THREE.Group();
            antler.position.set(0.14, headY + 0.18, side * 0.11);
            neck.add(antler);
            addPart(antler, legGeometry, material.dark, [0, 0.13, 0], [0.8, 0.30, 0.8], [0, 0, -0.2]);
            addPart(antler, legGeometry, material.dark, [0.035, 0.29, side * 0.035], [0.65, 0.20, 0.65], [0, 0, -0.5]);
            addPart(antler, legGeometry, material.dark, [0.11, 0.39, side * 0.06], [0.55, 0.16, 0.55], [0, 0, -0.8]);
        } else {
            addPart(neck, earGeometry, material.coat, [-0.015, headY + 0.29, side * 0.095], [0.72, 1.1, 0.72], [0, 0, side * -0.12]);
            addPart(neck, earGeometry, material.light, [0.015, headY + 0.30, side * 0.105], [0.43, 0.85, 0.43], [0, 0, side * -0.12]);
        }
    }

    const tail = new THREE.Group();
    tail.position.set(isDeer ? -0.68 : -0.32, bodyY + 0.06, 0);
    rig.add(tail);
    addPart(tail, sphereGeometry, isDeer ? material.light : material.coat, [-0.12, 0.02, 0], isDeer ? [0.17, 0.10, 0.10] : [0.12, 0.12, 0.12]);

    const legLength = isDeer ? 0.58 : 0.27;
    const legX = isDeer ? [-0.48, 0.43] : [-0.22, 0.22];
    const legZ = isDeer ? [-0.18, 0.18] : [-0.14, 0.14];
    const legs = [];
    for (const x of legX) {
        for (const z of legZ) legs.push(createLeg(rig, material.coat, x, z, legLength));
    }
    return { root, rig, neck, tail, legs, species };
}

function makeHerd(species, count, cx, cz, size, terrainHeight, getBiome, seed) {
    const records = [];
    const startX = cx * size - size * 0.5;
    const startZ = cz * size - size * 0.5;
    const candidates = count * 7;
    for (let i = 0; i < candidates && records.length < count; i++) {
        const gx = Math.floor(hash(cx * 97 + i, cz * 83 - i, seed) * 100000);
        const gz = Math.floor(hash(cx * 71 - i, cz * 109 + i, seed + 1) * 100000);
        const wx = startX + 7 + hash(gx, gz, seed + 2) * (size - 14);
        const wz = startZ + 7 + hash(gz, gx, seed + 3) * (size - 14);
        const biome = getBiome(wx, wz);
        const suitable = species === "deer"
            ? biome === "forest" || biome === "grassland" || biome === "meadow"
            : biome === "grassland" || biome === "meadow" || biome === "marsh";
        if (!suitable || hash(gx, gz, seed + 4) < 0.25) continue;
        if (Math.hypot(wx, wz - 45) < 19) continue;

        const scale = species === "deer"
            ? 0.82 + hash(gx, gz, seed + 5) * 0.30
            : 0.75 + hash(gx, gz, seed + 5) * 0.35;
        const x = wx - cx * size;
        const z = wz - cz * size;
        const yaw = hash(gx, gz, seed + 6) * Math.PI * 2;
        const y = terrainHeight(wx, wz);
        const model = createAnimalModel(species);
        model.root.position.set(x, y, z);
        model.root.rotation.y = yaw;
        model.root.scale.setScalar(scale);

        records.push({
            x, z, worldX: wx, worldZ: wz, y, yaw, scale,
            health: species === "deer" ? 18 : 8,
            maxHealth: species === "deer" ? 18 : 8,
            healthBar: null,
            targetX: x, targetZ: z,
            speed: species === "deer" ? 1.1 : 0.65,
            timer: hash(gx, gz, seed + 7) * 3,
            animationPhase: hash(gx, gz, seed + 8) * Math.PI * 2,
            moving: false,
            species,
            model
        });
    }
    return { records };
}

function createHealthBar(animal) {
    const background = new THREE.Sprite(new THREE.SpriteMaterial({
        color: 0x171b20, transparent: true, opacity: 0.9,
        depthTest: true, depthWrite: false
    }));
    const fill = new THREE.Sprite(new THREE.SpriteMaterial({
        color: 0x39d66f, transparent: true, opacity: 1,
        depthTest: true, depthWrite: false
    }));
    background.center.set(0, 0.5);
    background.scale.set(1.08, 0.13, 1);
    fill.center.set(0, 0.5);
    fill.scale.set(1.08, 0.075, 1);
    background.visible = false;
    fill.visible = false;
    background.renderOrder = 4;
    fill.renderOrder = 5;
    animal.healthBar = { background, fill };
}

export function createWildlifeChunk(group, cx, cz, size, terrainHeight, getBiome) {
    const deer = makeHerd("deer", 3, cx, cz, size, terrainHeight, getBiome, 7411);
    const rabbits = makeHerd("rabbit", 5, cx, cz, size, terrainHeight, getBiome, 9827);
    for (const herd of [deer, rabbits]) {
        for (const animal of herd.records) {
            group.add(animal.model.root);
            createHealthBar(animal);
            group.add(animal.healthBar.background, animal.healthBar.fill);
        }
    }
    return { deer, rabbits, clock: 0, animationClock: 0 };
}

export function disposeWildlifeChunk(chunk) {
    if (!chunk) return;
    for (const herd of [chunk.deer, chunk.rabbits]) {
        for (const animal of herd.records) {
            animal.model.root.removeFromParent();
            animal.model.root.traverse(object => {
                if (object.isMesh) object.geometry = sphereGeometry;
            });
            if (animal.healthBar) {
                animal.healthBar.background.material.dispose();
                animal.healthBar.fill.material.dispose();
                animal.healthBar.background.removeFromParent();
                animal.healthBar.fill.removeFromParent();
                animal.healthBar = null;
            }
        }
    }
}

export function updateWildlifeChunk(chunk, delta, playerPosition, terrainHeight) {
    chunk.clock += delta;
    chunk.animationClock += delta;
    const animate = chunk.animationClock;
    const step = Math.min(chunk.clock, 0.8);
    if (chunk.clock < 0.08) {
        for (const herd of [chunk.deer, chunk.rabbits]) {
            for (const animal of herd.records) {
                if (animal.health <= 0) continue;
                const phase = animate * (animal.moving ? 8.5 : 1.8) + animal.animationPhase;
                animal.model.neck.rotation.z = Math.sin(phase * 0.55) * (animal.moving ? 0.035 : 0.055);
                animal.model.tail.rotation.z = Math.sin(phase * 1.7) * (animal.moving ? 0.20 : 0.11);
                for (let legIndex = 0; legIndex < animal.model.legs.length; legIndex++) {
                    const leg = animal.model.legs[legIndex];
                    const offset = (legIndex === 0 || legIndex === 3) ? 0 : Math.PI;
                    const gait = Math.sin(phase + offset);
                    leg.pivot.rotation.z = animal.moving ? gait * (animal.species === "deer" ? 0.48 : 0.38) : gait * 0.025;
                }
                animal.model.rig.position.y = animal.moving
                    ? Math.abs(Math.sin(phase * 2)) * (animal.species === "deer" ? 0.055 : 0.025)
                    : Math.sin(phase) * 0.012;
            }
        }
        return;
    }
    chunk.clock = 0;

    for (const herd of [chunk.deer, chunk.rabbits]) {
        for (const animal of herd.records) {
            if (animal.health <= 0) {
                animal.healthBar.background.visible = false;
                animal.healthBar.fill.visible = false;
                animal.model.root.visible = false;
                continue;
            }
            const playerDx = animal.worldX - playerPosition.x;
            const playerDz = animal.worldZ - playerPosition.z;
            const playerDistanceSq = playerDx * playerDx + playerDz * playerDz;
            animal.timer -= step;

            if (playerDistanceSq < 26 * 26) {
                const distance = Math.sqrt(playerDistanceSq) || 1;
                animal.targetX = animal.x + (playerDx / distance) * 13;
                animal.targetZ = animal.z + (playerDz / distance) * 13;
                animal.timer = Math.max(animal.timer, 0.5);
            } else if (animal.timer <= 0) {
                const angle = hash(Math.floor(animal.x * 3), Math.floor(animal.z * 3), 3517) * Math.PI * 2;
                const radius = 3 + hash(Math.floor(animal.x), Math.floor(animal.z), 3518) * 8;
                animal.targetX = THREE.MathUtils.clamp(animal.x + Math.cos(angle) * radius, -64, 64);
                animal.targetZ = THREE.MathUtils.clamp(animal.z + Math.sin(angle) * radius, -64, 64);
                animal.timer = 2.5 + hash(Math.floor(animal.x), Math.floor(animal.z), 3519) * 4;
            }

            const dx = animal.targetX - animal.x;
            const dz = animal.targetZ - animal.z;
            const distance = Math.hypot(dx, dz);
            animal.moving = distance > 0.25;
            if (animal.moving) {
                const travel = Math.min(distance, animal.speed * step);
                animal.x += dx / distance * travel;
                animal.z += dz / distance * travel;
                animal.worldX += dx / distance * travel;
                animal.worldZ += dz / distance * travel;
                animal.yaw = Math.atan2(dx, dz);
            }
            animal.y = terrainHeight(animal.worldX, animal.worldZ);
            const healthRatio = THREE.MathUtils.clamp(animal.health / animal.maxHealth, 0, 1);
            const barHeight = animal.species === "deer" ? 2.15 : 1.12;
            const bar = animal.healthBar;
            bar.background.visible = animal.health < animal.maxHealth;
            bar.fill.visible = animal.health < animal.maxHealth;
            if (bar.background.visible) {
                const barLeft = animal.x - 0.54;
                bar.background.position.set(barLeft, animal.y + barHeight, animal.z);
                bar.fill.position.set(barLeft, animal.y + barHeight, animal.z);
                bar.fill.scale.x = 1.08 * healthRatio;
                bar.fill.material.color.setHex(
                    healthRatio > 0.6 ? 0x39d66f : healthRatio > 0.3 ? 0xf0c341 : 0xe64b4b
                );
            }
            animal.model.root.position.set(animal.x, animal.y, animal.z);
            animal.model.root.rotation.y = animal.yaw;
        }
    }
}
