import { Node, Sprite } from 'cc';
import { Color, Graphics, Label, Material, Vec4 } from 'cc';
import { ACCOUNT_PANEL, ACCOUNT_STAT_DEFS, accountCoinsPerSecond, accountLevelCost, AccountStatKey, accountStatValue, accountTitle } from '../../AccountGrowth';
import { getClaimableStageCount } from '../../Achievements';
import { audioMgr } from '../../AudioMgr';
import { getAccountStatLevel, getAccountStatUpgradeCost, getIdleStatus, getStageProgress, isStageUnlocked, persist, recoverStamina, save, STAMINA_COST_PER_RUN, STAMINA_MAX, upgradeAccountLevel, upgradeAccountStat } from '../../SaveData';
import { coverSprite, drawBackdrop, ICON_SIZE, IconKey, innerPortrait, METAL, mkCard, mkIcon, mkLabel, mkNode, mkRect, mkResourceBadge, mkSigil, mkSprite, mkStatIcon, panelPath, setOpacity, STATE, tap, TYPE, UI, uiHex, wxTopInset } from '../../UIKit';
import { shareAppMessage } from '../../WxShare';
import * as GD from '../../GameData';

/**
 * 主界面与主界面组件（图标、菜单项、动作按钮、属性行、关卡箭头）。
 *
 * 从 GameRoot.ts 迁出。界面状态仍挂在 GameRoot 上，这里只通过 host 读写。
 */
export interface MenuScreenHost {
    sf: any;
    toast: any;
    leftLabel: any;
    destroyAllScreens: any;
    W: any;
    H: any;
    root: any;
    menuRoot: any;
    heroEffect: any;
    heroMat: any;
    artBundle: any;
    sfs: any;
    applyWxAvatar: any;
    onWxProfileTap: any;
    mountWxProfileButton: any;
    showResourceDetails: any;
    highestUnlockedStage: any;
    menuStageId: any;
    showLeaderboard: any;
    showAchievements: any;
    showMail: any;
    showSettings: any;
    showShop: any;
    showGacha: any;
    showDailySign: any;
    showIdleRewards: any;
    menuIdleTick: any;
    overlay: any;
    stopMenuIdleTick: any;
    schedule: any;
    showSortie: any;
    showAccountLevel: any;
    showPets: any;
    showSkills: any;
    showMatrixGrowth: any;
    showDungeon: any;
    scheduleOnce: any;
    flushPendingNotice: any;
}

export class MenuScreen {
    constructor(private host: MenuScreenHost) {}

    // 主界面立体图标；未加载时返回空，由调用方保留程序化纹章。
    mkMainArtIcon(parent: Node, key: string, x: number, y: number,
        w: number, h = w): Sprite | null {
        const sf = this.host.sf(`mainicon/${key}`);
        if (!sf) return null;
        return mkSprite(parent, sf, x, y, w, h);
    }

    // 战魂原图为竖形；统一按目标高度等比缩放，避免各页面拉伸或显大。
    mkSoulIcon(parent: Node, x: number, y: number, h: number): Sprite | null {
        const sf = this.host.sf('mainicon/soul');
        if (!sf) return null;
        const rect = sf.rect;
        const ratio = rect.width > 0 && rect.height > 0 ? rect.width / rect.height : 0.8;
        return mkSprite(parent, sf, x, y, h * ratio, h);
    }
    menuLocked(name: string): void {
        this.host.toast(`「${name}」尚未开放`);
    }

    // 主界面两侧入口图标：与底部导航「宠物」一致的实心剪影，统一走 mkIcon 语义表。
    // 只保留一层柔光与透明底，不再使用厚涂位图或黑色底板。
    mkMenuIcon(parent: Node, key: IconKey, x: number, y: number,
        label: string, onClick: () => void, opt: { locked?: boolean; color?: string; badge?: boolean; size?: number } = {}): Node {
        const size = opt.size || ICON_SIZE.entry;
        const n = mkNode(parent, `MenuIcon_${key}`, x, y, 116, 102);
        const color = opt.locked ? '#8B867D' : (opt.color || '#FFF1DF');
        const plate = mkNode(n, 'IconPlate', 0, 14, size, size);
        const halo = mkNode(plate, 'IconHalo', 0, 1, size * 1.12, size * 1.12);
        const hg = halo.addComponent(Graphics);
        hg.fillColor = uiHex(color, opt.locked ? 0 : 20);
        hg.circle(0, 0, size * 0.46); hg.fill();
        mkIcon(plate, key, 0, 1, size, {
            state: opt.locked ? 'locked' : 'default',
            color,
            alpha: opt.locked ? 190 : 255,
        });
        if (opt.locked) mkSigil(plate, 'lock', size * 0.34, -size * 0.32, size * 0.38, '#E0D9CC', 245);
        mkLabel(n, label, 18, opt.locked ? '#8D887F' : UI.text, 0, -34, 116, 28,
            { bold: true, wrap: false, outline: true });
        if (opt.badge) {
            const dot = mkNode(n, 'NoticeDot', size * 0.36, 14 + size * 0.36, 24, 24);
            const dg = dot.addComponent(Graphics);
            dg.fillColor = uiHex('#D33A22'); dg.circle(0, 0, 11); dg.fill();
            dg.lineWidth = 2; dg.strokeColor = uiHex('#FFD18A'); dg.circle(0, 0, 11); dg.stroke();
            mkLabel(dot, '!', 16, '#FFFFFF', 0, 0, 20, 22, { bold: true, wrap: false });
        }
        tap(n, onClick);
        // 材质层⑤：按压反馈（只做缩放，不改布局）
        this.pressFeedback(n, 1);
        return n;
    }

    // 按压反馈：按下轻微回弹缩放，松手/取消复位；不改任何坐标与尺寸
    pressFeedback(n: Node, base: number): void {
        const set = (v: number): void => {
            if (!n || !n.isValid) return;
            n.setScale(base * v, base * v, 1);
        };
        n.on(Node.EventType.TOUCH_START, () => set(0.95), this);
        n.on(Node.EventType.TOUCH_END, () => set(1), this);
        n.on(Node.EventType.TOUCH_CANCEL, () => set(1), this);
    }

    // 主 CTA：保留原有坐标/尺寸/字号，只叠加材质层（切角描边、渐变、高光、内阴影、按压反馈）
    mkMainAction(parent: Node, x: number, y: number, w: number, h: number,
        text: string, sub: string, onClick: () => void): Node {
        const n = mkNode(parent, 'MainStart', x, y, w, h);
        const g = n.addComponent(Graphics);
        // 赤血蛮荒主 CTA：暗铜外框 + 亮桃铜到熔橙的纵向渐变 + 深棕文字。
        g.fillColor = uiHex('#2A1512'); panelPath(g, w + 18, h + 14, 14); g.fill();
        g.lineWidth = 4; g.strokeColor = uiHex('#8A4435'); panelPath(g, w + 18, h + 14, 14); g.stroke();
        g.fillColor = uiHex('#EC8B62'); panelPath(g, w, h, 10); g.fill();
        const topC = uiHex('#FFE0C2');
        const botC = uiHex('#E68057');
        const innerW = w - 8, innerH = h - 8;
        const bands = 10;
        const bh = innerH / bands;
        for (let i = 0; i < bands; i++) {
            const t = (i + 0.5) / bands;
            g.fillColor = new Color(
                Math.round(topC.r + (botC.r - topC.r) * t),
                Math.round(topC.g + (botC.g - topC.g) * t),
                Math.round(topC.b + (botC.b - topC.b) * t),
                255,
            );
            const edgeInset = i === 0 || i === bands - 1 ? 4 : 0;
            g.rect(-innerW / 2 + edgeInset, innerH / 2 - (i + 1) * bh, innerW - edgeInset * 2, bh + 0.6);
            g.fill();
        }
        // 高光扫带 + 内描边
        g.fillColor = new Color(255, 244, 226, 100);
        g.roundRect(-w / 2 + 22, h / 2 - 16, w - 44, 5, 2); g.fill();
        g.lineWidth = 2; g.strokeColor = uiHex('#FFE1C5'); panelPath(g, w - 4, h - 4, 8); g.stroke();
        // 内阴影：底部压暗一条，强化厚度
        g.fillColor = uiHex('#6E2E1E', 90);
        g.roundRect(-w / 2 + 14, -h / 2 + 8, w - 28, 7, 3); g.fill();
        for (const sx of [-1, 1]) {
            g.fillColor = uiHex('#FFE0C2');
            g.roundRect(sx * (w / 2 + 3) - 3, -15, 6, 30, 3); g.fill();
            g.fillColor = uiHex('#FFE0C2'); g.circle(sx * (w / 2 - 16), h / 2 - 13, 3); g.fill();
            g.circle(sx * (w / 2 - 16), -h / 2 + 13, 3); g.fill();
        }
        // 主副标题作为一组在按钮内水平、垂直居中。
        mkLabel(n, text, 42, '#2A1510', 0, 16, w - 64, 56, { bold: true, wrap: false });
        const subLabel = mkLabel(n, sub, 20, '#3E1C12', 0, -29, w - 48, 28,
            { bold: true, wrap: false });
        subLabel.overflow = Label.Overflow.SHRINK;
        tap(n, onClick);
        this.pressFeedback(n, 1);
        return n;
    }

    mkAccountStatRow(parent: Node, x: number, y: number, w: number,
        key: AccountStatKey): void {
        const def = ACCOUNT_STAT_DEFS.find(d => d.key === key)!;
        const lv = getAccountStatLevel(key);
        const cost = getAccountStatUpgradeCost(key);
        // 行背景与分隔线由统一成长底板提供，避免卡片套卡片。
        const P = ACCOUNT_PANEL;
        const card = mkNode(parent, `AccountStat_${key}`, x, y, w, P.rowHeight);
        // 属性栏沿用原版透明剪影图标，缺失时回落到统一语义纹章。
        const statArt = this.host.sf(`staticon/${key}`);
        if (statArt) {
            const sp = mkStatIcon(card, statArt, key, -w / 2 + 25, 1, P.iconSize);
            sp.color = uiHex('#F0E2C7');
        } else mkIcon(card, key, -w / 2 + 25, 1, 31, { color: '#F0E2C7' });
        const nameLabel = this.host.leftLabel(card, def.name, P.nameFontSize, P.nameColor,
            P.textLeft, P.nameY, P.nameW, 30, true);
        nameLabel.enableWrapText = false;
        nameLabel.overflow = Label.Overflow.SHRINK;
        const flatBonus = key === 'attack' ? save.growthAttackBonus : key === 'hp' ? save.growthHpBonus : 0;
        const valueLabel = this.host.leftLabel(card, accountStatValue(key, lv, flatBonus),
            P.valueFontSize, P.valueColor, P.textLeft, P.valueY, P.valueW, 26);
        valueLabel.enableWrapText = false;
        valueLabel.overflow = Label.Overflow.SHRINK;
        const costGold = this.mkMainArtIcon(card, 'gold', P.costIconX, 0, 26, 14);
        if (costGold) costGold.node.angle = 65;
        else mkSigil(card, 'coin', P.costIconX, 0, 21, '#D3AF5D');
        mkRect(card, '#08090A', P.costX, 0, P.costW, P.costH, 255, 6, '#514435', 1);
        const costLabel = mkLabel(card, cost === null ? '满级' : GD.formatNum(cost), cost === null ? 15 : 21,
            cost === null ? UI.dim : '#FFFFFF', P.costX, 0, P.costW - 6, 36,
            { bold: true, wrap: false });
        costLabel.overflow = Label.Overflow.SHRINK;
        const plus = mkCard(card, P.plusX, 0, P.plusSize, P.plusSize, {
            fill: cost === null ? METAL.raised : STATE.plusFill,
            topFill: cost === null ? '#4A4E55' : '#6DBB96',
            stroke: cost === null ? '#6A6F78' : '#9BDDC0',
            strokeWidth: 1.5, radius: 7, shadow: false,
        });
        mkLabel(plus, cost === null ? '—' : '+', 23, cost === null ? '#8F949C' : '#F2FFF6',
            0, 1, 28, 30, { bold: true, wrap: false });
        if (cost !== null) {
            tap(plus, () => {
                const result = upgradeAccountStat(key);
                if (!result.ok) {
                    if (result.reason === 'poor') this.host.toast(`军资不足 · 还需 ${GD.formatNum(result.shortage)}`);
                    else if (result.reason === 'max') this.host.toast(`${def.name}已满级`);
                    return;
                }
                audioMgr.play('upgrade', 0.7, 120);
                this.showMenu();
            });
        }
    }

    mkMenuStageArrow(parent: Node, x: number, y: number, pointingLeft: boolean,
        enabled: boolean, onClick: () => void): Node {
        const arrow = mkNode(parent, pointingLeft ? 'StagePrev' : 'StageNext', x, y, 94, 72);
        const g = arrow.addComponent(Graphics);
        const dir = pointingLeft ? -1 : 1;
        const offsets = [-19, 0, 19];
        const colors = enabled ? ['#C98D27', '#F2C84D', '#FFF0A0'] : ['#554E42', '#6B6252', '#807563'];
        offsets.forEach((cx, i) => {
            g.fillColor = uiHex(colors[i], enabled ? 255 : 150);
            g.strokeColor = uiHex(enabled ? '#6D4812' : '#343029', 220);
            g.lineWidth = 1.6;
            g.moveTo(cx - 15 * dir, 20);
            g.lineTo(cx + 5 * dir, 0);
            g.lineTo(cx - 15 * dir, -20);
            g.lineTo(cx - 3 * dir, -20);
            g.lineTo(cx + 17 * dir, 0);
            g.lineTo(cx - 3 * dir, 20);
            g.close();
            g.fill();
            g.stroke();
        });
        arrow.setScale(1.18, 1.18, 1);
        if (enabled) tap(arrow, onClick, false);
        return arrow;
    }
    showMenu(): void {
        this.host.destroyAllScreens();
        if (recoverStamina()) persist();
        // 回到主菜单时同步音量并确保 BGM 只有一个实例在播
        audioMgr.applyFromSave();
        const W = this.host.W, H = this.host.H, top = H / 2 - wxTopInset();
        const root = mkNode(this.host.root!, 'Menu', 0, 0, W, H);
        this.host.menuRoot = root;

        // 主界面背景：暗金纵向渐变 + 细斜纹 + 四周暗角，人物背后叠柔和暖金聚光。
        const skin = GD.skinDef(save.skins.selected);
        drawBackdrop(root, W, H, { accent: '#A95740', hatch: true, glow: false });
        const menuBg = this.host.sf('bg/main_blood');
        if (menuBg) {
            const bg = coverSprite(root, menuBg, W, H);
            bg.node.setSiblingIndex(1);
            setOpacity(bg.node, 200);
        }
        const heroGlow = mkNode(root, 'HeroGlow', 0, 96, W, 760);
        const heroGlowG = heroGlow.addComponent(Graphics);
        for (let i = 48; i >= 1; i--) {
            const k = i / 48;
            heroGlowG.fillColor = new Color(224, 120, 80, 2);
            heroGlowG.ellipse(0, 0, 280 * k, 350 * k);
            heroGlowG.fill();
        }
        // 立绘自带装饰边框，裁切后作为中央角色叠加；底部渐隐由暗色面板承接。
        const heroPortrait = this.host.sf(`skin/${skin.key}`);
        if (heroPortrait) {
            const portrait = innerPortrait(heroPortrait, 0.075, 0.045);
            const hero = mkSprite(root, portrait, 0, 96, 440, 584);
            setOpacity(hero.node, 238);
            // 复用 hero-soft 径向羽化，让矩形卡面边缘融进背景；uvRect 对齐裁切区域。
            if (this.host.heroEffect) {
                try {
                    if (!this.host.heroMat) {
                        this.host.heroMat = new Material();
                        this.host.heroMat.initialize({ effectAsset: this.host.heroEffect });
                    }
                    const uv = portrait && portrait.uv;
                    let uvValid = false;
                    if (uv && uv.length >= 8) {
                        let u0 = 1, v0 = 1, u1 = 0, v1 = 0;
                        for (let i = 0; i < 8; i += 2) {
                            u0 = Math.min(u0, uv[i]);
                            u1 = Math.max(u1, uv[i]);
                            v0 = Math.min(v0, uv[i + 1]);
                            v1 = Math.max(v1, uv[i + 1]);
                        }
                        // 必须是有效且有面积的 UV 范围，否则 shader 会把整张立绘 discard。
                        uvValid = [u0, v0, u1, v1].every(Number.isFinite)
                            && u1 - u0 > 0.05 && v1 - v0 > 0.05;
                        if (uvValid) this.host.heroMat.setProperty('uvRect', new Vec4(u0, v0, u1, v1));
                    }
                    // UV 异常时保留默认材质，至少保证人物正常显示。
                    if (uvValid) hero.customMaterial = this.host.heroMat;
                } catch (e) {
                    console.warn('[res] hero-soft material apply failed', e);
                }
            }
        }
        // 仅保留底部压暗承载控件；顶部改为纯透明，直接露出主界面背景。
        mkRect(root, '#0B0606', 0, -H / 2 + 180, W, 360, 92);
        if (!this.host.artBundle || Object.keys(this.host.sfs).length === 0) {
            mkLabel(root, '美术资源未加载 · 简化界面', 14, '#FF8A3D',
                0, top - 238, W - 80, 28);
        }

        // 顶部档案：头像 + 三项紧凑资源；背景与分隔条全部移除，保持纯透明。
        const profileX = -W / 2 + 66;
        const avatar = mkNode(root, 'Avatar', profileX, top - 72, 104, 104);
        // 白色六边形描边头像框（参考图样式）：深色底 + 米白描边
        const hexR = 50;
        const hx = [0, hexR * 0.866, hexR * 0.866, 0, -hexR * 0.866, -hexR * 0.866];
        const hy = [hexR, hexR * 0.5, -hexR * 0.5, -hexR, -hexR * 0.5, hexR * 0.5];
        const hg = avatar.addComponent(Graphics);
        hg.fillColor = uiHex('#15110D', 96);
        hg.moveTo(hx[0], hy[0]);
        for (let i = 1; i < 6; i++) hg.lineTo(hx[i], hy[i]);
        hg.close(); hg.fill();
        hg.lineWidth = 3;
        hg.strokeColor = uiHex('#EFE7D6', 235);
        hg.moveTo(hx[0], hy[0]);
        for (let i = 1; i < 6; i++) hg.lineTo(hx[i], hy[i]);
        hg.close(); hg.stroke();
        mkSigil(avatar, 'shield', 0, 0, 52, '#6E6250');
        const avatarImage = mkSprite(avatar, null, 0, 0, 94, 94);
        if (save.wxAvatarUrl) this.host.applyWxAvatar(avatarImage);
        tap(avatar, () => this.host.onWxProfileTap());
        this.host.mountWxProfileButton(avatar, 104, () => this.showMenu());
        const wxName = save.nicknameSource === 'wechat' && save.nickname ? save.nickname : '微信授权';
        const wxNameLabel = mkLabel(root, wxName, 21, save.nicknameSource === 'wechat' ? '#F4F0E8' : UI.dim,
            profileX, top - 145, 150, 32, { bold: true, wrap: false, outline: true });
        wxNameLabel.overflow = Label.Overflow.SHRINK;
        const goldBadge = mkResourceBadge(root, GD.formatNum(save.totalGold, true), -133, top - 67, 142,
            { icon: 'coin', iconFrame: this.host.sf('mainicon/gold'), iconW: 46, iconH: 23,
                textX: 25, textWidth: 82, fontSize: 18, fill: '#0A0404', fillAlpha: 96 });
            if (goldBadge.children[0]) goldBadge.children[0].angle = 65;
        const staminaBadge = mkResourceBadge(root, `${GD.formatNum(save.stamina, true)}/${STAMINA_MAX}`, 31, top - 67, 142,
            { icon: 'bolt', iconFrame: this.host.sf('mainicon/stamina'), iconW: 36, iconH: 48,
                textX: 24, textWidth: 84, fontSize: 18, color: '#77D7A5', fill: '#0A0404', fillAlpha: 96 });
        const treasureBadge = mkResourceBadge(root, GD.formatNum(save.treasure, true), 195, top - 67, 142,
            { icon: 'gem', iconFrame: this.host.sf('mainicon/treasure'), iconW: 34, iconH: 48,
                textX: 24, textWidth: 84, fontSize: 18, color: '#79BFE4', fill: '#0A0404', fillAlpha: 96 });
        tap(goldBadge, () => this.host.showResourceDetails('gold'));
        tap(staminaBadge, () => this.host.showResourceDetails('stamina'));
        tap(treasureBadge, () => this.host.showResourceDetails('treasure'));

        // ── 关卡展示区：默认选中最远的已解锁关；手动选择仍保留 ──
        const highestUnlocked = this.host.highestUnlockedStage();
        const requestedStage = this.host.menuStageId || highestUnlocked;
        const selectedStage = isStageUnlocked(requestedStage) ? requestedStage : highestUnlocked;
        this.host.menuStageId = selectedStage;
        const selectedDef = GD.getStageDef(selectedStage);
        const bestWave = selectedDef ? getStageProgress(selectedStage).bestWave : 0;

        // 背景遮罩层（完全透明，只保留关卡条和CTA）
        const stageBg = mkNode(root, 'StageBg', 0, -120, 480, 200);
        const bgG = stageBg.addComponent(Graphics);
        bgG.fillColor = uiHex('#1A1410', 0); bgG.roundRect(-240, -100, 480, 200, 14); bgG.fill();
        bgG.lineWidth = 2; bgG.strokeColor = uiHex('#79643D', 0); bgG.roundRect(-240, -100, 480, 200, 14); bgG.stroke();

        // 关卡切换条：保留主界面左右箭头、关卡名和最高波数。
        const switchBar = mkNode(root, 'StageSwitchBar', 0, -110, 360, 36);
        const hasPrevUnlocked = selectedStage > 1 && isStageUnlocked(selectedStage - 1);
        const hasNextUnlocked = selectedStage < GD.STAGE_DEFS.length && isStageUnlocked(selectedStage + 1);
        this.mkMenuStageArrow(switchBar, -150, 0, true, hasPrevUnlocked,
            () => {
                if (!hasPrevUnlocked) return;
                this.host.menuStageId = selectedStage - 1;
                this.showMenu();
            });
        this.mkMenuStageArrow(switchBar, 150, 0, false, hasNextUnlocked,
            () => {
                if (!hasNextUnlocked) return;
                this.host.menuStageId = selectedStage + 1;
                this.showMenu();
            });
        const stageNameLabel = mkLabel(switchBar, `第 ${selectedStage} 关`,
            TYPE.h3, UI.text, 0, 8, 160, 36, { bold: true, wrap: false, outline: true });
        stageNameLabel.overflow = Label.Overflow.SHRINK;
        mkLabel(switchBar, `最高波数 ${bestWave}`, TYPE.caption, STATE.success, 0, -18, 160, 20,
            { align: 'center', bold: true, wrap: false, outline: true });

        // 左右侧边栏（排行/成长/邮件/设置 与 商店/抽奖/签到/挂机）
        const leftX = -W / 2 + 58, rightX = W / 2 - 58;
        this.mkMenuIcon(root, 'rank', leftX, top - 315, '排行榜', () => this.host.showLeaderboard());
        this.mkMenuIcon(root, 'share', leftX, top - 420, '分享', () => {
            const ok = shareAppMessage({ title: `碎链者 · 我已推进到第 ${Math.max(1, Object.keys(save.stageProgress || {}).length)} 关，来挑战我` });
            if (!ok) this.host.toast('分享需在微信小游戏中打开');
        });
        this.mkMenuIcon(root, 'growth', leftX, top - 520, '成长',
            () => this.host.showAchievements(), { badge: getClaimableStageCount() > 0 });
        this.mkMenuIcon(root, 'mail', leftX, top - 625, '邮件', () => this.host.showMail());
        this.mkMenuIcon(root, 'settings', leftX, top - 730, '设置', () => this.host.showSettings());

        this.mkMenuIcon(root, 'shop', rightX, top - 315, '商店', () => this.host.showShop());
        this.mkMenuIcon(root, 'gacha', rightX, top - 420, '抽奖', () => this.host.showGacha());
        this.mkMenuIcon(root, 'signin', rightX, top - 622, '签到', () => this.host.showDailySign());
        const idleIcon = this.mkMenuIcon(root, 'idle', rightX, top - 720, '挂机',
            () => this.host.showIdleRewards());
        const idleTimeLabel = mkLabel(idleIcon, '', 14, '#D8C59D', 0, -57, 136, 20,
            { bold: true, wrap: false, outline: true });
        const paintIdleTime = (): void => {
            const status = getIdleStatus();
            const totalSec = Math.floor(status.reward.ms / 1000);
            const hh = Math.floor(totalSec / 3600);
            const mm = Math.floor(totalSec % 3600 / 60);
            const ss = totalSec % 60;
            idleTimeLabel.string = status.full
                ? '已满 12:00:00'
                : `${`${hh}`.padStart(2, '0')}:${`${mm}`.padStart(2, '0')}:${`${ss}`.padStart(2, '0')}`;
            idleTimeLabel.color = uiHex(status.full ? '#F0CF72' : '#C7B48D');
        };
        paintIdleTime();
        this.host.menuIdleTick = () => {
            if (!idleTimeLabel.isValid || !this.host.menuRoot || !this.host.menuRoot.isValid || this.host.overlay) {
                this.host.stopMenuIdleTick();
                return;
            }
            paintIdleTime();
        };
        this.host.schedule(this.host.menuIdleTick, 1);

        // CTA 主按钮：放大并水平居中，底部与属性栏保留间距。
        this.mkMainAction(root, 0, -216, 420, 104, '开始征战',
            `消耗 ${STAMINA_COST_PER_RUN} 点体力 · 每 10 波有宝箱`,
            () => this.host.showSortie(selectedStage));

        // 账号等级与六项属性共用一块成长底板，数值均来自当前存档。
        const AP = ACCOUNT_PANEL;
        // 属性栏整体下移靠近底部导航，保留少量间距不相互遮挡。
        const barY = -H / 2 + 321;
        const panelCenterY = barY - AP.barY;
        const attrFirstY = panelCenterY + AP.firstRowY;
        const attrRowGap = AP.rowGap;
        mkCard(root, 0, panelCenterY, AP.width, AP.height, {
            fill: METAL.base, topFill: METAL.raised, bottomFill: METAL.well,
            stroke: METAL.edgeSoft, strokeWidth: 1.6, level: 'card', shadow: false,
        });
        const accountLevelBtn = mkNode(root, 'AccountLevel', -242, barY, 190, 52);
        const levelHelp = mkNode(accountLevelBtn, 'LevelHelp', -79, 0, 30, 30);
        const helpG = levelHelp.addComponent(Graphics);
        helpG.fillColor = uiHex('#332A1B', 255);
        helpG.circle(0, 0, 12); helpG.fill();
        helpG.lineWidth = 1.6; helpG.strokeColor = uiHex('#C9AC6C', 255);
        helpG.circle(0, 0, 12); helpG.stroke();
        mkLabel(levelHelp, '?', TYPE.bodyS, '#F4D88E', 0, 1, 24, 24,
            { bold: true, wrap: false });
        tap(levelHelp, () => this.host.showAccountLevel());
        const levelTitle = mkLabel(accountLevelBtn,
            `Lv.${save.accountLevel} ${accountTitle(save.accountLevel)}`,
            28, '#F4E7CE', 55, 0, 230, 46, { bold: true, wrap: false, align: 'left' });
        levelTitle.overflow = Label.Overflow.SHRINK;
        // 顶部资源栏已显示军资余额，这里仅保留每秒产出；升级费用仍在右侧费用框。
        const incomeLabel = mkLabel(root, `${GD.formatNum(accountCoinsPerSecond(save.accountLevel))}/S`,
            22, '#FFFFFF', AP.balanceX, barY, 116, 36, { bold: true, wrap: false });
        incomeLabel.overflow = Label.Overflow.SHRINK;

        const levelCost = accountLevelCost(save.accountLevel);
        const barGoldArt = this.mkMainArtIcon(root, 'gold', AP.levelCostIconX, barY, 42, 23);
        if (barGoldArt) barGoldArt.node.angle = 65;
        else mkSigil(root, 'coin', AP.levelCostIconX, barY, 30, '#D3AF5D');
        mkRect(root, '#09090A', AP.levelCostX, barY, AP.levelCostW, 44, 255, 7, '#514435', 1.2);
        const levelCostLabel = mkLabel(root, levelCost === null ? '已满级' : GD.formatNum(levelCost),
            levelCost === null ? 16 : 22,
            levelCost === null ? UI.dim : '#FFFFFF',
            AP.levelCostX, barY, AP.levelCostW - 10, 36, { bold: true, wrap: false });
        levelCostLabel.overflow = Label.Overflow.SHRINK;

        const levelPlus = mkCard(root, AP.levelPlusX, barY, AP.levelPlusSize, AP.levelPlusSize, {
            fill: levelCost === null ? METAL.raised : STATE.plusFill,
            topFill: levelCost === null ? '#4A4E55' : '#72C29C',
            stroke: levelCost === null ? '#6A6F78' : '#A6E0C3', radius: 8, shadow: false,
        });
        mkLabel(levelPlus, '+', 24, levelCost === null ? '#8F949C' : '#F2FFF6',
            0, 1, 30, 32, { bold: true, wrap: false });
        if (levelCost !== null) {
            tap(levelPlus, () => {
                const result = upgradeAccountLevel();
                if (!result.ok) {
                    if (result.reason === 'poor') this.host.toast(`军资不足 · 还需 ${GD.formatNum(result.shortage)}`);
                    else if (result.reason === 'max') this.host.toast('等级已满');
                    return;
                }
                audioMgr.play('upgrade', 0.7, 120);
                this.showMenu();
            });
        }

        // 等级与六项属性共用一块成长底板：顶部账号信息，下方三行两列属性。
        const colW = AP.colW, colX = AP.colX;
        ACCOUNT_STAT_DEFS.forEach((def, i) => {
            const col = i % 2;
            const line = Math.floor(i / 2);
            this.mkAccountStatRow(root, colX[col], attrFirstY - line * attrRowGap, colW,
                def.key);
        });

        // 五项金属导航：宠物在技能左侧，中间「主界面」对应当前页面。
        // 五项导航统一使用与「宠物」一致的线性纹章图标，不再混用不同风格的位图。
        const nav: { key: IconKey; text: string; fn: () => void; selected?: boolean }[] = [
            { key: 'pet', text: '宠物', fn: () => this.host.showPets() },
            { key: 'skill', text: '技能', fn: () => this.host.showSkills() },
            { key: 'battle', text: '主界面', selected: true, fn: () => this.showMenu() },
            { key: 'skins', text: '皮肤', fn: () => this.host.showMatrixGrowth() },
            { key: 'dungeon', text: '副本', fn: () => this.host.showDungeon() },
        ];
        const navW = W / 5, navY = -H / 2 + 40;
        nav.forEach((item, i) => {
            const selected = item.selected === true;
            const x = (i - 2) * navW;
            const y = navY;
            // 底部导航底板改为透明：图标与文字直接叠在界面上，选中态仅用亮色与细铜线提示。
            const card = mkNode(root, `Nav_${item.text}`, x, y, navW - 8, 78);
            mkIcon(card, item.key, 0, 13, ICON_SIZE.nav, {
                state: selected ? 'active' : 'default',
            });
            if (selected) mkRect(card, '#E58961', 0, -35, 42, 3, 225, 1.5);
            mkLabel(card, item.text, 16,
                selected ? '#FFF0DC' : '#F5E7DC',
                0, -23, navW - 16, 26, { bold: selected, wrap: false });
            tap(card, item.fn);
        });
        // 昵称修复/云端校验提示在主界面建好后弹出
        this.host.scheduleOnce(() => this.host.flushPendingNotice(), 0.1);
    }
}
