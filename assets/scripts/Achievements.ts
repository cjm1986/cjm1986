import { STAGE_DEFS } from './GameData';
import { save, persist, getStageProgress } from './SaveData';

// ===== 成长页通关奖励：与章节无关，每关首次领取一次 =====
export interface StageRewardDef {
    stage: number;
    treasure: number;
    attack: number;
    hp: number;
}

export const STAGE_REWARD_TREASURE = 10;
// 成长页只做“小而稳”的固定加成：账号特训满级攻击 +2500 / 生命 +25000，
// 成长页 100 关累计 +1000 / +20000，避免免费成长反超军资养成。
export const STAGE_REWARD_ATTACK = 10;
export const STAGE_REWARD_HP = 200;

export const STAGE_REWARDS: StageRewardDef[] = STAGE_DEFS.map(def => ({
    stage: def.id,
    treasure: STAGE_REWARD_TREASURE,
    attack: STAGE_REWARD_ATTACK,
    hp: STAGE_REWARD_HP,
}));

const STAGE_REWARD_MAP = new Map(STAGE_REWARDS.map(def => [def.stage, def]));

function nonNegative(value: number): number {
    return Math.max(0, Math.floor(Number(value) || 0));
}

export function stageClaimKey(stage: number): string {
    return `stage_${stage}`;
}

export interface StageRewardProgress {
    def: StageRewardDef;
    cleared: boolean;
    claimed: boolean;
    claimable: boolean;
}

// 唯一解锁依据是主线 stageProgress.cleared；重复通关不会改变奖励资格。
// 越界关卡返回 null，调用方跳过即可，避免旧档里的非法关卡把整页打断。
export function getStageRewardProgress(stage: number): StageRewardProgress | null {
    const def = STAGE_REWARD_MAP.get(nonNegative(stage));
    if (!def) return null;
    const cleared = getStageProgress(def.stage).cleared === true;
    const claimed = save.achvClaimed?.[stageClaimKey(def.stage)] === true;
    return { def, cleared, claimed, claimable: cleared && !claimed };
}

export interface StageRewardSummary {
    cleared: number;
    claimed: number;
    claimable: number;
    total: number;
}

export function getStageRewardSummary(): StageRewardSummary {
    let cleared = 0;
    let claimed = 0;
    let claimable = 0;
    for (const def of STAGE_REWARDS) {
        const p = getStageRewardProgress(def.stage);
        if (!p) continue;
        if (p.cleared) cleared++;
        if (p.claimed) claimed++;
        if (p.claimable) claimable++;
    }
    return { cleared, claimed, claimable, total: STAGE_REWARDS.length };
}

export function getClaimableStageCount(): number {
    return getStageRewardSummary().claimable;
}

export type StageRewardGrant = Pick<StageRewardDef, 'treasure' | 'attack' | 'hp'>;

export type ClaimStageResult = {
    ok: boolean;
    reason?: 'invalid' | 'locked' | 'claimed';
    stage?: number;
    doubled?: boolean;
    reward?: StageRewardGrant;
};

// 校验并写入内存；是否立即落盘由单领/一键领取调用方决定。
function grantStageReward(stage: number, doubled: boolean): ClaimStageResult {
    const def = STAGE_REWARD_MAP.get(nonNegative(stage));
    if (!def) return { ok: false, reason: 'invalid' };
    const p = getStageRewardProgress(stage);
    if (!p) return { ok: false, reason: 'invalid' };
    if (p.claimed) return { ok: false, reason: 'claimed' };
    if (!p.cleared) return { ok: false, reason: 'locked' };
    const mult = doubled ? 2 : 1;
    const reward = {
        treasure: def.treasure * mult,
        attack: def.attack * mult,
        hp: def.hp * mult,
    };
    save.achvClaimed[stageClaimKey(stage)] = true;
    save.treasure += reward.treasure;
    save.growthAttackBonus += reward.attack;
    save.growthHpBonus += reward.hp;
    return { ok: true, stage, doubled, reward };
}

// doubled 只由广告完整观看后的回调传入，UI 不能跳过广告自行翻倍。
export function claimStageReward(stage: number, doubled = false): ClaimStageResult {
    const result = grantStageReward(stage, doubled);
    if (result.ok) persist();
    return result;
}

export interface ClaimAllStageResult {
    claimed: number;
    reward: StageRewardGrant;
}

// 一键领取只处理普通奖励；双倍必须逐关观看广告，不能一键跳过。
export function claimAllStageRewards(): ClaimAllStageResult {
    let claimed = 0;
    const reward = { treasure: 0, attack: 0, hp: 0 };
    for (const def of STAGE_REWARDS) {
        const p = getStageRewardProgress(def.stage);
        if (!p || !p.claimable) continue;
        const result = grantStageReward(def.stage, false);
        if (!result.ok || !result.reward) continue;
        reward.treasure += result.reward.treasure;
        reward.attack += result.reward.attack;
        reward.hp += result.reward.hp;
        claimed++;
    }
    if (claimed > 0) persist();
    return { claimed, reward };
}
