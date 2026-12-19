import {
  BUILDING_TYPES,
  DEFAULT_CONFIG,
  FACTION,
  TILE_SIZE,
  UNIT_STATE,
  WOLF_SHOP_ITEMS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from './constants.js?v=4';
import { Game } from './game.js?v=4';
import { Renderer } from './renderer.js?v=4';
import { sound } from './audio.js?v=4';

// ================== DOM 元素參照 ==================
const canvas = document.getElementById('gameCanvas');
const minimapCanvas = document.getElementById('minimapCanvas');
const topBar = document.getElementById('topBar');
const hudBottom = document.getElementById('hudBottom');
const menuOverlay = document.getElementById('menuOverlay');
const shopOverlay = document.getElementById('shopOverlay');
const pauseOverlay = document.getElementById('pauseOverlay');
const gameOverOverlay = document.getElementById('gameOverOverlay');

const aliveSheepCountEl = document.getElementById('aliveSheepCount');
const spiritSheepCountEl = document.getElementById('spiritSheepCount');
const wolfCountEl = document.getElementById('wolfCount');
const matchTimerEl = document.getElementById('matchTimer');
const goldDisplayEl = document.getElementById('goldDisplay');
const notificationFeedEl = document.getElementById('notificationFeed');

const unitPortraitEl = document.getElementById('unitPortrait');
const unitNameEl = document.getElementById('unitName');
const unitRoleBadgeEl = document.getElementById('unitRoleBadge');
const unitStatusTextEl = document.getElementById('unitStatusText');
const statSpeedEl = document.getElementById('statSpeed');
const statMetric1LabelEl = document.getElementById('statMetric1Label');
const statMetric1ValEl = document.getElementById('statMetric1Val');
const statMetric2LabelEl = document.getElementById('statMetric2Label');
const statMetric2ValEl = document.getElementById('statMetric2Val');
const buffRowEl = document.getElementById('buffRow');

const commandGridEl = document.getElementById('commandGrid');
const commandTooltipEl = document.getElementById('commandTooltip');

const btnJoystickToggle = document.getElementById('btnJoystickToggle');
const btnCamLock = document.getElementById('btnCamLock');
const btnMute = document.getElementById('btnMute');
const btnPause = document.getElementById('btnPause');

const joystickZoneEl = document.getElementById('joystickZone');
const joystickBaseEl = document.getElementById('joystickBase');
const joystickKnobEl = document.getElementById('joystickKnob');
const mobileBuildBannerEl = document.getElementById('mobileBuildBanner');
const mobileBuildTextEl = document.getElementById('mobileBuildText');
const btnCancelBuild = document.getElementById('btnCancelBuild');

const shopGoldValEl = document.getElementById('shopGoldVal');
const shopItemsListEl = document.getElementById('shopItemsList');

// ================== 全域狀態 ==================
const renderer = new Renderer(canvas, minimapCanvas);
let game = null;
let selectedFaction = FACTION.SHEEP;
let lastTime = performance.now();
let hudTick = 0;
let gameOverShown = false;

let mouseScreen = { x: 0, y: 0 };
let mouseWorld = { x: 0, y: 0 };
let isDraggingMinimap = false;
let joystickTouchId = null;
let joystickMouseDown = false;

// 偵測是否為觸控裝置、手機直屏或手機橫屏，自動切換緊湊行動版與虛擬搖桿
const isMobileViewport = () =>
  'ontouchstart' in window ||
  navigator.maxTouchPoints > 0 ||
  window.innerWidth <= 960 ||
  window.innerHeight <= 540;

let joystickVisible = isMobileViewport();

function computeResponsiveZoom() {
  const minDim = Math.min(window.innerWidth, window.innerHeight);
  if (minDim <= 480) return 0.64; // 手機直屏與橫屏：拉遠視野，讓周圍森林與單位比例剛剛好
  if (minDim <= 768) return 0.78;
  return 1.0;
}

function syncMobileModeClass() {
  document.body.classList.toggle('mobile-mode', isMobileViewport());
}

function syncJoystickVisibility() {
  const show = Boolean(game) && joystickVisible;
  joystickZoneEl.classList.toggle('hidden', !show);
  btnJoystickToggle.classList.toggle('active', joystickVisible);
}

// ================== 畫面縮放 ==================
function resizeCanvas() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  syncMobileModeClass();
  if (game) {
    game.camera.zoom = computeResponsiveZoom();
  }
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();

// ================== 選單互動 ==================
document.querySelectorAll('.faction-card').forEach((card) => {
  card.addEventListener('click', () => {
    document.querySelectorAll('.faction-card').forEach((c) => c.classList.remove('active'));
    card.classList.add('active');
    selectedFaction = card.dataset.faction;
  });
});

function readConfigFromMenu() {
  const durationSec = Number(document.getElementById('optDuration').value) || 300;
  const [sheepCount, wolfCount] = document
    .getElementById('optCounts')
    .value.split('-')
    .map(Number);
  const difficulty = document.getElementById('optDifficulty').value || 'normal';
  const fogOfWar = document.getElementById('optFog').checked;
  return {
    ...DEFAULT_CONFIG,
    playerFaction: selectedFaction,
    durationSec,
    sheepCount,
    wolfCount,
    difficulty,
    fogOfWar,
  };
}

function startNewMatch(config) {
  game = new Game(config);
  game.camera.zoom = computeResponsiveZoom();
  renderer.buildTerrainCache(game.map);
  gameOverShown = false;

  menuOverlay.classList.add('hidden');
  shopOverlay.classList.add('hidden');
  pauseOverlay.classList.add('hidden');
  gameOverOverlay.classList.add('hidden');
  topBar.classList.remove('hidden');
  hudBottom.classList.remove('hidden');

  buildCommandCard();
  syncCamLockUI();
  syncJoystickVisibility();
  syncMobileBuildBanner();
  updateHUD();
}

document.getElementById('btnStartGame').addEventListener('click', () => {
  startNewMatch(readConfigFromMenu());
});

document.getElementById('btnPlayAgain').addEventListener('click', () => {
  if (game) startNewMatch(game.config);
});

document.getElementById('btnBackToMenu').addEventListener('click', () => {
  returnToMenu();
});

document.getElementById('btnResume').addEventListener('click', () => {
  togglePause(false);
});

document.getElementById('btnRestartFromPause').addEventListener('click', () => {
  if (game) startNewMatch(game.config);
});

document.getElementById('btnBackMenuFromPause').addEventListener('click', () => {
  returnToMenu();
});

document.getElementById('btnCloseShop').addEventListener('click', () => {
  shopOverlay.classList.add('hidden');
});

function returnToMenu() {
  game = null;
  resetJoystick();
  topBar.classList.add('hidden');
  hudBottom.classList.add('hidden');
  joystickZoneEl.classList.add('hidden');
  mobileBuildBannerEl.classList.add('hidden');
  shopOverlay.classList.add('hidden');
  pauseOverlay.classList.add('hidden');
  gameOverOverlay.classList.add('hidden');
  menuOverlay.classList.remove('hidden');
}

// ================== 頂部控制按鈕 ==================
function syncCamLockUI() {
  if (!game) return;
  btnCamLock.classList.toggle('active', game.camera.locked);
}

btnJoystickToggle.addEventListener('click', () => {
  joystickVisible = !joystickVisible;
  if (!joystickVisible) resetJoystick();
  syncJoystickVisibility();
});

btnCancelBuild.addEventListener('click', () => {
  if (!game) return;
  game.buildMode = null;
  syncMobileBuildBanner();
  updateCommandCardState();
});

btnCamLock.addEventListener('click', () => {
  if (!game) return;
  game.camera.locked = !game.camera.locked;
  syncCamLockUI();
});

btnMute.addEventListener('click', () => {
  const muted = sound.toggleMute();
  btnMute.textContent = muted ? '🔇' : '🔊';
});

btnPause.addEventListener('click', () => {
  if (!game || game.gameOver) return;
  togglePause(!game.paused);
});

function togglePause(forceState) {
  if (!game) return;
  game.paused = typeof forceState === 'boolean' ? forceState : !game.paused;
  pauseOverlay.classList.toggle('hidden', !game.paused);
}

// ================== 指令格（3×2 Command Card） ==================
function getCommandsForPlayer() {
  if (!game || !game.player) return [];
  if (game.player.faction === FACTION.SHEEP) {
    return [
      {
        id: 'farm',
        key: 'Q',
        icon: '🏠',
        label: '小羊農場',
        cost: BUILDING_TYPES.farm.cost,
        cdKey: 'build',
        desc: BUILDING_TYPES.farm.desc,
        action: () => toggleBuildMode('farm'),
      },
      {
        id: 'stone_farm',
        key: 'W',
        icon: '🏰',
        label: '強化石牆',
        cost: BUILDING_TYPES.stone_farm.cost,
        cdKey: 'build',
        desc: BUILDING_TYPES.stone_farm.desc,
        action: () => toggleBuildMode('stone_farm'),
      },
      {
        id: 'frost_tower',
        key: 'E',
        icon: '❄️',
        label: '冰霜農場',
        cost: BUILDING_TYPES.frost_tower.cost,
        cdKey: 'build',
        desc: BUILDING_TYPES.frost_tower.desc,
        action: () => toggleBuildMode('frost_tower'),
      },
      {
        id: 'gold_farm',
        key: 'R',
        icon: '🌾',
        label: '黃金穀倉',
        cost: BUILDING_TYPES.gold_farm.cost,
        cdKey: 'build',
        desc: BUILDING_TYPES.gold_farm.desc,
        action: () => toggleBuildMode('gold_farm'),
      },
      {
        id: 'blink',
        key: 'F',
        icon: '💨',
        label: '瞬步閃現',
        cost: 0,
        cdKey: 'blink',
        desc: '朝面向方向瞬間閃現一段距離，可越過障礙或農場極限逃生（冷卻 11 秒）。',
        action: () => game.castSheepBlink(game.player),
      },
      {
        id: 'salvage',
        key: 'D',
        icon: '💥',
        label: '拆近農場',
        cost: 0,
        cdKey: null,
        desc: '立即拆毀離自己最近的一座己方農場並返還 50% 金幣，卡死自己時必用！',
        action: () => game.salvageNearestOwnBuilding(game.player),
      },
    ];
  } else {
    return [
      {
        id: 'windwalk',
        key: 'Q',
        icon: '👻',
        label: '疾風步',
        cost: 0,
        cdKey: 'windwalk',
        desc: '進入隱形並大幅加速 6 秒，破隱首次攻擊造成 1.5 倍傷害（冷卻 14 秒）。',
        action: () => game.castWolfWindWalk(game.player),
      },
      {
        id: 'timber',
        key: 'W',
        icon: '🪓',
        label: '裂木狂斬',
        cost: 0,
        cdKey: 'timber',
        desc: '大範圍旋風斬擊，一口氣清空周圍大片森林樹木（每棵 +2G）並重創範圍內農場（冷卻 7.5 秒）！',
        action: () => game.castWolfTimberCleave(game.player),
      },
      {
        id: 'howl',
        key: 'E',
        icon: '📣',
        label: '戰狼咆哮',
        cost: 0,
        cdKey: 'howl',
        desc: '震出並減速周圍小羊 3.2 秒，同時提升自己與附近狼友攻速（冷卻 16 秒）。',
        action: () => game.castWolfHowl(game.player),
      },
      {
        id: 'frenzy',
        key: 'R',
        icon: '🔥',
        label: '狂暴分身',
        cost: 0,
        cdKey: 'frenzy',
        desc: '進入血性狂暴（攻速暴增＋濺射拆房）並同時召喚 2 隻鏡像分身圍獵（冷卻 20 秒）。',
        action: () => {
          const ok = game.castWolfFrenzy(game.player);
          if (ok && game.player.cooldowns.mirror <= 0) {
            game.castWolfMirror(game.player);
          }
        },
      },
      {
        id: 'wolfBlink',
        key: 'F',
        icon: '🗡️',
        label: '閃現突襲',
        cost: 0,
        cdKey: 'wolfBlink',
        desc: '需先於商店購買「閃現匕首」，朝游標方向瞬移躍過農場牆壁（冷卻 13 秒）。',
        action: () => {
          const p = game.player;
          // 若使用搖桿或觸控裝置，朝目前面向方向瞬移；滑鼠則朝游標方向瞬移
          if (joystickVisible && game.joystick.active) {
            game.castWolfBlink(p, p.x + Math.cos(p.facing) * 160, p.y + Math.sin(p.facing) * 160);
          } else {
            game.castWolfBlink(p, mouseWorld.x, mouseWorld.y);
          }
        },
      },
      {
        id: 'shop',
        key: 'B',
        icon: '🛒',
        label: '野狼商店',
        cost: 0,
        cdKey: null,
        desc: '開啟野狼獵手商店，消耗拆房與抓羊賺取的金幣購買裝備、守衛與顯影寶石。',
        action: () => toggleWolfShop(),
      },
    ];
  }
}

function syncMobileBuildBanner() {
  if (!game || !game.buildMode) {
    mobileBuildBannerEl.classList.add('hidden');
    return;
  }
  const def = BUILDING_TYPES[game.buildMode];
  mobileBuildTextEl.textContent = `點選草地放置【${def ? def.name : '建築'}】`;
  mobileBuildBannerEl.classList.remove('hidden');
}

function toggleBuildMode(typeKey) {
  if (!game || !game.player || game.player.state !== UNIT_STATE.ALIVE) return;
  game.buildMode = game.buildMode === typeKey ? null : typeKey;
  syncMobileBuildBanner();
  updateCommandCardState();
}

function toggleWolfShop() {
  if (!game || !game.player || game.player.faction !== FACTION.WOLF) return;
  const willOpen = shopOverlay.classList.contains('hidden');
  shopOverlay.classList.toggle('hidden', !willOpen);
  if (willOpen) renderShopItems();
}

function renderShopItems() {
  if (!game || !game.player) return;
  const p = game.player;
  shopGoldValEl.textContent = Math.floor(p.gold);
  shopItemsListEl.innerHTML = '';

  for (const item of WOLF_SHOP_ITEMS) {
    const lv = p.items[item.id] || 0;
    const isMax = !item.consumable && lv >= item.maxLevel;
    const canAfford = p.gold >= item.cost && !isMax;

    const row = document.createElement('div');
    row.className = 'shop-row';
    row.innerHTML = `
      <div class="shop-row-info">
        <div class="shop-row-icon">${item.icon}</div>
        <div>
          <div class="shop-row-title">
            ${item.name}
            ${!item.consumable ? `<span style="color:#94a3b8;font-size:12px;">(Lv.${lv}/${item.maxLevel})</span>` : ''}
          </div>
          <div class="shop-row-desc">${item.desc}</div>
        </div>
      </div>
      <button class="shop-buy-btn" ${canAfford ? '' : 'disabled'}>
        ${isMax ? '已滿級' : `💰 ${item.cost}`}
      </button>
    `;
    row.querySelector('button').addEventListener('click', () => {
      if (game.buyWolfItem(p, item.id, false)) {
        renderShopItems();
      }
    });
    shopItemsListEl.appendChild(row);
  }
}

function buildCommandCard() {
  commandGridEl.innerHTML = '';
  const cmds = getCommandsForPlayer();
  for (const cmd of cmds) {
    const btn = document.createElement('button');
    btn.className = 'cmd-btn';
    btn.dataset.cmdId = cmd.id;
    btn.innerHTML = `
      <span class="cmd-key">${cmd.key}</span>
      ${cmd.cost > 0 ? `<span class="cmd-cost">${cmd.cost}G</span>` : ''}
      <span class="cmd-icon">${cmd.icon}</span>
      <span class="cmd-label">${cmd.label}</span>
      <div class="cmd-cd-mask hidden"></div>
    `;
    btn.addEventListener('click', () => cmd.action());
    btn.addEventListener('mouseenter', () => {
      commandTooltipEl.textContent = `[${cmd.key}] ${cmd.label}：${cmd.desc}`;
    });
    commandGridEl.appendChild(btn);
  }
}

function updateCommandCardState() {
  if (!game || !game.player) return;
  const p = game.player;
  const cmds = getCommandsForPlayer();
  for (const cmd of cmds) {
    const btn = commandGridEl.querySelector(`[data-cmd-id="${cmd.id}"]`);
    if (!btn) continue;

    btn.classList.toggle('active', game.buildMode === cmd.id);

    const cd = cmd.cdKey ? p.cooldowns[cmd.cdKey] || 0 : 0;
    const mask = btn.querySelector('.cmd-cd-mask');
    if (cd > 0.05) {
      mask.classList.remove('hidden');
      mask.textContent = cd >= 1 ? Math.ceil(cd) : cd.toFixed(1);
    } else {
      mask.classList.add('hidden');
    }

    const notEnoughGold = cmd.cost > 0 && p.gold < cmd.cost;
    const lockedItem = cmd.id === 'wolfBlink' && p.items.blink_dagger <= 0;
    btn.classList.toggle('disabled', notEnoughGold || lockedItem || p.state !== UNIT_STATE.ALIVE);
  }
}

// ================== 滑鼠、觸控與虛擬搖桿控制 ==================
function updateMouseWorld(clientX, clientY) {
  mouseScreen.x = clientX;
  mouseScreen.y = clientY;
  if (!game) return;
  const zoom = game.camera.zoom || 1;
  mouseWorld.x = game.camera.x + (clientX - canvas.width / 2) / zoom;
  mouseWorld.y = game.camera.y + (clientY - canvas.height / 2) / zoom;
}

canvas.addEventListener('mousemove', (e) => {
  updateMouseWorld(e.clientX, e.clientY);
});

canvas.addEventListener('contextmenu', (e) => {
  e.preventDefault();
});

canvas.addEventListener('pointerdown', (e) => {
  if (!game || game.paused || game.gameOver) return;
  updateMouseWorld(e.clientX, e.clientY);

  // 滑鼠右鍵：若在建造模式先取消，否則移動/攻擊
  if (e.pointerType === 'mouse' && e.button === 2) {
    if (game.buildMode) {
      game.buildMode = null;
      syncMobileBuildBanner();
      updateCommandCardState();
      return;
    }
    game.commandMove(mouseWorld.x, mouseWorld.y);
    return;
  }

  // 左鍵或手指點擊：若在建造模式則立即放置建築
  if (e.button === 0 || e.pointerType === 'touch') {
    if (game.buildMode && game.player && game.player.faction === FACTION.SHEEP) {
      const tc = Math.floor(mouseWorld.x / TILE_SIZE - 0.5);
      const tr = Math.floor(mouseWorld.y / TILE_SIZE - 0.5);
      const ok = game.tryBuildFarm(game.player, game.buildMode, tc, tr, false);
      if (ok && !e.shiftKey) {
        game.buildMode = null;
        syncMobileBuildBanner();
        updateCommandCardState();
      }
      return;
    }
    // 觸控模式下若未按住搖桿，點擊地圖也可移動／鎖定目標
    if (e.pointerType !== 'touch' || !game.joystick.active) {
      game.commandMove(mouseWorld.x, mouseWorld.y);
    }
  }
});

// 虛擬類比搖桿多點觸控邏輯（原生 Touch Events + Mouse Events，完美相容 iOS Safari / 內嵌瀏覽器）
function resetJoystick() {
  joystickTouchId = null;
  joystickMouseDown = false;
  joystickZoneEl.classList.remove('active');
  joystickKnobEl.style.transform = 'translate(0px, 0px)';
  if (game) {
    game.joystick.active = false;
    game.joystick.dx = 0;
    game.joystick.dy = 0;
  }
}

function updateJoystickFromPoint(clientX, clientY) {
  const rect = joystickBaseEl.getBoundingClientRect();
  if (!rect.width) return;
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const maxR = rect.width * 0.42;

  let dx = clientX - cx;
  let dy = clientY - cy;
  const dist = Math.hypot(dx, dy);
  if (dist > maxR) {
    dx = (dx / dist) * maxR;
    dy = (dy / dist) * maxR;
  }

  joystickKnobEl.style.transform = `translate(${dx}px, ${dy}px)`;

  if (game) {
    game.joystick.active = true;
    game.joystick.dx = dx / maxR;
    game.joystick.dy = dy / maxR;
  }
}

// 觸控裝置使用原生 Touch Events（避免 iOS setPointerCapture 失靈）
joystickZoneEl.addEventListener(
  'touchstart',
  (e) => {
    if (!game || game.paused || game.gameOver) return;
    e.preventDefault();
    e.stopPropagation();
    if (joystickTouchId !== null) return;
    const t = e.changedTouches[0];
    if (!t) return;
    joystickTouchId = t.identifier;
    joystickZoneEl.classList.add('active');
    updateJoystickFromPoint(t.clientX, t.clientY);
  },
  { passive: false }
);

window.addEventListener(
  'touchmove',
  (e) => {
    if (joystickTouchId === null) return;
    for (const t of e.changedTouches) {
      if (t.identifier === joystickTouchId) {
        e.preventDefault();
        updateJoystickFromPoint(t.clientX, t.clientY);
        return;
      }
    }
  },
  { passive: false }
);

window.addEventListener('touchend', (e) => {
  if (joystickTouchId === null) return;
  for (const t of e.changedTouches) {
    if (t.identifier === joystickTouchId) {
      resetJoystick();
      return;
    }
  }
});

window.addEventListener('touchcancel', (e) => {
  if (joystickTouchId === null) return;
  for (const t of e.changedTouches) {
    if (t.identifier === joystickTouchId) {
      resetJoystick();
      return;
    }
  }
});

// 滑鼠拖曳搖桿支援（電腦版手動開啟搖桿也能操作）
joystickZoneEl.addEventListener('mousedown', (e) => {
  if (!game || game.paused || game.gameOver) return;
  e.preventDefault();
  e.stopPropagation();
  joystickMouseDown = true;
  joystickZoneEl.classList.add('active');
  updateJoystickFromPoint(e.clientX, e.clientY);
});

window.addEventListener('mousemove', (e) => {
  if (!joystickMouseDown) return;
  updateJoystickFromPoint(e.clientX, e.clientY);
});

window.addEventListener('mouseup', () => {
  if (!joystickMouseDown) return;
  resetJoystick();
});

// 小地圖點擊與拖曳移鏡（同時支援滑鼠與觸控）
function panToMinimapEvent(e) {
  if (!game) return;
  const rect = minimapCanvas.getBoundingClientRect();
  const mx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
  const my = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
  game.camera.locked = false;
  game.camera.x = mx * WORLD_WIDTH;
  game.camera.y = my * WORLD_HEIGHT;
  syncCamLockUI();
}

minimapCanvas.addEventListener('pointerdown', (e) => {
  e.stopPropagation();
  isDraggingMinimap = true;
  minimapCanvas.setPointerCapture(e.pointerId);
  panToMinimapEvent(e);
});
minimapCanvas.addEventListener('pointermove', (e) => {
  if (isDraggingMinimap) panToMinimapEvent(e);
});
minimapCanvas.addEventListener('pointerup', () => {
  isDraggingMinimap = false;
});
minimapCanvas.addEventListener('pointercancel', () => {
  isDraggingMinimap = false;
});

// 鍵盤快捷鍵
window.addEventListener('keydown', (e) => {
  if (!game) return;
  game.keys.add(e.code);

  if (e.code === 'Escape') {
    if (!shopOverlay.classList.contains('hidden')) {
      shopOverlay.classList.add('hidden');
      return;
    }
    if (game.buildMode) {
      game.buildMode = null;
      updateCommandCardState();
      return;
    }
    if (!game.gameOver) togglePause();
    return;
  }

  if (game.paused || game.gameOver) return;

  if (e.code === 'Space') {
    e.preventDefault();
    if (game.player) {
      game.camera.x = game.player.x;
      game.camera.y = game.player.y;
    }
    return;
  }

  if (e.code === 'KeyY') {
    game.camera.locked = !game.camera.locked;
    syncCamLockUI();
    return;
  }

  if (e.code === 'KeyM') {
    const muted = sound.toggleMute();
    btnMute.textContent = muted ? '🔇' : '🔊';
    return;
  }

  const p = game.player;
  if (!p) return;

  if (p.faction === FACTION.SHEEP) {
    if (e.code === 'KeyQ' || e.code === 'Digit1') toggleBuildMode('farm');
    else if (e.code === 'KeyW' || e.code === 'Digit2') toggleBuildMode('stone_farm');
    else if (e.code === 'KeyE' || e.code === 'Digit3') toggleBuildMode('frost_tower');
    else if (e.code === 'KeyR' || e.code === 'Digit4') toggleBuildMode('gold_farm');
    else if (e.code === 'KeyF') game.castSheepBlink(p);
    else if (e.code === 'KeyD') game.salvageNearestOwnBuilding(p);
    else if (e.code === 'KeyS') game.castSheepInvis(p);
  } else {
    if (e.code === 'KeyQ' || e.code === 'Digit1') game.castWolfWindWalk(p);
    else if (e.code === 'KeyW' || e.code === 'Digit2') game.castWolfTimberCleave(p);
    else if (e.code === 'KeyE' || e.code === 'Digit3') game.castWolfHowl(p);
    else if (e.code === 'KeyR' || e.code === 'Digit4') {
      const ok = game.castWolfFrenzy(p);
      if (ok && p.cooldowns.mirror <= 0) game.castWolfMirror(p);
    }
    else if (e.code === 'KeyF') game.castWolfBlink(p, mouseWorld.x, mouseWorld.y);
    else if (e.code === 'KeyB') toggleWolfShop();
  }
});

window.addEventListener('keyup', (e) => {
  if (game) game.keys.delete(e.code);
});

// ================== HUD 即時同步 ==================
function formatTime(sec) {
  const s = Math.ceil(sec);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function updateHUD() {
  if (!game || !game.player) return;
  const p = game.player;

  const aliveSheep = game.units.filter(
    (u) => u.faction === FACTION.SHEEP && u.state === UNIT_STATE.ALIVE
  ).length;
  const spiritSheep = game.units.filter(
    (u) => u.faction === FACTION.SHEEP && u.state === UNIT_STATE.SPIRIT
  ).length;
  const wolves = game.units.filter(
    (u) => u.faction === FACTION.WOLF && u.state === UNIT_STATE.ALIVE && !u.isIllusion
  ).length;

  aliveSheepCountEl.textContent = aliveSheep;
  spiritSheepCountEl.textContent = spiritSheep;
  wolfCountEl.textContent = wolves;

  const timerLabelEl = document.querySelector('.timer-label');
  if (game.prepTimeLeft > 0) {
    if (timerLabelEl) timerLabelEl.textContent = '🌲 森林備戰（野狼出籠倒數）';
    matchTimerEl.textContent = formatTime(game.prepTimeLeft);
    matchTimerEl.classList.remove('urgent');
    matchTimerEl.style.color = '#4ade80';
  } else {
    if (timerLabelEl) timerLabelEl.textContent = '剩餘存活時間';
    matchTimerEl.textContent = formatTime(game.timeLeft);
    matchTimerEl.classList.toggle('urgent', game.timeLeft <= 30);
    matchTimerEl.style.color = '';
  }
  goldDisplayEl.textContent = Math.floor(p.gold);

  // 單位面板
  unitPortraitEl.textContent = p.state === UNIT_STATE.SPIRIT ? '👻' : p.faction === FACTION.SHEEP ? '🐑' : '🐺';
  unitNameEl.textContent = p.name;
  unitRoleBadgeEl.className = `role-badge ${p.faction}`;
  unitRoleBadgeEl.textContent =
    p.faction === FACTION.SHEEP
      ? '1×1 格・可鑽樹林縫隙與獨木橋'
      : `2×2 格・攻擊力 ${p.effectiveAttackDamage}`;

  unitStatusTextEl.textContent =
    p.state === UNIT_STATE.SPIRIT
      ? '狀態：被關在中央監獄，等待隊友救援！'
      : p.faction === FACTION.SHEEP
        ? '狀態：存活逃亡中（按 S 可短暫隱身）'
        : '狀態：狩獵中（按 B 開啟野狼商店）';

  statSpeedEl.textContent = Math.round(p.effectiveSpeed);
  if (p.faction === FACTION.SHEEP) {
    statMetric1LabelEl.textContent = '已蓋農場';
    statMetric1ValEl.textContent = p.stats.farmsBuilt;
    statMetric2LabelEl.textContent = '救援次數';
    statMetric2ValEl.textContent = p.stats.rescues;
  } else {
    statMetric1LabelEl.textContent = '捕獲小羊';
    statMetric1ValEl.textContent = p.stats.catches;
    statMetric2LabelEl.textContent = '拆毀農場';
    statMetric2ValEl.textContent = p.stats.farmsDestroyed;
  }

  // Buff 標籤
  const buffs = [];
  if (p.invulnTimer > 0) buffs.push(`✨ 無敵加速 ${p.invulnTimer.toFixed(1)}s`);
  if (p.invisTimer > 0) buffs.push(`👻 隱形 ${p.invisTimer.toFixed(1)}s`);
  if (p.frenzyTimer > 0) buffs.push(`🔥 血性狂暴 ${p.frenzyTimer.toFixed(1)}s`);
  if (p.slowTimer > 0) buffs.push(`❄️ 減速 ${p.slowTimer.toFixed(1)}s`);
  if (p.items.gem > 0) buffs.push('💎 真視顯影');
  if (p.items.boots > 0) buffs.push(`🥾 疾行靴 Lv.${p.items.boots}`);
  if (p.items.claws > 0) buffs.push(`⚔️ 巨爪 Lv.${p.items.claws}`);

  buffRowEl.innerHTML = buffs.map((b) => `<span class="buff-chip">${b}</span>`).join('');

  // 戰報列表
  notificationFeedEl.innerHTML = game.notifications
    .map((n) => `<div class="notif-item ${n.type}">${n.text}</div>`)
    .join('');

  updateCommandCardState();

  if (!shopOverlay.classList.contains('hidden')) {
    shopGoldValEl.textContent = Math.floor(p.gold);
  }
}

function showGameOverModal() {
  if (!game || !game.player) return;
  const p = game.player;
  const isWin = game.winner === p.faction;
  const banner = document.getElementById('goBanner');
  const subtitle = document.getElementById('goSubtitle');
  const statsBox = document.getElementById('goStats');

  banner.textContent = isWin ? '🏆 勝利！' : '💀 惜敗！';
  banner.className = `go-banner ${isWin ? 'win' : 'lose'}`;

  subtitle.textContent =
    game.winner === FACTION.SHEEP
      ? '時間到！場上仍有小羊成功存活，小羊陣營獲得最終勝利！'
      : '所有小羊皆已被關進中央監獄，野狼陣營完成完美圍獵！';

  const items =
    p.faction === FACTION.SHEEP
      ? [
          ['生存耗時', formatTime(game.elapsedTime)],
          ['建造農場數', p.stats.farmsBuilt],
          ['成功救援隊友', p.stats.rescues],
          ['被捕次數', p.stats.timesCaught],
        ]
      : [
          ['狩獵耗時', formatTime(game.elapsedTime)],
          ['捕獲小羊數', p.stats.catches],
          ['拆毀農場數', p.stats.farmsDestroyed],
          ['剩餘金幣', `${Math.floor(p.gold)} G`],
        ];

  statsBox.innerHTML = items
    .map(([label, val]) => `<div class="go-stat-box"><span>${label}</span><strong>${val}</strong></div>`)
    .join('');

  gameOverOverlay.classList.remove('hidden');
}

// ================== 主動畫迴圈 ==================
function loop(now) {
  const dt = (now - lastTime) / 1000;
  lastTime = now;

  if (game) {
    // 隨時更新滑鼠世界座標（納入縮放係數，鏡頭移動時建造預覽才不會漂移）
    const zoom = game.camera.zoom || 1;
    mouseWorld.x = game.camera.x + (mouseScreen.x - canvas.width / 2) / zoom;
    mouseWorld.y = game.camera.y + (mouseScreen.y - canvas.height / 2) / zoom;

    game.update(dt, canvas.width, canvas.height);
    renderer.render(game, mouseWorld);

    hudTick += dt;
    if (hudTick >= 0.1) {
      hudTick = 0;
      updateHUD();
    }

    if (game.gameOver && !gameOverShown) {
      gameOverShown = true;
      updateHUD();
      showGameOverModal();
    }
  }

  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);
