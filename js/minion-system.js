/* =========================================================
   SWARMLORD II — MINION DATA AND ORGANIZATION
   Persistent identity and hierarchy model.
   Rendering and movement remain in main.js.
   ========================================================= */

export const DEFAULT_SWARM = {
    id: "default",
    name: "Default Swarm",
    leadershipTitles: {
        tier1: "Tier 1 Leader",
        tier2: "Tier 2 Leader",
        tier3: "Tier 3 Leader"
    },
    minionTypes: {}
};

export const LEADERSHIP = Object.freeze({
    FOLLOWER: 0,
    TIER_1: 1,
    TIER_2: 2,
    TIER_3: 3
});

const DEFAULT_STATS = Object.freeze({
    maxHp: 100,
    hp: 100,
    attack: 10,
    defense: 5,
    speed: 13.5
});

export class MinionRoster {
    constructor(swarm = DEFAULT_SWARM) {
        this.swarm = structuredClone(swarm);
        this.minions = new Map();
        this.nextId = 1;
    }

    createMinion(overrides = {}) {
        const id = overrides.id || `minion-${this.nextId++}`;
        if (this.minions.has(id)) {
            throw new Error(`Minion ID already exists: ${id}`);
        }

        const minion = {
            id,
            name: overrides.name || "",
            swarmId: overrides.swarmId || this.swarm.id,
            type: overrides.type || "unassigned",
            stageId: overrides.stageId || "",
            level: overrides.level || 1,
            xp: overrides.xp || 0,
            evolutionTier: overrides.evolutionTier || 1,
            leadershipTier: overrides.leadershipTier || LEADERSHIP.FOLLOWER,
            leaderId: overrides.leaderId || null,
            stats: { ...DEFAULT_STATS, ...(overrides.stats || {}) },
            abilities: Array.isArray(overrides.abilities)
                ? [...overrides.abilities]
                : [],
            status: overrides.status || "alive"
        };

        this.validateMinion(minion);
        this.minions.set(id, minion);
        return minion;
    }

    ensureCount(count) {
        while (this.minions.size < count) this.createMinion();
    }

    get(id) {
        return this.minions.get(id) || null;
    }

    getLeadershipTitle(tier) {
        const key = `tier${tier}`;
        return this.swarm.leadershipTitles[key] || key;
    }

    rename(id, name) {
        const minion = this.require(id);
        minion.name = String(name || "").trim();
        return minion;
    }

    promote(id, tier) {
        const minion = this.require(id);
        if (![LEADERSHIP.TIER_1, LEADERSHIP.TIER_2, LEADERSHIP.TIER_3].includes(tier)) {
            throw new Error("Leadership tier must be 1, 2, or 3.");
        }

        minion.leadershipTier = tier;
        minion.leaderId = null;
        return minion;
    }

    assign(minionId, leaderId = null) {
        const minion = this.require(minionId);
        // Tier 1 reports to the player; Tier 2 to Tier 1; Tier 3 to Tier 2.
        // Standard followers may report to any leader tier, or remain unassigned.
        if (minion.leadershipTier === LEADERSHIP.TIER_1 && leaderId === null) {
            minion.leaderId = null;
            return minion;
        }
        if (leaderId === null) {
            if (minion.leadershipTier === LEADERSHIP.FOLLOWER) {
                minion.leaderId = null;
                return minion;
            }
            throw new Error(minion.leadershipTier === LEADERSHIP.TIER_2
                ? "Tier 2 leaders must report to a Tier 1 leader."
                : "Tier 3 leaders must report to a Tier 2 leader.");
        }
        const leader = this.require(leaderId);
        if (leader.id === minion.id) throw new Error("A minion cannot lead itself.");
        if (minion.leadershipTier > LEADERSHIP.FOLLOWER) {
            const expectedTier = minion.leadershipTier - 1;
            if (leader.leadershipTier !== expectedTier) {
                throw new Error(minion.leadershipTier === LEADERSHIP.TIER_3
                    ? "Tier 3 leaders must report to a Tier 2 leader."
                    : "Tier 2 leaders must report to a Tier 1 leader.");
            }
        } else if (leader.leadershipTier === LEADERSHIP.FOLLOWER) {
            throw new Error("Standard minions can only be assigned to a leader.");
        }
        if (this.wouldCreateCycle(minion.id, leader.id)) {
            throw new Error("This assignment would create a leadership cycle.");
        }
        minion.leaderId = leader.id;
        return minion;
    }

    getDirectReports(leaderId) {
        return [...this.minions.values()].filter(minion => minion.leaderId === leaderId);
    }

    getSubtree(leaderId) {
        const result = [];
        const pending = [leaderId];
        while (pending.length) {
            const currentId = pending.pop();
            for (const child of this.getDirectReports(currentId)) {
                result.push(child);
                if (child.leadershipTier > LEADERSHIP.FOLLOWER) pending.push(child.id);
            }
        }
        return result;
    }

    require(id) {
        const minion = this.get(id);
        if (!minion) throw new Error(`Unknown minion: ${id}`);
        return minion;
    }

    validateMinion(minion) {
        if (![1, 2, 3, 4].includes(minion.evolutionTier)) {
            throw new Error("Evolution tier must be between 1 and 4.");
        }
        if (!Number.isInteger(minion.level) || minion.level < 1) {
            throw new Error("Minion level must be a positive integer.");
        }
        if (minion.stats.hp < 0 || minion.stats.maxHp < 1) {
            throw new Error("Minion health values are invalid.");
        }
    }

    wouldCreateCycle(minionId, leaderId) {
        let current = this.get(leaderId);
        while (current) {
            if (current.id === minionId) return true;
            current = current.leaderId ? this.get(current.leaderId) : null;
        }
        return false;
    }
}
