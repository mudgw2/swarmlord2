// Persistent, seed-isolated chunk snapshot store.
// idb handles IndexedDB transactions; a bounded browser-native LRU holds decoded snapshots in RAM.
import { openDB } from "idb";

const DATABASE_NAME = "swarmlord2-world-cache";
const DATABASE_VERSION = 2;
const STORE_NAME = "chunks";
const MEMORY_CHUNK_LIMIT = 12;
const MAX_MEMORY_BYTES = 96 * 1024 * 1024;

export async function createChunkDataCache({
    seed,
    chunkSize,
    subdivisions,
    generatorVersion
}) {
    const scope = [generatorVersion, seed, chunkSize, subdivisions].join(":");
    let db = null;
    let persistentAvailable = false;
    let reads = 0;
    let writes = 0;
    let hits = 0;
    let misses = 0;
    let errors = 0;

    // Browser-native bounded LRU. The lru-cache package's Node entry
    // imports node:diagnostics_channel, which browsers cannot resolve.
    const memory = new Map();
    let memoryBytes = 0;

    function estimateBytes(value) {
        const seen = new Set();
        function measure(item) {
            if (item == null || typeof item !== "object" || seen.has(item)) return 0;
            seen.add(item);
            if (ArrayBuffer.isView(item)) return item.byteLength;
            if (item instanceof ArrayBuffer) return item.byteLength;
            let total = 0;
            for (const child of Object.values(item)) total += measure(child);
            return total;
        }
        return measure(value);
    }

    function memoryGet(key) {
        const entry = memory.get(key);
        if (!entry) return null;
        memory.delete(key);
        memory.set(key, entry);
        return entry.value;
    }

    function memoryDelete(key) {
        const entry = memory.get(key);
        if (!entry) return;
        memoryBytes -= entry.bytes;
        memory.delete(key);
    }

    function memorySet(key, value) {
        memoryDelete(key);
        const bytes = estimateBytes(value);
        if (bytes > MAX_MEMORY_BYTES) return;
        memory.set(key, { value, bytes });
        memoryBytes += bytes;
        while (memory.size > MEMORY_CHUNK_LIMIT || memoryBytes > MAX_MEMORY_BYTES) {
            const oldestKey = memory.keys().next().value;
            if (oldestKey === undefined) break;
            memoryDelete(oldestKey);
        }
    }

    try {
        if (typeof indexedDB !== "undefined") {
            db = await openDB(DATABASE_NAME, DATABASE_VERSION, {
                upgrade(database, _oldVersion, _newVersion, transaction) {
                    // Version 1 databases may exist without the expected store.
                    // Reconcile the store and indexes during the version upgrade.
                    const store = database.objectStoreNames.contains(STORE_NAME)
                        ? transaction.objectStore(STORE_NAME)
                        : database.createObjectStore(STORE_NAME, { keyPath: "key" });

                    if (!store.indexNames.contains("scope")) {
                        store.createIndex("scope", "scope");
                    }
                    if (!store.indexNames.contains("savedAt")) {
                        store.createIndex("savedAt", "savedAt");
                    }
                },
                blocked() {
                    console.warn("SwarmLord II world cache upgrade is blocked. Close other SwarmLord II tabs and reload.");
                },
                blocking() {
                    // Do not hold an obsolete connection open during future upgrades.
                    db?.close();
                    db = null;
                }
            });
            persistentAvailable = true;
        }
    } catch (error) {
        errors++;
        console.warn("Persistent world cache unavailable; using bounded memory cache.", error);
    }

    function keyFor(cx, cz) {
        return scope + "|" + cx + "," + cz;
    }

    async function getChunk(cx, cz) {
        const key = keyFor(cx, cz);
        const inMemory = memoryGet(key);
        if (inMemory) {
            hits++;
            return inMemory;
        }

        if (!db) {
            misses++;
            return null;
        }

        reads++;
        try {
            const record = await db.get(STORE_NAME, key);
            if (!record || record.scope !== scope || record.generatorVersion !== generatorVersion) {
                misses++;
                return null;
            }
            const snapshot = record.snapshot;
            if (!snapshot || snapshot.schema !== 1 || !snapshot.payload) {
                misses++;
                return null;
            }
            memorySet(key, snapshot.payload);
            hits++;
            return snapshot.payload;
        } catch (error) {
            errors++;
            misses++;
            console.warn("Could not read cached world chunk " + key, error);
            return null;
        }
    }

    async function setChunk(cx, cz, payload) {
        if (!payload || !(payload instanceof ArrayBuffer || ArrayBuffer.isView(payload) || typeof payload === "object")) {
            throw new TypeError("Chunk cache payload must be serializable data.");
        }

        const key = keyFor(cx, cz);
        const byteLength = payload.byteLength ||
            (ArrayBuffer.isView(payload) ? payload.byteLength : 0);
        if (byteLength > MAX_MEMORY_BYTES) {
            // Large snapshots remain persistent but are not retained in RAM.
            memory.delete(key);
        } else {
            memorySet(key, payload);
        }

        if (!db) return false;

        try {
            // IndexedDB structured-clones the snapshot. The write is deliberately
            // fire-and-forget from the render loop; callers may await it off-frame.
            await db.put(STORE_NAME, {
                key,
                scope,
                generatorVersion,
                savedAt: Date.now(),
                snapshot: { schema: 1, payload }
            });
            writes++;
            return true;
        } catch (error) {
            errors++;
            console.warn("Could not persist world chunk " + key, error);
            return false;
        }
    }

    async function deleteChunk(cx, cz) {
        const key = keyFor(cx, cz);
        memory.delete(key);
        if (!db) return;
        try {
            await db.delete(STORE_NAME, key);
        } catch (error) {
            errors++;
            console.warn("Could not delete cached world chunk " + key, error);
        }
    }

    function getStats() {
        return {
            seed,
            scope,
            memoryChunks: memory.size,
            memoryBytes,
            reads,
            writes,
            hits,
            misses,
            errors,
            persistent: persistentAvailable
        };
    }

    // Compatibility with the current synchronous terrain sampler. The old
    // sample cache is intentionally disabled: only complete chunk snapshots
    // should enter the persistent cache. Chunk-builder integration is handled
    // separately so IndexedDB is never awaited from a render callback.
    function beginChunk() {}
    function endChunk() {}
    function sampleValue(_kind, _x, _z, calculate) {
        return calculate();
    }
    function sampleHeight(x, z, calculate) {
        return calculate(x, z);
    }

    return {
        scope,
        beginChunk,
        endChunk,
        sampleValue,
        sampleHeight,
        getChunk,
        setChunk,
        deleteChunk,
        getStats,
        close() {
            db?.close();
            db = null;
        }
    };
}
