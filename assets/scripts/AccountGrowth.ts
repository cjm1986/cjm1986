// 账号等级与六项基础特训：配置只负责名称、上限、费用和显示，不直接修改存档。
export const ACCOUNT_LEVEL_MAX = 60;
export const ACCOUNT_LEVEL_COST_BASE = 100;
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
    { key: 'attack', name: '攻击', maxLv: 50, baseCost: 30, costGrowth: 1.35 },
    { key: 'hp', name: '生命', maxLv: 50, baseCost: 25, costGrowth: 1.35 },
    { key: 'haste', name: '攻速', maxLv: 50, baseCost: 35, costGrowth: 1.35 },
    { key: 'lifesteal', name: '吸血', maxLv: 30, baseCost: 45, costGrowth: 1.38 },
    { key: 'critRate', name: '爆率', maxLv: 30, baseCost: 50, costGrowth: 1.38 },
    { key: 'critDamage', name: '爆伤', maxLv: 30, baseCost: 55, costGrowth: 1.38 },
];

export function getAccountStatDef(key: string): AccountStatDef | undefined {
    return ACCOUNT_STAT_DEFS.find(def => def.key === key);
}

export function accountLevelCost(level: number): number | null {
    const lv = Math.floor(level);
    if (lv < 1 || lv >= ACCOUNT_LEVEL_MAX) return null;
    return Math.ceil(ACCOUNT_LEVEL_COST_BASE * Math.pow(ACCOUNT_LEVEL_COST_GROWTH, lv - 1));
}

// 账号等级转化为战斗内永久军资每秒产量：初始 4/秒，随等级与称号（每 10 级一阶）阶梯式增长。
// 曲线整体压到「一关 6 分钟的局内产出 ≈ 关卡结算奖励」的量级，避免局内挂机压过关卡/挂机/商店。
const ACCOUNT_INCOME_TIER_BASE = [4, 8, 14, 22, 34, 52];
const ACCOUNT_INCOME_TIER_STEP = [0.5, 0.8, 1.2, 1.8, 2.6, 4];

export function accountCoinsPerSecond(level: number): number {
    const lv = Math.max(1, Math.min(ACCOUNT_LEVEL_MAX, Math.floor(level)));
    const tier = Math.min(ACCOUNT_INCOME_TIER_BASE.length - 1, Math.floor((lv - 1) / 10));
    const tierLv = (lv - 1) % 10; // 阶内 0..9，阶首不累加
    // 取整：面板直接显示整数「军资/秒」，累计仍按真实秒数结算
    return Math.round(ACCOUNT_INCOME_TIER_BASE[tier] + ACCOUNT_INCOME_TIER_STEP[tier] * tierLv);
}

// 每 10 级一个称号阶段；等级数字统一显示在称号前，称号后不再重复“X 级”。
export function accountTitle(level: number): string {
    const lv = Math.max(1, Math.min(ACCOUNT_LEVEL_MAX, Math.floor(level)));
    const index = Math.min(ACCOUNT_TITLES.length - 1, Math.floor((lv - 1) / 10));
    return ACCOUNT_TITLES[index];
}

export function accountStatCost(def: AccountStatDef, level: number): number | null {
    const lv = Math.max(0, Math.floor(level));
    if (lv >= def.maxLv) return null;
    return Math.ceil(def.baseCost * Math.pow(def.costGrowth, lv));
}

// 局内继续提升六项特训：只在本局生效，因此费用不再套用局外指数曲线，
// 改为线性低价（第 1 级 60，之后每级 +40），与本局可获得的收益同量级。
export const RUN_ACCOUNT_STAT_COST_BASE = 60;
export const RUN_ACCOUNT_STAT_COST_STEP = 40;

// 局外主界面成长栏的统一布局与文字规格（720 设计宽度）；局内常驻栏、特训弹窗和武器页复用。
export const ACCOUNT_PANEL = {
    width: 696,
    // 属性栏整体高度上下收窄 16px，局内常驻栏、特训弹窗与局外主界面共用。
    height: 258,
    barY: 94,
    dividerY: 62,
    firstRowY: 23,
    rowGap: 58,
    rowHeight: 64,
    colW: 330,
    colX: [-165, 165] as const,
    iconX: -140,
    iconSize: 40,
    textLeft: -107,
    // 名称、当前值、下一行名称按 29px 等距排列，避免行间松紧不一。
    nameY: 15,
    valueY: -14,
    nameFontSize: 23,
    valueFontSize: 18,
    nameW: 78,
    valueW: 96,
    nameColor: '#FFF1D6',
    valueColor: '#D5C6AE',
    costIconX: 3,
    costX: 60,
    costW: 80,
    costH: 44,
    plusX: 137,
    plusSize: 38,
    levelTitleX: -187,
    balanceIconX: -48,
    balanceX: 4,
    levelCostIconX: 72,
    levelCostX: 170,
    levelCostW: 136,
    levelPlusX: 302,
    levelPlusSize: 40,
} as const;

export function runAccountStatCost(def: AccountStatDef, level: number): number | null {
    const lv = Math.max(0, Math.floor(level));
    if (lv >= def.maxLv) return null;
    return RUN_ACCOUNT_STAT_COST_BASE + RUN_ACCOUNT_STAT_COST_STEP * lv;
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

export function accountStatValue(key: AccountStatKey, lv: number, flatBonus = 0): string {
    const n = Math.max(0, Math.floor(lv));
    const bonus = Math.max(0, Math.floor(flatBonus));
    switch (key) {
        case 'attack': return `${Math.round(accountAttackValue(n) + bonus)}`;
        case 'hp': return `${Math.round(ACCOUNT_BASE_HP + accountHpBonus(n) + bonus)}`;
        case 'haste': return `${trimPercent(accountHasteBonus(n) * 100)}%`;
        case 'lifesteal': return `${trimPercent(accountLifestealPerKill(n) * 100)}%`;
        case 'critRate': return `${trimPercent(accountCritRateBonus(n) * 100)}%`;
        case 'critDamage': return `${Math.round((ACCOUNT_BASE_CRIT_DAMAGE + accountCritDamageBonus(n)) * 100)}%`;
    }
}
