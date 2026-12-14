import {
    Color, EventTouch, Graphics, Label, Layers, Node, Rect, Size, Sprite, SpriteFrame,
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

export function hex(s: string, a = 255): Color {
    const v = parseInt(s.replace('#', ''), 16);
    return new Color((v >> 16) & 255, (v >> 8) & 255, v & 255, a);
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
    g.strokeColor = hex(color, alpha);
    for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
            g.moveTo(sx * x, sy * (y - len));
            g.lineTo(sx * x, sy * y);
            g.lineTo(sx * (x - len), sy * y);
        }
    }
    g.stroke();
    g.fillColor = hex(color, Math.min(255, alpha + 35));
    for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
            g.circle(sx * (x - 5), sy * (y - 5), 2.1);
        }
    }
    g.fill();
}

export type SigilKind = 'sword' | 'shield' | 'attackBlade' | 'heartPlus' | 'hasteBlade' | 'leechBlade' | 'critCross' | 'critBurst' | 'crown' | 'trophy' | 'book' | 'lock' | 'check' | 'skull' | 'coin' | 'arrow' | 'bolt' | 'gem' | 'paw';

// 统一的程序化线性纹章；不使用 emoji，避免不同平台字形不一致。
export function mkSigil(parent: Node, kind: SigilKind, x: number, y: number, size: number,
    color = '#F2C66D', alpha = 255): Node {
    const n = mkNode(parent, `Sigil_${kind}`, x, y, size, size);
    const g = n.addComponent(Graphics);
    const s = size / 48;
    g.lineWidth = Math.max(1.6, 2.4 * s);
    g.lineCap = Graphics.LineCap.ROUND;
    g.lineJoin = Graphics.LineJoin.ROUND;
    g.strokeColor = hex(color, alpha);
    g.fillColor = hex(color, Math.round(alpha * 0.18));
    const p = (x1: number, y1: number, x2: number, y2: number): void => {
        g.moveTo(x1 * s, y1 * s); g.lineTo(x2 * s, y2 * s);
    };
    if (kind === 'sword') {
        p(0, 19, 0, -13); p(-8, -8, 8, -8); p(-5, -13, 5, -13); p(0, -13, 0, -20);
        g.moveTo(0, 21 * s); g.lineTo(4 * s, 13 * s); g.lineTo(0, -7 * s); g.lineTo(-4 * s, 13 * s); g.close(); g.fill();
    } else if (kind === 'shield') {
        g.moveTo(0, 20 * s); g.lineTo(16 * s, 13 * s); g.lineTo(14 * s, -7 * s);
        g.lineTo(0, -21 * s); g.lineTo(-14 * s, -7 * s); g.lineTo(-16 * s, 13 * s); g.close();
        g.fill(); g.stroke(); p(0, 11, 0, -11); p(-7, 1, 7, 1);
    } else if (kind === 'attackBlade') {
        // 参考图的粗短斜刃：右上刀尖、左下刀柄，均为实心剪影。
        g.fillColor = hex(color, alpha);
        g.moveTo(-15 * s, -17 * s); g.lineTo(-7 * s, -19 * s);
        g.lineTo(15 * s, 8 * s); g.lineTo(17 * s, 19 * s);
        g.lineTo(6 * s, 15 * s); g.lineTo(-15 * s, -9 * s); g.close(); g.fill();
        g.lineWidth = Math.max(3, 5 * s);
        p(-13, -8, -5, -16);
        g.stroke();
    } else if (kind === 'heartPlus') {
        // 生命：实心爱心，内部用深色十字形成参考图的“心形 + 医疗十字”。
        g.fillColor = hex(color, alpha);
        g.moveTo(0, -19 * s);
        g.bezierCurveTo(-7 * s, -12 * s, -19 * s, -4 * s, -18 * s, 8 * s);
        g.bezierCurveTo(-17 * s, 20 * s, -4 * s, 21 * s, 0, 12 * s);
        g.bezierCurveTo(4 * s, 21 * s, 17 * s, 20 * s, 18 * s, 8 * s);
        g.bezierCurveTo(19 * s, -4 * s, 7 * s, -12 * s, 0, -19 * s);
        g.close(); g.fill();
        g.strokeColor = hex('#15120E', 255);
        g.lineWidth = Math.max(3, 4.6 * s);
        p(0, 7, 0, -7); p(-7, 0, 7, 0); g.stroke();
    } else if (kind === 'hasteBlade') {
        // 攻速：参考图的斜刃、速度线与小闪电，保持纯色剪影。
        g.fillColor = hex(color, alpha);
        g.strokeColor = hex(color, alpha);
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
        g.fillColor = hex(color, alpha);
        g.strokeColor = hex(color, alpha);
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
        g.strokeColor = hex(color, alpha);
        g.fillColor = hex(color, alpha);
        g.circle(0, 0, 3.2 * s); g.fill();
        g.lineWidth = Math.max(2.2, 3 * s);
        g.circle(0, 0, 11 * s);
        p(0, -20, 0, -14); p(0, 14, 0, 20);
        p(-20, 0, -14, 0); p(14, 0, 20, 0); g.stroke();
    } else if (kind === 'critBurst') {
        // 爆伤：星形爆裂印记，避免继续使用与其他系统重复的骷髅。
        g.fillColor = hex(color, alpha);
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
        g.moveTo(-17 * s, -10 * s); g.lineTo(-19 * s, 11 * s); g.lineTo(-7 * s, 2 * s);
        g.lineTo(0, 17 * s); g.lineTo(7 * s, 2 * s); g.lineTo(19 * s, 11 * s); g.lineTo(17 * s, -10 * s); g.close();
        g.fill(); g.stroke(); p(-14, -15, 14, -15);
    } else if (kind === 'trophy') {
        g.roundRect(-11 * s, 3 * s, 22 * s, 17 * s, 3 * s); g.stroke();
        p(-11, 15, -18, 15); p(-18, 15, -17, 6); p(-17, 6, -11, 6);
        p(11, 15, 18, 15); p(18, 15, 17, 6); p(17, 6, 11, 6);
        p(0, 3, 0, -12); p(-10, -16, 10, -16); p(-6, -12, 6, -12);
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
        g.fillColor = hex(color, alpha); g.circle(-5 * s, 4 * s, 2.4 * s); g.fill(); g.circle(5 * s, 4 * s, 2.4 * s); g.fill();
    } else if (kind === 'coin') {
        g.circle(0, 0, 18 * s); g.fill(); g.stroke(); g.circle(0, 0, 13 * s); g.stroke();
        p(0, 9, 0, -9); p(-5, 4, 0, 8); p(5, -4, 0, -8);
    } else if (kind === 'bolt') {
        g.roundRect(-13 * s, -17 * s, 24 * s, 34 * s, 4 * s); g.stroke();
        g.rect(-6 * s, 18 * s, 10 * s, 5 * s); g.fill();
        g.moveTo(3 * s, 12 * s); g.lineTo(-7 * s, 0); g.lineTo(1 * s, 0);
        g.lineTo(-3 * s, -12 * s); g.lineTo(8 * s, 3 * s); g.lineTo(0, 3 * s); g.close(); g.fill();
    } else if (kind === 'gem') {
        g.moveTo(0, 20 * s); g.lineTo(17 * s, 5 * s); g.lineTo(0, -20 * s);
        g.lineTo(-17 * s, 5 * s); g.close(); g.fill(); g.stroke();
        p(-17, 5, 17, 5); p(0, 20, -7, 5); p(0, 20, 7, 5); p(-7, 5, 0, -20); p(7, 5, 0, -20);
    } else if (kind === 'paw') {
        // 实心爪印：小尺寸导航与空槽中仍能清楚辨认，避免狗头线条糊连。
        g.fillColor = hex(color, alpha);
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

export function mkDivider(parent: Node, x: number, y: number, w: number, color = '#8A6A2E'): Node {
    const n = mkNode(parent, 'OrnateDivider', x, y, w, 12);
    const g = n.addComponent(Graphics);
    g.lineWidth = 1;
    g.strokeColor = hex(color, 150);
    const half = w / 2;
    g.moveTo(-half, 0); g.lineTo(-15, 0); g.moveTo(15, 0); g.lineTo(half, 0); g.stroke();
    g.fillColor = hex(color, 220);
    g.moveTo(0, 5); g.lineTo(6, 0); g.lineTo(0, -5); g.lineTo(-6, 0); g.close(); g.fill();
    g.fillColor = hex(color, 190);
    g.circle(-20, 0, 1.6); g.circle(20, 0, 1.6); g.fill();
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
}

export function mkLabel(
    parent: Node, text: string, fontSize: number, color: string,
    x: number, y: number, w: number, h: number, opt: LabelOpt = {}
): Label {
    const n = mkNode(parent, 'Label', x, y, w, h);
    const lb = n.addComponent(Label);
    lb.string = text;
    lb.fontSize = fontSize;
    lb.lineHeight = opt.lineHeight || Math.round(fontSize * 1.32);
    lb.color = hex(color);
    lb.isBold = !!opt.bold;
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
    g.fillColor = hex(color, alpha);
    g.fill();
    if (strokeColor) {
        g.lineWidth = strokeWidth;
        g.strokeColor = hex(strokeColor, 255);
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
    const accent = hex(opt.accent || opt.theme?.accent || '#D8B56A');
    const mid = hex(opt.theme?.surface || '#09090C');
    const top = lerpColor(mid, accent, 0.075);
    const bottom = hex('#030304');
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

    const glowY = opt.glowY === undefined ? h / 2 - 180 : opt.glowY;
    g.fillColor = new Color(accent.r, accent.g, accent.b, 13);
    g.ellipse(0, glowY, w * 0.56, 230);
    g.fill();
    g.fillColor = new Color(accent.r, accent.g, accent.b, 7);
    g.ellipse(0, glowY - 40, w * 0.76, 170);
    g.fill();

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
    /** 顶部高光色（与 fill 叠加，形成轻微渐变） */
    topFill?: string;
    /** 底部暗部色 */
    bottomFill?: string;
    stroke?: string;
    strokeWidth?: number;
    radius?: number;
    /** 内发光颜色 */
    glow?: string;
    glowAlpha?: number;
    shadow?: boolean;
    /** 左侧竖条强调色 */
    accent?: string;
}

// 分层卡片：外阴影 + 底色 + 上部高光 + 内发光描边 + 左侧强调条
export function mkCard(parent: Node, x: number, y: number, w: number, h: number, opt: CardOpt = {}): Node {
    const n = mkNode(parent, 'Card', x, y, w, h);
    const g = n.addComponent(Graphics);
    const r = Math.max(0, opt.radius === undefined ? 10 : opt.radius);
    const cut = opt.radius !== undefined ? r : Math.min(12, Math.max(5, r));
    const fill = opt.fill || '#141216';
    if (opt.shadow !== false) {
        g.fillColor = new Color(0, 0, 0, 92);
        panelPath(g, w - 4, h, cut, 2, -5);
        g.fill();
    }
    g.fillColor = hex(fill);
    panelPath(g, w, h, cut);
    g.fill();
    if (opt.topFill) {
        const fh = Math.max(6, h * 0.46);
        g.fillColor = hex(opt.topFill, 105);
        g.rect(-w / 2 + cut, h / 2 - fh, w - cut * 2, fh - 2);
        g.fill();
    }
    if (opt.bottomFill) {
        g.fillColor = hex(opt.bottomFill, 155);
        g.rect(-w / 2 + cut, -h / 2 + 1, w - cut * 2, Math.max(6, h * 0.3));
        g.fill();
    }
    // 顶部金属高光与底部暗边，形成锻造面板的厚度。
    g.fillColor = new Color(255, 231, 177, 35);
    g.rect(-w / 2 + cut, h / 2 - 1.5, Math.max(0, w - cut * 2), 1);
    g.fill();
    g.fillColor = new Color(0, 0, 0, 115);
    g.rect(-w / 2 + cut, -h / 2 + 1, Math.max(0, w - cut * 2), 2);
    g.fill();
    if (opt.glow) {
        const ga = opt.glowAlpha === undefined ? 110 : opt.glowAlpha;
        g.lineWidth = 1.5;
        g.strokeColor = hex(opt.glow, ga);
        panelPath(g, w - 5, h - 5, Math.max(0, cut - 2));
        g.stroke();
        g.lineWidth = 1;
        g.strokeColor = hex(opt.glow, Math.round(ga * 0.42));
        panelPath(g, w - 11, h - 11, Math.max(0, cut - 4));
        g.stroke();
    }
    if (opt.stroke) {
        g.lineWidth = opt.strokeWidth === undefined ? 1.35 : opt.strokeWidth;
        g.strokeColor = hex(opt.stroke);
        panelPath(g, w, h, cut);
        g.stroke();
        g.lineWidth = 1;
        g.strokeColor = hex('#D8B46A', Math.round((opt.stroke === '#3A3025' ? 36 : 58)));
        panelPath(g, w - 4, h - 4, Math.max(0, cut - 1));
        g.stroke();
        metalCorners(g, w, h, opt.stroke, opt.stroke === '#3A3025' ? 85 : 155);
    }
    if (opt.accent) {
        g.fillColor = hex(opt.accent, 230);
        g.roundRect(-w / 2 + 5, -h / 2 + 11, 4, Math.max(4, h - 22), 2);
        g.fill();
        g.fillColor = hex(opt.accent, 34);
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
    g.fillColor = hex(opt.track || '#3A3020');
    g.roundRect(-w / 2, -h / 2, w, h, r);
    g.fill();
    g.lineWidth = 1;
    g.strokeColor = hex('#8A6A2E', 190);
    g.roundRect(-w / 2, -h / 2, w, h, r);
    g.stroke();
    if (k > 0) {
        const fw = Math.max(h, k * w);
        const from = hex(opt.from || '#8B0000');
        const to = hex(opt.to || '#FFC857');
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
    bg: '#07080B',
    card: '#100E11',
    cardRaised: '#19151A',
    text: '#F1E9DE',
    muted: '#B8AEA2',
    dim: '#8F877E',
    gold: '#E2C17A',
    goldDeep: '#71572F',
    red: '#6F1116',
    redBright: '#A92824',
    success: '#9BD46B',
    danger: '#E06A5A',
    relic: '#C9A6FF',
};

export interface UITheme {
    accent: string;
    deep: string;
    surface: string;
    sigil: SigilKind;
    pattern: 'grid' | 'hatch' | 'runes';
}

// 同一套暗色骨架，不同系统只替换副色、纹章与底纹，避免所有页面都像同一张面板。
export const UI_THEMES: Record<string, UITheme> = {
    default: { accent: UI.gold, deep: UI.goldDeep, surface: '#0D0C0E', sigil: 'sword', pattern: 'grid' },
    mode: { accent: '#E2B477', deep: '#704735', surface: '#140D0D', sigil: 'sword', pattern: 'hatch' },
    stage: { accent: '#A8C2D9', deep: '#455C70', surface: '#0B1117', sigil: 'crown', pattern: 'grid' },
    talent: { accent: '#E0B96A', deep: '#6A512D', surface: '#12100D', sigil: 'shield', pattern: 'grid' },
    codex: { accent: '#B3A1EA', deep: '#51436F', surface: '#100D16', sigil: 'book', pattern: 'runes' },
    boss: { accent: '#E17468', deep: '#6B302E', surface: '#160C0D', sigil: 'skull', pattern: 'hatch' },
    achievements: { accent: '#E8C36A', deep: '#6B542C', surface: '#12100C', sigil: 'trophy', pattern: 'hatch' },
    shop: { accent: '#7ACBBB', deep: '#356358', surface: '#0C1412', sigil: 'coin', pattern: 'runes' },
    leaderboard: { accent: '#E8C873', deep: '#75603A', surface: '#12110E', sigil: 'trophy', pattern: 'hatch' },
    skins: { accent: '#C8A8E8', deep: '#604876', surface: '#130E18', sigil: 'crown', pattern: 'runes' },
    settings: { accent: '#B1BAC5', deep: '#4B535E', surface: '#0E1013', sigil: 'shield', pattern: 'grid' },
    privacy: { accent: '#83BCAE', deep: '#3A5D53', surface: '#0C1210', sigil: 'lock', pattern: 'grid' },
    history: { accent: '#A4B8CC', deep: '#465B70', surface: '#0D1116', sigil: 'book', pattern: 'grid' },
};

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'disabled';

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

function buttonPalette(variant: ButtonVariant): { fill: string; stroke: string; text: string; alpha: number } {
    switch (variant) {
        case 'primary': return { fill: UI.red, stroke: UI.gold, text: UI.gold, alpha: 255 };
        case 'secondary': return { fill: UI.cardRaised, stroke: UI.goldDeep, text: UI.gold, alpha: 255 };
        case 'danger': return { fill: '#3A1714', stroke: UI.danger, text: '#F0B0A4', alpha: 255 };
        case 'disabled': return { fill: '#1C1B1E', stroke: '#514A42', text: '#9B9285', alpha: 245 };
        default: return { fill: '#15120F', stroke: '#6B573D', text: UI.muted, alpha: 240 };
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
    const cut = Math.min(10, h * 0.18);
    g.fillColor = new Color(0, 0, 0, 90);
    panelPath(g, w - 3, h, cut, 1, -3); g.fill();
    g.fillColor = hex(p.fill, p.alpha);
    panelPath(g, w, h, cut); g.fill();
    // 上半部金属/皮革高光，保持主按钮的立体感。
    g.fillColor = hex(variant === 'primary' ? '#D66A35' : '#D8B46A', variant === 'primary' ? 30 : 14);
    g.rect(-w / 2 + cut, 1, w - cut * 2, h / 2 - 2); g.fill();
    g.lineWidth = opt.strokeWidth ?? (variant === 'primary' ? 1.9 : 1.3);
    g.strokeColor = hex(p.stroke, variant === 'ghost' ? 135 : 220);
    panelPath(g, w, h, cut); g.stroke();
    g.lineWidth = 1;
    g.strokeColor = hex('#F5D994', variant === 'disabled' ? 24 : 54);
    panelPath(g, w - 4, h - 4, Math.max(2, cut - 2)); g.stroke();
    if (h >= 58 && w >= 120) metalCorners(g, w, h, p.stroke, variant === 'primary' ? 190 : 105);
    if (variant === 'primary') {
        g.fillColor = new Color(255, 220, 150, 24);
        g.rect(-w / 2 + cut, h / 2 - 3, w - cut * 2, 1.5); g.fill();
        // 主操作两侧的小菱形，引导视线但不占用文字空间。
        g.fillColor = hex(UI.gold, 190);
        for (const sx of [-1, 1]) {
            const dx = sx * (w / 2 - 22);
            g.moveTo(dx, 4); g.lineTo(dx + 4, 0); g.lineTo(dx, -4); g.lineTo(dx - 4, 0); g.close();
        }
        g.fill();
    }
    const fs = opt.fontSize ?? (h >= 80 ? 28 : 22);
    if (opt.icon) mkSigil(n, opt.icon, -w / 2 + 27, opt.subtitle ? 12 : 0,
        Math.min(30, h * 0.42), p.text, enabled ? 210 : 120);
    const textInset = opt.icon ? 48 : 28;
    mkLabel(n, text, fs, p.text, opt.icon ? 12 : 0, opt.subtitle ? 13 : 0,
        w - textInset, opt.subtitle ? 34 : h - 12,
        { bold: true, wrap: false });
    if (opt.subtitle) {
        mkLabel(n, opt.subtitle, 17, enabled ? UI.muted : '#8E8578', 0, -20, w - 28, 25,
            { wrap: false });
    }
    if (enabled) {
        if (opt.bind) opt.bind(n, onClick);
        else tap(n, onClick);
    }
    return n;
}

export function mkPageHeader(parent: Node, title: string, top: number, onBack?: (() => void) | null,
    subtitle = '', opt: { ornaments?: boolean; divider?: boolean; theme?: UITheme } = {}): Node {
    const W = parent.getComponent(UITransform)?.width || 720;
    const theme = opt.theme || UI_THEMES.default;
    if (onBack) {
        const back = mkNode(parent, 'TopBack', -W / 2 + 62, top - 58, 92, 72);
        const g = back.addComponent(Graphics);
        g.fillColor = hex(theme.surface, 248);
        panelPath(g, 84, 60, 9); g.fill();
        g.lineWidth = 1.6; g.strokeColor = hex(theme.deep, 220);
        panelPath(g, 84, 60, 9); g.stroke();
        metalCorners(g, 84, 60, theme.deep, 130);
        g.strokeColor = hex(theme.accent, 255); g.lineWidth = 3;
        g.moveTo(8, 13); g.lineTo(-6, 0); g.lineTo(8, -13); g.stroke();
        tap(back, () => onBack());
    }
    const titleX = onBack ? 18 : 0;
    mkLabel(parent, title, 40, theme.accent, titleX, top - 58, W - (onBack ? 190 : 80), 54,
        { bold: true, wrap: false });
    if (opt.ornaments !== false) {
        const titleHalf = Math.min(210, title.length * 22 + 26);
        mkSigil(parent, theme.sigil, titleX - titleHalf - 20, top - 58, 24, theme.deep, 210);
        const right = mkSigil(parent, theme.sigil, titleX + titleHalf + 20, top - 58, 24, theme.deep, 210);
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
    g.fillColor = hex(opt.fill || '#211A14', 245);
    panelPath(g, w, h, Math.min(7, h * 0.22)); g.fill();
    g.lineWidth = 1;
    g.strokeColor = hex(color, 145);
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
    g.fillColor = hex(selected ? theme.surface : '#0C0C0F', selected ? 255 : 242);
    panelPath(g, w, h, cut); g.fill();
    g.lineWidth = selected ? 1.7 : 1.1;
    g.strokeColor = hex(selected ? theme.accent : '#3B3838', selected ? 230 : 180);
    panelPath(g, w, h, cut); g.stroke();
    if (selected) {
        g.fillColor = hex(theme.accent, 235);
        g.moveTo(0, -h / 2 + 2); g.lineTo(8, -h / 2 + 7); g.lineTo(0, -h / 2 + 12); g.lineTo(-8, -h / 2 + 7); g.close(); g.fill();
        g.fillColor = hex(theme.accent, 22);
        g.rect(-w / 2 + cut, 1, w - cut * 2, h / 2 - 2); g.fill();
    }
    mkLabel(n, text, opt.fontSize ?? 21, selected ? theme.accent : UI.muted, 0, 1, w - 16, h - 10,
        { bold: selected, wrap: false });
    if (opt.bind) opt.bind(n, onClick); else tap(n, onClick);
    return n;
}

export function mkResourceBadge(parent: Node, text: string, x: number, y: number, w: number,
    opt: { icon?: SigilKind; iconFrame?: SpriteFrame | null; iconSize?: number; iconW?: number; iconH?: number;
        textX?: number; textWidth?: number; color?: string; fill?: string; fontSize?: number } = {}): Node {
    const color = opt.color || UI.gold;
    const h = 40;
    const n = mkNode(parent, 'ResourceBadge', x, y, w, h);
    const g = n.addComponent(Graphics);
    g.fillColor = hex(opt.fill || '#111013', 248); panelPath(g, w, h, 10); g.fill();
    g.lineWidth = 1.2; g.strokeColor = hex(color, 145); panelPath(g, w, h, 10); g.stroke();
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
    g.fillColor = hex('#3A2E20', 210);
    g.moveTo(0, 25); g.lineTo(23, 0); g.lineTo(0, -25); g.lineTo(-23, 0); g.close(); g.fill();
    mkLabel(n, title, 28, UI.gold, 0, 8, 480, 42, { bold: true });
    mkLabel(n, desc, 20, UI.muted, 0, -43, 470, 64);
    if (actionText && onAction) mkButton(n, actionText, 0, -105, onAction,
        { variant: 'secondary', width: actionWidth, height: 68, fontSize: 22 });
    return n;
}

// 轻量入场：仅透明度与轻微位移，不做长时间或刺眼动画
export function animateScreenIn(n: Node): void {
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
