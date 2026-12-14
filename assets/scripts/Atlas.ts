import { Rect, Size, SpriteFrame, Texture2D, Vec2 } from 'cc';

// 暗黑怪物总图：5 列 × 2 行，每格 512×768。以下为左上角坐标的非透明裁切框，
// 顺序与上传包 manifest 一致（行优先，从 0 开始）。裁掉空白后仍保留完整脚底。
const DARK_MONSTER_CROPS: ReadonlyArray<readonly [number, number, number, number]> = [
    [70, 111, 379, 641],
    [145, 103, 241, 633],
    [9, 195, 495, 480],
    [0, 170, 512, 502],
    [0, 48, 512, 720],
    [0, 127, 498, 575],
    [58, 86, 423, 682],
    [0, 5, 512, 763],
    [0, 17, 512, 751],
    [0, 0, 507, 768],
];

export function sliceDarkMonsters(sf: SpriteFrame | null): SpriteFrame[] {
    if (!sf || !sf.texture) return [];
    const tex = sf.texture as Texture2D;
    const tw = tex.width;
    const th = tex.height;
    if (!tw || !th) return [];
    const cellW = tw / 5;
    const cellH = th / 2;
    const sx = cellW / 512;
    const sy = cellH / 768;
    return DARK_MONSTER_CROPS.map(([x, y, w, h], index) => {
        const col = index % 5;
        const row = Math.floor(index / 5);
        const rectW = w * sx;
        const rectH = h * sy;
        const cellBottom = th - (row + 1) * cellH;
        const f = new SpriteFrame();
        f.texture = tex;
        f.rect = new Rect(
            col * cellW + x * sx,
            cellBottom + cellH - (y + h) * sy,
            rectW,
            rectH,
        );
        f.originalSize = new Size(rectW, rectH);
        f.offset = new Vec2(0, 0);
        f.packable = false;
        return f;
    });
}

// 把一张按网格排列的图集切成 SpriteFrame 列表（行优先）。
// 原版图集：5 列 × 30 帧/类，5 列 × 4 行。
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
