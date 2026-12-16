import { beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
    save, getShopStatus, buyShopItem, refreshShopStock, shopRefreshRemainMs,
    getGachaFreeStatus, drawPetSkillGacha,
    STAMINA_MAX, GACHA_SINGLE_COST, GACHA_TEN_COST, GACHA_FREE_MAX,
    GACHA_FREE_RECOVER_MS, GACHA_FALLBACK_FRAGMENTS,
} from '../assets/scripts/SaveData';
import {
    SHOP_ITEMS, getShopItem, shopItemPrice, SHOP_REFRESH_COST,
} from '../assets/scripts/Shop';
import { PET_DEFS, PET_MAX_LV } from '../assets/scripts/Pets';
import { SKILL_DEFS } from '../assets/scripts/Skills';

const INITIAL_SAVE = JSON.parse(JSON.stringify(save));

function resetSave(): void {
    Object.assign(save, JSON.parse(JSON.stringify(INITIAL_SAVE)));
}

function withRandom<T>(values: number[], fn: () => T): T {
    const original = Math.random;
    let index = 0;
    Math.random = () => values[Math.min(index++, values.length - 1)];
    try {
        return fn();
    } finally {
        Math.random = original;
    }
}

function localMs(year: number, month: number, day: number, hour = 12): number {
    return new Date(year, month - 1, day, hour, 0, 0, 0).getTime();
}

function maxAllPetsAndSkills(): void {
    for (const pet of PET_DEFS) save.petLevels[pet.key] = PET_MAX_LV;
    for (const skill of SKILL_DEFS) save.skillLevels[skill.key] = skill.maxLv;
}

beforeEach(resetSave);

describe('财宝商店', () => {
    test('只展示未停售商品，价格、限购和余额状态正确', () => {
        save.treasure = 50;
        const status = getShopStatus(new Date(localMs(2026, 1, 1)));
        const active = SHOP_ITEMS.filter(item => !item.retired);

        assert.equal(status.treasure, 50);
        assert.equal(status.refreshCost, SHOP_REFRESH_COST);
        assert.equal(status.items.length, active.length);
        for (const item of status.items) {
            assert.equal(item.def.retired, undefined);
            assert.equal(item.price, shopItemPrice(item.def));
            assert.equal(item.purchased, 0);
            assert.equal(item.remaining, item.def.dailyLimit);
            assert.equal(item.soldOut, false);
            assert.equal(item.affordable, item.price <= 50);
        }
        assert.equal(status.items.some(item => item.def.key === 'ad_skip_1' || item.def.key === 'rage_10'), false);
    });

    test('购买军资补给扣财宝、加军资并记录当日限购', () => {
        const now = localMs(2026, 1, 1);
        const def = getShopItem('gold_1000')!;
        const price = shopItemPrice(def);
        save.treasure = 100;

        const result = buyShopItem('gold_1000', now);

        assert.equal(result.ok, true);
        assert.equal(result.price, price);
        assert.equal(result.item?.key, 'gold_1000');
        assert.equal(save.treasure, 100 - price);
        assert.equal(save.totalGold, 1000);
        assert.equal(save.lifetimeGold, 1000);
        assert.equal(save.shopDate, '2026-01-01');
        assert.equal(save.shopPurchases.gold_1000, 1);

        const status = getShopStatus(new Date(now));
        const item = status.items.find(it => it.def.key === 'gold_1000')!;
        assert.equal(item.purchased, 1);
        assert.equal(item.remaining, def.dailyLimit - 1);
    });

    test('财宝不足时拒绝购买且不扣款、不占限购', () => {
        const now = localMs(2026, 1, 1);
        const def = getShopItem('gold_1000')!;
        const price = shopItemPrice(def);
        save.treasure = price - 1;

        const result = buyShopItem('gold_1000', now);

        assert.equal(result.ok, false);
        assert.equal(result.reason, 'poor');
        assert.equal(result.shortage, 1);
        assert.equal(save.treasure, price - 1);
        assert.equal(save.totalGold, 0);
        assert.equal(save.shopPurchases.gold_1000, undefined);
    });

    test('达到每日限购后返回 soldout', () => {
        const now = localMs(2026, 1, 1);
        save.treasure = 200;
        save.shopDate = '2026-01-01';
        save.shopPurchases = { gold_1000: getShopItem('gold_1000')!.dailyLimit };

        const result = buyShopItem('gold_1000', now);

        assert.equal(result.ok, false);
        assert.equal(result.reason, 'soldout');
        assert.equal(save.treasure, 200);
        assert.equal(save.totalGold, 0);
    });

    test('跨天后自动清空已购次数', () => {
        save.treasure = 50;
        save.shopDate = '2026-01-01';
        save.shopPurchases = { gold_1000: 3, stamina_20: 2 };

        const status = getShopStatus(new Date(localMs(2026, 1, 2, 1)));

        assert.equal(status.date, '2026-01-02');
        assert.deepEqual(save.shopPurchases, {});
        for (const item of status.items) {
            assert.equal(item.purchased, 0);
            assert.equal(item.remaining, item.def.dailyLimit);
        }
    });

    test('手动刷新扣 10 财宝并重置今日限购', () => {
        save.treasure = 100;
        save.shopDate = '2026-01-01';
        save.shopPurchases = { gold_1000: 3, ult_10: 1 };

        const result = refreshShopStock(new Date(localMs(2026, 1, 1)));

        assert.equal(result.ok, true);
        assert.equal(result.cost, SHOP_REFRESH_COST);
        assert.equal(save.treasure, 100 - SHOP_REFRESH_COST);
        assert.deepEqual(save.shopPurchases, {});
    });

    test('财宝不足时不能刷新，原限购记录保留', () => {
        save.treasure = SHOP_REFRESH_COST - 1;
        save.shopDate = '2026-01-01';
        save.shopPurchases = { gold_1000: 2 };

        const result = refreshShopStock(new Date(localMs(2026, 1, 1)));

        assert.equal(result.ok, false);
        assert.equal(result.reason, 'poor');
        assert.equal(result.cost, SHOP_REFRESH_COST);
        assert.equal(save.treasure, SHOP_REFRESH_COST - 1);
        assert.deepEqual(save.shopPurchases, { gold_1000: 2 });
    });

    test('体力已满时不能购买体力药剂，也不扣财宝', () => {
        const now = localMs(2026, 1, 1);
        save.stamina = STAMINA_MAX;
        save.treasure = 100;
        save.shopDate = '2026-01-01';

        const result = buyShopItem('stamina_20', now);

        assert.equal(result.ok, false);
        assert.equal(result.reason, 'stamina_full');
        assert.equal(save.treasure, 100);
        assert.equal(save.shopPurchases.stamina_20, undefined);
        assert.equal(save.stamina, STAMINA_MAX);
    });

    test('皮肤碎片商品发放战魂并计入限购', () => {
        const now = localMs(2026, 1, 1);
        const def = getShopItem('ult_10')!;
        const price = shopItemPrice(def);
        save.treasure = 100;

        const result = buyShopItem('ult_10', now);

        assert.equal(result.ok, true);
        assert.equal(save.treasure, 100 - price);
        assert.equal(save.skinFragments, def.amount);
        assert.equal(save.shopPurchases.ult_10, 1);
    });

    test('已停售商品不可购买', () => {
        save.treasure = 100;
        save.shopDate = '2026-01-01';
        const result = buyShopItem('ad_skip_1', localMs(2026, 1, 1));
        assert.equal(result.ok, false);
        assert.equal(result.reason, 'invalid');
        assert.equal(save.treasure, 100);
        assert.equal(save.adSkipCards, 0);
    });

    test('刷新倒计时按次日 0 点计算', () => {
        const now = new Date(2026, 0, 1, 23, 59, 0, 0);
        assert.equal(shopRefreshRemainMs(now), 60 * 1000);
    });
});

describe('宠物技能抽奖', () => {
    test('财宝单抽扣 10 财宝并获得 1 份奖励', () => {
        save.treasure = 100;

        const result = withRandom([0.1, 0], () => drawPetSkillGacha(1));

        assert.equal(result.ok, true);
        assert.equal(result.draws, 1);
        assert.equal(result.cost, GACHA_SINGLE_COST);
        assert.equal(result.free, false);
        assert.equal(result.shortage, 0);
        assert.equal(save.treasure, 100 - GACHA_SINGLE_COST);
        assert.equal(result.rewards.length, 1);
        assert.equal(result.rewards[0].kind, 'pet');
        assert.equal(result.rewards[0].key, PET_DEFS[0].key);
        assert.equal(result.rewards[0].unlocked, true);
        assert.equal(save.petLevels[PET_DEFS[0].key], 1);
    });

    test('技能分支发放同名技能道具', () => {
        save.treasure = 100;

        const result = withRandom([0.9, 0], () => drawPetSkillGacha(1));

        assert.equal(result.ok, true);
        assert.equal(result.rewards.length, 1);
        assert.equal(result.rewards[0].kind, 'skill');
        assert.equal(result.rewards[0].key, SKILL_DEFS[0].key);
        assert.equal(result.rewards[0].amount, 1);
        assert.equal(result.rewards[0].unlocked, false);
        assert.equal(save.skillCopies[SKILL_DEFS[0].key], 1);
    });

    test('宠物优先补齐未解锁宠物，再发放已解锁宠物的同名升星材料', () => {
        save.treasure = 100;
        save.petLevels = {};
        for (const pet of PET_DEFS) save.petLevels[pet.key] = 1;
        const lockedPet = PET_DEFS[0];
        save.petLevels[lockedPet.key] = 0;

        const first = withRandom([0.1, 0], () => drawPetSkillGacha(1));
        assert.equal(first.rewards[0].key, lockedPet.key);
        assert.equal(first.rewards[0].unlocked, true);
        assert.equal(save.petLevels[lockedPet.key], 1);
        assert.equal(save.petCopies[lockedPet.key], undefined);

        const second = withRandom([0.1, 0], () => drawPetSkillGacha(1));
        assert.equal(second.rewards[0].key, lockedPet.key);
        assert.equal(second.rewards[0].unlocked, false);
        assert.equal(save.petLevels[lockedPet.key], 1);
        assert.equal(save.petCopies[lockedPet.key], 1);
    });

    test('财宝不足时拒绝抽取且不消耗免费次数', () => {
        save.treasure = GACHA_SINGLE_COST - 1;
        save.gachaFreeCharges = 3;
        save.gachaFreeRecoverAt = 0;

        const single = drawPetSkillGacha(1);
        assert.equal(single.ok, false);
        assert.equal(single.reason, 'poor');
        assert.equal(single.shortage, 1);
        assert.deepEqual(single.rewards, []);
        assert.equal(save.treasure, GACHA_SINGLE_COST - 1);
        assert.equal(save.gachaFreeCharges, 3);

        save.treasure = GACHA_TEN_COST - 1;
        const ten = drawPetSkillGacha(10);
        assert.equal(ten.ok, false);
        assert.equal(ten.reason, 'poor');
        assert.equal(ten.shortage, 1);
        assert.equal(save.treasure, GACHA_TEN_COST - 1);
    });

    test('非法抽取次数返回 invalid', () => {
        const result = (drawPetSkillGacha as any)(3);
        assert.equal(result.ok, false);
        assert.equal(result.reason, 'invalid');
        assert.equal(result.draws, 0);
        assert.deepEqual(result.rewards, []);
    });

    test('免费抽取只扣免费次数，不扣财宝', () => {
        save.treasure = 0;
        save.gachaFreeCharges = 2;
        save.gachaFreeRecoverAt = 0;

        const result = withRandom([0.9, 0], () => drawPetSkillGacha(1, true));

        assert.equal(result.ok, true);
        assert.equal(result.free, true);
        assert.equal(result.cost, 0);
        assert.equal(result.draws, 1);
        assert.equal(save.treasure, 0);
        assert.equal(save.gachaFreeCharges, 1);
        assert.ok(save.gachaFreeRecoverAt > 0);
    });

    test('免费次数为 0 时返回 cooldown 并给出恢复剩余秒数', () => {
        const now = Date.now();
        save.treasure = 100;
        save.gachaFreeCharges = 0;
        save.gachaFreeRecoverAt = now + 60 * 1000;

        const result = drawPetSkillGacha(1, true);

        assert.equal(result.ok, false);
        assert.equal(result.reason, 'cooldown');
        assert.equal(result.free, true);
        assert.ok((result.remainSec || 0) > 0);
        assert.equal(save.treasure, 100);
        assert.equal(save.gachaFreeCharges, 0);
    });

    test('免费次数按绝对时间恢复', () => {
        const start = 1_000_000;
        save.gachaFreeCharges = 0;
        save.gachaFreeRecoverAt = start + GACHA_FREE_RECOVER_MS;

        const recovered = getGachaFreeStatus(start + GACHA_FREE_RECOVER_MS);
        assert.equal(recovered.charges, 1);
        assert.equal(recovered.canDraw, true);
        assert.equal(recovered.remainSec, GACHA_FREE_RECOVER_MS / 1000);

        const full = getGachaFreeStatus(start + GACHA_FREE_RECOVER_MS * GACHA_FREE_MAX);
        assert.equal(full.charges, GACHA_FREE_MAX);
        assert.equal(full.recoverAt, 0);
        assert.equal(full.remainSec, 0);
    });

    test('十连一次抽取 10 份奖励并汇总同类结果', () => {
        save.treasure = 100;

        // 恒定 0.9：每次都走技能分支并选中最后一个技能，结果合并为一条。
        const result = withRandom([0.9], () => drawPetSkillGacha(10));
        const lastSkill = SKILL_DEFS[SKILL_DEFS.length - 1];

        assert.equal(result.ok, true);
        assert.equal(result.draws, 10);
        assert.equal(result.cost, GACHA_TEN_COST);
        assert.equal(save.treasure, 100 - GACHA_TEN_COST);
        assert.equal(result.rewards.length, 1);
        assert.equal(result.rewards[0].kind, 'skill');
        assert.equal(result.rewards[0].key, lastSkill.key);
        assert.equal(result.rewards[0].amount, 10);
        assert.equal(save.skillCopies[lastSkill.key], 10);
    });

    test('十连中途解锁的宠物与后续同名宠物合并统计', () => {
        save.treasure = 100;
        for (const pet of PET_DEFS) save.petLevels[pet.key] = 1;
        const target = PET_DEFS[0];
        save.petLevels[target.key] = 0;

        // 每次 [0.1, 0]：全部走宠物分支并选池中第一个，第一次解锁后后续转为同名宠物。
        const rolls: number[] = [];
        for (let i = 0; i < 10; i++) rolls.push(0.1, 0);
        const result = withRandom(rolls, () => drawPetSkillGacha(10));

        assert.equal(result.ok, true);
        assert.equal(result.rewards.length, 1);
        assert.equal(result.rewards[0].kind, 'pet');
        assert.equal(result.rewards[0].key, target.key);
        assert.equal(result.rewards[0].unlocked, true);
        assert.equal(result.rewards[0].amount, 10);
        assert.equal(save.petLevels[target.key], 1);
        assert.equal(save.petCopies[target.key], 9);
    });

    test('宠物与技能全部满级时每次抽取折算为战魂', () => {
        save.treasure = 100;
        maxAllPetsAndSkills();

        const result = drawPetSkillGacha(10);

        assert.equal(result.ok, true);
        assert.equal(save.treasure, 100 - GACHA_TEN_COST);
        assert.equal(save.skinFragments, GACHA_FALLBACK_FRAGMENTS * 10);
        assert.equal(result.rewards.length, 1);
        assert.deepEqual(result.rewards[0], {
            kind: 'fragment',
            key: 'skinFragments',
            name: '战魂',
            amount: GACHA_FALLBACK_FRAGMENTS * 10,
            unlocked: false,
        });
    });
});
