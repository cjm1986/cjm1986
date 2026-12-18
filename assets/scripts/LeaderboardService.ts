import { sys } from 'cc';
import * as GD from './GameData';
import { save, normSpeed, getStageProgress } from './SaveData';
import { accountAttackValue } from './AccountGrowth';
import { checkNicknameCloud, checkNicknameLocal, safeLeaderboardName } from './ContentSecurity';
import { cachedOpenId, fetchAndCacheOpenId } from './wxOpenId';

// ===== 全网榜接口层 =====
// 全服通道：微信云开发（wx.cloud）。
// 拉取失败时可读取最近一次全服缓存；没有全服数据则返回空榜，不伪造本机名次。
// 页面只依赖 fetchLeaderboard/submitRun，不感知具体通道。

export type LBPeriod = 'day' | 'month' | 'all';
export type LBCategory = 'stage' | 'power';

export interface LBEntry {
    rank: number;
    name: string;
    avatarUrl?: string;
    kills: number;
    time: number;
    /** 本局倍速 1/2/3；旧数据默认 1 */
    speed?: number;
    stage?: number;
    /** 该关卡历史最高到达波数 */
    wave?: number;
    /** 兼容旧字段名：实际存储攻击力 */
    power?: number;
    me?: boolean;
}

export interface LBData {
    entries: LBEntry[];
    myRank: number;
    myKills: number;
    myStage?: number;
    myWave?: number;
    myPower?: number;
    /** true 表示来自全服通道或全服缓存，false 表示暂无全服榜单数据 */
    online: boolean;
    note: string;
}

export interface LBRun {
    kills: number;
    diff?: number;
    timeSec: number;
    /** 本局倍速 1/2/3 */
    speed?: number;
    /** 最高挑战关卡、该关最高波数与攻击力 */
    stage?: number;
    wave?: number;
    power?: number;
}

interface LBAdapter {
    readonly id: string;
    available(): boolean;
    fetch(period: LBPeriod, category: LBCategory): Promise<LBData | null>;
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
// 云端榜不提供邻位查询接口，因此差距用本机 topRuns 估算，并明确标注非全服实时名次
const LB_GAP_NOTE = '以上按本机战绩即时估算，非全服实时名次；实际排名以云端榜单为准。';

// 微信云开发配置：开通后把云环境 ID 填到这里（形如 cloud1-xxxx）
const WX_CLOUD_ENV = 'cloud1-d2gi09dvhdecfea95';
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

function onlineNote(category: LBCategory): string {
    return category === 'stage' ? '全服关卡榜 · 按关卡与最高波数排序' : '全服攻击榜 · 按当前基础攻击力排序';
}

// 本机榜展示名统一用当前昵称/匿名开关，避免改了昵称后旧战绩仍显示旧名字
function localName(): string {
    if (save.leaderboardAnonymous) return '匿名战士';
    return save.nicknameSource === 'wechat' && save.nickname
        ? safeLeaderboardName(save.nickname) : '微信玩家';
}

function localAvatarUrl(): string {
    if (save.leaderboardAnonymous || save.nicknameSource !== 'wechat') return '';
    const url = String(save.wxAvatarUrl || '');
    return /^https:\/\/(?:thirdwx|wx)\.qlogo\.cn\//.test(url) ? url : '';
}

function cloudAvatarUrl(raw: any): string {
    const url = String(raw || '');
    return /^https:\/\/(?:thirdwx|wx)\.qlogo\.cn\//.test(url) ? url : '';
}

// 微信昵称可能含表情、空格等本地规则不接受的字符；先保留合法字符再检查敏感词。
function leaderboardIdentity(): { name: string; avatarUrl: string } {
    const rawName = localName();
    const local = checkNicknameLocal(rawName);
    const name = local.status === 'pass' ? local.text : safeLeaderboardName(rawName);
    const cleaned = checkNicknameLocal(name);
    if (cleaned.status === 'blocked') {
        console.warn('[LB] nickname rejected', cleaned.reason);
        return { name: '', avatarUrl: '' };
    }
    return { name: cleaned.text, avatarUrl: localAvatarUrl() };
}

export function currentStageScore(): number {
    return currentStageProgress().stage;
}

// 关卡与波数共用同一查询，主界面、榜单和云端提交不会各算一套。
export function currentStageProgress(): { stage: number; wave: number } {
    let clearedStage = 0;
    for (const def of GD.STAGE_DEFS) {
        if (save.stageProgress[String(def.id)]?.cleared) clearedStage = Math.max(clearedStage, def.id);
    }
    // 已通关卡按满波展示；未通关的最高到达关卡也保留真实 bestWave。
    let stage = clearedStage;
    let wave = clearedStage > 0 ? (GD.getStageDef(clearedStage)?.waves.length || 0) : 0;
    for (const def of GD.STAGE_DEFS) {
        const p = getStageProgress(def.id);
        if (!p || p.bestWave <= 0) continue;
        if (def.id > stage || (def.id === stage && p.bestWave > wave)) {
            stage = def.id;
            wave = Math.min(def.waves.length, p.bestWave);
        }
    }
    return { stage, wave };
}

// 基础攻击数：初始 100，攻击特训每级 +50，另含成长页固定攻击奖励；皮肤和技能倍率不计入。
export function currentPowerScore(): number {
    return Math.round(accountAttackValue(save.accountStats.attack || 0) + (save.growthAttackBonus || 0));
}

export function stageProgressScore(stage: number, wave: number): number {
    return Math.max(0, Math.floor(stage)) * 100000 + Math.max(0, Math.min(99999, Math.floor(wave)));
}

/** 结算页即时反馈：按本机榜（击杀数）计算当前成绩与上一名/上榜线的差距 */
export function rankGapForRun(kills: number, period: LBPeriod = 'all'): LBRankGap {
    const myKills = Math.max(0, Math.floor(Number(kills) || 0));
    const start = periodStart(period);
    const rows = (save.topRuns || [])
        .filter(r => (r.at || 0) >= start && Math.floor(Number(r.record.kills) || 0) > 0)
        .map(r => ({
            kills: Math.max(0, Math.floor(Number(r.record.kills) || 0)),
            time: Math.max(0, Math.floor(Number(r.record.time) || 0)),
            at: Number(r.at) || 0,
            name: localName(),
        }))
        .sort((a, b) => b.kills - a.kills || b.time - a.time || a.at - b.at);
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
// 只有用户在隐私弹窗选择「同意并继续」后才允许初始化云端榜单
let cloudEnabled = false;
let wxCloudReady = false;
// 上传被内容安全拦截时，给主界面/结算页一个可见提示，避免静默丢榜
let noticeHandler: ((msg: string) => void) | null = null;
export function setLeaderboardNoticeHandler(cb: ((msg: string) => void) | null): void {
    noticeHandler = cb;
}
function notifyLeaderboard(msg: string): void {
    if (!noticeHandler) return;
    try { noticeHandler(msg); } catch { /* 提示失败不影响游戏 */ }
}
export function setCloudEnabled(on: boolean): void {
    cloudEnabled = on === true;
    if (!cloudEnabled) wxCloudReady = false;
    // 开启云端时异步拉取 openid：云函数部署后自动跨设备稳定身份，
    // 未部署时静默回退本地 ID，不影响榜单与游戏。
    if (cloudEnabled && !cachedOpenId()) {
        fetchAndCacheOpenId().then(ok => {
            if (ok) syncLeaderboardIdentity();
        }).catch(() => { /* 拉取失败保持本地 ID */ });
    }
}
function wxDb(): any {
    if (!cloudEnabled) return null;
    const wx = root().wx;
    if (!wx || !wx.cloud || !WX_CLOUD_ENV) return null;
    if (!wxCloudReady) {
        try {
            // 与内容安全模块共用同一初始化标记，避免 wx.cloud.init 被调用两次
            if (!wx.__suilianzheCloudInited) {
                wx.cloud.init({ env: WX_CLOUD_ENV, traceUser: true });
                wx.__suilianzheCloudInited = true;
            }
            wxCloudReady = true;
        } catch (e) {
            console.warn('[LB] wx.cloud.init failed', e);
            return null;
        }
    }
    return wx.cloud.database();
}

// 玩家标识：优先用云函数缓存的 openid（跨设备稳定、不可伪造），
// 未部署云函数/非微信环境时回退本地随机 ID，保持旧行为不变。
let volatilePlayerId = '';
function wxPlayerId(): string {
    const openId = cachedOpenId();
    if (openId) return openId;
    const key = 'chain_breaker_lb_player';
    try {
        let id = sys.localStorage.getItem(key);
        if (!id) {
            id = `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
            sys.localStorage.setItem(key, id);
        }
        return id;
    } catch {
        // 本地存储不可用时不能用固定 'anonymous'，否则所有此类玩家会互相覆盖同一条云记录
        if (!volatilePlayerId) volatilePlayerId = `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
        return volatilePlayerId;
    }
}

export function getLeaderboardPlayerId(): string {
    return wxPlayerId();
}

function currentDayKey(): string {
    const d = new Date();
    return `${d.getFullYear()}-${`${d.getMonth() + 1}`.padStart(2, '0')}-${`${d.getDate()}`.padStart(2, '0')}`;
}

function currentMonthKey(): string {
    const d = new Date();
    return `${d.getFullYear()}-${`${d.getMonth() + 1}`.padStart(2, '0')}`;
}

function periodScoreField(period: LBPeriod): 'dayKills' | 'monthKills' | 'kills' {
    return period === 'day' ? 'dayKills' : period === 'month' ? 'monthKills' : 'kills';
}

function periodFilter(period: LBPeriod): Record<string, any> {
    if (period === 'day') return { dayKey: currentDayKey() };
    if (period === 'month') return { monthKey: currentMonthKey() };
    return {};
}

function rowScore(row: any, period: LBPeriod): number {
    if (period === 'day' && row?.dayKey !== currentDayKey()) return 0;
    if (period === 'month' && row?.monthKey !== currentMonthKey()) return 0;
    return Math.max(0, Math.floor(Number(row?.[periodScoreField(period)]) || 0));
}

// 日/月榜的存活时间与倍速必须取对应周期的最佳局，不能拿总榜最佳局的字段冒充
function rowTime(row: any, period: LBPeriod): number {
    if (period === 'day' && row?.dayKey === currentDayKey() && row?.dayTime != null) {
        return Math.max(0, Math.floor(Number(row.dayTime) || 0));
    }
    if (period === 'month' && row?.monthKey === currentMonthKey() && row?.monthTime != null) {
        return Math.max(0, Math.floor(Number(row.monthTime) || 0));
    }
    return Math.max(0, Math.floor(Number(row?.time) || 0));
}

function rowSpeed(row: any, period: LBPeriod): number {
    if (period === 'day' && row?.dayKey === currentDayKey() && row?.daySpeed != null) return normSpeed(row.daySpeed);
    if (period === 'month' && row?.monthKey === currentMonthKey() && row?.monthSpeed != null) {
        return normSpeed(row.monthSpeed);
    }
    return normSpeed(row?.speed);
}

// 离线缓存：云端成功拉取后把 Top10 落到本地，断网时仍能看上次的全服榜
const LB_CACHE_KEY = 'suilianzhe_lb_cache_v1';
interface LBCacheSlot { at: number; data: LBData }
function cacheKey(period: LBPeriod, category: LBCategory): string { return `${category}_${period}`; }

function readCache(period: LBPeriod, category: LBCategory): LBData | null {
    try {
        const raw = sys.localStorage.getItem(LB_CACHE_KEY);
        if (!raw) return null;
        const all = JSON.parse(raw);
        const slot = all && all[cacheKey(period, category)] as LBCacheSlot | undefined;
        if (!slot || !slot.data || !Array.isArray(slot.data.entries)) return null;
        // 日榜/月榜跨天后旧缓存直接作废，避免展示过期排名
        const d = new Date(slot.at);
        const now = new Date();
        if (period === 'day'
            && (d.getFullYear() !== now.getFullYear() || d.getMonth() !== now.getMonth() || d.getDate() !== now.getDate())) {
            return null;
        }
        if (period === 'month'
            && (d.getFullYear() !== now.getFullYear() || d.getMonth() !== now.getMonth())) {
            return null;
        }
        // 旧缓存没有波数字段时按 0 兼容，不影响其他条目。
        slot.data.myWave = Math.max(0, Math.floor(Number(slot.data.myWave) || 0));
        for (const entry of slot.data.entries) entry.wave = Math.max(0, Math.floor(Number(entry.wave) || 0));
        return slot.data;
    } catch {
        return null;
    }
}

function writeCache(period: LBPeriod, category: LBCategory, data: LBData): void {
    try {
        const raw = sys.localStorage.getItem(LB_CACHE_KEY);
        const all = raw ? (JSON.parse(raw) || {}) : {};
        all[cacheKey(period, category)] = { at: Date.now(), data };
        sys.localStorage.setItem(LB_CACHE_KEY, JSON.stringify(all));
    } catch { /* 缓存失败不影响在线榜单 */ }
}

export function clearLeaderboardCache(): void {
    try { sys.localStorage.removeItem(LB_CACHE_KEY); } catch { /* 忽略 */ }
}

// 串行写入，避免连续结算时两局成绩互相覆盖
let wxSubmitQueue: Promise<void> = Promise.resolve();
// 删除记录时递增：让删除前排队、尚未落库的写入自动作废，避免“删完又被传回去”
let submitEpoch = 0;

// 云函数提交：返回 true=已提交，false=被服务端拒绝，'fallback'=云函数不可用需直写。
// 云函数未部署、非微信环境、网络失败一律 fallback，不影响旧配置下的榜单写入。
async function tryCloudSubmit(run: LBRun, nickname: string, avatarUrl: string, epoch: number): Promise<boolean | 'fallback'> {
    const wx = root().wx;
    if (!wx || typeof wx.cloud?.callFunction !== 'function') return 'fallback';
    try {
        const res = await withTimeout(wx.cloud.callFunction({
            name: 'submitRun',
            data: {
                kills: run.kills, timeSec: run.timeSec, speed: run.speed,
                stage: run.stage, wave: run.wave, power: run.power,
                nickname, avatarUrl,
            },
        }), 8000) as { result?: { ok?: boolean; reason?: string } };
        if (epoch !== submitEpoch) return false; // 期间用户删档/关闭榜，作废
        const r = res && res.result;
        if (r && r.ok === true) return true;
        const reason = r && r.reason;
        if (reason === 'too_frequent') {
            console.warn('[LB] submit throttled by server');
        } else if (reason === 'rate_limit') {
            console.warn('[LB] submit rejected by server: abnormal kill rate');
        }
        return false; // 服务端明确拒绝，不再回退直写（否则绕过校验）
    } catch (e) {
        console.warn('[LB] cloud submit failed, fallback to direct write', e);
        return 'fallback';
    }
}

async function writeWxRun(run: LBRun): Promise<void> {
    if (save.leaderboardOptOut) return;
    const db = wxDb();
    if (!db) return;
    const epoch = submitEpoch;
    const kills = Math.max(0, Math.floor(run.kills));
    // 0 杀不生成榜单记录，避免空局占满 Top10
    if (kills <= 0) return;
    const time = Math.max(0, Math.floor(run.timeSec));
    const speed = normSpeed(run.speed);
    const stage = Math.max(0, Math.floor(Number(run.stage) || 0));
    const wave = Math.max(0, Math.floor(Number(run.wave) || 0));
    const stageScore = stageProgressScore(stage, wave);
    const power = Math.max(0, Math.floor(Number(run.power) || 0));
    // 匿名上榜：不上传昵称和头像，用固定匿名名代替
    const identity = leaderboardIdentity();
    if (!identity.name) {
        notifyLeaderboard('昵称未通过内容安全校验，本局未上榜');
        return;
    }
    const nickname = identity.name;
    const avatarUrl = identity.avatarUrl;
    // 云端兜底：真实昵称上榜前再过一次 msgSecCheck；匿名/默认名不重复消耗额度
    if (!save.leaderboardAnonymous && save.nicknameSource === 'wechat' && !!save.nickname) {
        const sec = await checkNicknameCloud(nickname, 1);
        if (sec.status === 'blocked' || sec.status === 'unavailable') {
            console.warn('[LB] msgSecCheck blocked upload', sec.status, sec.reason);
            notifyLeaderboard(sec.status === 'blocked'
                ? '昵称未通过内容安全校验，本局未上榜'
                : '内容安全检测暂不可用，本局未上榜，请稍后再试');
            return;
        }
    }
    const playerId = wxPlayerId();
    // 优先走云函数提交：身份由云端 openid 绑定，并在服务端做范围/频率校验；
    // 云函数未部署或调用失败时，回退下面的直写逻辑（兼容旧配置）。
    const submitted = await tryCloudSubmit(run, nickname, avatarUrl, epoch);
    if (submitted !== 'fallback') return;
    const dayKey = currentDayKey();
    const monthKey = currentMonthKey();
    const col = db.collection(WX_LB_COLLECTION);
    const mineRes = await withTimeout(col.where({ playerId }).limit(1).get(), 6000) as
        { data?: Array<Record<string, any>> } | undefined;
    if (epoch !== submitEpoch) return;
    const mine = mineRes?.data?.[0];
    const at = Date.now();
    if (!mine) {
        await withTimeout(col.add({
            data: {
                playerId, nickname, avatarUrl, kills, time, speed, stage, wave, stageScore, power, at,
                dayKey, dayKills: kills, dayTime: time, daySpeed: speed,
                monthKey, monthKills: kills, monthTime: time, monthSpeed: speed,
            },
        }), 6000);
        return;
    }
    const data: Record<string, any> = { nickname, avatarUrl, at, dayKey, monthKey };
    // 关卡/波数与攻击都是永久进度，只升不降；旧记录没有字段时从 0 兼容。
    const oldStage = Math.max(0, Math.floor(Number(mine.stage) || 0));
    const oldWave = Math.max(0, Math.floor(Number(mine.wave) || 0));
    const oldStageScore = Math.max(Number(mine.stageScore) || 0, stageProgressScore(oldStage, oldWave));
    if (stageScore > oldStageScore) {
        data.stage = stage;
        data.wave = wave;
        data.stageScore = stageScore;
    } else if (oldStageScore > 0 && !(Number(mine.stageScore) > 0)) {
        // 为旧记录补齐排序分，不改变其历史关卡与波数。
        data.stageScore = oldStageScore;
    }
    if (power > 0) data.power = Math.max(Number(mine.power) || 0, power);
    // 同分时用更长存活时间作为更好的成绩，保证排序与展示稳定
    const oldKills = Number(mine.kills) || 0;
    const oldTime = Number(mine.time) || 0;
    if (kills > oldKills || (kills === oldKills && time > oldTime)) {
        data.kills = kills;
        data.time = time;
        data.speed = speed;
    }
    const sameDay = mine.dayKey === dayKey;
    const oldDayKills = sameDay ? (Number(mine.dayKills) || 0) : -1;
    const oldDayTime = sameDay ? (Number(mine.dayTime) || 0) : -1;
    data.dayKills = sameDay ? Math.max(oldDayKills, kills) : kills;
    if (!sameDay || kills > oldDayKills || (kills === oldDayKills && time > oldDayTime)) {
        data.dayTime = time;
        data.daySpeed = speed;
    }
    const sameMonth = mine.monthKey === monthKey;
    const oldMonthKills = sameMonth ? (Number(mine.monthKills) || 0) : -1;
    const oldMonthTime = sameMonth ? (Number(mine.monthTime) || 0) : -1;
    data.monthKills = sameMonth ? Math.max(oldMonthKills, kills) : kills;
    if (!sameMonth || kills > oldMonthKills || (kills === oldMonthKills && time > oldMonthTime)) {
        data.monthTime = time;
        data.monthSpeed = speed;
    }
    if (epoch !== submitEpoch) return;
    await withTimeout(col.doc(mine._id).update({ data }), 6000);
}

// 昵称/匿名开关变更后同步云端已有记录的展示名；不让下一次上传继续沿用旧字段
export function syncLeaderboardIdentity(): void {
    if (!cloudEnabled) return;
    // 身份相关字段变了，旧的全服榜缓存可能还带着旧昵称，先清掉，等下次拉取刷新
    clearLeaderboardCache();
    // 匿名开启时必须立即改名；关闭匿名时仅在允许上榜的情况下才写回真实昵称
    if (!save.leaderboardAnonymous && save.leaderboardOptOut) return;
    const db = wxDb();
    if (!db) return;
    const epoch = submitEpoch;
    const identity = leaderboardIdentity();
    if (!identity.name) return;
    const nickname = identity.name;
    const avatarUrl = identity.avatarUrl;
    const needCloud = !save.leaderboardAnonymous && save.nicknameSource === 'wechat' && !!save.nickname;
    wxSubmitQueue = wxSubmitQueue.then(async () => {
        if (epoch !== submitEpoch) return;
        if (needCloud) {
            const sec = await checkNicknameCloud(nickname, 1);
            if (sec.status === 'blocked' || sec.status === 'unavailable') {
                console.warn('[LB] identity msgSecCheck blocked', sec.status, sec.reason);
                return;
            }
        }
        const col = db.collection(WX_LB_COLLECTION);
        const mineRes = await withTimeout(col.where({ playerId: wxPlayerId() }).limit(1).get(), 6000) as
            { data?: Array<Record<string, any>> } | undefined;
        const mine = mineRes?.data?.[0];
        if (!mine || epoch !== submitEpoch) return;
        await withTimeout(col.doc(mine._id).update({ data: { nickname, avatarUrl } }), 6000);
    }).catch(e => console.warn('[LB] sync identity fail', e));
}

const wxAdapter: LBAdapter = {
    id: 'wxcloud',
    available(): boolean {
        if (!cloudEnabled) return false;
        const wx = root().wx;
        return !!(wx && wx.cloud && WX_CLOUD_ENV);
    },
    async fetch(period: LBPeriod, category: LBCategory): Promise<LBData | null> {
        const db = wxDb();
        if (!db) return null;
        const field = category === 'stage' ? 'stageScore' : 'power';
        const col = db.collection(WX_LB_COLLECTION);
        const res: any = await withTimeout(
            col.where({}).orderBy(field, 'desc').limit(10).get(), 6000,
        );
        const playerId = wxPlayerId();
        const list: any[] = res?.data || [];
        const entries = list.map((r: any, i: number): LBEntry => ({
            rank: i + 1,
            name: safeLeaderboardName(r?.nickname),
            avatarUrl: cloudAvatarUrl(r?.avatarUrl || r?.wxAvatarUrl),
            kills: rowScore(r, 'all'),
            time: rowTime(r, 'all'),
            speed: rowSpeed(r, 'all'),
            stage: Math.max(0, Math.floor(Number(r?.stage) || 0)),
            wave: Math.max(0, Math.floor(Number(r?.wave) || 0)),
            power: Math.max(0, Math.floor(Number(r?.power) || 0)),
            me: r?.playerId === playerId,
        }));
        let myRank = 0;
        let myKills = 0, myStage = 0, myWave = 0, myPower = 0;
        // 自己的记录或名次查询失败时，仍保留全服 Top 10，不让整个榜单掉回本机
        try {
            const mineRes: any = await withTimeout(col.where({ playerId }).limit(1).get(), 6000);
            const mine = mineRes?.data?.[0];
            myKills = mine ? rowScore(mine, 'all') : 0;
            myStage = Math.max(0, Math.floor(Number(mine?.stage) || 0));
            myWave = Math.max(0, Math.floor(Number(mine?.wave) || 0));
            myPower = Math.max(0, Math.floor(Number(mine?.power) || 0));
            const myValue = category === 'stage'
                ? stageProgressScore(myStage, myWave) : myPower;
            if (myValue > 0) {
                const filter: Record<string, any> = {};
                filter[field] = db.command.gt(myValue);
                const countRes: any = await withTimeout(col.where(filter).count(), 6000);
                myRank = Math.max(0, Math.floor(Number(countRes?.total) || 0)) + 1;
            }
        } catch (e) {
            console.warn('[LB] wx own rank failed', e);
        }
        return { entries, myRank, myKills, myStage, myWave, myPower, online: true, note: onlineNote(category) };
    },
    submit(run: LBRun): void {
        if (!wxDb()) return;
        wxSubmitQueue = wxSubmitQueue
            .then(() => writeWxRun(run))
            .catch(e => console.warn('[LB] wx submit fail', e));
    },
};

const ADAPTERS: LBAdapter[] = [wxAdapter];

/** 拉取关卡榜或攻击榜；全服通道不可用时自动回退本机进度 */
export async function fetchLeaderboard(period: LBPeriod, category: LBCategory): Promise<LBData> {
    // 进入榜单时会先同步昵称/头像；等待写库完成，避免第一次拉取仍读到旧资料。
    if (cloudEnabled) await wxSubmitQueue.catch(() => { /* 单条失败不阻塞榜单读取 */ });
    let tried = false;
    for (const a of ADAPTERS) {
        if (!a.available()) continue;
        tried = true;
        try {
            const d = await a.fetch(period, category);
            if (d && d.online) {
                writeCache(period, category, d);
                return d;
            }
        } catch (e) {
            console.warn(`[LB] ${a.id} fetch failed`, e);
        }
    }
    // 在线通道失败时优先展示对应分类的缓存，避免关卡榜与攻击榜互相串数据。
    const cached = cloudEnabled && tried ? readCache(period, category) : null;
    if (cached) {
        return {
            entries: cached.entries,
            myRank: cached.myRank,
            myKills: cached.myKills,
            myStage: cached.myStage,
            myWave: cached.myWave,
            myPower: cached.myPower,
            online: true,
            note: `全服榜单离线缓存 · 上次同步 ${new Date(readCacheAt(period, category) || Date.now()).toLocaleString()}`,
        };
    }
    const progress = currentStageProgress();
    return {
        entries: [], myRank: 0, myKills: 0,
        myStage: progress.stage, myWave: progress.wave, myPower: currentPowerScore(),
        online: false,
        note: !cloudEnabled
            ? '未开启云端榜单'
            : tried
                ? '全服榜单连接失败，请稍后重试'
                : '全服榜单暂未开放',
    };
}

function readCacheAt(period: LBPeriod, category: LBCategory): number {
    try {
        const raw = sys.localStorage.getItem(LB_CACHE_KEY);
        if (!raw) return 0;
        const all = JSON.parse(raw);
        return Number(all?.[cacheKey(period, category)]?.at) || 0;
    } catch {
        return 0;
    }
}

/** 单局结束后上报成绩（后台静默执行，不阻塞结算） */
export function submitRun(run: LBRun): void {
    if (!cloudEnabled || save.leaderboardOptOut) return;
    if (!(Number(run.kills) > 0)) return;
    ADAPTERS.forEach(a => {
        if (!a.available()) return;
        try { a.submit(run); } catch (e) { console.warn(`[LB] ${a.id} submit failed`, e); }
    });
}

/** 删除当前玩家在云端的榜单记录；仅同意云端授权后可用 */
export async function deleteMyLeaderboard(): Promise<{ ok: boolean; msg: string }> {
    if (!cloudEnabled) return { ok: false, msg: '未开启云端授权，无法删除云端记录' };
    const db = wxDb();
    if (!db) return { ok: false, msg: '云端暂不可用，请稍后重试' };
    try {
        // 先作废排队中的写入并等它结束，再删库，避免删除后又被队列补写
        submitEpoch++;
        await wxSubmitQueue.catch(() => { /* 队列内错误已单独提示 */ });
        await withTimeout(db.collection(WX_LB_COLLECTION).where({ playerId: wxPlayerId() }).remove(), 6000);
        clearLeaderboardCache();
        return { ok: true, msg: '云端榜单记录已删除' };
    } catch (e) {
        console.warn('[LB] delete my record failed', e);
        return { ok: false, msg: '删除失败，请检查网络后重试' };
    }
}

/** 当前可用的全服通道，仅供日志/调试 */
export function leaderboardChannel(): string {
    return ADAPTERS.filter(a => a.available()).map(a => a.id).join(',') || 'local';
}
