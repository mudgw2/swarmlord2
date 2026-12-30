import * as THREE from "three";

const NATURE_MODEL_FILES = [
    "CommonTree_1.gltf", "DeadTree_1.gltf", "TwistedTree_1.gltf",
    "Rock_Medium_1.gltf", "Rock_Medium_2.gltf", "Rock_Medium_3.gltf"
];

const TREE_MODEL_IDS = new Set([
    "CommonTree_1",
    "DeadTree_1",
    "TwistedTree_1"
]);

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

        const baseParts = extractParts(asset.scene);
        const entries = [[id, baseParts]];

        // LODs are generated only for trees. Rocks retain their original models
        // and must not generate predictable 404 requests.
        if (TREE_MODEL_IDS.has(id)) {
            for (const lod of [1, 2]) {
                const lodUrl = new URL("lod/" + id + "_lod" + lod + ".glb", baseUrl);
                const reduced = await loader.loadAsync(lodUrl.href);
                if (!reduced.scene) {
                    throw new Error("Nature LOD has no scene: " + lodUrl.href);
                }
                const lodParts = extractParts(reduced.scene);
                if (lodParts.length !== baseParts.length) {
                    console.warn("Nature LOD mesh-part count differs from its source.", {
                        model: id,
                        lod,
                        sourceParts: baseParts.length,
                        lodParts: lodParts.length
                    });
                }
                entries.push([id + ":lod" + lod, lodParts]);
                console.info("Nature LOD loaded.", {
                    model: id,
                    lod,
                    meshParts: lodParts.length
                });
            }
        }

        return entries;
    }));

    const models = new Map(loaded.flat());
    console.info("Nature asset loading complete.", {
        baseModels: NATURE_MODEL_FILES.length,
        treeLodModels: models.size - NATURE_MODEL_FILES.length,
        totalModels: models.size
    });
    return models;
}
