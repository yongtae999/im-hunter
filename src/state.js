// Persistent state management backed by config/balance.json & localStorage

const STORAGE_KEY = 'im_hunter_save_v2';
const SETTINGS_KEY = 'im_hunter_settings_v1';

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
    this.settings = this._loadSettings();
    this.data = this._createDefaultState();
    this.load();
  }

  _loadSettings() {
    const defaults = {
      sfxVolume: 85,
      bgmVolume: 65,
      sfxMuted: false,
      bgmMuted: false,
      doubleTapFire: true
    };
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return defaults;
      const numOr = (v, fb) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : fb);
      return {
        sfxVolume: numOr(parsed.sfxVolume, defaults.sfxVolume),
        bgmVolume: numOr(parsed.bgmVolume, defaults.bgmVolume),
        sfxMuted: typeof parsed.sfxMuted === 'boolean' ? parsed.sfxMuted : defaults.sfxMuted,
        bgmMuted: typeof parsed.bgmMuted === 'boolean' ? parsed.bgmMuted : defaults.bgmMuted,
        doubleTapFire: typeof parsed.doubleTapFire === 'boolean' ? parsed.doubleTapFire : defaults.doubleTapFire
      };
    } catch {
      return defaults;
    }
  }

  saveSettings() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings));
    } catch {}
  }

  _createDefaultState() {
    const b = this.balance;
    const defaultWeapon = b.weapons.find((w) => w.defaultOwned) || b.weapons[0];
    const defaultAir = (b.airRifles || []).find((w) => w.defaultOwned) || b.airRifles?.[0];
    const defaultAmmo = b.ammo[0];
    const defaultChar = b.characters[0];

    const ammoStock = {};
    for (const a of b.ammo) {
      ammoStock[a.id] = 0;
    }

    const consumableStock = {};
    for (const c of (b.consumables || [])) {
      consumableStock[c.id] = 0;
    }

    return {
      schemaVersion: 3,
      playerName: '김헌터',
      characterId: defaultChar.id,
      licensePassed: false,
      bestQuizScore: null,
      cash: b.economy.startingCash,
      ownedWeapons: [defaultWeapon.id],
      equippedWeaponId: defaultWeapon.id,
      ownedAirRifles: defaultAir ? [defaultAir.id] : [],
      equippedAirRifleId: defaultAir ? defaultAir.id : 'air_rifle_default',
      ammoStock,
      equippedAmmoId: defaultAmmo.id,
      ownedThermal: [],
      equippedThermalId: null,
      ownedDogs: [],
      equippedDogId: null,
      consumableStock,
      activeConsumables: [],
      selectedMapId: b.maps[0].id,
      practiceSpecies: 'boar',
      speciesRatio: { ...b.difficultyDefaults.speciesRatio },
      totalCaptures: { boar: 0, water_deer: 0, magpie: 0, male_pheasant: 0, cormorant: 0 },
      missionsCompleted: 0,
      energy: {
        current: b.energy?.maxEnergy ?? 5,
        lastUpdateMs: Date.now(),
        dailyDate: this._todayKey(),
        dailyCount: 0
      },
      career: {
        sorties: 0,
        shotsFired: 0,
        hits: 0,
        captures: { boar: 0, water_deer: 0, magpie: 0, male_pheasant: 0, cormorant: 0 },
        protectedKills: 0,
        recentProtectedHistory: [],
        totalProfit: 0,
        bestSingleProfit: 0,
        codex: {
          observed: { deer: 0, raccoon_dog: 0, leopard_cat: 0, badger: 0 },
          rareBoarCaptures: 0,
          rareBoarSeen: 0
        }
      },
      daily: this._createDailyForDate(this._todayKstKey())
    };
  }

  _todayKstKey(nowMs = Date.now()) {
    const kst = new Date(nowMs + 9 * 3600 * 1000);
    return kst.toISOString().slice(0, 10);
  }

  _yesterdayKstKey(nowMs = Date.now()) {
    return this._todayKstKey(nowMs - 86400000);
  }

  _hashDateSeed(dateStr) {
    let h = 2166136261;
    for (let i = 0; i < dateStr.length; i++) {
      h ^= dateStr.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  _createDailyForDate(kstDate, prevStreak = 0, lastCompletedDate = null) {
    const seed = this._hashDateSeed(kstDate);
    const maps = this.balance.maps || [];
    const targetMap = maps[seed % Math.max(1, maps.length)] || { id: 'zone_bukhan', name: '북한산 북부 암릉' };

    const urgentPool = [
      { id: 'u_zone_clean', title: `${targetMap.name} 무오인 출동 1회`, type: 'zone_clean', targetMapId: targetMap.id, goal: 1, reward: 80000 },
      { id: 'u_observe', title: '야간 보호종 비사격 관찰 1회 달성', type: 'observe', goal: 1, reward: 80000 },
      { id: 'u_capture2', title: '유해조수 2마리 포획 완료', type: 'captures', goal: 2, reward: 80000 }
    ];
    const urgentTpl = urgentPool[(seed >>> 3) % urgentPool.length];

    const smallPool = [
      { id: 'm_sortie', title: '사격 기록 출동 1회 완료', type: 'active_sortie', goal: 1, reward: 30000 },
      { id: 'm_observe', title: '보호종 관찰 1회 성공', type: 'observe', goal: 1, reward: 40000 },
      { id: 'm_clean', title: '비허가 오인 0건 출동 1회', type: 'clean_sortie', goal: 1, reward: 35000 },
      { id: 'm_capture', title: '유해동물 2마리 포획', type: 'captures', goal: 2, reward: 40000 }
    ];
    const offset = (seed >>> 6) % smallPool.length;
    const picked = [0, 1, 2].map((i) => {
      const m = smallPool[(offset + i) % smallPool.length];
      return { ...m, progress: 0, completed: false };
    });

    return {
      date: kstDate,
      streakDays: prevStreak,
      lastCompletedDate,
      urgent: { ...urgentTpl, progress: 0, completed: false },
      missions: picked
    };
  }

  _getNormalDailyObj() {
    return this.isDemoMode && this._normalSnapshot
      ? this._normalSnapshot.daily
      : this.data.daily;
  }

  syncDaily(nowMs = Date.now()) {
    const today = this._todayKstKey(nowMs);
    const yesterday = this._yesterdayKstKey(nowMs);
    const d = this._getNormalDailyObj();
    if (!d || typeof d !== 'object' || d.date !== today) {
      const prevStreak = d && (d.lastCompletedDate === today || d.lastCompletedDate === yesterday)
        ? (d.streakDays || 0)
        : 0;
      const fresh = this._createDailyForDate(today, prevStreak, d?.lastCompletedDate || null);
      if (this.isDemoMode && this._normalSnapshot) {
        this._normalSnapshot.daily = fresh;
      } else {
        this.data.daily = fresh;
        this.save();
      }
    }
    return this._getNormalDailyObj();
  }

  getDailyStatus() {
    const d = this.syncDaily();
    return {
      ...d,
      isDemo: this.isDemoMode
    };
  }

  recordSortieDaily({ mapId, shotsFired, totalCaptures, protectedKillCount, observedCount }) {
    if (this.isDemoMode) {
      return { rewardsEarned: 0, completedTitles: [], streakDays: this.getDailyStatus().streakDays, streakUpdated: false };
    }
    const d = this.syncDaily();
    const today = this._todayKstKey();
    const yesterday = this._yesterdayKstKey();

    let rewardsEarned = 0;
    const completedTitles = [];
    const checkList = [d.urgent, ...(d.missions || [])].filter(Boolean);

    checkList.forEach((m) => {
      if (m.completed) return;
      let inc = 0;
      if (m.type === 'zone_clean' && mapId === m.targetMapId && protectedKillCount === 0 && shotsFired >= 1) inc = 1;
      else if (m.type === 'observe') inc = observedCount || 0;
      else if (m.type === 'captures') inc = totalCaptures || 0;
      else if (m.type === 'active_sortie' && shotsFired >= 1) inc = 1;
      else if (m.type === 'clean_sortie' && protectedKillCount === 0 && shotsFired >= 1) inc = 1;

      if (inc > 0) {
        m.progress = Math.min(m.goal, (m.progress || 0) + inc);
        if (m.progress >= m.goal) {
          m.completed = true;
          rewardsEarned += m.reward;
          completedTitles.push(m.title);
        }
      }
    });

    // Update KST streak when at least 1 real shot sortie is completed today
    let streakUpdated = false;
    if (shotsFired >= 1 && d.lastCompletedDate !== today) {
      d.streakDays = d.lastCompletedDate === yesterday ? (d.streakDays || 0) + 1 : 1;
      d.lastCompletedDate = today;
      streakUpdated = true;
    }

    if (rewardsEarned > 0) {
      this.addCash(rewardsEarned);
    }
    this.save();
    return { rewardsEarned, completedTitles, streakDays: d.streakDays, streakUpdated };
  }

  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem('im_hunter_save_v1');
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
      const defaults = this._createDefaultState();
      const nonNegInt = (v, fb) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : fb);
      const finiteNum = (v, fb) => (typeof v === 'number' && Number.isFinite(v) ? v : fb);

      const safeEnergy = {
        ...defaults.energy,
        ...(parsed.energy && typeof parsed.energy === 'object' ? parsed.energy : {})
      };
      const maxEnergy = this.balance.energy?.maxEnergy ?? 5;
      safeEnergy.current = Math.min(maxEnergy, nonNegInt(safeEnergy.current, defaults.energy.current));
      safeEnergy.dailyCount = nonNegInt(safeEnergy.dailyCount, 0);
      safeEnergy.lastUpdateMs = finiteNum(safeEnergy.lastUpdateMs, Date.now());

      const rawCareer = parsed.career && typeof parsed.career === 'object' ? parsed.career : {};
      const safeCareer = {
        ...defaults.career,
        sorties: nonNegInt(rawCareer.sorties, 0),
        shotsFired: nonNegInt(rawCareer.shotsFired, 0),
        hits: nonNegInt(rawCareer.hits, 0),
        protectedKills: nonNegInt(rawCareer.protectedKills, 0),
        totalProfit: finiteNum(rawCareer.totalProfit, 0),
        bestSingleProfit: finiteNum(rawCareer.bestSingleProfit, 0),
        captures: {
          boar: nonNegInt(rawCareer.captures?.boar, 0),
          water_deer: nonNegInt(rawCareer.captures?.water_deer, 0),
          magpie: nonNegInt(rawCareer.captures?.magpie, 0),
          male_pheasant: nonNegInt(rawCareer.captures?.male_pheasant, 0),
          cormorant: nonNegInt(rawCareer.captures?.cormorant, 0)
        },
        recentProtectedHistory: Array.isArray(rawCareer.recentProtectedHistory)
          ? rawCareer.recentProtectedHistory.filter((n) => typeof n === 'number' && Number.isFinite(n)).slice(-5)
          : [],
        codex: {
          observed: {
            deer: nonNegInt(rawCareer.codex?.observed?.deer, 0),
            raccoon_dog: nonNegInt(rawCareer.codex?.observed?.raccoon_dog, 0),
            leopard_cat: nonNegInt(rawCareer.codex?.observed?.leopard_cat, 0),
            badger: nonNegInt(rawCareer.codex?.observed?.badger, 0),
            egret: nonNegInt(rawCareer.codex?.observed?.egret, 0)
          },
          rareBoarCaptures: nonNegInt(rawCareer.codex?.rareBoarCaptures, 0),
          rareBoarSeen: nonNegInt(rawCareer.codex?.rareBoarSeen, 0)
        }
      };

      const rawDaily = parsed.daily && typeof parsed.daily === 'object' ? parsed.daily : null;
      const safeDaily = rawDaily && typeof rawDaily.date === 'string' && Array.isArray(rawDaily.missions) && rawDaily.urgent
        ? {
            date: rawDaily.date,
            streakDays: nonNegInt(rawDaily.streakDays, 0),
            lastCompletedDate: typeof rawDaily.lastCompletedDate === 'string' ? rawDaily.lastCompletedDate : null,
            urgent: rawDaily.urgent,
            missions: rawDaily.missions
          }
        : defaults.daily;

      this.data = {
        ...defaults,
        ...parsed,
        schemaVersion: 3,
        playerName: typeof parsed.playerName === 'string' && parsed.playerName.trim() ? parsed.playerName.trim() : defaults.playerName,
        cash: Math.max(this.balance.economy.minCashFloor ?? 0, finiteNum(parsed.cash, defaults.cash)),
        ownedWeapons: Array.isArray(parsed.ownedWeapons) && parsed.ownedWeapons.length > 0 ? parsed.ownedWeapons : defaults.ownedWeapons,
        ownedThermal: Array.isArray(parsed.ownedThermal) ? parsed.ownedThermal : [],
        ownedDogs: Array.isArray(parsed.ownedDogs) ? parsed.ownedDogs : [],
        ammoStock: {
          ...defaults.ammoStock,
          ...(parsed.ammoStock && typeof parsed.ammoStock === 'object' ? parsed.ammoStock : {})
        },
        consumableStock: {
          ...defaults.consumableStock,
          ...(parsed.consumableStock && typeof parsed.consumableStock === 'object' ? parsed.consumableStock : {})
        },
        activeConsumables: Array.isArray(parsed.activeConsumables) ? parsed.activeConsumables : [],
        ownedAirRifles: Array.isArray(parsed.ownedAirRifles) && parsed.ownedAirRifles.length > 0
          ? parsed.ownedAirRifles
          : defaults.ownedAirRifles,
        equippedAirRifleId: parsed.equippedAirRifleId || defaults.equippedAirRifleId,
        speciesRatio: {
          ...defaults.speciesRatio,
          ...(parsed.speciesRatio && typeof parsed.speciesRatio === 'object' ? parsed.speciesRatio : {})
        },
        totalCaptures: {
          ...defaults.totalCaptures,
          ...(parsed.totalCaptures && typeof parsed.totalCaptures === 'object' ? parsed.totalCaptures : {})
        },
        career: safeCareer,
        energy: safeEnergy,
        daily: safeDaily
      };
      this.syncEnergy();
      this.syncDaily();

      // Migrate v1/v2 (4-tier) saves to schemaVersion 3 (7-tier rank + codex + daily)
      if ((parsed.schemaVersion || 1) < 3) {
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
        this.save();
      }
    } catch {
      // Ignore corrupt localStorage and keep defaults
      this.data = this._createDefaultState();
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
      ownedAirRifles: (this.balance.airRifles || []).map((w) => w.id),
      equippedAirRifleId: dp.airRifleId || 'air_magnum_sniper',
      ammoStock,
      equippedAmmoId: dp.ammoId || 'federal',
      ownedThermal: this.balance.gear.thermal.map((t) => t.id),
      equippedThermalId: dp.thermalId || 'thermal_t3',
      ownedDogs: this.balance.gear.dog.map((d) => d.id),
      equippedDogId: dp.dogId || 'dog_t3',
      consumableStock: { breath_stabilizer: 3, lure_whistle: 3, recoil_pad: 3 },
      activeConsumables: [],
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

  getEquippedAirRifle() {
    const list = this.balance.airRifles || [];
    return list.find((w) => w.id === this.data.equippedAirRifleId) || list[0];
  }

  hasAirRifle(id) {
    return (this.data.ownedAirRifles || []).includes(id);
  }

  buyAirRifle(id) {
    const item = (this.balance.airRifles || []).find((w) => w.id === id);
    if (!item || this.hasAirRifle(id)) return false;
    if (!this.spendCash(item.price)) return false;
    this.data.ownedAirRifles.push(id);
    this.data.equippedAirRifleId = id;
    this.save();
    return true;
  }

  equipAirRifle(id) {
    if (!this.hasAirRifle(id)) return false;
    this.data.equippedAirRifleId = id;
    this.save();
    return true;
  }

  getConsumableCount(id) {
    return this.data.consumableStock?.[id] || 0;
  }

  buyConsumable(id) {
    const item = (this.balance.consumables || []).find((c) => c.id === id);
    if (!item) return false;
    if (!this.spendCash(item.price)) return false;
    this.data.consumableStock[id] = (this.data.consumableStock[id] || 0) + 1;
    if (!this.data.activeConsumables.includes(id)) {
      this.data.activeConsumables.push(id);
    }
    this.save();
    return true;
  }

  toggleConsumable(id) {
    if (this.getConsumableCount(id) <= 0) return false;
    const idx = this.data.activeConsumables.indexOf(id);
    if (idx >= 0) {
      this.data.activeConsumables.splice(idx, 1);
    } else {
      this.data.activeConsumables.push(id);
    }
    this.save();
    return true;
  }

  consumeActiveConsumablesForSortie() {
    const used = [];
    const remainingActive = [];
    for (const id of this.data.activeConsumables) {
      if ((this.data.consumableStock[id] || 0) > 0) {
        this.data.consumableStock[id] -= 1;
        const item = (this.balance.consumables || []).find((c) => c.id === id);
        if (item) used.push(item);
        if (this.data.consumableStock[id] > 0) {
          remainingActive.push(id);
        }
      }
    }
    this.data.activeConsumables = remainingActive;
    this.save();
    return used;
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

  _todayKey() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  _getNormalEnergyObj() {
    return this.isDemoMode && this._normalSnapshot
      ? this._normalSnapshot.energy
      : this.data.energy;
  }

  syncEnergy(nowMs = Date.now()) {
    const e = this._getNormalEnergyObj();
    if (!e) return;
    const cfg = this.balance.energy || { maxEnergy: 5, rechargeMs: 600000, dailySortieLimit: 15 };
    const today = this._todayKey();

    let dirty = false;
    if (e.dailyDate !== today) {
      e.dailyDate = today;
      e.dailyCount = 0;
      dirty = true;
    }

    // Clock rollback defense: never grant energy or negative countdown if system clock goes backwards
    if (typeof e.lastUpdateMs !== 'number' || nowMs < e.lastUpdateMs) {
      e.lastUpdateMs = nowMs;
      dirty = true;
    }

    if (e.current < cfg.maxEnergy) {
      const elapsed = nowMs - e.lastUpdateMs;
      const gained = Math.floor(elapsed / cfg.rechargeMs);
      if (gained > 0) {
        e.current = Math.min(cfg.maxEnergy, e.current + gained);
        e.lastUpdateMs = e.current >= cfg.maxEnergy ? nowMs : e.lastUpdateMs + gained * cfg.rechargeMs;
        dirty = true;
      }
    } else {
      e.lastUpdateMs = nowMs;
    }

    if (dirty && !this.isDemoMode) {
      this.save();
    }
  }

  getEnergyStatus(nowMs = Date.now()) {
    this.syncEnergy(nowMs);
    const e = this._getNormalEnergyObj();
    const cfg = this.balance.energy || { maxEnergy: 5, rechargeMs: 600000, costPerSortie: 1, dailySortieLimit: 15 };
    const msToNext = e.current >= cfg.maxEnergy
      ? 0
      : Math.max(0, cfg.rechargeMs - (nowMs - e.lastUpdateMs));
    return {
      current: e.current,
      max: cfg.maxEnergy,
      msToNext,
      dailyCount: e.dailyCount || 0,
      dailyLimit: cfg.dailySortieLimit,
      isDemo: this.isDemoMode
    };
  }

  consumeSortieEnergy(nowMs = Date.now()) {
    if (this.isDemoMode) return { ok: true };
    this.syncEnergy(nowMs);
    const e = this.data.energy;
    const cfg = this.balance.energy || { maxEnergy: 5, rechargeMs: 600000, costPerSortie: 1, dailySortieLimit: 15 };
    if ((e.dailyCount || 0) >= cfg.dailySortieLimit) {
      return { ok: false, reason: 'daily_limit' };
    }
    if (e.current < cfg.costPerSortie) {
      return { ok: false, reason: 'no_energy' };
    }
    const wasFull = e.current >= cfg.maxEnergy;
    e.current -= cfg.costPerSortie;
    e.dailyCount = (e.dailyCount || 0) + 1;
    if (wasFull) {
      e.lastUpdateMs = nowMs;
    }
    this.save();
    return { ok: true };
  }

  refillEnergyForTesting() {
    const e = this._getNormalEnergyObj();
    const cfg = this.balance.energy || { maxEnergy: 5 };
    if (!e) return;
    e.current = cfg.maxEnergy;
    e.lastUpdateMs = Date.now();
    e.dailyCount = 0;
    e.dailyDate = this._todayKey();
    if (!this.isDemoMode) {
      this.save();
    } else {
      // Persist normal snapshot back to localStorage so refill works even while inspecting Demo
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this._normalSnapshot));
      } catch {}
    }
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

  // Career stats & 4-tier Hunter Rank (strictly isolated from Demo Preset)
  getCareerSource() {
    return this.isDemoMode && this._normalSnapshot
      ? this._normalSnapshot.career
      : this.data.career;
  }

  recordSortieCareer({ shotsFired, hits, captures, protectedKillCount, netProfit, observedProtected, rareBoarCaptures, rareBoarSeen }) {
    if (this.isDemoMode) return { rankBefore: this.getHunterRank(), rankAfter: this.getHunterRank(), changed: 0 };

    const rankBefore = this.getHunterRank();
    const c = this.data.career;
    if (!c.codex) {
      c.codex = { observed: { deer: 0, raccoon_dog: 0, leopard_cat: 0 }, rareBoarCaptures: 0, rareBoarSeen: 0 };
    }
    c.sorties += 1;
    c.shotsFired += shotsFired || 0;
    c.hits += hits || 0;
    c.captures.boar += captures?.boar || 0;
    c.captures.water_deer += captures?.water_deer || 0;
    c.captures.magpie += captures?.magpie || 0;
    c.captures.male_pheasant += captures?.male_pheasant || 0;
    c.captures.cormorant = (c.captures.cormorant || 0) + (captures?.cormorant || 0);
    c.protectedKills += protectedKillCount || 0;
    if (observedProtected) {
      c.codex.observed.deer += observedProtected.deer || 0;
      c.codex.observed.raccoon_dog += observedProtected.raccoon_dog || 0;
      c.codex.observed.leopard_cat += observedProtected.leopard_cat || 0;
      c.codex.observed.badger = (c.codex.observed.badger || 0) + (observedProtected.badger || 0);
      c.codex.observed.egret = (c.codex.observed.egret || 0) + (observedProtected.egret || 0);
    }
    c.codex.rareBoarCaptures += rareBoarCaptures || 0;
    c.codex.rareBoarSeen += rareBoarSeen || 0;
    c.recentProtectedHistory.push(protectedKillCount || 0);
    if (c.recentProtectedHistory.length > 5) {
      c.recentProtectedHistory = c.recentProtectedHistory.slice(-5);
    }
    c.totalProfit += netProfit || 0;
    if ((netProfit || 0) > c.bestSingleProfit) {
      c.bestSingleProfit = netProfit;
    }

    this.save();
    const rankAfter = this.getHunterRank();
    const changed = rankAfter.tier - rankBefore.tier;
    return { rankBefore, rankAfter, changed };
  }

  getHunterRank() {
    const c = this.getCareerSource();
    const totalCaptures =
      (c.captures.boar || 0) +
      (c.captures.water_deer || 0) +
      (c.captures.magpie || 0) +
      (c.captures.male_pheasant || 0) +
      (c.captures.cormorant || 0);
    const accuracy = c.shotsFired > 0 ? Math.round((c.hits / c.shotsFired) * 100) : 0;
    const recent5 = c.recentProtectedHistory || [];
    const recent5ProtectedSum = recent5.reduce((acc, v) => acc + v, 0);
    const recent5Clean = recent5.length > 0 && recent5ProtectedSum === 0;
    const codex = c.codex || { observed: { deer: 0, raccoon_dog: 0, leopard_cat: 0, badger: 0 }, rareBoarCaptures: 0, rareBoarSeen: 0 };
    const totalObserved =
      (codex.observed?.deer || 0) +
      (codex.observed?.raccoon_dog || 0) +
      (codex.observed?.leopard_cat || 0) +
      (codex.observed?.badger || 0) +
      (codex.observed?.egret || 0);
    const rareBoars = codex.rareBoarCaptures || 0;
    const sorties = c.sorties || 0;

    // 7-tier composite Hunter Rank evaluation:
    // 7) 레전드포수: 포획>=75, 명중>=72%, 누적수익>=500만, 관찰>=12, 희귀 수퇘지>=3, 최근5판 무오인
    // 6) 마스터포수: 포획>=50, 명중>=66%, 누적수익>=250만, 희귀 수퇘지>=1, 최근5판 무오인
    // 5) 베테랑포수: 포획>=32, 명중>=58%, 출동>=10, 관찰>=6, 최근5판 무오인
    // 4) 숙련포수: 포획>=18, 명중>=48%, 관찰>=3, 최근5판 무오인
    // 3) 일반포수: 포획>=8, 명중>=38%, 관찰>=1, 최근5판 비허가<=1
    // 2) 수습포수: 포획>=3, 출동>=2, 명중>=25%
    // 1) 똥포수: 초기 시작 / 기준 미달
    let rank;
    if (totalCaptures >= 75 && accuracy >= 72 && c.totalProfit >= 5000000 && totalObserved >= 12 && rareBoars >= 3 && recent5Clean) {
      rank = { tier: 7, id: 'legend', icon: '★', name: '레전드포수', cls: 'rank-legend' };
    } else if (totalCaptures >= 50 && accuracy >= 66 && c.totalProfit >= 2500000 && rareBoars >= 1 && recent5Clean) {
      rank = { tier: 6, id: 'master', icon: '✦', name: '마스터포수', cls: 'rank-master' };
    } else if (totalCaptures >= 32 && accuracy >= 58 && sorties >= 10 && totalObserved >= 6 && recent5Clean) {
      rank = { tier: 5, id: 'veteran', icon: '▲', name: '베테랑포수', cls: 'rank-veteran' };
    } else if (totalCaptures >= 18 && accuracy >= 48 && totalObserved >= 3 && recent5Clean) {
      rank = { tier: 4, id: 'skilled', icon: '◆', name: '숙련포수', cls: 'rank-skilled' };
    } else if (totalCaptures >= 8 && accuracy >= 38 && totalObserved >= 1 && recent5ProtectedSum <= 1) {
      rank = { tier: 3, id: 'standard', icon: '◇', name: '일반포수', cls: 'rank-standard' };
    } else if (totalCaptures >= 3 && sorties >= 2 && accuracy >= 25) {
      rank = { tier: 2, id: 'apprentice', icon: '▹', name: '수습포수', cls: 'rank-apprentice' };
    } else {
      rank = { tier: 1, id: 'rookie', icon: '•', name: '똥포수', cls: 'rank-rookie' };
    }

    // Compute next rank requirements text
    let nextGoal = '최고 등급(7/7 레전드포수) 달성!';
    if (rank.tier === 1) {
      nextGoal = `다음 [수습포수]: 포획 ${Math.max(0, 3 - totalCaptures)}마리 · 출동 ${Math.max(0, 2 - sorties)}회 · 명중률 25%+`;
    } else if (rank.tier === 2) {
      nextGoal = `다음 [일반포수]: 포획 ${Math.max(0, 8 - totalCaptures)}마리 · 명중률 38%+ · 보호종 관찰 ${Math.max(0, 1 - totalObserved)}회`;
    } else if (rank.tier === 3) {
      nextGoal = `다음 [숙련포수]: 포획 ${Math.max(0, 18 - totalCaptures)}마리 · 명중률 48%+ · 관찰 ${Math.max(0, 3 - totalObserved)}회 · 최근 5판 무오인`;
    } else if (rank.tier === 4) {
      nextGoal = `다음 [베테랑포수]: 포획 ${Math.max(0, 32 - totalCaptures)}마리 · 출동 ${Math.max(0, 10 - sorties)}회 · 관찰 ${Math.max(0, 6 - totalObserved)}회 · 명중 58%+`;
    } else if (rank.tier === 5) {
      nextGoal = `다음 [마스터포수]: 포획 ${Math.max(0, 50 - totalCaptures)}마리 · 수익 ${formatWon(Math.max(0, 2500000 - c.totalProfit))} · 희귀 수퇘지 ${Math.max(0, 1 - rareBoars)}마리`;
    } else if (rank.tier === 6) {
      nextGoal = `다음 [레전드포수]: 포획 ${Math.max(0, 75 - totalCaptures)}마리 · 수익 ${formatWon(Math.max(0, 5000000 - c.totalProfit))} · 관찰 ${Math.max(0, 12 - totalObserved)}회 · 희귀 ${Math.max(0, 3 - rareBoars)}마리`;
    }

    return {
      ...rank,
      totalCaptures,
      totalObserved,
      rareBoars,
      accuracy,
      recent5Clean,
      recent5ProtectedSum,
      nextGoal,
      career: c
    };
  }
}
