import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone as cloneSkeleton } from "three/addons/utils/SkeletonUtils.js";
import { requestWolfIntelligence } from "./ai/NPCIntelligenceManager.js";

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

const TARGET_HEIGHTS = {
    deer: 1.9, rabbit: 0.62, alphaca: 1.45, bull: 1.8, cow: 1.55,
    donkey: 1.35, fox: 0.72, horse: 1.85, "horse-white": 1.85,
    huskey: 0.78, shib: 0.56, stag: 2.0, wolf: 0.82
};
const sphereGeometry = new THREE.SphereGeometry(1, 12, 9);
const legGeometry = new THREE.CylinderGeometry(0.055, 0.075, 1, 8);
const earGeometry = new THREE.CapsuleGeometry(0.075, 0.42, 4, 8);
const wildlifeDefinitions = [];
const wildlifeTemplates = new Map();
let wildlifeReady = false;

function hash(x, z, salt) {
    let value = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263) ^ salt;
    value = Math.imul(value ^ (value >>> 13), 1274126177);
    return ((value ^ (value >>> 16)) >>> 0) / 4294967295;
}

function hashString(value) {
    let result = 2166136261;
    for (let i = 0; i < value.length; i++) {
        result ^= value.charCodeAt(i);
        result = Math.imul(result, 16777619);
    }
    return result | 0;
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
    addPart(pivot, legGeometry, material, [0, -length * 0.48, 0], [1, length, 1]);
    addPart(pivot, sphereGeometry, material, [0, -length + 0.04, 0.035], [0.09, 0.07, 0.13]);
    return { pivot };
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
            addPart(neck, earGeometry, material.dark, [0.02, headY + 0.18, side * 0.17], [0.65, 0.55, 0.7], [0, 0, side * -0.65]);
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
    for (const x of legX) for (const z of legZ) legs.push(createLeg(rig, material.coat, x, z, legLength));
    return { root, rig, neck, tail, legs, species };
}

function animationClip(clips, names) {
    for (const name of names) {
        const found = clips.find(clip => clip.name.toLowerCase() === name.toLowerCase());
        if (found) return found;
    }
    return null;
}

export async function initializeWildlifeCatalog(loader = new GLTFLoader()) {
    if (wildlifeReady) return wildlifeDefinitions.length;
    const response = await fetch(new URL("../data/wildlife.json", import.meta.url), { cache: "no-store" });
    if (!response.ok) throw new Error("Wildlife catalog request failed: HTTP " + response.status);
    const data = await response.json();
    const definitions = Array.isArray(data.wildlife) ? data.wildlife : [];
    wildlifeDefinitions.length = 0;
    wildlifeTemplates.clear();
    for (const definition of definitions) {
        if (!definition || definition.active === false || !definition.id) continue;
        const normalized = {
            ...definition,
            stats: definition.stats || {},
            quantity: definition.quantity || { min: 1, max: 1 },
            biomes: Array.isArray(definition.biomes) ? definition.biomes : [],
            spawnRate: THREE.MathUtils.clamp(Number(definition.spawnRate) || 0, 0, 100),
            maxPopulation: Math.max(0, Math.floor(Number(definition.maxPopulation) || 0))
        };
        wildlifeDefinitions.push(normalized);
    }

    const queue = wildlifeDefinitions.filter(item => item.model).slice();
    let next = 0;
    const worker = async () => {
        while (next < queue.length) {
            const definition = queue[next++];
            try {
                const modelUrl = new URL("../" + String(definition.model).replace(/^\/+/, ""), import.meta.url);
                const gltf = await loader.loadAsync(modelUrl.href);
                const scene = gltf.scene;
                scene.updateMatrixWorld(true);
                const bounds = new THREE.Box3().setFromObject(scene);
                const size = new THREE.Vector3();
                const center = new THREE.Vector3();
                bounds.getSize(size);
                bounds.getCenter(center);
                const height = Math.max(0.001, size.y);
                const targetHeight = TARGET_HEIGHTS[definition.id] || 1.25;
                const scale = targetHeight / height;
                const template = {
                    scene,
                    clips: gltf.animations || [],
                    scale,
                    offset: new THREE.Vector3(-center.x, -bounds.min.y, -center.z),
                    height: targetHeight
                };
                wildlifeTemplates.set(definition.id, template);
                console.info("Wildlife model loaded:", definition.name, {
                    animations: template.clips.map(clip => clip.name),
                    height: targetHeight
                });
            } catch (error) {
                console.warn("Wildlife model failed to load:", definition.name, definition.model, error);
            }
        }
    };
    await Promise.all([worker(), worker(), worker()]);
    wildlifeReady = true;
    console.info("Wildlife catalog ready.", {
        definitions: wildlifeDefinitions.length,
        models: wildlifeTemplates.size
    });
    return wildlifeDefinitions.length;
}

function createModelInstance(definition) {
    const template = wildlifeTemplates.get(definition.id);
    if (template) {
        const root = new THREE.Group();
        const model = cloneSkeleton(template.scene);
        model.position.copy(template.offset);
        model.scale.setScalar(template.scale);
        model.traverse(object => {
            if (object.isMesh) {
                object.castShadow = true;
                object.receiveShadow = true;
            }
        });
        root.add(model);
        const mixer = new THREE.AnimationMixer(model);
        const idle = animationClip(template.clips, ["Idle", "Idle_2", "Idle_2_HeadLow", "Idle_Headlow"]);
        // Wolves travel at a run while pursuing. Prefer the authored Gallop
        // cycle instead of the slower Walk cycle for their normal movement.
        const walk = animationClip(template.clips,
            definition.id === "wolf" ? ["Gallop", "Walk"] : ["Walk", "Gallop"]);
        const attack = animationClip(template.clips, ["Attack"]);
        const idleAction = idle ? mixer.clipAction(idle) : null;
        const walkAction = walk ? mixer.clipAction(walk) : null;
        const attackAction = attack ? mixer.clipAction(attack) : null;
        const activeAction = idleAction || walkAction;
        if (activeAction) activeAction.play();
        return { root, mixer, idleAction, walkAction, attackAction, activeAction, height: template.height, isGLTF: true };
    }
    if (definition.id === "deer" || definition.id === "rabbit") {
        const model = createAnimalModel(definition.id);
        return { ...model, height: TARGET_HEIGHTS[definition.id], isGLTF: false };
    }
    return null;
}

function setAnimalAnimation(animal, moving) {
    const model = animal.model;
    if (!model?.mixer) return;
    const next = animal.aiState === "attack" && model.attackAction
        ? model.attackAction
        : moving ? (model.walkAction || model.idleAction)
            : (model.idleAction || model.walkAction);
    if (!next || next === model.activeAction) return;
    if (model.activeAction) model.activeAction.fadeOut(0.12);
    next.reset().fadeIn(0.12).play();
    model.activeAction = next;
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

function createSpeciesHerd(definition, cx, cz, size, terrainHeight, getBiome) {
    if (definition.spawnRate <= 0 || definition.maxPopulation <= 0) return { records: [] };
    const seed = hashString(definition.id);
    if (hash(cx + seed, cz - seed, seed ^ 0x51f15e) * 100 >= definition.spawnRate) return { records: [] };
    const minGroup = Math.max(1, Math.floor(Number(definition.quantity.min) || 1));
    const maxGroup = Math.max(minGroup, Math.floor(Number(definition.quantity.max) || minGroup));
    const roll = hash(cx, cz, seed ^ 0x73a9);
    const desired = Math.min(definition.maxPopulation, minGroup + Math.floor(roll * (maxGroup - minGroup + 1)));
    const records = [];
    const startX = cx * size - size * 0.5;
    const startZ = cz * size - size * 0.5;
    let herdX = 0, herdZ = 0, herdFound = false;

    for (let i = 0; i < 28 && !herdFound; i++) {
        const gx = Math.floor(hash(cx * 97 + i, cz * 83 - i, seed) * 100000);
        const gz = Math.floor(hash(cx * 71 - i, cz * 109 + i, seed + 1) * 100000);
        const wx = startX + 8 + hash(gx, gz, seed + 2) * (size - 16);
        const wz = startZ + 8 + hash(gz, gx, seed + 3) * (size - 16);
        if (!definition.biomes.includes(getBiome(wx, wz))) continue;
        if (Math.hypot(wx, wz - 45) < 19) continue;
        herdX = wx;
        herdZ = wz;
        herdFound = true;
    }
    if (!herdFound) return { records };

    for (let i = 0; i < desired * 5 && records.length < desired; i++) {
        const angle = hash(cx * 31 + i, cz * 47 - i, seed + 4) * Math.PI * 2;
        const radius = i === 0 ? 0 : 1.5 + hash(cx + i, cz - i, seed + 5) * 5.5;
        const wx = THREE.MathUtils.clamp(herdX + Math.cos(angle) * radius, startX + 5, startX + size - 5);
        const wz = THREE.MathUtils.clamp(herdZ + Math.sin(angle) * radius, startZ + 5, startZ + size - 5);
        if (!definition.biomes.includes(getBiome(wx, wz))) continue;
        const model = createModelInstance(definition);
        if (!model) break;
        const x = wx - cx * size;
        const z = wz - cz * size;
        const yaw = hash(cx + i, cz - i, seed + 6) * Math.PI * 2;
        const y = terrainHeight(wx, wz);
        model.root.position.set(x, y, z);
        model.root.rotation.y = yaw;
        const scale = 0.92 + hash(cx + i, cz + i, seed + 7) * 0.16;
        model.root.scale.multiplyScalar(scale);
        const health = Math.max(1, Number(definition.stats.health) || 10);
        records.push({
            x, z, worldX: wx, worldZ: wz, y, yaw, scale,
            health, maxHealth: health, xp: Math.max(0, Number(definition.xp) || 0),
            healthBar: null, targetX: x, targetZ: z,
            speed: Math.max(0.2, Number(definition.stats.speed) || 1),
            attack: Math.max(0, Number(definition.stats.attack) || 0),
            defense: Math.max(0, Number(definition.stats.defense) || 0),
            aiPersonality: definition.aiPersonality || "neutral",
            nocturnal: Boolean(definition.nocturnal),
            aiState: "wander",
            aiDecisionTimer: hash(cx + i, cz - i, seed + 8) * 0.35,
            stateTimer: hash(cx - i, cz + i, seed + 10) * 2,
            attackCooldown: 0,
            animationPhase: hash(cx + i, cz + i, seed + 9) * Math.PI * 2,
            moving: false, species: definition.id, definition, model
        });
    }
    return { records };
}

export function createWildlifeChunk(group, cx, cz, size, terrainHeight, getBiome) {
    const herds = new Map();
    for (const definition of wildlifeDefinitions) {
        const herd = createSpeciesHerd(definition, cx, cz, size, terrainHeight, getBiome);
        herds.set(definition.id, herd);
        for (const animal of herd.records) {
            group.add(animal.model.root);
            createHealthBar(animal);
            group.add(animal.healthBar.background, animal.healthBar.fill);
        }
    }
    return { herds, clock: 0, animationClock: 0, halfSize: size * 0.5 };
}

export function spawnWildlifeTestAnimal(chunk, group, cx, cz, size, worldX, worldZ, terrainHeight) {
    if (!chunk?.herds || !group || typeof terrainHeight !== "function") return null;

    const definition = wildlifeDefinitions.find(item => item.id === "wolf" && item.active !== false);
    if (!definition) return null;

    const model = createModelInstance(definition);
    if (!model) return null;

    const x = worldX - cx * size;
    const z = worldZ - cz * size;
    const y = terrainHeight(worldX, worldZ);
    const yaw = Math.random() * Math.PI * 2;
    model.root.position.set(x, y, z);
    model.root.rotation.y = yaw;

    const health = Math.max(1, Number(definition.stats.health) || 62);
    const animal = {
        x, z, worldX, worldZ, y, yaw, scale: 1,
        health, maxHealth: health,
        xp: Math.max(0, Number(definition.xp) || 0),
        healthBar: null, targetX: x, targetZ: z,
        speed: Math.max(0.2, Number(definition.stats.speed) || 5),
        attack: Math.max(0, Number(definition.stats.attack) || 0),
        defense: Math.max(0, Number(definition.stats.defense) || 0),
        aiPersonality: "hostile",
        nocturnal: Boolean(definition.nocturnal),
        aiState: "wander",
        aiDecisionTimer: 0.15,
        stateTimer: 0,
        attackCooldown: 0,
        animationPhase: Math.random() * Math.PI * 2,
        moving: false,
        species: "wolf",
        definition,
        model,
        isTestSpawn: true
    };

    const herd = chunk.herds.get("wolf") || { records: [] };
    herd.records.push(animal);
    chunk.herds.set("wolf", herd);
    group.add(model.root);
    createHealthBar(animal);
    group.add(animal.healthBar.background, animal.healthBar.fill);

    console.info("Army performance test spawned a hostile wolf.", {
        worldX, worldZ, aiPersonality: animal.aiPersonality
    });
    return animal;
}

export function disposeWildlifeChunk(chunk) {
    if (!chunk) return;
    for (const herd of chunk.herds?.values() || []) {
        for (const animal of herd.records) {
            animal.model.mixer?.stopAllAction();
            animal.model.root.removeFromParent();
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
    if (!chunk?.herds) return;
    chunk.animationClock += delta;
    const animationTime = chunk.animationClock;

    for (const herd of chunk.herds.values()) {
        for (const animal of herd.records) {
            if (animal.model.mixer) animal.model.mixer.update(delta);
            if (animal.health <= 0) {
                animal.healthBar.background.visible = false;
                animal.healthBar.fill.visible = false;
                animal.model.root.visible = false;
                continue;
            }

            const personality = ["neutral", "friendly", "hostile"].includes(animal.aiPersonality)
                ? animal.aiPersonality : "neutral";
            const dxToPlayer = playerPosition.x - animal.worldX;
            const dzToPlayer = playerPosition.z - animal.worldZ;
            const distanceToPlayer = Math.hypot(dxToPlayer, dzToPlayer);
            const directionX = distanceToPlayer > 0.001 ? dxToPlayer / distanceToPlayer : 0;
            const directionZ = distanceToPlayer > 0.001 ? dzToPlayer / distanceToPlayer : 0;

            animal.aiDecisionTimer = Math.max(0, (animal.aiDecisionTimer ?? 0) - delta);
            animal.stateTimer = Math.max(0, (animal.stateTimer ?? 0) - delta);

            // The experimental LLM pilot is limited to one hostile wolf. Requests
            // are throttled asynchronously; normal wildlife simulation never waits.
            requestWolfIntelligence(animal, {
                distance: distanceToPlayer,
                playerApproaching: false,
                playerArmed: false
            });

            // Make behavior decisions at a modest interval; actual movement and
            // animation remain frame-by-frame for smooth visual motion.
            if (animal.aiDecisionTimer <= 0) {
                animal.aiDecisionTimer = 0.22 + hash(
                    Math.floor(animal.worldX * 2),
                    Math.floor(animal.worldZ * 2),
                    6101 + hashString(animal.species)
                ) * 0.18;

                const llmDecision = animal.llmDecision;
                if (llmDecision && llmDecision.expiresAt > Date.now()) {
                    if (llmDecision.behavior === "flee") {
                        animal.aiState = "flee";
                        animal.stateTimer = 1.5;
                        animal.targetX = animal.x - directionX * 15;
                        animal.targetZ = animal.z - directionZ * 15;
                    } else if (llmDecision.behavior === "attack" && distanceToPlayer <= 3.2) {
                        animal.aiState = "attack";
                        animal.targetX = animal.x;
                        animal.targetZ = animal.z;
                    } else if (llmDecision.behavior === "pursue" || llmDecision.behavior === "attack" || llmDecision.behavior === "investigate") {
                        animal.aiState = "pursue";
                        animal.targetX = animal.x + directionX * Math.max(0, distanceToPlayer - 2.2);
                        animal.targetZ = animal.z + directionZ * Math.max(0, distanceToPlayer - 2.2);
                    } else {
                        animal.aiState = "wander";
                        animal.stateTimer = 2;
                    }
                } else if (personality === "neutral") {
                    if (distanceToPlayer < 18) {
                        animal.aiState = "flee";
                        animal.stateTimer = 1.2 + Math.random() * 0.7;
                        animal.targetX = animal.x - directionX * 15;
                        animal.targetZ = animal.z - directionZ * 15;
                    } else if (animal.stateTimer <= 0 || !animal.aiState) {
                        const grazeRoll = hash(
                            Math.floor(animal.worldX * 3),
                            Math.floor(animal.worldZ * 3),
                            6201 + hashString(animal.species)
                        );
                        if (grazeRoll > 0.58) {
                            animal.aiState = "graze";
                            animal.stateTimer = 2.5 + grazeRoll * 3;
                            animal.targetX = animal.x;
                            animal.targetZ = animal.z;
                        } else {
                            animal.aiState = "wander";
                            animal.stateTimer = 2.5 + grazeRoll * 3;
                            const angle = hash(Math.floor(animal.x * 3), Math.floor(animal.z * 3), 3517 + hashString(animal.species)) * Math.PI * 2;
                            const radius = 2 + hash(Math.floor(animal.x), Math.floor(animal.z), 3518) * 6;
                            animal.targetX = THREE.MathUtils.clamp(animal.x + Math.cos(angle) * radius, -chunk.halfSize + 4, chunk.halfSize - 4);
                            animal.targetZ = THREE.MathUtils.clamp(animal.z + Math.sin(angle) * radius, -chunk.halfSize + 4, chunk.halfSize - 4);
                        }
                    } else if (animal.aiState === "flee" && animal.stateTimer <= 0) {
                        animal.aiState = "wander";
                    }
                } else if (personality === "friendly") {
                    if (distanceToPlayer < 15 && distanceToPlayer > 4.5) {
                        animal.aiState = "approach";
                        animal.targetX = animal.x + directionX * Math.min(7, distanceToPlayer - 4.5);
                        animal.targetZ = animal.z + directionZ * Math.min(7, distanceToPlayer - 4.5);
                    } else if (distanceToPlayer <= 4.5) {
                        animal.aiState = "idle";
                        animal.targetX = animal.x;
                        animal.targetZ = animal.z;
                    } else if (animal.stateTimer <= 0 || !animal.aiState) {
                        animal.aiState = "wander";
                        animal.stateTimer = 3 + Math.random() * 3;
                        const angle = Math.random() * Math.PI * 2;
                        const radius = 2 + Math.random() * 5;
                        animal.targetX = THREE.MathUtils.clamp(animal.x + Math.cos(angle) * radius, -chunk.halfSize + 4, chunk.halfSize - 4);
                        animal.targetZ = THREE.MathUtils.clamp(animal.z + Math.sin(angle) * radius, -chunk.halfSize + 4, chunk.halfSize - 4);
                    }
                } else {
                    if (distanceToPlayer < 2.8) {
                        animal.aiState = "attack";
                        animal.targetX = animal.x;
                        animal.targetZ = animal.z;
                        animal.attackCooldown = Math.max(0, (animal.attackCooldown ?? 0) - 0.22);
                    } else if (distanceToPlayer < 26) {
                        animal.aiState = "pursue";
                        animal.targetX = animal.x + directionX * Math.max(0, distanceToPlayer - 2.2);
                        animal.targetZ = animal.z + directionZ * Math.max(0, distanceToPlayer - 2.2);
                    } else if (animal.stateTimer <= 0 || !animal.aiState || animal.aiState === "pursue" || animal.aiState === "attack") {
                        animal.aiState = "wander";
                        animal.stateTimer = 2.5 + Math.random() * 3.5;
                        const angle = Math.random() * Math.PI * 2;
                        const radius = 2 + Math.random() * 6;
                        animal.targetX = THREE.MathUtils.clamp(animal.x + Math.cos(angle) * radius, -chunk.halfSize + 4, chunk.halfSize - 4);
                        animal.targetZ = THREE.MathUtils.clamp(animal.z + Math.sin(angle) * radius, -chunk.halfSize + 4, chunk.halfSize - 4);
                    }
                }
            }

            const dx = animal.targetX - animal.x;
            const dz = animal.targetZ - animal.z;
            const distance = Math.hypot(dx, dz);
            const shouldMove = ["wander", "flee", "approach", "pursue"].includes(animal.aiState);
            animal.moving = shouldMove && distance > 0.22;

            if (animal.moving) {
                const speedMultiplier = animal.aiState === "flee" ? 1.65
                    : animal.aiState === "pursue" ? 1.35
                    : animal.aiState === "approach" ? 0.62
                    : 1;
                const travel = Math.min(distance, animal.speed * speedMultiplier * delta);
                animal.x += (dx / distance) * travel;
                animal.z += (dz / distance) * travel;
                animal.worldX += (dx / distance) * travel;
                animal.worldZ += (dz / distance) * travel;
                animal.yaw = Math.atan2(dx, dz);
            } else if (personality === "hostile" && animal.aiState === "attack") {
                animal.yaw = Math.atan2(directionX, directionZ);
            }

            animal.y = terrainHeight(animal.worldX, animal.worldZ);
            const healthRatio = THREE.MathUtils.clamp(animal.health / animal.maxHealth, 0, 1);
            const barHeight = (animal.model.height || 1.2) + 0.28;
            const bar = animal.healthBar;
            bar.background.visible = animal.health < animal.maxHealth;
            bar.fill.visible = animal.health < animal.maxHealth;
            if (bar.background.visible) {
                const barLeft = animal.x - 0.54;
                bar.background.position.set(barLeft, animal.y + barHeight, animal.z);
                bar.fill.position.set(barLeft, animal.y + barHeight, animal.z);
                bar.fill.scale.x = 1.08 * healthRatio;
                bar.fill.material.color.setHex(healthRatio > 0.6 ? 0x39d66f : healthRatio > 0.3 ? 0xf0c341 : 0xe64b4b);
            }

            animal.model.root.position.set(animal.x, animal.y, animal.z);
            animal.model.root.rotation.y = animal.yaw;
            setAnimalAnimation(animal, animal.moving);

            if (!animal.model.isGLTF) {
                const phase = animationTime * (animal.moving ? 8.5 : 1.8) + animal.animationPhase;
                animal.model.neck.rotation.z = Math.sin(phase * 0.55) * (animal.moving ? 0.035 : 0.055);
                animal.model.tail.rotation.z = Math.sin(phase * 1.7) * (animal.moving ? 0.20 : 0.11);
                for (let legIndex = 0; legIndex < animal.model.legs.length; legIndex++) {
                    const leg = animal.model.legs[legIndex];
                    const offset = (legIndex === 0 || legIndex === 3) ? 0 : Math.PI;
                    leg.pivot.rotation.z = Math.sin(phase + offset) * (animal.moving ? 0.42 : 0.025);
                }
                animal.model.rig.position.y = animal.moving ? Math.abs(Math.sin(phase * 2)) * 0.04 : Math.sin(phase) * 0.012;
            }
        }
    }
}
