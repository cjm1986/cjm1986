import type { AccountStatKey } from './AccountGrowth';

// 技能副本掉落各技能自己的同名道具；研习后获得可装配的永久战斗精通。
// 技能等级会在战斗开局加到对应基础特训等级上，与基础特训叠加。
export interface SkillDef {
    key: string;
    name: string;
    maxLv: number;
    /** 每级研习所需同名技能道具数量的基础值 */
    baseCost: number;
    costGrowth?: number;
    stat: AccountStatKey;
    statName: string;
    desc?: (lv: number) => string;
    next?: (lv: number) => string;
}

export const SKILL_DEFS: SkillDef[] = [
    {
        key: 'mastery_attack', name: '攻击精通', stat: 'attack', statName: '攻击',
        maxLv: 10, baseCost: 1, costGrowth: 1.35,
    },
    {
        key: 'mastery_hp', name: '生命精通', stat: 'hp', statName: '生命',
        maxLv: 10, baseCost: 1, costGrowth: 1.35,
    },
    {
        key: 'mastery_haste', name: '急速精通', stat: 'haste', statName: '攻速',
        maxLv: 10, baseCost: 1, costGrowth: 1.35,
    },
    {
        key: 'mastery_lifesteal', name: '吸血精通', stat: 'lifesteal', statName: '吸血',
        maxLv: 10, baseCost: 1, costGrowth: 1.35,
    },
    {
        key: 'mastery_crit_rate', name: '暴击精通', stat: 'critRate', statName: '暴击率',
        maxLv: 10, baseCost: 1, costGrowth: 1.35,
    },
    {
        key: 'mastery_crit_damage', name: '爆伤精通', stat: 'critDamage', statName: '暴击伤害',
        maxLv: 10, baseCost: 1, costGrowth: 1.35,
    },
];

export function getSkillDef(key: string): SkillDef | undefined {
    return SKILL_DEFS.find(skill => skill.key === key);
}

export function skillCostGrowth(skill: SkillDef): number {
    return skill.costGrowth ?? 1.45;
}

// 从 lv 升到 lv + 1 的同名技能道具费用；已满级时调用方必须先拦截。
export function skillUpgradePrice(skill: SkillDef, lv: number): number {
    const level = Math.max(0, Math.floor(lv));
    const base = Math.max(0, Math.floor(skill.baseCost));
    return Math.max(1, Math.ceil(base * Math.pow(skillCostGrowth(skill), level)));
}

export function skillEffectText(skill: SkillDef, lv: number): string {
    const level = Math.max(0, Math.floor(lv));
    return level > 0
        ? `${skill.statName}等级 +${level}，装配后本局生效`
        : `研习后可装配：每级使${skill.statName}等级 +1`;
}
