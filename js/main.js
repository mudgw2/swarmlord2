import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MinionRoster, DEFAULT_SWARM, PERSONALITY_TRAITS } from "./minion-system.js";
import { createRenderPipeline } from "./render-pipeline.js";
import { createWorldEnvironment } from "./world-environment.js";
import { initializeSimulationLibraries } from "./simulation-libraries.js";
import { initializeWildlifeCatalog, createWildlifeChunk, updateWildlifeChunk, disposeWildlifeChunk, spawnWildlifeTestAnimal } from "./wildlife-system.js";
import { createChunkDataCache } from "./chunk-cache.js";
import { generateTerrainChunk } from "./chunk-generation.js";
import { createProceduralMinionGeometry } from "./minion-geometry.js";
import { mountMinionPreview } from "./minion-preview.js";
import { loadNatureModels } from "./nature-assets.js";
import { createKeyboardManager } from "./input/KeyboardManager.js";
import { createCameraRelativeMovement } from "./systems/PlayerMovement.js";
import { createAudioManager } from "./audio/AudioManager.js";
import { createSoundLibrary } from "./audio/SoundLibrary.js";

"use strict";

const gameAudio = createAudioManager();
window.gameAudio = gameAudio;
const gameSounds = createSoundLibrary(gameAudio);
window.gameSounds = gameSounds;

const BACKGROUND_MUSIC_KEY = "ancient-requiem";
gameAudio.register(
    BACKGROUND_MUSIC_KEY,
    "/swarmlord2/storage/Ancient%20Requiem%20(320%20kbps).mp3",
    { channel: "music", loop: true, preload: true }
);
let backgroundMusicStarted = false;
let backgroundMusicUnlockPending = false;
function startBackgroundMusic() {
    if (backgroundMusicStarted || backgroundMusicUnlockPending) return;

    // Resume Web Audio synchronously inside the trusted click/key event.
    backgroundMusicUnlockPending = true;
    gameAudio.unlock().then(unlocked => {
        if (!unlocked) throw new Error("Browser audio context did not enter the running state.");
        backgroundMusicStarted = true;
        gameAudio.playMusic(BACKGROUND_MUSIC_KEY, { fadeMs: 1800 });
    }).catch(error => {
        backgroundMusicUnlockPending = false;
        console.warn("Background music is waiting for another user interaction.", error);
    });
}
document.addEventListener("pointerdown", startBackgroundMusic);
document.addEventListener("keydown", startBackgroundMusic);

/* =========================================================
   SWARMLORD II
   Main game client
   ========================================================= */

const DEFAULT_GAME_SETTINGS = {
    maxMinions: 5000,
    initialMinions: 100,
    chunkSize: 128,
    subdivisions: 64,
    loadRadius: 4,
    unloadRadius: 5,
    seed: 824731,
    vegetation: {
        forestCoverage: 65,
        forestDensity: 78,
        groveSize: 65,
        openCopses: 32,
        treeSpacing: 1.6,
        maxTreesPerChunk: 10000
    }
};

async function loadGameSettings() {
    try {
        const response = await fetch(new URL("../config.json", import.meta.url), { cache: "no-store" });
        if (!response.ok) throw new Error("HTTP " + response.status);
        const data = await response.json();
        const game = data?.game || {};
        const world = data?.world || {};
        const integer = (value, fallback, min, max) => {
            const number = Number(value);
            return Number.isFinite(number) ? Math.max(min, Math.min(max, Math.floor(number))) : fallback;
        };
        const maxMinions = integer(game.maxMinions, DEFAULT_GAME_SETTINGS.maxMinions, 1, 50000);
        const loadRadius = integer(world.loadRadius, DEFAULT_GAME_SETTINGS.loadRadius, 1, 32);
        return {
            maxMinions,
            initialMinions: integer(game.initialMinions, DEFAULT_GAME_SETTINGS.initialMinions, 0, maxMinions),
            chunkSize: integer(world.chunkSize, DEFAULT_GAME_SETTINGS.chunkSize, 16, 1024),
            subdivisions: integer(world.subdivisions, DEFAULT_GAME_SETTINGS.subdivisions, 8, 256),
            loadRadius,
            unloadRadius: Math.max(loadRadius, integer(world.unloadRadius, DEFAULT_GAME_SETTINGS.unloadRadius, 1, 64)),
            seed: integer(world.seed, DEFAULT_GAME_SETTINGS.seed, -2147483648, 2147483647),
            vegetation: {
                forestCoverage: integer(world.vegetation?.forestCoverage, DEFAULT_GAME_SETTINGS.vegetation.forestCoverage, 0, 100),
                forestDensity: integer(world.vegetation?.forestDensity, DEFAULT_GAME_SETTINGS.vegetation.forestDensity, 0, 100),
                groveSize: integer(world.vegetation?.groveSize, DEFAULT_GAME_SETTINGS.vegetation.groveSize, 0, 100),
                openCopses: integer(world.vegetation?.openCopses, DEFAULT_GAME_SETTINGS.vegetation.openCopses, 0, 100),
                treeSpacing: (() => {
                    const value = Number(world.vegetation?.treeSpacing);
                    return Number.isFinite(value) ? Math.max(1.4, Math.min(8, value)) : DEFAULT_GAME_SETTINGS.vegetation.treeSpacing;
                })(),
                maxTreesPerChunk: integer(world.vegetation?.maxTreesPerChunk, DEFAULT_GAME_SETTINGS.vegetation.maxTreesPerChunk, 300, 10000)
            }
        };
    } catch (error) {
        console.warn("Game config.json could not be loaded; using built-in defaults.", error);
        return { ...DEFAULT_GAME_SETTINGS };
    }
}

// Load admin-controlled settings before allocating renderers or constructing the world.
const GAME_SETTINGS = await loadGameSettings();
let natureAssets = null;

// Change this when procedural terrain/biome generation rules change. The
// cache scope includes this version, world seed and chunk dimensions.
const WORLD_GENERATOR_VERSION = 19;
// Vegetation controls affect completed chunk snapshots too. Include their
// normalized values in the cache scope so changing World Settings cannot
// silently restore trees generated with the previous settings.
const WORLD_CACHE_VERSION = [
    WORLD_GENERATOR_VERSION,
    ...Object.values(GAME_SETTINGS.vegetation)
].join("-");
const chunkDataCache = await createChunkDataCache({
    seed: GAME_SETTINGS.seed,
    chunkSize: GAME_SETTINGS.chunkSize,
    subdivisions: GAME_SETTINGS.subdivisions,
    generatorVersion: WORLD_CACHE_VERSION
});

const CONFIG = {
    worldSize: 144,
    cellSize: 2,
    playerSpeed: 5.5,
    cameraZoom: 1,
    minZoom: 0.035,
    maxZoom: 1.62,
    maxMinions: GAME_SETTINGS.maxMinions,
    initialMinions: GAME_SETTINGS.initialMinions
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
scene.fog = new THREE.Fog(0x171b20, 220, 900);

const camera = new THREE.OrthographicCamera(
    -30, 30, 30, -30, 0.1, 5000
);

const cameraOffset = new THREE.Vector3(34, 38, 34);
const cameraTarget = new THREE.Vector3();
const cameraForward = new THREE.Vector3();
const cameraRight = new THREE.Vector3();
const worldUp = new THREE.Vector3(0, 1, 0);

camera.position.copy(cameraOffset);
camera.lookAt(0, 0, 0);
camera.updateMatrixWorld(true);

const renderPipeline = createRenderPipeline(renderer, scene, camera);
let simulationLibraries = null;
const clock = new THREE.Clock();

let elapsedTime = 0;
let currentMinionCount = 0;
let frameCounter = 0;
let fpsTimer = 0;
let displayedFPS = 0;
let minionUpdateMs = 0;
let activeCharacter = null;
let minionDefinitions = { types: [] };
let playerClasses = { classes: [] };
let playerRaces = { races: [] };
let minionSimulationFrame = 0;
let nextMinionWaterRippleTime = 0;
let swarmCommand = { mode: "follow", x: 0, z: 0, target: null };

/* =========================================================
   LIGHTING
   ========================================================= */

// Keep ambient fill restrained so directional daylight and cast shadows remain visible.
const ambientFillLight = new THREE.AmbientLight(0xffffff, 0.18);
scene.add(ambientFillLight);

const hemisphereLight = new THREE.HemisphereLight(0xcbd8e8, 0x514a38, 2.0);
scene.add(hemisphereLight);

const sunlight = new THREE.DirectionalLight(0xffe2b0, 2.2);
sunlight.position.set(-35, 65, 25);
sunlight.castShadow = true;
sunlight.shadow.bias = -0.00012;
sunlight.shadow.normalBias = 0.025;
sunlight.shadow.camera.near = 1;
sunlight.shadow.camera.far = 320;
sunlight.shadow.radius = 3;
sunlight.shadow.mapSize.set(2048, 2048);
sunlight.shadow.camera.left = -90;
sunlight.shadow.camera.right = 90;
sunlight.shadow.camera.top = 90;
sunlight.shadow.camera.bottom = -90;
scene.add(sunlight);
scene.add(sunlight.target);

/* =========================================================
   PROCEDURAL CHUNK WORLD
   ========================================================= */

const WORLD = {
    chunkSize: GAME_SETTINGS.chunkSize,
    subdivisions: GAME_SETTINGS.subdivisions,
    loadRadius: GAME_SETTINGS.loadRadius,
    unloadRadius: GAME_SETTINGS.unloadRadius,
    seed: GAME_SETTINGS.seed,
    chunks: new Map(),
    obstacles: new Set(),
    obstacleGrid: new Map(),
    lastChunkX: null,
    lastChunkZ: null,
    lastBoundsKey: null,
    nextChunkBuildAt: 0,
    initialChunksReady: false,
    loadingChunkKeys: new Set(),
    pendingChunkBuilds: [],
    pendingChunkBuildIndex: 0
};

// Procedural repeating ground texture.
// Generated locally so no external texture files are required.
const groundTextureCanvas = document.createElement("canvas");
groundTextureCanvas.width = 256;
groundTextureCanvas.height = 256;

const groundTextureContext = groundTextureCanvas.getContext("2d");
const groundImage = groundTextureContext.createImageData(256, 256);

let groundNoiseSeed = 92741;

function groundRandom() {
    groundNoiseSeed = (groundNoiseSeed * 1664525 + 1013904223) >>> 0;
    return groundNoiseSeed / 4294967296;
}

for (let i = 0; i < groundImage.data.length; i += 4) {
    const noise = Math.floor(groundRandom() * 25) - 12;
    const base = 242 + noise;

    groundImage.data[i] = Math.min(255, base + 2);
    groundImage.data[i + 1] = Math.min(255, base + 5);
    groundImage.data[i + 2] = Math.min(255, base - 2);
    groundImage.data[i + 3] = 255;
}

groundTextureContext.putImageData(groundImage, 0, 0);

// Fine grass blades and scattered soil flecks.
for (let i = 0; i < 1800; i++) {
    const x = groundRandom() * 256;
    const y = groundRandom() * 256;
    const length = 1 + groundRandom() * 3;

    groundTextureContext.strokeStyle =
        groundRandom() > 0.5
            ? "rgba(75,105,55,0.18)"
            : "rgba(125,105,75,0.14)";

    groundTextureContext.lineWidth = 0.5 + groundRandom() * 0.7;
    groundTextureContext.beginPath();
    groundTextureContext.moveTo(x, y);
    groundTextureContext.lineTo(x + length * 0.35, y - length);
    groundTextureContext.stroke();
}

const worldGroundTexture = new THREE.CanvasTexture(groundTextureCanvas);
worldGroundTexture.wrapS = THREE.RepeatWrapping;
worldGroundTexture.wrapT = THREE.RepeatWrapping;
worldGroundTexture.repeat.set(12, 12);
worldGroundTexture.colorSpace = THREE.SRGBColorSpace;
worldGroundTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();

const worldGroundMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: worldGroundTexture,
    bumpMap: worldGroundTexture,
    bumpScale: 0.12,
    vertexColors: true,
    roughness: 1,
    metalness: 0,
    side: THREE.DoubleSide
});



// A shared low-poly canopy keeps tree rendering to one instanced draw call.
// Per-instance proportions and foliage colors create distinct conifer, broadleaf,
// and slender woodland silhouettes without multiplying draw calls.
const worldTreeGeometry = new THREE.ConeGeometry(1.05, 3.8, 7);
worldTreeGeometry.translate(0, 1.9, 0);

const treeWindUniforms = { uWindTime: { value: 0 } };

const worldTreeMaterial = new THREE.MeshStandardMaterial({
    color: 0x294532,
    roughness: 1
});

worldTreeMaterial.onBeforeCompile = shader => {
    shader.uniforms.uWindTime = treeWindUniforms.uWindTime;
    shader.vertexShader = shader.vertexShader.replace(
        "#include <common>",
        "#include <common>\nuniform float uWindTime;"
    );
    shader.vertexShader = shader.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
            float treeHeightFactor = clamp(position.y / 3.8, 0.0, 1.0);
            float crownAspect = length(instanceMatrix[0].xyz) /
                max(length(instanceMatrix[1].xyz), 0.001);
            float crownProfile = 1.0;
            if (crownAspect > 1.2) {
                // Broad-crowned deciduous form: fuller upper canopy.
                crownProfile = 1.0 + 0.62 * smoothstep(0.18, 0.82, treeHeightFactor);
            } else if (crownAspect < 0.75) {
                // Tall narrow form: tighter, more conical crown.
                crownProfile = 0.82 + 0.18 * treeHeightFactor;
            }
            transformed.xz *= crownProfile;
            float treeWorldPhase = instanceMatrix[3].x * 0.071 + instanceMatrix[3].z * 0.053;
            float broadWind = sin(uWindTime * 0.48 + treeWorldPhase * 0.22);
            float gustPulse = smoothstep(0.25, 0.95,
                0.5 + 0.5 * sin(uWindTime * 0.27 + treeWorldPhase * 0.11 - 1.1));
            float fineWind = sin(uWindTime * 1.35 + treeWorldPhase * 1.8);
            float treeSway = broadWind * 0.62 + fineWind * 0.18 + gustPulse * 0.55;
            float canopyBend = treeHeightFactor * treeHeightFactor;
            transformed.x += treeSway * 0.19 * canopyBend;
            transformed.z += (treeSway * 0.075 + broadWind * 0.035) * canopyBend;
        #endif`
    );
};
worldTreeMaterial.customProgramCacheKey = () => "swarmlord-tree-wind-v1";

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

// Two crossed, alpha-tested grass cards replace the old 24-blade 3D tuft.
// The tiny texture is generated once, so no external asset or extra draw call is needed.
const grassTextureCanvas = document.createElement("canvas");
grassTextureCanvas.width = 128;
grassTextureCanvas.height = 128;
const grassTextureContext = grassTextureCanvas.getContext("2d");
{
    const blades = [
        [0.50, 0.98, 0.46, 0.12, "#476b32"],
        [0.35, 0.98, 0.24, 0.36, "#638b3c"],
        [0.66, 0.98, 0.78, 0.30, "#527a35"],
        [0.44, 0.98, 0.39, 0.54, "#789b49"],
        [0.58, 0.98, 0.62, 0.48, "#5e8439"],
        [0.25, 0.98, 0.16, 0.64, "#456a31"],
        [0.75, 0.98, 0.88, 0.58, "#6f9141"]
    ];
    for (const [baseX, baseY, tipX, tipY, color] of blades) {
        const gradient = grassTextureContext.createLinearGradient(0, 128, 0, 12);
        gradient.addColorStop(0, color);
        gradient.addColorStop(1, "#9ab85a");
        grassTextureContext.fillStyle = gradient;
        grassTextureContext.beginPath();
        grassTextureContext.moveTo(baseX * 128 - 5, baseY * 128);
        grassTextureContext.quadraticCurveTo(
            (baseX + tipX) * 64 - 2, (baseY + tipY) * 64,
            tipX * 128, tipY * 128
        );
        grassTextureContext.quadraticCurveTo(
            (baseX + tipX) * 64 + 4, (baseY + tipY) * 64 + 8,
            baseX * 128 + 5, baseY * 128
        );
        grassTextureContext.closePath();
        grassTextureContext.fill();
    }
}
const worldGrassTexture = new THREE.CanvasTexture(grassTextureCanvas);
worldGrassTexture.colorSpace = THREE.SRGBColorSpace;
worldGrassTexture.magFilter = THREE.LinearFilter;
worldGrassTexture.minFilter = THREE.LinearMipmapLinearFilter;
worldGrassTexture.generateMipmaps = true;

const worldGrassGeometry = new THREE.BufferGeometry();
{
    // One upright card on each axis: 8 vertices and 4 triangles total.
    const positions = [
        -0.58, 0, 0,  0.58, 0, 0,  0.58, 1, 0,  -0.58, 1, 0,
        0, 0, -0.58,  0, 0, 0.58,  0, 1, 0.58,  0, 1, -0.58
    ];
    const uvs = [
        0, 1,  1, 1,  1, 0,  0, 0,
        0, 1,  1, 1,  1, 0,  0, 0
    ];
    worldGrassGeometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    worldGrassGeometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    worldGrassGeometry.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
    worldGrassGeometry.computeVertexNormals();
}
const worldGrassMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: worldGrassTexture,
    alphaTest: 0.38,
    transparent: false,
    roughness: 1,
    metalness: 0,
    vertexColors: false,
    side: THREE.DoubleSide
});
worldGrassMaterial.onBeforeCompile = shader => {
    shader.uniforms.uWindTime = treeWindUniforms.uWindTime;
    shader.vertexShader = shader.vertexShader.replace(
        "#include <common>",
        "#include <common>\nuniform float uWindTime;"
    );
    shader.vertexShader = shader.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
            float grassHeight = clamp(position.y, 0.0, 1.0);
            float grassPhase = instanceMatrix[3].x * 0.13 + instanceMatrix[3].z * 0.11;
            float grassSway = sin(uWindTime * 0.72 + grassPhase) * 0.055
                            + sin(uWindTime * 0.31 + grassPhase * 0.47) * 0.035;
            transformed.x += grassSway * grassHeight;
            transformed.z += grassSway * 0.42 * grassHeight;
        #endif`
    );
};
worldGrassMaterial.customProgramCacheKey = () => "swarmlord-grass-wind-v2";

const worldWaterMaterial = new THREE.MeshStandardMaterial({
    color: 0x31596d,
    roughness: 0.30,
    metalness: 0,
    transparent: false,
    opacity: 1,
    depthWrite: true,
    side: THREE.DoubleSide
});

// The river and pond use one shared water material and surface shader.
const worldRiverMaterial = worldWaterMaterial;

const worldOutcropMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 1,
    metalness: 0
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

function baseTerrainHeight(x, z) {
    // Build geography at several distinct scales. Continental elevation sets
    // the broad landmass, regional noise creates plateaus and basins, and
    // warped ridged noise produces connected mountain chains rather than dots.
    const continental = (valueNoise(x + 1800, z - 1200, 980) - 0.5) * 2;
    const regional = (valueNoise(x - 900, z + 2400, 470) - 0.5) * 2;
    const rolling = (valueNoise(x + 1350, z - 760, 205) - 0.5) * 2;

    const warpX = (valueNoise(x + 3100, z - 2700, 620) - 0.5) * 210;
    const warpZ = (valueNoise(x - 2900, z + 3300, 620) - 0.5) * 210;
    const mountainRegion = THREE.MathUtils.smoothstep(
        valueNoise(x + 700, z - 1900, 1050), 0.48, 0.76
    );
    const ridgeField = valueNoise(x + warpX - 850, z + warpZ + 620, 285);
    const ridgeShape = 1 - Math.abs(ridgeField * 2 - 1);
    const sharpRidges = Math.pow(Math.max(0, ridgeShape), 1.65);
    const mountainRelief = mountainRegion * (sharpRidges * 76 - 10);

    // Add overlapping ridged detail so slopes break into visible spurs,
    // gullies and smaller rock faces instead of reading as smooth noise hills.
    const secondaryRidgeField = valueNoise(x + warpX * 0.42 + 1700, z + warpZ * 0.42 - 2300, 118);
    const secondaryRidges = 1 - Math.abs(secondaryRidgeField * 2 - 1);
    const ridgeSpurs = mountainRegion * Math.pow(Math.max(0, secondaryRidges), 1.35) * 13;
    const foothills = (valueNoise(x - 500, z + 400, 92) - 0.5) * 2;
    const brokenSlope = (valueNoise(x + 730, z - 1900, 57) - 0.5) * 2;
    const surfaceDetail = (valueNoise(x + 2200, z - 1100, 22) - 0.5) * 2;
    const erosion = (valueNoise(x - 4100, z + 3700, 38) - 0.5) * 2;

    return continental * 31
        + regional * 20
        + rolling * 12
        + mountainRelief
        + ridgeSpurs
        + foothills * 5.5
        + brokenSlope * 3.2
        + surfaceDetail * 2.2
        + erosion * 1.6;
}

// The temporary test pond is a true radial bowl. The water surface is
// level, while the ground rises continuously from the deep center to the
// shoreline, then blends back into the natural terrain.
const WATER_BASIN_X = 0;
const WATER_BASIN_Z = 45;
const WATER_BASIN_RADIUS = 8.8;
const WATER_BASIN_RIM_RADIUS = 16;
const WATER_BASIN_DEPTH = 3.6;
const WATER_BASIN_LEVEL = baseTerrainHeight(WATER_BASIN_X, WATER_BASIN_Z) - 0.6;
const WATER_BASIN_FLOOR = WATER_BASIN_LEVEL - WATER_BASIN_DEPTH;

// A persistent, meandering river corridor. Its broad bends are driven by
// low-frequency world noise, so the channel remains continuous across chunks.
function riverCenterX(z) {
    const broad = (valueNoise(9300, z + 1700, 520) -
                   valueNoise(9300, 1700, 520)) * 105;
    const meander = (valueNoise(-6400, z - 2300, 210) -
                     valueNoise(-6400, -2300, 210)) * 65;
    // Several incommensurate bends prevent the channel reading as a line.
    return 24 + broad + meander +
        Math.sin(z / 118) * 24 +
        Math.sin(z / 267 + 1.1) * 51 +
        Math.sin(z / 590 - 0.7) * 78;
}

function riverDistanceAt(x, z) {
    return Math.abs(x - riverCenterX(z));
}

function waterSurfaceAt(x, z) {
    // The pond test runs for every minion ground sample. A squared-distance
    // comparison avoids a square root for the overwhelmingly common case.
    const pondDX = x - WATER_BASIN_X;
    const pondDZ = z - WATER_BASIN_Z;
    if (pondDX * pondDX + pondDZ * pondDZ <= 77.44) return WATER_BASIN_LEVEL;
    if (riverDistanceAt(x, z) <= 4.9) {
        return baseTerrainHeight(riverCenterX(z), z) - 1.05;
    }
    return null;
}

function computeTerrainHeight(x, z) {
    const naturalHeight = baseTerrainHeight(x, z);
    const pondDistance = Math.hypot(x - WATER_BASIN_X, z - WATER_BASIN_Z);
    let height = naturalHeight;

    if (pondDistance <= WATER_BASIN_RADIUS) {
        const radial = pondDistance / WATER_BASIN_RADIUS;
        height = WATER_BASIN_LEVEL - WATER_BASIN_DEPTH * (1 - radial * radial);
    } else if (pondDistance < WATER_BASIN_RIM_RADIUS) {
        const blend = THREE.MathUtils.smoothstep(
            pondDistance, WATER_BASIN_RADIUS, WATER_BASIN_RIM_RADIUS
        );
        height = THREE.MathUtils.lerp(WATER_BASIN_LEVEL, naturalHeight, blend);
    }

    // Carve a shallow, smoothly banked river valley into the shared terrain
    // function, so ground, vegetation and objects all respect the channel.
    if (pondDistance > WATER_BASIN_RIM_RADIUS + 3) {
        const distance = riverDistanceAt(x, z);
        const channel = 1 - THREE.MathUtils.smoothstep(distance, 0, 8.0);
        const floodplain = 1 - THREE.MathUtils.smoothstep(distance, 8.0, 27.0);
        height -= channel * 2.8;
        // A subtle broad valley shoulder blends the river into the surrounding
        // terrain instead of leaving a narrow trench with an abrupt green edge.
        height -= floodplain * 0.38;
    }
    return height;
}

function terrainHeight(x, z) {
    return chunkDataCache.sampleHeight(x, z, computeTerrainHeight);
}

function computeBiomeClimate(x, z) {
    const temperature =
        valueNoise(x + 1700, z - 900, 460) * 0.72 +
        valueNoise(x - 2300, z + 1400, 190) * 0.28;
    const backgroundMoisture =
        valueNoise(x - 1200, z + 2100, 390) * 0.74 +
        valueNoise(x + 2800, z - 1600, 165) * 0.26;
    // Riparian soils stay greener than the surrounding uplands, fading
    // gradually into the broader floodplain rather than forming a hard stripe.
    const riverMoisture = Math.exp(-riverDistanceAt(x, z) / 22) * 0.22;
    const moisture = Math.min(1, backgroundMoisture + riverMoisture);
    return { temperature, moisture, elevation: terrainHeight(x, z) };
}

function computeBiome(x, z) {
    const { temperature, moisture, elevation } = biomeClimate(x, z);

    // Climate regions are broad and connected; local noise only softens
    // their borders rather than changing biome every few dozen metres.
    if (elevation > 18 && temperature < 0.68) return "highlands";
    if (moisture > 0.79 && elevation < 8) return "marsh";
    if (moisture > 0.57 && temperature > 0.34) return "forest";
    if (moisture < 0.32) return "meadow";
    return "grassland";
}

function computeBiomeColor(x, z) {
    const { temperature, moisture, elevation } = biomeClimate(x, z);

    const grassland = new THREE.Color(0x687c4c);
    const meadow = new THREE.Color(0x91a65d);
    const forest = new THREE.Color(0x405d3b);
    const marsh = new THREE.Color(0x526b57);
    const highlands = new THREE.Color(0x77776c);

    let color;
    if (elevation > 18 && temperature < 0.68) {
        color = highlands;
    } else if (moisture > 0.79 && elevation < 8) {
        color = marsh;
    } else if (moisture > 0.57 && temperature > 0.34) {
        color = forest;
    } else if (moisture < 0.32) {
        color = meadow;
    } else {
        color = grassland;
    }

    const variation = (valueNoise(x + 4000, z - 3000, 24) - 0.5) * 0.075;
    return color.clone().multiplyScalar(1 + variation);
}

function biomeClimate(x, z) {
    return chunkDataCache.sampleValue("climate", x, z, () => computeBiomeClimate(x, z));
}

function getBiome(x, z) {
    return chunkDataCache.sampleValue("biome", x, z, () => computeBiome(x, z));
}

function getBiomeColor(x, z) {
    const rgb = chunkDataCache.sampleValue("biome-color", x, z, () => {
        const color = computeBiomeColor(x, z);
        return [color.r, color.g, color.b];
    });
    return new THREE.Color(rgb[0], rgb[1], rgb[2]);
}

const OBSTACLE_CELL_SIZE = 16;

// Two-level numeric grid avoids building coordinate strings in the hot path.
function obstacleGridBucket(gx, gz, create = false) {
    let column = WORLD.obstacleGrid.get(gx);
    if (!column && create) {
        column = new Map();
        WORLD.obstacleGrid.set(gx, column);
    }
    if (!column) return null;

    let bucket = column.get(gz);
    if (!bucket && create) {
        bucket = new Set();
        column.set(gz, bucket);
    }
    return bucket || null;
}

function registerWorldObstacle(obstacle) {
    WORLD.obstacles.add(obstacle);
    const gx = Math.floor(obstacle.x / OBSTACLE_CELL_SIZE);
    const gz = Math.floor(obstacle.z / OBSTACLE_CELL_SIZE);
    obstacleGridBucket(gx, gz, true).add(obstacle);
}

function unregisterWorldObstacle(obstacle) {
    WORLD.obstacles.delete(obstacle);
    const gx = Math.floor(obstacle.x / OBSTACLE_CELL_SIZE);
    const gz = Math.floor(obstacle.z / OBSTACLE_CELL_SIZE);
    const column = WORLD.obstacleGrid.get(gx);
    if (!column) return;
    const bucket = column.get(gz);
    if (!bucket) return;
    bucket.delete(obstacle);
    if (bucket.size === 0) column.delete(gz);
    if (column.size === 0) WORLD.obstacleGrid.delete(gx);
}

function nearbyWorldObstacles(x, z, range) {
    const found = [];
    const minX = Math.floor((x - range) / OBSTACLE_CELL_SIZE);
    const maxX = Math.floor((x + range) / OBSTACLE_CELL_SIZE);
    const minZ = Math.floor((z - range) / OBSTACLE_CELL_SIZE);
    const maxZ = Math.floor((z + range) / OBSTACLE_CELL_SIZE);
    for (let gx = minX; gx <= maxX; gx++) {
        const column = WORLD.obstacleGrid.get(gx);
        if (!column) continue;
        for (let gz = minZ; gz <= maxZ; gz++) {
            const bucket = column.get(gz);
            if (bucket) found.push(...bucket);
        }
    }
    return found;
}

function chunkKey(cx, cz) {
    return `${cx},${cz}`;
}

async function buildWorldChunk(cx, cz) {
    const size = WORLD.chunkSize;
    const half = size / 2;
    const divisions = WORLD.subdivisions;

    const group = new THREE.Group();
    const chunkObstacles = [];
    group.position.set(cx * size, 0, cz * size);

    // Terrain heights and biome colors are sampled off-thread. Geometry creation
    // remains on the main thread because Three.js renderer resources belong here.
    let terrainSamples = null;
    try {
        terrainSamples = await generateTerrainChunk({
            cx, cz, size, divisions, seed: WORLD.seed
        });
    } catch (error) {
        console.warn("Terrain worker failed; using synchronous terrain sampling.", error);
    }

    const geometry = new THREE.PlaneGeometry(size, size, divisions, divisions);
    geometry.rotateX(-Math.PI / 2);
    const positions = geometry.attributes.position;
    const colors = new Float32Array(positions.count * 3);

    if (terrainSamples && terrainSamples.heights.length === positions.count) {
        for (let i = 0; i < positions.count; i++) {
            positions.setY(i, terrainSamples.heights[i]);
        }
        colors.set(terrainSamples.colors);
    } else {
        // Compatibility fallback for browsers without Worker support.
        for (let i = 0; i < positions.count; i++) {
            const worldX = cx * size + positions.getX(i);
            const worldZ = cz * size + positions.getZ(i);
            positions.setY(i, terrainHeight(worldX, worldZ));
            const color = getBiomeColor(worldX, worldZ);
            colors[i * 3] = color.r;
            colors[i * 3 + 1] = color.g;
            colors[i * 3 + 2] = color.b;
        }
    }

    geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geometry.computeVertexNormals();

    const groundMesh = new THREE.Mesh(
        geometry,
        worldGroundMaterial
    );

    groundMesh.receiveShadow = true;
    group.add(groundMesh);

    // Main river ribbon. Adjacent chunks sample the same world-space
    // centerline and exact boundary coordinates, preventing visible seams.
    let riverGeometry = null;
    {
        const riverPositions = [];
        const riverUvs = [];
        const riverIndices = [];
        const riverStartZ = cz * size - half;
        const riverEndZ = cz * size + half;
        const riverStep = 4;
        const riverHalfWidth = 5.0;
        const firstSample = Math.floor(riverStartZ / riverStep);
        const lastSample = Math.ceil(riverEndZ / riverStep);

        for (let sample = firstSample; sample <= lastSample; sample++) {
            const wz = sample * riverStep;
            if (wz < riverStartZ - 0.001 || wz > riverEndZ + 0.001) continue;
            const centerX = riverCenterX(wz);
            if (centerX + riverHalfWidth < cx * size - half ||
                centerX - riverHalfWidth > cx * size + half) continue;

            const surfaceY = baseTerrainHeight(centerX, wz) - 1.05;
            riverPositions.push(
                centerX - riverHalfWidth - cx * size, surfaceY, wz - cz * size,
                centerX + riverHalfWidth - cx * size, surfaceY, wz - cz * size
            );
            riverUvs.push(0, wz * 0.035, 1, wz * 0.035);
        }

        for (let i = 0; i < riverPositions.length / 3 - 2; i += 2) {
            riverIndices.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
        }

        if (riverIndices.length) {
            riverGeometry = new THREE.BufferGeometry();
            riverGeometry.setAttribute("position", new THREE.Float32BufferAttribute(riverPositions, 3));
            riverGeometry.setAttribute("uv", new THREE.Float32BufferAttribute(riverUvs, 2));
            riverGeometry.setIndex(riverIndices);
            riverGeometry.computeVertexNormals();
            const riverMesh = new THREE.Mesh(riverGeometry, worldRiverMaterial);
            riverMesh.renderOrder = 2;
            riverMesh.frustumCulled = true;
            riverMesh.castShadow = false;
            riverMesh.receiveShadow = false;
            group.add(riverMesh);
        }
    }

    // Environmental placement uses absolute world coordinates.
    // This keeps vegetation and geological regions continuous across chunks.

    const treeCapacity = GAME_SETTINGS.vegetation.maxTreesPerChunk;

    const trees = natureAssets ? null : new THREE.InstancedMesh(
        worldTreeGeometry,
        worldTreeMaterial,
        treeCapacity
    );

    const trunks = natureAssets ? null : new THREE.InstancedMesh(
        worldTrunkGeometry,
        worldTrunkMaterial,
        treeCapacity
    );

    const rocks = natureAssets ? null : new THREE.InstancedMesh(
        worldRockGeometry,
        worldRockMaterial,
        32
    );

    const treePlacements = new Map();
    const rockPlacements = new Map();
    const object = new THREE.Object3D();

    function environmentalSlope(wx, wz, sampleDistance = 3) {
        const dx = terrainHeight(wx + sampleDistance, wz) -
                   terrainHeight(wx - sampleDistance, wz);

        const dz = terrainHeight(wx, wz + sampleDistance) -
                   terrainHeight(wx, wz - sampleDistance);

        return Math.hypot(dx, dz) / (sampleDistance * 2);
    }

    // Keep all environmental objects clear of the temporary test pond.
    // The pond is centered at world coordinate (0, 45), with a 10-unit radius.
    function isInsideWaterTestExclusion(wx, wz) {
        return Math.hypot(wx, wz - 45) < 17;
    }

    function forestSuitability(wx, wz) {
        const { temperature, moisture, elevation } = biomeClimate(wx, wz);
        const forestRegion = valueNoise(wx + 3200, wz - 2400, 360);
        const forestVariation = valueNoise(wx - 4100, wz + 1700, 115);
        const slope = environmentalSlope(wx, wz);

        const woodland = forestRegion * 0.76 + forestVariation * 0.24;
        let suitability =
            THREE.MathUtils.clamp((moisture - 0.43) / 0.34, 0, 1) * 0.46 +
            THREE.MathUtils.clamp((woodland - 0.35) / 0.38, 0, 1) * 0.42 +
            THREE.MathUtils.clamp((temperature - 0.22) / 0.58, 0, 1) * 0.12;

        if (elevation > 12) suitability *= 0.55;
        if (elevation > 20) suitability *= 0.20;
        if (slope > 1.0) suitability *= 0.35;
        if (slope > 1.7) suitability = 0;

        return THREE.MathUtils.clamp(suitability, 0, 1);
    }

    function geologicalExposure(wx, wz) {
        const elevation = terrainHeight(wx, wz);
        const slope = environmentalSlope(wx, wz, 4);

        const geology = valueNoise(wx + 5100, wz - 3700, 125);
        const geologyDetail = valueNoise(wx - 2700, wz + 4600, 48);

        const ridgeField = 1 - Math.abs(
            valueNoise(wx + 900, wz - 1300, 145) * 2 - 1
        );

        const altitudeExposure = THREE.MathUtils.clamp(
            (elevation - 3) / 17, 0, 1
        );

        const slopeExposure = THREE.MathUtils.clamp(
            (slope - 0.25) / 1.2, 0, 1
        );

        const geologicalField = geology * 0.45 +
                                geologyDetail * 0.20 +
                                ridgeField * 0.35;

        return THREE.MathUtils.clamp(
            geologicalField * 0.55 +
            altitudeExposure * 0.20 +
            slopeExposure * 0.25,
            0, 1
        );
    }

    // ---------------------------------------------------------
    // FOREST STAND GENERATION
    // Forests are continuous spatial regions first; trees populate those
    // regions at high density. Local noise creates irregular clearings and
    // ragged edges, rather than independently scattering isolated trees.
    // All fields and candidate positions use absolute world coordinates.
    // ---------------------------------------------------------

    const vegetation = GAME_SETTINGS.vegetation;
    const treeSpacing = vegetation.treeSpacing;
    const treeMinX = Math.floor((cx * size - half) / treeSpacing);
    const treeMaxX = Math.ceil((cx * size + half) / treeSpacing);
    const treeMinZ = Math.floor((cz * size - half) / treeSpacing);
    const treeMaxZ = Math.ceil((cz * size + half) / treeSpacing);
    const forestCoverage = vegetation.forestCoverage / 100;
    const forestDensity = vegetation.forestDensity / 100;
    const groveSize = vegetation.groveSize / 100;
    const openCopses = vegetation.openCopses / 100;

    // Large connected habitat regions, with a broad irregular boundary.
    const forestRegionScale = 390 + groveSize * 150;
    const forestThreshold = 0.29 + (1 - forestCoverage) * 0.30;
    const forestEdgeWidth = 0.13;

    // Smaller-scale canopy variation creates glades and uneven stand density.
    const clearingScale = 30 + groveSize * 48;
    const clearingThreshold = 0.19 + (1 - forestDensity) * 0.12;

    const copseCellSize = 72 + groveSize * 42;
    const copseRadius = 10 + groveSize * 11;

    function nearestCopseInfluence(wx, wz) {
        const cellX = Math.floor(wx / copseCellSize);
        const cellZ = Math.floor(wz / copseCellSize);
        let nearest = Infinity;
        for (let ox = -1; ox <= 1; ox++) {
            for (let oz = -1; oz <= 1; oz++) {
                const gx = cellX + ox;
                const gz = cellZ + oz;
                const centerX = (gx + 0.5 +
                    (worldHash(gx, gz, WORLD.seed + 611) - 0.5) * 0.76) * copseCellSize;
                const centerZ = (gz + 0.5 +
                    (worldHash(gx, gz, WORLD.seed + 612) - 0.5) * 0.76) * copseCellSize;
                nearest = Math.min(nearest, Math.hypot(wx - centerX, wz - centerZ));
            }
        }
        return 1 - THREE.MathUtils.smoothstep(nearest, copseRadius * 0.52, copseRadius);
    }

    // Deterministic blue-noise thinning enforces physical spacing while
    // retaining a globally consistent result across adjacent chunks.
    const minimumTreeDistance = treeSpacing * 0.60;
    const minimumTreeDistanceSq = minimumTreeDistance * minimumTreeDistance;
    function winsTreeSpacing(gx, gz, wx, wz) {
        const priority = worldHash(gx, gz, WORLD.seed + 303);
        for (let ox = -1; ox <= 1; ox++) {
            for (let oz = -1; oz <= 1; oz++) {
                if (ox === 0 && oz === 0) continue;
                const nx = gx + ox;
                const nz = gz + oz;
                const neighborX = (nx + 0.5 +
                    (worldHash(nx, nz, WORLD.seed + 101) - 0.5) * 0.94) * treeSpacing;
                const neighborZ = (nz + 0.5 +
                    (worldHash(nx, nz, WORLD.seed + 202) - 0.5) * 0.94) * treeSpacing;
                const dx = wx - neighborX;
                const dz = wz - neighborZ;
                if (dx * dx + dz * dz < minimumTreeDistanceSq &&
                    worldHash(nx, nz, WORLD.seed + 303) < priority) return false;
            }
        }
        return true;
    }

    let placedTrees = 0;
    const treeColor = new THREE.Color();
    const trunkColor = new THREE.Color();
    const foliagePalettes = {
        forest: [0x24452f, 0x315b38, 0x3d6840, 0x496f43, 0x294d3a],
        marsh: [0x465b36, 0x596b3b, 0x687443, 0x3c5940, 0x526744],
        grassland: [0x496b37, 0x5e8040, 0x718b49, 0x3d633b, 0x66804b],
        meadow: [0x557342, 0x6c8847, 0x7c9451, 0x4b6b3c, 0x71874c]
    };
    const trunkPalettes = [0x51402e, 0x604a34, 0x70553a, 0x493b2d];

    for (let gx = treeMinX; gx <= treeMaxX; gx++) {
        if (placedTrees >= treeCapacity) break;
        for (let gz = treeMinZ; gz <= treeMaxZ; gz++) {
            if (placedTrees >= treeCapacity) break;

            const wx = (gx + 0.5 +
                (worldHash(gx, gz, WORLD.seed + 101) - 0.5) * 0.94) * treeSpacing;
            const wz = (gz + 0.5 +
                (worldHash(gx, gz, WORLD.seed + 202) - 0.5) * 0.94) * treeSpacing;
            const x = wx - cx * size;
            const z = wz - cz * size;

            // Half-open chunk ownership prevents both seams and duplicate trees.
            if (x < -half || x >= half || z < -half || z >= half) continue;
            if (Math.hypot(wx, wz) < 14) continue;
            if (isInsideWaterTestExclusion(wx, wz) || riverDistanceAt(wx, wz) < 5.35) continue;

            const biome = getBiome(wx, wz);
            if (biome === "highlands") continue;

            const slope = environmentalSlope(wx, wz);
            if (slope > 1.45) continue;

            let density = 0;

            if (biome === "forest") {
                // A broad stand mask establishes where the forest exists.
                const standField = valueNoise(wx + 7200, wz - 6100, forestRegionScale);
                const stand = THREE.MathUtils.smoothstep(
                    standField, forestThreshold, forestThreshold + forestEdgeWidth
                );

                // Irregular clearings break up the canopy without reducing the
                // whole forest to isolated random survivors.
                const clearingField = valueNoise(wx - 8300, wz + 4900, clearingScale);
                const canopy = THREE.MathUtils.smoothstep(
                    clearingField, clearingThreshold, clearingThreshold + 0.20
                );

                const { temperature, moisture, elevation } = biomeClimate(wx, wz);
                let habitat = THREE.MathUtils.clamp((moisture - 0.48) / 0.30, 0.62, 1);
                habitat *= THREE.MathUtils.clamp(1 - Math.max(0, elevation - 13) / 30, 0.55, 1);
                habitat *= THREE.MathUtils.clamp(1 - Math.max(0, temperature - 0.88) * 1.5, 0.75, 1);

                const interiorDensity = 0.76 + forestDensity * 0.22;
                density = stand * canopy * interiorDensity * habitat;
            } else if (biome === "marsh") {
                density = nearestCopseInfluence(wx, wz) * openCopses * 0.52;
            } else if (biome === "grassland") {
                density = nearestCopseInfluence(wx, wz) * openCopses * 0.78;
            } else if (biome === "meadow") {
                density = nearestCopseInfluence(wx, wz) * openCopses * 0.24;
            }

            if (density <= 0.015 || worldHash(gx, gz, WORLD.seed + 333) > density) continue;
            if (!winsTreeSpacing(gx, gz, wx, wz)) continue;

            const y = terrainHeight(wx, wz);
            const sizeVariation = worldHash(gx, gz, WORLD.seed + 404);
            const variantRoll = worldHash(gx, gz, WORLD.seed + 707);
            const rotation = worldHash(gx, gz, WORLD.seed + 505) * Math.PI * 2;

            let modelId = "CommonTree_1";
            let modelScale = 0.48 + sizeVariation * 0.17;
            const climate = biomeClimate(wx, wz);
            const twistedField = valueNoise(wx + 11200, wz - 9400, 185);

            // Dry or heat-stressed forest pockets receive deadwood. Twisted
            // trees occupy occasional irregular stands rather than appearing
            // as isolated random props throughout healthy woodland.
            if (biome === "forest" &&
                (climate.moisture < 0.51 || climate.temperature > 0.86) &&
                variantRoll < 0.22) {
                modelId = "DeadTree_1";
                modelScale = 0.43 + sizeVariation * 0.13;
            } else if (biome === "forest" && twistedField > 0.68 && variantRoll < 0.34) {
                modelId = "TwistedTree_1";
                modelScale = 0.23 + sizeVariation * 0.075;
            }

            if (natureAssets) {
                object.position.set(x, y + 0.10 * modelScale, z);
                object.rotation.set(0, rotation, 0);
                object.scale.setScalar(modelScale);
                object.updateMatrix();
                appendNaturePlacement(treePlacements, modelId, object.matrix);
            } else {
                const species = Math.floor(variantRoll * 3);
                const scale = 0.72 + sizeVariation * 0.82;
                const width = species === 0 ? 0.78 : species === 1 ? 1.30 : 1.0;
                const height = species === 0 ? 1.28 : species === 1 ? 0.82 : 1.0;
                object.position.set(x, y, z);
                object.rotation.set(0, rotation, 0);
                object.scale.set(scale * width, scale * height, scale * width);
                object.updateMatrix();

                trees.setMatrixAt(placedTrees, object.matrix);
                trunks.setMatrixAt(placedTrees, object.matrix);

                const palette = foliagePalettes[biome] || foliagePalettes.forest;
                treeColor.setHex(palette[Math.floor(worldHash(gx, gz, WORLD.seed + 708) * palette.length)]);
                trees.setColorAt(placedTrees, treeColor);
                trunkColor.setHex(trunkPalettes[Math.floor(worldHash(gx, gz, WORLD.seed + 709) * trunkPalettes.length)]);
                trunks.setColorAt(placedTrees, trunkColor);
            }

            const treeObstacle = {
                x: wx,
                z: wz,
                radius: natureAssets ? Math.max(0.55, modelScale * 1.35) : 0.78 * (0.72 + sizeVariation * 0.82),
                type: "tree"
            };
            chunkObstacles.push(treeObstacle);
            registerWorldObstacle(treeObstacle);
            placedTrees++;
        }
    }
    let treeBatches = [];
    if (natureAssets) {
        treeBatches = createNatureModelBatches(treePlacements, group, true);
    } else {
        trees.count = placedTrees;
        trunks.count = placedTrees;
        if (trees.instanceColor) trees.instanceColor.needsUpdate = true;
        if (trunks.instanceColor) trunks.instanceColor.needsUpdate = true;
        trees.castShadow = true;
        trunks.castShadow = true;
        group.add(trees);
        group.add(trunks);
    }

    // ---------------------------------------------------------
    // GEOLOGY
    // Rocks follow exposed geological regions rather than
    // being distributed uniformly across the landscape.
    // ---------------------------------------------------------

    const rockSpacing = 8.5;
    const rockMinX = Math.floor((cx * size - half) / rockSpacing);
    const rockMaxX = Math.ceil((cx * size + half) / rockSpacing);
    const rockMinZ = Math.floor((cz * size - half) / rockSpacing);
    const rockMaxZ = Math.ceil((cz * size + half) / rockSpacing);

    let placedRocks = 0;
    const rockGroundRaycaster = new THREE.Raycaster();
    const rockGroundRayOrigin = new THREE.Vector3();
    const rockGroundRayDirection = new THREE.Vector3(0, -1, 0);

    for (let gx = rockMinX; gx <= rockMaxX; gx++) {
        for (let gz = rockMinZ; gz <= rockMaxZ; gz++) {
            if (placedRocks >= 32) break;

            const wx = (gx + 0.15 +
                worldHash(gx, gz, WORLD.seed + 601) * 0.70) * rockSpacing;

            const wz = (gz + 0.15 +
                worldHash(gx, gz, WORLD.seed + 602) * 0.70) * rockSpacing;

            const x = wx - cx * size;
            const z = wz - cz * size;

            if (x < -half + 2 || x > half - 2 ||
                z < -half + 2 || z > half - 2) continue;

            if (Math.hypot(wx, wz) < 12) continue;
            if (isInsideWaterTestExclusion(wx, wz)) continue;

            const exposure = geologicalExposure(wx, wz);
            const geologyRoll = worldHash(gx, gz, WORLD.seed + 603);

            if (geologyRoll > exposure * 0.88) continue;

            const scale = 0.45 +
                worldHash(gx, gz, WORLD.seed + 604) *
                (0.75 + exposure * 1.25);

            const rockVariant = 1 + Math.floor(
                worldHash(gx, gz, WORLD.seed + 608) * 3
            );
            const rockModelScale = scale * 0.55;

            object.rotation.set(
                0,
                worldHash(gx, gz, WORLD.seed + 606) * Math.PI * 2,
                0
            );
            object.scale.set(
                natureAssets ? rockModelScale : scale,
                natureAssets
                    ? rockModelScale * (0.72 + geologyRoll * 0.18)
                    : scale * (0.55 + geologyRoll * 0.30),
                natureAssets
                    ? rockModelScale * (0.82 + geologyRoll * 0.20)
                    : scale * (0.8 + geologyRoll * 0.35)
            );

            // The GLTF rock origins are not at their lowest vertices. Use the
            // loaded, transformed source geometry bounds and this instance's
            // actual Y scale to place the lowest vertex on the terrain.
            const rockParts = natureAssets
                ? natureAssets.get("Rock_Medium_" + rockVariant)
                : null;
            let rockMinY = 0;
            let rockMaxY = 0;
            if (rockParts?.length) {
                rockMinY = Infinity;
                rockMaxY = -Infinity;
                for (const part of rockParts) {
                    if (!part.geometry.boundingBox) part.geometry.computeBoundingBox();
                    rockMinY = Math.min(rockMinY, part.geometry.boundingBox.min.y);
                    rockMaxY = Math.max(rockMaxY, part.geometry.boundingBox.max.y);
                }
            }

            // A lowest-vertex-only placement leaves many rounded boulders
            // visibly perched on the surface. Deliberately embed 28% of the
            // transformed model height so the terrain intersects the lower
            // body of the rock rather than merely touching an underside point.
            const rockHeight = Math.max(0, rockMaxY - rockMinY) * object.scale.y;
            const rockEmbedDepth = natureAssets ? rockHeight * 0.28 : 0;
            const groundOffset = natureAssets
                ? -rockMinY * object.scale.y - rockEmbedDepth
                : 0;

            // Raycaster operates in world space. Rock coordinates and instance
            // matrices are chunk-local, so transform the ray origin into world
            // space and convert the hit point back into the chunk's local space.
            // The chunk has not been added to the scene yet, so update its world
            // matrices explicitly before asking Three.js to intersect the terrain.
            group.updateMatrixWorld(true);
            rockGroundRayOrigin.set(x, 10000, z);
            group.localToWorld(rockGroundRayOrigin);
            rockGroundRaycaster.set(rockGroundRayOrigin, rockGroundRayDirection);
            const groundHit = rockGroundRaycaster.intersectObject(groundMesh, false)[0];
            const groundSurfaceY = groundHit
                ? group.worldToLocal(groundHit.point.clone()).y
                : terrainHeight(wx, wz) - group.position.y;

            object.position.set(
                x,
                groundSurfaceY + groundOffset,
                z
            );

            object.updateMatrix();
            if (natureAssets) {
                appendNaturePlacement(rockPlacements, "Rock_Medium_" + rockVariant, object.matrix);
            } else {
                rocks.setMatrixAt(placedRocks, object.matrix);
            }

            const rockObstacle = { x: wx, z: wz, radius: scale * 0.82, type: "rock" };
            chunkObstacles.push(rockObstacle);
            registerWorldObstacle(rockObstacle);

            placedRocks++;
        }
    }

    let rockBatches = [];
    if (natureAssets) {
        rockBatches = createNatureModelBatches(rockPlacements, group, false);
    } else {
        rocks.count = placedRocks;
        rocks.castShadow = true;
        rocks.receiveShadow = true;
        group.add(rocks);
    }

    // ---------------------------------------------------------
    // GROUND COVER
    // Sparse low grass with occasional taller clumps. Grass is
    // decorative only: it creates no obstacles and stays below
    // the main minion silhouette for clear battlefield readability.
    // ---------------------------------------------------------

    const grassCapacity = 30000;
    const grass = new THREE.InstancedMesh(
        worldGrassGeometry,
        worldGrassMaterial,
        grassCapacity
    );
    grass.frustumCulled = true;
    grass.castShadow = false;
    grass.receiveShadow = false;

    // Fine candidate spacing creates a continuous ground-cover layer.
    // Multi-scale fields form broad vegetation patches, dense clumps and
    // naturally open pockets instead of evenly scattered isolated tufts.
    const grassSpacing = 0.82;
    const grassMinX = Math.floor((cx * size - half) / grassSpacing);
    const grassMaxX = Math.ceil((cx * size + half) / grassSpacing);
    const grassMinZ = Math.floor((cz * size - half) / grassSpacing);
    const grassMaxZ = Math.ceil((cz * size + half) / grassSpacing);
    let placedGrass = 0;
    const grassColor = new THREE.Color();

    for (let gx = grassMinX; gx <= grassMaxX; gx++) {
        if (placedGrass >= grassCapacity) break;
        for (let gz = grassMinZ; gz <= grassMaxZ; gz++) {
            if (placedGrass >= grassCapacity) break;

            const jitterX = (worldHash(gx, gz, WORLD.seed + 901) - 0.5) * 0.72;
            const jitterZ = (worldHash(gx, gz, WORLD.seed + 902) - 0.5) * 0.72;
            const wx = (gx + 0.5 + jitterX) * grassSpacing;
            const wz = (gz + 0.5 + jitterZ) * grassSpacing;
            const x = wx - cx * size;
            const z = wz - cz * size;

            // Keep grass candidates right up to the chunk boundary. The previous
            // one-unit inset created a visible bare strip along every chunk edge.
            if (x < -half || x > half ||
                z < -half || z > half) continue;
            if (isInsideWaterTestExclusion(wx, wz) || riverDistanceAt(wx, wz) < 5.25) continue;

            const slope = environmentalSlope(wx, wz, 2.5);
            if (slope > 1.05) continue;

            const biome = getBiome(wx, wz);

            // Ground cover belongs on visibly green terrain, not the grey
            // rocky highlands or other low-saturation ground surfaces.
            const groundColor = getBiomeColor(wx, wz);
            const groundHsl = { h: 0, s: 0, l: 0 };
            groundColor.getHSL(groundHsl);
            if (groundHsl.s < 0.16 ||
                groundHsl.h < 0.17 || groundHsl.h > 0.43) continue;

            const woodland = forestSuitability(wx, wz);
            let biomeDensity = 0.84;
            if (biome === "meadow") biomeDensity = 0.96;
            else if (biome === "grassland") biomeDensity = 0.88;
            else if (biome === "forest") biomeDensity = 0.63 + woodland * 0.12;
            else if (biome === "marsh") biomeDensity = 0.78;
            else if (biome === "highlands") biomeDensity = 0.24;

            // Broad patch field controls where vegetation takes hold;
            // finer field creates irregular clumps within those patches.
            const broadPatch = valueNoise(wx + 6200, wz - 5300, 38);
            const localPatch = valueNoise(wx - 7400, wz + 6800, 13);
            const finePatch = valueNoise(wx + 8100, wz + 2900, 5.5);
            const patchStrength = THREE.MathUtils.smoothstep(
                broadPatch * 0.62 + localPatch * 0.38,
                0.34, 0.68
            );
            const clumpStrength = THREE.MathUtils.smoothstep(finePatch, 0.27, 0.72);
            const patchDensity = 0.22 + patchStrength * 0.58 + clumpStrength * 0.20;
            const selection = worldHash(gx, gz, WORLD.seed + 903);
            if (selection > biomeDensity * patchDensity) continue;

            // Keep the densest tall growth in distinct pockets and along
            // damp woodland edges; most blades remain below minion knees.
            const tallField = valueNoise(wx - 9200, wz + 1500, 18);
            const tallRoll = worldHash(gx, gz, WORLD.seed + 904);
            const tallSuitability =
                (biome === "meadow" ? 0.075 :
                 biome === "forest" ? 0.045 :
                 biome === "marsh" ? 0.11 : 0.012);
            const isTall = tallField > 0.56 && tallRoll < tallSuitability;

            const height = isTall
                ? 0.78 + worldHash(gx, gz, WORLD.seed + 905) * 0.24
                : 0.38 + worldHash(gx, gz, WORLD.seed + 905) * 0.20;
            const width = isTall ? 1.05 : 0.92;

            object.position.set(x, terrainHeight(wx, wz) + 0.012, z);
            object.rotation.set(
                0,
                worldHash(gx, gz, WORLD.seed + 906) * Math.PI * 2,
                0
            );
            object.scale.set(width, height, width);
            object.updateMatrix();
            grass.setMatrixAt(placedGrass, object.matrix);

            const variation = (worldHash(gx, gz, WORLD.seed + 907) - 0.5) * 0.10;
            if (biome === "marsh") {
                grassColor.setHSL(0.255 + variation * 0.10, 0.43, 0.29 + variation);
            } else if (biome === "forest") {
                grassColor.setHSL(0.285 + variation * 0.10, 0.47, 0.235 + variation);
            } else if (biome === "highlands") {
                grassColor.setHSL(0.22 + variation * 0.10, 0.25, 0.34 + variation);
            } else if (biome === "meadow") {
                grassColor.setHSL(0.245 + variation * 0.10, 0.48, 0.36 + variation);
            } else {
                grassColor.setHSL(0.265 + variation * 0.10, 0.49, 0.32 + variation);
            }
            if (isTall) grassColor.offsetHSL(-0.018, -0.035, -0.025);
            grass.setColorAt(placedGrass, grassColor);
            placedGrass++;
        }
    }

    grass.count = placedGrass;
    if (grass.instanceMatrix) grass.instanceMatrix.needsUpdate = true;
    if (grass.instanceColor) grass.instanceColor.needsUpdate = true;
    group.add(grass);

    // ---------------------------------------------------------
    // GEOLOGICAL FORMATIONS
    // Combined terrain-conforming exposed rock mesh per chunk.
    // ---------------------------------------------------------

    const outcropPositions = [];
    const outcropColors = [];
    const outcropIndices = [];

    const outcropSpacing = 22;
    const outcropMinX = Math.floor(
        (cx * size - half) / outcropSpacing
    );
    const outcropMaxX = Math.ceil(
        (cx * size + half) / outcropSpacing
    );
    const outcropMinZ = Math.floor(
        (cz * size - half) / outcropSpacing
    );
    const outcropMaxZ = Math.ceil(
        (cz * size + half) / outcropSpacing
    );

    let outcropCount = 0;

    for (let gx = outcropMinX; gx <= outcropMaxX; gx++) {
        for (let gz = outcropMinZ; gz <= outcropMaxZ; gz++) {
            if (outcropCount >= 6) break;

            const wx = (gx + 0.15 +
                worldHash(gx, gz, WORLD.seed + 801) * 0.70)
                * outcropSpacing;

            const wz = (gz + 0.15 +
                worldHash(gx, gz, WORLD.seed + 802) * 0.70)                * outcropSpacing;

            const localX = wx - cx * size;
            const localZ = wz - cz * size;

            if (localX < -half || localX >= half ||
                localZ < -half || localZ >= half) continue;

            if (isInsideWaterTestExclusion(wx, wz)) continue;

            const exposure = geologicalExposure(wx, wz);

            if (exposure < 0.59) continue;

            const radius = 4.0 +
                worldHash(gx, gz, WORLD.seed + 803) * 4.5;

            const segments = 10;
            const baseIndex = outcropPositions.length / 3;

            const peakHeight = 0.9 + exposure * 2.0;
            const shoulderHeight = 0.25 + exposure * 0.65;

            const stoneColor = new THREE.Color(0x77766e);
            const colorVariation =
                worldHash(gx, gz, WORLD.seed + 804);

            stoneColor.multiplyScalar(
                0.82 + colorVariation * 0.32
            );

            // Raised central peak.
            outcropPositions.push(
                localX,
                terrainHeight(wx, wz) + peakHeight,
                localZ
            );

            outcropColors.push(
                stoneColor.r,
                stoneColor.g,
                stoneColor.b
            );

            // Inner and outer rings follow the actual terrain.
            for (let ring = 1; ring <= 2; ring++) {
                const ringRadius = radius * (ring === 1 ? 0.48 : 1.0);

                for (let i = 0; i < segments; i++) {
                    const angle = (i / segments) * Math.PI * 2;

                    const irregularity = 0.78 +
                        worldHash(
                            gx * 17 + i,
                            gz * 19 + ring,
                            WORLD.seed + 805
                        ) * 0.42;

                    const offsetX =
                        Math.cos(angle) * ringRadius * irregularity;

                    const offsetZ =
                        Math.sin(angle) * ringRadius * irregularity;

                    const vertexX = wx + offsetX;
                    const vertexZ = wz + offsetZ;

                    const vertexY = terrainHeight(vertexX, vertexZ) +
                        (ring === 1
                            ? shoulderHeight
                            : 0.10 + exposure * 0.10);

                    outcropPositions.push(
                        vertexX - cx * size,
                        vertexY,
                        vertexZ - cz * size
                    );

                    const shade = 0.88 +
                        worldHash(
                            gx * 23 + i,
                            gz * 29 + ring,
                            WORLD.seed + 806
                        ) * 0.22;

                    outcropColors.push(
                        stoneColor.r * shade,
                        stoneColor.g * shade,
                        stoneColor.b * shade
                    );
                }
            }

            // Center fan.
            for (let i = 0; i < segments; i++) {
                const next = (i + 1) % segments;

                outcropIndices.push(
                    baseIndex,
                    baseIndex + 1 + i,
                    baseIndex + 1 + next
                );
            }

            // Connect inner and outer rings.
            const innerStart = baseIndex + 1;
            const outerStart = baseIndex + 1 + segments;

            for (let i = 0; i < segments; i++) {
                const next = (i + 1) % segments;

                const a = innerStart + i;
                const b = innerStart + next;
                const c = outerStart + i;
                const d = outerStart + next;

                outcropIndices.push(a, c, b);
                outcropIndices.push(b, c, d);
            }

            outcropCount++;
        }
    }

    const outcropGeometry = new THREE.BufferGeometry();

    outcropGeometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(outcropPositions, 3)
    );

    outcropGeometry.setAttribute(
        "color",
        new THREE.Float32BufferAttribute(outcropColors, 3)
    );

    outcropGeometry.setIndex(outcropIndices);
    outcropGeometry.computeVertexNormals();

    const outcrops = new THREE.Mesh(
        outcropGeometry,
        worldOutcropMaterial
    );

    // Geological outcrops sit directly on the terrain and remain visible,
    // but must not project detached-looking shadows across distant surfaces.
    outcrops.castShadow = false;
    outcrops.receiveShadow = true;

    group.add(outcrops);

    // ---------------------------------------------------------
    // PROCEDURAL LAKES AND PONDS
    // Deterministic basin detection using the terrain itself.
    // ---------------------------------------------------------

    const lakePositions = [];
    const lakeIndices = [];

    const lakeSpacing = 155;
    const lakeMinX = Math.floor(
        (cx * size - half) / lakeSpacing
    );
    const lakeMaxX = Math.ceil(
        (cx * size + half) / lakeSpacing
    );
    const lakeMinZ = Math.floor(
        (cz * size - half) / lakeSpacing
    );
    const lakeMaxZ = Math.ceil(
        (cz * size + half) / lakeSpacing
    );

    let lakeCount = 0;

    for (let gx = lakeMinX; gx <= lakeMaxX; gx++) {
        for (let gz = lakeMinZ; gz <= lakeMaxZ; gz++) {
            if (lakeCount >= 3) break;

            const lakeX = (
                gx + 0.15 +
                worldHash(gx, gz, WORLD.seed + 901) * 0.70
            ) * lakeSpacing;

            const lakeZ = (
                gz + 0.15 +
                worldHash(gx, gz, WORLD.seed + 902) * 0.70
            ) * lakeSpacing;

            const localX = lakeX - cx * size;
            const localZ = lakeZ - cz * size;

            // Each lake belongs to exactly one chunk.
            if (localX < -half || localX >= half ||
                localZ < -half || localZ >= half) continue;

            if (Math.hypot(lakeX, lakeZ) < 24) continue;

            const centerHeight = terrainHeight(lakeX, lakeZ);

            // Reject elevated locations.
            if (centerHeight > 9) continue;

            // A genuine basin must be surrounded by higher ground.
            const rimRadius = 27;
            let minimumRim = Infinity;
            let totalRim = 0;
            let rimSamples = 0;

            for (let i = 0; i < 16; i++) {
                const angle = (i / 16) * Math.PI * 2;

                const sampleHeight = terrainHeight(
                    lakeX + Math.cos(angle) * rimRadius,
                    lakeZ + Math.sin(angle) * rimRadius
                );

                minimumRim = Math.min(minimumRim, sampleHeight);
                totalRim += sampleHeight;
                rimSamples++;
            }

            const averageRim = totalRim / rimSamples;
            const basinDepth = minimumRim - centerHeight;

            if (basinDepth < 2.8) continue;
            if (averageRim - centerHeight < 4.0) continue;

            const waterLevel = centerHeight +
                Math.min(1.6, basinDepth * 0.35);

            const maxRadius = 25;
            const segments = 32;
            const baseIndex = lakePositions.length / 3;

            // Center vertex.
            lakePositions.push(
                localX,
                waterLevel,
                localZ
            );

            const shoreline = [];
            let validShoreline = true;

            // Find the terrain shoreline independently in each direction.
            for (let i = 0; i < segments; i++) {
                const angle = (i / segments) * Math.PI * 2;
                const dx = Math.cos(angle);
                const dz = Math.sin(angle);

                let inner = 2;
                let outer = maxRadius;

                if (terrainHeight(
                    lakeX + dx * outer,
                    lakeZ + dz * outer
                ) < waterLevel) {
                    validShoreline = false;
                    break;
                }

                for (let step = 0; step < 9; step++) {
                    const middle = (inner + outer) * 0.5;

                    if (terrainHeight(
                        lakeX + dx * middle,
                        lakeZ + dz * middle
                    ) < waterLevel) {
                        inner = middle;
                    } else {
                        outer = middle;
                    }
                }

                const irregularity = 0.94 +
                    worldHash(
                        gx * 31 + i,
                        gz * 37 + i,
                        WORLD.seed + 903
                    ) * 0.12;

                const radius = outer * irregularity;

                shoreline.push({
                    x: localX + dx * radius,
                    z: localZ + dz * radius
                });
            }

            if (!validShoreline || shoreline.length !== segments) {
                lakePositions.length = baseIndex * 3;
                continue;
            }

            for (const point of shoreline) {
                lakePositions.push(
                    point.x,
                    waterLevel,
                    point.z
                );
            }

            // Upward-facing triangles.
            for (let i = 0; i < segments; i++) {
                const next = (i + 1) % segments;

                lakeIndices.push(
                    baseIndex,
                    baseIndex + 1 + next,
                    baseIndex + 1 + i
                );
            }

            lakeCount++;
        }
    }

    const lakeGeometry = new THREE.BufferGeometry();

    lakeGeometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(lakePositions, 3)
    );

    lakeGeometry.setIndex(lakeIndices);
    lakeGeometry.computeVertexNormals();

    const lakes = new THREE.Mesh(
        lakeGeometry,
        worldWaterMaterial
    );

    lakes.renderOrder = 2;
    lakes.castShadow = false;
    lakes.receiveShadow = false;

    group.add(lakes);

    // Wildlife is created lazily only for chunks near the player.
    const wildlife = null;

    scene.add(group);

    return {
        group,
        cx,
        cz,
        geometry,
        trees,
        trunks,
        rocks,
        natureBatches: [...treeBatches, ...rockBatches],
        vegetationGroup: group.userData.natureVegetationGroup || null,
        currentNatureLod: -1,
        outcrops,
        outcropGeometry,
        lakes,
        lakeGeometry,
        riverGeometry,
        grass,
        wildlife,
        obstacles: chunkObstacles
    };
}

function snapshotGeometry(geometry) {
    const attributes = {};
    for (const [name, attribute] of Object.entries(geometry.attributes)) {
        attributes[name] = {
            array: attribute.array.slice(),
            itemSize: attribute.itemSize,
            normalized: attribute.normalized
        };
    }
    return {
        attributes,
        index: geometry.index ? geometry.index.array.slice() : null
    };
}

function restoreGeometry(snapshot) {
    const geometry = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(snapshot.attributes)) {
        geometry.setAttribute(name, new THREE.BufferAttribute(
            attribute.array, attribute.itemSize, attribute.normalized
        ));
    }
    if (snapshot.index) geometry.setIndex(new THREE.BufferAttribute(snapshot.index, 1));
    // Snapshot geometry already contains its computed normals; do not recalculate them.
    return geometry;
}

function snapshotInstances(mesh) {
    const matrices = new Float32Array(mesh.count * 16);
    for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, _chunkSnapshotMatrix);
        matrices.set(_chunkSnapshotMatrix.elements, i * 16);
    }
    return {
        count: mesh.count,
        matrices,
        colors: mesh.instanceColor ? mesh.instanceColor.array.slice(0, mesh.count * 3) : null,
        castShadow: mesh.castShadow,
        receiveShadow: mesh.receiveShadow,
        frustumCulled: mesh.frustumCulled
    };
}

function restoreInstances(snapshot, geometry, material) {
    const mesh = new THREE.InstancedMesh(geometry, material, snapshot.count);
    mesh.instanceMatrix.array.set(snapshot.matrices);
    if (snapshot.colors) {
        mesh.instanceColor = new THREE.InstancedBufferAttribute(snapshot.colors, 3);
    }
    mesh.count = snapshot.count;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = snapshot.castShadow;
    mesh.receiveShadow = snapshot.receiveShadow;
    mesh.frustumCulled = snapshot.frustumCulled;
    if (mesh.count > 0) mesh.computeBoundingSphere();
    return mesh;
}

function appendNaturePlacement(collection, modelId, matrix) {
    if (!collection.has(modelId)) collection.set(modelId, []);
    collection.get(modelId).push(matrix.clone());
}

function getNatureVegetationGroup(group) {
    if (!group.userData.natureVegetationGroup) {
        const vegetationGroup = new THREE.Group();
        vegetationGroup.name = "NatureVegetation";
        group.userData.natureVegetationGroup = vegetationGroup;
        group.add(vegetationGroup);
    }
    return group.userData.natureVegetationGroup;
}

function createNatureModelBatches(placements, group, castShadow) {
    const vegetationGroup = getNatureVegetationGroup(group);
    const batches = [];
    if (!natureAssets) return batches;

    for (const [modelId, matrices] of placements) {
        const templates = natureAssets.get(modelId);
        if (!templates || !matrices.length) continue;
        const meshes = [];

        for (const template of templates) {
            const mesh = new THREE.InstancedMesh(
                template.geometry,
                template.material,
                matrices.length
            );
            for (let index = 0; index < matrices.length; index++) {
                mesh.setMatrixAt(index, matrices[index]);
            }
            mesh.count = matrices.length;
            mesh.instanceMatrix.needsUpdate = true;
            mesh.castShadow = castShadow;
            mesh.receiveShadow = false;
            mesh.frustumCulled = true;
            mesh.computeBoundingSphere();
            vegetationGroup.add(mesh);
            meshes.push(mesh);
        }

        batches.push({ id: modelId, meshes, lod: 0 });
    }

    return batches;
}

function snapshotNatureModelBatches(batches) {
    return (batches || []).map(batch => ({
        id: batch.id,
        lod: batch.lod || 0,
        parts: batch.meshes.map(snapshotInstances)
    }));
}

function restoreNatureModelBatches(snapshots, group) {
    const batches = [];
    const vegetationGroup = getNatureVegetationGroup(group);
    if (!natureAssets || !Array.isArray(snapshots)) return batches;

    for (const snapshot of snapshots) {
        const templates = natureAssets.get(snapshot.id);
        if (!templates || !Array.isArray(snapshot.parts)) continue;
        const meshes = [];

        for (let index = 0; index < snapshot.parts.length; index++) {
            const template = templates[index];
            if (!template) continue;
            const mesh = restoreInstances(
                snapshot.parts[index],
                template.geometry,
                template.material
            );
            vegetationGroup.add(mesh);
            meshes.push(mesh);
        }

        if (meshes.length) batches.push({ id: snapshot.id, meshes, lod: 0 });
    }

    return batches;
}

const _chunkSnapshotMatrix = new THREE.Matrix4();

function createWorldChunkFromSnapshot(cx, cz, snapshot) {
    const group = new THREE.Group();
    group.position.set(cx * WORLD.chunkSize, 0, cz * WORLD.chunkSize);

    const geometry = restoreGeometry(snapshot.terrain);
    const groundMesh = new THREE.Mesh(geometry, worldGroundMaterial);
    groundMesh.receiveShadow = true;
    group.add(groundMesh);

    const trees = snapshot.trees
        ? restoreInstances(snapshot.trees, worldTreeGeometry, worldTreeMaterial)
        : null;
    const trunks = snapshot.trunks
        ? restoreInstances(snapshot.trunks, worldTrunkGeometry, worldTrunkMaterial)
        : null;
    const rocks = snapshot.rocks
        ? restoreInstances(snapshot.rocks, worldRockGeometry, worldRockMaterial)
        : null;
    const natureBatches = restoreNatureModelBatches(snapshot.natureBatches, group);
    const vegetationGroup = group.userData.natureVegetationGroup || null;
    const grass = restoreInstances(snapshot.grass, worldGrassGeometry, worldGrassMaterial);
    if (trees) group.add(trees);
    if (trunks) group.add(trunks);
    if (rocks) group.add(rocks);
    group.add(grass);

    const outcropGeometry = restoreGeometry(snapshot.outcrops);
    const outcrops = new THREE.Mesh(outcropGeometry, worldOutcropMaterial);
    // Match freshly generated chunks: visible geological formations do not
    // cast shadows that can appear detached from the terrain.
    outcrops.castShadow = false;
    outcrops.receiveShadow = true;
    group.add(outcrops);

    const lakeGeometry = restoreGeometry(snapshot.lakes);
    const lakes = new THREE.Mesh(lakeGeometry, worldWaterMaterial);
    lakes.renderOrder = 2;
    group.add(lakes);

    let riverGeometry = null;
    if (snapshot.river) {
        riverGeometry = restoreGeometry(snapshot.river);
        const riverMesh = new THREE.Mesh(riverGeometry, worldRiverMaterial);
        riverMesh.renderOrder = 2;
        group.add(riverMesh);
    }

    const obstacles = snapshot.obstacles.map(item => ({ ...item }));
    for (const obstacle of obstacles) registerWorldObstacle(obstacle);

    // Wildlife is created lazily only for chunks near the player.
    const wildlife = null;
    scene.add(group);
    return { group, cx, cz, geometry, trees, trunks, rocks, natureBatches, vegetationGroup, currentNatureLod: -1, outcrops, outcropGeometry,
        lakes, lakeGeometry, riverGeometry, grass, wildlife, obstacles };
}

async function createWorldChunk(cx, cz) {
    chunkDataCache.beginChunk(cx, cz);
    try {
        return await buildWorldChunk(cx, cz);
    } finally {
        chunkDataCache.endChunk();
    }
}

function saveWorldChunkSnapshot(cx, cz, chunk) {
    const save = () => {
        const snapshot = {
            schema: 4,
            terrain: snapshotGeometry(chunk.geometry),
            trees: chunk.trees ? snapshotInstances(chunk.trees) : null,
            trunks: chunk.trunks ? snapshotInstances(chunk.trunks) : null,
            rocks: chunk.rocks ? snapshotInstances(chunk.rocks) : null,
            natureBatches: snapshotNatureModelBatches(chunk.natureBatches),
            grass: snapshotInstances(chunk.grass),
            outcrops: snapshotGeometry(chunk.outcropGeometry),
            lakes: snapshotGeometry(chunk.lakeGeometry),
            river: chunk.riverGeometry ? snapshotGeometry(chunk.riverGeometry) : null,
            obstacles: chunk.obstacles.map(({ x, z, radius, type }) => ({ x, z, radius, type }))
        };
        void chunkDataCache.setChunk(cx, cz, snapshot);
    };

    // Defer the CPU-side snapshot copies until the browser has idle time.
    // The live chunk remains immediately available for rendering.
    if (typeof requestIdleCallback === "function") {
        requestIdleCallback(save, { timeout: 2500 });
    } else {
        setTimeout(save, 250);
    }
}

async function loadWorldChunk(cx, cz) {
    const cached = await chunkDataCache.getChunk(cx, cz);
    const cachedNatureModelsAvailable =
        !cached?.natureBatches?.length || Boolean(natureAssets);
    if (cached && cached.schema === 4 && cachedNatureModelsAvailable) {
        try {
            return createWorldChunkFromSnapshot(cx, cz, cached);
        } catch (error) {
            console.warn("Cached chunk could not be restored; regenerating.", cx, cz, error);
            void chunkDataCache.deleteChunk(cx, cz);
        }
    }
    const chunk = await createWorldChunk(cx, cz);
    saveWorldChunkSnapshot(cx, cz, chunk);
    return chunk;
}

function disposeWorldChunk(chunk) {
    scene.remove(chunk.group);

    for (const obstacle of chunk.obstacles || []) {
        unregisterWorldObstacle(obstacle);
    }

    chunk.geometry.dispose();

    // Release per-chunk instance buffers and every geometry allocated while
    // building this chunk. Shared world geometries/materials stay alive.
    chunk.trees?.dispose();
    chunk.trunks?.dispose();
    chunk.rocks?.dispose();
    for (const batch of chunk.natureBatches || []) {
        for (const mesh of batch.meshes) mesh.dispose();
    }
    chunk.grass.dispose();
    chunk.outcrops.geometry.dispose();
    chunk.lakeGeometry.dispose();
    chunk.riverGeometry?.dispose();
    disposeWildlifeChunk(chunk.wildlife);
}

function getVisibleWorldBounds() {
    // For an orthographic camera, calculate a conservative world-space
    // footprint directly from the camera's actual view dimensions.
    // Ray/plane intersections were unreliable on this sloped, elevated
    // terrain and could underestimate the visible ground as the player moved.
    const zoom = Math.max(camera.zoom, 0.0001);
    const halfWidth = Math.max(Math.abs(camera.left), Math.abs(camera.right)) / zoom;
    const halfHeight = Math.max(Math.abs(camera.top), Math.abs(camera.bottom)) / zoom;

    // The camera looks diagonally down at the player. Expand the view-plane
    // diagonal to cover its full ground projection and terrain height changes.
    const viewRadius = Math.hypot(halfWidth, halfHeight) * 2.25;
    const safetyMargin = WORLD.chunkSize * 1.25;
    const radius = viewRadius + safetyMargin;

    return {
        minX: cameraTarget.x - radius,
        maxX: cameraTarget.x + radius,
        minZ: cameraTarget.z - radius,
        maxZ: cameraTarget.z + radius
    };
}

// The previous ranges left most loaded chunks at full detail. These shorter
// bands make the reduced tree meshes active much closer to the player.
const NATURE_LOD_DISTANCES = [75, 170, 360];
const WILDLIFE_ACTIVE_RADIUS = 150;
const WILDLIFE_RELEASE_RADIUS = 190;
let nextNatureVisibilityUpdate = 0;
let nextWildlifeChunkSync = 0;

function updateWorldWildlife(now = performance.now()) {
    if (now < nextWildlifeChunkSync) return;
    nextWildlifeChunkSync = now + 750;

    const playerX = player.position.x;
    const playerZ = player.position.z;
    const chunkRadius = WORLD.chunkSize * 0.7072;

    for (const chunk of WORLD.chunks.values()) {
        const dx = chunk.group.position.x - playerX;
        const dz = chunk.group.position.z - playerZ;
        const distance = Math.max(0, Math.hypot(dx, dz) - chunkRadius);

        if (!chunk.wildlife && distance <= WILDLIFE_ACTIVE_RADIUS) {
            chunk.wildlife = createWildlifeChunk(
                chunk.group, chunk.cx, chunk.cz, WORLD.chunkSize, terrainHeight, getBiome
            );
        } else if (chunk.wildlife && distance > WILDLIFE_RELEASE_RADIUS) {
            disposeWildlifeChunk(chunk.wildlife);
            chunk.wildlife = null;
        }
    }
}

function updateNatureChunkVisibility(now = performance.now()) {
    if (now < nextNatureVisibilityUpdate) return;
    nextNatureVisibilityUpdate = now + 250;
    const playerX = player.position.x;
    const playerZ = player.position.z;
    for (const chunk of WORLD.chunks.values()) {
        const dx = chunk.group.position.x - playerX;
        const dz = chunk.group.position.z - playerZ;
        const distance = Math.max(0, Math.hypot(dx, dz) - WORLD.chunkSize * 0.7072);
        const visible = distance < NATURE_LOD_DISTANCES[2];
        if (chunk.vegetationGroup) chunk.vegetationGroup.visible = visible;
        if (chunk.grass) chunk.grass.visible = visible;
        const lod = distance < NATURE_LOD_DISTANCES[0] ? 0
            : distance < NATURE_LOD_DISTANCES[1] ? 1 : 2;
        if (!visible || !natureAssets || lod === chunk.currentNatureLod) continue;
        for (const batch of chunk.natureBatches || []) {
            const templates = natureAssets.get(batch.id + (lod ? ":lod" + lod : ""));
            if (!templates) continue;
            for (let index = 0; index < batch.meshes.length; index++) {
                const mesh = batch.meshes[index];
                const template = templates[index];
                if (!template) continue;
                mesh.geometry = template.geometry;
                mesh.material = template.material;
                mesh.castShadow = lod === 0 && batch.id.toLowerCase().includes("tree");
            }
            batch.lod = lod;
        }
        chunk.currentNatureLod = lod;
    }
}

function updateWorld(frameDelta = 0) {
    updateNatureChunkVisibility();
    updateWorldWildlife();
    const bounds = getVisibleWorldBounds();
    if (!bounds) return;
    const size = WORLD.chunkSize;
    const half = size / 2;
    const playerChunkX = Math.round(player.position.x / size);
    const playerChunkZ = Math.round(player.position.z / size);
    const minChunkX = Math.min(Math.floor((bounds.minX + half) / size), playerChunkX - WORLD.loadRadius);
    const maxChunkX = Math.max(Math.floor((bounds.maxX + half) / size), playerChunkX + WORLD.loadRadius);
    const minChunkZ = Math.min(Math.floor((bounds.minZ + half) / size), playerChunkZ - WORLD.loadRadius);
    const maxChunkZ = Math.max(Math.floor((bounds.maxZ + half) / size), playerChunkZ + WORLD.loadRadius);
    const boundsKey = [minChunkX, maxChunkX, minChunkZ, maxChunkZ].join(":");
    if (WORLD.lastBoundsKey !== boundsKey) {
        WORLD.lastBoundsKey = boundsKey;
        const pending = [];
        for (let cz = minChunkZ; cz <= maxChunkZ; cz++) {
            for (let cx = minChunkX; cx <= maxChunkX; cx++) {
                const key = chunkKey(cx, cz);
                if (WORLD.chunks.has(key)) continue;
                const dx = cx * size - player.position.x;
                const dz = cz * size - player.position.z;
                pending.push({ cx, cz, distanceSq: dx * dx + dz * dz });
            }
        }
        pending.sort((left, right) => left.distanceSq - right.distanceSq);
        WORLD.pendingChunkBuilds = pending;
        WORLD.pendingChunkBuildIndex = 0;
        const unloadMinX = Math.min(minChunkX, playerChunkX - WORLD.unloadRadius);
        const unloadMaxX = Math.max(maxChunkX, playerChunkX + WORLD.unloadRadius);
        const unloadMinZ = Math.min(minChunkZ, playerChunkZ - WORLD.unloadRadius);
        const unloadMaxZ = Math.max(maxChunkZ, playerChunkZ + WORLD.unloadRadius);
        for (const [key, chunk] of WORLD.chunks) {
            const coords = key.split(",").map(Number);
            const cx = coords[0], cz = coords[1];
            if (cx < unloadMinX || cx > unloadMaxX || cz < unloadMinZ || cz > unloadMaxZ) {
                disposeWorldChunk(chunk);
                WORLD.chunks.delete(key);
            }
        }
    }
    // Throttle synchronous mesh construction; even one chunk can be expensive.
    const now = performance.now();
    const next = WORLD.pendingChunkBuilds[WORLD.pendingChunkBuildIndex];
    // Continue filling the visible footprint even when rendering slows.
    // Pausing chunk construction at low FPS leaves the camera looking past
    // the loaded terrain and exposes the far/bottom chunk boundary.
    if (next && now >= WORLD.nextChunkBuildAt) {
        WORLD.pendingChunkBuildIndex++;
        const key = chunkKey(next.cx, next.cz);
        if (!WORLD.chunks.has(key) && !WORLD.loadingChunkKeys.has(key)) {
            WORLD.loadingChunkKeys.add(key);
            void loadWorldChunk(next.cx, next.cz).then(chunk => {
                const currentBounds = getVisibleWorldBounds();
                const halfSize = WORLD.chunkSize / 2;
                const withinView = currentBounds &&
                    next.cx >= Math.floor((currentBounds.minX + halfSize) / WORLD.chunkSize) &&
                    next.cx <= Math.floor((currentBounds.maxX + halfSize) / WORLD.chunkSize) &&
                    next.cz >= Math.floor((currentBounds.minZ + halfSize) / WORLD.chunkSize) &&
                    next.cz <= Math.floor((currentBounds.maxZ + halfSize) / WORLD.chunkSize);
                const playerChunkX = Math.round(player.position.x / WORLD.chunkSize);
                const playerChunkZ = Math.round(player.position.z / WORLD.chunkSize);
                const withinRetention = Math.abs(next.cx - playerChunkX) <= WORLD.unloadRadius &&
                    Math.abs(next.cz - playerChunkZ) <= WORLD.unloadRadius;
                if (!withinView && !withinRetention) {
                    disposeWorldChunk(chunk);
                } else if (!WORLD.chunks.has(key)) {
                    WORLD.chunks.set(key, chunk);
                } else {
                    disposeWorldChunk(chunk);
                }
            }).catch(async error => {
                console.error("World chunk load failed; retrying with procedural generation.", key, error);
                try {
                    const chunk = await createWorldChunk(next.cx, next.cz);
                    WORLD.chunks.set(key, chunk);
                    saveWorldChunkSnapshot(next.cx, next.cz, chunk);
                } catch (buildError) {
                    console.error("Procedural chunk generation failed.", key, buildError);
                }
            }).finally(() => WORLD.loadingChunkKeys.delete(key));
        }
        WORLD.nextChunkBuildAt = now + (WORLD.initialChunksReady ? 180 : 100);
    }
    if (WORLD.pendingChunkBuildIndex >= WORLD.pendingChunkBuilds.length) {
        WORLD.pendingChunkBuilds = [];
        WORLD.pendingChunkBuildIndex = 0;
    }
}
/* =========================================================
   PLAYER CHARACTER
   ========================================================= */

const player = new THREE.Group();
scene.add(player);

// No procedural character or outfit fallback is rendered.
// If a character GLB fails to load, leave the player model absent and report the error.

let playerAnimationMixer = null;
let playerAnimationLibrary = null;
let playerAnimationActions = new Map();
let playerAttackHeld = false;
let playerAttackTarget = null;
let playerAttackNextAt = 0;
let playerAttackAnimationName = null;
let playerUpperBodyAttackAction = null;
let playerAttackAnimationPlaying = false;
let playerAttackHitApplied = false;

let activePlayerAction = null;
let playerModelLoaded = false;
let playerVisualRoot = null;
let playerModelRoot = null;
let equippedOutfitMeshes = [];
let equippedOutfitHiddenMeshes = [];
let equippedOutfitAnimationMixer = null;
let equippedOutfitAnimationActions = new Map();
let equippedOutfitUpperBodyAttackAction = null;
let activeEquippedOutfitAction = null;
let peasantOutfitLoadPromise = null;
let outfitCatalogLoadPromise = null;
let itemCatalogLoadPromise = null;
let equippedOutfitBodyMeshes = [];
let equippedWeaponRoot = null;
let equippedWeaponBone = null;
const weaponAssetPromises = new Map();

const PLAYER_MODEL_PATHS = {
    human: {
        male: "../public/assets/models/races/Human_Male.glb",
        female: "../public/assets/models/races/Human_Female.glb"
    },
    elf: {
        male: "../public/assets/models/races/Elf_Male_Modular.glb",
        female: "../public/assets/models/races/Elf_Female.glb"
    },
    darkelf: {
        male: "../public/assets/models/races/DarkElf_Male.glb",
        female: "../public/assets/models/races/DarkElf_Female.glb"
    },
    orc: {
        male: "../public/assets/models/races/Orc_Male.glb",
        female: "../public/assets/models/races/Orc_Female.glb"
    }
};

function getPlayerModelSelection(character) {
    const raceId = String(character?.raceId || "human").toLowerCase();
    const race = PLAYER_MODEL_PATHS[raceId] ? raceId : "human";
    const genderValue = String(
        character?.genderId || character?.gender || character?.sex || "male"
    ).toLowerCase();
    const gender = ["female", "f", "woman"].includes(genderValue) ? "female" : "male";
    return { race, gender, path: PLAYER_MODEL_PATHS[race][gender] };
}

function getCharacterAppearance(character, raceId) {
    const raceDefinition = (playerRaces.races || []).find(item => item.id === raceId);
    const palette = raceDefinition?.appearance || {};
    const skinOptions = Array.isArray(palette.skinTones) ? palette.skinTones : [];
    const hairOptions = Array.isArray(palette.hairColors) ? palette.hairColors : [];
    const saved = character?.appearance || {};
    const skinTone = skinOptions.find(item => item.id === saved.skinToneId)
        || skinOptions.find(item => item.id === palette.defaultSkinTone) || skinOptions[0];
    const hairColor = hairOptions.find(item => item.id === saved.hairColorId)
        || hairOptions.find(item => item.id === palette.defaultHairColor) || hairOptions[0];
    return { skinTone, hairColor };
}

function applyCharacterAppearance(model, character, raceId) {
    const appearance = getCharacterAppearance(character, raceId);
    const isDarkElf = String(raceId || "").toLowerCase() === "darkelf";

    const tintMesh = (mesh, color, neutralizeTexture = false) => {
        if (!color || !mesh.material) return;
        const sources = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const materials = sources.map(source => {
            const material = source.clone();
            if (material.color) material.color.set(color);

            // Dark Elf source textures contain warm/orange baked colors.
            // Convert only the sampled base-color contribution to luminance
            // in the shader, then let the selected palette color tint it.
            // This preserves texture shading/detail and leaves normal,
            // roughness, AO and alpha maps untouched.
            if (neutralizeTexture && material.map && !material.userData.darkElfNeutralized) {
                material.onBeforeCompile = shader => {
                    const mapChunk = "#include <map_fragment>";
                    const neutralMapChunk = `
                        vec3 swarmlordBaseTint = diffuseColor.rgb;
                        ${mapChunk}
                        vec3 swarmlordTextureColor = diffuseColor.rgb /
                            max(swarmlordBaseTint, vec3(0.0001));
                        float swarmlordTextureLuma = dot(
                            swarmlordTextureColor,
                            vec3(0.2126, 0.7152, 0.0722)
                        );
                        diffuseColor.rgb = swarmlordBaseTint *
                            vec3(swarmlordTextureLuma);
                    `;
                    shader.fragmentShader = shader.fragmentShader.replace(
                        mapChunk,
                        neutralMapChunk
                    );
                };
                material.customProgramCacheKey = () => "swarmlord-darkelf-neutral-basecolor-v1";
                material.userData.darkElfNeutralized = true;
            }

            material.needsUpdate = true;
            return material;
        });
        mesh.material = Array.isArray(mesh.material) ? materials : materials[0];
    };

    model.traverse(object => {
        if (!object.isMesh) return;
        const name = String(object.name || "").toLowerCase();
        if (name.includes("body")) {
            tintMesh(object, appearance.skinTone?.color, isDarkElf);
        } else if (name.includes("hair")) {
            tintMesh(object, appearance.hairColor?.color, isDarkElf);
        }
    });
}

async function loadPlayerModel() {
    const loader = new GLTFLoader();
    const selection = getPlayerModelSelection(activeCharacter);
    console.info("Loading the 3D player model from the active server character.", {
        characterId: activeCharacter?.id ?? null,
        characterName: activeCharacter?.name ?? null,
        raceId: activeCharacter?.raceId ?? null,
        genderId: activeCharacter?.genderId ?? activeCharacter?.gender ?? "male",
        model: selection.path
    });
    const modelUrl = new URL(selection.path, import.meta.url);
    const animationUrl = new URL("../public/assets/models/animations/UAL1_Standard.glb", import.meta.url);

    try {
        // The animation source is loaded once and shared by the selected player model.
        const [modelAsset, animationAsset] = await Promise.all([
            loader.loadAsync(modelUrl.href),
            playerAnimationLibrary
                ? Promise.resolve(playerAnimationLibrary)
                : loader.loadAsync(animationUrl.href)
        ]);

        if (!modelAsset.scene || !animationAsset.animations?.length) {
            throw new Error("The selected character or UAL1 animation library is missing required GLTF data.");
        }
        playerAnimationLibrary = animationAsset;

        const model = modelAsset.scene;
        if (selection.race === "elf" && selection.gender === "male") {
            const modularParts = new Set();
            model.traverse(object => {
                if (object.isSkinnedMesh) modularParts.add(object.name);
            });
            const requiredParts = [
                "Elf_Male_Body",
                "Elf_Male_Eyes",
                "Elf_Male_Hair",
                "Elf_Male_Head",
                "Elf_Male_Horns"
            ];
            const missingParts = requiredParts.filter(name => !modularParts.has(name));
            if (missingParts.length) {
                throw new Error(
                    "Elf Male modular model is missing required meshes: " +
                    missingParts.join(", ") + ". Found: " + Array.from(modularParts).join(", ")
                );
            }
            console.info("Elf Male modular meshes verified.", Array.from(modularParts));
        }
        applyCharacterAppearance(model, activeCharacter, selection.race);
        model.updateMatrixWorld(true);
        const bounds = new THREE.Box3().setFromObject(model);
        const size = bounds.getSize(new THREE.Vector3());
        const center = bounds.getCenter(new THREE.Vector3());

        if (!Number.isFinite(size.y) || size.y <= 0.01) {
            throw new Error(selection.race + " " + selection.gender + " model has invalid dimensions.");
        }

        // Normalize all six source models to the same two-world-unit player height.
        const targetHeight = 2.0;
        const scale = targetHeight / size.y;
        const visualRoot = new THREE.Group();
        visualRoot.scale.setScalar(scale);
        // Keep the imported model's native forward axis. The player root is
        // already rotated to match movement; an extra half-turn reverses the model.
        visualRoot.position.set(
            -center.x * scale,
            -bounds.min.y * scale,
            -center.z * scale
        );
        visualRoot.add(model);

        model.traverse(object => {
            if (!object.isMesh) return;
            object.castShadow = true;
            object.receiveShadow = true;
            object.frustumCulled = true;
            if (object.material) {
                const materials = Array.isArray(object.material) ? object.material : [object.material];
                for (const material of materials) {
                    if ("side" in material) material.side = THREE.DoubleSide;
                }
            }
        });

        player.add(visualRoot);
        playerVisualRoot = visualRoot;
        playerModelRoot = model;

        playerAnimationMixer = new THREE.AnimationMixer(model);
        playerAnimationMixer.addEventListener("finished", event => {
            if (event.action === playerAnimationActions.get("Jump_Start") && playerJumpAnimationPhase === "start") {
                playerJumpAnimationPhase = "air";
            } else if (event.action === playerAnimationActions.get("Jump_Land") && playerJumpAnimationPhase === "land") {
                playerJumpAnimationPhase = "";
            } else if (event.action === playerAnimationActions.get("Crouch_Enter")) {
                playerCrouchAnimationTransition = "";
            } else if (event.action === playerAnimationActions.get("Crouch_Exit")) {
                playerCrouchAnimationTransition = "";
            } else if (event.action === playerUpperBodyAttackAction) {
                playerAttackAnimationPlaying = false;
                if (!playerAttackHeld) playerAttackTarget = null;
            }
        });
        playerAnimationActions.clear();
        for (const clip of animationAsset.animations) {
            playerAnimationActions.set(clip.name, playerAnimationMixer.clipAction(clip));
        }

        playerAttackAnimationName = [
            "Sword_Attack",
            "Punch_Cross",
            "Punch_Jab"
        ].find(name => playerAnimationActions.has(name))
            || [...playerAnimationActions.keys()].find(name =>
                /attack|melee|slash|swing|strike/i.test(name)
            )
            || null;

        // Build a masked attack clip containing only upper-body bone tracks.
        // Locomotion remains the full-body base action, so its leg tracks keep
        // evaluating while this action layers over the spine and arms.
        playerUpperBodyAttackAction = null;
        if (playerAttackAnimationName) {
            const sourceAttackClip = playerAnimationActions.get(playerAttackAnimationName).getClip();
            const upperBodyTrackPattern = /spine|chest|neck|head|clavicle|shoulder|arm|forearm|elbow|wrist|hand|finger|thumb/i;
            const upperBodyTracks = sourceAttackClip.tracks.filter(track => {
                try {
                    const parsed = THREE.PropertyBinding.parseTrackName(track.name);
                    const nodeName = String(parsed.nodeName || "");
                    const bone = model.getObjectByName(nodeName);
                    return Boolean(bone?.isBone && upperBodyTrackPattern.test(nodeName));
                } catch {
                    return false;
                }
            });
            if (upperBodyTracks.length) {
                const upperBodyClip = new THREE.AnimationClip(
                    sourceAttackClip.name + "_UpperBody",
                    sourceAttackClip.duration,
                    upperBodyTracks.map(track => track.clone())
                );
                playerUpperBodyAttackAction = playerAnimationMixer.clipAction(upperBodyClip);
                console.info("Upper-body attack mask created.", {
                    sourceClip: sourceAttackClip.name,
                    includedTracks: upperBodyTracks.length,
                    totalTracks: sourceAttackClip.tracks.length
                });
            } else {
                console.warn("The attack clip had no matching upper-body bone tracks. Check the character skeleton and UAL1 track names.", {
                    sourceClip: sourceAttackClip.name,
                    sampleTracks: sourceAttackClip.tracks.slice(0, 12).map(track => track.name)
                });
            }
        } else {
            console.warn("No melee attack clip was found in the loaded animation library; weapon damage will still resolve while the left button is held.");
        }

        const idleAction = playerAnimationActions.get("Idle_Loop");
        const walkAction = playerAnimationActions.get("Walk_Loop");
        const jogAction = playerAnimationActions.get("Jog_Fwd_Loop");
        if (!idleAction || (!walkAction && !jogAction)) {
            throw new Error("UAL1 is missing the required idle or locomotion animations.");
        }

        idleAction.play();
        activePlayerAction = idleAction;
        playerModelLoaded = true;
        if (activeCharacter?.equipment?.outfit) void applyEquippedOutfit();
        if (activeCharacter?.equipment?.weapon) {
            void applyEquippedWeapon().catch(error => console.error("Could not restore equipped weapon.", error));
        }

        console.info("Quaternius player character loaded.", {
            race: selection.race,
            gender: selection.gender,
            source: selection.path,
            sourceHeight: Number(size.y.toFixed(3)),
            normalizedHeight: targetHeight,
            animationClips: animationAsset.animations.length,
            locomotion: [walkAction?.getClip().name, jogAction?.getClip().name].filter(Boolean)
        });
    } catch (error) {
        console.error("Quaternius player character failed to load; using the fallback player model.", error);
    }
}

let playerJumpAnimationPhase = "";
let playerCrouchAnimationTransition = "";

function playEquippedOutfitAnimation(name, options = {}) {
    const action = equippedOutfitAnimationActions.get(name);
    if (!action) return false;
    if (action === activeEquippedOutfitAction && !options.restart) return true;

    action.reset();
    action.enabled = true;
    action.setEffectiveTimeScale(1);
    action.setEffectiveWeight(1);
    if (options.once) {
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
    } else {
        action.setLoop(THREE.LoopRepeat, Infinity);
        action.clampWhenFinished = false;
    }
    action.fadeIn(options.fade ?? 0.16).play();
    activeEquippedOutfitAction?.fadeOut(options.fade ?? 0.16);
    activeEquippedOutfitAction = action;
    return true;
}

function playEquippedOutfitUpperBodyAttack() {
    const action = equippedOutfitUpperBodyAttackAction;
    if (!action) return false;
    action.reset();
    action.enabled = true;
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.setEffectiveTimeScale(1);
    action.setEffectiveWeight(1);
    action.fadeIn(0.08).play();
    return true;
}

function playPlayerAnimation(name, options = {}) {
    const action = playerAnimationActions.get(name);
    if (!action) return false;
    if (action === activePlayerAction && !options.restart) return true;

    action.reset();
    action.enabled = true;
    action.setEffectiveTimeScale(1);
    action.setEffectiveWeight(1);
    if (options.once) {
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
    } else {
        action.setLoop(THREE.LoopRepeat, Infinity);
        action.clampWhenFinished = false;
    }
    action.fadeIn(options.fade ?? 0.16).play();
    activePlayerAction?.fadeOut(options.fade ?? 0.16);
    activePlayerAction = action;
    playEquippedOutfitAnimation(name, options);
    return true;
}

function playUpperBodyAttack() {
    const action = playerUpperBodyAttackAction;
    if (!action) return false;
    action.reset();
    action.enabled = true;
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.setEffectiveTimeScale(1);
    action.setEffectiveWeight(1);
    action.fadeIn(0.08).play();
    playEquippedOutfitUpperBodyAttack();
    gameSounds.playSwing(false);
    playerAttackAnimationPlaying = true;
    return true;
}

function updatePlayerAnimation(delta) {
    if (!playerAnimationMixer || !playerModelLoaded) return;

    const walkAction = playerAnimationActions.get("Walk_Loop");
    const jogAction = playerAnimationActions.get("Jog_Fwd_Loop");
    const sprintAction = playerAnimationActions.get("Sprint_Loop");
    const idleAction = playerAnimationActions.get("Idle_Loop");
    const crouchIdle = playerAnimationActions.get("Crouch_Idle_Loop");
    const crouchWalk = playerAnimationActions.get("Crouch_Fwd_Loop");

    let desiredName;
    let oneShot = false;

    const attackAction = playerUpperBodyAttackAction;
    if (playerJumpAnimationPhase && playerAttackAnimationPlaying) {
        attackAction?.fadeOut(0.08);
        equippedOutfitUpperBodyAttackAction?.fadeOut(0.08);
        playerAttackAnimationPlaying = false;
        playerAttackTarget = null;
    }
    if (playerAttackHeld && !playerAttackAnimationPlaying && attackAction &&
        elapsedTime >= playerAttackNextAt && playerJumpAnimationPhase === "") {
        const attackDuration = Math.max(0.35, attackAction.getClip().duration);
        const attackSpeed = THREE.MathUtils.clamp(
            Number(activeCharacter?.stats?.attackSpeed) || 1,
            0.75,
            1.5
        );
        playerAttackHitApplied = false;
        if (playUpperBodyAttack()) {
            playerAttackNextAt = elapsedTime + attackDuration + (0.18 / attackSpeed);
        }
    }

    if (playerJumpAnimationPhase === "start") {
        desiredName = playerAnimationActions.has("Jump_Start") ? "Jump_Start" : "Jump_Loop";
        oneShot = desiredName === "Jump_Start";
    } else if (playerJumpAnimationPhase === "air") {
        desiredName = "Jump_Loop";
    } else if (playerJumpAnimationPhase === "land") {
        desiredName = "Jump_Land";
        oneShot = true;
    } else if (playerCrouchAnimationTransition && playerAnimationActions.has(playerCrouchAnimationTransition)) {
        desiredName = playerCrouchAnimationTransition;
        oneShot = true;
    } else if (playerIsCrouching) {
        desiredName = playerIsMoving
            ? (playerAnimationActions.has("Crouch_Fwd_Loop") ? "Crouch_Fwd_Loop" : "Crouch_Idle_Loop")
            : "Crouch_Idle_Loop";
    } else if (playerIsMoving && playerIsSprinting) {
        desiredName = sprintAction ? "Sprint_Loop" : (jogAction ? "Jog_Fwd_Loop" : "Walk_Loop");
    } else if (playerIsMoving) {
        desiredName = walkAction ? "Walk_Loop" : "Jog_Fwd_Loop";
    } else {
        desiredName = "Idle_Loop";
    }

    // If a specific optional clip is absent, fall back to the closest available
    // animation rather than reverting to a procedural pose or model scaling.
    if (!playerAnimationActions.has(desiredName)) {
        desiredName = playerIsCrouching
            ? (crouchIdle ? "Crouch_Idle_Loop" : "Idle_Loop")
            : (playerIsMoving ? (walkAction ? "Walk_Loop" : "Idle_Loop") : "Idle_Loop");
        oneShot = false;
    }

    const nextAction = playerAnimationActions.get(desiredName);
    if (nextAction && nextAction !== activePlayerAction) {
        playPlayerAnimation(desiredName, { once: oneShot, fade: 0.14 });
    }

    if (activePlayerAction) {
        const isSprint = activePlayerAction === sprintAction || activePlayerAction === jogAction;
        const baseSpeed = activePlayerAction === sprintAction ? 8.5
            : activePlayerAction === jogAction ? 6.5
            : activePlayerAction === walkAction ? 3.5
            : activePlayerAction === crouchWalk ? 2.0 : 1;
        if (!oneShot && playerIsMoving) {
            activePlayerAction.timeScale = THREE.MathUtils.clamp(currentPlayerMoveSpeed / baseSpeed, 0.65, 1.8);
        } else if (!oneShot) {
            activePlayerAction.timeScale = 1;
        }
    }

    if (activeEquippedOutfitAction && activePlayerAction) {
        activeEquippedOutfitAction.timeScale = activePlayerAction.timeScale;
    }
    if (playerAttackAnimationPlaying && !playerAttackHitApplied && attackAction) {
        const hitPoint = attackAction.getClip().duration * 0.42;
        if (attackAction.time >= hitPoint) {
            playerAttackHitApplied = true;
            const animal = playerAttackTarget?.animal;
            if (animal && animal.health > 0) {
                const playerAttack = Math.max(1, Number(activeCharacter?.stats?.attack) || 10);
                animal.health = Math.max(0, animal.health - playerAttack * 0.36);
                if (animal.health <= 0) {
                    gameSounds.playCreatureDeath();
                    playerAttackTarget = null;
                } else {
                    gameSounds.playCreatureHurt();
                }
            }
        }
    }
    playerAnimationMixer.update(delta);
    equippedOutfitAnimationMixer?.update(delta);
}

player.position.set(0, terrainHeight(0, 0), 0);

// Temporary guaranteed water test pond.
// Independent of natural basin generation and chunk loading.
const worldWaterTestGeometry = new THREE.CircleGeometry(8.8, 64);
worldWaterTestGeometry.rotateX(-Math.PI / 2);

const worldWaterTestPond = new THREE.Mesh(
    worldWaterTestGeometry,
    worldWaterMaterial
);

worldWaterTestPond.position.set(
    WATER_BASIN_X,
    WATER_BASIN_LEVEL,
    WATER_BASIN_Z
);

worldWaterTestPond.renderOrder = 3;
worldWaterTestPond.castShadow = false;
worldWaterTestPond.receiveShadow = false;
scene.add(worldWaterTestPond);

const worldEnvironment = createWorldEnvironment({
    scene,
    ambientFillLight,
    hemisphereLight,
    sunlight,
    waterMaterial: worldWaterMaterial,
    waterMesh: worldWaterTestPond,
    treeWindUniforms
});

/* =========================================================
   MINION ARMY
   ========================================================= */

// Species-specific silhouettes stay GPU-instanced: one draw call per species,
// rather than one Three.js object per creature.
const minionRenderers = new Map();
const minionRendererDefinitions = {
    bug: {
        geometry: createProceduralMinionGeometry("bug"),
        color: 0x8d9a55,
        baseScale: [1.18, 0.82, 1.42],
        vertexColors: true
    },
    spider: {
        geometry: createProceduralMinionGeometry("spider"),
        color: 0x55445f,
        baseScale: [1.18, 0.82, 1.18],
        vertexColors: true
    },
    crow: {
        geometry: createProceduralMinionGeometry("crow"),
        color: 0x252a30,
        baseScale: [1.0, 0.92, 1.0],
        vertexColors: true
    },
    wolf: {
        geometry: createProceduralMinionGeometry("wolf"),
        color: 0x9a8870,
        baseScale: [1.0, 0.95, 1.25],
        vertexColors: true
    },
};
for (const [typeId, definition] of Object.entries(minionRendererDefinitions)) {
    const mesh = new THREE.InstancedMesh(
        definition.geometry,
        new THREE.MeshStandardMaterial({
            color: 0xffffff,
            roughness: 0.92,
            vertexColors: Boolean(definition.vertexColors)
        }),
        CONFIG.maxMinions
    );
    mesh.count = 0;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    scene.add(mesh);
    minionRenderers.set(typeId, { mesh, ...definition, used: 0, colorKeys: [], pickIndices: [] });
}
let minionSpawnGroups = [];

// Stage colors are stored in minion-types.json. Each stage gets its own
// exact instance color while retaining one instanced draw call per species.
const minionStageColorCache = new Map();
function getMinionStageColor(minion, renderer) {
    const key = (minion?.type || "") + ":" + (minion?.stageId || "");
    if (!minionStageColorCache.has(key)) {
        const type = (minionDefinitions?.types || []).find(item => item.id === minion?.type);
        const stage = type?.stages?.find(item => item.id === minion?.stageId);
        minionStageColorCache.set(
            key,
            new THREE.Color(stage?.color || renderer.color || 0xffffff)
        );
    }
    return minionStageColorCache.get(key);
}

let selectedMinionInstance = -1;

const minionPositions = [];

// Every active minion has an individual identity and persistent gameplay data.
// The roster is separate from transient movement/rendering state.
const minionRoster = new MinionRoster(DEFAULT_SWARM);
// Stable render/simulation slot mapping. Entity IDs are never inferred from array indices.
let activeMinions = [];
const minionSlotById = new Map();

const MINION_AWARENESS = {
    speed: 13.5,
    lookAhead: 8.5,
    sensorWidth: 1.65,
    bodyRadius: 0.38,
    turnRate: 8.5,
    obstacleMargin: 0.55,
    waterCenterX: 0,
    waterCenterZ: 45,
    waterRadius: 10
};

for (let i = 0; i < CONFIG.maxMinions; i++) {
    const angle = i * 2.399963229728653;
    const radius = 3 + Math.sqrt(i) * 0.75;
    minionPositions.push({
        angle,
        radius,
        phase: Math.random() * Math.PI * 2,
        x: Math.cos(angle) * radius,
        z: Math.sin(angle) * radius,
        vx: 0,
        vz: 0,
        heading: angle + Math.PI,
        steerX: 0,
        steerZ: 0,
        hasSteering: false,
        collisionFrames: 0,
        detourX: 0,
        detourZ: 0,
        detourUntil: 0,
        groundY: 0,
        groundSampleX: 0,
        groundSampleZ: 0,
        hasGroundSample: false,
        lastWaterRippleFrame: -1000,
        initialized: false
    });
}

function minionIsBlocked(x, z, radius = MINION_AWARENESS.bodyRadius) {
    // Query the spatial grid directly. Avoid allocating a temporary obstacle
    // array for every sensor and movement collision check.
    const range = radius + 3;
    const minX = Math.floor((x - range) / OBSTACLE_CELL_SIZE);
    const maxX = Math.floor((x + range) / OBSTACLE_CELL_SIZE);
    const minZ = Math.floor((z - range) / OBSTACLE_CELL_SIZE);
    const maxZ = Math.floor((z + range) / OBSTACLE_CELL_SIZE);

    for (let gx = minX; gx <= maxX; gx++) {
        const column = WORLD.obstacleGrid.get(gx);
        if (!column) continue;
        for (let gz = minZ; gz <= maxZ; gz++) {
            const bucket = column.get(gz);
            if (!bucket) continue;

            for (const obstacle of bucket) {
                const combined = obstacle.radius + radius;
                const dx = x - obstacle.x;
                const dz = z - obstacle.z;

                if (Math.abs(dx) > combined + 1 || Math.abs(dz) > combined + 1) continue;
                if (dx * dx + dz * dz < combined * combined) return true;
            }
        }
    }

    return false;
}

function minionAvoidance(data, desiredX, desiredZ, intelligence = 5) {
    intelligence = THREE.MathUtils.clamp(Number(intelligence) || 5, 1, 10);
    const desiredLength = Math.hypot(desiredX, desiredZ);
    if (desiredLength < 0.0001) {
        data.steerX = 0;
        data.steerZ = 0;
        data.hasSteering = true;
        return;
    }

    const dx = desiredX / desiredLength;
    const dz = desiredZ / desiredLength;
    const look = MINION_AWARENESS.lookAhead * (0.7 + intelligence * 0.06);
    const sideX = -dz;
    const sideZ = dx;

    let steerX = dx;
    let steerZ = dz;

    // Stagger the three forward feelers across minions without allocating
    // temporary arrays or feeler objects.
    for (let feeler = 0; feeler < (intelligence <= 3 ? 1 : 3); feeler++) {
        let feelerX = dx;
        let feelerZ = dz;
        let weight = 1.0;

        if (feeler === 1) {
            feelerX = dx * 0.78 + sideX * 0.62;
            feelerZ = dz * 0.78 + sideZ * 0.62;
            weight = 0.72;
        } else if (feeler === 2) {
            feelerX = dx * 0.78 - sideX * 0.62;
            feelerZ = dz * 0.78 - sideZ * 0.62;
            weight = 0.72;
        }

        // Three evenly spaced samples retain near/mid/far obstacle
        // awareness while reducing spatial-grid queries by 40 percent.
        for (let step = 1; step <= 3; step++) {
            const distance = look * step / 3;
            const sx = data.x + feelerX * distance;
            const sz = data.z + feelerZ * distance;

            if (!minionIsBlocked(sx, sz)) continue;

            const strength = weight * (1.15 - distance / (look * 1.35));
            steerX += -feelerX * strength + sideX * Math.sign(
                (data.x + sideX * 1.5) - sx
            ) * strength * 0.45;
            steerZ += -feelerZ * strength + sideZ * Math.sign(
                (data.z + sideZ * 1.5) - sz
            ) * strength * 0.45;
            break;
        }
    }

    if (minionIsBlocked(data.x + dx * 2.2, data.z + dz * 2.2)) {
        const leftClear = !minionIsBlocked(data.x + (dx + sideX) * 2.8, data.z + (dz + sideZ) * 2.8);
        const rightClear = !minionIsBlocked(data.x + (dx - sideX) * 2.8, data.z + (dz - sideZ) * 2.8);
        if (leftClear !== rightClear) {
            const sign = leftClear ? 1 : -1;
            steerX += sideX * sign * 1.8;
            steerZ += sideZ * sign * 1.8;
        }
    }

    const length = Math.hypot(steerX, steerZ) || 1;
    data.steerX = steerX / length;
    data.steerZ = steerZ / length;
    data.hasSteering = true;
}
function applyMinionSpawnProfile(minion, slot) {
    const validGroups = minionSpawnGroups
        .map(group => ({
            typeId: group.typeId,
            stageId: group.stageId,
            quantity: Math.max(0, Math.floor(Number(group.quantity) || 0))
        }))
        .filter(group => group.quantity > 0);
    const groups = validGroups.length ? validGroups : [{
        typeId: minionSpawnGroups[0]?.typeId || "bug",
        stageId: minionSpawnGroups[0]?.stageId || "",
        quantity: 1
    }];
    const cycleLength = groups.reduce((sum, group) => sum + group.quantity, 0);
    let position = slot % cycleLength;
    let selectedGroup = groups[0];
    for (const group of groups) {
        if (position < group.quantity) {
            selectedGroup = group;
            break;
        }
        position -= group.quantity;
    }

    const type = (minionDefinitions.types || []).find(item => item.id === selectedGroup.typeId);
    if (!type) throw new Error("Cannot spawn minion: unknown minion type " + selectedGroup.typeId);
    const stage = type.stages?.find(item => item.id === selectedGroup.stageId) || type.stages?.[0];
    if (!stage) throw new Error("Cannot spawn minion: no stages defined for " + type.id);

    minion.type = type.id;
    minion.stageId = stage.id;
    minion.evolutionTier = Number(stage.order) || 1;
    if (stage.stats) {
        minion.stats.maxHp = Number(stage.stats.maxHp) || minion.stats.maxHp;
        minion.stats.hp = minion.stats.maxHp;
        minion.stats.attack = Number(stage.stats.attack) || minion.stats.attack;
        minion.stats.defense = Number(stage.stats.defense) || minion.stats.defense;
        minion.stats.speed = Number(stage.stats.speed) || minion.stats.speed;
    }
    minion.abilities = Array.isArray(stage.abilities) ? [...stage.abilities] : [];
}

function setMinionCount(count) {
    currentMinionCount = THREE.MathUtils.clamp(
        Math.floor(count),
        0,
        CONFIG.maxMinions
    );
    renderPipeline.setCrowdLoad(currentMinionCount);

    for (const renderer of minionRenderers.values()) { renderer.used = 0; renderer.mesh.count = 0; }
    const previousCount = minionRoster.minions.size;
    minionRoster.ensureCount(currentMinionCount);
    const rosterValues = Array.from(minionRoster.minions.values());
    for (let slot = previousCount; slot < currentMinionCount; slot++) {
        const minion = rosterValues[slot];
        if (minion) applyMinionSpawnProfile(minion, slot);
    }
    while (minionRoster.minions.size > currentMinionCount) {
        const lastId = Array.from(minionRoster.minions.keys()).pop();
        minionRoster.minions.delete(lastId);
    }
    activeMinions = Array.from(minionRoster.minions.values());
    minionSlotById.clear();
    activeMinions.forEach((minion, slot) => minionSlotById.set(minion.id, slot));
    if (selectedMinionInstance >= currentMinionCount) selectedMinionInstance = -1;
    refreshOrganization();

    const label = document.getElementById("minion-count");

    if (label) {
        label.textContent = currentMinionCount.toLocaleString();
    }

    updateMinionMatrices();
}

const minionMatrixObject = new THREE.Object3D();

// Viewport controls are intentionally split by mouse button:
// left mouse controls the player; right mouse issues orders to the minion swarm.
const minionPickPointer = new THREE.Vector2();
const commandPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const commandRaycaster = new THREE.Raycaster();
const projectedTarget = new THREE.Vector3();
const commandWheel = document.getElementById("minion-command-wheel");
let commandWheelTarget = null;
let commandWheelGroundPoint = null;

function pickWildlifeTarget(clientX, clientY, threshold = 52) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    let nearest = null;
    let nearestDistanceSq = threshold * threshold;
    for (const chunk of WORLD.chunks.values()) {
        // Wildlife is stored in a Map keyed by species ID. The old deer/rabbit
        // property lookup never visited this Map, so no animal could be hit.
        for (const herd of chunk.wildlife?.herds?.values() || []) {
            for (const animal of herd.records || []) {
                if (!animal || animal.health <= 0 || !animal.model?.root?.visible) continue;
                const targetHeight = Math.max(0.35, (animal.model.height || 1) * 0.58);
                projectedTarget.set(
                    chunk.group.position.x + animal.x,
                    animal.y + targetHeight,
                    chunk.group.position.z + animal.z
                ).project(camera);
                if (projectedTarget.z < -1 || projectedTarget.z > 1) continue;
                const screenX = rect.left + (projectedTarget.x * 0.5 + 0.5) * rect.width;
                const screenY = rect.top + (-projectedTarget.y * 0.5 + 0.5) * rect.height;
                const dx = screenX - clientX;
                const dy = screenY - clientY;
                const distanceSq = dx * dx + dy * dy;
                if (distanceSq < nearestDistanceSq) {
                    nearestDistanceSq = distanceSq;
                    nearest = { animal, chunk, distanceSq };
                }
            }
        }
    }
    return nearest;
}

function getCommandGroundPoint(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    minionPickPointer.set(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1
    );
    commandRaycaster.setFromCamera(minionPickPointer, camera);
    const hit = new THREE.Vector3();
    if (!commandRaycaster.ray.intersectPlane(commandPlane, hit)) return null;
    hit.y = terrainHeight(hit.x, hit.z);
    return hit;
}

function closeMinionCommandWheel() {
    if (!commandWheel) return;
    commandWheel.hidden = true;
    commandWheelTarget = null;
    commandWheelGroundPoint = null;
}

function openMinionCommandWheel(event) {
    if (!commandWheel) return;
    const rect = gameViewport.getBoundingClientRect();
    commandWheelTarget = pickWildlifeTarget(event.clientX, event.clientY);
    commandWheelGroundPoint = getCommandGroundPoint(event.clientX, event.clientY);
    commandWheel.style.left = Math.max(12, Math.min(rect.width - 12, event.clientX - rect.left)) + "px";
    commandWheel.style.top = Math.max(12, Math.min(rect.height - 12, event.clientY - rect.top)) + "px";
    commandWheel.hidden = false;
    for (const button of commandWheel.querySelectorAll("[data-swarm-command]")) {
        button.hidden = button.dataset.swarmCommand === "attack" && !commandWheelTarget;
    }
    const firstButton = commandWheel.querySelector("[data-swarm-command]:not([hidden])");
    firstButton?.focus({ preventScroll: true });
}

function issueMinionCommand(command) {
    if (command === "return") {
        swarmCommand = {
            mode: "follow",
            x: player.position.x,
            z: player.position.z,
            target: null
        };
    } else if (command === "attack" && commandWheelTarget?.animal?.health > 0) {
        swarmCommand = {
            mode: "attack",
            target: commandWheelTarget,
            x: 0,
            z: 0
        };
    } else if ((command === "move" || command === "stay") && commandWheelGroundPoint) {
        swarmCommand = {
            mode: command,
            x: commandWheelGroundPoint.x,
            z: commandWheelGroundPoint.z,
            target: null,
            issuedAt: elapsedTime
        };
    }
    closeMinionCommandWheel();
}

commandWheel?.addEventListener("click", event => {
    const button = event.target.closest("[data-swarm-command]");
    if (button && !button.hidden) issueMinionCommand(button.dataset.swarmCommand);
});
// The game shell owns mouse input, including HUD/overlay descendants.
// Capture phase prevents the browser menu before any child can handle it.
const gameShell = document.getElementById("game-shell");
window.addEventListener("contextmenu", event => {
    if (gameShell?.contains(event.target)) {
        event.preventDefault();
        event.stopImmediatePropagation();
    }
}, true);

// Handle right-click before browser/default or child handlers. The command
// wheel is only opened for clicks in the actual 3D viewport.
window.addEventListener("pointerdown", event => {
    if (!gameShell?.contains(event.target)) return;

    if (event.button === 2) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (gameViewport.contains(event.target)) openMinionCommandWheel(event);
        return;
    }

    if (event.button !== 0 || !gameViewport.contains(event.target) ||
        (commandWheel && !commandWheel.hidden) || !equippedWeaponRoot) return;

    // A swing is an input-driven action. A missing target must not cancel it;
    // target presence only controls whether the swing can deal damage.
    playerAttackTarget = pickWildlifeTarget(event.clientX, event.clientY);
    playerAttackHeld = true;
    playerAttackNextAt = 0;
    event.preventDefault();
}, true);
window.addEventListener("pointerup", event => {
    if (event.button === 0) {
        playerAttackHeld = false;
    }
});
window.addEventListener("blur", () => {
    playerAttackHeld = false;
    closeMinionCommandWheel();
});
window.addEventListener("pointerdown", event => {
    if (commandWheel && !commandWheel.hidden &&
        !commandWheel.contains(event.target) && event.button !== 2) {
        closeMinionCommandWheel();
    }
});
window.addEventListener("keydown", event => {
    if (event.key === "Escape" && commandWheel && !commandWheel.hidden) {
        closeMinionCommandWheel();
        event.preventDefault();
    }
});

function updateMinionMatrices(delta = 1 / 60) {
    const updateStarted = performance.now();
    const matrixObject = minionMatrixObject;
    delta = Math.min(delta, 0.033);
    minionSimulationFrame++;
    for (const renderer of minionRenderers.values()) renderer.used = 0;

    // Resolve shared swarm orders once per simulation frame, not once per
    // minion. This removes thousands of identical command and player lookups.
    const playerX = player.position.x;
    const playerZ = player.position.z;
    let liveAttackTarget = swarmCommand.mode === "attack" && swarmCommand.target?.animal?.health > 0
        ? swarmCommand.target : null;
    if (swarmCommand.mode === "attack" && !liveAttackTarget) {
        swarmCommand = { mode: "follow", x: playerX, z: playerZ, target: null };
    }
    const commandX = liveAttackTarget
        ? liveAttackTarget.chunk.group.position.x + liveAttackTarget.animal.x : swarmCommand.x;
    const commandZ = liveAttackTarget
        ? liveAttackTarget.chunk.group.position.z + liveAttackTarget.animal.z : swarmCommand.z;
    const commandActive = swarmCommand.mode === "move" || swarmCommand.mode === "stay" || !!liveAttackTarget;
    // Identical for every minion in this frame; calculate the smoothing factor once.
    const movementBlend = 1 - Math.exp(-MINION_AWARENESS.turnRate * delta);
    const minionSpeed = MINION_AWARENESS.speed;

    for (let i = 0; i < currentMinionCount; i++) {
        const data = minionPositions[i];
        const minion = activeMinions[i] || null;
        // Cache personality lookups per minion. At swarm scale, repeatedly
        // scanning each traits array every frame creates avoidable CPU work.
        if (data.traitSource !== minion ||
            data.traitCount !== (minion?.personality?.traits?.length || 0)) {
            const traits = minion?.personality?.traits || [];
            data.traitFlags =
                (traits.includes("guardian") ? 1 : 0) |
                (traits.includes("devoted") ? 2 : 0) |
                (traits.includes("independent") ? 4 : 0) |
                (traits.includes("fearless") ? 8 : 0) |
                (traits.includes("cautious") ? 16 : 0) |
                (traits.includes("playful") ? 32 : 0) |
                (traits.includes("aggressive") ? 64 : 0) |
                (traits.includes("predatory") ? 128 : 0) |
                (traits.includes("pack_minded") ? 256 : 0);
            data.traitCount = traits.length;
            data.intelligence = THREE.MathUtils.clamp(
                Number(minion?.stats?.intelligence) || 5, 1, 10
            );
            data.traitSource = minion;
        }
        const traitFlags = data.traitFlags || 0;
        const intelligence = data.intelligence || 5;
        const isGuardian = (traitFlags & 1) !== 0;
        const isDevoted = (traitFlags & 2) !== 0;
        const isIndependent = (traitFlags & 4) !== 0;
        const isFearless = (traitFlags & 8) !== 0;
        const isCautious = (traitFlags & 16) !== 0;
        const isPlayful = (traitFlags & 32) !== 0;
        const isAggressive = (traitFlags & 64) !== 0;
        const isPredatory = (traitFlags & 128) !== 0;
        const isPackMinded = (traitFlags & 256) !== 0;
        let anchorX = playerX;
        let anchorZ = playerZ;
        // Guardians and devoted minions orbit their assigned leader instead
        // of the Master. Bodyguards retain the Master as their anchor.
        if ((isGuardian || isDevoted) && minion?.leaderId) {
            const leaderIndex = minionSlotById.get(minion.leaderId);
            const leaderPosition = leaderIndex === undefined ? null : minionPositions[leaderIndex];
            if (leaderPosition && leaderIndex >= 0 && leaderIndex < currentMinionCount) {
                anchorX = leaderPosition.x;
                anchorZ = leaderPosition.z;
            }
        }
        const orbitAngle = data.angle + elapsedTime * 0.035;
        // Independent minions keep more personal space; pack-minded
        // minions tighten their orbit and remain closer to the swarm.
        // The modifiers combine naturally when a minion has both traits.
        const formationScale = (isIndependent ? 1.35 : 1) *
            (isPackMinded ? 0.78 : 1);
        const formationRadius = data.radius * formationScale;
        const targetX = commandActive
            ? commandX + Math.cos(orbitAngle) * (liveAttackTarget ? 4 + (i % 4) * 0.5 : formationRadius)
            : anchorX + Math.cos(orbitAngle) * formationRadius;
        const targetZ = commandActive
            ? commandZ + Math.sin(orbitAngle) * (liveAttackTarget ? 4 + (i % 4) * 0.5 : formationRadius)
            : anchorZ + Math.sin(orbitAngle) * formationRadius;

        if (!data.initialized) {
            data.x = targetX;
            data.z = targetZ;
            data.initialized = true;
        }

        const toTargetX = targetX - data.x;
        const toTargetZ = targetZ - data.z;
        const targetDistanceSquared = toTargetX * toTargetX + toTargetZ * toTargetZ;
        const targetDistance = targetDistanceSquared > 0.0625 ? Math.sqrt(targetDistanceSquared) : 0;
        if (targetDistance > 0.25) {
            // Sensor cadence scales with intelligence. Ordinary minions
            // refresh every four frames; highly intelligent minions check
            // more often, while less capable minions spend less time sensing.
            // A minion that has collided temporarily checks every frame.
            const avoidanceInterval = data.collisionFrames > 0
                ? 1
                : intelligence >= 8 ? 3 : intelligence <= 3 ? 6 : 4;
            if (!data.hasSteering || (minionSimulationFrame + i) % avoidanceInterval === 0) {
                minionAvoidance(data, toTargetX, toTargetZ, intelligence);
            }
            // A short committed sidestep prevents repeated head-on retries.
            if (data.detourUntil > minionSimulationFrame) {
                data.steerX = data.detourX;
                data.steerZ = data.detourZ;
            } else {
                data.detourUntil = 0;
            }
        } else {
            data.steerX = 0;
            data.steerZ = 0;
            data.hasSteering = true;
        }

        const personalitySpeed = (isFearless ? 1.08 : 1) *
            (isCautious ? 0.88 : 1);
        const desiredSpeed = Math.min(
            minionSpeed * personalitySpeed,
            targetDistance * 2.8
        );
        const desiredVX = data.steerX * desiredSpeed;
        const desiredVZ = data.steerZ * desiredSpeed;
        data.vx += (desiredVX - data.vx) * movementBlend;
        data.vz += (desiredVZ - data.vz) * movementBlend;

        let nextX = data.x + data.vx * delta;
        let nextZ = data.z + data.vz * delta;

        if (minionIsBlocked(nextX, nextZ)) {
            data.collisionFrames = Math.min(12, (data.collisionFrames || 0) + 1);
            if (!minionIsBlocked(nextX, data.z)) {
                nextZ = data.z;
                data.vz *= 0.2;
            } else if (!minionIsBlocked(data.x, nextZ)) {
                nextX = data.x;
                data.vx *= 0.2;
            } else {
                nextX = data.x;
                nextZ = data.z;
                data.vx *= -0.08;
                data.vz *= -0.08;
            }

            // After two blocked movement attempts, commit to the clearer side
            // for a fraction of a second rather than repeatedly bouncing.
            const collisionRetryLimit = Math.max(2, 6 - Math.ceil(intelligence / 2));
            if (data.collisionFrames >= collisionRetryLimit && data.detourUntil <= minionSimulationFrame) {
                const toLength = Math.hypot(toTargetX, toTargetZ) || 1;
                const forwardX = toTargetX / toLength;
                const forwardZ = toTargetZ / toLength;
                const sideX = -forwardZ;
                const sideZ = forwardX;
                const probeDistance = 3.8;
                const leftClear = !minionIsBlocked(
                    data.x + (forwardX * 0.25 + sideX) * probeDistance,
                    data.z + (forwardZ * 0.25 + sideZ) * probeDistance
                );
                const rightClear = !minionIsBlocked(
                    data.x + (forwardX * 0.25 - sideX) * probeDistance,
                    data.z + (forwardZ * 0.25 - sideZ) * probeDistance
                );
                let direction = leftClear === rightClear
                    ? (data.phase % 2 < 1 ? 1 : -1)
                    : (leftClear ? 1 : -1);
                data.detourX = forwardX * 0.25 + sideX * direction * 0.97;
                data.detourZ = forwardZ * 0.25 + sideZ * direction * 0.97;
                const detourLength = Math.hypot(data.detourX, data.detourZ) || 1;
                data.detourX /= detourLength;
                data.detourZ /= detourLength;
                data.detourUntil = minionSimulationFrame + 24;
                data.steerX = data.detourX;
                data.steerZ = data.detourZ;
                data.vx = data.detourX * minionSpeed * 0.72;
                data.vz = data.detourZ * minionSpeed * 0.72;
            }
        } else {
            data.collisionFrames = 0;
        }

        data.x = nextX;
        data.z = nextZ;
        const attackDX = data.x - commandX;
        const attackDZ = data.z - commandZ;
        if (liveAttackTarget && liveAttackTarget.animal.health > 0 &&
            attackDX * attackDX + attackDZ * attackDZ < 25 &&
            elapsedTime >= (data.nextAttackTime || 0)) {
            const animal = liveAttackTarget.animal;
            const targetHealthRatio = THREE.MathUtils.clamp(
                animal.health / Math.max(1, animal.maxHealth || animal.health), 0, 1
            );
            // Aggressive minions commit to attacks more frequently. Predatory
            // minions deal additional damage as their target becomes wounded.
            const aggressionDamage = isAggressive ? 1.12 : 1;
            const woundedDamage = isPredatory ? 1 + (1 - targetHealthRatio) * 0.45 : 1;
            animal.health = Math.max(
                0,
                animal.health - Math.max(0.15, (minion?.stats?.attack || 1) * 0.035 *
                    aggressionDamage * woundedDamage)
            );
            data.nextAttackTime = elapsedTime + (isAggressive ? 0.68 : 0.85);
        }

        const velocitySquared = data.vx * data.vx + data.vz * data.vz;
        if (velocitySquared > 0.0064) {
            const targetHeading = Math.atan2(data.vx, data.vz);
            let angleDelta = targetHeading - data.heading;
            angleDelta = Math.atan2(Math.sin(angleDelta), Math.cos(angleDelta));
            data.heading += angleDelta * movementBlend;
        }

        // Terrain is smooth at this scale, so resample after meaningful
        // movement instead of evaluating several noise fields every frame.
        const heightDX = data.x - data.groundSampleX;
        const heightDZ = data.z - data.groundSampleZ;
        if (!data.hasGroundSample || heightDX * heightDX + heightDZ * heightDZ >= 1.0) {
            const terrainY = terrainHeight(data.x, data.z);
            const waterY = waterSurfaceAt(data.x, data.z);
            data.groundY = waterY === null ? terrainY : Math.max(terrainY, waterY - 0.42);
            data.groundSampleX = data.x;
            data.groundSampleZ = data.z;
            data.hasGroundSample = true;
        }

        if ((minionSimulationFrame + i) % 12 === 0 &&
            minionSimulationFrame - data.lastWaterRippleFrame >= 20 &&
            elapsedTime >= nextMinionWaterRippleTime &&
            velocitySquared > 1.0 &&
            waterSurfaceAt(data.x, data.z) !== null) {
            worldEnvironment.addWaterRipple(data.x, data.z, 0.42);
            data.lastWaterRippleFrame = minionSimulationFrame;
            nextMinionWaterRippleTime = elapsedTime + 0.075;
        }

        const bobAmount = isPlayful ? 0.075 : 0.035;
        const bobRate = isPlayful ? 3.2 : 2;
        const bob = Math.sin(elapsedTime * bobRate + data.phase) * bobAmount;
        matrixObject.position.set(
            data.x,
            data.groundY + 0.48 + bob,
            data.z
        );
        matrixObject.rotation.set(0, data.heading, 0);
        const renderer = minionRenderers.get(minion?.type);
        if (!renderer) throw new Error("No renderer registered for minion type: " + minion?.type);
        const slot = renderer.used++;
        renderer.pickIndices[slot] = i;

        const stageColor = getMinionStageColor(minion, renderer);
        // Numeric color keys avoid creating thousands of short-lived strings
        // while checking whether an instance's stage color has changed.
        const stageColorKey = stageColor.getHex();
        if (renderer.colorKeys[slot] !== stageColorKey) {
            renderer.mesh.setColorAt(slot, stageColor);
            renderer.colorKeys[slot] = stageColorKey;
            renderer.colorNeedsUpdate = true;
        }

        const stageScale = minion?.evolutionTier > 1
            ? 1 + Math.min(0.42, (minion.evolutionTier - 1) * 0.14)
            : 1;
        const baseScale = renderer.baseScale || [1, 1, 1];
        matrixObject.scale.set(
            0.85 * baseScale[0] * stageScale,
            0.85 * baseScale[1] * stageScale,
            0.85 * baseScale[2] * stageScale
        );
        matrixObject.rotation.x = 0;
        matrixObject.updateMatrix();
        renderer.mesh.setMatrixAt(slot, matrixObject.matrix);
    }

    if (liveAttackTarget && liveAttackTarget.animal.health <= 0) {
        swarmCommand = { mode: "follow", x: player.position.x, z: player.position.z, target: null };
    }

    if (swarmCommand.mode === "move" &&
        elapsedTime - (swarmCommand.issuedAt ?? elapsedTime) >= 18) {
        // Move orders are temporary even if a few minions become blocked.
        swarmCommand = { mode: "follow", x: player.position.x, z: player.position.z, target: null };
    }

    if (selectedMinionInstance >= 0 && selectedMinionInstance < currentMinionCount) {
        const selectedPosition = minionPositions[selectedMinionInstance];
        const selectedMinion = activeMinions[selectedMinionInstance] || null;
        const selectedRenderer = minionRenderers.get(selectedMinion?.type);
        if (!selectedRenderer) throw new Error("No renderer registered for selected minion type: " + selectedMinion?.type);
        const selectedStageScale = selectedMinion?.evolutionTier > 1
            ? 1 + Math.min(0.42, (selectedMinion.evolutionTier - 1) * 0.14)
            : 1;
        const selectedBaseScale = selectedRenderer.baseScale || [1, 1, 1];
        const selectedBob = Math.sin(elapsedTime * (selectedMinion?.personality?.traits?.includes("playful") ? 3.2 : 2) + selectedPosition.phase)
            * (selectedMinion?.personality?.traits?.includes("playful") ? 0.075 : 0.035);
        renderPipeline.setSelectedMinion(
            selectedRenderer.geometry,
            new THREE.Vector3(selectedPosition.x, selectedPosition.groundY + 0.48 + selectedBob, selectedPosition.z),
            new THREE.Vector3(
                0.85 * selectedBaseScale[0] * selectedStageScale,
                0.85 * selectedBaseScale[1] * selectedStageScale,
                0.85 * selectedBaseScale[2] * selectedStageScale
            ),
            new THREE.Euler(0, selectedPosition.heading, 0)
        );
    } else {
        renderPipeline.clearSelection();
    }

    for (const renderer of minionRenderers.values()) {
        renderer.mesh.count = renderer.used;
        if (renderer.used > 0) renderer.mesh.instanceMatrix.needsUpdate = true;
        if (renderer.colorNeedsUpdate) {
            renderer.mesh.instanceColor.needsUpdate = true;
            renderer.colorNeedsUpdate = false;
        }
    }
    minionUpdateMs = performance.now() - updateStarted;
}

/* =========================================================
   KEYBOARD INPUT
   ========================================================= */


const orgPanel = document.getElementById("organization-panel");
const orgScroll = document.getElementById("org-scroll");
const orgSpacer = document.getElementById("org-spacer");
const orgRows = document.getElementById("org-rows");
const orgCount = document.getElementById("org-count");
const minionDetails = document.getElementById("minion-details");
const escapeMenu = document.getElementById("escape-menu");
let selectedMinionId = null;
const ORG_ROW_HEIGHT = 27;
const ORG_OVERSCAN = 8;

let minionLeadershipTitles = [];
fetch("./data/minion-titles.json").then(response => response.ok ? response.json() : null).then(data => {
    minionLeadershipTitles = Array.isArray(data?.titles) ? data.titles : [];
    refreshOrganization();
}).catch(() => {});
function getMinionLeadershipTitle(minion) {
    const entry = minionLeadershipTitles.find(item => item.minionTypeId === minion.type);
    const titleKey = "tier" + Number(minion.leadershipTier) + "Name";
    return entry?.[titleKey] || ("Tier " + minion.leadershipTier + " Leader");
}

function getMinionDisplayName(minion) {
    return minion.name || ("Minion #" + minion.id.replace("minion-", ""));
}

function getMinionHealthClass(minion) {
    const ratio = minion.stats.maxHp > 0 ? minion.stats.hp / minion.stats.maxHp : 0;
    if (ratio <= 0.25) return "critical";
    if (ratio <= 0.5) return "orange";
    if (ratio <= 0.75) return "yellow";
    return "healthy";
}

function buildOrganizationRows() {
    const minions = [...minionRoster.minions.values()];
    const leaders = minions.filter(m => m.leadershipTier > 0);
    const followersByLeader = new Map();
    const leadersByParent = new Map();
    const roots = [];

    for (const leader of leaders) {
        const parentId = leader.leaderId || null;
        if (!parentId) roots.push(leader);
        else {
            if (!leadersByParent.has(parentId)) leadersByParent.set(parentId, []);
            leadersByParent.get(parentId).push(leader);
        }
    }
    for (const minion of minions) {
        if (minion.leadershipTier !== 0 || !minion.leaderId) continue;
        if (!followersByLeader.has(minion.leaderId)) followersByLeader.set(minion.leaderId, []);
        followersByLeader.get(minion.leaderId).push(minion);
    }

    const byName = (a, b) =>
        getMinionDisplayName(a).localeCompare(getMinionDisplayName(b)) || a.id.localeCompare(b.id);
    roots.sort(byName);
    for (const list of leadersByParent.values()) list.sort(byName);
    for (const list of followersByLeader.values()) list.sort((a, b) => a.id.localeCompare(b.id));

    const rows = [];
    const visited = new Set();
    const appendLeader = (leader, depth) => {
        if (visited.has(leader.id)) return;
        visited.add(leader.id);
        rows.push({ kind: "leader", minion: leader, depth });

        const reports = followersByLeader.get(leader.id) || [];
        for (let i = 0; i < reports.length; i += orgColumns) {
            rows.push({
                kind: "dots",
                minions: reports.slice(i, i + orgColumns),
                depth: depth + 1
            });
        }
        for (const child of leadersByParent.get(leader.id) || []) {
            appendLeader(child, depth + 1);
        }
    };
    for (const leader of roots) appendLeader(leader, 0);

    // Keep any malformed/orphaned leader visible rather than hiding it.
    for (const leader of leaders.sort((a, b) => a.leadershipTier - b.leadershipTier || byName(a, b))) {
        if (!visited.has(leader.id)) appendLeader(leader, 0);
    }

    rows.push({ kind: "divider" });
    const unassigned = minions.filter(m => m.leadershipTier === 0 && !m.leaderId)
        .sort((a, b) => a.id.localeCompare(b.id));
    for (let i = 0; i < unassigned.length; i += orgColumns) {
        rows.push({ kind: "dots", minions: unassigned.slice(i, i + orgColumns), unassigned: true, depth: 0 });
    }
    return rows;
}

function getFilteredOrganizationRows(rows) {
    const query = organizationSearch.trim().toLowerCase();
    const matches = minion => {
        const tier = minion.leadershipTier;
        const tierMatch = organizationFilter === "all" ||
            (organizationFilter === "leaders" && tier > 0) ||
            (organizationFilter === "followers" && tier === 0) ||
            (organizationFilter === "tier1" && tier === 1) ||
            (organizationFilter === "tier2" && tier === 2) ||
            (organizationFilter === "tier3" && tier === 3);
        return tierMatch && (!query ||
            getMinionDisplayName(minion).toLowerCase().includes(query) || minion.id.toLowerCase().includes(query));
    };

    const leaderById = new Map([...minionRoster.minions.values()]
        .filter(m => m.leadershipTier > 0).map(m => [m.id, m]));
    const contextLeaders = new Set();
    for (const minion of minionRoster.minions.values()) {
        if (!matches(minion)) continue;
        let parentId = minion.leaderId;
        while (parentId && !contextLeaders.has(parentId)) {
            contextLeaders.add(parentId);
            const parent = leaderById.get(parentId);
            parentId = parent ? parent.leaderId : null;
        }
    }

    const result = [];
    for (const row of rows) {
        if (row.kind === "leader" && (matches(row.minion) || contextLeaders.has(row.minion.id))) {
            result.push(row);
        } else if (row.kind === "dots") {
            const filtered = row.minions.filter(matches);
            if (filtered.length) result.push({ ...row, minions: filtered });
        } else if (row.kind === "divider" && result.length) {
            result.push(row);
        }
    }
    while (result.length && result[result.length - 1].kind === "divider") result.pop();
    return result;
}

const ORG_DOT_STEP_X = 19;
const ORG_DOT_STEP_Y = 22;
const ORG_DOT_SIZE = 10;
const ORG_OVERSCAN_ROWS = 3;
let orgColumns = 10;
let organizationRows = [];
let orgTooltipTimer = 0;
let organizationFilter = "all";
let organizationSearch = "";

function positionOrganizationTooltip(dot, minion) {
    const tooltip = document.getElementById("org-hover-card");
    if (!tooltip) return;
    document.getElementById("org-hover-name").textContent = getMinionDisplayName(minion);
    document.getElementById("org-hover-tier").textContent =
        minion.leadershipTier ? getMinionLeadershipTitle(minion) : "Follower";
    document.getElementById("org-hover-health").textContent =
        minion.stats.hp + " / " + minion.stats.maxHp + " HP";
    document.getElementById("org-hover-level").textContent =
        "Lv. " + minion.level + " · Evolution " + minion.evolutionTier;
    document.getElementById("org-hover-attack").textContent =
        "Attack " + minion.stats.attack + " · Defense " + minion.stats.defense;
    const reportCount = minionRoster.getDirectReports(minion.id).length;
    document.getElementById("org-hover-reports").textContent =
        reportCount.toLocaleString() + (reportCount === 1 ? " direct report" : " direct reports");
    tooltip.dataset.minionId = minion.id;
    tooltip.classList.remove("hidden");
    const dotRect = dot.getBoundingClientRect();
    const panelRect = orgPanel.getBoundingClientRect();
    const tooltipWidth = 206;
    let left = dotRect.right + 10;
    if (left + tooltipWidth > window.innerWidth - 8) left = dotRect.left - tooltipWidth - 10;
    let top = dotRect.top - 8;
    top = Math.max(8, Math.min(top, window.innerHeight - 180));
    tooltip.style.left = left + "px";
    tooltip.style.top = top + "px";
}

function hideOrganizationTooltip(delay = 120) {
    clearTimeout(orgTooltipTimer);
    orgTooltipTimer = window.setTimeout(() => {
        const tooltip = document.getElementById("org-hover-card");
        if (tooltip && !tooltip.matches(":hover")) tooltip.classList.add("hidden");
    }, delay);
}

function renderOrganizationWindow() {
    if (!orgScroll || !orgRows || !orgSpacer) return;
    const heightOf = row => row.kind === "leader" ? 25 : row.kind === "divider" ? 8 : ORG_DOT_STEP_Y;
    const offsets = new Array(organizationRows.length + 1);
    offsets[0] = 0;
    for (let i = 0; i < organizationRows.length; i++) offsets[i + 1] = offsets[i] + heightOf(organizationRows[i]);
    const totalHeight = offsets[organizationRows.length];
    let first = 0;
    while (first < organizationRows.length && offsets[first + 1] < orgScroll.scrollTop - 70) first++;
    let last = first;
    while (last < organizationRows.length && offsets[last] < orgScroll.scrollTop + orgScroll.clientHeight + 70) last++;
    orgSpacer.style.height = (totalHeight + 8) + "px";
    orgRows.style.transform = "translateY(" + offsets[first] + "px)";
    const fragment = document.createDocumentFragment();
    for (let index = first; index < last; index++) {
        const row = organizationRows[index];
        if (row.kind === "divider") {
            const divider = document.createElement("div");
            divider.className = "org-section-divider";
            fragment.appendChild(divider);
        } else if (row.kind === "leader") {
            const leader = row.minion;
            const heading = document.createElement("button");
            heading.type = "button";
            heading.className = "org-leader-row" + (leader.id === selectedMinionId ? " selected" : "");
            heading.dataset.minionId = leader.id;
            heading.style.paddingLeft = (9 + (row.depth || 0) * 15) + "px";
            const rank = document.createElement("span");
            rank.className = "org-leader-rank";
            rank.textContent = getMinionLeadershipTitle(leader);
            const name = document.createElement("span");
            name.className = "org-leader-name";
            name.textContent = getMinionDisplayName(leader);
            heading.append(rank, name);
            heading.addEventListener("mouseenter", () => { clearTimeout(orgTooltipTimer); positionOrganizationTooltip(heading, leader); });
            heading.addEventListener("mouseleave", () => hideOrganizationTooltip());
            heading.addEventListener("click", () => openMinionDetails(leader.id));
            fragment.appendChild(heading);
        } else {
            const line = document.createElement("div");
            line.className = "org-dot-line" + (row.unassigned ? " unassigned" : " assigned");
            line.style.paddingLeft = (row.unassigned ? 9 : 18 + (row.depth || 0) * 15) + "px";
            for (const minion of row.minions) {
                const dot = document.createElement("button");
                dot.type = "button";
                dot.className = "org-dot " + getMinionHealthClass(minion) +
                    (minion.id === selectedMinionId ? " selected" : "");
                dot.dataset.minionId = minion.id;
                dot.setAttribute("aria-label", getMinionDisplayName(minion));
                dot.addEventListener("mouseenter", () => { clearTimeout(orgTooltipTimer); positionOrganizationTooltip(dot, minion); });
                dot.addEventListener("mouseleave", () => hideOrganizationTooltip());
                dot.addEventListener("click", () => openMinionDetails(minion.id));
                line.appendChild(dot);
            }
            fragment.appendChild(line);
        }
    }
    orgRows.replaceChildren(fragment);
}

function refreshOrganization() {
    if (!orgPanel) return;
    const availableWidth = Math.max(60, orgScroll.clientWidth - 14);
    orgColumns = Math.max(1, Math.floor((availableWidth - 4) / ORG_DOT_STEP_X));
    const allRows = buildOrganizationRows();
    organizationRows = getFilteredOrganizationRows(allRows);
    const visibleMinions = organizationRows.reduce((count, row) =>
        count + (row.kind === "leader" ? 1 : row.kind === "dots" ? row.minions.length : 0), 0);
    if (orgCount) {
        orgCount.textContent = visibleMinions.toLocaleString() +
            (visibleMinions !== minionRoster.minions.size ? " / " + minionRoster.minions.size.toLocaleString() : "");
    }
    renderOrganizationWindow();
}

function populateLeaderOptions(minion, tier) {
    const select = document.getElementById("detail-leader");
    if (!select) return;
    select.replaceChildren();
    const addOption = (value, label) => {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = label;
        select.appendChild(option);
    };
    if (tier === 1) {
        addOption("", "Player (direct command)");
    } else if (tier === 0) {
        addOption("", "Unassigned");
        for (const candidate of minionRoster.minions.values()) {
            if (candidate.id !== minion.id && candidate.leadershipTier > 0) {
                addOption(candidate.id, getMinionLeadershipTitle(candidate) + " · " + getMinionDisplayName(candidate));
            }
        }
    } else {
        const requiredTier = tier - 1;
        addOption("", "Select a " + requiredTier + " leader…");
        for (const candidate of minionRoster.minions.values()) {
            if (candidate.id !== minion.id && candidate.leadershipTier === requiredTier) {
                addOption(candidate.id, getMinionLeadershipTitle(candidate) + " · " + getMinionDisplayName(candidate));
            }
        }
    }
    select.value = minion.leaderId || "";
}

function openMinionDetails(id) {
    const minion = minionRoster.get(id);
    if (!minion || !minionDetails) return;
    selectedMinionId = id;
    selectedMinionInstance = minionSlotById.get(id) ?? -1;
    document.getElementById("detail-title").textContent = "MINION PROFILE — " + getMinionDisplayName(minion);
    document.getElementById("detail-type").textContent = minion.type;
    const previewHost = document.getElementById("detail-model-preview");
    if (previewHost) {
        const stageColor = (minionDefinitions.types || []).find(t => t.id === minion.type)?.stages?.find(s => s.id === minion.stageId)?.color || "#ffffff";
        mountMinionPreview(previewHost, minion.type, stageColor, minion.stageId);
    }
    document.getElementById("detail-level").textContent = minion.level;
    document.getElementById("detail-evolution").textContent = "Stage " + minion.evolutionTier;
    document.getElementById("detail-xp").textContent = minion.xp.toLocaleString() + " XP";
    document.getElementById("detail-hp").textContent = minion.stats.hp + " / " + minion.stats.maxHp;
    document.getElementById("detail-attack").textContent = minion.stats.attack;
    document.getElementById("detail-defense").textContent = minion.stats.defense;
    document.getElementById("detail-speed").textContent = minion.stats.speed;
    document.getElementById("detail-intelligence").textContent = minion.stats.intelligence ?? 5;
    const personalityElement = document.getElementById("detail-personality");
    if (personalityElement) {
        const personalityTraits = (minion.personality?.traits || [])
            .map(id => PERSONALITY_TRAITS[id])
            .filter(Boolean);
        personalityElement.textContent = personalityTraits
            .map(trait => trait.name)
            .join(" · ") || "Undetermined";
        personalityElement.title = personalityTraits
            .map(trait => trait.description)
            .join("\n") || "No personality traits assigned";
    }
    document.getElementById("detail-name").value = minion.name;
    document.getElementById("detail-rank").value = String(minion.leadershipTier);
    document.getElementById("detail-error").textContent = "";
    populateLeaderOptions(minion, minion.leadershipTier);
    minionDetails.classList.remove("hidden");
    refreshOrganization();
}

document.getElementById("detail-rank")?.addEventListener("change", event => {
    const minion = minionRoster.get(selectedMinionId);
    if (minion) populateLeaderOptions(minion, Number(event.target.value));
});

document.getElementById("detail-close")?.addEventListener("click", () => {
    selectedMinionId = null;
    selectedMinionInstance = -1;
    refreshOrganization();
});

document.getElementById("detail-save")?.addEventListener("click", () => {
    const minion = minionRoster.get(selectedMinionId);
    if (!minion) return;
    const error = document.getElementById("detail-error");
    const tier = Number(document.getElementById("detail-rank").value);
    const leaderId = document.getElementById("detail-leader").value || null;
    try {
        minionRoster.rename(minion.id, document.getElementById("detail-name").value);
        minion.leadershipTier = tier;
        minionRoster.assign(minion.id, leaderId);
        minionDetails.classList.add("hidden");
        selectedMinionId = null;
        selectedMinionInstance = -1;
        refreshOrganization();
    } catch (exception) {
        error.textContent = exception.message;
    }
});

document.getElementById("org-filter")?.addEventListener("change", event => {
    organizationFilter = event.target.value;
    if (orgScroll) orgScroll.scrollTop = 0;
    refreshOrganization();
});
document.getElementById("org-search")?.addEventListener("input", event => {
    organizationSearch = event.target.value;
    if (orgScroll) orgScroll.scrollTop = 0;
    refreshOrganization();
});
orgScroll?.addEventListener("scroll", renderOrganizationWindow, { passive: true });
window.addEventListener("resize", refreshOrganization);
if (orgScroll && "ResizeObserver" in window) {
    new ResizeObserver(refreshOrganization).observe(orgScroll);
}
const orgHoverCard = document.getElementById("org-hover-card");
orgHoverCard?.addEventListener("mouseenter", () => clearTimeout(orgTooltipTimer));
orgHoverCard?.addEventListener("mouseleave", () => hideOrganizationTooltip(0));
document.getElementById("org-hover-view")?.addEventListener("click", () => {
    const id = orgHoverCard?.dataset.minionId;
    if (id) {
        orgHoverCard.classList.add("hidden");
        openMinionDetails(id);
    }
});


/* MOVABLE WINDOWS: click title to collapse; X closes the window. */
function makeWindowInteractive(panel, titlebar, options = {}) {
    if (!panel || !titlebar || panel.dataset.windowReady) return;
    panel.dataset.windowReady = "1";
    titlebar.classList.add("window-titlebar");

    const closeButton = options.closeButton || document.createElement("button");
    if (!options.closeButton) {
        closeButton.type = "button";
        closeButton.className = "icon-button window-close";
        closeButton.textContent = "×";
        closeButton.title = "Close window";
        closeButton.setAttribute("aria-label", "Close window");
        titlebar.appendChild(closeButton);
    } else {
        closeButton.classList.add("window-close");
        closeButton.textContent = "×";
        closeButton.title = "Close window";
        closeButton.setAttribute("aria-label", "Close window");
    }
    closeButton.addEventListener("click", event => {
        event.stopPropagation();
        panel.classList.add("hidden");
        panel.classList.remove("window-collapsed");
    });

    let dragging = false, moved = false;
    let startX = 0, startY = 0, originLeft = 0, originTop = 0;
    titlebar.addEventListener("click", event => {
        if (event.target.closest("button, input, select, a")) return;
        if (moved) { moved = false; return; }
        panel.classList.toggle("window-collapsed");
    });
    titlebar.addEventListener("pointerdown", event => {
        if (event.target.closest("button, input, select, a") || event.button !== 0) return;
        const rect = panel.getBoundingClientRect();
        dragging = true;
        moved = false;
        startX = event.clientX;
        startY = event.clientY;
        originLeft = rect.left;
        originTop = rect.top;
        panel.style.left = originLeft + "px";
        panel.style.top = originTop + "px";
        panel.style.right = "auto";
        panel.style.bottom = "auto";
        titlebar.setPointerCapture?.(event.pointerId);
    });
    titlebar.addEventListener("pointermove", event => {
        if (!dragging) return;
        const dx = event.clientX - startX, dy = event.clientY - startY;
        if (Math.abs(dx) + Math.abs(dy) > 4) moved = true;
        if (!moved) return;
        panel.style.left = Math.max(0, Math.min(window.innerWidth - 70, originLeft + dx)) + "px";
        panel.style.top = Math.max(0, Math.min(window.innerHeight - 32, originTop + dy)) + "px";
    });
    const stopDrag = () => { dragging = false; };
    titlebar.addEventListener("pointerup", stopDrag);
    titlebar.addEventListener("pointercancel", stopDrag);
}

makeWindowInteractive(document.querySelector(".status-panel"), document.querySelector(".status-panel .panel-heading"));
makeWindowInteractive(document.querySelector(".army-panel"), document.querySelector(".army-panel .panel-heading"));
makeWindowInteractive(document.getElementById("world-map-panel"), document.querySelector("#world-map-panel .world-map-heading"));
makeWindowInteractive(orgPanel, orgPanel?.querySelector(".org-header"), {
    closeButton: document.getElementById("org-collapse")
});
makeWindowInteractive(minionDetails, minionDetails?.querySelector(".details-header"), {
    closeButton: document.getElementById("detail-close")
});

function closeEscapeMenu() {
    escapeMenu?.classList.add("hidden");
    document.body.classList.remove("menu-open");
    keys.clear();
}

function openEscapeMenu() {
    escapeMenu?.classList.remove("hidden");
    document.body.classList.add("menu-open");
    keys.clear();
    minionDetails?.classList.add("hidden");
    document.getElementById("menu-subpanel")?.classList.add("hidden");
}

document.getElementById("menu-resume")?.addEventListener("click", closeEscapeMenu);
document.getElementById("creator-window-close")?.addEventListener("click", () => document.getElementById("character-creator-screen")?.classList.add("hidden"));
document.getElementById("character-creator-screen")?.addEventListener("click", event => {
    if (event.target.id === "character-creator-screen") event.currentTarget.classList.add("hidden");
});


document.getElementById("menu-character")?.addEventListener("click", () => {
    const panel = document.getElementById("character-creator-content");
    const creatorWindow = document.getElementById("character-creator-screen");
    closeEscapeMenu();
    const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[char]);
    const raceOptions = (playerRaces.races || []).map(race =>
        '<option value="' + escapeHtml(race.id) + '">' + escapeHtml(race.name || race.id) + '</option>'
    ).join("");
    const classOptions = (playerClasses.classes || []).map(item =>
        '<option value="' + escapeHtml(item.id) + '">' + escapeHtml(item.name || item.id) + '</option>'
    ).join("");
    panel.innerHTML =
        '<div class="character-creator">' +
        '<h3>CREATE YOUR CHARACTER</h3>' +
        '<p class="creator-intro">Choose your race, class, and a race-appropriate appearance.</p>' +
        '<label class="creator-field">Character name<input id="creator-name" type="text" maxlength="32" autocomplete="off" placeholder="Enter a name" value="' + escapeHtml(activeCharacter?.name || "") + '"></label>' +
        '<label class="creator-field">Race<select id="creator-race">' + raceOptions + '</select></label>' +
        '<label class="creator-field">Class<select id="creator-class">' + classOptions + '</select></label>' +
        '<label class="creator-field">Skin tone<select id="creator-skin-tone"></select></label>' +
        '<label class="creator-field">Hair color<select id="creator-hair-color"></select></label>' +
        '<div class="creator-preview" id="creator-preview" aria-live="polite"></div>' +
        '<div class="creator-error" id="creator-error" role="status"></div>' +
        '<div class="creator-actions"><button type="button" id="creator-save" class="primary-button">Create Character</button><button type="button" id="creator-cancel">Cancel</button></div>' +
        '<p class="creator-intro">Your character is saved to the shared server database and is available to Admin and the 3D world.</p></div>';
    creatorWindow?.classList.remove("hidden");
    const nameInput = document.getElementById("creator-name");
    const raceSelect = document.getElementById("creator-race");
    const classSelect = document.getElementById("creator-class");
    const skinToneSelect = document.getElementById("creator-skin-tone");
    const hairColorSelect = document.getElementById("creator-hair-color");
    const preview = document.getElementById("creator-preview");
    const error = document.getElementById("creator-error");
    if (raceSelect) raceSelect.value = (playerRaces.races || []).some(r => r.id === activeCharacter?.raceId) ? activeCharacter.raceId : (playerRaces.races || [])[0]?.id || "";
    if (classSelect) classSelect.value = (playerClasses.classes || []).some(item => item.id === activeCharacter?.classId) ? activeCharacter.classId : (playerClasses.classes || [])[0]?.id || "";
    const populateAppearanceOptions = () => {
        const race = (playerRaces.races || []).find(item => item.id === raceSelect.value);
        const palette = race?.appearance || {};
        const fill = (select, options, preferred) => {
            const previous = select.value;
            select.innerHTML = (options || []).map(option =>
                '<option value="' + escapeHtml(option.id) + '">' + escapeHtml(option.name) + '</option>'
            ).join("");
            if ((options || []).some(option => option.id === previous)) select.value = previous;
            else if ((options || []).some(option => option.id === preferred)) select.value = preferred;
            else if (options?.length) select.value = options[0].id;
        };
        fill(skinToneSelect, palette.skinTones, palette.defaultSkinTone);
        fill(hairColorSelect, palette.hairColors, palette.defaultHairColor);
    };
    const updatePreview = () => {
        const race = (playerRaces.races || []).find(item => item.id === raceSelect.value);
        const role = (playerClasses.classes || []).find(item => item.id === classSelect.value);
        if (!race || !role) { preview.textContent = "Race and class definitions are required before creating a character."; return; }
        const mods = race.statModifiers || {};
        const traits = Array.isArray(race.traits) && race.traits.length ? race.traits.join(", ") : "No special traits";
        const skin = (race.appearance?.skinTones || []).find(item => item.id === skinToneSelect.value);
        const hair = (race.appearance?.hairColors || []).find(item => item.id === hairColorSelect.value);
        const swatch = (item, label) => item
            ? '<span class="appearance-swatch"><i style="background:' + escapeHtml(item.color) + '"></i>' + escapeHtml(label) + ': ' + escapeHtml(item.name) + '</span>'
            : "";
        preview.innerHTML = '<strong>' + escapeHtml(race.name) + ' · ' + escapeHtml(role.name) + '</strong>' +
            '<p>' + escapeHtml(race.description || "") + '</p>' +
            '<div class="appearance-swatches">' + swatch(skin, "Skin") + swatch(hair, "Hair") + '</div>' +
            '<p><b>Racial traits:</b> ' + escapeHtml(traits) + '</p>' +
            '<p><b>Attribute modifiers:</b> HP ' + Number(mods.maxHp || 0) + ' · Attack ' + Number(mods.attack || 0) +
            ' · Defense ' + Number(mods.defense || 0) + ' · Speed ' + Number(mods.speed || 0) + ' · Starting Mana ' + Number(mods.mana || 0) + '</p>' +
            '<p><b>Class mana growth:</b> +' + Number(role.manaPerLevel || 0) + ' per level</p>' +
            '<p><b>Starting swarm:</b> ' + Number(role.startingQuantity || 0) + ' ' + escapeHtml(role.primaryMinionType || "Unassigned") +
            ' · Stage ' + escapeHtml(role.startingStage || "default") + '</p>';
    };
    populateAppearanceOptions();
    raceSelect?.addEventListener("change", () => { populateAppearanceOptions(); updatePreview(); });
    classSelect?.addEventListener("change", updatePreview);
    skinToneSelect?.addEventListener("change", updatePreview);
    hairColorSelect?.addEventListener("change", updatePreview);
    updatePreview();
    document.getElementById("creator-cancel")?.addEventListener("click", () => creatorWindow?.classList.add("hidden"));
    document.getElementById("creator-save")?.addEventListener("click", () => {
        const name = nameInput.value.trim();
        const race = (playerRaces.races || []).find(item => item.id === raceSelect.value);
        const role = (playerClasses.classes || []).find(item => item.id === classSelect.value);
        if (!name) { error.textContent = "Enter a name."; nameInput.focus(); return; }
        if (!race || !role) { error.textContent = "Choose a valid race and class."; return; }
        const modifiers = race.statModifiers || {};
        const maxHp = Math.max(1, 100 + Number(modifiers.maxHp || 0));
        const startingMana = Math.max(0, Number(modifiers.mana || 0));
        const manaPerLevel = Math.max(0, Number(role.manaPerLevel || 0));
        const character = {
            id: "player-" + (globalThis.crypto?.randomUUID?.() || Date.now().toString(36)),
            name, raceId: race.id, classId: role.id, level: 1, xp: 0, manaPerLevel,
            appearance: { skinToneId: skinToneSelect.value, hairColorId: hairColorSelect.value },
            stats: {
                maxHp, hp: maxHp,
                attack: Math.max(0, 10 + Number(modifiers.attack || 0)),
                maxMana: startingMana, mana: startingMana,
                defense: Math.max(0, 5 + Number(modifiers.defense || 0)),
                speed: Math.max(1, 9 + Number(modifiers.speed || 0))
            },
            primaryMinionType: role.primaryMinionType || "bug",
            startingStage: role.startingStage || "",
            startingQuantity: Math.max(0, Number(role.startingQuantity) || 0),
            secondaryMinions: [],
            inventory: [
                { id: "peasant-outfit", name: "Peasant Outfit" },
                ...Array.from({ length: 9 }, () => null)
            ],
            equipment: {},
            startingSkills: Array.isArray(role.startingSkills) ? [...role.startingSkills] : [],
            createdAt: new Date().toISOString()
        };
        const saveButton = document.getElementById("creator-save");
        saveButton.disabled = true;
        error.textContent = "Saving character to the server…";
        fetch(new URL("../api/characters.php", import.meta.url), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            cache: "no-store",
            body: JSON.stringify({ action: "create", character })
        }).then(async response => {
            const result = await response.json().catch(() => ({}));
            if (!response.ok || !result.success) {
                throw new Error(result.error || "Server rejected the character.");
            }
            error.textContent = "Character saved to the shared database. Loading the world…";
            window.location.reload();
        }).catch(saveError => {
            saveButton.disabled = false;
            error.textContent = saveError.message || "Could not save this character to the server.";
            console.error("Server character creation failed.", saveError);
        });
    });
});

document.getElementById("menu-settings")?.addEventListener("click", () => {
    const panel = document.getElementById("menu-subpanel");
    panel.innerHTML = "<strong>Game Settings</strong><label>Show performance HUD <input type='checkbox' checked></label><label>Camera smoothing <input type='checkbox' checked></label>";
    panel.classList.remove("hidden");
});

document.getElementById("menu-audio")?.addEventListener("click", () => {
    const panel = document.getElementById("menu-subpanel");
    const settings = gameAudio.getSettings();
    const controls = [
        { key: "master", label: "Master Volume", description: "Overall game audio level." },
        { key: "music", label: "Background Music" },
        { key: "footsteps", label: "Footsteps", description: "Player footsteps across terrain." },
        { key: "movement", label: "Movement & Gear", description: "Jumping, landing, clothing and armor movement." },
        { key: "combat", label: "Combat", description: "Weapon swings, draws, impacts and clashes." },
        { key: "creatures", label: "Creature Sounds", description: "Creature hit and death sounds." },
        { key: "magic", label: "Magic & Spells" },
        { key: "items", label: "Items & Inventory", description: "Coins, gems and potion sounds." }
    ];

    panel.innerHTML = "<strong>Audio Controls</strong>" + controls.map(control => {
        const percent = Math.round((settings[control.key] ?? 0) * 100);
        const description = control.description
            ? "<p class='menu-audio-description'>" + control.description + "</p>"
            : "";
        return "<div class='menu-audio-control'>" +
            "<label for='menu-audio-" + control.key + "'><span>" + control.label + "</span>" +
            "<output id='menu-audio-" + control.key + "-value' class='menu-audio-value'>" +
            (percent === 0 ? "Off" : percent + "%") + "</output></label>" +
            "<input id='menu-audio-" + control.key + "' data-audio-setting='" + control.key +
            "' type='range' min='0' max='100' step='1' value='" + percent +
            "' aria-label='" + control.label + " volume'>" + description + "</div>";
    }).join("");
    panel.classList.remove("hidden");

    panel.querySelectorAll("[data-audio-setting]").forEach(slider => {
        slider.addEventListener("input", () => {
            const key = slider.dataset.audioSetting;
            const next = Math.max(0, Math.min(100, Number(slider.value) || 0));
            if (key === "master") gameAudio.setMasterVolume(next / 100);
            else gameAudio.setChannelVolume(key, next / 100);

            const value = panel.querySelector("#menu-audio-" + key + "-value");
            if (value) value.textContent = next === 0 ? "Off" : next + "%";
        });
    });
});
document.getElementById("menu-keybindings")?.addEventListener("click", () => {
    const panel = document.getElementById("menu-subpanel");
    panel.innerHTML = "<strong>Key Bindings</strong><div>W / A / S / D or Arrow Keys — Move</div><div>Space — Jump (uses stamina)</div><div>Hold Shift — Sprint (drains stamina)</div><div>Ctrl — Toggle crouch</div><div>M — Toggle World Map</div><div>ESC — Toggle Game Menu</div><div>Click ground — Move swarm; regroup after arrival</div><div>Shift + Click ground — Hold position</div><div>Mouse Wheel — Camera Zoom</div>";
    panel.classList.remove("hidden");
});
document.getElementById("menu-exit")?.addEventListener("click", () => {
    const panel = document.getElementById("menu-subpanel");
    panel.textContent = "The game is running in your browser. You can safely close this browser tab to exit.";
    panel.classList.remove("hidden");
});

refreshOrganization();

const { keys } = createKeyboardManager({
    isInputBlocked: () => isFormElementFocused()
        || !escapeMenu?.classList.contains("hidden")
        || !document.getElementById("character-screen")?.classList.contains("hidden")
});

// Player movement resources and traversal state.
const MAX_PLAYER_STAMINA = 100;
const SPRINT_STAMINA_DRAIN = 24;
const STAMINA_REGEN_RATE = 18;
const JUMP_STAMINA_COST = 15;
const PLAYER_JUMP_SPEED = 8.5;
const PLAYER_GRAVITY = 24;
let playerStamina = MAX_PLAYER_STAMINA;
let playerIsSprinting = false;
let playerIsCrouching = false;
let playerFootstepDistance = 0;
let playerGearSoundTimer = 0;
let playerVerticalVelocity = 0;
let playerJumpHeight = 0;
let playerIsGrounded = true;
let currentPlayerMoveSpeed = CONFIG.playerSpeed;

function playerGroundHeight(x, z) {
    const terrainY = terrainHeight(x, z);
    const waterY = waterSurfaceAt(x, z);
    return waterY === null ? terrainY : Math.max(terrainY, waterY - 0.18);
}

function tryPlayerJump() {
    if (!playerIsGrounded || playerStamina < JUMP_STAMINA_COST) return;
    playerStamina = Math.max(0, playerStamina - JUMP_STAMINA_COST);
    playerVerticalVelocity = PLAYER_JUMP_SPEED;
    playerIsGrounded = false;
    playerJumpAnimationPhase = "start";
    gameSounds.playJump();
}

function updatePlayerVerticalMovement(delta) {
    if (!playerIsGrounded) {
        playerVerticalVelocity -= PLAYER_GRAVITY * delta;
        playerJumpHeight = Math.max(0, playerJumpHeight + playerVerticalVelocity * delta);
        if (playerJumpHeight <= 0) {
            playerJumpHeight = 0;
            playerVerticalVelocity = 0;
            playerIsGrounded = true;
            playerJumpAnimationPhase = playerAnimationActions.has("Jump_Land") ? "land" : "";
            gameSounds.playLanding();
        } else if (playerJumpAnimationPhase === "start" && !playerAnimationActions.has("Jump_Start")) {
            playerJumpAnimationPhase = "air";
        }
    }

    player.position.y = playerGroundHeight(player.position.x, player.position.z) + playerJumpHeight;
}

function updatePlayerStamina(delta, moving) {
    const wantsToSprint = keys.has("shift") && !playerIsCrouching && moving;
    playerIsSprinting = wantsToSprint && playerStamina > 0;
    if (playerIsSprinting) {
        playerStamina = Math.max(0, playerStamina - SPRINT_STAMINA_DRAIN * delta);
        if (playerStamina <= 0) playerIsSprinting = false;
    } else {
        playerStamina = Math.min(MAX_PLAYER_STAMINA, playerStamina + STAMINA_REGEN_RATE * delta);
    }

    currentPlayerMoveSpeed = CONFIG.playerSpeed
        * (playerIsCrouching ? 0.45 : (playerIsSprinting ? 1.65 : 1));

}

function isFormElementFocused() {
    const active = document.activeElement;
    if (!active) return false;

    // Buttons may retain focus after a click; that must not disable game hotkeys.
    // Only text-entry controls should capture keyboard input.
    return active.matches(
        "input, textarea, select, [contenteditable='true'], [role='textbox']"
    ) || Boolean(active.closest("[contenteditable='true'], [role='textbox']"));
}

window.addEventListener("keydown", event => {
    if (event.code === "Escape" && !event.repeat) {
        event.preventDefault();
        if (!document.getElementById("character-screen")?.classList.contains("hidden")) { toggleCharacterScreen(false); return; }
        if (escapeMenu?.classList.contains("hidden")) openEscapeMenu();
        else closeEscapeMenu();
        return;
    }

    // UI controls own keyboard input while focused. Do not trigger game hotkeys.
    if (isFormElementFocused()) {
        keys.clear();
        return;
    }

    if (event.code === "KeyC" && !event.repeat) {
        event.preventDefault();
        if (document.getElementById("character-creator-screen")?.classList.contains("hidden")) {
            toggleCharacterScreen();
        }
        return;
    }

    if (!escapeMenu?.classList.contains("hidden") || !document.getElementById("character-screen")?.classList.contains("hidden")) return;
    if (event.code === "KeyM" && !event.repeat) {
        event.preventDefault();

        const mapPanel = document.getElementById("world-map-panel");
        if (mapPanel) {
            mapPanel.classList.toggle("hidden");

            if (!mapPanel.classList.contains("hidden")) {
                updateWorldMap(true);
            }
        }
    }
});

window.addEventListener("keydown", event => {
    if (isFormElementFocused()) {
        keys.clear();
        return;
    }

    if (!escapeMenu?.classList.contains("hidden") || !document.getElementById("character-screen")?.classList.contains("hidden")) return;

    if (event.code === "ControlLeft" || event.code === "ControlRight") {
        event.preventDefault();
        if (!event.repeat) {
            playerIsCrouching = !playerIsCrouching;
            const transition = playerIsCrouching ? "Crouch_Enter" : "Crouch_Exit";
            playerCrouchAnimationTransition = playerAnimationActions.has(transition) ? transition : "";
            if (playerCrouchAnimationTransition) {
                playPlayerAnimation(playerCrouchAnimationTransition, { once: true, restart: true, fade: 0.1 });
            }
        }
    }

    if (event.code === "Space") {
        event.preventDefault();
        if (!event.repeat) tryPlayerJump();
    }
});

window.addEventListener("keyup", event => {
    keys.delete(event.key.toLowerCase());
    if (event.code === "ShiftLeft" || event.code === "ShiftRight") keys.delete("shift");
});



/* =========================================================
   CAMERA-RELATIVE MOVEMENT
   ========================================================= */

const moveVector = new THREE.Vector3();

let playerIsMoving = false;
let playerWaterRippleTimer = 0;
const resourceOrbMotion = {
    previousVelocityX: 0,
    previousVelocityZ: 0,
    previousScreenVelocity: 0,
    offset: 0,
    offsetVelocity: 0,
    tilt: 0,
    tiltVelocity: 0,
    wavePhase: 0
};

function updateResourceOrbMotion(delta, previousX, previousZ) {
    const safeDelta = Math.max(0.001, Math.min(0.05, delta));
    const state = resourceOrbMotion;
    const velocityX = (player.position.x - previousX) / safeDelta;
    const velocityZ = (player.position.z - previousZ) / safeDelta;
    const speed = Math.hypot(velocityX, velocityZ);
    const screenVelocity = velocityX * cameraRight.x + velocityZ * cameraRight.z;
    const screenAcceleration = (screenVelocity - state.previousScreenVelocity) / safeDelta;
    const accelerationX = (velocityX - state.previousVelocityX) / safeDelta;
    const accelerationZ = (velocityZ - state.previousVelocityZ) / safeDelta;
    state.previousVelocityX = velocityX;
    state.previousVelocityZ = velocityZ;
    state.previousScreenVelocity = screenVelocity;

    // The fluid mass lags behind changes in player velocity, then rocks back
    // through its resting point like liquid inside a moving glass vessel.
    const targetOffset = THREE.MathUtils.clamp(-screenAcceleration * 0.045, -13, 13);
    const targetTilt = THREE.MathUtils.clamp(
        -(screenAcceleration * 1.15 + (accelerationX - accelerationZ) * 0.18),
        -20,
        20
    );
    const spring = 27;
    const damping = 7.2;
    state.offsetVelocity += ((targetOffset - state.offset) * spring - state.offsetVelocity * damping) * safeDelta;
    state.tiltVelocity += ((targetTilt - state.tilt) * spring - state.tiltVelocity * damping) * safeDelta;
    state.offset += state.offsetVelocity * safeDelta;
    state.tilt += state.tiltVelocity * safeDelta;

    const movementAmount = THREE.MathUtils.clamp(speed / 4.2, 0, 1);
    state.wavePhase += safeDelta * (3.2 + speed * 1.7);
    const continuousSway = Math.sin(state.wavePhase) * movementAmount * 3.8;
    const secondarySway = Math.cos(state.wavePhase * 0.73) * movementAmount * 2.2;
    const offset = (state.offset + continuousSway).toFixed(2) + "px";
    const tilt = (state.tilt + secondarySway).toFixed(2) + "deg";
    const waveShift = (Math.sin(state.wavePhase * 1.21) * movementAmount * 9).toFixed(2) + "px";
    const waveAngle = (Math.cos(state.wavePhase * 0.83) * movementAmount * 5).toFixed(2) + "deg";
    const waveDuration = (2.9 - movementAmount * 1.65).toFixed(2) + "s";

    for (const orb of document.querySelectorAll(".resource-orb")) {
        orb.style.setProperty("--slosh-x", offset);
        orb.style.setProperty("--slosh-tilt", tilt);
        orb.style.setProperty("--wave-shift", waveShift);
        orb.style.setProperty("--wave-angle", waveAngle);
        orb.style.setProperty("--wave-duration", waveDuration);
        orb.style.setProperty("--wave-amplitude", (1 + movementAmount * 0.85).toFixed(2));
    }
}

function resolvePlayerObstacleMovement(currentX, currentZ, deltaX, deltaZ) {
    const targetX = currentX + deltaX;
    const targetZ = currentZ + deltaZ;
    const playerCollisionRadius = 0.55;

    if (!minionIsBlocked(targetX, targetZ, playerCollisionRadius)) {
        return { x: targetX, z: targetZ };
    }

    // Slide along the obstacle instead of stopping all movement. Test each
    // axis independently so diagonal approaches cannot cut through a boulder.
    const canMoveX = !minionIsBlocked(targetX, currentZ, playerCollisionRadius);
    const canMoveZ = !minionIsBlocked(currentX, targetZ, playerCollisionRadius);

    if (canMoveX && canMoveZ) {
        return Math.abs(deltaX) >= Math.abs(deltaZ)
            ? { x: targetX, z: currentZ }
            : { x: currentX, z: targetZ };
    }
    if (canMoveX) return { x: targetX, z: currentZ };
    if (canMoveZ) return { x: currentX, z: targetZ };
    return { x: currentX, z: currentZ };
}

const updateCameraRelativeMovement = createCameraRelativeMovement({
    camera,
    player,
    cameraForward,
    cameraRight,
    worldUp,
    moveVector,
    getMoveSpeed: () => currentPlayerMoveSpeed,
    beforeMovement: (delta, moving) => updatePlayerStamina(delta, moving),
    updateVerticalMovement: updatePlayerVerticalMovement,
    resolveHorizontalMovement: resolvePlayerObstacleMovement
});

function updateMovement(delta) {
    playerIsMoving = false;
    if (escapeMenu && !escapeMenu.classList.contains("hidden")) {
        playerIsSprinting = false;
        updatePlayerVerticalMovement(delta);
        updatePlayerStamina(delta, false);
        return;
    }

    const movement = updateCameraRelativeMovement(delta, keys);
    playerIsMoving = movement.isMoving;
}

function updatePlayerFootstepAudio(delta, startX, startZ) {
    if (!playerIsGrounded || !playerIsMoving || (escapeMenu && !escapeMenu.classList.contains("hidden"))) {
        playerFootstepDistance = 0;
        playerGearSoundTimer = 0;
        return;
    }

    const movedDistance = Math.hypot(player.position.x - startX, player.position.z - startZ);
    if (movedDistance < 0.0005) return;

    playerFootstepDistance += movedDistance;
    const strideDistance = playerIsCrouching ? 2.0 : (playerIsSprinting ? 2.45 : 2.25);
    if (playerFootstepDistance >= strideDistance) {
        playerFootstepDistance %= strideDistance;
        const waterSurface = waterSurfaceAt(player.position.x, player.position.z);
        const biome = getBiome(player.position.x, player.position.z);
        const material = waterSurface !== null || biome === "marsh" ? "mud"
            : biome === "forest" ? "leaves"
            : biome === "highlands" ? "stone"
            : "grass";
        gameSounds.playFootstep(material, {
            rate: playerIsCrouching ? 0.84 : (playerIsSprinting ? 1.12 : 1)
        });
    }

    playerGearSoundTimer += delta;
    if (playerGearSoundTimer >= 4.2) {
        playerGearSoundTimer = 0;
        if (Math.random() < 0.22) {
            const outfitName = String(activeCharacter?.equipment?.outfit?.name || "").toLowerCase();
            const armored = /armor|armour|chain|plate|mail/.test(outfitName);
            gameSounds.playGearMovement(armored);
        }
    }
}
/* =========================================================
   WORLD MAP
   ========================================================= */

const worldMapPanel = document.getElementById("world-map-panel");
const worldMapCanvas = document.getElementById("world-map-canvas");
const worldMapCoordinates = document.getElementById("world-map-coordinates");
const worldMapContext = worldMapCanvas
    ? worldMapCanvas.getContext("2d")
    : null;

const WORLD_MAP = {
    resolution: 160,
    radius: 2048,
    minRadius: 512,
    maxRadius: 4096,
    updateInterval: 1000,
    lastUpdate: 0,
    imageData: null,
    colors: {
        forest: [64, 93, 59],
        grassland: [104, 124, 76],
        meadow: [145, 166, 93],
        highlands: [119, 119, 108],
        marsh: [82, 107, 87]
    }
};

if (worldMapContext) {
    WORLD_MAP.imageData = worldMapContext.createImageData(
        WORLD_MAP.resolution,
        WORLD_MAP.resolution
    );
}

const worldMapZoomIn = document.getElementById("world-map-zoom-in");
const worldMapZoomOut = document.getElementById("world-map-zoom-out");

if (worldMapZoomIn) {
    worldMapZoomIn.addEventListener("click", () => {
        WORLD_MAP.radius = Math.max(WORLD_MAP.minRadius, WORLD_MAP.radius / 2);
        updateWorldMap(true);
    });
}

if (worldMapZoomOut) {
    worldMapZoomOut.addEventListener("click", () => {
        WORLD_MAP.radius = Math.min(WORLD_MAP.maxRadius, WORLD_MAP.radius * 2);
        updateWorldMap(true);
    });
}

let worldMapInputAngle = 0;

function updateWorldMap(force = false) {
    if (!worldMapPanel || !worldMapCanvas || !worldMapContext) return;
    if (worldMapPanel.classList.contains("hidden")) return;

    const now = performance.now();

    if (!force && now - WORLD_MAP.lastUpdate < WORLD_MAP.updateInterval) {
        return;
    }

    WORLD_MAP.lastUpdate = now;

    const resolution = WORLD_MAP.resolution;
    const radius = WORLD_MAP.radius;
    const center = (resolution - 1) / 2;
    const worldUnitsPerPixel = (radius * 2) / resolution;
    const playerX = player.position.x;
    const playerZ = player.position.z;
    const pixels = WORLD_MAP.imageData.data;
    const markerCenter = resolution / 2;

    for (let py = 0; py < resolution; py++) {
        const worldZ = playerZ + (py - center) * worldUnitsPerPixel;

        for (let px = 0; px < resolution; px++) {
            const worldX = playerX + (px - center) * worldUnitsPerPixel;

            const biome = getBiome(worldX, worldZ);
            const base = WORLD_MAP.colors[biome] || WORLD_MAP.colors.grassland;

            // Actual procedural terrain elevation.
            const elevation = terrainHeight(worldX, worldZ);

            // Directional hill shading from the same terrain function.
            const eastHeight = terrainHeight(
                worldX + worldUnitsPerPixel,
                worldZ
            );
            const southHeight = terrainHeight(
                worldX,
                worldZ + worldUnitsPerPixel
            );

            const slope = (eastHeight - elevation) +
                          (southHeight - elevation);

            const elevationShade = Math.max(
                0.62,
                Math.min(1.30, 0.94 + elevation * 0.012)
            );

            const hillShade = Math.max(
                0.78,
                Math.min(1.16, 1.0 - slope * 0.012)
            );

            const shade = elevationShade * hillShade;
            const index = (py * resolution + px) * 4;

            pixels[index] = Math.min(255, base[0] * shade);
            pixels[index + 1] = Math.min(255, base[1] * shade);
            pixels[index + 2] = Math.min(255, base[2] * shade);
            pixels[index + 3] = 255;
        }
    }

    worldMapContext.putImageData(WORLD_MAP.imageData, 0, 0);

    // Draw the same world-space river centerline used by terrain carving.
    // At the widest map zoom the real river would be less than one pixel,
    // so preserve a readable minimum cartographic width.
    {
        const riverStartZ = playerZ - radius;
        const riverEndZ = playerZ + radius;
        const riverStep = Math.max(4, worldUnitsPerPixel * 0.45);
        const riverPoints = [];

        for (let wz = riverStartZ; wz <= riverEndZ + riverStep; wz += riverStep) {
            const wx = riverCenterX(wz);
            const mapX = markerCenter + (wx - playerX) / worldUnitsPerPixel;
            const mapY = markerCenter + (wz - playerZ) / worldUnitsPerPixel;
            riverPoints.push([mapX, mapY]);
        }

        const riverWidth = Math.max(2.4, (9.8 / worldUnitsPerPixel));
        worldMapContext.lineCap = "round";
        worldMapContext.lineJoin = "round";
        worldMapContext.beginPath();
        riverPoints.forEach(([x, y], index) => {
            if (index === 0) worldMapContext.moveTo(x, y);
            else worldMapContext.lineTo(x, y);
        });
        worldMapContext.strokeStyle = "rgba(16, 39, 45, 0.9)";
        worldMapContext.lineWidth = riverWidth + 2;
        worldMapContext.stroke();

        worldMapContext.beginPath();
        riverPoints.forEach(([x, y], index) => {
            if (index === 0) worldMapContext.moveTo(x, y);
            else worldMapContext.lineTo(x, y);
        });
        worldMapContext.strokeStyle = "#397f91";
        worldMapContext.lineWidth = riverWidth;
        worldMapContext.stroke();

        // Pale central glint separates the water from the dark bank at
        // overview zoom without making the river unnaturally wide.
        worldMapContext.beginPath();
        riverPoints.forEach(([x, y], index) => {
            if (index === 0) worldMapContext.moveTo(x, y);
            else worldMapContext.lineTo(x, y);
        });
        worldMapContext.strokeStyle = "rgba(166, 213, 216, 0.52)";
        worldMapContext.lineWidth = Math.max(0.7, riverWidth * 0.18);
        worldMapContext.stroke();
    }

    // Guaranteed test pond: same world coordinates as the 3D test mesh.
    const testPondMapX = markerCenter + (0 - playerX) / worldUnitsPerPixel;
    const testPondMapY = markerCenter + (45 - playerZ) / worldUnitsPerPixel;
    const testPondMapRadius = 10 / worldUnitsPerPixel;

    if (
        testPondMapX >= 0 && testPondMapX < resolution &&
        testPondMapY >= 0 && testPondMapY < resolution
    ) {
        worldMapContext.beginPath();
        worldMapContext.arc(
            testPondMapX,
            testPondMapY,
            Math.max(2, testPondMapRadius),
            0,
            Math.PI * 2
        );
        worldMapContext.fillStyle = "#397f91";
        worldMapContext.fill();
        worldMapContext.strokeStyle = "#a6d5d8";
        worldMapContext.lineWidth = 1;
        worldMapContext.stroke();
    }


    // Fixed player marker at the center of the moving map.

    worldMapContext.beginPath();
    worldMapContext.arc(markerCenter, markerCenter, 4, 0, Math.PI * 2);
    worldMapContext.fillStyle = "#f4d47e";
    worldMapContext.fill();
    worldMapContext.lineWidth = 1.5;
    worldMapContext.strokeStyle = "#171b14";
    worldMapContext.stroke();

    // Map direction follows keyboard input, independently of camera orientation.
    const east = keys.has("a") || keys.has("arrowleft") ? 1 : 0;
    const west = keys.has("d") || keys.has("arrowright") ? 1 : 0;
    const north = keys.has("w") || keys.has("arrowup") ? 1 : 0;
    const south = keys.has("s") || keys.has("arrowdown") ? 1 : 0;

    const inputX = west - east;
    const inputY = south - north;

    if (inputX !== 0 || inputY !== 0) {
        worldMapInputAngle = Math.atan2(-inputX, inputY);
    }

    worldMapContext.save();
    worldMapContext.translate(markerCenter, markerCenter);
    worldMapContext.rotate(worldMapInputAngle);
    worldMapContext.beginPath();
    worldMapContext.moveTo(0, 11);
    worldMapContext.lineTo(-5, -5);
    worldMapContext.lineTo(5, -5);
    worldMapContext.closePath();
    worldMapContext.fillStyle = "#fff1c2";
    worldMapContext.strokeStyle = "#171b14";
    worldMapContext.lineWidth = 1;
    worldMapContext.fill();
    worldMapContext.stroke();
    worldMapContext.restore();

    worldMapCoordinates.textContent =
        "X: " + playerX.toFixed(1) + "   Z: " + playerZ.toFixed(1);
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
    const zoomFactor = Math.exp(event.deltaY * 0.0015);

    CONFIG.cameraZoom *= zoomFactor;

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

const spawnTestWolfButton = document.getElementById("spawn-test-wolf");
const armyTestStatus = document.getElementById("army-test-status");

spawnTestWolfButton?.addEventListener("click", () => {
    const size = WORLD.chunkSize;
    const playerChunkX = Math.round(player.position.x / size);
    const playerChunkZ = Math.round(player.position.z / size);
    const chunk = Array.from(WORLD.chunks.values()).find(item =>
        item.cx === playerChunkX && item.cz === playerChunkZ
    );

    if (!chunk) {
        if (armyTestStatus) armyTestStatus.textContent = "Nearby terrain is still loading. Try again in a moment.";
        return;
    }

    if (!chunk.wildlife) {
        chunk.wildlife = createWildlifeChunk(
            chunk.group, chunk.cx, chunk.cz, size, terrainHeight, getBiome
        );
    }

    const localX = THREE.MathUtils.clamp(
        player.position.x + 6 - chunk.cx * size,
        -size * 0.5 + 5,
        size * 0.5 - 5
    );
    const localZ = THREE.MathUtils.clamp(
        player.position.z + 4 - chunk.cz * size,
        -size * 0.5 + 5,
        size * 0.5 - 5
    );
    const worldX = chunk.cx * size + localX;
    const worldZ = chunk.cz * size + localZ;
    const wolf = spawnWildlifeTestAnimal(
        chunk.wildlife, chunk.group, chunk.cx, chunk.cz, size,
        worldX, worldZ, terrainHeight
    );

    if (!wolf) {
        if (armyTestStatus) armyTestStatus.textContent = "Wolf model unavailable. Check the wildlife model load in the console.";
        return;
    }

    const distance = Math.hypot(worldX - player.position.x, worldZ - player.position.z);
    if (armyTestStatus) {
        armyTestStatus.textContent = "Hostile test wolf spawned " + distance.toFixed(1) + " units away.";
    }
});

const CHARACTER_ATTRIBUTE_DEFINITIONS = {
    strength: { label: "Strength", description: "+2 Attack", effect: stats => { stats.attack = Math.max(0, Number(stats.attack) || 10) + 2; } },
    agility: { label: "Agility", description: "+0.25 Movement Speed", effect: stats => { stats.speed = Math.max(1, Number(stats.speed) || 9) + 0.25; } },
    vitality: { label: "Vitality", description: "+5 Maximum Health", effect: stats => { stats.maxHp = Math.max(1, Number(stats.maxHp) || 100) + 5; stats.hp = Math.min(stats.maxHp, Math.max(0, Number(stats.hp) || 0) + 5); } },
    intellect: { label: "Intellect", description: "+5 Maximum Mana", effect: stats => { stats.maxMana = Math.max(0, Number(stats.maxMana) || 0) + 5; stats.mana = Math.min(stats.maxMana, Math.max(0, Number(stats.mana) || 0) + 5); } },
    willpower: { label: "Willpower", description: "+1 Defense", effect: stats => { stats.defense = Math.max(0, Number(stats.defense) || 5) + 1; } }
};

function normalizeCharacterAttributes(character) {
    if (!character) return;
    character.attributes ||= {};
    for (const key of Object.keys(CHARACTER_ATTRIBUTE_DEFINITIONS)) {
        const value = Number(character.attributes[key]);
        character.attributes[key] = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 5;
    }
    character.attributePoints = Math.max(0, Math.floor(Number(character.attributePoints) || 0));
}

function allocateCharacterAttribute(attribute) {
    if (!activeCharacter || !CHARACTER_ATTRIBUTE_DEFINITIONS[attribute]) return;
    normalizeCharacterAttributes(activeCharacter);
    if (activeCharacter.attributePoints < 1) return;
    const stats = activeCharacter.stats || (activeCharacter.stats = {});
    CHARACTER_ATTRIBUTE_DEFINITIONS[attribute].effect(stats);
    activeCharacter.attributes[attribute] += 1;
    activeCharacter.attributePoints -= 1;
    saveActivePlayerCharacter();
    renderCharacterScreen();
    updateHUD();
}

function chooseCharacterSpecialization(specializationId) {
    if (!activeCharacter || Number(activeCharacter.level || 1) < 5 || activeCharacter.specializationId) return;
    const role = (playerClasses.classes || []).find(item => item.id === activeCharacter.classId);
    const specialization = role?.specializations?.find(item => item.id === specializationId);
    if (!specialization) return;
    const stats = activeCharacter.stats || (activeCharacter.stats = {});
    const bonuses = specialization.bonuses || {};
    for (const key of ["attack", "defense", "speed", "maxHp", "maxMana"]) {
        const amount = Number(bonuses[key]) || 0;
        if (amount) stats[key] = Math.max(0, Number(stats[key]) || 0) + amount;
    }
    for (const key of ["hp", "mana"]) {
        const amount = Number(bonuses[key]) || 0;
        if (amount) {
            const maximum = key === "hp" ? Number(stats.maxHp) || 0 : Number(stats.maxMana) || 0;
            stats[key] = Math.min(maximum, Math.max(0, Number(stats[key]) || 0) + amount);
        }
    }
    activeCharacter.specializationId = specialization.id;
    saveActivePlayerCharacter();
    renderCharacterScreen();
    updateHUD();
}

function characterXpForNextLevel(level) {
    return Math.max(100, Math.floor(100 * Math.pow(Math.max(1, Number(level) || 1), 1.5)));
}

async function persistCharacterEquipment() {
    if (!activeCharacter?.id) return false;
    try {
        const response = await fetch(new URL("../api/characters.php", import.meta.url), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            cache: "no-store",
            body: JSON.stringify({
                action: "update-equipment",
                characterId: activeCharacter.id,
                inventory: Array.isArray(activeCharacter.inventory) ? activeCharacter.inventory : [],
                equipment: activeCharacter.equipment || {}
            })
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || !result.success) {
            throw new Error(result.error || "The server rejected the equipment update.");
        }
        return true;
    } catch (error) {
        console.error("Could not save character inventory/equipment to the server.", error);
        return false;
    }
}

function saveActivePlayerCharacter() {
    if (!activeCharacter?.id) return;
    try {
        const stats = activeCharacter.stats || {};
        localStorage.setItem("swarmlord2.characterProgress." + activeCharacter.id, JSON.stringify({
            level: activeCharacter.level,
            xp: activeCharacter.xp,
            attributes: activeCharacter.attributes || {},
            attributePoints: activeCharacter.attributePoints || 0,
            specializationId: activeCharacter.specializationId || null
        }));
    } catch (error) {
        console.warn("Could not save local character progression.", error);
    }
}

function awardCharacterExperience(amount) {
    if (!activeCharacter) return { awarded: 0, levelsGained: 0 };
    const awarded = Math.max(0, Number(amount) || 0);
    if (!awarded) return { awarded: 0, levelsGained: 0 };

    const classDefinition = (playerClasses.classes || []).find(item => item.id === activeCharacter.classId);
    const manaPerLevel = Math.max(0, Number(classDefinition?.manaPerLevel ?? activeCharacter.manaPerLevel) || 0);
    activeCharacter.manaPerLevel = manaPerLevel;
    activeCharacter.level = Math.max(1, Number(activeCharacter.level) || 1);
    activeCharacter.xp = Math.max(0, Number(activeCharacter.xp) || 0) + awarded;

    let levelsGained = 0;
    let xpNeeded = characterXpForNextLevel(activeCharacter.level);
    while (activeCharacter.xp >= xpNeeded) {
        activeCharacter.xp -= xpNeeded;
        activeCharacter.level += 1;
        levelsGained += 1;
        normalizeCharacterAttributes(activeCharacter);
        activeCharacter.attributePoints += 3;
        const stats = activeCharacter.stats || (activeCharacter.stats = {});
        const manaGain = manaPerLevel;
        stats.maxMana = Math.max(0, Number(stats.maxMana) || 0) + manaGain;
        stats.mana = Math.min(stats.maxMana, Math.max(0, Number(stats.mana) || 0) + manaGain);
        xpNeeded = characterXpForNextLevel(activeCharacter.level);
    }

    saveActivePlayerCharacter();
    renderCharacterScreen();
    updateHUD();
    return { awarded, levelsGained, level: activeCharacter.level, xp: activeCharacter.xp, xpToNextLevel: xpNeeded };
}

// Gameplay systems can award XP through this single progression entry point.
window.swarmlordCharacterProgression = {
    awardExperience: awardCharacterExperience,
    xpForNextLevel: characterXpForNextLevel
};

function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[char]);
}

function getInventoryItemName(item) {
    if (!item) return "";
    if (typeof item === "string") return item;
    return String(item.name || item.title || item.label || item.id || "");
}

function getOutfitModelKey(item) {
    const normalized = getInventoryItemName(item).toLowerCase().replace(/[_-]+/g, " ");
    return normalized.includes("peasant") && normalized.includes("outfit")
        ? "peasant-outfit"
        : "";
}

function getInventoryItemId(item) {
    if (!item) return "";
    return typeof item === "string" ? item : String(item.id || "");
}

async function getItemCatalogDefinition(item) {
    if (!itemCatalogLoadPromise) {
        const catalogUrl = new URL("../data/items.json", import.meta.url);
        itemCatalogLoadPromise = fetch(catalogUrl.href, { cache: "no-cache" })
            .then(response => {
                if (!response.ok) throw new Error("Could not load the item catalog: HTTP " + response.status);
                return response.json();
            })
            .catch(error => {
                itemCatalogLoadPromise = null;
                throw error;
            });
    }
    const catalog = await itemCatalogLoadPromise;
    const itemId = getInventoryItemId(item);
    const items = Array.isArray(catalog?.items) ? catalog.items : [];
    return items.find(entry => String(entry.id || "") === itemId) || null;
}

function isWeaponInventoryItem(item) {
    if (!item) return false;
    if (typeof item === "object" && String(item.category || "").toLowerCase() === "weapon") return true;
    const name = getInventoryItemName(item).toLowerCase();
    return /dagger|knife|sword|axe|bow|staff|spear|mace|club|crossbow/.test(name);
}

function findRightHandBone(preferredName = "RightHand") {
    if (!playerModelRoot) return null;
    const bones = [];
    playerModelRoot.traverse(object => {
        if (object.isBone) bones.push(object);
    });
    const exactNames = [
        preferredName, "RightHand", "rightHand", "hand.R", "Hand.R", "mixamorig:RightHand",
        "mixamorigRightHand", "Right_Hand", "right_hand", "hand_r", "r_hand",
        "Elf_Male_Hand_R", "Hand_R"
    ];
    for (const name of exactNames) {
        const match = bones.find(bone => bone.name.toLowerCase() === name.toLowerCase());
        if (match) return match;
    }
    return bones.find(bone => /right.*hand|hand.*right|hand[._ -]?r$|^r[._ -]?hand$/i.test(bone.name)) || null;
}

async function ensureWeaponAsset(definition) {
    const modelPath = String(definition?.runtimeModel || definition?.masterSource || "").trim();
    if (!modelPath) throw new Error("The weapon has no runtime model or master source configured.");
    if (!weaponAssetPromises.has(modelPath)) {
        const modelUrl = new URL("../" + modelPath.replace(/^\/+/, ""), import.meta.url);
        weaponAssetPromises.set(modelPath, new GLTFLoader().loadAsync(modelUrl.href).catch(error => {
            weaponAssetPromises.delete(modelPath);
            throw error;
        }));
    }
    return weaponAssetPromises.get(modelPath);
}

function ensurePeasantOutfitInventory(character) {
    if (!character) return false;
    character.inventory = Array.isArray(character.inventory) ? character.inventory : [];
    character.equipment ||= {};

    const alreadyOwned = Boolean(
        character.equipment.outfit &&
        getOutfitModelKey(character.equipment.outfit) === "peasant-outfit"
    ) || character.inventory.some(item => getOutfitModelKey(item) === "peasant-outfit");

    if (alreadyOwned) return false;

    const emptySlot = Array.from({ length: 10 }, (_, index) => index)
        .find(index => !character.inventory[index]);

    if (emptySlot === undefined) {
        character.inventory.push({ id: "peasant-outfit", name: "Peasant Outfit" });
    } else {
        character.inventory[emptySlot] = { id: "peasant-outfit", name: "Peasant Outfit" };
    }
    return true;
}

async function getOutfitCatalogDefinition(outfit, selection) {
    if (!outfitCatalogLoadPromise) {
        const catalogUrl = new URL("../data/items.json", import.meta.url);
        outfitCatalogLoadPromise = fetch(catalogUrl.href, { cache: "no-cache" })
            .then(response => {
                if (!response.ok) throw new Error("Could not load the outfit item catalog: HTTP " + response.status);
                return response.json();
            })
            .catch(error => {
                outfitCatalogLoadPromise = null;
                throw error;
            });
    }

    const catalog = await outfitCatalogLoadPromise;
    const items = Array.isArray(catalog?.items) ? catalog.items : [];
    const outfitId = typeof outfit === "object" ? String(outfit.id || "") : "";
    if (outfitId) {
        const exact = items.find(item => String(item.id || "") === outfitId);
        if (exact) return exact;
    }

    const normalize = value => String(value || "").toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
    const name = normalize(getInventoryItemName(outfit));
    const matches = items.filter(item =>
        item.category === "outfit" && normalize(item.name) === name
    );
    return matches.find(item => normalize(item.gender) === selection.gender) || matches[0] || null;
}

function createUpperBodyOnlyMesh(sourceMesh) {
    const sourceGeometry = sourceMesh.geometry;
    const skinIndices = sourceGeometry.getAttribute("skinIndex");
    const skinWeights = sourceGeometry.getAttribute("skinWeight");
    const skeleton = sourceMesh.skeleton;

    if (!sourceMesh.isSkinnedMesh || !skinIndices || !skinWeights || !skeleton?.bones?.length) {
        throw new Error("The character body cannot be separated: its skinned geometry or skeleton is missing.");
    }

    const legBoneIndices = new Set();
    skeleton.bones.forEach((bone, index) => {
        const name = String(bone.name || "").toLowerCase();
        if (/^(thigh|calf|foot|ball|shin|ankle|toe)(_|$)/.test(name)) {
            legBoneIndices.add(index);
        }
    });
    if (!legBoneIndices.size) {
        throw new Error("The character skeleton has no recognized leg bones; refusing to hide the original body.");
    }

    const legInfluence = vertexIndex => {
        let total = 0;
        for (let slot = 0; slot < 4; slot++) {
            const boneIndex = slot === 0 ? skinIndices.getX(vertexIndex)
                : slot === 1 ? skinIndices.getY(vertexIndex)
                : slot === 2 ? skinIndices.getZ(vertexIndex)
                : skinIndices.getW(vertexIndex);
            const weight = slot === 0 ? skinWeights.getX(vertexIndex)
                : slot === 1 ? skinWeights.getY(vertexIndex)
                : slot === 2 ? skinWeights.getZ(vertexIndex)
                : skinWeights.getW(vertexIndex);
            if (legBoneIndices.has(boneIndex)) total += weight;
        }
        return total;
    };

    const sourceIndex = sourceGeometry.index;
    const vertexCount = sourceGeometry.getAttribute("position")?.count || 0;
    const triangleCount = Math.floor((sourceIndex ? sourceIndex.count : vertexCount) / 3);
    const outputIndices = [];
    const outputGroups = [];
    let activeGroup = null;

    const sourceGroups = sourceGeometry.groups || [];
    const materialForOffset = offset => {
        const group = sourceGroups.find(entry => offset >= entry.start && offset < entry.start + entry.count);
        return group ? group.materialIndex : 0;
    };

    for (let triangle = 0; triangle < triangleCount; triangle++) {
        const offset = triangle * 3;
        const a = sourceIndex ? sourceIndex.getX(offset) : offset;
        const b = sourceIndex ? sourceIndex.getX(offset + 1) : offset + 1;
        const c = sourceIndex ? sourceIndex.getX(offset + 2) : offset + 2;
        const influences = [legInfluence(a), legInfluence(b), legInfluence(c)];
        const average = (influences[0] + influences[1] + influences[2]) / 3;
        const isLegTriangle = influences.every(value => value >= 0.40) || average >= 0.68;
        if (isLegTriangle) continue;

        const materialIndex = materialForOffset(offset);
        const outputStart = outputIndices.length;
        outputIndices.push(a, b, c);
        if (activeGroup && activeGroup.materialIndex === materialIndex &&
            activeGroup.start + activeGroup.count === outputStart) {
            activeGroup.count += 3;
        } else {
            activeGroup = { start: outputStart, count: 3, materialIndex };
            outputGroups.push(activeGroup);
        }
    }

    if (!outputIndices.length) {
        throw new Error("Upper-body separation produced no triangles; the original character body was left visible.");
    }

    const geometry = sourceGeometry.clone();
    geometry.setIndex(outputIndices);
    geometry.clearGroups();
    outputGroups.forEach(group => geometry.addGroup(group.start, group.count, group.materialIndex));

    const upperBody = new THREE.SkinnedMesh(geometry, sourceMesh.material);
    upperBody.name = "Elf_Male_Body_UpperBody";
    upperBody.userData.swarmlordDerivedBodyGeometry = true;
    upperBody.bindMode = sourceMesh.bindMode;
    upperBody.bind(skeleton, sourceMesh.bindMatrix);
    upperBody.bindMatrixInverse.copy(sourceMesh.bindMatrixInverse);
    upperBody.position.copy(sourceMesh.position);
    upperBody.quaternion.copy(sourceMesh.quaternion);
    upperBody.scale.copy(sourceMesh.scale);
    upperBody.matrix.copy(sourceMesh.matrix);
    upperBody.matrixAutoUpdate = sourceMesh.matrixAutoUpdate;
    upperBody.castShadow = sourceMesh.castShadow;
    upperBody.receiveShadow = sourceMesh.receiveShadow;
    upperBody.frustumCulled = sourceMesh.frustumCulled;
    upperBody.renderOrder = sourceMesh.renderOrder;
    upperBody.morphTargetDictionary = sourceMesh.morphTargetDictionary
        ? { ...sourceMesh.morphTargetDictionary }
        : undefined;
    upperBody.morphTargetInfluences = sourceMesh.morphTargetInfluences
        ? sourceMesh.morphTargetInfluences.slice()
        : undefined;

    return upperBody;
}

async function applyEquippedOutfit() {
    const outfit = activeCharacter?.equipment?.outfit;
    if (!outfit || getOutfitModelKey(outfit) !== "peasant-outfit" || !playerModelRoot || !playerVisualRoot) return;

    const selection = getPlayerModelSelection(activeCharacter);
    if (selection.race !== "elf" || selection.gender !== "male") {
        console.warn("The Peasant outfit is currently available only for Elf Male.");
        return;
    }

    try {
        const definition = await getOutfitCatalogDefinition(outfit, selection);
        if (!peasantOutfitLoadPromise) {
            const modelUrl = new URL(
                "../public/assets/models/outfits/Elf_Male_Peasant_Master.glb",
                import.meta.url
            );
            peasantOutfitLoadPromise = new GLTFLoader().loadAsync(modelUrl.href);
        }

        const outfitAsset = await peasantOutfitLoadPromise;
        const targetRoot = playerVisualRoot;
        if (!targetRoot || targetRoot !== playerVisualRoot || !playerModelRoot ||
            activeCharacter?.equipment?.outfit !== outfit) return;

        removeEquippedOutfit();

        const outfitScene = outfitAsset.scene;
        outfitScene.name = "Equipped_Male_Peasant_Master";
        outfitScene.userData.swarmlordEquippedOutfit = true;
        targetRoot.add(outfitScene);

        const hiddenMeshes = [];
        const bodyMeshes = [];
        if (definition?.showUpperBodyOnly === true) {
            playerModelRoot.traverse(object => {
                if (object.isSkinnedMesh && object.name === "Elf_Male_Body") bodyMeshes.push(object);
            });
            if (bodyMeshes.length !== 1) {
                throw new Error("Upper-body-only is enabled, but exactly one Elf_Male_Body mesh was not found.");
            }

            const sourceBody = bodyMeshes[0];
            const upperBody = createUpperBodyOnlyMesh(sourceBody);
            sourceBody.parent.add(upperBody);
            hiddenMeshes.push({ mesh: sourceBody, visible: sourceBody.visible });
            sourceBody.visible = false;
            equippedOutfitBodyMeshes = [upperBody];
        }

        equippedOutfitMeshes = [outfitScene];
        equippedOutfitHiddenMeshes = hiddenMeshes;

        // The outfit keeps its original authored skeleton, weights and transforms.
        equippedOutfitAnimationMixer = new THREE.AnimationMixer(outfitScene);
        equippedOutfitAnimationActions = new Map();
        for (const clip of playerAnimationLibrary?.animations || []) {
            equippedOutfitAnimationActions.set(clip.name, equippedOutfitAnimationMixer.clipAction(clip));
        }

        // The outfit uses its own authored rig and mixer. Give it the same
        // upper-body-only attack layer as the character so the outfit's
        // skeleton follows the swing without replacing its locomotion action.
        equippedOutfitUpperBodyAttackAction = null;
        if (playerAttackAnimationName) {
            const sourceAttackClip = playerAnimationActions.get(playerAttackAnimationName)?.getClip();
            const upperBodyTrackPattern = /spine|chest|neck|head|clavicle|shoulder|arm|forearm|elbow|wrist|hand|finger|thumb/i;
            const upperBodyTracks = (sourceAttackClip?.tracks || []).filter(track => {
                try {
                    const parsed = THREE.PropertyBinding.parseTrackName(track.name);
                    const nodeName = String(parsed.nodeName || "");
                    const bone = outfitScene.getObjectByName(nodeName);
                    return Boolean(bone?.isBone && upperBodyTrackPattern.test(nodeName));
                } catch {
                    return false;
                }
            });
            if (upperBodyTracks.length) {
                const upperBodyClip = new THREE.AnimationClip(
                    sourceAttackClip.name + "_OutfitUpperBody",
                    sourceAttackClip.duration,
                    upperBodyTracks.map(track => track.clone())
                );
                equippedOutfitUpperBodyAttackAction = equippedOutfitAnimationMixer.clipAction(upperBodyClip);
            } else {
                console.warn("Peasant outfit rig has no matching upper-body attack tracks; outfit will continue following locomotion only.");
            }
        }
        activeEquippedOutfitAction = null;
        if (activePlayerAction) {
            const currentName = activePlayerAction.getClip().name;
            playEquippedOutfitAnimation(currentName, { restart: true });
            if (activeEquippedOutfitAction) {
                activeEquippedOutfitAction.time = activePlayerAction.time;
                activeEquippedOutfitAction.timeScale = activePlayerAction.timeScale;
            }
        }

        console.info("Peasant outfit equipped.", {
            source: "../public/assets/models/outfits/Elf_Male_Peasant_Master.glb",
            showUpperBodyOnly: definition?.showUpperBodyOnly === true,
            hiddenCharacterMeshes: hiddenMeshes.map(entry => entry.mesh.name),
            derivedCharacterMeshes: equippedOutfitBodyMeshes.map(mesh => mesh.name),
            outfitRigAnimated: equippedOutfitAnimationActions.size > 0
        });
    } catch (error) {
        console.error("Could not equip Peasant Outfit.", error);
        removeEquippedOutfit();
    }
}

function removeEquippedOutfit() {
    if (equippedOutfitAnimationMixer) {
        equippedOutfitAnimationMixer.stopAllAction();
        if (equippedOutfitMeshes[0]) {
            equippedOutfitAnimationMixer.uncacheRoot(equippedOutfitMeshes[0]);
        }
    }
    equippedOutfitAnimationMixer = null;
    equippedOutfitAnimationActions.clear();
    equippedOutfitUpperBodyAttackAction = null;
    activeEquippedOutfitAction = null;

    for (const object of equippedOutfitMeshes) object.parent?.remove(object);
    equippedOutfitMeshes = [];

    for (const mesh of equippedOutfitBodyMeshes) {
        mesh.parent?.remove(mesh);
        if (mesh.userData.swarmlordDerivedBodyGeometry) mesh.geometry?.dispose();
    }
    equippedOutfitBodyMeshes = [];

    for (const entry of equippedOutfitHiddenMeshes) {
        if (entry.mesh) entry.mesh.visible = entry.visible;
    }
    equippedOutfitHiddenMeshes = [];
}

async function applyEquippedWeapon() {
    const weapon = activeCharacter?.equipment?.weapon;
    if (!weapon || !playerModelRoot) return;

    const definition = await getItemCatalogDefinition(weapon);
    if (!definition || String(definition.category || "").toLowerCase() !== "weapon") {
        throw new Error("The equipped item is not defined as a weapon in data/items.json.");
    }
    const preferredHandBone = String(definition.attachment?.bone || "RightHand");
    const handBone = findRightHandBone(preferredHandBone);
    if (!handBone) {
        const boneNames = [];
        playerModelRoot.traverse(object => { if (object.isBone) boneNames.push(object.name); });
        throw new Error("Could not find the character's right-hand bone. Available bones: " + boneNames.join(", "));
    }

    const asset = await ensureWeaponAsset(definition);
    if (activeCharacter?.equipment?.weapon !== weapon || !playerModelRoot) return;

    removeEquippedWeapon();
    const weaponRoot = asset.scene.clone(true);
    weaponRoot.name = "Equipped_" + String(definition.id || "Weapon").replace(/[^a-z0-9_-]/gi, "_");
    weaponRoot.userData.swarmlordEquippedWeapon = true;

    const attachment = definition.attachment && typeof definition.attachment === "object"
        ? definition.attachment
        : {};
    const position = Array.isArray(attachment.position) ? attachment.position : [0, 0, 0];
    const rotation = Array.isArray(attachment.rotation) ? attachment.rotation : [0, 0, 0];
    const scale = Number(attachment.scale) > 0 ? Number(attachment.scale) : 1;

    weaponRoot.position.set(
        Number(position[0]) || 0,
        Number(position[1]) || 0,
        Number(position[2]) || 0
    );
    weaponRoot.rotation.set(
        Number(rotation[0]) || 0,
        Number(rotation[1]) || 0,
        Number(rotation[2]) || 0
    );
    weaponRoot.scale.setScalar(scale);
    weaponRoot.traverse(object => {
        if (!object.isMesh) return;
        object.castShadow = true;
        object.receiveShadow = true;
        object.frustumCulled = true;
    });

    handBone.add(weaponRoot);
    equippedWeaponRoot = weaponRoot;
    equippedWeaponBone = handBone;
    console.info("Weapon attached to character hand.", {
        item: definition.id,
        model: definition.runtimeModel || definition.masterSource,
        handBone: handBone.name,
        position: weaponRoot.position.toArray(),
        rotation: weaponRoot.rotation.toArray().slice(0, 3),
        scale
    });
}

function removeEquippedWeapon() {
    if (equippedWeaponRoot) {
        equippedWeaponRoot.parent?.remove(equippedWeaponRoot);
    }
    equippedWeaponRoot = null;
    equippedWeaponBone = null;
}

async function equipInventoryItem(slotIndex) {
    if (!activeCharacter) return;
    const inventory = Array.isArray(activeCharacter.inventory) ? activeCharacter.inventory : (activeCharacter.inventory = []);
    const item = inventory[slotIndex];
    if (!item) return;

    if (getOutfitModelKey(item) === "peasant-outfit") {
        activeCharacter.equipment ||= {};
        const previousOutfit = activeCharacter.equipment.outfit || null;
        activeCharacter.equipment.outfit = item;
        inventory[slotIndex] = previousOutfit;
        saveActivePlayerCharacter();
        void persistCharacterEquipment();
        renderCharacterScreen();
        void applyEquippedOutfit();
        return;
    }

    activeCharacter.equipment ||= {};
    const previousWeapon = activeCharacter.equipment.weapon || null;
    try {
        const definition = await getItemCatalogDefinition(item);
        if (!definition || String(definition.category || "").toLowerCase() !== "weapon") {
            console.warn("This inventory item does not currently have an equipment integration.", item);
            return;
        }
        activeCharacter.equipment.weapon = item;
        inventory[slotIndex] = previousWeapon;
        await applyEquippedWeapon();
        gameSounds.playWeaponDraw();
        saveActivePlayerCharacter();
        void persistCharacterEquipment();
        renderCharacterScreen();
    } catch (error) {
        activeCharacter.equipment.weapon = previousWeapon;
        if (!previousWeapon) delete activeCharacter.equipment.weapon;
        inventory[slotIndex] = item;
        console.error("Could not equip inventory weapon.", error);
        renderCharacterScreen();
        window.alert(error.message || "The weapon could not be equipped.");
    }
}

function unequipWeapon() {
    if (!activeCharacter?.equipment?.weapon) return;
    const inventory = Array.isArray(activeCharacter.inventory) ? activeCharacter.inventory : (activeCharacter.inventory = []);
    const emptySlot = Array.from({ length: 10 }, (_, index) => index).find(index => !inventory[index]);
    if (emptySlot === undefined) {
        window.alert("Your inventory is full. Make room before unequipping this weapon.");
        return;
    }
    inventory[emptySlot] = activeCharacter.equipment.weapon;
    gameSounds.playWeaponSheathe();
    delete activeCharacter.equipment.weapon;
    removeEquippedWeapon();
    saveActivePlayerCharacter();
    void persistCharacterEquipment();
    renderCharacterScreen();
}

function unequipOutfit() {
    if (!activeCharacter?.equipment?.outfit) return;
    const inventory = Array.isArray(activeCharacter.inventory) ? activeCharacter.inventory : (activeCharacter.inventory = []);
    const emptySlot = Array.from({ length: 10 }, (_, index) => index).find(index => !inventory[index]);
    if (emptySlot === undefined) {
        window.alert("Your inventory is full. Make room before unequipping this outfit.");
        return;
    }
    inventory[emptySlot] = activeCharacter.equipment.outfit;
    delete activeCharacter.equipment.outfit;
    saveActivePlayerCharacter();
    void persistCharacterEquipment();
    removeEquippedOutfit();
    renderCharacterScreen();
}

function renderCharacterScreen() {
    const character = activeCharacter || {};
    const stats = character.stats || {};
    const race = (playerRaces.races || []).find(item => item.id === character.raceId);
    const role = (playerClasses.classes || []).find(item => item.id === character.classId);
    const identity = document.getElementById("character-sheet-identity");
    const statGrid = document.getElementById("character-sheet-stats");
    const inventory = document.getElementById("character-inventory");
    const title = document.getElementById("character-screen-title");
    if (title) title.textContent = character.name || "Character";
    if (identity) identity.innerHTML = '<strong>' + escapeHtml(character.name || "Unnamed") + '</strong><span>' + escapeHtml(race?.name || "Unknown Race") + ' · ' + escapeHtml(role?.name || "Unknown Class") + '</span><span>Level ' + Number(character.level || 1) + '</span>';
    normalizeCharacterAttributes(character);
    const values = [["Level",character.level??1],["Experience",character.xp??0],["Health",(stats.hp??stats.maxHp??100)+" / "+(stats.maxHp??100)],["Mana",(stats.mana??stats.maxMana??0)+" / "+(stats.maxMana??0)],["Attack",stats.attack??10],["Defense",stats.defense??5],["Speed",Number(stats.speed??9).toFixed(2)],["Mana / Level",character.manaPerLevel??role?.manaPerLevel??0]];
    if (statGrid) {
        const summary = values.map(([label,value]) => '<div class="character-stat"><span>'+escapeHtml(label)+'</span><strong>'+escapeHtml(String(value))+'</strong></div>').join("");
        const attributeCards = Object.entries(CHARACTER_ATTRIBUTE_DEFINITIONS).map(([key,definition]) =>
            '<div class="character-attribute"><div><strong>'+escapeHtml(definition.label)+'</strong><span>'+escapeHtml(definition.description)+'</span></div><b>'+character.attributes[key]+'</b><button type="button" data-allocate-attribute="'+key+'" '+(character.attributePoints < 1 ? 'disabled' : '')+'>+</button></div>'
        ).join("");
        const specializationOptions = Array.isArray(role?.specializations) ? role.specializations : [];
        const selectedSpecialization = specializationOptions.find(item => item.id === character.specializationId);
        let specializationPanel = '<div class="specialization-panel"><header><strong>CLASS SPECIALIZATION</strong><span>' + (Number(character.level || 1) >= 5 ? 'UNLOCKED' : 'UNLOCKS AT LEVEL 5') + '</span></header>';
        if (selectedSpecialization) {
            specializationPanel += '<div class="specialization-selected"><strong>' + escapeHtml(selectedSpecialization.name) + '</strong><p>' + escapeHtml(selectedSpecialization.description) + '</p><small>Permanent specialization · Cannot be changed</small></div>';
        } else if (Number(character.level || 1) >= 5 && specializationOptions.length) {
            specializationPanel += '<p>Choose one permanent path for your ' + escapeHtml(role?.name || 'class') + '. This choice cannot be changed.</p><div class="specialization-options">' +
                specializationOptions.map(item => '<button type="button" class="specialization-option" data-specialization="' + escapeHtml(item.id) + '"><strong>' + escapeHtml(item.name) + '</strong><span>' + escapeHtml(item.description) + '</span><small>SELECT SPECIALIZATION</small></button>').join('') +
                '</div>';
        } else if (specializationOptions.length) {
            specializationPanel += '<p>Reach level 5 to choose one of ' + specializationOptions.length + ' permanent class paths.</p>';
        } else {
            specializationPanel += '<p>No specialization paths are defined for this class yet.</p>';
        }
        specializationPanel += '</div>';
        statGrid.innerHTML = summary +
            '<div class="attribute-allocation"><header><strong>ATTRIBUTE POINTS</strong><b>'+character.attributePoints+'</b></header><p>Gain 3 points each level. Spend them to permanently improve your character.</p>'+attributeCards+'</div>' +
            specializationPanel;
    }
    if (inventory) {
        const slots = Array.isArray(character.inventory) ? character.inventory : [];
        const equippedOutfit = character.equipment?.outfit;
        const slotMarkup = Array.from({ length: 10 }, (_, index) => {
            const item = slots[index];
            const name = getInventoryItemName(item);
            const canEquip = Boolean(item && (getOutfitModelKey(item) || isWeaponInventoryItem(item)));
            return '<div class="inventory-slot' + (item ? ' has-item' : '') + '" data-slot="' + index + '"><small>' + (index + 1) + '</small>' +
                (item
                    ? '<span>' + escapeHtml(name || "Item") + '</span>' + (canEquip ? '<button type="button" class="inventory-action" data-equip-slot="' + index + '">EQUIP</button>' : '')
                    : '<span class="slot-placeholder">EMPTY</span>') +
                '</div>';
        }).join("");
        const equippedWeapon = character.equipment?.weapon;
        const equipmentMarkup = '<div class="equipment-summary"><span>OUTFIT</span><strong>' +
            (equippedOutfit ? escapeHtml(getInventoryItemName(equippedOutfit) || "Equipped") : 'None equipped') +
            '</strong>' + (equippedOutfit ? '<button type="button" class="inventory-action inventory-unequip" data-unequip-outfit>UNEQUIP</button>' : '') +
            '</div><div class="equipment-summary"><span>RIGHT HAND</span><strong>' +
            (equippedWeapon ? escapeHtml(getInventoryItemName(equippedWeapon) || "Weapon equipped") : 'Empty') +
            '</strong>' + (equippedWeapon ? '<button type="button" class="inventory-action inventory-unequip" data-unequip-weapon>UNEQUIP</button>' : '') +
            '</div>';
        inventory.innerHTML = slotMarkup + equipmentMarkup;
    }
}
function toggleCharacterScreen(force) {
    const screen = document.getElementById("character-screen");
    if (!screen) return;
    const show = typeof force === "boolean" ? force : screen.classList.contains("hidden");
    if (show) {
        if (!escapeMenu?.classList.contains("hidden")) closeEscapeMenu();
        renderCharacterScreen();
        screen.classList.remove("hidden");
        keys.clear();
    } else {
        screen.classList.add("hidden");
        keys.clear();
    }
}
document.getElementById("character-sheet-stats")?.addEventListener("click", event => {
    const attributeButton = event.target.closest("[data-allocate-attribute]");
    if (attributeButton) {
        allocateCharacterAttribute(attributeButton.dataset.allocateAttribute);
        return;
    }
    const specializationButton = event.target.closest("[data-specialization]");
    if (specializationButton) chooseCharacterSpecialization(specializationButton.dataset.specialization);
});
document.getElementById("character-inventory")?.addEventListener("click", event => {
    const equipButton = event.target.closest("[data-equip-slot]");
    if (equipButton) {
        equipInventoryItem(Number(equipButton.dataset.equipSlot));
        return;
    }
    if (event.target.closest("[data-unequip-outfit]")) {
        unequipOutfit();
        return;
    }
    if (event.target.closest("[data-unequip-weapon]")) unequipWeapon();
});
document.getElementById("character-screen-close")?.addEventListener("click", () => toggleCharacterScreen(false));
document.getElementById("character-screen")?.addEventListener("click", event => { if (event.target.id === "character-screen") toggleCharacterScreen(false); });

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

    
/* =========================================================
   SCENE PERFORMANCE CAPTURE
   ========================================================= */

async function captureScenePerformance() {
    const visibleObjects = { meshes: 0, instancedMeshes: 0, points: 0, lines: 0 };
    const geometryTotals = { triangles: 0, vertices: 0, instances: 0 };
    const materials = new Set();
    const shadow = { casters: 0, receivers: 0 };

    scene.traverse(object => {
        for (let ancestor = object; ancestor; ancestor = ancestor.parent) {
            if (!ancestor.visible) return;
        }
        if (object.isMesh) {
            visibleObjects.meshes++;
            if (object.isInstancedMesh) {
                visibleObjects.instancedMeshes++;
                geometryTotals.instances += object.count;
            }
            const geometry = object.geometry;
            if (geometry) {
                const position = geometry.getAttribute("position");
                const elements = geometry.index ? geometry.index.count : (position?.count || 0);
                const triangles = geometry.groups?.length
                    ? geometry.groups.reduce((sum, group) => sum + Math.floor(group.count / 3), 0)
                    : Math.floor(elements / 3);
                const multiplier = object.isInstancedMesh ? object.count : 1;
                geometryTotals.triangles += triangles * multiplier;
                geometryTotals.vertices += (position?.count || 0) * multiplier;
            }
            for (const material of (Array.isArray(object.material) ? object.material : [object.material])) {
                if (material) materials.add(material.uuid);
            }
            if (object.castShadow) shadow.casters++;
            if (object.receiveShadow) shadow.receivers++;
        } else if (object.isPoints) visibleObjects.points++;
        else if (object.isLine || object.isLineSegments) visibleObjects.lines++;
    });

    const lodCounts = { lod0: 0, lod1: 0, lod2: 0, unknown: 0 };
    const nature = { chunks: 0, visibleChunks: 0, batches: 0, instances: 0, treeInstances: 0, grassVisibleChunks: 0, wildlifeChunks: 0, wildlifeAnimals: 0 };
    const treeIds = new Set(["CommonTree_1", "DeadTree_1", "TwistedTree_1"]);
    for (const chunk of WORLD.chunks.values()) {
        nature.chunks++;
        if (chunk.vegetationGroup?.visible) nature.visibleChunks++;
        if (chunk.grass?.visible) nature.grassVisibleChunks++;
        if (chunk.wildlife) {
            nature.wildlifeChunks++;
            for (const herd of chunk.wildlife.herds?.values() || []) {
                nature.wildlifeAnimals += herd.records?.length || 0;
            }
        }
        if (!chunk.vegetationGroup?.visible) continue;
        for (const batch of chunk.natureBatches || []) {
            nature.batches++;
            const lod = Number(batch.lod ?? chunk.currentNatureLod);
            if (lod === 0) lodCounts.lod0++;
            else if (lod === 1) lodCounts.lod1++;
            else if (lod === 2) lodCounts.lod2++;
            else lodCounts.unknown++;
            for (const mesh of batch.meshes || []) {
                const count = Number(mesh.count) || 0;
                nature.instances += count;
                if (treeIds.has(batch.id)) nature.treeInstances += count;
            }
        }
    }

    const info = renderer.info;
    const report = {
        capturedAt: new Date().toISOString(),
        game: "SwarmLord II",
        performance: {
            fps: displayedFPS,
            minionUpdateMs: Number(minionUpdateMs.toFixed(2)),
            drawCalls: info.render.calls,
            renderedTriangles: info.render.triangles,
            renderedPoints: info.render.points,
            renderedLines: info.render.lines,
            geometries: info.memory.geometries,
            textures: info.memory.textures,
            programs: info.programs?.length ?? null
        },
        viewport: {
            width: gameViewport.clientWidth,
            height: gameViewport.clientHeight,
            devicePixelRatio: window.devicePixelRatio,
            rendererPixelRatio: renderer.getPixelRatio(),
            shadowsEnabled: renderer.shadowMap.enabled,
            shadowMapSize: [sunlight.shadow.mapSize.x, sunlight.shadow.mapSize.y]
        },
        camera: {
            zoom: Number(camera.zoom.toFixed(2)),
            position: player.position.toArray().map(value => Number(value.toFixed(1)))
        },
        world: {
            loadedChunks: WORLD.chunks.size,
            chunkSize: WORLD.chunkSize,
            minions: currentMinionCount
        },
        nature,
        natureLodBatchCounts: lodCounts,
        visibleScene: {
            ...visibleObjects,
            estimatedTrianglesIncludingInstances: geometryTotals.triangles,
            estimatedVerticesIncludingInstances: geometryTotals.vertices,
            instancedObjectCount: geometryTotals.instances,
            uniqueMaterials: materials.size,
            shadowCasters: shadow.casters,
            shadowReceivers: shadow.receivers
        }
    };

    // Keep the clipboard payload compact enough to paste into a chat reliably.
    let json = JSON.stringify(report);
    if (json.length > 3000) {
        delete report.visibleScene.estimatedVerticesIncludingInstances;
        delete report.visibleScene.shadowReceivers;
        delete report.natureLodBatchCounts.unknown;
        json = JSON.stringify(report);
    }

    const button = document.getElementById("scene-capture-button");
    try {
        if (navigator.clipboard?.writeText && window.isSecureContext) {
            await navigator.clipboard.writeText(json);
        } else {
            const textarea = document.createElement("textarea");
            textarea.value = json;
            textarea.setAttribute("readonly", "");
            textarea.style.position = "fixed";
            textarea.style.opacity = "0";
            document.body.appendChild(textarea);
            textarea.select();
            const copied = document.execCommand("copy");
            textarea.remove();
            if (!copied) throw new Error("Clipboard copy was denied by the browser.");
        }

        console.info("SwarmLord II compact scene performance capture copied to clipboard.", report);
        if (button) {
            button.textContent = "COPIED ✓";
            button.title = "Performance report copied (" + json.length + " characters)";
            setTimeout(() => {
                button.textContent = "CAPTURE SCENE";
                button.title = "Copy compact scene performance diagnostics";
            }, 1800);
        }
    } catch (error) {
        console.warn("Could not copy scene performance report.", error);
        if (button) {
            button.textContent = "COPY FAILED";
            button.title = "Clipboard access failed. Check browser permissions.";
            setTimeout(() => {
                button.textContent = "CAPTURE SCENE";
                button.title = "Copy compact scene performance diagnostics";
            }, 2500);
        }
    }
    return report;
}

document.getElementById("scene-capture-button")?.addEventListener("click", captureScenePerformance);


/* =========================================================
   PLAYER + EQUIPMENT MODEL CAPTURE
   ========================================================= */

function captureVector(vector) {
    return vector ? vector.toArray().map(value => Number(value.toFixed(6))) : null;
}

function captureMatrix(matrix) {
    return matrix ? matrix.elements.map(value => Number(value.toFixed(8))) : null;
}

function captureCompactSkinMesh(mesh) {
    const geometry = mesh.geometry;
    const position = geometry?.getAttribute("position");
    const skinIndex = geometry?.getAttribute("skinIndex");
    const skinWeight = geometry?.getAttribute("skinWeight");
    const vertexCount = position?.count || 0;
    const sampleIndices = [...new Set([0, Math.floor(vertexCount / 2), Math.max(0, vertexCount - 1)])]
        .filter(index => index < vertexCount);

    return {
        n: mesh.name || "(unnamed)",
        v: vertexCount,
        bindMode: mesh.bindMode,
        bind: captureMatrix(mesh.bindMatrix)?.map(value => Number(value.toFixed(4))),
        bindInv: captureMatrix(mesh.bindMatrixInverse)?.map(value => Number(value.toFixed(4))),
        skinAttrs: Boolean(skinIndex && skinWeight),
        bones: mesh.skeleton?.bones.length || 0,
        samples: sampleIndices.map(index => ({
            i: index,
            p: captureVector(new THREE.Vector3().fromBufferAttribute(position, index)),
            si: skinIndex ? [
                skinIndex.getX(index), skinIndex.getY(index),
                skinIndex.getZ(index), skinIndex.getW(index)
            ] : null,
            sw: skinWeight ? [
                Number(skinWeight.getX(index).toFixed(3)),
                Number(skinWeight.getY(index).toFixed(3)),
                Number(skinWeight.getZ(index).toFixed(3)),
                Number(skinWeight.getW(index).toFixed(3))
            ] : null
        }))
    };
}

function captureCompactSkeleton(skeleton) {
    const bones = skeleton?.bones || [];
    const wanted = /^(root|pelvis|hips|spine|spine1|spine2|neck|head|leftarm|rightarm|leftforearm|rightforearm|lefthand|righthand|leftupleg|rightupleg|leftleg|rightleg|leftfoot|rightfoot)$/i;
    const selected = [];

    bones.forEach((bone, index) => {
        if (!wanted.test(bone.name)) return;
        selected.push({
            i: index,
            n: bone.name,
            p: bone.parent?.isBone ? bone.parent.name : null,
            w: captureMatrix(bone.matrixWorld)?.map(value => Number(value.toFixed(3))),
            inv: captureMatrix(skeleton.boneInverses[index])?.map(value => Number(value.toFixed(3)))
        });
    });

    return {
        count: bones.length,
        names: bones.map(bone => bone.name),
        key: selected
    };
}

function capturePlayerAndGear() {
    if (!playerModelRoot) return null;

    // Keep this diagnostic deliberately small: no scene traversal, per-object matrices,
    // bounding boxes, or full vertex dumps.
    playerModelRoot.updateMatrixWorld(true);

    const playerMeshes = [];
    const playerSkeletons = new Map();
    playerModelRoot.traverse(object => {
        if (!object.isSkinnedMesh) return;
        playerMeshes.push(captureCompactSkinMesh(object));
        if (object.skeleton && !playerSkeletons.has(object.skeleton)) {
            object.skeleton.update();
            playerSkeletons.set(object.skeleton, captureCompactSkeleton(object.skeleton));
        }
    });

    const gearMeshes = [];
    const gearSkeletons = new Map();
    for (const mesh of equippedOutfitMeshes || []) {
        mesh.updateMatrixWorld(true);
        if (mesh.isSkinnedMesh && mesh.skeleton && !gearSkeletons.has(mesh.skeleton)) {
            mesh.skeleton.update();
            gearSkeletons.set(mesh.skeleton, captureCompactSkeleton(mesh.skeleton));
        }
        gearMeshes.push(captureCompactSkinMesh(mesh));
    }

    return {
        s: "swarmlord2.player-gear-capture.v3",
        t: new Date().toISOString(),
        c: {
            id: activeCharacter?.id ?? null,
            race: activeCharacter?.raceId ?? null,
            gender: activeCharacter?.genderId ?? activeCharacter?.gender ?? activeCharacter?.sex ?? null,
            model: getPlayerModelSelection(activeCharacter) ?? null,
            equipment: activeCharacter?.equipment ?? null
        },
        root: {
            p: captureVector(playerModelRoot.position),
            q: playerModelRoot.quaternion.toArray().map(value => Number(value.toFixed(4))),
            s: captureVector(playerModelRoot.scale)
        },
        player: {
            meshes: playerMeshes,
            skeletons: Array.from(playerSkeletons.values())
        },
        gear: {
            meshes: gearMeshes,
            skeletons: Array.from(gearSkeletons.values())
        },
        weapon: equippedWeaponRoot ? {
            name: equippedWeaponRoot.name,
            handBone: equippedWeaponBone?.name || null,
            position: captureVector(equippedWeaponRoot.position),
            rotation: equippedWeaponRoot.rotation.toArray().map(value => Number(value.toFixed(4))),
            scale: captureVector(equippedWeaponRoot.scale),
            bounds: (() => {
                equippedWeaponRoot.updateMatrixWorld(true);
                const bounds = new THREE.Box3().setFromObject(equippedWeaponRoot);
                return {
                    min: captureVector(bounds.min),
                    max: captureVector(bounds.max),
                    size: captureVector(bounds.getSize(new THREE.Vector3()))
                };
            })()
        } : null
    };
}

let playerGearCaptureInProgress = false;

async function copyPlayerGearCapture() {
    const button = document.getElementById("player-gear-capture-button");
    if (playerGearCaptureInProgress) return null;

    playerGearCaptureInProgress = true;
    if (button) {
        button.disabled = true;
        button.textContent = "CAPTURING…";
    }

    try {
        const report = capturePlayerAndGear();
        const json = JSON.stringify(report, null, 2);
        const blob = new Blob([json], { type: "application/json;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = "swarmlord2-character-gear-" +
            new Date().toISOString().replace(/[:.]/g, "-") + ".json";
        link.style.display = "none";
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1500);

        // Clipboard is an optional convenience; the file download is the
        // primary capture action and does not depend on clipboard permission.
        let copied = false;
        try {
            if (navigator.clipboard?.writeText && window.isSecureContext) {
                await navigator.clipboard.writeText(json);
                copied = true;
            }
        } catch (clipboardError) {
            console.info("Character/gear capture downloaded; clipboard unavailable.", clipboardError);
        }

        if (button) {
            button.textContent = copied ? "SAVED + COPIED ✓" : "DOWNLOADED ✓";
            button.title = "Character and gear diagnostics saved as a JSON file (" + json.length + " characters)";
        }
        console.info("Character and gear diagnostics captured.", {
            bytes: blob.size,
            playerMeshes: report.player?.meshes?.length ?? 0,
            gearMeshes: report.gear?.meshes?.length ?? 0,
            playerModelAvailable: Boolean(playerModelRoot)
        });
        return report;
    } catch (error) {
        console.error("Character and gear capture failed.", error);
        if (button) {
            button.textContent = "CAPTURE FAILED";
            button.title = error?.message || "Unable to create character and gear diagnostics.";
        }
        return null;
    } finally {
        setTimeout(() => {
            playerGearCaptureInProgress = false;
            if (button) {
                button.disabled = false;
                button.textContent = "CAPTURE CHARACTER + GEAR";
                button.title = "Download player, skeleton, skinning and equipped gear diagnostics";
            }
        }, 2600);
    }
}

document.getElementById("player-gear-capture-button")
    ?.addEventListener("click", copyPlayerGearCapture);

const fpsLabel = document.getElementById("fps");

    if (fpsLabel) {
        fpsLabel.textContent = displayedFPS;
        fpsLabel.title = "Minion update: " + minionUpdateMs.toFixed(2) + " ms";
    }

    const commanderLabel = document.getElementById("commander-level");

    if (commanderLabel) {
        commanderLabel.textContent = String(activeCharacter?.level ?? 1);
    }

    const commanderName = document.getElementById("commander-name");
    if (commanderName) commanderName.textContent = activeCharacter?.name || "COMMANDER";

    const characterStats = activeCharacter?.stats || {};
    const health = Math.max(0, Number(characterStats.hp ?? characterStats.maxHp ?? 100));
    const maxHealth = Math.max(1, Number(characterStats.maxHp ?? 100));
    const maxMana = Math.max(0, Number(characterStats.maxMana ?? 0));
    const mana = Math.min(maxMana, Math.max(0, Number(characterStats.mana ?? maxMana)));
    const healthOrb = document.getElementById("health-orb");
    const manaOrb = document.getElementById("mana-orb");
    const healthFill = document.querySelector("#health-orb .orb-liquid");
    const manaFill = document.querySelector("#mana-orb .orb-liquid");
    const healthTooltip = "Health: " + Math.round(health) + "/" + Math.round(maxHealth);
    const manaTooltip = "Mana: " + Math.round(mana) + "/" + Math.round(maxMana);
    if (healthOrb) { healthOrb.title = healthTooltip; healthOrb.setAttribute("aria-label", healthTooltip); }
    if (manaOrb) { manaOrb.title = manaTooltip; manaOrb.setAttribute("aria-label", manaTooltip); }
    if (healthFill) healthFill.style.height = (Math.max(0, Math.min(1, health / maxHealth)) * 100) + "%";
    if (manaFill) manaFill.style.height = (maxMana > 0 ? Math.max(0, Math.min(1, mana / maxMana)) * 100 : 0) + "%";

    const staminaTrack = document.getElementById("stamina-track");
    const staminaFill = document.getElementById("stamina-fill");
    const staminaPercent = Math.max(0, Math.min(1, playerStamina / MAX_PLAYER_STAMINA));
    const staminaValue = Math.round(playerStamina);
    const staminaTooltip = "Stamina: " + staminaValue + "/" + MAX_PLAYER_STAMINA;
    if (staminaFill) staminaFill.style.height = (staminaPercent * 100) + "%";
    if (staminaTrack) {
        staminaTrack.title = staminaTooltip;
        staminaTrack.setAttribute("aria-label", staminaTooltip);
        staminaTrack.setAttribute("aria-valuenow", String(staminaValue));
    }

    const xpTrack = document.querySelector(".future-xp-track");
    const xpFill = document.getElementById("hud-xp-fill");
    const xpValue = document.getElementById("hud-xp-value");
    const currentXp = Math.max(0, Number(activeCharacter?.xp) || 0);
    const nextLevelXp = characterXpForNextLevel(activeCharacter?.level || 1);
    if (xpFill) xpFill.style.width = (Math.max(0, Math.min(1, currentXp / nextLevelXp)) * 100) + "%";
    if (xpValue) xpValue.textContent = Math.floor(currentXp) + " / " + nextLevelXp + " XP";
    if (xpTrack) {
        xpTrack.setAttribute("aria-label", "Experience " + Math.floor(currentXp) + " of " + nextLevelXp);
        xpTrack.setAttribute("aria-valuemax", String(nextLevelXp));
        xpTrack.setAttribute("aria-valuenow", String(Math.floor(currentXp)));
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
    renderPipeline.resize(width, height);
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

    const movementStartX = player.position.x;
    const movementStartZ = player.position.z;
    updateMovement(delta);
    updatePlayerFootstepAudio(delta, movementStartX, movementStartZ);
    updateResourceOrbMotion(delta, movementStartX, movementStartZ);
    updatePlayerAnimation(delta);
    updateCamera();
    updateWorld(delta);
    for (const chunk of WORLD.chunks.values()) {
        if (chunk.wildlife) updateWildlifeChunk(chunk.wildlife, delta, player.position, terrainHeight);
    }
    worldEnvironment.update(delta, elapsedTime, player.position, playerIsMoving);
    playerWaterRippleTimer -= delta;
    if (playerIsMoving && playerWaterRippleTimer <= 0 &&
        waterSurfaceAt(player.position.x, player.position.z) !== null) {
        worldEnvironment.addWaterRipple(player.position.x, player.position.z, 1.0);
        playerWaterRippleTimer = 0.24;
    }
    simulationLibraries?.update(delta, player.position);
    if (!escapeMenu || escapeMenu.classList.contains("hidden")) {
        updateMinionMatrices(delta);
    }
    updateHUD(delta);
    updateWorldMap();

    renderPipeline.render(delta);
}

/* =========================================================
   INITIALIZATION
   ========================================================= */

// Bring up the player's immediate surroundings before declaring the game ready.
// The much larger visible-world request is then streamed in the background.
async function prepareInitialWorld(loadingElement) {
    const centerX = Math.round(player.position.x / WORLD.chunkSize);
    const centerZ = Math.round(player.position.z / WORLD.chunkSize);
    const initial = [];

    for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
            initial.push({
                cx: centerX + dx,
                cz: centerZ + dz,
                distanceSq: dx * dx + dz * dz
            });
        }
    }
    initial.sort((a, b) => a.distanceSq - b.distanceSq);

    let ready = 0;
    for (const item of initial) {
        const key = chunkKey(item.cx, item.cz);
        if (!WORLD.chunks.has(key)) {
            if (loadingElement) {
                loadingElement.textContent =
                    `Preparing nearby world… ${ready}/${initial.length}`;
            }
            const cacheBefore = chunkDataCache.getStats();
            const chunkStartedAt = performance.now();
            const chunk = await loadWorldChunk(item.cx, item.cz);
            const cacheAfter = chunkDataCache.getStats();
            console.info("Initial world chunk ready.", key, {
                milliseconds: Math.round(performance.now() - chunkStartedAt),
                cacheHit: cacheAfter.hits > cacheBefore.hits,
                cachePersistent: cacheAfter.persistent
            });
            WORLD.chunks.set(key, chunk);
        }
        ready++;
        if (loadingElement) {
            loadingElement.textContent =
                `Preparing nearby world… ${ready}/${initial.length}`;
        }
        // Let the browser paint progress and process input between chunk builds.
        await new Promise(resolve => requestAnimationFrame(resolve));
    }

    WORLD.initialChunksReady = true;
    WORLD.nextChunkBuildAt = performance.now() + 800;
    console.info("Nearby world ready; distant chunks will stream in the background.", {
        initialChunks: ready,
        cache: chunkDataCache.getStats()
    });
}

async function initializeGame() {
    try {
        simulationLibraries = await initializeSimulationLibraries();
        console.info("Rapier physics and Yuka AI foundations initialized.");
    } catch (error) {
        console.warn("Rapier/Yuka initialization failed; visual systems remain available.", error);
    }
    try {
        const [charactersResponse, typesResponse, classesResponse, racesResponse] = await Promise.all([
            fetch(new URL("../api/characters.php", import.meta.url), { cache: "no-store" }),
            fetch("data/minion-types.json", { cache: "no-store" }),
            fetch("data/player-classes.json", { cache: "no-store" }),
            fetch("data/races.json", { cache: "no-store" })
        ]);
        const characterData = charactersResponse.ok ? await charactersResponse.json() : { characters: [] };
        if (typesResponse.ok) minionDefinitions = await typesResponse.json();
        if (classesResponse.ok) playerClasses = await classesResponse.json();
        if (racesResponse.ok) playerRaces = await racesResponse.json();

        // The server character database is the single source of truth.
        // Browser storage must never replace the administrator-selected record.
        const serverCharacters = Array.isArray(characterData.characters) ? characterData.characters : [];
        activeCharacter = serverCharacters.find(character => character.id === characterData.activeCharacterId)
            || serverCharacters[0]
            || null;
        // The selected server character record is authoritative. Do not let a
        // stale browser copy replace administrator-edited race, gender, stats or level.

    } catch (error) {
        console.warn("Character data could not be loaded; using the fallback test setup.", error);
    }

    const classDefinition = (playerClasses.classes || []).find(item => item.id === activeCharacter?.classId);
    const raceDefinition = (playerRaces.races || []).find(item => item.id === activeCharacter?.raceId);
    if (activeCharacter) {
        activeCharacter.level = Math.max(1, Number(activeCharacter.level) || 1);
        activeCharacter.xp = Math.max(0, Number(activeCharacter.xp) || 0);
        activeCharacter.manaPerLevel = Math.max(0, Number(classDefinition?.manaPerLevel ?? activeCharacter.manaPerLevel) || 0);
        activeCharacter.stats ||= {};
        normalizeCharacterAttributes(activeCharacter);
        if (ensurePeasantOutfitInventory(activeCharacter)) {
            saveActivePlayerCharacter();
        }

        // Character data is authoritative. Race and class values are only
        // used to create defaults when the character has no valid saved value.
        const hasSavedMaxMana = activeCharacter.stats.maxMana !== null
            && activeCharacter.stats.maxMana !== undefined
            && activeCharacter.stats.maxMana !== ""
            && Number.isFinite(Number(activeCharacter.stats.maxMana));
        const hasSavedMana = activeCharacter.stats.mana !== null
            && activeCharacter.stats.mana !== undefined
            && activeCharacter.stats.mana !== ""
            && Number.isFinite(Number(activeCharacter.stats.mana));

        const racialMana = Math.max(0, Number(raceDefinition?.statModifiers?.mana) || 0);
        const calculatedMaxMana = racialMana
            + Math.max(0, activeCharacter.level - 1) * activeCharacter.manaPerLevel;
        const savedMaxMana = hasSavedMaxMana ? Math.max(0, Number(activeCharacter.stats.maxMana)) : null;

        // A zero saved maximum from the old admin editor was often an accidental
        // default, not an intentional override. Restore the race/class baseline
        // when that happens; a real positive administrator value remains authoritative.
        activeCharacter.stats.maxMana = savedMaxMana !== null && (savedMaxMana > 0 || calculatedMaxMana <= 0)
            ? savedMaxMana
            : calculatedMaxMana;

        if (hasSavedMana) {
            activeCharacter.stats.mana = Math.min(
                activeCharacter.stats.maxMana,
                Math.max(0, Number(activeCharacter.stats.mana))
            );
        } else {
            activeCharacter.stats.mana = activeCharacter.stats.maxMana;
        }
    }
    const primaryType = activeCharacter?.primaryMinionType || classDefinition?.primaryMinionType || "bug";
    const primaryStage = activeCharacter?.startingStage || classDefinition?.startingStage
        || (minionDefinitions.types || []).find(type => type.id === primaryType)?.stages?.[0]?.id || "";
    minionSpawnGroups = activeCharacter
        ? [{ typeId: primaryType, stageId: primaryStage, quantity: activeCharacter.startingQuantity ?? classDefinition?.startingQuantity ?? CONFIG.initialMinions },
            ...(activeCharacter.secondaryMinions || [])]
        : [{ typeId: primaryType, stageId: primaryStage, quantity: CONFIG.initialMinions }];
    if (!minionSpawnGroups.length) {
        minionSpawnGroups = [{ typeId: primaryType, stageId: primaryStage, quantity: 1 }];
    }
    CONFIG.initialMinions = minionSpawnGroups.reduce((sum, group) => sum + Math.max(0, Number(group.quantity) || 0), 0);
    if (activeCharacter) {
        const characterSpeed = Math.max(1, Number(activeCharacter.stats?.speed) || 13.5);
        CONFIG.playerSpeed = THREE.MathUtils.clamp(characterSpeed * 0.34, 4.0, 6.5);
    }

    await loadPlayerModel();
    setMinionCount(CONFIG.initialMinions);
    updateCamera();
    const loadingElement = document.getElementById("loading-message");
    try {
        if (loadingElement) loadingElement.textContent = "Loading nature models…";
        natureAssets = await loadNatureModels(new GLTFLoader());
        console.info("Nature models loaded for instanced world placement.", {
            models: natureAssets.size
        });
    } catch (error) {
        natureAssets = null;
        console.warn("Nature model loading failed; using procedural vegetation fallback.", error);
    }
    try {
        if (loadingElement) loadingElement.textContent = "Loading wildlife catalog and animal models…";
        await initializeWildlifeCatalog(new GLTFLoader());
    } catch (error) {
        console.warn("Wildlife catalog could not be loaded; wildlife will remain unavailable.", error);
    }
    await prepareInitialWorld(loadingElement);
    if (loadingElement) loadingElement.classList.add("hidden");
    animate();
    console.info("SwarmLord II initialized.");
    console.info("WASD movement: camera-relative.");
    console.info("Maximum supported minions:", CONFIG.maxMinions);
}
initializeGame();