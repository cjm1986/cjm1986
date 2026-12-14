// 昵称内容安全：字符集/长度 -> 归一化 -> 同音/形近/拼音匹配 -> 微信 msgSecCheck 云端兜底。
// 说明：本工程没有聊天室、个性签名、个人空间，也没有用户图片上传，因此不涉及 imgSecCheck。
// 云端校验失败（超时/云环境异常/额度）在微信小游戏内按“拦截并提示稍后再试”处理，不静默放行。

import {
    BANNED_WORDS, CONTACT_PATTERNS, HOMOPHONE_GROUPS, LOOKALIKE_MAP, TRAD_TO_SIMP,
    RiskCategory,
} from './ContentSecurityLexicon';

export const NICKNAME_MAX = 8;
export const NICKNAME_MIN = 2;
// 昵称弹窗的可选后缀分隔符；预设昵称与旧档昵称都允许这一个分隔符。
export const NICKNAME_SEP = '·';

const WX_CLOUD_ENV = 'cloud1-d2gi09dvhdecfea95';

export interface NicknameCheckResult {
    status: 'pass' | 'blocked';
    text: string;
    reason: string;
    category?: RiskCategory;
}

export type CloudCheckStatus = 'pass' | 'blocked' | 'unavailable' | 'skipped';

export interface CloudCheckResult {
    status: CloudCheckStatus;
    reason: string;
    suggest?: string;
}

interface SensitiveMatcher {
    word: string;
    category: RiskCategory;
    norm: string;
    full: string[];
    initials: string[];
}

const PINYIN_MAP: Record<string, string[]> = {};
for (const g of HOMOPHONE_GROUPS) {
    for (const ch of Array.from(g.chars)) {
        const arr = PINYIN_MAP[ch] || (PINYIN_MAP[ch] = []);
        if (arr.indexOf(g.pinyin) < 0) arr.push(g.pinyin);
    }
}

function uniq(list: string[]): string[] {
    const out: string[] = [];
    for (const s of list) if (out.indexOf(s) < 0) out.push(s);
    return out;
}

/** 归一化：去零宽/空白/标点，全角转半角，繁转简，统一小写，只留中文/英文/数字。 */
export function normalizeNicknameText(raw: string): string {
    let out = '';
    for (let ch of Array.from(raw || '')) {
        const cp = ch.codePointAt(0) || 0;
        // 零宽、变体选择符、控制字符直接丢弃
        if (cp === 0x200B || cp === 0x200C || cp === 0x200D || cp === 0xFEFF) continue;
        if (cp >= 0xFE00 && cp <= 0xFE0F) continue;
        if (cp === 0x3000) continue;
        // 全角 ASCII -> 半角
        if (cp >= 0xFF01 && cp <= 0xFF5E) ch = String.fromCharCode(cp - 0xFEE0);
        if (ch === NICKNAME_SEP || ch === '・' || ch === '•') continue;
        if (/\s/.test(ch)) continue;
        if (TRAD_TO_SIMP[ch]) ch = TRAD_TO_SIMP[ch];
        ch = ch.toLowerCase();
        if (/[\u4e00-\u9fa5a-z0-9]/.test(ch)) out += ch;
    }
    return out;
}

/** 联系方式匹配用：保留标点，只做全角转半角、去空白/零宽、繁简、小写。 */
function contactNormalize(raw: string): string {
    let out = '';
    for (let ch of Array.from(raw || '')) {
        const cp = ch.codePointAt(0) || 0;
        if (cp === 0x200B || cp === 0x200C || cp === 0x200D || cp === 0xFEFF) continue;
        if (cp >= 0xFE00 && cp <= 0xFE0F) continue;
        if (cp >= 0xFF01 && cp <= 0xFF5E) ch = String.fromCharCode(cp - 0xFEE0);
        if (/\s/.test(ch)) continue;
        if (TRAD_TO_SIMP[ch]) ch = TRAD_TO_SIMP[ch];
        out += ch.toLowerCase();
    }
    return out;
}

function applyLookalikes(text: string): string {
    let out = '';
    for (const ch of Array.from(text)) out += LOOKALIKE_MAP[ch] || ch;
    return out;
}

/** 生成无调全拼与首字母串；支持多音字，最多保留 64 种组合，避免组合爆炸。 */
function pinyinVariants(text: string): { full: string[]; initials: string[] } {
    let full = [''];
    let initials = [''];
    for (const ch of Array.from(text)) {
        const opts = PINYIN_MAP[ch];
        if (!opts || !opts.length) {
            for (let i = 0; i < full.length; i++) {
                full[i] += ch;
                initials[i] += ch;
            }
            continue;
        }
        const nf: string[] = [];
        const ni: string[] = [];
        for (const base of full) for (const p of opts) nf.push(base + p);
        for (const base of initials) for (const p of opts) ni.push(base + p[0]);
        full = nf.length > 64 ? nf.slice(0, 64) : nf;
        initials = ni.length > 64 ? ni.slice(0, 64) : ni;
    }
    return { full: uniq(full), initials: uniq(initials) };
}

const MATCHERS: SensitiveMatcher[] = BANNED_WORDS.map(w => {
    const norm = normalizeNicknameText(w.word);
    const pv = pinyinVariants(norm);
    return { word: w.word, category: w.category, norm, full: pv.full, initials: pv.initials };
}).filter(m => !!m.norm);

function matchSensitive(text: string): SensitiveMatcher | null {
    const norm = normalizeNicknameText(text);
    if (!norm) return null;
    const look = applyLookalikes(norm);
    const pv = pinyinVariants(norm);
    const lv = pinyinVariants(look);
    for (const m of MATCHERS) {
        // 1) 归一化直配 + 形近映射后直配
        if (norm.indexOf(m.norm) >= 0 || look.indexOf(m.norm) >= 0) return m;
        // 2) 拼音全拼：能拦住同音字替换（如“希近瓶”）
        for (const p of m.full) {
            for (const n of pv.full) if (n.indexOf(p) >= 0) return m;
            for (const n of lv.full) if (n.indexOf(p) >= 0) return m;
            // 昵称本身直接输入拼音（如 xijinping）
            if (norm.indexOf(p) >= 0) return m;
        }
        // 3) 首字母只做整串相等，且至少 3 位；避免“sb”这类两字母误伤与错误分类
        for (const p of m.initials) {
            if (p.length < 3) continue;
            for (const n of pv.initials) if (n === p) return m;
            for (const n of lv.initials) if (n === p) return m;
        }
    }
    return null;
}

function reasonFor(category: RiskCategory): string {
    if (category === 'politics') return '昵称涉及违规内容，请更换后重试';
    if (category === 'porn') return '昵称包含不当内容，请更换后重试';
    if (category === 'gamble') return '昵称包含赌博类违规内容，请更换后重试';
    if (category === 'illegal') return '昵称包含违法类违规内容，请更换后重试';
    if (category === 'abuse') return '昵称包含辱骂内容，请更换后重试';
    return '昵称不能包含联系方式或广告引流信息';
}

/** 本地硬校验：字符集、长度、空白/表情/符号、敏感词、同音/形近、联系方式。 */
export function checkNicknameLocal(raw: string): NicknameCheckResult {
    const chars = Array.from((raw || '').trim());
    const kept: string[] = [];
    let emoji = false;
    let symbol = false;
    let space = false;
    for (const c of chars) {
        if (c === NICKNAME_SEP) {
            kept.push(c);
            continue;
        }
        if (/\s/.test(c)) {
            space = true;
            continue;
        }
        const cp = c.codePointAt(0) || 0;
        if (cp > 0xFFFF || (cp >= 0x1F000 && cp <= 0x1FAFF) || (cp >= 0x2190 && cp <= 0x2BFF)
            || cp === 0xFE0F || cp === 0x200D || cp === 0x20E3) {
            emoji = true;
            continue;
        }
        if (!/^[\u4e00-\u9fa5A-Za-z0-9]$/.test(c)) {
            symbol = true;
            continue;
        }
        kept.push(c);
    }
    let over = false;
    if (kept.length > NICKNAME_MAX) {
        kept.length = NICKNAME_MAX;
        over = true;
    }
    const text = kept.join('');
    const sepCount = text.split(NICKNAME_SEP).length - 1;
    let reason = '';
    if (emoji) reason = '昵称不能包含表情符号';
    else if (symbol) reason = '昵称不能包含特殊符号';
    else if (space) reason = '昵称不能包含空格';
    else if (sepCount > 1 || text.startsWith(NICKNAME_SEP) || text.endsWith(NICKNAME_SEP)) {
        reason = '昵称不能包含特殊符号';
    } else if (over) reason = `昵称最多 ${NICKNAME_MAX} 个字`;
    else if (!text) reason = '昵称不能为空';
    else if (Array.from(text.replace(new RegExp(NICKNAME_SEP, 'g'), '')).length < NICKNAME_MIN) {
        reason = `昵称至少 ${NICKNAME_MIN} 个字`;
    }

    if (!reason) {
        const contact = contactNormalize(raw);
        if (CONTACT_PATTERNS.some(re => re.test(contact))) {
            return { status: 'blocked', text, reason: '昵称不能包含联系方式或广告引流信息', category: 'contact' };
        }
    }
    if (!reason) {
        const hit = matchSensitive(text);
        if (hit) return { status: 'blocked', text, reason: reasonFor(hit.category), category: hit.category };
    }
    return { status: reason ? 'blocked' : 'pass', text, reason };
}

/** 排行榜展示名清洗：历史云端记录或旧档里命中风险时，展示为“已屏蔽昵称”。 */
export function safeLeaderboardName(raw: any): string {
    const original = String(raw == null ? '' : raw).trim();
    if (!original) return '无名战士';
    const contact = contactNormalize(original);
    if (CONTACT_PATTERNS.some(re => re.test(contact))) return '已屏蔽昵称';
    if (matchSensitive(original)) return '已屏蔽昵称';
    const local = checkNicknameLocal(original);
    if (local.status === 'pass') return local.text;
    // 只处理字符集/长度问题的历史名：保留合法字符并截断；不足 2 字用占位
    const cleaned = Array.from(original)
        .filter(c => /[\u4e00-\u9fa5A-Za-z0-9·]/.test(c))
        .slice(0, NICKNAME_MAX)
        .join('');
    return Array.from(cleaned.replace(new RegExp(NICKNAME_SEP, 'g'), '')).length >= NICKNAME_MIN
        ? cleaned : '无名战士';
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('timeout')), ms);
        p.then(v => { clearTimeout(timer); resolve(v); }, e => { clearTimeout(timer); reject(e); });
    });
}

let cloudInited = false;

function ensureCloud(): any {
    const g: any = typeof globalThis !== 'undefined' ? globalThis : {};
    const wx = g.wx;
    if (!wx || !wx.cloud) return null;
    if (!cloudInited) {
        try {
            // 与 LeaderboardService 共用同一初始化标记，避免 wx.cloud.init 被调用两次
            if (!wx.__suilianzheCloudInited) {
                wx.cloud.init({ env: WX_CLOUD_ENV, traceUser: false });
                wx.__suilianzheCloudInited = true;
            }
            cloudInited = true;
        } catch (e) {
            console.warn('[sec] wx.cloud.init failed', e);
            return null;
        }
    }
    return wx.cloud;
}

/**
 * 微信内容安全 msgSecCheck（云函数内调用 security.msgSecCheck）。
 * - 非微信环境（Cocos 预览/H5）返回 skipped，本地过滤仍然生效；
 * - 微信环境接口不可用时返回 unavailable，由调用方拦截并提示稍后再试。
 */
export async function checkNicknameCloud(text: string, scene = 1): Promise<CloudCheckResult> {
    const g: any = typeof globalThis !== 'undefined' ? globalThis : {};
    const wx = g.wx;
    if (!wx || !wx.cloud) return { status: 'skipped', reason: '' };
    const cloud = ensureCloud();
    if (!cloud || typeof cloud.callFunction !== 'function') {
        return { status: 'unavailable', reason: '内容安全服务初始化失败，请稍后再试' };
    }
    try {
        const res: any = await withTimeout(cloud.callFunction({
            name: 'msgSecCheck',
            data: { content: text, scene },
        }), 6000);
        const r = res && res.result;
        if (!r || r.ok !== true) {
            return { status: 'unavailable', reason: '内容安全检测暂不可用，请稍后再试' };
        }
        const suggest = String(r.suggest || '').toLowerCase();
        if (suggest === 'pass') return { status: 'pass', reason: '', suggest };
        return { status: 'blocked', reason: '昵称未通过内容安全检测，请更换后重试', suggest };
    } catch (e) {
        console.warn('[sec] msgSecCheck failed', e);
        return { status: 'unavailable', reason: '内容安全检测暂不可用，请稍后再试' };
    }
}
