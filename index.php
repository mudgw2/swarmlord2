<?php
declare(strict_types=1);
?><!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>SwarmLord II — Isometric Prototype</title>
    <link rel="stylesheet" href="css/game.css">
</head>
<body>
    <main id="game-shell">
        <div id="game-viewport" aria-label="SwarmLord II game viewport"></div>

        <header class="topbar">
            <div class="brand">SWARMLORD <span>II</span></div>
            <div class="prototype-label">ISOMETRIC PROTOTYPE</div>
        </header>

        <section class="hud-panel status-panel">
            <div class="panel-heading">COMMANDER</div>
            <div class="stat-row"><span>Level</span><strong>1</strong></div>
            <div class="stat-row"><span>Minions</span><strong id="minion-count">0</strong></div>
            <div class="stat-row"><span>FPS</span><strong id="fps">--</strong></div>
        </section>

        <section class="hud-panel army-panel">
            <div class="panel-heading">ARMY PERFORMANCE TEST</div>
            <div class="army-buttons">
                <button type="button" data-minions="100">100</button>
                <button type="button" data-minions="500">500</button>
                <button type="button" data-minions="1000">1,000</button>
                <button type="button" data-minions="2500">2,500</button>
                <button type="button" data-minions="5000">5,000</button>
                <button type="button" data-minions="0" class="clear-button">Clear</button>
            </div>
            <p class="panel-note">Instanced low-poly minions. These are test units, not finalized game entities.</p>
        </section>

        <section id="world-map-panel" class="hud-panel world-map-panel hidden">
            <div class="world-map-heading">
                <div class="panel-heading">WORLD MAP</div>
                <div class="world-map-heading-controls">
                    <button type="button" id="world-map-zoom-out" title="Zoom out">−</button>
                    <button type="button" id="world-map-zoom-in" title="Zoom in">+</button>
                    <span class="world-map-north">N</span>
                </div>
            </div>
            <canvas id="world-map-canvas" width="160" height="160"
                    aria-label="Top-down map of the surrounding world"></canvas>
            <div id="world-map-coordinates" class="world-map-coordinates">X: 0  Z: 0</div>
            <div class="world-map-legend">
                <span><i class="legend-forest"></i>Forest</span>
                <span><i class="legend-grass"></i>Grassland</span>
                <span><i class="legend-meadow"></i>Meadow</span>
                <span><i class="legend-highlands"></i>Highlands</span>
                <span><i class="legend-marsh"></i>Marsh</span>
            </div>
        </section>

        <div class="help-hint">WASD / Arrow Keys: Move <span>•</span> Mouse wheel: Zoom</div>
        <div id="loading-message">Preparing the world…</div>
    </main>

    <script type="module" src="js/main.js"></script>
</body>
</html>
