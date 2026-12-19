import { MAP_COLS, MAP_ROWS, TERRAIN, TILE_SIZE } from './constants.js';

/**
 * 經典《狼羊滿天下》茂密森林基地版地圖生成器
 * 特色：
 * 1. 全圖鋪滿茂密可砍伐森林樹木，保護小羊初期逃跑與躲藏
 * 2. 森林深處分佈 12 處「隱藏基地空地」，由 1 格寬林間小徑相連（小羊可穿梭，2×2 野狼無法直接鑽入）
 * 3. 野狼可砍伐樹木或施放「裂木狂斬」大範圍清樹開路，強攻小羊森林基地
 * 4. 正中央監獄（四向入口 + 發光祭壇）與四角高地基地
 */
export class GameMap {
  constructor() {
    this.cols = MAP_COLS;
    this.rows = MAP_ROWS;
    this.tiles = new Uint8Array(this.cols * this.rows);
    this.treeHp = new Uint16Array(this.cols * this.rows);
    this.buildingGrid = new Int32Array(this.cols * this.rows); // 存放建築 ID，0 表示無建築
    this.dirtyTiles = []; // 樹木被砍倒後通知渲染器局部重繪
    this.decor = [];
    this.prisonCenter = {
      x: (this.cols / 2) * TILE_SIZE,
      y: (this.rows / 2) * TILE_SIZE,
    };
    this.sheepSpawns = [];
    this.wolfSpawns = [];
    this.generate();
  }

  idx(c, r) {
    return r * this.cols + c;
  }

  inBounds(c, r) {
    return c >= 0 && r >= 0 && c < this.cols && r < this.rows;
  }

  isBorderTile(c, r) {
    return c <= 1 || r <= 1 || c >= this.cols - 2 || r >= this.rows - 2;
  }

  getTile(c, r) {
    if (!this.inBounds(c, r)) return TERRAIN.TREE;
    return this.tiles[this.idx(c, r)];
  }

  setTile(c, r, type) {
    if (!this.inBounds(c, r)) return;
    const i = this.idx(c, r);
    this.tiles[i] = type;
    this.treeHp[i] = type === TERRAIN.TREE ? (this.isBorderTile(c, r) ? 65535 : 80) : 0;
  }

  fillRect(c1, r1, w, h, type) {
    for (let r = r1; r < r1 + h; r++) {
      for (let c = c1; c < c1 + w; c++) {
        this.setTile(c, r, type);
      }
    }
  }

  /**
   * 挖掘 1 格寬林間小徑（小羊專屬逃生與連通通道）
   */
  carvePath(c1, r1, c2, r2, type = TERRAIN.GRASS) {
    let c = c1;
    let r = r1;
    while (c !== c2) {
      if (!this.isBorderTile(c, r) && this.getTile(c, r) === TERRAIN.TREE) {
        this.setTile(c, r, type);
      }
      c += c < c2 ? 1 : -1;
    }
    while (r !== r2) {
      if (!this.isBorderTile(c, r) && this.getTile(c, r) === TERRAIN.TREE) {
        this.setTile(c, r, type);
      }
      r += r < r2 ? 1 : -1;
    }
    if (!this.isBorderTile(c2, r2) && this.getTile(c2, r2) === TERRAIN.TREE) {
      this.setTile(c2, r2, type);
    }
  }

  /**
   * 判斷是否為「可砍伐」的森林樹木（外圍 2 格邊界樹不可砍）
   */
  isDestructibleTree(c, r) {
    if (!this.inBounds(c, r) || this.isBorderTile(c, r)) return false;
    return this.getTile(c, r) === TERRAIN.TREE;
  }

  /**
   * 對指定格樹木造成傷害，若砍倒則轉為草地並回傳 true
   */
  damageTree(c, r, dmg) {
    if (!this.isDestructibleTree(c, r)) return false;
    const i = this.idx(c, r);
    if (this.treeHp[i] <= dmg) {
      this.clearTree(c, r);
      return true;
    }
    this.treeHp[i] -= dmg;
    return false;
  }

  /**
   * 直接清空指定格樹木（給野狼清樹技能使用）
   */
  clearTree(c, r) {
    if (!this.isDestructibleTree(c, r)) return false;
    const i = this.idx(c, r);
    this.tiles[i] = TERRAIN.GRASS;
    this.treeHp[i] = 0;
    this.dirtyTiles.push({ c, r });
    return true;
  }

  generate() {
    // 1. 全圖先鋪滿茂密森林樹木！
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        this.setTile(c, r, TERRAIN.TREE);
      }
    }

    this.buildingGrid.fill(0);
    this.dirtyTiles = [];
    this.decor = [];

    const C = this.cols;
    const R = this.rows;
    const mid = Math.floor(C / 2); // 30

    // 2. 十字主幹道（寬 2 格，野狼可沿主道快速巡防，但進入森林深處需砍樹或清樹）
    this.fillRect(mid - 1, 6, 2, R - 12, TERRAIN.DIRT);
    this.fillRect(6, mid - 1, C - 12, 2, TERRAIN.DIRT);

    // 中環 1 格寬林間小羊環道（小羊可繞整張圖，野狼進不去！）
    this.carvePath(15, 15, C - 16, 15, TERRAIN.GRASS);
    this.carvePath(C - 16, 15, C - 16, R - 16, TERRAIN.GRASS);
    this.carvePath(C - 16, R - 16, 15, R - 16, TERRAIN.GRASS);
    this.carvePath(15, R - 16, 15, 15, TERRAIN.GRASS);

    // 外環 1 格寬逃生小道
    this.carvePath(4, 4, C - 5, 4, TERRAIN.GRASS);
    this.carvePath(C - 5, 4, C - 5, R - 5, TERRAIN.GRASS);
    this.carvePath(C - 5, R - 5, 4, R - 5, TERRAIN.GRASS);
    this.carvePath(4, R - 5, 4, 4, TERRAIN.GRASS);

    // 3. 四角高地大型基地（每座高地內有 7×7 空地可供小羊蓋黃金穀倉與冰霜防線）
    const cornerBases = [
      { sx: 5, sy: 5, gateC: 11, gateR: 8 },           // 左上
      { sx: C - 12, sy: 5, gateC: C - 12, gateR: 8 },  // 右上
      { sx: 5, sy: R - 12, gateC: 11, gateR: R - 9 },  // 左下
      { sx: C - 12, sy: R - 12, gateC: C - 12, gateR: R - 9 }, // 右下
    ];

    for (const b of cornerBases) {
      this.fillRect(b.sx, b.sy, 7, 7, TERRAIN.HIGH_GRASS);
      // 連通至外環與中環的 1 格林間密道
      this.carvePath(b.sx + 3, b.sy + 3, b.sx < mid ? 15 : C - 16, b.sy < mid ? 15 : R - 16, TERRAIN.GRASS);
      this.carvePath(b.sx + 3, b.sy + 3, b.sx < mid ? 4 : C - 5, b.sy + 3, TERRAIN.GRASS);
    }

    // 4. 森林深處 8 處中型「隱藏基地空地」（每塊 6×6，適合小羊建立森林秘密基地！）
    const forestPockets = [
      { c: 17, r: 6, w: 7, h: 6 },      // 北西林地
      { c: C - 24, r: 6, w: 7, h: 6 },  // 北東林地
      { c: 17, r: R - 12, w: 7, h: 6 }, // 南西林地
      { c: C - 24, r: R - 12, w: 7, h: 6 }, // 南東林地
      { c: 6, r: 18, w: 6, h: 7 },      // 西北林地
      { c: C - 12, r: 18, w: 6, h: 7 }, // 東北林地
      { c: 6, r: R - 25, w: 6, h: 7 },  // 西南林地
      { c: C - 12, r: R - 25, w: 6, h: 7 }, // 東南林地
    ];

    for (const p of forestPockets) {
      this.fillRect(p.c, p.r, p.w, p.h, TERRAIN.GRASS);
      // 每處秘密基地開 2 條 1 格小徑連通主幹道與環道（方便羊封口建基地）
      const cx = p.c + Math.floor(p.w / 2);
      const cy = p.r + Math.floor(p.h / 2);
      this.carvePath(cx, cy, cx < mid ? 15 : C - 16, cy < mid ? 15 : R - 16, TERRAIN.GRASS);
      if (Math.abs(cx - mid) < Math.abs(cy - mid)) {
        this.carvePath(cx, cy, mid, cy, TERRAIN.GRASS);
      } else {
        this.carvePath(cx, cy, cx, mid, TERRAIN.GRASS);
      }
    }

    // 5. 額外隨機點綴小型林中林隙（讓森林更有層次、小羊逃跑路線多變）
    let seed = 2026;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < 16; i++) {
      const rc = 6 + Math.floor(rand() * (C - 12));
      const rr = 6 + Math.floor(rand() * (R - 12));
      if (Math.hypot(rc - mid, rr - mid) < 11) continue;
      this.fillRect(rc, rr, 3, 3, TERRAIN.GRASS);
      // 往附近開一條 1 格通道
      const dirC = rc < mid ? rc + 4 : rc - 4;
      this.carvePath(rc + 1, rr + 1, Math.max(4, Math.min(C - 5, dirC)), rr + 1, TERRAIN.GRASS);
    }

    // 6. 中央監獄與外圍空曠廣場（讓野狼開局出籠與守屍有空間）
    const pStart = mid - 5; // 25
    const pSize = 10;       // 25..34
    // 監獄外圍草地緩衝區
    this.fillRect(pStart - 4, pStart - 4, pSize + 8, pSize + 8, TERRAIN.GRASS);
    // 外圍石板廣場
    this.fillRect(pStart - 2, pStart - 2, pSize + 4, pSize + 4, TERRAIN.STONE);
    // 監獄圍牆
    this.fillRect(pStart, pStart, pSize, pSize, TERRAIN.PRISON_WALL);
    // 監獄內部救援地帶
    this.fillRect(pStart + 1, pStart + 1, pSize - 2, pSize - 2, TERRAIN.PRISON_ZONE);

    // 四方向監獄大門（寬 2 格）
    this.fillRect(mid - 1, pStart, 2, 1, TERRAIN.STONE);
    this.fillRect(mid - 1, pStart + pSize - 1, 2, 1, TERRAIN.STONE);
    this.fillRect(pStart, mid - 1, 1, 2, TERRAIN.STONE);
    this.fillRect(pStart + pSize - 1, mid - 1, 1, 2, TERRAIN.STONE);

    // 監獄四角火把裝飾
    this.decor.push(
      { type: 'torch', x: (pStart + 0.5) * TILE_SIZE, y: (pStart + 0.5) * TILE_SIZE },
      { type: 'torch', x: (pStart + pSize - 0.5) * TILE_SIZE, y: (pStart + 0.5) * TILE_SIZE },
      { type: 'torch', x: (pStart + 0.5) * TILE_SIZE, y: (pStart + pSize - 0.5) * TILE_SIZE },
      { type: 'torch', x: (pStart + pSize - 0.5) * TILE_SIZE, y: (pStart + pSize - 0.5) * TILE_SIZE },
    );

    // 7. 花草細節裝飾
    for (let r = 2; r < R - 2; r++) {
      for (let c = 2; c < C - 2; c++) {
        const t = this.getTile(c, r);
        if ((t === TERRAIN.GRASS || t === TERRAIN.HIGH_GRASS) && rand() < 0.16) {
          this.decor.push({
            type: rand() < 0.38 ? 'flower' : 'tuft',
            x: (c + 0.2 + rand() * 0.6) * TILE_SIZE,
            y: (r + 0.2 + rand() * 0.6) * TILE_SIZE,
            color: rand() < 0.5 ? '#f4d35e' : (rand() < 0.5 ? '#f78fb3' : '#ffffff'),
            scale: 0.7 + rand() * 0.6,
          });
        }
      }
    }

    // 8. 小羊出生點（直接位於各大森林基地空地內，開局安全且方便立刻建基地！）
    this.sheepSpawns = [
      { c: 8, r: 8 },
      { c: C - 9, r: 8 },
      { c: 8, r: R - 9 },
      { c: C - 9, r: R - 9 },
      { c: 20, r: 9 },
      { c: C - 21, r: 9 },
      { c: 20, r: R - 9 },
      { c: C - 21, r: R - 9 },
      { c: 9, r: 21 },
      { c: C - 9, r: 21 },
      { c: 9, r: R - 22 },
      { c: C - 9, r: R - 22 },
    ].map((p) => ({ x: (p.c + 0.5) * TILE_SIZE, y: (p.r + 0.5) * TILE_SIZE }));

    // 9. 野狼出生點（中央監獄外圍廣場）
    this.wolfSpawns = [
      { c: mid - 6, r: mid - 6 },
      { c: mid + 5, r: mid - 6 },
      { c: mid - 6, r: mid + 5 },
      { c: mid + 5, r: mid + 5 },
      { c: mid, r: mid - 7 },
    ].map((p) => ({ x: (p.c + 0.5) * TILE_SIZE, y: (p.r + 0.5) * TILE_SIZE }));
  }

  isSolidTerrain(c, r) {
    const t = this.getTile(c, r);
    return (
      t === TERRAIN.TREE ||
      t === TERRAIN.WATER ||
      t === TERRAIN.CLIFF ||
      t === TERRAIN.PRISON_WALL
    );
  }

  isBlocked(c, r, ignoreBuildings = false) {
    if (!this.inBounds(c, r)) return true;
    if (this.isSolidTerrain(c, r)) return true;
    if (!ignoreBuildings && this.buildingGrid[this.idx(c, r)] !== 0) return true;
    return false;
  }

  canBuildAt(tileC, tileR, size = 2, units = []) {
    for (let dr = 0; dr < size; dr++) {
      for (let dc = 0; dc < size; dc++) {
        const c = tileC + dc;
        const r = tileR + dr;
        if (!this.inBounds(c, r)) return false;
        const t = this.getTile(c, r);
        if (
          t !== TERRAIN.GRASS &&
          t !== TERRAIN.DIRT &&
          t !== TERRAIN.HIGH_GRASS
        ) {
          return false;
        }
        if (this.buildingGrid[this.idx(c, r)] !== 0) return false;
      }
    }

    const bx1 = tileC * TILE_SIZE;
    const by1 = tileR * TILE_SIZE;
    const bx2 = (tileC + size) * TILE_SIZE;
    const by2 = (tileR + size) * TILE_SIZE;

    for (const u of units) {
      if (u.state !== 'alive') continue;
      const margin = u.isPlayer || u.faction === 'sheep' ? 4 : 1;
      const closestX = Math.max(bx1, Math.min(u.x, bx2));
      const closestY = Math.max(by1, Math.min(u.y, by2));
      const dx = u.x - closestX;
      const dy = u.y - closestY;
      const r = Math.max(4, u.radius - margin);
      if (dx * dx + dy * dy < r * r) {
        return false;
      }
    }
    return true;
  }

  placeBuilding(building) {
    for (let dr = 0; dr < building.size; dr++) {
      for (let dc = 0; dc < building.size; dc++) {
        const c = building.tileC + dc;
        const r = building.tileR + dr;
        if (this.inBounds(c, r)) {
          this.buildingGrid[this.idx(c, r)] = building.id;
        }
      }
    }
  }

  removeBuilding(building) {
    for (let dr = 0; dr < building.size; dr++) {
      for (let dc = 0; dc < building.size; dc++) {
        const c = building.tileC + dc;
        const r = building.tileR + dr;
        if (this.inBounds(c, r) && this.buildingGrid[this.idx(c, r)] === building.id) {
          this.buildingGrid[this.idx(c, r)] = 0;
        }
      }
    }
  }

  isInPrison(x, y) {
    const c = Math.floor(x / TILE_SIZE);
    const r = Math.floor(y / TILE_SIZE);
    return this.getTile(c, r) === TERRAIN.PRISON_ZONE;
  }

  resolveCircleCollision(x, y, radius, ignoreBuildings = false) {
    let nx = x;
    let ny = y;

    const minC = Math.floor((nx - radius - 2) / TILE_SIZE);
    const maxC = Math.floor((nx + radius + 2) / TILE_SIZE);
    const minR = Math.floor((ny - radius - 2) / TILE_SIZE);
    const maxR = Math.floor((ny + radius + 2) / TILE_SIZE);

    for (let iter = 0; iter < 2; iter++) {
      for (let r = minR; r <= maxR; r++) {
        for (let c = minC; c <= maxC; c++) {
          if (!this.isBlocked(c, r, ignoreBuildings)) continue;
          const rx1 = c * TILE_SIZE;
          const ry1 = r * TILE_SIZE;
          const rx2 = rx1 + TILE_SIZE;
          const ry2 = ry1 + TILE_SIZE;

          const closestX = Math.max(rx1, Math.min(nx, rx2));
          const closestY = Math.max(ry1, Math.min(ny, ry2));
          const dx = nx - closestX;
          const dy = ny - closestY;
          const distSq = dx * dx + dy * dy;

          if (distSq < radius * radius) {
            const dist = Math.sqrt(distSq);
            if (dist > 0.0001) {
              const overlap = radius - dist;
              nx += (dx / dist) * overlap;
              ny += (dy / dist) * overlap;
            } else {
              const left = nx - rx1;
              const right = rx2 - nx;
              const top = ny - ry1;
              const bottom = ry2 - ny;
              const m = Math.min(left, right, top, bottom);
              if (m === left) nx = rx1 - radius;
              else if (m === right) nx = rx2 + radius;
              else if (m === top) ny = ry1 - radius;
              else ny = ry2 + radius;
            }
          }
        }
      }
    }

    return { x: nx, y: ny };
  }
}
