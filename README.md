# SwarmLord II

SwarmLord II is an independent browser-based game. JavaScript dependencies are installed locally in this project and served by Apache; the game does not load runtime libraries from a CDN.

## Requirements

- PHP 8.2 or newer with the usual JSON/session support used by the admin interface.
- Node.js 20 LTS or newer and npm 10 or newer for dependency installation only.
- Apache (or another static/PHP web server) configured to serve this directory.

Node.js is not required to run the game after the dependencies have been installed. Apache serves the browser modules directly from the local `node_modules` directory.

## Install

1. Place this directory at `/var/www/html/swarmlord2/`.
2. From the project root, install the pinned runtime dependencies:

   ```bash
   cd /var/www/html/swarmlord2
   bash tools/install-dependencies.sh
   ```

   The script installs the exact direct dependency versions in `package.json` and creates/updates `package-lock.json`. Commit the generated lockfile to Git after the first install. Once that lockfile is committed, clean deployments should use `npm ci --omit=dev --no-audit --no-fund` (the installer automatically uses `npm ci` when a lockfile exists).

3. Ensure Apache can read the installed `node_modules` files.
4. Open `http://your-server/swarmlord2/`.

The dependencies are local. The browser import map resolves Three.js and its example add-ons from the same installed package, while Rapier and Yuka are imported from the project-local dependency directory. No Node.js server process is needed in production.

## Dependencies

The versions are pinned exactly in `package.json`:

- `three` 0.170.0 — rendering and post-processing add-ons.
- `@dimforge/rapier3d-compat` 0.21.0 — physics library.
- `yuka` 0.7.8 — steering and entity behaviors.
- `idb` 8.0.4 — promise-based IndexedDB access for persistent generated-world chunk snapshots.
- `lru-cache` 11.6.8 — bounded in-memory cache for recently used decoded chunk snapshots.

The chunk cache is scoped by generator version, world seed and chunk dimensions. IndexedDB access is asynchronous and must stay outside the animation/render loop. Workbox is a separate asset-network cache; it does not replace storage for procedurally generated world data.

Do not install a second copy of Three.js under a separate vendor directory. All game modules should resolve the same root `node_modules/three` package to avoid duplicate Three.js instances and incompatible object types.

## Current prototype

- Orthographic isometric camera.
- Procedural terrain, vegetation, water and streamed world chunks.
- Instanced minion rendering and population testing up to 5,000 units.
- Wildlife, basic swarm movement and attack commands.
- Admin-controlled world generation settings.

## Controls

- WASD / arrow keys: move.
- Mouse wheel: zoom.
- Army buttons: change the minion test population.
- Left-click: select a minion, attack wildlife, or move the swarm.

## Troubleshooting

If the browser reports a 404 for a module under `/node_modules/`, confirm the install script completed successfully and that Apache is allowed to serve JavaScript files from that directory. If a package install fails, check Node/npm versions and outbound access to the npm registry, then rerun the installer.
