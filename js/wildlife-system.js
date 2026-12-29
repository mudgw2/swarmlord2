import * as THREE from "../assets/vendor/three/0.170.0/build/three.module.js";

const deerGeometry = buildAnimalGeometry([
    ["sphere", [0, 0.92, 0], [0.82, 0.36, 0.29]],
    ["sphere", [0.55, 1.13, 0], [0.22, 0.43, 0.20]],
    ["sphere", [0.70, 1.48, 0], [0.25, 0.22, 0.20]],
    ["sphere", [0.86, 1.63, 0], [0.13, 0.12, 0.12]],
    ["cylinder", [-0.48, 0.43, -0.17], [0.075, 0.48, 0.075]],
    ["cylinder", [-0.48, 0.43, 0.17], [0.075, 0.48, 0.075]],
    ["cylinder", [0.43, 0.43, -0.17], [0.075, 0.48, 0.075]],
    ["cylinder", [0.43, 0.43, 0.17], [0.075, 0.48, 0.075]]
]);
const rabbitGeometry = buildAnimalGeometry([
    ["sphere", [0, 0.34, 0], [0.37, 0.27, 0.25]],
    ["sphere", [0.27, 0.49, 0], [0.19, 0.19, 0.18]],
    ["sphere", [-0.30, 0.37, 0], [0.13, 0.13, 0.14]],
    ["cylinder", [0.26, 0.77, -0.09], [0.055, 0.28, 0.055]],
    ["cylinder", [0.26, 0.77, 0.09], [0.055, 0.28, 0.055]],
    ["sphere", [0.20, 0.12, -0.14], [0.10, 0.12, 0.09]],
    ["sphere", [0.20, 0.12, 0.14], [0.10, 0.12, 0.09]]
]);
const deerMaterial = new THREE.MeshStandardMaterial({ color: 0x92704a, roughness: 1 });
const rabbitMaterial = new THREE.MeshStandardMaterial({ color: 0xaaa18a, roughness: 1 });
const dummy = new THREE.Object3D();

function buildAnimalGeometry(parts) {
    const geometries = [];
    for (const [kind, position, scale] of parts) {
        const geometry = kind === "cylinder"
            ? new THREE.CylinderGeometry(0.72, 1, 1, 5)
            : new THREE.SphereGeometry(1, 7, 5);
        const matrix = new THREE.Matrix4().compose(
            new THREE.Vector3(...position),
            new THREE.Quaternion(),
            new THREE.Vector3(...scale)
        );
        geometry.applyMatrix4(matrix);
        geometries.push(geometry);
    }
    const positions = [];
    const indices = [];
    let vertexOffset = 0;
    for (const geometry of geometries) {
        const source = geometry.attributes.position;
        for (let i = 0; i < source.count; i++) {
            positions.push(source.getX(i), source.getY(i), source.getZ(i));
        }
        const sourceIndex = geometry.index;
        if (sourceIndex) {
            for (let i = 0; i < sourceIndex.count; i++) indices.push(sourceIndex.getX(i) + vertexOffset);
        } else {
            for (let i = 0; i < source.count; i++) indices.push(vertexOffset + i);
        }
        vertexOffset += source.count;
        geometry.dispose();
    }
    const merged = new THREE.BufferGeometry();
    merged.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    merged.setIndex(indices);
    merged.computeVertexNormals();
    return merged;
}

function hash(x, z, salt) {
    let value = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263) ^ salt;
    value = Math.imul(value ^ (value >>> 13), 1274126177);
    return ((value ^ (value >>> 16)) >>> 0) / 4294967295;
}

function makeHerd(species, count, cx, cz, size, terrainHeight, getBiome, seed) {
    const records = [];
        const startX = cx * size - size * 0.5;
    const startZ = cz * size - size * 0.5;
    const mesh = new THREE.InstancedMesh(
        species === "deer" ? deerGeometry : rabbitGeometry,
        species === "deer" ? deerMaterial : rabbitMaterial,
        count
    );
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    mesh.frustumCulled = true;

    let placed = 0;
    const candidates = count * 7;
    for (let i = 0; i < candidates && placed < count; i++) {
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
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.setScalar(scale);
        dummy.updateMatrix();
        mesh.setMatrixAt(placed, dummy.matrix);
        records.push({
            x, z, worldX: wx, worldZ: wz, y, yaw, scale,
            health: species === "deer" ? 18 : 8,
            maxHealth: species === "deer" ? 18 : 8,
            healthBar: null,
            targetX: x, targetZ: z,
            speed: species === "deer" ? 1.1 : 0.65,
            timer: hash(gx, gz, seed + 7) * 3,
            species
        });
        placed++;
    }
    mesh.count = placed;
    mesh.instanceMatrix.needsUpdate = true;

    // Billboard health bars are created once per creature and remain hidden
    // until that creature has taken damage.
    for (const animal of records) {
        const background = new THREE.Sprite(new THREE.SpriteMaterial({
            color: 0x171b20,
            transparent: true,
            opacity: 0.9,
            depthTest: true,
            depthWrite: false
        }));
        const fillMaterial = new THREE.SpriteMaterial({
            color: 0x39d66f,
            transparent: true,
            opacity: 1,
            depthTest: true,
            depthWrite: false
        });
        // Both sprites share the exact same left-edge anchor and full width.
        background.center.set(0, 0.5);
        background.scale.set(1.08, 0.13, 1);
        background.visible = false;
        const fill = new THREE.Sprite(fillMaterial);
        fill.center.set(0, 0.5);
        fill.scale.set(1.08, 0.075, 1);
        fill.visible = false;
        background.renderOrder = 4;
        fill.renderOrder = 5;
        animal.healthBar = { background, fill };
    }
    return { mesh, records };
}

export function createWildlifeChunk(group, cx, cz, size, terrainHeight, getBiome) {
    const deer = makeHerd("deer", 3, cx, cz, size, terrainHeight, getBiome, 7411);
    const rabbits = makeHerd("rabbit", 5, cx, cz, size, terrainHeight, getBiome, 9827);
    group.add(deer.mesh, rabbits.mesh);
    for (const herd of [deer, rabbits]) {
        for (const animal of herd.records) {
            group.add(animal.healthBar.background, animal.healthBar.fill);
        }
    }
    return { deer, rabbits, clock: 0 };
}

export function disposeWildlifeChunk(chunk) {
    if (!chunk) return;
    for (const herd of [chunk.deer, chunk.rabbits]) {
        herd.mesh.dispose();
        for (const animal of herd.records) {
            if (!animal.healthBar) continue;
            animal.healthBar.background.material.dispose();
            animal.healthBar.fill.material.dispose();
            animal.healthBar.background.removeFromParent();
            animal.healthBar.fill.removeFromParent();
            animal.healthBar = null;
        }
    }
}

export function updateWildlifeChunk(chunk, delta, playerPosition, terrainHeight) {
    chunk.clock += delta;
    if (chunk.clock < 0.35) return;
    const step = Math.min(chunk.clock, 0.8);
    chunk.clock = 0;

    for (const herd of [chunk.deer, chunk.rabbits]) {
        for (let i = 0; i < herd.records.length; i++) {
            const animal = herd.records[i];
            if (animal.health <= 0) {
                animal.healthBar.background.visible = false;
                animal.healthBar.fill.visible = false;
                dummy.position.set(animal.x, -1000, animal.z);
                dummy.scale.setScalar(0);
                dummy.updateMatrix();
                herd.mesh.setMatrixAt(i, dummy.matrix);
                continue;
            }
            const worldX = animal.worldX;
            const worldZ = animal.worldZ;
            const playerDx = worldX - playerPosition.x;
            const playerDz = worldZ - playerPosition.z;
            const playerDistanceSq = playerDx * playerDx + playerDz * playerDz;
            animal.timer -= step;

            if (playerDistanceSq < 26 * 26) {
                const distance = Math.sqrt(playerDistanceSq) || 1;
                animal.targetX = animal.x + (playerDx / distance) * 13;
                animal.targetZ = animal.z + (playerDz / distance) * 13;
                animal.timer = Math.max(animal.timer, 0.5);
            } else if (animal.timer <= 0) {
                const angle = hash(i + Math.floor(animal.x * 3), Math.floor(animal.z * 3), 3517) * Math.PI * 2;
                const radius = 3 + hash(i, Math.floor(animal.z), 3518) * 8;
                animal.targetX = THREE.MathUtils.clamp(animal.x + Math.cos(angle) * radius, -64, 64);
                animal.targetZ = THREE.MathUtils.clamp(animal.z + Math.sin(angle) * radius, -64, 64);
                animal.timer = 2.5 + hash(i, Math.floor(animal.x), 3519) * 4;
            }

            const dx = animal.targetX - animal.x;
            const dz = animal.targetZ - animal.z;
            const distance = Math.hypot(dx, dz);
            if (distance > 0.25) {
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
                // Both sprites start at the same fixed left edge; only the fill width changes.
                const barLeft = animal.x - 0.54;
                bar.background.position.set(barLeft, animal.y + barHeight, animal.z);
                bar.fill.position.set(barLeft, animal.y + barHeight, animal.z);
                bar.fill.scale.x = 1.08 * healthRatio;
                bar.fill.material.color.setHex(
                    healthRatio > 0.6 ? 0x39d66f : healthRatio > 0.3 ? 0xf0c341 : 0xe64b4b
                );
            }
            dummy.position.set(animal.x, animal.y, animal.z);
            dummy.rotation.set(0, animal.yaw, 0);
            dummy.scale.setScalar(animal.scale);
            dummy.updateMatrix();
            herd.mesh.setMatrixAt(i, dummy.matrix);
        }
        herd.mesh.instanceMatrix.needsUpdate = true;
    }
}
