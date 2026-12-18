// 挂机收益规则：按最高已通关卡的重复通关收益折算。
export const IDLE_CAP_MS = 12 * 60 * 60 * 1000;
// 离线产出按通关收益的 50% 折算：低于在线推关，但不至于让挂机形同虚设。
export const IDLE_EFFICIENCY = 0.5;

// 主线每 8 波一个宝箱、60 波一关 = 每局 7 个；战魂分支概率与数量区间和实际宝箱共用。
export const WAVE_CHEST_SOUL_RATIO = 2 / 3;
export const WAVE_CHEST_SOUL_MIN = 5;
export const WAVE_CHEST_SOUL_MAX = 20;
/** = STAGE_WAVES_PER_STAGE / WAVE_CHEST_STEP = 60 / 8，改节奏时同步这里 */
export const WAVE_CHEST_COUNT_PER_CLEAR = 7;
export const WAVE_CHEST_SOUL_EXPECTED_PER_CLEAR = WAVE_CHEST_COUNT_PER_CLEAR
    * WAVE_CHEST_SOUL_RATIO * (WAVE_CHEST_SOUL_MIN + WAVE_CHEST_SOUL_MAX) / 2;

export interface IdleRates {
    stageId: number;
    goldPerMin: number;
    treasurePerMin: number;
    soulPerMin: number;
}

export interface IdleReward {
    ms: number;
    hours: number;
    gold: number;
    treasure: number;
    soul: number;
    goldRemainder: number;
    treasureRemainder: number;
    soulRemainder: number;
    capped: boolean;
}
