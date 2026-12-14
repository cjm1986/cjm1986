// 挂机收益规则：按最高已通关卡的重复通关收益折算。
export const IDLE_CAP_MS = 12 * 60 * 60 * 1000;
export const IDLE_EFFICIENCY = 0.2;

export interface IdleRates {
    stageId: number;
    goldPerMin: number;
    treasurePerMin: number;
}

export interface IdleReward {
    ms: number;
    hours: number;
    gold: number;
    treasure: number;
    goldRemainder: number;
    treasureRemainder: number;
    capped: boolean;
}
