/**
 * 遊戲核心常數與平衡數值設定
 * 參考《魔獸爭霸3》經典地圖「狼羊滿天下（Sheep Tag）」設計
 */

export const TILE_SIZE = 32;
export const MAP_COLS = 60;
export const MAP_ROWS = 60;
export const WORLD_WIDTH = MAP_COLS * TILE_SIZE;
export const WORLD_HEIGHT = MAP_ROWS * TILE_SIZE;

// 地形種類
export const TERRAIN = {
  GRASS: 0,         // 一般草地（可通行、可蓋房）
  DIRT: 1,          // 泥土道路（可通行、可蓋房）
  STONE: 2,         // 監獄石板（可通行、不可蓋房）
  WATER: 3,         // 水域（不可通行、不可蓋房）
  TREE: 4,          // 樹林（不可通行、不可蓋房）
  CLIFF: 5,         // 高地懸崖（不可通行、不可蓋房）
  PRISON_WALL: 6,   // 中央監獄圍牆（不可通行、不可蓋房）
  HIGH_GRASS: 7,    // 高地草坪（可通行、可蓋房）
  BRIDGE: 8,        // 木橋（可通行、不可蓋房）
  PRISON_ZONE: 9,   // 監獄內部救援區（可通行、不可蓋房）
};

// 陣營
export const FACTION = {
  SHEEP: 'sheep',
  WOLF: 'wolf',
};

// 單位狀態
export const UNIT_STATE = {
  ALIVE: 'alive',
  SPIRIT: 'spirit', // 羊被抓後變成靈魂關在中央監獄
  DEAD: 'dead',
};

// 建築類型（羊陣營專屬）
export const BUILDING_TYPES = {
  farm: {
    id: 'farm',
    name: '小羊農場',
    hotkey: 'Q',
    cost: 0,
    hp: 140,
    size: 2, // 佔 2x2 格
    cooldown: 0.7,
    goldReward: 18, // 狼拆掉獲得的金幣
    incomePerSec: 1.2, // 羊每秒獲得金幣
    color: '#c88a4b',
    roofColor: '#b84a39',
    desc: '免費快速建造的 2×2 木屋，用來卡位阻擋狼的路線，並持續產出微量金幣。',
  },
  stone_farm: {
    id: 'stone_farm',
    name: '強化石牆',
    hotkey: 'W',
    cost: 35,
    hp: 460,
    size: 2,
    cooldown: 1.5,
    goldReward: 38,
    incomePerSec: 2.0,
    color: '#7d8590',
    roofColor: '#4c566a',
    desc: '堅固的石造要塞農場，擁有超高耐久度，能大幅拖延野狼的拆房進度。',
  },
  frost_tower: {
    id: 'frost_tower',
    name: '冰霜農場',
    hotkey: 'E',
    cost: 60,
    hp: 240,
    size: 2,
    cooldown: 2.5,
    goldReward: 55,
    incomePerSec: 1.5,
    attackRange: 230,
    attackCooldown: 1.25,
    slowFactor: 0.55,
    slowDuration: 2.4,
    color: '#5fa8d3',
    roofColor: '#2c6e91',
    desc: '自動發射寒冰箭矢，命中野狼可使其移動速度降低 45%，掩護撤退與卡點。',
  },
  gold_farm: {
    id: 'gold_farm',
    name: '黃金穀倉',
    hotkey: 'R',
    cost: 45,
    hp: 180,
    size: 2,
    cooldown: 2.0,
    goldReward: 65,
    incomePerSec: 6.5,
    color: '#d4a337',
    roofColor: '#b57c1c',
    desc: '高產量經濟建築，大幅提升金幣收入以建造更多石牆與冰霜農場。',
  },
};

// 狼商店裝備與道具
export const WOLF_SHOP_ITEMS = [
  {
    id: 'boots',
    name: '疾行之靴',
    icon: '🥾',
    cost: 70,
    maxLevel: 3,
    desc: '每級永久提升移動速度 +26，讓你更輕鬆追擊繞圈的小羊。',
  },
  {
    id: 'claws',
    name: '拆房巨爪',
    icon: '⚔️',
    cost: 60,
    maxLevel: 5,
    desc: '每級永久提升攻擊力 +28，極大加快拆毀小羊農場與石牆的速度。',
  },
  {
    id: 'gem',
    name: '顯影寶石',
    icon: '💎',
    cost: 110,
    maxLevel: 1,
    desc: '永久擴大視野半徑並偵測周圍所有隱形單位與躲藏小羊。',
  },
  {
    id: 'ward',
    name: '崗哨守衛',
    icon: '👁️',
    cost: 45,
    maxLevel: 99,
    consumable: true,
    desc: '立即在腳下插下一根持續 75 秒的守衛，照亮大範圍迷霧並偵測隱形。',
  },
  {
    id: 'blink_dagger',
    name: '閃現匕首',
    icon: '🗡️',
    cost: 150,
    maxLevel: 1,
    desc: '解鎖主動技能 [F] 瞬移突襲，讓野狼能直接躍過農場牆壁抓捕小羊！',
  },
];

// 預設遊戲設定
export const DEFAULT_CONFIG = {
  playerFaction: FACTION.SHEEP,
  durationSec: 300, // 預設 5 分鐘方便試玩，支援 3 / 5 / 10 / 25 分鐘
  sheepCount: 8,
  wolfCount: 3,
  difficulty: 'normal', // easy | normal | hard
  fogOfWar: true,
};

// 難度係數（整體調降讓小羊能安心在森林建基地、拉鋸更有趣）
export const DIFFICULTY_PARAMS = {
  easy: {
    wolfSpeedMult: 0.72,
    wolfDmgMult: 0.72,
    aiReaction: 0.5,
    sheepAiSmartness: 0.88,
  },
  normal: {
    wolfSpeedMult: 0.82,
    wolfDmgMult: 0.85,
    aiReaction: 0.68,
    sheepAiSmartness: 0.94,
  },
  hard: {
    wolfSpeedMult: 0.96,
    wolfDmgMult: 1.08,
    aiReaction: 0.92,
    sheepAiSmartness: 1.0,
  },
};
