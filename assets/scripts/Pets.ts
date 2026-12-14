import type { SigilKind } from './UIKit';

// 宠物图鉴与通用碎片养成；等级只记录养成进度，暂未接入战斗加成。
export const PET_MAX_LV = 20;
export const PET_UNLOCK_COST = 20;

export type PetRole = 'guard' | 'support' | 'burst' | 'control' | 'haste' | 'luck' | 'thorns' | 'hunt' | 'survival' | 'coin';

export interface PetDef {
    key: string;
    name: string;
    role: string;
    desc: string;
    color: string;
    sigil: SigilKind;
}

export const PET_DEFS: PetDef[] = [
    {
        key: 'huilu', name: '灰炉', role: '前排护卫', color: '#B8A58C', sigil: 'shield',
        desc: '灰烬里长大的小兽，习惯挡在主人身前，性格沉稳可靠。',
    },
    {
        key: 'tiedou', name: '铁豆', role: '辅助型', color: '#8FB4D9', sigil: 'bolt',
        desc: '喜欢啃螺丝的机械幼犬，总会把找到的零件推到主人脚边。',
    },
    {
        key: 'xinghuo', name: '星火', role: '暴击爆发', color: '#E8A25C', sigil: 'crown',
        desc: '尾尖燃着不灭的火星，越是激烈的战斗，眼神越是明亮。',
    },
    {
        key: 'shuangya', name: '霜牙', role: '减速控制', color: '#83C9E8', sigil: 'gem',
        desc: '来自寒霜废墟的幼狼，呼出的白气能让敌人的脚步变慢。',
    },
    {
        key: 'leier', name: '雷耳', role: '攻速强化', color: '#C7A4F0', sigil: 'bolt',
        desc: '长耳里藏着细密电弧，听见刀刃出鞘就会兴奋地竖起耳朵。',
    },
    {
        key: 'shatuan', name: '沙团', role: '寻宝资源', color: '#D8B76A', sigil: 'coin',
        desc: '圆滚滚的沙色小兽，嗅觉灵敏，总能从碎石堆里翻出有用的东西。',
    },
    {
        key: 'xiuding', name: '锈钉', role: '承伤反伤', color: '#C67D62', sigil: 'skull',
        desc: '披着旧铁甲的倔强小家伙，挨打的时候会把鳞片竖得更高。',
    },
    {
        key: 'yetong', name: '夜瞳', role: '追踪猎杀', color: '#9C8FD8', sigil: 'arrow',
        desc: '在夜色中几乎没有脚步声，那双金瞳会牢牢盯住猎物。',
    },
    {
        key: 'yanke', name: '岩壳', role: '生命护盾', color: '#8FB79B', sigil: 'shield',
        desc: '背着沉重岩壳的龟兽，遇到危险时会缩成一块安全的石头。',
    },
    {
        key: 'jinbao', name: '金宝', role: '军资收益', color: '#F0C95E', sigil: 'coin',
        desc: '喜欢把发亮的东西藏进颊囊，巡视宝库时像一位认真的小管家。',
    },
];

// touched 18:31:14
