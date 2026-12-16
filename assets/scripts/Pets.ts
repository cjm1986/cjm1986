import type { SigilKind } from './UIKit';

// 宠物图鉴、固定被动与同名升星；每个上阵宠物都会使用对应类型的战斗模板。
export const PET_MAX_LV = 20;
export const PET_UNLOCK_COST = 20;
export const PET_SLOT_COUNT = 4;

export type PetType = 'attack' | 'defense' | 'support';
export type PetPassiveStat =
    'hpPct' | 'atkPct' | 'hastePct' | 'critRateAdd'
    | 'reflectRate' | 'slowChance' | 'eliteDamagePct' | 'goldPct';

export interface PetPassiveDef {
    stat: PetPassiveStat;
    /** 1 星数值，0.03 表示 3%。 */
    base: number;
    /** 每升 1 星的固定增量。 */
    perLv: number;
}

export interface PetDef {
    key: string;
    name: string;
    type: PetType;
    role: string;
    desc: string;
    color: string;
    sigil: SigilKind;
    passives: PetPassiveDef[];
    /** 只有已有原图的宠物加载头像；新宠物使用纹章占位。 */
    portrait?: boolean;
}

export const PET_TYPE_NAMES: Record<PetType, string> = {
    attack: '攻击',
    defense: '防御',
    support: '辅助',
};

const passive = (stat: PetPassiveStat, base: number, perLv: number): PetPassiveDef =>
    ({ stat, base, perLv });

export const PET_DEFS: PetDef[] = [
    // ===== 攻击 =====
    {
        key: 'xinghuo', name: '星火', type: 'attack', role: '暴击爆发', portrait: true,
        color: '#E8A25C', sigil: 'crown',
        desc: '尾尖燃着不灭的火星，越是激烈的战斗，眼神越是明亮。',
        passives: [passive('critRateAdd', 0.03, 0.0075)],
    },
    {
        key: 'yanxi', name: '炎蜥', type: 'attack', role: '灼烧暴击', portrait: true,
        color: '#E0784F', sigil: 'crown',
        desc: '盘踞在熔岩裂隙中的小兽，吐息里带着灼热的火星。',
        passives: [passive('critRateAdd', 0.025, 0.006)],
    },
    {
        key: 'youmao', name: '幽猫', type: 'attack', role: '暗影暴击', portrait: true,
        color: '#B58AD8', sigil: 'crown',
        desc: '行走于阴影中的猎手，总在敌人露出破绽时亮出利爪。',
        passives: [passive('critRateAdd', 0.035, 0.0085)],
    },
    {
        key: 'yetong', name: '夜瞳', type: 'attack', role: '攻击强化', portrait: true,
        color: '#9C8FD8', sigil: 'arrow',
        desc: '在夜色中几乎没有脚步声，那双金瞳会牢牢盯住猎物。',
        passives: [passive('atkPct', 0.05, 0.0125)],
    },
    {
        key: 'yingbao', name: '影豹', type: 'attack', role: '迅捷猎杀', portrait: true,
        color: '#8E9CC8', sigil: 'arrow',
        desc: '掠过废墟时只剩一道残影，猎物往往来不及转身。',
        passives: [passive('atkPct', 0.06, 0.015)],
    },
    {
        key: 'fulang', name: '腐狼', type: 'attack', role: '凶猛强袭', portrait: true,
        color: '#A8B08A', sigil: 'arrow',
        desc: '在荒原上追逐腐臭气息的孤狼，撕咬格外凶狠。',
        passives: [passive('atkPct', 0.045, 0.011)],
    },
    {
        key: 'shatuan', name: '沙狩', type: 'attack', role: '精英猎杀', portrait: true,
        color: '#D8B76A', sigil: 'skull',
        desc: '擅长埋伏在沙砾之下，专门追踪群体中最危险的目标。',
        passives: [passive('eliteDamagePct', 0.04, 0.01)],
    },
    {
        key: 'mingya', name: '冥鸦', type: 'attack', role: '首领猎杀', portrait: true,
        color: '#8F86B8', sigil: 'skull',
        desc: '栖息在古战场的乌鸦，会在强者濒死时盘旋不去。',
        passives: [passive('eliteDamagePct', 0.05, 0.012)],
    },
    {
        key: 'yexiao', name: '夜枭', type: 'attack', role: '精英狩猎', portrait: true,
        color: '#B7A57A', sigil: 'skull',
        desc: '夜色中的静默猎手，锐利目光能穿透最重的铠甲。',
        passives: [passive('eliteDamagePct', 0.035, 0.009)],
    },
    {
        key: 'tiedou', name: '铁齿', type: 'attack', role: '攻防均衡', portrait: true,
        color: '#8FB4D9', sigil: 'bolt',
        desc: '喜欢啃螺丝的机械幼犬，锋利铁齿能咬碎挡路的护甲。',
        passives: [passive('atkPct', 0.02, 0.005), passive('hpPct', 0.02, 0.005)],
    },

    // ===== 防御 =====
    {
        key: 'huilu', name: '灰炉', type: 'defense', role: '前排护卫', portrait: true,
        color: '#B8A58C', sigil: 'shield',
        desc: '灰烬里长大的小兽，习惯挡在主人身前，性格沉稳可靠。',
        passives: [passive('hpPct', 0.03, 0.0075)],
    },
    {
        key: 'guao', name: '骨獒', type: 'defense', role: '坚韧护卫', portrait: true,
        color: '#C9C0A8', sigil: 'shield',
        desc: '披着骨甲的巨獒，坚守阵地时像一堵不会后退的墙。',
        passives: [passive('hpPct', 0.035, 0.008)],
    },
    {
        key: 'shihou', name: '石吼', type: 'defense', role: '巨石守卫', portrait: true,
        color: '#9E9A8E', sigil: 'shield',
        desc: '沉睡在遗迹入口的石兽，醒来时的低吼能震退入侵者。',
        passives: [passive('hpPct', 0.04, 0.009)],
    },
    {
        key: 'xiuding', name: '锈棘', type: 'defense', role: '承伤反伤', portrait: true,
        color: '#C67D62', sigil: 'skull',
        desc: '披着旧铁甲的倔强小家伙，挨打时会把满身锈棘竖得更高。',
        passives: [passive('reflectRate', 0.08, 0.02)],
    },
    {
        key: 'xiewei', name: '蝎尾', type: 'defense', role: '棘刺反伤', portrait: true,
        color: '#B98A63', sigil: 'skull',
        desc: '翘着毒尾的沙蝎，任何敢于靠近的敌人都要付出代价。',
        passives: [passive('reflectRate', 0.07, 0.018)],
    },
    {
        key: 'jibei', name: '棘背', type: 'defense', role: '重甲反伤', portrait: true,
        color: '#9E766B', sigil: 'skull',
        desc: '背部布满尖刺的重装小兽，蜷缩起来就是一座移动的刺堡。',
        passives: [passive('reflectRate', 0.09, 0.022)],
    },
    {
        key: 'yanke', name: '岩铠', type: 'defense', role: '生命强化', portrait: true,
        color: '#8FB79B', sigil: 'heartPlus',
        desc: '背着沉重岩壳的龟兽，遇到危险时会缩成一块安全的石头。',
        passives: [passive('hpPct', 0.05, 0.0125)],
    },
    {
        key: 'xueyuan', name: '雪猿', type: 'defense', role: '雪原强壮', portrait: true,
        color: '#B7D2D8', sigil: 'heartPlus',
        desc: '在暴风雪中长大的白猿，厚实皮毛能抵御寒冷与利刃。',
        passives: [passive('hpPct', 0.055, 0.013)],
    },
    {
        key: 'xuangui', name: '玄龟', type: 'defense', role: '玄甲长寿', portrait: true,
        color: '#7FA58F', sigil: 'heartPlus',
        desc: '背负古老纹路的灵龟，龟甲上刻着历经战火的岁月。',
        passives: [passive('hpPct', 0.06, 0.014)],
    },
    {
        key: 'gangzong', name: '钢鬃', type: 'defense', role: '猛壮均衡', portrait: true,
        color: '#A8B0B8', sigil: 'shield',
        desc: '颈间钢鬃如针的野猪，既能冲撞敌阵，也能承受反击。',
        passives: [passive('atkPct', 0.02, 0.005), passive('hpPct', 0.025, 0.006)],
    },

    // ===== 辅助 =====
    {
        key: 'leier', name: '雷鬃', type: 'support', role: '攻速强化', portrait: true,
        color: '#C7A4F0', sigil: 'bolt',
        desc: '长鬃里藏着细密电弧，听见刀刃出鞘就会兴奋地竖起毛发。',
        passives: [passive('hastePct', 0.08, 0.02)],
    },
    {
        key: 'leisun', name: '雷隼', type: 'support', role: '疾风攻速', portrait: true,
        color: '#91B9E8', sigil: 'bolt',
        desc: '穿越雷暴的迅隼，振翅声与刀光破空声交织在一起。',
        passives: [passive('hastePct', 0.07, 0.018)],
    },
    {
        key: 'diandiao', name: '电貂', type: 'support', role: '电弧急速', portrait: true,
        color: '#D2A6F0', sigil: 'bolt',
        desc: '活泼的电光小貂，奔跑时会留下一连串短促的电火花。',
        passives: [passive('hastePct', 0.09, 0.022)],
    },
    {
        key: 'shuangya', name: '霜牙', type: 'support', role: '减速控制', portrait: true,
        color: '#83C9E8', sigil: 'gem',
        desc: '来自寒霜废墟的幼狼，呼出的白气能让敌人的脚步变慢。',
        passives: [passive('slowChance', 0.10, 0.025)],
    },
    {
        key: 'binghu', name: '冰狐', type: 'support', role: '寒霜控制', portrait: true,
        color: '#A6DCEF', sigil: 'gem',
        desc: '行走在冰面上的灵狐，尾尖扫过之处会结出薄霜。',
        passives: [passive('slowChance', 0.09, 0.023)],
    },
    {
        key: 'duzhu', name: '毒蛛', type: 'support', role: '迟滞控制', portrait: true,
        color: '#9BC486', sigil: 'gem',
        desc: '躲在阴暗角落的织网者，蛛丝上的毒素会让猎物行动迟缓。',
        passives: [passive('slowChance', 0.11, 0.027)],
    },
    {
        key: 'jinbao', name: '吞金', type: 'support', role: '军资增产', portrait: true,
        color: '#F0C95E', sigil: 'coin',
        desc: '喜欢把发亮的东西藏进颊囊，巡视宝库时像一位认真的小管家。',
        passives: [passive('goldPct', 0.04, 0.01)],
    },
    {
        key: 'liujin', name: '鎏金', type: 'support', role: '军资累积', portrait: true,
        color: '#E2B968', sigil: 'coin',
        desc: '毛发像熔化的黄金，总能在废墟里找到被遗落的钱币。',
        passives: [passive('goldPct', 0.05, 0.012)],
    },
    {
        key: 'jinxiu', name: '金貅', type: 'support', role: '寻宝聚财', portrait: true,
        color: '#D7AF72', sigil: 'coin',
        desc: '传说中只进不出的小瑞兽，对军资与宝物有着敏锐嗅觉。',
        passives: [passive('goldPct', 0.035, 0.009)],
    },
    {
        key: 'tongya', name: '铜牙', type: 'support', role: '战意增幅', portrait: true,
        color: '#C99B69', sigil: 'bolt',
        desc: '牙齿像铜铃一样的小兽，兴奋的叫声能让同伴加快出手。',
        passives: [passive('atkPct', 0.02, 0.005), passive('hastePct', 0.03, 0.0075)],
    },
];

export function petDefinition(key: string): PetDef | undefined {
    return PET_DEFS.find(pet => pet.key === key);
}

export function petPassiveValue(def: PetPassiveDef, level: number): number {
    const lv = Math.max(1, Math.min(PET_MAX_LV, Math.floor(level) || 1));
    return def.base + (lv - 1) * def.perLv;
}

function petPct(value: number): string {
    return `${Math.round(value * 10000) / 100}%`;
}

function passiveLabel(stat: PetPassiveStat, value: number): string {
    switch (stat) {
        case 'hpPct': return `主人生命 +${petPct(value)}`;
        case 'atkPct': return `主人攻击 +${petPct(value)}`;
        case 'hastePct': return `主人攻速 +${petPct(value)}`;
        case 'critRateAdd': return `主人暴击率 +${petPct(value)}`;
        case 'reflectRate': return `承伤反弹 +${petPct(value)}`;
        case 'slowChance': return `霜附减速几率 +${petPct(value)}`;
        case 'eliteDamagePct': return `精英/BOSS伤害 +${petPct(value)}`;
        case 'goldPct': return `战斗每秒军资 +${petPct(value)}`;
    }
}

export function petPassiveText(key: string, level: number): string {
    const pet = petDefinition(key);
    if (!pet) return '';
    return pet.passives.map(p => passiveLabel(p.stat, petPassiveValue(p, level))).join('；');
}

/** 最多保留四只宠物；重复、非法和超出数量的槽位依次卸下，不删除养成数据。 */
export function normalizePetSlots(raw: any, isValid?: (key: string) => boolean): (string | null)[] {
    const out: (string | null)[] = [null, null, null, null];
    if (!Array.isArray(raw)) return out;
    const seen = new Set<string>();
    for (const value of raw) {
        if (typeof value !== 'string' || !value || seen.has(value) || !petDefinition(value)) continue;
        if (isValid && !isValid(value)) continue;
        const index = out.indexOf(null);
        if (index < 0) break;
        out[index] = value;
        seen.add(value);
    }
    return out;
}

// ===== 战斗模板：灰炉 / 星火 / 雷耳保留原有专属数值，其余宠物按类型复用模板 =====
export type PetCombatKind = 'guard' | 'meteor' | 'chain';

export interface PetCombatDef {
    key: string;
    normalName: string;
    skillName: string;
    passiveName: string;
    kind: PetCombatKind;
    hpPct: number;
    attackPct: number;
    attackPerLv: number;
    attackInterval: number;
    critRate: number;
    critDamage: number;
    reduction: number;
    skillCd: number;
    skillPct: number;
    skillPerLv: number;
    skillRadius: number;
}

export type PetSkillForm = 'meteor' | 'quake' | 'chain' | 'nova';
export type PetShotShape = 'fire' | 'fang' | 'shadow' | 'bolt' | 'rock' | 'ice' | 'venom' | 'coin' | 'feather' | 'orb';
export type PetSkillEffect = 'burn' | 'poison' | 'bleed' | 'slow' | 'stun' | 'execute' | 'heal' | 'haste' | 'gold';

export interface PetSkillProfile {
    name: string;
    form: PetSkillForm;
    color: string;
    accent: string;
    shot: PetShotShape;
    effect: PetSkillEffect;
}

// 只决定表现与附加效果；基础伤害、冷却、范围与成长仍由 PetCombatDef 控制。
const PET_SKILL_PROFILES: Record<string, PetSkillProfile> = {
    xinghuo: { name: '流星连弹', form: 'meteor', color: '#FF9A45', accent: '#FFE0A0', shot: 'fire', effect: 'burn' },
    yanxi: { name: '熔岩吐息', form: 'meteor', color: '#FF7040', accent: '#FFC36B', shot: 'fire', effect: 'burn' },
    youmao: { name: '暗影裂爪', form: 'nova', color: '#A66BE8', accent: '#E2C6FF', shot: 'shadow', effect: 'execute' },
    yetong: { name: '金瞳猎杀', form: 'chain', color: '#8F83E8', accent: '#E0D8FF', shot: 'shadow', effect: 'bleed' },
    yingbao: { name: '残影突袭', form: 'chain', color: '#7FA8E8', accent: '#CFE6FF', shot: 'fang', effect: 'slow' },
    fulang: { name: '腐疫撕咬', form: 'nova', color: '#A8B86E', accent: '#D8E6A0', shot: 'fang', effect: 'poison' },
    shatuan: { name: '沙暴围猎', form: 'quake', color: '#D8B76A', accent: '#F4E2A6', shot: 'rock', effect: 'bleed' },
    mingya: { name: '冥鸦魂袭', form: 'chain', color: '#8F7AD8', accent: '#D8CCFF', shot: 'feather', effect: 'execute' },
    yexiao: { name: '夜枭震啸', form: 'chain', color: '#B7A57A', accent: '#F0E2B8', shot: 'feather', effect: 'stun' },
    tiedou: { name: '铁齿碾压', form: 'quake', color: '#8FB4D9', accent: '#D6EEFF', shot: 'rock', effect: 'stun' },
    huilu: { name: '震地猛击', form: 'quake', color: '#D8C08A', accent: '#FFF0BC', shot: 'rock', effect: 'slow' },
    guao: { name: '骨獒壁垒', form: 'quake', color: '#C9C0A8', accent: '#FFF6DC', shot: 'rock', effect: 'heal' },
    shihou: { name: '石化怒吼', form: 'quake', color: '#9E9A8E', accent: '#D8D2C2', shot: 'rock', effect: 'stun' },
    xiuding: { name: '锈棘反震', form: 'quake', color: '#C67D62', accent: '#F0B08E', shot: 'fang', effect: 'bleed' },
    xiewei: { name: '毒尾震击', form: 'nova', color: '#B98A63', accent: '#D7E88E', shot: 'venom', effect: 'poison' },
    jibei: { name: '棘背怒涛', form: 'quake', color: '#9E766B', accent: '#E0B6A4', shot: 'rock', effect: 'bleed' },
    yanke: { name: '岩壳守护', form: 'quake', color: '#8FB79B', accent: '#D2F0D8', shot: 'rock', effect: 'heal' },
    xueyuan: { name: '暴雪震地', form: 'quake', color: '#B7D2D8', accent: '#E8FAFF', shot: 'ice', effect: 'slow' },
    xuangui: { name: '玄龟镇岳', form: 'quake', color: '#7FA58F', accent: '#C8F0D2', shot: 'orb', effect: 'heal' },
    gangzong: { name: '钢鬃冲撞', form: 'quake', color: '#A8B0B8', accent: '#E8EEF4', shot: 'fang', effect: 'stun' },
    leier: { name: '连锁闪电', form: 'chain', color: '#82E7FF', accent: '#E4FBFF', shot: 'bolt', effect: 'stun' },
    leisun: { name: '雷隼天袭', form: 'chain', color: '#91B9E8', accent: '#DCEEFF', shot: 'bolt', effect: 'slow' },
    diandiao: { name: '电弧奔涌', form: 'chain', color: '#D2A6F0', accent: '#F4E2FF', shot: 'bolt', effect: 'haste' },
    shuangya: { name: '霜牙冰啸', form: 'nova', color: '#83C9E8', accent: '#E2F8FF', shot: 'ice', effect: 'slow' },
    binghu: { name: '冰狐霜阵', form: 'nova', color: '#A6DCEF', accent: '#F0FCFF', shot: 'ice', effect: 'slow' },
    duzhu: { name: '毒网束缚', form: 'nova', color: '#9BC486', accent: '#DCF5C8', shot: 'venom', effect: 'poison' },
    jinbao: { name: '吞金聚宝', form: 'meteor', color: '#F0C95E', accent: '#FFF2B8', shot: 'coin', effect: 'gold' },
    liujin: { name: '鎏金雨', form: 'meteor', color: '#E2B968', accent: '#FFF0B0', shot: 'coin', effect: 'gold' },
    jinxiu: { name: '貔貅献宝', form: 'meteor', color: '#D7AF72', accent: '#FFEBC0', shot: 'coin', effect: 'gold' },
    tongya: { name: '铜牙战吼', form: 'nova', color: '#C99B69', accent: '#FFE0A8', shot: 'orb', effect: 'haste' },
};

const FALLBACK_SKILL_PROFILE: Record<PetCombatKind, PetSkillProfile> = {
    guard: { name: '震地猛击', form: 'quake', color: '#D8C08A', accent: '#FFF0BC', shot: 'rock', effect: 'slow' },
    meteor: { name: '流星连弹', form: 'meteor', color: '#FF9A45', accent: '#FFE0A0', shot: 'fire', effect: 'burn' },
    chain: { name: '连锁闪电', form: 'chain', color: '#82E7FF', accent: '#E4FBFF', shot: 'bolt', effect: 'stun' },
};

export function petSkillProfile(key: string): PetSkillProfile {
    return PET_SKILL_PROFILES[key] || FALLBACK_SKILL_PROFILE[petCombatDef(key)?.kind || 'meteor'];
}


export const PET_COMBAT_DEFS: PetCombatDef[] = [
    {
        key: 'huilu', normalName: '盾击', skillName: '震地猛击', passiveName: '灰烬护卫',
        kind: 'guard', hpPct: 0.20, attackPct: 0.80, attackPerLv: 0.06,
        attackInterval: 1.60, critRate: 0.05, critDamage: 1.8, reduction: 0.22,
        skillCd: 12, skillPct: 1.80, skillPerLv: 0.12, skillRadius: 190,
    },
    {
        key: 'xinghuo', normalName: '火星弹', skillName: '流星连弹', passiveName: '余烬暴击',
        kind: 'meteor', hpPct: 0.12, attackPct: 0.90, attackPerLv: 0.07,
        attackInterval: 1.25, critRate: 0.18, critDamage: 2.2, reduction: 0.08,
        skillCd: 10, skillPct: 1.00, skillPerLv: 0.08, skillRadius: 120,
    },
    {
        key: 'leier', normalName: '电弧', skillName: '连锁闪电', passiveName: '雷鸣加速',
        kind: 'chain', hpPct: 0.14, attackPct: 0.85, attackPerLv: 0.065,
        attackInterval: 1.35, critRate: 0.08, critDamage: 1.9, reduction: 0.12,
        skillCd: 9, skillPct: 1.25, skillPerLv: 0.09, skillRadius: 270,
    },
];

function genericCombatDef(pet: PetDef): PetCombatDef {
    if (pet.type === 'defense') {
        return {
            key: pet.key, normalName: '盾击', skillName: '震地猛击', passiveName: pet.role,
            kind: 'guard', hpPct: 0.20, attackPct: 0.60, attackPerLv: 0.04,
            attackInterval: 1.70, critRate: 0.04, critDamage: 1.8, reduction: 0.18,
            skillCd: 13, skillPct: 1.40, skillPerLv: 0.09, skillRadius: 180,
        };
    }
    if (pet.type === 'attack') {
        return {
            key: pet.key, normalName: '火星弹', skillName: '流星连弹', passiveName: pet.role,
            kind: 'meteor', hpPct: 0.12, attackPct: 0.76, attackPerLv: 0.055,
            attackInterval: 1.40, critRate: 0.12, critDamage: 2.0, reduction: 0.08,
            skillCd: 11, skillPct: 0.88, skillPerLv: 0.065, skillRadius: 120,
        };
    }
    return {
        key: pet.key, normalName: '电弧', skillName: '连锁闪电', passiveName: pet.role,
        kind: 'chain', hpPct: 0.14, attackPct: 0.66, attackPerLv: 0.045,
        attackInterval: 1.45, critRate: 0.06, critDamage: 1.9, reduction: 0.11,
        skillCd: 11, skillPct: 1.00, skillPerLv: 0.07, skillRadius: 270,
    };
}

for (const pet of PET_DEFS) {
    if (!PET_COMBAT_DEFS.some(def => def.key === pet.key)) {
        PET_COMBAT_DEFS.push(genericCombatDef(pet));
    }
}

export function petCombatDef(key: string): PetCombatDef | undefined {
    return PET_COMBAT_DEFS.find(def => def.key === key);
}

export interface PetCombatStats {
    level: number;
    hpPct: number;
    attackPct: number;
    interval: number;
    critRate: number;
    critDamage: number;
    reduction: number;
    skillPct: number;
    skillCd: number;
}

export function petCombatStats(key: string, level: number): PetCombatStats | null {
    const def = petCombatDef(key);
    if (!def) return null;
    const lv = Math.max(1, Math.min(PET_MAX_LV, Math.floor(level) || 1));
    return {
        level: lv,
        hpPct: def.hpPct * (1 + (lv - 1) * 0.08),
        attackPct: def.attackPct + (lv - 1) * def.attackPerLv,
        interval: def.attackInterval / (1 + (lv - 1) * 0.025),
        critRate: def.critRate + (lv - 1) * 0.002,
        critDamage: def.critDamage + (lv - 1) * 0.02,
        reduction: def.reduction + Math.min(0.15, (lv - 1) * 0.006),
        skillPct: def.skillPct + (lv - 1) * def.skillPerLv,
        skillCd: Math.max(def.skillCd * 0.82, def.skillCd - (lv - 1) * 0.08),
    };
}

// ===== 图鉴排序：基础强度只用于展示与排序，不参与战斗结算 =====
export type PetRarity = 'SSR' | 'SR' | 'R';

export interface PetStrength {
    score: number;
    rank: number;
    rarity: PetRarity;
}

const PASSIVE_STAT_WEIGHT: Record<PetPassiveStat, number> = {
    hpPct: 110,
    atkPct: 180,
    hastePct: 145,
    critRateAdd: 210,
    reflectRate: 70,
    slowChance: 105,
    eliteDamagePct: 155,
    goldPct: 85,
};

const SKILL_EFFECT_WEIGHT: Record<PetSkillEffect, number> = {
    burn: 8, poison: 9, bleed: 8, slow: 7, stun: 8,
    execute: 10, heal: 8, haste: 8, gold: 5,
};

function computePetStrengthScore(pet: PetDef): number {
    const stats = petCombatStats(pet.key, 1);
    if (!stats) return 0;
    // 统一以 1 星模板计算，避免当前练度影响“基础强度/稀有度”。
    const passiveScore = pet.passives.reduce(
        (sum, p) => sum + p.base * PASSIVE_STAT_WEIGHT[p.stat], 0);
    const attackScore = stats.attackPct / stats.interval * 20;
    const skillScore = stats.skillPct * 12 / stats.skillCd * 10;
    const survivalScore = stats.hpPct * 24 + stats.reduction * 12;
    const critScore = stats.critRate * 18 + (stats.critDamage - 1.8) * 4;
    const profile = petSkillProfile(pet.key);
    return Math.round((passiveScore + attackScore + skillScore + survivalScore
        + critScore + SKILL_EFFECT_WEIGHT[profile.effect]) * 10) / 10;
}

const strengthRows = PET_DEFS.map(pet => ({
    key: pet.key,
    score: computePetStrengthScore(pet),
})).sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));

const strengthMap = new Map<string, PetStrength>();
strengthRows.forEach((row, index) => {
    const rank = index + 1;
    const rarity: PetRarity = rank <= 8 ? 'SSR' : rank <= 20 ? 'SR' : 'R';
    strengthMap.set(row.key, { score: row.score, rank, rarity });
});

export function petStrength(key: string): PetStrength {
    return strengthMap.get(key) || { score: 0, rank: PET_DEFS.length, rarity: 'R' };
}

export function sortedPetDefs(): PetDef[] {
    return PET_DEFS.slice().sort((a, b) => {
        const sa = petStrength(a.key), sb = petStrength(b.key);
        const rarityOrder: Record<PetRarity, number> = { SSR: 0, SR: 1, R: 2 };
        return rarityOrder[sa.rarity] - rarityOrder[sb.rarity]
            || sb.score - sa.score || a.key.localeCompare(b.key);
    });
}

export const PET_RARITY_COLORS: Record<PetRarity, string> = {
    SSR: '#F0C95E',
    SR: '#B58AD8',
    R: '#9FB4C4',
};

export function petCombatSkillText(key: string, level: number): string {
    const def = petCombatDef(key);
    const s = petCombatStats(key, level);
    if (!def || !s) return '';
    const profile = petSkillProfile(key);
    const pct = Math.round(s.skillPct * 100);
    const formText = profile.form === 'meteor'
        ? `连续3次范围打击，每段 ${pct}% 攻击伤害。`
        : profile.form === 'chain'
            ? `在目标间跳跃4次，每跳 ${pct}% 攻击伤害。`
            : `对目标区域造成 ${pct}% 攻击伤害。`;
    const effectText: Record<PetSkillEffect, string> = {
        burn: '附加3秒灼烧。',
        poison: '附加中毒，并减速1.8秒。',
        bleed: '附加3秒撕裂流血。',
        slow: '减速2秒。',
        stun: '短暂震慑目标。',
        execute: '对生命低于30%的目标追加处决伤害。',
        heal: '为主人回复3%最大生命。',
        haste: '自身攻速提高25%，持续4秒。',
        gold: '额外获得少量军资。',
    };
    return `${formText}${effectText[profile.effect]}`;
}
