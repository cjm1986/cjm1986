import { sys } from 'cc';
import * as GD from './GameData';
import { SKINS, sanitizeCardLevels, BOSS_CODEX, CARD_DEFS } from './GameData';
import { SKILL_DEFS, getSkillDef, skillUpgradePrice } from './Skills';
import {
    ACCOUNT_LEVEL_MAX, ACCOUNT_STAT_DEFS, AccountStatKey,
    accountLevelCost, accountStatCost, getAccountStatDef,
} from './AccountGrowth';
import { PET_DEFS, PET_MAX_LV, normalizePetSlots } from './Pets';
import { MatrixKind, MATRIX_DEFS, matrixUpgradeCost, matrixStatDef } from './MatrixGrowth';
import {
    IDLE_CAP_MS, IDLE_EFFICIENCY, IdleRates, IdleReward,
    WAVE_CHEST_SOUL_RATIO, WAVE_CHEST_SOUL_MIN, WAVE_CHEST_SOUL_MAX,
    WAVE_CHEST_SOUL_EXPECTED_PER_CLEAR,
} from './IdleGrowth';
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
    settled?: boolean; // 该局是否已在死亡时结算过（旧快照无此字段，按未结算处理）
    // 局内卡等级与待选次数：续战必须原样恢复，否则已选卡会丢失
    cards?: Record<string, number>;
    picks?: number;
    // 局内饰品：等级 + 获得顺序；itemPicks 是尚待选择的掉落次数
    items?: Record<string, number>;
    itemOrder?: string[];
    itemPicks?: number;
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
    specialKills?: number;      // 特殊怪击杀
    eliteKills?: number;        // 精英/BOSS 击杀
    rageKills?: number;         // 战意期击杀
    waveChests?: number[];      // 本局已领取的每 8 波宝箱节点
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
    /** 开始时间戳；旧档没有该字段，用于僵尸账目自愈 */
    startedAt?: number;
}

export interface DungeonAttempt {
    id: string;
    dungeonId: number;
    /** 开始时间戳；旧档没有该字段，用于僵尸账目自愈 */
    startedAt?: number;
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
    skins: { unlocked: string[]; selected: string };
    sfxOn: boolean;
    musicOn: boolean;
    sfxVol: number;
    musicVol: number;
    nickname: string;
    // 微信档案只能由微信授权接口更新，不支持本地自定义。
    nicknameSource: NicknameSource;
    wxAvatarUrl: string;
    titleKey: string; // 当前装备的称号（对应成就 key，空串为未装备）
    run: RunSnapshot | null;
    // 固定关卡进度与唯一未结尝试；关卡不进入普通局榜单，也不使用续战快照
    stageProgress: Record<string, StageProgressEntry>;
    stageAttempt: StageAttempt | null;
    // 日常副本独立进度；claimed 字段沿用旧名，现存含义为当日已消耗的挑战次数
    dungeonProgress: Record<string, StageProgressEntry>;
    dungeonAttempt: DungeonAttempt | null;
    dungeonDailyDate: string;
    dungeonDailyClaimed: Record<string, number>;
    // 2 = 每日入场次数口径；旧档的 0/1 是通关领奖次数，首次读取需重置
    dungeonDailyVersion: number;
    // 技能等级与实际军资投入；具体技能由 Skills.ts 配置，旧档缺字段按空表处理
    skillLevels: Record<string, number>;
    skillSpent: Record<string, number>;
    // 各技能自己的同名道具/技能本体；升级只允许消耗对应 key 的数量。
    skillCopies: Record<string, number>;
    // 账号等级与六项基础特训；等级只展示称号，属性等级提供永久加成
    accountLevel: number;
    accountStats: Record<AccountStatKey, number>;
    accountStatSpent: Record<string, number>;
    // 成长页关卡奖励直接发放的固定攻击/生命，独立于六项特训等级。
    growthAttackBonus: number;
    growthHpBonus: number;
    // 战魂：圣剑/战意矩阵升级与皮肤解锁共用；旧蓝红碎片已合并
    skinFragments: number;
    matrixLevels: Record<MatrixKind, Record<string, number>>;
    // 挂机累计起点与不足 1 的收益零头；0 表示尚未初始化
    idleStartedAt: number;
    idleGoldRemainder: number;
    idleTreasureRemainder: number;
    idleSoulRemainder: number;
    // 签到旧计时字段保留用于 v2 及更早存档迁移；v3 起按自然月、自然日判断。
    dailySignStartAt: number;
    dailySignDayIndex: number;
    // v3 起保存 YYYYMMDD 领取日期；旧版保存从 dailySignStartAt 起算的绝对日。
    dailySignClaimedDays: number[];
    // 0/1 为旧 epoch 日编号，2 为绝对签到日，3 为自然月日期键。
    dailySignVersion: number;
    adSkipCards: number;
    petLevels: Record<string, number>;
    // 同名宠物转化的升星材料；key 与 PET_DEFS 一致
    petCopies: Record<string, number>;
    // 宠物为 4 个自由上阵槽；技能槽仍为 5 个。null 表示空槽。
    petSlots: (string | null)[];
    skillSlots: (string | null)[];
    // 免费抽奖：每 2 小时恢复 1 次，最多 5 次；0 表示已满或尚未开始计时
    gachaFreeCharges: number;
    gachaFreeRecoverAt: number;
    // 财宝商店：日期键 YYYY-MM-DD；记录当日每个商品已购次数，跨天清零
    shopDate: string;
    shopPurchases: Record<string, number>;
    // 技能图鉴：每张局内卡的历史最高等级，结算时写入
    cardsBest: Record<string, number>;
    // BOSS 图鉴：key=tier_eliteKey；first 表示首杀军资已发放，kills 为累计击杀
    bossCodex: Record<string, { kills: number; first: boolean }>;
    // ===== 主线通关奖励 =====
    // v2 起按关卡记录领取状态；旧成就统计与档位序号不再使用。
    achvVersion: number;
    // key=stage_<关卡号>，value=true 表示该关奖励已领取。
    achvClaimed: Record<string, boolean>;
    // 旧成就兑换权益仅保留「开局多一张卡」，供 Battle 读取。
    achvOwned: Record<string, boolean>;
    // 旧版游玩时间字段保留给历史存档结构。
    playSeconds: number;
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
    '碎链者': 'chainbreaker',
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

// 存档异常提示：直接回调 UI（主界面/战斗/结算任意一层）；未注册时静默丢弃
let saveNoticeHandler: ((msg: string) => void) | null = null;

export function setSaveNoticeHandler(fn: ((msg: string) => void) | null): void {
    saveNoticeHandler = fn;
}

function notifySaveIssue(msg: string): void {
    if (msg && saveNoticeHandler) saveNoticeHandler(msg);
}

function readRaw(key: string): string | null {
    try { return sys.localStorage.getItem(key); } catch { return null; }
}

// 返回是否真的写入成功：配额满/隐私模式下 setItem 会抛异常，必须让上层感知
function writeRaw(key: string, value: string): boolean {
    try { sys.localStorage.setItem(key, value); return true; } catch { return false; }
}

function removeRaw(key: string): void {
    try { sys.localStorage.removeItem(key); } catch { /* 忽略 */ }
}

// 原子写入：先写临时键并回读校验，再覆盖正式键，避免留下写一半的残档
function atomicWrite(key: string, value: string): boolean {
    const tmp = `${key}__tmp`;
    if (!writeRaw(tmp, value)) return false;
    if (readRaw(tmp) !== value) { removeRaw(tmp); return false; }
    if (!writeRaw(key, value)) { removeRaw(tmp); return false; }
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
    recoverDungeonAttempt();
    persist();
    nicknameRepaired = false;
    return true;
}

// 损坏的原始档先原样备份，绝不直接丢弃
const BACKUP_KEEP = 2;

// 列出某个存档键的损坏备份，按时间从新到旧（备份键格式：`${key}__backup_${时间戳}`）
function listBackupKeys(key: string): string[] {
    const prefix = `${key}__backup_`;
    const found: { key: string; at: number }[] = [];
    try {
        const storage = sys.localStorage as any;
        const length = Number(storage.length) || 0;
        for (let i = 0; i < length; i++) {
            const name = storage.key(i);
            if (typeof name !== 'string' || !name.startsWith(prefix)) continue;
            found.push({ key: name, at: Number(name.slice(prefix.length)) || 0 });
        }
    } catch { return []; }
    found.sort((a, b) => b.at - a.at);
    return found.map(e => e.key);
}

// 滚动清理损坏备份：只保留最新的 keep 份，避免坏档反复启动把配额吃满
function pruneSaveBackups(keep = BACKUP_KEEP): void {
    for (const key of [SAVE_KEY, ...LEGACY_KEYS]) {
        const keys = listBackupKeys(key);
        for (let i = Math.max(0, keep); i < keys.length; i++) removeRaw(keys[i]);
    }
}

function backupRaw(key: string, raw: string): void {
    try { sys.localStorage.setItem(`${key}__backup_${Date.now()}`, raw); } catch { /* 忽略 */ }
    pruneSaveBackups();
}

// 读档全线失败时的抢救顺序：损坏备份（新→旧） → 进度历史（新→旧）
// 返回恢复来源的说明；空串表示没有任何可恢复的存档。
function tryRestoreSalvage(): string {
    for (const key of [SAVE_KEY, ...LEGACY_KEYS]) {
        for (const backupKey of listBackupKeys(key)) {
            const raw = readRaw(backupKey);
            if (!raw) continue;
            try {
                const parsed = JSON.parse(raw);
                const d = key === LEGACY_KEYS[0] ? pickLegacyAccount(parsed) : parsed;
                if (d && typeof d === 'object' && !Array.isArray(d) && applySaveData(d)) {
                    return '最近的损坏备份';
                }
            } catch { /* 这份也损坏了，换下一份 */ }
        }
    }
    for (const entry of readSaveHistory()) {
        try {
            const d = JSON.parse(entry.json);
            if (d && typeof d === 'object' && !Array.isArray(d) && applySaveData(d)) {
                return '进度历史';
            }
        } catch { /* 跳过损坏条目 */ }
    }
    return '';
}

function progressScore(d: any): number {
    if (!d || typeof d !== 'object') return 0;
    const n = (v: any) => (isFinite(Number(v)) ? Number(v) : 0);
    // 养成总量：宠物 / 技能 / 矩阵 / 账号特训等级（嵌套表按层累加）
    const levels = (obj: any): number => {
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return 0;
        let total = 0;
        for (const k of Object.keys(obj)) {
            const v = obj[k];
            total += v && typeof v === 'object' ? levels(v) : n(v);
        }
        return total;
    };
    const clearedStages = Object.keys(d.stageProgress || {}).reduce((sum, k) => {
        const entry = d.stageProgress[k];
        return sum + (entry && entry.cleared === true ? 1 : 0);
    }, 0);
    // 续战快照的难度/存活同样计入进度，避免旧键养成数值更高时把高难度续战档判为「更低」
    const runScore = d.run && d.run.active
        ? (() => { const r = readRunRecord(d.run.record ?? d.run); return r.diff * 1000 + r.time; })() : 0;
    // 当前版本的实际进度（通关数）权重最高，确保新档不会被旧 H5 档的统计字段压过；
    // 财宝/战魂/宠物/技能/矩阵/特训也要计分，否则迁移时可能用旧档覆盖新档。
    return n(d.lifetimeGold) + n(d.totalKills) * 3 + n(d.totalGames) * 10
        + Math.max(n(d.bestKills), n(d.bestBricks)) * 2 + runScore
        + (Array.isArray(d.skins && d.skins.unlocked) ? d.skins.unlocked.length * 5 : 0)
        + clearedStages * 2000 + n(d.treasure) * 5 + n(d.skinFragments) * 5
        + (levels(d.petLevels) + levels(d.skillLevels) + levels(d.matrixLevels)
            + levels(d.accountStats)) * 400;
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

function sanitizePetCopies(raw: any): Record<string, number> {
    const out: Record<string, number> = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    for (const pet of PET_DEFS) {
        const count = nonNegativeInt(raw[pet.key]);
        if (count > 0) out[pet.key] = count;
    }
    return out;
}

function sanitizeSkillCopies(raw: any): Record<string, number> {
    const out: Record<string, number> = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    for (const skill of SKILL_DEFS) {
        const count = nonNegativeInt(raw[skill.key]);
        if (count > 0) out[skill.key] = count;
    }
    return out;
}

function sanitizeSlots(raw: any, validKeys: string[]): (string | null)[] {
    const out: (string | null)[] = [null, null, null, null, null];
    if (!Array.isArray(raw)) return out;
    for (let i = 0; i < 5 && i < raw.length; i++) {
        const v = raw[i];
        // 同一 key 只保留第一个槽位，脏档不能让同一张卡开局多吃一次装配等级
        if (typeof v === 'string' && v && validKeys.indexOf(v) >= 0 && out.indexOf(v) < 0) out[i] = v;
    }
    return out;
}

function allPetKeys(): string[] { return PET_DEFS.map(p => p.key); }
function allSkillKeys(): string[] {
    // 技能精通与局内卡共用五个装配槽；基础特训本身不占槽。
    return SKILL_DEFS.map(d => d.key).concat(GD.CARD_DEFS.map(d => d.key));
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
    const out = sanitizeCardLevels(raw);
    // cardsBest 同时承载技能页图鉴；已下架旧卡只保留历史等级，不进入卡池与图鉴。
    if (!raw || typeof raw !== 'object') return out;
    for (const def of GD.ARCHIVED_CARD_DEFS) {
        const value = Number(raw[def.key]);
        if (!isFinite(value)) continue;
        const lv = Math.max(0, Math.min(def.maxLv, Math.floor(value)));
        if (lv > 0) out[def.key] = lv;
    }
    return out;
}

// 续战快照按局内卡原上限清洗。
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
        settled: raw.settled === true,
        // 旧快照没有卡字段时保持 undefined，恢复时才能走开局折算
        cards: raw.cards && typeof raw.cards === 'object'
            ? sanitizeCardLevels(raw.cards, runCardMax) : undefined,
        picks: Math.max(0, Math.min(50, Math.floor(Number(raw.picks) || 0))),
        items: items.levels,
        itemOrder: items.order,
        itemPicks: Math.max(0, Math.min(20, Math.floor(Number(raw.itemPicks) || 0))),
        speed: normSpeed(raw.speed),
        // 成就判定事实：旧快照缺字段按 0 / false 处理，不误判
        chestsOpened: Math.max(0, Math.floor(Number(raw.chestsOpened) || 0)),
        reviveUsed: Math.max(0, Math.floor(Number(raw.reviveUsed) || 0)),
        adReviveUsed: raw.adReviveUsed === true,
        adReviveBossKill: raw.adReviveBossKill === true,
        lowHpBossKill: raw.lowHpBossKill === true,
        timeCredited: Math.max(0, Math.floor(Number(raw.timeCredited) || 0)),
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
        startedAt: Math.max(0, Math.floor(Number(raw.startedAt) || 0)),
    };
}

function sanitizeDungeonProgress(raw: any): Record<string, StageProgressEntry> {
    const out: Record<string, StageProgressEntry> = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    for (const def of GD.DUNGEON_DEFS) {
        const entry = raw[String(def.id)];
        if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
            out[String(def.id)] = sanitizeStageProgressEntry(entry, def.waves.length);
        }
    }
    return out;
}

function sanitizeDungeonAttempt(raw: any): DungeonAttempt | null {
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) return null;
    const dungeonId = Number(raw.dungeonId);
    const def = GD.getDungeonDef(dungeonId);
    if (!def || !GD.isDungeonKindEnabled(def.kind)) return null;
    return { id: raw.id, dungeonId, startedAt: Math.max(0, Math.floor(Number(raw.startedAt) || 0)) };
}

function sanitizeDungeonDailyClaimed(raw: any): Record<string, number> {
    const out: Record<string, number> = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    for (const kind of GD.DUNGEON_KIND_ORDER) {
        out[kind] = Math.max(0, Math.min(GD.DUNGEON_DAILY_ATTEMPT_LIMIT,
            nonNegativeInt(raw[kind])));
    }
    return out;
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

// 技能图鉴：把本局卡等级并入历史最高（只升不降），由结算调用
export function recordCardsBest(cards: Record<string, number> | undefined): void {
    if (!cards) return;
    const clean = sanitizeCardLevels(cards);
    for (const key of Object.keys(clean)) {
        save.cardsBest[key] = Math.max(save.cardsBest[key] || 0, clean[key]);
    }
}

export const STAMINA_MAX = 100;
export const STAMINA_COST_PER_RUN = 5;
// 临时测试：始终保持满体力；正式调整体力节奏时改为 false 即可恢复原有消耗/恢复
const TEST_INFINITE_STAMINA = true;
export const STAMINA_RECOVER_MS = 6 * 60 * 1000;
export const TREASURE_FIRST_CLEAR = 20;
export const TREASURE_REPEAT_CLEAR = 5;

export function recoverStamina(now = Date.now()): boolean {
    if (TEST_INFINITE_STAMINA && save.stamina < STAMINA_MAX) {
        save.stamina = STAMINA_MAX;
        save.staminaRecoverAt = 0;
        return true;
    }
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
export function spendStaminaAmount(amount: number, now = Date.now()): boolean {
    recoverStamina(now);
    const cost = Math.max(0, Math.floor(amount));
    if (save.stamina < cost) return false;
    save.stamina -= cost;
    if (cost > 0 && !save.staminaRecoverAt) save.staminaRecoverAt = now + STAMINA_RECOVER_MS;
    persist();
    return true;
}

export function spendStaminaForRun(now = Date.now()): boolean {
    return spendStaminaAmount(STAMINA_COST_PER_RUN, now);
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
    skins: { unlocked: ['default'], selected: 'default' },
    sfxOn: true,
    musicOn: true,
    sfxVol: 1,
    musicVol: 0.4,
    nickname: '',
    nicknameSource: 'default',
    wxAvatarUrl: '',
    titleKey: '',
    run: null,
    stageProgress: {},
    stageAttempt: null,
    dungeonProgress: {},
    dungeonAttempt: null,
    dungeonDailyDate: '',
    dungeonDailyClaimed: {},
    dungeonDailyVersion: 2,
    skillLevels: {},
    skillSpent: {},
    skillCopies: {},
    accountLevel: 1,
    accountStats: defaultAccountStats(),
    accountStatSpent: {},
    growthAttackBonus: 0,
    growthHpBonus: 0,
    skinFragments: 0,
    matrixLevels: defaultMatrixLevels(),
    idleStartedAt: 0,
    idleGoldRemainder: 0,
    idleTreasureRemainder: 0,
    idleSoulRemainder: 0,
    dailySignStartAt: 0,
    dailySignDayIndex: 0,
    dailySignClaimedDays: [],
    dailySignVersion: 3,
    adSkipCards: 0,
    petLevels: {},
    petCopies: {},
    petSlots: [null, null, null, null],
    skillSlots: [null, null, null, null, null],
    gachaFreeCharges: 5,
    gachaFreeRecoverAt: 0,
    shopDate: '',
    shopPurchases: {},
    cardsBest: {},
    bossCodex: {},
    achvVersion: 2,
    achvClaimed: {},
    achvOwned: {},
    playSeconds: 0,
    privacyConsent: 'unknown',
    leaderboardAnonymous: false,
    leaderboardOptOut: false,
};

// 出厂默认值快照：清数据 / 首次进入时用它就地重置 save 对象。
// 必须是 JSON 快照（不是引用），否则后续读写会把默认值一起改掉。
const SAVE_DEFAULTS_JSON = JSON.stringify(save);

// 就地重置（保持 save 引用不变：其他模块都持有同一个对象）
export function resetSaveToDefaults(): void {
    const fresh = JSON.parse(SAVE_DEFAULTS_JSON) as Record<string, unknown>;
    for (const key of Object.keys(save)) delete (save as unknown as Record<string, unknown>)[key];
    Object.assign(save, fresh);
}

export type SkillUpgradeFailure = 'invalid' | 'max' | 'poor';

export type SkillUpgradeResult = {
    ok: boolean;
    key: string;
    level: number;
    /** 本次消耗的同名技能道具数量 */
    cost: number;
    reason?: SkillUpgradeFailure;
    /** 同名技能道具不足时的差额；其他失败为 0 */
    shortage: number;
};

export function getSkillCopies(key: string): number {
    if (!getSkillDef(key)) return 0;
    return Math.max(0, Math.floor(Number(save.skillCopies?.[key]) || 0));
}

export function getTotalSkillCopies(): number {
    return SKILL_DEFS.reduce((sum, def) => sum + getSkillCopies(def.key), 0);
}

// 发放某个技能自己的同名道具；返回实际入库数量。
export function grantSkillCopies(key: string, amount: number): number {
    if (!getSkillDef(key)) return 0;
    const count = Math.max(0, Math.floor(Number(amount) || 0));
    if (count <= 0) return 0;
    if (!save.skillCopies) save.skillCopies = {};
    save.skillCopies[key] = getSkillCopies(key) + count;
    return count;
}

// 副本/奖励未指定技能时，从尚未满级的技能中随机发一种同名道具。
export function grantRandomSkillCopies(amount: number): { key: string; name: string; amount: number } | null {
    const count = Math.max(0, Math.floor(Number(amount) || 0));
    if (count <= 0) return null;
    const pool = SKILL_DEFS.filter(def => getSkillLevel(def.key) < def.maxLv);
    const candidates = pool.length > 0 ? pool : SKILL_DEFS;
    if (candidates.length === 0) return null;
    const def = candidates[Math.floor(Math.random() * candidates.length)];
    grantSkillCopies(def.key, count);
    return { key: def.key, name: def.name, amount: count };
}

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

// 技能研习的唯一事务入口：只消耗该技能自己的同名道具，不消耗军资或其他技能材料。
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
    const copies = getSkillCopies(key);
    if (copies < cost) {
        return {
            ok: false, key, level: lv, cost, reason: 'poor',
            shortage: Math.max(0, cost - copies),
        };
    }

    save.skillCopies[key] = copies - cost;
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

// 当前阶段所有宠物与技能默认解锁（至少 1 级）；后续运营需要时再调整此处。
export function unlockAllPetsAndSkills(): void {
    if (!save.petLevels) save.petLevels = {};
    if (!save.skillLevels) save.skillLevels = {};
    for (const pet of PET_DEFS) {
        if ((Math.floor(Number(save.petLevels[pet.key]) || 0)) < 1) save.petLevels[pet.key] = 1;
    }
    for (const def of SKILL_DEFS) {
        if ((Math.floor(Number(save.skillLevels[def.key]) || 0)) < 1) save.skillLevels[def.key] = 1;
    }
}

export function getPetLevel(key: string): number {
    if (!PET_DEFS.some(pet => pet.key === key)) return 0;
    const lv = Math.floor(Number(save.petLevels[key]) || 0);
    return Math.max(0, Math.min(PET_MAX_LV, lv));
}

export function getPetCopies(key: string): number {
    if (!PET_DEFS.some(pet => pet.key === key)) return 0;
    return Math.max(0, Math.floor(Number(save.petCopies[key]) || 0));
}

// 已解锁宠物升星只消耗同名宠物；0 级宠物由首次副本掉落直接解锁。
export function getPetUpgradeCost(key: string): number | null {
    if (!PET_DEFS.some(pet => pet.key === key)) return null;
    const lv = getPetLevel(key);
    if (lv <= 0 || lv >= PET_MAX_LV) return null;
    return 1 + Math.floor((lv - 1) / 4);
}

export function upgradePet(key: string): AccountUpgradeResult {
    const lv = getPetLevel(key);
    const cost = getPetUpgradeCost(key);
    if (lv <= 0) {
        return { ok: false, level: 0, cost: 0, reason: 'invalid', shortage: 0 };
    }
    if (cost === null) {
        return { ok: false, level: lv, cost: 0, reason: 'max', shortage: 0 };
    }
    const copies = getPetCopies(key);
    if (copies < cost) {
        return { ok: false, level: lv, cost, reason: 'poor', shortage: cost - copies };
    }
    save.petCopies[key] = copies - cost;
    save.petLevels[key] = lv + 1;
    persist();
    return { ok: true, level: lv + 1, cost, shortage: 0 };
}

export const GACHA_SINGLE_COST = 10;
export const GACHA_TEN_COST = 90;
export const GACHA_FREE_MAX = 5;
export const GACHA_FREE_RECOVER_MS = 2 * 60 * 60 * 1000;
// 奖池全部满级后，每次抽取按等值战魂补偿。
export const GACHA_FALLBACK_FRAGMENTS = 5;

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

export type GachaRewardKind = 'pet' | 'skill' | 'fragment';

export interface GachaRewardItem {
    kind: GachaRewardKind;
    key: string;
    name: string;
    /** 实际获得数量；宠物首次解锁时 amount=1 且 unlocked=true */
    amount: number;
    unlocked: boolean;
}

export interface GachaDrawResult {
    ok: boolean;
    reason?: 'invalid' | 'poor' | 'cooldown';
    draws: number;
    cost: number;
    shortage: number;
    remainSec?: number;
    free: boolean;
    rewards: GachaRewardItem[];
}

function failedGacha(reason: 'invalid' | 'poor' | 'cooldown', draws: number, cost: number,
    free: boolean, shortage = 0, remainSec?: number): GachaDrawResult {
    return {
        ok: false, reason, draws, cost, shortage, remainSec, free, rewards: [],
    };
}

// 单次抽取：50% 宠物 / 50% 技能；宠物优先补齐未解锁，其次随机已解锁未满星；
// 对应池全部满级时改为发放战魂，保证每次抽取都有实际收益。
function rollSingleGachaReward(): GachaRewardItem {
    const skillPool = SKILL_DEFS.filter(def => getSkillLevel(def.key) < def.maxLv);
    const lockedPets = PET_DEFS.filter(pet => getPetLevel(pet.key) <= 0);
    const starPets = PET_DEFS.filter(pet => {
        const lv = getPetLevel(pet.key);
        return lv > 0 && lv < PET_MAX_LV;
    });
    const petPool = lockedPets.length > 0 ? lockedPets : starPets;
    const pickPet = petPool.length > 0 && (skillPool.length === 0 || Math.random() < 0.5);
    if (pickPet) {
        const pet = petPool[Math.floor(Math.random() * petPool.length)];
        if (getPetLevel(pet.key) <= 0) {
            save.petLevels[pet.key] = 1;
            return { kind: 'pet', key: pet.key, name: pet.name, amount: 1, unlocked: true };
        }
        if (!save.petCopies) save.petCopies = {};
        save.petCopies[pet.key] = getPetCopies(pet.key) + 1;
        return { kind: 'pet', key: pet.key, name: pet.name, amount: 1, unlocked: false };
    }
    if (skillPool.length > 0) {
        const def = skillPool[Math.floor(Math.random() * skillPool.length)];
        if (!save.skillCopies) save.skillCopies = {};
        save.skillCopies[def.key] = getSkillCopies(def.key) + 1;
        return { kind: 'skill', key: def.key, name: def.name, amount: 1, unlocked: false };
    }
    save.skinFragments += GACHA_FALLBACK_FRAGMENTS;
    return {
        kind: 'fragment', key: 'skinFragments', name: '战魂',
        amount: GACHA_FALLBACK_FRAGMENTS, unlocked: false,
    };
}

function mergeGachaRewards(items: GachaRewardItem[]): GachaRewardItem[] {
    const out: GachaRewardItem[] = [];
    for (const item of items) {
        const found = out.find(r => r.kind === item.kind && r.key === item.key);
        if (found) {
            found.amount += item.amount;
            found.unlocked = found.unlocked || item.unlocked;
        } else {
            out.push({ ...item });
        }
    }
    return out;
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
    const rolled: GachaRewardItem[] = [];
    for (let i = 0; i < draws; i++) rolled.push(rollSingleGachaReward());
    persist();
    return { ok: true, draws, cost, shortage: 0, free, rewards: mergeGachaRewards(rolled) };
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

// 副本/活动统一发放战魂；kind 仅保留旧调用签名，不再区分蓝红余额。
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
    if (!def) return { stageId: 0, goldPerMin: 0, treasurePerMin: 0, soulPerMin: 0 };
    const minutes = Math.max(1, def.durationSec / 60);
    return {
        stageId: def.id,
        goldPerMin: def.repeatGold / minutes * IDLE_EFFICIENCY,
        treasurePerMin: TREASURE_REPEAT_CLEAR / minutes * IDLE_EFFICIENCY,
        soulPerMin: WAVE_CHEST_SOUL_EXPECTED_PER_CLEAR / minutes * IDLE_EFFICIENCY,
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
    const soulRaw = save.idleSoulRemainder + rates.soulPerMin * minutes;
    const gold = Math.floor(goldRaw);
    const treasure = Math.floor(treasureRaw);
    const soul = Math.floor(soulRaw);
    return {
        ms,
        hours: ms / 3600000,
        gold,
        treasure,
        soul,
        goldRemainder: goldRaw - gold,
        treasureRemainder: treasureRaw - treasure,
        soulRemainder: soulRaw - soul,
        capped: elapsed >= IDLE_CAP_MS,
    };
}

export function getIdleStatus(now = Date.now()): IdleStatus {
    if (!save.idleStartedAt) {
        save.idleStartedAt = now;
        save.idleGoldRemainder = 0;
        save.idleTreasureRemainder = 0;
        save.idleSoulRemainder = 0;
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
    save.skinFragments += r.soul;
    save.idleGoldRemainder = r.goldRemainder;
    save.idleTreasureRemainder = r.treasureRemainder;
    save.idleSoulRemainder = r.soulRemainder;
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

// 每 8 波宝箱：只给一种奖励，数量随机；由战斗内的本局已领集合防重复。
export function rollStageWaveChest(wave: number): StageWaveChestReward {
    const roll = Math.random();
    if (roll < 1 - WAVE_CHEST_SOUL_RATIO) {
        const amount = 5 + Math.floor(Math.random() * 11);
        save.treasure += amount;
        persist();
        return { wave, kind: 'treasure', amount };
    }
    const amount = WAVE_CHEST_SOUL_MIN
        + Math.floor(Math.random() * (WAVE_CHEST_SOUL_MAX - WAVE_CHEST_SOUL_MIN + 1));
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

// ===== 签到：按本机自然月展示，重点日期发放宠物/技能养成道具 =====
export const SIGN_DAY_MS = 24 * 60 * 60 * 1000;

export type SignRewardKind = 'treasure' | 'pet' | 'skill';

export interface SignReward {
    kind: SignRewardKind;
    amount: number;
}

// 普通日避开整齐的等差数列；每进入下一周，财宝档位小幅提高。
export const SIGN_TREASURE = [20, 35, 25, 45, 30, 55, 40];
export const SIGN_WEEK_TREASURE_STEP = 5;

// 7/21 日发宠物同名升星材料，14/28 日发随机技能的同名研习道具。
export const SIGN_IMPORTANT_REWARDS: Record<number, SignReward> = {
    7: { kind: 'pet', amount: 1 },
    14: { kind: 'skill', amount: 1 },
    21: { kind: 'pet', amount: 1 },
    28: { kind: 'skill', amount: 1 },
};

export function getSignReward(day: number): SignReward {
    const important = SIGN_IMPORTANT_REWARDS[day];
    if (important) return { ...important };
    const safeDay = Math.max(1, Math.floor(day) || 1);
    const week = Math.floor((safeDay - 1) / 7);
    const index = (safeDay - 1) % 7;
    const base = SIGN_TREASURE[index % SIGN_TREASURE.length];
    return { kind: 'treasure', amount: base + week * SIGN_WEEK_TREASURE_STEP };
}

// 首次进入时写入旧版计时起点；月签到只在迁移旧记录时使用。
function ensureSignClock(nowMs = Date.now()): void {
    const hadStart = Number(save.dailySignStartAt) > 0;
    if (!hadStart) {
        save.dailySignStartAt = nowMs;
        // 保留更早存档已写入的领取编号；全新存档才从“昨天”开始。
        if (!(save.dailySignDayIndex > 0)) {
            save.dailySignDayIndex = Math.floor(nowMs / SIGN_DAY_MS) - 1;
        }
    }
    if (!Array.isArray(save.dailySignClaimedDays)) save.dailySignClaimedDays = [];
    let dirty = !hadStart;
    // 兼容仅存过 epoch 日编号的旧签到：只迁移一次，且只补记当前 UTC 日的领取状态。
    if (save.dailySignVersion < 2) {
        const dayAbs = signDayAbs(save.dailySignStartAt, nowMs);
        const epochDay = Math.floor(nowMs / SIGN_DAY_MS);
        if (save.dailySignDayIndex >= epochDay
            && !save.dailySignClaimedDays.includes(dayAbs)) {
            save.dailySignClaimedDays.push(dayAbs);
            save.dailySignClaimedDays.sort((a, b) => a - b);
        }
        save.dailySignVersion = 2;
        dirty = true;
    }
    if (dirty) persist();
}

// 旧版绝对签到日：从计时起点开始每 24 小时一天，与自然日无关。
function signDayAbs(start: number, nowMs: number): number {
    return Math.max(0, Math.floor((nowMs - start) / SIGN_DAY_MS));
}

// 月签到使用 YYYYMMDD 作为领取记录键，跨月后旧记录仍保留在存档中。
function signDateKey(date: Date): number {
    return date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate();
}

function daysInSignMonth(year: number, month: number): number {
    return new Date(year, month, 0).getDate();
}

// v3 起改为自然月日期键；旧绝对日只在首次读取时转换一次。
function ensureMonthlySign(nowMs: number): void {
    ensureSignClock(nowMs);
    if (save.dailySignVersion >= 3) return;
    const now = new Date(nowMs);
    const start = save.dailySignStartAt;
    const currentAbs = signDayAbs(start, nowMs);
    const migrated = new Set<number>();
    for (const dayAbs of save.dailySignClaimedDays) {
        if (!Number.isFinite(dayAbs) || dayAbs < 0 || dayAbs > currentAbs) continue;
        // 当前绝对日可能尚未结束；既然已有领取记录，就归入今天，避免更新后重复领取。
        // 历史日期无法还原具体领取时刻，按该 24 小时区间开始时的自然日归档，仅供月历展示。
        const date = dayAbs === currentAbs
            ? now
            : new Date(start + dayAbs * SIGN_DAY_MS);
        migrated.add(signDateKey(date));
    }
    save.dailySignClaimedDays = Array.from(migrated).sort((a, b) => a - b);
    save.dailySignVersion = 3;
    persist();
}

export interface DailySignStatus {
    year: number;
    // 1~12
    month: number;
    daysInMonth: number;
    todayDay: number;
    // 本月已领取的日期（1~31），漏领日期不会被包含。
    claimedDays: number[];
    claimedToday: boolean;
    reward: SignReward;
    nextInMs: number;
}

export interface SignClaimResult {
    ok: boolean;
    reason?: 'claimed';
    reward: SignReward;
    /** 实际发放的宠物/技能名称；满级补偿时说明去向。 */
    itemName?: string;
    fragments?: number;
}

export function getDailySignStatus(nowMs = Date.now()): DailySignStatus {
    ensureMonthlySign(nowMs);
    const now = new Date(nowMs);
    const year = now.getFullYear();
    const month = now.getMonth() + 1;
    const todayDay = now.getDate();
    const daysInMonth = daysInSignMonth(year, month);
    const monthPrefix = year * 100 + month;
    const claimedDays = save.dailySignClaimedDays
        .filter(key => Math.floor(key / 100) === monthPrefix)
        .map(key => key % 100)
        .filter(day => day >= 1 && day <= daysInMonth)
        .sort((a, b) => a - b);
    const tomorrow = new Date(year, month - 1, todayDay + 1).getTime();
    return {
        year,
        month,
        daysInMonth,
        todayDay,
        claimedDays,
        claimedToday: claimedDays.includes(todayDay),
        reward: getSignReward(todayDay),
        nextInMs: Math.max(0, tomorrow - nowMs),
    };
}

// 每个自然日只能领一次；重点日的宠物/技能奖励直接进入对应养成材料库存。
export function claimDailySign(nowMs = Date.now()): SignClaimResult {
    const status = getDailySignStatus(nowMs);
    const reward = status.reward;
    if (status.claimedToday) return { ok: false, reason: 'claimed', reward };
    ensureSignClock(nowMs);
    let itemName: string | undefined;
    let fragments = 0;
    if (reward.kind === 'treasure') {
        save.treasure += reward.amount;
    } else if (reward.kind === 'skill') {
        const granted = grantRandomSkillCopies(reward.amount);
        if (granted) itemName = granted.name;
        else {
            fragments = reward.amount * GACHA_FALLBACK_FRAGMENTS;
            save.skinFragments += fragments;
            itemName = '技能已满级';
        }
    } else {
        const pool = PET_DEFS.filter(pet => getPetLevel(pet.key) > 0 && getPetLevel(pet.key) < PET_MAX_LV);
        if (pool.length > 0) {
            const pet = pool[Math.floor(Math.random() * pool.length)];
            if (!save.petCopies) save.petCopies = {};
            save.petCopies[pet.key] = getPetCopies(pet.key) + reward.amount;
            itemName = pet.name;
        } else {
            fragments = reward.amount * GACHA_FALLBACK_FRAGMENTS;
            save.skinFragments += fragments;
            itemName = '宠物已满星';
        }
    }
    save.dailySignClaimedDays.push(signDateKey(new Date(nowMs)));
    save.dailySignClaimedDays = Array.from(new Set(save.dailySignClaimedDays)).sort((a, b) => a - b);
    save.dailySignDayIndex = Math.max(save.dailySignDayIndex, Math.floor(nowMs / SIGN_DAY_MS));
    persist();
    return { ok: true, reward, itemName, fragments };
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

export function getShopStatus(now = new Date(), _category: ShopCategory = 'supply'): ShopStatus {
    const date = refreshShop(now);
    return {
        date,
        treasure: save.treasure,
        refreshCost: SHOP_REFRESH_COST,
        items: SHOP_ITEMS.map(def => {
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
    if (!def) return { ok: false, reason: 'invalid' };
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
    } else if (def.kind === 'skinFragments') {
        save.skinFragments += def.amount;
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
    { ok: false; reason: 'invalid' | 'locked' | 'busy' } {
    const def = GD.getStageDef(id);
    if (!def) return { ok: false, reason: 'invalid' };
    if (!isStageUnlocked(id)) return { ok: false, reason: 'locked' };
    // 异常退出留下的僵尸账目先自愈，避免永久 busy
    dropZombieAttempts();
    if (save.stageAttempt) return { ok: false, reason: 'busy' };
    const progress = getStageProgress(id);
    // 挑战门票已取消：新关卡尝试不再消耗军资，仅由出征流程扣除体力。
    const paid = 0;
    const attempt: StageAttempt = {
        id: `stage-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
        stageId: id,
        paid,
        free: true,
        startedAt: Date.now(),
    };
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
    paid: number;
    refund: number;
    gold: number;
    /** 旧版局内金币转化已停用，始终为 0。 */
    runGold: number;
    treasure: number;
    achv: number;
    net: number;
    progress?: StageProgressEntry;
}

export function settleStageAttempt(attemptId: string, won: boolean, timeSec: number, wave = 0,
    _legacyRunGoldAmount = 0): StageSettlement | null {
    const attempt = save.stageAttempt;
    if (!attempt || attempt.id !== attemptId) return null;
    const def = GD.getStageDef(attempt.stageId)!;
    const progress = getStageProgress(attempt.stageId);
    const firstClear = won && !progress.cleared;
    progress.bestWave = Math.max(progress.bestWave,
        Math.min(def.waves.length, nonNegativeInt(wave) || (won ? def.waves.length : 0)));
    const refund = won ? 0 : Math.floor(attempt.paid * 0.3);
    const gold = won ? (firstClear ? def.firstGold : def.repeatGold) : 0;
    // 局内金币产出已移除，旧参数只保留调用兼容，不再转化或追加永久军资。
    const runGold = 0;
    const treasure = won ? treasureRewardForStage(firstClear) : 0;
    if (won) save.treasure += treasure;
    // 关卡结算结构保留 achv 字段以兼容旧战报；新版成就不再产出成就点。
    const achv = 0;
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
    } else {
        save.totalGold += refund;
    }
    save.stageAttempt = null;
    persist();
    return {
        stageId: attempt.stageId,
        won,
        firstClear,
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

// ===== 日常副本：独立进度、每日战利品次数与唯一未结尝试 =====
export interface DungeonDailyStatus {
    date: string;
    limit: number;
    used: number;
    remaining: number;
}

export function getDungeonDailyStatus(kind: GD.DungeonKind, now = new Date()): DungeonDailyStatus {
    const date = todayKey(now);
    // 旧版本该字段表示通关领奖次数；改为入场消耗口径时重置一次，避免误吞挑战次数。
    if (save.dungeonDailyVersion < 2) {
        save.dungeonDailyVersion = 2;
        save.dungeonDailyDate = date;
        save.dungeonDailyClaimed = {};
        for (const k of GD.DUNGEON_KIND_ORDER) save.dungeonDailyClaimed[k] = 0;
        persist();
    }
    if (save.dungeonDailyDate !== date) {
        save.dungeonDailyDate = date;
        save.dungeonDailyClaimed = {};
        for (const k of GD.DUNGEON_KIND_ORDER) save.dungeonDailyClaimed[k] = 0;
        persist();
    }
    const used = Math.max(0, Math.min(GD.DUNGEON_DAILY_ATTEMPT_LIMIT,
        Math.floor(Number(save.dungeonDailyClaimed[kind]) || 0)));
    save.dungeonDailyClaimed[kind] = used;
    return {
        date,
        limit: GD.DUNGEON_DAILY_ATTEMPT_LIMIT,
        used,
        remaining: Math.max(0, GD.DUNGEON_DAILY_ATTEMPT_LIMIT - used),
    };
}

// 临时测试：技能副本三档全部开放；正式恢复主线门槛时改为 false。
export const TEST_ALL_SKILL_DUNGEONS_OPEN = true;

export function isDungeonUnlocked(def: GD.DungeonDef): boolean {
    if (TEST_ALL_SKILL_DUNGEONS_OPEN && def.kind === 'skill') return true;
    return def.unlockStage <= 0 || getStageProgress(def.unlockStage).cleared;
}

export function getDungeonProgress(id: number): StageProgressEntry {
    const def = GD.getDungeonDef(id);
    if (!def) return { cleared: false, attempts: 0, clears: 0, bestTimeSec: 0, bestWave: 0 };
    return save.dungeonProgress[String(id)]
        || { cleared: false, attempts: 0, clears: 0, bestTimeSec: 0, bestWave: 0 };
}

export function beginDungeonAttempt(id: number):
    { ok: true; attempt: DungeonAttempt; def: GD.DungeonDef; dailyRemaining: number } |
    { ok: false; reason: 'invalid' | 'locked' | 'busy' | 'exhausted' } {
    const def = GD.getDungeonDef(id);
    if (!def || !GD.isDungeonKindEnabled(def.kind)) return { ok: false, reason: 'invalid' };
    if (!isDungeonUnlocked(def)) return { ok: false, reason: 'locked' };
    // 异常退出留下的僵尸账目先自愈，避免永久 busy
    dropZombieAttempts();
    if (save.stageAttempt || save.dungeonAttempt) return { ok: false, reason: 'busy' };
    const daily = getDungeonDailyStatus(def.kind);
    if (daily.remaining <= 0) return { ok: false, reason: 'exhausted' };
    const progress = getDungeonProgress(id);
    const attempt: DungeonAttempt = {
        id: `dungeon-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
        dungeonId: id,
        startedAt: Date.now(),
    };
    progress.attempts += 1;
    save.dungeonProgress[String(id)] = progress;
    save.dungeonDailyClaimed[def.kind] = daily.used + 1;
    save.dungeonAttempt = attempt;
    persist();
    return {
        ok: true, attempt, def,
        dailyRemaining: Math.max(0, daily.remaining - 1),
    };
}

export interface DungeonPetReward {
    key: string;
    name: string;
    unlocked: boolean;
    level: number;
    goldCompensation: number;
}

export interface DungeonSettlement {
    dungeonId: number;
    kind: GD.DungeonKind;
    won: boolean;
    firstClear: boolean;
    dailyRewarded: boolean;
    dailyRemaining: number;
    gold: number;
    runGold: number;
    rewardAmount: number;
    treasure: number;
    /** 技能副本掉落的同名技能；其他副本为 undefined */
    skillReward?: { key: string; name: string; amount: number };
    petReward?: DungeonPetReward;
    progress?: StageProgressEntry;
}

export function settleDungeonAttempt(attemptId: string, won: boolean, timeSec: number,
    wave = 0, _legacyRunGoldAmount = 0): DungeonSettlement | null {
    const attempt = save.dungeonAttempt;
    if (!attempt || attempt.id !== attemptId) return null;
    const def = GD.getDungeonDef(attempt.dungeonId);
    if (!def || !GD.isDungeonKindEnabled(def.kind)) {
        save.dungeonAttempt = null;
        persist();
        return null;
    }
    const progress = getDungeonProgress(def.id);
    const firstClear = won && !progress.cleared;
    progress.bestWave = Math.max(progress.bestWave,
        Math.min(def.waves.length, nonNegativeInt(wave) || (won ? def.waves.length : 0)));
    const gold = won ? (firstClear ? def.firstGold : def.repeatGold) : 0;
    const runGold = 0;
    const daily = getDungeonDailyStatus(def.kind);
    // 次数已在 beginDungeonAttempt 入场时扣除；本次只要通关就发放掉落。
    const dailyRewarded = won;
    const rewardAmount = dailyRewarded ? def.rewardAmount : 0;
    const treasure = dailyRewarded ? def.treasureReward : 0;

    if (won) {
        progress.attempts = Math.max(progress.attempts, progress.clears + 1);
        progress.clears += 1;
        progress.cleared = true;
        const time = nonNegativeInt(timeSec);
        progress.bestTimeSec = progress.bestTimeSec > 0 ? Math.min(progress.bestTimeSec, time) : time;
        save.dungeonProgress[String(def.id)] = progress;
    }
    let skillReward: DungeonSettlement['skillReward'];
    let petReward: DungeonPetReward | undefined;
    let goldCompensation = 0;
    if (dailyRewarded) {
        if (def.kind === 'pet') {
            const missing = PET_DEFS.filter(pet => getPetLevel(pet.key) <= 0);
            const upgradeable = PET_DEFS.filter(pet => {
                const lv = getPetLevel(pet.key);
                return lv > 0 && lv < PET_MAX_LV;
            });
            const pool = missing.length > 0 ? missing : upgradeable;
            if (pool.length > 0) {
                const pet = pool[Math.floor(Math.random() * pool.length)];
                const unlocked = missing.length > 0;
                if (unlocked) save.petLevels[pet.key] = 1;
                else save.petCopies[pet.key] = getPetCopies(pet.key) + 1;
                petReward = {
                    key: pet.key, name: pet.name, unlocked,
                    level: getPetLevel(pet.key), goldCompensation: 0,
                };
            } else {
                goldCompensation = Math.max(500, def.repeatGold);
                petReward = {
                    key: '', name: '全部宠物已满级', unlocked: false,
                    level: PET_MAX_LV, goldCompensation,
                };
            }
        } else if (def.kind === 'skill') {
            // 各难度分别掉 1/2/3 个同名技能道具，具体种类随机但优先未满级技能。
            const amount = Math.max(1, def.tier);
            skillReward = grantRandomSkillCopies(amount) || undefined;
        } else {
            save.skinFragments += rewardAmount;
        }
        save.treasure += treasure;
    }
    const settledGold = gold + goldCompensation;
    save.totalGold += settledGold;
    save.lifetimeGold += settledGold;
    save.dungeonAttempt = null;
    persist();
    return {
        dungeonId: def.id,
        kind: def.kind,
        won,
        firstClear,
        dailyRewarded,
        dailyRemaining: daily.remaining,
        gold: settledGold,
        runGold,
        rewardAmount,
        treasure,
        skillReward,
        petReward,
        progress: { ...progress },
    };
}

export function recoverDungeonAttempt(): DungeonSettlement | null {
    const attempt = save.dungeonAttempt;
    return attempt ? settleDungeonAttempt(attempt.id, false, 0) : null;
}

// ===== 未结账目：僵尸自愈 / 启动失败回滚 / 手动放弃 =====
// 异常退出（闪退、构造抛错）留下的账目会永久 busy，超过该时长视为僵尸
const ATTEMPT_ZOMBIE_MS = 3 * 60 * 60 * 1000;

export function dropZombieAttempts(now = Date.now()): boolean {
    let dropped = false;
    const stage = save.stageAttempt;
    if (stage && stage.startedAt && now - stage.startedAt > ATTEMPT_ZOMBIE_MS) {
        save.stageAttempt = null;
        dropped = true;
    }
    const dungeon = save.dungeonAttempt;
    if (dungeon && dungeon.startedAt && now - dungeon.startedAt > ATTEMPT_ZOMBIE_MS) {
        save.dungeonAttempt = null;
        dropped = true;
    }
    if (dropped) persist();
    return dropped;
}

// 战斗启动失败回滚：只撤销本次账目，不记失败、不改通关进度
export function rollbackStageAttempt(attemptId: string): void {
    const attempt = save.stageAttempt;
    if (!attempt || attempt.id !== attemptId) return;
    save.stageAttempt = null;
    const progress = save.stageProgress[String(attempt.stageId)];
    if (progress) {
        progress.attempts = Math.max(0, progress.attempts - 1);
        save.stageProgress[String(attempt.stageId)] = progress;
    }
    persist();
}

// 副本启动失败回滚：撤销账目并退回当日次数
export function rollbackDungeonAttempt(attemptId: string): void {
    const attempt = save.dungeonAttempt;
    if (!attempt || attempt.id !== attemptId) return;
    save.dungeonAttempt = null;
    const def = GD.getDungeonDef(attempt.dungeonId);
    if (def) {
        const used = Math.max(0, Math.floor(Number(save.dungeonDailyClaimed[def.kind]) || 0));
        save.dungeonDailyClaimed[def.kind] = Math.max(0, used - 1);
        const progress = save.dungeonProgress[String(attempt.dungeonId)];
        if (progress) {
            progress.attempts = Math.max(0, progress.attempts - 1);
            save.dungeonProgress[String(attempt.dungeonId)] = progress;
        }
    }
    persist();
}

// 出征失败回滚体力：只回补本次消耗
export function refundStaminaForRun(): void {
    recoverStamina();
    save.stamina = Math.min(STAMINA_MAX, save.stamina + STAMINA_COST_PER_RUN);
    persist();
}

export function hasPendingAttempt(): boolean {
    return !!(save.stageAttempt || save.dungeonAttempt);
}

// 手动放弃未结账目：按失败结清（体力/次数不返还），返回提示文案
export function abandonPendingAttempt(): string {
    const stage = save.stageAttempt;
    if (stage) {
        const def = GD.getStageDef(stage.stageId);
        settleStageAttempt(stage.id, false, 0);
        return def ? `已放弃第 ${def.id} 关挑战` : '已放弃进行中的关卡挑战';
    }
    const dungeon = save.dungeonAttempt;
    if (dungeon) {
        const def = GD.getDungeonDef(dungeon.dungeonId);
        settleDungeonAttempt(dungeon.id, false, 0);
        return def ? `已放弃「${def.name}」挑战` : '已放弃进行中的副本挑战';
    }
    return '';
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
        // 仅保留微信授权档案；旧版自由昵称和随机昵称不再作为玩家身份展示。
        const rawNickname = typeof d.nickname === 'string'
            ? d.nickname.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 12) : '';
        const isWxProfile = d.nicknameSource === 'wechat' && !!rawNickname;
        save.nickname = isWxProfile ? rawNickname : '';
        save.nicknameSource = isWxProfile ? 'wechat' : 'default';
        const avatarUrl = typeof d.wxAvatarUrl === 'string' ? d.wxAvatarUrl.slice(0, 512) : '';
        save.wxAvatarUrl = isWxProfile && /^https:\/\/(?:thirdwx|wx)\.qlogo\.cn\//.test(avatarUrl) ? avatarUrl : '';
        save.titleKey = typeof d.titleKey === 'string' ? d.titleKey : '';
        if (LEGACY_TITLE_KEYS[save.titleKey]) save.titleKey = LEGACY_TITLE_KEYS[save.titleKey];
        save.cardsBest = sanitizeCards(d.cardsBest);
        save.run = sanitizeRun(d.run);
        save.stageProgress = sanitizeStageProgress(d.stageProgress);
        save.stageAttempt = sanitizeStageAttempt(d.stageAttempt);
        save.dungeonProgress = sanitizeDungeonProgress(d.dungeonProgress);
        save.dungeonAttempt = sanitizeDungeonAttempt(d.dungeonAttempt);
        save.dungeonDailyDate = typeof d.dungeonDailyDate === 'string' ? d.dungeonDailyDate : '';
        save.dungeonDailyClaimed = sanitizeDungeonDailyClaimed(d.dungeonDailyClaimed);
        save.dungeonDailyVersion = Math.max(0, Math.floor(Number(d.dungeonDailyVersion) || 0));
        save.skillLevels = sanitizeSkillLevels(d.skillLevels);
        save.skillSpent = sanitizeSkillSpent(d.skillSpent);
        save.skillCopies = sanitizeSkillCopies(d.skillCopies);
        unlockAllPetsAndSkills();
        save.accountLevel = sanitizeAccountLevel(d.accountLevel);
        save.accountStats = sanitizeAccountStats(d.accountStats);
        save.accountStatSpent = sanitizeAccountStatSpent(d.accountStatSpent);
        save.growthAttackBonus = Math.max(0, Math.floor(Number(d.growthAttackBonus) || 0));
        save.growthHpBonus = Math.max(0, Math.floor(Number(d.growthHpBonus) || 0));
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
        const idleSoul = Number(d.idleSoulRemainder);
        save.idleSoulRemainder = isFinite(idleSoul)
            ? Math.max(0, Math.min(0.999999, idleSoul)) : 0;
        // 签到：旧档没有计时起点时留 0，由 getDailySignStatus 首次读取时补写
        const signStart = Number(d.dailySignStartAt);
        save.dailySignStartAt = isFinite(signStart) && signStart > 0 ? Math.floor(signStart) : 0;
        const signDay = Number(d.dailySignDayIndex);
        save.dailySignDayIndex = isFinite(signDay) ? Math.max(0, Math.floor(signDay)) : 0;
        save.dailySignClaimedDays = Array.isArray(d.dailySignClaimedDays)
            ? Array.from(new Set<number>(d.dailySignClaimedDays
                .map((v: any) => Math.floor(Number(v) || 0))
                .filter((v: number) => Number.isFinite(v) && v >= 0))).sort((a, b) => a - b)
            : [];
        const signVersion = Number(d.dailySignVersion);
        save.dailySignVersion = isFinite(signVersion) ? Math.max(0, Math.floor(signVersion)) : 0;
        // 更早版本用 YYYY-MM-DD + 普通签到标记；仅在日期是今天时转换成 epoch 日供一次迁移。
        if (save.dailySignVersion < 2 && typeof d.dailySignDate === 'string'
            && d.dailySignDate === todayKey(new Date()) && d.dailyNormalClaimed === true) {
            save.dailySignDayIndex = Math.floor(Date.now() / SIGN_DAY_MS);
        }
        save.adSkipCards = Math.max(0, Math.floor(Number(d.adSkipCards) || 0));
        save.petLevels = sanitizePetLevels(d.petLevels);
        save.petCopies = sanitizePetCopies(d.petCopies);
        unlockAllPetsAndSkills();
        // 宠物旧 5 槽收敛为 3 个自由槽：仅保留已解锁、未重复的合法宠物。
        save.petSlots = normalizePetSlots(d.petSlots, key => getPetLevel(key) > 0);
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
        // 旧兑换权益只保留实际影响战斗的「开局多一张卡」。
        const oldAchvOwned = sanitizeBoolMap(d.achvOwned);
        const keepStarterCard = oldAchvOwned.shop_extraCard === true
            || save.achvOwned?.shop_extraCard === true;
        save.achvOwned = keepStarterCard ? { shop_extraCard: true } : {};
        if (Number(d.achvVersion) >= 2 && d.achvClaimed && typeof d.achvClaimed === 'object') {
            const claimed: Record<string, boolean> = {};
            for (const key of Object.keys(d.achvClaimed)) {
                if (/^stage_(?:[1-9]|[1-9][0-9]|100)$/.test(key) && d.achvClaimed[key] === true) {
                    claimed[key] = true;
                }
            }
            save.achvClaimed = claimed;
        } else {
            // v1 的成就线路档位与更早版本的成就点都不适用于逐关奖励。
            save.achvClaimed = {};
        }
        save.playSeconds = Math.max(0, Math.floor(Number(d.playSeconds) || 0));
        save.achvVersion = 2;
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

    // 旧档进度更高而被选中时，关卡进度与未结账目仍以最近一次写入的主键为准。
    if (best && best.key !== SAVE_KEY && ownData) {
        best.d.stageProgress = mergeStageProgress(best.d.stageProgress, ownData.stageProgress);
        // 未结账目以当前主键为准；主键没有该字段时才沿用被选中的旧档
        if (ownData.stageAttempt !== undefined) best.d.stageAttempt = ownData.stageAttempt;
        // 副本字段只存在于新版主键，旧档选优时不能把它们丢掉。
        if (ownData.dungeonProgress !== undefined) best.d.dungeonProgress = ownData.dungeonProgress;
        if (ownData.dungeonAttempt !== undefined) best.d.dungeonAttempt = ownData.dungeonAttempt;
        if (ownData.dungeonDailyDate !== undefined) best.d.dungeonDailyDate = ownData.dungeonDailyDate;
        if (ownData.dungeonDailyClaimed !== undefined) best.d.dungeonDailyClaimed = ownData.dungeonDailyClaimed;
        if (ownData.dungeonDailyVersion !== undefined) best.d.dungeonDailyVersion = ownData.dungeonDailyVersion;
        // 成长奖励可能已写入主键但旧档进度评分较低；选优时保留较高的永久属性，避免回退。
        best.d.growthAttackBonus = Math.max(0, Math.floor(Number(best.d.growthAttackBonus) || 0),
            Math.floor(Number(ownData.growthAttackBonus) || 0));
        best.d.growthHpBonus = Math.max(0, Math.floor(Number(best.d.growthHpBonus) || 0),
            Math.floor(Number(ownData.growthHpBonus) || 0));
        best.d.achvClaimed = { ...(best.d.achvClaimed || {}) };
        for (const [key, value] of Object.entries(ownData.achvClaimed || {})) {
            if (value === true) best.d.achvClaimed[key] = true;
        }
    }

    // 没有任何可读档，或读到了却应用失败：先按「损坏备份 → 进度历史」抢救，
    // 全部失败且主键确实存在（说明原数据可恢复）时才禁止写入，避免用空档覆盖
    if (!best || !applySaveData(best.d)) {
        const salvaged = tryRestoreSalvage();
        if (salvaged) {
            allowPersist = true;
            notifySaveIssue(`存档损坏，已恢复到${salvaged}的进度`);
            recoverStageAttempt();
            recoverDungeonAttempt();
            persist();
            return;
        }
        // 关键：内存里的 save 也必须回到出厂值，否则场景重载后仍显示旧进度
        resetSaveToDefaults();
        unlockAllPetsAndSkills();
        // 主键不存在属于全新安装/首次进入，旧键损坏不阻塞正常存档
        if (!ownRaw) return;
        allowPersist = false;
        notifySaveIssue('存档读取失败，本次不保存进度；可在设置内清除数据');
        return;
    }
    const migratedFrom = best.key === SAVE_KEY ? '' : best.key;
    recoverStageAttempt();
    recoverDungeonAttempt();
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
        ...LEGACY_KEYS,
    ];
    for (const key of keys) removeRaw(key);
    // 损坏档备份也属于本机进度，按前缀清理，避免手工恢复时重新看到旧数据。
    pruneSaveBackups(0);
    pendingResume = false;
    // 用户明确要求清档：内存对象同步回出厂值，并重新允许写入新档
    resetSaveToDefaults();
    allowPersist = true;
    unlockAllPetsAndSkills();
    saveWriteFailStreak = 0;
    saveFailNotified = false;
    saveDegradedNotified = false;
}

// 连续写档失败次数：达到阈值时给一次「存档空间不足」提示
const SAVE_FAIL_NOTICE_AT = 3;
let saveWriteFailStreak = 0;
let saveFailNotified = false;
let saveDegradedNotified = false;

function commitSave(payload: string): boolean {
    if (!atomicWrite(SAVE_KEY, payload)) return false;
    saveWriteFailStreak = 0;
    saveFailNotified = false;
    return true;
}

export function persist(): void {
    if (!allowPersist) return;
    let payload = '';
    try {
        payload = JSON.stringify(save);
    } catch (e) {
        console.warn('[save] persist failed', e);
        return;
    }
    if (readRaw(SAVE_KEY) === payload) return; // 无变化不写，历史不被同一份档刷满
    snapshotHistory(payload);
    if (commitSave(payload)) return;
    // 配额不足时按「删损坏备份 → 删历史 → 重试」降级，尽量把主档写进去
    pruneSaveBackups(0);
    removeRaw(HISTORY_KEY);
    if (commitSave(payload)) {
        if (!saveDegradedNotified) {
            saveDegradedNotified = true;
            notifySaveIssue('存档空间不足，已清理旧备份后保存成功');
        }
        return;
    }
    saveWriteFailStreak += 1;
    console.warn('[save] persist failed, streak', saveWriteFailStreak);
    if (saveWriteFailStreak >= SAVE_FAIL_NOTICE_AT && !saveFailNotified) {
        saveFailNotified = true;
        notifySaveIssue('存档空间不足，本次进度可能无法保存');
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
