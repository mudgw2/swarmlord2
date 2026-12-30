/**
 * KeyboardManager
 * Owns keyboard state for player movement. UI/gameplay actions remain in their
 * owning controllers; this module only normalizes movement and sprint inputs.
 */
export function createKeyboardManager({ isInputBlocked = () => false } = {}) {
    const keys = new Set();
    const movementCodes = new Map([
        ["KeyW", "w"], ["KeyA", "a"], ["KeyS", "s"], ["KeyD", "d"],
        ["ArrowUp", "arrowup"], ["ArrowDown", "arrowdown"],
        ["ArrowLeft", "arrowleft"], ["ArrowRight", "arrowright"]
    ]);

    window.addEventListener("keydown", event => {
        if (isInputBlocked()) {
            keys.clear();
            return;
        }

        const movementKey = movementCodes.get(event.code);
        if (movementKey) {
            event.preventDefault();
            keys.add(movementKey);
        }

        if (event.code === "ShiftLeft" || event.code === "ShiftRight") {
            keys.add("shift");
        }
    });

    window.addEventListener("keyup", event => {
        const movementKey = movementCodes.get(event.code);
        if (movementKey) keys.delete(movementKey);
        if (event.code === "ShiftLeft" || event.code === "ShiftRight") keys.delete("shift");
    });

    window.addEventListener("blur", () => keys.clear());

    return { keys };
}
