const SOUND_ROOT = new URL("../../storage/sounds/", import.meta.url);

const SOUND_FILES = Object.freeze({
    "footstep-grass-1": ["02_footsteps/grass_48kHz_16bit_0.67s_02_s12.wav", "footsteps"],
    "footstep-grass-2": ["02_footsteps/grass_48kHz_16bit_0.67s_04_s12.wav", "footsteps"],
    "footstep-grass-3": ["02_footsteps/grass_48kHz_16bit_0.69s_03_s12.wav", "footsteps"],
    "footstep-grass-4": ["02_footsteps/grass_48kHz_16bit_0.78s_01_s12.wav", "footsteps"],
    "footstep-leaves-1": ["02_footsteps/leaves_48kHz_16bit_0.39s_01_s31.wav", "footsteps"],
    "footstep-leaves-2": ["02_footsteps/leaves_48kHz_16bit_0.47s_02_s31.wav", "footsteps"],
    "footstep-stone-1": ["02_footsteps/stone_48kHz_16bit_0.29s_01_s31.wav", "footsteps"],
    "footstep-gravel-1": ["02_footsteps/gravel_48kHz_16bit_0.7s_01_s31.wav", "footsteps"],
    "footstep-sand-1": ["02_footsteps/sand_48kHz_16bit_0.32s_02_s03.wav", "footsteps"],
    "footstep-sand-2": ["02_footsteps/sand_48kHz_16bit_0.3s_03_s03.wav", "footsteps"],
    "footstep-sand-3": ["02_footsteps/sand_48kHz_16bit_0.41s_04_s03.wav", "footsteps"],
    "footstep-sand-4": ["02_footsteps/sand_48kHz_16bit_0.44s_01_s03.wav", "footsteps"],
    "footstep-mud-1": ["02_footsteps/mud_48kHz_16bit_0.26s_01_s31.wav", "footsteps"],
    "footstep-mud-2": ["02_footsteps/mud_steps_48kHz_16bit_1.02s_03_s32.wav", "footsteps"],
    "footstep-mud-3": ["02_footsteps/mud_steps_48kHz_16bit_1.03s_01_s32.wav", "footsteps"],
    "footstep-mud-4": ["02_footsteps/mud_steps_48kHz_16bit_1.19s_02_s32.wav", "footsteps"],
    "footstep-snow-1": ["02_footsteps/snow_48kHz_16bit_0.37s_01_s12.wav", "footsteps"],
    "footstep-snow-2": ["02_footsteps/snow_48kHz_16bit_0.37s_02_s12.wav", "footsteps"],
    "footstep-snow-3": ["02_footsteps/snow_48kHz_16bit_0.37s_03_s12.wav", "footsteps"],
    "footstep-snow-4": ["02_footsteps/snow_48kHz_16bit_0.37s_04_s12.wav", "footsteps"],
    "footstep-wood-1": ["02_footsteps/wood_48kHz_16bit_0.25s_01_s12.wav", "footsteps"],
    "footstep-wood-2": ["02_footsteps/wood_48kHz_16bit_0.25s_02_s12.wav", "footsteps"],
    "footstep-wood-3": ["02_footsteps/wood_48kHz_16bit_0.25s_03_s12.wav", "footsteps"],
    "footstep-wood-4": ["02_footsteps/wood_48kHz_16bit_0.25s_04_s12.wav", "footsteps"],
    "footstep-concrete-1": ["02_footsteps/concrete_48kHz_16bit_0.11s_01_s12.wav", "footsteps"],
    "footstep-concrete-2": ["02_footsteps/concrete_48kHz_16bit_0.11s_02_s12.wav", "footsteps"],
    "footstep-concrete-3": ["02_footsteps/concrete_48kHz_16bit_0.11s_03_s12.wav", "footsteps"],
    "footstep-concrete-4": ["02_footsteps/concrete_48kHz_16bit_0.11s_04_s12.wav", "footsteps"],
    "jump-takeoff-1": ["03_movement_cloth_gear/movement_jump_48kHz_16bit_0.16s_02_s30.wav", "movement"],
    "jump-takeoff-2": ["03_movement_cloth_gear/movement_jump_48kHz_16bit_0.16s_03_s30.wav", "movement"],
    "jump-land-1": ["03_movement_cloth_gear/movement_jump_landing_48kHz_16bit_0.07s_01_s30.wav", "movement"],
    "jump-land-2": ["03_movement_cloth_gear/movement_jump_landing_48kHz_16bit_0.08s_02_s30.wav", "movement"],
    "jump-land-3": ["03_movement_cloth_gear/movement_jump_landing_48kHz_16bit_0.1s_03_s30.wav", "movement"],
    "gear-cloth-1": ["03_movement_cloth_gear/cloth_48kHz_16bit_0.41s_01_s35.wav", "movement"],
    "gear-armor-1": ["03_movement_cloth_gear/armor_48kHz_16bit_0.45s_01_s35.wav", "movement"],
    "gear-chainmail-1": ["03_movement_cloth_gear/chainmail_48kHz_16bit_0.51s_01_s35.wav", "movement"],
    "gear-chainmail-2": ["03_movement_cloth_gear/chainmail_48kHz_16bit_0.54s_02_s35.wav", "movement"],
    "weapon-swing-1": ["04_combat_melee/swing_48kHz_16bit_0.14s_05_s35.wav", "combat"],
    "weapon-swing-2": ["04_combat_melee/swing_48kHz_16bit_0.15s_04_s35.wav", "combat"],
    "weapon-swing-3": ["04_combat_melee/swing_48kHz_16bit_0.22s_06_s35.wav", "combat"],
    "weapon-swing-4": ["04_combat_melee/swing_48kHz_16bit_0.32s_01_s37.wav", "combat"],
    "weapon-swing-heavy-1": ["04_combat_melee/swosh_48kHz_16bit_0.58s_03_s45.wav", "combat"],
    "weapon-swing-heavy-2": ["04_combat_melee/qubodup_megaswosh2_48kHz_16bit_0.59s_01_s64.wav", "combat"],
    "weapon-draw-1": ["04_combat_melee/sword_draw_48kHz_16bit_0.36s_01_s35.wav", "combat"],
    "weapon-draw-2": ["04_combat_melee/sword_draw_48kHz_16bit_0.43s_02_s35.wav", "combat"],
    "weapon-sheathe-1": ["04_combat_melee/sword_unsheathe_48kHz_16bit_0.45s_01_s35.wav", "combat"],
    "weapon-impact-1": ["04_combat_melee/blade_03_48kHz_16bit_0.33s_01_s56.wav", "combat"],
    "weapon-clash-1": ["04_combat_melee/sword_clash_48kHz_16bit_0.77s_03_s32.wav", "combat"],
    "weapon-clash-2": ["04_combat_melee/sword_clash_48kHz_16bit_1.19s_02_s32.wav", "combat"],
    "creature-hurt-1": ["08_creatures_monsters/creature_hurt_48kHz_16bit_0.47s_04_s57.wav", "creatures"],
    "creature-hurt-2": ["08_creatures_monsters/creature_hurt_48kHz_16bit_0.49s_03_s57.wav", "creatures"],
    "creature-hurt-3": ["08_creatures_monsters/creature_hurt_48kHz_16bit_0.52s_01_s56.wav", "creatures"],
    "creature-hurt-4": ["08_creatures_monsters/creature_hurt_48kHz_16bit_0.54s_02_s56.wav", "creatures"],
    "creature-death-1": ["08_creatures_monsters/creature_death_48kHz_16bit_1.06s_01_s56.wav", "creatures"],
    "coin-pickup-1": ["12_items_inventory/coin_48kHz_16bit_0.3s_05_s35.wav", "items"],
    "coin-pickup-2": ["12_items_inventory/coin_48kHz_16bit_0.4s_01_s56.wav", "items"],
    "gem-pickup-1": ["12_items_inventory/gem_48kHz_16bit_0.17s_02_s56.wav", "items"],
    "gem-pickup-2": ["12_items_inventory/gem_48kHz_16bit_0.25s_01_s56.wav", "items"],
    "potion-bottle-1": ["12_items_inventory/bottle_48kHz_16bit_0.43s_01_s35.wav", "items"],
    "spell-fire-1": ["07_magic_spells/spell_fire_48kHz_16bit_0.58s_07_s56.wav", "magic"],
    "spell-fire-2": ["07_magic_spells/spell_fire_48kHz_16bit_0.76s_02_s56.wav", "magic"],
    "spell-cure-1": ["07_magic_spells/cure_48kHz_16bit_0.61s_01_s29.wav", "magic"],
    "spell-teleport-1": ["07_magic_spells/teleport_48kHz_16bit_0.32s_02_s54.wav", "magic"]
});

const FOOTSTEP_GROUPS = Object.freeze({
    grass: ["footstep-grass-1", "footstep-grass-2", "footstep-grass-3", "footstep-grass-4"],
    leaves: ["footstep-leaves-1", "footstep-leaves-2"],
    stone: ["footstep-stone-1", "footstep-gravel-1"],
    gravel: ["footstep-gravel-1", "footstep-stone-1"],
    sand: ["footstep-sand-1", "footstep-sand-2", "footstep-sand-3", "footstep-sand-4"],
    mud: ["footstep-mud-1", "footstep-mud-2", "footstep-mud-3", "footstep-mud-4"],
    snow: ["footstep-snow-1", "footstep-snow-2", "footstep-snow-3", "footstep-snow-4"],
    wood: ["footstep-wood-1", "footstep-wood-2", "footstep-wood-3", "footstep-wood-4"],
    concrete: ["footstep-concrete-1", "footstep-concrete-2", "footstep-concrete-3", "footstep-concrete-4"]
});

export function createSoundLibrary(audioManager) {
    if (!audioManager || typeof audioManager.register !== "function" || typeof audioManager.play !== "function") {
        throw new TypeError("SoundLibrary requires the existing SwarmLord II audio manager.");
    }

    for (const [key, [relativePath, channel]] of Object.entries(SOUND_FILES)) {
        audioManager.register(key, new URL(relativePath, SOUND_ROOT).href, {
            channel,
            preload: false,
            html5: true,
            pool: 4
        });
    }

    const lastVariant = new Map();

    function playRandom(keys, options = {}) {
        if (!Array.isArray(keys) || !keys.length) return null;
        let index = Math.floor(Math.random() * keys.length);
        const previous = lastVariant.get(keys.join("|"));
        if (keys.length > 1 && index === previous) index = (index + 1 + Math.floor(Math.random() * (keys.length - 1))) % keys.length;
        lastVariant.set(keys.join("|"), index);
        const rate = Number.isFinite(options.rate) ? options.rate : 0.94 + Math.random() * 0.12;
        return audioManager.play(keys[index], { volume: options.volume, rate });
    }

    return Object.freeze({
        playFootstep(material, options = {}) {
            return playRandom(FOOTSTEP_GROUPS[material] || FOOTSTEP_GROUPS.grass, {
                volume: options.volume ?? 0.78,
                rate: options.rate
            });
        },
        playJump() {
            return playRandom(["jump-takeoff-1", "jump-takeoff-2"], { volume: 0.8 });
        },
        playLanding() {
            return playRandom(["jump-land-1", "jump-land-2", "jump-land-3"], { volume: 0.82 });
        },
        playSwing(heavy = false) {
            return playRandom(heavy
                ? ["weapon-swing-heavy-1", "weapon-swing-heavy-2"]
                : ["weapon-swing-1", "weapon-swing-2", "weapon-swing-3", "weapon-swing-4"], {
                volume: 0.86,
                rate: heavy ? 0.92 + Math.random() * 0.12 : 0.96 + Math.random() * 0.12
            });
        },
        playWeaponDraw() {
            return playRandom(["weapon-draw-1", "weapon-draw-2"], { volume: 0.82 });
        },
        playWeaponSheathe() {
            return playRandom(["weapon-sheathe-1"], { volume: 0.72 });
        },
        playWeaponImpact() {
            return playRandom(["weapon-impact-1"], { volume: 0.9 });
        },
        playWeaponClash() {
            return playRandom(["weapon-clash-1", "weapon-clash-2"], { volume: 0.9 });
        },
        playCreatureHurt() {
            return playRandom(["creature-hurt-1", "creature-hurt-2", "creature-hurt-3", "creature-hurt-4"], { volume: 0.72 });
        },
        playCreatureDeath() {
            return playRandom(["creature-death-1"], { volume: 0.85 });
        },
        playGearMovement(armored = false) {
            return playRandom(armored
                ? ["gear-armor-1", "gear-chainmail-1", "gear-chainmail-2"]
                : ["gear-cloth-1"], { volume: 0.24 });
        },
        playCoinPickup() {
            return playRandom(["coin-pickup-1", "coin-pickup-2"], { volume: 0.78 });
        },
        playGemPickup() {
            return playRandom(["gem-pickup-1", "gem-pickup-2"], { volume: 0.8 });
        },
        playPotion() {
            return playRandom(["potion-bottle-1"], { volume: 0.75 });
        },
        playFireSpell() {
            return playRandom(["spell-fire-1", "spell-fire-2"], { volume: 0.85 });
        },
        playHealingSpell() {
            return playRandom(["spell-cure-1"], { volume: 0.8 });
        },
        playTeleport() {
            return playRandom(["spell-teleport-1"], { volume: 0.85 });
        }
    });
}
