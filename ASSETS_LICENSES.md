# Assets & Audio Licenses

All audio assets in `assets/sfx/` are locally bundled in this repository (no external CDN hotlinks) and cleared for commercial use under **CC0 1.0 Universal (Public Domain Dedication)**.

| File | Description | Author / Source | License | Processing Notes |
|---|---|---|---|---|
| `assets/sfx/fs-149177-rifle-shot-and-reload.mp3` | Real recorded rifle shot + mechanical bolt reload (`1.53s`, MP3 `audio/mpeg`, iOS Safari & Android Chrome native compatible) | **deathnsorrow** — SFXFree / Freesound (`fs-149177`, `https://sfxfree.com/sound/fs-149177-rifle-shot-and-reload`) | **CC0 1.0 Universal** (Public Domain) | Decoded into `AudioBuffer` at runtime in `src/audio.js` (`_splitRifleShotAndReload`) and automatically split at the RMS silence valley into **Part 1 (단발 격발 → `shotgun_night` / `rifle_night`)** and **Part 2 (볼트 장전 철컥 → `reload_mech`)** with 8–12ms edge fades and ±5% pitch/volume randomization. |
| `assets/sfx/airgun_day.wav` | Daytime 4.5mm/5.5mm compressed-air & spring airgun shot (`0.28s`, 22.05kHz 16-bit Mono PCM WAV) | Project-original procedural acoustic DSP synthesis | **CC0 1.0 Universal** (Public Domain) | Used exclusively for Daytime Bird Mode air rifles with ±5% pitch/volume randomization. |

## Runtime Fallback
- Preloaded and decoded into `AudioBuffer` cache via `src/audio.js` (`preloadSamples()`).
- Automatically falls back to the built-in Web Audio API procedural synthesizer if sample fetch or `decodeAudioData()` fails.
