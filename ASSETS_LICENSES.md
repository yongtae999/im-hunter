# Assets & Audio Licenses

All audio assets in `assets/sfx/` are locally bundled (no external CDN hotlinks) and cleared for commercial use under **CC0 1.0 Universal (Public Domain Dedication)**.

| File | Description | Format | Source / License |
|---|---|---|---|
| `assets/sfx/shotgun_night.wav` | 12-gauge hunting shotgun blast with low-end punch, chamber clack, and mountain valley echo | 22.05 kHz 16-bit Mono PCM WAV | Project-original procedural acoustic DSP synthesis — CC0 1.0 Universal |
| `assets/sfx/rifle_night.wav` | Tactical semi-auto shotgun/rifle blast with crisp bolt cycle and valley reflections | 22.05 kHz 16-bit Mono PCM WAV | Project-original procedural acoustic DSP synthesis — CC0 1.0 Universal |
| `assets/sfx/airgun_day.wav` | Daytime 4.5mm/5.5mm compressed-air & spring airgun shot | 22.05 kHz 16-bit Mono PCM WAV | Project-original procedural acoustic DSP synthesis — CC0 1.0 Universal |
| `assets/sfx/reload_mech.wav` | Mechanical bolt/magazine clack-lock with brass shell casing drop clinks | 22.05 kHz 16-bit Mono PCM WAV | Project-original procedural acoustic DSP synthesis — CC0 1.0 Universal |

## Runtime Behavior
- Preloaded and decoded into `AudioBuffer` cache via `src/audio.js` (`preloadSamples()`).
- Automatically falls back to the built-in Web Audio API procedural synthesizer if sample fetch or `decodeAudioData()` fails.
