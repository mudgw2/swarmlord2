import * as THREE from "../assets/vendor/three/0.170.0/build/three.module.js";
import { EffectComposer } from "../assets/vendor/three/0.170.0/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "../assets/vendor/three/0.170.0/examples/jsm/postprocessing/RenderPass.js";
import { SSAOPass } from "../assets/vendor/three/0.170.0/examples/jsm/postprocessing/SSAOPass.js";
import { UnrealBloomPass } from "../assets/vendor/three/0.170.0/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutlinePass } from "../assets/vendor/three/0.170.0/examples/jsm/postprocessing/OutlinePass.js";
import { BokehPass } from "../assets/vendor/three/0.170.0/examples/jsm/postprocessing/BokehPass.js";

export function createRenderPipeline(renderer, scene, camera) {
    const size = new THREE.Vector2(
        Math.max(1, renderer.domElement.clientWidth),
        Math.max(1, renderer.domElement.clientHeight)
    );
    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));

    const ambientOcclusion = new SSAOPass(scene, camera, size.x, size.y);
    ambientOcclusion.kernelRadius = 8;
    ambientOcclusion.minDistance = 0.002;
    ambientOcclusion.maxDistance = 0.12;
    ambientOcclusion.enabled = true;
    composer.addPass(ambientOcclusion);

    const outline = new OutlinePass(size, scene, camera);
    outline.enabled = false;
    outline.edgeStrength = 3.2;
    outline.edgeGlow = 0;
    outline.edgeThickness = 1.25;
    outline.pulsePeriod = 0;
    outline.visibleEdgeColor.set("#ffd36a");
    outline.hiddenEdgeColor.set("#80602d");
    composer.addPass(outline);

    const bloom = new UnrealBloomPass(size, 0.28, 0.38, 0.88);
    bloom.strength = 0.28;
    bloom.radius = 0.32;
    bloom.threshold = 0.82;
    composer.addPass(bloom);

    const depthOfField = new BokehPass(scene, camera, {
        focus: 55,
        aperture: 0.000012,
        maxblur: 0.003,
        width: size.x,
        height: size.y
    });
    // Available as a cinematic option; disabled by default for gameplay clarity/performance.
    depthOfField.enabled = false;
    composer.addPass(depthOfField);

    const outlineMaterial = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        side: THREE.DoubleSide,
        depthWrite: false,
        colorWrite: false
    });
    const outlineProxy = new THREE.Mesh(new THREE.SphereGeometry(0.3, 8, 6), outlineMaterial);
    outlineProxy.visible = false;
    outlineProxy.frustumCulled = false;
    scene.add(outlineProxy);

    let lastWidth = size.x;
    let lastHeight = size.y;

    return {
        render(delta) {
            composer.render(delta);
        },
        resize(width, height) {
            if (!width || !height) return;
            lastWidth = width;
            lastHeight = height;
            composer.setSize(width, height);
            ambientOcclusion.setSize(width, height);
            outline.setSize(width, height);
        },
        setSelectedMinion(geometry, position, scale, rotation) {
            if (!geometry) {
                outlineProxy.visible = false;
                outline.selectedObjects = [];
                outline.enabled = false;
                return;
            }
            if (outlineProxy.geometry !== geometry) outlineProxy.geometry = geometry;
            outlineProxy.position.copy(position);
            outlineProxy.scale.copy(scale);
            outlineProxy.rotation.copy(rotation);
            outlineProxy.visible = true;
            outline.selectedObjects = [outlineProxy];
            outline.enabled = true;
        },
        clearSelection() {
            outlineProxy.visible = false;
            outline.selectedObjects = [];
            outline.enabled = false;
        },
        setCrowdLoad(count) {
            // Keep screen-space AO for smaller groups; skip its full-screen cost in massive swarms.
            ambientOcclusion.enabled = Number(count) <= 2500;
        },
        setDepthOfField(enabled) {
            depthOfField.enabled = Boolean(enabled);
        },
        getSize() {
            return { width: lastWidth, height: lastHeight };
        }
    };
}
