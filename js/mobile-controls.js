/**
 * Mobile Touch Controls Handler
 */

class MobileControls {
    constructor(inputHandler) {
        this.inputHandler = inputHandler;
        this.isMobile = this.detectMobile();
        this.activeButtons = new Set();

        // Bind controls unconditionally (each button lookup is null-checked) so desktop,
        // tablet, and keyboard users get accessible bindings immediately; only initial
        // overlay visibility is gated on mobile detection.
        this.setupTouchControls();
        if (this.isMobile) {
            this.showMobileControls();
        }
    }

    detectMobile() {
        return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) ||
               (window.innerWidth <= 768);
    }

    showMobileControls() {
        const mobileControls = document.getElementById('mobile-controls');
        if (mobileControls) {
            mobileControls.style.display = 'flex';
        }
    }

    setupTouchControls() {
        // D-Pad buttons
        ['up', 'down', 'left', 'right'].forEach(direction => {
            const button = document.getElementById(`btn-${direction}`);
            if (button) {
                this.addTouchListeners(button, direction);
            }
        });

        // Action buttons
        ['a', 'b', 'start', 'menu'].forEach(action => {
            const button = document.getElementById(`btn-${action}`);
            if (button) {
                const key = button.getAttribute('data-key') || action;
                this.addTouchListeners(button, key);
            }
        });
    }

    addTouchListeners(button, key) {
        if (typeof window !== 'undefined' && window.ConductedA11y && typeof window.ConductedA11y.bindAccessibleControl === 'function') {
            window.ConductedA11y.bindAccessibleControl(button, {
                onPress: () => this.handleButtonPress(button, key),
                onRelease: () => this.handleButtonRelease(button, key),
            });
            return;
        }

        // Fallback if shared helper is unavailable: keep pointer capture best-effort
        // without swallowing unexpected errors, and clear activeButtons on every end/blur event.
        const releaseIfActive = () => {
            if (!this.activeButtons.has(key)) return;
            this.handleButtonRelease(button, key);
        };
        button.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            if (typeof button.setPointerCapture === 'function' && e.pointerId !== undefined) {
                try {
                    button.setPointerCapture(e.pointerId);
                } catch (err) {
                    if (!err || (err.name !== 'InvalidStateError' && err.name !== 'NotFoundError')) {
                        console.error('Failed to capture pointer for mobile control:', err);
                    }
                }
            }
            this.handleButtonPress(button, key);
        }, { passive: false });
        button.addEventListener('pointerup', releaseIfActive);
        button.addEventListener('pointercancel', releaseIfActive);
        button.addEventListener('lostpointercapture', releaseIfActive);
        button.addEventListener('blur', releaseIfActive);
    }

    handleButtonPress(button, key) {
        button.classList.add('active');
        this.activeButtons.add(key);

        // Simulate key press in input handler
        this.inputHandler.simulateKeyPress(key);

        // Haptic feedback on supported devices
        if (typeof navigator !== 'undefined' && navigator.vibrate) {
            navigator.vibrate(10);
        }
    }

    handleButtonRelease(button, key) {
        button.classList.remove('active');
        this.activeButtons.delete(key);

        // Simulate key release in input handler
        this.inputHandler.simulateKeyRelease(key);
    }

    isButtonActive(key) {
        return this.activeButtons.has(key);
    }
}

// Export
if (typeof module !== 'undefined' && module.exports) {
    module.exports = MobileControls;
}
