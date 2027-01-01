"use strict";

const CHANNELS = Object.freeze(["music", "footsteps", "movement", "player", "combat", "creatures", "magic", "items", "environment", "minions", "interface"]);
const DEFAULT_VOLUMES = Object.freeze({
    master: 1,
    music: 0.45,
    footsteps: 0.75,
    movement: 0.6,
    player: 0.75,
    combat: 0.8,
    creatures: 0.72,
    magic: 0.8,
    items: 0.75,
    environment: 0.55,
    minions: 0.7,
    interface: 0.65
});
const STORAGE_KEY = "swarmlord2.audio.settings";

function clampVolume(value, fallback) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.max(0, Math.min(1, number)) : fallback;
}

function loadSettings() {
    try {
        const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
        const settings = { ...DEFAULT_VOLUMES };
        const legacyFallbacks = {
            footsteps: "player",
            movement: "player",
            creatures: "combat",
            magic: "combat",
            items: "interface"
        };
        for (const key of Object.keys(settings)) {
            const legacyKey = legacyFallbacks[key];
            const value = Object.prototype.hasOwnProperty.call(stored, key)
                ? stored[key]
                : legacyKey && Object.prototype.hasOwnProperty.call(stored, legacyKey)
                    ? stored[legacyKey]
                    : settings[key];
            settings[key] = clampVolume(value, settings[key]);
        }
        return settings;
    } catch {
        return { ...DEFAULT_VOLUMES };
    }
}

export function createAudioManager() {
    const HowlConstructor = window.Howl;
    const HowlerGlobal = window.Howler;
    if (typeof HowlConstructor !== "function" || !HowlerGlobal) {
        throw new Error("SwarmLord II: Howler.js did not load before the audio manager.");
    }

    const settings = loadSettings();
    const sounds = new Map();
    let currentMusicKey = null;
    let currentMusicId = null;

    HowlerGlobal.autoUnlock = true;
    HowlerGlobal.volume(settings.master);

    function unlock() {
        const context = HowlerGlobal.ctx;
        if (!context || context.state === "running") return Promise.resolve(true);

        // Call resume immediately from the user's trusted input event.
        // Chrome requires this call to happen inside the gesture handler.
        try {
            return context.resume().then(() => context.state === "running");
        } catch (error) {
            return Promise.reject(error);
        }
    }

    function persistSettings() {
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); }
        catch (error) { console.warn("Audio settings could not be saved.", error); }
    }

    function register(key, source, options = {}) {
        if (typeof key !== "string" || !key.trim()) throw new TypeError("Audio registration requires a sound key.");
        if (!(typeof source === "string" || Array.isArray(source)) || !source.length) {
            throw new TypeError("Audio registration requires a source path or source list.");
        }
        const channel = CHANNELS.includes(options.channel) ? options.channel : "interface";
        const existing = sounds.get(key);
        if (existing) existing.howl.unload();

        const howl = new HowlConstructor({
            src: Array.isArray(source) ? source : [source],
            volume: settings[channel],
            loop: options.loop === true,
            preload: options.preload !== false,
            html5: options.html5 === true,
            pool: Number.isInteger(options.pool) ? Math.max(1, options.pool) : 5,
            onloaderror: (_id, error) => console.warn("Audio failed to load: " + key, error),
            onplayerror: (_id, error) => console.warn("Audio playback failed: " + key, error)
        });
        sounds.set(key, { howl, channel });
        return howl;
    }

    function play(key, options = {}) {
        const entry = sounds.get(key);
        if (!entry) { console.warn("Unknown SwarmLord II audio key:", key); return null; }
        if (options.restart === true) entry.howl.stop();
        const id = entry.howl.play(options.sprite);
        if (typeof options.volume === "number") entry.howl.volume(clampVolume(options.volume, settings[entry.channel]), id);
        if (typeof options.rate === "number") entry.howl.rate(Math.max(0.5, Math.min(2, options.rate)), id);
        return id;
    }

    function playMusic(key, options = {}) {
        const next = sounds.get(key);
        if (!next) { console.warn("Unknown SwarmLord II music key:", key); return null; }
        if (currentMusicKey === key && next.howl.playing()) return currentMusicId;

        const previous = currentMusicKey ? sounds.get(currentMusicKey) : null;
        const fadeMs = Math.max(0, Number(options.fadeMs ?? 1200) || 0);
        const targetVolume = settings.music;
        if (previous && currentMusicId !== null && previous.howl.playing(currentMusicId)) {
            if (fadeMs) {
                previous.howl.fade(previous.howl.volume(currentMusicId), 0, fadeMs, currentMusicId);
                const previousId = currentMusicId;
                window.setTimeout(() => previous.howl.stop(previousId), fadeMs + 40);
            } else previous.howl.stop(currentMusicId);
        }
        currentMusicKey = key;
        next.howl.volume(fadeMs ? 0 : targetVolume);
        currentMusicId = next.howl.play();
        if (fadeMs) next.howl.fade(0, targetVolume, fadeMs, currentMusicId);
        return currentMusicId;
    }

    function stopMusic(fadeMs = 800) {
        if (!currentMusicKey || currentMusicId === null) return;
        const entry = sounds.get(currentMusicKey);
        if (entry && entry.howl.playing(currentMusicId)) {
            const duration = Math.max(0, Number(fadeMs) || 0);
            if (duration) {
                entry.howl.fade(entry.howl.volume(currentMusicId), 0, duration, currentMusicId);
                const id = currentMusicId;
                window.setTimeout(() => entry.howl.stop(id), duration + 40);
            } else entry.howl.stop(currentMusicId);
        }
        currentMusicKey = null;
        currentMusicId = null;
    }

    function setChannelVolume(channel, value) {
        if (!CHANNELS.includes(channel)) return false;
        settings[channel] = clampVolume(value, settings[channel]);
        for (const entry of sounds.values()) if (entry.channel === channel) entry.howl.volume(settings[channel]);
        persistSettings();
        return true;
    }

    function setMasterVolume(value) {
        settings.master = clampVolume(value, settings.master);
        HowlerGlobal.volume(settings.master);
        persistSettings();
    }

    function unload(key) {
        const entry = sounds.get(key);
        if (!entry) return false;
        entry.howl.unload();
        sounds.delete(key);
        if (currentMusicKey === key) { currentMusicKey = null; currentMusicId = null; }
        return true;
    }

    return Object.freeze({
        channels: CHANNELS,
        register,
        unlock,
        play,
        playMusic,
        stopMusic,
        setChannelVolume,
        setMasterVolume,
        setMuted: muted => HowlerGlobal.mute(Boolean(muted)),
        getSettings: () => ({ ...settings }),
        getRegisteredSounds: () => Array.from(sounds.keys()),
        unload
    });
}
