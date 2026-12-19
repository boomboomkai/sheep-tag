import { BUILDING_TYPES, FACTION, TILE_SIZE, UNIT_STATE } from './constants.js';

let nextEntityId = 1;
export function resetEntityIds() {
  nextEntityId = 1;
}

const SHEEP_COLORS = [
  '#ffffff',
  '#fff3d6',
  '#e3f2fd',
  '#fce4ec',
  '#e8f5e9',
  '#f3e5f5',
  '#fffde7',
  '#e0f7fa',
];

const WOLF_COLORS = ['#c0392b', '#8e44ad', '#d35400', '#2c3e50'];

/**
 * 單位類別（小羊、野狼、野狼分身）
 */
export class Unit {
  constructor({
    faction,
    name,
    x,
    y,
    isPlayer = false,
    isIllusion = false,
    ownerId = null,
    colorIndex = 0,
  }) {
    this.id = nextEntityId++;
    this.faction = faction;
    this.name = name;
    this.x = x;
    this.y = y;
    this.vx = 0;
    this.vy = 0;
    this.facing = 0; // 弧度
    this.isPlayer = isPlayer;
    this.isIllusion = isIllusion;
    this.ownerId = ownerId;
    this.state = UNIT_STATE.ALIVE;

    // 雙尺寸物理核心：羊 1 格體積（半徑 10.5px 可鑽 32px 縫隙），狼 2 格體積（半徑 20.5px 無法鑽 1 格縫隙）
    if (faction === FACTION.SHEEP) {
      this.radius = 10.5;
      this.footprintSize = 1;
      this.maxHp = 80;
      this.hp = 80;
      this.baseSpeed = 166;
      this.visionRange = 390;
      this.color = SHEEP_COLORS[colorIndex % SHEEP_COLORS.length];
      this.scarfColor = ['#3498db', '#2ecc71', '#f1c40f', '#e67e22', '#9b59b6', '#1abc9c', '#e84393', '#00cec9'][
        colorIndex % 8
      ];
      this.gold = 65; // 提高初期金幣，方便小羊一開局就在森林空地建基地！
    } else {
      this.radius = 20.5;
      this.footprintSize = 2;
      this.maxHp = isIllusion ? 160 : 500;
      this.hp = this.maxHp;
      this.baseSpeed = 168;
      this.visionRange = 370;
      this.color = WOLF_COLORS[colorIndex % WOLF_COLORS.length];
      this.gold = 40;
      this.attackDamage = isIllusion ? 22 : 52;
      this.attackRange = 54;
      this.attackCooldown = 0.62;
      this.attackTimer = 0;
    }

    // 移動目標與路徑
    this.moveTarget = null;
    this.path = [];
    this.pathRecalcTimer = 0;
    this.attackTargetId = null; // 攻擊目標（建築或單位 ID）

    // 增益與狀態計時器
    this.slowTimer = 0;
    this.slowFactor = 1;
    this.invulnTimer = 0; // 剛被救活時的無敵加速保護
    this.invisTimer = 0;  // 隱形時間（狼疾風步 / 羊隱身）
    this.frenzyTimer = 0; // 狼狂暴
    this.howlBuffTimer = 0;
    this.illusionLife = isIllusion ? 16 : 0;

    // 技能冷卻
    this.cooldowns = {
      build: 0,
      blink: 0,
      invis: 0,
      windwalk: 0,
      timber: 0, // 野狼專屬快速清樹技能「裂木狂斬」
      mirror: 0,
      howl: 0,
      frenzy: 0,
      wolfBlink: 0,
    };

    // 狼商店裝備等級
    this.items = {
      boots: 0,
      claws: 0,
      gem: 0,
      blink_dagger: 0,
    };

    // 統計數據
    this.stats = {
      farmsBuilt: 0,
      farmsDestroyed: 0,
      treesCleared: 0,
      rescues: 0,
      catches: 0,
      timesCaught: 0,
    };

    // 動畫相位
    this.animTime = Math.random() * 10;
    this.attackAnim = 0;

    // AI 內部狀態
    this.aiTimer = Math.random() * 0.4;
    this.aiState = 'roam';
    this.aiGoal = null;
  }

  get effectiveSpeed() {
    let spd = this.baseSpeed;
    if (this.faction === FACTION.WOLF) {
      spd += this.items.boots * 26;
      if (this.invisTimer > 0) spd *= 1.32;
      if (this.frenzyTimer > 0) spd *= 1.15;
    } else {
      if (this.invulnTimer > 0) spd *= 1.28;
      if (this.invisTimer > 0) spd *= 1.12;
    }
    if (this.slowTimer > 0) {
      spd *= this.slowFactor;
    }
    return spd;
  }

  get effectiveAttackDamage() {
    if (this.faction !== FACTION.WOLF) return 0;
    let dmg = this.attackDamage + this.items.claws * 28;
    if (this.frenzyTimer > 0) dmg *= 1.6;
    if (this.invisTimer > 0) dmg *= 1.5; // 破隱一擊
    return Math.round(dmg);
  }

  get effectiveAttackCooldown() {
    if (this.faction !== FACTION.WOLF) return 1;
    let cd = this.attackCooldown;
    if (this.frenzyTimer > 0) cd *= 0.58;
    if (this.howlBuffTimer > 0) cd *= 0.8;
    return cd;
  }

  get effectiveVision() {
    let v = this.visionRange;
    if (this.faction === FACTION.WOLF && this.items.gem > 0) {
      v += 160;
    }
    return v;
  }

  get hasTrueSight() {
    return this.faction === FACTION.WOLF && this.items.gem > 0;
  }
}

/**
 * 建築類別（小羊農場、強化石牆、冰霜農場、黃金穀倉）
 */
export class Building {
  constructor({ typeKey, tileC, tileR, ownerId }) {
    const def = BUILDING_TYPES[typeKey];
    this.id = nextEntityId++;
    this.typeKey = typeKey;
    this.def = def;
    this.tileC = tileC;
    this.tileR = tileR;
    this.size = def.size;
    this.x = (tileC + this.size * 0.5) * TILE_SIZE;
    this.y = (tileR + this.size * 0.5) * TILE_SIZE;
    this.ownerId = ownerId;
    this.maxHp = def.hp;
    this.hp = def.hp;
    this.buildAnim = 0; // 0 -> 1 建造彈出動畫
    this.attackTimer = 0;
    this.hitFlash = 0;
  }
}

/**
 * 投射物（冰霜農場發射的寒冰箭矢）
 */
export class Projectile {
  constructor({ x, y, targetId, speed = 420, slowFactor = 0.55, slowDuration = 2.4 }) {
    this.id = nextEntityId++;
    this.x = x;
    this.y = y;
    this.targetId = targetId;
    this.speed = speed;
    this.slowFactor = slowFactor;
    this.slowDuration = slowDuration;
    this.alive = true;
  }
}

/**
 * 崗哨守衛（狼插下的視野眼，可偵測隱形）
 */
export class Ward {
  constructor({ x, y, ownerId, duration = 75 }) {
    this.id = nextEntityId++;
    this.x = x;
    this.y = y;
    this.ownerId = ownerId;
    this.life = duration;
    this.maxLife = duration;
    this.visionRange = 360;
  }
}
