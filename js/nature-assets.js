import * as THREE from "three";

const NATURE_MODEL_FILES = [
    "CommonTree_1.gltf", "DeadTree_1.gltf", "TwistedTree_1.gltf",
    "Rock_Medium_1.gltf", "Rock_Medium_2.gltf", "Rock_Medium_3.gltf"
];

function extractParts(root) {
    root.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(root);
    const center = bounds.getCenter(new THREE.Vector3());
    const parts = [];
    root.traverse(node => {
        if (!node.isMesh || !node.geometry || !node.material) return;
        const geometry = node.geometry.clone();
        geometry.applyMatrix4(node.matrixWorld);
        geometry.translate(-center.x, 0, -center.z);
        geometry.computeBoundingBox();
        geometry.computeBoundingSphere();
        parts.push({ geometry, material: node.material });
    });
    if (!parts.length) throw new Error("Nature model contains no renderable meshes.");
    return parts;
}

export async function loadNatureModels(loader) {
    if (!loader || typeof loader.loadAsync !== "function") {
        throw new TypeError("A Three.js GLTFLoader instance is required.");
    }
    const baseUrl = new URL("../public/assets/models/nature/", import.meta.url);
    const loaded = await Promise.all(NATURE_MODEL_FILES.map(async file => {
        const id = file.replace(".gltf", "");
        const asset = await loader.loadAsync(new URL(file, baseUrl).href);
        if (!asset.scene) throw new Error("Nature model has no scene: " + file);
        const entries = [[id, extractParts(asset.scene)]];
        for (const lod of [1, 2]) {
            const lodUrl = new URL("lod/" + id + "_lod" + lod + ".glb", baseUrl);
            try {
                const reduced = await loader.loadAsync(lodUrl.href);
                if (reduced.scene) entries.push([id + ":lod" + lod, extractParts(reduced.scene)]);
            } catch (error) {
                console.warn("Nature LOD unavailable; retaining original geometry:", lodUrl.href, error);
            }
        }
        return entries;
    }));
    return new Map(loaded.flat());
}
