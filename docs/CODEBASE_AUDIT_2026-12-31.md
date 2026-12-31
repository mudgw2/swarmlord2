# SwarmLord II — Deep Codebase Audit

**Audit date:** 2026-12-31  
**Audited branch:** `feature/dark-elf-model-recovery-clean`  
**Audited commit:** `ff260db14e7b0964142b23a6f067c71c2b7f933d`  
**Backup ref:** `backup/2026-12-31-pre-audit`  
**Review type:** Source-level static review of the tracked GitHub repository. No production files or game assets were modified by this audit.

---

## 1. Executive summary

The project has a substantial working foundation: deterministic world generation, streamed chunks, a persistent chunk-snapshot cache, instanced minion rendering, local dependency delivery, character progression, equipment persistence, and the first working character/outfit/weapon integrations. The recent rendering work also appears to have addressed the previous performance bottleneck; the reported 144 FPS result is consistent with the focus on chunk visibility, lazy wildlife activation, and render diagnostics.

The most important findings are not visual or performance defects. They are security and data-integrity issues around configuration exposure and the character API.

### Priority overview

| Priority | Finding | Impact |
|---|---|---|
| **Critical** | The tracked configuration contains an administrator credential and is fetched by browser JavaScript. | Treat the credential as exposed; an unauthenticated visitor can retrieve it. |
| **High** | Character creation and equipment updates are writable through the public API without authentication or ownership checks. | A remote caller can create records and replace another character's inventory/equipment. |
| **High** | The API exposes the complete character database through GET. | Character data is readable without a session or account boundary. |
| **Medium** | Item deletion in the admin UI is only a client-side array change; the server save action has no delete operation. | A deletion can appear successful but return after reload. |
| **Medium** | Outfit integration assumes compatible animation track names across two independently rigged skeletons. | The outfit can fail to follow attacks even while locomotion appears correct. |
| **Medium** | Outfit loading has incomplete failure cleanup and a rejected-load promise is retained. | A failed load can leave an orphaned scene object or prevent a retry until page reload. |
| **Medium** | Main gameplay orchestration remains concentrated in a 6,109-line `js/main.js`. | Changes to combat, equipment, world streaming, and input have a large regression surface. |
| **Low** | README controls no longer match the implemented mouse controls. | Documentation gives players incorrect instructions. |

**Recommendation:** Address the credential exposure and API write authorization before expanding the game to a wider audience. Keep the current rendering and outfit behavior stable while doing that work; do not combine security remediation with speculative graphics or asset changes.

---

## 2. Backup and repository snapshot

A backup branch was created before this report was added:

- **Backup branch:** `backup/2026-12-31-pre-audit`
- **Backup commit:** `ff260db14e7b0964142b23a6f067c71c2b7f933d`
- **Working branch at audit start:** `feature/dark-elf-model-recovery-clean`
- **Working branch head at audit start:** `ff260db14e7b0964142b23a6f067c71c2b7f933d`

The recursive Git tree contained **1,925 tracked files** (approximately **1.56 GiB** of uncompressed tracked file content) and 2,053 total tree entries. The repository is public.

This is a Git-tracked repository snapshot. It does **not** include untracked files, ignored files, server-only configuration, live character data that differs from Git, Apache/PHP settings, or other files that exist only on the server. Those require a separate server-side backup and were not accessible through the repository review.

The backup branch intentionally remains at the pre-report commit. The audit report is being added to the working feature branch only, so the backup remains a clean rollback point.

---

## 3. Critical security findings

### 3.1 Administrator credential is exposed to the browser

**Evidence**
- `config.json:2` stores the administrator credential in the tracked project configuration.
- `js/main.js:43` fetches `../config.json` from the browser.
- `admin/index.php:14` reads the same credential directly for login validation and also has a fallback credential.
- The authenticated settings form renders the administrator password in a normal text input (not a password input).

**Why this matters**

The repository is public, and the game itself fetches the configuration file from the web server. This means the credential is not merely present in a server-side file: it is committed to a public repository and requested by every game client that loads configuration. Anyone able to access the deployed configuration can retrieve it without logging in. Hiding the value in the admin page would not solve the browser-fetch exposure.

**Recommended remediation**
1. Treat the currently committed credential as compromised and rotate it.
2. Move authentication secrets out of the public web root and out of tracked source/configuration.
3. Keep only non-secret gameplay settings in the browser-readable configuration.
4. Store a password hash server-side and verify with PHP's password-hashing API.
5. Remove the password value from the admin settings page; provide a blank “change password” flow instead.
6. Review Git history and deployment copies when removing the exposed secret. A new commit alone does not erase an old public commit.

This finding is intentionally not changed as part of the audit. Credential rotation and deployment configuration need to be coordinated so the admin login is not accidentally locked out.

### 3.2 Public character API permits unauthenticated writes

**Evidence**
- `api/characters.php:16-21` returns the character database for GET requests.
- `api/characters.php:34-71` accepts `update-equipment` and replaces the selected character's inventory and equipment.
- `api/characters.php:74-126` accepts character creation and writes the new record.
- No authentication, session validation, ownership validation, or request signature is checked in these write paths.

**Why this matters**

Any caller who can reach this endpoint can submit a character ID and arbitrary inventory/equipment arrays. The endpoint does not establish that the caller owns the character or is an administrator. The create route also accepts a caller-supplied character object and does not validate the submitted race/class against the server's current definitions.

The atomic temporary-file-and-rename write pattern helps avoid partially written JSON, but it does not provide authorization. It also does not serialize the entire read-modify-write transaction: simultaneous requests can read the same old file and the last rename can overwrite another request's changes.

**Recommended remediation**
1. Define the intended access model: private single-player deployment, shared game with accounts, or admin-managed characters.
2. Require an authenticated session or a per-character ownership token for all writes.
3. Keep public character creation separate from privileged character updates.
4. Validate allowed fields, race IDs, class IDs, item IDs, equipment slots, and inventory limits server-side.
5. Add rate limiting and request-size limits.
6. Protect the full read-modify-write operation with a database transaction or a lock covering the source data, not only the temporary file.
7. Decide deliberately which character fields are safe to expose through GET; return only the required public projection if the data becomes multi-user.

---

## 4. Admin and data-integrity findings

### 4.1 Admin authentication needs hardening

The admin page does regenerate the session ID after a successful login and issues a CSRF token for authenticated POST actions. Those are good foundations.

Remaining concerns:
- Password verification is against a plaintext configuration value rather than a password hash.
- There is no visible login throttling or lockout.
- Session cookie parameters are not explicitly configured for Secure, HttpOnly, and an intentional SameSite policy.
- Logout is triggered through a GET query parameter.
- The configuration save path writes directly to the live file, while the JSON data helper uses a temporary file and rename.

**Recommended remediation:** after moving the secret out of the web root, harden session cookies, rate-limit login attempts, use POST for logout, and use the same safe atomic-write helper for configuration updates.

### 4.2 Item deletion is not persisted by the current save route

**Evidence**
- `admin/items.js:239` removes a record from the in-memory `items` array and re-renders the list.
- The item save handler submits a single item payload.
- `admin/index.php` handles `save-item` as an upsert: it replaces a matching item or appends a new one. There is no matching delete action in the server handler.

**Impact**

The Delete button can remove an item from the current browser view, but the server-side catalog is not told to remove that item. Reloading can therefore restore the deleted record. This should be corrected before relying on the admin catalog for routine maintenance.

**Recommended remediation:** add an authenticated, CSRF-protected delete action that accepts an item ID, validates it, removes that record server-side, and writes the catalog atomically. The UI should only show success after the server confirms the deletion.

### 4.3 Configuration and JSON writes are inconsistent

The shared admin JSON writer uses a temporary file and rename, while the configuration handlers write directly to `config.json`. The character API uses temporary files, but does not lock the whole read-modify-write sequence. Consolidating these into one carefully tested storage layer would reduce corruption and lost-update risks.

---

## 5. Character, outfit, weapon, and combat review

### 5.1 Outfit integration is correctly conservative about source assets

The current implementation loads the Peasant outfit as a separate scene under the character visual root. It retains the outfit's authored geometry, rig, weights, and transforms. The Elf body separation creates a derived runtime mesh from the character body geometry and hides the original body mesh; it does not rewrite the protected outfit master.

That design matches the established asset-protection rules and should remain the reference approach. Continue to keep source masters unchanged and test all future outfits individually rather than assuming Peasant compatibility.

### 5.2 Upper-body attack layering has a rig-name compatibility dependency

The player attack layer filters animation tracks by parsing each track name, looking up the corresponding bone by exact node name, and matching a name pattern. The outfit attack layer repeats that approach against the outfit's own scene.

This is a sensible non-destructive approach, but it assumes the player and outfit rigs expose compatible bone names for the tracks in the shared animation library. A separate skeleton does not necessarily have identical node names or hierarchy.

**Recommended validation**
- Log the actual matched outfit track count and a sample of unmatched track names.
- Confirm the attack clip contains the expected torso/arm tracks for both rigs.
- Test attack while idle, walking, sprinting, and jumping.
- Confirm the outfit mixer and player mixer advance at the same effective time scale.
- If names differ, add an explicit, model-specific track-name map; do not rebind or alter the outfit's authored skeleton.

### 5.3 Outfit load failure cleanup can be more robust

In `applyEquippedOutfit()`, the outfit scene is attached to the player visual root before the final tracking arrays are assigned. If an error occurs in the body-separation step, the catch handler calls `removeEquippedOutfit()`, but that cleanup only removes objects already registered in `equippedOutfitMeshes`. The newly attached scene may not yet be registered and can remain attached.

Also, `peasantOutfitLoadPromise` is cached without resetting it when the GLB load rejects. A transient network or decode failure can leave the same rejected promise in place for later equip attempts during that page session.

**Recommended remediation**
- Register the new scene with cleanup immediately after attaching it, or use a local try/finally cleanup scope.
- Reset the cached promise when the load fails, as the weapon asset loader already does.
- Make body visibility restoration part of the local transaction so a failure cannot strand a hidden body mesh.

These are defensive code improvements; the current visually verified Elf Male + Peasant flow should not be disturbed without a reproducible failure.

### 5.4 Weapon attachment is appropriately model-specific

Weapon attachment uses a configured hand bone, position, rotation, and scale from the item catalog. The Golden Dagger has its own calibrated values. Other sword-like models still have provisional attachment values and require individual in-game calibration.

Do not copy the Golden Dagger transform blindly to other weapon assets. Validate each weapon's source units, internal node transforms, grip point, and orientation separately.

### 5.5 Current combat scope is intentionally limited

The player attack target picker and minion attack command currently operate on wildlife records (deer and rabbits). The attack animation can play without a target, while damage requires a valid living wildlife target. This is acceptable for the current prototype, but it is not yet a general hostile-enemy combat system.

The attack-speed stat currently influences the interval between swings; it does not change the animation mixer's playback speed. If progression later controls animation speed, make that behavior explicit and test damage timing against the adjusted clip duration.

---

## 6. World simulation, rendering, and performance

### Positive architecture
- World chunks are loaded and unloaded around the player rather than keeping the whole world active.
- Wildlife activation is separated from chunk existence, reducing work for distant chunks.
- Chunk snapshots use IndexedDB and a bounded in-memory cache.
- The terrain worker performs CPU-only sampling and transfers typed-array buffers back to the main thread.
- The renderer uses a dedicated pipeline and explicitly resets renderer statistics before composer rendering.
- Minion geometry and wildlife systems have separate modules.
- Three.js and other browser dependencies are local and version-pinned; the README documents avoiding duplicate Three.js instances.

### Maintainability risks
1. The worker terrain formula is duplicated from the main-thread terrain implementation. The worker itself comments that the formulas must stay in lockstep. A future terrain change can silently create worker/main-thread differences unless both are tested against shared sample coordinates.
2. Chunk cache snapshots are coupled to generator version, seed, and chunk dimensions. Any new input that affects generated geometry must be included in the cache scope/version.
3. World generation, chunk lifecycle, environment, player orchestration, input, minion commands, and equipment still share a large central module. Refactor by stable responsibility boundaries, not by broad file moves.
4. Avoid tuning render settings without a new performance capture. The recent 144 FPS result is a reason to preserve the current configuration, not to make further speculative changes.

### Suggested tests
- Compare worker and main-thread height/color samples at fixed coordinates and seeds.
- Load, unload, and revisit the same chunk; verify the restored snapshot matches regenerated output.
- Change generator version and seed; verify stale snapshots are not reused.
- Confirm every disposed chunk releases its geometry, materials, and instance batches.
- Exercise wildlife activation/release across chunk boundaries.
- Capture draw calls, visible meshes, triangles, shadow casters, chunk counts, and frame time before any performance change.

---

## 7. Documentation and project hygiene

### README controls are stale
The README still describes the older left-click behavior (select minion, attack wildlife, or move the swarm). The current UI describes left-click-and-hold attack and right-click minion commands. Update the README when the control scheme is considered stable.

### Automated checks are missing
The tracked repository contains no GitHub Actions workflow directory, and `package.json` does not define test or lint scripts. There are useful asset-inspection and Blender test utilities, but they do not replace repeatable PHP/JavaScript checks for the application.

Suggested baseline:
- PHP syntax validation for all PHP files.
- JSON parsing/shape validation for all tracked data files.
- JavaScript syntax checks for browser modules.
- Static checks for broken local asset references.
- Unit tests for worker/main terrain parity and character API authorization.
- A small browser smoke test for login, character creation, equip/unequip, and mouse controls.

### Project size and asset organization
The repository is asset-heavy. Keep the existing distinction between authoritative source masters, working copies, and runtime assets. Do not modify protected outfit masters, do not use files from `/backups/` as active integration inputs, and keep usable runtime GLBs in the established runtime asset locations.

---

## 8. Recommended work order

1. **Security first:** rotate the exposed administrator credential; remove secrets from browser-readable configuration and public Git history/deployment copies.
2. **API authorization:** define ownership/session rules and protect character writes; validate every accepted field.
3. **Data integrity:** implement persistent item deletion and serialize concurrent character/catalog writes.
4. **Outfit resilience:** make equip/unequip cleanup transactional and reset failed load promises; preserve the existing successful appearance.
5. **Combat validation:** verify player/outfit attack masks across the actual rigs and locomotion states; keep per-weapon calibration independent.
6. **Quality gates:** add PHP/JSON/JS checks and worker/main terrain parity tests.
7. **Documentation:** update controls and add a short deploy/backup checklist.

---

## 9. Audit limitations and current status

- This report is based on source files and the recursive Git tree at the audited commit.
- No live server files, untracked server changes, Apache configuration, PHP runtime settings, or browser console were inspected.
- No browser gameplay test, PHP runtime test, load test, or automated test suite was run during this review.
- Findings are source-level observations. Where runtime behavior depends on the deployed server or actual GLB rig contents, the report identifies the required validation rather than claiming a live failure.
- No gameplay code, configuration, character data, item catalog, or model asset was changed by this audit. The only change on the working branch is this report.

**Audit baseline:** `ff260db14e7b0964142b23a6f067c71c2b7f933d`  
**Pre-audit backup:** `backup/2026-12-31-pre-audit`
