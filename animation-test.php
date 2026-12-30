<?php
declare(strict_types=1);
?>
<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>SwarmLord II | Character Animation Test</title>
    <link rel="stylesheet" href="css/animation-test.css">
</head>
<body>
    <main class="test-shell">
        <header class="test-header">
            <div>
                <div class="eyebrow">SWARMLORD II / DEVELOPMENT TOOLS</div>
                <h1>Character Animation Test</h1>
                <p>One shared Quaternius Universal Animation Library, tested directly on all six playable characters.</p>
            </div>
            <a class="back-link" href="index.php">Return to game</a>
        </header>

        <section class="control-panel">
            <label class="animation-select">
                <span>UNIVERSAL ANIMATION</span>
                <select id="animation-select" disabled>
                    <option>Loading animation library…</option>
                </select>
            </label>
            <button id="play-button" type="button" disabled>Play Selected</button>
            <button id="run-all-button" type="button" disabled>Run All Clips</button>
            <button id="stop-button" type="button" disabled>Stop</button>
            <label class="speed-control">
                <span>PLAYBACK SPEED <strong id="speed-value">1.0×</strong></span>
                <input id="speed-range" type="range" min="0.25" max="1.75" step="0.05" value="1">
            </label>
        </section>

        <section class="status-strip" aria-live="polite">
            <span id="library-status" class="status-indicator loading"></span>
            <span id="status-text">Loading six character models and UAL1…</span>
            <span id="clip-count" class="status-meta"></span>
        </section>

        <section class="character-grid" id="character-grid">
            <article class="character-card" data-character="human-male"><div class="character-heading"><strong>HUMAN</strong><span>MALE</span></div><div class="character-state">Waiting for model…</div></article>
            <article class="character-card" data-character="human-female"><div class="character-heading"><strong>HUMAN</strong><span>FEMALE</span></div><div class="character-state">Waiting for model…</div></article>
            <article class="character-card" data-character="elf-male"><div class="character-heading"><strong>ELF</strong><span>MALE</span></div><div class="character-state">Waiting for model…</div></article>
            <article class="character-card" data-character="elf-female"><div class="character-heading"><strong>ELF</strong><span>FEMALE</span></div><div class="character-state">Waiting for model…</div></article>
            <article class="character-card" data-character="orc-male"><div class="character-heading"><strong>ORC</strong><span>MALE</span></div><div class="character-state">Waiting for model…</div></article>
            <article class="character-card" data-character="orc-female"><div class="character-heading"><strong>ORC</strong><span>FEMALE</span></div><div class="character-state">Waiting for model…</div></article>
        </section>

        <footer class="test-footer">
            <div>Source: <code>public/assets/models/animations/UAL1_Standard.glb</code></div>
            <div>Test is isolated; it does not change the live player or character assets.</div>
        </footer>
    </main>

    <script type="importmap">
    {
        "imports": {
            "three": "/swarmlord2/node_modules/three/build/three.module.js",
            "three/addons/": "/swarmlord2/node_modules/three/examples/jsm/"
        }
    }
    </script>
    <script type="module" src="js/animation-test.js"></script>
</body>
</html>
