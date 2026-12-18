import { Color, Graphics, Node, UITransform } from 'cc';
import * as GD from '../GameData';
import { CHAIN, METAL, coverSprite, hex, mkNode, setOpacity, uiHex } from '../UIKit';
import { BG_THEMES, BOTTOM_RAIL_H, K, LANE_MARGIN } from './battleTypes';
import type { BladeWave } from './battleTypes';

/**
 * 战斗场景绘制（从 Battle.ts 迁出）。
 *
 * 职责：五档通道背景与地面材质、两侧暗黑边框、底栏铁笼锁链、
 * 背景主题切换、镜头跟随。
 *
 * 场景节点（bgLayer / railLayer / fenceNode / world ...）仍挂在 Battle 上，
 * 这里只通过 host 引用，绘制结果与拆分前完全一致。
 */
export interface BattleSceneHost {
    bgEmber: any;
    bgLayer: any;
    bgTheme: any;
    bladeWaves: any;
    cam: any;
    difficulty: any;
    fenceNode: any;
    fenceTopY: any;
    fenceY: any;
    fireG: any;
    floorG: any;
    H: any;
    railLayer: any;
    shake: any;
    W: any;
    world: any;
    dungeonDef: (...args: any[]) => any;
    sf: (...args: any[]) => any;
}

export class BattleScene {
    constructor(private host: BattleSceneHost) {}

    buildCave(): void {
        const W = this.host.W, H = this.host.H;
        this.host.floorG = mkNode(this.host.bgLayer, 'Floor').addComponent(Graphics);
        const dungeon = this.host.dungeonDef();
        if (dungeon) {
            // 三类副本使用已有战场原图叠加在程序化地面上，形成独立场景色调。
            const artKey = dungeon.kind === 'pet' ? 'bg/battle_toxic'
                : dungeon.kind === 'skill' ? 'bg/battle_cold' : 'bg/battle_blood';
            const art = coverSprite(this.host.bgLayer, this.host.sf(artKey), W, H);
            setOpacity(art.node, 178);
        }
        this.buildLaneRails();

        // 底部压暗，保证 HUD 与人物可读
        const scrim = mkNode(this.host.bgLayer, 'Scrim');
        const sgp = scrim.addComponent(Graphics);
        const scrimH = Math.round(H * 0.24), rows = 48;
        for (let i = 0; i < rows; i++) {
            const t = i / (rows - 1);
            sgp.fillColor = hex('#050403', Math.round(235 * Math.pow(1 - t, 1.9)));
            sgp.rect(-W / 2, -H / 2 + i * scrimH / rows, W, scrimH / rows + 1);
            sgp.fill();
        }

        const g = mkNode(this.host.bgLayer, 'Gradient').addComponent(Graphics);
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
        this.host.fireG = mkNode(this.host.bgLayer, 'Fire').addComponent(Graphics);

        // 世界地面网格
        const grid = mkNode(this.host.world, 'Grid').addComponent(Graphics);
        grid.strokeColor = hex('#FFFFFF', 10);
        grid.lineWidth = 1;
        const spacing = 90 * K;
        const gw = this.host.W * 2, gh = this.host.H * 1.6;
        for (let x = 0; x <= gw; x += spacing) { grid.moveTo(x, 0); grid.lineTo(x, gh); }
        for (let y = 0; y <= gh; y += spacing) { grid.moveTo(0, y); grid.lineTo(gw, y); }
        grid.stroke();

        this.applyBgTheme();
    }

    // 两侧窄边框：静态暗金铆钉，节点在 railLayer（世界层之下），刀光始终盖在边框上
    buildLaneRails(): void {
        const W = this.host.W, H = this.host.H, M = LANE_MARGIN;
        const fg = mkNode(this.host.railLayer, 'LaneRails', 0, 0, W, H);
        for (const side of [-1, 1]) {
            const node = mkNode(fg, side < 0 ? 'RailL' : 'RailR', side * (W / 2 - M / 2), 0, M, H);
            this.drawSideRail(node.addComponent(Graphics), side, H, M);
        }
        const bh = BOTTOM_RAIL_H, bw = W - 2 * M;
        const bn = mkNode(fg, 'RailBottom', 0, -H / 2 + bh / 2, bw, bh);
        this.drawBottomRail(bn.addComponent(Graphics), bw, bh);
    }

    drawSideRail(g: Graphics, side: number, H: number, M: number): void {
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
    drawBeastEmblem(g: Graphics, y: number, M: number, ch: number): void {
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

    drawBottomRail(g: Graphics, bw: number, bh: number): void {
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

    drawDiamondEmblemH(g: Graphics, x: number, ds: number): void {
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
    applyBgTheme(): void {
        const lv = Math.max(1, this.host.difficulty);
        const dungeon = this.host.dungeonDef();
        const idx = dungeon
            ? (dungeon.kind === 'pet' ? 2 : dungeon.kind === 'skill' ? 1 : 3)
            : Math.floor((lv - 1) / 100) % BG_THEMES.length;
        if (idx === this.host.bgTheme) return;
        this.host.bgTheme = idx;
        this.host.bgEmber = BG_THEMES[idx].ember;
        this.drawFloorTheme(idx);
    }

    drawFloorTheme(idx: number): void {
        if (!this.host.floorG) return;
        const g = this.host.floorG;
        const W = this.host.W, H = this.host.H;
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

    drawStoneTexture(g: Graphics, W: number, H: number, p: { base: string; line: string; accent: string }): void {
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

    drawIceTexture(g: Graphics, W: number, H: number, p: { base: string; line: string; accent: string }): void {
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

    drawRiverTexture(g: Graphics, W: number, H: number, p: { base: string; line: string; accent: string }): void {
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

    drawMudTexture(g: Graphics, W: number, H: number, p: { base: string; line: string; accent: string }): void {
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

    drawVolcanicTexture(g: Graphics, W: number, H: number, p: { base: string; line: string; accent: string }): void {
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

    mixColor(a: Color, b: Color, t: number, alpha = 255): Color {
        return new Color(
            Math.round(a.r + (b.r - a.r) * t),
            Math.round(a.g + (b.g - a.g) * t),
            Math.round(a.b + (b.b - a.b) * t),
            alpha,
        );
    }
    updateCamera(): void {
        // 生存模式镜头固定，世界坐标直接对应屏幕坐标；shake 映射为震屏像素偏移
        this.host.cam.x = this.host.W / 2;
        this.host.cam.y = this.host.H / 2;
        // 狂暴不再主动提供震屏；此处仅保留原有受击/首领等事件的震屏强度
        const amp = this.host.shake * (this.host.bladeWaves.length > 0 ? 6 : 3);
        const ox = amp > 0 ? (Math.random() * 2 - 1) * amp : 0;
        const oy = amp > 0 ? (Math.random() * 2 - 1) * amp : 0;
        this.host.world.setPosition(-this.host.cam.x + ox, -this.host.cam.y + oy, 0);
        // 底部锁链栅栏必须静态：抵消震屏位移，避免锁链随技能/狂暴抖动闪烁
        if (this.host.fenceNode) this.host.fenceNode.setPosition(-ox, -oy, 0);
    }
    drawFence(): void {
        const g = this.host.fenceNode.addComponent(Graphics);
        const W = this.host.W;
        const y0 = this.host.fenceY;
        // 栏体再压窄一档：总高 16（原 22），上下横梁各收薄，锁链等比缩小、下垂幅度同步减小
        const bot = y0 - 5;
        const top = y0 + 11;
        this.host.fenceTopY = top;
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
}
