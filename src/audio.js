// Procedural Web Audio API sound effects with mountain gunshot echo,
// staged magazine reload sounds, proximity heartbeat, dog barks, and charge alarms.

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this._unlocked = false;
    this._bindSafariUnlock();
  }

  // iOS Safari requires AudioContext creation/resume inside a direct user touch/click gesture
  _bindSafariUnlock() {
    if (typeof window === 'undefined') return;
    const unlock = () => {
      if (this._unlocked) return;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!this.ctx) this.ctx = new AudioCtx();
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      try {
        const silent = this.ctx.createBuffer(1, 1, 22050);
        const src = this.ctx.createBufferSource();
        src.buffer = silent;
        src.connect(this.ctx.destination);
        src.start(0);
        this._unlocked = true;
      } catch {
        // Retry on next gesture
      }
    };
    ['touchstart', 'touchend', 'pointerdown', 'click'].forEach((evt) => {
      window.addEventListener(evt, unlock, { passive: true });
    });
  }

  _ensureContext() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  toggleMute() {
    this.muted = !this.muted;
    return this.muted;
  }

  playClick() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.045);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  _createNoiseBuffer(ctx, durationSec, decayPower = 2.2) {
    const bufferSize = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufferSize, decayPower);
    }
    return buffer;
  }

  playShot(weaponId = 'remington') {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 1. Primary gunshot crack
    const crack = ctx.createBufferSource();
    crack.buffer = this._createNoiseBuffer(ctx, 0.24, 2.3);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(weaponId === 'beretta' ? 960 : weaponId === 'benelli' ? 780 : 620, now);
    filter.Q.setValueAtTime(0.75, now);

    const crackGain = ctx.createGain();
    crackGain.gain.setValueAtTime(0.38, now);
    crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    crack.connect(filter).connect(crackGain).connect(ctx.destination);
    crack.start(now);

    // 2. Low barrel thump
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(155, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.18);
    oscGain.gain.setValueAtTime(0.34, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
    osc.connect(oscGain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.2);

    // 3. Mountain valley echo / reverb taps
    const echoes = [
      { delay: 0.19, vol: 0.12, freq: 520, dur: 0.28 },
      { delay: 0.41, vol: 0.065, freq: 380, dur: 0.34 },
      { delay: 0.68, vol: 0.032, freq: 290, dur: 0.38 }
    ];
    echoes.forEach((e) => {
      const src = ctx.createBufferSource();
      src.buffer = this._createNoiseBuffer(ctx, e.dur, 1.5);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(e.freq, now + e.delay);
      const g = ctx.createGain();
      g.gain.setValueAtTime(e.vol, now + e.delay);
      g.gain.exponentialRampToValueAtTime(0.001, now + e.delay + e.dur);
      src.connect(lp).connect(g).connect(ctx.destination);
      src.start(now + e.delay);
    });
  }

  playDryFire() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1100, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.03);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.035);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.04);
  }

  // Staged magazine exchange: mag-out -> mag-in -> bolt rack
  playReload(durationSec = 1.6) {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const d = Math.max(0.8, durationSec);

    const stages = [
      { t: 0.04, f1: 360, f2: 170, dur: 0.06, type: 'sawtooth', vol: 0.09 },       // Mag release
      { t: d * 0.45, f1: 240, f2: 520, dur: 0.08, type: 'triangle', vol: 0.12 },   // Mag insert click
      { t: d * 0.82, f1: 680, f2: 980, dur: 0.07, type: 'sawtooth', vol: 0.11 }    // Bolt rack
    ];

    stages.forEach((st) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = st.type;
      osc.frequency.setValueAtTime(st.f1, now + st.t);
      osc.frequency.exponentialRampToValueAtTime(st.f2, now + st.t + st.dur);
      gain.gain.setValueAtTime(st.vol, now + st.t);
      gain.gain.exponentialRampToValueAtTime(0.001, now + st.t + st.dur + 0.02);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + st.t);
      osc.stop(now + st.t + st.dur + 0.03);
    });
  }

  playHit(killed = false) {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(killed ? 880 : 560, now);
    osc.frequency.exponentialRampToValueAtTime(killed ? 1320 : 420, now + (killed ? 0.14 : 0.08));
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  playPing(dogTier = 0) {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(dogTier > 0 ? 1140 + dogTier * 120 : 880, now);
    osc.frequency.exponentialRampToValueAtTime(dogTier > 0 ? 1480 : 740, now + 0.12);
    gain.gain.setValueAtTime(0.1, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  playDogBark(urgent = false) {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const barks = urgent ? [0, 0.16, 0.32] : [0, 0.19];
    barks.forEach((offset) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(urgent ? 520 : 410, now + offset);
      osc.frequency.exponentialRampToValueAtTime(190, now + offset + 0.11);
      gain.gain.setValueAtTime(urgent ? 0.14 : 0.1, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.12);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.13);
    });
  }

  playHeartbeat(intensity = 0.5) {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const vol = 0.08 + intensity * 0.14;

    [0, 0.16].forEach((offset, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(idx === 0 ? 64 : 52, now + offset);
      osc.frequency.exponentialRampToValueAtTime(28, now + offset + 0.11);
      gain.gain.setValueAtTime(idx === 0 ? vol : vol * 0.72, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.12);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.13);
    });
  }

  playChargeWarning() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [0, 0.22].forEach((offset) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(240, now + offset);
      osc.frequency.linearRampToValueAtTime(420, now + offset + 0.14);
      gain.gain.setValueAtTime(0.14, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.18);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.19);
    });
  }

  playDamageImpact() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this._createNoiseBuffer(ctx, 0.32, 1.8);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(340, now);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.42, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    noise.connect(lp).connect(ng).connect(ctx.destination);
    noise.start(now);

    const osc = ctx.createOscillator();
    const og = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(26, now + 0.28);
    og.gain.setValueAtTime(0.36, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    osc.connect(og).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.31);
  }

  playThermalToggle(enabled) {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(enabled ? 360 : 720, now);
    osc.frequency.exponentialRampToValueAtTime(enabled ? 860 : 280, now + 0.14);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);
  }
}

export const sound = new SoundEngine();
