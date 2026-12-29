import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const geometryCache = new Map();
const COAT = [1, 1, 1];
const ACCENT = [0.72, 0.52, 0.28];

function addPart(parts, geometry, {
    position = [0, 0, 0],
    rotation = [0, 0, 0],
    scale = [1, 1, 1],
    accent = false
} = {}) {
    geometry.applyMatrix4(new THREE.Matrix4().compose(
        new THREE.Vector3(...position),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)),
        new THREE.Vector3(...scale)
    ));
    const color = accent ? ACCENT : COAT;
    const colors = new Float32Array(geometry.getAttribute("position").count * 3);
    for (let i = 0; i < colors.length; i += 3) {
        colors[i] = color[0];
        colors[i + 1] = color[1];
        colors[i + 2] = color[2];
    }
    geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    const mergedGeometry = geometry.index ? geometry.toNonIndexed() : geometry;
    parts.push(mergedGeometry);
    if (mergedGeometry !== geometry) geometry.dispose();
}

function addLeg(parts, side, z, spread, length, radius, tilt = 0.48) {
    addPart(parts, new THREE.CylinderGeometry(radius * 0.72, radius, length, 5), {
        position: [side * spread, 0.105, z],
        rotation: [0.18, 0, -side * tilt],
        accent: true
    });
}

function addPairOfCones(parts, x, y, z, length, radius, flare = 0.3, accent = true) {
    for (const side of [-1, 1]) {
        addPart(parts, new THREE.ConeGeometry(radius, length, 5), {
            position: [side * x, y, z],
            rotation: [Math.PI * 0.36, 0, -side * flare],
            accent
        });
    }
}

function buildInsect() {
    const parts = [];
    // Three distinct armored body sections, facing +Z.
    addPart(parts, new THREE.OctahedronGeometry(0.155, 0), {
        position: [0, 0.225, 0.015], scale: [1.08, 0.88, 1.12]
    });
    addPart(parts, new THREE.OctahedronGeometry(0.19, 0), {
        position: [0, 0.205, -0.225], scale: [1.18, 0.92, 1.38]
    });
    addPart(parts, new THREE.OctahedronGeometry(0.105, 0), {
        position: [0, 0.235, 0.205], scale: [1, 0.92, 1.12], accent: true
    });
    // Six separated legs: three pairs along the thorax and abdomen.
    for (const z of [0.105, -0.035, -0.18]) {
        for (const side of [-1, 1]) addLeg(parts, side, z, 0.145, 0.205, 0.019, 0.56);
    }
    // Front mandibles and antennae give the silhouette a recognizable insect head.
    addPairOfCones(parts, 0.052, 0.205, 0.305, 0.105, 0.018, 0.48);
    for (const side of [-1, 1]) {
        addPart(parts, new THREE.CylinderGeometry(0.008, 0.012, 0.145, 4), {
            position: [side * 0.045, 0.34, 0.245],
            rotation: [0.35, 0, side * 0.32],
            accent: true
        });
    }
    return parts;
}

function buildRat() {
    const parts = [];
    addPart(parts, new THREE.OctahedronGeometry(0.18, 0), {
        position: [0, 0.19, -0.015], scale: [1.08, 0.88, 1.48]
    });
    addPart(parts, new THREE.SphereGeometry(0.09, 6, 5), {
        position: [0, 0.225, 0.205], scale: [0.92, 0.9, 1.18], accent: true
    });
    addPairOfCones(parts, 0.065, 0.3, 0.17, 0.12, 0.027, 0.2, false);
    for (const z of [0.12, -0.13]) {
        for (const side of [-1, 1]) addLeg(parts, side, z, 0.12, 0.15, 0.022, 0.34);
    }
    addPart(parts, new THREE.CylinderGeometry(0.012, 0.022, 0.38, 5), {
        position: [0, 0.18, -0.36], rotation: [Math.PI * 0.38, 0, 0], accent: true
    });
    return parts;
}

function buildCrow() {
    const parts = [];
    addPart(parts, new THREE.OctahedronGeometry(0.165, 0), {
        position: [0, 0.22, -0.035], scale: [0.95, 0.9, 1.4]
    });
    addPart(parts, new THREE.OctahedronGeometry(0.095, 0), {
        position: [0, 0.31, 0.17], scale: [0.95, 0.95, 1.12], accent: true
    });
    addPart(parts, new THREE.ConeGeometry(0.035, 0.16, 5), {
        position: [0, 0.29, 0.29], rotation: [Math.PI * 0.56, 0, 0], accent: true
    });
    addPart(parts, new THREE.ConeGeometry(0.085, 0.22, 4), {
        position: [0, 0.18, -0.28], rotation: [-Math.PI * 0.44, 0, 0],
        scale: [1.25, 1, 0.35], accent: true
    });
    // Folded wings, one on either side of the body.
    for (const side of [-1, 1]) {
        addPart(parts, new THREE.BoxGeometry(0.22, 0.035, 0.19), {
            position: [side * 0.17, 0.235, -0.035],
            rotation: [0.08, -side * 0.18, -side * 0.12]
        });
        addPart(parts, new THREE.ConeGeometry(0.075, 0.2, 4), {
            position: [side * 0.28, 0.225, -0.12],
            rotation: [0, -side * (Math.PI * 0.5 + 0.2), -side * 0.12],
            scale: [1.2, 1, 0.32]
        });
        addLeg(parts, side, 0.025, 0.07, 0.13, 0.014, 0.12);
    }
    return parts;
}

function buildSpider() {
    const parts = [];
    addPart(parts, new THREE.SphereGeometry(0.145, 7, 5), { position:[0,0.19,0.015], scale:[1.25,0.72,1.45] });
    addPart(parts, new THREE.SphereGeometry(0.105, 7, 5), { position:[0,0.205,0.245], scale:[1,0.9,1.08], accent:true });
    for (const side of [-1,1]) for (let i=0;i<4;i++) {
        const z = 0.19 - i*0.105;
        const kneeX = side*(0.25 + (i%2)*0.025);
        addPart(parts,new THREE.CylinderGeometry(0.012,0.019,0.23,5),{
            position:[side*0.16,0.17,z],rotation:[0,0,-side*0.82],accent:true
        });
        addPart(parts,new THREE.CylinderGeometry(0.009,0.014,0.22,5),{
            position:[kneeX,0.105,z-0.055],rotation:[0,0,side*0.72],accent:true
        });
    }
    addPairOfCones(parts,0.045,0.145,0.33,0.075,0.016,0.25,true);
    return parts;
}

function buildWolf() {
    const parts = [];
    // Low, four-legged quadruped with a raised shoulder line and tapered muzzle.
    addPart(parts,new THREE.OctahedronGeometry(0.18,1),{position:[0,0.245,-0.035],scale:[0.88,0.88,1.55]});
    addPart(parts,new THREE.SphereGeometry(0.115,7,5),{position:[0,0.28,0.19],scale:[1,0.95,1.05],accent:true});
    addPart(parts,new THREE.ConeGeometry(0.065,0.19,5),{position:[0,0.245,0.32],rotation:[Math.PI*0.52,0,0]});
    for(const side of [-1,1]){
        addPart(parts,new THREE.ConeGeometry(0.035,0.13,5),{position:[side*0.075,0.39,0.19],rotation:[0,0,-side*0.22],accent:true});
        for(const z of [-0.17,0.16]){
            addPart(parts,new THREE.CylinderGeometry(0.025,0.032,0.2,5),{
                position:[side*0.105,0.105,z],rotation:[0,0,-side*0.08]
            });
            addPart(parts,new THREE.SphereGeometry(0.035,5,4),{position:[side*0.105,0.035,z+0.015]});
        }
    }
    addPart(parts,new THREE.ConeGeometry(0.055,0.34,5),{
        position:[0,0.27,-0.36],rotation:[Math.PI*0.34,0,0],scale:[0.75,1,0.8],accent:true
    });
    return parts;
}

function buildSnake() {
    const parts = [];
    const segments = 8;
    for (let i = 0; i < segments; i++) {
        const t = i / (segments - 1);
        const radius = Math.max(0.035, 0.105 - t * 0.065 + Math.sin(t * Math.PI) * 0.025);
        const wave = Math.sin(t * Math.PI * 2.1) * 0.105;
        addPart(parts, new THREE.OctahedronGeometry(radius, 0), {
            position: [wave, 0.105 + Math.cos(t * Math.PI * 1.4) * 0.025, 0.32 - t * 0.66],
            scale: [1.15, 0.86, 1.32],
            accent: i % 3 === 0
        });
    }
    addPart(parts, new THREE.ConeGeometry(0.105, 0.22, 5), {
        position: [0, 0.16, 0.39], rotation: [Math.PI * 0.5, 0, 0]
    });
    addPairOfCones(parts, 0.05, 0.19, 0.43, 0.1, 0.014, 0.2, true);
    return parts;
}


function addStageFeatures(parts, typeId, stageId) {
    const stage = String(stageId || "").toLowerCase();
    const isAdvanced = ["warrior","builder","elite","stalker","raven","hunter","alpha","webber"].includes(stage);
    const isElite = ["elite","stalker","alpha"].includes(stage);
    if (typeId === "bug" || typeId === "vermin") {
        if (["warrior","elite"].includes(stage)) {
            addPairOfCones(parts, 0.105, 0.31, 0.17, 0.19, 0.045, 0.32, true);
            addPart(parts,new THREE.OctahedronGeometry(0.105,0),{position:[0,0.29,-0.19],scale:[1.2,0.48,1.35],accent:true});
        }
        if (stage === "builder") {
            addPart(parts,new THREE.BoxGeometry(0.24,0.055,0.16),{position:[0,0.31,0.02],rotation:[0.18,0,0],accent:true});
            addPairOfCones(parts,0.13,0.22,0.31,0.13,0.035,0.65,false);
        }
        if (stage === "elite") {
            addPart(parts,new THREE.ConeGeometry(0.045,0.32,5),{position:[0,0.22,-0.43],rotation:[Math.PI*0.42,0,0],accent:true});
            addPart(parts,new THREE.OctahedronGeometry(0.13,0),{position:[0,0.30,-0.20],scale:[1.45,0.42,1.6]});
        }
    } else if (typeId === "spider") {
        if (isAdvanced) {
            for (const z of [-0.12,0.02]) addPairOfCones(parts,0.12,0.30,z,0.16,0.035,0.42,true);
        }
        if (isElite) {
            addPairOfCones(parts,0.055,0.12,0.34,0.17,0.025,0.18,true);
            addPart(parts,new THREE.OctahedronGeometry(0.17,0),{position:[0,0.28,-0.015],scale:[1.45,0.42,1.5],accent:true});
        }
    } else if (typeId === "crow") {
        if (stage === "raven") {
            addPart(parts,new THREE.ConeGeometry(0.075,0.24,5),{position:[0,0.40,-0.20],rotation:[-0.55,0,0],accent:true});
            addPairOfCones(parts,0.10,0.24,-0.10,0.17,0.035,0.8,false);
        }
    } else if (typeId === "wolf") {
        if (isAdvanced) {
            for (const z of [-0.18,-0.04,0.10]) addPart(parts,new THREE.ConeGeometry(0.045,0.16,5),{position:[0,0.39,z],rotation:[0.22,0,0],accent:true});
        }
        if (isElite) {
            addPairOfCones(parts,0.09,0.34,0.18,0.20,0.045,0.3,true);
            addPart(parts,new THREE.OctahedronGeometry(0.13,0),{position:[0,0.31,-0.07],scale:[1.35,0.52,1.55],accent:true});
        }
    }
}

const BUILDERS = {
    bug: buildInsect,
    vermin: buildInsect,
    rat: buildRat,
    spider: buildSpider,
    crow: buildCrow,
    wolf: buildWolf,
    snake: buildSnake,
    viper: buildSnake
};

/**
 * Builds one compact, merged creature geometry for GPU instancing.
 * Stage tint is supplied later by InstancedMesh.setColorAt; vertex colors
 * retain a subtle coat/accent distinction without adding another draw call.
 */
export function createProceduralMinionGeometry(typeId = "bug", stageId = "") {
    const key = String(typeId || "bug").toLowerCase() + ":" + String(stageId || "");
    if (geometryCache.has(key)) return geometryCache.get(key);

    const normalizedType = String(typeId || "bug").toLowerCase();
    const builder = BUILDERS[normalizedType] || buildInsect;
    const parts = builder();
    addStageFeatures(parts, normalizedType, stageId);
    const merged = mergeGeometries(parts, false);
    for (const part of parts) part.dispose();
    if (!merged) throw new Error("Unable to build procedural minion geometry: " + key);
    merged.computeVertexNormals();
    merged.computeBoundingSphere();
    geometryCache.set(key, merged);
    return merged;
}
