import {
    _decorator, AssetManager, BlockInputEvents, Color, Component, EffectAsset, EventTouch, Graphics, ImageAsset, Label, Mask,
    Material, Node, ResolutionPolicy, Sprite, SpriteFrame, Texture2D, UITransform, Vec3,
    assetManager, director, game, resources, view,
} from 'cc';
import * as GD from './GameData';
import {
    ACHV_DEFS, ACHV_GROUPS, ACHV_SHOP, AchvGroup,
    buyAchvItem, reconcileAchvPoints, shopItemOwned,
} from './Achievements';
import {
    save, loadSave, persist, writeManualSave,
    readSaveHistory, restoreSaveHistory,
    readManualSave,
    consumeNicknameResetNotice,
    beginStageAttempt, settleStageAttempt, isStageUnlocked, getStageProgress,
    recoverStamina, spendStaminaForRun, staminaRecoverRemainSec,
    STAMINA_MAX, STAMINA_COST_PER_RUN, TREASURE_FIRST_CLEAR, TREASURE_REPEAT_CLEAR,
    StageSettlement, getAccountStatLevel, getAccountStatUpgradeCost,
    upgradeAccountLevel, upgradeAccountStat, clearLocalGameData,
    getPetLevel, getPetUpgradeCost, upgradePet, drawPetSkillGacha,
    GACHA_SINGLE_COST, GACHA_TEN_COST, GACHA_FRAGMENTS_PER_DRAW, GachaDrawResult,
    GACHA_FREE_MAX, getGachaFreeStatus,
    getMatrixStatLevel, getMatrixUpgradeCost, upgradeMatrixStat,
    unlockSkinWithFragments, selectOwnedSkin,
    getIdleStatus, claimIdleReward, getDailySignStatus, claimDailySign,
    SIGN_ROUND_DAYS, SIGN_TREASURE,
    getShopStatus, buyShopItem, refreshShopStock, shopRefreshRemainMs, ShopItemStatus,
} from './SaveData';
import { shopDiscountText, ShopCategory } from './Shop';
import { PET_DEFS, PET_MAX_LV } from './Pets';
import { IDLE_CAP_MS, IDLE_EFFICIENCY } from './IdleGrowth';
import {
    ACCOUNT_LEVEL_MAX, ACCOUNT_STAT_DEFS, AccountStatKey,
    accountLevelCost, accountStatValue, accountTitle, accountCoinsPerSecond,
} from './AccountGrowth';
import { MATRIX_DEFS, MatrixKind, MatrixStatKey, matrixStatValue } from './MatrixGrowth';
import { Battle, BattleResult } from './Battle';
import { audioMgr } from './AudioMgr';
import { fetchLeaderboard, submitRun, LBData, deleteMyLeaderboard, setCloudEnabled, syncLeaderboardIdentity, setLeaderboardNoticeHandler, currentStageScore, currentStageProgress, currentPowerScore, getLeaderboardPlayerId } from './LeaderboardService';
import {
    UI, UI_THEMES, UITheme, animateScreenIn, coverSprite, drawBackdrop, hex, innerPortrait, mkBar, mkButton, mkCard, mkChip,
    mkDivider, mkEmptyState, mkLabel, mkNode, mkPageHeader, mkRect, mkResourceBadge, mkSigil,
    mkSprite, mkTab, panelPath, setOpacity, tap, wxTopInset, SigilKind,
} from './UIKit';

const { ccclass } = _decorator;

const K = 1.85;
const SKIN_FILE: Record<string, string> = {
    default: 'skin_oathburn',
    gapblade: 'skin_gapblade',
    stormtongue: 'skin_stormtongue',
    bloodbind: 'skin_bloodbind',
    ashcrown: 'skin_ashcrown',
};
const FX_SUFFIX: Record<string, string> = {
    default: '',
    gapblade: '_ice',
    stormtongue: '_thunder',
    bloodbind: '_blood',
    ashcrown: '_holy',
};

// 宠物/技能图鉴共用四列窄卡：卡片本身放关键状态，完整说明放详情浮层。
const COLLECTION_CARD_W = 158;
const COLLECTION_CARD_H = 180;
const COLLECTION_ROW_H = 232;
const COLLECTION_TOP_PAD = 30;
const STAT_ICONS: Record<AccountStatKey, SigilKind> = {
    attack: 'attackBlade', hp: 'heartPlus', haste: 'hasteBlade',
    lifesteal: 'leechBlade', critRate: 'critCross', critDamage: 'critBurst',
};
// 局内卡只剩圣剑·冷却 / 战意·延长：其余卡的图标与图鉴引用已清理
const BATTLE_CARD_ICONS: Record<string, SigilKind> = {
    holySwordCd: 'sword', rageExtend: 'crown',
};
// 属性特训图标；局内卡不再占用技能贴图
const SKILL_ART_KEYS = [
    'attack', 'hp', 'haste', 'lifesteal', 'critRate', 'critDamage',
] as const;
const SCHOOL_COLORS: Partial<Record<GD.School, string>> = {
    skill: '#B99AE8',
};

interface CollectionEntry {
    key: string;
    name: string;
    category: string;
    color: string;
    icon: SigilKind;
    image: SpriteFrame | null;
    levelText: string;
    valueText: string;
    cost: number | null;
    progress: number | null;
    effect: string;
    next: string;
    note: string;
    kind: 'pet' | 'stat' | 'battle';
}

// 昵称由预设词池随机生成（前缀+主体 / 主体+后缀），不再接受自由文本输入。
// 生成结果仍会走本地敏感词/同音过滤与云端 msgSecCheck 兜底。

// 成就定义统一由 Achievements.ts 提供（旧 index.html 常量已下线）

// 成就分组强调色：只用于描边/强调条，不改变原暗色 + 金琥珀主色
const ACHV_GROUP_COLOR: Record<string, string> = {
    battle: '#E06A5A', school: '#E3B45C', boss: '#FF8A3D', growth: '#6FD9B8', hidden: '#B489E8',
};
// 兑换条目类型色
const ACHV_KIND_COLOR: Record<string, string> = {
    title: '#FFC857', skin: '#8FB4D9', frame: '#B489E8', extraCard: '#6FD9B8',
};
// 选关与列表卡片共用固定纯色，不用顶部渐变
const SOLID_CARD_FILLS = [
    '#17130F', '#15170F', '#0F1713', '#0D1618', '#10141B',
    '#14121B', '#18111A', '#1B1114', '#17130F', '#1B120F',
];

@ccclass('GameRoot')
export class GameRoot extends Component {
    private W = 720;
    private H = 1280;
    private sfs: Record<string, SpriteFrame> = {};
    private root: Node | null = null;
    private menuRoot: Node | null = null;
    private resultRoot: Node | null = null;
    private battle: Battle | null = null;
    private overlay: Node | null = null;
    // 当前覆盖层点击“返回”时的去向；为空则回到主界面（没有主界面时自动重建）
    private overlayBack: (() => void) | null = null;
    private artBundle: AssetManager.Bundle | null = null;
    private heroEffect: EffectAsset | null = null;
    private fxEffect: EffectAsset | null = null;
    private toastNode: Node | null = null;
    private wxProfileLoading = false;
    private wxAvatarFrame: SpriteFrame | null = null;
    private wxAvatarUrl = '';
    // 读档修复/云端校验后的提示，等主界面建好再弹
    private pendingNotice = '';
    private lbPeriod = 'all';
    private lbKind: 'stage' | 'power' = 'stage';
    // 独立成就面板的内部页签：列表 / 兑换
    private achvTab: 'list' | 'shop' = 'list';
    // 关卡选关页当前章节与开局连点锁
    private stageChapter = 1;
    private stageStarting = false;
    // 主界面手动切换后的关卡；null 表示按当前进度推荐下一关。
    private menuStageId: number | null = null;
    private shopCountdownTick: (() => void) | null = null;
    private gachaCountdownTick: (() => void) | null = null;
    private menuIdleTick: (() => void) | null = null;
    private shopCategory: ShopCategory = 'supply';
    private lbOnline = false;
    private lbCache: Record<string, LBData> = {};
    private lbLoading = false;
    private lbReqId = 0;

    onLoad(): void {
        view.setDesignResolutionSize(720, 1280, ResolutionPolicy.SHOW_ALL);
        const vs = view.getVisibleSize();
        this.W = vs.width;
        this.H = vs.height;
        const ut = this.node.getComponent(UITransform);
        if (ut) ut.setContentSize(this.W, this.H);

        loadSave();
        console.log('[res] build 20261206-autocast');
        const nickNotice = consumeNicknameResetNotice();
        if (nickNotice) this.pendingNotice = nickNotice;
        // 上传被内容安全拦截时，在结算页或主界面给出可见提示
        setLeaderboardNoticeHandler(msg => this.notifyUser(msg));
        // 旧档若已有达成状态但成就点缺失（部分写档/迁移），按“应得 - 已花费”补齐
        if (reconcileAchvPoints()) persist();

        // 音频：常驻单例 + 资源包异步加载，H5 首次交互后才真正播放
        audioMgr.init();
        audioMgr.loadAll().then(() => audioMgr.applyFromSave());

        this.root = mkNode(this.node, 'Root', 0, 0, this.W, this.H);
        const loadingBg = mkRect(this.root, '#060608', 0, 0, this.W, this.H, 255);
        const loading = mkLabel(this.root, '加载中…', 28, '#FFC857', 0, 0, 400, 60);

        this.loadAssets().then(() => {
            if (loadingBg.isValid) loadingBg.destroy();
            if (loading.node.isValid) loading.node.destroy();
            this.showStartupNotice();
        });
    }

    update(dt: number): void {
        if (this.battle) this.battle.update(dt);
    }

    // ===== 资源 =====
    private artPaths(): Record<string, string> {
        const map: Record<string, string> = {
            'bg/result': 'tex/bg/result_bg',
            'bg/battle': 'tex/bg/main_battle_bg',
            'bg/battle_cold': 'tex/bg/main_battle_bg_cold',
            'bg/battle_toxic': 'tex/bg/main_battle_bg_toxic',
            'bg/battle_blood': 'tex/bg/main_battle_bg_blood',
            'bg/battle_gold': 'tex/bg/main_battle_bg_gold',
            'bg/awaken': 'tex/bg/awakening_bg',
            'atlas/goblin_grunt': 'tex/atlas/goblin_grunt_atlas',
            'atlas/dark_monsters': 'tex/dark_monsters/monsters-sprite',
            'atlas/mob_skel': 'tex/atlas/mob_skel_walk_4dir',
            'atlas/mob_gravewretch': 'tex/atlas/mob_gravewretch_walk_4dir',
            'atlas/mob_cinderling': 'tex/atlas/mob_cinderling_walk_4dir',
            'atlas/mob_bogfin': 'tex/atlas/mob_bogfin_walk_4dir',
            'atlas/mob_gargoyle': 'tex/atlas/mob_gargoyle_walk_4dir',
            'atlas/mob_embergrunt': 'tex/atlas/mob_embergrunt_walk_4dir',
            'atlas/mob_cinderwarlord': 'tex/atlas/mob_cinderwarlord_walk_4dir',
            'atlas/mob_graveknight': 'tex/atlas/mob_graveknight_walk_4dir',
            'atlas/mob_molten': 'tex/atlas/mob_molten_walk_4dir',
            'atlas/mob_duskfang': 'tex/atlas/mob_duskfang_walk_4dir',
            'atlas/mob_rimebrute': 'tex/atlas/mob_rimebrute_walk_4dir',
            'atlas/mob_abysswarden': 'tex/atlas/mob_abysswarden_walk_4dir',
            'atlas/mob_nightterror': 'tex/atlas/mob_nightterror_walk_4dir',
            'atlas/mob_rimecolossus': 'tex/atlas/mob_rimecolossus_walk_4dir',
            'atlas/mob_stitchbeast': 'tex/atlas/mob_stitchbeast_walk_4dir',
            'atlas/mob_golem': 'tex/atlas/mob_golem_walk_4dir',
            'atlas/mob_dragon': 'tex/atlas/mob_dragon_walk_4dir',
            'atlas/mob_nethermaw': 'tex/atlas/mob_nethermaw_walk_4dir',
            'atlas/mob_stonewarden': 'tex/atlas/mob_stonewarden_walk_4dir',
            'atlas/oathburn': 'tex/atlas/atlas_oathburn',
        };
        const skins = ['default', 'gapblade', 'stormtongue', 'bloodbind', 'ashcrown'];
        for (const s of skins) {
            map[`bg/main_${s}`] = `tex/bg/main_bg_${s}`;
            map[`skin/${s}`] = `tex/skin/${SKIN_FILE[s]}`;
            const suf = FX_SUFFIX[s];
            map[`fx/${s}_slash`] = `tex/fx/fx_slash${suf}`;
            map[`fx/${s}_rage`] = `tex/fx/fx_rage${suf}`;
            map[`fx/${s}_ultimate`] = `tex/fx/fx_ultimate${suf}`;
        }
        // 雷语：刀光改为紫色重染版（保留原纹理与透明通道）
        map['fx/stormtongue_slash'] = 'tex/fx/fx_slash_purple';
        for (const k of ['gapblade', 'stormtongue', 'bloodbind', 'ashcrown']) {
            map[`atlas/${k}`] = `tex/atlas/atlas_${k}`;
        }
        for (const pet of PET_DEFS) {
            map[`pet/${pet.key}`] = `tex/pets/${pet.key}`;
        }
        for (const key of SKILL_ART_KEYS) {
            map[`skill/${key}`] = `tex/skills/${key}`;
        }
        // 觉醒三选一卡框：黑铁铆钉 + 熔岩裂纹内缘（九宫格，无文字）
        for (const k of ['base', 'wave', 'leech', 'haste', 'crit', 'chill']) {
            map[`ui/awaken_card_${k}`] = `tex/ui/awaken_card_${k}`;
        }
        // 主界面废土风立体图标：单张透明 PNG，缺失时自动回退到线性纹章。
        for (const k of ['rank', 'achievement', 'mail', 'settings', 'shop', 'gacha',
            'growth', 'signin7', 'idle', 'talent', 'skills', 'battle',
            'skins', 'dungeon', 'gold', 'stamina', 'treasure', 'chest']) {
            map[`mainicon/${k}`] = `tex/ui/icons/${k}`;
        }
        // 六项特训：直接使用参考图提取的透明剪影，保留各图原始相对大小。
        for (const key of Object.keys(STAT_ICONS) as AccountStatKey[]) {
            map[`staticon/${key}`] = `tex/ui/icons/stat_${key}`;
        }
        return map;
    }

    // 预览/运行时的美术资源加载：任何一层失败或超时都必须放行，
    // 否则加载页会永久停留，主菜单永远建不出来。
    private loadAssets(): Promise<void> {
        const map = this.artPaths();
        return new Promise<void>(resolve => {
            let settled = false;
            let watchdog = 0;
            const finish = (reason?: string) => {
                if (settled) return;
                settled = true;
                if (watchdog) clearTimeout(watchdog);
                if (reason) console.warn(reason);
                resolve();
            };
            // 12s 兜底：bundle 或单个资源回调丢失时也进入简化主菜单
            watchdog = setTimeout(() => finish('[res] load assets timeout, fallback UI'), 12000);
            try {
                assetManager.loadBundle('art', (err, bundle) => {
                    if (settled) return;
                    if (err || !bundle) {
                        console.error('[res] loadBundle art failed', err);
                        finish();
                        return;
                    }
                    this.artBundle = bundle;
                    const keys = Object.keys(map);
                    if (!keys.length) { finish(); return; }
                    let done = 0;
                    const oneDone = () => {
                        done++;
                        if (done >= keys.length) finish();
                    };
                    for (const key of keys) {
                        try {
                            bundle.load(`${map[key]}/spriteFrame`, SpriteFrame, (e, sf) => {
                                if (!e && sf) this.sfs[key] = sf;
                                else console.warn('[res] missing', key, map[key], e && e.message);
                                oneDone();
                            });
                        } catch (e) {
                            console.warn('[res] load exception', key, map[key], e);
                            oneDone();
                        }
                    }
                });
            } catch (e) {
                console.error('[res] loadBundle art exception', e);
                finish();
            }
        })
            .then(() => new Promise<void>(resolve => {
                // 特效资源同样加 4s 超时，缺失不影响主菜单
                let settled = false;
                const finish = () => {
                    if (settled) return;
                    settled = true;
                    resolve();
                };
                const t = setTimeout(finish, 4000);
                const done = () => { clearTimeout(t); finish(); };
                try {
                    resources.load('effects/hero-soft', EffectAsset, (e, ef) => {
                        if (!e && ef) this.heroEffect = ef;
                        else console.warn('[res] missing hero-soft effect', e && e.message);
                        try {
                            resources.load('effects/fx-add', EffectAsset, (e2, ef2) => {
                                if (!e2 && ef2) this.fxEffect = ef2;
                                else console.warn('[res] missing fx-add effect', e2 && e2.message);
                                done();
                            });
                        } catch (e2) {
                            console.warn('[res] fx-add exception', e2);
                            done();
                        }
                    });
                } catch (e) {
                    console.warn('[res] hero-soft exception', e);
                    done();
                }
            }))
            .then(() => { console.log(`[res] textures ${Object.keys(this.sfs).length}`); })
            .catch(e => console.warn('[res] load assets failed', e));
    }

    private sf(key: string): SpriteFrame | null {
        return this.sfs[key] || null;
    }

    // 主界面立体图标；未加载时返回空，由调用方保留程序化纹章。
    private mkMainArtIcon(parent: Node, key: string, x: number, y: number,
        w: number, h = w): Sprite | null {
        const sf = this.sf(`mainicon/${key}`);
        if (!sf) return null;
        return mkSprite(parent, sf, x, y, w, h);
    }

    // ===== 主界面 =====
    private destroyAllScreens(): void {
        this.stopShopCountdown();
        this.stopGachaCountdown();
        this.stopMenuIdleTick();
        if (this.battle) { this.battle.destroy(); this.battle = null; }
        if (this.menuRoot && this.menuRoot.isValid) this.menuRoot.destroy();
        if (this.resultRoot && this.resultRoot.isValid) this.resultRoot.destroy();
        if (this.overlay && this.overlay.isValid) this.overlay.destroy();
        this.menuRoot = null;
        this.resultRoot = null;
        this.overlay = null;
        this.overlayBack = null;
    }

    private showStaminaShortage(): void {
        recoverStamina();
        const sec = staminaRecoverRemainSec();
        const mm = Math.floor(sec / 60), ss = sec % 60;
        this.showResourceDetails('stamina',
            `体力不足：每场新战斗消耗 ${STAMINA_COST_PER_RUN} 点。下一点恢复还需 ${mm}:${`${ss}`.padStart(2, '0')}。`);
    }

    private showMail(): void {
        const W = this.W, H = this.H;
        const ov = this.openScreen('Mail', () => this.showMenu(), { theme: UI_THEMES.default });
        const blank = mkNode(ov, 'CloseMailOutside', 0, 0, W, H);
        blank.addComponent(BlockInputEvents);
        tap(blank, () => this.showMenu());

        // 参考图中的竖长邮件窗：标题压在顶框上，中间只显示空列表，底部两个操作。
        const panelW = 520, panelH = 736, panelY = 20;
        const topY = panelY + panelH / 2;
        const block = mkNode(ov, 'MailPanelInput', 0, panelY + 60, panelW + 40, panelH + 160);
        block.addComponent(BlockInputEvents);
        mkCard(ov, 0, panelY, panelW, panelH, {
            fill: '#343028', topFill: '#625946', bottomFill: '#151411',
            stroke: '#B3A37F', strokeWidth: 3, radius: 5, shadow: true,
        });
        mkRect(ov, '#776B53', 0, panelY - 20, panelW - 28, panelH - 128, 255, 2, '#514838', 2);
        mkRect(ov, '#2B271F', 0, panelY - 20, panelW - 40, panelH - 140, 255, 1);

        const headerY = topY - 38;
        mkCard(ov, 0, headerY, panelW - 18, 94, {
            fill: '#3B362C', topFill: '#6D624C', bottomFill: '#201D18',
            stroke: '#9E8E6C', strokeWidth: 2, radius: 3, shadow: false,
        });
        mkRect(ov, '#C0AE86', 0, topY - 91, panelW - 30, 3, 210);
        mkRect(ov, '#171511', 0, topY - 98, panelW - 36, 3, 220);
        for (const sx of [-1, 1]) {
            for (let i = 0; i < 3; i++) {
                const slash = mkRect(ov, '#171612', sx * (150 + i * 24), headerY - 2, 9, 38, 255, 1, '#887A5D', 1);
                slash.angle = 24;
            }
            mkRect(ov, '#C0AE86', sx * (panelW / 2 - 31), headerY + 24, 9, 9, 255, 5);
            mkRect(ov, '#8F8062', sx * (panelW / 2 - 31), topY - 112, 8, 8, 255, 4);
        }

        mkLabel(ov, '邮件', 60, '#080806', 0, topY + 66, 250, 76,
            { bold: true, wrap: false });
        mkLabel(ov, '邮件', 56, '#E5DDCB', 0, topY + 70, 250, 72,
            { bold: true, wrap: false });
        mkRect(ov, '#090908', 0, topY + 18, 122, 30, 255, 1);
        mkLabel(ov, 'EMAIL', 20, '#F4F0E6', 0, topY + 18, 116, 28,
            { bold: true, wrap: false });

        mkLabel(ov, '-当前没有邮件-', 29, '#746B5B', 0, panelY + 24, panelW - 70, 46,
            { bold: true, wrap: false });

        const btnW = 214, btnH = 82, btnY = panelY - panelH / 2 + 88;
        const noMail = (): void => this.toast('暂无邮件');
        mkButton(ov, '全部已读', -120, btnY, noMail, {
            width: btnW, height: btnH, fontSize: 29, variant: 'secondary',
            palette: { fill: '#B9473C', stroke: '#201612', text: '#FFF4DF' }, strokeWidth: 3,
        });
        mkButton(ov, '一键领取', 120, btnY, noMail, {
            width: btnW, height: btnH, fontSize: 29, variant: 'secondary',
            palette: { fill: '#3F7C6B', stroke: '#151C18', text: '#FFF4DF' }, strokeWidth: 3,
        });
        mkLabel(ov, '点击空白处关闭', 23, '#E5DED1', 0, panelY - panelH / 2 - 48, W - 80, 36,
            { bold: true, wrap: false });
        animateScreenIn(ov);
    }

    private showResourceDetails(kind: 'gold' | 'stamina' | 'treasure', note = ''): void {
        if (kind === 'stamina' && recoverStamina()) persist();
        const info = {
            gold: {
                title: '军资', icon: 'coin' as const, color: '#E8C46D',
                desc: '用于六项基础特训升级，提升攻击、生命、攻速、吸血、爆率和爆伤。',
                value: save.totalGold, action: '前往升级',
            },
            stamina: {
                title: '体力', icon: 'bolt' as const, color: '#77D7A5',
                desc: `每场新战斗消耗 ${STAMINA_COST_PER_RUN} 点，续玩不重复扣除；每 6 分钟恢复 1 点，上限 ${STAMINA_MAX} 点。`,
                value: save.stamina, action: '前往征战',
            },
            treasure: {
                title: '财宝', icon: 'gem' as const, color: '#79BFE4',
                desc: `通关关卡产出：首通 +${TREASURE_FIRST_CLEAR}，重复通关 +${TREASURE_REPEAT_CLEAR}；失败不产出。可在商店购买军资、体力、补给与碎片。`,
                value: save.treasure, action: '查看商店',
            },
        }[kind];
        const W = this.W, H = this.H;
        const ov = this.openScreen('ResourceDetails', () => this.showMenu(), { theme: UI_THEMES.default });
        const blank = mkNode(ov, 'CloseResourceOutside', 0, 0, W, H);
        blank.addComponent(BlockInputEvents);
        tap(blank, () => this.showMenu());
        const panelW = 540, panelH = 430;
        const block = mkNode(ov, 'ResourcePanelInput', 0, 20, panelW, panelH + 30);
        block.addComponent(BlockInputEvents);
        const panel = mkCard(ov, 0, 20, panelW, panelH, {
            fill: '#17140F', topFill: '#302719', bottomFill: '#0B0B09',
            stroke: '#8A7044', strokeWidth: 2, radius: 14, glow: info.color, glowAlpha: 22,
        });
        mkSigil(panel, info.icon, 0, 143, 52, info.color, 245);
        mkLabel(panel, info.title, 34, info.color, 0, 91, panelW - 70, 46,
            { bold: true, wrap: false });
        mkLabel(panel, GD.formatNum(info.value), 40, '#FFF0CC', 0, 35, panelW - 70, 52,
            { bold: true, wrap: false });
        mkLabel(panel, note || info.desc, 19, note ? '#F0B0A4' : UI.muted, 0, -38, panelW - 76, 82,
            { lineHeight: 28 });
        mkButton(panel, info.action, 0, -137, {
            gold: () => { this.showMenu(); this.toast('可在下方六项属性中升级'); },
            stamina: () => this.showStageSelect(),
            treasure: () => this.showShop(),
        }[kind], { width: 330, height: 66, fontSize: 23, variant: 'primary' });
        mkLabel(ov, '点击空白处关闭', 18, UI.muted, 0, -H / 2 + 92, W - 80, 28,
            { wrap: false });
        animateScreenIn(ov);
    }

    private menuLocked(name: string): void {
        this.toast(`「${name}」尚未开放`);
    }

    // 主界面图标：程序绘制金属底与独立纹章，保持参考图的厚重剪影。
    // 精致化只叠加材质层（描边/切角/渐变/高光/内阴影/图标滤镜/按压反馈），不改坐标、尺寸与字号。
    private mkMenuIcon(parent: Node, name: string, x: number, y: number,
        sigil: 'trophy' | 'book' | 'lock' | 'check' | 'coin' | 'skull' | 'crown' | 'shield' | 'sword' | 'arrow' | 'gear',
        label: string, onClick: () => void, opt: { locked?: boolean; color?: string; badge?: boolean; size?: number } = {}): Node {
        const size = opt.size || 58;
        const n = mkNode(parent, `MenuIcon_${name}`, x, y, 116, 102);
        const color = opt.locked ? '#8B867D' : (opt.color || '#D8C493');
        const plate = mkNode(n, 'IconPlate', 0, 14, size, size);
        // 材质层①：渐变底 + 切角描边，垫在图标之下
        const base = plate.addComponent(Graphics);
        base.fillColor = hex('#0B0C0E', 232);
        panelPath(base, size, size, 9); base.fill();
        const bands = 7;
        for (let i = 0; i < bands; i++) {
            base.fillColor = hex('#FFFFFF', Math.round(20 * (1 - i / bands)));
            base.roundRect(-size / 2 + 6, size / 2 - 8 - (i + 1) * ((size - 16) / bands),
                size - 12, (size - 16) / bands, 2);
            base.fill();
        }
        // 材质层②：外描边 + 内描边，形成金属双线
        base.lineWidth = 2;
        base.strokeColor = hex(opt.locked ? '#48453F' : '#8D7547', 225);
        panelPath(base, size, size, 9); base.stroke();
        base.lineWidth = 1;
        base.strokeColor = hex(opt.locked ? '#3A3833' : '#C8A967', 130);
        panelPath(base, size - 7, size - 7, 7); base.stroke();
        // 设置入口改用齿轮纹章，尺寸与底座沿用原值
        const artKey = name === 'signin' ? 'signin7' : name === 'settings' ? '' : name;
        const art = artKey ? this.mkMainArtIcon(plate, artKey, 0, 2, Math.max(68, size * 1.2)) : null;
        if (art) {
            // 材质层③：图标滤镜（暖色轻染 + 背后柔光），锁定态维持灰阶
            art.color = opt.locked ? new Color(155, 155, 155, 255) : new Color(255, 244, 222, 255);
            const halo = mkNode(plate, 'IconHalo', 0, 2, size * 1.1, size * 1.1);
            const hg = halo.addComponent(Graphics);
            hg.fillColor = hex(color, opt.locked ? 0 : 26);
            hg.circle(0, 0, size * 0.46); hg.fill();
            halo.setSiblingIndex(0);
        } else {
            mkSigil(plate, sigil, 0, 1, size * 0.76, color, opt.locked ? 190 : 255);
        }
        // 材质层④：顶部高光 + 底部内阴影，压在图标之上做厚度（独立节点，单节点只挂一个 Graphics）
        const gloss = mkNode(plate, 'PlateGloss', 0, 0, size, size).addComponent(Graphics);
        gloss.fillColor = hex('#FFFFFF', opt.locked ? 26 : 60);
        gloss.roundRect(-size / 2 + 7, size / 2 - 10, size - 14, 4, 2); gloss.fill();
        gloss.fillColor = hex('#000000', 92);
        gloss.roundRect(-size / 2 + 7, -size / 2 + 5, size - 14, 8, 3); gloss.fill();
        gloss.fillColor = hex('#000000', 40);
        gloss.roundRect(-size / 2 + 5, -size / 2 + 4, 3, size - 12, 1); gloss.fill();
        if (opt.locked) mkSigil(plate, 'lock', size * 0.34, -size * 0.32, size * 0.38, '#E0D9CC', 245);
        mkLabel(n, label, 18, opt.locked ? '#8D887F' : UI.text, 0, -34, 116, 28,
            { bold: true, wrap: false, outline: true });
        if (opt.badge) {
            const dot = mkNode(n, 'NoticeDot', size * 0.36, 14 + size * 0.36, 24, 24);
            const dg = dot.addComponent(Graphics);
            dg.fillColor = hex('#D33A22'); dg.circle(0, 0, 11); dg.fill();
            dg.lineWidth = 2; dg.strokeColor = hex('#FFD18A'); dg.circle(0, 0, 11); dg.stroke();
            mkLabel(dot, '!', 16, '#FFFFFF', 0, 0, 20, 22, { bold: true, wrap: false });
        }
        tap(n, onClick);
        // 材质层⑤：按压反馈（只做缩放，不改布局）
        this.pressFeedback(n, 1);
        return n;
    }

    // 按压反馈：按下轻微回弹缩放，松手/取消复位；不改任何坐标与尺寸
    private pressFeedback(n: Node, base: number): void {
        const set = (v: number): void => {
            if (!n || !n.isValid) return;
            n.setScale(base * v, base * v, 1);
        };
        n.on(Node.EventType.TOUCH_START, () => set(0.95), this);
        n.on(Node.EventType.TOUCH_END, () => set(1), this);
        n.on(Node.EventType.TOUCH_CANCEL, () => set(1), this);
    }

    // 主 CTA：保留原有坐标/尺寸/字号，只叠加材质层（切角描边、渐变、高光、内阴影、按压反馈）
    private mkMainAction(parent: Node, x: number, y: number, w: number, h: number,
        text: string, sub: string, onClick: () => void): Node {
        const n = mkNode(parent, 'MainStart', x, y, w, h);
        const g = n.addComponent(Graphics);
        g.fillColor = hex('#2A1606'); panelPath(g, w + 18, h + 14, 14); g.fill();
        g.lineWidth = 4; g.strokeColor = hex('#8B6428'); panelPath(g, w + 18, h + 14, 14); g.stroke();
        g.fillColor = hex('#D88B20'); panelPath(g, w, h, 10); g.fill();
        g.fillColor = hex('#F3B93E'); panelPath(g, w - 8, h - 8, 8); g.fill();
        // 渐变：由顶部亮金向底部暗金过渡的薄带
        const bands = 8;
        for (let i = 0; i < bands; i++) {
            const bh = (h - 16) / bands;
            g.fillColor = hex(i < bands / 2 ? '#FFF0B8' : '#C97A12', Math.round(i < bands / 2 ? 22 : 20));
            g.roundRect(-(w - 18) / 2, (h - 8) / 2 - (i + 1) * bh, w - 18, bh, 3);
            g.fill();
        }
        g.fillColor = hex('#FFE17D', 70); g.rect(-w / 2 + 16, 3, w - 32, h / 2 - 13); g.fill();
        // 高光扫带 + 内描边
        g.fillColor = hex('#FFFFFF', 60);
        g.roundRect(-w / 2 + 22, h / 2 - 16, w - 44, 5, 2); g.fill();
        g.lineWidth = 2; g.strokeColor = hex('#FFE39A'); panelPath(g, w - 4, h - 4, 8); g.stroke();
        // 内阴影：底部压暗一条，强化厚度
        g.fillColor = hex('#5A2E05', 90);
        g.roundRect(-w / 2 + 14, -h / 2 + 8, w - 28, 7, 3); g.fill();
        for (const sx of [-1, 1]) {
            g.fillColor = hex('#5FE0D0');
            g.roundRect(sx * (w / 2 + 3) - 3, -15, 6, 30, 3); g.fill();
            g.fillColor = hex('#F5D07C'); g.circle(sx * (w / 2 - 16), h / 2 - 13, 3); g.fill();
            g.circle(sx * (w / 2 - 16), -h / 2 + 13, 3); g.fill();
        }
        mkLabel(n, text, 32, '#4B2709', 0, 10, w - 40, 42, { bold: true, wrap: false });
        // 副文案上移 2（-22 → -20），字号不变
        const subLabel = mkLabel(n, sub, 15, '#5D350D', 0, -20, w - 28, 24,
            { bold: true, wrap: false });
        subLabel.overflow = Label.Overflow.SHRINK;
        tap(n, onClick);
        this.pressFeedback(n, 1);
        return n;
    }

    private mkAccountStatRow(parent: Node, x: number, y: number, w: number,
        key: AccountStatKey, icon: SigilKind): void {
        const def = ACCOUNT_STAT_DEFS.find(d => d.key === key)!;
        const lv = getAccountStatLevel(key);
        const cost = getAccountStatUpgradeCost(key);
        // 行背景与分隔线由统一成长底板提供，避免卡片套卡片。
        const card = mkNode(parent, `AccountStat_${key}`, x, y, w, 68);
        const statArt = this.sf(`staticon/${key}`);
        if (statArt) mkSprite(card, statArt, -w / 2 + 25, 1, 40, 40);
        else mkSigil(card, icon, -w / 2 + 25, 1, 31, '#F0E2C7', 255);
        this.leftLabel(card, def.name, 23, '#FFF1D6', -w / 2 + 58, 16, 78, 30, true);
        this.leftLabel(card, accountStatValue(key, lv), 18, '#D5C6AE', -w / 2 + 58, -17, 84, 26);
        const costGold = this.mkMainArtIcon(card, 'gold', 3, 0, 26, 14);
        if (costGold) costGold.node.angle = 65;
        else mkSigil(card, 'coin', 3, 0, 21, '#D3AF5D');
        mkRect(card, '#08090A', 60, 0, 80, 44, 255, 6, '#514435', 1);
        const costLabel = mkLabel(card, cost === null ? '满级' : GD.formatNum(cost), cost === null ? 15 : 21,
            cost === null ? UI.dim : '#FFFFFF', 60, 0, 74, 36,
            { bold: true, wrap: false });
        costLabel.overflow = Label.Overflow.SHRINK;
        const plus = mkCard(card, w / 2 - 28, 0, 52, 52, {
            fill: cost === null ? '#24231F' : '#3E8C70',
            topFill: cost === null ? '#34322C' : '#6DBB96',
            stroke: cost === null ? '#5A554B' : '#9BDDC0',
            strokeWidth: 1.5, radius: 7, shadow: false,
        });
        mkLabel(plus, cost === null ? '—' : '+', 33, cost === null ? '#827B70' : '#F2FFF6',
            0, 1, 36, 38, { bold: true, wrap: false });
        if (cost !== null) {
            tap(plus, () => {
                const result = upgradeAccountStat(key);
                if (!result.ok) {
                    if (result.reason === 'poor') this.toast(`军资不足 · 还需 ${GD.formatNum(result.shortage)}`);
                    else if (result.reason === 'max') this.toast(`${def.name}已满级`);
                    return;
                }
                audioMgr.play('upgrade', 0.7, 120);
                this.showMenu();
            });
        }
    }

    private mkMenuStageArrow(parent: Node, x: number, y: number, pointingLeft: boolean,
        enabled: boolean, onClick: () => void): Node {
        const arrow = mkNode(parent, pointingLeft ? 'StagePrev' : 'StageNext', x, y, 94, 72);
        const g = arrow.addComponent(Graphics);
        const dir = pointingLeft ? -1 : 1;
        // 参考图的三重实心金色箭头，由外向内排列并保留深色描边。
        const offsets = [-19, 0, 19];
        const colors = enabled ? ['#C98D27', '#F2C84D', '#FFF0A0'] : ['#554E42', '#6B6252', '#807563'];
        offsets.forEach((cx, i) => {
            g.fillColor = hex(colors[i], enabled ? 255 : 150);
            g.strokeColor = hex(enabled ? '#6D4812' : '#343029', 220);
            g.lineWidth = 1.6;
            g.moveTo(cx - 15 * dir, 20);
            g.lineTo(cx + 5 * dir, 0);
            g.lineTo(cx - 15 * dir, -20);
            g.lineTo(cx - 3 * dir, -20);
            g.lineTo(cx + 17 * dir, 0);
            g.lineTo(cx - 3 * dir, 20);
            g.close();
            g.fill();
            g.stroke();
        });
        arrow.setScale(1.18, 1.18, 1);
        if (enabled) tap(arrow, onClick, false);
        return arrow;
    }

    private showMenu(): void {
        this.destroyAllScreens();
        if (recoverStamina()) persist();
        // 回到主菜单时同步音量并确保 BGM 只有一个实例在播
        audioMgr.applyFromSave();
        const W = this.W, H = this.H, top = H / 2 - wxTopInset();
        const root = mkNode(this.root!, 'Menu', 0, 0, W, H);
        this.menuRoot = root;

        // 主界面：角色背景、双侧功能柱、中央开战与底部成长导航。
        const skin = GD.skinDef(save.skins.selected);
        const menuBg = this.sf(`bg/main_${skin.key}`);
        if (menuBg) coverSprite(root, menuBg, W, H);
        else drawBackdrop(root, W, H, { accent: '#C79A3E', hatch: true });
        // 立绘自带装饰边框，裁切后作为中央角色叠加；底部渐隐由暗色面板承接。
        const heroPortrait = this.sf(`skin/${skin.key}`);
        if (heroPortrait) {
            const hero = mkSprite(root, innerPortrait(heroPortrait, 0.075, 0.045),
                0, 96, 440, 584);
            setOpacity(hero.node, 238);
        }
        // 薄暗纱保留角色与红蓝场景光，顶部和底部再分别压暗承载控件。
        mkRect(root, '#000000', 0, 0, W, H, 48);
        mkRect(root, '#050608', 0, top - 90, W, 220, 76);
        mkRect(root, '#050608', 0, -H / 2 + 180, W, 360, 92);
        if (!this.artBundle || Object.keys(this.sfs).length === 0) {
            mkLabel(root, '美术资源未加载 · 简化界面', 14, '#FF8A3D',
                0, top - 238, W - 80, 28);
        }

        // 顶部档案：红框头像 + 三项紧凑资源，不再占用主视觉大标题。
        mkRect(root, '#050405', 0, top - 72, W, 176, 92);
        // 材质层：顶部高光 + 底部细描边，只做明暗过渡，不新增占位
        mkRect(root, '#FFFFFF', 0, top - 72 + 84, W, 2, 26);
        mkRect(root, '#C8A967', 0, top - 72 - 86, W, 1, 64);
        const profileX = -W / 2 + 66;
        const avatar = mkCard(root, profileX, top - 72, 104, 104, {
            fill: '#F2F0E8', topFill: '#FFFFFF', bottomFill: '#D8D8D8',
            stroke: '#F04438', strokeWidth: 4, radius: 10, glow: '#FF3428', glowAlpha: 54, shadow: false,
        });
        mkSigil(avatar, 'shield', 0, 0, 52, '#6E6250');
        const avatarImage = mkSprite(avatar, null, 0, 0, 94, 94);
        if (save.wxAvatarUrl) this.applyWxAvatar(avatarImage);
        tap(avatar, () => this.requestWxProfile());
        const wxName = save.nicknameSource === 'wechat' && save.nickname ? save.nickname : '微信授权';
        const wxNameLabel = mkLabel(root, `｜${wxName}｜`, 21, save.nicknameSource === 'wechat' ? '#F4F0E8' : UI.dim,
            profileX, top - 145, 150, 32, { bold: true, wrap: false, outline: true });
        wxNameLabel.overflow = Label.Overflow.SHRINK;
        const goldBadge = mkResourceBadge(root, GD.formatNum(save.totalGold, true), -133, top - 67, 142,
            { icon: 'coin', iconFrame: this.sf('mainicon/gold'), iconW: 46, iconH: 23,
                textX: 25, textWidth: 82, fontSize: 18, fill: '#09090B' });
            if (goldBadge.children[0]) goldBadge.children[0].angle = 65;
        mkLabel(root, '军资', 14, '#8A7B65', -133, top - 44, 0, 0, { align: 'center' });
        const staminaBadge = mkResourceBadge(root, `${GD.formatNum(save.stamina, true)}/${STAMINA_MAX}`, 31, top - 67, 142,
            { icon: 'bolt', iconFrame: this.sf('mainicon/stamina'), iconW: 36, iconH: 48,
                textX: 24, textWidth: 84, fontSize: 18, color: '#77D7A5', fill: '#09090B' });
        mkLabel(root, '体力', 14, '#8A7B65', 31, top - 44, 0, 0, { align: 'center' });
        const treasureBadge = mkResourceBadge(root, GD.formatNum(save.treasure, true), 195, top - 67, 142,
            { icon: 'gem', iconFrame: this.sf('mainicon/treasure'), iconW: 34, iconH: 48,
                textX: 24, textWidth: 84, fontSize: 18, color: '#79BFE4', fill: '#09090B' });
        mkLabel(root, '财宝', 14, '#8A7B65', 195, top - 44, 0, 0, { align: 'center' });
        tap(goldBadge, () => this.showResourceDetails('gold'));
        tap(staminaBadge, () => this.showResourceDetails('stamina'));
        tap(treasureBadge, () => this.showResourceDetails('treasure'));

        // ── 关卡展示区：战术指挥台 ──
        const stageScore = currentStageScore();
        const recommendedStage = Math.min(GD.STAGE_DEFS.length, stageScore + 1);
        const selectedStage = Math.max(1, Math.min(GD.STAGE_DEFS.length,
            this.menuStageId || recommendedStage));
        this.menuStageId = selectedStage;
        const selectedDef = GD.getStageDef(selectedStage);
        const bestWave = selectedDef ? getStageProgress(selectedStage).bestWave : 0;

        // 背景遮罩层（完全透明，只保留关卡条和CTA）
        const stageBg = mkNode(root, 'StageBg', 0, -120, 480, 200);
        const bgG = stageBg.addComponent(Graphics);
        bgG.fillColor = hex('#1A1410', 0); bgG.roundRect(-240, -100, 480, 200, 14); bgG.fill();
        bgG.lineWidth = 2; bgG.strokeColor = hex('#79643D', 0); bgG.roundRect(-240, -100, 480, 200, 14); bgG.stroke();

        // 关卡切换条（居中、下移贴近属性栏顶部）
        const switchBar = mkNode(root, 'StageSwitchBar', 0, -110, 360, 36);
        this.mkMenuStageArrow(switchBar, -150, 0, true, selectedStage > 1,
            () => { this.menuStageId = selectedStage - 1; this.showMenu(); });
        this.mkMenuStageArrow(switchBar, 150, 0, false, selectedStage < GD.STAGE_DEFS.length,
            () => { this.menuStageId = selectedStage + 1; this.showMenu(); });
        const stageNameLabel = mkLabel(switchBar, `第 ${selectedStage} 关`,
            28, '#FFF4DF', 0, 8, 160, 36, { bold: true, wrap: false, outline: true });
        stageNameLabel.overflow = Label.Overflow.SHRINK;
        // 最高波数：字号 18 → 16，上移 4（-22 → -18）
        mkLabel(switchBar, `最高波数 ${bestWave}`, 16, '#4BE36B', 0, -18, 160, 20,
            { align: 'center', bold: true, wrap: false, outline: true });

        // 左右侧边栏（排行/成就/邮件/设置 与 商店/抽奖/签到/成长/挂机）
        const leftX = -W / 2 + 58, rightX = W / 2 - 58;
        this.mkMenuIcon(root, 'rank', leftX, top - 315, 'trophy', '排行榜', () => this.showLeaderboard(),
            { color: '#E6BD55' });
        this.mkMenuIcon(root, 'achievement', leftX, top - 520, 'trophy', '成就',
            () => { this.achvTab = 'list'; this.showAchievements(); },
            { color: '#C7A66B' });
        this.mkMenuIcon(root, 'mail', leftX, top - 625, 'book', '邮件', () => this.showMail(),
            { color: '#B7A77E' });
        this.mkMenuIcon(root, 'settings', leftX, top - 730, 'gear', '设置', () => this.showSettings(),
            { color: '#B7B09F' });

        this.mkMenuIcon(root, 'shop', rightX, top - 315, 'coin', '商店',
            () => this.showShop(), { color: '#C9B184' });
        this.mkMenuIcon(root, 'gacha', rightX, top - 420, 'crown', '抽奖', () => this.showGacha(),
            { color: '#C9B184' });
        // 成长路入口保留，但不再跳百关征战：统一提示未开放
        this.mkMenuIcon(root, 'growth', rightX, top - 525, 'sword', '成长路',
            () => this.menuLocked('成长路'), { color: '#D66C5E' });
        // 每日签到下移 12（top-610 → top-622）
        this.mkMenuIcon(root, 'signin', rightX, top - 622, 'book', '每日签到', () => this.showDailySign(),
            { color: '#C7A66B' });
        const idleIcon = this.mkMenuIcon(root, 'idle', rightX, top - 720, 'skull', '挂机',
            () => this.showIdleRewards(), { color: '#B7A77E' });
        const idleTimeLabel = mkLabel(idleIcon, '', 14, '#D8C59D', 0, -57, 136, 20,
            { bold: true, wrap: false, outline: true });
        const paintIdleTime = (): void => {
            const status = getIdleStatus();
            const totalSec = Math.floor(status.reward.ms / 1000);
            const hh = Math.floor(totalSec / 3600);
            const mm = Math.floor(totalSec % 3600 / 60);
            const ss = totalSec % 60;
            idleTimeLabel.string = status.full
                ? '已满 12:00:00'
                : `${`${hh}`.padStart(2, '0')}:${`${mm}`.padStart(2, '0')}:${`${ss}`.padStart(2, '0')}`;
            idleTimeLabel.color = hex(status.full ? '#F0CF72' : '#C7B48D');
        };
        paintIdleTime();
        this.menuIdleTick = () => {
            if (!idleTimeLabel.isValid || !this.menuRoot || !this.menuRoot.isValid || this.overlay) {
                this.stopMenuIdleTick();
                return;
            }
            paintIdleTime();
        };
        this.schedule(this.menuIdleTick, 1);

        // CTA 金色大按钮（居中、贴近属性栏）
        this.mkMainAction(root, 0, -175, 240, 54, '开始征战',
            `消耗 ${STAMINA_COST_PER_RUN} 点体力 · 每 10 波有宝箱`,
            () => this.showSortie(selectedStage));

        // 账号等级与六项属性共用一块成长底板，数值均来自当前存档。
        const barY = -H / 2 + 345;
        const attrFirstY = barY - 78, attrRowGap = 62;
        const growthTop = barY + 36;
        const growthBottom = attrFirstY - 2 * attrRowGap - 36;
        mkCard(root, 0, (growthTop + growthBottom) / 2, W - 24, growthTop - growthBottom, {
            fill: '#0C0A08', topFill: '#17130F', bottomFill: '#080706',
            stroke: '#79643D', strokeWidth: 1.6, radius: 5, shadow: false,
        });
        // 材质层：底板顶部高光 + 底部内阴影，强化金属厚度（不改尺寸与位置）
        mkRect(root, '#FFFFFF', 0, growthTop - 3, W - 40, 2, 22);
        mkRect(root, '#000000', 0, growthBottom + 4, W - 40, 6, 70);
        mkRect(root, '#3A3022', 0, barY - 36, W - 50, 1, 210);
        const accountLevelBtn = mkNode(root, 'AccountLevel', -242, barY, 190, 52);
        const levelHelp = mkNode(accountLevelBtn, 'LevelHelp', -79, 0, 30, 30);
        const helpG = levelHelp.addComponent(Graphics);
        helpG.fillColor = hex('#332A1B', 255);
        helpG.circle(0, 0, 12); helpG.fill();
        helpG.lineWidth = 1.6; helpG.strokeColor = hex('#C9AC6C', 255);
        helpG.circle(0, 0, 12); helpG.stroke();
        mkLabel(levelHelp, '?', 19, '#F4D88E', 0, 1, 24, 24,
            { bold: true, wrap: false });
        tap(levelHelp, () => this.showAccountLevel());
        const levelTitle = mkLabel(accountLevelBtn,
            `Lv.${save.accountLevel} ${accountTitle(save.accountLevel)}`,
            28, '#F4E7CE', 55, 0, 230, 46, { bold: true, wrap: false, align: 'left' });
        levelTitle.overflow = Label.Overflow.SHRINK;
        // 金币收益：圆形金币；军资图标 + 下级费用；右侧加号每次只升一级。
        const runCoin = mkNode(root, 'RunCoinIcon', -48, barY, 38, 38);
        const coinG = runCoin.addComponent(Graphics);
        coinG.fillColor = hex('#D99B2D', 255); coinG.circle(0, 0, 17); coinG.fill();
        coinG.lineWidth = 2; coinG.strokeColor = hex('#FFE9A8', 255);
        coinG.circle(0, 0, 17); coinG.stroke();
        coinG.lineWidth = 1.5; coinG.circle(0, 0, 12); coinG.stroke();
        coinG.fillColor = hex('#7C4D13', 255); coinG.roundRect(-4, -4, 8, 8, 1.5); coinG.fill();
        const coinRateBtn = mkNode(root, 'RunCoinRate', 8, barY, 96, 52);
        mkLabel(coinRateBtn, `${GD.formatNum(accountCoinsPerSecond(save.accountLevel))}/秒`,
            22, '#FFF4DC', 0, 0, 92, 34, { bold: true, wrap: false });

        const levelCost = accountLevelCost(save.accountLevel);
        const barGoldArt = this.mkMainArtIcon(root, 'gold', 72, barY, 42, 23);
        if (barGoldArt) barGoldArt.node.angle = 65;
        else mkSigil(root, 'coin', 72, barY, 30, '#D3AF5D');
        mkRect(root, '#09090A', 170, barY, 136, 44, 255, 7, '#514435', 1.2);
        const levelCostLabel = mkLabel(root, levelCost === null ? '已满级' : GD.formatNum(levelCost),
            levelCost === null ? 16 : 22,
            levelCost === null ? UI.dim : '#FFFFFF',
            170, barY, 126, 36, { bold: true, wrap: false });
        levelCostLabel.overflow = Label.Overflow.SHRINK;

        const levelPlus = mkCard(root, 302, barY, 54, 54, {
            fill: levelCost === null ? '#24231F' : '#3E8C70',
            topFill: levelCost === null ? '#34322C' : '#72C29C',
            stroke: levelCost === null ? '#5A554B' : '#A6E0C3', radius: 8, shadow: false,
        });
        mkLabel(levelPlus, '+', 34, levelCost === null ? '#827B70' : '#F2FFF6',
            0, 1, 38, 40, { bold: true, wrap: false });
        if (levelCost !== null) {
            tap(levelPlus, () => {
                const result = upgradeAccountLevel();
                if (!result.ok) {
                    if (result.reason === 'poor') this.toast(`军资不足 · 还需 ${GD.formatNum(result.shortage)}`);
                    else if (result.reason === 'max') this.toast('等级已满');
                    return;
                }
                audioMgr.play('upgrade', 0.7, 120);
                this.showMenu();
            });
        }

        // 等级与六项属性共用一块成长底板：顶部账号信息，下方三行两列属性。
        const colW = 330, colX = [-165, 165];
        const rowTop = barY - 36;
        const rowBottom = growthBottom + 4;
        mkRect(root, '#3A3022', 0, (rowTop + rowBottom) / 2, W - 50, 1, 210);
        for (let i = 1; i < 2; i++) {
            mkRect(root, '#3A3022', colX[0] + i * colW, (rowTop + rowBottom) / 2, 1, rowTop - rowBottom, 180);
        }
        ACCOUNT_STAT_DEFS.forEach((def, i) => {
            const col = i % 2;
            const line = Math.floor(i / 2);
            this.mkAccountStatRow(root, colX[col], attrFirstY - line * attrRowGap, colW,
                def.key, STAT_ICONS[def.key]);
        });

        // 五项金属导航：宠物在技能左侧，中间牢笼代表当前主界面。
        const nav = [
            { text: '宠物', icon: 'paw' as const, art: 'pet', fn: () => this.showPets() },
            { text: '技能', icon: 'bolt' as const, art: 'skills', fn: () => this.showSkills() },
            { text: '牢笼', icon: 'sword' as const, art: 'battle', selected: true, fn: () => this.showMenu() },
            { text: '圣剑战意', icon: 'crown' as const, art: 'skins', fn: () => this.showMatrixGrowth() },
            { text: '副本', icon: 'skull' as const, art: 'dungeon', fn: () => this.showDungeon() },
        ];
        const navW = W / 5, navY = -H / 2 + 40;
        nav.forEach((item, i) => {
            const selected = item.selected === true;
            const x = (i - 2) * navW;
            const y = navY;
            const card = mkCard(root, x, y, navW - 8, 78, {
                fill: selected ? '#4A351A' : '#24211B',
                topFill: selected ? '#8A672D' : '#4A4233', bottomFill: '#0B0B09',
                stroke: selected ? '#E1BC64' : '#716247', strokeWidth: selected ? 2.2 : 1.3,
                radius: 5, glow: selected ? '#E0B34F' : undefined, glowAlpha: 35, shadow: false,
            });
            const navArt = this.mkMainArtIcon(card, item.art, 0, 14, 42);
            if (!navArt) {
                mkSigil(card, item.icon, 0, 13,
                    38,
                    selected ? '#FFE19A' : '#B8AB91', selected ? 255 : 220);
            } else if (!selected) {
                navArt.color = new Color(205, 198, 184, 255);
            }
            mkLabel(card, item.text, 16,
                selected ? '#FFF0BC' : '#C1B59F',
                0, -23, navW - 16, 26, { bold: selected, wrap: false });
            tap(card, item.fn);
        });
        // 昵称修复/云端校验提示在主界面建好后弹出
        this.scheduleOnce(() => this.flushPendingNotice(), 0.1);
    }

    // ===== 启动适龄提示：每次启动先看《健康游戏忠告》与 16+ 提示 =====
    private showStartupNotice(): void {
        const W = this.W, H = this.H;
        const root = mkNode(this.root!, 'StartupNotice', 0, 0, W, H);
        drawBackdrop(root, W, H, { accent: '#C79A3E' });
        mkCard(root, 0, 40, W - 80, 640, {
            fill: '#18110C', topFill: '#241A0F', bottomFill: '#0C0A08',
            stroke: '#FFC857', strokeWidth: 2, radius: 16, glow: '#FFC857', glowAlpha: 26,
        });

        mkLabel(root, '健 康 游 戏 忠 告', 34, '#FFC857', 0, 292, W - 150, 50, { bold: true });
        mkSigil(root, 'shield', -226, 292, 32, UI.goldDeep, 180);
        mkSigil(root, 'shield', 226, 292, 32, UI.goldDeep, 180);
        mkDivider(root, 0, 254, 310);
        mkLabel(root,
            '抵制不良游戏，拒绝盗版游戏。\n注意自我保护，谨防受骗上当。\n适度游戏益脑，沉迷游戏伤身。\n合理安排时间，享受健康生活。',
            22, '#E8DCC8', 0, 104, W - 210, 280, { lineHeight: 52 });
        mkRect(root, '#8B6A2B', 0, -76, W - 190, 2, 170);

        mkLabel(root, '16+ 适龄提示', 30, '#FFC857', 0, -132, W - 170, 42, { bold: true });
        mkLabel(root, '本游戏含战斗与打击表现，建议 16 周岁以上玩家游玩。',
            19, '#C9B58E', 0, -184, W - 190, 60, { lineHeight: 28 });

        mkButton(root, '我 知 道 了', 0, -330, () => {
            if (root.isValid) root.destroy();
            setCloudEnabled(save.privacyConsent === 'agreed');
            if (save.privacyConsent === 'unknown') this.showPrivacyConsent();
            else this.showMenu();
        }, { variant: 'primary', width: 300, height: 74, fontSize: 26 });
    }

    // ===== 首次启动隐私授权：同意才启用云端榜单，仅本地不影响游戏 =====
    private showPrivacyConsent(): void {
        const W = this.W, H = this.H;
        const root = mkNode(this.root!, 'PrivacyConsent', 0, 0, W, H);
        root.addComponent(BlockInputEvents);
        drawBackdrop(root, W, H, { accent: '#FF8A3D', hatch: true });
        mkCard(root, 0, 30, W - 90, 580, {
            fill: '#18110C', topFill: '#241A0F', bottomFill: '#0C0A08',
            stroke: '#FFC857', strokeWidth: 2, radius: 16, glow: '#FFC857', glowAlpha: 30,
        });

        mkLabel(root, '隐 私 与 榜 单 授 权', 31, '#FFC857', 0, 250, W - 170, 46, { bold: true });
        mkSigil(root, 'shield', 0, 286, 30, UI.goldDeep, 190);
        mkDivider(root, 0, 212, 300);
        mkLabel(root,
            '为展示排行榜，同意后我们会收集你的昵称与本局战绩，并上传到云端榜单。\n\n选择「仅本地游玩」不影响正常游戏：昵称与战绩只保存在本机，排行榜自动显示本机战绩；之后可在设置中随时开启云端榜单。',
            20, '#E8DCC8', 0, 96, W - 200, 220, { lineHeight: 34 });

        const btnW = W - 200;
        mkButton(root, '同意并继续', 0, -110, () => {
            save.privacyConsent = 'agreed';
            persist();
            setCloudEnabled(true);
            if (root.isValid) root.destroy();
            this.showMenu();
        }, { variant: 'primary', width: btnW, height: 76, fontSize: 25, icon: 'check' });

        mkButton(root, '仅本地游玩', 0, -206, () => {
            save.privacyConsent = 'local';
            persist();
            setCloudEnabled(false);
            if (root.isValid) root.destroy();
            this.showMenu();
        }, { variant: 'secondary', width: btnW, height: 68, fontSize: 23 });
    }

    // ===== 微信档案：头像与昵称只能由微信授权接口更新 =====
    private applyWxAvatar(sprite: Sprite): void {
        const url = save.wxAvatarUrl;
        if (!url) return;
        if (this.wxAvatarFrame && this.wxAvatarUrl === url) {
            sprite.spriteFrame = this.wxAvatarFrame;
            return;
        }
        assetManager.loadRemote<ImageAsset>(url, { ext: '.png' }, (err, image) => {
            if (err || !image) {
                console.warn('[profile] 微信头像加载失败', err);
                return;
            }
            const texture = new Texture2D();
            texture.image = image;
            const frame = new SpriteFrame();
            frame.texture = texture;
            this.wxAvatarUrl = url;
            this.wxAvatarFrame = frame;
            if (sprite.isValid) sprite.spriteFrame = frame;
        });
    }

    private requestWxProfile(): void {
        if (this.wxProfileLoading) return;
        if (save.nicknameSource === 'wechat' && save.nickname) {
            this.toast('头像与昵称来自微信，不支持手动修改');
            return;
        }
        const wx = (globalThis as any).wx;
        if (!wx || typeof wx.getUserProfile !== 'function') {
            this.toast('请在微信中打开游戏并授权头像昵称');
            return;
        }
        this.wxProfileLoading = true;
        wx.getUserProfile({
            desc: '用于主界面与排行榜展示头像昵称',
            success: (res: any) => {
                this.wxProfileLoading = false;
                const info = res && res.userInfo ? res.userInfo : {};
                const name = String(info.nickName || '')
                    .replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 12);
                if (!name) {
                    this.toast('未获取到微信昵称，请稍后重试');
                    return;
                }
                const avatar = String(info.avatarUrl || '');
                save.nickname = name;
                save.nicknameSource = 'wechat';
                save.wxAvatarUrl = /^https:\/\/thirdwx\.qlogo\.cn\//.test(avatar) ? avatar : '';
                persist();
                if (save.privacyConsent === 'agreed') syncLeaderboardIdentity();
                this.showMenu();
                this.toast('微信头像与昵称已同步');
            },
            fail: () => {
                this.wxProfileLoading = false;
                this.toast('未完成微信授权，仍使用默认档案');
            },
        });
    }

    private flushPendingNotice(): void {
        if (!this.pendingNotice) return;
        if (!this.menuRoot || !this.menuRoot.isValid) return;
        const text = this.pendingNotice;
        this.pendingNotice = '';
        this.toast(text);
    }

    private notifyUser(msg: string): void {
        const hasScreen = (this.overlay && this.overlay.isValid)
            || (this.menuRoot && this.menuRoot.isValid)
            || (this.resultRoot && this.resultRoot.isValid);
        if (hasScreen) this.toast(msg);
        else this.pendingNotice = msg;
    }

    private toast(text: string): void {
        // 结算界面没有 overlay/menuRoot 时回退到结算面板，保证提示可见
        const parent = this.overlay && this.overlay.isValid ? this.overlay
            : this.menuRoot && this.menuRoot.isValid ? this.menuRoot
                : this.resultRoot && this.resultRoot.isValid ? this.resultRoot : null;
        if (!parent || !parent.isValid) return;
        if (this.toastNode && this.toastNode.isValid) this.toastNode.destroy();
        // 结算界面按钮排布在底部，提示条上移到按钮组上方，避免遮挡
        const ty = parent === this.resultRoot ? -this.H / 2 + 390 : -this.H / 2 + 180;
        const n = mkRect(parent, '#000000', 0, ty, this.W - 80, 56, 200, 8, '#FFC857', 1);
        mkLabel(n, text, 22, '#FFC857', 0, 0, this.W - 100, 52, { bold: true });
        this.toastNode = n;
        setTimeout(() => { if (n.isValid) n.destroy(); }, 1800);
    }

    // ===== 宠物 / 技能：顶部空装配槽 + 四列图鉴；不伪造拥有与装配状态 =====
    private showSkills(scrollOffset = 0): void {
        this.showCollection('skill', scrollOffset);
    }

    private showPets(scrollOffset = 0): void {
        this.showCollection('pet', scrollOffset);
    }

    private collectionEntries(kind: 'pet' | 'skill'): CollectionEntry[] {
        if (kind === 'pet') {
            return PET_DEFS.map((pet, i) => {
                const lv = getPetLevel(pet.key);
                const cost = getPetUpgradeCost(pet.key);
                const unlocked = lv > 0;
                const maxed = lv >= PET_MAX_LV;
                return {
                    key: pet.key,
                    name: pet.name,
                    category: pet.role,
                    color: pet.color,
                    icon: pet.sigil,
                    image: this.sf(`pet/${pet.key}`),
                    levelText: unlocked ? `Lv.${lv}` : '未解锁',
                    valueText: maxed ? `已满级 · NO.${String(i + 1).padStart(2, '0')}`
                        : unlocked ? `下级 ${cost} 碎片` : `NO.${String(i + 1).padStart(2, '0')}`,
                    cost,
                    progress: null,
                    effect: pet.desc,
                    next: maxed ? '已达到宠物最高等级'
                        : unlocked ? `升级至 Lv.${lv + 1} · 仅记录养成等级`
                            : `消耗 ${cost} 宠物碎片解锁，解锁后为 Lv.1`,
                    note: unlocked
                        ? `已解锁 · 当前 Lv.${lv}/${PET_MAX_LV}；宠物出战与战斗加成尚未开放。`
                        : `尚未解锁 · 不会显示战力或出战效果；宠物碎片可通过商店和抽奖获得。`,
                    kind: 'pet' as const,
                };
            });
        }

        const stats: CollectionEntry[] = ACCOUNT_STAT_DEFS.map(def => {
            const lv = getAccountStatLevel(def.key);
            const cost = getAccountStatUpgradeCost(def.key);
            return {
                key: def.key,
                name: def.name,
                category: '特训',
                color: '#83CF91',
                icon: STAT_ICONS[def.key],
                image: this.sf(`skill/${def.key}`),
                levelText: `Lv.${lv}`,
                valueText: accountStatValue(def.key, lv),
                cost,
                progress: null,
                effect: `当前效果：${accountStatValue(def.key, lv)}`,
                next: cost === null ? '已达到最高等级' : `下级效果：${accountStatValue(def.key, lv + 1)}`,
                note: '基础特训为永久加成，已在本局战斗中生效。',
                kind: 'stat' as const,
            };
        });

        const battles: CollectionEntry[] = GD.CARD_DEFS.map(def => {
            const raw = Math.floor(Number(save.cardsBest[def.key]) || 0);
            const best = Math.max(0, Math.min(def.maxLv, raw));
            const atMax = best >= def.maxLv;
            return {
                key: def.key,
                name: def.name,
                category: GD.schoolName(def.school).replace('流', ''),
                color: SCHOOL_COLORS[def.school],
                icon: BATTLE_CARD_ICONS[def.key] || 'bolt',
                // 新卡没有专属贴图，image 为空时图鉴自动回退纹章
                image: null,
                levelText: `历史最高 ${best}`,
                valueText: `上限 ${def.maxLv} · 局内`,
                cost: null,
                progress: best / Math.max(1, def.maxLv),
                effect: best > 0
                    ? (GD.cardEffect(def.key, best) || '尚未记录该卡效果。')
                    : '尚未获得该局内卡，暂无历史最高效果。',
                next: atMax ? '已达到该卡等级上限' : `Lv.${best + 1} 效果：${GD.cardEffect(def.key, best + 1)}`,
                note: '局内卡：历史最高仅作图鉴记录，不提供永久属性，也不能用军资或技能碎片升级。',
                kind: 'battle' as const,
            };
        });
        return stats.concat(battles);
    }

    private showCollection(kind: 'pet' | 'skill', initialOffset = 0): void {
        const W = this.W, H = this.H, top = H / 2 - wxTopInset();
        const isPet = kind === 'pet';
        const title = isPet ? '宠物' : '技能';
        const entries = this.collectionEntries(kind);
        const theme = UI_THEMES.talent;
        const ov = this.openScreen(isPet ? 'Pets' : 'Skills', () => this.showMenu(), { theme });
        mkPageHeader(ov, title, top, () => this.showMenu(), '',
            { ornaments: false, divider: false, theme });

        if (isPet) {
            mkResourceBadge(ov, GD.formatNum(save.petFragments), W / 2 - 132, top - 112, 220,
                { icon: 'paw', color: '#E0C58D', fontSize: 18 });
        } else {
            const skillGoldBadge = mkResourceBadge(ov, GD.formatNum(save.totalGold), 112, top - 112, 208,
                { icon: 'coin', iconFrame: this.sf('mainicon/gold'), iconW: 40, iconH: 20,
                    textX: 20, textWidth: 122, color: UI.gold, fontSize: 17 });
            if (skillGoldBadge.children[0]) skillGoldBadge.children[0].angle = 65;
            mkResourceBadge(ov, GD.formatNum(save.skillFragments), -112, top - 112, 208,
                { icon: 'gem', color: '#A9D7B5', fontSize: 17 });
        }

        // 槽位数据源：宠物页用 petSlots，技能页用 skillSlots
        const slots = isPet ? save.petSlots : save.skillSlots;
        // 可装配判定：宠物需解锁，特训/局内卡需有过记录
        const isEquippable = (e: CollectionEntry): boolean => {
            if (e.kind === 'pet') return (getPetLevel(e.key) || 0) > 0;
            if (e.kind === 'stat') return (getAccountStatLevel(e.key as AccountStatKey) || 0) > 0;
            if (e.kind === 'battle') return Number(save.cardsBest[e.key] || 0) > 0;
            return false;
        };
        let countEquipped = slots.filter(k => k !== null).length;

        const countLb = mkLabel(ov, `已装配：${countEquipped}/5`, 21, '#F1E5CF',
            -W / 2 + 116, top - 153, 190, 30, { bold: true, wrap: false });
        const renderSlots = (): void => {
            // 旧槽位全清（重绘用）
            const slotsRoot = ov.getChildByName('SlotsRoot');
            if (slotsRoot) slotsRoot.destroy();
            const root = mkNode(ov, 'SlotsRoot', 0, 0, W, 140);
            for (let i = 0; i < 5; i++) {
                const x = (i - 2) * 122;
                const y = top - 235;
                const card = mkCard(root, x, y, 108, 116, {
                    fill: '#15130F', topFill: '#2B241A', bottomFill: '#0B0B09',
                    stroke: '#554A3A', strokeWidth: 1.4, radius: 7, shadow: false,
                });
                const key = slots[i];
                const labelY = y - 78;
                if (key) {
                    // 已装配：显示图标 + 名称 + 等级
                    const e = entries.find(en => en.key === key);
                    if (e) {
                        if (e.image) mkSprite(card, e.image, 0, 10, 70, 70);
                        else mkSigil(card, e.icon, 0, 10, 36, e.color, 245);
                        const nameLabel = mkLabel(root, e.name, 13, '#F4E7CF', x, labelY,
                            108, 20, { bold: true, wrap: false });
                        nameLabel.overflow = Label.Overflow.SHRINK;
                        const subText = e.kind === 'pet'
                            ? `Lv.${getPetLevel(key)}`
                            : e.kind === 'stat'
                                ? `Lv.${getAccountStatLevel(key as AccountStatKey)}`
                                : `历史最高 ${save.cardsBest[key] || 0}`;
                        const subLabel = mkLabel(root, subText, 11, UI.muted, x, labelY - 18,
                            108, 18, { wrap: false });
                        subLabel.overflow = Label.Overflow.SHRINK;
                        tap(card, () => {
                            // 点已装配槽位 → 卸下
                            slots[i] = null;
                            persist();
                            countEquipped = slots.filter(k => k !== null).length;
                            countLb.string = `已装配：${countEquipped}/5`;
                            renderSlots();
                            this.toast('已卸下');
                        });
                    }
                } else {
                    // 空槽
                    mkRect(card, '#090B09', 0, 9, 80, 68, 255, 5, '#3E3A30', 1);
                    mkSigil(card, isPet ? 'paw' : 'lock', 0, 10, 36, '#716858', 180);
                    mkLabel(card, '空槽', 14, '#82796A', 0, -42, 86, 22, { wrap: false });
                    mkLabel(root, '未装配', 14, UI.dim, x, labelY - 12, 108, 22, { wrap: false });
                    tap(card, () => this.toast('点下方图鉴条目进行装配'));
                }
            }
        };
        renderSlots();

        const countY = top - 348;
        mkCard(ov, 0, countY, W - 48, 46, {
            fill: '#1A1712', topFill: '#30281D', stroke: '#716047',
            strokeWidth: 1.3, radius: 5, shadow: false,
        });
        mkLabel(ov, isPet ? `宠物图鉴 ${entries.length} 只` : `技能大全 ${entries.length} 项`,
            23, '#FFF0D2', 0, countY, W - 100, 34, { bold: true, wrap: false });

        const bottomY = -H / 2 + 64;
        const listTop = top - 382;
        const listBottom = -H / 2 + 144;
        const listH = Math.max(260, listTop - listBottom);
        const rows = Math.ceil(entries.length / 4);
        const contentH = rows * COLLECTION_ROW_H + 26;
        const list = this.scrollList(ov, 0, (listTop + listBottom) / 2,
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
            const y = contentH / 2 - COLLECTION_TOP_PAD - row * COLLECTION_ROW_H
                - COLLECTION_CARD_H / 2;
            const card = mkCard(list.content, x, y, COLLECTION_CARD_W, COLLECTION_CARD_H, {
                fill: entry.kind === 'stat' ? '#111B13' : '#15130F',
                topFill: entry.kind === 'stat' ? '#253B28' : '#2C251B',
                bottomFill: '#0A0C09', stroke: entry.color, strokeWidth: 1.35,
                radius: 7, shadow: false,
            });
            mkChip(card, entry.category, COLLECTION_CARD_W / 2 - 39, COLLECTION_CARD_H / 2 - 17,
                64, { color: entry.color, fill: '#100E0B', h: 22, fontSize: 11 });
            if (entry.image) mkSprite(card, entry.image, 0, 22, 94, 94);
            else {
                mkRect(card, '#080D0A', 0, 24, 116, 78, 255, 6, '#4C5142', 1);
                mkSigil(card, entry.icon, 0, 24, 47, entry.color, 245);
            }

            fitLabel(card, entry.levelText, entry.kind === 'battle' ? 16 : 18,
                '#FFF1D7', 0, -24, 142, 24, true);
            if (entry.progress !== null) {
                mkBar(card, 0, -48, 120, 11, entry.progress,
                    { track: '#090B09', from: '#8C7A35', to: '#F2DB63' });
                fitLabel(card, entry.valueText, 13, UI.muted, 0, -72, 142, 20);
            } else {
                fitLabel(card, entry.valueText, 15, '#D7C9B2', 0, -49, 142, 22);
                const bottomText = entry.kind === 'stat'
                    ? (entry.cost === null ? '已满级' : `军资 ${GD.formatNum(entry.cost)}`)
                    : entry.kind === 'pet'
                        ? (entry.cost === null ? '已满级'
                            : entry.levelText === '未解锁' ? `解锁 ${entry.cost} 碎片` : `升级 ${entry.cost} 碎片`)
                        : '局内卡 · 点击看详情';
                fitLabel(card, bottomText, entry.kind === 'stat' || entry.kind === 'pet' ? 13 : 12,
                    entry.cost === null && entry.kind !== 'battle' ? UI.dim
                        : entry.kind === 'stat' ? '#FFFFFF' : UI.gold,
                    0, -73, 142, 20);
            }

            if (entry.kind !== 'battle' && entry.cost !== null) {
                const plus = mkCard(card, -COLLECTION_CARD_W / 2 + 4, COLLECTION_CARD_H / 2 - 16,
                    40, 40, {
                        fill: '#3F7652', topFill: '#72AD7C', stroke: '#B1DFB5',
                        strokeWidth: 1.4, radius: 18, shadow: false,
                    });
                mkLabel(plus, '+', 28, '#F4FFF3', 0, 1, 30, 32, { bold: true, wrap: false });
                this.tapInView(list.view, plus, () => {
                    this.upgradeCollectionEntry(entry, () => {
                        const offset = list.getOffset();
                        if (kind === 'skill') this.showSkills(offset);
                        else this.showPets(offset);
                    });
                });
            }

            mkLabel(list.content, entry.name, 18, '#FFF0D8', x, y - COLLECTION_CARD_H / 2 - 22,
                160, 27, { bold: true, wrap: false });
            // 装配按钮：只有可装配（已解锁/有过记录）才显示
            if (isEquippable(entry)) {
                const already = slots.indexOf(entry.key);
                const btnFill = already >= 0 ? '#2C6A4E' : '#3A5470';
                const btnStroke = already >= 0 ? '#7ECCA3' : '#8FAECC';
                const equipBtn = mkCard(list.content, x + 60, y - COLLECTION_CARD_H / 2 - 48, 54, 30, {
                    fill: btnFill, topFill: btnStroke, stroke: btnStroke, strokeWidth: 1.2,
                    radius: 6, shadow: false,
                });
                mkLabel(equipBtn, already >= 0 ? '卸下' : '装配', 14, '#F4FFF3', 0, 1, 46, 22,
                    { bold: true, wrap: false });
                this.tapInView(list.view, equipBtn, () => {
                    if (already >= 0) {
                        slots[already] = null;
                        persist();
                    } else {
                        const emptyIdx = slots.indexOf(null);
                        if (emptyIdx < 0) {
                            this.toast('装配已满 5 个，请先卸下一个');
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
            this.tapInView(list.view, card, () => {
                this.showCollectionDetail(entry, () => {
                    const offset = list.getOffset();
                    if (kind === 'skill') this.showSkills(offset);
                    else this.showPets(offset);
                });
            });
        });

        mkLabel(ov, isPet ? '宠物碎片可通过商店和抽奖获得' : '六项基础特训消耗军资；局内卡仅作历史图鉴',
            16, UI.dim, 0, bottomY + 52, W - 70, 24, { wrap: false });
        mkButton(ov, isPet ? '前往碎片抽奖 / 商店' : '前往军资商店', 0, bottomY,
            () => isPet ? this.showGacha() : this.showShop('supply'),
            { width: 440, height: 72, fontSize: 25, variant: 'secondary' });
        animateScreenIn(ov);
    }

    private upgradeCollectionEntry(entry: CollectionEntry, onSuccess: () => void): void {
        if (entry.kind === 'battle') return;
        const result = entry.kind === 'stat'
            ? upgradeAccountStat(entry.key as AccountStatKey)
            : upgradePet(entry.key);
        if (!result.ok) {
            if (result.reason === 'poor') {
                this.toast(`${entry.kind === 'stat' ? '军资' : '宠物碎片'}不足 · 还需 ${GD.formatNum(result.shortage)}`);
            } else if (result.reason === 'max') this.toast('已满级');
            else this.toast('当前无法升级');
            return;
        }
        audioMgr.play('upgrade', 0.7, 120);
        onSuccess();
    }

    private showCollectionDetail(entry: CollectionEntry, onUpgraded?: () => void): void {
        const W = this.W, H = this.H;
        const parent = this.overlay;
        if (!parent || !parent.isValid) return;
        const layer = mkRect(parent, '#000000', 0, 0, W, H, 175);
        tap(layer, () => { if (layer.isValid) layer.destroy(); }, false);
        const panelW = 584, panelH = 620;
        const panel = mkCard(layer, 0, 0, panelW, panelH, {
            fill: '#17140F', topFill: '#30271C', bottomFill: '#0B0B09',
            stroke: entry.color, strokeWidth: 1.8, radius: 12,
            glow: entry.color, glowAlpha: 30, shadow: false,
        });
        panel.addComponent(BlockInputEvents);

        const closeX = panelW / 2 - 38, closeY = panelH / 2 - 38;
        const close = mkNode(panel, 'CloseDetail', closeX, closeY, 56, 56);
        mkLabel(close, '×', 38, UI.muted, 0, 1, 46, 48, { bold: true, wrap: false });
        tap(close, () => layer.destroy());

        if (entry.image) mkSprite(panel, entry.image, 0, 194, 112, 112);
        else {
            mkRect(panel, '#080D0A', 0, 194, 126, 104, 255, 8, entry.color, 1.3);
            mkSigil(panel, entry.icon, 0, 194, 62, entry.color, 245);
        }
        mkLabel(panel, entry.name, 34, '#FFF1D6', 0, 123, panelW - 110, 46,
            { bold: true, wrap: false });
        mkChip(panel, entry.category, 0, 82, 104,
            { color: entry.color, fill: '#211713', h: 29, fontSize: 15 });

        mkLabel(panel, entry.kind === 'pet' ? '背景描述' : '当前效果',
            18, UI.gold, 0, 39, panelW - 80, 26, { bold: true, wrap: false });
        mkLabel(panel, entry.effect, 21, '#E4D8C3', 0, -5, panelW - 86, 76,
            { lineHeight: 29 });
        if (entry.next) {
            mkLabel(panel, entry.next, 18, entry.kind === 'stat' ? '#A9DFAE' : UI.muted,
                0, -69, panelW - 86, 48, { lineHeight: 25 });
        }
        mkLabel(panel, entry.note, 16, UI.dim, 0, -137, panelW - 86, 60,
            { lineHeight: 23 });

        if (entry.kind !== 'battle') {
            const maxed = entry.cost === null;
            const action = entry.kind === 'pet' && entry.levelText === '未解锁' ? '解锁' : '升级';
            const material = entry.kind === 'stat' ? '军资' : '宠物碎片';
            mkButton(panel, maxed ? '已满级' : `${action} · ${material} ${GD.formatNum(entry.cost!)}`,
                0, -213, () => this.upgradeCollectionEntry(entry, () => {
                    if (layer.isValid) layer.destroy();
                    onUpgraded?.();
                }), {
                width: 440, height: 72, fontSize: 23,
                variant: maxed ? 'disabled' : 'primary',
                palette: entry.kind === 'stat' && !maxed
                    ? { fill: UI.red, stroke: UI.gold, text: '#FFFFFF' } : undefined,
            });
            mkButton(panel, '关闭', 0, -279, () => layer.destroy(),
                { width: 240, height: 48, fontSize: 20, variant: 'ghost' });
        } else {
            mkButton(panel, '关闭', 0, -252, () => layer.destroy(),
                { width: 300, height: 64, fontSize: 23, variant: 'secondary' });
        }
    }

    // ===== 账号等级：逐級称号与升级军资；当前级可升级，其他级仅预览 =====
    private showAccountLevel(scrollToCurrent = true): void {
        const W = this.W, H = this.H, top = H / 2 - wxTopInset();
        const ov = this.openScreen('AccountLevel', () => this.showMenu(), { theme: UI_THEMES.default });
        mkPageHeader(ov, '等级', top, () => this.showMenu(), '',
            { ornaments: false, divider: false, theme: UI_THEMES.default });
        const current = save.accountLevel;
        const cost = accountLevelCost(current);
        mkLabel(ov, `初始 50 军资/秒 · 每级 +1 · 当前 ${accountCoinsPerSecond(current)} 军资/秒`,
            19, UI.gold, 0, top - 120, W - 54, 30, { bold: true, wrap: false });
        mkLabel(ov, '局内军资用于三选一刷新，仅在本局生效', 14, UI.dim,
            0, top - 147, W - 54, 22, { wrap: false });

        const listTop = top - 178;
        const listBottom = -H / 2 + 160;
        const listH = Math.max(240, listTop - listBottom);
        const rowH = 76, gap = 10;
        const contentH = ACCOUNT_LEVEL_MAX * (rowH + gap);
        const list = this.scrollList(ov, 0, (listTop + listBottom) / 2, W - 82, listH, contentH);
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
            mkLabel(row, `Lv.${lv}`, 25, isCurrent ? '#FFF0BC' : reached ? '#B8AE9C' : '#8E8D86',
                -178, 0, 130, 38, { bold: true, wrap: false });
            mkLabel(row, accountTitle(lv), 21, isCurrent ? '#FFF0BC' : reached ? '#C8BDA9' : '#9B9A92',
                36, 13, 238, 32, { bold: isCurrent, wrap: false });
            mkLabel(row, `局内军资 ${accountCoinsPerSecond(lv)}/秒`, 13,
                isCurrent ? '#F5D98D' : '#858278', 36, -17, 220, 24, { wrap: false });
            const nextCost = accountLevelCost(lv);
            mkLabel(row, nextCost === null ? '已满级' : `下级 ${GD.formatNum(nextCost)}`,
                15, nextCost === null ? UI.dim : '#FFFFFF', 218, 0, 116, 30,
                { align: 'right', wrap: false });
            if (isCurrent && cost !== null) {
                this.tapInView(list.view, row, () => {
                    const result = upgradeAccountLevel();
                    if (!result.ok) {
                        if (result.reason === 'poor') this.toast(`军资不足 · 还需 ${GD.formatNum(result.shortage)}`);
                        else if (result.reason === 'max') this.toast('等级已满');
                        return;
                    }
                    audioMgr.play('upgrade', 0.7, 120);
                    this.showAccountLevel();
                });
            }
        }
        if (scrollToCurrent) {
            const maxScroll = Math.max(0, contentH - listH);
            const target = Math.max(0, Math.min(maxScroll,
                (current - 2) * (rowH + gap) - listH * 0.25));
            list.content.setPosition(0, (listH - contentH) / 2 + target, 0);
        }

        const btnY = -H / 2 + 92;
        mkButton(ov, cost === null ? '等级已满' : `升级 · ${GD.formatNum(cost)} 军资`, 0, btnY, () => {
            const result = upgradeAccountLevel();
            if (!result.ok) {
                if (result.reason === 'poor') this.toast(`军资不足 · 还需 ${GD.formatNum(result.shortage)}`);
                else if (result.reason === 'max') this.toast('等级已满');
                return;
            }
            audioMgr.play('upgrade', 0.7, 120);
            this.showAccountLevel();
        }, {
            width: 420, height: 66, fontSize: 23, variant: 'primary', enabled: cost !== null,
            palette: cost === null ? undefined : { fill: UI.red, stroke: UI.gold, text: '#FFFFFF' },
        });
        mkLabel(ov, '点击空白处关闭', 18, UI.muted, 0, -H / 2 + 34, W - 80, 26,
            { wrap: false });
        const blank = mkNode(ov, 'CloseAccountLevelOutside', 0, 0, W, H);
        blank.addComponent(BlockInputEvents);
        tap(blank, () => this.showMenu());
        blank.setSiblingIndex(1);
        animateScreenIn(ov);
    }

    // ===== 每日签到：首次进入开始计时，7 天一轮，只发放财宝 =====
    private showDailySign(): void {
        const W = this.W, H = this.H, top = H / 2 - wxTopInset();
        const status = getDailySignStatus();
        const ov = this.openScreen('DailySign', () => this.showMenu(), { theme: UI_THEMES.default });
        mkPageHeader(ov, '每日签到', top, () => this.showMenu(), '',
            { ornaments: false, divider: false, theme: UI_THEMES.default });
        mkLabel(ov, `7 天一轮 · 第 ${status.roundDay} 天`, 22, UI.gold, 0, top - 122, W - 64, 32,
            { bold: true, wrap: false });
        mkLabel(ov, `距下次刷新 ${GameRoot.formatSignCountdown(status.nextInMs)}`,
            18, UI.muted, 0, top - 156, W - 64, 28, { wrap: false });

        // 一轮 7 格：已领的压暗、今天高亮、未到的保持暗金
        const cellW = Math.min(80, Math.floor((W - 80 - 8 * 6) / 7));
        const gap = 8;
        const rowY = 200;
        const cellH = 112;
        for (let i = 0; i < SIGN_ROUND_DAYS; i++) {
            const day = i + 1;
            const claimed = day <= status.claimedDays;
            const today = day === status.roundDay && !status.claimedToday;
            const x = (i - (SIGN_ROUND_DAYS - 1) / 2) * (cellW + gap);
            const color = claimed ? '#4C463C' : today ? UI.gold : '#6B5A3A';
            const cell = mkCard(ov, x, rowY, cellW, cellH, {
                fill: claimed ? '#100E0B' : today ? '#221A0D' : '#15130F',
                topFill: claimed ? '#171410' : '#2E2718', bottomFill: '#090908',
                stroke: color, strokeWidth: today ? 2.2 : 1.3,
                glow: today ? UI.gold : undefined, glowAlpha: today ? 30 : 0,
                radius: 8, shadow: false,
            });
            mkLabel(cell, `第${day}天`, 15, claimed ? UI.dim : today ? UI.gold : UI.muted,
                0, cellH / 2 - 20, cellW - 8, 22, { bold: true, wrap: false });
            mkSigil(cell, 'gem', 0, 8, Math.max(12, cellW * 0.22),
                claimed ? '#4C463C' : today ? UI.gold : '#7E6A44', claimed ? 150 : 230);
            mkLabel(cell, `${SIGN_TREASURE[i]}`, 17, claimed ? UI.dim : UI.relic,
                0, -cellH / 2 + 24, cellW - 8, 22, { bold: true, wrap: false });
            if (claimed) {
                mkLabel(cell, '已领', 13, UI.dim, 0, -cellH / 2 + 6, cellW - 8, 18, { wrap: false });
            }
        }

        // 只发财宝：一个领取按钮，同一天只能领一次
        const btnText = status.claimedToday ? '今日已领' : `领取财宝 +${status.treasure}`;
        mkButton(ov, btnText, 0, 20, () => this.claimDailyAndRefresh(), {
            width: 420, height: 74, fontSize: 24,
            variant: status.claimedToday ? 'disabled' : 'primary',
            enabled: !status.claimedToday,
        });
        mkLabel(ov, '首次进入开始计时，7 天一轮，每日可领一次，只发放财宝',
            16, UI.dim, 0, -56, W - 70, 48, { wrap: false });
        mkLabel(ov, '点击空白处关闭', 20, '#E5DED1', 0, -H / 2 + 82, W - 80, 32,
            { bold: true, wrap: false });
        const blank = mkNode(ov, 'CloseDailyOutside', 0, 0, W, H);
        blank.addComponent(BlockInputEvents);
        tap(blank, () => this.showMenu());
        blank.setSiblingIndex(1);
        animateScreenIn(ov);
    }

    // 剩余刷新时间：HH:MM:SS，跨天按自然时长倒计时
    private static formatSignCountdown(ms: number): string {
        const total = Math.max(0, Math.floor(ms / 1000));
        const h = Math.floor(total / 3600);
        const m = Math.floor((total % 3600) / 60);
        const s = total % 60;
        return `${`${h}`.padStart(2, '0')}:${`${m}`.padStart(2, '0')}:${`${s}`.padStart(2, '0')}`;
    }

    private claimDailyAndRefresh(): void {
        const result = claimDailySign();
        if (!result.ok) {
            this.toast('今日已领取');
            return;
        }
        audioMgr.play('upgrade', 0.7, 120);
        this.toast(`财宝 +${result.treasure}`);
        this.showDailySign();
    }

    // ===== 挂机收益：按最高通关关卡折算，12 小时封顶，领取后自动续挂 =====
    private showIdleRewards(): void {
        const W = this.W, H = this.H, top = H / 2 - wxTopInset();
        const status = getIdleStatus();
        const ov = this.openScreen('IdleRewards', () => this.showMenu(), { theme: UI_THEMES.default });
        mkPageHeader(ov, '挂机奖励', top, () => this.showMenu(), '',
            { ornaments: false, divider: false, theme: UI_THEMES.default });
        const stageText = status.rates.stageId > 0 ? `收益关卡：第 ${status.rates.stageId} 关` : '尚未通关 · 暂无挂机收益';
        mkLabel(ov, stageText, 21, UI.gold, 0, top - 124, W - 64, 32,
            { bold: true, wrap: false });
        mkLabel(ov, status.rates.stageId > 0
            ? `每分钟：军资 ${GD.formatNum(status.rates.goldPerMin)} · 财宝 ${status.rates.treasurePerMin.toFixed(2)}`
            : '通关第 1 关后开始产生军资与财宝', 17, UI.muted,
            0, top - 158, W - 64, 28, { wrap: false });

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
            { name: '军资', value: status.reward.gold, icon: 'coin' as const, color: '#E8C46D', y: panelY + 63 },
            { name: '财宝', value: status.reward.treasure, icon: 'gem' as const, color: '#79BFE4', y: panelY - 33 },
        ];
        for (const row of rewardRows) {
            mkCard(ov, 0, row.y, panelW - 92, 80, {
                fill: '#0D0C0A', stroke: '#4A3D2B', radius: 8, shadow: false,
            });
            mkSigil(ov, row.icon, -190, row.y, 38, row.color, 245);
            mkLabel(ov, row.name, 21, UI.text, -126, row.y, 90, 32,
                { bold: true, wrap: false });
            mkLabel(ov, GD.formatNum(row.value), 34, row.color, 72, row.y, 230, 46,
                { bold: true, wrap: false });
        }
        mkLabel(ov, `按重复通关收益的 ${Math.round(IDLE_EFFICIENCY * 100)}% 折算 · 零头保留`,
            15, UI.dim, 0, panelY - 103, panelW - 64, 26, { wrap: false });
        mkButton(ov, '领取并继续挂机', 0, panelY - 172, () => {
            const result = claimIdleReward();
            if (result.gold <= 0 && result.treasure <= 0 && result.stageId <= 0) {
                this.toast('尚未通关，暂无可领取收益');
            } else if (result.gold > 0 || result.treasure > 0) {
                this.toast(`挂机收益：军资 +${GD.formatNum(result.gold)} · 财宝 +${result.treasure}`);
                audioMgr.play('upgrade', 0.7, 120);
            } else {
                this.toast('收益不足 1，零头已保留并继续累计');
            }
            this.showIdleRewards();
        }, { width: 360, height: 68, fontSize: 23, variant: 'primary' });
        mkLabel(ov, '最多累计 12 小时 · 领取后自动开始下一轮',
            17, UI.muted, 0, panelY - 270, W - 70, 28, { wrap: false });
        mkLabel(ov, '点击空白处关闭', 20, '#E5DED1', 0, -H / 2 + 82, W - 80, 32,
            { bold: true, wrap: false });
        const blank = mkNode(ov, 'CloseIdleOutside', 0, 0, W, H);
        blank.addComponent(BlockInputEvents);
        tap(blank, () => this.showMenu());
        blank.setSiblingIndex(1);
        animateScreenIn(ov);
    }

    // ===== 副本：当前仅保留系统入口，玩法与奖励后续接入 =====
    private showDungeon(): void {
        const top = this.H / 2 - wxTopInset();
        const ov = this.openScreen('Dungeon', () => this.showMenu(), { theme: UI_THEMES.boss });
        mkPageHeader(ov, '副本', top, () => this.showMenu(), '',
            { ornaments: false, divider: false, theme: UI_THEMES.boss });
        mkEmptyState(ov, '暂未开放', '副本内容将在后续版本中开放。', 20,
            '返回主界面', () => this.showMenu(), 300);
        animateScreenIn(ov);
    }

    // ===== 出征准备：关卡、最高波数、每 10 波宝箱与体力开始 =====
    private showSortie(stageId: number): void {
        const selected = Math.max(1, Math.min(GD.STAGE_DEFS.length, stageId));
        const def = GD.getStageDef(selected)!;
        const progress = getStageProgress(selected);
        const unlocked = isStageUnlocked(selected);
        const W = this.W, H = this.H, top = H / 2 - wxTopInset();
        const ov = this.openScreen('Sortie', () => this.showMenu(), { theme: UI_THEMES.stage });
        mkPageHeader(ov, '出 征', top, () => this.showMenu(), '',
            { ornaments: false, divider: false, theme: UI_THEMES.stage });
        mkButton(ov, '‹', -W / 2 + 62, top - 184, () => {
            if (selected > 1) this.showSortie(selected - 1);
        }, { width: 72, height: 60, fontSize: 34, variant: selected > 1 ? 'ghost' : 'disabled', enabled: selected > 1 });
        mkButton(ov, '›', W / 2 - 62, top - 184, () => {
            if (selected < GD.STAGE_DEFS.length) this.showSortie(selected + 1);
        }, { width: 72, height: 60, fontSize: 34, variant: selected < GD.STAGE_DEFS.length ? 'ghost' : 'disabled', enabled: selected < GD.STAGE_DEFS.length });
        mkLabel(ov, `第 ${selected} 关`, 40, '#F5EBDD', 0, top - 184, 280, 54,
            { bold: true, wrap: false, outline: true });
        mkLabel(ov, `最高波数：${progress.bestWave} / ${def.waves.length}`, 22, '#68D391',
            0, top - 232, 360, 34, { bold: true, wrap: false });

        mkCard(ov, 0, 34, W - 72, 540, {
            fill: '#15130F', topFill: '#282319', bottomFill: '#0B0B09',
            stroke: '#7E6B49', strokeWidth: 2, radius: 10, shadow: true,
        });
        mkLabel(ov, '每 10 波可领取通关宝箱', 22, UI.gold, 0, 260, W - 110, 34,
            { bold: true, wrap: false });
        mkLabel(ov, '随机获得财宝或战魂', 17, UI.muted, 0, 226, W - 110, 28,
            { wrap: false });
        for (let i = 0; i < 10; i++) {
            const wave = (i + 1) * 10;
            const col = i % 5, row = Math.floor(i / 5);
            const x = (col - 2) * 116;
            const y = 155 - row * 145;
            const reached = progress.bestWave >= wave;
            const chest = mkNode(ov, `SortieChest_${wave}`, x, y + 20, 68, 58);
            const art = this.mkMainArtIcon(chest, 'chest', 0, 0, 60, 50);
            if (art && !reached) art.color = new Color(105, 102, 94, 255);
            else if (!art) mkSigil(chest, 'check', 0, 0, 32, reached ? UI.gold : UI.dim);
            mkLabel(ov, `${wave} 波`, 16, reached ? '#F0CF72' : '#81786C', x, y - 28, 96, 26,
                { bold: reached, wrap: false });
        }
        mkLabel(ov, unlocked ? `每次出征消耗 ${STAMINA_COST_PER_RUN} 体力` : '通过上一关后解锁',
            18, unlocked ? '#FFFFFF' : '#F0A092', 0, -205, W - 110, 28, { wrap: false });

        const actionY = -H / 2 + 154;
        mkButton(ov, `开始游戏 · ${STAMINA_COST_PER_RUN} 体力`, 0, actionY, () => {
            if (!unlocked) { this.toast('请先通关上一关'); return; }
            this.startStage(selected);
        }, { width: 420, height: 74, fontSize: 27, variant: 'primary', enabled: unlocked });
        mkLabel(ov, `当前体力 ${GD.formatNum(save.stamina)} / ${STAMINA_MAX} · 体力不足时无法出征`,
            17, UI.muted, 0, actionY - 54, W - 80, 28, { wrap: false });
        mkLabel(ov, '点击空白处关闭', 18, UI.dim, 0, -H / 2 + 48, W - 80, 28, { wrap: false });
        animateScreenIn(ov);
    }

    // ===== 百关征战：章节与关卡选择 =====
    private showStageSelect(chapter?: number): void {
        if (chapter === undefined) {
            let highest = 1;
            for (const def of GD.STAGE_DEFS) if (isStageUnlocked(def.id)) highest = def.id;
            this.stageChapter = Math.floor((highest - 1) / 10) + 1;
        } else {
            this.stageChapter = Math.max(1, Math.min(10, Math.floor(chapter)));
        }
        const ov = this.openScreen('StageSelect', () => this.showMenu(), { theme: UI_THEMES.stage });
        const W = this.W, H = this.H, top = H / 2 - wxTopInset();
        const chapterDefs = GD.STAGE_DEFS.filter(d => d.chapter === this.stageChapter);
        const first = chapterDefs[0], last = chapterDefs[chapterDefs.length - 1];
        mkPageHeader(ov, '百关征战', top, () => this.showMenu(), '', { ornaments: false, divider: false, theme: UI_THEMES.stage });
        mkResourceBadge(ov, GD.formatNum(save.totalGold, true), W / 2 - 108, top - 58, 184,
            { icon: 'coin', fontSize: 18, color: UI_THEMES.stage.accent, fill: UI_THEMES.stage.surface });
        mkLabel(ov, `第 ${this.stageChapter} 章  ·  每关 100 波 / ${Math.ceil(first.durationSec / 60)} 分钟`,
            19, UI.muted, 0, top - 121, W - 56, 30, { wrap: false });

        const navY = top - 181;
        const navW = 136;
        mkButton(ov, '上一章', -W / 2 + 34 + navW / 2, navY,
            () => this.showStageSelect(this.stageChapter - 1),
            { variant: this.stageChapter > 1 ? 'ghost' : 'disabled', width: navW, height: 58, fontSize: 20, enabled: this.stageChapter > 1 });
        mkLabel(ov, `${this.stageChapter} / 10`, 24, UI.text, 0, navY, 160, 40, { bold: true, wrap: false });
        mkButton(ov, '下一章', W / 2 - 34 - navW / 2, navY,
            () => this.showStageSelect(this.stageChapter + 1),
            { variant: this.stageChapter < 10 ? 'ghost' : 'disabled', width: navW, height: 58, fontSize: 20, enabled: this.stageChapter < 10 });

        const listTop = top - 226;
        const bottomSpace = 70;
        const listH = Math.max(180, listTop - (-H / 2 + bottomSpace));
        const cardW = (W - 58 - 14) / 2;
        const cardH = 164;
        const gapY = 14;
        const contentH = 5 * (cardH + gapY);
        const list = this.scrollList(ov, 0, listTop - listH / 2, W, listH, contentH);
        // 首屏从顶部开始；scrollList 的初始 content 居中公式需将内容顶边对齐视口顶边
        list.content.setPosition(0, (listH - contentH) / 2, 0);
        for (let i = 0; i < chapterDefs.length; i++) {
            const def = chapterDefs[i];
            const col = i % 2, row = Math.floor(i / 2);
            const x = (col === 0 ? -1 : 1) * (cardW + 14) / 2;
            const y = contentH / 2 - cardH / 2 - row * (cardH + gapY);
            const unlocked = isStageUnlocked(def.id);
            const progress = getStageProgress(def.id);
            const accent = !unlocked ? '#4A443C' : def.bossKey ? '#D77B4D' : progress.cleared ? '#78A957' : '#8A6A2E';
            const card = mkCard(list.content, x, y, cardW, cardH, {
                fill: unlocked ? (def.bossKey ? '#21140F' : '#17130F') : '#19191C',
                topFill: unlocked ? '#211A13' : '#222226',
                stroke: accent, strokeWidth: def.bossKey ? 1.8 : 1.2,
                radius: 14, shadow: false, accent: unlocked ? accent : undefined,
            });
            const status = !unlocked ? '未解锁' : progress.cleared ? '已通关' : def.bossKey ? '首领' : '可挑战';
            const rankX = -cardW / 2 + 40;
            const rankPlate = mkNode(card, 'StageNumber', rankX, cardH / 2 - 34, 48, 48);
            const rankG = rankPlate.addComponent(Graphics);
            rankG.fillColor = hex(unlocked ? '#332313' : '#17171A', 240);
            rankG.moveTo(0, 22); rankG.lineTo(22, 0); rankG.lineTo(0, -22); rankG.lineTo(-22, 0); rankG.close(); rankG.fill();
            rankG.lineWidth = 1.3; rankG.strokeColor = hex(accent, 210); rankG.stroke();
            mkLabel(card, `${def.id}`, 25, unlocked ? UI.gold : '#938A7D', rankX, cardH / 2 - 34,
                42, 40, { bold: true, wrap: false });
            mkLabel(card, `第 ${def.chapter} 章 · ${def.stageInChapter}/10`, 18, unlocked ? UI.muted : '#9A9184', -24, cardH / 2 - 34,
                120, 34, { align: 'right', bold: true, wrap: false });
            mkChip(card, status, cardW / 2 - 54, cardH / 2 - 34, 88, {
                color: !unlocked ? UI.dim : progress.cleared ? UI.success : def.bossKey ? '#F0A17D' : UI.muted,
                fill: '#100F0D', h: 28, fontSize: 15,
            });
            mkLabel(card, `${def.waves.length} 波 · ${def.bossKey ? 'BOSS 关' : '精英守关'}`,
                19, unlocked ? UI.muted : '#948B7F', -16, 15, cardW - 68, 28,
                { align: 'left', wrap: false });
            if (!unlocked) mkSigil(card, 'lock', cardW / 2 - 31, 15, 23, UI.dim, 170);
            else if (progress.cleared) mkSigil(card, 'check', cardW / 2 - 31, 15, 25, UI.success, 210);
            else if (def.bossKey) mkSigil(card, 'skull', cardW / 2 - 31, 15, 26, '#F0A17D', 210);
            mkLabel(card, progress.cleared
                ? `最佳 ${GD.formatTime(progress.bestTimeSec)}`
                : unlocked && progress.bestWave > 0
                    ? `最高 ${progress.bestWave}/${def.waves.length} 波`
                    : unlocked ? `首通 +${def.firstGold}` : '通过上一关解锁',
                19, progress.cleared ? UI.success : unlocked ? UI.muted : '#948B7F',
                0, -20, cardW - 36, 28, { align: 'left', wrap: false });
            mkLabel(card, `出征消耗 ${STAMINA_COST_PER_RUN} 体力`,
                17, UI.muted,
                0, -56, cardW - 36, 26, { align: 'left', wrap: false });
            this.tapInView(list.view, card, () => {
                if (!isStageUnlocked(def.id)) {
                    this.toast('请先通关上一关');
                    return;
                }
                this.startStage(def.id);
            });
        }
        mkLabel(ov, '通关后可重复挑战 · 每次出征消耗体力，首通奖励不变',
            15, UI.dim, 0, -H / 2 + 30, W - 40, 24, { wrap: false });
        animateScreenIn(ov);
    }

    private startStage(id: number): void {
        if (this.stageStarting) return;
        this.stageStarting = true;
        if (!spendStaminaForRun()) {
            this.stageStarting = false;
            this.showStaminaShortage();
            return;
        }
        const begun = beginStageAttempt(id);
        if (!begun.ok) {
            // 关卡校验失败时退回本次体力，避免无法挑战仍扣体力。
            save.stamina += STAMINA_COST_PER_RUN;
            persist();
            this.stageStarting = false;
            const reason = (begun as { ok: false; reason: 'invalid' | 'locked' | 'busy' }).reason;
            this.toast(reason === 'locked' ? '请先通关上一关'
                : reason === 'busy' ? '已有正在结算的关卡挑战' : '关卡不存在');
            return;
        }
        if (this.menuRoot && this.menuRoot.isValid) this.menuRoot.destroy();
        this.menuRoot = null;
        if (this.overlay && this.overlay.isValid) this.overlay.destroy();
        this.overlay = null;
        this.overlayBack = null;
        if (this.resultRoot && this.resultRoot.isValid) this.resultRoot.destroy();
        this.resultRoot = null;
        this.battle = new Battle(this.root!, this.sfs,
            (r: BattleResult) => this.showResult(r),
            () => this.backToMenu(),
            this.heroEffect,
            this.fxEffect,
            { def: begun.def, attemptId: begun.attempt.id },
        );
        this.stageStarting = false;
    }

    private backToMenu(): void {
        setTimeout(() => this.showMenu(), 0);
    }

    // ===== 游戏设置（保存进度 / 进度历史 / 音量设置）=====
    private showSettings(): void {
        const W = this.W, H = this.H;
        const ov = this.openScreen('Settings', () => this.showMenu(), { theme: UI_THEMES.settings });
        // 参考图设置弹窗：档案、两条音量、复制 UID / 兑换码。其他高级入口暂时隐藏。
        const panelW = Math.min(548, W - 104);
        const panelH = 590;
        const panelY = 72;
        // 独立空白层先接收全屏点击；面板阻挡层只拦截面板内部，避免误关闭。
        const blankClose = mkNode(ov, 'CloseSettingsOutside', 0, 0, W, H);
        blankClose.addComponent(BlockInputEvents);
        tap(blankClose, () => this.showMenu());
        const panelBlock = mkNode(ov, 'SettingsInputBlock', 0, panelY + 26, panelW + 40, panelH + 164);
        panelBlock.addComponent(BlockInputEvents);
        const panel = mkCard(ov, 0, panelY, panelW, panelH, {
            fill: '#2A2720', topFill: '#5B5241', bottomFill: '#171611',
            stroke: '#A39370', strokeWidth: 2.4, radius: 8, shadow: true,
        });
        const titlePlate = mkCard(ov, 0, panelY + panelH / 2 + 12, panelW - 104, 82, {
            fill: '#3A3428', topFill: '#74674D', bottomFill: '#211E17',
            stroke: '#C0AC7D', strokeWidth: 2, radius: 7, shadow: false,
        });
        mkLabel(titlePlate, '设 置', 38, '#F2E8D2', 0, 1, panelW - 140, 52,
            { bold: true, wrap: false, outline: true });
        for (const sx of [-1, 1]) {
            mkRect(ov, '#8A7754', sx * (panelW / 2 - 19), panelY + panelH / 2 - 18, 10, 10, 255, 5);
            mkRect(ov, '#8A7754', sx * (panelW / 2 - 19), panelY - panelH / 2 + 18, 10, 10, 255, 5);
        }

        const profileY = panelY + 188;
        const avatar = mkCard(ov, -panelW / 2 + 105, profileY, 108, 108, {
            fill: '#F2F0E8', topFill: '#FFFFFF', stroke: '#F04438', strokeWidth: 4,
            radius: 8, shadow: false,
        });
        mkSigil(avatar, 'shield', 0, 0, 50, '#6E6250');
        const avatarImage = mkSprite(avatar, null, 0, 0, 98, 98);
        if (save.wxAvatarUrl) this.applyWxAvatar(avatarImage);
        tap(avatar, () => this.requestWxProfile());
        const wxName = save.nicknameSource === 'wechat' && save.nickname ? save.nickname : '微信授权';
        const nameBg = mkRect(ov, '#171719', 61, profileY, 264, 58, 220, 7, '#4C473D', 1.2);
        const nameLb = mkLabel(nameBg, `｜${wxName}｜`, 25,
            save.nicknameSource === 'wechat' ? '#F2EEE5' : UI.dim, 0, 0, 244, 42,
            { bold: true, wrap: false });
        nameLb.overflow = Label.Overflow.SHRINK;

        // 音量行直接使用小型滑杆，不显示旧版开关大卡。
        this.settingsVolumeRow(ov, 0, panelY + 65, panelW - 90, 'sfx', save.sfxOn && save.sfxVol > 0,
            save.sfxVol, v => {
                save.sfxVol = v;
                save.sfxOn = v > 0;
                persist();
                audioMgr.setSfxVolume(v);
                audioMgr.setEnabled(save.sfxOn);
            });
        this.settingsVolumeRow(ov, 0, panelY - 39, panelW - 90, 'music', save.musicOn && save.musicVol > 0,
            save.musicVol, v => {
                save.musicVol = v;
                save.musicOn = v > 0;
                persist();
                audioMgr.setMusicVolume(v);
                audioMgr.setMusicEnabled(save.musicOn);
            });

        const btnW = (panelW - 78) / 2, btnY = panelY - 206;
        mkButton(ov, '复制UID', -(btnW + 12) / 2, btnY, () => this.copyPlayerUid(),
            { width: btnW, height: 78, fontSize: 27, variant: 'danger' });
        mkButton(ov, '兑换码', (btnW + 12) / 2, btnY, () => this.menuLocked('兑换码'),
            { width: btnW, height: 78, fontSize: 27, variant: 'secondary' });

        const uid = getLeaderboardPlayerId();
        mkLabel(ov, `ID:${uid}`, 17, '#A9A296', 0, panelY - panelH / 2 - 37, W - 76, 26,
            { wrap: false });
        mkLabel(ov, 'BuildNo.20261212', 16, '#8F887D', 0, panelY - panelH / 2 - 64, W - 76, 24,
            { wrap: false });
        const clearBtn = mkNode(ov, 'ClearLocalData', 0, panelY - panelH / 2 - 108, 240, 42);
        const clearLabel = mkLabel(clearBtn, '清除数据', 21, '#B52C25', 0, 0, 230, 34,
            { bold: true, wrap: false });
        tap(clearBtn, () => this.showClearDataConfirm());
        mkLabel(ov, '点击空白处关闭', 22, '#E5DED1', 0, panelY - panelH / 2 - 157, W - 80, 34,
            { bold: true, wrap: false });

        animateScreenIn(ov);
    }

    private settingsVolumeRow(parent: Node, x: number, y: number, w: number,
        kind: 'sfx' | 'music', on: boolean, vol: number, onVol: (v: number) => void): void {
        mkSigil(parent, kind === 'sfx' ? 'arrow' : 'book', x - w / 2 + 22, y, 38,
            on ? '#D8D0C0' : '#6E6A62', 230);
        const barW = w - 90, barX = x + 38;
        const bar = mkNode(parent, `SettingsVolume_${kind}`, barX, y, barW, 54);
        const g = bar.addComponent(Graphics);
        // 骷髅就是音量滑块：独立节点跟随数值，不再固定在轨道最左侧。
        const thumb = mkNode(bar, 'SkullThumb', -barW / 2 + 12, 0, 42, 42);
        const thumbG = thumb.addComponent(Graphics);
        thumbG.fillColor = hex('#1D2021'); thumbG.circle(0, 0, 19); thumbG.fill();
        thumbG.lineWidth = 2; thumbG.strokeColor = hex('#9B9F96'); thumbG.circle(0, 0, 19); thumbG.stroke();
        mkSigil(thumb, 'skull', 0, 0, 25, '#C6C9BC', 255);
        const paint = (v: number): void => {
            g.clear();
            const left = -barW / 2 + 4, right = barW / 2 - 4;
            g.fillColor = hex('#151719', 250);
            g.moveTo(left, -12); g.lineTo(right - 12, -12); g.lineTo(right, 0);
            g.lineTo(right - 12, 12); g.lineTo(left, 12); g.close(); g.fill();
            g.lineWidth = 1.5; g.strokeColor = hex('#68675E'); g.stroke();
            if (v > 0) {
                const fillRight = left + 10 + (right - left - 22) * v;
                g.fillColor = hex('#E5B936', 255);
                g.moveTo(left + 4, -7); g.lineTo(fillRight, -7); g.lineTo(fillRight + 8, 0);
                g.lineTo(fillRight, 7); g.lineTo(left + 4, 7); g.lineTo(left - 2, 0);
                g.close(); g.fill();
                g.fillColor = hex('#FFE27A', 90);
                g.rect(left + 6, 2, Math.max(0, fillRight - left - 4), 3); g.fill();
            }
            const tx = left + 10 + (right - left - 22) * v;
            thumb.setPosition(tx, 0, 0);
            thumbG.clear();
            thumbG.fillColor = hex(v > 0 ? '#303438' : '#1D2021');
            thumbG.circle(0, 0, 19); thumbG.fill();
            thumbG.lineWidth = 2; thumbG.strokeColor = hex(v > 0 ? '#D4D7C9' : '#777A72');
            thumbG.circle(0, 0, 19); thumbG.stroke();
        };
        paint(vol);
        const apply = (e: EventTouch): void => {
            const p = e.getUILocation();
            const lp = bar.getComponent(UITransform)!.convertToNodeSpaceAR(new Vec3(p.x, p.y, 0));
            const left = -barW / 2 + 14, span = barW - 36;
            const v = Math.max(0, Math.min(1, (lp.x - left) / span));
            paint(v);
            onVol(v);
        };
        bar.on(Node.EventType.TOUCH_START, (e: EventTouch) => { e.propagationStopped = true; apply(e); }, this);
        bar.on(Node.EventType.TOUCH_MOVE, (e: EventTouch) => { e.propagationStopped = true; apply(e); }, this);
        bar.on(Node.EventType.TOUCH_END, (e: EventTouch) => { e.propagationStopped = true; apply(e); }, this);
    }

    private showClearDataConfirm(): void {
        const ov = this.overlay;
        if (!ov || !ov.isValid) return;
        const W = this.W, H = this.H;
        const wrap = mkNode(ov, 'ClearDataConfirm', 0, 0, W, H);
        wrap.addComponent(BlockInputEvents);
        const mask = mkRect(wrap, '#000000', 0, 0, W, H, 205);
        tap(mask, () => { if (wrap.isValid) wrap.destroy(); });
        const panel = mkCard(wrap, 0, 20, 570, 350, {
            fill: '#17140F', topFill: '#34231C', bottomFill: '#0B0B09',
            stroke: '#A34B3E', strokeWidth: 2, glow: '#E06A5A', glowAlpha: 30,
        });
        tap(panel, () => { /* 防止点击面板关闭确认框 */ });
        mkLabel(panel, '清除本机数据？', 30, '#F0B0A4', 0, 126, 500, 44,
            { bold: true, wrap: false });
        mkLabel(panel, '关卡、成长、技能、军资与本地备份将被删除。\n此操作无法撤销；玩家 ID 和云端榜单记录保留。',
            19, UI.muted, 0, 49, 500, 76, { lineHeight: 30 });
        mkButton(panel, '取消', -125, -105, () => { if (wrap.isValid) wrap.destroy(); },
            { width: 210, height: 66, fontSize: 23, variant: 'secondary' });
        mkButton(panel, '确认清除', 125, -105, () => {
            clearLocalGameData();
            const scene = director.getScene();
            if (scene) director.loadScene(scene.name);
            else game.restart();
        }, { width: 210, height: 66, fontSize: 23, variant: 'danger' });
        animateScreenIn(wrap);
    }

    private copyPlayerUid(): void {
        const uid = getLeaderboardPlayerId();
        const wx = (globalThis as any).wx;
        if (wx && typeof wx.setClipboardData === 'function') {
            wx.setClipboardData({ data: uid });
            return;
        }
        try {
            const nav = (globalThis as any).navigator;
            if (nav?.clipboard?.writeText) {
                void nav.clipboard.writeText(uid).then(() => this.toast('UID 已复制')).catch(() => this.toast(`UID：${uid}`));
                return;
            }
        } catch { /* 非安全上下文时直接展示 UID */ }
        this.toast(`UID：${uid}`);
    }

    // ===== 隐私与榜单设置：匿名上榜 / 不上榜 / 删除云端记录 =====
    private showPrivacySettings(): void {
        const W = this.W, H = this.H, top = H / 2 - wxTopInset();
        // 从“游戏设置”进入，返回时回到设置面板而不是直接回主界面
        const ov = this.openScreen('PrivacySettings', () => this.showSettings(), { theme: UI_THEMES.privacy });
        const agreed = save.privacyConsent === 'agreed';
        mkPageHeader(ov, '隐私与排行', top, () => this.showSettings(), '', { theme: UI_THEMES.privacy });
        mkLabel(ov, agreed ? '云端榜单已开启 · 设置即时生效' : '仅本地游玩 · 排行榜自动降级为本机榜',
            19, agreed ? UI.muted : '#F0A092', 0, top - 119, W - 60, 30, { wrap: false });

        const cardW = Math.min(W * 0.86, 600);
        let y0 = top - 248;
        if (!agreed) {
            // 关键修复：拒绝授权后必须有回到云端榜单的入口，不能形成死路
            const invite = mkCard(ov, 0, top - 198, cardW, 108, {
                fill: '#18110C', topFill: '#241A10', stroke: '#5A4A2A', strokeWidth: 1.2,
                radius: 12, accent: '#FFC857',
            });
            mkLabel(invite, '云端榜单尚未开启', 21, '#FFC857', 0, 26, cardW - 40, 26, { bold: true });
            mkLabel(invite, '同意后会上传微信昵称、关卡波数与攻击力，可随时匿名或删除；仅本地不影响正常游玩。',
                14, '#9A8F80', 0, -18, cardW - 60, 36, { lineHeight: 19 });
            const enable = mkButton(ov, '同意并开启云端榜单', 0, top - 286, () => {
                save.privacyConsent = 'agreed';
                persist();
                setCloudEnabled(true);
                syncLeaderboardIdentity();
                this.toast('云端榜单已开启');
                this.showPrivacySettings();
            }, { variant: 'primary', width: Math.min(cardW - 40, 420), height: 58, fontSize: 19 });
            y0 = top - 384;
        } else {
            mkLabel(ov, '匿名/不上榜只影响后续上传；已有记录可用下方按钮删除', 14, '#8A7E6C',
                0, top - 186, W - 60, 22);
        }

        const rowH = 108, gap = 18;
        this.privacyToggleRow(ov, y0, cardW, '匿名上榜', '上榜时用「匿名战士」代替昵称',
            save.leaderboardAnonymous, agreed, () => {
                if (!agreed) { this.toast('请先同意云端授权'); return; }
                save.leaderboardAnonymous = !save.leaderboardAnonymous;
                persist();
                // 立即同步云端已有记录的展示名，避免继续沿用旧昵称
                syncLeaderboardIdentity();
                this.showPrivacySettings();
            });
        this.privacyToggleRow(ov, y0 - (rowH + gap), cardW, '不上榜',
            '结算后不向云端提交关卡、波数与攻击，仍可浏览榜单', save.leaderboardOptOut, agreed, () => {
                if (!agreed) { this.toast('请先同意云端授权'); return; }
                save.leaderboardOptOut = !save.leaderboardOptOut;
                persist();
                // 关闭“不上榜”后把真实昵称/匿名名补同步到已有记录
                if (!save.leaderboardOptOut) syncLeaderboardIdentity();
                this.showPrivacySettings();
            });

        const delY = y0 - 2 * (rowH + gap) - 6;
        mkButton(ov, '删除我的榜单记录', 0, delY, () => {
            if (!agreed) { this.toast('未开启云端授权，无法删除云端记录'); return; }
            this.toast('正在删除云端记录…');
            deleteMyLeaderboard().then(res => {
                // 删除成功后清掉页面内与本地离线缓存，避免旧榜继续显示自己的记录
                if (res.ok) this.lbCache = {};
                this.toast(res.msg);
            });
        }, { variant: agreed ? 'danger' : 'disabled', width: cardW, height: 76, fontSize: 23, enabled: agreed });

        mkLabel(ov, '删除只清理云端榜单记录，本机战绩与存档不受影响。', 17, UI.dim,
            0, delY - 68, cardW, 40, { lineHeight: 24 });
        animateScreenIn(ov);
    }

    private privacyToggleRow(parent: Node, y: number, w: number, title: string, desc: string,
        on: boolean, enabled: boolean, onTap: () => void): void {
        const row = mkCard(parent, 0, y, w, 108, {
            fill: enabled ? '#18110C' : '#141416',
            stroke: enabled && on ? '#C99B45' : '#463D33', strokeWidth: 1.4, shadow: false,
            glow: enabled && on ? '#C99B45' : undefined, glowAlpha: 20,
        });
        // 左对齐文本用 leftLabel：入参是左缘，避免按中心点定位导致文字溢出到卡片外
        const textW = w - 190;
        this.leftLabel(row, title, 24, enabled ? (on ? '#FFC857' : '#DDDDDD') : '#666666',
            -w / 2 + 24, 22, textW, 32, true);
        this.leftLabel(row, desc, 15, enabled ? '#9A8E7A' : '#555555',
            -w / 2 + 24, -20, textW, 28);
        const tw = 92, th = 44;
        const tg = mkRect(row, enabled && on ? '#6E0000' : '#1C1C20',
            w / 2 - 26 - tw / 2, 0, tw, th, 255, 8,
            enabled && on ? '#FFC857' : '#555555', 1.5);
        mkLabel(tg, on ? '开' : '关', 20, enabled && on ? '#FFC857' : '#888888',
            0, 0, tw - 4, th - 4, { bold: true });
        tap(tg, onTap);
        // 整行也可点击，扩大命中区域；点击开关时事件已在 tap 内拦截，不会重复触发
        if (enabled) tap(row, onTap, false);
    }

    // 音量行：标签 + 开关 + 10 段可拖动音量条（当前只存数值，不加载/播放音频）
    private volumeRow(parent: Node, view: Node, x: number, y: number, w: number, label: string,
        on: boolean, vol: number, onVol: (v: number) => void, onToggle: () => void): void {
        // 行内统一留白：标签左缘、音量条左右缘、开关右缘互相对齐
        const pad = 26;
        // 整行改用分层卡片：暗底 + 顶部微光，避免一大块纯红
        const row = mkCard(parent, x, y, w, 128, {
            fill: on ? '#2E0C0C' : '#18181C',
            topFill: on ? '#481410' : '#202026',
            stroke: on ? '#B8893A' : '#4A4A50',
            strokeWidth: 1.5, radius: 10, shadow: false,
            glow: on ? '#FF6B35' : undefined, glowAlpha: on ? 18 : 0,
        });
        mkLabel(row, label, 22, on ? '#FFD36B' : '#888888', -w / 2 + pad + 100, 34, 200, 34,
            { align: 'left', bold: true });
        const toggleW = 120, toggleH = 48;
        const toggle = mkRect(row, on ? '#6E0000' : '#1C1C20', w / 2 - pad - toggleW / 2, 34, toggleW, toggleH,
            255, 6, on ? '#FFC857' : '#555555', 1.5);
        mkLabel(toggle, on ? '开' : '关', 21, on ? '#FFC857' : '#888888', 0, 0, 110, 44, { bold: true });
        this.tapInView(view, toggle, onToggle);

        // 10 段音量条：点击或拖动到某一段即设定音量
        const n = 10, gap = 4, segH = 24, barH = 34, inset = 5;
        const barW = w - pad * 2;
        const segsW = barW - inset * 2;
        const segW = (segsW - gap * (n - 1)) / n;
        const bar = mkNode(row, 'VolumeBar', 0, -34, barW, barH + 14);
        mkRect(bar, '#120F0C', 0, 0, barW, barH, 180, 5, '#5A4A3A', 1.5);
        const segs: Graphics[] = [];
        for (let i = 0; i < n; i++) {
            const seg = mkNode(bar, 'Seg', -segsW / 2 + segW / 2 + i * (segW + gap), 0, segW, segH);
            segs.push(seg.addComponent(Graphics));
        }
        let current = vol;
        const paint = (v: number) => {
            const active = Math.round(Math.max(0, Math.min(1, v)) * n);
            segs.forEach((g, i) => {
                g.clear();
                if (i < active) {
                    // 从左到右由暗红过渡到琥珀金，比整条同色更像“音量”
                    const t = n > 1 ? i / (n - 1) : 1;
                    g.fillColor = on
                        ? new Color(Math.round(158 + 97 * t), Math.round(38 + 170 * t), Math.round(18 + 74 * t), 255)
                        : new Color(96, 96, 100, 255);
                } else {
                    g.fillColor = new Color(30, 30, 34, 255);
                }
                g.roundRect(-segW / 2, -segH / 2, segW, segH, 3);
                g.fill();
            });
        };
        paint(current);

        const ut = bar.getComponent(UITransform)!;
        const viewUt = view.getComponent(UITransform)!;
        const apply = (e: EventTouch) => {
            const p = e.getUILocation();
            if (!viewUt.getBoundingBoxToWorld().contains(p)) return;
            const lp = ut.convertToNodeSpaceAR(new Vec3(p.x, p.y, 0));
            const v = Math.max(0.1, Math.min(1, Math.round(((lp.x + segsW / 2) / segsW) * n) / n));
            if (Math.abs(v - current) < 0.001) return;
            current = v;
            paint(v);
            onVol(v);
        };
        bar.on(Node.EventType.TOUCH_START, (e: EventTouch) => { e.propagationStopped = true; apply(e); }, this);
        bar.on(Node.EventType.TOUCH_MOVE, (e: EventTouch) => { e.propagationStopped = true; apply(e); }, this);
        bar.on(Node.EventType.TOUCH_END, (e: EventTouch) => { e.propagationStopped = true; }, this);
    }

    // ===== 进度历史：3 条自动备份，可回退 =====
    private showSaveHistory(): void {
        if (!this.menuRoot || !this.menuRoot.isValid) return;
        if (this.overlay && this.overlay.isValid) this.overlay.destroy();
        const W = this.W, H = this.H;
        const ov = mkNode(this.root!, 'SaveHistory', 0, 0, W, H);
        ov.addComponent(BlockInputEvents);
        this.overlay = ov;
        this.overlayBack = () => this.showSettings();
        drawBackdrop(ov, W, H, { theme: UI_THEMES.history });
        mkPageHeader(ov, '进度历史', H / 2, () => this.showSettings(), '自动备份 · 最多 3 条 · 最高进度保护', { theme: UI_THEMES.history });
        const cardW = W - 64;

        const list = readSaveHistory();
        const fmt = (t: number) => {
            const d = new Date(t);
            const p = (n: number) => (n < 10 ? '0' + n : '' + n);
            return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
        };
        // 存活时间 mm:ss
        const mmss = (sec: number) => {
            const s = Math.max(0, Math.floor(Number(sec) || 0));
            const m = Math.floor(s / 60), r = s % 60;
            return `${m < 10 ? '0' + m : m}:${r < 10 ? '0' + r : r}`;
        };
        const listTop = H / 2 - 166;
        const listBottom = -H / 2 + 106;
        const listH = Math.max(180, listTop - listBottom);
        const rowH = 158, gap = 16;
        const contentH = Math.max(listH, list.length * (rowH + gap));
        const scroll = this.scrollList(ov, 0, (listTop + listBottom) / 2, W, listH, contentH);
        scroll.content.setPosition(0, (listH - contentH) / 2, 0);
        if (!list.length) {
            mkEmptyState(scroll.content, '暂无历史备份', '在设置中手动保存进度后，\n可从这里恢复最近的自动备份。',
                0, '返回设置', () => this.showSettings(), 260);
        }
        list.forEach((e, i) => {
            const y = contentH / 2 - rowH / 2 - i * (rowH + gap);
            const rowW = cardW;
            const isBest = e.best === true;
            const row = mkCard(scroll.content, 0, y, rowW, rowH, {
                fill: '#17130F', topFill: isBest ? '#282014' : '#1D1813',
                stroke: isBest ? '#8A6A2E' : '#463B2E', radius: 14, shadow: false,
            });
            mkLabel(row, fmt(e.at), 23, UI.gold, -rowW / 2 + 24 + 120, 50, 240, 32, { align: 'left', bold: true });
            mkChip(row, isBest ? '最高进度' : i === 0 ? '最新备份' : '自动备份',
                rowW / 2 - 76, 50, 112, { h: 30, fontSize: 15,
                    color: isBest ? UI.gold : UI.muted, fill: '#100F0D' });
            mkLabel(row, `击杀 ${GD.formatNum(e.record.kills)}  ·  存活 ${mmss(e.record.time)}`,
                18, UI.text, 0, 12, rowW - 48, 28, { align: 'left', wrap: false });
            mkLabel(row, `累计军资 ${GD.formatNum(e.gold)}  ·  场次 ${GD.formatNum(e.games)}`,
                17, UI.muted, -61, -22, rowW - 170, 26, { align: 'left', wrap: false });
            mkButton(row, '恢复', rowW / 2 - 82, -43, () => {
                if (restoreSaveHistory(i)) {
                    const nickFix = consumeNicknameResetNotice();
                    if (nickFix) this.pendingNotice = nickFix;
                    this.toast('已恢复到该历史版本');
                    setTimeout(() => { this.showMenu(); this.showSettings(); }, 400);
                } else {
                    this.toast('这条历史已损坏，无法恢复');
                }
            }, { variant: 'secondary', width: 124, height: 48, fontSize: 19,
                bind: (node, cb) => this.tapInView(scroll.view, node, cb) });
        });

        mkButton(ov, '返回设置', 0, -H / 2 + 48, () => this.goBack(),
            { variant: 'primary', width: W - 88, height: 70, fontSize: 24 });
        animateScreenIn(ov);
    }

    // ===== 成就 / 排行 / 牢笼（对齐原版 index.html 布局、配色与文案）=====
    private leftLabel(parent: Node, text: string, size: number, color: string, leftX: number,
        y: number, w: number, h: number, bold = false): Label {
        return mkLabel(parent, text, size, color, leftX + w / 2, y, w, h, { align: 'left', bold });
    }

    private openScreen(name: string, onBack?: (() => void) | null,
        opt?: { accent?: string; hatch?: boolean; solid?: string; theme?: UITheme }): Node {
        this.stopShopCountdown();
        this.stopGachaCountdown();
        this.stopMenuIdleTick();
        if (this.overlay && this.overlay.isValid) this.overlay.destroy();
        const W = this.W, H = this.H;
        const ov = mkNode(this.root!, name, 0, 0, W, H);
        ov.addComponent(BlockInputEvents);
        this.overlay = ov;
        this.overlayBack = onBack || null;
        if (opt?.solid) mkRect(ov, opt.solid, 0, 0, W, H, 255);
        else drawBackdrop(ov, W, H, { accent: opt?.accent, hatch: opt?.hatch === true, theme: opt?.theme });
        return ov;
    }

    // 覆盖层统一返回：优先执行调用方指定的去向；没有主界面（如结算→牢笼）时重建主界面
    private goBack(): void {
        const cb = this.overlayBack;
        this.overlayBack = null;
        if (this.overlay && this.overlay.isValid) this.overlay.destroy();
        this.overlay = null;
        if (cb) cb();
        else if (!this.menuRoot || !this.menuRoot.isValid) this.showMenu();
    }

    private addBackBtn(ov: Node): void {
        mkButton(ov, '返回', 0, -this.H / 2 + 74, () => this.goBack(),
            { variant: 'secondary', width: 260, height: 70, fontSize: 26, icon: 'arrow' });
    }

    // 裁剪视口内可上下拖动的列表
    private scrollList(parent: Node, x: number, y: number, w: number, h: number, contentH: number,
        initialOffset = 0): { view: Node; content: Node; getOffset: () => number } {
        const view = mkNode(parent, 'Scroll', x, y, w, h);
        const mask = view.addComponent(Mask);
        mask.type = Mask.Type.GRAPHICS_RECT;
        const content = mkNode(view, 'Content', 0, (h - contentH) / 2, w, contentH);
        const maxScroll = Math.max(0, contentH - h);
        let startY = 0, startOffset = 0;
        let offset = Math.max(0, Math.min(maxScroll, Math.floor(initialOffset) || 0));
        content.setPosition(0, (h - contentH) / 2 + offset, 0);
        view.on(Node.EventType.TOUCH_START, (e: EventTouch) => {
            startY = e.getUILocation().y;
            startOffset = offset;
        }, this);
        view.on(Node.EventType.TOUCH_MOVE, (e: EventTouch) => {
            offset = Math.max(0, Math.min(maxScroll, startOffset + e.getUILocation().y - startY));
            content.setPosition(0, (h - contentH) / 2 + offset, 0);
        }, this);
        return { view, content, getOffset: () => offset };
    }

    // 进度条填充：随等级就地重绘，宽度至少 1px 便于复用节点
    private paintProgress(fill: Node, barW: number, y: number, ratio: number, color: string): void {
        const w = Math.max(1, Math.min(1, Math.max(0, ratio)) * barW);
        fill.setPosition(-barW / 2 + w / 2, y, 0);
        fill.getComponent(UITransform)!.setContentSize(w, 8);
        const g = fill.getComponent(Graphics)!;
        g.clear();
        g.fillColor = hex(color);
        g.rect(-w / 2, -4, w, 8);
        g.fill();
    }

    // 视口外的按钮不响应点击（Mask 只裁剪显示，不裁剪触摸）
    private tapInView(view: Node, btn: Node, cb: () => void): void {
        const ut = view.getComponent(UITransform)!;
        let sx = 0, sy = 0, moved = false;
        // 不拦截 TOUCH_START，卡片上拖动也能正常滚动列表
        btn.on(Node.EventType.TOUCH_START, (e: EventTouch) => {
            const p = e.getUILocation();
            sx = p.x; sy = p.y; moved = false;
        }, this);
        btn.on(Node.EventType.TOUCH_MOVE, (e: EventTouch) => {
            const p = e.getUILocation();
            if (Math.abs(p.x - sx) > 12 || Math.abs(p.y - sy) > 12) moved = true;
        }, this);
        btn.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
            e.propagationStopped = true;
            if (moved) return;
            if (!ut.getBoundingBoxToWorld().contains(e.getUILocation())) return;
            cb();
        }, this);
    }

    // ===== 财宝商店：4×3 固定商品柜，每日限购 =====
    private stopShopCountdown(): void {
        if (!this.shopCountdownTick) return;
        this.unschedule(this.shopCountdownTick);
        this.shopCountdownTick = null;
    }

    private stopGachaCountdown(): void {
        if (!this.gachaCountdownTick) return;
        this.unschedule(this.gachaCountdownTick);
        this.gachaCountdownTick = null;
    }

    private stopMenuIdleTick(): void {
        if (!this.menuIdleTick) return;
        this.unschedule(this.menuIdleTick);
        this.menuIdleTick = null;
    }

    private showShop(category: ShopCategory = this.shopCategory): void {
        const W = this.W, H = this.H, top = H / 2 - wxTopInset();
        this.stopShopCountdown();
        this.shopCategory = category;
        const status = getShopStatus(new Date(), category);
        const theme = UI_THEMES.shop;
        const ov = this.openScreen('Shop', () => this.showMenu(), { theme });
        mkPageHeader(ov, '商店', top, () => this.showMenu(), '',
            { ornaments: false, divider: false, theme });
        mkResourceBadge(ov, GD.formatNum(status.treasure, true), 0, top - 116, 214,
            { icon: 'gem', iconFrame: this.sf('mainicon/treasure'), iconSize: 30,
                fontSize: 22, color: '#79BFE4', fill: '#090D10' });

        mkTab(ov, '常用补给', -104, top - 161, 196, 44, category === 'supply',
            () => this.showShop('supply'), { fontSize: 19, theme });
        mkTab(ov, '养成碎片', 104, top - 161, 196, 44, category === 'fragments',
            () => this.showShop('fragments'), { fontSize: 19, theme });

        const panelW = W - 64;
        const gap = 12;
        const columns = category === 'fragments' ? 2 : 4;
        const rows = Math.ceil(status.items.length / columns);
        const cardW = (panelW - gap * (columns - 1)) / columns;
        const cardH = category === 'fragments' ? 340 : 230;
        const rowGap = category === 'fragments' ? 30 : 14;
        const gridTop = top - 198;
        const gridH = cardH * rows + rowGap * (rows - 1);
        const gridCenterY = gridTop - gridH / 2;
        const gridBottom = gridTop - gridH;
        mkCard(ov, 0, gridCenterY, panelW + 22, gridH + 24, {
            fill: '#0D0C09', topFill: '#2A2115', bottomFill: '#070706',
            stroke: '#79633E', strokeWidth: 2.2, radius: 10,
            glow: '#B99A5C', glowAlpha: 20, shadow: false,
        });
        // 商品柜底板拦截触摸，点格子之间的空隙不会误关闭页面。
        const cabinetBlock = mkNode(ov, 'ShopCabinetInput', 0, gridCenterY, panelW + 18, gridH + 20);
        cabinetBlock.addComponent(BlockInputEvents);

        status.items.forEach((item, i) => {
            const col = i % columns;
            const row = Math.floor(i / columns);
            const x = (col - (columns - 1) / 2) * (cardW + gap);
            const y = gridTop - cardH / 2 - row * (cardH + rowGap);
            this.mkShopItemCard(ov, item, x, y, cardW, cardH);
        });

        const footerY = gridBottom - 76;
        const footerH = 112;
        mkCard(ov, 0, footerY, panelW + 22, footerH, {
            fill: '#151711', topFill: '#293024', bottomFill: '#0A0B08',
            stroke: '#61745A', strokeWidth: 2, radius: 10, shadow: false,
        });
        const footerBlock = mkNode(ov, 'ShopFooterInput', 0, footerY, panelW + 18, footerH - 6);
        footerBlock.addComponent(BlockInputEvents);
        mkLabel(ov, '自动刷新倒计时', 16, UI.muted, -148, footerY + 24, 310, 24,
            { wrap: false });
        const countdown = mkLabel(ov, '00:00:00', 25, '#E9E1CF', -148, footerY - 12, 310, 34,
            { bold: true, wrap: false });
        mkButton(ov, '刷新库存', 166, footerY, () => {
            const result = refreshShopStock();
            if (!result.ok) {
                this.toast(`财宝不足 · 刷新需要 ${result.cost}`);
                return;
            }
            audioMgr.play('upgrade', 0.65, 120);
            this.showShop(category);
            this.toast('已刷新今日限购次数');
        }, {
            width: 246, height: 84, fontSize: 24, icon: 'gem', subtitle: `${status.refreshCost} 财宝`,
            variant: 'primary', enabled: status.treasure >= status.refreshCost,
        });

        mkLabel(ov, '刷新只重置今日限购，不更换商品；每日 0 点自动刷新',
            15, UI.dim, 0, footerY - 82, W - 70, 26, { wrap: false });
        mkLabel(ov, '点击空白处关闭', 20, '#E5DED1', 0, -H / 2 + 78, W - 80, 32,
            { bold: true, wrap: false });
        const blank = mkNode(ov, 'CloseShopOutside', 0, 0, W, H);
        blank.addComponent(BlockInputEvents);
        tap(blank, () => this.showMenu());
        blank.setSiblingIndex(1);

        const tick = (): void => {
            if (!countdown.isValid || !this.overlay || this.overlay.name !== 'Shop') {
                this.stopShopCountdown();
                return;
            }
            const remainSec = Math.ceil(shopRefreshRemainMs() / 1000);
            const hh = Math.floor(remainSec / 3600);
            const mm = Math.floor(remainSec % 3600 / 60);
            const ss = remainSec % 60;
            countdown.string = `${`${hh}`.padStart(2, '0')}:${`${mm}`.padStart(2, '0')}:${`${ss}`.padStart(2, '0')}`;
            if (remainSec <= 0) this.showShop(this.shopCategory);
        };
        this.shopCountdownTick = tick;
        this.schedule(tick, 1);
        tick();
        animateScreenIn(ov);
    }

    // ===== 抽奖机：12 格真实碎片奖池预览 + 免费次数恢复 =====
    private showGacha(): void {
        const W = this.W, H = this.H, top = H / 2 - wxTopInset();
        const theme = UI_THEMES.talent;
        const ov = this.openScreen('Gacha', () => this.showMenu(), { theme });
        mkPageHeader(ov, '抽奖', top, () => this.showMenu(), '',
            { ornaments: false, divider: false, theme });
        mkResourceBadge(ov, GD.formatNum(save.treasure, true), 0, top - 116, 220,
            { icon: 'gem', iconFrame: this.sf('mainicon/treasure'), iconSize: 30,
                fontSize: 22, color: '#79BFE4', fill: '#090D10' });

        const free = getGachaFreeStatus();
        const machineTop = top - 184;
        const machineBottom = -348;
        const machineH = Math.max(610, machineTop - machineBottom);
        const machineCY = (machineTop + machineBottom) / 2;
        mkCard(ov, 0, machineCY, 574, machineH, {
            fill: '#A77B24', topFill: '#E1BF55', bottomFill: '#76571C',
            stroke: '#F2D77C', strokeWidth: 2.4, radius: 30,
            glow: '#D8B76A', glowAlpha: 28, shadow: false,
        });
        for (const sx of [-1, 1]) {
            for (const sy of [-1, 1]) {
                const screw = mkNode(ov, 'MachineScrew', sx * 258, machineCY + sy * (machineH / 2 - 28), 22, 22);
                const g = screw.addComponent(Graphics);
                g.fillColor = hex('#6C5425', 255); g.circle(0, 0, 9); g.fill();
                g.strokeColor = hex('#F4DC8B', 190); g.lineWidth = 1.5; g.circle(0, 0, 9); g.stroke();
                g.moveTo(-4, 0); g.lineTo(4, 0); g.stroke();
            }
        }
        mkRect(ov, '#66501F', 0, machineTop - 13, 118, 10, 220, 5);

        const screenTop = machineTop - 28;
        const screenH = Math.max(420, machineH - 250);
        const screenBottom = screenTop - screenH;
        const screenCY = (screenTop + screenBottom) / 2;
        mkCard(ov, 0, screenCY, 514, screenH + 18, {
            fill: '#070B0D', topFill: '#15232A', bottomFill: '#050607',
            stroke: '#8ED8D2', strokeWidth: 2, radius: 14, shadow: false,
        });
        mkRect(ov, '#0A1115', 0, screenCY, 486, screenH - 8, 255, 9, '#2C4B55', 1);

        const slotW = 92, slotH = 92;
        const xs = [-174, -58, 58, 174];
        const row0 = screenTop - 65;
        const row3 = screenBottom + 88;
        const rowGap = (row0 - row3) / 3;
        const rowYs = [row0, row0 - rowGap, row0 - rowGap * 2, row3];
        const positions: [number, number][] = [];
        for (let col = 0; col < 4; col++) positions.push([xs[col], rowYs[0]]);
        positions.push([xs[0], rowYs[1]], [xs[3], rowYs[1]]);
        positions.push([xs[0], rowYs[2]], [xs[3], rowYs[2]]);
        for (let col = 0; col < 4; col++) positions.push([xs[col], rowYs[3]]);
        const palette = ['#55B9F4', '#B489E8', '#E6B85C', '#77D7A5'];
        positions.forEach(([x, y], i) => {
            const isSkill = i % 2 === 0;
            const color = palette[i % palette.length];
            mkCard(ov, x, y, slotW, slotH, {
                fill: '#0B1015', topFill: isSkill ? '#182C35' : '#2B2130',
                bottomFill: '#07080A', stroke: color, strokeWidth: 1.8, radius: 8, shadow: false,
            });
            const art = isSkill ? this.sf('skill/haste') : null;
            if (art) mkSprite(ov, art, x, y + 11, 52, 52);
            else mkSigil(ov, isSkill ? 'gem' : 'paw', x, y + 11, 38, color, 245);
            mkLabel(ov, `${isSkill ? '技能' : '宠物'} +5`, 13, '#E8E0D0', x, y - 33, 86, 20,
                { bold: true, wrap: false });
        });

        const centerY = (rowYs[1] + rowYs[2]) / 2;
        const centerH = Math.max(176, rowGap * 1.75);
        mkCard(ov, 0, centerY, 214, centerH, {
            fill: '#101519', topFill: '#26323A', stroke: '#66777B',
            strokeWidth: 1.4, radius: 8, shadow: false,
        });
        mkLabel(ov, '免费次数', 18, '#C8D2D0', 0, centerY + centerH / 2 - 32, 180, 26,
            { wrap: false });
        mkLabel(ov, `${free.charges}/${free.max}`, 43, '#FFF0A8', 0, centerY + 8, 190, 54,
            { bold: true, wrap: false });
        const statusLabel = mkLabel(ov, free.charges >= free.max ? '次数已满' : '下次恢复',
            16, '#9FE2B0', 0, centerY - 43, 180, 24, { wrap: false });
        const timeLabel = mkLabel(ov, '', 20, '#F4D36E', 0, centerY - 72, 190, 28,
            { bold: true, wrap: false });

        const formatCountdown = (sec: number): string => {
            const hh = Math.floor(sec / 3600);
            const mm = Math.floor(sec % 3600 / 60);
            const ss = sec % 60;
            return `${`${hh}`.padStart(2, '0')}:${`${mm}`.padStart(2, '0')}:${`${ss}`.padStart(2, '0')}`;
        };
        const paintCountdown = (status: ReturnType<typeof getGachaFreeStatus>): void => {
            timeLabel.string = status.charges >= status.max
                ? `每2小时恢复1次` : formatCountdown(status.remainSec);
        };
        paintCountdown(free);
        mkLabel(ov, '奖池预览 · 每次实际获得碎片 +5', 14, '#8EA3A8', 0, screenBottom + 25, 450, 22,
            { wrap: false });

        const goY = machineBottom + 88;
        mkButton(ov, free.canDraw ? `GO · 免费 ${free.charges}` : 'GO · 恢复中', 0, goY, () => {
            this.performGacha(1, true);
        }, {
            width: 396, height: 108, fontSize: 42,
            variant: free.canDraw ? 'primary' : 'disabled',
            palette: free.canDraw ? { fill: '#B92D22', stroke: '#FFD45E', text: '#FFE27A' } : undefined,
            strokeWidth: 3,
        });
        mkLabel(ov, `每2小时恢复1次 · 最多存${GACHA_FREE_MAX}次`, 15, '#5F471B',
            0, machineBottom + 177, 420, 24, { bold: true, wrap: false });

        const resourceY = machineBottom - 40;
        mkSigil(ov, 'gem', -190, resourceY, 25, '#A9D7B5', 245);
        mkLabel(ov, `技能碎片 ${GD.formatNum(save.skillFragments)}`, 17, '#B8D9BC',
            -45, resourceY, 250, 28, { bold: true, wrap: false });
        mkSigil(ov, 'paw', 65, resourceY, 25, '#E0C58D', 245);
        mkLabel(ov, `宠物碎片 ${GD.formatNum(save.petFragments)}`, 17, '#F0D6A2',
            180, resourceY, 240, 28, { bold: true, wrap: false });

        const paidY = machineBottom - 105;
        mkButton(ov, `财宝单抽 ${GACHA_SINGLE_COST}`, -143, paidY, () => this.performGacha(1),
            { width: 266, height: 60, fontSize: 20, variant: 'secondary' });
        mkButton(ov, `财宝十连 ${GACHA_TEN_COST}`, 143, paidY, () => this.performGacha(10),
            { width: 266, height: 60, fontSize: 20, variant: 'secondary' });
        mkButton(ov, '前往碎片商店', 0, paidY - 65, () => this.showShop('fragments'),
            { width: 310, height: 48, fontSize: 18, variant: 'ghost' });
        mkLabel(ov, '点击空白处关闭', 18, UI.muted, 0, -H / 2 + 35, W - 80, 28,
            { wrap: false });
        const blank = mkNode(ov, 'CloseGachaOutside', 0, 0, W, H);
        blank.addComponent(BlockInputEvents);
        tap(blank, () => this.showMenu());
        blank.setSiblingIndex(1);

        let lastCharges = free.charges;
        const tick = (): void => {
            if (!timeLabel.isValid || !this.overlay || this.overlay.name !== 'Gacha') {
                this.stopGachaCountdown();
                return;
            }
            if (this.overlay?.getChildByName('GachaResult')) return;
            const status = getGachaFreeStatus();
            if (status.charges !== lastCharges) {
                this.showGacha();
                return;
            }
            lastCharges = status.charges;
            statusLabel.string = status.charges >= status.max ? '次数已满' : '下次恢复';
            paintCountdown(status);
        };
        this.gachaCountdownTick = tick;
        this.schedule(tick, 1);
        animateScreenIn(ov);
    }

    private performGacha(times: 1 | 10, free = false): void {
        const result = drawPetSkillGacha(times, free);
        if (!result.ok) {
            if (result.reason === 'poor') this.toast(`财宝不足 · 还需 ${result.shortage}`);
            else if (result.reason === 'cooldown') {
                const sec = Math.max(0, result.remainSec || 0);
                const hh = Math.floor(sec / 3600);
                const mm = Math.floor(sec % 3600 / 60);
                const ss = sec % 60;
                this.toast(`免费次数恢复中 · ${hh > 0 ? `${hh}时` : ''}${mm}分${ss}秒`);
            } else this.toast('当前无法抽奖');
            return;
        }
        audioMgr.play('reward', 0.8, 120);
        this.showGacha();
        this.showGachaResult(result);
    }

    private showGachaResult(result: GachaDrawResult): void {
        const W = this.W, H = this.H;
        const parent = this.overlay;
        if (!parent || !parent.isValid) return;
        const layer = mkRect(parent, '#000000', 0, 0, W, H, 185);
        layer.name = 'GachaResult';
        layer.addComponent(BlockInputEvents);
        const panelW = 540, panelH = 470;
        const panel = mkCard(layer, 0, 0, panelW, panelH, {
            fill: '#17140F', topFill: '#352A1C', bottomFill: '#0B0B09',
            stroke: '#D8B76A', strokeWidth: 1.8, radius: 12,
            glow: '#D8B76A', glowAlpha: 35, shadow: false,
        });
        panel.addComponent(BlockInputEvents);
        mkLabel(panel, result.draws === 10 ? '十连结果' : '抽取结果', 34, '#FFF0D2',
            0, 169, panelW - 90, 46, { bold: true, wrap: false });
        mkLabel(panel, `共 ${result.draws} 次 · 每次 ${GACHA_FRAGMENTS_PER_DRAW} 碎片`,
            18, UI.muted, 0, 121, panelW - 80, 28, { wrap: false });
        mkSigil(panel, 'gem', -76, 48, 54, '#A9D7B5', 245);
        mkLabel(panel, `技能碎片 +${result.skillFragments}`, 26, '#B8E5BD',
            34, 48, 330, 42, { bold: true, wrap: false });
        mkSigil(panel, 'paw', -76, -30, 54, '#E0C58D', 245);
        mkLabel(panel, `宠物碎片 +${result.petFragments}`, 26, '#F0D6A2',
            34, -30, 330, 42, { bold: true, wrap: false });
        mkLabel(panel, '已自动存入存档，可在宠物/技能页查看', 16, UI.dim,
            0, -99, panelW - 70, 28, { wrap: false });
        mkButton(panel, '确认', 0, -169, () => {
            if (layer.isValid) layer.destroy();
            this.showGacha();
        }, { width: 320, height: 66, fontSize: 24, variant: 'primary' });
    }

    private mkShopItemCard(parent: Node, item: ShopItemStatus, x: number, y: number,
        w: number, h: number): void {
        const def = item.def;
        const dim = item.soldOut;
        const accent = dim ? '#555047' : def.color;
        const card = mkCard(parent, x, y, w, h, {
            fill: dim ? '#11100E' : '#1C1711',
            topFill: dim ? '#181713' : '#30261A',
            bottomFill: '#0A0907', stroke: accent,
            strokeWidth: item.soldOut ? 1.2 : 1.7, radius: 8, shadow: false,
        });
        tap(card, () => {
            if (item.soldOut) {
                this.toast('今日已售罄，可消耗财宝刷新限购');
                return;
            }
            const result = buyShopItem(def.key);
            if (!result.ok) {
                if (result.reason === 'poor') this.toast(`财宝不足 · 还需 ${result.shortage || 0}`);
                else if (result.reason === 'soldout') this.toast('今日已售罄');
                else if (result.reason === 'stamina_full') this.toast('体力已满，先消耗一些再来购买');
                else this.toast('商品暂不可购买');
                return;
            }
            audioMgr.play('upgrade', 0.7, 120);
            this.showShop(this.shopCategory);
            this.toast(`购买成功 · ${def.amountText}`);
        });

        mkLabel(card, def.name, 16, dim ? UI.dim : UI.text, -20, h / 2 - 28,
            w - 62, 26, { align: 'left', bold: true, wrap: false });
        const badge = mkNode(card, 'DiscountBadge', w / 2 - 27, h / 2 - 27, 50, 50);
        const bg = badge.addComponent(Graphics);
        bg.fillColor = hex('#3A2412', dim ? 150 : 245);
        bg.circle(0, 0, 23); bg.fill();
        bg.lineWidth = 1.8; bg.strokeColor = hex(dim ? '#5B5346' : '#D6A44D');
        bg.circle(0, 0, 23); bg.stroke();
        mkLabel(badge, shopDiscountText(def), 15, dim ? UI.dim : '#FFD77B', 0, 0, 44, 24,
            { bold: true, wrap: false });

        const large = h > 300;
        const iconY = large ? 48 : 27;
        mkRect(card, '#090C0D', 0, iconY, large ? 92 : 70, large ? 84 : 64, 235, 8, accent, 1.4);
        const frame = def.kind === 'gold' ? this.sf('mainicon/gold')
            : def.kind === 'stamina' ? this.sf('mainicon/stamina') : null;
        if (frame) {
            const frameNode = mkSprite(card, frame, 0, iconY,
                def.kind === 'gold' ? 59 : 46, def.kind === 'gold' ? 30 : 46);
            if (def.kind === 'gold') frameNode.node.angle = 65;
        }
        else if (def.kind === 'both') {
            mkSigil(card, 'gem', -14, iconY, 38, '#55B9F4', dim ? 110 : 245);
            mkSigil(card, 'gem', 14, iconY, 38, '#F06A5E', dim ? 110 : 245);
        } else {
            mkSigil(card, def.icon, 0, iconY, 43, accent, dim ? 110 : 245);
        }
        mkLabel(card, def.amountText, def.kind === 'both' ? 13 : 15,
            dim ? UI.dim : '#E9DFCA', 0, -15, w - 12, 25, { bold: true, wrap: false });
        mkLabel(card, item.soldOut ? '今日已售罄' : `今日剩余 ${item.remaining}/${def.dailyLimit}`,
            13, item.soldOut ? '#D7B26B' : UI.dim, 0, -43, w - 12, 22,
            { wrap: false });

        const priceY = -h / 2 + 32;
        mkRect(card, '#090806', 0, priceY, w - 14, 46, 235, 7, '#4C3C27', 1);
        mkSigil(card, 'gem', -31, priceY, 22, '#79BFE4', dim ? 100 : 245);
        mkLabel(card, GD.formatNum(item.price), 23,
            item.soldOut ? UI.dim : item.affordable ? '#EAF4FA' : '#E8897C',
            11, priceY, w - 66, 32, { bold: true, wrap: false });

        if (item.soldOut) {
            mkRect(card, '#080807', 0, 30, w - 14, 122, 165, 8);
            mkLabel(card, '已售罄', 25, '#E7DCC7', 0, 30, w - 20, 40,
                { bold: true, wrap: false });
        }
    }

    // ===== 独立成就面板：成就列表 / 成就兑换 两个标签 =====
    private showAchievements(): void {
        const W = this.W, H = this.H, top = H / 2 - wxTopInset();
        const theme = this.achvTab === 'shop' ? UI_THEMES.shop : UI_THEMES.achievements;
        const ov = this.openScreen('Achievements', () => this.showMenu(), { theme });
        const done = ACHV_DEFS.filter(d => save.achvState[d.key]).length;
        const total = ACHV_DEFS.length;
        const rate = total > 0 ? done / total : 0;

        mkPageHeader(ov, '成就与兑换', top, () => this.showMenu(), '', { ornaments: false, divider: false, theme });
        mkResourceBadge(ov, `${save.achvPoints} 点`, W / 2 - 108, top - 58, 184,
            { icon: theme.sigil, fontSize: 18, color: theme.accent, fill: theme.surface });
        const topInfo = mkLabel(ov,
            this.achvTab === 'shop' ? '成就点可用于兑换外观与称号' : `已达成 ${done} / ${total} · 完成度 ${Math.round(rate * 100)}%`,
            19, UI.muted, 0, top - 121, W - 60, 28, { bold: true });
        const barW = W - 104;
        mkBar(ov, 0, top - 153, barW, 10, rate, {
            from: '#6E0000', to: '#D8AE58', glow: rate >= 1,
        });

        // 两个等宽页签，选中态同时使用底色、描边和文字颜色
        const tabW = (W - 64 - 14) / 2, tabY = top - 207;
        mkTab(ov, '成就列表', -tabW / 2 - 7, tabY, tabW, 62, this.achvTab === 'list',
            () => { this.achvTab = 'list'; this.showAchievements(); }, { fontSize: 23, theme });
        mkTab(ov, '成就兑换', tabW / 2 + 7, tabY, tabW, 62, this.achvTab === 'shop',
            () => { this.achvTab = 'shop'; this.showAchievements(); }, { fontSize: 23, theme });

        if (this.achvTab === 'shop') this.buildAchvShopPage(ov, topInfo);
        else this.buildAchvPage(ov, topInfo);
        animateScreenIn(ov);
    }

    private showLeaderboard(): void {
        const agreed = save.privacyConsent === 'agreed';
        // 仅本地授权时自动降级为本机榜，不再直接拒绝进入
        if (!agreed) this.lbOnline = false;
        const W = this.W, H = this.H, top = H / 2 - wxTopInset();
        // 每次从主界面进入时刷新全网数据；页签内部切换保留缓存
        const fromMenu = !(this.overlay && this.overlay.isValid && this.overlay.name === 'Leaderboard');
        const ov = this.openScreen('Leaderboard', () => this.showMenu(), { theme: UI_THEMES.leaderboard });
        if (fromMenu) this.lbCache = {};
        const panelW = W - 88;
        const panelTop = top - 34, panelBottom = -H / 2 + 24;
        mkCard(ov, 0, (panelTop + panelBottom) / 2, panelW, panelTop - panelBottom, {
            fill: '#0C0D0F', topFill: '#252119', bottomFill: '#060708',
            stroke: '#75684E', strokeWidth: 2.2, radius: 12, glow: '#B59A62', glowAlpha: 24,
        });
        mkRect(ov, '#847453', 0, panelTop - 26, panelW - 34, 2, 150);
        mkRect(ov, '#4D463A', 0, panelBottom + 16, panelW - 34, 2, 180);
        for (const sx of [-1, 1]) {
            for (const sy of [panelTop - 22, panelBottom + 22]) {
                const rivet = mkNode(ov, 'RankingRivet', sx * (panelW / 2 - 16), sy, 12, 12);
                const rg = rivet.addComponent(Graphics);
                rg.fillColor = hex('#A3926E'); rg.circle(0, 0, 4); rg.fill();
                rg.fillColor = hex('#27241F'); rg.circle(1, -1, 1.5); rg.fill();
            }
        }
        mkCard(ov, 0, top - 70, panelW - 62, 104, {
            fill: '#211E19', topFill: '#4B4233', bottomFill: '#0D0E10',
            stroke: '#9A8862', strokeWidth: 2, radius: 10, glow: '#D8BD7A', glowAlpha: 28,
        });
        mkSigil(ov, 'trophy', 0, top - 30, 27, '#C6A966', 220);
        mkLabel(ov, '排 行 榜', 52, '#F0D69A', 0, top - 69, panelW - 190, 66, { bold: true, wrap: false });
        mkLabel(ov, 'R A N K I N G', 16, '#C5B896', 0, top - 108, 300, 24, { bold: true, wrap: false });
        const category = this.lbKind;
        const isStage = category === 'stage';
        this.leftLabel(ov, !agreed
            ? '仅本地进度 · 未开启云端授权'
            : this.lbOnline ? '全服玩家永久进度' : '本机永久进度自动记录',
            13, !agreed ? '#F0A092' : '#8FC7A4', -W / 2 + 50, top - 139, 410, 24);
        mkButton(ov, this.lbOnline ? '全网榜' : '本机榜', W / 2 - 90, top - 139, () => {
            if (!agreed) { this.toast('需先在设置的「隐私与排行榜」中同意云端授权'); return; }
            this.lbOnline = !this.lbOnline;
            this.showLeaderboard();
        }, { variant: 'ghost', width: 116, height: 36, fontSize: 15 });

        const cacheKey = `${category}_${this.lbPeriod}`;
        const onlineData = this.lbOnline ? this.lbCache[cacheKey] : null;
        if (this.lbOnline && agreed && !onlineData && !this.lbLoading) this.loadLb(this.lbPeriod);

        const stageProgress = currentStageProgress();
        const stageScore = stageProgress.stage;
        const waveScore = stageProgress.wave;
        const powerScore = currentPowerScore();
        let myValue = isStage ? stageScore : powerScore;
        let myWave = waveScore;
        let myRank = 0;
        let subText = '';
        let raw: { rank: number; name: string; kills: number; time: number; speed: number;
            stage?: number; wave?: number; power?: number; me?: boolean }[] = [];

        if (this.lbOnline) {
            if (onlineData) {
                myValue = (isStage ? onlineData.myStage : onlineData.myPower) || 0;
                myWave = onlineData.myWave || 0;
                myRank = onlineData.myRank;
                subText = onlineData.note;
                raw = onlineData.entries.map((r, i) => ({
                    rank: r.rank || i + 1, name: r.name, kills: r.kills, time: r.time,
                    speed: r.speed || 1, stage: r.stage || 0, wave: r.wave || 0,
                    power: r.power || 0, me: r.me === true,
                }));
            } else {
                subText = this.lbLoading ? '正在连接全服榜单…' : '全服榜单暂未开放';
            }
        } else {
            myRank = myValue > 0 ? 1 : 0;
            subText = isStage
                ? (stageScore > 0 ? `当前进度：第 ${stageScore} 关 · ${waveScore} 波` : '尚未挑战关卡')
                : `基础攻击力 ${GD.formatNum(powerScore)} · 升级攻击特训可提升`;
            raw = myValue > 0 ? [{
                rank: 1, name: save.leaderboardAnonymous ? '匿名战士'
                    : (save.nicknameSource === 'wechat' && save.nickname ? save.nickname : '微信玩家'),
                kills: 0, time: 0, speed: 1, stage: stageScore, wave: waveScore, power: powerScore,
            }] : [];
        }

        const bestLabel = isStage ? '我的关卡 / 波数' : '我的攻击力';
        mkLabel(ov, subText, 14, UI.muted, 0, top - 164, W - 104, 22, { wrap: false });

        // 前三名采用金 / 银 / 铜独立奖台，冠军居中且卡面更高；只改变展示，不改变排序。
        const podium = [
            { slot: raw[1], rank: 2, x: -194, y: top - 286, w: 174, h: 214, color: '#B9D5E5', fill: '#111920' },
            { slot: raw[0], rank: 1, x: 0, y: top - 296, w: 190, h: 244, color: '#F2CF67', fill: '#251E0F' },
            { slot: raw[2], rank: 3, x: 194, y: top - 286, w: 174, h: 214, color: '#D89A72', fill: '#211510' },
        ];
        podium.forEach(p => {
            const ghost = !p.slot;
            const name = p.slot ? p.slot.name : '虚位以待';
            const card = mkCard(ov, p.x, p.y, p.w, p.h, {
                fill: ghost ? '#0E0F11' : p.fill,
                topFill: ghost ? '#17181A' : p.color,
                bottomFill: '#07080A', stroke: ghost ? '#3B3934' : p.color,
                strokeWidth: p.rank === 1 ? 2.2 : 1.6, radius: 12,
                glow: ghost ? undefined : p.color, glowAlpha: p.rank === 1 ? 58 : 30, shadow: true,
            });
            mkSigil(card, p.rank === 1 ? 'crown' : 'shield', 0, p.h / 2 - 25,
                p.rank === 1 ? 34 : 28, ghost ? '#4A4842' : p.color, 220);
            const avatarY = p.h / 2 - 58;
            const avatarR = p.rank === 1 ? 31 : 28;
            const avatar = mkNode(card, 'RankAvatar', 0, avatarY, avatarR * 2, avatarR * 2);
            const ag = avatar.addComponent(Graphics);
            ag.fillColor = hex(ghost ? '#151619' : '#090B0E'); ag.circle(0, 0, avatarR); ag.fill();
            ag.lineWidth = 3; ag.strokeColor = hex(ghost ? '#45433D' : p.color, 230);
            ag.circle(0, 0, avatarR); ag.stroke();
            ag.lineWidth = 1; ag.circle(0, 0, avatarR - 6); ag.stroke();
            mkLabel(avatar, ghost ? '？' : (Array.from(name)[0] || '战'), 25,
                ghost ? '#5B5851' : p.color, 0, 0, avatarR * 2 - 10, 42, { bold: true, wrap: false });
            const shortName = name.length > 6 ? `${name.slice(0, 6)}…` : name;
            const nameY = p.h / 2 - 110;
            mkLabel(card, shortName, 18, ghost ? '#656159' : UI.text,
                0, nameY, p.w - 18, 24, { bold: !ghost, wrap: false });
            mkLabel(card, p.slot
                ? (isStage ? `第 ${p.slot.stage || 0} 关` : `${GD.formatNum(p.slot.power || 0)} 攻击`)
                : '—', 19, ghost ? '#4F4D48' : p.color, 0, nameY - 26, p.w - 18, 24,
                { bold: true, wrap: false });
            mkLabel(card, p.slot && isStage
                ? `${p.slot.wave || 0} 波`
                : ghost ? '等待挑战者' : '基础攻击', 12,
            ghost ? '#4F4D48' : UI.muted, 0, -50, p.w - 16, 16, { wrap: false });
            mkLabel(card, `${p.rank}`, p.rank === 1 ? 40 : 36,
                ghost ? '#37383A' : p.color, 0, -p.h / 2 + 27, 82, 38, { bold: true, wrap: false });
        });

        // 第 4 名起使用紧凑金属榜单行，显示分类主数值与另一项永久进度。
        const ownH = 70, ownY = -H / 2 + 128;
        const listTop = top - 452;
        const listBottom = ownY + ownH / 2 + 12;
        const listH = Math.max(160, listTop - listBottom);
        const rowW = panelW - 44, rowH = 66, cardRowH = 58;
        const contentH = Math.max(7 * rowH, listH);
        const list = this.scrollList(ov, 0, (listTop + listBottom) / 2, rowW + 12, listH, contentH);
        list.content.setPosition(0, (listH - contentH) / 2, 0);
        const padX = 12, rankW = 52, avatarW = 48, nameW = 260, detailW = 120;
        const valueW = rowW - padX * 2 - rankW - avatarW - nameW - detailW;
        for (let i = 0; i < 7; i++) {
            const slot = raw[i + 3];
            const ghost = !slot;
            const rank = i + 4;
            const y = contentH / 2 - rowH / 2 - i * rowH;
            const mine = !ghost && slot.me === true;
            const row = mkCard(list.content, 0, y, rowW, cardRowH, {
                fill: ghost ? '#0E0F10' : mine ? '#2C2415' : (i % 2 ? '#181713' : '#1D1B16'),
                topFill: mine ? '#4A391B' : '#2B2821',
                stroke: ghost ? '#2B2A27' : mine ? '#C7A552' : '#514A3C',
                strokeWidth: mine ? 1.5 : 1, radius: 8, shadow: false,
            });
            const left = -rowW / 2 + padX;
            const medal = mkNode(row, 'RankHex', left + 22, 0, 42, 42);
            const mg = medal.addComponent(Graphics);
            mg.fillColor = hex(ghost ? '#17181A' : '#353229');
            mg.moveTo(-18, 10); mg.lineTo(0, 20); mg.lineTo(18, 10);
            mg.lineTo(18, -10); mg.lineTo(0, -20); mg.lineTo(-18, -10); mg.close(); mg.fill();
            mg.lineWidth = 1; mg.strokeColor = hex(ghost ? '#3A3935' : '#776E58'); mg.stroke();
            mkLabel(medal, `${rank}`, 18, ghost ? '#504E48' : '#D8CBA9', 0, 0, 36, 30, { bold: true, wrap: false });
            const name = ghost ? '虚位以待' : slot.name;
            const avatar = mkCard(row, left + rankW + 20, 0, 38, 38, {
                fill: ghost ? '#141518' : '#252A2D', stroke: ghost ? '#343532' : '#8B5845',
                strokeWidth: 1.2, radius: 5, shadow: false,
            });
            mkLabel(avatar, ghost ? '' : (Array.from(name)[0] || '战'), 17,
                ghost ? '#4B4A46' : UI.text, 0, 0, 32, 30, { bold: true, wrap: false });
            const shownName = name.length > 8 ? `${name.slice(0, 8)}…` : name;
            this.leftLabel(row, shownName, 19, ghost ? '#53514C' : UI.text,
                left + rankW + avatarW, 0, nameW, 34, !ghost && mine);
            mkLabel(row, ghost ? '—' : (isStage ? `${slot.wave || 0} 波` : '基础攻击'), 14,
                ghost ? '#4B4A46' : UI.muted,
                left + rankW + avatarW + nameW + detailW / 2, 0, detailW, 30, { wrap: false });
            mkLabel(row, ghost ? '—' : (isStage ? `第 ${slot.stage || 0} 关` : `${GD.formatNum(slot.power || 0)}`), 18,
                ghost ? '#4B4A46' : '#F0DFB5',
                left + rankW + avatarW + nameW + detailW + valueW / 2, 0, valueW, 34,
                { align: 'right', bold: !ghost, wrap: false });
        }

        // 固定自己的排名卡，滚动榜单时仍能看到个人位置。
        const own = mkCard(ov, 0, ownY, rowW, ownH, {
            fill: '#332913', topFill: '#59451E', bottomFill: '#17130C',
            stroke: '#C4A257', strokeWidth: 1.8, radius: 9, glow: '#E3BE67', glowAlpha: 24, shadow: false,
        });
        mkLabel(own, myRank > 0 ? `${myRank}` : '—', 27, '#FFE38A',
            -rowW / 2 + 48, 5, 64, 38, { bold: true, wrap: false });
        this.leftLabel(own, '我的排名', 13, '#C5B893', -rowW / 2 + 16, -23, 68, 18);
        const myName = save.leaderboardAnonymous ? '匿名战士' : (save.nickname || '无名战士');
        this.leftLabel(own, myName, 21, UI.text, -rowW / 2 + 92, 8, 200, 32, true);
        this.leftLabel(own, bestLabel, 13, '#C5B893', -rowW / 2 + 92, -20, 200, 20);
        mkLabel(own, isStage ? `第 ${myValue} 关 · ${myWave} 波` : `${GD.formatNum(myValue)} 攻击`, 21, '#FFE38A',
            rowW / 2 - 100, 0, 170, 38, { align: 'right', bold: true, wrap: false });

        const segW = 258, segY = -H / 2 + 61;
        [{ key: 'stage' as const, name: '关卡榜', icon: 'crown' as const },
            { key: 'power' as const, name: '攻击榜', icon: 'sword' as const }].forEach((item, i) => {
            const on = this.lbKind === item.key;
            const x = (i === 0 ? -1 : 1) * (segW / 2 + 6);
            const tab = mkTab(ov, item.name, x, segY, segW, 58, on, () => {
                if (this.lbKind === item.key) return;
                this.lbKind = item.key;
                this.showLeaderboard();
            }, { fontSize: 23, theme: UI_THEMES.leaderboard });
            mkSigil(tab, item.icon, -segW / 2 + 36, 1, 24, on ? UI.gold : UI.dim, 220);
        });
        // 点击主面板外的空白处关闭；按下与抬起都在面板外才触发，避免拖动列表后误关。
        let blankStart: Vec3 | null = null;
        const toOverlayPoint = (e: EventTouch): Vec3 => {
            const ui = e.getUILocation();
            return ov.getComponent(UITransform)!.convertToNodeSpaceAR(new Vec3(ui.x, ui.y, 0));
        };
        const outsidePanel = (p: Vec3): boolean =>
            Math.abs(p.x) > panelW / 2 || p.y < panelBottom || p.y > top - 10;
        ov.on(Node.EventType.TOUCH_START, (e: EventTouch) => {
            blankStart = toOverlayPoint(e);
        }, this);
        ov.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
            const end = toOverlayPoint(e);
            if (blankStart && outsidePanel(blankStart) && outsidePanel(end)) this.showMenu();
            blankStart = null;
        }, this);
        ov.on(Node.EventType.TOUCH_CANCEL, () => { blankStart = null; }, this);
        mkLabel(ov, '点击空白处关闭', 15, UI.muted, 0, -H / 2 + 17, W - 70, 20, { wrap: false });
        animateScreenIn(ov);
    }

    // 异步拉取全网榜数据，回来时仅当排行榜仍在前台才重绘
    private loadLb(period: string): void {
        const cacheKey = `${this.lbKind}_${period}`;
        const token = ++this.lbReqId;
        this.lbLoading = true;
        fetchLeaderboard(period as any, this.lbKind).then(d => {
            if (token !== this.lbReqId) return;
            this.lbLoading = false;
            this.lbCache[cacheKey] = d;
            if (this.overlay && this.overlay.isValid && this.overlay.name === 'Leaderboard') {
                this.showLeaderboard();
            }
        }).catch(e => {
            if (token !== this.lbReqId) return;
            this.lbLoading = false;
            console.warn('[LB] load failed', e);
            if (this.overlay && this.overlay.isValid && this.overlay.name === 'Leaderboard') {
                this.showLeaderboard();
            }
        });
    }

    // ===== 成就页：战斗 / 流派 / BOSS / 成长 / 隐藏 五组，达成自动入账 =====
    private buildAchvPage(ov: Node, topInfo: Label): void {
        const W = this.W, H = this.H, top = H / 2 - wxTopInset();
        const done = ACHV_DEFS.filter(d => save.achvState[d.key]).length;
        topInfo.string = `已达成 ${done}/${ACHV_DEFS.length} · 每个成就点都会计入余额`;

        const cardW = W - 64, gap = 12;
        const listTop = top - 254;
        const listBottom = -H / 2 + 34;
        // 列表区域单独垫一层更深的框，与页面渐变/网格形成第二层背景
        const listH = listTop - listBottom;
        mkCard(ov, 0, (listTop + listBottom) / 2, cardW + 36, listH + 20, {
            fill: '#08080A', stroke: '#3A2E1A', strokeWidth: 1, radius: 16,
            glow: '#C79A3E', glowAlpha: 20,
        });
        type Row = { kind: 'head'; group: AchvGroup; h: number }
            | { kind: 'item'; def: (typeof ACHV_DEFS)[number]; h: number };
        const rows: Row[] = [];
        for (const g of ACHV_GROUPS) {
            rows.push({ kind: 'head', group: g.key, h: 54 });
            for (const def of ACHV_DEFS.filter(d => d.group === g.key)) {
                rows.push({ kind: 'item', def, h: 116 });
            }
        }
        const contentH = rows.reduce((s, r) => s + r.h + gap, -gap) + 24;
        const list = this.scrollList(ov, 0, (listTop + listBottom) / 2, cardW + 20,
            listTop - listBottom, Math.max(contentH, 10));

        let cursor = contentH / 2 - 12;
        rows.forEach((row, ri) => {
            const y = cursor - row.h / 2;
            cursor -= row.h + gap;
            if (row.kind === 'head') {
                const g = ACHV_GROUPS.find(x => x.key === row.group)!;
                const listDefs = ACHV_DEFS.filter(d => d.group === row.group);
                const gDone = listDefs.filter(d => save.achvState[d.key]).length;
                const accent = ACHV_GROUP_COLOR[row.group] || '#C79A3E';
                const head = mkCard(list.content, 0, y, cardW, row.h, {
                    fill: SOLID_CARD_FILLS[ri % SOLID_CARD_FILLS.length], stroke: accent, strokeWidth: 1.2,
                    radius: 9, accent, glow: accent, glowAlpha: 28,
                });
                this.leftLabel(head, g.name, 21, accent, -cardW / 2 + 18, 8, 180, 26, true);
                mkLabel(head, `${gDone}/${listDefs.length}`, 15, '#C9B58E',
                    0, 8, cardW - 52, 22, { align: 'right', bold: true });
                // 分组小进度条：一眼看出该组完成比例
                const gw = 150;
                mkBar(head, cardW / 2 - 24 - gw / 2, -12, gw, 6,
                    listDefs.length ? gDone / listDefs.length : 0,
                    { from: '#4A2A10', to: accent, track: '#1A1712' });
                return;
            }
            const def = row.def;
            const got = !!save.achvState[def.key];
            const masked = !!def.hidden && !got;
            const accent = ACHV_GROUP_COLOR[def.group] || '#C79A3E';
            const card = mkCard(list.content, 0, y, cardW, row.h, {
                fill: SOLID_CARD_FILLS[ri % SOLID_CARD_FILLS.length],
                stroke: got ? '#FFC857' : '#3A3A40',
                strokeWidth: got ? 1.6 : 1,
                radius: 9,
                accent,
                glow: got ? '#FFC857' : undefined,
                glowAlpha: got ? 70 : 0,
            });
            this.leftLabel(card, masked ? '？？？' : def.name, 23,
                got ? UI.gold : UI.text, -cardW / 2 + 26, 33, cardW - 210, 32, true);
            mkLabel(card, `+${def.points} 点`, 18, got ? UI.gold : UI.muted,
                0, 33, cardW - 52, 26, { align: 'right', bold: true });
            this.leftLabel(card, masked ? '隐藏成就，达成后揭示' : def.desc, 17,
                masked ? UI.dim : UI.muted, -cardW / 2 + 26, -3, cardW - 52, 30);
            // 状态胶囊：已达成亮金 + 内发光，未达成灰暗，远距离也能一眼区分
            const pillW = 96, pillH = 26;
            const pill = mkRect(card, got ? '#3A2A0E' : '#1A1A1E',
                cardW / 2 - 24 - pillW / 2, -30, pillW, pillH, 255, 13,
                got ? '#FFD36B' : '#4A4A50', got ? 1.4 : 1);
            mkLabel(pill, got ? '已达成' : '未达成', 14, got ? '#FFE066' : '#A49A8C',
                0, 0, pillW - 6, pillH - 4, { bold: got });
        });
    }

    // ===== 成就兑换页：称号 / 皮肤 / 展示框占位 / 开局多一张卡 =====
    private buildAchvShopPage(ov: Node, topInfo: Label): void {
        const W = this.W, H = this.H, top = H / 2 - wxTopInset();
        topInfo.string = '兑换后立即生效 · 成就点不会过期';
        const cardW = W - 64;
        const listTop = top - 248;
        const listBottom = -H / 2 + 30;
        const listH = listTop - listBottom;
        const rowH = 132, gap = 14;
        const visibleItems = ACHV_SHOP.filter(item => !item.retired);
        const contentH = visibleItems.length * (rowH + gap) + 178;
        const list = this.scrollList(ov, 0, (listTop + listBottom) / 2, W, listH, contentH);
        list.content.setPosition(0, (listH - contentH) / 2, 0);
        const cy = (distanceFromTop: number) => contentH / 2 - distanceFromTop;
        const bind = (node: Node, cb: () => void) => this.tapInView(list.view, node, cb);

        visibleItems.forEach((item, i) => {
            const y = cy(12 + i * (rowH + gap) + rowH / 2);
            const owned = shopItemOwned(item);
            const equipped = item.kind === 'title' && save.titleKey === item.key;
            const accent = ACHV_KIND_COLOR[item.kind] || '#C79A3E';
            const card = mkCard(list.content, 0, y, cardW, rowH, {
                fill: '#17130F', topFill: owned ? '#251D11' : '#1C1814',
                stroke: owned ? '#8A6A2E' : (item.placeholder ? '#3A342D' : '#463B2E'),
                radius: 14, accent, shadow: false,
            });
            this.leftLabel(card, item.name, 23, owned ? UI.gold : UI.text,
                -cardW / 2 + 24, 38, cardW - 220, 32, true);
            this.leftLabel(card, item.desc, 17, item.placeholder ? UI.dim : UI.muted,
                -cardW / 2 + 24, 0, cardW - 48, 34);
            mkLabel(card, `${item.price} 点`, 19, owned ? UI.dim : UI.gold,
                0, 38, cardW - 48, 28, { align: 'right', bold: true });
            mkLabel(card, owned ? (equipped ? '已装备' : '已拥有') : (item.placeholder ? '未开放' : '未拥有'),
                16, owned ? UI.success : (item.placeholder ? '#A47B55' : UI.dim),
                0, 8, cardW - 48, 24, { align: 'right', bold: owned });

            const btnText = owned ? '已拥有' : (item.placeholder ? '查看说明' : '兑换');
            mkButton(card, btnText, cardW / 2 - 82, -38, () => {
                if (item.placeholder) {
                    this.toast('展示框系统尚未接入，不消耗成就点');
                    return;
                }
                const res = buyAchvItem(item);
                if (res === 'ok') this.toast(`兑换成功 · ${item.name}`);
                else if (res === 'poor') this.toast('成就点不足');
                else if (res === 'unavailable') this.toast('该条目尚未开放');
                else this.toast('已拥有');
                this.achvTab = 'shop';
                this.showAchievements();
            }, {
                variant: owned ? 'disabled' : item.placeholder ? 'ghost' : 'primary',
                width: 132, height: 50, fontSize: 19, enabled: !owned, bind,
            });
        });

        // 底部信息卡：说明成就点来源与占位规则
        const earned = ACHV_DEFS.reduce((s, d) => s + (save.achvState[d.key] ? d.points : 0), 0)
            + GD.STAGE_DEFS.reduce((s, d) => s + (save.stageProgress[String(d.id)]?.cleared ? d.firstAchv : 0), 0);
        const spent = ACHV_SHOP.reduce((s, it) => s + (save.achvOwned[it.key] ? it.price : 0), 0);
        const totalPoints = ACHV_DEFS.reduce((s, d) => s + d.points, 0)
            + GD.STAGE_DEFS.reduce((s, d) => s + d.firstAchv, 0);
        const infoY = cy(20 + visibleItems.length * (rowH + gap) + 70);
        const info = mkCard(list.content, 0, infoY, cardW, 140, {
            fill: '#12100D', stroke: '#4A3C24', radius: 14, shadow: false,
        });
        this.leftLabel(info, '成就点小计', 22, UI.gold, -cardW / 2 + 24, 44, 240, 30, true);
        mkLabel(info, `累计 ${earned} · 已兑换 ${spent} · 当前 ${save.achvPoints}`,
            18, UI.muted, 0, 12, cardW - 44, 28);
        mkBar(info, 0, -20, cardW - 64, 8, totalPoints > 0 ? earned / totalPoints : 0,
            { from: '#6E0000', to: '#D8AE58', glow: earned >= totalPoints && totalPoints > 0 });
        mkLabel(info, '成就自动入账且不重复发放；未开放条目不扣点',
            16, UI.dim, 0, -50, cardW - 40, 26, { wrap: false });
    }

    // ===== 武器：圣剑 / 战意矩阵 + 皮肤，共用战魂，整页滚动 =====
    private showMatrixGrowth(initialOffset = 0): void {
        const W = this.W, H = this.H, top = H / 2 - wxTopInset();
        const ov = this.openScreen('MatrixGrowth', () => this.showMenu(), { theme: UI_THEMES.skins });
        mkPageHeader(ov, '武器', top, () => this.showMenu(), '',
            { ornaments: false, divider: false, theme: UI_THEMES.skins });

        const viewTop = top - 176;
        const viewBottom = -H / 2 + 28;
        const cardW = W - 64;
        const skinCardH = 184, skinGap = 16, skinStartD = 850;
        const contentH = skinStartD + GD.SKINS.length * (skinCardH + skinGap) + 24;
        const list = this.scrollList(ov, 0, (viewTop + viewBottom) / 2, W,
            viewTop - viewBottom, contentH, initialOffset);
        const cy = (distanceFromTop: number): number => contentH / 2 - distanceFromTop;
        const bind = (node: Node, cb: () => void): void => this.tapInView(list.view, node, cb);

        mkResourceBadge(list.content, `战魂 ${GD.formatNum(save.skinFragments)}`,
            0, cy(32), 300, { icon: 'gem', color: '#E0C58D', fontSize: 19 });

        for (const kind of ['ult', 'rage'] as MatrixKind[]) {
            const def = MATRIX_DEFS[kind];
            const x = kind === 'ult' ? -174 : 174;
            this.mkMatrixDevice(list.content, x, cy(174), kind);
            mkLabel(list.content, kind === 'ult' ? '圣剑矩阵' : '战意矩阵', 22, def.color,
                x, cy(286), 260, 32, { bold: true, wrap: false });
        }

        const panelTopY = cy(326);
        const rowH = 74, rowGap = 10, panelH = 356;
        for (const kind of ['ult', 'rage'] as MatrixKind[]) {
            const def = MATRIX_DEFS[kind];
            const x = kind === 'ult' ? -174 : 174;
            mkCard(list.content, x, cy(504), 342, panelH, {
                fill: '#17130F', topFill: kind === 'ult' ? '#10222D' : '#2B1513',
                bottomFill: '#0B0B09', stroke: kind === 'ult' ? '#3E7895' : '#85463E',
                strokeWidth: 2, radius: 7, shadow: false,
            });
            def.stats.forEach((stat, i) => {
                const y = panelTopY - 26 - rowH / 2 - i * (rowH + rowGap);
                this.mkMatrixStatRow(list.content, kind, stat.key, x, y, 326, bind, () => {
                    this.showMatrixGrowth(list.getOffset());
                });
            });
        }
        mkLabel(list.content, '圣剑：冷却与减速控制　战意：持续期间强化输出',
            17, UI.muted, 0, cy(714), W - 60, 28, { wrap: false });
        mkLabel(list.content, '战魂可通过每 10 波宝箱与财宝商店获得',
            15, UI.dim, 0, cy(742), W - 60, 24, { wrap: false });

        mkLabel(list.content, '皮肤', 30, '#F2D99B', 0, cy(780), cardW, 36,
            { bold: true, wrap: false });
        mkLabel(list.content, '已拥有皮肤属性累计生效；选中皮肤决定外观',
            15, UI.muted, 0, cy(810), cardW, 24, { wrap: false });

        GD.SKINS.forEach((skin, i) => {
            const unlocked = save.skins.unlocked.indexOf(skin.key) >= 0;
            const selected = save.skins.selected === skin.key;
            const y = cy(skinStartD + i * (skinCardH + skinGap) + skinCardH / 2);
            const accent = selected ? '#F2D276' : unlocked ? '#7E765F' : '#4C4335';
            const card = mkCard(list.content, 0, y, cardW, skinCardH, {
                fill: '#15120E', topFill: selected ? '#332817' : '#211B15',
                bottomFill: '#0A0908', stroke: accent, strokeWidth: selected ? 2 : 1.3,
                radius: 10, glow: selected ? '#D8B76A' : undefined, glowAlpha: 28, shadow: false,
            });
            const portraitH = skinCardH - 18;
            const sf = this.sf(`skin/${skin.key}`);
            const portraitW = Math.min(142,
                portraitH * (sf && sf.rect.height > 0 ? sf.rect.width / sf.rect.height : 0.75));
            const portrait = mkSprite(card, sf, -cardW / 2 + 12 + portraitW / 2, 0, portraitW, portraitH);
            if (!unlocked) portrait.color = new Color(125, 125, 125, 255);

            const textX = -cardW / 2 + 166;
            this.leftLabel(card, skin.name, 24, selected ? '#FFE6A0' : unlocked ? UI.text : '#B4AA98',
                textX, 60, 230, 32, true);
            mkLabel(card, selected ? '使用中' : unlocked ? '已拥有' : '未解锁', 15,
                selected ? '#F2D276' : unlocked ? UI.success : UI.dim,
                cardW / 2 - 102, 60, 170, 24, { align: 'right', bold: true, wrap: false });
            this.leftLabel(card, skin.tagline, 16, unlocked ? UI.muted : UI.dim,
                textX, 29, 330, 26);
            GD.skinTraits(skin.key).slice(0, 2).forEach((trait, ti) => {
                this.leftLabel(card, `${trait.label} ${trait.value}`, 15,
                    unlocked ? trait.kind === 'def' ? '#83CFA2' : '#D6B875' : '#777064',
                    textX, 0 - ti * 27, 320, 24);
            });

            const actionW = 154, actionH = 50;
            const actionX = cardW / 2 - actionW / 2 - 20;
            const actionY = -skinCardH / 2 + 38;
            if (selected) {
                mkButton(card, '使用中', actionX, actionY, () => undefined,
                    { width: actionW, height: actionH, fontSize: 18, variant: 'disabled', bind });
            } else if (unlocked) {
                mkButton(card, '选择', actionX, actionY, () => {
                    if (!selectOwnedSkin(skin.key)) {
                        this.toast('请先解锁该皮肤');
                        return;
                    }
                    audioMgr.play('upgrade', 0.55, 120);
                    this.showMatrixGrowth(list.getOffset());
                }, { width: actionW, height: actionH, fontSize: 19, variant: 'secondary', bind });
            } else {
                mkButton(card, `解锁 ${skin.fragmentCost}`, actionX, actionY, () => {
                    const result = unlockSkinWithFragments(skin.key);
                    if (!result.ok) {
                        if (result.reason === 'poor') this.toast(`战魂不足 · 还需 ${result.shortage}`);
                        else if (result.reason === 'owned') this.toast('该皮肤已拥有');
                        else this.toast('当前无法解锁');
                        return;
                    }
                    audioMgr.play('reward', 0.75, 120);
                    this.toast(`已解锁皮肤 · ${skin.name}`);
                    this.showMatrixGrowth(list.getOffset());
                }, { width: actionW, height: actionH, fontSize: 18, variant: 'primary', bind });
            }
        });
        animateScreenIn(ov);
    }

    private mkMatrixDevice(parent: Node, x: number, y: number, kind: MatrixKind): void {
        const color = MATRIX_DEFS[kind].color;
        const n = mkNode(parent, `MatrixDevice_${kind}`, x, y, 190, 170);
        const g = n.addComponent(Graphics);
        g.fillColor = hex('#0B0D10', 230); g.ellipse(0, -58, 86, 25); g.fill();
        g.lineWidth = 3; g.strokeColor = hex(color, 170); g.ellipse(0, -58, 86, 25); g.stroke();
        g.fillColor = hex(color, 55); g.roundRect(-48, -48, 96, 92, 18); g.fill();
        g.lineWidth = 3; g.strokeColor = hex(color, 220); g.roundRect(-48, -48, 96, 92, 18); g.stroke();
        g.fillColor = hex('#111820', 240); g.circle(0, 36, 56); g.fill();
        g.lineWidth = 5; g.strokeColor = hex(color); g.circle(0, 36, 51); g.stroke();
        g.lineWidth = 2; g.circle(0, 36, 40); g.stroke();
        const fxSf = this.sf(`fx/default_${kind === 'ult' ? 'ultimate' : 'rage'}`);
        if (fxSf) {
            // 与局内技能按钮使用同一可见内容框，避免透明边让图标显得过小。
            const trim = kind === 'ult' ? [12, 4, 670, 660] : [0, 0, 448, 448];
            const [tx, ty, tw, th] = trim;
            const texW = fxSf.originalSize.width || (kind === 'ult' ? 704 : 448);
            const texH = fxSf.originalSize.height || (kind === 'ult' ? 704 : 448);
            const fit = 104 / Math.max(tw, th);
            const offX = (texW / 2 - (tx + tw / 2)) * fit;
            const offY = ((ty + th / 2) - texH / 2) * fit;
            const icon = mkSprite(n, fxSf, offX, 36 + offY, texW * fit, texH * fit);
            icon.color = Color.WHITE;
        } else {
            mkSigil(n, kind === 'ult' ? 'sword' : 'skull', 0, 36, 58, color, 245);
        }
        for (const sx of [-1, 1]) {
            g.fillColor = hex(color, 190); g.circle(sx * 38, -3, 5); g.fill();
        }
    }

    private mkMatrixStatRow(parent: Node, kind: MatrixKind, key: MatrixStatKey,
        x: number, y: number, w: number,
        bind?: (node: Node, cb: () => void) => void, onUpgraded?: () => void): void {
        const def = MATRIX_DEFS[kind];
        const stat = def.stats.find(s => s.key === key)!;
        const lv = getMatrixStatLevel(kind, key);
        const cost = getMatrixUpgradeCost(kind, key);
        mkCard(parent, x, y, w, 74, {
            fill: '#0D0B09', topFill: '#211A16', stroke: '#493D32',
            strokeWidth: 1.2, radius: 6, shadow: false,
        });
        const iconKind: SigilKind = key === 'attack' ? 'sword'
            : key === 'haste' ? (kind === 'ult' ? 'bolt' : 'arrow')
                : key === 'slow' || key === 'duration' ? 'shield'
                    : key === 'critRate' ? 'arrow' : 'skull';
        mkSigil(parent, iconKind, x - w / 2 + 28, y + 3, 28, def.color, 235);
        mkLabel(parent, stat.name, 17, UI.text, x - w / 2 + 76, y + 15, 60, 24,
            { align: 'left', bold: true, wrap: false });
        mkLabel(parent, `Lv.${lv}`, 12, lv > 0 ? def.color : UI.dim,
            x - w / 2 + 132, y + 15, 54, 22, { bold: true, wrap: false });
        mkLabel(parent, matrixStatValue(kind, key, lv), 13, UI.muted,
            x - w / 2 + 76, y - 14, 112, 22, { align: 'left', wrap: false });
        mkRect(parent, '#08090A', x + 34, y, 82, 38, 255, 5, '#3B332A', 1);
        mkLabel(parent, cost === null ? '已满' : GD.formatNum(cost), cost === null ? 12 : 16,
            cost === null ? UI.dim : '#F2E7D3', x + 34, y, 76, 30,
            { bold: true, wrap: false });
        const plus = mkCard(parent, x + w / 2 - 29, y, 44, 44, {
            fill: cost === null ? '#24231F' : '#3E8C70',
            topFill: cost === null ? '#34322C' : '#6DBB96',
            stroke: cost === null ? '#5A554B' : '#9BDDC0',
            radius: 6, shadow: false,
        });
        mkLabel(plus, cost === null ? '—' : '+', 28, cost === null ? '#827B70' : '#F2FFF6',
            0, 1, 34, 36, { bold: true, wrap: false });
        if (cost !== null) {
            const upgrade = (): void => {
                const result = upgradeMatrixStat(kind, key);
                if (!result.ok) {
                    if (result.reason === 'poor') this.toast(`${def.fragmentName}不足 · 还需 ${result.shortage}`);
                    else if (result.reason === 'max') this.toast(`${stat.name}已满级`);
                    return;
                }
                audioMgr.play('upgrade', 0.7, 120);
                if (onUpgraded) onUpgraded();
                else this.showMatrixGrowth();
            };
            if (bind) bind(plus, upgrade);
            else tap(plus, upgrade);
        }
    }

    private buildStageResult(r: BattleResult, s: StageSettlement): void {
        const stage = r.stage!;
        const def = GD.getStageDef(stage.id)!;
        const W = this.W, H = this.H, top = H / 2;
        if (this.resultRoot && this.resultRoot.isValid) this.resultRoot.destroy();
        const root = mkNode(this.root!, 'StageResult', 0, 0, W, H);
        this.resultRoot = root;
        coverSprite(root, this.sf('bg/result'), W, H);
        mkRect(root, '#080706', 0, 0, W, H, 196);
        const won = stage.won;
        const compact = H < 760;
        mkChip(root, `第 ${def.chapter} 章 · 第 ${def.stageInChapter} 关`, 0, top - 54, 236,
            { color: UI.muted, fill: '#17130F', h: 36, fontSize: 17 });
        mkSigil(root, won ? 'crown' : 'skull', 0, top - (compact ? 82 : 94), compact ? 42 : 50,
            won ? UI.gold : UI.danger, 230);
        mkLabel(root, won ? '关卡胜利' : '挑战失败', compact ? 42 : 48, won ? UI.gold : UI.danger,
            0, top - (compact ? 132 : 150), W - 60, 64, { bold: true, wrap: false });
        mkDivider(root, 0, top - (compact ? 166 : 184), 250, won ? UI.goldDeep : '#6E3E35');
        const reason = won ? (def.bossKey ? '章末首领已击破' : '固定波次已清空')
            : stage.reason === 'timeout' ? '时间耗尽' : stage.reason === 'quit' ? '主动退出' : '战斗阵亡';
        mkLabel(root, reason, 23, won ? UI.success : '#F0A092', 0, top - (compact ? 190 : 210),
            W - 70, 34, { bold: true, wrap: false });

        // 三个战绩摘要格：波次、用时和关卡编号。
        const statY = top - (compact ? 246 : 282);
        const statW = (W - 80) / 3;
        const statH = compact ? 82 : 94;
        const stats = [
            { label: '到达波次', value: `${stage.wave}/${stage.totalWaves}` },
            { label: '本次用时', value: GD.formatTime(r.timeSec) },
            { label: '所属关卡', value: `第 ${def.id} 关` },
        ];
        stats.forEach((it, i) => {
            const x = -W / 2 + 40 + statW * (i + 0.5);
            mkCard(root, x, statY, statW - 10, statH, { fill: '#12100D', stroke: '#3D3327', radius: 12, shadow: false });
            mkLabel(root, it.label, 16, UI.muted, x, statY + statH / 2 - 25, statW - 18, 24);
            mkLabel(root, it.value, 24, UI.text, x, statY - 13, statW - 18, 34, { bold: true, wrap: false });
        });

        const cardW = W - 64;
        const cardH = compact ? 264 : 286;
        const cardY = statY - statH / 2 - (compact ? 12 : 18) - cardH / 2;
        const card = mkCard(root, 0, cardY, cardW, cardH, {
            fill: '#15110D', topFill: '#21180F', stroke: won ? '#7D642F' : '#653D34', radius: 16,
        });
        const rewardTitle = won
            ? `${s.firstClear ? '首通奖励' : '重复奖励'}  +${GD.formatNum(s.gold, true)} 军资`
            : s.refund > 0 ? `失败返还  +${GD.formatNum(s.refund, true)}` : '挑战失败';
        mkLabel(card, rewardTitle, 27, UI.gold, 0, cardH / 2 - 38, cardW - 48, 42,
            { bold: true, wrap: false });
        mkLabel(card, won
            ? (s.firstClear ? `首通成就点 +${s.achv}` : '首通成就点已领取')
            : s.refund > 0
                ? '旧门票返还 30%；局内军资仍按累计数量转军资'
                : '局内军资仍按累计数量转军资',
            18, UI.muted, 0, cardH / 2 - 70, cardW - 44, 28, { wrap: false });
        const dividerY = cardH / 2 - 96;
        mkRect(card, '#4A3A27', 0, dividerY, cardW - 52, 1, 180);
        const rows = [
            { label: '击杀 / 精英', value: `${GD.formatNum(r.kills)} / ${GD.formatNum(r.eliteKills)}` },
            { label: s.paid > 0 ? '旧门票消耗' : '出征体力', value: s.paid > 0 ? `-${GD.formatNum(s.paid, true)}` : `-${STAMINA_COST_PER_RUN}` },
            { label: '局内军资', value: `+${GD.formatNum(s.runGold, true)} 军资`, color: UI.gold },
            { label: '通关财宝', value: won ? `+${s.treasure}` : '0', color: '#79BFE4' },
            { label: '军资净变化', value: `${s.net >= 0 ? '+' : ''}${GD.formatNum(s.net, true)}`, color: s.net >= 0 ? UI.success : UI.danger },
            { label: '当前军资', value: GD.formatNum(save.totalGold, true), color: UI.gold },
        ];
        const firstRowY = dividerY - 25;
        rows.forEach((row, i) => {
            const y = firstRowY - i * 25;
            mkLabel(card, row.label, 18, UI.muted, -cardW / 2 + 28 + 100, y, 200, 28, { align: 'left' });
            mkLabel(card, row.value, 20, row.color || UI.text, 0, y, cardW - 56, 28,
                { align: 'right', bold: true, wrap: false });
        });

        // 底部操作按数量排列，最多两个主操作 + 返回，避免固定坐标在矮屏重叠
        const backH = 58;
        const backY = -H / 2 + 38;
        mkButton(root, '返回选关', 0, backY, () => this.showStageSelect(def.chapter),
            { variant: 'ghost', width: 280, height: backH, fontSize: 21 });
        const actions: { text: string; primary: boolean; cb: () => void }[] = [];
        if (won && def.id < 100) actions.push({ text: '下一关', primary: true, cb: () => this.startStage(def.id + 1) });
        actions.push({ text: won ? '重打本关' : '重试本关', primary: !won || def.id === 100, cb: () => this.startStage(def.id) });
        const btnH = compact ? 70 : 78;
        const gap = 14;
        const actionY = backY + backH / 2 + 16 + btnH / 2;
        if (actions.length === 2) {
            const bw = (W - 64 - gap) / 2;
            actions.forEach((a, i) => {
                const x = (i === 0 ? -1 : 1) * (bw + gap) / 2;
                mkButton(root, a.text, x, actionY, a.cb,
                    { variant: a.primary ? 'primary' : 'secondary', width: bw, height: btnH, fontSize: 25 });
            });
        } else {
            mkButton(root, actions[0].text, 0, actionY, actions[0].cb,
                { variant: 'primary', width: W - 64, height: btnH, fontSize: 26 });
        }
        if (won && def.id === 100) {
            mkLabel(root, '十章全通 · 荒原已记下你的名字', 20, UI.gold, 0, actionY + 62, W - 60, 30);
        }
        animateScreenIn(root);
    }

    // ===== 结算 =====
    private showResult(r: BattleResult): void {
        const battle = this.battle;
        this.battle = null;
        if (r.stage) {
            const settled = settleStageAttempt(r.stage.attemptId, r.stage.won, r.timeSec, r.stage.wave, r.gold);
            if (settled) {
                submitRun({
                    kills: Math.floor(r.kills || 0), diff: Math.floor(r.diff || 0),
                    timeSec: r.timeSec || 0, speed: 1,
                    stage: currentStageProgress().stage, wave: currentStageProgress().wave,
                    power: currentPowerScore(),
                });
            }
            setTimeout(() => {
                if (battle) battle.destroy();
                if (this.menuRoot && this.menuRoot.isValid) this.menuRoot.destroy();
                this.menuRoot = null;
                if (settled) this.buildStageResult(r, settled);
                else {
                    this.showStageSelect(Math.floor((r.stage!.id - 1) / 10) + 1);
                    this.toast('该关卡账目已结算，未重复发放奖励');
                }
            }, 350);
            return;
        }
        // 无尽模式已移除；非关卡结果只返回主界面，不再创建旧无尽结算或续战入口。
        if (battle) battle.destroy();
        this.showMenu();
    }
}

// touched 18:31:14
