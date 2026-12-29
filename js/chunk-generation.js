// One dedicated worker handles CPU-heavy terrain and biome sampling.
// Requests are serialized through the worker's message queue; the render loop never waits.
let worker = null;
let nextId = 1;
const pending = new Map();
let unavailable = false;

function getWorker() {
    if (unavailable || typeof Worker === "undefined") return null;
    if (worker) return worker;
    try {
        worker = new Worker(new URL("./chunk-generation-worker.js", import.meta.url), {
            type: "module",
            name: "swarmlord-terrain"
        });
        worker.addEventListener("message", event => {
            const { id, error, heights, colors } = event.data || {};
            const request = pending.get(id);
            if (!request) return;
            pending.delete(id);
            if (error) request.reject(new Error(error));
            else request.resolve({ heights, colors });
        });
        worker.addEventListener("error", event => {
            unavailable = true;
            worker?.terminate();
            worker = null;
            for (const request of pending.values()) request.reject(new Error(event.message || "Terrain worker failed"));
            pending.clear();
        });
        return worker;
    } catch (error) {
        unavailable = true;
        console.warn("Terrain worker unavailable; using main-thread fallback.", error);
        return null;
    }
}

export function generateTerrainChunk({ cx, cz, size, divisions, seed }) {
    const activeWorker = getWorker();
    if (!activeWorker) return Promise.resolve(null);
    const id = nextId++;
    return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        try {
            activeWorker.postMessage({ id, cx, cz, size, divisions, seed });
        } catch (error) {
            pending.delete(id);
            reject(error);
        }
    });
}
