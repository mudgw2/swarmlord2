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

export const PERSONALITY_TRAITS = Object.freeze({
    aggressive: { name: "Aggressive", description: "More eager to engage enemies.", effects: { aggression: 0.35 } },
    predatory: { name: "Predatory", description: "Prioritizes isolated or weakened enemies.", effects: { woundedTargetPriority: 0.45, isolatedTargetPriority: 0.35 } },
    vengeful: { name: "Vengeful", description: "Prioritizes enemies that recently attacked this minion.", effects: { attackerTargetPriority: 0.8 } },
    fearless: { name: "Fearless", description: "Holds its ground and moves decisively.", effects: { fearResistance: 1, speed: 1.08 } },
    guardian: { name: "Guardian", description: "Stays close to and prioritizes its assigned leader.", effects: { protectLeader: true } },
    devoted: { name: "Devoted", description: "Strongly favors protecting its assigned leader.", effects: { protectLeader: true, loyalty: 0.5 } },
    bodyguard: { name: "Bodyguard", description: "Keeps the Master as its highest protection priority.", effects: { protectMaster: true, loyalty: 0.35 } },
    cautious: { name: "Cautious", description: "Moves carefully and avoids unnecessary danger.", effects: { speed: 0.88, caution: 0.35 } },
    cowardly: { name: "Cowardly", description: "More likely to retreat when badly hurt.", effects: { retreatThreshold: 0.35 } },
    independent: { name: "Independent", description: "Wanders farther from the main group.", effects: { formationRadius: 1.35 } },
    playful: { name: "Playful", description: "Has a lively, bouncy idle manner.", effects: { playful: true } },
    stubborn: { name: "Stubborn", description: "Reluctant to abandon its current focus.", effects: { stubbornness: 0.4 } },
    pyrophobic: { name: "Pyrophobic", description: "Strongly avoids nearby fire.", effects: { avoidFire: true } },
    pack_minded: { name: "Pack-minded", description: "Prefers staying near other allied minions.", effects: { packAffinity: 0.4 } }
});

const PERSONALITY_IDS = Object.keys(PERSONALITY_TRAITS);
function stableHash(value) {
    let hash = 2166136261;
    for (let i = 0; i < String(value).length; i++) {
        hash ^= String(value).charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
}
function chooseNewTrait(minion, salt = 0) {
    const available = PERSONALITY_IDS.filter(id => !minion.personality.traits.includes(id));
    if (!available.length) return null;
    return available[(stableHash(minion.id + ":" + minion.level + ":" + salt) % available.length)];
}

const DEFAULT_STATS = Object.freeze({
    maxHp: 100,
    hp: 100,
    attack: 10,
    defense: 5,
    speed: 13.5,
    intelligence: 5
});

export class MinionRoster {
    constructor(swarm = DEFAULT_SWARM) {
        this.swarm = structuredClone(swarm);
        this.minions = new Map();
        this.nextId = 1;
    }

    createMinion(overrides = {}) {
        let id = overrides.id;
        if (!id) {
            do {
                id = `minion-${this.nextId++}`;
            } while (this.minions.has(id));
        }
        if (this.minions.has(id)) {
            throw new Error(`Minion ID already exists: ${id}`);
        }
        const numericId = /^minion-(\d+)$/.exec(String(id));
        if (numericId) this.nextId = Math.max(this.nextId, Number(numericId[1]) + 1);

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
            status: overrides.status || "alive",
            personality: {
                traits: Array.isArray(overrides.personality?.traits)
                    ? [...new Set(overrides.personality.traits.filter(id => PERSONALITY_TRAITS[id]))]
                    : []
            }
        };
        // Intelligence is an individual 1–10 stat. Generated minions receive
        // a stable value so their navigation ability remains consistent.
        const suppliedIntelligence = overrides.stats?.intelligence;
        minion.stats.intelligence = Number.isFinite(Number(suppliedIntelligence))
            ? Math.max(1, Math.min(10, Number(suppliedIntelligence)))
            : 1 + (stableHash(id + ":intelligence") % 10);

        if (!minion.personality.traits.length) {
            const initialTrait = PERSONALITY_IDS[stableHash(id) % PERSONALITY_IDS.length];
            minion.personality.traits.push(initialTrait);
        }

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

    addExperience(id, amount) {
        const minion = this.require(id);
        minion.xp += Math.max(0, Number(amount) || 0);
        const newTraits = [];
        let levelsGained = 0;
        while (minion.xp >= minion.level * 100) {
            levelsGained++;
            minion.xp -= minion.level * 100;
            minion.level++;
            const trait = chooseNewTrait(minion, newTraits.length);
            if (trait) {
                minion.personality.traits.push(trait);
                newTraits.push(trait);
            }
        }
        return { minion, levelsGained, newTraits };
    }

    getPersonality(id) {
        const minion = this.require(id);
        return minion.personality.traits.map(traitId => ({
            id: traitId,
            ...PERSONALITY_TRAITS[traitId]
        }));
    }

    getCombatProfile(id) {
        const minion = this.require(id);
        const has = trait => minion.personality.traits.includes(trait);
        return {
            aggression: has("aggressive") ? 1.35 : 1,
            retreatThreshold: has("cowardly") ? 0.35 : has("cautious") ? 0.25 : 0.12,
            fearResistance: has("fearless") ? 1 : 0,
            protectLeader: has("guardian") || has("devoted"),
            protectMaster: has("bodyguard"),
            avoidFire: has("pyrophobic"),
            stubbornness: has("stubborn") ? 0.4 : 0,
            targetBias: {
                wounded: has("predatory") ? 0.45 : 0,
                isolated: has("predatory") ? 0.35 : 0,
                recentAttacker: has("vengeful") ? 0.8 : 0
            }
        };
    }

    shouldRetreat(id, healthRatio, threatLevel = 0) {
        const profile = this.getCombatProfile(id);
        if (profile.fearResistance > 0) return false;
        const danger = Math.max(0, Number(threatLevel) || 0);
        const threshold = profile.retreatThreshold + Math.min(0.2, danger * 0.05);
        return Number(healthRatio) <= threshold;
    }

    scoreCombatTarget(id, target, context = {}) {
        const profile = this.getCombatProfile(id);
        let score = 1 / Math.max(1, Number(target.distance) || 1);
        const hpRatio = Math.max(0, Math.min(1, Number(target.healthRatio ?? 1)));
        if (target.isolated) score += profile.targetBias.isolated;
        score += (1 - hpRatio) * profile.targetBias.wounded;
        if (target.recentAttacker === true) score += profile.targetBias.recentAttacker;
        if (context.threatToLeader && profile.protectLeader) score += 0.5;
        if (context.threatToMaster && profile.protectMaster) score += 0.75;
        return score * profile.aggression;
    }

    chooseCombatTarget(id, targets, context = {}) {
        if (!Array.isArray(targets) || !targets.length) return null;
        let bestTarget = null;
        let bestScore = -Infinity;
        for (const target of targets) {
            if (!target || target.alive === false) continue;
            const score = this.scoreCombatTarget(id, target, context);
            if (score > bestScore) {
                bestScore = score;
                bestTarget = target;
            }
        }
        return bestTarget;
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
