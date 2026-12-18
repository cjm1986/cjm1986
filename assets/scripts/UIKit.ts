import {
    BlockInputEvents, Color, EventTouch, Graphics, Label, LabelOutline, Layers, Node, Rect, Size, Sprite, SpriteFrame,
    UIOpacity, UITransform, Vec2, Vec3, tween, view
} from 'cc';
import { audioMgr } from './AudioMgr';

// 裁掉立绘自带的外框，只保留画面主体，避免大图出现矩形边框
export function innerPortrait(sf: SpriteFrame | null, insetX = 0.04, insetY = 0.035): SpriteFrame | null {
    if (!sf || sf.rect.width < 10 || sf.rect.height < 10) return sf;
    const r = sf.rect;
    const ix = Math.round(r.width * insetX);
    const iy = Math.round(r.height * insetY);
    const out = new SpriteFrame();
    out.texture = sf.texture;
    out.rect = new Rect(r.x + ix, r.y + iy, r.width - ix * 2, r.height - iy * 2);
    out.originalSize = new Size(out.rect.width, out.rect.height);
    out.offset = new Vec2(0, 0);
    out.packable = false;
    return out;
}

// 「赤血蛮荒」统一调色：只归一化旧 UI 的中性黑、棕金和暗铁色。
// 绿色体力/治疗、蓝色宝石、紫色稀有度、技能元素色与伤害数字不在这里改。
// 后续微调整套色调时，优先修改本表和 UI 令牌，不需要逐页替换。
const BARBARIAN_COLOR_OVERRIDES: Readonly<Record<string, string>> = {
    '#07080B': '#0B0707',
    '#09090C': '#100A09',
    '#0D0C0E': '#130C0B',
    '#100E11': '#170E0D',
    '#141216': '#1B100E',
    '#19151A': '#271512',
    '#15120F': '#211410',
    '#15110D': '#241510',
    '#17130F': '#251611',
    '#18110C': '#24130F',
    '#12100E': '#1A0F0D',
    '#12100C': '#1B100D',
    '#0C0A08': '#100908',
    '#0A0908': '#0D0707',
    '#080706': '#0B0606',
    '#09090B': '#0E0808',
    '#1C1B1E': '#211918',
    '#24231F': '#2E211D',
    '#2A2420': '#35231D',
    '#34322C': '#443029',
    '#3A3025': '#59332A',
    '#3A3022': '#5C352B',
    '#3A3020': '#573229',
    '#3A2E20': '#563127',
    '#302719': '#482A22',
    '#211A14': '#2A1713',
    '#4A3920': '#49211B',
    '#514435': '#633A2E',
    '#5A554B': '#6B5046',
    '#6B5738': '#824536',
    '#6B572F': '#7D3E30',
    '#71572F': '#7D3E30',
    '#79643D': '#8D4B3A',
    '#8A6A2E': '#A34E3B',
    '#8A7044': '#9D5A45',
    '#8D7547': '#9C533F',
    '#C8A967': '#C97858',
    '#C9A66D': '#C97B5B',
    '#D8B46A': '#E08A63',
    '#D8B56A': '#E08A63',
    '#D8B76A': '#E08A63',
    '#E2C17A': '#E7A077',
    '#E2B477': '#E79A72',
    '#F2C66D': '#F0AE7D',
    '#F5D994': '#F7C69B',
    '#F5DFA5': '#F6CAA2',
    '#FFF0BC': '#FFD7B5',
    '#FFF0D2': '#FFE1C5',
    '#FFF4DF': '#F8E4D4',
    '#E8DCC8': '#EAD8CB',
    '#C0AE86': '#C8A28E',
    '#B8AEA2': '#C4AAA0',
    '#8F877E': '#A0877D',
    '#6F1116': '#781D18',
    '#A92824': '#A83A2B',
    '#3A1714': '#481713',
    '#2A1714': '#35120F',
    '#3B1714': '#481713',
    '#E06A5A': '#F08A68',
    '#FFC857': '#E58961',
    '#F0CF72': '#F0B783',
    '#E8C46D': '#E2A27B',
    '#D9B26A': '#DFA078',
    '#C79A3E': '#A95740',
    '#B08C3E': '#934B39',
    '#A17B36': '#874334',
    '#E4C079': '#E8AC82',
    '#C9A24A': '#B5684C',
    '#5FE0D0': '#E08A63',
    '#EFE7D6': '#E8B58E',
    '#D88B20': '#C96B43',
    '#F3B93E': '#E7A071',
    '#FFE17D': '#F2BD8D',
    '#FFE39A': '#F6C9A0',
    // 赤血蛮荒核心色板与浅色高光：显式保持原色，避免再进入下方暖色兜底而偏灰。
    '#E07850': '#E07850',
    '#FFD0A0': '#FFD0A0',
    '#FFD7B5': '#FFD7B5',
    '#FFE1C5': '#FFE1C5',
    '#F7C69B': '#F7C69B',
    '#F6C9A0': '#F6C9A0',
    '#F6CAA2': '#F6CAA2',
    '#F2BD8D': '#F2BD8D',
    '#E8B58E': '#E8B58E',
    '#F0B783': '#F0B783',
    '#DFA078': '#DFA078',
    '#E8AC82': '#E8AC82',
};

export function themeColor(s: string): string {
    if (!s || s[0] !== '#') return s;
    const key = s.toUpperCase();
    if (BARBARIAN_COLOR_OVERRIDES[key]) return BARBARIAN_COLOR_OVERRIDES[key];
    // 兜底统一旧 UI 的金黄、棕黄和暖灰：只移动色相，保留原有明暗与透明度。
    // 绿、蓝、紫以及红色危险/技能色不进入这个区间。
    const r = parseInt(key.slice(1, 3), 16) / 255;
    const g = parseInt(key.slice(3, 5), 16) / 255;
    const b = parseInt(key.slice(5, 7), 16) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const l = (max + min) / 2;
    const d = max - min;
    if (d < 0.015) return s;
    const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
    let hue = 0;
    if (max === r) hue = ((g - b) / d) % 6;
    else if (max === g) hue = (b - r) / d + 2;
    else hue = (r - g) / d + 4;
    hue *= 60;
    if (hue < 0) hue += 360;
    if (hue < 27 || hue > 58 || sat < 0.12 || sat > 0.82) return s;
    const nextHue = 16 + (hue - 27) * 0.18;
    const nextSat = Math.min(0.84, sat * 1.06);
    const c = (1 - Math.abs(2 * l - 1)) * nextSat;
    const x = c * (1 - Math.abs(((nextHue / 60) % 2) - 1));
    const m = l - c / 2;
    let rr = 0, gg = 0, bb = 0;
    if (nextHue < 60) { rr = c; gg = x; }
    else if (nextHue < 120) { rr = x; gg = c; }
    return `#${[rr, gg, bb].map(v => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('')}`;
}

export function hex(s: string, a = 255): Color {
    const v = parseInt(s.replace('#', ''), 16);
    return new Color((v >> 16) & 255, (v >> 8) & 255, v & 255, a);
}

// UI 专用取色：战斗飘字与技能仍使用 hex，避免被主题映射改变。
export function uiHex(s: string, a = 255): Color {
    return hex(themeColor(s), a);
}

let cachedWxTopInset = -1;

// 微信右上角胶囊底部到屏幕顶部的设计距离；其他环境返回 0。
// 只用于确实会与胶囊重叠的右侧控件，不改变整体 SHOW_ALL 视口。
export function wxTopInset(): number {
    if (cachedWxTopInset >= 0) return cachedWxTopInset;
    cachedWxTopInset = 0;
    const wx = (globalThis as any).wx;
    if (!wx || typeof wx.getMenuButtonBoundingClientRect !== 'function') return 0;
    try {
        const info = typeof wx.getWindowInfo === 'function' ? wx.getWindowInfo() : wx.getSystemInfoSync();
        const rect = wx.getMenuButtonBoundingClientRect();
        const windowW = Math.max(1, Number(info && info.windowWidth) || 0);
        const visibleW = Math.max(1, view.getVisibleSize().width);
        const bottom = Math.max(0, Number(rect && rect.bottom) || 0);
        if (bottom > 0 && windowW > 0) {
            // 8px 逻辑间距避免胶囊阴影与按钮描边贴在一起。
            cachedWxTopInset = (bottom + 8) * visibleW / windowW;
        }
    } catch { /* 非微信/旧基础库保持原布局 */ }
    return cachedWxTopInset;
}

// 奇幻面板统一使用小切角，而不是现代网页式大圆角。
export function panelPath(g: Graphics, w: number, h: number, cut = 10, cx = 0, cy = 0): void {
    const c = Math.max(0, Math.min(cut, w * 0.2, h * 0.22));
    const x = -w / 2 + cx, y = -h / 2 + cy;
    if (c < 1) { g.rect(x, y, w, h); return; }
    g.moveTo(x + c, y);
    g.lineTo(x + w - c, y);
    g.lineTo(x + w, y + c);
    g.lineTo(x + w, y + h - c);
    g.lineTo(x + w - c, y + h);
    g.lineTo(x + c, y + h);
    g.lineTo(x, y + h - c);
    g.lineTo(x, y + c);
    g.close();
}

function metalCorners(g: Graphics, w: number, h: number, color: string, alpha = 190): void {
    if (w < 130 || h < 54) return;
    const x = w / 2 - 7, y = h / 2 - 7;
    const len = Math.min(24, w * 0.12, h * 0.3);
    g.lineWidth = 2;
    g.strokeColor = uiHex(color, alpha);
    for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
            g.moveTo(sx * x, sy * (y - len));
            g.lineTo(sx * x, sy * y);
            g.lineTo(sx * (x - len), sy * y);
        }
    }
    g.stroke();
    g.fillColor = uiHex(color, Math.min(255, alpha + 35));
    for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
            g.circle(sx * (x - 5), sy * (y - 5), 2.1);
        }
    }
    g.fill();
    // 赤血蛮荒：大面板和主按钮增加短小的锻造尖角，不向外扩大布局。
    if (w >= 180 && h >= 58) {
        g.fillColor = uiHex('#1B100E', Math.min(245, alpha + 30));
        g.strokeColor = uiHex(color, Math.min(220, alpha + 25));
        g.lineWidth = 1.2;
        for (const sx of [-1, 1]) {
            for (const sy of [-1, 1]) {
                g.moveTo(sx * (w / 2 - 3), sy * (h / 2 - 21));
                g.lineTo(sx * (w / 2 - 21), sy * (h / 2 - 3));
                g.lineTo(sx * (w / 2 - 8), sy * (h / 2 - 8));
                g.close();
            }
        }
        g.fill();
        g.stroke();
    }
}

export type SigilKind = 'sword' | 'shield' | 'attackBlade' | 'heartPlus' | 'hasteBlade' | 'leechBlade' | 'critCross' | 'critBurst' | 'crown' | 'trophy' | 'book' | 'lock' | 'check' | 'skull' | 'dungeonSkull' | 'coin' | 'arrow' | 'bolt' | 'gem' | 'paw' | 'gear' | 'growth' | 'mail' | 'calendar' | 'hourglass' | 'soul' | 'sound' | 'music';

// ===== 统一图标语义表：每个功能只对应一个图标，调用处不再自行挑图形 =====
export type IconKey =
    | 'rank' | 'growth' | 'mail' | 'signin' | 'idle' | 'settings'
    | 'shop' | 'gacha' | 'pet' | 'skill' | 'battle' | 'skins' | 'dungeon' | 'share'
    | 'gold' | 'stamina' | 'treasure'
    | 'attack' | 'hp' | 'haste' | 'lifesteal' | 'critRate' | 'critDamage';

export const ICON_SIGIL: Record<IconKey, SigilKind> = {
    rank: 'trophy',
    growth: 'growth',
    mail: 'mail',
    signin: 'calendar',
    idle: 'hourglass',
    settings: 'gear',
    share: 'arrow',
    shop: 'coin',
    gacha: 'crown',
    pet: 'paw',
    skill: 'bolt',
    battle: 'sword',
    skins: 'crown',
    dungeon: 'dungeonSkull',
    gold: 'coin',
    stamina: 'bolt',
    treasure: 'gem',
    attack: 'attackBlade',
    hp: 'heartPlus',
    haste: 'hasteBlade',
    lifesteal: 'leechBlade',
    critRate: 'critCross',
    critDamage: 'critBurst',
};

// A 类厚涂入口图标对应的资源 key；缺失时统一回落 ICON_SIGIL 纹章。
export const ICON_SPRITE: Partial<Record<IconKey, string>> = {
    rank: 'rank', growth: 'achievement', mail: 'mail', signin: 'signin7', idle: 'idle',
    shop: 'shop', gacha: 'gacha', pet: 'pet', skill: 'skills', battle: 'battle',
    skins: 'skins', dungeon: 'dungeon', gold: 'gold', stamina: 'stamina', treasure: 'treasure',
};

export const ICON_SIZE = {
    entry: 58,
    nav: 42,
    list: 36,
    button: 26,
    inline: 20,
} as const;

export type IconState = 'default' | 'active' | 'locked' | 'danger';

export function iconStateColor(state: IconState = 'default'): string {
    // 图标统一加亮到接近最大亮度：暖白为常态，纯白为选中/高亮。
    if (state === 'active') return '#FFFFFF';
    if (state === 'locked') return '#A89D93';
    if (state === 'danger') return UI.danger;
    return '#FFF1DF';
}

export interface IconOpt {
    state?: IconState;
    color?: string;
    alpha?: number;
    /** 是否绘制统一暗红切角底板 */
    plate?: boolean;
    /** 传入已加载的厚涂图标 SpriteFrame；为空时使用语义纹章 */
    sf?: SpriteFrame | null;
}

// 统一图标组件：尺寸、状态色、底板和位图/纹章兜底统一在这里处理。
export function mkIcon(parent: Node, key: IconKey, x: number, y: number, size: number,
    opt: IconOpt = {}): Node {
    const state = opt.state || 'default';
    const color = opt.color || iconStateColor(state);
    const alpha = opt.alpha ?? (state === 'locked' ? 220 : 255);
    const n = mkNode(parent, `Icon_${key}`, x, y, size, size);
    if (opt.plate) {
        const g = n.addComponent(Graphics);
        const cut = Math.max(4, Math.min(9, size * 0.18));
        g.fillColor = uiHex('#170E0D', 238);
        panelPath(g, size, size, cut); g.fill();
        g.lineWidth = Math.max(1.4, size * 0.035);
        g.strokeColor = uiHex(color, state === 'locked' ? 140 : 215);
        panelPath(g, size, size, cut); g.stroke();
        g.lineWidth = 1;
        g.strokeColor = uiHex(color, 64);
        panelPath(g, size - 6, size - 6, Math.max(2, cut - 2)); g.stroke();
    }
    if (opt.sf) {
        const sp = mkSprite(n, opt.sf, 0, 0, size, size);
        if (state === 'locked') sp.color = new Color(155, 155, 155, 255);
        return n;
    }
    mkSigil(n, ICON_SIGIL[key], 0, 0, size, color, alpha);
    return n;
}

// 统一的程序化线性纹章；不使用 emoji，避免不同平台字形不一致。
export function mkSigil(parent: Node, kind: SigilKind, x: number, y: number, size: number,
    color: string = CHAIN.gold, alpha = 255): Node {
    const n = mkNode(parent, `Sigil_${kind}`, x, y, size, size);
    const g = n.addComponent(Graphics);
    const s = size / 48;
    g.lineWidth = Math.max(1.6, 2.4 * s);
    g.lineCap = Graphics.LineCap.ROUND;
    g.lineJoin = Graphics.LineJoin.ROUND;
    g.strokeColor = uiHex(color, alpha);
    g.fillColor = uiHex(color, Math.round(alpha * 0.18));
    const p = (x1: number, y1: number, x2: number, y2: number): void => {
        g.moveTo(x1 * s, y1 * s); g.lineTo(x2 * s, y2 * s);
    };
    if (kind === 'sword') {
        // 实心直剑剪影，与宠物爪印保持同一填充风格。
        g.fillColor = uiHex(color, alpha);
        g.moveTo(0, 21 * s); g.lineTo(5 * s, 14 * s); g.lineTo(5 * s, -4 * s);
        g.lineTo(-5 * s, -4 * s); g.lineTo(-5 * s, 14 * s); g.close(); g.fill();
        g.roundRect(-12 * s, -8 * s, 24 * s, 5.5 * s, 2.2 * s); g.fill();
        g.roundRect(-2.5 * s, -19 * s, 5 * s, 13 * s, 1.6 * s); g.fill();
        g.circle(0, -20 * s, 3.2 * s); g.fill();
    } else if (kind === 'shield') {
        g.moveTo(0, 20 * s); g.lineTo(16 * s, 13 * s); g.lineTo(14 * s, -7 * s);
        g.lineTo(0, -21 * s); g.lineTo(-14 * s, -7 * s); g.lineTo(-16 * s, 13 * s); g.close();
        g.fill(); g.stroke(); p(0, 11, 0, -11); p(-7, 1, 7, 1);
    } else if (kind === 'attackBlade') {
        // 参考图的粗短斜刃：右上刀尖、左下刀柄，均为实心剪影。
        g.fillColor = uiHex(color, alpha);
        g.moveTo(-15 * s, -17 * s); g.lineTo(-7 * s, -19 * s);
        g.lineTo(15 * s, 8 * s); g.lineTo(17 * s, 19 * s);
        g.lineTo(6 * s, 15 * s); g.lineTo(-15 * s, -9 * s); g.close(); g.fill();
        g.lineWidth = Math.max(3, 5 * s);
        p(-13, -8, -5, -16);
        g.stroke();
    } else if (kind === 'heartPlus') {
        // 生命：实心爱心，内部用深色十字形成参考图的“心形 + 医疗十字”。
        g.fillColor = uiHex(color, alpha);
        g.moveTo(0, -19 * s);
        g.bezierCurveTo(-7 * s, -12 * s, -19 * s, -4 * s, -18 * s, 8 * s);
        g.bezierCurveTo(-17 * s, 20 * s, -4 * s, 21 * s, 0, 12 * s);
        g.bezierCurveTo(4 * s, 21 * s, 17 * s, 20 * s, 18 * s, 8 * s);
        g.bezierCurveTo(19 * s, -4 * s, 7 * s, -12 * s, 0, -19 * s);
        g.close(); g.fill();
        g.strokeColor = uiHex('#15120E', 255);
        g.lineWidth = Math.max(3, 4.6 * s);
        p(0, 7, 0, -7); p(-7, 0, 7, 0); g.stroke();
    } else if (kind === 'hasteBlade') {
        // 攻速：参考图的斜刃、速度线与小闪电，保持纯色剪影。
        g.fillColor = uiHex(color, alpha);
        g.strokeColor = uiHex(color, alpha);
        g.moveTo(-18 * s, -16 * s); g.lineTo(-9 * s, -18 * s);
        g.lineTo(13 * s, 7 * s); g.lineTo(16 * s, 18 * s);
        g.lineTo(5 * s, 14 * s); g.lineTo(-17 * s, -8 * s); g.close();
        g.moveTo(13 * s, -20 * s); g.lineTo(5 * s, -8 * s); g.lineTo(11 * s, -8 * s);
        g.lineTo(8 * s, 1 * s); g.lineTo(20 * s, -13 * s); g.lineTo(13 * s, -13 * s);
        g.close(); g.fill();
        g.lineWidth = Math.max(3, 4.6 * s);
        p(-14, -7, -6, -15); g.stroke();
        g.lineWidth = Math.max(1.8, 2.5 * s);
        p(-20, 7, -10, 16); p(-15, 3, -3, 14); g.stroke();
    } else if (kind === 'leechBlade') {
        // 吸血：斜向短刃加右下血滴，与攻速图标使用相同的粗细。
        g.fillColor = uiHex(color, alpha);
        g.strokeColor = uiHex(color, alpha);
        g.moveTo(-19 * s, -6 * s); g.lineTo(-11 * s, -13 * s);
        g.lineTo(9 * s, 7 * s); g.lineTo(12 * s, 18 * s);
        g.lineTo(2 * s, 14 * s); g.lineTo(-18 * s, -3 * s); g.close();
        g.moveTo(12 * s, -20 * s);
        g.bezierCurveTo(9 * s, -15 * s, 6 * s, -11 * s, 6 * s, -8 * s);
        g.bezierCurveTo(6 * s, -2 * s, 18 * s, -2 * s, 18 * s, -8 * s);
        g.bezierCurveTo(18 * s, -11 * s, 15 * s, -15 * s, 12 * s, -20 * s);
        g.close(); g.fill();
        g.lineWidth = Math.max(3, 4.6 * s);
        p(-15, -1, -7, -9); g.stroke();
    } else if (kind === 'critCross') {
        // 爆率：圆环准星与中心落点，替代不易辨认的单支箭头。
        g.strokeColor = uiHex(color, alpha);
        g.fillColor = uiHex(color, alpha);
        g.circle(0, 0, 3.2 * s); g.fill();
        g.lineWidth = Math.max(2.2, 3 * s);
        g.circle(0, 0, 11 * s);
        p(0, -20, 0, -14); p(0, 14, 0, 20);
        p(-20, 0, -14, 0); p(14, 0, 20, 0); g.stroke();
    } else if (kind === 'critBurst') {
        // 爆伤：星形爆裂印记，避免继续使用与其他系统重复的骷髅。
        g.fillColor = uiHex(color, alpha);
        const points = 12;
        for (let i = 0; i < points * 2; i++) {
            const radius = i % 2 === 0 ? 20 : 8.5;
            const angle = -Math.PI / 2 + i * Math.PI / points;
            const px = Math.cos(angle) * radius * s;
            const py = Math.sin(angle) * radius * s;
            if (i === 0) g.moveTo(px, py);
            else g.lineTo(px, py);
        }
        g.close(); g.fill();
    } else if (kind === 'crown') {
        // 实心皇冠剪影。
        g.fillColor = uiHex(color, alpha);
        g.moveTo(-17 * s, -8 * s); g.lineTo(-19 * s, 12 * s); g.lineTo(-7 * s, 3 * s);
        g.lineTo(0, 18 * s); g.lineTo(7 * s, 3 * s); g.lineTo(19 * s, 12 * s); g.lineTo(17 * s, -8 * s); g.close();
        g.fill();
        g.roundRect(-15 * s, -18 * s, 30 * s, 6 * s, 2.5 * s); g.fill();
    } else if (kind === 'trophy') {
        // 实心奖杯剪影：杯身 + 双耳 + 杯柱与底座。
        g.fillColor = uiHex(color, alpha);
        g.moveTo(-16 * s, 17 * s); g.lineTo(16 * s, 17 * s); g.lineTo(12 * s, 2 * s);
        g.bezierCurveTo(9 * s, -4 * s, 5 * s, -6 * s, 0, -6 * s);
        g.bezierCurveTo(-5 * s, -6 * s, -9 * s, -4 * s, -12 * s, 2 * s);
        g.close(); g.fill();
        g.roundRect(-3 * s, -12 * s, 6 * s, 9 * s, 1.5 * s); g.fill();
        g.roundRect(-11 * s, -18 * s, 22 * s, 6 * s, 2.4 * s); g.fill();
        g.strokeColor = uiHex(color, alpha);
        g.lineWidth = Math.max(2.4, 3.4 * s);
        g.arc(-14 * s, 9 * s, 6.5 * s, Math.PI / 2, Math.PI * 3 / 2, false); g.stroke();
        g.arc(14 * s, 9 * s, 6.5 * s, -Math.PI / 2, Math.PI / 2, false); g.stroke();
    } else if (kind === 'book') {
        g.moveTo(0, -15 * s); g.lineTo(0, 14 * s);
        g.moveTo(0, 14 * s); g.lineTo(-18 * s, 10 * s); g.lineTo(-18 * s, -11 * s); g.lineTo(0, -15 * s);
        g.moveTo(0, 14 * s); g.lineTo(18 * s, 10 * s); g.lineTo(18 * s, -11 * s); g.lineTo(0, -15 * s);
        g.stroke(); p(-13, 5, -5, 7); p(5, 7, 13, 5);
    } else if (kind === 'lock') {
        g.roundRect(-14 * s, -17 * s, 28 * s, 23 * s, 4 * s); g.fill(); g.stroke();
        g.arc(0, 5 * s, 9 * s, Math.PI, 0, false); g.stroke(); p(0, -8, 0, -2);
    } else if (kind === 'check') {
        p(-17, 0, -5, -12); p(-5, -12, 18, 13);
    } else if (kind === 'skull') {
        g.circle(0, 4 * s, 14 * s); g.fill(); g.stroke();
        g.roundRect(-9 * s, -16 * s, 18 * s, 10 * s, 3 * s); g.fill(); g.stroke();
        g.fillColor = uiHex(color, alpha); g.circle(-5 * s, 4 * s, 2.4 * s); g.fill(); g.circle(5 * s, 4 * s, 2.4 * s); g.fill();
    } else if (kind === 'dungeonSkull') {
        // 副本导航：头骨实心亮白，双眼纯黑；不影响设置滑块等其他骷髅。
        g.fillColor = uiHex(color, alpha);
        g.strokeColor = uiHex(color, alpha);
        g.circle(0, 4 * s, 14 * s); g.fill(); g.stroke();
        g.roundRect(-9 * s, -16 * s, 18 * s, 10 * s, 3 * s); g.fill(); g.stroke();
        g.fillColor = uiHex('#000000', alpha);
        g.circle(-5 * s, 4 * s, 3.4 * s); g.fill();
        g.circle(5 * s, 4 * s, 3.4 * s); g.fill();
    } else if (kind === 'coin') {
        // 实心钱币剪影 + 深色压印。
        g.fillColor = uiHex(color, alpha);
        g.circle(0, 0, 18 * s); g.fill();
        g.strokeColor = uiHex('#170E0D', 220);
        g.lineWidth = Math.max(1.8, 2.4 * s);
        g.circle(0, 0, 11.5 * s); g.stroke();
        g.fillColor = uiHex('#170E0D', 220);
        g.roundRect(-2 * s, -8 * s, 4 * s, 16 * s, 1.6 * s); g.fill();
        g.roundRect(-7 * s, -2 * s, 14 * s, 4 * s, 1.6 * s); g.fill();
    } else if (kind === 'bolt') {
        // 实心闪电剪影，统一作为技能 / 体力语义图标。
        g.fillColor = uiHex(color, alpha);
        g.moveTo(4 * s, 20 * s); g.lineTo(-12 * s, -2 * s); g.lineTo(-2 * s, -2 * s);
        g.lineTo(-5 * s, -20 * s); g.lineTo(12 * s, 4 * s); g.lineTo(2 * s, 4 * s);
        g.close(); g.fill();
    } else if (kind === 'gem') {
        g.moveTo(0, 20 * s); g.lineTo(17 * s, 5 * s); g.lineTo(0, -20 * s);
        g.lineTo(-17 * s, 5 * s); g.close(); g.fill(); g.stroke();
        p(-17, 5, 17, 5); p(0, 20, -7, 5); p(0, 20, 7, 5); p(-7, 5, 0, -20); p(7, 5, 0, -20);
    } else if (kind === 'gear') {
        // 实心齿轮剪影 + 深色中孔，用于设置入口。
        const teeth = 8, rOut = 21, rIn = 15;
        g.fillColor = uiHex(color, alpha);
        for (let i = 0; i < teeth * 2; i++) {
            const a = Math.PI * 2 * i / (teeth * 2) - Math.PI / 2;
            const rad = i % 2 === 0 ? rOut : rIn;
            const px = Math.cos(a) * rad * s, py = Math.sin(a) * rad * s;
            if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
        }
        g.close(); g.fill();
        g.fillColor = uiHex('#170E0D', 235);
        g.circle(0, 0, 7 * s); g.fill();
    } else if (kind === 'growth') {
        // 成长：实心向上箭头 + 两侧实心上升叶片。
        g.fillColor = uiHex(color, alpha);
        g.moveTo(0, 21 * s); g.lineTo(11 * s, 8 * s); g.lineTo(4.5 * s, 8 * s);
        g.lineTo(4.5 * s, -17 * s); g.lineTo(-4.5 * s, -17 * s); g.lineTo(-4.5 * s, 8 * s);
        g.lineTo(-11 * s, 8 * s); g.close(); g.fill();
        g.moveTo(-7 * s, -3 * s); g.quadraticCurveTo(-17 * s, -5 * s, -18 * s, -15 * s);
        g.quadraticCurveTo(-8 * s, -13 * s, -7 * s, -3 * s); g.close(); g.fill();
        g.moveTo(7 * s, -3 * s); g.quadraticCurveTo(17 * s, -5 * s, 18 * s, -15 * s);
        g.quadraticCurveTo(8 * s, -13 * s, 7 * s, -3 * s); g.close(); g.fill();
    } else if (kind === 'mail') {
        // 实心信封剪影 + 深色封口线。
        g.fillColor = uiHex(color, alpha);
        g.roundRect(-18 * s, -13 * s, 36 * s, 26 * s, 3.5 * s); g.fill();
        g.strokeColor = uiHex('#170E0D', 230);
        g.lineWidth = Math.max(1.8, 2.4 * s);
        g.moveTo(-16 * s, 10 * s); g.lineTo(0, -3 * s); g.lineTo(16 * s, 10 * s); g.stroke();
    } else if (kind === 'calendar') {
        // 实心日历剪影 + 深色装订槽、分隔线与勾选。
        g.fillColor = uiHex(color, alpha);
        g.roundRect(-17 * s, -18 * s, 34 * s, 33 * s, 5 * s); g.fill();
        g.strokeColor = uiHex('#170E0D', 225);
        g.lineWidth = Math.max(1.8, 2.4 * s);
        g.moveTo(-17 * s, 4 * s); g.lineTo(17 * s, 4 * s); g.stroke();
        g.fillColor = uiHex('#170E0D', 225);
        g.roundRect(-9 * s, 10 * s, 5 * s, 11 * s, 2.2 * s); g.fill();
        g.roundRect(4 * s, 10 * s, 5 * s, 11 * s, 2.2 * s); g.fill();
        g.lineWidth = Math.max(2.4, 3.2 * s);
        g.moveTo(-7 * s, -7 * s); g.lineTo(-2 * s, -12 * s); g.lineTo(8 * s, -2 * s); g.stroke();
    } else if (kind === 'hourglass') {
        // 实心沙漏剪影。
        g.fillColor = uiHex(color, alpha);
        g.roundRect(-14 * s, 16 * s, 28 * s, 5 * s, 2 * s); g.fill();
        g.roundRect(-14 * s, -21 * s, 28 * s, 5 * s, 2 * s); g.fill();
        g.moveTo(-11 * s, 15 * s); g.lineTo(11 * s, 15 * s);
        g.lineTo(1.8 * s, 0); g.lineTo(11 * s, -15 * s); g.lineTo(-11 * s, -15 * s);
        g.lineTo(-1.8 * s, 0); g.close(); g.fill();
        g.roundRect(-2 * s, -2 * s, 4 * s, 4 * s, 1 * s); g.fill();
    } else if (kind === 'soul') {
        // 战魂：燃烧的魂火剪影，内部镂空出深色火芯，与财宝钻石区分。
        g.fillColor = uiHex(color, alpha);
        g.moveTo(0, 21 * s);
        g.bezierCurveTo(8 * s, 13 * s, 15 * s, 6 * s, 14 * s, -5 * s);
        g.bezierCurveTo(13 * s, -14 * s, 7 * s, -19 * s, 0, -19 * s);
        g.bezierCurveTo(-7 * s, -19 * s, -13 * s, -14 * s, -14 * s, -5 * s);
        g.bezierCurveTo(-15 * s, 6 * s, -8 * s, 13 * s, 0, 21 * s);
        g.close(); g.fill();
        g.fillColor = uiHex('#170E0D', 235);
        g.moveTo(0, 9 * s);
        g.bezierCurveTo(4 * s, 4 * s, 6 * s, 0, 5 * s, -5 * s);
        g.bezierCurveTo(4 * s, -9 * s, 2 * s, -11 * s, 0, -11 * s);
        g.bezierCurveTo(-2 * s, -11 * s, -4 * s, -9 * s, -5 * s, -5 * s);
        g.bezierCurveTo(-6 * s, 0, -4 * s, 4 * s, 0, 9 * s);
        g.close(); g.fill();
    } else if (kind === 'sound') {
        // 音效：实心喇叭 + 两道向右扩散的声波。
        g.fillColor = uiHex(color, alpha);
        g.roundRect(-18 * s, -6.5 * s, 9 * s, 13 * s, 2 * s); g.fill();
        g.moveTo(-10 * s, -6 * s); g.lineTo(-1 * s, -15 * s);
        g.lineTo(-1 * s, 15 * s); g.lineTo(-10 * s, 6 * s); g.close(); g.fill();
        g.strokeColor = uiHex(color, alpha);
        g.lineWidth = Math.max(2, 3 * s);
        g.arc(1 * s, 0, 10 * s, -0.9, 0.9, false); g.stroke();
        g.arc(1 * s, 0, 17 * s, -0.9, 0.9, false); g.stroke();
    } else if (kind === 'music') {
        // 音乐：双八分音符剪影 + 连梁。
        g.fillColor = uiHex(color, alpha);
        g.ellipse(-10 * s, -12 * s, 5.2 * s, 4 * s); g.fill();
        g.ellipse(8 * s, -9 * s, 5.2 * s, 4 * s); g.fill();
        g.roundRect(-7 * s, -10 * s, 3.2 * s, 25 * s, 1.4 * s); g.fill();
        g.roundRect(11 * s, -7 * s, 3.2 * s, 25 * s, 1.4 * s); g.fill();
        g.moveTo(-6 * s, 15 * s); g.lineTo(14 * s, 18 * s);
        g.lineTo(14 * s, 10 * s); g.lineTo(-6 * s, 7 * s); g.close(); g.fill();
    } else if (kind === 'paw') {
        // 实心爪印：小尺寸导航与空槽中仍能清楚辨认，避免狗头线条糊连。
        g.fillColor = uiHex(color, alpha);
        const toes: [number, number, number, number][] = [
            [-13, 8, 4.2, 5.4], [-5, 15, 4.2, 5.6],
            [5, 15, 4.2, 5.6], [13, 8, 4.2, 5.4],
        ];
        for (const [tx, ty, rx, ry] of toes) g.ellipse(tx * s, ty * s, rx * s, ry * s);
        g.fill();
        g.moveTo(0, -15 * s);
        g.bezierCurveTo(11 * s, -15 * s, 16 * s, -7 * s, 13 * s, -1 * s);
        g.bezierCurveTo(10 * s, 5 * s, 5 * s, 2 * s, 0, 2 * s);
        g.bezierCurveTo(-5 * s, 2 * s, -10 * s, 5 * s, -13 * s, -1 * s);
        g.bezierCurveTo(-16 * s, -7 * s, -11 * s, -15 * s, 0, -15 * s);
        g.close();
        g.fill();
    } else {
        p(-14, 0, 13, 0); p(4, -10, 14, 0); p(4, 10, 14, 0);
    }
    return n;
}

export function mkDivider(parent: Node, x: number, y: number, w: number, color: string = METAL.edge): Node {
    const n = mkNode(parent, 'OrnateDivider', x, y, w, 12);
    const g = n.addComponent(Graphics);
    g.lineWidth = 1;
    g.strokeColor = uiHex(color, 150);
    const half = w / 2;
    g.moveTo(-half, 0); g.lineTo(-15, 0); g.moveTo(15, 0); g.lineTo(half, 0); g.stroke();
    g.fillColor = uiHex(color, 220);
    g.moveTo(0, 5); g.lineTo(6, 0); g.lineTo(0, -5); g.lineTo(-6, 0); g.close(); g.fill();
    g.fillColor = uiHex(color, 190);
    g.circle(-20, 0, 1.6); g.circle(20, 0, 1.6); g.fill();
    return n;
}

// 全屏遮罩改为四周渐暗的暗角：中心战场完全不压暗，仍拦截点击。
// 用于暂停、清档确认、抽奖结果、结算等原本铺全屏半透明底的场景。
export function mkScrim(parent: Node, w: number, h: number, opt: { edgeAlpha?: number; depth?: number; centerAlpha?: number } = {}): Node {
    const n = mkNode(parent, 'Scrim', 0, 0, w, h);
    const g = n.addComponent(Graphics);
    const edgeAlpha = opt.edgeAlpha ?? 150;
    const depth = Math.max(60, opt.depth ?? 140);
    const steps = 8;
    const band = depth / steps;
    for (let i = 0; i < steps; i++) {
        const a = Math.round(edgeAlpha * Math.pow((i + 1) / steps, 2) * 0.6);
        if (a <= 0) continue;
        g.fillColor = new Color(11, 7, 7, a);
        // 上
        g.rect(-w / 2, h / 2 - (i + 1) * band, w, band + 0.5);
        // 下
        g.rect(-w / 2, -h / 2 + i * band, w, band + 0.5);
        g.fill();
        // 左右
        g.rect(-w / 2 + i * band, -h / 2 + depth, band + 0.5, h - depth * 2);
        g.rect(w / 2 - (i + 1) * band, -h / 2 + depth, band + 0.5, h - depth * 2);
        g.fill();
    }
    const centerAlpha = opt.centerAlpha ?? 40;
    if (centerAlpha > 0) {
        g.fillColor = new Color(11, 7, 7, centerAlpha);
        panelPath(g, w, h, 0);
        g.fill();
    }
    return n;
}

export function mkNode(parent: Node | null, name: string, x = 0, y = 0, w = 0, h = 0): Node {
    const n = new Node(name);
    n.layer = Layers.Enum.UI_2D;
    const ut = n.addComponent(UITransform);
    ut.setContentSize(w, h);
    if (parent) parent.addChild(n);
    n.setPosition(x, y, 0);
    return n;
}

export interface LabelOpt {
    bold?: boolean;
    align?: 'left' | 'center' | 'right';
    lineHeight?: number;
    wrap?: boolean;
    outline?: boolean;
    /** 战斗飘字等特效文字保留原色，不参与 UI 主题映射 */
    rawColor?: boolean;
}

export function mkLabel(
    parent: Node, text: string, fontSize: number, color: string,
    x: number, y: number, w: number, h: number, opt: LabelOpt = {}
): Label {
    const n = mkNode(parent, 'Label', x, y, w, h);
    const lb = n.addComponent(Label);
    lb.string = text;
    lb.fontSize = fontSize;
    lb.lineHeight = opt.lineHeight || Math.round(fontSize * 1.35);
    lb.color = opt.rawColor ? hex(color) : uiHex(color);
    lb.isBold = !!opt.bold;
    // 压在立绘/战场上的文字需要一层暗描边才不糊；此前参数声明了但没生效。
    if (opt.outline) {
        const ol = n.addComponent(LabelOutline);
        ol.color = hex('#0B0707');
        ol.width = 1.5;
    }
    lb.horizontalAlign = opt.align === 'left' ? Label.HorizontalAlign.LEFT
        : opt.align === 'right' ? Label.HorizontalAlign.RIGHT : Label.HorizontalAlign.CENTER;
    lb.verticalAlign = Label.VerticalAlign.CENTER;
    lb.overflow = Label.Overflow.CLAMP;
    lb.enableWrapText = opt.wrap !== false;
    const ut = n.getComponent(UITransform)!;
    ut.setContentSize(w, h);
    return lb;
}

export function mkSprite(parent: Node, sf: SpriteFrame | null, x: number, y: number, w: number, h: number): Sprite {
    const n = mkNode(parent, 'Sprite', x, y, w, h);
    const sp = n.addComponent(Sprite);
    sp.sizeMode = Sprite.SizeMode.CUSTOM;
    sp.type = Sprite.Type.SIMPLE;
    sp.trim = false;
    if (sf) sp.spriteFrame = sf;
    const ut = n.getComponent(UITransform)!;
    ut.setContentSize(w, h);
    return sp;
}

// 技能图标按使用场景共用尺寸；同一界面不再各自写一套宽高。
export const SKILL_ICON_SIZE = {
    detail: 132,
    codex: 116,
    slot: 104,
    gacha: 62,
    card: 52,
    learned: 44,
    reward: 38,
} as const;
export type SkillIconSize = typeof SKILL_ICON_SIZE[keyof typeof SKILL_ICON_SIZE];

// 原素材均为 192×192，但外框位置不同。这里按原图坐标裁掉外围差异，
// 使技能图标在相同显示尺寸下，边框和主体的视觉大小保持一致。
const SKILL_ART_INSET: Readonly<Record<string, number>> = {
    // 新版 256×256 图标四周留白 6/6/6/3，统一内缩 3px；
    // 未接入新图的旧卡仍沿用旧 JPG 的实测内缩。
    attack: 3,
    bladeHaste: 23,
    bladeEcho: 3,
    blades: 3,
    cardLifesteal: 4,
    chargeCore: 3,
    crit: 29,
    critDamage: 25,
    critRate: 3,
    energy: 3,
    execute: 4,
    frostBounce: 3,
    haste: 13,
    holyJudge: 3,
    holySwordCd: 3,
    holyVerdict: 3,
    hp: 3,
    lifesteal: 26,
    petCommand: 3,
    petFrenzy: 3,
    petSymbiosis: 3,
    pierce: 3,
    pierceMastery: 3,
    rageAftermath: 3,
    rageExtend: 3,
    rageFrenzy: 3,
    range: 3,
    slow: 3,
    staticCling: 3,
    staticIgnite: 3,
    volley: 3,
    warcry: 4,
    width: 3,
};
const skillIconFrameCache = new WeakMap<SpriteFrame, Map<number, SpriteFrame>>();

export function mkSkillIcon(parent: Node, sf: SpriteFrame, artKey: string,
    x: number, y: number, size: SkillIconSize): Sprite {
    const sourceRect = sf.rect;
    const sourceW = sourceRect.width || 192;
    const sourceH = sourceRect.height || sourceW;
    const insetScale = sourceW / 192;
    const inset = (SKILL_ART_INSET[artKey] ?? 8) * insetScale;
    const cropW = Math.max(1, sourceW - inset * 2);
    const cropH = Math.max(1, sourceH - inset * 2);

    let byInset = skillIconFrameCache.get(sf);
    if (!byInset) {
        byInset = new Map<number, SpriteFrame>();
        skillIconFrameCache.set(sf, byInset);
    }
    const cacheKey = SKILL_ART_INSET[artKey] ?? 8;
    let frame = byInset.get(cacheKey);
    if (!frame) {
        frame = new SpriteFrame();
        frame.texture = sf.texture;
        frame.rect = new Rect(sourceRect.x + inset, sourceRect.y + inset, cropW, cropH);
        frame.originalSize = new Size(cropW, cropH);
        frame.offset = new Vec2(0, 0);
        frame.packable = false;
        byInset.set(cacheKey, frame);
    }
    return mkSprite(parent, frame, x, y, size, size);
}

// 属性剪影为 96×96，原图透明留白不同；这里按可见内容边界归一化，避免攻击偏小。
const STAT_ICON_TRIM: Readonly<Record<string, [number, number, number, number]>> = {
    attack: [18, 17, 59, 62],
    critDamage: [10, 7, 78, 81],
    critRate: [14, 12, 66, 72],
    haste: [14, 12, 66, 72],
    hp: [8, 11, 78, 73],
    lifesteal: [11, 11, 74, 77],
};
const statIconFrameCache = new WeakMap<SpriteFrame, SpriteFrame>();

export function mkStatIcon(parent: Node, sf: SpriteFrame, artKey: string,
    x: number, y: number, visibleSize: number): Sprite {
    const r = sf.rect;
    const [tx, ty, tw, th] = STAT_ICON_TRIM[artKey] || [8, 8, 80, 80];
    const scaleX = (r.width || 96) / 96;
    const scaleY = (r.height || 96) / 96;
    let frame = statIconFrameCache.get(sf);
    if (!frame) {
        frame = new SpriteFrame();
        frame.texture = sf.texture;
        // 配置表的 ty 按图片左上角计；Cocos 的 rect.y 从左下角起算。
        frame.rect = new Rect(r.x + tx * scaleX,
            r.y + r.height - (ty + th) * scaleY, tw * scaleX, th * scaleY);
        frame.originalSize = new Size(tw * scaleX, th * scaleY);
        frame.offset = new Vec2(0, 0);
        frame.packable = false;
        statIconFrameCache.set(sf, frame);
    }
    const fit = visibleSize / Math.max(tw, th);
    return mkSprite(parent, frame, x, y, tw * fit, th * fit);
}

// 等比铺满（cover），超出屏幕的部分自然被裁掉
export function coverSprite(parent: Node, sf: SpriteFrame | null, w: number, h: number): Sprite {
    let iw = 720, ih = 1280;
    if (sf) {
        const r = sf.rect;
        iw = r.width || 720;
        ih = r.height || 1280;
    }
    const scale = Math.max(w / iw, h / ih);
    return mkSprite(parent, sf, 0, 0, iw * scale, ih * scale);
}

export function mkRect(
    parent: Node, color: string, x: number, y: number, w: number, h: number,
    alpha = 255, radius = 0, strokeColor?: string, strokeWidth = 2
): Node {
    const n = mkNode(parent, 'Rect', x, y, w, h);
    const g = n.addComponent(Graphics);
    if (radius > 0) g.roundRect(-w / 2, -h / 2, w, h, radius);
    else g.rect(-w / 2, -h / 2, w, h);
    g.fillColor = uiHex(color, alpha);
    g.fill();
    if (strokeColor) {
        g.lineWidth = strokeWidth;
        g.strokeColor = uiHex(strokeColor, 255);
        if (radius > 0) g.roundRect(-w / 2, -h / 2, w, h, radius);
        else g.rect(-w / 2, -h / 2, w, h);
        g.stroke();
    }
    return n;
}

export interface BackdropOpt {
    accent?: string;
    theme?: UITheme;
    /** 兼容旧调用；新页面优先通过 theme.pattern 选择材质 */
    hatch?: boolean;
    pattern?: 'grid' | 'hatch' | 'runes';
    /** 顶部光晕中心 Y，默认屏幕上方 1/4 处 */
    glowY?: number;
    /** 是否绘制内置顶部椭圆光晕；需要自定义柔和聚光时可关闭 */
    glow?: boolean;
}

function lerpColor(a: Color, b: Color, t: number, alpha = 255): Color {
    const k = Math.max(0, Math.min(1, t));
    return new Color(
        Math.round(a.r + (b.r - a.r) * k),
        Math.round(a.g + (b.g - a.g) * k),
        Math.round(a.b + (b.b - a.b) * k),
        alpha,
    );
}

// 分层页面背景：近黑纵向渐变 + 系统副色微光 + 可替换材质纹理 + 四周暗角。
export function drawBackdrop(parent: Node, w: number, h: number, opt: BackdropOpt = {}): Node {
    const n = mkNode(parent, 'Backdrop', 0, 0, w, h);
    const g = n.addComponent(Graphics);
    const accent = uiHex(opt.accent || opt.theme?.accent || '#D8B56A');
    const mid = uiHex(opt.theme?.surface || '#09090C');
    const top = lerpColor(mid, accent, 0.075);
    const bottom = uiHex('#030304');
    const pattern = opt.pattern || opt.theme?.pattern || (opt.hatch ? 'hatch' : 'grid');

    const bands = 18;
    const bh = h / bands;
    for (let i = 0; i < bands; i++) {
        const t = i / (bands - 1);
        const c = t < 0.5 ? lerpColor(top, mid, t / 0.5) : lerpColor(mid, bottom, (t - 0.5) / 0.5);
        g.fillColor = c;
        g.rect(-w / 2, h / 2 - (i + 1) * bh - 0.5, w, bh + 1);
        g.fill();
    }

    if (opt.glow !== false) {
        const glowY = opt.glowY === undefined ? h / 2 - 180 : opt.glowY;
        g.fillColor = new Color(accent.r, accent.g, accent.b, 13);
        g.ellipse(0, glowY, w * 0.56, 230);
        g.fill();
        g.fillColor = new Color(accent.r, accent.g, accent.b, 7);
        g.ellipse(0, glowY - 40, w * 0.76, 170);
        g.fill();
    }

    g.lineWidth = 1;
    g.strokeColor = new Color(accent.r, accent.g, accent.b, pattern === 'grid' ? 11 : 6);
    for (let x = -w / 2 + 24; x < w / 2; x += 48) {
        g.moveTo(x, -h / 2);
        g.lineTo(x, h / 2);
    }
    for (let y = -h / 2 + 24; y < h / 2; y += 48) {
        g.moveTo(-w / 2, y);
        g.lineTo(w / 2, y);
    }
    g.stroke();

    if (pattern === 'hatch') {
        g.strokeColor = new Color(accent.r, accent.g, accent.b, 13);
        for (let d = -w; d < h; d += 64) {
            g.moveTo(-w / 2, -h / 2 + d);
            g.lineTo(w / 2, -h / 2 + d + w);
        }
        g.stroke();
    } else if (pattern === 'runes') {
        g.strokeColor = new Color(accent.r, accent.g, accent.b, 15);
        for (let y = -h / 2 + 88; y < h / 2 - 40; y += 144) {
            for (let x = -w / 2 + 72; x < w / 2; x += 144) {
                g.moveTo(x, y + 9); g.lineTo(x + 9, y); g.lineTo(x, y - 9); g.lineTo(x - 9, y); g.close();
                g.moveTo(x - 4, y); g.lineTo(x + 4, y);
            }
        }
        g.stroke();
    }

    const vig = 7;
    for (let i = 0; i < vig; i++) {
        const a = Math.round(12 + i * 12);
        const band = 16 + i * 20;
        g.fillColor = new Color(0, 0, 0, a);
        g.rect(-w / 2, h / 2 - band, w, band);
        g.fill();
        g.fillColor = new Color(0, 0, 0, a);
        g.rect(-w / 2, -h / 2, w, band);
        g.fill();
        g.fillColor = new Color(0, 0, 0, Math.round(a * 0.8));
        g.rect(-w / 2, -h / 2, band, h);
        g.fill();
        g.fillColor = new Color(0, 0, 0, Math.round(a * 0.8));
        g.rect(w / 2 - band, -h / 2, band, h);
        g.fill();
    }
    return n;
}

export interface CardOpt {
    fill?: string;
    /** 底板不透明度；默认 255，需要透出页面背景时单独降低。 */
    fillAlpha?: number;
    /** 顶部高光色（与 fill 叠加，形成轻微渐变） */
    topFill?: string;
    /** 底部暗部色 */
    bottomFill?: string;
    stroke?: string;
    strokeWidth?: number;
    radius?: number;
    /** 材质层级：modal=弹窗机身 / card=标准卡 / well=内嵌槽 / chip=芯片 */
    level?: 'modal' | 'card' | 'well' | 'chip';
    /** 内发光颜色 */
    glow?: string;
    glowAlpha?: number;
    shadow?: boolean;
    /** 左侧竖条强调色 */
    accent?: string;
}

// 分层卡片：外阴影 + 底色 + 上部高光 + 内发光描边 + 左侧强调条
// level 统一材质层级与切角：modal 14 / card 10 / well 6 / chip 6，调用点不再各传一套。
export function mkCard(parent: Node, x: number, y: number, w: number, h: number, opt: CardOpt = {}): Node {
    const n = mkNode(parent, 'Card', x, y, w, h);
    const g = n.addComponent(Graphics);
    const level = opt.level;
    const cutOf = (): number => {
        if (level === 'modal') return CUT.modal;
        if (level === 'card') return CUT.card;
        if (level === 'well' || level === 'chip') return CUT.chip;
        return opt.radius !== undefined
            ? Math.max(0, opt.radius)
            : CUT.card;
    };
    const cut = cutOf();
    const fill = opt.fill || (level === 'well' ? METAL.well : UI.card);
    const shadow = opt.shadow === undefined ? level === 'modal' : opt.shadow;
    if (shadow) {
        g.fillColor = new Color(0, 0, 0, 92);
        panelPath(g, w - 4, h, cut, 2, -5);
        g.fill();
    }
    g.fillColor = uiHex(fill, opt.fillAlpha ?? 255);
    panelPath(g, w, h, cut);
    g.fill();
    if (opt.topFill) {
        const fh = Math.max(6, h * 0.46);
        g.fillColor = uiHex(opt.topFill, 105);
        g.rect(-w / 2 + cut, h / 2 - fh, w - cut * 2, fh - 2);
        g.fill();
    }
    if (opt.bottomFill) {
        g.fillColor = uiHex(opt.bottomFill, 155);
        g.rect(-w / 2 + cut, -h / 2 + 1, w - cut * 2, Math.max(6, h * 0.3));
        g.fill();
    }
    // 顶部金属高光与底部暗边，形成锻造面板的厚度；高光改用赤血蛮荒的暖亮色。
    g.fillColor = new Color(255, 208, 160, 30);
    g.rect(-w / 2 + cut, h / 2 - 1.5, Math.max(0, w - cut * 2), 1);
    g.fill();
    g.fillColor = new Color(0, 0, 0, 115);
    g.rect(-w / 2 + cut, -h / 2 + 1, Math.max(0, w - cut * 2), 2);
    g.fill();
    if (opt.glow) {
        const ga = opt.glowAlpha === undefined ? 110 : opt.glowAlpha;
        g.lineWidth = 1.5;
        g.strokeColor = uiHex(opt.glow, ga);
        panelPath(g, w - 5, h - 5, Math.max(0, cut - 2));
        g.stroke();
        g.lineWidth = 1;
        g.strokeColor = uiHex(opt.glow, Math.round(ga * 0.42));
        panelPath(g, w - 11, h - 11, Math.max(0, cut - 4));
        g.stroke();
    }
    if (opt.stroke) {
        g.lineWidth = opt.strokeWidth === undefined ? 1.35 : opt.strokeWidth;
        g.strokeColor = uiHex(opt.stroke);
        panelPath(g, w, h, cut);
        g.stroke();
        g.lineWidth = 1;
        g.strokeColor = uiHex('#D8B46A', Math.round((opt.stroke === '#3A3025' ? 36 : 58)));
        panelPath(g, w - 4, h - 4, Math.max(0, cut - 1));
        g.stroke();
        metalCorners(g, w, h, opt.stroke, opt.stroke === '#3A3025' ? 85 : 155);
    }
    if (opt.accent) {
        g.fillColor = uiHex(opt.accent, 230);
        g.roundRect(-w / 2 + 5, -h / 2 + 11, 4, Math.max(4, h - 22), 2);
        g.fill();
        g.fillColor = uiHex(opt.accent, 34);
        g.roundRect(-w / 2 + 4, -h / 2 + 9, 8, Math.max(6, h - 18), 4);
        g.fill();
    }
    return n;
}

export interface BarOpt {
    track?: string;
    from?: string;
    to?: string;
    glow?: boolean;
}

// 渐变进度条：圆角轨道 + 分段渐变填充 + 完成态高亮
export function mkBar(parent: Node, x: number, y: number, w: number, h: number, ratio: number, opt: BarOpt = {}): Node {
    const n = mkNode(parent, 'Bar', x, y, w, h);
    const g = n.addComponent(Graphics);
    const r = h / 2;
    const k = Math.max(0, Math.min(1, Number(ratio) || 0));
    g.fillColor = uiHex(opt.track || METAL.well);
    g.roundRect(-w / 2, -h / 2, w, h, r);
    g.fill();
    g.lineWidth = 1;
    g.strokeColor = uiHex(METAL.edgeSoft, 190);
    g.roundRect(-w / 2, -h / 2, w, h, r);
    g.stroke();
    if (k > 0) {
        const fw = Math.max(h, k * w);
        const from = uiHex(opt.from || CHAIN.dark);
        const to = uiHex(opt.to || CHAIN.gold);
        const left = -w / 2;
        // 左右两端用圆做圆角，中段按 20 段插值，形成真正的横向渐变
        g.fillColor = from;
        g.circle(left + r, 0, r - 0.5);
        g.fill();
        g.fillColor = to;
        g.circle(left + fw - r, 0, r - 0.5);
        g.fill();
        const segs = 20;
        const bodyX = left + r;
        const bodyW = Math.max(0, fw - h);
        for (let i = 0; i < segs; i++) {
            const t0 = i / segs, t1 = (i + 1) / segs;
            g.fillColor = lerpColor(from, to, (t0 + t1) / 2);
            g.rect(bodyX + bodyW * t0, -r + 0.5, bodyW * (t1 - t0) + 0.6, h - 1);
            g.fill();
        }
        // 顶部高光
        g.fillColor = new Color(255, 245, 220, 46);
        g.roundRect(left + r, h / 2 - 4, Math.max(0, fw - h), 2, 1);
        g.fill();
        if (opt.glow || k >= 1) {
            g.lineWidth = 2;
            g.strokeColor = new Color(to.r, to.g, to.b, k >= 1 ? 220 : 120);
            g.roundRect(left, -h / 2, fw, h, r);
            g.stroke();
        }
    }
    return n;
}

export function tap(n: Node, cb: () => void, scaleFx = true): void {
    n.on(Node.EventType.TOUCH_START, (e: EventTouch) => {
        e.propagationStopped = true;
        if (scaleFx) n.setScale(0.96, 0.96, 1);
    }, n);
    n.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
        e.propagationStopped = true;
        if (scaleFx) n.setScale(1, 1, 1);
        audioMgr.play('click', 0.45, 60);
        cb();
    }, n);
    n.on(Node.EventType.TOUCH_CANCEL, () => {
        if (scaleFx) n.setScale(1, 1, 1);
    }, n);
}

// ===== 统一操作组件：720×1280 设计坐标，不再按页面各自乘 1.85 =====
export const UI = {
    bg: '#0B0707',
    card: '#170E0D',
    cardRaised: '#2A1512',
    text: '#F5E7DC',
    muted: '#C6AEA2',
    dim: '#A48B80',
    gold: '#E58961',
    goldDeep: '#7E352B',
    red: '#781D18',
    redBright: '#A83A2B',
    success: '#9BD46B',
    danger: '#F08A68',
    relic: '#C9A6FF',
};

export interface UITheme {
    accent: string;
    deep: string;
    surface: string;
    sigil: SigilKind;
    pattern: 'grid' | 'hatch' | 'runes';
}

// ===== 界面统一令牌（唯一真源）：页面只引用令牌，不再写裸色值 =====
export const TYPE = {
    display: 48, h1: 40, h2: 32, h3: 26,
    bodyL: 22, body: 20, bodyS: 18,
    caption: 16, micro: 14, tiny: 12,
} as const;

export const CUT = { modal: 14, card: 10, chip: 6, tag: 4 } as const;

export const SPACE = { gutter: 32, panel: 24, gap: 12, gapL: 16, section: 32 } as const;

export const METAL = {
    base: '#170E0D', raised: '#2A1512', well: '#0B0707',
    edge: '#7E352B', edgeSoft: '#5A3A2E',
    hi: '#FFD0A0', hiSoft: '#F5E7DC',
} as const;

// 金属金只用于锁链/铆钉/图标立体层，不用于正文与按钮文字
export const CHAIN = {
    gold: '#E0A25E', hi: '#FFD0A0', dark: '#5A3A22', hole: '#0B0707',
} as const;

export const STATE = {
    success: '#9BD46B', danger: '#F08A68', dangerDeep: '#A83A2B',
    gem: '#79BFE4', relic: '#C9A6FF', pet: '#E0A25E',
    plusFill: '#2E6B52', plusStroke: '#8FD3AE',
} as const;

// 同一套暗色骨架：主线页面保留暖金，功能页用克制的语义色做方位区分。
// accent 只影响页头标题/纹章与页签选中态；按钮与资源徽章仍统一 UI.gold，不破坏整体风格。
export const UI_THEMES: Record<string, UITheme> = {
    default: { accent: UI.gold, deep: UI.goldDeep, surface: '#130C0B', sigil: 'sword', pattern: 'hatch' },
    mode: { accent: UI.gold, deep: UI.goldDeep, surface: '#170E0D', sigil: 'sword', pattern: 'hatch' },
    stage: { accent: UI.gold, deep: UI.goldDeep, surface: '#120C0B', sigil: 'crown', pattern: 'hatch' },
    talent: { accent: STATE.success, deep: '#3B5C2C', surface: '#15140D', sigil: 'shield', pattern: 'hatch' },
    codex: { accent: STATE.relic, deep: '#4A3568', surface: '#140F16', sigil: 'book', pattern: 'runes' },
    boss: { accent: STATE.danger, deep: '#6E3026', surface: '#1A0B0A', sigil: 'skull', pattern: 'hatch' },
    achievements: { accent: '#FFC857', deep: '#7A5A1E', surface: '#1A1409', sigil: 'trophy', pattern: 'hatch' },
    shop: { accent: STATE.gem, deep: '#2C556B', surface: '#0F1518', sigil: 'coin', pattern: 'runes' },
    leaderboard: { accent: CHAIN.gold, deep: '#6B4A24', surface: '#180F0D', sigil: 'trophy', pattern: 'hatch' },
    skins: { accent: '#D98AA0', deep: '#6B3546', surface: '#180D10', sigil: 'sword', pattern: 'runes' },
    settings: { accent: UI.gold, deep: UI.goldDeep, surface: '#140E0D', sigil: 'shield', pattern: 'hatch' },
    privacy: { accent: UI.gold, deep: UI.goldDeep, surface: '#130F0C', sigil: 'lock', pattern: 'hatch' },
    history: { accent: UI.gold, deep: UI.goldDeep, surface: '#150D0C', sigil: 'book', pattern: 'hatch' },
};

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'disabled' | 'hero';

export interface ButtonOpt {
    variant?: ButtonVariant;
    width?: number;
    height?: number;
    fontSize?: number;
    enabled?: boolean;
    subtitle?: string;
    icon?: SigilKind;
    palette?: { fill: string; stroke: string; text: string };
    strokeWidth?: number;
    // 滚动列表可传入带 Mask 视口判断的绑定，避免裁剪区外仍可点击
    bind?: (node: Node, onClick: () => void) => void;
}

// 返回按钮使用更明亮的暖红铜色，在深色背景上保持醒目，同时弱于主操作按钮。
export const BACK_BUTTON_PALETTE = {
    fill: '#8C3F2D', stroke: '#F09A63', text: '#FFF0D8', alpha: 255,
};

function buttonPalette(variant: ButtonVariant): { fill: string; stroke: string; text: string; alpha: number } {
    switch (variant) {
        // 主按钮对齐方案B参考板：亮暖铜描边 + 上亮下深的暖色渐变 + 深棕字。
        case 'primary': return { fill: '#EC8B62', stroke: '#FFE1C5', text: '#2A1510', alpha: 255 };
        case 'secondary': return { fill: UI.cardRaised, stroke: UI.goldDeep, text: UI.gold, alpha: 255 };
        case 'danger': return { fill: '#3A1714', stroke: UI.danger, text: '#F0B0A4', alpha: 255 };
        case 'disabled': return { fill: '#1C1B1E', stroke: '#514A42', text: '#9B9285', alpha: 245 };
        // 抽卡 GO 专用：暗红底 + 金属描边，全站仅此一处，不再另写调色板
        case 'hero': return { fill: '#B92D22', stroke: CHAIN.hi, text: '#FFE1C5', alpha: 255 };
        default: return { fill: METAL.well, stroke: '#5A4A3A', text: UI.muted, alpha: 240 };
    }
}

export function mkButton(parent: Node, text: string, x: number, y: number, onClick: () => void, opt: ButtonOpt = {}): Node {
    const w = opt.width ?? 420;
    const h = opt.height ?? 88;
    const enabled = opt.enabled !== false && opt.variant !== 'disabled';
    const variant: ButtonVariant = enabled ? (opt.variant || 'secondary') : 'disabled';
    const p = { ...buttonPalette(variant), ...opt.palette };
    const n = mkNode(parent, `Btn_${text}`, x, y, w, h);
    // 即使父节点曾被其他脚本缩放，按钮自身也必须保持设计尺寸。
    n.setScale(1, 1, 1);
    const g = n.addComponent(Graphics);
    // 按钮只有 4 档高度：48 / 64 / 78 / 92(hero)，切角固定 6，hero 用 10。
    const cut = h >= 86 ? CUT.card : CUT.chip;
    g.fillColor = new Color(0, 0, 0, 90);
    panelPath(g, w - 3, h, cut, 1, -3); g.fill();
    g.fillColor = uiHex(p.fill, p.alpha);
    panelPath(g, w, h, cut); g.fill();
    if (variant === 'primary') {
        // 主按钮专用纵向渐变：顶部亮高光 #FFE0C2 过渡到底部暖橙 #E68057。
        const topC = uiHex('#FFE0C2');
        const botC = uiHex('#E68057');
        const pad = 2;
        const bands = Math.max(8, Math.round(h / 6));
        const faceH = h - pad * 2;
        const bh = faceH / bands;
        for (let i = 0; i < bands; i++) {
            const t = (i + 0.5) / bands;
            const yTop = h / 2 - pad - i * bh;
            const yBot = yTop - bh;
            // 顶部/底部条带跟随切角收窄，避免渐变溢出面板轮廓。
            const depthTop = h / 2 - yTop;
            const depthBot = h / 2 - yBot;
            const inset = Math.max(0, cut - Math.min(depthTop, depthBot)) + pad;
            g.fillColor = new Color(
                Math.round(topC.r + (botC.r - topC.r) * t),
                Math.round(topC.g + (botC.g - topC.g) * t),
                Math.round(topC.b + (botC.b - topC.b) * t),
                255,
            );
            g.rect(-w / 2 + inset, yBot, w - inset * 2, bh + 0.6);
            g.fill();
        }
    } else {
        // 上半部金属/皮革高光，保持次级按钮的立体感。
        g.fillColor = uiHex('#D8B46A', 14);
        g.rect(-w / 2 + cut, 1, w - cut * 2, h / 2 - 2); g.fill();
    }
    g.lineWidth = opt.strokeWidth ?? (variant === 'primary' ? 1.9 : 1.3);
    g.strokeColor = uiHex(p.stroke, variant === 'ghost' ? 135 : 220);
    panelPath(g, w, h, cut); g.stroke();
    g.lineWidth = 1;
    g.strokeColor = uiHex('#F5D994', variant === 'disabled' ? 24 : 54);
    panelPath(g, w - 4, h - 4, Math.max(2, cut - 2)); g.stroke();
    if (h >= 58 && w >= 120) metalCorners(g, w, h, p.stroke, variant === 'primary' ? 190 : 105);
    if (variant === 'primary') {
        g.fillColor = new Color(255, 244, 226, 96);
        g.rect(-w / 2 + cut, h / 2 - 4, w - cut * 2, 1.5); g.fill();
        // 主操作两侧的小菱形改为深棕嵌饰，与深棕文字呼应，不抢渐变主体。
        g.fillColor = uiHex('#2A1510', 150);
        for (const sx of [-1, 1]) {
            const dx = sx * (w / 2 - 22);
            g.moveTo(dx, 4); g.lineTo(dx + 4, 0); g.lineTo(dx, -4); g.lineTo(dx - 4, 0); g.close();
        }
        g.fill();
    }
    const fs = opt.fontSize ?? (h >= 86 ? TYPE.h2 : h >= 70 ? TYPE.h3 : h >= 56 ? TYPE.bodyL : TYPE.body);
    if (opt.icon) {
        // 文字始终以按钮中心为基准；图标放在文字左侧，不把文字挤向右边。
        const iconSize = Math.min(30, h * 0.42);
        const gap = 8;
        let textWidth = 0;
        for (const ch of text) {
            textWidth += /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/.test(ch) ? fs : fs * 0.58;
        }
        textWidth = Math.min(textWidth, w - 76);
        const iconX = -(textWidth / 2 + gap + iconSize / 2);
        mkSigil(n, opt.icon, iconX, opt.subtitle ? 12 : 0,
            iconSize, p.text, enabled ? 210 : 120);
    }
    const textInset = opt.icon ? 48 : 28;
    mkLabel(n, text, fs, p.text, 0, opt.subtitle ? 13 : 0,
        w - textInset, opt.subtitle ? 34 : h - 12,
        { bold: true, wrap: false });
    if (opt.subtitle) {
        mkLabel(n, opt.subtitle, TYPE.micro, enabled ? UI.muted : '#8E8578', 0, -20, w - 28, 25,
            { wrap: false });
    }
    if (enabled) {
        if (opt.bind) opt.bind(n, onClick);
        else tap(n, onClick);
    }
    return n;
}

export const BOTTOM_RETURN_BAR_HEIGHT = 64;

// 所有局外页面共用的底部返回区：独立黑底与居中按钮，避免被列表和卡片遮盖。
export function mkBottomReturnButton(parent: Node, onBack: () => void,
    text = '返回主界面', width = 220, height = 42, fontSize = 18, flat = false): Node {
    const ut = parent.getComponent(UITransform);
    const W = ut?.width || 720;
    const H = ut?.height || 1280;
    const bar = mkNode(parent, 'BottomReturn', 0, -H / 2 + BOTTOM_RETURN_BAR_HEIGHT / 2,
        W, BOTTOM_RETURN_BAR_HEIGHT);
    bar.addComponent(BlockInputEvents);
    if (!flat) {
        mkRect(bar, '#050404', 0, 0, W, BOTTOM_RETURN_BAR_HEIGHT, 248);
        mkRect(bar, '#4A3A2B', 0, BOTTOM_RETURN_BAR_HEIGHT / 2 - 1, W, 1, 190);
    }
    const button = mkButton(bar, text, 0, 0, onBack, {
        variant: 'secondary', width, height, fontSize,
        palette: BACK_BUTTON_PALETTE, strokeWidth: 1.8,
    });
    button.name = 'ReturnButton';
    return button;
}

export function mkPageHeader(parent: Node, title: string, top: number, onBack?: (() => void) | null,
    subtitle = '', opt: {
        ornaments?: boolean; divider?: boolean; theme?: UITheme; backButton?: boolean;
        backText?: string; backWidth?: number;
    } = {}): Node {
    const W = parent.getComponent(UITransform)?.width || 720;
    const theme = opt.theme || UI_THEMES.default;
    const hasBack = typeof onBack === 'function';
    mkLabel(parent, title, 40, theme.accent, 0, top - 58, W - 80, 54,
        { bold: true, wrap: false });
    if (hasBack && opt.backButton !== false) {
        mkBottomReturnButton(parent, onBack, opt.backText || '返回主界面', opt.backWidth ?? 220);
    }
    if (opt.ornaments !== false) {
        const titleHalf = Math.min(210, title.length * 22 + 26);
        mkSigil(parent, theme.sigil, -titleHalf - 20, top - 58, 24, theme.deep, 210);
        const right = mkSigil(parent, theme.sigil, titleHalf + 20, top - 58, 24, theme.deep, 210);
        if (theme.sigil === 'sword') right.angle = 180;
    }
    if (subtitle) mkLabel(parent, subtitle, 19, UI.muted, 0, top - 108, W - 80, 30, { wrap: false });
    if (opt.divider !== false) mkDivider(parent, 0, top - (subtitle ? 134 : 103), subtitle ? 190 : 150, theme.deep);
    return parent;
}

export function mkChip(parent: Node, text: string, x: number, y: number, w: number,
    opt: { color?: string; fill?: string; fontSize?: number; h?: number } = {}): Node {
    const h = opt.h ?? 34;
    const color = opt.color || UI.gold;
    const n = mkNode(parent, 'Chip', x, y, w, h);
    const g = n.addComponent(Graphics);
    g.fillColor = uiHex(opt.fill || '#211A14', 245);
    panelPath(g, w, h, Math.min(7, h * 0.22)); g.fill();
    g.lineWidth = 1;
    g.strokeColor = uiHex(color, 145);
    panelPath(g, w, h, Math.min(7, h * 0.22)); g.stroke();
    mkLabel(n, text, opt.fontSize ?? 17, color, 0, 0, w - 12, h - 4, { bold: true, wrap: false });
    return n;
}

export function mkTab(parent: Node, text: string, x: number, y: number, w: number, h: number,
    selected: boolean, onClick: () => void,
    opt: { fontSize?: number; theme?: UITheme; bind?: (n: Node, cb: () => void) => void } = {}): Node {
    const n = mkNode(parent, `Tab_${text}`, x, y, w, h);
    const g = n.addComponent(Graphics);
    const theme = opt.theme || UI_THEMES.default;
    const cut = Math.min(9, h * 0.2);
    g.fillColor = uiHex(selected ? theme.surface : '#0C0C0F', selected ? 255 : 242);
    panelPath(g, w, h, cut); g.fill();
    g.lineWidth = selected ? 1.7 : 1.1;
    g.strokeColor = uiHex(selected ? theme.accent : '#3B3838', selected ? 230 : 180);
    panelPath(g, w, h, cut); g.stroke();
    if (selected) {
        g.fillColor = uiHex(theme.accent, 235);
        g.moveTo(0, -h / 2 + 2); g.lineTo(8, -h / 2 + 7); g.lineTo(0, -h / 2 + 12); g.lineTo(-8, -h / 2 + 7); g.close(); g.fill();
        g.fillColor = uiHex(theme.accent, 22);
        g.rect(-w / 2 + cut, 1, w - cut * 2, h / 2 - 2); g.fill();
    }
    mkLabel(n, text, opt.fontSize ?? 21, selected ? theme.accent : UI.muted, 0, 1, w - 16, h - 10,
        { bold: selected, wrap: false });
    if (opt.bind) opt.bind(n, onClick); else tap(n, onClick);
    return n;
}

export function mkResourceBadge(parent: Node, text: string, x: number, y: number, w: number,
    opt: { icon?: SigilKind; iconFrame?: SpriteFrame | null; iconSize?: number; iconW?: number; iconH?: number;
        textX?: number; textWidth?: number; color?: string; fill?: string; fillAlpha?: number; fontSize?: number } = {}): Node {
    const color = opt.color || UI.gold;
    const h = 40;
    const n = mkNode(parent, 'ResourceBadge', x, y, w, h);
    const g = n.addComponent(Graphics);
    // L4 芯片：内嵌槽底 + 1px 语义描边
    g.fillColor = uiHex(opt.fill || METAL.well, opt.fillAlpha ?? 235); panelPath(g, w, h, CUT.chip); g.fill();
    g.lineWidth = 1; g.strokeColor = uiHex(color, 160); panelPath(g, w, h, CUT.chip); g.stroke();
    const iconW = opt.iconW || opt.iconSize || 28;
    if (opt.iconFrame) mkSprite(n, opt.iconFrame, -w / 2 + 24, 0, iconW, opt.iconH || iconW);
    else if (opt.icon) mkSigil(n, opt.icon, -w / 2 + 24, 0, opt.iconSize || 23, color, 245);
    mkLabel(n, text, opt.fontSize ?? 18, color, opt.textX ?? (opt.icon ? 9 : 0), 0,
        opt.textWidth ?? w - (opt.icon ? 46 : 20), h - 6,
        { bold: true, wrap: false });
    return n;
}

export function mkEmptyState(parent: Node, title: string, desc: string, y: number,
    actionText?: string, onAction?: () => void, actionWidth = 300): Node {
    const W = parent.getComponent(UITransform)?.width || 640;
    const n = mkCard(parent, 0, y, Math.min(W - 90, 560), actionText ? 300 : 230, {
        fill: '#12100E', stroke: '#3A3025', radius: 16, shadow: false,
    });
    // 空状态符号使用简洁菱形，不引入新素材
    const gem = mkNode(n, 'EmptyGem', 0, 72, 58, 58);
    const g = gem.addComponent(Graphics);
    g.fillColor = uiHex('#3A2E20', 210);
    g.moveTo(0, 25); g.lineTo(23, 0); g.lineTo(0, -25); g.lineTo(-23, 0); g.close(); g.fill();
    mkLabel(n, title, 28, UI.gold, 0, 8, 480, 42, { bold: true });
    mkLabel(n, desc, 20, UI.muted, 0, -43, 470, 64);
    if (actionText && onAction) mkButton(n, actionText, 0, -105, onAction,
        { variant: 'secondary', width: actionWidth, height: 68, fontSize: 22 });
    return n;
}

// 轻量入场：仅透明度与轻微位移，不做长时间或刺眼动画
export function animateScreenIn(n: Node): void {
    // 页面内容在页头之后创建时，仍保证底部返回区位于列表和卡片之上。
    const bottomReturn = n.getChildByName('BottomReturn');
    if (bottomReturn) bottomReturn.setSiblingIndex(n.children.length - 1);
    const op = n.getComponent(UIOpacity) || n.addComponent(UIOpacity);
    op.opacity = 0;
    tween(op).to(0.16, { opacity: 255 }).start();
}

export function setOpacity(n: Node, alpha: number): UIOpacity {
    const op = n.getComponent(UIOpacity) || n.addComponent(UIOpacity);
    op.opacity = Math.max(0, Math.min(255, Math.round(alpha)));
    return op;
}

export function clearNode(n: Node): void {
    const kids = n.children.slice();
    for (const c of kids) c.destroy();
    n.removeAllChildren();
}

export function toNodeSpace(n: Node, uiX: number, uiY: number): Vec3 {
    const ut = n.getComponent(UITransform)!;
    return ut.convertToNodeSpaceAR(new Vec3(uiX, uiY, 0));
}
