import type { SigilKind } from './UIKit';

// 财宝商店：常用补给与宠物/技能通用碎片分页展示。
export type ShopItemKind = 'gold' | 'stamina' | 'adSkip' | 'ult' | 'rage' | 'both'
    | 'skinFragments' | 'skillFragments' | 'petFragments';
export type ShopRarity = 'common' | 'rare' | 'epic' | 'legend';

export interface ShopItemDef {
    key: string;
    name: string;
    /** 图标下方的实际到账数量说明 */
    amountText: string;
    kind: ShopItemKind;
    amount: number;
    basePrice: number;
    /** 实付折扣，0.7 表示 7 折；所有价格均为固定真实价格 */
    discount: number;
    dailyLimit: number;
    rarity: ShopRarity;
    color: string;
    icon: SigilKind;
    /** 未分组商品归入常用补给 */
    category?: ShopCategory;
    /** 停售商品仅保留配置用于旧购买记录，不再展示或出售 */
    retired?: boolean;
}

export const SHOP_REFRESH_COST = 10;

// 商品固定配置：手动刷新只重置限购，不随机更换商品或折扣。
export const SHOP_ITEMS: ShopItemDef[] = [
    {
        key: 'gold_1000', name: '军资补给', amountText: '军资 +1000',
        kind: 'gold', amount: 1000, basePrice: 40, discount: 0.7, dailyLimit: 3,
        rarity: 'common', color: '#D8B76A', icon: 'coin',
    },
    {
        key: 'gold_5000', name: '军资箱', amountText: '军资 +5000',
        kind: 'gold', amount: 5000, basePrice: 180, discount: 0.7, dailyLimit: 2,
        rarity: 'rare', color: '#55B9F4', icon: 'coin',
    },
    {
        key: 'stamina_20', name: '体力药剂', amountText: '体力 +20',
        kind: 'stamina', amount: 20, basePrice: 30, discount: 0.8, dailyLimit: 3,
        rarity: 'rare', color: '#77D7A5', icon: 'bolt',
    },
    {
        key: 'ad_skip_1', name: '免广告卡', amountText: '免广告卡 +1',
        kind: 'adSkip', amount: 1, basePrice: 20, discount: 0.8, dailyLimit: 2,
        rarity: 'rare', color: '#55B9F4', icon: 'check',
    },
    {
        key: 'ad_skip_5', name: '免广告卡包', amountText: '免广告卡 +5',
        kind: 'adSkip', amount: 5, basePrice: 90, discount: 0.8, dailyLimit: 1,
        rarity: 'epic', color: '#B489E8', icon: 'check',
    },
    {
        key: 'ult_10', name: '皮肤碎片', amountText: '皮肤碎片 +10',
        kind: 'skinFragments', amount: 10, basePrice: 30, discount: 0.7, dailyLimit: 3,
        rarity: 'rare', color: '#D8B76A', icon: 'gem',
    },
    {
        key: 'ult_30', name: '皮肤碎片', amountText: '皮肤碎片 +30',
        kind: 'skinFragments', amount: 30, basePrice: 80, discount: 0.8, dailyLimit: 2,
        rarity: 'epic', color: '#D8B76A', icon: 'gem',
    },
    {
        key: 'ult_100', name: '皮肤碎片箱', amountText: '皮肤碎片 +100',
        kind: 'skinFragments', amount: 100, basePrice: 240, discount: 0.9, dailyLimit: 1,
        rarity: 'legend', color: '#E6B85C', icon: 'gem',
    },
    {
        key: 'rage_10', name: '战意碎片', amountText: '战意碎片 +10',
        kind: 'rage', amount: 10, basePrice: 30, discount: 0.7, dailyLimit: 3,
        rarity: 'rare', color: '#F06A5E', icon: 'gem', retired: true,
    },
    {
        key: 'rage_30', name: '战意碎片', amountText: '战意碎片 +30',
        kind: 'rage', amount: 30, basePrice: 80, discount: 0.8, dailyLimit: 2,
        rarity: 'epic', color: '#F06A5E', icon: 'gem', retired: true,
    },
    {
        key: 'rage_100', name: '战意碎片箱', amountText: '战意碎片 +100',
        kind: 'rage', amount: 100, basePrice: 240, discount: 0.9, dailyLimit: 1,
        rarity: 'legend', color: '#E6B85C', icon: 'gem', retired: true,
    },
    {
        key: 'both_10', name: '双相碎片箱', amountText: '蓝/红碎片各 +10',
        kind: 'both', amount: 10, basePrice: 50, discount: 0.8, dailyLimit: 1,
        rarity: 'epic', color: '#B489E8', icon: 'shield', retired: true,
    },
    {
        key: 'skill_frag_10', name: '技能碎片小箱', amountText: '技能碎片 +10',
        kind: 'skillFragments', amount: 10, basePrice: 20, discount: 1, dailyLimit: 5,
        rarity: 'common', color: '#83CF91', icon: 'gem', category: 'fragments',
    },
    {
        key: 'skill_frag_50', name: '技能碎片大箱', amountText: '技能碎片 +50',
        kind: 'skillFragments', amount: 50, basePrice: 90, discount: 1, dailyLimit: 2,
        rarity: 'epic', color: '#83CF91', icon: 'gem', category: 'fragments',
    },
    {
        key: 'pet_frag_10', name: '宠物碎片小箱', amountText: '宠物碎片 +10',
        kind: 'petFragments', amount: 10, basePrice: 20, discount: 1, dailyLimit: 5,
        rarity: 'common', color: '#D8B76A', icon: 'paw', category: 'fragments',
    },
    {
        key: 'pet_frag_50', name: '宠物碎片大箱', amountText: '宠物碎片 +50',
        kind: 'petFragments', amount: 50, basePrice: 90, discount: 1, dailyLimit: 2,
        rarity: 'legend', color: '#D8B76A', icon: 'paw', category: 'fragments',
    },
];

export type ShopCategory = 'supply' | 'fragments';

export const SHOP_CATEGORY_ITEMS: Record<ShopCategory, ShopItemDef[]> = {
    supply: SHOP_ITEMS.filter(item => !item.retired && item.category !== 'fragments'),
    fragments: SHOP_ITEMS.filter(item => !item.retired && item.category === 'fragments'),
};

export function getShopItem(key: string): ShopItemDef | undefined {
    return SHOP_ITEMS.find(item => item.key === key);
}

export function shopItemPrice(item: ShopItemDef): number {
    return Math.max(1, Math.round(item.basePrice * item.discount));
}

export function shopDiscountText(item: ShopItemDef): string {
    return `${Math.round(item.discount * 10)}折`;
}
