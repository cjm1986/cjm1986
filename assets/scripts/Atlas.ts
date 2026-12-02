import { Rect, Size, SpriteFrame, Texture2D, Vec2 } from 'cc';

// 把一张按网格排列的图集切成 SpriteFrame 列表（行优先）。
// 原版图集：巨魔 5 列 × 30 帧/类，兽人 5 列 × 4 行。
export function sliceAtlas(sf: SpriteFrame | null, cols: number, rows: number): SpriteFrame[] {
    const frames: SpriteFrame[] = [];
    if (!sf || !sf.texture) return frames;
    const tex = sf.texture as Texture2D;
    const tw = tex.width;
    const th = tex.height;
    if (!tw || !th) return frames;
    const cw = tw / cols;
    const ch = th / rows;
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            const f = new SpriteFrame();
            f.texture = tex;
            f.rect = new Rect(c * cw, th - (r + 1) * ch, cw, ch);
            f.originalSize = new Size(cw, ch);
            f.offset = new Vec2(0, 0);
            f.packable = false;
            frames.push(f);
        }
    }
    return frames;
}
