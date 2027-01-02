// 2.5D Background & Sprite Asset Loader with Automatic Procedural Canvas Fallback
// - Reads ./assets/manifest.json so unplaced art assets produce zero 404/console errors
// - Supports single sprite path or walk-cycle frame arrays (e.g. ["boar_0.webp", "boar_1.webp"])

class AssetLoader {
  constructor() {
    this.bgImages = new Map();
    this.foliageImages = new Map();
    this.spriteFrames = new Map();
    this._loaded = false;
  }

  async preload(version = '') {
    if (this._loaded) return;
    this._loaded = true;
    const q = version ? `?v=${encodeURIComponent(version)}` : '';
    try {
      const res = await fetch(`./assets/manifest.json${q}`);
      if (!res.ok) return;
      const manifest = await res.json();
      if (!manifest || typeof manifest !== 'object') return;

      if (manifest.bg && typeof manifest.bg === 'object') {
        Object.entries(manifest.bg).forEach(([mapId, url]) => {
          if (typeof url === 'string' && url.trim()) {
            this._loadImage(`${url}${q}`).then((img) => {
              if (img) this.bgImages.set(mapId, img);
            });
          }
        });
      }

      if (manifest.foliage && typeof manifest.foliage === 'object') {
        Object.entries(manifest.foliage).forEach(([foliageId, url]) => {
          if (typeof url === 'string' && url.trim()) {
            this._loadImage(`${url}${q}`).then((img) => {
              if (img) this.foliageImages.set(foliageId, img);
            });
          }
        });
      }

      if (manifest.sprites && typeof manifest.sprites === 'object') {
        Object.entries(manifest.sprites).forEach(([speciesId, entry]) => {
          const urls = Array.isArray(entry) ? entry : (typeof entry === 'string' ? [entry] : []);
          const clean = urls.filter((u) => typeof u === 'string' && u.trim());
          if (clean.length === 0) return;
          Promise.all(clean.map((u) => this._loadImage(`${u}${q}`))).then((imgs) => {
            const valid = imgs.filter(Boolean);
            if (valid.length > 0) this.spriteFrames.set(speciesId, valid);
          });
        });
      }
    } catch {
      // Silently fall back to procedural Canvas rendering
    }
  }

  _loadImage(src) {
    return new Promise((resolve) => {
      try {
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => resolve(img.naturalWidth > 0 ? img : null);
        img.onerror = () => resolve(null);
        img.src = src;
      } catch {
        resolve(null);
      }
    });
  }

  getBackground(mapId) {
    return this.bgImages.get(mapId) || null;
  }

  getFoliage(foliageId) {
    return this.foliageImages.get(foliageId) || null;
  }

  getSpriteFrame(speciesId, gaitPhase = 0) {
    const frames = this.spriteFrames.get(speciesId);
    if (!frames || frames.length === 0) return null;
    const idx = Math.abs(Math.floor(gaitPhase * 1.4)) % frames.length;
    return frames[idx] || frames[0];
  }
}

export const assets = new AssetLoader();
