import {
    BlockInputEvents, Color, EffectAsset, Game,
    Graphics, Label, Mask, Material, Node, Sprite,
    EventTouch, SpriteFrame, UIOpacity, UITransform, game, view,
} from 'cc';
import * as GD from './GameData';
import {
    save, persist, RunRecord, rollStageWaveChest, getAccountStatLevel,
    getPetLevel, getSkillLevel, StageWaveChestReward,
} from './SaveData';
import {
    accountAttackBonus, accountHpBonus, accountHasteBonus,
    accountLifestealPerKill, accountCritRateBonus, accountCritDamageBonus,
    runAccountStatCost, accountStatValue, accountTitle,
    accountCoinsPerSecond, accountLevelCost, ACCOUNT_BASE_ATTACK, ACCOUNT_BASE_HP, ACCOUNT_LEVEL_MAX,
    ACCOUNT_STAT_DEFS, ACCOUNT_PANEL, AccountStatKey,
} from './AccountGrowth';
import {
    ultAttackBonus, ultSlowRatio, ultSlowDurationMs,
    ultCritRateBonus, ultCritDamageBonus,
    rageAttackBonus, rageCritRateBonus, rageCritDamageBonus,
    weaponSkillIntervalMs, weaponSkillDamageCardMult,
} from './MatrixGrowth';
import { audioMgr } from './AudioMgr';
import { showRewardedAd, REWARDED_AD_UNIT_REVIVE } from './Ads';
import { sliceAtlas, sliceDarkMonsters } from './Atlas';
import {
    PET_DEFS, petPassiveValue, petPassiveText, petCombatDef,
    petCombatSkillText,
} from './Pets';
import { SKILL_DEFS } from './Skills';
import { PetCombatManager, PetTarget, PetDamageResult } from './PetCombat';
import {
    UI, BACK_BUTTON_PALETTE, hex, mkLabel, mkNode, mkRect, mkSprite, setOpacity, tap, coverSprite,
    mkCard, mkButton, mkSigil, mkSkillIcon, mkStatIcon, SKILL_ICON_SIZE, mkDivider, mkResourceBadge, SigilKind,
    mkBottomReturnButton, BOTTOM_RETURN_BAR_HEIGHT, mkScrim,
    CHAIN, METAL, STATE, TYPE,
    uiHex,
} from './UIKit';

export interface StageBattleConfig {
    def: GD.StageDef | GD.DungeonDef;
    attemptId: string;
    dungeon?: boolean;
}

// 三选一刷新消耗永久军资；免费重抽次数仍来自已有局内效果，互不影响。
const RUN_CARD_REROLL_COST = 20;

export interface BattleResult {
    kills: number;
    diff: number;
    timeSec: number;
    // 旧版局内金币产出已移除；gold 恒为 0。goldSpent 是本局消耗的永久军资。
    gold: number;
    goldSpent: number;
    eliteKills: number;
    detail: string;
    // 本次死亡是否已结算过：续战快照带 settled 标记时不再重复入榜、重复计场次
    alreadySettled: boolean;
    // 成就判定事实：本局吃箱数 / 复活次数 / 广告复活反杀 / 残血反杀
    chestsOpened: number;
    reviveUsed: number;
    adReviveBossKill: boolean;
    lowHpBossKill: boolean;
    // 本局最终卡牌等级：仅用于结算时更新图鉴历史最高
    cards?: Record<string, number>;
    // 暂停页选择“返回主界面”时：仍完成账目结算，但不展示结算面板。
    skipResult?: boolean;
    // 关卡结果使用 stage；下面的旧快照类型仅为历史战报兼容保留
    stage?: {
        id: number; attemptId: string; won: boolean;
        reason: 'clear' | 'boss' | 'death' | 'timeout' | 'quit' | 'execution';
        wave: number; totalWaves: number;
        dungeon?: boolean;
    };
    // 旧无尽续战快照结构；当前关卡结算不再生成或写入
    snapshot?: {
        active: boolean; record: RunRecord; realKills: number; hp: number; level: number;
        xp: number; bricks: number; credited: number; settled: boolean;
        cards?: Record<string, number>; picks?: number;
        items?: Record<string, number>; itemOrder?: string[]; itemPicks?: number;
        speed?: number;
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
    // 副本机关停顿截止时刻（clock，毫秒）
    stunUntil: number;
    // 副本机制易伤截止时刻（clock，毫秒）：破势/破防期间受到伤害提高 15%
    vulnUntil: number;
    // 副本机制标记：hound=猎犬、shadow=演武残影、guard=重甲亲卫、hunter=快速猎手、disciple=试炼弟子
    tag?: string;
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
    // 宠物专属技能的短时震慑；副本机关的 bossStaggerUntil 独立保留。
    stunUntil?: number;
    // 下次啃咬时刻（clock，毫秒）；0 表示尚未贴线
    biteAt: number;
    // 入场保护：出生后先淡入，满时长且进入可视区前不结算伤害/啃咬
    spawnAt: number; spawnGuard: number; spawning: boolean;
    // BOSS 副本专属：5 分钟静止 → 狂暴追踪 → 近身处决
    dungeonExecution?: boolean;
    // 教学样板首领的阶段标记（如 p70 / p40 / p60 / p30），保证每个阶段只触发一次
    phases: Set<string>;
    // 副本机关易伤截止时刻（clock，毫秒）：试炼钟破势、禁武碑破防、巢穴虚弱、符印破防
    vulnUntil: number;
}
interface BladeWave {
    node: Node; x: number; y: number; vx: number; vy: number; angle: number;
    life: number; pierce: number; bossDamage: number; damage: number;
    // 复用池：sprite 用于回收后重新指定贴图，不重复创建节点
    sprite: Sprite;
    // 上一帧逻辑位置：命中判定用扫掠线段，避免高速/掉帧时穿怪漏判
    prevX: number; prevY: number;
    hitMonsters: Set<Monster>; hitBosses: Set<Boss>;
    // 「霜蚀·弹射」：命中减速目标且穿透耗尽后再飞向一个新目标，只触发一次
    bounces: number;
    // 千刃·回响：本道刀光是否已经折返过（每道只折返一次）
    echoed?: boolean;
    // 是否已经弹射过一次：静电附着只对弹射命中生效
    bounced?: boolean;
    // 本次刀光最近一次命中的目标是否处于减速状态（霜附·弹射的触发条件）
    lastHitSlowed: boolean;
    // 技能刀光：飞行与普通刀光共用链路，到射程终点后按类型爆炸并结算
    skill?: 'ult' | 'rage';
}
// 圣剑命中后的火星
interface Spark { x: number; y: number; vx: number; vy: number; life: number; maxLife: number; size: number; color: string; }
interface Chest { node: Node; x: number; y: number; age: number; tier: BossTier; }
// 升级技能宝箱：在场内漫游，点击后才打开三选一；与 BOSS 掉落的遗物匣分开。
interface SkillChest {
    node: Node; art: Node; haloOp: UIOpacity;
    x: number; y: number; vx: number; vy: number;
    age: number; turnIn: number; phase: number;
}
// 副本场景机关：点击触发，每波或每阶段独立存在
type DungeonMechanicKind =
    | 'gate' | 'swordTomb' | 'ballista'
    | 'crystal' | 'drum' | 'bell' | 'stele' | 'egg' | 'sigil';
interface DungeonMechanic {
    kind: DungeonMechanicKind;
    node: Node; art: Node; haloOp: UIOpacity; label: Label;
    x: number; y: number;
    phase: number;
    // 所属波次（0 起）：波次结束时清理；-1 表示首领战阶段或开场常驻
    wave: number;
    // 弩炮余弹
    charge: number;
    // 首领阶段标识（如 p70 / p40 / p80），用于多实例机关结算
    phaseId?: string;
    // 限时机关到期时刻（clock，毫秒）：卵囊 10 秒、符印 12 秒
    expiresAt?: number;
    dead: boolean;
}
interface FloatText { node: Node; label: Label; x: number; y: number; life: number; maxLife: number; opacity: UIOpacity; }
interface WaveRewardToast {
    node: Node;
    art: Node;
    glow: Node;
    amountLabel: Label;
    amount: number;
    rewardName: '财宝' | '战魂';
    age: number;
    duration: number;
    baseY: number;
}
interface Shock { node: Node; g: Graphics; r: number; maxR: number; life: number; maxLife: number; color: string; }
interface BossClawFx {
    node: Node; g: Graphics; life: number; maxLife: number;
    angle: number; size: number; cross: boolean;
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

const BATTLE_ITEM_SIGILS: Record<string, SigilKind> = {
    fang: 'arrow', edge: 'sword', blood: 'shield', wisdom: 'book',
};

const K = 1.85; // 原版按 ~390px 宽手机画布设计，换算到 720 设计宽度
const GROUND_Y = 54; // 人物与数值行同高，圆环下沿贴在底部收边上方
// 血量与刀光伤害：难度每升一档 ×1.096，刀光伤害同乘该倍率，保证击杀节奏不被拉爆
const DIFF_GROWTH = 1.096;
// 接触伤害：每档 ×1.09，与血量曲线解耦
const DIFF_ATK_GROWTH = 1.09;
// 刀光基础单次伤害（暴击时整体替换为暴击倍率，见 critDamageNow）
const BLADE_HIT_DAMAGE = 1;
// 圣剑/战意技能刀光：以普通刀光单次伤害为基础，命中与穿透规则和普攻一致
const WEAPON_SKILL_DAMAGE_MULT = 1.5;
// 两把武器各自独立的首次发射延迟；后续间隔读取 MatrixGrowth
const WEAPON_FIRST_DELAY_MS: Record<'ult' | 'rage', number> = { ult: 350, rage: 900 };
// 技能按钮内部几何（基准 88）：图标直径 / 图标圆心相对按钮中心的下移量 / 冷却环与图标边缘的固定内边距
const SKILL_ICON_D = 66;
const SKILL_ICON_CY = -3;
const SKILL_RING_PAD = 3;
// 圣剑/战意按钮整体下移量（基准 720 宽，随按钮缩放）
const SKILL_BTN_DROP = 18;
// 左侧已选技能图标列：统一沿纵向向上排列；行距收紧，整列略向下靠近武器按钮。
const LEARNED_SKILL_ROW_STEP = 58;
const LEARNED_SKILL_DOWN = 28;
// ===== 武器视觉基准：刀光 / 圣剑 / 战意共用同一把武器的长度与锚点 =====
// 刀身可视长度（刀光贴图基准）；旋转与缩放都绕锚点进行
const WEAPON_LEN = 91 * K;
// 锚点比例：0.5 表示以刀身中点为旋转中心，0 表示刀柄
const WEAPON_ANCHOR_Y = 0.5;
// 技能飞行体使用各自原有素材与尺寸；普通刀光只属于人物攻击。
const ULT_WAVE_SCALE = 150 / 91;
const RAGE_WAVE_SCALE = 220 / 91;
// 广告复活清怪半径：按短边 40% 计算，720 宽下约 288px
const REVIVE_CLEAR_RATIO = 0.4;
// 接触伤害单次上限：以该怪物自身攻击为基准（×1.5），不改怪物攻击数值
const CONTACT_CAP_MULT = 1.5;
// 单次接触伤害硬上限：不超过玩家最大生命的 12%，保证从满血起至少能挨九下
const CONTACT_HP_CAP_RATIO = 0.12;
// 霜蚀减速：移动速度按该倍率结算（数值与卡面/图鉴文案共用同一个常量）
const SLOW_RATIO = 0.5;
// 啃咬：贴到栅栏/底线后每 1200ms 咬一次；咬之前 250ms 挤压前摇，不再持续掉血
const BITE_INTERVAL_MS = 1200;
const BITE_WINDUP_MS = 250;
// 教学样板副本机制参数
const DUNGEON_GATE_STUN_MS = 1000;          // 断闸停顿普通怪 1 秒
const HUNT_STOMP_WINDUP_MS = 2500;          // 首领猎场：践踏蓄力 2.5 秒
const HUNT_STOMP_INTERRUPT_STAGGER_MS = 1500; // 弩炮打断后的首领硬直
const HUNT_BALLISTA_MAX_CHARGE = 3;          // 弩炮整场上限 3 发
const HUNT_STOMP_DAMAGE_RATIO = 0.18;        // 践踏命中伤害：最大生命 18%
// 入场保护：出生后先淡入；满保护时长且真正进入可视区后，才恢复伤害/控制/攻击
const SPAWN_GUARD_MOB_MS = 500;
const SPAWN_GUARD_ELITE_MS = 800;
const SPAWN_ALPHA_MIN = 120;
// 顶部信息栏整体上移 30px，使三块底板上沿贴齐屏幕顶部；战斗边界保持原值。
const HUD_TOP_LIFT = 30;
const HUD_BANNER_BLOCK_H = 114;
const BATTLE_TOP_GAP = 20;
// 可攻击标准线：在原战斗区顶部边界下继续下移；怪物越过该线后才可被选中和伤害。
const MONSTER_ENTRY_DROP = 160;
// 玩家最大生命随局内等级成长：每级 +8%，每满 5 级额外 +5%
const HP_GROWTH_PER_LEVEL = 0.08;
const HP_GROWTH_BONUS_PER_5 = 0.05;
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
// 遗物宝箱飘落并发上限
const CHEST_MAX = 8;
// 升级技能宝箱：同屏最多 3 个，其余奖励排队，避免连续升级时铺满战场
const SKILL_CHEST_MAX = 3;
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
const SPEED_TIERS = [1, 2, 3, 4, 5, 6, 7, 8];
const SPEED_LABELS = ['×1', '×2', '×3', '×4', '×5', '×6', '×7', '×8'];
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
// 怪物外观开关：false 时优先播放 mob_* 行走帧；true 时恢复暗黑单帧立绘。
// 只影响表现，不影响刷新、属性、行为、碰撞与存档。
const DARK_MOB_ART_ENABLED = false;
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
export const ULT_ICON_TRIM: Record<string, [number, number, number, number]> = {
    default: [12, 4, 670, 660],
    gapblade: [46, 45, 569, 624],
    stormtongue: [26, 37, 648, 594],
    bloodbind: [12, 26, 661, 630],
    ashcrown: [0, 10, 704, 694],
};
// 狂暴贴图可见内容框（fx_rage*.png，448×448）：同样去透明边后铺满圆形按钮
export const RAGE_ICON_TRIM: Record<string, [number, number, number, number]> = {
    default: [44, 15, 402, 402],
    gapblade: [57, 54, 346, 341],
    stormtongue: [42, 36, 371, 356],
    bloodbind: [60, 55, 347, 330],
    ashcrown: [25, 26, 421, 396],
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
    private skillChestLayer: Node;
    private playerNode: Node;
    private playerSprite: Sprite;
    private rangeG: Graphics;
    private fxFront: Node;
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

    clock = 0;
    // 真实时间：UI 呼吸/脉冲等不受倍速影响
    private realClock = 0;
    private paused = false;
    private ended = false;
    private pauseOverlay: Node | null = null;
    private infoOverlay: Node | null = null;
    private infoResumeAfterClose = false;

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
    private fxMat: Material | null = null;
    private deathAnims: DeathAnim[] = [];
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
    private spawnTimer = 0;
    // 本局倍速档位：依次对应 ×1～×8
    private speedIdx = 0;
    private get speedMult(): number {
        return SPEED_TIERS[this.speedIdx] || 1;
    }
    private attackTimer = 0;
    private slowMotionUntil = -1;

    private playerHP = 100;
    private maxHPBonus = 0;
    private hpGrowthCounter = 0;
    private contactInvulnUntil = 0;

    // 旧生存/构筑字段：当前固定为 0，仅保留复活、护盾与免费刷新的运行时状态
    private reviveLeft = 0;
    private shieldUntil = 0;
    private runRerolls = 0;
    // 广告复活：每局一次，与免死符次数独立
    private reviveAdUsed = false;
    private revivePrompt: Node | null = null;
    private reviveAdLoading = false;
    // 圣剑/战意连续技能的下次发射倒计时；暂停时随战斗 clock 一起停住
    private weaponSkillTimer: Record<'ult' | 'rage', number> = { ult: 0, rage: 0 };
    // 施放瞬间的冷却总时长快照：局内拿到冷却卡后，当前这一轮进度环不会突然跳格
    private weaponSkillCastInterval: Record<'ult' | 'rage', number> = { ult: 30000, rage: 30000 };
    // 上次实际出手时刻：圣剑·连射靠命中减冷却时，用 2.5 秒下限兜住，避免瞬发连喷
    private weaponSkillCastAt: Record<'ult' | 'rage', number> = { ult: -99999, rage: -99999 };
    // 圣剑累计出手次数（审判·天穹按每第 3 发质变）
    private ultCasts = 0;
    // 本轮战意已通过击杀返还的冷却总量（战意·余怒每轮上限 6 秒）
    private rageCdRefunded = 0;
    // 审判线留下的焦土：每 0.5 秒对范围内敌人结算一次
    private scorches: { x: number; y: number; until: number; nextTickAt: number; damage: number }[] = [];
    private _lastUltKey = '';
    // BOSS 副本专属血条的上一帧绘制缓存
    private _lastBossBarKey = '';
    private runLevel = 1;
    private runXP = 0;
    // 本局升级与刷新消耗的永久军资，仅用于结算净变化展示。
    private runGoldSpent = 0;
    // 每秒军资的不足 1 零头与定期存档计时；等级提升后按新等级继续累计。
    private runGoldFraction = 0;
    private runIncomeSaveMs = 0;
    // 本局账号等级影响每秒军资产出；局内在特训面板升级会同步写回存档（P1-7）。
    private runAccountLevel = Math.max(1, Math.min(ACCOUNT_LEVEL_MAX, Math.floor(save.accountLevel) || 1));
    // 六项基础特训无条件完整继承局外等级；局内继续加点只保留到本局结束。
    private runStatLevels: Record<AccountStatKey, number> = ((): Record<AccountStatKey, number> => {
        const out: Record<string, number> = {};
        for (const def of ACCOUNT_STAT_DEFS) out[def.key] = getAccountStatLevel(def.key);
        return out as Record<AccountStatKey, number>;
    })();
    // 宠物装配 buff：从 petSlots 计算，不碰核心公式，只加独立叠加层
    private petBuff = this.computePetBuffs();
    private petCombat!: PetCombatManager;

    private computePetBuffs(): {
        hpPct: number; atkPct: number; hastePct: number; critRateAdd: number;
        reflectRate: number; slowChance: number; eliteDamagePct: number; goldPct: number;
    } {
        const out = {
            hpPct: 0, atkPct: 0, hastePct: 0, critRateAdd: 0,
            reflectRate: 0, slowChance: 0, eliteDamagePct: 0, goldPct: 0,
        };
        const keys = new Set(save.petSlots.filter(k => !!k) as string[]);
        if (keys.size === 0) return out;
        for (const def of PET_DEFS) {
            if (!keys.has(def.key)) continue;
            // 上阵实体死亡期间，其玩家被动同步失效；复活后恢复。
            if (this.petCombat && !this.petCombat.alive(def.key)) continue;
            const lv = getPetLevel(def.key);
            if (!(lv > 0)) continue;
            for (const passive of def.passives) {
                out[passive.stat] += petPassiveValue(passive, lv);
            }
        }
        return out;
    }

    // ===== 局内成长层（方案 A 幸存者化）=====
    // 局内卡等级：击杀升级后三选一累加，续战快照会原样保存
    private cardLv: Record<string, number> = {};
    // 待选卡次数：一次经验结算可能连续跨越多个等级
    private cardPicks = 0;
    // 已生成在场内、等待玩家点击的技能宝箱；每个箱子对应一次 cardPicks。
    private skillChests: SkillChest[] = [];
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
    // 真实击杀数：成就/排行榜/结算用它，bricks 只作军资计数，避免碎骨之握放大口径
    private runRawKills = 0;
    // 展示用累计战功：按「本次伤害 / 同档小怪基准血量 × 难度权重」累加，只增不减
    private runMerit = 0;
    // 本局已入账军资（边打边入账，按差额补记，避免暂停/退出/切后台丢失）
    private runGoldCredited = 0;
    // 续战自带的「已结算」标记：同一场战斗续战再死亡时不再重复入榜 / 计场次
    private runSettled = false;
    // ===== 成就判定事实（结算时随 BattleResult 一起交给成就系统）=====
    private runChestsOpened = 0;       // 本局开启的遗物匣数量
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
    private stageEliteSpawned = false;
    private stageElapsed = 0;
    // BOSS 副本：开场只有一只超级 BOSS；300 秒后放弃原位并追踪玩家。
    private static readonly DUNGEON_BOSS_ENRAGE_SEC = 300;
    private dungeonBoss: Boss | null = null;
    private dungeonEnraged = false;
    private dungeonExecution: Boss | null = null;
    private dungeonExecutionNextHitAt = 0;
    private dungeonNextWalkFxAt = 0;
    private dungeonClawFx: BossClawFx[] = [];
    // ===== 教学样板副本：场景机关与阶段状态 =====
    private mechanicLayer: Node | null = null;
    private dungeonMechanics: DungeonMechanic[] = [];
    private dungeonDangerNode: Node | null = null;
    private dungeonDangerG: Graphics | null = null;
    // 首领猎场：践踏蓄力截止时刻（clock，毫秒）；<=0 表示未蓄力
    private huntStompUntil = 0;
    private huntEnraged = false;
    // 首领硬直截止时刻（clock，毫秒）
    private bossStaggerUntil = 0;
    // 其余六个副本的机关与阶段状态
    private drumBuffUntil = 0;                  // 兽王战鼓：兽血攻速加成截止
    private wuBuffUntil = 0;                    // 禁武碑：武道领悟技能增伤截止
    private ritualCastUntil = 0;                // 精英试炼场：聚气引导截止
    private ritualCastDuration = 3000;
    private ritualCastStage: 'p50' | 'p25' | '' = '';
    private ritualBellSpawned = false;
    private stelePhaseStart: Record<string, number> = {};
    private nestPhases: Record<string, { alive: number; settled: boolean }> = {};
    private sigilPhases: Record<string, { alive: number; settled: boolean }> = {};
    private nestHasteUntil = 0;
    private nestHastePct = 0;
    private sigilHasteUntil = 0;
    private sigilHastePct = 0;
    private nestFury = false;
    private guardAuraNode: Node | null = null;
    private guardAuraOp: UIOpacity | null = null;
    // 本局每 10 波宝箱已领取节点，防止同一波重复领取
    private claimedWaveChests = new Set<number>();
    private waveRewardLayer: Node | null = null;
    private waveRewardToasts: WaveRewardToast[] = [];

    private shake = 0;
    private avatarNode: Node | null = null;
    private avatarGlowOp: UIOpacity | null = null;
    // 血量告急提示：本局只触发一次，计时用于淡入/停留/淡出
    private hpWarnShown = false;
    private hpWarnT = -1;
    private skillPulse = 0;
    private hudRefs: any = {};
    // 左侧已选技能图标：统一挂在同一列容器下，按卡牌 key 复用节点
    private learnedSkillNodes = new Map<string, { node: Node; lv: Label }>();
    private learnedSkillColumn: Node | null = null;
    private _learnedSkillKey = '';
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
        private heroEffect: EffectAsset | null = null,
        private fxEffect: EffectAsset | null = null,
        private stageConfig: StageBattleConfig,
    ) {
        const vs = view.getVisibleSize();
        this.W = vs.width;
        this.H = vs.height;
        // 切后台时落盘并暂停（微信小游戏后台可能被直接回收）
        game.on(Game.EVENT_HIDE, this.onAppHide, this);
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
        this.petCombat = new PetCombatManager(this, this.world, this.assets);
        // 升级宝箱也要盖在怪物与刀光之上，避免漫游到怪堆后点不到。
        this.skillChestLayer = mkNode(this.world, 'SkillChests');
        // 教学样板副本机关：需要稳定点击，放在怪物与刀光之上。
        this.mechanicLayer = mkNode(this.world, 'DungeonMechanics');
        // 人物背后的暖色光晕，增强底部站位的存在感（随立绘等比收缩）
        const auraSize = Math.round(260 * HERO_RATIO);
        const auraNode = mkNode(this.playerNode, 'Aura', 0, Math.round(30 * HERO_RATIO), auraSize, auraSize);
        const ag = auraNode.addComponent(Graphics);
        for (const [rad, alpha] of [[120, 7], [98, 11], [76, 15]] as [number, number][]) {
            ag.fillColor = uiHex('#FFB347', alpha);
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
        gg.strokeColor = uiHex('#FFC857', 210);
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
        if (this.fxEffect) {
            this.fxMat = new Material();
            this.fxMat.initialize({ effectName: this.fxEffect.name });
        }
        this.rangeG = mkNode(this.world, 'Range').addComponent(Graphics);
        this.rangeG.node.active = false;

        this.barLayer = mkNode(this.world, 'Bars');
        this.bloodG = mkNode(this.fxFront, 'Blood').addComponent(Graphics);
        this.sparkG = mkNode(this.fxFront, 'Sparks').addComponent(Graphics);
        // 可攻击标准线：仅作位置参考，实际判定由 isMonsterVisible/isBossVisible 执行。
        mkRect(this.fxFront, '#FFD27A', this.W / 2, this.entryCeilingY(), this.W - 24, 7, 38);
        mkRect(this.fxFront, '#FFE7B0', this.W / 2, this.entryCeilingY(), this.W - 24, 2, 190);

        // 受击反馈：只在屏幕四周叠一圈柔和的暗红泛光，不闪白（最大 60，300ms 淡出）
        this.hitGlowNode = mkNode(this.layer, 'HitGlow', 0, 0, this.W, this.H);
        const hg = this.hitGlowNode.addComponent(Graphics);
        const edge = 120, rows = 10, band = edge / rows;
        for (let i = 0; i < rows; i++) {
            const t = i / (rows - 1);
            const a = Math.round(60 * Math.pow(1 - t, 2));
            hg.fillColor = uiHex('#6B241C', a);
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

    // 技能图标：优先新图（tex/skills/v2），缺失回退旧图，再没有就由调用方画纹章。
    private skillArt(key: string): SpriteFrame | null {
        return this.sf(`skillv2/${key}`) || this.sf(`skill/${GD.cardArtKey(key)}`) || null;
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
        game.off(Game.EVENT_HIDE, this.onAppHide, this);
        if (this.layer && this.layer.isValid) this.layer.destroy();
    }

    // 切后台：先落盘再暂停。微信小游戏后台被回收时，最多只丢失这一帧之前的进度。
    private onAppHide(): void {
        if (this.ended) return;
        persist();
        if (!this.paused) this.pauseGame();
    }

    // ===== 战斗背景：程序绘制五档通道材质 + 两侧暗黑边框 =====
    private buildCave(): void {
        const W = this.W, H = this.H;
        this.floorG = mkNode(this.bgLayer, 'Floor').addComponent(Graphics);
        const dungeon = this.dungeonDef();
        if (dungeon) {
            // 三类副本使用已有战场原图叠加在程序化地面上，形成独立场景色调。
            const artKey = dungeon.kind === 'pet' ? 'bg/battle_toxic'
                : dungeon.kind === 'skill' ? 'bg/battle_cold' : 'bg/battle_blood';
            const art = coverSprite(this.bgLayer, this.sf(artKey), W, H);
            setOpacity(art.node, 178);
        }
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
        g.fillColor = uiHex('#06070A');
        g.rect(-M / 2, bot, M, H);
        g.fill();
        g.fillColor = uiHex('#22262E', 255);
        g.rect(-M * 0.14, bot, M * 0.32, H);
        g.fill();
        g.fillColor = uiHex('#000000', 210);
        g.rect(-M / 2, bot, M * 0.1, H);
        g.fill();
        const lineW = 2;
        const innerX = side < 0 ? M / 2 - lineW : -M / 2;
        g.fillColor = uiHex('#A17B36', 240);
        g.rect(innerX, bot, lineW, H);
        g.fill();
        g.fillColor = uiHex('#E4C079', 120);
        g.rect(side < 0 ? M / 2 - lineW - 1 : -M / 2 + lineW - 1, bot, 1, H);
        g.fill();
        for (let y = bot + 56; y < top - 40; y += 170) {
            g.fillColor = uiHex('#262B34');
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
        g.fillColor = uiHex('#2A2E36');
        g.rect(-M / 2, y - 4, M, 8);
        g.fill();
        g.fillColor = uiHex('#0B0C10');
        g.moveTo(0, y + 56 * k);
        g.lineTo(ch, y + 22 * k);
        g.lineTo(0, y - 12 * k);
        g.lineTo(-ch, y + 22 * k);
        g.close();
        g.fill();
        g.strokeColor = uiHex('#B08A44', 235);
        g.lineWidth = 1.6;
        g.moveTo(0, y + 56 * k);
        g.lineTo(ch, y + 22 * k);
        g.lineTo(0, y - 12 * k);
        g.lineTo(-ch, y + 22 * k);
        g.close();
        g.stroke();
        g.fillColor = uiHex('#8F6A2E', 200);
        g.moveTo(0, y + 40 * k);
        g.lineTo(6.5 * k, y + 22 * k);
        g.lineTo(0, y + 10 * k);
        g.lineTo(-6.5 * k, y + 22 * k);
        g.close();
        g.fill();
        g.fillColor = uiHex('#9AA1AE', 200);
        g.circle(-7 * k, y, 1.5);
        g.fill();
        g.circle(7 * k, y, 1.5);
        g.fill();
    }

    private drawBottomRail(g: Graphics, bw: number, bh: number): void {
        g.fillColor = uiHex('#06070A');
        g.rect(-bw / 2, -bh / 2, bw, bh);
        g.fill();
        g.fillColor = uiHex('#22262E', 255);
        g.rect(-bw / 2, -bh * 0.14, bw, bh * 0.32);
        g.fill();
        g.fillColor = uiHex('#000000', 210);
        g.rect(-bw / 2, -bh / 2, bw, bh * 0.12);
        g.fill();
        const lineW = 2;
        g.fillColor = uiHex('#A17B36', 240);
        g.rect(-bw / 2, bh / 2 - lineW, bw, lineW);
        g.fill();
        g.fillColor = uiHex('#E4C079', 120);
        g.rect(-bw / 2, bh / 2 - lineW - 1, bw, 1);
        g.fill();
        for (let x = -bw / 2 + 70; x < bw / 2 - 30; x += 360) {
            this.drawDiamondEmblemH(g, x, 11);
        }
    }

    private drawDiamondEmblemH(g: Graphics, x: number, ds: number): void {
        g.fillColor = uiHex('#0B0C10');
        g.moveTo(x, ds);
        g.lineTo(x + ds, 0);
        g.lineTo(x, -ds);
        g.lineTo(x - ds, 0);
        g.close();
        g.fill();
        g.strokeColor = uiHex('#B08A44', 235);
        g.lineWidth = 1.4;
        g.moveTo(x, ds);
        g.lineTo(x + ds, 0);
        g.lineTo(x, -ds);
        g.lineTo(x - ds, 0);
        g.close();
        g.stroke();
        g.fillColor = uiHex('#8F6A2E', 200);
        g.moveTo(x, ds * 0.55);
        g.lineTo(x + ds * 0.4, 0);
        g.lineTo(x, -ds * 0.55);
        g.lineTo(x - ds * 0.4, 0);
        g.close();
        g.fill();
        g.fillColor = uiHex('#9AA1AE', 200);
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
        const dungeon = this.dungeonDef();
        const idx = dungeon
            ? (dungeon.kind === 'pet' ? 2 : dungeon.kind === 'skill' ? 1 : 3)
            : Math.floor((lv - 1) / 100) % BG_THEMES.length;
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
        // 重开一局时重新安排两把武器的首次自动发射
        this.weaponSkillTimer.ult = WEAPON_FIRST_DELAY_MS.ult;
        this.weaponSkillTimer.rage = WEAPON_FIRST_DELAY_MS.rage;
        this.weaponSkillCastInterval.ult = Math.max(1, this.weaponSkillInterval('ult'));
        this.weaponSkillCastInterval.rage = Math.max(1, this.weaponSkillInterval('rage'));
        // 固定底线生存：世界即屏幕，人物固定在底部中央，怪物统一从上方刷新
        this.worldW = this.W;
        this.worldH = this.H;
        // 局内成长层：开局三围从 0 开始，全部靠三选一累加
        this.initRunProgression();
        // 旧永久升级已移除：不提供免死、开局护盾或额外重抽。
        this.reviveLeft = 0;
        this.shieldUntil = 0;
        this.runRerolls = 0;
        this.reviveAdUsed = false;
        this.petBuff = this.computePetBuffs();
        this.runGoldSpent = 0;
        this.runGoldFraction = 0;
        this.runIncomeSaveMs = 0;
        this.runAccountLevel = Math.max(1, Math.min(ACCOUNT_LEVEL_MAX, Math.floor(save.accountLevel) || 1));
        // 基础特训无条件生效；已研习并装配的技能精通额外增加对应特训等级。
        for (const def of ACCOUNT_STAT_DEFS) {
            this.runStatLevels[def.key] = getAccountStatLevel(def.key);
        }
        for (const skill of SKILL_DEFS) {
            if (!save.skillSlots.includes(skill.key)) continue;
            this.runStatLevels[skill.stat] += getSkillLevel(skill.key);
        }
        // 成就判定事实按局清零
        this.runChestsOpened = 0;
        this.runReviveUsed = 0;
        this.runAdReviveBossKill = false;
        this.runLowHpBossKill = false;
        this.player.x = this.W / 2;
        this.player.y = GROUND_Y + BATTLE_BOTTOM_LIFT + this.battleStageLift();
        this.playerHP = this.playerMaxHP();
        this.petCombat.start(save.petSlots);
        this.updateCamera();
        this.playerNode.setPosition(this.player.x, this.player.y, 0);

        this.difficulty = this.stageConfig.def.difficulty;
        // 仅保留成就兑换「开局多一张卡」，旧永久升级赠卡不再生效。
        const starterN = save.achvOwned && save.achvOwned['shop_extraCard'] ? 1 : 0;
        this.grantStarterCards(starterN);
        // 技能槽里装配的局内卡开局自带（+1 级，不参与之后的随机抽）
        this.grantEquippedBattleCards();

        this.dungeonBoss = null;
        this.dungeonEnraged = false;
        this.dungeonExecution = null;
        this.dungeonExecutionNextHitAt = 0;
        this.dungeonNextWalkFxAt = 0;
        for (const fx of this.dungeonClawFx) if (fx.node.isValid) fx.node.destroy();
        this.dungeonClawFx = [];
        this.huntStompUntil = 0;
        this.huntEnraged = false;
        this.bossStaggerUntil = 0;
        this.drumBuffUntil = 0;
        this.wuBuffUntil = 0;
        this.ritualCastUntil = 0;
        this.ritualCastDuration = 3000;
        this.ritualCastStage = '';
        this.ritualBellSpawned = false;
        this.stelePhaseStart = {};
        this.nestPhases = {};
        this.sigilPhases = {};
        this.nestHasteUntil = 0;
        this.nestHastePct = 0;
        this.sigilHasteUntil = 0;
        this.sigilHastePct = 0;
        this.nestFury = false;
        this.clearDungeonMechanics();
        this.applyBgTheme();
        if (this.isBossDungeon()) this.startBossDungeon();
        else this.startStageWave(0);
        this.drawRangeRing();
        this.refreshHud(true);
    }

    playerMaxHP(): number {
        // 局内生命 =（基础 100 + 特训生命 + 成长页生命奖励 + 击杀累积）× 局内等级成长 × 宠物 buff
        const accountHp = accountHpBonus(this.runStatLevels.hp || 0);
        const base = ACCOUNT_BASE_HP + accountHp + (save.growthHpBonus || 0) + this.maxHPBonus;
        return Math.round(base * this.levelHpMult() * (1 + this.petBuff.hpPct));
    }

    // 局内等级生命倍率：每级 +8%，每满 5 级额外 +5%（Lv30 约 3.62 倍）
    private levelHpMult(): number {
        const lv = Math.max(1, this.runLevel);
        return 1 + HP_GROWTH_PER_LEVEL * (lv - 1) + HP_GROWTH_BONUS_PER_5 * Math.floor(lv / 5);
    }

    // 战斗数值倍率：只由难度档位决定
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

    // 开局赠卡：从当前可升级卡里随机抽 n 张，各 +1 级，不弹面板。
    // 这是成就兑换的额外权益，不能排除已装配卡；装配赠送是另一条独立链路。
    private grantStarterCards(n: number): void {
        for (let i = 0; i < n; i++) {
            const pool = GD.CARD_DEFS.filter(c => this.cardLvOf(c.key) < this.cardMaxOf(c.key));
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

    private isMainStage(): boolean {
        return !!this.stageConfig && this.stageConfig.dungeon !== true;
    }

    // 主线血量压制：每章（10 关）×1.55，抵消成长页/账号攻击的线性增长，
    // 让第 100 关普通怪维持在 3~5 刀，而不是越往后越容易被一刀清屏。
    private stagePressureScale(): number {
        if (!this.isMainStage()) return 1;
        const s = Math.max(1, Math.min(100, Math.floor(this.difficulty)));
        return Math.pow(1.55, (s - 1) / 10);
    }

    // 同一关内随波次小幅提高血量；关底 BOSS 与小怪同口径（见 spawnBoss）。
    private wavePressureScale(waveIndex = this.stageWaveIndex): number {
        if (!this.isMainStage()) return 1;
        const w = Math.max(0, Math.min(99, Math.floor(waveIndex)));
        return 1 + 0.005 * w;
    }

    // 同屏小怪上限：主线按 1-100 关分段提升，副本保留原曲线。
    private mobCapForDiff(): number {
        const d = Math.max(1, this.difficulty);
        if (!this.isMainStage()) return Math.min(30, 4 + Math.floor((d - 1) / 6));
        const s = Math.min(100, d);
        let cap: number;
        if (s <= 10) cap = 8 + (s - 1) * 2 / 9;
        else if (s <= 30) cap = 10 + (s - 10) * 3 / 20;
        else if (s <= 60) cap = 13 + (s - 30) * 4 / 30;
        else if (s <= 90) cap = 17 + (s - 60) * 4 / 30;
        else cap = 21 + (s - 90) * 3 / 10;
        return Math.max(1, Math.min(MOB_HARD_CAP, Math.round(cap)));
    }

    // 每波只有 3–8 只，适当放慢开局节奏；后期逐步缩短，最低 160ms。
    private stageSpawnInterval(): number {
        if (!this.isMainStage()) return 320;
        const s = Math.max(1, Math.min(100, this.difficulty));
        let interval: number;
        if (s <= 10) interval = 520 - (s - 1) * 60 / 9;
        else if (s <= 30) interval = 460 - (s - 10) * 60 / 20;
        else if (s <= 60) interval = 400 - (s - 30) * 60 / 30;
        else if (s <= 90) interval = 340 - (s - 60) * 60 / 30;
        else interval = 280 - (s - 90) * 40 / 10;
        if (this.stageWaveIndex >= 80) interval *= 0.9;
        return Math.max(160, Math.round(interval));
    }

    // 高关卡啃咬间隔由 1200ms 缓慢缩短到 1000ms；副本保持 1200ms。
    private biteIntervalMs(): number {
        if (!this.isMainStage()) return BITE_INTERVAL_MS;
        const s = Math.max(1, Math.min(100, this.difficulty));
        return Math.round(BITE_INTERVAL_MS - Math.min(200, (s - 1) * 200 / 99));
    }

    // 新开局不再做任何养成折算：三围完全靠局内三选一，
    // 续战的三围等级由 applyRunSnapshot 从快照 cards 恢复。
    private initRunProgression(): void {
        this.clearSkillChests();
        this.cardLv = {};
        this.cardPicks = 0;
        this.clearLearnedSkills();
        this.itemLv = {};
        this.itemOrder = [];
        this.itemPicks = 0;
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

    private cardMaxOf(key: string): number {
        const def = GD.cardDef(key);
        return def ? def.maxLv : 0;
    }

    private drawRangeRing(): void {
        const t = this.clock;
        const pulse = 1 + Math.sin(t / 400) * 0.03;
        const range = 50 * (1 + this.cardLvOf('range') * 0.08) * K * pulse;
        const g = this.rangeG;
        g.clear();
        g.lineWidth = 3;
        g.strokeColor = uiHex('#FF6B35', Math.round(255 * (0.25 + Math.sin(t / 400) * 0.1)));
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
        // 普攻与技能飞行共用战斗时间流速，慢动作时不会出现两种弹体速度。
        const sdt = dtMs * (this.clock < this.slowMotionUntil ? 0.3 : 1);
        this.realClock += dtMs;
        // 技能脉动：圆形头像轻微放大 + 金边光晕渐隐
        if (this.skillPulse > 0) {
            this.skillPulse = Math.max(0, this.skillPulse - dt * 3.2);
            const k = this.skillPulse * this.skillPulse;
            if (this.avatarNode) this.avatarNode.setScale(1 + k * 0.05, 1 + k * 0.05, 1);
            if (this.avatarGlowOp) this.avatarGlowOp.opacity = Math.round(110 * k);
        }
        this.updateHpWarn(dtMs);
        this.updateEffects(dtMs);
        if (this.ended) {
            // 已生成的宠物技能特效继续短暂淡出，不随战斗结算瞬间消失。
            this.petCombat.updateVisuals(dtMs);
            return;
        }

        if (this.paused) return;

        this.updateWaveRewardToasts(dtMs);

        // 玩家技能与战斗计时不吃倍速；只有怪物刷新和运动使用 mdt
        const mdt = sdt * this.speedMult;
        this.clock += sdt;

        this.surviveTime += sdt / 1000;
        this.stageElapsed += sdt / 1000;
        this.accruePassiveGold(sdt);
        this.updateDungeonBossState();
        this.updateDungeonMechanics(sdt);
        if (this.ended) return;

        this.updateCamera();

        this.updateStageSpawning(mdt);

        // 普攻即刀光：按攻速节奏发射一轮基础刀光，伤害全部由刀光命中结算
        // 攻速 = 疾斩卡 + 饰品 + 基础特训 + 宠物攻速 buff
        const hasteBonus = this.cardLvOf('bladeHaste') * 0.08
            + this.itemLvOf('fang') * 0.15
            + accountHasteBonus(this.runStatLevels.haste || 0)
            + this.petBuff.hastePct
            + (this.clock < this.drumBuffUntil ? 0.2 : 0);
        const attackInterval = 360 / (1 + hasteBonus);
        this.attackTimer += sdt;
        // 空场不积攒攻击次数：最多保留一次待发，避免目标出现时单帧连发
        if (!this.hasVisibleTarget()) this.attackTimer = Math.min(this.attackTimer, attackInterval);
        while (this.attackTimer >= attackInterval) {
            this.attackTimer -= attackInterval;
            this.fireBaseWave();
            if (this.ended) return;
        }

        this.updatePendingShots(sdt);
        this.updateBladeWaves(sdt);
        this.updateScorches();
        if (this.ended) return;
        this.petCombat.update(sdt);
        if (this.ended) return;
        this.updatePickups(sdt);
        if (this.ended) return;
        this.updateEnemies(mdt);
        if (this.ended) return;
        // 先结算本帧伤害/清波，再判超时，最后一击优先
        this.checkStageEnd();
        if (this.ended) return;
        // 自动连射：怪物位置更新后判定，避免对入场保护/视野外目标空放
        this.updateAutoCast(sdt);

        this.playerNode.setPosition(this.player.x, this.player.y, 0);
        this.drawRangeRing();
        this.refreshHud();
        this.updateHudBreath();
        if (this.ended) return;
        // 升级奖励先落成场内可点击宝箱；点击宝箱后才打开三选一。
        this.updateSkillChests(sdt);
        this.maybeShowCardChoice();

    }

    // 等级每秒产出永久军资；只在未暂停、未结束的真实战斗时间内累计。
    private accruePassiveGold(dtMs: number): void {
        this.runGoldFraction += dtMs / 1000 * accountCoinsPerSecond(this.runAccountLevel)
            * (1 + this.petBuff.goldPct);
        const earned = Math.floor(this.runGoldFraction);
        if (earned > 0) {
            this.runGoldFraction -= earned;
            save.totalGold += earned;
            save.lifetimeGold += earned;
        }
        this.runIncomeSaveMs += dtMs;
        if (this.runIncomeSaveMs >= 5000) {
            this.runIncomeSaveMs = 0;
            persist();
        }
    }

    // ===== 关卡固定波次 =====
    private claimWaveChest(wave: number): void {
        if (wave < 10 || wave % 10 !== 0 || this.claimedWaveChests.has(wave)) return;
        this.claimedWaveChests.add(wave);
        const reward = rollStageWaveChest(wave);
        this.showWaveRewardToast(wave, reward);
        persist();
    }

    private showWaveRewardToast(wave: number, reward: StageWaveChestReward): void {
        if (!this.waveRewardLayer || !this.waveRewardLayer.isValid) {
            this.waveRewardLayer = mkNode(this.hud, 'WaveRewardToasts', 0, 0, this.W, this.H);
        }
        const layer = this.waveRewardLayer;
        const panelW = Math.min(470, this.W - 96);
        const panelH = 104;
        const slot = Math.min(2, this.waveRewardToasts.length);
        const baseY = this.H * 0.31 - slot * (panelH + 12);
        const rewardName = reward.kind === 'treasure' ? '财宝' : '战魂';
        const accent = reward.kind === 'treasure' ? '#8ED8F2' : '#D8B6FF';
        const node = mkNode(layer, `WaveReward_${wave}`, 0, baseY, panelW, panelH);
        setOpacity(node, 0);
        mkCard(node, 0, 0, panelW, panelH, {
            fill: '#15120F', topFill: '#302719', bottomFill: '#0B0A08',
            stroke: '#8A7044', strokeWidth: 1.5, radius: 12,
            glow: '#E7BD68', glowAlpha: 42, shadow: false,
        });
        // 左侧宝箱与柔光只做点缀，不遮挡右侧奖励信息。
        const glow = mkNode(node, 'RewardGlow', -panelW / 2 + 66, 2, 100, 100);
        const gg = glow.addComponent(Graphics);
        gg.fillColor = uiHex('#FFD77A', 24);
        gg.circle(0, 0, 43);
        gg.fill();
        gg.lineWidth = 1.5;
        gg.strokeColor = uiHex('#FFE4A6', 90);
        gg.circle(0, 0, 36);
        gg.stroke();
        const art = mkNode(node, 'RewardChest', -panelW / 2 + 66, 3, 76, 66);
        const chestSf = this.sf('mainicon/chest');
        if (chestSf) {
            const w = 70;
            const h = chestSf.rect.width > 0 ? w * chestSf.rect.height / chestSf.rect.width : 53;
            mkSprite(art, chestSf, 0, 0, w, h);
        } else {
            mkSigil(art, 'crown', 0, 0, 42, '#FFD77A', 245);
        }
        const textX = -panelW / 2 + 130;
        const titleW = panelW - 150;
        mkLabel(node, `第 ${wave} 波 · 通关宝箱`, 16, '#D6C5A5',
            textX + titleW / 2, 27, titleW, 26, { align: 'left', bold: true, wrap: false });
        const iconX = textX + 17;
        const iconSf = this.sf(reward.kind === 'treasure'
            ? 'mainicon/treasure' : 'mainicon/soul');
        if (iconSf) {
            const w = reward.kind === 'treasure' ? 25 : 24;
            const h = reward.kind === 'treasure' ? 34 : 30;
            mkSprite(node, iconSf, iconX, -13, w, h);
        } else {
            mkSigil(node, reward.kind === 'treasure' ? 'gem' : 'soul',
                iconX, -13, 27, accent, 255);
        }
        const amountW = panelW - 196;
        const amountLabel = mkLabel(node, `${rewardName} +0`, 25, accent,
            textX + 42 + amountW / 2, -13, amountW, 38,
            { align: 'left', bold: true, wrap: false });
        amountLabel.overflow = Label.Overflow.SHRINK;
        const toast: WaveRewardToast = {
            node, art, glow, amountLabel, amount: reward.amount, rewardName,
            age: 0, duration: 2350, baseY,
        };
        this.waveRewardToasts.push(toast);
        // 新提示始终在最上层；最多保留三条，更早的提示先结束。
        node.setSiblingIndex(layer.children.length - 1);
        while (this.waveRewardToasts.length > 3) {
            const oldest = this.waveRewardToasts.shift()!;
            if (oldest.node.isValid) oldest.node.destroy();
        }
        audioMgr.play('upgrade', 0.32, 500);
    }

    private updateWaveRewardToasts(dtMs: number): void {
        if (this.waveRewardToasts.length === 0) return;
        for (let i = this.waveRewardToasts.length - 1; i >= 0; i--) {
            const t = this.waveRewardToasts[i];
            t.age += dtMs;
            const enter = Math.min(1, t.age / 280);
            const easeOut = 1 - Math.pow(1 - enter, 3);
            const exit = Math.max(0, (t.age - (t.duration - 420)) / 420);
            const alpha = enter * (1 - exit * exit);
            const scale = 0.88 + easeOut * 0.12 + Math.sin(Math.min(1, t.age / 420) * Math.PI) * 0.025;
            t.node.setScale(scale, scale, 1);
            t.node.setPosition(0, t.baseY + (1 - easeOut) * 18 + exit * 12, 0);
            setOpacity(t.node, Math.round(255 * Math.max(0, Math.min(1, alpha))));
            const chestP = Math.min(1, t.age / 420);
            t.art.angle = Math.sin(chestP * Math.PI * 2) * (1 - chestP) * 5;
            const glowP = Math.min(1, t.age / 620);
            t.glow.setScale(0.82 + glowP * 0.32, 0.82 + glowP * 0.32, 1);
            setOpacity(t.glow, Math.round(170 * (1 - glowP)));
            const countP = Math.min(1, Math.max(0, (t.age - 260) / 480));
            const countEase = 1 - Math.pow(1 - countP, 3);
            const shown = Math.max(0, Math.round(t.amount * countEase));
            t.amountLabel.string = `${t.rewardName} +${shown}`;
            if (t.age >= t.duration) {
                if (t.node.isValid) t.node.destroy();
                this.waveRewardToasts.splice(i, 1);
            }
        }
        // 删除后让剩余提示平滑回到上方槽位，避免留下空档。
        this.waveRewardToasts.forEach((t, index) => {
            const targetY = this.H * 0.31 - index * 116;
            t.baseY += (targetY - t.baseY) * Math.min(1, dtMs / 120);
        });
    }

    private startStageWave(index: number): void {
        const def = this.stageConfig?.def;
        if (!def || index < 0 || index >= def.waves.length) return;
        this.stageWaveIndex = index;
        this.stagePending = def.waves[index];
        this.stageSpawnTimer = this.stageSpawnInterval();
        this.stageBossSpawned = false;
        this.stageEliteSpawned = false;
        // 波次专属机关不跨波保留
        this.clearWaveMechanics();
        const dungeon = this.dungeonDef();
        if (dungeon?.key === 'pet_1' && index >= 1) {
            this.spawnDungeonMechanic('gate', index);
            this.spawnFloat('断闸升起 · 点击落下可重创兽群',
                this.W / 2, this.H * 0.58, '#FFD36B', 1.2, 1500);
        } else if (dungeon?.key === 'pet_2' && (index === 1 || index >= 3)) {
            this.spawnDungeonMechanic('crystal', index);
            this.spawnFloat('寒晶浮现 · 点击减缓兽群',
                this.W / 2, this.H * 0.58, '#BDEBFF', 1.2, 1500);
        } else if (dungeon?.key === 'pet_3' && (index === 1 || index === 3)) {
            this.spawnDungeonMechanic('drum', index);
            this.spawnFloat('兽王战鼓出现 · 点击提升攻速',
                this.W / 2, this.H * 0.58, '#FFD36B', 1.2, 1500);
        } else if (dungeon?.key === 'skill_1' && index === 1) {
            this.spawnDungeonMechanic('swordTomb', index);
            this.spawnFloat('剑冢残影出现 · 点击重置技能冷却',
                this.W / 2, this.H * 0.58, '#A9E2BC', 1.2, 1500);
        } else if (dungeon?.key === 'skill_3' && (index === 2 || index === 4)) {
            this.spawnDungeonMechanic('stele', index);
            this.spawnFloat('禁武碑出现 · 击碎获得武道领悟',
                this.W / 2, this.H * 0.58, '#D9C8FF', 1.2, 1500);
        }
        this.spawnFloat(`第 ${index + 1} / ${def.waves.length} 波`, this.W / 2, this.H * 0.68,
            '#FFD36B', 1.4, 1000);
    }

    // 固定波次编队：按上阵顺序取怪物类型；未配置时沿用原随机出怪
    private stageWaveMonsterKind(waveIndex: number): string {
        const def = this.stageConfig?.def;
        const fixed = (def as GD.DungeonDef | undefined)?.fixedWaves?.[waveIndex];
        if (def && fixed && fixed.length > 0) {
            const total = def.waves[waveIndex] || fixed.length;
            const spawned = Math.max(0, Math.min(fixed.length - 1, total - this.stagePending));
            return fixed[spawned] || 'normal';
        }
        return this.chooseMonsterKind(waveIndex);
    }

    private updateStageSpawning(dtMs: number): void {
        const def = this.stageConfig?.def;
        if (!def) return;
        // BOSS 副本只有开场的一只超级 BOSS，不刷任何小怪或额外首领。
        if (this.isBossDungeon()) return;
        if (this.stageIntermission > 0) {
            this.stageIntermission -= dtMs;
            if (this.stageIntermission > 0) return;
            this.stageIntermission = 0;
            this.startStageWave(this.stageWaveIndex + 1);
        }

        const interval = this.stageSpawnInterval();
        const mobCap = Math.min(MOB_HARD_CAP, this.mobCapForDiff());
        this.stageSpawnTimer += dtMs;
        let burst = 0;
        while (this.stagePending > 0 && this.stageSpawnTimer >= interval
            && this.monsters.length < mobCap && burst < 3) {
            this.stageSpawnTimer -= interval;
            if (!this.spawnMonster(this.stageWaveMonsterKind(this.stageWaveIndex))) break;
            this.stagePending--;
            burst++;
        }
        if (this.stageSpawnTimer > interval) this.stageSpawnTimer = interval;

        // 第 20/40/60/80 波普通怪清空后追加一只精英；第 100 波只保留关底 Boss。
        const waveNumber = this.stageWaveIndex + 1;
        const waveCleared = this.stagePending === 0 && this.monsters.length === 0;
        if (this.isMainStage() && waveCleared
            && !this.stageEliteSpawned && waveNumber < 100 && waveNumber % 20 === 0) {
            this.stageEliteSpawned = this.spawnMonster('normal', undefined, 'elite');
        }
        // 技能副本：第 2、4 波清场后各追加一名精英教官，击杀后再进入下一波。
        if (this.isSkillDungeon() && waveCleared
            && !this.stageEliteSpawned && waveNumber < def.waves.length && waveNumber % 2 === 0) {
            this.stageEliteSpawned = this.spawnMonster('normal', undefined, 'elite');
            if (this.stageEliteSpawned) {
                this.spawnFloat('精英教官出现', this.W / 2, this.H * 0.64,
                    '#A9E2BC', 1.4, 1300);
                // 精英试炼场：精英出现的波次刷新试炼钟
                if (this.dungeonDef()?.key === 'skill_2') {
                    this.spawnDungeonMechanic('bell', this.stageWaveIndex);
                    this.spawnFloat('试炼钟出现 · 点击可使精英破势',
                        this.W / 2, this.H * 0.56, '#FFD36B', 1.2, 1500);
                }
            }
        }

        const last = this.stageWaveIndex === def.waves.length - 1;
        // 技能副本必须先清完本波小怪与追加精英，再召唤守关 BOSS。
        const bossReady = !this.isSkillDungeon()
            || (this.stagePending === 0 && this.monsters.length === 0);
        if (last && bossReady && !this.stageBossSpawned) {
            this.stageBossSpawned = true;
            if (def.bossKey) {
                const codex = GD.BOSS_CODEX.find(x => x.key === def.bossKey);
                if (codex) this.spawnBoss(codex.tier, codex.key);
            } else {
                this.spawnBoss('elite');
            }
            if (this.isSkillDungeon()) {
                this.spawnFloat('守关宗师现身', this.W / 2, this.H * 0.64,
                    '#A9E2BC', 1.6, 1600);
            }
            // 首领登场即视为本波结束：未使用的本波机关消失，不能囤到首领战
            this.clearWaveMechanics();
            // 残影演武场：首领登场时刷新第二个剑冢；兽王围场：首领登场刷新一次战鼓
            if (this.dungeonDef()?.key === 'skill_1') {
                this.spawnDungeonMechanic('swordTomb', -1);
            } else if (this.dungeonDef()?.key === 'pet_3') {
                this.spawnDungeonMechanic('drum', -1);
                this.spawnFloat('兽王战鼓出现 · 点击提升攻速',
                    this.W / 2, this.H * 0.58, '#FFD36B', 1.2, 1500);
            }
        }
    }

    private checkStageEnd(): void {
        const def = this.stageConfig?.def;
        if (!def || this.ended) return;
        if (this.isBossDungeon()) {
            // 击杀由 BOSS 死亡回调立即通关；这里只兜底处理异常移除。
            if (this.stageBossSpawned && this.bosses.length === 0) this.endStage(true, 'boss');
            // BOSS 副本没有超时失败：5 分钟后进入狂暴，而不是按 durationSec 结算。
            return;
        }
        const last = this.stageWaveIndex === def.waves.length - 1;
        const waveClear = this.stagePending === 0 && this.monsters.length === 0 && this.bosses.length === 0
            && (!last || this.stageBossSpawned);
        if (waveClear) {
            this.claimWaveChest(this.stageWaveIndex + 1);
            if (last) {
                this.endStage(true, 'clear');
                return;
            }
            // 本波结束后未使用的断闸/剑冢随之消失
            this.clearWaveMechanics(this.stageWaveIndex);
            if (this.stageIntermission <= 0) {
                const waveNumber = this.stageWaveIndex + 1;
                this.stageIntermission = this.isMainStage() && waveNumber % 10 === 0 ? 2000 : 1500;
            }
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

    private stageTitle(): string {
        const cfg = this.stageConfig;
        if (!cfg) return '';
        if (cfg.dungeon) {
            const dungeon = cfg.def as GD.DungeonDef;
            return `${GD.dungeonKindName(dungeon.kind).replace('副本', '')} ${dungeon.tier} 阶`;
        }
        return `第 ${cfg.def.id} 关`;
    }

    private dungeonDef(): GD.DungeonDef | null {
        return this.stageConfig?.dungeon ? this.stageConfig.def as GD.DungeonDef : null;
    }

    private isBossDungeon(): boolean {
        return this.dungeonDef()?.kind === 'boss';
    }

    private isSkillDungeon(): boolean {
        return this.dungeonDef()?.kind === 'skill';
    }

    private updateCamera(): void {
        // 生存模式镜头固定，世界坐标直接对应屏幕坐标；shake 映射为震屏像素偏移
        this.cam.x = this.W / 2;
        this.cam.y = this.H / 2;
        // 狂暴不再主动提供震屏；此处仅保留原有受击/首领等事件的震屏强度
        const amp = this.shake * (this.bladeWaves.length > 0 ? 6 : 3);
        const ox = amp > 0 ? (Math.random() * 2 - 1) * amp : 0;
        const oy = amp > 0 ? (Math.random() * 2 - 1) * amp : 0;
        this.world.setPosition(-this.cam.x + ox, -this.cam.y + oy, 0);
        // 底部锁链栅栏必须静态：抵消震屏位移，避免锁链随技能/狂暴抖动闪烁
        if (this.fenceNode) this.fenceNode.setPosition(-ox, -oy, 0);
    }

    // ===== 波次 / 刷怪 =====
    private monsterHpForKind(kind: string, applyStageCurve = false): number {
        const t = GD.MONSTER_TYPES[kind] || GD.MONSTER_TYPES.normal;
        // N(S) 与玩家伤害共用；主线额外叠加关卡压制和当前波次成长。
        const stageCurve = applyStageCurve ? this.stagePressureScale() * this.wavePressureScale() : 1;
        const baseHp = this.diffScale() * stageCurve;
        return kind === 'tank' ? Math.max(2, Math.ceil(baseHp * t.hp)) : Math.max(1, Math.floor(baseHp * t.hp));
    }

    // 档位血量倍率：随主线关卡压制逐步压缩。
    // 主线血量曲线已经承担了「越往后越耐打」，档位倍率若原样叠乘，
    // 第 100 关普通怪 4 刀时，超级 BOSS 会需要上千刀；压缩后保留精英/首领/超级的相对层级。
    private tierHpMult(base: number): number {
        const damp = Math.pow(this.stagePressureScale(), -0.6);
        return 1 + (base - 1) * damp;
    }

    private chooseMonsterKind(waveIndex = Math.floor(this.surviveTime / 20)): string {
        const roll = Math.random();
        const fastUnlocked = !this.isMainStage()
            || this.difficulty >= GD.MONSTER_TYPES.fast.minDiff;
        const tankUnlocked = !this.isMainStage()
            || this.difficulty >= GD.MONSTER_TYPES.tank.minDiff;
        switch (waveIndex % GD.WAVE_NAMES.length) {
            case 1: return fastUnlocked && roll < 0.65 ? 'fast' : 'normal';
            case 2: return tankUnlocked && roll < 0.45 ? 'tank' : 'normal';
            case 3:
                if (fastUnlocked && roll < 0.35) return 'fast';
                return tankUnlocked && roll < 0.6 ? 'tank' : 'normal';
            default: return 'normal';
        }
    }

    // 按本局累计击杀解锁档位，再按权重抽档、抽套；仅取 down 行切图
    private pickMobSet(kind: string, forceTier?: string): { setId: string; tier: string } {
        if (forceTier && MOB_TIER_SETS[forceTier]) {
            const pool = MOB_TIER_SETS[forceTier];
            return { setId: pool[Math.floor(Math.random() * pool.length)], tier: forceTier };
        }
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
    private spawnMonster(kind = this.chooseMonsterKind(), atY?: number, forceTier?: string, atX?: number): boolean {
        if (this.monsters.length >= MOB_HARD_CAP) return false;
        if (!GD.MONSTER_TYPES[kind]) kind = 'normal';
        const type = GD.MONSTER_TYPES[kind];
        // 视口上缘（世界坐标 H）之外生成，再一路走进画面
        const y = atY !== undefined
            ? atY
            : this.H + 60 * K + Math.random() * 40 * K;

        // 按击杀档位选一套行走图；仅有行走帧，初始取朝下第 0 帧
        const art = this.pickMobSet(kind, forceTier);
        // 行为只分配给普通档普通怪；精英/大BOSS/超级BOSS 保持原样
        const behavior = (kind === 'normal' && art.tier === 'normal') ? this.pickMobBehavior() : null;
        const size = 96 * 0.78 * K * type.scale * (behavior ? MOB_BEHAVIOR_SCALE[behavior] : 1);
        // 出生点直接钳在通道内，从最外侧出生也碰不到边框
        const x = atX !== undefined
            ? this.clampToLane(atX, size)
            : this.clampToLane(Math.random() * this.W, size);
        const frames = this.mobFrames[art.setId] || [];
        // 血量按档位几何倍率放大；移速沿用怪种基础值，不随档位放大
        const hp = Math.max(1, Math.ceil(this.monsterHpForKind(kind, true) * this.tierHpMult(MOB_TIER_HP[art.tier] || 1)));
        const artSize = size * MOB_ART_SCALE * MOB_TIER_SCALE[art.tier];
        const darkIndex = this.pickDarkMobIndex(kind, art.tier, behavior, art.setId);
        const darkFrame = DARK_MOB_ART_ENABLED ? (this.darkFrames[darkIndex] || null) : null;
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
            stunUntil: 0, vulnUntil: 0,
        };
        this.monsters.push(m);
        // 出生位置同样夹在栅栏线上方、顶部出生缓冲之内
        const sy = Math.max(this.fenceStopY(footDrop), Math.min(this.ceilingY(), y));
        node.setPosition(x, sy, 0);
        // 入场淡入起点；进入可视区且满保护时长后恢复 255
        setOpacity(node, SPAWN_ALPHA_MIN);
        return true;
    }

    private spawnBoss(tier: BossTier = 'elite', bossKey?: string): Boss | null {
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

        // 血量：以小怪血量为基数做几何倍增；第 100 关关底 Boss 额外 3 倍血量。
        // 与小怪同口径补齐关卡压制与波次压力，避免关底 BOSS 反而比同期小怪软。
        const finalBossHpMult = this.isMainStage() && d === 100 ? 3 : 1;
        const hp = Math.ceil(this.monsterHpForKind('normal') * this.tierHpMult(hpMult)
            * this.stagePressureScale() * this.wavePressureScale() * finalBossHpMult);
        const node = mkNode(this.bossLayer, 'Boss');
        // 原版精英 260 宽 × 260*320/338 高（390px 画布）
        const dw = 260 * K * scale;
        const dh = dw * 320 / 338;
        const codexForKey = fixedCodex || GD.BOSS_CODEX.find(x => x.tier === tier && x.eliteKey === type.key);
        let darkIndex = codexForKey ? GD.BOSS_DARK_ART[codexForKey.key] : undefined;
        if (tier === 'super' && !fixedCodex && d >= 200) darkIndex = 9;
        const darkFrame = DARK_MOB_ART_ENABLED && darkIndex !== undefined
            ? (this.darkFrames[darkIndex] || null)
            : null;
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

        // 暗黑立绘开关关闭时保留原首领/小怪图集；当前原版精英帧缺失则走 BOSS_TEMP_ART。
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
        const bar = mkNode(this.barLayer, 'BBar', x, Math.min(y + barY, this.bossBarCapY()), barW + 16 * K, barH + 16 * K);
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
            phases: new Set<string>(), vulnUntil: 0,
        };
        this.bosses.push(b);
        // 非 BOSS 类副本（宠物/技能）只有一只守关首领，记下来供阶段机制读取
        if (this.dungeonDef() && !this.isBossDungeon()) this.dungeonBoss = b;
        this.redrawBossBar(b);
        node.setPosition(x, Math.min(this.ceilingY(), y), 0);
        // 首领入场淡入；非普通档统一 800ms 保护
        setOpacity(node, SPAWN_ALPHA_MIN);
        // BOSS 出现提示只展示名称，不展示后台难度编号。
        this.spawnFloat(`${prefix} ${bossName} 出现`, x, Math.min(this.ceilingY(), y) - dw * 0.5,
            labelColor, 1.4, 1500);
        this.shake = Math.max(this.shake, tier === 'super' ? 2.2 : tier === 'big' ? 1.6 : 1.1);
        return b;
    }

    // BOSS 副本：只有一只超级 BOSS，开场停在上方；5 分钟后才开始追踪。
    private startBossDungeon(): void {
        const def = this.dungeonDef();
        if (!def) return;
        this.stageWaveIndex = 0;
        this.stagePending = 0;
        this.stageSpawnTimer = 0;
        this.stageBossSpawned = true;
        this.stageIntermission = 0;
        const b = this.spawnBoss('super', def.bossKey || 'super_lastember');
        if (!b) return;
        const hpMult = [18, 28, 42][Math.max(0, Math.min(2, def.tier - 1))];
        b.maxHp = Math.ceil(b.maxHp * hpMult);
        b.hp = b.maxHp;
        b.speed = 1.25;
        b.x = this.W / 2;
        const stopY = this.fenceStopY(b.footDrop);
        const preferredY = Math.max(stopY + 160 * K, this.H * 0.60);
        b.y = Math.max(stopY + 20, Math.min(this.ceilingY() - 150, preferredY));
        b.node.setPosition(b.x, b.y, 0);
        b.bar.setPosition(b.x, Math.min(b.y + this.bossBarOffset(b.size, b.artHeight, b.staticArt),
            this.bossBarCapY()), 0);
        // BOSS 副本使用屏幕顶部专属血条，隐藏头顶小血条避免重复
        b.bar.active = false;
        this.dungeonBoss = b;
        this.redrawBossBar(b);
        this.spawnFloat('5 分钟内击破 BOSS，否则它将狂暴逼近', this.W / 2, this.H * 0.66,
            '#F0C674', 1.8, 2200);
        // 首领猎场教学样板：开场装填 1 发弩炮
        if (def.key === 'boss_1') {
            this.spawnDungeonMechanic('ballista', -1, 1);
            this.spawnFloat('点击猎场弩炮 · 每发造成 4% 最大生命伤害',
                this.W / 2, this.H * 0.57, '#FFD36B', 1.15, 2200);
        }
    }

    private updateDungeonBossState(): void {
        this.updateDungeonBossPhases();
        if (!this.dungeonEnraged && this.stageElapsed >= Battle.DUNGEON_BOSS_ENRAGE_SEC) {
            this.dungeonEnraged = true;
            // 真正狂暴后停止一切蓄力机关，避免与逼近处决叠加
            this.huntStompUntil = 0;
            this.ritualCastUntil = 0;
            this.clearDungeonDanger();
            // 狂暴瞬间立即结算/清空未完成的卵囊与符印事件
            this.settleAllNestOnEnrage();
            this.settleAllSigilOnEnrage();
            const b = this.dungeonBoss;
            if (b && b.hp > 0) {
                b.slowUntil = 0;
                b.ultSlowUntil = 0;
                this.spawnFloat('狂暴！BOSS 正在向你走来', this.W / 2, this.H * 0.64,
                    '#FF6B52', 2.2, 2400);
                this.spawnShock(b.x, b.y, 420, '#FF4433', 900);
                this.spawnShock(b.x, b.y, 250, '#FFD08A', 620);
                this.spawnBossClaw(b.x, b.y + 40, -Math.PI / 2, 1.25, true);
                audioMgr.play('ult', 0.72, 500);
                audioMgr.play('kill', 0.5, 500);
                this.dungeonNextWalkFxAt = this.clock + 1800;
                this.shake = Math.max(this.shake, 2.4);
            }
        }
    }

    // ===== 九个副本：首领阶段（70/40、50/25、60/30、80/50/25 等）=====
    private updateDungeonBossPhases(): void {
        const def = this.dungeonDef();
        if (!def) return;
        const key = def.key;
        if (!/^(pet|skill|boss)_[123]$/.test(key)) return;
        const b = this.dungeonBoss;
        // 兽王围场：重甲亲卫存活时维持金色减伤光环
        if (key === 'pet_3') this.updateGuardAura(b && b.hp > 0 ? b : null);
        if (!b || b.hp <= 0) return;
        const ratio = b.hp / Math.max(1, b.maxHp);
        const hitPhase = (name: string, threshold: number): boolean => {
            if (b.phases.has(name) || ratio > threshold) return false;
            b.phases.add(name);
            return true;
        };
        if (key === 'pet_1') {
            // 70%：放开猎犬；40%：督军狂暴（攻速提升由 dungeonBossBiteInterval 读取）
            if (hitPhase('p70', 0.70)) {
                this.spawnFloat('督军放开了猎犬！', b.x, b.y + 120, '#FFB36B', 1.7, 1700);
                this.spawnShock(b.x, b.y, 280, '#FF9A4D', 620);
                this.summonDungeonMinion('fast', 'hound', 3, b);
            }
            if (hitPhase('p40', 0.40)) {
                this.spawnFloat('典狱长狂暴 · 攻速提升！', b.x, b.y + 120, '#FF6B52', 1.7, 1700);
                this.spawnShock(b.x, b.y, 340, '#FF4B3E', 720);
                this.shake = Math.max(this.shake, 1.8);
                audioMgr.play('ult', 0.55, 300);
            }
        } else if (key === 'pet_2') {
            // 70%：放狗并获得猎犬协同攻速；40%：孤注一掷，猎犬与首领一起提速
            if (hitPhase('p70', 0.70)) {
                this.spawnFloat('霜牙驯兽师放出了霜牙猎犬！', b.x, b.y + 120, '#A9DFFF', 1.7, 1700);
                this.spawnShock(b.x, b.y, 280, '#8FD4FF', 620);
                this.summonDungeonMinion('fast', 'hound', 3, b);
            }
            if (hitPhase('p40', 0.40)) {
                for (const m of this.monsters) if (m.tag === 'hound' && m.hp > 0) m.speed *= 1.2;
                this.spawnFloat('孤注一掷 · 猎犬与首领提速！', b.x, b.y + 120, '#FF8A6B', 1.7, 1700);
                this.spawnShock(b.x, b.y, 340, '#FF6B52', 720);
                this.shake = Math.max(this.shake, 1.8);
                audioMgr.play('ult', 0.55, 300);
            }
        } else if (key === 'pet_3') {
            // 70%：亲卫列阵；40%：冲锋号令，首领攻速与全体移速提升
            if (hitPhase('p70', 0.70)) {
                this.spawnFloat('兽王亲卫列阵 · 击破亲卫解除首领减伤！', b.x, b.y + 120, '#FFD36B', 1.7, 1900);
                this.spawnShock(b.x, b.y, 300, '#FFB347', 660);
                this.summonDungeonMinion('tank', 'guard', 2, b);
                this.summonDungeonMinion('fast', 'hunter', 3, b);
            }
            if (hitPhase('p40', 0.40)) {
                for (const m of this.monsters) if (m.hp > 0) m.speed *= 1.15;
                this.spawnFloat('兽王冲锋号令 · 首领攻速与全体移速提升！', b.x, b.y + 120, '#FF6B52', 1.7, 1900);
                this.spawnShock(b.x, b.y, 360, '#FF4B3E', 760);
                this.shake = Math.max(this.shake, 2);
                audioMgr.play('ult', 0.55, 320);
            }
        } else if (key === 'skill_1') {
            // 70%：召唤第一个残影；40%：第二个残影 + 教官攻速提升
            if (hitPhase('p70', 0.70)) {
                this.spawnFloat('幽影教官召唤演武残影！', b.x, b.y + 120, '#A9E2BC', 1.7, 1700);
                this.spawnShock(b.x, b.y, 280, '#8FC7A8', 620);
                this.summonDungeonMinion('normal', 'shadow', 1, b, 0.5);
            }
            if (hitPhase('p40', 0.40)) {
                this.spawnFloat('残影再度现身 · 教官攻速提升！', b.x, b.y + 120, '#FFB36B', 1.7, 1700);
                this.spawnShock(b.x, b.y, 340, '#FF9A4D', 720);
                this.summonDungeonMinion('normal', 'shadow', 1, b, 0.5);
                this.shake = Math.max(this.shake, 1.6);
            }
        } else if (key === 'skill_2') {
            // 70%：召唤试炼弟子；50% / 25%：聚气重击（可敲钟打断）
            if (hitPhase('p70', 0.70)) {
                this.spawnFloat('蚀空宗师召唤试炼弟子！', b.x, b.y + 120, '#FFD36B', 1.7, 1700);
                this.spawnShock(b.x, b.y, 280, '#FFC857', 620);
                this.summonDungeonMinion('fast', 'disciple', 2, b);
            }
            if (hitPhase('p50', 0.50)) this.startRitualCast(b, 'p50');
            if (hitPhase('p25', 0.25)) this.startRitualCast(b, 'p25');
        } else if (key === 'skill_3') {
            // 70% / 40%：双印封武；20%：禁武领域，继续提速但不再刷新石碑
            if (hitPhase('p70', 0.70)) {
                this.spawnStelePhase('p70');
                this.spawnFloat('禁武碑现 · 击碎石碑解除首领减伤！', b.x, b.y + 130, '#D9C8FF', 1.8, 1900);
            }
            if (hitPhase('p40', 0.40)) {
                this.spawnStelePhase('p40');
                this.spawnFloat('双印再封 · 首领攻速提升！', b.x, b.y + 130, '#FF9A8A', 1.7, 1800);
                this.spawnShock(b.x, b.y, 340, '#B99CFF', 720);
                this.shake = Math.max(this.shake, 1.8);
            }
            if (hitPhase('p20', 0.20)) {
                this.spawnFloat('赤旗宗师 · 禁武领域！', b.x, b.y + 130, '#FF8A6B', 1.7, 1700);
                this.spawnShock(b.x, b.y, 340, '#B99CFF', 720);
                audioMgr.play('ult', 0.55, 320);
            }
        } else if (key === 'boss_1') {
            // 60%：补充弩炮并开始蓄力践踏；30%：补充弩炮并负伤狂暴
            if (hitPhase('p60', 0.60)) {
                this.addBallistaCharge(1);
                if (!this.dungeonEnraged) this.startHuntStomp(b);
            }
            if (hitPhase('p30', 0.30)) {
                this.huntEnraged = true;
                this.addBallistaCharge(1);
                this.spawnFloat('巨孽负伤狂暴！', b.x, b.y + 130, '#FF8064', 1.7, 1700);
                this.spawnShock(b.x, b.y, 320, '#FF5B49', 720);
                this.shake = Math.max(this.shake, 2);
                audioMgr.play('ult', 0.55, 320);
            }
        } else if (key === 'boss_2') {
            // 70% / 40%：生成卵囊；20%：狂暴增伤且不再生成卵囊
            if (hitPhase('p70', 0.70)) this.spawnNestEggs('p70');
            if (hitPhase('p40', 0.40)) this.spawnNestEggs('p40');
            if (hitPhase('p20', 0.20)) {
                this.nestFury = true;
                this.spawnFloat('巨孽狂暴 · 伤害提高！', b.x, b.y + 130, '#FF8064', 1.7, 1700);
                this.spawnShock(b.x, b.y, 320, '#FF5B49', 720);
                audioMgr.play('ult', 0.55, 320);
            }
        } else if (key === 'boss_3') {
            // 80% / 50% / 25%：每轮两枚终焉符印
            if (hitPhase('p80', 0.80)) this.spawnSigilRound('p80');
            if (hitPhase('p50', 0.50)) this.spawnSigilRound('p50');
            if (hitPhase('p25', 0.25)) this.spawnSigilRound('p25');
        }
    }

    // ===== 教学样板副本：可点击场景机关 =====
    private clearDungeonMechanics(): void {
        for (const m of this.dungeonMechanics) {
            m.dead = true;
            if (m.node && m.node.isValid) m.node.destroy();
        }
        this.dungeonMechanics = [];
        if (this.guardAuraNode && this.guardAuraNode.isValid) this.guardAuraNode.destroy();
        this.guardAuraNode = null;
        this.guardAuraOp = null;
        this.ritualCastUntil = 0;
        this.ritualCastStage = '';
        this.huntStompUntil = 0;
        this.clearDungeonDanger();
    }

    // 清理指定波次的机关；不传参数时清理所有波次专属机关（保留首领战与开场机关）
    private clearWaveMechanics(wave?: number): void {
        for (let i = this.dungeonMechanics.length - 1; i >= 0; i--) {
            const m = this.dungeonMechanics[i];
            if (m.wave < 0) continue;
            if (wave !== undefined && m.wave !== wave) continue;
            this.removeMechanic(m);
        }
    }

    private removeMechanic(m: DungeonMechanic): void {
        m.dead = true;
        const i = this.dungeonMechanics.indexOf(m);
        if (i >= 0) this.dungeonMechanics.splice(i, 1);
        if (m.node && m.node.isValid) m.node.destroy();
    }

    private spawnDungeonMechanic(
        kind: DungeonMechanicKind, wave: number, charge = 1,
        opts: { x?: number; y?: number; unique?: boolean; phaseId?: string; expiresAt?: number } = {},
    ): DungeonMechanic | null {
        if (!this.mechanicLayer) return null;
        // 默认同类型机关同时只存在一个；卵囊/符印/禁武碑等多实例机关传 unique=false
        if (opts.unique !== false) {
            for (const old of this.dungeonMechanics.filter(m => m.kind === kind)) this.removeMechanic(old);
        }
        // 左右交错摆放，避开中间主战区；多实例机关使用显式坐标
        const rightSide = kind === 'gate' || kind === 'crystal' || kind === 'bell' || kind === 'stele';
        const x = opts.x !== undefined ? opts.x : (kind === 'egg' || kind === 'sigil' ? this.W / 2 : (rightSide ? this.W - 82 : 82));
        const y = opts.y !== undefined ? opts.y : Math.round(this.H * 0.46);
        const root = mkNode(this.mechanicLayer, `Mechanic_${kind}`, x, y, 132, 152);
        const halo = mkNode(root, 'Halo', 0, 8, 116, 116);
        const hg = halo.addComponent(Graphics);
        const haloColor = kind === 'gate' || kind === 'drum' ? '#FFB347'
            : kind === 'swordTomb' ? '#9BE2B8'
                : kind === 'crystal' ? '#9FDFFF'
                    : kind === 'stele' ? '#B99CFF'
                        : kind === 'egg' ? '#9BE28F'
                            : kind === 'sigil' ? '#FF7A6B' : '#FFD36B';
        hg.fillColor = hex(haloColor, 26);
        hg.circle(0, 0, 48);
        hg.fill();
        hg.lineWidth = 2;
        hg.strokeColor = hex(haloColor, 120);
        hg.circle(0, 0, 43);
        hg.stroke();
        const haloOp = setOpacity(halo, 110);
        const art = mkNode(root, 'Art', 0, 8, 96, 96);
        const g = art.addComponent(Graphics);
        this.drawMechanicArt(g, kind);
        const labelText = kind === 'gate' ? '点击断闸'
            : kind === 'swordTomb' ? '点击剑冢'
                : kind === 'ballista' ? '猎场弩炮'
                    : kind === 'crystal' ? '点击寒晶'
                        : kind === 'drum' ? '点击战鼓'
                            : kind === 'bell' ? '点击试炼钟'
                                : kind === 'stele' ? '击碎禁武碑'
                                    : kind === 'egg' ? '点击卵囊' : '点击符印';
        const label = mkLabel(root, labelText, 15, '#FFE7AE', 0, -66, 132, 22,
            { bold: true, wrap: false, outline: true });
        const m: DungeonMechanic = {
            kind, node: root, art, haloOp, label, x, y, phase: 0, wave, charge,
            phaseId: opts.phaseId, expiresAt: opts.expiresAt, dead: false,
        };
        this.dungeonMechanics.push(m);
        this.updateMechanicLabel(m);
        // 机关根节点不参与点击缩放，避免覆盖呼吸缩放动画
        tap(root, () => {
            if (this.ended || this.paused || m.dead) return;
            if (kind === 'gate') this.triggerGate(m);
            else if (kind === 'swordTomb') this.triggerSwordTomb(m);
            else if (kind === 'ballista') this.triggerBallista(m);
            else if (kind === 'crystal') this.triggerCrystal(m);
            else if (kind === 'drum') this.triggerDrum(m);
            else if (kind === 'bell') this.triggerBell(m);
            else if (kind === 'stele') this.triggerStele(m);
            else if (kind === 'egg') this.triggerEgg(m);
            else this.triggerSigil(m);
        }, false);
        return m;
    }

    // 机关图标全部用 Graphics 绘制，不依赖新美术素材
    private drawMechanicArt(g: Graphics, kind: DungeonMechanicKind): void {
        g.clear();
        g.lineCap = Graphics.LineCap.ROUND;
        if (kind === 'gate') {
            // 断闸：两侧铁柱 + 三道横闸 + 中央锁环
            g.fillColor = hex('#3A2C1C', 255);
            g.rect(-34, -28, 8, 56); g.fill();
            g.rect(26, -28, 8, 56); g.fill();
            g.fillColor = hex('#7D5A28', 255);
            for (const gy of [-16, 0, 16]) g.rect(-30, gy - 3, 60, 6); g.fill();
            g.strokeColor = hex('#FFD36B', 230);
            g.lineWidth = 3;
            for (const gy of [-16, 0, 16]) { g.moveTo(-30, gy); g.lineTo(30, gy); g.stroke(); }
            g.strokeColor = hex('#FFE9A8', 240);
            g.lineWidth = 3.5;
            g.circle(0, 0, 11);
            g.stroke();
            g.fillColor = hex('#FFD36B', 235);
            g.circle(0, 0, 4);
            g.fill();
        } else if (kind === 'swordTomb') {
            // 剑冢：石碑 + 斜插的长剑
            g.fillColor = hex('#2C3A33', 255);
            g.roundRect(-25, -32, 50, 46, 6); g.fill();
            g.strokeColor = hex('#8FC7A8', 210);
            g.lineWidth = 2.5;
            g.roundRect(-25, -32, 50, 46, 6); g.stroke();
            g.strokeColor = hex('#D8F5E4', 255);
            g.lineWidth = 6;
            g.moveTo(0, -18); g.lineTo(0, 26); g.stroke();
            g.lineWidth = 4;
            g.moveTo(-13, 4); g.lineTo(13, 4); g.stroke();
            g.fillColor = hex('#A9E2BC', 255);
            g.moveTo(0, 34); g.lineTo(-6, 22); g.lineTo(6, 22); g.close(); g.fill();
        } else if (kind === 'ballista') {
            // 猎场弩炮：底座 + 弓臂 + 弩箭
            g.fillColor = hex('#39291A', 255);
            g.roundRect(-24, -32, 48, 14, 4); g.fill();
            g.strokeColor = hex('#C9A25E', 255);
            g.lineWidth = 5;
            g.moveTo(-24, 6); g.quadraticCurveTo(0, -16, 24, 6); g.stroke();
            g.strokeColor = hex('#F5E7C4', 255);
            g.lineWidth = 4;
            g.moveTo(0, -24); g.lineTo(0, 28); g.stroke();
            g.fillColor = hex('#FFD36B', 255);
            g.moveTo(0, 36); g.lineTo(-7, 22); g.lineTo(7, 22); g.close(); g.fill();
            g.strokeColor = hex('#8A6A3A', 220);
            g.lineWidth = 2;
            g.moveTo(-18, -16); g.lineTo(18, -16); g.stroke();
        } else if (kind === 'crystal') {
            // 寒晶：冰蓝棱柱与碎晶
            g.fillColor = hex('#3A6B85', 255);
            g.moveTo(-30, 2); g.lineTo(-20, 30); g.lineTo(-10, 4); g.close(); g.fill();
            g.fillColor = hex('#9FDFFF', 240);
            g.moveTo(0, 36); g.lineTo(18, 6); g.lineTo(0, -34); g.lineTo(-18, 6); g.close(); g.fill();
            g.strokeColor = hex('#EAF9FF', 240);
            g.lineWidth = 2.5;
            g.moveTo(0, 36); g.lineTo(18, 6); g.lineTo(0, -34); g.lineTo(-18, 6); g.close(); g.stroke();
            g.fillColor = hex('#FFFFFF', 200);
            g.moveTo(0, 26); g.lineTo(8, 8); g.lineTo(0, -10); g.close(); g.fill();
            g.fillColor = hex('#6FB8E0', 230);
            g.moveTo(26, 4); g.lineTo(34, 26); g.lineTo(18, 20); g.close(); g.fill();
        } else if (kind === 'drum') {
            // 兽王战鼓：鼓面 + 金边 + 交叉鼓槌
            g.fillColor = hex('#3A2618', 255);
            g.circle(0, -2, 26); g.fill();
            g.strokeColor = hex('#FFB347', 235);
            g.lineWidth = 4;
            g.circle(0, -2, 26); g.stroke();
            g.strokeColor = hex('#FFE7AE', 200);
            g.lineWidth = 2;
            g.circle(0, -2, 16); g.stroke();
            g.strokeColor = hex('#D8B277', 255);
            g.lineWidth = 4;
            g.moveTo(-24, 30); g.lineTo(-4, 6); g.stroke();
            g.moveTo(24, 30); g.lineTo(4, 6); g.stroke();
        } else if (kind === 'bell') {
            // 试炼钟：青铜钟body + 钟环 + 钟舌
            g.fillColor = hex('#6B5224', 255);
            g.moveTo(-10, 24); g.quadraticCurveTo(-22, 4, -24, -10);
            g.lineTo(24, -10); g.quadraticCurveTo(22, 4, 10, 24); g.close(); g.fill();
            g.strokeColor = hex('#FFD36B', 235);
            g.lineWidth = 3;
            g.moveTo(-10, 24); g.quadraticCurveTo(-22, 4, -24, -10);
            g.lineTo(24, -10); g.quadraticCurveTo(22, 4, 10, 24); g.stroke();
            g.strokeColor = hex('#FFE7AE', 230);
            g.lineWidth = 3;
            g.circle(0, 32, 7); g.stroke();
            g.fillColor = hex('#FFD36B', 245);
            g.circle(0, -18, 6); g.fill();
        } else if (kind === 'stele') {
            // 禁武碑：暗色石碑 + 紫色禁文
            g.fillColor = hex('#2A2438', 255);
            g.roundRect(-24, -32, 48, 58, 5); g.fill();
            g.strokeColor = hex('#B99CFF', 220);
            g.lineWidth = 2.5;
            g.roundRect(-24, -32, 48, 58, 5); g.stroke();
            g.strokeColor = hex('#D9C8FF', 235);
            g.lineWidth = 3;
            g.moveTo(0, 16); g.lineTo(11, 2); g.lineTo(0, -12); g.lineTo(-11, 2); g.close(); g.stroke();
            g.moveTo(-14, -24); g.lineTo(14, -24); g.stroke();
        } else if (kind === 'egg') {
            // 巢穴卵囊：暗绿囊体 + 搏动脉络
            g.fillColor = hex('#233322', 255);
            g.ellipse(0, 0, 26, 32); g.fill();
            g.strokeColor = hex('#9BE28F', 230);
            g.lineWidth = 3;
            g.ellipse(0, 0, 26, 32); g.stroke();
            g.fillColor = hex('#5FA95C', 200);
            g.ellipse(0, 0, 15, 20); g.fill();
            g.strokeColor = hex('#D8FFD2', 190);
            g.lineWidth = 2;
            g.moveTo(-16, 10); g.lineTo(-4, 0); g.lineTo(-14, -12); g.stroke();
            g.moveTo(16, 10); g.lineTo(4, 0); g.lineTo(14, -12); g.stroke();
        } else {
            // 终焉符印：菱形符文 + 内环
            g.fillColor = hex('#FF7A6B', 46);
            g.moveTo(0, 34); g.lineTo(28, 0); g.lineTo(0, -34); g.lineTo(-28, 0); g.close(); g.fill();
            g.strokeColor = hex('#FF7A6B', 235);
            g.lineWidth = 3;
            g.moveTo(0, 34); g.lineTo(28, 0); g.lineTo(0, -34); g.lineTo(-28, 0); g.close(); g.stroke();
            g.strokeColor = hex('#FFD36B', 210);
            g.lineWidth = 2;
            g.circle(0, 0, 14); g.stroke();
            g.fillColor = hex('#FFD36B', 235);
            g.circle(0, 0, 6); g.fill();
        }
    }

    private updateMechanicLabel(m: DungeonMechanic): void {
        if (!m.label || !m.label.isValid) return;
        if (m.kind === 'ballista') {
            m.label.string = `猎场弩炮 ×${Math.max(0, m.charge)}`;
            m.label.color = uiHex(m.charge > 0 ? '#FFE7AE' : '#9C927F');
        }
    }

    private updateDungeonMechanics(dtMs: number): void {
        this.updateHuntStomp();
        this.updateRitualCast();
        if (this.ended) return;
        for (const m of this.dungeonMechanics.slice()) {
            if (m.dead) continue;
            if (m.expiresAt && m.expiresAt > 0) {
                if (this.clock >= m.expiresAt) {
                    if (m.kind === 'egg') this.settleNestEggs(m.phaseId || '', false);
                    else if (m.kind === 'sigil') this.settleSigilRound(m.phaseId || '', false, false);
                    continue;
                }
                if ((m.kind === 'egg' || m.kind === 'sigil') && m.label && m.label.isValid) {
                    const sec = Math.max(0, Math.ceil((m.expiresAt - this.clock) / 1000));
                    const txt = m.kind === 'egg' ? `卵囊 ${sec}s` : `符印 ${sec}s`;
                    if (m.label.string !== txt) m.label.string = txt;
                }
            }
            if (!m.art || !m.art.isValid) continue;
            m.phase += dtMs;
            m.art.setPosition(0, 8 + Math.sin(m.phase / 300) * 3, 0);
            const s = 1 + Math.sin(m.phase / 260) * 0.04;
            m.art.setScale(s, s, 1);
            if (m.haloOp) m.haloOp.opacity = Math.round(95 + Math.sin(m.phase / 240) * 40);
        }
    }

    // 断闸：对屏内普通怪造成一次普攻伤害并停顿，精英/首领受 25% 伤害且不被控制
    private triggerGate(m: DungeonMechanic): void {
        if (this.ended || this.paused || m.dead) return;
        this.removeMechanic(m);
        const baseDmg = BLADE_HIT_DAMAGE * this.accountAttackMult();
        let killed = 0, bossKilled = 0;
        for (let i = this.monsters.length - 1; i >= 0; i--) {
            const mon = this.monsters[i];
            if (!mon || mon.spawning || !this.isMonsterVisible(mon)) continue;
            if (mon.tier === 'normal') mon.stunUntil = Math.max(mon.stunUntil, this.clock + DUNGEON_GATE_STUN_MS);
            killed += this.damageMonsterAt(i, baseDmg * (mon.tier === 'normal' ? 1 : 0.25));
            if (this.ended) return;
        }
        for (let j = this.bosses.length - 1; j >= 0; j--) {
            const b = this.bosses[j];
            if (!b || b.spawning) continue;
            bossKilled += this.damageBossAt(j, baseDmg * 0.25);
            if (this.ended) break;
        }
        this.spawnShock(this.player.x, this.H * 0.45, 420 * K, '#FFD36B', 620);
        this.spawnShock(this.player.x, this.H * 0.42, 220 * K, '#FF8A4D', 480);
        this.spawnFloat('断闸落下！', this.player.x, this.H * 0.52, '#FFD36B', 1.6, 1300);
        this.shake = Math.max(this.shake, 1.8);
        audioMgr.play('hit', 0.6, 120);
        if (killed + bossKilled > 0) {
            this.registerKill(killed + bossKilled);
            this.rewardRunKills(killed, bossKilled);
            if (!this.ended) this.checkDeath();
        }
    }

    // 剑冢：立即结束圣剑/战意的下一轮等待，不改变各自的技能属性
    private triggerSwordTomb(m: DungeonMechanic): void {
        if (this.ended || this.paused || m.dead) return;
        this.removeMechanic(m);
        let reset = false;
        if (this.weaponSkillTimer.ult > 0) {
            this.weaponSkillTimer.ult = 0;
            reset = true;
        }
        if (this.weaponSkillTimer.rage > 0) {
            this.weaponSkillTimer.rage = 0;
            reset = true;
        }
        this.spawnShock(m.x, m.y, 240 * K, '#A9E2BC', 560);
        this.spawnFloat(reset ? '剑冢共鸣 · 冷却重置' : '剑冢共鸣 · 技能已就绪',
            m.x, m.y + 72, '#B8F0CE', 1.3, 1200);
        audioMgr.play('upgrade', 0.5, 100);
        this.refreshHud(true);
    }

    // 猎场弩炮：每发造成首领最大生命 4% 的伤害，并可打断猎场践踏
    private triggerBallista(m: DungeonMechanic): void {
        if (this.ended || this.paused || m.dead) return;
        if (m.charge <= 0) {
            this.spawnFloat('弩炮尚未装填', m.x, m.y + 76, '#C9B58E', 0.9, 800);
            return;
        }
        const boss = this.dungeonBoss;
        if (!boss || boss.hp <= 0 || boss.spawning) return;
        m.charge -= 1;
        this.updateMechanicLabel(m);
        const dmg = Math.max(1, Math.round(boss.maxHp * 0.04));
        const idx = this.bosses.indexOf(boss);
        this.spawnFloat(`弩炮命中 -${GD.formatNum(dmg)}`, boss.x, boss.y + 96, '#FFD36B', 1.4, 1200);
        this.spawnShock(boss.x, boss.y, 260 * K, '#FFD36B', 560);
        audioMgr.play('slash', 0.6, 120);
        if (this.huntStompUntil > 0) {
            this.huntStompUntil = 0;
            this.clearDungeonDanger();
            this.bossStaggerUntil = this.clock + HUNT_STOMP_INTERRUPT_STAGGER_MS;
            this.spawnFloat('践踏被打断！', boss.x, boss.y + 150, '#9CE6B0', 1.5, 1300);
        }
        if (idx >= 0) this.damageBossAt(idx, dmg, false, true);
        if (!this.ended) this.refreshHud(true);
    }

    private addBallistaCharge(n: number): void {
        const m = this.dungeonMechanics.find(x => x.kind === 'ballista' && !x.dead);
        if (!m) {
            this.spawnDungeonMechanic('ballista', -1, Math.min(HUNT_BALLISTA_MAX_CHARGE, n));
            return;
        }
        m.charge = Math.min(HUNT_BALLISTA_MAX_CHARGE, m.charge + n);
        m.phase = 0;
        this.updateMechanicLabel(m);
        this.spawnFloat(`弩炮装填 +${n}`, m.x, m.y + 76, '#FFD36B', 1.1, 1100);
    }

    private startHuntStomp(b: Boss): void {
        if (this.huntStompUntil > 0) return;
        this.huntStompUntil = this.clock + HUNT_STOMP_WINDUP_MS;
        this.spawnFloat('猎场践踏蓄力中 · 点击弩炮打断！', this.W / 2, this.H * 0.62,
            '#FF8A5C', 1.6, 1700);
        this.spawnShock(b.x, b.y, 240, '#FF6B52', 600);
        this.ensureDungeonDangerNode();
    }

    private updateHuntStomp(): void {
        if (this.huntStompUntil <= 0) return;
        if (this.clock >= this.huntStompUntil) {
            this.huntStompUntil = 0;
            this.clearDungeonDanger();
            const boss = this.dungeonBoss;
            const dmg = Math.max(1, Math.round(this.playerMaxHP() * HUNT_STOMP_DAMAGE_RATIO));
            this.spawnFloat('猎场践踏命中！', this.player.x, this.player.y + 190, '#FF7A5C', 1.8, 1500);
            this.spawnShock(this.player.x, this.player.y + 30, 280, '#FF4B3E', 650);
            this.shake = Math.max(this.shake, 2.6);
            audioMgr.play('hit', 0.7, 160);
            if (boss && boss.hp > 0) this.hurtPlayer(dmg, dmg, boss);
            return;
        }
        this.drawHuntDanger();
    }

    private ensureDungeonDangerNode(): void {
        if (this.dungeonDangerNode && this.dungeonDangerNode.isValid) return;
        const node = mkNode(this.fxBack, 'DungeonDanger');
        this.dungeonDangerNode = node;
        this.dungeonDangerG = node.addComponent(Graphics);
    }

    private clearDungeonDanger(): void {
        if (this.dungeonDangerNode && this.dungeonDangerNode.isValid) this.dungeonDangerNode.destroy();
        this.dungeonDangerNode = null;
        this.dungeonDangerG = null;
    }

    // 践踏危险区：人物正上方的半透明矩形 + 底部蓄力进度条
    private drawHuntDanger(): void {
        this.drawWindupDanger(this.huntStompUntil, HUNT_STOMP_WINDUP_MS, '#FF3B2F', '#FF7A5C', '#FFB36B');
    }

    // 通用蓄力危险区：矩形范围 + 底部进度条；试炼场聚气沿用同一套表现
    private drawWindupDanger(until: number, duration: number, zoneColor: string, edgeColor: string, barColor: string): void {
        this.ensureDungeonDangerNode();
        const g = this.dungeonDangerG;
        const node = this.dungeonDangerNode;
        if (!g || !node) return;
        const zoneW = 190 * K;
        const zoneH = Math.max(260, this.H * 0.42);
        node.setPosition(this.player.x, this.player.y + zoneH / 2, 0);
        const progress = Math.max(0, Math.min(1, 1 - (until - this.clock) / Math.max(1, duration)));
        const pulse = 0.5 + 0.5 * Math.sin(this.clock / 90);
        g.clear();
        g.fillColor = hex(zoneColor, Math.round(28 + pulse * 16));
        g.rect(-zoneW / 2, -zoneH / 2, zoneW, zoneH);
        g.fill();
        g.strokeColor = hex(edgeColor, 170);
        g.lineWidth = 2.5;
        g.rect(-zoneW / 2, -zoneH / 2, zoneW, zoneH);
        g.stroke();
        // 蓄力进度条贴近人物一侧
        const barW = zoneW - 16;
        g.fillColor = hex('#2A1512', 220);
        g.roundRect(-barW / 2, -zoneH / 2 + 10, barW, 8, 4);
        g.fill();
        g.fillColor = hex(barColor, 240);
        g.roundRect(-barW / 2, -zoneH / 2 + 10, Math.max(4, barW * progress), 8, 4);
        g.fill();
    }

    // 从首领身旁召唤机制随从；hpScale 用于让残影更脆
    private summonDungeonMinion(kind: string, tag: string, count: number, boss: Boss, hpScale = 1): void {
        for (let i = 0; i < count; i++) {
            const x = boss.x + (i - (count - 1) / 2) * 76 * K;
            const y = Math.min(this.ceilingY() - 20, boss.y + 20 * K);
            if (!this.spawnMonster(kind, y, undefined, x)) break;
            const m = this.monsters[this.monsters.length - 1];
            if (!m) continue;
            m.tag = tag;
            if (hpScale !== 1) {
                m.maxHp = Math.max(1, Math.ceil(m.maxHp * hpScale));
                m.hp = m.maxHp;
            }
        }
    }

    private countTaggedMonsters(tag: string): number {
        let n = 0;
        for (const m of this.monsters) if (m.tag === tag && m.hp > 0) n++;
        return n;
    }

    // 宠物/技能副本首领的攻速倍率：猎犬协同、亲卫/弟子、试炼钟、禁武石碑阶段等
    private dungeonBossBiteInterval(b: Boss): number {
        const base = this.biteIntervalMs();
        const dungeon = this.dungeonDef();
        if (!dungeon || b !== this.dungeonBoss) return base;
        let haste = 1;
        if (dungeon.key === 'pet_1' || dungeon.key === 'pet_2') {
            haste += Math.min(0.3, this.countTaggedMonsters('hound') * 0.1);
            if (b.phases.has('p40')) haste += 0.2;
        } else if (dungeon.key === 'pet_3' && b.phases.has('p40')) {
            haste += 0.25;
        } else if (dungeon.key === 'skill_1' && b.phases.has('p40')) {
            haste += 0.15;
        } else if (dungeon.key === 'skill_2') {
            haste += Math.min(0.16, this.countTaggedMonsters('disciple') * 0.08);
        } else if (dungeon.key === 'skill_3') {
            if (b.phases.has('p40')) haste += 0.25;
            if (b.phases.has('p20')) haste += 0.2;
        }
        return Math.max(300, Math.round(base / haste));
    }

    // 宠物/技能副本首领的移速倍率：弟子协同、兽王号令、禁武领域
    private dungeonBossMoveMult(b: Boss): number {
        const dungeon = this.dungeonDef();
        if (!dungeon || b !== this.dungeonBoss) return 1;
        let mult = 1;
        if (dungeon.key === 'skill_2') mult += Math.min(0.2, this.countTaggedMonsters('disciple') * 0.1);
        else if (dungeon.key === 'skill_3' && b.phases.has('p20')) mult += 0.2;
        else if (dungeon.key === 'pet_3' && b.phases.has('p40')) mult += 0.15;
        return mult;
    }

    // BOSS 副本通用急速倍率：首领猎场负伤狂暴、卵囊吞噬、符印超时
    private dungeonBossHasteMult(): number {
        let mult = 1;
        const key = this.dungeonDef()?.key;
        if (key === 'boss_1' && this.huntEnraged) mult += 0.2;
        if (key === 'boss_2' && this.clock < this.nestHasteUntil) mult += this.nestHastePct;
        if (key === 'boss_3' && this.clock < this.sigilHasteUntil) mult += this.sigilHastePct;
        return mult;
    }

    // ===== 霜牙兽穴：寒晶崩塌 =====
    private triggerCrystal(m: DungeonMechanic): void {
        if (this.ended || this.paused || m.dead) return;
        this.removeMechanic(m);
        const baseDmg = BLADE_HIT_DAMAGE * this.accountAttackMult();
        let killed = 0;
        for (let i = this.monsters.length - 1; i >= 0; i--) {
            const mon = this.monsters[i];
            if (!mon || mon.spawning) continue;
            if (mon.tier === 'normal') {
                // 全场普通怪减速 40% 持续 4 秒；屏内普通怪额外承受一次普攻伤害
                this.applyMechanicSlow(mon, 0.4, 4000);
                if (this.isMonsterVisible(mon)) {
                    killed += this.damageMonsterAt(i, baseDmg);
                    if (this.ended) return;
                }
            } else {
                // 精英与首领只受到短暂减速，不被冻结
                this.applyMechanicSlow(mon, 0.2, 2000);
            }
        }
        for (const b of this.bosses) {
            if (!b || b.spawning) continue;
            this.applyMechanicSlow(b, 0.2, 2000);
        }
        this.spawnShock(this.player.x, this.H * 0.45, 420 * K, '#9FDFFF', 620);
        this.spawnShock(this.player.x, this.H * 0.42, 220 * K, '#EAF9FF', 480);
        this.spawnFloat('寒晶崩塌 · 兽群减速！', this.player.x, this.H * 0.54, '#BDEBFF', 1.6, 1300);
        audioMgr.play('hit', 0.55, 140);
        if (killed > 0) {
            this.registerKill(killed);
            this.rewardRunKills(killed, 0);
            if (!this.ended) this.checkDeath();
        }
    }

    // 复用技能减速通道：40% 减速 = ultSlowRatio 0.4，持续期间不削弱更强减速
    private applyMechanicSlow(target: Monster | Boss, ratio: number, durationMs: number): void {
        if (this.clock >= target.ultSlowUntil) target.ultSlowRatio = 0;
        target.ultSlowRatio = Math.max(target.ultSlowRatio, ratio);
        target.ultSlowUntil = Math.max(target.ultSlowUntil, this.clock + durationMs);
    }

    // ===== 兽王围场：兽王战鼓 =====
    private triggerDrum(m: DungeonMechanic): void {
        if (this.ended || this.paused || m.dead) return;
        this.removeMechanic(m);
        this.drumBuffUntil = this.clock + 6000;
        this.spawnShock(this.player.x, this.player.y + 60, 260 * K, '#FFB347', 560);
        this.spawnFloat('兽血沸腾 · 人物与宠物攻速提升 20%',
            this.player.x, this.player.y + 150, '#FFD36B', 1.4, 1400);
        audioMgr.play('upgrade', 0.55, 100);
    }

    // ===== 精英试炼场：试炼钟 =====
    private triggerBell(m: DungeonMechanic): void {
        if (this.ended || this.paused || m.dead) return;
        this.removeMechanic(m);
        const boss = this.dungeonBoss;
        const hasBoss = !!boss && boss.hp > 0;
        if (boss && boss.hp > 0) {
            boss.vulnUntil = Math.max(boss.vulnUntil, this.clock + 8000);
            if (this.ritualCastUntil > 0) {
                this.ritualCastUntil = 0;
                this.ritualCastStage = '';
                this.clearDungeonDanger();
                this.bossStaggerUntil = Math.max(this.bossStaggerUntil, this.clock + 1500);
                this.spawnFloat('聚气被打断！', boss.x, boss.y + 160, '#9CE6B0', 1.6, 1400);
            }
            this.spawnFloat('破势 · 首领受到伤害提高 15%', boss.x, boss.y + 70, '#FFD36B', 1.3, 1300);
        }
        let eliteHit = false;
        for (const mon of this.monsters) {
            if (mon.tier === 'normal' || mon.hp <= 0) continue;
            mon.vulnUntil = Math.max(mon.vulnUntil, this.clock + 8000);
            eliteHit = true;
        }
        if (eliteHit && !hasBoss) {
            this.spawnFloat('破势 · 精英受到伤害提高 15%',
                this.W / 2, this.H * 0.58, '#FFD36B', 1.3, 1300);
        }
        this.spawnShock(m.x, m.y, 300 * K, '#FFD36B', 620);
        this.spawnShock(this.player.x, this.H * 0.42, 240 * K, '#FFE7AE', 480);
        audioMgr.play('hit', 0.55, 120);
    }

    // ===== 禁武秘境：禁武碑 =====
    private triggerStele(m: DungeonMechanic): void {
        if (this.ended || this.paused || m.dead) return;
        const phaseId = m.phaseId;
        this.removeMechanic(m);
        this.spawnShock(m.x, m.y, 220 * K, '#B99CFF', 540);
        audioMgr.play('hit', 0.5, 100);
        if (!phaseId) {
            // 普通波次禁武碑：获得 8 秒「武道领悟」
            this.wuBuffUntil = this.clock + 8000;
            this.spawnFloat('武道领悟 · 圣剑/战意伤害提高 25%',
                this.player.x, this.player.y + 155, '#D9C8FF', 1.4, 1500);
            this.spawnShock(this.player.x, this.player.y + 60, 240 * K, '#D9C8FF', 560);
            return;
        }
        const remain = this.dungeonMechanics.filter(x => x.kind === 'stele' && x.phaseId === phaseId && !x.dead).length;
        const boss = this.dungeonBoss;
        if (remain > 0) {
            this.spawnFloat(`禁武碑击碎 · 剩余 ${remain} 座`, m.x, m.y + 76, '#D9C8FF', 1.1, 1100);
            return;
        }
        if (!boss || boss.hp <= 0) return;
        // 同一阶段两座禁武碑全部击碎：首领破防 6 秒
        boss.vulnUntil = Math.max(boss.vulnUntil, this.clock + 6000);
        this.spawnFloat('禁武碑尽毁 · 首领破防 6 秒！', boss.x, boss.y + 140, '#FFD36B', 1.5, 1500);
        this.spawnShock(boss.x, boss.y, 300, '#B99CFF', 620);
        if (phaseId === 'p40' && this.clock - (this.stelePhaseStart['p40'] || 0) <= 10000) {
            this.bossStaggerUntil = Math.max(this.bossStaggerUntil, this.clock + 2000);
            this.spawnFloat('反击被压制 · 首领硬直 2 秒！', boss.x, boss.y + 180, '#FFE7AE', 1.4, 1400);
        }
    }

    private spawnStelePhase(phaseId: string): void {
    if (!this.dungeonBoss) return;
        this.stelePhaseStart[phaseId] = this.clock;
        const positions = [
            { x: this.W * 0.24, y: this.H * 0.54 },
            { x: this.W * 0.76, y: this.H * 0.54 },
        ];
        for (const p of positions) {
            this.spawnDungeonMechanic('stele', -1, 1, { x: p.x, y: p.y, unique: false, phaseId });
        }
    }

    private bossStelesAlive(): number {
        let n = 0;
        for (const m of this.dungeonMechanics) {
            if (!m.dead && m.kind === 'stele' && m.wave < 0) n++;
        }
        return n;
    }

    // ===== 精英试炼场：聚气重击（3 秒引导，可被试炼钟打断）=====
    private startRitualCast(b: Boss, stage: 'p50' | 'p25'): void {
        if (this.ritualCastUntil > 0) {
            if (stage === 'p25') this.ritualCastStage = 'p25';
            return;
        }
        this.ritualCastDuration = 3000;
        this.ritualCastUntil = this.clock + this.ritualCastDuration;
        this.ritualCastStage = stage;
        this.spawnFloat('蚀空宗师开始聚气 · 敲响试炼钟打断！',
            this.W / 2, this.H * 0.62, '#FFC857', 1.7, 1800);
        this.spawnShock(b.x, b.y, 260, '#FFC857', 620);
        this.ensureDungeonDangerNode();
        if (!this.ritualBellSpawned) {
            this.ritualBellSpawned = true;
            this.spawnDungeonMechanic('bell', -1);
        }
    }

    private updateRitualCast(): void {
        if (this.ritualCastUntil <= 0) return;
        if (this.clock >= this.ritualCastUntil) {
            const stage = this.ritualCastStage;
            this.ritualCastUntil = 0;
            this.ritualCastStage = '';
            this.clearDungeonDanger();
            const boss = this.dungeonBoss;
            // 最终试炼时场上仍有弟子，本次攻击伤害提高
            const amplified = stage === 'p25' && this.countTaggedMonsters('disciple') > 0;
            const dmg = Math.max(1, Math.round(this.playerMaxHP() * (amplified ? 0.2 : 0.14)));
            this.spawnFloat('聚气重击命中！', this.player.x, this.player.y + 190, '#FFB36B', 1.8, 1500);
            this.spawnShock(this.player.x, this.player.y + 30, 300, '#FFC857', 680);
            this.shake = Math.max(this.shake, 2.4);
            audioMgr.play('hit', 0.7, 160);
            if (boss && boss.hp > 0) this.hurtPlayer(dmg, dmg, boss);
            return;
        }
        this.drawWindupDanger(this.ritualCastUntil, this.ritualCastDuration, '#9B6DFF', '#C7A6FF', '#D8C8FF');
    }

    // ===== 兽王围场：重甲亲卫金色减伤光环 =====
    private updateGuardAura(b: Boss | null): void {
        const guards = b && b.hp > 0 ? Math.min(2, this.countTaggedMonsters('guard')) : 0;
        if (!b || b.hp <= 0 || guards <= 0) {
            if (this.guardAuraNode && this.guardAuraNode.isValid) this.guardAuraNode.destroy();
            this.guardAuraNode = null;
            this.guardAuraOp = null;
            return;
        }
        if (!this.guardAuraNode || !this.guardAuraNode.isValid) {
            const spriteY = b.sprite && b.sprite.node ? b.sprite.node.position.y : b.size * 0.2;
            const node = mkNode(b.node, 'GuardAura', 0, spriteY, 4, 4);
            const g = node.addComponent(Graphics);
            const r = Math.max(42, b.size * 0.48);
            g.strokeColor = hex('#FFD36B', 220);
            g.lineWidth = 4 * K;
            g.circle(0, 0, r);
            g.stroke();
            g.strokeColor = hex('#FFF1B8', 140);
            g.lineWidth = 1.5 * K;
            g.circle(0, 0, r + 7 * K);
            g.stroke();
            mkLabel(node, '亲卫护阵', 14, '#FFE7AE', 0, r + 18 * K, 120, 20,
                { bold: true, wrap: false, outline: true });
            this.guardAuraNode = node;
            this.guardAuraOp = setOpacity(node, 190);
        }
        if (this.guardAuraOp) this.guardAuraOp.opacity = Math.round(165 + Math.sin(this.clock / 220) * 35);
    }

    // ===== 巨孽巢穴：巢穴卵囊 =====
    private spawnNestEggs(phaseId: string): void {
        const b = this.dungeonBoss;
        if (!b || b.hp <= 0) return;
        this.nestPhases[phaseId] = { alive: 3, settled: false };
        const expiresAt = this.clock + 10000;
        const positions = [
            { x: this.W * 0.16, y: this.H * 0.54 },
            { x: this.W * 0.84, y: this.H * 0.54 },
            { x: this.W * 0.5, y: this.H * 0.34 },
        ];
        for (const p of positions) {
            this.spawnDungeonMechanic('egg', -1, 1, { x: p.x, y: p.y, unique: false, phaseId, expiresAt });
        }
        this.spawnFloat(phaseId === 'p40' ? '第二批卵囊出现 · 10 秒内全部击碎！' : '卵囊出现 · 10 秒内全部击碎！',
            this.W / 2, this.H * 0.66, '#B9F0A8', 1.7, 1900);
        this.spawnShock(b.x, b.y, 300, '#7FBF6A', 640);
    }

    private triggerEgg(m: DungeonMechanic): void {
        if (this.ended || this.paused || m.dead) return;
        const phaseId = m.phaseId || '';
        const state = this.nestPhases[phaseId];
        this.removeMechanic(m);
        this.spawnShock(m.x, m.y, 210 * K, '#9BE28F', 520);
        audioMgr.play('hit', 0.5, 100);
        if (!state || state.settled) return;
        state.alive = Math.max(0, state.alive - 1);
        if (state.alive > 0) {
            this.spawnFloat(`卵囊击碎 · 剩余 ${state.alive} 枚`, m.x, m.y + 76, '#D8FFD2', 1.1, 1000);
            return;
        }
        this.settleNestEggs(phaseId, true);
    }

    // success=true：玩家击碎全部卵囊，首领不回复并虚弱 8 秒；false：到时吞噬剩余卵囊
    private settleNestEggs(phaseId: string, success: boolean): void {
        const state = this.nestPhases[phaseId];
        if (!state || state.settled) return;
        state.settled = true;
        for (const m of this.dungeonMechanics.filter(x => x.kind === 'egg' && x.phaseId === phaseId)) {
            this.removeMechanic(m);
        }
        const b = this.dungeonBoss;
        if (!b || b.hp <= 0) return;
        if (success) {
            b.vulnUntil = Math.max(b.vulnUntil, this.clock + 8000);
            this.spawnFloat('卵囊尽毁 · 巨孽虚弱 8 秒！', b.x, b.y + 140, '#FFD36B', 1.6, 1500);
            this.spawnShock(b.x, b.y, 320, '#FFD36B', 660);
            audioMgr.play('upgrade', 0.55, 140);
            return;
        }
        const remain = Math.max(0, state.alive);
        if (remain <= 0) return;
        const heal = Math.max(1, Math.min(b.maxHp - b.hp, Math.round(b.maxHp * 0.03 * remain)));
        b.hp = Math.min(b.maxHp, b.hp + heal);
        this.redrawBossBar(b);
        // 每个未摧毁卵囊：攻速提高 5%，第一阶段持续 15 秒，第二阶段持续 20 秒
        const pct = 0.05 * remain;
        this.nestHastePct = Math.max(this.clock < this.nestHasteUntil ? this.nestHastePct : 0, pct);
        this.nestHasteUntil = this.clock + (phaseId === 'p40' ? 20000 : 15000);
        this.spawnFloat(`巨孽吞噬 ${remain} 枚卵囊 · 回复 ${Math.round(3 * remain)}% 生命`,
            b.x, b.y + 140, '#FF8A6B', 1.5, 1600);
        this.spawnShock(b.x, b.y, 300, '#FF6B52', 640);
        audioMgr.play('hit', 0.55, 140);
    }

    private settleAllNestOnEnrage(): void {
        for (const phaseId of Object.keys(this.nestPhases)) {
            const state = this.nestPhases[phaseId];
            if (state && !state.settled) this.settleNestEggs(phaseId, false);
        }
    }

    // ===== 终焉王座：终焉符印 =====
    private spawnSigilRound(phaseId: string): void {
        const b = this.dungeonBoss;
        if (!b || b.hp <= 0) return;
        this.sigilPhases[phaseId] = { alive: 2, settled: false };
        const expiresAt = this.clock + 12000;
        const positions = [
            { x: this.W * 0.24, y: this.H * 0.54 },
            { x: this.W * 0.76, y: this.H * 0.54 },
        ];
        for (const p of positions) {
            this.spawnDungeonMechanic('sigil', -1, 1, { x: p.x, y: p.y, unique: false, phaseId, expiresAt });
        }
        this.spawnFloat('终焉符印点亮 · 12 秒内全部摧毁！',
            this.W / 2, this.H * 0.66, '#FFB3A8', 1.7, 1900);
        this.spawnShock(b.x, b.y, 320, '#FF7A6B', 660);
    }

    private triggerSigil(m: DungeonMechanic): void {
        if (this.ended || this.paused || m.dead) return;
        const phaseId = m.phaseId || '';
        const state = this.sigilPhases[phaseId];
        this.removeMechanic(m);
        this.spawnShock(m.x, m.y, 220 * K, '#FFD36B', 520);
        audioMgr.play('hit', 0.5, 100);
        if (!state || state.settled) return;
        state.alive = Math.max(0, state.alive - 1);
        if (state.alive > 0) {
            this.spawnFloat(`符印摧毁 · 剩余 ${state.alive} 枚`, m.x, m.y + 76, '#FFE7AE', 1.1, 1000);
            return;
        }
        this.settleSigilRound(phaseId, true, false);
    }

    // success=true：两枚符印全部摧毁，审判被打断；false：超时释放全体压制
    private settleSigilRound(phaseId: string, success: boolean, byEnrage: boolean): void {
        const state = this.sigilPhases[phaseId];
        if (!state || state.settled) return;
        state.settled = true;
        for (const m of this.dungeonMechanics.filter(x => x.kind === 'sigil' && x.phaseId === phaseId)) {
            this.removeMechanic(m);
        }
        if (byEnrage) return;
        const b = this.dungeonBoss;
        if (success) {
            if (!b || b.hp <= 0) return;
            b.vulnUntil = Math.max(b.vulnUntil, this.clock + 10000);
            this.spawnFloat('审判被打断 · 首领破防 10 秒！', b.x, b.y + 140, '#FFD36B', 1.6, 1500);
            this.spawnShock(b.x, b.y, 340, '#FFD36B', 680);
            if (phaseId === 'p25') {
                this.bossStaggerUntil = Math.max(this.bossStaggerUntil, this.clock + 2000);
                this.spawnFloat('最终审判反噬 · 首领硬直 2 秒！', b.x, b.y + 180, '#FFE7AE', 1.4, 1400);
            }
            audioMgr.play('upgrade', 0.55, 140);
            return;
        }
        // 超时：首领获得 20 秒攻速强化并释放一次全体压制
        this.sigilHastePct = 0.2;
        this.sigilHasteUntil = this.clock + 20000;
        const dmg = Math.max(1, Math.round(this.playerMaxHP() * 0.14));
        this.spawnFloat('终焉审判降临！', this.player.x, this.player.y + 190, '#FF7A5C', 1.8, 1500);
        this.spawnShock(this.player.x, this.player.y + 30, 320, '#FF4B3E', 700);
        this.shake = Math.max(this.shake, 2.4);
        audioMgr.play('hit', 0.7, 160);
        if (b && b.hp > 0) this.hurtPlayer(dmg, dmg, b);
    }

    private settleAllSigilOnEnrage(): void {
        for (const phaseId of Object.keys(this.sigilPhases)) {
            const state = this.sigilPhases[phaseId];
            if (state && !state.settled) this.settleSigilRound(phaseId, false, true);
        }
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
        // 血条随剩余血量分段变色：高血量金色 → 中段橙色 → 低血量红色
        const fillColor = ratio > 0.7 ? '#F2C14E' : ratio > 0.4 ? '#FF8A3D' : '#FF4B3E';
        g.fillColor = hex(fillColor);
        g.rect(-b.barW / 2, -b.barH / 2, b.barW * ratio, b.barH);
        g.fill();
    }

    // ===== 战斗 =====
    // 可攻击标准线：怪物原点（脚底）移动到线以下、且横向进入屏内后，才可被锁定/命中。
    // 线上方仍可入场和移动，但保持不可选中、免伤与入场保护。
    private isMonsterVisible(m: Monster): boolean {
        const halfW = m.size * 0.5;
        return m.y <= this.entryCeilingY()
            && m.x + halfW > 0 && m.x - halfW < this.W;
    }

    private isBossVisible(b: Boss): boolean {
        const dw = b.size;
        return !b.dungeonExecution && b.y <= this.entryCeilingY()
            && b.x + dw / 2 > 0 && b.x - dw / 2 < this.W;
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
        if (elapsed < m.spawnGuard || m.y > this.ceilingY()) return true;
        m.spawning = false;
        setOpacity(m.node, 255);
        return false;
    }

    private updateBossEntry(b: Boss): boolean {
        if (!b.spawning) return false;
        const elapsed = this.clock - b.spawnAt;
        const p = Math.min(1, elapsed / Math.max(1, b.spawnGuard));
        setOpacity(b.node, Math.round(SPAWN_ALPHA_MIN + (255 - SPAWN_ALPHA_MIN) * p));
        if (elapsed < b.spawnGuard || b.y > this.ceilingY()) return true;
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

    // 普攻刀光：道数由局内卡决定；每道出刀时各自锁最近的、本轮未锁定的怪
    private fireBaseWave(): void {
        // 标准线内没有可攻击目标时，不生成新一轮普攻刀光。
        if (!this.hasVisibleTarget()) return;
        // 暴击率 = 爆发「毁灭·暴击」+ 处决刃 + 基础特训爆率
        const critRate = Math.min(0.95, this.cardLvOf('crit') * 0.03 + this.itemLvOf('edge') * 0.08
            + accountCritRateBonus(this.runStatLevels.critRate || 0)
            + this.petBuff.critRateAdd);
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
    }, origin?: { x: number; y: number }): number {
        const cx = origin?.x ?? this.player.x;
        const originY = origin?.y ?? this.player.y + 70;
        const list: (Monster | Boss)[] = [];
        // 所有攻击共用可攻击标准线：线上方或入场保护中的敌人不会被选中。
        for (const m of this.monsters) {
            if (!m.spawning && this.isMonsterVisible(m)) list.push(m);
        }
        for (const b of this.bosses) {
            if (!b.spawning && this.isBossVisible(b)) list.push(b);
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

    // 发射一道刀光：普通攻击、圣剑、战意共用同一飞行、命中与回收链路
    private fireWave(angle: number, damage: number, pierce: number, bossDamage: number, speedBonus: number,
        lane = 0, opts: { skill?: 'ult' | 'rage'; origin?: { x: number; y: number } } = {}): boolean {
        // 最终发射门槛：标准线内无可攻击目标时，普攻与武器技能都不空放。
        if (!this.hasVisibleTarget()) return false;
        const skill = opts.skill;
        this.skillPulse = 1;
        if (!Number.isFinite(angle)) angle = Math.PI / 2;
        // 达到上限时优先回收普通刀光；全是技能波时才回收最老的一道。
        while (this.bladeWaves.length >= WAVE_ACTIVE_MAX) {
            let removeAt = this.bladeWaves.findIndex(w => !w.skill);
            if (removeAt < 0) removeAt = 0;
            const [removed] = this.bladeWaves.splice(removeAt, 1);
            if (!removed) break;
            this.releaseWave(removed);
        }
        // 优先复用飞行体池节点；普通刀光与两把武器技能分别使用自己的贴图
        const pooled = this.wavePool.pop();
        let node: Node;
        let sp: Sprite;
        const skin = save.skins.selected;
        const skillFx = skill === 'ult' ? 'ultimate' : 'rage';
        const waveSf = skill
            ? (this.sf(`fx/${skin}_${skillFx}`) || this.sf(`fx/default_${skillFx}`))
            : this.sf(`fx/${skin}_slash`);
        if (pooled) {
            node = pooled.node;
            sp = pooled.sprite;
            node.active = true;
            node.setScale(1, 1, 1);
            sp.enabled = true;
            sp.spriteFrame = waveSf;
        } else {
            node = mkNode(this.waveLayer, skill ? 'SkillWave' : 'Wave');
            sp = mkSprite(node, waveSf, 0, 0, WEAPON_LEN, WEAPON_LEN);
            if (this.fxMat) sp.customMaterial = this.fxMat;
        }
        // 宽度卡只放大人物刀光；技能保持自身素材的原有尺寸比例。
        const fxScale = (skill === 'ult' ? ULT_WAVE_SCALE : skill === 'rage' ? RAGE_WAVE_SCALE : 1)
            * GD.skinWeaponLength(skin);
        const wScale = (skill ? 1 : 1 + this.cardLvOf('width') * 0.12) * fxScale;
        node.setScale(wScale, wScale, 1);
        // 锚点：0.5=图案中心，旋转与缩放都绕该点；非 0.5 时按比例偏移贴图
        const anchorShiftY = (0.5 - WEAPON_ANCHOR_Y) * WEAPON_LEN * fxScale;
        if (sp.node) sp.node.setPosition(0, anchorShiftY, 0);
        sp.enabled = true;
        sp.color = hex('#FFFFFF', 255);
        const origin = opts.origin || this.skillShotOrigin(angle);
        const x = origin.x - Math.sin(angle) * lane;
        const y = origin.y + Math.cos(angle) * lane;
        node.setPosition(x, y, 0);
        const { speed, life } = this.skillShotFlight(speedBonus);
        this.bladeWaves.push({
            node, sprite: sp, x, y,
            vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
            angle, life,
            pierce, bossDamage,
            prevX: x, prevY: y,
            damage, hitMonsters: new Set(), hitBosses: new Set(),
            bounces: this.cardLvOf('frostBounce'),
            lastHitSlowed: false,
            skill,
        });
        return true;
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
            const slashOffset = w.skill ? 0 : align.offset * K;
            const drawX = w.x - Math.cos(w.angle) * slashOffset;
            const drawY = w.y - Math.sin(w.angle) * slashOffset;
            w.node.setPosition(drawX, drawY, 0);
            // 普通刀光使用弧口校准；圣剑素材有独立的固有朝向，战意沿用旋转方向。
            w.node.angle = w.skill === 'ult'
                ? Math.atan2(w.vy, w.vx) * 180 / Math.PI - 90 + this.ultSpriteAngle()
                : (w.angle - align.rotation + Math.PI) * 180 / Math.PI;
            w.life -= dtMs;
            // 判定半径与刀光视觉同步：宽度卡与皮肤刀长一起放大，避免「刀光扫过却不掉血」。
            // 技能刀光保持自身素材尺寸，不吃宽度卡。
            const hitWidthMult = w.skill
                ? 1
                : (1 + this.cardLvOf('width') * 0.12) * GD.skinWeaponLength(save.skins.selected);
            // 命中判定：用逻辑位置的上一帧→当前帧扫掠，同时覆盖脚底与身体中心两个圆心
            for (let j = this.monsters.length - 1; j >= 0 && w.life > 0 && w.pierce > 0; j--) {
                const m = this.monsters[j];
                if (w.hitMonsters.has(m) || m.spawning) continue;
                if (!this.isMonsterVisible(m)) continue;
                const bodyY = m.y + m.size * 0.24;
                const hitR2 = ((28 * K + m.size * 0.12) * hitWidthMult) ** 2;
                const d = Math.min(
                    Battle.segDist2(m.x, m.y, w.prevX, w.prevY, w.x, w.y),
                    Battle.segDist2(m.x, bodyY, w.prevX, w.prevY, w.x, w.y),
                );
                if (d <= hitR2) {
                    const hitIndex = w.hitMonsters.size + w.hitBosses.size;
                    w.hitMonsters.add(m);
                    if (this.clock < m.slowUntil) w.lastHitSlowed = true;
                    this.tryChillMonster(m);
                    if (w.skill === 'ult') this.applyUltSlow(m);
                    killed += this.damageMonsterAt(j, w.damage * this.pierceHitScale(hitIndex), !!w.skill);
                    w.pierce--;
                    // 穿透耗尽后只停止造成伤害，刀光继续飞完剩余射程，保证高攻速下能看清多道
                    if (w.pierce <= 0) w.pierce = 0;
                    // 批次 1 命中后处理：圣剑减冷却 / 千刃折返 / 静电附着；折返时本轮扫描结束
                    if (this.onWaveHitMonster(w, m)) break;
                }
            }
            for (let j = this.bosses.length - 1; j >= 0 && w.life > 0 && w.pierce > 0; j--) {
                const b = this.bosses[j];
                if (w.hitBosses.has(b) || b.spawning) continue;
                if (!this.isBossVisible(b)) continue;
                if (Battle.segDist2(b.x, b.y, w.prevX, w.prevY, w.x, w.y) <= (46 * K * hitWidthMult) ** 2) {
                    const hitIndex = w.hitMonsters.size + w.hitBosses.size;
                    w.hitBosses.add(b);
                    if (this.clock < b.slowUntil) w.lastHitSlowed = true;
                    this.tryChillBoss(b);
                    if (w.skill === 'ult') this.applyUltSlow(b);
                    bossKilled += this.damageBossAt(j, w.bossDamage * this.pierceHitScale(hitIndex), !!w.skill);
                    // 命中首领同样消耗穿透，与小怪分支一致；否则穿透卡在 BOSS 身上会白嫖
                    w.pierce--;
                    if (w.pierce <= 0) w.pierce = 0;
                    if (this.onWaveHitBoss(w, b)) break;
                }
            }
            // 刀光可以打掉射手弹丸：弹丸体积小，拦截不消耗穿透
            for (let k = this.projectiles.length - 1; k >= 0 && w.life > 0; k--) {
                const p = this.projectiles[k];
                if (Battle.segDist2(p.x, p.y, w.prevX, w.prevY, w.x, w.y) <= (PROJ_HIT_R * K) ** 2) {
                    this.releaseProjectile(k);
                }
            }
            // 电弧跃迁：命中减速目标且穿透耗尽后，掉头飞向一个未命中的目标，只触发一次；
            // 静电引燃解锁后不再要求目标处于减速状态。
            const igniteLv = this.cardLvOf('staticIgnite');
            if (w.pierce <= 0 && w.bounces > 0 && (w.lastHitSlowed || igniteLv > 0) && w.life > 0) {
                const t = this.bounceTargetFor(w);
                if (t) {
                    const ang = Math.atan2(t.y - w.y, t.x - w.x);
                    const spd = Math.hypot(w.vx, w.vy) || 900 * K;
                    w.angle = ang;
                    w.vx = Math.cos(ang) * spd;
                    w.vy = Math.sin(ang) * spd;
                    w.pierce = 1;
                    w.life = Math.max(w.life, 350);
                    // 静电引燃：每次弹射后刀光伤害 +10%/级
                    if (igniteLv > 0) {
                        const k = 1 + igniteLv * 0.1;
                        w.damage *= k;
                        w.bossDamage *= k;
                    }
                    w.bounced = true;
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

    // ===== 批次 1 刀光钩子：未拿到对应卡时全部直接短路 =====
    // 圣剑·连射：普攻（非技能刀光）每次命中扣 0.1s/级 圣剑冷却
    private onBladeHitWeaponSkill(): void {
        const lv = this.cardLvOf('holySwordCd');
        if (lv <= 0) return;
        this.weaponSkillTimer.ult = Math.max(0, this.weaponSkillTimer.ult - lv * 100);
    }

    // 静电附着：弹射命中时按概率挂 35% 减速（复用已有的技能减速字段，不新增状态）
    private tryStaticCling(target: Monster | Boss): void {
        const lv = this.cardLvOf('staticCling');
        if (lv <= 0) return;
        if (this.clock < target.ultSlowUntil) return;
        if (Math.random() >= 0.15 + lv * 0.1) return;
        target.ultSlowRatio = 0.35;
        target.ultSlowUntil = this.clock + 1500;
    }

    // 千刃·回响：普通刀光首次命中时按概率原路折返，回程伤害减半，每道只折返一次。
    // 返回 true 表示本帧已经反向，外层扫描需要立即停止。
    private tryEchoWave(w: BladeWave): boolean {
        if (w.skill || w.echoed) return false;
        const lv = this.cardLvOf('bladeEcho');
        if (lv <= 0) return false;
        if (Math.random() >= 0.05 + lv * 0.2) return false;
        w.echoed = true;
        w.angle += Math.PI;
        w.vx = -w.vx;
        w.vy = -w.vy;
        w.damage *= 0.5;
        w.bossDamage *= 0.5;
        w.pierce = 1;
        w.hitMonsters.clear();
        w.hitBosses.clear();
        w.life = Math.max(w.life, 420);
        this.spawnFloat('回响', w.x, w.y + 20, '#FFD37A', 1, 520);
        return true;
    }

    private onWaveHitMonster(w: BladeWave, m: Monster): boolean {
        if (!w.skill) this.onBladeHitWeaponSkill();
        if (w.bounced) this.tryStaticCling(m);
        return this.tryEchoWave(w);
    }

    private onWaveHitBoss(w: BladeWave, b: Boss): boolean {
        if (!w.skill) this.onBladeHitWeaponSkill();
        if (w.bounced) this.tryStaticCling(b);
        return this.tryEchoWave(w);
    }

    // 审判·天穹的焦土：2 秒内每 0.5 秒对范围内小怪结算一次，用现有冲击波做轻表现。
    private addScorch(x: number, y: number, damage: number, durationMs: number): void {
        this.scorches.push({ x, y, until: this.clock + durationMs, nextTickAt: this.clock + 500, damage });
        this.spawnShock(x, y, 110 * K, '#FF8A2B', 320);
    }

    private updateScorches(): void {
        if (this.scorches.length === 0) return;
        const r2 = (120 * K) ** 2;
        for (let i = this.scorches.length - 1; i >= 0; i--) {
            const s = this.scorches[i];
            if (this.clock >= s.until) { this.scorches.splice(i, 1); continue; }
            if (this.clock < s.nextTickAt) continue;
            s.nextTickAt = this.clock + 500;
            this.spawnShock(s.x, s.y, 80 * K, '#FF7A3C', 220);
            for (let j = this.monsters.length - 1; j >= 0; j--) {
                const m = this.monsters[j];
                const dx = m.x - s.x, dy = m.y - s.y;
                if (dx * dx + dy * dy > r2) continue;
                this.damageMonsterAt(j, s.damage, true);
            }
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
                const fired = this.fireWave(angle, s.damage, 1 + this.cardLvOf('pierce'), s.bossDamage, 0, s.lane);
                if (fired) audioMgr.play('slash', 0.5, 45);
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
        const chill = this.clock < m.slowUntil ? SLOW_RATIO : 1;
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

    // 皮肤仅改变外观，不再提供战斗属性加成。
    private runDamageMult(): number {
        return 1;
    }

    private damageMonsterAt(index: number, damage: number, weaponSkill = false): number {
        const m = this.monsters[index];
        if (!m || m.spawning || !this.isMonsterVisible(m)) return 0;
        // 处决：血量低于 25% 的怪被任意伤害命中时直接斩杀
        if (this.cardLvOf('execute') > 0 && m.hp > 0 && m.hp <= m.maxHp * 0.25) {
            this.spawnFloat('处决', m.x, m.y + m.size * 0.42, STATE.relic, 1, 520);
            this.killMonsterAt(index);
            return 1;
        }
        // 圣剑/战意只在各自刀光的基础伤害中结算武器属性；此处保留副本技能增伤。
        if (weaponSkill && this.clock < this.wuBuffUntil) damage = Math.round(damage * 1.25);
        const eliteMult = m.tier === 'normal' ? 1 : 1 + this.petBuff.eliteDamagePct;
        damage = Math.max(1, Math.round(damage * this.diffScale() * this.runDamageMult() * eliteMult));
        // 试炼钟破势：易伤期间受到的伤害提高 15%
        if (this.clock < m.vulnUntil) damage = Math.max(1, Math.round(damage * 1.15));
        // 飘字按实际扣血显示，击杀时只显示死前剩余血量
        const shown = Math.max(0, Math.min(damage, m.hp));
        if (shown > 0) this.addMerit(shown);
        m.hp -= damage;
        audioMgr.play('hit', 0.45, 40);
        // 小怪不显示血条：受击帧 + 伤害飘字，不额外叠加闪白
        m.hitUntil = this.clock + 240;
        if (shown > 0) this.spawnFloat(`-${GD.formatNum(shown)}`, m.x, m.y + m.size * 0.42, '#EBD9C4', 0.75, 480);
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
        // 战意·余怒：每次击杀扣战意剩余冷却，每轮上限 6 秒
        this.refundRageCdOnKill();
        // 击杀经验：普通 1、精英 3、BOSS 6、超级 BOSS 12；演武残影不掉落经验奖励
        if (m.tag !== 'shadow') this.gainXp(GD.xpForTier(m.tier));
        if (m.kind && m.kind !== 'normal') this.runSpecialKills++;
        // 不再生成几何布娃娃；原怪节点直接隐藏并回池，保留能量碎光与分裂逻辑。
        this.releaseMobNode(m.node, m.sprite);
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
            stunUntil: 0, vulnUntil: 0,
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
        // 关卡与副本共用同一份图鉴；首杀只发一次，重复通关不再发奖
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

    private damageBossAt(index: number, damage: number, weaponSkill = false, raw = false): number {
        const b = this.bosses[index];
        if (!b || b.spawning || b.dungeonExecution || !this.isBossVisible(b)) return 0;
        // raw=true 用于机关按最大生命百分比结算，跳过玩家倍率。
        if (!raw) {
            if (weaponSkill && this.clock < this.wuBuffUntil) damage = Math.round(damage * 1.25);
            damage = Math.max(1, Math.round(damage * this.diffScale() * this.runDamageMult()
                * (1 + this.petBuff.eliteDamagePct)));
        }
        const key = this.dungeonDef()?.key;
        // 残影演武场：演武残影存活时，首领受到的伤害降低 15%
        if (key === 'skill_1' && b === this.dungeonBoss
            && this.countTaggedMonsters('shadow') > 0) {
            damage = Math.max(1, Math.round(damage * 0.85));
        }
        // 兽王围场：每名存活重甲亲卫使首领受到的伤害降低 10%（上限 20%）
        if (key === 'pet_3' && b === this.dungeonBoss) {
            const guards = Math.min(2, this.countTaggedMonsters('guard'));
            if (guards > 0) damage = Math.max(1, Math.round(damage * (1 - guards * 0.1)));
        }
        // 禁武秘境：首领阶段仍有禁武碑存活时，技能伤害降低 30%
        if (key === 'skill_3' && b === this.dungeonBoss && weaponSkill
            && this.bossStelesAlive() > 0) {
            damage = Math.max(1, Math.round(damage * 0.7));
        }
        // 副本机关易伤：破势/破防/虚弱期间受到的全部伤害提高 15%
        if (this.clock < b.vulnUntil) damage = Math.max(1, Math.round(damage * 1.15));
        const shown = Math.max(0, Math.min(damage, b.hp));
        if (shown > 0) this.addMerit(shown);
        b.hp -= damage;
        this.redrawBossBar(b);
        if (b.hp > 0) return 0;
        this.runEliteKills++;
        // BOSS 经验：精英 3、大 BOSS 6、超级 BOSS 12
        this.gainXp(GD.xpForTier(b.tier));
        // 战意·余怒：击杀首领同样返还战意冷却
        this.refundRageCdOnKill();
        // 击杀提示统一读 BOSS 自身名字，大 BOSS / 超级 BOSS 不再串用精英图集名
        this.bricks += 50;
        this.recordBossCodex(b);
        // 成就事实：BOSS 死亡瞬间记录残血 1% 反杀 / 广告复活后反杀
        const hpRatio = this.playerHP / Math.max(1, this.playerMaxHP());
        const lowHpKill = this.playerHP > 0 && hpRatio <= 0.01;
        if (lowHpKill) this.runLowHpBossKill = true;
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
        if (this.dungeonBoss === b) this.dungeonBoss = null;
        // 章末指定 BOSS / BOSS 副本死亡立即通关；普通关仍需清完最后一波。
        // 灰烬兽栏/霜牙兽穴/残影演武场先清完首领召唤的猎犬或残影，再由波次结算通关。
        const dungeonKey = this.dungeonDef()?.key;
        const scriptedDungeon = dungeonKey === 'pet_1' || dungeonKey === 'pet_2' || dungeonKey === 'skill_1';
        if (this.isBossDungeon()
            || (!scriptedDungeon && this.stageConfig?.def.bossKey === `${b.tier}_${b.elite}`)) {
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
        // 军资计数：每只怪 1 点，旧碎骨之握已迁入吸血卡
        this.bricks += count;
        this.runRawKills += count;
        // 击杀统计在全模式累计（关卡是当前唯一 PVE 入口，旧档选优也依赖该字段）
        save.totalKills += count;
        // 单局首次达到 30 杀时触发一次慢动作，本局后续不再重复
        if (!this.runSlowMoDone && this.runRawKills >= 30) {
            this.runSlowMoDone = true;
            this.slowMotionUntil = this.clock + 200;
        }
    }

    // 固定攻击点数（特训 + 成长页奖励）折算为普攻与技能倍率；无加成时保持原伤害。
    private accountAttackMult(): number {
        return (ACCOUNT_BASE_ATTACK + accountAttackBonus(this.runStatLevels.attack || 0)
            + (save.growthAttackBonus || 0))
            / ACCOUNT_BASE_ATTACK
            * (1 + this.petBuff.atkPct);
    }

    // ===== 宠物战斗宿主：目标与伤害均复用本局现有结算 =====
    playerDamageMult(): number {
        return this.accountAttackMult();
    }

    get playerX(): number { return this.player.x; }
    get playerY(): number { return this.player.y; }

    // 局内宠物站位：贴在圣剑（左）与战意（右）按钮的左上/右上角。
    petHudSlotPosition(index: number): { x: number; y: number } {
        const s = Math.min(1, Math.max(0.72, this.W / 720));
        const btnSize = Math.round(88 * s);
        const hitSize = btnSize + 16;
        const gap = Math.min(Math.round(138 * s), Math.floor(this.W / 2 - hitSize / 2 - 12));
        const corner = Math.round(52 * s);
        const btnCy = GROUND_Y + HERO_RING_CY + btnSize / 2 + this.battleStageLift()
            - Math.round(SKILL_BTN_DROP * s);
        const leftX = this.W / 2 - gap;
        const rightX = this.W / 2 + gap;
        const slots = [
            { x: leftX - corner, y: btnCy + corner },
            { x: leftX + corner, y: btnCy + corner },
            { x: rightX - corner, y: btnCy + corner },
            { x: rightX + corner, y: btnCy + corner },
        ];
        return slots[Math.max(0, Math.min(slots.length - 1, Math.floor(index)))];
    }

    petTargets(): PetTarget[] {
        const monsters = this.monsters.filter(m => !m.spawning && this.isMonsterVisible(m));
        const bosses = this.bosses.filter(b => !b.spawning && !b.dungeonExecution && this.isBossVisible(b));
        const targets = ([] as PetTarget[]).concat(monsters, bosses);
        for (const t of targets) t.maxHp = (t as Monster | Boss).maxHp;
        return targets;
    }

    damagePetTarget(target: PetTarget, rawDamage: number): PetDamageResult {
        if (this.ended) return { killed: false, boss: false };
        // 兽群·共生：宠物命中按最大生命比例回血（未拿到卡时为 0）
        const healPct = this.petCardMods().healPct;
        if (healPct > 0) this.healPlayerByAmount(this.playerMaxHP() * healPct);
        const bossIndex = this.bosses.indexOf(target as Boss);
        if (bossIndex >= 0) {
            return { killed: this.damageBossAt(bossIndex, rawDamage) > 0, boss: true };
        }
        const monsterIndex = this.monsters.indexOf(target as Monster);
        if (monsterIndex >= 0) {
            return { killed: this.damageMonsterAt(monsterIndex, rawDamage) > 0, boss: false };
        }
        return { killed: false, boss: false };
    }

    slowPetTarget(target: PetTarget, durationMs: number): void {
        const until = this.clock + Math.max(0, durationMs);
        const actual = target as Monster | Boss;
        actual.slowUntil = Math.max(actual.slowUntil || 0, until);
        actual.frostAt = this.clock;
    }

    stunPetTarget(target: PetTarget, durationMs: number): void {
        if (this.ended || target.dungeonExecution) return;
        const isBoss = this.bosses.indexOf(target as Boss) >= 0;
        // 首领只吃很短的震慑，避免覆盖副本机制与节奏。
        const duration = isBoss ? Math.min(450, durationMs) : durationMs;
        const actual = target as Monster | Boss;
        actual.stunUntil = Math.max(actual.stunUntil || 0, this.clock + Math.max(0, duration));
    }

    healPlayerByPet(percent: number): number {
        if (this.ended) return 0;
        const maxHp = this.playerMaxHP();
        const before = this.playerHP;
        this.playerHP = Math.min(maxHp, before + Math.max(1, maxHp * Math.max(0, percent)));
        return this.playerHP - before;
    }

    grantPetGold(level: number): number {
        if (this.ended) return 0;
        const amount = 2 + Math.floor(Math.max(1, level) / 4);
        save.totalGold += amount;
        save.lifetimeGold += amount;
        persist();
        return amount;
    }

    recordPetKills(normal: number, boss: number): void {
        if (normal <= 0 && boss <= 0) return;
        this.registerKill(normal + boss);
        this.rewardRunKills(normal, boss);
        this.checkDeath();
    }

    petFloat(text: string, x: number, y: number, color: string, scale = 0.9): void {
        if (text) this.spawnFloat(text, x, y, color, scale, 850);
    }

    onPetAliveChanged(): void {
        // 宠物阵亡只会降低最大生命上限，不再把当前血量立刻夹掉：
        // 否则「宠物死了反而扣玩家血」，等于给玩家一次非预期伤害。
        this.petBuff = this.computePetBuffs();
        this.refreshHud();
    }

    isBattleEnded(): boolean {
        return this.ended;
    }

    petFxMaterial(): Material | null {
        return this.fxMat;
    }

    // 兽王围场「兽血」：人物与出战宠物攻速 +20%，不叠加
    petHasteMult(): number {
        return this.clock < this.drumBuffUntil ? 1.2 : 1;
    }

    // ===== 批次 1 宠物钩子：未拿到对应卡时全部为 0，宠物保持原有强度 =====
    petCardMods(): {
        atkPct: number; hastePct: number; critRate: number; critDamage: number;
        healPct: number; burstPct: number;
    } {
        const command = this.cardLvOf('petCommand');
        const frenzy = this.cardLvOf('petFrenzy');
        const symbiosis = this.cardLvOf('petSymbiosis');
        // 共生：宠物伤害的 25%/35% 转治疗，按每次命中折成最大生命的 2%/2.8%（避免高关伤害尺度失真）
        const healPct = symbiosis === 1 ? 0.02 : symbiosis >= 2 ? 0.028 : 0;
        return {
            atkPct: command * 0.1,
            hastePct: command * 0.15,
            critRate: frenzy * 0.08,
            critDamage: frenzy * 0.3,
            healPct,
            burstPct: symbiosis > 0 ? 1 + symbiosis : 0,
        };
    }

    // 宠物伤害转治疗：只回当前血，不越上限
    healPlayerByAmount(amount: number): void {
        if (!(amount > 0) || this.ended || this.playerHP <= 0) return;
        const max = this.playerMaxHP();
        if (this.playerHP >= max) return;
        this.playerHP = Math.min(max, this.playerHP + amount);
        this.refreshHud();
    }

    // 兽群·共生：宠物阵亡自爆，按宠物攻击口径对范围内小怪/首领结算一次
    petDeathBurst(x: number, y: number): void {
        const burst = this.petCardMods().burstPct;
        if (burst <= 0) return;
        const damage = this.playerDamageMult() * burst;
        const r2 = (110 * K) ** 2;
        this.spawnShock(x, y, 130 * K, '#7BD4FF', 320);
        for (let j = this.monsters.length - 1; j >= 0; j--) {
            const m = this.monsters[j];
            const dx = m.x - x, dy = m.y - y;
            if (dx * dx + dy * dy > r2) continue;
            this.damageMonsterAt(j, damage, true);
        }
        for (let j = this.bosses.length - 1; j >= 0; j--) {
            const b = this.bosses[j];
            const dx = b.x - x, dy = b.y - y;
            if (dx * dx + dy * dy > r2) continue;
            this.damageBossAt(j, damage, true);
        }
    }

    // 战意·余怒：击杀返还战意冷却 0.3s/0.5s，每轮上限 6 秒
    private refundRageCdOnKill(): void {
        const lv = this.cardLvOf('rageAftermath');
        if (lv <= 0) return;
        const room = 6000 - this.rageCdRefunded;
        if (room <= 0) return;
        const gain = Math.min(room, 100 + lv * 200);
        this.rageCdRefunded += gain;
        this.weaponSkillTimer.rage = Math.max(0, this.weaponSkillTimer.rage - gain);
    }

    // 暴击伤害与首领暴击倍率（基础 2 倍 + 毁灭卡 + 基础特训爆伤）
    private critDamageNow(): number {
        return (2 + this.cardLvOf('crit') * 0.1
            + accountCritDamageBonus(this.runStatLevels.critDamage || 0))
            * this.accountAttackMult();
    }

    private critBossDamageNow(): number {
        return this.critDamageNow();
    }

    // 圣剑/战意技能刀光：出手时锁定各自的攻击、爆率与爆伤。
    // 通用特训、宠物和局内暴击卡仍可生效，两把武器不串用对方的矩阵属性。
    private weaponSkillDamage(kind: 'ult' | 'rage'): number {
        const isUlt = kind === 'ult';
        const weaponLv = (key: string): number => save.matrixLevels[kind]?.[key] || 0;
        const critRateBonus = isUlt
            ? ultCritRateBonus(weaponLv('critRate'))
            : rageCritRateBonus(weaponLv('critRate'));
        const critDamageBonus = isUlt
            ? ultCritDamageBonus(weaponLv('critDamage'))
            : rageCritDamageBonus(weaponLv('critDamage'));
        const critRate = Math.min(0.95, this.cardLvOf('crit') * 0.03
            + this.itemLvOf('edge') * 0.08
            + accountCritRateBonus(this.runStatLevels.critRate || 0)
            + this.petBuff.critRateAdd
            + critRateBonus
            // 战意·暴走：只加战意爆率
            + (isUlt ? 0 : this.cardLvOf('rageFrenzy') * 0.12));
        const isCrit = Math.random() < critRate;
        const critMult = isCrit
            ? 2 + this.cardLvOf('crit') * 0.1
                + accountCritDamageBonus(this.runStatLevels.critDamage || 0)
                + critDamageBonus
                // 战意·暴走：只加战意爆伤
                + (isUlt ? 0 : this.cardLvOf('rageFrenzy') * 0.4)
            : 1;
        const attackMult = 1 + (isUlt
            ? ultAttackBonus(weaponLv('attack'))
            : rageAttackBonus(weaponLv('attack')));
        const cardDamageMult = weaponSkillDamageCardMult(kind, this.cardLvOf('rageExtend'))
            // 圣剑·裁决：只加圣剑伤害
            * (isUlt ? 1 + this.cardLvOf('holyJudge') * 0.6 : 1);
        return BLADE_HIT_DAMAGE * WEAPON_SKILL_DAMAGE_MULT * this.accountAttackMult()
            * attackMult * cardDamageMult * critMult;
    }

    private weaponSkillInterval(kind: 'ult' | 'rage'): number {
        return weaponSkillIntervalMs(kind, save.matrixLevels[kind]?.haste || 0,
            this.cardLvOf(kind === 'ult' ? 'holySwordCd' : 'rageExtend'));
    }

    // 普通刀光的出刀点：从人物身前沿出手方向偏移 26px。
    private skillShotOrigin(angle: number): { x: number; y: number } {
        return {
            x: this.player.x + Math.cos(angle) * 26 * K,
            y: this.player.y + 70 + Math.sin(angle) * 26 * K,
        };
    }

    // 与普通刀光完全一致的速度和射程：只吃控场范围卡，不再受皮肤属性影响。
    private skillShotFlight(speedBonus = 0): { speed: number; life: number } {
        const speedMult = 1;
        const speed = (900 + speedBonus) * K * speedMult;
        const rangeMult = 1 + this.cardLvOf('range') * 0.08;
        const life = Math.round(1000 * rangeMult / speedMult);
        return { speed, life };
    }

    // 手动点击只在本轮等待结束后补射一刀；自动循环与按钮共用同一发射入口。
    private tryManualWeaponSkill(kind: 'ult' | 'rage'): void {
        if (this.ended || this.paused) return;
        const left = Math.max(0, this.weaponSkillTimer[kind]);
        if (left > 0) {
            this.spawnFloat(`${kind === 'ult' ? '圣剑' : '战意'} ${(left / 1000).toFixed(1)}s`,
                this.player.x, this.player.y + 180, '#C9B58E', 0.9, 700);
            return;
        }
        if (this.castWeaponSkill(kind)) {
            this.weaponSkillCastInterval[kind] = Math.max(1, this.weaponSkillInterval(kind));
            this.weaponSkillTimer[kind] = this.weaponSkillCastInterval[kind];
            return;
        }
        // 就绪但前方没有可攻击目标：给一条轻提示，避免玩家以为按钮坏了
        this.spawnFloat('前方无目标', this.player.x, this.player.y + 180, '#C9B58E', 0.9, 700);
    }

    // 圣剑朝向按当前皮肤读取统一配置，只用于飞行表现。
    private ultSpriteAngle(skin = save.skins.selected): number {
        return GD.skinUltSpriteAngle(skin);
    }

    // 技能从各自 HUD 按钮的图标中心发射；HUD 与 world 同为 Battle 层的直接子节点，
    // 减去 world 当前位移即可得到刀光逻辑坐标，镜头震动时也不需要额外处理。
    private weaponSkillOrigin(kind: 'ult' | 'rage'): { x: number; y: number } | undefined {
        const btn = this.hudRefs[kind === 'ult' ? 'ultBtn' : 'rageBtn'] as Node | undefined;
        if (!btn || !btn.isValid) return undefined;
        return {
            x: btn.position.x - this.world.position.x,
            y: btn.position.y + SKILL_ICON_CY * this.skillBtnK - this.world.position.y,
        };
    }

    private castWeaponSkill(kind: 'ult' | 'rage'): boolean {
        if (this.ended || this.paused || !this.hasVisibleTarget()) return false;
        const origin = this.weaponSkillOrigin(kind);
        const angle = this.aimAngleForShot(
            { claimed: new Set<Monster | Boss>(), shotIdx: 0 }, origin,
        );
        const isUlt = kind === 'ult';
        let damage = this.weaponSkillDamage(kind);
        let pierce = 1 + this.cardLvOf('pierce');
        this.weaponSkillCastAt[kind] = this.clock;
        if (kind === 'rage') this.rageCdRefunded = 0;
        // 审判·天穹：每第 3 发圣剑化为贯穿全场的审判线，300% 伤害并留下 2 秒焦土
        this.ultCasts = isUlt ? this.ultCasts + 1 : this.ultCasts;
        const verdict = isUlt && this.cardLvOf('holyVerdict') > 0 && this.ultCasts % 3 === 0;
        if (verdict) {
            damage *= 3;
            pierce = 99;
        }
        const fired = this.fireWave(angle, damage, pierce, damage, 0, 0, { skill: kind, origin });
        if (fired) audioMgr.play(kind === 'ult' ? 'ult' : 'slash', 0.38, 70);
        if (fired && verdict && origin) this.addScorch(origin.x, GROUND_Y + 220, damage * 0.35, 2000);
        return fired;
    }

    // 战意按钮环只表示下一道技能刀光的等待进度，不再有持续强化状态。
    private drawRageButton(): void {
        const r = this.hudRefs;
        const g: Graphics = r.rageCdRing;
        if (!g) return;
        g.clear();
        const k = this.skillBtnK;
        const radius = this.skillRingR;
        g.lineWidth = Math.max(1.5, 4 * k);
        g.strokeColor = uiHex('#2A2420', 220);
        g.circle(0, 0, radius);
        g.stroke();
        const left = Math.max(0, this.weaponSkillTimer.rage);
        if (left > 0) {
            // 用施放瞬间的冷却快照作分母，拿到冷却卡后本轮环不会突然跳格
            const p = Math.max(0, Math.min(1, left / Math.max(1, this.weaponSkillCastInterval.rage)));
            g.lineWidth = Math.max(2, 5 * k);
            g.strokeColor = uiHex('#C79A3E', 240);
            this.arcPath(g, radius, Math.PI / 2, Math.PI / 2 - Math.PI * 2 * p);
            g.stroke();
        } else {
            g.lineWidth = Math.max(2, 5 * k);
            g.strokeColor = uiHex('#FFD36B', 240);
            g.circle(0, 0, radius);
            g.stroke();
        }
        const gg: Graphics = r.rageIconGlow;
        if (gg) {
            gg.clear();
            const strength = left > 0 ? 0.45 : 1;
            const steps = 5;
            for (let i = 0; i < steps; i++) {
                const rr = (10 + 34 * (1 - i / steps)) * k;
                const aa = Math.round((8 + 26 * (i / steps)) * strength);
                gg.fillColor = uiHex('#FFE066', aa);
                gg.circle(0, 0, rr);
                gg.fill();
            }
        }
        if (r.rageIconArt) r.rageIconArt.color = hex('#FFFFFF');
        if (r.rageIconOp) r.rageIconOp.opacity = 255;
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

    // 主循环安全点只自动处理遗物选择；技能三选一必须点击场内宝箱。
    private maybeShowCardChoice(): void {
        if (this.ended || this.paused || this.cardPanel) return;
        // 待点击的技能宝箱不再阻塞独立的遗物选择。
        if (this.itemPicks > 0) this.showItemChoice();
    }

    private showCardChoice(): void {
        if (this.ended || this.cardPanel) return;
        // 按当前波次带取三选一（绿/蓝/紫/红/橙 权重由设计稿 §5.3 决定）
        const picks = GD.pickCards(this.runLevel, k => this.cardLvOf(k), 3,
            0, k => this.cardMaxOf(k), this.stageWaveIndex + 1);
        if (picks.length === 0) {
            // 所有卡都满级：不弹空面板，清理对应宝箱；若还有待选遗物，继续走饰品面板。
            this.clearSkillChests();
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
        // 横向居中；Y=40 用于把底部刷新按钮与说明也计入后的整体视觉中心对齐屏幕。
        const panelX = 0;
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
        // 所有技能卡使用统一的暗金配色。
        const cardAccent = '#D9B26A';
        let locked = false;
        picks.forEach((def, i) => {
            const x = (i - 1) * step;
            const lv = this.cardLvOf(def.key);
            const maxed = lv >= this.cardMaxOf(def.key);
            const card = mkNode(ov, 'Card', x, cardY, cardW, cardH);
            const hw = cardW / 2;
            const hh = cardH / 2;
            const ch = Math.max(10, Math.min(14, cardW * 0.09));
            mkCard(card, 0, 0, cardW, cardH, {
                fill: '#1B1711', topFill: '#261F16', bottomFill: '#050403',
                stroke: cardAccent, strokeWidth: 1.5, glow: cardAccent, glowAlpha: 36,
                radius: ch, accent: cardAccent,
            }).name = 'CardBg';

            // 技能图标：优先新图 v2，缺失回退旧图；换图只改 GameData
            const artKey = GD.cardArtKey(def.key);
            const icon = this.skillArt(def.key);
            if (icon) mkSkillIcon(card, icon, artKey, 0, hh - 40, SKILL_ICON_SIZE.card);
            else mkSigil(card, 'bolt', 0, hh - 40, 26, cardAccent, 220);

            // 名称 + 等级
            const name = mkLabel(card, def.name, fontName, UI.text, 0, hh - 78, innerW, 24,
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
            gg.strokeColor = uiHex('#FFC857', 26); gg.lineWidth = 9; glowPath(-6); gg.stroke();
            gg.strokeColor = uiHex('#FFC857', 48); gg.lineWidth = 5; glowPath(-3); gg.stroke();
            gg.strokeColor = uiHex('#FFD36B', 220); gg.lineWidth = 2.5; glowPath(0.8); gg.stroke();
            gg.strokeColor = uiHex('#FFE6A8', 150); gg.lineWidth = 1.2; glowPath(2.5); gg.stroke();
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

        // 只有刷新可能出现当前面板没有的新卡时才允许消耗资源；全卡已展示/满级时直接禁用。
        const hasFreeReroll = this.runRerolls > 0;
        const canChangeChoices = GD.hasUnshownCards(this.runLevel, k => this.cardLvOf(k),
            picks.map(def => def.key), 0, k => this.cardMaxOf(k), this.stageWaveIndex + 1);
        const canReroll = canChangeChoices && (hasFreeReroll || save.totalGold >= RUN_CARD_REROLL_COST);
        const rerollText = !canChangeChoices ? '没有新卡可刷新'
            : hasFreeReroll ? `免费刷新 ×${this.runRerolls}`
                : `刷新 · ${RUN_CARD_REROLL_COST} 军资`;
        const rrBtn = mkButton(ov, rerollText, 0, -panelH / 2 - 46, () => {
            if (locked || this.ended || !canChangeChoices) return;
            if (this.runRerolls > 0) this.runRerolls--;
            else if (save.totalGold >= RUN_CARD_REROLL_COST) {
                save.totalGold -= RUN_CARD_REROLL_COST;
                this.runGoldSpent += RUN_CARD_REROLL_COST;
                persist();
            } else return;
            this.refreshHud(true);
            if (root.isValid) root.destroy();
            this.cardPanel = null;
            this.showCardChoice();
        }, { variant: 'secondary', width: 200, height: 48, fontSize: 17, enabled: canReroll });
        rrBtn.name = 'Rect';
        mkLabel(ov,
            `当前军资 ${GD.formatNum(save.totalGold)} · 局内升级仅本局生效`,
            13, UI.dim, 0, -panelH / 2 - 82, panelW - 32, 22, { wrap: false });
    }

    private openItemRelic(): void {
        this.runChestsOpened += 1;
        this.itemPicks += 1;
        audioMgr.play('upgrade', 0.36, 300);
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
        mkScrim(ov, this.W, this.H);
        this.cardPanel = ov;
        const relicSf = this.sf('mainicon/relic');
        if (relicSf) mkSprite(ov, relicSf, 0, 448, 66, 50);
        else mkSigil(ov, 'book', 0, 442, 26, UI.relic, 220);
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
            g.fillColor = uiHex(def.color, 34);
            g.circle(0, 0, 36); g.fill();
            g.strokeColor = uiHex(def.color, 110);
            g.lineWidth = 1.2; g.circle(0, 0, 35); g.stroke();
            mkSigil(gem, BATTLE_ITEM_SIGILS[key] || 'crown', 0, 0, 42, def.color, 245);
            mkLabel(card, def.name, 25, UI.text, 0, 110, innerW, 38, { bold: true });
            mkLabel(card, oldLv > 0 ? `Lv.${oldLv} → Lv.${oldLv + 1}` : '新获得 · Lv.1',
                18, def.color, 0, 69, innerW, 28, { bold: true });

            mkLabel(card, oldLv > 0 ? '当 前 效 果' : '尚 未 拥 有', 16, UI.muted,
                0, 36, innerW, 24, { align: 'left', bold: true, wrap: false });
            mkLabel(card, oldLv > 0 ? GD.runItemEffect(key, oldLv) : '—', 20, UI.text,
                0, 8, innerW, 32, { align: 'left', wrap: false });
            mkCard(card, 0, -79, innerW, 100, {
                fill: '#100E0C', stroke: UI.goldDeep, radius: 9, shadow: false,
            }).name = 'Rect';
            mkLabel(card, oldLv > 0 ? '升 级 后' : '获 得 后', 16, UI.gold,
                0, -54, innerW - 16, 24, { align: 'left', bold: true, wrap: false });
            mkLabel(card, GD.runItemEffect(key, oldLv + 1), 20, UI.gold,
                0, -91, innerW - 16, 42, { align: 'left' });
            const replaceIdx = oldLv > 0 ? -1 : this.itemOrder.length >= GD.RUN_ITEM_SLOT_MAX ? 0 : -1;
            const replaceKey = replaceIdx >= 0 ? this.itemOrder[replaceIdx] : '';
            const replaceDef = replaceKey ? GD.runItemDef(replaceKey) : null;
            const footer = oldLv > 0
                ? '升级后持续到本局结束'
                : replaceDef ? `获得后替换：${replaceDef.name}` : '将放入空饰品槽';
            mkLabel(card, footer, 16, replaceDef ? UI.danger : UI.muted,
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
        mkLabel(ov, '饰品仅在本局生效，不增加永久军资或图鉴', 16, UI.dim,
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
        // 剩余升级奖励仍以场内宝箱形式等待点击，不在选卡结束后连续自动弹窗。
        this.paused = false;
        this.maybeShowCardChoice();
    }

    // ===== 升级技能宝箱 =====
    private updateSkillChests(dtMs: number): void {
        if (this.ended || this.paused || this.cardPanel) return;
        // cardPicks 是未完成的升级次数；场上每个宝箱各占用一次，剩余次数排队生成。
        let guard = 0;
        while (this.cardPicks > this.skillChests.length
            && this.skillChests.length < SKILL_CHEST_MAX && guard++ < SKILL_CHEST_MAX) {
            this.spawnSkillChest();
        }
        for (const ch of this.skillChests) {
            ch.age += dtMs;
            ch.phase += dtMs;
            if (ch.age >= ch.turnIn) {
                ch.turnIn = ch.age + 1800 + Math.random() * 1600;
                const a = Math.random() * Math.PI * 2;
                const speed = 24 + Math.random() * 26;
                ch.vx = Math.cos(a) * speed;
                ch.vy = Math.sin(a) * speed * 0.55;
            }
            ch.x += ch.vx * dtMs / 1000;
            ch.y += ch.vy * dtMs / 1000;
            // 世界节点使用左下角原点坐标（0~W），不是以屏幕中心为原点。
            // 宝箱只在屏幕中上段游荡，避开底部成长栏/技能按钮/宠物栏与顶部战旗 HUD。
            const minX = 64, maxX = this.W - 64;
            const maxY = this.ceilingY() - 80;
            const minY = Math.min(Math.max(this.player.y + 280, this.H * 0.58), maxY);
            if (ch.x < minX || ch.x > maxX) {
                ch.x = Math.max(minX, Math.min(maxX, ch.x));
                ch.vx *= -1;
            }
            if (ch.y < minY || ch.y > maxY) {
                ch.y = Math.max(minY, Math.min(maxY, ch.y));
                ch.vy *= -1;
            }
            ch.node.setPosition(ch.x, ch.y, 0);
            ch.art.setPosition(0, Math.sin(ch.phase / 280) * 5, 0);
            ch.art.angle = Math.sin(ch.phase / 430) * 3;
            // 柔和弹出：320ms 内从 0 缩到 1，之后只保留轻微浮动。
            const t = Math.min(1, ch.age / 320);
            const c1 = 1.70158;
            const c3 = c1 + 1;
            const enter = Math.max(0.01, 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2));
            ch.art.setScale(enter, enter, 1);
            ch.haloOp.opacity = Math.round(80 + Math.sin(ch.phase / 240) * 35);
        }
    }

    private spawnSkillChest(): void {
        const index = this.skillChests.length;
        const maxY = this.ceilingY() - 80;
        const minY = Math.min(Math.max(this.player.y + 280, this.H * 0.58), maxY);
        const x = Math.max(64, Math.min(this.W - 64,
            this.player.x + (index - 1) * 104));
        const y = Math.min(maxY, Math.max(minY, this.H * 0.68 + index * 26));
        // 96×96 的透明热区比箱体略大，手机上更容易点中。
        const root = mkNode(this.skillChestLayer, 'SkillChest', x, y, 96, 96);
        const halo = mkNode(root, 'Halo', 0, 0, 86, 86);
        const hg = halo.addComponent(Graphics);
        hg.fillColor = uiHex('#FFC857', 28);
        hg.circle(0, 0, 38);
        hg.fill();
        hg.lineWidth = 2;
        hg.strokeColor = uiHex('#FFE1C5', 120);
        hg.circle(0, 0, 34);
        hg.stroke();
        const haloOp = setOpacity(halo, 120);
        const art = mkNode(root, 'ChestArt', 0, 0, 88, 76);
        const chestSf = this.sf('mainicon/chest');
        if (chestSf) {
            // 直接使用写实木纹金属宝箱；按贴图有效区域等比缩放，避免箱体变形。
            const chestW = 86;
            const chestH = chestSf.rect.width > 0
                ? chestW * chestSf.rect.height / chestSf.rect.width
                : 65;
            mkSprite(art, chestSf, 0, 4, chestW, chestH);
        } else {
            // 资源尚未加载完成时保留几何兜底，不影响点击与选卡流程。
            mkCard(art, 0, -4, 60, 48, {
                fill: '#A96F1D', topFill: '#F4CF63', bottomFill: '#6E430F',
                stroke: '#FFE8A3', strokeWidth: 1.8, radius: 6,
                glow: '#FFD35E', glowAlpha: 58, shadow: false,
            });
            mkRect(art, '#E0AD35', 0, 12, 60, 17, 255, 4, '#FFF0AE', 1.2);
            mkRect(art, '#FFE27A', 0, 1, 10, 15, 255, 2, '#FFF6CF', 1);
            mkSigil(art, 'crown', 0, -10, 25, '#FFEBB0', 255);
        }
        mkLabel(art, '点击开启', 12, '#FFE7AE', 0, -43, 78, 20, { bold: true, wrap: false });
        const ch: SkillChest = {
            node: root, art, haloOp, x, y,
            vx: (Math.random() - 0.5) * 42, vy: 12,
            age: 0, turnIn: 1200 + Math.random() * 900, phase: Math.random() * 1000,
        };
        this.skillChests.push(ch);
        tap(root, () => {
            if (this.ended || this.paused || this.cardPanel) return;
            const idx = this.skillChests.indexOf(ch);
            if (idx < 0) return;
            this.skillChests.splice(idx, 1);
            if (root.isValid) root.destroy();
            this.paused = true;
            this.showCardChoice();
        });
        this.spawnFloat('升级宝箱', x, y + 62, '#FFD879', 0.9, 900);
    }

    private clearSkillChests(): void {
        for (const ch of this.skillChests) if (ch.node.isValid) ch.node.destroy();
        this.skillChests = [];
    }

    // ===== 拾取 =====
    // BOSS 遗物匣使用独立的紫色写实宝箱；资源缺失时保留几何兜底。
    private makeChest(x: number, y: number, tier: BossTier): Node {
        const size = 60;
        const n = mkNode(this.pickupLayer, 'ItemRelic', x, y, size, size);
        const relicSf = this.sf('mainicon/relic');
        if (relicSf) {
            const w = 62;
            const h = relicSf.rect.width > 0 ? w * relicSf.rect.height / relicSf.rect.width : 47;
            mkSprite(n, relicSf, 0, 0, w, h);
            return n;
        }
        const body = '#2B2140';
        const lid = '#59417D';
        const edge = '#C9A6FF';
        mkCard(n, 0, -4, size - 2, size * 0.77, {
            fill: body, topFill: lid, stroke: edge, strokeWidth: 1.6,
            glow: edge, glowAlpha: 36, radius: 5,
        }).name = 'Rect';
        mkRect(n, lid, 0, size * 0.27, size - 2, size * 0.27, 255, 4, edge, 1);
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
        g.fillColor = uiHex(METAL.well, 245);
        g.rect(x0 - 4, bot - 4, x1 - x0 + 8, top - bot + 10); g.fill();

        // 竖栏（粗铁条 + 金边），与左右边框同一套暗金黑铁
        for (let x = x0 + 18; x < x1 - 10; x += 36) {
            g.fillColor = uiHex('#3E3322');
            g.rect(x - 3, bot, 6, top - bot); g.fill();
            g.strokeColor = uiHex(CHAIN.dark, 220);
            g.lineWidth = 1;
            g.moveTo(x - 2, bot + 3); g.lineTo(x - 2, top - 3);
            g.stroke();
        }

        // 横梁：暗铁底 + 双金边 + 内高光，两端收口
        const rail = (y: number, h: number) => {
            g.fillColor = uiHex('#2B2418'); g.rect(x0, y, x1 - x0, h); g.fill();
            g.strokeColor = uiHex(CHAIN.dark, 255); g.lineWidth = 2;
            g.rect(x0, y, x1 - x0, h); g.stroke();
            g.strokeColor = uiHex(CHAIN.hi, 150); g.lineWidth = 1;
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
            g.strokeColor = uiHex(CHAIN.hole, 180); g.lineWidth = 2;
            g.ellipse(cx + 0.55, cy - 1.15, rx + 0.1, ry + 0.1); g.stroke();
            // 2) 环身：与圣剑按钮锁链同源的金属金，靠孔口暗边与高光保留层次
            g.strokeColor = uiHex(CHAIN.gold, 255); g.lineWidth = 1.5;
            g.ellipse(cx, cy, rx, ry); g.stroke();
            g.strokeColor = uiHex(CHAIN.dark, 200); g.lineWidth = 0.5;
            g.ellipse(cx, cy - 0.6, Math.max(0.5, rx - 0.35), Math.max(0.4, ry - 0.35)); g.stroke();
            // 3) 孔口：不填底色，让后一环的环身穿过来才看得见；只压一道内壁暗边做出孔深
            g.strokeColor = uiHex(CHAIN.hole, 220); g.lineWidth = 0.55;
            g.ellipse(cx, cy + 0.45, Math.max(0.5, rx - 0.9), Math.max(0.4, ry - 0.9)); g.stroke();
            // 4) 高光：左上主光为主，右下只留一点金属反光
            g.strokeColor = uiHex(CHAIN.hi, flat ? 245 : 175); g.lineWidth = 0.8;
            g.moveTo(cx - rx * 0.74, cy + ry * 0.36);
            g.lineTo(cx - rx * 0.05, cy + ry * 1.0);
            g.stroke();
            g.strokeColor = uiHex(CHAIN.hi, 70); g.lineWidth = 0.45;
            g.moveTo(cx + rx * 0.48, cy - ry * 0.9);
            g.lineTo(cx + rx * 0.84, cy - ry * 0.34);
            g.stroke();
        }

        // 端柱：从底框竖直立起，金箍 + 菱形柱头 + 铆钉（与左右边框的菱形件呼应）
        for (const px of [x0, x1]) {
            g.fillColor = uiHex('#1A150F');
            g.rect(px - 9, 22, 18, top + 22 - 22); g.fill();
            g.strokeColor = uiHex(CHAIN.dark, 235); g.lineWidth = 1.5;
            g.rect(px - 9, 22, 18, top + 22 - 22); g.stroke();
            g.fillColor = uiHex(CHAIN.dark);
            g.rect(px - 10, top + 5, 20, 4); g.fill();
            g.fillColor = uiHex(CHAIN.gold, 245);
            g.moveTo(px, top + 11); g.lineTo(px + 7, top + 20); g.lineTo(px, top + 29); g.lineTo(px - 7, top + 20); g.close();
            g.fill();
            g.strokeColor = uiHex(CHAIN.hi, 200); g.lineWidth = 0.9; g.stroke();
            g.fillColor = uiHex(CHAIN.hi, 200);
            for (let y = 40; y < top; y += 28) {
                g.circle(px, y, 2); g.fill();
            }
        }

        // 梁上铆钉：与面板角码统一为 r2 圆钉
        g.fillColor = uiHex(CHAIN.hi, 200);
        for (let x = x0 + 26; x < x1 - 14; x += 76) {
            g.circle(x, bot + 5, 2); g.fill();
            g.circle(x, top + 4, 2); g.fill();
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
        // 沿用原顶部 HUD 遮挡高度作为战斗区上界；移除战旗底板不改战斗判定。
        return this.H - HUD_BANNER_BLOCK_H - BATTLE_TOP_GAP;
    }

    // 可攻击标准线；怪物出生与移动上界仍使用 ceilingY，保留线上方的入场空间。
    private entryCeilingY(): number {
        return this.ceilingY() - MONSTER_ENTRY_DROP;
    }

    private bossBarCapY(): number {
        // BOSS 副本顶部还有 54px 高的狂暴面板；血条连同名称整体下移，避免互相遮挡。
        return this.ceilingY() - (this.isBossDungeon() ? 108 : 40);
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
            // 断闸停顿：机关命中后 1 秒内不移动、不攻击
            const stunned = this.clock < m.stunUntil;
            const moveScale = this.mobMoveScale(m) * (stunned ? 0 : 1);
            // 脚底贴图有少量下探，栅栏线按各档图高补偿，避免贴图插进锁链
            const stopY = this.fenceStopY(m.footDrop);
            // 射手停在栅栏后方的固定距离，不参与贴身接触
            const holdY = m.behavior === 'shooter' ? stopY + SHOOTER_STANDOFF * K : stopY;
            let speedMul = 1;
            const oldY = m.y;
            // 冲撞兵：接近→预备（停步压扁）→冲刺→撞栅栏回气→恢复行走；入场中不启动
            if (!entering && m.behavior === 'charger' && !stunned) {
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
            if (!entering && !stunned && m.behavior === 'shooter' && m.y <= holdY + 2) {
                if (m.fireAt <= 0) m.fireAt = this.clock + 600;
                else if (this.clock >= m.fireAt) {
                    this.fireProjectile(m);
                    m.fireAt = this.clock + SHOOTER_INTERVAL_MS;
                }
            }

            const atFence = !entering && !stunned && m.behavior !== 'shooter' && m.y <= stopY + 2;
            const atk = atFence ? ((this.clock % 320) / 320) : 0;
            this.updateMonsterFrame(m, moving, moved, atk);

            // 啃咬：贴线后按关卡间隔攻击；咬前 BITE_WINDUP_MS 挤压前摇
            if (atFence) {
                const biteInterval = this.biteIntervalMs();
                if (m.biteAt <= 0) m.biteAt = this.clock + biteInterval;
                const windupStart = m.biteAt - BITE_WINDUP_MS;
                const winding = this.clock >= windupStart && this.clock < m.biteAt;
                if (winding) {
                    const p = Math.min(1, (this.clock - windupStart) / BITE_WINDUP_MS);
                    m.node.setScale(1 + 0.12 * p, 1 - 0.14 * p, 1);
                } else {
                    m.node.setScale(1, 1, 1);
                }
                if (this.clock >= m.biteAt) {
                    m.biteAt = this.clock + biteInterval;
                    m.node.setScale(1, 1, 1);
                    if (this.clock >= this.contactInvulnUntil) {
                        // 贴身攻击按档位几何放大，普通怪保持原基础曲线；伤害用独立的 ×1.09/档
                        const baseAtk = 5 + Math.min(10, Math.floor(this.difficulty / 4));
                        const mobAtk = Math.round(baseAtk * (MOB_TIER_ATK[m.tier] || 1) * this.atkScale());
                        if (this.hurtPlayer(mobAtk, mobAtk, m)) return;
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
            if (this.isBossDungeon() && b === this.dungeonBoss) {
                if (this.updateDungeonBoss(b, entering, dtMs)) return;
                continue;
            }
            const moveScale = this.mobMoveScale(b) * (this.clock < (b.stunUntil || 0) ? 0 : 1);
            // 首领头像包围盒下探约 0.238 倍图宽，抬起同样高度后才不压进锁链
            const stopY = this.fenceStopY(b.footDrop);
            const oldY = b.y;
            if (b.y > stopY + 1 && this.clock >= this.bossStaggerUntil && this.clock >= (b.stunUntil || 0)) {
                const step = b.speed * 0.85 * moveScale * this.dungeonBossMoveMult(b) * (dtMs / 16.67) * K;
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
            b.bar.setPosition(b.x, Math.min(b.y + this.bossBarOffset(b.size, b.artHeight, b.staticArt), this.bossBarCapY()), 0);
            this.updateBossFrame(b, b.y > stopY + 1);
            // 首领同样进入啃咬节奏：贴线后 1200ms 一次，咬前 250ms 挤压前摇
            const atFence = !entering && b.y <= stopY + 2 && this.clock >= this.bossStaggerUntil
                && this.clock >= (b.stunUntil || 0);
            const biteInterval = this.dungeonBossBiteInterval(b);
            let biteScaleX = 1;
            let biteScaleY = 1;
            if (atFence) {
                if (b.biteAt <= 0) b.biteAt = this.clock + biteInterval;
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
                b.biteAt = this.clock + biteInterval;
                if (this.clock >= this.contactInvulnUntil) {
                    const baseAtk = 10 + Math.min(15, Math.floor(this.difficulty / 2));
                    const bossAtk = Math.round(baseAtk * this.atkScale());
                    if (this.hurtPlayer(bossAtk, bossAtk, b)) return;
                }
            }
        }
        this.drawChillGround();
    }

    // BOSS 副本专属移动：静止期不下降；狂暴后追踪人物，贴身后进入无敌处决。
    // 返回 true 表示战斗已结束，调用方应立即停止后续敌人更新。
    private updateDungeonBoss(b: Boss, entering: boolean, dtMs: number): boolean {
        if (this.dungeonExecution === b) {
            this.huntStompUntil = 0;
            this.clearDungeonDanger();
            b.dungeonExecution = true;
            b.x += (this.player.x - b.x) * 0.08;
            b.y += (this.player.y + 30 - b.y) * 0.12;
            b.node.setPosition(b.x, b.y, 0);
            b.bar.setPosition(b.x, Math.min(b.y + this.bossBarOffset(b.size, b.artHeight, b.staticArt),
                this.bossBarCapY()), 0);
            this.updateBossFrame(b, false);
            b.sprite.node.setScale(b.x < this.player.x ? 1 : -1, 1, 1);
            if (this.clock >= this.dungeonExecutionNextHitAt) {
                // BOSS 副本急速：负伤狂暴 / 卵囊吞噬 / 符印超时都会加快处决节奏
                this.dungeonExecutionNextHitAt = this.clock + Math.round(620 / this.dungeonBossHasteMult());
                this.shake = Math.max(this.shake, 2.8);
                this.spawnShock(this.player.x, this.player.y + 30, 210, '#FF3B2F', 420);
                this.spawnBossClaw(this.player.x, this.player.y + 88, -Math.PI / 2, 0.9, true);
                audioMgr.play('slash', 0.72, 180);
                audioMgr.play('hit', 0.62, 180);
                if (this.hurtPlayer(1, 1, b, true)) return true;
            }
            return false;
        }
        const oldY = b.y;
        // 硬直期间暂停逼近，让弩炮打断有明确反馈
        const canMove = !entering && this.dungeonEnraged && this.clock >= this.bossStaggerUntil
            && this.clock >= (b.stunUntil || 0);
        if (canMove) {
            const dx = this.player.x - b.x;
            const dy = this.player.y + 36 * K - b.y;
            const dist = Math.sqrt(dx * dx + dy * dy);
            const step = b.speed * 0.95 * this.dungeonBossHasteMult() * (this.clock < b.slowUntil ? SLOW_RATIO : 1)
                * (this.clock < b.ultSlowUntil ? 1 - Math.max(0, Math.min(0.6, b.ultSlowRatio)) : 1)
                * (dtMs / 16.67) * K;
            if (dist > 1) {
                b.x += dx / dist * Math.min(Math.abs(dx), step * 0.8);
                b.y += dy / dist * Math.min(Math.abs(dy), step);
            }
            b.walkPhase += Math.abs(oldY - b.y) / Math.max(70, b.artHeight * 0.3) % 1;
        }
        b.x = this.clampToLane(b.x, b.size);
        b.y = Math.max(this.player.y + 18, Math.min(this.ceilingY(), b.y));
        b.node.setPosition(b.x, b.y, 0);
        b.bar.setPosition(b.x, Math.min(b.y + this.bossBarOffset(b.size, b.artHeight, b.staticArt),
            this.bossBarCapY()), 0);
        this.updateBossFrame(b, canMove && Math.abs(b.y - oldY) > 0.1);
        b.sprite.node.setScale(b.x < this.player.x ? 1 : -1, 1, 1);

        if (canMove && !entering && this.clock >= this.dungeonNextWalkFxAt) {
            this.dungeonNextWalkFxAt = this.clock + 2400;
            const attackX = this.player.x + (Math.random() - 0.5) * 90;
            this.spawnBossClaw(attackX, this.player.y + 105, -Math.PI / 2, 0.78, false);
            this.spawnShock(attackX, this.player.y + 45, 155, '#D84B38', 480);
            audioMgr.play('slash', 0.46, 240);
            this.shake = Math.max(this.shake, 1.15);
        }
        if (canMove && !entering) {
            const touchDist = Math.max(74 * K, b.size * 0.27);
            if (Math.abs(b.x - this.player.x) < touchDist
                && b.y <= this.player.y + 78 * K) {
                this.dungeonExecution = b;
                b.dungeonExecution = true;
                this.dungeonExecutionNextHitAt = this.clock + 260;
                this.contactInvulnUntil = 0;
                this.spawnFloat('BOSS 已近身 · 处决开始', this.player.x, this.player.y + 170,
                    '#FF4B3E', 2.2, 1800);
                this.spawnShock(this.player.x, this.player.y + 30, 300, '#FF2A1A', 800);
                this.shake = Math.max(this.shake, 3);
            }
        }
        return false;
    }

    // 底线被突破：统一扣血与死亡判定；execution 为副本 BOSS 近身处决，
    // 绕过普通接触伤害的减伤与 35% 生命上限，但仍走免死符/复活流程。
    private hurtPlayer(dmg: number, atk: number = dmg,
        attacker: Monster | Boss | null = null, execution = false): boolean {
        // 开局护盾期间完全免伤；处决发生在 5 分钟后，不受开局护盾影响。
        if (!execution && this.clock < this.shieldUntil) return false;
        const maxHp = this.playerMaxHP();
        let real = execution
            ? Math.max(1, Math.round(maxHp * 0.22 * (this.nestFury ? 1.2 : 1)))
            : Math.max(1, Math.round(dmg));
        if (!execution) {
            // 单次接触伤害上限 = 该怪物自身攻击 × 1.5，不改怪物攻击数值
            const hitCap = Math.max(1, Math.floor(atk * CONTACT_CAP_MULT));
            if (real > hitCap) real = hitCap;
            // 再叠一层硬上限：不超过玩家最大生命的 12%，生命成长才能真实延长生存时间
            const hpCap = Math.max(1, Math.floor(this.playerMaxHP() * CONTACT_HP_CAP_RATIO));
            if (real > hpCap) real = hpCap;
        }
        // 首次跌破最大生命 30% 时提示一次；之后回血再跌破也不重复
        // 普通接触伤害的一部分由存活宠物承担；副本处决不分摊，避免破坏BOSS规则。
        if (!execution) {
            const absorbed = this.petCombat.absorbPlayerDamage(real);
            real = Math.max(0, real - absorbed);
            if (real <= 0) {
                this.contactInvulnUntil = this.clock + 500;
                this.refreshHud();
                return false;
            }
        }
        const wasAbove = this.playerHP > maxHp * 0.3;
        this.playerHP -= real;
        // 锈钉·反伤：承伤后按比例反弹给攻击者（弹幕打玩家不算攻击者，跳过）
        if (!execution && this.petBuff.reflectRate > 0 && attacker) {
            const reflectDmg = Math.max(1, Math.round(real * this.petBuff.reflectRate));
            const a = attacker as any;
            if (a && a.hp !== undefined && a.hp > 0) {
                a.hp -= reflectDmg;
                a.hitUntil = this.clock + 200;
                this.spawnFloat(`反伤 ${reflectDmg}`, a.x, a.y + 60, '#FFB070', 1.2, 600);
                // 反伤击杀：经验/战功/击杀计数走正常结算链路（让 update 循环自然处理 hp<=0）
            }
        }
        if (!this.hpWarnShown && wasAbove && this.playerHP > 0 && this.playerHP <= maxHp * 0.3) {
            this.hpWarnShown = true;
            this.showHpWarn();
        }
        this.contactInvulnUntil = this.clock + 500;
        this.shake = Math.max(this.shake, 0.6);
        this.hitGlow = Math.max(this.hitGlow, 1);
        this.spawnFloat(`-${GD.formatNum(real)}`, this.player.x, this.player.y + 100, STATE.danger, 1.2, 520);
        if (this.playerHP <= 0) {
            // 免死符：优先消耗一次复活，回半血并给 2 秒无敌
            if (this.reviveLeft > 0) {
                this.reviveLeft--;
                this.runReviveUsed += 1;
                this.playerHP = Math.max(1, Math.round(maxHp * 0.5));
                this.contactInvulnUntil = this.clock + 2000;
                if (execution) this.dungeonExecutionNextHitAt = this.clock + 2000;
                this.spawnFloat('复活', this.player.x, this.player.y + 120, '#FFD36B', 1.8, 1200);
                this.spawnShock(this.player.x, this.player.y, 280, '#FFD36B', 700);
                this.refreshHud();
                return false;
            }
            // 免死符用尽后，给一次看广告复活的机会（每局一次，关卡与副本同规则）
            if (!this.reviveAdUsed) {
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
        mkScrim(ov, this.W, this.H, { edgeAlpha: 160 });
        this.revivePrompt = ov;
        const panel = mkCard(ov, 0, 0, 566, 380, {
            fill: UI.card, topFill: '#2A1714', stroke: '#6B5738',
            glow: UI.redBright, glowAlpha: 42, radius: 14,
        });
        panel.name = 'Rect';
        mkSigil(panel, 'skull', -150, 132, 30, UI.danger, 220);
        mkLabel(panel, '阵 亡', 36, UI.danger, 0, 132, 520, 48, { bold: true });
        mkLabel(panel, '看广告可原地复活一次', 21, UI.text, 0, 82, 520, 32);
        mkLabel(panel, '回复 50% 生命 · 3 秒无敌 · 清空身边怪物', 16, UI.muted, 0, 44, 530, 28);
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
        mkScrim(ov, this.W, this.H, { edgeAlpha: 160 });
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
            // 与普通死亡一致回对象池，避免 BOSS 入场清场时丢掉可复用节点
            this.releaseMobNode(m.node, m.sprite);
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

    private updateMonsterFrame(m: Monster, moving = false, moved = 0, atkProg = 0): void {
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
        // 图集只有朝下行走 3 帧（0→1→2→1 循环），没有待机/攻击/受击段。
        // 步态相位由「实际位移」驱动，而不是固定时钟：走得快步频自然快，
        // 减速/眩晕时自动变慢，贴线停住后不再原地踏步，消除滑步与抽搐感。
        const seq = [0, 1, 2, 1];
        // 一个完整步态循环跨越的地面距离，随贴图尺寸缩放；与暗黑立绘分支同量级。
        const stride = Math.max(28, Math.min(90, m.artSize * 0.40));
        if (moving && moved > 0.01) m.walkPhase = (m.walkPhase + moved / stride) % 1;
        let idx = seq[Math.floor(m.walkPhase * 4) % 4];
        // 贴线啃咬时定格在落地帧，动感交给已有的前摇挤压，避免步伐与攻击动作打架。
        if (atkProg > 0) idx = 0;
        if (idx !== m.frameIdx) {
            m.frameIdx = idx;
            const f = m.frames[idx] || this.gruntFrames[8 + idx];
            if (f) m.sprite.spriteFrame = f;
        }
        // 脚底基线按当前档位格高统一（footY/cell=0.96875），换帧不上下跳也不陷地；
        // 行走时叠加轻微重心摆动，静止时归零，不改变脚底落点。
        const sway = moving ? Math.sin(m.walkPhase * Math.PI * 2) * 2.2 : 0;
        // 受击没有独立帧：用贴图节点短促抖动作反馈。刻意不改 scale——
        // 冲撞兵的压扁/拉伸写在 sprite.node，啃咬前摇写在 node，写 scale 会互相覆盖。
        const hitLeft = Math.max(0, m.hitUntil - this.clock);
        const shake = hitLeft > 0 ? Math.sin(this.clock * 0.30) * 3 * (hitLeft / 240) : 0;
        m.sprite.node.setPosition(sway + shake, m.artSize * MOB_FOOT_ANCHOR, 0);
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
        // 原版精英/首领：正面待机 5 帧（#0-4）；复用 mob_* 时播放 0→1→2→1 行走循环。
        const seq = b.tempArt ? [0, 1, 2, 1] : [0, 1, 2, 3, 4];
        const frameMs = b.tempArt ? 130 : 160;
        const idx = seq[Math.floor(this.clock / frameMs + b.bob) % seq.length];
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
    private endStage(won: boolean,
        reason: 'clear' | 'boss' | 'death' | 'timeout' | 'quit' | 'execution',
        skipResult = false): void {
        const cfg = this.stageConfig;
        if (!cfg || this.ended) return;
        this.closeRevivePrompt();
        this.ended = true;
        this.paused = false;
        this.huntStompUntil = 0;
        this.clearDungeonMechanics();
        if (this.pauseOverlay && this.pauseOverlay.isValid) this.pauseOverlay.destroy();
        this.pauseOverlay = null;
        if (this.growthPanel && this.growthPanel.isValid) this.growthPanel.destroy();
        this.growthPanel = null;
        if (this.cardPanel && this.cardPanel.isValid) this.cardPanel.destroy();
        this.cardPanel = null;
        const def = cfg.def;
        // 立即保存已产出的军资；不足 1 的零头不跨场保留。
        this.runGoldFraction = 0;
        persist();
        this.onEnd({
            kills: Math.floor(this.runRawKills),
            diff: def.difficulty,
            timeSec: this.stageElapsed,
            gold: 0,
            goldSpent: this.runGoldSpent,
            eliteKills: this.runEliteKills,
            detail: `第 ${Math.min(this.stageWaveIndex + 1, def.waves.length)} / ${def.waves.length} 波`,
            alreadySettled: true,
            chestsOpened: this.runChestsOpened,
            reviveUsed: this.runReviveUsed,
            adReviveBossKill: this.runAdReviveBossKill,
            lowHpBossKill: this.runLowHpBossKill,
            cards: { ...this.cardLv },
            skipResult,
            stage: {
                id: def.id,
                attemptId: cfg.attemptId,
                won,
                reason,
                wave: Math.min(this.stageWaveIndex + 1, def.waves.length),
                totalWaves: def.waves.length,
                dungeon: cfg.dungeon === true,
            },
        });
    }

    private endGame(): void {
        this.endStage(false, this.dungeonExecution ? 'execution' : 'death');
    }

    // ===== HUD：焦土战旗 =====
    private buildHud(): void {
        const W = this.W, H = this.H;
        // 信息条上沿直接贴齐屏幕顶部，不再额外让出胶囊安全区与 30px 空隙。
        const top = H / 2 + HUD_TOP_LIFT;
        const bottom = -H / 2;
        const r = this.hudRefs;

        // 不再绘制整块顶部黑色战旗，只保留三块主信息板，让战场背景延伸到屏幕顶部。

        // 单行信息板：上沿位置不变，高度按一行文字收紧。
        const hudH = 64;
        const hudCy = top - 62;
        this.hudPlate(-208, hudCy, 244, hudH, 'left', 'left', 30, 0);
        this.hudPlate(0, hudCy, 170, hudH, 'mid', 'none');
        this.hudPlate(208, hudCy, 244, hudH, 'right', 'right', 30, 0);
        this.hudSeams(hudCy, hudH, 85);

        // 左右两侧均为“数字 + 状态/名称”的单行；中间关卡名垂直居中。
        r.kills = mkLabel(this.hud, '0 击杀', 22, '#FFFFFF', -208, hudCy, 216, 36,
            { align: 'center', bold: true, wrap: false });
        r.kills.overflow = Label.Overflow.SHRINK;
        const stageTitle = this.stageTitle();
        r.diff = mkLabel(this.hud, stageTitle, 22, '#FFFFFF', 0, hudCy, 154, 36,
            { align: 'center', bold: true, wrap: false });
        r.coinText = mkLabel(this.hud, '0 军资', 22, '#FFFFFF', 208, hudCy, 220, 36,
            { align: 'center', bold: true, wrap: false });
        r.coinText.overflow = Label.Overflow.SHRINK;
        r.diff.overflow = Label.Overflow.SHRINK;
        r.diff.enableWrapText = false;
        // 摘要底板仅在有内容时显示，避免长期遮挡战场。
        r.summaryBg = mkCard(this.hud, 0, top - 145, 640, 58, {
            fill: UI.bg, stroke: '#3A3025', radius: 10, shadow: false,
        });
        r.summaryBg.name = 'Rect';
        r.summaryBg.active = false;
        // 遗物摘要居中显示，避免长文本伸入两侧装饰。
        r.itemText = mkLabel(this.hud, '', 16, UI.relic, 0, top - 145, 620, 26,
            { align: 'center', bold: true, wrap: false });
        r.itemText.overflow = Label.Overflow.SHRINK;
        r.itemText.node.active = false;

        // BOSS 副本专属 BOSS 血条：屏幕顶部独立框体，替代头顶小血条
        r.bossPanel = mkNode(this.hud, 'DungeonBossBar', 0, top - 170, 640, 96);
        mkCard(r.bossPanel, 0, 0, 640, 96, {
            fill: '#120D0C', topFill: '#251512', bottomFill: '#080706',
            stroke: '#8D3F32', strokeWidth: 1.5, radius: 10, shadow: false,
        });
        mkSigil(r.bossPanel, 'skull', -296, 28, 22, '#E0A36B', 235);
        r.bossName = mkLabel(r.bossPanel, '', 24, '#FFE7BE', -272, 28, 360, 32,
            { align: 'left', bold: true, wrap: false });
        r.bossName.overflow = Label.Overflow.SHRINK;
        r.bossPhase = mkLabel(r.bossPanel, '', 18, '#F0C674', 292, 28, 200, 26,
            { align: 'right', bold: true, wrap: false });
        r.bossPhase.overflow = Label.Overflow.SHRINK;
        r.bossBarBg = mkNode(r.bossPanel, 'BossBarBg', 0, -2, 588, 26);
        const bossBgG = r.bossBarBg.addComponent(Graphics);
        bossBgG.fillColor = uiHex('#080606', 255);
        bossBgG.roundRect(-294, -13, 588, 26, 13); bossBgG.fill();
        bossBgG.strokeColor = uiHex('#7E352B', 230);
        bossBgG.lineWidth = 2;
        bossBgG.roundRect(-294, -13, 588, 26, 13); bossBgG.stroke();
        r.bossBarFill = mkNode(r.bossPanel, 'BossBarFill', 0, -2, 588, 26).addComponent(Graphics);
        r.bossHpText = mkLabel(r.bossPanel, '', 16, UI.muted, 0, -34, 420, 22,
            { align: 'left', wrap: false });
        r.bossHpText.overflow = Label.Overflow.SHRINK;
        r.bossPctText = mkLabel(r.bossPanel, '100%', 21, '#F2C14E', 292, -34, 100, 26,
            { align: 'right', bold: true, wrap: false });
        r.bossPanel.active = false;

        // BOSS 副本专属狂暴倒计时：排在专属血条下方，独立于遗物摘要，避免长文案和遗物信息互相挤压。
        const enrageY = top - 252;
        r.enragePanel = mkNode(this.hud, 'DungeonEnrageTimer', 0, enrageY, 540, 54);
        mkCard(r.enragePanel, 0, 0, 540, 54, {
            fill: '#100C0B', topFill: '#2B1713', bottomFill: '#090807',
            stroke: '#8A5B3D', strokeWidth: 1.5, radius: 8, shadow: false,
        });
        mkSigil(r.enragePanel, 'skull', -236, 10, 21, '#E0A36B', 230);
        r.enrageTitle = mkLabel(r.enragePanel, '狂暴倒计时', 16, '#E7C393',
            -201, 10, 190, 25, { align: 'left', bold: true, wrap: false });
        r.enrageTime = mkLabel(r.enragePanel, '05:00', 22, '#FFE0A0',
            157, 10, 132, 31, { align: 'right', bold: true, wrap: false });
        r.enrageBar = mkNode(r.enragePanel, 'EnrageBar', 0, -16, 474, 7);
        r.enrageBarG = r.enrageBar.addComponent(Graphics);
        r.enragePanel.active = false;

        // 暂停与倍速使用小型半透明底板，整体下移并靠近特训栏；外层保留 76px 点击热区。
        const trainingLift = this.trainingLayout().lift;
        const controlX = W / 2 - 62;
        const pause = mkNode(this.hud, 'Pause', controlX, bottom + trainingLift + 48, 76, 76);
        mkRect(pause, '#0B0908', 0, 0, 44, 44, 142, 10, '#B08A55', 1);
        mkRect(pause, UI.gold, -6, 0, 5, 22, 235);
        mkRect(pause, UI.gold, 6, 0, 5, 22, 235);
        tap(pause, () => this.togglePause());
        r.pauseBtn = pause;

        // 倍速：右下角切换 ×1～×8；只加快怪物，不加快玩家技能与战斗计时
        const spawnBtn = mkNode(this.hud, 'Speed', controlX, bottom + trainingLift + 132, 76, 76);
        mkRect(spawnBtn, '#0B0908', 0, 0, 44, 44, 142, 10, '#B08A55', 1);
        // 只显示当前倍速，字号放大居中填满按钮
        r.spawnRateVal = mkLabel(spawnBtn, SPEED_LABELS[this.speedIdx], 24, UI.gold,
            0, 0, 50, 38, { bold: true, wrap: false });
        r.spawnRateVal.overflow = Label.Overflow.SHRINK;
        tap(spawnBtn, () => {
            this.speedIdx = (this.speedIdx + 1) % SPEED_TIERS.length;
            if (r.spawnRateVal) r.spawnRateVal.string = SPEED_LABELS[this.speedIdx];
        });
        r.speedBtn = spawnBtn;

        // 等级/经验文字：只显示纯数字，不额外画经验条（在底部狂暴数值后）

        // 人物圆环：左右两半共同组成血量环，按当前生命比例填充
        const ringR = HERO_RING_R;
        const ringOuter = ringR + Math.round(15 * HERO_RATIO);
        const ringCy = bottom + GROUND_Y + BATTLE_BOTTOM_LIFT + HERO_RING_CY + this.battleStageLift();
        const ringNode = mkNode(this.hud, 'HpRing', 0, ringCy, ringR * 2 + 60, ringR * 2 + 60);
        // 外金圈
        const ringBack = ringNode.addComponent(Graphics);
        ringBack.lineWidth = 2;
        ringBack.strokeColor = uiHex('#FFC857', 46);
        ringBack.circle(0, 0, ringOuter);
        ringBack.stroke();
        // 暗底圆环轨道（左右各半，便于看出生命填充进度）
        const trackG = mkNode(ringNode, 'Track', 0, 0, ringR * 2, ringR * 2).addComponent(Graphics);
        trackG.lineWidth = Math.round(14 * HERO_RATIO);
        trackG.strokeColor = uiHex(CHAIN.dark, 200);
        this.arcPath(trackG, ringR, Math.PI / 2, Math.PI * 1.5); // 左半
        this.arcPath(trackG, ringR, Math.PI / 2, -Math.PI / 2);  // 右半
        trackG.stroke();
        const hpFillNode = mkNode(ringNode, 'HpFill', 0, 0, ringR * 2, ringR * 2);
        r.hpRing = hpFillNode.addComponent(Graphics);
        const hpRightFillNode = mkNode(ringNode, 'HpRightFill', 0, 0, ringR * 2, ringR * 2);
        r.hpRingRight = hpRightFillNode.addComponent(Graphics);
        r.ringNode = ringNode;
        r.ringOp = setOpacity(ringNode, 255);

        // 底部不显示血量数字；生命状态由中央完整圆环表达。

        // 大招 / 狂暴按钮：同尺寸，以人物中线左右对称；底边与人物中线（头像圆心）平齐
        this.skillUiScale = Math.min(1, Math.max(0.72, W / 720));
        const btnSize = Math.round(88 * this.skillUiScale);
        // 冷却环紧贴当前图标外缘；状态文字位置随半径同步收近。
        this.skillBtnK = btnSize / 88;
        this.skillRingR = (SKILL_ICON_D / 2 + SKILL_RING_PAD) * this.skillBtnK;
        const hitSize = btnSize + 16;
        // 圣剑与战意整体向中央人物收拢；窄屏仍受左右边界限制。
        const btnGapX = Math.min(Math.round(138 * this.skillUiScale),
            Math.floor(W / 2 - hitSize / 2 - 12));
        // 技能与人物共用下移后的站位，保持左右对称并贴近底部属性面板；整体再下移少许。
        const btnCenterY = bottom + GROUND_Y + HERO_RING_CY + btnSize / 2 + this.battleStageLift()
            - Math.round(SKILL_BTN_DROP * this.skillUiScale);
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
        g.fillColor = uiHex(UI.card, 242);
        g.moveTo(tlx, hh);
        g.lineTo(trx, hh);
        g.lineTo(brx, -hh);
        g.lineTo(blx, -hh);
        g.close();
        g.fill();
        // 上下沿统一描边；只画最外侧竖边，内部接缝交给 hudSeams 画一条
        g.strokeColor = uiHex(UI.goldDeep, 190);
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

    // 两条接缝：随中间关卡块在 x=±85；各画一条 2px 竖线
    private hudSeams(cy: number, h: number, seamX = 85): void {
        const g = mkNode(this.hud, 'HudSeams', 0, cy, 0, 0).addComponent(Graphics);
        const hh = h / 2;
        g.strokeColor = uiHex(UI.goldDeep, 190);
        g.lineWidth = 2;
        g.moveTo(-seamX, hh);
        g.lineTo(-seamX, -hh);
        g.moveTo(seamX, hh);
        g.lineTo(seamX, -hh);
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
        ibg.fillColor = uiHex('#1A120C', 255);
        ibg.circle(0, 0, 36 * k);
        ibg.fill();
        // 图标：按当前皮肤取图，按 alpha 内容框裁掉透明边后等比缩放到按钮内并居中
        const iconSize = SKILL_ICON_D * k;
        const iconNode = mkNode(node, 'Icon', 0, SKILL_ICON_CY * k, iconSize, iconSize);
        r.ultIconNode = iconNode;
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
        // 辉光放在图标底层，照亮边缘但不盖住武器图案细节
        r.ultIconGlow = mkNode(node, 'IconGlow', 0, SKILL_ICON_CY * k, 96 * k, 96 * k).addComponent(Graphics);
        r.ultIconGlow.node.setSiblingIndex(1);
        // 锁链：绕武器一圈，充能时按比例逐节点亮
        r.ultChain = mkNode(node, 'Chain', 0, SKILL_ICON_CY * k, 90 * k, 90 * k).addComponent(Graphics);
        // 不创建黑色遮罩，避免冷却时压暗圣剑图案；状态由冷却环表达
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
        tap(node, () => this.tryManualWeaponSkill('ult'));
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
        ibg.fillColor = uiHex('#1A120C', 255);
        ibg.circle(0, 0, 36 * k);
        ibg.fill();
        // 图标：优先复用当前皮肤的 fx_rage 贴图，圆形裁剪成 75×75，与大招图标同尺寸
        const iconSize = SKILL_ICON_D * k;
        const iconNode = mkNode(node, 'Icon', 0, SKILL_ICON_CY * k, iconSize, iconSize);
        r.rageIconNode = iconNode;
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
        // 就绪辉光：与圣剑同位置、同层叠，放在图标底层
        r.rageIconGlow = mkNode(node, 'IconGlow', 0, SKILL_ICON_CY * k, 96 * k, 96 * k).addComponent(Graphics);
        r.rageIconGlow.node.setSiblingIndex(1);
        // 不再用黑色遮罩压暗战意图案，冷却状态由进度环和文字表达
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
        tap(node, () => this.tryManualWeaponSkill('rage'));
    }

    // 狂暴图标兜底：交叉斧刃 + 中心怒点，全部用 Graphics，不依赖素材
    private drawRageFallbackIcon(g: Graphics, k: number): void {
        const L = 24 * k;
        g.lineWidth = Math.max(3, 5 * k);
        g.strokeColor = uiHex('#FFD36B', 255);
        g.moveTo(-L, L * 0.9); g.lineTo(L, -L * 0.9); g.stroke();
        g.moveTo(-L, -L * 0.9); g.lineTo(L, L * 0.9); g.stroke();
        // 两片斧头：斜柄顶端的小三角
        g.fillColor = uiHex('#FFE9B0', 255);
        g.moveTo(L * 0.55, -L * 0.55); g.lineTo(L * 1.15, -L * 0.2); g.lineTo(L * 0.35, -L * 0.05);
        g.close(); g.fill();
        g.moveTo(-L * 0.55, -L * 0.55); g.lineTo(-L * 1.15, -L * 0.2); g.lineTo(-L * 0.35, -L * 0.05);
        g.close(); g.fill();
        g.fillColor = uiHex('#FF6B35', 255);
        g.circle(0, 0, 5 * k);
        g.fill();
    }

    // 圣剑按钮状态只表示下一道刀光的等待进度
    private ultState(): 'ready' | 'unavailable' {
        return this.weaponSkillTimer.ult > 0 ? 'unavailable' : 'ready';
    }

    // 圣剑/战意各自独立计时；没有可攻击目标时保持就绪，不消耗轮次。
    private updateAutoCast(dtMs: number): void {
        if (this.ended || this.paused) return;
        for (const kind of ['ult', 'rage'] as const) {
            this.weaponSkillTimer[kind] = Math.max(0, this.weaponSkillTimer[kind] - dtMs);
            if (this.weaponSkillTimer[kind] > 0) continue;
            // 圣剑·连射把冷却压到 0 时按 2.5 秒下限兜底，避免命中减冷却变成瞬发连喷
            const minGap = kind === 'ult' && this.cardLvOf('holySwordCd') > 0 ? 2500 : 0;
            if (minGap > 0 && this.clock - this.weaponSkillCastAt[kind] < minGap) continue;
            if (this.castWeaponSkill(kind)) {
                this.weaponSkillCastInterval[kind] = Math.max(1, this.weaponSkillInterval(kind));
                this.weaponSkillTimer[kind] = this.weaponSkillCastInterval[kind];
            }
        }
    }

    // 圣剑辉光常亮：就绪时全强度，冷却时保留 45% 暖色底光
    private drawUltGlow(state: 'ready' | 'unavailable'): void {
        const g: Graphics = this.hudRefs.ultIconGlow;
        if (!g) return;
        g.clear();
        // 最大 44，配合下移仍不越过按钮外径
        const k = this.skillBtnK;
        const glowR = 44 * k;
        const strength = state === 'ready' ? 1 : 0.45;
        const steps = 6;
        for (let i = 0; i < steps; i++) {
            const rr = glowR * (1 - i / steps);
            const aa = Math.round((8 + 34 * (i / steps)) * strength);
            g.fillColor = uiHex('#FFE066', aa);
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
        g.strokeColor = uiHex('#2A2420', 220);
        g.circle(0, 0, radius);
        g.stroke();
        if (state === 'unavailable') {
            const interval = Math.max(1, this.weaponSkillCastInterval.ult);
            const coolPct = Math.max(0, Math.min(1, 1 - cdLeftMs / interval));
            if (coolPct <= 0.001) return;
            g.lineWidth = drawLw;
            g.strokeColor = uiHex('#8A6A2E', 240);
            this.arcPath(g, radius, Math.PI / 2, Math.PI / 2 - Math.PI * 2 * coolPct);
            g.stroke();
            return;
        }
        g.lineWidth = drawLw;
        g.strokeColor = uiHex('#FFD36B', 240);
        g.circle(0, 0, radius);
        g.stroke();
        g.lineWidth = Math.max(2, 8 * k);
        g.strokeColor = uiHex('#FFD36B', 40);
        g.circle(0, 0, radius);
        g.stroke();
    }

    // 锁链绕武器一圈：只按圣剑就绪/冷却做离散变化，保持静态、不做逐帧闪
    private drawUltChain(): void {
        const g: Graphics = this.hudRefs.ultChain;
        if (!g) return;
        g.clear();
        const state = this.ultState();
        // 与图标两态一致：冷却 = 链环暗面，就绪 = 金属金（与牢笼同一套 CHAIN_*）
        const goldCharge = CHAIN.dark;
        const goldReady = CHAIN.gold;
        const links = 12;
        const k = this.skillBtnK;
        const radius = 20.5 * k;
        const span = 0.56;
        // 冷却进度决定亮起的链节数量（冷却结束 = 全亮）
        const cdLeft = Math.max(0, this.weaponSkillTimer.ult);
        const pct = Math.max(0, Math.min(1, 1 - cdLeft / Math.max(1, this.weaponSkillCastInterval.ult)));
        const lit = state === 'ready' ? links : Math.min(links, Math.ceil(pct * links));
        for (let i = 0; i < links; i++) {
            const step = Math.PI * 2 / links;
            const a0 = Math.PI / 2 + step * i + step * (1 - span) * 0.5;
            const a1 = a0 + step * span;
            const on = i < lit;
            const color = on ? (state === 'ready' ? goldReady : goldCharge) : CHAIN.dark;
            // 深色外轮廓 + 亮色链节，冷却中也能看清锁链
            g.lineWidth = Math.max(3, 6.2 * k);
            g.strokeColor = uiHex(CHAIN.hole, 245);
            this.arcPath(g, radius, a0, a1);
            g.stroke();
            g.lineWidth = Math.max(2, 3.8 * k);
            g.strokeColor = uiHex(color, on ? 255 : 230);
            this.arcPath(g, radius, a0, a1);
            g.stroke();
            // 链节中点小圆点，强化锁链感
            const mid = (a0 + a1) * 0.5;
            g.fillColor = uiHex(on ? CHAIN.hi : CHAIN.dark, on ? 235 : 220);
            g.circle(Math.cos(mid) * radius, Math.sin(mid) * radius, (on ? 2.4 : 1.9) * k);
            g.fill();
        }
        if (state === 'ready') {
            g.lineWidth = Math.max(2, 8 * k);
            g.strokeColor = uiHex(goldReady, 45);
            g.circle(0, 0, radius);
            g.stroke();
        }
    }

    private clearLearnedSkills(): void {
        if (this.learnedSkillColumn?.isValid) this.learnedSkillColumn.destroy();
        this.learnedSkillColumn = null;
        this.learnedSkillNodes.clear();
        this._learnedSkillKey = '';
    }

    // 已选技能展示：所有图标都位于同一列容器，从底部起点连续向上排列，不按数量换列。
    private refreshLearnedSkills(force = false): void {
        const learned = GD.CARD_DEFS
            .map(def => ({ def, lv: this.cardLvOf(def.key) }))
            .filter(entry => entry.lv > 0);
        const signature = learned.map(e => `${e.def.key}:${e.lv}`).join('|');
        const changed = force || signature !== this._learnedSkillKey;
        this._learnedSkillKey = signature;
        if (!this.learnedSkillColumn || !this.learnedSkillColumn.isValid) {
            this.learnedSkillColumn = mkNode(this.hud, 'LearnedSkillColumn', 0, 0, 76, this.H);
            this.learnedSkillNodes.clear();
        }
        const column = this.learnedSkillColumn;
        const alive = new Set(learned.map(e => e.def.key));
        for (const [key, item] of this.learnedSkillNodes) {
            if (alive.has(key) && item.node.isValid) continue;
            if (item.node.isValid) item.node.destroy();
            this.learnedSkillNodes.delete(key);
        }
        // 已展示的技能保持原顺序；新获得的技能只追加到队尾（视觉最上方），不插队。
        const learnedByKey = new Map(learned.map(entry => [entry.def.key, entry]));
        const ordered: typeof learned = [];
        for (const key of this.learnedSkillNodes.keys()) {
            const entry = learnedByKey.get(key);
            if (entry) ordered.push(entry);
        }
        for (const entry of learned) {
            if (!this.learnedSkillNodes.has(entry.def.key)) ordered.push(entry);
        }
        // 左侧 X 与暂停键镜像；整列以圣剑按钮高度为基准略向下偏移。
        const pausePos = this.hudRefs.pauseBtn?.getPosition();
        const ultPos = this.hudRefs.ultBtn?.getPosition();
        const baseX = pausePos ? -pausePos.x : -this.W / 2 + 72;
        const baseY = (ultPos
            ? ultPos.y
            : -this.H / 2 + GROUND_Y + HERO_RING_CY + 44 + this.battleStageLift()
                - Math.round(SKILL_BTN_DROP * this.skillUiScale))
            - Math.round(LEARNED_SKILL_DOWN * this.skillUiScale);
        column.setPosition(baseX, baseY, 0);
        ordered.forEach(({ def, lv }, index) => {
            // 列容器原点就是第一格中心；子节点 x 恒为 0，只有行号决定 y。
            const y = index * LEARNED_SKILL_ROW_STEP;
            let item = this.learnedSkillNodes.get(def.key);
            if (!item || !item.node.isValid) {
                const node = mkNode(column, `Learned_${def.key}`, 0, y, 76, 76);
                tap(node, () => this.showRunSkillInfo(def.key, this.cardLvOf(def.key)), false);
                const artKey = GD.cardArtKey(def.key);
                const icon = this.skillArt(def.key);
                if (icon) mkSkillIcon(node, icon, artKey, 0, 5, SKILL_ICON_SIZE.learned);
                else mkSigil(node, 'bolt', 0, 5, 26, UI.gold, 230);
                const lvLabel = mkLabel(node, 'Lv.1', 12, CHAIN.hi, 0, -23, 48, 16,
                    { bold: true, wrap: false, outline: true });
                item = { node, lv: lvLabel };
                this.learnedSkillNodes.set(def.key, item);
            }
            const pos = item.node.position;
            if (item.node.parent !== column || pos.x !== 0 || pos.y !== y) {
                if (item.node.parent !== column) item.node.setParent(column);
                item.node.setPosition(0, y, 0);
            }
            if (changed || force) item.lv.string = `Lv.${lv}`;
        });
    }

    private refreshHud(force = false): void {
        const r = this.hudRefs;
        if (!r || !r.hpRing) return;
        this.refreshLearnedSkills(force);
        const maxHp = this.playerMaxHP();
        const pct = Math.max(0, Math.min(1, this.playerHP / maxHp));
        if (force || this._lastHpPct !== pct) {
            this._lastHpPct = pct;
            this.drawHpRing(pct);
        }
        if (r.coinText) {
            const coinStr = `${GD.formatNum(save.totalGold)} 军资`;
            if (r.coinText.string !== coinStr) r.coinText.string = coinStr;
        }

        const bossDungeon = this.isBossDungeon();
        // BOSS 副本专属 BOSS 血条：名称、阶段、血量数值与阶段刻度
        if (r.bossPanel) {
            const boss = bossDungeon ? this.dungeonBoss : null;
            const alive = !!boss && boss.hp > 0;
            r.bossPanel.active = alive;
            if (alive && boss) {
                if (r.bossName.string !== boss.name) r.bossName.string = boss.name;
                const phaseText = this.dungeonBossPhaseText(boss);
                if (r.bossPhase.string !== phaseText) r.bossPhase.string = phaseText;
                const bossRatio = Math.max(0, Math.min(1, boss.hp / Math.max(1, boss.maxHp)));
                const pctText = `${(bossRatio * 100).toFixed(1)}%`;
                if (r.bossPctText.string !== pctText) r.bossPctText.string = pctText;
                const hpText = `${GD.formatNum(Math.max(0, Math.ceil(boss.hp)))} / ${GD.formatNum(Math.ceil(boss.maxHp))}`;
                if (r.bossHpText.string !== hpText) r.bossHpText.string = hpText;
                const barColor = bossRatio > 0.7 ? '#F2C14E' : bossRatio > 0.4 ? '#FF8A3D' : '#FF4B3E';
                r.bossPctText.color = hex(barColor);
                const barKey = `${Math.round(bossRatio * 1000)}|${barColor}|${this.dungeonDef()?.key || ''}`;
                if (force || this._lastBossBarKey !== barKey) {
                    this._lastBossBarKey = barKey;
                    this.drawDungeonBossBar(bossRatio, barColor);
                }
            }
        }
        const enrageLeft = Math.max(0, Math.ceil(Battle.DUNGEON_BOSS_ENRAGE_SEC - this.stageElapsed));
        const enrageUrgent = bossDungeon && !this.dungeonEnraged && enrageLeft <= 30;
        if (r.enragePanel) {
            r.enragePanel.active = bossDungeon;
            if (bossDungeon) {
                const execution = !!this.dungeonExecution;
                const title = execution ? '近身处决' : this.dungeonEnraged ? 'BOSS 狂暴 · 逼近中' : '狂暴倒计时';
                const timeText = execution ? '处决中' : this.dungeonEnraged ? '已狂暴'
                    : `${Math.floor(enrageLeft / 60)}:${`${enrageLeft % 60}`.padStart(2, '0')}`;
                const accent = execution || enrageUrgent ? '#FF5B49'
                    : this.dungeonEnraged ? '#FF8064' : '#F0C674';
                if (r.enrageTitle.string !== title) r.enrageTitle.string = title;
                if (r.enrageTime.string !== timeText) r.enrageTime.string = timeText;
                r.enrageTitle.color = uiHex(accent);
                r.enrageTime.color = uiHex(accent);
                r.enrageBar.active = !this.dungeonEnraged;
                const g = r.enrageBarG as Graphics;
                const ratio = Math.max(0, Math.min(1, enrageLeft / Battle.DUNGEON_BOSS_ENRAGE_SEC));
                g.clear();
                g.fillColor = uiHex('#2A201A', 255);
                g.roundRect(-237, -3.5, 474, 7, 3.5); g.fill();
                if (ratio > 0) {
                    g.fillColor = enrageUrgent ? hex('#D64535', 255) : uiHex('#B8873D', 255);
                    g.roundRect(-237, -3.5, Math.max(8, 474 * ratio), 7, 3.5); g.fill();
                    g.fillColor = uiHex('#FFD0A0', enrageUrgent ? 100 : 65);
                    g.roundRect(-233, -2, Math.max(4, 466 * ratio), 1.5, 0.75); g.fill();
                }
            }
        }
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
        if (r.summaryBg) r.summaryBg.active = !bossDungeon && !!itemStr;
        if (bossDungeon && r.itemText) r.itemText.node.active = false;

        // 圣剑按钮：外圈冷却环 + 图标亮度 + 状态提示（不再有能量百分比）
        const ultState = this.ultState();
        const cdLeft = Math.max(0, this.weaponSkillTimer.ult);
        const ultKey = `${ultState}|${ultState === 'unavailable' ? Math.ceil(cdLeft / 100) : 0}`;
        if (force || this._lastUltKey !== ultKey) {
            this._lastUltKey = ultKey;
            this.drawUltChain();
            if (r.ultIconOp) r.ultIconOp.opacity = 255;
            if (r.ultIconArt) r.ultIconArt.color = hex('#FFFFFF');
            if (r.ultIconGlow) this.drawUltGlow(ultState);
            this.drawUltCooldownRing(ultState, cdLeft);
        }
        const ultPrompt = ultState === 'ready' ? '圣剑就绪' : `圣剑 ${Math.ceil(cdLeft / 1000)}s`;
        if (r.ultPrompt && r.ultPrompt.string !== ultPrompt) r.ultPrompt.string = ultPrompt;
        if (r.ultPrompt) {
            r.ultPrompt.color = uiHex(ultState === 'ready' ? UI.gold : UI.muted);
        }

        const stage = this.stageConfig?.def;
        let killStr = stage
            ? `${Math.min(this.stageWaveIndex + 1, stage.waves.length)}/${stage.waves.length}`
            : GD.formatNum(Math.floor(this.runMerit));
        let waveCap = '击杀';
        if (stage) {
            const bossDungeon = this.isBossDungeon();
            waveCap = bossDungeon
                ? (this.dungeonExecution ? '处决中' : this.dungeonEnraged ? '狂暴逼近' : '唯一首领')
                : this.stageIntermission > 0 ? '下一波' : `本波剩余 ${this.stageRemaining()}`;
            if (bossDungeon) {
                killStr = this.dungeonExecution ? '!!' : this.dungeonEnraged ? '狂暴' : '1/1';
            }
        }
        const killText = `${killStr} ${waveCap}`;
        if (r.kills.string !== killText) r.kills.string = killText;
        const diffStr = this.stageTitle();
        if (r.diff.string !== diffStr) r.diff.string = diffStr;

        const rageCdLeft = Math.max(0, this.weaponSkillTimer.rage);
        const rageCooling = rageCdLeft > 0;
        const rageKey = `${rageCooling ? Math.ceil(rageCdLeft / 100) : 0}`;
        if (force || this._lastRageKey !== rageKey) {
            this._lastRageKey = rageKey;
            this.drawRageButton();
        }
        const ragePrompt = rageCooling ? `战意 ${Math.ceil(rageCdLeft / 1000)}s` : '战意就绪';
        if (r.ragePrompt && r.ragePrompt.string !== ragePrompt) r.ragePrompt.string = ragePrompt;
        if (r.ragePrompt) {
            r.ragePrompt.color = uiHex(rageCooling ? UI.muted : UI.gold);
        }
    }

    // BOSS 副本专属血条的阶段文案
    private dungeonBossPhaseText(b: Boss): string {
        if (this.dungeonExecution === b) return '近身处决';
        if (this.dungeonEnraged) return '狂暴逼近';
        const key = this.dungeonDef()?.key;
        if (key === 'boss_1') {
            if (b.phases.has('p30')) return '负伤狂暴';
            if (b.phases.has('p60')) return '猎场践踏';
            return '荒原游猎';
        }
        if (key === 'boss_2') {
            if (b.phases.has('p20')) return '狂暴';
            if (b.phases.has('p40')) return '贪婪吞噬';
            if (b.phases.has('p70')) return '卵囊守护';
            return '沉睡巨孽';
        }
        if (key === 'boss_3') {
            if (b.phases.has('p25')) return '最终审判';
            if (b.phases.has('p50')) return '第二审判';
            if (b.phases.has('p80')) return '第一审判';
            return '王座静坐';
        }
        return '首领';
    }

    // BOSS 副本专属血条：按血量分段变色，并标出各阶段触发刻度
    private drawDungeonBossBar(ratio: number, color: string): void {
        const g: Graphics | undefined = this.hudRefs?.bossBarFill;
        if (!g) return;
        const innerW = 580;
        const x0 = -innerW / 2;
        g.clear();
        if (ratio > 0) {
            const w = Math.max(10, innerW * ratio);
            g.fillColor = hex(color, 255);
            g.roundRect(x0, -9, w, 18, 9);
            g.fill();
            g.fillColor = hex('#FFFFFF', 52);
            g.roundRect(x0 + 3, 1, Math.max(4, w - 6), 4, 2);
            g.fill();
        }
        const key = this.dungeonDef()?.key;
        const marks = key === 'boss_1' ? [0.6, 0.3]
            : key === 'boss_2' ? [0.7, 0.4, 0.2]
                : [0.8, 0.5, 0.25];
        g.fillColor = uiHex('#080606', 215);
        for (const m of marks) {
            g.rect(x0 + innerW * m - 1, -10, 2, 20);
            g.fill();
        }
    }

    // 完整血量圆环：左右两半同步显示当前生命比例，颜色随总血量变化
    private drawHpRing(pct: number): void {
        const leftG: Graphics = this.hudRefs.hpRing;
        const rightG: Graphics = this.hudRefs.hpRingRight;
        leftG.clear();
        rightG.clear();
        const p = Math.max(0, Math.min(1, pct));
        if (p <= 0.001) return;
        const color = p > 0.5 ? UI.success : (p > 0.25 ? UI.gold : UI.danger);
        this.drawHpHalf(leftG, p, false, color);
        this.drawHpHalf(rightG, p, true, color);
    }

    private drawHpHalf(g: Graphics, p: number, clockwise: boolean, color: string): void {
        if (p <= 0.001) return;
        const rad = HERO_RING_R;
        const start = Math.PI / 2;
        const end = start + (clockwise ? -1 : 1) * Math.PI * p;
        g.lineWidth = HERO_RING_LW_GLOW;
        g.strokeColor = uiHex(color, 26);
        this.arcPath(g, rad, start, end);
        g.stroke();
        g.lineWidth = HERO_RING_LW_MID;
        g.strokeColor = uiHex(color, 60);
        this.arcPath(g, rad, start, end);
        g.stroke();
        g.lineWidth = HERO_RING_LW_CORE;
        g.strokeColor = uiHex(color, 255);
        this.arcPath(g, rad, start, end);
        g.stroke();
        g.lineWidth = 2;
        g.strokeColor = uiHex('#FFFFFF', 120);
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

    // 呼吸驱动：人物圆环整体慢呼吸，战意按钮单独保留状态反馈
    private updateHudBreath(): void {
        const r = this.hudRefs;
        if (!r || !r.ringNode) return;
        const t = this.realClock;
        // 圆环整体：轻微缩放 + 明暗呼吸，周期 2.2s
        const ringWave = Math.sin((t / 2200) * Math.PI * 2);
        const rs = 1 + ringWave * 0.018;
        r.ringNode.setScale(rs, rs, 1);
        if (r.ringOp) r.ringOp.opacity = Math.round(236 + ringWave * 16);

        if (r.ragePrompt) r.ragePrompt.node.setScale(1, 1, 1);
    }

    private _lastHpPct = -1;
    private _lastRageKey = '';

    // 局内只读信息卡：打开时暂停战斗；若此前已暂停，关闭后仍留在原界面。
    private showInfoCard(opt: {
        title: string; subtitle: string; color: string;
        image?: SpriteFrame | null; artKey?: string; sigil?: Parameters<typeof mkSigil>[1];
        levelText: string; sections: { heading: string; text: string }[];
    }): void {
        if (this.ended) return;
        if (this.infoOverlay?.isValid) this.infoOverlay.destroy();
        this.infoResumeAfterClose = !this.paused;
        this.paused = true;
        const ov = mkNode(this.modal, 'BattleInfo', 0, 0, this.W, this.H);
        this.infoOverlay = ov;
        ov.addComponent(BlockInputEvents);
        mkScrim(ov, this.W, this.H, { edgeAlpha: 150 });
        const panelW = Math.min(540, this.W - 64);
        const panelH = Math.min(600, this.H - 150);
        const panel = mkCard(ov, 0, 0, panelW, panelH, {
            fill: UI.card, topFill: '#291B13', bottomFill: '#0B0907',
            stroke: opt.color, strokeWidth: 1.8, radius: 15,
            glow: opt.color, glowAlpha: 28, shadow: false,
        });
        panel.addComponent(BlockInputEvents);

        const close = mkNode(ov, 'InfoClose', panelW / 2 - 34, panelH / 2 - 34, 58, 58);
        mkLabel(close, '×', 30, UI.muted, 0, 1, 44, 44, { bold: true, wrap: false });
        const closeInfo = (): void => {
            if (this.infoOverlay?.isValid) this.infoOverlay.destroy();
            this.infoOverlay = null;
            if (this.infoResumeAfterClose && !this.ended) this.resumeGame();
        };
        tap(close, closeInfo, false);
        tap(ov, closeInfo, false);

        const top = panelH / 2;
        const iconY = top - 94;
        const iconSize = 92;
        if (opt.image) {
            if (opt.artKey) {
                const icon = mkSkillIcon(ov, opt.image, opt.artKey, 0, iconY, SKILL_ICON_SIZE.detail);
                icon.node.setScale(iconSize / SKILL_ICON_SIZE.detail, iconSize / SKILL_ICON_SIZE.detail, 1);
            } else mkSprite(ov, opt.image, 0, iconY, iconSize, iconSize);
        } else mkSigil(ov, opt.sigil || 'bolt', 0, iconY, 54, opt.color, 245);
        mkLabel(ov, opt.title, 30, '#FFF0D2', 0, top - 168, panelW - 90, 44,
            { bold: true, wrap: false });
        mkLabel(ov, `${opt.subtitle} · ${opt.levelText}`, 16, opt.color,
            0, top - 205, panelW - 72, 28, { wrap: false });
        mkDivider(ov, 0, top - 230, panelW - 86, '#5A4532');

        const bodyW = panelW - 72;
        const bottomReserve = 96;
        const availableH = panelH - 250 - bottomReserve;
        const rowH = availableH / Math.max(1, opt.sections.length);
        opt.sections.slice(0, 3).forEach((section, index) => {
            const y = top - 258 - rowH * index;
            mkLabel(ov, section.heading, 16, UI.gold, 0, y,
                bodyW, 26, { align: 'left', bold: true, wrap: false });
            const body = mkLabel(ov, section.text, 19, UI.text, 0, y - 38,
                bodyW, Math.max(42, rowH - 44),
                { align: 'left', wrap: true, lineHeight: 27 });
            body.overflow = Label.Overflow.SHRINK;
        });
        mkButton(ov, '关闭', 0, -panelH / 2 + 44, closeInfo, {
            variant: 'secondary', width: 220, height: 54, fontSize: 20,
            palette: BACK_BUTTON_PALETTE, strokeWidth: 1.6,
        });
    }

    showPetInfo(key: string): void {
        const def = PET_DEFS.find(p => p.key === key);
        const combat = petCombatDef(key);
        if (!def || !combat) return;
        const lv = Math.max(1, getPetLevel(key));
        this.showInfoCard({
            title: def.name,
            subtitle: `${def.type === 'attack' ? '攻击' : def.type === 'defense' ? '防御' : '辅助'} · ${def.role}`,
            color: def.color,
            image: this.sf(`pet/${key}`),
            sigil: def.sigil,
            levelText: `${lv} 星`,
            sections: [
                { heading: `被动 · ${combat.passiveName}`, text: petPassiveText(key, lv) },
                { heading: `专属技能 · ${combat.skillName}`, text: petCombatSkillText(key, lv) },
                { heading: '出战状态', text: this.petCombat.alive(key) ? '正在出战；被击退后会在 20 秒后重新参战。' : '正在休整，20 秒后重新参战。' },
            ],
        });
    }

    private showRunSkillInfo(key: string, lv: number): void {
        const def = GD.cardDef(key);
        if (!def) return;
        const current = GD.cardEffect(key, lv) || '当前等级暂无效果说明。';
        const next = lv >= def.maxLv ? '已达到本局最高等级。' : GD.cardEffect(key, lv + 1);
        this.showInfoCard({
            title: def.name,
            subtitle: '局内成长技能',
            color: '#D8B76A',
            image: this.skillArt(key),
            artKey: GD.cardArtKey(key),
            sigil: 'bolt',
            levelText: `Lv.${lv} / ${def.maxLv}`,
            sections: [
                { heading: '当前效果', text: current },
                { heading: '下一级', text: next },
            ],
        });
    }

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
        mkScrim(ov, this.W, this.H, { edgeAlpha: 150 });
        const compact = this.H < 760;
        const panelH = 250;
        const panelY = compact ? 8 : 18;
        const panel = mkCard(ov, 0, panelY, 520, panelH, {
            fill: UI.card, topFill: '#291B13', bottomFill: '#0B0907',
            stroke: '#6B5738', glow: UI.goldDeep, glowAlpha: 36, radius: 16,
        });
        panel.name = 'Rect';
        panel.addComponent(BlockInputEvents);
        const panelInput = mkNode(ov, 'PausePanelInput', 0, panelY, 520, panelH);
        panelInput.addComponent(BlockInputEvents);
        const titleY = panelY + panelH / 2 - 40;
        mkSigil(ov, 'shield', 0, titleY + 40, 22, UI.goldDeep, 190);
        mkLabel(ov, '已暂停', 42, UI.gold, 0, titleY, 420, 62, { bold: true });
        mkLabel(ov, '战斗已停下，整理好再继续', 20, UI.muted, 0, titleY - 50, 440, 30);
        mkDivider(ov, 0, titleY - 80, 160);
        const btnW = 360, btnH = compact ? 68 : 76;
        const resumeY = titleY - 128;
        mkButton(ov, '继续战斗', 0, resumeY, () => this.resumeGame(),
            { variant: 'primary', width: btnW, height: btnH, fontSize: 28 }).name = 'Rect';
        mkBottomReturnButton(ov, () => this.endStage(false, 'quit', true),
            '返回主界面', btnW, compact ? 56 : 62, 23);
        mkLabel(ov, '返回将按当前进度完成结算；活动次数不返还',
            16, UI.dim, 0, -this.H / 2 + BOTTOM_RETURN_BAR_HEIGHT + 18, 480, 26);
        this.pauseOverlay = ov;
    }

    private resumeGame(): void {
        this.paused = false;
        // 暂停期间 clock 不推进；武器连射计时与已在场的刀光均原样保留。
        if (this.pauseOverlay && this.pauseOverlay.isValid) this.pauseOverlay.destroy();
        this.pauseOverlay = null;
        if (this.growthPanel && this.growthPanel.isValid) this.growthPanel.destroy();
        this.growthPanel = null;
        this.refreshHud(true);
        // 暂停期间积压的升级，继续后立刻补上三选一
        this.maybeShowCardChoice();
    }

    // 去掉栅栏视觉后，将人物、血环和主动技能整体下移，减少与成长面板之间的空档。
    // 该偏移同时用于隐形怪物停步线，避免改变玩家与怪物之间的战斗距离。
    private battleStageLift(): number {
        return this.trainingLayout().lift - 56;
    }

    private trainingLayout(): { lift: number; panelH: number; scale: number } {
        // 与局外共用 696×274 成长栏；窄屏/矮屏只做整体等比缩放，不分别压缩控件。
        const scale = Math.min(1, (this.W - 24) / ACCOUNT_PANEL.width, this.H < 760 ? 0.82 : 1);
        const panelH = ACCOUNT_PANEL.height * scale;
        return { lift: panelH + 2, panelH, scale };
    }

    // 战斗内常驻特训区：与局外共用成长栏规格，整体缩放只用于适配窄屏/矮屏。
    private buildTrainingHud(): void {
        if (this.trainingHud && this.trainingHud.isValid) this.trainingHud.destroy();
        this.trainingHud = null;
        this.trainingFeedbackLabel = null;
        const { panelH, scale } = this.trainingLayout();
        // 局内属性栏贴住屏幕底部，减少与战斗区之间的空档。
        const panelY = -this.H / 2 + panelH / 2;
        const root = mkNode(this.hud, 'TrainingHud', 0, panelY,
            ACCOUNT_PANEL.width, ACCOUNT_PANEL.height);
        root.setScale(scale, scale, 1);
        root.addComponent(BlockInputEvents);
        this.trainingHud = root;
        this.buildRunAccountPanel(root, false);
        this.trainingFeedbackLabel = mkLabel(this.hud, '',
            12, UI.dim, 0, panelY + panelH / 2 + 13, this.W - 60, 20, { wrap: false });
    }

    // 局内/特训弹窗共用局外成长栏的完整结构；坐标均以面板中心为原点。
    private buildRunAccountPanel(parent: Node, modal: boolean): void {
        const P = ACCOUNT_PANEL;
        mkCard(parent, 0, 0, P.width, P.height, {
            fill: METAL.base, topFill: METAL.raised, bottomFill: METAL.well,
            stroke: METAL.edgeSoft, strokeWidth: 1.6, level: 'card', shadow: false,
        });

        const levelCost = accountLevelCost(this.runAccountLevel);
        this.leftLabelForBattle(parent, `Lv.${this.runAccountLevel} ${accountTitle(this.runAccountLevel)}`,
            28, '#F4E7CE', P.levelTitleX, P.barY, 230, 46);
        const income = mkLabel(parent, `${GD.formatNum(accountCoinsPerSecond(this.runAccountLevel))}/S`,
            22, '#FFFFFF', P.balanceX, P.barY, 116, 36, { bold: true, wrap: false });
        income.overflow = Label.Overflow.SHRINK;
        if (levelCost !== null) this.mkRunGoldIcon(parent, P.levelCostIconX, P.barY, 23, 42);
        mkRect(parent, '#09090A', P.levelCostX, P.barY, P.levelCostW, 44, 255, 7, '#514435', 1.2);
        const levelCostLb = mkLabel(parent, levelCost === null ? '已满级' : GD.formatNum(levelCost),
            levelCost === null ? 16 : 22, levelCost === null ? UI.dim : '#FFFFFF',
            P.levelCostX, P.barY, P.levelCostW - 10, 36, { bold: true, wrap: false });
        levelCostLb.overflow = Label.Overflow.SHRINK;
        const levelPlus = mkCard(parent, P.levelPlusX, P.barY, P.levelPlusSize, P.levelPlusSize, {
            fill: levelCost === null ? METAL.raised : STATE.plusFill,
            topFill: levelCost === null ? '#4A4E55' : '#72C29C',
            stroke: levelCost === null ? '#6A6F78' : '#A6E0C3', radius: 8, shadow: false,
        });
        mkLabel(levelPlus, '+', 24, levelCost === null ? '#8F949C' : '#F2FFF6',
            0, 1, 30, 32, { bold: true, wrap: false });
        if (levelCost !== null) {
            tap(levelPlus, () => {
                if (save.totalGold < levelCost) {
                    const message = `军资不足 · 还需 ${GD.formatNum(levelCost - save.totalGold)}`;
                    if (modal) this.showTrainingPanel(message);
                    else this.showTrainingFeedback(message);
                    return;
                }
                save.totalGold -= levelCost;
                this.runGoldSpent += levelCost;
                // 账号等级是永久成长：同步写回存档，避免花永久军资只吃到本局
                save.accountLevel = Math.min(ACCOUNT_LEVEL_MAX, (save.accountLevel || 1) + 1);
                this.runAccountLevel = Math.min(ACCOUNT_LEVEL_MAX,
                    Math.max(this.runAccountLevel + 1, save.accountLevel));
                persist();
                audioMgr.play('upgrade', 0.7, 120);
                if (modal) this.showTrainingPanel();
                else {
                    this.buildTrainingHud();
                    this.refreshHud(true);
                }
            });
        }

        ACCOUNT_STAT_DEFS.forEach((def, i) => {
            const col = i % 2;
            const line = Math.floor(i / 2);
            this.mkRunTrainingRow(parent, P.colX[col], P.firstRowY - line * P.rowGap,
                P.colW, def.key,
                message => {
                    if (modal) this.showTrainingPanel(message);
                    else this.showTrainingFeedback(message);
                },
                () => {
                    if (modal) this.showTrainingPanel();
                    else {
                        this.buildTrainingHud();
                        this.refreshHud(true);
                    }
                });
        });
    }

    private showTrainingFeedback(message: string): void {
        if (this.trainingFeedbackLabel) this.trainingFeedbackLabel.string = message;
    }

    private tryUpgradeRunAccount(cost: number): void {
        if (save.totalGold < cost) {
            this.showTrainingFeedback(`军资不足 · 还需 ${GD.formatNum(cost - save.totalGold)}`);
            return;
        }
        save.totalGold -= cost;
        this.runGoldSpent += cost;
        persist();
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
        mkScrim(ov, this.W, this.H);
        this.growthPanel = ov;

        const top = this.H / 2;
        const compact = this.H < 760;
        mkLabel(ov, '特训升级', compact ? 32 : 38, '#FFF1D6', 0, top - 40, this.W - 80, 52,
            { bold: true });
        mkLabel(ov, `当前军资 ${GD.formatNum(save.totalGold)}`, compact ? 19 : 22, '#FFFFFF',
            0, top - 84, this.W - 70, 32, { bold: true, wrap: false });
        mkLabel(ov, feedback || '继承局外等级 · 特训为局内固定价 · 六项升级仅本局生效',
            15, feedback ? '#F0A092' : UI.dim, 0, top - 112, this.W - 64, 26,
            { wrap: false });

        const panelScale = Math.min(1, (this.W - 40) / ACCOUNT_PANEL.width,
            (this.H - 300) / ACCOUNT_PANEL.height);
        const panelH = ACCOUNT_PANEL.height * panelScale;
        const panelY = -this.H / 2 + 158 + panelH / 2;
        const panelRoot = mkNode(ov, 'RunAccountPanel', 0, panelY,
            ACCOUNT_PANEL.width, ACCOUNT_PANEL.height);
        panelRoot.setScale(panelScale, panelScale, 1);
        panelRoot.addComponent(BlockInputEvents);
        this.buildRunAccountPanel(panelRoot, true);

        mkButton(ov, '继续战斗', 0, -this.H / 2 + 62, () => this.resumeGame(),
            { variant: 'primary', width: 360, height: compact ? 64 : 74, fontSize: 26 }).name = 'Rect';
    }

    private mkRunGoldIcon(parent: Node, x: number, y: number, size: number, width = size * 1.6): void {
        const art = this.sf('mainicon/gold');
        if (art) {
            const sprite = mkSprite(parent, art, x, y, width, size);
            sprite.node.angle = 65;
            return;
        }
        const g = mkNode(parent, 'RunGoldCost', x, y, size, size).addComponent(Graphics);
        const r = size * 0.47;
        g.fillColor = uiHex('#D99B2D', 255); g.circle(0, 0, r); g.fill();
        g.lineWidth = Math.max(1.2, size * 0.065);
        g.strokeColor = uiHex('#FFE9A8', 255); g.circle(0, 0, r - g.lineWidth * 0.5); g.stroke();
        g.lineWidth = Math.max(1, size * 0.045);
        g.strokeColor = uiHex('#F4C75C', 210); g.circle(0, 0, r * 0.68); g.stroke();
        g.fillColor = uiHex('#7C4D13', 255);
        const sq = size * 0.23;
        g.roundRect(-sq / 2, -sq / 2, sq, sq, Math.max(1, size * 0.04)); g.fill();
    }

    private mkRunTrainingRow(parent: Node, x: number, y: number, w: number,
        key: AccountStatKey, onFeedback: (message: string) => void, onUpgraded: () => void): void {
        const P = ACCOUNT_PANEL;
        const def = ACCOUNT_STAT_DEFS.find(d => d.key === key)!;
        const lv = this.runStatLevels[key];
        const cost = runAccountStatCost(def, lv);
        const card = mkNode(parent, `RunAccountStat_${key}`, x, y, w, P.rowHeight);
        const icon = this.sf(`staticon/${key}`);
        if (icon) {
            const sp = mkStatIcon(card, icon, key, -w / 2 + 25, 1, P.iconSize);
            sp.color = uiHex('#F0E2C7');
        } else mkSigil(card, key === 'attack' ? 'attackBlade' : key === 'hp' ? 'heartPlus' : 'gem',
            -w / 2 + 25, 1, 31, '#F0E2C7');
        // leftLabelForBattle 的 x 是文本框中心；P.textLeft 是主界面使用的左缘。
        this.leftLabelForBattle(card, def.name, P.nameFontSize, P.nameColor,
            P.textLeft + P.nameW / 2, P.nameY, P.nameW, 30);
        const flatBonus = key === 'attack' ? save.growthAttackBonus : key === 'hp' ? save.growthHpBonus : 0;
        this.leftLabelForBattle(card, accountStatValue(key, lv, flatBonus),
            P.valueFontSize, P.valueColor, P.textLeft + P.valueW / 2, P.valueY, P.valueW, 26, false);

        this.mkRunGoldIcon(card, P.costIconX, 0, 14, 26);
        mkRect(card, '#08090A', P.costX, 0, P.costW, P.costH, 255, 6, '#514435', 1);
        const costLb = mkLabel(card, cost === null ? '满级' : GD.formatNum(cost),
            cost === null ? 15 : 21, cost === null ? UI.dim : '#FFFFFF',
            P.costX, 0, P.costW - 6, 36, { bold: true, wrap: false });
        costLb.overflow = Label.Overflow.SHRINK;
        const plus = mkCard(card, P.plusX, 0, P.plusSize, P.plusSize, {
            fill: cost === null ? METAL.raised : STATE.plusFill,
            topFill: cost === null ? '#4A4E55' : '#6DBB96',
            stroke: cost === null ? '#6A6F78' : '#9BDDC0',
            strokeWidth: 1.5, radius: 7, shadow: false,
        });
        tap(plus, () => {
            if (cost === null) return;
            if (save.totalGold < cost) {
                onFeedback(`军资不足 · 还需 ${GD.formatNum(cost - save.totalGold)}`);
                return;
            }
            const oldMaxHp = key === 'hp' ? this.playerMaxHP() : 0;
            save.totalGold -= cost;
            this.runGoldSpent += cost;
            persist();
            this.runStatLevels[key] = lv + 1;
            if (key === 'hp') {
                const newMaxHp = this.playerMaxHP();
                this.playerHP = Math.min(newMaxHp, this.playerHP + Math.max(0, newMaxHp - oldMaxHp));
            }
            audioMgr.play('upgrade', 0.7, 120);
            onUpgraded();
        });
        mkLabel(plus, cost === null ? '—' : '+', 22,
            cost === null ? '#8F949C' : '#F2FFF6', 0, 1, 28, 30,
            { bold: true, wrap: false });
    }

    private leftLabelForBattle(parent: Node, text: string, fontSize: number, color: string,
        x: number, y: number, w: number, h: number, bold = true): Label {
        const lb = mkLabel(parent, text, fontSize, color, x, y, w, h,
            { align: 'left', bold, wrap: false });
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
        mkScrim(ov, this.W, this.H, { edgeAlpha: 160 });
        this.growthPanel = ov;

        // 标题与返回固定，中间概览独立滚动。
        const top = this.H / 2;
        mkSigil(ov, 'book', 0, top - 28, 26, UI.relic, 200);
        mkLabel(ov, '局内成长', 38, UI.relic, 0, top - 70, this.W - 80, 54, { bold: true });
        mkResourceBadge(ov,
            `Lv.${this.runLevel} · 经验 ${GD.formatNum(Math.floor(this.runXP))}/${GD.formatNum(GD.xpNeed(this.runLevel))}`,
            0, top - 118, this.W - 50, { fontSize: 18, color: UI.relic, fill: '#120F18' });
        const viewTop = top - 154;
        const viewBottom = -this.H / 2 + 118;
        const viewH = Math.max(180, viewTop - viewBottom);
        const viewNode = mkNode(ov, 'GrowthScroll', 0, (viewTop + viewBottom) / 2, this.W - 28, viewH);
        viewNode.addComponent(BlockInputEvents);
        const mask = viewNode.addComponent(Mask);
        mask.type = Mask.Type.GRAPHICS_RECT;
        const cardList = GD.CARD_DEFS;
        const cardRows = Math.ceil(cardList.length / 2);
        const cardsH = 96 + cardRows * 52;
        const itemH = 170;
        const gapY = 12;
        const contentH = cardsH + itemH + gapY + 16;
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

        // 全部技能卡按两列排列。
        const marginX = 20, gapX = 14;
        const panelW = this.W - marginX * 2;
        const colW = (panelW - gapX) / 2;
        const innerW = colW - 28;
        const leftX = -(colW + gapX) / 2;
        const rightX = (colW + gapX) / 2;
        const topY = contentH - 8;
        const cardsCenterY = topY - cardsH / 2;
        const cardPanel = mkCard(content, 0, cardsCenterY, panelW, cardsH, {
            fill: UI.card, topFill: '#2B2118', stroke: '#4B3D2E',
            strokeWidth: 1.1, radius: 10, shadow: false, accent: '#D9B26A',
        });
        cardPanel.name = 'Rect';
        const totalLv = cardList.reduce((n, c) => n + this.cardLvOf(c.key), 0);
        mkLabel(cardPanel, '本局技能', 20, '#D9B26A', 0, cardsH / 2 - 22, panelW - 40, 28,
            { align: 'left', bold: true, wrap: false });
        mkLabel(cardPanel, `共 ${cardList.length} 张 · 合计 Lv.${totalLv}`, 16, UI.muted,
            0, cardsH / 2 - 22, panelW - 40, 28, { align: 'right', wrap: false });
        mkDivider(cardPanel, 0, cardsH / 2 - 42, panelW - 40, '#4B3D2E');

        // 每卡两行：卡名+等级 / 完整效果；未获得降透明度但仍保持可读。
        cardList.forEach((c, i) => {
            const lv = this.cardLvOf(c.key);
            const colX = i % 2 === 0 ? leftX : rightX;
            const row = Math.floor(i / 2);
            const y1 = cardsH / 2 - 66 - row * 52;
            const y2 = y1 - 24;
            const maxed = lv >= this.cardMaxOf(c.key);
            const nameLb = mkLabel(cardPanel,
                `${c.name} ${maxed ? 'MAX' : `Lv.${lv}/${this.cardMaxOf(c.key)}`}`,
                17, lv > 0 ? UI.text : UI.muted,
                colX, y1, innerW, 24, { align: 'left', bold: lv > 0, wrap: false });
            nameLb.overflow = Label.Overflow.SHRINK;
            const effLb = mkLabel(cardPanel, GD.cardEffect(c.key, lv), 16, lv > 0 ? UI.muted : UI.dim,
                colX, y2, innerW, 22, { align: 'left', wrap: false });
            effLb.overflow = Label.Overflow.SHRINK;
            if (lv <= 0) {
                setOpacity(nameLb.node, 170);
                setOpacity(effLb.node, 170);
            }
        });

        // 遗物独立放在技能总览下方，最多三项横向排列。
        const itemTop = topY - cardsH - gapY;
        const itemCenterY = itemTop - itemH / 2;
        const itemPanel = mkCard(content, 0, itemCenterY, panelW, itemH, {
            fill: UI.card, topFill: '#281F31', stroke: '#5B486E',
            strokeWidth: 1.1, radius: 10, shadow: false, accent: UI.relic,
        });
        itemPanel.name = 'Rect';
        mkLabel(itemPanel, '本局遗物', 20, UI.relic, 0, itemH / 2 - 22, panelW - 40, 28,
            { align: 'left', bold: true, wrap: false });
        mkLabel(itemPanel, `${this.itemOrder.length}/${GD.RUN_ITEM_SLOT_MAX}`, 16, UI.muted,
            0, itemH / 2 - 22, panelW - 40, 28, { align: 'right', wrap: false });
        mkDivider(itemPanel, 0, itemH / 2 - 42, panelW - 40, '#5B486E');
        if (this.itemOrder.length === 0) {
            const empty = mkLabel(itemPanel, '暂无获得 · 击败精英 / 大 BOSS 有概率掉落遗物匣',
                18, UI.muted, 0, -30, panelW - 48, 32, { align: 'center', wrap: false });
            empty.overflow = Label.Overflow.SHRINK;
        } else {
            const slotW = (panelW - 40) / GD.RUN_ITEM_SLOT_MAX;
            const startX = -(this.itemOrder.length - 1) * slotW / 2;
            this.itemOrder.forEach((k, i) => {
                const def = GD.runItemDef(k)!;
                const lv = this.itemLvOf(k);
                const x = startX + i * slotW;
                const nameLb = mkLabel(itemPanel, `${def.name} Lv.${lv}`, 16, UI.text,
                    x, 12, slotW - 16, 24, { align: 'center', bold: true, wrap: false });
                nameLb.overflow = Label.Overflow.SHRINK;
                const effLb = mkLabel(itemPanel, GD.runItemEffect(k, lv), 15, UI.muted,
                    x, -20, slotW - 16, 24, { align: 'center', wrap: false });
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
            const lb = mkLabel(n, text, Math.round(26 * scale), color, 0, 0, 600, 50, { bold: true, rawColor: true });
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

    // BOSS 狂暴爪击：三道短弧 + 可选交叉第二组；短命、少量、自动淡出。
    private spawnBossClaw(x: number, y: number, angle: number, scale: number, cross: boolean): void {
        if (this.dungeonClawFx.length >= 10) {
            const oldest = this.dungeonClawFx.shift();
            if (oldest && oldest.node.isValid) oldest.node.destroy();
        }
        const life = cross ? 520 : 430;
        const node = mkNode(this.fxFront, 'BossClaw', x, y, 220, 180);
        const g = node.addComponent(Graphics);
        this.dungeonClawFx.push({
            node, g, life, maxLife: life, angle, size: 92 * K * scale, cross,
        });
        for (let i = 0; i < 8; i++) {
            const a = angle + (Math.random() - 0.5) * 1.4;
            const sp = 2 + Math.random() * 4;
            this.sparks.push({
                x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
                life: 260 + Math.random() * 180, maxLife: 440,
                size: (1.5 + Math.random() * 2) * K, color: i % 3 === 0 ? '#FFD28A' : '#FF5A43',
            });
        }
    }

    private updateBossClawFx(dtMs: number): void {
        for (let i = this.dungeonClawFx.length - 1; i >= 0; i--) {
            const fx = this.dungeonClawFx[i];
            fx.life -= dtMs;
            const p = Math.max(0, Math.min(1, 1 - fx.life / fx.maxLife));
            const alpha = Math.round(235 * (1 - p * p));
            const grow = 0.78 + p * 0.28;
            const g = fx.g;
            g.clear();
            g.lineCap = Graphics.LineCap.ROUND;
            const drawSet = (angleOffset: number): void => {
                for (let claw = -1; claw <= 1; claw++) {
                    const offset = claw * fx.size * 0.24;
                    const radius = fx.size * grow * (1 - Math.abs(claw) * 0.08);
                    const start = fx.angle + angleOffset;
                    g.lineWidth = Math.max(2, 7 * K * (1 - p * 0.45));
                    g.strokeColor = hex('#FF3B2F', alpha);
                    g.arc(offset, 0, radius, start - 0.62, start + 0.62, false);
                    g.stroke();
                    g.lineWidth = Math.max(1, 2.2 * K);
                    g.strokeColor = hex('#FFE0A0', Math.round(alpha * 0.75));
                    g.arc(offset, 0, Math.max(4, radius - 5 * K),
                        start - 0.48, start + 0.48, false);
                    g.stroke();
                }
            };
            drawSet(0);
            if (fx.cross) drawSet(1.18);
            if (fx.life <= 0) {
                fx.node.destroy();
                this.dungeonClawFx.splice(i, 1);
            }
        }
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

    private updateEffects(dtMs: number): void {
        this.updateBossClawFx(dtMs);
        if (this.shake > 0) {
            this.shake = Math.max(0, this.shake - dtMs / 600);
            const s = this.shake * 6;
            this.world.setPosition(-this.cam.x + (Math.random() - 0.5) * s, -this.cam.y + (Math.random() - 0.5) * s, 0);
        } else {
            this.world.setPosition(-this.cam.x, -this.cam.y, 0);
        }
        // 受击红边泛光：连续受击只重置到同一峰值，不叠加
        if (this.hitGlow > 0) {
            this.hitGlow = Math.max(0, this.hitGlow - dtMs / 300);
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

        // 死亡动画：原地播完死亡帧，再淡出销毁
        this.updateDeaths(dtMs);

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
