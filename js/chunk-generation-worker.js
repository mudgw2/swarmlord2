// CPU-only deterministic terrain sampling. This worker never touches Three.js or the DOM.
function hash(x, z, seed) {
    let h = Math.imul(x | 0, 374761393);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= Math.imul(z | 0, 668265263);
    h ^= seed;
    h = Math.imul(h ^ (h >>> 16), 2246822519);
    h ^= h >>> 13;
    return (h >>> 0) / 4294967295;
}
function smooth(t) { return t * t * (3 - 2 * t); }
function clamp01(v) { return Math.max(0, Math.min(1, v)); }
function smoothstep(a, b, x) { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); }
function noise(x, z, scale, seed) {
    const gx = x / scale, gz = z / scale;
    const x0 = Math.floor(gx), z0 = Math.floor(gz);
    const tx = smooth(gx - x0), tz = smooth(gz - z0);
    const a = hash(x0, z0, seed), b = hash(x0 + 1, z0, seed);
    const c = hash(x0, z0 + 1, seed), d = hash(x0 + 1, z0 + 1, seed);
    const top = a + (b - a) * tx, bottom = c + (d - c) * tx;
    return top + (bottom - top) * tz;
}
function riverCenterX(z, seed) {
    const broad = (noise(9300, z + 1700, 520, seed) - noise(9300, 1700, 520, seed)) * 105;
    const meander = (noise(-6400, z - 2300, 210, seed) - noise(-6400, -2300, 210, seed)) * 65;
    return 24 + broad + meander + Math.sin(z / 118) * 24 + Math.sin(z / 267 + 1.1) * 51 + Math.sin(z / 590 - 0.7) * 78;
}
function baseHeight(x, z, seed) {
    // Keep this formula in lockstep with baseTerrainHeight() in main.js.
    const continental = (noise(x + 1800, z - 1200, 980, seed) - 0.5) * 2;
    const regional = (noise(x - 900, z + 2400, 470, seed) - 0.5) * 2;
    const rolling = (noise(x + 1350, z - 760, 205, seed) - 0.5) * 2;

    const warpX = (noise(x + 3100, z - 2700, 620, seed) - 0.5) * 210;
    const warpZ = (noise(x - 2900, z + 3300, 620, seed) - 0.5) * 210;
    const mountainRegion = smoothstep(0.48, 0.76,
        noise(x + 700, z - 1900, 1050, seed));
    const ridgeField = noise(x + warpX - 850, z + warpZ + 620, 285, seed);
    const ridgeShape = 1 - Math.abs(ridgeField * 2 - 1);
    const sharpRidges = Math.pow(Math.max(0, ridgeShape), 1.65);
    const mountainRelief = mountainRegion * (sharpRidges * 76 - 10);

    const secondaryRidgeField = noise(x + warpX * 0.42 + 1700, z + warpZ * 0.42 - 2300, 118, seed);
    const secondaryRidges = 1 - Math.abs(secondaryRidgeField * 2 - 1);
    const ridgeSpurs = mountainRegion * Math.pow(Math.max(0, secondaryRidges), 1.35) * 13;
    const foothills = (noise(x - 500, z + 400, 92, seed) - 0.5) * 2;
    const brokenSlope = (noise(x + 730, z - 1900, 57, seed) - 0.5) * 2;
    const surfaceDetail = (noise(x + 2200, z - 1100, 22, seed) - 0.5) * 2;
    const erosion = (noise(x - 4100, z + 3700, 38, seed) - 0.5) * 2;

    return continental * 31
        + regional * 20
        + rolling * 12
        + mountainRelief
        + ridgeSpurs
        + foothills * 5.5
        + brokenSlope * 3.2
        + surfaceDetail * 2.2
        + erosion * 1.6;
}
function terrainHeight(x, z, seed, waterLevel) {
    const natural = baseHeight(x, z, seed);
    const pondDistance = Math.hypot(x, z - 45);
    let height = natural;
    if (pondDistance <= 8.8) {
        const radial = pondDistance / 8.8;
        height = waterLevel - 3.6 * (1 - radial * radial);
    } else if (pondDistance < 16) {
        const t = smoothstep(8.8, 16, pondDistance);
        height = waterLevel + (natural - waterLevel) * t;
    }
    if (pondDistance > 19) {
        const distance = Math.abs(x - riverCenterX(z, seed));
        height -= (1 - smoothstep(0, 8, distance)) * 2.8;
        height -= (1 - smoothstep(8, 27, distance)) * 0.38;
    }
    return height;
}
function srgbToLinear(value) {
    return value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
}
function biomeColor(x, z, seed, elevation) {
    const temperature = noise(x + 1700, z - 900, 460, seed) * 0.72 +
        noise(x - 2300, z + 1400, 190, seed) * 0.28;
    const backgroundMoisture = noise(x - 1200, z + 2100, 390, seed) * 0.74 +
        noise(x + 2800, z - 1600, 165, seed) * 0.26;
    const riverMoisture = Math.exp(-Math.abs(x - riverCenterX(z, seed)) / 22) * 0.22;
    const moisture = Math.min(1, backgroundMoisture + riverMoisture);
    let rgb;
    if (elevation > 18 && temperature < 0.68) rgb = [0x77 / 255, 0x77 / 255, 0x6c / 255];
    else if (moisture > 0.79 && elevation < 8) rgb = [0x52 / 255, 0x6b / 255, 0x57 / 255];
    else if (moisture > 0.57 && temperature > 0.34) rgb = [0x40 / 255, 0x5d / 255, 0x3b / 255];
    else if (moisture < 0.32) rgb = [0x91 / 255, 0xa6 / 255, 0x5d / 255];
    else rgb = [0x68 / 255, 0x7c / 255, 0x4c / 255];
    const variation = (noise(x + 4000, z - 3000, 24, seed) - 0.5) * 0.075;
    const factor = 1 + variation;
    return [srgbToLinear(rgb[0]) * factor, srgbToLinear(rgb[1]) * factor, srgbToLinear(rgb[2]) * factor];
}
self.onmessage = ({ data }) => {
    const { id, cx, cz, size, divisions, seed } = data;
    try {
        const count = (divisions + 1) * (divisions + 1);
        const heights = new Float32Array(count);
        const colors = new Float32Array(count * 3);
        const step = size / divisions;
        const waterLevel = baseHeight(0, 45, seed) - 0.6;
        let index = 0;
        for (let row = 0; row <= divisions; row++) {
            const localZ = -size / 2 + row * step;
            const worldZ = cz * size + localZ;
            for (let col = 0; col <= divisions; col++) {
                const localX = -size / 2 + col * step;
                const worldX = cx * size + localX;
                const height = terrainHeight(worldX, worldZ, seed, waterLevel);
                heights[index] = height;
                const rgb = biomeColor(worldX, worldZ, seed, height);
                colors[index * 3] = rgb[0];
                colors[index * 3 + 1] = rgb[1];
                colors[index * 3 + 2] = rgb[2];
                index++;
            }
        }
        self.postMessage({ id, heights, colors }, [heights.buffer, colors.buffer]);
    } catch (error) {
        self.postMessage({ id, error: error?.message || String(error) });
    }
};
