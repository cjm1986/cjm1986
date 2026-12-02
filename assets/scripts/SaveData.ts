import { sys } from 'cc';
import { PERM_UPGRADES, RUN_UPGRADES, SKINS } from './GameData';

const SAVE_KEY = 'suilianzhe_cocos_save_v1';

export interface TopRun {
    kills: number;
    combo: number;
    at: number;
    time?: number; // 存活秒数
    name?: string; // 记录时的昵称
}

// 续战快照：只存关键进度，怪物重新刷
export interface RunSnapshot {
    active: boolean;
    time: number;
    diff: number;
    hp: number;
    level: number;
    xp: number;
    bricks: number;
    raw?: number; // 本局真实击杀数（旧快照没有该字段，按 0 处理）
    credited: number;
    build: Record<string, number>;
}

export interface SaveState {
    totalGold: number;
    lifetimeGold: number;
    bestKills: number;
    bestCombo: number;
    totalGames: number;
    totalKills: number;
    ragedOnce: boolean;
    topRuns: TopRun[];
    upgrades: Record<string, number>;
    awaken: Record<string, number>; // 各流派累计觉醒等级，上限 999
    awakenPick: string; // 旧版勾选流派字段：仅保留兼容读写，所有已升级流派现在都会在战斗里生效
    awakenPoints: number; // 觉醒点数：局内击杀积累，回牢笼觉醒页逐条升级
    skins: { unlocked: string[]; selected: string };
    sfxOn: boolean;
    musicOn: boolean;
    sfxVol: number;
    musicVol: number;
    nickname: string;
    titleKey: string; // 当前装备的称号（对应成就 key，空串为未装备）
    run: RunSnapshot | null;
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
    '破晓之怒': 'awakened', '雷霆战吼': 'warcry', '碎链者': 'chainbreaker',
    '部落之光': 'tribelight', '永不为奴': 'neverYield', '裂石之勇': 'firstBattle',
    '不折之骨': 'veteran', '断风之刃': 'combo30', '血月猎手': 'hunter',
    '黄金之手': 'hoarder', '崩阵之锤': 'breaker',
};

// 读档失败或读不到有效档时禁止把空档写回，避免清空原数据
let allowPersist = true;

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

// ===== 进度历史：每次写档前留一份快照，只保留最近三条 =====
const HISTORY_KEY = 'suilianzhe_cocos_history_v1';
const HISTORY_MAX = 3;
const HISTORY_MIN_GAP = 20000; // 20s 内重复写档不重复备份，避免三条历史都变成同一瞬间

export interface SaveHistoryEntry {
    at: number;
    json: string;
    kills: number;
    diff: number;
    gold: number;
    games: number;
}

function parseHistoryEntry(raw: any): SaveHistoryEntry | null {
    if (!raw || typeof raw !== 'object' || typeof raw.json !== 'string') return null;
    try {
        const d = JSON.parse(raw.json);
        if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
        return {
            at: Number(raw.at) || 0,
            json: raw.json,
            kills: Math.max(0, Math.floor(Number(raw.kills ?? d.bestKills ?? d.bestBricks) || 0)),
            diff: Math.max(0, Math.floor(Number(raw.diff ?? (d.run && d.run.diff)) || 0)),
            gold: Math.max(0, Number(raw.gold ?? d.lifetimeGold) || 0),
            games: Math.max(0, Math.floor(Number(raw.games ?? d.totalGames) || 0)),
        };
    } catch {
        return null; // 损坏的历史记录直接跳过，不影响读档
    }
}

export function readSaveHistory(): SaveHistoryEntry[] {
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
    return out.sort((a, b) => b.at - a.at).slice(0, HISTORY_MAX);
}

// 写档前调用：把当前主档复制进历史，循环覆盖最旧的一条
function snapshotHistory(): void {
    const raw = readRaw(SAVE_KEY);
    if (!raw) return;
    const list = readSaveHistory();
    if (list.length && list[0].json === raw) return; // 内容没变，不重复占位
    if (list.length && Date.now() - list[0].at < HISTORY_MIN_GAP) return;
    const entry = parseHistoryEntry({ at: Date.now(), json: raw });
    if (!entry) return;
    list.unshift(entry);
    atomicWrite(HISTORY_KEY, JSON.stringify(list.slice(0, HISTORY_MAX)));
}

// 回退到第 index 条历史（0 为最新）
export function restoreSaveHistory(index: number): boolean {
    const entry = readSaveHistory()[index];
    if (!entry) return false;
    let d: any = null;
    try { d = JSON.parse(entry.json); } catch { return false; }
    if (!applySaveData(d)) return false;
    allowPersist = true;
    persist();
    return true;
}

// 损坏的原始档先原样备份，绝不直接丢弃
function backupRaw(key: string, raw: string): void {
    try { sys.localStorage.setItem(`${key}__backup_${Date.now()}`, raw); } catch { /* 忽略 */ }
}

function progressScore(d: any): number {
    if (!d || typeof d !== 'object') return 0;
    const n = (v: any) => (isFinite(Number(v)) ? Number(v) : 0);
    return n(d.lifetimeGold) + n(d.totalKills) * 3 + n(d.totalGames) * 10
        + Math.max(n(d.bestKills), n(d.bestBricks)) * 2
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
        o.run = {
            active: true,
            time: a.surviveTime,
            diff: a.difficultyLevel,
            hp: a.playerHP,
            level: a.runLevel,
            xp: a.runXP,
            bricks: a.bricks,
            credited: a.runGoldCredited,
            build: a.runBuild,
        };
    }
    return o;
}

function defaultUpgrades(): Record<string, number> {
    const u: Record<string, number> = {};
    for (const it of PERM_UPGRADES) u[it.key] = 0;
    return u;
}

export const AWAKEN_MAX = 999;

function defaultAwaken(): Record<string, number> {
    const a: Record<string, number> = {};
    for (const it of RUN_UPGRADES) a[it.key] = 0;
    return a;
}

function sanitizeAwaken(raw: any): Record<string, number> {
    const a = defaultAwaken();
    if (raw && typeof raw === 'object') {
        for (const k of Object.keys(a)) {
            const v = Number(raw[k]);
            a[k] = isFinite(v) ? Math.max(0, Math.min(AWAKEN_MAX, Math.floor(v))) : 0;
        }
    }
    return a;
}

function sanitizeRun(raw: any): RunSnapshot | null {
    if (!raw || typeof raw !== 'object' || raw.active !== true) return null;
    const build: Record<string, number> = {};
    for (const it of RUN_UPGRADES) {
        const v = Number(raw.build && raw.build[it.key]);
        build[it.key] = isFinite(v) ? Math.max(0, Math.min(it.maxLv, Math.floor(v))) : 0;
    }
    return {
        active: true,
        time: Math.max(0, Number(raw.time) || 0),
        diff: Math.max(0, Math.floor(Number(raw.diff) || 0)),
        hp: Math.max(1, Number(raw.hp) || 100),
        level: Math.max(1, Math.min(999, Math.floor(Number(raw.level) || 1))),
        xp: Math.max(0, Number(raw.xp) || 0),
        bricks: Math.max(0, Number(raw.bricks) || 0),
        raw: Math.max(0, Math.floor(Number(raw.raw) || 0)),
        credited: Math.max(0, Number(raw.credited) || 0),
        build,
    };
}

// 音量范围 0.1 ~ 1.0，缺省按满音量处理（保持改造前的听感）
function clampVol(v: any): number {
    const n = Number(v);
    if (!isFinite(n)) return 1;
    return Math.max(0.1, Math.min(1, n));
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
        .filter((r: any) => r && isFinite(Number(r.kills)))
        .map((r: any) => ({
            kills: Math.max(0, Math.floor(Number(r.kills) || 0)),
            combo: Math.max(0, Math.floor(Number(r.combo) || 0)),
            at: Number(r.at) || Date.now(),
            time: Math.max(0, Math.floor(Number(r.time) || 0)),
            name: typeof r.name === 'string' ? r.name.slice(0, 12) : '',
        }));
    return pruneTopRuns(list);
}

// 记录一局战绩：当日的进日榜，跨天后留在月榜里继续累计
export function recordTopRun(kills: number, combo: number, timeSec = 0): void {
    const list = (save.topRuns || []).slice();
    list.push({
        kills: Math.max(0, Math.floor(kills)),
        combo: Math.max(0, Math.floor(combo)),
        at: Date.now(),
        time: Math.max(0, Math.floor(timeSec || 0)),
        name: (save.nickname || '').slice(0, 12),
    });
    save.topRuns = pruneTopRuns(list);
}

export const save: SaveState = {
    totalGold: 0,
    lifetimeGold: 0,
    bestKills: 0,
    bestCombo: 0,
    totalGames: 0,
    totalKills: 0,
    ragedOnce: false,
    topRuns: [],
    upgrades: defaultUpgrades(),
    awaken: defaultAwaken(),
    awakenPick: '',
    awakenPoints: 0,
    skins: { unlocked: ['default'], selected: 'default' },
    sfxOn: true,
    musicOn: true,
    sfxVol: 1,
    musicVol: 1,
    nickname: '',
    titleKey: '',
    run: null,
};

// 把一份已解析的存档对象应用进内存（读档 / 历史回退 / 旧档迁移共用）
function applySaveData(raw: any): boolean {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
    try {
        const d = normalizeLegacy(raw);
        save.totalGold = Number(d.totalGold) || 0;
        save.lifetimeGold = Number(d.lifetimeGold) || 0;
        save.bestKills = Number(d.bestKills) || 0;
        save.bestCombo = Number(d.bestCombo) || 0;
        save.totalGames = Number(d.totalGames) || 0;
        save.totalKills = Number(d.totalKills) || 0;
        save.ragedOnce = d.ragedOnce === true;
        save.topRuns = sanitizeTopRuns(d.topRuns);
        save.sfxOn = d.sfxOn !== false;
        save.musicOn = d.musicOn !== false;
        save.sfxVol = clampVol(d.sfxVol);
        save.musicVol = clampVol(d.musicVol);
        save.nickname = typeof d.nickname === 'string' ? d.nickname.slice(0, 12) : '';
        save.titleKey = typeof d.titleKey === 'string' ? d.titleKey : '';
        if (LEGACY_TITLE_KEYS[save.titleKey]) save.titleKey = LEGACY_TITLE_KEYS[save.titleKey];
        save.upgrades = Object.assign(defaultUpgrades(), d.upgrades || {});
        save.awaken = sanitizeAwaken(d.awaken);
        save.awakenPick = typeof d.awakenPick === 'string' && RUN_UPGRADES.some(u => u.key === d.awakenPick) ? d.awakenPick : '';
        save.awakenPoints = Math.max(0, Math.floor(Number(d.awakenPoints) || 0));
        save.run = sanitizeRun(d.run);
        const unlocked: string[] = Array.isArray(d.skins && d.skins.unlocked) ? d.skins.unlocked.slice() : [];
        if (unlocked.indexOf('default') < 0) unlocked.unshift('default');
        save.skins = {
            unlocked,
            selected: d.skins && d.skins.selected ? d.skins.selected : 'default',
        };
        if (!SKINS.some(s => s.key === save.skins.selected)) save.skins.selected = 'default';
        return true;
    } catch (e) {
        console.warn('[save] 应用存档失败', e);
        return false;
    }
}

export function loadSave(): void {
    const ownRaw = readRaw(SAVE_KEY);
    const candidates: { d: any; key: string }[] = [];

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
    for (const key of LEGACY_KEYS) {
        const raw = readRaw(key);
        if (raw) parseSave(key, raw, key === LEGACY_KEYS[0]);
    }

    // 取进度最多的一份：新键为空/被空档覆盖时自动回读旧档；同分优先当前键
    let best: { d: any; key: string } | null = null;
    for (const c of candidates) {
        if (!best || progressScore(c.d) > progressScore(best.d)) best = c;
    }

    // 没有任何可读档：保留默认值；若主键存在却读不出来，禁止用空档覆盖
    if (!best) {
        if (ownRaw) allowPersist = false;
        return;
    }

    const migratedFrom = best.key === SAVE_KEY ? '' : best.key;
    if (!applySaveData(best.d)) return;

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
            lifetimeGold: Number(d.lifetimeGold) || 0,
            bestKills: Number(d.bestKills) || 0,
            bestCombo: Number(d.bestCombo) || 0,
            totalGames: Number(d.totalGames) || 0,
            totalKills: Number(d.totalKills) || 0,
            ragedOnce: d.ragedOnce === true,
            topRuns: Array.isArray(d.topRuns) ? d.topRuns : [],
            upgrades: d.upgrades || {},
            awaken: d.awaken || {},
            awakenPick: typeof d.awakenPick === 'string' ? d.awakenPick : '',
            awakenPoints: Math.max(0, Math.floor(Number(d.awakenPoints) || 0)),
            skins: d.skins || undefined,
            nickname: typeof d.nickname === 'string' ? d.nickname : undefined,
            run: d.run || null,
        };
        writeRaw(MANUAL_KEY, JSON.stringify(core));
    } catch (e) { /* 旧手动档损坏则忽略 */ }
}

export function persist(): void {
    if (!allowPersist) return;
    try {
        const payload = JSON.stringify(save);
        if (readRaw(SAVE_KEY) === payload) return; // 无变化不写，历史不被同一份档刷满
        snapshotHistory();
        atomicWrite(SAVE_KEY, payload);
    } catch (e) {
        console.warn('[save] persist failed', e);
    }
}

// ===== 主界面手动存档位（覆盖式，包含养成进度与续战快照）=====
export function writeManualSave(): boolean {
    try {
        snapshotHistory();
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

// 皮肤按累计军资解锁
export function refreshSkinUnlocks(): string[] {
    const unlocked: string[] = [];
    for (const s of SKINS) {
        if (save.skins.unlocked.indexOf(s.key) < 0 && save.lifetimeGold >= s.unlockGold) {
            save.skins.unlocked.push(s.key);
            unlocked.push(s.name);
        }
    }
    if (unlocked.length) persist();
    return unlocked;
}
