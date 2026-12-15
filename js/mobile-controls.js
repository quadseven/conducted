/**
 * Mobile Touch Controls Handler
 */

class MobileControls {
    constructor(inputHandler) {
        this.inputHandler = inputHandler;
        this.isMobile = this.detectMobile();
        this.activeButtons = new Set();
        this.unbinders = [];

        if (this.isMobile) {
            this.setupTouchControls();
            this.showMobileControls();
        }
    }

    detectMobile() {
        const ua = typeof navigator !== 'undefined' && navigator.userAgent ? navigator.userAgent : '';
        const width = typeof window !== 'undefined' && typeof window.innerWidth === 'number' ? window.innerWidth : Infinity;
        return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua) || width <= 768;
    }

    showMobileControls() {
        const mobileControls = typeof document !== 'undefined' ? document.getElementById('mobile-controls') : null;
        if (mobileControls) {
            mobileControls.style.display = 'flex';
        }
    }

    setupTouchControls() {
        if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return;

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
                const key = (typeof button.getAttribute === 'function' && button.getAttribute('data-key')) || action;
                this.addTouchListeners(button, key);
            }
        });
    }

    addTouchListeners(button, key) {
        const a11y = typeof window !== 'undefined' ? window.ConductedA11y : null;
        if (a11y && typeof a11y.bindAccessibleControl === 'function') {
            const unbind = a11y.bindAccessibleControl(button, {
                onPress: (e) => {
                    if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
                    this.handleButtonPress(button, key);
                },
                onRelease: () => {
                    this.handleButtonRelease(button, key);
                }
            });
            this.unbinders.push(unbind);
            return unbind;
        }

        // Safe fallback if ConductedA11y is absent
        const onPress = (e) => {
            if (e && typeof e.preventDefault === 'function') e.preventDefault();
            this.handleButtonPress(button, key);
        };
        const onRelease = (e) => {
            if (e && typeof e.preventDefault === 'function') e.preventDefault();
            this.handleButtonRelease(button, key);
        };
        button.addEventListener('pointerdown', onPress, { passive: false });
        button.addEventListener('pointerup', onRelease);
        button.addEventListener('pointercancel', onRelease);
        button.addEventListener('blur', onRelease);
        const unbind = () => {
            if (typeof button.removeEventListener !== 'function') return;
            button.removeEventListener('pointerdown', onPress, { passive: false });
            button.removeEventListener('pointerup', onRelease);
            button.removeEventListener('pointercancel', onRelease);
            button.removeEventListener('blur', onRelease);
        };
        this.unbinders.push(unbind);
        return unbind;
    }

    handleButtonPress(button, key) {
        if (button && button.classList) button.classList.add('active');
        this.activeButtons.add(key);

        // Simulate key press in input handler
        if (this.inputHandler) this.inputHandler.simulateKeyPress(key);

        // Haptic feedback on supported devices
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            navigator.vibrate(10);
        }
    }

    handleButtonRelease(button, key) {
        if (button && button.classList) button.classList.remove('active');
        this.activeButtons.delete(key);

        // Simulate key release in input handler
        if (this.inputHandler) this.inputHandler.simulateKeyRelease(key);
    }

    isButtonActive(key) {
        return this.activeButtons.has(key);
    }

    destroy() {
        while (this.unbinders.length) {
            const fn = this.unbinders.pop();
            if (typeof fn === 'function') fn();
        }
        this.activeButtons.clear();
    }
}

// Export
if (typeof module !== 'undefined' && module.exports) {
    module.exports = MobileControls;
}
