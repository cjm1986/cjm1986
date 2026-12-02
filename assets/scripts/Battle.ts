import {
    BlockInputEvents, Color, EffectAsset, Graphics, Label, Mask, Material, Node, Sprite,
    SpriteFrame, UIOpacity, UITransform, view,
} from 'cc';
import * as GD from './GameData';
import {
    save, persist, recordTopRun, refreshSkinUnlocks, consumeResumeRun, AWAKEN_MAX,
} from './SaveData';
import { audioMgr } from './AudioMgr';
import { sliceAtlas } from './Atlas';
import {
    coverSprite, hex, mkLabel, mkNode, mkRect, mkSprite, setOpacity, tap,
} from './UIKit';

export interface BattleResult {
    kills: number;
    timeSec: number;
    gold: number;
    bestCombo: number;
    eliteKills: number;
    detail: string;
    // 本局结束瞬间的续战快照：结算界面「保存进度」直接写回存档
    snapshot: {
        active: boolean; time: number; diff: number; hp: number; level: number;
        xp: number; bricks: number; raw: number; credited: number; build: Record<string, number>;
    };
}

interface Monster {
    node: Node; sprite: Sprite; frames: SpriteFrame[];
    x: number; y: number; kind: string; tier: string;
    hp: number; maxHp: number; speed: number;
    bob: number; frameIdx: number; size: number; artSize: number; hitUntil: number;
}
type BossTier = 'elite' | 'big' | 'super';
interface Boss {
    node: Node; sprite: Sprite; frames: SpriteFrame[]; frameIdx: number;
    x: number; y: number; hp: number; maxHp: number; speed: number;
    color: string; elite: string; bob: number;
    tier: BossTier; name: string; size: number; milestone: number;
    bar: Node; barFill: Graphics; barLabel: Label; barW: number; barH: number;
}
interface BladeWave {
    node: Node; x: number; y: number; vx: number; vy: number; angle: number;
    life: number; pierce: number; bossDamage: number; damage: number;
    // 上一帧实际绘制位置：命中判定用扫掠线段，避免高速/掉帧时穿怪漏判
    prevDrawX: number; prevDrawY: number;
    hitMonsters: Set<Monster>; hitBosses: Set<Boss>;
}
interface Orb { node: Node; x: number; y: number; value: number; age: number; vanish: number; vanishDur: number; }
// 能量消失时的金色火星/碎片
interface Spark { x: number; y: number; vx: number; vy: number; life: number; maxLife: number; size: number; color: string; }
interface Chest { node: Node; x: number; y: number; age: number; tier: BossTier; }
interface FloatText { node: Node; x: number; y: number; life: number; maxLife: number; opacity: UIOpacity; }
interface Shock { node: Node; g: Graphics; r: number; maxR: number; life: number; maxLife: number; color: string; }
interface FxPulse {
    node: Node; life: number; maxLife: number; fromX: number; fromY: number;
}
// 原地死亡动画：播完图集里的死亡帧后淡出销毁，不做位移
interface DeathAnim {
    node: Node; sprite: Sprite; frames: SpriteFrame[];
    idx: number; timer: number; interval: number;
    elapsed: number; total: number; fadeDur: number;
    tilt: number; baseY: number; sink: number;
}
interface Blood { x: number; y: number; vx: number; vy: number; life: number; }

const K = 1.85; // 原版按 ~390px 宽手机画布设计，换算到 720 设计宽度
const GROUND_Y = 54; // 人物与数值行同高，圆环下沿贴在底部收边上方
// 两侧暗黑边框宽度：怪物活动范围限制在这条通道内，永远不压边框
const LANE_MARGIN = 30;
// 底部收边高度：比两侧 40px 风格边框更窄，不占太多屏高
const BOTTOM_RAIL_H = 26;

// 主角立绘高度：战斗内体型只比普通小怪大一点点（立绘留白少，数值需小于怪物节点尺寸）
const HERO_HEIGHT = 100;
const HERO_ART_BASE = 170; // 立绘原始基准高度
const HERO_RATIO = HERO_HEIGHT / HERO_ART_BASE;
const HERO_RING_R = Math.round(88 * HERO_RATIO); // 圆环半径：贴近头像呼吸光圈，不留白
const HERO_RING_CY = Math.round(56 * HERO_RATIO); // 圆环圆心上移量（整体继续上移）
const HERO_RING_LW_GLOW = Math.round(34 * HERO_RATIO); // 圆环辉光层线宽
const HERO_RING_LW_MID = Math.round(20 * HERO_RATIO); // 圆环中层线宽
const HERO_RING_LW_CORE = Math.max(6, Math.round(12 * HERO_RATIO)); // 圆环核心线宽

// 新普通小怪单帧 256×256，站立脚底基线约在 y=208（旧图集备用帧仍按此换算）

// 三套新小怪行走图：单帧 128×128，脚底距格底 8px（基线 y=120），内容高约 108。
// 老 goblin 图集内容高约 164/256=64%，这里用 0.76 缩放到同视觉高度。
const MOB_ART_SCALE = 0.76;
// 脚底基线统一取自 mob_walk_4dir_batch2.json：16 套的 footY/cell 均为 0.96875
// （normal 124/128、elite 279/288、boss 465/480、super 744/768），
// 精灵中心需上移 (0.96875-0.5) 倍格高，脚底才正好落在节点原点。
const MOB_FOOT_ANCHOR = 0.46875;
// 觉醒卡默认选择倒计时：到期自动选推荐位
const LEVELUP_AUTO_MS = 5000;
// 16 套怪物按累计击杀数分档出场：普通档常驻，精英/大BOSS/超级BOSS 依次解锁
const MOB_TIER_SETS: Record<string, string[]> = {
    normal: ['murloc', 'gargoyle', 'orcgrunt'],
    elite: ['orcwarlord', 'dk', 'molten', 'direwolf', 'frosttroll'],
    boss: ['pitlord', 'dreadlord', 'frostgiant', 'abom', 'golem'],
    super: ['dragon', 'void', 'titan'],
};
const MOB_TIER_KILLS: Record<string, number> = { normal: 0, elite: 1000, boss: 2000, super: 3000 };
// 普通档按怪种固定外观，保持体型与速度的观感一致
const MOB_NORMAL_BY_KIND: Record<string, string> = { normal: 'orcgrunt', fast: 'murloc', tank: 'gargoyle' };
// 档位权重：解锁后按权重抽取，保证普通档仍是主力
const MOB_TIER_WEIGHT: Record<string, number> = { normal: 6, elite: 3, boss: 2, super: 1 };
// 档位体型倍率（只改切图尺寸，不改血量/速度逻辑）
const MOB_TIER_SCALE: Record<string, number> = { normal: 1, elite: 1.15, boss: 1.28, super: 1.42 };
// 档位数值成长：与首领 8/32/120 的血量几何倍率对齐，普通怪走基础曲线
const MOB_TIER_HP: Record<string, number> = { normal: 1, elite: 8, boss: 32, super: 120 };
// 攻击按 2 倍几何递增；移速不参与档位放大
const MOB_TIER_ATK: Record<string, number> = { normal: 1, elite: 2, boss: 4, super: 8 };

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
    blademaster: { rotation: 0.402, offset: 18 }, // 弧口朝右偏上
    thrall: { rotation: -0.243, offset: 18 },     // 弧口朝右偏下
    grom: { rotation: 0.0, offset: 16 },          // 弧口朝正右
    warchief: { rotation: 2.417, offset: 18 },    // 弧口朝左上
};

export class Battle {
    private layer: Node;
    private bgLayer: Node;
    // 边框装饰层：位于背景之上、世界/技能特效之下
    private railLayer: Node;
    // 大招按钮专用底层：位于背景之上、世界/技能特效之下
    private ultBtnLayer: Node;
    private world: Node;
    private fxBack: Node;
    private waveLayer: Node;
    private monsterLayer: Node;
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
    private paused = false;
    private levelUpOpen = false;
    private ended = false;
    private levelUpChoices: GD.RunUpgradeDef[] = [];
    private levelUpChoiceAt = 0;
    private levelUpOverlay: Node | null = null;
    private levelUpCountdown: Label | null = null;
    private pauseOverlay: Node | null = null;

    private player = { x: 0, y: 0 };
    private worldW = 0;
    private worldH = 0;
    private cam = { x: 0, y: 0 };

    private monsters: Monster[] = [];
    private bosses: Boss[] = [];
    private bladeWaves: BladeWave[] = [];
    private orbs: Orb[] = [];
    private sparks: Spark[] = [];
    private chests: Chest[] = [];
    private floats: FloatText[] = [];
    private shocks: Shock[] = [];
    private fxPulses: FxPulse[] = [];
    private fxMat: Material | null = null;
    private deathAnims: DeathAnim[] = [];
    private bloods: Blood[] = [];

    private gruntFrames: SpriteFrame[] = [];
    private eliteFrames: Record<string, SpriteFrame[]> = {};
    private mobFrames: Record<string, SpriteFrame[]> = {};

    private bricks = 0;
    private combo = 0;
    private comboMult = 1;
    private lastHitAt = -99999;
    private surviveTime = 0;
    private difficulty = 0;
    private lastWaveIndex = 0;
    private spawnTimer = 0;
    private attackTimer = 0;
    private leechCounter = 0;
    private slowMotionUntil = -1;

    private playerHP = 100;
    private maxHPBonus = 0;
    private hpGrowthCounter = 0;
    private skinBonus: GD.SkinStats = GD.skinStats('default');
    private contactInvulnUntil = 0;

    private rage = 0;
    private rageMode = false;
    private rageTimeLeft = 0;
    // 狂暴结束后的怒气衰减窗口：期间怒气获取减半，避免高狂怒下永久续航
    private rageDecayUntil = -1;

    // 大招：刀光每命中一次 +1 能量，满 100 自动释放；低血量被围时强制提前释放
    private ultEnergy = 0;
    private ultPending = false;
    private ultCooldownUntil = 0;
    // 自动/手动释放：自动=满能量自动放，手动=玩家点按钮才放
    private ultAuto = true;
    // 广告激活开关（预留）：false=满足条件直接释放；true=能量满后需观看广告激活
    private ultAdEnabled = false;
    // 广告状态（预留）：idle 待激活 / requesting 请求中 / rewarded 已发放奖励
    private ultAdState: 'idle' | 'requesting' | 'rewarded' = 'idle';
    private _lastUltPct = -1;
    private _lastUltState = '';
    private _lastUltAuto: boolean | null = null;
    // 大招刀光：从人物位置直线飞出，撞到第一个目标即原地炸开；空场飞到射程尽头自然消散
    private ultShot: {
        node: Node; op: UIOpacity; x: number; y: number; vx: number; vy: number;
        fromX: number; fromY: number; traveled: number; maxDist: number;
        life: number; fade: number;
    } | null = null;
    // 命中后的局部炸开（放大渐隐）
    private ultBurst: { node: Node; op: UIOpacity; life: number; maxLife: number } | null = null;
    // 碎链熔断：锁链按充能点亮，释放时断链并短暂隐藏
    private ultChainBreakUntil = -1;
    private ultBreakParts: {
        x: number; y: number; vx: number; vy: number;
        rot: number; spin: number; life: number; maxLife: number; len: number;
    }[] = [];
    private ultBreakRings: {
        x: number; y: number; r: number; maxR: number; life: number; maxLife: number;
    }[] = [];
    private ultBreakBanner: {
        node: Node; op: UIOpacity; x: number; baseY: number; life: number; maxLife: number;
    } | null = null;
    private _lastUltChainBroken = false;

    private runLevel = 1;
    private runXP = 0;
    private pendingLevelUps = 0;
    private build: GD.RunBuild = { haste: 0, haste2: 0, leech: 0, leech2: 0, crit: 0, crit2: 0 };
    private runEnergyTotal = 0;
    // 本局累计觉醒点数：HUD 实时显示，击杀时同步计入存档，回牢笼逐条手动升级
    private runAwakenPoints = 0;
    private runSpecialKills = 0;
    private runEliteKills = 0;
    private runBestCombo = 0;
    private runRageKills = 0;
    // 真实击杀数：成就/排行榜/结算用它，bricks 只作军资计数，避免碎骨之握放大口径
    private runRawKills = 0;
    // 本局已入账军资（边打边入账，按差额补记，避免暂停/退出/切后台丢失）
    private runGoldCredited = 0;
    private snapAcc = 0;
    private goldSaveTimer = 0;

    private shake = 0;
    private avatarNode: Node | null = null;
    private avatarGlowOp: UIOpacity | null = null;
    private skillPulse = 0;
    private hudRefs: any = {};
    private saveTipNode: Node | null = null;

    constructor(
        root: Node,
        private assets: Record<string, SpriteFrame>,
        private onEnd: (r: BattleResult) => void,
        private onExit: () => void,
        private heroEffect: EffectAsset | null = null,
        private fxEffect: EffectAsset | null = null,
    ) {
        const vs = view.getVisibleSize();
        this.W = vs.width;
        this.H = vs.height;
        this.layer = mkNode(root, 'Battle', 0, 0, this.W, this.H);
        this.bgLayer = mkNode(this.layer, 'Bg', 0, 0, this.W, this.H);
        // 底部/两侧边框压在世界与技能特效之下，刀光可以从边框上沿通过
        this.railLayer = mkNode(this.layer, 'RailLayer', 0, 0, this.W, this.H);
        // 大招按钮压在世界与技能特效之下，刀光可以正常盖过按钮/锁链
        this.ultBtnLayer = mkNode(this.layer, 'UltBtnLayer', 0, 0, this.W, this.H);
        this.world = mkNode(this.layer, 'World', 0, 0, this.W, this.H);
        this.buildCave();
        this.fxBack = mkNode(this.world, 'FxBack');
        this.pickupLayer = mkNode(this.world, 'Pickups');
        this.waveLayer = mkNode(this.world, 'Waves');
        this.monsterLayer = mkNode(this.world, 'Monsters');
        this.bossLayer = mkNode(this.world, 'Bosses');
        // 底部链条牢笼栅栏：压在所有怪物之上，怪只能隔着栅栏攻击
        this.fenceNode = mkNode(this.world, 'Fence');
        this.fenceY = GROUND_Y + 58 * K;
        this.drawFence();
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
        for (const k of ['warrior', 'blademaster', 'thrall', 'grom', 'warchief']) {
            this.eliteFrames[k] = sliceAtlas(this.sf(`atlas/${k}`), 5, 4);
        }

        const skin = save.skins.selected;
        // 战斗内主角：干净圆形裁切的头像，技能释放时轻微脉动
        const AVATAR_D = 78;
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
        // 恢复各皮肤原始立绘：放大后取头部与肩胸，圆形裁切内构图
        const portrait = this.sf(`skin/${skin}`);
        const portraitRatio = portrait && portrait.rect.height > 0
            ? portrait.rect.width / portrait.rect.height : 0.75;
        const ah = Math.round(AVATAR_D * 1.46);
        this.playerSprite = mkSprite(avatar, portrait, 0, -Math.round(AVATAR_D * 0.18),
            ah * portraitRatio, ah);
        if (this.heroEffect) {
            const mat = new Material();
            mat.initialize({ effectName: this.heroEffect.name });
            this.playerSprite.customMaterial = mat;
        }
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

        // 切后台 / 关页面时自动写续战快照
        if (typeof document !== 'undefined') {
            document.addEventListener('visibilitychange', () => {
                if (document.hidden) { this.writeRunSnapshot(); persist(); }
            });
        }
        if (typeof window !== 'undefined') {
            window.addEventListener('pagehide', () => {
                this.writeRunSnapshot();
                persist();
            });
        }

        this.buildHud();
        this.startRun();
    }

    private sf(key: string): SpriteFrame | null {
        return this.assets[key] || null;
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
        // 固定底线生存：世界即屏幕，人物固定在底部中央，怪物统一从上方刷新
        this.worldW = this.W;
        this.worldH = this.H;
        this.skinBonus = GD.skinStats(save.skins.selected);
        this.player.x = this.W / 2;
        this.player.y = GROUND_Y;
        this.playerHP = this.playerMaxHP();
        this.updateCamera();
        this.playerNode.setPosition(this.player.x, this.player.y, 0);

        // 续战：恢复上一局的关键进度，怪物按当前难度重新刷
        const snap = consumeResumeRun() ? save.run : null;
        if (snap && snap.active && this.applyRunSnapshot(snap)) {
            for (let i = 0; i < 4; i++) this.spawnMonster('normal');
            this.drawRangeRing();
            this.refreshHud(true);
            audioMgr.play('ui');
            return;
        }
        save.run = null;
        // 新游戏只保留永久养成，局内进度全部从零开始，难度从 1 起步
        this.difficulty = 1;

        for (let i = 0; i < 6; i++) {
            // 开局怪也从屏幕上方视野外生成，再走下来
            this.spawnMonster('normal');
        }
        this.drawRangeRing();
        this.refreshHud(true);
        audioMgr.play('ui');
    }

    private applyRunSnapshot(s: any): boolean {
        try {
            this.surviveTime = Math.max(0, Number(s.time) || 0);
            this.difficulty = Math.max(Math.floor(this.surviveTime / 30), Number(s.diff) || 0);
            this.runLevel = Math.max(1, Math.min(999, Math.floor(Number(s.level) || 1)));
            this.runXP = Math.max(0, Number(s.xp) || 0);
            this.bricks = Math.max(0, Number(s.bricks) || 0);
            this.runRawKills = Math.max(0, Math.floor(Number(s.raw) || 0));
            this.runGoldCredited = Math.max(0, Number(s.credited) || 0);
            for (const it of GD.RUN_UPGRADES) {
                const v = Number(s.build && s.build[it.key]);
                (this.build as any)[it.key] = isFinite(v) ? Math.max(0, Math.min(it.maxLv, Math.floor(v))) : 0;
            }
            const maxHp = this.playerMaxHP();
            this.playerHP = Math.max(1, Math.min(maxHp, Number(s.hp) || maxHp));
            // 续战恢复难度后同步重绘背景，避免停留在初始石板路
            this.applyBgTheme();
            return true;
        } catch (e) {
            return false;
        }
    }

    // 写续战快照（定时 / 暂停 / 切后台 / 关页面）
    private writeRunSnapshot(): void {
        if (this.ended) return;
        save.run = {
            active: true,
            time: Math.max(0, this.surviveTime),
            diff: this.difficulty,
            hp: Math.max(1, this.playerHP),
            level: this.runLevel,
            xp: Math.max(0, this.runXP),
            bricks: Math.max(0, Math.floor(this.bricks)),
            raw: this.runRawKills,
            credited: Math.max(0, Math.floor(this.runGoldCredited)),
            build: { ...this.build } as any,
        };
    }

    private playerMaxHP(): number {
        return 100 + this.maxHPBonus + this.skinBonus.maxHp
            + GD.leechMaxHpBonus(this.build.leech)
            + GD.backwaterHpBonus(this.build.leech2)
            + GD.awakenHpBonus(this.awakenLv('leech2'));
    }

    // 牢笼「觉醒」：所有已升级的流派都会在本局生效
    private awakenLv(key: string): number {
        return save.awaken[key] || 0;
    }

    private drawRangeRing(): void {
        const t = this.clock;
        const pulse = 1 + Math.sin(t / 400) * 0.03;
        const range = GD.attackRangePx(save.upgrades) * (1 + this.skinBonus.range)
            * GD.critRangeMult(this.build.crit) * K * pulse;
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
        // 技能脉动：圆形头像轻微放大 + 金边光晕渐隐
        if (this.skillPulse > 0) {
            this.skillPulse = Math.max(0, this.skillPulse - dt * 3.2);
            const k = this.skillPulse * this.skillPulse;
            if (this.avatarNode) this.avatarNode.setScale(1 + k * 0.05, 1 + k * 0.05, 1);
            if (this.avatarGlowOp) this.avatarGlowOp.opacity = Math.round(110 * k);
        }
        this.updateEffects(dtMs);
        if (this.ended) return;

        // 定时写续战快照
        this.snapAcc += dtMs;
        if (this.snapAcc >= 2000) {
            this.snapAcc = 0;
            this.writeRunSnapshot();
            persist();
        }

        if (this.levelUpOpen) {
            if (this.levelUpCountdown && this.levelUpCountdown.isValid) {
                const remain = Math.max(0, Math.ceil((LEVELUP_AUTO_MS - (Date.now() - this.levelUpChoiceAt)) / 1000));
                this.levelUpCountdown.string =
                    `${remain} 秒后默认第 ${this.defaultLevelUpIndex() + 1} 项 · 点击卡片选择`;
            }
            if (Date.now() - this.levelUpChoiceAt >= LEVELUP_AUTO_MS) this.chooseRunUpgrade(this.defaultLevelUpIndex());
            return;
        }
        if (this.paused) return;

        const scale = this.clock < this.slowMotionUntil ? 0.3 : 1;
        const sdt = dtMs * scale;
        this.clock += sdt;

        this.surviveTime += sdt / 1000;
        const nextDiff = Math.floor(this.surviveTime / 30);
        if (nextDiff > this.difficulty) {
            this.difficulty = nextDiff;
            this.applyBgTheme();
            // 每档收尾首领：精英 / 大 BOSS / 超级 BOSS
            this.spawnClosingBoss(nextDiff);
        }
        this.updateWave();

        if (this.combo > 0 && this.clock - this.lastHitAt > GD.comboWindowMs(save.upgrades)) {
            this.combo = 0;
            this.comboMult = 1;
        }

        this.updateCamera();

        if (this.rageMode) {
            this.rageTimeLeft -= sdt;
            if (this.rageTimeLeft <= 0) {
                this.rageMode = false;
                this.rageTimeLeft = 0;
                this.rageDecayUntil = this.clock + 5000;
            }
        }

        // 固定站位生存：怪物从上方成批压下，刷怪节奏放缓并随难度加快
        const spawnInterval = 620 / (1 + this.difficulty * 0.08);
        this.spawnTimer += sdt;
        while (this.spawnTimer >= spawnInterval) {
            this.spawnTimer -= spawnInterval;
            if (this.monsters.length < 72) this.spawnMonster();
        }

        // 普攻即刀光：按攻速节奏发射一道基础刀光，伤害全部由刀光命中有结算
        const attackInterval = 360 / (1 + GD.hasteSpeedBonus(this.build.haste)
            + this.skinBonus.atkSpeed + GD.awakenHasteBonus(this.awakenLv('haste')));
        this.attackTimer += sdt;
        // 空场不积攒攻击次数：最多保留一次待发，避免目标出现时单帧连发
        if (!this.hasVisibleTarget()) this.attackTimer = Math.min(this.attackTimer, attackInterval);
        while (this.attackTimer >= attackInterval) {
            this.attackTimer -= attackInterval;
            this.fireBaseWave();
            if (this.ended) return;
        }

        // 刀波流派已移除：只保留基础普攻刀光

        this.updateBladeWaves(sdt);
        if (this.ended) return;
        this.flushUltimate();
        if (this.ended) return;
        this.updatePickups(sdt);
        if (this.ended) return;
        this.updateEnemies(sdt);

        this.playerNode.setPosition(this.player.x, this.player.y, 0);
        this.drawRangeRing();
        this.refreshHud();
        this.updateHudBreath();

        // 每 2 秒把本局军资差额写入存档，避免中途退出时收益丢失
        this.goldSaveTimer += sdt;
        if (this.goldSaveTimer >= 2000) {
            this.goldSaveTimer = 0;
            this.creditGoldProgress();
        }
    }

    private updateCamera(): void {
        // 生存模式镜头固定，世界坐标直接对应屏幕坐标；shake 映射为震屏像素偏移
        this.cam.x = this.W / 2;
        this.cam.y = this.H / 2;
        // 狂暴全屏放大期间保持强震屏，其余场景（首领出场/受击/旋风）系数减半，避免晃得过头
        const amp = this.shake * (this.fxPulses.length > 0 ? 6 : 3);
        const ox = amp > 0 ? (Math.random() * 2 - 1) * amp : 0;
        const oy = amp > 0 ? (Math.random() * 2 - 1) * amp : 0;
        this.world.setPosition(-this.cam.x + ox, -this.cam.y + oy, 0);
    }

    // ===== 波次 / 刷怪 =====
    private monsterHpForKind(kind: string): number {
        const t = GD.MONSTER_TYPES[kind] || GD.MONSTER_TYPES.normal;
        const baseHp = 1 + Math.floor(this.difficulty / 4);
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
        if (tier === 'normal') return { setId: MOB_NORMAL_BY_KIND[kind] || 'orcgrunt', tier };
        const pool = MOB_TIER_SETS[tier];
        return { setId: pool[Math.floor(Math.random() * pool.length)], tier };
    }

    // 生存模式：怪物只从视野上缘进入，不在屏幕外提前生成
    private spawnMonster(kind = this.chooseMonsterKind(), atY?: number): boolean {
        if (this.monsters.length >= 72) return false;
        if (!GD.MONSTER_TYPES[kind]) kind = 'normal';
        const type = GD.MONSTER_TYPES[kind];
        // 视口上缘（世界坐标 H）之外生成，再一路走进画面
        const y = atY !== undefined
            ? atY
            : this.H + 60 * K + Math.random() * 40 * K;

        const size = 96 * 0.78 * K * type.scale;
        // 出生点直接钳在通道内，从最外侧出生也碰不到边框
        const x = this.clampToLane(Math.random() * this.W, size);
        const node = mkNode(this.monsterLayer, 'M');
        // 按击杀档位选一套行走图；仅有行走帧，初始取朝下第 0 帧
        const art = this.pickMobSet(kind);
        const frames = this.mobFrames[art.setId] || [];
        // 血量按档位几何倍率放大；移速沿用怪种基础值，不随档位放大
        const hp = Math.max(1, Math.ceil(this.monsterHpForKind(kind) * (MOB_TIER_HP[art.tier] || 1)));
        const artSize = size * MOB_ART_SCALE * MOB_TIER_SCALE[art.tier];
        const frame = frames[0] || this.gruntFrames[8] || null;
        const sp = mkSprite(node, frame, 0, artSize * MOB_FOOT_ANCHOR, artSize, artSize);
        const m: Monster = {
            node, sprite: sp, frames, x, y, kind, tier: art.tier, hp, maxHp: hp,
            speed: (0.75 + Math.random() * 0.65) * type.speed,
            bob: Math.random() * Math.PI * 2, frameIdx: -1, size, artSize, hitUntil: 0,
        };
        this.monsters.push(m);
        node.setPosition(x, y, 0);
        return true;
    }

    private updateWave(): void {
        const waveIndex = Math.floor(this.surviveTime / 20);
        if (waveIndex <= this.lastWaveIndex) return;
        this.lastWaveIndex = waveIndex;
        const phase = waveIndex % GD.WAVE_NAMES.length;
        const count = Math.min(16, 8 + Math.floor(waveIndex / 4) * 2);
        for (let i = 0; i < count; i++) {
            const kind = phase === 0 ? 'normal'
                : phase === 3 ? this.chooseMonsterKind(waveIndex)
                    : (phase === 1 ? 'fast' : 'tank');
            if (!this.spawnMonster(kind)) break;
        }
        audioMgr.play('warn', 0.7);
    }

    private spawnBoss(tier: BossTier = 'elite'): void {
        const d = Math.max(0, this.difficulty);
        let type = GD.ELITE_TYPES[d % GD.ELITE_TYPES.length];
        let scale = 1;
        let hpMult = 8;
        let prefix = '精英';
        let labelColor = '#FFC857';
        let barW = 40 * K;
        let barH = 5 * K;
        let fontSize = 12;
        if (tier === 'big') {
            type = GD.ELITE_TYPES[(d + 2) % GD.ELITE_TYPES.length];
            scale = 1.22; hpMult = 32; prefix = '大BOSS'; labelColor = '#FF8A3D';
            barW = 56 * K; barH = 7 * K; fontSize = 13;
        } else if (tier === 'super') {
            type = GD.ELITE_TYPES[GD.ELITE_TYPES.length - 1];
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
        const x = this.clampToLane(Math.random() * this.W, dw);
        const shadow = mkNode(node, 'Shadow', 0, -58 * K * scale, 96 * scale, 20 * scale);
        const sg = shadow.addComponent(Graphics);
        sg.fillColor = hex('#000000', 115);
        sg.ellipse(0, 0, 52 * K * scale, 11 * K * scale);
        sg.fill();

        // 超级 BOSS 独立表现：身后红金双环光晕
        if (tier === 'super') {
            const aura = mkNode(node, 'Aura', 0, dh * 0.1, dw * 1.8, dw * 1.8);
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

        const frames = this.eliteFrames[type.key] || [];
        const sp = mkSprite(node, frames[0] || null, 0, dw * 0.2, dw, dh);

        // 血条：尺寸随级别放大，位置贴近头顶上方
        const barY = this.bossBarOffset(dw);
        const bar = mkNode(this.barLayer, 'BBar', x, y + barY, barW + 16 * K, barH + 16 * K);
        mkRect(bar, '#060608', 0, 0, barW + 16 * K, barH + 16 * K, 199);
        mkRect(bar, '#333333', 0, 0, barW, barH, 255);
        const barFill = mkNode(bar, 'Fill', 0, 0, barW, barH).addComponent(Graphics);
        const border = mkNode(bar, 'Border').addComponent(Graphics);
        border.strokeColor = hex(labelColor);
        border.lineWidth = (tier === 'super' ? 2 : 1) * K;
        border.rect(-barW / 2, -barH / 2, barW, barH);
        border.stroke();
        const barLabel = mkLabel(bar, `${prefix} · ${type.name}`, Math.round(fontSize * K),
            labelColor, 0, 12 * K, 320, 28 * K, { bold: true });

        const b: Boss = {
            node, sprite: sp, frames, frameIdx: -1, x, y, hp, maxHp: hp,
            speed: tier === 'super' ? 0.34 : 0.45,
            color: type.color, elite: type.key, bob: Math.random() * Math.PI * 2,
            tier, name: type.name, size: dw,
            milestone: tier === 'super' ? Math.max(100, Math.ceil(d / 100) * 100) : 0,
            bar, barFill, barLabel, barW, barH,
        };
        this.bosses.push(b);
        this.redrawBossBar(b);
        node.setPosition(x, y, 0);
        this.shake = Math.max(this.shake, tier === 'super' ? 2.2 : tier === 'big' ? 1.6 : 1.1);
        audioMgr.play('warn', 1);
    }

    // 每个难度收尾出一只首领：100 的倍数超级 BOSS、10 的倍数大 BOSS，其余精英，撞车取更高一级
    private spawnClosingBoss(level: number): void {
        if (level <= 0) return;
        const tier: BossTier = level % 100 === 0 ? 'super' : level % 10 === 0 ? 'big' : 'elite';
        this.spawnBoss(tier);
    }

    // 首领血条相对脚底节点的垂直偏移：贴图中心 + 半高 + 一点间距
    private bossBarOffset(dw: number): number {
        return dw * 0.2 + (dw * 320 / 338) / 2 + 14 * K;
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
        const bottom = m.y - m.size * 0.22; // 贴图中心在节点上方 0.28 尺寸，底边再减半个高度
        const halfW = m.size * 0.5;
        return bottom < this.H - 214 && m.x + halfW > 0 && m.x - halfW < this.W;
    }

    private isBossVisible(b: Boss): boolean {
        const dw = b.size;
        const bottom = b.y + dw * 0.2 - (dw * 320 / 338) / 2;
        return bottom < this.H - 320 && b.x + dw / 2 > 0 && b.x - dw / 2 < this.W;
    }

    // 场上是否有已进入可视区域的目标（没有就不放技能）
    private hasVisibleTarget(): boolean {
        for (const m of this.monsters) if (this.isMonsterVisible(m)) return true;
        for (const b of this.bosses) if (this.isBossVisible(b)) return true;
        return false;
    }

    // 目标优先级：距离人物最近优先；距离接近时血量更低优先
    private nearestTargets(cx: number, cy: number, limit = 8): (Monster | Boss)[] {
        const all: (Monster | Boss)[] = [];
        for (const m of this.monsters) if (this.isMonsterVisible(m)) all.push(m);
        for (const b of this.bosses) if (this.isBossVisible(b)) all.push(b);
        all.sort((a, b) => {
            const da = (a.x - cx) ** 2 + (a.y - cy) ** 2;
            const db = (b.x - cx) ** 2 + (b.y - cy) ** 2;
            if (Math.abs(da - db) > 25) return da - db;
            return a.hp - b.hp;
        });
        return all.slice(0, limit);
    }

    // 普攻刀光：按攻击节奏发射一道，优先锁最近的可视目标，吃暴击
    private fireBaseWave(): void {
        const cx = this.player.x, originY = this.player.y + 70;
        const critRate = Math.min(0.95, GD.critChance(this.build.crit) + this.skinBonus.critChance
            + GD.awakenCritChance(this.awakenLv('crit')));
        const isCrit = critRate > 0 && Math.random() < critRate;
        const nearest = this.nearestTargets(cx, originY, 1)[0] || null;
        let aim = Math.PI / 2;
        if (nearest) {
            const dx = nearest.x - cx, dy = nearest.y - originY;
            if (Math.abs(dx) + Math.abs(dy) > 1) aim = Math.atan2(dy, dx);
        }
        this.fireWave(aim, isCrit ? this.critDamageNow() : 1, 1,
            isCrit ? this.critBossDamageNow() : 1, 0);
        audioMgr.play('slash', 0.5, 30);
    }

    // 发射一道刀气（speedBonus=0 时用标准飞行速度）
    private fireWave(angle: number, damage: number, pierce: number, bossDamage: number, speedBonus: number, noExtra = false): void {
        this.skillPulse = 1;
        // 皮肤穿透加成作用于所有刀光（基础刀光与流派齐射）
        pierce += this.skinBonus.pierce;
        const node = mkNode(this.waveLayer, 'Wave');
        // 原版刀波绘制尺寸 88（390px 画布），按 K 换算约 163；此处整体缩到 70 让刀光更轻巧
        const sp = mkSprite(node, this.sf(`fx/${save.skins.selected}_slash`), 0, 0, 70 * K, 70 * K);
        if (this.fxMat) sp.customMaterial = this.fxMat;
        sp.color = hex('#FFFFFF', 230);
        const ox = Math.cos(angle) * 26 * K;
        const oy = Math.sin(angle) * 26 * K;
        const x = this.player.x + ox;
        const y = this.player.y + 70 + oy;
        node.setPosition(x, y, 0);
        const speed = (900 + speedBonus) * K * (1 + this.skinBonus.waveSpeed);
        // 刀光射程与范围指示圈同步受「战斗饥渴」、皮肤范围、暴击范围加成影响
        const rangeMult = GD.attackRangeMult(save.upgrades) * (1 + this.skinBonus.range) * GD.critRangeMult(this.build.crit);
        const align = SKIN_SLASH_ALIGN[save.skins.selected] || SKIN_SLASH_ALIGN.default;
        this.bladeWaves.push({
            node, x, y,
            vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
            angle, life: Math.round(1000 * rangeMult), pierce, bossDamage,
            prevDrawX: x - Math.cos(angle) * align.offset * K,
            prevDrawY: y - Math.sin(angle) * align.offset * K,
            damage, hitMonsters: new Set(), hitBosses: new Set(),
        });
        // 残影连击：按概率追加一道小幅偏移的刀光，只补一层，避免递归放大
        if (!noExtra && Math.random() < Math.min(1,
            GD.extraShotChance(this.build.haste2) + GD.awakenExtraShotChance(this.awakenLv('haste2')))) {
            this.fireWave(
                angle + (Math.random() - 0.5) * 0.18,
                damage, pierce - this.skinBonus.pierce, bossDamage, speedBonus, true,
            );
        }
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
        const maxY = this.cam.y + this.H / 2 + margin;
        const align = SKIN_SLASH_ALIGN[save.skins.selected] || SKIN_SLASH_ALIGN.default;
        for (let i = this.bladeWaves.length - 1; i >= 0; i--) {
            const w = this.bladeWaves[i];
            w.x += w.vx * dtMs / 1000;
            w.y += w.vy * dtMs / 1000;
            const drawX = w.x - Math.cos(w.angle) * align.offset * K;
            const drawY = w.y - Math.sin(w.angle) * align.offset * K;
            w.node.setPosition(drawX, drawY, 0);
            // align.rotation 是贴图弧口（凹面）朝向；刀锋（凸面）与弧口相反，
            // 因此再转 180°，保证凸面朝飞行方向、凹口朝向人物侧
            w.node.angle = (w.angle - align.rotation + Math.PI) * 180 / Math.PI;
            for (let j = this.monsters.length - 1; j >= 0 && w.life > 0; j--) {
                const m = this.monsters[j];
                if (w.hitMonsters.has(m)) continue;
                if (!this.isMonsterVisible(m)) continue;
                // 以刀光飞行轨迹（上一帧→当前帧）做扫掠判定，半径收紧到刀身边缘，避免隔空掉血
                if (Battle.segDist2(m.x, m.y, w.prevDrawX, w.prevDrawY, drawX, drawY) <= (24 * K) ** 2) {
                    w.hitMonsters.add(m);
                    killed += this.damageMonsterAt(j, w.damage);
                    this.addUltEnergy(1);
                    w.pierce--;
                    if (w.pierce <= 0) w.life = 0;
                }
            }
            for (let j = this.bosses.length - 1; j >= 0 && w.life > 0; j--) {
                const b = this.bosses[j];
                if (w.hitBosses.has(b)) continue;
                if (!this.isBossVisible(b)) continue;
                if (Battle.segDist2(b.x, b.y, w.prevDrawX, w.prevDrawY, drawX, drawY) <= (46 * K) ** 2) {
                    w.hitBosses.add(b);
                    bossKilled += this.damageBossAt(j, w.bossDamage);
                    this.addUltEnergy(1);
                }
            }
            w.prevDrawX = drawX;
            w.prevDrawY = drawY;
            if (w.life <= 0 || w.x < minX || w.x > maxX || w.y < minY || w.y > maxY) {
                w.node.destroy();
                this.bladeWaves.splice(i, 1);
            }
        }
        if (killed + bossKilled > 0) {
            this.registerKill(killed + bossKilled);
            this.rewardRunKills(killed, bossKilled);
            this.checkDeath();
        }
    }

    // 处决印记：按首领与残血目标给刀光增伤
    private runDamageMult(targetHp?: number, targetMaxHp?: number, isBoss = false): number {
        let mult = 1;
        if (isBoss || (targetHp !== undefined && targetMaxHp !== undefined && targetHp <= targetMaxHp * 0.3)) {
            mult *= 1 + GD.executeDamageBonus(this.build.crit2) + GD.awakenExecuteBonus(this.awakenLv('crit2'));
        }
        return mult;
    }

    private damageMonsterAt(index: number, damage: number): number {
        const m = this.monsters[index];
        if (!m) return 0;
        // 觉醒增伤 × 狂暴 1.5 倍伤害，统一取整保证伤害飘字可读
        damage = Math.max(1, Math.round(damage * this.runDamageMult(m.hp, m.maxHp) * (this.rageMode ? 1.5 : 1)));
        m.hp -= damage;
        // 小怪不显示血条：受击帧 + 伤害飘字，不额外叠加闪白
        m.hitUntil = this.clock + 240;
        if (damage > 0) this.spawnFloat(`-${GD.formatNum(damage)}`, m.x, m.y + m.size * 0.42, '#FFE066', 0.75, 480);
        if (m.hp <= 0) {
            this.killMonsterAt(index);
            return 1;
        }
        return 0;
    }

    private killMonsterAt(index: number): void {
        const m = this.monsters[index];
        if (!m) return;
        if (m.kind && m.kind !== 'normal') this.runSpecialKills++;
        // 三套新图集没有死亡段：倒放行走帧 + 淡出兜住，怪不会凭空消失
        const deathFrames = m.frames.length >= 3
            ? [m.frames[2], m.frames[1], m.frames[0]]
            : this.gruntFrames.slice(32, 40);
        this.playDeathAnim(m.node, m.sprite, deathFrames, 90, 160);
        for (let j = 0; j < 6; j++) {
            this.bloods.push({
                x: m.x, y: m.y,
                vx: (Math.random() - 0.5) * 5,
                vy: -Math.random() * 4 - 1,
                life: 600,
            });
        }
        // 觉醒点按击杀直接累积（普通/快速 1，重甲 3），不再依赖拾取
        const xp = (GD.MONSTER_TYPES[m.kind] || GD.MONSTER_TYPES.normal).xp;
        this.addEnergy(xp);
        this.orbs.push({ node: this.makeOrb(m.x, m.y), x: m.x, y: m.y, value: xp, age: 0, vanish: 0, vanishDur: 0 });
        this.monsters.splice(index, 1);
    }

    // 死亡动画：原地播放指定帧，播完淡出销毁；精英可额外缓慢倒向一侧
    private playDeathAnim(
        node: Node, sprite: Sprite, frames: SpriteFrame[],
        interval: number, fadeDur: number, tilt = 0, sink = 0,
    ): void {
        const list = frames.filter(f => !!f);
        if (list.length > 0) sprite.spriteFrame = list[0];
        this.deathAnims.push({
            node, sprite, frames: list, idx: 0, timer: 0, interval,
            elapsed: 0, total: interval * list.length + fadeDur, fadeDur,
            tilt, baseY: sprite.node.position.y, sink,
        });
    }

    private damageBossAt(index: number, damage: number): number {
        const b = this.bosses[index];
        if (!b) return 0;
        // 与小怪同一规则：觉醒增伤（首领必吃处决）× 狂暴 1.5 倍伤害
        damage = Math.max(1, Math.round(damage * this.runDamageMult(undefined, undefined, true) * (this.rageMode ? 1.5 : 1)));
        b.hp -= damage;
        this.redrawBossBar(b);
        if (b.hp > 0) return 0;
        this.runEliteKills++;
        const type = GD.ELITE_TYPES.find(t => t.key === b.elite) || GD.ELITE_TYPES[0];
        // 精英 / BOSS 按更高权重给觉醒点
        this.addEnergy(b.tier === 'super' ? 40 : b.tier === 'big' ? 20 : 10);
        this.bricks += 50;
        this.spawnFloat(`${type.name}击杀！+50`, b.x, b.y + 60, '#FFC857', 1.5, 1500);
        this.spawnShock(b.x, b.y, 300, '#FFC857', 600);
        // 宝箱：仅精英/大 BOSS/超级 BOSS 按级别概率掉落，越高级概率与品质越高
        const dropChance = b.tier === 'super' ? 1 : b.tier === 'big' ? 0.7 : 0.35;
        if (Math.random() < dropChance) {
            this.chests.push({
                node: this.makeChest(b.x, b.y, b.tier),
                x: b.x, y: b.y, age: 0, tier: b.tier,
            });
        }
        // 精英图集 5×4 没有独立死亡行，用末段 5 帧放慢播放，并缓慢倒向一侧后淡出
        const tiltDir = b.sprite.node.scale.x < 0 ? 1 : -1;
        this.playDeathAnim(b.node, b.sprite, b.frames.slice(15, 20), 150, 320, tiltDir * 72, 30);
        for (let j = 0; j < 20; j++) {
            this.bloods.push({
                x: b.x, y: b.y,
                vx: (Math.random() - 0.5) * 10,
                vy: -Math.random() * 8 - 2,
                life: 900,
            });
        }
        if (b.bar && b.bar.isValid) b.bar.destroy();
        this.bosses.splice(index, 1);
        // 超级 BOSS 被清掉即视为通关该百档，非阻塞提醒存档
        if (b.tier === 'super' && b.milestone > 0) this.showSaveTip(b.milestone);
        return 1;
    }

    // 通关百档里程碑：窄条提示，只提醒暂停回主界面保存，不暂停战斗，10 秒自动收起
    private showSaveTip(milestone: number): void {
        if (this.saveTipNode && this.saveTipNode.isValid) this.saveTipNode.destroy();
        const node = mkNode(this.hud, 'SaveTip', 0, -this.H / 2 + 430, 380, 150);
        this.saveTipNode = node;
        mkRect(node, '#0B0907', 0, -2, 372, 142, 232, 14, '#FFC857', 2);
        mkLabel(node, `已通关第 ${milestone} 档`, 18, '#FFC857', 0, 44, 340, 28, { bold: true });
        mkLabel(node, '建议暂停后返回主界面', 12, '#C9BEB0', 0, 16, 340, 20);
        mkLabel(node, '在主界面保存当前进度', 12, '#C9BEB0', 0, -4, 340, 20);
        const btn = mkRect(node, '#FFC857', 0, -42, 120, 36, 255, 12);
        mkLabel(btn, '知道了', 13, '#1A1206', 0, 0, 120, 32, { bold: true });
        const close = mkLabel(node, '×', 20, '#9A8F80', 170, 52, 40, 40);
        tap(close.node, () => { if (node.isValid) node.destroy(); });
        tap(btn, () => { audioMgr.play('ui', 0.6); if (node.isValid) node.destroy(); });
        audioMgr.play('ui', 0.7);
        setTimeout(() => { if (node.isValid) node.destroy(); }, 10000);
    }

    // ===== 击杀结算 / 连击 / 怒气 =====
    private registerKill(count: number): void {
        if (this.clock - this.lastHitAt <= GD.comboWindowMs(save.upgrades)) this.combo += count;
        else this.combo = count;
        this.lastHitAt = this.clock;
        const prev = this.comboMult;
        if (this.combo >= 30) this.comboMult = 5;
        else if (this.combo >= 15) this.comboMult = 3;
        else if (this.combo >= 5) this.comboMult = 2;
        else this.comboMult = 1;
        if (this.comboMult > prev) {
            audioMgr.play(this.comboMult >= 5 ? 'combo5' : (this.comboMult === 3 ? 'combo3' : 'combo2'), 0.8);
            // 慢动作只在倍率升档瞬间触发一次，不能每次击杀都续，否则高连击时永久 0.3 倍速
            if (this.comboMult >= 3) this.slowMotionUntil = this.clock + 200;
        }
        const finalCount = count * GD.killValue(save.upgrades);
        this.bricks += finalCount;
        this.runRawKills += count;
        if (this.rageMode) this.runRageKills += count;
        if (this.combo > this.runBestCombo) this.runBestCombo = this.combo;
        save.totalKills += count;
        if (this.combo > save.bestCombo) save.bestCombo = this.combo;
        audioMgr.play('kill', 0.6, 50);
        if (!this.rageMode) this.addRage(count);
    }

    private addRage(count: number): void {
        const gain = count * GD.ragePerKill(save.upgrades);
        // 狂暴刚结束的 5 秒内怒气获取减半，给狂暴留出真实的真空期
        this.rage = Math.min(100, this.rage + gain * (this.clock < this.rageDecayUntil ? 0.5 : 1));
        if (this.rage >= 100) this.activateRage();
    }

    private rageDurationTotalMs(): number {
        return GD.rageDurationMs(save.upgrades);
    }

    // 灭杀流派：暴击伤害与首领暴击倍率
    private critDamageNow(): number {
        return GD.critDamage(this.build.crit) + GD.awakenCritDamage(this.awakenLv('crit'));
    }

    private critBossDamageNow(): number {
        return GD.critBossDamage(this.build.crit) + GD.awakenCritDamage(this.awakenLv('crit'));
    }

    private activateRage(): void {
        this.rageMode = true;
        if (!save.ragedOnce) {
            save.ragedOnce = true;
            persist();
        }
        this.rageTimeLeft = this.rageDurationTotalMs();
        this.rage = 0;
        // 开启狂暴回复最大生命 10%，与吸血的高频小回区分定位
        this.playerHP = Math.min(this.playerMaxHP(), this.playerHP + Math.max(1, Math.round(this.playerMaxHP() * 0.1)));
        audioMgr.play('rage', 1);
        this.shout('狂暴开始', 3.5);
        // 不闪屏：只让人物头像短暂亮一下，配合狂暴贴图与地面冲击波
        this.skillPulse = 1;
        // 4.2 秒：约 1.9 秒飞到位，随后 2 秒以上缓慢渐隐
        this.spawnFxPulse(4200);
    }

    // 狂暴放出：取当前皮肤对应的 fx_rage 贴图，从人物脚下飞向场景中上方，飞行中放大，到位渐隐
    private spawnFxPulse(life: number): void {
        const sf = this.sf(`fx/${save.skins.selected}_rage`) || this.sf('fx/default_rage');
        if (!sf) return;
        const p = this.playerNode.getPosition();
        const a = this.avatarNode ? this.avatarNode.getPosition() : { x: 0, y: 0 };
        const fromX = p.x + a.x;
        const fromY = p.y + a.y;
        const d = 220 * K;
        const node = mkNode(this.skillFxLayer, 'RagePulse', fromX, fromY, d, d);
        const sp = mkSprite(node, sf, 0, 0, d, d);
        if (this.fxMat) sp.customMaterial = this.fxMat;
        sp.color = hex('#FFFFFF', 255);
        setOpacity(node, 235);
        this.fxPulses.push({ node, life, maxLife: life, fromX, fromY });
    }

    // 刀光命中积攒终极能量：每命中 1 次 +4（约 25 次命中充满），满 100 在本帧刀光结算后自动释放
    private addUltEnergy(n: number): void {
        this.ultEnergy = Math.min(100, this.ultEnergy + n * 4);
        if (this.ultEnergy >= 100) this.ultPending = true;
    }

    private flushUltimate(): void {
        if (!this.ultPending) return;
        // 手动模式：能量满后保持待命，等玩家点按钮再释放
        if (!this.ultAuto) return;
        // 广告激活模式：不自动释放，必须由玩家看广告后手动释放
        if (this.ultAdEnabled) return;
        this.castUltimate(false);
        if (this.ultEnergy < 100) this.ultPending = false;
    }

    // 大招：从人物位置放出刀光，沿直线飞行，命中第一个目标后原地炸开
    private castUltimate(forced: boolean): void {
        if (this.clock < this.ultCooldownUntil) return;
        this.ultCooldownUntil = this.clock + 4000;
        this.ultEnergy = 0;
        // 每次释放都消耗一次广告激活资格，下一次充能重新走广告流程
        this.ultAdState = 'idle';
        this.breakUltChain();
        audioMgr.play('rage', 1);
        this.shout(forced ? '绝境·大招' : '大招', 3);
        this.spawnUltShot();
    }

    // 大招刀光：锁定最近目标的方向直线飞出；空场朝正上方飞，射程尽头淡出
    private spawnUltShot(): void {
        if (this.ultShot) { this.ultShot.node.destroy(); this.ultShot = null; }
        if (this.ultBurst) { this.ultBurst.node.destroy(); this.ultBurst = null; }
        const sf = this.sf(`fx/${save.skins.selected}_ultimate`) || this.sf('fx/default_ultimate');
        const p = this.playerNode.getPosition();
        const a = this.avatarNode ? this.avatarNode.getPosition() : { x: 0, y: 0 };
        const fromX = p.x + a.x;
        const fromY = p.y + a.y;
        let tx = fromX, ty = fromY + this.H;
        let best = Infinity;
        for (const m of this.monsters) {
            if (!this.isMonsterVisible(m)) continue;
            const d = (m.x - fromX) ** 2 + (m.y - fromY) ** 2;
            if (d < best) { best = d; tx = m.x; ty = m.y; }
        }
        for (const b of this.bosses) {
            if (!this.isBossVisible(b)) continue;
            const d = (b.x - fromX) ** 2 + (b.y - fromY) ** 2;
            if (d < best) { best = d; tx = b.x; ty = b.y; }
        }
        let dx = tx - fromX, dy = ty - fromY;
        const len = Math.sqrt(dx * dx + dy * dy);
        if (len < 1 || dy <= 0) { dx = 0; dy = 1; } else { dx /= len; dy /= len; }
        const d = 150 * K;
        const node = mkNode(this.skillFxLayer, 'UltShot', fromX, fromY, d, d);
        if (sf) {
            const sp = mkSprite(node, sf, 0, 0, d, d);
            if (this.fxMat) sp.customMaterial = this.fxMat;
            sp.node.angle = this.ultFlightAngle(dx, dy);
        }
        const op = setOpacity(node, 220);
        const speed = 950 * K;
        this.ultShot = {
            node, op, x: fromX, y: fromY, vx: dx * speed, vy: dy * speed,
            fromX, fromY, traveled: 0, maxDist: Math.max(this.H, this.W) * 1.05,
            life: 1400, fade: 0,
        };
    }

    // 刀尖朝向飞行方向（ultSpriteAngle 已把各皮肤校准到刀尖朝上）
    private ultFlightAngle(dx: number, dy: number): number {
        return Math.atan2(dy, dx) * 180 / Math.PI - 90 + this.ultSpriteAngle();
    }

    // 各皮肤终极图固有朝向不同，逐张校准到「刀尖朝上、手柄朝下」的竖直姿态
    private ultSpriteAngle(): number {
        const map: Record<string, number> = {
            default: 180,      // 原图刀尖朝下，转 180
            blademaster: -151, // 原图刀尖朝左下约 29°
            thrall: -135,      // 原图锤头朝左下
            grom: -130,        // 原图刃尖朝左下
            warchief: -152,    // 原图刀尖朝左下约 28°
        };
        return map[save.skins.selected] ?? 180;
    }

    // 命中炸开：在撞击点放大刀光并渐隐，同时按刀光轨迹结算范围伤害
    private burstUltimate(x: number, y: number, fromX: number, fromY: number): void {
        if (this.ultBurst) { this.ultBurst.node.destroy(); this.ultBurst = null; }
        const sf = this.sf(`fx/${save.skins.selected}_ultimate`) || this.sf('fx/default_ultimate');
        const size = 210 * K;
        const node = mkNode(this.skillFxLayer, 'UltBurst', x, y, size, size);
        if (sf) {
            const sp = mkSprite(node, sf, 0, 0, size, size);
            if (this.fxMat) sp.customMaterial = this.fxMat;
            sp.node.angle = this.ultFlightAngle(x - fromX, y - fromY);
        }
        const op = setOpacity(node, 235);
        this.ultBurst = { node, op, life: 620, maxLife: 620 };
        this.shake = Math.max(this.shake, 2.2);
        this.spawnShock(x, y, 190 * K, '#FFC857', 520);
        this.spawnShock(x, y, 100 * K, '#FFF3C4', 380);
        for (let i = 0; i < 16; i++) {
            const a = Math.random() * Math.PI * 2;
            const sp = 2.5 + Math.random() * 4.5;
            this.sparks.push({
                x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
                life: 360 + Math.random() * 260, maxLife: 620,
                size: (2 + Math.random() * 3) * K, color: '#FFD36B',
            });
        }
        this.settleUltDamageAt(x, y, fromX, fromY);
    }

    // 伤害沿用原大招规则：普通怪直接击杀，精英/首领压到 25% 血并触发重创
    private settleUltDamageAt(x: number, y: number, fromX: number, fromY: number): void {
        const r2 = (200 * K) ** 2;
        let killed = 0;
        for (let i = this.monsters.length - 1; i >= 0; i--) {
            const m = this.monsters[i];
            if (Battle.segDist2(m.x, m.y, fromX, fromY, x, y) > r2) continue;
            if (m.tier === 'normal') {
                this.killMonsterAt(i);
                killed++;
            } else {
                m.hp = Math.max(1, Math.ceil(m.hp * 0.25));
                m.hitUntil = this.clock + 240;
                this.spawnFloat('重创', m.x, m.y + m.size * 0.5, '#FFC857', 1, 700);
            }
        }
        for (const b of this.bosses) {
            if (Battle.segDist2(b.x, b.y, fromX, fromY, x, y) > r2) continue;
            const hp = Math.max(1, Math.ceil(b.maxHp * 0.25));
            if (hp < b.hp) {
                b.hp = hp;
                this.redrawBossBar(b);
            }
            this.spawnFloat('重创', b.x, b.y + b.size * 0.5, '#FFC857', 1.1, 800);
            this.spawnFloat('断链', b.x, b.y + b.size * 0.42 + 18, '#FFF3C4', 1.35, 1400, this.skillFxLayer);
        }
        if (killed > 0) {
            this.registerKill(killed);
            this.rewardRunKills(killed, 0);
            this.checkDeath();
        }
    }

    // 飞行推进 + 本帧路径扫掠判定；命中即炸开，未命中飞到尽头淡出
    private updateUltShot(dtMs: number): void {
        const u = this.ultShot;
        if (!u || this.paused || this.levelUpOpen || this.ended) return;
        if (u.fade > 0) {
            u.fade -= dtMs;
            u.op.opacity = Math.max(0, Math.round(220 * Math.max(0, u.fade) / 220));
            if (u.fade <= 0) {
                u.node.destroy();
                this.ultShot = null;
            }
            return;
        }
        u.life -= dtMs;
        const nx = u.x + u.vx * dtMs / 1000;
        const ny = u.y + u.vy * dtMs / 1000;
        // 用上一帧位置→当前位置的线段做扫掠，怪物移动快或掉帧也不会穿过去漏判
        let hitT = Infinity;
        const bodyR = 28 * K;
        for (const m of this.monsters) {
            if (!this.isMonsterVisible(m)) continue;
            const t = Battle.segCircleT(m.x, m.y, u.x, u.y, nx, ny, m.size * 0.5 + bodyR);
            if (t >= 0 && t < hitT) hitT = t;
        }
        for (const b of this.bosses) {
            if (!this.isBossVisible(b)) continue;
            const t = Battle.segCircleT(b.x, b.y, u.x, u.y, nx, ny, b.size * 0.5 + bodyR);
            if (t >= 0 && t < hitT) hitT = t;
        }
        if (hitT < Infinity) {
            const ix = u.x + (nx - u.x) * hitT;
            const iy = u.y + (ny - u.y) * hitT;
            u.node.destroy();
            this.ultShot = null;
            this.burstUltimate(ix, iy, u.fromX, u.fromY);
            return;
        }
        const step = Math.sqrt((nx - u.x) ** 2 + (ny - u.y) ** 2);
        u.x = nx;
        u.y = ny;
        u.traveled += step;
        u.node.setPosition(nx, ny, 0);
        if (u.traveled >= u.maxDist || u.life <= 0
            || ny > this.H + 120 || ny < -120 || nx < -120 || nx > this.W + 120) {
            u.fade = 220;
        }
    }

    // 炸开刀光：快速放大并渐隐，结束后销毁
    private updateUltBurst(dtMs: number): void {
        const b = this.ultBurst;
        if (!b || this.paused || this.levelUpOpen || this.ended) return;
        b.life -= dtMs;
        const p = Math.max(0, Math.min(1, 1 - b.life / b.maxLife));
        const grow = 1 - (1 - p) * (1 - p);
        const sc = 0.7 + grow * 2;
        b.node.setScale(sc, sc, 1);
        b.op.opacity = Math.round(235 * Math.max(0, 1 - p * p));
        if (b.life <= 0) {
            b.node.destroy();
            this.ultBurst = null;
        }
    }

    // 线段与圆的首次相交参数（0~1）；起点已在圆内返回 0
    private static segCircleT(cx: number, cy: number, x1: number, y1: number, x2: number, y2: number, r: number): number {
        const dx = x2 - x1, dy = y2 - y1;
        const fx = x1 - cx, fy = y1 - cy;
        const c = fx * fx + fy * fy - r * r;
        if (c <= 0) return 0;
        const a = dx * dx + dy * dy;
        if (a < 1e-6) return -1;
        const b = 2 * (fx * dx + fy * dy);
        const disc = b * b - 4 * a * c;
        if (disc < 0) return -1;
        const sq = Math.sqrt(disc);
        const t1 = (-b - sq) / (2 * a);
        if (t1 >= 0 && t1 <= 1) return t1;
        const t2 = (-b + sq) / (2 * a);
        return t2 >= 0 && t2 <= 1 ? t2 : -1;
    }

    private shout(text: string, shake: number): void {
        this.spawnFloat(text, this.player.x, this.player.y + 130, '#FFC857', 1.8, 1200);
        audioMgr.play('warcry', 0.8);
        this.shake = Math.max(this.shake, shake);
        const color = (text.indexOf('觉醒') >= 0 || text.indexOf('狂暴') >= 0) ? '#FFC857' : '#FF6B35';
        this.spawnShock(this.player.x, this.player.y, Math.max(this.W, this.H) * 0.7, color, 800);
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
        const awLv = this.awakenLv('leech');
        if (this.build.leech > 0 || awLv > 0) {
            this.leechCounter += normalCount;
            const st = GD.leechStats(this.build.leech);
            const aw = GD.awakenLeechStats(awLv);
            const threshold = Math.max(1, Math.min(st.threshold, aw.threshold));
            const heals = Math.floor(this.leechCounter / threshold);
            this.leechCounter %= threshold;
            const wanted = heals * Math.max(1, aw.heal) + bossCount * st.bossHeal;
            this.playerHP = Math.min(this.playerMaxHP(), this.playerHP + wanted);
        }
    }

    private addEnergy(amount: number): void {
        if (amount <= 0) return;
        this.runEnergyTotal += amount;
        // 觉醒点数：击杀直接积累并同步入档，回牢笼觉醒页手动消费；不再弹三选一
        this.runAwakenPoints += amount;
        save.awakenPoints = Math.max(0, Math.floor((save.awakenPoints || 0) + amount));
    }

    private maybeOpenLevelUp(): void {
        if (this.levelUpOpen || this.pendingLevelUps <= 0 || this.ended || this.paused) return;
        const pool = GD.RUN_UPGRADES.filter(u => (this.build as any)[u.key] < u.maxLv);
        for (let i = pool.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            const t = pool[i]; pool[i] = pool[j]; pool[j] = t;
        }
        this.levelUpChoices = pool.slice(0, 3);
        if (!this.levelUpChoices.length) { this.pendingLevelUps = 0; return; }
        this.levelUpOpen = true;
        this.levelUpChoiceAt = Date.now();
        audioMgr.play('ui', 0.5);
        this.buildLevelUpUI();
    }

    private defaultLevelUpIndex(): number {
        let best = 0;
        for (let i = 1; i < this.levelUpChoices.length; i++) {
            if ((this.build as any)[this.levelUpChoices[i].key] < (this.build as any)[this.levelUpChoices[best].key]) best = i;
        }
        return best;
    }

    private chooseRunUpgrade(index: number): void {
        if (!this.levelUpOpen) return;
        const up = this.levelUpChoices[index];
        if (!up) return;
        (this.build as any)[up.key] = Math.min(up.maxLv, (this.build as any)[up.key] + 1);
        // 背水一战：提升上限的同时把当前血量也抬上去
        if (up.key === 'leech2') this.playerHP = Math.min(this.playerMaxHP(), this.playerHP + 20);
        // 累计流派觉醒次数，供牢笼「觉醒」页查看（上限 999）
        save.awaken[up.key] = Math.min(AWAKEN_MAX, (save.awaken[up.key] || 0) + 1);
        audioMgr.play('ui', 0.8);
        this.drawRangeRing();
        this.pendingLevelUps = Math.max(0, this.pendingLevelUps - 1);
        if (this.pendingLevelUps > 0 && !GD.allRunSkillsMaxed(this.build)) {
            const pool = GD.RUN_UPGRADES.filter(u => (this.build as any)[u.key] < u.maxLv);
            for (let i = pool.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                const t = pool[i]; pool[i] = pool[j]; pool[j] = t;
            }
            this.levelUpChoices = pool.slice(0, 3);
            if (this.levelUpChoices.length) {
                this.levelUpChoiceAt = Date.now();
                this.buildLevelUpUI();
                return;
            }
        }
        this.pendingLevelUps = 0;
        this.levelUpOpen = false;
        this.levelUpChoices = [];
        if (this.levelUpOverlay && this.levelUpOverlay.isValid) this.levelUpOverlay.destroy();
        this.levelUpOverlay = null;
        this.levelUpCountdown = null;
        audioMgr.play('ui', 0.6);
    }

    // ===== 拾取 =====
    private makeOrb(x: number, y: number): Node {
        const n = mkNode(this.pickupLayer, 'Orb', x, y, 24, 24);
        const g = n.addComponent(Graphics);
        g.fillColor = hex('#FFE066', 90);
        g.circle(0, 0, 9);
        g.fill();
        g.fillColor = hex('#FFE066', 235);
        g.circle(0, 0, 6);
        g.fill();
        g.strokeColor = hex('#FFFFFF', 150);
        g.lineWidth = 1.5;
        g.circle(0, 0, 7.5);
        g.stroke();
        return n;
    }

    private makeChest(x: number, y: number, tier: BossTier): Node {
        const size = tier === 'super' ? 72 : tier === 'big' ? 64 : 56;
        const body = tier === 'super' ? '#5A3A0E' : tier === 'big' ? '#2E4A5A' : '#6a3418';
        const lid = tier === 'super' ? '#C79A2E' : tier === 'big' ? '#4F7C93' : '#A85B24';
        const edge = tier === 'super' ? '#FFE066' : tier === 'big' ? '#7FD4FF' : '#D9A05B';
        const n = mkNode(this.pickupLayer, 'Chest', x, y, size, size);
        mkRect(n, body, 0, -4, size - 2, size * 0.77, 255, 5, edge, 4);
        mkRect(n, lid, 0, size * 0.27, size - 2, size * 0.27, 255, 4);
        mkRect(n, edge, 0, -2, 10, 16, 255, 2);
        return n;
    }

    private updatePickups(dtMs: number): void {
        const cx = this.player.x, cy = this.player.y;
        for (let i = this.orbs.length - 1; i >= 0; i--) {
            const o = this.orbs[i];
            // 消失动画：快速收缩 + 淡出，收完后金色光爆 + 火星，再销毁
            if (o.vanish > 0) {
                o.vanish += dtMs;
                const p = Math.min(1, o.vanish / o.vanishDur);
                const s = Math.max(0.01, 1 - p);
                o.node.setScale(s, s, 1);
                setOpacity(o.node, Math.round(255 * (1 - p * p)));
                if (o.vanish >= o.vanishDur) {
                    this.spawnOrbBurst(o.x, o.y, o.vanishDur <= 120);
                    o.node.destroy();
                    this.orbs.splice(i, 1);
                }
                continue;
            }
            o.age += dtMs;
            const dx = cx - o.x, dy = cy - o.y;
            const dist = Math.sqrt(dx * dx + dy * dy) || 1;
            // 原地停留，靠近才拾取：拾取收缩更快、爆点更亮
            if (dist < 34 * K) {
                o.vanish = 1;
                o.vanishDur = 100;
                audioMgr.play('pickup', 0.5, 70);
                continue;
            }
            // 1 秒后自然消失：最后 200ms 收缩，收完再爆
            if (o.age >= 800) {
                o.vanish = 1;
                o.vanishDur = 200;
                continue;
            }
        }
        for (let i = this.chests.length - 1; i >= 0; i--) {
            const ch = this.chests[i];
            ch.age += dtMs;
            if (ch.age < 250) continue;
            const dx = cx - ch.x, dy = cy - ch.y;
            const dist = Math.sqrt(dx * dx + dy * dy) || 1;
            if (dist < 42 * K) {
                const tier = ch.tier;
                ch.node.destroy();
                this.chests.splice(i, 1);
                this.openChest(tier);
                if (this.levelUpOpen) return;
            } else {
                const step = Math.min(dist, Math.min(900, 160 + (ch.age - 250) * 0.55) * dtMs / 1000 * K);
                ch.x += dx / dist * step;
                ch.y += dy / dist * step;
                ch.node.setPosition(ch.x, ch.y, 0);
            }
        }
    }

    private openChest(tier: BossTier): void {
        audioMgr.play('pickup', 0.9);
        // 宝箱不再强化已投入的觉醒卡，改为直接给觉醒点数；品质越高点数越多
        const points = tier === 'super' ? 40 : tier === 'big' ? 25 : 15;
        this.addEnergy(points);
        this.spawnFloat(`宝箱 · 觉醒点 +${GD.formatNum(points)}`, this.player.x, this.player.y + 120, '#FFC857', 1.25, 1400);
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
        const n = Math.max(10, Math.floor((x1 - x0 - 56) / 8.6));
        for (let i = 0; i <= n; i++) {
            const t = i / n;
            const cx = x0 + 28 + t * (x1 - x0 - 56);
            const cy = top - 1 - 7 * Math.sin(Math.PI * t) + (i % 2 === 0 ? 0.6 : -0.6);
            const flat = i % 2 === 0;
            const rx = flat ? 7.4 : 4.2;
            const ry = flat ? 4.2 : 6.8;
            // 1) 投影：压在背板或前一环上，制造层叠深度
            g.strokeColor = hex('#000000', 200); g.lineWidth = 4.4;
            g.ellipse(cx + 1.1, cy - 2.3, rx + 0.3, ry + 0.3); g.stroke();
            // 2) 环身：扁环朝光更亮，侧立环背光偏暗，交替出金属前后层次
            g.strokeColor = hex(flat ? '#E6C066' : '#8B6A2C', 255); g.lineWidth = 3.4;
            g.ellipse(cx, cy, rx, ry); g.stroke();
            g.strokeColor = hex(flat ? '#A87F32' : '#5E471C', 200); g.lineWidth = 1;
            g.ellipse(cx, cy - 1.2, rx - 0.7, ry - 0.7); g.stroke();
            // 3) 孔口：不填底色，让后一环的环身穿过来才看得见；只压一道内壁暗边做出孔深
            g.strokeColor = hex('#0A0703', 220); g.lineWidth = 1.1;
            g.ellipse(cx, cy + 0.9, Math.max(1.2, rx - 1.8), Math.max(1.0, ry - 1.8)); g.stroke();
            // 4) 高光：左上主光为主，右下只留一点金属反光
            g.strokeColor = hex('#FFE9B4', flat ? 245 : 175); g.lineWidth = 1.3;
            g.moveTo(cx - rx * 0.74, cy + ry * 0.36);
            g.lineTo(cx - rx * 0.05, cy + ry * 1.0);
            g.stroke();
            g.strokeColor = hex('#FFF3D2', 70); g.lineWidth = 0.9;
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
    private updateEnemies(dtMs: number): void {
        const cx = this.player.x, cy = this.player.y;
        // 减速全部来自天赋「寒霜锁链」，合计上限 75%；首领吃同一套但效果减半
        const talentSlow = 1 - GD.monsterSlow(save.upgrades);
        const totalSlow = Math.min(0.75, talentSlow);
        const slow = 1 - totalSlow;
        const bossSlow = 1 - totalSlow * 0.5;
        const diffSpeed = 1 + this.difficulty * 0.1;
        for (let i = this.monsters.length - 1; i >= 0; i--) {
            const m = this.monsters[i];
            const dx = cx - m.x, dy = cy - m.y;
            const dist = Math.sqrt(dx * dx + dy * dy) || 1;
            // 逼近底线后停住围攻，不再穿模穿人
            if (dist > 58 * K) {
                m.x += (dx / dist) * m.speed * 0.85 * slow * diffSpeed * (dtMs / 16.67) * K;
                m.y += (dy / dist) * m.speed * 0.85 * slow * diffSpeed * (dtMs / 16.67) * K;
            }
            // 每帧再钳一次：追击、偏移都不会把身体带出通道；也不许越过底部栅栏
            m.x = this.clampToLane(m.x, m.size);
            m.y = Math.max(m.y, this.fenceTopY + 2);
            m.node.setPosition(m.x, m.y, 0);

            const atk = dist < 70 * K ? ((this.clock % 320) / 320) : 0;
            this.updateMonsterFrame(m, atk);

            if (dist < 70 * K && this.clock >= this.contactInvulnUntil) {
                // 贴身攻击按档位几何放大，普通怪保持原基础曲线
                const baseAtk = 5 + Math.min(10, Math.floor(this.difficulty / 4));
                if (this.hurtPlayer(Math.round(baseAtk * (MOB_TIER_ATK[m.tier] || 1)))) return;
            }
        }
        for (const b of this.bosses) {
            const dx = cx - b.x, dy = cy - b.y;
            const dist = Math.sqrt(dx * dx + dy * dy) || 1;
            if (dist > 110 * K) {
                b.x += (dx / dist) * b.speed * 0.85 * bossSlow * (dtMs / 16.67) * K;
                b.y += (dy / dist) * b.speed * 0.85 * bossSlow * (dtMs / 16.67) * K;
            }
            b.x = this.clampToLane(b.x, b.size);
            // 首领同样被拦在栅栏外侧，只能隔着栅栏出手
            b.y = Math.max(b.y, this.fenceTopY + 2);
            b.node.setPosition(b.x, b.y, 0);
            b.bar.setPosition(b.x, b.y + this.bossBarOffset(b.size), 0);
            this.updateBossFrame(b);
            b.sprite.node.setScale(b.x < cx ? 1 : -1, 1, 1);
            if (dist < 150 * K && this.clock >= this.contactInvulnUntil) {
                if (this.hurtPlayer(10 + Math.min(15, Math.floor(this.difficulty / 2)))) return;
            }
        }
        // 绝境保护：血量低于 30% 且屏幕上怪物 ≥8 只时，自动模式强制提前释放大招
        // 广告激活模式下不绕过玩家确认，避免替玩家消耗广告资格
        if (this.ultAuto && !this.ultAdEnabled && this.playerHP < this.playerMaxHP() * 0.3) {
            let visible = 0;
            for (const m of this.monsters) if (this.isMonsterVisible(m)) visible++;
            if (visible >= 8) this.castUltimate(true);
        }
        this.refreshHud();
    }

    // 底线被突破：统一扣血与死亡判定
    private hurtPlayer(dmg: number): boolean {
        // 皮肤减伤之外，狂暴期间再减伤 30%
        const real = Math.max(1, Math.round(dmg * (1 - this.skinBonus.contactResist) * (this.rageMode ? 0.7 : 1)));
        this.playerHP -= real;
        audioMgr.play('hurt', 0.8, 130);
        this.contactInvulnUntil = this.clock + 500;
        this.shake = Math.max(this.shake, 1.2);
        this.hitGlow = Math.max(this.hitGlow, 1);
        this.spawnFloat(`-${GD.formatNum(real)}`, this.player.x, this.player.y + 100, '#FF4444', 1.4, 700);
        if (this.playerHP <= 0) {
            this.playerHP = 0;
            this.refreshHud();
            this.endGame();
            return true;
        }
        return false;
    }

    private updateMonsterFrame(m: Monster, atkProg: number): void {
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
    }

    private updateBossFrame(b: Boss): void {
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
        if (this.playerHP <= 0) {
            this.playerHP = 0;
            this.refreshHud();
            this.endGame();
        }
    }

    // ===== 结算 =====
    private computeGold() {
        const kills = this.bricks;
        const energy = Math.max(0, Math.floor(this.runEnergyTotal));
        const killGold = kills;
        const energyGold = Math.floor(energy * 0.4);
        const specialGold = this.runSpecialKills * 2;
        const eliteGold = this.runEliteKills * 15;
        const core = killGold + energyGold + specialGold + eliteGold;
        // 连击倍率真正进入结算：局内 2/3/5 倍对应军资 +20%/+40%/+80%，上限与旧版一致
        const bestMult = this.runBestCombo >= 30 ? 5 : this.runBestCombo >= 15 ? 3 : this.runBestCombo >= 5 ? 2 : 1;
        const comboBonus = Math.floor(core * (bestMult - 1) * 0.2);
        const rageBonus = this.runRageKills * 9;
        const mult = GD.goldMultiplier(save.upgrades);
        const raw = Math.floor((core + comboBonus + rageBonus) * mult);
        const total = Number.isFinite(raw) ? Math.max(0, raw) : 0;
        return { total, energy, comboBonus, rageBonus, mult };
    }

    // 本局军资边打边入账：只补记尚未入账的差额，重复调用不会重复加算。
    // 暂停、返回主界面、死亡结算、切后台都走这里，保证一局的收益不会丢。
    private creditGoldProgress(totalOverride?: number): number {
        const raw = totalOverride !== undefined ? totalOverride : this.computeGold().total;
        const total = Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : 0;
        if (!Number.isFinite(save.totalGold)) save.totalGold = 0;
        if (!Number.isFinite(save.lifetimeGold)) save.lifetimeGold = 0;
        const delta = Math.max(0, total - this.runGoldCredited);
        if (delta > 0) {
            save.totalGold += delta;
            save.lifetimeGold += delta;
            this.runGoldCredited = total;
            persist();
        }
        return delta;
    }

    private endGame(): void {
        if (this.ended) return;
        this.ended = true;
        save.run = null; // 一局结束，清除可续进度
        this.levelUpOpen = false;
        if (this.levelUpOverlay && this.levelUpOverlay.isValid) this.levelUpOverlay.destroy();
        if (this.pauseOverlay && this.pauseOverlay.isValid) this.pauseOverlay.destroy();
        const g = this.computeGold();
        // 本局军资大部分已在战斗过程中入账，这里只补记剩余差额
        this.creditGoldProgress(g.total);
        save.totalGames += 1;
        // totalKills 已在 registerKill 按真实击杀逐次累计，这里不再重复加 bricks
        if (this.runRawKills > save.bestKills) save.bestKills = this.runRawKills;
        if (this.runBestCombo > save.bestCombo) save.bestCombo = this.runBestCombo;
        recordTopRun(this.runRawKills, this.runBestCombo, this.surviveTime);
        persist();
        const newSkins = refreshSkinUnlocks();
        audioMgr.play('achievement', 0.9);
        this.onEnd({
            kills: this.runRawKills,
            timeSec: this.surviveTime,
            gold: g.total,
            bestCombo: this.runBestCombo,
            eliteKills: this.runEliteKills,
            detail: `击杀 ${GD.formatNum(this.runRawKills)} · 军资计数 ${GD.formatNum(Math.floor(this.bricks))} + 能量 ${GD.formatNum(g.energy)}×0.4 + 连击 +${GD.formatNum(g.comboBonus)} + 狂暴 +${GD.formatNum(g.rageBonus)}（×${g.mult.toFixed(1)}）` +
                (newSkins.length ? `\n新皮肤解锁：${newSkins.join('、')}` : ''),
            // 结算界面「保存进度」用的快照：死亡时血量归 1，保证续战可继续
            snapshot: {
                active: true,
                time: Math.max(0, this.surviveTime),
                diff: Math.max(0, this.difficulty),
                hp: 1,
                level: Math.max(1, this.runLevel),
                xp: Math.max(0, this.runXP),
                bricks: Math.max(0, Math.floor(this.bricks)),
                raw: this.runRawKills,
                credited: Math.max(0, Math.floor(this.runGoldCredited)),
                build: { ...this.build } as any,
            },
        });
    }

    // ===== HUD：兽人暗黑战旗 =====
    private buildHud(): void {
        const W = this.W, H = this.H;
        const top = H / 2;
        const bottom = -H / 2;
        const r = this.hudRefs;

        // 顶部战旗：斜切暗底 + 金边 + 中央血线（上探覆盖超越设计分辨率的可视区）
        const bh = 280;
        const banner = mkNode(this.hud, 'Banner', 0, top + 166, W, bh);
        const bg = banner.addComponent(Graphics);
        bg.fillColor = hex('#070605', 246);
        bg.moveTo(-W / 2, 0);
        bg.lineTo(W / 2, 0);
        bg.lineTo(W / 2, -bh + 26);
        bg.lineTo(W / 2 - 46, -bh);
        bg.lineTo(-W / 2 + 46, -bh);
        bg.lineTo(-W / 2, -bh + 26);
        bg.close();
        bg.fill();
        bg.strokeColor = hex('#FFC857', 95);
        bg.lineWidth = 2;
        bg.moveTo(-W / 2 + 46, -bh);
        bg.lineTo(W / 2 - 46, -bh);
        bg.stroke();


        // 击杀
        r.kills = mkLabel(this.hud, '0', 54, '#FFC857', -W / 2 + 150, top - 56, 220, 76,
            { align: 'left', bold: true });
        r.killCap = mkLabel(this.hud, '击 杀', 17, '#E6DCC8', -W / 2 + 150, top - 96, 220, 28,
            { align: 'left', bold: true });

        // 存活计时
        r.time = mkLabel(this.hud, '0:00', 50, '#FFF3D0', 0, top - 58, 320, 72, { bold: true });
        mkLabel(this.hud, '存 活', 15, '#E6DCC8', 0, top - 94, 320, 26, { bold: true });

        // 难度铭牌
        const dp = mkNode(this.hud, 'DiffPlate', W / 2 - 112, top - 62, 200, 56);
        const dg = dp.addComponent(Graphics);
        dg.fillColor = hex('#2A0808', 238);
        dg.moveTo(-100 + 18, 28);
        dg.lineTo(100, 28);
        dg.lineTo(100 - 18, -28);
        dg.lineTo(-100, -28);
        dg.close();
        dg.fill();
        dg.strokeColor = hex('#CC2A1A', 210);
        dg.lineWidth = 2;
        dg.moveTo(-100 + 18, 28);
        dg.lineTo(100, 28);
        dg.lineTo(100 - 18, -28);
        dg.lineTo(-100, -28);
        dg.close();
        dg.stroke();
        r.diff = mkLabel(this.hud, '难度 0', 21, '#FF6B35', W / 2 - 112, top - 62, 190, 40, { bold: true });

        // 暂停
        const pause = mkNode(this.hud, 'Pause', W / 2 - 72, top - 196, 68, 68);
        const pgp = pause.addComponent(Graphics);
        pgp.fillColor = hex('#0B0907', 220);
        pgp.roundRect(-30, -30, 60, 60, 12);
        pgp.fill();
        pgp.strokeColor = hex('#FFC857', 120);
        pgp.lineWidth = 2;
        pgp.roundRect(-30, -30, 60, 60, 12);
        pgp.stroke();
        mkRect(pause, '#FFC857', -6, 0, 5, 24, 255);
        mkRect(pause, '#FFC857', 6, 0, 5, 24, 255);
        tap(pause, () => this.togglePause());

        // 觉醒等级不再显示经验条，仅保留纯数字（在底部狂暴数值后）

        // 人物圆环：左半环血量、右半环怒气，按数值填充；数字仍在底部小字
        const ringR = HERO_RING_R;
        const ringOuter = ringR + Math.round(15 * HERO_RATIO);
        const ringCy = bottom + GROUND_Y + HERO_RING_CY;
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

        // 底部数值统一到同一水平线，并向人物收拢；字号加大两号后重排横向间距
        const labelY = bottom + 40;
        r.hpText = mkLabel(this.hud, '血量 100 / 100', 14, '#7CFF7A', -128, labelY, 150, 22,
            { bold: true });
        r.rageText = mkLabel(this.hud, '狂暴 0 / 100', 14, '#FFC857', 116, labelY, 116, 22,
            { bold: true });
        // 觉醒点：本局击杀累计，实时增长；回牢笼觉醒页再用点数逐条升级
        r.awakenText = mkLabel(this.hud, '觉醒点 +0', 14, '#FFE066', 240, labelY, 130, 22,
            { bold: true });

        // 大招按钮：整体平移到人物左侧原终极技能槽位，内部元素相对位置不变
        this.buildUltButton(bottom + GROUND_Y + HERO_RING_CY);

        this.refreshHud(true);
    }

    // centerY 为按钮圆心纵坐标（与人物圆环圆心同高）
    private buildUltButton(centerY: number): void {
        const r = this.hudRefs;
        // 按钮本体放在底层，技能刀光/怪物/栅栏都在它上面
        const node = mkNode(this.ultBtnLayer, 'UltBtn', -225, centerY, 84, 84);
        r.ultBtn = node;
        // 圆形金属底板：不透明实色圆盘，拉丝金属 + 铆钉 + 倒角高光
        const base = this.ultBackColor();
        const accent = this.ultAccentColor();
        const plate = mkNode(node, 'Plate', 0, 0, 80, 80).addComponent(Graphics);
        // 主圆盘（不透明）
        plate.fillColor = hex(base, 255);
        plate.circle(0, 0, 40); plate.fill();
        // 斜向金属光泽带：左上亮、右下暗，形成体积感
        plate.lineWidth = 12;
        plate.strokeColor = hex('#FFFFFF', 60);
        this.arcPath(plate, 30, Math.PI * 0.55, Math.PI * 0.98);
        plate.stroke();
        plate.lineWidth = 14;
        plate.strokeColor = hex('#000000', 85);
        this.arcPath(plate, 30, -Math.PI * 0.8, -Math.PI * 0.1);
        plate.stroke();
        // 拉丝金属：四道同心车削细纹，亮暗交替
        for (const [rr, col, al, lw] of [[37, accent, 90, 1], [34.5, '#000000', 80, 1.2], [32, accent, 70, 1], [29.5, '#000000', 60, 1]] as [number, string, number, number][]) {
            plate.lineWidth = lw;
            plate.strokeColor = hex(col, al);
            plate.circle(0, 0, rr);
            plate.stroke();
        }
        // 倒角外缘：主色亮边 + 白色细线 + 内侧凹槽暗线
        plate.lineWidth = 2.5;
        plate.strokeColor = hex(accent, 245);
        plate.circle(0, 0, 38.6); plate.stroke();
        plate.lineWidth = 1;
        plate.strokeColor = hex('#FFFFFF', 130);
        plate.circle(0, 0, 39.6); plate.stroke();
        plate.lineWidth = 1.5;
        plate.strokeColor = hex('#000000', 90);
        plate.circle(0, 0, 37.2); plate.stroke();
        // 上半金属高光 / 下半内阴影
        plate.lineWidth = 6;
        plate.strokeColor = hex('#FFFFFF', 80);
        this.arcPath(plate, 34, Math.PI * 0.62, Math.PI * 0.95);
        plate.stroke();
        plate.lineWidth = 8;
        plate.strokeColor = hex('#000000', 85);
        this.arcPath(plate, 35, -Math.PI * 0.75, -Math.PI * 0.15);
        plate.stroke();
        // 八道放射刻纹
        plate.lineWidth = 2;
        plate.strokeColor = hex(accent, 90);
        for (let i = 0; i < 8; i++) {
            const a = Math.PI * 2 * i / 8 + Math.PI / 8;
            plate.moveTo(Math.cos(a) * 30, Math.sin(a) * 30);
            plate.lineTo(Math.cos(a) * 35.5, Math.sin(a) * 35.5);
        }
        plate.stroke();
        // 八颗铆钉：暗底 + 亮芯，呈立体金属钉
        for (let i = 0; i < 8; i++) {
            const a = Math.PI * 2 * i / 8;
            const rx = Math.cos(a) * 36.4, ry = Math.sin(a) * 36.4;
            plate.fillColor = hex('#000000', 160);
            plate.circle(rx, ry, 2.3); plate.fill();
            plate.fillColor = hex(this.lightenColor(accent, 0.45), 245);
            plate.circle(rx, ry, 1.4); plate.fill();
        }
        // 中心圆形凹槽：不透明深色 + 内缘亮线 + 顶部高光 + 内阴影，衬出技能图标
        plate.fillColor = hex('#100B07', 255);
        plate.circle(0, 0, 26); plate.fill();
        plate.lineWidth = 1.4;
        plate.strokeColor = hex(accent, 150);
        plate.circle(0, 0, 26); plate.stroke();
        plate.lineWidth = 3;
        plate.strokeColor = hex('#FFFFFF', 45);
        this.arcPath(plate, 23, Math.PI * 0.55, Math.PI * 0.9);
        plate.stroke();
        plate.lineWidth = 4;
        plate.strokeColor = hex('#000000', 90);
        this.arcPath(plate, 24, -Math.PI * 0.8, -Math.PI * 0.2);
        plate.stroke();
        // 能量环画在底板之上，只保留亮色进度弧，不画暗色轨道
        r.ultRing = mkNode(node, 'Energy', 0, 0, 84, 84).addComponent(Graphics);
        // 皮肤专属大招图标：与特效同一校准角度，尖端朝上、握柄朝下
        const sf = this.sf(`fx/${save.skins.selected}_ultimate`);
        const icon = mkSprite(node, sf, 0, 0, 48, 48);
        icon.node.angle = this.ultSpriteAngle();
        r.ultIcon = icon;
        // 锁链：绕武器一圈，充能时按比例逐节点亮
        r.ultChain = mkNode(node, 'Chain', 0, 0, 84, 84).addComponent(Graphics);
        // 不可用遮罩：盖在图标上压暗，不遮挡下方模式徽标
        const dim = mkNode(node, 'Dim', 0, 0, 84, 84);
        const dg = dim.addComponent(Graphics);
        dg.fillColor = hex('#000000', 120);
        dg.circle(0, 0, 40);
        dg.fill();
        r.ultDim = dim;
        // 自动/手动徽标：随按钮一起压在技能特效下方
        const mode = mkNode(node, 'Mode', 0, 52, 92, 24);
        r.ultModeG = mode.addComponent(Graphics);
        r.ultMode = mkLabel(mode, '大招·自动', 13, '#C9B58E', 0, 0, 88, 22, { bold: true });
        tap(mode, () => {
            this.ultAuto = !this.ultAuto;
            audioMgr.play('ui', 0.6);
            this.refreshHud(true);
        });
        // 点图标：手动模式下能量满时释放
        tap(node, () => this.tryManualUlt());
        // 碎链特效层：HUD 坐标，碎片/冲击波从按钮位置向外扩散
        r.ultBreakG = mkNode(this.hud, 'UltBreakFx', 0, 0, this.W, this.H).addComponent(Graphics);
    }

    // 大招三态：充能中 / 可用 / 不可用（冷却中或广告未激活）
    private ultState(): 'charging' | 'ready' | 'unavailable' {
        if (this.ultEnergy < 100) return 'charging';
        if (this.clock < this.ultCooldownUntil) return 'unavailable';
        if (this.ultAdEnabled && this.ultAdState !== 'rewarded') return 'unavailable';
        return 'ready';
    }

    // 广告开关（预留）：外部切换后，能量满时必须先看广告才能释放
    public setUltAdEnabled(on: boolean): void {
        this.ultAdEnabled = on;
        this.ultAdState = 'idle';
        this.refreshHud(true);
    }

    // 广告接入点（预留）：后续接激励视频，在这里发起请求
    private requestUltAdActivation(): void {
        if (!this.ultAdEnabled || this.ultAdState === 'requesting') return;
        this.ultAdState = 'requesting';
        // TODO 广告接入：调用激励视频 SDK；播放成功后由回调调用 onUltAdRewarded()
        // 目前广告未接入：回落到待激活状态，不发放释放资格
        this.ultAdState = 'idle';
        this.spawnFloat('广告未接入', this.player.x, this.player.y + 180, '#C9B58E', 0.9, 900);
    }

    // 广告奖励回调入口（预留）：激励视频播放完成时调用
    public onUltAdRewarded(): void {
        if (!this.ultAdEnabled) return;
        this.ultAdState = 'rewarded';
        this.refreshHud(true);
    }

    // 点击按钮：按三态分流；广告模式下满能量先走广告激活
    private tryManualUlt(): void {
        const state = this.ultState();
        if (state === 'charging') {
            this.spawnFloat(`大招充能 ${Math.floor(this.ultEnergy)}%`,
                this.player.x, this.player.y + 180, '#C9B58E', 0.9, 700);
            return;
        }
        if (state === 'unavailable') {
            if (this.ultAdEnabled && this.ultAdState !== 'rewarded') {
                this.requestUltAdActivation();
            } else {
                const left = Math.max(0, this.ultCooldownUntil - this.clock);
                this.spawnFloat(`冷却 ${(left / 1000).toFixed(1)}s`,
                    this.player.x, this.player.y + 180, '#C9B58E', 0.9, 700);
            }
            return;
        }
        if (this.ultAuto && !this.ultAdEnabled) {
            this.spawnFloat('自动模式 · 满能量自动释放', this.player.x, this.player.y + 180, '#C9B58E', 0.9, 900);
            return;
        }
        this.ultPending = false;
        this.castUltimate(false);
        audioMgr.play('ui', 0.9);
    }

    private drawUltRing(): void {
        const g: Graphics = this.hudRefs.ultRing;
        if (!g) return;
        g.clear();
        const state = this.ultState();
        const accent = this.ultAccentColor();
        // 不可用：只留一圈灰环，不显示充能进度
        if (state === 'unavailable') {
            g.lineWidth = 2;
            g.strokeColor = hex('#6F6A63', 160);
            g.circle(0, 0, 39);
            g.stroke();
            return;
        }
        const pct = Math.max(0, Math.min(1, this.ultEnergy / 100));
        if (pct > 0.004) {
            g.lineWidth = 3;
            g.strokeColor = hex(accent, state === 'ready' ? 255 : 190);
            this.arcPath(g, 39, Math.PI / 2, Math.PI / 2 - Math.PI * 2 * pct);
            g.stroke();
        }
        if (state === 'ready') {
            g.lineWidth = 6;
            g.strokeColor = hex(accent, 90);
            g.circle(0, 0, 39);
            g.stroke();
        }
    }

    // 碎链熔断：锁链绕武器一圈；充能中按比例逐节点亮，满能量整圈金光
    private drawUltChain(): void {
        const g: Graphics = this.hudRefs.ultChain;
        if (!g) return;
        g.clear();
        // 刚释放：锁链已崩断，短暂留空配合碎片特效
        if (this.clock < this.ultChainBreakUntil) return;
        const state = this.ultState();
        const accent = this.ultAccentColor();
        const pct = Math.max(0, Math.min(1, this.ultEnergy / 100));
        const links = 12;
        const radius = 20.5;
        const span = 0.56;
        const lit = state === 'ready' ? links : Math.min(links, Math.ceil(pct * links));
        for (let i = 0; i < links; i++) {
            const step = Math.PI * 2 / links;
            const a0 = Math.PI / 2 + step * i + step * (1 - span) * 0.5;
            const a1 = a0 + step * span;
            const on = i < lit;
            const color = on ? (state === 'ready' ? '#FFD36B' : accent) : '#6B5636';
            // 深色外轮廓 + 亮色链节，保证 0 能量时也能看清锁链
            g.lineWidth = 5.4;
            g.strokeColor = hex('#120C06', 235);
            this.arcPath(g, radius, a0, a1);
            g.stroke();
            g.lineWidth = 3.2;
            g.strokeColor = hex(color, on ? 255 : 230);
            this.arcPath(g, radius, a0, a1);
            g.stroke();
            // 链节中点小圆点，强化锁链感
            const mid = (a0 + a1) * 0.5;
            g.fillColor = hex(on ? '#FFF3C4' : '#2B2116', on ? 235 : 220);
            g.circle(Math.cos(mid) * radius, Math.sin(mid) * radius, on ? 2.1 : 1.7);
            g.fill();
        }
        if (state === 'ready') {
            g.lineWidth = 7;
            g.strokeColor = hex('#FFD36B', 50);
            g.circle(0, 0, radius);
            g.stroke();
        }
    }

    // 碎链熔断：断链只用少量碎片 + 克制冲击波，不压暗画面、不做长震屏
    private breakUltChain(): void {
        this.ultChainBreakUntil = this.clock + 1200;
        // 音效接入点（后续）：铁链崩断声，例如 audioMgr.play('chain_break', 0.9)
        const r = this.hudRefs;
        const btn: Node = r.ultBtn;
        if (!btn) return;
        const pos = btn.getPosition();
        const count = 10;
        for (let i = 0; i < count; i++) {
            const a = Math.PI * 2 * i / count + (Math.random() - 0.5) * 0.35;
            const speed = 0.10 + Math.random() * 0.07;
            const life = 480 + Math.random() * 160;
            this.ultBreakParts.push({
                x: pos.x + Math.cos(a) * 30,
                y: pos.y + Math.sin(a) * 30,
                vx: Math.cos(a) * speed,
                vy: Math.sin(a) * speed + 0.02,
                rot: a + Math.PI / 2,
                spin: (Math.random() - 0.5) * 0.006,
                life, maxLife: life,
                len: 7 + Math.random() * 5,
            });
        }
        // 两层细环：最大半径约 92px，快速淡出
        this.ultBreakRings.push({ x: pos.x, y: pos.y, r: 34, maxR: 92, life: 380, maxLife: 380 });
        this.ultBreakRings.push({ x: pos.x, y: pos.y, r: 34, maxR: 54, life: 260, maxLife: 260 });
        this.showUltBreakBanner(pos.x, pos.y + 84);
    }

    private showUltBreakBanner(x: number, y: number): void {
        if (this.ultBreakBanner && this.ultBreakBanner.node.isValid) {
            this.ultBreakBanner.node.destroy();
        }
        const n = mkNode(this.hud, 'UltBreakBanner', x, y, 150, 34);
        const bg = n.addComponent(Graphics);
        bg.fillColor = hex('#120C06', 205);
        bg.roundRect(-70, -15, 140, 30, 10);
        bg.fill();
        bg.strokeColor = hex('#FFD36B', 220);
        bg.lineWidth = 1.5;
        bg.roundRect(-70, -15, 140, 30, 10);
        bg.stroke();
        mkLabel(n, '碎链·大招', 18, '#FFD36B', 0, 0, 136, 30, { bold: true });
        this.ultBreakBanner = { node: n, op: setOpacity(n, 0), x, baseY: y, life: 760, maxLife: 760 };
    }

    // 每帧推进碎片、冲击波、短标；全部基于 HUD 坐标，不影响场景镜头
    private updateUltBreakFx(dtMs: number): void {
        const r = this.hudRefs;
        const g: Graphics = r && r.ultBreakG;
        if (!g) return;
        g.clear();
        for (let i = this.ultBreakParts.length - 1; i >= 0; i--) {
            const p = this.ultBreakParts[i];
            p.life -= dtMs;
            if (p.life <= 0) {
                this.ultBreakParts.splice(i, 1);
                continue;
            }
            p.x += p.vx * dtMs;
            p.y += p.vy * dtMs;
            p.rot += p.spin * dtMs;
            const fade = Math.max(0, p.life / p.maxLife);
            const hx = Math.cos(p.rot) * p.len * 0.5;
            const hy = Math.sin(p.rot) * p.len * 0.5;
            g.lineWidth = 2.6;
            g.strokeColor = hex('#D8B566', Math.round(235 * fade));
            g.moveTo(p.x - hx, p.y - hy);
            g.lineTo(p.x + hx, p.y + hy);
            g.stroke();
            g.fillColor = hex('#FFF3C4', Math.round(220 * fade));
            g.circle(p.x, p.y, 1.5);
            g.fill();
        }
        for (let i = this.ultBreakRings.length - 1; i >= 0; i--) {
            const ring = this.ultBreakRings[i];
            ring.life -= dtMs;
            if (ring.life <= 0) {
                this.ultBreakRings.splice(i, 1);
                continue;
            }
            const p = 1 - ring.life / ring.maxLife;
            const ease = 1 - (1 - p) * (1 - p);
            ring.r = 34 + (ring.maxR - 34) * ease;
            g.lineWidth = 2.2;
            g.strokeColor = hex('#FFD36B', Math.round(180 * (1 - p)));
            g.circle(ring.x, ring.y, ring.r);
            g.stroke();
        }
        if (this.ultBreakBanner) {
            const b = this.ultBreakBanner;
            b.life -= dtMs;
            const p = 1 - b.life / b.maxLife;
            b.node.setPosition(b.x, b.baseY + Math.min(1, p * 3) * 16, 0);
            const fadeIn = Math.min(1, p / 0.1);
            const fadeOut = Math.min(1, b.life / 220);
            b.op.opacity = Math.round(255 * Math.max(0, Math.min(fadeIn, fadeOut)));
            if (b.life <= 0) {
                b.node.destroy();
                this.ultBreakBanner = null;
            }
        }
    }

    // 终极按钮纯色底：取各皮肤 fx_ultimate 的主色并压暗，保证点亮图标对比
    private ultBackColor(): string {
        const map: Record<string, string> = {
            default: '#8F6B2E', blademaster: '#2F5F78', thrall: '#7A6230',
            grom: '#6E1424', warchief: '#6B6355',
        };
        return map[save.skins.selected] || '#8F6B2E';
    }

    // 终极按钮高光/能量环色：取各皮肤终极特效的亮色主色
    private ultAccentColor(): string {
        const map: Record<string, string> = {
            default: '#E8C46A', blademaster: '#7FC4E6', thrall: '#D8B566',
            grom: '#E04060', warchief: '#E6E2D8',
        };
        return map[save.skins.selected] || '#E8C46A';
    }

    // 模式徽标：自动/手动外观一致，仅文字不同
    private paintUltMode(): void {
        const r = this.hudRefs;
        const g: Graphics = r.ultModeG;
        if (!g) return;
        g.clear();
        g.fillColor = hex('#1B1208', 255);
        g.roundRect(-46, -12, 92, 24, 8);
        g.fill();
        g.strokeColor = hex('#8A6A2E', 235);
        g.lineWidth = 1.5;
        g.roundRect(-46, -12, 92, 24, 8);
        g.stroke();
        if (r.ultMode) {
            r.ultMode.string = this.ultAuto ? '大招·自动' : '大招·手动';
            r.ultMode.color = hex('#FFD36B');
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
        const hpColor = pct > 0.5 ? '#7CFF7A' : (pct > 0.25 ? '#FFC857' : '#FF3B2F');
        r.hpText.color = hex(hpColor);
        const hpStr = `血量 ${GD.formatNum(Math.ceil(this.playerHP))} / ${GD.formatNum(maxHp)}`;
        if (r.hpText.string !== hpStr) r.hpText.string = hpStr;

        // 觉醒点：只显示本局累计点数的增长，等级与升级操作在牢笼觉醒页
        const awakenStr = `觉醒点 +${GD.formatNum(this.runAwakenPoints)}`;
        if (r.awakenText.string !== awakenStr) r.awakenText.string = awakenStr;
        r.awakenText.color = hex('#FFE066');

        // 大招按钮三态：充能中偏暗、可用亮白、不可用灰暗
        const ultState = this.ultState();
        const chainBroken = this.clock < this.ultChainBreakUntil;
        if (force || this._lastUltPct !== this.ultEnergy || this._lastUltState !== ultState
            || this._lastUltChainBroken !== chainBroken) {
            this._lastUltPct = this.ultEnergy;
            this._lastUltState = ultState;
            this._lastUltChainBroken = chainBroken;
            this.drawUltRing();
            this.drawUltChain();
            if (r.ultIcon) {
                r.ultIcon.color = hex(ultState === 'ready' ? '#FFFFFF'
                    : ultState === 'charging' ? '#CFC6B8' : '#736C62');
            }
            if (r.ultDim) r.ultDim.active = ultState === 'unavailable';
        }
        if (force || this._lastUltAuto !== this.ultAuto) {
            this._lastUltAuto = this.ultAuto;
            this.paintUltMode();
        }

        const killStr = GD.formatNum(this.runRawKills);
        if (r.kills.string !== killStr) r.kills.string = killStr;
        const timeStr = `${Math.floor(this.surviveTime / 60)}:${(Math.floor(this.surviveTime) % 60).toString().padStart(2, '0')}`;
        if (r.time.string !== timeStr) r.time.string = timeStr;
        const diffStr = `难度 Lv.${this.difficulty}`;
        if (r.diff.string !== diffStr) r.diff.string = diffStr;

        const ragePct = this.rageMode ? Math.max(0, this.rageTimeLeft / this.rageDurationTotalMs()) : this.rage / 100;
        if (force || this._lastRagePct !== ragePct || this._lastRageMode !== this.rageMode) {
            this._lastRagePct = ragePct;
            this._lastRageMode = this.rageMode;
            this.drawRageRing(ragePct);
        }
        const rageStr = this.rageMode
            ? `狂暴 ${(this.rageTimeLeft / 1000).toFixed(1)}s`
            : `狂暴 ${Math.floor(this.rage)} / 100`;
        if (r.rageText.string !== rageStr) r.rageText.string = rageStr;
        r.rageText.color = hex(this.rageMode ? '#FF6B6B' : (this.rage > 0 ? '#FFB347' : '#9A8F80'));
    }

    // 圆环左半环：血量，自上而下填充，多层辉光
    private drawHpRing(pct: number): void {
        const g: Graphics = this.hudRefs.hpRing;
        const rad = HERO_RING_R;
        g.clear();
        if (pct <= 0.001) return;
        const color = pct > 0.5 ? '#7CFF7A' : (pct > 0.25 ? '#FFC857' : '#FF3B2F');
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

    // 圆环右半环：怒气，自上而下填充；满怒转红并随心跳明暗
    private drawRageRing(pct: number): void {
        const g: Graphics = this.hudRefs.rageRing;
        const rad = HERO_RING_R;
        g.clear();
        const p = this.rageMode ? 1 : Math.max(0, Math.min(1, pct));
        if (p <= 0.001) return;
        const pulse = 0.5 + 0.5 * Math.sin((this.clock / 420) * Math.PI * 2);
        const color = this.rageMode
            ? this.mixColor(hex('#D8140A'), hex('#FF4A1A'), pulse)
            : hex(this.rage > 0 ? '#FFB347' : '#FFC857');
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
        const t = this.clock;
        // 圆环整体：轻微缩放 + 明暗呼吸，周期 2.2s
        const ringWave = Math.sin((t / 2200) * Math.PI * 2);
        const rs = 1 + ringWave * 0.018;
        r.ringNode.setScale(rs, rs, 1);
        if (r.ringOp) r.ringOp.opacity = Math.round(236 + ringWave * 16);

        // 怒气半环三态：静止近乎不闪、蓄力越满越快、满怒高频心跳
        const charging = this.rage > 0.5;
        const full = this.rageMode;
        let period = 2600, base = 215, amp = 10;
        if (full) {
            period = 420; base = 150; amp = 105;
        } else if (charging) {
            const p = Math.max(0, Math.min(1, this.rage / 100));
            period = 1700 - p * 900;
            base = 195; amp = 25 + p * 45;
        }
        const wave = 0.5 + 0.5 * Math.sin((t / period) * Math.PI * 2);
        if (r.rageRingOp) r.rageRingOp.opacity = Math.round(base + wave * amp);
        // 满怒时怒气数字轻微心跳
        const txtBeat = full ? 1 + wave * 0.08 : 1;
        r.rageText.node.setScale(txtBeat, txtBeat, 1);
    }

    private _lastHpPct = -1;
    private _lastRagePct = -1;
    private _lastRageMode = false;

    private togglePause(): void {
        if (this.ended) return;
        if (this.paused) this.resumeGame();
        else this.pauseGame();
    }

    private pauseGame(): void {
        if (this.levelUpOpen || this.ended) return;
        this.paused = true;
        // 暂停即入账当前军资，防止玩家直接回主界面或切后台丢失收益
        this.creditGoldProgress();
        this.writeRunSnapshot();
        persist();
        audioMgr.play('ui', 0.6);
        const ov = mkNode(this.modal, 'Pause', 0, 0, this.W, this.H);
        ov.addComponent(BlockInputEvents);
        mkRect(ov, '#000000', 0, 0, this.W, this.H, 170);
        mkLabel(ov, '已暂停', 42, '#FFC857', 0, 200, 400, 60, { bold: true });
        const btnW = 300, btnH = 74;
        const resume = mkRect(ov, '#8B0000', 0, 60, btnW, btnH, 255, 12, '#FFC857', 2);
        mkLabel(resume, '继续战斗', 28, '#FFFFFF', 0, 0, btnW, btnH, { bold: true });
        tap(resume, () => this.resumeGame());
        const quit = mkRect(ov, '#242428', 0, -40, btnW, btnH, 255, 12, '#888888', 2);
        mkLabel(quit, '返回主界面', 28, '#CCCCCC', 0, 0, btnW, btnH, { bold: true });
        tap(quit, () => {
            // 返回主界面前补记本局军资并写续战快照
            this.creditGoldProgress();
            this.writeRunSnapshot();
            persist();
            if (this.onExit) this.onExit();
        });
        this.pauseOverlay = ov;
    }

    private resumeGame(): void {
        this.paused = false;
        if (this.pauseOverlay && this.pauseOverlay.isValid) this.pauseOverlay.destroy();
        this.pauseOverlay = null;
        audioMgr.play('ui', 0.6);
    }

    // 觉醒三选一：整屏觉醒背景 + 三张独立卡片
    private buildLevelUpUI(): void {
        if (this.levelUpOverlay && this.levelUpOverlay.isValid) this.levelUpOverlay.destroy();
        const W = this.W, H = this.H;
        const ov = mkNode(this.modal, 'LevelUp', 0, 0, W, H);
        ov.addComponent(BlockInputEvents);

        // 整屏背景，不透出战场
        const awakenBg = this.sf('bg/awaken');
        if (awakenBg) coverSprite(ov, awakenBg, W, H);
        else mkRect(ov, '#070605', 0, 0, W, H, 255);
        mkRect(ov, '#05030A', 0, 0, W, H, 86);

        mkLabel(ov, '觉 醒', 30, '#FFD36B', 0, H / 2 - 74, W - 80, 40, { bold: true });
        mkLabel(ov, `Lv.${this.runLevel} · 剩余 ${this.pendingLevelUps} 次`, 13, '#C9B58E',
            0, H / 2 - 114, W - 80, 22, { bold: true });
        mkRect(ov, '#FFC857', 0, H / 2 - 144, W - 150, 1, 80);

        const count = this.levelUpChoices.length;
        if (!count) { this.levelUpOverlay = ov; return; }

        const colors: Record<string, string> = {
            haste: '#FF8A3D', haste2: '#FF8A3D',
            leech: '#44FF88', leech2: '#44FF88',
            crit: '#FF6666', crit2: '#FF6666',
        };
        const highlight = this.defaultLevelUpIndex();

        const gap = 16;
        const cardW = (W - 40 - gap * (count - 1)) / count;
        const cardH = 292;
        const centerY = -90;

        for (let i = 0; i < count; i++) {
            const up = this.levelUpChoices[i];
            const lv = (this.build as any)[up.key] as number;
            const next = lv + 1;
            const full = colors[up.key] || '#FFC857';
            const active = i === highlight;
            const accent = active ? this.lightenColor(full, 0.45) : full;
            const rarity = next >= 10 ? { name: '传说', color: '#FFC857' }
                : next >= 5 ? { name: '史诗', color: '#C77DFF' }
                    : next >= 3 ? { name: '稀有', color: '#66CCFF' } : { name: '新悟', color: '#9A9A9A' };
            const cx = (i - (count - 1) / 2) * (cardW + gap);
            const cy = centerY;

            // 投影；推荐项用流派色双层外发光，明显拉开亮度差
            mkRect(ov, '#000000', cx, cy - 6, cardW + 8, cardH + 8, 110, 18);
            if (active) {
                mkRect(ov, accent, cx, cy, cardW + 26, cardH + 26, 20, 26, accent, 1);
                mkRect(ov, accent, cx, cy, cardW + 12, cardH + 12, 60, 22, accent, 2.5);
            }

            // 实色卡面：流派主色描边 + 深色不透明底板，完全不透出背景
            const card = mkNode(ov, 'Card', cx, cy, cardW, cardH);
            mkRect(card, accent, 0, 0, cardW, cardH, 255, 18);
            mkRect(card, this.cardPanelColor(up.key), 0, 0, cardW - 6, cardH - 6, 255, 16);
            // 文字统一程序渲染，深底上走浅色
            const cardLabel = (txt: string, size: number, color: string, x: number, y: number,
                w: number, h: number, opts: any = {}) =>
                mkLabel(card, txt, size, color, x, y, w, h, opts);

            // 顶部居中胶囊标签：推荐 / 稀有度
            const cap = mkRect(card, '#1B100A', 0, cardH / 2 - 34, 78, 28, 255, 14,
                accent, active ? 2 : 1);
            mkLabel(cap, active ? '推 荐' : rarity.name, 13, active ? '#FFE6B8' : '#E6D7C0',
                0, 0, 78, 26, { bold: true });

            // 大号标题 + 下方流派小标签
            const titleLb = cardLabel(up.name, 27, '#FFF6E8', 0, cardH / 2 - 78,
                cardW - 30, 34, { bold: true });
            titleLb.overflow = Label.Overflow.SHRINK;
            cardLabel(up.tag, 15, active ? accent : '#D8C6AC', 0, cardH / 2 - 108,
                cardW - 30, 20, { bold: true });

            // 中部大号效果描述：只保留技能名 / 流派标签 / 效果描述三块，去掉底部等级行
            const descLb = cardLabel(up.desc(next, this.build), 19, '#F6EBD8',
                0, -42, cardW - 40, 146, { lineHeight: 26, bold: true });
            descLb.overflow = Label.Overflow.SHRINK;
            tap(card, () => this.chooseRunUpgrade(i));
        }

        this.levelUpCountdown = mkLabel(ov, '', 12, '#B8A98C', 0, -H / 2 + 48, W - 80, 22);
        this.levelUpOverlay = ov;
    }

    // 觉醒卡实色底板：按流派各给一整套不透明深色，白字对比清晰
    private cardPanelColor(key: string): string {
        const map: Record<string, string> = {
            haste: '#3A1F0E', haste2: '#3A1F0E',
            leech: '#0F3320', leech2: '#0F3320',
            crit: '#3A1515', crit2: '#3A1515',
        };
        return map[key] || '#2A2018';
    }

    // 把颜色向白色提亮，用于推荐项边框与外发光
    private lightenColor(color: string, amount: number): string {
        const r = parseInt(color.slice(1, 3), 16);
        const g = parseInt(color.slice(3, 5), 16);
        const b = parseInt(color.slice(5, 7), 16);
        const mix = (v: number) => {
            const n = Math.max(0, Math.min(255, Math.round(v + (255 - v) * amount)));
            return (n < 16 ? '0' : '') + n.toString(16);
        };
        return `#${mix(r)}${mix(g)}${mix(b)}`;
    }

    // ===== 特效 =====
    private spawnFloat(text: string, x: number, y: number, color: string, scale: number, life: number, parent: Node = this.fxFront): void {
        if (this.floats.length > 40) return;
        const n = mkNode(parent, 'Float', x, y, 600, 50);
        const lb = mkLabel(n, text, Math.round(26 * scale), color, 0, 0, 600, 50, { bold: true });
        const op = setOpacity(n, 255);
        if (scale >= 1.5) lb.lineHeight = Math.round(32 * scale);
        this.floats.push({ node: n, x, y, life, maxLife: life, opacity: op });
    }

    // 能量消失：金色光爆 + 少量火星/碎片，拾取版更亮更快
    private spawnOrbBurst(x: number, y: number, picked: boolean): void {
        // 大小两层光环：大的扩散，小的快速亮一下形成“光爆”核心
        this.spawnShock(x, y, picked ? 64 : 50, '#FFE28A', picked ? 280 : 320);
        this.spawnShock(x, y, picked ? 26 : 22, '#FFF3C4', picked ? 150 : 180);
        const count = picked ? 5 : 7;
        for (let i = 0; i < count; i++) {
            if (this.sparks.length >= 80) break;
            const a = Math.random() * Math.PI * 2;
            const sp = (picked ? 3.4 : 2.8) * (0.6 + Math.random() * 0.7);
            const life = picked ? 340 : 420;
            this.sparks.push({
                x, y,
                vx: Math.cos(a) * sp, vy: Math.sin(a) * sp + 1.1,
                life, maxLife: life,
                size: (picked ? 3.2 : 2.8) * K,
                color: i % 3 === 0 ? '#FFF3C4' : '#FFC857',
            });
        }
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
                d.node.destroy();
                this.deathAnims.splice(i, 1);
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

        // 碎链熔断：断链碎片、按钮冲击波与“碎链·大招”短标
        this.updateUltBreakFx(dtMs);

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
            f.y += dtMs * 0.05;
            f.node.setPosition(f.x, f.y, 0);
            f.opacity.opacity = Math.max(0, Math.round(255 * f.life / f.maxLife));
            if (f.life <= 0) {
                f.node.destroy();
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

        // 狂暴特效：贴图飞到场景中上方后停住，再放大并渐隐
        for (let i = this.fxPulses.length - 1; i >= 0; i--) {
            const f = this.fxPulses[i];
            f.life -= dtMs;
            const p = Math.max(0, Math.min(1, 1 - f.life / f.maxLife));
            // 缓出飞行：前 45% 走完位移，飞行段保持原尺寸
            const moveP = Math.min(1, p / 0.45);
            const ease = 1 - (1 - moveP) * (1 - moveP);
            const targetX = this.W / 2;
            const targetY = this.H * 0.72;
            // 到位后才开始放大 + 渐隐，两者同步推进
            const growP = p > 0.45 ? Math.min(1, (p - 0.45) / 0.55) : 0;
            const grow = 1 - (1 - growP) * (1 - growP);
            const sc = 1 + grow * 0.9;
            f.node.setScale(sc, sc, 1);
            f.node.setPosition(
                f.fromX + (targetX - f.fromX) * ease,
                f.fromY + (targetY - f.fromY) * ease, 0);
            // 特效存活期间保持柔和震屏
            this.shake = Math.max(this.shake, 0.8);
            const fadeIn = Math.min(1, p / 0.08);
            // 到位后用 S 曲线渐隐，尾巴拖长且不跳变
            const fadeOut = 1 - growP * growP * (3 - 2 * growP);
            const op = setOpacity(f.node, 255);
            op.opacity = Math.round(235 * fadeIn * fadeOut);
            if (f.life <= 0) {
                f.node.destroy();
                this.fxPulses.splice(i, 1);
            }
        }

        // 终极刀光：直线飞行、路径扫掠命中、命中处炸开
        this.updateUltShot(dtMs);
        this.updateUltBurst(dtMs);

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
            s.vx *= 0.93;
            s.vy = s.vy * 0.93 + 0.05 * step;
            const t = s.life / s.maxLife;
            const size = s.size * (0.5 + 0.5 * t);
            sg.fillColor = hex(s.color, Math.round(255 * t));
            sg.rect(s.x - size / 2, s.y - size / 2, size, size);
            sg.fill();
        }

        // 血雾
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
                continue;
            }
            bg.fillColor = hex('#CC0000', Math.round(255 * Math.min(1, p.life / 300)));
            bg.rect(p.x - 1.5 * K, p.y - 1.5 * K, 3 * K, 3 * K);
            bg.fill();
        }
    }
}
