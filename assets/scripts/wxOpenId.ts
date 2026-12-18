// 微信 openid 玩家标识：通过云函数 getOpenId 获取，避免客户端直传随机 ID 导致换设备丢记录/可伪造。
// 设计原则：
// 1. 云函数未部署、非微信环境、网络失败时，静默回退，不影响游戏与榜单浏览；
// 2. openid 只在本地缓存，不上报到任何非云数据库；
// 3. 拉取是异步的，调用方在拿到 openid 前应继续使用旧的本地 ID，不影响首局结算。

const CACHE_KEY = 'chain_breaker_openid_v1';

function wx(): any {
    return (globalThis as any).wx || null;
}

/** 返回已缓存的 openid；没有则返回空串。 */
export function cachedOpenId(): string {
    try {
        return String((globalThis as any).localStorage?.getItem?.(CACHE_KEY) || '');
    } catch {
        return '';
    }
}

/** 是否具备调用云函数获取 openid 的条件。 */
export function canFetchOpenId(): boolean {
    const w = wx();
    if (!w) return false;
    if (typeof w.cloud?.callFunction !== 'function') return false;
    return true;
}

/**
 * 调用云函数 getOpenId 拉取并缓存 openid。
 * 云函数约定：返回 { result: { openid: string } } 或 { result: { openId: string } }。
 * 云函数未部署或调用失败时返回 false，调用方无需处理异常。
 */
export async function fetchAndCacheOpenId(): Promise<boolean> {
    const w = wx();
    if (!w || typeof w.cloud?.callFunction !== 'function') return false;
    // 已缓存则不再请求
    if (cachedOpenId()) return true;
    try {
        // 与榜单/内容安全共用同一个 cloud.init 标记，避免重复初始化
        if (!w.__suilianzheCloudInited && typeof w.cloud.init === 'function') {
            w.cloud.init({ env: 'cloud1-d2gi09dvhdecfea95', traceUser: false });
            w.__suilianzheCloudInited = true;
        }
        const res = await w.cloud.callFunction({ name: 'getOpenId' });
        const r = res && res.result;
        const id = r && (r.openid || r.openId);
        if (typeof id !== 'string' || !id) return false;
        try {
            (globalThis as any).localStorage?.setItem?.(CACHE_KEY, id);
        } catch { /* 存储不可用时仍可用本次会话的值 */ }
        return true;
    } catch (e) {
        console.warn('[openid] fetch failed, fallback to local id', e);
        return false;
    }
}
