import { Node, Sprite, SpriteFrame, Label, Graphics, UIOpacity } from 'cc';
import * as GD from '../GameData';
import { RunRecord } from '../SaveData';
import { SigilKind } from '../UIKit';

// 战斗域类型与常量：自 Battle.ts 原样迁出，仅新增 export，无逻辑改动。

export interface StageBattleConfig {
    def: GD.StageDef | GD.DungeonDef;
    attemptId: string;
    dungeon?: boolean;
}

// 三选一刷新消耗永久军资；免费重抽次数仍来自已有局内效果，互不影响。
export const RUN_CARD_REROLL_COST = 20;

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
export type MobBehavior = 'charger' | 'shooter' | 'splitter';
export interface Monster {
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
export interface MobProjectile {
    node: Node; x: number; y: number; vx: number; vy: number; dmg: number;
}
export type BossTier = 'elite' | 'big' | 'super';
export interface Boss {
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
export interface BladeWave {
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
export interface Spark { x: number; y: number; vx: number; vy: number; life: number; maxLife: number; size: number; color: string; }
export interface Chest { node: Node; x: number; y: number; age: number; tier: BossTier; }
// 升级技能宝箱：在场内漫游，点击后才打开三选一；与 BOSS 掉落的遗物匣分开。
export interface SkillChest {
    node: Node; art: Node; haloOp: UIOpacity;
    x: number; y: number; vx: number; vy: number;
    age: number; turnIn: number; phase: number;
}
// 副本场景机关：点击触发，每波或每阶段独立存在
export type DungeonMechanicKind =
    | 'gate' | 'swordTomb' | 'ballista'
    | 'crystal' | 'drum' | 'bell' | 'stele' | 'egg' | 'sigil';
export interface DungeonMechanic {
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
export interface FloatText { node: Node; label: Label; x: number; y: number; life: number; maxLife: number; opacity: UIOpacity; }
export interface WaveRewardToast {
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
export interface Shock { node: Node; g: Graphics; r: number; maxR: number; life: number; maxLife: number; color: string; }
export interface BossClawFx {
    node: Node; g: Graphics; life: number; maxLife: number;
    angle: number; size: number; cross: boolean;
}
// 原地死亡动画：播完图集里的死亡帧后淡出销毁，不做位移
export interface DeathAnim {
    node: Node; sprite: Sprite; frames: SpriteFrame[];
    idx: number; timer: number; interval: number;
    elapsed: number; total: number; fadeDur: number;
    tilt: number; baseY: number; sink: number;
    // 普通小怪结束后把节点回收进怪物节点池；首领等特殊节点仍按原逻辑销毁
    poolable: boolean;
}
export interface Blood { x: number; y: number; vx: number; vy: number; life: number; }

export const BATTLE_ITEM_SIGILS: Record<string, SigilKind> = {
    fang: 'arrow', edge: 'sword', blood: 'shield', wisdom: 'book',
};

export const K = 1.85; // 原版按 ~390px 宽手机画布设计，换算到 720 设计宽度
export const GROUND_Y = 54; // 人物与数值行同高，圆环下沿贴在底部收边上方
// 血量与刀光伤害：难度每升一档 ×1.096，刀光伤害同乘该倍率，保证击杀节奏不被拉爆
export const DIFF_GROWTH = 1.096;
// 接触伤害：每档 ×1.09，与血量曲线解耦
export const DIFF_ATK_GROWTH = 1.09;
// 刀光基础单次伤害（暴击时整体替换为暴击倍率，见 critDamageNow）
export const BLADE_HIT_DAMAGE = 1;
// 圣剑/战意技能刀光：以普通刀光单次伤害为基础，命中与穿透规则和普攻一致
export const WEAPON_SKILL_DAMAGE_MULT = 1.5;
// 两把武器各自独立的首次发射延迟；后续间隔读取 MatrixGrowth
export const WEAPON_FIRST_DELAY_MS: Record<'ult' | 'rage', number> = { ult: 350, rage: 900 };
// 技能按钮内部几何（基准 88）：图标直径 / 图标圆心相对按钮中心的下移量 / 冷却环与图标边缘的固定内边距
export const SKILL_ICON_D = 66;
export const SKILL_ICON_CY = -3;
export const SKILL_RING_PAD = 3;
// 圣剑/战意按钮整体下移量（基准 720 宽，随按钮缩放）
export const SKILL_BTN_DROP = 18;
// 左侧已选技能图标列：统一沿纵向向上排列；行距收紧，整列略向下靠近武器按钮。
export const LEARNED_SKILL_ROW_STEP = 58;
export const LEARNED_SKILL_DOWN = 28;
// ===== 武器视觉基准：刀光 / 圣剑 / 战意共用同一把武器的长度与锚点 =====
// 刀身可视长度（刀光贴图基准）；旋转与缩放都绕锚点进行
export const WEAPON_LEN = 91 * K;
// 锚点比例：0.5 表示以刀身中点为旋转中心，0 表示刀柄
export const WEAPON_ANCHOR_Y = 0.5;
// 技能飞行体使用各自原有素材与尺寸；普通刀光只属于人物攻击。
export const ULT_WAVE_SCALE = 150 / 91;
export const RAGE_WAVE_SCALE = 220 / 91;
// 广告复活清怪半径：按短边 40% 计算，720 宽下约 288px
export const REVIVE_CLEAR_RATIO = 0.4;
// 接触伤害单次上限：以该怪物自身攻击为基准（×1.5），不改怪物攻击数值
export const CONTACT_CAP_MULT = 1.5;
// 单次接触伤害硬上限：不超过玩家最大生命的 12%，保证从满血起至少能挨九下
export const CONTACT_HP_CAP_RATIO = 0.12;
// 霜蚀减速：移动速度按该倍率结算（数值与卡面/图鉴文案共用同一个常量）
export const SLOW_RATIO = 0.5;
// 啃咬：贴到栅栏/底线后每 1200ms 咬一次；咬之前 250ms 挤压前摇，不再持续掉血
export const BITE_INTERVAL_MS = 1200;
export const BITE_WINDUP_MS = 250;
// 教学样板副本机制参数
export const DUNGEON_GATE_STUN_MS = 1000;          // 断闸停顿普通怪 1 秒
export const HUNT_STOMP_WINDUP_MS = 2500;          // 首领猎场：践踏蓄力 2.5 秒
export const HUNT_STOMP_INTERRUPT_STAGGER_MS = 1500; // 弩炮打断后的首领硬直
export const HUNT_BALLISTA_MAX_CHARGE = 3;          // 弩炮整场上限 3 发
export const HUNT_STOMP_DAMAGE_RATIO = 0.18;        // 践踏命中伤害：最大生命 18%
// 入场保护：出生后先淡入；满保护时长且真正进入可视区后，才恢复伤害/控制/攻击
export const SPAWN_GUARD_MOB_MS = 500;
export const SPAWN_GUARD_ELITE_MS = 800;
export const SPAWN_ALPHA_MIN = 120;
// 顶部信息栏整体上移 30px，使三块底板上沿贴齐屏幕顶部；战斗边界保持原值。
export const HUD_TOP_LIFT = 30;
export const HUD_BANNER_BLOCK_H = 114;
export const BATTLE_TOP_GAP = 20;
// 可攻击标准线：在原战斗区顶部边界下继续下移；怪物越过该线后才可被选中和伤害。
export const MONSTER_ENTRY_DROP = 160;
// 玩家最大生命随局内等级成长：每级 +8%，每满 5 级额外 +5%
export const HP_GROWTH_PER_LEVEL = 0.08;
export const HP_GROWTH_BONUS_PER_5 = 0.05;
// ===== 性能上限与对象池 =====
// 同屏小怪硬上限：任何倍速都受此约束
export const MOB_HARD_CAP = 80;
// 开局缓冲：前 3 档出怪间隔拉长、同屏上限压到约 25；第 4 档起线性回落，8 档完全恢复
export const EARLY_SPAWN_DIFF = 3;
export const EARLY_SPAWN_CAP = 25;
export const EARLY_SPAWN_INTERVAL_MULT = 2.5;
export const EARLY_SPAWN_RECOVER_DIFF = 8;
// 单帧补怪上限：常规档 4 只，避免一帧把同屏堆满
export const SPAWN_BURST_NORMAL = 4;
// 刀光活动上限：超高攻速/多刀光时丢最老的一道，其余节点回池复用
export const WAVE_ACTIVE_MAX = 128;
// 伤害飘字并发上限
export const FLOAT_MAX = 48;
// 血粒子并发上限
export const BLOOD_MAX = 120;
// 死亡动画并发上限：大招清屏/M 档集中死亡时只保留最近一批
export const DEATH_ANIM_MAX = 24;
// 遗物宝箱飘落并发上限
export const CHEST_MAX = 8;
// 升级技能宝箱：同屏最多 3 个，其余奖励排队，避免连续升级时铺满战场
export const SKILL_CHEST_MAX = 3;
// 小怪节点池上限（复用死亡后回收的怪物节点）
export const MOB_NODE_POOL_MAX = 80;

// ===== 普通小怪行为（复用现有图集，只靠色调/体型区分，不加新素材）=====
// 解锁难度统一读 GD.MOB_BEHAVIOR_DEFS 里的 minDiff（冲撞 5、射手 10、分裂 20）
// 每种行为在普通怪里的占比上限 25%
export const MOB_BEHAVIOR_CAP = 0.25;
// 色调：冲撞偏暖红、射手偏冷蓝、分裂偏绿；体型只做轻微差异
export const MOB_BEHAVIOR_TINT: Record<MobBehavior, string> = {
    charger: '#FFB49A', shooter: '#AFC6FF', splitter: '#A8F0B0',
};
export const MOB_BEHAVIOR_SCALE: Record<MobBehavior, number> = { charger: 1.08, shooter: 0.92, splitter: 1 };
// 冲撞兵：进 150px 预备 420ms（停步+压扁），随后 340ms 以 4.5 倍速冲刺，撞栅栏后停顿 650ms 回气
export const CHARGE_TRIGGER_DIST = 150;
export const CHARGE_WINDUP_MS = 420;
export const CHARGE_DASH_MS = 340;
export const CHARGE_DASH_SPEED = 4.5;
export const CHARGE_RECOVER_MS = 650;
// 远程射手：停在栅栏上方 92px，每 2000ms 吐一颗慢速弹丸
export const SHOOTER_STANDOFF = 92;
export const SHOOTER_INTERVAL_MS = 2000;
// 分裂体：死亡分裂 2 只，体积 62%、血量 32%，不再二次分裂
export const SPLIT_CHILD_SCALE = 0.62;
export const SPLIT_CHILD_HP = 0.32;
// 弹丸：慢速、可被刀光打掉、同屏最多 30 颗，节点全部走对象池
export const PROJ_SPEED = 240;
export const PROJ_HARD_CAP = 30;
export const PROJ_HIT_R = 26;
// 分离网格边长：不小于最大分离距离（最大体型约 173px，两两 minD≈156），
// 保证只查 3×3 相邻格也能覆盖原 O(n²) 版本会处理的所有配对
export const SEPARATE_CELL = 160;
// 纵向最小间距比例：横向重叠时补一点纵向错位，避免多怪完全叠在同一 y
export const SEPARATE_VERTICAL_RATIO = 0.12;
// 倍速：只加快怪物刷新与运动，不改变玩家技能、战斗计时和同屏上限
export const SPEED_TIERS = [1, 2, 3, 4, 5, 6, 7, 8];
export const SPEED_LABELS = ['×1', '×2', '×3', '×4', '×5', '×6', '×7', '×8'];
// 两侧暗黑边框宽度：怪物活动范围限制在这条通道内，永远不压边框
export const LANE_MARGIN = 30;

// 底部收边高度：比两侧 40px 风格边框更窄，不占太多屏高
export const BOTTOM_RAIL_H = 26;
// 底部战斗区基础上抬量；人物、血环和技能与属性面板的实际间距由 battleStageLift() 统一计算。
export const BATTLE_BOTTOM_LIFT = 28;

// 主角立绘高度：战斗内体型只比普通小怪大一点点（立绘留白少，数值需小于怪物节点尺寸）
export const HERO_HEIGHT = 100;
export const HERO_ART_BASE = 170; // 立绘原始基准高度
export const HERO_RATIO = HERO_HEIGHT / HERO_ART_BASE;
export const HERO_RING_R = Math.round(88 * HERO_RATIO); // 圆环半径：贴近头像呼吸光圈，不留白
export const HERO_RING_CY = Math.round(56 * HERO_RATIO); // 圆环圆心上移量（整体继续上移）
export const HERO_RING_LW_GLOW = Math.round(34 * HERO_RATIO); // 圆环辉光层线宽
export const HERO_RING_LW_MID = Math.round(20 * HERO_RATIO); // 圆环中层线宽
export const HERO_RING_LW_CORE = Math.max(6, Math.round(12 * HERO_RATIO)); // 圆环核心线宽

// 各皮肤立绘头部在图片中的纵向范围（0..1）：
// top/chin 用于计算缩放，hair 为实际最高发梢位置（定位头顶贴圆环内沿）
export const SKIN_HEAD_CROP: Record<string, { top: number; chin: number; hair: number }> = {
    default: { top: 0.055, chin: 0.25, hair: 0.098 },
    gapblade: { top: 0.12, chin: 0.29, hair: 0.135 },
    stormtongue: { top: 0.17, chin: 0.355, hair: 0.165 },
    bloodbind: { top: 0.18, chin: 0.35, hair: 0.155 },
    ashcrown: { top: 0.235, chin: 0.415, hair: 0.222 },
};

// 新普通小怪单帧 256×256，站立脚底基线约在 y=208（旧图集备用帧仍按此换算）

// 三套新小怪行走图：单帧 128×128，脚底距格底 8px（基线 y=120），内容高约 108。
// 老 goblin 图集内容高约 164/256=64%，这里用 0.76 缩放到同视觉高度。
export const MOB_ART_SCALE = 0.76;
// 脚底基线统一取自 mob_walk_4dir_batch2.json：16 套的 footY/cell 均为 0.96875
// （normal 124/128、elite 279/288、boss 465/480、super 744/768），
// 精灵中心需上移 (0.96875-0.5) 倍格高，脚底才正好落在节点原点。
export const MOB_FOOT_ANCHOR = 0.46875;
// 出怪按累计击杀分档：BOSS/超级档只保留 golem、dragon 两套高压怪；
// 其余首领图集文件保留（图鉴临时头像/后续首领形象用），但不再参与普通出怪
export const MOB_TIER_SETS: Record<string, string[]> = {
    normal: ['bogfin', 'gargoyle', 'embergrunt', 'gravewretch', 'cinderling', 'skel'],
    // 小BOSS：借用精英图集，体型/血量介于普通与精英之间，每波固定派一只当小队长
    mini: ['cinderwarlord', 'graveknight', 'molten', 'duskfang', 'rimebrute'],
    elite: ['cinderwarlord', 'graveknight', 'molten', 'duskfang', 'rimebrute'],
    boss: ['golem'],
    super: ['dragon'],
};
export const MOB_TIER_KILLS: Record<string, number> = { normal: 0, mini: 0, elite: 1000, boss: 2000, super: 3000 };
// 普通档按怪种固定外观，保持体型与速度的观感一致；其余普通图集按比例混入
export const MOB_NORMAL_BY_KIND: Record<string, string> = { normal: 'embergrunt', fast: 'bogfin', tank: 'gargoyle' };
// 普通档接入全部 6 套小怪图：35% 概率从整个普通池抽取，其余保持按怪种固定外观
export const MOB_NORMAL_EXTRA_RATE = 0.35;
// 档位权重：解锁后按权重抽取，保证普通档仍是主力
export const MOB_TIER_WEIGHT: Record<string, number> = { normal: 6, mini: 0, elite: 3, boss: 2, super: 1 };
// 档位体型倍率（只改切图尺寸，不改血量/速度逻辑）
export const MOB_TIER_SCALE: Record<string, number> = { normal: 1, mini: 1.08, elite: 1.15, boss: 1.28, super: 1.42 };
// 怪物外观开关：false 时优先播放 mob_* 行走帧；true 时恢复暗黑单帧立绘。
// 只影响表现，不影响刷新、属性、行为、碰撞与存档。
export const DARK_MOB_ART_ENABLED = false;
// 暗黑立绘的视觉高度：保持原档位的压迫感，但不把 2:3 竖图压进旧方形格。
export const DARK_MOB_HEIGHT: Record<string, number> = { normal: 82, mini: 100, elite: 112, boss: 145, super: 178 };
// 档位数值成长：与首领 8/32/120 的血量几何倍率对齐，普通怪走基础曲线
// 小BOSS = 3 倍血（普通 1 / 精英 8 之间下沉一档，保证每波都能快速打掉）
export const MOB_TIER_HP: Record<string, number> = { normal: 1, mini: 3, elite: 8, boss: 32, super: 120 };
// 攻击按 2 倍几何递增；移速不参与档位放大
export const MOB_TIER_ATK: Record<string, number> = { normal: 1, mini: 1.5, elite: 2, boss: 4, super: 8 };

// 图集缺图占位配色：BOSS/精英重画期间用几何身体兜底，按档位换色
export const PLACEHOLDER_BODY: Record<string, { body: string; line: string; eye: string }> = {
    normal: { body: '#333940', line: '#7A8792', eye: '#FFB347' },
    mini: { body: '#3A3128', line: '#D7B454', eye: '#FFD36B' },
    elite: { body: '#3B3122', line: '#C9A227', eye: '#FFD36B' },
    boss: { body: '#3A2418', line: '#FF8A3D', eye: '#FFE0A3' },
    big: { body: '#3A2418', line: '#FF8A3D', eye: '#FFE0A3' },
    super: { body: '#3A1512', line: '#FF3B2F', eye: '#FFD36B' },
};
// 临时首领头像的档位染色：精英不染，大 BOSS 轻橙，超级 BOSS 轻红
export const BOSS_TEMP_TINT: Record<string, string> = {
    elite: '#FFFFFF', big: '#FFD2B0', super: '#FFB3AD',
};

// 各皮肤刀光的原始亮弧方向与离心距离不同，分别校正到飞行前端
// 难度每 100 级切换一套战场底图与火星颜色
export const BG_THEMES = [
    { key: 'bg/battle', ember: '#FF6B35' },
    { key: 'bg/battle_cold', ember: '#8FC8FF' },
    { key: 'bg/battle_toxic', ember: '#9BFF6B' },
    { key: 'bg/battle_blood', ember: '#FF8BD0' },
    { key: 'bg/battle_gold', ember: '#FFD36B' },
];

// rotation = 该皮肤刀光贴图里弧口朝向（弧度，x 轴正向为 0，逆时针为正）。
// 飞行时 node.angle = 飞行方向 - 弧口朝向，保证弧口始终对准飞行方向。
export const SKIN_SLASH_ALIGN: Record<string, { rotation: number; offset: number }> = {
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

// BOSS 副本狂暴倒计时（秒）：从开局算起，超时即进入狂暴
export const DUNGEON_BOSS_ENRAGE_SEC = 300;
