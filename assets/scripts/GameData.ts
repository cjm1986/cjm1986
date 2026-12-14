// 《碎链者》数值与规则表（移植自原 index.html）

// 皮肤属性：只提供不占天赋/觉醒维度的全局加成，所有已解锁皮肤累加
export interface SkinStats {
    atk: number;           // 攻击伤害加成（0.02 = +2%）
    goldGain: number;      // 军资收益加成
    ultCharge: number;     // 大招充能速度加成
    range: number;         // 自动施法范围加成
    waveSpeed: number;     // 刀波飞行速度加成
    contactResist: number; // 近身受击伤害减免
    pierce: number;        // 刀波穿透加成（作用于所有刀光）
}

export interface SkinDef {
    key: string;
    name: string;
    fragmentCost: number;
    tagline: string; // 卡面唯一一句核心卖点
    lore: string;    // 属性详情里的人物描述
    stats: SkinStats;
}

export const SKINS: SkinDef[] = [
    {
        key: 'default', name: '焚誓者', fragmentCost: 0, tagline: '攻守均衡的基础战士。',
        lore: '从灰烬里爬出来的新兵，肩上还留着锁链磨出的旧疤。他不问王座属于谁，只知道向前挥斧，直到最后一头野兽倒在焦土上。',
        stats: { atk: 0.02, goldGain: 0, ultCharge: 0, range: 0, waveSpeed: 0, contactResist: 0, pierce: 0 },
    },
    {
        key: 'gapblade', name: '隙刃', fragmentCost: 30, tagline: '刀光更快，出手更利。',
        lore: '刀锋在他手里像一道会呼吸的裂隙，风还没起，敌人已被从中分开。他只信一击定生死，从不给对手第二次呼吸的机会。',
        stats: { atk: 0.03, goldGain: 0, ultCharge: 0, range: 0, waveSpeed: 0.05, contactResist: 0, pierce: 0 },
    },
    {
        key: 'stormtongue', name: '雷语', fragmentCost: 90, tagline: '风暴充能更快，大招更早落下。',
        lore: '雷声顺着掌纹低鸣，风暴是他与荒野的约定。他背着锁链的记忆，也握着不再跪伏的誓约，在焦土上唤来雷雨。',
        stats: { atk: 0, goldGain: 0, ultCharge: 0.08, range: 0.03, waveSpeed: 0, contactResist: 0, pierce: 0 },
    },
    {
        key: 'bloodbind', name: '血缚', fragmentCost: 250, tagline: '近身血战，受伤更少。',
        lore: '狂血在血管里烧了半生，他从不后退半步。哪怕浑身是伤，也要把最后一口气砸进敌人的面门。',
        stats: { atk: 0.03, goldGain: 0, ultCharge: 0, range: 0, waveSpeed: 0, contactResist: 0.05, pierce: 0 },
    },
    {
        key: 'ashcrown', name: '烬冠', fragmentCost: 650, tagline: '战利丰厚，军资滚滚。',
        lore: '暗金王座由无数战旗与骸骨铸成，他坐在焦土中央俯视荒原。烬冠一声令下，斧刃便会吞没黎明。',
        stats: { atk: 0.02, goldGain: 0.08, ultCharge: 0, range: 0, waveSpeed: 0, contactResist: 0, pierce: 0 },
    },
];

export function skinDef(key: string): SkinDef {
    return SKINS.find(s => s.key === key) || SKINS[0];
}

export function skinStats(key: string): SkinStats {
    return skinDef(key).stats;
}

// 已解锁皮肤属性累加；外观仍只看当前选中的皮肤
export function aggregateSkinStats(unlocked: string[]): SkinStats {
    const out: SkinStats = {
        atk: 0, goldGain: 0, ultCharge: 0, range: 0, waveSpeed: 0, contactResist: 0, pierce: 0,
    };
    for (const s of SKINS) {
        if (unlocked.indexOf(s.key) < 0) continue;
        out.atk += s.stats.atk;
        out.goldGain += s.stats.goldGain;
        out.ultCharge += s.stats.ultCharge;
        out.range += s.stats.range;
        out.waveSpeed += s.stats.waveSpeed;
        out.contactResist += s.stats.contactResist;
        out.pierce += s.stats.pierce;
    }
    return out;
}

export interface SkinTrait {
    label: string;
    value: string;
    kind: 'atk' | 'def' | 'base';
}

// 属性文案由数值统一派生；卡面上不再逐条展示，只在详情里列出
export function statsTraits(s: SkinStats): SkinTrait[] {
    const out: SkinTrait[] = [];
    if (s.atk) out.push({ label: '攻击力', value: `+${Math.round(s.atk * 100)}%`, kind: 'atk' });
    if (s.goldGain) out.push({ label: '军资收益', value: `+${Math.round(s.goldGain * 100)}%`, kind: 'atk' });
    if (s.ultCharge) out.push({ label: '大招充能', value: `+${Math.round(s.ultCharge * 100)}%`, kind: 'atk' });
    if (s.range) out.push({ label: '攻击范围', value: `+${Math.round(s.range * 100)}%`, kind: 'atk' });
    if (s.waveSpeed) out.push({ label: '刀波飞行速度', value: `+${Math.round(s.waveSpeed * 100)}%`, kind: 'atk' });
    if (s.pierce) out.push({ label: '刀波穿透', value: `+${s.pierce}`, kind: 'atk' });
    if (s.contactResist) out.push({ label: '近身受击伤害', value: `-${Math.round(s.contactResist * 100)}%`, kind: 'def' });
    if (!out.length) out.push({ label: '均衡配置', value: '无额外加成', kind: 'base' });
    return out;
}

export function skinTraits(key: string): SkinTrait[] {
    return statsTraits(skinStats(key));
}

export interface PermUpgrade {
    key: string;
    name: string;
    base: number;
    maxLv: number;
    desc: (lv: number) => string;
    next: (lv: number) => string;
    // 三线分组；旧条目没有该字段，不进入成长页
    line?: 'econ' | 'build' | 'survive';
}

export const PERM_LINES: { key: 'econ' | 'build' | 'survive'; name: string; desc: string; color: string }[] = [
    { key: 'econ', name: '经济线', desc: '军资与宝箱', color: '#FFC857' },
    { key: 'build', name: '构筑线', desc: '开局与选卡', color: '#8FB4D9' },
    { key: 'survive', name: '生存线', desc: '复活与生命', color: '#6FD9B8' },
];

// 怒潮传承：缓指数成长，每级 ×1.033（Lv100 约 ×25.7，不再出现 1e30 溢出）
export const WARCRY_GROWTH = 1.033;

export const PERM_UPGRADES: PermUpgrade[] = [
    { key: 'grip', name: '碎骨之握', base: 100, maxLv: 100, desc: lv => `每杀 1 只怪，军资计数 +${1 + lv}`, next: lv => `+${1 + lv + 1}` },
    { key: 'blood', name: '古魂之血', base: 80, maxLv: 100, desc: lv => `刀光数量 ${2 + lv} 道`, next: lv => `+1 道（${2 + lv + 1} 道）` },
    {
        key: 'warcry', name: '怒潮传承', base: 120, maxLv: 100,
        desc: lv => `攻击力 +${formatNum((Math.pow(WARCRY_GROWTH, lv) - 1) * 100)}%（每级 ×${WARCRY_GROWTH}）`,
        next: lv => `+${formatNum((Math.pow(WARCRY_GROWTH, lv + 1) - 1) * 100)}%`,
    },
    { key: 'rageheart', name: '狂暴之心', base: 200, maxLv: 100, desc: lv => `狂暴时长 ${10 + lv}s`, next: lv => `${10 + lv + 1}s` },
    { key: 'range', name: '战斗饥渴', base: 150, maxLv: 100, desc: lv => `刀光速度 +${lv * 8}%`, next: lv => `+${(lv + 1) * 8}%` },
    {
        key: 'gold', name: '军资征收', base: 100, maxLv: 5, line: 'econ',
        desc: lv => `军资获取 +${lv * 10}%`, next: lv => `+${(lv + 1) * 10}%`,
    },
    {
        key: 'loot', name: '掉落品质', base: 100, maxLv: 5, line: 'econ',
        desc: lv => `稀有卡提前 ${lv * 2} 级出现`,
        next: lv => `提前 ${(lv + 1) * 2} 级`,
    },
    {
        key: 'chest', name: '宝箱加成', base: 100, maxLv: 5, line: 'econ',
        desc: lv => `精英/首领宝箱掉落率 +${lv * 8}%`,
        next: lv => `+${(lv + 1) * 8}%`,
    },
    {
        key: 'starter', name: '开局赠卡', base: 200, maxLv: 3, line: 'build',
        desc: lv => (lv > 0 ? `开局免费 ${lv} 张随机卡` : '开局不赠卡'),
        next: lv => `开局免费 ${lv + 1} 张随机卡`,
    },
    {
        key: 'reroll', name: '重抽次数', base: 200, maxLv: 3, line: 'build',
        desc: lv => `三选一可重抽 ${lv} 次`,
        next: lv => `可重抽 ${lv + 1} 次`,
    },
    {
        key: 'pool', name: '卡池扩容', base: 200, maxLv: 2, line: 'build',
        desc: lv => (lv > 0 ? `本命卡上限 +${lv}（需在图鉴设置本命卡）` : '需在图鉴设置本命卡'),
        next: lv => `本命卡上限再 +1（需在图鉴设置）`,
    },
    {
        key: 'revive', name: '免死符', base: 150, maxLv: 2, line: 'survive',
        desc: lv => `每局多 ${lv} 次复活`,
        next: lv => `每局多 ${lv + 1} 次复活`,
    },
    {
        key: 'shield', name: '开局护盾', base: 150, maxLv: 3, line: 'survive',
        desc: lv => `开局无敌 ${lv * 5} 秒`,
        next: lv => `开局无敌 ${(lv + 1) * 5} 秒`,
    },
    {
        key: 'hp', name: '生命底子', base: 150, maxLv: 5, line: 'survive',
        desc: lv => `开局血量 +${lv * 20}%`,
        next: lv => `+${(lv + 1) * 20}%`,
    },
];

// 成长页：按三线分组，仅展示带 line 的节点
export function permUpgradesOf(line: 'econ' | 'build' | 'survive'): PermUpgrade[] {
    return PERM_UPGRADES.filter(u => u.line === line);
}
// BOSS 宝箱：每级 +8% 掉落率（与旧掉落品质分离）
export function chestDropBonus(lv: number): number {
    return Math.max(0, lv) * 0.08;
}
// 稀有卡提前出现：每级让卡池解锁等级提前 2 级
export function cardUnlockBonus(lv: number): number {
    return Math.max(0, Math.floor(lv)) * 2;
}
export function starterCardCount(lv: number): number {
    return Math.max(0, Math.floor(lv));
}
export function rerollCount(lv: number): number {
    return Math.max(0, Math.floor(lv));
}
export function hpBaseMult(lv: number): number {
    return 1 + Math.max(0, Math.floor(lv)) * 0.2;
}
export function shieldSeconds(lv: number): number {
    return Math.max(0, Math.floor(lv)) * 5;
}
export function reviveCount(lv: number): number {
    return Math.max(0, Math.floor(lv));
}

// 天赋单级费用：ceil(base × 1.45^lv)，经济 base100、构筑 base200、生存 base150
const TALENT_COST_GROWTH = 1.45;
export function upgradePrice(base: number, lv: number): number {
    const n = Math.max(0, Math.floor(lv));
    return Math.ceil(base * Math.pow(TALENT_COST_GROWTH, n));
}

// 天赋 0→lv 的累计应投入：按实际费用公式逐级累加，用于旧档退款基数补算
export function talentSpentTotal(base: number, lv: number): number {
    let sum = 0;
    for (let i = 0; i < Math.max(0, Math.floor(lv)); i++) sum += upgradePrice(base, i);
    return sum;
}

export function killValue(u: Record<string, number>): number {
    return 1 + (u['grip'] || 0);
}
export function ragePerKill(_u: Record<string, number>): number {
    return 5;
}
// 先祖之血：基础 2 道，每级再增加 1 道同时放出的普攻刀光
export function bladeCount(u: Record<string, number>): number {
    return 2 + Math.max(0, Math.floor(u['blood'] || 0));
}
// 怒潮传承：缓指数成长，每级 ×1.033（Lv100 约 ×25.7，不再出现 1e30 溢出）
export function warcryBonusAt(lv: number): number {
    return Math.pow(WARCRY_GROWTH, Math.max(0, Math.floor(lv))) - 1;
}
export function warcryAtkBonus(u: Record<string, number>): number {
    return warcryBonusAt(Math.floor(u['warcry'] || 0));
}
export function rageDurationMs(u: Record<string, number>): number {
    return 10000 + (u['rageheart'] || 0) * 1000;
}
// 战斗饥渴：只提高刀光飞行速度，与皮肤刀波速度叠乘
export function waveSpeedMult(u: Record<string, number>): number {
    return 1 + (u['range'] || 0) * 0.08;
}
export function goldMultiplier(u: Record<string, number>): number {
    return 1 + (u['gold'] || 0) * 0.1;
}
// 寒霜锁链：刀光命中几率冰冻（每级 +0.5%，Lv100 50%），目标减速 50%
export function talentFreezeChance(lv: number): number {
    return Math.min(0.5, Math.max(0, lv) * 0.005);
}

// ===== 局内成长（方案 A 幸存者化）=====
// 击杀给经验、升级三选一；卡池按五条流派分组，每组 2 张常规卡 + 1 张专属卡
// 三围只来自局内三选一，不再由觉醒/旧天赋折算开局

export type School = 'swarm' | 'pierce' | 'burst' | 'skill' | 'control';
export const SCHOOLS: { key: School; name: string }[] = [
    { key: 'swarm', name: '铺场流' },
    { key: 'pierce', name: '贯穿流' },
    { key: 'burst', name: '爆发流' },
    { key: 'skill', name: '技能流' },
    { key: 'control', name: '控制流' },
];
// 流派图鉴每栏底部的一句定位
export const SCHOOL_TAGLINES: Record<string, string> = {
    swarm: '靠数量与出刀频率铺满屏幕',
    pierce: '一线贯穿，穿透越多收益越高',
    burst: '高暴击与收割，专吃残血精英',
    skill: '能量与怒潮叠加，技能更狠',
    control: '减速与弹射，把怪压在栅栏外',
};
// 某流派累计投入卡等级达到该值，HUD 亮出流派成型标识
export const SCHOOL_DONE_THRESHOLD = 6;
export function schoolName(key: string): string {
    const s = SCHOOLS.find(x => x.key === key);
    return s ? s.name : '';
}

export interface CardDef {
    key: string;
    name: string;
    school: School;
    weight: number; // 抽取权重
    maxLv: number;  // 单卡等级上限
    minLv: number;  // 玩家等级达到后才进入卡池
}

// 15 张：五流派各 3 张，专属卡权重 5、Lv5 后出现
export const CARD_DEFS: CardDef[] = [
    // 铺场流：靠数量与出刀频率铺满屏幕
    { key: 'blades', name: '裂空·刀数', school: 'swarm', weight: 12, maxLv: 5, minLv: 1 },
    { key: 'bladeHaste', name: '疾斩·刀速', school: 'swarm', weight: 12, maxLv: 8, minLv: 1 },
    { key: 'volley', name: '万刃·齐射', school: 'swarm', weight: 5, maxLv: 3, minLv: 5 },
    // 贯穿流：一条线穿到底
    { key: 'pierce', name: '破甲·穿透', school: 'pierce', weight: 12, maxLv: 5, minLv: 1 },
    { key: 'width', name: '刀势·宽度', school: 'pierce', weight: 10, maxLv: 6, minLv: 1 },
    { key: 'pierceMastery', name: '贯穿斩', school: 'pierce', weight: 5, maxLv: 1, minLv: 5 },
    // 爆发流：暴击与收割
    { key: 'crit', name: '毁灭·暴击', school: 'burst', weight: 12, maxLv: 10, minLv: 1 },
    { key: 'lifesteal', name: '赤汲·吸血', school: 'burst', weight: 10, maxLv: 10, minLv: 1 },
    { key: 'execute', name: '断末', school: 'burst', weight: 5, maxLv: 1, minLv: 5 },
    // 技能流：大招与狂暴
    { key: 'energy', name: '充能·能量', school: 'skill', weight: 12, maxLv: 8, minLv: 1 },
    { key: 'warcry', name: '怒潮·强度', school: 'skill', weight: 10, maxLv: 8, minLv: 1 },
    { key: 'chargeCore', name: '充能核心', school: 'skill', weight: 5, maxLv: 1, minLv: 5 },
    // 控制流：减速、射程与弹射
    { key: 'slow', name: '霜蚀·减速', school: 'control', weight: 12, maxLv: 3, minLv: 1 },
    { key: 'range', name: '控场·范围', school: 'control', weight: 10, maxLv: 6, minLv: 1 },
    { key: 'frostBounce', name: '霜蚀·弹射', school: 'control', weight: 5, maxLv: 1, minLv: 5 },
];

export function cardDef(key: string): CardDef | undefined {
    return CARD_DEFS.find(c => c.key === key);
}

// 当前等级的实际效果文案；选择卡面与只读成长面板共用
export function cardEffect(key: string, lv: number): string {
    const n = Math.max(0, Math.floor(lv));
    switch (key) {
        case 'blades': return `齐射 ${2 + n} 道`;
        case 'bladeHaste': return `出刀速度 +${n * 8}%`;
        case 'volley': return `每轮额外齐射 +${n} 道`;
        case 'pierce': return `穿透 ${1 + n} 个目标`;
        case 'width': return `刀光宽度 +${n * 12}%`;
        case 'pierceMastery': return n > 0 ? '穿透命中伤害不衰减' : '未获得';
        case 'crit': return `暴击 +${n * 3}%，爆伤 +${(n * 0.1).toFixed(1)}x`;
        case 'lifesteal': return `击杀回复 ${(n * 0.5).toFixed(1)}% 最大生命`;
        case 'execute': return n > 0 ? '血量低于 25% 直接斩杀' : '未获得';
        case 'energy': return `大招能量获取 +${n * 8}%`;
        case 'warcry': return `技能强度 +${n * 10}%`;
        case 'chargeCore': return n > 0 ? '能量获取 +30%' : '未获得';
        case 'slow': return n > 0 ? `命中 ${Math.round((0.25 + 0.15 * (n - 1)) * 100)}% 减速 35%` : '未获得';
        case 'range': return `刀光射程 +${n * 8}%`;
        case 'frostBounce': return n > 0 ? '减速目标命中后弹射一次' : '未获得';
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
    hp: 'lifesteal',
    regen: 'lifesteal',
    critRate: 'crit',
    haste: 'bladeHaste',
    bounce: 'frostBounce',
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

// 三选一：从技能池（全部可抽取卡）按权重不重复随机抽 count 张，不再按流派固定 2+1。
export function pickCards(level: number, lvOf: (key: string) => number, _focus: School, count = 3,
    unlockBonus = 0, maxOf?: (key: string) => number): CardDef[] {
    const drawable = CARD_DEFS.filter(c => level + unlockBonus >= c.minLv
        && lvOf(c.key) < (maxOf ? maxOf(c.key) : c.maxLv));
    const out: CardDef[] = [];
    const rest = drawable.slice();
    while (out.length < count && rest.length > 0) {
        let total = 0;
        for (const c of rest) total += c.weight;
        let r = Math.random() * total;
        let idx = rest.length - 1;
        for (let i = 0; i < rest.length; i++) {
            r -= rest[i].weight;
            if (r <= 0) { idx = i; break; }
        }
        out.push(rest.splice(idx, 1)[0]);
    }
    return out;
}


// ===== 旧觉醒条目：仅用于旧档返点与字段兼容 =====
export const AWAKEN_UPGRADES: { key: string; name: string }[] = [
    { key: 'haste', name: '疾风连斩' },
    { key: 'haste2', name: '残影斩' },
    { key: 'leech', name: '鲜血渴望' },
    { key: 'leech2', name: '背水一战' },
    { key: 'crit', name: '毁灭暴击' },
    { key: 'crit2', name: '处决印记' },
];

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

// ===== 旧「觉醒」等级：仅用于移除觉醒页时的一次性返点 =====
// 返点按现行费用曲线逐级累加，1:1 折成军资，不再提供战斗属性。
// 单条 0→100 约 3.1e12 点、6 条合计约 1.85e13 点。
const AWAKEN_COST_GROWTH = 1.3085;
export function awakenUpgradeCost(lv: number): number {
    const n = Math.max(0, Math.floor(lv));
    return Math.ceil(2 * Math.pow(AWAKEN_COST_GROWTH, n));
}

// 觉醒 0→lv 的累计应投入：按实际费用公式逐级累加（与返点口径一致）
export function awakenSpentTotal(lv: number): number {
    let sum = 0;
    const n = Math.max(0, Math.floor(lv));
    for (let i = 0; i < n; i++) sum += awakenUpgradeCost(i);
    return sum;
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

// ===== 关卡模式：10 章 × 10 关，共 100 个固定难度 =====
export interface StageDef {
    id: number;
    chapter: number;
    stageInChapter: number;
    difficulty: number;
    durationSec: number;
    /** 每波小怪数量；普通关最后一波另加 1 精英，章末关另加指定 BOSS */
    waves: number[];
    ticket: number;
    firstGold: number;
    repeatGold: number;
    firstAchv: number;
    bossKey?: string;
}

const STAGE_CHAPTER_DURATION = [90, 120, 150, 165, 180, 195, 210, 225, 240, 255];
const STAGE_CHAPTER_WAVES = [5, 6, 7, 7, 8, 8, 9, 9, 10, 10];
const STAGE_WAVES_PER_STAGE = 100;
const STAGE_CHAPTER_BOSS = [
    'elite_oathburn', 'elite_gapblade', 'elite_stormtongue', 'elite_bloodbind',
    'big_ridgebreak', 'big_rimebite', 'big_abysswake', 'big_marrowrot',
    'big_crimsonfall', 'super_lastember',
];

function stageRound50(n: number): number {
    return Math.max(0, Math.round(n / 50) * 50);
}

export const STAGE_DEFS: StageDef[] = Array.from({ length: 100 }, (_, i) => {
    const id = i + 1;
    const chapter = Math.floor(i / 10) + 1;
    const stageInChapter = i % 10 + 1;
    const rewardDurationSec = STAGE_CHAPTER_DURATION[chapter - 1];
    const waveCount = STAGE_CHAPTER_WAVES[chapter - 1];
    // 沿用原先每波的时间预算；奖励基数仍使用原时长，避免增加波数导致奖励膨胀。
    const durationSec = Math.ceil(rewardDurationSec * STAGE_WAVES_PER_STAGE / waveCount);
    const base = 300 * rewardDurationSec / 60 * (1 + 0.3 * (chapter - 1));
    const ticket = stageRound50(base * Math.min(0.60, 1 / 3 + (chapter - 1) / 8));
    const repeatGold = stageRound50(base * (1 + (chapter - 1) / 6));
    return {
        id,
        chapter,
        stageInChapter,
        difficulty: id,
        durationSec,
        waves: Array.from({ length: STAGE_WAVES_PER_STAGE }, (_, w) =>
            6 + chapter + 2 * Math.min(w, waveCount - 1)),
        ticket,
        firstGold: repeatGold * 2,
        repeatGold,
        firstAchv: chapter <= 3 ? [10, 15, 25][chapter - 1] : 25 + 5 * (chapter - 3),
        bossKey: stageInChapter === 10 ? STAGE_CHAPTER_BOSS[chapter - 1] : undefined,
    };
});

export function getStageDef(id: number): StageDef | null {
    return Number.isInteger(id) && id >= 1 && id <= STAGE_DEFS.length ? STAGE_DEFS[id - 1] : null;
}

export const WAVE_NAMES = ['普通适应', '快速突袭', '高血压进', '混编围攻'];

// 数字缩写：每 4 位一档——万、亿、万亿、亿亿、万亿亿、亿亿亿……
// 一律取整（小数直接舍去）；极大值同样按档位拼接后缀，不输出科学计数法。
export function formatNum(n: number, _roundUp = false): string {
    if (!isFinite(n)) return '0';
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
