<?php
declare(strict_types=1);
session_start();

$root = dirname(__DIR__);
$configFile = $root . '/config.json';
$dataDirectory = $root . '/data';
$config = [];
if (is_file($configFile)) {
    $raw = file_get_contents($configFile);
    $parsed = $raw === false ? null : json_decode($raw, true);
    if (is_array($parsed)) $config = $parsed;
}
$adminPassword = (string)($config['adminPassword'] ?? 'sundog2');
$definitions = [
    'minion-types' => ['file' => $dataDirectory . '/minion-types.json', 'label' => 'Minion Types & Stages', 'root' => 'types'],
    'player-classes' => ['file' => $dataDirectory . '/player-classes.json', 'label' => 'Player Classes', 'root' => 'classes'],
    'races' => ['file' => $dataDirectory . '/races.json', 'label' => 'Races', 'root' => 'races'],
    'minion-titles' => ['file' => $dataDirectory . '/minion-titles.json', 'label' => 'Minion Titles', 'root' => 'titles'],
    'characters' => ['file' => $dataDirectory . '/characters.json', 'label' => 'Characters', 'root' => 'characters'],
    'items' => ['file' => $dataDirectory . '/items.json', 'label' => 'Items', 'root' => 'items']
];
function h(string $value): string { return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8'); }
function readJsonFile(string $file, array $fallback): array {
    if (!is_file($file)) return $fallback;
    $raw = file_get_contents($file);
    $value = $raw === false ? null : json_decode($raw, true);
    return is_array($value) ? $value : $fallback;
}
function writeAdminJsonFile(string $file, string $contents): bool {
    $directory = dirname($file);
    if (!is_dir($directory) || !is_writable($directory)) return false;
    $temporary = tempnam($directory, '.admin-save-');
    if ($temporary === false) return false;
    $written = file_put_contents($temporary, $contents, LOCK_EX);
    if ($written === false || $written !== strlen($contents)) {
        @unlink($temporary);
        return false;
    }
    @chmod($temporary, 0664);
    if (!@rename($temporary, $file)) {
        @unlink($temporary);
        return false;
    }
    return true;
}
$error = '';
$notice = '';
if (isset($_GET['logout'])) {
    $_SESSION = [];
    session_destroy();
    header('Location: index.php');
    exit;
}
$loggedIn = !empty($_SESSION['swarmlord_admin']);
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if (!$loggedIn && isset($_POST['password'])) {
        if (hash_equals($adminPassword, (string)$_POST['password'])) {
            session_regenerate_id(true);
            $_SESSION['swarmlord_admin'] = true;
            $_SESSION['admin_csrf'] = bin2hex(random_bytes(32));
            header('Location: index.php');
            exit;
        }
        $error = 'That password was not accepted.';
    } elseif ($loggedIn) {
        if (!hash_equals((string)($_SESSION['admin_csrf'] ?? ''), (string)($_POST['csrf'] ?? ''))) {
            $error = 'Your session expired. Reload the page and try again.';
        } else {
            $action = (string)($_POST['action'] ?? '');
            if ($action === 'save-config') {
                $newConfig = [
                    'adminPassword' => trim((string)($_POST['adminPassword'] ?? 'sundog2')),
                    'game' => [
                        'maxMinions' => max(1, (int)($_POST['maxMinions'] ?? 5000)),
                        'initialMinions' => max(0, (int)($_POST['initialMinions'] ?? 100))
                    ],
                    'world' => [
                        'chunkSize' => max(16, min(1024, (int)($_POST['chunkSize'] ?? 128))),
                        'subdivisions' => max(8, min(256, (int)($_POST['subdivisions'] ?? 64))),
                        'loadRadius' => max(1, min(32, (int)($_POST['loadRadius'] ?? 4))),
                        'unloadRadius' => max(max(1, min(32, (int)($_POST['loadRadius'] ?? 4))), min(64, (int)($_POST['unloadRadius'] ?? 5))),
                        'seed' => (int)($_POST['seed'] ?? 824731),
                        'vegetation' => $config['world']['vegetation'] ?? [
                            'forestCoverage' => 65, 'forestDensity' => 78, 'groveSize' => 65,
                            'openCopses' => 32, 'treeSpacing' => 1.6, 'maxTreesPerChunk' => 10000
                        ]
                    ]
                ];
                $encoded = json_encode($newConfig, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
                if ($newConfig['adminPassword'] === '') $error = 'The admin password cannot be blank.';
                elseif ($encoded === false || file_put_contents($configFile, $encoded . PHP_EOL, LOCK_EX) === false) $error = 'Could not save game settings. Check file permissions.';
                else { $config = $newConfig; $adminPassword = $newConfig['adminPassword']; $notice = 'Game settings saved.'; }
            } elseif ($action === 'save-world-settings') {
                $newConfig = $config;
                $worldSettings = $newConfig['world'] ?? [];
                $worldSettings['vegetation'] = [
                    'forestCoverage' => max(0, min(100, (int)($_POST['forestCoverage'] ?? 65))),
                    'forestDensity' => max(0, min(100, (int)($_POST['forestDensity'] ?? 78))),
                    'groveSize' => max(0, min(100, (int)($_POST['groveSize'] ?? 65))),
                    'openCopses' => max(0, min(100, (int)($_POST['openCopses'] ?? 32))),
                    'treeSpacing' => max(1.4, min(8, (float)($_POST['treeSpacing'] ?? 1.6))),
                    'maxTreesPerChunk' => max(300, min(10000, (int)($_POST['maxTreesPerChunk'] ?? 10000)))
                ];
                $newConfig['world'] = $worldSettings;
                $encoded = json_encode($newConfig, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
                if ($encoded === false || file_put_contents($configFile, $encoded . PHP_EOL, LOCK_EX) === false) {
                    $error = 'Could not save world settings. Check file permissions.';
                } else {
                    $config = $newConfig;
                    $notice = 'World settings saved. Reload the game to regenerate the world.';
                }
            } elseif ($action === 'save-item') {
                $submitted = json_decode((string)($_POST['payload'] ?? ''), true);
                $itemId = (string)($_POST['itemId'] ?? '');
                $item = $submitted['item'] ?? null;
                $current = readJsonFile($definitions['items']['file'], ['schemaVersion'=>2,'items'=>[]]);
                if (!is_array($item) || $itemId === '' || (string)($item['id'] ?? '') !== $itemId) {
                    $error = 'The item could not be saved because its information was incomplete.';
                } else {
                    $found = false;
                    foreach ($current['items'] as $index => $existing) {
                        if ((string)($existing['id'] ?? '') === $itemId) {
                            $current['items'][$index] = $item; $found = true; break;
                        }
                    }
                    if (!$found) $current['items'][] = $item;
                    $encoded = json_encode($current, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
                    if ($encoded === false || !writeAdminJsonFile($definitions['items']['file'], $encoded . PHP_EOL)) $error = 'Could not save the item catalog. PHP must have write access to ' . dirname($definitions['items']['file']) . ' (including permission to create and rename files).';
                    else $notice = (string)($item['name'] ?? 'Item') . ' saved successfully.';
                }
            } elseif ($action === 'save-wildlife') {
                $payload = json_decode((string)($_POST['payload'] ?? ''), true);
                $records = $payload['wildlife'] ?? null;
                if (!is_array($records)) {
                    $error = 'The wildlife submission was incomplete. Nothing was changed.';
                } else {
                    $clean = [];
                    $seen = [];
                    foreach ($records as $record) {
                        if (!is_array($record)) continue;
                        $id = preg_replace('/[^a-z0-9_-]/', '', strtolower((string)($record['id'] ?? '')));
                        $name = trim((string)($record['name'] ?? ''));
                        if ($id === '' || $name === '' || isset($seen[$id])) continue;
                        $seen[$id] = true;
                        $list = static function ($value): array {
                            if (!is_array($value)) return [];
                            return array_values(array_unique(array_filter(array_map(
                                static fn($entry) => preg_replace('/[^a-z0-9_-]/', '', strtolower(trim((string)$entry))),
                                $value
                            ), static fn($entry) => $entry !== '')));
                        };
                        $clean[] = [
                            'id' => $id,
                            'name' => $name,
                            'description' => trim((string)($record['description'] ?? '')),
                            'model' => trim((string)($record['model'] ?? '')),
                            'stats' => [
                                'health' => max(1, min(100000, (int)($record['stats']['health'] ?? 10))),
                                'attack' => max(0, min(100000, (int)($record['stats']['attack'] ?? 0))),
                                'defense' => max(0, min(100000, (int)($record['stats']['defense'] ?? 0))),
                                'speed' => max(0, min(100, (float)($record['stats']['speed'] ?? 1))),
                            ],
                            'quantity' => [
                                'min' => max(0, min(10000, (int)($record['quantity']['min'] ?? 1))),
                                'max' => max(0, min(10000, (int)($record['quantity']['max'] ?? 3))),
                            ],
                            'xp' => max(0, min(1000000, (int)($record['xp'] ?? 0))),
                            'aiPersonality' => in_array(($record['aiPersonality'] ?? 'neutral'), ['neutral', 'friendly', 'hostile'], true) ? $record['aiPersonality'] : 'neutral',
                            'landTypes' => $list($record['landTypes'] ?? []),
                            'biomes' => $list($record['biomes'] ?? []),
                            'nocturnal' => !empty($record['nocturnal']),
                            'spawnRate' => max(0, min(100, (float)($record['spawnRate'] ?? 1))),
                            'respawnSeconds' => max(0, min(86400, (int)($record['respawnSeconds'] ?? 300))),
                            'maxPopulation' => max(0, min(100000, (int)($record['maxPopulation'] ?? 20))),
                            'active' => !empty($record['active'])
                        ];
                        $last = array_key_last($clean);
                        if ($clean[$last]['quantity']['max'] < $clean[$last]['quantity']['min']) {
                            $clean[$last]['quantity']['max'] = $clean[$last]['quantity']['min'];
                        }
                    }
                    $encoded = json_encode(['schemaVersion' => 1, 'wildlife' => $clean], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
                    $file = $dataDirectory . '/wildlife.json';
                    if ($encoded === false || !writeAdminJsonFile($file, $encoded . PHP_EOL)) {
                        $error = 'Could not save wildlife definitions. PHP must have write access to ' . $dataDirectory . '.';
                    } else {
                        $notice = 'Wildlife definitions saved successfully.';
                    }
                }
            } elseif (isset($definitions[$action])) {
                $payload = json_decode((string)($_POST['payload'] ?? ''), true);
                $rootKey = $definitions[$action]['root'];
                if (!is_array($payload) || !isset($payload[$rootKey]) || !is_array($payload[$rootKey])) {
                    $error = 'The submitted information was incomplete. Nothing was changed.';
                } else {
                    $encoded = json_encode($payload, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
                    if ($encoded === false || !writeAdminJsonFile($definitions[$action]['file'], $encoded . PHP_EOL)) $error = 'Could not save ' . $definitions[$action]['label'] . '. PHP must have write access to ' . dirname($definitions[$action]['file']) . ' (including permission to create and rename files).';
                    else $notice = $definitions[$action]['label'] . ' saved successfully.';
                }
            }
        }
    }
}
$loggedIn = !empty($_SESSION['swarmlord_admin']);
$csrf = (string)($_SESSION['admin_csrf'] ?? '');
$minionData = readJsonFile($definitions['minion-types']['file'], ['schemaVersion'=>1,'types'=>[]]);
$classData = readJsonFile($definitions['player-classes']['file'], ['schemaVersion'=>1,'classes'=>[]]);
$raceData = readJsonFile($definitions['races']['file'], ['schemaVersion'=>1,'races'=>[]]);
$titleData = readJsonFile($definitions['minion-titles']['file'], ['schemaVersion'=>1,'titles'=>[]]);
$characterData = readJsonFile($definitions['characters']['file'], ['schemaVersion'=>1,'activeCharacterId'=>'','characters'=>[]]);
$itemFile = $definitions['items']['file'];
$itemData = ['schemaVersion' => 1, 'items' => []];
$itemLoadError = '';
if (!is_file($itemFile)) {
    $itemLoadError = 'Catalog file is missing: ' . $itemFile;
} elseif (!is_readable($itemFile)) {
    $itemLoadError = 'Catalog file is not readable by PHP: ' . $itemFile;
} else {
    $itemRaw = file_get_contents($itemFile);
    if ($itemRaw === false) {
        $itemLoadError = 'PHP could not read the catalog file: ' . $itemFile;
    } else {
        $decodedItems = json_decode($itemRaw, true);
        if (!is_array($decodedItems)) {
            $itemLoadError = 'Catalog JSON is invalid: ' . json_last_error_msg() . ' (' . $itemFile . ')';
        } elseif (!isset($decodedItems['items']) || !is_array($decodedItems['items'])) {
            $itemLoadError = 'Catalog JSON does not contain an items array: ' . $itemFile;
        } else {
            $itemData = $decodedItems;
        }
    }
}
$itemDataSource = [
    'file' => $itemFile,
    'exists' => is_file($itemFile),
    'readable' => is_readable($itemFile),
    'bytes' => is_file($itemFile) ? (int)filesize($itemFile) : 0,
    'records' => count($itemData['items']),
    'error' => $itemLoadError
];
$wildlifeData = readJsonFile($dataDirectory . '/wildlife.json', ['schemaVersion'=>1,'wildlife'=>[]]);
$wildlifeModelOptions = [];
$wildlifeModelFiles = glob($root . '/storage/models/*.gltf') ?: [];
foreach ($wildlifeModelFiles as $modelFile) {
    if (!is_file($modelFile)) continue;
    $modelName = pathinfo($modelFile, PATHINFO_FILENAME);
    $wildlifeModelOptions[] = ['label' => preg_replace('/[_-]+/', ' ', $modelName), 'value' => 'storage/models/' . basename($modelFile)];
}
usort($wildlifeModelOptions, static fn($a, $b) => strcasecmp($a['label'], $b['label']));
$config = readJsonFile($configFile, $config);
$game = $config['game'] ?? [];
$world = $config['world'] ?? [];
?>
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>SwarmLord II — Administration</title><link rel="stylesheet" href="admin.css"><link rel="stylesheet" href="items.css">
</head>
<body>
<main class="admin-shell">
<header class="admin-header"><a class="brand" href="../">SWARMLORD <span>II</span></a><div class="header-right"><span>GAME ADMINISTRATION</span><?php if($loggedIn):?><a class="logout" href="?logout=1">Sign out</a><?php endif;?></div></header>
<?php if(!$loggedIn):?>
<section class="login-card"><p class="eyebrow">PRIVATE GAME</p><h1>Administration</h1><?php if($error!==''):?><div class="message error"><?=h($error)?></div><?php endif;?>
<form method="post"><label>Admin password<input type="password" name="password" autocomplete="current-password" required autofocus></label><button type="submit">Sign In</button></form></section>
<?php else:?>
<section class="page-intro"><p class="eyebrow">CONTROL CENTER</p><h1>Game Administration</h1><p>Manage game settings, minion species, evolution stages, and player classes using simple forms.</p></section>
<?php if($error!==''):?><div class="message error"><?=h($error)?></div><?php endif;?><?php if($notice!==''):?><div class="message success"><?=h($notice)?></div><?php endif;?>
<nav class="tabs"><button class="tab active" data-tab="settings" type="button">Game</button><button class="tab" data-tab="world" type="button">World</button><button class="tab" data-tab="minions" type="button">Minions</button><button class="tab" data-tab="races" type="button">Races</button><button class="tab" data-tab="classes" type="button">Classes</button><button class="tab" data-tab="characters" type="button">Characters</button><button class="tab" data-tab="items" type="button">Items</button><button class="tab" data-tab="mobs" type="button">Mobs</button></nav>
<section class="panel active" data-panel="settings"><div class="section-heading"><div><h2>Game</h2><p>Change the private game configuration.</p></div></div>
<form method="post" class="settings-form"><input type="hidden" name="csrf" value="<?=h($csrf)?>"><input type="hidden" name="action" value="save-config">
<div class="form-grid">
<label>Admin password<input name="adminPassword" type="text" value="<?=h((string)($config['adminPassword']??'sundog2'))?>" required></label>
<label>Maximum minions<input name="maxMinions" type="number" min="1" value="<?=h((string)($game['maxMinions']??5000))?>"></label>
<label>Starting minions<input name="initialMinions" type="number" min="0" value="<?=h((string)($game['initialMinions']??100))?>"></label>
<label>Terrain chunk size<input name="chunkSize" type="number" min="1" value="<?=h((string)($world['chunkSize']??128))?>"></label>
<label>Terrain subdivisions<input name="subdivisions" type="number" min="1" value="<?=h((string)($world['subdivisions']??64))?>"></label>
<label>Chunk load radius<input name="loadRadius" type="number" min="1" value="<?=h((string)($world['loadRadius']??4))?>"></label>
<label>Chunk unload radius<input name="unloadRadius" type="number" min="1" value="<?=h((string)($world['unloadRadius']??5))?>"></label>
<label>World seed<input name="seed" type="number" value="<?=h((string)($world['seed']??824731))?>"></label>
</div><div class="form-actions"><span>Settings are saved to the central game configuration.</span><button type="submit">Save Settings</button></div></form></section>
<section class="panel" data-panel="world"><div class="section-heading"><div><h2>World</h2><p>Shape forests, woodland groves, and scattered copses. Changes apply when the world is reloaded.</p></div></div>
<form method="post" class="settings-form"><input type="hidden" name="csrf" value="<?=h($csrf)?>"><input type="hidden" name="action" value="save-world-settings">
<div class="form-grid">
<label>Forest coverage <span class="inline-note">How much land can support broad forest regions (0–100%).</span><input name="forestCoverage" type="range" min="0" max="100" value="<?=h((string)($world['vegetation']['forestCoverage']??65))?>" oninput="this.nextElementSibling.value=this.value+'%'"><output><?=h((string)($world['vegetation']['forestCoverage']??65))?>%</output></label>
<label>Forest density <span class="inline-note">Tree density inside suitable forest regions.</span><input name="forestDensity" type="range" min="0" max="100" value="<?=h((string)($world['vegetation']['forestDensity']??78))?>" oninput="this.nextElementSibling.value=this.value+'%'"><output><?=h((string)($world['vegetation']['forestDensity']??78))?>%</output></label>
<label>Grove size <span class="inline-note">Controls the scale of dense stands and their clearings.</span><input name="groveSize" type="range" min="0" max="100" value="<?=h((string)($world['vegetation']['groveSize']??65))?>" oninput="this.nextElementSibling.value=this.value+'%'"><output><?=h((string)($world['vegetation']['groveSize']??65))?>%</output></label>
<label>Open-land copses <span class="inline-note">Small tree groups in grassland and meadow.</span><input name="openCopses" type="range" min="0" max="100" value="<?=h((string)($world['vegetation']['openCopses']??32))?>" oninput="this.nextElementSibling.value=this.value+'%'"><output><?=h((string)($world['vegetation']['openCopses']??32))?>%</output></label>
<label>Average tree spacing <span class="inline-note">Wider spacing reduces total trees and visual crowding.</span><input name="treeSpacing" type="number" min="1.4" max="8" step="0.1" value="<?=h((string)($world['vegetation']['treeSpacing']??1.6))?>"></label>
<label>Maximum trees per chunk<input name="maxTreesPerChunk" type="number" min="300" max="10000" step="100" value="<?=h((string)($world['vegetation']['maxTreesPerChunk']??10000))?>"></label>
</div><div class="form-actions"><span>Vegetation settings are seed-stable. Reloading rebuilds the affected chunk cache.</span><button type="submit">Save World Settings</button></div></form></section>
<section class="panel" data-panel="minions"><div class="section-heading"><div><h2>Minions</h2><p>Each type represents a species. Add stages and define how each stage evolves.</p></div><button type="button" class="add-button" id="add-type">＋ Add Minion Type</button></div>
<form method="post" class="data-form" data-kind="minion-types"><input type="hidden" name="csrf" value="<?=h($csrf)?>"><input type="hidden" name="action" value="minion-types"><input type="hidden" name="payload">
<div class="preview-help">Rotate previews by dragging. Scroll to zoom.</div><div id="type-list" class="card-list"></div><div class="form-actions sticky-actions"><span>Changes are written to the minion definitions.</span><button type="submit">Save Minion Types</button></div></form><div class="section-heading" style="margin-top:28px"><div><h2>Minion Leadership Titles</h2><p>Select a minion type, then define its three leadership titles.</p></div></div><form method="post" class="data-form" data-kind="minion-titles"><input type="hidden" name="csrf" value="<?=h($csrf)?>"><input type="hidden" name="action" value="minion-titles"><input type="hidden" name="payload"><div class="title-add-bar"><label class="field">TYPE<select id="title-type-select"></select></label><button type="button" class="add-button" id="add-title-set">Add Titles</button></div><div id="title-list" class="title-table"></div><div class="form-actions sticky-actions"><span>Leadership titles are saved with minion title definitions.</span><button type="submit">Save Minion Titles</button></div></form></section>
<section class="panel" data-panel="races"><div class="section-heading"><div><h2>Playable Races</h2><p>Define player species, descriptions, racial stat adjustments (including starting mana), traits, and visual profiles. Racial mana is the character's starting baseline; the class defines how much mana is gained per level.</p></div><button type="button" class="add-button" id="add-race">＋ Add Race</button></div><form method="post" class="data-form" data-kind="races"><input type="hidden" name="csrf" value="<?=h($csrf)?>"><input type="hidden" name="action" value="races"><input type="hidden" name="payload"><div id="race-list" class="card-list"></div><div class="form-actions sticky-actions"><span>Race definitions are templates; characters store their selected race and class separately.</span><button type="submit">Save Races</button></div></form></section>
<section class="panel" data-panel="classes"><div class="section-heading"><div><h2>Classes</h2><p>Define class progression, including mana gained per level, starting species and stage, starting group size, and unlocked species.</p></div><button type="button" class="add-button" id="add-class">＋ Add Player Class</button></div>
<form method="post" class="data-form" data-kind="player-classes"><input type="hidden" name="csrf" value="<?=h($csrf)?>"><input type="hidden" name="action" value="player-classes"><input type="hidden" name="payload">
<div id="class-list" class="card-list"></div><div class="form-actions sticky-actions"><span>Changes are written to the player class definitions.</span><button type="submit">Save Player Classes</button></div></form></section>

<section class="panel" data-panel="characters"><div class="section-heading"><div><h2>Player Characters</h2><p>Each character combines one playable race and one player class, with individual progression and starting minion groups.</p></div><button type="button" class="add-button" id="add-character">＋ Add Character</button></div><form method="post" class="data-form" data-kind="characters"><input type="hidden" name="csrf" value="<?=h($csrf)?>"><input type="hidden" name="action" value="characters"><input type="hidden" name="payload"><div id="character-list" class="card-list"></div><div class="form-actions sticky-actions"><span>Choose one active test character. Character records are saved separately from class templates.</span><button type="submit">Save Characters</button></div></form></section>
<section class="panel" data-panel="items">
<?php if ($itemLoadError !== '' || count($itemData['items']) === 0): ?><div class="message error" role="alert"><?=h($itemLoadError !== '' ? $itemLoadError : 'The server-loaded catalog contains zero records. File: ' . $itemFile . ' | Bytes: ' . (string)$itemDataSource['bytes'])?></div><?php endif; ?>
<div class="section-heading"><div><h2>Item Catalog</h2><p>Manage outfits now, with weapons, armor, accessories, and other gear supported by the same catalog.</p></div><button type="button" class="add-button" id="add-item">＋ Add Item</button></div>
<form method="post" class="items-form" id="items-form"><input type="hidden" name="csrf" value="<?=h($csrf)?>"><input type="hidden" name="action" value="save-item"><input type="hidden" name="itemId"><input type="hidden" name="payload">
<div class="items-toolbar"><label class="field">Search items<input type="search" id="item-search" placeholder="Search name, type, or description"></label><label class="field">Category<select id="item-category"><option value="">All Items</option><option value="outfit">Outfits</option><option value="weapon">Weapons</option><option value="armor">Armor</option><option value="accessory">Accessories</option><option value="gear">Other Gear</option></select></label></div>
<div id="items-list" class="items-list"></div></form></section>
<section class="panel" data-panel="mobs"><div class="section-heading"><div><h2>Mobs</h2><p>Manage the non-player inhabitants of the world. Choose a group below to begin.</p></div></div><nav class="subtabs" aria-label="Mob categories"><button class="subtab" data-mob-tab="monsters" type="button">Monsters</button><button class="subtab active" data-mob-tab="wildlife" type="button">Wildlife</button><button class="subtab" data-mob-tab="townsfolk" type="button">Townsfolk</button></nav><section class="mob-subpanel" data-mob-panel="monsters"><div class="mob-empty-state"><h3>Monsters</h3><p>Monster definitions and encounter behavior will be managed here.</p></div></section><section class="mob-subpanel active" data-mob-panel="wildlife"><div class="section-heading"><div><h3>Wildlife Critters</h3><p>Define animals that populate open areas, including their model, stats, habitat, activity, and population behavior.</p></div><button type="button" class="add-button" id="add-wildlife">＋ Add Critter</button></div><form method="post" class="data-form wildlife-form" data-kind="wildlife"><input type="hidden" name="csrf" value="<?=h($csrf)?>"><input type="hidden" name="action" value="save-wildlife"><input type="hidden" name="payload"><div id="wildlife-list" class="wildlife-list"></div><div class="form-actions sticky-actions"><span>Saved to data/wildlife.json. Spawn settings are definitions for the future map spawner.</span><button type="submit">Save Wildlife</button></div></form></section><section class="mob-subpanel" data-mob-panel="townsfolk"><div class="mob-empty-state"><h3>Townsfolk</h3><p>Non-player characters, roles, and town populations will be managed here.</p></div></section></section>
<script type="application/json" id="wildlife-data"><?=json_encode($wildlifeData, JSON_HEX_TAG|JSON_HEX_AMP|JSON_HEX_APOS|JSON_HEX_QUOT)?></script>
<script type="application/json" id="wildlife-model-options"><?=json_encode($wildlifeModelOptions, JSON_HEX_TAG|JSON_HEX_AMP|JSON_HEX_APOS|JSON_HEX_QUOT)?></script>
<script type="application/json" id="items-data"><?=json_encode($itemData, JSON_HEX_TAG|JSON_HEX_AMP|JSON_HEX_APOS|JSON_HEX_QUOT)?></script>
<script type="application/json" id="items-source-data"><?=json_encode($itemDataSource, JSON_HEX_TAG|JSON_HEX_AMP|JSON_HEX_APOS|JSON_HEX_QUOT)?></script>
<script type="application/json" id="character-data"><?=json_encode($characterData, JSON_HEX_TAG|JSON_HEX_AMP|JSON_HEX_APOS|JSON_HEX_QUOT)?></script>
<script type="application/json" id="minion-data"><?=json_encode($minionData, JSON_HEX_TAG|JSON_HEX_AMP|JSON_HEX_APOS|JSON_HEX_QUOT)?></script>
<script type="application/json" id="title-data"><?=json_encode($titleData, JSON_HEX_TAG|JSON_HEX_AMP|JSON_HEX_APOS|JSON_HEX_QUOT)?></script>
<script type="application/json" id="race-data"><?=json_encode($raceData, JSON_HEX_TAG|JSON_HEX_AMP|JSON_HEX_APOS|JSON_HEX_QUOT)?></script>
<script type="application/json" id="class-data"><?=json_encode($classData, JSON_HEX_TAG|JSON_HEX_AMP|JSON_HEX_APOS|JSON_HEX_QUOT)?></script>
<?php endif;?>
<footer>SwarmLord II · Administration</footer></main>
<script type="importmap">{"imports":{"three":"/swarmlord2/node_modules/three/build/three.module.js","three/addons/":"/swarmlord2/node_modules/three/examples/jsm/"}}</script>
<script src="items-error.js"></script><script type="module" src="admin.js"></script><script type="module" src="items.js"></script>
</body></html>