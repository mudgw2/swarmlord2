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
    minZoom: 0.55,
    maxZoom: 2.0,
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
   TERRAIN
   ========================================================= */

function terrainHeight(x, z) {
    return (
        Math.sin(x * 0.045) * 0.22 +
        Math.cos(z * 0.052) * 0.18 +
        Math.sin((x + z) * 0.025) * 0.15
    );
}

const groundGeometry = new THREE.PlaneGeometry(
    CONFIG.worldSize,
    CONFIG.worldSize,
    72,
    72
);

groundGeometry.rotateX(-Math.PI / 2);

const positions = groundGeometry.attributes.position;

for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    const z = positions.getZ(i);
    positions.setY(i, terrainHeight(x, z));
}

groundGeometry.computeVertexNormals();

const groundMaterial = new THREE.MeshStandardMaterial({
    color: 0x59604b,
    roughness: 1,
    metalness: 0
});

const ground = new THREE.Mesh(groundGeometry, groundMaterial);
ground.receiveShadow = true;
scene.add(ground);

/* =========================================================
   PATH
   ========================================================= */

const pathGeometry = new THREE.PlaneGeometry(8, CONFIG.worldSize);
pathGeometry.rotateX(-Math.PI / 2);

const pathPositions = pathGeometry.attributes.position;

for (let i = 0; i < pathPositions.count; i++) {
    const x = pathPositions.getX(i);
    const z = pathPositions.getZ(i);
    pathPositions.setY(i, terrainHeight(x, z) + 0.025);
}

pathGeometry.computeVertexNormals();

const path = new THREE.Mesh(
    pathGeometry,
    new THREE.MeshStandardMaterial({
        color: 0x77705d,
        roughness: 1
    })
);

path.position.x = 0;
path.receiveShadow = true;
scene.add(path);

/* =========================================================
   ENVIRONMENT OBJECTS
   ========================================================= */

const treeGeometry = new THREE.ConeGeometry(1.1, 4.2, 5);
treeGeometry.translate(0, 2.1, 0);

const treeMaterial = new THREE.MeshStandardMaterial({
    color: 0x294532,
    roughness: 1
});

const treeCount = 220;
const trees = new THREE.InstancedMesh(
    treeGeometry,
    treeMaterial,
    treeCount
);

const treeTrunkGeometry = new THREE.CylinderGeometry(0.18, 0.25, 1.2, 5);
treeTrunkGeometry.translate(0, 0.6, 0);

const trunkMaterial = new THREE.MeshStandardMaterial({
    color: 0x51402e,
    roughness: 1
});

const trunks = new THREE.InstancedMesh(
    treeTrunkGeometry,
    trunkMaterial,
    treeCount
);

const dummy = new THREE.Object3D();

let placedTrees = 0;

for (let i = 0; i < treeCount * 3 && placedTrees < treeCount; i++) {
    const x = (Math.random() - 0.5) * 130;
    const z = (Math.random() - 0.5) * 130;

    if (Math.abs(x) < 9 && Math.abs(z) < 12) continue;

    const y = terrainHeight(x, z);

    dummy.position.set(x, y, z);
    dummy.rotation.y = Math.random() * Math.PI * 2;
    dummy.scale.setScalar(0.7 + Math.random() * 0.7);
    dummy.updateMatrix();

    trees.setMatrixAt(placedTrees, dummy.matrix);

    dummy.position.set(x, y, z);
    dummy.scale.setScalar(0.8 + Math.random() * 0.4);
    dummy.updateMatrix();

    trunks.setMatrixAt(placedTrees, dummy.matrix);

    placedTrees++;
}

trees.count = placedTrees;
trunks.count = placedTrees;

trees.castShadow = true;
trunks.castShadow = true;

scene.add(trees);
scene.add(trunks);

/* =========================================================
   ROCKS
   ========================================================= */

const rockGeometry = new THREE.DodecahedronGeometry(0.8, 0);
const rockMaterial = new THREE.MeshStandardMaterial({
    color: 0x68665e,
    roughness: 1
});

const rocks = new THREE.InstancedMesh(
    rockGeometry,
    rockMaterial,
    100
);

for (let i = 0; i < 100; i++) {
    const x = (Math.random() - 0.5) * 130;
    const z = (Math.random() - 0.5) * 130;

    dummy.position.set(x, terrainHeight(x, z) + 0.25, z);
    dummy.rotation.set(
        Math.random(),
        Math.random() * Math.PI,
        Math.random()
    );

    const scale = 0.35 + Math.random() * 0.8;
    dummy.scale.set(scale, scale * 0.7, scale);
    dummy.updateMatrix();

    rocks.setMatrixAt(i, dummy.matrix);
}

rocks.castShadow = true;
rocks.receiveShadow = true;
scene.add(rocks);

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

        const limit = CONFIG.worldSize / 2 - 5;

        player.position.x = THREE.MathUtils.clamp(
            player.position.x,
            -limit,
            limit
        );

        player.position.z = THREE.MathUtils.clamp(
            player.position.z,
            -limit,
            limit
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
    CONFIG.cameraZoom += event.deltaY * -0.001;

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
