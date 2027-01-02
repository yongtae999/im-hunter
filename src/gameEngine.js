import { sound } from './audio.js?v=2.15.0';
import { formatWon } from './state.js?v=2.15.0';
import { triggerHaptic } from './haptics.js?v=2.15.0';
import { assets } from './assetsLoader.js?v=2.15.0';

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function randRange(min, max) {
  return min + Math.random() * (max - min);
}

export class HuntingGameEngine {
  constructor(balance, state, callbacks) {
    this.balance = balance;
    this.state = state;
    this.callbacks = callbacks;

    this.canvas = document.getElementById('game-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.radarCanvas = document.getElementById('radar-canvas');
    this.radarCtx = this.radarCanvas.getContext('2d');

    this.els = {
      modeBadge: document.getElementById('game-mode-badge'),
      timer: document.getElementById('game-timer'),
      zoneName: document.getElementById('game-zone-name'),
      visionRange: document.getElementById('hud-vision-range'),
      activityStatus: document.getElementById('hud-activity-status'),
      radarPingLabel: document.getElementById('radar-ping-label'),
      radarDogBadge: document.getElementById('radar-dog-badge'),
      azimuthBadge: document.getElementById('hud-azimuth'),
      threatVignette: document.getElementById('threat-vignette'),
      damageFlash: document.getElementById('damage-flash'),
      chargeBanner: document.getElementById('charge-banner'),
      chargeTimer: document.getElementById('charge-timer'),
      targetInfo: document.getElementById('hud-target-info'),
      targetName: document.getElementById('hud-target-name'),
      targetDist: document.getElementById('hud-target-dist'),
      targetChance: document.getElementById('hud-target-chance'),
      toastStack: document.getElementById('hud-toast-stack'),
      reloadWrap: document.getElementById('hud-reload-wrap'),
      reloadSec: document.getElementById('hud-reload-sec'),
      reloadFill: document.getElementById('hud-reload-fill'),
      moveDelta: document.getElementById('hud-move-delta'),
      weaponName: document.getElementById('hud-weapon-name'),
      magCount: document.getElementById('hud-mag-count'),
      reserveCount: document.getElementById('hud-reserve-count'),
      btnThermal: document.getElementById('btn-thermal-toggle'),
      thermalBtnMain: document.getElementById('thermal-btn-main'),
      thermalBtnSub: document.getElementById('thermal-btn-sub'),
      btnScope: document.getElementById('btn-scope-toggle'),
      scopeBtnSub: document.getElementById('scope-btn-sub'),
      jogUp: document.getElementById('jog-up'),
      jogDown: document.getElementById('jog-down'),
      jogLeft: document.getElementById('jog-left'),
      jogRight: document.getElementById('jog-right'),
      btnReload: document.getElementById('btn-reload'),
      btnFire: document.getElementById('btn-fire'),
      btnRetreat: document.getElementById('btn-game-retreat'),
      introOverlay: document.getElementById('hud-intro-overlay'),
      introSkipBtn: document.getElementById('btn-intro-skip'),
      introLensGlow: document.getElementById('intro-lens-glow'),
      introStepTag: document.getElementById('intro-step-tag'),
      introZoneTag: document.getElementById('intro-zone-tag'),
      introTitle: document.getElementById('intro-title'),
      introDetail: document.getElementById('intro-detail'),
      introProgressFill: document.getElementById('intro-progress-fill'),
      introDogSil: document.getElementById('intro-dog-sil')
    };

    this.running = false;
    this.paused = false;
    this.rafId = null;
    this.lastTs = 0;
    this._toastClearTimer = null;
    this._damageFlashTimer = null;
    this._resizeRetryCount = 0;
    this._resizeObserver = null;
    this._activeFirePointerId = null;
    this._lastFireTs = 0;
    this._postIntroFireLockUntil = 0;
    this.viewW = 0;
    this.viewH = 0;
    this.lastLoopError = null;
    this._lastErrorLogTs = 0;

    this.session = null;
    this.dragging = false;
    this.dragPointerId = null;
    this.lastPointer = { x: 0, y: 0 };
    this._tapMoved = 0;
    this._lastTapTime = 0;
    this.jogState = { up: false, down: false, left: false, right: false };

    this._bindEvents();
  }

  _bindEvents() {
    // Free 2D reticle drag aiming + edge camera panning + optional double-tap fire
    this.canvas.addEventListener('pointerdown', (e) => {
      if (!this.running || !this.session) return;
      if (this.dragPointerId !== null) return;
      this.dragging = true;
      this.dragPointerId = e.pointerId;
      this.lastPointer = { x: e.clientX, y: e.clientY };
      this._tapMoved = 0;
      this.canvas.setPointerCapture?.(e.pointerId);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.running || !this.dragging || !this.session || e.pointerId !== this.dragPointerId) return;
      const dx = e.clientX - this.lastPointer.x;
      const dy = e.clientY - this.lastPointer.y;
      this.lastPointer = { x: e.clientX, y: e.clientY };
      this._tapMoved += Math.hypot(dx, dy);

      const zoomScale = this.session.zoomed ? 0.5 : 1.0;
      const maxOffX = (this.viewW || 390) * 0.34;
      const maxOffY = (this.viewH || 844) * 0.24;
      const halfSpan = this.balance.gameplay.worldSpanDeg / 2;

      const nextX = this.session.reticleOffsetX + dx * zoomScale;
      const nextY = this.session.reticleOffsetY + dy * zoomScale;

      // Overflow beyond reticle bounds smoothly pans camera yaw & pitch
      if (nextX > maxOffX) {
        this.session.aimYaw = clamp(this.session.aimYaw + (nextX - maxOffX) * 0.22 * zoomScale, -halfSpan, halfSpan);
      } else if (nextX < -maxOffX) {
        this.session.aimYaw = clamp(this.session.aimYaw + (nextX + maxOffX) * 0.22 * zoomScale, -halfSpan, halfSpan);
      }

      if (nextY > maxOffY) {
        this.session.aimPitch = clamp(this.session.aimPitch - (nextY - maxOffY) * 0.14 * zoomScale, -22, 26);
      } else if (nextY < -maxOffY) {
        this.session.aimPitch = clamp(this.session.aimPitch - (nextY + maxOffY) * 0.14 * zoomScale, -22, 26);
      }

      this.session.reticleOffsetX = clamp(nextX, -maxOffX, maxOffX);
      this.session.reticleOffsetY = clamp(nextY, -maxOffY, maxOffY);
    });

    const stopDrag = (e) => {
      if (this.dragPointerId !== null && e && e.pointerId !== this.dragPointerId) return;
      const wasQuickTap = e && e.type === 'pointerup' && this._tapMoved < 14;
      this.dragging = false;
      this.dragPointerId = null;

      if (wasQuickTap && this.running && !this.paused && this.session && this.state.settings.doubleTapFire) {
        if (this.session.intro?.active || performance.now() < this._postIntroFireLockUntil) return;
        const now = performance.now();
        if (now - this._lastTapTime <= 300) {
          this._lastTapTime = 0;
          // Prevent misfire during reload or empty mag
          if (!this.session.reloading && this.session.mag > 0) {
            this.fire();
          }
        } else {
          this._lastTapTime = now;
        }
      }
    };
    this.canvas.addEventListener('pointerup', stopDrag);
    this.canvas.addEventListener('pointercancel', stopDrag);

    // 1-tap skip on equipment check intro overlay or top-right mini skip button (with post-skip misfire guard)
    const handleIntroSkip = (e) => {
      e.preventDefault();
      e.stopPropagation();
      this._skipNightIntro();
    };
    this.els.introOverlay?.addEventListener('pointerdown', handleIntroSkip);
    this.els.introSkipBtn?.addEventListener('pointerdown', handleIntroSkip);
    this.els.introSkipBtn?.addEventListener('click', handleIntroSkip);

    const bindTap = (el, fn) => {
      if (!el) return;
      el.addEventListener('pointerdown', (e) => e.stopPropagation());
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        fn();
      });
    };
    // Immediate pointerdown firing for fire button with duplicate-pointer, reload, empty-mag & double-fire guards
    if (this.els.btnFire) {
      this.els.btnFire.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (this._activeFirePointerId !== null && this._activeFirePointerId !== e.pointerId) return;
        const now = performance.now();
        if (now - this._lastFireTs < 140) return;
        this._activeFirePointerId = e.pointerId;
        this._lastFireTs = now;
        this.els.btnFire.classList.add('firing');
        this.fire();
      });
      const releaseFire = (e) => {
        e?.stopPropagation?.();
        if (this._activeFirePointerId === null || !e || this._activeFirePointerId === e.pointerId) {
          this._activeFirePointerId = null;
          this.els.btnFire.classList.remove('firing');
        }
      };
      this.els.btnFire.addEventListener('pointerup', releaseFire);
      this.els.btnFire.addEventListener('pointercancel', releaseFire);
      this.els.btnFire.addEventListener('pointerleave', releaseFire);
      // Fallback for keyboard / automated click() without double-firing after pointerdown
      this.els.btnFire.addEventListener('click', (e) => {
        e.stopPropagation();
        const now = performance.now();
        if (now - this._lastFireTs < 180) return;
        this._lastFireTs = now;
        this.fire();
      });
    }
    bindTap(this.els.btnReload, () => this.startReload());
    bindTap(this.els.btnThermal, () => this.toggleThermal());
    bindTap(this.els.btnScope, () => this.toggleScope());
    bindTap(this.els.btnRetreat, () => this.finishSession('retreat'));

    // Jog-shuttle touch & mouse hold bindings (stopPropagation prevents canvas drag conflict)
    const bindJog = (el, dir) => {
      if (!el) return;
      const start = (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.jogState[dir] = true;
        el.classList.add('pressed');
      };
      const end = (e) => {
        e?.stopPropagation?.();
        this.jogState[dir] = false;
        el.classList.remove('pressed');
      };
      el.addEventListener('pointerdown', start);
      el.addEventListener('pointerup', end);
      el.addEventListener('pointercancel', end);
      el.addEventListener('pointerleave', end);
    };
    bindJog(this.els.jogUp, 'up');
    bindJog(this.els.jogDown, 'down');
    bindJog(this.els.jogLeft, 'left');
    bindJog(this.els.jogRight, 'right');

    window.addEventListener('keydown', (e) => {
      if (!this.running) return;
      if (e.code === 'Space') {
        e.preventDefault();
        this.fire();
      } else if (e.code === 'KeyR') {
        this.startReload();
      } else if (e.code === 'KeyT') {
        this.toggleThermal();
      } else if (e.code === 'KeyZ') {
        this.toggleScope();
      } else if (e.code === 'ArrowUp' || e.code === 'KeyW') {
        this.jogState.up = true;
        this.els.jogUp?.classList.add('pressed');
      } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
        this.jogState.down = true;
        this.els.jogDown?.classList.add('pressed');
      } else if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        this.jogState.left = true;
        this.els.jogLeft?.classList.add('pressed');
      } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        this.jogState.right = true;
        this.els.jogRight?.classList.add('pressed');
      }
    });

    window.addEventListener('keyup', (e) => {
      if (e.code === 'ArrowUp' || e.code === 'KeyW') {
        this.jogState.up = false;
        this.els.jogUp?.classList.remove('pressed');
      } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
        this.jogState.down = false;
        this.els.jogDown?.classList.remove('pressed');
      } else if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        this.jogState.left = false;
        this.els.jogLeft?.classList.remove('pressed');
      } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        this.jogState.right = false;
        this.els.jogRight?.classList.remove('pressed');
      }
    });

    window.addEventListener('resize', () => {
      if (this.running) this._resizeCanvas();
    });

    if (typeof ResizeObserver === 'function' && this.canvas?.parentElement) {
      this._resizeObserver = new ResizeObserver(() => {
        if (this.running && this._resizeCanvas() && this.session) {
          this._render();
          this._renderRadar();
        }
      });
      this._resizeObserver.observe(this.canvas.parentElement);
    }
  }

  _resizeCanvas() {
    const parent = this.canvas?.parentElement;
    if (!parent) return false;
    const rect = parent.getBoundingClientRect();
    const cssW = Math.floor(rect.width);
    const cssH = Math.floor(rect.height);
    if (cssW <= 0 || cssH <= 0) {
      this.viewW = 0;
      this.viewH = 0;
      return false;
    }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const bufW = Math.floor(cssW * dpr);
    const bufH = Math.floor(cssH * dpr);
    if (bufW <= 0 || bufH <= 0) {
      this.viewW = 0;
      this.viewH = 0;
      return false;
    }
    if (this.canvas.width !== bufW || this.canvas.height !== bufH) {
      this.canvas.width = bufW;
      this.canvas.height = bufH;
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.viewW = cssW;
    this.viewH = cssH;
    this._resizeRetryCount = 0;
    return true;
  }

  startSession({ mode, mapId, practiceSpecies, envCond }) {
    // Cleanly stop any prior session/RAF/timers before initializing new sortie
    this.stop();
    this.lastLoopError = null;
    this._lastErrorLogTs = 0;

    const isPractice = mode === 'practice';
    const isBird = mode === 'bird';
    const birdCfg = this.balance.birdMode;

    const weapon = isBird ? this.state.getEquippedAirRifle() : this.state.getEquippedWeapon();
    const ammo = isBird ? birdCfg.airPellet : this.state.getEquippedAmmo();
    const map = this.balance.maps.find((m) => m.id === mapId) || this.balance.maps[0];
    const thermalGear = isBird ? null : this.state.getEquippedThermal();
    const dogGear = isBird ? null : this.state.getEquippedDog();
    const defaultEnv = {
      weather: { id: 'clear', label: '맑음', visionMult: 1.0, mistBoost: 1.0, rainLevel: 0, windLevel: 0.35, swayMult: 1.0 },
      moon: { id: 'half', label: '반달', visionMult: 1.0, skyBright: 0 },
      battery: { id: 'normal', label: '표준 배터리', drainPerSec: 1.35, rechargePerSec: 0.55 }
    };
    const env = (!isPractice && !isBird && envCond && typeof envCond === 'object')
      ? {
          weather: { ...defaultEnv.weather, ...(envCond.weather || {}) },
          moon: { ...defaultEnv.moon, ...(envCond.moon || {}) },
          battery: { ...defaultEnv.battery, ...(envCond.battery || {}) }
        }
      : defaultEnv;

    // Consume active consumables for non-practice sorties
    const usedConsumables = isPractice ? [] : this.state.consumeActiveConsumablesForSortie();
    const buffs = {
      swayMult: 1.0,
      recoilMult: 1.0,
      spawnIntervalMult: 1.0,
      fleeMult: 1.0,
      approachSpeedMult: 1.0,
      chargeChanceMult: 1.0,
      thermalRangeBonus: 0
    };
    usedConsumables.forEach((c) => {
      if (c.gameplay?.swayMult) buffs.swayMult *= c.gameplay.swayMult;
      if (c.gameplay?.recoilMult) buffs.recoilMult *= c.gameplay.recoilMult;
      if (c.gameplay?.spawnIntervalMult) buffs.spawnIntervalMult *= c.gameplay.spawnIntervalMult;
      if (c.gameplay?.fleeMult) buffs.fleeMult *= c.gameplay.fleeMult;
      if (c.gameplay?.approachSpeedMult) buffs.approachSpeedMult *= c.gameplay.approachSpeedMult;
      if (c.gameplay?.chargeChanceMult) buffs.chargeChanceMult *= c.gameplay.chargeChanceMult;
      if (c.gameplay?.thermalRangeBonus) buffs.thermalRangeBonus += c.gameplay.thermalRangeBonus;
    });

    const totalStock = isPractice
      ? Infinity
      : isBird
        ? (weapon.startingPellets || 40)
        : this.state.getEquippedAmmoCount();
    const initialMag = isPractice ? weapon.magSize : Math.min(weapon.magSize, totalStock);
    const initialReserve = isPractice ? Infinity : Math.max(0, totalStock - initialMag);

    const pingInterval = dogGear
      ? dogGear.pingIntervalSec
      : this.balance.visionAndDetection.basePingIntervalSec;

    this.jogState = { up: false, down: false, left: false, right: false };
    this._lastTapTime = 0;

    // Dynamic 3-stage 1st-person equipment check intro (Night Main Game ONLY)
    const hasThermal = Boolean(thermalGear);
    const hasDog = Boolean(dogGear);
    const introStages = (!isPractice && !isBird)
      ? [
          {
            key: 'weapon',
            duration: 0.95,
            stepTag: 'CHECK 1/3',
            title: '총기 · 장탄 점검',
            detail: `${weapon.name} · ${ammo.name} · ${initialMag}발 장전`
          },
          {
            key: 'thermal',
            duration: hasThermal ? 0.95 : 0.70,
            stepTag: 'CHECK 2/3',
            title: hasThermal ? '열화상 센서 점검' : '야간 암적응 대기',
            detail: hasThermal
              ? `${thermalGear.name} · 탐지 ${thermalGear.rangeMeters}m · 배터리 100%`
              : `열화상 미장착 · 기본 야간 시야 ${Math.round(this.balance.visionAndDetection.baseNightVisionMeters * (env.weather.visionMult || 1) * (env.moon.visionMult || 1))}m`
          },
          {
            key: 'dog',
            duration: hasDog ? 0.95 : 0.70,
            stepTag: 'CHECK 3/3',
            title: hasDog ? '수렵견 탐지 대기' : '단독 야간 정찰',
            detail: hasDog
              ? `${dogGear.name} 동반 · 핑 ${dogGear.pingIntervalSec}초 주기`
              : '수렵견 미동반 · 기본 레이더 12초 주기'
          }
        ]
      : [];
    const introTotalDur = introStages.reduce((acc, st) => acc + st.duration, 0);

    this.session = {
      mode,
      isPractice,
      isBird,
      map,
      birdBg: isBird
        ? ((birdCfg.dayBackgrounds && birdCfg.dayBackgrounds.length > 0)
            ? birdCfg.dayBackgrounds[Math.floor(Math.random() * birdCfg.dayBackgrounds.length)]
            : { id: 'bird_orchard', label: '과수원 개활지' })
        : null,
      practiceSpecies: practiceSpecies || 'boar',
      weapon,
      ammo,
      thermalGear,
      dogGear,
      env,
      intro: (!isPractice && !isBird)
        ? {
            active: true,
            fading: false,
            fadeTimer: 0,
            fadeDur: 0.3,
            elapsed: 0,
            totalDur: introTotalDur,
            stageIdx: -1,
            stages: introStages
          }
        : { active: false, fading: false, stages: [] },
      thermalBattery: 100,
      buffs,
      usedConsumables,
      thermalOn: false,
      zoomed: false,
      timeLeft: isPractice
        ? this.balance.gameplay.practiceDurationSec
        : isBird
          ? birdCfg.durationSec
          : map.durationSec,
      elapsed: 0,
      aimYaw: 0,
      aimPitch: 0,
      reticleOffsetX: 0,
      reticleOffsetY: 0,
      walkVel: 0,
      walkPhase: 0,
      lastStepHalfCycle: 0,
      walkDepth: 0,
      moveStartDist: null,
      moveDeltaHideTimer: 0,
      approachAccum: 0,
      recoilY: 0,
      recoilX: 0,
      barrelKick: 0,
      shakeMag: 0,
      muzzleFlash: 0,
      muzzleAfterglow: 0,
      muzzleSparks: [],
      hitstopTimer: 0,
      impactFlash: null,
      threatDuckActive: false,
      threatDuckCooldown: 0,
      offscreenAudioCooldown: 2.0,
      fireCooldown: 0,
      mag: initialMag,
      reserve: initialReserve,
      reloading: false,
      reloadTimer: 0,
      reloadDuration: weapon.gameplay.reloadDurationSec,
      pingInterval,
      pingTimer: 2.0,
      pingBlipAlpha: 0,
      radarSweepAngle: 0,
      nearestPingYaw: null,
      heartbeatTimer: 1.0,
      approachBarkCooldown: 0,
      shotsFired: 0,
      hits: 0,
      detectionsRecorded: 0,
      injuries: 0,
      captures: { boar: 0, water_deer: 0, magpie: 0, male_pheasant: 0, cormorant: 0 },
      protectedCaptures: { deer: 0, raccoon_dog: 0, leopard_cat: 0, badger: 0, egret: 0 },
      protectedKillCount: 0,
      observedProtected: { deer: 0, raccoon_dog: 0, leopard_cat: 0, badger: 0, egret: 0 },
      observedCount: 0,
      rareBoarCaptures: 0,
      rareBoarSeen: 0,
      rainDrops: Array.from({ length: 46 }, () => ({
        x: Math.random(),
        y: Math.random(),
        len: randRange(12, 24),
        speed: randRange(1.4, 2.2)
      })),
      maxConcurrent: isPractice ? 3 : isBird ? birdCfg.density : map.density,
      spawnTimer: 1.8, // Quick first cue so sortie feels immediately active
      pendingCue: null,
      windDir: 1,
      timeWarningsFired: { 15: false, 10: false, 5: false },
      animals: [],
      dustParticles: [],
      smokePuffs: [],
      shellCasings: [],
      impactParticles: [],
      effects: [],
      stars: Array.from({ length: 48 }, () => ({
        x: Math.random(),
        y: Math.random() * 0.42,
        r: Math.random() * 1.4 + 0.4
      })),
      clouds: Array.from({ length: 8 }, (_, i) => ({
        x: (i / 8) * 1.4 - 0.2,
        y: randRange(0.07, 0.34),
        w: randRange(95, 200),
        h: randRange(22, 44),
        speed: randRange(0.008, 0.022)
      })),
      mistBands: Array.from({ length: 5 }, (_, i) => ({
        offset: Math.random() * 400,
        yFrac: 0.44 + i * 0.036,
        speed: randRange(10, 24) * (i % 2 === 0 ? 1 : -1),
        alpha: randRange(0.08, 0.18)
      })),
      ...this._generateBiomeScenery(isBird ? 'day_hills' : (map.theme || 'alpine_rock'))
    };

    const initialCount = isPractice ? 2 : isBird ? (birdCfg.initialSpawnCount || 2) : (this.balance.gameplay.initialSpawnCount || 2);
    for (let i = 0; i < initialCount; i++) {
      this._spawnAnimal();
    }

    this.els.toastStack.innerHTML = '';
    this.els.threatVignette.classList.add('hidden');
    this.els.damageFlash.classList.add('hidden');
    this.els.chargeBanner.classList.add('hidden');
    if (this.session.intro?.active) {
      this.session.aimPitch = -14;
      this.els.introOverlay?.classList.remove('hidden', 'fading');
      this.els.btnFire?.classList.add('intro-locked');
      this._enterIntroStage(0);
    } else {
      this.els.introOverlay?.classList.add('hidden', 'fading');
      this.els.btnFire?.classList.remove('intro-locked');
    }
    this._syncStaticHud();
    this._resizeCanvas();

    this.running = true;
    this.paused = false;
    this._resizeRetryCount = 0;
    this._activeFirePointerId = null;
    this.lastTs = performance.now();
    try {
      sound.startAmbience(isBird || isPractice ? 'day' : 'night', map.theme || 'alpine_rock', env);
    } catch {
      // Never allow audio initialization errors to block the game render loop
    }
    if (!isPractice && !isBird) {
      this._pushToast(`기상: ${env.weather.label} · ${env.moon.label} · ${env.battery.label}`, '');
    } else if (usedConsumables.length > 0) {
      this._pushToast(`보조품 적용: ${usedConsumables.map((c) => c.name).join(', ')}`, '');
    }
    this.rafId = requestAnimationFrame((ts) => this._loop(ts));
  }

  _calcPan(targetYaw) {
    if (!this.session) return 0;
    return clamp((targetYaw - this.session.aimYaw) / 45, -0.92, 0.92);
  }

  _generateBiomeScenery(theme) {
    const span = this.balance.gameplay.worldSpanDeg * 1.12;
    const treeCount = theme === 'deep_forest' ? 62 : theme === 'alpine_rock' ? 46 : theme === 'highland_ridge' ? 42 : 52;
    const midTrees = Array.from({ length: treeCount }, (_, i) => {
      const clusterJitter = Math.sin(i * 1.7) * 6;
      return {
        yaw: ((i / treeCount) - 0.5) * span + clusterJitter + randRange(-2.5, 2.5),
        height: theme === 'deep_forest' ? randRange(52, 108) : randRange(36, 86),
        width: theme === 'deep_forest' ? randRange(26, 48) : randRange(18, 34),
        dist: randRange(95, 240),
        kind: theme === 'deep_forest' ? 'broadleaf'
          : theme === 'alpine_rock' ? 'pine'
            : theme === 'highland_ridge' ? 'conifer'
              : theme === 'volcanic_oreum' ? (i % 3 === 0 ? 'broadleaf' : 'pine')
                : (i % 2 === 0 ? 'pine' : 'broadleaf')
      };
    });

    const rockCount = theme === 'alpine_rock' || theme === 'valley_crag' ? 18 : theme === 'volcanic_oreum' ? 16 : 10;
    const rocks = Array.from({ length: rockCount }, (_, i) => ({
      yaw: ((i / rockCount) - 0.5) * span + randRange(-5, 5),
      w: theme === 'valley_crag' ? randRange(26, 56) : randRange(28, 68),
      h: theme === 'valley_crag' ? randRange(48, 105) : theme === 'alpine_rock' ? randRange(34, 72) : randRange(18, 40),
      isSnag: (theme === 'alpine_rock' || theme === 'deep_forest') && i % 4 === 0
    }));

    const pickFoliageType = (th) => {
      const r = Math.random();
      if (th === 'highland_ridge' || th === 'volcanic_oreum') {
        return r < 0.64 ? 'silver_grass' : (r < 0.86 ? 'bush_low' : 'fern_shrub');
      }
      if (th === 'deep_forest') {
        return r < 0.64 ? 'fern_shrub' : (r < 0.88 ? 'bush_low' : 'silver_grass');
      }
      if (th === 'day_hills') {
        return r < 0.45 ? 'silver_grass' : (r < 0.80 ? 'bush_low' : 'fern_shrub');
      }
      // alpine_rock (북한산) & valley_crag (치악산): balanced mix
      return r < 0.36 ? 'bush_low' : (r < 0.68 ? 'silver_grass' : 'fern_shrub');
    };

    const reedCount = theme === 'highland_ridge' ? 28 : theme === 'volcanic_oreum' ? 24 : theme === 'day_hills' ? 14 : 20;
    const reeds = Array.from({ length: reedCount }, (_, i) => ({
      yaw: ((i / reedCount) - 0.5) * span + randRange(-3, 3),
      h: randRange(26, 52),
      phase: Math.random() * Math.PI * 2,
      foliageId: pickFoliageType(theme),
      flipX: Math.random() < 0.5,
      widthScale: randRange(0.85, 1.32)
    }));

    const coverBushes = Array.from({ length: 16 }, (_, i) => ({
      yaw: ((i / 16) - 0.5) * span * 0.94 + randRange(-4, 4),
      width: randRange(48, 92),
      height: randRange(40, 74),
      dist: randRange(45, 130)
    }));

    const reedsWithDist = reeds.map((r) => ({ ...r, dist: randRange(34, 165), blades: Math.floor(randRange(4, 8)) }));
    const rocksWithDist = rocks.map((r) => ({ ...r, dist: randRange(80, 210) }));

    return { midTrees, rocks: rocksWithDist, reeds: reedsWithDist, coverBushes };
  }

  setPaused(flag) {
    this.paused = Boolean(flag);
    if (!this.paused) {
      this.lastTs = performance.now();
    }
  }

  stop() {
    this.running = false;
    this.paused = false;
    sound.stopAmbience();
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this._toastClearTimer) {
      clearTimeout(this._toastClearTimer);
      this._toastClearTimer = null;
    }
    if (this._damageFlashTimer) {
      clearTimeout(this._damageFlashTimer);
      this._damageFlashTimer = null;
    }
    this.dragging = false;
    this.dragPointerId = null;
    this.jogState = { up: false, down: false, left: false, right: false };
    this.els.threatVignette.classList.add('hidden');
    this.els.damageFlash.classList.add('hidden');
    this.els.chargeBanner.classList.add('hidden');
    this.els.targetInfo.classList.add('hidden');
    this.els.introOverlay?.classList.add('hidden', 'fading');
    this.els.introLensGlow?.classList.add('hidden');
    this.els.introDogSil?.classList.add('hidden');
    this.els.btnFire?.classList.remove('intro-locked');
    if (this.els.moveDelta) this.els.moveDelta.classList.add('hidden');
  }

  _enterIntroStage(idx) {
    const s = this.session;
    if (!s || !s.intro || !s.intro.active) return;
    const st = s.intro.stages[idx];
    if (!st) return;
    s.intro.stageIdx = idx;

    this._setText(this.els.introStepTag, st.stepTag);
    this._setText(this.els.introZoneTag, s.map?.name || '야간 출동');
    this._setText(this.els.introTitle, st.title);
    this._setText(this.els.introDetail, st.detail);

    this.els.introLensGlow?.classList.toggle('hidden', !(st.key === 'thermal' && Boolean(s.thermalGear)));
    this.els.introDogSil?.classList.toggle('hidden', !(st.key === 'dog' && Boolean(s.dogGear)));

    // Safe iOS Safari audio cues for each check stage
    try {
      if (st.key === 'weapon') {
        sound.playReload(0.7, false);
      } else if (st.key === 'thermal' && s.thermalGear) {
        sound.playThermalCheckBeep();
      } else if (st.key === 'dog' && s.dogGear) {
        sound.playDogSniff();
      }
    } catch {}
  }

  _finishNightIntro(withMisfireGuard = false) {
    const s = this.session;
    if (!s || !s.intro || !s.intro.active) return;
    s.intro.active = false;
    s.intro.fading = false;
    s.aimPitch = 0;
    this.els.introOverlay?.classList.add('hidden');
    this.els.introOverlay?.classList.remove('fading');
    this.els.introLensGlow?.classList.add('hidden');
    this.els.introDogSil?.classList.add('hidden');
    this.els.btnFire?.classList.remove('intro-locked');
    this._lastTapTime = 0;
    if (withMisfireGuard) {
      this._postIntroFireLockUntil = performance.now() + 380;
    }
  }

  _skipNightIntro() {
    if (!this.session?.intro?.active) return;
    try { sound.playClick(); } catch {}
    this._finishNightIntro(true);
  }

  _syncStaticHud() {
    const s = this.session;
    this.els.modeBadge.textContent = s.isPractice ? '연습 사격장' : s.isBird ? '주간 조류 포획' : '야간 출동';
    this.els.modeBadge.className = `hud-badge ${s.isPractice || s.isBird ? 'practice' : 'night'}`;
    this.els.zoneName.textContent = s.isPractice
      ? `${this.balance.animals[s.practiceSpecies].name} 집중 연습 (무료 탄약)`
      : s.isBird
        ? `주간 ${s.birdBg?.label || '개활지'} · 유해조류 포획`
        : `${s.map.name} · ${s.map.region}`;
    this.els.weaponName.textContent = `${s.weapon.name} · ${s.isPractice ? '연습탄' : s.ammo.name}`;

    if (s.dogGear) {
      this.els.radarDogBadge.classList.remove('hidden');
      this.els.radarDogBadge.textContent = `DOG ${s.dogGear.pingIntervalSec}s`;
    } else {
      this.els.radarDogBadge.classList.add('hidden');
    }

    const hasAzimuth = s.dogGear && s.dogGear.features.includes('azimuth');
    this.els.azimuthBadge.classList.toggle('hidden', !hasAzimuth);

    this.els.btnThermal.classList.toggle('locked-gear', (!s.thermalGear && !s.isPractice) || s.isBird);
    this._updateHudDynamic();
  }

  _updateHudDynamic() {
    const s = this.session;
    if (!s) return;

    const mins = Math.floor(Math.max(0, s.timeLeft) / 60);
    const secs = Math.floor(Math.max(0, s.timeLeft) % 60);
    this.els.timer.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    this.els.timer.classList.toggle('timer-urgent', s.timeLeft <= 15);

    const visionMeters = this._getCurrentVisionMeters();
    this.els.visionRange.textContent = s.isPractice
      ? '연습장 시야 350m'
      : s.isBird
        ? '주간 개활 시야 300m'
        : (s.thermalOn && s.thermalGear
          ? `${s.thermalGear.name} ${visionMeters}m`
          : `야간 시야 ${visionMeters}m`);

    // Dispatch fee requires at least 1 actual shot fired (auto dog/radar pings alone do not pay)
    const dispatchEligible = s.shotsFired >= 1;
    if (s.isPractice) {
      this._setText(this.els.activityStatus, '무료 탄약');
      this.els.activityStatus.className = 'activity-dot active';
    } else if (s.isBird) {
      this._setText(this.els.activityStatus, '공기총 주간');
      this.els.activityStatus.className = 'activity-dot active';
    } else if (dispatchEligible) {
      this._setText(this.els.activityStatus, '출동비 조건 충족');
      this.els.activityStatus.className = 'activity-dot active';
    } else {
      this._setText(this.els.activityStatus, '사격 1발 필요');
      this.els.activityStatus.className = 'activity-dot';
    }

    this._setText(this.els.radarPingLabel, `핑 ${Math.ceil(s.pingTimer)}s`);
    this._setText(this.els.magCount, String(s.mag));
    this._setText(this.els.reserveCount, s.isPractice ? '∞' : String(s.reserve));

    // NEVER replace button innerHTML on frame ticks — update only child text nodes so mobile touch never drops!
    this.els.btnThermal.classList.toggle('active', s.thermalOn);
    if (s.isBird) {
      this._setText(this.els.thermalBtnMain, '주간 시야');
      this._setText(this.els.thermalBtnSub, '열화상 미사용');
    } else if (s.thermalGear) {
      const batPct = Math.round(s.thermalBattery ?? 100);
      this._setText(this.els.thermalBtnMain, '열화상');
      this._setText(this.els.thermalBtnSub, s.thermalOn ? `ON ${batPct}% (${s.thermalGear.rangeMeters}m)` : `OFF ${batPct}%`);
    } else {
      this._setText(this.els.thermalBtnMain, '열화상');
      this._setText(this.els.thermalBtnSub, '미보유');
    }

    this.els.btnScope.classList.toggle('scope-active', s.zoomed);
    this._setText(this.els.scopeBtnSub, s.zoomed ? '2x 조준' : '1x 기본');

    if (s.reloading) {
      this.els.reloadWrap.classList.remove('hidden');
      const pct = clamp(1 - s.reloadTimer / s.reloadDuration, 0, 1) * 100;
      this.els.reloadFill.style.width = `${pct}%`;
      this.els.reloadSec.textContent = `${Math.max(0, s.reloadTimer).toFixed(1)}s`;
    } else {
      this.els.reloadWrap.classList.add('hidden');
    }

    // Azimuth readout for Tier 2/3 hunting dog
    if (s.dogGear && s.dogGear.features.includes('azimuth') && s.nearestPingYaw !== null) {
      const rel = Math.round(s.nearestPingYaw - s.aimYaw);
      const sign = rel > 0 ? '+' : '';
      this.els.azimuthBadge.textContent = `방위 ${sign}${rel}°`;
    }

    // Active boar charge threat UI
    const charger = s.animals.find((a) => a.charging);
    if (charger) {
      this.els.threatVignette.classList.remove('hidden');
      this.els.chargeBanner.classList.remove('hidden');
      this.els.chargeTimer.textContent = `${Math.max(0, charger.chargeTimer).toFixed(1)}s`;
    } else {
      this.els.threatVignette.classList.add('hidden');
      this.els.chargeBanner.classList.add('hidden');
    }
  }

  _setText(el, val) {
    if (el && el.textContent !== val) {
      el.textContent = val;
    }
  }

  _pickWeightedSpecies() {
    const s = this.session;
    if (s.isPractice) return s.practiceSpecies;

    if (s.isBird) {
      const w = this.balance.birdMode.speciesWeights;
      const wMag = w.magpie || 36;
      const wPhe = w.male_pheasant || 26;
      const wCor = w.cormorant || 24;
      const wEgr = w.egret || 14;
      const roll = Math.random() * (wMag + wPhe + wCor + wEgr);
      if (roll < wMag) return 'magpie';
      if (roll < wMag + wPhe) return 'male_pheasant';
      if (roll < wMag + wPhe + wCor) return 'cormorant';
      return 'egret';
    }

    // Main Game (Night): ~20% protected non-permitted species (including badger), 80% water_deer & boar
    const protectedWeight = this.balance.gameplay.protectedSpawnWeight ?? 0.2;
    if (Math.random() < protectedWeight) {
      const protectedIds = ['deer', 'raccoon_dog', 'leopard_cat', 'badger'];
      return protectedIds[Math.floor(Math.random() * protectedIds.length)];
    }

    const r = this.state.data.speciesRatio;
    const wDeer = r.water_deer || 62;
    const wBoar = r.boar || 38;
    return Math.random() * (wDeer + wBoar) < wDeer ? 'water_deer' : 'boar';
  }

  _spawnAnimal(preset = null) {
    const s = this.session;
    const speciesId = preset?.speciesId || this._pickWeightedSpecies();
    const spec = this.balance.animals[speciesId];
    const halfSpan = this.balance.gameplay.worldSpanDeg * 0.45;

    let dist = preset?.distance;
    if (typeof dist !== 'number') {
      if (s.isPractice) {
        dist = randRange(spec.practiceSpawnDist[0], spec.practiceSpawnDist[1]);
      } else if (s.isBird) {
        dist = randRange(spec.minSpawnDist, spec.maxSpawnDist);
      } else {
        const maxD = s.thermalGear
          ? Math.min(s.thermalGear.rangeMeters * 0.88, 860)
          : spec.maxSpawnDist;
        dist = Math.random() < 0.64
          ? randRange(spec.minSpawnDist, 195)
          : randRange(205, Math.max(230, maxD));
      }
    }

    const dir = Math.random() < 0.5 ? -1 : 1;
    const isBirdEntity = s.isBird && spec.airborne;
    const isWaterDeer = speciesId === 'water_deer';
    const basePitchVal = isBirdEntity
      ? randRange(-4, -0.5)
      : spec.airborne
        ? randRange(8, 17)
        : isWaterDeer
          ? randRange(-6.8, -3.2) // Low crouched posture near bush border
          : randRange(-4.5, 0.8);
    const isRareBoar = !s.isPractice && !s.isBird && speciesId === 'boar' && Math.random() < (this.balance.gameplay.rareBoarChance ?? 0.16);
    const zoneHpMult = !s.isPractice && !s.isBird ? (s.map.scaling?.hpMult ?? 1.0) : 1.0;
    const maxHpVal = Math.round((spec.hp + (isRareBoar ? 35 : 0)) * zoneHpMult);
    const startAirborneBird = isBirdEntity && (Math.random() < 0.68 || speciesId === 'cormorant' || speciesId === 'egret');
    const initFlightY = randRange(0.14, 0.50);
    const flightModes = ['wave', 'turn', 'glide_burst'];
    const animal = {
      uid: Math.random().toString(36).slice(2, 8),
      speciesId,
      spec,
      isRare: isRareBoar,
      hp: maxHpVal,
      maxHp: maxHpVal,
      observeProgress: 0,
      observed: false,
      yaw: typeof preset?.yaw === 'number' ? preset.yaw : randRange(-halfSpan, halfSpan),
      pitch: basePitchVal,
      basePitch: basePitchVal,
      altitude: startAirborneBird ? randRange(42, 110) : (isBirdEntity ? 0 : (spec.airborne ? randRange(36, 74) : 0)),
      flightYFrac: initFlightY,
      flightBaseY: initFlightY,
      flightMode: flightModes[Math.floor(Math.random() * flightModes.length)],
      flightModeTimer: randRange(1.6, 3.0),
      flightSpeedMult: 1.0,
      distance: dist,
      dir,
      velDist: randRange(-7.5, 7.5) * (s.buffs?.approachSpeedMult || 1.0), // Diagonal depth approach/retreat velocity (m/s)
      depthFlipTimer: randRange(3.2, 6.8),
      aiState: 'roam', // 'idle' | 'roam' | 'approach' | 'retreat' | 'evade'
      aiTimer: randRange(2.4, 5.2),
      stepAudioTimer: randRange(1.6, 3.2),
      offscreenAudioCooldown: randRange(3.5, 6.5),
      pose: startAirborneBird ? 'flee' : 'walk',
      idleTimer: randRange(4.0, 8.5),
      gaitPhase: Math.random() * Math.PI * 2,
      fleeing: false,
      fleeTimer: 0,
      charging: false,
      chargeTimer: 0,
      birdState: isBirdEntity ? (startAirborneBird ? 'airborne' : 'landed') : null,
      birdStateTimer: isBirdEntity
        ? randRange(
            (this.balance.birdMode.landedDurationSec?.[0] || 5.0),
            (this.balance.birdMode.landedDurationSec?.[1] || 8.5)
          )
        : 0,
      zigzagTimer: spec.zigzagIntervalSec ? randRange(0.7, spec.zigzagIntervalSec) : 0,
      inCover: false,
      phase: Math.random() * Math.PI * 2,
      hitFlash: 0,
      spotted: false,
      trail: []
    };
    s.animals.push(animal);
  }

  // Single-line consolidated HUD alert anchored cleanly below radar
  _pushToast(text, kind = '') {
    this.els.toastStack.innerHTML = '';
    const div = document.createElement('div');
    div.className = `hud-toast ${kind}`;
    div.textContent = text;
    this.els.toastStack.appendChild(div);
    clearTimeout(this._toastClearTimer);
    this._toastClearTimer = setTimeout(() => {
      if (div.parentNode === this.els.toastStack) div.remove();
    }, 2400);
  }

  _triggerBoarCharge(boar) {
    const s = this.session;
    if (!boar || boar.charging || s.isPractice) return;
    // Allow at most 1 simultaneous charger
    if (s.animals.some((a) => a.charging)) return;

    boar.charging = true;
    boar.fleeing = false;
    const extraSec = s.dogGear?.chargeExtraSec || 0;
    boar.chargeTimer = (boar.spec.chargeDurationSec || 3.8) + extraSec;
    const pan = this._calcPan(boar.yaw);
    if (!s.threatDuckActive) {
      s.threatDuckActive = true;
      s.threatDuckCooldown = 5.5;
      sound.duckAmbienceForThreat(0.55);
    }
    sound.playChargeWarning(pan);

    const hasChargeAlert = s.dogGear && s.dogGear.features.includes('charge_alert');
    if (hasChargeAlert) {
      sound.playDogBark(true, pan, boar.distance);
      this._pushToast('수렵견 돌진 경보 · 멧돼지 정면 돌진!', 'miss');
    } else {
      this._pushToast('[경고] 멧돼지 근접 돌진! 즉시 제압', 'miss');
    }
  }

  _handleChargeImpact(boar) {
    const s = this.session;
    s.injuries += 1;
    s.shakeMag = 24;
    sound.playDamageImpact();
    triggerHaptic('damage');

    // Trigger red damage flash animation
    this.els.damageFlash.classList.remove('hidden');
    void this.els.damageFlash.offsetWidth;
    if (this._damageFlashTimer) clearTimeout(this._damageFlashTimer);
    this._damageFlashTimer = setTimeout(() => this.els.damageFlash.classList.add('hidden'), 560);

    const pen = this.balance.economy.injuryPenalty || 50000;
    const maxCap = this.balance.economy.maxInjuryPenaltyPerSortie ?? 100000;
    const rawTotal = s.injuries * pen;
    if (rawTotal > maxCap) {
      this._pushToast(`💥 돌진 피격 (${s.injuries}회) · 피격 패널티 상한(-${formatWon(maxCap)}) 적용 중`, 'miss');
    } else {
      this._pushToast(`💥 멧돼지 돌진 피격! 정산 패널티 -${formatWon(pen)} (누적 -${formatWon(rawTotal)})`, 'miss');
    }

    // Boar breaks off after ramming; paced spawner will replenish
    s.animals = s.animals.filter((a) => a.uid !== boar.uid);
    if (s.animals.length === 0) {
      s.spawnTimer = Math.min(s.spawnTimer, 2.5);
    }
  }

  toggleThermal() {
    const s = this.session;
    if (!s) return;
    if (s.isBird) {
      sound.playDryFire();
      this._pushToast('주간 조류 포획 모드에서는 열화상카메라를 사용하지 않습니다.', 'warn');
      return;
    }
    if (!s.thermalGear) {
      sound.playDryFire();
      this._pushToast('열화상카메라(1~3단계)를 상점에서 구매해야 사용할 수 있습니다.', 'warn');
      return;
    }
    if (!s.thermalOn && (s.thermalBattery ?? 100) < 5) {
      sound.playDryFire();
      this._pushToast('열화상 배터리 부족 · 잠시 충전 후 사용하세요', 'warn');
      return;
    }
    s.thermalOn = !s.thermalOn;
    sound.playThermalToggle(s.thermalOn);
    this._pushToast(
      s.thermalOn
        ? `${s.thermalGear.name} ON · ${s.thermalGear.rangeMeters}m`
        : '열화상 OFF · 기본 200m',
      ''
    );
    this._updateHudDynamic();
  }

  toggleScope() {
    const s = this.session;
    if (!s) return;
    s.zoomed = !s.zoomed;
    sound.playScopeDial(s.zoomed);
    this._updateHudDynamic();
  }

  _runProximityAlertCheck() {
    const s = this.session;
    if (!s || !this.running) return;
    let spookedCount = 0;

    s.animals.forEach((a) => {
      if (a.charging) return;

      // Daytime birds become alert / take off when approached closely
      if (a.birdState === 'landed' && a.distance < 82) {
        if (Math.random() < 0.45) {
          a.birdState = 'alert';
          a.birdStateTimer = 1.0;
          spookedCount += 1;
        }
        return;
      }

      // Boar close-range charge trigger in Main Game (boosted by Lure Whistle risk!)
      if (!s.isPractice && !s.isBird && a.speciesId === 'boar' && a.distance <= (a.spec.chargeTriggerMeters || 115)) {
        const chargeProb = (a.spec.chargeChance || 0.42) * (s.buffs?.chargeChanceMult || 1.0);
        if (Math.random() < chargeProb) {
          this._triggerBoarCharge(a);
          return;
        }
      }

      // Closer distance = higher accuracy, but sharply higher flee probability (scaled by zone difficulty)
      if (!a.fleeing && !a.birdState) {
        const zoneFleeMult = !s.isPractice && !s.isBird ? (s.map.scaling?.fleeMult ?? 1.0) : 1.0;
        const proximityFactor = clamp((200 - a.distance) / 130, 0, 1.35);
        const fleeChance = a.spec.baseFleeChance * (0.4 + proximityFactor * a.spec.closeFleeMultiplier) * (s.buffs?.fleeMult || 1.0) * zoneFleeMult;
        if (Math.random() < fleeChance) {
          a.fleeing = true;
          a.fleeTimer = 4.5;
          spookedCount += 1;
          sound.playBushRustle(a.distance, this._calcPan(a.yaw));
        }
      }
    });

    if (spookedCount > 0 && !s.animals.some((a) => a.charging)) {
      this._pushToast(`근접 경계 자극! ${spookedCount}마리 도주/이륙 시작`, 'warn');
    }
  }

  adjustDistance(deltaMeters) {
    const s = this.session;
    if (!s || !this.running) return;
    sound.playClick();

    const minD = this.balance.gameplay.minDistanceMeters;
    const maxD = this.balance.gameplay.maxDistanceMeters;
    let spookedCount = 0;

    s.animals.forEach((a) => {
      if (a.charging) return;
      a.distance = clamp(a.distance + deltaMeters, minD, maxD);

      if (deltaMeters < 0) {
        // Check Boar close-range charge trigger!
        if (!s.isPractice && a.speciesId === 'boar' && a.distance <= (a.spec.chargeTriggerMeters || 115)) {
          if (Math.random() < (a.spec.chargeChance || 0.42)) {
            this._triggerBoarCharge(a);
            return;
          }
        }

        if (!a.fleeing) {
          const proximityFactor = clamp((190 - a.distance) / 140, 0, 1);
          const fleeChance = a.spec.baseFleeChance * (0.45 + proximityFactor * a.spec.closeFleeMultiplier);
          if (Math.random() < fleeChance) {
            a.fleeing = true;
            a.fleeTimer = 4.5;
            spookedCount += 1;
          }
        }
      }
    });

    if (deltaMeters < 0 && !s.animals.some((a) => a.charging)) {
      this._pushToast(
        spookedCount > 0
          ? `접근 (${deltaMeters}m) · 경계심 자극! ${spookedCount}마리 도주 시작`
          : `목표 방향으로 접근 (${deltaMeters}m) · 명중률 상승`,
        spookedCount > 0 ? 'warn' : ''
      );
    } else if (deltaMeters > 0) {
      this._pushToast(`안전 거리 확보 (+${deltaMeters}m)`, '');
    }
  }

  startReload() {
    const s = this.session;
    if (!s || !this.running || s.reloading) return;
    if (s.mag >= s.weapon.magSize) return;
    if (!s.isPractice && s.reserve <= 0) {
      sound.playDryFire();
      this._pushToast('잔여 실탄이 없습니다!', 'miss');
      return;
    }

    s.reloading = true;
    s.reloadTimer = s.reloadDuration;
    sound.playReload(s.reloadDuration, s.isBird);
    this._updateHudDynamic();
  }

  _getCurrentVisionMeters() {
    const s = this.session;
    if (s.isPractice) return 350;
    if (s.isBird) return 300;
    if (s.thermalOn && s.thermalGear) {
      return s.thermalGear.rangeMeters + (s.buffs?.thermalRangeBonus || 0);
    }
    const envVisionMult = (s.env?.weather?.visionMult ?? 1.0) * (s.env?.moon?.visionMult ?? 1.0);
    return Math.round(this.balance.visionAndDetection.baseNightVisionMeters * envVisionMult);
  }

  _getSwayOffset() {
    const s = this.session;
    const windSway = s.env?.weather?.swayMult ?? 1.0;
    const amp = s.weapon.gameplay.swayAmplitudePx * (s.zoomed ? 0.55 : 1.0) * (s.buffs?.swayMult || 1.0) * windSway;
    const freq = s.weapon.gameplay.swayFrequencyHz;
    const t = s.elapsed;
    return {
      x: Math.sin(t * freq * Math.PI * 2) * amp,
      y: Math.cos(t * freq * Math.PI * 1.45) * amp * 0.65
    };
  }

  _getFovDeg() {
    const s = this.session;
    const baseFov = s.zoomed ? this.balance.gameplay.zoomFovDeg : this.balance.gameplay.fieldOfViewDeg;
    const bonus = s.thermalOn && s.thermalGear?.fovBonusDeg ? s.thermalGear.fovBonusDeg : 0;
    return baseFov + (s.zoomed ? bonus * 0.5 : bonus);
  }

  _getHorizonY() {
    const s = this.session;
    const baseFrac = s?.isBird ? 0.62 : 0.55;
    return this.viewH * baseFrac + (s ? s.aimPitch * (this.viewH * 0.0085) : 0);
  }

  _projectGroundY(distance) {
    const s = this.session;
    const baseFrac = s?.isBird ? 0.62 : 0.55;
    const horizonY = Math.max(this.viewH * baseFrac, this._getHorizonY());
    const floorMaxY = this.viewH * 0.90;
    const zoomMult = s.zoomed ? 1.24 : 1.0;
    // Map distance (24m..560m) proportionally across 55% (or 62% day bird) ~ 90% (near ground plane)
    const invNear = 1 / 26;
    const invFar = 1 / 520;
    const invCur = 1 / clamp(distance, 26, 520);
    const t = clamp(((invCur - invFar) / (invNear - invFar)) * zoomMult, 0, 1);
    return clamp(horizonY + t * (floorMaxY - horizonY), horizonY, floorMaxY);
  }

  _projectPoint(yaw, pitch, distance, isGroundAnchored = false, altitude = 0, footOffset = 0) {
    const s = this.session;
    const fov = this._getFovDeg();
    const relYaw = yaw - s.aimYaw;
    const screenX = this.viewW / 2 + (relYaw / (fov / 2)) * (this.viewW / 2);
    const scaleFactor = clamp(125 / Math.max(24, distance), 0.16, 2.8) * (s.zoomed ? 1.55 : 1.0);

    let screenY;
    if (isGroundAnchored) {
      const groundY = this._projectGroundY(distance);
      screenY = groundY - footOffset * scaleFactor - altitude * scaleFactor;
    } else {
      const horizonY = this._getHorizonY();
      const pitchScale = (this.viewH * 0.45) / (fov * 0.55);
      screenY = horizonY - (pitch - s.aimPitch) * pitchScale;
    }
    return { screenX, screenY, scaleFactor };
  }

  _projectAnimal(animal) {
    const s = this.session;
    const isDayAirborneBird = Boolean(s?.isBird && animal.spec.airborne && animal.birdState === 'airborne');
    const isGroundAnchored = !isDayAirborneBird && (!animal.spec.airborne || animal.birdState === 'landed' || animal.birdState === 'alert');
    const footOff = animal.spec.footOffset || 18;
    const alt = isDayAirborneBird ? 0 : (animal.altitude || 0);
    const groundY = this._projectGroundY(animal.distance);
    const pt = this._projectPoint(
      animal.yaw,
      animal.pitch,
      animal.distance,
      isGroundAnchored,
      alt,
      footOff
    );
    if (isDayAirborneBird) {
      // Map daytime bird flight Y cleanly across upper 8% ~ 58% of viewport height (above 62% horizon)
      const pitchShift = s ? s.aimPitch * (this.viewH * 0.0085) : 0;
      const yFrac = clamp(animal.flightYFrac ?? 0.30, 0.08, 0.58);
      pt.screenY = clamp(yFrac * this.viewH + pitchShift, this.viewH * 0.08, this.viewH * 0.58);
      // Stronger far-distance perspective shrink for daytime airborne birds
      const farShrink = animal.distance > 105 ? clamp(105 / animal.distance, 0.52, 1.0) : 1.0;
      pt.scaleFactor *= farShrink;
    }
    const tightMult = s?.isBird && animal.birdState === 'airborne' ? 0.86 : 1.0;
    return {
      ...pt,
      groundY,
      isGroundAnchored,
      hitRadius: animal.spec.baseHitRadius * pt.scaleFactor * tightMult
    };
  }

  _computeShotProfile(animal) {
    const s = this.session;
    const ammo = s.ammo;
    const weapon = s.weapon;
    const effRange = ammo.stats.effectiveRangeMeters;
    const dist = animal.distance;

    const distRatio = dist <= effRange ? 1.0 : clamp(1 - ((dist - effRange) / (effRange * 1.15)), 0.18, 1.0);
    let hitProb = 0.86 * distRatio + ammo.gameplay.hitBonus + (weapon.stats.aimStability - 60) * 0.0025;

    if (dist < 100) hitProb += 0.1;
    if (animal.charging) hitProb += 0.08;
    if (animal.inCover) hitProb -= 0.16;

    const velocityFactor = ammo.stats.muzzleVelocity / 100;
    if (animal.fleeing) {
      hitProb -= 0.18 * (1.25 - velocityFactor);
    }

    if (animal.spec.isSmallFastException) {
      const magpiePenalty = animal.spec.airborneHitPenalty * (1.35 - velocityFactor * 0.65);
      hitProb -= magpiePenalty;
    }

    // Bird mode landed/alert aim comfort bonus
    if (s.isBird && (animal.birdState === 'landed' || animal.birdState === 'alert')) {
      hitProb += 0.14;
    }

    hitProb = clamp(hitProb, 0.12, 0.98);
    const weaponDmgBonus = s.weapon.gameplay?.damageBonus || 0;
    const damage = Math.round((ammo.gameplay.baseDamage + weaponDmgBonus) * (0.45 + 0.55 * distRatio));

    return { hitProb, damage, withinEffective: dist <= effRange };
  }

  fire() {
    const s = this.session;
    if (!s || !this.running) return;
    if (s.intro?.active || performance.now() < this._postIntroFireLockUntil) return;
    if (s.reloading || s.fireCooldown > 0) return;

    if (s.mag <= 0) {
      sound.playDryFire();
      this._pushToast('탄창이 비었습니다. 재장전하세요!', 'warn');
      this.startReload();
      return;
    }

    s.mag -= 1;
    s.shotsFired += 1;
    s.fireCooldown = s.weapon.gameplay.fireCooldownSec;
    s.muzzleFlash = 1.0;
    s.muzzleAfterglow = (!s.isBird && !s.isPractice) ? 0.25 : 0;
    s.barrelKick = 1.0;
    s.shakeMag = Math.max(s.shakeMag, s.weapon.gameplay.recoilKickPx * 0.24);
    s.muzzleSparks = Array.from({ length: 7 }, () => ({
      angle: randRange(-Math.PI * 0.88, -Math.PI * 0.12),
      len: randRange(24, 64)
    }));

    // 400ms muzzle smoke puffs (night & day)
    const muzzleX = this.viewW * 0.52;
    const muzzleY = this.viewH - 138;
    const puffCount = s.isBird ? 4 : 6;
    for (let i = 0; i < puffCount; i++) {
      s.smokePuffs.push({
        x: muzzleX + randRange(-10, 10),
        y: muzzleY + randRange(-6, 6),
        vx: randRange(-26, 26) + (s.windDir || 1) * 14,
        vy: randRange(-85, -42),
        r: randRange(7, 14),
        grow: randRange(36, 58),
        life: 0.40,
        maxLife: 0.40,
        alpha: s.isBird ? 0.28 : 0.38
      });
    }

    // Right-ejecting spent shell casing (night shotgun hull / day brass casing)
    s.shellCasings.push({
      x: muzzleX + 18,
      y: this.viewH - 96,
      vx: randRange(135, 215),
      vy: randRange(-210, -140),
      angle: randRange(0, Math.PI * 2),
      spin: randRange(12, 22),
      life: 0.55,
      maxLife: 0.55,
      isAirgun: s.isBird
    });

    if (!s.isPractice && !s.isBird) {
      this.state.consumeEquippedAmmo(1);
    }

    sound.playShot(s.weapon.id);
    triggerHaptic(s.isBird ? 'airgun' : 'fire');

    const sway = this._getSwayOffset();
    const retX = this.viewW / 2 + s.reticleOffsetX + sway.x + s.recoilX;
    const retY = this.viewH / 2 + s.reticleOffsetY + sway.y - s.recoilY;

    const visionLimit = this._getCurrentVisionMeters();
    let bestTarget = null;
    let bestDistPx = Infinity;

    const birdAssist = s.isBird
      ? (this.balance.birdMode.aimAssistRadiusMult || 1.65) + (s.weapon.gameplay?.aimAssistBonus || 0)
      : 1.0;
    const ammoRadiusMult = s.ammo.gameplay?.hitRadiusMult || 1.0;
    for (const animal of s.animals) {
      if (animal.distance > visionLimit && !animal.charging) continue;
      const proj = this._projectAnimal(animal);
      const d = Math.hypot(proj.screenX - retX, proj.screenY - retY);
      const generousRadius = proj.hitRadius * ammoRadiusMult * (s.isBird ? birdAssist : (animal.spec.isSmallFastException ? 1.25 : 1.38));
      if (d <= generousRadius && d < bestDistPx) {
        bestDistPx = d;
        bestTarget = { animal, proj };
      }
    }

    // Recoil camera kick (with ammo & consumable recoil modifiers)
    const kick = s.weapon.gameplay.recoilKickPx * (s.ammo.gameplay?.recoilMult || 1.0) * (s.buffs?.recoilMult || 1.0);
    s.recoilY += kick;
    s.recoilX += randRange(-kick * 0.28, kick * 0.28);
    s.aimPitch = clamp(s.aimPitch + kick * 0.055, -22, 26);

    // Nearby animals react to gunfire (including daytime bird scatter: alarm/flee rapid climb & outward burst)
    let scatteredBirds = 0;
    const scatterDeg = this.balance.birdMode?.scatterRadiusDeg || 56;
    const scatterMeters = this.balance.birdMode?.scatterRadiusMeters || 195;
    s.animals.forEach((a) => {
      if (bestTarget && a.uid === bestTarget.animal.uid) return;
      if (a.charging) return;
      if (s.isBird && a.birdState) {
        const relDeg = Math.abs(a.yaw - s.aimYaw);
        if (relDeg <= scatterDeg && a.distance <= scatterMeters) {
          a.birdState = 'airborne';
          a.fleeing = true;
          a.fleeTimer = randRange(3.2, 4.8);
          a.flightMode = 'scatter';
          a.flightSpeedMult = 1.68;
          a.dir = (a.yaw >= s.aimYaw) ? 1 : -1;
          if ((a.flightYFrac ?? 0.5) > 0.42) {
            a.flightYFrac = randRange(0.28, 0.40);
          }
          a.flightBaseY = randRange(0.10, 0.22);
          scatteredBirds += 1;
        }
        return;
      }
      if (a.distance < 190 && Math.random() < a.spec.baseFleeChance * 0.95) {
        a.fleeing = true;
        a.fleeTimer = 4.0;
      }
    });
    if (scatteredBirds > 0) {
      this._pushToast(`총성 산개! 주변 조류 ${scatteredBirds}마리 급상승 이탈`, 'warn');
    }

    if (bestTarget) {
      const { animal, proj } = bestTarget;
      const profile = this._computeShotProfile(animal);
      const roll = Math.random();

      if (roll <= profile.hitProb) {
        s.hits += 1;
        animal.hp -= profile.damage;
        animal.hitFlash = 1.0;

        // Bloodless impact VFX: fluttering feathers for birds, dirt/dry-leaf debris for ground animals
        if (animal.spec.airborne) {
          this._spawnFeatherBurst(proj.screenX, proj.screenY, animal.speciesId);
          s.shakeMag = Math.max(s.shakeMag, 4.8);
        } else {
          this._spawnDirtLeafBurst(proj.screenX, proj.groundY || proj.screenY, 9);
        }

        if (animal.hp <= 0) {
          if (animal.spec.isProtected && !s.isPractice) {
            // Misidentification capture of protected species!
            sound.playProtectedAlert();
            sound.playDamageImpact();
            triggerHaptic('protected');
            s.hitstopTimer = 0.036;
            s.impactFlash = { x: proj.screenX, y: proj.screenY, color: '#ff5c5c', life: 0.24 };
            s.shakeMag = 16;
            s.protectedCaptures[animal.speciesId] = (s.protectedCaptures[animal.speciesId] || 0) + 1;
            s.protectedKillCount += 1;

            this.els.damageFlash.classList.remove('hidden');
            void this.els.damageFlash.offsetWidth;
            if (this._damageFlashTimer) clearTimeout(this._damageFlashTimer);
            this._damageFlashTimer = setTimeout(() => this.els.damageFlash.classList.add('hidden'), 560);

            const fine = animal.spec.fine || this.balance.economy.protectedFine || 1000000;
            s.effects.push({
              x: proj.screenX,
              y: proj.screenY,
              text: `-${formatWon(fine)} (비허가)`,
              color: '#ff5c5c',
              life: 1.4
            });
            this._pushToast(`비허가 개체 포획! 벌금 ${formatWon(fine)}`, 'miss');
          } else {
            sound.playHit(true, animal.distance);
            triggerHaptic('kill');
            s.hitstopTimer = 0.038;
            s.impactFlash = { x: proj.screenX, y: proj.screenY, color: '#79f2b2', life: 0.24 };
            const wasCharging = animal.charging;
            const unitReward = animal.isRare
              ? (this.balance.economy.rareBoarReward || 350000)
              : animal.spec.reward;
            if (animal.isRare) {
              s.rareBoarCaptures += 1;
            }
            s.captures[animal.speciesId] = (s.captures[animal.speciesId] || 0) + 1;
            s.effects.push({
              x: proj.screenX,
              y: proj.screenY,
              text: s.isPractice ? `${animal.spec.name} 명중!` : `+${formatWon(unitReward)}`,
              color: '#79f2b2',
              life: 1.1
            });
            this._pushToast(
              animal.isRare
                ? `희귀 대형 수퇘지 포획! (+${formatWon(unitReward)})`
                : wasCharging
                  ? `돌진 멧돼지 제압 성공! (+${formatWon(unitReward)})`
                  : s.isPractice
                    ? `${animal.spec.name} 포획 연습 성공! (${Math.round(animal.distance)}m)`
                    : `${animal.spec.name} 포획! (+${formatWon(unitReward)})`,
              'kill'
            );
          }
          s.animals = s.animals.filter((a) => a.uid !== animal.uid);
          if (s.animals.length === 0) {
            s.spawnTimer = Math.min(s.spawnTimer, 2.5);
          }
        } else {
          sound.playHit(false, animal.distance);
          triggerHaptic('hit');
          s.hitstopTimer = 0.026;
          s.impactFlash = { x: proj.screenX, y: proj.screenY, color: '#ffd67a', life: 0.2 };
          // Wounded boar at close-mid range may charge!
          if (!s.isPractice && animal.speciesId === 'boar' && animal.distance <= 145 && !animal.charging && Math.random() < 0.55) {
            this._triggerBoarCharge(animal);
          } else if (!animal.charging) {
            animal.fleeing = true;
            animal.fleeTimer = 5.0;
            sound.playBushRustle(animal.distance);
          }
          s.effects.push({
            x: proj.screenX,
            y: proj.screenY,
            text: `-${profile.damage}`,
            color: '#ffd67a',
            life: 0.85
          });
          this._pushToast(
            s.isPractice || s.isBird
              ? `${animal.spec.name} 명중 (-${profile.damage} / 잔여 체력 ${animal.hp})`
              : `표적 명중 (-${profile.damage} / 잔여 체력 ${animal.hp})`,
            'warn'
          );
        }
      } else {
        if (!animal.spec.airborne) {
          this._spawnDirtLeafBurst(retX, Math.max(retY, this._getHorizonY() + 10), 7);
        }
        s.effects.push({
          x: retX,
          y: retY,
          text: animal.spec.isSmallFastException ? '고속 비행 빗나감' : '빗나감',
          color: '#ff9c9c',
          life: 0.8
        });
        if (animal.birdState === 'landed' || animal.birdState === 'alert') {
          animal.birdState = 'airborne';
          animal.fleeing = true;
          animal.fleeTimer = 4.5;
        } else if (!animal.charging) {
          animal.fleeing = true;
          animal.fleeTimer = 4.0;
        }
        this._pushToast(
          animal.spec.isSmallFastException
            ? '고속 비행 회피! 착지·경계 타이밍이나 높은 탄속이 유리합니다.'
            : `사격 빗나감 (${Math.round(animal.distance)}m)`,
          'miss'
        );
      }
    } else {
      if (retY >= this._getHorizonY() - 6) {
        this._spawnDirtLeafBurst(retX, retY, 7);
      }
      s.effects.push({ x: retX, y: retY, text: '허공', color: '#93a9bd', life: 0.55 });
    }

    if (s.mag === 0 && (s.isPractice || s.reserve > 0)) {
      this.startReload();
    }
    this._updateHudDynamic();
  }

  _triggerRadarPing() {
    const s = this.session;
    s.pingTimer = s.pingInterval;
    s.pingBlipAlpha = 1.0;

    let closest = null;
    for (const a of s.animals) {
      if (!closest || a.distance < closest.distance) closest = a;
    }

    if (closest) {
      s.detectionsRecorded += 1;
      s.nearestPingYaw = closest.yaw;
      const dogTier = s.dogGear ? s.dogGear.tier : 0;
      const pan = this._calcPan(closest.yaw);
      sound.playPing(dogTier, pan, closest.distance);

      const relYaw = Math.round(closest.yaw - s.aimYaw);
      const dirText = Math.abs(relYaw) < 12 ? '정면' : relYaw > 0 ? '우측' : '좌측';

      if (s.dogGear && s.dogGear.features.includes('azimuth')) {
        const sign = relYaw > 0 ? '+' : '';
        this._pushToast(
          `${s.dogGear.name} · 방위 ${sign}${relYaw}° · ${Math.round(closest.distance)}m`,
          ''
        );
      } else if (s.dogGear) {
        this._pushToast(
          `${s.dogGear.name} · ${dirText} ${Math.round(closest.distance)}m`,
          ''
        );
      } else {
        this._pushToast(`탐지 핑 · ${dirText} ${Math.round(closest.distance)}m`, '');
      }
    }
  }

  _recordLoopError(phase, err) {
    const now = performance.now();
    const msg = err && err.message ? err.message : String(err);
    const stack = err && err.stack ? err.stack : '';
    const isNew = !this.lastLoopError || this.lastLoopError.phase !== phase || this.lastLoopError.message !== msg;
    this.lastLoopError = { phase, message: msg, stack, ts: Date.now() };
    if (typeof window !== 'undefined') {
      window.__imHunterLastError = this.lastLoopError;
    }
    if (isNew || now - this._lastErrorLogTs > 3000) {
      this._lastErrorLogTs = now;
      console.error(`[I'M HUNTER] Loop error in ${phase}:`, msg, stack);
    }
  }

  _loop(ts) {
    if (!this.running || !this.session) return;
    const rawDt = (ts - this.lastTs) / 1000;
    const dt = Number.isFinite(rawDt) ? clamp(rawDt, 0, 0.05) : 0.016;
    this.lastTs = ts;

    // Guard against 0x0 canvas right after display:none -> flex transition
    if (this.viewW <= 0 || this.viewH <= 0 || this.canvas.width <= 0 || this.canvas.height <= 0) {
      const ok = this._resizeCanvas();
      if (!ok) {
        this._resizeRetryCount += 1;
        if (this._resizeRetryCount <= 30) {
          this.rafId = requestAnimationFrame((nextTs) => this._loop(nextTs));
        }
        return;
      }
    }

    if (!this.paused) {
      try {
        this._update(dt);
      } catch (err) {
        this._recordLoopError('update', err);
      }
    }

    // Session may have finished cleanly inside _update() (timeout)
    if (!this.running || !this.session) return;

    try {
      this._render();
    } catch (err) {
      this._recordLoopError('render', err);
    }

    try {
      this._renderRadar();
    } catch (err) {
      this._recordLoopError('radar', err);
    }

    if (this.running && this.session) {
      this.rafId = requestAnimationFrame((nextTs) => this._loop(nextTs));
    }
  }

  _update(dt) {
    const s = this.session;

    // 1st-Person Night Equipment Check Intro: freeze s.timeLeft & DOG pingTimer until intro completes or is skipped
    if (s.intro && s.intro.active) {
      if (s.intro.fading) {
        s.intro.fadeTimer += dt;
        const tFade = clamp(s.intro.fadeTimer / s.intro.fadeDur, 0, 1);
        s.aimPitch = -4 * (1 - tFade);
        if (s.intro.fadeTimer >= s.intro.fadeDur) {
          this._finishNightIntro(false);
        }
      } else {
        s.intro.elapsed += dt;
        const pct = clamp(s.intro.elapsed / Math.max(0.1, s.intro.totalDur), 0, 1) * 100;
        if (this.els.introProgressFill) {
          this.els.introProgressFill.style.width = `${pct.toFixed(1)}%`;
        }

        // Camera look-down during Stage 1 weapon check, smoothly rising toward horizon in Stage 2/3
        const targetPitch = s.intro.stageIdx === 0 ? -12 : s.intro.stageIdx === 1 ? -6 : -3;
        s.aimPitch += (targetPitch - s.aimPitch) * Math.min(1, dt * 6);

        let accum = 0;
        let activeIdx = s.intro.stages.length - 1;
        for (let i = 0; i < s.intro.stages.length; i++) {
          accum += s.intro.stages[i].duration;
          if (s.intro.elapsed < accum) {
            activeIdx = i;
            break;
          }
        }
        if (activeIdx !== s.intro.stageIdx) {
          this._enterIntroStage(activeIdx);
        }

        if (s.intro.elapsed >= s.intro.totalDur) {
          s.intro.fading = true;
          s.intro.fadeTimer = 0;
          this.els.introOverlay?.classList.add('fading');
        }
      }
      this._updateHudDynamic();
      return;
    }

    // Brief 26~38ms hitstop on target impact for crisp tactile feel
    if (s.hitstopTimer > 0) {
      s.hitstopTimer = Math.max(0, s.hitstopTimer - dt);
      if (s.impactFlash) {
        s.impactFlash.life = Math.max(0, s.impactFlash.life - dt);
        if (s.impactFlash.life <= 0) s.impactFlash = null;
      }
      if (s.muzzleFlash > 0) s.muzzleFlash = Math.max(0, s.muzzleFlash - dt * 5);
      return;
    }
    if (s.impactFlash) {
      s.impactFlash.life = Math.max(0, s.impactFlash.life - dt);
      if (s.impactFlash.life <= 0) s.impactFlash = null;
    }

    s.elapsed += dt;
    s.timeLeft -= dt;

    if (s.timeLeft <= 0) {
      this.finishSession('timeout');
      return;
    }

    // Late-sortie remaining time warning ticks (15s, 10s, 5s) + dynamic night tension drone intensity
    if (s.timeLeft <= 20) {
      const climax = clamp((20 - s.timeLeft) / 20, 0, 1);
      sound.setAmbienceIntensity(climax);
      [15, 10, 5].forEach((mark) => {
        if (s.timeLeft <= mark && !s.timeWarningsFired[mark]) {
          s.timeWarningsFired[mark] = true;
          sound.playTimeWarning(mark <= 5);
          this._pushToast(`⏱️ 잔여 시간 ${mark}초!`, mark <= 5 ? 'miss' : 'warn');
        }
      });
    }

    if (s.fireCooldown > 0) s.fireCooldown = Math.max(0, s.fireCooldown - dt);
    // Crisp 40~70ms muzzle flash (~60ms decay)
    if (s.muzzleFlash > 0) s.muzzleFlash = Math.max(0, s.muzzleFlash - dt / 0.06);
    if (s.muzzleAfterglow > 0) s.muzzleAfterglow = Math.max(0, s.muzzleAfterglow - dt);
    if (s.barrelKick > 0) s.barrelKick = Math.max(0, s.barrelKick - dt * 6);
    if (s.shakeMag > 0) s.shakeMag = Math.max(0, s.shakeMag * Math.exp(-9 * dt) - 0.15);
    if (s.approachBarkCooldown > 0) s.approachBarkCooldown = Math.max(0, s.approachBarkCooldown - dt);
    if (s.threatDuckCooldown > 0) s.threatDuckCooldown = Math.max(0, s.threatDuckCooldown - dt);
    if (s.offscreenAudioCooldown > 0) s.offscreenAudioCooldown = Math.max(0, s.offscreenAudioCooldown - dt);

    // Thermal battery drain / slow recharge (consumable thermal_battery slows drain by 40%)
    if (!s.isPractice && !s.isBird && s.thermalGear) {
      const hasBatBuff = (s.buffs?.thermalRangeBonus || 0) > 0;
      const drainRate = (s.env?.battery?.drainPerSec ?? 1.35) * (hasBatBuff ? 0.6 : 1.0);
      const rechargeRate = s.env?.battery?.rechargePerSec ?? 0.55;
      if (s.thermalOn) {
        s.thermalBattery = Math.max(0, (s.thermalBattery ?? 100) - drainRate * dt);
        if (s.thermalBattery <= 0) {
          s.thermalOn = false;
          sound.playThermalToggle(false);
          this._pushToast('열화상 배터리 소진 · 자동 OFF', 'warn');
        }
      } else if ((s.thermalBattery ?? 100) < 100) {
        s.thermalBattery = Math.min(100, (s.thermalBattery ?? 100) + rechargeRate * dt);
      }
    }

    // Rain animation update
    if ((s.env?.weather?.rainLevel || 0) > 0) {
      s.rainDrops.forEach((d) => {
        d.y += d.speed * dt;
        d.x -= 0.18 * dt;
        if (d.y > 1) { d.y = -0.05; d.x = Math.random(); }
        if (d.x < 0) d.x = 1.0;
      });
    }

    // Clouds & mist drift
    s.clouds.forEach((c) => {
      c.x += c.speed * dt;
      if (c.x > 1.35) c.x = -0.35;
    });
    s.mistBands.forEach((m) => {
      m.offset += m.speed * dt;
    });

    // Recoil recovery
    const recRate = s.weapon.gameplay.recoilRecoveryRate;
    s.recoilY *= Math.exp(-recRate * dt);
    s.recoilX *= Math.exp(-recRate * dt);
    if (Math.abs(s.recoilY) < 0.2) s.recoilY = 0;
    if (Math.abs(s.recoilX) < 0.2) s.recoilX = 0;

    // Reload timer
    if (s.reloading) {
      s.reloadTimer -= dt;
      if (s.reloadTimer <= 0) {
        s.reloading = false;
        const needed = s.weapon.magSize - s.mag;
        if (s.isPractice) {
          s.mag = s.weapon.magSize;
        } else {
          const load = Math.min(needed, s.reserve);
          s.mag += load;
          s.reserve -= load;
        }
        sound.playClick();
      }
    }

    // Radar sweep & ping timer
    s.radarSweepAngle = (s.radarSweepAngle + dt * 2.4) % (Math.PI * 2);
    s.pingTimer -= dt;
    if (s.pingTimer <= 0) {
      this._triggerRadarPing();
    }
    if (s.pingBlipAlpha > 0) {
      s.pingBlipAlpha = Math.max(0, s.pingBlipAlpha - dt / this.balance.visionAndDetection.pingBlipDurationSec);
    }

    // Jog-shuttle continuous rotation (left/right) and forward/back movement (up/down)
    const halfSpan = this.balance.gameplay.worldSpanDeg * 0.48;
    const jogYawSpeed = (this.balance.gameplay.jogYawSpeedDegPerSec || 58) * (s.zoomed ? 0.5 : 1.0);
    if (this.jogState.left) {
      s.aimYaw = clamp(s.aimYaw - jogYawSpeed * dt, -halfSpan, halfSpan);
    }
    if (this.jogState.right) {
      s.aimYaw = clamp(s.aimYaw + jogYawSpeed * dt, -halfSpan, halfSpan);
    }

    const jogMoveSpeed = this.balance.gameplay.jogMoveSpeedMps || 28;
    const targetWalkVel = this.jogState.up ? 1 : (this.jogState.down ? -1 : 0);
    s.walkVel += (targetWalkVel - s.walkVel) * Math.min(1, dt * 10);

    if (Math.abs(s.walkVel) > 0.04) {
      const dMeters = -s.walkVel * jogMoveSpeed * dt;
      const minD = this.balance.gameplay.minDistanceMeters;
      const maxD = this.balance.gameplay.maxDistanceMeters;

      // Capture starting closest distance when a movement burst begins
      let closestBefore = Infinity;
      s.animals.forEach((a) => { if (a.distance < closestBefore) closestBefore = a.distance; });
      if (s.moveStartDist === null && closestBefore < Infinity) {
        s.moveStartDist = Math.round(closestBefore);
      }

      s.animals.forEach((a) => {
        if (!a.charging) {
          a.distance = clamp(a.distance + dMeters, minD, maxD);
        }
      });

      // Stream midground trees, rocks, foreground bushes, and reeds in depth for strong forward/back sensation!
      const streamStep = s.walkVel * jogMoveSpeed * dt;
      s.walkDepth += streamStep;
      const wrapDist = (item, minR, maxR, mult) => {
        item.dist -= streamStep * mult;
        if (item.dist < minR) item.dist = maxR;
        if (item.dist > maxR) item.dist = minR;
      };
      s.midTrees.forEach((tr) => wrapDist(tr, 62, 245, 0.95));
      s.rocks.forEach((rk) => wrapDist(rk, 65, 220, 0.92));
      s.coverBushes.forEach((b) => wrapDist(b, 34, 138, 1.48));
      s.reeds.forEach((rd) => wrapDist(rd, 30, 126, 1.62));

      // Walking head-bob & terrain-synced footsteps
      s.walkPhase += dt * (s.zoomed ? 5.6 : 7.8) * Math.abs(s.walkVel);
      const halfCycle = Math.floor(s.walkPhase / Math.PI);
      if (halfCycle !== s.lastStepHalfCycle) {
        s.lastStepHalfCycle = halfCycle;
        const theme = s.isBird ? 'day_hills' : (s.map.theme || 'alpine_rock');
        sound.playPlayerFootstep(theme, halfCycle);
      }

      // Live distance delta feedback pill (e.g. ▲ 전진 · 120m → 95m)
      let closestAfter = Infinity;
      s.animals.forEach((a) => { if (a.distance < closestAfter) closestAfter = a.distance; });
      if (this.els.moveDelta && closestAfter < Infinity && s.moveStartDist !== null) {
        const dirLabel = s.walkVel > 0 ? '▲ 전진' : '▼ 후퇴';
        this.els.moveDelta.textContent = `${dirLabel} · 최근접 ${s.moveStartDist}m → ${Math.round(closestAfter)}m`;
        this.els.moveDelta.classList.remove('hidden');
        s.moveDeltaHideTimer = 1.1;
      }

      if (this.jogState.up) {
        s.approachAccum += Math.abs(dMeters);
        if (s.approachAccum >= 14) {
          s.approachAccum = 0;
          this._runProximityAlertCheck();
        }
      }
    } else {
      s.moveStartDist = null;
      if (s.moveDeltaHideTimer > 0) {
        s.moveDeltaHideTimer -= dt;
        if (s.moveDeltaHideTimer <= 0 && this.els.moveDelta) {
          this.els.moveDelta.classList.add('hidden');
        }
      }
    }

    // Paced animal spawner with 2~5s pre-spawn ambush cue (bush rustle, footsteps, wind shift, dog alert)
    if (s.animals.length < s.maxConcurrent) {
      if (s.pendingCue) {
        s.pendingCue.timer -= dt;
        if (!s.pendingCue.midStepPlayed && s.pendingCue.timer <= 1.2) {
          s.pendingCue.midStepPlayed = true;
          sound.playFootstepRhythm(s.pendingCue.distance, this._calcPan(s.pendingCue.yaw));
        }
        if (s.pendingCue.timer <= 0) {
          this._spawnAnimal(s.pendingCue);
          s.pendingCue = null;
          const baseInterval = (s.isBird
            ? (this.balance.birdMode.spawnIntervalSec || 5.0)
            : (this.balance.gameplay.spawnIntervalSec || 7.2)) * (s.buffs?.spawnIntervalMult || 1.0);
          s.spawnTimer = randRange(baseInterval * 0.85, baseInterval * 1.15);
        }
      } else {
        s.spawnTimer -= dt;
        if (s.spawnTimer <= 0) {
          const cueSpecies = this._pickWeightedSpecies();
          const cueSpec = this.balance.animals[cueSpecies];
          const cueYaw = randRange(-halfSpan * 0.88, halfSpan * 0.88);
          const cueDist = s.isBird
            ? randRange(cueSpec.minSpawnDist, cueSpec.maxSpawnDist)
            : randRange(cueSpec.minSpawnDist, Math.min(260, cueSpec.maxSpawnDist));
          const cueLead = randRange(1.8, 2.8);
          s.pendingCue = {
            speciesId: cueSpecies,
            yaw: cueYaw,
            distance: cueDist,
            timer: cueLead,
            midStepPlayed: false
          };
          s.windDir = cueYaw >= s.aimYaw ? 1 : -1;
          const cuePan = this._calcPan(cueYaw);
          sound.playBushRustle(cueDist, cuePan);

          const relYaw = cueYaw - s.aimYaw;
          const dirText = Math.abs(relYaw) < 14 ? '정면' : relYaw > 0 ? '우측' : '좌측';
          if (s.dogGear) {
            sound.playDogBark(false, cuePan, cueDist);
            this._pushToast(`${s.dogGear.name} 경계 · ${dirText} 수풀 기척`, 'warn');
          } else {
            this._pushToast(`${dirText} 수풀 스침 · 발자국 기척`, '');
          }
        }
      }
    }

    // Continuous edge camera panning while reticle is held near viewport edges
    const maxOffX = (this.viewW || 390) * 0.34;
    const maxOffY = (this.viewH || 844) * 0.24;
    const edgePanZoom = s.zoomed ? 0.5 : 1.0;
    if (this.dragging) {
      if (Math.abs(s.reticleOffsetX) > maxOffX * 0.78) {
        const edgeRatio = (Math.abs(s.reticleOffsetX) - maxOffX * 0.78) / (maxOffX * 0.22);
        const dirSign = Math.sign(s.reticleOffsetX);
        s.aimYaw = clamp(s.aimYaw + dirSign * edgeRatio * 48 * edgePanZoom * dt, -halfSpan, halfSpan);
      }
      if (Math.abs(s.reticleOffsetY) > maxOffY * 0.78) {
        const edgeRatio = (Math.abs(s.reticleOffsetY) - maxOffY * 0.78) / (maxOffY * 0.22);
        const dirSign = Math.sign(s.reticleOffsetY);
        s.aimPitch = clamp(s.aimPitch - dirSign * edgeRatio * 24 * edgePanZoom * dt, -22, 26);
      }
    }

    // Update animals & track closest for tension/heartbeat
    const visionLimit = this._getCurrentVisionMeters();
    const sway = this._getSwayOffset();
    const retX = this.viewW / 2 + s.reticleOffsetX + sway.x + s.recoilX;
    const retY = this.viewH / 2 + s.reticleOffsetY + sway.y - s.recoilY;

    let lockedTarget = null;
    let lockedDistPx = Infinity;
    let closestDist = Infinity;
    let hasCharging = false;

    for (let i = s.animals.length - 1; i >= 0; i--) {
      const a = s.animals[i];
      a.phase += dt * (a.spec.airborne ? 5.2 : 2.8);
      if (a.hitFlash > 0) a.hitFlash = Math.max(0, a.hitFlash - dt * 4);

      // Record thermal trail history using unified groundAnchor coordinates
      if (Math.floor(s.elapsed * 10) !== Math.floor((s.elapsed - dt) * 10)) {
        a.trail.push({ yaw: a.yaw, pitch: a.pitch, distance: a.distance, altitude: a.altitude || 0 });
        if (a.trail.length > 9) a.trail.shift();
      }

      if (a.charging) {
        hasCharging = true;
        a.pose = 'charge';
        a.gaitPhase += dt * 15.5;
        a.chargeTimer -= dt;
        const yawDiff = s.aimYaw - a.yaw;
        a.yaw += clamp(yawDiff, -24 * dt, 24 * dt);
        a.distance = Math.max(24, a.distance - (a.spec.chargeApproachSpeedMps || 24) * dt);
        a.pitch = clamp(a.pitch - 1.2 * dt, -8, 1);

        // Kick up ground dust particles while charging
        if (Math.random() < 0.45) {
          s.dustParticles.push({
            yaw: a.yaw + randRange(-2.5, 2.5),
            pitch: a.pitch - 2.4,
            distance: a.distance + 4,
            size: randRange(4, 9),
            life: 0.65
          });
        }

        if (a.chargeTimer <= 0) {
          this._handleChargeImpact(a);
          continue;
        }
      } else if (a.birdState) {
        // Daytime Bird Mode: landed (hopping) -> alert -> airborne (mixed wave / sharp turn / glide-burst / scatter)
        a.birdStateTimer -= dt;
        if (a.birdState === 'landed') {
          a.pose = 'walk';
          a.altitude = 0;
          a.gaitPhase += dt * 6.5;
          a.yaw += a.dir * (a.spec.speedDegPerSec * 0.25) * dt;
          if (a.birdStateTimer <= 0 || a.distance < 72) {
            a.birdState = 'alert';
            a.pose = 'alert';
            a.birdStateTimer = this.balance.birdMode.alertDurationSec || 1.7;
          }
        } else if (a.birdState === 'alert') {
          a.pose = 'alert';
          a.altitude = 0;
          if (a.birdStateTimer <= 0) {
            a.birdState = 'airborne';
            a.pose = 'flee';
            a.flightYFrac = randRange(0.46, 0.56);
            a.flightBaseY = randRange(0.16, 0.42);
            a.flightMode = 'glide_burst';
            a.flightModeTimer = randRange(1.6, 2.8);
            a.flightSpeedMult = 1.25;
            a.fleeing = false;
            a.fleeTimer = 0;
          }
        } else {
          a.pose = 'flee';
          a.flightModeTimer = (a.flightModeTimer ?? 2.0) - dt;

          if (a.fleeing || a.flightMode === 'scatter') {
            // Gunfire scatter / flee: rapid climb toward top 8~22% sky band + high-speed burst outward
            a.gaitPhase += dt * 20;
            const speed = a.spec.fleeSpeedDegPerSec * (a.flightSpeedMult || 1.55);
            a.yaw += a.dir * speed * dt;
            a.flightYFrac = clamp((a.flightYFrac ?? 0.34) - 0.14 * dt + Math.sin(a.phase * 2.2) * 0.025 * dt, 0.08, 0.58);
            a.distance += 28 * dt;
            a.fleeTimer -= dt;
            if (a.fleeTimer <= 0 || a.distance > 290) {
              s.animals.splice(i, 1);
              if (s.animals.length === 0) s.spawnTimer = Math.min(s.spawnTimer, 1.8);
              continue;
            }
          } else {
            // Active mixed flight maneuvering in 8%~58% sky band
            if (a.flightModeTimer <= 0) {
              const modes = ['wave', 'turn', 'glide_burst'];
              a.flightMode = modes[Math.floor(Math.random() * modes.length)];
              a.flightModeTimer = randRange(1.5, 2.9);
              if (a.flightMode === 'turn') {
                a.dir *= -1;
                a.flightBaseY = clamp((a.flightBaseY ?? 0.30) + randRange(-0.14, 0.14), 0.12, 0.52);
                a.flightSpeedMult = 1.38;
              } else if (a.flightMode === 'glide_burst') {
                a.flightSpeedMult = Math.random() < 0.55 ? 1.48 : 0.72;
                a.velDist = randRange(-14, 16);
              } else {
                a.flightSpeedMult = 1.05;
                a.velDist = randRange(-8, 10);
              }
            }
            const flapRate = a.flightMode === 'glide_burst' && a.flightSpeedMult < 0.9 ? 8.5 : 16.5;
            a.gaitPhase += dt * flapRate;
            const latSpeed = a.spec.speedDegPerSec * (a.flightSpeedMult || 1.0);
            a.yaw += a.dir * latSpeed * dt;

            const waveAmp = a.flightMode === 'wave' ? 0.11 : 0.05;
            const targetY = clamp((a.flightBaseY ?? 0.30) + Math.sin(a.phase * 1.45) * waveAmp, 0.08, 0.58);
            a.flightYFrac = clamp((a.flightYFrac ?? targetY) + (targetY - (a.flightYFrac ?? targetY)) * Math.min(1, dt * 3.8), 0.08, 0.58);
            a.distance = clamp(a.distance + (a.velDist || 0) * dt, a.spec.minSpawnDist || 52, a.spec.maxSpawnDist || 195);
          }
        }
        if (a.yaw > halfSpan || a.yaw < -halfSpan) {
          a.dir *= -1;
          a.yaw = clamp(a.yaw, -halfSpan, halfSpan);
        }
      } else {
        // Articulated ground/air animal movement with diagonal depth & brief idle pauses
        if (a.spec.zigzagIntervalSec) {
          a.zigzagTimer -= dt;
          if (a.zigzagTimer <= 0) {
            a.zigzagTimer = randRange(a.spec.zigzagIntervalSec * 0.65, a.spec.zigzagIntervalSec * 1.25);
            if (Math.random() < 0.65) a.dir *= -1;
          }
        }

        const zoneSpeedMult = !s.isPractice && !s.isBird ? (s.map.scaling?.speedMult ?? 1.0) : 1.0;
        if (a.fleeing) {
          a.pose = 'flee';
          a.gaitPhase += dt * 13.5;
          a.yaw += a.dir * a.spec.fleeSpeedDegPerSec * zoneSpeedMult * dt;
          a.distance += 26 * dt;
          a.fleeTimer -= dt;
          if (!a.spec.airborne && Math.random() < 0.35) {
            s.dustParticles.push({
              yaw: a.yaw - a.dir * 2,
              pitch: a.pitch - 2.2,
              distance: a.distance + 3,
              size: randRange(3, 7),
              life: 0.55
            });
          }
          if (a.fleeTimer <= 0 || a.distance > 950) {
            s.animals.splice(i, 1);
            if (s.animals.length === 0) {
              s.spawnTimer = Math.min(s.spawnTimer, 2.5);
            }
            continue;
          }
        } else {
          // 5-State Depth Movement AI: idle / roam / approach / retreat / evade
          a.aiTimer = (a.aiTimer ?? 2.5) - dt;
          if (a.aiTimer <= 0) {
            const roll = Math.random();
            if (a.distance < Math.max(58, a.spec.minSpawnDist * 0.95) && a.speciesId !== 'boar' && roll < 0.52) {
              a.aiState = 'retreat';
              a.velDist = randRange(10.0, 17.5);
              a.aiTimer = randRange(2.0, 3.8);
            } else if (roll < 0.2) {
              a.aiState = 'idle';
              a.velDist = 0;
              a.aiTimer = randRange(1.4, 2.6);
            } else if (roll < 0.48) {
              a.aiState = 'approach';
              a.velDist = -randRange(8.5, 14.5) * (s.buffs?.approachSpeedMult || 1.0);
              a.aiTimer = randRange(2.4, 4.6);
            } else if (roll < 0.7) {
              a.aiState = 'retreat';
              a.velDist = randRange(8.0, 14.0);
              a.aiTimer = randRange(2.2, 4.0);
            } else if (roll < 0.85) {
              a.aiState = 'evade';
              a.dir *= -1;
              a.velDist = randRange(-5.0, 8.0);
              a.aiTimer = randRange(1.8, 3.2);
            } else {
              a.aiState = 'roam';
              a.velDist = randRange(-4.5, 4.5);
              a.aiTimer = randRange(2.8, 5.2);
            }
          }

          a.pose = a.aiState === 'idle' ? 'idle' : 'walk';

          if (a.pose !== 'idle') {
            // Link stride rate directly to travel speed so feet match ground movement (scaled by zone difficulty)
            const stateLatMult = a.aiState === 'evade' ? 1.45 : a.aiState === 'approach' ? 0.65 : 1.0;
            const effSpeed = a.spec.speedDegPerSec * zoneSpeedMult * stateLatMult;
            a.gaitPhase += dt * Math.max(4.5, (effSpeed + Math.abs(a.velDist || 0) * 0.45) * 0.68);
            a.yaw += a.dir * effSpeed * dt;

            // Clamp depth distance cleanly so targets never clip huge or disappear off-range
            const minClamp = Math.max(this.balance.gameplay.minDistanceMeters || 35, a.spec.minSpawnDist * 0.72);
            const maxClamp = a.spec.maxSpawnDist || 500;
            const nextDist = a.distance + (a.velDist || 0) * dt;
            if (nextDist <= minClamp) {
              a.distance = minClamp;
              a.aiState = 'retreat';
              a.velDist = randRange(8.5, 13.5);
            } else if (nextDist >= maxClamp) {
              a.distance = maxClamp;
              a.aiState = 'approach';
              a.velDist = -randRange(8.5, 13.5);
            } else {
              a.distance = nextDist;
            }

            // Distance-coupled spatial footsteps while actively approaching or retreating within 140m
            if (!a.spec.airborne && a.distance < 140 && (a.aiState === 'approach' || a.aiState === 'retreat')) {
              a.stepAudioTimer = (a.stepAudioTimer ?? 2.2) - dt;
              if (a.stepAudioTimer <= 0) {
                a.stepAudioTimer = clamp(a.distance / 55, 1.3, 3.0);
                sound.playFootstepRhythm(a.distance, this._calcPan(a.yaw));
              }
            }
          }

          if (a.spec.airborne) {
            a.pitch = a.basePitch + Math.sin(a.phase) * 4.4;
          }

          if (a.yaw > halfSpan || a.yaw < -halfSpan) {
            a.dir *= -1;
            a.yaw = clamp(a.yaw, -halfSpan, halfSpan);
          }

          if (!s.isPractice && !s.isBird && a.speciesId === 'boar' && a.distance <= (a.spec.chargeTriggerMeters || 115) && Math.abs(a.yaw - s.aimYaw) < 28) {
            if (Math.random() < 0.22 * dt) {
              this._triggerBoarCharge(a);
            }
          }
        }
      }

      // Check foreground cover occlusion for Water Deer, Deer, Raccoon Dog, Badger (wider in higher zones)
      a.inCover = false;
      const zoneCoverRadius = 4.5 * (!s.isPractice && !s.isBird ? (s.map.scaling?.coverMult ?? 1.0) : 1.0);
      if ((a.speciesId === 'water_deer' || a.speciesId === 'deer' || a.speciesId === 'raccoon_dog' || a.speciesId === 'badger') && !a.charging) {
        for (const bush of s.coverBushes) {
          if (Math.abs(a.yaw - bush.yaw) < zoneCoverRadius) {
            a.inCover = true;
            break;
          }
        }
      }

      // Water deer lowers posture slightly along bush borders
      if (a.speciesId === 'water_deer' && !a.charging) {
        const targetPitch = a.inCover ? a.basePitch - 1.6 : a.basePitch;
        a.pitch += (targetPitch - a.pitch) * Math.min(1, dt * 5);
      }

      if (a.distance < closestDist) closestDist = a.distance;

      // Offscreen stereo bush/twig rustle (35~110m outside current FOV, 4~8s per-animal + channel cooldown)
      if (!s.isPractice && !s.isBird && !a.charging && !a.spec.airborne && a.pose !== 'idle') {
        if (a.offscreenAudioCooldown > 0) a.offscreenAudioCooldown = Math.max(0, a.offscreenAudioCooldown - dt);
        const relAbsYaw = Math.abs(a.yaw - s.aimYaw);
        const halfFov = this._getFovDeg() * 0.52;
        if (relAbsYaw > halfFov && a.distance >= 35 && a.distance <= 110 && a.offscreenAudioCooldown <= 0 && s.offscreenAudioCooldown <= 0) {
          a.offscreenAudioCooldown = randRange(4.5, 8.0);
          s.offscreenAudioCooldown = 3.5;
          sound.playBushRustle(a.distance, this._calcPan(a.yaw));
        }
      }

      // Tier 2/3 hunting dog approach bark warning (no species name spoiler)
      if (!s.isPractice && !s.isBird && s.dogGear && s.dogGear.features.includes('approach_bark') && a.distance < 95 && s.approachBarkCooldown <= 0 && !a.charging) {
        s.approachBarkCooldown = 7.5;
        sound.playDogBark(false, this._calcPan(a.yaw), a.distance);
        this._pushToast(`${s.dogGear.name} 근접 경고 · ${Math.round(a.distance)}m`, 'warn');
      }

      // Crosshair target lock
      if (a.distance <= visionLimit || a.charging) {
        const proj = this._projectAnimal(a);
        const d = Math.hypot(proj.screenX - retX, proj.screenY - retY);
        if (d < Math.max(proj.hitRadius * 1.85, 38) && d < lockedDistPx) {
          lockedDistPx = d;
          lockedTarget = a;
          if (!a.spotted) {
            a.spotted = true;
            s.detectionsRecorded += 1;
          }
        }
      }
    }

    // Continuous tracking nearest yaw update for Tier 3 dog
    if (s.dogGear && s.dogGear.features.includes('continuous_track') && s.animals.length > 0) {
      let nearest = s.animals[0];
      for (const a of s.animals) {
        if (a.distance < nearest.distance) nearest = a;
      }
      s.nearestPingYaw = nearest.yaw;
    }

    // Threat silence ducking (<50m close threat or charging) & smooth ambience restoration
    if (!s.isPractice && !s.isBird) {
      const threatNow = hasCharging || closestDist <= 50;
      if (threatNow && !s.threatDuckActive && s.threatDuckCooldown <= 0) {
        s.threatDuckActive = true;
        s.threatDuckCooldown = 6.0;
        sound.duckAmbienceForThreat(0.6);
      } else if (!threatNow && s.threatDuckActive && closestDist > 58) {
        s.threatDuckActive = false;
        sound.restoreAmbienceFromThreat();
      }
    }

    // Proximity / charge heartbeat tension sound
    const hbTrigger = this.balance.visionAndDetection.heartbeatTriggerMeters || 125;
    if (!s.isPractice && (hasCharging || closestDist < hbTrigger)) {
      s.heartbeatTimer -= dt;
      if (s.heartbeatTimer <= 0) {
        const intensity = hasCharging ? 1.0 : clamp((hbTrigger - closestDist) / hbTrigger, 0.2, 0.9);
        sound.playHeartbeat(intensity);
        s.heartbeatTimer = hasCharging ? 0.42 : clamp(1.1 - intensity * 0.65, 0.48, 1.05);
      }
    }

    // Target telemetry pill: ZERO [허가]/[비허가] or species labels in Main Game (all vision modes)
    if (lockedTarget) {
      // Track rare boar sighting for codex
      if (lockedTarget.isRare && !lockedTarget._rareCounted) {
        lockedTarget._rareCounted = true;
        s.rareBoarSeen += 1;
      }

      // Non-lethal observation scan on all non-practice targets (neutral scan % — zero permit/protected spoiler!)
      let scanText = '';
      if (!s.isPractice && !lockedTarget.charging && !lockedTarget.observed) {
        const obsDur = this.balance.gameplay.observeDurationSec || 2.2;
        lockedTarget.observeProgress = Math.min(1, (lockedTarget.observeProgress || 0) + dt / obsDur);
        const pct = Math.round(lockedTarget.observeProgress * 100);
        if (pct >= 10 && pct < 100) {
          scanText = ` · 스캔 ${pct}%`;
        }
        if (lockedTarget.observeProgress >= 1) {
          lockedTarget.observed = true;
          if (lockedTarget.spec.isProtected) {
            const bonus = this.balance.economy.observationBonus || 30000;
            s.observedProtected[lockedTarget.speciesId] = (s.observedProtected[lockedTarget.speciesId] || 0) + 1;
            s.observedCount += 1;
            sound.playObserveSuccess();
            this._pushToast(`보호종 비사격 관찰 성공 (+${formatWon(bonus)} · 도감 등록)`, 'kill');
          }
        }
      }

      const prof = this._computeShotProfile(lockedTarget);
      this.els.targetInfo.classList.remove('hidden');
      const stateLabel = lockedTarget.charging
        ? ' (돌진!)'
        : lockedTarget.birdState === 'landed'
          ? ' (착지)'
          : lockedTarget.birdState === 'alert'
            ? ' (경계)'
            : lockedTarget.birdState === 'airborne'
              ? ' (이륙)'
              : lockedTarget.inCover
                ? ' (은폐)'
                : lockedTarget.fleeing
                  ? ' (도주)'
                  : '';
      if (s.isPractice) {
        this.els.targetName.textContent = `${lockedTarget.spec.name}${stateLabel}`;
      } else if (s.isBird) {
        this.els.targetName.textContent = `조류 표적${stateLabel}`;
      } else {
        this.els.targetName.textContent = `표적${stateLabel}${scanText}`;
      }
      this.els.targetDist.textContent = `${Math.round(lockedTarget.distance)}m`;
      this.els.targetChance.textContent = `예상 명중 ${Math.round(prof.hitProb * 100)}%`;
    } else {
      this.els.targetInfo.classList.add('hidden');
    }

    for (let i = s.dustParticles.length - 1; i >= 0; i--) {
      s.dustParticles[i].life -= dt;
      s.dustParticles[i].pitch += 1.6 * dt;
      if (s.dustParticles[i].life <= 0) s.dustParticles.splice(i, 1);
    }

    for (let i = s.smokePuffs.length - 1; i >= 0; i--) {
      const p = s.smokePuffs[i];
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.r += p.grow * dt;
      if (p.life <= 0) s.smokePuffs.splice(i, 1);
    }

    for (let i = s.shellCasings.length - 1; i >= 0; i--) {
      const c = s.shellCasings[i];
      c.life -= dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.vy += 680 * dt;
      c.angle += c.spin * dt;
      if (c.life <= 0) s.shellCasings.splice(i, 1);
    }

    for (let i = s.impactParticles.length - 1; i >= 0; i--) {
      const p = s.impactParticles[i];
      p.life -= dt;
      if (p.kind === 'feather') {
        p.phase += dt * 7.5;
        p.x += (p.vx + Math.sin(p.phase) * 28) * dt;
        p.y += p.vy * dt;
        p.vy = Math.min(46, p.vy + 52 * dt);
        p.vx *= Math.exp(-2.2 * dt);
        p.angle = Math.sin(p.phase) * 0.65;
      } else {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 420 * dt;
        p.angle += p.spin * dt;
      }
      if (p.life <= 0) s.impactParticles.splice(i, 1);
    }

    for (let i = s.effects.length - 1; i >= 0; i--) {
      s.effects[i].life -= dt;
      s.effects[i].y -= 28 * dt;
      if (s.effects[i].life <= 0) s.effects.splice(i, 1);
    }

    this._updateHudDynamic();
  }

  _renderSceneLayer(ctx, isThermalPass, thermalTier) {
    const s = this.session;
    const W = this.viewW;
    const H = this.viewH;
    const horizonY = this._getHorizonY();
    const fov = this._getFovDeg();

    // 1. Sky & Ground (biome-themed!)
    const theme = s.isBird ? 'day_hills' : (s.map.theme || 'alpine_rock');

    if (isThermalPass) {
      const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
      skyGrad.addColorStop(0, thermalTier === 3 ? '#050414' : '#0b0a24');
      skyGrad.addColorStop(1, thermalTier === 3 ? '#151238' : '#211c4d');
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, W, horizonY);

      const gndGrad = ctx.createLinearGradient(0, horizonY, 0, H);
      gndGrad.addColorStop(0, thermalTier === 3 ? '#1c1742' : '#262152');
      gndGrad.addColorStop(1, '#09081b');
      ctx.fillStyle = gndGrad;
      ctx.fillRect(0, horizonY, W, H - horizonY);
    } else if (s.isBird) {
      // Bright daytime rolling hills sky & sunlit meadow
      const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
      skyGrad.addColorStop(0, '#3e8ae0');
      skyGrad.addColorStop(0.65, '#8bc4f2');
      skyGrad.addColorStop(1, '#cde6f7');
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, W, horizonY);

      const gndGrad = ctx.createLinearGradient(0, horizonY, 0, H);
      gndGrad.addColorStop(0, '#5a8244');
      gndGrad.addColorStop(0.5, '#3f6231');
      gndGrad.addColorStop(1, '#263d1e');
      ctx.fillStyle = gndGrad;
      ctx.fillRect(0, horizonY, W, H - horizonY);

      // Daytime warm sun
      const sunX = W * 0.78 - s.aimYaw * 0.8;
      const sunY = H * 0.16;
      const sunGlow = ctx.createRadialGradient(sunX, sunY, 6, sunX, sunY, 54);
      sunGlow.addColorStop(0, 'rgba(255, 250, 210, 0.95)');
      sunGlow.addColorStop(0.4, 'rgba(255, 238, 170, 0.35)');
      sunGlow.addColorStop(1, 'rgba(255, 238, 170, 0)');
      ctx.fillStyle = sunGlow;
      ctx.beginPath();
      ctx.arc(sunX, sunY, 54, 0, Math.PI * 2);
      ctx.fill();
    } else if (s.isPractice) {
      const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
      skyGrad.addColorStop(0, '#1c384f');
      skyGrad.addColorStop(1, '#3b5c6e');
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, W, horizonY);

      const gndGrad = ctx.createLinearGradient(0, horizonY, 0, H);
      gndGrad.addColorStop(0, '#233b2d');
      gndGrad.addColorStop(1, '#111e18');
      ctx.fillStyle = gndGrad;
      ctx.fillRect(0, horizonY, W, H - horizonY);
    } else {
      const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
      skyGrad.addColorStop(0, s.map.skyTop || '#040811');
      skyGrad.addColorStop(1, s.map.skyBottom || '#12212c');
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, W, horizonY);

      const gndGrad = ctx.createLinearGradient(0, horizonY, 0, H);
      gndGrad.addColorStop(0, s.map.groundTop || '#0c1720');
      gndGrad.addColorStop(1, s.map.groundBottom || '#04070a');
      ctx.fillStyle = gndGrad;
      ctx.fillRect(0, horizonY, W, H - horizonY);
    }

    // 2. Stars, Moon & Drifting Clouds (0.22x parallax)
    if (!isThermalPass && !s.isPractice && !s.isBird) {
      ctx.fillStyle = 'rgba(215, 234, 255, 0.72)';
      s.stars.forEach((st) => {
        const sx = ((st.x * W - s.aimYaw * 1.3) % W + W) % W;
        ctx.beginPath();
        ctx.arc(sx, st.y * H, st.r, 0, Math.PI * 2);
        ctx.fill();
      });

      const moonX = W * 0.76 - s.aimYaw * 0.85;
      const moonY = H * 0.15;
      const moonBoost = theme === 'highland_ridge' ? 1.45 : 1.0;
      ctx.fillStyle = `rgba(225, 240, 255, ${0.18 * moonBoost})`;
      ctx.beginPath();
      ctx.arc(moonX, moonY, 32 * moonBoost, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(238, 247, 255, 0.88)';
      ctx.beginPath();
      ctx.arc(moonX, moonY, 13, 0, Math.PI * 2);
      ctx.fill();
    }

    s.clouds.forEach((c) => {
      const cx = ((c.x * W - s.aimYaw * 1.5) % (W + 240) + (W + 240)) % (W + 240) - 120;
      const cy = c.y * H;
      ctx.fillStyle = isThermalPass
        ? 'rgba(42, 36, 92, 0.25)'
        : s.isBird
          ? 'rgba(255, 255, 255, 0.48)'
          : 'rgba(155, 185, 210, 0.09)';
      ctx.beginPath();
      ctx.ellipse(cx, cy, c.w * 0.5, c.h * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
    });

    // 3. 2.5D Real-Photo Background Layer (night 5 zones + day 2 bird zones, with yaw parallax & procedural fallback)
    const bgPhoto = s.isBird
      ? assets.getBackground(s.birdBg?.id || 'bird_orchard')
      : (!s.isPractice ? assets.getBackground(s.map.id) : null);
    const hasBgImage = Boolean(bgPhoto);
    const ridgeColors = isThermalPass
      ? ['#191542', '#151238', '#110e2e', '#0c0a24']
      : s.isBird
        ? ['#6f9cc4', '#588c6c', '#45764c', '#365f37']
        : (s.map.ridgeColors || ['#132232', '#0f1c2a', '#0b1520', '#070e16']);

    const mistRgb = isThermalPass ? '90, 75, 165' : (s.isBird ? '230, 244, 255' : (s.map.mistRgb || '165, 198, 222'));

    if (bgPhoto) {
      ctx.save();
      if (isThermalPass) {
        ctx.filter = 'contrast(1.55) saturate(2.0) hue-rotate(-38deg) brightness(0.75)';
      }
      const drawW = Math.max(W * 1.45, bgPhoto.naturalWidth * (H / Math.max(1, bgPhoto.naturalHeight)));
      const panX = clamp(-s.aimYaw * 2.2, -(drawW - W) * 0.48, (drawW - W) * 0.48);
      ctx.drawImage(bgPhoto, (W - drawW) / 2 + panX, 0, drawW, H);
      ctx.restore();
    } else {
      const layerConfigs = [
        { parallax: 0.28, baseOffset: 44, amp: 46, color: ridgeColors[0] },
        { parallax: 0.48, baseOffset: 28, amp: 36, color: ridgeColors[1] },
        { parallax: 0.70, baseOffset: 14, amp: 24, color: ridgeColors[2] },
        { parallax: 0.88, baseOffset: 2, amp: 14, color: ridgeColors[3] }
      ];

      layerConfigs.forEach((layer, idx) => {
        ctx.fillStyle = layer.color;
        ctx.beginPath();
        ctx.moveTo(0, horizonY + 26);
        for (let x = 0; x <= W + 16; x += 14) {
          const wa = s.aimYaw * layer.parallax + ((x / W) - 0.5) * 76 + idx * 29;
          let h = 0;
          if (theme === 'alpine_rock') {
            const tri = Math.abs(((wa * 0.11) % 2 + 2) % 2 - 1);
            h = tri * layer.amp * 1.35 + Math.abs(Math.sin(wa * 0.23)) * (layer.amp * 0.45);
          } else if (theme === 'valley_crag') {
            const vWall = Math.min(1.5, Math.abs(Math.sin(wa * 0.055)) * 1.6);
            h = vWall * layer.amp * 1.2 + Math.sin(wa * 0.28) * 9;
          } else if (theme === 'highland_ridge') {
            h = (Math.sin(wa * 0.045) * 0.5 + 0.5) * layer.amp * 0.85 + Math.cos(wa * 0.11) * 7;
          } else if (theme === 'deep_forest') {
            h = (Math.sin(wa * 0.06) * 0.55 + 0.55) * layer.amp + Math.abs(Math.sin(wa * 0.52)) * 6;
          } else if (theme === 'volcanic_oreum') {
            const dome = Math.pow(Math.max(0, Math.sin(wa * 0.065)), 1.6);
            h = dome * layer.amp * 1.25 + Math.cos(wa * 0.09) * 6;
          } else {
            h = (Math.sin(wa * 0.05) * 0.5 + 0.5) * layer.amp + Math.cos(wa * 0.12) * 8;
          }
          ctx.lineTo(x, horizonY - layer.baseOffset - h);
        }
        ctx.lineTo(W, horizonY + 26);
        ctx.closePath();
        ctx.fill();

        const m = s.mistBands[idx];
        if (m) {
          const my = horizonY - layer.baseOffset * 0.4 + idx * 8;
          const grad = ctx.createLinearGradient(0, my - 18, 0, my + 24);
          grad.addColorStop(0, `rgba(${mistRgb}, 0)`);
          grad.addColorStop(0.5, `rgba(${mistRgb}, ${m.alpha})`);
          grad.addColorStop(1, `rgba(${mistRgb}, 0)`);
          ctx.fillStyle = grad;
          ctx.fillRect(0, my - 18, W, 42);
        }
      });
    }

    // 4. Depth-Sorted Animals & Organic Grass/Reed/Shrub Occlusion Layers (far -> near by distance)
    const visionLimit = isThermalPass
      ? (s.thermalGear ? s.thermalGear.rangeMeters : 1000)
      : (s.isPractice ? 350 : s.isBird ? 300 : this.balance.visionAndDetection.baseNightVisionMeters);

    const visibleAnimals = s.animals
      .filter((a) => a.distance <= visionLimit || a.charging)
      .sort((a, b) => b.distance - a.distance);

    const deferredEyeshine = [];

    const drawOneAnimal = (a) => {
      const proj = this._projectAnimal(a);
      if (proj.screenX < -90 || proj.screenX > W + 90) return;
      if (isThermalPass && thermalTier >= 2 && a.trail.length > 1) {
        ctx.save();
        const footOff = a.spec.footOffset || 18;
        for (let t = 0; t < a.trail.length; t++) {
          const tr = a.trail[t];
          const tp = this._projectPoint(tr.yaw, tr.pitch, tr.distance, proj.isGroundAnchored, tr.altitude || 0, footOff);
          ctx.fillStyle = a.spec.thermalColor;
          ctx.globalAlpha = ((t + 1) / a.trail.length) * 0.34;
          ctx.beginPath();
          ctx.arc(tp.screenX, tp.screenY, Math.max(2.5, 5.5 * tp.scaleFactor), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
      const eyeInfo = this._drawAnimal(ctx, a, proj, isThermalPass, thermalTier);
      if (eyeInfo) deferredEyeshine.push(eyeInfo);
    };

    const drawFoliageTuft = (rd) => {
      const dist = rd.dist || 72;
      const parallax = dist < 60 ? 1.38 : dist < 105 ? 1.18 : 1.02;
      const relYaw = rd.yaw - s.aimYaw * parallax;
      if (Math.abs(relYaw) > fov * 0.78) return;
      const fgScale = clamp(92 / Math.max(26, dist), 0.38, 2.25);
      const spread = 1 + Math.max(0, fgScale - 0.85) * 0.42;
      const rx = W / 2 + (relYaw / (fov / 2)) * (W / 2) * spread;
      const ry = this._projectGroundY(dist);
      const swayX = (Math.sin(s.elapsed * 2.2 + rd.phase) * 7 + (s.windDir || 1) * 4) * fgScale;

      // 2.5D Real Transparent Foliage Layer (bush_low / silver_grass / fern_shrub) with root-anchored sway & zone tone matching
      const foliageImg = assets.getFoliage(rd.foliageId || 'bush_low');
      if (foliageImg) {
        const fw = Math.max(36, 76 * (rd.widthScale || 1.0) * fgScale * (s.isBird ? 0.72 : 1.0));
        const fh = fw * (foliageImg.naturalHeight / Math.max(1, foliageImg.naturalWidth));
        const distNormF = clamp((dist - 34) / 135, 0, 1);
        const distFade = isThermalPass ? 0.85 : clamp(0.96 - distNormF * 0.36, 0.56, 0.96);

        ctx.save();
        // Distance-coupled ground contact shadow beneath foliage
        const fShadowAlpha = isThermalPass ? 0.25 : clamp(0.46 - distNormF * 0.22, 0.20, 0.46);
        ctx.fillStyle = isThermalPass ? `rgba(10, 8, 32, ${fShadowAlpha})` : `rgba(0, 0, 0, ${fShadowAlpha})`;
        ctx.beginPath();
        ctx.ellipse(rx, ry, fw * (0.42 + distNormF * 0.08), Math.max(2.5, fh * 0.11), 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = distFade;
        // Root-anchored transform at (rx, ry): top sways smoothly with wind while base stays planted
        ctx.translate(rx, ry);
        const windAmp = 0.65 + (s.env?.weather?.windLevel ?? 0.35) * 0.9;
        const multiWave = Math.sin(s.elapsed * 1.85 + rd.phase) + Math.sin(s.elapsed * 3.6 + rd.phase * 1.7) * 0.32;
        const windSkew = clamp((multiWave * 0.048 + (s.windDir || 1) * 0.018) * windAmp, -0.11, 0.11);
        ctx.transform(1, 0, windSkew, 1, 0, 0);
        if (rd.flipX) ctx.scale(-1, 1);

        if (isThermalPass) {
          ctx.filter = 'brightness(0.42) contrast(1.25) hue-rotate(-35deg)';
        } else if (s.isBird) {
          ctx.filter = 'brightness(0.90) saturate(0.95)';
        } else {
          // Night Thermal OFF: zone-matched ground tone + aerial perspective distance attenuation
          const zoneTone = {
            alpine_rock: { hue: -8, sat: 0.68 },
            valley_crag: { hue: -14, sat: 0.72 },
            highland_ridge: { hue: -4, sat: 0.64 },
            deep_forest: { hue: 6, sat: 0.76 },
            volcanic_oreum: { hue: -12, sat: 0.62 }
          }[theme] || { hue: -6, sat: 0.68 };
          const fBright = clamp(0.58 - distNormF * 0.16, 0.42, 0.58);
          const fSat = clamp(zoneTone.sat * (1 - distNormF * 0.32), 0.38, 0.80);
          const fContrast = clamp(1.04 - distNormF * 0.22, 0.80, 1.04);
          ctx.filter = `brightness(${fBright.toFixed(2)}) saturate(${fSat.toFixed(2)}) contrast(${fContrast.toFixed(2)}) hue-rotate(${zoneTone.hue}deg)`;
        }
        ctx.drawImage(foliageImg, -fw / 2, -fh + 3, fw, fh);
        ctx.filter = 'none';
        ctx.restore();
        return;
      }

      // Procedural fallback multi-blade grass/reed tuft (only if foliage WebP not loaded)
      const blades = rd.blades || 5;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.strokeStyle = isThermalPass
        ? 'rgba(42, 34, 88, 0.68)'
        : s.isBird
          ? 'rgba(44, 78, 36, 0.74)'
          : dist < 65
            ? 'rgba(5, 11, 15, 0.88)'
            : 'rgba(11, 20, 26, 0.72)';
      ctx.lineWidth = Math.max(1.2, 1.8 * fgScale);
      for (let b = 0; b < blades; b++) {
        const frac = (b / Math.max(1, blades - 1)) - 0.5;
        const bx = rx + frac * 18 * fgScale;
        const bh = rd.h * (0.68 + (1 - Math.abs(frac)) * 0.42) * fgScale;
        const lean = frac * 16 * fgScale + swayX;
        ctx.beginPath();
        ctx.moveTo(bx, ry);
        ctx.quadraticCurveTo(bx + lean * 0.45, ry - bh * 0.55, bx + lean, ry - bh);
        ctx.stroke();
      }
      ctx.restore();
    };

    // Procedural fallback trees & rocks (only when hasBgImage === false)
    if (!hasBgImage) {
      visibleAnimals.filter((a) => a.distance > 165 && !a.charging).forEach(drawOneAnimal);

      s.rocks.forEach((rk) => {
        const relYaw = rk.yaw - s.aimYaw * 0.94;
        if (Math.abs(relYaw) > fov * 0.82) return;
        const depthScale = clamp(145 / Math.max(45, rk.dist || 140), 0.45, 2.0);
        const spread = 1 + Math.max(0, depthScale - 1) * 0.35;
        const rx = W / 2 + (relYaw / (fov / 2)) * (W / 2) * spread;
        const ry = horizonY + 10 + (depthScale - 0.6) * 26;
        const rw = rk.w * depthScale;
        const rh = rk.h * depthScale;
        ctx.fillStyle = isThermalPass ? 'rgba(24, 20, 58, 0.88)' : s.isBird ? '#4f5d52' : '#09121a';
        if (rk.isSnag) {
          ctx.strokeStyle = isThermalPass ? 'rgba(38, 32, 82, 0.9)' : '#0a141b';
          ctx.lineWidth = Math.max(2, 3.2 * depthScale);
          ctx.beginPath();
          ctx.moveTo(rx, ry + 8);
          ctx.lineTo(rx - 4 * depthScale, ry - rh);
          ctx.moveTo(rx - 2 * depthScale, ry - rh * 0.65);
          ctx.lineTo(rx + 14 * depthScale, ry - rh * 0.88);
          ctx.moveTo(rx - 3 * depthScale, ry - rh * 0.45);
          ctx.lineTo(rx - 16 * depthScale, ry - rh * 0.68);
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.moveTo(rx - rw * 0.55, ry + 10);
          ctx.lineTo(rx - rw * 0.3, ry - rh * 0.85);
          ctx.lineTo(rx + rw * 0.15, ry - rh);
          ctx.lineTo(rx + rw * 0.55, ry + 10);
          ctx.closePath();
          ctx.fill();
        }
      });

      s.midTrees.forEach((tr) => {
        const relYaw = tr.yaw - s.aimYaw * 0.96;
        if (Math.abs(relYaw) > fov * 0.82) return;
        const scale = clamp(145 / Math.max(52, tr.dist), 0.38, 2.05);
        const spread = 1 + Math.max(0, scale - 1) * 0.35;
        const tx = W / 2 + (relYaw / (fov / 2)) * (W / 2) * spread;
        const baseY = horizonY + 8 + (scale - 0.55) * 28;
        const h = tr.height * scale;
        const w = tr.width * scale;
        ctx.fillStyle = isThermalPass
          ? 'rgba(26, 22, 62, 0.84)'
          : s.isBird
            ? 'rgba(34, 68, 38, 0.86)'
            : 'rgba(5, 13, 18, 0.86)';

        if (tr.kind === 'broadleaf') {
          ctx.fillRect(tx - w * 0.08, baseY - h * 0.45, w * 0.16, h * 0.55);
          ctx.beginPath();
          ctx.arc(tx, baseY - h * 0.65, w * 0.58, 0, Math.PI * 2);
          ctx.arc(tx - w * 0.34, baseY - h * 0.48, w * 0.42, 0, Math.PI * 2);
          ctx.arc(tx + w * 0.34, baseY - h * 0.48, w * 0.42, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.moveTo(tx, baseY - h);
          ctx.lineTo(tx - w * 0.42, baseY - h * 0.42);
          ctx.lineTo(tx - w * 0.22, baseY - h * 0.45);
          ctx.lineTo(tx - w * 0.56, baseY + 10);
          ctx.lineTo(tx + w * 0.56, baseY + 10);
          ctx.lineTo(tx + w * 0.22, baseY - h * 0.45);
          ctx.lineTo(tx + w * 0.42, baseY - h * 0.42);
          ctx.closePath();
          ctx.fill();
        }
      });

      s.coverBushes.forEach((b) => {
        const relYaw = b.yaw - s.aimYaw * 1.28;
        if (Math.abs(relYaw) > fov * 0.78) return;
        const fgScale = clamp(86 / Math.max(30, b.dist || 80), 0.55, 2.35);
        const spread = 1 + Math.max(0, fgScale - 0.9) * 0.45;
        const bx = W / 2 + (relYaw / (fov / 2)) * (W / 2) * spread;
        const by = this._projectGroundY(b.dist || 80);
        ctx.fillStyle = isThermalPass
          ? 'rgba(18, 15, 44, 0.88)'
          : s.isBird
            ? 'rgba(32, 62, 28, 0.9)'
            : 'rgba(4, 10, 14, 0.92)';
        ctx.beginPath();
        ctx.ellipse(bx, by, b.width * 0.52 * fgScale, b.height * 0.42 * fgScale, 0, Math.PI, Math.PI * 2);
        ctx.fill();
      });
    }

    // True depth-sorted render queue: compare animal distance vs grass/reed/shrub distance
    // Skip night foliage sprites in daytime birdMode so orchard_day / riverside_day stay clean
    const queue = [];
    visibleAnimals.forEach((a) => {
      if (!hasBgImage && a.distance > 165 && !a.charging) return;
      queue.push({ kind: 'animal', dist: a.charging ? 20 : a.distance, item: a });
    });
    if (!s.isBird) {
      s.reeds.forEach((rd) => {
        queue.push({ kind: 'foliage', dist: rd.dist || 72, item: rd });
      });
    }
    queue.sort((a, b) => b.dist - a.dist);

    queue.forEach((entry) => {
      if (entry.kind === 'animal') {
        drawOneAnimal(entry.item);
      } else {
        drawFoliageTuft(entry.item);
      }
    });

    // Dust particles on ground plane
    s.dustParticles.forEach((dp) => {
      const p = this._projectPoint(dp.yaw, dp.pitch, dp.distance, true, 0, 2);
      ctx.fillStyle = isThermalPass ? `rgba(255, 190, 120, ${dp.life * 0.45})` : `rgba(180, 168, 150, ${dp.life * 0.55})`;
      ctx.beginPath();
      ctx.arc(p.screenX, p.screenY, dp.size * p.scaleFactor, 0, Math.PI * 2);
      ctx.fill();
    });

    // Draw deferred nocturnal eyeshine AFTER depth-sorted foliage so eyes glint subtly through dark grass/reeds
    if (!isThermalPass && deferredEyeshine.length > 0) {
      deferredEyeshine.forEach((e) => {
        ctx.save();
        ctx.globalAlpha = e.alpha;
        ctx.shadowColor = e.col;
        ctx.shadowBlur = 7;
        ctx.fillStyle = e.col;
        ctx.beginPath();
        ctx.arc(e.x - e.sep * 0.45, e.y, e.r, 0, Math.PI * 2);
        ctx.arc(e.x + e.sep * 0.45, e.y, e.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });
    }

    // Rain streaks overlay & fog/moonlight atmosphere modulation
    if (!isThermalPass && !s.isPractice && !s.isBird) {
      const skyBright = s.env?.moon?.skyBright || 0;
      if (skyBright < 0) {
        ctx.fillStyle = `rgba(0, 4, 10, ${Math.abs(skyBright)})`;
        ctx.fillRect(0, 0, W, H);
      } else if (skyBright > 0) {
        ctx.fillStyle = `rgba(170, 205, 240, ${skyBright * 0.25})`;
        ctx.fillRect(0, 0, W, horizonY);
      }
      const mistBoost = s.env?.weather?.mistBoost || 1.0;
      if (mistBoost > 1.2) {
        ctx.fillStyle = `rgba(${mistRgb}, ${(mistBoost - 1.0) * 0.14})`;
        ctx.fillRect(0, horizonY - 40, W, H - horizonY + 40);
      }
      const rainLv = s.env?.weather?.rainLevel || 0;
      if (rainLv > 0.1) {
        ctx.save();
        ctx.strokeStyle = `rgba(190, 218, 240, ${0.26 * rainLv})`;
        ctx.lineWidth = 1.1;
        s.rainDrops.forEach((d) => {
          const rx = d.x * W;
          const ry = d.y * H;
          ctx.beginPath();
          ctx.moveTo(rx, ry);
          ctx.lineTo(rx - 4, ry + d.len);
          ctx.stroke();
        });
        ctx.restore();
      }
    }

    if (isThermalPass) {
      ctx.fillStyle = 'rgba(255, 130, 30, 0.045)';
      for (let y = 0; y < H; y += 4) {
        ctx.fillRect(0, y, W, 1);
      }
      // Subtle animated FLIR thermal sensor micro-noise grain
      ctx.fillStyle = 'rgba(255, 220, 170, 0.06)';
      for (let n = 0; n < 28; n++) {
        const nx = Math.random() * W;
        const ny = Math.random() * H;
        ctx.fillRect(nx, ny, 2, 2);
      }
    }
  }

  _render() {
    const ctx = this.ctx;
    const s = this.session;
    const W = this.viewW;
    const H = this.viewH;
    if (!ctx || !s || W <= 0 || H <= 0) return;

    // Apply camera shake + restrained walking head-bob (damped in 2x zoom)
    ctx.save();
    try {
    let offsetX = 0;
    let offsetY = 0;
    if (s.shakeMag > 0.2) {
      offsetX += randRange(-s.shakeMag, s.shakeMag);
      offsetY += randRange(-s.shakeMag, s.shakeMag);
    }
    if (Math.abs(s.walkVel) > 0.05) {
      const bobMult = s.zoomed ? 0.32 : 1.0;
      offsetY += Math.sin(s.walkPhase * 2) * 3.8 * Math.abs(s.walkVel) * bobMult;
      offsetX += Math.cos(s.walkPhase) * 1.8 * Math.abs(s.walkVel) * bobMult;
    }
    if (offsetX !== 0 || offsetY !== 0) {
      ctx.translate(offsetX, offsetY);
    }

    const thermalActive = s.thermalOn && !s.isPractice && Boolean(s.thermalGear);
    const thermalTier = thermalActive ? s.thermalGear.tier : 0;

    if (thermalActive && s.thermalGear.maskMode === 'monocular') {
      // Tier 1: Normal night view outside + circular monocular thermal mask tracking reticle!
      this._renderSceneLayer(ctx, false, 0);

      const lensR = Math.min(W, H) * 0.31;
      const lx = W / 2 + s.reticleOffsetX;
      const ly = H / 2 + s.reticleOffsetY;
      ctx.save();
      ctx.beginPath();
      ctx.arc(lx, ly, lensR, 0, Math.PI * 2);
      ctx.clip();
      this._renderSceneLayer(ctx, true, 1);
      ctx.restore();

      // Monocular rim
      ctx.strokeStyle = 'rgba(255, 160, 60, 0.72)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(lx, ly, lensR, 0, Math.PI * 2);
      ctx.stroke();
    } else if (thermalActive) {
      // Tier 2 or Tier 3: Full-screen thermal
      this._renderSceneLayer(ctx, true, thermalTier);
    } else {
      // Standard Night or Practice
      this._renderSceneLayer(ctx, false, 0);
      if (!s.isPractice && !s.isBird) {
        // Deeper night peripheral vignette for suspenseful night-adaptation atmosphere
        const vig = ctx.createRadialGradient(W / 2, H / 2, W * 0.16, W / 2, H / 2, W * 0.76);
        vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
        vig.addColorStop(1, 'rgba(0, 3, 7, 0.84)');
        ctx.fillStyle = vig;
        ctx.fillRect(0, 0, W, H);

        // 0.25s post-muzzle-flash afterglow / dark-adaptation fade
        if (s.muzzleAfterglow > 0.005) {
          const agRatio = clamp(s.muzzleAfterglow / 0.25, 0, 1);
          const agGrad = ctx.createRadialGradient(W / 2, H * 0.62, W * 0.08, W / 2, H * 0.62, W * 0.85);
          agGrad.addColorStop(0, `rgba(255, 195, 110, ${agRatio * 0.14})`);
          agGrad.addColorStop(0.55, `rgba(18, 12, 8, ${agRatio * 0.26})`);
          agGrad.addColorStop(1, `rgba(0, 2, 5, ${agRatio * 0.42})`);
          ctx.fillStyle = agGrad;
          ctx.fillRect(0, 0, W, H);
        }
      }
    }

    // Edge motion speed streaks while advancing or retreating
    if (Math.abs(s.walkVel) > 0.14) {
      const alpha = Math.min(0.28, Math.abs(s.walkVel) * (s.zoomed ? 0.12 : 0.24));
      ctx.save();
      ctx.strokeStyle = thermalActive
        ? `rgba(255, 190, 110, ${alpha})`
        : `rgba(180, 220, 212, ${alpha})`;
      ctx.lineWidth = 1.4;
      const streakAngles = [-0.45, -0.22, 0.22, 0.45, Math.PI - 0.45, Math.PI - 0.22, Math.PI + 0.22, Math.PI + 0.45];
      const pulse = ((s.walkDepth * 0.12) % 1 + 1) % 1;
      streakAngles.forEach((ang, idx) => {
        const phase = (pulse + idx * 0.17) % 1;
        const rInner = Math.min(W, H) * (0.36 + phase * 0.16);
        const rOuter = rInner + 28 + phase * 22;
        ctx.beginPath();
        ctx.moveTo(W / 2 + Math.cos(ang) * rInner, H / 2 + Math.sin(ang) * rInner);
        ctx.lineTo(W / 2 + Math.cos(ang) * rOuter, H / 2 + Math.sin(ang) * rOuter);
        ctx.stroke();
      });
      ctx.restore();
    }

    // First-person weapon barrel silhouette, muzzle flash, 400ms smoke & right-ejecting shell casing
    this._drawWeaponAndMuzzle(ctx, W, H);

    // Bloodless impact particles (dirt/dry leaves on ground hit/miss, fluttering feathers on bird hit)
    if (s.impactParticles && s.impactParticles.length > 0) {
      s.impactParticles.forEach((p) => {
        const lifeRatio = clamp(p.life / Math.max(0.05, p.maxLife), 0, 1);
        ctx.save();
        ctx.globalAlpha = lifeRatio * (p.kind === 'feather' ? 0.92 : 0.85);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.angle);
        ctx.fillStyle = p.color;
        if (p.kind === 'feather') {
          ctx.beginPath();
          ctx.ellipse(0, 0, p.size * 1.45, p.size * 0.45, 0, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillRect(-p.size * 0.5, -p.size * 0.35, p.size, p.size * 0.7);
        }
        ctx.restore();
      });
    }

    // Reticle & Scope (follows 2D drag reticleOffset + sway + recoil)
    const sway = this._getSwayOffset();
    const cx = W / 2 + s.reticleOffsetX + sway.x + s.recoilX;
    const cy = H / 2 + s.reticleOffsetY + sway.y - s.recoilY;
    this._drawReticle(ctx, cx, cy, s.zoomed, thermalActive);

    // Impact hit-confirmation shock ring (visual compensation on iOS Safari + hitstop feedback)
    if (s.impactFlash && s.impactFlash.life > 0) {
      const p = 1 - s.impactFlash.life / 0.24;
      ctx.save();
      ctx.strokeStyle = s.impactFlash.color;
      ctx.globalAlpha = clamp(s.impactFlash.life / 0.24, 0, 1);
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(s.impactFlash.x, s.impactFlash.y, 12 + p * 26, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Floating combat text
    ctx.font = '700 13px "Noto Sans KR", sans-serif';
    ctx.textAlign = 'center';
    s.effects.forEach((ef) => {
      ctx.globalAlpha = clamp(ef.life, 0, 1);
      ctx.fillStyle = ef.color;
      ctx.fillText(ef.text, ef.x, ef.y);
    });
    ctx.globalAlpha = 1;
    } finally {
      ctx.restore();
    }
  }

  _drawWeaponAndMuzzle(ctx, W, H) {
    const s = this.session;
    const kickY = s.barrelKick * 22;
    const bx = W * 0.52 + s.recoilX * 0.4;
    const by = H - 72 + kickY;

    // Muzzle flash burst
    if (s.muzzleFlash > 0.02) {
      ctx.save();
      const fx = bx;
      const fy = by - 66;
      const r = 46 * s.muzzleFlash;
      const grad = ctx.createRadialGradient(fx, fy, 4, fx, fy, r);
      grad.addColorStop(0, `rgba(255, 252, 220, ${s.muzzleFlash})`);
      grad.addColorStop(0.45, `rgba(255, 165, 45, ${s.muzzleFlash * 0.85})`);
      grad.addColorStop(1, 'rgba(255, 80, 0, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(fx, fy, r, 0, Math.PI * 2);
      ctx.fill();

      // Directional sparks
      ctx.strokeStyle = `rgba(255, 230, 150, ${s.muzzleFlash})`;
      ctx.lineWidth = 2;
      s.muzzleSparks.forEach((sp) => {
        ctx.beginPath();
        ctx.moveTo(fx, fy);
        ctx.lineTo(fx + Math.cos(sp.angle) * sp.len * s.muzzleFlash, fy + Math.sin(sp.angle) * sp.len * s.muzzleFlash);
        ctx.stroke();
      });

      // Subtle screen flash + foreground terrain muzzle bounce reflection
      ctx.fillStyle = `rgba(255, 220, 130, ${s.muzzleFlash * 0.16})`;
      ctx.fillRect(0, 0, W, H);
      const bounceGrad = ctx.createRadialGradient(fx, H * 0.88, 12, fx, H * 0.88, W * 0.72);
      bounceGrad.addColorStop(0, `rgba(255, 196, 110, ${s.muzzleFlash * 0.24})`);
      bounceGrad.addColorStop(1, 'rgba(255, 160, 60, 0)');
      ctx.fillStyle = bounceGrad;
      ctx.fillRect(0, H * 0.55, W, H * 0.45);
      ctx.restore();
    }

    // 400ms translucent muzzle smoke puffs
    if (s.smokePuffs && s.smokePuffs.length > 0) {
      s.smokePuffs.forEach((p) => {
        const ratio = clamp(p.life / p.maxLife, 0, 1);
        ctx.save();
        const sg = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, p.r);
        sg.addColorStop(0, `rgba(215, 224, 232, ${p.alpha * ratio})`);
        sg.addColorStop(1, 'rgba(180, 194, 208, 0)');
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });
    }

    // Right-ejecting spent shell casings
    if (s.shellCasings && s.shellCasings.length > 0) {
      s.shellCasings.forEach((c) => {
        const ratio = clamp(c.life / c.maxLife, 0, 1);
        ctx.save();
        ctx.globalAlpha = Math.min(1, ratio * 1.4);
        ctx.translate(c.x, c.y);
        ctx.rotate(c.angle);
        if (c.isAirgun) {
          ctx.fillStyle = '#c8cfd6';
          ctx.fillRect(-3.5, -1.6, 7, 3.2);
        } else {
          // Shotgun hull (crimson tube + brass base)
          ctx.fillStyle = '#b6342a';
          ctx.fillRect(-7, -2.5, 9.5, 5);
          ctx.fillStyle = '#e0b854';
          ctx.fillRect(2.5, -2.6, 4.5, 5.2);
        }
        ctx.restore();
      });
    }

    // Minimal dark barrel silhouette (hidden when 2x scoped)
    if (!s.zoomed) {
      ctx.save();
      ctx.fillStyle = '#0c1218';
      ctx.strokeStyle = '#253545';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(bx - 11, H + 10);
      ctx.lineTo(bx - 6, by - 58);
      ctx.lineTo(bx + 6, by - 58);
      ctx.lineTo(bx + 14, H + 10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  _spawnDirtLeafBurst(x, y, count = 8) {
    const s = this.session;
    if (!s) return;
    const palette = ['#6b5742', '#4f4031', '#8a7356', '#5a6643', '#3b3228'];
    for (let i = 0; i < count; i++) {
      const life = randRange(0.42, 0.72);
      s.impactParticles.push({
        kind: 'dirt',
        x: x + randRange(-8, 8),
        y: y + randRange(-4, 4),
        vx: randRange(-110, 110),
        vy: randRange(-165, -55),
        size: randRange(3.2, 6.2),
        angle: randRange(0, Math.PI * 2),
        spin: randRange(-10, 10),
        color: palette[i % palette.length],
        life,
        maxLife: life
      });
    }
  }

  _spawnFeatherBurst(x, y, speciesId) {
    const s = this.session;
    if (!s) return;
    const palettes = {
      magpie: ['#edf2f7', '#263238', '#cfd8dc', '#1e272e'],
      male_pheasant: ['#b86d35', '#2e7d52', '#d4a14c', '#7a4420'],
      cormorant: ['#1d242b', '#2f3a44', '#3f4b56'],
      egret: ['#ffffff', '#eef4fa', '#dce7f2']
    };
    const pal = palettes[speciesId] || palettes.magpie;
    const count = Math.floor(randRange(5, 9));
    for (let i = 0; i < count; i++) {
      const life = randRange(0.85, 1.25);
      s.impactParticles.push({
        kind: 'feather',
        x: x + randRange(-10, 10),
        y: y + randRange(-10, 10),
        vx: randRange(-65, 65),
        vy: randRange(-45, 18),
        size: randRange(4.2, 6.8),
        angle: randRange(-0.5, 0.5),
        phase: randRange(0, Math.PI * 2),
        color: pal[i % pal.length],
        life,
        maxLife: life
      });
    }
  }

  _drawLeg(ctx, hx, hy, len, angle, width, color) {
    const kneeX = hx + Math.sin(angle) * (len * 0.55);
    const kneeY = hy + Math.cos(angle) * (len * 0.55);
    const footX = kneeX + Math.sin(angle * 0.65 - 0.12) * (len * 0.48);
    const footY = kneeY + Math.cos(angle * 0.65 - 0.12) * (len * 0.48);
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1.5, width);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.lineTo(kneeX, kneeY);
    ctx.lineTo(footX, footY);
    ctx.stroke();
  }

  _drawAnimal(ctx, a, proj, thermal, thermalTier) {
    if (!a || !a.spec || !proj || !Number.isFinite(proj.screenX) || !Number.isFinite(proj.screenY) || !Number.isFinite(proj.scaleFactor)) {
      return;
    }
    const { screenX: x, screenY: y } = proj;
    const sc = proj.scaleFactor * (a.isRare ? 1.22 : 1.0);
    const isMoving = a.pose === 'walk' || a.pose === 'flee' || a.pose === 'charge';
    const strideAmp = a.pose === 'charge' ? 0.62 : a.pose === 'flee' ? 0.55 : isMoving ? 0.34 : 0.03;

    // Speed-linked upward-only stride bounce (2~4px scaled) + idle breathing
    const speedRatio = clamp((a.spec.speedDegPerSec || 8) / 14, 0.4, 1.2);
    const rawBouncePx = a.pose === 'charge'
      ? 4.0
      : a.pose === 'flee'
        ? 3.8
        : a.birdState === 'landed'
          ? 3.4
          : clamp(2.0 + speedRatio * 1.6, 2.0, 3.8);
    const bounceY = isMoving ? -Math.abs(Math.sin(a.gaitPhase)) * rawBouncePx * clamp(sc, 0.55, 1.35) : 0;
    const headNod = isMoving ? Math.sin(a.gaitPhase * 2) * 1.8 * sc : Math.sin(a.phase * 0.7) * 1.2 * sc;
    const legA = Math.sin(a.gaitPhase) * strideAmp;
    const legB = Math.sin(a.gaitPhase + Math.PI) * strideAmp;

    // Diagonal depth foreshortening (side vs 3/4 view)
    const depthRatio = a.charging ? 0.55 : clamp(1 - Math.abs(a.velDist || 0) * 0.03, 0.78, 1.0);

    // Distance-coupled aerial perspective factor (0 = ~12m close, 1 = 270m+ far)
    const distNorm = clamp((a.distance - 14) / 256, 0, 1);

    // Expanded perspective-scaled soft ground contact shadow unified with proj.groundY
    // Hide contact shadow for airborne / flying birds (keep for night ground animals & landed birds)
    const alt = a.altitude || 0;
    const isAirborneEntity = Boolean(
      !proj.isGroundAnchored ||
      a.birdState === 'airborne' ||
      alt > 0 ||
      (this.session?.isBird && a.birdState !== 'landed' && a.birdState !== 'alert')
    );
    if (!isAirborneEntity) {
      const shadowY = proj.groundY;
      // Near targets: tighter/darker contact core; Far targets: softer/more diffused shadow
      const diffuseMult = 1 + distNorm * 0.22;
      const outerAlpha = thermal ? 0.26 : clamp(0.42 - distNorm * 0.22, 0.16, 0.42);
      const innerAlpha = thermal ? 0.32 : clamp(0.60 - distNorm * 0.32, 0.22, 0.60);
      const shadowRx = Math.max(10, (a.speciesId === 'boar' || a.speciesId === 'deer' ? 29 : 19) * sc * depthRatio * diffuseMult);
      const shadowRy = Math.max(3.0, 6.0 * sc * diffuseMult);
      ctx.save();
      ctx.fillStyle = thermal ? `rgba(10, 8, 34, ${outerAlpha})` : `rgba(0, 0, 0, ${outerAlpha})`;
      ctx.beginPath();
      ctx.ellipse(x, shadowY, shadowRx * 1.18, shadowRy * 1.22, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = thermal ? `rgba(8, 6, 26, ${innerAlpha})` : `rgba(0, 0, 0, ${innerAlpha})`;
      ctx.beginPath();
      ctx.ellipse(x, shadowY, shadowRx * 0.78, shadowRy * 0.72, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(x, y + bounceY);
    if (a.dir < 0 && !a.charging) ctx.scale(-1, 1);
    if (!a.charging && !a.spec.airborne) ctx.scale(depthRatio, 1);

    // Subtle forward pitch on walking/charging ground animals & idle chest breathing
    if (!a.spec.airborne) {
      if (a.charging) {
        // Low crouched forward-accelerating boar charge posture
        ctx.rotate(0.085);
        ctx.scale(1.08, 0.92);
      } else if (isMoving) {
        const pitchRad = (a.pose === 'flee' ? 0.045 : 0.026) * (0.65 + 0.35 * Math.sin(a.gaitPhase));
        ctx.rotate(pitchRad);
      } else {
        // Idle chest breathing scale
        const breath = Math.sin(a.phase * 1.65);
        ctx.scale(1 - breath * 0.012, 1 + breath * 0.022);
      }
    }

    // Distance-based atmospheric fog attenuation in non-thermal night view
    const distFogAlpha = thermal ? 0 : clamp((a.distance - 60) / 340, 0, 0.44);
    const coverAlpha = a.inCover && !thermal ? 0.56 : 1.0;
    ctx.globalAlpha = Math.max(0.28, coverAlpha * (1 - distFogAlpha));

    // 2.5D Sprite Layer (if placed in assets/sprites/ & manifest.json, else procedural Canvas fallback below)
    const spriteImg = assets.getSpriteFrame(a.speciesId, a.gaitPhase);
    if (spriteImg) {
      const widthScaleMap = {
        boar: 2.55,
        deer: 2.85,
        water_deer: 2.45,
        raccoon_dog: 2.35,
        leopard_cat: 2.4,
        badger: 2.3,
        magpie: 2.25,
        male_pheasant: 2.55,
        cormorant: 2.65
      };
      const wMult = widthScaleMap[a.speciesId] || 2.4;
      const spW = Math.max(28, a.spec.baseHitRadius * wMult * sc);
      const spH = spW * (spriteImg.naturalHeight / Math.max(1, spriteImg.naturalWidth));

      // Align sprite bottom edge flush with groundY for ground animals (zero floating/sinking!)
      const localBottomY = proj.isGroundAnchored && !a.spec.airborne
        ? (proj.groundY - y)
        : (spH * 0.5);
      const spTopLocalY = localBottomY - spH;
      const spCenterY = y + bounceY + spTopLocalY + spH * 0.5;

      const sRef = this.session;
      if (thermal) {
        ctx.filter = 'contrast(1.9) saturate(3.2) sepia(1) hue-rotate(-32deg) brightness(1.45)';
        ctx.shadowColor = a.spec.thermalColor;
        ctx.shadowBlur = thermalTier === 3 ? 22 : 14;
      } else if (sRef && !sRef.isBird && !sRef.isPractice) {
        // Aerial Perspective (Night Thermal OFF):
        // Near (~12~55m): crisp contrast + cool moonlight rim highlight
        // Far: reduced contrast & saturation + moonlight blue-gray mist attenuation
        const distBright = clamp(0.74 - distNorm * 0.26, 0.46, 0.74);
        const distSat = clamp(0.84 - distNorm * 0.42, 0.42, 0.84);
        const distContrast = clamp(1.08 - distNorm * 0.34, 0.72, 1.08);
        ctx.filter = `brightness(${distBright.toFixed(2)}) saturate(${distSat.toFixed(2)}) contrast(${distContrast.toFixed(2)}) hue-rotate(-5deg)`;
        if (a.distance < 78) {
          const rimStrength = clamp(1 - (a.distance - 12) / 66, 0.15, 0.42);
          ctx.shadowColor = `rgba(186, 218, 250, ${rimStrength.toFixed(2)})`;
          ctx.shadowBlur = 7;
          ctx.shadowOffsetY = -2;
        }
      }
      if (a.spec.airborne && a.birdState === 'airborne') {
        // Alternating glide vs active wingbeat scale/angle pulse
        const isFlapping = Math.sin(a.gaitPhase * 0.32) > -0.25 || a.fleeing;
        const wingPulseY = isFlapping ? (1 + Math.sin(a.gaitPhase * 2.1) * 0.15) : 0.94;
        const wingAngle = isFlapping ? Math.sin(a.gaitPhase * 1.8) * 0.13 : Math.sin(a.gaitPhase * 0.6) * 0.04;
        ctx.rotate(wingAngle);
        ctx.scale(1, wingPulseY);
      }
      ctx.drawImage(spriteImg, -spW / 2, spTopLocalY, spW, spH);
      ctx.filter = 'none';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;

      // Subtle cool mist/moonlight aerial haze glaze over distant night targets
      if (!thermal && sRef && !sRef.isBird && !sRef.isPractice && distNorm > 0.25) {
        const mistRgb = sRef.map?.mistRgb || '155, 184, 212';
        const hazeAlpha = clamp((distNorm - 0.25) * 0.34, 0, 0.26);
        ctx.fillStyle = `rgba(${mistRgb}, ${hazeAlpha.toFixed(2)})`;
        ctx.beginPath();
        ctx.ellipse(0, spTopLocalY + spH * 0.52, spW * 0.42, spH * 0.42, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Return calibrated nocturnal Eyeshine descriptor to render AFTER depth-sorted grass/reeds
      let eyeDescriptor = null;
      if (!thermal && sRef && !sRef.isPractice && !sRef.isBird && !a.charging && a.distance >= 40 && a.distance <= 130) {
        const spriteEyeNorm = {
          boar: { nx: 0.82, ny: 0.34, col: '#ffae42' },
          water_deer: { nx: 0.87, ny: 0.20, col: '#d6ff7a' },
          deer: { nx: 0.88, ny: 0.36, col: '#ffe07a' },
          raccoon_dog: { nx: 0.90, ny: 0.34, col: '#c9ff78' },
          leopard_cat: { nx: 0.91, ny: 0.23, col: '#ffe57f' },
          badger: { nx: 0.87, ny: 0.35, col: '#ffd26a' }
        };
        const em = spriteEyeNorm[a.speciesId];
        if (em) {
          const dirSign = a.dir < 0 ? -1 : 1;
          const eyeX = x + dirSign * (em.nx - 0.5) * spW * depthRatio;
          const eyeY = (y + bounceY + spTopLocalY) + em.ny * spH;
          const eyeSep = Math.max(2.0, 2.5 * sc);
          const flicker = 0.65 + 0.35 * Math.sin(sRef.elapsed * 3.4 + a.phase);
          const eyeR = clamp(1.35 * sc, 1.0, 2.1);
          eyeDescriptor = {
            x: eyeX,
            y: eyeY,
            sep: eyeSep,
            r: eyeR,
            col: em.col,
            alpha: clamp(flicker * (1 - (a.distance - 40) / 130), 0.3, 0.94)
          };
        }
      }

      if (thermal && thermalTier === 3) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(x, spCenterY, Math.max(16, a.spec.baseHitRadius * sc * 0.92), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      if (thermal || a.hp < a.maxHp || a.charging) {
        ctx.save();
        ctx.textAlign = 'center';
        const topLabelY = y + bounceY + spTopLocalY - 6;
        if (thermal) {
          ctx.font = '700 10px "JetBrains Mono", monospace';
          ctx.fillStyle = '#ffe082';
          ctx.fillText(`${Math.round(a.distance)}m`, x, topLabelY);
        }
        if (a.hp < a.maxHp || a.charging) {
          const bw = 38;
          ctx.fillStyle = 'rgba(0,0,0,0.7)';
          ctx.fillRect(x - bw / 2, topLabelY + 3, bw, 4);
          ctx.fillStyle = a.charging ? '#ff2a2a' : '#ff6b6b';
          ctx.fillRect(x - bw / 2, topLabelY + 3, bw * (a.hp / a.maxHp), 4);
        }
        ctx.restore();
      }
      return eyeDescriptor;
    }

    const fill = a.hitFlash > 0
      ? '#ff4d4d'
      : a.charging && !thermal
        ? '#7a2c22'
        : thermal
          ? a.spec.thermalColor
          : a.spec.color;
    const farLegColor = a.hitFlash > 0 ? '#cc3b3b' : thermal ? '#cc5500' : 'rgba(18, 16, 15, 0.85)';

    if (thermal) {
      ctx.shadowColor = a.spec.thermalColor;
      ctx.shadowBlur = thermalTier === 3 ? 22 : 14;
    }

    ctx.fillStyle = fill;

    if (a.speciesId === 'boar') {
      if (a.charging) {
        // Dramatic frontal charging boar silhouette
        this._drawLeg(ctx, -10 * sc, 9 * sc, 14 * sc, legA, 5 * sc, farLegColor);
        this._drawLeg(ctx, 10 * sc, 9 * sc, 14 * sc, legB, 5 * sc, fill);
        ctx.beginPath();
        ctx.ellipse(0, -1 * sc, 21 * sc, 17 * sc, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(0, 4 * sc, 13 * sc, 10 * sc, 0, 0, Math.PI * 2);
        ctx.fill();
        // Twin curving white tusks
        ctx.fillStyle = '#fff5d6';
        ctx.beginPath();
        ctx.moveTo(-11 * sc, 6 * sc);
        ctx.lineTo(-18 * sc, -3 * sc);
        ctx.lineTo(-9 * sc, 10 * sc);
        ctx.moveTo(11 * sc, 6 * sc);
        ctx.lineTo(18 * sc, -3 * sc);
        ctx.lineTo(9 * sc, 10 * sc);
        ctx.fill();
        // Glowing red eyes
        ctx.fillStyle = '#ff2a2a';
        ctx.beginPath();
        ctx.arc(-6 * sc, -2 * sc, 2.5 * sc, 0, Math.PI * 2);
        ctx.arc(6 * sc, -2 * sc, 2.5 * sc, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Far legs
        this._drawLeg(ctx, -15 * sc, 8 * sc, 14 * sc, legB, 4.5 * sc, farLegColor);
        this._drawLeg(ctx, 11 * sc, 8 * sc, 14 * sc, legA, 4.5 * sc, farLegColor);
        // Body
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.ellipse(0, 0, 26 * sc, 15 * sc, 0, 0, Math.PI * 2);
        ctx.fill();
        // Snout & head with nod
        ctx.beginPath();
        ctx.ellipse(24 * sc, 2 * sc + headNod, 11 * sc, 8 * sc, 0, 0, Math.PI * 2);
        ctx.fill();
        // Tail flick
        ctx.strokeStyle = fill;
        ctx.lineWidth = Math.max(1.5, 2.2 * sc);
        ctx.beginPath();
        ctx.moveTo(-25 * sc, -2 * sc);
        ctx.lineTo(-31 * sc, 2 * sc + Math.sin(a.gaitPhase * 2) * 3 * sc);
        ctx.stroke();
        // Near legs
        this._drawLeg(ctx, -12 * sc, 8 * sc, 14 * sc, legA, 5 * sc, fill);
        this._drawLeg(ctx, 14 * sc, 8 * sc, 14 * sc, legB, 5 * sc, fill);
        // Tusk
        ctx.fillStyle = '#fff5d6';
        ctx.beginPath();
        ctx.moveTo(30 * sc, 4 * sc + headNod);
        ctx.lineTo(36 * sc, -2 * sc + headNod);
        ctx.lineTo(31 * sc, 7 * sc + headNod);
        ctx.fill();
      }
    } else if (a.speciesId === 'water_deer') {
      // Water Deer (고라니): smaller compact build, NO antlers, low crouched posture, 4 articulated legs
      const crouchY = a.inCover ? 4.5 * sc : 2 * sc;
      this._drawLeg(ctx, -10 * sc, crouchY + 5 * sc, 14 * sc, legB, 2.8 * sc, farLegColor);
      this._drawLeg(ctx, 7 * sc, crouchY + 5 * sc, 14 * sc, legA, 2.8 * sc, farLegColor);
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.ellipse(0, crouchY, 16.5 * sc, 8.5 * sc, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(10 * sc, crouchY - 2 * sc);
      ctx.lineTo(20 * sc, crouchY - 13 * sc + headNod);
      ctx.lineTo(25 * sc, crouchY - 10 * sc + headNod);
      ctx.lineTo(15 * sc, crouchY + 3 * sc);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(19 * sc, crouchY - 16 * sc + headNod, 2.2 * sc, 4.2 * sc, -0.35, 0, Math.PI * 2);
      ctx.fill();
      this._drawLeg(ctx, -8 * sc, crouchY + 5 * sc, 14 * sc, legA, 3 * sc, fill);
      this._drawLeg(ctx, 9 * sc, crouchY + 5 * sc, 14 * sc, legB, 3 * sc, fill);
    } else if (a.speciesId === 'deer') {
      // Deer (사슴): larger upright frame, prominent white rump patch, large branching male antlers, 4 articulated legs
      this._drawLeg(ctx, -15 * sc, 7 * sc, 23 * sc, legB, 3.6 * sc, farLegColor);
      this._drawLeg(ctx, 11 * sc, 7 * sc, 23 * sc, legA, 3.6 * sc, farLegColor);
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.ellipse(0, -2 * sc, 25 * sc, 12.5 * sc, 0, 0, Math.PI * 2);
      ctx.fill();
      // Prominent white rump patch (엉덩이 흰털 반점)
      ctx.fillStyle = thermal ? '#fff9e6' : '#f1f5f9';
      ctx.beginPath();
      ctx.ellipse(-20 * sc, -3 * sc, 6.5 * sc, 8.5 * sc, 0.18, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = fill;
      // Tall upright neck & head
      ctx.beginPath();
      ctx.moveTo(14 * sc, -7 * sc);
      ctx.lineTo(25 * sc, -30 * sc + headNod);
      ctx.lineTo(34 * sc, -26 * sc + headNod);
      ctx.lineTo(21 * sc, 1 * sc);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(23 * sc, -33 * sc + headNod, 2.5 * sc, 5.5 * sc, -0.45, 0, Math.PI * 2);
      ctx.fill();
      // Near legs
      this._drawLeg(ctx, -12 * sc, 7 * sc, 23 * sc, legA, 4 * sc, fill);
      this._drawLeg(ctx, 14 * sc, 7 * sc, 23 * sc, legB, 4 * sc, fill);
      // Large branching male antlers (큰 가지뿔 실루엣)
      ctx.strokeStyle = thermal ? '#ffe082' : '#e6d3b3';
      ctx.lineWidth = Math.max(1.6, 2.6 * sc);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(25 * sc, -31 * sc + headNod);
      ctx.lineTo(21 * sc, -49 * sc + headNod);
      ctx.lineTo(14 * sc, -56 * sc + headNod);
      ctx.moveTo(22 * sc, -40 * sc + headNod);
      ctx.lineTo(12 * sc, -44 * sc + headNod);
      ctx.moveTo(21 * sc, -47 * sc + headNod);
      ctx.lineTo(27 * sc, -55 * sc + headNod);
      ctx.moveTo(27 * sc, -31 * sc + headNod);
      ctx.lineTo(33 * sc, -47 * sc + headNod);
      ctx.lineTo(40 * sc, -53 * sc + headNod);
      ctx.moveTo(31 * sc, -41 * sc + headNod);
      ctx.lineTo(41 * sc, -43 * sc + headNod);
      ctx.moveTo(33 * sc, -46 * sc + headNod);
      ctx.lineTo(31 * sc, -56 * sc + headNod);
      ctx.stroke();
    } else if (a.speciesId === 'raccoon_dog') {
      this._drawLeg(ctx, -10 * sc, 9 * sc, 10 * sc, legB, 3 * sc, farLegColor);
      this._drawLeg(ctx, 7 * sc, 9 * sc, 10 * sc, legA, 3 * sc, farLegColor);
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.ellipse(0, 2 * sc, 16 * sc, 10 * sc, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(16 * sc, -1 * sc + headNod, 7.5 * sc, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(-18 * sc, 1 * sc + Math.sin(a.gaitPhase) * 2 * sc, 9 * sc, 5 * sc, -0.25, 0, Math.PI * 2);
      ctx.fill();
      this._drawLeg(ctx, -8 * sc, 9 * sc, 10 * sc, legA, 3.4 * sc, fill);
      this._drawLeg(ctx, 9 * sc, 9 * sc, 10 * sc, legB, 3.4 * sc, fill);
      if (!thermal) {
        ctx.fillStyle = '#1b1b1b';
        ctx.beginPath();
        ctx.ellipse(19 * sc, -2 * sc + headNod, 3 * sc, 2 * sc, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (a.speciesId === 'leopard_cat') {
      this._drawLeg(ctx, -10 * sc, 7 * sc, 11 * sc, legB, 2.5 * sc, farLegColor);
      this._drawLeg(ctx, 8 * sc, 7 * sc, 11 * sc, legA, 2.5 * sc, farLegColor);
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.ellipse(0, 3 * sc, 15 * sc, 6.5 * sc, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(15 * sc, -2 * sc + headNod, 6 * sc, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(12 * sc, -6 * sc + headNod);
      ctx.lineTo(14 * sc, -13 * sc + headNod);
      ctx.lineTo(17 * sc, -7 * sc + headNod);
      ctx.fill();
      ctx.strokeStyle = fill;
      ctx.lineWidth = Math.max(2, 3.5 * sc);
      ctx.beginPath();
      ctx.moveTo(-14 * sc, 2 * sc);
      ctx.quadraticCurveTo(-24 * sc, -6 * sc + Math.sin(a.gaitPhase) * 4 * sc, -28 * sc, 3 * sc);
      ctx.stroke();
      this._drawLeg(ctx, -8 * sc, 7 * sc, 11 * sc, legA, 2.8 * sc, fill);
      this._drawLeg(ctx, 10 * sc, 7 * sc, 11 * sc, legB, 2.8 * sc, fill);
    } else if (a.speciesId === 'badger') {
      // Badger (오소리): low, stocky plump silhouette + iconic black-and-white striped face & back
      this._drawLeg(ctx, -11 * sc, 8 * sc, 7.5 * sc, legB, 3.2 * sc, farLegColor);
      this._drawLeg(ctx, 8 * sc, 8 * sc, 7.5 * sc, legA, 3.2 * sc, farLegColor);
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.ellipse(0, 3 * sc, 18.5 * sc, 9.5 * sc, 0, 0, Math.PI * 2);
      ctx.fill();
      // Pointed snout/head
      ctx.beginPath();
      ctx.ellipse(18 * sc, 4 * sc + headNod, 8 * sc, 5.2 * sc, 0.1, 0, Math.PI * 2);
      ctx.fill();
      // Distinctive black & white facial/dorsal stripes
      if (!thermal) {
        ctx.strokeStyle = '#eceff2';
        ctx.lineWidth = Math.max(1.5, 2.6 * sc);
        ctx.beginPath();
        ctx.moveTo(10 * sc, 1 * sc + headNod);
        ctx.lineTo(24 * sc, 2.5 * sc + headNod);
        ctx.stroke();
        ctx.strokeStyle = '#141518';
        ctx.lineWidth = Math.max(1.4, 2.2 * sc);
        ctx.beginPath();
        ctx.moveTo(12 * sc, 4.2 * sc + headNod);
        ctx.lineTo(23 * sc, 5 * sc + headNod);
        ctx.stroke();
      }
      this._drawLeg(ctx, -8 * sc, 8 * sc, 7.5 * sc, legA, 3.5 * sc, fill);
      this._drawLeg(ctx, 10 * sc, 8 * sc, 7.5 * sc, legB, 3.5 * sc, fill);
    } else if (a.speciesId === 'egret') {
      // Egret (백로 — Protected daytime wading/flying bird): graceful pure-white plumage, S-curved neck, yellow dagger beak, long dark legs
      const wingFlap = a.birdState === 'airborne' ? Math.sin(a.gaitPhase * 1.05) * 18 * sc : 0;
      const whiteFill = thermal ? a.spec.thermalColor : '#f4f8fc';
      ctx.fillStyle = whiteFill;
      ctx.beginPath();
      ctx.ellipse(0, 0, 14 * sc, 5.8 * sc, 0, 0, Math.PI * 2);
      ctx.fill();
      // Graceful S-curved white neck & head
      ctx.strokeStyle = whiteFill;
      ctx.lineWidth = Math.max(2, 3.6 * sc);
      ctx.beginPath();
      ctx.moveTo(10 * sc, -1 * sc);
      ctx.quadraticCurveTo(17 * sc, -9 * sc + headNod, 15 * sc, -16 * sc + headNod);
      ctx.quadraticCurveTo(14 * sc, -20 * sc + headNod, 20 * sc, -21 * sc + headNod);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(20 * sc, -21 * sc + headNod, 3.6 * sc, 0, Math.PI * 2);
      ctx.fill();
      // Pointed yellow-orange dagger beak
      ctx.strokeStyle = thermal ? '#ffe082' : '#f2b830';
      ctx.lineWidth = Math.max(1.4, 2.0 * sc);
      ctx.beginPath();
      ctx.moveTo(23 * sc, -21 * sc + headNod);
      ctx.lineTo(32 * sc, -20 * sc + headNod);
      ctx.stroke();
      if (a.birdState === 'airborne') {
        // Broad sweeping white wings + trailing long dark legs
        ctx.fillStyle = thermal ? a.spec.thermalColor : '#e8f0f7';
        ctx.beginPath();
        ctx.moveTo(-4 * sc, -1 * sc);
        ctx.lineTo(6 * sc, -22 * sc + wingFlap);
        ctx.lineTo(13 * sc, 0);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = thermal ? '#c9c2e8' : '#2a333b';
        ctx.lineWidth = Math.max(1.2, 1.8 * sc);
        ctx.beginPath();
        ctx.moveTo(-11 * sc, 2 * sc);
        ctx.lineTo(-28 * sc, 5 * sc);
        ctx.stroke();
      } else {
        this._drawLeg(ctx, -2 * sc, 5 * sc, 14 * sc, legA, 1.8 * sc, thermal ? a.spec.thermalColor : '#252d35');
        this._drawLeg(ctx, 3 * sc, 5 * sc, 14 * sc, legB, 1.8 * sc, thermal ? a.spec.thermalColor : '#252d35');
      }
    } else if (a.speciesId === 'cormorant') {
      // Cormorant (민물가마우지): sleek black plumage, long S-curved neck, hooked beak, low gliding/flapping wings
      const wingFlap = a.birdState === 'airborne' ? Math.sin(a.gaitPhase * 1.2) * 15 * sc : 0;
      ctx.fillStyle = thermal ? a.spec.thermalColor : '#161b20';
      ctx.beginPath();
      ctx.ellipse(0, 1 * sc, 15 * sc, 6.2 * sc, 0, 0, Math.PI * 2);
      ctx.fill();
      // Long S-curved neck & head
      ctx.strokeStyle = thermal ? a.spec.thermalColor : '#161b20';
      ctx.lineWidth = Math.max(2, 4.2 * sc);
      ctx.beginPath();
      ctx.moveTo(11 * sc, 0);
      ctx.quadraticCurveTo(18 * sc, -6 * sc + headNod, 22 * sc, -13 * sc + headNod);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(22 * sc, -13 * sc + headNod, 4 * sc, 0, Math.PI * 2);
      ctx.fill();
      // Hooked yellow-tinted beak
      ctx.strokeStyle = thermal ? '#ffe082' : '#d8b454';
      ctx.lineWidth = Math.max(1.4, 2.2 * sc);
      ctx.beginPath();
      ctx.moveTo(25 * sc, -13 * sc + headNod);
      ctx.lineTo(31 * sc, -12 * sc + headNod);
      ctx.lineTo(30 * sc, -9.5 * sc + headNod);
      ctx.stroke();
      // Broad dark wings when gliding/flying
      if (a.birdState === 'airborne') {
        ctx.fillStyle = thermal ? a.spec.thermalColor : '#101419';
        ctx.beginPath();
        ctx.moveTo(-4 * sc, -1 * sc);
        ctx.lineTo(6 * sc, -17 * sc + wingFlap);
        ctx.lineTo(13 * sc, 0);
        ctx.closePath();
        ctx.fill();
      } else {
        this._drawLeg(ctx, -3 * sc, 6 * sc, 8 * sc, legA, 2.2 * sc, thermal ? a.spec.thermalColor : '#2c333a');
        this._drawLeg(ctx, 3 * sc, 6 * sc, 8 * sc, legB, 2.2 * sc, thermal ? a.spec.thermalColor : '#2c333a');
      }
    } else if (a.speciesId === 'male_pheasant') {
      const wingFlap = a.birdState === 'airborne' ? Math.sin(a.gaitPhase * 1.4) * 14 * sc : 0;
      ctx.fillStyle = thermal ? a.spec.thermalColor : '#9c5a2b';
      ctx.beginPath();
      ctx.ellipse(0, 0, 14 * sc, 7.5 * sc, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = thermal ? a.spec.thermalColor : '#c7974e';
      ctx.lineWidth = Math.max(2, 3.2 * sc);
      ctx.beginPath();
      ctx.moveTo(-12 * sc, 1 * sc);
      ctx.lineTo(-34 * sc, -4 * sc + Math.sin(a.gaitPhase) * 2.5 * sc);
      ctx.stroke();
      ctx.fillStyle = thermal ? a.spec.thermalColor : '#1b6e44';
      ctx.beginPath();
      ctx.arc(14 * sc, -6 * sc + headNod, 5.5 * sc, 0, Math.PI * 2);
      ctx.fill();
      if (!thermal) {
        ctx.fillStyle = '#e53935';
        ctx.beginPath();
        ctx.arc(15.5 * sc, -6.5 * sc + headNod, 2.2 * sc, 0, Math.PI * 2);
        ctx.fill();
      }
      if (a.birdState === 'airborne') {
        ctx.fillStyle = thermal ? a.spec.thermalColor : '#7a4822';
        ctx.beginPath();
        ctx.moveTo(-2 * sc, -2 * sc);
        ctx.lineTo(6 * sc, -18 * sc + wingFlap);
        ctx.lineTo(12 * sc, -1 * sc);
        ctx.closePath();
        ctx.fill();
      } else {
        this._drawLeg(ctx, -3 * sc, 6 * sc, 9 * sc, legA, 2.2 * sc, thermal ? a.spec.thermalColor : '#5e4b3c');
        this._drawLeg(ctx, 3 * sc, 6 * sc, 9 * sc, legB, 2.2 * sc, thermal ? a.spec.thermalColor : '#5e4b3c');
      }
    } else {
      // Magpie (까치): landed hopping or airborne flapping
      const wingFlap = a.birdState === 'landed' || a.birdState === 'alert' ? 0 : Math.sin(a.gaitPhase * 1.6) * 12 * sc;
      ctx.beginPath();
      ctx.ellipse(0, 0, 10 * sc, 5 * sc, 0, 0, Math.PI * 2);
      ctx.fill();
      if (!thermal) {
        ctx.fillStyle = '#e8eef2';
        ctx.beginPath();
        ctx.ellipse(0, 2 * sc, 6 * sc, 3 * sc, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = fill;
      }
      ctx.beginPath();
      ctx.moveTo(-8 * sc, 0);
      ctx.lineTo(-22 * sc, -3 * sc + Math.sin(a.gaitPhase) * 2 * sc);
      ctx.lineTo(-20 * sc, 2 * sc);
      ctx.closePath();
      ctx.fill();
      if (a.birdState !== 'landed' && a.birdState !== 'alert') {
        ctx.beginPath();
        ctx.moveTo(-2 * sc, -2 * sc);
        ctx.lineTo(5 * sc, -15 * sc + wingFlap);
        ctx.lineTo(10 * sc, -1 * sc);
        ctx.closePath();
        ctx.fill();
      }
    }

    ctx.restore();

    // Eerie nocturnal Eyeshine reflection (Thermal OFF + Night + 40~130m, synced with groundAnchor & head — zero permit/species labels)
    const s = this.session;
    if (!thermal && s && !s.isPractice && !s.isBird && !a.charging && a.distance >= 40 && a.distance <= 130) {
      const headOffMap = {
        boar: { hx: 23, hy: 1 },
        water_deer: { hx: 20, hy: -12 },
        deer: { hx: 27, hy: -27 },
        raccoon_dog: { hx: 17, hy: -2 },
        leopard_cat: { hx: 16, hy: -3 },
        badger: { hx: 19, hy: 3 }
      };
      const ho = headOffMap[a.speciesId];
      if (ho) {
        const dirSign = a.dir < 0 ? -1 : 1;
        const eyeBaseX = x + dirSign * ho.hx * sc * depthRatio;
        const eyeBaseY = y + bounceY + ho.hy * sc + headNod;
        const eyeSep = Math.max(2.2, 2.8 * sc);
        const flicker = 0.65 + 0.35 * Math.sin(s.elapsed * 3.4 + a.phase);
        const eyeColors = {
          boar: '#ffae42',
          water_deer: '#d6ff7a',
          deer: '#ffe07a',
          raccoon_dog: '#c9ff78',
          leopard_cat: '#ffe57f',
          badger: '#ffd26a'
        };
        const eyeCol = eyeColors[a.speciesId] || '#ffe07a';
        const eyeR = clamp(1.35 * sc, 1.0, 2.1);

        ctx.save();
        ctx.globalAlpha = clamp(flicker * (1 - (a.distance - 40) / 130), 0.28, 0.92);
        ctx.shadowColor = eyeCol;
        ctx.shadowBlur = 7;
        ctx.fillStyle = eyeCol;
        ctx.beginPath();
        ctx.arc(eyeBaseX - eyeSep * 0.5, eyeBaseY, eyeR, 0, Math.PI * 2);
        ctx.arc(eyeBaseX + eyeSep * 0.5, eyeBaseY, eyeR, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // Tier 3 Thermal: high-contrast silhouette ring & distance tag centered directly on visual body anchor (x, y + bounceY)
    const anchorY = y + bounceY;
    if (thermal && thermalTier === 3) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(x, anchorY, Math.max(16, a.spec.baseHitRadius * sc * 0.88), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Distance tag ONLY on thermal (zero permit/species labels across all equipment)
    if (thermal || a.hp < a.maxHp || a.charging) {
      ctx.save();
      ctx.textAlign = 'center';
      if (thermal) {
        ctx.font = '700 10px "JetBrains Mono", monospace';
        ctx.fillStyle = '#ffe082';
        ctx.fillText(`${Math.round(a.distance)}m`, x, anchorY - Math.max(18, a.spec.baseHitRadius * sc * 0.92) - 5);
      }
      if (a.hp < a.maxHp || a.charging) {
        const bw = 38;
        ctx.fillStyle = 'rgba(0,0,0,0.7)';
        ctx.fillRect(x - bw / 2, anchorY - 20 * sc, bw, 4);
        ctx.fillStyle = a.charging ? '#ff2a2a' : '#ff6b6b';
        ctx.fillRect(x - bw / 2, anchorY - 20 * sc, bw * (a.hp / a.maxHp), 4);
      }
      ctx.restore();
    }
  }

  _drawReticle(ctx, cx, cy, zoomed, thermal) {
    const color = thermal ? 'rgba(255, 240, 180, 0.92)' : 'rgba(53, 208, 127, 0.9)';
    const r = zoomed ? 46 : 26;

    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = zoomed ? 1.8 : 1.5;

    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cx - r - 12, cy);
    ctx.lineTo(cx - 6, cy);
    ctx.moveTo(cx + 6, cy);
    ctx.lineTo(cx + r + 12, cy);
    ctx.moveTo(cx, cy - r - 12);
    ctx.lineTo(cx, cy - 6);
    ctx.moveTo(cx, cy + 6);
    ctx.lineTo(cx, cy + r + 12);
    ctx.stroke();

    ctx.fillStyle = '#ff5c5c';
    ctx.beginPath();
    ctx.arc(cx, cy, 2.3, 0, Math.PI * 2);
    ctx.fill();

    if (zoomed) {
      const grad = ctx.createRadialGradient(cx, cy, r * 1.4, cx, cy, Math.max(this.viewW, this.viewH) * 0.55);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, 'rgba(0,0,0,0.68)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, this.viewW, this.viewH);
    }
    ctx.restore();
  }

  _renderRadar() {
    const ctx = this.radarCtx;
    const s = this.session;
    const size = this.radarCanvas.width;
    const cx = size / 2;
    const cy = size / 2;
    const rad = size / 2 - 4;

    ctx.clearRect(0, 0, size, size);

    ctx.strokeStyle = 'rgba(53, 208, 127, 0.25)';
    ctx.lineWidth = 1;
    [0.33, 0.66, 1.0].forEach((k) => {
      ctx.beginPath();
      ctx.arc(cx, cy, rad * k, 0, Math.PI * 2);
      ctx.stroke();
    });

    const fovRad = ((s.zoomed ? 34 : 68) * Math.PI) / 180;
    ctx.fillStyle = 'rgba(53, 208, 127, 0.14)';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, rad, -Math.PI / 2 - fovRad / 2, -Math.PI / 2 + fovRad / 2);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = 'rgba(53, 208, 127, 0.65)';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(s.radarSweepAngle) * rad, cy + Math.sin(s.radarSweepAngle) * rad);
    ctx.stroke();

    const continuous = s.dogGear && s.dogGear.features.includes('continuous_track');
    const baseAlpha = continuous ? 0.92 : (s.dogGear ? Math.max(s.pingBlipAlpha, 0.3) : s.pingBlipAlpha);

    if (baseAlpha > 0.02) {
      const maxRadarDist = this.balance.visionAndDetection.radarMaxDisplayMeters;
      s.animals.forEach((a) => {
        const relAngle = ((a.yaw - s.aimYaw) * Math.PI) / 180 - Math.PI / 2;
        const r = clamp(a.distance / maxRadarDist, 0.12, 0.94) * rad;
        const bx = cx + Math.cos(relAngle) * r;
        const by = cy + Math.sin(relAngle) * r;

        ctx.fillStyle = a.charging
          ? '#ff2a2a'
          : a.speciesId === 'boar'
            ? `rgba(255, 106, 0, ${baseAlpha})`
            : a.speciesId === 'water_deer'
              ? `rgba(246, 183, 60, ${baseAlpha})`
              : `rgba(125, 224, 255, ${baseAlpha})`;
        ctx.beginPath();
        ctx.arc(bx, by, a.charging ? 4.2 : (s.dogGear ? 3.2 : 2.6), 0, Math.PI * 2);
        ctx.fill();
      });

      if (s.dogGear && s.nearestPingYaw !== null) {
        const dirAngle = ((s.nearestPingYaw - s.aimYaw) * Math.PI) / 180 - Math.PI / 2;
        const ax = cx + Math.cos(dirAngle) * (rad - 3);
        const ay = cy + Math.sin(dirAngle) * (rad - 3);
        ctx.fillStyle = '#79f2b2';
        ctx.beginPath();
        ctx.arc(ax, ay, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  finishSession(reason = 'timeout') {
    if (!this.running || !this.session) return;
    this.stop();

    const s = this.session;
    const captures = { ...s.captures };
    const animalsCfg = this.balance.animals;

    const normalBoarCount = Math.max(0, (captures.boar || 0) - (s.rareBoarCaptures || 0));
    const rareBoarRewardUnit = this.balance.economy.rareBoarReward || 350000;
    const captureReward = s.isPractice
      ? 0
      : s.isBird
        ? (captures.magpie || 0) * (this.balance.birdMode.rewards.magpie || 10000) +
          (captures.male_pheasant || 0) * (this.balance.birdMode.rewards.male_pheasant || 30000) +
          (captures.cormorant || 0) * (this.balance.birdMode.rewards.cormorant || 20000)
        : normalBoarCount * animalsCfg.boar.reward +
          (s.rareBoarCaptures || 0) * rareBoarRewardUnit +
          (captures.water_deer || 0) * animalsCfg.water_deer.reward;

    const observationBonusUnit = this.balance.economy.observationBonus || 30000;
    const observationBonusTotal = !s.isPractice ? (s.observedCount || 0) * observationBonusUnit : 0;

    // Dispatch fee requires at least 1 actual shot fired (prevents 0-shot dog-ping early-retreat farming)
    const hasActivity = s.shotsFired >= 1;
    const dispatchFeePaid = !s.isPractice && !s.isBird && hasActivity ? this.balance.economy.dispatchFee : 0;

    const unitPenalty = this.balance.economy.injuryPenalty || 50000;
    const maxInjuryCap = this.balance.economy.maxInjuryPenaltyPerSortie ?? 100000;
    const rawInjuryPenalty = s.isPractice || s.isBird ? 0 : s.injuries * unitPenalty;
    const injuryPenaltyTotal = Math.min(rawInjuryPenalty, maxInjuryCap);
    const injuryPenaltyCapped = rawInjuryPenalty > maxInjuryCap;

    const unitProtectedFine = this.balance.economy.protectedFine || 1000000;
    const protectedFineTotal = s.isPractice ? 0 : s.protectedKillCount * unitProtectedFine;

    const unitAmmoCost = s.isPractice || s.isBird ? 0 : Math.round(s.ammo.price / s.ammo.packSize);
    const ammoCostEstimate = s.shotsFired * unitAmmoCost;
    const maintenanceCost = !s.isPractice && !s.isBird && s.shotsFired >= 1
      ? (s.weapon.maintenanceCost || 0)
      : 0;

    const cashDelta = captureReward + observationBonusTotal + dispatchFeePaid - injuryPenaltyTotal - protectedFineTotal - maintenanceCost;
    const netProfit = cashDelta - ammoCostEstimate;

    const cashBefore = this.state.data.cash;
    const cashFloor = this.balance.economy.minCashFloor ?? 0;
    const cashFloored = !s.isPractice && (cashBefore + cashDelta < cashFloor);

    if (!s.isPractice && cashDelta !== 0) {
      this.state.addCash(cashDelta);
    }

    const totalCapturesCount = (captures.boar || 0) + (captures.water_deer || 0) + (captures.magpie || 0) + (captures.male_pheasant || 0) + (captures.cormorant || 0);
    const dailyOutcome = !s.isPractice
      ? this.state.recordSortieDaily({
          mapId: s.map?.id,
          shotsFired: s.shotsFired,
          totalCaptures: totalCapturesCount,
          protectedKillCount: s.protectedKillCount,
          observedCount: s.observedCount || 0
        })
      : { rewardsEarned: 0, completedTitles: [], streakDays: this.state.getDailyStatus().streakDays, streakUpdated: false };

    if (!s.isPractice) {
      this.state.data.missionsCompleted += 1;
      this.state.data.totalCaptures.boar += captures.boar || 0;
      this.state.data.totalCaptures.water_deer += captures.water_deer || 0;
      this.state.data.totalCaptures.magpie += captures.magpie || 0;
      this.state.data.totalCaptures.male_pheasant = (this.state.data.totalCaptures.male_pheasant || 0) + (captures.male_pheasant || 0);
      this.state.data.totalCaptures.cormorant = (this.state.data.totalCaptures.cormorant || 0) + (captures.cormorant || 0);
      this.state.save();
    }

    const rankOutcome = !s.isPractice
      ? this.state.recordSortieCareer({
          shotsFired: s.shotsFired,
          hits: s.hits,
          captures,
          protectedKillCount: s.protectedKillCount,
          netProfit: netProfit + (dailyOutcome.rewardsEarned || 0),
          observedProtected: s.observedProtected,
          rareBoarCaptures: s.rareBoarCaptures || 0,
          rareBoarSeen: s.rareBoarSeen || 0
        })
      : { rankBefore: this.state.getHunterRank(), rankAfter: this.state.getHunterRank(), changed: 0 };

    // Release heavy session arrays on completion so repeated 120~140s sorties never accumulate memory
    s.animals.length = 0;
    s.dustParticles.length = 0;
    if (s.smokePuffs) s.smokePuffs.length = 0;
    if (s.shellCasings) s.shellCasings.length = 0;
    if (s.impactParticles) s.impactParticles.length = 0;
    s.effects.length = 0;
    this.session = null;

    this.callbacks.onSettlement({
      reason,
      isPractice: s.isPractice,
      isBird: s.isBird,
      mapName: s.isPractice
        ? `${animalsCfg[s.practiceSpecies].name} 연습장`
        : s.isBird
          ? this.balance.birdMode.name
          : s.map.name,
      captures,
      captureReward,
      observedCount: s.observedCount || 0,
      observationBonusTotal,
      rareBoarCaptures: s.rareBoarCaptures || 0,
      dailyOutcome,
      envSummary: !s.isPractice && !s.isBird ? `${s.env.weather.label} · ${s.env.moon.label} · ${s.env.battery.label}` : null,
      shotsFired: s.shotsFired,
      hits: s.hits,
      detectionsRecorded: s.detectionsRecorded,
      hasActivity,
      dispatchFeePaid,
      injuries: s.injuries,
      rawInjuryPenalty,
      injuryPenaltyTotal,
      injuryPenaltyCapped,
      maxInjuryPenaltyPerSortie: maxInjuryCap,
      protectedCaptures: { ...s.protectedCaptures },
      protectedKillCount: s.protectedKillCount,
      unitProtectedFine,
      protectedFineTotal,
      cashFloored,
      rankOutcome,
      isDemoMode: this.state.isDemoMode,
      ammoName: s.isPractice ? '무료 연습탄' : s.isBird ? '공기총 납탄' : s.ammo.name,
      unitAmmoCost,
      ammoCostEstimate,
      maintenanceCost,
      totalCashEarned: cashDelta + (dailyOutcome.rewardsEarned || 0),
      netProfit: netProfit + (dailyOutcome.rewardsEarned || 0),
      newCash: this.state.data.cash
    });
  }
}
