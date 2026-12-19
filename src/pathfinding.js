import { MAP_COLS, MAP_ROWS, TILE_SIZE } from './constants.js';

/**
 * 輕量級二元堆積（MinHeap），確保 A* 尋路於 60fps 下零卡頓
 */
class MinHeap {
  constructor() {
    this.items = [];
  }
  push(node) {
    this.items.push(node);
    this._bubbleUp(this.items.length - 1);
  }
  pop() {
    if (this.items.length === 0) return null;
    const top = this.items[0];
    const last = this.items.pop();
    if (this.items.length > 0) {
      this.items[0] = last;
      this._sinkDown(0);
    }
    return top;
  }
  get length() {
    return this.items.length;
  }
  _bubbleUp(i) {
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.items[i].f >= this.items[p].f) break;
      [this.items[i], this.items[p]] = [this.items[p], this.items[i]];
      i = p;
    }
  }
  _sinkDown(i) {
    const n = this.items.length;
    while (true) {
      let smallest = i;
      const l = i * 2 + 1;
      const r = i * 2 + 2;
      if (l < n && this.items[l].f < this.items[smallest].f) smallest = l;
      if (r < n && this.items[r].f < this.items[smallest].f) smallest = r;
      if (smallest === i) break;
      [this.items[i], this.items[smallest]] = [this.items[smallest], this.items[i]];
      i = smallest;
    }
  }
}

const DIRS = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, 1.414],
  [1, -1, 1.414],
  [-1, 1, 1.414],
  [-1, -1, 1.414],
];

/**
 * 雙尺寸 A* 尋路系統
 * - footprintSize = 1（小羊）：可穿過 1 格寬樹林縫隙
 * - footprintSize = 2（野狼）：需 2×2 無障礙空間才可通過
 * - buildingCost > 0：允許野狼將「拆房穿越」納入路徑權衡
 */
export function findPath(
  map,
  startX,
  startY,
  goalX,
  goalY,
  { footprintSize = 1, buildingCost = 0, treeCost = 0, maxNodes = 480 } = {}
) {
  const sc = Math.max(0, Math.min(MAP_COLS - footprintSize, Math.floor(startX / TILE_SIZE - (footprintSize - 1) * 0.5)));
  const sr = Math.max(0, Math.min(MAP_ROWS - footprintSize, Math.floor(startY / TILE_SIZE - (footprintSize - 1) * 0.5)));
  const gc = Math.max(0, Math.min(MAP_COLS - footprintSize, Math.floor(goalX / TILE_SIZE - (footprintSize - 1) * 0.5)));
  const gr = Math.max(0, Math.min(MAP_ROWS - footprintSize, Math.floor(goalY / TILE_SIZE - (footprintSize - 1) * 0.5)));

  if (sc === gc && sr === gr) {
    return [{ x: goalX, y: goalY }];
  }

  const tileStepCost = (c, r) => {
    if (c < 0 || r < 0 || c + footprintSize > MAP_COLS || r + footprintSize > MAP_ROWS) {
      return Infinity;
    }
    let hasBuilding = false;
    let hasTree = false;
    for (let dr = 0; dr < footprintSize; dr++) {
      for (let dc = 0; dc < footprintSize; dc++) {
        const tc = c + dc;
        const tr = r + dr;
        if (map.isSolidTerrain(tc, tr)) {
          if (treeCost > 0 && map.isDestructibleTree(tc, tr)) {
            hasTree = true;
          } else {
            return Infinity;
          }
        }
        if (map.buildingGrid[map.idx(tc, tr)] !== 0) {
          hasBuilding = true;
        }
      }
    }
    if (hasBuilding) {
      return buildingCost > 0 ? buildingCost : Infinity;
    }
    if (hasTree) {
      return treeCost;
    }
    return 1;
  };

  const total = MAP_COLS * MAP_ROWS;
  const gScore = new Float32Array(total).fill(Infinity);
  const cameFrom = new Int32Array(total).fill(-1);
  const closed = new Uint8Array(total);

  const startIdx = sr * MAP_COLS + sc;
  const goalIdx = gr * MAP_COLS + gc;
  gScore[startIdx] = 0;

  const open = new MinHeap();
  const h = (c, r) => Math.hypot(gc - c, gr - r);
  open.push({ c: sc, r: sr, idx: startIdx, f: h(sc, sr) });

  let bestIdx = startIdx;
  let bestH = h(sc, sr);
  let expanded = 0;

  while (open.length > 0 && expanded < maxNodes) {
    const cur = open.pop();
    if (closed[cur.idx]) continue;
    closed[cur.idx] = 1;
    expanded++;

    const curH = h(cur.c, cur.r);
    if (curH < bestH) {
      bestH = curH;
      bestIdx = cur.idx;
    }

    if (cur.idx === goalIdx) {
      bestIdx = goalIdx;
      break;
    }

    const curG = gScore[cur.idx];

    for (const [dc, dr, dist] of DIRS) {
      const nc = cur.c + dc;
      const nr = cur.r + dr;
      if (nc < 0 || nr < 0 || nc + footprintSize > MAP_COLS || nr + footprintSize > MAP_ROWS) continue;

      const nIdx = nr * MAP_COLS + nc;
      if (closed[nIdx]) continue;

      const stepCost = tileStepCost(nc, nr);
      if (stepCost === Infinity) continue;

      // 防止斜向切角穿過對角牆
      if (dc !== 0 && dr !== 0) {
        if (tileStepCost(cur.c + dc, cur.r) === Infinity || tileStepCost(cur.c, cur.r + dr) === Infinity) {
          continue;
        }
      }

      const tentativeG = curG + dist * stepCost;
      if (tentativeG < gScore[nIdx]) {
        gScore[nIdx] = tentativeG;
        cameFrom[nIdx] = cur.idx;
        open.push({ c: nc, r: nr, idx: nIdx, f: tentativeG + h(nc, nr) });
      }
    }
  }

  // 回溯路徑
  const path = [];
  let trace = bestIdx;
  while (trace !== -1 && trace !== startIdx) {
    const c = trace % MAP_COLS;
    const r = Math.floor(trace / MAP_COLS);
    path.push({
      x: (c + footprintSize * 0.5) * TILE_SIZE,
      y: (r + footprintSize * 0.5) * TILE_SIZE,
    });
    trace = cameFrom[trace];
  }
  path.reverse();

  // 如果終點可達且接近，微調最後一點為實際座標
  if (bestIdx === goalIdx && path.length > 0) {
    path[path.length - 1] = { x: goalX, y: goalY };
  }

  return path;
}
