// Seed-scoped persistent cache for deterministic world sampling.
// This first cache layer stores exact terrain-height samples, not Three.js
// objects or GPU resources. Rendering resources are still rebuilt and disposed.
const DATABASE_NAME = "swarmlord2-world-cache";
const DATABASE_VERSION = 1;
const STORE_NAME = "chunk-samples";
const MAX_MEMORY_CHUNKS = 32;
const MAX_SAMPLES_PER_CHUNK = 16000;
const MAX_PERSISTED_CHUNKS = 96;

function openDatabase() {
    if (!globalThis.indexedDB) return Promise.resolve(null);
    return new Promise(resolve => {
        let request;
        try {
            request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
        } catch {
            resolve(null);
            return;
        }
        request.onupgradeneeded = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                db.createObjectStore(STORE_NAME, { keyPath: "id" });
            }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(null);
        request.onblocked = () => resolve(null);
    });
}

function readAll(db, scope) {
    return new Promise(resolve => {
        if (!db) return resolve([]);
        try {
            const range = IDBKeyRange.bound(scope + "|", scope + "|\uffff");
            const request = db.transaction(STORE_NAME, "readonly")
                .objectStore(STORE_NAME).getAll(range);
            request.onsuccess = () => resolve(request.result || []);
            request.onerror = () => resolve([]);
        } catch {
            resolve([]);
        }
    });
}

function writeRecord(db, record) {
    return new Promise(resolve => {
        if (!db) return resolve(false);
        try {
            const transaction = db.transaction(STORE_NAME, "readwrite");
            transaction.objectStore(STORE_NAME).put(record);
            transaction.oncomplete = () => resolve(true);
            transaction.onerror = () => resolve(false);
            transaction.onabort = () => resolve(false);
        } catch {
            resolve(false);
        }
    });
}

function trimRecords(db, scope) {
    if (!db) return;
    try {
        const transaction = db.transaction(STORE_NAME, "readwrite");
        const store = transaction.objectStore(STORE_NAME);
        const range = IDBKeyRange.bound(scope + "|", scope + "|\uffff");
        const request = store.getAll(range);
        request.onsuccess = () => {
            const scoped = request.result
                .filter(record => record.scope === scope)
                .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
            for (const record of scoped.slice(MAX_PERSISTED_CHUNKS)) {
                store.delete(record.id);
            }
        };
    } catch {
        // The cache is an optimization; storage failures never block gameplay.
    }
}

export async function createChunkDataCache({
    seed,
    chunkSize,
    subdivisions,
    generatorVersion
}) {
    const scope = [generatorVersion, seed, chunkSize, subdivisions].join(":");
    const db = await openDatabase();
    const memory = new Map();
    const records = await readAll(db, scope);
    const matching = records
        .filter(record => record.scope === scope)
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
        .slice(0, MAX_MEMORY_CHUNKS);

    for (const record of matching) {
        memory.set(record.chunk, new Map(record.samples || []));
    }

    let activeChunk = null;
    let activeSamples = null;
    let cacheHits = 0;
    let cacheMisses = 0;
    let persistCount = 0;

    function touch(chunk, samples) {
        memory.delete(chunk);
        memory.set(chunk, samples);
        while (memory.size > MAX_MEMORY_CHUNKS) {
            memory.delete(memory.keys().next().value);
        }
    }

    return {
        beginChunk(cx, cz) {
            activeChunk = cx + "," + cz;
            activeSamples = memory.get(activeChunk) || new Map();
            touch(activeChunk, activeSamples);
        },

        endChunk() {
            if (!activeChunk || !activeSamples) return;
            const chunk = activeChunk;
            const samples = activeSamples;
            activeChunk = null;
            activeSamples = null;

            // Persist asynchronously so IndexedDB writes never stall chunk creation.
            const record = {
                id: scope + "|" + chunk,
                scope,
                chunk,
                samples: Array.from(samples.entries()),
                updatedAt: Date.now()
            };
            writeRecord(db, record).then(saved => {
                if (saved && ++persistCount % 8 === 0) trimRecords(db, scope);
            });
        },

        sampleValue(kind, x, z, calculate) {
            let samples = activeSamples;
            if (!samples) {
                const cx = Math.round(x / chunkSize);
                const cz = Math.round(z / chunkSize);
                const chunk = cx + "," + cz;
                samples = memory.get(chunk) || new Map();
                touch(chunk, samples);
            }
            const key = kind + "|" + x.toPrecision(12) + "," + z.toPrecision(12);
            if (samples.has(key)) {
                cacheHits++;
                return samples.get(key);
            }
            cacheMisses++;
            const value = calculate();
            if (samples.size < MAX_SAMPLES_PER_CHUNK) samples.set(key, value);
            return value;
        },

        sampleHeight(x, z, calculate) {
            // Minions move continuously; snapping only their terrain probes to
            // a 1.5m grid lets nearby units share height calculations.
            const sampleX = Math.round(x / 1.5) * 1.5;
            const sampleZ = Math.round(z / 1.5) * 1.5;
            return this.sampleValue("height", sampleX, sampleZ, () => calculate(sampleX, sampleZ));
        },

        getStats() {
            return {
                seed,
                cachedChunks: memory.size,
                cacheHits,
                cacheMisses,
                persistent: Boolean(db)
            };
        }
    };
}
