import { SpriteFrame } from 'cc';
import { save } from '../SaveData';
import type { SignReward } from '../SaveData';
import type { AccountStatKey } from '../AccountGrowth';
import type { PetRarity } from '../Pets';
import { ICON_SIGIL } from '../UIKit';
import type { SigilKind } from '../UIKit';

/**
 * UI 通用纯函数（从 GameRoot.ts 迁出）。
 *
 * 这里只放不依赖任何界面状态的小工具：给按钮算文案、算倒计时、
 * 给排行榜算展示用的昵称与头像。放一起是为了让各页面共用，
 * 又不必为了一个字符串格式化去引用整个 GameRoot。
 */

/** 签到奖励按钮上的文字 */
export function signRewardButtonText(reward: SignReward): string {
    if (reward.kind === 'pet') return `宠物 ×${reward.amount}`;
    if (reward.kind === 'skill') return `技能 ×${reward.amount}`;
    return `财宝 +${reward.amount}`;
}

/** 剩余刷新时间：HH:MM:SS，跨天按自然时长倒计时 */
export function formatSignCountdown(ms: number): string {
    const total = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return `${`${h}`.padStart(2, '0')}:${`${m}`.padStart(2, '0')}:${`${s}`.padStart(2, '0')}`;
}

/** 排行榜里展示的昵称：本人且用微信昵称时显示真实昵称 */
export function lbDisplayName(entry: { me?: boolean; name: string }): string {
    if (entry.me && !save.leaderboardAnonymous
        && save.nicknameSource === 'wechat' && save.nickname) return save.nickname;
    return entry.name;
}

/** 排行榜里展示的头像：匿名时留空 */
export function lbDisplayAvatar(entry: { me?: boolean; avatarUrl?: string }): string {
    if (save.leaderboardAnonymous) return '';
    if (entry.me && save.nicknameSource === 'wechat') return save.wxAvatarUrl || entry.avatarUrl || '';
    return entry.avatarUrl || '';
}

// ===== 图鉴与属性图标共用数据 =====
// 这几张表和尺寸常量原来散在 GameRoot.ts 里，图鉴页搬出去后两边都要用，
// 统一放在这里，谁用谁引。

/** 宠物/技能图鉴四列窄卡尺寸：卡片只放关键状态，完整说明在详情浮层 */
export const COLLECTION_CARD_W = 158;
export const COLLECTION_CARD_H = 190;
export const COLLECTION_ROW_H = 208;
export const COLLECTION_TOP_PAD = 14;
export const COLLECTION_BOTTOM_PAD = 18;

/** 六项属性对应的纹章图标 */
export const STAT_ICONS: Record<AccountStatKey, SigilKind> = {
    attack: ICON_SIGIL.attack, hp: ICON_SIGIL.hp, haste: ICON_SIGIL.haste,
    lifesteal: ICON_SIGIL.lifesteal, critRate: ICON_SIGIL.critRate, critDamage: ICON_SIGIL.critDamage,
};

/** 局内卡图鉴与三选一共用图标映射 */
export const BATTLE_CARD_ICONS: Record<string, SigilKind> = {
    holySwordCd: 'sword', rageExtend: 'crown',
    blades: 'sword', bladeHaste: 'bolt', volley: 'arrow',
    pierce: 'sword', width: 'arrow', pierceMastery: 'arrow',
    crit: 'skull', lifesteal: 'gem', execute: 'skull',
    energy: 'bolt', warcry: 'crown', chargeCore: 'gem',
    slow: 'gem', range: 'arrow', frostBounce: 'arrow',
};

/** 图鉴条目：宠物/属性/技能/局内卡共用一套展示字段 */
export interface CollectionEntry {
    key: string;
    name: string;
    category: string;
    color: string;
    icon: SigilKind;
    image: SpriteFrame | null;
    artKey: string;
    levelText: string;
    valueText: string;
    cost: number | null;
    progress: number | null;
    effect: string;
    next: string;
    note?: string;
    kind: 'pet' | 'stat' | 'skill' | 'battle';
    rarity?: PetRarity;
}

/** 列表卡片共用固定纯色，不用顶部渐变 */
export const SOLID_CARD_FILLS = [
    '#17130F', '#15170F', '#0F1713', '#0D1618', '#10141B',
    '#14121B', '#18111A', '#1B1114', '#17130F', '#1B120F',
];
