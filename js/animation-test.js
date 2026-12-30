import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

"use strict";

const CHARACTER_SOURCES = [
    { id: "human-male", label: "Human Male", path: "../public/assets/models/races/Human_Male.glb" },
    { id: "human-female", label: "Human Female", path: "../public/assets/models/races/Human_Female.glb" },
    { id: "elf-male", label: "Elf Male", path: "../public/assets/models/races/Elf_Male.glb" },
    { id: "elf-female", label: "Elf Female", path: "../public/assets/models/races/Elf_Female.glb" },
    { id: "orc-male", label: "Orc Male", path: "../public/assets/models/races/Orc_Male.glb" },
    { id: "orc-female", label: "Orc Female", path: "../public/assets/models/races/Orc_Female.glb" }
];

const ANIMATION_LIBRARY = "../public/assets/models/animations/UAL1_Standard.glb";
const TARGET_HEIGHT = 2.0;
const loader = new GLTFLoader();
const clock = new THREE.Clock();
const characters = [];
let clips = [];
let currentClipName = "";
let runAllTimer = null;
let runAllIndex = 0;
let playbackSpeed = 1;
let renderer;

const statusIndicator = document.getElementById("library-status");
const statusText = document.getElementById("status-text");
const clipCount = document.getElementById("clip-count");
const animationSelect = document.getElementById("animation-select");
const playButton = document.getElementById("play-button");
const runAllButton = document.getElementById("run-all-button");
const stopButton = document.getElementById("stop-button");
const speedRange = document.getElementById("speed-range");
const speedValue = document.getElementById("speed-value");

function setStatus(message, state = "loading") {
    statusText.textContent = message;
    statusIndicator.className = "status-indicator " + state;
}

function makeStage(card) {
    const stage = document.createElement("div");
    stage.className = "character-stage";
    card.insertBefore(stage, card.querySelector(".character-state"));
    return stage;
}

function makeRenderer() {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
}

function makeCharacterScene() {
    const scene = new THREE.Scene();
    scene.background = null;

    const hemisphere = new THREE.HemisphereLight(0xdce8f8, 0x4c4034, 2.0);
    scene.add(hemisphere);

    const key = new THREE.DirectionalLight(0xffe2bd, 2.6);
    key.position.set(-3.5, 7, 5);
    scene.add(key);

    const fill = new THREE.DirectionalLight(0x9bb9e8, 1.0);
    fill.position.set(4, 3, -4);
    scene.add(fill);

    const ground = new THREE.Mesh(
        new THREE.CircleGeometry(1.8, 48),
        new THREE.MeshStandardMaterial({ color: 0x343d43, roughness: 1, metalness: 0 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.015;
    scene.add(ground);

    return scene;
}

function getTrackTargetName(trackName) {
    try {
        const parsed = THREE.PropertyBinding.parseTrackName(trackName);
        return parsed.nodeName || "";
    } catch {
        return "";
    }
}

function inspectClipBindings(model, clip) {
    let resolved = 0;
    const missing = [];
    for (const track of clip.tracks) {
        const targetName = getTrackTargetName(track.name);
        let target = null;
        try {
            target = THREE.PropertyBinding.findNode(model, targetName);
        } catch {
            target = null;
        }
        if (target) {
            resolved++;
        } else {
            missing.push(track.name);
        }
    }
    return { resolved, missing, total: clip.tracks.length };
}

function updateCharacterState(character, text, failed = false) {
    character.stateElement.textContent = text;
    character.card.classList.toggle("failed", failed);
}

function chooseDefaultClip() {
    const preferred = ["Idle_Loop", "Idle", "Walk_Loop", "Jog_Fwd_Loop"];
    return preferred.find(name => clips.some(clip => clip.name === name)) || clips[0]?.name || "";
}

function stopRunAll() {
    if (runAllTimer !== null) {
        window.clearInterval(runAllTimer);
        runAllTimer = null;
    }
    runAllButton.textContent = "Run All Clips";
}

function playClip(name, options = {}) {
    const clip = clips.find(item => item.name === name);
    if (!clip) return;

    stopRunAll();
    currentClipName = clip.name;
    animationSelect.value = clip.name;

    for (const character of characters) {
        if (!character.mixer || !character.model) continue;
        const nextAction = character.mixer.clipAction(clip);
        nextAction.reset();
        nextAction.timeScale = playbackSpeed;
        nextAction.setEffectiveWeight(1);
        nextAction.fadeIn(options.fade ? 0.18 : 0);
        nextAction.play();

        if (character.activeAction && character.activeAction !== nextAction) {
            character.activeAction.fadeOut(options.fade ? 0.18 : 0);
        }
        character.activeAction = nextAction;

        const binding = inspectClipBindings(character.model, clip);
        const unresolvedText = binding.missing.length
            ? " · " + binding.missing.length + " unresolved track(s)"
            : " · all " + binding.total + " tracks resolve";
        updateCharacterState(character, clip.name + unresolvedText, binding.missing.length > 0);
    }

    setStatus("Playing " + clip.name + " on all loaded characters.", "ready");
}

function runAllClips() {
    if (!clips.length || characters.length !== CHARACTER_SOURCES.length) return;
    stopRunAll();
    runAllIndex = 0;
    runAllButton.textContent = "Running All…";

    const playNext = () => {
        if (runAllIndex >= clips.length) {
            stopRunAll();
            setStatus("Finished testing all " + clips.length + " clips on the six characters.", "ready");
            return;
        }
        playClip(clips[runAllIndex].name);
        runAllButton.textContent = "Clip " + (runAllIndex + 1) + " / " + clips.length;
        runAllTimer = window.setTimeout(() => {
            runAllIndex++;
            playNext();
        }, Math.max(2200, clips[runAllIndex].duration * 1000));
    };

    playNext();
}

async function loadCharacter(source) {
    const card = document.querySelector('[data-character="' + source.id + '"]');
    const stateElement = card.querySelector(".character-state");
    const stage = makeStage(card);
    const scene = makeCharacterScene();
    const camera = new THREE.PerspectiveCamera(32, 1, 0.05, 100);
    camera.position.set(0, 2.15, 7.4);
    camera.lookAt(0, 0.98, 0);

    const character = {
        ...source,
        card,
        stateElement,
        stage,
        scene,
        camera,
        model: null,
        mixer: null,
        activeAction: null,
        ready: false
    };
    characters.push(character);

    try {
        const asset = await loader.loadAsync(new URL(source.path, import.meta.url).href);
        if (!asset.scene) throw new Error("GLB did not contain a scene.");

        const model = asset.scene;
        model.updateMatrixWorld(true);
        const bounds = new THREE.Box3().setFromObject(model);
        const size = bounds.getSize(new THREE.Vector3());
        const center = bounds.getCenter(new THREE.Vector3());
        if (!Number.isFinite(size.y) || size.y <= 0.01) {
            throw new Error("Character has invalid model dimensions.");
        }

        const scale = TARGET_HEIGHT / size.y;
        const visualRoot = new THREE.Group();
        visualRoot.scale.setScalar(scale);
        visualRoot.position.set(
            -center.x * scale,
            -bounds.min.y * scale,
            -center.z * scale
        );
        visualRoot.add(model);
        scene.add(visualRoot);

        model.traverse(object => {
            if (!object.isMesh) return;
            object.castShadow = true;
            object.receiveShadow = true;
            if (object.material) {
                const materials = Array.isArray(object.material) ? object.material : [object.material];
                for (const material of materials) {
                    if ("side" in material) material.side = THREE.DoubleSide;
                }
            }
        });

        character.model = model;
        character.mixer = new THREE.AnimationMixer(model);
        character.ready = true;

        const bones = [];
        model.traverse(object => {
            if (object.isBone) bones.push(object.name);
        });
        character.boneNames = bones;

        const binding = clips.length ? inspectClipBindings(model, clips[0]) : null;
        updateCharacterState(
            character,
            "Loaded · " + bones.length + " bones · " + size.y.toFixed(2) + " source units" +
            (binding ? " · " + binding.resolved + "/" + binding.total + " first-clip tracks resolve" : "")
        );
        card.dataset.loaded = "true";
        card.dataset.boneCount = String(bones.length);
    } catch (error) {
        console.error("Failed to load " + source.label, error);
        updateCharacterState(character, "LOAD FAILED: " + error.message, true);
        card.dataset.loaded = "false";
    }

    return character;
}

function resizeRenderer() {
    if (!renderer) return;
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    renderer.setSize(width, height, false);

    for (const character of characters) {
        const rect = character.stage.getBoundingClientRect();
        const w = Math.max(1, rect.width);
        const h = Math.max(1, rect.height);
        character.camera.aspect = w / h;
        character.camera.updateProjectionMatrix();
    }
}

function render() {
    requestAnimationFrame(render);
    const delta = Math.min(clock.getDelta(), 0.05);

    for (const character of characters) {
        character.mixer?.update(delta);
    }

    if (!renderer) return;
    renderer.setScissorTest(true);
    for (const character of characters) {
        if (!character.ready) continue;
        const rect = character.stage.getBoundingClientRect();
        const left = Math.max(0, rect.left);
        const top = Math.max(0, rect.top);
        const right = Math.min(window.innerWidth, rect.right);
        const bottom = Math.min(window.innerHeight, rect.bottom);
        const width = right - left;
        const height = bottom - top;
        if (width <= 0 || height <= 0) continue;

        const x = left;
        const y = window.innerHeight - bottom;
        renderer.setViewport(x, y, width, height);
        renderer.setScissor(x, y, width, height);
        renderer.render(character.scene, character.camera);
    }
    renderer.setScissorTest(false);
}

function updatePlaybackSpeed(value) {
    playbackSpeed = Number(value) || 1;
    speedValue.textContent = playbackSpeed.toFixed(2).replace(/0$/, "") + "×";
    for (const character of characters) {
        if (character.activeAction) character.activeAction.timeScale = playbackSpeed;
    }
}

playButton.addEventListener("click", () => playClip(animationSelect.value, { fade: true }));
runAllButton.addEventListener("click", runAllClips);
stopButton.addEventListener("click", () => {
    stopRunAll();
    for (const character of characters) {
        character.mixer?.stopAllAction();
        character.activeAction = null;
        updateCharacterState(character, "Stopped · ready for next animation");
    }
    setStatus("Playback stopped.", "ready");
});
speedRange.addEventListener("input", event => updatePlaybackSpeed(event.target.value));

async function initialize() {
    makeRenderer();
    document.body.appendChild(renderer.domElement);
    renderer.domElement.id = "shared-character-renderer";
    renderer.domElement.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:3";
    document.querySelector(".test-shell").style.position = "relative";
    document.querySelector(".test-shell").style.zIndex = "2";
    document.querySelectorAll(".character-card").forEach(card => {
        card.style.background = "rgba(24,30,37,.62)";
    });

    try {
        const library = await loader.loadAsync(new URL(ANIMATION_LIBRARY, import.meta.url).href);
        clips = library.animations || [];
        if (!clips.length) throw new Error("UAL1_Standard.glb contains no animation clips.");

        animationSelect.innerHTML = "";
        for (const clip of clips) {
            const option = document.createElement("option");
            option.value = clip.name;
            option.textContent = clip.name + " · " + clip.duration.toFixed(2) + "s";
            animationSelect.appendChild(option);
        }
        animationSelect.disabled = false;
        playButton.disabled = false;
        runAllButton.disabled = false;
        stopButton.disabled = false;
        clipCount.textContent = clips.length + " clips loaded";

        await Promise.all(CHARACTER_SOURCES.map(loadCharacter));
        const loaded = characters.filter(character => character.ready).length;
        if (!loaded) throw new Error("None of the six character models could be loaded.");

        const defaultClip = chooseDefaultClip();
        if (defaultClip) playClip(defaultClip);
        setStatus(
            "UAL1 loaded · " + loaded + "/" + CHARACTER_SOURCES.length +
            " characters ready · direct animation playback",
            loaded === CHARACTER_SOURCES.length ? "ready" : "error"
        );

        resizeRenderer();
        window.addEventListener("resize", resizeRenderer);
        window.addEventListener("scroll", () => {}, { passive: true });
        render();
    } catch (error) {
        console.error("Animation test initialization failed.", error);
        setStatus("TEST INITIALIZATION FAILED: " + error.message, "error");
        animationSelect.disabled = true;
        playButton.disabled = true;
        runAllButton.disabled = true;
        stopButton.disabled = true;
    }
}

initialize();
