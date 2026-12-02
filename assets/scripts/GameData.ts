// 《碎链者》数值与规则表（移植自原 index.html）
export interface RunBuild {
    haste: number;   // 疾风连斩：攻速
    haste2: number;  // 残影连击：额外刀光概率
    leech: number;   // 鲜血渴望：击杀回血
    leech2: number;  // 背水一战：生命上限与回复
    crit: number;    // 毁灭暴击：暴击率/爆伤
    crit2: number;   // 处决印记：首领与残血增伤
}

// 皮肤属性：对应生存玩法的自动施法与近身受击
export interface SkinStats {
    atkSpeed: number;      // 自动施法速度加成（0.2 = +20%）
    range: number;         // 自动施法范围加成
    waveSpeed: number;     // 刀波飞行速度加成
    contactResist: number; // 近身受击伤害减免
    maxHp: number;         // 生命上限加成
    critChance: number;    // 暴击率加成（独立乘区，未点暴击流派也可生效）
    pierce: number;        // 刀波穿透加成（作用于所有刀光）
}

export interface SkinDef {
    key: string;
    name: string;
    unlockGold: number;
    desc: string;
    lore: string; // 皮肤界面展示的一句人物描述
    stats: SkinStats;
}

export const SKINS: SkinDef[] = [
    {
        key: 'default', name: '部落战士', unlockGold: 0, desc: '初始皮肤',
        lore: '从血环竞技场爬出来的新兵，肩上还留着锁链磨出的旧疤。他不问战旗插在哪里，只知道向前挥斧，直到最后一头野兽倒在焦土上。',
        stats: { atkSpeed: 0, range: 0, waveSpeed: 0, contactResist: 0, maxHp: 0, critChance: 0, pierce: 0 },
    },
    {
        key: 'blademaster', name: '剑圣', unlockGold: 300, desc: '累计军资 300（约第 2 局）',
        lore: '刀锋在他手里像是活物，风还没起，敌人已被斩成两半。剑圣信奉一击定生死，从不给对手第二次呼吸的机会。',
        stats: { atkSpeed: 0, range: 0, waveSpeed: 0.1, contactResist: 0, maxHp: 0, critChance: 0.1, pierce: 0 },
    },
    {
        key: 'thrall', name: '萨尔', unlockGold: 900, desc: '累计军资 900（约第 3 局）',
        lore: '雷电顺着掌心的裂纹低鸣，风暴是祖先留给他的战鼓。他背着锁链的记忆，也握着解放部落的誓约，在焦土上唤来雷霆。',
        stats: { atkSpeed: 0, range: 0, waveSpeed: 0, contactResist: 0, maxHp: 10, critChance: 0, pierce: 2 },
    },
    {
        key: 'grom', name: '格罗姆', unlockGold: 2500, desc: '累计军资 2,500（约第 5-6 局）',
        lore: '狂血在血管里烧了半辈子，他从不后退半步。哪怕浑身是伤，格罗姆也会把最后一口气砸进敌人的面门。',
        stats: { atkSpeed: 0, range: 0, waveSpeed: 0, contactResist: 0.2, maxHp: 15, critChance: 0, pierce: 0 },
    },
    {
        key: 'warchief', name: '大酋长', unlockGold: 6500, desc: '累计军资 6,500（约第 10-12 局）',
        lore: '暗金王座由无数战旗与骸骨铸成，他坐在这里俯视整片焦土。大酋长一声令下，部落的斧刃便会吞没黎明。',
        stats: { atkSpeed: 0, range: 0, waveSpeed: 0, contactResist: 0.1, maxHp: 40, critChance: 0, pierce: 0 },
    },
];

export function skinDef(key: string): SkinDef {
    return SKINS.find(s => s.key === key) || SKINS[0];
}

export function skinStats(key: string): SkinStats {
    return skinDef(key).stats;
}

export interface SkinTrait {
    label: string;
    value: string;
    kind: 'atk' | 'def' | 'base';
}

// 皮肤界面展示用的属性文案，由数值表统一派生
export function skinTraits(key: string): SkinTrait[] {
    const s = skinStats(key);
    const out: SkinTrait[] = [];
    if (s.atkSpeed) out.push({ label: '自动施法速度', value: `+${Math.round(s.atkSpeed * 100)}%`, kind: 'atk' });
    if (s.range) out.push({ label: '攻击范围', value: `+${Math.round(s.range * 100)}%`, kind: 'atk' });
    if (s.waveSpeed) out.push({ label: '刀波飞行速度', value: `+${Math.round(s.waveSpeed * 100)}%`, kind: 'atk' });
    if (s.critChance) out.push({ label: '暴击率', value: `+${Math.round(s.critChance * 100)}%`, kind: 'atk' });
    if (s.pierce) out.push({ label: '刀波穿透', value: `+${s.pierce}`, kind: 'atk' });
    if (s.maxHp) out.push({ label: '生命上限', value: `+${s.maxHp}`, kind: 'def' });
    if (s.contactResist) out.push({ label: '近身受击伤害', value: `-${Math.round(s.contactResist * 100)}%`, kind: 'def' });
    if (!out.length) out.push({ label: '均衡配置', value: '无额外加成', kind: 'base' });
    return out;
}

export interface PermUpgrade {
    key: string;
    name: string;
    base: number;
    maxLv: number;
    desc: (lv: number) => string;
    next: (lv: number) => string;
}

export const PERM_UPGRADES: PermUpgrade[] = [
    { key: 'grip', name: '碎骨之握', base: 100, maxLv: 999, desc: lv => `每杀 1 只怪，军资计数 +${1 + lv}`, next: lv => `+${1 + lv + 1}` },
    { key: 'blood', name: '先祖之血', base: 80, maxLv: 999, desc: lv => `击杀怒气 +${5 + lv}`, next: lv => `+${5 + lv + 1}` },
    { key: 'warcry', name: '战吼传承', base: 120, maxLv: 999, desc: lv => `连击窗口 ${500 + lv * 50}ms`, next: lv => `${500 + (lv + 1) * 50}ms` },
    { key: 'rageheart', name: '狂暴之心', base: 200, maxLv: 999, desc: lv => `狂暴时长 ${10 + lv}s`, next: lv => `${10 + lv + 1}s` },
    { key: 'range', name: '战斗饥渴', base: 150, maxLv: 999, desc: lv => `刀光射程 +${lv * 8}%`, next: lv => `+${(lv + 1) * 8}%` },
    { key: 'gold', name: '军资征收', base: 150, maxLv: 999, desc: lv => `军资获取 +${lv * 10}%`, next: lv => `+${(lv + 1) * 10}%` },
    { key: 'slow', name: '寒霜锁链', base: 120, maxLv: 999, desc: lv => `敌人移速 -${Math.min(60, lv * 4)}%`, next: lv => `-${Math.min(60, (lv + 1) * 4)}%` },
];

export function upgradePrice(base: number, lv: number): number {
    return base * (lv + 1);
}

export function killValue(u: Record<string, number>): number {
    return 1 + (u['grip'] || 0);
}
export function ragePerKill(u: Record<string, number>): number {
    return 5 + (u['blood'] || 0);
}
export function comboWindowMs(u: Record<string, number>): number {
    return 500 + (u['warcry'] || 0) * 50;
}
export function rageDurationMs(u: Record<string, number>): number {
    return 10000 + (u['rageheart'] || 0) * 1000;
}
// 战斗饥渴：同时放大范围指示圈与刀光实际飞行射程，保证视觉与判定一致
export function attackRangeMult(u: Record<string, number>): number {
    return 1 + (u['range'] || 0) * 0.08;
}
export function attackRangePx(u: Record<string, number>): number {
    return 50 * attackRangeMult(u);
}
export function goldMultiplier(u: Record<string, number>): number {
    return 1 + (u['gold'] || 0) * 0.1;
}
export function monsterSlow(u: Record<string, number>): number {
    return Math.max(0.4, 1 - (u['slow'] || 0) * 0.04);
}


// ===== 局内构筑 =====
// 三个流派各两张觉醒卡
export function extraShotChance(lv: number): number {
    return [0, 0.2, 0.3, 0.4, 0.5, 0.6][Math.max(0, Math.min(5, lv))];
}
// 背水一战：提升生命上限，升级时同步回复同等血量
export function backwaterHpBonus(lv: number): number {
    return [0, 20, 40, 60, 80, 100][Math.max(0, Math.min(5, lv))];
}
// 处决印记：对首领与残血目标的增伤
export function executeDamageBonus(lv: number): number {
    return [0, 0.2, 0.3, 0.4, 0.5, 0.6][Math.max(0, Math.min(5, lv))];
}

// 流派里程碑：5/10/20 级给明确的伤害跳档，让伤害数字和频率成长一样可被感知
function milestoneDamage(lv: number): number {
    return (lv >= 5 ? 1 : 0) + (lv >= 10 ? 1 : 0) + (lv >= 20 ? 2 : 0);
}

export function leechStats(lv: number) {
    const tier = Math.max(1, Math.min(5, lv)) - 1;
    const extra = Math.max(0, lv - 5);
    return {
        threshold: Math.max(1, [12, 10, 8, 6, 4][tier] - Math.floor(extra / 10)),
        bossHeal: 5 + Math.floor(extra / 10),
    };
}

// 疾风连斩：攻速加成递减、渐近 +200%，高等级不会把普攻间隔压到帧率以下，且每级仍有收益
export function hasteSpeedBonus(lv: number): number {
    const n = Math.max(0, lv);
    return 2 * n / (n + 10);
}

export function critChance(lv: number): number {
    return Math.min(0.6, Math.max(0, lv) * 0.12);
}
export function critBossDamage(lv: number): number {
    return 2 + Math.floor(Math.max(0, lv - 5) / 20);
}
export function critDamage(lv: number): number {
    return 2 + Math.max(0, lv - 1) * 0.15;
}
// 暴击范围加成改为常驻，保证命中判定与范围指示圈一致
export function critRangeMult(lv: number): number {
    return 1 + Math.min(0.5, Math.max(0, lv) * 0.05);
}
// 吸血阈值 Lv35 到 1 后，溢出等级转为生命上限
export function leechMaxHpBonus(lv: number): number {
    return Math.max(0, lv - 35) * 2;
}

export interface RunUpgradeDef {
    key: string;
    name: string;
    tag: string;
    maxLv: number;
    desc: (lv: number, b: RunBuild) => string;
}

// 局内觉醒：三个流派各两张卡，共六张，每次升级三选一（1~5 级）
export const RUN_UPGRADES: RunUpgradeDef[] = [
    {
        key: 'haste', name: '疾风连斩', tag: '迅捷', maxLv: 5,
        desc: lv => `普攻频率 +${Math.round(hasteSpeedBonus(lv) * 100)}% · 与狂暴叠加`,
    },
    {
        key: 'haste2', name: '残影连击', tag: '迅捷', maxLv: 5,
        desc: lv => `普攻有 ${Math.round(extraShotChance(lv) * 100)}% 概率追加一道刀光`,
    },
    {
        key: 'leech', name: '鲜血渴望', tag: '嗜血', maxLv: 5,
        desc: lv => {
            const s = leechStats(lv);
            return `每 ${s.threshold} 杀回 1 血 · 斩杀首领额外 +${s.bossHeal}`;
        },
    },
    {
        key: 'leech2', name: '背水一战', tag: '嗜血', maxLv: 5,
        desc: lv => `生命上限 +${backwaterHpBonus(lv)} · 升级时回复同等血量`,
    },
    {
        key: 'crit', name: '毁灭暴击', tag: '灭杀', maxLv: 5,
        desc: lv => `${Math.round(critChance(lv) * 100)}% 暴击 · 爆伤 ×${critDamage(lv).toFixed(1)}`,
    },
    {
        key: 'crit2', name: '处决印记', tag: '灭杀', maxLv: 5,
        desc: lv => `对首领与残血目标伤害 +${Math.round(executeDamageBonus(lv) * 100)}%`,
    },
];

export function xpNeed(level: number): number {
    return 8 + (level - 1) * 5;
}
export function allRunSkillsMaxed(b: RunBuild): boolean {
    return RUN_UPGRADES.every(u => (b as any)[u.key] >= u.maxLv);
}

// ===== 牢笼「觉醒」：跨局累积的永久流派等级（上限 999）=====
// 只有当前勾选的流派会在战斗里生效；每级收益与里程碑统一写进描述。
// 觉醒升级消耗：逐级翻倍，cost = 2^当前等级（Lv.1→2 花 2 点）
// 上限 Lv.999，2^998 仍在 Number 有限范围内，不会变成 Infinity
export function awakenUpgradeCost(lv: number): number {
    const n = Math.max(0, Math.floor(lv));
    return Math.pow(2, n);
}
export function awakenHasteBonus(lv: number): number {
    return Math.max(0, lv) * 0.005; // 每级 +0.5% 攻速
}
export function awakenExtraShotChance(lv: number): number {
    return Math.min(1, Math.max(0, lv) * 0.002); // 每级 +0.2%，Lv500 满概率
}
// 鲜血渴望：每 10 级回血阈值 -1（Lv110 到顶），每 50 级每次回血 +1
export function awakenLeechStats(lv: number) {
    const n = Math.max(0, Math.floor(lv));
    return {
        threshold: Math.max(1, 12 - Math.floor(n / 10)),
        heal: 1 + Math.floor(n / 50),
    };
}
export function awakenHpBonus(lv: number): number {
    return Math.max(0, lv) * 2; // 每级 +2 生命上限
}
export function awakenCritChance(lv: number): number {
    return Math.min(0.5, Math.max(0, lv) * 0.001); // 每级 +0.1%，Lv500 封顶 50%
}
export function awakenCritDamage(lv: number): number {
    return Math.max(0, lv) * 0.002; // 每级爆伤 +0.002x（+0.2%）
}
export function awakenExecuteBonus(lv: number): number {
    return Math.max(0, lv) * 0.002; // 每级 +0.2% 处决增伤
}

// 觉醒页文案：now 为当前等级效果，next 为下一级收益与里程碑
export function awakenInfo(key: string, lv: number): { now: string; next: string } {
    const n = Math.max(0, Math.floor(lv));
    const nx = n + 1;
    switch (key) {
        case 'haste': {
            const p = (awakenHasteBonus(n) * 100).toFixed(1);
            const p2 = (awakenHasteBonus(nx) * 100).toFixed(1);
            return { now: `攻速 +${p}%｜每级 +0.5%`, next: `下一级 +${p2}%｜Lv100 +50% · Lv500 +250%` };
        }
        case 'haste2': {
            const p = (awakenExtraShotChance(n) * 100).toFixed(1);
            const p2 = (awakenExtraShotChance(nx) * 100).toFixed(1);
            return { now: `追加刀光 ${p}%｜每级 +0.2%`, next: `下一级 ${p2}%｜Lv500 封顶 100%` };
        }
        case 'leech': {
            const a = awakenLeechStats(n), b = awakenLeechStats(nx);
            return {
                now: `每 ${a.threshold} 杀回 ${a.heal} 血｜10级阈值-1 · 50级回血+1`,
                next: `下一级：每 ${b.threshold} 杀回 ${b.heal} 血｜Lv110 阈值到顶`,
            };
        }
        case 'leech2': {
            const hp = awakenHpBonus(n), hp2 = awakenHpBonus(nx);
            return { now: `生命上限 +${hp}｜每级 +2`, next: `下一级 +${hp2}｜Lv100 +200 · Lv500 +1000` };
        }
        case 'crit': {
            const c = (awakenCritChance(n) * 100).toFixed(1), d = awakenCritDamage(n).toFixed(3);
            const c2 = (awakenCritChance(nx) * 100).toFixed(1), d2 = awakenCritDamage(nx).toFixed(3);
            return {
                now: `暴击率 +${c}% · 爆伤 +${d}x｜每级 +0.1%/+0.002x`,
                next: `下一级 +${c2}%/+${d2}x｜Lv500 暴击封顶 50%`,
            };
        }
        case 'crit2': {
            const p = (awakenExecuteBonus(n) * 100).toFixed(1);
            const p2 = (awakenExecuteBonus(nx) * 100).toFixed(1);
            return { now: `首领/残血增伤 +${p}%｜每级 +0.2%`, next: `下一级 +${p2}%｜Lv100 +20% · Lv500 +100%` };
        }
        default:
            return { now: '', next: '' };
    }
}

export const MONSTER_TYPES: Record<string, { hp: number; speed: number; scale: number; xp: number; colors: string[] }> = {
    normal: { hp: 1, speed: 1, scale: 1, xp: 1, colors: ['#7a4a9c', '#9c4a4a', '#4a6a9c', '#6a4a2c'] },
    fast: { hp: 0.65, speed: 1.55, scale: 0.82, xp: 1, colors: ['#4a6a9c', '#3498DB'] },
    tank: { hp: 2.5, speed: 0.62, scale: 1.25, xp: 3, colors: ['#9c4a4a', '#7a4a9c'] },
};

export const ELITE_TYPES = [
    { key: 'warrior', name: '兽人战士', color: '#27AE60' },
    { key: 'blademaster', name: '剑圣', color: '#4a6a9c' },
    { key: 'thrall', name: '先知', color: '#3498DB' },
    { key: 'grom', name: '血吼', color: '#9c4a4a' },
    { key: 'warchief', name: '大酋长', color: '#6a4a2c' },
];

export const WAVE_NAMES = ['普通适应', '快速突袭', '高血压进', '混编围攻'];

// 数字缩写：只使用「万 / 亿」两个后缀，一律取整（小数直接舍去）。
// 极大值（如 2^999）仍为有限数；超过 1e21 时回退到整数科学计数法，避免 Infinity/NaN/崩溃。
export function formatNum(n: number, _roundUp = false): string {
    if (!isFinite(n)) return '0';
    const sign = n < 0 ? '-' : '';
    const abs = Math.abs(n);
    const whole = (v: number): string => {
        if (v >= 1e21) return v.toExponential(0).replace('e+', 'e');
        return String(Math.floor(v));
    };
    if (abs >= 1e8) return sign + whole(abs / 1e8) + '亿';
    if (abs >= 1e4) return sign + whole(abs / 1e4) + '万';
    return sign + Math.floor(abs);
}

export function formatTime(sec: number): string {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return (m < 10 ? '0' : '') + m + ':' + (r < 10 ? '0' : '') + r;
}
