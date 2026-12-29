import * as THREE from "../assets/vendor/three/0.170.0/build/three.module.js";

"use strict";

/* =========================================================
   SWARMLORD II
   Main game client
   ========================================================= */

const CONFIG = {
    worldSize: 144,
    cellSize: 2,
    playerSpeed: 9,
    cameraZoom: 1,
    minZoom: 0.12,
    maxZoom: 2.5,
    maxMinions: 5000,
    initialMinions: 100
};

const canvas = document.createElement("canvas");
canvas.id = "game-canvas";

const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: "high-performance"
});

renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;

const gameViewport = document.getElementById("game-viewport");

if (!gameViewport) {
    throw new Error("SwarmLord II: #game-viewport was not found.");
}

gameViewport.appendChild(canvas);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x171b20);
scene.fog = new THREE.Fog(0x171b20, 65, 175);

const camera = new THREE.OrthographicCamera(
    -30, 30, 30, -30, 0.1, 400
);

const cameraOffset = new THREE.Vector3(34, 38, 34);
const cameraTarget = new THREE.Vector3();
const cameraForward = new THREE.Vector3();
const cameraRight = new THREE.Vector3();
const worldUp = new THREE.Vector3(0, 1, 0);

camera.position.copy(cameraOffset);
camera.lookAt(0, 0, 0);
camera.updateMatrixWorld(true);

const clock = new THREE.Clock();

let elapsedTime = 0;
let currentMinionCount = 0;
let frameCounter = 0;
let fpsTimer = 0;
let displayedFPS = 0;

/* =========================================================
   LIGHTING
   ========================================================= */

scene.add(new THREE.HemisphereLight(0xb9c7d8, 0x343027, 2.0));

const sunlight = new THREE.DirectionalLight(0xffe2b0, 2.2);
sunlight.position.set(-35, 65, 25);
sunlight.castShadow = true;
sunlight.shadow.mapSize.set(2048, 2048);
sunlight.shadow.camera.left = -90;
sunlight.shadow.camera.right = 90;
sunlight.shadow.camera.top = 90;
sunlight.shadow.camera.bottom = -90;
scene.add(sunlight);

/* =========================================================
   PROCEDURAL CHUNK WORLD
   ========================================================= */

const WORLD = {
    chunkSize: 64,
    subdivisions: 32,
    loadRadius: 4,
    unloadRadius: 5,
    seed: 824731,
    chunks: new Map(),
    lastChunkX: null,
    lastChunkZ: null
};

const worldGroundMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 1,
    metalness: 0
});

const worldTreeGeometry = new THREE.ConeGeometry(1.05, 3.8, 5);
worldTreeGeometry.translate(0, 1.9, 0);

const worldTreeMaterial = new THREE.MeshStandardMaterial({
    color: 0x294532,
    roughness: 1
});

const worldTrunkGeometry = new THREE.CylinderGeometry(
    0.16, 0.23, 1.1, 5
);
worldTrunkGeometry.translate(0, 0.55, 0);

const worldTrunkMaterial = new THREE.MeshStandardMaterial({
    color: 0x51402e,
    roughness: 1
});

const worldRockGeometry = new THREE.DodecahedronGeometry(0.8, 0);

const worldRockMaterial = new THREE.MeshStandardMaterial({
    color: 0x68665e,
    roughness: 1
});

function worldHash(x, z, seed = WORLD.seed) {
    let h = Math.imul(x | 0, 374761393);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= Math.imul(z | 0, 668265263);
    h ^= seed;
    h = Math.imul(h ^ (h >>> 16), 2246822519);
    h ^= h >>> 13;
    return (h >>> 0) / 4294967295;
}

function smoothNoise(t) {
    return t * t * (3 - 2 * t);
}

function valueNoise(x, z, scale) {
    const gx = x / scale;
    const gz = z / scale;

    const x0 = Math.floor(gx);
    const z0 = Math.floor(gz);

    const tx = smoothNoise(gx - x0);
    const tz = smoothNoise(gz - z0);

    const a = worldHash(x0, z0);
    const b = worldHash(x0 + 1, z0);
    const c = worldHash(x0, z0 + 1);
    const d = worldHash(x0 + 1, z0 + 1);

    const top = THREE.MathUtils.lerp(a, b, tx);
    const bottom = THREE.MathUtils.lerp(c, d, tx);

    return THREE.MathUtils.lerp(top, bottom, tz);
}

function terrainHeight(x, z) {
    const broad = (valueNoise(x, z, 110) - 0.5) * 2;
    const medium = (valueNoise(x + 300, z - 200, 48) - 0.5) * 2;
    const fine = (valueNoise(x - 500, z + 400, 22) - 0.5) * 2;

    return broad * 1.45 + medium * 0.55 + fine * 0.16;
}

function getBiome(x, z) {
    const temperature = valueNoise(x + 1700, z - 900, 260);
    const moisture = valueNoise(x - 1200, z + 2100, 210);
    const elevation = terrainHeight(x, z);

    if (elevation > 1.25 && temperature < 0.58) return "highlands";
    if (moisture > 0.76) return "marsh";
    if (moisture > 0.57 && temperature > 0.35) return "forest";
    if (moisture < 0.34) return "meadow";
    return "grassland";
}

function getBiomeColor(x, z) {
    const temperature = valueNoise(x + 1700, z - 900, 260);
    const moisture = valueNoise(x - 1200, z + 2100, 210);
    const elevation = terrainHeight(x, z);

    const grassland = new THREE.Color(0x687c4c);
    const meadow = new THREE.Color(0x91a65d);
    const forest = new THREE.Color(0x405d3b);
    const marsh = new THREE.Color(0x526b57);
    const highlands = new THREE.Color(0x77776c);

    let color;

    if (elevation > 1.25 && temperature < 0.58) {
        color = highlands;
    } else if (moisture > 0.76) {
        color = marsh;
    } else if (moisture > 0.57 && temperature > 0.35) {
        color = forest;
    } else if (moisture < 0.34) {
        color = meadow;
    } else {
        color = grassland;
    }

    // Subtle local variation prevents large uniform color patches.
    const variation = (valueNoise(x + 4000, z - 3000, 13) - 0.5) * 0.10;
    return color.clone().multiplyScalar(1 + variation);
}

function chunkKey(cx, cz) {
    return `${cx},${cz}`;
}

function createWorldChunk(cx, cz) {
    const size = WORLD.chunkSize;
    const half = size / 2;
    const divisions = WORLD.subdivisions;

    const group = new THREE.Group();
    group.position.set(cx * size, 0, cz * size);

    const geometry = new THREE.PlaneGeometry(
        size,
        size,
        divisions,
        divisions
    );

    geometry.rotateX(-Math.PI / 2);

    const positions = geometry.attributes.position;
    const colors = [];

    for (let i = 0; i < positions.count; i++) {
        const x = positions.getX(i);
        const z = positions.getZ(i);
        const worldX = cx * size + x;
        const worldZ = cz * size + z;

        positions.setY(
            i,
            terrainHeight(worldX, worldZ)
        );

        const color = getBiomeColor(worldX, worldZ);
        colors.push(color.r, color.g, color.b);
    }

    geometry.setAttribute(
        "color",
        new THREE.Float32BufferAttribute(colors, 3)
    );

    geometry.computeVertexNormals();

    const groundMesh = new THREE.Mesh(
        geometry,
        worldGroundMaterial
    );

    groundMesh.receiveShadow = true;
    group.add(groundMesh);

    const biome = getBiome(cx * size, cz * size);
    const treeCount = biome === "forest" ? 30 :
                      biome === "marsh" ? 9 :
                      biome === "highlands" ? 5 :
                      biome === "meadow" ? 7 : 12;

    const trees = new THREE.InstancedMesh(
        worldTreeGeometry,
        worldTreeMaterial,
        treeCount
    );

    const trunks = new THREE.InstancedMesh(
        worldTrunkGeometry,
        worldTrunkMaterial,
        treeCount
    );

    const rocks = new THREE.InstancedMesh(
        worldRockGeometry,
        worldRockMaterial,
        8
    );

    const object = new THREE.Object3D();

    let placedTrees = 0;

    for (let i = 0; i < treeCount * 12 && placedTrees < treeCount; i++) {
        const rx = worldHash(cx * 1000 + i, cz * 1000 + 11);
        const rz = worldHash(cx * 1000 + i + 91, cz * 1000 + 37);

        const x = -half + 3 + rx * (size - 6);
        const z = -half + 3 + rz * (size - 6);

        const wx = cx * size + x;
        const wz = cz * size + z;

        // Preserve an open starting area around the origin.
        if (Math.hypot(wx, wz) < 14) continue;

        const localBiome = getBiome(wx, wz);
        if (localBiome === "marsh" && worldHash(i, cx + cz) > 0.35) continue;
        if (localBiome === "highlands" && worldHash(i + 19, cz) > 0.20) continue;

        const y = terrainHeight(wx, wz);
        const scale = 0.65 + worldHash(i, cx + cz * 100) * 0.55;

        object.position.set(x, y, z);
        object.rotation.set(0, worldHash(i + 13, cz) * Math.PI * 2, 0);
        object.scale.setScalar(scale);
        object.updateMatrix();

        trees.setMatrixAt(placedTrees, object.matrix);

        object.position.set(x, y, z);
        object.scale.setScalar(scale);
        object.updateMatrix();

        trunks.setMatrixAt(placedTrees, object.matrix);

        placedTrees++;
    }

    trees.count = placedTrees;
    trunks.count = placedTrees;

    trees.castShadow = true;
    trunks.castShadow = true;

    group.add(trees);
    group.add(trunks);

    for (let i = 0; i < 8; i++) {
        const rx = worldHash(cx * 100 + i + 501, cz * 100 + 71);
        const rz = worldHash(cx * 100 + i + 821, cz * 100 + 19);

        const x = -half + 3 + rx * (size - 6);
        const z = -half + 3 + rz * (size - 6);

        const wx = cx * size + x;
        const wz = cz * size + z;

        object.position.set(
            x,
            terrainHeight(wx, wz) + 0.25,
            z
        );

        object.rotation.set(
            rx * 2,
            rz * Math.PI * 2,
            rx
        );

        const scale = 0.35 + worldHash(i + 200, cx + cz) * 0.65;

        object.scale.set(scale, scale * 0.7, scale);
        object.updateMatrix();

        rocks.setMatrixAt(i, object.matrix);
    }

    rocks.castShadow = true;
    rocks.receiveShadow = true;

    group.add(rocks);

    scene.add(group);

    return {
        group,
        geometry,
        trees,
        trunks,
        rocks
    };
}

function disposeWorldChunk(chunk) {
    scene.remove(chunk.group);

    chunk.geometry.dispose();

    chunk.trees.dispose();
    chunk.trunks.dispose();
    chunk.rocks.dispose();
}

function updateWorld() {
    const size = WORLD.chunkSize;

    const playerChunkX = Math.floor(
        (player.position.x + size / 2) / size
    );

    const playerChunkZ = Math.floor(
        (player.position.z + size / 2) / size
    );

    if (
        playerChunkX === WORLD.lastChunkX &&
        playerChunkZ === WORLD.lastChunkZ
    ) {
        return;
    }

    WORLD.lastChunkX = playerChunkX;
    WORLD.lastChunkZ = playerChunkZ;

    // Generate missing chunks around the player.
    for (let dz = -WORLD.loadRadius; dz <= WORLD.loadRadius; dz++) {
        for (let dx = -WORLD.loadRadius; dx <= WORLD.loadRadius; dx++) {
            const cx = playerChunkX + dx;
            const cz = playerChunkZ + dz;
            const key = chunkKey(cx, cz);

            if (!WORLD.chunks.has(key)) {
                WORLD.chunks.set(
                    key,
                    createWorldChunk(cx, cz)
                );
            }
        }
    }

    // Unload distant chunks.
    for (const [key, chunk] of WORLD.chunks) {
        const [cx, cz] = key.split(",").map(Number);

        const distance = Math.max(
            Math.abs(cx - playerChunkX),
            Math.abs(cz - playerChunkZ)
        );

        if (distance > WORLD.unloadRadius) {
            disposeWorldChunk(chunk);
            WORLD.chunks.delete(key);
        }
    }
}

/* =========================================================
   PLAYER CHARACTER
   ========================================================= */

const player = new THREE.Group();
scene.add(player);

const robeMaterial = new THREE.MeshStandardMaterial({
    color: 0x292d38,
    roughness: 0.9
});

const robe = new THREE.Mesh(
    new THREE.CylinderGeometry(0.48, 0.72, 1.5, 7),
    robeMaterial
);

robe.position.y = 0.95;
robe.castShadow = true;
player.add(robe);

const hoodMaterial = new THREE.MeshStandardMaterial({
    color: 0x171a21,
    roughness: 0.9
});

const hood = new THREE.Mesh(
    new THREE.SphereGeometry(0.43, 8, 7),
    hoodMaterial
);

hood.position.set(0, 1.95, 0.08);
hood.scale.set(0.85, 1.05, 0.85);
hood.castShadow = true;
player.add(hood);

const face = new THREE.Mesh(
    new THREE.SphereGeometry(0.19, 7, 6),
    new THREE.MeshStandardMaterial({ color: 0xb7a18b })
);

face.position.set(0, 1.91, 0.34);
player.add(face);

const feetMaterial = new THREE.MeshStandardMaterial({
    color: 0x171717
});

for (const side of [-1, 1]) {
    const foot = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, 0.2, 0.5),
        feetMaterial
    );

    foot.position.set(side * 0.23, 0.12, 0.15);
    player.add(foot);
}

player.position.set(0, terrainHeight(0, 0), 0);

/* =========================================================
   MINION ARMY
   ========================================================= */

const minionGeometry = new THREE.CapsuleGeometry(0.24, 0.55, 3, 5);

const minionMaterial = new THREE.MeshStandardMaterial({
    color: 0x858b91,
    roughness: 0.95
});

const minions = new THREE.InstancedMesh(
    minionGeometry,
    minionMaterial,
    CONFIG.maxMinions
);

minions.castShadow = false;
minions.receiveShadow = false;
minions.frustumCulled = false;

scene.add(minions);

const minionPositions = [];

for (let i = 0; i < CONFIG.maxMinions; i++) {
    minionPositions.push({
        angle: i * 2.399963229728653,
        radius: 3 + Math.sqrt(i) * 0.75,
        phase: Math.random() * Math.PI * 2
    });
}

function setMinionCount(count) {
    currentMinionCount = THREE.MathUtils.clamp(
        Math.floor(count),
        0,
        CONFIG.maxMinions
    );

    minions.count = currentMinionCount;

    const label = document.getElementById("minion-count");

    if (label) {
        label.textContent = currentMinionCount.toLocaleString();
    }

    updateMinionMatrices();
}

function updateMinionMatrices() {
    const matrixObject = new THREE.Object3D();

    for (let i = 0; i < currentMinionCount; i++) {
        const data = minionPositions[i];

        const angle = data.angle + elapsedTime * 0.035;
        const radius = data.radius;

        const x = player.position.x + Math.cos(angle) * radius;
        const z = player.position.z + Math.sin(angle) * radius;

        const bob = Math.sin(elapsedTime * 2 + data.phase) * 0.035;

        matrixObject.position.set(
            x,
            terrainHeight(x, z) + 0.48 + bob,
            z
        );

        matrixObject.rotation.set(
            0,
            -angle + Math.PI / 2,
            0
        );

        matrixObject.scale.setScalar(0.85);
        matrixObject.updateMatrix();

        minions.setMatrixAt(i, matrixObject.matrix);
    }

    minions.instanceMatrix.needsUpdate = true;
}

/* =========================================================
   KEYBOARD INPUT
   ========================================================= */

const keys = new Set();

const movementKeys = new Set([
    "w", "a", "s", "d",
    "arrowup", "arrowdown",
    "arrowleft", "arrowright"
]);

window.addEventListener("keydown", event => {
    const key = event.key.toLowerCase();

    if (movementKeys.has(key)) {
        event.preventDefault();
        keys.add(key);
    }
});

window.addEventListener("keyup", event => {
    keys.delete(event.key.toLowerCase());
});

window.addEventListener("blur", () => {
    keys.clear();
});

/* =========================================================
   CAMERA-RELATIVE MOVEMENT
   ========================================================= */

const moveVector = new THREE.Vector3();

function updateMovement(delta) {
    let forward = 0;
    let sideways = 0;

    if (keys.has("w") || keys.has("arrowup")) forward += 1;
    if (keys.has("s") || keys.has("arrowdown")) forward -= 1;
    if (keys.has("d") || keys.has("arrowright")) sideways += 1;
    if (keys.has("a") || keys.has("arrowleft")) sideways -= 1;

    if (forward === 0 && sideways === 0) return;

    // Derive horizontal forward from the actual camera direction.
    camera.getWorldDirection(cameraForward);
    cameraForward.y = 0;
    cameraForward.normalize();

    // Screen-right is perpendicular to camera-forward on the ground.
    cameraRight.crossVectors(cameraForward, worldUp).normalize();

    moveVector.set(0, 0, 0);
    moveVector.addScaledVector(cameraForward, forward);
    moveVector.addScaledVector(cameraRight, sideways);

    // Normalize to prevent diagonal movement being faster.
    if (moveVector.lengthSq() > 0) {
        moveVector.normalize();

        player.position.addScaledVector(
            moveVector,
            CONFIG.playerSpeed * delta
        );


        player.rotation.y = Math.atan2(
            moveVector.x,
            moveVector.z
        );
    }

    player.position.y = terrainHeight(
        player.position.x,
        player.position.z
    );
}

/* =========================================================
   CAMERA FOLLOW
   ========================================================= */

function updateCamera() {
    cameraTarget.set(
        player.position.x,
        player.position.y,
        player.position.z
    );

    camera.position.copy(cameraTarget).add(cameraOffset);
    camera.lookAt(cameraTarget);
    camera.updateMatrixWorld(true);
}

/* =========================================================
   ZOOM
   ========================================================= */

window.addEventListener("wheel", event => {
    CONFIG.cameraZoom += event.deltaY * -0.0015;

    CONFIG.cameraZoom = THREE.MathUtils.clamp(
        CONFIG.cameraZoom,
        CONFIG.minZoom,
        CONFIG.maxZoom
    );

    camera.zoom = 1 / CONFIG.cameraZoom;
    camera.updateProjectionMatrix();
}, { passive: true });

/* =========================================================
   PERFORMANCE TEST CONTROLS
   ========================================================= */

document.querySelectorAll("[data-minions]").forEach(button => {
    button.addEventListener("click", () => {
        setMinionCount(Number(button.dataset.minions));
    });
});

const clearButton = document.getElementById("clear-minions");

if (clearButton) {
    clearButton.addEventListener("click", () => {
        setMinionCount(0);
    });
}

/* =========================================================
   HUD
   ========================================================= */

function updateHUD(delta) {
    frameCounter++;
    fpsTimer += delta;

    if (fpsTimer >= 0.5) {
        displayedFPS = Math.round(frameCounter / fpsTimer);
        frameCounter = 0;
        fpsTimer = 0;
    }

    const fpsLabel = document.getElementById("fps");

    if (fpsLabel) {
        fpsLabel.textContent = displayedFPS;
    }

    const commanderLabel = document.getElementById("commander-level");

    if (commanderLabel) {
        commanderLabel.textContent = "1";
    }

    const minionLabel = document.getElementById("minion-count");

    if (minionLabel) {
        minionLabel.textContent = currentMinionCount.toLocaleString();
    }
}

/* =========================================================
   RESIZE
   ========================================================= */

function resize() {
    const width = gameViewport.clientWidth;
    const height = gameViewport.clientHeight;

    if (!width || !height) return;

    const aspect = width / height;

    const viewSize = 30;

    camera.left = -viewSize * aspect;
    camera.right = viewSize * aspect;
    camera.top = viewSize;
    camera.bottom = -viewSize;

    camera.updateProjectionMatrix();

    renderer.setSize(width, height);
}

window.addEventListener("resize", resize);
resize();

/* =========================================================
   MAIN LOOP
   ========================================================= */

function animate() {
    requestAnimationFrame(animate);

    const delta = Math.min(clock.getDelta(), 0.05);

    elapsedTime += delta;

    updateMovement(delta);
    updateWorld();
    updateCamera();
    updateMinionMatrices();
    updateHUD(delta);

    renderer.render(scene, camera);
}

/* =========================================================
   INITIALIZATION
   ========================================================= */

setMinionCount(CONFIG.initialMinions);
updateCamera();

const loadingElement = document.getElementById("loading-message");

if (loadingElement) {
    loadingElement.classList.add("hidden");
}

animate();

console.info("SwarmLord II initialized.");
console.info("WASD movement: camera-relative.");
console.info("Maximum supported minions:", CONFIG.maxMinions);
