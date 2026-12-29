import * as THREE from "../assets/vendor/three/0.170.0/build/three.module.js";
import { EffectComposer } from "../vendor/node_modules/three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "../vendor/node_modules/three/examples/jsm/postprocessing/RenderPass.js";
import { SSAOPass } from "../vendor/node_modules/three/examples/jsm/postprocessing/SSAOPass.js";
import { UnrealBloomPass } from "../vendor/node_modules/three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutlinePass } from "../vendor/node_modules/three/examples/jsm/postprocessing/OutlinePass.js";
import { BokehPass } from "../vendor/node_modules/three/examples/jsm/postprocessing/BokehPass.js";

export function createRenderPipeline(renderer, scene, camera) {
    const size = new THREE.Vector2(
        Math.max(1, renderer.domElement.clientWidth),
        Math.max(1, renderer.domElement.clientHeight)
    );
    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));

    const ambientOcclusion = new SSAOPass(scene, camera, size.x, size.y);
    ambientOcclusion.kernelRadius = 4;
    ambientOcclusion.minDistance = 0.01;
    ambientOcclusion.maxDistance = 0.035;
    // SSAO can create broad, false dark bands with this large-far-plane
    // orthographic camera. Keep the pass available, but disabled until the
    // camera-space depth range is tuned for this world.
    ambientOcclusion.enabled = false;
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
        aperture: 5.0,
        maxblur: 0.01,
        width: size.x,
        height: size.y
    });
    // Keep the fullscreen composite from applying a second tone-mapping pass.
    depthOfField.materialBokeh.toneMapped = false;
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
        setCrowdLoad() {
            // SSAO produces broad false dark bands with this large-far-plane
            // orthographic camera. Keep it disabled until its depth range is tuned.
            ambientOcclusion.enabled = false;
        },
        setDepthOfField(enabled) {
            depthOfField.enabled = Boolean(enabled);
        },
        setDepthOfFieldFocus(distance) {
            // BokehPass focus is measured along the camera view depth.
            depthOfField.uniforms.focus.value = Math.max(0.1, Number(distance) || 0.1);
        },
        getSize() {
            return { width: lastWidth, height: lastHeight };
        }
    };
}
