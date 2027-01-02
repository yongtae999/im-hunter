import { formatWon } from './state.js?v=2.13.0';
import { sound } from './audio.js?v=2.13.0';
import { getItemIllustrationSvg } from './art.js?v=2.13.0';

export class ShopController {
  constructor(balance, state, callbacks) {
    this.balance = balance;
    this.state = state;
    this.callbacks = callbacks;

    this.activeCategory = 'weapons';
    this.activeWeaponSub = 'night'; // 'night' | 'air'
    this.activeGearSub = 'thermal'; // 'thermal' | 'dog'
    this.selectedIds = {
      weapons: state.data.equippedWeaponId,
      air: state.data.equippedAirRifleId,
      ammo: state.data.equippedAmmoId,
      thermal: state.data.equippedThermalId || balance.gear.thermal[0].id,
      dog: state.data.equippedDogId || balance.gear.dog[0].id,
      consumables: (balance.consumables && balance.consumables[0]?.id) || 'breath_stabilizer'
    };

    this.els = {
      tabs: Array.from(document.querySelectorAll('.shop-tab')),
      compareCard: document.getElementById('shop-compare-card'),
      itemList: document.getElementById('shop-item-list')
    };

    this.els.tabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        sound.playClick();
        this.activeCategory = tab.dataset.cat;
        this.render();
      });
    });
  }

  render() {
    this.els.tabs.forEach((t) => {
      t.classList.toggle('active', t.dataset.cat === this.activeCategory);
    });

    if (this.activeCategory === 'weapons') {
      this._renderWeaponsRoot();
    } else if (this.activeCategory === 'ammo') {
      this._renderAmmo();
    } else if (this.activeCategory === 'gear') {
      this._renderGear();
    } else {
      this._renderConsumables();
    }
  }

  _buildTradeoffHtml(item) {
    if (!item.pro && !item.con) return '';
    return `
      <div class="tradeoff-tags">
        ${item.pro ? `<span class="tradeoff-pill pro">👍 ${item.pro}</span>` : ''}
        ${item.con ? `<span class="tradeoff-pill con">👎 ${item.con}</span>` : ''}
      </div>
    `;
  }

  _buildStatBarRow(label, selectedVal, equippedVal, displayText, unitDeltaSuffix = '', lowerIsBetter = false, customDiff = null, fillOverride = null, markerOverride = null) {
    const diff = customDiff !== null ? customDiff : (selectedVal - equippedVal);
    let deltaClass = 'same';
    let deltaLabel = '동일';

    if (diff !== 0) {
      const isBetter = lowerIsBetter ? diff < 0 : diff > 0;
      deltaClass = isBetter ? 'up' : 'down';
      deltaLabel = diff > 0 ? `+${diff}${unitDeltaSuffix}` : `${diff}${unitDeltaSuffix}`;
    }

    const fillPct = Math.max(0, Math.min(100, fillOverride !== null ? fillOverride : selectedVal));
    const markerPct = Math.max(0, Math.min(100, markerOverride !== null ? markerOverride : equippedVal));

    return `
      <div class="stat-row">
        <div class="stat-row-top">
          <span class="stat-label">${label}</span>
          <span class="stat-values mono">
            <span>${displayText}</span>
            <span class="delta-badge ${deltaClass}">${deltaLabel}</span>
          </span>
        </div>
        <div class="stat-track">
          <div class="stat-fill-selected" style="width: ${fillPct}%"></div>
          <div class="stat-marker-equipped" style="left: calc(${markerPct}% - 1.5px)" title="현재 장착 수치"></div>
        </div>
      </div>
    `;
  }

  _renderWeaponsRoot() {
    const isNight = this.activeWeaponSub === 'night';
    const subTabsHtml = `
      <div class="gear-subtabs">
        <button id="subtab-w-night" class="gear-subtab ${isNight ? 'active' : ''}" type="button">🌙 야간 엽총 (5종)</button>
        <button id="subtab-w-air" class="gear-subtab ${!isNight ? 'active' : ''}" type="button">☀️ 주간 공기총 (3종)</button>
      </div>
    `;

    if (isNight) {
      this._renderNightWeapons(subTabsHtml);
    } else {
      this._renderAirRifles(subTabsHtml);
    }

    document.getElementById('subtab-w-night')?.addEventListener('click', () => {
      sound.playClick();
      this.activeWeaponSub = 'night';
      this.render();
    });
    document.getElementById('subtab-w-air')?.addEventListener('click', () => {
      sound.playClick();
      this.activeWeaponSub = 'air';
      this.render();
    });
  }

  _renderNightWeapons(subTabsHtml) {
    const weapons = this.balance.weapons;
    const equipped = this.state.getEquippedWeapon();
    const selected = weapons.find((w) => w.id === this.selectedIds.weapons) || equipped;
    this.selectedIds.weapons = selected.id;

    const owned = this.state.hasWeapon(selected.id);
    const isEquipped = equipped.id === selected.id;
    const affordable = this.state.canAfford(selected.price);

    let actionBtnHtml = '';
    if (isEquipped) {
      actionBtnHtml = `<button class="btn btn-secondary full mt-12" disabled>현재 장착 중</button>`;
    } else if (owned) {
      actionBtnHtml = `<button id="btn-shop-action" class="btn btn-accent full mt-12" type="button">이 총기 장착하기</button>`;
    } else {
      actionBtnHtml = `<button id="btn-shop-action" class="btn btn-primary full mt-12" type="button" ${affordable ? '' : 'disabled'}>
        ${affordable ? `${formatWon(selected.price)} 구매 및 장착` : `잔액 부족 (${formatWon(selected.price)})`}
      </button>`;
    }

    this.els.compareCard.innerHTML = `
      ${subTabsHtml}
      <div class="compare-header mt-12">
        <div>
          <h3 class="compare-title">${selected.fullName}</h3>
          <p class="card-sub">${selected.description}</p>
        </div>
        <span class="compare-price mono">${selected.price === 0 ? '기본 지급' : formatWon(selected.price)}</span>
      </div>
      ${getItemIllustrationSvg('weapons', selected.id)}
      ${this._buildTradeoffHtml(selected)}
      <div class="compare-vs-label">비교 기준: 현재 장착 총기 <strong>${equipped.name}</strong> (흰색 세로선)</div>
      <div class="stat-bars">
        ${this._buildStatBarRow('반동제어', selected.stats.recoilControl, equipped.stats.recoilControl, `${selected.stats.recoilControl}`)}
        ${this._buildStatBarRow('장전속도', selected.stats.reloadSpeed, equipped.stats.reloadSpeed, `${selected.stats.reloadSpeed}`)}
        ${this._buildStatBarRow('조준안정감', selected.stats.aimStability, equipped.stats.aimStability, `${selected.stats.aimStability}`)}
      </div>
      <div class="card-sub mt-12 mono">탄창 ${selected.magSize}발 · 재장전 ${selected.gameplay.reloadDurationSec}초 · 연사 ${selected.gameplay.fireCooldownSec}초</div>
      ${actionBtnHtml}
    `;

    document.getElementById('btn-shop-action')?.addEventListener('click', () => {
      sound.playClick();
      if (owned) {
        this.state.equipWeapon(selected.id);
      } else {
        this.state.buyWeapon(selected.id);
      }
      this.callbacks.onStateChange();
      this.render();
    });

    this.els.itemList.innerHTML = '';
    weapons.forEach((w) => {
      const wOwned = this.state.hasWeapon(w.id);
      const wEq = equipped.id === w.id;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `shop-item-card ${w.id === selected.id ? 'selected' : ''}`;
      card.innerHTML = `
        <div class="shop-item-left">
          ${getItemIllustrationSvg('weapons', w.id, true)}
          <div>
            <div class="shop-item-name">${w.name} <span class="card-sub">(${w.fullName})</span></div>
            <div class="shop-item-meta mono">반동 ${w.stats.recoilControl} · 장전 ${w.stats.reloadSpeed} · 안정 ${w.stats.aimStability} · ${w.magSize}발</div>
            <div class="shop-item-tradeoff">${w.pro || ''}</div>
          </div>
        </div>
        <div class="shop-item-right">
          <span class="mono">${w.price === 0 ? '기본' : formatWon(w.price)}</span>
          <span class="status-tag ${wEq ? 'passed' : wOwned ? '' : 'locked'}">${wEq ? '장착 중' : wOwned ? '보유 중' : '미보유'}</span>
        </div>
      `;
      card.addEventListener('click', () => {
        sound.playClick();
        this.selectedIds.weapons = w.id;
        this.render();
      });
      this.els.itemList.appendChild(card);
    });
  }

  _renderAirRifles(subTabsHtml) {
    const list = this.balance.airRifles || [];
    const equipped = this.state.getEquippedAirRifle();
    const selected = list.find((w) => w.id === this.selectedIds.air) || equipped;
    this.selectedIds.air = selected.id;

    const owned = this.state.hasAirRifle(selected.id);
    const isEquipped = equipped && equipped.id === selected.id;
    const affordable = this.state.canAfford(selected.price);

    let actionBtnHtml = '';
    if (isEquipped) {
      actionBtnHtml = `<button class="btn btn-secondary full mt-12" disabled>주간 조류모드 장착 중</button>`;
    } else if (owned) {
      actionBtnHtml = `<button id="btn-air-action" class="btn btn-accent full mt-12" type="button">이 공기총 장착하기</button>`;
    } else {
      actionBtnHtml = `<button id="btn-air-action" class="btn btn-primary full mt-12" type="button" ${affordable ? '' : 'disabled'}>
        ${affordable ? `${formatWon(selected.price)} 구매 및 장착` : `잔액 부족 (${formatWon(selected.price)})`}
      </button>`;
    }

    this.els.compareCard.innerHTML = `
      ${subTabsHtml}
      <div class="compare-header mt-12">
        <div>
          <h3 class="compare-title">${selected.fullName}</h3>
          <p class="card-sub">${selected.description}</p>
        </div>
        <span class="compare-price mono">${selected.price === 0 ? '기본 지급' : formatWon(selected.price)}</span>
      </div>
      ${getItemIllustrationSvg('air', selected.id)}
      ${this._buildTradeoffHtml(selected)}
      <div class="compare-vs-label">비교 기준: 현재 장착 공기총 <strong>${equipped.name}</strong> (주간 조류모드 적용)</div>
      <div class="stat-bars">
        ${this._buildStatBarRow('반동제어', selected.stats.recoilControl, equipped.stats.recoilControl, `${selected.stats.recoilControl}`)}
        ${this._buildStatBarRow('장전속도', selected.stats.reloadSpeed, equipped.stats.reloadSpeed, `${selected.stats.reloadSpeed}`)}
        ${this._buildStatBarRow('조준안정감', selected.stats.aimStability, equipped.stats.aimStability, `${selected.stats.aimStability}`)}
      </div>
      <div class="card-sub mt-12 mono">탄창 ${selected.magSize}발 · 무료 납탄 ${selected.startingPellets}발 · 연사 ${selected.gameplay.fireCooldownSec}초</div>
      ${actionBtnHtml}
    `;

    document.getElementById('btn-air-action')?.addEventListener('click', () => {
      sound.playClick();
      if (owned) {
        this.state.equipAirRifle(selected.id);
      } else {
        this.state.buyAirRifle(selected.id);
      }
      this.callbacks.onStateChange();
      this.render();
    });

    this.els.itemList.innerHTML = '';
    list.forEach((w) => {
      const wOwned = this.state.hasAirRifle(w.id);
      const wEq = equipped.id === w.id;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `shop-item-card ${w.id === selected.id ? 'selected' : ''}`;
      card.innerHTML = `
        <div class="shop-item-left">
          ${getItemIllustrationSvg('air', w.id, true)}
          <div>
            <div class="shop-item-name">${w.name} <span class="card-sub">(${w.magSize}발 · 무료납탄 ${w.startingPellets}발)</span></div>
            <div class="shop-item-meta mono">반동 ${w.stats.recoilControl} · 장전 ${w.stats.reloadSpeed} · 안정 ${w.stats.aimStability}</div>
            <div class="shop-item-tradeoff">${w.pro || ''}</div>
          </div>
        </div>
        <div class="shop-item-right">
          <span class="mono">${w.price === 0 ? '기본' : formatWon(w.price)}</span>
          <span class="status-tag ${wEq ? 'passed' : wOwned ? '' : 'locked'}">${wEq ? '장착 중' : wOwned ? '보유 중' : '미보유'}</span>
        </div>
      `;
      card.addEventListener('click', () => {
        sound.playClick();
        this.selectedIds.air = w.id;
        this.render();
      });
      this.els.itemList.appendChild(card);
    });
  }

  _renderAmmo() {
    const ammoList = this.balance.ammo;
    const equipped = this.state.getEquippedAmmo();
    const selected = ammoList.find((a) => a.id === this.selectedIds.ammo) || equipped;
    this.selectedIds.ammo = selected.id;

    const stock = this.state.data.ammoStock[selected.id] || 0;
    const isEquipped = equipped.id === selected.id;
    const affordable = this.state.canAfford(selected.price);
    const rangeMeterDiff = selected.stats.effectiveRangeMeters - equipped.stats.effectiveRangeMeters;

    this.els.compareCard.innerHTML = `
      <div class="compare-header">
        <div>
          <h3 class="compare-title">${selected.fullName}</h3>
          <p class="card-sub">${selected.description}</p>
        </div>
        <span class="compare-price mono">${formatWon(selected.price)}</span>
      </div>
      ${getItemIllustrationSvg('ammo', selected.id)}
      ${this._buildTradeoffHtml(selected)}
      <div class="compare-vs-label">비교 기준: 현재 장착 실탄 <strong>${equipped.name}</strong> · 보유 수량 <strong class="mono">${stock}발</strong></div>
      <div class="stat-bars">
        ${this._buildStatBarRow(
          '유효 살상범위',
          selected.stats.effectiveRange,
          equipped.stats.effectiveRange,
          `${selected.stats.effectiveRangeMeters}m (${selected.stats.effectiveRange})`,
          'm',
          false,
          rangeMeterDiff
        )}
        ${this._buildStatBarRow('저지력', selected.stats.stoppingPower, equipped.stats.stoppingPower, `${selected.stats.stoppingPower}`)}
        ${this._buildStatBarRow('탄속', selected.stats.muzzleVelocity, equipped.stats.muzzleVelocity, `${selected.stats.muzzleVelocity}`)}
      </div>
      <div class="btn-row mt-12">
        <button id="btn-buy-ammo" class="btn btn-primary full" type="button" ${affordable ? '' : 'disabled'}>
          ${affordable ? `100발 구매 (${formatWon(selected.price)})` : '잔액 부족'}
        </button>
        ${!isEquipped && stock > 0 ? `<button id="btn-equip-ammo" class="btn btn-accent" type="button">장착</button>` : ''}
      </div>
    `;

    document.getElementById('btn-buy-ammo')?.addEventListener('click', () => {
      sound.playClick();
      if (this.state.buyAmmoPack(selected.id)) {
        sound.playReload(1.2);
        this.callbacks.onStateChange();
        this.render();
      }
    });

    document.getElementById('btn-equip-ammo')?.addEventListener('click', () => {
      sound.playClick();
      this.state.equipAmmo(selected.id);
      this.callbacks.onStateChange();
      this.render();
    });

    this.els.itemList.innerHTML = '';
    ammoList.forEach((a) => {
      const aStock = this.state.data.ammoStock[a.id] || 0;
      const aEq = equipped.id === a.id;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `shop-item-card ${a.id === selected.id ? 'selected' : ''}`;
      card.innerHTML = `
        <div class="shop-item-left">
          ${getItemIllustrationSvg('ammo', a.id, true)}
          <div>
            <div class="shop-item-name">${a.name} <span class="card-sub">(100발)</span></div>
            <div class="shop-item-meta mono">사거리 ${a.stats.effectiveRangeMeters}m · 저지력 ${a.stats.stoppingPower} · 탄속 ${a.stats.muzzleVelocity}</div>
            <div class="shop-item-tradeoff">${a.pro || ''}</div>
          </div>
        </div>
        <div class="shop-item-right">
          <span class="mono">${formatWon(a.price)}</span>
          <span class="status-tag ${aEq ? 'passed' : aStock > 0 ? '' : 'locked'}">${aEq ? `장착 (${aStock}발)` : `보유 ${aStock}발`}</span>
        </div>
      `;
      card.addEventListener('click', () => {
        sound.playClick();
        this.selectedIds.ammo = a.id;
        this.render();
      });
      this.els.itemList.appendChild(card);
    });
  }

  _renderGear() {
    const isThermal = this.activeGearSub === 'thermal';
    const subTabsHtml = `
      <div class="gear-subtabs">
        <button id="subtab-thermal" class="gear-subtab ${isThermal ? 'active' : ''}" type="button">🌡️ 열화상 (${this.balance.gear.thermal.length}종)</button>
        <button id="subtab-dog" class="gear-subtab ${!isThermal ? 'active' : ''}" type="button">🐕 수렵견 (${this.balance.gear.dog.length}종)</button>
      </div>
    `;

    if (isThermal) {
      this._renderThermalGear(subTabsHtml);
    } else {
      this._renderDogGear(subTabsHtml);
    }

    document.getElementById('subtab-thermal')?.addEventListener('click', () => {
      sound.playClick();
      this.activeGearSub = 'thermal';
      this.render();
    });
    document.getElementById('subtab-dog')?.addEventListener('click', () => {
      sound.playClick();
      this.activeGearSub = 'dog';
      this.render();
    });
  }

  _renderThermalGear(subTabsHtml) {
    const list = this.balance.gear.thermal;
    const equipped = this.state.getEquippedThermal();
    const selected = list.find((t) => t.id === this.selectedIds.thermal) || list[0];
    this.selectedIds.thermal = selected.id;

    const baseRange = this.balance.visionAndDetection.baseNightVisionMeters;
    const eqRange = equipped ? equipped.rangeMeters : baseRange;
    const eqClarity = equipped ? equipped.stats.clarityScore : 20;
    const eqAssist = equipped ? equipped.stats.tacticalAssist : 15;
    const eqLabel = equipped ? `${equipped.tier}단계 ${equipped.name} (${eqRange}m)` : `미보유 기본 야간 (${baseRange}m)`;

    const owned = this.state.hasThermal(selected.id);
    const isEquipped = equipped && equipped.id === selected.id;
    const affordable = this.state.canAfford(selected.price);

    let actionBtnHtml = '';
    if (isEquipped) {
      actionBtnHtml = `<button class="btn btn-secondary full mt-12" disabled>현재 장착 중</button>`;
    } else if (owned) {
      actionBtnHtml = `<button id="btn-gear-action" class="btn btn-accent full mt-12" type="button">이 열화상 장착하기</button>`;
    } else {
      actionBtnHtml = `<button id="btn-gear-action" class="btn btn-primary full mt-12" type="button" ${affordable ? '' : 'disabled'}>
        ${affordable ? `${formatWon(selected.price)} 구매 및 장착` : `잔액 부족 (${formatWon(selected.price)})`}
      </button>`;
    }

    this.els.compareCard.innerHTML = `
      ${subTabsHtml}
      <div class="compare-header mt-12">
        <div>
          <h3 class="compare-title">${selected.icon} ${selected.tier}단계 · ${selected.name}</h3>
          <p class="card-sub">${selected.description}</p>
        </div>
        <span class="compare-price mono">${formatWon(selected.price)}</span>
      </div>
      ${getItemIllustrationSvg('thermal', selected.id)}
      ${this._buildTradeoffHtml(selected)}
      <div class="compare-vs-label">비교 기준: <strong>${eqLabel}</strong> (흰색 세로선)</div>
      <div class="stat-bars">
        ${this._buildStatBarRow(
          '야간 탐지거리',
          selected.rangeMeters,
          eqRange,
          `${selected.rangeMeters}m`,
          'm',
          false,
          selected.rangeMeters - eqRange,
          (selected.rangeMeters / 1000) * 100,
          (eqRange / 1000) * 100
        )}
        ${this._buildStatBarRow('열원 선명도', selected.stats.clarityScore, eqClarity, `${selected.stats.clarityScore}`)}
        ${this._buildStatBarRow('전술 시야 지원', selected.stats.tacticalAssist, eqAssist, `${selected.stats.tacticalAssist}`)}
      </div>
      <div class="quiz-mini-summary mt-12">특수 효과: <strong>${selected.effectLabel}</strong></div>
      ${actionBtnHtml}
    `;

    document.getElementById('btn-gear-action')?.addEventListener('click', () => {
      sound.playClick();
      if (owned) {
        this.state.equipThermal(selected.id);
      } else if (this.state.buyThermal(selected.id)) {
        sound.playHit(true);
      }
      this.callbacks.onStateChange();
      this.render();
    });

    this.els.itemList.innerHTML = '';
    list.forEach((t) => {
      const tOwned = this.state.hasThermal(t.id);
      const tEq = equipped && equipped.id === t.id;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `shop-item-card ${t.id === selected.id ? 'selected' : ''}`;
      card.innerHTML = `
        <div class="shop-item-left">
          ${getItemIllustrationSvg('thermal', t.id, true)}
          <div>
            <div class="shop-item-name">${t.icon} ${t.tier}단계 · ${t.name}</div>
            <div class="shop-item-meta">${t.effectLabel}</div>
            <div class="shop-item-tradeoff">${t.pro || ''}</div>
          </div>
        </div>
        <div class="shop-item-right">
          <span class="mono">${formatWon(t.price)}</span>
          <span class="status-tag ${tEq ? 'passed' : tOwned ? '' : 'locked'}">${tEq ? '장착 중' : tOwned ? '보유 중' : '미보유'}</span>
        </div>
      `;
      card.addEventListener('click', () => {
        sound.playClick();
        this.selectedIds.thermal = t.id;
        this.render();
      });
      this.els.itemList.appendChild(card);
    });
  }

  _renderDogGear(subTabsHtml) {
    const list = this.balance.gear.dog;
    const equipped = this.state.getEquippedDog();
    const selected = list.find((d) => d.id === this.selectedIds.dog) || list[0];
    this.selectedIds.dog = selected.id;

    const basePing = this.balance.visionAndDetection.basePingIntervalSec;
    const eqPing = equipped ? equipped.pingIntervalSec : basePing;
    const eqTrack = equipped ? equipped.stats.trackingScore : 15;
    const eqAlert = equipped ? equipped.stats.alertScore : 10;
    const eqLabel = equipped ? `${equipped.tier}단계 ${equipped.name} (${eqPing}초)` : `미보유 기본 핑 (${basePing}초)`;

    const owned = this.state.hasDog(selected.id);
    const isEquipped = equipped && equipped.id === selected.id;
    const affordable = this.state.canAfford(selected.price);

    let actionBtnHtml = '';
    if (isEquipped) {
      actionBtnHtml = `<button class="btn btn-secondary full mt-12" disabled>현재 동행 중</button>`;
    } else if (owned) {
      actionBtnHtml = `<button id="btn-gear-action" class="btn btn-accent full mt-12" type="button">이 수렵견과 출동</button>`;
    } else {
      actionBtnHtml = `<button id="btn-gear-action" class="btn btn-primary full mt-12" type="button" ${affordable ? '' : 'disabled'}>
        ${affordable ? `${formatWon(selected.price)} 영입 및 동행` : `잔액 부족 (${formatWon(selected.price)})`}
      </button>`;
    }

    const pingToPct = (sec) => Math.max(15, Math.min(100, ((13 - sec) / 9) * 100));

    this.els.compareCard.innerHTML = `
      ${subTabsHtml}
      <div class="compare-header mt-12">
        <div>
          <h3 class="compare-title">${selected.icon} ${selected.tier}단계 · ${selected.name}</h3>
          <p class="card-sub">${selected.description}</p>
        </div>
        <span class="compare-price mono">${formatWon(selected.price)}</span>
      </div>
      ${getItemIllustrationSvg('dog', selected.id)}
      ${this._buildTradeoffHtml(selected)}
      <div class="compare-vs-label">비교 기준: <strong>${eqLabel}</strong> (흰색 세로선)</div>
      <div class="stat-bars">
        ${this._buildStatBarRow(
          '탐지 핑 주기 (짧을수록 우수)',
          selected.pingIntervalSec,
          eqPing,
          `${selected.pingIntervalSec}초`,
          '초',
          true,
          selected.pingIntervalSec - eqPing,
          pingToPct(selected.pingIntervalSec),
          pingToPct(eqPing)
        )}
        ${this._buildStatBarRow('추적 정밀도', selected.stats.trackingScore, eqTrack, `${selected.stats.trackingScore}`)}
        ${this._buildStatBarRow('위험 경보 능력', selected.stats.alertScore, eqAlert, `${selected.stats.alertScore}`)}
      </div>
      <div class="quiz-mini-summary mt-12">특수 효과: <strong>${selected.effectLabel}</strong></div>
      ${actionBtnHtml}
    `;

    document.getElementById('btn-gear-action')?.addEventListener('click', () => {
      sound.playClick();
      if (owned) {
        this.state.equipDog(selected.id);
      } else if (this.state.buyDog(selected.id)) {
        sound.playDogBark(false);
      }
      this.callbacks.onStateChange();
      this.render();
    });

    this.els.itemList.innerHTML = '';
    list.forEach((d) => {
      const dOwned = this.state.hasDog(d.id);
      const dEq = equipped && equipped.id === d.id;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `shop-item-card ${d.id === selected.id ? 'selected' : ''}`;
      card.innerHTML = `
        <div class="shop-item-left">
          ${getItemIllustrationSvg('dog', d.id, true)}
          <div>
            <div class="shop-item-name">${d.icon} ${d.tier}단계 · ${d.name}</div>
            <div class="shop-item-meta">${d.effectLabel}</div>
            <div class="shop-item-tradeoff">${d.pro || ''}</div>
          </div>
        </div>
        <div class="shop-item-right">
          <span class="mono">${formatWon(d.price)}</span>
          <span class="status-tag ${dEq ? 'passed' : dOwned ? '' : 'locked'}">${dEq ? '동행 중' : dOwned ? '보유 중' : '미보유'}</span>
        </div>
      `;
      card.addEventListener('click', () => {
        sound.playClick();
        this.selectedIds.dog = d.id;
        this.render();
      });
      this.els.itemList.appendChild(card);
    });
  }

  _renderConsumables() {
    const list = this.balance.consumables || [];
    const selected = list.find((c) => c.id === this.selectedIds.consumables) || list[0];
    this.selectedIds.consumables = selected.id;

    const count = this.state.getConsumableCount(selected.id);
    const active = this.state.data.activeConsumables.includes(selected.id);
    const affordable = this.state.canAfford(selected.price);

    this.els.compareCard.innerHTML = `
      <div class="compare-header">
        <div>
          <h3 class="compare-title">${selected.icon} ${selected.name}</h3>
          <p class="card-sub">${selected.description}</p>
        </div>
        <span class="compare-price mono">${formatWon(selected.price)}</span>
      </div>
      ${getItemIllustrationSvg('consumables', selected.id)}
      ${this._buildTradeoffHtml(selected)}
      <div class="quiz-mini-summary mt-12">효과: <strong>${selected.effectLabel}</strong> · 보유 <strong class="mono">${count}개</strong></div>
      <div class="btn-row mt-12">
        <button id="btn-buy-cons" class="btn btn-primary full" type="button" ${affordable ? '' : 'disabled'}>
          ${affordable ? `1개 구매 (${formatWon(selected.price)})` : '잔액 부족'}
        </button>
        ${count > 0 ? `<button id="btn-toggle-cons" class="btn ${active ? 'btn-accent' : 'btn-secondary'}" type="button">${active ? '출동 장착 중 ✓' : '출동 시 사용'}</button>` : ''}
      </div>
    `;

    document.getElementById('btn-buy-cons')?.addEventListener('click', () => {
      sound.playClick();
      if (this.state.buyConsumable(selected.id)) {
        sound.playHit(true);
        this.callbacks.onStateChange();
        this.render();
      }
    });

    document.getElementById('btn-toggle-cons')?.addEventListener('click', () => {
      sound.playClick();
      this.state.toggleConsumable(selected.id);
      this.callbacks.onStateChange();
      this.render();
    });

    this.els.itemList.innerHTML = '';
    list.forEach((c) => {
      const cnt = this.state.getConsumableCount(c.id);
      const isAct = this.state.data.activeConsumables.includes(c.id);
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `shop-item-card ${c.id === selected.id ? 'selected' : ''}`;
      card.innerHTML = `
        <div class="shop-item-left">
          ${getItemIllustrationSvg('consumables', c.id, true)}
          <div>
            <div class="shop-item-name">${c.icon} ${c.name}</div>
            <div class="shop-item-meta">${c.effectLabel}</div>
            <div class="shop-item-tradeoff">${c.pro || ''}</div>
          </div>
        </div>
        <div class="shop-item-right">
          <span class="mono">${formatWon(c.price)}</span>
          <span class="status-tag ${isAct ? 'passed' : cnt > 0 ? '' : 'locked'}">${isAct ? `장착 (${cnt}개)` : `보유 ${cnt}개`}</span>
        </div>
      `;
      card.addEventListener('click', () => {
        sound.playClick();
        this.selectedIds.consumables = c.id;
        this.render();
      });
      this.els.itemList.appendChild(card);
    });
  }
}
