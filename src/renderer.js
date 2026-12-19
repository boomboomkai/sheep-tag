import {
  BUILDING_TYPES,
  FACTION,
  MAP_COLS,
  MAP_ROWS,
  TERRAIN,
  TILE_SIZE,
  UNIT_STATE,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from './constants.js';

/**
 * 高細緻度 Canvas 2D 渲染器 + 靜態地形離屏快取 + 即時小地圖渲染
 */
export class Renderer {
  constructor(canvas, minimapCanvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.minimapCanvas = minimapCanvas;
    this.mctx = minimapCanvas.getContext('2d');

    this.terrainCache = null;
    this.minimapBase = null;
  }

  /**
   * 預先將靜態地形（草地、道路、懸崖、監獄石板、樹木）渲染到離屏畫布，大幅提升 60fps 流暢度
   */
  buildTerrainCache(map) {
    const off = document.createElement('canvas');
    off.width = WORLD_WIDTH;
    off.height = WORLD_HEIGHT;
    const ctx = off.getContext('2d');

    // 1. 繪製底層地面格
    for (let r = 0; r < MAP_ROWS; r++) {
      for (let c = 0; c < MAP_COLS; c++) {
        const t = map.getTile(c, r);
        const x = c * TILE_SIZE;
        const y = r * TILE_SIZE;
        const hash = ((c * 73856093) ^ (r * 19349663)) & 255;

        if (t === TERRAIN.GRASS || t === TERRAIN.TREE) {
          ctx.fillStyle = hash % 2 === 0 ? '#3a6b35' : '#366432';
          ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);
          // 細微草地質感斑點
          if (hash % 5 === 0) {
            ctx.fillStyle = 'rgba(255,255,255,0.03)';
            ctx.fillRect(x + 4, y + 6, 8, 6);
          }
        } else if (t === TERRAIN.HIGH_GRASS) {
          ctx.fillStyle = hash % 2 === 0 ? '#4e8344' : '#497b3f';
          ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);
        } else if (t === TERRAIN.DIRT) {
          ctx.fillStyle = hash % 2 === 0 ? '#8c7250' : '#856b4a';
          ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);
          ctx.fillStyle = 'rgba(0,0,0,0.08)';
          ctx.fillRect(x + (hash % 20), y + ((hash * 3) % 20), 4, 3);
        } else if (t === TERRAIN.STONE || t === TERRAIN.PRISON_WALL) {
          ctx.fillStyle = '#5a6069';
          ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);
          ctx.strokeStyle = 'rgba(0,0,0,0.22)';
          ctx.lineWidth = 1;
          ctx.strokeRect(x + 0.5, y + 0.5, TILE_SIZE - 1, TILE_SIZE - 1);
        } else if (t === TERRAIN.PRISON_ZONE) {
          ctx.fillStyle = '#3b374d';
          ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);
          ctx.strokeStyle = 'rgba(167,139,250,0.16)';
          ctx.strokeRect(x + 1, y + 1, TILE_SIZE - 2, TILE_SIZE - 2);
        } else if (t === TERRAIN.WATER) {
          ctx.fillStyle = '#256b8f';
          ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);
          ctx.fillStyle = 'rgba(125,211,252,0.18)';
          ctx.fillRect(x + 4, y + 10, 14, 3);
          ctx.fillRect(x + 12, y + 22, 12, 2);
        } else if (t === TERRAIN.BRIDGE) {
          ctx.fillStyle = '#256b8f';
          ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);
          // 木橋橫板
          ctx.fillStyle = '#9c6b3b';
          ctx.fillRect(x + 1, y, TILE_SIZE - 2, TILE_SIZE);
          ctx.fillStyle = '#734b25';
          for (let i = 0; i < 4; i++) {
            ctx.fillRect(x + 1, y + i * 8, TILE_SIZE - 2, 1.5);
          }
          // 護欄
          ctx.fillStyle = '#5c3a1a';
          ctx.fillRect(x + 1, y, 3, TILE_SIZE);
          ctx.fillRect(x + TILE_SIZE - 4, y, 3, TILE_SIZE);
        } else if (t === TERRAIN.CLIFF) {
          // 立體岩石懸崖
          ctx.fillStyle = '#5b544c';
          ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);
          ctx.fillStyle = '#787066';
          ctx.fillRect(x + 2, y + 2, TILE_SIZE - 4, TILE_SIZE * 0.45);
          ctx.fillStyle = '#3c3631';
          ctx.fillRect(x, y + TILE_SIZE * 0.65, TILE_SIZE, TILE_SIZE * 0.35);
          ctx.strokeStyle = 'rgba(0,0,0,0.35)';
          ctx.strokeRect(x + 0.5, y + 0.5, TILE_SIZE - 1, TILE_SIZE - 1);
        }
      }
    }

    // 2. 繪製靜態花草裝飾
    for (const d of map.decor) {
      if (d.type === 'tuft') {
        ctx.fillStyle = 'rgba(22, 56, 20, 0.55)';
        ctx.beginPath();
        ctx.arc(d.x, d.y, 4 * d.scale, 0, Math.PI * 2);
        ctx.fill();
      } else if (d.type === 'flower') {
        ctx.fillStyle = d.color;
        ctx.beginPath();
        ctx.arc(d.x, d.y, 2.3 * d.scale, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 3. 中央監獄魔法陣與圍牆鐵柵欄
    const pc = map.prisonCenter;
    ctx.save();
    ctx.strokeStyle = 'rgba(167, 139, 250, 0.35)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(pc.x, pc.y, 82, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(pc.x, pc.y, 52, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    for (let r = 0; r < MAP_ROWS; r++) {
      for (let c = 0; c < MAP_COLS; c++) {
        const t = map.getTile(c, r);
        const x = c * TILE_SIZE;
        const y = r * TILE_SIZE;

        if (t === TERRAIN.PRISON_WALL) {
          // 監獄石柱與鐵欄杆
          ctx.fillStyle = '#374151';
          ctx.fillRect(x + 2, y + 2, TILE_SIZE - 4, TILE_SIZE - 4);
          ctx.fillStyle = '#6b7280';
          ctx.fillRect(x + 4, y + 4, TILE_SIZE - 8, 8);
          // 鐵條
          ctx.fillStyle = '#1f2937';
          ctx.fillRect(x + 7, y + 12, 4, 16);
          ctx.fillRect(x + 21, y + 12, 4, 16);
          ctx.strokeStyle = '#111827';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(x + 2, y + 2, TILE_SIZE - 4, TILE_SIZE - 4);
        } else if (t === TERRAIN.TREE) {
          // 樹木立體陰影 + 雙層樹冠
          const hash = ((c * 1973) ^ (r * 9277)) & 255;
          const cx = x + TILE_SIZE * 0.5;
          const cy = y + TILE_SIZE * 0.5;

          // 陰影
          ctx.fillStyle = 'rgba(0,0,0,0.32)';
          ctx.beginPath();
          ctx.ellipse(cx + 4, cy + 7, 14, 11, 0, 0, Math.PI * 2);
          ctx.fill();

          // 樹幹
          ctx.fillStyle = '#5c3d24';
          ctx.fillRect(cx - 3.5, cy + 2, 7, 11);

          // 樹冠外圈
          ctx.fillStyle = hash % 2 === 0 ? '#1d4d27' : '#21572b';
          ctx.beginPath();
          ctx.arc(cx, cy - 2, 14.5, 0, Math.PI * 2);
          ctx.fill();

          // 樹冠高光
          ctx.fillStyle = hash % 2 === 0 ? '#2c7038' : '#337d40';
          ctx.beginPath();
          ctx.arc(cx - 3, cy - 5, 9.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    this.terrainCache = off;

    // 4. 同步建立小地圖靜態底圖
    const mOff = document.createElement('canvas');
    mOff.width = this.minimapCanvas.width;
    mOff.height = this.minimapCanvas.height;
    const mctx = mOff.getContext('2d');
    const sx = mOff.width / MAP_COLS;
    const sy = mOff.height / MAP_ROWS;

    for (let r = 0; r < MAP_ROWS; r++) {
      for (let c = 0; c < MAP_COLS; c++) {
        const t = map.getTile(c, r);
        if (t === TERRAIN.TREE) mctx.fillStyle = '#173d1e';
        else if (t === TERRAIN.WATER) mctx.fillStyle = '#1f6285';
        else if (t === TERRAIN.CLIFF) mctx.fillStyle = '#5c544b';
        else if (t === TERRAIN.HIGH_GRASS) mctx.fillStyle = '#568c4b';
        else if (t === TERRAIN.DIRT) mctx.fillStyle = '#8b704e';
        else if (t === TERRAIN.PRISON_WALL) mctx.fillStyle = '#9ca3af';
        else if (t === TERRAIN.PRISON_ZONE) mctx.fillStyle = '#5b21b6';
        else if (t === TERRAIN.STONE) mctx.fillStyle = '#64748b';
        else if (t === TERRAIN.BRIDGE) mctx.fillStyle = '#b47c44';
        else mctx.fillStyle = '#366332';
        mctx.fillRect(c * sx, r * sy, Math.ceil(sx), Math.ceil(sy));
      }
    }
    this.minimapBase = mOff;
  }

  /**
   * 當森林樹木被野狼砍倒或「裂木狂斬」清空時，即時局部重繪離屏地形與小地圖（零效能損耗）
   */
  flushDirtyTiles(map) {
    if (!map.dirtyTiles || map.dirtyTiles.length === 0) return;
    const tctx = this.terrainCache.getContext('2d');
    const mctx = this.minimapBase.getContext('2d');
    const sx = this.minimapBase.width / MAP_COLS;
    const sy = this.minimapBase.height / MAP_ROWS;

    while (map.dirtyTiles.length > 0) {
      const { c, r } = map.dirtyTiles.pop();
      const x = c * TILE_SIZE;
      const y = r * TILE_SIZE;
      const hash = ((c * 73856093) ^ (r * 19349663)) & 255;

      // 重繪為翠綠草地 + 一個小小木樁痕跡
      tctx.fillStyle = hash % 2 === 0 ? '#3a6b35' : '#366432';
      tctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);
      tctx.fillStyle = 'rgba(92, 61, 36, 0.55)';
      tctx.beginPath();
      tctx.arc(x + TILE_SIZE * 0.5, y + TILE_SIZE * 0.52, 4.5, 0, Math.PI * 2);
      tctx.fill();
      tctx.fillStyle = 'rgba(180, 138, 86, 0.7)';
      tctx.beginPath();
      tctx.arc(x + TILE_SIZE * 0.5, y + TILE_SIZE * 0.52, 2.5, 0, Math.PI * 2);
      tctx.fill();

      // 同步更新小地圖
      mctx.fillStyle = '#366332';
      mctx.fillRect(c * sx, r * sy, Math.ceil(sx), Math.ceil(sy));
    }
  }

  /**
   * 渲染主遊戲畫面
   */
  render(game, mouseWorld) {
    if (!this.terrainCache) {
      this.buildTerrainCache(game.map);
    }
    this.flushDirtyTiles(game.map);

    const ctx = this.ctx;
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    const zoom = game.camera.zoom || 1;
    const viewW = cw / zoom;
    const viewH = ch / zoom;

    ctx.clearRect(0, 0, cw, ch);
    ctx.fillStyle = '#142614';
    ctx.fillRect(0, 0, cw, ch);

    // 計算鏡頭偏移（含震動與手機縮放視野）
    let shakeX = 0;
    let shakeY = 0;
    if (game.shakeTime > 0) {
      shakeX = (Math.random() - 0.5) * game.shakeIntensity * 2;
      shakeY = (Math.random() - 0.5) * game.shakeIntensity * 2;
    }

    const camLeft = Math.round(game.camera.x - viewW / 2 + shakeX);
    const camTop = Math.round(game.camera.y - viewH / 2 + shakeY);

    ctx.save();
    ctx.scale(zoom, zoom);
    ctx.translate(-camLeft, -camTop);

    // 1. 貼上靜態地形快取（僅繪製可視區域）
    const sx = Math.max(0, camLeft);
    const sy = Math.max(0, camTop);
    const sw = Math.min(WORLD_WIDTH - sx, viewW + 4);
    const sh = Math.min(WORLD_HEIGHT - sy, viewH + 4);
    if (sw > 0 && sh > 0) {
      ctx.drawImage(this.terrainCache, sx, sy, sw, sh, sx, sy, sw, sh);
    }

    // 2. 動態火把光暈與中央監獄脈衝字樣
    this.renderPrisonEffects(ctx, game);

    // 3. 右鍵點擊地面指示波紋
    for (const ci of game.clickIndicators) {
      const p = 1 - ci.life / 0.45;
      ctx.strokeStyle = ci.color;
      ctx.globalAlpha = Math.max(0, 1 - p);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(ci.x, ci.y, 6 + p * 18, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // 4. 繪製建築（依 Y 排序呈現立體感）
    for (const b of game.buildings) {
      if (b.x < camLeft - 80 || b.x > camLeft + viewW + 80 || b.y < camTop - 80 || b.y > camTop + viewH + 80) continue;
      // 迷霧中已探索區域仍可看到上次位置，未探索區域不顯示
      const fog = game.fogGrid[b.tileR * MAP_COLS + b.tileC];
      if (game.config.fogOfWar && fog === 0) continue;
      this.renderBuilding(ctx, b, game.elapsedTime);
    }

    // 5. 繪製狼的崗哨守衛
    for (const w of game.wards) {
      if (!game.isPointVisibleToPlayer(w.x, w.y) && game.config.playerFaction !== FACTION.WOLF) continue;
      this.renderWard(ctx, w, game.elapsedTime);
    }

    // 6. 建造預覽虛影（當小羊玩家開啟建造模式時）
    if (game.buildMode && game.player && game.player.state === UNIT_STATE.ALIVE && mouseWorld) {
      this.renderBuildPreview(ctx, game, mouseWorld);
    }

    // 7. 繪製所有單位（依 Y 排序）
    const sortedUnits = [...game.units].sort((a, b) => a.y - b.y);
    for (const u of sortedUnits) {
      if (u.x < camLeft - 60 || u.x > camLeft + viewW + 60 || u.y < camTop - 60 || u.y > camTop + viewH + 60) continue;

      const isAlly = u.faction === game.config.playerFaction;
      const visible = isAlly || game.isPointVisibleToPlayer(u.x, u.y);
      if (!visible) continue;

      // 敵方隱形單位需有真視才看得到
      if (!isAlly && u.invisTimer > 0) {
        if (game.config.playerFaction === FACTION.WOLF) {
          if (!game.isRevealedToWolves(u.x, u.y)) continue;
        } else {
          // 羊看隱形狼：非常近（<75px）才隱約看到輪廓
          if (!game.player || Math.hypot(u.x - game.player.x, u.y - game.player.y) > 75) continue;
        }
      }

      this.renderUnit(ctx, u, game);
    }

    // 8. 繪製投射物（冰霜箭矢）
    for (const p of game.projectiles) {
      ctx.save();
      ctx.fillStyle = '#bae6fd';
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 8.5 繪製野狼「裂木狂斬」大範圍清樹旋風特效
    for (const sw of game.slashWaves) {
      const progress = 1 - sw.life / sw.maxLife;
      const r = sw.radius * (0.45 + 0.55 * progress);
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - progress);
      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = 7 * (1 - progress * 0.6);
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = 'rgba(251, 146, 60, 0.18)';
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 9. 繪製粒子特效
    for (const pt of game.particles) {
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 10. 繪製戰爭迷霧遮罩
    if (game.config.fogOfWar) {
      this.renderFogOfWar(ctx, game, camLeft, camTop, viewW, viewH);
    }

    // 11. 繪製飄浮傷害與金幣文字（在迷霧之上確保清晰）
    for (const ft of game.floatingTexts) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, ft.life / 0.4);
      ctx.font = `700 ${ft.size}px "Noto Sans TC", sans-serif`;
      ctx.textAlign = 'center';
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.lineWidth = 3;
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }

    ctx.restore();

    // 12. 繪製小地圖
    this.renderMinimap(game, camLeft, camTop, viewW, viewH);
  }

  renderPrisonEffects(ctx, game) {
    const pc = game.map.prisonCenter;
    const pulse = 0.5 + 0.5 * Math.sin(game.elapsedTime * 3);

    // 監獄法陣呼吸光暈
    const grad = ctx.createRadialGradient(pc.x, pc.y, 10, pc.x, pc.y, 92);
    grad.addColorStop(0, `rgba(167, 139, 250, ${0.14 + pulse * 0.08})`);
    grad.addColorStop(1, 'rgba(167, 139, 250, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(pc.x, pc.y, 92, 0, Math.PI * 2);
    ctx.fill();

    // 監獄標示文字
    ctx.save();
    ctx.font = '700 13px "Noto Sans TC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(221, 214, 254, 0.72)';
    ctx.fillText('✦ 中央監獄（碰觸靈魂救援） ✦', pc.x, pc.y - 102);
    ctx.restore();

    // 四角火把閃爍火焰
    for (const d of game.map.decor) {
      if (d.type !== 'torch') continue;
      const flick = Math.sin(game.elapsedTime * 14 + d.x) * 3;
      const tGrad = ctx.createRadialGradient(d.x, d.y, 2, d.x, d.y, 34 + flick);
      tGrad.addColorStop(0, 'rgba(251, 146, 60, 0.55)');
      tGrad.addColorStop(1, 'rgba(251, 146, 60, 0)');
      ctx.fillStyle = tGrad;
      ctx.beginPath();
      ctx.arc(d.x, d.y, 34 + flick, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(d.x, d.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  renderBuilding(ctx, b, time) {
    const scale = 0.4 + 0.6 * b.buildAnim;
    const w = b.size * TILE_SIZE;
    const h = b.size * TILE_SIZE;

    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.scale(scale, scale);

    // 地面陰影
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(-w / 2 + 5, -h / 2 + 7, w - 4, h - 4);

    // 建築底座
    ctx.fillStyle = b.hitFlash > 0 ? '#ffffff' : b.def.color;
    ctx.fillRect(-w / 2 + 3, -h / 2 + 3, w - 6, h - 6);
    ctx.strokeStyle = '#261b12';
    ctx.lineWidth = 2;
    ctx.strokeRect(-w / 2 + 3, -h / 2 + 3, w - 6, h - 6);

    // 屋頂與特色造型
    if (b.typeKey === 'farm') {
      // 經典紅頂木屋農場
      ctx.fillStyle = b.hitFlash > 0 ? '#fee2e2' : b.def.roofColor;
      ctx.beginPath();
      ctx.moveTo(-w / 2 + 1, 2);
      ctx.lineTo(0, -h / 2 + 1);
      ctx.lineTo(w / 2 - 1, 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // 小木門與窗戶
      ctx.fillStyle = '#4a2e1b';
      ctx.fillRect(-6, 8, 12, 18);
      ctx.fillStyle = '#fde68a';
      ctx.fillRect(-20, 8, 9, 9);
      ctx.fillRect(11, 8, 9, 9);
    } else if (b.typeKey === 'stone_farm') {
      // 強化石牆城垛
      ctx.fillStyle = '#4c566a';
      ctx.fillRect(-w / 2 + 7, -h / 2 + 7, w - 14, h - 14);
      ctx.fillStyle = '#9ca3af';
      for (let i = -22; i <= 14; i += 12) {
        ctx.fillRect(i, -h / 2 + 3, 7, 7);
        ctx.fillRect(i, h / 2 - 10, 7, 7);
      }
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.arc(0, 0, 10, 0, Math.PI * 2);
      ctx.fill();
    } else if (b.typeKey === 'frost_tower') {
      // 冰霜農場（發光旋轉水晶）
      ctx.fillStyle = '#1e3a5f';
      ctx.fillRect(-w / 2 + 8, -h / 2 + 8, w - 16, h - 16);
      const bob = Math.sin(time * 4 + b.id) * 3;
      ctx.save();
      ctx.translate(0, -4 + bob);
      ctx.fillStyle = '#7dd3fc';
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.moveTo(0, -16);
      ctx.lineTo(12, 0);
      ctx.lineTo(0, 16);
      ctx.lineTo(-12, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else if (b.typeKey === 'gold_farm') {
      // 黃金穀倉
      ctx.fillStyle = '#b45309';
      ctx.fillRect(-w / 2 + 6, -h / 2 + 6, w - 12, h - 12);
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.arc(0, 0, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#92400e';
      ctx.font = '700 15px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('G', 0, 1);
    }

    ctx.restore();

    // 受傷時顯示血條
    if (b.hp < b.maxHp) {
      const bw = w - 8;
      const ratio = Math.max(0, b.hp / b.maxHp);
      ctx.fillStyle = 'rgba(0,0,0,0.75)';
      ctx.fillRect(b.x - bw / 2, b.y - h / 2 - 9, bw, 6);
      ctx.fillStyle = ratio > 0.5 ? '#4ade80' : ratio > 0.25 ? '#facc15' : '#ef4444';
      ctx.fillRect(b.x - bw / 2 + 1, b.y - h / 2 - 8, (bw - 2) * ratio, 4);
    }
  }

  renderWard(ctx, w, time) {
    const pulse = 0.5 + 0.5 * Math.sin(time * 5);
    ctx.save();
    ctx.translate(w.x, w.y);
    ctx.strokeStyle = `rgba(56, 189, 248, ${0.25 + pulse * 0.2})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, 20 + pulse * 6, 0, Math.PI * 2);
    ctx.stroke();

    // 圖騰柱
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(-3, -12, 6, 16);
    // 偵測之眼
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(0, -14, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(0, -14, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  renderBuildPreview(ctx, game, mouseWorld) {
    const def = BUILDING_TYPES[game.buildMode];
    if (!def) return;
    const tc = Math.floor(mouseWorld.x / TILE_SIZE - 0.5);
    const tr = Math.floor(mouseWorld.y / TILE_SIZE - 0.5);
    const bx = tc * TILE_SIZE;
    const by = tr * TILE_SIZE;
    const sizePx = def.size * TILE_SIZE;
    const centerX = bx + sizePx / 2;
    const centerY = by + sizePx / 2;

    const inRange = Math.hypot(centerX - game.player.x, centerY - game.player.y) <= 155;
    const valid =
      inRange &&
      game.player.gold >= def.cost &&
      game.map.canBuildAt(tc, tr, def.size, game.units);

    // 畫出羊的建造半徑參考圈
    ctx.save();
    ctx.strokeStyle = 'rgba(74, 222, 128, 0.25)';
    ctx.setLineDash([6, 6]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(game.player.x, game.player.y, 155, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // 預覽方框
    ctx.fillStyle = valid ? 'rgba(74, 222, 128, 0.36)' : 'rgba(239, 68, 68, 0.4)';
    ctx.strokeStyle = valid ? '#4ade80' : '#ef4444';
    ctx.lineWidth = 2;
    ctx.fillRect(bx, by, sizePx, sizePx);
    ctx.strokeRect(bx, by, sizePx, sizePx);

    // 若是冰霜農場，預覽射程圈
    if (game.buildMode === 'frost_tower') {
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.35)';
      ctx.beginPath();
      ctx.arc(centerX, centerY, def.attackRange, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  renderUnit(ctx, u, game) {
    ctx.save();
    ctx.translate(u.x, u.y);

    // 隱形半透明
    if (u.invisTimer > 0) {
      ctx.globalAlpha = 0.42;
    }

    // 玩家專屬腳底光環
    if (u.isPlayer) {
      ctx.strokeStyle = u.faction === FACTION.SHEEP ? '#4ade80' : '#f87171';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(0, u.radius * 0.45, u.radius + 5, (u.radius + 5) * 0.62, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (u.faction === FACTION.SHEEP) {
      this.drawSheep(ctx, u, game.elapsedTime);
    } else {
      this.drawWolf(ctx, u, game.elapsedTime);
    }

    ctx.globalAlpha = 1;

    // 狀態特效光環（無敵 / 冰霜減速 / 狂暴）
    if (u.invulnTimer > 0) {
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, u.radius + 6, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (u.slowTimer > 0) {
      ctx.strokeStyle = '#7dd3fc';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, u.radius + 4, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (u.frenzyTimer > 0) {
      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, u.radius + 5, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 名稱標籤
    ctx.font = u.isPlayer ? '700 12px "Noto Sans TC", sans-serif' : '500 11px "Noto Sans TC", sans-serif';
    ctx.textAlign = 'center';
    const labelY = -u.radius - 10;
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.lineWidth = 3;
    const label = u.state === UNIT_STATE.SPIRIT ? `👻 ${u.name}` : u.name;
    ctx.strokeText(label, 0, labelY);
    ctx.fillStyle = u.isPlayer
      ? '#fde047'
      : u.state === UNIT_STATE.SPIRIT
        ? '#ddd6fe'
        : u.faction === FACTION.SHEEP
          ? '#e2e8f0'
          : '#fca5a5';
    ctx.fillText(label, 0, labelY);

    ctx.restore();
  }

  drawSheep(ctx, u, time) {
    const bob = Math.abs(Math.sin(u.animTime)) * 2.5;

    if (u.state === UNIT_STATE.SPIRIT) {
      // 靈魂狀態：發光飄浮紫藍小羊魂
      const floatY = Math.sin(time * 3.5 + u.id) * 5;
      ctx.translate(0, floatY);
      const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, 18);
      grad.addColorStop(0, 'rgba(196, 181, 253, 0.92)');
      grad.addColorStop(1, 'rgba(139, 92, 246, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, 18, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ede9fe';
      ctx.beginPath();
      ctx.arc(0, -2, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#4c1d95';
      ctx.beginPath();
      ctx.arc(-3, -3, 1.8, 0, Math.PI * 2);
      ctx.arc(3, -3, 1.8, 0, Math.PI * 2);
      ctx.fill();
      return;
    }

    // 陰影
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(0, 7, 10, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(0, -bob);

    // 蓬鬆羊毛身體（多球疊合）
    ctx.fillStyle = u.color;
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.2;
    const puffs = [
      [-4, 1, 6.5],
      [4, 1, 6.5],
      [0, -3, 7],
      [0, 3, 6.5],
    ];
    for (const [px, py, pr] of puffs) {
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.fill();
    }

    // 彩色圍巾辨識隊友
    ctx.fillStyle = u.scarfColor;
    ctx.fillRect(-6, 3, 12, 3);

    // 朝向頭部
    const hx = Math.cos(u.facing) * 6;
    const hy = Math.sin(u.facing) * 5 - 1;
    ctx.fillStyle = '#2d3748';
    ctx.beginPath();
    ctx.arc(hx, hy, 5.2, 0, Math.PI * 2);
    ctx.fill();

    // 可愛眼睛
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(hx + Math.cos(u.facing) * 2 - 1.5, hy - 1, 1.3, 0, Math.PI * 2);
    ctx.arc(hx + Math.cos(u.facing) * 2 + 1.5, hy - 1, 1.3, 0, Math.PI * 2);
    ctx.fill();
  }

  drawWolf(ctx, u, time) {
    const bob = Math.abs(Math.sin(u.animTime)) * 2.5;

    // 陰影
    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    ctx.beginPath();
    ctx.ellipse(0, 12, 19, 11, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(0, -bob);
    ctx.rotate(u.facing);

    // 尾巴
    const tailWag = Math.sin(time * 10 + u.id) * 0.25;
    ctx.save();
    ctx.translate(-16, 0);
    ctx.rotate(tailWag);
    ctx.fillStyle = u.isIllusion ? '#6366f1' : '#374151';
    ctx.beginPath();
    ctx.ellipse(-5, 0, 8, 3.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 強壯狼軀
    ctx.fillStyle = u.isIllusion ? '#4f46e5' : '#2d3138';
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(0, 0, 18, 13, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 陣營毛色背紋
    ctx.fillStyle = u.isIllusion ? '#818cf8' : u.color;
    ctx.beginPath();
    ctx.ellipse(-2, 0, 11, 7, 0, 0, Math.PI * 2);
    ctx.fill();

    // 狼頭與尖耳
    ctx.fillStyle = u.isIllusion ? '#6366f1' : '#1f2937';
    ctx.beginPath();
    ctx.moveTo(22, 0);
    ctx.lineTo(10, -10);
    ctx.lineTo(7, 0);
    ctx.lineTo(10, 10);
    ctx.closePath();
    ctx.fill();

    // 尖耳
    ctx.fillStyle = '#111827';
    ctx.beginPath();
    ctx.moveTo(10, -8);
    ctx.lineTo(4, -14);
    ctx.lineTo(14, -11);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(10, 8);
    ctx.lineTo(4, 14);
    ctx.lineTo(14, 11);
    ctx.fill();

    // 發光紅眼
    ctx.fillStyle = u.frenzyTimer > 0 ? '#fde047' : '#ef4444';
    ctx.shadowColor = '#ef4444';
    ctx.shadowBlur = 6;
    ctx.beginPath();
    ctx.arc(14, -4, 2.2, 0, Math.PI * 2);
    ctx.arc(14, 4, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    // 揮爪攻擊弧光特效
    if (u.attackAnim > 0) {
      ctx.strokeStyle = `rgba(255, 90, 90, ${u.attackAnim})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(16, 0, 22, -0.9, 0.9);
      ctx.stroke();
    }

    ctx.restore();
  }

  renderFogOfWar(ctx, game, camLeft, camTop, cw, ch) {
    const startC = Math.max(0, Math.floor(camLeft / TILE_SIZE));
    const endC = Math.min(MAP_COLS - 1, Math.ceil((camLeft + cw) / TILE_SIZE));
    const startR = Math.max(0, Math.floor(camTop / TILE_SIZE));
    const endR = Math.min(MAP_ROWS - 1, Math.ceil((camTop + ch) / TILE_SIZE));

    for (let r = startR; r <= endR; r++) {
      for (let c = startC; c <= endC; c++) {
        const v = game.fogGrid[r * MAP_COLS + c];
        if (v === 2) continue;
        ctx.fillStyle = v === 0 ? 'rgba(8, 12, 18, 0.88)' : 'rgba(10, 15, 22, 0.48)';
        ctx.fillRect(c * TILE_SIZE, r * TILE_SIZE, TILE_SIZE + 0.5, TILE_SIZE + 0.5);
      }
    }
  }

  /**
   * 渲染即時互動小地圖
   */
  renderMinimap(game, camLeft, camTop, cw, ch) {
    const mctx = this.mctx;
    const mw = this.minimapCanvas.width;
    const mh = this.minimapCanvas.height;

    if (this.minimapBase) {
      mctx.drawImage(this.minimapBase, 0, 0);
    }

    const sx = mw / WORLD_WIDTH;
    const sy = mh / WORLD_HEIGHT;

    // 建築小點
    for (const b of game.buildings) {
      const fog = game.fogGrid[b.tileR * MAP_COLS + b.tileC];
      if (game.config.fogOfWar && fog === 0) continue;
      mctx.fillStyle = b.typeKey === 'frost_tower' ? '#38bdf8' : '#d97706';
      mctx.fillRect(b.x * sx - 2, b.y * sy - 2, 4, 4);
    }

    // 單位小點
    for (const u of game.units) {
      const isAlly = u.faction === game.config.playerFaction;
      if (!isAlly && !game.isPointVisibleToPlayer(u.x, u.y)) continue;
      if (!isAlly && u.invisTimer > 0 && !game.isRevealedToWolves(u.x, u.y)) continue;

      if (u.state === UNIT_STATE.SPIRIT) {
        mctx.fillStyle = '#c4b5fd';
      } else if (u.isPlayer) {
        mctx.fillStyle = '#fde047';
      } else if (u.faction === FACTION.SHEEP) {
        mctx.fillStyle = '#4ade80';
      } else {
        mctx.fillStyle = '#ef4444';
      }
      const r = u.isPlayer ? 3.5 : u.faction === FACTION.WOLF ? 3 : 2.3;
      mctx.beginPath();
      mctx.arc(u.x * sx, u.y * sy, r, 0, Math.PI * 2);
      mctx.fill();
    }

    // 迷霧覆蓋小地圖
    if (game.config.fogOfWar) {
      const tx = mw / MAP_COLS;
      const ty = mh / MAP_ROWS;
      for (let r = 0; r < MAP_ROWS; r++) {
        for (let c = 0; c < MAP_COLS; c++) {
          const v = game.fogGrid[r * MAP_COLS + c];
          if (v === 2) continue;
          mctx.fillStyle = v === 0 ? 'rgba(0,0,0,0.72)' : 'rgba(0,0,0,0.34)';
          mctx.fillRect(c * tx, r * ty, Math.ceil(tx), Math.ceil(ty));
        }
      }
    }

    // 當前鏡頭框
    mctx.strokeStyle = '#ffffff';
    mctx.lineWidth = 1.5;
    mctx.strokeRect(camLeft * sx, camTop * sy, cw * sx, ch * sy);
  }
}
