// 微信小游戏分享：环境判断 + 统一入口。
// 主菜单与结算页共用；非微信环境静默跳过，不抛错、不影响本地预览。

export interface SharePayload {
    /** 标题；留空时回落到默认文案 */
    title?: string;
    /** 分享图：建议使用 5:4 的本地资源路径或网络图；留空则由微信截图 */
    imageUrl?: string;
    query?: string;
}

const DEFAULT_TITLE = '碎链者 · 斩断锁链，向荒原深处进军';
const DEFAULT_QUERY = 'from=share';

function wx(): any {
    return (globalThis as any).wx || null;
}

export function canShare(): boolean {
    const w = wx();
    return !!(w && typeof w.shareAppMessage === 'function');
}

export function canShareTimeline(): boolean {
    const w = wx();
    return !!(w && typeof w.onShareTimeline === 'function');
}

/** 主动发起转发（通常放在按钮点击回调里）。 */
export function shareAppMessage(payload: Partial<SharePayload> = {}): boolean {
    const w = wx();
    if (!w || typeof w.shareAppMessage !== 'function') return false;
    try {
        w.shareAppMessage({
            title: payload.title || DEFAULT_TITLE,
            imageUrl: payload.imageUrl || '',
            query: payload.query || DEFAULT_QUERY,
        });
        return true;
    } catch (e) {
        console.warn('[share] shareAppMessage failed', e);
        return false;
    }
}

/**
 * 注册"分享到朋友圈"能力：必须在小游戏启动时调用一次。
 * 回调返回的标题/图片会在用户从朋友圈进入时生效。
 * 重复调用会先移除旧监听，避免多重注册。
 */
let timelineHandler: ((res: any) => SharePayload) | null = null;
export function enableShareTimeline(getPayload: () => SharePayload = () => ({})): boolean {
    const w = wx();
    if (!w || typeof w.onShareTimeline !== 'function') return false;
    if (timelineHandler) {
        try { w.offShareTimeline?.(timelineHandler); } catch (e) { /* 旧版本无 off 接口 */ }
    }
    timelineHandler = () => {
        try {
            const p = getPayload() || {};
            return {
                title: p.title || DEFAULT_TITLE,
                imageUrl: p.imageUrl || '',
                query: p.query || DEFAULT_QUERY,
            };
        } catch (e) {
            console.warn('[share] onShareTimeline payload failed', e);
            return { title: DEFAULT_TITLE, query: DEFAULT_QUERY };
        }
    };
    try {
        w.onShareTimeline(timelineHandler);
        return true;
    } catch (e) {
        console.warn('[share] onShareTimeline failed', e);
        timelineHandler = null;
        return false;
    }
}

/** 根据关卡/战果生成一条分享文案，供结算页与朋友圈共用。 */
export function resultShareText(won: boolean, stageId: number, wave: number, kills: number): string {
    if (won) return `碎链者 · 第 ${stageId} 关通关！到达 ${wave} 波，击杀 ${kills}，来挑战我`;
    return `碎链者 · 第 ${stageId} 关打到第 ${wave} 波，击杀 ${kills}，你能超过我吗？`;
}
