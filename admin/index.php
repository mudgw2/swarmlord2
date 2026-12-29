<?php
declare(strict_types=1);

session_start();

$configFile = dirname(__DIR__) . '/config.json';
$config = [];
if (is_file($configFile)) {
    $configContent = file_get_contents($configFile);
    $decodedConfig = $configContent === false ? null : json_decode($configContent, true);
    if (is_array($decodedConfig)) $config = $decodedConfig;
}
$adminPassword = (string) ($config['adminPassword'] ?? 'sundog2');
$dataDirectory = dirname(__DIR__) . '/data';
$definitions = [
    'minion-types' => ['file' => $dataDirectory . '/minion-types.json', 'label' => 'Minion Types & Stages'],
    'player-classes' => ['file' => $dataDirectory . '/player-classes.json', 'label' => 'Player Classes']
];

function h(string $value): string {
    return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function loadDefinition(string $file): string {
    if (!is_file($file)) return "{}\n";
    $content = file_get_contents($file);
    return $content === false ? "{}\n" : $content;
}

$error = '';
$notice = '';
$loggedIn = !empty($_SESSION['swarmlord_admin']);

if (isset($_GET['logout'])) {
    $_SESSION = [];
    session_destroy();
    header('Location: index.php');
    exit;
}

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if ($adminPassword === '') {
        $error = 'Admin password is missing from config.json. Set adminPassword in the root config.json file.';
    } elseif (!$loggedIn && isset($_POST['password'])) {
        if (hash_equals($adminPassword, (string) $_POST['password'])) {
            session_regenerate_id(true);
            $_SESSION['swarmlord_admin'] = true;
            $_SESSION['admin_csrf'] = bin2hex(random_bytes(32));
            $loggedIn = true;
            header('Location: index.php');
            exit;
        }
        $error = 'The password was not accepted.';
    } elseif ($loggedIn) {
        $token = (string) ($_POST['csrf'] ?? '');
        if (!hash_equals((string) ($_SESSION['admin_csrf'] ?? ''), $token)) {
            $error = 'Your session token expired. Reload the page and try again.';
        } else {
            $key = (string) ($_POST['definition'] ?? '');
            if (!isset($definitions[$key])) {
                $error = 'Unknown definition set.';
            } else {
                $json = (string) ($_POST['json'] ?? '');
                json_decode($json, true);
                if (json_last_error() !== JSON_ERROR_NONE || !is_array(json_decode($json, true))) {
                    $error = 'Invalid JSON: ' . json_last_error_msg();
                } else {
                    $decoded = json_decode($json, true);
                    $requiredKey = $key === 'minion-types' ? 'types' : 'classes';
                    if (!isset($decoded[$requiredKey]) || !is_array($decoded[$requiredKey])) {
                        $error = 'The JSON must contain a "' . $requiredKey . '" array.';
                    } else {
                        $encoded = json_encode($decoded, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
                        if ($encoded === false || file_put_contents($definitions[$key]['file'], $encoded . PHP_EOL, LOCK_EX) === false) {
                            $error = 'Could not write the definition file. Check Apache write permissions on /data.';
                        } else {
                            $notice = $definitions[$key]['label'] . ' saved.';
                        }
                    }
                }
            }
        }
    }
}

$loggedIn = !empty($_SESSION['swarmlord_admin']);
$csrf = (string) ($_SESSION['admin_csrf'] ?? '');
?>
<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>SwarmLord II — Administration</title>
    <link rel="stylesheet" href="admin.css">
</head>
<body>
<main class="admin-shell">
    <header class="admin-header">
        <a class="brand" href="../">SWARMLORD <span>II</span></a>
        <div class="header-right">
            <span>GAME ADMINISTRATION</span>
            <?php if ($loggedIn): ?><a class="logout" href="?logout=1">Sign out</a><?php endif; ?>
        </div>
    </header>

    <?php if (!$loggedIn): ?>
        <section class="login-card">
            <p class="eyebrow">SECURE ACCESS</p>
            <h1>Administration</h1>
            <?php if ($adminPassword === ''): ?>
                <div class="message error">Admin password is missing from <code>config.json</code>. Set <code>adminPassword</code> in the project root config file.</div>
            <?php endif; ?>
            <?php if ($error !== ''): ?><div class="message error"><?= h($error) ?></div><?php endif; ?>
            <form method="post">
                <label>Admin password<input type="password" name="password" autocomplete="current-password" required></label>
                <button type="submit" <?= $adminPassword === '' ? 'disabled' : '' ?>>Sign In</button>
            </form>
        </section>
    <?php else: ?>
        <section class="page-intro">
            <p class="eyebrow">CONTENT CONFIGURATION</p>
            <h1>Game Definitions</h1>
            <p>These definitions are stored as lightweight JSON. Editing them does not add per-frame work to the game renderer.</p>
        </section>
        <?php if ($error !== ''): ?><div class="message error"><?= h($error) ?></div><?php endif; ?>
        <?php if ($notice !== ''): ?><div class="message success"><?= h($notice) ?></div><?php endif; ?>
        <nav class="tabs" aria-label="Definition sections">
            <button type="button" class="tab active" data-tab="minion-types">Minion Types & Stages</button>
            <button type="button" class="tab" data-tab="player-classes">Player Classes</button>
        </nav>
        <?php foreach ($definitions as $key => $definition): ?>
            <section class="editor-panel <?= $key === 'minion-types' ? 'active' : '' ?>" data-panel="<?= h($key) ?>">
                <div class="editor-heading">
                    <div><h2><?= h($definition['label']) ?></h2><p>Structured JSON definitions · saved to <code>/data/<?= h($key) ?>.json</code></p></div>
                    <span class="status-pill">SERVER DATA</span>
                </div>
                <form method="post" class="definition-form">
                    <input type="hidden" name="csrf" value="<?= h($csrf) ?>">
                    <input type="hidden" name="definition" value="<?= h($key) ?>">
                    <textarea name="json" spellcheck="false" aria-label="<?= h($definition['label']) ?> JSON"><?= h(loadDefinition($definition['file'])) ?></textarea>
                    <div class="editor-actions"><span>Changes are validated as JSON before saving.</span><button type="submit">Save Definitions</button></div>
                </form>
            </section>
        <?php endforeach; ?>
    <?php endif; ?>
    <footer>SwarmLord II · Administration foundation</footer>
</main>
<script>
document.querySelectorAll('[data-tab]').forEach(button => {
    button.addEventListener('click', () => {
        document.querySelectorAll('[data-tab]').forEach(item => item.classList.toggle('active', item === button));
        document.querySelectorAll('[data-panel]').forEach(panel => panel.classList.toggle('active', panel.dataset.panel === button.dataset.tab));
    });
});
</script>
</body>
</html>
