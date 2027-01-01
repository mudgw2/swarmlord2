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
            <div class="topbar-tools"><div class="prototype-label">ISOMETRIC PROTOTYPE</div><button type="button" id="scene-capture-button" class="effect-toggle scene-capture-button" title="Download scene performance diagnostics">CAPTURE SCENE</button><button type="button" id="player-gear-capture-button" class="effect-toggle player-gear-capture-button" title="Download player, skeleton, skinning and equipped gear diagnostics">CAPTURE CHARACTER + GEAR</button></div>
        </header><section class="hud-panel army-panel">
            <div class="panel-heading">ARMY PERFORMANCE TEST</div>
            <div class="stat-row"><span>Level</span><strong id="commander-level">1</strong></div>
            <div class="stat-row"><span>Minions</span><strong id="minion-count">0</strong></div>
            <div class="stat-row"><span>FPS</span><strong id="fps">--</strong></div>
            <div class="army-buttons">
                <button type="button" data-minions="100">100</button>
                <button type="button" data-minions="500">500</button>
                <button type="button" data-minions="1000">1,000</button>
                <button type="button" data-minions="2500">2,500</button>
                <button type="button" data-minions="5000">5,000</button>
                <button type="button" data-minions="0" class="clear-button">Clear</button>
                <button type="button" id="spawn-test-wolf" class="wolf-test-button">Spawn Test Wolf</button>
            </div>
            <p class="panel-note" id="army-test-status" role="status">Instanced low-poly minions. Spawn a hostile wolf here to test experimental NPC intelligence.</p>
        </section>

        <section id="player-bottom-hud" class="player-bottom-hud" aria-label="Player resources">
            <div class="health-resource-cluster">
                <div class="resource-orb health-orb" id="health-orb" title="Health: 100/100" aria-label="Health: 100/100" tabindex="0">
                    <div class="orb-liquid"></div><div class="orb-glass"></div>
                </div>
                <div class="stamina-track" id="stamina-track" role="progressbar" aria-label="Stamina" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100" title="Stamina: 100/100">
                    <i id="stamina-fill"></i>
                </div>
            </div>
            <div class="bottom-hud-center">
                <div class="future-xp-track" role="progressbar" aria-label="Experience" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span id="hud-xp-value">0 / 100 XP</span><i id="hud-xp-fill"></i></div>
                <div class="hotbar-placeholder" aria-label="Future ability hotbar">
                    <div class="hotbar-slot"><small>1</small><b>+</b></div><div class="hotbar-slot"><small>2</small><b>+</b></div><div class="hotbar-slot"><small>3</small><b>+</b></div><div class="hotbar-slot"><small>4</small><b>+</b></div><div class="hotbar-slot"><small>5</small><b>+</b></div><div class="hotbar-slot"><small>6</small><b>+</b></div><div class="hotbar-slot"><small>7</small><b>+</b></div><div class="hotbar-slot"><small>8</small><b>+</b></div>
                </div>
            </div>
            <div class="resource-orb mana-orb" id="mana-orb" title="Mana: 0/0" aria-label="Mana: 0/0" tabindex="0">
                <div class="orb-liquid"></div><div class="orb-glass"></div>
            </div>
        </section>

        <section id="character-screen" class="character-screen hidden" role="dialog" aria-modal="true" aria-labelledby="character-screen-title">
            <div class="character-sheet">
                <header class="character-sheet-header">
                    <div><div class="panel-heading">PLAYER PROFILE</div><h2 id="character-screen-title">Character</h2></div>
                    <button type="button" id="character-screen-close" class="icon-button" aria-label="Close character screen">×</button>
                </header>
                <div class="character-sheet-identity" id="character-sheet-identity"></div>
                <div class="character-sheet-content">
                    <section class="sheet-section"><h3>ATTRIBUTES</h3><div id="character-sheet-stats" class="character-stat-grid"></div></section>
                    <section class="sheet-section"><h3>INVENTORY <span>10 SLOTS</span></h3><div id="character-inventory" class="character-inventory">
                        <div class="inventory-slot" data-slot="0"><small>1</small><span class="slot-placeholder">EMPTY</span></div><div class="inventory-slot" data-slot="1"><small>2</small><span class="slot-placeholder">EMPTY</span></div><div class="inventory-slot" data-slot="2"><small>3</small><span class="slot-placeholder">EMPTY</span></div><div class="inventory-slot" data-slot="3"><small>4</small><span class="slot-placeholder">EMPTY</span></div><div class="inventory-slot" data-slot="4"><small>5</small><span class="slot-placeholder">EMPTY</span></div><div class="inventory-slot" data-slot="5"><small>6</small><span class="slot-placeholder">EMPTY</span></div><div class="inventory-slot" data-slot="6"><small>7</small><span class="slot-placeholder">EMPTY</span></div><div class="inventory-slot" data-slot="7"><small>8</small><span class="slot-placeholder">EMPTY</span></div><div class="inventory-slot" data-slot="8"><small>9</small><span class="slot-placeholder">EMPTY</span></div><div class="inventory-slot" data-slot="9"><small>10</small><span class="slot-placeholder">EMPTY</span></div>
                    </div><p class="inventory-note">No bags equipped · 10 base inventory slots. Item and equipment support will be added later.</p></section>
                </div>
                <footer class="character-sheet-footer">Press C or ESC to close</footer>
            </div>
        </section>

        <section id="character-creator-screen" class="character-creator-screen hidden" role="dialog" aria-modal="true" aria-labelledby="character-creator-title">
            <div class="character-creator-window">
                <header class="character-creator-header">
                    <div><div class="panel-heading">CHARACTER MANAGEMENT</div><h2 id="character-creator-title">Create Character</h2></div>
                    <button type="button" id="creator-window-close" class="icon-button" aria-label="Close character creator">×</button>
                </header>
                <div id="character-creator-content"></div>
            </div>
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


        <aside id="organization-panel" class="organization-panel">
            <div class="org-header">
                <div><div class="panel-heading">SWARM ORGANIZATION</div><div class="org-subtitle"><span id="org-count">0</span> MINIONS</div></div>
                <button type="button" id="org-collapse" class="icon-button window-close" aria-label="Close organization panel">×</button>
            </div>
            <div class="org-tools">
                <input id="org-search" type="search" placeholder="Find minion…" aria-label="Search minions">
                <select id="org-filter" aria-label="Filter minions">
                    <option value="all">All minions</option>
                    <option value="leaders">All leaders</option>
                    <option value="followers">Followers</option>
                    <option value="tier3">Tier 3 leaders</option>
                    <option value="tier2">Tier 2 leaders</option>
                    <option value="tier1">Tier 1 leaders</option>
                </select>
            </div>
            <div id="org-scroll" class="org-scroll">
                <div id="org-spacer" class="org-spacer"></div>
                <div id="org-rows" class="org-rows"></div>
            </div>
            <div class="org-footer">Select a minion to inspect or promote it.</div>
        </aside>

        <div id="org-hover-card" class="org-hover-card hidden">
            <div id="org-hover-name" class="org-hover-name">Minion</div>
            <div id="org-hover-tier" class="org-hover-tier">Follower</div>
            <div id="org-hover-health" class="org-hover-stat">100 / 100 HP</div>
            <div id="org-hover-level" class="org-hover-stat">Lv. 1 · Evolution 1</div>
            <div id="org-hover-attack" class="org-hover-stat">Attack 10 · Defense 5</div>
            <div id="org-hover-reports" class="org-hover-stat">0 direct reports</div>
            <button type="button" id="org-hover-view" class="org-hover-button">View Full Info</button>
        </div>
        <section id="minion-details" class="minion-details hidden" role="dialog" aria-modal="true">
            <div class="details-header"><div id="detail-title" class="detail-title">MINION PROFILE</div><button type="button" id="detail-close" class="icon-button window-close" aria-label="Close window">×</button></div>
            <div id="detail-model-preview" class="minion-model-preview game-model-preview" aria-label="Rotatable 3D minion preview"></div>
            <div class="detail-grid">
                <div><span>Type</span><strong id="detail-type">Unassigned</strong></div>
                <div><span>Level</span><strong id="detail-level">1</strong></div>
                <div><span>Stage</span><strong id="detail-evolution">Stage 1</strong></div>
                <div><span>Experience</span><strong id="detail-xp">0 XP</strong></div>
                <div><span>Health</span><strong id="detail-hp">100 / 100</strong></div>
                <div><span>Attack</span><strong id="detail-attack">10</strong></div>
                <div><span>Defense</span><strong id="detail-defense">5</strong></div>
                <div><span>Speed</span><strong id="detail-speed">13.5</strong></div>
                <div><span>Intelligence</span><strong id="detail-intelligence">5</strong></div>
                <div class="detail-personality-row"><span>Personality Type</span><strong id="detail-personality">Undetermined</strong></div>
            </div>
            <label class="detail-label">Name <input id="detail-name" type="text" maxlength="32" placeholder="Give this minion a name"></label>
            <label class="detail-label">Leadership position
                <select id="detail-rank"><option value="0">Follower</option><option value="1">Leadership Tier 1</option><option value="2">Leadership Tier 2</option><option value="3">Leadership Tier 3</option></select>
            </label>
            <label class="detail-label">Reports to <select id="detail-leader"></select></label>
            <div id="detail-error" class="detail-error" aria-live="polite"></div>
            <button type="button" id="detail-save" class="primary-button">Save Changes</button>
        </section>

        <section id="escape-menu" class="escape-overlay hidden" role="dialog" aria-modal="true" aria-labelledby="escape-title">
            <div class="escape-card">
                <div class="panel-heading">SWARMLORD II</div>
                <h1 id="escape-title">Game Menu</h1>
                <div class="escape-actions">
                    <button type="button" id="menu-resume" class="primary-button">Resume Game</button>
                    <button type="button" id="menu-character">Character</button>
                    <button type="button" id="menu-settings">Game Settings</button>
                    <button type="button" id="menu-audio">Audio Controls</button>
                    <button type="button" id="menu-keybindings">Key Bindings</button>
                    <button type="button" id="menu-exit" class="danger-button">Exit Game</button>
                </div>
                <div id="menu-subpanel" class="menu-subpanel hidden"></div>
                <div class="menu-hint">Press ESC to resume</div>
            </div>
        </section>

        <div id="minion-command-wheel" class="minion-command-wheel" role="menu" aria-label="Minion commands" hidden>
            <button type="button" role="menuitem" data-swarm-command="move">Move Here</button>
            <button type="button" role="menuitem" data-swarm-command="stay">Stay Here</button>
            <button type="button" role="menuitem" data-swarm-command="return">Return</button>
            <button type="button" role="menuitem" data-swarm-command="attack" hidden>Attack</button>
        </div>
        <div class="help-hint">WASD / Arrow Keys: Move <span>•</span> Left-click and hold: Attack <span>•</span> Right-click: Minion commands <span>•</span> Mouse wheel: Zoom</div>
        <div id="loading-message">Preparing the world…</div>
    </main>

    <script type="importmap">
    {
        "imports": {
            "three": "/swarmlord2/node_modules/three/build/three.module.js",
            "idb": "/swarmlord2/node_modules/idb/build/index.js",
            "lru-cache": "/swarmlord2/node_modules/lru-cache/dist/esm/index.js",
            "three/addons/": "/swarmlord2/node_modules/three/examples/jsm/"
        }
    }
    </script>
    <script src="node_modules/howler/dist/howler.js"></script>
    <?php
    $mainScriptPath = __DIR__ . '/js/main.js';
    $mainScriptHash = is_file($mainScriptPath) ? hash_file('sha256', $mainScriptPath) : false;
    $mainScriptVersion = $mainScriptHash !== false ? substr($mainScriptHash, 0, 12) : 'dev';
    ?>
    <script type="module" src="js/main.js?v=<?= htmlspecialchars($mainScriptVersion, ENT_QUOTES, 'UTF-8') ?>"></script>
</body>
</html>
