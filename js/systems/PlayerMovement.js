/**
 * PlayerMovement
 * Applies camera-relative horizontal movement and updates player facing.
 * Keyboard mapping is deliberately kept in input/KeyboardManager.js.
 *
 * The camera's world direction points from the camera toward the player.
 * Player movement uses the opposite ground-plane basis so W moves away from
 * the camera and D moves toward screen-right.
 */
export function createCameraRelativeMovement({
    camera,
    player,
    cameraForward,
    cameraRight,
    worldUp,
    moveVector,
    getMoveSpeed,
    beforeMovement,
    updateVerticalMovement
}) {
    if (!camera || !player || !cameraForward || !cameraRight || !worldUp || !moveVector
        || typeof getMoveSpeed !== "function" || typeof beforeMovement !== "function"
        || typeof updateVerticalMovement !== "function") {
        throw new TypeError("PlayerMovement requires camera, player, vectors, speed and vertical movement dependencies.");
    }

    return function update(delta, keys) {
        if (!Number.isFinite(delta) || delta < 0) {
            throw new RangeError("PlayerMovement delta must be a non-negative finite number.");
        }
        if (!(keys instanceof Set)) {
            throw new TypeError("PlayerMovement keys must be a Set.");
        }

        let forward = 0;
        let sideways = 0;
        if (keys.has("w") || keys.has("arrowup")) forward += 1;
        if (keys.has("s") || keys.has("arrowdown")) forward -= 1;
        if (keys.has("d") || keys.has("arrowright")) sideways += 1;
        if (keys.has("a") || keys.has("arrowleft")) sideways -= 1;

        const isMoving = forward !== 0 || sideways !== 0;
        beforeMovement(delta, isMoving);
        if (isMoving) {
            camera.getWorldDirection(cameraForward);
            cameraForward.y = 0;
            cameraForward.normalize();

            // Invert the camera-facing basis as a whole. This reverses both
            // horizontal axes together, keeping W/S and A/D consistently paired.
            cameraForward.negate();
            cameraRight.crossVectors(cameraForward, worldUp).normalize();

            moveVector.set(0, 0, 0);
            moveVector.addScaledVector(cameraForward, forward);
            moveVector.addScaledVector(cameraRight, sideways);

            if (moveVector.lengthSq() > 0) {
                moveVector.normalize();
                player.position.addScaledVector(moveVector, getMoveSpeed() * delta);
                player.rotation.y = Math.atan2(moveVector.x, moveVector.z);
            }
        }

        updateVerticalMovement(delta);
        return { isMoving };
    };
}
