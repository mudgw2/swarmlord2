import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

let renderer = null;
let animationFrame = 0;

const previews = new Map();

function getRenderer() {
    if (renderer) return renderer;

    renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "low-power"
    });

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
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

    window.addEventListener("resize", () => {
        renderer?.setSize(window.innerWidth, window.innerHeight, false);
        drawSoon();
    });

    return renderer;
}

function drawSoon() {
    if (!animationFrame) {
        animationFrame = requestAnimationFrame(draw);
    }
}

function draw() {
    animationFrame = 0;
    if (!renderer) return;

    const width = window.innerWidth;
    const height = window.innerHeight;

    renderer.setSize(width, height, false);
    renderer.setScissorTest(true);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();

    for (const preview of previews.values()) {
        const rect = preview.host.getBoundingClientRect();

        if (
            !preview.host.isConnected ||
            rect.width < 2 ||
            rect.height < 2 ||
            rect.bottom <= 0 ||
            rect.top >= height
        ) {
            continue;
        }

        const left = Math.max(0, Math.floor(rect.left));
        const right = Math.min(width, Math.ceil(rect.right));
        const top = Math.max(0, Math.floor(rect.top));
        const bottom = Math.min(height, Math.ceil(rect.bottom));

        preview.camera.aspect = rect.width / rect.height;
        preview.camera.updateProjectionMatrix();

        renderer.setViewport(left, height - bottom, right - left, bottom - top);
        renderer.setScissor(left, height - bottom, right - left, bottom - top);
        renderer.render(preview.scene, preview.camera);

        if (!preview.dragging) {
            preview.model.rotation.y += 0.003 + preview.velocity;
        }

        preview.velocity *= 0.88;
    }

    if (previews.size) {
        animationFrame = requestAnimationFrame(draw);
    }
}

function modelUrl(raw) {
    let path = String(raw || "").trim().replace(/\\/g, "/").replace(/^\.\//, "");

    if (!path) return "";
    if (/^(https?:)?\/\//i.test(path)) return path;

    const root = new URL("../", import.meta.url);
    const projectPrefix = root.pathname.replace(/^\/+|\/+$/g, "");

    path = path.replace(/^\/+/, "");

    if (projectPrefix && path.startsWith(projectPrefix + "/")) {
        path = path.slice(projectPrefix.length + 1);
    }

    if (path.startsWith("storage/")) {
        return new URL(path, root).href;
    }

    if (path.startsWith("assets/")) {
        path = "public/" + path;
    }

    if (!path.startsWith("public/")) {
        path = "public/" + path;
    }

    return new URL(path, root).href;
}

function disposeModel(model) {
    model.traverse(object => {
        if (!object.isMesh) return;

        object.geometry?.dispose();

        const materials = Array.isArray(object.material)
            ? object.material
            : [object.material];

        materials.forEach(material => material?.dispose());
    });
}

export function mountWildlifePreview(host, path) {
    if (!host) return;

    host.__wildlifeCleanup?.();
    host.replaceChildren();

    const url = modelUrl(path);

    if (!url) {
        const empty = document.createElement("span");
        empty.className = "preview-empty";
        empty.textContent = "Choose a model file to preview";
        host.append(empty);
        return;
    }

    const loadingMessage = document.createElement("span");
    loadingMessage.className = "preview-loading";
    loadingMessage.textContent = "Loading model…";
    host.append(loadingMessage);

    const sharedRenderer = getRenderer();
    const scene = new THREE.Scene();

    const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 10000);
    camera.position.set(2.8, 1.9, 3.4);
    camera.lookAt(0, 0.9, 0);

    scene.add(new THREE.HemisphereLight(0xe4edff, 0x494235, 2));

    const keyLight = new THREE.DirectionalLight(0xffe6c8, 2.2);
    keyLight.position.set(-3, 6, 5);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0x9db9d2, 0.9);
    fillLight.position.set(4, 2, -4);
    scene.add(fillLight);

    const model = new THREE.Group();
    scene.add(model);

    const preview = {
        host,
        scene,
        camera,
        model,
        dragging: false,
        lastX: 0,
        velocity: 0
    };

    previews.set(host, preview);

    const onPointerDown = event => {
        preview.dragging = true;
        preview.lastX = event.clientX;
        host.setPointerCapture?.(event.pointerId);
    };

    const onPointerMove = event => {
        if (!preview.dragging) return;

        preview.velocity += (event.clientX - preview.lastX) * 0.008;
        preview.lastX = event.clientX;
        drawSoon();
    };

    const onPointerUp = () => {
        preview.dragging = false;
    };

    const onWheel = event => {
        event.preventDefault();
        camera.position.multiplyScalar(event.deltaY > 0 ? 1.08 : 0.92);
        camera.position.clampLength(1.5, 12);
        camera.lookAt(0, 0.9, 0);
        drawSoon();
    };

    host.addEventListener("pointerdown", onPointerDown);
    host.addEventListener("pointermove", onPointerMove);
    host.addEventListener("pointerup", onPointerUp);
    host.addEventListener("pointercancel", onPointerUp);
    host.addEventListener("wheel", onWheel, { passive: false });

    const observer = new ResizeObserver(drawSoon);
    observer.observe(host);

    const cleanup = () => {
        previews.delete(host);
        observer.disconnect();

        host.removeEventListener("pointerdown", onPointerDown);
        host.removeEventListener("pointermove", onPointerMove);
        host.removeEventListener("pointerup", onPointerUp);
        host.removeEventListener("pointercancel", onPointerUp);
        host.removeEventListener("wheel", onWheel);

        disposeModel(model);

        delete host.__wildlifeCleanup;

        if (!previews.size && animationFrame) {
            cancelAnimationFrame(animationFrame);
            animationFrame = 0;
            sharedRenderer.setScissorTest(false);
        }
    };

    host.__wildlifeCleanup = cleanup;

    new GLTFLoader().load(
        url,
        gltf => {
            // Ignore a late response if this card has since selected another model.
            if (!host.isConnected || previews.get(host) !== preview) {
                disposeModel(gltf.scene);
                return;
            }

            gltf.scene.updateMatrixWorld(true);

            const bounds = new THREE.Box3().setFromObject(gltf.scene);

            if (bounds.isEmpty()) {
                loadingMessage.remove();

                const errorMessage = document.createElement("span");
                errorMessage.className = "preview-error";
                errorMessage.textContent = "Model loaded, but contains no visible geometry";
                host.append(errorMessage);
                return;
            }

            const center = bounds.getCenter(new THREE.Vector3());
            const size = bounds.getSize(new THREE.Vector3());
            const largestDimension = Math.max(size.x, size.y, size.z, 0.001);
            const scale = 1.8 / largestDimension;

            // Normalize the model around its horizontal center and place its feet
            // on the preview floor, regardless of the source model's origin.
            gltf.scene.scale.setScalar(scale);
            gltf.scene.position.set(
                -center.x * scale,
                -bounds.min.y * scale,
                -center.z * scale
            );

            model.add(gltf.scene);

            loadingMessage.remove();
            camera.lookAt(0, 0.9, 0);
            drawSoon();
        },
        undefined,
        error => {
            if (previews.get(host) !== preview) return;

            console.error("[Wildlife preview]", url, error);

            const errorMessage = document.createElement("span");
            errorMessage.className = "preview-error";
            errorMessage.textContent = "Could not load model — check the GLTF file path";

            host.replaceChildren(errorMessage);
        }
    );

    drawSoon();
}
