import { Label, Node } from 'cc';
import { BlockInputEvents, EventTouch, Graphics, Mask, UITransform } from 'cc';
import { BACK_BUTTON_PALETTE, coverSprite, drawBackdrop, mkBottomReturnButton, mkButton, mkLabel, mkNode, mkRect, setOpacity, uiHex, UITheme } from '../UIKit';

/**
 * 页面框架：二级页开屏/返回、返回按钮、滚动列表、进度条、左对齐标签、点击穿透过滤。
 *
 * 从 GameRoot.ts 迁出。界面状态仍挂在 GameRoot 上，这里只通过 host 读写。
 */
export interface PageKitHost {
    sf: any;
    destroyWxProfileButton: any;
    stopShopCountdown: any;
    stopGachaCountdown: any;
    stopMenuIdleTick: any;
    overlay: any;
    W: any;
    H: any;
    root: any;
    overlayBack: any;
    menuRoot: any;
    showMenu: any;
}

export class PageKit {
    constructor(private host: PageKitHost) {}

    leftLabel(parent: Node, text: string, size: number, color: string, leftX: number,
        y: number, w: number, h: number, bold = false): Label {
        return mkLabel(parent, text, size, color, leftX + w / 2, y, w, h, { align: 'left', bold });
    }


    // 每个主界面使用独立氛围图；二级页面复用所属主界面。缺图时返回 false，由原暗色背板兜底。
    applyScreenBackground(ov: Node, name: string, W: number, H: number): boolean {
        const backgrounds: Record<string, string> = {
            Mail: 'mail_courier',
            ResourceDetails: 'main_blood',
            AccountLevel: 'growth_moonlight',
            DailySign: 'rewards_chamber',
            IdleRewards: 'rewards_chamber',
            Dungeon: 'dungeon_abyss',
            DungeonDetail: 'dungeon_abyss',
            Sortie: 'sortie_warcamp',
            Settings: 'settings_study',
            PrivacySettings: 'settings_study',
            Shop: 'gacha_vault',
            Gacha: 'gacha_vault',
            Achievements: 'growth_moonlight',
            Leaderboard: 'ranking_hall',
            MatrixGrowth: 'weapon_shrine',
            SaveHistory: 'settings_study',
        };
        const art = name === 'Pets' ? 'pets_sanctuary'
            : name === 'Skills' ? 'skills_sanctum' : backgrounds[name];
        const frame = art ? this.host.sf(`bg/${art}`) : null;
        if (!frame) return false;
        const bg = coverSprite(ov, frame, W, H);
        setOpacity(bg.node, 234);
        mkRect(ov, '#080708', 0, 0, W, H, 98);
        return true;
    }

    openScreen(name: string, onBack?: (() => void) | null,
        opt?: { accent?: string; hatch?: boolean; solid?: string; theme?: UITheme; transparent?: boolean }): Node {
        this.host.destroyWxProfileButton();
        this.host.stopShopCountdown();
        this.host.stopGachaCountdown();
        this.host.stopMenuIdleTick();
        if (this.host.overlay && this.host.overlay.isValid) this.host.overlay.destroy();
        const W = this.host.W, H = this.host.H;
        const ov = mkNode(this.host.root!, name, 0, 0, W, H);
        ov.addComponent(BlockInputEvents);
        this.host.overlay = ov;
        this.host.overlayBack = onBack || null;
        // 覆盖层保持原有整屏背景；仅显式传入 transparent 的界面（如排行榜）使用纯透明背景。
        if (opt?.transparent) {
            // 纯透明背景：不绘制任何底板。
        } else if (!this.applyScreenBackground(ov, name, W, H)) {
            if (opt?.solid) mkRect(ov, opt.solid, 0, 0, W, H, 255);
            else drawBackdrop(ov, W, H, { accent: opt?.accent, hatch: opt?.hatch === true, theme: opt?.theme });
        }
        return ov;
    }

    // 覆盖层统一返回：只由明确的返回按钮调用；没有主界面（如结算→牢笼）时重建主界面
    goBack(): void {
        const cb = this.host.overlayBack;
        this.host.overlayBack = null;
        if (this.host.overlay && this.host.overlay.isValid) this.host.overlay.destroy();
        this.host.overlay = null;
        if (cb) cb();
        else if (!this.host.menuRoot || !this.host.menuRoot.isValid) this.host.showMenu();
    }

    // 所有局外返回入口统一放在底部黑色区域；保留各页面原有返回去向。
    // 关键：底条必须挂全屏 overlay。早期实现按调用方传入的 parent 取宽高，
    // 于是把面板/根节点传进来的页面（设置、通关奖励、结算等）底条落在面板底部，
    // 看上去按钮跑到屏幕中间。这里统一改挂 overlay，位置永远贴屏幕底。
    mkReturnButton(parent: Node, onBack: () => void, _x: number, _y?: number,
        opt: { width?: number; height?: number; fontSize?: number; text?: string; flat?: boolean } | number = {},
        _legacyHeight?: number): Node {
        const positioned = _y !== undefined && typeof opt !== 'number';
        const o = positioned ? opt as { width?: number; height?: number; fontSize?: number; text?: string; flat?: boolean } : {};
        const width = positioned ? (o.width ?? 220) : (_y ?? 220);
        const height = positioned
            ? (o.height ?? 42)
            : (typeof opt === 'number' ? opt : (_legacyHeight ?? 42));
        const text = positioned ? (o.text || '返回主界面') : '返回主界面';
        // 未给坐标的旧调用：保留屏幕最底部统一黑条。
        if (!positioned) {
            const screen = this.host.overlay && this.host.overlay.isValid ? this.host.overlay : parent;
            // 已存在底条时先移除，避免叠屏切换后残留两条
            const stale = (screen as Node).getChildByName('BottomReturn');
            if (stale && stale.isValid) stale.destroy();
            return mkBottomReturnButton(screen, onBack, text, width, height, 18, false);
        }
        // 给了坐标：按钮直接挂到指定父节点上，位置由调用方决定（面板内底部 / 左上角等），
        // 不再额外铺全屏底条、不再把按钮强制钉到屏幕最底部。
        const stale = parent.getChildByName('BottomReturn');
        if (stale && stale.isValid) stale.destroy();
        const button = mkButton(parent, text, _x ?? 0, _y ?? 0, onBack, {
            variant: 'secondary', width, height, fontSize: o.fontSize ?? 18,
            palette: BACK_BUTTON_PALETTE, strokeWidth: 1.8,
        });
        button.name = 'ReturnButton';
        return button;
    }

    // 裁剪视口内可上下拖动的列表
    scrollList(parent: Node, x: number, y: number, w: number, h: number, contentH: number,
        initialOffset = 0): { view: Node; content: Node; getOffset: () => number } {
        const view = mkNode(parent, 'Scroll', x, y, w, h);
        // 列表内的触摸由滚动与条目处理，不冒泡到页面背景。
        view.addComponent(BlockInputEvents);
        const mask = view.addComponent(Mask);
        mask.type = Mask.Type.GRAPHICS_RECT;
        const content = mkNode(view, 'Content', 0, (h - contentH) / 2, w, contentH);
        const maxScroll = Math.max(0, contentH - h);
        let startY = 0, startOffset = 0;
        let offset = Math.max(0, Math.min(maxScroll, Math.floor(initialOffset) || 0));
        content.setPosition(0, (h - contentH) / 2 + offset, 0);
        view.on(Node.EventType.TOUCH_START, (e: EventTouch) => {
            startY = e.getUILocation().y;
            startOffset = offset;
        }, this);
        view.on(Node.EventType.TOUCH_MOVE, (e: EventTouch) => {
            offset = Math.max(0, Math.min(maxScroll, startOffset + e.getUILocation().y - startY));
            content.setPosition(0, (h - contentH) / 2 + offset, 0);
        }, this);
        return { view, content, getOffset: () => offset };
    }

    // 进度条填充：随等级就地重绘，宽度至少 1px 便于复用节点
    paintProgress(fill: Node, barW: number, y: number, ratio: number, color: string): void {
        const w = Math.max(1, Math.min(1, Math.max(0, ratio)) * barW);
        fill.setPosition(-barW / 2 + w / 2, y, 0);
        fill.getComponent(UITransform)!.setContentSize(w, 8);
        const g = fill.getComponent(Graphics)!;
        g.clear();
        g.fillColor = uiHex(color);
        g.rect(-w / 2, -4, w, 8);
        g.fill();
    }

    // 视口外的按钮不响应点击（Mask 只裁剪显示，不裁剪触摸）
    tapInView(view: Node, btn: Node, cb: () => void): void {
        const ut = view.getComponent(UITransform)!;
        let sx = 0, sy = 0, moved = false;
        // 不拦截 TOUCH_START，卡片上拖动也能正常滚动列表
        btn.on(Node.EventType.TOUCH_START, (e: EventTouch) => {
            const p = e.getUILocation();
            sx = p.x; sy = p.y; moved = false;
        }, this);
        btn.on(Node.EventType.TOUCH_MOVE, (e: EventTouch) => {
            const p = e.getUILocation();
            if (Math.abs(p.x - sx) > 12 || Math.abs(p.y - sy) > 12) moved = true;
        }, this);
        btn.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
            e.propagationStopped = true;
            if (moved) return;
            if (!ut.getBoundingBoxToWorld().contains(e.getUILocation())) return;
            cb();
        }, this);
    }
}
