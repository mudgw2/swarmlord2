// Shared glTF nature models prepared for per-chunk InstancedMesh batches.
const NATURE_MODEL_FILES = [
    "CommonTree_1.gltf",
    "DeadTree_1.gltf",
    "TwistedTree_1.gltf",
    "Rock_Medium_1.gltf",
    "Rock_Medium_2.gltf",
    "Rock_Medium_3.gltf"
];

export async function loadNatureModels(loader) {
    if (!loader || typeof loader.loadAsync !== "function") {
        throw new TypeError("A Three.js GLTFLoader instance is required.");
    }

    const baseUrl = new URL("../public/assets/models/nature/", import.meta.url);
    const loaded = await Promise.all(NATURE_MODEL_FILES.map(async file => {
        const url = new URL(file, baseUrl);
        const asset = await loader.loadAsync(url.href);
        if (!asset.scene) throw new Error("Nature model has no scene: " + file);

        const root = asset.scene;
        root.updateMatrixWorld(true);
        const modelBounds = new (await import("three")).Box3().setFromObject(root);
        const modelCenter = modelBounds.getCenter(new (await import("three")).Vector3());
        const parts = [];

        root.traverse(node => {
            if (!node.isMesh || !node.geometry || !node.material) return;

            const geometry = node.geometry.clone();
            geometry.applyMatrix4(node.matrixWorld);
            geometry.translate(-modelCenter.x, 0, -modelCenter.z);
            geometry.computeBoundingBox();
            geometry.computeBoundingSphere();

            parts.push({
                geometry,
                material: node.material
            });
        });

        if (!parts.length) throw new Error("Nature model contains no renderable meshes: " + file);
        return [file.replace(".gltf", ""), parts];
    }));

    return new Map(loaded);
}
