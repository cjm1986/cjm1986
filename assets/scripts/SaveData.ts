import { sys } from 'cc';
import * as GD from './GameData';
import { PERM_UPGRADES, AWAKEN_UPGRADES, awakenSpentTotal, SKINS, sanitizeCardLevels, BOSS_CODEX, CARD_DEFS, SCHOOLS } from './GameData';
import { SKILL_DEFS, getSkillDef, skillUpgradePrice } from './Skills';
import {
    ACCOUNT_LEVEL_MAX, ACCOUNT_STAT_DEFS, AccountStatKey,
    accountLevelCost, accountStatCost, getAccountStatDef,
} from './AccountGrowth';
import { PET_DEFS, PET_MAX_LV, PET_UNLOCK_COST } from './Pets';
import { MatrixKind, MATRIX_DEFS, matrixUpgradeCost, matrixStatDef } from './MatrixGrowth';
import { IDLE_CAP_MS, IDLE_EFFICIENCY, IdleRates, IdleReward } from './IdleGrowth';
import { getShopItem, shopItemPrice, SHOP_ITEMS, SHOP_REFRESH_COST, ShopItemDef, ShopCategory } from './Shop';

const SAVE_KEY = 'suilianzhe_cocos_save_v1';

// 统一战绩结构：击杀 / 难度 / 存活秒数 / 本局倍速（1/2/3）
export interface RunRecord {
    kills: number;
    diff: number;
    time: number;
    speed: number;
}

export function normSpeed(v: any): number {
    const n = Math.round(Number(v) || 1);
    return n >= 3 ? 3 : n >= 2 ? 2 : 1;
}

export function toRunRecord(kills: number, diff: number, time: number, speed = 1): RunRecord {
    return {
        kills: Math.max(0, Math.floor(Number(kills) || 0)),
        diff: Math.max(0, Math.floor(Number(diff) || 0)),
        time: Math.max(0, Math.floor(Number(time) || 0)),
        speed: normSpeed(speed),
    };
}

// 读取层兼容旧字段名：kills/raw/runRawKills、diff/difficultyLevel、time/surviveTime，缺字段按 0
export function readRunRecord(src: any): RunRecord {
    if (!src || typeof src !== 'object') return { kills: 0, diff: 0, time: 0, speed: 1 };
    return toRunRecord(
        src.kills ?? src.raw ?? src.runRawKills,
        src.diff ?? src.difficultyLevel,
        src.time ?? src.surviveTime,
        src.speed,
    );
}

export interface TopRun {
    at: number;
    record: RunRecord; // 统一战绩
    name?: string; // 记录时的昵称
}

export type NicknameSource = 'default' | 'wechat';

// 续战快照：只存关键进度，怪物重新刷
export interface RunSnapshot {
    active: boolean;
    record: RunRecord; // 统一战绩：击杀（折算战功）/ 难度 / 存活
    realKills?: number; // 真实怪物击杀数：内部用于档位/成就，与展示战功分开
    hp: number;
    level: number;
    xp: number;
    bricks: number;
    credited: number;
    /** 本局尚未消费的局内金币；与永久军资完全分开 */
    runCoins?: number;
    /** 按实际存活时间累计的金币零头，避免逐帧取整丢失产量 */
    runCoinFraction?: number;
    settled?: boolean; // 该局是否已在死亡时结算过（旧快照无此字段，按未结算处理）
    // 局内卡等级与待选次数：续战必须原样恢复，否则已选卡会丢失
    cards?: Record<string, number>;
    picks?: number;
    // 局内饰品：等级 + 获得顺序；itemPicks 是尚待选择的掉落次数
    items?: Record<string, number>;
    itemOrder?: string[];
    itemPicks?: number;
    // 本局倾向流派：决定三选一里 2 张同流派的抽取方向
    focus?: string;
    // 续战保留当前倍速（1/2/3）；旧档无此字段按 ×1
    speed?: number;
    // ===== 成就判定所需的本局事实：跨续战保留，结算时统一判定 =====
    chestsOpened?: number;      // 本局已吃宝箱数（0 = 不吃宝箱通关）
    reviveUsed?: number;        // 本局复活次数（免死符 + 广告，零死亡判定用）
    adReviveUsed?: boolean;     // 本局是否用过广告复活
    adReviveBossKill?: boolean; // 广告复活后是否反杀过 BOSS
    lowHpBossKill?: boolean;    // 是否在残血 1% 时反杀 BOSS
    timeCredited?: number;      // 已计入累计游玩时长的秒数，避免续战重复计时
    // ===== 本局经济/击杀计数：续战必须原样恢复，否则结算军资与本局统计会缩水 =====
    energyTotal?: number;       // 本局累计能量
    specialKills?: number;      // 特殊怪击杀
    eliteKills?: number;        // 精英/BOSS 击杀
    rageKills?: number;         // 狂暴期击杀
    waveChests?: number[];      // 本局已领取的每 10 波宝箱节点
}

export interface StageProgressEntry {
    cleared: boolean;
    attempts: number;
    clears: number;
    bestTimeSec: number;
    /** 历史到达的最高波次；旧通关档按当前总波数兼容 */
    bestWave: number;
}

export interface StageAttempt {
    id: string;
    stageId: number;
    paid: number;
    free: boolean;
}

export interface SaveState {
    totalGold: number;
    /** 体力：用于进入战斗 */
    stamina: number;
    /** 体力恢复计时；满体力时为 0 */
    staminaRecoverAt: number;
    /** 财宝：后续用于抽奖与商店 */
    treasure: number;
    lifetimeGold: number;
    bestKills: number;
    totalGames: number;
    totalKills: number;
    ragedOnce: boolean;
    topRuns: TopRun[];
    upgrades: Record<string, number>;
    skins: { unlocked: string[]; selected: string };
    sfxOn: boolean;
    musicOn: boolean;
    sfxVol: number;
    musicVol: number;
    // 自动释放：大招/狂暴各自独立开关；只有在广告解锁有效期内才生效
    autoUlt: boolean;
    autoRage: boolean;
    // 自动释放广告解锁到期时间戳（毫秒）；0 或已过期=未解锁，到期自动回到手动
    autoCastUnlockUntil: number;
    nickname: string;
    // 微信档案只能由微信授权接口更新，不支持本地自定义。
    nicknameSource: NicknameSource;
    wxAvatarUrl: string;
    titleKey: string; // 当前装备的称号（对应成就 key，空串为未装备）
    run: RunSnapshot | null;
    // 固定关卡进度与唯一未结尝试；关卡不进入普通局榜单，也不使用续战快照
    stageProgress: Record<string, StageProgressEntry>;
    stageAttempt: StageAttempt | null;
    // 实际投入记录：升级时按当时真实扣除值累加，重置时全额退还（不按公式反推）
    spentUpgrades: Record<string, number>;
    // 技能等级与实际军资投入；具体技能由 Skills.ts 配置，旧档缺字段按空表处理
    skillLevels: Record<string, number>;
    skillSpent: Record<string, number>;
    // 账号等级与六项基础特训；等级只展示称号，属性等级提供永久加成
    accountLevel: number;
    accountStats: Record<AccountStatKey, number>;
    accountStatSpent: Record<string, number>;
    // 皮肤碎片：大招/狂暴矩阵升级与皮肤解锁共用；旧蓝红碎片已合并
    skinFragments: number;
    matrixLevels: Record<MatrixKind, Record<string, number>>;
    // 挂机累计起点与不足 1 的收益零头；0 表示尚未初始化
    idleStartedAt: number;
    idleGoldRemainder: number;
    idleTreasureRemainder: number;
    // 每日签到：日期键 YYYY-MM-DD；普通、广告、分享奖励分别记录
    dailySignDate: string;
    dailyNormalClaimed: boolean;
    dailyAdClaimed: boolean;
    dailyShareClaimed: boolean;
    adSkipCards: number;
    // 通用技能/宠物碎片；宠物等级 0=未解锁，1 起为已拥有等级
    skillFragments: number;
    petFragments: number;
    petLevels: Record<string, number>;
    // 装配槽：每个槽存一个 key（宠物 key / 特训 key / 局内卡 key），null 表示空槽。
    // 长度固定 5；只影响图鉴 UI 展示，战斗逻辑后续接入。
    petSlots: (string | null)[];
    skillSlots: (string | null)[];
    // 免费抽奖：每 2 小时恢复 1 次，最多 5 次；0 表示已满或尚未开始计时
    gachaFreeCharges: number;
    gachaFreeRecoverAt: number;
    // 财宝商店：日期键 YYYY-MM-DD；记录当日每个商品已购次数，跨天清零
    shopDate: string;
    shopPurchases: Record<string, number>;
    // 流派图鉴：每张局内卡的历史最高等级，结算时写入
    cardsBest: Record<string, number>;
    // 本命卡（卡 id）；空串表示未设置。仅在已获得且有「卡池扩容」时提升上限
    mainCard: string;
    // BOSS 图鉴：key=tier_eliteKey；first 表示首杀军资已发放，kills 为累计击杀
    bossCodex: Record<string, { kills: number; first: boolean }>;
    // ===== 成就系统 =====
    // 达成状态：key=成就 key，只升不降；旧档缺字段按未达成读
    achvState: Record<string, boolean>;
    // 可用成就点：达成自动入账，兑换时扣减
    achvPoints: number;
    // 兑换页已拥有条目（key=兑换条目 key），只升不降
    achvOwned: Record<string, boolean>;
    // 累计游玩秒数：结算按增量入账，用于「累计游玩 10 小时」
    playSeconds: number;
    // 历史成型过的流派 key：只增不减，用于「五流派都成型过一次」
    schoolsFormed: string[];
    // ===== 隐私与榜单授权 =====
    // unknown=首次启动尚未选择；agreed=同意云端榜单；local=仅本地游玩
    privacyConsent: 'unknown' | 'agreed' | 'local';
    // 匿名上榜：上传时用匿名名替代昵称
    leaderboardAnonymous: boolean;
    // 不上榜：结算后不向云端提交战绩（仍可浏览榜单）
    leaderboardOptOut: boolean;
}

let pendingResume = false;

export function requestResumeRun(): void { pendingResume = true; }

export function consumeResumeRun(): boolean {
    const v = pendingResume;
    pendingResume = false;
    return v;
}

export function hasRunSnapshot(): boolean {
    return !!(save.run && save.run.active);
}

export function clearRunSnapshot(): void {
    save.run = null;
    pendingResume = false;
}

const MANUAL_KEY = 'suilianzhe_cocos_manual_v1';
// 旧版 HTML/H5 存档键：v2 为账号分区档，v1 为扁平档；音量偏好单独存放
const LEGACY_KEYS = ['suilianzhe_save_v2', 'suilianzhe_save_v1'];
const LEGACY_MANUAL_KEY = 'suilianzhe_manual_save_v1';
const LEGACY_PREFS_KEY = 'clz.audio.v1';
// 旧版称号存的是展示名，映射回当前成就 key
const LEGACY_TITLE_KEYS: Record<string, string> = {
    '破晓之怒': 'awakened', '碎链者': 'chainbreaker',
    '部落之光': 'tribelight', '永不为奴': 'neverYield', '裂石之勇': 'firstBattle',
    '不折之骨': 'veteran', '血月猎手': 'hunter',
    '黄金之手': 'hoarder', '崩阵之锤': 'breaker',
};
// 旧皮肤 key → 新原创 key：只做读档迁移，不改变旧档进度
const LEGACY_SKIN_KEYS: Record<string, string> = {
    blademaster: 'gapblade', thrall: 'stormtongue', grom: 'bloodbind', warchief: 'ashcrown',
};
// 旧 BOSS 图鉴 key → 新 key：11 条全部覆盖，避免改名后丢首杀/击杀数
const LEGACY_BOSS_CODEX_KEYS: Record<string, string> = {
    elite_warrior: 'elite_oathburn', elite_blademaster: 'elite_gapblade',
    elite_thrall: 'elite_stormtongue', elite_grom: 'elite_bloodbind',
    elite_warchief: 'elite_ashcrown',
    big_warrior: 'big_ridgebreak', big_blademaster: 'big_rimebite',
    big_thrall: 'big_abysswake', big_grom: 'big_marrowrot',
    big_warchief: 'big_crimsonfall',
    super_warchief: 'super_lastember',
};

// 读档失败或读不到有效档时禁止把空档写回，避免清空原数据
let allowPersist = true;

// 旧昵称读档时命中内容安全规则：本次读档需要重写存档，并在主界面提示
let nicknameResetNotice = '';
let nicknameRepaired = false;

export function consumeNicknameResetNotice(): string {
    const msg = nicknameResetNotice;
    nicknameResetNotice = '';
    return msg;
}

function readRaw(key: string): string | null {
    try { return sys.localStorage.getItem(key); } catch { return null; }
}

function writeRaw(key: string, value: string): void {
    try { sys.localStorage.setItem(key, value); } catch { /* 忽略写入失败 */ }
}

function removeRaw(key: string): void {
    try { sys.localStorage.removeItem(key); } catch { /* 忽略 */ }
}

// 原子写入：先写临时键并回读校验，再覆盖正式键，避免留下写一半的残档
function atomicWrite(key: string, value: string): boolean {
    const tmp = `${key}__tmp`;
    writeRaw(tmp, value);
    if (readRaw(tmp) !== value) { removeRaw(tmp); return false; }
    writeRaw(key, value);
    const ok = readRaw(key) === value;
    if (ok) removeRaw(tmp);
    return ok;
}

// ===== 进度历史：每次写档前留一份快照，最多三条；最高进度条目始终保留 =====
const HISTORY_KEY = 'suilianzhe_cocos_history_v1';
const HISTORY_MAX = 3;
const HISTORY_MIN_GAP = 20000; // 20s 内重复写档不重复备份，避免三条历史都变成同一瞬间

export interface SaveHistoryEntry {
    at: number;
    json: string;
    record: RunRecord; // 统一战绩
    gold: number;
    games: number;
    best?: boolean; // 当前列表里的最高进度条目
}

// 最高记录口径：击杀 > 难度 > 存活时间；完全并列时保留较早条目，避免同进度反复替换
function historyCompare(a: SaveHistoryEntry, b: SaveHistoryEntry): number {
    return (b.record.kills - a.record.kills)
        || (b.record.diff - a.record.diff)
        || (b.record.time - a.record.time)
        || (a.at - b.at);
}

function parseHistoryEntry(raw: any): SaveHistoryEntry | null {
    if (!raw || typeof raw !== 'object' || typeof raw.json !== 'string') return null;
    try {
        const d = JSON.parse(raw.json);
        if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
        // 优先读统一 record；旧条目是扁平字段，用 readRunRecord 兼容，再回退到存档里的战绩
        const base = readRunRecord(raw.record ?? raw);
        const kills = base.kills || bestHistoryKills(d)
            || Math.max(0, Math.floor(Number(d.bestKills ?? d.bestBricks) || 0));
        const diff = base.diff || bestHistoryDiff(d);
        const time = base.time || bestHistoryTime(d);
        return {
            at: Number(raw.at) || 0,
            json: raw.json,
            record: { kills, diff, time, speed: 1 },
            gold: Math.max(0, Number(raw.gold ?? d.lifetimeGold) || 0),
            games: Math.max(0, Math.floor(Number(raw.games ?? d.totalGames) || 0)),
        };
    } catch {
        return null; // 损坏的历史记录直接跳过，不影响读档
    }
}

// 历史条目没有单独存存活时间时，从 topRuns / 续战快照里取最高存活时间
function bestHistoryTime(d: any): number {
    let t = 0;
    if (Array.isArray(d.topRuns)) {
        for (const r of d.topRuns) t = Math.max(t, readRunRecord(r.record ?? r).time);
    }
    if (d.run && d.run.active) t = Math.max(t, readRunRecord(d.run.record ?? d.run).time);
    return t;
}

// 历史条目没有单独存击杀时，从 topRuns / 续战快照里取最高战绩（已统一为折算战功）
function bestHistoryKills(d: any): number {
    let kills = 0;
    if (Array.isArray(d.topRuns)) {
        for (const r of d.topRuns) kills = Math.max(kills, readRunRecord(r.record ?? r).kills);
    }
    if (d.run && d.run.active) kills = Math.max(kills, readRunRecord(d.run.record ?? d.run).kills);
    return kills;
}

// 历史条目没有单独存难度时，从 topRuns / 续战快照里取最高难度
function bestHistoryDiff(d: any): number {
    let diff = 0;
    if (Array.isArray(d.topRuns)) {
        for (const r of d.topRuns) diff = Math.max(diff, readRunRecord(r.record ?? r).diff);
    }
    if (d.run && d.run.active) diff = Math.max(diff, readRunRecord(d.run.record ?? d.run).diff);
    return diff;
}

function readAllHistory(): SaveHistoryEntry[] {
    const raw = readRaw(HISTORY_KEY);
    if (!raw) return [];
    let arr: any = null;
    try { arr = JSON.parse(raw); } catch { return []; }
    if (!Array.isArray(arr)) return [];
    const out: SaveHistoryEntry[] = [];
    for (const e of arr) {
        const parsed = parseHistoryEntry(e);
        if (parsed) out.push(parsed);
    }
    // 同一份存档只留最新一条
    out.sort((a, b) => b.at - a.at);
    const seen = new Set<string>();
    return out.filter(e => {
        if (seen.has(e.json)) return false;
        seen.add(e.json);
        return true;
    });
}

// 截断时先保住最高进度，再用最新记录填满剩余位置
function selectHistory(all: SaveHistoryEntry[], max: number): SaveHistoryEntry[] {
    if (!all.length || max <= 0) return [];
    const highest = all.slice().sort(historyCompare)[0];
    const rest = all.filter(e => e !== highest).sort((a, b) => b.at - a.at);
    const kept = [highest, ...rest.slice(0, Math.max(0, max - 1))];
    kept.sort((a, b) => b.at - a.at);
    return kept.map(e => ({ ...e, best: e === highest }));
}

export function readSaveHistory(): SaveHistoryEntry[] {
    return selectHistory(readAllHistory(), HISTORY_MAX);
}

// 写档前调用：备份上一份主档；若当前存档已超过历史最高，替换掉最高条目。
function snapshotHistory(currentJson?: string): void {
    const previous = readRaw(SAVE_KEY);
    const now = Date.now();
    const all = readAllHistory();
    const newest = all[0] || null;

    // 1. 备份上一份主档；20s 内不重复备份同一份内容
    if (previous && (!newest || newest.json !== previous)
        && (!newest || now - newest.at >= HISTORY_MIN_GAP)) {
        const backup = parseHistoryEntry({ at: now, json: previous });
        if (backup) all.push(backup);
    }

    // 2. 当前存档超过最高条目时替换它；没超过则保留原最高，不覆盖
    if (currentJson) {
        const current = parseHistoryEntry({ at: now + 1, json: currentJson });
        if (current) {
            const highest = all.slice().sort(historyCompare)[0] || null;
            if (!highest || historyCompare(current, highest) < 0) {
                if (highest) {
                    const idx = all.indexOf(highest);
                    if (idx >= 0) all.splice(idx, 1);
                }
                if (!all.some(e => e.json === current.json)) all.push(current);
            }
        }
    }

    if (!all.length) return;
    const kept = selectHistory(all, HISTORY_MAX).map(e => ({
        at: e.at, json: e.json, record: e.record,
        gold: e.gold, games: e.games,
    }));
    atomicWrite(HISTORY_KEY, JSON.stringify(kept));
}

// 局内结束、清空续战快照前调用：不受 20s 间隔限制，把主键里仍带续战进度的档强制留进历史
export function backupRunSnapshot(): void {
    const previous = readRaw(SAVE_KEY);
    if (!previous) return;
    let d: any = null;
    try { d = JSON.parse(previous); } catch { return; }
    if (!d || !d.run || !d.run.active) return;
    const all = readAllHistory();
    if (all.some(e => e.json === previous)) return;
    const entry = parseHistoryEntry({ at: Date.now(), json: previous });
    if (!entry) return;
    all.push(entry);
    const kept = selectHistory(all, HISTORY_MAX).map(e => ({
        at: e.at, json: e.json, record: e.record,
        gold: e.gold, games: e.games,
    }));
    atomicWrite(HISTORY_KEY, JSON.stringify(kept));
}

// 回退到第 index 条历史（0 为最新）
export function restoreSaveHistory(index: number): boolean {
    const entry = readSaveHistory()[index];
    if (!entry) return false;
    let d: any = null;
    try { d = JSON.parse(entry.json); } catch { return false; }
    if (!applySaveData(d)) return false;
    allowPersist = true;
    recoverStageAttempt();
    persist();
    nicknameRepaired = false;
    return true;
}

// 损坏的原始档先原样备份，绝不直接丢弃
function backupRaw(key: string, raw: string): void {
    try { sys.localStorage.setItem(`${key}__backup_${Date.now()}`, raw); } catch { /* 忽略 */ }
}

function progressScore(d: any): number {
    if (!d || typeof d !== 'object') return 0;
    const n = (v: any) => (isFinite(Number(v)) ? Number(v) : 0);
    // 续战快照的难度/存活同样计入进度，避免旧键养成数值更高时把高难度续战档判为「更低」
    const runScore = d.run && d.run.active
        ? (() => { const r = readRunRecord(d.run.record ?? d.run); return r.diff * 1000 + r.time; })() : 0;
    return n(d.lifetimeGold) + n(d.totalKills) * 3 + n(d.totalGames) * 10
        + Math.max(n(d.bestKills), n(d.bestBricks)) * 2 + runScore
        + (Array.isArray(d.skins && d.skins.unlocked) ? d.skins.unlocked.length * 5 : 0);
}

// v2 账号分区档取进度最多的一份；v1 扁平档直接返回
function pickLegacyAccount(root: any): any | null {
    if (!root || typeof root !== 'object' || Array.isArray(root)) return null;
    const accounts = root.accounts;
    if (root.version === 2 && accounts && typeof accounts === 'object') {
        let best: any = null;
        for (const k of Object.keys(accounts)) {
            const a = accounts[k];
            if (!a || typeof a !== 'object') continue;
            if (!best || progressScore(a) > progressScore(best)) best = a;
        }
        return best;
    }
    return root;
}

// 旧字段映射到当前字段：bestBricks→bestKills、title→titleKey、activeRun→run
function normalizeLegacy(d: any): any {
    const o: any = Object.assign({}, d);
    if (o.bestKills == null && o.bestBricks != null) o.bestKills = o.bestBricks;
    if (typeof o.titleKey !== 'string') o.titleKey = typeof o.title === 'string' ? o.title : '';
    if (!o.run && o.activeRun && typeof o.activeRun === 'object') {
        const a = o.activeRun;
        // 旧档 activeRun 的字段名可能是 kills/runRawKills/raw、surviveTime、difficultyLevel，统一收进 record
        o.run = {
            active: true,
            record: readRunRecord(a),
            hp: a.playerHP,
            level: a.runLevel,
            xp: a.runXP,
            bricks: a.bricks,
            credited: a.runGoldCredited,
            settled: a.settled === true,
        };
    }
    return o;
}

function defaultUpgrades(): Record<string, number> {
    const u: Record<string, number> = {};
    for (const it of PERM_UPGRADES) u[it.key] = 0;
    return u;
}

// ===== 觉醒页移除：旧投入一次性 1:1 返军资 =====
// 标记独立存 localStorage，而不是存进存档对象：历史回退/多档切换不会重复发放。
// 返点后不再保留 awaken 字段，旧档里的 awaken* 只在这里读一次。
const AWAKEN_REFUND_KEY = 'suilianzhe_awaken_refund_v1';
let awakenRefundPaid: boolean | null = null;
// 本次读档刚发生返点：主键档也需要立即落盘，避免返点只存在内存里
let awakenRefundDirty = false;
function refundAwakenOnce(raw: any): number {
    if (!raw || typeof raw !== 'object') return 0;
    if (awakenRefundPaid === null) awakenRefundPaid = readRaw(AWAKEN_REFUND_KEY) === '1';
    if (awakenRefundPaid) return 0;
    let total = 0;
    for (const u of AWAKEN_UPGRADES) {
        const v = Number(raw[u.key]);
        const lv = isFinite(v) ? Math.max(0, Math.floor(v)) : 0;
        total += awakenSpentTotal(lv);
    }
    if (total > 0) {
        awakenRefundPaid = true;
        awakenRefundDirty = true;
        writeRaw(AWAKEN_REFUND_KEY, '1');
    }
    return total;
}

// 天赋等级读档校正：旧档可能超过新的 100 级上限，统一截断，避免出现 Lv.150 / 100
function sanitizeUpgrades(raw: any): Record<string, number> {
    const u = defaultUpgrades();
    if (raw && typeof raw === 'object') {
        for (const it of PERM_UPGRADES) {
            const v = Number(raw[it.key]);
            u[it.key] = isFinite(v) ? Math.max(0, Math.min(it.maxLv, Math.floor(v))) : 0;
        }
    }
    return u;
}

// 技能等级只接受当前配置中的 key，并按各项 maxLv 截断；未配置技能不保留脏等级。
function sanitizeSkillLevels(raw: any): Record<string, number> {
    const out: Record<string, number> = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    for (const def of SKILL_DEFS) {
        const value = Number(raw[def.key]);
        const maxLv = Math.max(0, Math.floor(def.maxLv));
        const lv = isFinite(value) ? Math.max(0, Math.min(maxLv, Math.floor(value))) : 0;
        if (lv > 0) out[def.key] = lv;
    }
    return out;
}

// 实际投入只保留当前技能的正数记录，供以后重置/返还使用。
function sanitizeSkillSpent(raw: any): Record<string, number> {
    const out: Record<string, number> = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    for (const def of SKILL_DEFS) {
        const value = Number(raw[def.key]);
        if (isFinite(value) && value > 0) out[def.key] = Math.floor(value);
    }
    return out;
}

function defaultAccountStats(): Record<AccountStatKey, number> {
    const out = {} as Record<AccountStatKey, number>;
    for (const def of ACCOUNT_STAT_DEFS) out[def.key] = 0;
    return out;
}

function sanitizePetLevels(raw: any): Record<string, number> {
    const out: Record<string, number> = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    for (const pet of PET_DEFS) {
        const value = Number(raw[pet.key]);
        const lv = isFinite(value) ? Math.max(0, Math.min(PET_MAX_LV, Math.floor(value))) : 0;
        if (lv > 0) out[pet.key] = lv;
    }
    return out;
}

function sanitizeSlots(raw: any, validKeys: string[]): (string | null)[] {
    const out: (string | null)[] = [null, null, null, null, null];
    if (!Array.isArray(raw)) return out;
    for (let i = 0; i < 5 && i < raw.length; i++) {
        const v = raw[i];
        if (typeof v === 'string' && v && validKeys.indexOf(v) >= 0) out[i] = v;
    }
    return out;
}

function allPetKeys(): string[] { return PET_DEFS.map(p => p.key); }
function allSkillKeys(): string[] {
    const stats: string[] = ACCOUNT_STAT_DEFS.map(d => d.key);
    const battles: string[] = GD.CARD_DEFS.map(d => d.key);
    return stats.concat(battles);
}

function sanitizeAccountLevel(raw: any): number {
    const value = Number(raw);
    return isFinite(value) ? Math.max(1, Math.min(ACCOUNT_LEVEL_MAX, Math.floor(value))) : 1;
}

function sanitizeAccountStats(raw: any): Record<AccountStatKey, number> {
    const out = defaultAccountStats();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    for (const def of ACCOUNT_STAT_DEFS) {
        const value = Number(raw[def.key]);
        out[def.key] = isFinite(value)
            ? Math.max(0, Math.min(def.maxLv, Math.floor(value))) : 0;
    }
    return out;
}

function sanitizeAccountStatSpent(raw: any): Record<string, number> {
    const out: Record<string, number> = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    for (const def of ACCOUNT_STAT_DEFS) {
        const value = Number(raw[def.key]);
        if (isFinite(value) && value > 0) out[def.key] = Math.floor(value);
    }
    return out;
}

function defaultMatrixLevels(): Record<MatrixKind, Record<string, number>> {
    const out = {} as Record<MatrixKind, Record<string, number>>;
    for (const kind of ['ult', 'rage'] as MatrixKind[]) {
        out[kind] = {};
        for (const def of MATRIX_DEFS[kind].stats) out[kind][def.key] = 0;
    }
    return out;
}

function sanitizeMatrixLevels(raw: any): Record<MatrixKind, Record<string, number>> {
    const out = defaultMatrixLevels();
    for (const kind of ['ult', 'rage'] as MatrixKind[]) {
        const group = raw && typeof raw === 'object' ? raw[kind] : null;
        if (!group || typeof group !== 'object' || Array.isArray(group)) continue;
        for (const def of MATRIX_DEFS[kind].stats) {
            const value = Number(group[def.key]);
            out[kind][def.key] = isFinite(value)
                ? Math.max(0, Math.min(def.maxLv, Math.floor(value))) : 0;
        }
    }
    return out;
}

function sanitizeCards(raw: any): Record<string, number> {
    return sanitizeCardLevels(raw);
}

// 本命卡：只接受现存卡 id，旧档缺失/脏数据视为未设置
function sanitizeMainCard(raw: any): string {
    if (typeof raw !== 'string') return '';
    return CARD_DEFS.some(c => c.key === raw) ? raw : '';
}

// 天赋卡池扩容已移除：续战快照也按局内卡原上限清洗。
function runCardMax(key: string): number {
    const def = CARD_DEFS.find(c => c.key === key);
    return def ? def.maxLv : 0;
}

// 局内饰品清洗：只接受当前定义和 1~3 级；顺序最多 3 项，脏数据不影响续战
export function sanitizeRunItems(raw: any, rawOrder?: any): { levels: Record<string, number>; order: string[] } {
    const levels: Record<string, number> = {};
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        for (const def of GD.RUN_ITEM_DEFS) {
            const n = Math.floor(Number(raw[def.key]) || 0);
            if (n > 0) levels[def.key] = Math.min(GD.RUN_ITEM_LEVEL_MAX, n);
        }
    }
    const order: string[] = [];
    const addOrder = (key: any): void => {
        if (typeof key === 'string' && levels[key] > 0 && !order.includes(key)
            && order.length < GD.RUN_ITEM_SLOT_MAX) order.push(key);
    };
    if (Array.isArray(rawOrder)) rawOrder.forEach(addOrder);
    for (const def of GD.RUN_ITEM_DEFS) addOrder(def.key);
    // 等级表只保留实际占槽的饰品，避免满槽替换后旧等级仍被属性汇总读到
    for (const key of Object.keys(levels)) {
        if (!order.includes(key)) delete levels[key];
    }
    return { levels, order };
}

function sanitizeRun(raw: any): RunSnapshot | null {
    // 旧档 active 可能是 1 / "true"：按真值判断，缺字段补默认值，绝不因字段类型差异丢掉续战进度
    if (!raw || typeof raw !== 'object' || !raw.active) return null;
    const items = sanitizeRunItems(raw.items, raw.itemOrder);
    return {
        active: true,
        // 新结构读 raw.record；旧结构是扁平字段，交给 readRunRecord 兼容
        record: readRunRecord(raw.record ?? raw),
        // 真实击杀：缺失时留 undefined，恢复时再回退为 record.kills，避免误判成 0
        realKills: isFinite(Number(raw.realKills)) ? Math.max(0, Math.floor(Number(raw.realKills))) : undefined,
        hp: Math.max(1, Number(raw.hp) || 100),
        level: Math.max(1, Math.min(999, Math.floor(Number(raw.level) || 1))),
        xp: Math.max(0, Number(raw.xp) || 0),
        bricks: Math.max(0, Number(raw.bricks) || 0),
        credited: Math.max(0, Number(raw.credited) || 0),
        runCoins: Math.max(0, Math.floor(Number(raw.runCoins) || 0)),
        runCoinFraction: Math.max(0, Math.min(0.999999, Number(raw.runCoinFraction) || 0)),
        settled: raw.settled === true,
        // 旧快照没有卡字段时保持 undefined，恢复时才能走开局折算
        cards: raw.cards && typeof raw.cards === 'object'
            ? sanitizeCardLevels(raw.cards, runCardMax) : undefined,
        picks: Math.max(0, Math.min(50, Math.floor(Number(raw.picks) || 0))),
        items: items.levels,
        itemOrder: items.order,
        itemPicks: Math.max(0, Math.min(20, Math.floor(Number(raw.itemPicks) || 0))),
        focus: typeof raw.focus === 'string' ? raw.focus : undefined,
        speed: normSpeed(raw.speed),
        // 成就判定事实：旧快照缺字段按 0 / false 处理，不误判
        chestsOpened: Math.max(0, Math.floor(Number(raw.chestsOpened) || 0)),
        reviveUsed: Math.max(0, Math.floor(Number(raw.reviveUsed) || 0)),
        adReviveUsed: raw.adReviveUsed === true,
        adReviveBossKill: raw.adReviveBossKill === true,
        lowHpBossKill: raw.lowHpBossKill === true,
        timeCredited: Math.max(0, Math.floor(Number(raw.timeCredited) || 0)),
        energyTotal: Math.max(0, Math.floor(Number(raw.energyTotal) || 0)),
        specialKills: Math.max(0, Math.floor(Number(raw.specialKills) || 0)),
        eliteKills: Math.max(0, Math.floor(Number(raw.eliteKills) || 0)),
        rageKills: Math.max(0, Math.floor(Number(raw.rageKills) || 0)),
        waveChests: Array.isArray(raw.waveChests)
            ? Array.from(new Set(raw.waveChests.map((v: any) => Math.floor(Number(v) || 0))
                .filter((v: number) => v >= 10 && v % 10 === 0)))
            : [],
    };
}

function nonNegativeInt(v: any): number {
    const n = Number(v);
    return isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
}

function sanitizeStageProgressEntry(raw: any, totalWaves = 100): StageProgressEntry {
    const cleared = !!raw && raw.cleared === true;
    const waves = Math.max(1, totalWaves);
    let attempts = nonNegativeInt(raw && raw.attempts);
    let clears = Math.min(attempts, nonNegativeInt(raw && raw.clears));
    if (cleared) {
        attempts = Math.max(1, attempts);
        clears = Math.max(1, clears);
    }
    return {
        cleared,
        attempts,
        clears,
        bestTimeSec: nonNegativeInt(raw && raw.bestTimeSec),
        bestWave: Math.max(0, Math.min(waves,
            nonNegativeInt(raw && raw.bestWave) || (cleared ? waves : 0))),
    };
}

// 只收录当前 100 关；旧档缺字段或条目损坏时按未挑战处理
function sanitizeStageProgress(raw: any): Record<string, StageProgressEntry> {
    const out: Record<string, StageProgressEntry> = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    for (const def of GD.STAGE_DEFS) {
        const entry = raw[String(def.id)];
        if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
            out[String(def.id)] = sanitizeStageProgressEntry(entry, def.waves.length);
        }
    }
    return out;
}

function sanitizeStageAttempt(raw: any): StageAttempt | null {
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) return null;
    const stageId = Number(raw.stageId);
    if (!GD.getStageDef(stageId)) return null;
    return {
        id: raw.id,
        stageId,
        paid: nonNegativeInt(raw.paid),
        free: raw.free === true,
    };
}

// 旧档选优不丢主键关卡进度：通关取并集，次数取较高值，最佳时间取较短值
function mergeStageProgress(baseRaw: any, ownRaw: any): Record<string, StageProgressEntry> {
    const out = sanitizeStageProgress(baseRaw);
    const own = sanitizeStageProgress(ownRaw);
    for (const key of Object.keys(own)) {
        const a = out[key];
        const b = own[key];
        if (!a) {
            out[key] = b;
            continue;
        }
        out[key] = sanitizeStageProgressEntry({
            cleared: a.cleared || b.cleared,
            attempts: Math.max(a.attempts, b.attempts),
            clears: Math.max(a.clears, b.clears),
            bestTimeSec: a.bestTimeSec > 0 && b.bestTimeSec > 0
                ? Math.min(a.bestTimeSec, b.bestTimeSec) : Math.max(a.bestTimeSec, b.bestTimeSec),
            bestWave: Math.max(a.bestWave, b.bestWave),
        }, GD.getStageDef(Number(key))?.waves.length || 100);
    }
    return out;
}

// 音量范围 0.1 ~ 1.0，缺省按满音量处理（保持改造前的听感）
// 实际投入记录：只接受有限正数并取整；缺字段按 0（旧档未记录过实际扣除）
function sanitizeSpent(raw: any): Record<string, number> {
    const o: Record<string, number> = {};
    if (raw && typeof raw === 'object') {
        for (const k of Object.keys(raw)) {
            const v = Number(raw[k]);
            if (isFinite(v) && v > 0) o[k] = Math.floor(v);
        }
    }
    return o;
}

// BOSS 图鉴只接受当前收录的 key；旧档缺失/脏数据一律按空表或 0 处理
function sanitizeBossCodex(raw: any): Record<string, { kills: number; first: boolean }> {
    const o: Record<string, { kills: number; first: boolean }> = {};
    if (!raw || typeof raw !== 'object') return o;
    const valid = new Set(BOSS_CODEX.map(b => b.key));
    for (const key of Object.keys(raw)) {
        // 旧 key 先迁移到新 key，再按当前图鉴表校验
        const nk = LEGACY_BOSS_CODEX_KEYS[key] || key;
        if (!valid.has(nk)) continue;
        const e: any = raw[key];
        const kills = Math.max(0, Math.floor(Number(e && e.kills) || 0));
        const first = !!e && !!e.first ? true : kills > 0;
        const prev = o[nk];
        o[nk] = prev
            ? { kills: prev.kills + kills, first: prev.first || first }
            : { kills, first };
    }
    return o;
}

// 成就布尔表：只保留 true，旧档缺字段/脏数据一律按未达成读
function sanitizeBoolMap(raw: any): Record<string, boolean> {
    const o: Record<string, boolean> = {};
    if (!raw || typeof raw !== 'object') return o;
    for (const key of Object.keys(raw)) {
        if (raw[key] === true) o[key] = true;
    }
    return o;
}

// 历史成型流派：只接受当前五流派 key，去重且只增不减
function sanitizeSchools(raw: any): string[] {
    if (!Array.isArray(raw)) return [];
    const valid = new Set<string>(SCHOOLS.map(s => s.key));
    const out: string[] = [];
    for (const v of raw) {
        if (typeof v === 'string' && valid.has(v) && out.indexOf(v) < 0) out.push(v);
    }
    return out;
}

function clampVol(v: any): number {
    const n = Number(v);
    if (!isFinite(n)) return 1;
    return Math.max(0, Math.min(1, n));
}

// 榜单数据保留最近 200 局；日榜/月榜在展示时按日期过滤，总榜需要完整历史
function pruneTopRuns(list: TopRun[]): TopRun[] {
    const kept = list.slice();
    kept.sort((a, b) => (b.at || 0) - (a.at || 0));
    return kept.slice(0, 200);
}

function sanitizeTopRuns(raw: any): TopRun[] {
    if (!Array.isArray(raw)) return [];
    const list: TopRun[] = raw
        .filter((r: any) => r && (r.record || isFinite(Number(r.kills))))
        .map((r: any) => ({
            at: Number(r.at) || Date.now(),
            record: readRunRecord(r.record ?? r),
            name: typeof r.name === 'string' ? r.name.slice(0, 12) : '',
        }))
        // 0 杀空局不进入榜单，避免旧档里的空记录占榜
        .filter((r: TopRun) => (r.record.kills || 0) > 0);
    return pruneTopRuns(list);
}

// 记录一局战绩：当日的进日榜，跨天后留在月榜里继续累计
export function recordTopRun(record: RunRecord): void {
    const rec = toRunRecord(record.kills, record.diff, record.time, record.speed);
    if (rec.kills <= 0) return;
    const list = (save.topRuns || []).slice();
    list.push({
        at: Date.now(),
        record: rec,
        name: (save.nickname || '').slice(0, 12),
    });
    save.topRuns = pruneTopRuns(list);
}

// 流派图鉴：把本局卡等级并入历史最高（只升不降），由结算调用
export function recordCardsBest(cards: Record<string, number> | undefined): void {
    if (!cards) return;
    const clean = sanitizeCardLevels(cards);
    for (const key of Object.keys(clean)) {
        save.cardsBest[key] = Math.max(save.cardsBest[key] || 0, clean[key]);
    }
}

export const STAMINA_MAX = 100;
export const STAMINA_COST_PER_RUN = 5;
export const STAMINA_RECOVER_MS = 6 * 60 * 1000;
export const TREASURE_FIRST_CLEAR = 20;
export const TREASURE_REPEAT_CLEAR = 5;

export function recoverStamina(now = Date.now()): boolean {
    if (save.stamina >= STAMINA_MAX) {
        const changed = save.staminaRecoverAt !== 0;
        save.stamina = STAMINA_MAX;
        save.staminaRecoverAt = 0;
        return changed;
    }
    if (!save.staminaRecoverAt) {
        save.staminaRecoverAt = now + STAMINA_RECOVER_MS;
        return true;
    }
    if (now < save.staminaRecoverAt) return false;
    const recovered = Math.floor((now - save.staminaRecoverAt) / STAMINA_RECOVER_MS) + 1;
    save.stamina = Math.min(STAMINA_MAX, save.stamina + recovered);
    if (save.stamina >= STAMINA_MAX) save.staminaRecoverAt = 0;
    else save.staminaRecoverAt += recovered * STAMINA_RECOVER_MS;
    return true;
}

export function staminaRecoverRemainSec(now = Date.now()): number {
    if (save.stamina >= STAMINA_MAX || !save.staminaRecoverAt) return 0;
    return Math.max(0, Math.ceil((save.staminaRecoverAt - now) / 1000));
}

/** 新战斗开局扣体力；续玩不调用。调用方必须先检查返回值。 */
export function spendStaminaForRun(now = Date.now()): boolean {
    recoverStamina(now);
    if (save.stamina < STAMINA_COST_PER_RUN) return false;
    save.stamina -= STAMINA_COST_PER_RUN;
    if (!save.staminaRecoverAt) save.staminaRecoverAt = now + STAMINA_RECOVER_MS;
    persist();
    return true;
}

export function treasureRewardForStage(firstClear: boolean): number {
    return firstClear ? TREASURE_FIRST_CLEAR : TREASURE_REPEAT_CLEAR;
}

export const save: SaveState = {
    totalGold: 0,
    stamina: 100,
    staminaRecoverAt: 0,
    treasure: 0,
    lifetimeGold: 0,
    bestKills: 0,
    totalGames: 0,
    totalKills: 0,
    ragedOnce: false,
    topRuns: [],
    upgrades: defaultUpgrades(),
    skins: { unlocked: ['default'], selected: 'default' },
    sfxOn: true,
    musicOn: true,
    sfxVol: 1,
    musicVol: 0.4,
    autoUlt: false,
    autoRage: false,
    autoCastUnlockUntil: 0,
    nickname: '',
    nicknameSource: 'default',
    wxAvatarUrl: '',
    titleKey: '',
    run: null,
    stageProgress: {},
    stageAttempt: null,
    spentUpgrades: {},
    skillLevels: {},
    skillSpent: {},
    accountLevel: 1,
    accountStats: defaultAccountStats(),
    accountStatSpent: {},
    skinFragments: 0,
    matrixLevels: defaultMatrixLevels(),
    idleStartedAt: 0,
    idleGoldRemainder: 0,
    idleTreasureRemainder: 0,
    dailySignDate: '',
    dailyNormalClaimed: false,
    dailyAdClaimed: false,
    dailyShareClaimed: false,
    adSkipCards: 0,
    skillFragments: 0,
    petFragments: 0,
    petLevels: {},
    petSlots: [null, null, null, null, null],
    skillSlots: [null, null, null, null, null],
    gachaFreeCharges: 5,
    gachaFreeRecoverAt: 0,
    shopDate: '',
    shopPurchases: {},
    cardsBest: {},
    mainCard: '',
    bossCodex: {},
    achvState: {},
    achvPoints: 0,
    achvOwned: {},
    playSeconds: 0,
    schoolsFormed: [],
    privacyConsent: 'unknown',
    leaderboardAnonymous: false,
    leaderboardOptOut: false,
};

export type SkillUpgradeFailure = 'invalid' | 'max' | 'poor';

export type SkillUpgradeResult = {
    ok: boolean;
    key: string;
    level: number;
    cost: number;
    reason?: SkillUpgradeFailure;
    /** 军资不足时的差额；其他失败为 0 */
    shortage: number;
};

export function getSkillLevel(key: string): number {
    const def = getSkillDef(key);
    if (!def) return 0;
    return Math.max(0, Math.min(def.maxLv, Math.floor(save.skillLevels[key] || 0)));
}

// 返回下一级费用；未配置或已满级时返回 null，供 UI 预先刷新按钮。
export function getSkillUpgradeCost(key: string): number | null {
    const def = getSkillDef(key);
    if (!def) return null;
    const lv = getSkillLevel(key);
    return lv >= def.maxLv ? null : skillUpgradePrice(def, lv);
}

// 技能升级的唯一事务入口：校验通过后才扣费、升级并落盘。
export function upgradeSkill(key: string): SkillUpgradeResult {
    const def = getSkillDef(key);
    const lv = getSkillLevel(key);
    if (!def) {
        return { ok: false, key, level: 0, cost: 0, reason: 'invalid', shortage: 0 };
    }
    if (lv >= def.maxLv) {
        return { ok: false, key, level: lv, cost: 0, reason: 'max', shortage: 0 };
    }
    const cost = skillUpgradePrice(def, lv);
    if (!isFinite(cost) || cost < 0) {
        return { ok: false, key, level: lv, cost: 0, reason: 'invalid', shortage: 0 };
    }
    if (save.totalGold < cost) {
        return {
            ok: false, key, level: lv, cost, reason: 'poor',
            shortage: Math.max(0, cost - save.totalGold),
        };
    }

    save.totalGold -= cost;
    save.skillLevels[key] = lv + 1;
    save.skillSpent[key] = Math.max(0, Math.floor(save.skillSpent[key] || 0)) + cost;
    persist();
    return { ok: true, key, level: lv + 1, cost, shortage: 0 };
}

export type AccountUpgradeFailure = 'invalid' | 'max' | 'poor';

export interface AccountUpgradeResult {
    ok: boolean;
    level: number;
    cost: number;
    reason?: AccountUpgradeFailure;
    shortage: number;
}

export function getAccountStatLevel(key: AccountStatKey): number {
    const def = getAccountStatDef(key);
    if (!def) return 0;
    return Math.max(0, Math.min(def.maxLv, Math.floor(save.accountStats[key] || 0)));
}

export function getAccountStatUpgradeCost(key: AccountStatKey): number | null {
    const def = getAccountStatDef(key);
    if (!def) return null;
    return accountStatCost(def, getAccountStatLevel(key));
}

export function upgradeAccountLevel(): AccountUpgradeResult {
    const lv = save.accountLevel;
    const cost = accountLevelCost(lv);
    if (cost === null) {
        return { ok: false, level: lv, cost: 0, reason: 'max', shortage: 0 };
    }
    if (save.totalGold < cost) {
        return { ok: false, level: lv, cost, reason: 'poor', shortage: cost - save.totalGold };
    }
    save.totalGold -= cost;
    save.accountLevel = lv + 1;
    persist();
    return { ok: true, level: lv + 1, cost, shortage: 0 };
}

export function upgradeAccountStat(key: AccountStatKey): AccountUpgradeResult {
    const def = getAccountStatDef(key);
    const lv = getAccountStatLevel(key);
    if (!def) {
        return { ok: false, level: 0, cost: 0, reason: 'invalid', shortage: 0 };
    }
    const cost = accountStatCost(def, lv);
    if (cost === null) {
        return { ok: false, level: lv, cost: 0, reason: 'max', shortage: 0 };
    }
    if (save.totalGold < cost) {
        return { ok: false, level: lv, cost, reason: 'poor', shortage: cost - save.totalGold };
    }
    save.totalGold -= cost;
    save.accountStats[key] = lv + 1;
    save.accountStatSpent[key] = Math.max(0, Math.floor(save.accountStatSpent[key] || 0)) + cost;
    persist();
    return { ok: true, level: lv + 1, cost, shortage: 0 };
}

export function getPetLevel(key: string): number {
    if (!PET_DEFS.some(pet => pet.key === key)) return 0;
    const lv = Math.floor(Number(save.petLevels[key]) || 0);
    return Math.max(0, Math.min(PET_MAX_LV, lv));
}

// 0 级是首次解锁；已解锁后按当前等级计算下一次升级费用。
export function getPetUpgradeCost(key: string): number | null {
    if (!PET_DEFS.some(pet => pet.key === key)) return null;
    const lv = getPetLevel(key);
    if (lv >= PET_MAX_LV) return null;
    return lv === 0 ? PET_UNLOCK_COST : 10 + lv * 4;
}

export function upgradePet(key: string): AccountUpgradeResult {
    const lv = getPetLevel(key);
    const cost = getPetUpgradeCost(key);
    if (cost === null) {
        return { ok: false, level: lv, cost: 0, reason: lv >= PET_MAX_LV ? 'max' : 'invalid', shortage: 0 };
    }
    if (save.petFragments < cost) {
        return { ok: false, level: lv, cost, reason: 'poor', shortage: cost - save.petFragments };
    }
    save.petFragments -= cost;
    save.petLevels[key] = lv + 1;
    persist();
    return { ok: true, level: lv + 1, cost, shortage: 0 };
}

export const GACHA_SINGLE_COST = 10;
export const GACHA_TEN_COST = 90;
export const GACHA_FRAGMENTS_PER_DRAW = 5;
export const GACHA_FREE_MAX = 5;
export const GACHA_FREE_RECOVER_MS = 2 * 60 * 60 * 1000;

export interface GachaFreeStatus {
    charges: number;
    max: number;
    recoverAt: number;
    remainSec: number;
    canDraw: boolean;
}

// 按绝对时间戳恢复，离线期间同样累计；每次读取最多持久化一次状态变化。
export function recoverGachaFree(now = Date.now()): boolean {
    if (save.gachaFreeCharges >= GACHA_FREE_MAX) {
        const changed = save.gachaFreeRecoverAt !== 0;
        save.gachaFreeCharges = GACHA_FREE_MAX;
        save.gachaFreeRecoverAt = 0;
        return changed;
    }
    if (!save.gachaFreeRecoverAt) {
        save.gachaFreeRecoverAt = now + GACHA_FREE_RECOVER_MS;
        return true;
    }
    if (now < save.gachaFreeRecoverAt) return false;
    const recovered = Math.floor((now - save.gachaFreeRecoverAt) / GACHA_FREE_RECOVER_MS) + 1;
    save.gachaFreeCharges = Math.min(GACHA_FREE_MAX, save.gachaFreeCharges + recovered);
    if (save.gachaFreeCharges >= GACHA_FREE_MAX) save.gachaFreeRecoverAt = 0;
    else save.gachaFreeRecoverAt += recovered * GACHA_FREE_RECOVER_MS;
    return true;
}

export function getGachaFreeStatus(now = Date.now()): GachaFreeStatus {
    const changed = recoverGachaFree(now);
    if (changed) persist();
    const charges = save.gachaFreeCharges;
    const recoverAt = save.gachaFreeRecoverAt;
    return {
        charges, max: GACHA_FREE_MAX, recoverAt,
        remainSec: charges >= GACHA_FREE_MAX || !recoverAt
            ? 0 : Math.max(0, Math.ceil((recoverAt - now) / 1000)),
        canDraw: charges > 0,
    };
}

export interface GachaDrawResult {
    ok: boolean;
    reason?: 'invalid' | 'poor' | 'cooldown';
    draws: number;
    cost: number;
    shortage: number;
    remainSec?: number;
    free: boolean;
    skillFragments: number;
    petFragments: number;
}

function grantGachaFragments(draws: number): { skillFragments: number; petFragments: number } {
    let skillFragments = 0;
    let petFragments = 0;
    for (let i = 0; i < draws; i++) {
        if (Math.random() < 0.5) skillFragments += GACHA_FRAGMENTS_PER_DRAW;
        else petFragments += GACHA_FRAGMENTS_PER_DRAW;
    }
    save.skillFragments += skillFragments;
    save.petFragments += petFragments;
    return { skillFragments, petFragments };
}

function failedGacha(reason: 'invalid' | 'poor' | 'cooldown', draws: number, cost: number,
    free: boolean, shortage = 0, remainSec?: number): GachaDrawResult {
    return {
        ok: false, reason, draws, cost, shortage, remainSec, free,
        skillFragments: 0, petFragments: 0,
    };
}

// 财宝抽取只扣财宝；免费抽取只扣次数，两条路径互不影响。
export function drawPetSkillGacha(times: 1 | 10, free = false): GachaDrawResult {
    const draws = free ? 1 : times === 10 ? 10 : times === 1 ? 1 : 0;
    const cost = free ? 0 : times === 10 ? GACHA_TEN_COST : GACHA_SINGLE_COST;
    if (!draws) return failedGacha('invalid', 0, 0, free);
    if (free) {
        const status = getGachaFreeStatus();
        if (status.charges <= 0) {
            return failedGacha('cooldown', 1, 0, true, 0, status.remainSec);
        }
    } else if (save.treasure < cost) {
        return failedGacha('poor', draws, cost, false, cost - save.treasure);
    }

    if (free) {
        save.gachaFreeCharges -= 1;
        if (!save.gachaFreeRecoverAt) save.gachaFreeRecoverAt = Date.now() + GACHA_FREE_RECOVER_MS;
    } else {
        save.treasure -= cost;
    }
    const rewards = grantGachaFragments(draws);
    persist();
    return { ok: true, draws, cost, shortage: 0, free, ...rewards };
}

export type MatrixUpgradeResult = AccountUpgradeResult;

export function getMatrixStatLevel(kind: MatrixKind, key: string): number {
    const def = matrixStatDef(kind, key);
    if (!def) return 0;
    return Math.max(0, Math.min(def.maxLv, Math.floor(save.matrixLevels?.[kind]?.[key] || 0)));
}

export function getMatrixUpgradeCost(kind: MatrixKind, key: string): number | null {
    const def = matrixStatDef(kind, key);
    return def ? matrixUpgradeCost(def, getMatrixStatLevel(kind, key)) : null;
}

export function upgradeMatrixStat(kind: MatrixKind, key: string): MatrixUpgradeResult {
    const def = matrixStatDef(kind, key);
    const lv = getMatrixStatLevel(kind, key);
    if (!def) return { ok: false, level: 0, cost: 0, reason: 'invalid', shortage: 0 };
    const cost = matrixUpgradeCost(def, lv);
    if (cost === null) return { ok: false, level: lv, cost: 0, reason: 'max', shortage: 0 };
    const owned = save.skinFragments;
    if (owned < cost) {
        return { ok: false, level: lv, cost, reason: 'poor', shortage: cost - owned };
    }
    save.skinFragments = owned - cost;
    if (!save.matrixLevels[kind]) save.matrixLevels[kind] = {};
    save.matrixLevels[kind][key] = lv + 1;
    persist();
    return { ok: true, level: lv + 1, cost, shortage: 0 };
}

// 副本/活动统一发放皮肤碎片；kind 仅保留旧调用签名，不再区分蓝红余额。
export function addMatrixFragments(_kind: MatrixKind, amount: number): number {
    const n = Math.max(0, Math.floor(amount));
    if (n <= 0) return save.skinFragments;
    save.skinFragments += n;
    persist();
    return save.skinFragments;
}

export type SkinUnlockResult = {
    ok: boolean;
    reason?: 'invalid' | 'owned' | 'poor';
    cost: number;
    shortage: number;
};

export function unlockSkinWithFragments(key: string): SkinUnlockResult {
    const def = SKINS.find(s => s.key === key);
    if (!def) return { ok: false, reason: 'invalid', cost: 0, shortage: 0 };
    if (save.skins.unlocked.indexOf(key) >= 0) {
        return { ok: false, reason: 'owned', cost: def.fragmentCost, shortage: 0 };
    }
    if (save.skinFragments < def.fragmentCost) {
        return {
            ok: false, reason: 'poor', cost: def.fragmentCost,
            shortage: def.fragmentCost - save.skinFragments,
        };
    }
    save.skinFragments -= def.fragmentCost;
    save.skins.unlocked.push(key);
    persist();
    return { ok: true, cost: def.fragmentCost, shortage: 0 };
}

export function selectOwnedSkin(key: string): boolean {
    if (!SKINS.some(s => s.key === key) || save.skins.unlocked.indexOf(key) < 0) return false;
    if (save.skins.selected === key) return true;
    save.skins.selected = key;
    persist();
    return true;
}

export function idleRates(): IdleRates {
    let highest = 0;
    for (const def of GD.STAGE_DEFS) {
        if (save.stageProgress[String(def.id)]?.cleared) highest = Math.max(highest, def.id);
    }
    const def = GD.getStageDef(highest);
    if (!def) return { stageId: 0, goldPerMin: 0, treasurePerMin: 0 };
    const minutes = Math.max(1, def.durationSec / 60);
    return {
        stageId: def.id,
        goldPerMin: def.repeatGold / minutes * IDLE_EFFICIENCY,
        treasurePerMin: TREASURE_REPEAT_CLEAR / minutes * IDLE_EFFICIENCY,
    };
}

export interface IdleStatus {
    rates: IdleRates;
    reward: IdleReward;
    startedAt: number;
    full: boolean;
}

function idleRewardAt(now = Date.now()): IdleReward {
    const started = save.idleStartedAt || now;
    const elapsed = Math.max(0, now - started);
    const ms = Math.min(IDLE_CAP_MS, elapsed);
    const minutes = ms / 60000;
    const rates = idleRates();
    const goldRaw = save.idleGoldRemainder + rates.goldPerMin * minutes;
    const treasureRaw = save.idleTreasureRemainder + rates.treasurePerMin * minutes;
    const gold = Math.floor(goldRaw);
    const treasure = Math.floor(treasureRaw);
    return {
        ms,
        hours: ms / 3600000,
        gold,
        treasure,
        goldRemainder: goldRaw - gold,
        treasureRemainder: treasureRaw - treasure,
        capped: elapsed >= IDLE_CAP_MS,
    };
}

export function getIdleStatus(now = Date.now()): IdleStatus {
    if (!save.idleStartedAt) {
        save.idleStartedAt = now;
        save.idleGoldRemainder = 0;
        save.idleTreasureRemainder = 0;
        persist();
    }
    const reward = idleRewardAt(now);
    return {
        rates: idleRates(),
        reward,
        startedAt: save.idleStartedAt,
        full: reward.capped,
    };
}

// 领取后立即从当前时间继续下一轮；即使没通关、收益为 0，也保持计时起点有效。
export function claimIdleReward(now = Date.now()): IdleReward & { stageId: number } {
    const status = getIdleStatus(now);
    const r = status.reward;
    save.totalGold += r.gold;
    save.lifetimeGold += r.gold;
    save.treasure += r.treasure;
    save.idleGoldRemainder = r.goldRemainder;
    save.idleTreasureRemainder = r.treasureRemainder;
    // 已封顶时，从零头开始新一轮；未封顶时也按本次领取时刻重新计时，避免重复领取同一段时间。
    save.idleStartedAt = now;
    persist();
    return { ...r, stageId: status.rates.stageId };
}

export type StageWaveChestReward = {
    wave: number;
    kind: 'treasure' | 'skin';
    amount: number;
};

// 每 10 波宝箱：只给一种奖励，数量随机；由战斗内的本局已领集合防重复。
export function rollStageWaveChest(wave: number): StageWaveChestReward {
    const roll = Math.random();
    if (roll < 1 / 3) {
        const amount = 5 + Math.floor(Math.random() * 11);
        save.treasure += amount;
        persist();
        return { wave, kind: 'treasure', amount };
    }
    const amount = 5 + Math.floor(Math.random() * 16);
    save.skinFragments += amount;
    persist();
    return { wave, kind: 'skin', amount };
}

export function todayKey(now = new Date()): string {
    const y = now.getFullYear();
    const m = `${now.getMonth() + 1}`.padStart(2, '0');
    const d = `${now.getDate()}`.padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function refreshDailySign(now = new Date()): string {
    const key = todayKey(now);
    if (save.dailySignDate !== key) {
        save.dailySignDate = key;
        save.dailyNormalClaimed = false;
        save.dailyAdClaimed = false;
        save.dailyShareClaimed = false;
        persist();
    }
    return key;
}

export interface DailySignStatus {
    date: string;
    normalClaimed: boolean;
    adClaimed: boolean;
    shareClaimed: boolean;
    adSkipCards: number;
    skillFragments: number;
}

export function getDailySignStatus(): DailySignStatus {
    const date = refreshDailySign();
    return {
        date,
        normalClaimed: save.dailyNormalClaimed,
        adClaimed: save.dailyAdClaimed,
        shareClaimed: save.dailyShareClaimed,
        adSkipCards: save.adSkipCards,
        skillFragments: save.skillFragments,
    };
}

export type DailySignRewardKind = 'normal' | 'ad' | 'share';

export function claimDailySign(kind: DailySignRewardKind): { ok: boolean; reason?: 'claimed' } {
    const date = refreshDailySign();
    if (kind === 'normal') {
        if (save.dailyNormalClaimed) return { ok: false, reason: 'claimed' };
        save.dailyNormalClaimed = true;
        save.totalGold += 1000;
        save.lifetimeGold += 1000;
        save.treasure += 20;
    } else if (kind === 'ad') {
        if (save.dailyAdClaimed) return { ok: false, reason: 'claimed' };
        save.dailyAdClaimed = true;
        save.adSkipCards += 1;
        save.skillFragments += 20;
    } else {
        if (save.dailyShareClaimed) return { ok: false, reason: 'claimed' };
        save.dailyShareClaimed = true;
        save.skillFragments += 30;
    }
    save.dailySignDate = date;
    persist();
    return { ok: true };
}

// 免广告卡只抵扣已明确接入的激励结算；返回是否实际消耗一张。
export function consumeAdSkipCard(): boolean {
    if (save.adSkipCards <= 0) return false;
    save.adSkipCards -= 1;
    persist();
    return true;
}

// ===== 财宝商店：固定商品、每日限购，跨天按本机日期刷新 =====
function sanitizeShopPurchases(raw: any): Record<string, number> {
    const out: Record<string, number> = {};
    if (!raw || typeof raw !== 'object') return out;
    for (const def of SHOP_ITEMS) {
        const n = Math.max(0, Math.min(def.dailyLimit, Math.floor(Number(raw[def.key]) || 0)));
        if (n > 0) out[def.key] = n;
    }
    return out;
}

function refreshShop(now = new Date()): string {
    const key = todayKey(now);
    if (save.shopDate !== key) {
        save.shopDate = key;
        save.shopPurchases = {};
        persist();
    }
    return key;
}

export interface ShopItemStatus {
    def: ShopItemDef;
    price: number;
    purchased: number;
    remaining: number;
    soldOut: boolean;
    affordable: boolean;
}

export interface ShopStatus {
    date: string;
    treasure: number;
    refreshCost: number;
    items: ShopItemStatus[];
}

export function getShopStatus(now = new Date(), category: ShopCategory = 'supply'): ShopStatus {
    const date = refreshShop(now);
    return {
        date,
        treasure: save.treasure,
        refreshCost: SHOP_REFRESH_COST,
        items: SHOP_ITEMS.filter(def => !def.retired && (def.category || 'supply') === category).map(def => {
            const purchased = Math.max(0, Math.min(def.dailyLimit,
                Math.floor(save.shopPurchases[def.key] || 0)));
            const price = shopItemPrice(def);
            return {
                def, price, purchased,
                remaining: Math.max(0, def.dailyLimit - purchased),
                soldOut: purchased >= def.dailyLimit,
                affordable: save.treasure >= price,
            };
        }),
    };
}

export function shopRefreshRemainMs(now = new Date()): number {
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
    return Math.max(0, tomorrow.getTime() - now.getTime());
}

export type ShopBuyFailure = 'invalid' | 'soldout' | 'poor' | 'stamina_full';

export interface ShopBuyResult {
    ok: boolean;
    reason?: ShopBuyFailure;
    item?: ShopItemDef;
    price?: number;
    shortage?: number;
}

export function buyShopItem(key: string, nowMs = Date.now()): ShopBuyResult {
    refreshShop(new Date(nowMs));
    if (recoverStamina(nowMs)) persist();
    const def = getShopItem(key);
    if (!def || def.retired) return { ok: false, reason: 'invalid' };
    const purchased = Math.max(0, Math.floor(save.shopPurchases[key] || 0));
    if (purchased >= def.dailyLimit) return { ok: false, reason: 'soldout', item: def };
    const price = shopItemPrice(def);
    if (save.treasure < price) {
        return { ok: false, reason: 'poor', item: def, price, shortage: price - save.treasure };
    }
    if (def.kind === 'stamina' && save.stamina + def.amount > STAMINA_MAX) {
        return { ok: false, reason: 'stamina_full', item: def, price };
    }

    save.treasure -= price;
    if (def.kind === 'gold') {
        save.totalGold += def.amount;
        save.lifetimeGold += def.amount;
    } else if (def.kind === 'stamina') {
        save.stamina = Math.min(STAMINA_MAX, save.stamina + def.amount);
        if (save.stamina >= STAMINA_MAX) save.staminaRecoverAt = 0;
        else if (!save.staminaRecoverAt) save.staminaRecoverAt = nowMs + STAMINA_RECOVER_MS;
    } else if (def.kind === 'adSkip') {
        save.adSkipCards += def.amount;
    } else if (def.kind === 'ult' || def.kind === 'rage' || def.kind === 'skinFragments') {
        save.skinFragments += def.amount;
    } else if (def.kind === 'skillFragments') {
        save.skillFragments += def.amount;
    } else if (def.kind === 'petFragments') {
        save.petFragments += def.amount;
    } else if (def.kind === 'both') {
        // 已停售的旧双相箱若通过历史入口补发，仍按原“各一份”合计为皮肤碎片。
        save.skinFragments += def.amount * 2;
    }
    save.shopPurchases[key] = purchased + 1;
    persist();
    return { ok: true, item: def, price };
}

export type ShopRefreshResult = { ok: true; cost: number } | { ok: false; reason: 'poor'; cost: number };

// 手动刷新只重置当日已购次数；商品、数量和折扣保持固定。
export function refreshShopStock(now = new Date()): ShopRefreshResult {
    refreshShop(now);
    if (save.treasure < SHOP_REFRESH_COST) {
        return { ok: false, reason: 'poor', cost: SHOP_REFRESH_COST };
    }
    save.treasure -= SHOP_REFRESH_COST;
    save.shopPurchases = {};
    persist();
    return { ok: true, cost: SHOP_REFRESH_COST };
}

export function isStageUnlocked(id: number): boolean {
    if (!GD.getStageDef(id)) return false;
    return id === 1 || getStageProgress(id - 1).cleared;
}

export function getStageProgress(id: number): StageProgressEntry {
    if (!GD.getStageDef(id)) return { cleared: false, attempts: 0, clears: 0, bestTimeSec: 0, bestWave: 0 };
    return save.stageProgress[String(id)] || { cleared: false, attempts: 0, clears: 0, bestTimeSec: 0, bestWave: 0 };
}

export function beginStageAttempt(id: number):
    { ok: true; attempt: StageAttempt; def: GD.StageDef } |
    { ok: false; reason: 'invalid' | 'locked' | 'poor' | 'busy' } {
    const def = GD.getStageDef(id);
    if (!def) return { ok: false, reason: 'invalid' };
    if (!isStageUnlocked(id)) return { ok: false, reason: 'locked' };
    if (save.stageAttempt) return { ok: false, reason: 'busy' };
    const progress = getStageProgress(id);
    // 第1关首通前可无限免费重试；历史失败/中断次数不消耗免费资格，首通后重打才购票
    const free = id === 1 && !progress.cleared;
    const paid = free ? 0 : def.ticket;
    if (save.totalGold < paid) return { ok: false, reason: 'poor' };
    const attempt: StageAttempt = {
        id: `stage-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
        stageId: id,
        paid,
        free,
    };
    save.totalGold -= paid;
    progress.attempts += 1;
    save.stageProgress[String(id)] = progress;
    save.stageAttempt = attempt;
    persist();
    return { ok: true, attempt, def };
}

export interface StageSettlement {
    stageId: number;
    won: boolean;
    firstClear: boolean;
    ticket: number;
    paid: number;
    refund: number;
    gold: number;
    runGold: number;
    treasure: number;
    achv: number;
    net: number;
    progress?: StageProgressEntry;
}

export function settleStageAttempt(attemptId: string, won: boolean, timeSec: number, wave = 0,
    runGoldAmount = 0): StageSettlement | null {
    const attempt = save.stageAttempt;
    if (!attempt || attempt.id !== attemptId) return null;
    const def = GD.getStageDef(attempt.stageId)!;
    const progress = getStageProgress(attempt.stageId);
    const firstClear = won && !progress.cleared;
    progress.bestWave = Math.max(progress.bestWave,
        Math.min(def.waves.length, nonNegativeInt(wave) || (won ? def.waves.length : 0)));
    const refund = won ? 0 : Math.floor(attempt.paid * 0.3);
    const gold = won ? (firstClear ? def.firstGold : def.repeatGold) : 0;
    const runGold = nonNegativeInt(runGoldAmount);
    const treasure = won ? treasureRewardForStage(firstClear) : 0;
    if (won) save.treasure += treasure;
    const achv = firstClear ? def.firstAchv : 0;
    if (won) {
        // 正常路径在 begin 已计入 attempts；此处兼容从旧档恢复出的未结账目
        progress.attempts = Math.max(progress.attempts, progress.clears + 1);
        progress.clears += 1;
        progress.cleared = true;
        const time = nonNegativeInt(timeSec);
        progress.bestTimeSec = progress.bestTimeSec > 0 ? Math.min(progress.bestTimeSec, time) : time;
        save.stageProgress[String(attempt.stageId)] = progress;
        // 首次获得挂机资格时，从通关时刻开始累计，不补发通关前的时间。
        if (!save.idleStartedAt) save.idleStartedAt = Date.now();
        save.totalGold += gold;
        save.lifetimeGold += gold;
        save.achvPoints += achv;
    } else {
        save.totalGold += refund;
    }
    // 局内累计金币独立于通关胜负与刷新消耗，结束时 1:1 增发军资。
    save.totalGold += runGold;
    save.lifetimeGold += runGold;
    save.stageAttempt = null;
    persist();
    return {
        stageId: attempt.stageId,
        won,
        firstClear,
        ticket: def.ticket,
        paid: attempt.paid,
        refund,
        gold,
        runGold,
        treasure,
        achv,
        net: gold + runGold + refund - attempt.paid,
        progress: { ...progress },
    };
}

// 启动或历史恢复时把挂账按失败结清；不创建/清除普通局续战快照
export function recoverStageAttempt(): StageSettlement | null {
    const attempt = save.stageAttempt;
    return attempt ? settleStageAttempt(attempt.id, false, 0) : null;
}

// 广告解锁自动释放的有效期：默认 24 小时，改这一个常量即可调整
export const AUTO_CAST_UNLOCK_MS = 24 * 60 * 60 * 1000;

// 自动释放是否已解锁：统一按到期时间实时判定，到期后自动失效，不需要清字段
export function isAutoCastUnlocked(now = Date.now()): boolean {
    const until = Number(save.autoCastUnlockUntil) || 0;
    return until > 0 && now < until;
}

// 剩余解锁时长（毫秒），设置页显示用
export function autoCastUnlockRemainingMs(now = Date.now()): number {
    return Math.max(0, (Number(save.autoCastUnlockUntil) || 0) - now);
}

export type AutoCastKind = 'ult' | 'rage';

// 子开关的存档值；是否真正自动释放还要同时满足 isAutoCastUnlocked()
export function isAutoCastEnabled(kind: AutoCastKind): boolean {
    const v = kind === 'ult' ? save.autoUlt : save.autoRage;
    return v === true;
}

// 设置页开关：只有解锁有效期内才允许修改，未解锁返回 false 且不改存档
export function setAutoCastEnabled(kind: AutoCastKind, enabled: boolean): boolean {
    if (!isAutoCastUnlocked()) return false;
    if (kind === 'ult') save.autoUlt = enabled;
    else save.autoRage = enabled;
    persist();
    return true;
}

// 把一份已解析的存档对象应用进内存（读档 / 历史回退 / 旧档迁移共用）
function applySaveData(raw: any): boolean {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
    try {
        const d = normalizeLegacy(raw);
        save.totalGold = Number(d.totalGold) || 0;
        const rawStamina = Number(d.stamina);
        const hasRecoverAt = Number(d.staminaRecoverAt) > 0;
        save.stamina = d.stamina == null || !isFinite(rawStamina) || (rawStamina === 0 && !hasRecoverAt)
            ? STAMINA_MAX : Math.max(0, Math.min(STAMINA_MAX, Math.floor(rawStamina)));
        save.staminaRecoverAt = hasRecoverAt ? Math.max(0, Math.floor(Number(d.staminaRecoverAt))) : 0;
        save.treasure = Math.max(0, Math.floor(Number(d.treasure) || 0));
        // 觉醒页已移除：旧档各条觉醒按现行费用曲线累计投入，一次性 1:1 返成军资
        save.totalGold += refundAwakenOnce(d.awaken);
        save.lifetimeGold = Number(d.lifetimeGold) || 0;
        save.bestKills = Number(d.bestKills) || 0;
        save.totalGames = Number(d.totalGames) || 0;
        save.totalKills = Number(d.totalKills) || 0;
        save.ragedOnce = d.ragedOnce === true;
        save.topRuns = sanitizeTopRuns(d.topRuns);
        save.sfxOn = d.sfxOn !== false;
        save.musicOn = d.musicOn !== false;
        save.sfxVol = clampVol(d.sfxVol);
        save.musicVol = d.musicVol == null ? 0.4 : clampVol(d.musicVol);
        // 自动释放子开关：保留玩家选择；是否生效由 autoCastUnlockUntil 决定
        save.autoUlt = d.autoUlt === true;
        save.autoRage = d.autoRage === true;
        save.autoCastUnlockUntil = Math.max(0, Math.floor(Number(d.autoCastUnlockUntil) || 0));
        // 仅保留微信授权档案；旧版自由昵称和随机昵称不再作为玩家身份展示。
        const rawNickname = typeof d.nickname === 'string'
            ? d.nickname.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 12) : '';
        const isWxProfile = d.nicknameSource === 'wechat' && !!rawNickname;
        save.nickname = isWxProfile ? rawNickname : '';
        save.nicknameSource = isWxProfile ? 'wechat' : 'default';
        const avatarUrl = typeof d.wxAvatarUrl === 'string' ? d.wxAvatarUrl.slice(0, 512) : '';
        save.wxAvatarUrl = isWxProfile && /^https:\/\/thirdwx\.qlogo\.cn\//.test(avatarUrl) ? avatarUrl : '';
        save.titleKey = typeof d.titleKey === 'string' ? d.titleKey : '';
        if (LEGACY_TITLE_KEYS[save.titleKey]) save.titleKey = LEGACY_TITLE_KEYS[save.titleKey];
        save.upgrades = sanitizeUpgrades(d.upgrades);
        save.cardsBest = sanitizeCards(d.cardsBest);
        save.mainCard = sanitizeMainCard(d.mainCard);
        save.run = sanitizeRun(d.run);
        save.stageProgress = sanitizeStageProgress(d.stageProgress);
        save.stageAttempt = sanitizeStageAttempt(d.stageAttempt);
        save.spentUpgrades = sanitizeSpent(d.spentUpgrades);
        save.skillLevels = sanitizeSkillLevels(d.skillLevels);
        save.skillSpent = sanitizeSkillSpent(d.skillSpent);
        save.accountLevel = sanitizeAccountLevel(d.accountLevel);
        save.accountStats = sanitizeAccountStats(d.accountStats);
        save.accountStatSpent = sanitizeAccountStatSpent(d.accountStatSpent);
        const fragments = d.matrixFragments && typeof d.matrixFragments === 'object' ? d.matrixFragments : {};
        const hasSkinField = d.skinFragments !== undefined && d.skinFragments !== null
            && isFinite(Number(d.skinFragments));
        // 只有旧档没有统一字段时才合并一次；新档的 0 也是有效数字，绝不能重复累加。
        save.skinFragments = hasSkinField
            ? Math.max(0, Math.floor(Number(d.skinFragments)))
            : Math.max(0, Math.floor(Number(fragments.ult) || 0))
                + Math.max(0, Math.floor(Number(fragments.rage) || 0));
        save.matrixLevels = sanitizeMatrixLevels(d.matrixLevels);
        const idleAt = Number(d.idleStartedAt);
        save.idleStartedAt = isFinite(idleAt) && idleAt > 0 ? Math.floor(idleAt) : 0;
        const idleGold = Number(d.idleGoldRemainder);
        const idleTreasure = Number(d.idleTreasureRemainder);
        save.idleGoldRemainder = isFinite(idleGold) ? Math.max(0, Math.min(0.999999, idleGold)) : 0;
        save.idleTreasureRemainder = isFinite(idleTreasure)
            ? Math.max(0, Math.min(0.999999, idleTreasure)) : 0;
        save.dailySignDate = typeof d.dailySignDate === 'string' ? d.dailySignDate : '';
        save.dailyNormalClaimed = d.dailyNormalClaimed === true;
        save.dailyAdClaimed = d.dailyAdClaimed === true;
        save.dailyShareClaimed = d.dailyShareClaimed === true;
        save.adSkipCards = Math.max(0, Math.floor(Number(d.adSkipCards) || 0));
        save.skillFragments = Math.max(0, Math.floor(Number(d.skillFragments) || 0));
        save.petFragments = Math.max(0, Math.floor(Number(d.petFragments) || 0));
        save.petLevels = sanitizePetLevels(d.petLevels);
        // 装配槽：旧档缺字段或脏数据时回退全空；只允许 pet/skill 图鉴里存在的 key。
        save.petSlots = sanitizeSlots(d.petSlots, allPetKeys());
        save.skillSlots = sanitizeSlots(d.skillSlots, allSkillKeys());
        // 旧档没有免费抽奖字段：首次接入按满 5 次发放，不追溯历史抽奖。
        save.gachaFreeCharges = d.gachaFreeCharges == null
            ? GACHA_FREE_MAX
            : Math.max(0, Math.min(GACHA_FREE_MAX, Math.floor(Number(d.gachaFreeCharges) || 0)));
        save.gachaFreeRecoverAt = Math.max(0, Math.floor(Number(d.gachaFreeRecoverAt) || 0));
        if (save.gachaFreeCharges >= GACHA_FREE_MAX) save.gachaFreeRecoverAt = 0;
        save.shopDate = typeof d.shopDate === 'string' ? d.shopDate : '';
        save.shopPurchases = sanitizeShopPurchases(d.shopPurchases);
        save.bossCodex = sanitizeBossCodex(d.bossCodex);
        // 旧档缺字段：成就按未达成、成就点按 0 读；已拥有与成型流派按空表读
        save.achvState = sanitizeBoolMap(d.achvState);
        save.achvOwned = sanitizeBoolMap(d.achvOwned);
        save.achvPoints = Math.max(0, Math.floor(Number(d.achvPoints) || 0));
        save.playSeconds = Math.max(0, Math.floor(Number(d.playSeconds) || 0));
        save.schoolsFormed = sanitizeSchools(d.schoolsFormed);
        // 隐私授权：旧档缺字段按未选择处理；两个榜单开关默认关闭
        save.privacyConsent = d.privacyConsent === 'agreed' || d.privacyConsent === 'local'
            ? d.privacyConsent : 'unknown';
        save.leaderboardAnonymous = d.leaderboardAnonymous === true;
        save.leaderboardOptOut = d.leaderboardOptOut === true;
        const rawUnlocked: string[] = Array.isArray(d.skins && d.skins.unlocked) ? d.skins.unlocked.slice() : [];
        const unlocked: string[] = [];
        for (const oldKey of rawUnlocked) {
            const k = LEGACY_SKIN_KEYS[oldKey] || oldKey;
            if (unlocked.indexOf(k) < 0) unlocked.push(k);
        }
        if (unlocked.indexOf('default') < 0) unlocked.unshift('default');
        const oldSelected = d.skins && d.skins.selected ? String(d.skins.selected) : 'default';
        save.skins = {
            unlocked,
            selected: LEGACY_SKIN_KEYS[oldSelected] || oldSelected,
        };
        if (!SKINS.some(s => s.key === save.skins.selected)) save.skins.selected = 'default';
        recoverStamina();
        return true;
    } catch (e) {
        console.warn('[save] 应用存档失败', e);
        return false;
    }
}

export function loadSave(): void {
    // 场景重载（例如清除数据后）会复用模块实例，先恢复写入许可；
    // 若主键存在但损坏，下方解析失败分支仍会重新禁止写入。
    allowPersist = true;
    const ownRaw = readRaw(SAVE_KEY);
    const candidates: { d: any; key: string }[] = [];
    let ownData: any = null;

    const parseSave = (key: string, raw: string, v2Root: boolean): void => {
        try {
            const parsed = JSON.parse(raw);
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
                backupRaw(key, raw);
                return;
            }
            const cand = v2Root ? pickLegacyAccount(parsed) : parsed;
            if (cand && typeof cand === 'object' && !Array.isArray(cand)) {
                candidates.push({ d: cand, key });
            }
        } catch (e) {
            backupRaw(key, raw);
            console.warn(`[save] ${key} 解析失败，已备份原始字符串`, e);
        }
    };

    if (ownRaw) parseSave(SAVE_KEY, ownRaw, false);
    if (ownRaw && candidates.length && candidates[candidates.length - 1].key === SAVE_KEY) {
        ownData = candidates[candidates.length - 1].d;
    }
    for (const key of LEGACY_KEYS) {
        const raw = readRaw(key);
        if (raw) parseSave(key, raw, key === LEGACY_KEYS[0]);
    }

    // 取进度最多的一份：新键为空/被空档覆盖时自动回读旧档；同分优先当前键
    let best: { d: any; key: string } | null = null;
    for (const c of candidates) {
        if (!best || progressScore(c.d) > progressScore(best.d)) best = c;
    }

    // 旧档进度更高而被选中时，自动释放的本地偏好仍以最近一次写入的主键为准：
    // 解锁到期时间与两个子开关都不能被更老的存档快照覆盖。
    if (best && best.key !== SAVE_KEY && ownData) {
        if (typeof ownData.autoUlt === 'boolean') best.d.autoUlt = ownData.autoUlt;
        if (typeof ownData.autoRage === 'boolean') best.d.autoRage = ownData.autoRage;
        const until = Number(ownData.autoCastUnlockUntil);
        if (isFinite(until)) best.d.autoCastUnlockUntil = until;
        best.d.stageProgress = mergeStageProgress(best.d.stageProgress, ownData.stageProgress);
        // 未结账目以当前主键为准；主键没有该字段时才沿用被选中的旧档
        if (ownData.stageAttempt !== undefined) best.d.stageAttempt = ownData.stageAttempt;
    }

    // 没有任何可读档：保留默认值；若主键存在却读不出来，禁止用空档覆盖
    if (!best) {
        if (ownRaw) allowPersist = false;
        return;
    }

    const migratedFrom = best.key === SAVE_KEY ? '' : best.key;
    if (!applySaveData(best.d)) {
        // 读到了内容却应用失败：禁止本次会话把默认空档写回，避免覆盖原存档
        allowPersist = false;
        return;
    }
    recoverStageAttempt();
    // 旧档觉醒返军资：即使读的是当前主键档，也立即写入，防止返点只停留在内存
    if (awakenRefundDirty) {
        awakenRefundDirty = false;
        persist();
    }
    // 旧昵称被内容安全规则替换：立即落盘，避免下次启动重复提示
    if (nicknameRepaired) {
        nicknameRepaired = false;
        persist();
    }

    if (!migratedFrom) return;
    // 旧版音量偏好单独存在 clz.audio.v1，迁移进当前存档
    {
        const prefsRaw = readRaw(LEGACY_PREFS_KEY);
        if (prefsRaw) {
            try {
                const p = JSON.parse(prefsRaw) || {};
                if (p.sfxOn === false) save.sfxOn = false;
                if (p.musicOn === false) save.musicOn = false;
                if (isFinite(Number(p.sfx))) save.sfxVol = clampVol(p.sfx);
                if (isFinite(Number(p.music))) save.musicVol = clampVol(p.music);
            } catch (e) { /* 偏好损坏时保持默认 */ }
        }
    }
    migrateLegacyManual();
    // 迁移完成立即写入新键（旧键保留不删，便于回退）
    persist();
}

// 旧手动存档位迁移到当前键
function migrateLegacyManual(): void {
    if (readRaw(MANUAL_KEY)) return;
    const raw = readRaw(LEGACY_MANUAL_KEY);
    if (!raw) return;
    try {
        const d = normalizeLegacy(JSON.parse(raw)) || {};
        const core = {
            at: Number(d.at) || Date.now(),
            totalGold: Number(d.totalGold) || 0,
            stamina: Math.max(0, Math.floor(Number(d.stamina) || 0)),
            staminaRecoverAt: Math.max(0, Math.floor(Number(d.staminaRecoverAt) || 0)),
            treasure: Math.max(0, Math.floor(Number(d.treasure) || 0)),
            lifetimeGold: Number(d.lifetimeGold) || 0,
            bestKills: Number(d.bestKills) || 0,
            totalGames: Number(d.totalGames) || 0,
            totalKills: Number(d.totalKills) || 0,
            ragedOnce: d.ragedOnce === true,
            topRuns: Array.isArray(d.topRuns) ? d.topRuns : [],
            upgrades: d.upgrades || {},
            skins: d.skins || undefined,
            nickname: typeof d.nickname === 'string' ? d.nickname : undefined,
            nicknameSource: d.nicknameSource === 'wechat' ? 'wechat' : 'default',
            wxAvatarUrl: typeof d.wxAvatarUrl === 'string' ? d.wxAvatarUrl : '',
            run: d.run || null,
            stageProgress: d.stageProgress || {},
            stageAttempt: d.stageAttempt || null,
        };
        writeRaw(MANUAL_KEY, JSON.stringify(core));
    } catch (e) { /* 旧手动档损坏则忽略 */ }
}

// 清除本机游戏进度：主档、历史、手动档和旧版迁移档都必须删除，避免重启后恢复。
// 保留玩家 ID、隐私/云端授权及榜单缓存；云端记录不在此操作中删除。
export function clearLocalGameData(): void {
    const keys = [
        SAVE_KEY, `${SAVE_KEY}__tmp`, HISTORY_KEY, MANUAL_KEY, LEGACY_MANUAL_KEY,
        ...LEGACY_KEYS, AWAKEN_REFUND_KEY,
    ];
    for (const key of keys) removeRaw(key);
    // 损坏档备份也属于本机进度，按前缀清理，避免手工恢复时重新看到旧数据。
    try {
        const storage = sys.localStorage as any;
        const length = Number(storage.length) || 0;
        const backupPrefix = `${SAVE_KEY}__backup_`;
        const backupKeys: string[] = [];
        for (let i = 0; i < length; i++) {
            const key = storage.key(i);
            if (typeof key === 'string' && key.startsWith(backupPrefix)) backupKeys.push(key);
        }
        for (const key of backupKeys) removeRaw(key);
    } catch { /* 无法枚举时至少已清除正式存档与历史 */ }
    allowPersist = false;
    pendingResume = false;
    awakenRefundPaid = null;
    awakenRefundDirty = false;
}

export function persist(): void {
    if (!allowPersist) return;
    try {
        const payload = JSON.stringify(save);
        if (readRaw(SAVE_KEY) === payload) return; // 无变化不写，历史不被同一份档刷满
        snapshotHistory(payload);
        atomicWrite(SAVE_KEY, payload);
    } catch (e) {
        console.warn('[save] persist failed', e);
    }
}

// ===== 主界面手动存档位（覆盖式，包含养成进度与续战快照）=====
export function writeManualSave(): boolean {
    try {
        snapshotHistory(JSON.stringify(save));
        return atomicWrite(MANUAL_KEY, JSON.stringify(save));
    } catch (e) {
        console.warn('[save] manual write failed', e);
        return false;
    }
}

export function readManualSave(): any | null {
    // 当前键优先；历史手动档即使主存档已迁移，也仍可直接读取并映射旧字段
    for (const key of [MANUAL_KEY, LEGACY_MANUAL_KEY]) {
        try {
            const raw = sys.localStorage.getItem(key);
            if (!raw) continue;
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return normalizeLegacy(parsed);
        } catch (e) { /* 当前手动档损坏时尝试下一份历史档 */ }
    }
    return null;
}

// touched 18:31:14
