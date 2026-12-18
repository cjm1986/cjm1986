import { Graphics, Label, Mask, Node, Sprite, SpriteFrame } from 'cc';
import * as GD from '../GameData';
import { save } from '../SaveData';
import {
    CHAIN, hex, mkCard, mkLabel, mkNode, mkRect, mkSigil, mkSkillIcon, mkSprite, setOpacity, tap,
    uiHex, UI, SKILL_ICON_SIZE,
} from '../UIKit';
import type { Boss, StageBattleConfig } from './battleTypes';
import {
    BATTLE_BOTTOM_LIFT, DUNGEON_BOSS_ENRAGE_SEC, GROUND_Y, HERO_RATIO, HERO_RING_CY,
    HERO_RING_LW_CORE, HERO_RING_LW_GLOW, HERO_RING_LW_MID, HERO_RING_R, HUD_TOP_LIFT,
    LEARNED_SKILL_DOWN, LEARNED_SKILL_ROW_STEP,
    RAGE_ICON_TRIM, SKILL_BTN_DROP, SKILL_ICON_CY, SKILL_ICON_D, SKILL_RING_PAD, ULT_ICON_TRIM,
    SPEED_LABELS, SPEED_TIERS,
} from './battleTypes';

/**
 * HUD 视图层：只负责节点构建、绘制与文本刷新。
 * 所有玩法数据一律通过 host 读取，HUD 自己不持有战斗状态，
 * 这样 Battle 只保留“调用入口”，版式改动不会碰到战斗逻辑。
 */
export interface BattleHudHost {
    W: number;
    H: number;
    clock: number;
    realClock: number;
    paused: boolean;
    ended: boolean;
    playerHP: number;
    playerMaxHP(): number;
    speedIdx: number;
    itemPicks: number;
    itemOrder: string[];
    runMerit: number;
    stageElapsed: number;
    stageWaveIndex: number;
    stageIntermission: number;
    stageConfig: StageBattleConfig;
    dungeonEnraged: boolean;
    dungeonBoss: Boss | null;
    dungeonExecution: Boss | null;
    weaponSkillTimer: Record<'ult' | 'rage', number>;
    weaponSkillCastInterval: Record<'ult' | 'rage', number>;
    weaponSkillCastAt: Record<'ult' | 'rage', number>;
    cardLvOf(key: string): number;
    itemLvOf(key: string): number;
    stageTitle(): string;
    stageRemaining(): number;
    stageWaveCountdown(): number;
    battleStageLift(): number;
    trainingLayout(): { lift: number; panelH: number; scale: number };
    dungeonDef(): GD.DungeonDef | null;
    isBossDungeon(): boolean;
    tryManualWeaponSkill(kind: 'ult' | 'rage'): void;
    weaponSkillInterval(kind: 'ult' | 'rage'): number;
    castWeaponSkill(kind: 'ult' | 'rage'): boolean;
    skillArt(key: string): SpriteFrame | null;
    sf(key: string): SpriteFrame | null;
    showRunSkillInfo(key: string, lv: number): void;
    togglePause(): void;
    buildTrainingHud(): void;
}

export class BattleHud {
    readonly hud: Node;
    private host: BattleHudHost;

    private hudRefs: any = {};
    skillUiScale = 1;
    skillBtnK = 1;
    skillRingR = 0;
    private learnedSkillNodes = new Map<string, { node: Node; lv: Label }>();
    private learnedSkillColumn: Node | null = null;
    private _learnedSkillKey = '';
    private _lastHpPct = -1;
    private _lastRageKey = '';
    private _lastUltKey = '';
    private _lastBossBarKey = '';

    constructor(host: BattleHudHost, hud: Node) {
        this.host = host;
        this.hud = hud;
    }

    /** Battle 只读转发用：HUD 节点引用表 */
    get refs(): any { return this.hudRefs; }

    buildHud(): void {
        const W = this.host.W, H = this.host.H;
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
        const stageTitle = this.host.stageTitle();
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
        const trainingLift = this.host.trainingLayout().lift;
        const controlX = W / 2 - 62;
        const pause = mkNode(this.hud, 'Pause', controlX, bottom + trainingLift + 48, 76, 76);
        mkRect(pause, '#0B0908', 0, 0, 44, 44, 142, 10, '#B08A55', 1);
        mkRect(pause, UI.gold, -6, 0, 5, 22, 235);
        mkRect(pause, UI.gold, 6, 0, 5, 22, 235);
        tap(pause, () => this.host.togglePause());
        r.pauseBtn = pause;

        // 倍速：右下角切换 ×1～×8；只加快怪物，不加快玩家技能与战斗计时
        const spawnBtn = mkNode(this.hud, 'Speed', controlX, bottom + trainingLift + 132, 76, 76);
        mkRect(spawnBtn, '#0B0908', 0, 0, 44, 44, 142, 10, '#B08A55', 1);
        // 只显示当前倍速，字号放大居中填满按钮
        r.spawnRateVal = mkLabel(spawnBtn, SPEED_LABELS[this.host.speedIdx], 24, UI.gold,
            0, 0, 50, 38, { bold: true, wrap: false });
        r.spawnRateVal.overflow = Label.Overflow.SHRINK;
        tap(spawnBtn, () => {
            this.host.speedIdx = (this.host.speedIdx + 1) % SPEED_TIERS.length;
            if (r.spawnRateVal) r.spawnRateVal.string = SPEED_LABELS[this.host.speedIdx];
        });
        r.speedBtn = spawnBtn;

        // 等级/经验文字：只显示纯数字，不额外画经验条（在底部狂暴数值后）

        // 人物圆环：左右两半共同组成血量环，按当前生命比例填充
        const ringR = HERO_RING_R;
        const ringOuter = ringR + Math.round(15 * HERO_RATIO);
        const ringCy = bottom + GROUND_Y + BATTLE_BOTTOM_LIFT + HERO_RING_CY + this.host.battleStageLift();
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
        const btnCenterY = bottom + GROUND_Y + HERO_RING_CY + btnSize / 2 + this.host.battleStageLift()
            - Math.round(SKILL_BTN_DROP * this.skillUiScale);
        this.buildUltButton(-btnGapX, btnCenterY, btnSize, hitSize);
        this.buildRageButton(btnGapX, btnCenterY, btnSize, hitSize);
        this.host.buildTrainingHud();

        // 血量告急提示：放在 HUD 层血环上方，独立于伤害飘字/技能特效；默认隐藏，触发时淡入淡出
        const warnW = Math.min(this.host.W * 0.82, 600);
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
    hudPlate(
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
    hudSeams(cy: number, h: number, seamX = 85): void {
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
    buildUltButton(x: number, centerY: number, btnSize: number, hitSize: number): void {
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
        const ownSf = this.host.sf(`fx/${save.skins.selected}_ultimate`);
        const iconSf = ownSf || this.host.sf('fx/default_ultimate');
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
        tap(node, () => this.host.tryManualWeaponSkill('ult'));
    }

    // 战意主动技能按钮：尺寸/底边与圣剑完全一致，左右镜像
    buildRageButton(x: number, centerY: number, btnSize: number, hitSize: number): void {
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
        const ownSf = this.host.sf(`fx/${save.skins.selected}_rage`);
        const iconSf = ownSf || this.host.sf('fx/default_rage');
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
        tap(node, () => this.host.tryManualWeaponSkill('rage'));
    }

    // 狂暴图标兜底：交叉斧刃 + 中心怒点，全部用 Graphics，不依赖素材
    drawRageFallbackIcon(g: Graphics, k: number): void {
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
    ultState(): 'ready' | 'unavailable' {
        return this.host.weaponSkillTimer.ult > 0 ? 'unavailable' : 'ready';
    }

    // 圣剑辉光常亮：就绪时全强度，冷却时保留 45% 暖色底光
    drawUltGlow(state: 'ready' | 'unavailable'): void {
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
    drawUltCooldownRing(state: 'ready' | 'unavailable', cdLeftMs: number): void {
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
            const interval = Math.max(1, this.host.weaponSkillCastInterval.ult);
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
    drawUltChain(): void {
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
        const cdLeft = Math.max(0, this.host.weaponSkillTimer.ult);
        const pct = Math.max(0, Math.min(1, 1 - cdLeft / Math.max(1, this.host.weaponSkillCastInterval.ult)));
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

    clearLearnedSkills(): void {
        if (this.learnedSkillColumn?.isValid) this.learnedSkillColumn.destroy();
        this.learnedSkillColumn = null;
        this.learnedSkillNodes.clear();
        this._learnedSkillKey = '';
    }

    // 已选技能展示：所有图标都位于同一列容器，从底部起点连续向上排列，不按数量换列。
    refreshLearnedSkills(force = false): void {
        const learned = GD.CARD_DEFS
            .map(def => ({ def, lv: this.host.cardLvOf(def.key) }))
            .filter(entry => entry.lv > 0);
        const signature = learned.map(e => `${e.def.key}:${e.lv}`).join('|');
        const changed = force || signature !== this._learnedSkillKey;
        this._learnedSkillKey = signature;
        if (!this.learnedSkillColumn || !this.learnedSkillColumn.isValid) {
            this.learnedSkillColumn = mkNode(this.hud, 'LearnedSkillColumn', 0, 0, 76, this.host.H);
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
        const baseX = pausePos ? -pausePos.x : -this.host.W / 2 + 72;
        const baseY = (ultPos
            ? ultPos.y
            : -this.host.H / 2 + GROUND_Y + HERO_RING_CY + 44 + this.host.battleStageLift()
                - Math.round(SKILL_BTN_DROP * this.skillUiScale))
            - Math.round(LEARNED_SKILL_DOWN * this.skillUiScale);
        column.setPosition(baseX, baseY, 0);
        ordered.forEach(({ def, lv }, index) => {
            // 列容器原点就是第一格中心；子节点 x 恒为 0，只有行号决定 y。
            const y = index * LEARNED_SKILL_ROW_STEP;
            let item = this.learnedSkillNodes.get(def.key);
            if (!item || !item.node.isValid) {
                const node = mkNode(column, `Learned_${def.key}`, 0, y, 76, 76);
                tap(node, () => this.host.showRunSkillInfo(def.key, this.host.cardLvOf(def.key)), false);
                const artKey = GD.cardArtKey(def.key);
                const icon = this.host.skillArt(def.key);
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

    refreshHud(force = false): void {
        const r = this.hudRefs;
        if (!r || !r.hpRing) return;
        this.refreshLearnedSkills(force);
        const maxHp = this.host.playerMaxHP();
        const pct = Math.max(0, Math.min(1, this.host.playerHP / maxHp));
        if (force || this._lastHpPct !== pct) {
            this._lastHpPct = pct;
            this.drawHpRing(pct);
        }
        if (r.coinText) {
            const coinStr = `${GD.formatNum(save.totalGold)} 军资`;
            if (r.coinText.string !== coinStr) r.coinText.string = coinStr;
        }

        const bossDungeon = this.host.isBossDungeon();
        // BOSS 副本专属 BOSS 血条：名称、阶段、血量数值与阶段刻度
        if (r.bossPanel) {
            const boss = bossDungeon ? this.host.dungeonBoss : null;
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
                const barKey = `${Math.round(bossRatio * 1000)}|${barColor}|${this.host.dungeonDef()?.key || ''}`;
                if (force || this._lastBossBarKey !== barKey) {
                    this._lastBossBarKey = barKey;
                    this.drawDungeonBossBar(bossRatio, barColor);
                }
            }
        }
        const enrageLeft = Math.max(0, Math.ceil(DUNGEON_BOSS_ENRAGE_SEC - this.host.stageElapsed));
        const enrageUrgent = bossDungeon && !this.host.dungeonEnraged && enrageLeft <= 30;
        if (r.enragePanel) {
            r.enragePanel.active = bossDungeon;
            if (bossDungeon) {
                const execution = !!this.host.dungeonExecution;
                const title = execution ? '近身处决' : this.host.dungeonEnraged ? 'BOSS 狂暴 · 逼近中' : '狂暴倒计时';
                const timeText = execution ? '处决中' : this.host.dungeonEnraged ? '已狂暴'
                    : `${Math.floor(enrageLeft / 60)}:${`${enrageLeft % 60}`.padStart(2, '0')}`;
                const accent = execution || enrageUrgent ? '#FF5B49'
                    : this.host.dungeonEnraged ? '#FF8064' : '#F0C674';
                if (r.enrageTitle.string !== title) r.enrageTitle.string = title;
                if (r.enrageTime.string !== timeText) r.enrageTime.string = timeText;
                r.enrageTitle.color = uiHex(accent);
                r.enrageTime.color = uiHex(accent);
                r.enrageBar.active = !this.host.dungeonEnraged;
                const g = r.enrageBarG as Graphics;
                const ratio = Math.max(0, Math.min(1, enrageLeft / DUNGEON_BOSS_ENRAGE_SEC));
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
        const itemStr = this.host.itemOrder.length > 0
            ? this.host.itemOrder.map(k => {
                const def = GD.runItemDef(k);
                return def ? `${def.short} Lv.${this.host.itemLvOf(k)}` : '';
            }).filter(Boolean).join(' · ')
            : (this.host.itemPicks > 0 ? `待选择遗物 ×${this.host.itemPicks}` : '');
        if (r.itemText) {
            if (r.itemText.string !== itemStr) r.itemText.string = itemStr;
            r.itemText.node.active = !!itemStr;
        }
        if (r.summaryBg) r.summaryBg.active = !bossDungeon && !!itemStr;
        if (bossDungeon && r.itemText) r.itemText.node.active = false;

        // 圣剑按钮：外圈冷却环 + 图标亮度 + 状态提示（不再有能量百分比）
        const ultState = this.ultState();
        const cdLeft = Math.max(0, this.host.weaponSkillTimer.ult);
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

        const stage = this.host.stageConfig?.def;
        let killStr = stage
            ? `${Math.min(this.host.stageWaveIndex + 1, stage.waves.length)}/${stage.waves.length}`
            : GD.formatNum(Math.floor(this.host.runMerit));
        let waveCap = '击杀';
        if (stage) {
            const bossDungeon = this.host.isBossDungeon();
            waveCap = bossDungeon
                ? (this.host.dungeonExecution ? '处决中' : this.host.dungeonEnraged ? '狂暴逼近' : '唯一首领')
                : this.host.stageIntermission > 0
                    ? '下一波'
                    : GD.STAGE_WAVE_TIME_DRIVEN && !this.host.stageConfig?.dungeon
                        ? `本波剩余 ${this.host.stageRemaining()} · ${this.host.stageWaveCountdown()}s`
                        : `本波剩余 ${this.host.stageRemaining()}`;
            if (bossDungeon) {
                killStr = this.host.dungeonExecution ? '!!' : this.host.dungeonEnraged ? '狂暴' : '1/1';
            }
        }
        const killText = `${killStr} ${waveCap}`;
        if (r.kills.string !== killText) r.kills.string = killText;
        const diffStr = this.host.stageTitle();
        if (r.diff.string !== diffStr) r.diff.string = diffStr;

        const rageCdLeft = Math.max(0, this.host.weaponSkillTimer.rage);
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
    dungeonBossPhaseText(b: Boss): string {
        if (this.host.dungeonExecution === b) return '近身处决';
        if (this.host.dungeonEnraged) return '狂暴逼近';
        const key = this.host.dungeonDef()?.key;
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
    drawDungeonBossBar(ratio: number, color: string): void {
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
        const key = this.host.dungeonDef()?.key;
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
    drawHpRing(pct: number): void {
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

    drawHpHalf(g: Graphics, p: number, clockwise: boolean, color: string): void {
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

    arcPath(g: Graphics, radius: number, a0: number, a1: number): void {
        const seg = 64;
        g.moveTo(Math.cos(a0) * radius, Math.sin(a0) * radius);
        for (let i = 1; i <= seg; i++) {
            const a = a0 + (a1 - a0) * i / seg;
            g.lineTo(Math.cos(a) * radius, Math.sin(a) * radius);
        }
    }

    // 呼吸驱动：人物圆环整体慢呼吸，战意按钮单独保留状态反馈
    updateHudBreath(): void {
        const r = this.hudRefs;
        if (!r || !r.ringNode) return;
        const t = this.host.realClock;
        // 圆环整体：轻微缩放 + 明暗呼吸，周期 2.2s
        const ringWave = Math.sin((t / 2200) * Math.PI * 2);
        const rs = 1 + ringWave * 0.018;
        r.ringNode.setScale(rs, rs, 1);
        if (r.ringOp) r.ringOp.opacity = Math.round(236 + ringWave * 16);

        if (r.ragePrompt) r.ragePrompt.node.setScale(1, 1, 1);
    }

    // 战意按钮环只表示下一道技能刀光的等待进度，不再有持续强化状态。
    drawRageButton(): void {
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
        const left = Math.max(0, this.host.weaponSkillTimer.rage);
        if (left > 0) {
            // 用施放瞬间的冷却快照作分母，拿到冷却卡后本轮环不会突然跳格
            const p = Math.max(0, Math.min(1, left / Math.max(1, this.host.weaponSkillCastInterval.rage)));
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
}
