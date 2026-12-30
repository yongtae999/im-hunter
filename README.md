# 아임 헌터 (I'M HUNTER) — 웹 모바일 플레이어블 프로토타입

1인칭 시점 유해야생동물 대응 시뮬레이션 **아임 헌터**의 반응형 웹 모바일 프로토타입입니다.  
터치(모바일) 및 마우스/키보드(PC) 조작을 모두 지원하며, 모든 밸런스 수치와 퀴즈 문항은 외부 JSON 파일로 분리되어 있습니다.

---

## 📁 프로젝트 구조

```text
├── index.html               # 반응형 모바일 UI 셸 및 화면/모달 레이아웃
├── styles/
│   └── main.css             # 모바일 우선 UI 스타일, 스탯 비교 막대, 인게임 HUD
├── config/
│   └── balance.json         # 경제, 총기/실탄/특수장비 스탯, 야간 시야, 5개 산 구역, 동물 AI 수치
├── data/
│   └── license_quiz.json    # 수렵면허 필기시험 10문항 및 해설 데이터
└── src/
    ├── app.js               # 앱 초기화, 화면 전환, 로비/난이도 슬라이더, 정산 모달 제어
    ├── state.js             # 보유 현금, 장비/탄약 인벤토리, 면허 상태 및 localStorage 저장
    ├── quiz.js              # 랜덤 출제, 60점 합격 판정, 오답 해설 모달
    ├── shop.js              # 총기/실탄/특수장비 상점 및 현재 장착 대비 스탯 막대·증감 비교
    ├── gameEngine.js        # 1인칭 Canvas 사격 엔진, 야간/열화상 전환, 수렵견 핑 레이더, AI
    └── audio.js             # Web Audio API 기반 절차적 사운드(총성, 장전, 레이더 핑, 열화상)
```

---

## ▶️ 실행 가이드

`config/balance.json`과 `data/license_quiz.json`을 `fetch()`로 불러오므로 로컬 정적 웹 서버로 실행하세요.

### 방법 1: Windows 내장 PowerShell 서버 (추가 설치 불필요, 권장)
```powershell
powershell -ExecutionPolicy Bypass -File .\start_server.ps1
```
브라우저에서 `http://localhost:8080` 접속

### 방법 2: Python 내장 서버
```powershell
python -m http.server 8080
```
브라우저에서 `http://localhost:8080` 접속

### 방법 3: Node.js (`npx serve`)
```powershell
npx serve -l 8080
```
브라우저에서 `http://localhost:8080` 접속

### 방법 4: VS Code Live Server
`index.html` 우클릭 → **Open with Live Server**

---

## 🎮 조작 방법

- **조준 이동**: 화면 드래그 (모바일 터치 드래그 / PC 마우스 드래그)
- **사격**: 우측 하단 `발사` 버튼 (PC 단축키: `Space`)
- **재장전**: `↻ 장전` 버튼 (PC 단축키: `R`)
- **거리 조절**: `▲ 접근 (-25m)` / `▼ 후퇴 (+25m)` (PC: `W`/`S` 또는 `↑`/`↓`)
- **열화상 토글**: `🌡️ 열화상` 버튼 — 보유 시 200m → 1,000m 확장 (PC: `T`)
- **조준경 배율**: `🔭 배율` 버튼 — 1x / 2x 전환 (PC: `Z`)

---

## ⚙️ 밸런스 수정 방법

`config/balance.json`에서 아래 항목을 코드 수정 없이 즉시 조정할 수 있습니다.
- `economy`: 시작 현금(`1000000`), 출동비(`20000`), 연습모드 무료 탄약 여부
- `visionAndDetection`: 야간 기본 시야(`200`), 열화상 시야(`1000`), 탐지 핑 주기(`12` → `6`)
- `weapons`: 레밍턴/베넬리/베레타 가격, 반동제어·장전속도·조준안정감 및 실제 반동/장전초/흔들림 수치
- `ammo`: 풍산/레밍턴/페더럴 100발 가격, 유효 살상범위(120m/170m/220m), 저지력, 탄속
- `animals`: 멧돼지/고라니/까치 보상금, 체력, 이동 속도, 도주 확률, 까치 소형·고속 비행 예외 판정
- `maps` & `difficultyDefaults`: 5개 산 구역 정보 및 개체수 비율 기본값
