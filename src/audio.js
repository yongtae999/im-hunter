// Dynamic Web Audio API sound engine for I'M HUNTER
// - Separate SFX and BGM/Ambience buses routed through Master DynamicsCompressor
// - Punchy 3-layer gunshots (low punch + crack noise + mountain echo) tuned for mobile/iPhone speakers
// - Mode-specific procedural ambience (night wind/crickets/tension drone vs daytime breeze/birds)
// - iOS Safari first-touch unlock + polyphony limiter

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.masterBus = null;
    this.sfxBus = null;
    this.bgmBus = null;
    this._unlocked = false;
    this._activeVoices = 0;
    this._maxVoices = 12;

    this.sfxVolume = 0.85;
    this.bgmVolume = 0.65;
    this.sfxMuted = false;
    this.bgmMuted = false;

    this._ambienceMode = null;
    this._ambienceTheme = 'alpine_rock';
    this._ambienceNodes = [];
    this._ambienceDroneGain = null;
    this._ambienceInterval = null;
    this._threatDucked = false;
    this._threatSubNodes = [];
    this._threatSubGain = null;
    this._introNodes = [];
    this._introGain = null;
    this._introPlaying = false;
    this._pausedByLifecycle = false;

    // Local SFX sample AudioBuffer cache (preloaded from ./assets/sfx/)
    this._sampleRaw = new Map();
    this._sampleBuffers = new Map();
    this._samplesPreloaded = false;
    this._sampleAssetVersion = '';

    this._bindSafariUnlock();
    this._bindLifecycleHandlers();
  }

  // Preload local CC0 gunshot/bolt-reload MP3 & daytime airgun WAV into ArrayBuffer/AudioBuffer cache
  async preloadSamples(version = '') {
    if (this._samplesPreloaded) return;
    this._samplesPreloaded = true;
    this._sampleAssetVersion = version || '';
    const q = version ? `?v=${encodeURIComponent(version)}` : '';
    const manifest = {
      rifle_shot_and_reload: `./assets/sfx/fs-149177-rifle-shot-and-reload.mp3${q}`,
      airgun_day: `./assets/sfx/airgun_day.wav${q}`
    };

    await Promise.all(Object.entries(manifest).map(async ([key, url]) => {
      try {
        const res = await fetch(url);
        if (!res.ok) return;
        const arrBuf = await res.arrayBuffer();
        this._sampleRaw.set(key, arrBuf);
        if (this.ctx) {
          await this._decodeSample(key, arrBuf);
        }
      } catch {
        // Fallback to procedural Web Audio synthesis on fetch/decode failure
      }
    }));
  }

  _sliceAudioBuffer(decoded, startSec, endSec, fadeSec = 0.008) {
    if (!this.ctx || !decoded) return null;
    const sr = decoded.sampleRate;
    const sIdx = Math.max(0, Math.floor(startSec * sr));
    const eIdx = Math.min(decoded.length, Math.floor(endSec * sr));
    const len = eIdx - sIdx;
    if (len < Math.floor(sr * 0.06)) return null;

    const chCount = decoded.numberOfChannels;
    const out = this.ctx.createBuffer(chCount, len, sr);
    const fadeSamples = Math.min(Math.floor(len * 0.15), Math.floor(fadeSec * sr));

    for (let ch = 0; ch < chCount; ch++) {
      const src = decoded.getChannelData(ch);
      const dst = out.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        let sample = src[sIdx + i];
        if (i < fadeSamples) {
          sample *= i / Math.max(1, fadeSamples);
        } else if (i > len - fadeSamples) {
          sample *= (len - i) / Math.max(1, fadeSamples);
        }
        dst[i] = sample;
      }
    }
    return out;
  }

  // Splits 1.5s CC0 recording (1: shot -> 2: short silence -> 3: bolt reload clack) by RMS silence valley
  _splitRifleShotAndReload(decoded) {
    const dur = decoded.duration || 1.52;
    const sr = decoded.sampleRate;
    const data = decoded.getChannelData(0);

    // Compute 15ms RMS energy windows to locate the quietest valley between shot (0..0.5s) and bolt reload (0.65..1.5s)
    const winSize = Math.max(64, Math.floor(sr * 0.015));
    const searchStart = Math.floor(Math.min(dur * 0.28, 0.35) * sr);
    const searchEnd = Math.floor(Math.min(dur * 0.72, 1.05) * sr);
    let minRms = Infinity;
    let valleySample = Math.floor(dur * 0.48 * sr);

    for (let pos = searchStart; pos < searchEnd - winSize; pos += Math.floor(winSize / 2)) {
      let sum = 0;
      for (let k = 0; k < winSize; k++) {
        const v = data[pos + k];
        sum += v * v;
      }
      const rms = Math.sqrt(sum / winSize);
      if (rms < minRms) {
        minRms = rms;
        valleySample = pos + Math.floor(winSize / 2);
      }
    }

    const splitSec = Math.max(0.28, Math.min(dur - 0.28, valleySample / sr));

    // Trim leading silence on Part 2 (bolt reload) so reload clack starts snappily
    let reloadStartSample = valleySample;
    const peakThreshold = 0.018;
    for (let i = valleySample; i < decoded.length - 1; i++) {
      if (Math.abs(data[i]) >= peakThreshold) {
        reloadStartSample = Math.max(valleySample, i - Math.floor(sr * 0.01));
        break;
      }
    }
    const reloadStartSec = Math.min(dur - 0.15, reloadStartSample / sr);

    const shotBuf = this._sliceAudioBuffer(decoded, 0, splitSec, 0.012);
    const reloadBuf = this._sliceAudioBuffer(decoded, reloadStartSec, dur, 0.008);

    if (shotBuf) {
      this._sampleBuffers.set('rifle_night', shotBuf);
      this._sampleBuffers.set('shotgun_night', shotBuf);
    }
    if (reloadBuf) {
      this._sampleBuffers.set('reload_mech', reloadBuf);
    }
  }

  async _decodeSample(key, arrBuf) {
    if (!this.ctx || !arrBuf) return;
    if (key === 'rifle_shot_and_reload' && this._sampleBuffers.has('rifle_night')) return;
    if (key !== 'rifle_shot_and_reload' && this._sampleBuffers.has(key)) return;
    try {
      const cloned = arrBuf.slice(0);
      const decoded = await this.ctx.decodeAudioData(cloned);
      if (key === 'rifle_shot_and_reload') {
        this._splitRifleShotAndReload(decoded);
      } else {
        this._sampleBuffers.set(key, decoded);
      }
    } catch {
      // Keep procedural fallback if decode fails
    }
  }

  _decodePendingSamples() {
    if (!this.ctx || this._sampleRaw.size === 0) return;
    this._sampleRaw.forEach((arrBuf, key) => {
      if (key === 'rifle_shot_and_reload') {
        if (!this._sampleBuffers.has('rifle_night')) this._decodeSample(key, arrBuf);
      } else if (!this._sampleBuffers.has(key)) {
        this._decodeSample(key, arrBuf);
      }
    });
  }

  _playSampleBuffer(key, baseGain = 0.92, pitchCenter = 1.0) {
    const buf = this._sampleBuffers.get(key);
    if (!buf || !this.ctx || !this.sfxBus) return false;
    try {
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      // ±5% micro-randomization on pitch & gain for natural acoustic variety
      const pitchJitter = pitchCenter * (0.95 + Math.random() * 0.1);
      const gainJitter = baseGain * (0.95 + Math.random() * 0.1);
      src.playbackRate.setValueAtTime(pitchJitter, now);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(gainJitter, now);
      src.connect(g).connect(this.sfxBus);
      src.start(now);
      return true;
    } catch {
      return false;
    }
  }

  applySettings({ sfxVolume, bgmVolume, sfxMuted, bgmMuted }) {
    if (typeof sfxVolume === 'number') this.sfxVolume = Math.max(0, Math.min(1, sfxVolume / 100));
    if (typeof bgmVolume === 'number') this.bgmVolume = Math.max(0, Math.min(1, bgmVolume / 100));
    if (typeof sfxMuted === 'boolean') this.sfxMuted = sfxMuted;
    if (typeof bgmMuted === 'boolean') this.bgmMuted = bgmMuted;
    this._syncBusGains();
  }

  _syncBusGains() {
    if (!this.ctx || !this.sfxBus || !this.bgmBus) return;
    try {
      const now = this.ctx.currentTime;
      const sfxVal = this.sfxMuted ? 0 : this.sfxVolume * 1.25;
      const baseBgm = this.bgmMuted ? 0 : this.bgmVolume * 0.55;
      const bgmVal = this._threatDucked ? baseBgm * 0.08 : baseBgm;
      this.sfxBus.gain.setTargetAtTime(sfxVal, now, 0.03);
      this.bgmBus.gain.setTargetAtTime(bgmVal, now, 0.06);
    } catch {}
  }

  // Momentary 0.4~0.8s eerie silence ducking right before boar charge or <50m threat, followed by sub-bass tension drone
  duckAmbienceForThreat(duckSec = 0.6) {
    try {
      const ctx = this._ensureContext();
      if (!ctx || !this.bgmBus || !this.sfxBus) return;
      const now = ctx.currentTime;
      const hold = Math.max(0.4, Math.min(0.8, duckSec));
      this._threatDucked = true;

      if (!this.bgmMuted && this.bgmVolume > 0.01) {
        this.bgmBus.gain.cancelScheduledValues(now);
        this.bgmBus.gain.setValueAtTime(Math.max(0.001, this.bgmBus.gain.value), now);
        this.bgmBus.gain.exponentialRampToValueAtTime(0.008, now + 0.08);
        this.bgmBus.gain.setValueAtTime(0.008, now + hold);
      }

      // Start low sub-bass tension drone after the brief silence beat
      if (!this.sfxMuted && this.sfxVolume > 0.01 && this._threatSubNodes.length === 0) {
        const subGain = ctx.createGain();
        subGain.gain.setValueAtTime(0.0001, now);
        subGain.gain.setValueAtTime(0.0001, now + hold * 0.72);
        subGain.gain.linearRampToValueAtTime(0.22, now + hold + 0.25);
        subGain.connect(this.sfxBus);
        this._threatSubGain = subGain;

        [42, 63].forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = idx === 0 ? 'sine' : 'triangle';
          osc.frequency.setValueAtTime(freq, now);
          g.gain.setValueAtTime(idx === 0 ? 0.8 : 0.28, now);
          osc.connect(g).connect(subGain);
          osc.start(now + hold * 0.68);
          this._threatSubNodes.push(osc);
        });
      }
    } catch {
      // Safe fallback for restricted Safari AudioContext states
    }
  }

  restoreAmbienceFromThreat() {
    if (!this._threatDucked && this._threatSubNodes.length === 0) return;
    this._threatDucked = false;
    try {
      if (this.ctx && this.bgmBus) {
        const now = this.ctx.currentTime;
        const target = this.bgmMuted ? 0 : this.bgmVolume * 0.55;
        this.bgmBus.gain.cancelScheduledValues(now);
        this.bgmBus.gain.setTargetAtTime(target, now, 0.35);
      }
      if (this.ctx && this._threatSubGain) {
        const now = this.ctx.currentTime;
        this._threatSubGain.gain.cancelScheduledValues(now);
        this._threatSubGain.gain.setValueAtTime(Math.max(0.001, this._threatSubGain.gain.value), now);
        this._threatSubGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);
      }
      const nodes = this._threatSubNodes;
      this._threatSubNodes = [];
      this._threatSubGain = null;
      setTimeout(() => {
        nodes.forEach((n) => {
          try { n.stop(); } catch {}
          try { n.disconnect(); } catch {}
        });
      }, 360);
    } catch {}
  }

  _initGraph(ctx) {
    if (this.masterBus) return this.masterBus;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.setValueAtTime(-12, ctx.currentTime);
    comp.knee.setValueAtTime(16, ctx.currentTime);
    comp.ratio.setValueAtTime(5, ctx.currentTime);
    comp.attack.setValueAtTime(0.003, ctx.currentTime);
    comp.release.setValueAtTime(0.16, ctx.currentTime);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(1.05, ctx.currentTime);

    this.sfxBus = ctx.createGain();
    this.bgmBus = ctx.createGain();

    this.sfxBus.connect(comp);
    this.bgmBus.connect(comp);
    comp.connect(masterGain).connect(ctx.destination);

    this.masterBus = comp;
    this._syncBusGains();
    return this.masterBus;
  }

  _bindSafariUnlock() {
    if (typeof window === 'undefined') return;
    const unlock = () => {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!this.ctx) this.ctx = new AudioCtx();
      this._initGraph(this.ctx);
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      if (this._unlocked) return;
      try {
        const silent = this.ctx.createBuffer(1, 1, 22050);
        const src = this.ctx.createBufferSource();
        src.buffer = silent;
        src.connect(this.masterBus);
        src.start(0);
        this._unlocked = true;
        this._decodePendingSamples();
        if (this._ambienceMode && this._ambienceNodes.length === 0) {
          const pendingMode = this._ambienceMode;
          const pendingTheme = this._ambienceTheme;
          this._ambienceMode = null;
          this.startAmbience(pendingMode, pendingTheme);
        }
      } catch {
        // Retry on next gesture
      }
    };
    ['touchstart', 'touchend', 'pointerdown', 'click'].forEach((evt) => {
      window.addEventListener(evt, unlock, { passive: true });
    });
  }

  // iOS Safari background/foreground lifecycle safety: suspend cleanly on hide, resume without duplicate ambience
  _bindLifecycleHandlers() {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    const handleSuspend = () => {
      if (!this.ctx) return;
      this._pausedByLifecycle = true;
      if (this.ctx.state === 'running') {
        this.ctx.suspend().catch(() => {});
      }
    };
    const handleResume = () => {
      if (!this.ctx || !this._unlocked) return;
      this._pausedByLifecycle = false;
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().then(() => {
          this._syncBusGains();
          // Restart ambience only if it was requested and no active nodes remain
          if (this._ambienceMode && this._ambienceNodes.length === 0) {
            const mode = this._ambienceMode;
            const theme = this._ambienceTheme;
            this._ambienceMode = null;
            this.startAmbience(mode, theme);
          }
        }).catch(() => {});
      }
    };

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) handleSuspend();
      else handleResume();
    });
    window.addEventListener('pagehide', handleSuspend);
    window.addEventListener('pageshow', (e) => {
      if (e.persisted || !document.hidden) handleResume();
    });
  }

  _ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    this._initGraph(this.ctx);
    if (this.ctx.state === 'suspended') {
      try {
        const res = this.ctx.resume();
        if (res && typeof res.catch === 'function') res.catch(() => {});
      } catch {}
    }
    return this.ctx;
  }

  _canPlaySfx() {
    return !this.sfxMuted && this.sfxVolume > 0.005;
  }

  _reserveVoice(durationSec, priority = false) {
    if (!priority && this._activeVoices >= this._maxVoices) return false;
    this._activeVoices += 1;
    setTimeout(() => {
      this._activeVoices = Math.max(0, this._activeVoices - 1);
    }, Math.max(60, Math.ceil(durationSec * 1000)));
    return true;
  }

  _distAttenuation(distanceMeters = 100) {
    const safeD = Number.isFinite(distanceMeters) ? distanceMeters : 100;
    const d = Math.max(20, Math.min(800, safeD));
    return Math.max(0.22, Math.min(1.0, 1.0 - (d - 35) / 500));
  }

  // Creates a spatial audio destination chain: distance lowpass filter -> distance gain -> StereoPannerNode -> sfxBus
  _createSpatialChain(ctx, pan = 0, distanceMeters = 100) {
    if (!ctx || !this.sfxBus) return null;
    const now = ctx.currentTime;
    const safeDist = Number.isFinite(distanceMeters) ? distanceMeters : 100;
    const atten = this._distAttenuation(safeDist);
    const clampedPan = Math.max(-0.92, Math.min(0.92, Number.isFinite(pan) ? pan : 0));

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    // Farther sounds lose high-frequency crispness
    const cutoff = Math.max(650, Math.min(5200, 4400 - (Math.max(20, safeDist) - 30) * 8.5));
    lp.frequency.setValueAtTime(cutoff, now);

    const g = ctx.createGain();
    g.gain.setValueAtTime(atten, now);

    try {
      if (typeof ctx.createStereoPanner === 'function') {
        const panner = ctx.createStereoPanner();
        panner.pan.setValueAtTime(clampedPan, now);
        lp.connect(g).connect(panner).connect(this.sfxBus);
        return lp;
      }
    } catch {
      // Fallback to mono sfxBus if StereoPannerNode is unavailable or throws on older WebKit
    }
    lp.connect(g).connect(this.sfxBus);
    return lp;
  }

  _createNoiseBuffer(ctx, durationSec, decayPower = 2.2) {
    const bufferSize = Math.max(64, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufferSize, decayPower);
    }
    return buffer;
  }

  // --- BGM & Zone-Specific Ambience (with dynamic weather rain/wind boost) ---
  startAmbience(mode = 'night', zoneTheme = 'alpine_rock', envCond = null) {
    const envKey = envCond ? `${envCond.weather?.id || 'clear'}:${envCond.moon?.id || 'half'}` : 'default';
    if (this._ambienceMode === mode && this._ambienceTheme === zoneTheme && this._ambienceEnvKey === envKey && this._ambienceNodes.length > 0) return;
    this.stopAmbience();
    this._ambienceMode = mode;
    this._ambienceTheme = zoneTheme || 'alpine_rock';
    this._ambienceEnvKey = envKey;
    this._ambienceEnv = envCond;

    if (!this._unlocked && !this.ctx) return; // Will auto-start on first user touch
    const ctx = this._ensureContext();
    if (!ctx || !this.bgmBus) return;
    const now = ctx.currentTime;

    const windBoost = envCond?.weather?.windLevel ? (0.75 + envCond.weather.windLevel * 0.75) : 1.0;
    const rainLevel = envCond?.weather?.rainLevel || 0;

    // Continuous filtered wind bed (looped 3s brown/pink noise buffer)
    const windBuf = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const wData = windBuf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < wData.length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.04 * white) / 1.04;
      wData[i] = last * 2.8;
    }

    const windSrc = ctx.createBufferSource();
    windSrc.buffer = windBuf;
    windSrc.loop = true;

    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    const windFreqMap = {
      alpine_rock: 340,
      valley_crag: 260,
      highland_ridge: 540,
      deep_forest: 230,
      volcanic_oreum: 310
    };
    windFilter.frequency.setValueAtTime(mode === 'night' ? (windFreqMap[zoneTheme] || 280) * (0.9 + windBoost * 0.15) : 480, now);
    windFilter.Q.setValueAtTime(zoneTheme === 'highland_ridge' ? 1.8 : 1.2, now);

    const windGain = ctx.createGain();
    windGain.gain.setValueAtTime((mode === 'night' ? (zoneTheme === 'highland_ridge' ? 0.28 : 0.22) : 0.16) * windBoost, now);

    windSrc.connect(windFilter).connect(windGain).connect(this.bgmBus);
    windSrc.start(now);
    this._ambienceNodes.push(windSrc);

    // Procedural Rain Ambience Bed when weather === 'rain'
    if (mode === 'night' && rainLevel > 0.1) {
      const rainSrc = ctx.createBufferSource();
      rainSrc.buffer = this._createNoiseBuffer(ctx, 2.8, 0.02);
      rainSrc.loop = true;
      const rainHp = ctx.createBiquadFilter();
      rainHp.type = 'bandpass';
      rainHp.frequency.setValueAtTime(2400, now);
      rainHp.Q.setValueAtTime(0.65, now);
      const rainGain = ctx.createGain();
      rainGain.gain.setValueAtTime(0.15 * rainLevel, now);
      rainSrc.connect(rainHp).connect(rainGain).connect(this.bgmBus);
      rainSrc.start(now);
      this._ambienceNodes.push(rainSrc);
    }

    if (mode === 'lobby') {
      // Subtle dark atmospheric lobby pad (smoothly fades in on opening crossfade)
      const lobbyGain = ctx.createGain();
      lobbyGain.gain.setValueAtTime(0.001, now);
      lobbyGain.gain.linearRampToValueAtTime(1.0, now + 0.75);
      lobbyGain.connect(this.bgmBus);
      [65.41, 98.0, 130.81].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = idx === 0 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(freq, now);
        g.gain.setValueAtTime(idx === 0 ? 0.11 : idx === 1 ? 0.045 : 0.025, now);
        osc.connect(g).connect(lobbyGain);
        osc.start(now);
        this._ambienceNodes.push(osc);
      });
    } else if (mode === 'night') {
      // Low eerie night tension drone (55Hz + 82.4Hz subtle harmonic) with dynamic intensity gain
      const droneBus = ctx.createGain();
      droneBus.gain.setValueAtTime(1.0, now);
      droneBus.connect(this.bgmBus);
      this._ambienceDroneGain = droneBus;

      [55, 82.4].forEach((freq, idx) => {
        const drone = ctx.createOscillator();
        const dg = ctx.createGain();
        drone.type = idx === 0 ? 'sine' : 'triangle';
        drone.frequency.setValueAtTime(freq, now);
        dg.gain.setValueAtTime(idx === 0 ? 0.13 : 0.045, now);
        drone.connect(dg).connect(droneBus);
        drone.start(now);
        this._ambienceNodes.push(drone);
      });

      // Zone-specific continuous bed: Chiaksan valley stream water / Taebaeksan silver-grass rustle
      if (zoneTheme === 'valley_crag') {
        const streamSrc = ctx.createBufferSource();
        streamSrc.buffer = this._createNoiseBuffer(ctx, 3.0, 0.05);
        streamSrc.loop = true;
        const streamBp = ctx.createBiquadFilter();
        streamBp.type = 'bandpass';
        streamBp.frequency.setValueAtTime(1150, now);
        streamBp.Q.setValueAtTime(0.85, now);
        const streamGain = ctx.createGain();
        streamGain.gain.setValueAtTime(0.11, now);
        streamSrc.connect(streamBp).connect(streamGain).connect(this.bgmBus);
        streamSrc.start(now);
        this._ambienceNodes.push(streamSrc);
      } else if (zoneTheme === 'highland_ridge') {
        const grassSrc = ctx.createBufferSource();
        grassSrc.buffer = this._createNoiseBuffer(ctx, 2.5, 0.08);
        grassSrc.loop = true;
        const grassBp = ctx.createBiquadFilter();
        grassBp.type = 'bandpass';
        grassBp.frequency.setValueAtTime(2200, now);
        grassBp.Q.setValueAtTime(1.6, now);
        const grassGain = ctx.createGain();
        grassGain.gain.setValueAtTime(0.065, now);
        grassSrc.connect(grassBp).connect(grassGain).connect(this.bgmBus);
        grassSrc.start(now);
        this._ambienceNodes.push(grassSrc);
      }

      // Zone-specific periodic ambient events (crickets, distant owl, ridge gust, volcanic rumble)
      this._ambienceInterval = setInterval(() => {
        if (this.bgmMuted || this.bgmVolume <= 0.01 || !this.ctx || this.ctx.state !== 'running') return;
        const t = this.ctx.currentTime;
        if (zoneTheme === 'deep_forest') {
          // Jirisan: dense night crickets + periodic distant owl hoot
          if (Math.random() < 0.36) {
            // Distant owl "hoo-hooo"
            [0, 0.36].forEach((off, idx) => {
              const owl = this.ctx.createOscillator();
              const og = this.ctx.createGain();
              owl.type = 'sine';
              owl.frequency.setValueAtTime(idx === 0 ? 410 : 350, t + off);
              owl.frequency.exponentialRampToValueAtTime(idx === 0 ? 375 : 310, t + off + (idx === 0 ? 0.22 : 0.45));
              og.gain.setValueAtTime(0.001, t + off);
              og.gain.linearRampToValueAtTime(0.055, t + off + 0.05);
              og.gain.exponentialRampToValueAtTime(0.0008, t + off + (idx === 0 ? 0.24 : 0.48));
              owl.connect(og).connect(this.bgmBus);
              owl.start(t + off);
              owl.stop(t + off + 0.52);
            });
          } else {
            [0, 0.08, 0.16, 0.24].forEach((off) => {
              const osc = this.ctx.createOscillator();
              const g = this.ctx.createGain();
              osc.type = 'sine';
              osc.frequency.setValueAtTime(4250 + Math.random() * 240, t + off);
              g.gain.setValueAtTime(0.032, t + off);
              g.gain.exponentialRampToValueAtTime(0.0005, t + off + 0.05);
              osc.connect(g).connect(this.bgmBus);
              osc.start(t + off);
              osc.stop(t + off + 0.055);
            });
          }
        } else if (zoneTheme === 'alpine_rock' || zoneTheme === 'volcanic_oreum') {
          // High ridge sweeping wind gust
          const gust = this.ctx.createBufferSource();
          gust.buffer = this._createNoiseBuffer(this.ctx, 1.4, 0.65);
          const gbp = this.ctx.createBiquadFilter();
          gbp.type = 'bandpass';
          gbp.frequency.setValueAtTime(zoneTheme === 'alpine_rock' ? 520 : 340, t);
          gbp.frequency.exponentialRampToValueAtTime(zoneTheme === 'alpine_rock' ? 240 : 180, t + 1.3);
          gbp.Q.setValueAtTime(2.4, t);
          const gg = this.ctx.createGain();
          gg.gain.setValueAtTime(0.001, t);
          gg.gain.linearRampToValueAtTime(0.1, t + 0.45);
          gg.gain.exponentialRampToValueAtTime(0.001, t + 1.38);
          gust.connect(gbp).connect(gg).connect(this.bgmBus);
          gust.start(t);
        } else {
          // Standard night crickets
          [0, 0.09, 0.18].forEach((off) => {
            const osc = this.ctx.createOscillator();
            const g = this.ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(4100 + Math.random() * 260, t + off);
            g.gain.setValueAtTime(0.024, t + off);
            g.gain.exponentialRampToValueAtTime(0.0005, t + off + 0.055);
            osc.connect(g).connect(this.bgmBus);
            osc.start(t + off);
            osc.stop(t + off + 0.06);
          });
        }
      }, 3400);
    } else if (mode === 'day') {
      // Light daytime warm pad + periodic varied bird chirps
      const pad = ctx.createOscillator();
      const pg = ctx.createGain();
      pad.type = 'sine';
      pad.frequency.setValueAtTime(196, now);
      pg.gain.setValueAtTime(0.045, now);
      pad.connect(pg).connect(this.bgmBus);
      pad.start(now);
      this._ambienceNodes.push(pad);

      this._ambienceInterval = setInterval(() => {
        if (this.bgmMuted || this.bgmVolume <= 0.01 || !this.ctx || this.ctx.state !== 'running') return;
        const t = this.ctx.currentTime;
        const baseF = 2400 + Math.random() * 1000;
        [0, 0.13, 0.27].forEach((off, idx) => {
          if (idx === 2 && Math.random() < 0.45) return;
          const osc = this.ctx.createOscillator();
          const g = this.ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(baseF, t + off);
          osc.frequency.exponentialRampToValueAtTime(baseF * (idx % 2 === 0 ? 1.28 : 0.84), t + off + 0.085);
          g.gain.setValueAtTime(0.04, t + off);
          g.gain.exponentialRampToValueAtTime(0.0008, t + off + 0.095);
          osc.connect(g).connect(this.bgmBus);
          osc.start(t + off);
          osc.stop(t + off + 0.105);
        });
      }, 2600);
    }
  }

  setAmbienceIntensity(intensity = 0) {
    if (!this.ctx || !this._ambienceDroneGain) return;
    const clamped = Math.max(0, Math.min(1, intensity));
    this._ambienceDroneGain.gain.setTargetAtTime(1.0 + clamped * 1.15, this.ctx.currentTime, 0.25);
  }

  // 3.8s multi-layer cinematic opening sound intro:
  // Sub-bass drone + wind pad -> thermal scan sweep -> low impact + bolt rack + mountain echo
  playOpeningIntro() {
    if (this._introPlaying) return;
    const ctx = this._ensureContext();
    if (!ctx || !this.bgmBus || !this.sfxBus) return;
    this._introPlaying = true;
    this._introNodes = [];
    const now = ctx.currentTime;

    const introBgmGain = ctx.createGain();
    introBgmGain.gain.setValueAtTime(0.001, now);
    introBgmGain.gain.linearRampToValueAtTime(1.0, now + 0.65);
    introBgmGain.gain.setValueAtTime(1.0, now + 2.95);
    introBgmGain.gain.exponentialRampToValueAtTime(0.001, now + 3.85);
    introBgmGain.connect(this.bgmBus);

    const introSfxGain = ctx.createGain();
    introSfxGain.gain.setValueAtTime(1.0, now);
    introSfxGain.gain.setValueAtTime(1.0, now + 3.2);
    introSfxGain.gain.exponentialRampToValueAtTime(0.001, now + 3.9);
    introSfxGain.connect(this.sfxBus);

    this._introGain = { bgm: introBgmGain, sfx: introSfxGain };

    // Layer 1: Mountain wind pad + deep sub-bass & mid-range harmonic bed (0.0s ~ 3.9s)
    const wind = ctx.createBufferSource();
    wind.buffer = this._createNoiseBuffer(ctx, 3.9, 0.35);
    const wFilter = ctx.createBiquadFilter();
    wFilter.type = 'bandpass';
    wFilter.frequency.setValueAtTime(220, now);
    wFilter.frequency.linearRampToValueAtTime(520, now + 2.2);
    wFilter.frequency.linearRampToValueAtTime(300, now + 3.8);
    wFilter.Q.setValueAtTime(1.4, now);
    const wg = ctx.createGain();
    wg.gain.setValueAtTime(0.38, now);
    wind.connect(wFilter).connect(wg).connect(introBgmGain);
    wind.start(now);
    this._introNodes.push(wind);

    // Sub-bass + warm mid-range harmonics (audible & rich on mobile speakers)
    [
      { freq: 48, type: 'sine', vol: 0.28 },
      { freq: 72, type: 'triangle', vol: 0.12 },
      { freq: 146.83, type: 'triangle', vol: 0.09 },
      { freq: 220.0, type: 'sine', vol: 0.065 },
      { freq: 293.66, type: 'sine', vol: 0.04 }
    ].forEach((h) => {
      const drone = ctx.createOscillator();
      const dg = ctx.createGain();
      drone.type = h.type;
      drone.frequency.setValueAtTime(h.freq, now);
      dg.gain.setValueAtTime(0.001, now);
      dg.gain.linearRampToValueAtTime(h.vol, now + 0.7);
      dg.gain.setValueAtTime(h.vol, now + 3.0);
      dg.gain.exponentialRampToValueAtTime(0.001, now + 3.9);
      drone.connect(dg).connect(introBgmGain);
      drone.start(now);
      drone.stop(now + 3.95);
      this._introNodes.push(drone);
    });

    // Layer 1b: Short rhythmic tactical pulse percussion building tension (0.55s, 1.1s, 1.65s)
    [0.55, 1.1, 1.65].forEach((tOff, idx) => {
      const tom = ctx.createOscillator();
      const tg = ctx.createGain();
      tom.type = 'sine';
      tom.frequency.setValueAtTime(115 + idx * 12, now + tOff);
      tom.frequency.exponentialRampToValueAtTime(42, now + tOff + 0.14);
      tg.gain.setValueAtTime(0.16 + idx * 0.04, now + tOff);
      tg.gain.exponentialRampToValueAtTime(0.001, now + tOff + 0.15);
      tom.connect(tg).connect(introSfxGain);
      tom.start(now + tOff);
      tom.stop(now + tOff + 0.16);
      this._introNodes.push(tom);
    });

    // Layer 2: Thermal scan sweep + telemetry ticks (0.95s ~ 1.85s)
    const scan = ctx.createOscillator();
    const sg = ctx.createGain();
    scan.type = 'sine';
    scan.frequency.setValueAtTime(320, now + 0.95);
    scan.frequency.exponentialRampToValueAtTime(1180, now + 1.75);
    sg.gain.setValueAtTime(0.001, now + 0.95);
    sg.gain.linearRampToValueAtTime(0.16, now + 1.25);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 1.88);
    scan.connect(sg).connect(introSfxGain);
    scan.start(now + 0.95);
    scan.stop(now + 1.9);
    this._introNodes.push(scan);

    [1.15, 1.35, 1.55].forEach((tOff) => {
      const tick = ctx.createOscillator();
      const tg = ctx.createGain();
      tick.type = 'triangle';
      tick.frequency.setValueAtTime(1320, now + tOff);
      tg.gain.setValueAtTime(0.07, now + tOff);
      tg.gain.exponentialRampToValueAtTime(0.001, now + tOff + 0.05);
      tick.connect(tg).connect(introSfxGain);
      tick.start(now + tOff);
      tick.stop(now + tOff + 0.055);
      this._introNodes.push(tick);
    });

    // Layer 3: Safety-switch click + deep impact + 2-stage bolt-rack + 3-tap mountain echo (1.95s ~ 3.85s)
    const safety = ctx.createOscillator();
    const safG = ctx.createGain();
    safety.type = 'square';
    safety.frequency.setValueAtTime(1480, now + 1.95);
    safety.frequency.exponentialRampToValueAtTime(760, now + 1.99);
    safG.gain.setValueAtTime(0.12, now + 1.95);
    safG.gain.exponentialRampToValueAtTime(0.001, now + 2.0);
    safety.connect(safG).connect(introSfxGain);
    safety.start(now + 1.95);
    safety.stop(now + 2.01);
    this._introNodes.push(safety);

    const impact = ctx.createOscillator();
    const ig = ctx.createGain();
    impact.type = 'sine';
    impact.frequency.setValueAtTime(135, now + 2.1);
    impact.frequency.exponentialRampToValueAtTime(32, now + 2.54);
    ig.gain.setValueAtTime(0.42, now + 2.1);
    ig.gain.exponentialRampToValueAtTime(0.001, now + 2.58);
    impact.connect(ig).connect(introSfxGain);
    impact.start(now + 2.1);
    impact.stop(now + 2.6);
    this._introNodes.push(impact);

    [
      { t: 2.18, f1: 540, f2: 260, dur: 0.09 },
      { t: 2.34, f1: 680, f2: 1040, dur: 0.08 }
    ].forEach((b) => {
      const mech = ctx.createOscillator();
      const mg = ctx.createGain();
      mech.type = 'sawtooth';
      mech.frequency.setValueAtTime(b.f1, now + b.t);
      mech.frequency.exponentialRampToValueAtTime(b.f2, now + b.t + b.dur);
      mg.gain.setValueAtTime(0.17, now + b.t);
      mg.gain.exponentialRampToValueAtTime(0.001, now + b.t + b.dur + 0.02);
      mech.connect(mg).connect(introSfxGain);
      mech.start(now + b.t);
      mech.stop(now + b.t + b.dur + 0.03);
      this._introNodes.push(mech);
    });

    [2.46, 2.86, 3.24].forEach((delay, idx) => {
      const echo = ctx.createBufferSource();
      echo.buffer = this._createNoiseBuffer(ctx, 0.85, 1.45);
      const elp = ctx.createBiquadFilter();
      elp.type = 'lowpass';
      elp.frequency.setValueAtTime(idx === 0 ? 520 : idx === 1 ? 360 : 250, now + delay);
      const eg = ctx.createGain();
      eg.gain.setValueAtTime(idx === 0 ? 0.18 : idx === 1 ? 0.1 : 0.05, now + delay);
      eg.gain.exponentialRampToValueAtTime(0.001, now + delay + 0.82);
      echo.connect(elp).connect(eg).connect(introSfxGain);
      echo.start(now + delay);
      this._introNodes.push(echo);
    });

    setTimeout(() => {
      this._introPlaying = false;
    }, 4050);
  }

  // Terrain-textured player footsteps synced to walking head-bob (dirt / leaves / gravel)
  playPlayerFootstep(theme = 'alpine_rock', stepIdx = 0) {
    if (!this._canPlaySfx()) return;
    const ctx = this._ensureContext();
    if (!ctx || !this._reserveVoice(0.14)) return;
    const now = ctx.currentTime;

    const isGravel = theme === 'alpine_rock' || theme === 'volcanic_oreum';
    const isLeaves = theme === 'deep_forest' || theme === 'valley_crag';
    const pitchJitter = (stepIdx % 2 === 0 ? 1.0 : 0.92) + (Math.random() - 0.5) * 0.08;

    // Ground crunch / leaf rustle burst
    const src = ctx.createBufferSource();
    src.buffer = this._createNoiseBuffer(ctx, isLeaves ? 0.12 : 0.09, isGravel ? 2.6 : 1.7);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime((isGravel ? 1450 : isLeaves ? 1900 : 680) * pitchJitter, now);
    bp.Q.setValueAtTime(isGravel ? 1.6 : 1.1, now);

    const g = ctx.createGain();
    g.gain.setValueAtTime(isGravel ? 0.15 : 0.13, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (isLeaves ? 0.12 : 0.09));
    src.connect(bp).connect(g).connect(this.sfxBus);
    src.start(now);

    // Subtle boot heel thud
    const heel = ctx.createOscillator();
    const hg = ctx.createGain();
    heel.type = 'sine';
    heel.frequency.setValueAtTime(95 * pitchJitter, now);
    heel.frequency.exponentialRampToValueAtTime(38, now + 0.065);
    hg.gain.setValueAtTime(0.13, now);
    hg.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    heel.connect(hg).connect(this.sfxBus);
    heel.start(now);
    heel.stop(now + 0.075);
  }

  fadeOutIntro(fadeSec = 0.22) {
    if (!this.ctx || !this._introGain) {
      this._introPlaying = false;
      return;
    }
    const now = this.ctx.currentTime;
    try {
      this._introGain.bgm.gain.cancelScheduledValues(now);
      this._introGain.bgm.gain.setValueAtTime(Math.max(0.001, this._introGain.bgm.gain.value), now);
      this._introGain.bgm.gain.exponentialRampToValueAtTime(0.0001, now + fadeSec);
      this._introGain.sfx.gain.cancelScheduledValues(now);
      this._introGain.sfx.gain.setValueAtTime(Math.max(0.001, this._introGain.sfx.gain.value), now);
      this._introGain.sfx.gain.exponentialRampToValueAtTime(0.0001, now + fadeSec);
    } catch {}
    const nodes = this._introNodes;
    this._introNodes = [];
    this._introPlaying = false;
    setTimeout(() => {
      nodes.forEach((n) => { try { n.stop(); } catch {} });
    }, Math.ceil(fadeSec * 1000) + 40);
  }

  stopAmbience() {
    this.restoreAmbienceFromThreat();
    if (this._ambienceInterval) {
      clearInterval(this._ambienceInterval);
      this._ambienceInterval = null;
    }
    this._ambienceNodes.forEach((n) => {
      try { n.stop(); } catch {}
      try { n.disconnect(); } catch {}
    });
    this._ambienceNodes = [];
    this._ambienceDroneGain = null;
    this._ambienceMode = null;
  }

  // Soft stereo-panned distance-attenuated footstep rhythm during pre-spawn ambush cue
  playFootstepRhythm(distanceMeters = 120, pan = 0) {
    if (!this._canPlaySfx()) return;
    const ctx = this._ensureContext();
    if (!ctx || !this._reserveVoice(0.55)) return;
    const now = ctx.currentTime;
    const dest = this._createSpatialChain(ctx, pan, distanceMeters);
    if (!dest) return;

    [0, 0.22, 0.44].forEach((offset) => {
      const src = ctx.createBufferSource();
      src.buffer = this._createNoiseBuffer(ctx, 0.09, 2.4);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(520, now + offset);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.19, now + offset);
      g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.09);
      src.connect(lp).connect(g).connect(dest);
      src.start(now + offset);
    });
  }

  // Late-sortie remaining time warning tick (15s, 10s, 5s)
  playTimeWarning(urgent = false) {
    if (!this._canPlaySfx()) return;
    const ctx = this._ensureContext();
    if (!ctx || !this._reserveVoice(0.25)) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(urgent ? 980 : 720, now);
    osc.frequency.exponentialRampToValueAtTime(urgent ? 640 : 520, now + 0.14);
    g.gain.setValueAtTime(urgent ? 0.18 : 0.12, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g).connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  playTestSfx() {
    this.playShot('benelli');
  }

  playTestBgm() {
    const ctx = this._ensureContext();
    if (!ctx || !this.bgmBus || this.bgmMuted || this.bgmVolume <= 0.01) return;
    const now = ctx.currentTime;
    [220, 277.18, 329.63].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.08);
      g.gain.setValueAtTime(0.14, now + i * 0.08);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.08 + 0.35);
      osc.connect(g).connect(this.bgmBus);
      osc.start(now + i * 0.08);
      osc.stop(now + i * 0.08 + 0.36);
    });
  }

  // --- SFX ---
  playClick() {
    if (!this._canPlaySfx()) return;
    const ctx = this._ensureContext();
    if (!ctx || !this._reserveVoice(0.06)) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(640, now);
    osc.frequency.exponentialRampToValueAtTime(360, now + 0.045);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(gain).connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  // Rich gunshot: plays preloaded local AudioBuffer sample (±5% pitch/gain randomization) with automatic Web Audio synthesis fallback
  playShot(weaponId = 'remington') {
    if (!this._canPlaySfx()) return;
    const ctx = this._ensureContext();
    if (!ctx || !this._reserveVoice(0.9, true)) return;
    this._decodePendingSamples();

    if (weaponId.startsWith('air_')) {
      const isMagnum = weaponId === 'air_magnum_sniper';
      if (this._playSampleBuffer('airgun_day', isMagnum ? 0.96 : 0.84, isMagnum ? 0.93 : 1.04)) {
        return;
      }
    } else {
      const isHeavyShotgun = weaponId === 'remington' || weaponId === 'browning';
      const sampleKey = isHeavyShotgun ? 'shotgun_night' : 'rifle_night';
      // Differentiate heavy shotguns (deeper 0.88~0.93x pitch) vs tactical rifles (0.98~1.05x) with ±5% micro-randomization
      const pitchMap = {
        remington: 0.88,
        browning: 0.92,
        benelli: 0.98,
        winchester: 1.02,
        beretta: 1.05
      };
      if (this._playSampleBuffer(sampleKey, isHeavyShotgun ? 0.98 : 0.94, pitchMap[weaponId] || 1.0)) {
        return;
      }
    }

    const now = ctx.currentTime;

    if (weaponId.startsWith('air_')) {
      const isMagnum = weaponId === 'air_magnum_sniper';
      const snap = ctx.createBufferSource();
      snap.buffer = this._createNoiseBuffer(ctx, isMagnum ? 0.12 : 0.085, 2.8);
      const hp = ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.setValueAtTime(isMagnum ? 1350 : 1850, now);
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(isMagnum ? 0.36 : 0.28, now);
      sg.gain.exponentialRampToValueAtTime(0.001, now + (isMagnum ? 0.12 : 0.085));
      snap.connect(hp).connect(sg).connect(this.sfxBus);
      snap.start(now);

      const spring = ctx.createOscillator();
      const spg = ctx.createGain();
      spring.type = 'triangle';
      spring.frequency.setValueAtTime(isMagnum ? 320 : 460, now);
      spring.frequency.exponentialRampToValueAtTime(110, now + 0.09);
      spg.gain.setValueAtTime(0.22, now);
      spg.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
      spring.connect(spg).connect(this.sfxBus);
      spring.start(now);
      spring.stop(now + 0.1);
      return;
    }

    const profiles = {
      remington: { crackFreq: 620, midFreq: 260, subStart: 145, subEnd: 34, crackVol: 0.5, echoScale: 1.2, boltClick: false },
      benelli: { crackFreq: 800, midFreq: 300, subStart: 165, subEnd: 40, crackVol: 0.46, echoScale: 1.0, boltClick: true },
      browning: { crackFreq: 700, midFreq: 240, subStart: 150, subEnd: 36, crackVol: 0.48, echoScale: 1.1, boltClick: true },
      winchester: { crackFreq: 880, midFreq: 320, subStart: 170, subEnd: 42, crackVol: 0.45, echoScale: 0.95, boltClick: true },
      beretta: { crackFreq: 980, midFreq: 340, subStart: 180, subEnd: 46, crackVol: 0.44, echoScale: 0.9, boltClick: true }
    };
    const p = profiles[weaponId] || profiles.remington;

    // Layer 1: High-mid crack burst
    const crack = ctx.createBufferSource();
    crack.buffer = this._createNoiseBuffer(ctx, 0.25, 2.0);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(p.crackFreq, now);
    filter.Q.setValueAtTime(0.7, now);
    const crackGain = ctx.createGain();
    crackGain.gain.setValueAtTime(p.crackVol, now);
    crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    crack.connect(filter).connect(crackGain).connect(this.sfxBus);
    crack.start(now);

    // Layer 2: Low-mid body punch (clearer on iPhone speakers!)
    const body = ctx.createOscillator();
    const bodyGain = ctx.createGain();
    body.type = 'triangle';
    body.frequency.setValueAtTime(p.midFreq, now);
    body.frequency.exponentialRampToValueAtTime(58, now + 0.14);
    bodyGain.gain.setValueAtTime(0.36, now);
    bodyGain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    body.connect(bodyGain).connect(this.sfxBus);
    body.start(now);
    body.stop(now + 0.16);

    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(p.subStart, now);
    sub.frequency.exponentialRampToValueAtTime(p.subEnd, now + 0.2);
    subGain.gain.setValueAtTime(0.42, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
    sub.connect(subGain).connect(this.sfxBus);
    sub.start(now);
    sub.stop(now + 0.22);

    if (p.boltClick) {
      const bolt = ctx.createOscillator();
      const bg = ctx.createGain();
      bolt.type = 'square';
      bolt.frequency.setValueAtTime(weaponId === 'beretta' ? 1450 : 1200, now + 0.08);
      bolt.frequency.exponentialRampToValueAtTime(620, now + 0.12);
      bg.gain.setValueAtTime(0.075, now + 0.08);
      bg.gain.exponentialRampToValueAtTime(0.001, now + 0.125);
      bolt.connect(bg).connect(this.sfxBus);
      bolt.start(now + 0.08);
      bolt.stop(now + 0.13);
    }

    // Layer 3: Mountain valley echo taps
    const echoes = [
      { delay: 0.19, vol: 0.16 * p.echoScale, freq: 560, dur: 0.28 },
      { delay: 0.42, vol: 0.09 * p.echoScale, freq: 400, dur: 0.34 },
      { delay: 0.70, vol: 0.045 * p.echoScale, freq: 300, dur: 0.4 }
    ];
    echoes.forEach((e) => {
      const src = ctx.createBufferSource();
      src.buffer = this._createNoiseBuffer(ctx, e.dur, 1.45);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(e.freq, now + e.delay);
      const g = ctx.createGain();
      g.gain.setValueAtTime(e.vol, now + e.delay);
      g.gain.exponentialRampToValueAtTime(0.001, now + e.delay + e.dur);
      src.connect(lp).connect(g).connect(this.sfxBus);
      src.start(now + e.delay);
    });
  }

  playDryFire() {
    if (!this._canPlaySfx()) return;
    const ctx = this._ensureContext();
    if (!ctx || !this._reserveVoice(0.05)) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1100, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.03);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.035);
    osc.connect(gain).connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.04);
  }

  playReload(durationSec = 1.6, isAir = false) {
    if (!this._canPlaySfx()) return;
    const ctx = this._ensureContext();
    if (!ctx || !this._reserveVoice(durationSec)) return;
    this._decodePendingSamples();
    if (!isAir && this._playSampleBuffer('reload_mech', 0.82, 1.0)) {
      return;
    }
    const now = ctx.currentTime;
    const d = Math.max(0.8, durationSec);

    // Mechanical clack-lock (철컥-착)
    const stages = [
      { t: 0.04, f1: 380, f2: 170, dur: 0.06, type: 'sawtooth', vol: 0.14 },
      { t: d * 0.45, f1: 250, f2: 540, dur: 0.08, type: 'triangle', vol: 0.18 },
      { t: d * 0.82, f1: 720, f2: 1080, dur: 0.075, type: 'sawtooth', vol: 0.17 }
    ];

    stages.forEach((st) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = st.type;
      osc.frequency.setValueAtTime(st.f1, now + st.t);
      osc.frequency.exponentialRampToValueAtTime(st.f2, now + st.t + st.dur);
      gain.gain.setValueAtTime(st.vol, now + st.t);
      gain.gain.exponentialRampToValueAtTime(0.001, now + st.t + st.dur + 0.02);
      osc.connect(gain).connect(this.sfxBus);
      osc.start(now + st.t);
      osc.stop(now + st.t + st.dur + 0.03);
    });

    // Metallic shell casing drop clinks on ground for shotguns (탄피 낙하음)
    if (!isAir) {
      [0.24, 0.37, 0.47].forEach((offset, idx) => {
        const clink = ctx.createOscillator();
        const cg = ctx.createGain();
        clink.type = 'sine';
        clink.frequency.setValueAtTime(3400 - idx * 320, now + offset);
        clink.frequency.exponentialRampToValueAtTime(2100 - idx * 200, now + offset + 0.06);
        cg.gain.setValueAtTime(0.055 / (idx + 1), now + offset);
        cg.gain.exponentialRampToValueAtTime(0.0008, now + offset + 0.065);
        clink.connect(cg).connect(this.sfxBus);
        clink.start(now + offset);
        clink.stop(now + offset + 0.07);
      });
    }
  }

  playHit(killed = false, distanceMeters = 100) {
    if (!this._canPlaySfx()) return;
    const ctx = this._ensureContext();
    if (!ctx || !this._reserveVoice(0.22, true)) return;
    const now = ctx.currentTime;
    const atten = this._distAttenuation(distanceMeters);

    const thud = ctx.createOscillator();
    const tg = ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(killed ? 220 : 170, now);
    thud.frequency.exponentialRampToValueAtTime(55, now + 0.09);
    tg.gain.setValueAtTime(0.24 * atten, now);
    tg.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    thud.connect(tg).connect(this.sfxBus);
    thud.start(now);
    thud.stop(now + 0.11);

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(killed ? 940 : 600, now + 0.02);
    osc.frequency.exponentialRampToValueAtTime(killed ? 1480 : 450, now + (killed ? 0.16 : 0.09));
    gain.gain.setValueAtTime((killed ? 0.2 : 0.15) * atten, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain).connect(this.sfxBus);
    osc.start(now + 0.02);
    osc.stop(now + 0.19);
  }

  playBushRustle(distanceMeters = 90, pan = 0) {
    if (!this._canPlaySfx()) return;
    const ctx = this._ensureContext();
    if (!ctx || !this._reserveVoice(0.35)) return;
    const now = ctx.currentTime;
    const dest = this._createSpatialChain(ctx, pan, distanceMeters);
    if (!dest) return;

    const src = ctx.createBufferSource();
    src.buffer = this._createNoiseBuffer(ctx, 0.28, 1.3);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1550, now);
    bp.frequency.exponentialRampToValueAtTime(760, now + 0.26);
    bp.Q.setValueAtTime(1.4, now);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.24, now + 0.06);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

    src.connect(bp).connect(g).connect(dest);
    src.start(now);

    // Crisp twig snap (나뭇가지 꺾임) for clear stereo direction clue
    if (Math.random() < 0.7) {
      const snap = ctx.createBufferSource();
      snap.buffer = this._createNoiseBuffer(ctx, 0.055, 3.2);
      const sbp = ctx.createBiquadFilter();
      sbp.type = 'bandpass';
      sbp.frequency.setValueAtTime(2400 + Math.random() * 500, now + 0.09);
      sbp.Q.setValueAtTime(2.6, now + 0.09);
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.22, now + 0.09);
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.145);
      snap.connect(sbp).connect(sg).connect(dest);
      snap.start(now + 0.09);
    }
  }

  // Protected species misfire: radio squelch static cut-off (무전기 끊김) + harsh dual warning
  playProtectedAlert() {
    if (!this._canPlaySfx()) return;
    const ctx = this._ensureContext();
    if (!ctx || !this._reserveVoice(0.75, true)) return;
    const now = ctx.currentTime;

    // Radio static squelch burst + cut-off click
    const radio = ctx.createBufferSource();
    radio.buffer = this._createNoiseBuffer(ctx, 0.24, 0.45);
    const rbp = ctx.createBiquadFilter();
    rbp.type = 'bandpass';
    rbp.frequency.setValueAtTime(2100, now);
    rbp.Q.setValueAtTime(2.2, now);
    const rg = ctx.createGain();
    rg.gain.setValueAtTime(0.24, now);
    rg.gain.setValueAtTime(0.24, now + 0.16);
    rg.gain.exponentialRampToValueAtTime(0.001, now + 0.23);
    radio.connect(rbp).connect(rg).connect(this.sfxBus);
    radio.start(now);

    [0.18, 0.39].forEach((offset) => {
      [310, 440].forEach((freq) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, now + offset);
        osc.frequency.linearRampToValueAtTime(freq * 0.86, now + offset + 0.16);
        g.gain.setValueAtTime(0.16, now + offset);
        g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.18);
        osc.connect(g).connect(this.sfxBus);
        osc.start(now + offset);
        osc.stop(now + offset + 0.19);
      });
    });
  }

  playPing(dogTier = 0, pan = 0, distanceMeters = 120) {
    if (!this._canPlaySfx()) return;
    const ctx = this._ensureContext();
    if (!ctx || !this._reserveVoice(0.2)) return;
    const now = ctx.currentTime;
    const dest = this._createSpatialChain(ctx, pan, distanceMeters);
    if (!dest) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(dogTier > 0 ? 1140 + dogTier * 120 : 880, now);
    osc.frequency.exponentialRampToValueAtTime(dogTier > 0 ? 1480 : 740, now + 0.12);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain).connect(dest);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  // Hunting dog sniff + low growl -> directional bark
  playDogBark(urgent = false, pan = 0, distanceMeters = 90) {
    if (!this._canPlaySfx()) return;
    const ctx = this._ensureContext();
    if (!ctx || !this._reserveVoice(0.65)) return;
    const now = ctx.currentTime;
    const dest = this._createSpatialChain(ctx, pan, distanceMeters);
    if (!dest) return;

    // Lead-in sniff + low growl (킁킁·으르렁)
    [0, 0.09].forEach((snOff) => {
      const sniff = ctx.createBufferSource();
      sniff.buffer = this._createNoiseBuffer(ctx, 0.06, 1.8);
      const sbp = ctx.createBiquadFilter();
      sbp.type = 'bandpass';
      sbp.frequency.setValueAtTime(1650, now + snOff);
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.11, now + snOff);
      sg.gain.exponentialRampToValueAtTime(0.001, now + snOff + 0.058);
      sniff.connect(sbp).connect(sg).connect(dest);
      sniff.start(now + snOff);
    });

    const growl = ctx.createOscillator();
    const gg = ctx.createGain();
    growl.type = 'sawtooth';
    growl.frequency.setValueAtTime(112, now + 0.14);
    growl.frequency.linearRampToValueAtTime(92, now + 0.3);
    gg.gain.setValueAtTime(0.11, now + 0.14);
    gg.gain.exponentialRampToValueAtTime(0.001, now + 0.31);
    growl.connect(gg).connect(dest);
    growl.start(now + 0.14);
    growl.stop(now + 0.32);

    // Directional sharp barks (방향성 멍)
    const barks = urgent ? [0.28, 0.43, 0.58] : [0.28, 0.46];
    barks.forEach((offset) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(urgent ? 520 : 415, now + offset);
      osc.frequency.exponentialRampToValueAtTime(185, now + offset + 0.11);
      gain.gain.setValueAtTime(urgent ? 0.2 : 0.15, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.12);
      osc.connect(gain).connect(dest);
      osc.start(now + offset);
      osc.stop(now + offset + 0.13);
    });
  }

  playHeartbeat(intensity = 0.5) {
    if (!this._canPlaySfx()) return;
    const ctx = this._ensureContext();
    if (!ctx || !this._reserveVoice(0.32)) return;
    try {
      const now = ctx.currentTime;
      const vol = 0.16 + intensity * 0.24;

      [0, 0.16].forEach((offset, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(idx === 0 ? 72 : 54, now + offset);
        osc.frequency.exponentialRampToValueAtTime(28, now + offset + 0.12);
        gain.gain.setValueAtTime(idx === 0 ? vol : vol * 0.75, now + offset);
        gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.13);
        osc.connect(gain).connect(this.sfxBus);
        osc.start(now + offset);
        osc.stop(now + offset + 0.14);
      });
    } catch {}
  }

  playChargeWarning(pan = 0) {
    if (!this._canPlaySfx()) return;
    const ctx = this._ensureContext();
    if (!ctx || !this._reserveVoice(0.65, true)) return;
    const now = ctx.currentTime;
    const dest = this._createSpatialChain(ctx, pan, 45);
    if (!dest) return;

    // Boar snort / heavy panting + accelerating hoofbeats
    [0, 0.22].forEach((offset) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(132, now + offset);
      osc.frequency.linearRampToValueAtTime(248, now + offset + 0.15);
      gain.gain.setValueAtTime(0.24, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.19);
      osc.connect(gain).connect(dest);
      osc.start(now + offset);
      osc.stop(now + offset + 0.2);

      // Rough boar panting breath
      const pant = ctx.createBufferSource();
      pant.buffer = this._createNoiseBuffer(ctx, 0.14, 1.2);
      const pbp = ctx.createBiquadFilter();
      pbp.type = 'bandpass';
      pbp.frequency.setValueAtTime(580, now + offset + 0.05);
      const pg = ctx.createGain();
      pg.gain.setValueAtTime(0.2, now + offset + 0.05);
      pg.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.19);
      pant.connect(pbp).connect(pg).connect(dest);
      pant.start(now + offset + 0.05);
    });

    // Rapid heavy charging hoofbeats
    [0.08, 0.21, 0.34, 0.46, 0.56].forEach((tOff) => {
      const hoof = ctx.createOscillator();
      const hg = ctx.createGain();
      hoof.type = 'sine';
      hoof.frequency.setValueAtTime(108, now + tOff);
      hoof.frequency.exponentialRampToValueAtTime(36, now + tOff + 0.07);
      hg.gain.setValueAtTime(0.22, now + tOff);
      hg.gain.exponentialRampToValueAtTime(0.001, now + tOff + 0.08);
      hoof.connect(hg).connect(dest);
      hoof.start(now + tOff);
      hoof.stop(now + tOff + 0.085);
    });
  }

  // Mechanical optic magnification dial click (배율 다이얼 클릭)
  playScopeDial(zoomed = true) {
    if (!this._canPlaySfx()) return;
    const ctx = this._ensureContext();
    if (!ctx || !this._reserveVoice(0.1)) return;
    const now = ctx.currentTime;
    [0, 0.035].forEach((off, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'square';
      const base = zoomed ? 1280 : 960;
      osc.frequency.setValueAtTime(base + idx * 360, now + off);
      osc.frequency.exponentialRampToValueAtTime(420, now + off + 0.025);
      g.gain.setValueAtTime(idx === 0 ? 0.11 : 0.08, now + off);
      g.gain.exponentialRampToValueAtTime(0.001, now + off + 0.028);
      osc.connect(g).connect(this.sfxBus);
      osc.start(now + off);
      osc.stop(now + off + 0.032);
    });
  }

  playDamageImpact() {
    if (!this._canPlaySfx()) return;
    const ctx = this._ensureContext();
    if (!ctx || !this._reserveVoice(0.35, true)) return;
    const now = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this._createNoiseBuffer(ctx, 0.32, 1.8);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(340, now);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.48, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    noise.connect(lp).connect(ng).connect(this.sfxBus);
    noise.start(now);

    const osc = ctx.createOscillator();
    const og = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.28);
    og.gain.setValueAtTime(0.42, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    osc.connect(og).connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.31);
  }

  // Short electronic FLIR sensor check beep for Stage 2 night intro (iOS Safari safe)
  playThermalCheckBeep() {
    if (!this._canPlaySfx()) return;
    try {
      const ctx = this._ensureContext();
      if (!ctx || !this._reserveVoice(0.24)) return;
      const now = ctx.currentTime;
      [0, 0.1].forEach((off, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(idx === 0 ? 1180 : 1560, now + off);
        g.gain.setValueAtTime(0.11, now + off);
        g.gain.exponentialRampToValueAtTime(0.001, now + off + 0.075);
        osc.connect(g).connect(this.sfxBus);
        osc.start(now + off);
        osc.stop(now + off + 0.085);
      });
    } catch {}
  }

  // Subtle hunting dog sniff & breath for Stage 3 night intro (iOS Safari safe)
  playDogSniff() {
    if (!this._canPlaySfx()) return;
    try {
      const ctx = this._ensureContext();
      if (!ctx || !this._reserveVoice(0.32)) return;
      const now = ctx.currentTime;
      [0, 0.13].forEach((off) => {
        const src = ctx.createBufferSource();
        src.buffer = this._createNoiseBuffer(ctx, 0.085, 1.6);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(1480, now + off);
        bp.Q.setValueAtTime(1.5, now + off);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.14, now + off);
        g.gain.exponentialRampToValueAtTime(0.001, now + off + 0.085);
        src.connect(bp).connect(g).connect(this.sfxBus);
        src.start(now + off);
      });
    } catch {}
  }

  // Clean optics confirmation chime for non-lethal protected species observation
  playObserveSuccess() {
    if (!this._canPlaySfx()) return;
    const ctx = this._ensureContext();
    if (!ctx || !this._reserveVoice(0.32)) return;
    const now = ctx.currentTime;
    [
      { t: 0, f: 880, dur: 0.08 },
      { t: 0.09, f: 1320, dur: 0.14 }
    ].forEach((n) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(n.f, now + n.t);
      g.gain.setValueAtTime(0.15, now + n.t);
      g.gain.exponentialRampToValueAtTime(0.001, now + n.t + n.dur);
      osc.connect(g).connect(this.sfxBus);
      osc.start(now + n.t);
      osc.stop(now + n.t + n.dur + 0.02);
    });
  }

  // FLIR thermal boot-up capacitor whine + micro-static hiss / power-down relay click
  playThermalToggle(enabled) {
    if (!this._canPlaySfx()) return;
    const ctx = this._ensureContext();
    if (!ctx || !this._reserveVoice(0.24)) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(enabled ? 320 : 880, now);
    osc.frequency.exponentialRampToValueAtTime(enabled ? 1120 : 240, now + 0.17);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain).connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.19);

    // Subtle FLIR sensor static noise burst
    const staticNoise = ctx.createBufferSource();
    staticNoise.buffer = this._createNoiseBuffer(ctx, 0.14, 1.5);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(2400, now);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(enabled ? 0.09 : 0.05, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    staticNoise.connect(hp).connect(ng).connect(this.sfxBus);
    staticNoise.start(now);
  }
}

export const sound = new SoundEngine();
