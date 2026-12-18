import { Node, Sprite } from 'cc';
import {
    BATTLE_CARD_ICONS, COLLECTION_BOTTOM_PAD, COLLECTION_CARD_H, COLLECTION_CARD_W,
    COLLECTION_ROW_H, COLLECTION_TOP_PAD, STAT_ICONS,
} from '../uiCommon';
import type { CollectionEntry } from '../uiCommon';
import { BlockInputEvents, Color, Label } from 'cc';
import { ACCOUNT_LEVEL_MAX, ACCOUNT_STAT_DEFS, accountCoinsPerSecond, accountLevelCost, AccountStatKey, accountStatValue, accountTitle } from '../../AccountGrowth';
import { audioMgr } from '../../AudioMgr';
import { IDLE_CAP_MS, IDLE_EFFICIENCY } from '../../IdleGrowth';
import { PET_DEFS, PET_MAX_LV, PET_RARITY_COLORS, PET_SLOT_COUNT, PET_TYPE_NAMES, petCombatDef, petCombatSkillText, petCombatStats, petPassiveText, petSkillProfile, petStrength, sortedPetDefs } from '../../Pets';
import { claimDailySign, claimIdleReward, getAccountStatLevel, getAccountStatUpgradeCost, getDailySignStatus, getIdleStatus, getPetCopies, getPetLevel, getPetUpgradeCost, getSignReward, getSkillCopies, getSkillLevel, getSkillUpgradeCost, persist, save, upgradeAccountLevel, upgradeAccountStat, upgradePet, upgradeSkill } from '../../SaveData';
import { SKILL_DEFS, skillEffectText } from '../../Skills';
import { formatSignCountdown, signRewardButtonText } from '../../ui/uiCommon';
import { animateScreenIn, METAL, mkBar, mkButton, mkCard, mkChip, mkDivider, mkLabel, mkNode, mkPageHeader, mkRect, mkSigil, mkSkillIcon, mkSprite, SKILL_ICON_SIZE, SkillIconSize, STATE, tap, TYPE, UI, UI_THEMES, wxTopInset } from '../../UIKit';
import * as GD from '../../GameData';

/**
 * 图鉴 / 账号等级 / 每日签到 / 挂机收益（从 GameRoot.ts 迁出）。
 *
 * 四类养成页：宠物与技能图鉴（含详情与升星）、账号等级与六项属性、
 * 每日签到与连签、挂机收益结算。界面状态仍挂在 GameRoot 上，这里只通过 host 读写。
 */
export interface CollectionScreenHost {
    sf: any;
    skillArt: any;
    W: any;
    H: any;
    openScreen: any;
    showMenu: any;
    toast: any;
    scrollList: any;
    tapInView: any;
    overlay: any;
    mkSoulIcon: any;
}

export class CollectionScreen {
    constructor(private host: CollectionScreenHost) {}

    // ===== 宠物 / 技能：顶部空装配槽 + 四列图鉴；不伪造拥有与装配状态 =====
    showSkills(scrollOffset = 0): void {
        this.showCollection('skill', scrollOffset);
    }

    showPets(scrollOffset = 0): void {
        this.showCollection('pet', scrollOffset);
    }

    collectionEntries(kind: 'pet' | 'skill'): CollectionEntry[] {
        if (kind === 'pet') {
            return sortedPetDefs().map((pet, i) => {
                const lv = getPetLevel(pet.key);
                const unlocked = lv > 0;
                const maxed = lv >= PET_MAX_LV;
                const copies = getPetCopies(pet.key);
                const upgradeCost = getPetUpgradeCost(pet.key);
                return {
                    key: pet.key,
                    name: pet.name,
                    category: PET_TYPE_NAMES[pet.type],
                    color: pet.color,
                    icon: pet.sigil,
                    image: this.host.sf(`pet/${pet.key}`),
                    artKey: pet.key,
                    levelText: unlocked ? `${lv}星` : '未解锁',
                    valueText: maxed ? `已满星 · 同名宠物 ${copies}`
                        : unlocked ? `同名宠物 ${copies}${upgradeCost ? ` / 升星 ${upgradeCost}` : ''}`
                            : `未解锁 · NO.${String(i + 1).padStart(2, '0')}`,
                    cost: upgradeCost,
                    progress: null,
                    effect: unlocked ? petPassiveText(pet.key, lv) : petPassiveText(pet.key, 1),
                    next: maxed ? '已达到最高星级'
                        : unlocked ? `下级：${petPassiveText(pet.key, lv + 1)}`
                            : `解锁后：${petPassiveText(pet.key, 1)}`,
                    kind: 'pet' as const,
                    rarity: petStrength(pet.key).rarity,
                };
            });
        }

        const masteries: CollectionEntry[] = SKILL_DEFS.map(def => {
            const lv = getSkillLevel(def.key);
            const cost = getSkillUpgradeCost(def.key);
            const copies = getSkillCopies(def.key);
            const unlocked = lv > 0;
            return {
                key: def.key,
                name: def.name,
                category: '',
                color: '#9FD8B4',
                icon: STAT_ICONS[def.stat],
                image: this.host.sf(`skill/${def.stat}`),
                artKey: def.stat,
                levelText: unlocked ? `Lv.${lv}` : '未研习',
                valueText: cost === null ? '已满级' : `同名 ${copies} / 需 ${cost}`,
                cost,
                progress: lv / def.maxLv,
                effect: skillEffectText(def, lv),
                next: cost === null ? '已达到最高等级' : `下级：${def.statName}等级 +${lv + 1}`,
                kind: 'skill' as const,
            };
        });

        const stats: CollectionEntry[] = ACCOUNT_STAT_DEFS.map(def => {
            const lv = getAccountStatLevel(def.key);
            const cost = getAccountStatUpgradeCost(def.key);
            return {
                key: def.key,
                name: def.name,
                category: '',
                color: '#83CF91',
                icon: STAT_ICONS[def.key],
                image: this.host.sf(`skill/${def.key}`),
                artKey: def.key,
                levelText: `Lv.${lv}`,
                valueText: `当前 ${accountStatValue(def.key, lv, def.key === 'attack' ? save.growthAttackBonus : def.key === 'hp' ? save.growthHpBonus : 0)}`,
                cost,
                progress: null,
                effect: `当前效果：${accountStatValue(def.key, lv, def.key === 'attack' ? save.growthAttackBonus : def.key === 'hp' ? save.growthHpBonus : 0)}`,
                next: cost === null ? '已达到最高等级' : `下级效果：${accountStatValue(def.key, lv + 1, def.key === 'attack' ? save.growthAttackBonus : def.key === 'hp' ? save.growthHpBonus : 0)}`,
                note: '永久加成，无需装配，开局完整生效。',
                kind: 'stat' as const,
            };
        });

        const battles: CollectionEntry[] = GD.COLLECTION_CARD_DEFS.map(def => {
            const raw = Math.floor(Number(save.cardsBest[def.key]) || 0);
            const best = Math.max(0, Math.min(def.maxLv, raw));
            const atMax = best >= def.maxLv;
            const archived = !GD.cardDef(def.key);
            return {
                key: def.key,
                name: def.name,
                category: archived ? '旧版' : '',
                color: archived ? '#8B867D' : '#D9B26A',
                icon: BATTLE_CARD_ICONS[def.key] || 'bolt',
                image: this.host.skillArt(def.key),
                artKey: GD.cardArtKey(def.key),
                levelText: archived ? `旧版最高 ${best}` : `历史最高 ${best}`,
                valueText: `上限 ${def.maxLv}`,
                cost: null,
                progress: best / Math.max(1, def.maxLv),
                effect: best > 0
                    ? (GD.cardEffect(def.key, best) || '尚未记录该卡效果。')
                    : archived ? '旧版卡片，当前卡池已不再掉落。' : '尚未获得该卡片，暂无历史最高效果。',
                next: archived
                    ? (atMax ? '已达到该卡等级上限' : '旧版卡已退出当前卡池，仅保留历史最高记录')
                    : atMax ? '已达到该卡等级上限' : `Lv.${best + 1} 效果：${GD.cardEffect(def.key, best + 1)}`,
                note: archived
                    ? '旧版图鉴：仅保留卡片与历史最高记录，不回到当前卡池，也不提供永久属性。'
                    : '历史最高仅作图鉴记录，不提供永久属性，也不能用于升级。',
                kind: 'battle' as const,
            };
        });
        return masteries.concat(stats, battles);
    }

    showCollection(kind: 'pet' | 'skill', initialOffset = 0): void {
        const W = this.host.W, H = this.host.H, top = H / 2 - wxTopInset();
        const isPet = kind === 'pet';
        const title = isPet ? '宠物' : '技能';
        const entries = this.collectionEntries(kind);
        const theme = UI_THEMES.talent;
        const ov = this.host.openScreen(isPet ? 'Pets' : 'Skills', () => this.host.showMenu(), { theme });
        mkPageHeader(ov, title, top, () => this.host.showMenu(), '',
            { ornaments: false, divider: false, theme });

        // 槽位数据源：宠物页用 petSlots，技能页用 skillSlots。
        // 同一 key 可能同时属于特训与局内卡（如 lifesteal），必须先判类型再查条目。
        const slots = isPet ? save.petSlots : save.skillSlots;
        const slotKind = (key: string): CollectionEntry['kind'] | null => {
            if (isPet) return PET_DEFS.some(pet => pet.key === key) ? 'pet' : null;
            if (SKILL_DEFS.some(def => def.key === key)) return 'skill';
            if (GD.cardDef(key)) return 'battle';
            if (ACCOUNT_STAT_DEFS.some(def => def.key === key)) return 'stat';
            return null;
        };
        if (!isPet) {
            // 基础特训不再占槽；只清掉非技能精通、非局内卡的旧槽位数据。
            for (let i = 0; i < slots.length; i++) {
                const key = slots[i];
                const kind = key ? slotKind(key) : null;
                if (key && kind !== 'skill' && kind !== 'battle') slots[i] = null;
            }
        }
        // 宠物、已研习技能与当前局内卡可装配；基础特训不占槽。
        const isEquippable = (e: CollectionEntry): boolean => {
            if (e.kind === 'stat') return false;
            if (e.kind === 'skill') return getSkillLevel(e.key) > 0;
            if (e.kind === 'battle') return !!GD.cardDef(e.key);
            return e.kind === 'pet' && getPetLevel(e.key) > 0;
        };
        const slotCount = isPet ? PET_SLOT_COUNT : 5;
        let countEquipped = slots.filter(k => k !== null).length;

        const countLb = mkLabel(ov, isPet ? `已上阵：${countEquipped}/${slotCount}` : `已装配：${countEquipped}/${slotCount}`, 21, '#F1E5CF',
            -W / 2 + 116, top - 153, 220, 30, { bold: true, wrap: false });
        const renderSlots = (): void => {
            // 旧槽位全清（重绘用）
            const slotsRoot = ov.getChildByName('SlotsRoot');
            if (slotsRoot) slotsRoot.destroy();
            const root = mkNode(ov, 'SlotsRoot', 0, 0, W, 140);
            for (let i = 0; i < slotCount; i++) {
                const x = (i - (slotCount - 1) / 2) * (isPet ? 142 : 122);
                const y = top - 235;
                const slotW = 112;
                const slotH = 112;
                const card = mkCard(root, x, y, slotW, slotH, {
                    fill: '#15130F', topFill: '#2B241A', bottomFill: '#0B0B09',
                    stroke: '#554A3A', strokeWidth: 1.4, radius: 7, shadow: false,
                });
                const key = slots[i];
                const labelY = y - 74;
                if (key) {
                    // 已装配：按实际类型找条目，避免同名 key 命中另一类图鉴。
                    const kind = slotKind(key);
                    const e = kind ? entries.find(en => en.key === key && en.kind === kind) : undefined;
                    if (e) {
                        if (e.image) {
                            if (isPet) mkSprite(card, e.image, 0, 3, 104, 104);
                            else mkSkillIcon(card, e.image, e.artKey, 0, 3, SKILL_ICON_SIZE.slot);
                        } else mkSigil(card, e.icon, 0, 3, 52, e.color, 245);
                        const nameText = e.kind === 'pet'
                            ? `${e.name} · ${getPetLevel(key)}星`
                            : e.kind === 'skill'
                                ? `${e.name} · Lv.${getSkillLevel(key)}`
                                : e.name;
                        const nameLabel = mkLabel(root, nameText, 13, '#F4E7CF', x, labelY,
                            128, 20, { bold: true, wrap: false });
                        nameLabel.overflow = Label.Overflow.SHRINK;
                        tap(card, () => {
                            // 点已装配槽位 → 卸下
                            slots[i] = null;
                            persist();
                            countEquipped = slots.filter(k => k !== null).length;
                            countLb.string = isPet
                                ? `已上阵：${countEquipped}/${slotCount}`
                                : `已装配：${countEquipped}/${slotCount}`;
                            renderSlots();
                            this.host.toast(isPet ? '已卸下，宠物回到图鉴' : '已卸下');
                        });
                    }
                } else {
                    // 空槽不叠近黑色内框；名称与提示只保留一行。
                    mkSigil(card, isPet ? 'paw' : 'lock', 0, 8, 46, '#716858', 180);
                    mkLabel(card, isPet ? '空位' : '空槽', 14, '#82796A', 0, -40, 86, 22, { wrap: false });
                    tap(card, () => this.host.toast(isPet ? '点击下方宠物的“上阵”按钮' : '点下方图鉴条目进行装配'));
                }
            }
        };
        renderSlots();

        const countY = top - 348;
        mkCard(ov, 0, countY, W - 48, 46, {
            fill: '#1A1712', topFill: '#30281D', stroke: '#716047',
            strokeWidth: 1.3, radius: 5, shadow: false,
        });
        const ownedPetCount = isPet ? PET_DEFS.filter(pet => getPetLevel(pet.key) > 0).length : 0;
        mkLabel(ov, isPet ? `宠物图鉴 · 已拥有 ${ownedPetCount}/${entries.length}` : `技能大全 ${entries.length} 项`,
            23, '#FFF0D2', 0, countY, W - 100, 34, { bold: true, wrap: false });

        const listTop = top - 382;
        const listBottom = -H / 2 + 144;
        const listH = Math.max(260, listTop - listBottom);
        const rows = Math.ceil(entries.length / 4);
        // 宠物/技能共用紧凑卡：图标、进度与底栏都在卡片内部。
        const contentH = rows * COLLECTION_ROW_H + COLLECTION_TOP_PAD + COLLECTION_BOTTOM_PAD;
        const list = this.host.scrollList(ov, 0, (listTop + listBottom) / 2,
            W - 40, listH, contentH, initialOffset);

        const fitLabel = (parent: Node, text: string, size: number, color: string,
            x: number, y: number, w: number, h: number, bold = false): Label => {
            const lb = mkLabel(parent, text, size, color, x, y, w, h, { bold, wrap: false });
            lb.overflow = Label.Overflow.SHRINK;
            return lb;
        };

        entries.forEach((entry, i) => {
            const row = Math.floor(i / 4);
            const col = i % 4;
            const x = (col - 1.5) * 168;
            const petArt = entry.kind === 'pet';
            const cardH = COLLECTION_CARD_H;
            const y = contentH / 2 - COLLECTION_TOP_PAD - row * COLLECTION_ROW_H
                - cardH / 2;
            const card = mkCard(list.content, x, y, COLLECTION_CARD_W, cardH, {
                fill: entry.kind === 'stat' ? '#111B13' : '#15130F',
                topFill: entry.kind === 'stat' ? '#253B28' : '#2C251B',
                bottomFill: '#0A0C09', stroke: entry.color, strokeWidth: 1.35,
                radius: 7, shadow: false,
            });
            if (entry.image) {
                if (petArt) mkSprite(card, entry.image, 0, 33, 116, 116);
                else mkSkillIcon(card, entry.image, entry.artKey, 0, 33, SKILL_ICON_SIZE.codex);
            } else {
                mkRect(card, '#080D0A', 0, 24, 116, 78, 255, 6, '#4C5142', 1);
                mkSigil(card, entry.icon, 0, 24, 47, entry.color, 245);
            }
            // 角标在头像之后绘制；技能卡不显示分类标签，宠物与旧版状态保留。
            if (entry.category) {
                mkChip(card, entry.category, COLLECTION_CARD_W / 2 - 39, cardH / 2 - 17,
                    64, { color: entry.color, fill: '#100E0B', h: 26, fontSize: 14 });
            }
            if (entry.kind === 'pet' && entry.rarity) {
                const rarityColor = PET_RARITY_COLORS[entry.rarity];
                mkChip(card, entry.rarity, -COLLECTION_CARD_W / 2 + 31, cardH / 2 - 17,
                    52, { color: rarityColor, fill: '#100E0B', h: 26, fontSize: 14 });
            }

            if (petArt) {
                // 宠物大图铺满上半部，等级用同色描边的小底签压住，保证可读性。
                mkRect(card, '#080B08', 0, -17, 84, 25, 216, 6, entry.color, 1);
                fitLabel(card, entry.levelText, 17, '#FFF1D7', 0, -17, 80, 23, true);
            } else {
                fitLabel(card, entry.levelText, entry.kind === 'battle' ? 15 : 17,
                    '#FFF1D7', 0, -17, 142, 23, true);
            }
            if (entry.progress !== null) {
                mkBar(card, 0, -40, 120, 10, entry.progress,
                    { track: '#090B09', from: '#8C7A35', to: '#F2DB63' });
            } else if (!petArt) {
                fitLabel(card, entry.valueText, 14, '#D7C9B2', 0, -40, 142, 20);
            }

            const equippable = isEquippable(entry);
            // 统一底栏：左侧数量/费用，中间名字，右侧装配按钮；全部位于卡片内部。
            const footerY = -78;
            mkDivider(card, 0, -55, 132);
            let countText = '';
            let countColor = '#D7C9B2';
            if (entry.kind === 'pet') {
                const lv = getPetLevel(entry.key);
                const copies = getPetCopies(entry.key);
                if (lv <= 0) {
                    countText = `NO.${String(i + 1).padStart(2, '0')}`;
                    countColor = UI.dim;
                } else if (entry.cost === null) {
                    countText = '满星';
                    countColor = UI.gold;
                } else {
                    countText = `${copies}/${entry.cost}`;
                    countColor = copies >= entry.cost ? '#9FE2B0' : '#D7C9B2';
                }
            } else if (entry.kind === 'skill') {
                const copies = getSkillCopies(entry.key);
                if (entry.cost === null) {
                    countText = '满级';
                    countColor = UI.gold;
                } else {
                    countText = `${copies}/${entry.cost}`;
                    countColor = copies >= entry.cost ? '#9FE2B0' : '#D7C9B2';
                }
            } else if (entry.kind === 'stat') {
                countText = entry.cost === null ? '满级' : GD.formatNum(entry.cost);
                countColor = entry.cost === null ? UI.gold : '#E0C58D';
            }
            if (countText) fitLabel(card, countText, 12, countColor, -56, footerY, 40, 22, true);

            const nameLabel = mkLabel(card, entry.name, 16, '#FFF0D8',
                0, footerY, equippable ? 54 : countText ? 62 : 146, 22,
                { bold: true, wrap: false, align: 'center' });
            nameLabel.overflow = Label.Overflow.SHRINK;
            // 装配按钮与名称同一行；作为卡片子节点，touchEnd 停止冒泡，不会误开详情。
            if (equippable) {
                const already = slots.indexOf(entry.key);
                const btnFill = already >= 0 ? STATE.plusFill : METAL.raised;
                const btnStroke = already >= 0 ? STATE.plusStroke : METAL.edge;
                const btnX = 52;
                const btnW = 46;
                const equipBtn = mkCard(card, btnX, footerY, btnW, 26, {
                    fill: btnFill, topFill: btnStroke, stroke: btnStroke, strokeWidth: 1.2,
                    radius: 6, shadow: false,
                });
                mkLabel(equipBtn, already >= 0 ? '卸下' : entry.kind === 'pet' ? '上阵' : '装配', 13, '#F4FFF3', 0, 1, btnW - 6, 22,
                    { bold: true, wrap: false });
                this.host.tapInView(list.view, equipBtn, () => {
                    if (already >= 0) {
                        slots[already] = null;
                        persist();
                    } else {
                        const emptyIdx = slots.indexOf(null);
                        if (emptyIdx < 0) {
                            this.host.toast(isPet ? '4 个上阵位已满，请先卸下一只宠物' : '装配已满 5 个，请先卸下一个');
                            return;
                        }
                        slots[emptyIdx] = entry.key;
                        persist();
                    }
                    const offset = list.getOffset();
                    if (kind === 'skill') this.showSkills(offset);
                    else this.showPets(offset);
                });
            }
            this.host.tapInView(list.view, card, () => {
                this.showCollectionDetail(entry, () => {
                    const offset = list.getOffset();
                    if (kind === 'skill') this.showSkills(offset);
                    else this.showPets(offset);
                });
            });
        });

        animateScreenIn(ov);
    }

    upgradeCollectionEntry(entry: CollectionEntry, onSuccess: () => void): void {
        if (entry.kind !== 'stat' && entry.kind !== 'skill' && entry.kind !== 'pet') return;
        const result = entry.kind === 'skill'
            ? upgradeSkill(entry.key)
            : entry.kind === 'pet'
                ? upgradePet(entry.key)
                : upgradeAccountStat(entry.key as AccountStatKey);
        if (!result.ok) {
            if (result.reason === 'poor') {
                this.host.toast(entry.kind === 'skill'
                    ? `同名道具不足 · 还需 ${result.shortage} 个`
                    : entry.kind === 'pet'
                        ? `同名宠物不足 · 还需 ${result.shortage} 只`
                        : `军资不足 · 还需 ${GD.formatNum(result.shortage)}`);
            } else if (result.reason === 'max') this.host.toast('已满级');
            else this.host.toast(entry.kind === 'pet' && getPetLevel(entry.key) <= 0
                ? '尚未解锁，请先通过宠物副本或抽奖获得' : '当前无法升级');
            return;
        }
        audioMgr.play('upgrade', 0.7, 120);
        onSuccess();
    }

    showCollectionDetail(entry: CollectionEntry, onUpgraded?: () => void): void {
        const W = this.host.W, H = this.host.H;
        const parent = this.host.overlay;
        if (!parent || !parent.isValid) return;
        const layer = mkRect(parent, '#000000', 0, 0, W, H, 175);
        layer.addComponent(BlockInputEvents);
        const panelW = 584, panelH = 620;
        const panel = mkCard(layer, 0, 0, panelW, panelH, {
            fill: '#17140F', topFill: '#30271C', bottomFill: '#0B0B09',
            stroke: entry.color, strokeWidth: 1.8, radius: 12,
            glow: entry.color, glowAlpha: 30, shadow: false,
        });
        panel.addComponent(BlockInputEvents);
        const close = mkLabel(panel, '×', 32, UI.muted,
            panelW / 2 - 34, panelH / 2 - 34, 44, 44, { bold: true, wrap: false });
        tap(close.node, () => { if (layer.isValid) layer.destroy(); });

        if (entry.image) {
            if (entry.kind === 'pet') mkSprite(panel, entry.image, 0, 204, 132, 132);
            else mkSkillIcon(panel, entry.image, entry.artKey, 0, 204, SKILL_ICON_SIZE.detail);
        } else {
            mkRect(panel, '#080D0A', 0, 194, 126, 104, 255, 8, entry.color, 1.3);
            mkSigil(panel, entry.icon, 0, 194, 62, entry.color, 245);
        }
        mkLabel(panel, entry.name, 34, '#FFF1D6', 0, 123, panelW - 110, 46,
            { bold: true, wrap: false });
        if (entry.category && entry.kind !== 'pet') {
            mkChip(panel, entry.category, 0, 82, 104,
                { color: entry.color, fill: '#211713', h: 29, fontSize: 15 });
        }

        const combatPet = entry.kind === 'pet' ? petCombatDef(entry.key) : undefined;
        if (entry.kind === 'pet' && combatPet) {
            const unlockedLv = getPetLevel(entry.key);
            const lv = Math.max(1, unlockedLv);
            const stats = petCombatStats(entry.key, lv)!;
            const pct = (n: number) => `${Math.round(n * 100)}%`;
            const profile = petSkillProfile(entry.key);
            const petDesc = PET_DEFS.find(pet => pet.key === entry.key)?.desc || '';

            mkChip(panel, entry.rarity || 'R', -58, 84, 96, {
                color: PET_RARITY_COLORS[entry.rarity || 'R'], fill: '#211713', h: 28, fontSize: 14,
            });
            mkChip(panel, entry.category, 52, 84, 96,
                { color: entry.color, fill: '#211713', h: 28, fontSize: 14 });
            const descLabel = mkLabel(panel, petDesc, 14, UI.muted, 0, 59, panelW - 86, 20,
                { wrap: false });
            descLabel.overflow = Label.Overflow.SHRINK;

            // 被动区：当前数值与下级预览分开，未解锁只展示 1 星预期效果。
            mkCard(panel, 0, 6, 500, 82, {
                fill: '#100E0B', topFill: '#1D1913', bottomFill: '#0B0B09',
                stroke: '#4A4032', strokeWidth: 1, radius: 8, shadow: false,
            });
            mkLabel(panel, `被动 · ${combatPet.passiveName}`, 16, UI.gold,
                0, 34, 452, 20, { bold: true, align: 'left', wrap: false });
            const passiveCurrent = mkLabel(panel, `${unlockedLv > 0 ? `${lv}星效果` : '解锁后（1星）'}：${petPassiveText(entry.key, lv)}`,
                15, '#A9DFAE', 0, 10, 452, 21, { align: 'left', wrap: false });
            passiveCurrent.overflow = Label.Overflow.SHRINK;
            const nextText = unlockedLv <= 0
                ? '获取后解锁该被动，并可随升星提高'
                : entry.cost === null
                    ? '已达到最高星级'
                    : `下一级：${petPassiveText(entry.key, lv + 1)}`;
            const nextLabel = mkLabel(panel, nextText, 13, UI.muted,
                0, -16, 452, 20, { align: 'left', wrap: false });
            nextLabel.overflow = Label.Overflow.SHRINK;

            // 技能区：技能名、冷却、伤害与附加效果各自独立。
            mkCard(panel, 0, -91, 500, 78, {
                fill: '#0E100D', topFill: '#191E17', bottomFill: '#090B08',
                stroke: '#3F4A3B', strokeWidth: 1, radius: 8, shadow: false,
            });
            mkLabel(panel, `专属技能 · ${profile.name}${unlockedLv > 0 ? '' : '（预览）'}`, 16, UI.gold,
                -61, -64, 330, 23, { bold: true, align: 'left', wrap: false });
            mkLabel(panel, `冷却 ${stats.skillCd.toFixed(1)} 秒`, 13, UI.muted,
                177, -64, 98, 22, { align: 'right', wrap: false });
            const skillLabel = mkLabel(panel, petCombatSkillText(entry.key, lv), 14, '#D7CDBC',
                0, -97, 452, 32, { align: 'left', lineHeight: 18 });
            skillLabel.overflow = Label.Overflow.SHRINK;

            // 属性区只保留战斗内真正生效的关键字段。
            mkLabel(panel,
                `生命 ${pct(stats.hpPct)} 主人生命    普攻 ${pct(stats.attackPct)}    间隔 ${stats.interval.toFixed(2)}秒`,
                14, '#E4D8C3', 0, -146, 500, 23, { wrap: false });
            mkLabel(panel,
                `暴击 ${pct(stats.critRate)} / ${stats.critDamage.toFixed(1)}倍    减伤 ${pct(stats.reduction)}`,
                14, UI.muted, 0, -171, 500, 23, { wrap: false });

            const equippedIndex = save.petSlots.indexOf(entry.key);
            const statusText = unlockedLv <= 0
                ? '未解锁 · 通过宠物副本或抽奖获取'
                : equippedIndex >= 0
                    ? `已上阵 · 位置 ${equippedIndex + 1}`
                    : '未上阵 · 关闭详情后可在卡牌上点击“上阵”';
            mkLabel(panel, statusText, 13,
                equippedIndex >= 0 ? '#9FE2B0' : UI.dim, 0, -204, 500, 22, { wrap: false });
            if (unlockedLv > 0) {
                mkLabel(panel, '死亡期间主人被动失效；20秒后自动复活并恢复', 12, UI.dim,
                    0, -225, 500, 18, { wrap: false });
            }
        } else {
            mkLabel(panel, entry.kind === 'pet' ? '背景描述' : '当前效果',
                18, UI.gold, 0, 39, panelW - 80, 26, { bold: true, wrap: false });
            mkLabel(panel, entry.effect, 21, '#E4D8C3', 0, -5, panelW - 86, 76,
                { lineHeight: 29 });
            if (entry.next) {
                mkLabel(panel, entry.next, 18, entry.kind === 'stat' ? '#A9DFAE' : UI.muted,
                    0, -69, panelW - 86, 48, { lineHeight: 25 });
            }
            if (entry.note) {
                mkLabel(panel, entry.note, 16, UI.dim, 0, -137, panelW - 86, 60,
                    { lineHeight: 23 });
            }
        }

        if (entry.kind === 'stat' || entry.kind === 'skill' || entry.kind === 'pet') {
            const maxed = entry.cost === null;
            const action = entry.kind === 'skill' ? '研习' : entry.kind === 'pet' ? '升星' : '升级';
            const material = entry.kind === 'skill' ? '同名道具' : entry.kind === 'pet' ? '同名宠物' : '军资';
            const amount = entry.kind === 'stat' ? GD.formatNum(entry.cost!) : `${entry.cost!} ${entry.kind === 'skill' ? '个' : '只'}`;
            const petUpgradeText = entry.kind === 'pet' && !maxed
                ? `升星 · 同名 ${getPetCopies(entry.key)}/${entry.cost}`
                : '';
            mkButton(panel, maxed
                ? (entry.kind === 'pet' && getPetLevel(entry.key) <= 0
                    ? '未解锁' : entry.kind === 'pet' ? '已满星' : '已满级')
                : entry.kind === 'pet' ? petUpgradeText
                    : `${action} · ${material} ${amount}`,
                0, entry.kind === 'pet' ? -270 : -213, () => this.upgradeCollectionEntry(entry, () => {
                    if (layer.isValid) layer.destroy();
                    onUpgraded?.();
                }), {
                width: 440, height: entry.kind === 'pet' ? 64 : 72,
                fontSize: entry.kind === 'pet' ? 21 : 23,
                variant: maxed ? 'disabled' : 'primary',
                palette: !maxed
                    ? { fill: entry.kind === 'skill' || entry.kind === 'pet' ? '#2F6652' : UI.red,
                        stroke: entry.kind === 'skill' ? '#9FD8B4'
                            : entry.kind === 'pet' ? '#D8B76A' : UI.gold, text: '#FFFFFF' }
                    : undefined,
            });
        }
    }

    // ===== 账号等级：逐級称号与升级军资；当前级可升级，其他级仅预览 =====
    showAccountLevel(scrollToCurrent = true): void {
        const W = this.host.W, H = this.host.H, top = H / 2 - wxTopInset();
        const ov = this.host.openScreen('AccountLevel', () => this.host.showMenu(), { theme: UI_THEMES.default });
        mkPageHeader(ov, '等级', top, () => this.host.showMenu(), '',
            { ornaments: false, divider: false, theme: UI_THEMES.default });
        const refresh = (): void => this.showAccountLevel(scrollToCurrent);
        const current = save.accountLevel;
        const cost = accountLevelCost(current);
        mkLabel(ov, `当前 ${accountCoinsPerSecond(current)} 军资/秒 · 随称号阶梯增长 · 余额 ${GD.formatNum(save.totalGold)}`,
            19, UI.gold, 0, top - 120, W - 54, 30, { bold: true, wrap: false });
        mkLabel(ov, '三选一刷新与局内特训均消耗军资，局内加成仅本局生效', 14, UI.dim,
            0, top - 147, W - 54, 22, { wrap: false });

        const listTop = top - 178;
        const listBottom = -H / 2 + 184;
        const listH = Math.max(240, listTop - listBottom);
        const rowH = 76, gap = 10;
        const contentH = ACCOUNT_LEVEL_MAX * (rowH + gap);
        const list = this.host.scrollList(ov, 0, (listTop + listBottom) / 2, W - 82, listH, contentH);
        const cy = (distanceFromTop: number) => contentH / 2 - distanceFromTop - rowH / 2;
        for (let lv = 1; lv <= ACCOUNT_LEVEL_MAX; lv++) {
            const isCurrent = lv === current;
            const reached = lv < current;
            const y = cy((lv - 1) * (rowH + gap));
            const row = mkCard(list.content, 0, y, W - 108, rowH, {
                fill: isCurrent ? '#6B4B1D' : reached ? '#24231F' : '#30302D',
                topFill: isCurrent ? '#A47B32' : reached ? '#3D3A31' : '#484844',
                bottomFill: isCurrent ? '#33230E' : '#151513',
                stroke: isCurrent ? '#E6C36D' : '#5B5A52',
                strokeWidth: isCurrent ? 2 : 1.2, radius: 5, shadow: false,
            });
            mkLabel(row, `Lv.${lv}`, TYPE.h3, isCurrent ? '#FFF0BC' : reached ? '#B8AE9C' : '#8E8D86',
                -178, 0, 130, 38, { bold: true, wrap: false });
            mkLabel(row, accountTitle(lv), 21, isCurrent ? '#FFF0BC' : reached ? '#C8BDA9' : '#9B9A92',
                36, 13, 238, 32, { bold: isCurrent, wrap: false });
            mkLabel(row, `军资产出 ${accountCoinsPerSecond(lv)}/秒 · 局内强化仅本局生效`, 13,
                isCurrent ? '#F5D98D' : '#858278', 36, -17, 238, 24, { wrap: false });
            const nextCost = accountLevelCost(lv);
            mkLabel(row, nextCost === null ? '已满级' : `下级 ${GD.formatNum(nextCost)}`,
                15, nextCost === null ? UI.dim : '#FFFFFF', 218, 0, 116, 30,
                { align: 'right', wrap: false });
            if (isCurrent && cost !== null) {
                this.host.tapInView(list.view, row, () => {
                    const result = upgradeAccountLevel();
                    if (!result.ok) {
                        if (result.reason === 'poor') this.host.toast(`军资不足 · 还需 ${GD.formatNum(result.shortage)}`);
                        else if (result.reason === 'max') this.host.toast('等级已满');
                        return;
                    }
                    audioMgr.play('upgrade', 0.7, 120);
                    refresh();
                });
            }
        }
        if (scrollToCurrent) {
            const maxScroll = Math.max(0, contentH - listH);
            const target = Math.max(0, Math.min(maxScroll,
                (current - 2) * (rowH + gap) - listH * 0.25));
            list.content.setPosition(0, (listH - contentH) / 2 + target, 0);
        }

        const btnY = -H / 2 + 116;
        mkButton(ov, cost === null ? '等级已满' : `升级 · ${GD.formatNum(cost)} 军资`, 0, btnY, () => {
            const result = upgradeAccountLevel();
            if (!result.ok) {
                if (result.reason === 'poor') this.host.toast(`军资不足 · 还需 ${GD.formatNum(result.shortage)}`);
                else if (result.reason === 'max') this.host.toast('等级已满');
                return;
            }
            audioMgr.play('upgrade', 0.7, 120);
            refresh();
        }, {
            width: 420, height: 66, fontSize: 23, variant: 'primary', enabled: cost !== null,
            palette: cost === null ? undefined : { fill: UI.red, stroke: UI.gold, text: '#FFFFFF' },
        });
        animateScreenIn(ov);
    }

    // ===== 月签到：按自然月展示全部日期，每 7 天奖励循环，只发放财宝 =====
    showDailySign(): void {
        const W = this.host.W, H = this.host.H, top = H / 2 - wxTopInset();
        const status = getDailySignStatus();
        const ov = this.host.openScreen('DailySign', () => this.host.showMenu(), { theme: UI_THEMES.default });
        mkPageHeader(ov, '签到', top, () => this.host.showMenu(), '',
            { ornaments: false, divider: false, theme: UI_THEMES.default });
        mkLabel(ov, `${status.year} 年 ${status.month} 月 · 已签 ${status.claimedDays.length}/${status.daysInMonth} 天`,
            27, UI.gold, 0, top - 112, W - 64, 36, { bold: true, wrap: false });
        mkLabel(ov, `距明日刷新 ${formatSignCountdown(status.nextInMs)}`,
            17, UI.muted, 0, top - 146, W - 64, 24, { wrap: false });

        const panelW = Math.min(664, W - 36);
        const panelTop = top - 170;
        const panelBottom = -H / 2 + 184;
        const panelH = Math.max(360, panelTop - panelBottom);
        mkCard(ov, 0, (panelTop + panelBottom) / 2, panelW, panelH, {
            fill: '#120F0C', topFill: '#241B12', bottomFill: '#090807',
            stroke: '#66523A', strokeWidth: 1.6, radius: 12, shadow: true,
        });

        // 4 列大格；行数随当月天数变化，高度在安全区内自适应。
        const columns = 4;
        const rows = Math.ceil(status.daysInMonth / columns);
        const gridTop = panelTop - 24;
        const gridBottom = panelBottom + 18;
        const gridH = Math.max(240, gridTop - gridBottom);
        const gap = 12;
        const gridInset = 22;
        const cellW = Math.floor((panelW - gridInset * 2 - gap * (columns - 1)) / columns);
        const cellH = Math.min(124, Math.floor((gridH - gap * (rows - 1)) / rows));
        const contentH = rows * cellH + (rows - 1) * gap;
        const contentTop = gridTop - Math.max(0, (gridH - contentH) / 2);
        const claimedSet = new Set(status.claimedDays);

        for (let day = 1; day <= status.daysInMonth; day++) {
            const index = day - 1;
            const col = index % columns;
            const row = Math.floor(index / columns);
            const claimed = claimedSet.has(day);
            const isToday = day === status.todayDay;
            const canClaim = isToday && !claimed;
            const missed = day < status.todayDay && !claimed;
            const reward = getSignReward(day);
            const important = reward.kind !== 'treasure';
            const rewardColor = claimed || missed
                ? '#655E55'
                : reward.kind === 'pet' ? '#E8B06A'
                    : reward.kind === 'skill' ? '#B99BE8' : '#79BFE4';
            const x = (col - (columns - 1) / 2) * (cellW + gap);
            const y = contentTop - cellH / 2 - row * (cellH + gap);
            const stroke = canClaim ? UI.gold : important && !missed && !claimed ? rewardColor
                : claimed ? '#5B5142' : missed ? '#39342E' : '#65523A';
            const cell = mkCard(ov, x, y, cellW, cellH, {
                fill: canClaim ? '#2B1B0F' : claimed ? '#11100D'
                    : missed ? '#0D0C0A' : important ? '#21180F' : '#18140F',
                topFill: canClaim ? '#3A2815' : claimed ? '#191713'
                    : important ? '#382817' : '#282116',
                bottomFill: '#090807',
                stroke, strokeWidth: canClaim ? 2.4 : important ? 1.8 : 1.25,
                glow: canClaim ? UI.gold : important && !claimed && !missed ? rewardColor : undefined,
                glowAlpha: canClaim ? 48 : 22,
                radius: 9, shadow: false,
            });
            const primaryColor = claimed || missed ? UI.dim : canClaim ? UI.gold : UI.text;
            const compact = cellH < 94;
            const dayY = cellH / 2 - 18;
            mkLabel(cell, `${day}日`, compact ? 18 : canClaim ? 22 : 20, primaryColor,
                0, dayY, cellW - 12, compact ? 24 : 28, { bold: canClaim || isToday || important, wrap: false });
            if (claimed) {
                mkSigil(cell, 'check', cellW / 2 - 20, dayY, compact ? 17 : 20, UI.success, 210);
            } else if (important) {
                mkLabel(cell, '重点', 11, rewardColor, cellW / 2 - 25, dayY, 34, 18,
                    { bold: true, wrap: false });
            }
            const iconSize = compact ? 25 : important ? 36 : 28;
            const iconX = important ? -42 : -27;
            const iconAlpha = claimed || missed ? 140 : 245;
            if (reward.kind === 'pet') {
                const petFrame = this.host.sf('pet/xinghuo');
                if (petFrame) {
                    const icon = mkSprite(cell, petFrame, iconX, 0, iconSize, iconSize);
                    if (claimed || missed) icon.color = new Color(150, 145, 135, iconAlpha);
                } else mkSigil(cell, 'paw', iconX, 0, iconSize, rewardColor, iconAlpha);
            } else if (reward.kind === 'skill') {
                const skillFrame = this.host.sf('skill/attack');
                if (skillFrame) mkSkillIcon(cell, skillFrame, 'attack', iconX, 0,
                    iconSize as SkillIconSize);
                else mkSigil(cell, 'book', iconX, 0, iconSize, rewardColor, iconAlpha);
            } else {
                mkSigil(cell, 'gem', iconX, 0, iconSize, rewardColor, iconAlpha);
            }
            const rewardText = reward.kind === 'treasure'
                ? `${reward.amount}`
                : `${reward.kind === 'pet' ? '宠物' : '技能'} ×${reward.amount}`;
            mkLabel(cell, rewardText, compact ? (important ? 13 : 18) : important ? 16 : 20,
                rewardColor, important ? 20 : 20, 0,
                reward.kind === 'treasure' ? 66 : cellW - 82, 28,
                { align: important ? 'left' : 'center', bold: true, wrap: false });
            const statusText = claimed ? '已领取' : canClaim ? '今日可领' : missed ? '已错过'
                : important ? '重点奖励' : '待签到';
            const statusColor = claimed ? UI.success : canClaim ? UI.gold
                : important && !missed ? rewardColor : UI.dim;
            mkLabel(cell, statusText, compact ? 13 : 15, statusColor,
                0, -cellH / 2 + 17, cellW - 12, compact ? 19 : 22,
                { bold: canClaim || claimed || (important && !missed), wrap: false });
        }

        // 同一天只能领一次；按钮与月历使用同一份奖励配置。
        const btnText = status.claimedToday
            ? '今日已签到'
            : `领取今日${signRewardButtonText(status.reward)}`;
        mkButton(ov, btnText, 0, -H / 2 + 130, () => this.claimDailyAndRefresh(), {
            width: Math.min(520, W - 96), height: 68, fontSize: 26,
            variant: status.claimedToday ? 'disabled' : 'primary',
            enabled: !status.claimedToday,
        });
        mkLabel(ov, '每日可领一次 · 7/21日宠物材料 · 14/28日技能道具',
            15, UI.dim, 0, -H / 2 + 78, W - 54, 24, { wrap: false });
        animateScreenIn(ov);
    }


    claimDailyAndRefresh(): void {
        const result = claimDailySign();
        if (!result.ok) {
            this.host.toast('今日已领取');
            return;
        }
        audioMgr.play('upgrade', 0.7, 120);
        if (result.reward.kind === 'treasure') {
            this.host.toast(`财宝 +${result.reward.amount}`);
        } else if (result.fragments && result.fragments > 0) {
            this.host.toast(`${result.itemName} · 战魂 +${result.fragments}`);
        } else if (result.reward.kind === 'pet') {
            this.host.toast(`${result.itemName} 同名宠物 ×${result.reward.amount}`);
        } else {
            this.host.toast(`${result.itemName} 同名技能 ×${result.reward.amount}`);
        }
        this.showDailySign();
    }

    // ===== 挂机收益：按最高通关关卡折算，12 小时封顶，领取后自动续挂 =====
    showIdleRewards(): void {
        const W = this.host.W, H = this.host.H, top = H / 2 - wxTopInset();
        const status = getIdleStatus();
        const ov = this.host.openScreen('IdleRewards', () => this.host.showMenu(), { theme: UI_THEMES.default });
        mkPageHeader(ov, '挂机奖励', top, () => this.host.showMenu(), '',
            { ornaments: false, divider: false, theme: UI_THEMES.default });
        const stageText = status.rates.stageId > 0 ? `收益关卡：第 ${status.rates.stageId} 关` : '尚未通关 · 暂无挂机收益';
        mkLabel(ov, stageText, 21, UI.gold, 0, top - 124, W - 64, 32,
            { bold: true, wrap: false });
        mkLabel(ov, status.rates.stageId > 0
            ? `每分钟：军资 ${GD.formatNum(status.rates.goldPerMin)} · 财宝 ${status.rates.treasurePerMin.toFixed(2)} · 战魂 ${status.rates.soulPerMin.toFixed(2)}`
            : '通关第 1 关后开始产生军资、财宝与战魂', 16, UI.muted,
            0, top - 158, W - 54, 28, { wrap: false });

        const panelW = 540, panelH = 480, panelY = 20;
        mkCard(ov, 0, panelY, panelW, panelH, {
            fill: '#17140F', topFill: '#302719', bottomFill: '#0B0B09',
            stroke: status.full ? '#E0B34F' : '#8A7044', strokeWidth: 2, radius: 12, shadow: true,
        });
        const hours = Math.floor(status.reward.ms / 3600000);
        const minutes = Math.floor((status.reward.ms % 3600000) / 60000);
        mkLabel(ov, status.full ? '累计已满 12 小时 · 领取后继续挂机' : `已累计 ${hours} 小时 ${minutes} 分`,
            20, status.full ? '#F0CF72' : UI.muted, 0, panelY + 184, panelW - 60, 32,
            { bold: true, wrap: false });
        mkRect(ov, '#0A0908', 0, panelY + 137, panelW - 92, 16, 255, 7, '#514535', 1);
        const ratio = Math.max(0, Math.min(1, status.reward.ms / IDLE_CAP_MS));
        if (ratio > 0) {
            const fillW = (panelW - 100) * ratio;
            mkRect(ov, '#C79A3E', -(panelW - 100) / 2 + fillW / 2,
                panelY + 137, fillW, 10, 255, 5);
        }

        const rewardRows = [
            { name: '军资', value: status.reward.gold, icon: 'coin' as const,
                art: 'gold', color: '#E8C46D', y: panelY + 70, w: 46, h: 23 },
            { name: '财宝', value: status.reward.treasure, icon: 'gem' as const,
                art: 'treasure', color: '#79BFE4', y: panelY - 4, w: 32, h: 44 },
            { name: '战魂', value: status.reward.soul, icon: 'soul' as const,
                art: 'soul', color: '#E0C58D', y: panelY - 78, w: 34, h: 44 },
        ];
        for (const row of rewardRows) {
            mkCard(ov, 0, row.y, panelW - 92, 64, {
                fill: '#0D0C0A', stroke: '#4A3D2B', radius: 8, shadow: false,
            });
            const frame = this.host.sf(`mainicon/${row.art}`);
            const icon = row.art === 'soul'
                ? this.host.mkSoulIcon(ov, -190, row.y, row.h)
                : frame ? mkSprite(ov, frame, -190, row.y, row.w, row.h) : null;
            if (icon && row.art === 'gold') icon.node.angle = 65;
            else if (!icon) mkSigil(ov, row.icon, -190, row.y, 34, row.color, 245);
            mkLabel(ov, row.name, 20, UI.text, -122, row.y, 86, 30,
                { bold: true, wrap: false });
            const valueLabel = mkLabel(ov, GD.formatNum(row.value), 30, row.color,
                76, row.y, 224, 42, { bold: true, wrap: false });
            valueLabel.overflow = Label.Overflow.SHRINK;
        }
        mkLabel(ov, `按通关收益与宝箱期望的 ${Math.round(IDLE_EFFICIENCY * 100)}% 折算 · 零头保留`,
            14, UI.dim, 0, panelY - 126, panelW - 56, 24, { wrap: false });
        mkButton(ov, '领取并继续挂机', 0, panelY - 180, () => {
            const result = claimIdleReward();
            if (result.gold <= 0 && result.treasure <= 0 && result.soul <= 0 && result.stageId <= 0) {
                this.host.toast('尚未通关，暂无可领取收益');
            } else if (result.gold > 0 || result.treasure > 0 || result.soul > 0) {
                this.host.toast(`挂机收益：军资 +${GD.formatNum(result.gold)} · 财宝 +${result.treasure} · 战魂 +${result.soul}`);
                audioMgr.play('upgrade', 0.7, 120);
            } else {
                this.host.toast('收益不足 1，零头已保留并继续累计');
            }
            this.showIdleRewards();
        }, { width: 360, height: 64, fontSize: 23, variant: 'primary' });
        mkLabel(ov, '最多累计 12 小时 · 领取后自动开始下一轮',
            17, UI.muted, 0, panelY - 270, W - 70, 28, { wrap: false });
        animateScreenIn(ov);
    }

    // ===== 日常副本：宠物 / 技能 / BOSS 三线，各自掉落对应养成资源 =====
}
