// 《碎链者》数值与规则表（移植自原 index.html）

// 皮肤仅提供外观与角色设定，不再附带战斗属性。
export interface SkinDef {
    key: string;
    name: string;
    fragmentCost: number;
    tagline: string; // 卡面一句角色描述
    lore: string;    // 人物背景故事
    // 皮肤武器长度：刀光、圣剑、战意的视觉尺寸统一由它推导，切换皮肤等比缩放
    weaponLength: number;
}

export const SKINS: SkinDef[] = [
    {
        key: 'default', name: '焚誓者', fragmentCost: 0, tagline: '从灰烬中爬起来的新兵。', weaponLength: 1,
        lore: '从灰烬里爬出来的新兵，肩上还留着锁链磨出的旧疤。他不问王座属于谁，只知道向前挥斧，直到最后一头野兽倒在焦土上。',
    },
    {
        key: 'gapblade', name: '隙刃', fragmentCost: 30, tagline: '刀锋如裂隙，迅捷无声。', weaponLength: 1.06,
        lore: '刀锋在他手里像一道会呼吸的裂隙，风还没起，敌人已被从中分开。他只信一击定生死，从不给对手第二次呼吸的机会。',
    },
    {
        key: 'stormtongue', name: '雷语', fragmentCost: 90, tagline: '掌间雷声低鸣，踏雨而行。', weaponLength: 1.12,
        lore: '雷声顺着掌纹低鸣，风暴是他与荒野的约定。他背着锁链的记忆，也握着不再跪伏的誓约，在焦土上唤来雷雨。',
    },
    {
        key: 'bloodbind', name: '血缚', fragmentCost: 250, tagline: '狂血灼身，寸步不退。', weaponLength: 1.18,
        lore: '狂血在血管里烧了半生，他从不后退半步。哪怕浑身是伤，也要把最后一口气砸进敌人的面门。',
    },
    {
        key: 'ashcrown', name: '烬冠', fragmentCost: 650, tagline: '暗金王座，灰烬加冕。', weaponLength: 1.26,
        lore: '暗金王座由无数战旗与骸骨铸成，他坐在焦土中央俯视荒原。烬冠一声令下，斧刃便会吞没黎明。',
    },
];

// 五套皮肤的人物刀光、圣剑、战意与圣剑朝向共用这一张对应表。
export const SKIN_FX_SUFFIX: Record<string, string> = {
    default: '',
    gapblade: '_ice',
    stormtongue: '_thunder',
    bloodbind: '_blood',
    ashcrown: '_holy',
};

const ULT_SPRITE_ANGLE: Record<string, number> = {
    default: 180,
    gapblade: -151,
    stormtongue: -135,
    bloodbind: -130,
    ashcrown: -152,
};

export function skinFxSuffix(key: string): string {
    return SKIN_FX_SUFFIX[key] ?? SKIN_FX_SUFFIX.default;
}

export function skinUltSpriteAngle(key: string): number {
    return ULT_SPRITE_ANGLE[key] ?? ULT_SPRITE_ANGLE.default;
}

export type SkinFxKind = 'slash' | 'ultimate' | 'rage';

export function skinFxPath(key: string, kind: SkinFxKind): string {
    // 雷语人物刀光使用紫色重染版；圣剑与战意仍使用雷霆专属素材。
    if (kind === 'slash' && key === 'stormtongue') return 'tex/fx/fx_slash_purple';
    return `tex/fx/fx_${kind}${skinFxSuffix(key)}`;
}

export function skinDef(key: string): SkinDef {
    return SKINS.find(s => s.key === key) || SKINS[0];
}

// 皮肤武器长度：刀光/圣剑/战意的尺寸都乘以它，切换皮肤时等比缩放
export function skinWeaponLength(key: string): number {
    return Math.max(0.5, skinDef(key).weaponLength || 1);
}

// ===== 局内成长（方案 A 幸存者化）=====
// 击杀给经验、升级三选一；所有卡牌进入同一个抽取池
// 三围只来自局内三选一，不再由旧永久升级折算开局

export type CardRarity = 'green' | 'blue' | 'purple' | 'red' | 'orange';

// 稀有度元数据：批次 1 只用于抽取权重与图鉴/卡面读取，不改动现有排版。
export const CARD_RARITY_META: Record<CardRarity, {
    name: string; color: string; maxLv: number; minLv: number; chain: number;
}> = {
    green: { name: '常备', color: '#5FBF7A', maxLv: 5, minLv: 1, chain: 1 },
    blue: { name: '精修', color: '#4C9BE8', maxLv: 3, minLv: 2, chain: 2 },
    purple: { name: '定型', color: '#A265D8', maxLv: 3, minLv: 4, chain: 3 },
    red: { name: '核心', color: '#E0503C', maxLv: 2, minLv: 6, chain: 4 },
    orange: { name: '质变', color: '#FF8A2B', maxLv: 1, minLv: 8, chain: 5 },
};

// 波次带稀有度权重（设计稿 §5.3）：未解锁档位权重为 0，因此同时充当第二道闸。
export function rarityBandWeights(wave: number): Record<CardRarity, number> {
    const w = Math.max(0, Math.min(100, Math.floor(wave)));
    if (w < 20) return { green: 70, blue: 30, purple: 0, red: 0, orange: 0 };
    if (w < 40) return { green: 45, blue: 35, purple: 20, red: 0, orange: 0 };
    if (w < 60) return { green: 28, blue: 30, purple: 30, red: 10, orange: 2 };
    if (w < 80) return { green: 20, blue: 25, purple: 32, red: 20, orange: 3 };
    return { green: 12, blue: 20, purple: 28, red: 28, orange: 12 };
}

export interface CardDef {
    key: string;
    name: string;
    weight: number; // 旧口径抽取权重（不传波次时的兜底）
    maxLv: number;  // 单卡等级上限
    minLv: number;  // 玩家等级达到后才进入卡池
    rarity?: CardRarity;
    tags?: string[]; // 第一个为主标签，供后续主标签亲和使用
}

// 当前局内卡池：圣剑/战意 + 仍保留实际战斗效果的旧技能 + 批次 1 新卡。
// 稀有度只决定出现权重与后续 UI 取色，数值仍由各卡独立结算。
// 卡面图标复用：两张闲置素材替换语义不贴切的图，四处置图统一走 cardArtKey。
export const CARD_ART_OVERRIDE: Readonly<Record<string, string>> = {
    width: 'energy',
    pierceMastery: 'chargeCore',
    lifesteal: 'cardLifesteal',
};

export function cardArtKey(key: string): string {
    return CARD_ART_OVERRIDE[key] || key;
}

// 新一版技能图标（256×256，四周透明 6/6/6/3）按设计稿编号入库：tex/skills/v2/<B02>.png。
// 卡 key → 设计编号；未在此表的旧卡继续用 tex/skills/<key>.jpg。
export const CARD_ART_V2: Readonly<Record<string, string>> = {
    blades: 'B02', pierce: 'B01', slow: 'B03', width: 'B04', frostBounce: 'B07',
    pierceMastery: 'P01', volley: 'P02', holySwordCd: 'P03', holyJudge: 'P04',
    rageExtend: 'P05', rageFrenzy: 'P06', petCommand: 'P07', petFrenzy: 'P08',
    staticIgnite: 'P09', staticCling: 'G01', bladeEcho: 'R01',
    rageAftermath: 'R05', petSymbiosis: 'R07', holyVerdict: 'O02',
};

export function cardArtV2Key(key: string): string | null {
    return CARD_ART_V2[key] || null;
}

export const CARD_DEFS: CardDef[] = [
    // ===== 圣剑 =====
    { key: 'holySwordCd', name: '圣剑·疾发', weight: 1, maxLv: 3, minLv: 4, rarity: 'purple', tags: ['圣剑', '冷却'] },
    // ===== 战意 =====
    { key: 'rageExtend', name: '战意·强攻', weight: 1, maxLv: 3, minLv: 4, rarity: 'purple', tags: ['战意', '冷却'] },
    // ===== 刀光 =====
    { key: 'blades', name: '裂空·刀光', weight: 1, maxLv: 3, minLv: 2, rarity: 'blue', tags: ['刀光', '核心'] },
    { key: 'bladeHaste', name: '疾斩·攻速', weight: 12, maxLv: 8, minLv: 1, rarity: 'green', tags: ['刀光', '通用'] },
    { key: 'volley', name: '万刃·增刃', weight: 5, maxLv: 3, minLv: 4, rarity: 'purple', tags: ['刀光', '冷却'] },
    { key: 'pierce', name: '破甲·穿透', weight: 1, maxLv: 3, minLv: 2, rarity: 'blue', tags: ['刀光', '穿透'] },
    { key: 'width', name: '刀势·宽度', weight: 10, maxLv: 6, minLv: 2, rarity: 'blue', tags: ['刀光', '溅射'] },
    { key: 'pierceMastery', name: '贯穿斩', weight: 5, maxLv: 1, minLv: 4, rarity: 'purple', tags: ['刀光', '穿透'] },
    { key: 'crit', name: '毁灭·暴击', weight: 12, maxLv: 10, minLv: 1, rarity: 'green', tags: ['刀光', '暴击'] },
    { key: 'lifesteal', name: '赤汲·吸血', weight: 10, maxLv: 10, minLv: 1, rarity: 'green', tags: ['通用', '生存'] },
    { key: 'execute', name: '断末', weight: 5, maxLv: 1, minLv: 6, rarity: 'red', tags: ['刀光', '处决'] },
    { key: 'slow', name: '霜蚀·减速', weight: 12, maxLv: 3, minLv: 2, rarity: 'blue', tags: ['控制', '刀光'] },
    { key: 'range', name: '控场·射程', weight: 10, maxLv: 6, minLv: 1, rarity: 'green', tags: ['刀光', '通用'] },
    // ===== 连锁·弹射（电弧）=====
    { key: 'frostBounce', name: '电弧跃迁', weight: 1, maxLv: 3, minLv: 2, rarity: 'blue', tags: ['连锁', '穿透'] },
    { key: 'staticCling', name: '静电附着', weight: 1, maxLv: 5, minLv: 1, rarity: 'green', tags: ['连锁', '控制'] },
    { key: 'staticIgnite', name: '静电引燃', weight: 1, maxLv: 3, minLv: 4, rarity: 'purple', tags: ['连锁', '穿透'] },
    // ===== 批次 1：刀光 =====
    { key: 'bladeEcho', name: '千刃·回响', weight: 1, maxLv: 2, minLv: 6, rarity: 'red', tags: ['刀光', '穿透'] },
    // ===== 批次 1：圣剑 =====
    { key: 'holyJudge', name: '圣剑·裁决', weight: 1, maxLv: 3, minLv: 4, rarity: 'purple', tags: ['圣剑', '暴击'] },
    { key: 'holyVerdict', name: '审判·天穹', weight: 1, maxLv: 1, minLv: 8, rarity: 'orange', tags: ['圣剑', '质变'] },
    // ===== 批次 1：战意 =====
    { key: 'rageFrenzy', name: '战意·暴走', weight: 1, maxLv: 3, minLv: 4, rarity: 'purple', tags: ['战意', '暴击'] },
    { key: 'rageAftermath', name: '战意·余怒', weight: 1, maxLv: 2, minLv: 6, rarity: 'red', tags: ['战意', '冷却'] },
    // ===== 批次 1：宠物 =====
    { key: 'petCommand', name: '兽群·号令', weight: 1, maxLv: 3, minLv: 4, rarity: 'purple', tags: ['宠物', '冷却'] },
    { key: 'petFrenzy', name: '兽群·狂化', weight: 1, maxLv: 3, minLv: 4, rarity: 'purple', tags: ['宠物', '暴击'] },
    { key: 'petSymbiosis', name: '兽群·共生', weight: 1, maxLv: 2, minLv: 6, rarity: 'red', tags: ['宠物', '生存'] },
];

// 已移除的旧版能量/强度卡：仅用于清洗并保留存档中的历史等级，不进入卡池与技能图鉴。
export const ARCHIVED_CARD_DEFS: CardDef[] = [
    { key: 'energy', name: '充能·能量', weight: 12, maxLv: 8, minLv: 1 },
    { key: 'warcry', name: '怒潮·强度', weight: 10, maxLv: 8, minLv: 1 },
    { key: 'chargeCore', name: '充能核心', weight: 5, maxLv: 1, minLv: 5 },
];

// 技能页图鉴只展示当前局内卡。
export const COLLECTION_CARD_DEFS: CardDef[] = CARD_DEFS;

export function cardDef(key: string): CardDef | undefined {
    return CARD_DEFS.find(c => c.key === key);
}

// 当前等级的实际效果文案；选择卡面与只读成长面板共用
export function cardEffect(key: string, lv: number): string {
    const n = Math.max(0, Math.floor(lv));
    // Lv0 统一显示“未获得”，避免成长面板出现 +0% / 0.0x 这类假数值
    if (n <= 0) return '未获得';
    switch (key) {
        case 'holySwordCd': return `释放 +${n * 40}% · 命中 -${(n * 0.1).toFixed(1)}s`;
        case 'rageExtend': return `战意伤害 +${n * 50}%（满 +150%）`;
        // 以下为局内技能的图鉴文案。
        case 'blades': return `刀光 ${2 + n} 道（满 5 道）`;
        case 'bladeHaste': return `攻速 +${n * 8}%（满 +64%）`;
        case 'volley': return `刀光 +${n} 道（满 +3 道）`;
        case 'pierce': return `穿透 ${1 + n} 个目标（第 2 个起 -12%）`;
        case 'width': return `刀光宽度 +${n * 12}%（满 +72%）`;
        case 'pierceMastery': return '穿透伤害不再衰减';
        case 'crit': return `暴击率 +${n * 3}%，暴击伤害 +${(n * 0.1).toFixed(1)}x`;
        case 'lifesteal': return `击杀回复 ${(n * 0.5).toFixed(1)}% 最大生命（满 5%）`;
        case 'execute': return '小怪、精英生命 ≤25% 时命中即斩杀';
        case 'slow': return `${Math.round((0.25 + 0.15 * (n - 1)) * 100)}% 几率减速 50%，持续 2 秒`;
        case 'range': return `射程 +${n * 8}%（满 +48%）`;
        // ===== 批次 1 =====
        case 'frostBounce': return `穿透耗尽后命中减速目标，弹射 ${n} 次`;
        case 'staticCling': return n > 0 ? `弹射命中 ${15 + n * 10}% 减速 35%` : '未获得';
        case 'staticIgnite': return n > 0 ? `弹射无需减速 · 伤害 +${n * 10}%` : '未获得';
        case 'bladeEcho': return n > 0 ? `命中 ${5 + n * 20}% 折返 · 回程 50%` : '未获得';
        case 'holyJudge': return `圣剑伤害 +${n * 60}%`;
        case 'holyVerdict': return n > 0 ? '每第 3 发圣剑化为审判线（300%·全场）' : '未获得';
        case 'rageFrenzy': return `战意爆率 +${n * 12}% · 爆伤 +${(n * 0.4).toFixed(1)}`;
        case 'rageAftermath': return n > 0 ? `击杀 -${(0.1 + n * 0.2).toFixed(1)}s 战意冷却（每轮上限 -6s）` : '未获得';
        case 'petCommand': return `宠物攻速 +${n * 15}% · 伤害 +${n * 10}%`;
        case 'petFrenzy': return `宠物爆率 +${n * 8}% · 爆伤 +${(n * 0.3).toFixed(1)}`;
        case 'petSymbiosis': return n > 0 ? `宠物命中回血 · 阵亡自爆 ${100 + n * 100}%` : '未获得';
        default: return '';
    }
}

// ===== 局内饰品：仅在当前挑战内生效，不进入永久库存、不增加军资结算 =====
export type RunItemKey = 'fang' | 'edge' | 'blood' | 'wisdom';
export interface RunItemDef {
    key: RunItemKey;
    name: string;
    short: string;
    desc: string;
    color: string;
}
export const RUN_ITEM_SLOT_MAX = 3;
export const RUN_ITEM_DEFS: RunItemDef[] = [
    { key: 'fang', name: '疾狼牙', short: '攻速', desc: '出刀速度 +15%', color: '#E3B45C' },
    { key: 'edge', name: '处决刃', short: '暴击', desc: '暴击率 +8%', color: '#E06A5A' },
    { key: 'blood', name: '血誓杯', short: '回血', desc: '击杀额外回复 0.8% 最大生命', color: '#D65C78' },
    { key: 'wisdom', name: '先祖骨珠', short: '经验', desc: '击杀经验 +20%', color: '#8FB4D9' },
];
export function runItemDef(key: string): RunItemDef | undefined {
    return RUN_ITEM_DEFS.find(d => d.key === key);
}
// 同件饰品重复获得时合并升级，最多 3 级；3 级后不再进入掉落池
export const RUN_ITEM_LEVEL_MAX = 3;
export function runItemEffect(key: string, lv: number): string {
    const n = Math.max(1, Math.floor(lv));
    switch (key) {
        case 'fang': return `出刀速度 +${15 * n}%`;
        case 'edge': return `暴击率 +${8 * n}%`;
        case 'blood': return `击杀回复 ${Number((0.8 * n).toFixed(1))}% 最大生命`;
        case 'wisdom': return `击杀经验 +${20 * n}%`;
        default: return '';
    }
}

// 上一版局内卡被删/合并后，续战快照里的旧等级按这张表搬到新卡，避免丢等级
export const LEGACY_CARD_MAP: Record<string, string> = {
    warcry: 'rageExtend',
    energy: 'holySwordCd',
};

// 卡等级清洗：只保留现存卡，旧卡等级迁移到新卡，同一目标取较高等级
export function sanitizeCardLevels(raw: any, maxOf?: (key: string) => number): Record<string, number> {
    const out: Record<string, number> = {};
    if (!raw || typeof raw !== 'object') return out;
    const add = (key: string, value: any): void => {
        const def = cardDef(key);
        if (!def) return;
        const v = Number(value);
        if (!isFinite(v)) return;
        const cap = maxOf ? Math.max(def.maxLv, maxOf(key)) : def.maxLv;
        const n = Math.max(0, Math.min(cap, Math.floor(v)));
        out[key] = Math.max(out[key] || 0, n);
    };
    for (const def of CARD_DEFS) add(def.key, raw[def.key]);
    for (const oldKey of Object.keys(LEGACY_CARD_MAP)) add(LEGACY_CARD_MAP[oldKey], raw[oldKey]);
    return out;
}

// 三选一：从全部可抽取卡中按权重不重复随机抽 count 张。
// 传入 wave 时按稀有度波次带取权重（设计稿 §5.3），档内等权；不传则沿用旧 weight（测试/旧逻辑）。
export function pickCards(level: number, lvOf: (key: string) => number, count = 3,
    unlockBonus = 0, maxOf?: (key: string) => number, wave?: number): CardDef[] {
    const band = wave === undefined ? null : rarityBandWeights(wave);
    const drawable = CARD_DEFS.filter(c => level + unlockBonus >= c.minLv
        && lvOf(c.key) < (maxOf ? maxOf(c.key) : c.maxLv)
        && (!band || (!!c.rarity && band[c.rarity] > 0)));
    const weightOf = (c: CardDef): number => (band && c.rarity ? band[c.rarity] : c.weight);
    const out: CardDef[] = [];
    const rest = drawable.slice();
    while (out.length < count && rest.length > 0) {
        let total = 0;
        for (const c of rest) total += weightOf(c);
        let r = Math.random() * total;
        let idx = rest.length - 1;
        for (let i = 0; i < rest.length; i++) {
            r -= weightOf(rest[i]);
            if (r <= 0) { idx = i; break; }
        }
        out.push(rest.splice(idx, 1)[0]);
    }
    return out;
}
// 刷新是否可能出现当前面板没有的新卡；过滤条件必须与 pickCards 保持一致。
export function hasUnshownCards(level: number, lvOf: (key: string) => number, shownKeys: string[],
    unlockBonus = 0, maxOf?: (key: string) => number, wave?: number): boolean {
    const shown = new Set(shownKeys);
    const band = wave === undefined ? null : rarityBandWeights(wave);
    return CARD_DEFS.some(c => !shown.has(c.key)
        && level + unlockBonus >= c.minLv
        && lvOf(c.key) < (maxOf ? maxOf(c.key) : c.maxLv)
        && (!band || (!!c.rarity && band[c.rarity] > 0)));
}


// 升级经验：22 × 1.14^(等级-1)。1→2 约 22 杀，前期约 15~20 秒一级；
// 25 分钟后经验需求指数抬升，升级明显放慢
export const XP_MAX_LEVEL = 99;
export function xpNeed(level: number): number {
    return Math.ceil(22 * Math.pow(1.14, Math.max(0, Math.floor(level) - 1)));
}

// 单只怪经验：普通 1、精英 3、大 BOSS 6、超级 BOSS 12
export function xpForTier(tier: string): number {
    switch (tier) {
        case 'super': return 12;
        case 'big':
        case 'boss': return 6;
        case 'elite': return 3;
        default: return 1;
    }
}

// minDiff = 首次出现的难度；对外提示与图鉴统一读它，不再按“第几档”推算
export const MONSTER_TYPES: Record<string, {
    name: string; hp: number; speed: number; scale: number; xp: number; colors: string[]; minDiff: number;
}> = {
    normal: { name: '普通怪', hp: 1, speed: 1, scale: 1, xp: 1, colors: ['#7a4a9c', '#9c4a4a', '#4a6a9c', '#6a4a2c'], minDiff: 1 },
    fast: { name: '疾行怪', hp: 0.65, speed: 1.55, scale: 0.82, xp: 1, colors: ['#4a6a9c', '#3498DB'], minDiff: 2 },
    tank: { name: '重甲怪', hp: 2.5, speed: 0.62, scale: 1.25, xp: 3, colors: ['#9c4a4a', '#7a4a9c'], minDiff: 3 },
};

// 新怪行为：minDiff = 首次出现的难度
export type MobBehaviorKey = 'charger' | 'shooter' | 'splitter';
export const MOB_BEHAVIOR_DEFS: { key: MobBehaviorKey; name: string; minDiff: number }[] = [
    { key: 'charger', name: '冲撞怪', minDiff: 5 },
    { key: 'shooter', name: '远程射手', minDiff: 10 },
    { key: 'splitter', name: '分裂体', minDiff: 20 },
];

// minDiff = 首次出现的难度；tier 只决定外观与强度，不参与首领出场门槛
export const ELITE_TYPES: { key: string; name: string; color: string; minDiff: number }[] = [
    { key: 'oathburn', name: '铁痂督军', color: '#27AE60', minDiff: 1 },
    { key: 'gapblade', name: '幽影刺客', color: '#4a6a9c', minDiff: 10 },
    { key: 'stormtongue', name: '蚀空祭司', color: '#3498DB', minDiff: 20 },
    { key: 'bloodbind', name: '赤旗战将', color: '#9c4a4a', minDiff: 50 },
    { key: 'ashcrown', name: '荒原霸主', color: '#6a4a2c', minDiff: 100 },
];

// ===== BOSS 图鉴 =====
// tier 只做外观与强度区分；图鉴分栏统一按 BOSS_CODEX.minDiff 归并
export const BOSS_TIER_META: { key: 'elite' | 'big' | 'super'; name: string; reward: number; color: string }[] = [
    { key: 'elite', name: '精英 BOSS', reward: 100, color: '#FFC857' },
    { key: 'big', name: '大 BOSS', reward: 300, color: '#FF8A3D' },
    { key: 'super', name: '超级 BOSS', reward: 1000, color: '#FF3B2F' },
];
export const BOSS_FIRST_KILL_GOLD: Record<string, number> = {
    elite: 100, big: 300, super: 1000,
};
// 首领图集缺失时的临时头像：复用现有小怪图集首帧；图鉴页与局内共用这一处映射
export const BOSS_TEMP_ART: Record<string, string> = {
    elite_oathburn: 'graveknight', elite_gapblade: 'skel', elite_stormtongue: 'cinderling',
    elite_bloodbind: 'cinderwarlord', elite_ashcrown: 'molten',
    big_ridgebreak: 'golem', big_rimebite: 'duskfang', big_abysswake: 'abysswarden',
    big_marrowrot: 'gravewretch', big_crimsonfall: 'dragon', super_lastember: 'nethermaw',
};
// 暗黑怪物总图索引：0-3 小怪，4-6 精英，7 缝合巨兽，8-9 深渊古主两形态。
// 只决定首领外观，不改变图鉴名称、数值、简介、首杀奖励或出现难度。
export const BOSS_DARK_ART: Record<string, number> = {
    elite_oathburn: 4, elite_gapblade: 3, elite_stormtongue: 6,
    elite_bloodbind: 5, elite_ashcrown: 4,
    big_ridgebreak: 5, big_rimebite: 3, big_abysswake: 6,
    big_marrowrot: 7, big_crimsonfall: 7, super_lastember: 8,
};
export interface BossCodexDef {
    key: string;
    name: string;
    tier: 'elite' | 'big' | 'super';
    eliteKey: string;
    intro: string;
    /** 该图鉴条目首次出现的难度；分栏与卡片文案统一读它 */
    minDiff: number;
}
// 11 只：精英 5 + 大 BOSS 5 + 超级 1；每条沿用现有首领图集，但使用独立的怪物名
export const BOSS_CODEX: BossCodexDef[] = [
    { key: 'elite_oathburn', name: '铁痂督军', tier: 'elite', eliteKey: 'oathburn', intro: '披挂铁甲，正面压阵，甲厚耐打', minDiff: 1 },
    { key: 'elite_gapblade', name: '幽影刺客', tier: 'elite', eliteKey: 'gapblade', intro: '潜行逼近，贴身连斩，出手极快', minDiff: 10 },
    { key: 'elite_stormtongue', name: '蚀空祭司', tier: 'elite', eliteKey: 'stormtongue', intro: '远程施法，持续压制，难以近身', minDiff: 20 },
    { key: 'elite_bloodbind', name: '赤旗战将', tier: 'elite', eliteKey: 'bloodbind', intro: '高举战旗，越战越凶的突进首领', minDiff: 50 },
    { key: 'elite_ashcrown', name: '荒原霸主', tier: 'elite', eliteKey: 'ashcrown', intro: '荒原最强，精英难度的压轴首领', minDiff: 100 },
    { key: 'big_ridgebreak', name: '裂岳巨兽', tier: 'big', eliteKey: 'oathburn', intro: '巨力冲阵，一击震碎前排', minDiff: 10 },
    { key: 'big_rimebite', name: '霜骸魔狼', tier: 'big', eliteKey: 'gapblade', intro: '寒霜猎兽，攻击附带减速', minDiff: 10 },
    { key: 'big_abysswake', name: '渊底噬潮', tier: 'big', eliteKey: 'stormtongue', intro: '深渊巨孽，远程范围压制', minDiff: 20 },
    { key: 'big_marrowrot', name: '腐骨魔魇', tier: 'big', eliteKey: 'bloodbind', intro: '腐骨蚀魂，持续伤害', minDiff: 50 },
    { key: 'big_crimsonfall', name: '熔狱孽龙', tier: 'big', eliteKey: 'ashcrown', intro: '熔岩巨兽，高伤突进', minDiff: 100 },
    { key: 'super_lastember', name: '无光终焉', tier: 'super', eliteKey: 'ashcrown', intro: '焦土终局，每 100 难度收尾的终极灾祸', minDiff: 100 },
];

// ===== 关卡模式：100 关连续难度（无章节），每关 60 波 =====
export interface StageDef {
    id: number;
    difficulty: number;
    /** 单关时间预算（秒）：超出即判超时 */
    durationSec: number;
    /** 每波小怪数量；第 12/24/36/48 波清场后各加一只精英，末波加关底 BOSS */
    waves: number[];
    firstGold: number;
    repeatGold: number;
    firstAchv: number;
    bossKey?: string;
}

export const STAGE_WAVES_PER_STAGE = 60;
/** 精英波锚点：60 波内每 12 波来一只精英（12/24/36/48），末波留给 BOSS */
export const STAGE_ELITE_WAVE_STEP = 12;
/** 波次节拍：每波固定 10 秒，一关 60 波 = 600 秒 */
export const STAGE_WAVE_SEC = 10;
/** 关底 BOSS 波额外时间：总超时上限 = 600 秒 + 这 3 分钟，保证首领战打得完 */
export const STAGE_BOSS_TIME_BONUS_SEC = 180;
/** 局内通关宝箱节奏：60 波内每 8 波一个（8/16/24/32/40/48/56），一关 7 个 */
export const WAVE_CHEST_STEP = 8;
/** 每波固定追加一只小BOSS（mini 档：3 倍血 / 1.5 倍攻）；关底 BOSS 波也照加 */
export const STAGE_MINI_BOSS_PER_WAVE = true;
/** 波次按时间推进：true = 每波到点自动进下一波（清完仍可提前进），false = 清空才进 */
export const STAGE_WAVE_TIME_DRIVEN = true;
/** 主线全局难度上调系数：只作用于关卡压制曲线（1 = 原值，1.12 = 血量整体 +12%） */
export const STAGE_DIFFICULTY_BOOST = 1.12;
/** 每 10 关一个关底 BOSS，按进度线性取；100 关正好用完 10 个 */
const STAGE_BOSSES = [
    'elite_oathburn', 'elite_gapblade', 'elite_stormtongue', 'elite_bloodbind',
    'big_ridgebreak', 'big_rimebite', 'big_abysswake', 'big_marrowrot',
    'big_crimsonfall', 'super_lastember',
];

interface StageKeyframe {
    /** 关卡号 */
    id: number;
    /** 重复通关军资（首通拿 2 倍） */
    gold: number;
    /** 首通成就点 */
    achv: number;
    /** 每波时间预算（秒）；× 60 波 = 单关超时上限 */
    perWaveSec: number;
}

// 关卡调参表：只有「关卡号 → 数值」，没有任何章节概念。
// 段与段之间线性插值，改数值只动这张表，公式不用碰。
// 设计意图：前 10 关给出即时正反馈（一局就能买一次升级），
// 30 关后增速抬起来匹配属性升级成本，91–100 关作为终局冲刺段。
const STAGE_KEYFRAMES: ReadonlyArray<StageKeyframe> = [
    { id: 1, gold: 700, achv: 10, perWaveSec: 30 },
    { id: 10, gold: 950, achv: 14, perWaveSec: 30.5 },
    { id: 20, gold: 1550, achv: 18, perWaveSec: 31.5 },
    { id: 30, gold: 2350, achv: 22, perWaveSec: 32.5 },
    { id: 40, gold: 3350, achv: 26, perWaveSec: 34 },
    { id: 50, gold: 4700, achv: 30, perWaveSec: 35.5 },
    { id: 60, gold: 6300, achv: 35, perWaveSec: 37 },
    { id: 70, gold: 8300, achv: 41, perWaveSec: 38.5 },
    { id: 80, gold: 10800, achv: 47, perWaveSec: 40 },
    { id: 90, gold: 14200, achv: 53, perWaveSec: 41.5 },
    { id: 100, gold: 18850, achv: 60, perWaveSec: 42.5 },
];

// 关卡号落在哪一段，按段内比例取值
function stageLerp(id: number, pick: (k: StageKeyframe) => number): number {
    const n = STAGE_KEYFRAMES.length;
    if (id <= STAGE_KEYFRAMES[0].id) return pick(STAGE_KEYFRAMES[0]);
    if (id >= STAGE_KEYFRAMES[n - 1].id) return pick(STAGE_KEYFRAMES[n - 1]);
    for (let i = 1; i < n; i++) {
        const hi = STAGE_KEYFRAMES[i];
        if (id <= hi.id) {
            const lo = STAGE_KEYFRAMES[i - 1];
            const r = (id - lo.id) / (hi.id - lo.id);
            return pick(lo) + (pick(hi) - pick(lo)) * r;
        }
    }
    return pick(STAGE_KEYFRAMES[n - 1]);
}

function stageRound50(n: number): number {
    return Math.max(0, Math.round(n / 50) * 50);
}

// 每波固定 10 只小怪（不再随关卡/波次浮动），每波 10 秒，一关 60 波 = 600 秒。
export const STAGE_WAVE_MOB_COUNT = 10;
export function stageWaveMobCount(stageId: number, waveIndex: number): number {
    return STAGE_WAVE_MOB_COUNT;
}

export const STAGE_DEFS: StageDef[] = Array.from({ length: 100 }, (_, i) => {
    const id = i + 1;
    const repeatGold = stageRound50(stageLerp(id, k => k.gold));
    // 时长由节拍决定：60 波 × 10 秒。它同时是超时上限与挂机收益的分母，两者口径保持一致。
    const durationSec = STAGE_WAVE_SEC * STAGE_WAVES_PER_STAGE;
    const bossIndex = Math.min(STAGE_BOSSES.length - 1, Math.floor((id - 1) / 10));
    return {
        id,
        difficulty: id,
        durationSec,
        waves: Array.from({ length: STAGE_WAVES_PER_STAGE }, (_, w) =>
            stageWaveMobCount(id, w)),
        firstGold: repeatGold * 2,
        repeatGold,
        firstAchv: Math.round(stageLerp(id, k => k.achv)),
        bossKey: id % 10 === 0 ? STAGE_BOSSES[bossIndex] : undefined,
    };
});

export function getStageDef(id: number): StageDef | null {
    return Number.isInteger(id) && id >= 1 && id <= STAGE_DEFS.length ? STAGE_DEFS[id - 1] : null;
}

// ===== 日常副本：宠物 / 技能 / BOSS，各三档难度，独立于百关主线 =====
export type DungeonKind = 'pet' | 'skill' | 'boss';
/** 教学样板副本的固定波次编队：元素取值为普通/快速/重甲怪 */
export type DungeonWaveMob = 'normal' | 'fast' | 'tank';

export interface DungeonDef {
    id: number;
    key: string;
    kind: DungeonKind;
    tier: number;
    name: string;
    desc: string;
    difficulty: number;
    /** 需要已通关的主线关卡；0 表示无主线门槛 */
    unlockStage: number;
    durationSec: number;
    waves: number[];
    /** 固定波次编队；未配置时沿用原随机出怪 */
    fixedWaves?: DungeonWaveMob[][];
    bossKey?: string;
    firstGold: number;
    repeatGold: number;
    /** BOSS 副本的战魂数量；宠物/技能副本另有完整宠物与同名技能道具奖励 */
    rewardAmount: number;
    treasureReward: number;
    color: string;
    /** 副本详情页展示的试炼规则；未配置时沿用默认文案 */
    ruleText?: string;
}

export const DUNGEON_DAILY_ATTEMPT_LIMIT = 5;

const DUNGEON_KIND_RULES: Record<DungeonKind, {
    name: string;
    color: string;
    desc: string[];
    names: string[];
    difficulty: number[];
    unlockStage: number[];
    waves: number[];
    waveSize: number[];
    duration: number[];
    bossKeys: (string | undefined)[];
    gold: number[];
    reward: number[];
    treasure: number[];
    fixedWaves?: (DungeonWaveMob[][] | undefined)[];
    ruleText?: (string | undefined)[];
}> = {
    pet: {
        name: '宠物副本', color: '#D8B76A',
        desc: ['清理躁动的兽栏，通关后可获得一只随机宠物。', '深入荒废兽穴，击败守栏首领，寻找新的战斗伙伴。', '击败兽王与它的亲卫；重复获得的宠物会转化为同名升星材料。'],
        names: ['灰烬兽栏', '霜牙兽穴', '兽王围场'],
        difficulty: [10, 28, 55], unlockStage: [0, 10, 30],
        waves: [4, 5, 6], waveSize: [7, 9, 11], duration: [100, 120, 145],
        bossKeys: ['elite_oathburn', 'elite_gapblade', 'elite_stormtongue'],
        gold: [300, 800, 1600], reward: [10, 18, 28], treasure: [0, 0, 0],
        fixedWaves: [
            // 灰烬兽栏：4 波兽群 → 守关典狱长；第 2～4 波可点击断闸
            [
                ['normal', 'normal', 'normal', 'normal', 'normal', 'fast', 'fast'],
                ['normal', 'normal', 'normal', 'normal', 'normal', 'fast', 'fast', 'fast', 'fast'],
                ['normal', 'normal', 'normal', 'normal', 'normal', 'fast', 'fast', 'fast', 'tank', 'tank', 'tank'],
                ['normal', 'normal', 'normal', 'normal', 'normal', 'fast', 'fast', 'fast', 'fast', 'fast', 'tank', 'tank', 'tank'],
            ],
            // 霜牙兽穴：5 波兽群 → 守关驯兽师；第 2/4/5 波可点击寒晶
            [
                ['normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'fast', 'fast', 'fast'],
                ['normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'fast', 'fast', 'fast', 'fast', 'fast'],
                ['normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'fast', 'fast', 'fast', 'fast', 'tank', 'tank', 'tank'],
                ['normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'fast', 'fast', 'fast', 'fast', 'fast', 'tank', 'tank', 'tank'],
                ['normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'fast', 'fast', 'fast', 'fast', 'fast', 'fast', 'tank', 'tank', 'tank', 'tank'],
            ],
            // 兽王围场：6 波兽群 → 守关万兽祭司；第 2/4 波与首领战可点击战鼓
            [
                ['normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'fast', 'fast', 'fast', 'fast'],
                ['normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'fast', 'fast', 'fast', 'fast', 'tank', 'tank'],
                ['normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'fast', 'fast', 'fast', 'fast', 'fast', 'tank', 'tank', 'tank'],
                ['normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'fast', 'fast', 'fast', 'fast', 'fast', 'tank', 'tank', 'tank', 'tank'],
                ['normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'fast', 'fast', 'fast', 'fast', 'fast', 'fast', 'tank', 'tank', 'tank', 'tank', 'tank'],
                ['normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'fast', 'fast', 'fast', 'fast', 'fast', 'fast', 'tank', 'tank', 'tank', 'tank', 'tank', 'tank'],
            ],
        ],
        ruleText: [
            '4 波兽群 · 断闸机关 · 守关典狱长',
            '5 波兽群 · 寒晶机关 · 守关驯兽师',
            '6 波兽群 · 战鼓机关 · 守关万兽祭司',
        ],
    },
    skill: {
        name: '技能副本', color: '#8FC7A8',
        desc: ['挑战演武场残影，通关获得同名技能道具，用于研习战斗精通。', '击败精英教官，获取更多同名技能并强化已装配技能。', '踏入禁武秘境，击败守关宗师，一次获得 3 个同名技能道具。'],
        names: ['残影演武场', '精英试炼场', '禁武秘境'],
        difficulty: [15, 34, 62], unlockStage: [0, 15, 40],
        waves: [4, 5, 6], waveSize: [8, 10, 12], duration: [105, 125, 150],
        bossKeys: ['elite_gapblade', 'elite_stormtongue', 'elite_bloodbind'],
        gold: [360, 900, 1800], reward: [12, 20, 30], treasure: [0, 0, 0],
        fixedWaves: [
            // 残影演武场：4 波试炼 → 守关教官；第 2 波与首领战可点击剑冢
            [
                ['normal', 'normal', 'normal', 'normal', 'normal', 'fast', 'fast', 'fast'],
                ['normal', 'normal', 'normal', 'normal', 'normal', 'fast', 'fast', 'fast', 'fast', 'fast'],
                ['normal', 'normal', 'normal', 'normal', 'normal', 'fast', 'fast', 'fast', 'tank', 'tank', 'tank', 'tank'],
                ['normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'fast', 'fast', 'fast', 'fast', 'tank', 'tank', 'tank', 'tank'],
            ],
            // 精英试炼场：5 波试炼 → 守关宗师；精英出现与首次聚气时刷新试炼钟
            [
                ['normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'fast', 'fast', 'fast', 'fast'],
                ['normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'fast', 'fast', 'fast', 'fast', 'fast', 'fast'],
                ['normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'fast', 'fast', 'fast', 'fast', 'tank', 'tank', 'tank', 'tank'],
                ['normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'fast', 'fast', 'fast', 'fast', 'fast', 'tank', 'tank', 'tank', 'tank'],
                ['normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'fast', 'fast', 'fast', 'fast', 'fast', 'tank', 'tank', 'tank', 'tank', 'tank', 'tank'],
            ],
            // 禁武秘境：6 波试炼 → 守关宗师；第 3/5 波与首领阶段刷新禁武碑
            [
                ['normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'fast', 'fast', 'fast', 'fast', 'fast'],
                ['normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'fast', 'fast', 'fast', 'fast', 'fast', 'fast', 'fast'],
                ['normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'fast', 'fast', 'fast', 'fast', 'fast', 'tank', 'tank', 'tank', 'tank'],
                ['normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'fast', 'fast', 'fast', 'fast', 'fast', 'fast', 'tank', 'tank', 'tank', 'tank'],
                ['normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'fast', 'fast', 'fast', 'fast', 'fast', 'fast', 'tank', 'tank', 'tank', 'tank', 'tank', 'tank'],
                ['normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'fast', 'fast', 'fast', 'fast', 'fast', 'fast', 'fast', 'tank', 'tank', 'tank', 'tank', 'tank', 'tank'],
            ],
        ],
        ruleText: [
            '4 波试炼 · 剑冢机关 · 守关教官',
            '5 波试炼 · 试炼钟机关 · 守关宗师',
            '6 波试炼 · 禁武碑机关 · 守关宗师',
        ],
    },
    boss: {
        name: 'BOSS 副本', color: '#E17468',
        desc: ['讨伐盘踞在焦土上的超级 BOSS。前 5 分钟它不会移动，狂暴后将逼近并处决你。', '更强的超级 BOSS 镇守巢穴；5 分钟内未能击杀，它会主动向人物走来。', '终焉灾祸拥有极高生命；若 5 分钟内无法将其击杀，贴近后将无人能挡。'],
        names: ['首领猎场', '巨孽巢穴', '终焉王座'],
        difficulty: [20, 45, 80], unlockStage: [0, 20, 50],
        waves: [1, 1, 1], waveSize: [1, 1, 1], duration: [300, 300, 300],
        bossKeys: ['super_lastember', 'super_lastember', 'super_lastember'],
        gold: [500, 1200, 2400], reward: [20, 35, 55], treasure: [10, 15, 25],
        ruleText: [
            '猎场弩炮 ×3 · 5 分钟狂暴',
            '巢穴卵囊 · 5 分钟狂暴',
            '终焉符印 · 5 分钟狂暴',
        ],
    },
};

export const DUNGEON_KIND_ORDER: DungeonKind[] = ['pet', 'skill', 'boss'];

// 三类副本均开放：宠物/技能副本产出对应碎片，BOSS 副本产出战魂。
export function isDungeonKindEnabled(kind: DungeonKind): boolean {
    return kind === 'pet' || kind === 'skill' || kind === 'boss';
}

export function dungeonKindName(kind: DungeonKind): string {
    return DUNGEON_KIND_RULES[kind].name;
}

export const DUNGEON_DEFS: DungeonDef[] = DUNGEON_KIND_ORDER.reduce<DungeonDef[]>((out, kind) => {
    const rule = DUNGEON_KIND_RULES[kind];
    for (let i = 0; i < 3; i++) {
        const tier = i + 1;
        const repeatGold = rule.gold[i];
        out.push({
            id: 201 + out.length,
            key: `${kind}_${tier}`,
            kind,
            tier,
            name: rule.names[i],
            desc: rule.desc[i],
            difficulty: rule.difficulty[i],
            unlockStage: rule.unlockStage[i],
            durationSec: rule.duration[i],
            waves: Array.from({ length: rule.waves[i] }, (_, w) => rule.waveSize[i] + w * 2),
            fixedWaves: rule.fixedWaves?.[i],
            bossKey: rule.bossKeys[i],
            firstGold: repeatGold * 2,
            repeatGold,
            rewardAmount: rule.reward[i],
            treasureReward: rule.treasure[i],
            color: rule.color,
            ruleText: rule.ruleText?.[i],
        });
    }
    return out;
}, []);

export function getDungeonDef(idOrKey: number | string): DungeonDef | null {
    if (typeof idOrKey === 'number') return DUNGEON_DEFS.find(d => d.id === idOrKey) || null;
    return DUNGEON_DEFS.find(d => d.key === idOrKey) || null;
}

export function dungeonsOfKind(kind: DungeonKind): DungeonDef[] {
    return DUNGEON_DEFS.filter(d => d.kind === kind);
}

export const WAVE_NAMES = ['普通适应', '快速突袭', '高血压进', '混编围攻'];

// 数字缩写：每 4 位一档——万、亿、万亿、亿亿、万亿亿、亿亿亿……
// 一律取整（小数直接舍去）；极大值同样按档位拼接后缀，不输出科学计数法。
export function formatNum(n: number, _roundUp = false): string {
    // 溢出/非法值显式显示为 --，不再静默显示 0（避免掩盖数值问题）
    if (!isFinite(n)) return '--';
    const sign = n < 0 ? '-' : '';
    const abs = Math.abs(n);
    if (abs < 1e4) return sign + String(Math.floor(abs));
    let g = Math.floor(Math.log10(abs) / 4);
    if (g < 1) g = 1;
    let divisor = Math.pow(10000, g);
    let value = abs / divisor;
    // 浮点误差可能让档位差一档，归一到 [1, 10000)
    while (value >= 10000) {
        g += 1;
        divisor *= 10000;
        if (!isFinite(divisor)) return sign + '1' + unitSuffix(g);
        value = abs / divisor;
    }
    while (value < 1 && g > 1) {
        g -= 1;
        divisor /= 10000;
        value = abs / divisor;
    }
    const shown = Math.floor(value);
    return sign + (isFinite(shown) ? String(shown) : '1') + unitSuffix(g);
}

// 每 4 位一档：万、亿、万亿、亿亿、万亿亿、亿亿亿……
function unitSuffix(g: number): string {
    if (g <= 0) return '';
    return (g % 2 === 1 ? '万' : '') + '亿'.repeat(Math.floor(g / 2));
}

// 百分比文本：整数不带小数，其余保留 1 位
function pctText(v: number): string {
    const x = Math.round(v * 10) / 10;
    return Number.isInteger(x) ? String(x) : x.toFixed(1);
}

export function formatTime(sec: number): string {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return (m < 10 ? '0' : '') + m + ':' + (r < 10 ? '0' : '') + r;
}
