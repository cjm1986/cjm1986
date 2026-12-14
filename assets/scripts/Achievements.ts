import * as GD from './GameData';
import { persist, save } from './SaveData';

// ===== 成就系统（20 条，全部在结算时统一判定，状态只升不降）=====
export type AchvGroup = 'battle' | 'school' | 'boss' | 'growth' | 'hidden';

export const ACHV_GROUPS: { key: AchvGroup; name: string }[] = [
    { key: 'battle', name: '战 斗' },
    { key: 'school', name: '流 派' },
    { key: 'boss', name: 'BOSS' },
    { key: 'growth', name: '成 长' },
    { key: 'hidden', name: '隐 藏' },
];

// 结算时由 BattleResult 传入的本局事实；字段缺失按 0/false 处理
export interface AchvRunFacts {
    diff: number;
    timeSec: number;
    realKills: number;
    chestsOpened: number;
    reviveUsed: number;
    adReviveBossKill: boolean;
    lowHpBossKill: boolean;
    schools: string[];
}

export interface AchvDef {
    key: string;
    name: string;
    desc: string;
    points: number;
    group: AchvGroup;
    hidden?: boolean;
    check: (r: AchvRunFacts) => boolean;
}

function anyCardMax(): boolean {
    return GD.CARD_DEFS.some(c => (save.cardsBest[c.key] || 0) >= c.maxLv);
}

function mainCardMax(): boolean {
    if (!save.mainCard) return false;
    const def = GD.CARD_DEFS.find(c => c.key === save.mainCard);
    return !!def && (save.cardsBest[save.mainCard] || 0) >= def.maxLv;
}

function firstBossOfTier(tier: 'elite' | 'big' | 'super'): boolean {
    const prefix = `${tier}_`;
    return Object.keys(save.bossCodex).some(k => k.indexOf(prefix) === 0 && save.bossCodex[k].first);
}

export const ACHV_DEFS: AchvDef[] = [
    // ===== 战斗 =====
    {
        key: 'clear20', name: '踏入焦土', points: 10, group: 'battle',
        desc: '首次通关难度 20',
        check: r => r.diff >= 20,
    },
    {
        key: 'kill1000', name: '千斩', points: 15, group: 'battle',
        desc: '单局击杀 1000 只怪',
        check: r => r.realKills >= 1000,
    },
    {
        key: 'survive20m', name: '不眠之战', points: 15, group: 'battle',
        desc: '单局存活 20 分钟',
        check: r => r.timeSec >= 20 * 60,
    },
    {
        key: 'reach100', name: '百战不殆', points: 30, group: 'battle',
        desc: '单局撑到难度 100',
        check: r => r.diff >= 100,
    },
    {
        key: 'noChest50', name: '原罪禁欲', points: 25, group: 'battle',
        desc: '一局不吃宝箱通关难度 50',
        check: r => r.diff >= 50 && r.chestsOpened === 0,
    },

    // ===== 流派 =====
    {
        key: 'schoolForm', name: '流派初成', points: 15, group: 'school',
        desc: '任一流派成型（流派等级 ≥ 6）',
        check: r => r.schools.length > 0,
    },
    {
        key: 'school100', name: '一脉登顶', points: 25, group: 'school',
        desc: '用某一流派通关难度 100',
        check: r => r.diff >= 100 && r.schools.length > 0,
    },
    {
        key: 'fiveSchools', name: '五脉归一', points: 50, group: 'school',
        desc: '五个流派都成型过一次',
        check: () => GD.SCHOOLS.every(s => save.schoolsFormed.indexOf(s.key) >= 0),
    },
    {
        key: 'cardMax', name: '登峰造极', points: 20, group: 'school',
        desc: '任意一张卡升满级',
        check: () => anyCardMax(),
    },
    {
        key: 'mainCardMax', name: '本命圆满', points: 25, group: 'school',
        desc: '本命卡升到上限',
        check: () => mainCardMax(),
    },

    // ===== BOSS =====
    {
        key: 'firstElite', name: '精英猎手', points: 10, group: 'boss',
        desc: '首次击杀精英 BOSS',
        check: () => firstBossOfTier('elite'),
    },
    {
        key: 'firstSuper', name: '弑神者', points: 30, group: 'boss',
        desc: '首次击杀超级 BOSS',
        check: () => firstBossOfTier('super'),
    },
    {
        key: 'allBosses', name: '首领图鉴全收', points: 60, group: 'boss',
        desc: '11 只 BOSS 全部首杀',
        check: () => GD.BOSS_CODEX.length > 0
            && GD.BOSS_CODEX.every(b => !!(save.bossCodex[b.key] && save.bossCodex[b.key].first)),
    },
    {
        key: 'boss10', name: '宿敌', points: 20, group: 'boss',
        desc: '同一只 BOSS 累计击杀 10 次',
        check: () => Object.keys(save.bossCodex).some(k => (save.bossCodex[k].kills || 0) >= 10),
    },

    // ===== 成长 =====
    {
        key: 'adReviveBoss', name: '死地后生', points: 15, group: 'growth',
        desc: '广告复活后反杀 BOSS',
        check: r => r.adReviveBossKill,
    },

    // ===== 隐藏 =====
    {
        key: 'lowHpBoss', name: '绝境反杀', points: 25, group: 'hidden', hidden: true,
        desc: '残血 1% 时反杀 BOSS',
        check: r => r.lowHpBossKill,
    },
    {
        key: 'zeroDeath50', name: '无伤过境', points: 20, group: 'hidden', hidden: true,
        desc: '单局零死亡通过难度 50',
        check: r => r.diff >= 50 && r.reviveUsed === 0,
    },
    {
        key: 'play10h', name: '久战成痴', points: 30, group: 'hidden', hidden: true,
        desc: '累计游玩 10 小时',
        check: () => save.playSeconds >= 10 * 3600,
    },
];

// 结算统一判定：先并入本局成型流派，再逐条检查；只发一次点，状态只升不降
export function evaluateAchievements(r: AchvRunFacts): AchvDef[] {
    for (const k of r.schools || []) {
        if (save.schoolsFormed.indexOf(k) < 0 && GD.SCHOOLS.some(s => s.key === k)) {
            save.schoolsFormed.push(k);
        }
    }
    const newly: AchvDef[] = [];
    for (const def of ACHV_DEFS) {
        if (save.achvState[def.key]) continue;
        let ok = false;
        try { ok = def.check(r); } catch { ok = false; }
        if (!ok) continue;
        save.achvState[def.key] = true;
        save.achvPoints += def.points;
        newly.push(def);
    }
    return newly;
}

// ===== 成就点兑换（骨架：能接的效果已接，展示框为占位）=====
export type AchvShopKind = 'title' | 'skin' | 'frame' | 'extraCard';
export interface AchvShopItem {
    key: string;
    name: string;
    desc: string;
    price: number;
    kind: AchvShopKind;
    title?: string;
    skinKey?: string;
    placeholder?: boolean;
    /** 停售但保留在完整商品表中，供旧成就点消费记录对账 */
    retired?: boolean;
}

export const ACHV_SHOP: AchvShopItem[] = [
    {
        key: 'shop_title', name: '称号「碎链之主」', price: 20, kind: 'title', title: '碎链之主',
        desc: '装备为当前称号（显示在兑换页状态）',
    },
    {
        key: 'shop_skin_gapblade', name: '皮肤「隙刃」', price: 80, kind: 'skin', skinKey: 'gapblade',
        desc: '已停售 · 可在武器界面使用皮肤碎片解锁', retired: true,
    },
    {
        key: 'shop_frame', name: '图鉴展示框', price: 40, kind: 'frame', placeholder: true,
        desc: '占位：图鉴展示框系统尚未接入',
    },
    {
        key: 'shop_extraCard', name: '开局多一张卡', price: 60, kind: 'extraCard',
        desc: '每局开局额外赠送 1 张随机卡',
    },
];

export function shopItemOwned(item: AchvShopItem): boolean {
    if (save.achvOwned[item.key]) return true;
    if (item.kind === 'skin' && item.skinKey) {
        return save.skins.unlocked.indexOf(item.skinKey) >= 0;
    }
    return false;
}

// 返回 ok / owned / poor / unavailable；扣点与效果都在这里完成
export function buyAchvItem(item: AchvShopItem): 'ok' | 'owned' | 'poor' | 'unavailable' {
    if (shopItemOwned(item)) return 'owned';
    // 占位条目只展示，不扣点：避免花掉成就点却没有任何实际效果
    if (item.placeholder || item.retired) return 'unavailable';
    if (save.achvPoints < item.price) return 'poor';
    save.achvPoints -= item.price;
    save.achvOwned[item.key] = true;
    if (item.kind === 'title' && item.title) {
        save.titleKey = item.key;
    } else if (item.kind === 'skin' && item.skinKey) {
        if (save.skins.unlocked.indexOf(item.skinKey) < 0) save.skins.unlocked.push(item.skinKey);
    }
    // extraCard 由 Battle 开局读取 achvOwned；frame 为占位，不会被购买
    persist();
    return 'ok';
}

// 读档校正：已达成成就应得点数 - 已兑换花费，若当前余额更低则补齐。
// 只向上修正，不会把玩家的点扣掉，也不会重复发放已领取奖励。
export function reconcileAchvPoints(): boolean {
    let changed = false;
    // 旧版本曾允许购买“展示框”占位条目，实际无任何效果：读档时原价退回并移除拥有态
    const placeholder = ACHV_SHOP.find(i => i.placeholder && i.kind === 'frame');
    if (placeholder && save.achvOwned[placeholder.key]) {
        save.achvPoints += placeholder.price;
        delete save.achvOwned[placeholder.key];
        changed = true;
    }
    let earned = 0;
    for (const def of ACHV_DEFS) if (save.achvState[def.key]) earned += def.points;
    for (const def of GD.STAGE_DEFS) {
        const progress = save.stageProgress[String(def.id)];
        if (progress && progress.cleared) earned += def.firstAchv;
    }
    let spent = 0;
    for (const item of ACHV_SHOP) if (save.achvOwned[item.key]) spent += item.price;
    const due = Math.max(0, earned - spent);
    if (save.achvPoints < due) {
        save.achvPoints = due;
        changed = true;
    }
    return changed;
}
