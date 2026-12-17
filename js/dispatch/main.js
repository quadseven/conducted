// Runaway Junction: browser shell and tactile juice controller. Fixed 60 Hz
// simulation, keyboard and touch input, the HUD, and the bridge from game
// events to sound, hitstop, screen-shake, sparks, and switch feedback.
// The rules live in logic.js, the pixels in art.js.
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(
            require('./logic.js'),
            require('./art.js'),
            require('./sound.js')
        );
    } else {
        root.DispatchMain = factory(root.DispatchLogic, root.DispatchArt, root.DispatchSound);
    }
})(typeof self !== 'undefined' ? self : this, function (L, A, S) {
    'use strict';

    const T = A.T;
    const STEP = 1 / 60;

    const JUICE_CONFIG = {
        HITSTOP: {
            crash: 0.08,
            couple: 0.035,
            emergencyBrake: 0.025,
            arriveOnTime: 0.02
        },
        SHAKE: {
            crash: { duration: 0.5, amp: 8 },
            couple: { duration: 0.16, amp: 3 },
            emergencyBrake: { duration: 0.14, amp: 2.5 },
            arriveOnTime: { duration: 0.1, amp: 2 },
            caught: { duration: 0.16, amp: 2.5 }
        },
        FLASH: {
            crash: { duration: 0.18, alpha: 0.45 },
            couple: { duration: 0.1, alpha: 0.22 },
            arriveOnTime: { duration: 0.1, alpha: 0.18 },
            caught: { duration: 0.14, alpha: 0.22 }
        },
        SPARK: {
            maxSparks: 96,
            brakeMinSpeed: 1.0,
            emergencyBrakeMinSpeed: 1.8,
            junctionMinSpeed: 1.5,
            collisionCount: 24,
            arriveCount: 8,
            clearCount: 16,
            lifeMin: 0.16,
            lifeMax: 0.42
        },
        SWITCH_PULSE_DURATION: 0.24,
        GATE_PULSE_DURATION: 0.28,
        TRANSITION_DURATION: 0.35,
        BRAKE_COOLDOWN: 0.35
    };

    const ROUND_TONICS = [57, 60, 55, 62, 59];
    function roundTonic(r) {
        const n = typeof r === 'number' && Number.isFinite(r) && r >= 1 ? Math.floor(r) : 1;
        return ROUND_TONICS[(n - 1) % ROUND_TONICS.length];
    }

    function warn(msg, err) {
        if (typeof console !== 'undefined' && typeof console.warn === 'function') {
            console.warn('[DispatchMain] ' + msg, err);
        }
    }

    function detectReducedMotion(win) {
        const target = win !== undefined ? win : (typeof window !== 'undefined' ? window : null);
        if (!target || typeof target.matchMedia !== 'function') return false;
        try {
            const mql = target.matchMedia('(prefers-reduced-motion: reduce)');
            return Boolean(mql && mql.matches);
        } catch (err) {
            warn('prefers-reduced-motion check failed:', err);
            return false;
        }
    }

    function prefersReducedMotion(win) {
        const target = win !== undefined ? win : (typeof window !== 'undefined' ? window : null);
        if (target && target.ConductedMotionSafety && typeof target.ConductedMotionSafety.prefersReducedMotion === 'function') {
            try {
                return Boolean(target.ConductedMotionSafety.prefersReducedMotion());
            } catch (err) {
                warn('ConductedMotionSafety.prefersReducedMotion check failed:', err);
            }
        }
        return detectReducedMotion(target);
    }

    function createJuice(opts) {
        const cfg = opts || {};
        const rand = typeof cfg.rng === 'function' ? cfg.rng : Math.random;
        const juice = {
            reducedMotion: Boolean(cfg.reducedMotion),
            hitstop: 0,
            shakeTime: 0,
            shakeDuration: 0,
            shakeAmp: 0,
            flash: null,
            switchPulses: [],
            gatePulses: [],
            sparks: [],
            transition: null,
            streak: 0,
            brakeCooldown: 0,
            wasBraking: false,
            trainHeadTiles: new Map()
        };

        juice.reset = function (resetOpts) {
            const keepStreak = Boolean(resetOpts && resetOpts.keepStreak);
            juice.hitstop = 0;
            juice.shakeTime = 0;
            juice.shakeDuration = 0;
            juice.shakeAmp = 0;
            juice.flash = null;
            juice.switchPulses = [];
            juice.gatePulses = [];
            juice.sparks = [];
            juice.transition = null;
            juice.brakeCooldown = 0;
            juice.wasBraking = false;
            juice.trainHeadTiles.clear();
            if (!keepStreak) juice.streak = 0;
        };

        juice.setReducedMotion = function (enabled) {
            juice.reducedMotion = Boolean(enabled);
            if (juice.reducedMotion) {
                juice.shakeTime = 0;
                juice.shakeDuration = 0;
                juice.shakeAmp = 0;
                juice.flash = null;
                juice.switchPulses = [];
                juice.gatePulses = [];
                juice.sparks = [];
                juice.transition = null;
            }
        };

        juice.triggerHitstop = function (duration) {
            if (typeof duration === 'number' && Number.isFinite(duration) && duration > 0) {
                juice.hitstop = Math.max(juice.hitstop, duration);
            }
        };

        juice.triggerShake = function (duration, amp) {
            if (juice.reducedMotion) return;
            if (!(duration > 0) || !(amp > 0)) return;
            if (amp > juice.shakeAmp || juice.shakeTime <= 0) {
                juice.shakeAmp = amp;
            }
            juice.shakeDuration = Math.max(juice.shakeDuration, duration);
            juice.shakeTime = Math.max(juice.shakeTime, duration);
        };

        juice.triggerFlash = function (color, duration, peakAlpha) {
            if (juice.reducedMotion) return;
            if (!(duration > 0) || !(peakAlpha > 0)) return;
            juice.flash = { color, age: 0, duration, peakAlpha };
        };

        juice.triggerSwitchPulse = function (x, y, diverge, locked) {
            if (juice.reducedMotion) return;
            for (let i = juice.switchPulses.length - 1; i >= 0; i--) {
                if (juice.switchPulses[i].x === x && juice.switchPulses[i].y === y) {
                    juice.switchPulses.splice(i, 1);
                }
            }
            juice.switchPulses.push({
                x,
                y,
                age: 0,
                duration: JUICE_CONFIG.SWITCH_PULSE_DURATION,
                diverge: Boolean(diverge),
                locked: Boolean(locked)
            });
        };

        juice.triggerGatePulse = function (id, cells, red) {
            if (juice.reducedMotion) return;
            if (!Array.isArray(cells) || cells.length === 0) return;
            for (let i = juice.gatePulses.length - 1; i >= 0; i--) {
                if (juice.gatePulses[i].id === id) {
                    juice.gatePulses.splice(i, 1);
                }
            }
            juice.gatePulses.push({
                id,
                cells,
                red: Boolean(red),
                age: 0,
                duration: JUICE_CONFIG.GATE_PULSE_DURATION
            });
        };

        juice.triggerTransition = function (duration) {
            if (juice.reducedMotion) return;
            const dur = typeof duration === 'number' && Number.isFinite(duration) && duration > 0
                ? duration
                : JUICE_CONFIG.TRANSITION_DURATION;
            juice.transition = { age: 0, duration: dur };
        };

        juice.emitSparks = function (x, y, count, speedScale, dirAngle) {
            if (juice.reducedMotion || !(count > 0)) return 0;
            const room = Math.max(0, JUICE_CONFIG.SPARK.maxSparks - juice.sparks.length);
            const n = Math.min(Math.floor(count), room);
            if (n <= 0) return 0;
            const scale = Math.max(0.25, Math.min(2.0, typeof speedScale === 'number' && Number.isFinite(speedScale) ? speedScale : 1));
            const lifeSpan = JUICE_CONFIG.SPARK.lifeMax - JUICE_CONFIG.SPARK.lifeMin;
            for (let i = 0; i < n; i++) {
                const ang = typeof dirAngle === 'number' && Number.isFinite(dirAngle)
                    ? dirAngle + (rand() - 0.5) * 1.4
                    : rand() * Math.PI * 2;
                const spd = (18 + rand() * 44) * scale;
                juice.sparks.push({
                    x: x + (rand() - 0.5) * 4,
                    y: y + (rand() - 0.5) * 4,
                    vx: Math.cos(ang) * spd,
                    vy: Math.sin(ang) * spd - 12 * scale,
                    age: 0,
                    life: JUICE_CONFIG.SPARK.lifeMin + rand() * lifeSpan
                });
            }
            return n;
        };

        juice.onEvent = function (ev, ctx) {
            if (!ev) return { streak: juice.streak };
            const sound = ctx && ctx.sound;
            const world = ctx && ctx.world;
            switch (ev.type) {
                case 'points':
                    if (sound) sound.fx('points');
                    juice.triggerSwitchPulse(ev.x, ev.y, ev.diverge, false);
                    break;
                case 'locked':
                    if (sound) sound.fx('locked');
                    juice.triggerSwitchPulse(ev.x, ev.y, false, true);
                    break;
                case 'gate':
                    if (world && world.layout && Array.isArray(world.layout.gates)) {
                        const g = world.layout.gates.find(gg => gg.id === ev.id);
                        if (g) juice.triggerGatePulse(ev.id, g.cells, ev.red);
                    }
                    break;
                case 'arrive':
                    if (ev.onTime) {
                        juice.streak += 1;
                        if (sound) sound.fx('arrive', { onTime: true, streak: juice.streak });
                        juice.triggerHitstop(JUICE_CONFIG.HITSTOP.arriveOnTime);
                        juice.triggerShake(JUICE_CONFIG.SHAKE.arriveOnTime.duration, JUICE_CONFIG.SHAKE.arriveOnTime.amp);
                        juice.triggerFlash(A.P.gold, JUICE_CONFIG.FLASH.arriveOnTime.duration, JUICE_CONFIG.FLASH.arriveOnTime.alpha);
                        if (world && world.layout && world.layout.portals) {
                            const portal = world.layout.portals.find(q => q.line === ev.line && q.role === 'out');
                            if (portal) {
                                juice.emitSparks((portal.x + 0.5) * T, (portal.y + 0.5) * T, JUICE_CONFIG.SPARK.arriveCount, 0.85);
                            }
                        }
                    } else {
                        juice.streak = 0;
                        if (sound) sound.fx('arrive', { onTime: false, streak: 0 });
                    }
                    break;
                case 'couple':
                    if (sound) sound.fx('couple');
                    juice.triggerHitstop(JUICE_CONFIG.HITSTOP.couple);
                    juice.triggerShake(JUICE_CONFIG.SHAKE.couple.duration, JUICE_CONFIG.SHAKE.couple.amp);
                    juice.triggerFlash(A.P.gold, JUICE_CONFIG.FLASH.couple.duration, JUICE_CONFIG.FLASH.couple.alpha);
                    break;
                case 'caught':
                case 'secured':
                    juice.triggerShake(JUICE_CONFIG.SHAKE.caught.duration, JUICE_CONFIG.SHAKE.caught.amp);
                    juice.triggerFlash(A.P.gold, JUICE_CONFIG.FLASH.caught.duration, JUICE_CONFIG.FLASH.caught.alpha);
                    if (world && world.runaway) {
                        const pt = L.pointBack(world.runaway, 0.5);
                        if (pt && Number.isFinite(pt.x) && Number.isFinite(pt.y)) {
                            juice.emitSparks(pt.x * T, pt.y * T, JUICE_CONFIG.SPARK.clearCount, 1.1);
                        }
                    }
                    break;
                case 'crash':
                    juice.streak = 0;
                    juice.triggerHitstop(JUICE_CONFIG.HITSTOP.crash);
                    juice.triggerShake(JUICE_CONFIG.SHAKE.crash.duration, JUICE_CONFIG.SHAKE.crash.amp);
                    juice.triggerFlash(A.P.red, JUICE_CONFIG.FLASH.crash.duration, JUICE_CONFIG.FLASH.crash.alpha);
                    juice.emitSparks((ev.x || 0) * T, (ev.y || 0) * T, JUICE_CONFIG.SPARK.collisionCount, 1.5);
                    break;
                default:
                    break;
            }
            return { streak: juice.streak };
        };

        juice.onStepTrains = function (world, sound) {
            if (!world) return;
            const p = world.player;
            const isBraking = Boolean(p && p.throttle < 0 && p.speed >= JUICE_CONFIG.SPARK.brakeMinSpeed);
            if (isBraking) {
                if (!juice.wasBraking && juice.brakeCooldown <= 0 && p.speed >= JUICE_CONFIG.SPARK.emergencyBrakeMinSpeed) {
                    if (sound && typeof sound.fx === 'function') sound.fx('brake');
                    juice.triggerHitstop(JUICE_CONFIG.HITSTOP.emergencyBrake);
                    juice.triggerShake(JUICE_CONFIG.SHAKE.emergencyBrake.duration, JUICE_CONFIG.SHAKE.emergencyBrake.amp);
                    juice.brakeCooldown = JUICE_CONFIG.BRAKE_COOLDOWN;
                }
                const ratio = Math.min(1, p.speed / L.TUNING.playerMax);
                if (rand() < 0.35 + ratio * 0.65) {
                    const pose = L.carPoses(p)[0];
                    const count = Math.max(1, Math.round(ratio * 3));
                    juice.emitSparks(pose.x * T, pose.y * T, count, 0.45 + ratio * 0.9, pose.angle + Math.PI);
                }
            }
            juice.wasBraking = isBraking;

            const r = world.runaway;
            if (r && !r.coupled && r.speed > 2.8 && rand() < (r.speed - 2.5) * 0.12) {
                const pt = L.pointBack(r, r.cars - 0.2);
                juice.emitSparks(pt.x * T, pt.y * T, 1, r.speed / L.TUNING.playerMax);
            }

            const liveIds = new Set();
            for (const tr of world.trains || []) {
                liveIds.add(tr.id);
                const h = tr.path[tr.path.length - 1];
                const k = L.key(h.x, h.y);
                const prev = juice.trainHeadTiles.get(tr.id);
                if (prev !== undefined && prev !== k) {
                    const tile = world.layout.tiles.get(k);
                    if (tile && tile.kind === 'switch' && tr.speed >= JUICE_CONFIG.SPARK.junctionMinSpeed) {
                        const ratio = Math.min(1.5, tr.speed / L.TUNING.playerMax);
                        const count = Math.max(2, Math.round(2 + ratio * 6));
                        juice.emitSparks((h.x + 0.5) * T, (h.y + 0.5) * T, count, 0.7 + ratio * 0.7);
                    }
                }
                juice.trainHeadTiles.set(tr.id, k);
            }
            for (const id of juice.trainHeadTiles.keys()) {
                if (!liveIds.has(id)) juice.trainHeadTiles.delete(id);
            }
        };

        juice.update = function (dt) {
            if (!(dt > 0)) return;
            if (juice.hitstop > 0) juice.hitstop = Math.max(0, juice.hitstop - dt);
            if (juice.brakeCooldown > 0) juice.brakeCooldown = Math.max(0, juice.brakeCooldown - dt);
            if (juice.shakeTime > 0) {
                juice.shakeTime = Math.max(0, juice.shakeTime - dt);
                if (juice.shakeTime === 0) {
                    juice.shakeDuration = 0;
                    juice.shakeAmp = 0;
                }
            }
            if (juice.flash) {
                juice.flash.age += dt;
                if (juice.flash.age >= juice.flash.duration) juice.flash = null;
            }
            for (const pulse of juice.switchPulses) pulse.age += dt;
            juice.switchPulses = juice.switchPulses.filter(pulse => pulse.age < pulse.duration);
            for (const pulse of juice.gatePulses) pulse.age += dt;
            juice.gatePulses = juice.gatePulses.filter(pulse => pulse.age < pulse.duration);
            if (juice.transition) {
                juice.transition.age += dt;
                if (juice.transition.age >= juice.transition.duration) juice.transition = null;
            }
            for (const sp of juice.sparks) {
                sp.age += dt;
                sp.x += sp.vx * dt;
                sp.y += sp.vy * dt;
                sp.vy += 45 * dt;
                sp.vx *= 0.96;
            }
            juice.sparks = juice.sparks.filter(sp => sp.age < sp.life);
        };

        juice.isHitstopActive = function () {
            return juice.hitstop > 0;
        };

        juice.getShakeOffset = function () {
            if (juice.reducedMotion || juice.shakeTime <= 0 || juice.shakeDuration <= 0 || juice.shakeAmp <= 0) {
                return { x: 0, y: 0 };
            }
            const decay = Math.max(0, Math.min(1, juice.shakeTime / juice.shakeDuration));
            const mag = juice.shakeAmp * decay;
            return {
                x: (rand() * 2 - 1) * mag,
                y: (rand() * 2 - 1) * mag
            };
        };

        juice.getRenderState = function () {
            if (juice.reducedMotion) {
                return { flash: null, switchPulses: [], gatePulses: [], sparks: [], transition: null };
            }
            const flash = juice.flash
                ? {
                    color: juice.flash.color,
                    alpha: juice.flash.peakAlpha * Math.max(0, 1 - juice.flash.age / juice.flash.duration)
                }
                : null;
            const switchPulses = juice.switchPulses.map(pulse => ({
                x: pulse.x,
                y: pulse.y,
                t: pulse.duration > 0 ? pulse.age / pulse.duration : 1,
                diverge: pulse.diverge,
                locked: pulse.locked
            }));
            const gatePulses = juice.gatePulses.map(pulse => ({
                id: pulse.id,
                cells: pulse.cells,
                red: pulse.red,
                t: pulse.duration > 0 ? pulse.age / pulse.duration : 1
            }));
            const transition = juice.transition
                ? { alpha: Math.max(0, 1 - juice.transition.age / juice.transition.duration) }
                : null;
            return { flash, switchPulses, gatePulses, sparks: juice.sparks, transition };
        };

        return juice;
    }

    // ------------------------------------------------------------------
    // Per-yard endless best score storage (rj-yard-best-v1 + legacy rj-best)
    // and per-yard medal storage (rj-yard-medals-v1)

    const YARD_BEST_KEY = 'rj-yard-best-v1';
    const LEGACY_BEST_KEY = 'rj-best';
    const YARD_MEDALS_KEY = 'rj-yard-medals-v1';
    const MEDAL_RANK = { none: 0, bronze: 1, silver: 2, gold: 3 };
    const MEDAL_LABELS = { none: '', bronze: 'Bronze', silver: 'Silver', gold: 'Gold' };

    function defaultYardIdOf(yards) {
        if (L && L.YARD && L.YARD.id) return L.YARD.id;
        if (Array.isArray(yards) && yards.length && yards[0] && yards[0].id) return yards[0].id;
        return 'copper-junction';
    }

    function normalizeScore(v) {
        const n = Number(v);
        return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
    }

    function normalizeMedal(v) {
        if (typeof v !== 'string') return 'none';
        const clean = v.trim().toLowerCase();
        return Object.prototype.hasOwnProperty.call(MEDAL_RANK, clean) ? clean : 'none';
    }

    function loadYardBests(storage, yards) {
        const list = Array.isArray(yards) && yards.length ? yards : [L.YARD];
        const defaultId = defaultYardIdOf(list);
        const bests = {};
        for (const y of list) {
            if (y && y.id) bests[y.id] = 0;
        }
        if (storage && typeof storage.get === 'function') {
            const raw = storage.get(YARD_BEST_KEY, '');
            if (raw) {
                try {
                    const parsed = JSON.parse(raw);
                    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                        for (const k of Object.keys(parsed)) {
                            bests[k] = normalizeScore(parsed[k]);
                        }
                    }
                } catch (err) {
                    warn('Failed to parse ' + YARD_BEST_KEY + ':', err);
                }
            }
            const legacy = normalizeScore(storage.get(LEGACY_BEST_KEY, '0'));
            bests[defaultId] = Math.max(bests[defaultId] || 0, legacy);
        }
        return bests;
    }

    function saveYardBest(storage, bests, yardId, score, defaultId) {
        const clean = normalizeScore(score);
        const current = normalizeScore(bests[yardId]);
        if (clean <= current) return false;
        bests[yardId] = clean;
        if (storage && typeof storage.set === 'function') {
            storage.set(YARD_BEST_KEY, JSON.stringify(bests));
            if (yardId === (defaultId || defaultYardIdOf())) {
                storage.set(LEGACY_BEST_KEY, String(clean));
            }
        }
        return true;
    }

    function loadYardMedals(storage, yards) {
        const list = Array.isArray(yards) && yards.length ? yards : [L.YARD];
        const medals = {};
        for (const y of list) {
            if (y && y.id) medals[y.id] = 'none';
        }
        if (storage && typeof storage.get === 'function') {
            const raw = storage.get(YARD_MEDALS_KEY, '');
            if (raw) {
                try {
                    const parsed = JSON.parse(raw);
                    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                        for (const k of Object.keys(parsed)) {
                            medals[k] = normalizeMedal(parsed[k]);
                        }
                    }
                } catch (err) {
                    warn('Failed to parse ' + YARD_MEDALS_KEY + ':', err);
                }
            }
        }
        return medals;
    }

    function saveYardMedal(storage, medals, yardId, medal) {
        const clean = normalizeMedal(medal);
        const current = normalizeMedal(medals[yardId]);
        if (MEDAL_RANK[clean] <= MEDAL_RANK[current]) return false;
        medals[yardId] = clean;
        if (storage && typeof storage.set === 'function') {
            storage.set(YARD_MEDALS_KEY, JSON.stringify(medals));
        }
        return true;
    }

    // ------------------------------------------------------------------
    // Browser shell (runs only when the Runaway Junction DOM is present)

    const api = {
        JUICE_CONFIG,
        YARD_BEST_KEY,
        YARD_MEDALS_KEY,
        roundTonic,
        loadYardBests,
        saveYardBest,
        loadYardMedals,
        saveYardMedal,
        detectReducedMotion,
        prefersReducedMotion,
        createJuice,
        mounted: null
    };
    if (typeof document === 'undefined' || typeof window === 'undefined') return api;
    const canvas = document.getElementById('rj-canvas');
    if (!canvas || typeof canvas.getContext !== 'function') return api;

    const ctx = canvas.getContext('2d');
    const $ = id => document.getElementById(id);
    const hud = {
        round: $('rj-round'), score: $('rj-score'), best: $('rj-best'), onTime: $('rj-ontime'),
        engine: $('rj-engine'), engineBar: $('rj-engine-bar'), runaway: $('rj-runaway'), runawayBar: $('rj-runaway-bar'),
        msg: $('rj-msg'), shift: $('rj-shift'), mute: $('rj-mute'), pause: document.querySelector('[data-act="pause"]')
    };

    const store = {
        get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (err) { warn('localStorage.getItem failed:', err); return d; } },
        set(k, v) { try { localStorage.setItem(k, v); } catch (err) { warn('localStorage.setItem failed:', err); } }
    };

    const sound = new S.Sound();
    sound.setMuted(store.get('rj-muted', '0') === '1');

    const juice = createJuice({ reducedMotion: prefersReducedMotion(window) });

    const yards = Array.isArray(L.YARDS) && L.YARDS.length ? L.YARDS : [L.YARD];
    const defaultYardId = defaultYardIdOf(yards);
    let selectedYard = yards[0];
    const yardBests = loadYardBests(store, yards);
    const yardMedals = loadYardMedals(store, yards);

    let mode = 'title';
    let titlePaused = false;
    let world = null, renderer = null, image = null;
    let round = 1, best = yardBests[selectedYard.id] || 0;
    let banner = null;            // { title, sub, color, until }
    let modeTimer = 0;
    let chuffPhase = 0;
    let clearFanfareTimer = null;

    function cancelClearFanfare() {
        if (clearFanfareTimer != null) {
            if (typeof clearTimeout === 'function') clearTimeout(clearFanfareTimer);
            clearFanfareTimer = null;
        }
    }
    const held = { power: false, brake: false };
    const panelEl = $('rj-panel');
    const dynamicPanel = Boolean(
        panelEl &&
        typeof document.createElement === 'function' &&
        typeof panelEl.appendChild === 'function'
    );
    const holdButtons = Array.from(document.querySelectorAll('[data-hold]'));
    const actButtons = Array.from(document.querySelectorAll('[data-act]'));
    const yardButtons = Array.from(document.querySelectorAll('[data-yard]'));
    let panelButtons = [];
    const holdUnbinders = [];
    let holdControlsBound = false;
    const popups = [];

    function syncPauseButton() {
        if (!hud.pause) return;
        const paused = mode === 'pause' || (mode === 'title' && titlePaused);
        hud.pause.textContent = paused ? 'Resume' : 'Pause';
        if (typeof hud.pause.setAttribute === 'function') {
            hud.pause.setAttribute('aria-pressed', paused ? 'true' : 'false');
        }
    }

    function setTitlePaused(paused) {
        titlePaused = Boolean(paused);
        if (mode === 'title') {
            banner = titlePaused
                ? { title: 'RUNAWAY JUNCTION', sub: 'DEMO PAUSED  -  ENTER TO START' }
                : { title: 'RUNAWAY JUNCTION', sub: 'TAP OR PRESS ENTER TO START' };
        }
        syncPauseButton();
    }

    function syncReducedMotion(enabled) {
        const reduced = Boolean(enabled);
        juice.setReducedMotion(reduced);
        if (reduced) {
            canvas.style.transform = '';
            if (mode === 'title' && !titlePaused) {
                setTitlePaused(true);
            }
        }
    }

    if (typeof window !== 'undefined' && window.ConductedMotionSafety && typeof window.ConductedMotionSafety.subscribe === 'function') {
        try {
            window.ConductedMotionSafety.subscribe(state => {
                syncReducedMotion(state ? state.reduced : prefersReducedMotion(window));
            });
        } catch (err) {
            warn('ConductedMotionSafety.subscribe failed:', err);
        }
    } else if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
        try {
            const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
            if (mql && typeof mql.addEventListener === 'function') {
                mql.addEventListener('change', e => syncReducedMotion(e.matches));
            }
        } catch (err) {
            warn('prefers-reduced-motion listener failed:', err);
        }
    }

    function releaseAllHolds() {
        held.power = false;
        held.brake = false;
        for (const btn of holdButtons) btn.classList.remove('down');
        for (const btn of actButtons) btn.classList.remove('down');
        for (const btn of panelButtons) btn.classList.remove('down');
        if (holdControlsBound && holdButtons.every(b => typeof b.removeEventListener === 'function')) {
            rebindHoldControls();
        }
    }

    function syncMuteButton() {
        if (!hud.mute) return;
        hud.mute.textContent = sound.muted ? 'Sound off' : 'Sound on';
        if (typeof hud.mute.setAttribute === 'function') {
            hud.mute.setAttribute('aria-pressed', sound.muted ? 'true' : 'false');
        }
    }

    function setMessage(str) { if (hud.msg) hud.msg.textContent = str; }

    function fitCanvas() {
        canvas.width = renderer.W;
        canvas.height = renderer.H;
        image = ctx.createImageData(renderer.W, renderer.H);
    }

    function syncYardTabs() {
        for (const btn of yardButtons) {
            const id = btn.getAttribute('data-yard');
            const active = id === selectedYard.id;
            if (btn.classList) btn.classList.toggle('active', active);
            if (typeof btn.setAttribute === 'function') {
                btn.setAttribute('aria-pressed', active ? 'true' : 'false');
            }
            const bestEl = typeof btn.querySelector === 'function' ? btn.querySelector('[data-yard-best]') : null;
            if (bestEl) bestEl.textContent = 'Best ' + (yardBests[id] || 0);
            const medalEl = typeof btn.querySelector === 'function' ? btn.querySelector('[data-yard-medal]') : null;
            if (medalEl) {
                const tier = normalizeMedal(yardMedals[id]);
                medalEl.textContent = MEDAL_LABELS[tier];
                if (typeof medalEl.setAttribute === 'function') {
                    medalEl.setAttribute('data-medal', tier);
                    medalEl.setAttribute('aria-label', tier === 'none' ? 'No medal' : MEDAL_LABELS[tier] + ' medal');
                }
            }
        }
    }

    function evaluateAndSaveCurrentMedal() {
        if (!world || typeof L.evaluateYardMedal !== 'function') return null;
        const tier = L.evaluateYardMedal(selectedYard.id, world.score, {
            round: world.round,
            onTime: world.onTime,
            late: world.late
        });
        if (saveYardMedal(store, yardMedals, selectedYard.id, tier)) {
            syncYardTabs();
            return tier;
        }
        return null;
    }

    function selectYard(yardId) {
        const next = yards.find(y => y.id === yardId);
        if (!next) return false;
        selectedYard = next;
        best = yardBests[selectedYard.id] || 0;
        sound.stop();
        attract();
        syncYardTabs();
        lastHud = '';
        setMessage(selectedYard.name + ' selected.');
        return true;
    }

    function attract() {
        cancelClearFanfare();
        releaseAllHolds();
        mode = 'title';
        juice.reset();
        popups.length = 0;
        world = L.createWorld({ layout: selectedYard, seed: 1 + Math.floor(Math.random() * 9999), player: false, runaway: false });
        renderer = new A.Renderer(world.layout, 5);
        fitCanvas();
        renderPanelControls(world.layout);
        lastHud = '';
        setTitlePaused(prefersReducedMotion(window));
        setMessage('A freight car has broken loose. Catch it before it hits a passenger train.');
    }

    function startGame() {
        cancelClearFanfare();
        sound.unlock();
        sound.fx('start');
        round = 1;
        juice.reset();
        newRound(0, false);
    }

    function newRound(score, keepStreak) {
        cancelClearFanfare();
        releaseAllHolds();
        const seed = 1 + Math.floor(Math.random() * 99999);
        const reduced = juice.reducedMotion || prefersReducedMotion(window);
        if (reduced && !juice.reducedMotion) juice.setReducedMotion(true);
        juice.reset({ keepStreak: Boolean(keepStreak) });
        if (!reduced) juice.triggerTransition();
        popups.length = 0;
        chuffPhase = 0;
        world = L.createWorld({ layout: selectedYard, round, seed, score });
        renderer = new A.Renderer(world.layout, 5);
        fitCanvas();
        renderPanelControls(world.layout);
        lastHud = '';
        mode = 'play';
        titlePaused = false;
        syncPauseButton();
        const modMeta = world.shiftModifier && L.SHIFT_MODIFIERS ? L.SHIFT_MODIFIERS[world.shiftModifier] : null;
        banner = {
            title: 'ROUND ' + round,
            sub: modMeta ? modMeta.shortLabel + '  -  CATCH THE RUNAWAY!' : 'CATCH THE RUNAWAY!',
            until: modMeta ? 2.8 : 2.6
        };
        setMessage(modMeta
            ? modMeta.name + ': ' + modMeta.summary + '.'
            : 'Chase the red wagons. Match speed to couple, then brake to a stop.');
        sound.play(seed, roundTonic(round));
        sound.fx('horn');
    }

    // ------------------------------------------------------------------
    // Controls

    function throwPoints(id) {
        if (mode !== 'play') return;
        const t = world.layout.switches.find(s => s.sw.id === id);
        if (t) L.toggleSwitch(world, t.x, t.y);
    }
    function throwNext() {
        if (mode !== 'play' || !world.player) return;
        const t = L.nextFacingSwitch(world, world.player);
        if (t) L.toggleSwitch(world, t.x, t.y);
        else setMessage('No points ahead of your engine.');
    }
    function gate(id) { if (mode === 'play') L.toggleGate(world, id); }
    function reverse() {
        if (mode !== 'play') return;
        if (!L.reversePlayer(world)) setMessage(world.player.coupled ? 'Coupled: brake to a stop instead.' : 'Stop the engine before reversing.');
    }
    function togglePause() {
        if (mode === 'title') {
            releaseAllHolds();
            setTitlePaused(!titlePaused);
            setMessage(titlePaused ? 'Demo paused.' : 'Demo resumed.');
        } else if (mode === 'play') {
            releaseAllHolds();
            mode = 'pause';
            banner = { title: 'PAUSED', sub: 'PRESS P OR TAP TO RESUME' };
            sound.stop();
            sound.fx('pause');
            syncPauseButton();
            setMessage('Game paused.');
        } else if (mode === 'pause') {
            releaseAllHolds();
            mode = 'play';
            banner = null;
            sound.fx('resume');
            sound.play(world.seed, roundTonic(round));
            syncPauseButton();
            setMessage('Game resumed.');
        }
    }
    function toggleMute() {
        sound.setMuted(!sound.muted);
        store.set('rj-muted', sound.muted ? '1' : '0');
        syncMuteButton();
        setMessage(sound.muted ? 'Sound muted.' : 'Sound on.');
    }
    function primary() {
        sound.unlock();
        if (mode === 'title' || mode === 'over') startGame();
        else if (mode === 'pause') togglePause();
    }

    function shouldCaptureKey(e) {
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
        const isInteractive = el => {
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

    const KEYS = {
        ArrowUp: 'power', w: 'power', W: 'power',
        ArrowDown: 'brake', s: 'brake', S: 'brake'
    };
    window.addEventListener('keydown', e => {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        if (!shouldCaptureKey(e)) return;
        sound.unlock();
        const k = e.key;
        if (KEYS[k]) { held[KEYS[k]] = true; e.preventDefault(); return; }
        if (k === ' ') { e.preventDefault(); if (mode === 'play') throwNext(); else primary(); return; }
        if (k === 'Enter') { e.preventDefault(); primary(); return; }
        if (k === 'p' || k === 'P' || k === 'Escape') { togglePause(); return; }
        if (k === 'm' || k === 'M') { toggleMute(); return; }
        if (k === 'r' || k === 'R') { reverse(); return; }
        if (k >= '1' && k <= '4') { throwPoints('P' + k); return; }
        const up = k.toUpperCase();
        if (up === 'A' || up === 'B' || up === 'C' || up === 'D') gate(up);
    });
    window.addEventListener('keyup', e => { if (KEYS[e.key]) held[KEYS[e.key]] = false; });
    const inputGuard = typeof window !== 'undefined' ? window.ConductedInputGuard : null;
    if (inputGuard && typeof inputGuard.bindReleaseOnFocusLoss === 'function') {
        inputGuard.bindReleaseOnFocusLoss(releaseAllHolds, { window, document });
    } else {
        window.addEventListener('blur', releaseAllHolds);
        window.addEventListener('pagehide', releaseAllHolds);
        document.addEventListener('visibilitychange', () => {
            if (document.hidden || document.visibilityState === 'hidden') releaseAllHolds();
        });
    }

    // Tap the map: the nearest set of points or gate within reach toggles.
    canvas.addEventListener('pointerdown', e => {
        e.preventDefault();
        sound.unlock();
        if (mode !== 'play') { primary(); return; }
        const r = canvas.getBoundingClientRect();
        const tx = (e.clientX - r.left) / r.width * world.layout.width;
        const ty = (e.clientY - r.top) / r.height * world.layout.height;
        let bestAct = null, bd = 1.7;
        const consider = (d, act) => { if (d < bd) { bd = d; bestAct = act; } };
        for (const t of world.layout.switches) consider(Math.hypot(t.x + 0.5 - tx, t.y + 0.5 - ty), () => L.toggleSwitch(world, t.x, t.y));
        for (const g of world.layout.gates) {
            const spots = g.cells.map(([x, y]) => [x + 0.5, y + 0.5]).concat(g.signals.map(s => [s.x + 0.5, s.y + 0.5]));
            for (const [x, y] of spots) consider(Math.hypot(x - tx, y - ty), () => L.toggleGate(world, g.id));
        }
        if (bestAct) bestAct();
    });

    function isActivationKey(e) {
        if (!e) return false;
        return e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar' ||
            e.code === 'Enter' || e.code === 'Space';
    }

    function bindHoldButton(btn, k) {
        const onPress = e => {
            if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
            sound.unlock();
            held[k] = true;
            btn.classList.add('down');
        };
        const onRelease = () => {
            held[k] = false;
            btn.classList.remove('down');
        };
        const preventContext = e => { if (e && typeof e.preventDefault === 'function') e.preventDefault(); };
        btn.addEventListener('contextmenu', preventContext);

        const a11y = typeof window !== 'undefined' ? window.ConductedA11y : null;
        if (a11y && typeof a11y.bindAccessibleControl === 'function') {
            const unbindControl = a11y.bindAccessibleControl(btn, { onPress, onRelease });
            return () => {
                unbindControl();
                if (typeof btn.removeEventListener === 'function') {
                    btn.removeEventListener('contextmenu', preventContext);
                }
            };
        }

        // Safe fallback if ConductedA11y is absent
        const onPointerDown = e => {
            if (e && e.pointerType === 'mouse' && typeof e.button === 'number' && e.button !== 0) return;
            if (e && typeof e.preventDefault === 'function') e.preventDefault();
            if (btn.setPointerCapture && e && e.pointerId !== undefined) {
                try { btn.setPointerCapture(e.pointerId); } catch (err) { warn('setPointerCapture failed:', err); }
            }
            onPress(e);
        };
        const onKeyDown = e => {
            if (!isActivationKey(e)) return;
            if (typeof e.preventDefault === 'function') e.preventDefault();
            if (e.repeat) return;
            onPress(e);
        };
        const onKeyUp = e => {
            if (!isActivationKey(e)) return;
            if (typeof e.preventDefault === 'function') e.preventDefault();
            onRelease();
        };
        btn.addEventListener('pointerdown', onPointerDown);
        btn.addEventListener('pointerup', onRelease);
        btn.addEventListener('pointercancel', onRelease);
        btn.addEventListener('lostpointercapture', onRelease);
        btn.addEventListener('keydown', onKeyDown);
        btn.addEventListener('keyup', onKeyUp);
        btn.addEventListener('blur', onRelease);
        return () => {
            if (typeof btn.removeEventListener !== 'function') return;
            btn.removeEventListener('pointerdown', onPointerDown);
            btn.removeEventListener('pointerup', onRelease);
            btn.removeEventListener('pointercancel', onRelease);
            btn.removeEventListener('lostpointercapture', onRelease);
            btn.removeEventListener('keydown', onKeyDown);
            btn.removeEventListener('keyup', onKeyUp);
            btn.removeEventListener('blur', onRelease);
            btn.removeEventListener('contextmenu', preventContext);
        };
    }

    function unbindHoldControls() {
        holdControlsBound = false;
        while (holdUnbinders.length) {
            const fn = holdUnbinders.pop();
            if (typeof fn === 'function') fn();
        }
    }

    function bindHoldControls() {
        for (const btn of holdButtons) {
            const k = btn.getAttribute('data-hold');
            holdUnbinders.push(bindHoldButton(btn, k));
        }
        holdControlsBound = true;
    }

    function rebindHoldControls() {
        unbindHoldControls();
        bindHoldControls();
    }

    bindHoldControls();

    function resolveAction(act) {
        if (!act) return null;
        if (act === 'next') return throwNext;
        if (act === 'reverse') return reverse;
        if (act === 'pause') return togglePause;
        if (act === 'mute') return toggleMute;
        if (act === 'start') return primary;
        if (act.indexOf('points-') === 0) {
            const id = 'P' + act.slice(7);
            return () => throwPoints(id);
        }
        if (act.indexOf('gate-') === 0) {
            const id = act.slice(5);
            return () => gate(id);
        }
        return null;
    }

    function isImmediateAction(act) {
        return act === 'next' || act === 'reverse' ||
            (typeof act === 'string' && (act.indexOf('points-') === 0 || act.indexOf('gate-') === 0));
    }

    function bindImmediateButton(btn, fn) {
        const run = () => {
            sound.unlock();
            if (fn) fn();
        };
        const on = e => {
            if (e.pointerType === 'mouse' && e.button !== undefined && e.button !== 0) return;
            e.preventDefault();
            btn.classList.add('down');
            if (btn.setPointerCapture && e.pointerId !== undefined) {
                try { btn.setPointerCapture(e.pointerId); } catch (err) { warn('setPointerCapture failed:', err); }
            }
            run();
        };
        const off = () => { btn.classList.remove('down'); };
        btn.addEventListener('pointerdown', on);
        btn.addEventListener('pointerup', off);
        btn.addEventListener('pointercancel', off);
        btn.addEventListener('lostpointercapture', off);
        btn.addEventListener('contextmenu', e => e.preventDefault());
        // Keyboard activation (Enter/Space on a focused button) dispatches click with detail === 0.
        btn.addEventListener('click', e => {
            if (e.detail !== 0) return;
            e.preventDefault();
            run();
        });
    }

    function createPanelButton(act, srPrefix, visibleKey, initialCue, fn) {
        const b = document.createElement('button');
        b.setAttribute('type', 'button');
        b.setAttribute('data-act', act);
        b.setAttribute('aria-pressed', 'false');
        const sr = document.createElement('span');
        sr.setAttribute('class', 'sr-only');
        if (sr.classList) sr.classList.add('sr-only');
        sr.textContent = srPrefix;
        const cue = document.createElement('small');
        cue.setAttribute('data-state', '');
        cue.textContent = initialCue;
        b.appendChild(sr);
        if (typeof document.createTextNode === 'function') {
            b.appendChild(document.createTextNode(visibleKey + ' '));
        } else {
            b.textContent = visibleKey + ' ';
        }
        b.appendChild(cue);
        bindImmediateButton(b, fn);
        return b;
    }

    let renderedPanelSig = '';
    function renderPanelControls(layout) {
        if (!dynamicPanel || !layout) return;
        const sig = layout.switches.map(t => t.sw.id).join(',') + '|' + layout.gates.map(g => g.id).join(',');
        if (sig === renderedPanelSig && panelButtons.length > 0) return;
        renderedPanelSig = sig;
        if (typeof panelEl.replaceChildren === 'function') panelEl.replaceChildren();
        else panelEl.textContent = '';
        panelButtons = [];
        for (const t of layout.switches) {
            const num = t.sw.id.slice(1);
            const btn = createPanelButton('points-' + num, 'Points ', num, 'STR', () => throwPoints(t.sw.id));
            panelEl.appendChild(btn);
            panelButtons.push(btn);
        }
        for (const g of layout.gates) {
            const btn = createPanelButton('gate-' + g.id, 'Gate ', g.id, 'OPEN', () => gate(g.id));
            panelEl.appendChild(btn);
            panelButtons.push(btn);
        }
        if (panelEl.style && typeof panelEl.style.setProperty === 'function') {
            panelEl.style.setProperty('--panel-cols', String(Math.max(1, panelButtons.length)));
        }
    }

    for (const btn of actButtons) {
        const act = btn.getAttribute('data-act');
        // When #rj-panel is dynamically rendered, points-* and gate-* buttons are rebuilt per yard.
        if (dynamicPanel && (act.indexOf('points-') === 0 || act.indexOf('gate-') === 0)) continue;
        const fn = resolveAction(act);
        if (isImmediateAction(act)) {
            bindImmediateButton(btn, fn);
        } else {
            btn.addEventListener('click', e => {
                e.preventDefault();
                sound.unlock();
                if (fn) fn();
            });
        }
    }

    for (const btn of yardButtons) {
        btn.addEventListener('click', e => {
            e.preventDefault();
            sound.unlock();
            const id = btn.getAttribute('data-yard');
            if (id) selectYard(id);
        });
    }
    document.addEventListener('visibilitychange', () => {
        if (document.hidden && mode === 'play') {
            togglePause();
        }
    });

    // ------------------------------------------------------------------
    // Events from the simulation

    function popup(x, y, str, color) { popups.push({ x: x * T, y: y * T, str, color, age: 0 }); }

    function burst(x, y) {
        if (juice.reducedMotion || prefersReducedMotion(window)) return;
        const px = x * T, py = y * T;
        for (let i = 0; i < 40; i++) {
            const a = Math.random() * Math.PI * 2, v = 10 + Math.random() * 50;
            renderer.particles.emit({ kind: i < 16 ? 'fire' : i < 30 ? 'debris' : 'smoke', x: px, y: py, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 10, life: 0.6 + Math.random() * 1.2, size: 2 + Math.random() * 3 });
        }
    }

    function handleEvents() {
        const reduced = juice.reducedMotion || prefersReducedMotion(window);
        if (reduced && !juice.reducedMotion) juice.setReducedMotion(true);
        for (const ev of L.takeEvents(world)) {
            const res = juice.onEvent(ev, { world, sound, mode });
            switch (ev.type) {
                case 'points': {
                    const swTile = world.layout.switches.find(s => s.x === ev.x && s.y === ev.y);
                    const num = swTile && swTile.sw ? swTile.sw.id.slice(1) : '';
                    const label = num ? 'Points ' + num : 'Points';
                    setMessage(label + (ev.diverge ? ' set to diverging.' : ' set to straight.'));
                    break;
                }
                case 'locked': setMessage('Those points are locked: a train is standing on them.'); break;
                case 'shift-start': {
                    const modMeta = ev.modifier && L.SHIFT_MODIFIERS ? L.SHIFT_MODIFIERS[ev.modifier] : null;
                    if (modMeta) setMessage(modMeta.name + ': ' + modMeta.summary + '.');
                    break;
                }
                case 'jammed': {
                    const num = ev.id ? String(ev.id).slice(1) : '';
                    const label = num ? 'Points ' + num : 'Points';
                    if (ev.reason === 'toggle') {
                        setMessage(label + ' jammed: wait for clearance.');
                    } else {
                        setMessage(label + ' jammed briefly on stiff points.');
                    }
                    break;
                }
                case 'jam-clear': {
                    const num = ev.id ? String(ev.id).slice(1) : '';
                    const label = num ? 'Points ' + num : 'Points';
                    setMessage(label + ' cleared and ready to throw.');
                    break;
                }
                case 'gate': sound.fx(ev.red ? 'gateRed' : 'gateGreen'); setMessage('Gate ' + ev.id + (ev.red ? ' closed: passenger trains will wait.' : ' open: passenger trains may cross.')); break;
                case 'station': sound.fx('station'); break;
                case 'arrive': {
                    const p = world.layout.portals.find(q => q.line === ev.line && q.role === 'out');
                    if (p && mode === 'play') {
                        const pts = typeof ev.points === 'number' ? ev.points : (ev.onTime ? 100 : 40);
                        const label = ev.onTime ? (res.streak >= 2 ? '+' + pts + ' X' + res.streak : '+' + pts) : '+' + pts + ' LATE';
                        popup(p.x + (p.side === 1 ? -0.5 : 1), p.y + 0.5, label, ev.onTime ? A.P.gold : A.P.amber);
                    }
                    break;
                }
                case 'couple':
                    if (!reduced) renderer.particles.emit({ kind: 'ring', x: ev.x * T, y: ev.y * T, vx: 0, vy: 0, life: 0.6 });
                    setMessage('Coupled! Hold BRAKE to bring her to a stand.');
                    break;
                case 'caught':
                case 'secured':
                    releaseAllHolds();
                    sound.stop();
                    sound.fx('whistle');
                    cancelClearFanfare();
                    clearFanfareTimer = setTimeout(() => {
                        clearFanfareTimer = null;
                        try {
                            sound.fx('clear');
                        } catch (err) {
                            warn('clear fanfare failed:', err);
                        }
                    }, 500);
                    mode = 'clear';
                    modeTimer = 3.2;
                    const newMedal = evaluateAndSaveCurrentMedal();
                    banner = { title: ev.type === 'caught' ? 'CAUGHT!' : 'SECURED!', sub: 'SCORE ' + world.score + '  -  NEXT ROUND', color: A.P.gold };
                    const baseClearMsg = ev.type === 'caught' ? 'Runaway brought to a stand. Bonus awarded.' : 'The sand drag held her. Smaller bonus.';
                    setMessage(newMedal ? baseClearMsg + ' ' + MEDAL_LABELS[newMedal] + ' medal earned!' : baseClearMsg);
                    break;
                case 'crash':
                    releaseAllHolds();
                    sound.fx('crash');
                    sound.stop();
                    burst(ev.x, ev.y);
                    mode = 'over';
                    titlePaused = false;
                    syncPauseButton();
                    modeTimer = 1.2;
                    if (saveYardBest(store, yardBests, selectedYard.id, world.score, defaultYardId)) {
                        best = yardBests[selectedYard.id];
                        syncYardTabs();
                    }
                    evaluateAndSaveCurrentMedal();
                    banner = null;
                    setMessage(ev.why === 'buffer' ? 'Hit the buffers too fast.' : 'Collision on the line.');
                    setTimeout(() => sound.fx('over'), 900);
                    break;
                case 'reverse':
                    sound.fx('reverse');
                    if (!reduced && world && world.player) {
                        const poses = L.carPoses(world.player);
                        const pose = poses && poses[0];
                        if (pose && Number.isFinite(pose.x) && Number.isFinite(pose.y)) {
                            const px = pose.x * T, py = pose.y * T;
                            for (let i = 0; i < 6; i++) {
                                const a = pose.angle + (i % 2 === 0 ? Math.PI / 2 : -Math.PI / 2) + (Math.random() - 0.5) * 0.6;
                                const v = 10 + Math.random() * 14;
                                renderer.particles.emit({
                                    kind: 'smoke',
                                    x: px,
                                    y: py,
                                    vx: Math.cos(a) * v,
                                    vy: Math.sin(a) * v - 6,
                                    life: 0.45 + Math.random() * 0.25,
                                    size: 2 + Math.random()
                                });
                            }
                        }
                    }
                    break;
                default: break;
            }
        }
    }

    // ------------------------------------------------------------------
    // Simulation tick

    let clock = 0;
    function tick() {
        clock += STEP;
        if (juice.isHitstopActive()) {
            juice.update(STEP);
            renderer.particles.update(STEP);
            return;
        }
        if (mode === 'title') {
            L.step(world, STEP);
            L.takeEvents(world);
            // keep the demo lively: flip a gate now and then
            if (world.layout.gates.length && Math.random() < 0.002) {
                const g = world.layout.gates[Math.floor(Math.random() * world.layout.gates.length)];
                L.toggleGate(world, g.id);
            }
        } else if (mode === 'play' || mode === 'clear') {
            const p = world.player;
            p.throttle = mode === 'clear' ? -1 : held.power && !held.brake ? 1 : held.brake ? -1 : 0;
            L.step(world, STEP);
            handleEvents();
            juice.onStepTrains(world, sound);
            // engine smoke and chuffs follow the driving wheels
            chuffPhase += p.speed * STEP * 2.2;
            if (chuffPhase >= 1) {
                chuffPhase -= 1;
                if (mode === 'play') sound.fx('chuff', p.speed / 5.5);
                const pose = L.carPoses(p)[0];
                const fx = pose.x * T + Math.cos(pose.angle) * 5, fy = pose.y * T + Math.sin(pose.angle) * 5;
                renderer.particles.emit({ kind: 'smoke', x: fx, y: fy, vx: (Math.random() - 0.5) * 6, vy: -8, life: 0.9 + p.throttle * 0.4, size: 2 + (p.throttle > 0 ? 1 : 0) });
            }
            for (const tr of world.trains) {
                const h = tr.path[tr.path.length - 1];
                const tile = world.layout.tiles.get(L.key(h.x, h.y));
                if (tile && tile.drag && tr.speed > 0.3 && Math.random() < 0.5) {
                    const pt = L.pointBack(tr, 0);
                    renderer.particles.emit({ kind: 'sand', x: pt.x * T + (Math.random() - 0.5) * 8, y: pt.y * T, vx: (Math.random() - 0.5) * 20, vy: -15, life: 0.4 });
                }
            }
            const r = world.runaway;
            if (mode === 'play') sound.setIntensity(r && !r.coupled ? (r.speed - 1) / 3.5 : 0.15);
            if (mode === 'clear') {
                modeTimer -= STEP;
                if (modeTimer <= 0) { round++; newRound(world.score, true); }
            }
        } else if (mode === 'over') {
            modeTimer -= STEP;
            if (modeTimer <= 0 && !banner) banner = { title: 'WRECKED', sub: 'SCORE ' + world.score + '  -  TAP OR ENTER TO RETRY', color: A.P.red };
        }
        juice.update(STEP);
        renderer.particles.update(STEP);
        for (const p of popups) { p.age += STEP; p.y -= 10 * STEP; }
        while (popups.length && popups[0].age > 1.4) popups.shift();
        if (banner && banner.until != null) { banner.until -= STEP; if (banner.until <= 0) banner = null; }
    }

    // ------------------------------------------------------------------
    // Draw

    function draw() {
        const p = world.player;
        const reduced = juice.reducedMotion || prefersReducedMotion(window);
        const hint = mode === 'play' && p ? L.nextFacingSwitch(world, p) : null;
        const warn = mode === 'play' ? L.gatesAtRisk(world, world.runaway, 7) : null;
        const fx = reduced ? { flash: null, switchPulses: [], gatePulses: [], sparks: [], transition: null } : juice.getRenderState();
        const frame = renderer.draw({
            time: clock,
            reducedMotion: reduced,
            trains: world.trains,
            hint,
            warnGates: warn,
            dim: mode === 'pause' || (mode === 'over' && banner),
            banner: banner && banner.title, sub: banner && banner.sub, bannerColor: banner && banner.color,
            switchPulses: fx.switchPulses,
            gatePulses: fx.gatePulses,
            sparks: fx.sparks,
            flash: fx.flash,
            transition: fx.transition
        });
        for (const pp of popups) A.text(frame, pp.str, Math.round(pp.x - A.textWidth(pp.str, 1) / 2), Math.round(pp.y), pp.color, 1, A.P.outline);
        image.data.set(new Uint8ClampedArray(frame.data.buffer));
        ctx.putImageData(image, 0, 0);
        const sh = reduced ? { x: 0, y: 0 } : juice.getShakeOffset();
        canvas.style.transform = (!reduced && (sh.x !== 0 || sh.y !== 0))
            ? 'translate(' + sh.x.toFixed(1) + 'px,' + sh.y.toFixed(1) + 'px)'
            : '';
        updateHud(warn);
    }

    let lastHud = '';
    function updateHud(warn) {
        const p = world.player, r = world.runaway;
        const pv = p ? p.speed : 0, rv = r ? r.speed : 0;
        const gateKey = world.layout.gates.map(g => (g.red ? '1' : '0')).join('');
        const switchKey = world.layout.switches.map(t => (t.sw.jammed ? 'J' : (t.sw.diverge ? '1' : '0'))).join('');
        const shiftId = mode === 'title' ? 'none' : (world.shiftModifier || 'none');
        const key = [selectedYard.id, mode, titlePaused ? '1' : '0', round, shiftId, world.score, best, world.onTime, pv.toFixed(1), rv.toFixed(1), warn ? [...warn].join('') : '', gateKey, switchKey].join('|');
        if (key === lastHud) return;
        lastHud = key;
        if (hud.round) hud.round.textContent = mode === 'title' ? '-' : String(round);
        if (hud.score) hud.score.textContent = String(world.score);
        if (hud.best) hud.best.textContent = String(Math.max(best, world.score));
        if (hud.onTime) hud.onTime.textContent = world.onTime + ' / ' + (world.onTime + world.late);
        if (hud.shift) {
            const modMeta = shiftId !== 'none' && L.SHIFT_MODIFIERS ? L.SHIFT_MODIFIERS[shiftId] : null;
            hud.shift.textContent = modMeta ? 'Shift: ' + modMeta.name : 'Shift: Standard';
            if (typeof hud.shift.setAttribute === 'function') {
                hud.shift.setAttribute('data-shift-modifier', shiftId);
            }
        }
        if (hud.engine) hud.engine.textContent = (pv * 12).toFixed(0) + ' km/h';
        if (hud.runaway) hud.runaway.textContent = r ? (r.coupled ? 'coupled' : r.stopped ? 'stopped' : (rv * 12).toFixed(0) + ' km/h') : '-';
        if (hud.engineBar && hud.engineBar.style) hud.engineBar.style.width = Math.min(100, pv / 5.5 * 100) + '%';
        if (hud.runawayBar && hud.runawayBar.style) hud.runawayBar.style.width = Math.min(100, rv / 5.5 * 100) + '%';
        const query = typeof document.querySelector === 'function' ? sel => document.querySelector(sel) : () => null;
        const findPanelButton = act => panelButtons.find(el => el.getAttribute('data-act') === act) || query('[data-act="' + act + '"]');
        for (const g of world.layout.gates) {
            const b = findPanelButton('gate-' + g.id);
            if (b) {
                const isWarn = !!(warn && warn.has(g.id));
                if (b.classList) {
                    b.classList.toggle('red', g.red);
                    b.classList.toggle('warn', isWarn);
                }
                if (typeof b.setAttribute === 'function') {
                    b.setAttribute('aria-pressed', g.red ? 'true' : 'false');
                }
                const stateEl = typeof b.querySelector === 'function' ? b.querySelector('[data-state]') : null;
                if (stateEl) stateEl.textContent = g.red ? 'SHUT' : (isWarn ? 'WARN' : 'OPEN');
            }
        }
        for (const t of world.layout.switches) {
            const b = findPanelButton('points-' + t.sw.id.slice(1));
            if (b) {
                const isJammed = Boolean(t.sw.jammed);
                if (b.classList) {
                    b.classList.toggle('diverge', t.sw.diverge);
                    b.classList.toggle('jammed', isJammed);
                }
                if (typeof b.setAttribute === 'function') {
                    b.setAttribute('aria-pressed', t.sw.diverge ? 'true' : 'false');
                }
                const stateEl = typeof b.querySelector === 'function' ? b.querySelector('[data-state]') : null;
                if (stateEl) stateEl.textContent = isJammed ? 'JAM' : (t.sw.diverge ? 'DIV' : 'STR');
            }
        }
    }

    // ------------------------------------------------------------------
    // Loop: fixed steps, drawn once per animation frame.

    let last = performance.now(), acc = 0;
    function loop(now) {
        acc += Math.min(0.1, (now - last) / 1000);
        last = now;
        const paused = mode === 'pause' || (mode === 'title' && titlePaused);
        let n = 0;
        while (acc >= STEP && n < 5) { if (!paused) tick(); acc -= STEP; n++; }
        draw();
        requestAnimationFrame(loop);
    }

    attract();
    syncYardTabs();
    syncMuteButton();
    requestAnimationFrame(loop);
    api.mounted = {
        juice,
        held,
        releaseAllHolds,
        unbindHoldControls,
        togglePause,
        selectYard,
        getYardBests: () => Object.assign({}, yardBests),
        getYardMedals: () => Object.assign({}, yardMedals),
        getWorld: () => world,
        getState: () => ({ mode, titlePaused, clock, yardId: selectedYard.id, best, round, shiftModifier: world ? world.shiftModifier : null })
    };
    return api;
});
