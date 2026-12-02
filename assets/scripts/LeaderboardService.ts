import { save } from './SaveData';

// ===== 全网榜接口层 =====
// 通道探测顺序：
//   1. 微信云开发（wx.cloud）→ 全服榜，需在微信开发者工具/云开发控制台开通并填云环境 ID
//   2. 本机战绩（localStorage）→ 兜底，任何环境都能用
// 页面只依赖 fetchLeaderboard/submitRun，不感知具体通道。

export type LBPeriod = 'day' | 'month' | 'all';

export interface LBEntry {
    rank: number;
    name: string;
    kills: number;
    time: number;
    me?: boolean;
}

export interface LBData {
    entries: LBEntry[];
    myRank: number;
    myKills: number;
    /** true 表示来自全服通道，false 表示本机兜底 */
    online: boolean;
    note: string;
}

export interface LBRun {
    kills: number;
    timeSec: number;
    combo: number;
}

interface LBAdapter {
    readonly id: string;
    available(): boolean;
    fetch(period: LBPeriod): Promise<LBData | null>;
    submit(run: LBRun): void;
}

export type LBRankGapState = 'top' | 'ranked' | 'unranked';

/** 结算页即时反馈：按击杀数计算与上一名/上榜线的差距 */
export interface LBRankGap {
    state: LBRankGapState;
    /** 本机榜内名次（并列时取最好名次） */
    rank: number;
    myKills: number;
    /** 上一名昵称；未上榜时为第 10 名昵称 */
    aheadName: string;
    /** 上一名击杀数；未上榜时为第 10 名击杀数 */
    aheadKills: number;
    /** 与上一名的击杀差 */
    gap: number;
    /** 未上榜时，进入前 10 还需的击杀数 */
    needKills: number;
    /** 榜首时，对第 2 名的领先击杀数 */
    leadKills: number;
    /** 参与计算的本机战绩条数 */
    total: number;
    note: string;
}

const LB_RANK_LIMIT = 10;
// TapTap 排行榜只提供 submitScores/openLeaderboard，没有邻位查询接口，因此差距用本机 topRuns 计算
const LB_GAP_NOTE = 'TapTap 排行榜未向客户端开放邻位数据；以上按本机总榜战绩即时计算，非全服实时名次。';

// 微信云开发配置：开通后把云环境 ID 填到这里（形如 cloud1-xxxx）
const WX_CLOUD_ENV = '';
const WX_LB_COLLECTION = 'leaderboard_runs';

const root = (): any => (typeof globalThis !== 'undefined' ? globalThis as any : {});

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('timeout')), ms);
        p.then(v => { clearTimeout(timer); resolve(v); }, e => { clearTimeout(timer); reject(e); });
    });
}

function periodStart(period: LBPeriod): number {
    const now = new Date();
    if (period === 'day') return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    if (period === 'month') return new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    return 0;
}

function onlineNote(period: LBPeriod): string {
    if (period === 'day') return '全服数据 · 每日 00:00 重置';
    if (period === 'month') return '全服数据 · 每月 1 日 00:00 重置';
    return '全服累计 · 不重置';
}

function localData(period: LBPeriod): LBData {
    const start = periodStart(period);
    const rows = (save.topRuns || [])
        .filter(r => (r.at || 0) >= start)
        .sort((a, b) => (b.kills || 0) - (a.kills || 0))
        .slice(0, 10)
        .map((r, i): LBEntry => ({
            rank: i + 1,
            name: (r.name || save.nickname || '无名战士').slice(0, 8),
            kills: Math.max(0, Math.floor(r.kills || 0)),
            time: Math.max(0, Math.floor(r.time || 0)),
        }));
    return {
        entries: rows,
        myRank: 0,
        myKills: Math.max(0, Math.floor(save.bestKills || 0)),
        online: false,
        note: '',
    };
}

/** 结算页即时反馈：按本机榜（击杀数）计算当前成绩与上一名/上榜线的差距 */
export function rankGapForRun(kills: number, period: LBPeriod = 'all'): LBRankGap {
    const myKills = Math.max(0, Math.floor(Number(kills) || 0));
    const start = periodStart(period);
    const rows = (save.topRuns || [])
        .filter(r => (r.at || 0) >= start)
        .map(r => ({
            kills: Math.max(0, Math.floor(Number(r.kills) || 0)),
            at: Number(r.at) || 0,
            name: (r.name || save.nickname || '无名战士').slice(0, 8),
        }))
        .sort((a, b) => b.kills - a.kills || b.at - a.at);
    const total = rows.length;
    const base = { myKills, total, note: LB_GAP_NOTE };
    if (!total) {
        return { ...base, state: 'top', rank: 1, aheadName: '', aheadKills: 0, gap: 0, needKills: 0, leadKills: 0 };
    }

    let rank = 1;
    for (const row of rows) if (row.kills > myKills) rank++;

    if (rank === 1) {
        const second = total > 1 ? rows[1] : null;
        return {
            ...base, state: 'top', rank: 1,
            aheadName: second ? second.name : '',
            aheadKills: second ? second.kills : 0,
            gap: 0, needKills: 0,
            leadKills: second ? Math.max(0, myKills - second.kills) : 0,
        };
    }
    if (rank > LB_RANK_LIMIT) {
        const tenth = rows[LB_RANK_LIMIT - 1];
        return {
            ...base, state: 'unranked', rank,
            aheadName: tenth ? tenth.name : '',
            aheadKills: tenth ? tenth.kills : 0,
            gap: tenth ? Math.max(0, tenth.kills - myKills) : 0,
            needKills: tenth ? Math.max(1, tenth.kills - myKills + 1) : 1,
            leadKills: 0,
        };
    }
    const ahead = rows[rank - 2];
    return {
        ...base, state: 'ranked', rank,
        aheadName: ahead ? ahead.name : '',
        aheadKills: ahead ? ahead.kills : 0,
        gap: ahead ? Math.max(0, ahead.kills - myKills) : 0,
        needKills: ahead ? Math.max(1, ahead.kills - myKills + 1) : 0,
        leadKills: 0,
    };
}

// ===== 微信云开发 =====
let wxCloudReady = false;
function wxDb(): any {
    const wx = root().wx;
    if (!wx || !wx.cloud || !WX_CLOUD_ENV) return null;
    if (!wxCloudReady) {
        try {
            wx.cloud.init({ env: WX_CLOUD_ENV, traceUser: true });
            wxCloudReady = true;
        } catch (e) {
            console.warn('[LB] wx.cloud.init failed', e);
            return null;
        }
    }
    return wx.cloud.database();
}

const wxAdapter: LBAdapter = {
    id: 'wxcloud',
    available(): boolean {
        const wx = root().wx;
        return !!(wx && wx.cloud && WX_CLOUD_ENV);
    },
    async fetch(period: LBPeriod): Promise<LBData | null> {
        const db = wxDb();
        if (!db) return null;
        let q = db.collection(WX_LB_COLLECTION);
        if (period !== 'all') {
            q = q.where({ at: db.command.gte(periodStart(period)) });
        }
        const res: any = await withTimeout(q.orderBy('kills', 'desc').limit(10).get(), 6000);
        const list: any[] = res?.data || [];
        const entries = list.map((r: any, i: number): LBEntry => ({
            rank: i + 1,
            name: String(r?.nickname || '无名战士').slice(0, 8),
            kills: Math.max(0, Math.floor(Number(r?.kills) || 0)),
            time: Math.max(0, Math.floor(Number(r?.time) || 0)),
        }));
        return { entries, myRank: 0, myKills: 0, online: true, note: onlineNote(period) };
    },
    submit(run: LBRun): void {
        const db = wxDb();
        if (!db) return;
        try {
            const p = db.collection(WX_LB_COLLECTION).add({
                data: {
                    nickname: (save.nickname || '无名战士').slice(0, 8),
                    kills: Math.max(0, Math.floor(run.kills)),
                    time: Math.max(0, Math.floor(run.timeSec)),
                    combo: Math.max(0, Math.floor(run.combo)),
                    at: Date.now(),
                },
            });
            if (p && typeof p.catch === 'function') p.catch((e: any) => console.warn('[LB] wx submit fail', e));
        } catch (e) {
            console.warn('[LB] wx submit fail', e);
        }
    },
};

const ADAPTERS: LBAdapter[] = [wxAdapter];

/** 拉取指定周期榜单；全服通道不可用时自动回退本机战绩 */
export async function fetchLeaderboard(period: LBPeriod): Promise<LBData> {
    let tried = false;
    for (const a of ADAPTERS) {
        if (!a.available()) continue;
        tried = true;
        try {
            const d = await a.fetch(period);
            if (d && d.online) return d;
        } catch (e) {
            console.warn(`[LB] ${a.id} fetch failed`, e);
        }
    }
    const local = localData(period);
    local.note = tried
        ? '全服榜单连接失败，已显示本机战绩'
        : '全服榜单暂未开放，先显示本机战绩';
    return local;
}

/** 单局结束后上报成绩（后台静默执行，不阻塞结算） */
export function submitRun(run: LBRun): void {
    ADAPTERS.forEach(a => {
        if (!a.available()) return;
        try { a.submit(run); } catch (e) { console.warn(`[LB] ${a.id} submit failed`, e); }
    });
}

/** 当前可用的全服通道，仅供日志/调试 */
export function leaderboardChannel(): string {
    return ADAPTERS.filter(a => a.available()).map(a => a.id).join(',') || 'local';
}
