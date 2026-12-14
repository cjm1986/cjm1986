// 账号等级与六项基础特训：配置只负责名称、上限、费用和显示，不直接修改存档。
export const ACCOUNT_LEVEL_MAX = 60;
export const ACCOUNT_LEVEL_COST_BASE = 500;
export const ACCOUNT_LEVEL_COST_GROWTH = 1.22;

// 原创西式奇幻军衔，只借鉴阶位成长的感觉，不使用既有魔兽阵营、地名或人物称号。
export const ACCOUNT_TITLES = [
    '炉火侍从',
    '边地游侠',
    '铁誓卫士',
    '远征军官',
    '屠龙勇者',
    '符文领主',
];

export type AccountStatKey =
    | 'attack'
    | 'hp'
    | 'haste'
    | 'lifesteal'
    | 'critRate'
    | 'critDamage';

export interface AccountStatDef {
    key: AccountStatKey;
    name: string;
    maxLv: number;
    baseCost: number;
    costGrowth: number;
}

export const ACCOUNT_STAT_DEFS: AccountStatDef[] = [
    { key: 'attack', name: '攻击', maxLv: 50, baseCost: 120, costGrowth: 1.35 },
    { key: 'hp', name: '生命', maxLv: 50, baseCost: 100, costGrowth: 1.35 },
    { key: 'haste', name: '攻速', maxLv: 50, baseCost: 140, costGrowth: 1.35 },
    { key: 'lifesteal', name: '吸血', maxLv: 30, baseCost: 180, costGrowth: 1.38 },
    { key: 'critRate', name: '爆率', maxLv: 30, baseCost: 200, costGrowth: 1.38 },
    { key: 'critDamage', name: '爆伤', maxLv: 30, baseCost: 220, costGrowth: 1.38 },
];

export function getAccountStatDef(key: string): AccountStatDef | undefined {
    return ACCOUNT_STAT_DEFS.find(def => def.key === key);
}

export function accountLevelCost(level: number): number | null {
    const lv = Math.floor(level);
    if (lv < 1 || lv >= ACCOUNT_LEVEL_MAX) return null;
    return Math.ceil(ACCOUNT_LEVEL_COST_BASE * Math.pow(ACCOUNT_LEVEL_COST_GROWTH, lv - 1));
}

// 每 10 级一个称号阶段：阶段内显示 1～10 级，例如第 21 级为「边地游侠 1 级」。
export function accountTitle(level: number): string {
    const lv = Math.max(1, Math.min(ACCOUNT_LEVEL_MAX, Math.floor(level)));
    const index = Math.min(ACCOUNT_TITLES.length - 1, Math.floor((lv - 1) / 10));
    const tierLv = (lv - 1) % 10 + 1;
    return `${ACCOUNT_TITLES[index]} ${tierLv} 级`;
}

export function accountStatCost(def: AccountStatDef, level: number): number | null {
    const lv = Math.max(0, Math.floor(level));
    if (lv >= def.maxLv) return null;
    return Math.ceil(def.baseCost * Math.pow(def.costGrowth, lv));
}

// 账号等级转化为局内金币每秒产量：1 级 1/秒，每升 1 级增加 1/秒。
export function accountCoinsPerSecond(level: number): number {
    return Math.max(1, Math.floor(level));
}

// 基础特训使用固定成长：攻击 +50/级，生命 +500/级。
export const ACCOUNT_BASE_ATTACK = 100;
export const ACCOUNT_BASE_HP = 100;
export const ACCOUNT_BASE_CRIT_DAMAGE = 2;

export function accountAttackBonus(lv: number): number {
    return Math.max(0, Math.floor(lv)) * 50;
}

export function accountAttackValue(lv: number): number {
    return ACCOUNT_BASE_ATTACK + accountAttackBonus(lv);
}

export function accountHpBonus(lv: number): number {
    return Math.max(0, Math.floor(lv)) * 500;
}

// 攻速 +0.05%/级；返回与局内攻速加成一致的小数。
export function accountHasteBonus(lv: number): number {
    return Math.max(0, Math.floor(lv)) * 0.0005;
}

// 与局内吸血同口径：每级按击杀数回复最大生命的 0.5%。
export function accountLifestealPerKill(lv: number): number {
    return Math.max(0, Math.floor(lv)) * 0.005;
}

export function accountCritRateBonus(lv: number): number {
    return Math.max(0, Math.floor(lv)) * 0.005;
}

// 爆伤 +5%/级；返回暴击倍率增量，0.05 表示 5 个百分点。
export function accountCritDamageBonus(lv: number): number {
    return Math.max(0, Math.floor(lv)) * 0.05;
}

function trimPercent(value: number, digits = 2): string {
    return value.toFixed(digits).replace(/\.?0+$/, '');
}

export function accountStatValue(key: AccountStatKey, lv: number): string {
    const n = Math.max(0, Math.floor(lv));
    switch (key) {
        case 'attack': return `${Math.round(accountAttackValue(n))}`;
        case 'hp': return `${Math.round(ACCOUNT_BASE_HP + accountHpBonus(n))}`;
        case 'haste': return `${trimPercent(accountHasteBonus(n) * 100)}%`;
        case 'lifesteal': return `${trimPercent(accountLifestealPerKill(n) * 100)}%`;
        case 'critRate': return `${trimPercent(accountCritRateBonus(n) * 100)}%`;
        case 'critDamage': return `${Math.round((ACCOUNT_BASE_CRIT_DAMAGE + accountCritDamageBonus(n)) * 100)}%`;
    }
}
