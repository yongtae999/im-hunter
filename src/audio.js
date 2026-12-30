// Dynamic Web Audio API sound engine for I'M HUNTER
// - Distinct acoustic profiles for 3 firearms + air rifle with mountain echo
// - Distance-attenuated bush rustle, hit confirmation, boar charge alarm, protected capture klaxon, heartbeat
// - iOS Safari first-touch unlock + Master DynamicsCompressor + polyphony voice cap to prevent clipping/lag

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.masterBus = null;
    this.muted = false;
    this._unlocked = false;
    this._activeVoices = 0;
    this._maxVoices = 10;
    this._bindSafariUnlock();
  }

  _initGraph(ctx) {
    if (this.masterBus) return this.masterBus;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.setValueAtTime(-14, ctx.currentTime);
    comp.knee.setValueAtTime(18, ctx.currentTime);
    comp.ratio.setValueAtTime(6, ctx.currentTime);
    comp.attack.setValueAtTime(0.004, ctx.currentTime);
    comp.release.setValueAtTime(0.18, ctx.currentTime);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.9, ctx.currentTime);

    comp.connect(masterGain).connect(ctx.destination);
    this.masterBus = comp;
    return this.masterBus;
  }

  // iOS Safari requires AudioContext creation/resume inside a direct user touch/click gesture
  _bindSafariUnlock() {
    if (typeof window === 'undefined') return;
    const unlock = () => {
      if (this._unlocked) return;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!this.ctx) this.ctx = new AudioCtx();
      this._initGraph(this.ctx);
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      try {
        const silent = this.ctx.createBuffer(1, 1, 22050);
        const src = this.ctx.createBufferSource();
        src.buffer = silent;
        src.connect(this.masterBus);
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
    this._initGraph(this.ctx);
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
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
    const d = Math.max(20, Math.min(800, distanceMeters));
    return Math.max(0.18, Math.min(1.0, 1.0 - (d - 40) / 520));
  }

  toggleMute() {
    this.muted = !this.muted;
    return this.muted;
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

  playClick() {
    const ctx = this._ensureContext();
    if (!ctx || !this._reserveVoice(0.06)) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.045);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(gain).connect(this.masterBus);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  // Distinct acoustic profiles for Air Rifle, Remington, Benelli, Beretta + mountain echo
  playShot(weaponId = 'remington') {
    const ctx = this._ensureContext();
    if (!ctx || !this._reserveVoice(0.85, true)) return;
    const now = ctx.currentTime;

    if (weaponId === 'air_rifle_default') {
      // Crisp pneumatic air rifle snap + light piston spring
      const snap = ctx.createBufferSource();
      snap.buffer = this._createNoiseBuffer(ctx, 0.085, 3.2);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(1600, now);
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.24, now);
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
      snap.connect(hp).connect(sg).connect(this.masterBus);
      snap.start(now);

      const spring = ctx.createOscillator();
      const spg = ctx.createGain();
      spring.type = 'triangle';
      spring.frequency.setValueAtTime(420, now);
      spring.frequency.exponentialRampToValueAtTime(150, now + 0.07);
      spg.gain.setValueAtTime(0.14, now);
      spg.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
      spring.connect(spg).connect(this.masterBus);
      spring.start(now);
      spring.stop(now + 0.08);
      return;
    }

    const profiles = {
      remington: { crackFreq: 580, subStart: 135, subEnd: 32, crackVol: 0.4, echoScale: 1.15, boltClick: false },
      benelli: { crackFreq: 780, subStart: 155, subEnd: 38, crackVol: 0.37, echoScale: 0.95, boltClick: true },
      beretta: { crackFreq: 980, subStart: 170, subEnd: 44, crackVol: 0.35, echoScale: 0.85, boltClick: true }
    };
    const p = profiles[weaponId] || profiles.remington;

    // 1. Primary crack
    const crack = ctx.createBufferSource();
    crack.buffer = this._createNoiseBuffer(ctx, 0.24, 2.2);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(p.crackFreq, now);
    filter.Q.setValueAtTime(0.75, now);
    const crackGain = ctx.createGain();
    crackGain.gain.setValueAtTime(p.crackVol, now);
    crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    crack.connect(filter).connect(crackGain).connect(this.masterBus);
    crack.start(now);

    // 2. Low barrel thump
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(p.subStart, now);
    osc.frequency.exponentialRampToValueAtTime(p.subEnd, now + 0.18);
    oscGain.gain.setValueAtTime(0.34, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
    osc.connect(oscGain).connect(this.masterBus);
    osc.start(now);
    osc.stop(now + 0.2);

    // 3. Semi-auto bolt cycle click (Benelli / Beretta)
    if (p.boltClick) {
      const bolt = ctx.createOscillator();
      const bg = ctx.createGain();
      bolt.type = 'square';
      bolt.frequency.setValueAtTime(weaponId === 'beretta' ? 1450 : 1180, now + 0.08);
      bolt.frequency.exponentialRampToValueAtTime(620, now + 0.12);
      bg.gain.setValueAtTime(0.055, now + 0.08);
      bg.gain.exponentialRampToValueAtTime(0.001, now + 0.125);
      bolt.connect(bg).connect(this.masterBus);
      bolt.start(now + 0.08);
      bolt.stop(now + 0.13);
    }

    // 4. Mountain valley echo / reverb taps
    const echoes = [
      { delay: 0.19, vol: 0.12 * p.echoScale, freq: 520, dur: 0.28 },
      { delay: 0.42, vol: 0.065 * p.echoScale, freq: 380, dur: 0.34 },
      { delay: 0.69, vol: 0.032 * p.echoScale, freq: 280, dur: 0.38 }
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
      src.connect(lp).connect(g).connect(this.masterBus);
      src.start(now + e.delay);
    });
  }

  playDryFire() {
    const ctx = this._ensureContext();
    if (!ctx || !this._reserveVoice(0.05)) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1100, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.03);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.035);
    osc.connect(gain).connect(this.masterBus);
    osc.start(now);
    osc.stop(now + 0.04);
  }

  playReload(durationSec = 1.6) {
    const ctx = this._ensureContext();
    if (!ctx || !this._reserveVoice(durationSec)) return;
    const now = ctx.currentTime;
    const d = Math.max(0.8, durationSec);

    const stages = [
      { t: 0.04, f1: 360, f2: 170, dur: 0.06, type: 'sawtooth', vol: 0.09 },
      { t: d * 0.45, f1: 240, f2: 520, dur: 0.08, type: 'triangle', vol: 0.12 },
      { t: d * 0.82, f1: 680, f2: 980, dur: 0.07, type: 'sawtooth', vol: 0.11 }
    ];

    stages.forEach((st) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = st.type;
      osc.frequency.setValueAtTime(st.f1, now + st.t);
      osc.frequency.exponentialRampToValueAtTime(st.f2, now + st.t + st.dur);
      gain.gain.setValueAtTime(st.vol, now + st.t);
      gain.gain.exponentialRampToValueAtTime(0.001, now + st.t + st.dur + 0.02);
      osc.connect(gain).connect(this.masterBus);
      osc.start(now + st.t);
      osc.stop(now + st.t + st.dur + 0.03);
    });
  }

  // Distance-attenuated tactile hit / kill confirmation
  playHit(killed = false, distanceMeters = 100) {
    const ctx = this._ensureContext();
    if (!ctx || !this._reserveVoice(0.22, true)) return;
    const now = ctx.currentTime;
    const atten = this._distAttenuation(distanceMeters);

    // Flesh/target thud
    const thud = ctx.createOscillator();
    const tg = ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(killed ? 210 : 160, now);
    thud.frequency.exponentialRampToValueAtTime(55, now + 0.09);
    tg.gain.setValueAtTime(0.18 * atten, now);
    tg.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    thud.connect(tg).connect(this.masterBus);
    thud.start(now);
    thud.stop(now + 0.11);

    // Crisp confirmation ping
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(killed ? 920 : 580, now + 0.02);
    osc.frequency.exponentialRampToValueAtTime(killed ? 1420 : 440, now + (killed ? 0.16 : 0.09));
    gain.gain.setValueAtTime((killed ? 0.15 : 0.11) * atten, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain).connect(this.masterBus);
    osc.start(now + 0.02);
    osc.stop(now + 0.19);
  }

  // Distance-attenuated bush rustle when animal flees or darts through cover
  playBushRustle(distanceMeters = 90) {
    const ctx = this._ensureContext();
    if (!ctx || !this._reserveVoice(0.32)) return;
    const now = ctx.currentTime;
    const atten = this._distAttenuation(distanceMeters);

    const src = ctx.createBufferSource();
    src.buffer = this._createNoiseBuffer(ctx, 0.28, 1.3);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1450, now);
    bp.frequency.exponentialRampToValueAtTime(720, now + 0.26);
    bp.Q.setValueAtTime(1.4, now);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.14 * atten, now + 0.06);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

    src.connect(bp).connect(g).connect(this.masterBus);
    src.start(now);
  }

  // Dissonant klaxon warning for protected species misidentification capture
  playProtectedAlert() {
    const ctx = this._ensureContext();
    if (!ctx || !this._reserveVoice(0.6, true)) return;
    const now = ctx.currentTime;
    [0, 0.2].forEach((offset) => {
      [310, 440].forEach((freq) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, now + offset);
        osc.frequency.linearRampToValueAtTime(freq * 0.86, now + offset + 0.16);
        g.gain.setValueAtTime(0.11, now + offset);
        g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.18);
        osc.connect(g).connect(this.masterBus);
        osc.start(now + offset);
        osc.stop(now + offset + 0.19);
      });
    });
  }

  playPing(dogTier = 0) {
    const ctx = this._ensureContext();
    if (!ctx || !this._reserveVoice(0.2)) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(dogTier > 0 ? 1140 + dogTier * 120 : 880, now);
    osc.frequency.exponentialRampToValueAtTime(dogTier > 0 ? 1480 : 740, now + 0.12);
    gain.gain.setValueAtTime(0.1, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain).connect(this.masterBus);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  playDogBark(urgent = false) {
    const ctx = this._ensureContext();
    if (!ctx || !this._reserveVoice(0.45)) return;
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
      osc.connect(gain).connect(this.masterBus);
      osc.start(now + offset);
      osc.stop(now + offset + 0.13);
    });
  }

  playHeartbeat(intensity = 0.5) {
    const ctx = this._ensureContext();
    if (!ctx || !this._reserveVoice(0.32)) return;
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
      osc.connect(gain).connect(this.masterBus);
      osc.start(now + offset);
      osc.stop(now + offset + 0.13);
    });
  }

  playChargeWarning() {
    const ctx = this._ensureContext();
    if (!ctx || !this._reserveVoice(0.45, true)) return;
    const now = ctx.currentTime;
    [0, 0.22].forEach((offset) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(140, now + offset);
      osc.frequency.linearRampToValueAtTime(260, now + offset + 0.15);
      gain.gain.setValueAtTime(0.16, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.19);
      osc.connect(gain).connect(this.masterBus);
      osc.start(now + offset);
      osc.stop(now + offset + 0.2);
    });
  }

  playDamageImpact() {
    const ctx = this._ensureContext();
    if (!ctx || !this._reserveVoice(0.35, true)) return;
    const now = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this._createNoiseBuffer(ctx, 0.32, 1.8);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(340, now);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.42, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    noise.connect(lp).connect(ng).connect(this.masterBus);
    noise.start(now);

    const osc = ctx.createOscillator();
    const og = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(26, now + 0.28);
    og.gain.setValueAtTime(0.36, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    osc.connect(og).connect(this.masterBus);
    osc.start(now);
    osc.stop(now + 0.31);
  }

  playThermalToggle(enabled) {
    const ctx = this._ensureContext();
    if (!ctx || !this._reserveVoice(0.18)) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(enabled ? 360 : 720, now);
    osc.frequency.exponentialRampToValueAtTime(enabled ? 860 : 280, now + 0.14);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(gain).connect(this.masterBus);
    osc.start(now);
    osc.stop(now + 0.16);
  }
}

export const sound = new SoundEngine();
