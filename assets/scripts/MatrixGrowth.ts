// 圣剑（原「大招」）与战意（原「狂暴」）矩阵成长：共用皮肤碎片，矩阵等级独立保留。
export type MatrixKind = 'ult' | 'rage';
export type MatrixStatKey = 'attack' | 'haste' | 'slow' | 'duration'
    | 'critRate' | 'critDamage';

export interface MatrixStatDef {
    key: MatrixStatKey;
    name: string;
    maxLv: number;
    baseCost: number;
    costGrowth: number;
    // 旧属性仅用于保留存档等级，不再显示在武器面板。
    legacy?: boolean;
}

export const MATRIX_MAX_LV = 50;

// 两把武器的基础释放间隔均为 60 秒；只由各自矩阵攻速与对应局内卡缩短。
const WEAPON_BASE_INTERVAL_MS: Record<MatrixKind, number> = { ult: 60000, rage: 60000 };
const WEAPON_MIN_INTERVAL_MS = 280;

export function weaponSkillIntervalMs(kind: MatrixKind, hasteLv: number, cardLv = 0): number {
    const matrixHaste = kind === 'ult' ? ultHasteBonus(hasteLv) : rageHasteBonus(hasteLv);
    // 局内卡：圣剑·连射 +40%/级，战意·强攻 +20%/级
    const cardHaste = Math.max(0, Math.floor(cardLv)) * (kind === 'ult' ? 0.4 : 0.2);
    return Math.max(WEAPON_MIN_INTERVAL_MS, Math.round(
        WEAPON_BASE_INTERVAL_MS[kind] / ((1 + matrixHaste) * (1 + cardHaste)),
    ));
}

export function weaponSkillDamageCardMult(kind: MatrixKind, cardLv: number): number {
    // 战意·强攻：每级 +50% 技能伤害（圣剑的伤害乘区在 Battle 里由圣剑·裁决单独结算）
    return kind === 'rage' ? 1 + Math.max(0, Math.floor(cardLv)) * 0.5 : 1;
}

export const MATRIX_DEFS: Record<MatrixKind, {
    name: string;
    fragmentName: string;
    color: string;
    stats: MatrixStatDef[];
}> = {
    ult: {
        name: '圣剑', fragmentName: '皮肤碎片', color: '#55B9F4',
        stats: [
            { key: 'attack', name: '攻击', maxLv: MATRIX_MAX_LV, baseCost: 20, costGrowth: 1.28 },
            { key: 'haste', name: '攻速', maxLv: MATRIX_MAX_LV, baseCost: 20, costGrowth: 1.28 },
            { key: 'critRate', name: '爆率', maxLv: 30, baseCost: 20, costGrowth: 1.3 },
            { key: 'critDamage', name: '爆伤', maxLv: 30, baseCost: 10, costGrowth: 1.3 },
            { key: 'slow', name: '减速', maxLv: 30, baseCost: 10, costGrowth: 1.3, legacy: true },
            { key: 'duration', name: '时长', maxLv: 30, baseCost: 10, costGrowth: 1.3, legacy: true },
        ],
    },
    rage: {
        name: '战意', fragmentName: '皮肤碎片', color: '#F06A5E',
        stats: [
            { key: 'attack', name: '攻击', maxLv: MATRIX_MAX_LV, baseCost: 20, costGrowth: 1.28 },
            { key: 'haste', name: '攻速', maxLv: MATRIX_MAX_LV, baseCost: 20, costGrowth: 1.28 },
            { key: 'critRate', name: '爆率', maxLv: 30, baseCost: 20, costGrowth: 1.3 },
            { key: 'critDamage', name: '爆伤', maxLv: 30, baseCost: 10, costGrowth: 1.3 },
        ],
    },
};

export function matrixStatDef(kind: MatrixKind, key: string): MatrixStatDef | undefined {
    return MATRIX_DEFS[kind].stats.find(def => def.key === key);
}

export function matrixUpgradeCost(def: MatrixStatDef, lv: number): number | null {
    const level = Math.max(0, Math.floor(lv));
    if (level >= def.maxLv) return null;
    return Math.ceil(def.baseCost * Math.pow(def.costGrowth, level));
}

export function ultAttackBonus(lv: number): number {
    return Math.max(0, Math.floor(lv)) * 0.1;
}

export function ultSlowRatio(lv: number): number {
    return Math.min(0.6, Math.max(0, Math.floor(lv)) * 0.05);
}

export function ultSlowDurationMs(lv: number): number {
    return Math.max(0, Math.floor(lv)) * 200;
}

export function rageAttackBonus(lv: number): number {
    return Math.max(0, Math.floor(lv)) * 0.1;
}

export function rageHasteBonus(lv: number): number {
    return Math.max(0, Math.floor(lv)) * 0.05;
}

export function rageCritRateBonus(lv: number): number {
    return Math.min(0.6, Math.max(0, Math.floor(lv)) * 0.02);
}

export function rageCritDamageBonus(lv: number): number {
    return Math.max(0, Math.floor(lv)) * 0.1;
}

// 圣剑与战意的属性独立计算，避免后续调整其中一把武器时串用另一把的加成。
export function ultHasteBonus(lv: number): number {
    return Math.max(0, Math.floor(lv)) * 0.05;
}

export function ultCritRateBonus(lv: number): number {
    return Math.min(0.6, Math.max(0, Math.floor(lv)) * 0.02);
}

export function ultCritDamageBonus(lv: number): number {
    return Math.max(0, Math.floor(lv)) * 0.1;
}

export function matrixStatValue(kind: MatrixKind, key: MatrixStatKey, lv: number): string {
    const n = Math.max(0, Math.floor(lv));
    switch (key) {
        case 'attack': {
            const bonus = kind === 'ult' ? ultAttackBonus(n) : rageAttackBonus(n);
            return `+${Math.round(bonus * 100)}%`;
        }
        case 'haste': {
            const bonus = kind === 'ult' ? ultHasteBonus(n) : rageHasteBonus(n);
            return `+${Math.round(bonus * 100)}%`;
        }
        case 'critRate': {
            const bonus = kind === 'ult' ? ultCritRateBonus(n) : rageCritRateBonus(n);
            return `+${Math.round(bonus * 100)}%`;
        }
        case 'critDamage': {
            const bonus = kind === 'ult' ? ultCritDamageBonus(n) : rageCritDamageBonus(n);
            return `+${bonus.toFixed(1)}x`;
        }
        case 'slow':
            return kind === 'ult' ? `${Math.round(ultSlowRatio(n) * 100)}%` : '—';
        case 'duration':
            return kind === 'ult' ? `${(ultSlowDurationMs(n) / 1000).toFixed(1)}s` : '—';
        default:
            return '—';
    }
}
