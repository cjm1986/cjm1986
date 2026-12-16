import {
    BlockInputEvents, BoxCollider2D, Color, DistanceJoint2D, EffectAsset, ERigidBody2DType,
    Graphics, HingeJoint2D, Label, Mask, Material, Node, RigidBody2D, Size, Sprite,
    EventTouch, SpriteFrame, UIOpacity, UITransform, Vec2, view,
} from 'cc';
import * as GD from './GameData';
import {
    save, persist, RunRecord, rollStageWaveChest, getAccountStatLevel,
    getPetLevel,
} from './SaveData';
import {
    accountAttackBonus, accountHpBonus, accountHasteBonus,
    accountLifestealPerKill, accountCritRateBonus, accountCritDamageBonus,
    accountCoinsPerSecond, accountStatCost, accountStatValue, accountTitle,
    accountLevelCost, ACCOUNT_BASE_ATTACK, ACCOUNT_BASE_HP, ACCOUNT_LEVEL_MAX,
    ACCOUNT_STAT_DEFS, AccountStatKey,
} from './AccountGrowth';
import {
    ultAttackBonus, ultSlowRatio, ultSlowDurationMs,
    rageAttackBonus, rageHasteBonus, rageCritRateBonus, rageCritDamageBonus,
} from './MatrixGrowth';
import { audioMgr } from './AudioMgr';
import { showRewardedAd, REWARDED_AD_UNIT_REVIVE } from './Ads';
import { sliceAtlas, sliceDarkMonsters } from './Atlas';
import { PET_DEFS } from './Pets';
import {
    UI, hex, mkLabel, mkNode, mkRect, mkSprite, setOpacity, tap,
    mkCard, mkButton, mkSigil, mkDivider, mkResourceBadge, SigilKind, wxTopInset,
} from './UIKit';

export interface StageBattleConfig {
    def: GD.StageDef;
    attemptId: string;
}

// 三选一金币刷新价格；免费重抽次数仍来自已有局内效果，互不影响。
const RUN_CARD_REROLL_COINS = 20;

export interface BattleResult {
    kills: number;
    diff: number;
    timeSec: number;
    // 关卡结束时累计获得的局内金币，由结算入口按 1:1 转为永久军资。
    gold: number;
    eliteKills: number;
    detail: string;
    // 本次死亡是否已结算过：续战快照带 settled 标记时不再重复入榜、重复计场次
    alreadySettled: boolean;
    // 成就判定事实：本局吃箱数 / 复活次数 / 广告复活反杀 / 残血反杀 / 成型流派
    chestsOpened: number;
    reviveUsed: number;
    adReviveBossKill: boolean;
    lowHpBossKill: boolean;
    schools: string[];
    // 关卡结果使用 stage；下面的旧快照类型仅为历史战报兼容保留
    stage?: {
        id: number; attemptId: string; won: boolean;
        reason: 'clear' | 'boss' | 'death' | 'timeout' | 'quit';
        wave: number; totalWaves: number;
    };
    // 旧无尽续战快照结构；当前关卡结算不再生成或写入
    snapshot?: {
        active: boolean; record: RunRecord; realKills: number; hp: number; level: number;
        xp: number; bricks: number; credited: number; settled: boolean;
        runCoins?: number; runCoinFraction?: number;
        cards?: Record<string, number>; picks?: number;
        items?: Record<string, number>; itemOrder?: string[]; itemPicks?: number;
        focus?: string; speed?: number;
        chestsOpened?: number; reviveUsed?: number; adReviveUsed?: boolean;
        adReviveBossKill?: boolean; lowHpBossKill?: boolean; timeCredited?: number;
    };
}

// 普通小怪行为标签：只在普通档生效，精英/首领不受影响
type MobBehavior = 'charger' | 'shooter' | 'splitter';
interface Monster {
    node: Node; sprite: Sprite; frames: SpriteFrame[];
    x: number; y: number; kind: string; tier: string;
    hp: number; maxHp: number; speed: number;
    bob: number; frameIdx: number; size: number; artSize: number; hitUntil: number;
    // 暗黑立绘为裁切后的竖版单帧；artHeight/footDrop 独立于旧方形图集。
    artHeight: number; footDrop: number; staticArt: boolean; artIndex: number;
    // 步态相位随实际位移推进；对象池复用时重置，避免不同怪共用节奏。
    walkPhase: number;
    slowUntil: number; frostAt: number;
    ultSlowUntil: number; ultSlowRatio: number;
    // 行为：charger=冲撞兵 / shooter=远程射手 / splitter=分裂体；null 为普通怪
    behavior: MobBehavior | null;
    state: 'walk' | 'windup' | 'dash' | 'recover';
    stateUntil: number;
    // 射手下次开火时刻（clock，毫秒）；0 表示尚未排定
    fireAt: number;
    // 下次啃咬时刻（clock，毫秒）；0 表示尚未贴线
    biteAt: number;
    // 分裂出来的小体：不再二次分裂，也不参与行为占比统计
    splitChild: boolean;
    // 入场保护：spawning=true 时免伤/免控/不攻击；进入可视区且满时长后自动解除
    spawnAt: number; spawnGuard: number; spawning: boolean;
}
// 分裂体弹丸：走对象池，同屏硬上限见 PROJ_HARD_CAP
interface MobProjectile {
    node: Node; x: number; y: number; vx: number; vy: number; dmg: number;
}
type BossTier = 'elite' | 'big' | 'super';
interface Boss {
    node: Node; sprite: Sprite; frames: SpriteFrame[]; frameIdx: number;
    x: number; y: number; hp: number; maxHp: number; speed: number;
    color: string; elite: string; bob: number;
    tier: BossTier; name: string; size: number; milestone: number; minDiff: number;
    // 当前外观是否来自小怪图集临时头像（真图集放回后为 false）
    tempArt: boolean;
    artHeight: number; footDrop: number; staticArt: boolean; artIndex: number;
    walkPhase: number;
    bar: Node; barFill: Graphics; barLabel: Label; barW: number; barH: number;
    slowUntil: number; frostAt: number;
    ultSlowUntil: number; ultSlowRatio: number;
    // 下次啃咬时刻（clock，毫秒）；0 表示尚未贴线
    biteAt: number;
    // 入场保护：出生后先淡入，满时长且进入可视区前不结算伤害/啃咬
    spawnAt: number; spawnGuard: number; spawning: boolean;
}
interface BladeWave {
    node: Node; x: number; y: number; vx: number; vy: number; angle: number;
    life: number; pierce: number; bossDamage: number; damage: number;
    // 复用池：sprite 用于回收后重新指定贴图，不重复创建节点
    sprite: Sprite;
    // 上一帧逻辑位置：命中判定用扫掠线段，避免高速/掉帧时穿怪漏判
    prevX: number; prevY: number;
    hitMonsters: Set<Monster>; hitBosses: Set<Boss>;
    // 控制流「霜附·弹射」：命中减速目标且穿透耗尽后再飞向一个新目标，只触发一次
    bounces: number;
    // 本次刀光最近一次命中的目标是否处于减速状态（霜附·弹射的触发条件）
    lastHitSlowed: boolean;
    // 圣剑：使用同一套飞行/旋转，但伤害与减速独立结算，不吃穿透衰减与流派卡效果
    holy?: boolean;
}
// 圣剑命中后的火星
interface Spark { x: number; y: number; vx: number; vy: number; life: number; maxLife: number; size: number; color: string; }
interface Chest { node: Node; x: number; y: number; age: number; tier: BossTier; }
interface FloatText { node: Node; label: Label; x: number; y: number; life: number; maxLife: number; opacity: UIOpacity; }
interface Shock { node: Node; g: Graphics; r: number; maxR: number; life: number; maxLife: number; color: string; }
interface FxPulse {
    node: Node; life: number; maxLife: number;
    // 与刀光一致：从人物位置沿当前出手角直线飞行，贴图朝向在生成时一次算好
    x: number; y: number; vx: number; vy: number; angle: number;
}
// 原地死亡动画：播完图集里的死亡帧后淡出销毁，不做位移
interface DeathAnim {
    node: Node; sprite: Sprite; frames: SpriteFrame[];
    idx: number; timer: number; interval: number;
    elapsed: number; total: number; fadeDur: number;
    tilt: number; baseY: number; sink: number;
    // 普通小怪结束后把节点回收进怪物节点池；首领等特殊节点仍按原逻辑销毁
    poolable: boolean;
}
interface Blood { x: number; y: number; vx: number; vy: number; life: number; }

// ===== 2D 假布娃娃（死亡时物理散落）=====
interface RagdollPiece {
    node: Node;
    rigid: RigidBody2D;
    col: BoxCollider2D;
    width: number;
    height: number;
}
interface Ragdoll {
    pieces: RagdollPiece[];
    joints: HingeJoint2D[];
    elapsed: number;
    total: number;
    fadeDur: number;
    baseX: number;
    baseY: number;
    floorY: number;
    leftX: number;
    rightX: number;
}

const BATTLE_ITEM_SIGILS: Record<string, SigilKind> = {
    fang: 'arrow', edge: 'sword', blood: 'shield', wisdom: 'book',
};

const K = 1.85; // 原版按 ~390px 宽手机画布设计，换算到 720 设计宽度
const GROUND_Y = 54; // 人物与数值行同高，圆环下沿贴在底部收边上方
// 血量与刀光伤害：难度每升一档 ×1.096（500 档约为 1 档的 7e19 倍，
// 与满觉醒玩家血量 ~1e20 同量级；刀光伤害同乘该倍率，保证击杀节奏不被拉爆）
const DIFF_GROWTH = 1.096;
// 接触伤害：每档 ×1.09，与血量曲线解耦（500 档对满觉醒玩家仍有威胁）
const DIFF_ATK_GROWTH = 1.09;
// 每档存活时长（秒）：15 秒/档时 500 档约 125 分钟
const DIFF_SECONDS_PER_LEVEL = 15;
// 刀光基础单次伤害（暴击时整体替换为暴击倍率，见 critDamageNow）
const BLADE_HIT_DAMAGE = 1;
// 圣剑（原「大招」）：沿刀光轨迹飞行，命中目标造成「刀光单次伤害 × 此倍率」，独立结算
const ULT_DAMAGE_MULT = 5;
// 圣剑纯冷却自动释放：4.0 秒
const ULT_COOLDOWN_MS = 4000;
// 战意（原「狂暴」）：持续 7 秒；结束时再进入 7 秒冷却，避免与持续时间重叠导致常驻
const RAGE_COOLDOWN_MS = 7000;
const RAGE_DURATION_MS = 7000;
const RAGE_HASTE_MULT = 1.5;
const RAGE_DAMAGE_MULT = 1.5;
// 技能按钮内部几何（基准 88）：图标直径 / 图标圆心相对按钮中心的下移量 / 冷却环与图标边缘的固定内边距
const SKILL_ICON_D = 75;
const SKILL_ICON_CY = -3;
const SKILL_RING_PAD = 6;
// ===== 武器视觉基准：刀光 / 圣剑 / 战意共用同一把武器的长度与锚点 =====
// 刀身可视长度（刀光贴图基准）；旋转与缩放都绕锚点进行
const WEAPON_LEN = 91 * K;
// 锚点比例：0.5 表示以刀身中点为旋转中心，0 表示刀柄
const WEAPON_ANCHOR_Y = 0.5;
// 三者尺寸全部由 weaponLen 推导，不再各写一套硬编码
const SAINT_SCALE = 150 / 91;        // 圣剑飞行体 = 武器长度 × 1.65
const SAINT_BURST_SCALE = 210 / 91;  // 圣剑命中爆点 = 武器长度 × 2.31
const INTENT_SCALE = 220 / 91;       // 战意 = 武器长度 × 2.42
// 广告复活清怪半径：按短边 40% 计算，720 宽下约 288px
const REVIVE_CLEAR_RATIO = 0.4;
// 接触伤害单次上限：以该怪物自身攻击为基准（×1.5），不改怪物攻击数值
const CONTACT_CAP_MULT = 1.5;
// 单次接触伤害硬上限：不超过玩家当前血量的 35%，保证从满血起至少能挨三下
const CONTACT_HP_CAP_RATIO = 0.35;
// 啃咬：贴到栅栏/底线后每 1200ms 咬一次；咬之前 250ms 挤压前摇，不再持续掉血
const BITE_INTERVAL_MS = 1200;
const BITE_WINDUP_MS = 250;
// 入场保护：出生后先淡入；满保护时长且真正进入可视区后，才恢复伤害/控制/攻击
const SPAWN_GUARD_MOB_MS = 500;
const SPAWN_GUARD_ELITE_MS = 800;
const SPAWN_ALPHA_MIN = 120;
// 战斗区顶部不可见边界：位于顶部 HUD 战旗下沿（遮住 114px）再往下 20px
const HUD_BANNER_BLOCK_H = 114;
const BATTLE_TOP_GAP = 20;
// 玩家最大生命随局内等级成长：每级 +8%，每满 5 级额外 +5%
const HP_GROWTH_PER_LEVEL = 0.08;
const HP_GROWTH_BONUS_PER_5 = 0.05;
// 圣剑视觉时长倍率：爆点整体延长 60%（只影响特效停留，不改伤害/冷却）
const ULT_FX_TIME_SCALE = 1.6;
// ===== 性能上限与对象池 =====
// 同屏小怪硬上限：任何倍速都受此约束
const MOB_HARD_CAP = 80;
// 开局缓冲：前 3 档出怪间隔拉长、同屏上限压到约 25；第 4 档起线性回落，8 档完全恢复
const EARLY_SPAWN_DIFF = 3;
const EARLY_SPAWN_CAP = 25;
const EARLY_SPAWN_INTERVAL_MULT = 2.5;
const EARLY_SPAWN_RECOVER_DIFF = 8;
// 单帧补怪上限：常规档 4 只，避免一帧把同屏堆满
const SPAWN_BURST_NORMAL = 4;
// 刀光活动上限：超高攻速/多刀光时丢最老的一道，其余节点回池复用
const WAVE_ACTIVE_MAX = 128;
// 伤害飘字并发上限
const FLOAT_MAX = 48;
// 血粒子并发上限
const BLOOD_MAX = 120;
// 死亡动画并发上限：大招清屏/M 档集中死亡时只保留最近一批
const DEATH_ANIM_MAX = 24;
// 宝箱飘落并发上限
const CHEST_MAX = 8;
const RAGDOLL_MAX = 12;
// 小怪节点池上限（复用死亡后回收的怪物节点）
const MOB_NODE_POOL_MAX = 80;

// ===== 普通小怪行为（复用现有图集，只靠色调/体型区分，不加新素材）=====
// 解锁难度统一读 GD.MOB_BEHAVIOR_DEFS 里的 minDiff（冲撞 5、射手 10、分裂 20）
// 每种行为在普通怪里的占比上限 25%
const MOB_BEHAVIOR_CAP = 0.25;
// 色调：冲撞偏暖红、射手偏冷蓝、分裂偏绿；体型只做轻微差异
const MOB_BEHAVIOR_TINT: Record<MobBehavior, string> = {
    charger: '#FFB49A', shooter: '#AFC6FF', splitter: '#A8F0B0',
};
const MOB_BEHAVIOR_SCALE: Record<MobBehavior, number> = { charger: 1.08, shooter: 0.92, splitter: 1 };
// 冲撞兵：进 150px 预备 420ms（停步+压扁），随后 340ms 以 4.5 倍速冲刺，撞栅栏后停顿 650ms 回气
const CHARGE_TRIGGER_DIST = 150;
const CHARGE_WINDUP_MS = 420;
const CHARGE_DASH_MS = 340;
const CHARGE_DASH_SPEED = 4.5;
const CHARGE_RECOVER_MS = 650;
// 远程射手：停在栅栏上方 92px，每 2000ms 吐一颗慢速弹丸
const SHOOTER_STANDOFF = 92;
const SHOOTER_INTERVAL_MS = 2000;
// 分裂体：死亡分裂 2 只，体积 62%、血量 32%，不再二次分裂
const SPLIT_CHILD_SCALE = 0.62;
const SPLIT_CHILD_HP = 0.32;
// 弹丸：慢速、可被刀光打掉、同屏最多 30 颗，节点全部走对象池
const PROJ_SPEED = 240;
const PROJ_HARD_CAP = 30;
const PROJ_HIT_R = 26;
// 分离网格边长：不小于最大分离距离（最大体型约 173px，两两 minD≈156），
// 保证只查 3×3 相邻格也能覆盖原 O(n²) 版本会处理的所有配对
const SEPARATE_CELL = 160;
// 纵向最小间距比例：横向重叠时补一点纵向错位，避免多怪完全叠在同一 y
const SEPARATE_VERTICAL_RATIO = 0.12;
// 倍速：只加快怪物刷新与运动，不改变玩家技能、战斗计时和同屏上限
const SPEED_TIERS = [1, 2, 3];
const SPEED_LABELS = ['×1', '×2', '×3'];
// 两侧暗黑边框宽度：怪物活动范围限制在这条通道内，永远不压边框
const LANE_MARGIN = 30;

// 底部收边高度：比两侧 40px 风格边框更窄，不占太多屏高
const BOTTOM_RAIL_H = 26;
// 底部战斗区基础上抬量；人物、血环和技能与属性面板的实际间距由 battleStageLift() 统一计算。
const BATTLE_BOTTOM_LIFT = 28;

// 主角立绘高度：战斗内体型只比普通小怪大一点点（立绘留白少，数值需小于怪物节点尺寸）
const HERO_HEIGHT = 100;
const HERO_ART_BASE = 170; // 立绘原始基准高度
const HERO_RATIO = HERO_HEIGHT / HERO_ART_BASE;
const HERO_RING_R = Math.round(88 * HERO_RATIO); // 圆环半径：贴近头像呼吸光圈，不留白
const HERO_RING_CY = Math.round(56 * HERO_RATIO); // 圆环圆心上移量（整体继续上移）
const HERO_RING_LW_GLOW = Math.round(34 * HERO_RATIO); // 圆环辉光层线宽
const HERO_RING_LW_MID = Math.round(20 * HERO_RATIO); // 圆环中层线宽
const HERO_RING_LW_CORE = Math.max(6, Math.round(12 * HERO_RATIO)); // 圆环核心线宽

// 各皮肤立绘头部在图片中的纵向范围（0..1）：
// top/chin 用于计算缩放，hair 为实际最高发梢位置（定位头顶贴圆环内沿）
const SKIN_HEAD_CROP: Record<string, { top: number; chin: number; hair: number }> = {
    default: { top: 0.055, chin: 0.25, hair: 0.098 },
    gapblade: { top: 0.12, chin: 0.29, hair: 0.135 },
    stormtongue: { top: 0.17, chin: 0.355, hair: 0.165 },
    bloodbind: { top: 0.18, chin: 0.35, hair: 0.155 },
    ashcrown: { top: 0.235, chin: 0.415, hair: 0.222 },
};

// 新普通小怪单帧 256×256，站立脚底基线约在 y=208（旧图集备用帧仍按此换算）

// 三套新小怪行走图：单帧 128×128，脚底距格底 8px（基线 y=120），内容高约 108。
// 老 goblin 图集内容高约 164/256=64%，这里用 0.76 缩放到同视觉高度。
const MOB_ART_SCALE = 0.76;
// 脚底基线统一取自 mob_walk_4dir_batch2.json：16 套的 footY/cell 均为 0.96875
// （normal 124/128、elite 279/288、boss 465/480、super 744/768），
// 精灵中心需上移 (0.96875-0.5) 倍格高，脚底才正好落在节点原点。
const MOB_FOOT_ANCHOR = 0.46875;
// 出怪按累计击杀分档：BOSS/超级档只保留 golem、dragon 两套高压怪；
// 其余首领图集文件保留（图鉴临时头像/后续首领形象用），但不再参与普通出怪
const MOB_TIER_SETS: Record<string, string[]> = {
    normal: ['bogfin', 'gargoyle', 'embergrunt', 'gravewretch', 'cinderling', 'skel'],
    elite: ['cinderwarlord', 'graveknight', 'molten', 'duskfang', 'rimebrute'],
    boss: ['golem'],
    super: ['dragon'],
};
const MOB_TIER_KILLS: Record<string, number> = { normal: 0, elite: 1000, boss: 2000, super: 3000 };
// 普通档按怪种固定外观，保持体型与速度的观感一致；其余普通图集按比例混入
const MOB_NORMAL_BY_KIND: Record<string, string> = { normal: 'embergrunt', fast: 'bogfin', tank: 'gargoyle' };
// 普通档接入全部 6 套小怪图：35% 概率从整个普通池抽取，其余保持按怪种固定外观
const MOB_NORMAL_EXTRA_RATE = 0.35;
// 档位权重：解锁后按权重抽取，保证普通档仍是主力
const MOB_TIER_WEIGHT: Record<string, number> = { normal: 6, elite: 3, boss: 2, super: 1 };
// 档位体型倍率（只改切图尺寸，不改血量/速度逻辑）
const MOB_TIER_SCALE: Record<string, number> = { normal: 1, elite: 1.15, boss: 1.28, super: 1.42 };
// 暗黑立绘的视觉高度：保持原档位的压迫感，但不把 2:3 竖图压进旧方形格。
const DARK_MOB_HEIGHT: Record<string, number> = { normal: 82, elite: 112, boss: 145, super: 178 };
// 档位数值成长：与首领 8/32/120 的血量几何倍率对齐，普通怪走基础曲线
const MOB_TIER_HP: Record<string, number> = { normal: 1, elite: 8, boss: 32, super: 120 };
// 攻击按 2 倍几何递增；移速不参与档位放大
const MOB_TIER_ATK: Record<string, number> = { normal: 1, elite: 2, boss: 4, super: 8 };

// 图集缺图占位配色：BOSS/精英重画期间用几何身体兜底，按档位换色
const PLACEHOLDER_BODY: Record<string, { body: string; line: string; eye: string }> = {
    normal: { body: '#333940', line: '#7A8792', eye: '#FFB347' },
    elite: { body: '#3B3122', line: '#C9A227', eye: '#FFD36B' },
    boss: { body: '#3A2418', line: '#FF8A3D', eye: '#FFE0A3' },
    big: { body: '#3A2418', line: '#FF8A3D', eye: '#FFE0A3' },
    super: { body: '#3A1512', line: '#FF3B2F', eye: '#FFD36B' },
};
// 临时首领头像的档位染色：精英不染，大 BOSS 轻橙，超级 BOSS 轻红
const BOSS_TEMP_TINT: Record<string, string> = {
    elite: '#FFFFFF', big: '#FFD2B0', super: '#FFB3AD',
};

// 各皮肤刀光的原始亮弧方向与离心距离不同，分别校正到飞行前端
// 难度每 100 级切换一套战场底图与火星颜色
const BG_THEMES = [
    { key: 'bg/battle', ember: '#FF6B35' },
    { key: 'bg/battle_cold', ember: '#8FC8FF' },
    { key: 'bg/battle_toxic', ember: '#9BFF6B' },
    { key: 'bg/battle_blood', ember: '#FF8BD0' },
    { key: 'bg/battle_gold', ember: '#FFD36B' },
];

// rotation = 该皮肤刀光贴图里弧口朝向（弧度，x 轴正向为 0，逆时针为正）。
// 飞行时 node.angle = 飞行方向 - 弧口朝向，保证弧口始终对准飞行方向。
const SKIN_SLASH_ALIGN: Record<string, { rotation: number; offset: number }> = {
    default: { rotation: 1.305, offset: 22 },     // 弧口朝上（略偏右）
    gapblade: { rotation: 0.402, offset: 18 },    // 弧口朝右偏上
    stormtongue: { rotation: -0.243, offset: 18 }, // 弧口朝右偏下
    bloodbind: { rotation: 0.0, offset: 16 },     // 弧口朝正右
    ashcrown: { rotation: 2.417, offset: 18 },    // 弧口朝左上
};

// 大招贴图可见内容框（PNG 左上角坐标，alpha > 8）：用于去掉透明边后居中
const ULT_ICON_TRIM: Record<string, [number, number, number, number]> = {
    default: [12, 4, 670, 660],
    gapblade: [46, 45, 569, 624],
    stormtongue: [26, 37, 648, 594],
    bloodbind: [12, 26, 661, 630],
    ashcrown: [0, 10, 704, 694],
};
// 狂暴贴图可见内容框（fx_rage*.png，448×448）：同样去透明边后铺满圆形按钮
const RAGE_ICON_TRIM: Record<string, [number, number, number, number]> = {
    default: [0, 0, 448, 448],
    gapblade: [0, 45, 448, 403],
    stormtongue: [0, 0, 448, 448],
    bloodbind: [59, 54, 350, 332],
    ashcrown: [0, 0, 448, 427],
};

export class Battle {
    private layer: Node;
    private bgLayer: Node;
    // 边框装饰层：位于背景之上、世界/技能特效之下
    private railLayer: Node;
    private world: Node;
    private fxBack: Node;
    private waveLayer: Node;
    private monsterLayer: Node;
    // 射手弹丸层：压在栅栏之上、刀光之下，方便刀光拦截
    private projectileLayer: Node;
    private projectiles: MobProjectile[] = [];
    private projectilePool: Node[] = [];
    private frostG: Graphics | null = null;
    private bossLayer: Node;
    private fenceNode: Node;
    private fenceY = 0;
    // 栅栏栏体上沿（怪物/首领的停步基准 = 上沿再留 2px）
    private fenceTopY = 0;
    private pickupLayer: Node;
    private playerNode: Node;
    private playerSprite: Sprite;
    private rangeG: Graphics;
    private fxFront: Node;
    private skillFxLayer: Node;
    private barLayer: Node;
    private bloodG: Graphics;
    private sparkG: Graphics;
    private fireG: Graphics;
    private floorG: Graphics | null = null;
    private bgTheme = -1;
    private bgEmber = '#FF6B35';
    private hitGlowNode: Node;
    private hitGlowOp: UIOpacity;
    private hitGlow = 0;
    private hud: Node;
    private modal: Node;

    public W = 720;
    public H = 1280;

    private clock = 0;
    // 真实时间：UI 呼吸/脉冲等不受倍速影响
    private realClock = 0;
    private paused = false;
    private ended = false;
    private pauseOverlay: Node | null = null;

    private player = { x: 0, y: 0 };
    private worldW = 0;
    private worldH = 0;
    private cam = { x: 0, y: 0 };

    private monsters: Monster[] = [];
    private bosses: Boss[] = [];
    private bladeWaves: BladeWave[] = [];
    // 对象池：节点回收后不销毁，下次发射/刷怪直接复用
    private wavePool: { node: Node; sprite: Sprite }[] = [];
    private floatPool: FloatText[] = [];
    private mobNodePool: { node: Node; sprite: Sprite }[] = [];
    private bloodPool: Blood[] = [];
    // 刀光链：错峰待发射队列
    private pendingShots: {
        delay: number; damage: number; bossDamage: number; lane: number;
        // shotIdx = 本轮第几道；claimed 为整轮共享的目标锁
        shotIdx: number;
        claimed: Set<Monster | Boss>;
    }[] = [];
    private sparks: Spark[] = [];
    private chests: Chest[] = [];
    private floats: FloatText[] = [];
    private shocks: Shock[] = [];
    private fxPulses: FxPulse[] = [];
    private fxMat: Material | null = null;
    private deathAnims: DeathAnim[] = [];
    private ragdolls: Ragdoll[] = [];
    private bloods: Blood[] = [];

    private gruntFrames: SpriteFrame[] = [];
    private eliteFrames: Record<string, SpriteFrame[]> = {};
    private mobFrames: Record<string, SpriteFrame[]> = {};
    private darkFrames: SpriteFrame[] = [];

    private bricks = 0;
    // 单局首次达到 30 杀时只触发一次慢动作
    private runSlowMoDone = false;
    private surviveTime = 0;
    private difficulty = 0;
    private lastWaveIndex = 0;
    private spawnTimer = 0;
    // 动态出怪节奏：0=原节奏，1=最快（间隔约缩短一半），平滑增减
    private spawnBoost = 0;
    // 本局倍速档位：0/1/2 对应 ×1/×2/×3
    private speedIdx = 0;
    private get speedMult(): number {
        return SPEED_TIERS[this.speedIdx] || 1;
    }
    private lastKillAt = -1;
    private emptySince = -1;
    private attackTimer = 0;
    private slowMotionUntil = -1;

    private playerHP = 100;
    private maxHPBonus = 0;
    private hpGrowthCounter = 0;
    private skinBonus: GD.SkinStats = GD.aggregateSkinStats(['default']);
    private contactInvulnUntil = 0;

    // 战意（原「狂暴」）主动技能：不再靠击杀蓄怒，纯冷却自动释放，CD 由 HUD 小按钮展示
    private rageMode = false;
    // 天赋生存线：免死符剩余次数、开局护盾截止时刻；构筑线：本局重抽次数
    private reviveLeft = 0;
    private shieldUntil = 0;
    private runRerolls = 0;
    // 广告复活：每局一次，与免死符次数独立
    private reviveAdUsed = false;
    private revivePrompt: Node | null = null;
    private reviveAdLoading = false;
    private rageTimeLeft = 0;
    private rageCooldownUntil = 0;

    // 圣剑（原「大招」）：纯冷却自动释放，不再积攒能量
    private ultCooldownUntil = 0;
    private _lastUltKey = '';
    // 圣剑命中后的局部炸开（放大渐隐，仅视觉；伤害已由飞行体命中结算）
    private ultBurst: {
        node: Node; op: UIOpacity; life: number; maxLife: number; spin: number; angle: number;
    } | null = null;
    // 最近一次刀光的出手角：战意特效复用同一出手方向，保证轨迹与刀光一致
    private lastWaveAngle = Math.PI / 2;
    private runLevel = 1;
    private runXP = 0;
    // 局内金币：用于本局三选一刷新；累计获得量在关卡结束时按 1:1 转为军资。
    private runCoins = 0;
    private runCoinsEarned = 0;
    private runCoinFraction = 0;
    // 本局特训从永久存档等级起步，升级只消耗本局金币，不写回存档。
    private runAccountLevel = Math.max(1, Math.min(ACCOUNT_LEVEL_MAX, Math.floor(save.accountLevel) || 1));
    // 特训只有装在 skillSlots 里才生效：未装的一律为 0
    private runStatLevels: Record<AccountStatKey, number> = ((): Record<AccountStatKey, number> => {
        const equipped = new Set<string>();
        for (const k of save.skillSlots) if (k) equipped.add(k);
        const out: Record<string, number> = {};
        for (const def of ACCOUNT_STAT_DEFS) out[def.key] = equipped.has(def.key) ? getAccountStatLevel(def.key) : 0;
        return out as Record<AccountStatKey, number>;
    })();
    // 宠物装配 buff：从 petSlots 计算，不碰核心公式，只加独立叠加层
    private petBuff = this.computePetBuffs();

    private computePetBuffs(): { hpPct: number; atkPct: number; hastePct: number; critRateAdd: number; coinPerSec: number; reflectRate: number; slowChance: number } {
        const out = { hpPct: 0, atkPct: 0, hastePct: 0, critRateAdd: 0, coinPerSec: 0, reflectRate: 0, slowChance: 0 };
        const keys = new Set(save.petSlots.filter(k => !!k) as string[]);
        if (keys.size === 0) return out;
        for (const def of PET_DEFS) {
            if (!keys.has(def.key)) continue;
            const lv = getPetLevel(def.key);
            if (!(lv > 0)) continue;
            const pctLv = 1 + (lv - 1) * 0.25; // Lv1 基础，每级 +25% 效果
            switch (def.role) {
                case '生命护盾': out.hpPct += 0.05 * pctLv; break;
                case '前排护卫': out.hpPct += 0.03 * pctLv; break;
                case '追踪猎杀': out.atkPct += 0.05 * pctLv; break;
                case '暴击爆发': out.critRateAdd += 0.03 * pctLv; break;
                case '攻速强化': out.hastePct += 0.08 * pctLv; break;
                case '军资收益': out.coinPerSec += 0.3 * pctLv; break;
                case '寻宝资源': out.coinPerSec += 0.2 * pctLv; break;
                case '辅助型': out.atkPct += 0.02 * pctLv; out.hpPct += 0.02 * pctLv; break;
                case '承伤反伤': out.reflectRate += 0.08 * pctLv; break;
                case '减速控制': out.slowChance += 0.10 * pctLv; break;
                default: break;
            }
        }
        return out;
    }

    // ===== 局内成长层（方案 A 幸存者化）=====
    // 局内卡等级：击杀升级后三选一累加，续战快照会原样保存
    private cardLv: Record<string, number> = {};
    // 本局倾向流派：三选一里固定 2 张来自该流派
    private focusSchool: GD.School = 'swarm';
    // 待选卡次数：一次经验结算可能连续跨越多个等级
    private cardPicks = 0;
    private cardPanel: Node | null = null;
    // 局内饰品：等级、获得顺序与待开启掉落；cardPanel 也复用为饰品选择遮罩
    private itemLv: Record<string, number> = {};
    private itemOrder: string[] = [];
    private itemPicks = 0;
    private growthPanel: Node | null = null;
    private trainingHud: Node | null = null;
    private trainingFeedbackLabel: Label | null = null;
    private runSpecialKills = 0;
    private runEliteKills = 0;
    private runRageKills = 0;
    // 真实击杀数：成就/排行榜/结算用它，bricks 只作军资计数，避免碎骨之握放大口径
    private runRawKills = 0;
    // 展示用累计战功：按「本次伤害 / 同档小怪基准血量 × 难度权重」累加，只增不减
    private runMerit = 0;
    // 本局已入账军资（边打边入账，按差额补记，避免暂停/退出/切后台丢失）
    private runGoldCredited = 0;
    // 续战自带的「已结算」标记：同一场战斗续战再死亡时不再重复入榜 / 计场次
    private runSettled = false;
    // ===== 成就判定事实（结算时随 BattleResult 一起交给成就系统）=====
    private runReviveUsed = 0;        // 本局复活次数（免死符 + 广告）
    private runAdReviveBossKill = false; // 广告复活后反杀过 BOSS
    private runLowHpBossKill = false;    // 残血 1% 时反杀过 BOSS
    private runTimeCredited = 0;         // 已计入累计游玩时长的秒数
    // 续战战局沿用原固定出怪节奏，不启用动态加速
    private resumedRun = false;
    private snapAcc = 0;
    private goldSaveTimer = 0;
    // 固定关卡：波次状态全部留在本局内存，不写旧模式续战快照
    private stageWaveIndex = 0;
    private stagePending = 0;
    private stageSpawnTimer = 0;
    private stageIntermission = 0;
    private stageBossSpawned = false;
    private stageElapsed = 0;
    // 本局每 10 波宝箱已领取节点，防止同一波重复领取
    private claimedWaveChests = new Set<number>();

    private shake = 0;
    private avatarNode: Node | null = null;
    private avatarGlowOp: UIOpacity | null = null;
    private playerFlashOp: UIOpacity | null = null;
    private flashUltMs = 0;
    private flashRageMs = 0;
    // 血量告急提示：本局只触发一次，计时用于淡入/停留/淡出
    private hpWarnShown = false;
    private hpWarnT = -1;
    private skillPulse = 0;
    private hudRefs: any = {};
    // 技能按钮整体缩放：按屏幕宽度等比缩放，窄屏不互相压住
    private skillUiScale = 1;
    // 技能按钮内部几何：以按钮实际尺寸算出的 k 为准，图标与冷却环共用同一套坐标
    private skillBtnK = 1;
    private skillRingR = 0;
    private saveTipNode: Node | null = null;
    constructor(
        root: Node,
        private assets: Record<string, SpriteFrame>,
        private onEnd: (r: BattleResult) => void,
        private onExit: () => void,
        private heroEffect: EffectAsset | null = null,
        private fxEffect: EffectAsset | null = null,
        private stageConfig: StageBattleConfig,
    ) {
        const vs = view.getVisibleSize();
        this.W = vs.width;
        this.H = vs.height;
        this.layer = mkNode(root, 'Battle', 0, 0, this.W, this.H);
        this.bgLayer = mkNode(this.layer, 'Bg', 0, 0, this.W, this.H);
        // 底部/两侧边框压在世界与技能特效之下，刀光可以从边框上沿通过
        this.railLayer = mkNode(this.layer, 'RailLayer', 0, 0, this.W, this.H);
        this.world = mkNode(this.layer, 'World', 0, 0, this.W, this.H);
        this.buildCave();
        this.fxBack = mkNode(this.world, 'FxBack');
        this.pickupLayer = mkNode(this.world, 'Pickups');
        // 贴地霜冻层：压在怪物下方，一只怪一个椭圆，整层共用一个 Graphics
        const frostNode = mkNode(this.world, 'FrostGround');
        this.frostG = frostNode.addComponent(Graphics);
        this.monsterLayer = mkNode(this.world, 'Monsters');
        this.bossLayer = mkNode(this.world, 'Bosses');
        // 底部链条牢笼栅栏：压在所有怪物之上，怪只能隔着栅栏攻击
        this.fenceNode = mkNode(this.world, 'Fence');
        this.fenceY = GROUND_Y + BATTLE_BOTTOM_LIFT + 58 * K + this.battleStageLift();
        this.drawFence();
        // 按需求隐藏底部栅栏外观；fenceTopY 仍作为怪物停步与攻击距离基准。
        this.fenceNode.active = false;
        // 弹丸层：在栅栏之上、刀光之下，刀光可以正常拦截
        this.projectileLayer = mkNode(this.world, 'Projectiles');
        // 普通刀光 Wave 层：压在底部栅栏之上，贴近底部释放的刀光不会被栅栏遮住
        this.waveLayer = mkNode(this.world, 'Waves');
        this.fxFront = mkNode(this.world, 'FxFront');
        this.playerNode = mkNode(this.world, 'Player');
        // 技能特效独立层：狂暴飞行与终极刀光都盖在人物和怪物之上
        this.skillFxLayer = mkNode(this.world, 'SkillFx');
        // 人物背后的暖色光晕，增强底部站位的存在感（随立绘等比收缩）
        const auraSize = Math.round(260 * HERO_RATIO);
        const auraNode = mkNode(this.playerNode, 'Aura', 0, Math.round(30 * HERO_RATIO), auraSize, auraSize);
        const ag = auraNode.addComponent(Graphics);
        for (const [rad, alpha] of [[120, 7], [98, 11], [76, 15]] as [number, number][]) {
            ag.fillColor = hex('#FFB347', alpha);
            ag.circle(0, 0, Math.round(rad * HERO_RATIO));
            ag.fill();
        }
        auraNode.setSiblingIndex(0);

        // 普通小怪：2048×1280，8 列 × 5 行；待机/行走/攻击/受击/死亡各 8 帧
        this.gruntFrames = sliceAtlas(this.sf('atlas/goblin_grunt'), 8, 5);
        // 16 套怪物行走图：全部 3 列 × 4 行（down/left/right/up），只有行走段；
        // 实测有瑕疵的朝向行不参与切图，出场统一取 down 行（#0-2）
        for (const k of Object.keys(MOB_TIER_SETS).reduce<string[]>((a, t) => a.concat(MOB_TIER_SETS[t]), [])) {
            this.mobFrames[k] = sliceAtlas(this.sf(`atlas/mob_${k}`), 3, 4);
        }
        for (const k of ['oathburn', 'gapblade', 'stormtongue', 'bloodbind', 'ashcrown']) {
            this.eliteFrames[k] = sliceAtlas(this.sf(`atlas/${k}`), 5, 4);
        }
        this.darkFrames = sliceDarkMonsters(this.sf('atlas/dark_monsters'));

        const skin = save.skins.selected;
        // 战斗内主角：直接显示当前皮肤立绘，整身收在血量/怒气圆环内；缺图时回退默认皮肤
        const AVATAR_D = 94;
        // 技能脉动光晕（在头像底下，平时透明）
        const glow = mkNode(this.playerNode, 'AvatarGlow', 0, HERO_RING_CY, AVATAR_D + 12, AVATAR_D + 12);
        const gg = glow.addComponent(Graphics);
        gg.lineWidth = 3;
        gg.strokeColor = hex('#FFC857', 210);
        gg.circle(0, 0, AVATAR_D / 2 + 2);
        gg.stroke();
        this.avatarGlowOp = glow.addComponent(UIOpacity);
        this.avatarGlowOp.opacity = 0;

        const avatar = mkNode(this.playerNode, 'Avatar', 0, HERO_RING_CY, AVATAR_D, AVATAR_D);
        const avatarMask = avatar.addComponent(Mask);
        avatarMask.type = Mask.Type.GRAPHICS_ELLIPSE;
        this.avatarNode = avatar;
        // 当前皮肤立绘只取头部：头顶到下巴约占圆环内高六成半，脸完整、左右居中
        const portrait = this.sf(`skin/${skin}`) || this.sf('skin/default');
        const iw = portrait && portrait.rect.width > 0 ? portrait.rect.width : 750;
        const ih = portrait && portrait.rect.height > 0 ? portrait.rect.height : 1000;
        const crop = SKIN_HEAD_CROP[skin] || SKIN_HEAD_CROP.default;
        const headFrac = Math.max(0.08, crop.chin - crop.top);
        const headPx = AVATAR_D * 0.65;
        const scale = headPx / (ih * headFrac);
        const pw = Math.round(iw * scale);
        const ph = Math.round(ih * scale);
        // 按实际最高发梢定位：头顶距圆环内沿留 3px；本次只把人物图下移 2px（遮罩/圆环不动），
        // 下移会增大头顶余量（3→5px），不会裁到发梢，先做小步供确认
        const portraitY = Math.round(AVATAR_D / 2 - 3 - ph * (0.5 - crop.hair)) - 2;
        // 不再套柔边/暗角材质：圆内只保留人物图本身，避免半透明重影
        this.playerSprite = mkSprite(avatar, portrait, 0, portraitY, pw, ph);
        // 本体短闪层：只在头像遮罩内叠白，亮一下后回落，不闪全屏
        const flash = mkNode(avatar, 'AvatarFlash', 0, 0, AVATAR_D, AVATAR_D);
        const fg = flash.addComponent(Graphics);
        fg.fillColor = hex('#FFFFFF', 255);
        fg.circle(0, 0, AVATAR_D / 2 + 2);
        fg.fill();
        this.playerFlashOp = setOpacity(flash, 0);
        if (this.fxEffect) {
            this.fxMat = new Material();
            this.fxMat.initialize({ effectName: this.fxEffect.name });
        }
        this.rangeG = mkNode(this.world, 'Range').addComponent(Graphics);
        this.rangeG.node.active = false;

        this.barLayer = mkNode(this.world, 'Bars');
        this.bloodG = mkNode(this.fxFront, 'Blood').addComponent(Graphics);
        this.sparkG = mkNode(this.fxFront, 'Sparks').addComponent(Graphics);

        // 受击反馈：只在屏幕四周叠一圈柔和的暗红泛光，不闪白
        this.hitGlowNode = mkNode(this.layer, 'HitGlow', 0, 0, this.W, this.H);
        const hg = this.hitGlowNode.addComponent(Graphics);
        const edge = 120, rows = 10, band = edge / rows;
        for (let i = 0; i < rows; i++) {
            const t = i / (rows - 1);
            const a = Math.round(90 * Math.pow(1 - t, 2));
            hg.fillColor = hex('#7A0A0A', a);
            hg.rect(-this.W / 2, this.H / 2 - (i + 1) * band, this.W, band + 1);
            hg.fill();
            hg.rect(-this.W / 2, -this.H / 2 + i * band, this.W, band + 1);
            hg.fill();
            hg.rect(-this.W / 2 + i * band, -this.H / 2, band + 1, this.H);
            hg.fill();
            hg.rect(this.W / 2 - (i + 1) * band, -this.H / 2, band + 1, this.H);
            hg.fill();
        }
        this.hitGlowOp = setOpacity(this.hitGlowNode, 0);
        this.hud = mkNode(this.layer, 'Hud', 0, 0, this.W, this.H);
        this.modal = mkNode(this.layer, 'Modal', 0, 0, this.W, this.H);

        this.buildHud();
        this.startRun();
    }

    private sf(key: string): SpriteFrame | null {
        return this.assets[key] || null;
    }

    // ===== 缺图几何占位 =====
    // BOSS/怪物图集删除重画期间：用深色椭圆身体 + 描边 + 头部剪影兜底，
    // 保证敌人可见、可被击中；图集按原路径放回后自动切回贴图，无需改代码。
    private drawPlaceholderBody(body: Node, w: number, h: number, tier: string): void {
        let g = body.getComponent(Graphics);
        if (!g) g = body.addComponent(Graphics);
        g.enabled = true;
        g.clear();
        const style = PLACEHOLDER_BODY[tier] || PLACEHOLDER_BODY.normal;
        const bw = Math.max(6, w * 0.34);
        const bh = Math.max(6, h * 0.30);
        const cy = -h * 0.04;
        const lw = Math.max(2, w * 0.018);
        // 身体
        g.fillColor = hex(style.body, 238);
        g.ellipse(0, cy, bw, bh);
        g.fill();
        g.strokeColor = hex(style.line, 255);
        g.lineWidth = lw;
        g.ellipse(0, cy, bw, bh);
        g.stroke();
        // 头部
        const hr = Math.max(4, w * 0.17);
        const hy = cy + bh * 0.92;
        g.fillColor = hex(style.body, 238);
        g.circle(0, hy, hr);
        g.fill();
        g.strokeColor = hex(style.line, 255);
        g.lineWidth = lw;
        g.circle(0, hy, hr);
        g.stroke();
        // 双眼，小屏也能看清朝向
        g.fillColor = hex(style.eye, 255);
        const er = Math.max(1.2, hr * 0.14);
        g.circle(-hr * 0.38, hy + hr * 0.12, er);
        g.fill();
        g.circle(hr * 0.38, hy + hr * 0.12, er);
        g.fill();
        // 双角剪影
        g.strokeColor = hex(style.line, 255);
        g.lineWidth = Math.max(2, w * 0.014);
        g.moveTo(-hr * 0.62, hy + hr * 0.68);
        g.lineTo(-hr * 1.08, hy + hr * 1.45);
        g.stroke();
        g.moveTo(hr * 0.62, hy + hr * 0.68);
        g.lineTo(hr * 1.08, hy + hr * 1.45);
        g.stroke();
    }

    private clearPlaceholderBody(body: Node): void {
        const g = body.getComponent(Graphics);
        if (!g) return;
        g.clear();
        g.enabled = false;
    }

    destroy(): void {
        if (this.layer && this.layer.isValid) this.layer.destroy();
    }

    // ===== 战斗背景：程序绘制五档通道材质 + 两侧暗黑边框 =====
    private buildCave(): void {
        const W = this.W, H = this.H;
        this.floorG = mkNode(this.bgLayer, 'Floor').addComponent(Graphics);
        this.buildLaneRails();

        // 底部压暗，保证 HUD 与人物可读
        const scrim = mkNode(this.bgLayer, 'Scrim');
        const sgp = scrim.addComponent(Graphics);
        const scrimH = Math.round(H * 0.24), rows = 48;
        for (let i = 0; i < rows; i++) {
            const t = i / (rows - 1);
            sgp.fillColor = hex('#050403', Math.round(235 * Math.pow(1 - t, 1.9)));
            sgp.rect(-W / 2, -H / 2 + i * scrimH / rows, W, scrimH / rows + 1);
            sgp.fill();
        }

        const g = mkNode(this.bgLayer, 'Gradient').addComponent(Graphics);
        const bands = 96;
        const c0 = hex('#1a1410'), c1 = hex('#2a1a12'), c2 = hex('#0a0a0a');
        const veilA = 80;
        for (let i = 0; i < bands; i++) {
            const t = i / (bands - 1);
            const col = t < 0.6
                ? this.mixColor(c0, c1, t / 0.6, veilA)
                : this.mixColor(c1, c2, (t - 0.6) / 0.4, veilA);
            g.fillColor = col;
            g.rect(-W / 2, H / 2 - (i + 1) * H / bands, W, H / bands + 1);
            g.fill();
        }

        // 火光颗粒
        this.fireG = mkNode(this.bgLayer, 'Fire').addComponent(Graphics);

        // 世界地面网格
        const grid = mkNode(this.world, 'Grid').addComponent(Graphics);
        grid.strokeColor = hex('#FFFFFF', 10);
        grid.lineWidth = 1;
        const spacing = 90 * K;
        const gw = this.W * 2, gh = this.H * 1.6;
        for (let x = 0; x <= gw; x += spacing) { grid.moveTo(x, 0); grid.lineTo(x, gh); }
        for (let y = 0; y <= gh; y += spacing) { grid.moveTo(0, y); grid.lineTo(gw, y); }
        grid.stroke();

        this.applyBgTheme();
    }

    // 两侧窄边框：静态暗金铆钉，节点在 railLayer（世界层之下），刀光始终盖在边框上
    private buildLaneRails(): void {
        const W = this.W, H = this.H, M = LANE_MARGIN;
        const fg = mkNode(this.railLayer, 'LaneRails', 0, 0, W, H);
        for (const side of [-1, 1]) {
            const node = mkNode(fg, side < 0 ? 'RailL' : 'RailR', side * (W / 2 - M / 2), 0, M, H);
            this.drawSideRail(node.addComponent(Graphics), side, H, M);
        }
        const bh = BOTTOM_RAIL_H, bw = W - 2 * M;
        const bn = mkNode(fg, 'RailBottom', 0, -H / 2 + bh / 2, bw, bh);
        this.drawBottomRail(bn.addComponent(Graphics), bw, bh);
    }

    private drawSideRail(g: Graphics, side: number, H: number, M: number): void {
        const k = M / 40;
        const top = H / 2, bot = -H / 2;
        g.fillColor = hex('#06070A');
        g.rect(-M / 2, bot, M, H);
        g.fill();
        g.fillColor = hex('#22262E', 255);
        g.rect(-M * 0.14, bot, M * 0.32, H);
        g.fill();
        g.fillColor = hex('#000000', 210);
        g.rect(-M / 2, bot, M * 0.1, H);
        g.fill();
        const lineW = 2;
        const innerX = side < 0 ? M / 2 - lineW : -M / 2;
        g.fillColor = hex('#A17B36', 240);
        g.rect(innerX, bot, lineW, H);
        g.fill();
        g.fillColor = hex('#E4C079', 120);
        g.rect(side < 0 ? M / 2 - lineW - 1 : -M / 2 + lineW - 1, bot, 1, H);
        g.fill();
        for (let y = bot + 56; y < top - 40; y += 170) {
            g.fillColor = hex('#262B34');
            g.rect(-1.5, y, 3, 100 * k);
            g.fill();
        }
        for (let y = bot + 40; y < top - 40; y += 360) {
            this.drawBeastEmblem(g, y, M, 16 * k);
        }
    }

    // 侧边兽面徽记：铁箍横档 + 菱形金框 + 内部双角兽面 + 铆钉
    private drawBeastEmblem(g: Graphics, y: number, M: number, ch: number): void {
        const k = ch / 16;
        g.fillColor = hex('#2A2E36');
        g.rect(-M / 2, y - 4, M, 8);
        g.fill();
        g.fillColor = hex('#0B0C10');
        g.moveTo(0, y + 56 * k);
        g.lineTo(ch, y + 22 * k);
        g.lineTo(0, y - 12 * k);
        g.lineTo(-ch, y + 22 * k);
        g.close();
        g.fill();
        g.strokeColor = hex('#B08A44', 235);
        g.lineWidth = 1.6;
        g.moveTo(0, y + 56 * k);
        g.lineTo(ch, y + 22 * k);
        g.lineTo(0, y - 12 * k);
        g.lineTo(-ch, y + 22 * k);
        g.close();
        g.stroke();
        g.fillColor = hex('#8F6A2E', 200);
        g.moveTo(0, y + 40 * k);
        g.lineTo(6.5 * k, y + 22 * k);
        g.lineTo(0, y + 10 * k);
        g.lineTo(-6.5 * k, y + 22 * k);
        g.close();
        g.fill();
        g.fillColor = hex('#9AA1AE', 200);
        g.circle(-7 * k, y, 1.5);
        g.fill();
        g.circle(7 * k, y, 1.5);
        g.fill();
    }

    private drawBottomRail(g: Graphics, bw: number, bh: number): void {
        g.fillColor = hex('#06070A');
        g.rect(-bw / 2, -bh / 2, bw, bh);
        g.fill();
        g.fillColor = hex('#22262E', 255);
        g.rect(-bw / 2, -bh * 0.14, bw, bh * 0.32);
        g.fill();
        g.fillColor = hex('#000000', 210);
        g.rect(-bw / 2, -bh / 2, bw, bh * 0.12);
        g.fill();
        const lineW = 2;
        g.fillColor = hex('#A17B36', 240);
        g.rect(-bw / 2, bh / 2 - lineW, bw, lineW);
        g.fill();
        g.fillColor = hex('#E4C079', 120);
        g.rect(-bw / 2, bh / 2 - lineW - 1, bw, 1);
        g.fill();
        for (let x = -bw / 2 + 70; x < bw / 2 - 30; x += 360) {
            this.drawDiamondEmblemH(g, x, 11);
        }
    }

    private drawDiamondEmblemH(g: Graphics, x: number, ds: number): void {
        g.fillColor = hex('#0B0C10');
        g.moveTo(x, ds);
        g.lineTo(x + ds, 0);
        g.lineTo(x, -ds);
        g.lineTo(x - ds, 0);
        g.close();
        g.fill();
        g.strokeColor = hex('#B08A44', 235);
        g.lineWidth = 1.4;
        g.moveTo(x, ds);
        g.lineTo(x + ds, 0);
        g.lineTo(x, -ds);
        g.lineTo(x - ds, 0);
        g.close();
        g.stroke();
        g.fillColor = hex('#8F6A2E', 200);
        g.moveTo(x, ds * 0.55);
        g.lineTo(x + ds * 0.4, 0);
        g.lineTo(x, -ds * 0.55);
        g.lineTo(x - ds * 0.4, 0);
        g.close();
        g.fill();
        g.fillColor = hex('#9AA1AE', 200);
        g.circle(x - ds * 2.2, 0, 1.6);
        g.fill();
        g.circle(x + ds * 2.2, 0, 1.6);
        g.fill();
    }

    // 通道内可用横向范围：怪物贴图半宽超出通道时收拢到通道中线区域
    private clampToLane(x: number, bodyW: number): number {
        const laneHalf = Math.max(0, (this.W - LANE_MARGIN * 2) / 2);
        const half = Math.min(Math.max(0, bodyW) * 0.5, laneHalf);
        const left = LANE_MARGIN + half;
        const right = this.W - LANE_MARGIN - half;
        if (right <= left) return this.W / 2;
        return Math.max(left, Math.min(right, x));
    }

    // 难度每 100 级换一套背景：1-100 / 101-200 / …，超出后循环
    private applyBgTheme(): void {
        const lv = Math.max(1, this.difficulty);
        const idx = Math.floor((lv - 1) / 100) % BG_THEMES.length;
        if (idx === this.bgTheme) return;
        this.bgTheme = idx;
        this.bgEmber = BG_THEMES[idx].ember;
        this.drawFloorTheme(idx);
    }

    private drawFloorTheme(idx: number): void {
        if (!this.floorG) return;
        const g = this.floorG;
        const W = this.W, H = this.H;
        g.clear();
        const palettes = [
            { base: '#8a857c', line: '#5a554c', accent: '#a29a8c' }, // 石板路
            { base: '#9fb8c8', line: '#6a8a9a', accent: '#c8e0f0' }, // 冰面
            { base: '#6a8a7a', line: '#4a6a5a', accent: '#8aaa8a' }, // 河滩
            { base: '#7a5a4a', line: '#5a3a2a', accent: '#9a7a6a' }, // 泥地
            { base: '#3a3a3a', line: '#1a1a1a', accent: '#FFD36B' }, // 火山碎石
        ];
        const p = palettes[idx] || palettes[0];
        g.fillColor = hex(p.base);
        g.rect(-W / 2, -H / 2, W, H);
        g.fill();
        switch (idx) {
            case 0: this.drawStoneTexture(g, W, H, p); break;
            case 1: this.drawIceTexture(g, W, H, p); break;
            case 2: this.drawRiverTexture(g, W, H, p); break;
            case 3: this.drawMudTexture(g, W, H, p); break;
            case 4: this.drawVolcanicTexture(g, W, H, p); break;
        }
    }

    private drawStoneTexture(g: Graphics, W: number, H: number, p: { base: string; line: string; accent: string }): void {
        const size = 80;
        g.strokeColor = hex(p.line, 180);
        g.lineWidth = 3;
        for (let y = -H / 2; y < H / 2; y += size) {
            const row = Math.floor((y + H / 2) / size);
            const offset = (row % 2) * size / 2;
            for (let x = -W / 2 - size; x < W / 2 + size; x += size) {
                g.rect(x + offset, y, size, size);
            }
        }
        g.stroke();
    }

    private drawIceTexture(g: Graphics, W: number, H: number, p: { base: string; line: string; accent: string }): void {
        g.strokeColor = hex(p.accent, 120);
        g.lineWidth = 2;
        for (let i = 0; i < 40; i++) {
            const x = -W / 2 + Math.random() * W;
            const y = -H / 2 + Math.random() * H;
            g.moveTo(x, y);
            g.lineTo(x + (Math.random() - 0.5) * 120, y + (Math.random() - 0.5) * 120);
        }
        g.stroke();
        g.fillColor = hex('#FFFFFF', 30);
        for (let i = 0; i < 25; i++) {
            const x = -W / 2 + Math.random() * W;
            const y = -H / 2 + Math.random() * H;
            g.circle(x, y, 20 + Math.random() * 40);
            g.fill();
        }
    }

    private drawRiverTexture(g: Graphics, W: number, H: number, p: { base: string; line: string; accent: string }): void {
        for (let i = 0; i < 120; i++) {
            const x = -W / 2 + Math.random() * W;
            const y = -H / 2 + Math.random() * H;
            g.fillColor = hex(p.accent, 100 + Math.floor(Math.random() * 80));
            g.ellipse(x, y, 8 + Math.random() * 16, 6 + Math.random() * 12);
            g.fill();
        }
        g.strokeColor = hex('#a8d8c8', 60);
        g.lineWidth = 2;
        for (let i = 0; i < 30; i++) {
            const x = -W / 2 + Math.random() * W;
            const y = -H / 2 + Math.random() * H;
            g.moveTo(x - 30, y);
            g.lineTo(x + 30, y);
        }
        g.stroke();
    }

    private drawMudTexture(g: Graphics, W: number, H: number, p: { base: string; line: string; accent: string }): void {
        for (let i = 0; i < 80; i++) {
            const x = -W / 2 + Math.random() * W;
            const y = -H / 2 + Math.random() * H;
            g.fillColor = hex(p.line, 60 + Math.floor(Math.random() * 60));
            g.circle(x, y, 15 + Math.random() * 30);
            g.fill();
        }
        g.fillColor = hex(p.accent, 80);
        for (let i = 0; i < 20; i++) {
            const x = -W / 2 + Math.random() * W;
            const y = -H / 2 + Math.random() * H;
            g.ellipse(x, y, 20 + Math.random() * 30, 10 + Math.random() * 15);
            g.fill();
        }
    }

    private drawVolcanicTexture(g: Graphics, W: number, H: number, p: { base: string; line: string; accent: string }): void {
        for (let i = 0; i < 100; i++) {
            const x = -W / 2 + Math.random() * W;
            const y = -H / 2 + Math.random() * H;
            g.fillColor = hex('#555555', 150);
            g.circle(x, y, 6 + Math.random() * 14);
            g.fill();
        }
        g.strokeColor = hex(p.accent, 200);
        g.lineWidth = 3;
        for (let i = 0; i < 25; i++) {
            const x = -W / 2 + Math.random() * W;
            const y = -H / 2 + Math.random() * H;
            g.moveTo(x, y);
            g.lineTo(x + (Math.random() - 0.5) * 100, y + (Math.random() - 0.5) * 100);
        }
        g.stroke();
    }

    private mixColor(a: Color, b: Color, t: number, alpha = 255): Color {
        return new Color(
            Math.round(a.r + (b.r - a.r) * t),
            Math.round(a.g + (b.g - a.g) * t),
            Math.round(a.b + (b.b - a.b) * t),
            alpha,
        );
    }

    // ===== 初始化一局 =====
    private startRun(): void {
        // 圣剑/战意均为纯冷却自动释放，不再读取任何自动释放解锁状态
        // 重开一局时清掉技能状态，保证第一次冷却到点就能立即释放
        this.rageMode = false;
        this.rageTimeLeft = 0;
        this.rageCooldownUntil = 0;
        this.ultCooldownUntil = 0;
        // 固定底线生存：世界即屏幕，人物固定在底部中央，怪物统一从上方刷新
        this.worldW = this.W;
        this.worldH = this.H;
        // 局内成长层：开局三围从 0 开始，全部靠三选一累加
        this.initRunProgression();
        // 天赋系统已移除：旧存档不再提供免死、开局护盾或额外重抽。
        this.reviveLeft = 0;
        this.shieldUntil = 0;
        this.runRerolls = 0;
        this.reviveAdUsed = false;        this.skinBonus = GD.aggregateSkinStats(save.skins.unlocked);
        this.petBuff = this.computePetBuffs();
        this.runCoins = 0;
        this.runCoinsEarned = 0;
        this.runCoinFraction = 0;
        this.runAccountLevel = Math.max(1, Math.min(ACCOUNT_LEVEL_MAX, Math.floor(save.accountLevel) || 1));
        // 特训只有装在 skillSlots 里才生效（局内升级后可以不装也暂时生效，但新开局从装配槽清零起步）
        {
            const equipped = new Set<string>();
            for (const k of save.skillSlots) if (k) equipped.add(k);
            for (const def of ACCOUNT_STAT_DEFS) {
                this.runStatLevels[def.key] = equipped.has(def.key) ? getAccountStatLevel(def.key) : 0;
            }
        }
        // 成就判定事实按局清零
        this.runReviveUsed = 0;
        this.runAdReviveBossKill = false;
        this.runLowHpBossKill = false;
        this.player.x = this.W / 2;
        this.player.y = GROUND_Y + BATTLE_BOTTOM_LIFT + this.battleStageLift();
        this.playerHP = this.playerMaxHP();
        this.updateCamera();
        this.playerNode.setPosition(this.player.x, this.player.y, 0);

        this.difficulty = this.stageConfig.def.difficulty;
        // 仅保留成就兑换「开局多一张卡」，旧天赋赠卡不再生效。
        const starterN = save.achvOwned && save.achvOwned['shop_extraCard'] ? 1 : 0;
        this.grantStarterCards(starterN);
        // 技能槽里装配的局内卡开局自带（+1 级，不参与之后的随机抽）
        this.grantEquippedBattleCards();

        this.applyBgTheme();
        this.startStageWave(0);
        this.drawRangeRing();
        this.refreshHud(true);
    }

    // 难度按累计存活时间每 DIFF_SECONDS_PER_LEVEL 秒 +1：初始 Lv.1，到点准时升档并出该档首领
    private difficultyForTime(timeSec: number): number {
        return 1 + Math.floor(Math.max(0, timeSec) / DIFF_SECONDS_PER_LEVEL);
    }

    private playerMaxHP(): number {
        // 局内生命 =（基础 100 + 六项特训生命加成 + 击杀累积）× 局内等级成长 × 宠物血量 buff
        const accountHp = accountHpBonus(this.runStatLevels.hp || 0);
        const base = ACCOUNT_BASE_HP + accountHp + this.maxHPBonus;
        return Math.round(base * this.levelHpMult() * (1 + this.petBuff.hpPct));
    }

    // 局内等级生命倍率：每级 +8%，每满 5 级额外 +5%（Lv30 约 3.62 倍）
    private levelHpMult(): number {
        const lv = Math.max(1, this.runLevel);
        return 1 + HP_GROWTH_PER_LEVEL * (lv - 1) + HP_GROWTH_BONUS_PER_5 * Math.floor(lv / 5);
    }

    // 战斗数值倍率：只由难度档位决定；玩家觉醒血量不再影响怪物强度
    private diffScale(): number {
        return Math.pow(DIFF_GROWTH, Math.max(0, this.difficulty - 1));
    }

    // 接触伤害倍率：独立的 ×1.09/档，与血量成长分开算
    private atkScale(): number {
        return Math.pow(DIFF_ATK_GROWTH, Math.max(0, this.difficulty - 1));
    }

    // 战功权重：难度 1 时为 1（约等于真实击杀），随后快速抬升；
    // 难度 100 之后再加一段 d³ 尾加速，使 500 档能到 1e10 量级
    private meritWeight(d: number): number {
        const lv = Math.max(1, d);
        const tail = lv > 100 ? Math.pow(lv / 100, 3) : 1;
        return Math.max(1, Math.round(100 * Math.pow(lv - 1, 0.9) * tail));
    }

    // 把一次实际伤害折成战功，只增不减；基准取当前难度下普通小怪血量
    private addMerit(dealtDamage: number): void {
        if (!(dealtDamage > 0)) return;
        const base = Math.max(1, this.monsterHpForKind('normal'));
        this.runMerit += (dealtDamage / base) * this.meritWeight(this.difficulty);
    }

    // 开局赠卡：从当前可升级卡里随机抽 n 张，各 +1 级，不弹面板
    private grantStarterCards(n: number): void {
        const equippedBattle = new Set<string>();
        for (const k of save.skillSlots) {
            if (k && GD.CARD_DEFS.find(c => c.key === k)) equippedBattle.add(k);
        }
        for (let i = 0; i < n; i++) {
            const pool = GD.CARD_DEFS.filter(c =>
                !equippedBattle.has(c.key) && this.cardLvOf(c.key) < this.cardMaxOf(c.key));
            if (pool.length === 0) break;
            const def = pool[Math.floor(Math.random() * pool.length)];
            this.cardLv[def.key] = this.cardLvOf(def.key) + 1;
        }
    }

    // 技能槽装配的局内卡：开局直接 +1 级（已满级不 grant）
    private grantEquippedBattleCards(): void {
        const allKeys = new Set(GD.CARD_DEFS.map(c => c.key));
        for (const k of save.skillSlots) {
            if (!k || !allKeys.has(k)) continue;
            if (this.cardLvOf(k) < this.cardMaxOf(k)) {
                this.cardLv[k] = this.cardLvOf(k) + 1;
            }
        }
    }

    // 同屏小怪上限：起步 4，每 6 档 +1，最高 30
    private mobCapForDiff(): number {
        const d = Math.max(1, this.difficulty);
        return Math.min(30, 4 + Math.floor((d - 1) / 6));
    }

    // 新开局不再做任何养成折算：三围完全靠局内三选一，
    // 续战的三围等级由 applyRunSnapshot 从快照 cards 恢复。
    private initRunProgression(): void {
        this.cardLv = {};
        this.cardPicks = 0;
        this.itemLv = {};
        this.itemOrder = [];
        this.itemPicks = 0;
        // 本局倾向流派：每局随机，抽卡时固定 2 张来自该流派
        this.focusSchool = GD.SCHOOLS[Math.floor(Math.random() * GD.SCHOOLS.length)].key;
    }

    private cardLvOf(key: string): number {
        return this.cardLv[key] || 0;
    }

    private itemLvOf(key: string): number {
        return this.itemOrder.includes(key) ? (this.itemLv[key] || 0) : 0;
    }

    private itemSummary(): string {
        if (this.itemOrder.length === 0) return '饰品：暂无 · 击败精英/BOSS 有概率掉落';
        return `饰品：${this.itemOrder.map(k => {
            const def = GD.runItemDef(k);
            return def ? `${def.name} Lv.${this.itemLvOf(k)}` : '';
        }).filter(Boolean).join(' · ')}`;
    }

    // 天赋卡池扩容已移除：本命卡不再额外突破原上限。
    private cardMaxOf(key: string): number {
        const def = GD.cardDef(key);
        return def ? def.maxLv : 0;
    }

    // 流派累计投入等级：该流派 3 张卡的等级之和
    private schoolLv(school: string): number {
        let n = 0;
        for (const c of GD.CARD_DEFS) {
            if (c.school === school) n += this.cardLvOf(c.key);
        }
        return n;
    }

    // 已达阈值的流派名：HUD 只展示这里的结果
    private doneSchools(): string[] {
        return GD.SCHOOLS.filter(s => this.schoolLv(s.key) >= GD.SCHOOL_DONE_THRESHOLD)
            .map(s => s.name);
    }

    // 旧快照没有倾向字段时，按当前卡等级最高的流派补一个
    private bestFocusSchool(): GD.School {
        let best: GD.School = this.focusSchool;
        let bestLv = 0;
        for (const s of GD.SCHOOLS) {
            const lv = this.schoolLv(s.key);
            if (lv > bestLv) { bestLv = lv; best = s.key; }
        }
        return best;
    }

    private drawRangeRing(): void {
        const t = this.clock;
        const pulse = 1 + Math.sin(t / 400) * 0.03;
        const range = 50 * (1 + this.skinBonus.range) * (1 + this.cardLvOf('range') * 0.08) * K * pulse;
        const g = this.rangeG;
        g.clear();
        g.lineWidth = 3;
        g.strokeColor = hex('#FF6B35', Math.round(255 * (0.25 + Math.sin(t / 400) * 0.1)));
        const dashes = 28;
        const TAU = Math.PI * 2;
        for (let i = 0; i < dashes; i++) {
            const a0 = i * TAU / dashes;
            const a1 = a0 + TAU / dashes * 0.55;
            g.moveTo(Math.cos(a0) * range, Math.sin(a0) * range);
            g.lineTo(Math.cos(a1) * range, Math.sin(a1) * range);
        }
        g.stroke();
        this.rangeG.node.setPosition(this.player.x, this.player.y, 0);
    }

    // ===== 主循环 =====
    update(dt: number): void {
        const dtMs = Math.min(dt * 1000, 50);
        this.realClock += dtMs;
        // 技能脉动：圆形头像轻微放大 + 金边光晕渐隐
        if (this.skillPulse > 0) {
            this.skillPulse = Math.max(0, this.skillPulse - dt * 3.2);
            const k = this.skillPulse * this.skillPulse;
            if (this.avatarNode) this.avatarNode.setScale(1 + k * 0.05, 1 + k * 0.05, 1);
            if (this.avatarGlowOp) this.avatarGlowOp.opacity = Math.round(110 * k);
        }
        // 本体短闪：大招与狂暴各自计时，取较强的一路，0.18 秒内线性回落
        if (this.flashUltMs > 0 || this.flashRageMs > 0) {
            this.flashUltMs = Math.max(0, this.flashUltMs - dtMs);
            this.flashRageMs = Math.max(0, this.flashRageMs - dtMs);
            const k = Math.max(this.flashUltMs, this.flashRageMs) / 180;
            if (this.playerFlashOp) this.playerFlashOp.opacity = Math.round(110 * k);
        }
        this.updateHpWarn(dtMs);
        this.updateEffects(dtMs);
        if (this.ended) return;

        if (this.paused) return;

        const scale = this.clock < this.slowMotionUntil ? 0.3 : 1;
        // 玩家技能与战斗计时不吃倍速；只有怪物刷新和运动使用 mdt
        const sdt = dtMs * scale;
        const mdt = sdt * this.speedMult;
        this.clock += sdt;

        this.surviveTime += sdt / 1000;
        // 局内金币只随实际战斗时间产出；暂停、选卡与慢速动作均按 sdt 结算。
        this.runCoinFraction += sdt / 1000 * (accountCoinsPerSecond(this.runAccountLevel) + this.petBuff.coinPerSec);
        const mintedCoins = Math.floor(this.runCoinFraction);
        if (mintedCoins > 0) {
            this.runCoinFraction -= mintedCoins;
            this.runCoins += mintedCoins;
            this.runCoinsEarned += mintedCoins;
        }
        this.stageElapsed += sdt / 1000;

        this.updateCamera();

        if (this.rageMode) {
            this.rageTimeLeft -= sdt;
            if (this.rageTimeLeft <= 0) {
                this.rageMode = false;
                this.rageTimeLeft = 0;
            }
        }

        this.updateStageSpawning(mdt);

        // 普攻即刀光：按攻速节奏发射一道基础刀光，伤害全部由刀光命中有结算
        // 攻速 = 铺场「疾斩·刀速」+ 狂暴主动技能 + 宠物攻速 buff
        const hasteBonus = this.cardLvOf('bladeHaste') * 0.08 + this.itemLvOf('fang') * 0.15
            + accountHasteBonus(this.runStatLevels.haste || 0)
            + this.petBuff.hastePct
            + (this.rageMode ? rageHasteBonus(save.matrixLevels.rage.haste || 0) : 0);
        const rageHaste = this.rageMode ? RAGE_HASTE_MULT : 1;
        const attackInterval = 360 / ((1 + hasteBonus) * rageHaste);
        this.attackTimer += sdt;
        // 空场不积攒攻击次数：最多保留一次待发，避免目标出现时单帧连发
        if (!this.hasVisibleTarget()) this.attackTimer = Math.min(this.attackTimer, attackInterval);
        while (this.attackTimer >= attackInterval) {
            this.attackTimer -= attackInterval;
            this.fireBaseWave();
            if (this.ended) return;
        }

        // 刀波流派已移除：只保留基础普攻刀光

        this.updatePendingShots(sdt);
        this.updateBladeWaves(sdt);
        if (this.ended) return;
        this.updatePickups(sdt);
        if (this.ended) return;
        this.updateEnemies(mdt);
        if (this.ended) return;
        // 先结算本帧伤害/清波，再判超时，最后一击优先
        this.checkStageEnd();
        if (this.ended) return;
        // 自动释放：怪物位置更新后判定，避免对入场保护/视野外目标空放
        this.updateAutoCast();

        this.playerNode.setPosition(this.player.x, this.player.y, 0);
        this.drawRangeRing();
        this.refreshHud();
        this.updateHudBreath();
        if (this.ended) return;
        // 升级三选一：放在所有战斗结算之后弹出，选完立即继续
        this.maybeShowCardChoice();

    }

    // ===== 关卡固定波次 =====
    private claimWaveChest(wave: number): void {
        if (wave < 10 || wave % 10 !== 0 || this.claimedWaveChests.has(wave)) return;
        this.claimedWaveChests.add(wave);
        const reward = rollStageWaveChest(wave);
        const text = reward.kind === 'treasure'
            ? `财宝 +${reward.amount}`
            : `皮肤碎片 +${reward.amount}`;
        this.spawnFloat(`第 ${wave} 波宝箱 · ${text}`, this.W / 2, this.H * 0.60,
            reward.kind === 'treasure' ? '#79BFE4' : '#E0C58D',
            1.5, 1800);
        persist();
    }

    private startStageWave(index: number): void {
        const def = this.stageConfig?.def;
        if (!def || index < 0 || index >= def.waves.length) return;
        this.stageWaveIndex = index;
        this.stagePending = def.waves[index];
        this.stageSpawnTimer = 320;
        this.stageBossSpawned = false;
        this.spawnFloat(`第 ${index + 1} / ${def.waves.length} 波`, this.W / 2, this.H * 0.68,
            '#FFD36B', 1.4, 1000);
    }

    private updateStageSpawning(dtMs: number): void {
        const def = this.stageConfig?.def;
        if (!def) return;
        if (this.stageIntermission > 0) {
            this.stageIntermission -= dtMs;
            if (this.stageIntermission > 0) return;
            this.stageIntermission = 0;
            this.startStageWave(this.stageWaveIndex + 1);
        }

        const interval = 320;
        const mobCap = Math.min(MOB_HARD_CAP, this.mobCapForDiff());
        this.stageSpawnTimer += dtMs;
        let burst = 0;
        while (this.stagePending > 0 && this.stageSpawnTimer >= interval
            && this.monsters.length < mobCap && burst < 3) {
            this.stageSpawnTimer -= interval;
            if (!this.spawnMonster(this.chooseMonsterKind(this.stageWaveIndex))) break;
            this.stagePending--;
            burst++;
        }
        if (this.stageSpawnTimer > interval) this.stageSpawnTimer = interval;

        const last = this.stageWaveIndex === def.waves.length - 1;
        if (last && this.stagePending === 0 && !this.stageBossSpawned) {
            this.stageBossSpawned = true;
            if (def.bossKey) {
                const codex = GD.BOSS_CODEX.find(x => x.key === def.bossKey);
                if (codex) this.spawnBoss(codex.tier, codex.key);
            } else {
                this.spawnBoss('elite');
            }
        }
    }

    private checkStageEnd(): void {
        const def = this.stageConfig?.def;
        if (!def || this.ended) return;
        const last = this.stageWaveIndex === def.waves.length - 1;
        const waveClear = this.stagePending === 0 && this.monsters.length === 0 && this.bosses.length === 0
            && (!last || this.stageBossSpawned);
        if (waveClear) {
            this.claimWaveChest(this.stageWaveIndex + 1);
            if (last) {
                this.endStage(true, 'clear');
                return;
            }
            if (this.stageIntermission <= 0) this.stageIntermission = 1500;
        }
        if (this.stageElapsed >= def.durationSec) this.endStage(false, 'timeout');
    }

    private stageRemaining(): number {
        const def = this.stageConfig?.def;
        if (!def) return 0;
        const last = this.stageWaveIndex === def.waves.length - 1;
        return this.stagePending + this.monsters.length + this.bosses.length
            + (last && !this.stageBossSpawned ? 1 : 0);
    }

    private updateCamera(): void {
        // 生存模式镜头固定，世界坐标直接对应屏幕坐标；shake 映射为震屏像素偏移
        this.cam.x = this.W / 2;
        this.cam.y = this.H / 2;
        // 狂暴不再主动提供震屏；此处仅保留原有受击/首领等事件的震屏强度
        const amp = this.shake * (this.fxPulses.length > 0 ? 6 : 3);
        const ox = amp > 0 ? (Math.random() * 2 - 1) * amp : 0;
        const oy = amp > 0 ? (Math.random() * 2 - 1) * amp : 0;
        this.world.setPosition(-this.cam.x + ox, -this.cam.y + oy, 0);
        // 底部锁链栅栏必须静态：抵消震屏位移，避免锁链随技能/狂暴抖动闪烁
        if (this.fenceNode) this.fenceNode.setPosition(-ox, -oy, 0);
    }

    // ===== 波次 / 刷怪 =====
    private monsterHpForKind(kind: string): number {
        const t = GD.MONSTER_TYPES[kind] || GD.MONSTER_TYPES.normal;
        // 只按难度指数成长，与玩家觉醒血量无关
        const baseHp = this.diffScale();
        return kind === 'tank' ? Math.max(2, Math.ceil(baseHp * t.hp)) : Math.max(1, Math.floor(baseHp * t.hp));
    }

    private chooseMonsterKind(waveIndex = Math.floor(this.surviveTime / 20)): string {
        const roll = Math.random();
        switch (waveIndex % GD.WAVE_NAMES.length) {
            case 1: return roll < 0.65 ? 'fast' : 'normal';
            case 2: return roll < 0.45 ? 'tank' : 'normal';
            case 3: return roll < 0.35 ? 'fast' : (roll < 0.6 ? 'tank' : 'normal');
            default: return 'normal';
        }
    }

    // 按本局累计击杀解锁档位，再按权重抽档、抽套；仅取 down 行切图
    private pickMobSet(kind: string): { setId: string; tier: string } {
        const unlocked = ['normal'];
        if (this.runRawKills >= MOB_TIER_KILLS.elite) unlocked.push('elite');
        if (this.runRawKills >= MOB_TIER_KILLS.boss) unlocked.push('boss');
        if (this.runRawKills >= MOB_TIER_KILLS.super) unlocked.push('super');
        let roll = Math.random() * unlocked.reduce((s, t) => s + MOB_TIER_WEIGHT[t], 0);
        let tier = 'normal';
        for (const t of unlocked) {
            roll -= MOB_TIER_WEIGHT[t];
            if (roll <= 0) { tier = t; break; }
        }
        if (tier === 'normal') {
            const base = MOB_NORMAL_BY_KIND[kind] || 'embergrunt';
            // 部分普通怪从完整普通池抽取，让 3 套旧图集也参与出怪；不改任何数值
            if (Math.random() < MOB_NORMAL_EXTRA_RATE) {
                const pool = MOB_TIER_SETS.normal;
                return { setId: pool[Math.floor(Math.random() * pool.length)], tier };
            }
            return { setId: base, tier };
        }
        const pool = MOB_TIER_SETS[tier];
        return { setId: pool[Math.floor(Math.random() * pool.length)], tier };
    }

    // 只做旧套名到暗黑立绘的外观映射；档位、概率、血量和速度仍由 pickMobSet 决定。
    private pickDarkMobIndex(kind: string, tier: string, behavior: MobBehavior | null, setId: string): number {
        if (tier === 'elite') {
            if (setId === 'graveknight') return 4;
            if (setId === 'rimebrute' || setId === 'molten') return 5;
            return 6;
        }
        if (tier === 'boss') return 7;
        if (tier === 'super') return setId === 'dragon' ? 8 : 9;
        if (behavior === 'charger') return 3;
        if (behavior === 'shooter') return 2;
        if (behavior === 'splitter') return 0;
        if (kind === 'fast') return 1;
        if (kind === 'tank') return 3;
        const variation: Record<string, number> = {
            bogfin: 1, gargoyle: 3, embergrunt: 0, gravewretch: 0, cinderling: 2, skel: 1,
        };
        return variation[setId] ?? 0;
    }

    // 按难度解锁行为，并限制每种行为在普通怪中的占比不超过 25%
    private pickMobBehavior(): MobBehavior | null {
        const unlocked: MobBehavior[] = [];
        for (const def of GD.MOB_BEHAVIOR_DEFS) {
            if (this.difficulty >= def.minDiff) unlocked.push(def.key);
        }
        if (!unlocked.length) return null;
        let normalCount = 0;
        const counts: Record<MobBehavior, number> = { charger: 0, shooter: 0, splitter: 0 };
        for (const m of this.monsters) {
            if (m.tier !== 'normal' || m.splitChild) continue;
            normalCount++;
            if (m.behavior) counts[m.behavior]++;
        }
        const cap = Math.max(1, Math.floor(normalCount * MOB_BEHAVIOR_CAP));
        const avail = unlocked.filter(b => counts[b] < cap);
        if (!avail.length) return null;
        return avail[Math.floor(Math.random() * avail.length)];
    }

    // 生存模式：怪物只从视野上缘进入，不在屏幕外提前生成
    private spawnMonster(kind = this.chooseMonsterKind(), atY?: number): boolean {
        if (this.monsters.length >= MOB_HARD_CAP) return false;
        if (!GD.MONSTER_TYPES[kind]) kind = 'normal';
        const type = GD.MONSTER_TYPES[kind];
        // 视口上缘（世界坐标 H）之外生成，再一路走进画面
        const y = atY !== undefined
            ? atY
            : this.H + 60 * K + Math.random() * 40 * K;

        // 按击杀档位选一套行走图；仅有行走帧，初始取朝下第 0 帧
        const art = this.pickMobSet(kind);
        // 行为只分配给普通档普通怪；精英/大BOSS/超级BOSS 保持原样
        const behavior = (kind === 'normal' && art.tier === 'normal') ? this.pickMobBehavior() : null;
        const size = 96 * 0.78 * K * type.scale * (behavior ? MOB_BEHAVIOR_SCALE[behavior] : 1);
        // 出生点直接钳在通道内，从最外侧出生也碰不到边框
        const x = this.clampToLane(Math.random() * this.W, size);
        const frames = this.mobFrames[art.setId] || [];
        // 血量按档位几何倍率放大；移速沿用怪种基础值，不随档位放大
        const hp = Math.max(1, Math.ceil(this.monsterHpForKind(kind) * (MOB_TIER_HP[art.tier] || 1)));
        const artSize = size * MOB_ART_SCALE * MOB_TIER_SCALE[art.tier];
        const darkIndex = this.pickDarkMobIndex(kind, art.tier, behavior, art.setId);
        const darkFrame = this.darkFrames[darkIndex] || null;
        const frame = darkFrame || frames[0] || this.gruntFrames[8] || null;
        const oldW = artSize;
        const oldH = artSize;
        const artHeight = darkFrame
            ? DARK_MOB_HEIGHT[art.tier] * K * type.scale * (behavior ? MOB_BEHAVIOR_SCALE[behavior] : 1)
            : artSize;
        const artWidth = darkFrame ? artHeight * darkFrame.rect.width / darkFrame.rect.height : oldW;
        const footDrop = darkFrame ? 0 : (0.5 - MOB_FOOT_ANCHOR) * artSize;
        const spriteY = darkFrame ? artHeight / 2 : artSize * MOB_FOOT_ANCHOR;
        // 优先复用死亡动画结束回收的节点，避免每次刷怪都新建 Node
        const pooled = this.mobNodePool.pop();
        let node: Node;
        let sp: Sprite;
        if (pooled) {
            node = pooled.node;
            sp = pooled.sprite;
            node.active = true;
            node.setScale(1, 1, 1);
            node.angle = 0;
            setOpacity(node, 255);
            sp.spriteFrame = frame;
            sp.color = hex('#FFFFFF', 255);
            sp.node.angle = 0;
            sp.node.setScale(1, 1, 1);
            sp.node.setPosition(0, spriteY, 0);
            const ut = sp.node.getComponent(UITransform);
            if (ut) ut.setContentSize(artWidth, artHeight);
        } else {
            node = mkNode(this.monsterLayer, 'M');
            sp = mkSprite(node, frame, 0, spriteY, artWidth, artHeight);
        }
        // 行为区分：只换色调，不改素材；冲撞兵略大、射手略小
        if (behavior) sp.color = hex(MOB_BEHAVIOR_TINT[behavior]);
        // 图集缺图/加载失败：几何占位，仍跟随刷怪体型与受击表现
        if (frame) this.clearPlaceholderBody(sp.node);
        else this.drawPlaceholderBody(sp.node, artSize, artSize, art.tier);
        const m: Monster = {
            node, sprite: sp, frames: darkFrame ? [darkFrame] : frames, x, y, kind, tier: art.tier, hp, maxHp: hp,
            speed: (0.75 + Math.random() * 0.65) * type.speed,
            bob: Math.random() * Math.PI * 2, frameIdx: -1, size, artSize, hitUntil: 0,
            artHeight, footDrop, staticArt: !!darkFrame, artIndex: darkIndex,
            walkPhase: Math.random(),
            slowUntil: 0, frostAt: 0, ultSlowUntil: 0, ultSlowRatio: 0,
            behavior, state: 'walk', stateUntil: 0, fireAt: 0, biteAt: 0, splitChild: false,
            spawning: true, spawnAt: this.clock, spawnGuard: this.spawnGuardFor(art.tier),
        };
        this.monsters.push(m);
        // 出生位置同样夹在栅栏线上方、顶部出生缓冲之内
        const sy = Math.max(this.fenceStopY(footDrop), Math.min(this.ceilingY(), y));
        node.setPosition(x, sy, 0);
        // 入场淡入起点；进入可视区且满保护时长后恢复 255
        setOpacity(node, SPAWN_ALPHA_MIN);
        return true;
    }

    // 动态出怪节奏：场上少怪、刚清完或连续空场时加速；怪多、贴脸或残血时快速回到原节奏。
    // 所有阈值都从现有波次数量、攻击距离和刷怪上限派生，不另设一套固定数字。
    private updateSpawnBoost(dtMs: number): void {
        const waveIndex = Math.floor(this.surviveTime / 20);
        const waveCount = Math.min(16, 8 + Math.floor(waveIndex / 4) * 2);
        const alive = this.monsters.length + this.bosses.length;
        const lowAlive = waveCount;
        const highAlive = Math.max(18, Math.round(waveCount * 1.6));

        // 空场计时：连续无怪可打时逐渐拉满
        if (alive === 0) {
            if (this.emptySince < 0) this.emptySince = this.clock;
        } else {
            this.emptySince = -1;
        }
        const emptySec = this.emptySince >= 0 ? (this.clock - this.emptySince) / 1000 : 0;
        const emptyRamp = Math.min(1, emptySec / 1.2);

        // 最近清怪速度：刚击杀且场上怪少，视为清得快
        const sinceKill = this.lastKillAt < 0 ? 999 : Math.max(0, (this.clock - this.lastKillAt) / 1000);
        const countFactor = Math.max(0, Math.min(1, (lowAlive - alive) / lowAlive));
        const fastClear = alive > 0 && alive < lowAlive
            ? Math.max(0, 1 - sinceKill / 1.2) : 0;
        const clearSignal = Math.max(emptyRamp, fastClear * countFactor);

        // 压力：怪多到阈值、3 只以上进入贴身攻击距离、首领接近或血量低于一半
        let near = 0;
        for (const m of this.monsters) {
            const dx = m.x - this.player.x, dy = m.y - this.player.y;
            if (dx * dx + dy * dy < 70 * K * 70 * K) near++;
            if (near >= 3) break;
        }
        let bossNear = false;
        for (const b of this.bosses) {
            const dx = b.x - this.player.x, dy = b.y - this.player.y;
            if (dx * dx + dy * dy < 150 * K * 150 * K) { bossNear = true; break; }
        }
        const lowHP = this.playerHP < this.playerMaxHP() * 0.5;
        const pressure = alive >= highAlive || near >= 3 || bossNear || lowHP;

        // 难度越高加成越小：Lv.1 全额，约 Lv.9 起基本回到原节奏
        const diffFactor = Math.max(0, Math.min(1, 1 - (this.difficulty - 1) / 8));
        const target = pressure ? 0 : clearSignal * diffFactor;
        const tau = pressure ? 120 : (target > this.spawnBoost ? 800 : 500);
        const k = 1 - Math.exp(-dtMs / tau);
        this.spawnBoost += (target - this.spawnBoost) * k;
        this.spawnBoost = Math.max(0, Math.min(1, this.spawnBoost));
        if (this.spawnBoost < 0.001) this.spawnBoost = 0;
    }

    private updateWave(): void {
        const waveIndex = Math.floor(this.surviveTime / 20);
        if (waveIndex <= this.lastWaveIndex) return;
        this.lastWaveIndex = waveIndex;
        this.claimWaveChest(waveIndex);
        const phase = waveIndex % GD.WAVE_NAMES.length;
        // 每波补充量受「同屏上限」约束：空位不足时只补到上限
        const room = Math.max(0, this.mobCapForDiff() - this.monsters.length);
        if (room <= 0) return;
        // 加速期波次内最多多出 2 只小怪；补充量再按难度加成（每 5 档 +1，比之前更陡）
        const baseCount = Math.min(16, 8 + Math.floor(waveIndex / 4) * 2);
        const diffBonus = Math.floor(this.difficulty / 5);
        const count = Math.min(room, Math.min(24, baseCount + diffBonus + Math.round(this.spawnBoost * 2)));
        for (let i = 0; i < count; i++) {
            const kind = phase === 0 ? 'normal'
                : phase === 3 ? this.chooseMonsterKind(waveIndex)
                    : (phase === 1 ? 'fast' : 'tank');
            if (!this.spawnMonster(kind)) break;
        }
    }

    private spawnBoss(tier: BossTier = 'elite', bossKey?: string): void {
        const d = Math.max(1, this.difficulty);
        const fixedCodex = bossKey ? GD.BOSS_CODEX.find(x => x.key === bossKey) : undefined;
        if (fixedCodex) tier = fixedCodex.tier;
        // 首领选型只读 minDiff：难度达到后才进入池子，tier 只决定外观与强度；关卡可指定图鉴 BOSS
        const superType = GD.ELITE_TYPES[GD.ELITE_TYPES.length - 1];
        const eligible = GD.ELITE_TYPES.filter(t => t.minDiff <= d);
        let type = fixedCodex
            ? (GD.ELITE_TYPES.find(t => t.key === fixedCodex.eliteKey) || superType)
            : tier === 'super'
                ? superType
                : (eligible.length ? eligible[Math.floor(Math.random() * eligible.length)] : GD.ELITE_TYPES[0]);
        let scale = 1;
        let hpMult = 8;
        let prefix = '精英';
        let labelColor = '#FFC857';
        let barW = 40 * K;
        let barH = 5 * K;
        let fontSize = 12;
        if (tier === 'big') {
            scale = 1.22; hpMult = 32; prefix = '大BOSS'; labelColor = '#FF8A3D';
            barW = 56 * K; barH = 7 * K; fontSize = 13;
        } else if (tier === 'super') {
            type = superType;
            scale = 1.5; hpMult = 120; prefix = '超级BOSS'; labelColor = '#FF3B2F';
            barW = 76 * K; barH = 9 * K; fontSize = 15;
        }

        // 三种首领都在屏幕上方视野之外生成，再走进画面
        const y = this.H + (120 + (tier === 'super' ? 80 : tier === 'big' ? 40 : 0)) * K;

        // 血量：以小怪血量为基数做几何倍增
        const hp = Math.ceil(this.monsterHpForKind('normal') * hpMult);
        const node = mkNode(this.bossLayer, 'Boss');
        // 原版精英 260 宽 × 260*320/338 高（390px 画布）
        const dw = 260 * K * scale;
        const dh = dw * 320 / 338;
        const codexForKey = fixedCodex || GD.BOSS_CODEX.find(x => x.tier === tier && x.eliteKey === type.key);
        let darkIndex = codexForKey ? GD.BOSS_DARK_ART[codexForKey.key] : undefined;
        if (tier === 'super' && !fixedCodex && d >= 200) darkIndex = 9;
        const darkFrame = darkIndex !== undefined ? (this.darkFrames[darkIndex] || null) : null;
        // 保持原 BOSS 的体量级别，再按每张立绘的实际宽高比展开；不改逻辑碰撞 size。
        const artHeight = darkFrame ? dh * 1.06 : dh;
        const artWidth = darkFrame ? artHeight * darkFrame.rect.width / darkFrame.rect.height : dw;
        const footDrop = darkFrame ? 0 : dw * 0.238;
        const spriteY = darkFrame ? artHeight / 2 : dw * 0.2;
        const x = this.clampToLane(Math.random() * this.W, dw);
        const shadow = mkNode(node, 'Shadow', 0, darkFrame ? -4 * K : -58 * K * scale, 96 * scale, 20 * scale);
        const sg = shadow.addComponent(Graphics);
        sg.fillColor = hex('#000000', 115);
        sg.ellipse(0, 0, 52 * K * scale, 11 * K * scale);
        sg.fill();

        // 超级 BOSS 独立表现：身后红金双环光晕
        if (tier === 'super') {
            const aura = mkNode(node, 'Aura', 0, artHeight * 0.46, dw * 1.8, dw * 1.8);
            const ag = aura.addComponent(Graphics);
            ag.strokeColor = hex('#FF3B2F', 95);
            ag.lineWidth = 7 * K;
            ag.circle(0, 0, dw * 0.52);
            ag.stroke();
            ag.strokeColor = hex('#FFC857', 70);
            ag.lineWidth = 2.5 * K;
            ag.circle(0, 0, dw * 0.62);
            ag.stroke();
        }

        // 优先使用暗黑单帧立绘；缺失时保留原首领/小怪图集回退。
        let frames = darkFrame ? [darkFrame] : (this.eliteFrames[type.key] || []);
        let tempArt = false;
        const codex = codexForKey;
        if (!darkFrame && !frames.length && codex) {
            const mob = GD.BOSS_TEMP_ART[codex.key];
            let all = mob ? (this.mobFrames[mob] || []) : [];
            if (mob && !all.length) all = sliceAtlas(this.sf(`atlas/mob_${mob}`), 3, 4);
            const fallback = all.slice(0, 3);
            if (fallback.length) {
                // 补足 5 帧待机循环，贴合原首领动画节奏；前三帧同时用于死亡动画
                frames = [
                    fallback[0], fallback[1] || fallback[0], fallback[2] || fallback[1] || fallback[0],
                    fallback[0], fallback[1] || fallback[0],
                ];
                tempArt = true;
            }
        }
        const sp = mkSprite(node, frames[0] || null, 0, spriteY, artWidth, artHeight);
        // 临时头像按档位轻微染色：精英保持原色，大 BOSS 轻橙，超级 BOSS 轻红
        if (tempArt) sp.color = hex(BOSS_TEMP_TINT[tier] || '#FFFFFF');
        // 连临时头像都没有时才用几何身体兜底
        if (!frames.length) this.drawPlaceholderBody(sp.node, dw, dh, tier);

        // 血条：尺寸随级别放大，位置贴近头顶上方；不越过战斗区顶部
        const barY = this.bossBarOffset(dw, artHeight, !!darkFrame);
        const bar = mkNode(this.barLayer, 'BBar', x, Math.min(y + barY, this.ceilingY() - 40), barW + 16 * K, barH + 16 * K);
        mkRect(bar, '#060608', 0, 0, barW + 16 * K, barH + 16 * K, 199);
        mkRect(bar, '#333333', 0, 0, barW, barH, 255);
        const barFill = mkNode(bar, 'Fill', 0, 0, barW, barH).addComponent(Graphics);
        const border = mkNode(bar, 'Border').addComponent(Graphics);
        border.strokeColor = hex(labelColor);
        border.lineWidth = (tier === 'super' ? 2 : 1) * K;
        border.rect(-barW / 2, -barH / 2, barW, barH);
        border.stroke();
        const bossName = codex ? codex.name : type.name;
        const barLabel = mkLabel(bar, `${prefix} · ${bossName}`, Math.round(fontSize * K),
            labelColor, 0, 12 * K, 320, 28 * K, { bold: true });

        const b: Boss = {
            node, sprite: sp, frames, frameIdx: -1, x, y, hp, maxHp: hp,
            speed: tier === 'super' ? 0.34 : 0.45,
            color: type.color, elite: type.key, bob: Math.random() * Math.PI * 2,
            tier, name: bossName, size: dw, tempArt,
            artHeight, footDrop, staticArt: !!darkFrame, artIndex: darkIndex ?? -1,
            walkPhase: Math.random(),
            milestone: tier === 'super' ? Math.max(100, Math.ceil(d / 100) * 100) : 0,
            minDiff: codex ? codex.minDiff : type.minDiff,
            bar, barFill, barLabel, barW, barH,
            slowUntil: 0, frostAt: 0, ultSlowUntil: 0, ultSlowRatio: 0, biteAt: 0,
            spawning: true, spawnAt: this.clock, spawnGuard: SPAWN_GUARD_ELITE_MS,
        };
        this.bosses.push(b);
        this.redrawBossBar(b);
        node.setPosition(x, Math.min(this.ceilingY(), y), 0);
        // 首领入场淡入；非普通档统一 800ms 保护
        setOpacity(node, SPAWN_ALPHA_MIN);
        // BOSS 出现提示只展示名称，不展示后台难度编号。
        this.spawnFloat(`${prefix} ${bossName} 出现`, x, Math.min(this.ceilingY(), y) - dw * 0.5,
            labelColor, 1.4, 1500);
        this.shake = Math.max(this.shake, tier === 'super' ? 2.2 : tier === 'big' ? 1.6 : 1.1);
    }

    // 每个难度收尾出一只首领：100 的倍数超级 BOSS、10 的倍数大 BOSS，其余精英，撞车取更高一级
    private spawnClosingBoss(level: number): void {
        if (level <= 0) return;
        const tier: BossTier = level % 100 === 0 ? 'super' : level % 10 === 0 ? 'big' : 'elite';
        this.spawnBoss(tier);
    }

    // 难度提升时播报首次解锁的新怪/新行为，统一用「难度 N · xxx」
    private announceUnlocks(diff: number): void {
        for (const def of GD.MOB_BEHAVIOR_DEFS) {
            if (def.minDiff === diff) {
                this.spawnFloat(`${def.name}已解锁`, this.W / 2, this.H * 0.72, '#FFD36B', 1.5, 1600);
            }
        }
        for (const key of Object.keys(GD.MONSTER_TYPES)) {
            const t = GD.MONSTER_TYPES[key];
            if (key !== 'normal' && t.minDiff === diff) {
                this.spawnFloat(`${t.name}已解锁`, this.W / 2, this.H * 0.68, '#FFD36B', 1.5, 1600);
            }
        }
    }

    // 首领血条相对脚底节点的垂直偏移：贴图中心 + 半高 + 一点间距
    private bossBarOffset(dw: number, artHeight = dw * 320 / 338, staticArt = false): number {
        return (staticArt ? artHeight / 2 : dw * 0.2) + artHeight / 2 + 14 * K;
    }

    private redrawBossBar(b: Boss): void {
        const g = b.barFill;
        const ratio = Math.max(0, Math.min(1, b.hp / b.maxHp));
        g.clear();
        g.fillColor = hex(b.tier === 'super' ? '#FF2A1A' : b.tier === 'big' ? '#FF6B2B' : '#CC0000');
        g.rect(-b.barW / 2, -b.barH / 2, b.barW * ratio, b.barH);
        g.fill();
    }

    // ===== 战斗 =====
    // 怪物至少有一部分身体进入可视区域（世界顶部 = H）后，才可被锁定/命中
    // 顶部战旗收窄后约遮住 114px，要求露出战旗以下约 100px 身体才算真正看见
    private isMonsterVisible(m: Monster): boolean {
        const bottom = m.y + (m.staticArt ? 0 : -m.size * 0.22); // 旧图集沿用原判定，不改技能/索敌行为
        const halfW = m.size * 0.5;
        return bottom < this.H - 214 && m.x + halfW > 0 && m.x - halfW < this.W;
    }

    private isBossVisible(b: Boss): boolean {
        const dw = b.size;
        const bottom = b.y + (b.staticArt ? b.artHeight / 2 : dw * 0.2) - b.artHeight / 2;
        return bottom < this.H - 320 && b.x + dw / 2 > 0 && b.x - dw / 2 < this.W;
    }

    // 入场时长：普通怪 500ms，精英/大 BOSS/超级 BOSS 800ms
    private spawnGuardFor(tier: string): number {
        return tier === 'normal' ? SPAWN_GUARD_MOB_MS : SPAWN_GUARD_ELITE_MS;
    }

    // 入场保护：淡入并保持免疫；满时长且进入可视区后立刻解除，返回 true 表示仍在入场
    private updateSpawnEntry(m: Monster): boolean {
        if (!m.spawning) return false;
        const elapsed = this.clock - m.spawnAt;
        const p = Math.min(1, elapsed / Math.max(1, m.spawnGuard));
        setOpacity(m.node, Math.round(SPAWN_ALPHA_MIN + (255 - SPAWN_ALPHA_MIN) * p));
        if (elapsed < m.spawnGuard || !this.isMonsterVisible(m)) return true;
        m.spawning = false;
        setOpacity(m.node, 255);
        return false;
    }

    private updateBossEntry(b: Boss): boolean {
        if (!b.spawning) return false;
        const elapsed = this.clock - b.spawnAt;
        const p = Math.min(1, elapsed / Math.max(1, b.spawnGuard));
        setOpacity(b.node, Math.round(SPAWN_ALPHA_MIN + (255 - SPAWN_ALPHA_MIN) * p));
        if (elapsed < b.spawnGuard || !this.isBossVisible(b)) return true;
        b.spawning = false;
        setOpacity(b.node, 255);
        return false;
    }

    // 场上是否有已进入可视区域的目标（没有就不放技能）
    private hasVisibleTarget(): boolean {
        for (const m of this.monsters) if (!m.spawning && this.isMonsterVisible(m)) return true;
        for (const b of this.bosses) if (!b.spawning && this.isBossVisible(b)) return true;
        return false;
    }

    // 目标优先级：距离人物最近优先；距离接近时血量更低优先（跳过入场中的目标）
    private nearestTargets(cx: number, cy: number, limit = 8): (Monster | Boss)[] {
        const all: (Monster | Boss)[] = [];
        for (const m of this.monsters) if (!m.spawning && this.isMonsterVisible(m)) all.push(m);
        for (const b of this.bosses) if (!b.spawning && this.isBossVisible(b)) all.push(b);
        all.sort((a, b) => {
            const da = (a.x - cx) ** 2 + (a.y - cy) ** 2;
            const db = (b.x - cx) ** 2 + (b.y - cy) ** 2;
            if (Math.abs(da - db) > 25) return da - db;
            return a.hp - b.hp;
        });
        return all.slice(0, limit);
    }

    // 普攻刀光：道数由局内卡决定；每道出刀时各自锁最近的、本轮未锁定的怪
    private fireBaseWave(): void {
        // 暴击率 = 爆发「毁灭·暴击」+ 处决刃 + 基础特训爆率
        const critRate = Math.min(0.95, this.cardLvOf('crit') * 0.03 + this.itemLvOf('edge') * 0.08
            + accountCritRateBonus(this.runStatLevels.critRate || 0)
            + this.petBuff.critRateAdd
            + (this.rageMode ? rageCritRateBonus(save.matrixLevels.rage.critRate || 0) : 0));
        const isCrit = critRate > 0 && Math.random() < critRate;
        // 刀光道数：基础 2 道 + 裂空卡 + 万刃齐射卡
        const count = Math.max(1, 2 + this.cardLvOf('blades') + this.cardLvOf('volley'));
        const dmg = isCrit ? this.critDamageNow() : BLADE_HIT_DAMAGE * this.accountAttackMult();
        const bossDmg = isCrit ? this.critBossDamageNow() : BLADE_HIT_DAMAGE * this.accountAttackMult();
        let startDelay = 0;
        for (const p of this.pendingShots) startDelay = Math.max(startDelay, p.delay + 20);
        // 同轮齐射共用同一个 claimed 集合实例，保证每道刀光优先锁不同目标
        const claimed = new Set<Monster | Boss>();
        for (let i = 0; i < count; i++) {
            // 出刀时再各自锁怪取角（aimAngleForShot），这里只排队
            this.pendingShots.push({
                delay: startDelay,
                damage: dmg, bossDamage: bossDmg, lane: 0,
                shotIdx: i, claimed,
            });
        }
    }

    // 出刀瞬间各自独立选怪：小怪+首领按距离排序，优先未在本轮被锁定的目标，不够才重复
    private aimAngleForShot(shot: {
        claimed: Set<Monster | Boss>; shotIdx: number;
    }): number {
        const cx = this.player.x, originY = this.player.y + 70;
        const list: (Monster | Boss)[] = [];
        // 目标池用「是否在屏幕内」判定，而不是更严格的 isMonsterVisible（H-214/H-320）：
        // 后者会把屏幕上方那条带里的怪物/首领排除，导致池子只剩最下面一只、
        // find 失败后全部回落到 list[0]（整轮刀光打同一只）。这里放宽到整屏。
        for (const m of this.monsters) {
            if (m.spawning) continue;
            const halfW = m.size * 0.5;
            const bottom = m.y - m.size * 0.22;
            if (bottom < this.H && m.x + halfW > 0 && m.x - halfW < this.W) list.push(m);
        }
        for (const b of this.bosses) {
            if (b.spawning) continue;
            const dw = b.size;
            const bottom = b.y + (b.staticArt ? 0 : dw * 0.2 - b.artHeight / 2);
            if (bottom < this.H && b.x + dw / 2 > 0 && b.x - dw / 2 < this.W) list.push(b);
        }
        if (!list.length) return Math.PI / 2;
        // 排序参考点固定为「人物出刀点」到目标的距离，而不是刀光当前位置
        list.sort((a, b) => ((a.x - cx) ** 2 + (a.y - originY) ** 2)
            - ((b.x - cx) ** 2 + (b.y - originY) ** 2));
        // 优先本轮还没锁过的最近目标；本轮目标已锁满时按序号回绕取第 k 个
        const k = shot.claimed.size;
        const target = list.find(t => !shot.claimed.has(t)) || list[k % list.length];
        // 目标不够、多道刀光锁到同一只怪时，仅做小幅错开（±12°），避免完全重叠
        const duplicated = shot.claimed.has(target);
        shot.claimed.add(target);
        const dx = target.x - cx, dy = target.y - originY;
        let angle = Math.abs(dx) + Math.abs(dy) > 1 ? Math.atan2(dy, dx) : Math.PI / 2;
        if (duplicated) angle += (shot.shotIdx % 2 === 0 ? 1 : -1) * (12 * Math.PI / 180);
        return angle;
    }

    // 发射一道刀气（speedBonus=0 时用标准飞行速度；lane 为同向的横向错位）
    // holy=true 时为圣剑：复用同一套绘制/旋转/飞行，尺寸由 weaponLen 放大，伤害独立传入
    private fireWave(angle: number, damage: number, pierce: number, bossDamage: number, speedBonus: number,
        lane = 0, opts: { holy?: boolean } = {}): void {
        const holy = opts.holy === true;
        this.skillPulse = 1;
        if (!Number.isFinite(angle)) angle = Math.PI / 2;
        this.lastWaveAngle = angle;
        // 皮肤穿透加成只作用于普通刀光；圣剑按自身穿透独立结算
        if (!holy) pierce += this.skinBonus.pierce;
        // 活动刀光达到上限时回收最老的一道，节点回池，不无上限增长
        while (this.bladeWaves.length >= WAVE_ACTIVE_MAX) {
            const oldest = this.bladeWaves.shift();
            if (oldest) this.releaseWave(oldest);
        }
        // 优先复用刀光池节点
        const pooled = this.wavePool.pop();
        let node: Node;
        let sp: Sprite;
        // 圣剑沿用工程原有的大招特效贴图（fx/<皮肤>_ultimate），不另造替代素材
        const skin = save.skins.selected;
        const waveSf = holy
            ? (this.sf(`fx/${skin}_ultimate`) || this.sf('fx/default_ultimate') || this.sf(`fx/${skin}_slash`))
            : this.sf(`fx/${skin}_slash`);
        if (pooled) {
            node = pooled.node;
            sp = pooled.sprite;
            node.active = true;
            node.setScale(1, 1, 1);
            sp.spriteFrame = waveSf;
        } else {
            node = mkNode(this.waveLayer, holy ? 'SaintWave' : 'Wave');
            sp = mkSprite(node, waveSf, 0, 0, WEAPON_LEN, WEAPON_LEN);
            if (this.fxMat) sp.customMaterial = this.fxMat;
        }
        // 尺寸统一从武器长度推导：普通刀光 = 1×，圣剑 = 1.65×
        const sizeScale = holy ? SAINT_SCALE : 1;
        // 刀势·宽度只放大普通刀光；圣剑尺寸只由 weaponLen 决定
        const wScale = (holy ? 1 : 1 + this.cardLvOf('width') * 0.12) * sizeScale;
        node.setScale(wScale, wScale, 1);
        // 锚点：0.5=刀身中心，旋转与缩放都绕该点；非 0.5 时按比例偏移贴图
        const anchorShiftY = (0.5 - WEAPON_ANCHOR_Y) * WEAPON_LEN * sizeScale;
        if (sp.node) sp.node.setPosition(0, anchorShiftY, 0);
        sp.color = holy ? hex(this.skinFxLightColor(), 255) : hex('#FFFFFF', 255);
        const ox = Math.cos(angle) * 26 * K - Math.sin(angle) * lane;
        const oy = Math.sin(angle) * 26 * K + Math.cos(angle) * lane;
        const x = this.player.x + ox;
        const y = this.player.y + 70 + oy;
        node.setPosition(x, y, 0);
        const speedMult = 1 + this.skinBonus.waveSpeed;
        const speed = (900 + speedBonus) * K * speedMult;
        // 射程：皮肤范围 + 控场「范围」卡；速度加快时同步缩短存活时间，保持射程不变
        const rangeMult = (1 + this.skinBonus.range) * (1 + this.cardLvOf('range') * 0.08);
        this.bladeWaves.push({
            node, sprite: sp, x, y,
            vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
            angle, life: holy ? 1600 : Math.round(1000 * rangeMult / speedMult),
            pierce: holy ? 99 : pierce, bossDamage,
            prevX: x, prevY: y,
            damage, hitMonsters: new Set(), hitBosses: new Set(),
            bounces: holy ? 0 : this.cardLvOf('frostBounce'),
            lastHitSlowed: false,
            holy,
        });
        // 残影斩已随觉醒页移除：不再追加额外刀光
    }

    // 点到线段的最短距离平方：刀波按飞行轨迹扫掠判定，而不是只看当前帧位置
    private static segDist2(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
        const dx = x2 - x1, dy = y2 - y1;
        const len2 = dx * dx + dy * dy;
        let t = len2 > 0 ? ((px - x1) * dx + (py - y1) * dy) / len2 : 0;
        t = Math.max(0, Math.min(1, t));
        const cx = x1 + dx * t, cy = y1 + dy * t;
        return (px - cx) ** 2 + (py - cy) ** 2;
    }

    private updateBladeWaves(dtMs: number): void {
        let killed = 0, bossKilled = 0;
        const margin = 300 * K;
        const minX = this.cam.x - this.W / 2 - margin;
        const maxX = this.cam.x + this.W / 2 + margin;
        const minY = this.cam.y - this.H / 2 - margin;
        const align = SKIN_SLASH_ALIGN[save.skins.selected] || SKIN_SLASH_ALIGN.default;
        for (let i = this.bladeWaves.length - 1; i >= 0; i--) {
            const w = this.bladeWaves[i];
            w.x += w.vx * dtMs / 1000;
            w.y += w.vy * dtMs / 1000;
            const drawX = w.x - Math.cos(w.angle) * align.offset * K;
            const drawY = w.y - Math.sin(w.angle) * align.offset * K;
            w.node.setPosition(drawX, drawY, 0);
            // 朝向：普通刀光用弧口校准；圣剑沿用原大招素材的朝向校准（素材固有朝向与刀光不同），
            // 但位移轨迹、速度、扫掠判定仍与刀光完全一致
            w.node.angle = w.holy
                ? Math.atan2(w.vy, w.vx) * 180 / Math.PI - 90 + this.ultSpriteAngle()
                : (w.angle - align.rotation + Math.PI) * 180 / Math.PI;
            // 命中判定：用逻辑位置的上一帧→当前帧扫掠，同时覆盖脚底与身体中心两个圆心
            for (let j = this.monsters.length - 1; j >= 0 && w.life > 0 && w.pierce > 0; j--) {
                const m = this.monsters[j];
                if (w.hitMonsters.has(m) || m.spawning) continue;
                if (!this.isMonsterVisible(m)) continue;
                const bodyY = m.y + m.size * 0.24;
                const hitR2 = (28 * K + m.size * 0.12) ** 2;
                const d = Math.min(
                    Battle.segDist2(m.x, m.y, w.prevX, w.prevY, w.x, w.y),
                    Battle.segDist2(m.x, bodyY, w.prevX, w.prevY, w.x, w.y),
                );
                if (d <= hitR2) {
                    const hitIndex = w.hitMonsters.size + w.hitBosses.size;
                    w.hitMonsters.add(m);
                    if (w.holy) {
                        // 圣剑：独立结算，只享受圣剑自身的减速矩阵，不触发控场卡/穿透衰减
                        this.applyUltSlow(m);
                        this.spawnSaintBurst(m.x, m.y, w.angle);
                    } else {
                        if (this.clock < m.slowUntil) w.lastHitSlowed = true;
                        this.tryChillMonster(m);
                    }
                    killed += this.damageMonsterAt(j,
                        w.holy ? w.damage : w.damage * this.pierceHitScale(hitIndex));
                    w.pierce--;
                    // 穿透耗尽后只停止造成伤害，刀光继续飞完剩余射程，保证高攻速下能看清多道
                    if (w.pierce <= 0) w.pierce = 0;
                }
            }
            for (let j = this.bosses.length - 1; j >= 0 && w.life > 0 && w.pierce > 0; j--) {
                const b = this.bosses[j];
                if (w.hitBosses.has(b) || b.spawning) continue;
                if (!this.isBossVisible(b)) continue;
                if (Battle.segDist2(b.x, b.y, w.prevX, w.prevY, w.x, w.y) <= (46 * K) ** 2) {
                    const hitIndex = w.hitMonsters.size + w.hitBosses.size;
                    w.hitBosses.add(b);
                    if (w.holy) {
                        this.applyUltSlow(b);
                        this.spawnSaintBurst(b.x, b.y, w.angle);
                    } else {
                        if (this.clock < b.slowUntil) w.lastHitSlowed = true;
                        this.tryChillBoss(b);
                    }
                    bossKilled += this.damageBossAt(j,
                        w.holy ? w.bossDamage : w.bossDamage * this.pierceHitScale(hitIndex));
                }
            }
            // 刀光可以打掉射手弹丸：弹丸体积小，拦截不消耗穿透
            for (let k = this.projectiles.length - 1; k >= 0 && w.life > 0; k--) {
                const p = this.projectiles[k];
                if (Battle.segDist2(p.x, p.y, w.prevX, w.prevY, w.x, w.y) <= (PROJ_HIT_R * K) ** 2) {
                    this.releaseProjectile(k);
                }
            }
            // 霜附·弹射：命中减速目标且穿透耗尽后，掉头飞向一个未命中的目标，只触发一次
            if (w.pierce <= 0 && w.bounces > 0 && w.lastHitSlowed && w.life > 0) {
                const t = this.bounceTargetFor(w);
                if (t) {
                    const ang = Math.atan2(t.y - w.y, t.x - w.x);
                    const spd = Math.hypot(w.vx, w.vy) || 900 * K;
                    w.angle = ang;
                    w.vx = Math.cos(ang) * spd;
                    w.vy = Math.sin(ang) * spd;
                    w.pierce = 1;
                    w.life = Math.max(w.life, 350);
                }
                w.bounces--;
                w.lastHitSlowed = false;
            }
            w.prevX = w.x;
            w.prevY = w.y;
            if (w.life <= 0 || w.x < minX || w.x > maxX || w.y < minY || w.y > this.ceilingY()) {
                this.releaseWave(w);
                this.bladeWaves.splice(i, 1);
            }
        }
        if (killed + bossKilled > 0) {
            this.registerKill(killed + bossKilled);
            this.rewardRunKills(killed, bossKilled);
            this.checkDeath();
        }
    }

    // 弹射目标：未命中的可见小怪/首领里取最近的一只
    private bounceTargetFor(w: BladeWave): { x: number; y: number } | null {
        let best: { x: number; y: number } | null = null;
        let bestD = Infinity;
        for (const m of this.monsters) {
            if (w.hitMonsters.has(m) || m.spawning || !this.isMonsterVisible(m)) continue;
            const d = (m.x - w.x) ** 2 + (m.y - w.y) ** 2;
            if (d < bestD) { bestD = d; best = { x: m.x, y: m.y }; }
        }
        for (const b of this.bosses) {
            if (w.hitBosses.has(b) || b.spawning || !this.isBossVisible(b)) continue;
            const d = (b.x - w.x) ** 2 + (b.y - w.y) ** 2;
            if (d < bestD) { bestD = d; best = { x: b.x, y: b.y }; }
        }
        return best;
    }

    // 贯穿衰减：只有投入「破甲·穿透」后才出现，后续命中每层 -12%；
    // 拿到专属「贯穿斩」后不再衰减
    private pierceHitScale(hitIndex: number): number {
        if (hitIndex <= 0) return 1;
        if (this.cardLvOf('pierceMastery') > 0) return 1;
        if (this.cardLvOf('pierce') <= 0) return 1;
        return Math.pow(0.88, hitIndex);
    }

    // 刀光回收：隐藏节点并放回池，池满才销毁
    private releaseWave(w: BladeWave): void {
        w.node.active = false;
        if (this.wavePool.length < WAVE_ACTIVE_MAX) {
            this.wavePool.push({ node: w.node, sprite: w.sprite });
        } else {
            w.node.destroy();
        }
    }

    // 刀光链：待发射队列出刀时逐道取角
    private updatePendingShots(dtMs: number): void {
        for (let i = 0; i < this.pendingShots.length; i++) {
            const s = this.pendingShots[i];
            s.delay -= dtMs;
            if (s.delay <= 0) {
                // 每道刀光出刀瞬间各自锁最近的、本轮未锁定的怪，按目标方向发射
                const angle = this.aimAngleForShot(s);
                this.fireWave(angle, s.damage, 1 + this.cardLvOf('pierce'), s.bossDamage, 0, s.lane);
                audioMgr.play('slash', 0.5, 45);
                this.pendingShots.splice(i, 1);
                i--;
            }
        }
    }

    // ===== 霜附·减速：命中几率触发，目标减速 50%（基础几率由局内卡决定，霜牙宠物额外加几率）=====
    private rollChill(): boolean {
        const lv = this.cardLvOf('slow');
        const base = lv > 0 ? Math.min(0.7, 0.25 + 0.15 * (lv - 1)) : 0;
        const chance = Math.min(0.85, base + this.petBuff.slowChance);
        if (chance <= 0) return false;
        return Math.random() < chance;
    }

    private tryChillMonster(m: Monster): void {
        if (m.spawning) return;
        if (!this.rollChill()) return;
        // 新触发才重新淡入，叠加触发只刷新时间
        if (this.clock >= m.slowUntil) m.frostAt = this.clock;
        // 普通怪 2 秒，精英/首领档 1 秒
        m.slowUntil = Math.max(m.slowUntil, this.clock + (m.tier === 'normal' ? 2000 : 1000));
    }

    private tryChillBoss(b: Boss): void {
        if (b.spawning) return;
        if (!this.rollChill()) return;
        if (this.clock >= b.slowUntil) b.frostAt = this.clock;
        b.slowUntil = Math.max(b.slowUntil, this.clock + 1000);
    }

    // 大招矩阵减速：比例与持续时间分别由「减速」「时长」等级决定。
    private applyUltSlow(m: Monster | Boss): void {
        const ratio = ultSlowRatio(save.matrixLevels.ult.slow || 0);
        const duration = ultSlowDurationMs(save.matrixLevels.ult.duration || 0);
        if (ratio <= 0 || duration <= 0 || m.spawning) return;
        if (this.clock >= m.slowUntil && this.clock >= m.ultSlowUntil) m.frostAt = this.clock;
        m.ultSlowRatio = ratio;
        m.ultSlowUntil = Math.max(m.ultSlowUntil, this.clock + duration);
    }

    private mobMoveScale(m: Monster | Boss): number {
        const chill = this.clock < m.slowUntil ? 0.5 : 1;
        const ult = this.clock < m.ultSlowUntil ? 1 - Math.max(0, Math.min(0.6, m.ultSlowRatio)) : 1;
        return Math.min(chill, ult);
    }

    // 脚底霜面：整层一个 Graphics，每帧按被减速目标重绘，不产生独立节点
    private drawChillGround(): void {
        const g = this.frostG;
        if (!g) return;
        g.clear();
        for (const m of this.monsters) this.paintFrost(g, m.x, m.y, m.artSize, m.slowUntil, m.frostAt);
        for (const b of this.bosses) this.paintFrost(g, b.x, b.y, b.size, b.slowUntil, b.frostAt);
    }

    private paintFrost(g: Graphics, x: number, y: number, size: number, until: number, at: number): void {
        const remain = until - this.clock;
        if (at <= 0 || remain <= -260) return;
        const fadeIn = Math.min(1, Math.max(0, (this.clock - at) / 150));
        const fadeOut = remain > 0 ? 1 : Math.max(0, 1 + remain / 260);
        const a = fadeIn * fadeOut;
        if (a <= 0.01) return;
        const rx = Math.max(14, size * 0.32), ry = Math.max(5, size * 0.12);
        // 扁圆浅蓝白霜面，低透明度，不发光
        g.fillColor = hex('#9FDFFF', Math.round(30 * a));
        g.ellipse(x, y + 1, rx, ry);
        g.fill();
        g.fillColor = hex('#EAF9FF', Math.round(38 * a));
        g.ellipse(x, y + 1, rx * 0.66, ry * 0.66);
        g.fill();
        g.fillColor = hex('#FFFFFF', Math.round(70 * a));
        g.circle(x - rx * 0.55, y + 1.5, 1.8);
        g.fill();
        g.circle(x + rx * 0.5, y + 2.5, 1.5);
        g.fill();
    }

    // 皮肤攻击加成对所有刀光/技能伤害生效；旧怒气机制已迁入暴击卡
    private runDamageMult(): number {
        return 1 + this.skinBonus.atk;
    }

    private damageMonsterAt(index: number, damage: number): number {
        const m = this.monsters[index];
        if (!m || m.spawning) return 0;
        // 处决：血量低于 25% 的怪被任意伤害命中时直接斩杀
        if (this.cardLvOf('execute') > 0 && m.hp > 0 && m.hp <= m.maxHp * 0.25) {
            this.spawnFloat('处决', m.x, m.y + m.size * 0.42, '#FF8BD0', 1, 520);
            this.killMonsterAt(index);
            return 1;
        }
        // 刀光伤害 × 难度倍率 × 皮肤加成 × 狂暴 1.5 倍伤害，统一取整保证伤害飘字可读
        damage = Math.max(1, Math.round(damage * this.diffScale() * this.runDamageMult() * this.rageDamageMult()));
        // 飘字按实际扣血显示，击杀时只显示死前剩余血量
        const shown = Math.max(0, Math.min(damage, m.hp));
        if (shown > 0) this.addMerit(shown);
        m.hp -= damage;
        audioMgr.play('hit', 0.45, 40);
        // 小怪不显示血条：受击帧 + 伤害飘字，不额外叠加闪白
        m.hitUntil = this.clock + 240;
        if (shown > 0) this.spawnFloat(`-${GD.formatNum(shown)}`, m.x, m.y + m.size * 0.42, '#FFE066', 0.75, 480);
        if (m.hp <= 0) {
            this.killMonsterAt(index);
            return 1;
        }
        return 0;
    }

    private killMonsterAt(index: number): void {
        const m = this.monsters[index];
        if (!m) return;
        audioMgr.play('kill', 0.6, 90);
        // 击杀经验：普通 1、精英 3、BOSS 6、超级 BOSS 12
        this.gainXp(GD.xpForTier(m.tier));
        if (m.kind && m.kind !== 'normal') this.runSpecialKills++;
        // 2D 假布娃娃：把原怪隐藏，4 块骨骼用 Box2D 散开 + 关节约束
        const sut = m.sprite.node.getComponent(UITransform);
        const aw = sut ? sut.width : m.artSize;
        const ah = sut ? sut.height : m.artHeight;
        this.playRagdoll(m.node, m.x, m.y, aw, ah, m.tier, 0, -40, true);
        for (let j = 0; j < 6; j++) {
            this.spawnBlood(
                m.x, m.y,
                (Math.random() - 0.5) * 5,
                -Math.random() * 4 - 1,
                600,
            );
        }
        // 分裂体：死亡时左右各分出一只更小更脆的小体，小体不再二次分裂
        if (m.behavior === 'splitter' && !m.splitChild) {
            this.spawnSplitChild(m, -1);
            this.spawnSplitChild(m, 1);
        }
        this.monsters.splice(index, 1);
    }

    // 死亡动画：原地播放指定帧，播完淡出并回收节点（普通小怪）或销毁（首领）
    private playDeathAnim(
        node: Node, sprite: Sprite, frames: SpriteFrame[],
        interval: number, fadeDur: number, tilt = 0, sink = 0, poolable = false,
        placeholderTier = 'normal',
    ): void {
        // 并发上限：集中死亡时只保留最近一批动画，超出直接回收节点
        if (this.deathAnims.length >= DEATH_ANIM_MAX) {
            if (poolable) this.releaseMobNode(node, sprite);
            else node.destroy();
            return;
        }
        const list = frames.filter(f => !!f);
        if (list.length > 0) sprite.spriteFrame = list[0];
        // 无死亡帧（图集缺失/加载失败）时画几何占位，保证死亡过程可见
        else {
            const ut = sprite.node.getComponent(UITransform);
            this.drawPlaceholderBody(
                sprite.node,
                ut ? ut.width : 96 * K,
                ut ? ut.height : 96 * K,
                placeholderTier,
            );
        }
        this.deathAnims.push({
            node, sprite, frames: list, idx: 0, timer: 0, interval,
            elapsed: 0, total: interval * list.length + fadeDur, fadeDur,
            tilt, baseY: sprite.node.position.y, sink, poolable,
        });
    }

    // ===== 2D 假布娃娃：死亡时用 2D 物理引擎把怪拆成 4 块散落 =====
    // 依赖 Box2D 模块已启用（physics-2d-box2d），Canvas 自动挂 Physics2D
    private playRagdoll(
        node: Node, x: number, y: number, artW: number, artH: number,
        tier: string, vx = 0, vy = 0, poolable = false,
    ): void {
        if (this.ragdolls.length >= RAGDOLL_MAX) {
            // 集中死亡时只保留最近一批 ragdoll，超出直接销毁
            if (poolable) this.releaseMobNode(node, null as any);
            else node.destroy();
            return;
        }
        // 隐藏原怪节点（有池的话后续回池，无池则 ragdoll 自己销毁）
        node.active = false;

        const parent = this.monsterLayer;
        const h = artH, w = artW;

        // —— 4 块骨骼：头/躯干/手臂/腿 ——
        const heights = [h * 0.18, h * 0.40, h * 0.22, h * 0.25];
        const widths  = [w * 0.32, w * 0.48, w * 0.28, w * 0.28];
        // 相对 torso 中心的初始偏移（y 方向主，因为是俯视角）
        const offsets = [
            new Vec2(0,                    heights[1] / 2 + heights[0] / 2 + 2),   // head: 躯干上方
            new Vec2(0,                    0),                                      // torso: 原点
            new Vec2(widths[1] / 2 + widths[2] / 2 + 4, 0),                         // arm: 躯干右侧
            new Vec2(0,                    -heights[1] / 2 - heights[3] / 2 - 2),  // leg: 躯干下方
        ];
        // 不同颜色块，俯视角清晰可辨
        const colors = [
            hex('#E8524D', 230),  // head 红
            hex('#4A7BA7', 230),  // torso 蓝
            hex('#B88B4A', 230),  // arm 棕
            hex('#6B8E4E', 230),  // leg 绿
        ];

        const pieces: RagdollPiece[] = [];
        for (let i = 0; i < 4; i++) {
            const n = mkNode(parent, 'Rag' + i);
            n.setPosition(x + offsets[i].x, y + offsets[i].y, 0);
            const ut = n.addComponent(UITransform);
            ut.setContentSize(widths[i], heights[i]);

            // 画几何块（无贴图依赖，资源缺失也能显示）
            const g = n.addComponent(Graphics);
            g.fillColor = colors[i];
            g.roundRect(-widths[i] / 2, -heights[i] / 2, widths[i], heights[i], 4);
            g.fill();

            const rigid = n.addComponent(RigidBody2D);
            rigid.type = ERigidBody2DType.Dynamic;
            rigid.gravityScale = 1.3;
            rigid.linearDamping = 0.35;
            rigid.angularDamping = 0.55;

            const col = n.addComponent(BoxCollider2D);
            col.size = new Size(widths[i] * 0.88, heights[i] * 0.88);
            col.density = 1;
            col.friction = 0.6;
            col.restitution = 0.18;

            pieces.push({ node: n, rigid, col, width: widths[i], height: heights[i] });
        }

        // —— 3 个 HingeJoint2D：neck(head-torso) / shoulder(torso-arm) / hip(torso-leg) ——
        // 关节直接挂在第一个 piece 的 node 上：body 自动绑定该 node 的 RigidBody2D
        const pairs: [number, number][] = [[0, 1], [1, 2], [1, 3]];
        const anchors: [Vec2, Vec2][] = [
            [new Vec2(0, -heights[0] / 2), new Vec2(0,  heights[1] / 2)],   // neck: head底 / torso顶
            [new Vec2( widths[1] / 2, 0), new Vec2(-widths[2] / 2, 0)],     // shoulder: torso右 / arm左
            [new Vec2(0, -heights[1] / 2), new Vec2(0,  heights[3] / 2)],   // hip: torso底 / leg顶
        ];

        const joints: HingeJoint2D[] = [];
        for (let k = 0; k < 3; k++) {
            const [ia, ib] = pairs[k];
            // 关节挂在 pair[0] 的 node 上，body 自动绑定
            const j = pieces[ia].node.addComponent(HingeJoint2D);
            j.connectedBody = pieces[ib].rigid;
            j.anchor = anchors[k][0];
            j.connectedAnchor = anchors[k][1];
            j.enableLimit = true;
            j.lowerAngle = -Math.PI / 2.2;
            j.upperAngle =  Math.PI / 2.2;
            j.collideConnected = false;
            joints.push(j);
        }

        // 初始冲量：沿怪物速度方向 + 随机散开，让 4 块一起炸开
        const dir = new Vec2(
            (vx || (Math.random() - 0.5) * 60),
            (vy || -40) - Math.random() * 40,
        );
        for (const p of pieces) {
            const spread = new Vec2(
                (Math.random() - 0.5) * 70,
                -Math.random() * 80 - 20,
            );
            const totalForce = Vec2.add(dir, spread, new Vec2());
            p.rigid.applyLinearImpulse(totalForce, new Vec2(), true);
            p.rigid.angularVelocity = (Math.random() - 0.5) * 420;
        }

        this.ragdolls.push({
            pieces, joints,
            elapsed: 0, total: 2800, fadeDur: 700,
            baseX: x, baseY: y,
            floorY: this.fenceTopY + 2,
            leftX: 8, rightX: this.W - 8,
        });
    }

    private releaseMobNode(node: Node, sprite: Sprite | null): void {
        node.active = false;
        if (this.mobNodePool.length < MOB_NODE_POOL_MAX) {
            this.mobNodePool.push({ node, sprite });
        } else {
            node.destroy();
        }
    }

    // 分裂体死亡：在原位左右各生成一只更小更脆的小体，小体不再二次分裂
    private spawnSplitChild(parent: Monster, dir: number): void {
        if (this.monsters.length >= MOB_HARD_CAP) return;
        const size = parent.size * SPLIT_CHILD_SCALE;
        const artSize = parent.artSize * SPLIT_CHILD_SCALE;
        const hp = Math.max(1, Math.ceil(parent.maxHp * SPLIT_CHILD_HP));
        const frames = parent.frames;
        const frame = frames[0] || parent.sprite.spriteFrame || this.gruntFrames[8] || null;
        const artHeight = parent.artHeight * SPLIT_CHILD_SCALE;
        const artWidth = frame ? artHeight * frame.rect.width / frame.rect.height : artSize;
        const footDrop = parent.footDrop * SPLIT_CHILD_SCALE;
        const spriteY = parent.staticArt ? artHeight / 2 : artSize * MOB_FOOT_ANCHOR;
        const x = this.clampToLane(parent.x + dir * parent.size * 0.5, size);
        // 优先复用死亡回收的节点；小体统一带一点绿色调，便于和本体区分
        const pooled = this.mobNodePool.pop();
        let node: Node;
        let sp: Sprite;
        if (pooled) {
            node = pooled.node;
            sp = pooled.sprite;
            node.active = true;
            node.setScale(1, 1, 1);
            node.angle = 0;
            setOpacity(node, 255);
            sp.spriteFrame = frame;
            sp.color = hex('#D6FFDC', 255);
            sp.node.angle = 0;
            sp.node.setScale(1, 1, 1);
            sp.node.setPosition(0, spriteY, 0);
            const ut = sp.node.getComponent(UITransform);
            if (ut) ut.setContentSize(artWidth, artHeight);
        } else {
            node = mkNode(this.monsterLayer, 'M');
            sp = mkSprite(node, frame, 0, spriteY, artWidth, artHeight);
            sp.color = hex('#D6FFDC', 255);
        }
        if (frame) this.clearPlaceholderBody(sp.node);
        else this.drawPlaceholderBody(sp.node, artSize, artSize, 'normal');
        const m: Monster = {
            node, sprite: sp, frames, x, y: parent.y, kind: 'normal', tier: 'normal', hp, maxHp: hp,
            speed: parent.speed * 1.15,
            bob: Math.random() * Math.PI * 2, frameIdx: -1, size, artSize, hitUntil: 0,
            artHeight, footDrop, staticArt: parent.staticArt, artIndex: parent.artIndex,
            walkPhase: parent.walkPhase + 0.25,
            slowUntil: 0, frostAt: 0, ultSlowUntil: 0, ultSlowRatio: 0,
            behavior: null, state: 'walk', stateUntil: 0, fireAt: 0, biteAt: 0, splitChild: true,
            spawning: true, spawnAt: this.clock, spawnGuard: SPAWN_GUARD_MOB_MS,
        };
        this.monsters.push(m);
        const sy = Math.max(this.fenceStopY(footDrop), Math.min(this.ceilingY(), parent.y));
        node.setPosition(x, sy, 0);
        // 分裂体同样走入场淡入，避免刚裂开就被刀光秒掉
        setOpacity(node, SPAWN_ALPHA_MIN);
    }

    // ===== 射手弹丸（全部走对象池，同屏上限 PROJ_HARD_CAP）=====
    private makeProjectileNode(): Node {
        const n = mkNode(this.projectileLayer, 'Proj');
        const g = n.addComponent(Graphics);
        g.fillColor = hex('#B8FFD0', 235);
        g.circle(0, 0, 7 * K);
        g.fill();
        g.strokeColor = hex('#2E7A4A', 230);
        g.lineWidth = 2.5;
        g.circle(0, 0, 9.5 * K);
        g.stroke();
        return n;
    }

    private fireProjectile(m: Monster): void {
        if (this.projectiles.length >= PROJ_HARD_CAP) return;
        const node = this.projectilePool.pop() || this.makeProjectileNode();
        node.active = true;
        const sx = m.x;
        const sy = m.y + m.size * 0.24;
        const tx = this.player.x;
        const ty = this.player.y + 40 * K;
        const dx = tx - sx, dy = ty - sy;
        const len = Math.max(1, Math.hypot(dx, dy));
        // 伤害沿用现有接触伤害公式：基础攻击 × 难度攻击倍率，命中后受 500ms 无敌间隔限制
        const baseAtk = 5 + Math.min(10, Math.floor(this.difficulty / 4));
        const dmg = Math.round(baseAtk * this.atkScale());
        const p: MobProjectile = {
            node, x: sx, y: sy,
            vx: dx / len * PROJ_SPEED * K,
            vy: dy / len * PROJ_SPEED * K,
            dmg,
        };
        node.setPosition(sx, sy, 0);
        this.projectiles.push(p);
    }

    private releaseProjectile(index: number): void {
        const p = this.projectiles[index];
        if (!p) return;
        this.projectiles.splice(index, 1);
        p.node.active = false;
        if (this.projectilePool.length < PROJ_HARD_CAP) this.projectilePool.push(p.node);
        else p.node.destroy();
    }

    private updateProjectiles(dtMs: number): void {
        const hitR2 = (PROJ_HIT_R * K) ** 2;
        for (let i = this.projectiles.length - 1; i >= 0; i--) {
            const p = this.projectiles[i];
            p.x += p.vx * dtMs / 1000;
            p.y += p.vy * dtMs / 1000;
            p.node.setPosition(p.x, p.y, 0);
            const dx = p.x - this.player.x;
            const dy = p.y - (this.player.y + 40 * K);
            if (dx * dx + dy * dy <= hitR2) {
                if (this.clock >= this.contactInvulnUntil) this.hurtPlayer(p.dmg);
                this.releaseProjectile(i);
                if (this.ended) return;
                continue;
            }
            if (p.y < -this.H / 2 - 60 || p.y > this.ceilingY() || p.x < -this.W / 2 - 60 || p.x > this.W / 2 + 60) {
                this.releaseProjectile(i);
            }
        }
    }

    // BOSS 图鉴：击杀即写入，首杀发一次性军资并立刻落盘防重复
    private recordBossCodex(b: Boss): void {
        if (this.stageConfig) return;
        const key = `${b.tier}_${b.elite}`;
        if (!GD.BOSS_CODEX.some(d => d.key === key)) return;
        const entry = save.bossCodex[key] || { kills: 0, first: false };
        const isFirst = !entry.first;
        entry.kills += 1;
        entry.first = true;
        save.bossCodex[key] = entry;
        if (isFirst) {
            const reward = GD.BOSS_FIRST_KILL_GOLD[b.tier] || 0;
            save.totalGold += reward;
            this.spawnFloat(`首杀 · 军资 +${GD.formatNum(reward)}`, b.x, b.y + 112,
                '#FFD36B', 1.8, 1800);
            this.spawnShock(b.x, b.y, 360, '#FFD36B', 700);
        }
        persist();
    }

    private damageBossAt(index: number, damage: number): number {
        const b = this.bosses[index];
        if (!b || b.spawning) return 0;
        // 与小怪同一规则：难度倍率 × 皮肤加成 × 狂暴 1.5 倍伤害
        damage = Math.max(1, Math.round(damage * this.diffScale() * this.runDamageMult() * this.rageDamageMult()));
        const shown = Math.max(0, Math.min(damage, b.hp));
        if (shown > 0) this.addMerit(shown);
        b.hp -= damage;
        this.redrawBossBar(b);
        if (b.hp > 0) return 0;
        this.runEliteKills++;
        // BOSS 经验：精英 3、大 BOSS 6、超级 BOSS 12
        this.gainXp(GD.xpForTier(b.tier));
        // 击杀提示统一读 BOSS 自身名字，大 BOSS / 超级 BOSS 不再串用精英图集名
        this.bricks += 50;
        this.recordBossCodex(b);
        // 成就事实：BOSS 死亡瞬间记录残血 1% 反杀 / 广告复活后反杀
        const hpRatio = this.playerHP / Math.max(1, this.playerMaxHP());
        if (this.playerHP > 0 && hpRatio <= 0.01) this.runLowHpBossKill = true;
        if (this.reviveAdUsed) this.runAdReviveBossKill = true;
        this.spawnFloat(this.stageConfig
            ? `${b.name}击杀！`
            : `${b.name}击杀！+50军资`,
        b.x, b.y + 60, '#FFC857', 1.5, 1500);
        this.spawnShock(b.x, b.y, 300, '#FFC857', 600);
        // 饰品独立判定、独立外观：精英 18% / 大 BOSS 45% / 超级 BOSS 必掉
        const itemChance = b.tier === 'super' ? 1 : b.tier === 'big' ? 0.45 : 0.18;
        if (Math.random() < itemChance && this.chests.length < CHEST_MAX) {
            this.chests.push({
                node: this.makeChest(b.x + 28, b.y + 12, b.tier),
                x: b.x + 28, y: b.y + 12, age: 0, tier: b.tier,
            });
        }
        // 精英图集 5×4 没有独立死亡行，用末段 5 帧放慢播放，并缓慢倒向一侧后淡出
        const tiltDir = b.sprite.node.scale.x < 0 ? 1 : -1;
        this.playDeathAnim(b.node, b.sprite,
            b.staticArt ? [b.frames[0]] : b.tempArt ? b.frames.slice(0, 3) : b.frames.slice(15, 20),
            150, 320, tiltDir * 72, 30, false, b.tier);
        for (let j = 0; j < 20; j++) {
            this.spawnBlood(
                b.x, b.y,
                (Math.random() - 0.5) * 10,
                -Math.random() * 8 - 2,
                900,
            );
        }
        if (b.bar && b.bar.isValid) b.bar.destroy();
        this.bosses.splice(index, 1);
        // 章末指定 BOSS 死亡立即通关；普通关仍需清完最后一波
        if (this.stageConfig?.def.bossKey === `${b.tier}_${b.elite}`) {
            this.endStage(true, 'boss');
            return 1;
        }
        // 超级 BOSS 被清掉即视为通关该百档，非阻塞提醒存档
        if (b.tier === 'super' && b.milestone > 0) this.showSaveTip(b.milestone);
        return 1;
    }

    // 通关百档里程碑：窄条提示，只提醒暂停回主界面保存，不暂停战斗，10 秒自动收起
    private showSaveTip(milestone: number): void {
        if (this.stageConfig) return;
        if (this.saveTipNode && this.saveTipNode.isValid) this.saveTipNode.destroy();
        const node = mkNode(this.hud, 'SaveTip', 0, -this.H / 2 + 430, 420, 184);
        this.saveTipNode = node;
        mkRect(node, UI.card, 0, -2, 404, 176, 242, 14, UI.goldDeep, 1.5);
        mkLabel(node, '阶段里程碑已达成', 22, UI.gold, 0, 58, 370, 32, { bold: true });
        mkLabel(node, '建议暂停后返回主界面', 18, UI.muted, 0, 28, 370, 26);
        mkLabel(node, '在主界面保存当前进度', 18, UI.muted, 0, 2, 370, 26);
        const btn = mkRect(node, '#3B1714', 0, -50, 150, 58, 255, 12, UI.goldDeep, 1.2);
        mkLabel(btn, '知道了', 20, UI.gold, 0, 0, 140, 40, { bold: true });
        const close = mkLabel(node, '×', 24, UI.muted, 184, 66, 44, 44);
        tap(close.node, () => { if (node.isValid) node.destroy(); });
        tap(btn, () => { if (node.isValid) node.destroy(); });
        setTimeout(() => { if (node.isValid) node.destroy(); }, 10000);
    }

    // ===== 击杀结算 / 击杀里程碑 / 怒气 =====
    private registerKill(count: number): void {
        this.lastKillAt = this.clock;
        // 军资计数：每只怪 1 点，旧碎骨之握已迁入吸血卡
        this.bricks += count;
        this.runRawKills += count;
        if (this.rageMode) this.runRageKills += count;
        if (!this.stageConfig) save.totalKills += count;
        // 单局首次达到 30 杀时触发一次慢动作，本局后续不再重复
        if (!this.runSlowMoDone && this.runRawKills >= 30) {
            this.runSlowMoDone = true;
            this.slowMotionUntil = this.clock + 200;
        }
    }

    // 固定攻击点数折算为普攻与大招倍率；0 级保持原伤害。
    private accountAttackMult(): number {
        return (ACCOUNT_BASE_ATTACK + accountAttackBonus(this.runStatLevels.attack || 0))
            / ACCOUNT_BASE_ATTACK
            * (1 + this.petBuff.atkPct);
    }

    // 灭杀流派：暴击伤害与首领暴击倍率（基础 2 倍 + 毁灭卡 + 基础特训爆伤）
    private critDamageNow(): number {
        return (2 + this.cardLvOf('crit') * 0.1
            + accountCritDamageBonus(this.runStatLevels.critDamage || 0)
            + (this.rageMode ? rageCritDamageBonus(save.matrixLevels.rage.critDamage || 0) : 0))
            * this.accountAttackMult();
    }

    private critBossDamageNow(): number {
        return this.critDamageNow();
    }

    // 狂暴攻击与原狂暴伤害同区相乘；只在狂暴持续期间生效。
    private rageDamageMult(): number {
        return (this.rageMode ? RAGE_DAMAGE_MULT * (1 + rageAttackBonus(save.matrixLevels.rage.attack || 0)) : 1);
    }

    private ultDamageMult(): number {
        return 1 + ultAttackBonus(save.matrixLevels.ult.attack || 0);
    }

    // 人物本体短闪：0.18 秒，只在头像遮罩内提亮；圣剑/战意各自计时，互不覆盖
    private flashPlayer(source: 'ult' | 'rage'): void {
        if (source === 'ult') this.flashUltMs = 180;
        else this.flashRageMs = 180;
        if (this.playerFlashOp) this.playerFlashOp.opacity = 110;
    }

    private activateRage(): void {
        this.rageMode = true;
        if (!this.stageConfig && !save.ragedOnce) {
            save.ragedOnce = true;
            persist();
        }
        this.rageTimeLeft = RAGE_DURATION_MS;
        // 纯冷却：持续 7 秒结束后再进入 7 秒冷却，避免 100% 覆盖
        this.rageCooldownUntil = this.clock + RAGE_DURATION_MS + RAGE_COOLDOWN_MS;
        // 开启战意回复最大生命 10%，与吸血的高频小回区分定位
        this.playerHP = Math.min(this.playerMaxHP(), this.playerHP + Math.max(1, Math.round(this.playerMaxHP() * 0.1)));
        this.shout('战意开始', this.skinFxColor());
        // 不闪屏：只让人物头像短暂亮一下，配合战意贴图与地面冲击波
        this.skillPulse = 1;
        this.flashPlayer('rage');
        // 与刀光同轨迹：沿最近一次出手方向飞出，4.2 秒内渐隐
        this.spawnFxPulse(4200);
    }

    // 战意按钮：纯自动释放，点击仅在就绪时补一次手动释放
    private tryManualRage(): void {
        this.tryActivateRage(false);
    }

    // 手动 / 自动共用同一套就绪判定：真正释放只在 activateRage 内做一次，
    // 冷却与持续状态在释放瞬间写入，后续重复调用会直接失败，避免双触发。
    private tryActivateRage(auto: boolean): boolean {
        if (this.ended || this.paused) return false;
        if (this.rageMode) {
            if (!auto) this.spawnFloat('战意中', this.player.x, this.player.y + 180, this.skinFxColor(), 0.9, 700);
            return false;
        }
        const left = this.rageCooldownRemaining();
        if (left > 0) {
            if (!auto) this.spawnFloat(`战意冷却 ${Math.ceil(left / 1000)}s`,
                this.player.x, this.player.y + 180, '#C9B58E', 0.9, 700);
            return false;
        }
        this.activateRage();
        return true;
    }

    private rageCooldownRemaining(): number {
        return Math.max(0, this.rageCooldownUntil - this.clock);
    }

    // 狂暴按钮进度环：持续时退环，冷却时进环，就绪时满环
    private drawRageButton(): void {
        const r = this.hudRefs;
        const g: Graphics = r.rageCdRing;
        if (!g) return;
        g.clear();
        // 节点已放在图标圆心，以 (0,0) 为圆心；半径与大招共用同一套 k
        const k = this.skillBtnK;
        const radius = this.skillRingR;
        g.lineWidth = Math.max(1.5, 4 * k);
        g.strokeColor = hex('#2A2420', 220);
        g.circle(0, 0, radius);
        g.stroke();
        const active = this.rageMode;
        const left = this.rageCooldownRemaining();
        if (active) {
            const p = Math.max(0, Math.min(1, this.rageTimeLeft / RAGE_DURATION_MS));
            g.lineWidth = Math.max(2, 5 * k);
            g.strokeColor = hex(this.skinFxColor(), 240);
            this.arcPath(g, radius, Math.PI / 2, Math.PI / 2 - Math.PI * 2 * p);
            g.stroke();
        } else if (left > 0) {
            const p = Math.max(0, Math.min(1, left / RAGE_COOLDOWN_MS));
            g.lineWidth = Math.max(2, 5 * k);
            g.strokeColor = hex('#C79A3E', 240);
            this.arcPath(g, radius, Math.PI / 2, Math.PI / 2 - Math.PI * 2 * p);
            g.stroke();
        } else {
            g.lineWidth = Math.max(2, 5 * k);
            g.strokeColor = hex('#FFD36B', 240);
            g.circle(0, 0, radius);
            g.stroke();
        }
        // 就绪辉光：与大招同一套内发光层，就绪时金色、狂暴中跟随皮肤主色
        const gg: Graphics = r.rageIconGlow;
        if (gg) {
            gg.clear();
            if (active || left <= 0) {
                const color = active ? this.skinFxColor() : '#FFE066';
                const steps = 5;
                for (let i = 0; i < steps; i++) {
                    const rr = (8 + 30 * (1 - i / steps)) * k;
                    const aa = Math.round((5 + 20 * (i / steps)) * (active ? 0.75 : 1));
                    gg.fillColor = hex(color, aa);
                    gg.circle(0, 0, rr);
                    gg.fill();
                }
            }
        }
        // 图标状态：就绪纯白、冷却灰金、狂暴中跟随皮肤浅色
        if (r.rageIconArt) {
            r.rageIconArt.color = hex(active ? this.skinFxLightColor()
                : left > 0 ? '#8A7A62' : '#FFFFFF');
        }
        if (r.rageIconOp) r.rageIconOp.opacity = active ? 235 : (left > 0 ? 150 : 255);
        if (r.rageDim) r.rageDim.active = !active && left > 0;
    }


    // 战意放出：与刀光共用出手方向与旋转，沿视线直线飞出后渐隐
    private spawnFxPulse(life: number): void {
        const sf = this.sf(`fx/${save.skins.selected}_rage`) || this.sf('fx/default_rage');
        if (!sf) return;
        const angle = this.lastWaveAngle;
        const align = SKIN_SLASH_ALIGN[save.skins.selected] || SKIN_SLASH_ALIGN.default;
        const p = this.playerNode.getPosition();
        const a = this.avatarNode ? this.avatarNode.getPosition() : { x: 0, y: 0 };
        const ox = Math.cos(angle) * 26 * K;
        const oy = Math.sin(angle) * 26 * K;
        const x = p.x + a.x + ox;
        const y = p.y + a.y + oy;
        // 尺寸与刀光同源：战意 = 武器长度 × 2.42
        const d = WEAPON_LEN * INTENT_SCALE;
        // 旋转复用刀光公式，保证刀锋朝飞行方向
        const angleDeg = (angle - align.rotation + Math.PI) * 180 / Math.PI;
        const node = mkNode(this.skillFxLayer, 'RagePulse', x, y, d, d);
        const sp = mkSprite(node, sf, 0, 0, d, d);
        if (this.fxMat) sp.customMaterial = this.fxMat;
        // 皮肤专属 fx_rage 贴图保留原图，主色轻染让光环跟皮肤同色
        sp.color = hex(this.skinFxLightColor(), 255);
        node.angle = angleDeg;
        setOpacity(node, 235);
        const speed = 900 * K * (1 + this.skinBonus.waveSpeed);
        this.fxPulses.push({
            node, life, maxLife: life, x, y,
            vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, angle: angleDeg,
        });
    }

    // 圣剑：纯冷却自动释放；沿刀光轨迹朝当前目标方向飞出，伤害按圣剑系数独立结算
    private castUltimate(): void {
        audioMgr.play('ult', 0.85, 300);
        this.flashPlayer('ult');
        this.ultCooldownUntil = this.clock + ULT_COOLDOWN_MS;
        // 锁链保持静态：释放只做飘字，不再断链/隐藏/碎片，也不震屏
        this.spawnFloat('圣剑', this.player.x, this.player.y + 130, this.skinFxColor(), 1.8, 1200);
        const dmg = BLADE_HIT_DAMAGE * ULT_DAMAGE_MULT * this.accountAttackMult() * this.ultDamageMult();
        this.fireWave(this.currentAimAngle(), dmg, 99, dmg, 0, 0, { holy: true });
    }

    // 当前出手方向：复用刀光同一套索敌角，保证圣剑与刀光轨迹一致
    private currentAimAngle(): number {
        return this.aimAngleForShot({ claimed: new Set<Monster | Boss>(), shotIdx: 0 });
    }

    // 各皮肤大招素材固有朝向不同，沿用原大招播放时的逐张校准，保证刀尖朝飞行方向
    private ultSpriteAngle(skin = save.skins.selected): number {
        const map: Record<string, number> = {
            default: 180,      // 原图刀尖朝下，转 180
            gapblade: -151,    // 原图刀尖朝左下约 29°
            stormtongue: -135, // 原图锤头朝左下
            bloodbind: -130,   // 原图刃尖朝左下
            ashcrown: -152,    // 原图刀尖朝左下约 28°
        };
        return map[skin] ?? 180;
    }

    // 圣剑命中爆点：尺寸同样由 weaponLen 推导；旋转与刀光同一套公式
    private spawnSaintBurst(x: number, y: number, angle: number): void {
        if (this.ultBurst) { this.ultBurst.node.destroy(); this.ultBurst = null; }
        const sf = this.sf(`fx/${save.skins.selected}_ultimate`) || this.sf('fx/default_ultimate');
        const size = WEAPON_LEN * SAINT_BURST_SCALE;
        const node = mkNode(this.skillFxLayer, 'UltBurst', x, y, size, size);
        const angleDeg = angle * 180 / Math.PI - 90 + this.ultSpriteAngle();
        if (sf) {
            const sp = mkSprite(node, sf, 0, 0, size, size);
            if (this.fxMat) sp.customMaterial = this.fxMat;
            sp.color = hex(this.skinFxLightColor(), 255);
            sp.node.angle = angleDeg;
        }
        const op = setOpacity(node, 235);
        // 炸开存活 620ms → 约 992ms，与飞行段同一倍率延长
        const burstLife = Math.round(620 * ULT_FX_TIME_SCALE);
        this.ultBurst = { node, op, life: burstLife, maxLife: burstLife, spin: 0, angle: angleDeg };
        this.spawnShock(x, y, 190 * K, this.skinFxColor(), 520);
        this.spawnShock(x, y, 100 * K, this.skinFxLightColor(), 380);
        for (let i = 0; i < 16; i++) {
            const a = Math.random() * Math.PI * 2;
            const sp = 2.5 + Math.random() * 4.5;
            this.sparks.push({
                x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
                life: 360 + Math.random() * 260, maxLife: 620,
                size: (2 + Math.random() * 3) * K, color: this.skinFxColor(),
            });
        }
    }

    // 炸开刀光：快速放大并渐隐，结束后销毁
    private updateUltBurst(dtMs: number): void {
        const b = this.ultBurst;
        if (!b || this.paused || this.ended) return;
        b.life -= dtMs;
        const p = Math.max(0, Math.min(1, 1 - b.life / b.maxLife));
        const grow = 1 - (1 - p) * (1 - p);
        const sc = 0.7 + grow * 2;
        b.node.setScale(sc, sc, 1);
        // 收尾用 S 曲线：中段保持亮度，末段平滑归零，不再最后几帧突然消失
        const fade = Math.max(0, 1 - p * p * (3 - 2 * p));
        b.op.opacity = Math.round(235 * fade);
        // 炸开段继续同向自转，随透明度一起收尾，不定格
        b.angle += b.spin * dtMs / 1000;
        b.node.angle = b.angle;
        if (b.life <= 0) {
            b.node.destroy();
            this.ultBurst = null;
        }
    }

    // 当前皮肤主色：只影响技能特效与光环，不改数值
    private skinFxColor(): string {
        const map: Record<string, string> = {
            default: '#FFD36B',
            gapblade: '#8FC8FF',
            stormtongue: '#9DB4FF',
            bloodbind: '#FF6B6B',
            ashcrown: '#FFE066',
        };
        return map[save.skins.selected] || map.default;
    }

    private skinFxLightColor(): string {
        const map: Record<string, string> = {
            default: '#FFF3C4',
            gapblade: '#E8F8FF',
            stormtongue: '#E6ECFF',
            bloodbind: '#FFC9C0',
            ashcrown: '#FFF8D6',
        };
        return map[save.skins.selected] || map.default;
    }

    private shout(text: string, color = '#FFC857'): void {
        this.spawnFloat(text, this.player.x, this.player.y + 130, color, 1.8, 1200);
        this.spawnShock(this.player.x, this.player.y, Math.max(this.W, this.H) * 0.7, color, 800);
    }

    // 血量告急：HUD 层柔和提示，本局只出现一次
    private showHpWarn(): void {
        const r = this.hudRefs;
        if (!r.hpWarn || !r.hpWarn.isValid) return;
        r.hpWarn.active = true;
        r.hpWarnOp.opacity = 0;
        this.hpWarnT = 0;
    }

    // 淡入 0.3s → 停留 → 0.45s 淡出，共约 2.5 秒；不暂停、不打断操作
    private updateHpWarn(dtMs: number): void {
        const r = this.hudRefs;
        if (this.hpWarnT < 0 || !r.hpWarnOp) return;
        this.hpWarnT += dtMs;
        const t = this.hpWarnT;
        let a = 1;
        if (t < 300) a = t / 300;
        else if (t > 2050) a = Math.max(0, (2500 - t) / 450);
        r.hpWarnOp.opacity = Math.round(255 * a);
        if (t >= 2500) {
            this.hpWarnT = -1;
            if (r.hpWarn) r.hpWarn.active = false;
        }
    }

    private rewardRunKills(normalCount: number, bossCount: number): void {
        if (normalCount <= 0 && bossCount <= 0) return;
        this.hpGrowthCounter += normalCount;
        const normalGrowth = Math.floor(this.hpGrowthCounter / 20);
        this.hpGrowthCounter %= 20;
        const growth = normalGrowth + bossCount * 5;
        if (growth > 0) {
            this.maxHPBonus += growth;
            this.playerHP = Math.min(this.playerMaxHP(), this.playerHP + growth);
        }
        // 鲜血·吸血 + 血誓杯：均按击杀数回复最大生命
        const lsLv = this.cardLvOf('lifesteal');
        const bloodLv = this.itemLvOf('blood');
        const accountLs = accountLifestealPerKill(this.runStatLevels.lifesteal || 0);
        if (lsLv > 0 || bloodLv > 0 || accountLs > 0) {
            const maxHp = this.playerMaxHP();
            const healPerKill = maxHp * (0.005 * lsLv + 0.008 * bloodLv + accountLs);
            this.playerHP = Math.min(maxHp, this.playerHP + healPerKill * (normalCount + bossCount));
        }
    }

    // ===== 经验 / 升级三选一 =====
    private gainXp(amount: number): void {
        if (amount <= 0 || this.ended) return;
        amount *= 1 + this.itemLvOf('wisdom') * 0.2;
        const oldMaxHp = this.playerMaxHP();
        this.runXP += amount;
        let guard = 0;
        while (this.runLevel < GD.XP_MAX_LEVEL && guard++ < 50) {
            const need = GD.xpNeed(this.runLevel);
            if (this.runXP < need) break;
            this.runXP -= need;
            this.runLevel++;
            this.cardPicks++;
        }
        if (this.runLevel >= GD.XP_MAX_LEVEL) this.runXP = 0;
        // 升级补回新增的生命上限：当前血同步增加同样数值
        const newMaxHp = this.playerMaxHP();
        if (newMaxHp > oldMaxHp) {
            this.playerHP = Math.min(newMaxHp, this.playerHP + (newMaxHp - oldMaxHp));
        }
        if (this.cardPicks > 0) this.refreshHud(true);
    }

    // 升级面板只在战斗主循环的安全点弹出，避免在遍历怪物数组时插入 UI
    private maybeShowCardChoice(): void {
        if (this.ended || this.paused || this.cardPanel) return;
        if (this.cardPicks > 0) this.showCardChoice();
        else if (this.itemPicks > 0) this.showItemChoice();
    }

    private showCardChoice(): void {
        if (this.ended || this.cardPanel) return;
        const picks = GD.pickCards(this.runLevel, k => this.cardLvOf(k), this.focusSchool, 3,
            0, k => this.cardMaxOf(k));
        if (picks.length === 0) {
            // 所有卡都满级：不弹空面板；若还有待选遗物，继续走饰品面板
            this.cardPicks = 0;
            this.paused = false;
            this.maybeShowCardChoice();
            return;
        }
        this.paused = true;
        // 轻量选择面板：全屏透明拦截保持暂停防误触，但不再遮住战斗画面。
        const root = mkNode(this.modal, 'CardChoice', 0, 0, this.W, this.H);
        root.addComponent(BlockInputEvents);
        this.cardPanel = root;
        const panelW = Math.min(this.W * 0.78, 560);
        const panelH = 292;
        const panelX = -Math.round(this.W * 0.08);
        const panelY = 40;
        const ov = mkNode(root, 'Panel', panelX, panelY, panelW, panelH);
        mkCard(ov, 0, 0, panelW, panelH, {
            fill: '#0B0907', topFill: '#17130F', bottomFill: '#080706',
            stroke: '#79643D', strokeWidth: 1.3, radius: 10, shadow: false,
        }).name = 'PanelBg';
        mkLabel(ov, `等级提升 · 三选一 · 剩余 ${this.cardPicks}`,
            22, UI.gold, 0, panelH / 2 - 26, panelW - 32, 30, { bold: true, wrap: false });

        // 三张紧凑卡横排，放面板中；标题在上方。
        const gap = 10;
        const cardW = (panelW - 28 - gap * 2) / 3;
        const cardH = 208;
        const cardY = -10;
        const step = cardW + gap;
        const innerW = cardW - 18;
        const fontName = 17;
        const fontEffect = 13;
        const lineEffect = Math.round(fontEffect * 1.4);
        // 五流派卡面配色：纯色底压暗保证可读，accent 提亮用于色带/边框/光泽
        const palettes: Record<string, {
            base: string; panel: string; edge: string; name: string; effect: string;
            accent: string; band: string;
        }> = {
            swarm: { base: '#211A12', panel: '#2B2117', edge: '#725A31', name: UI.text, effect: '#D6C6AE', accent: '#E3B45C', band: '#3A2D1B' },
            pierce: { base: '#151D22', panel: '#1D2931', edge: '#4D6578', name: UI.text, effect: '#C4D2DE', accent: '#8FB4D9', band: '#243440' },
            burst: { base: '#251513', panel: '#311B18', edge: '#77433B', name: UI.text, effect: '#E0C4BC', accent: UI.danger, band: '#40221E' },
            skill: { base: '#1D1724', panel: '#281F32', edge: '#625078', name: UI.text, effect: '#D1C3DE', accent: UI.relic, band: '#332740' },
            control: { base: '#12211D', panel: '#182C26', edge: '#3E6D5F', name: UI.text, effect: '#BDD5CB', accent: '#6FD9B8', band: '#1E3830' },
        };
        let locked = false;
        picks.forEach((def, i) => {
            const x = (i - 1) * step;
            const lv = this.cardLvOf(def.key);
            const maxed = lv >= this.cardMaxOf(def.key);
            const pal = palettes[def.school] || palettes.swarm;
            const schoolColor = pal.accent;
            const card = mkNode(ov, 'Card', x, cardY, cardW, cardH);
            const hw = cardW / 2;
            const hh = cardH / 2;
            const ch = Math.max(10, Math.min(14, cardW * 0.09));
            mkCard(card, 0, 0, cardW, cardH, {
                fill: pal.base, topFill: pal.panel, bottomFill: '#050403',
                stroke: schoolColor, strokeWidth: 1.5, glow: schoolColor, glowAlpha: 36,
                radius: ch, accent: schoolColor,
            }).name = 'CardBg';

            // 技能图标：与技能大全一致；吸血使用局内专属图标。
            const artKey = def.key === 'lifesteal' ? 'cardLifesteal' : def.key;
            const icon = this.sf(`skill/${artKey}`);
            if (icon) mkSprite(card, icon, 0, hh - 40, 52, 52);
            else mkSigil(card, 'bolt', 0, hh - 40, 26, schoolColor, 220);

            // 名称 + 等级
            const name = mkLabel(card, def.name, fontName, pal.name, 0, hh - 78, innerW, 24,
                { bold: true, wrap: false });
            name.overflow = Label.Overflow.SHRINK;
            const levelTxt = maxed ? `MAX ${lv}` : `Lv.${lv}/${this.cardMaxOf(def.key)}`;
            mkLabel(card, levelTxt, 13, maxed ? UI.success : UI.gold,
                0, hh - 100, innerW, 20, { bold: true, wrap: false });

            // 下一级效果：一行，换行自动收缩
            const eff = mkLabel(card,
                maxed ? GD.cardEffect(def.key, lv) : GD.cardEffect(def.key, lv + 1),
                fontEffect, '#DCCDB2', 0, -hh + 40, innerW, lineEffect * 2,
                { align: 'center', lineHeight: lineEffect, wrap: true });
            eff.overflow = Label.Overflow.SHRINK;

            // 点击提示
            mkLabel(card, maxed ? '已满级' : '点击选择', 15, maxed ? UI.success : UI.gold,
                0, -hh + 12, innerW, 20, { bold: true, wrap: false });

            // 选中反馈：只亮边框 + 轻微外发光，不加全屏压暗、不闪烁
            const glowNode = mkNode(card, 'SelectGlow', 0, 0, cardW, cardH);
            const gg = glowNode.addComponent(Graphics);
            const glowPath = (inset: number): void => {
                const w = hw - inset, h = hh - inset, c = Math.max(6, ch - inset);
                gg.moveTo(-w + c, h); gg.lineTo(w - c, h);
                gg.lineTo(w, h - c); gg.lineTo(w, -h + c);
                gg.lineTo(w - c, -h); gg.lineTo(-w + c, -h);
                gg.lineTo(-w, -h + c); gg.lineTo(-w, h - c);
                gg.close();
            };
            gg.strokeColor = hex('#FFC857', 26); gg.lineWidth = 9; glowPath(-6); gg.stroke();
            gg.strokeColor = hex('#FFC857', 48); gg.lineWidth = 5; glowPath(-3); gg.stroke();
            gg.strokeColor = hex('#FFD36B', 220); gg.lineWidth = 2.5; glowPath(0.8); gg.stroke();
            gg.strokeColor = hex('#FFE6A8', 150); gg.lineWidth = 1.2; glowPath(2.5); gg.stroke();
            glowNode.active = false;
            tap(card, () => {
                if (locked || this.ended) return;
                locked = true;
                glowNode.active = true;
                // 高亮停留 120ms 再关闭；面板已被替换/销毁时不再结算
                setTimeout(() => {
                    if (!root.isValid || this.cardPanel !== root) return;
                    this.chooseCard(def.key);
                }, 120);
            }, false);
            // 悬停/按压态：手指按下即亮描边，移出或取消时恢复暗底
            card.on(Node.EventType.TOUCH_START, () => {
                if (!locked) glowNode.active = true;
            }, this);
            card.on(Node.EventType.TOUCH_CANCEL, () => {
                if (!locked) glowNode.active = false;
            }, this);
            card.on(Node.EventType.TOUCH_END, () => {
                if (!locked) glowNode.active = false;
            }, this);
        });

        // 刷新：优先消耗已有免费次数，否则消耗本局金币；余额不足时明确置灰。
        const hasFreeReroll = this.runRerolls > 0;
        const canReroll = hasFreeReroll || this.runCoins >= RUN_CARD_REROLL_COINS;
        const rerollText = hasFreeReroll
            ? `免费刷新 ×${this.runRerolls}`
            : `刷新 · ${RUN_CARD_REROLL_COINS} 金币`;
        const rrBtn = mkButton(ov, rerollText, 0, -panelH / 2 - 46, () => {
            if (locked || this.ended) return;
            if (this.runRerolls > 0) this.runRerolls--;
            else if (this.runCoins >= RUN_CARD_REROLL_COINS) this.runCoins -= RUN_CARD_REROLL_COINS;
            else return;
            this.refreshHud(true);
            if (root.isValid) root.destroy();
            this.cardPanel = null;
            this.showCardChoice();
        }, { variant: 'secondary', width: 200, height: 48, fontSize: 17, enabled: canReroll });
        rrBtn.name = 'Rect';
        mkLabel(ov,
            `本局军资 ${GD.formatNum(this.runCoins)} · 每秒 ${accountCoinsPerSecond(this.runAccountLevel)}`,
            13, UI.dim, 0, -panelH / 2 - 82, panelW - 32, 22, { wrap: false });
    }

    private openItemRelic(): void {
        this.itemPicks += 1;
        this.refreshHud(true);
        // 若升级面板正在显示，等选卡结束后再弹；否则在下一帧主循环安全点弹出
        if (!this.cardPanel) this.maybeShowCardChoice();
    }

    private showItemChoice(): void {
        if (this.ended || this.cardPanel || this.itemPicks <= 0) return;
        const candidates = GD.RUN_ITEM_DEFS.filter(def => this.itemLvOf(def.key) < GD.RUN_ITEM_LEVEL_MAX);
        // 随机抽至多 3 种，保证第 4 种也有出现机会
        for (let i = candidates.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
        }
        if (candidates.length === 0) {
            this.itemPicks = 0;
            this.paused = false;
            this.maybeShowCardChoice();
            return;
        }
        this.paused = true;
        const ov = mkNode(this.modal, 'ItemChoice', 0, 0, this.W, this.H);
        ov.addComponent(BlockInputEvents);
        mkRect(ov, UI.bg, 0, 0, this.W, this.H, 232);
        this.cardPanel = ov;
        mkSigil(ov, 'book', 0, 442, 26, UI.relic, 220);
        mkLabel(ov, '远 古 遗 物', 42, UI.relic, 0, 390, 600, 60, { bold: true });
        mkLabel(ov, `选择一件局内饰品 · 剩余 ${this.itemPicks} · 最多 3 种，同种最高 3 级`,
            20, UI.muted, 0, 332, 680, 32);
        const margin = 24;
        const gap = 14;
        const cardW = (this.W - margin * 2 - gap * 2) / 3;
        const cardH = 480;
        const step = cardW + gap;
        candidates.slice(0, 3).forEach((def, i) => {
            const key = def.key;
            const oldLv = this.itemLvOf(key);
            const x = (i - 1) * step;
            const card = mkNode(ov, `Item_${key}`, x, 48, cardW, cardH);
            const innerW = cardW - 24;
            mkCard(card, 0, 0, cardW, cardH, {
                fill: UI.card, topFill: '#2B2132', bottomFill: '#090806',
                stroke: def.color, strokeWidth: 1.6, glow: def.color, glowAlpha: 48,
                radius: 12, accent: def.color,
            }).name = 'Rect';
            mkDivider(card, 0, cardH / 2 - 20, cardW - 52, def.color);
            const gem = mkNode(card, 'RelicGem', 0, 174, 76, 76);
            const g = gem.addComponent(Graphics);
            g.fillColor = hex(def.color, 34);
            g.circle(0, 0, 36); g.fill();
            g.strokeColor = hex(def.color, 110);
            g.lineWidth = 1.2; g.circle(0, 0, 35); g.stroke();
            mkSigil(gem, BATTLE_ITEM_SIGILS[key] || 'crown', 0, 0, 42, def.color, 245);
            mkLabel(card, def.name, 25, UI.text, 0, 110, innerW, 38, { bold: true });
            mkLabel(card, oldLv > 0 ? `Lv.${oldLv} → Lv.${oldLv + 1}` : '新获得 · Lv.1',
                18, def.color, 0, 69, innerW, 28, { bold: true });

            mkLabel(card, oldLv > 0 ? '当 前 效 果' : '尚 未 拥 有', 17, UI.muted,
                0, 36, innerW, 24, { align: 'left', bold: true, wrap: false });
            mkLabel(card, oldLv > 0 ? GD.runItemEffect(key, oldLv) : '—', 20, UI.text,
                0, 8, innerW, 32, { align: 'left', wrap: false });
            mkCard(card, 0, -79, innerW, 100, {
                fill: '#100E0C', stroke: UI.goldDeep, radius: 9, shadow: false,
            }).name = 'Rect';
            mkLabel(card, oldLv > 0 ? '升 级 后' : '获 得 后', 17, UI.gold,
                0, -54, innerW - 16, 24, { align: 'left', bold: true, wrap: false });
            mkLabel(card, GD.runItemEffect(key, oldLv + 1), 20, UI.gold,
                0, -91, innerW - 16, 42, { align: 'left' });
            const replaceIdx = oldLv > 0 ? -1 : this.itemOrder.length >= GD.RUN_ITEM_SLOT_MAX ? 0 : -1;
            const replaceKey = replaceIdx >= 0 ? this.itemOrder[replaceIdx] : '';
            const replaceDef = replaceKey ? GD.runItemDef(replaceKey) : null;
            const footer = oldLv > 0
                ? '升级后持续到本局结束'
                : replaceDef ? `获得后替换：${replaceDef.name}` : '将放入空饰品槽';
            mkLabel(card, footer, 17, replaceDef ? UI.danger : UI.muted,
                0, -151, innerW, 42);
            mkCard(card, 0, -207, cardW - 24, 50, {
                fill: '#3B1714', stroke: UI.goldDeep, radius: 9, shadow: false,
                topFill: '#D66A35',
            }).name = 'Rect';
            mkLabel(card, '点 击 选 择', 20, UI.gold, 0, -207, innerW, 32, { bold: true });
            tap(card, () => this.chooseRunItem(key), false);
        });
        mkCard(ov, 0, -258, this.W - 48, 66, {
            fill: UI.card, stroke: '#59466D', radius: 10, shadow: false,
        }).name = 'Rect';
        mkLabel(ov, this.itemSummary(), 18, UI.muted, 0, -258, this.W - 80, 52);
        mkLabel(ov, '饰品仅在本局生效，不增加永久军资或图鉴', 17, UI.dim,
            0, -330, this.W - 60, 28, { wrap: false });
    }

    private chooseRunItem(key: string): void {
        const def = GD.runItemDef(key);
        if (!def || this.ended || this.itemPicks <= 0) return;
        const oldLv = this.itemLvOf(key);
        if (oldLv >= GD.RUN_ITEM_LEVEL_MAX) return;
        if (oldLv > 0) {
            this.itemLv[key] = oldLv + 1;
        } else {
            if (this.itemOrder.length >= GD.RUN_ITEM_SLOT_MAX) {
                const removed = this.itemOrder.shift();
                if (removed) delete this.itemLv[removed];
            }
            this.itemOrder.push(key);
            this.itemLv[key] = 1;
        }
        this.itemPicks = Math.max(0, this.itemPicks - 1);
        if (this.cardPanel && this.cardPanel.isValid) this.cardPanel.destroy();
        this.cardPanel = null;
        this.refreshHud(true);
        if (this.itemPicks > 0) {
            this.showItemChoice();
            return;
        }
        this.paused = false;
        this.maybeShowCardChoice();
    }

    private chooseCard(key: string): void {
        const def = GD.cardDef(key);
        if (!def) return;
        const lv = this.cardLvOf(key);
        if (lv >= this.cardMaxOf(key)) return;
        this.cardLv[key] = lv + 1;
        if (this.cardPanel && this.cardPanel.isValid) this.cardPanel.destroy();
        this.cardPanel = null;
        this.cardPicks = Math.max(0, this.cardPicks - 1);
        this.refreshHud(true);
        if (this.cardPicks > 0) {
            this.showCardChoice();
            return;
        }
        this.paused = false;
        this.maybeShowCardChoice();
    }

    // ===== 拾取 =====
    // 遗物匣：原「能量宝箱」随能量系统移除，这里只保留紫色饰品匣外观
    private makeChest(x: number, y: number, tier: BossTier): Node {
        const size = 60;
        const body = '#2B2140';
        const lid = '#59417D';
        const edge = '#C9A6FF';
        const n = mkNode(this.pickupLayer, 'ItemRelic', x, y, size, size);
        mkCard(n, 0, -4, size - 2, size * 0.77, {
            fill: body, topFill: lid, stroke: edge, strokeWidth: 1.6,
            glow: edge, glowAlpha: 36, radius: 5,
        }).name = 'Rect';
        mkRect(n, lid, 0, size * 0.27, size - 2, size * 0.27, 255, 4, edge, 1);
        // 紫色遗物匣使用线性纹章
        mkSigil(n, 'book', 0, -3, size * 0.4, '#E4D2FF', 240);
        return n;
    }

    private updatePickups(dtMs: number): void {
        const cx = this.player.x, cy = this.player.y;
        for (let i = this.chests.length - 1; i >= 0; i--) {
            const ch = this.chests[i];
            ch.age += dtMs;
            if (ch.age < 250) continue;
            const dx = cx - ch.x, dy = cy - ch.y;
            const dist = Math.sqrt(dx * dx + dy * dy) || 1;
            if (dist < 42 * K) {
                ch.node.destroy();
                this.chests.splice(i, 1);
                this.openItemRelic();
            } else {
                const step = Math.min(dist, Math.min(900, 160 + (ch.age - 250) * 0.55) * dtMs / 1000 * K);
                ch.x += dx / dist * step;
                ch.y += dy / dist * step;
                ch.node.setPosition(ch.x, ch.y, 0);
            }
        }
    }

    // ===== 底部链条牢笼栅栏 =====
    // 暗金黑铁风格：铁笼前脸 + 双横梁 + 竖栏 + 环环相扣的锁链 + 端柱，端柱直落底框形成衔接
    private drawFence(): void {
        const g = this.fenceNode.addComponent(Graphics);
        const W = this.W;
        const y0 = this.fenceY;
        // 栏体再压窄一档：总高 16（原 22），上下横梁各收薄，锁链等比缩小、下垂幅度同步减小
        const bot = y0 - 5;
        const top = y0 + 11;
        this.fenceTopY = top;
        const x0 = 26, x1 = W - 26;

        // 铁笼背板：压住后方怪物的下半身，让“隔着栅栏”更实
        g.fillColor = hex('#070503', 252);
        g.rect(x0 - 4, bot - 4, x1 - x0 + 8, top - bot + 10); g.fill();

        // 竖栏（粗铁条 + 金边），与左右边框同一套暗金黑铁
        for (let x = x0 + 18; x < x1 - 10; x += 34) {
            g.fillColor = hex('#3E3322');
            g.rect(x - 4, bot, 8, top - bot); g.fill();
            g.strokeColor = hex('#B08C3E', 220);
            g.lineWidth = 1.2;
            g.moveTo(x - 2.2, bot + 3); g.lineTo(x - 2.2, top - 3);
            g.stroke();
        }

        // 横梁：暗铁底 + 双金边 + 内高光，两端收口
        const rail = (y: number, h: number) => {
            g.fillColor = hex('#2B2418'); g.rect(x0, y, x1 - x0, h); g.fill();
            g.strokeColor = hex('#B08C3E', 255); g.lineWidth = 2.4;
            g.rect(x0, y, x1 - x0, h); g.stroke();
            g.strokeColor = hex('#E8C87A', 190); g.lineWidth = 1;
            g.moveTo(x0 + 3, y + h - 2.2); g.lineTo(x1 - 3, y + h - 2.2);
            g.stroke();
        };
        rail(bot, 8);
        rail(top, 7);

        // 锁链：环环相扣。扁环与侧立环交替叠压，逐环左→右绘制，
        // 后一环压住前一环的孔口，就形成“穿过上一环”的穿插关系；
        // 每环四层：投影 → 环身亮面 → 孔内壁暗边 → 双段高光。
        const n = Math.max(10, Math.floor((x1 - x0 - 56) / 4.3));
        for (let i = 0; i <= n; i++) {
            const t = i / n;
            const cx = x0 + 28 + t * (x1 - x0 - 56);
            const cy = top - 1 - 7 * Math.sin(Math.PI * t) + (i % 2 === 0 ? 0.3 : -0.3);
            const flat = i % 2 === 0;
            const rx = flat ? 3.7 : 2.1;
            const ry = flat ? 2.1 : 3.4;
            // 1) 投影：压在背板或前一环上，制造层叠深度
            g.strokeColor = hex('#000000', 200); g.lineWidth = 2.2;
            g.ellipse(cx + 0.55, cy - 1.15, rx + 0.1, ry + 0.1); g.stroke();
            // 2) 环身：统一亮金 #FFD36B，靠孔口暗边与高光保留金属层次
            g.strokeColor = hex('#FFD36B', 255); g.lineWidth = 1.7;
            g.ellipse(cx, cy, rx, ry); g.stroke();
            g.strokeColor = hex(flat ? '#C79A3E' : '#A87A2E', 200); g.lineWidth = 0.5;
            g.ellipse(cx, cy - 0.6, Math.max(0.5, rx - 0.35), Math.max(0.4, ry - 0.35)); g.stroke();
            // 3) 孔口：不填底色，让后一环的环身穿过来才看得见；只压一道内壁暗边做出孔深
            g.strokeColor = hex('#0A0703', 220); g.lineWidth = 0.55;
            g.ellipse(cx, cy + 0.45, Math.max(0.5, rx - 0.9), Math.max(0.4, ry - 0.9)); g.stroke();
            // 4) 高光：左上主光为主，右下只留一点金属反光
            g.strokeColor = hex('#FFE9B4', flat ? 245 : 175); g.lineWidth = 0.65;
            g.moveTo(cx - rx * 0.74, cy + ry * 0.36);
            g.lineTo(cx - rx * 0.05, cy + ry * 1.0);
            g.stroke();
            g.strokeColor = hex('#FFF3D2', 70); g.lineWidth = 0.45;
            g.moveTo(cx + rx * 0.48, cy - ry * 0.9);
            g.lineTo(cx + rx * 0.84, cy - ry * 0.34);
            g.stroke();
        }

        // 端柱：从底框竖直立起，金箍 + 菱形柱头 + 铆钉（与左右边框的菱形件呼应）
        for (const px of [x0, x1]) {
            g.fillColor = hex('#1A150F');
            g.rect(px - 9, 22, 18, top + 22 - 22); g.fill();
            g.strokeColor = hex('#B08C3E', 235); g.lineWidth = 1.5;
            g.rect(px - 9, 22, 18, top + 22 - 22); g.stroke();
            g.fillColor = hex('#8C6A2A');
            g.rect(px - 10, top + 5, 20, 4); g.fill();
            g.fillColor = hex('#C9A24A', 245);
            g.moveTo(px, top + 11); g.lineTo(px + 7, top + 20); g.lineTo(px, top + 29); g.lineTo(px - 7, top + 20); g.close();
            g.fill();
            g.strokeColor = hex('#F4DA98', 200); g.lineWidth = 0.9; g.stroke();
            g.fillColor = hex('#E0BC6A', 210);
            for (let y = 40; y < top; y += 28) {
                g.circle(px, y, 1.8); g.fill();
            }
        }

        // 梁上铆钉
        g.fillColor = hex('#C9A24A', 220);
        for (let x = x0 + 26; x < x1 - 14; x += 76) {
            g.circle(x, bot + 5, 2); g.fill();
            g.circle(x, top + 4, 1.6); g.fill();
        }
    }

    // ===== 敌人行为 =====
    // 怪物横向分离：只调整站位，不改移动速度、攻击间隔与伤害
    // 网格分桶：按 SEPARATE_CELL 分格，只比较 3×3 相邻格，避免 O(n²)
    private separateMonsters(): void {
        const list = this.monsters;
        const n = list.length;
        if (n < 2) return;
        const cell = SEPARATE_CELL;
        const buckets = new Map<number, number[]>();
        for (let i = 0; i < n; i++) {
            const m = list[i];
            const key = (Math.floor(m.x / cell) + 1024) * 4096 + (Math.floor(m.y / cell) + 1024);
            let arr = buckets.get(key);
            if (!arr) { arr = []; buckets.set(key, arr); }
            arr.push(i);
        }
        for (let i = 0; i < n; i++) {
            const a = list[i];
            const gx = Math.floor(a.x / cell);
            const gy = Math.floor(a.y / cell);
            for (let ox = -1; ox <= 1; ox++) {
                for (let oy = -1; oy <= 1; oy++) {
                    const arr = buckets.get(((gx + ox) + 1024) * 4096 + ((gy + oy) + 1024));
                    if (!arr) continue;
                    for (let k = 0; k < arr.length; k++) {
                        const j = arr[k];
                        if (j <= i) continue;
                        const b = list[j];
                        const minD = (a.size + b.size) * 0.45;
                        const dy = a.y - b.y;
                        if (Math.abs(dy) > minD) continue;
                        const dx = a.x - b.x;
                        if (Math.abs(dx) >= minD) continue;
                        const sign = dx === 0 ? (i % 2 === 0 ? 1 : -1) : Math.sign(dx);
                        const push = Math.min(3.2 * K, (minD - Math.abs(dx)) * 0.35);
                        a.x += sign * push;
                        b.x -= sign * push;
                        // 纵向最小间距：横向重叠时补一点上下错位，避免完全叠在同一 y
                        const minGapY = (a.size + b.size) * SEPARATE_VERTICAL_RATIO;
                        if (Math.abs(dy) < minGapY) {
                            const signY = dy === 0 ? (i % 2 === 0 ? 1 : -1) : Math.sign(dy);
                            const pushY = Math.min(2.4 * K, (minGapY - Math.abs(dy)) * 0.25);
                            a.y += signY * pushY;
                            b.y -= signY * pushY;
                        }
                    }
                }
            }
        }
    }

    // 栅栏上沿（锁链实际绘制位置）+ 贴图可见底边下探量 = 怪物脚底可站立的最高线
    // 普通怪脚底基线 footY/cell=0.96875，首领头像包围盒底边约在 0.9625 处
    private fenceStopY(footDrop: number): number {
        return this.fenceTopY + 2 + Math.max(0, footDrop);
    }

    private ceilingY(): number {
        // 战斗区顶部不可见边界：低于顶部 HUD 战旗下沿约 20px
        return this.H - HUD_BANNER_BLOCK_H - BATTLE_TOP_GAP;
    }

    private updateEnemies(dtMs: number): void {
        const cx = this.player.x;
        // 目标点改为底部栅栏线：怪物在自身横向位置向下扑到栅栏再出手
        // 移动速度：每档 +0.4%，累计封顶 +200%（500 档约 +200%），仍受栅栏/顶部夹取
        const diffSpeed = 1 + Math.min(2, Math.max(0, this.difficulty - 1) * 0.004);
        this.separateMonsters();
        for (let i = this.monsters.length - 1; i >= 0; i--) {
            const m = this.monsters[i];
            // 入场保护：淡入 + 免疫；结束后才允许起手/开火/啃咬
            const entering = this.updateSpawnEntry(m);
            const moveScale = this.mobMoveScale(m);
            // 脚底贴图有少量下探，栅栏线按各档图高补偿，避免贴图插进锁链
            const stopY = this.fenceStopY(m.footDrop);
            // 射手停在栅栏后方的固定距离，不参与贴身接触
            const holdY = m.behavior === 'shooter' ? stopY + SHOOTER_STANDOFF * K : stopY;
            let speedMul = 1;
            const oldY = m.y;
            // 冲撞兵：接近→预备（停步压扁）→冲刺→撞栅栏回气→恢复行走；入场中不启动
            if (!entering && m.behavior === 'charger') {
                if (m.state === 'walk') {
                    // 只有还没贴到栅栏时才起手，避免站在栅栏前反复预备
                    if (m.y > stopY + 6 && m.y - stopY <= CHARGE_TRIGGER_DIST * K) {
                        m.state = 'windup';
                        m.stateUntil = this.clock + CHARGE_WINDUP_MS;
                        m.sprite.node.setScale(1.16, 0.84, 1);
                    }
                } else if (m.state === 'windup') {
                    speedMul = 0;
                    if (this.clock >= m.stateUntil) {
                        m.state = 'dash';
                        m.stateUntil = this.clock + CHARGE_DASH_MS;
                        m.sprite.node.setScale(0.9, 1.14, 1);
                    }
                } else if (m.state === 'dash') {
                    speedMul = CHARGE_DASH_SPEED;
                    if (this.clock >= m.stateUntil) {
                        m.state = 'recover';
                        m.stateUntil = this.clock + CHARGE_RECOVER_MS;
                        m.sprite.node.setScale(1, 1, 1);
                    }
                } else {
                    speedMul = 0;
                    if (this.clock >= m.stateUntil) m.state = 'walk';
                }
            }
            // 只向下逼近各自停靠线，横向保持自己的站位
            if (m.y > holdY + 1) {
                const step = m.speed * 0.85 * moveScale * diffSpeed * speedMul * (dtMs / 16.67) * K;
                m.y = Math.max(holdY, m.y - step);
            }
            // 每帧再钳一次：分离与偏移都不会把身体带出通道；下界停靠线、上界视野外缓冲
            m.x = this.clampToLane(m.x, m.size);
            m.y = Math.max(holdY, Math.min(this.ceilingY(), m.y));
            const moved = Math.max(0, oldY - m.y);
            const moving = m.y > holdY + 1 && speedMul > 0;
            if (m.staticArt && moved > 0.01) {
                // 每跨过约半个贴图高度完成一个步态循环；移动越快，脚步自然越快。
                const stride = Math.max(28, Math.min(90, m.artHeight * 0.28));
                m.walkPhase = (m.walkPhase + moved / stride) % 1;
            }
            m.node.setPosition(m.x, m.y, 0);

            // 射手：到达停靠线后每 2 秒发射一颗慢速弹丸（首次 600ms 后）；入场中不开火
            if (!entering && m.behavior === 'shooter' && m.y <= holdY + 2) {
                if (m.fireAt <= 0) m.fireAt = this.clock + 600;
                else if (this.clock >= m.fireAt) {
                    this.fireProjectile(m);
                    m.fireAt = this.clock + SHOOTER_INTERVAL_MS;
                }
            }

            const atFence = !entering && m.behavior !== 'shooter' && m.y <= stopY + 2;
            const atk = atFence ? ((this.clock % 320) / 320) : 0;
            this.updateMonsterFrame(m, atk, moving);

            // 啃咬：贴线后每 BITE_INTERVAL_MS 咬一次；咬前 BITE_WINDUP_MS 挤压前摇
            if (atFence) {
                if (m.biteAt <= 0) m.biteAt = this.clock + BITE_INTERVAL_MS;
                const windupStart = m.biteAt - BITE_WINDUP_MS;
                const winding = this.clock >= windupStart && this.clock < m.biteAt;
                if (winding) {
                    const p = Math.min(1, (this.clock - windupStart) / BITE_WINDUP_MS);
                    m.node.setScale(1 + 0.12 * p, 1 - 0.14 * p, 1);
                } else {
                    m.node.setScale(1, 1, 1);
                }
                if (this.clock >= m.biteAt) {
                    m.biteAt = this.clock + BITE_INTERVAL_MS;
                    m.node.setScale(1, 1, 1);
                    if (this.clock >= this.contactInvulnUntil) {
                        // 贴身攻击按档位几何放大，普通怪保持原基础曲线；伤害用独立的 ×1.09/档
                        const baseAtk = 5 + Math.min(10, Math.floor(this.difficulty / 4));
                        if (this.hurtPlayer(Math.round(baseAtk * (MOB_TIER_ATK[m.tier] || 1) * this.atkScale()),
                            m.tier === 'boss' ? baseAtk * 1.5 : baseAtk, m)) return;
                    }
                }
            } else {
                m.biteAt = 0;
                m.node.setScale(1, 1, 1);
            }
        }
        this.updateProjectiles(dtMs);
        for (const b of this.bosses) {
            // 首领同样有入场保护；入场中不进入啃咬节奏
            const entering = this.updateBossEntry(b);
            const moveScale = this.mobMoveScale(b);
            // 首领头像包围盒下探约 0.238 倍图宽，抬起同样高度后才不压进锁链
            const stopY = this.fenceStopY(b.footDrop);
            const oldY = b.y;
            if (b.y > stopY + 1) {
                const step = b.speed * 0.85 * moveScale * (dtMs / 16.67) * K;
                b.y = Math.max(stopY, b.y - step);
            }
            if (b.staticArt && oldY > b.y + 0.01) {
                b.walkPhase = (b.walkPhase + (oldY - b.y) / Math.max(54, b.artHeight * 0.34)) % 1;
            }
            b.x = this.clampToLane(b.x, b.size);
            // 首领同样被拦在栅栏外侧，只能隔着栅栏出手
            b.y = Math.max(stopY, Math.min(this.ceilingY(), b.y));
            b.node.setPosition(b.x, b.y, 0);
            // 血条限制在战斗区内，不压顶部战旗和难度文字
            b.bar.setPosition(b.x, Math.min(b.y + this.bossBarOffset(b.size, b.artHeight, b.staticArt), this.ceilingY() - 40), 0);
            this.updateBossFrame(b, b.y > stopY + 1);
            // 首领同样进入啃咬节奏：贴线后 1200ms 一次，咬前 250ms 挤压前摇
            const atFence = !entering && b.y <= stopY + 2;
            let biteScaleX = 1;
            let biteScaleY = 1;
            if (atFence) {
                if (b.biteAt <= 0) b.biteAt = this.clock + BITE_INTERVAL_MS;
                const windupStart = b.biteAt - BITE_WINDUP_MS;
                if (this.clock >= windupStart && this.clock < b.biteAt) {
                    const p = Math.min(1, (this.clock - windupStart) / BITE_WINDUP_MS);
                    biteScaleX = 1 + 0.1 * p;
                    biteScaleY = 1 - 0.12 * p;
                }
            } else {
                b.biteAt = 0;
            }
            b.sprite.node.setScale((b.x < cx ? 1 : -1) * biteScaleX, biteScaleY, 1);
            if (atFence && this.clock >= b.biteAt) {
                b.biteAt = this.clock + BITE_INTERVAL_MS;
                if (this.clock >= this.contactInvulnUntil) {
                    if (this.hurtPlayer(Math.round((10 + Math.min(15, Math.floor(this.difficulty / 2))) * this.atkScale()),
                        10 + Math.min(15, Math.floor(this.difficulty / 2)), b)) return;
                }
            }
        }
        this.drawChillGround();
        this.refreshHud();
    }

    // 底线被突破：统一扣血与死亡判定
    private hurtPlayer(dmg: number, atk: number = dmg,
        attacker: Monster | Boss | null = null): boolean {
        // 开局护盾期间完全免伤
        if (this.clock < this.shieldUntil) return false;
        // 皮肤减伤之外，狂暴期间再减伤 30%
        let real = Math.max(1, Math.round(dmg * (1 - this.skinBonus.contactResist) * (this.rageMode ? 0.7 : 1)));
        // 单次接触伤害上限 = 该怪物自身攻击 × 1.5，不改怪物攻击数值
        const hitCap = Math.max(1, Math.floor(atk * CONTACT_CAP_MULT));
        if (real > hitCap) real = hitCap;
        // 再叠一层硬上限：不超过玩家当前血量的 35%，保证满血起至少能挨三下
        const hpCap = Math.max(1, Math.floor(this.playerHP * CONTACT_HP_CAP_RATIO));
        if (real > hpCap) real = hpCap;
        // 首次跌破最大生命 30% 时提示一次；之后回血再跌破也不重复
        const maxHp = this.playerMaxHP();
        const wasAbove = this.playerHP > maxHp * 0.3;
        this.playerHP -= real;
        // 锈钉·反伤：承伤后按比例反弹给攻击者（弹幕打玩家不算攻击者，跳过）
        if (this.petBuff.reflectRate > 0 && attacker) {
            const reflectDmg = Math.max(1, Math.round(real * this.petBuff.reflectRate));
            const a = attacker as any;
            if (a && a.hp !== undefined && a.hp > 0) {
                a.hp -= reflectDmg;
                a.hitUntil = this.clock + 200;
                this.spawnFloat(`反伤 ${reflectDmg}`, a.x, a.y + 60, '#FFB070', 1.2, 600);
                // 反伤击杀：经验/战功/金币走正常结算链路（让 update 循环自然处理 hp<=0）
            }
        }
        if (!this.hpWarnShown && wasAbove && this.playerHP > 0 && this.playerHP <= maxHp * 0.3) {
            this.hpWarnShown = true;
            this.showHpWarn();
        }
        this.contactInvulnUntil = this.clock + 500;
        this.shake = Math.max(this.shake, 1.2);
        this.hitGlow = Math.max(this.hitGlow, 1);
        this.spawnFloat(`-${GD.formatNum(real)}`, this.player.x, this.player.y + 100, '#FF4444', 1.4, 700);
        if (this.playerHP <= 0) {
            // 免死符：优先消耗一次复活，回半血并给 2 秒无敌
            if (this.reviveLeft > 0) {
                this.reviveLeft--;
                this.runReviveUsed += 1;
                this.playerHP = Math.max(1, Math.round(maxHp * 0.5));
                this.contactInvulnUntil = this.clock + 2000;
                this.spawnFloat('复活', this.player.x, this.player.y + 120, '#FFD36B', 1.8, 1200);
                this.spawnShock(this.player.x, this.player.y, 280, '#FFD36B', 700);
                this.refreshHud();
                return false;
            }
            // 免死符用尽后，给一次看广告复活的机会（每局一次）
            if (!this.reviveAdUsed && !this.stageConfig) {
                this.offerReviveAd();
                return false;
            }
            this.playerHP = 0;
            this.refreshHud();
            this.endGame();
            return true;
        }
        return false;
    }

    // 死亡后的广告复活入口：暂停战斗，给一次选择机会
    private offerReviveAd(): void {
        if (this.revivePrompt || this.reviveAdUsed || this.ended) return;
        this.paused = true;
        this.playerHP = 0;
        this.refreshHud();
        const ov = mkNode(this.modal, 'ReviveAd', 0, 0, this.W, this.H);
        ov.addComponent(BlockInputEvents);
        mkRect(ov, UI.bg, 0, 0, this.W, this.H, 218);
        this.revivePrompt = ov;
        const panel = mkCard(ov, 0, 0, 566, 380, {
            fill: UI.card, topFill: '#2A1714', stroke: '#6B5738',
            glow: UI.redBright, glowAlpha: 42, radius: 14,
        });
        panel.name = 'Rect';
        mkSigil(panel, 'skull', -150, 132, 30, UI.danger, 220);
        mkLabel(panel, '阵 亡', 36, UI.danger, 0, 132, 520, 48, { bold: true });
        mkLabel(panel, '看广告可原地复活一次', 21, UI.text, 0, 82, 520, 32);
        mkLabel(panel, '回复 50% 生命 · 3 秒无敌 · 清空身边怪物', 17, UI.muted, 0, 44, 530, 28);
        mkButton(panel, '看 广 告 复 活', 0, -36, () => this.claimReviveAd(),
            { variant: 'primary', width: 350, height: 72, fontSize: 24 }).name = 'Rect';
        mkButton(panel, '放 弃', 0, -128, () => this.declineReviveAd(),
            { variant: 'ghost', width: 240, height: 64, fontSize: 21 }).name = 'Rect';
    }

    private claimReviveAd(): void {
        if (!this.revivePrompt || this.reviveAdLoading) return;
        this.reviveAdLoading = true;
        showRewardedAd(REWARDED_AD_UNIT_REVIVE).then(res => {
            this.reviveAdLoading = false;
            if (!this.revivePrompt || this.ended) return;
            if (res === 'completed') {
                this.reviveAdUsed = true;
                this.runReviveUsed += 1;
                this.closeRevivePrompt();
                this.applyAdRevive();
                return;
            }
            this.showReviveAdFailure(res === 'unavailable' ? '广告暂不可用' : '广告未完成');
        });
    }

    private declineReviveAd(): void {
        this.closeRevivePrompt();
        this.paused = false;
        this.endGame();
    }

    // 广告未拿到奖励：明确提示，按未获得处理，再进入结算
    private showReviveAdFailure(title: string): void {
        this.closeRevivePrompt();
        const ov = mkNode(this.modal, 'ReviveAdFail', 0, 0, this.W, this.H);
        ov.addComponent(BlockInputEvents);
        mkRect(ov, UI.bg, 0, 0, this.W, this.H, 218);
        this.revivePrompt = ov;
        const panel = mkCard(ov, 0, 0, 540, 320, {
            fill: UI.card, topFill: '#2A1714', stroke: '#6B5738', radius: 14,
        });
        panel.name = 'Rect';
        mkSigil(panel, 'skull', 0, 140, 22, UI.danger, 190);
        mkLabel(panel, title, 28, UI.danger, 0, 102, 500, 42, { bold: true });
        mkLabel(panel, '按未获得处理，本局无法复活', 18, UI.muted, 0, 58, 500, 30);
        mkButton(panel, '继 续 结 算', 0, -48, () => {
            this.closeRevivePrompt();
            this.paused = false;
            this.endGame();
        }, { variant: 'primary', width: 320, height: 72, fontSize: 23 }).name = 'Rect';
    }

    private applyAdRevive(): void {
        const maxHp = this.playerMaxHP();
        this.playerHP = Math.max(1, Math.round(maxHp * 0.5));
        this.shieldUntil = Math.max(this.shieldUntil, this.clock + 3000);
        this.contactInvulnUntil = Math.max(this.contactInvulnUntil, this.clock + 3000);
        this.clearMonstersAround(this.player.x, this.player.y,
            Math.min(this.W, this.H) * REVIVE_CLEAR_RATIO);
        this.spawnShock(this.player.x, this.player.y, 420, '#FFD36B', 800);
        this.spawnFloat('复活 · 3 秒无敌', this.player.x, this.player.y + 140, '#FFD36B', 2, 1500);
        this.paused = false;
        this.refreshHud();
    }

    private closeRevivePrompt(): void {
        if (this.revivePrompt && this.revivePrompt.isValid) this.revivePrompt.destroy();
        this.revivePrompt = null;
    }

    // 只清普通小怪与弹丸，不结算击杀/军资，也不影响精英与首领
    private clearMonstersAround(x: number, y: number, r: number): void {
        const r2 = r * r;
        for (let i = this.monsters.length - 1; i >= 0; i--) {
            const m = this.monsters[i];
            const dx = m.x - x, dy = m.y - y;
            if (dx * dx + dy * dy > r2) continue;
            if (m.node && m.node.isValid) m.node.destroy();
            this.monsters.splice(i, 1);
        }
        for (let i = this.projectiles.length - 1; i >= 0; i--) {
            const p = this.projectiles[i];
            const dx = p.x - x, dy = p.y - y;
            if (dx * dx + dy * dy > r2) continue;
            if (p.node && p.node.isValid) p.node.destroy();
            this.projectiles.splice(i, 1);
        }
    }

    private updateMonsterFrame(m: Monster, atkProg: number, moving = false): void {
        if (m.staticArt) {
            if (m.frameIdx !== 0) {
                m.frameIdx = 0;
                const f = m.frames[0];
                if (f) m.sprite.spriteFrame = f;
            }
            const p = m.walkPhase * Math.PI * 2;
            const gait = Math.sin(p);
            const step = Math.abs(Math.sin(p));
            const h = m.artHeight;
            const heavy = m.artIndex === 4 || m.artIndex === 5 || m.artIndex >= 7 || m.tier !== 'normal';
            const hound = m.artIndex === 3;
            // 2=喷吐者，6=术士，8/9=深渊古主：漂浮/游动；其余为落脚步态。
            const floating = m.artIndex === 2 || m.artIndex === 6 || m.artIndex === 8 || m.artIndex === 9;
            const energy = moving ? 1 : atkProg > 0 ? 0.55 : 0.18;
            const lift = floating ? (3.2 + Math.sin(p * 2) * 2.0) * energy
                : step * (heavy ? 3.8 : 5.2) * energy;
            const roll = floating ? Math.sin(p) * 1.5 : gait * (hound ? 2.2 : heavy ? 1.6 : 3.2) * energy;
            const swayX = Math.sin(p) * (heavy ? 1.6 : 2.8) * energy;
            const squash = moving && !floating ? step * (heavy ? 0.026 : 0.038) : 0;
            let sx = 1 + squash;
            let sy = 1 - squash;
            if (m.behavior === 'charger') {
                if (m.state === 'windup') { sx = 1.16; sy = 0.84; }
                else if (m.state === 'dash') { sx = 0.9; sy = 1.14; }
            }
            // 受击只做短促缩放，不修改颜色、血量或碰撞。
            if (this.clock < m.hitUntil) { sx *= 1.035; sy *= 0.975; }
            m.sprite.node.setScale(sx, sy, 1);
            m.sprite.node.setPosition(swayX, h / 2 + lift * K, 0);
            m.sprite.node.angle = roll;
            return;
        }
        // 三套新图集只有行走帧（0→1→2→1 循环），待机/攻击/受击复用行走帧，
        // 只改播放速度兜住动作段，保证任何状态下都在动、不会站桩或消失。
        const seq = [0, 1, 2, 1];
        let idx: number;
        if (this.clock < m.hitUntil) {
            // 受击 240ms 内快播一轮步伐（无独立受击段），伤害飘字保持原逻辑
            const hitProg = 1 - (m.hitUntil - this.clock) / 240;
            idx = seq[Math.min(3, Math.max(0, Math.floor(hitProg * 4)))];
        } else if (atkProg > 0) {
            // 攻击：同样无独立攻击段，用更快的步伐循环代替
            idx = seq[Math.min(3, Math.floor(atkProg * 4))];
        } else {
            // 向下行走：500ms 走完 0→1→2→1（8fps），与素材标注一致
            const walkPhase = (this.clock / 500 + m.bob) % 1;
            idx = seq[Math.floor(walkPhase * 4) % 4];
        }
        if (idx !== m.frameIdx) {
            m.frameIdx = idx;
            const f = m.frames[idx] || this.gruntFrames[8 + idx];
            if (f) m.sprite.spriteFrame = f;
        }
        // 脚底基线按当前档位格高统一（footY/cell=0.96875），换帧不上下跳也不陷地
        m.sprite.node.setPosition(0, m.artSize * MOB_FOOT_ANCHOR, 0);
        m.sprite.node.angle = 0;
        // 占位体没有受击帧：用根节点轻微缩放脉冲替代，保持打击反馈
        // （缩放放在根节点，不覆盖冲撞兵对贴图子节点的压扁/拉伸）
        const ph = m.sprite.node.getComponent(Graphics);
        if (ph && ph.enabled) {
            const hit = this.clock < m.hitUntil;
            m.node.setScale(hit ? 1.06 : 1, hit ? 1.06 : 1, 1);
        }
    }

    private updateBossFrame(b: Boss, moving = false): void {
        if (b.staticArt) {
            if (b.frameIdx !== 0) {
                b.frameIdx = 0;
                const f = b.frames[0];
                if (f) b.sprite.spriteFrame = f;
            }
            const p = b.walkPhase * Math.PI * 2;
            const step = Math.abs(Math.sin(p));
            const superBoss = b.tier === 'super';
            const energy = moving ? 1 : 0.22;
            const hop = (superBoss ? 2.4 + Math.sin(p * 2) * 1.5 : step * 3.0) * energy * K;
            const roll = Math.sin(p) * (superBoss ? 0.8 : 1.15) * energy;
            const swayX = Math.sin(p) * (superBoss ? 2.0 : 1.4) * energy;
            const squash = moving && !superBoss ? step * 0.012 : 0;
            // 朝向和啃咬前摇由 updateEnemies 在本函数之后统一写入 scaleX/scaleY。
            b.sprite.node.setPosition(swayX, b.artHeight / 2 + hop, 0);
            b.sprite.node.angle = roll;
            if (moving) b.sprite.node.setScale(1 + squash, 1 - squash, 1);
            else b.sprite.node.setScale(1, 1, 1);
            return;
        }
        // 精英/首领：正面待机 5 帧（#0-4）循环 + 轻微起伏
        const idx = (Math.floor(this.clock / 160 + b.bob) % 5);
        if (idx !== b.frameIdx) {
            b.frameIdx = idx;
            const f = b.frames[idx];
            if (f) b.sprite.spriteFrame = f;
        }
        const hop = Math.sin(this.clock / 250 + b.bob) * 2 * K;
        b.sprite.node.setPosition(0, b.size * 0.2 + hop, 0);
        b.sprite.node.angle = Math.sin(this.clock / 320 + b.bob) * 2;
    }

    private checkDeath(): void {
        // 广告复活选择中，血量归零是预期状态，不能直接结算
        if (this.revivePrompt) return;
        if (this.playerHP <= 0) {
            this.playerHP = 0;
            this.refreshHud();
            this.endGame();
        }
    }

    // ===== 关卡结算 =====
    private endStage(won: boolean, reason: 'clear' | 'boss' | 'death' | 'timeout' | 'quit'): void {
        const cfg = this.stageConfig;
        if (!cfg || this.ended) return;
        this.closeRevivePrompt();
        this.ended = true;
        this.paused = false;
        if (this.pauseOverlay && this.pauseOverlay.isValid) this.pauseOverlay.destroy();
        this.pauseOverlay = null;
        if (this.growthPanel && this.growthPanel.isValid) this.growthPanel.destroy();
        this.growthPanel = null;
        if (this.cardPanel && this.cardPanel.isValid) this.cardPanel.destroy();
        this.cardPanel = null;
        const def = cfg.def;
        this.onEnd({
            kills: Math.floor(this.runMerit),
            diff: def.difficulty,
            timeSec: this.stageElapsed,
            gold: this.runCoinsEarned,
            eliteKills: this.runEliteKills,
            detail: `第 ${Math.min(this.stageWaveIndex + 1, def.waves.length)} / ${def.waves.length} 波`,
            alreadySettled: true,
            chestsOpened: 0,
            reviveUsed: 0,
            adReviveBossKill: false,
            lowHpBossKill: false,
            schools: [],
            stage: {
                id: def.id,
                attemptId: cfg.attemptId,
                won,
                reason,
                wave: Math.min(this.stageWaveIndex + 1, def.waves.length),
                totalWaves: def.waves.length,
            },
        });
    }

    private endGame(): void {
        this.endStage(false, 'death');
    }

    // ===== HUD：焦土战旗 =====
    private buildHud(): void {
        const W = this.W, H = this.H;
        const top = H / 2 - wxTopInset();
        const bottom = -H / 2;
        const r = this.hudRefs;

        // 顶部战旗：暗色底 + 低亮金边；保留原遮挡高度，不影响战斗区边界。
        const bh = 280;
        const bw = W - 60;
        const banner = mkNode(this.hud, 'Banner', 0, top + 166, bw, bh);
        const bg = banner.addComponent(Graphics);
        bg.fillColor = hex(UI.bg, 248);
        bg.moveTo(-bw / 2, 0);
        bg.lineTo(bw / 2, 0);
        bg.lineTo(bw / 2, -bh + 26);
        bg.lineTo(bw / 2 - 30, -bh);
        bg.lineTo(-bw / 2 + 30, -bh);
        bg.lineTo(-bw / 2, -bh + 26);
        bg.close();
        bg.fill();
        bg.strokeColor = hex(UI.goldDeep, 150);
        bg.lineWidth = 2;
        bg.moveTo(-bw / 2 + 30, -bh);
        bg.lineTo(bw / 2 - 30, -bh);
        bg.stroke();


        // 三块底板：上沿 ±330、下沿 ±300；存活块宽 110，接缝在 ±55
        this.hudPlate(-193, top - 58, 274, 56, 'left', 'left', 30, 0);
        this.hudPlate(0, top - 58, 110, 56, 'mid', 'none');
        this.hudPlate(193, top - 58, 274, 56, 'right', 'right', 30, 0);
        this.hudSeams(top - 58, 56);

        // 文字居中在各自底板内
        r.kills = mkLabel(this.hud, '0', 48, UI.gold, -193, top - 62, 236, 64,
            { align: 'center', bold: true, wrap: false });
        r.kills.overflow = Label.Overflow.SHRINK;
        r.killCap = mkLabel(this.hud, '击 杀', 18, UI.muted, -193, top - 102, 236, 28,
            { align: 'center', bold: true, wrap: false });
        r.time = mkLabel(this.hud, '0:00', 42, UI.text, 0, top - 62, 108, 60,
            { bold: true, wrap: false });
        r.time.overflow = Label.Overflow.SHRINK;
        r.timeCap = mkLabel(this.hud, '存 活', 18, UI.muted, 0, top - 102, 108, 28,
            { bold: true, wrap: false });
        const stageTitle = `第 ${this.stageConfig.def.id} 关`;
        r.diff = mkLabel(this.hud, stageTitle, 30, UI.gold, 193, top - 62, 242, 56,
            { bold: true, wrap: false });
        r.diff.overflow = Label.Overflow.SHRINK;
        r.diff.enableWrapText = false;
        // 摘要底板仅在有内容时显示，避免长期遮挡战场。
        r.summaryBg = mkCard(this.hud, 0, top - 145, 640, 58, {
            fill: UI.bg, stroke: '#3A3025', radius: 10, shadow: false,
        });
        r.summaryBg.name = 'Rect';
        r.summaryBg.active = false;
        // 流派与遗物摘要上下分行，避免长文本叠在同一行或伸入两侧装饰。
        r.schoolText = mkLabel(this.hud, '', 17, UI.gold, 0, top - 132, 620, 26,
            { align: 'center', bold: true, wrap: false });
        r.schoolText.overflow = Label.Overflow.SHRINK;
        r.itemText = mkLabel(this.hud, '', 17, UI.relic, 0, top - 158, 620, 26,
            { align: 'center', bold: true, wrap: false });
        r.itemText.overflow = Label.Overflow.SHRINK;
        r.schoolText.node.active = false;

        // 暂停、倍速与自动按钮排在常驻特训区上方，避免被升级卡片遮挡。
        const trainingLift = this.trainingLayout().lift;
        const pause = mkNode(this.hud, 'Pause', W / 2 - 72, bottom + trainingLift + 132, 76, 76);
        mkCard(pause, 0, 0, 64, 64, {
            fill: UI.card, stroke: UI.goldDeep, radius: 11, shadow: false,
            topFill: '#3A2A18',
        }).name = 'Rect';
        mkRect(pause, UI.gold, -6, 0, 5, 24, 255);
        mkRect(pause, UI.gold, 6, 0, 5, 24, 255);
        tap(pause, () => this.togglePause());
        r.pauseBtn = pause;

        // 倍速：右下角切换 ×1/×2/×3；只加快怪物，不加快玩家技能与战斗计时
        const spawnBtn = mkNode(this.hud, 'Speed', W / 2 - 72, bottom + trainingLift + 216, 76, 76);
        mkCard(spawnBtn, 0, 0, 64, 64, {
            fill: UI.card, stroke: UI.goldDeep, radius: 11, shadow: false,
            topFill: '#3A2A18',
        }).name = 'Rect';
        // 只显示当前倍速，字号放大居中填满按钮
        r.spawnRateVal = mkLabel(spawnBtn, SPEED_LABELS[this.speedIdx], 26, UI.gold,
            0, 0, 62, 42, { bold: true, wrap: false });
        r.spawnRateVal.overflow = Label.Overflow.SHRINK;
        tap(spawnBtn, () => {
            this.speedIdx = (this.speedIdx + 1) % SPEED_TIERS.length;
            if (r.spawnRateVal) r.spawnRateVal.string = SPEED_LABELS[this.speedIdx];
        });
        r.speedBtn = spawnBtn;

        // 等级/经验文字：只显示纯数字，不额外画经验条（在底部狂暴数值后）

        // 人物圆环：左半环血量、右半环怒气，按数值填充；数字仍在底部小字
        const ringR = HERO_RING_R;
        const ringOuter = ringR + Math.round(15 * HERO_RATIO);
        const ringCy = bottom + GROUND_Y + BATTLE_BOTTOM_LIFT + HERO_RING_CY + this.battleStageLift();
        const ringNode = mkNode(this.hud, 'HpRing', 0, ringCy, ringR * 2 + 60, ringR * 2 + 60);
        // 外金圈
        const ringBack = ringNode.addComponent(Graphics);
        ringBack.lineWidth = 2;
        ringBack.strokeColor = hex('#FFC857', 46);
        ringBack.circle(0, 0, ringOuter);
        ringBack.stroke();
        // 暗底半环轨道（左右各半，便于看出填充进度）
        const trackG = mkNode(ringNode, 'Track', 0, 0, ringR * 2, ringR * 2).addComponent(Graphics);
        trackG.lineWidth = Math.round(14 * HERO_RATIO);
        trackG.strokeColor = hex('#2A2420', 200);
        this.arcPath(trackG, ringR, Math.PI / 2, Math.PI * 1.5); // 左半
        this.arcPath(trackG, ringR, Math.PI / 2, -Math.PI / 2);  // 右半
        trackG.stroke();
        const hpFillNode = mkNode(ringNode, 'HpFill', 0, 0, ringR * 2, ringR * 2);
        r.hpRing = hpFillNode.addComponent(Graphics);
        const rageFillNode = mkNode(ringNode, 'RageFill', 0, 0, ringR * 2, ringR * 2);
        r.rageRing = rageFillNode.addComponent(Graphics);
        r.rageRingOp = setOpacity(rageFillNode, 255);
        r.ringNode = ringNode;
        r.ringOp = setOpacity(ringNode, 255);

        // 底部不再显示血量数字与等级经验文字；血量和怒气由中央圆环表达。

        // 局内金币：放在顶部战旗下方，避免挤占技能按钮。
        const coinY = top - 204;
        mkRect(this.hud, '#0B0A08', 0, coinY, 190, 36, 220, 9, '#6B5738', 1.2);
        mkSigil(this.hud, 'coin', -68, coinY, 23, '#E8C46D', 245);
        r.coinText = mkLabel(this.hud, '0', 20, '#FFF0C4', 15, coinY, 126, 28,
            { bold: true, wrap: false });
        r.coinText.overflow = Label.Overflow.SHRINK;

        // 大招 / 狂暴按钮：同尺寸，以人物中线左右对称；底边与人物中线（头像圆心）平齐
        this.skillUiScale = Math.min(1, Math.max(0.72, W / 720));
        const btnSize = Math.round(88 * this.skillUiScale);
        // 冷却环几何只在这里算一次：k 取按钮实际尺寸，圆环半径 = 图标可视半径 + 固定内边距
        this.skillBtnK = btnSize / 88;
        this.skillRingR = (SKILL_ICON_D / 2 + SKILL_RING_PAD) * this.skillBtnK;
        const hitSize = btnSize + 16;
        const btnGapX = Math.min(Math.round(200 * this.skillUiScale),
            Math.floor(W / 2 - hitSize / 2 - 12));
        // 技能与人物共用下移后的站位，保持左右对称并贴近底部属性面板。
        const btnCenterY = bottom + GROUND_Y + HERO_RING_CY + btnSize / 2 + this.battleStageLift();
        this.buildUltButton(-btnGapX, btnCenterY, btnSize, hitSize);
        this.buildRageButton(btnGapX, btnCenterY, btnSize, hitSize);
        this.buildTrainingHud();

        // 血量告急提示：放在 HUD 层血环上方，独立于伤害飘字/技能特效；默认隐藏，触发时淡入淡出
        const warnW = Math.min(this.W * 0.82, 600);
        const warn = mkCard(this.hud, 0, bottom + 200 + trainingLift, warnW, 48, {
            fill: UI.card, stroke: UI.goldDeep, radius: 10, shadow: false,
        });
        warn.name = 'Rect';
        mkLabel(warn, '血量告急 · 战后记得提升成长', 20, UI.gold, 0, 0, warnW - 36, 40,
            { bold: true, wrap: false });
        const warnOp = setOpacity(warn, 0);
        warn.active = false;
        r.hpWarn = warn;
        r.hpWarnOp = warnOp;

        this.refreshHud(true);
    }

    // HUD 斜角底板：三块拼成一条，1px 间隙；只画外圈竖边，中间不出双线
    private hudPlate(
        x: number, y: number, w: number, h: number,
        side: 'left' | 'mid' | 'right', dir: 'left' | 'none' | 'right',
        outerSlant = 18, innerSlant = 18,
    ): void {
        const n = mkNode(this.hud, 'HudPlate', x, y, w, h);
        const g = n.addComponent(Graphics);
        const hw = w / 2, hh = h / 2;
        // 最外端用 outerSlant，内侧接缝用 innerSlant（0=竖直贴缝）
        const leftSlant = side === 'left' ? outerSlant : innerSlant;
        const rightSlant = side === 'right' ? outerSlant : innerSlant;
        // dir：right=上沿右移（/），left=上沿左移（\），none=正矩形
        let tlx = -hw, trx = hw, blx = -hw, brx = hw;
        if (dir === 'right') { tlx = -hw + leftSlant; brx = hw - rightSlant; }
        else if (dir === 'left') { trx = hw - rightSlant; blx = -hw + leftSlant; }
        g.fillColor = hex(UI.card, 242);
        g.moveTo(tlx, hh);
        g.lineTo(trx, hh);
        g.lineTo(brx, -hh);
        g.lineTo(blx, -hh);
        g.close();
        g.fill();
        // 上下沿统一描边；只画最外侧竖边，内部接缝交给 hudSeams 画一条
        g.strokeColor = hex(UI.goldDeep, 190);
        g.lineWidth = 2;
        g.moveTo(tlx, hh);
        g.lineTo(trx, hh);
        g.moveTo(blx, -hh);
        g.lineTo(brx, -hh);
        if (side === 'left') {
            g.moveTo(tlx, hh);
            g.lineTo(blx, -hh);
        } else if (side === 'right') {
            g.moveTo(trx, hh);
            g.lineTo(brx, -hh);
        }
        g.stroke();
    }

    // 两条接缝：随存活块（宽 110）在 x=±55；各画一条 2px 竖线
    private hudSeams(cy: number, h: number): void {
        const g = mkNode(this.hud, 'HudSeams', 0, cy, 0, 0).addComponent(Graphics);
        const hh = h / 2;
        g.strokeColor = hex(UI.goldDeep, 190);
        g.lineWidth = 2;
        g.moveTo(-55, hh);
        g.lineTo(-55, -hh);
        g.moveTo(55, hh);
        g.lineTo(55, -hh);
        g.stroke();
    }

    // 大招按钮：与狂暴按钮同尺寸、以人物中线镜像；底边与人物中线平齐
    private buildUltButton(x: number, centerY: number, btnSize: number, hitSize: number): void {
        const r = this.hudRefs;
        // k 以 88 为基准，所有内部元素与描边随屏幕宽度等比缩放
        const k = btnSize / 88;
        const node = mkNode(this.hud, 'UltBtn', x, centerY, hitSize, hitSize);
        r.ultBtn = node;
        // 不再绘制暗色底板/外圈：亮色图标与充能辉光直接铺满圆形遮罩
        // 纯色圆底：垫在图标背后，给暗态白色剑形提供对比；全程存在，不随充能变化
        const iconBack = mkNode(node, 'IconBack', 0, SKILL_ICON_CY * k, 72 * k, 72 * k);
        const ibg = iconBack.addComponent(Graphics);
        ibg.fillColor = hex('#4A3418', 255);
        ibg.circle(0, 0, 36 * k);
        ibg.fill();
        // 图标：按当前皮肤取图，按 alpha 内容框裁掉透明边后等比缩放到按钮内并居中
        const iconSize = SKILL_ICON_D * k;
        const iconNode = mkNode(node, 'Icon', 0, SKILL_ICON_CY * k, iconSize, iconSize);
        const iconMask = iconNode.addComponent(Mask);
        iconMask.type = Mask.Type.GRAPHICS_ELLIPSE;
        const iconArtNode = mkNode(iconNode, 'IconArt', 0, 0, iconSize, iconSize);
        const ownSf = this.sf(`fx/${save.skins.selected}_ultimate`);
        const iconSf = ownSf || this.sf('fx/default_ultimate');
        if (iconSf) {
            const os = iconSf.originalSize;
            const texW = os && os.width > 0 ? os.width : 704;
            const texH = os && os.height > 0 ? os.height : 704;
            const trim = (ownSf ? ULT_ICON_TRIM[save.skins.selected] : ULT_ICON_TRIM.default)
                || ULT_ICON_TRIM.default;
            const [tx, ty, tw, th] = trim;
            const fit = iconSize / Math.max(tw, th);
            // PNG alpha 框以左上角为原点；Cocos 节点 y 向上，按内容中心与整图中心的差值平移
            const offX = (texW / 2 - (tx + tw / 2)) * fit;
            const offY = ((ty + th / 2) - texH / 2) * fit;
            r.ultIconArt = mkSprite(iconArtNode, iconSf, offX, offY, texW * fit, texH * fit);
        }
        r.ultIconOp = setOpacity(iconArtNode, 255);
        // 充能辉光盖在图标之上、锁链之下，只在按钮内圆内扩散
        r.ultIconGlow = mkNode(node, 'IconGlow', 0, SKILL_ICON_CY * k, 84 * k, 84 * k).addComponent(Graphics);
        // 锁链：绕武器一圈，充能时按比例逐节点亮
        r.ultChain = mkNode(node, 'Chain', 0, SKILL_ICON_CY * k, 90 * k, 90 * k).addComponent(Graphics);
        // 不可用遮罩：盖在图标上压暗；与图标同心同半径
        const dim = mkNode(node, 'Dim', 0, SKILL_ICON_CY * k, 90 * k, 90 * k);
        const dg = dim.addComponent(Graphics);
        dg.fillColor = hex('#000000', 120);
        dg.circle(0, 0, (SKILL_ICON_D / 2) * k);
        dg.fill();
        r.ultDim = dim;
        // 外圈冷却环：暗金轨道 + 冷却进度，独立于内部锁链
        // 节点放在图标圆心，绘制时以 (0,0) 为圆心，按钮按下缩放时随父节点一起缩放
        r.ultEnergyRing = mkNode(node, 'EnergyRing', 0, SKILL_ICON_CY * k,
            this.skillRingR * 2 + 8 * k, this.skillRingR * 2 + 8 * k).addComponent(Graphics);
        // 状态提示放在按钮下方，字号与宽度同步缩放，不溢出按钮
        const capFont = Math.max(17, Math.round(17 * k));
        const capW = Math.max(76, Math.round(112 * k));
        const capH = Math.max(22, Math.round(26 * k));
        r.ultPrompt = mkLabel(node, '圣剑就绪', capFont, '#C9B58E', 0,
            -(this.skillRingR + 2 * k + 13), capW, capH, { bold: true });
        r.ultPrompt.overflow = Label.Overflow.SHRINK;
        // 点整块按钮（含四周 8px 容差）：就绪时补一次手动释放
        tap(node, () => this.tryManualUlt());
    }

    // 战意主动技能按钮：尺寸/底边与圣剑完全一致，左右镜像
    private buildRageButton(x: number, centerY: number, btnSize: number, hitSize: number): void {
        const r = this.hudRefs;
        const k = btnSize / 88;
        const node = mkNode(this.hud, 'RageBtn', x, centerY, hitSize, hitSize);
        r.rageBtn = node;
        // 圆底：与大招同一套纯色底，保证暗部图标也看得清
        const iconBack = mkNode(node, 'IconBack', 0, SKILL_ICON_CY * k, 72 * k, 72 * k);
        const ibg = iconBack.addComponent(Graphics);
        ibg.fillColor = hex('#4A3418', 255);
        ibg.circle(0, 0, 36 * k);
        ibg.fill();
        // 图标：优先复用当前皮肤的 fx_rage 贴图，圆形裁剪成 75×75，与大招图标同尺寸
        const iconSize = SKILL_ICON_D * k;
        const iconNode = mkNode(node, 'Icon', 0, SKILL_ICON_CY * k, iconSize, iconSize);
        const iconMask = iconNode.addComponent(Mask);
        iconMask.type = Mask.Type.GRAPHICS_ELLIPSE;
        const iconArtNode = mkNode(iconNode, 'IconArt', 0, 0, iconSize, iconSize);
        const ownSf = this.sf(`fx/${save.skins.selected}_rage`);
        const iconSf = ownSf || this.sf('fx/default_rage');
        if (iconSf) {
            const os = iconSf.originalSize;
            const texW = os && os.width > 0 ? os.width : 448;
            const texH = os && os.height > 0 ? os.height : 448;
            const trim = (ownSf ? RAGE_ICON_TRIM[save.skins.selected] : RAGE_ICON_TRIM.default)
                || RAGE_ICON_TRIM.default;
            const [tx, ty, tw, th] = trim;
            const fit = iconSize / Math.max(tw, th);
            const offX = (texW / 2 - (tx + tw / 2)) * fit;
            const offY = ((ty + th / 2) - texH / 2) * fit;
            r.rageIconArt = mkSprite(iconArtNode, iconSf, offX, offY, texW * fit, texH * fit);
        } else {
            // 贴图缺失兜底：Graphics 画交叉斧刃，不回退文字
            this.drawRageFallbackIcon(iconArtNode.addComponent(Graphics), k);
        }
        r.rageIconOp = setOpacity(iconArtNode, 255);
        // 就绪辉光：与大招同位置、同层叠，只在按钮内圆扩散
        r.rageIconGlow = mkNode(node, 'IconGlow', 0, SKILL_ICON_CY * k, 84 * k, 84 * k).addComponent(Graphics);
        // 不可用遮罩：与图标同心同半径
        const dim = mkNode(node, 'Dim', 0, SKILL_ICON_CY * k, 90 * k, 90 * k);
        const dg = dim.addComponent(Graphics);
        dg.fillColor = hex('#000000', 120);
        dg.circle(0, 0, (SKILL_ICON_D / 2) * k);
        dg.fill();
        r.rageDim = dim;
        // 外圈进度环：和大招同一套描边；节点与图标同心，按下缩放随父节点
        r.rageCdRing = mkNode(node, 'RageCdRing', 0, SKILL_ICON_CY * k,
            this.skillRingR * 2 + 8 * k, this.skillRingR * 2 + 8 * k).addComponent(Graphics);
        // 状态提示与大招同一位置、同一字号，保持左右完全对称
        const capFont = Math.max(17, Math.round(17 * k));
        const capW = Math.max(76, Math.round(112 * k));
        const capH = Math.max(22, Math.round(26 * k));
        r.ragePrompt = mkLabel(node, '就 绪', capFont, '#FFD36B', 0,
            -(this.skillRingR + 2 * k + 13), capW, capH, { bold: true });
        r.ragePrompt.overflow = Label.Overflow.SHRINK;
        tap(node, () => this.tryManualRage());
    }

    // 狂暴图标兜底：交叉斧刃 + 中心怒点，全部用 Graphics，不依赖素材
    private drawRageFallbackIcon(g: Graphics, k: number): void {
        const L = 24 * k;
        g.lineWidth = Math.max(3, 5 * k);
        g.strokeColor = hex('#FFD36B', 255);
        g.moveTo(-L, L * 0.9); g.lineTo(L, -L * 0.9); g.stroke();
        g.moveTo(-L, -L * 0.9); g.lineTo(L, L * 0.9); g.stroke();
        // 两片斧头：斜柄顶端的小三角
        g.fillColor = hex('#FFE9B0', 255);
        g.moveTo(L * 0.55, -L * 0.55); g.lineTo(L * 1.15, -L * 0.2); g.lineTo(L * 0.35, -L * 0.05);
        g.close(); g.fill();
        g.moveTo(-L * 0.55, -L * 0.55); g.lineTo(-L * 1.15, -L * 0.2); g.lineTo(-L * 0.35, -L * 0.05);
        g.close(); g.fill();
        g.fillColor = hex('#FF6B35', 255);
        g.circle(0, 0, 5 * k);
        g.fill();
    }

    // 圣剑两态：就绪 / 冷却中（不再有能量充能态）
    private ultState(): 'ready' | 'unavailable' {
        return this.clock < this.ultCooldownUntil ? 'unavailable' : 'ready';
    }

    // 点击按钮：冷却中提示剩余秒数，就绪时立即释放
    private tryManualUlt(): void {
        this.tryCastUltimate(false);
    }

    // 手动 / 自动共用同一套冷却判定；castUltimate 内写入冷却，重复调用会直接失败
    private tryCastUltimate(auto: boolean): boolean {
        if (this.ended || this.paused) return false;
        if (this.ultState() === 'unavailable') {
            if (!auto) {
                const left = Math.max(0, this.ultCooldownUntil - this.clock);
                this.spawnFloat(`圣剑冷却 ${Math.ceil(left / 1000)}s`,
                    this.player.x, this.player.y + 180, '#C9B58E', 0.9, 700);
            }
            return false;
        }
        this.castUltimate();
        return true;
    }

    // 纯冷却自动释放：圣剑与战意到点即放，不再有任何开关或能量门槛
    private updateAutoCast(): void {
        if (this.ended || this.paused) return;
        if (this.ultState() === 'ready') this.tryCastUltimate(true);
        if (!this.rageMode && this.rageCooldownRemaining() <= 0) this.tryActivateRage(true);
    }

    // 就绪辉光：圣剑不再按充能比例，只在可释放时亮一圈
    private drawUltGlow(state: 'ready' | 'unavailable'): void {
        const g: Graphics = this.hudRefs.ultIconGlow;
        if (!g) return;
        g.clear();
        if (state === 'unavailable') return;
        // 最大 38，配合下移仍不越过按钮外径
        const k = this.skillBtnK;
        const glowR = 38 * k;
        const steps = 6;
        for (let i = 0; i < steps; i++) {
            const rr = glowR * (1 - i / steps);
            const aa = Math.round((6 + 26 * (i / steps)));
            g.fillColor = hex('#FFE066', aa);
            g.circle(0, 0, rr);
            g.fill();
        }
    }

    // 外圈冷却环：暗金轨道 + 冷却进度；就绪时整圈亮起
    private drawUltCooldownRing(state: 'ready' | 'unavailable', cdLeftMs: number): void {
        const g: Graphics = this.hudRefs.ultEnergyRing;
        if (!g) return;
        g.clear();
        // 圆环节点已放在图标圆心，这里以 (0,0) 绘制；半径与图标共用同一套 k
        const k = this.skillBtnK;
        const radius = this.skillRingR;
        const drawLw = Math.max(1.5, 4 * k);
        g.lineWidth = drawLw;
        g.strokeColor = hex('#2A2420', 220);
        g.circle(0, 0, radius);
        g.stroke();
        if (state === 'unavailable') {
            const coolPct = Math.max(0, Math.min(1, 1 - cdLeftMs / ULT_COOLDOWN_MS));
            if (coolPct <= 0.001) return;
            g.lineWidth = drawLw;
            g.strokeColor = hex('#8A6A2E', 240);
            this.arcPath(g, radius, Math.PI / 2, Math.PI / 2 - Math.PI * 2 * coolPct);
            g.stroke();
            return;
        }
        g.lineWidth = drawLw;
        g.strokeColor = hex('#FFD36B', 240);
        g.circle(0, 0, radius);
        g.stroke();
        g.lineWidth = Math.max(2, 8 * k);
        g.strokeColor = hex('#FFD36B', 40);
        g.circle(0, 0, radius);
        g.stroke();
    }

    // 锁链绕武器一圈：只按圣剑就绪/冷却做离散变化，保持静态、不做逐帧闪
    private drawUltChain(): void {
        const g: Graphics = this.hudRefs.ultChain;
        if (!g) return;
        g.clear();
        const state = this.ultState();
        // 与图标两态一致：冷却暗金、就绪亮金
        const goldCharge = '#C79A3E';
        const goldReady = '#FFD36B';
        const links = 12;
        const k = this.skillBtnK;
        const radius = 20.5 * k;
        const span = 0.56;
        // 冷却进度决定亮起的链节数量（冷却结束 = 全亮）
        const cdLeft = Math.max(0, this.ultCooldownUntil - this.clock);
        const pct = Math.max(0, Math.min(1, 1 - cdLeft / ULT_COOLDOWN_MS));
        const lit = state === 'ready' ? links : Math.min(links, Math.ceil(pct * links));
        for (let i = 0; i < links; i++) {
            const step = Math.PI * 2 / links;
            const a0 = Math.PI / 2 + step * i + step * (1 - span) * 0.5;
            const a1 = a0 + step * span;
            const on = i < lit;
            const color = on ? (state === 'ready' ? goldReady : goldCharge) : '#6B5636';
            // 深色外轮廓 + 亮色链节，冷却中也能看清锁链
            g.lineWidth = Math.max(3, 6.2 * k);
            g.strokeColor = hex('#120C06', 245);
            this.arcPath(g, radius, a0, a1);
            g.stroke();
            g.lineWidth = Math.max(2, 3.8 * k);
            g.strokeColor = hex(color, on ? 255 : 230);
            this.arcPath(g, radius, a0, a1);
            g.stroke();
            // 链节中点小圆点，强化锁链感
            const mid = (a0 + a1) * 0.5;
            g.fillColor = hex(on ? '#FFF3C4' : '#2B2116', on ? 235 : 220);
            g.circle(Math.cos(mid) * radius, Math.sin(mid) * radius, (on ? 2.4 : 1.9) * k);
            g.fill();
        }
        if (state === 'ready') {
            g.lineWidth = Math.max(2, 8 * k);
            g.strokeColor = hex(goldReady, 45);
            g.circle(0, 0, radius);
            g.stroke();
        }
    }

    private refreshHud(force = false): void {
        const r = this.hudRefs;
        if (!r || !r.hpRing) return;
        const maxHp = this.playerMaxHP();
        const pct = Math.max(0, Math.min(1, this.playerHP / maxHp));
        if (force || this._lastHpPct !== pct) {
            this._lastHpPct = pct;
            this.drawHpRing(pct);
        }
        if (r.coinText) {
            const coinStr = GD.formatNum(Math.floor(this.runCoins));
            if (r.coinText.string !== coinStr) r.coinText.string = coinStr;
        }
        if (this.trainingFeedbackLabel
            && !this.trainingFeedbackLabel.string.startsWith('军资不足')) {
            const footer = `本局军资 ${GD.formatNum(this.runCoins)} · 仅本局生效`;
            if (this.trainingFeedbackLabel.string !== footer) this.trainingFeedbackLabel.string = footer;
        }

        // 流派成型：累计投入达到阈值才亮出名字，暗金小字不闪烁
        const done = this.doneSchools();
        const schoolStr = done.length ? `成型 · ${done.join(' · ')}` : '';
        if (r.schoolText.string !== schoolStr) r.schoolText.string = schoolStr;
        r.schoolText.node.active = done.length > 0;
        const itemStr = this.itemOrder.length > 0
            ? this.itemOrder.map(k => {
                const def = GD.runItemDef(k);
                return def ? `${def.short} Lv.${this.itemLvOf(k)}` : '';
            }).filter(Boolean).join(' · ')
            : (this.itemPicks > 0 ? `待选择遗物 ×${this.itemPicks}` : '');
        if (r.itemText) {
            if (r.itemText.string !== itemStr) r.itemText.string = itemStr;
            r.itemText.node.active = !!itemStr;
        }
        if (r.summaryBg) r.summaryBg.active = done.length > 0 || !!itemStr;

        // 圣剑按钮：外圈冷却环 + 图标亮度 + 状态提示（不再有能量百分比）
        const ultState = this.ultState();
        const cdLeft = Math.max(0, this.ultCooldownUntil - this.clock);
        const ultKey = `${ultState}|${ultState === 'unavailable' ? Math.ceil(cdLeft / 100) : 0}`;
        if (force || this._lastUltKey !== ultKey) {
            this._lastUltKey = ultKey;
            this.drawUltChain();
            if (r.ultIconOp) r.ultIconOp.opacity = ultState === 'ready' ? 255 : 150;
            if (r.ultIconArt) {
                r.ultIconArt.color = ultState === 'ready' ? hex('#FFFFFF') : hex('#8A7A62');
            }
            if (r.ultIconGlow) this.drawUltGlow(ultState);
            this.drawUltCooldownRing(ultState, cdLeft);
            if (r.ultDim) r.ultDim.active = ultState === 'unavailable';
        }
        const ultPrompt = ultState === 'ready' ? '圣剑就绪' : `圣剑 ${Math.ceil(cdLeft / 1000)}s`;
        if (r.ultPrompt && r.ultPrompt.string !== ultPrompt) r.ultPrompt.string = ultPrompt;
        if (r.ultPrompt) {
            r.ultPrompt.color = hex(ultState === 'ready' ? UI.gold : UI.muted);
        }

        const stage = this.stageConfig?.def;
        const killStr = stage
            ? `${Math.min(this.stageWaveIndex + 1, stage.waves.length)}/${stage.waves.length}`
            : GD.formatNum(Math.floor(this.runMerit));
        if (r.kills.string !== killStr) r.kills.string = killStr;
        if (stage) {
            const waveCap = this.stageIntermission > 0 ? '下一波' : `本波剩余 ${this.stageRemaining()}`;
            if (r.killCap.string !== waveCap) r.killCap.string = waveCap;
            if (r.timeCap && r.timeCap.string !== '剩 余') r.timeCap.string = '剩 余';
        } else if (r.timeCap && r.timeCap.string !== '存 活') {
            r.timeCap.string = '存 活';
        }
        const shownTime = stage ? Math.max(0, Math.ceil(stage.durationSec - this.stageElapsed)) : Math.floor(this.surviveTime);
        const timeStr = `${Math.floor(shownTime / 60)}:${(shownTime % 60).toString().padStart(2, '0')}`;
        if (r.time.string !== timeStr) r.time.string = timeStr;
        const diffStr = `第 ${this.stageConfig.def.id} 关`;
        if (r.diff.string !== diffStr) r.diff.string = diffStr;

        const rageCdLeft = Math.max(0, this.rageCooldownUntil - this.clock);
        const rageCooling = !this.rageMode && rageCdLeft > 0;
        const ragePct = this.rageMode
            ? Math.max(0, Math.min(1, this.rageTimeLeft / RAGE_DURATION_MS))
            : rageCooling ? Math.max(0, Math.min(1, rageCdLeft / RAGE_COOLDOWN_MS)) : 1;
        if (force || this._lastRagePct !== ragePct || this._lastRageMode !== this.rageMode) {
            this._lastRagePct = ragePct;
            this._lastRageMode = this.rageMode;
            this.drawRageRing(ragePct);
        }
        const rageKey = `${this.rageMode ? Math.ceil(this.rageTimeLeft / 100) : 0}|${rageCooling ? Math.ceil(rageCdLeft / 100) : 0}|${this.rageMode}`;
        if (force || this._lastRageKey !== rageKey) {
            this._lastRageKey = rageKey;
            this.drawRageButton();
        }
        // 战意状态字只保留在按钮下方：战意 7.0s / CD 7s / 就绪
        const ragePrompt = this.rageMode ? `战意 ${(this.rageTimeLeft / 1000).toFixed(1)}s`
            : rageCooling ? `CD ${Math.ceil(rageCdLeft / 1000)}s` : '战意就绪';
        if (r.ragePrompt && r.ragePrompt.string !== ragePrompt) r.ragePrompt.string = ragePrompt;
        if (r.ragePrompt) {
            r.ragePrompt.color = hex(this.rageMode ? this.skinFxColor()
                : rageCooling ? UI.muted : UI.gold);
        }
    }

    // 圆环左半环：血量，自上而下填充，多层辉光
    private drawHpRing(pct: number): void {
        const g: Graphics = this.hudRefs.hpRing;
        const rad = HERO_RING_R;
        g.clear();
        if (pct <= 0.001) return;
        const color = pct > 0.5 ? UI.success : (pct > 0.25 ? UI.gold : UI.danger);
        const start = Math.PI / 2;
        const end = start + Math.PI * Math.max(0, Math.min(1, pct)); // 左半：90°→270°
        g.lineWidth = HERO_RING_LW_GLOW;
        g.strokeColor = hex(color, 26);
        this.arcPath(g, rad, start, end);
        g.stroke();
        g.lineWidth = HERO_RING_LW_MID;
        g.strokeColor = hex(color, 60);
        this.arcPath(g, rad, start, end);
        g.stroke();
        g.lineWidth = HERO_RING_LW_CORE;
        g.strokeColor = hex(color, 255);
        this.arcPath(g, rad, start, end);
        g.stroke();
        g.lineWidth = 2;
        g.strokeColor = hex('#FFFFFF', 120);
        this.arcPath(g, rad + 2, start, end);
        g.stroke();
    }

    // 圆环右半环：狂暴主动技能，就绪=满环、冷却=进环、持续=退环
    private drawRageRing(pct: number): void {
        const g: Graphics = this.hudRefs.rageRing;
        const rad = HERO_RING_R;
        g.clear();
        const p = Math.max(0, Math.min(1, pct));
        if (p <= 0.001) return;
        const active = this.rageMode;
        const cooling = !active && this.rageCooldownRemaining() > 0;
        const pulse = 0.5 + 0.5 * Math.sin((this.realClock / 420) * Math.PI * 2);
        const base = active ? hex(this.skinFxColor()) : hex(cooling ? '#C79A3E' : '#FFD36B');
        const color = active ? this.mixColor(base, hex(this.skinFxLightColor()), pulse) : base;
        const start = Math.PI / 2;
        const end = start - Math.PI * p; // 右半：90°→-90°
        g.lineWidth = HERO_RING_LW_GLOW;
        g.strokeColor = new Color(color.r, color.g, color.b, 26);
        this.arcPath(g, rad, start, end);
        g.stroke();
        g.lineWidth = HERO_RING_LW_MID;
        g.strokeColor = new Color(color.r, color.g, color.b, 60);
        this.arcPath(g, rad, start, end);
        g.stroke();
        g.lineWidth = HERO_RING_LW_CORE;
        g.strokeColor = new Color(color.r, color.g, color.b, 255);
        this.arcPath(g, rad, start, end);
        g.stroke();
        g.lineWidth = 2;
        g.strokeColor = hex('#FFFFFF', 110);
        this.arcPath(g, rad + 2, start, end);
        g.stroke();
    }

    private arcPath(g: Graphics, radius: number, a0: number, a1: number): void {
        const seg = 64;
        g.moveTo(Math.cos(a0) * radius, Math.sin(a0) * radius);
        for (let i = 1; i <= seg; i++) {
            const a = a0 + (a1 - a0) * i / seg;
            g.lineTo(Math.cos(a) * radius, Math.sin(a) * radius);
        }
    }

    // 呼吸驱动：圆环整体慢呼吸，怒气半环按三态（静止/蓄力/满怒）调节明暗节奏
    private updateHudBreath(): void {
        const r = this.hudRefs;
        if (!r || !r.ringNode) return;
        const t = this.realClock;
        // 圆环整体：轻微缩放 + 明暗呼吸，周期 2.2s
        const ringWave = Math.sin((t / 2200) * Math.PI * 2);
        const rs = 1 + ringWave * 0.018;
        r.ringNode.setScale(rs, rs, 1);
        if (r.ringOp) r.ringOp.opacity = Math.round(236 + ringWave * 16);

        // 怒气半环三态：就绪慢呼吸、冷却逐渐加快、狂暴中高频心跳
        const active = this.rageMode;
        const cooling = !active && this.rageCooldownRemaining() > 0;
        let period = 2600, base = 215, amp = 10;
        if (active) {
            period = 420; base = 150; amp = 105;
        } else if (cooling) {
            const p = Math.max(0, Math.min(1, 1 - this.rageCooldownRemaining() / RAGE_COOLDOWN_MS));
            period = 1700 - p * 900;
            base = 195; amp = 25 + p * 45;
        } else {
            period = 1800; base = 220; amp = 20;
        }
        const wave = 0.5 + 0.5 * Math.sin((t / period) * Math.PI * 2);
        if (r.rageRingOp) r.rageRingOp.opacity = Math.round(base + wave * amp);
        // 狂暴中按钮下方状态字轻微心跳
        const txtBeat = active ? 1 + wave * 0.08 : 1;
        if (r.ragePrompt) r.ragePrompt.node.setScale(txtBeat, txtBeat, 1);
    }

    private _lastHpPct = -1;
    private _lastRagePct = -1;
    private _lastRageMode = false;
    private _lastRageKey = '';

    private togglePause(): void {
        if (this.ended) return;
        if (this.paused) this.resumeGame();
        else this.pauseGame();
    }

    private pauseGame(): void {
        if (this.ended) return;
        this.paused = true;
        const ov = mkNode(this.modal, 'Pause', 0, 0, this.W, this.H);
        ov.addComponent(BlockInputEvents);
        mkRect(ov, UI.bg, 0, 0, this.W, this.H, 206);
        const compact = this.H < 760;
        const panelH = compact ? 370 : 420;
        const panelY = compact ? 10 : 18;
        mkCard(ov, 0, panelY, 520, panelH, {
            fill: UI.card, topFill: '#291B13', bottomFill: '#0B0907',
            stroke: '#6B5738', glow: UI.goldDeep, glowAlpha: 36, radius: 16,
        }).name = 'Rect';
        const titleY = panelY + panelH / 2 - 40;
        mkSigil(ov, 'shield', 0, titleY + 40, 22, UI.goldDeep, 190);
        mkLabel(ov, '已暂停', 42, UI.gold, 0, titleY, 420, 62, { bold: true });
        mkLabel(ov, '战斗已停下，整理好再继续', 20, UI.muted, 0, titleY - 50, 440, 30);
        mkDivider(ov, 0, titleY - 80, 160);
        const btnW = 360, btnH = compact ? 68 : 76;
        const resumeY = titleY - 128;
        mkButton(ov, '继续战斗', 0, resumeY, () => this.resumeGame(),
            { variant: 'primary', width: btnW, height: btnH, fontSize: 28 }).name = 'Rect';
        const quitY = resumeY - btnH - 18;
        mkButton(ov, '返回主界面', 0, quitY, () => {
            this.endStage(false, 'quit');
        }, { variant: 'ghost', width: btnW, height: btnH, fontSize: 25 }).name = 'Rect';
        mkLabel(ov, '退出将按当前波次结算本次挑战', 17, UI.dim, 0, quitY - btnH / 2 - 28, 440, 28);
        this.pauseOverlay = ov;
    }

    private resumeGame(): void {
        this.paused = false;
        if (this.pauseOverlay && this.pauseOverlay.isValid) this.pauseOverlay.destroy();
        this.pauseOverlay = null;
        if (this.growthPanel && this.growthPanel.isValid) this.growthPanel.destroy();
        this.growthPanel = null;
        // 暂停期间积压的升级，继续后立刻补上三选一
        this.maybeShowCardChoice();
    }

    // 去掉栅栏视觉后，将人物、血环和主动技能整体下移，减少与成长面板之间的空档。
    // 该偏移同时用于隐形怪物停步线，避免改变玩家与怪物之间的战斗距离。
    private battleStageLift(): number {
        return this.trainingLayout().lift - 56;
    }

    private trainingLayout(): { lift: number; panelH: number; rowH: number; gap: number } {
        const compact = this.H < 760;
        const rowH = compact ? 40 : 44;
        const gap = 4;
        const panelH = compact ? 188 : 204;
        // 快捷入口已移除，只保留面板与战斗信息之间的安全间隔。
        return { lift: panelH + 14, panelH, rowH, gap };
    }

    // 战斗内常驻特训区：与弹窗共用本局等级、金币和升级入口。
    private buildTrainingHud(): void {
        if (this.trainingHud && this.trainingHud.isValid) this.trainingHud.destroy();
        this.trainingHud = null;
        this.trainingFeedbackLabel = null;
        const { panelH, rowH, gap } = this.trainingLayout();
        const bottom = -this.H / 2;
        const panelY = bottom + 10 + panelH / 2;
        const root = mkNode(this.hud, 'TrainingHud', 0, panelY, this.W - 20, panelH);
        root.addComponent(BlockInputEvents);
        this.trainingHud = root;
        mkRect(root, '#0B0907', 0, 0, this.W - 20, panelH, 250, 7, '#79643D', 1.3);
        const rivets = root.addComponent(Graphics);
        rivets.fillColor = hex('#B08C3E', 145);
        for (const sx of [-1, 1]) {
            for (const sy of [-1, 1]) {
                rivets.circle(sx * (this.W / 2 - 19), sy * (panelH / 2 - 12), 2);
            }
        }
        rivets.fill();
        const barH = this.H < 760 ? 34 : 38;
        const barY = panelH / 2 - 5 - barH / 2;
        mkRect(root, '#302B21', 0, barY, this.W - 34, barH, 255, 5, '#9A845B', 1.2);
        const levelCost = accountLevelCost(this.runAccountLevel);
        mkLabel(root, `Lv.${this.runAccountLevel} ${accountTitle(this.runAccountLevel)}`,
            this.H < 760 ? 12 : 14, '#F4E7CE', -this.W / 2 + 132, barY, 190, 28,
            { bold: true, wrap: false });
        this.mkRunCoinIcon(root, -this.W * 0.18, barY, 19);
        mkLabel(root, `${GD.formatNum(accountCoinsPerSecond(this.runAccountLevel))}/秒`,
            this.H < 760 ? 14 : 16, '#FFF4DC', -this.W * 0.095, barY, 68, 26,
            { bold: true, wrap: false });
        mkRect(root, '#09090A', this.W * 0.19, barY, 100, barH - 6, 255, 5, '#514435', 1);
        const costLb = mkLabel(root, levelCost === null ? '已满级' : GD.formatNum(levelCost),
            levelCost === null ? 12 : 17, levelCost === null ? UI.dim : '#FFFFFF',
            this.W * 0.19, barY, 92, 26, { bold: true, wrap: false });
        costLb.overflow = Label.Overflow.SHRINK;
        const plusX = this.W / 2 - 48;
        const plus = mkCard(root, plusX, barY, 36, 36, {
            fill: levelCost === null ? '#24231F' : '#3E8C70',
            topFill: levelCost === null ? '#34322C' : '#6DBB96',
            stroke: levelCost === null ? '#5A554B' : '#9BDDC0', radius: 6, shadow: false,
        });
        mkLabel(plus, '+', 27, levelCost === null ? '#827B70' : '#F2FFF6', 0, 0, 30, 30,
            { bold: true, wrap: false });
        if (levelCost !== null) {
            const hit = mkNode(plus, 'AccountUpgradeHit', 0, 0, 44, 44);
            tap(hit, () => this.tryUpgradeRunAccount(levelCost));
        }

        const gridTop = barY - barH / 2 - 4;
        const firstY = gridTop - rowH / 2;
        const colW = (this.W - 34 - 10) / 2;
        const colX = [-(colW + 10) / 2, (colW + 10) / 2];
        ACCOUNT_STAT_DEFS.forEach((def, i) => {
            const line = Math.floor(i / 2);
            this.mkRunTrainingRow(root, colX[i % 2], firstY - line * (rowH + gap),
                colW, rowH, def.key,
                message => this.showTrainingFeedback(message),
                () => { this.buildTrainingHud(); this.refreshHud(true); });
        });
        this.trainingFeedbackLabel = mkLabel(root, this.H < 760 ? '' : `本局军资 ${GD.formatNum(this.runCoins)} · 仅本局生效`,
            11, UI.dim, 0, -panelH / 2 + 8, this.W - 60, 16, { wrap: false });
    }

    private showTrainingFeedback(message: string): void {
        if (this.trainingFeedbackLabel) this.trainingFeedbackLabel.string = message;
    }

    private tryUpgradeRunAccount(cost: number): void {
        if (this.runCoins < cost) {
            this.showTrainingFeedback(`军资不足 · 还需 ${GD.formatNum(cost - this.runCoins)}`);
            return;
        }
        this.runCoins -= cost;
        this.runAccountLevel = Math.min(ACCOUNT_LEVEL_MAX, this.runAccountLevel + 1);
        audioMgr.play('upgrade', 0.7, 120);
        this.buildTrainingHud();
        this.refreshHud(true);
    }

    // ===== 本局特训弹窗：完整说明与六项升级，暂停时使用 =====
    private showTrainingPanel(feedback = ''): void {
        if (this.ended) return;
        this.paused = true;
        if (this.pauseOverlay && this.pauseOverlay.isValid) this.pauseOverlay.destroy();
        this.pauseOverlay = null;
        if (this.growthPanel && this.growthPanel.isValid) this.growthPanel.destroy();
        const ov = mkNode(this.modal, 'RunTraining', 0, 0, this.W, this.H);
        ov.addComponent(BlockInputEvents);
        mkRect(ov, UI.bg, 0, 0, this.W, this.H, 232);
        this.growthPanel = ov;

        const top = this.H / 2;
        const compact = this.H < 760;
        mkLabel(ov, '特训升级', compact ? 32 : 38, '#FFF1D6', 0, top - 40, this.W - 80, 52,
            { bold: true });
        mkLabel(ov, `本局军资 ${GD.formatNum(this.runCoins)}`, compact ? 19 : 22, '#FFFFFF',
            0, top - 84, this.W - 70, 32, { bold: true, wrap: false });
        mkLabel(ov, feedback || '仅本局生效 · 用于刷新的军资不影响结束时的军资转化',
            15, feedback ? '#F0A092' : UI.dim, 0, top - 112, this.W - 64, 26,
            { wrap: false });

        const barY = top - (compact ? 153 : 166);
        const barW = this.W - 28;
        mkCard(ov, 0, barY, barW, compact ? 58 : 68, {
            fill: '#29271F', topFill: '#5A5140', bottomFill: '#11110F',
            stroke: '#9A845B', strokeWidth: 1.6, radius: 5, shadow: false,
        });
        mkLabel(ov, `Lv.${this.runAccountLevel} ${accountTitle(this.runAccountLevel)}`,
            compact ? 15 : 18, '#F4E7CE', -barW / 2 + 126, barY, 190, 38,
            { bold: true, wrap: false });
        this.mkRunCoinIcon(ov, -barW * 0.15, barY, 34);
        mkLabel(ov, `${GD.formatNum(accountCoinsPerSecond(this.runAccountLevel))}/秒`,
            compact ? 18 : 21, '#FFF4DC', -barW * 0.065, barY, 90, 34,
            { bold: true, wrap: false });

        const levelCost = accountLevelCost(this.runAccountLevel);
        const levelCostX = barW * 0.20;
        const levelPlusX = barW / 2 - 34;
        this.mkRunCoinIcon(ov, levelCostX - 92, barY, 26);
        mkRect(ov, '#09090A', levelCostX, barY, 122, 40, 255, 6, '#514435', 1.1);
        const levelCostLb = mkLabel(ov, levelCost === null ? '已满级' : GD.formatNum(levelCost),
            levelCost === null ? 15 : 20, levelCost === null ? UI.dim : '#FFFFFF',
            levelCostX, barY, 112, 32, { bold: true, wrap: false });
        levelCostLb.overflow = Label.Overflow.SHRINK;
        const levelPlus = mkCard(ov, levelPlusX, barY, 50, 50, {
            fill: levelCost === null ? '#24231F' : '#3E8C70',
            topFill: levelCost === null ? '#34322C' : '#6DBB96',
            stroke: levelCost === null ? '#5A554B' : '#9BDDC0',
            radius: 7, shadow: false,
        });
        mkLabel(levelPlus, '+', 31, levelCost === null ? '#827B70' : '#F2FFF6', 0, 1, 34, 36,
            { bold: true, wrap: false });
        if (levelCost !== null) {
            tap(levelPlus, () => {
                if (this.runCoins < levelCost) {
                    this.showTrainingPanel(`军资不足 · 还需 ${GD.formatNum(levelCost - this.runCoins)}`);
                    return;
                }
                this.runCoins -= levelCost;
                this.runAccountLevel = Math.min(ACCOUNT_LEVEL_MAX, this.runAccountLevel + 1);
                audioMgr.play('upgrade', 0.7, 120);
                this.showTrainingPanel();
            });
        }

        const rowH = compact ? 66 : 80;
        const rowGap = compact ? 7 : 12;
        const firstY = top - (compact ? 205 : 238);
        const colW = (this.W - 44 - 14) / 2;
        const colX = [-(colW + 14) / 2, (colW + 14) / 2];
        ACCOUNT_STAT_DEFS.forEach((def, i) => {
            const col = i % 2;
            const line = Math.floor(i / 2);
            this.mkRunTrainingRow(ov, colX[col], firstY - line * (rowH + rowGap),
                colW, rowH, def.key, message => this.showTrainingPanel(message),
                () => this.showTrainingPanel());
        });

        mkButton(ov, '继续战斗', 0, -this.H / 2 + 62, () => this.resumeGame(),
            { variant: 'primary', width: 360, height: compact ? 64 : 74, fontSize: 26 }).name = 'Rect';
    }

    private mkRunCoinIcon(parent: Node, x: number, y: number, size: number): void {
        const g = mkNode(parent, 'RunCoinCost', x, y, size, size).addComponent(Graphics);
        const r = size * 0.47;
        g.fillColor = hex('#D99B2D', 255); g.circle(0, 0, r); g.fill();
        g.lineWidth = Math.max(1.2, size * 0.065);
        g.strokeColor = hex('#FFE9A8', 255); g.circle(0, 0, r - g.lineWidth * 0.5); g.stroke();
        g.lineWidth = Math.max(1, size * 0.045);
        g.strokeColor = hex('#F4C75C', 210); g.circle(0, 0, r * 0.68); g.stroke();
        g.fillColor = hex('#7C4D13', 255);
        const sq = size * 0.23;
        g.roundRect(-sq / 2, -sq / 2, sq, sq, Math.max(1, size * 0.04)); g.fill();
    }

    private mkRunTrainingRow(parent: Node, x: number, y: number, w: number, h: number,
        key: AccountStatKey, onFeedback: (message: string) => void, onUpgraded: () => void): void {
        const def = ACCOUNT_STAT_DEFS.find(d => d.key === key)!;
        const lv = this.runStatLevels[key];
        const cost = accountStatCost(def, lv);
        const card = mkCard(parent, x, y, w, h, {
            fill: '#100D0B', topFill: '#211A14', stroke: '#665541', strokeWidth: 1.2,
            radius: 7, shadow: false,
        });
        const compactRow = h < 50;
        const isHudRow = h <= 44;
        const iconSize = isHudRow ? 27 : h * 0.62;
        const iconX = -w / 2 + (isHudRow ? 20 : 26);
        const textLeft = -w / 2 + (isHudRow ? 39 : 57);
        const textW = isHudRow ? 66 : 78;
        const icon = this.sf(`staticon/${key}`);
        if (icon) mkSprite(card, icon, iconX, 1, iconSize, iconSize);
        else mkSigil(card, key === 'attack' ? 'attackBlade' : key === 'hp' ? 'heartPlus' : 'gem',
            iconX, 1, isHudRow ? 25 : 30, '#F0E2C7');
        this.leftLabelForBattle(card, def.name, isHudRow ? 15 : compactRow ? 20 : 22, '#FFF1D6',
            textLeft, isHudRow ? 8 : h * 0.22, textW, isHudRow ? 18 : 28);
        this.leftLabelForBattle(card, accountStatValue(key, lv), isHudRow ? 12 : compactRow ? 15 : 17,
            '#D5C6AE', textLeft, isHudRow ? -10 : -h * 0.24, textW, isHudRow ? 16 : 24);

        const costX = isHudRow ? w * 0.19 : w * 0.17;
        const plusX = w / 2 - (isHudRow ? 23 : 27);
        const costW = isHudRow ? 62 : 78;
        this.mkRunCoinIcon(card, costX - costW / 2 - 12, 0, isHudRow ? 16 : 22);
        mkRect(card, '#08090A', costX, 0, costW, isHudRow ? 30 : 40, 255, 5, '#514435', 1);
        const costLb = mkLabel(card, cost === null ? '满级' : GD.formatNum(cost),
            cost === null ? (isHudRow ? 11 : 14) : isHudRow ? 16 : 20,
            cost === null ? UI.dim : '#FFFFFF',
            costX, 0, costW - 6, isHudRow ? 24 : 32, { bold: true, wrap: false });
        costLb.overflow = Label.Overflow.SHRINK;
        const plus = mkCard(card, plusX, 0, isHudRow ? 36 : 48, isHudRow ? 36 : 48, {
            fill: cost === null ? '#24231F' : '#3E8C70',
            topFill: cost === null ? '#34322C' : '#6DBB96',
            stroke: cost === null ? '#5A554B' : '#9BDDC0', radius: 6, shadow: false,
        });
        const hit = mkNode(plus, 'UpgradeHit', 0, 0, 44, 44);
        tap(hit, () => {
            if (cost === null) return;
            if (this.runCoins < cost) {
                onFeedback(`军资不足 · 还需 ${GD.formatNum(cost - this.runCoins)}`);
                return;
            }
            const oldMaxHp = key === 'hp' ? this.playerMaxHP() : 0;
            this.runCoins -= cost;
            this.runStatLevels[key] = lv + 1;
            if (key === 'hp') {
                const newMaxHp = this.playerMaxHP();
                this.playerHP = Math.min(newMaxHp, this.playerHP + Math.max(0, newMaxHp - oldMaxHp));
            }
            audioMgr.play('upgrade', 0.7, 120);
            onUpgraded();
        });
        mkLabel(plus, cost === null ? '—' : '+', isHudRow ? 24 : 30,
            cost === null ? '#827B70' : '#F2FFF6', 0, 1, 30, 32,
            { bold: true, wrap: false });
    }

    private leftLabelForBattle(parent: Node, text: string, fontSize: number, color: string,
        x: number, y: number, w: number, h: number): Label {
        const lb = mkLabel(parent, text, fontSize, color, x, y, w, h,
            { align: 'left', bold: true, wrap: false });
        lb.overflow = Label.Overflow.SHRINK;
        return lb;
    }

    // ===== 局内成长面板（只读：展示本局卡等级与加成）=====
    private showGrowthPanel(): void {
        if (this.ended) return;
        this.paused = true;
        if (this.pauseOverlay && this.pauseOverlay.isValid) this.pauseOverlay.destroy();
        this.pauseOverlay = null;
        if (this.growthPanel && this.growthPanel.isValid) this.growthPanel.destroy();
        const ov = mkNode(this.modal, 'Growth', 0, 0, this.W, this.H);
        ov.addComponent(BlockInputEvents);
        mkRect(ov, UI.bg, 0, 0, this.W, this.H, 224);
        this.growthPanel = ov;

        // 标题与返回固定，中间概览独立滚动；矮屏不压缩流派文字。
        const top = this.H / 2;
        mkSigil(ov, 'book', 0, top - 28, 26, UI.relic, 200);
        mkLabel(ov, '局内成长', 38, UI.relic, 0, top - 70, this.W - 80, 54, { bold: true });
        mkResourceBadge(ov,
            `Lv.${this.runLevel} · 经验 ${GD.formatNum(Math.floor(this.runXP))}/${GD.formatNum(GD.xpNeed(this.runLevel))} · 倾向 ${GD.schoolName(this.focusSchool)}`,
            0, top - 118, this.W - 50, { fontSize: 18, color: UI.relic, fill: '#120F18' });
        const viewTop = top - 154;
        const viewBottom = -this.H / 2 + 118;
        const viewH = Math.max(180, viewTop - viewBottom);
        const viewNode = mkNode(ov, 'GrowthScroll', 0, (viewTop + viewBottom) / 2, this.W - 28, viewH);
        const mask = viewNode.addComponent(Mask);
        mask.type = Mask.Type.GRAPHICS_RECT;
        const contentH = 3 * (216 + 12) + 16;
        const content = mkNode(viewNode, 'Content', 0, (viewH - contentH) / 2, this.W - 28, contentH);
        let scrollOffset = 0, touchStartY = 0, startOffset = 0;
        viewNode.on(Node.EventType.TOUCH_START, (e: EventTouch) => {
            touchStartY = e.getUILocation().y;
            startOffset = scrollOffset;
        }, this);
        viewNode.on(Node.EventType.TOUCH_MOVE, (e: EventTouch) => {
            scrollOffset = Math.max(0, Math.min(Math.max(0, contentH - viewH),
                startOffset + e.getUILocation().y - touchStartY));
            content.setPosition(0, (viewH - contentH) / 2 + scrollOffset, 0);
        }, this);

        const accent: Record<string, string> = {
            swarm: '#E3B45C', pierce: '#8FB4D9', burst: '#E06A5A',
            skill: '#B489E8', control: '#6FD9B8',
        };
        // 左三组、右两组 + 右下遗物；固定行列避免与第三组流派重叠。
        const marginX = 20, gapX = 14;
        const colW = (this.W - marginX * 2 - gapX) / 2;
        const innerW = colW - 28;
        const groupH = 216;
        const gapY = 12;
        const topY = contentH - 8;
        const brief = (key: string, lv: number): string => GD.cardEffect(key, lv);
        const leftX = -(colW + gapX) / 2;
        const rightX = (colW + gapX) / 2;
        const panelFills = [UI.card, UI.card, UI.card, UI.card, UI.card];
        GD.SCHOOLS.forEach((school, si) => {
            const colLeft = si < 3;
            const colX = colLeft ? leftX : rightX;
            const rowInCol = colLeft ? si : si - 3;
            const panelTop = topY - rowInCol * (groupH + gapY);
            const centerY = panelTop - groupH / 2;
            const color = accent[school.key] || '#D9B26A';
            const panel = mkCard(content, colX, centerY, colW, groupH, {
                fill: panelFills[si], topFill: '#2B2118', stroke: '#4B3D2E',
                strokeWidth: 1.1, radius: 10, shadow: false, accent: color,
            });
            panel.name = 'Rect';
            const list = GD.CARD_DEFS.filter(c => c.school === school.key);
            const totalLv = list.reduce((n, c) => n + this.cardLvOf(c.key), 0);

            // 组标题：流派名 + 合计等级；共享细金线划分内容。
            mkLabel(panel, school.name, 20, color, 0, groupH / 2 - 22, innerW, 28,
                { align: 'left', bold: true, wrap: false });
            mkLabel(panel, `合计 Lv.${totalLv}`, 17, UI.muted, 0, groupH / 2 - 22, innerW, 28,
                { align: 'right', wrap: false });
            mkDivider(panel, 0, groupH / 2 - 42, colW - 40, '#4B3D2E');

            // 每卡两行：卡名+等级 / 完整效果；未获得降透明度但仍保持可读。
            list.forEach((c, i) => {
                const lv = this.cardLvOf(c.key);
                const y1 = groupH / 2 - 66 - i * 54;
                const y2 = y1 - 25;
                const maxed = lv >= this.cardMaxOf(c.key);
                const nameLb = mkLabel(panel,
                    `${c.name} ${maxed ? 'MAX' : `Lv.${lv}/${this.cardMaxOf(c.key)}`}`,
                    17, lv > 0 ? UI.text : UI.muted,
                    0, y1, innerW, 24, { align: 'left', bold: lv > 0, wrap: false });
                nameLb.overflow = Label.Overflow.SHRINK;
                const effLb = mkLabel(panel, `　${brief(c.key, lv)}`, 17, lv > 0 ? UI.muted : UI.dim,
                    0, y2, innerW, 24, { align: 'left', wrap: false });
                effLb.overflow = Label.Overflow.SHRINK;
                if (lv <= 0) {
                    setOpacity(nameLb.node, 170);
                    setOpacity(effLb.node, 170);
                }
            });
        });
        // 右下遗物与左侧第三组使用同一行轨道，绝不跨列重叠。
        const itemCenterY = topY - 2 * (groupH + gapY) - groupH / 2;
        const itemPanel = mkCard(content, rightX, itemCenterY, colW, groupH, {
            fill: UI.card, topFill: '#281F31', stroke: '#5B486E',
            strokeWidth: 1.1, radius: 10, shadow: false, accent: UI.relic,
        });
        itemPanel.name = 'Rect';
        mkLabel(itemPanel, '本局遗物', 20, UI.relic, 0, groupH / 2 - 22, innerW, 28,
            { align: 'left', bold: true, wrap: false });
        mkLabel(itemPanel, `${this.itemOrder.length}/${GD.RUN_ITEM_SLOT_MAX}`, 17, UI.muted,
            0, groupH / 2 - 22, innerW, 28, { align: 'right', wrap: false });
        mkDivider(itemPanel, 0, groupH / 2 - 42, colW - 40, '#5B486E');
        if (this.itemOrder.length === 0) {
            mkLabel(itemPanel, '暂无获得\n精英 / 大 BOSS\n掉落遗物匣', 18, UI.muted,
                0, -22, innerW - 12, 126, { lineHeight: 30 });
        } else {
            this.itemOrder.forEach((k, i) => {
                const def = GD.runItemDef(k)!;
                const lv = this.itemLvOf(k);
                const y1 = 42 - i * 54;
                const nameLb = mkLabel(itemPanel, `${def.name} Lv.${lv}`, 17, UI.text,
                    0, y1, innerW, 24, { align: 'left', bold: true, wrap: false });
                nameLb.overflow = Label.Overflow.SHRINK;
                const effLb = mkLabel(itemPanel, GD.runItemEffect(k, lv), 17, UI.muted,
                    0, y1 - 25, innerW, 24, { align: 'left', wrap: false });
                effLb.overflow = Label.Overflow.SHRINK;
            });
        }
        mkButton(ov, '继续战斗', 0, -this.H / 2 + 62, () => this.resumeGame(),
            { variant: 'primary', width: 360, height: 76, fontSize: 27 }).name = 'Rect';
    }

    // ===== 特效 =====
    // 伤害飘字：复用节点与 Label，超出并发上限时回收最老的一条
    private spawnFloat(text: string, x: number, y: number, color: string, scale: number, life: number, parent: Node = this.fxFront): void {
        // 伤害飘字限制在战斗区内，不压顶部战旗与难度文字
        y = Math.min(y, this.ceilingY() - 20);
        if (this.floats.length >= FLOAT_MAX) {
            const oldest = this.floats.shift();
            if (oldest) this.releaseFloat(oldest);
        }
        let f = this.floatPool.pop();
        if (!f) {
            const n = mkNode(parent, 'Float', x, y, 600, 50);
            const lb = mkLabel(n, text, Math.round(26 * scale), color, 0, 0, 600, 50, { bold: true });
            const op = setOpacity(n, 255);
            f = { node: n, label: lb, x, y, life, maxLife: life, opacity: op };
        } else {
            if (f.node.parent !== parent) f.node.setParent(parent);
            f.node.active = true;
            f.node.setPosition(x, y, 0);
            f.label.string = text;
            f.label.fontSize = Math.round(26 * scale);
            f.label.lineHeight = Math.round(f.label.fontSize * 1.32);
            f.label.color = hex(color);
            f.opacity.opacity = 255;
            f.x = x;
            f.y = y;
            f.life = life;
            f.maxLife = life;
        }
        if (scale >= 1.5) f.label.lineHeight = Math.round(32 * scale);
        this.floats.push(f);
    }

    private releaseFloat(f: FloatText): void {
        f.node.active = false;
        if (this.floatPool.length < FLOAT_MAX) this.floatPool.push(f);
        else f.node.destroy();
    }

    // 血粒子：环形复用池，超出上限时回收最老的一颗
    private spawnBlood(x: number, y: number, vx: number, vy: number, life: number): void {
        if (this.bloods.length >= BLOOD_MAX) {
            const oldest = this.bloods.shift();
            if (oldest) this.bloodPool.push(oldest);
        }
        const p = this.bloodPool.pop() || { x: 0, y: 0, vx: 0, vy: 0, life: 0 };
        p.x = x;
        p.y = y;
        p.vx = vx;
        p.vy = vy;
        p.life = life;
        this.bloods.push(p);
    }

    private spawnShock(x: number, y: number, maxR: number, color: string, life: number): void {
        if (this.shocks.length > 16) return;
        const n = mkNode(this.fxBack, 'Shock', x, y, 4, 4);
        const g = n.addComponent(Graphics);
        this.shocks.push({ node: n, g, r: 0, maxR, life, maxLife: life, color });
    }

    private schedule(delayMs: number, fn: () => void): void {
        setTimeout(() => { if (!this.layer.isValid || this.ended) return; fn(); }, delayMs);
    }

    // 死亡动画推进：原地逐帧播放，播完后再淡出销毁
    private updateDeaths(dtMs: number): void {
        for (let i = this.deathAnims.length - 1; i >= 0; i--) {
            const d = this.deathAnims[i];
            d.elapsed += dtMs;
            d.timer += dtMs;
            while (d.idx < d.frames.length - 1 && d.timer >= d.interval) {
                d.timer -= d.interval;
                d.idx++;
                const f = d.frames[d.idx];
                if (f) d.sprite.spriteFrame = f;
            }
            const animDur = Math.max(1, d.total - d.fadeDur);
            if (d.tilt !== 0 || d.sink !== 0) {
                const p = Math.min(1, d.elapsed / animDur);
                d.sprite.node.angle = d.tilt * p;
                d.sprite.node.setPosition(0, d.baseY - d.sink * p, 0);
            }
            const fadeP = Math.min(1, Math.max(0, (d.elapsed - animDur) / Math.max(1, d.fadeDur)));
            setOpacity(d.node, Math.round(255 * (1 - fadeP)));
            if (d.elapsed >= d.total) {
                // 普通小怪节点回池复用；首领节点保持原逻辑销毁
                if (d.poolable) this.releaseMobNode(d.node, d.sprite);
                else d.node.destroy();
                this.deathAnims.splice(i, 1);
            }
        }
    }

    // 2D 假布娃娃推进：物理由 Box2D 自动跑，这里只做边界 clamp + 淡出
    private updateRagdolls(dtMs: number): void {
        for (let i = this.ragdolls.length - 1; i >= 0; i--) {
            const r = this.ragdolls[i];
            r.elapsed += dtMs;

            for (const p of r.pieces) {
                const pos = p.node.position;
                // 地面（隐形栅栏停步线高度）阻挡：掉下去被弹住
                const floorMin = r.floorY + p.height / 2;
                if (pos.y < floorMin) {
                    p.node.setPosition(pos.x, floorMin, 0);
                    p.rigid.linearVelocity = new Vec2(p.rigid.linearVelocity.x, Math.max(0, p.rigid.linearVelocity.y) * -0.35);
                }
                // 左右边界 clamp，防止飞出屏幕
                if (pos.x < r.leftX + p.width / 2) {
                    p.node.setPosition(r.leftX + p.width / 2, pos.y, 0);
                    p.rigid.linearVelocity = new Vec2(Math.abs(p.rigid.linearVelocity.x) * 0.2, p.rigid.linearVelocity.y);
                }
                if (pos.x > r.rightX - p.width / 2) {
                    p.node.setPosition(r.rightX - p.width / 2, pos.y, 0);
                    p.rigid.linearVelocity = new Vec2(-Math.abs(p.rigid.linearVelocity.x) * 0.2, p.rigid.linearVelocity.y);
                }
            }

            // 最后 700ms 淡出
            const fadeStart = r.total - r.fadeDur;
            if (r.elapsed >= fadeStart) {
                const fadeP = Math.min(1, (r.elapsed - fadeStart) / r.fadeDur);
                const op = Math.round(255 * (1 - fadeP));
                for (const p of r.pieces) setOpacity(p.node, op);
            }

            if (r.elapsed >= r.total) {
                // 关节直接挂在 piece node 上，销毁 piece 自动连带销毁
                for (const p of r.pieces) p.node.destroy();
                this.ragdolls.splice(i, 1);
            }
        }
    }

    private updateEffects(dtMs: number): void {
        if (this.shake > 0) {
            this.shake = Math.max(0, this.shake - dtMs / 600);
            const s = this.shake * 6;
            this.world.setPosition(-this.cam.x + (Math.random() - 0.5) * s, -this.cam.y + (Math.random() - 0.5) * s, 0);
        } else {
            this.world.setPosition(-this.cam.x, -this.cam.y, 0);
        }
        // 受击红边泛光：连续受击只重置到同一峰值，不叠加
        if (this.hitGlow > 0) {
            this.hitGlow = Math.max(0, this.hitGlow - dtMs / 260);
            this.hitGlowOp.opacity = Math.round(this.hitGlow * 255);
        } else if (this.hitGlowOp.opacity !== 0) {
            this.hitGlowOp.opacity = 0;
        }

        // 背景火光
        if (this.fireG) {
            const g = this.fireG;
            g.clear();
            const W = this.W, H = this.H;
            for (let i = 0; i < 15; i++) {
                const px = (((i * 137 + this.clock * 0.02 - this.cam.x * 0.15) % W) + W) % W;
                const py = (((H - ((this.clock * 0.05 + i * 50) % H)) + this.cam.y * 0.15) % H + H) % H;
                const alpha = Math.max(0, Math.min(1, 0.15 + Math.sin(this.clock / 300 + i) * 0.1));
                g.fillColor = hex(this.bgEmber, Math.round(alpha * 255));
                g.rect(px - W / 2, H / 2 - py, 2 * K, 2 * K);
                g.fill();
            }
        }

        for (let i = this.floats.length - 1; i >= 0; i--) {
            const f = this.floats[i];
            f.life -= dtMs;
            // 上浮时同样钳在战斗区内，避免飘进顶部 HUD
            f.y = Math.min(this.ceilingY() - 20, f.y + dtMs * 0.05);
            f.node.setPosition(f.x, f.y, 0);
            f.opacity.opacity = Math.max(0, Math.round(255 * f.life / f.maxLife));
            if (f.life <= 0) {
                this.releaseFloat(f);
                this.floats.splice(i, 1);
            }
        }
        for (let i = this.shocks.length - 1; i >= 0; i--) {
            const s = this.shocks[i];
            s.life -= dtMs;
            const p = 1 - s.life / s.maxLife;
            s.r = s.maxR * p;
            const g = s.g;
            g.clear();
            g.lineWidth = 6;
            g.strokeColor = hex(s.color, Math.max(0, Math.round(220 * (1 - p))));
            g.circle(0, 0, Math.max(1, s.r));
            g.stroke();
            if (s.life <= 0) {
                s.node.destroy();
                this.shocks.splice(i, 1);
            }
        }

        // 战意特效：与刀光共用出手角，沿同一方向直线飞行，贴图朝向在生成时已与刀光对齐
        for (let i = this.fxPulses.length - 1; i >= 0; i--) {
            const f = this.fxPulses[i];
            f.life -= dtMs;
            f.x += f.vx * dtMs / 1000;
            f.y += f.vy * dtMs / 1000;
            f.node.setPosition(f.x, f.y, 0);
            // 朝向固定为出手角，不再自转，保证和刀光的刀锋方向一致
            f.node.angle = f.angle;
            const p = Math.max(0, Math.min(1, 1 - f.life / f.maxLife));
            const fadeIn = Math.min(1, p / 0.08);
            // 最后 35% 渐隐，避免贴图突然消失
            const fadeOut = p > 0.65 ? Math.max(0, (1 - p) / 0.35) : 1;
            const op = setOpacity(f.node, 235);
            op.opacity = Math.round(235 * fadeIn * fadeOut);
            if (f.life <= 0) {
                f.node.destroy();
                this.fxPulses.splice(i, 1);
            }
        }

        // 圣剑命中爆点：飞行体命中时生成，只做局部放大渐隐
        this.updateUltBurst(dtMs);

        // 死亡动画：原地播完死亡帧，再淡出销毁
        this.updateDeaths(dtMs);

        // 2D 假布娃娃：物理散落的骨骼块
        this.updateRagdolls(dtMs);

        // 能量消失的金色火星/碎片
        const sg = this.sparkG;
        sg.clear();
        for (let i = this.sparks.length - 1; i >= 0; i--) {
            const s = this.sparks[i];
            s.life -= dtMs;
            if (s.life <= 0) {
                this.sparks.splice(i, 1);
                continue;
            }
            const step = dtMs / 16.67;
            s.x += s.vx * K * step;
            s.y += s.vy * K * step;
            // 特效越过战斗区顶部立即回收
            if (s.y > this.ceilingY()) {
                this.sparks.splice(i, 1);
                continue;
            }
            s.vx *= 0.93;
            s.vy = s.vy * 0.93 + 0.05 * step;
            const t = s.life / s.maxLife;
            const size = s.size * (0.5 + 0.5 * t);
            sg.fillColor = hex(s.color, Math.round(255 * t));
            sg.rect(s.x - size / 2, s.y - size / 2, size, size);
            sg.fill();
        }

        // 击败后的能量碎光：使用蓝金圆点，避免红色方形粒子产生血液观感
        const bg = this.bloodG;
        bg.clear();
        for (let i = this.bloods.length - 1; i >= 0; i--) {
            const p = this.bloods[i];
            p.x += p.vx * K * (dtMs / 16.67);
            p.y -= p.vy * K * (dtMs / 16.67);
            p.vy += 0.3 * (dtMs / 16.67);
            p.life -= dtMs;
            if (p.life <= 0) {
                this.bloods.splice(i, 1);
                if (this.bloodPool.length < BLOOD_MAX) this.bloodPool.push(p);
                continue;
            }
            if (p.y > this.ceilingY()) {
                this.bloods.splice(i, 1);
                if (this.bloodPool.length < BLOOD_MAX) this.bloodPool.push(p);
                continue;
            }
            const fade = Math.min(1, p.life / 300);
            bg.fillColor = hex(i % 2 === 0 ? '#8FE8FF' : '#FFE28A', Math.round(230 * fade));
            bg.circle(p.x, p.y, 1.6 * K * (0.7 + 0.3 * fade));
            bg.fill();
        }
    }
}

// touched 18:31:14
