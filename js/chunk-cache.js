// Lightweight, seed-scoped in-memory cache for deterministic chunk generation.
// Avoids IndexedDB serialization and runtime movement probes during gameplay.
const MAX_MEMORY_CHUNKS = 32;
const MAX_SAMPLES_PER_CHUNK = 12000;

export async function createChunkDataCache({ seed, chunkSize, subdivisions, generatorVersion }) {
    const scope = [generatorVersion, seed, chunkSize, subdivisions].join(":");
    const memory = new Map();
    let activeChunk = null;
    let activeSamples = null;
    let cacheHits = 0;
    let cacheMisses = 0;

    function touch(chunk, samples) {
        memory.delete(chunk);
        memory.set(chunk, samples);
        while (memory.size > MAX_MEMORY_CHUNKS) memory.delete(memory.keys().next().value);
    }

    function sampleValue(kind, x, z, calculate) {
        // Cache only while a procedural chunk is being built. Minion movement
        // probes stay exact and bypass this map entirely.
        if (!activeSamples) return calculate();
        const key = kind + "|" + x.toPrecision(10) + "," + z.toPrecision(10);
        if (activeSamples.has(key)) {
            cacheHits++;
            return activeSamples.get(key);
        }
        cacheMisses++;
        const value = calculate();
        if (activeSamples.size < MAX_SAMPLES_PER_CHUNK) activeSamples.set(key, value);
        return value;
    }

    return {
        scope,
        beginChunk(cx, cz) {
            activeChunk = cx + "," + cz;
            activeSamples = memory.get(activeChunk) || new Map();
            touch(activeChunk, activeSamples);
        },
        endChunk() {
            activeChunk = null;
            activeSamples = null;
        },
        sampleValue,
        sampleHeight(x, z, calculate) {
            return calculate(x, z);
        },
        getStats() {
            return { seed, cachedChunks: memory.size, cacheHits, cacheMisses, persistent: false };
        }
    };
}
