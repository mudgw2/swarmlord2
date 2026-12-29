# SwarmLord II — Isometric Prototype

SwarmLord II is an independent application. Its runtime JavaScript, CSS, data, and vendor dependencies are served from this project directory only. It contains no reference to `/swarmlord/`.

## Install

1. Extract this directory as `/var/www/html/swarmlord2/`.
2. Install the pinned local Three.js dependency once:

   ```bash
   cd /var/www/html/swarmlord2
   bash tools/install-three.sh
   ```

   This downloads Three.js r170 from the official npm package and places it inside this project at:

   `assets/vendor/three/0.170.0/build/three.module.js`

   The server needs outbound network access for this one-time download. After installation, the game runs using only local project files; it does not load libraries from a CDN or from the original SwarmLord directory.

3. Open `http://your-server/swarmlord2/`.

If the server cannot access the internet, download the official `three` npm package version `0.170.0` on another machine and copy only `package/build/three.module.js` to the exact destination above.

## Current prototype

- Orthographic isometric camera.
- Procedural low-poly terrain generated from a 2D grid.
- Procedural paths, trees, and rocks.
- Controllable placeholder 3D commander.
- Instanced minion population test: 100 through 5,000.
- WASD / arrow-key movement and mouse-wheel zoom.
- FPS display.

## Controls

- WASD or arrow keys: move.
- Mouse wheel: zoom.
- Army buttons: change the instanced minion test population.

## Technical note

The minion population test uses one `THREE.InstancedMesh`. It is a rendering stress test, not yet the final minion AI, combat, rank, or formation system. The terrain is currently a single procedural test area; chunk streaming and persistent world data are planned next.
