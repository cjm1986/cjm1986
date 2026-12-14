// 大招与狂暴矩阵成长：共用皮肤碎片，矩阵等级独立保留。
export type MatrixKind = 'ult' | 'rage';
export type MatrixStatKey = 'attack' | 'haste' | 'slow' | 'duration'
    | 'critRate' | 'critDamage';

export interface MatrixStatDef {
    key: MatrixStatKey;
    name: string;
    maxLv: number;
    baseCost: number;
    costGrowth: number;
}

export const MATRIX_MAX_LV = 50;

export const MATRIX_DEFS: Record<MatrixKind, {
    name: string;
    fragmentName: string;
    color: string;
    stats: MatrixStatDef[];
}> = {
    ult: {
        name: '大招', fragmentName: '皮肤碎片', color: '#55B9F4',
        stats: [
            { key: 'attack', name: '攻击', maxLv: MATRIX_MAX_LV, baseCost: 20, costGrowth: 1.28 },
            { key: 'haste', name: '充能', maxLv: MATRIX_MAX_LV, baseCost: 20, costGrowth: 1.28 },
            { key: 'slow', name: '减速', maxLv: 30, baseCost: 10, costGrowth: 1.3 },
            { key: 'duration', name: '时长', maxLv: 30, baseCost: 10, costGrowth: 1.3 },
        ],
    },
    rage: {
        name: '狂暴', fragmentName: '皮肤碎片', color: '#F06A5E',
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

export function ultChargeBonus(lv: number): number {
    return Math.max(0, Math.floor(lv)) * 0.04;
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

export function matrixStatValue(kind: MatrixKind, key: MatrixStatKey, lv: number): string {
    const n = Math.max(0, Math.floor(lv));
    if (kind === 'ult') {
        switch (key) {
            case 'attack': return `+${Math.round(ultAttackBonus(n) * 100)}%`;
            case 'haste': return `+${Math.round(ultChargeBonus(n) * 100)}%`;
            case 'slow': return `${Math.round(ultSlowRatio(n) * 100)}%`;
            case 'duration': return `${(ultSlowDurationMs(n) / 1000).toFixed(1)}s`;
            default: return '—';
        }
    }
    switch (key) {
        case 'attack': return `+${Math.round(rageAttackBonus(n) * 100)}%`;
        case 'haste': return `+${Math.round(rageHasteBonus(n) * 100)}%`;
        case 'critRate': return `+${Math.round(rageCritRateBonus(n) * 100)}%`;
        case 'critDamage': return `+${rageCritDamageBonus(n).toFixed(1)}x`;
        default: return '—';
    }
}
