import {
  BUILDING_TYPES,
  DEFAULT_CONFIG,
  DIFFICULTY_PARAMS,
  FACTION,
  MAP_COLS,
  MAP_ROWS,
  TILE_SIZE,
  UNIT_STATE,
  WOLF_SHOP_ITEMS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from './constants.js';
import { Building, Projectile, resetEntityIds, Unit, Ward } from './entities.js';
import { GameMap } from './map.js';
import { findPath } from './pathfinding.js';
import { updateAI } from './ai.js';
import { sound } from './audio.js';

/**
 * 核心遊戲引擎：管理所有單位、建築、碰撞、救援、視野迷霧、經濟與勝負判定
 */
export class Game {
  constructor(config = DEFAULT_CONFIG) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.map = new GameMap();
    this.units = [];
    this.buildings = [];
    this.projectiles = [];
    this.wards = [];
    this.particles = [];
    this.floatingTexts = [];
    this.clickIndicators = [];
    this.slashWaves = []; // 野狼「裂木狂斬」旋風斬擊特效
    this.notifications = []; // 頂部即時戰報

    this.player = null;
    this.timeLeft = this.config.durationSec;
    this.prepTimeLeft = this.config.playerFaction === FACTION.SHEEP ? 15 : 6; // 開局小羊先逃跑建基地時間
    this.elapsedTime = 0;
    this.paused = false;
    this.gameOver = false;
    this.winner = null; // FACTION.SHEEP | FACTION.WOLF

    // 建造預覽模式（玩家為羊時）
    this.buildMode = null; // null | 'farm' | 'stone_farm' | 'frost_tower' | 'gold_farm'

    // 戰爭迷霧網格（0=未探索, 1=已探索迷霧, 2=即時可見）
    this.fogGrid = new Uint8Array(MAP_COLS * MAP_ROWS);

    // 攝影機（支援手機自動縮放視野）
    this.camera = {
      x: 0,
      y: 0,
      locked: true,
      zoom: 1,
    };

    // 鍵盤與虛擬搖桿輸入狀態
    this.keys = new Set();
    this.joystick = { active: false, dx: 0, dy: 0 };

    // 畫面震動效果
    this.shakeTime = 0;
    this.shakeIntensity = 0;

    this.initMatch();
  }

  initMatch() {
    resetEntityIds();
    this.units = [];
    this.buildings = [];
    this.projectiles = [];
    this.wards = [];
    this.particles = [];
    this.floatingTexts = [];
    this.clickIndicators = [];
    this.notifications = [];
    this.fogGrid.fill(0);

    const diff = DIFFICULTY_PARAMS[this.config.difficulty] || DIFFICULTY_PARAMS.normal;
    const isPlayerSheep = this.config.playerFaction === FACTION.SHEEP;

    // 生成小羊陣營
    for (let i = 0; i < this.config.sheepCount; i++) {
      const sp = this.map.sheepSpawns[i % this.map.sheepSpawns.length];
      const isPlayer = isPlayerSheep && i === 0;
      const sheep = new Unit({
        faction: FACTION.SHEEP,
        name: isPlayer ? '你（小羊）' : `小羊 #${i + 1}`,
        x: sp.x + (Math.random() - 0.5) * 18,
        y: sp.y + (Math.random() - 0.5) * 18,
        isPlayer,
        colorIndex: i,
      });
      this.units.push(sheep);
      if (isPlayer) this.player = sheep;
    }

    // 生成野狼陣營
    for (let i = 0; i < this.config.wolfCount; i++) {
      const sp = this.map.wolfSpawns[i % this.map.wolfSpawns.length];
      const isPlayer = !isPlayerSheep && i === 0;
      const wolf = new Unit({
        faction: FACTION.WOLF,
        name: isPlayer ? '你（野狼）' : `野狼 #${i + 1}`,
        x: sp.x + (Math.random() - 0.5) * 18,
        y: sp.y + (Math.random() - 0.5) * 18,
        isPlayer,
        colorIndex: i,
      });
      if (!isPlayer) {
        wolf.baseSpeed *= diff.wolfSpeedMult;
        wolf.attackDamage *= diff.wolfDmgMult;
      }
      this.units.push(wolf);
      if (isPlayer) this.player = wolf;
    }

    // 初始鏡頭對準玩家
    if (this.player) {
      this.camera.x = this.player.x;
      this.camera.y = this.player.y;
    }

    this.pushNotification(
      isPlayerSheep
        ? `🌲 森林備戰 ${this.prepTimeLeft} 秒！趁野狼尚未出籠，快鑽進森林空地蓋黃金穀倉 [R] 與農場 [Q/W/E] 建立基地！`
        : `🐺 小羊正在森林逃竄（${this.prepTimeLeft} 秒後出籠）！出籠後可用 [W] 裂木狂斬大範圍清樹破陣！`,
      'info'
    );
  }

  pushNotification(text, type = 'info') {
    this.notifications.unshift({
      text,
      type,
      life: 5.5,
      maxLife: 5.5,
    });
    if (this.notifications.length > 5) {
      this.notifications.pop();
    }
  }

  addFloatingText(x, y, text, color = '#ffffff', size = 14) {
    this.floatingTexts.push({
      x,
      y,
      text,
      color,
      size,
      life: 1.05,
      maxLife: 1.05,
    });
  }

  spawnParticles(x, y, color, count = 10, speed = 90) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (0.3 + Math.random() * 0.8) * speed;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: 2.5 + Math.random() * 3.5,
        color,
        life: 0.35 + Math.random() * 0.35,
        maxLife: 0.7,
      });
    }
  }

  triggerShake(intensity = 5, duration = 0.2) {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    this.shakeTime = Math.max(this.shakeTime, duration);
  }

  // ================== 玩家指令介面 ==================

  commandMove(worldX, worldY) {
    const p = this.player;
    if (!p || p.state !== UNIT_STATE.ALIVE || this.gameOver) return;
    if (p.faction === FACTION.WOLF && this.prepTimeLeft > 0) {
      this.addFloatingText(p.x, p.y - 24, `還有 ${Math.ceil(this.prepTimeLeft)} 秒出籠！`, '#fbbf24', 13);
      return;
    }

    p.attackTargetId = null;
    p.chopTarget = null;

    // 若玩家是野狼且右鍵點到敵方小羊、建築或樹木 -> 自動切換為追擊/拆房/砍樹
    if (p.faction === FACTION.WOLF) {
      const clickedSheep = this.findUnitAt(worldX, worldY, FACTION.SHEEP, 28);
      if (clickedSheep) {
        p.attackTargetId = clickedSheep.id;
        p.path = findPath(this.map, p.x, p.y, clickedSheep.x, clickedSheep.y, {
          footprintSize: 2,
          buildingCost: 6,
          treeCost: 6.5,
          maxNodes: 420,
        });
        this.clickIndicators.push({ x: clickedSheep.x, y: clickedSheep.y, color: '#ff5252', life: 0.45 });
        return;
      }
      const clickedBuilding = this.findBuildingAt(worldX, worldY);
      if (clickedBuilding) {
        p.attackTargetId = clickedBuilding.id;
        p.path = findPath(this.map, p.x, p.y, clickedBuilding.x, clickedBuilding.y, {
          footprintSize: 2,
          buildingCost: 4,
          treeCost: 6.5,
          maxNodes: 420,
        });
        this.clickIndicators.push({ x: clickedBuilding.x, y: clickedBuilding.y, color: '#ff9800', life: 0.45 });
        return;
      }
      const tc = Math.floor(worldX / TILE_SIZE);
      const tr = Math.floor(worldY / TILE_SIZE);
      if (this.map.isDestructibleTree(tc, tr)) {
        p.chopTarget = { c: tc, r: tr };
        p.path = findPath(this.map, p.x, p.y, (tc + 0.5) * TILE_SIZE, (tr + 0.5) * TILE_SIZE, {
          footprintSize: 2,
          buildingCost: 5,
          treeCost: 4,
          maxNodes: 420,
        });
        this.clickIndicators.push({ x: (tc + 0.5) * TILE_SIZE, y: (tr + 0.5) * TILE_SIZE, color: '#a3e635', life: 0.45 });
        return;
      }
    }

    p.path = findPath(this.map, p.x, p.y, worldX, worldY, {
      footprintSize: p.footprintSize,
      buildingCost: p.faction === FACTION.WOLF ? 7 : 0,
      treeCost: p.faction === FACTION.WOLF ? 6.5 : 0,
      maxNodes: 460,
    });
    p.moveTarget = { x: worldX, y: worldY };
    this.clickIndicators.push({ x: worldX, y: worldY, color: '#4ade80', life: 0.4 });
  }

  findUnitAt(wx, wy, faction, radiusPadding = 16) {
    for (const u of this.units) {
      if (u.state !== UNIT_STATE.ALIVE) continue;
      if (faction && u.faction !== faction) continue;
      if (Math.hypot(u.x - wx, u.y - wy) <= u.radius + radiusPadding) {
        return u;
      }
    }
    return null;
  }

  findBuildingAt(wx, wy) {
    const c = Math.floor(wx / TILE_SIZE);
    const r = Math.floor(wy / TILE_SIZE);
    if (!this.map.inBounds(c, r)) return null;
    const bid = this.map.buildingGrid[this.map.idx(c, r)];
    if (!bid) return null;
    return this.buildings.find((b) => b.id === bid) || null;
  }

  // ================== 小羊建造與技能 ==================

  tryBuildFarm(unit, typeKey, tileC, tileR, isAI = false) {
    if (!unit || unit.faction !== FACTION.SHEEP || unit.state !== UNIT_STATE.ALIVE) return false;
    const def = BUILDING_TYPES[typeKey];
    if (!def) return false;

    if (unit.cooldowns.build > 0) {
      if (!isAI) sound.playError();
      return false;
    }

    if (unit.gold < def.cost) {
      if (!isAI) {
        sound.playError();
        this.addFloatingText(unit.x, unit.y - 20, '金幣不足！', '#ff6b6b', 13);
      }
      return false;
    }

    // 建造距離限制（經典 Sheep Tag 需在羊附近蓋房）
    const bx = (tileC + def.size * 0.5) * TILE_SIZE;
    const by = (tileR + def.size * 0.5) * TILE_SIZE;
    if (Math.hypot(bx - unit.x, by - unit.y) > 155) {
      if (!isAI) {
        sound.playError();
        this.addFloatingText(bx, by - 12, '距離太遠！', '#fbbf24', 13);
      }
      return false;
    }

    if (!this.map.canBuildAt(tileC, tileR, def.size, this.units)) {
      if (!isAI) {
        sound.playError();
        this.addFloatingText(bx, by - 12, '無法在此建造', '#ff6b6b', 13);
      }
      return false;
    }

    unit.gold -= def.cost;
    unit.cooldowns.build = def.cooldown;
    unit.stats.farmsBuilt++;

    const b = new Building({ typeKey, tileC, tileR, ownerId: unit.id });
    this.buildings.push(b);
    this.map.placeBuilding(b);

    this.spawnParticles(b.x, b.y, '#e2c08d', 8, 65);
    if (!isAI || this.isPointVisibleToPlayer(b.x, b.y)) {
      sound.playBuild();
    }
    return true;
  }

  /**
   * 拆毀離自己最近的一座己方建築（卡死自己時的經典救援鍵 [D]）
   */
  salvageNearestOwnBuilding(unit) {
    if (!unit || unit.faction !== FACTION.SHEEP || unit.state !== UNIT_STATE.ALIVE) return false;
    let best = null;
    let bestDist = 140;
    for (const b of this.buildings) {
      if (b.ownerId !== unit.id) continue;
      const d = Math.hypot(b.x - unit.x, b.y - unit.y);
      if (d < bestDist) {
        bestDist = d;
        best = b;
      }
    }
    if (!best) {
      if (unit.isPlayer) {
        this.addFloatingText(unit.x, unit.y - 20, '附近沒有自己的建築', '#cbd5e1', 12);
      }
      return false;
    }
    const refund = Math.floor(best.def.cost * 0.5);
    if (refund > 0) unit.gold += refund;
    this.destroyBuilding(best, null, true);
    if (unit.isPlayer) {
      this.addFloatingText(best.x, best.y - 10, refund > 0 ? `已拆除 +${refund}G` : '已拆除農場', '#94a3b8', 13);
    }
    return true;
  }

  /**
   * 小羊主動技能 [F]：瞬步閃現
   */
  castSheepBlink(unit, angle = null) {
    if (!unit || unit.faction !== FACTION.SHEEP || unit.state !== UNIT_STATE.ALIVE) return false;
    if (unit.cooldowns.blink > 0) {
      if (unit.isPlayer) sound.playError();
      return false;
    }
    const dir = angle !== null ? angle : unit.facing;
    const dist = 135;
    let tx = unit.x;
    let ty = unit.y;
    // 從最遠往回找合法落點（可越過 1 格牆壁或農場！）
    for (let step = dist; step >= 32; step -= 16) {
      const cx = Math.max(TILE_SIZE * 2, Math.min(WORLD_WIDTH - TILE_SIZE * 2, unit.x + Math.cos(dir) * step));
      const cy = Math.max(TILE_SIZE * 2, Math.min(WORLD_HEIGHT - TILE_SIZE * 2, unit.y + Math.sin(dir) * step));
      const tc = Math.floor(cx / TILE_SIZE);
      const tr = Math.floor(cy / TILE_SIZE);
      if (!this.map.isBlocked(tc, tr, false)) {
        tx = cx;
        ty = cy;
        break;
      }
    }

    this.spawnParticles(unit.x, unit.y, '#38bdf8', 12, 85);
    unit.x = tx;
    unit.y = ty;
    unit.path = [];
    unit.cooldowns.blink = 11;
    this.spawnParticles(unit.x, unit.y, '#bae6fd', 14, 95);
    if (unit.isPlayer || this.isPointVisibleToPlayer(unit.x, unit.y)) {
      sound.playBlink();
    }
    return true;
  }

  /**
   * 小羊主動技能 [S]：草叢隱身（短暫隱形躲避野狼）
   */
  castSheepInvis(unit) {
    if (!unit || unit.faction !== FACTION.SHEEP || unit.state !== UNIT_STATE.ALIVE) return false;
    if (unit.cooldowns.invis > 0) {
      if (unit.isPlayer) sound.playError();
      return false;
    }
    unit.invisTimer = 5.0;
    unit.cooldowns.invis = 20;
    this.spawnParticles(unit.x, unit.y, '#e2e8f0', 12, 60);
    if (unit.isPlayer) {
      sound.playBlink();
      this.addFloatingText(unit.x, unit.y - 20, '隱身潛行！', '#e2e8f0', 14);
    }
    return true;
  }

  // ================== 野狼技能與商店 ==================

  castWolfWindWalk(unit) {
    if (!unit || unit.faction !== FACTION.WOLF || unit.state !== UNIT_STATE.ALIVE) return false;
    if (unit.cooldowns.windwalk > 0) {
      if (unit.isPlayer) sound.playError();
      return false;
    }
    unit.invisTimer = 6.0;
    unit.cooldowns.windwalk = 14;
    this.spawnParticles(unit.x, unit.y, '#a855f7', 14, 80);
    if (unit.isPlayer || this.isPointVisibleToPlayer(unit.x, unit.y)) {
      sound.playBlink();
    }
    if (unit.isPlayer) {
      this.addFloatingText(unit.x, unit.y - 24, '疾風步！', '#c084fc', 14);
    }
    return true;
  }

  castWolfTimberCleave(unit) {
    if (!unit || unit.faction !== FACTION.WOLF || unit.state !== UNIT_STATE.ALIVE) return false;
    if (this.prepTimeLeft > 0) {
      if (unit.isPlayer) sound.playError();
      return false;
    }
    if (unit.cooldowns.timber > 0) {
      if (unit.isPlayer) sound.playError();
      return false;
    }

    unit.cooldowns.timber = 7.5;
    unit.attackAnim = 1;
    unit.invisTimer = 0;

    // 清樹半徑隨拆房巨爪等級提升（基礎 135px，可一口氣清掉大片森林！）
    const radius = 135 + unit.items.claws * 16;
    const rTiles = Math.ceil(radius / TILE_SIZE);
    const cc = Math.floor(unit.x / TILE_SIZE);
    const cr = Math.floor(unit.y / TILE_SIZE);

    let cleared = 0;
    for (let r = cr - rTiles; r <= cr + rTiles; r++) {
      for (let c = cc - rTiles; c <= cc + rTiles; c++) {
        const tx = (c + 0.5) * TILE_SIZE;
        const ty = (r + 0.5) * TILE_SIZE;
        if (Math.hypot(tx - unit.x, ty - unit.y) <= radius) {
          if (this.map.clearTree(c, r)) {
            cleared++;
            if (cleared <= 18) {
              this.spawnParticles(tx, ty, '#4ade80', 3, 90);
              this.spawnParticles(tx, ty, '#8b5a2b', 2, 70);
            }
          }
        }
      }
    }

    // 同時對範圍內的農場造成重創！
    const cleaveDmg = Math.round(unit.effectiveAttackDamage * 1.45);
    for (const b of [...this.buildings]) {
      if (Math.hypot(b.x - unit.x, b.y - unit.y) <= radius + 16) {
        this.damageBuilding(b, cleaveDmg, unit);
      }
    }

    // 給予清樹金幣獎勵
    if (cleared > 0) {
      const realWolf = unit.isIllusion
        ? this.units.find((u) => u.id === unit.ownerId) || unit
        : unit;
      const bonus = cleared * 2;
      realWolf.gold += bonus;
      realWolf.stats.treesCleared += cleared;
      if (realWolf.isPlayer) {
        this.addFloatingText(unit.x, unit.y - 28, `🪓 清空 ${cleared} 棵樹 +${bonus}G！`, '#a3e635', 14);
      }
    } else if (unit.isPlayer) {
      this.addFloatingText(unit.x, unit.y - 28, '🪓 裂木狂斬！', '#fb923c', 14);
    }

    this.slashWaves.push({
      x: unit.x,
      y: unit.y,
      radius,
      life: 0.35,
      maxLife: 0.35,
    });

    if (unit.isPlayer || this.isPointVisibleToPlayer(unit.x, unit.y)) {
      sound.playDestroy();
      this.triggerShake(5, 0.2);
    }
    return true;
  }

  castWolfMirror(unit) {
    if (!unit || unit.faction !== FACTION.WOLF || unit.state !== UNIT_STATE.ALIVE || unit.isIllusion) return false;
    if (unit.cooldowns.mirror > 0) {
      if (unit.isPlayer) sound.playError();
      return false;
    }
    unit.cooldowns.mirror = 22;

    // 召喚 2 隻鏡像分身
    for (let i = 0; i < 2; i++) {
      const ang = unit.facing + (i === 0 ? 1.1 : -1.1);
      const pos = this.map.resolveCircleCollision(
        unit.x + Math.cos(ang) * 44,
        unit.y + Math.sin(ang) * 44,
        20.5,
        false
      );
      const clone = new Unit({
        faction: FACTION.WOLF,
        name: `${unit.name}（分身）`,
        x: pos.x,
        y: pos.y,
        isPlayer: false,
        isIllusion: true,
        ownerId: unit.id,
        colorIndex: 1,
      });
      clone.items.boots = unit.items.boots;
      this.units.push(clone);
      this.spawnParticles(clone.x, clone.y, '#818cf8', 12, 80);
    }

    if (unit.isPlayer || this.isPointVisibleToPlayer(unit.x, unit.y)) {
      sound.playBlink();
    }
    if (unit.isPlayer) {
      this.addFloatingText(unit.x, unit.y - 24, '鏡像分身！', '#818cf8', 14);
    }
    return true;
  }

  castWolfHowl(unit) {
    if (!unit || unit.faction !== FACTION.WOLF || unit.state !== UNIT_STATE.ALIVE) return false;
    if (unit.cooldowns.howl > 0) {
      if (unit.isPlayer) sound.playError();
      return false;
    }
    unit.cooldowns.howl = 16;
    unit.howlBuffTimer = 6.0;

    // 範圍減速周圍小羊並強化附近狼友
    const radius = 260;
    for (const other of this.units) {
      if (other.state !== UNIT_STATE.ALIVE) continue;
      const d = Math.hypot(other.x - unit.x, other.y - unit.y);
      if (d > radius) continue;
      if (other.faction === FACTION.SHEEP) {
        other.slowTimer = Math.max(other.slowTimer, 3.2);
        other.slowFactor = Math.min(other.slowFactor, 0.62);
        other.invisTimer = 0; // 震出隱形
        this.addFloatingText(other.x, other.y - 16, '恐懼減速！', '#fb923c', 12);
      } else {
        other.howlBuffTimer = Math.max(other.howlBuffTimer, 6.0);
      }
    }

    this.spawnParticles(unit.x, unit.y, '#ef4444', 22, 140);
    if (unit.isPlayer || this.isPointVisibleToPlayer(unit.x, unit.y)) {
      sound.playHowl();
      this.triggerShake(4, 0.22);
    }
    return true;
  }

  castWolfFrenzy(unit) {
    if (!unit || unit.faction !== FACTION.WOLF || unit.state !== UNIT_STATE.ALIVE) return false;
    if (unit.cooldowns.frenzy > 0) {
      if (unit.isPlayer) sound.playError();
      return false;
    }
    unit.frenzyTimer = 6.5;
    unit.cooldowns.frenzy = 20;
    this.spawnParticles(unit.x, unit.y, '#f97316', 18, 110);
    if (unit.isPlayer || this.isPointVisibleToPlayer(unit.x, unit.y)) {
      sound.playHowl();
    }
    if (unit.isPlayer) {
      this.addFloatingText(unit.x, unit.y - 24, '血性狂暴！', '#fb923c', 15);
    }
    return true;
  }

  castWolfBlink(unit, targetX, targetY) {
    if (!unit || unit.faction !== FACTION.WOLF || unit.state !== UNIT_STATE.ALIVE) return false;
    if (unit.items.blink_dagger <= 0) {
      if (unit.isPlayer) {
        sound.playError();
        this.addFloatingText(unit.x, unit.y - 24, '請先在商店 [B] 購買閃現匕首', '#fbbf24', 13);
      }
      return false;
    }
    if (unit.cooldowns.wolfBlink > 0) {
      if (unit.isPlayer) sound.playError();
      return false;
    }

    const ang = Math.atan2(targetY - unit.y, targetX - unit.x);
    const maxDist = 175;
    const reqDist = Math.min(maxDist, Math.hypot(targetX - unit.x, targetY - unit.y));
    let dest = null;

    for (let step = reqDist; step >= 32; step -= 16) {
      const cx = Math.max(TILE_SIZE * 3, Math.min(WORLD_WIDTH - TILE_SIZE * 3, unit.x + Math.cos(ang) * step));
      const cy = Math.max(TILE_SIZE * 3, Math.min(WORLD_HEIGHT - TILE_SIZE * 3, unit.y + Math.sin(ang) * step));
      const c = Math.floor(cx / TILE_SIZE - 0.5);
      const r = Math.floor(cy / TILE_SIZE - 0.5);
      if (
        !this.map.isBlocked(c, r, false) &&
        !this.map.isBlocked(c + 1, r, false) &&
        !this.map.isBlocked(c, r + 1, false) &&
        !this.map.isBlocked(c + 1, r + 1, false)
      ) {
        dest = { x: cx, y: cy };
        break;
      }
    }

    if (!dest) {
      if (unit.isPlayer) sound.playError();
      return false;
    }

    this.spawnParticles(unit.x, unit.y, '#ef4444', 14, 90);
    unit.x = dest.x;
    unit.y = dest.y;
    unit.path = [];
    unit.cooldowns.wolfBlink = 13;
    this.spawnParticles(unit.x, unit.y, '#fca5a5', 16, 100);
    sound.playBlink();
    return true;
  }

  buyWolfItem(unit, itemId, isAI = false) {
    if (!unit || unit.faction !== FACTION.WOLF || unit.state !== UNIT_STATE.ALIVE) return false;
    const item = WOLF_SHOP_ITEMS.find((i) => i.id === itemId);
    if (!item) return false;

    if (!item.consumable && (unit.items[itemId] || 0) >= item.maxLevel) {
      if (!isAI) sound.playError();
      return false;
    }

    if (unit.gold < item.cost) {
      if (!isAI) {
        sound.playError();
        this.addFloatingText(unit.x, unit.y - 24, '金幣不足！', '#ff6b6b', 13);
      }
      return false;
    }

    unit.gold -= item.cost;

    if (itemId === 'ward') {
      this.wards.push(new Ward({ x: unit.x, y: unit.y, ownerId: unit.id }));
      this.spawnParticles(unit.x, unit.y, '#38bdf8', 14, 70);
      if (!isAI) {
        sound.playGold();
        this.addFloatingText(unit.x, unit.y - 24, '已插下崗哨守衛！', '#38bdf8', 14);
      }
    } else {
      unit.items[itemId] = (unit.items[itemId] || 0) + 1;
      if (!isAI) {
        sound.playGold();
        this.addFloatingText(unit.x, unit.y - 24, `獲得 ${item.name}！`, '#facc15', 14);
      }
    }
    return true;
  }

  // ================== 主更新迴圈 ==================

  update(dt, canvasWidth, canvasHeight) {
    if (this.paused || this.gameOver) return;

    const clampedDt = Math.min(dt, 0.05);
    this.elapsedTime += clampedDt;

    // 處理開局準備倒數（小羊先逃跑建基地，倒數結束野狼才出籠）
    if (this.prepTimeLeft > 0) {
      this.prepTimeLeft = Math.max(0, this.prepTimeLeft - clampedDt);
      if (this.prepTimeLeft === 0) {
        this.pushNotification('🐺 準備時間結束！野狼正式出籠，狩獵開始！', 'danger');
        sound.playHowl();
        this.triggerShake(4, 0.25);
      }
    } else {
      this.timeLeft = Math.max(0, this.timeLeft - clampedDt);
    }

    // 震動衰減
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - clampedDt);
    }

    // 1. 處理玩家鍵盤直接移動（WASD / 方向鍵，支援與右鍵 RTS 混用）
    this.handlePlayerKeyboardMove(clampedDt);

    // 2. 更新 AI
    updateAI(this, clampedDt);

    // 3. 更新所有單位（冷卻、經濟、移動、碰撞、攻擊、救援）
    this.updateUnits(clampedDt);

    // 4. 更新建築（建造動畫、經濟產出、冰霜塔攻擊）
    this.updateBuildings(clampedDt);

    // 5. 更新投射物與守衛
    this.updateProjectiles(clampedDt);
    this.updateWards(clampedDt);

    // 6. 更新特效與提示
    this.updateVisualEffects(clampedDt);

    // 7. 更新戰爭迷霧
    this.updateFogOfWar();

    // 8. 更新攝影機
    this.updateCamera(clampedDt, canvasWidth, canvasHeight);

    // 9. 判定勝負
    this.checkWinCondition();
  }

  handlePlayerKeyboardMove(dt) {
    const p = this.player;
    if (!p || p.state !== UNIT_STATE.ALIVE) return;
    if (p.faction === FACTION.WOLF && this.prepTimeLeft > 0) return;

    let dx = 0;
    let dy = 0;
    let mag = 1;

    if (this.joystick.active && (Math.abs(this.joystick.dx) > 0.05 || Math.abs(this.joystick.dy) > 0.05)) {
      dx = this.joystick.dx;
      dy = this.joystick.dy;
      const len = Math.hypot(dx, dy);
      mag = Math.min(1, len);
      dx /= len;
      dy /= len;
    } else {
      if (this.keys.has('ArrowUp')) dy -= 1;
      if (this.keys.has('ArrowDown')) dy += 1;
      if (this.keys.has('ArrowLeft')) dx -= 1;
      if (this.keys.has('ArrowRight')) dx += 1;
      if (dx !== 0 || dy !== 0) {
        const len = Math.hypot(dx, dy);
        dx /= len;
        dy /= len;
      }
    }

    if (dx !== 0 || dy !== 0) {
      p.path = [];
      const spd = p.effectiveSpeed * mag;
      const step = spd * dt;
      const next = this.map.resolveCircleCollision(
        p.x + dx * step,
        p.y + dy * step,
        p.radius,
        false
      );

      // 若野狼使用搖桿或方向鍵推擠農場或樹木，自動鎖定目標開咬／砍樹！
      const moved = Math.hypot(next.x - p.x, next.y - p.y);
      if (p.faction === FACTION.WOLF && moved < step * 0.45) {
        const nearB = this.findNearestBuilding(p.x + dx * 24, p.y + dy * 24, 68);
        if (nearB) {
          p.attackTargetId = nearB.id;
        } else {
          const blockingTree = this.findBlockingTree(p.x, p.y, Math.atan2(dy, dx));
          if (blockingTree) {
            p.chopTarget = blockingTree;
          }
        }
      } else {
        p.attackTargetId = null;
      }

      p.x = next.x;
      p.y = next.y;
      p.facing = Math.atan2(dy, dx);
      p.animTime += dt * 11 * Math.max(0.4, mag);
    }
  }

  updateUnits(dt) {
    const spirits = [];
    const aliveSheep = [];

    for (let i = this.units.length - 1; i >= 0; i--) {
      const u = this.units[i];

      // 鏡像分身壽命
      if (u.isIllusion) {
        u.illusionLife -= dt;
        if (u.illusionLife <= 0) {
          this.spawnParticles(u.x, u.y, '#818cf8', 10, 70);
          this.units.splice(i, 1);
          continue;
        }
      }

      // 更新冷卻與狀態計時
      for (const k of Object.keys(u.cooldowns)) {
        if (u.cooldowns[k] > 0) u.cooldowns[k] = Math.max(0, u.cooldowns[k] - dt);
      }
      if (u.slowTimer > 0) {
        u.slowTimer = Math.max(0, u.slowTimer - dt);
        if (u.slowTimer === 0) u.slowFactor = 1;
      }
      if (u.invulnTimer > 0) u.invulnTimer = Math.max(0, u.invulnTimer - dt);
      if (u.invisTimer > 0) u.invisTimer = Math.max(0, u.invisTimer - dt);
      if (u.frenzyTimer > 0) u.frenzyTimer = Math.max(0, u.frenzyTimer - dt);
      if (u.howlBuffTimer > 0) u.howlBuffTimer = Math.max(0, u.howlBuffTimer - dt);
      if (u.attackTimer > 0) u.attackTimer = Math.max(0, u.attackTimer - dt);
      if (u.attackAnim > 0) u.attackAnim = Math.max(0, u.attackAnim - dt * 4);

      // 靈魂狀態（關在中央監獄漂浮等待救援）
      if (u.state === UNIT_STATE.SPIRIT) {
        u.animTime += dt * 3;
        spirits.push(u);
        continue;
      }

      if (u.state !== UNIT_STATE.ALIVE) continue;

      // 野狼在開局備戰期間先原地待命，讓小羊逃跑建基地
      if (u.faction === FACTION.WOLF && this.prepTimeLeft > 0) {
        u.path = [];
        continue;
      }

      // 基礎被動金幣收入
      if (u.faction === FACTION.SHEEP) {
        u.gold += 2.2 * dt;
        aliveSheep.push(u);
      } else if (!u.isIllusion) {
        u.gold += 1.8 * dt;
      }

      // 野狼攻擊處理
      if (u.faction === FACTION.WOLF) {
        this.handleWolfCombat(u, dt);
      }

      // 沿路徑移動
      if (u.path && u.path.length > 0) {
        const wp = u.path[0];
        const dx = wp.x - u.x;
        const dy = wp.y - u.y;
        const dist = Math.hypot(dx, dy);

        if (dist < 10) {
          u.path.shift();
        } else {
          const spd = u.effectiveSpeed;
          const step = Math.min(dist, spd * dt);
          const nx = u.x + (dx / dist) * step;
          const ny = u.y + (dy / dist) * step;
          const resolved = this.map.resolveCircleCollision(nx, ny, u.radius, false);

          // 若狼移動被卡住 -> 優先拆農場，其次直接砍倒擋路的森林樹木！
          const moved = Math.hypot(resolved.x - u.x, resolved.y - u.y);
          if (u.faction === FACTION.WOLF && moved < step * 0.3) {
            const nearB = this.findNearestBuilding(u.x, u.y, 72);
            if (nearB) {
              u.attackTargetId = nearB.id;
            } else {
              const blockingTree = this.findBlockingTree(u.x, u.y, Math.atan2(dy, dx));
              if (blockingTree) {
                u.chopTarget = blockingTree;
              }
            }
          }

          u.x = resolved.x;
          u.y = resolved.y;
          u.facing = Math.atan2(dy, dx);
          u.animTime += dt * 11;
        }
      }
    }

    // 單位間柔性推擠（避免同陣營完全重疊，但小羊在樹縫不會互相卡死）
    for (let i = 0; i < this.units.length; i++) {
      const a = this.units[i];
      if (a.state !== UNIT_STATE.ALIVE) continue;
      for (let j = i + 1; j < this.units.length; j++) {
        const b = this.units[j];
        if (b.state !== UNIT_STATE.ALIVE) continue;
        if (a.faction !== b.faction) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        const minDist = (a.radius + b.radius) * 0.72;
        if (dist > 0.01 && dist < minDist) {
          const push = (minDist - dist) * 0.35;
          const px = (dx / dist) * push;
          const py = (dy / dist) * push;
          const ra = this.map.resolveCircleCollision(a.x - px, a.y - py, a.radius, false);
          const rb = this.map.resolveCircleCollision(b.x + px, b.y + py, b.radius, false);
          a.x = ra.x;
          a.y = ra.y;
          b.x = rb.x;
          b.y = rb.y;
        }
      }
    }

    // 救援判定：存活的小羊衝進中央監獄碰觸靈魂 -> 全員或該靈魂立刻復活！
    for (const savior of aliveSheep) {
      for (const spirit of spirits) {
        if (spirit.state !== UNIT_STATE.SPIRIT) continue;
        const d = Math.hypot(savior.x - spirit.x, savior.y - spirit.y);
        if (d < 44) {
          this.rescueSheep(savior, spirit);
        }
      }
    }
  }

  handleWolfCombat(wolf, dt) {
    // 優先檢查攻擊距離內是否有存活且非無敵的小羊（自動咬羊！）
    let targetSheep = null;
    let bestSheepDist = wolf.attackRange + 14;
    for (const s of this.units) {
      if (s.faction !== FACTION.SHEEP || s.state !== UNIT_STATE.ALIVE) continue;
      if (s.invulnTimer > 0) continue;
      if (s.invisTimer > 0 && !this.isRevealedToWolves(s.x, s.y)) continue;
      const d = Math.hypot(s.x - wolf.x, s.y - wolf.y);
      if (d <= bestSheepDist) {
        bestSheepDist = d;
        targetSheep = s;
      }
    }

    if (targetSheep) {
      if (wolf.attackTimer <= 0) {
        wolf.facing = Math.atan2(targetSheep.y - wolf.y, targetSheep.x - wolf.x);
        wolf.attackTimer = wolf.effectiveAttackCooldown;
        wolf.attackAnim = 1;
        wolf.invisTimer = 0; // 攻擊解除隱形
        this.catchSheep(wolf, targetSheep);
      }
      return;
    }

    // 若沒有羊在身旁，檢查是否指定或緊鄰建築需要拆毀
    let targetBuilding = null;
    if (wolf.attackTargetId) {
      targetBuilding = this.buildings.find((b) => b.id === wolf.attackTargetId) || null;
      if (targetBuilding) {
        const d = Math.hypot(targetBuilding.x - wolf.x, targetBuilding.y - wolf.y);
        if (d > wolf.attackRange + 36) {
          // 繼續走過去，不在攻擊距離內
          targetBuilding = null;
        }
      }
    }

    if (targetBuilding && wolf.attackTimer <= 0) {
      const dmg = wolf.effectiveAttackDamage;
      wolf.facing = Math.atan2(targetBuilding.y - wolf.y, targetBuilding.x - wolf.x);
      wolf.attackTimer = wolf.effectiveAttackCooldown;
      wolf.attackAnim = 1;
      wolf.invisTimer = 0;

      this.damageBuilding(targetBuilding, dmg, wolf);

      // 血性狂暴附帶濺射拆房！
      if (wolf.frenzyTimer > 0) {
        for (const otherB of [...this.buildings]) {
          if (otherB.id === targetBuilding.id) continue;
          if (Math.hypot(otherB.x - targetBuilding.x, otherB.y - targetBuilding.y) <= 95) {
            this.damageBuilding(otherB, Math.round(dmg * 0.5), wolf);
          }
        }
      }
      return;
    }

    // 檢查是否需要揮爪砍伐擋路的樹木
    if (wolf.chopTarget && wolf.attackTimer <= 0) {
      const { c, r } = wolf.chopTarget;
      if (!this.map.isDestructibleTree(c, r)) {
        wolf.chopTarget = null;
      } else {
        const tx = (c + 0.5) * TILE_SIZE;
        const ty = (r + 0.5) * TILE_SIZE;
        if (Math.hypot(tx - wolf.x, ty - wolf.y) <= wolf.attackRange + 26) {
          wolf.facing = Math.atan2(ty - wolf.y, tx - wolf.x);
          wolf.attackTimer = wolf.effectiveAttackCooldown;
          wolf.attackAnim = 1;
          const felled = this.map.damageTree(c, r, wolf.effectiveAttackDamage);
          this.spawnParticles(tx, ty, felled ? '#4ade80' : '#8b5a2b', felled ? 8 : 4, 70);
          if (wolf.isPlayer || this.isPointVisibleToPlayer(tx, ty)) {
            if (felled) sound.playDestroy();
            else sound.playBite();
          }
          if (felled) {
            const realWolf = wolf.isIllusion
              ? this.units.find((u) => u.id === wolf.ownerId) || wolf
              : wolf;
            realWolf.gold += 3;
            realWolf.stats.treesCleared++;
            wolf.chopTarget = null;
          }
        }
      }
    }
  }

  findBlockingTree(x, y, angle) {
    for (const dist of [28, 42]) {
      for (const da of [0, 0.45, -0.45]) {
        const px = x + Math.cos(angle + da) * dist;
        const py = y + Math.sin(angle + da) * dist;
        const c = Math.floor(px / TILE_SIZE);
        const r = Math.floor(py / TILE_SIZE);
        if (this.map.isDestructibleTree(c, r)) {
          return { c, r };
        }
      }
    }
    return null;
  }

  catchSheep(wolf, sheep) {
    // 狼抓到小羊：送進中央監獄變成靈魂！
    sheep.state = UNIT_STATE.SPIRIT;
    sheep.path = [];
    sheep.invisTimer = 0;
    sheep.stats.timesCaught++;

    // 放置於中央監獄內隨機安全點
    const pc = this.map.prisonCenter;
    const ang = Math.random() * Math.PI * 2;
    const rad = 20 + Math.random() * 58;
    sheep.x = pc.x + Math.cos(ang) * rad;
    sheep.y = pc.y + Math.sin(ang) * rad;

    // 給予野狼（或分身主人）擊殺獎勵
    const realWolf = wolf.isIllusion
      ? this.units.find((u) => u.id === wolf.ownerId) || wolf
      : wolf;
    realWolf.gold += 55;
    realWolf.stats.catches++;

    this.spawnParticles(sheep.x, sheep.y, '#a78bfa', 18, 95);
    this.addFloatingText(wolf.x, wolf.y - 26, '+55G 捕獲！', '#facc15', 15);
    sound.playSheepCaught();
    this.triggerShake(6, 0.25);

    const aliveCount = this.units.filter(
      (u) => u.faction === FACTION.SHEEP && u.state === UNIT_STATE.ALIVE
    ).length;

    this.pushNotification(
      `⚔️ ${realWolf.name} 抓住了 ${sheep.name}！（剩餘存活小羊：${aliveCount} 隻）`,
      'danger'
    );

    // 若被抓的是玩家，取消建造模式
    if (sheep.isPlayer) {
      this.buildMode = null;
      this.pushNotification('👻 你變成了靈魂被關進中央監獄！等待存活隊友衝進監獄碰觸你即可復活！', 'warn');
    }
  }

  rescueSheep(savior, spirit) {
    spirit.state = UNIT_STATE.ALIVE;
    spirit.hp = spirit.maxHp;
    spirit.invulnTimer = 2.0; // 剛復活給予 2 秒無敵與加速衝出監獄
    savior.invulnTimer = Math.max(savior.invulnTimer, 1.2);
    savior.gold += 35;
    savior.stats.rescues++;

    this.spawnParticles(spirit.x, spirit.y, '#4ade80', 22, 120);
    this.addFloatingText(spirit.x, spirit.y - 24, '✨ 復活救援！', '#4ade80', 16);
    sound.playRescue();

    this.pushNotification(`✨ ${savior.name} 衝進中央監獄成功救活了 ${spirit.name}！`, 'success');
  }

  damageBuilding(building, dmg, attacker) {
    building.hp -= dmg;
    building.hitFlash = 0.16;
    this.spawnParticles(building.x, building.y, '#d6b485', 5, 55);
    if (attacker.isPlayer || this.isPointVisibleToPlayer(building.x, building.y)) {
      sound.playBite();
    }
    this.addFloatingText(building.x, building.y - 16, `-${dmg}`, '#fca5a5', 12);

    if (building.hp <= 0) {
      this.destroyBuilding(building, attacker, false);
    }
  }

  destroyBuilding(building, attacker, isSalvage = false) {
    const idx = this.buildings.indexOf(building);
    if (idx === -1) return;
    this.buildings.splice(idx, 1);
    this.map.removeBuilding(building);

    this.spawnParticles(building.x, building.y, building.def.color, 16, 100);
    if (this.isPointVisibleToPlayer(building.x, building.y) || (attacker && attacker.isPlayer)) {
      sound.playDestroy();
    }

    if (!isSalvage && attacker) {
      const realWolf = attacker.isIllusion
        ? this.units.find((u) => u.id === attacker.ownerId) || attacker
        : attacker;
      realWolf.gold += building.def.goldReward;
      realWolf.stats.farmsDestroyed++;
      if (realWolf.isPlayer) {
        this.addFloatingText(building.x, building.y - 20, `+${building.def.goldReward}G`, '#facc15', 14);
        sound.playGold();
      }
    }
  }

  findNearestBuilding(x, y, maxDist = 80) {
    let best = null;
    let bestD = maxDist;
    for (const b of this.buildings) {
      const d = Math.hypot(b.x - x, b.y - y);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    return best;
  }

  updateBuildings(dt) {
    for (const b of this.buildings) {
      if (b.buildAnim < 1) {
        b.buildAnim = Math.min(1, b.buildAnim + dt * 5);
      }
      if (b.hitFlash > 0) {
        b.hitFlash = Math.max(0, b.hitFlash - dt);
      }

      // 建築為擁有者產出被動金幣
      const owner = this.units.find((u) => u.id === b.ownerId);
      if (owner && owner.state === UNIT_STATE.ALIVE) {
        owner.gold += b.def.incomePerSec * dt;
      }

      // 冰霜農場自動攻擊射程內的野狼
      if (b.typeKey === 'frost_tower') {
        if (b.attackTimer > 0) {
          b.attackTimer -= dt;
        } else {
          let target = null;
          let minD = b.def.attackRange;
          for (const u of this.units) {
            if (u.faction !== FACTION.WOLF || u.state !== UNIT_STATE.ALIVE) continue;
            if (u.invisTimer > 0) continue;
            const d = Math.hypot(u.x - b.x, u.y - b.y);
            if (d < minD) {
              minD = d;
              target = u;
            }
          }
          if (target) {
            b.attackTimer = b.def.attackCooldown;
            this.projectiles.push(
              new Projectile({
                x: b.x,
                y: b.y - 12,
                targetId: target.id,
                slowFactor: b.def.slowFactor,
                slowDuration: b.def.slowDuration,
              })
            );
          }
        }
      }
    }
  }

  updateProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      const target = this.units.find((u) => u.id === p.targetId && u.state === UNIT_STATE.ALIVE);
      if (!target) {
        this.projectiles.splice(i, 1);
        continue;
      }
      const dx = target.x - p.x;
      const dy = target.y - p.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 18) {
        target.slowTimer = Math.max(target.slowTimer, p.slowDuration);
        target.slowFactor = Math.min(target.slowFactor, p.slowFactor);
        this.spawnParticles(target.x, target.y, '#7dd3fc', 8, 65);
        if (this.isPointVisibleToPlayer(target.x, target.y)) {
          sound.playFrost();
        }
        this.projectiles.splice(i, 1);
      } else {
        p.x += (dx / dist) * p.speed * dt;
        p.y += (dy / dist) * p.speed * dt;
      }
    }
  }

  updateWards(dt) {
    for (let i = this.wards.length - 1; i >= 0; i--) {
      this.wards[i].life -= dt;
      if (this.wards[i].life <= 0) {
        this.wards.splice(i, 1);
      }
    }
  }

  updateVisualEffects(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= 0.92;
      pt.vy *= 0.92;
      pt.life -= dt;
      if (pt.life <= 0) this.particles.splice(i, 1);
    }

    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.y -= 28 * dt;
      ft.life -= dt;
      if (ft.life <= 0) this.floatingTexts.splice(i, 1);
    }

    for (let i = this.clickIndicators.length - 1; i >= 0; i--) {
      this.clickIndicators[i].life -= dt;
      if (this.clickIndicators[i].life <= 0) this.clickIndicators.splice(i, 1);
    }

    for (let i = this.slashWaves.length - 1; i >= 0; i--) {
      this.slashWaves[i].life -= dt;
      if (this.slashWaves[i].life <= 0) this.slashWaves.splice(i, 1);
    }

    for (let i = this.notifications.length - 1; i >= 0; i--) {
      this.notifications[i].life -= dt;
      if (this.notifications[i].life <= 0) this.notifications.splice(i, 1);
    }
  }

  // ================== 戰爭迷霧與視野偵測 ==================

  isRevealedToWolves(x, y) {
    for (const u of this.units) {
      if (u.faction === FACTION.WOLF && u.state === UNIT_STATE.ALIVE && u.hasTrueSight) {
        if (Math.hypot(u.x - x, u.y - y) <= u.effectiveVision) return true;
      }
    }
    for (const w of this.wards) {
      if (Math.hypot(w.x - x, w.y - y) <= w.visionRange) return true;
    }
    return false;
  }

  updateFogOfWar() {
    if (!this.config.fogOfWar) {
      this.fogGrid.fill(2);
      return;
    }

    // 先把先前可見 (2) 降為已探索迷霧 (1)
    for (let i = 0; i < this.fogGrid.length; i++) {
      if (this.fogGrid[i] === 2) this.fogGrid[i] = 1;
    }

    const playerFaction = this.config.playerFaction;
    const revealCircle = (wx, wy, radius) => {
      const rTiles = Math.ceil(radius / TILE_SIZE);
      const cc = Math.floor(wx / TILE_SIZE);
      const cr = Math.floor(wy / TILE_SIZE);
      const rSq = radius * radius;
      for (let r = Math.max(0, cr - rTiles); r <= Math.min(MAP_ROWS - 1, cr + rTiles); r++) {
        for (let c = Math.max(0, cc - rTiles); c <= Math.min(MAP_COLS - 1, cc + rTiles); c++) {
          const tx = (c + 0.5) * TILE_SIZE;
          const ty = (r + 0.5) * TILE_SIZE;
          const dx = tx - wx;
          const dy = ty - wy;
          if (dx * dx + dy * dy <= rSq) {
            this.fogGrid[r * MAP_COLS + c] = 2;
          }
        }
      }
    };

    // 己方所有單位提供視野（靈魂也可看到中央監獄）
    for (const u of this.units) {
      if (u.faction !== playerFaction) continue;
      if (u.state === UNIT_STATE.ALIVE) {
        revealCircle(u.x, u.y, u.effectiveVision);
      } else if (u.state === UNIT_STATE.SPIRIT) {
        revealCircle(u.x, u.y, 230);
      }
    }

    // 中央監獄始終微亮可見（方便雙方掌握救援戰況）
    revealCircle(this.map.prisonCenter.x, this.map.prisonCenter.y, 190);

    // 羊的建築提供局部視野
    if (playerFaction === FACTION.SHEEP) {
      for (const b of this.buildings) {
        revealCircle(b.x, b.y, 150);
      }
    } else {
      // 狼的崗哨守衛提供廣域視野
      for (const w of this.wards) {
        revealCircle(w.x, w.y, w.visionRange);
      }
    }
  }

  isPointVisibleToPlayer(wx, wy) {
    if (!this.config.fogOfWar) return true;
    const c = Math.floor(wx / TILE_SIZE);
    const r = Math.floor(wy / TILE_SIZE);
    if (!this.map.inBounds(c, r)) return false;
    return this.fogGrid[r * MAP_COLS + c] === 2;
  }

  updateCamera(dt, canvasWidth, canvasHeight) {
    if (this.camera.locked && this.player) {
      // 平滑跟隨玩家
      this.camera.x += (this.player.x - this.camera.x) * Math.min(1, dt * 10);
      this.camera.y += (this.player.y - this.camera.y) * Math.min(1, dt * 10);
    }

    // 限制鏡頭不超出地圖邊界（納入縮放係數）
    const zoom = this.camera.zoom || 1;
    const viewW = canvasWidth / zoom;
    const viewH = canvasHeight / zoom;
    const halfW = viewW / 2;
    const halfH = viewH / 2;
    this.camera.x = Math.max(halfW, Math.min(WORLD_WIDTH - halfW, this.camera.x));
    this.camera.y = Math.max(halfH, Math.min(WORLD_HEIGHT - halfH, this.camera.y));
    if (WORLD_WIDTH <= viewW) this.camera.x = WORLD_WIDTH / 2;
    if (WORLD_HEIGHT <= viewH) this.camera.y = WORLD_HEIGHT / 2;
  }

  checkWinCondition() {
    const aliveSheep = this.units.filter(
      (u) => u.faction === FACTION.SHEEP && u.state === UNIT_STATE.ALIVE
    ).length;

    if (aliveSheep === 0) {
      this.gameOver = true;
      this.winner = FACTION.WOLF;
      sound.playGameOver(this.config.playerFaction === FACTION.WOLF);
      return;
    }

    if (this.timeLeft <= 0) {
      this.gameOver = true;
      this.winner = FACTION.SHEEP;
      sound.playGameOver(this.config.playerFaction === FACTION.SHEEP);
    }
  }
}
