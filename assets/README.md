# 2.5D Visual Assets Drop-In Guide

`src/assetsLoader.js` reads `./assets/manifest.json` on boot. When an entry is omitted or fails to load, `gameEngine.js` automatically falls back to the built-in procedural Canvas renderer with zero console/404 errors.

## Expected Drop-In Paths
- Backgrounds (`assets/bg/`):
  - `zone_bukhan`: `./assets/bg/bukhansan_night.webp`
  - `zone_chiak`: `./assets/bg/chiaksan_night.webp`
  - `zone_taebaek`: `./assets/bg/taebaeksan_night.webp`
  - `zone_jiri`: `./assets/bg/jirisan_night.webp`
  - `zone_seorak`: `./assets/bg/hallasan_night.webp`
- Sprites (`assets/sprites/`, single image string or walk-frame array `["..._0.webp", "..._1.webp"]`):
  - `boar`, `water_deer`, `deer`, `raccoon_dog`, `leopard_cat`, `badger`, `magpie`, `male_pheasant`, `cormorant`
