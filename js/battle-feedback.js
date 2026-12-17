/**
 * Grand Transit Battle Feedback Director
 *
 * Owns semantic battle feedback routing (SFX dispatch + timed canvas effects +
 * sprite motion transforms + hit-stop), keeping js/battle.js focused on combat
 * rules while staying headless-safe in Node and honoring reduced-motion rules.
 */

const STATUS_EFFECT_COLORS = Object.freeze({
    paralyze: '#f8d038',
    burn: '#f85838',
    poison: '#b458c8',
    sleep: '#7890e0',
    freeze: '#78d8f8',
    confuse: '#f078b8'
});

const SIDE_ANCHORS = Object.freeze({
    enemy: { x: 574, y: 205 },
    player: { x: 196, y: 388 }
});

const HIT_STOP_DURATIONS = Object.freeze({
    resist: 0.025,
    normal: 0.045,
    super: 0.08,
    crit: 0.11
});

function feedbackPrefersReducedMotion(battle) {
    if (battle && battle.constructor && typeof battle.constructor.prefersReducedMotion === 'function') {
        return !!battle.constructor.prefersReducedMotion();
    }
    if (typeof window !== 'undefined' && window) {
        try {
            if (window.ConductedMotionSafety && typeof window.ConductedMotionSafety.prefersReducedMotion === 'function') {
                return !!window.ConductedMotionSafety.prefersReducedMotion();
            }
            if (typeof window.matchMedia === 'function') {
                const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
                return !!(mql && mql.matches);
            }
        } catch (_) {
            return false;
        }
    }
    return false;
}

class BattleFeedback {
    constructor(battle = null) {
        this.battle = battle;
        this.hitStopTimer = 0;
        this.particles = [];
        this.impactRings = [];
        this.collapse = {
            player: { active: false, progress: 0, duration: 0.55, collapsed: false },
            enemy: { active: false, progress: 0, duration: 0.55, collapsed: false }
        };
        this.dodge = {
            player: { active: false, timer: 0, duration: 0.32 },
            enemy: { active: false, timer: 0, duration: 0.32 }
        };
        this.slide = {
            player: { active: false, timer: 0, duration: 0.34 },
            enemy: { active: false, timer: 0, duration: 0.34 }
        };
        this.captureBall = null;
        this.lastEvent = null;
    }

    isReducedMotion() {
        return feedbackPrefersReducedMotion(this.battle);
    }

    isHitStopped() {
        return this.hitStopTimer > 0;
    }

    playSound(name) {
        if (!name || !this.battle) return;
        if (typeof this.battle.playSound === 'function') {
            this.battle.playSound(name);
            return;
        }
        if (this.battle.game && this.battle.game.audio && typeof this.battle.game.audio.playSound === 'function') {
            this.battle.game.audio.playSound(name);
        }
    }

    anchorFor(side) {
        return SIDE_ANCHORS[side] || SIDE_ANCHORS.enemy;
    }

    spawnParticles(side, count, config = {}) {
        const anchor = this.anchorFor(side);
        const spreadX = config.spreadX ?? 44;
        const spreadY = config.spreadY ?? 28;
        const life = config.life ?? 0.55;
        const shape = config.shape || 'square';
        const color = config.color || '#fff4b5';
        const altColor = config.altColor || color;
        const vxBase = config.vx || 0;
        const vyBase = config.vy || 0;
        const radial = !!config.radial;
        const size = config.size || 6;

        for (let i = 0; i < count; i++) {
            const angle = (Math.PI * 2 * i) / Math.max(1, count);
            const frac = count > 1 ? (i / (count - 1)) - 0.5 : 0;
            const sx = anchor.x + (radial ? Math.cos(angle) * 14 : frac * spreadX * 2);
            const sy = anchor.y + (radial ? Math.sin(angle) * 14 : ((i % 3) - 1) * spreadY * 0.5);
            const vx = radial ? Math.cos(angle) * (config.speed || 95) : vxBase + Math.cos(angle) * 16;
            const vy = radial ? Math.sin(angle) * (config.speed || 95) : vyBase - (i % 2) * 14;
            this.particles.push({
                x: sx,
                y: sy,
                staticX: sx,
                staticY: sy,
                vx,
                vy,
                life,
                maxLife: life,
                color: i % 2 === 0 ? color : altColor,
                shape,
                size
            });
        }
    }

    emit(event, payload = {}) {
        const reduced = this.isReducedMotion();
        this.lastEvent = { event, payload };

        switch (event) {
            case 'menu_cursor':
                this.playSound('cursor');
                break;

            case 'menu_confirm':
                this.playSound('select');
                break;

            case 'menu_cancel':
                this.playSound('cancel');
                break;

            case 'flee':
                this.playSound(payload.blocked ? 'cancel' : 'flee');
                break;

            case 'hit': {
                const targetSide = payload.targetSide === 'player' ? 'player' : 'enemy';
                const eff = payload.effectiveness !== undefined ? payload.effectiveness : 1;
                const critical = !!payload.critical;
                let tier = 'normal';
                let sound = 'hit';
                if (critical) {
                    tier = 'crit';
                    sound = 'hit_crit';
                } else if (eff > 1) {
                    tier = 'super';
                    sound = 'hit_super';
                } else if (eff < 1) {
                    tier = 'resist';
                    sound = 'hit_resist';
                }
                this.playSound(sound);

                const anchor = this.anchorFor(targetSide);
                this.impactRings.push({
                    x: anchor.x,
                    y: anchor.y,
                    tier,
                    timer: 0,
                    duration: tier === 'crit' ? 0.38 : tier === 'super' ? 0.34 : 0.26,
                    color: payload.color || null
                });

                if (!reduced) {
                    this.hitStopTimer = Math.max(this.hitStopTimer, HIT_STOP_DURATIONS[tier] || 0.045);
                    if (this.battle) {
                        const shake = tier === 'crit' ? 4.5 : tier === 'super' ? 3.5 : tier === 'resist' ? 1.2 : 2.2;
                        if (targetSide === 'enemy') this.battle.enemyShake = Math.max(this.battle.enemyShake || 0, shake);
                        else this.battle.playerShake = Math.max(this.battle.playerShake || 0, shake);
                    }
                }
                break;
            }

            case 'miss': {
                const targetSide = payload.targetSide === 'player' ? 'player' : 'enemy';
                this.playSound('miss');
                this.dodge[targetSide] = { active: true, timer: 0, duration: 0.32 };
                this.spawnParticles(targetSide, 4, {
                    color: '#dce8ee',
                    altColor: '#9fb8c7',
                    shape: 'square',
                    size: 4,
                    vx: targetSide === 'enemy' ? 40 : -40,
                    vy: -12,
                    life: 0.32
                });
                break;
            }

            case 'recoil': {
                const side = payload.side === 'enemy' ? 'enemy' : 'player';
                this.playSound('recoil');
                if (!reduced && this.battle) {
                    if (side === 'enemy') this.battle.enemyShake = Math.max(this.battle.enemyShake || 0, 2.8);
                    else this.battle.playerShake = Math.max(this.battle.playerShake || 0, 2.8);
                }
                this.spawnParticles(side, 6, {
                    color: '#ff935c',
                    altColor: '#ffe08a',
                    radial: true,
                    speed: 65,
                    shape: 'square',
                    size: 5,
                    life: 0.38
                });
                break;
            }

            case 'faint': {
                const side = payload.side === 'player' ? 'player' : 'enemy';
                this.playSound('faint');
                this.collapse[side] = {
                    active: !reduced,
                    progress: reduced ? 1 : 0,
                    duration: 0.55,
                    collapsed: reduced
                };
                break;
            }

            case 'status_inflict': {
                const targetSide = payload.targetSide === 'player' ? 'player' : 'enemy';
                const color = STATUS_EFFECT_COLORS[payload.status] || '#e8c858';
                this.playSound('status_inflict');
                this.spawnParticles(targetSide, 8, {
                    color,
                    altColor: '#fff6d6',
                    shape: 'circle',
                    size: 7,
                    vy: -38,
                    life: 0.55
                });
                break;
            }

            case 'status_tick': {
                const side = payload.side === 'enemy' ? 'enemy' : 'player';
                const color = STATUS_EFFECT_COLORS[payload.status] || '#f85838';
                this.playSound('status_tick');
                if (!reduced && this.battle) {
                    if (side === 'enemy') {
                        this.battle.enemyShake = Math.max(this.battle.enemyShake || 0, 2.2);
                        this.battle.enemyFlash = Math.max(this.battle.enemyFlash || 0, 0.7);
                    } else {
                        this.battle.playerShake = Math.max(this.battle.playerShake || 0, 2.2);
                        this.battle.playerFlash = Math.max(this.battle.playerFlash || 0, 0.7);
                    }
                }
                this.spawnParticles(side, 6, {
                    color,
                    altColor: '#ffd4a3',
                    shape: 'circle',
                    size: 6,
                    vy: -42,
                    life: 0.45
                });
                break;
            }

            case 'stat_change': {
                const targetSide = payload.targetSide === 'player' ? 'player' : 'enemy';
                const up = (payload.delta || 0) > 0;
                this.playSound(up ? 'stat_up' : 'stat_down');
                this.spawnParticles(targetSide, 6, {
                    color: up ? '#6be0ff' : '#ff8c66',
                    altColor: up ? '#fff2a6' : '#ffd0a8',
                    shape: up ? 'chevron_up' : 'chevron_down',
                    size: 7,
                    vy: up ? -52 : 52,
                    life: 0.52
                });
                break;
            }

            case 'item_heal': {
                const side = payload.side === 'enemy' ? 'enemy' : 'player';
                this.playSound('heal');
                this.spawnParticles(side, 8, {
                    color: '#6ee088',
                    altColor: '#fff5b8',
                    shape: 'sparkle',
                    size: 6,
                    vy: -54,
                    life: 0.6
                });
                break;
            }

            case 'item_cure': {
                const side = payload.side === 'enemy' ? 'enemy' : 'player';
                this.playSound('item_cure');
                this.spawnParticles(side, 8, {
                    color: '#7ef2d4',
                    altColor: '#ffffff',
                    shape: 'sparkle',
                    size: 6,
                    vy: -50,
                    life: 0.58
                });
                break;
            }

            case 'item_pp': {
                const side = payload.side === 'enemy' ? 'enemy' : 'player';
                this.playSound('pp_restore');
                this.spawnParticles(side, 8, {
                    color: '#78b8ff',
                    altColor: '#e2c8ff',
                    shape: 'sparkle',
                    size: 6,
                    vy: -56,
                    life: 0.58
                });
                break;
            }

            case 'switch_in': {
                const side = payload.side === 'enemy' ? 'enemy' : 'player';
                this.playSound('switch_in');
                this.collapse[side] = { active: false, progress: 0, duration: 0.55, collapsed: false };
                this.slide[side] = {
                    active: !reduced,
                    timer: 0,
                    duration: 0.34
                };
                break;
            }

            case 'ball_throw': {
                if (payload.blocked) {
                    this.playSound('cancel');
                    break;
                }
                this.playSound('ball_throw');
                this.captureBall = {
                    phase: 'throw',
                    timer: 0,
                    duration: 0.45,
                    x: reduced ? SIDE_ANCHORS.enemy.x : 190,
                    y: reduced ? SIDE_ANCHORS.enemy.y + 38 : 380,
                    wobbleAngle: 0,
                    wobbleTimer: 0,
                    wobbleDuration: 0.36,
                    glow: 0,
                    caught: false
                };
                break;
            }

            case 'ball_wobble': {
                this.playSound('ball_wobble');
                if (!this.captureBall) {
                    this.captureBall = {
                        phase: 'wobble',
                        timer: 0,
                        duration: 0.45,
                        x: SIDE_ANCHORS.enemy.x,
                        y: SIDE_ANCHORS.enemy.y + 38,
                        wobbleAngle: 0,
                        wobbleTimer: 0,
                        wobbleDuration: 0.36,
                        glow: 0,
                        caught: false
                    };
                }
                this.captureBall.phase = 'wobble';
                this.captureBall.x = SIDE_ANCHORS.enemy.x;
                this.captureBall.y = SIDE_ANCHORS.enemy.y + 38;
                this.captureBall.wobbleTimer = 0;
                this.captureBall.glow = reduced ? 0 : 0.7;
                break;
            }

            case 'ball_catch': {
                this.playSound('catch');
                this.captureBall = {
                    phase: 'caught',
                    timer: 0,
                    duration: 0.5,
                    x: SIDE_ANCHORS.enemy.x,
                    y: SIDE_ANCHORS.enemy.y + 38,
                    wobbleAngle: 0,
                    wobbleTimer: 0,
                    wobbleDuration: 0.36,
                    glow: 0.4,
                    caught: true
                };
                this.spawnParticles('enemy', 10, {
                    color: '#ffe066',
                    altColor: '#98f5a8',
                    shape: 'sparkle',
                    size: 7,
                    radial: true,
                    speed: 75,
                    life: 0.65
                });
                break;
            }

            case 'ball_breakout': {
                this.playSound('ball_breakout');
                this.captureBall = null;
                this.spawnParticles('enemy', 10, {
                    color: '#ff9666',
                    altColor: '#fff4c2',
                    shape: 'square',
                    size: 6,
                    radial: true,
                    speed: 110,
                    life: 0.42
                });
                break;
            }
        }
    }

    update(deltaTime) {
        if (!Number.isFinite(deltaTime) || deltaTime <= 0) return;
        const reduced = this.isReducedMotion();

        if (this.hitStopTimer > 0) {
            this.hitStopTimer = reduced ? 0 : Math.max(0, this.hitStopTimer - deltaTime);
        }

        for (const side of ['player', 'enemy']) {
            const col = this.collapse[side];
            if (col.active) {
                if (reduced) {
                    col.progress = 1;
                    col.active = false;
                    col.collapsed = true;
                } else {
                    col.progress = Math.min(1, col.progress + deltaTime / col.duration);
                    if (col.progress >= 1) {
                        col.active = false;
                        col.collapsed = true;
                    }
                }
            }

            const dg = this.dodge[side];
            if (dg.active) {
                dg.timer += deltaTime;
                if (dg.timer >= dg.duration) {
                    dg.active = false;
                    dg.timer = 0;
                }
            }

            const sl = this.slide[side];
            if (sl.active) {
                if (reduced) {
                    sl.active = false;
                    sl.timer = 0;
                } else {
                    sl.timer += deltaTime;
                    if (sl.timer >= sl.duration) {
                        sl.active = false;
                        sl.timer = 0;
                    }
                }
            }
        }

        for (let i = this.impactRings.length - 1; i >= 0; i--) {
            const ring = this.impactRings[i];
            ring.timer += deltaTime;
            if (ring.timer >= ring.duration) this.impactRings.splice(i, 1);
        }

        for (let i = this.particles.length - 1; i >= 0; i--) {
            const p = this.particles[i];
            p.life -= deltaTime;
            if (p.life <= 0) {
                this.particles.splice(i, 1);
                continue;
            }
            if (!reduced) {
                p.x += p.vx * deltaTime;
                p.y += p.vy * deltaTime;
            }
        }

        if (this.captureBall) {
            const ball = this.captureBall;
            if (ball.phase === 'throw') {
                ball.timer += deltaTime;
                const t = Math.min(1, ball.timer / ball.duration);
                if (reduced) {
                    ball.x = SIDE_ANCHORS.enemy.x;
                    ball.y = SIDE_ANCHORS.enemy.y + 38;
                    ball.wobbleAngle = 0;
                } else {
                    const startX = 190;
                    const startY = 380;
                    const endX = SIDE_ANCHORS.enemy.x;
                    const endY = SIDE_ANCHORS.enemy.y + 38;
                    const arcHeight = 140;
                    ball.x = startX + (endX - startX) * t;
                    ball.y = startY + (endY - startY) * t - Math.sin(t * Math.PI) * arcHeight;
                    ball.wobbleAngle = t * Math.PI * 2;
                }
                if (t >= 1) {
                    ball.phase = 'wobble';
                    ball.wobbleAngle = 0;
                    ball.wobbleTimer = ball.wobbleDuration;
                }
            } else if (ball.phase === 'wobble') {
                ball.x = SIDE_ANCHORS.enemy.x;
                ball.y = SIDE_ANCHORS.enemy.y + 38;
                if (ball.wobbleTimer < ball.wobbleDuration) {
                    ball.wobbleTimer = Math.min(ball.wobbleDuration, ball.wobbleTimer + deltaTime);
                    const p = ball.wobbleTimer / ball.wobbleDuration;
                    ball.wobbleAngle = reduced ? 0 : Math.sin(p * Math.PI * 2) * 0.36 * (1 - p * 0.4);
                } else {
                    ball.wobbleAngle = 0;
                }
                if (ball.glow > 0) ball.glow = Math.max(0, ball.glow - deltaTime * 2);
            } else if (ball.phase === 'caught') {
                ball.x = SIDE_ANCHORS.enemy.x;
                ball.y = SIDE_ANCHORS.enemy.y + 38;
                ball.wobbleAngle = 0;
                if (ball.glow > 0) ball.glow = Math.max(0, ball.glow - deltaTime * 1.2);
            }
        }
    }

    fastForward() {
        this.hitStopTimer = 0;
        this.particles.length = 0;
        this.impactRings.length = 0;

        for (const side of ['player', 'enemy']) {
            this.dodge[side].active = false;
            this.dodge[side].timer = 0;
            this.slide[side].active = false;
            this.slide[side].timer = 0;
            if (this.collapse[side].active) {
                this.collapse[side].active = false;
                this.collapse[side].progress = 1;
                this.collapse[side].collapsed = true;
            }
        }

        if (this.captureBall) {
            if (this.captureBall.phase === 'caught') {
                this.captureBall.x = SIDE_ANCHORS.enemy.x;
                this.captureBall.y = SIDE_ANCHORS.enemy.y + 38;
                this.captureBall.wobbleAngle = 0;
                this.captureBall.glow = 0;
            } else {
                this.captureBall = null;
            }
        }
    }

    getSpriteTransform(side, train, reducedMotion) {
        const reduced = reducedMotion !== undefined ? !!reducedMotion : this.isReducedMotion();
        let offsetX = 0;
        let offsetY = 0;
        let alpha = 1;
        let hidden = false;

        const dg = this.dodge[side];
        if (!reduced && dg && dg.active) {
            const t = Math.min(1, dg.timer / dg.duration);
            const dir = side === 'enemy' ? 1 : -1;
            offsetX += Math.round(Math.sin(t * Math.PI) * 34 * dir);
        }

        const sl = this.slide[side];
        if (!reduced && sl && sl.active) {
            const t = Math.min(1, sl.timer / sl.duration);
            const easeOut = 1 - Math.pow(1 - t, 2);
            const dir = side === 'enemy' ? 1 : -1;
            offsetX += Math.round((1 - easeOut) * 140 * dir);
        }

        const col = this.collapse[side];
        if (col && (col.active || col.collapsed)) {
            if (reduced) {
                alpha = 0.45;
            } else {
                const eased = col.progress * col.progress;
                offsetY += Math.round(eased * 44);
                alpha = Math.max(0.3, 1 - eased * 0.65);
            }
        } else if (train && train.fainted) {
            alpha = 0.45;
        }

        if (side === 'enemy' && this.captureBall && (this.captureBall.phase === 'wobble' || this.captureBall.phase === 'caught')) {
            hidden = true;
        }

        return { offsetX, offsetY, alpha, hidden };
    }

    render(ctx, reducedMotion) {
        if (!ctx) return;
        const reduced = reducedMotion !== undefined ? !!reducedMotion : this.isReducedMotion();
        const gfx = (typeof BattleGraphics !== 'undefined' && BattleGraphics)
            || (typeof window !== 'undefined' && window.BattleGraphics)
            || (typeof globalThis !== 'undefined' && globalThis.BattleGraphics)
            || null;

        for (const ring of this.impactRings) {
            const progress = Math.min(1, ring.timer / ring.duration);
            if (gfx && typeof gfx.drawImpactRing === 'function') {
                gfx.drawImpactRing(ctx, ring.x, ring.y, {
                    progress,
                    tier: ring.tier,
                    color: ring.color,
                    reducedMotion: reduced
                });
            }
        }

        if (this.particles.length > 0) {
            if (gfx && typeof gfx.drawParticles === 'function') {
                gfx.drawParticles(ctx, this.particles, reduced);
            } else {
                ctx.save();
                for (const p of this.particles) {
                    ctx.globalAlpha = Math.max(0, Math.min(1, p.life / Math.max(0.01, p.maxLife)));
                    ctx.fillStyle = p.color || '#fff4b5';
                    ctx.fillRect(Math.round(reduced ? p.staticX : p.x), Math.round(reduced ? p.staticY : p.y), p.size || 5, p.size || 5);
                }
                ctx.restore();
            }
        }

        if (this.captureBall) {
            const b = this.captureBall;
            if (gfx && typeof gfx.drawTrainball === 'function') {
                gfx.drawTrainball(ctx, b.x, b.y, {
                    angle: reduced ? 0 : b.wobbleAngle,
                    glow: reduced ? 0 : b.glow,
                    caught: b.caught
                });
            } else {
                ctx.save();
                ctx.fillStyle = '#c43e35';
                ctx.beginPath();
                ctx.arc(Math.round(b.x), Math.round(b.y), 14, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
            }
        }
    }
}

BattleFeedback.STATUS_EFFECT_COLORS = STATUS_EFFECT_COLORS;
BattleFeedback.HIT_STOP_DURATIONS = HIT_STOP_DURATIONS;

if (typeof module !== 'undefined' && module.exports) {
    module.exports = BattleFeedback;
}
if (typeof window !== 'undefined') {
    window.BattleFeedback = BattleFeedback;
}
