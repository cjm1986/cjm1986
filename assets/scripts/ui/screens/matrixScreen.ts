import { Label, Node } from 'cc';
import { Color, Graphics, Mask } from 'cc';
import { ACCOUNT_PANEL } from '../../AccountGrowth';
import { audioMgr } from '../../AudioMgr';
import { RAGE_ICON_TRIM, ULT_ICON_TRIM } from '../../battle/battleTypes';
import { MATRIX_DEFS, MatrixKind, MatrixStatKey, matrixStatValue } from '../../MatrixGrowth';
import { getMatrixStatLevel, getMatrixUpgradeCost, save, selectOwnedSkin, unlockSkinWithFragments, upgradeMatrixStat } from '../../SaveData';
import { animateScreenIn, METAL, mkButton, mkCard, mkIcon, mkLabel, mkNode, mkPageHeader, mkRect, mkResourceBadge, mkSigil, mkSprite, mkStatIcon, STATE, tap, UI, UI_THEMES, uiHex, wxTopInset } from '../../UIKit';
import * as GD from '../../GameData';

/**
 * 武器矩阵：圣剑/战意双矩阵、皮肤页签、属性行升级。
 *
 * 从 GameRoot.ts 迁出。界面状态仍挂在 GameRoot 上，这里只通过 host 读写。
 */
export interface MatrixScreenHost {
    W: any;
    H: any;
    openScreen: any;
    showMenu: any;
    sf: any;
    toast: any;
    scrollList: any;
    tapInView: any;
    leftLabel: any;
    mkSoulIcon: any;
}

export class MatrixScreen {
    constructor(private host: MatrixScreenHost) {}

    showMatrixGrowth(initialOffset = 0): void {
        const W = this.host.W, H = this.host.H, top = H / 2 - wxTopInset();
        const ov = this.host.openScreen('MatrixGrowth', () => this.host.showMenu(), { theme: UI_THEMES.skins });
        mkPageHeader(ov, '武器', top, () => this.host.showMenu(), '',
            { ornaments: false, divider: false, theme: UI_THEMES.skins });
        const soulBadge = mkResourceBadge(ov, `战魂 ${GD.formatNum(save.skinFragments)}`,
            0, top - 118, 300, { icon: 'soul', iconFrame: this.host.sf('mainicon/soul'),
                iconW: 38, iconH: 48, color: '#E0C58D', fontSize: 19 });
        tap(soulBadge, () => this.host.toast('战魂可通过每 10 波宝箱与财宝商店获得', top - 166));

        // 圣剑/战意与两侧成长面板整体上移，收紧资源栏下方的空白；列表内部间距保持不变。
        const viewTop = top - 146;
        const viewBottom = -H / 2 + 96;
        const cardW = W - 64;
        const skinCardH = 184, skinGap = 16, skinStartD = 574;
        const contentH = skinStartD + GD.SKINS.length * (skinCardH + skinGap) + 24;
        const list = this.host.scrollList(ov, 0, (viewTop + viewBottom) / 2, W,
            viewTop - viewBottom, contentH, initialOffset);
        const cy = (distanceFromTop: number): number => contentH / 2 - distanceFromTop;
        const bind = (node: Node, cb: () => void): void => this.host.tapInView(list.view, node, cb);

        for (const kind of ['ult', 'rage'] as MatrixKind[]) {
            const def = MATRIX_DEFS[kind];
            const x = kind === 'ult' ? -174 : 174;
            this.mkMatrixDevice(list.content, x, cy(72), kind);
            mkLabel(list.content, kind === 'ult' ? '圣剑' : '战意', 22, def.color,
                x, cy(150), 260, 32, { bold: true, wrap: false });
        }

        const panelTopD = 180;
        const rowH = 56, rowGap = 2, panelPadY = 8;
        const visibleStats = MATRIX_DEFS.ult.stats.filter(stat => !stat.legacy);
        const panelH = panelPadY * 2 + visibleStats.length * rowH + (visibleStats.length - 1) * rowGap;
        const panelCenterD = panelTopD + panelH / 2;
        for (const kind of ['ult', 'rage'] as MatrixKind[]) {
            const def = MATRIX_DEFS[kind];
            const x = kind === 'ult' ? -174 : 174;
            mkCard(list.content, x, cy(panelCenterD), 342, panelH, {
                fill: METAL.base, topFill: METAL.raised, bottomFill: METAL.well,
                stroke: METAL.edgeSoft, strokeWidth: 1.6, level: 'card', shadow: false,
            });
            def.stats.filter(stat => !stat.legacy).forEach((stat, i) => {
                const y = cy(panelTopD + panelPadY + rowH / 2 + i * (rowH + rowGap));
                this.mkMatrixStatRow(list.content, kind, stat.key, x, y, 326, rowH, bind, () => {
                    this.showMatrixGrowth(list.getOffset());
                });
            });
        }
        mkLabel(list.content, '皮肤', 30, '#F2D99B', 0, cy(510), cardW, 36,
            { bold: true, wrap: false });
        mkLabel(list.content, '皮肤仅改变外观与武器尺寸，不影响战斗属性',
            15, UI.muted, 0, cy(540), cardW, 24, { wrap: false });

        GD.SKINS.forEach((skin, i) => {
            const unlocked = save.skins.unlocked.indexOf(skin.key) >= 0;
            const selected = save.skins.selected === skin.key;
            const y = cy(skinStartD + i * (skinCardH + skinGap) + skinCardH / 2);
            const accent = selected ? '#F2D276' : unlocked ? '#7E765F' : '#4C4335';
            const card = mkCard(list.content, 0, y, cardW, skinCardH, {
                fill: '#15120E', topFill: selected ? '#332817' : '#211B15',
                bottomFill: '#0A0908', stroke: accent, strokeWidth: selected ? 2 : 1.3,
                radius: 10, glow: selected ? '#D8B76A' : undefined, glowAlpha: 28, shadow: false,
            });
            const portraitH = skinCardH - 18;
            const sf = this.host.sf(`skin/${skin.key}`);
            const portraitW = Math.min(142,
                portraitH * (sf && sf.rect.height > 0 ? sf.rect.width / sf.rect.height : 0.75));
            const portrait = mkSprite(card, sf, -cardW / 2 + 12 + portraitW / 2, 0, portraitW, portraitH);
            if (!unlocked) portrait.color = new Color(125, 125, 125, 255);

            const textX = -cardW / 2 + 166;
            this.host.leftLabel(card, skin.name, 24, selected ? '#FFE6A0' : unlocked ? UI.text : '#B4AA98',
                textX, 60, 230, 32, true);
            mkLabel(card, selected ? '使用中' : unlocked ? '已拥有' : '未解锁', 15,
                selected ? '#F2D276' : unlocked ? UI.success : UI.dim,
                cardW / 2 - 102, 60, 170, 24, { align: 'right', bold: true, wrap: false });
            this.host.leftLabel(card, skin.tagline, 16, unlocked ? UI.muted : UI.dim,
                textX, 29, 330, 26);

            const actionW = 154, actionH = 50;
            const actionX = cardW / 2 - actionW / 2 - 20;
            const actionY = -skinCardH / 2 + 38;
            if (selected) {
                mkButton(card, '使用中', actionX, actionY, () => undefined,
                    { width: actionW, height: actionH, fontSize: 18, variant: 'disabled', bind });
            } else if (unlocked) {
                mkButton(card, '选择', actionX, actionY, () => {
                    if (!selectOwnedSkin(skin.key)) {
                        this.host.toast('请先解锁该皮肤');
                        return;
                    }
                    audioMgr.play('upgrade', 0.55, 120);
                    this.showMatrixGrowth(list.getOffset());
                }, { width: actionW, height: actionH, fontSize: 19, variant: 'secondary', bind });
            } else {
                mkButton(card, `解锁 ${skin.fragmentCost}`, actionX, actionY, () => {
                    const result = unlockSkinWithFragments(skin.key);
                    if (!result.ok) {
                        if (result.reason === 'poor') this.host.toast(`战魂不足 · 还需 ${result.shortage}`);
                        else if (result.reason === 'owned') this.host.toast('该皮肤已拥有');
                        else this.host.toast('当前无法解锁');
                        return;
                    }
                    audioMgr.play('reward', 0.75, 120);
                    this.host.toast(`已解锁皮肤 · ${skin.name}`);
                    this.showMatrixGrowth(list.getOffset());
                }, { width: actionW, height: actionH, fontSize: 18, variant: 'primary', bind });
            }
        });
        animateScreenIn(ov);
    }

    mkMatrixDevice(parent: Node, x: number, y: number, kind: MatrixKind): void {
        const color = MATRIX_DEFS[kind].color;
        const n = mkNode(parent, `MatrixDevice_${kind}`, x, y, 124, 124);
        const g = n.addComponent(Graphics);
        g.fillColor = uiHex('#111820', 240); g.circle(0, 0, 58); g.fill();
        g.lineWidth = 4; g.strokeColor = uiHex(color, 235); g.circle(0, 0, 58); g.stroke();

        const iconSize = 112;
        const iconNode = mkNode(n, 'CircleIcon', 0, 0, iconSize, iconSize);
        const mask = iconNode.addComponent(Mask);
        mask.type = Mask.Type.GRAPHICS_ELLIPSE;
        const art = mkNode(iconNode, 'IconArt', 0, 0, iconSize, iconSize);
        const skin = save.skins.selected;
        const fxKey = kind === 'ult' ? 'ultimate' : 'rage';
        const ownSf = this.host.sf(`fx/${skin}_${fxKey}`);
        const fxSf = ownSf || this.host.sf(`fx/default_${fxKey}`);
        if (fxSf) {
            // 与局内技能按钮使用同一皮肤贴图和内容框，裁成圆形后只保留武器技能图标。
            const trimMap = kind === 'ult' ? ULT_ICON_TRIM : RAGE_ICON_TRIM;
            const trim = (ownSf ? trimMap[skin] : trimMap.default) || trimMap.default;
            const [tx, ty, tw, th] = trim;
            const texW = fxSf.originalSize.width || (kind === 'ult' ? 704 : 448);
            const texH = fxSf.originalSize.height || (kind === 'ult' ? 704 : 448);
            const fit = iconSize / Math.max(tw, th);
            const offX = (texW / 2 - (tx + tw / 2)) * fit;
            const offY = ((ty + th / 2) - texH / 2) * fit;
            const icon = mkSprite(art, fxSf, offX, offY, texW * fit, texH * fit);
            icon.color = Color.WHITE;
        } else {
            mkSigil(art, kind === 'ult' ? 'sword' : 'skull', 0, 0, 58, color, 245);
        }
    }

    mkMatrixStatRow(parent: Node, kind: MatrixKind, key: MatrixStatKey,
        x: number, y: number, w: number, rowH: number,
        bind?: (node: Node, cb: () => void) => void, onUpgraded?: () => void): void {
        const def = MATRIX_DEFS[kind];
        const stat = def.stats.find(s => s.key === key)!;
        const lv = getMatrixStatLevel(kind, key);
        const cost = getMatrixUpgradeCost(kind, key);
        const P = ACCOUNT_PANEL;
        const card = mkNode(parent, `MatrixStat_${kind}_${key}`, x, y, w, rowH);
        // 沿用主界面属性栏的配色与横向规格，进一步收紧图标和两行文字的上下间距。
        const statArt = this.host.sf(`staticon/${key}`);
        if (statArt) {
            const sp = mkStatIcon(card, statArt, key, P.iconX, 0, P.iconSize);
            sp.color = uiHex('#F0E2C7');
        } else if (key === 'attack' || key === 'haste' || key === 'critRate' || key === 'critDamage') {
            mkIcon(card, key, P.iconX, 0, 29, { color: '#F0E2C7' });
        } else {
            mkSigil(card, key === 'slow' ? 'shield' : 'hourglass', P.iconX, 0, 29, '#F0E2C7', 235);
        }
        const nameLabel = this.host.leftLabel(card, stat.name, P.nameFontSize, P.nameColor,
            P.textLeft, P.nameY, P.nameW, 30, true);
        nameLabel.enableWrapText = false;
        nameLabel.overflow = Label.Overflow.SHRINK;
        const valueLabel = this.host.leftLabel(card, matrixStatValue(kind, key, lv),
            P.valueFontSize, P.valueColor, P.textLeft, P.valueY, P.valueW, 26);
        valueLabel.enableWrapText = false;
        valueLabel.overflow = Label.Overflow.SHRINK;
        if (!this.host.mkSoulIcon(card, P.costIconX, 0, 21)) {
            mkSigil(card, 'soul', P.costIconX, 0, 21, '#E0C58D');
        }
        mkRect(card, '#08090A', P.costX, 0, P.costW, P.costH, 255, 6, '#514435', 1);
        const costLabel = mkLabel(card, cost === null ? '满级' : GD.formatNum(cost),
            cost === null ? 15 : 21, cost === null ? UI.dim : '#FFFFFF',
            P.costX, 0, P.costW - 6, 36, { bold: true, wrap: false });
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
            const upgrade = (): void => {
                const result = upgradeMatrixStat(kind, key);
                if (!result.ok) {
                    if (result.reason === 'poor') this.host.toast(`${def.fragmentName}不足 · 还需 ${result.shortage}`);
                    else if (result.reason === 'max') this.host.toast(`${stat.name}已满级`);
                    return;
                }
                audioMgr.play('upgrade', 0.7, 120);
                if (onUpgraded) onUpgraded();
                else this.showMatrixGrowth();
            };
            if (bind) bind(plus, upgrade);
            else tap(plus, upgrade);
        }
    }
}
