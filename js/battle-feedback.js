// Standalone plain-JS battle feedback director for Grand Transit.
// Owns semantic battle SFX routing and timed canvas visual effect state,
// with WCAG 2.2 reduced-motion gating and headless Node safety.

(function initBattleFeedback(globalScope) {
    const STATUS_COLORS = {
        paralyze: '#F8C838',
        burn: '#F83048',
        poison: '#A040A0',
        sleep: '#7080C8',
        freeze: '#68C8E8',
        confuse: '#D870E8'
    };

    const SIDE_CENTERS = {
        enemy: { x: 574, y: 205 },
        player: { x: 196, y: 388 }
    };

    const FAINT_DURATION = 0.45;
    const DODGE_DURATION = 0.3;
    const SWITCH_DURATION = 0.34;
    const BALL_THROW_DURATION = 0.45;

    function resolveReducedMotion() {
        if (typeof prefersReducedMotion === 'function') {
            try { return !!prefersReducedMotion(); } catch (_) { return false; }
        }
        const win = typeof window !== 'undefined' ? window : null;
        if (!win) return false;
        try {
            if (win.ConductedMotionSafety && typeof win.ConductedMotionSafety.prefersReducedMotion === 'function') {
                return !!win.ConductedMotionSafety.prefersReducedMotion();
            }
        } catch (_) {
            // Fall through to matchMedia.
        }
        try {
            if (typeof win.matchMedia === 'function') {
                const mql = win.matchMedia('(prefers-reduced-motion: reduce)');
                return !!(mql && mql.matches);
            }
        } catch (_) {
            return false;
        }
        return false;
    }

    class BattleFeedback {
        constructor(battle) {
            this.battle = battle || null;
            this.hitStop = 0;
            this.faint = {
                player: { active: false, progress: 0, done: false },
                enemy: { active: false, progress: 0, done: false }
            };
            this.dodge = {
                player: { timer: 0, duration: DODGE_DURATION },
                enemy: { timer: 0, duration: DODGE_DURATION }
            };
            this.switchIn = {
                player: { timer: 0, duration: SWITCH_DURATION },
                enemy: { timer: 0, duration: SWITCH_DURATION }
            };
            this.impactScale = { player: 1, enemy: 1 };
            this.particles = [];
            this.ball = null;
        }

        isReducedMotion() {
            return resolveReducedMotion();
        }

        playSound(name) {
            if (!name || !this.battle) return;
            if (typeof this.battle.playSound === 'function') {
                this.battle.playSound(name);
            } else if (this.battle.game && this.battle.game.audio && typeof this.battle.game.audio.playSound === 'function') {
                this.battle.game.audio.playSound(name);
            }
        }

        spawnParticles(kind, side, color, duration = 0.55) {
            this.particles.push({
                kind,
                side: side === 'enemy' ? 'enemy' : 'player',
                color: color || '#fff4b5',
                timer: 0,
                duration
            });
        }

        emit(event, payload = {}) {
            const reduced = this.isReducedMotion();
            const b = this.battle;
            switch (event) {
                case 'menuCursor':
                    this.playSound('cursor');
                    break;
                case 'menuConfirm':
                    this.playSound('select');
                    break;
                case 'menuCancel':
                    this.playSound('cancel');
                    break;
                case 'fleeAttempt':
                    if (payload.blocked) this.playSound('cancel');
                    else if (payload.success) this.playSound('flee');
                    else this.playSound('fleeFail');
                    break;
                case 'attackHit': {
                    const defSide = payload.defenderSide === 'player' ? 'player' : 'enemy';
                    const eff = typeof payload.effectiveness === 'number' ? payload.effectiveness : 1;
                    const crit = !!payload.critical;
                    let sound = 'hit';
                    let stop = 0.045;
                    let scale = 1.0;
                    let shake = 2.6;
                    if (eff === 0) {
                        sound = 'miss';
                        stop = 0;
                        scale = 0.6;
                        shake = 0;
                    } else if (crit) {
                        sound = 'critical';
                        stop = 0.095;
                        scale = 1.45;
                        shake = 4.2;
                    } else if (eff > 1) {
                        sound = 'superEffective';
                        stop = 0.075;
                        scale = 1.3;
                        shake = 3.6;
                    } else if (eff < 1) {
                        sound = 'resisted';
                        stop = 0.03;
                        scale = 0.72;
                        shake = 1.6;
                    }
                    this.playSound(sound);
                    this.impactScale[defSide] = scale;
                    if (!reduced && stop > 0) this.hitStop = Math.max(this.hitStop, stop);
                    if (b && shake > 0) {
                        if (defSide === 'enemy') b.enemyShake = Math.max(b.enemyShake || 0, shake);
                        else b.playerShake = Math.max(b.playerShake || 0, shake);
                    }
                    break;
                }
                case 'attackMiss': {
                    const defSide = payload.defenderSide === 'player' ? 'player' : 'enemy';
                    this.playSound('miss');
                    if (!reduced) {
                        this.dodge[defSide] = { timer: DODGE_DURATION, duration: DODGE_DURATION };
                    }
                    break;
                }
                case 'recoil': {
                    const side = payload.attackerSide === 'enemy' ? 'enemy' : 'player';
                    this.playSound('recoil');
                    if (b) {
                        if (side === 'enemy') {
                            b.enemyShake = Math.max(b.enemyShake || 0, 2.8);
                            b.enemyFlash = Math.max(b.enemyFlash || 0, 0.75);
                        } else {
                            b.playerShake = Math.max(b.playerShake || 0, 2.8);
                            b.playerFlash = Math.max(b.playerFlash || 0, 0.75);
                        }
                    }
                    break;
                }
                case 'confusionSelfHit': {
                    const side = payload.side === 'enemy' ? 'enemy' : 'player';
                    this.playSound('recoil');
                    if (b) {
                        if (side === 'enemy') {
                            b.enemyShake = Math.max(b.enemyShake || 0, 2.6);
                            b.enemyFlash = Math.max(b.enemyFlash || 0, 0.8);
                        } else {
                            b.playerShake = Math.max(b.playerShake || 0, 2.6);
                            b.playerFlash = Math.max(b.playerFlash || 0, 0.8);
                        }
                    }
                    this.spawnParticles('status', side, STATUS_COLORS.confuse, 0.5);
                    break;
                }
                case 'faint': {
                    const side = payload.side === 'enemy' ? 'enemy' : 'player';
                    this.playSound('faint');
                    this.faint[side] = {
                        active: !reduced,
                        progress: reduced ? 1 : 0,
                        done: reduced
                    };
                    break;
                }
                case 'statusInflict': {
                    const side = payload.side === 'enemy' ? 'enemy' : 'player';
                    const color = STATUS_COLORS[payload.status] || '#fff4b5';
                    this.playSound('statusInflict');
                    this.spawnParticles('status', side, color, 0.6);
                    break;
                }
                case 'statusTick': {
                    const side = payload.side === 'enemy' ? 'enemy' : 'player';
                    const color = STATUS_COLORS[payload.status] || '#F83048';
                    this.playSound('statusTick');
                    if (b) {
                        if (side === 'enemy') {
                            b.enemyShake = Math.max(b.enemyShake || 0, 2.2);
                            b.enemyFlash = Math.max(b.enemyFlash || 0, 0.7);
                        } else {
                            b.playerShake = Math.max(b.playerShake || 0, 2.2);
                            b.playerFlash = Math.max(b.playerFlash || 0, 0.7);
                        }
                    }
                    this.spawnParticles('status', side, color, 0.5);
                    break;
                }
                case 'statChange': {
                    const side = payload.side === 'enemy' ? 'enemy' : 'player';
                    const raised = (payload.delta || 0) > 0;
                    this.playSound(raised ? 'statUp' : 'statDown');
                    this.spawnParticles(raised ? 'statUp' : 'statDown', side, raised ? '#69e8a8' : '#f28b50', 0.55);
                    break;
                }
                case 'itemHeal': {
                    const side = payload.side === 'enemy' ? 'enemy' : 'player';
                    this.playSound('heal');
                    this.spawnParticles('heal', side, '#6ce68b', 0.65);
                    break;
                }
                case 'itemCure': {
                    const side = payload.side === 'enemy' ? 'enemy' : 'player';
                    this.playSound('itemCure');
                    this.spawnParticles('cure', side, '#76e0ff', 0.65);
                    break;
                }
                case 'itemPP': {
                    const side = payload.side === 'enemy' ? 'enemy' : 'player';
                    this.playSound('ppRestore');
                    this.spawnParticles('pp', side, '#f7d96c', 0.65);
                    break;
                }
                case 'switchIn': {
                    const side = payload.side === 'enemy' ? 'enemy' : 'player';
                    this.playSound('switchIn');
                    this.faint[side] = { active: false, progress: 0, done: false };
                    if (!reduced) {
                        this.switchIn[side] = { timer: SWITCH_DURATION, duration: SWITCH_DURATION };
                    }
                    break;
                }
                case 'ballThrow':
                    this.playSound('ballThrow');
                    this.ball = {
                        phase: 'throw',
                        timer: 0,
                        duration: BALL_THROW_DURATION,
                        wobbleCount: 0,
                        wobbleTimer: 0,
                        wobbleDir: 1
                    };
                    break;
                case 'ballWobble': {
                    const count = payload.count || 1;
                    this.playSound('ballWobble');
                    this.ball = {
                        phase: 'wobble',
                        timer: 0,
                        duration: 0.45,
                        wobbleCount: count,
                        wobbleTimer: reduced ? 0 : 0.35,
                        wobbleDir: count % 2 === 0 ? -1 : 1
                    };
                    break;
                }
                case 'ballCatch':
                    this.playSound('catch');
                    this.ball = {
                        phase: 'caught',
                        timer: 0,
                        duration: 0.8,
                        wobbleCount: payload.shakes || 4,
                        wobbleTimer: 0,
                        wobbleDir: 1
                    };
                    this.spawnParticles('heal', 'enemy', '#f6d15c', 0.75);
                    break;
                case 'ballBreakout':
                    this.playSound('ballBreakout');
                    this.ball = null;
                    this.spawnParticles('breakout', 'enemy', '#ffdd7e', 0.45);
                    break;
            }
        }

        update(deltaTime) {
            const dt = Math.max(0, Number(deltaTime) || 0);
            const reduced = this.isReducedMotion();
            let hitStopped = false;

            if (reduced) {
                this.hitStop = 0;
            } else if (this.hitStop > 0) {
                this.hitStop = Math.max(0, this.hitStop - dt);
                hitStopped = this.hitStop > 0;
            }

            for (const side of ['player', 'enemy']) {
                const f = this.faint[side];
                if (f.active) {
                    if (reduced) {
                        f.progress = 1;
                        f.active = false;
                        f.done = true;
                    } else {
                        f.progress = Math.min(1, f.progress + dt / FAINT_DURATION);
                        if (f.progress >= 1) {
                            f.active = false;
                            f.done = true;
                        }
                    }
                }
                if (this.dodge[side].timer > 0) {
                    this.dodge[side].timer = reduced ? 0 : Math.max(0, this.dodge[side].timer - dt);
                }
                if (this.switchIn[side].timer > 0) {
                    this.switchIn[side].timer = reduced ? 0 : Math.max(0, this.switchIn[side].timer - dt);
                }
            }

            for (let i = this.particles.length - 1; i >= 0; i--) {
                const p = this.particles[i];
                p.timer += dt;
                if (p.timer >= p.duration) this.particles.splice(i, 1);
            }

            if (this.ball) {
                this.ball.timer += dt;
                if (this.ball.wobbleTimer > 0) {
                    this.ball.wobbleTimer = reduced ? 0 : Math.max(0, this.ball.wobbleTimer - dt);
                }
            }

            return hitStopped;
        }

        fastForward() {
            this.hitStop = 0;
            for (const side of ['player', 'enemy']) {
                if (this.faint[side].active) {
                    this.faint[side].progress = 1;
                    this.faint[side].active = false;
                    this.faint[side].done = true;
                }
                this.dodge[side].timer = 0;
                this.switchIn[side].timer = 0;
            }
            this.particles.length = 0;
            if (this.ball && this.ball.phase !== 'caught') {
                this.ball = null;
            }
        }

        getImpactScale(side) {
            return this.impactScale[side === 'enemy' ? 'enemy' : 'player'] || 1;
        }

        getSpriteTransform(side, train) {
            const key = side === 'enemy' ? 'enemy' : 'player';
            const reduced = this.isReducedMotion();
            const fainted = !!(train && train.fainted);
            if (reduced) {
                return { dx: 0, dy: 0, alpha: fainted ? 0.45 : 1 };
            }

            let dx = 0;
            let dy = 0;
            let alpha = 1;

            const dodge = this.dodge[key];
            if (dodge && dodge.timer > 0) {
                const t = 1 - dodge.timer / Math.max(0.01, dodge.duration);
                dx += Math.sin(t * Math.PI) * (key === 'enemy' ? 28 : -28);
            }

            const slide = this.switchIn[key];
            if (slide && slide.timer > 0) {
                const t = 1 - slide.timer / Math.max(0.01, slide.duration);
                const easeOut = 1 - (1 - t) * (1 - t);
                dx += (1 - easeOut) * (key === 'enemy' ? 110 : -110);
            }

            const f = this.faint[key];
            if (f && (f.active || (fainted && f.done))) {
                dy += f.progress * 54;
                alpha = Math.max(0.25, 1 - f.progress * 0.65);
            } else if (fainted) {
                dy += 54;
                alpha = 0.35;
            }

            return { dx, dy, alpha };
        }

        render(ctx) {
            if (!ctx) return;
            const reduced = this.isReducedMotion();
            const gfx = typeof BattleGraphics !== 'undefined'
                ? BattleGraphics
                : (typeof window !== 'undefined' ? window.BattleGraphics : null);
            if (!gfx) return;

            if (typeof gfx.drawParticles === 'function') {
                for (const p of this.particles) {
                    const center = SIDE_CENTERS[p.side] || SIDE_CENTERS.player;
                    const progress = p.timer / Math.max(0.01, p.duration);
                    gfx.drawParticles(ctx, center.x, center.y, p.kind, p.color, progress, reduced);
                }
            }

            if (this.ball && typeof gfx.drawTrainball === 'function') {
                gfx.drawTrainball(ctx, this.ball, reduced);
            }
        }
    }

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = BattleFeedback;
    }
    if (typeof window !== 'undefined') {
        window.BattleFeedback = BattleFeedback;
    }
    if (globalScope && typeof globalScope === 'object') {
        globalScope.BattleFeedback = BattleFeedback;
    }
})(typeof globalThis !== 'undefined' ? globalThis : this);
