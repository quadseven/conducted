/**
 * Main Entry Point
 */

function shouldCaptureKey(event) {
    if (!event) return true;
    const guard = typeof window !== 'undefined' ? window.ConductedInputGuard : null;
    if (guard && typeof guard.shouldCaptureKey === 'function') {
        return guard.shouldCaptureKey(event);
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return false;
    const a11y = typeof window !== 'undefined' ? window.ConductedA11y : null;
    if (a11y && typeof a11y.shouldCaptureGameKey === 'function') {
        return a11y.shouldCaptureGameKey(event);
    }
    const target = event.target;
    const doc = (target && target.ownerDocument) || (typeof document !== 'undefined' ? document : null);
    const isInteractive = (el) => {
        if (!el || typeof el !== 'object') return false;
        const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
        if (/^(INPUT|TEXTAREA|SELECT|BUTTON|A|SUMMARY)$/.test(tag)) return true;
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
        if (typeof doc.querySelector === 'function' &&
            doc.querySelector('[role="dialog"]:not(.hidden), [aria-modal="true"]:not(.hidden), .modal:not(.hidden), dialog[open]')) {
            return false;
        }
    }
    return true;
}

// Wait for DOM to load
document.addEventListener('DOMContentLoaded', () => {
    console.log('🚂 Train Battle RPG Starting...');

    // Update load status helper
    function updateLoadStatus(message, color = '#ff6b6b') {
        const loadStatus = document.getElementById('load-status');
        if (loadStatus) {
            loadStatus.style.color = color;
            loadStatus.textContent = message;
        }
    }

    // Wrap everything in try-catch for debugging
    try {
        updateLoadStatus('Initializing...', '#ffaa00');

        // Get canvas
        const canvas = document.getElementById('gameCanvas');
        if (!canvas) {
            console.error('Canvas not found!');
            updateLoadStatus('ERROR: Canvas not found!', '#ff0000');
            return;
        }
        console.log('✓ Canvas found');
        updateLoadStatus('Canvas found...', '#ffaa00');

        // Create game instance and wait for assets to load
        console.log('Creating game instance...');
        updateLoadStatus('Creating game...', '#ffaa00');
        const game = new Game(canvas);
        window.addEventListener('keydown', event => {
            if (!shouldCaptureKey(event)) return;
            game.audio.unlock();
            if (event.key === 'Enter' || event.key.toLowerCase() === 'z') game.audio.playSound('select');
            if (event.key.toLowerCase() === 'x' || event.key === 'Backspace') game.audio.playSound('cancel');
        });
        window.DEBUG_GAME = game; // Expose for debugging/testing
        console.log('✓ Game instance created');
        updateLoadStatus('Loading assets...', '#ffaa00');

        // Wait for assets to load before starting game loop
        game.initAssets().then(() => {
            console.log('✅ All assets loaded');
            updateLoadStatus('Assets loaded...', '#ffaa00');

            // Force state to TITLE to ensure we don't get stuck
            game.state = 'title'; // Use string literal to avoid CONSTANTS dependency if that's the issue
            game.audio.playMusic('title');

            // Hide load status immediately
            const loadStatus = document.getElementById('load-status');
            if (loadStatus) loadStatus.style.display = 'none';

            // Initialize mobile controls
            console.log('Initializing mobile controls...');
            updateLoadStatus('Setting up controls...', '#ffaa00');
            const mobileControls = new MobileControls(game.input);
            console.log('✓ Mobile controls initialized');

            // Setup save/load buttons
            console.log('Setting up save/load buttons...');
            setupSaveLoadButtons(game);
            setupMuteControl(game);
            console.log('✓ Save/load buttons setup');

            // Game loop
            let lastTime = 0;

            function gameLoop(timestamp) {
                try {
                    const deltaTime = (timestamp - lastTime) / 1000;
                    lastTime = timestamp;

                    // Update
                    game.update(deltaTime);

                    // Render
                    game.render();

                    // Clear one-shot "just pressed" input AFTER this frame consumed
                    // it, so a key can't be re-consumed by a different state next
                    // frame (prevents phantom/double menu actions across transitions).
                    game.input.reset();
                } catch (error) {
                    console.error('❌ Error in game loop:', error);
                    updateLoadStatus(`ERROR: ${error.message}`, '#ff0000');
                }
                // ALWAYS re-schedule: one transient throw must not permanently
                // freeze the game. (Previously the catch skipped the next rAF.)
                requestAnimationFrame(gameLoop);
            }

            // Start game loop AFTER assets are loaded
            console.log('🎮 Game loop starting!');
            updateLoadStatus('Starting game loop...', '#ffaa00');
            requestAnimationFrame(gameLoop);
            console.log('✓ Game loop started');

            // Auto-save every 30 seconds. Keep the handle so it can be cleared
            // (and exposed for teardown in tests / re-init).
            game.autoSaveInterval = setInterval(() => {
                if (game.player && game.state === CONSTANTS.STATES.OVERWORLD) {
                    game.save();
                }
            }, 30000);

            // Try to load save on start (but stay on title screen if it fails)
            console.log('Checking for save data...');
            updateLoadStatus('Loading save...', '#ffaa00');
            const loadSuccess = game.load();
            if (loadSuccess) {
                console.log('📁 Save game loaded!');
            } else {
                console.log('💡 No valid save found - starting fresh!');
                // Ensure we're on the title screen
                game.state = CONSTANTS.STATES.TITLE;
            }

            console.log('✅ Train Battle RPG Ready!');
            console.log(`📍 Current state: ${game.state}`);
            console.log('🎮 Press ENTER on the title screen to start!');

            // Update load status indicator - SUCCESS!
            updateLoadStatus(`Ready! State: ${game.state}`, '#10b010');

            // Hide load status after a moment
            setTimeout(() => {
                const loadStatus = document.getElementById('load-status');
                if (loadStatus) loadStatus.style.display = 'none';
            }, 1000);

        });

    } catch (error) {
        console.error('❌ FATAL ERROR during initialization:', error);
        console.error('Stack trace:', error.stack);
        updateLoadStatus(`FATAL ERROR: ${error.message}`, '#ff0000');

        // Display error on page for user
        const gameContainer = document.getElementById('game-container');
        if (gameContainer) {
            const errorDiv = document.createElement('div');
            errorDiv.style.cssText = 'position: absolute; top: 100px; left: 20px; right: 20px; background: rgba(255,0,0,0.9); color: white; padding: 20px; border-radius: 10px; font-family: monospace;';
            errorDiv.innerHTML = `
                <h2>🚨 Game Failed to Load</h2>
                <p><strong>Error:</strong> ${error.message}</p>
                <p><strong>Location:</strong> ${error.stack ? error.stack.split('\n')[1] : 'Unknown'}</p>
                <h3>Troubleshooting:</h3>
                <ol>
                    <li>Press F12 to open Developer Console and check for errors</li>
                    <li>Try clearing your browser cache (Ctrl+Shift+R)</li>
                    <li>Try clearing localStorage: <button onclick="localStorage.clear(); location.reload();" style="padding: 5px 10px;">Clear & Reload</button></li>
                    <li>Try a different browser or incognito mode</li>
                </ol>
            `;
            gameContainer.appendChild(errorDiv);
        }
    }
});

/**
 * Setup persistent audio mute toggle button and non-conflicting U shortcut
 * (M remains bound to the start/pause menu in js/input.js).
 */
function setupMuteControl(game) {
    const muteBtn = document.getElementById('header-mute-btn');
    const muteLabel = document.getElementById('header-mute-label');

    function syncButton(muted) {
        if (muteBtn) muteBtn.setAttribute('aria-pressed', String(!!muted));
        if (muteLabel) muteLabel.textContent = muted ? 'Audio muted' : 'Mute audio';
    }

    function resumeFallbackStateMusic() {
        if (!game || !game.audio || typeof game.audio.playMusic !== 'function') return;
        const tracks = {
            [CONSTANTS.STATES.TITLE]: 'title',
            [CONSTANTS.STATES.INTRO]: 'title',
            [CONSTANTS.STATES.STARTER_SELECTION]: 'title',
            [CONSTANTS.STATES.OVERWORLD]: 'overworld',
            [CONSTANTS.STATES.MENU]: 'overworld',
            [CONSTANTS.STATES.DIALOGUE]: 'overworld',
            [CONSTANTS.STATES.FAST_TRAVEL]: 'overworld',
            [CONSTANTS.STATES.BATTLE]: 'battle',
            [CONSTANTS.STATES.BATTLE_SUMMARY]: 'victory'
        };
        const track = tracks[game.state];
        if (track) game.audio.playMusic(track);
    }

    function toggleAudioMute() {
        if (!game || !game.audio || typeof game.audio.toggleMute !== 'function') return;
        const muted = game.audio.toggleMute();
        if (!muted) {
            if (!game.audio.currentMusic && !game.audio.pendingMusic && !game.audio.lastMusic) {
                resumeFallbackStateMusic();
            }
            if (typeof game.audio.unlock === 'function') {
                game.audio.unlock();
            }
        }
        syncButton(muted);
        if (window.ConductedA11yAnnouncer && typeof window.ConductedA11yAnnouncer.announcePolite === 'function') {
            window.ConductedA11yAnnouncer.announcePolite(muted ? 'Audio muted' : 'Audio unmuted', { force: true });
        }
    }

    game.onMuteChange = syncButton;
    syncButton(game.audio && game.audio.muted);

    if (muteBtn) {
        muteBtn.addEventListener('click', (e) => {
            toggleAudioMute();
            // Preserve keyboard focus when activated via Enter/Space (detail === 0).
            if (muteBtn.blur && (!e || e.detail !== 0)) muteBtn.blur();
        });
    }

    window.addEventListener('keydown', (event) => {
        if (event.repeat || !shouldCaptureKey(event)) return;
        if (event.key === 'u' || event.key === 'U') {
            toggleAudioMute();
        }
    });
}

/**
 * Setup save/load button handlers
 */
function setupSaveLoadButtons(game) {
    const saveBtn = document.getElementById('btn-save');
    const loadBtn = document.getElementById('btn-load');
    const exportBtn = document.getElementById('btn-export');
    const importBtn = document.getElementById('btn-import');
    const statusEl = document.getElementById('save-status');

    function showStatus(message, duration = 2000) {
        if (statusEl) {
            statusEl.textContent = message;
            setTimeout(() => {
                statusEl.textContent = '';
            }, duration);
        }
    }

    if (saveBtn) {
        saveBtn.addEventListener('click', () => {
            if (game.save()) {
                showStatus('✅ Game Saved!');
                console.log('💾 Manual save successful');
            } else {
                showStatus('❌ Save Failed!');
                console.error('Failed to save game');
            }
        });
    }

    if (loadBtn) {
        loadBtn.addEventListener('click', () => {
            if (game.load()) {
                showStatus('✅ Game Loaded!');
                console.log('📁 Manual load successful');
            } else {
                showStatus('❌ No Save Found!');
                console.log('No save data found');
            }
        });
    }

    if (exportBtn) {
        exportBtn.addEventListener('click', () => {
            const token = game.exportSaveToken();
            if (token) {
                showExportModal(token, exportBtn);
                showStatus('📤 Token Generated!');
            } else {
                showStatus('❌ No save to export!');
            }
        });
    }

    if (importBtn) {
        importBtn.addEventListener('click', () => {
            showImportModal(game, importBtn);
        });
    }
}

const modalControllers = {};

function getModalController(modal, options) {
    if (!modal) return null;
    const key = modal.id || 'modal';
    if (!modalControllers[key]) {
        const a11y = typeof window !== 'undefined' ? window.ConductedA11y : null;
        if (a11y && typeof a11y.createModalController === 'function') {
            modalControllers[key] = a11y.createModalController(modal, options);
        } else {
            modalControllers[key] = {
                open() { modal.classList.remove('hidden'); },
                close() { modal.classList.add('hidden'); }
            };
        }
    }
    return modalControllers[key];
}

/**
 * Show export token modal
 */
function showExportModal(token, triggerEl) {
    const modal = document.getElementById('token-modal');
    const textarea = document.getElementById('token-textarea');
    const copyBtn = document.getElementById('btn-copy-token');
    const closeBtn = document.getElementById('btn-close-modal');

    if (modal && textarea) {
        textarea.value = token;
        const controller = getModalController(modal, {
            backgroundEl: document.getElementById('game-container')
        });

        if (copyBtn) {
            copyBtn.onclick = () => {
                textarea.select();
                navigator.clipboard.writeText(token).then(() => {
                    alert('✅ Token copied to clipboard!');
                }).catch(() => {
                    alert('Please manually copy the token');
                });
            };
        }

        if (closeBtn) {
            closeBtn.onclick = () => {
                controller.close();
            };
        }

        controller.open({ triggerEl: triggerEl || document.getElementById('btn-export') });
    }
}

/**
 * Show import token modal
 */
function showImportModal(game, triggerEl) {
    const modal = document.getElementById('import-modal');
    const textarea = document.getElementById('import-textarea');
    const importBtn = document.getElementById('btn-import-confirm');
    const closeBtn = document.getElementById('btn-close-import-modal');
    const statusEl = document.getElementById('save-status');

    if (modal && textarea) {
        textarea.value = '';
        const controller = getModalController(modal, {
            backgroundEl: document.getElementById('game-container')
        });

        if (importBtn) {
            importBtn.onclick = () => {
                const token = textarea.value.trim();
                if (token) {
                    if (game.importSaveToken(token)) {
                        alert('✅ Save imported successfully!');
                        controller.close();
                        if (statusEl) statusEl.textContent = '✅ Save Imported!';
                    } else {
                        alert('❌ Invalid save token!');
                    }
                }
            };
        }

        if (closeBtn) {
            closeBtn.onclick = () => {
                controller.close();
            };
        }

        controller.open({ triggerEl: triggerEl || document.getElementById('btn-import') });
    }
}

// Add window resize handler
window.addEventListener('resize', () => {
    // Could add responsive canvas scaling here
});

// Prevent context menu on canvas
document.getElementById('gameCanvas')?.addEventListener('contextmenu', (e) => {
    e.preventDefault();
});

// Prevent pull-to-refresh on mobile
document.body.addEventListener('touchmove', (e) => {
    if (e.target === document.getElementById('gameCanvas')) {
        e.preventDefault();
    }
}, { passive: false });
