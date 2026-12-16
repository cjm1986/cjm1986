import type { SigilKind } from './UIKit';

// 财宝商店：常用补给商品。
export type ShopItemKind = 'gold' | 'stamina' | 'skinFragments';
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
}

export const SHOP_REFRESH_COST = 10;

// 商品固定配置：手动刷新只重置限购，不随机更换商品或折扣。
// 在售 9 件按 3×3 商品柜排列：军资 / 体力 / 皮肤碎片各 3 档。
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
        key: 'gold_15000', name: '军资大箱', amountText: '军资 +15000',
        kind: 'gold', amount: 15000, basePrice: 460, discount: 0.8, dailyLimit: 1,
        rarity: 'legend', color: '#E6B85C', icon: 'coin',
    },
    {
        key: 'stamina_20', name: '体力药剂', amountText: '体力 +20',
        kind: 'stamina', amount: 20, basePrice: 30, discount: 0.8, dailyLimit: 3,
        rarity: 'rare', color: '#77D7A5', icon: 'bolt',
    },
    {
        key: 'stamina_40', name: '体力药剂·大', amountText: '体力 +40',
        kind: 'stamina', amount: 40, basePrice: 55, discount: 0.8, dailyLimit: 2,
        rarity: 'epic', color: '#77D7A5', icon: 'bolt',
    },
    {
        key: 'stamina_60', name: '体力药剂·特大', amountText: '体力 +60',
        kind: 'stamina', amount: 60, basePrice: 78, discount: 0.8, dailyLimit: 1,
        rarity: 'legend', color: '#77D7A5', icon: 'bolt',
    },
    {
        key: 'ult_10', name: '战魂', amountText: '战魂 +10',
        kind: 'skinFragments', amount: 10, basePrice: 30, discount: 0.7, dailyLimit: 3,
        rarity: 'rare', color: '#D8B76A', icon: 'soul',
    },
    {
        key: 'ult_30', name: '战魂', amountText: '战魂 +30',
        kind: 'skinFragments', amount: 30, basePrice: 80, discount: 0.8, dailyLimit: 2,
        rarity: 'epic', color: '#D8B76A', icon: 'soul',
    },
    {
        key: 'ult_100', name: '战魂箱', amountText: '战魂 +100',
        kind: 'skinFragments', amount: 100, basePrice: 240, discount: 0.9, dailyLimit: 1,
        rarity: 'legend', color: '#E6B85C', icon: 'soul',
    },
];

export type ShopCategory = 'supply';

export const SHOP_CATEGORY_ITEMS: Record<ShopCategory, ShopItemDef[]> = {
    supply: SHOP_ITEMS,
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
