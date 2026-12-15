/**
 * Input Handler - manages keyboard input
 */

class InputHandler {
    constructor() {
        this.keys = {};
        this.keyJustPressed = {};
        this.virtualKeys = {}; // For mobile touch controls
        this.virtualKeysJustPressed = {};

        this.setupListeners();
    }

    shouldCaptureKey(e) {
        if (!e) return true;
        const guard = typeof window !== 'undefined' ? window.ConductedInputGuard : null;
        if (guard && typeof guard.shouldCaptureKey === 'function') {
            return guard.shouldCaptureKey(e);
        }
        if (e && (e.ctrlKey || e.metaKey || e.altKey)) return false;
        const a11y = typeof window !== 'undefined' ? window.ConductedA11y : null;
        if (a11y && typeof a11y.shouldCaptureGameKey === 'function') {
            return a11y.shouldCaptureGameKey(e);
        }
        const target = e && e.target;
        const doc = (target && target.ownerDocument) || (typeof document !== 'undefined' ? document : null);
        const isInteractive = (el) => {
            if (!el || typeof el !== 'object') return false;
            const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
            if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON' || tag === 'A' || tag === 'SUMMARY') return true;
            if (el.isContentEditable === true) return true;
            if (typeof el.getAttribute === 'function') {
                const role = el.getAttribute('role');
                if (role && /^(button|link|menuitem|tab|checkbox|switch)$/i.test(String(role))) return true;
            }
            if (typeof el.closest === 'function') {
                try {
                    if (el.closest('input, textarea, select, button, a[href], summary, [contenteditable]:not([contenteditable="false"]), [role="button"], [role="link"], [role="menuitem"], [role="tab"], [role="checkbox"], [role="switch"], [role="dialog"]:not(.hidden), [aria-modal="true"]:not(.hidden), .modal:not(.hidden), dialog[open]')) {
                        return true;
                    }
                } catch (_) { /* ignore selector errors */ }
            }
            return false;
        };
        if (isInteractive(target)) return false;
        if (doc) {
            if (isInteractive(doc.activeElement)) return false;
            if (typeof doc.querySelector === 'function' && doc.querySelector('[role="dialog"]:not(.hidden), [aria-modal="true"]:not(.hidden), .modal:not(.hidden), dialog[open]')) {
                return false;
            }
        }
        return true;
    }

    releaseAllKeys() {
        this.keys = {};
        this.keyJustPressed = {};
    }

    setupListeners() {
        if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;

        window.addEventListener('keydown', (e) => {
            if (!this.shouldCaptureKey(e)) return;

            if (!this.keys[e.key]) {
                this.keyJustPressed[e.key] = true;
            }
            this.keys[e.key] = true;

            // Prevent default for arrow keys, space, and Enter to avoid page scrolling/button activation
            if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'Enter'].includes(e.key)) {
                e.preventDefault();
            }
        });

        window.addEventListener('keyup', (e) => {
            this.keys[e.key] = false;
            // Don't clear keyJustPressed on keyup - let it be consumed by the game loop
        });

        const doc = typeof document !== 'undefined' ? document : null;
        const guard = typeof window !== 'undefined' ? window.ConductedInputGuard : null;
        const release = () => this.releaseAllKeys();
        if (guard && typeof guard.bindReleaseOnFocusLoss === 'function') {
            guard.bindReleaseOnFocusLoss(release, { window, document: doc });
        } else {
            window.addEventListener('blur', release);
            window.addEventListener('pagehide', release);
            if (doc && typeof doc.addEventListener === 'function') {
                doc.addEventListener('visibilitychange', () => {
                    if (doc.hidden || doc.visibilityState === 'hidden') release();
                });
            }
        }
    }

    isKeyDown(key) {
        return this.keys[key] || false;
    }

    isKeyJustPressed(key) {
        const pressed = this.keyJustPressed[key] || false;
        if (pressed) {
            this.keyJustPressed[key] = false;
        }
        return pressed;
    }

    getMovementAction() {
        // Check for virtual keys (mobile) first
        if (this.isVirtualKeyDown('up')) return 'up';
        if (this.isVirtualKeyDown('down')) return 'down';
        if (this.isVirtualKeyDown('left')) return 'left';
        if (this.isVirtualKeyDown('right')) return 'right';

        // Check for physical keyboard keys
        if (this.isKeyDown('ArrowUp') || this.isKeyDown('w')) return 'up';
        if (this.isKeyDown('ArrowDown') || this.isKeyDown('s')) return 'down';
        if (this.isKeyDown('ArrowLeft') || this.isKeyDown('a')) return 'left';
        if (this.isKeyDown('ArrowRight') || this.isKeyDown('d')) return 'right';

        return null;
    }

    getAction() {
        // Check for virtual keys (mobile) first
        if (this.isVirtualKeyJustPressed('up')) return 'up';
        if (this.isVirtualKeyJustPressed('down')) return 'down';
        if (this.isVirtualKeyJustPressed('left')) return 'left';
        if (this.isVirtualKeyJustPressed('right')) return 'right';
        if (this.isVirtualKeyJustPressed('a')) return 'a';
        if (this.isVirtualKeyJustPressed('b')) return 'b';
        if (this.isVirtualKeyJustPressed('start') || this.isVirtualKeyJustPressed('menu')) return 'start';

        // Check for physical keyboard keys
        if (this.isKeyJustPressed('ArrowUp')) return 'up';
        if (this.isKeyJustPressed('ArrowDown')) return 'down';
        if (this.isKeyJustPressed('ArrowLeft')) return 'left';
        if (this.isKeyJustPressed('ArrowRight')) return 'right';
        if (this.isKeyJustPressed('z') || this.isKeyJustPressed('Enter')) return 'a';
        if (this.isKeyJustPressed('x') || this.isKeyJustPressed('Backspace')) return 'b';
        if (this.isKeyJustPressed('Escape') || this.isKeyJustPressed('m') || this.isKeyJustPressed('M') || this.isKeyJustPressed('Start')) return 'start';
        if (this.isKeyJustPressed(' ')) return 'select';

        return null;
    }

    isMenuJustPressed() {
        return this.isVirtualKeyJustPressed('start') ||
               this.isVirtualKeyJustPressed('menu') ||
               this.isKeyJustPressed('Escape') ||
               this.isKeyJustPressed('m') ||
               this.isKeyJustPressed('M') ||
               this.isKeyJustPressed('Start');
    }

    // Mobile touch control simulation
    simulateKeyPress(key) {
        if (!this.virtualKeys[key]) {
            this.virtualKeysJustPressed[key] = true;
        }
        this.virtualKeys[key] = true;
    }

    simulateKeyRelease(key) {
        this.virtualKeys[key] = false;
        this.virtualKeysJustPressed[key] = false;
    }

    isVirtualKeyJustPressed(key) {
        const pressed = this.virtualKeysJustPressed[key] || false;
        if (pressed) {
            this.virtualKeysJustPressed[key] = false;
        }
        return pressed;
    }

    isVirtualKeyDown(key) {
        return this.virtualKeys[key] || false;
    }

    reset() {
        this.keyJustPressed = {};
        this.virtualKeysJustPressed = {};
    }
}

// Export
if (typeof module !== 'undefined' && module.exports) {
    module.exports = InputHandler;
}
