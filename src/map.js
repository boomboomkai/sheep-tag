import { MAP_COLS, MAP_ROWS, TERRAIN, TILE_SIZE } from './constants.js';

/**
 * 經典《狼羊滿天下》地圖生成器
 * 特色：
 * 1. 正中央監獄（四向入口 + 發光祭壇）
 * 2. 四角高地台階與斜坡（地形高低差卡位）
 * 3. 多處精準 1 格寬樹林縫隙（1×1 小羊可鑽過，2×2 野狼無法通過）
 * 4. 裝飾性溪流與木橋、道路網
 */
export class GameMap {
  constructor() {
    this.cols = MAP_COLS;
    this.rows = MAP_ROWS;
    this.tiles = new Uint8Array(this.cols * this.rows);
    this.buildingGrid = new Int32Array(this.cols * this.rows); // 存放建築 ID，0 表示無建築
    this.decor = []; // 草叢、小花、石子、火把等靜態裝飾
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

  getTile(c, r) {
    if (!this.inBounds(c, r)) return TERRAIN.TREE;
    return this.tiles[this.idx(c, r)];
  }

  setTile(c, r, type) {
    if (!this.inBounds(c, r)) return;
    this.tiles[this.idx(c, r)] = type;
  }

  fillRect(c1, r1, w, h, type) {
    for (let r = r1; r < r1 + h; r++) {
      for (let c = c1; c < c1 + w; c++) {
        this.setTile(c, r, type);
      }
    }
  }

  generate() {
    this.tiles.fill(TERRAIN.GRASS);
    this.buildingGrid.fill(0);
    this.decor = [];

    const C = this.cols;
    const R = this.rows;
    const mid = Math.floor(C / 2); // 30

    // 1. 地圖外圍密林邊界（2 格厚）
    for (let r = 0; r < R; r++) {
      for (let c = 0; c < C; c++) {
        if (c <= 1 || r <= 1 || c >= C - 2 || r >= R - 2) {
          this.setTile(c, r, TERRAIN.TREE);
        }
      }
    }

    // 2. 十字主幹道（泥土路，引導視覺與初期動線）
    this.fillRect(mid - 2, 4, 4, R - 8, TERRAIN.DIRT);
    this.fillRect(4, mid - 2, C - 8, 4, TERRAIN.DIRT);

    // 外環道路
    this.fillRect(10, 10, C - 20, 2, TERRAIN.DIRT);
    this.fillRect(10, R - 12, C - 20, 2, TERRAIN.DIRT);
    this.fillRect(10, 10, 2, R - 20, TERRAIN.DIRT);
    this.fillRect(C - 12, 10, 2, R - 20, TERRAIN.DIRT);

    // 3. 四象限高地台階（地形高低差 + 雙入口斜坡 + 1 格逃生樹縫）
    const quadrants = [
      { sx: 4, sy: 4, dx: 1, dy: 1 },           // 左上
      { sx: C - 15, sy: 4, dx: -1, dy: 1 },     // 右上
      { sx: 4, sy: R - 15, dx: 1, dy: -1 },     // 左下
      { sx: C - 15, sy: R - 15, dx: -1, dy: -1 }, // 右下
    ];

    for (const q of quadrants) {
      // 高地外圍懸崖
      this.fillRect(q.sx, q.sy, 11, 11, TERRAIN.CLIFF);
      // 高地內部草坪（可供小羊築巢蓋房）
      this.fillRect(q.sx + 1, q.sy + 1, 9, 9, TERRAIN.HIGH_GRASS);

      // 開設 2 格寬斜坡（面對地圖中心方向，狼也能上來但容易被卡點）
      if (q.dx > 0) {
        this.fillRect(q.sx + 10, q.sy + 4, 1, 2, TERRAIN.DIRT);
      } else {
        this.fillRect(q.sx, q.sy + 4, 1, 2, TERRAIN.DIRT);
      }
      if (q.dy > 0) {
        this.fillRect(q.sx + 4, q.sy + 10, 2, 1, TERRAIN.DIRT);
      } else {
        this.fillRect(q.sx + 4, q.sy, 2, 1, TERRAIN.DIRT);
      }

      // 高地角落額外留 1 格密道（只有小羊鑽得過！）
      const secretX = q.dx > 0 ? q.sx + 1 : q.sx + 9;
      const secretY = q.dy > 0 ? q.sy + 10 : q.sy;
      this.setTile(secretX, secretY, TERRAIN.GRASS);
    }

    // 4. 經典 1 格樹林縫隙迷宮區（四象限中段，羊的天堂、狼的惡夢）
    this.buildTreeGrove(16, 15, false);
    this.buildTreeGrove(36, 15, true);
    this.buildTreeGrove(16, 37, false);
    this.buildTreeGrove(36, 37, true);

    // 5. 東西向與南北向溪流 + 木橋 + 1 格涉水樹陣
    // 北側溪流
    this.fillRect(21, 5, 18, 2, TERRAIN.WATER);
    this.fillRect(mid - 1, 5, 2, 2, TERRAIN.BRIDGE);
    this.fillRect(23, 5, 1, 2, TERRAIN.BRIDGE); // 1 格窄獨木橋（羊專用！）
    this.fillRect(36, 5, 1, 2, TERRAIN.BRIDGE); // 1 格窄獨木橋（羊專用！）

    // 南側溪流
    this.fillRect(21, R - 7, 18, 2, TERRAIN.WATER);
    this.fillRect(mid - 1, R - 7, 2, 2, TERRAIN.BRIDGE);
    this.fillRect(23, R - 7, 1, 2, TERRAIN.BRIDGE);
    this.fillRect(36, R - 7, 1, 2, TERRAIN.BRIDGE);

    // 西側與東側樹牆（每隔幾格留 1 格寬樹縫）
    for (let r = 18; r <= 41; r++) {
      if (r === 21 || r === 29 || r === 30 || r === 38) continue; // 21, 38 為 1 格縫，29-30 為主道
      this.setTile(6, r, TERRAIN.TREE);
      this.setTile(C - 7, r, TERRAIN.TREE);
    }

    // 6. 中央監獄（Central Prison：tiles 25..34, 25..34）
    const pStart = mid - 5; // 25
    const pSize = 10;       // 25..34
    // 外圍石板廣場
    this.fillRect(pStart - 2, pStart - 2, pSize + 4, pSize + 4, TERRAIN.STONE);
    // 監獄圍牆
    this.fillRect(pStart, pStart, pSize, pSize, TERRAIN.PRISON_WALL);
    // 監獄內部救援地帶
    this.fillRect(pStart + 1, pStart + 1, pSize - 2, pSize - 2, TERRAIN.PRISON_ZONE);

    // 四方向監獄大門（寬 2 格，羊衝進去碰靈魂即可救人）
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

    // 7. 裝飾細節（小花、草簇、鵝卵石）
    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let r = 2; r < R - 2; r++) {
      for (let c = 2; c < C - 2; c++) {
        const t = this.getTile(c, r);
        if ((t === TERRAIN.GRASS || t === TERRAIN.HIGH_GRASS) && rand() < 0.14) {
          this.decor.push({
            type: rand() < 0.35 ? 'flower' : 'tuft',
            x: (c + 0.2 + rand() * 0.6) * TILE_SIZE,
            y: (r + 0.2 + rand() * 0.6) * TILE_SIZE,
            color: rand() < 0.5 ? '#f4d35e' : (rand() < 0.5 ? '#f78fb3' : '#ffffff'),
            scale: 0.7 + rand() * 0.6,
          });
        }
      }
    }

    // 8. 設定羊群出生點（分佈於四象限外圍安全處）
    this.sheepSpawns = [
      { c: 8, r: 8 },
      { c: C - 9, r: 8 },
      { c: 8, r: R - 9 },
      { c: C - 9, r: R - 9 },
      { c: 14, r: 8 },
      { c: C - 15, r: 8 },
      { c: 14, r: R - 9 },
      { c: C - 15, r: R - 9 },
      { c: 8, r: mid },
      { c: C - 9, r: mid },
      { c: mid, r: 10 },
      { c: mid, r: R - 11 },
    ].map((p) => ({ x: (p.c + 0.5) * TILE_SIZE, y: (p.r + 0.5) * TILE_SIZE }));

    // 9. 設定野狼出生點（中央監獄外圍廣場）
    this.wolfSpawns = [
      { c: mid - 6, r: mid - 6 },
      { c: mid + 5, r: mid - 6 },
      { c: mid - 6, r: mid + 5 },
      { c: mid + 5, r: mid + 5 },
      { c: mid, r: mid - 7 },
    ].map((p) => ({ x: (p.c + 0.5) * TILE_SIZE, y: (p.r + 0.5) * TILE_SIZE }));
  }

  /**
   * 建造帶有「精準 1 格縫隙」的樹林區
   * 小羊可利用這些 1 格通道輕鬆甩開 2×2 的野狼
   */
  buildTreeGrove(startC, startR, mirrorX) {
    const pattern = [
      'TT.TTT.T',
      'T......T',
      'T.TT.T.T',
      '..T....T',
      'T.T.TT..',
      'T......T',
      'T.TTT.TT',
    ];
    for (let r = 0; r < pattern.length; r++) {
      const rowStr = pattern[r];
      for (let c = 0; c < rowStr.length; c++) {
        const ch = rowStr[mirrorX ? rowStr.length - 1 - c : c];
        if (ch === 'T') {
          this.setTile(startC + c, startR + r, TERRAIN.TREE);
        }
      }
    }
  }

  /**
   * 判斷單一格子是否為地形障礙
   */
  isSolidTerrain(c, r) {
    const t = this.getTile(c, r);
    return (
      t === TERRAIN.TREE ||
      t === TERRAIN.WATER ||
      t === TERRAIN.CLIFF ||
      t === TERRAIN.PRISON_WALL
    );
  }

  /**
   * 判斷該格是否被地形或建築阻擋
   */
  isBlocked(c, r, ignoreBuildings = false) {
    if (!this.inBounds(c, r)) return true;
    if (this.isSolidTerrain(c, r)) return true;
    if (!ignoreBuildings && this.buildingGrid[this.idx(c, r)] !== 0) return true;
    return false;
  }

  /**
   * 檢查 2x2 格建築是否可建造於 (tileC, tileR)
   */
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

    // 檢查是否與場上存活單位重疊（經典 Sheep Tag 允許貼身卡位，但不能直接壓在狼或羊身上）
    const bx1 = tileC * TILE_SIZE;
    const by1 = tileR * TILE_SIZE;
    const bx2 = (tileC + size) * TILE_SIZE;
    const by2 = (tileR + size) * TILE_SIZE;

    for (const u of units) {
      if (u.state !== 'alive') continue;
      // 檢查圓與矩形交集（稍微寬容 2px 讓羊貼身卡位更有手感）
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

  /**
   * 在網格上註冊建築佔地
   */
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

  /**
   * 從網格上移除建築佔地
   */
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

  /**
   * 判斷某座標是否在中央監獄內部
   */
  isInPrison(x, y) {
    const c = Math.floor(x / TILE_SIZE);
    const r = Math.floor(y / TILE_SIZE);
    return this.getTile(c, r) === TERRAIN.PRISON_ZONE;
  }

  /**
   * 取得圓形實體與網格碰撞後的安全位置（核心 1格 vs 2格 物理引擎）
   * 小羊 radius ~ 11px -> 可輕鬆穿過 32px 的 1 格樹縫
   * 野狼 radius ~ 21px -> 寬度 42px > 32px，會被 1 格樹縫卡住！
   */
  resolveCircleCollision(x, y, radius, ignoreBuildings = false) {
    let nx = x;
    let ny = y;

    const minC = Math.floor((nx - radius - 2) / TILE_SIZE);
    const maxC = Math.floor((nx + radius + 2) / TILE_SIZE);
    const minR = Math.floor((ny - radius - 2) / TILE_SIZE);
    const maxR = Math.floor((ny + radius + 2) / TILE_SIZE);

    // 多次迭代推開，避免卡在直角縫隙抖動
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
              // 圓心就在方塊內，往最近邊界推出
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
