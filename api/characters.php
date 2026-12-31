<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');

$dataFile = dirname(__DIR__) . '/data/characters.json';

function respond(int $status, array $payload): never
{
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_SLASHES);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    if (!is_file($dataFile) || !is_readable($dataFile)) {
        respond(500, ['success' => false, 'error' => 'Character database is unavailable.']);
    }
    readfile($dataFile);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    header('Allow: GET, POST');
    respond(405, ['success' => false, 'error' => 'Method not allowed.']);
}

$input = json_decode((string)file_get_contents('php://input'), true);
if (!is_array($input)) {
    respond(400, ['success' => false, 'error' => 'Invalid character request.']);
}

if (($input['action'] ?? '') === 'update-equipment') {
    $characterId = trim((string)($input['characterId'] ?? ''));
    if ($characterId === '' || !is_array($input['inventory'] ?? null) || !is_array($input['equipment'] ?? null)) {
        respond(422, ['success' => false, 'error' => 'Character ID, inventory, or equipment is invalid.']);
    }
    if (!is_file($dataFile) || !is_readable($dataFile) || !is_writable(dirname($dataFile))) {
        respond(500, ['success' => false, 'error' => 'Character database is unavailable or not writable.']);
    }
    $current = json_decode((string)file_get_contents($dataFile), true);
    if (!is_array($current) || !is_array($current['characters'] ?? null)) {
        respond(500, ['success' => false, 'error' => 'Character database contains invalid JSON.']);
    }
    $found = false;
    foreach ($current['characters'] as &$existing) {
        if (($existing['id'] ?? '') !== $characterId) continue;
        $existing['inventory'] = array_values($input['inventory']);
        $existing['equipment'] = $input['equipment'];
        $found = true;
        break;
    }
    unset($existing);
    if (!$found) respond(404, ['success' => false, 'error' => 'Character was not found.']);
    $encoded = json_encode($current, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
    if ($encoded === false) respond(500, ['success' => false, 'error' => 'Character data could not be encoded.']);
    $temp = tempnam(dirname($dataFile), '.characters-');
    if ($temp === false) respond(500, ['success' => false, 'error' => 'Could not create a character database save file.']);
    $payload = $encoded . PHP_EOL;
    $written = file_put_contents($temp, $payload, LOCK_EX);
    if ($written === false || $written !== strlen($payload)) {
        @unlink($temp);
        respond(500, ['success' => false, 'error' => 'Character data could not be written.']);
    }
    @chmod($temp, 0664);
    if (!@rename($temp, $dataFile)) {
        @unlink($temp);
        respond(500, ['success' => false, 'error' => 'Character database could not be replaced.']);
    }
    respond(200, ['success' => true, 'characterId' => $characterId]);
}

if (($input['action'] ?? '') !== 'create' || !is_array($input['character'] ?? null)) {
    respond(400, ['success' => false, 'error' => 'Invalid character request.']);
}

$character = $input['character'];
$id = trim((string)($character['id'] ?? ''));
$name = trim((string)($character['name'] ?? ''));
$raceId = trim((string)($character['raceId'] ?? ''));
$classId = trim((string)($character['classId'] ?? ''));

if (!preg_match('/^player-[a-zA-Z0-9-]{6,80}$/', $id) || $name === '' || $raceId === '' || $classId === '') {
    respond(422, ['success' => false, 'error' => 'Character name, race, class, or identifier is invalid.']);
}
$character['name'] = substr($name, 0, 128);
$character['inventory'] = is_array($character['inventory'] ?? null) ? array_values($character['inventory']) : [];
$character['equipment'] = is_array($character['equipment'] ?? null) ? $character['equipment'] : [];

if (!is_file($dataFile) || !is_readable($dataFile) || !is_writable(dirname($dataFile))) {
    respond(500, ['success' => false, 'error' => 'Character database directory is not writable by PHP.']);
}
$current = json_decode((string)file_get_contents($dataFile), true);
if (!is_array($current) || !is_array($current['characters'] ?? null)) {
    respond(500, ['success' => false, 'error' => 'Character database contains invalid JSON.']);
}
foreach ($current['characters'] as $existing) {
    if (($existing['id'] ?? '') === $id) {
        respond(409, ['success' => false, 'error' => 'That character already exists.']);
    }
}

$current['schemaVersion'] = 1;
$current['characters'][] = $character;
$current['activeCharacterId'] = $id;
$encoded = json_encode($current, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
if ($encoded === false) {
    respond(500, ['success' => false, 'error' => 'Character data could not be encoded.']);
}
$temp = tempnam(dirname($dataFile), '.characters-');
if ($temp === false) {
    respond(500, ['success' => false, 'error' => 'Could not create a character database save file.']);
}
$written = file_put_contents($temp, $encoded . PHP_EOL, LOCK_EX);
if ($written === false || $written !== strlen($encoded . PHP_EOL)) {
    @unlink($temp);
    respond(500, ['success' => false, 'error' => 'Character data could not be written.']);
}
@chmod($temp, 0664);
if (!@rename($temp, $dataFile)) {
    @unlink($temp);
    respond(500, ['success' => false, 'error' => 'Character database could not be replaced.']);
}

respond(201, ['success' => true, 'characterId' => $id]);
