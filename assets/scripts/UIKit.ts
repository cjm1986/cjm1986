import {
    Color, EventTouch, Graphics, Label, Layers, Node, Rect, Size, Sprite, SpriteFrame,
    UIOpacity, UITransform, Vec2, Vec3
} from 'cc';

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

export function tap(n: Node, cb: () => void, scaleFx = true): void {
    n.on(Node.EventType.TOUCH_START, (e: EventTouch) => {
        e.propagationStopped = true;
        if (scaleFx) n.setScale(0.96, 0.96, 1);
    }, n);
    n.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
        e.propagationStopped = true;
        if (scaleFx) n.setScale(1, 1, 1);
        cb();
    }, n);
    n.on(Node.EventType.TOUCH_CANCEL, () => {
        if (scaleFx) n.setScale(1, 1, 1);
    }, n);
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
