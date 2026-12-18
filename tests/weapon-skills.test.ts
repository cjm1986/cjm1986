import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
    CARD_DEFS, cardEffect, SKINS, skinWeaponLength,
    skinFxPath, skinUltSpriteAngle,
} from '../assets/scripts/GameData';
import {
    weaponSkillIntervalMs, weaponSkillDamageCardMult,
} from '../assets/scripts/MatrixGrowth';

describe('圣剑与战意连续技能', () => {
    test('保留原卡牌键位，但改为连射速度与技能伤害', () => {
        const holy = CARD_DEFS.find(card => card.key === 'holySwordCd');
        const rage = CARD_DEFS.find(card => card.key === 'rageExtend');

        assert.equal(holy?.name, '圣剑·疾发');
        assert.equal(rage?.name, '战意·强攻');
        assert.equal(cardEffect('holySwordCd', 1), '释放 +40% · 命中 -0.1s');
        assert.equal(cardEffect('rageExtend', 1), '战意伤害 +50%（满 +150%）');
        assert.equal(cardEffect('holySwordCd', 0), '未获得');
    });

    test('圣剑、战意分别读取自己的矩阵攻速，圣剑连射卡只加快圣剑', () => {
        const holyBase = weaponSkillIntervalMs('ult', 0, 0);
        const rageBase = weaponSkillIntervalMs('rage', 0, 0);

        assert.equal(holyBase, 60000);
        assert.equal(rageBase, 60000);
        assert.ok(weaponSkillIntervalMs('ult', 0, 1) < holyBase);
        assert.equal(weaponSkillIntervalMs('rage', 0, 0), rageBase);
        assert.ok(weaponSkillIntervalMs('rage', 0, 1) < rageBase);
        assert.ok(weaponSkillIntervalMs('rage', 10, 0) < rageBase);
        assert.equal(weaponSkillIntervalMs('ult', 50, 5), 5714);
    });

    test('战意强攻卡只提高战意技能伤害，不影响圣剑', () => {
        assert.equal(weaponSkillDamageCardMult('rage', 2), 2);
        assert.equal(weaponSkillDamageCardMult('ult', 5), 1);
    });

    test('五套皮肤分别对应自己的刀光、圣剑、战意与圣剑朝向', () => {
        const expected = {
            default: { suffix: '', ultAngle: 180, length: 1 },
            gapblade: { suffix: '_ice', ultAngle: -151, length: 1.06 },
            stormtongue: { suffix: '_thunder', ultAngle: -135, length: 1.12 },
            bloodbind: { suffix: '_blood', ultAngle: -130, length: 1.18 },
            ashcrown: { suffix: '_holy', ultAngle: -152, length: 1.26 },
        };
        assert.deepEqual(Object.keys(expected), SKINS.map(skin => skin.key));
        for (const skin of SKINS) {
            const item = expected[skin.key as keyof typeof expected];
            assert.equal(skinFxPath(skin.key, 'ultimate'),
                `tex/fx/fx_ultimate${item.suffix}`, `${skin.name}圣剑素材`);
            assert.equal(skinFxPath(skin.key, 'rage'),
                `tex/fx/fx_rage${item.suffix}`, `${skin.name}战意素材`);
            assert.equal(skinUltSpriteAngle(skin.key), item.ultAngle, `${skin.name}圣剑朝向`);
            assert.equal(skinWeaponLength(skin.key), item.length, `${skin.name}武器尺寸`);
        }
        assert.equal(skinFxPath('default', 'slash'), 'tex/fx/fx_slash');
        assert.equal(skinFxPath('gapblade', 'slash'), 'tex/fx/fx_slash_ice');
        assert.equal(skinFxPath('stormtongue', 'slash'), 'tex/fx/fx_slash_purple');
        assert.equal(skinFxPath('bloodbind', 'slash'), 'tex/fx/fx_slash_blood');
        assert.equal(skinFxPath('ashcrown', 'slash'), 'tex/fx/fx_slash_holy');
    });
});
