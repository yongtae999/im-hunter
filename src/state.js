// Persistent state management backed by config/balance.json & localStorage

const STORAGE_KEY = 'im_hunter_save_v2';

export function formatWon(amount, showSign = false) {
  const num = Math.round(amount);
  const absStr = Math.abs(num).toLocaleString('ko-KR');
  if (showSign) {
    if (num > 0) return `+${absStr}원`;
    if (num < 0) return `-${absStr}원`;
    return `0원`;
  }
  return `${num < 0 ? '-' : ''}${absStr}원`;
}

export class GameState {
  constructor(balance) {
    this.balance = balance;
    this.isDemoMode = false;
    this._normalSnapshot = null;
    this.data = this._createDefaultState();
    this.load();
  }

  _createDefaultState() {
    const b = this.balance;
    const defaultWeapon = b.weapons.find((w) => w.defaultOwned) || b.weapons[0];
    const defaultAmmo = b.ammo[0];
    const defaultChar = b.characters[0];

    const ammoStock = {};
    for (const a of b.ammo) {
      ammoStock[a.id] = 0;
    }

    return {
      playerName: '김헌터',
      characterId: defaultChar.id,
      licensePassed: false,
      bestQuizScore: null,
      cash: b.economy.startingCash,
      ownedWeapons: [defaultWeapon.id],
      equippedWeaponId: defaultWeapon.id,
      ammoStock,
      equippedAmmoId: defaultAmmo.id,
      ownedThermal: [],
      equippedThermalId: null,
      ownedDogs: [],
      equippedDogId: null,
      selectedMapId: b.maps[0].id,
      practiceSpecies: 'boar',
      speciesRatio: { ...b.difficultyDefaults.speciesRatio },
      totalCaptures: { boar: 0, water_deer: 0, magpie: 0 },
      missionsCompleted: 0
    };
  }

  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem('im_hunter_save_v1');
      if (!raw) return;
      const parsed = JSON.parse(raw);
      const defaults = this._createDefaultState();
      this.data = {
        ...defaults,
        ...parsed,
        ammoStock: {
          ...defaults.ammoStock,
          ...(parsed.ammoStock || {})
        },
        speciesRatio: {
          ...defaults.speciesRatio,
          ...(parsed.speciesRatio || {})
        },
        totalCaptures: {
          ...defaults.totalCaptures,
          ...(parsed.totalCaptures || {})
        }
      };

      // Migrate v1 ownedGear if present
      if (Array.isArray(parsed.ownedGear)) {
        if (parsed.ownedGear.includes('thermal_camera') && !this.data.ownedThermal.includes('thermal_t3')) {
          this.data.ownedThermal.push('thermal_t3');
          this.data.equippedThermalId = 'thermal_t3';
        }
        if (parsed.ownedGear.includes('hunting_dog') && !this.data.ownedDogs.includes('dog_t2')) {
          this.data.ownedDogs.push('dog_t2');
          this.data.equippedDogId = 'dog_t2';
        }
      }
    } catch {
      // Ignore corrupt localStorage and keep defaults
    }
  }

  save() {
    if (this.isDemoMode) return; // Never overwrite normal localStorage save during demo mode
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      // Storage quota or private browsing
    }
  }

  enterDemoMode() {
    if (this.isDemoMode) return;
    this._normalSnapshot = JSON.parse(JSON.stringify(this.data));
    const dp = this.balance.demoPreset || {};
    const ammoStock = {};
    for (const a of this.balance.ammo) {
      ammoStock[a.id] = a.id === (dp.ammoId || 'federal') ? (dp.ammoCount || 500) : 0;
    }

    this.isDemoMode = true;
    this.data = {
      ...this._createDefaultState(),
      playerName: dp.playerName || '시연 대원 (DEMO)',
      characterId: this.data.characterId,
      licensePassed: dp.licensePassed !== undefined ? dp.licensePassed : true,
      bestQuizScore: 100,
      cash: dp.cash ?? 5000000,
      ownedWeapons: this.balance.weapons.map((w) => w.id),
      equippedWeaponId: dp.weaponId || 'beretta',
      ammoStock,
      equippedAmmoId: dp.ammoId || 'federal',
      ownedThermal: this.balance.gear.thermal.map((t) => t.id),
      equippedThermalId: dp.thermalId || 'thermal_t3',
      ownedDogs: this.balance.gear.dog.map((d) => d.id),
      equippedDogId: dp.dogId || 'dog_t3',
      selectedMapId: this.data.selectedMapId,
      practiceSpecies: this.data.practiceSpecies,
      speciesRatio: { ...this.data.speciesRatio }
    };
  }

  exitDemoMode() {
    if (!this.isDemoMode) return;
    this.isDemoMode = false;
    if (this._normalSnapshot) {
      this.data = JSON.parse(JSON.stringify(this._normalSnapshot));
      this._normalSnapshot = null;
    } else {
      this.data = this._createDefaultState();
      this.load();
    }
  }

  getEquippedWeapon() {
    return this.balance.weapons.find((w) => w.id === this.data.equippedWeaponId) || this.balance.weapons[0];
  }

  getEquippedAmmo() {
    return this.balance.ammo.find((a) => a.id === this.data.equippedAmmoId) || this.balance.ammo[0];
  }

  getEquippedAmmoCount() {
    return this.data.ammoStock[this.data.equippedAmmoId] || 0;
  }

  getEquippedThermal() {
    if (!this.data.equippedThermalId) return null;
    return this.balance.gear.thermal.find((t) => t.id === this.data.equippedThermalId) || null;
  }

  getEquippedDog() {
    if (!this.data.equippedDogId) return null;
    return this.balance.gear.dog.find((d) => d.id === this.data.equippedDogId) || null;
  }

  getCharacter() {
    return this.balance.characters.find((c) => c.id === this.data.characterId) || this.balance.characters[0];
  }

  hasWeapon(id) {
    return this.data.ownedWeapons.includes(id);
  }

  hasThermal(id) {
    return this.data.ownedThermal.includes(id);
  }

  hasDog(id) {
    return this.data.ownedDogs.includes(id);
  }

  canAfford(price) {
    return this.data.cash >= price;
  }

  spendCash(amount) {
    if (this.data.cash < amount) return false;
    this.data.cash -= amount;
    this.save();
    return true;
  }

  addCash(amount) {
    const floor = this.balance.economy.minCashFloor ?? 0;
    this.data.cash = Math.max(floor, this.data.cash + amount);
    this.save();
  }

  buyWeapon(weaponId) {
    const weapon = this.balance.weapons.find((w) => w.id === weaponId);
    if (!weapon || this.hasWeapon(weaponId)) return false;
    if (!this.spendCash(weapon.price)) return false;
    this.data.ownedWeapons.push(weaponId);
    this.data.equippedWeaponId = weaponId;
    this.save();
    return true;
  }

  equipWeapon(weaponId) {
    if (!this.hasWeapon(weaponId)) return false;
    this.data.equippedWeaponId = weaponId;
    this.save();
    return true;
  }

  buyAmmoPack(ammoId) {
    const ammo = this.balance.ammo.find((a) => a.id === ammoId);
    if (!ammo) return false;
    if (!this.spendCash(ammo.price)) return false;
    this.data.ammoStock[ammoId] = (this.data.ammoStock[ammoId] || 0) + ammo.packSize;
    this.data.equippedAmmoId = ammoId;
    this.save();
    return true;
  }

  equipAmmo(ammoId) {
    const ammo = this.balance.ammo.find((a) => a.id === ammoId);
    if (!ammo) return false;
    this.data.equippedAmmoId = ammoId;
    this.save();
    return true;
  }

  consumeEquippedAmmo(count = 1) {
    const id = this.data.equippedAmmoId;
    const current = this.data.ammoStock[id] || 0;
    if (current < count) return false;
    this.data.ammoStock[id] = current - count;
    this.save();
    return true;
  }

  buyThermal(thermalId) {
    const item = this.balance.gear.thermal.find((t) => t.id === thermalId);
    if (!item || this.hasThermal(thermalId)) return false;
    if (!this.spendCash(item.price)) return false;
    this.data.ownedThermal.push(thermalId);
    this.data.equippedThermalId = thermalId;
    this.save();
    return true;
  }

  equipThermal(thermalId) {
    if (!this.hasThermal(thermalId)) return false;
    this.data.equippedThermalId = thermalId;
    this.save();
    return true;
  }

  buyDog(dogId) {
    const item = this.balance.gear.dog.find((d) => d.id === dogId);
    if (!item || this.hasDog(dogId)) return false;
    if (!this.spendCash(item.price)) return false;
    this.data.ownedDogs.push(dogId);
    this.data.equippedDogId = dogId;
    this.save();
    return true;
  }

  equipDog(dogId) {
    if (!this.hasDog(dogId)) return false;
    this.data.equippedDogId = dogId;
    this.save();
    return true;
  }

  recordQuizResult(score) {
    const passScore = this.balance.quiz.passScore;
    if (this.data.bestQuizScore === null || score > this.data.bestQuizScore) {
      this.data.bestQuizScore = score;
    }
    if (score >= passScore) {
      this.data.licensePassed = true;
    }
    this.save();
  }
}
