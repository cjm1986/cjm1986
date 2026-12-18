import { Node, Sprite } from 'cc';
import { BlockInputEvents, Graphics, Label, SpriteFrame } from 'cc';
import { audioMgr } from '../../AudioMgr';
import { PET_DEFS } from '../../Pets';
import { buyShopItem, drawPetSkillGacha, GACHA_FREE_MAX, GACHA_SINGLE_COST, GACHA_TEN_COST, GachaDrawResult, getGachaFreeStatus, getShopStatus, refreshShopStock, save, ShopItemStatus, shopRefreshRemainMs } from '../../SaveData';
import { ShopCategory, shopDiscountText } from '../../Shop';
import { SKILL_DEFS } from '../../Skills';
import { animateScreenIn, CHAIN, METAL, mkButton, mkCard, mkLabel, mkNode, mkPageHeader, mkRect, mkResourceBadge, mkScrim, mkSigil, mkSkillIcon, mkSprite, SigilKind, SKILL_ICON_SIZE, tap, TYPE, UI, UI_THEMES, uiHex, wxTopInset } from '../../UIKit';
import * as GD from '../../GameData';

/**
 * 财宝商店与召唤（抽卡）。
 *
 * 从 GameRoot.ts 迁出：商店分类与每日限购、商品卡、召唤十连、召唤结果展示。
 * 界面状态仍挂在 GameRoot 上，这里只通过 host 读写。
 */
export interface ShopScreenHost {
    statIcon: any;
    shopCountdownTick: any;
    unschedule: any;
    gachaCountdownTick: any;
    menuIdleTick: any;
    shopCategory: any;
    W: any;
    H: any;
    openScreen: any;
    showMenu: any;
    sf: any;
    toast: any;
    overlay: any;
    schedule: any;
    mkSoulIcon: any;
}

export class ShopScreen {
    constructor(private host: ShopScreenHost) {}

    stopShopCountdown(): void {
        if (!this.host.shopCountdownTick) return;
        this.host.unschedule(this.host.shopCountdownTick);
        this.host.shopCountdownTick = null;
    }

    stopGachaCountdown(): void {
        if (!this.host.gachaCountdownTick) return;
        this.host.unschedule(this.host.gachaCountdownTick);
        this.host.gachaCountdownTick = null;
    }

    stopMenuIdleTick(): void {
        if (!this.host.menuIdleTick) return;
        this.host.unschedule(this.host.menuIdleTick);
        this.host.menuIdleTick = null;
    }

    showShop(category: ShopCategory = this.host.shopCategory): void {
        const W = this.host.W, H = this.host.H, top = H / 2 - wxTopInset();
        this.stopShopCountdown();
        // 旧碎片商品已全部下架，商店只保留常用补给。
        category = 'supply';
        this.host.shopCategory = category;
        const status = getShopStatus(new Date(), category);
        const theme = UI_THEMES.shop;
        // 商店整屏背景与抽奖页完全一致；商品柜与标题仍保留商店自身配色。
        const ov = this.host.openScreen('Shop', () => this.host.showMenu(), { theme: UI_THEMES.talent });
        mkPageHeader(ov, '商店', top, () => this.host.showMenu(), '',
            { ornaments: false, divider: false, theme });
        mkResourceBadge(ov, GD.formatNum(status.treasure, true), 0, top - 116, 220,
            { icon: 'gem', iconFrame: this.host.sf('mainicon/treasure'), iconSize: 30,
                fontSize: 22, color: '#79BFE4', fill: '#090D10' });

        // 主面板与抽奖页同宽、同上下边界，商品和刷新栏全部收进面板内。
        const panelW = 574;
        const machineTop = top - 184;
        const machineBottom = -348;
        const machineH = Math.max(610, machineTop - machineBottom);
        const machineCY = (machineTop + machineBottom) / 2;
        mkCard(ov, 0, machineCY, panelW, machineH, {
            fill: METAL.base, topFill: METAL.raised, bottomFill: METAL.well,
            stroke: METAL.edge, strokeWidth: 2, level: 'modal',
            glow: CHAIN.gold, glowAlpha: 16, shadow: false,
        });
        // 面板空白处拦截触摸，避免点格子之间的空隙穿透到下层界面。
        const panelBlock = mkNode(ov, 'ShopPanelInput', 0, machineCY, panelW - 16, machineH - 16);
        panelBlock.addComponent(BlockInputEvents);

        // 内层商品柜和刷新栏均对齐抽奖预览区的 514px 内容宽度。
        const contentW = 514;
        const gridPad = 14;
        const gridContentW = contentW - gridPad * 2;
        const gap = 10;
        const columns = 3;
        const rows = Math.ceil(status.items.length / columns);
        const cardW = (gridContentW - gap * (columns - 1)) / columns;
        const rowGap = 10;
        // 商品柜外框顶边与抽奖奖池外框顶边使用同一基准。
        const gridTop = machineTop - 27;
        const footerH = 124;
        const footerY = machineBottom + 78;
        // 卡片底边 + 8px 柜体内边距 + 14px 栏间距 = 刷新栏顶边。
        const gridBottom = footerY + footerH / 2 + 22;
        const gridH = gridTop - gridBottom;
        const cardH = (gridH - rowGap * (rows - 1)) / rows;
        const gridCenterY = (gridTop + gridBottom) / 2;
        mkCard(ov, 0, gridCenterY, contentW, gridH + 16, {
            fill: '#110E0A', topFill: '#241C13', bottomFill: '#080706',
            stroke: '#5C4B32', strokeWidth: 1.6, radius: 10, shadow: false,
        });

        // 三列始终等宽并贴齐柜体内边距；行高承接剩余空间，内部按上下分区排版。
        status.items.forEach((item, i) => {
            const col = i % columns;
            const row = Math.floor(i / columns);
            const x = -contentW / 2 + gridPad + cardW / 2 + col * (cardW + gap);
            const y = gridTop - cardH / 2 - row * (cardH + rowGap);
            this.mkShopItemCard(ov, item, x, y, cardW, cardH);
        });

        mkCard(ov, 0, footerY, contentW, footerH, {
            fill: '#151711', topFill: '#293024', bottomFill: '#0A0B08',
            stroke: '#61745A', strokeWidth: 2, radius: 10, shadow: false,
        });
        const footerBlock = mkNode(ov, 'ShopFooterInput', 0, footerY, contentW - 12, footerH - 12);
        footerBlock.addComponent(BlockInputEvents);
        const footerTextW = 210;
        const footerTextX = -contentW / 2 + gridPad + footerTextW / 2;
        mkLabel(ov, '自动刷新倒计时', 14, UI.muted, footerTextX, footerY + 27, footerTextW, 22,
            { align: 'left', wrap: false });
        const countdown = mkLabel(ov, '00:00:00', 22, '#E9E1CF', footerTextX, footerY - 2,
            footerTextW, 28, { align: 'left', bold: true, wrap: false });
        const refreshW = 232;
        const refreshX = contentW / 2 - gridPad - refreshW / 2;
        mkButton(ov, '刷新库存', refreshX, machineBottom + 88, () => {
            const result = refreshShopStock();
            if (!result.ok) {
                this.host.toast(`财宝不足 · 刷新需要 ${result.cost}`);
                return;
            }
            audioMgr.play('upgrade', 0.65, 120);
            this.showShop(category);
            this.host.toast('已刷新今日限购次数');
        }, {
            width: refreshW, height: 78, fontSize: 22, icon: 'gem', subtitle: `${status.refreshCost} 财宝`,
            variant: 'primary', enabled: status.treasure >= status.refreshCost,
        });

        mkLabel(ov, '每日 0 点自动刷新 · 手动刷新仅重置限购',
            11, UI.dim, 0, footerY - 46, contentW - 36, 18, { wrap: false });
        const tick = (): void => {
            if (!countdown.isValid || !this.host.overlay || this.host.overlay.name !== 'Shop') {
                this.stopShopCountdown();
                return;
            }
            const remainSec = Math.ceil(shopRefreshRemainMs() / 1000);
            const hh = Math.floor(remainSec / 3600);
            const mm = Math.floor(remainSec % 3600 / 60);
            const ss = remainSec % 60;
            countdown.string = `${`${hh}`.padStart(2, '0')}:${`${mm}`.padStart(2, '0')}:${`${ss}`.padStart(2, '0')}`;
            if (remainSec <= 0) this.showShop(this.host.shopCategory);
        };
        this.host.shopCountdownTick = tick;
        this.host.schedule(tick, 1);
        tick();
        animateScreenIn(ov);
    }

    gachaItemVisual(kind: 'pet' | 'skill' | 'fragment', key: string): {
        icon: SigilKind;
        color: string;
        image: SpriteFrame | null;
        artKey: string;
    } {
        if (kind === 'pet') {
            const pet = PET_DEFS.find(p => p.key === key);
            if (pet) {
                return {
                    icon: pet.sigil,
                    color: pet.color,
                    image: this.host.sf(`pet/${pet.key}`),
                    artKey: pet.key,
                };
            }
        } else if (kind === 'skill') {
            const skill = SKILL_DEFS.find(s => s.key === key);
            if (skill) {
                return {
                    icon: this.host.statIcon(skill.stat),
                    color: '#9FD8B4',
                    image: this.host.sf(`skill/${skill.stat}`),
                    artKey: skill.stat,
                };
            }
        }
        return { icon: 'soul', color: '#E0C58D', image: this.host.sf('mainicon/soul'), artKey: key };
    }

    showGacha(): void {
        const W = this.host.W, H = this.host.H, top = H / 2 - wxTopInset();
        this.stopGachaCountdown();
        const theme = UI_THEMES.talent;
        const ov = this.host.openScreen('Gacha', () => this.host.showMenu(), { theme });
        mkPageHeader(ov, '抽奖', top, () => this.host.showMenu(), '',
            { ornaments: false, divider: false, theme });
        mkResourceBadge(ov, GD.formatNum(save.treasure, true), 0, top - 116, 220,
            { icon: 'gem', iconFrame: this.host.sf('mainicon/treasure'), iconSize: 30,
                fontSize: 22, color: '#79BFE4', fill: '#090D10' });

        const free = getGachaFreeStatus();
        const machineTop = top - 184;
        const machineBottom = -348;
        const machineH = Math.max(610, machineTop - machineBottom);
        const machineCY = (machineTop + machineBottom) / 2;
        mkCard(ov, 0, machineCY, 574, machineH, {
            fill: METAL.base, topFill: METAL.raised, bottomFill: METAL.well,
            stroke: METAL.edge, strokeWidth: 2, level: 'modal',
            glow: CHAIN.gold, glowAlpha: 18, shadow: false,
        });
        for (const sx of [-1, 1]) {
            for (const sy of [-1, 1]) {
                const screw = mkNode(ov, 'MachineScrew', sx * 258, machineCY + sy * (machineH / 2 - 28), 22, 22);
                const g = screw.addComponent(Graphics);
                g.fillColor = uiHex(CHAIN.dark, 255); g.circle(0, 0, 7); g.fill();
                g.strokeColor = uiHex(CHAIN.hi, 190); g.lineWidth = 1.2; g.circle(0, 0, 7); g.stroke();
                g.moveTo(-4, 0); g.lineTo(4, 0); g.stroke();
            }
        }
        mkRect(ov, '#66501F', 0, machineTop - 13, 118, 10, 220, 5);

        const screenTop = machineTop - 28;
        const screenH = Math.max(420, machineH - 250);
        const screenBottom = screenTop - screenH;
        const screenCY = (screenTop + screenBottom) / 2;
        mkCard(ov, 0, screenCY, 514, screenH + 18, {
            fill: '#070B0D', topFill: '#15232A', bottomFill: '#050607',
            stroke: '#8ED8D2', strokeWidth: 2, radius: 14, shadow: false,
        });
        mkRect(ov, '#0A1115', 0, screenCY, 486, screenH - 8, 255, 9, '#2C4B55', 1);

        const slotW = 92, slotH = 92;
        const xs = [-174, -58, 58, 174];
        const row0 = screenTop - 65;
        const row3 = screenBottom + 88;
        const rowGap = (row0 - row3) / 3;
        const rowYs = [row0, row0 - rowGap, row0 - rowGap * 2, row3];
        const positions: [number, number][] = [];
        for (let col = 0; col < 4; col++) positions.push([xs[col], rowYs[0]]);
        positions.push([xs[0], rowYs[1]], [xs[3], rowYs[1]]);
        positions.push([xs[0], rowYs[2]], [xs[3], rowYs[2]]);
        for (let col = 0; col < 4; col++) positions.push([xs[col], rowYs[3]]);
        // 奖池预览：6 项技能精通与 6 只宠物交替展示，实际包含全部宠物与技能。
        const previewEntries: {
            name: string; color: string; icon: SigilKind; image: SpriteFrame | null;
            artKey: string; artKind: 'skill' | 'pet';
        }[] = [];
        for (let i = 0; i < 6; i++) {
            const skill = SKILL_DEFS[i];
            if (skill) {
                previewEntries.push({ name: skill.name, artKind: 'skill', ...this.gachaItemVisual('skill', skill.key) });
            }
            const pet = PET_DEFS[i];
            if (pet) previewEntries.push({ name: pet.name, artKind: 'pet', ...this.gachaItemVisual('pet', pet.key) });
        }
        positions.forEach(([x, y], i) => {
            const entry = previewEntries[i] || previewEntries[previewEntries.length - 1];
            const coolTone = i % 2 === 0;
            const color = entry ? entry.color : '#E6B85C';
            mkCard(ov, x, y, slotW, slotH, {
                fill: '#0B1015', topFill: coolTone ? '#182C35' : '#2B2130',
                bottomFill: '#07080A', stroke: color, strokeWidth: 1.8, radius: 8, shadow: false,
            });
            if (entry?.image) {
                if (entry.artKind === 'skill') mkSkillIcon(ov, entry.image, entry.artKey, x, y + 11, SKILL_ICON_SIZE.gacha);
                else mkSprite(ov, entry.image, x, y + 11, 62, 62);
            } else mkSigil(ov, entry ? entry.icon : 'paw', x, y + 11, 38, color, 245);
            mkLabel(ov, entry ? entry.name : '随机', 13, '#E8E0D0', x, y - 33, 86, 20,
                { bold: true, wrap: false });
        });

        const centerY = (rowYs[1] + rowYs[2]) / 2;
        const centerH = Math.max(176, rowGap * 1.75);
        mkCard(ov, 0, centerY, 214, centerH, {
            fill: '#101519', topFill: '#26323A', stroke: '#66777B',
            strokeWidth: 1.4, radius: 8, shadow: false,
        });
        mkLabel(ov, '免费次数', 18, '#C8D2D0', 0, centerY + centerH / 2 - 32, 180, 26,
            { wrap: false });
        mkLabel(ov, `${free.charges}/${free.max}`, TYPE.h1, '#FFF0A8', 0, centerY + 8, 190, 54,
            { bold: true, wrap: false });
        const statusLabel = mkLabel(ov, free.charges >= free.max ? '次数已满' : '下次恢复',
            16, '#9FE2B0', 0, centerY - 43, 180, 24, { wrap: false });
        const timeLabel = mkLabel(ov, '', 20, '#F4D36E', 0, centerY - 72, 190, 28,
            { bold: true, wrap: false });

        const formatCountdown = (sec: number): string => {
            const hh = Math.floor(sec / 3600);
            const mm = Math.floor(sec % 3600 / 60);
            const ss = sec % 60;
            return `${`${hh}`.padStart(2, '0')}:${`${mm}`.padStart(2, '0')}:${`${ss}`.padStart(2, '0')}`;
        };
        const paintCountdown = (status: ReturnType<typeof getGachaFreeStatus>): void => {
            timeLabel.string = status.charges >= status.max
                ? `每2小时恢复1次` : formatCountdown(status.remainSec);
        };
        paintCountdown(free);
        mkLabel(ov, '奖池预览 · 宠物 / 技能各 50%', 14, '#8EA3A8', 0, screenBottom + 25, 450, 22,
            { wrap: false });

        const goY = machineBottom + 88;
        mkButton(ov, free.canDraw ? `GO · 免费 ${free.charges}` : 'GO · 恢复中', 0, goY, () => {
            this.performGacha(1, true);
        }, {
            width: 396, height: 92, fontSize: TYPE.h2,
            variant: free.canDraw ? 'hero' : 'disabled',
            strokeWidth: 2.4,
        });
        mkLabel(ov, `每2小时恢复1次 · 最多存${GACHA_FREE_MAX}次`, TYPE.micro, UI.dim,
            0, machineBottom + 177, 420, 24, { bold: true, wrap: false });

        const paidY = machineBottom - 40;
        mkButton(ov, `财宝单抽 ${GACHA_SINGLE_COST}`, -143, paidY, () => this.performGacha(1),
            { width: 266, height: 60, fontSize: 20, variant: 'secondary' });
        mkButton(ov, `财宝十连 ${GACHA_TEN_COST}`, 143, paidY, () => this.performGacha(10),
            { width: 266, height: 60, fontSize: 20, variant: 'secondary' });
        mkLabel(ov, '每次获得同名宠物或同名技能道具 · 满级后转为战魂 +5', 14, UI.dim,
            0, paidY - 56, W - 80, 26, { wrap: false });
        let lastCharges = free.charges;
        const tick = (): void => {
            if (!timeLabel.isValid || !this.host.overlay || this.host.overlay.name !== 'Gacha') {
                this.stopGachaCountdown();
                return;
            }
            if (this.host.overlay?.getChildByName('GachaResult')) return;
            const status = getGachaFreeStatus();
            if (status.charges !== lastCharges) {
                this.showGacha();
                return;
            }
            lastCharges = status.charges;
            statusLabel.string = status.charges >= status.max ? '次数已满' : '下次恢复';
            paintCountdown(status);
        };
        this.host.gachaCountdownTick = tick;
        this.host.schedule(tick, 1);
        animateScreenIn(ov);
    }

    performGacha(times: 1 | 10, free = false): void {
        const result = drawPetSkillGacha(times, free);
        if (!result.ok) {
            if (result.reason === 'poor') this.host.toast(`财宝不足 · 还需 ${result.shortage}`);
            else if (result.reason === 'cooldown') {
                const sec = Math.max(0, result.remainSec || 0);
                const hh = Math.floor(sec / 3600);
                const mm = Math.floor(sec % 3600 / 60);
                const ss = sec % 60;
                this.host.toast(`免费次数恢复中 · ${hh > 0 ? `${hh}时` : ''}${mm}分${ss}秒`);
            } else this.host.toast('当前无法抽奖');
            return;
        }
        audioMgr.play('reward', 0.8, 120);
        this.showGacha();
        this.showGachaResult(result);
    }

    showGachaResult(result: GachaDrawResult): void {
        const W = this.host.W, H = this.host.H;
        const parent = this.host.overlay;
        if (!parent || !parent.isValid) return;
        const layer = mkScrim(parent, W, H, { edgeAlpha: 150 });
        layer.name = 'GachaResult';
        layer.addComponent(BlockInputEvents);

        const rewards = result.rewards;
        const cols = 3;
        const rowCount = Math.ceil(rewards.length / cols);
        const panelW = Math.min(520, W - 56);
        const headerH = 108;
        const footerH = 96;
        const maxPanelH = Math.min(760, H - 90);
        const maxGridH = Math.max(120, maxPanelH - headerH - footerH);
        let gapX = 12;
        let gapY = 14;
        let cardW = (panelW - 48 - gapX * (cols - 1)) / cols;
        let cardH = 76;
        const rawGridH = rowCount * cardH + Math.max(0, rowCount - 1) * gapY;
        const gridScale = Math.min(1, maxGridH / Math.max(1, rawGridH));
        cardW *= gridScale;
        cardH *= gridScale;
        gapX *= gridScale;
        gapY *= gridScale;
        const gridH = rowCount * cardH + Math.max(0, rowCount - 1) * gapY;
        const panelH = Math.max(340, headerH + gridH + footerH);
        const panel = mkCard(layer, 0, 0, panelW, panelH, {
            fill: '#17140F', topFill: '#352A1C', bottomFill: '#0B0B09',
            stroke: '#D8B76A', strokeWidth: 1.8, radius: 12,
            glow: '#D8B76A', glowAlpha: 35, shadow: false,
        });
        panel.addComponent(BlockInputEvents);
        const top = panelH / 2;
        mkLabel(panel, result.draws === 10 ? '十连结果' : '抽取结果', 32, '#FFF0D2',
            0, top - 46, panelW - 90, 44, { bold: true, wrap: false });
        mkLabel(panel, `共 ${result.draws} 次 · ${result.free ? '免费抽取' : `消耗 ${result.cost} 财宝`}`,
            17, UI.muted, 0, top - 84, panelW - 80, 26, { wrap: false });

        const gridCenterY = (footerH - headerH) / 2;
        const firstRowY = gridCenterY + gridH / 2 - cardH / 2;
        rewards.forEach((item, i) => {
            const row = Math.floor(i / cols);
            const col = i % cols;
            const rowStart = row * cols;
            const rowCountThisRow = Math.min(cols, rewards.length - rowStart);
            const rowW = rowCountThisRow * cardW + (rowCountThisRow - 1) * gapX;
            const x = -rowW / 2 + cardW / 2 + col * (cardW + gapX);
            const y = firstRowY - row * (cardH + gapY);
            const visual = this.gachaItemVisual(item.kind, item.key);
            mkCard(panel, x, y, cardW, cardH, {
                fill: '#0E1012', topFill: '#202326', bottomFill: '#07080A',
                stroke: visual.color, strokeWidth: 1.3, radius: 8,
                glow: visual.color, glowAlpha: 12, shadow: false,
            });

            const iconSize = Math.min(50 * gridScale, cardH - 20);
            const iconX = x - cardW / 2 + 34 * gridScale;
            if (visual.image) {
                if (item.kind === 'skill') {
                    const icon = mkSkillIcon(panel, visual.image, visual.artKey,
                        iconX, y, SKILL_ICON_SIZE.gacha);
                    icon.node.setScale(iconSize / SKILL_ICON_SIZE.gacha,
                        iconSize / SKILL_ICON_SIZE.gacha, 1);
                } else if (item.kind === 'fragment') {
                    this.host.mkSoulIcon(panel, iconX, y, iconSize);
                } else mkSprite(panel, visual.image, iconX, y, iconSize, iconSize);
            } else mkSigil(panel, visual.icon, iconX, y, iconSize * 0.62, visual.color, 240);

            // 只保留图标与右侧数量；最后一行和单个奖励均按实际宽度居中。
            const countLabel = mkLabel(panel, `×${item.amount}`, 21 * gridScale,
                item.unlocked ? '#9BD46B' : UI.gold,
                x + (cardW / 2 - 36 * gridScale), y, cardW - 70 * gridScale, 32 * gridScale,
                { align: 'left', bold: true, wrap: false });
            countLabel.overflow = Label.Overflow.SHRINK;
        });

        mkButton(panel, '确认', 0, -panelH / 2 + 44, () => {
            if (layer.isValid) layer.destroy();
            this.showGacha();
        }, { width: Math.min(300, panelW - 80), height: 58, fontSize: 23, variant: 'primary' });
    }

    mkShopItemCard(parent: Node, item: ShopItemStatus, x: number, y: number,
        w: number, h: number): void {
        const def = item.def;
        const dim = item.soldOut;
        const accent = dim ? '#555047' : def.color;
        const compact = h < 198;
        const card = mkCard(parent, x, y, w, h, {
            fill: dim ? '#11100E' : '#1C1711',
            topFill: dim ? '#181713' : '#30261A',
            bottomFill: '#0A0907', stroke: accent,
            strokeWidth: item.soldOut ? 1.2 : 1.7, radius: 8, shadow: false,
        });
        tap(card, () => {
            if (item.soldOut) {
                this.host.toast('今日已售罄，可消耗财宝刷新限购');
                return;
            }
            const result = buyShopItem(def.key);
            if (!result.ok) {
                if (result.reason === 'poor') this.host.toast(`财宝不足 · 还需 ${result.shortage || 0}`);
                else if (result.reason === 'soldout') this.host.toast('今日已售罄');
                else if (result.reason === 'stamina_full') this.host.toast('体力已满，先消耗一些再来购买');
                else this.host.toast('商品暂不可购买');
                return;
            }
            audioMgr.play('upgrade', 0.7, 120);
            this.showShop(this.host.shopCategory);
            this.host.toast(`购买成功 · ${def.amountText}`);
        });

        // 顶行与价格条分别贴齐卡片上下基准，中段图标、数量和余量作为一组居中。
        const headerY = h / 2 - (compact ? 23 : 28);
        const badgeR = compact ? 17 : 20.5;
        const badgeX = w / 2 - badgeR - (compact ? 8 : 7);
        const titleLeft = -w / 2 + 10;
        const titleRight = badgeX - badgeR - 5;
        const titleW = Math.max(48, titleRight - titleLeft);
        const nameLabel = mkLabel(card, def.name, compact ? 14 : 16,
            dim ? UI.dim : UI.text, (titleLeft + titleRight) / 2, headerY,
            titleW, compact ? 22 : 26, { align: 'left', bold: true, wrap: false });
        nameLabel.overflow = Label.Overflow.SHRINK;
        const badge = mkNode(card, 'DiscountBadge', badgeX, headerY, badgeR * 2, badgeR * 2);
        const bg = badge.addComponent(Graphics);
        bg.fillColor = uiHex('#3A2412', dim ? 150 : 245);
        bg.circle(0, 0, badgeR); bg.fill();
        bg.lineWidth = 1.8; bg.strokeColor = uiHex(dim ? '#5B5346' : '#D6A44D');
        bg.circle(0, 0, badgeR); bg.stroke();
        mkLabel(badge, shopDiscountText(def), compact ? 12 : 14,
            dim ? UI.dim : '#FFD77B', 0, 0, badgeR * 2 - 4, badgeR + 4,
            { bold: true, wrap: false });

        const priceH = compact ? 38 : 42;
        const priceY = -h / 2 + (compact ? 27 : 31);
        const priceTop = priceY + priceH / 2;
        const headerBottom = headerY - (compact ? 13 : 15);
        const middleTop = headerBottom - 4;
        const middleBottom = priceTop + 4;
        const middleAvail = Math.max(0, middleTop - middleBottom);
        const baseIconH = compact ? 28 : 48;
        const amountH = compact ? 18 : 22;
        const remainH = compact ? 15 : 18;
        const baseIconGap = compact ? 2 : 5;
        const amountRemainGap = compact ? 0 : 2;
        let iconH = Math.min(baseIconH, Math.max(0,
            middleAvail - amountH - remainH - amountRemainGap - baseIconGap));
        // 空间过少时不绘制小图标和图标间距，避免数量、余量与标题或价格重叠。
        const showIcon = iconH >= 16;
        if (!showIcon) iconH = 0;
        const iconAmountGap = showIcon ? baseIconGap : 0;
        const middleH = iconH + iconAmountGap + amountH + amountRemainGap + remainH;
        const groupTop = (middleTop + middleBottom) / 2 + middleH / 2;
        const iconY = groupTop - iconH / 2;
        const amountY = iconH > 0
            ? iconY - iconH / 2 - iconAmountGap - amountH / 2
            : groupTop - amountH / 2;
        const remainY = amountY - amountH / 2 - amountRemainGap - remainH / 2;

        if (showIcon) {
            mkRect(card, '#090C0D', 0, iconY, compact ? 42 : 64, iconH, 235, 8, accent, 1.4);
            const frame = def.kind === 'gold' ? this.host.sf('mainicon/gold')
                : def.kind === 'stamina' ? this.host.sf('mainicon/stamina')
                    : def.kind === 'skinFragments' ? this.host.sf('mainicon/soul') : null;
            if (def.kind === 'skinFragments' && frame) {
                this.host.mkSoulIcon(card, 0, iconY, iconH - 4);
            } else if (frame) {
                const frameNode = mkSprite(card, frame, 0, iconY,
                    def.kind === 'gold' ? (compact ? 40 : 54) : iconH - 6,
                    def.kind === 'gold' ? iconH * 0.58 : iconH - 6);
                if (def.kind === 'gold') frameNode.node.angle = 65;
            } else {
                mkSigil(card, def.icon, 0, iconY, Math.min(40, iconH - 6), accent, dim ? 110 : 245);
            }
        }
        const amountLabel = mkLabel(card, def.amountText, compact ? 13 : 15,
            dim ? UI.dim : '#E9DFCA', 0, amountY, w - 16, amountH,
            { bold: true, wrap: false });
        amountLabel.overflow = Label.Overflow.SHRINK;
        const remainLabel = mkLabel(card,
            item.soldOut ? '今日已售罄' : `今日剩余 ${item.remaining}/${def.dailyLimit}`,
            compact ? 10 : 12, item.soldOut ? '#D7B26B' : UI.dim,
            0, remainY, w - 14, remainH, { wrap: false });
        remainLabel.overflow = Label.Overflow.SHRINK;

        mkRect(card, '#090806', 0, priceY, w - 14, priceH, 235, 7, '#4C3C27', 1);
        const priceText = GD.formatNum(item.price);
        const priceFont = compact ? 20 : 22;
        let priceTextW = 0;
        for (const ch of priceText) {
            priceTextW += /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/.test(ch)
                ? priceFont : priceFont * 0.58;
        }
        priceTextW = Math.min(priceTextW + 4, w - 58);
        const priceGroupW = 20 + 6 + priceTextW;
        const priceGroupLeft = -priceGroupW / 2;
        mkSigil(card, 'gem', priceGroupLeft + 10, priceY, 20,
            '#79BFE4', dim ? 100 : 245);
        const priceLabel = mkLabel(card, priceText, priceFont,
            item.soldOut ? UI.dim : item.affordable ? '#EAF4FA' : '#E8897C',
            priceGroupLeft + 26 + priceTextW / 2, priceY, priceTextW, priceH - 6,
            { align: 'left', bold: true, wrap: false });
        priceLabel.overflow = Label.Overflow.SHRINK;

        if (item.soldOut) {
            const coverTop = headerBottom - 3;
            const coverBottom = priceTop + 3;
            const coverH = Math.max(30, coverTop - coverBottom);
            const coverY = (coverTop + coverBottom) / 2;
            mkRect(card, '#080807', 0, coverY, w - 14, coverH, 165, 8);
            mkLabel(card, '已售罄', compact ? 20 : 24, '#E7DCC7', 0, coverY,
                w - 20, 36, { bold: true, wrap: false });
        }
    }
}
