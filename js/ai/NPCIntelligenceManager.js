const ENDPOINT = new URL("../../api/npc-intelligence.php", import.meta.url);
const REQUEST_INTERVAL_MS = 30000;
const REQUEST_TIMEOUT_MS = 7000;
const lastRequests = new WeakMap();
const pending = new WeakSet();
let pilotAnimal = null;

export function requestWolfIntelligence(animal, context) {
    if (!animal || animal.species !== "wolf" || animal.aiPersonality !== "hostile") return;
    if (pending.has(animal)) return;
    const now = Date.now();
    if (now - (lastRequests.get(animal) || 0) < REQUEST_INTERVAL_MS) return;
    if (context.distance > 26 || context.distance < 2.8) return;
    if (pilotAnimal && pilotAnimal !== animal) return;
    pilotAnimal = animal;

    lastRequests.set(animal, now);
    pending.add(animal);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    fetch(ENDPOINT, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
            species: "wolf",
            personality: "hostile",
            currentState: String(animal.aiState || "wander"),
            distance: Math.round(context.distance * 10) / 10,
            healthRatio: Math.max(0, Math.min(1, animal.health / Math.max(1, animal.maxHealth))),
            playerApproaching: Boolean(context.playerApproaching),
            playerArmed: Boolean(context.playerArmed)
        })
    }).then(async response => {
        if (!response.ok) throw new Error("NPC intelligence HTTP " + response.status);
        const payload = await response.json();
        const decision = payload?.decision;
        if (!decision || !["wander", "investigate", "pursue", "attack", "flee"].includes(decision.behavior)) {
            throw new Error("NPC intelligence returned an invalid decision.");
        }
        const aggression = Number(decision.aggression);
        if (!Number.isFinite(aggression) || aggression < 0 || aggression > 1) {
            throw new Error("NPC intelligence returned invalid aggression.");
        }
        animal.llmDecision = {
            behavior: decision.behavior,
            aggression,
            expiresAt: Date.now() + 12000
        };
    }).catch(error => {
        if (error.name !== "AbortError") console.debug("Wolf intelligence fallback:", error.message);
    }).finally(() => {
        clearTimeout(timeout);
        pending.delete(animal);
    });
}
