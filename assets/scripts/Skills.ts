// 技能系统配置：具体技能后续直接加入 SKILL_DEFS。
// 等级从 0 开始；baseCost 是 0→1 的军资费用，之后按 costGrowth 逐级增长。
export interface SkillDef {
    key: string;
    name: string;
    maxLv: number;
    baseCost: number;
    costGrowth?: number;
    desc?: (lv: number) => string;
    next?: (lv: number) => string;
}

// 当前尚未投放具体技能。为空时，存档只保留空技能表，升级接口返回 invalid。
export const SKILL_DEFS: SkillDef[] = [];

export function getSkillDef(key: string): SkillDef | undefined {
    return SKILL_DEFS.find(skill => skill.key === key);
}

export function skillCostGrowth(skill: SkillDef): number {
    return skill.costGrowth ?? 1.45;
}

// 从 lv 升到 lv + 1 的费用；已满级时调用方必须先拦截。
export function skillUpgradePrice(skill: SkillDef, lv: number): number {
    const level = Math.max(0, Math.floor(lv));
    const base = Math.max(0, Math.floor(skill.baseCost));
    return Math.ceil(base * Math.pow(skillCostGrowth(skill), level));
}
