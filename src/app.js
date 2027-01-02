import { GameState, formatWon } from './state.js?v=2.14.0';
import { QuizController } from './quiz.js?v=2.14.0';
import { ShopController } from './shop.js?v=2.14.0';
import { HuntingGameEngine } from './gameEngine.js?v=2.14.0';
import { sound } from './audio.js?v=2.14.0';
import { assets } from './assetsLoader.js?v=2.14.0';
import { getHunterAvatarSvg, getUiIconSvg, getZoneRidgeSvg } from './art.js?v=2.14.0';

class App {
  constructor() {
    this.balance = null;
    this.quizData = null;
    this.state = null;
    this.quiz = null;
    this.shop = null;
    this.engine = null;
    this.currentScreen = 'profile';
    this.lobbyMode = 'main';
    this.nextEnvCond = null;
    this.recordsTab = 'career';
  }

  _rollNextEnvironment() {
    const cfg = this.balance?.environmentConditions;
    if (!cfg) return null;
    const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
    this.nextEnvCond = {
      weather: pick(cfg.weathers),
      moon: pick(cfg.moons),
      battery: pick(cfg.batteries)
    };
    return this.nextEnvCond;
  }

  async init() {
    try {
      const [balanceRes, quizRes] = await Promise.all([
        fetch('./config/balance.json?v=2.14.0'),
        fetch('./data/license_quiz.json?v=2.14.0')
      ]);
      if (!balanceRes.ok || !quizRes.ok) {
        throw new Error('설정 또는 퀴즈 JSON 파일을 불러오지 못했습니다.');
      }
      this.balance = await balanceRes.json();
      this.quizData = await quizRes.json();
    } catch (err) {
      this._showAlert(
        '데이터 로드 오류',
        `로컬 서버 환경에서 실행해 주세요. (오류: ${err.message})`
      );
      return;
    }

    this.state = new GameState(this.balance);
    sound.applySettings(this.state.settings);
    sound.preloadSamples(this.balance?.meta?.version || '');
    assets.preload(this.balance?.meta?.version || '');

    this.quiz = new QuizController(this.quizData, this.balance, this.state, {
      onExit: () => this.navigate('profile'),
      onComplete: () => this.navigate('lobby'),
      onStateChange: () => this.renderAll()
    });

    this.shop = new ShopController(this.balance, this.state, {
      onStateChange: () => this.renderAll()
    });

    this.engine = new HuntingGameEngine(this.balance, this.state, {
      onSettlement: (report) => this._showSettlement(report)
    });

    this._bindGlobalUI();
    this._rollNextEnvironment();
    this._initOpeningScreen();
    this._initGuideAndTutorial();
    this.renderAll();
    this.navigate('profile');

    // Live 1-second energy recharge countdown ticker
    setInterval(() => {
      if (this.currentScreen === 'lobby') {
        this._renderEnergyBar();
      }
    }, 1000);
  }

  _initOpeningScreen() {
    const openingEl = document.getElementById('screen-opening');
    const enterBtn = document.getElementById('btn-opening-enter');
    const skipBtn = document.getElementById('btn-opening-skip');
    const replayBtn = document.getElementById('btn-replay-opening');

    const triggerIntroSound = () => {
      if (!openingEl.classList.contains('hidden')) {
        sound.playOpeningIntro();
      }
    };

    openingEl.addEventListener('pointerdown', (e) => {
      if (e.target === enterBtn || e.target === skipBtn) return;
      triggerIntroSound();
    });

    const closeOpening = () => {
      sound.fadeOutIntro(0.32);
      sound.playClick();
      openingEl.classList.add('hidden');
      if (this.currentScreen !== 'game') {
        sound.startAmbience('lobby');
      }
    };

    enterBtn.addEventListener('click', closeOpening);
    skipBtn.addEventListener('click', closeOpening);

    replayBtn?.addEventListener('click', () => {
      document.getElementById('modal-settings').classList.add('hidden');
      sound.stopAmbience();
      openingEl.classList.remove('hidden');
      sound.playOpeningIntro();
    });
  }

  _initGuideAndTutorial() {
    const TUTORIAL_KEY = 'im_hunter_tutorial_seen_v1';
    const guideModal = document.getElementById('modal-guide');
    const tutModal = document.getElementById('modal-tutorial');

    const openGuide = () => {
      sound.playClick();
      if (this.currentScreen === 'game') this.engine.setPaused(true);
      guideModal.classList.remove('hidden');
    };
    const closeGuide = () => {
      sound.playClick();
      guideModal.classList.add('hidden');
      if (this.currentScreen === 'game') this.engine.setPaused(false);
    };

    document.getElementById('btn-open-guide').addEventListener('click', openGuide);
    document.getElementById('btn-game-guide').addEventListener('click', openGuide);
    document.getElementById('btn-guide-close').addEventListener('click', closeGuide);
    document.getElementById('btn-guide-close-x').addEventListener('click', closeGuide);

    // Guide tabs
    document.querySelectorAll('.guide-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        sound.playClick();
        const key = tab.dataset.gtab;
        document.querySelectorAll('.guide-tab').forEach((t) => t.classList.toggle('active', t === tab));
        ['controls', 'modes', 'identify'].forEach((p) => {
          document.getElementById(`guide-panel-${p}`).classList.toggle('hidden', p !== key);
        });
      });
    });

    // 3-Step 30s Onboarding Tutorial
    const steps = [
      {
        icon: getUiIconSvg('lobby', 26),
        title: '1. 조준 & 조그셔틀 조작',
        text: '화면을 드래그해 조준하고, 좌측 하단 조그셔틀(▲/▼ 전진·후퇴, ◀/▶ 좌우 회전)로 거리를 조절하세요. 접근할수록 명중률이 오르지만 도주·돌진 위험도 함께 높아집니다.'
      },
      {
        icon: getUiIconSvg('moon', 24) + ' ' + getUiIconSvg('sun', 24),
        title: '2. 야간 본게임 vs 주간 조류 모드',
        text: '야간 본게임은 5개 산악 구역에서 열화상·수렵견으로 유해조수(멧돼지·고라니)에 대응합니다. 주간 조류 모드에서는 기본 공기총(무료 납탄)으로 까치·수꿩의 착지·이륙 타이밍을 노려보세요.'
      },
      {
        icon: getUiIconSvg('briefing', 26),
        title: '3. 외형 식별 & 정산 규칙',
        text: '인게임에는 허가/비허가 라벨이 표시되지 않습니다. 큰 가지뿔·흰 엉덩이의 사슴, 너구리, 삵 등 비허가 포획 시 벌금 -1,000,000원! (피격 상한 -100,000원, 0원 하한선 보호, 출동비 +20,000원)'
      }
    ];

    let stepIdx = 0;
    const renderTut = () => {
      const st = steps[stepIdx];
      document.getElementById('tut-step-badge').textContent = `${stepIdx + 1} / ${steps.length}`;
      document.getElementById('tut-body').innerHTML = `
        <div class="tut-icon">${st.icon}</div>
        <h3 class="tut-title">${st.title}</h3>
        <p class="tut-text">${st.text}</p>
      `;
      document.querySelectorAll('#tut-dots .tut-dot').forEach((dot, i) => {
        dot.classList.toggle('active', i === stepIdx);
      });
      document.getElementById('btn-tut-prev').disabled = stepIdx === 0;
      document.getElementById('btn-tut-next').textContent = stepIdx === steps.length - 1 ? '시작하기' : '다음 →';
    };

    const openTutorial = () => {
      stepIdx = 0;
      const chk = document.getElementById('chk-tut-hide');
      if (chk) chk.checked = false;
      renderTut();
      tutModal.classList.remove('hidden');
    };

    const closeTutorial = () => {
      if (document.getElementById('chk-tut-hide').checked) {
        try { localStorage.setItem(TUTORIAL_KEY, '1'); } catch {}
      }
      tutModal.classList.add('hidden');
    };

    document.getElementById('btn-guide-tutorial').addEventListener('click', () => {
      sound.playClick();
      guideModal.classList.add('hidden');
      openTutorial();
    });

    document.getElementById('btn-tut-prev').addEventListener('click', () => {
      if (stepIdx > 0) {
        sound.playClick();
        stepIdx -= 1;
        renderTut();
      }
    });

    document.getElementById('btn-tut-next').addEventListener('click', () => {
      sound.playClick();
      if (stepIdx < steps.length - 1) {
        stepIdx += 1;
        renderTut();
      } else {
        closeTutorial();
        if (this.currentScreen === 'game') this.engine.setPaused(false);
      }
    });

    // Show once automatically on first visit
    try {
      if (!localStorage.getItem(TUTORIAL_KEY)) {
        openTutorial();
      }
    } catch {
      openTutorial();
    }
  }

  _bindGlobalUI() {
    // Top bar & bottom nav
    document.getElementById('btn-nav-profile').addEventListener('click', () => {
      sound.playClick();
      this.navigate('profile');
    });

    // Settings modal + In-Game One-Tap Mute & Quick Audio Popover (SFX / AMB)
    const settingsModal = document.getElementById('modal-settings');
    const hudAudioPopover = document.getElementById('hud-audio-popover');
    const btnGameMute = document.getElementById('btn-game-mute');
    const btnGameAudioPanel = document.getElementById('btn-game-audio-panel');

    const syncSettingsUI = () => {
      const st = this.state.settings;
      document.getElementById('slider-sfx-vol').value = st.sfxVolume;
      document.getElementById('val-sfx-vol').textContent = st.sfxMuted ? '음소거' : `${st.sfxVolume}%`;
      document.getElementById('btn-sfx-mute').textContent = st.sfxMuted ? '해제' : '음소거';
      document.getElementById('slider-bgm-vol').value = st.bgmVolume;
      document.getElementById('val-bgm-vol').textContent = st.bgmMuted ? '음소거' : `${st.bgmVolume}%`;
      document.getElementById('btn-bgm-mute').textContent = st.bgmMuted ? '해제' : '음소거';
      document.getElementById('chk-double-tap-fire').checked = Boolean(st.doubleTapFire);

      // Sync In-Game Quick Audio Popover & One-Tap Mute Button
      const allMuted = Boolean(st.sfxMuted && st.bgmMuted);
      if (btnGameMute) {
        btnGameMute.classList.toggle('muted', allMuted);
        btnGameMute.innerHTML = getUiIconSvg(allMuted ? 'speaker_off' : 'speaker', 14);
        btnGameMute.title = allMuted ? '음소거 해제' : '원탭 음소거';
      }
      const hudSfxSlider = document.getElementById('hud-slider-sfx');
      const hudAmbSlider = document.getElementById('hud-slider-amb');
      const hudSfxVal = document.getElementById('hud-sfx-val');
      const hudAmbVal = document.getElementById('hud-amb-val');
      const hudSfxMute = document.getElementById('btn-hud-sfx-mute');
      const hudAmbMute = document.getElementById('btn-hud-amb-mute');
      if (hudSfxSlider) hudSfxSlider.value = st.sfxVolume;
      if (hudAmbSlider) hudAmbSlider.value = st.bgmVolume;
      if (hudSfxVal) hudSfxVal.textContent = st.sfxMuted ? 'MUTE' : `${st.sfxVolume}%`;
      if (hudAmbVal) hudAmbVal.textContent = st.bgmMuted ? 'MUTE' : `${st.bgmVolume}%`;
      if (hudSfxMute) {
        hudSfxMute.textContent = st.sfxMuted ? 'OFF' : 'ON';
        hudSfxMute.classList.toggle('is-muted', st.sfxMuted);
      }
      if (hudAmbMute) {
        hudAmbMute.textContent = st.bgmMuted ? 'OFF' : 'ON';
        hudAmbMute.classList.toggle('is-muted', st.bgmMuted);
      }
    };
    this._syncAudioUI = syncSettingsUI;
    syncSettingsUI();

    const stopEvt = (e) => e.stopPropagation();
    hudAudioPopover?.addEventListener('pointerdown', stopEvt);
    hudAudioPopover?.addEventListener('click', stopEvt);

    btnGameMute?.addEventListener('pointerdown', stopEvt);
    btnGameMute?.addEventListener('click', (e) => {
      e.stopPropagation();
      const st = this.state.settings;
      const nextMute = !(st.sfxMuted && st.bgmMuted);
      st.sfxMuted = nextMute;
      st.bgmMuted = nextMute;
      sound.applySettings(st);
      this.state.saveSettings();
      syncSettingsUI();
      if (!nextMute) sound.playClick();
    });

    btnGameAudioPanel?.addEventListener('pointerdown', stopEvt);
    btnGameAudioPanel?.addEventListener('click', (e) => {
      e.stopPropagation();
      sound.playClick();
      const willShow = hudAudioPopover.classList.contains('hidden');
      hudAudioPopover.classList.toggle('hidden', !willShow);
      btnGameAudioPanel.classList.toggle('active', willShow);
      if (willShow) syncSettingsUI();
    });

    document.getElementById('btn-hud-audio-close')?.addEventListener('click', (e) => {
      e.stopPropagation();
      sound.playClick();
      hudAudioPopover.classList.add('hidden');
      btnGameAudioPanel?.classList.remove('active');
    });

    document.getElementById('hud-slider-sfx')?.addEventListener('input', (e) => {
      this.state.settings.sfxVolume = Number(e.target.value);
      this.state.settings.sfxMuted = false;
      sound.applySettings(this.state.settings);
      this.state.saveSettings();
      syncSettingsUI();
    });
    document.getElementById('btn-hud-sfx-mute')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.state.settings.sfxMuted = !this.state.settings.sfxMuted;
      sound.applySettings(this.state.settings);
      this.state.saveSettings();
      syncSettingsUI();
    });
    document.getElementById('hud-slider-amb')?.addEventListener('input', (e) => {
      this.state.settings.bgmVolume = Number(e.target.value);
      this.state.settings.bgmMuted = false;
      sound.applySettings(this.state.settings);
      this.state.saveSettings();
      syncSettingsUI();
    });
    document.getElementById('btn-hud-amb-mute')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.state.settings.bgmMuted = !this.state.settings.bgmMuted;
      sound.applySettings(this.state.settings);
      this.state.saveSettings();
      syncSettingsUI();
    });
    const openSettings = () => {
      sound.playClick();
      syncSettingsUI();
      settingsModal.classList.remove('hidden');
    };
    const closeSettings = () => {
      sound.playClick();
      this.state.saveSettings();
      settingsModal.classList.add('hidden');
    };

    document.getElementById('btn-open-settings').addEventListener('click', openSettings);
    document.getElementById('btn-settings-close').addEventListener('click', closeSettings);
    document.getElementById('btn-settings-close-x').addEventListener('click', closeSettings);

    document.getElementById('slider-sfx-vol').addEventListener('input', (e) => {
      this.state.settings.sfxVolume = Number(e.target.value);
      this.state.settings.sfxMuted = false;
      sound.applySettings(this.state.settings);
      this.state.saveSettings();
      syncSettingsUI();
    });
    document.getElementById('btn-sfx-mute').addEventListener('click', () => {
      this.state.settings.sfxMuted = !this.state.settings.sfxMuted;
      sound.applySettings(this.state.settings);
      this.state.saveSettings();
      syncSettingsUI();
    });
    document.getElementById('btn-sfx-test').addEventListener('click', () => {
      sound.playTestSfx();
    });

    document.getElementById('slider-bgm-vol').addEventListener('input', (e) => {
      this.state.settings.bgmVolume = Number(e.target.value);
      this.state.settings.bgmMuted = false;
      sound.applySettings(this.state.settings);
      this.state.saveSettings();
      syncSettingsUI();
    });
    document.getElementById('btn-bgm-mute').addEventListener('click', () => {
      this.state.settings.bgmMuted = !this.state.settings.bgmMuted;
      sound.applySettings(this.state.settings);
      this.state.saveSettings();
      syncSettingsUI();
    });
    document.getElementById('btn-bgm-test').addEventListener('click', () => {
      sound.playTestBgm();
    });

    document.getElementById('chk-double-tap-fire').addEventListener('change', (e) => {
      this.state.settings.doubleTapFire = e.target.checked;
      this.state.saveSettings();
    });

    document.getElementById('btn-refill-energy').addEventListener('click', () => {
      sound.playHit(true);
      this.state.refillEnergyForTesting();
      this._renderEnergyBar();
      this._showAlert('에너지 충전 완료', '출동 에너지가 5/5로 즉시 충전되고 일일 출동 횟수가 초기화되었습니다.');
    });

    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playClick();
        this.navigate(btn.dataset.screen);
      });
    });

    // Profile screen
    const nameInput = document.getElementById('input-player-name');
    nameInput.value = this.state.data.playerName;
    nameInput.addEventListener('input', (e) => {
      const val = e.target.value.trim();
      this.state.data.playerName = val || '신입 대원';
      this.state.save();
      this._renderTopBar();
    });

    document.getElementById('btn-start-quiz').addEventListener('click', () => {
      sound.playClick();
      this.navigate('quiz');
      this.quiz.start();
    });

    document.getElementById('btn-go-lobby').addEventListener('click', () => {
      sound.playClick();
      this.navigate('lobby');
    });

    // Demo Preset toggle & exit buttons
    const handleDemoToggle = () => {
      sound.playClick();
      if (this.state.isDemoMode) {
        this.state.exitDemoMode();
      } else {
        this.state.enterDemoMode();
      }
      document.getElementById('input-player-name').value = this.state.data.playerName;
      this.renderAll();
    };

    document.getElementById('btn-toggle-demo-profile').addEventListener('click', handleDemoToggle);
    document.getElementById('btn-toggle-demo-lobby').addEventListener('click', handleDemoToggle);
    document.getElementById('btn-exit-demo-bar').addEventListener('click', () => {
      sound.playClick();
      this.state.exitDemoMode();
      document.getElementById('input-player-name').value = this.state.data.playerName;
      this.renderAll();
    });

    // Records, Daily & Codex modal triggers
    const openRecords = (tab = 'career') => {
      sound.playClick();
      this.recordsTab = tab;
      this._renderRecordsModal();
      document.getElementById('modal-records').classList.remove('hidden');
    };
    const closeRecords = () => {
      sound.playClick();
      document.getElementById('modal-records').classList.add('hidden');
    };
    document.getElementById('hud-rank-badge').addEventListener('click', () => openRecords('career'));
    document.getElementById('btn-open-records').addEventListener('click', () => openRecords('career'));
    document.getElementById('btn-open-codex-quick')?.addEventListener('click', () => openRecords('codex'));
    document.getElementById('btn-records-close').addEventListener('click', closeRecords);
    document.getElementById('btn-records-close-x').addEventListener('click', closeRecords);
    document.querySelectorAll('[data-rtab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playClick();
        this.recordsTab = btn.dataset.rtab;
        this._renderRecordsModal();
      });
    });

    // Lobby screen
    document.getElementById('btn-open-shop-quick').addEventListener('click', () => {
      sound.playClick();
      this.navigate('shop');
    });

    document.getElementById('btn-unlock-quiz').addEventListener('click', () => {
      sound.playClick();
      this.navigate('quiz');
      this.quiz.start();
    });

    document.querySelectorAll('.seg-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        sound.playClick();
        this.lobbyMode = tab.dataset.mode;
        this._renderLobbyModeTabs();
      });
    });

    // Difficulty sliders (Main Game night: water_deer & boar)
    const bindSlider = (id, key) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('input', (e) => {
        this.state.data.speciesRatio[key] = Number(e.target.value);
        this.state.save();
        this._renderDifficultySliders();
      });
    };
    bindSlider('slider-water-deer', 'water_deer');
    bindSlider('slider-boar', 'boar');

    // Deploy buttons
    document.getElementById('btn-deploy-bird').addEventListener('click', () => {
      sound.playClick();
      const energyRes = this.state.consumeSortieEnergy();
      if (!energyRes.ok) {
        this._showEnergyBlockAlert(energyRes.reason);
        return;
      }
      this.navigate('game');
      this.engine.startSession({ mode: 'bird' });
    });
    document.getElementById('btn-deploy-main').addEventListener('click', () => {
      sound.playClick();
      if (!this.state.data.licensePassed) {
        this._showAlert(
          '수렵면허 필요',
          '수렵면허 퀴즈에서 60점 이상 합격해야 본게임 야간 출동이 가능합니다.',
          '시험 응시',
          () => {
            this.navigate('quiz');
            this.quiz.start();
          },
          '닫기'
        );
        return;
      }

      const ammoCount = this.state.getEquippedAmmoCount();
      if (ammoCount <= 0) {
        this._showAlert(
          '실탄 부족',
          `현재 장착 중인 ${this.state.getEquippedAmmo().name} 실탄이 0발입니다. 상점에서 실탄(100발)을 구매하거나 연습게임을 이용하세요.`,
          '상점으로 이동',
          () => {
            this.shop.activeCategory = 'ammo';
            this.navigate('shop');
          },
          '취소'
        );
        return;
      }

      const energyRes = this.state.consumeSortieEnergy();
      if (!energyRes.ok) {
        this._showEnergyBlockAlert(energyRes.reason);
        return;
      }

      this.navigate('game');
      const envForSortie = this.nextEnvCond || this._rollNextEnvironment();
      this.engine.startSession({
        mode: 'main',
        mapId: this.state.data.selectedMapId,
        envCond: envForSortie
      });
    });

    document.getElementById('btn-deploy-practice').addEventListener('click', () => {
      sound.playClick();
      this.navigate('game');
      this.engine.startSession({
        mode: 'practice',
        practiceSpecies: this.state.data.practiceSpecies
      });
    });

    // Settlement buttons (roll fresh environment for next sortie)
    document.getElementById('btn-settle-lobby').addEventListener('click', () => {
      sound.playClick();
      this._rollNextEnvironment();
      document.getElementById('modal-settlement').classList.add('hidden');
      this.renderAll();
      this.navigate('lobby');
      sound.startAmbience('lobby');
    });

    document.getElementById('btn-settle-shop').addEventListener('click', () => {
      sound.playClick();
      this._rollNextEnvironment();
      document.getElementById('modal-settlement').classList.add('hidden');
      this.renderAll();
      this.navigate('shop');
      sound.startAmbience('lobby');
    });
  }

  navigate(screenName) {
    this.currentScreen = screenName;
    document.querySelectorAll('.screen').forEach((sec) => {
      sec.classList.toggle('active', sec.id === `screen-${screenName}`);
    });

    const hideChrome = screenName === 'game' || screenName === 'quiz';
    document.getElementById('top-bar').classList.toggle('hidden', screenName === 'game');
    document.getElementById('bottom-nav').classList.toggle('hidden', hideChrome);
    document.getElementById('demo-active-bar').classList.toggle('hidden', !this.state.isDemoMode || screenName === 'game');

    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.screen === screenName);
    });

    if (screenName !== 'game') {
      document.getElementById('hud-audio-popover')?.classList.add('hidden');
      document.getElementById('btn-game-audio-panel')?.classList.remove('active');
    } else if (this._syncAudioUI) {
      this._syncAudioUI();
    }

    if (screenName === 'shop') {
      this.shop.render();
    } else if (screenName === 'lobby') {
      this._renderLobby();
    } else if (screenName === 'profile') {
      this._renderProfile();
    }
  }

  renderAll() {
    this._renderTopBar();
    this._renderProfile();
    this._renderLobby();
    if (this.currentScreen === 'shop') {
      this.shop.render();
    }
  }

  _renderTopBar() {
    const ch = this.state.getCharacter();
    document.getElementById('hud-avatar').innerHTML = getUiIconSvg(ch.id, 14);
    document.getElementById('hud-player-name').textContent = this.state.data.playerName;
    document.getElementById('hud-cash').textContent = this.state.data.cash.toLocaleString('ko-KR');

    const pill = document.getElementById('hud-license-badge');
    pill.textContent = this.state.isDemoMode ? 'DEMO' : (this.state.data.licensePassed ? '면허 보유' : '미취득');
    pill.className = `license-pill ${this.state.data.licensePassed ? 'passed' : 'locked'}`;

    const rank = this.state.getHunterRank();
    const rankEl = document.getElementById('hud-rank-badge');
    if (rankEl) {
      rankEl.innerHTML = `${getUiIconSvg(rank.id, 11)}<span>${rank.name}</span>`;
      rankEl.className = `rank-pill ${rank.cls}`;
    }

    document.getElementById('demo-active-bar').classList.toggle('hidden', !this.state.isDemoMode || this.currentScreen === 'game');
    const profDemoCard = document.querySelector('.demo-card');
    const lobbyDemoBtn = document.getElementById('btn-toggle-demo-lobby');
    // Avoid duplicate "일반 세이브로 복귀" buttons: keep top #demo-active-bar as single exit point while Demo is active
    if (profDemoCard) {
      profDemoCard.classList.toggle('hidden', this.state.isDemoMode);
    }
    if (lobbyDemoBtn) {
      lobbyDemoBtn.classList.toggle('hidden', this.state.isDemoMode);
    }
  }

  _renderProfile() {
    const rank = this.state.getHunterRank();
    const weapon = this.state.getEquippedWeapon();
    const airRifle = this.state.getEquippedAirRifle();
    const thermal = this.state.getEquippedThermal();
    const dog = this.state.getEquippedDog();

    const showcaseEl = document.getElementById('profile-hunter-showcase');
    if (showcaseEl) {
      showcaseEl.innerHTML = `
        ${getHunterAvatarSvg(rank.id)}
        <div class="hunter-showcase-body">
          <div class="hunter-showcase-top">
            <strong>${this.state.data.playerName}</strong>
            <span class="rank-pill ${rank.cls}">${getUiIconSvg(rank.id, 11)}<span>${rank.name}</span></span>
          </div>
          <div class="card-sub mono">총 포획 ${rank.totalCaptures}마리 · 평균 명중률 ${rank.accuracy}%</div>
          <div class="loadout-mini-badges">
            <span class="loadout-mini-pill">${getUiIconSvg('moon', 11)} ${weapon.name}</span>
            <span class="loadout-mini-pill">${getUiIconSvg('sun', 11)} ${airRifle ? airRifle.name : '기본 공기총'}</span>
            <span class="loadout-mini-pill">${getUiIconSvg('thermal', 11)} ${thermal ? `${thermal.rangeMeters}m` : '기본 200m'}</span>
            <span class="loadout-mini-pill">${getUiIconSvg(dog ? 'dog' : 'radar', 11)} ${dog ? `${dog.pingIntervalSec}초` : '12초'}</span>
          </div>
        </div>
      `;
    }

    const grid = document.getElementById('character-grid');
    grid.innerHTML = '';
    this.balance.characters.forEach((ch) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `char-card ${this.state.data.characterId === ch.id ? 'selected' : ''}`;
      btn.innerHTML = `
        <span class="char-avatar">${getUiIconSvg(ch.id, 22)}</span>
        <span class="char-name">${ch.name}</span>
        <span class="char-role">${ch.role}</span>
      `;
      btn.addEventListener('click', () => {
        sound.playClick();
        this.state.data.characterId = ch.id;
        this.state.save();
        this.renderAll();
      });
      grid.appendChild(btn);
    });

    const statusEl = document.getElementById('profile-license-status');
    const summaryEl = document.getElementById('profile-quiz-summary');
    const quizBtn = document.getElementById('btn-start-quiz');

    if (this.state.data.licensePassed) {
      statusEl.textContent = '합격 완료';
      statusEl.className = 'status-tag passed';
      quizBtn.textContent = '수렵면허 퀴즈 다시 풀기';
    } else {
      statusEl.textContent = '미합격';
      statusEl.className = 'status-tag locked';
      quizBtn.textContent = '수렵면허 퀴즈 응시 (10문항)';
    }

    summaryEl.textContent = this.state.data.bestQuizScore === null
      ? '최고 점수: 미응시 · 60점 이상 합격 시 본게임 출동 해금'
      : `최고 점수: ${this.state.data.bestQuizScore}점 / 100점 (${this.state.data.licensePassed ? '본게임 해금됨' : '재응시 필요'})`;
  }

  _showEnergyBlockAlert(reason) {
    if (reason === 'daily_limit') {
      this._showAlert(
        '일일 출동 한도 도달',
        '오늘 출동 가능 횟수(15회)를 모두 사용했습니다. 연습모드나 시연 프리셋을 이용하거나 설정(⚙️)에서 테스트 충전을 사용할 수 있습니다.'
      );
    } else {
      const st = this.state.getEnergyStatus();
      const mins = Math.floor(st.msToNext / 60000);
      const secs = Math.floor((st.msToNext % 60000) / 1000);
      this._showAlert(
        '출동 에너지 부족',
        `에너지가 부족합니다. 다음 1칸 충전까지 ${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')} 남았습니다. (설정 ⚙️에서 테스트용 즉시 충전 가능)`
      );
    }
  }

  _renderEnergyBar() {
    const st = this.state.getEnergyStatus();
    const pipsEl = document.getElementById('energy-pips');
    const countEl = document.getElementById('energy-count-text');
    const timerEl = document.getElementById('energy-timer-text');
    const dailyEl = document.getElementById('daily-sortie-text');
    if (!pipsEl) return;

    pipsEl.innerHTML = Array.from({ length: st.max }, (_, i) => {
      const filled = st.isDemo || i < st.current;
      return `<span class="energy-pip ${filled ? 'filled' : ''}"></span>`;
    }).join('');

    if (st.isDemo) {
      countEl.textContent = '∞';
      timerEl.textContent = '시연 무제한';
      dailyEl.textContent = '제한 없음';
    } else {
      countEl.textContent = `${st.current}/${st.max}`;
      if (st.current >= st.max) {
        timerEl.textContent = '가득 참';
      } else {
        const m = Math.floor(st.msToNext / 60000);
        const s = Math.floor((st.msToNext % 60000) / 1000);
        timerEl.textContent = `+1 (${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')})`;
      }
      dailyEl.textContent = `오늘 ${st.dailyCount}/${st.dailyLimit}회`;
    }
  }

  _renderLobby() {
    this._renderEnergyBar();

    // Daily urgent contract & KST streak strip
    const daily = this.state.getDailyStatus();
    const streakEl = document.getElementById('lobby-streak-badge');
    const urgentEl = document.getElementById('lobby-urgent-text');
    if (streakEl && urgentEl && daily) {
      const doneSmall = (daily.missions || []).filter((m) => m.completed).length;
      streakEl.textContent = `연속 ${daily.streakDays || 0}일`;
      urgentEl.textContent = daily.urgent?.completed
        ? `긴급 완료 · 소형 ${doneSmall}/3`
        : `[긴급] ${daily.urgent?.title || ''} (${doneSmall}/3)`;
    }

    // Pre-sortie 1-line environment briefing
    const envEl = document.getElementById('lobby-env-briefing');
    if (envEl) {
      const env = this.nextEnvCond || this._rollNextEnvironment();
      if (env) {
        envEl.textContent = `출동 기상: ${env.weather.label} · ${env.moon.label} · ${env.battery.label}`;
      }
    }

    const weapon = this.state.getEquippedWeapon();
    const ammo = this.state.getEquippedAmmo();
    const ammoCount = this.state.getEquippedAmmoCount();
    const thermal = this.state.getEquippedThermal();
    const dog = this.state.getEquippedDog();

    document.getElementById('lobby-loadout-grid').innerHTML = `
      <div class="loadout-item">
        <div class="loadout-label">장착 총기</div>
        <div class="loadout-val">${weapon.name} <span class="card-sub mono">반동 ${weapon.stats.recoilControl}</span></div>
      </div>
      <div class="loadout-item">
        <div class="loadout-label">장착 실탄</div>
        <div class="loadout-val">${ammo.name} <span class="mono" style="color:${ammoCount > 0 ? 'var(--accent)' : 'var(--danger)'}">${ammoCount}발</span></div>
      </div>
      <div class="loadout-item">
        <div class="loadout-label">야간 시야</div>
        <div class="loadout-val inline-icon-text">${getUiIconSvg(thermal ? 'thermal' : 'moon', 13)} ${thermal ? `${thermal.name} (${thermal.rangeMeters}m)` : '기본 (200m)'}</div>
      </div>
      <div class="loadout-item">
        <div class="loadout-label">탐지 수렵견</div>
        <div class="loadout-val inline-icon-text">${getUiIconSvg(dog ? 'dog' : 'radar', 13)} ${dog ? `${dog.name} (${dog.pingIntervalSec}초)` : '미보유 (12초)'}</div>
      </div>
    `;

    // Main lock banner
    document.getElementById('main-lock-banner').classList.toggle('hidden', this.state.data.licensePassed);

    // 5 Mountain Maps (compact ridge silhouette SVG + zone color temperature + 1-line summary)
    const mapList = document.getElementById('map-list');
    mapList.innerHTML = '';
    this.balance.maps.forEach((m) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.theme = m.theme || 'alpine_rock';
      btn.className = `map-card ${this.state.data.selectedMapId === m.id ? 'selected' : ''}`;
      btn.innerHTML = `
        ${getZoneRidgeSvg(m.theme)}
        <div class="map-body">
          <div class="map-top">
            <span class="map-name">${m.name}</span>
            <span class="map-diff mono">${m.difficulty} · ${m.durationSec}s</span>
          </div>
          <div class="map-desc">${m.description}</div>
        </div>
      `;
      btn.addEventListener('click', () => {
        sound.playClick();
        this.state.data.selectedMapId = m.id;
        this.state.save();
        this._renderLobby();
      });
      mapList.appendChild(btn);
    });

    // Difficulty Presets & Sliders
    this._renderDifficultyPresets();
    this._renderDifficultySliders();

    // Practice species selector
    const speciesGrid = document.getElementById('practice-species-grid');
    speciesGrid.innerHTML = '';
    const speciesMeta = [
      { id: 'boar', tag: '고체력·저지력' },
      { id: 'water_deer', tag: '민첩·도주주의' },
      { id: 'magpie', tag: '소형·고속비행' }
    ];
    speciesMeta.forEach((sp) => {
      const spec = this.balance.animals[sp.id];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `species-card ${this.state.data.practiceSpecies === sp.id ? 'selected' : ''}`;
      btn.innerHTML = `
        <span class="species-emoji">${getUiIconSvg(sp.id, 20)}</span>
        <span class="species-name">${spec.name}</span>
        <span class="species-tag">${sp.tag}</span>
      `;
      btn.addEventListener('click', () => {
        sound.playClick();
        this.state.data.practiceSpecies = sp.id;
        this.state.save();
        this._renderLobby();
      });
      speciesGrid.appendChild(btn);
    });

    this._renderLobbyModeTabs();
  }

  _renderLobbyModeTabs() {
    document.querySelectorAll('.seg-tab').forEach((t) => {
      t.classList.toggle('active', t.dataset.mode === this.lobbyMode);
    });
    document.getElementById('panel-main-mode').classList.toggle('hidden', this.lobbyMode !== 'main');
    document.getElementById('panel-bird-mode').classList.toggle('hidden', this.lobbyMode !== 'bird');
    document.getElementById('panel-practice-mode').classList.toggle('hidden', this.lobbyMode !== 'practice');

    // Sync sticky bottom deploy button with active mode tab
    document.getElementById('btn-deploy-main').classList.toggle('hidden', this.lobbyMode !== 'main');
    document.getElementById('btn-deploy-bird').classList.toggle('hidden', this.lobbyMode !== 'bird');
    document.getElementById('btn-deploy-practice').classList.toggle('hidden', this.lobbyMode !== 'practice');
  }

  _renderDifficultyPresets() {
    const wrap = document.getElementById('ratio-presets');
    wrap.innerHTML = '';
    const cur = this.state.data.speciesRatio;
    this.balance.difficultyDefaults.presets.forEach((p) => {
      const isMatch =
        cur.water_deer === p.ratios.water_deer &&
        cur.boar === p.ratios.boar;
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `preset-chip ${isMatch ? 'active' : ''}`;
      chip.textContent = p.name;
      chip.addEventListener('click', () => {
        sound.playClick();
        this.state.data.speciesRatio = { ...p.ratios };
        this.state.save();
        this._renderDifficultyPresets();
        this._renderDifficultySliders();
      });
      wrap.appendChild(chip);
    });
  }

  _renderDifficultySliders() {
    const r = this.state.data.speciesRatio;
    const wd = r.water_deer || 62;
    const bo = r.boar || 38;
    const sum = wd + bo;
    const pctD = Math.round((wd / sum) * 100);
    const pctB = Math.max(0, 100 - pctD);

    document.getElementById('slider-water-deer').value = wd;
    document.getElementById('slider-boar').value = bo;

    document.getElementById('val-water-deer').textContent = `${pctD}%`;
    document.getElementById('val-boar').textContent = `${pctB}%`;
  }

  _showSettlement(report) {
    const modal = document.getElementById('modal-settlement');
    document.getElementById('settle-title').textContent = report.isPractice
      ? '연습 사격 결과'
      : report.isBird
        ? '주간 조류 포획 정산서'
        : '야간 출동 정산서';

    const tag = document.getElementById('settle-mode-tag');
    tag.textContent = report.isPractice ? '연습게임' : report.isBird ? '조류 포획' : '야간 본게임';
    tag.className = `status-tag ${report.isPractice ? '' : 'passed'}`;

    const acc = report.shotsFired > 0 ? Math.round((report.hits / report.shotsFired) * 100) : 0;
    const reasonTag = report.reason === 'retreat' ? '중도 귀환(조기 정산)' : '작전 종료';
    const envSuffix = report.envSummary ? ` · ${report.envSummary}` : '';
    document.getElementById('settle-subtitle').textContent =
      `${report.mapName} · ${reasonTag}${envSuffix} · 사격 ${report.shotsFired}발 (명중률 ${acc}%) · 탐지 ${report.detectionsRecorded}회`;

    const aCfg = this.balance.animals;
    const speciesOrder = report.isBird
      ? ['magpie', 'male_pheasant', 'cormorant']
      : report.isPractice
        ? ['boar', 'water_deer', 'magpie']
        : ['boar', 'water_deer'];

    const capHtml = speciesOrder.map((id) => {
      const cnt = report.captures[id] || 0;
      const unitReward = report.isPractice
        ? 0
        : report.isBird
          ? (this.balance.birdMode.rewards[id] || aCfg[id].reward)
          : aCfg[id].reward;
      const subtotal = cnt * unitReward;
      return `
        <div class="settle-row">
          <span>${aCfg[id].name} 포획 <span class="muted mono">(${cnt}마리 × ${formatWon(unitReward)})</span></span>
          <span class="mono">${formatWon(subtotal, !report.isPractice && subtotal > 0)}</span>
        </div>
      `;
    }).join('');
    document.getElementById('settle-captures').innerHTML = capHtml;

    const dispatchLabel = report.isPractice
      ? '연습모드 미적용'
      : report.isBird
        ? '주간 조류모드 미적용'
        : report.hasActivity
          ? `지급 완료 (사격 ${report.shotsFired}발 확인)`
          : '미지급 (실제 사격 1발 이상 필요)';

    const penaltyRowHtml = !report.isPractice && !report.isBird && report.injuries > 0
      ? `
        <div class="settle-row">
          <span>피격/위협 패널티 <span class="muted">(돌진 피격 ${report.injuries}회${report.injuryPenaltyCapped ? ' · 상한 적용' : ''})</span></span>
          <span class="mono" style="color:var(--danger)">-${formatWon(report.injuryPenaltyTotal)}</span>
        </div>
        <div class="settle-row">
          <span class="muted">피격 패널티 상한 적용 여부</span>
          <span class="mono muted">${report.injuryPenaltyCapped ? `적용됨 (최대 -${formatWon(report.maxInjuryPenaltyPerSortie)})` : `미적용 (상한 ${formatWon(report.maxInjuryPenaltyPerSortie)} 이내)`}</span>
        </div>
      `
      : (!report.isPractice && !report.isBird
        ? `
          <div class="settle-row">
            <span class="muted">피격 패널티 상한 적용 여부</span>
            <span class="mono muted">피격 없음 (상한 ${formatWon(report.maxInjuryPenaltyPerSortie)})</span>
          </div>
        `
        : '');

    const protectedDetailParts = ['deer', 'raccoon_dog', 'leopard_cat', 'badger', 'egret']
      .filter((id) => (report.protectedCaptures?.[id] || 0) > 0)
      .map((id) => `${aCfg[id].name} ${report.protectedCaptures[id]}`);

    const protectedFineRowHtml = !report.isPractice && (!report.isBird || report.protectedKillCount > 0)
      ? `
        <div class="settle-row">
          <span>비허가 포획 벌금 <span class="muted">(${report.protectedKillCount > 0 ? `${report.protectedKillCount}건 · ${protectedDetailParts.join(', ')}` : '0건 · -1,000,000원/건'})</span></span>
          <span class="mono" style="color:${report.protectedFineTotal > 0 ? 'var(--danger)' : 'var(--text-muted)'}">
            ${report.protectedFineTotal > 0 ? `-${formatWon(report.protectedFineTotal)}` : '0원'}
          </span>
        </div>
      `
      : '';

    const observeBonusRowHtml = !report.isPractice && (report.observationBonusTotal || 0) > 0
      ? `
        <div class="settle-row">
          <span>보호종 관찰 보너스 <span class="muted">(${report.observedCount}건 · 비사격 식별)</span></span>
          <span class="mono" style="color:var(--accent)">+${formatWon(report.observationBonusTotal)}</span>
        </div>
      `
      : '';

    const dailyRewardRowHtml = !report.isPractice && !report.isDemoMode && (report.dailyOutcome?.rewardsEarned || 0) > 0
      ? `
        <div class="settle-row">
          <span>데일리 의뢰 보상 <span class="muted">(${report.dailyOutcome.completedTitles.length}건 달성)</span></span>
          <span class="mono" style="color:var(--accent)">+${formatWon(report.dailyOutcome.rewardsEarned)}</span>
        </div>
      `
      : '';

    const maintenanceRowHtml = !report.isPractice && !report.isBird && (report.maintenanceCost || 0) > 0
      ? `
        <div class="settle-row">
          <span>장비 유지비 <span class="muted">(고등급 총기 운용)</span></span>
          <span class="mono" style="color:var(--danger)">-${formatWon(report.maintenanceCost)}</span>
        </div>
      `
      : '';

    document.getElementById('settle-ledger').innerHTML = `
      <div class="settle-row">
        <span>포획 보상 합계</span>
        <span class="mono">${formatWon(report.captureReward, report.captureReward > 0)}</span>
      </div>
      ${observeBonusRowHtml}
      ${dailyRewardRowHtml}
      <div class="settle-row">
        <span>출동비 <span class="muted">(${dispatchLabel})</span></span>
        <span class="mono">${formatWon(report.dispatchFeePaid, report.dispatchFeePaid > 0)}</span>
      </div>
      ${maintenanceRowHtml}
      ${protectedFineRowHtml}
      ${penaltyRowHtml}
      <div class="settle-row">
        <span>탄약 소모 <span class="muted">(${report.ammoName} ${report.shotsFired}발)</span></span>
        <span class="mono" style="color:${report.ammoCostEstimate > 0 ? 'var(--danger)' : 'var(--text-muted)'}">
          ${report.isPractice || report.isBird ? '무료 (0원)' : (report.ammoCostEstimate > 0 ? `-${formatWon(report.ammoCostEstimate)}` : '0원')}
        </span>
      </div>
    `;

    const netEl = document.getElementById('settle-net-profit');
    netEl.textContent = formatWon(report.netProfit, true);
    netEl.className = `mono ${report.netProfit >= 0 ? 'pos' : 'neg'}`;

    document.getElementById('settle-new-cash').textContent = report.cashFloored
      ? `${formatWon(report.newCash)} (0원 하한선 적용)`
      : formatWon(report.newCash);

    const rankChangeEl = document.getElementById('settle-rank-change');
    if (!report.isPractice && !report.isDemoMode && report.rankOutcome && report.rankOutcome.changed !== 0) {
      const { rankBefore, rankAfter, changed } = report.rankOutcome;
      rankChangeEl.className = `settle-rank-change ${changed > 0 ? 'up' : 'down'}`;
      rankChangeEl.textContent = changed > 0
        ? `포수 등급 승급: ${rankBefore.name} → ${rankAfter.name}`
        : `포수 등급 하락: ${rankBefore.name} → ${rankAfter.name}`;
    } else {
      rankChangeEl.className = 'settle-rank-change hidden';
    }

    modal.classList.remove('hidden');
    this._renderTopBar();
  }

  _renderRecordsModal() {
    const rank = this.state.getHunterRank();
    const c = rank.career;
    const isCodexTab = this.recordsTab === 'codex';

    document.getElementById('rtab-career')?.classList.toggle('active', !isCodexTab);
    document.getElementById('rtab-codex')?.classList.toggle('active', isCodexTab);
    document.getElementById('records-panel-career')?.classList.toggle('hidden', isCodexTab);
    document.getElementById('records-panel-codex')?.classList.toggle('hidden', !isCodexTab);

    document.getElementById('records-demo-note').classList.toggle('hidden', !this.state.isDemoMode);

    // Daily Missions & Wildlife Codex Panel
    const dailyBox = document.getElementById('records-daily-box');
    const codexGrid = document.getElementById('records-codex-grid');
    if (dailyBox && codexGrid) {
      const d = this.state.getDailyStatus();
      const allDaily = [
        { ...d.urgent, isUrgent: true },
        ...(d.missions || []).map((m) => ({ ...m, isUrgent: false }))
      ];
      dailyBox.innerHTML = `
        <div class="card-row-between">
          <strong style="font-size:12.5px;">오늘의 긴급 출동 (${d.date} KST)</strong>
          <span class="streak-pill mono">연속 ${d.streakDays || 0}일 출동</span>
        </div>
        ${allDaily.map((m) => `
          <div class="daily-row ${m.isUrgent ? 'urgent' : ''} ${m.completed ? 'done' : ''}">
            <span>${m.isUrgent ? '[긴급] ' : ''}${m.title}</span>
            <span class="daily-row-meta mono">${m.completed ? '완료' : `${m.progress || 0}/${m.goal}`} · +${(m.reward / 10000).toFixed(0)}만</span>
          </div>
        `).join('')}
      `;

      const codex = c.codex || { observed: { deer: 0, raccoon_dog: 0, leopard_cat: 0, badger: 0 }, rareBoarCaptures: 0, rareBoarSeen: 0 };
      const entries = [
        { name: '멧돼지', role: '유해', count: c.captures.boar || 0, label: `포획 ${c.captures.boar || 0}마리`, seen: (c.captures.boar || 0) > 0, rare: false },
        { name: '대형 수퇘지 (희귀)', role: '희귀', count: codex.rareBoarCaptures || 0, label: `조우 ${codex.rareBoarSeen || 0} · 포획 ${codex.rareBoarCaptures || 0}`, seen: (codex.rareBoarSeen || 0) > 0 || (codex.rareBoarCaptures || 0) > 0, rare: true },
        { name: '고라니', role: '유해', count: c.captures.water_deer || 0, label: `포획 ${c.captures.water_deer || 0}마리`, seen: (c.captures.water_deer || 0) > 0, rare: false },
        { name: '까치 · 수꿩', role: '주간', count: (c.captures.magpie || 0) + (c.captures.male_pheasant || 0), label: `까치 ${c.captures.magpie || 0} · 수꿩 ${c.captures.male_pheasant || 0}`, seen: (c.captures.magpie || 0) + (c.captures.male_pheasant || 0) > 0, rare: false },
        { name: '민물가마우지', role: '주간', count: c.captures.cormorant || 0, label: `포획 ${c.captures.cormorant || 0}마리 (2만원)`, seen: (c.captures.cormorant || 0) > 0, rare: false },
        { name: '사슴 (보호)', role: '관찰', count: codex.observed?.deer || 0, label: `비사격 관찰 ${codex.observed?.deer || 0}회`, seen: (codex.observed?.deer || 0) > 0, rare: false },
        { name: '너구리 (보호)', role: '관찰', count: codex.observed?.raccoon_dog || 0, label: `비사격 관찰 ${codex.observed?.raccoon_dog || 0}회`, seen: (codex.observed?.raccoon_dog || 0) > 0, rare: false },
        { name: '삵 (보호)', role: '관찰', count: codex.observed?.leopard_cat || 0, label: `비사격 관찰 ${codex.observed?.leopard_cat || 0}회`, seen: (codex.observed?.leopard_cat || 0) > 0, rare: false },
        { name: '오소리 (보호)', role: '관찰', count: codex.observed?.badger || 0, label: `비사격 관찰 ${codex.observed?.badger || 0}회`, seen: (codex.observed?.badger || 0) > 0, rare: false },
        { name: '백로 (보호)', role: '관찰', count: codex.observed?.egret || 0, label: `비사격 관찰 ${codex.observed?.egret || 0}회`, seen: (codex.observed?.egret || 0) > 0, rare: false }
      ];
      codexGrid.innerHTML = entries.map((e) => `
        <div class="codex-item ${e.rare ? 'rare' : ''}">
          <div class="codex-item-top">
            <span>${e.name}</span>
            <span class="codex-tag ${e.seen ? 'seen' : ''}">${e.seen ? '확인됨' : '미발견'}</span>
          </div>
          <div class="codex-sub mono">${e.label}</div>
        </div>
      `).join('');
    }

    document.getElementById('records-rank-hero').innerHTML = `
      ${getHunterAvatarSvg(rank.id)}
      <div>
        <div class="records-rank-name inline-icon-text">${getUiIconSvg(rank.id, 16)} ${rank.name}</div>
        <div class="card-sub mono">총 포획 ${rank.totalCaptures}마리 · 평균 명중률 ${rank.accuracy}% · 출동 ${c.sorties}회</div>
      </div>
    `;

    document.getElementById('records-next-goal').textContent = rank.nextGoal;

    document.getElementById('records-stats-grid').innerHTML = `
      <div class="records-stat-box">
        <div class="records-stat-label">총 출동 횟수</div>
        <div class="records-stat-val mono">${c.sorties}회</div>
      </div>
      <div class="records-stat-box">
        <div class="records-stat-label">평균 명중률 (${c.hits}/${c.shotsFired})</div>
        <div class="records-stat-val mono">${rank.accuracy}%</div>
      </div>
      <div class="records-stat-box">
        <div class="records-stat-label">누적 순수익</div>
        <div class="records-stat-val mono">${formatWon(c.totalProfit, true)}</div>
      </div>
      <div class="records-stat-box">
        <div class="records-stat-label">최고 단일 출동 순수익</div>
        <div class="records-stat-val mono">${formatWon(c.bestSingleProfit, true)}</div>
      </div>
      <div class="records-stat-box">
        <div class="records-stat-label">비허가 오인 포획</div>
        <div class="records-stat-val mono" style="color:${c.protectedKills > 0 ? 'var(--danger)' : 'var(--accent)'}">${c.protectedKills}건</div>
      </div>
      <div class="records-stat-box">
        <div class="records-stat-label">최근 5판 비허가</div>
        <div class="records-stat-val mono">${rank.recent5ProtectedSum}건</div>
      </div>
    `;

    document.getElementById('records-species-grid').innerHTML = `
      <div class="records-species-pill">🐗 멧돼지<strong class="mono">${c.captures.boar || 0}</strong></div>
      <div class="records-species-pill">🦌 고라니<strong class="mono">${c.captures.water_deer || 0}</strong></div>
      <div class="records-species-pill">🐦 까치<strong class="mono">${c.captures.magpie || 0}</strong></div>
      <div class="records-species-pill">🐓 수꿩<strong class="mono">${c.captures.male_pheasant || 0}</strong></div>
    `;
  }

  _showAlert(title, message, primaryLabel = '확인', onPrimary = null, secondaryLabel = null) {
    const modal = document.getElementById('modal-alert');
    document.getElementById('alert-title').textContent = title;
    document.getElementById('alert-message').textContent = message;

    const btnP = document.getElementById('btn-alert-primary');
    const btnS = document.getElementById('btn-alert-secondary');

    btnP.textContent = primaryLabel;
    btnP.onclick = () => {
      sound.playClick();
      modal.classList.add('hidden');
      if (onPrimary) onPrimary();
    };

    if (secondaryLabel) {
      btnS.textContent = secondaryLabel;
      btnS.classList.remove('hidden');
      btnS.onclick = () => {
        sound.playClick();
        modal.classList.add('hidden');
      };
    } else {
      btnS.classList.add('hidden');
    }

    modal.classList.remove('hidden');
  }
}

window.addEventListener('DOMContentLoaded', () => {
  const app = new App();
  app.init();
});
