import * as THREE from "three";
import { createProceduralMinionGeometry } from "./minion-geometry.js";

/*
 * All admin minion previews share one WebGL context. Each preview is rendered
 * into its own screen-space viewport using scissoring, avoiding browser
 * context exhaustion when many evolution stages are open.
 */
let renderer = null;
let animationFrame = 0;
const previews = new Map();
let resizeHandlerInstalled = false;

function ensureRenderer() {
    if (renderer) return renderer;
    renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "low-power"
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setScissorTest(true);
    Object.assign(renderer.domElement.style, {
        position: "fixed",
        inset: "0",
        width: "100vw",
        height: "100vh",
        pointerEvents: "none",
        zIndex: "5"
    });
    document.body.append(renderer.domElement);
    if (!resizeHandlerInstalled) {
        window.addEventListener("resize", resizeAll);
        resizeHandlerInstalled = true;
    }
    return renderer;
}

function resizeAll() {
    if (!renderer) return;
    renderer.setSize(window.innerWidth, window.innerHeight, false);
}

function draw() {
    animationFrame = 0;
    if (!renderer || previews.size === 0) return;
    const width = window.innerWidth;
    const height = window.innerHeight;
    renderer.setSize(width, height, false);
    renderer.setScissorTest(true);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    for (const entry of previews.values()) {
        const rect = entry.container.getBoundingClientRect();
        if (!entry.container.isConnected || rect.width < 2 || rect.height < 2 ||
            rect.bottom <= 0 || rect.top >= height || rect.right <= 0 || rect.left >= width) continue;
        const left = Math.max(0, Math.floor(rect.left));
        const right = Math.min(width, Math.ceil(rect.right));
        const top = Math.max(0, Math.floor(rect.top));
        const bottom = Math.min(height, Math.ceil(rect.bottom));
        const w = Math.max(1, right - left);
        const h = Math.max(1, bottom - top);
        const bottomOffset = height - bottom;
        entry.camera.aspect = rect.width / rect.height;
        entry.camera.updateProjectionMatrix();
        renderer.setViewport(left, bottomOffset, w, h);
        renderer.setScissor(left, bottomOffset, w, h);
        renderer.render(entry.scene, entry.camera);
        if (!entry.dragging) {
            entry.model.rotation.y += 0.003 + entry.rotationVelocity;
            entry.rotationVelocity *= 0.88;
        } else {
            entry.model.rotation.y += entry.rotationVelocity;
            entry.rotationVelocity *= 0.88;
        }
    }
    if (previews.size) animationFrame = requestAnimationFrame(draw);
}

function scheduleDraw() {
    if (!animationFrame) animationFrame = requestAnimationFrame(draw);
}

export function mountMinionPreview(container, typeId = "bug", color = "#ffffff", stageId = "") {
    if (!container) return () => {};
    const previous = container.__minionPreviewCleanup;
    if (previous) previous();
    const sharedRenderer = ensureRenderer();
    container.replaceChildren();
    const scene = new THREE.Scene();
    scene.background = null;
    const width = Math.max(180, container.clientWidth || 320);
    const height = Math.max(150, container.clientHeight || 220);
    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 30);
    camera.position.set(2.1, 1.55, 2.7);
    camera.lookAt(0, 0.18, 0);
    scene.add(new THREE.HemisphereLight(0xdce8ff, 0x40382c, 2.0));
    const key = new THREE.DirectionalLight(0xffe2bd, 2.5);
    key.position.set(-3, 5, 4);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0x9db9d2, 1.0);
    fill.position.set(3, 2, -3);
    scene.add(fill);

    const geometry = createProceduralMinionGeometry(typeId, stageId);
    const material = new THREE.MeshStandardMaterial({
        color,
        roughness: 0.82,
        vertexColors: true
    });
    const model = new THREE.Mesh(geometry, material);
    const stageGrowth = ({
        larva:0.88, spiderling:0.88, chick:0.86, pup:0.9, worker:1,
        webber:1.08, raven:1.12, hunter:1.10, warrior:1.16,
        builder:1.12, stalker:1.20, alpha:1.22, elite:1.28
    })[String(stageId).toLowerCase()] || 1;
    model.scale.setScalar(1.35 * stageGrowth);
    model.position.y = -0.03;
    model.rotation.y = -0.35;
    scene.add(model);

    const entry = {
        container, scene, camera, model, geometry, material,
        dragging: false, lastX: 0, rotationVelocity: 0
    };
    const onDown = event => {
        entry.dragging = true;
        entry.lastX = event.clientX;
        container.setPointerCapture?.(event.pointerId);
    };
    const onMove = event => {
        if (!entry.dragging) return;
        entry.rotationVelocity += (event.clientX - entry.lastX) * 0.008;
        entry.lastX = event.clientX;
        scheduleDraw();
    };
    const onUp = () => { entry.dragging = false; };
    const onWheel = event => {
        event.preventDefault();
        camera.position.multiplyScalar(event.deltaY > 0 ? 1.08 : 0.92);
        camera.position.clampLength(1.8, 7);
        camera.lookAt(0, 0.18, 0);
        scheduleDraw();
    };
    container.addEventListener("pointerdown", onDown);
    container.addEventListener("pointermove", onMove);
    container.addEventListener("pointerup", onUp);
    container.addEventListener("pointercancel", onUp);
    container.addEventListener("wheel", onWheel, { passive: false });

    const resizeObserver = new ResizeObserver(scheduleDraw);
    resizeObserver.observe(container);
    previews.set(container, entry);
    const cleanup = () => {
        previews.delete(container);
        resizeObserver.disconnect();
        container.removeEventListener("pointerdown", onDown);
        container.removeEventListener("pointermove", onMove);
        container.removeEventListener("pointerup", onUp);
        container.removeEventListener("pointercancel", onUp);
        container.removeEventListener("wheel", onWheel);
        geometry.dispose();
        material.dispose();
        delete container.__minionPreviewCleanup;
        if (previews.size === 0) {
            if (animationFrame) cancelAnimationFrame(animationFrame);
            animationFrame = 0;
            // Keep the singleton renderer alive for future admin previews.
            sharedRenderer.setScissorTest(false);
        } else {
            scheduleDraw();
        }
    };
    container.__minionPreviewCleanup = cleanup;
    scheduleDraw();
    return cleanup;
}
