import {
  BUILDING_TYPES,
  DIFFICULTY_PARAMS,
  FACTION,
  MAP_COLS,
  MAP_ROWS,
  TILE_SIZE,
  UNIT_STATE,
  WOLF_SHOP_ITEMS,
} from './constants.js';
import { findPath } from './pathfinding.js';

/**
 * 更新所有非玩家單位的 AI 決策
 */
export function updateAI(game, dt) {
  const diff = DIFFICULTY_PARAMS[game.config.difficulty] || DIFFICULTY_PARAMS.normal;

  for (const u of game.units) {
    if (u.isPlayer || u.state !== UNIT_STATE.ALIVE) continue;

    u.aiTimer -= dt;
    if (u.aiTimer > 0) continue;

    // 依難度調整反應頻率
    u.aiTimer = (0.28 + Math.random() * 0.22) / diff.aiReaction;

    if (u.faction === FACTION.SHEEP) {
      updateSheepAI(game, u, diff);
    } else {
      updateWolfAI(game, u, diff);
    }
  }
}

/**
 * AI 小羊：懂得躲避野狼、往身後蓋農場卡位、趁隙衝中央監獄救隊友、適時蓋冰霜塔/金穀倉
 */
function updateSheepAI(game, sheep, diff) {
  // 找出最近且非隱形（或靠近到可察覺）的野狼
  let nearestWolf = null;
  let nearestWolfDist = Infinity;

  for (const other of game.units) {
    if (other.faction !== FACTION.WOLF || other.state !== UNIT_STATE.ALIVE) continue;
    const d = Math.hypot(other.x - sheep.x, other.y - sheep.y);
    // 若狼處於疾風步隱形且距離超過 90px，小羊不會察覺
    if (other.invisTimer > 0 && d > 90) continue;
    if (d < nearestWolfDist) {
      nearestWolfDist = d;
      nearestWolf = other;
    }
  }

  // 1. 危急逃生：狼非常近 -> 閃現逃命
  if (nearestWolf && nearestWolfDist < 85 && sheep.cooldowns.blink <= 0) {
    const awayAngle = Math.atan2(sheep.y - nearestWolf.y, sheep.x - nearestWolf.x);
    game.castSheepBlink(sheep, awayAngle);
  }

  // 2. 狼在追擊範圍內 -> 邊逃邊往身後蓋農場卡位！
  if (nearestWolf && nearestWolfDist < 280) {
    // 嘗試在羊與狼之間蓋房卡位
    if (
      nearestWolfDist > 55 &&
      nearestWolfDist < 175 &&
      sheep.cooldowns.build <= 0 &&
      Math.random() < diff.sheepAiSmartness
    ) {
      const toWolfX = (nearestWolf.x - sheep.x) / nearestWolfDist;
      const toWolfY = (nearestWolf.y - sheep.y) / nearestWolfDist;
      const buildWorldX = sheep.x + toWolfX * 42;
      const buildWorldY = sheep.y + toWolfY * 42;
      const tc = Math.floor(buildWorldX / TILE_SIZE - 0.5);
      const tr = Math.floor(buildWorldY / TILE_SIZE - 0.5);

      // 依經濟決定蓋普通農場、冰霜塔或石牆
      let typeKey = 'farm';
      if (sheep.gold >= BUILDING_TYPES.frost_tower.cost && Math.random() < 0.25) {
        typeKey = 'frost_tower';
      } else if (sheep.gold >= BUILDING_TYPES.stone_farm.cost && Math.random() < 0.35) {
        typeKey = 'stone_farm';
      }

      game.tryBuildFarm(sheep, typeKey, tc, tr, true);
    }

    // 選擇遠離野狼且靠近安全點的逃跑目標
    const baseAngle = Math.atan2(sheep.y - nearestWolf.y, sheep.x - nearestWolf.x);
    let bestTarget = null;
    let bestScore = -Infinity;

    for (let i = 0; i < 7; i++) {
      const ang = baseAngle + (i - 3) * 0.42;
      const tx = Math.max(TILE_SIZE * 3, Math.min((MAP_COLS - 3) * TILE_SIZE, sheep.x + Math.cos(ang) * 230));
      const ty = Math.max(TILE_SIZE * 3, Math.min((MAP_ROWS - 3) * TILE_SIZE, sheep.y + Math.sin(ang) * 230));
      const c = Math.floor(tx / TILE_SIZE);
      const r = Math.floor(ty / TILE_SIZE);
      if (game.map.isBlocked(c, r, false)) continue;

      const distFromWolf = Math.hypot(tx - nearestWolf.x, ty - nearestWolf.y);
      // 避免往死角貼牆擠
      const edgePenalty =
        Math.min(c, MAP_COLS - 1 - c, r, MAP_ROWS - 1 - r) < 4 ? -60 : 0;
      const score = distFromWolf + edgePenalty + Math.random() * 25;
      if (score > bestScore) {
        bestScore = score;
        bestTarget = { x: tx, y: ty };
      }
    }

    if (bestTarget) {
      sheep.path = findPath(game.map, sheep.x, sheep.y, bestTarget.x, bestTarget.y, {
        footprintSize: 1,
        maxNodes: 260,
      });
      sheep.moveTarget = bestTarget;
    }
    return;
  }

  // 3. 安全狀態：檢查中央監獄是否有隊友靈魂需要救援
  const spirits = game.units.filter(
    (u) => u.faction === FACTION.SHEEP && u.state === UNIT_STATE.SPIRIT
  );
  if (spirits.length > 0) {
    const pc = game.map.prisonCenter;
    // 檢查監獄附近是否有狼守屍
    let wolfNearPrison = false;
    for (const w of game.units) {
      if (w.faction === FACTION.WOLF && w.state === UNIT_STATE.ALIVE) {
        if (Math.hypot(w.x - pc.x, w.y - pc.y) < 190) {
          wolfNearPrison = true;
          break;
        }
      }
    }
    // 依羊的 ID 決定部分羊去救人，避免全部羊一起送頭
    if (!wolfNearPrison && (sheep.id % 3 === 0 || spirits.length >= 3)) {
      const targetSpirit = spirits[0];
      if (!sheep.path || sheep.path.length === 0 || sheep.aiState !== 'rescue') {
        sheep.aiState = 'rescue';
        sheep.path = findPath(game.map, sheep.x, sheep.y, targetSpirit.x, targetSpirit.y, {
          footprintSize: 1,
          maxNodes: 450,
        });
      }
      return;
    }
  }

  // 4. 安全且金幣足夠：建造黃金穀倉或冰霜農場發展經濟
  if (sheep.gold >= BUILDING_TYPES.gold_farm.cost && sheep.cooldowns.build <= 0 && Math.random() < 0.18) {
    const tc = Math.floor(sheep.x / TILE_SIZE) + (Math.random() < 0.5 ? 2 : -3);
    const tr = Math.floor(sheep.y / TILE_SIZE) + (Math.random() < 0.5 ? 2 : -3);
    const typeKey = sheep.gold >= 60 && Math.random() < 0.45 ? 'frost_tower' : 'gold_farm';
    game.tryBuildFarm(sheep, typeKey, tc, tr, true);
  }

  // 5. 閒置巡遊：移動到地圖安全角落或樹林縫隙附近
  if (!sheep.path || sheep.path.length === 0) {
    sheep.aiState = 'roam';
    const rx = (4 + Math.random() * (MAP_COLS - 8)) * TILE_SIZE;
    const ry = (4 + Math.random() * (MAP_ROWS - 8)) * TILE_SIZE;
    const c = Math.floor(rx / TILE_SIZE);
    const r = Math.floor(ry / TILE_SIZE);
    if (!game.map.isBlocked(c, r, false)) {
      sheep.path = findPath(game.map, sheep.x, sheep.y, rx, ry, {
        footprintSize: 1,
        maxNodes: 320,
      });
    }
  }
}

/**
 * AI 野狼：主動獵捕小羊、拆房賺錢、自動購買商店裝備、施放疾風步/分身/咆哮/狂暴
 */
function updateWolfAI(game, wolf, diff) {
  // 1. 本體狼自動買裝增強實力
  if (!wolf.isIllusion) {
    tryWolfAutoBuy(game, wolf);
  }

  // 2. 尋找可見的存活小羊
  let bestSheep = null;
  let bestDist = Infinity;
  for (const s of game.units) {
    if (s.faction !== FACTION.SHEEP || s.state !== UNIT_STATE.ALIVE) continue;
    const d = Math.hypot(s.x - wolf.x, s.y - wolf.y);
    if (s.invisTimer > 0 && !game.isRevealedToWolves(s.x, s.y)) continue;
    // 狼優先鎖定視野內或全圖範圍內最近的羊（高難度索敵距離更廣）
    const detectRange = wolf.effectiveVision * (1.2 + diff.aiReaction * 0.8);
    if (d < detectRange && d < bestDist) {
      bestDist = d;
      bestSheep = s;
    }
  }

  // 3. 若找到小羊 -> 追擊並善用技能
  if (bestSheep) {
    wolf.attackTargetId = bestSheep.id;

    // 施放技能
    if (!wolf.isIllusion) {
      if (bestDist > 130 && bestDist < 340 && wolf.cooldowns.windwalk <= 0 && Math.random() < 0.35) {
        game.castWolfWindWalk(wolf);
      } else if (bestDist < 165 && wolf.cooldowns.howl <= 0 && Math.random() < 0.45) {
        game.castWolfHowl(wolf);
      } else if (bestDist < 240 && wolf.cooldowns.mirror <= 0 && Math.random() < 0.25) {
        game.castWolfMirror(wolf);
      } else if (bestDist < 120 && wolf.cooldowns.frenzy <= 0 && Math.random() < 0.35) {
        game.castWolfFrenzy(wolf);
      }
    }

    // 檢查前方是否有農場擋路 -> 直接開咬拆房！
    const blockingBuilding = findBlockingBuilding(game, wolf, bestSheep.x, bestSheep.y);
    if (blockingBuilding) {
      const bd = Math.hypot(blockingBuilding.x - wolf.x, blockingBuilding.y - wolf.y);
      if (bd <= wolf.attackRange + 28) {
        wolf.attackTargetId = blockingBuilding.id;
        wolf.path = [];
        if (!wolf.isIllusion && wolf.cooldowns.frenzy <= 0) {
          game.castWolfFrenzy(wolf);
        }
        return;
      }
    }

    // 使用 2×2 雙尺寸 A* 尋路，允許評估拆房穿越（成本 5.5）
    wolf.path = findPath(game.map, wolf.x, wolf.y, bestSheep.x, bestSheep.y, {
      footprintSize: 2,
      buildingCost: 5.5,
      maxNodes: 380,
    });
    return;
  }

  // 4. 視野內沒羊 -> 拆附近的農場賺錢，或去巡邏高地/監獄
  let nearFarm = null;
  let nearFarmDist = 260;
  for (const b of game.buildings) {
    const d = Math.hypot(b.x - wolf.x, b.y - wolf.y);
    if (d < nearFarmDist) {
      nearFarmDist = d;
      nearFarm = b;
    }
  }
  if (nearFarm) {
    wolf.attackTargetId = nearFarm.id;
    wolf.path = findPath(game.map, wolf.x, wolf.y, nearFarm.x, nearFarm.y, {
      footprintSize: 2,
      buildingCost: 4,
      maxNodes: 260,
    });
    return;
  }

  // 5. 巡邏：如果有靈魂在監獄，其中一隻狼傾向在監獄外圍巡防，其餘往地圖四象限搜索
  if (!wolf.path || wolf.path.length === 0) {
    const spirits = game.units.filter(
      (u) => u.faction === FACTION.SHEEP && u.state === UNIT_STATE.SPIRIT
    );
    let tx, ty;
    if (spirits.length > 0 && wolf.id % 2 === 0 && Math.random() < 0.55) {
      const ang = Math.random() * Math.PI * 2;
      tx = game.map.prisonCenter.x + Math.cos(ang) * 160;
      ty = game.map.prisonCenter.y + Math.sin(ang) * 160;
    } else {
      // 往地圖上存活小羊的大致區域巡邏（帶隨機偏移避免作弊感）
      const aliveSheep = game.units.filter(
        (u) => u.faction === FACTION.SHEEP && u.state === UNIT_STATE.ALIVE
      );
      if (aliveSheep.length > 0 && Math.random() < 0.65) {
        const pick = aliveSheep[Math.floor(Math.random() * aliveSheep.length)];
        tx = Math.max(TILE_SIZE * 4, Math.min((MAP_COLS - 4) * TILE_SIZE, pick.x + (Math.random() - 0.5) * 420));
        ty = Math.max(TILE_SIZE * 4, Math.min((MAP_ROWS - 4) * TILE_SIZE, pick.y + (Math.random() - 0.5) * 420));
      } else {
        tx = (5 + Math.random() * (MAP_COLS - 10)) * TILE_SIZE;
        ty = (5 + Math.random() * (MAP_ROWS - 10)) * TILE_SIZE;
      }
    }
    wolf.path = findPath(game.map, wolf.x, wolf.y, tx, ty, {
      footprintSize: 2,
      buildingCost: 6,
      maxNodes: 360,
    });
  }
}

/**
 * 檢查狼前往目標方向上是否有緊鄰的建築擋路
 */
function findBlockingBuilding(game, wolf, targetX, targetY) {
  const ang = Math.atan2(targetY - wolf.y, targetX - wolf.x);
  const probeX = wolf.x + Math.cos(ang) * 44;
  const probeY = wolf.y + Math.sin(ang) * 44;
  let closest = null;
  let minDist = 66;
  for (const b of game.buildings) {
    const d = Math.hypot(b.x - probeX, b.y - probeY);
    if (d < minDist) {
      minDist = d;
      closest = b;
    }
  }
  return closest;
}

/**
 * AI 野狼自動購買裝備
 */
function tryWolfAutoBuy(game, wolf) {
  // 購買優先順序：鞋 1 -> 爪 1 -> 鞋 2 -> 爪 2 -> 寶石 -> 爪 3
  const order = ['boots', 'claws', 'boots', 'claws', 'gem', 'claws'];
  for (const itemId of order) {
    const item = WOLF_SHOP_ITEMS.find((i) => i.id === itemId);
    if (!item) continue;
    const curLv = wolf.items[itemId] || 0;
    if (curLv >= item.maxLevel) continue;
    if (wolf.gold >= item.cost) {
      game.buyWolfItem(wolf, itemId, true);
      return;
    }
  }
}
