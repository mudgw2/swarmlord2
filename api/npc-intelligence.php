<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');

function npcRespond(int $status, array $payload): never
{
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_SLASHES);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    header('Allow: POST');
    npcRespond(405, ['success' => false, 'error' => 'Method not allowed.']);
}

$origin = (string)($_SERVER['HTTP_ORIGIN'] ?? '');
$host = (string)($_SERVER['HTTP_HOST'] ?? '');
if ($origin === '' || $host === '' || !hash_equals(strtolower($host), strtolower((string)parse_url($origin, PHP_URL_HOST)))) {
    npcRespond(403, ['success' => false, 'error' => 'Same-origin request required.']);
}

session_start();
if (empty($_SESSION['swarmlord_admin'])) {
    npcRespond(403, ['success' => false, 'error' => 'Administrator session required for the experimental NPC intelligence pilot.']);
}

$now = time();
$lastRequest = (int)($_SESSION['npc_ai_last_request'] ?? 0);
if ($now - $lastRequest < 8) {
    header('Retry-After: 8');
    npcRespond(429, ['success' => false, 'error' => 'NPC intelligence is rate limited.']);
}
$_SESSION['npc_ai_last_request'] = $now;

$raw = file_get_contents('php://input');
if ($raw === false || strlen($raw) > 2048) {
    npcRespond(413, ['success' => false, 'error' => 'Request is too large.']);
}
$input = json_decode($raw, true);
if (!is_array($input)
    || ($input['species'] ?? '') !== 'wolf'
    || ($input['personality'] ?? '') !== 'hostile'
    || !in_array($input['currentState'] ?? '', ['wander', 'investigate', 'pursue', 'attack', 'flee'], true)
    || !is_numeric($input['distance'] ?? null)
    || !is_numeric($input['healthRatio'] ?? null)
    || !is_bool($input['playerApproaching'] ?? null)
    || !is_bool($input['playerArmed'] ?? null)
) {
    npcRespond(422, ['success' => false, 'error' => 'Invalid wolf decision context.']);
}

$distance = (float)$input['distance'];
$healthRatio = (float)$input['healthRatio'];
if (!is_finite($distance) || $distance < 2.8 || $distance > 26
    || !is_finite($healthRatio) || $healthRatio < 0 || $healthRatio > 1
) {
    npcRespond(422, ['success' => false, 'error' => 'Wolf decision context is outside allowed limits.']);
}

$schema = [
    'type' => 'object',
    'properties' => [
        'behavior' => ['type' => 'string', 'enum' => ['wander', 'investigate', 'pursue', 'attack', 'flee']],
        'aggression' => ['type' => 'number', 'minimum' => 0, 'maximum' => 1]
    ],
    'required' => ['behavior', 'aggression'],
    'additionalProperties' => false
];
$context = [
    'species' => 'wolf',
    'personality' => 'hostile territorial predator',
    'current_state' => $input['currentState'],
    'player_distance' => round($distance, 1),
    'health_ratio' => round($healthRatio, 2),
    'player_approaching' => $input['playerApproaching'],
    'player_armed' => $input['playerArmed']
];
$body = json_encode([
    'model' => 'local-wolf',
    'temperature' => 0.25,
    'max_tokens' => 80,
    'messages' => [
        ['role' => 'system', 'content' => 'You control one territorial wolf in a fantasy game. Choose a cautious, plausible immediate behavior. A wounded wolf may flee. Attack only when the player is very close. Return only the requested JSON.'],
        ['role' => 'user', 'content' => json_encode($context, JSON_UNESCAPED_SLASHES)]
    ],
    'response_format' => [
        'type' => 'json_schema',
        'json_schema' => ['name' => 'wolf_decision', 'strict' => true, 'schema' => $schema]
    ]
]);
if ($body === false) npcRespond(500, ['success' => false, 'error' => 'Could not encode model request.']);

$curl = curl_init('http://127.0.0.1:9931/v1/chat/completions');
curl_setopt_array($curl, [
    CURLOPT_POST => true,
    CURLOPT_POSTFIELDS => $body,
    CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'Accept: application/json'],
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_CONNECTTIMEOUT => 2,
    CURLOPT_TIMEOUT => 6
]);
$response = curl_exec($curl);
$status = (int)curl_getinfo($curl, CURLINFO_HTTP_CODE);
$curlError = curl_error($curl);
curl_close($curl);

if (!is_string($response) || $status < 200 || $status >= 300) {
    error_log('NPC intelligence model request failed: HTTP ' . $status . ' ' . $curlError);
    npcRespond(503, ['success' => false, 'error' => 'Local NPC intelligence is temporarily unavailable.']);
}
$result = json_decode($response, true);
$content = $result['choices'][0]['message']['content'] ?? null;
$decision = is_string($content) ? json_decode($content, true) : null;
if (!is_array($decision)
    || !in_array($decision['behavior'] ?? '', ['wander', 'investigate', 'pursue', 'attack', 'flee'], true)
    || !is_numeric($decision['aggression'] ?? null)
    || (float)$decision['aggression'] < 0
    || (float)$decision['aggression'] > 1
) {
    npcRespond(502, ['success' => false, 'error' => 'Local model returned an invalid decision.']);
}
npcRespond(200, ['success' => true, 'decision' => [
    'behavior' => $decision['behavior'],
    'aggression' => (float)$decision['aggression']
]]);
