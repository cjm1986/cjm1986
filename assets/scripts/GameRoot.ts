import {
    _decorator, AssetManager, BlockInputEvents, Color, Component, EffectAsset, EventTouch, Graphics, ImageAsset, Label, Mask,
    Material, Node, ResolutionPolicy, Sprite, SpriteFrame, Texture2D, UITransform, Vec3, Vec4,
    assetManager, director, game, resources, view,
} from 'cc';
import * as GD from './GameData';
import {
    STAGE_REWARDS, claimAllStageRewards, claimStageReward,
    getStageRewardProgress, getClaimableStageCount, getStageRewardSummary,
} from './Achievements';
import {
    save, loadSave, persist, writeManualSave,
    readSaveHistory, restoreSaveHistory,
    readManualSave,
    consumeNicknameResetNotice,
    beginStageAttempt, settleStageAttempt, isStageUnlocked, getStageProgress,
    beginDungeonAttempt, settleDungeonAttempt, getDungeonDailyStatus, isDungeonUnlocked,
    TEST_ALL_SKILL_DUNGEONS_OPEN, getDungeonProgress, DungeonSettlement,
    recoverStamina, spendStaminaForRun, staminaRecoverRemainSec,
    setSaveNoticeHandler, hasPendingAttempt, abandonPendingAttempt,
    rollbackStageAttempt, rollbackDungeonAttempt, refundStaminaForRun,
    STAMINA_MAX, STAMINA_COST_PER_RUN, TREASURE_FIRST_CLEAR, TREASURE_REPEAT_CLEAR,
    StageSettlement, getAccountStatLevel, getAccountStatUpgradeCost,
    upgradeAccountLevel, upgradeAccountStat, clearLocalGameData,
    getPetLevel, getPetCopies, getPetUpgradeCost, upgradePet,
    getSkillLevel, getSkillCopies, getTotalSkillCopies, getSkillUpgradeCost, upgradeSkill, recordCardsBest,
    drawPetSkillGacha,
    GACHA_SINGLE_COST, GACHA_TEN_COST, GachaDrawResult,
    GACHA_FREE_MAX, getGachaFreeStatus,
    getMatrixStatLevel, getMatrixUpgradeCost, upgradeMatrixStat,
    unlockSkinWithFragments, selectOwnedSkin,
    getIdleStatus, claimIdleReward, getDailySignStatus, claimDailySign,
    getSignReward, SignReward,
    getShopStatus, buyShopItem, refreshShopStock, shopRefreshRemainMs, ShopItemStatus,
} from './SaveData';
import { shopDiscountText, ShopCategory } from './Shop';
import {
    showRewardedAd, REWARDED_AD_UNIT_GROWTH,
    isLocalGrowthAdMock, showLocalGrowthAdMock,
} from './Ads';
import {
    PET_DEFS, PET_MAX_LV, PET_SLOT_COUNT, PET_TYPE_NAMES,
    petCombatDef, petCombatStats, petCombatSkillText, petPassiveText, petSkillProfile,
    sortedPetDefs, petStrength, PET_RARITY_COLORS, PetRarity,
} from './Pets';
import { SKILL_DEFS, skillEffectText } from './Skills';
import { IDLE_CAP_MS, IDLE_EFFICIENCY } from './IdleGrowth';
import {
    ACCOUNT_LEVEL_MAX, ACCOUNT_STAT_DEFS, ACCOUNT_PANEL, AccountStatKey,
    accountLevelCost, accountStatValue, accountTitle, accountCoinsPerSecond,
} from './AccountGrowth';
import { MATRIX_DEFS, MatrixKind, MatrixStatKey, matrixStatValue } from './MatrixGrowth';
import { Battle, BattleResult, ULT_ICON_TRIM, RAGE_ICON_TRIM } from './Battle';
import { audioMgr } from './AudioMgr';
import { canShare, shareAppMessage, enableShareTimeline, resultShareText } from './WxShare';
import { fetchLeaderboard, submitRun, LBData, deleteMyLeaderboard, setCloudEnabled, syncLeaderboardIdentity, setLeaderboardNoticeHandler, currentStageScore, currentStageProgress, currentPowerScore, getLeaderboardPlayerId } from './LeaderboardService';
import {
    UI, UI_THEMES, UITheme, animateScreenIn, coverSprite, drawBackdrop, innerPortrait, mkBar, mkButton, mkCard, mkChip,
    mkDivider, mkEmptyState, mkLabel, mkNode, mkPageHeader, mkRect, mkResourceBadge, mkSigil,
    mkSprite, mkSkillIcon, mkStatIcon, SKILL_ICON_SIZE, SkillIconSize, mkTab, panelPath, setOpacity, tap, wxTopInset, SigilKind,
    ICON_SIGIL, ICON_SIZE, mkIcon, IconKey, mkBottomReturnButton, BOTTOM_RETURN_BAR_HEIGHT,
    mkScrim, TYPE, CUT, METAL, CHAIN, STATE,
    uiHex,
} from './UIKit';

const { ccclass } = _decorator;

// 游戏版本号：只用于日志/调试标识，不再是易过期的构建日期
const GAME_VERSION = 'v1.0.0';
const K = 1.85;
const SKIN_FILE: Record<string, string> = {
    default: 'skin_oathburn',
    gapblade: 'skin_gapblade',
    stormtongue: 'skin_stormtongue',
    bloodbind: 'skin_bloodbind',
    ashcrown: 'skin_ashcrown',
};
// 宠物/技能图鉴共用四列窄卡：卡片本身放关键状态，完整说明放详情浮层。
const COLLECTION_CARD_W = 158;
const COLLECTION_CARD_H = 190;
const COLLECTION_ROW_H = 208;
const COLLECTION_TOP_PAD = 14;
const COLLECTION_BOTTOM_PAD = 18;
const STAT_ICONS: Record<AccountStatKey, SigilKind> = {
    attack: ICON_SIGIL.attack, hp: ICON_SIGIL.hp, haste: ICON_SIGIL.haste,
    lifesteal: ICON_SIGIL.lifesteal, critRate: ICON_SIGIL.critRate, critDamage: ICON_SIGIL.critDamage,
};
// 局内卡图鉴与三选一共用图标映射。
const BATTLE_CARD_ICONS: Record<string, SigilKind> = {
    holySwordCd: 'sword', rageExtend: 'crown',
    blades: 'sword', bladeHaste: 'bolt', volley: 'arrow',
    pierce: 'sword', width: 'arrow', pierceMastery: 'arrow',
    crit: 'skull', lifesteal: 'gem', execute: 'skull',
    energy: 'bolt', warcry: 'crown', chargeCore: 'gem',
    slow: 'gem', range: 'arrow', frostBounce: 'arrow',
};
// 技能图标统一预载：六项特训 + 局内卡，并保留已下架旧卡的兼容资源。
const SKILL_ART_KEYS = [
    'attack', 'hp', 'haste', 'lifesteal', 'critRate', 'critDamage',
    'blades', 'bladeHaste', 'volley', 'pierce', 'width', 'pierceMastery',
    'crit', 'cardLifesteal', 'execute', 'energy', 'warcry', 'chargeCore',
    'holySwordCd', 'rageExtend', 'slow', 'range', 'frostBounce',
] as const;
interface CollectionEntry {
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

// 昵称由预设词池随机生成（前缀+主体 / 主体+后缀），不再接受自由文本输入。
// 生成结果仍会走本地敏感词/同音过滤与云端 msgSecCheck 兜底。

// 通关奖励配置与领取规则统一由 Achievements.ts 提供。

// 列表卡片共用固定纯色，不用顶部渐变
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
    private heroMat: Material | null = null;
    private fxEffect: EffectAsset | null = null;
    private toastNode: Node | null = null;
    private wxProfileButton: any = null;
    private wxProfileTapHandler: ((res: any) => void) | null = null;
    private wxProfileRefresh: (() => void) | null = null;
    private wxProfileAlignClock = 0;
    private wxPrivacyResolvers: Array<(res: any) => void> = [];
    private wxPrivacyRoot: Node | null = null;
    private avatarFrameCache = new Map<string, SpriteFrame>();
    private avatarLoading = new Map<string, Promise<SpriteFrame>>();
    private avatarFailed = new Set<string>();
    // 读档修复/云端校验后的提示，等主界面建好再弹
    private pendingNotice = '';
    private lbPeriod = 'all';
    private lbKind: 'stage' | 'power' = 'stage';
    // 主界面手动切换后的关卡；null 表示按当前进度推荐下一关。
    private menuStageId: number | null = null;
    // 开局连点锁
    private stageStarting = false;
    // 成长页同一关的激励广告领取锁，防止广告回调前重复点击。
    private growthAdStage: number | null = null;
    private shopCountdownTick: (() => void) | null = null;
    private gachaCountdownTick: (() => void) | null = null;
    private menuIdleTick: (() => void) | null = null;
    private shopCategory: ShopCategory = 'supply';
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

        // 存档异常（损坏回滚/空间不足）先注册提示通道，再读档，避免启动期提示丢失
        setSaveNoticeHandler(msg => this.notifyUser(msg));
        loadSave();
        this.registerWxPrivacyHandler();
        // 朋友圈分享：启动时注册一次，文案带上当前关卡进度
        enableShareTimeline(() => ({
            title: `碎链者 · 我已推进到第 ${Math.max(1, save.stageProgress && Object.keys(save.stageProgress).length)} 关，来挑战我`,
            query: 'from=timeline',
        }));
        console.log(`[res] build ${GAME_VERSION}`);
        const nickNotice = consumeNicknameResetNotice();
        if (nickNotice) this.pendingNotice = this.pendingNotice ? `${this.pendingNotice}；${nickNotice}` : nickNotice;
        // 上传被内容安全拦截时，在结算页或主界面给出可见提示
        setLeaderboardNoticeHandler(msg => this.notifyUser(msg));
        // 音频：常驻单例 + 资源包异步加载，H5 首次交互后才真正播放
        audioMgr.init();
        audioMgr.loadAll().then(() => audioMgr.applyFromSave());

        this.root = mkNode(this.node, 'Root', 0, 0, this.W, this.H);
        const loadingBg = mkRect(this.root, '#0B0707', 0, 0, this.W, this.H, 255);
        const loading = mkLabel(this.root, '加载中…', 28, '#FFC857', 0, 0, 400, 60);

        this.loadAssets().then(() => {
            if (loadingBg.isValid) loadingBg.destroy();
            if (loading.node.isValid) loading.node.destroy();
            this.showStartupNotice();
        });
    }

    update(dt: number): void {
        if (this.battle) this.battle.update(dt);
        // 原生按钮不属于 Cocos 节点，屏幕旋转/适配变化后定时重新对齐。
        if (this.wxProfileButton && this.wxProfileRefresh) {
            this.wxProfileAlignClock += dt;
            if (this.wxProfileAlignClock >= 0.2) {
                this.wxProfileAlignClock = 0;
                this.wxProfileRefresh();
            }
        }
    }

    onDestroy(): void {
        this.destroyWxProfileButton();
        this.wxPrivacyResolvers.length = 0;
        this.wxPrivacyRoot = null;
    }

    // ===== 资源 =====
    private artPaths(): Record<string, string> {
        const map: Record<string, string> = {
            'bg/result': 'tex/bg/result_bg',
            'bg/result_dawn': 'tex/bg/result_dawn',
            'bg/growth_moonlight': 'tex/bg/growth_moonlight',
            'bg/pets_sanctuary': 'tex/bg/pets_sanctuary',
            'bg/skills_sanctum': 'tex/bg/skills_sanctum',
            'bg/dungeon_abyss': 'tex/bg/dungeon_abyss',
            'bg/sortie_warcamp': 'tex/bg/sortie_warcamp',
            'bg/gacha_vault': 'tex/bg/gacha_vault',
            'bg/weapon_shrine': 'tex/bg/weapon_shrine',
            'bg/ranking_hall': 'tex/bg/ranking_hall',
            'bg/rewards_chamber': 'tex/bg/rewards_chamber',
            'bg/settings_study': 'tex/bg/settings_study',
            'bg/mail_courier': 'tex/bg/mail_courier',
            'bg/main_blood': 'tex/bg/main_bg_bloodbind',
            'bg/battle': 'tex/bg/main_battle_bg',
            'bg/battle_cold': 'tex/bg/main_battle_bg_cold',
            'bg/battle_toxic': 'tex/bg/main_battle_bg_toxic',
            'bg/battle_blood': 'tex/bg/main_battle_bg_blood',
            'bg/battle_gold': 'tex/bg/main_battle_bg_gold',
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
            'atlas/mob_golem': 'tex/atlas/mob_golem_walk_4dir',
            'atlas/mob_dragon': 'tex/atlas/mob_dragon_walk_4dir',
            'atlas/mob_nethermaw': 'tex/atlas/mob_nethermaw_walk_4dir',
            'atlas/oathburn': 'tex/atlas/atlas_oathburn',
        };
        const skins = ['default', 'gapblade', 'stormtongue', 'bloodbind', 'ashcrown'];
        for (const s of skins) {
            map[`skin/${s}`] = `tex/skin/${SKIN_FILE[s]}`;
            map[`fx/${s}_slash`] = GD.skinFxPath(s, 'slash');
            map[`fx/${s}_rage`] = GD.skinFxPath(s, 'rage');
            map[`fx/${s}_ultimate`] = GD.skinFxPath(s, 'ultimate');
        }
        for (const k of ['gapblade', 'stormtongue', 'bloodbind', 'ashcrown']) {
            map[`atlas/${k}`] = `tex/atlas/atlas_${k}`;
        }
        for (const pet of PET_DEFS) {
            if (pet.portrait) map[`pet/${pet.key}`] = `tex/pets/${pet.key}`;
        }
        for (const key of ['huilu', 'xinghuo', 'leier']) {
            map[`pet/battle_${key}`] = `tex/pets/battle_${key}`;
        }
        for (const key of SKILL_ART_KEYS) {
            map[`skill/${key}`] = `tex/skills/${key}`;
        }
        // 新版技能图标：按设计编号存放，加载键仍用卡 key（缺失时回退旧图）
        for (const key of Object.keys(GD.CARD_ART_V2)) {
            map[`skillv2/${key}`] = `tex/skills/v2/${GD.CARD_ART_V2[key]}`;
        }
        // 主界面废土风立体图标：单张透明 PNG，缺失时自动回退到线性纹章。
        for (const k of ['rank', 'achievement', 'mail', 'shop', 'gacha',
            'growth', 'signin7', 'idle', 'skills', 'battle',
            'skins', 'dungeon', 'gold', 'stamina', 'treasure', 'soul', 'chest', 'relic', 'pet']) {
            map[`mainicon/${k}`] = `tex/ui/icons/${k}`;
        }
        // 属性栏沿用原版透明剪影图标，保持原有观感。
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

    // 技能图标：优先新图（tex/skills/v2），缺失时回退旧图，再没有就由调用方画纹章。
    private skillArt(key: string): SpriteFrame | null {
        return this.sf(`skillv2/${key}`) || this.sf(`skill/${GD.cardArtKey(key)}`) || null;
    }

    // 主界面立体图标；未加载时返回空，由调用方保留程序化纹章。
    private mkMainArtIcon(parent: Node, key: string, x: number, y: number,
        w: number, h = w): Sprite | null {
        const sf = this.sf(`mainicon/${key}`);
        if (!sf) return null;
        return mkSprite(parent, sf, x, y, w, h);
    }

    // 战魂原图为竖形；统一按目标高度等比缩放，避免各页面拉伸或显大。
    private mkSoulIcon(parent: Node, x: number, y: number, h: number): Sprite | null {
        const sf = this.sf('mainicon/soul');
        if (!sf) return null;
        const rect = sf.rect;
        const ratio = rect.width > 0 && rect.height > 0 ? rect.width / rect.height : 0.8;
        return mkSprite(parent, sf, x, y, h * ratio, h);
    }

    // ===== 主界面 =====
    private destroyWxProfileButton(): void {
        const btn = this.wxProfileButton;
        const handler = this.wxProfileTapHandler;
        this.wxProfileButton = null;
        this.wxProfileTapHandler = null;
        this.wxProfileRefresh = null;
        if (!btn) return;
        try {
            if (handler && typeof btn.offTap === 'function') btn.offTap(handler);
            else if (typeof btn.offTap === 'function') btn.offTap();
            if (typeof btn.destroy === 'function') btn.destroy();
        } catch { /* 微信页面已销毁时无需重复释放 */ }
    }

    // 只处理头像昵称授权；不调用 wx.login，不读取 openid、手机号、位置或加密数据。
    private mountWxProfileButton(anchor: Node, size: number, onAuthorized: () => void): void {
        this.destroyWxProfileButton();
        // 已保存昵称也保留头像入口：旧版可能因域名过滤没有保存头像地址。
        const wx = (globalThis as any).wx;
        if (!wx || typeof wx.createUserInfoButton !== 'function') return;

        const initialRect = this.wxNodeRect(anchor, size, size);
        if (!initialRect) return;
        const buttonStyle = (rect: { left: number; top: number; width: number; height: number }) => ({
            left: rect.left, top: rect.top, width: rect.width, height: rect.height,
            backgroundColor: 'rgba(0,0,0,0)',
            color: '#000000',
            textAlign: 'center',
            fontSize: 1,
            lineHeight: rect.height,
            borderRadius: 10,
        });
        let btn: any;
        try {
            btn = wx.createUserInfoButton({
                type: 'text',
                text: '',
                withCredentials: false,
                lang: 'zh_CN',
                style: buttonStyle(initialRect),
            });
        } catch (e) {
            console.warn('[wx-profile] createUserInfoButton failed', e);
            return;
        }
        this.wxProfileButton = btn;
        let lastRect = '';
        this.wxProfileRefresh = () => {
            if (!this.wxProfileButton || this.wxProfileButton !== btn || !anchor.isValid) return;
            if (this.wxPrivacyRoot && this.wxPrivacyRoot.isValid) {
                if (typeof btn.hide === 'function') btn.hide();
                return;
            }
            try {
                const rect = this.wxNodeRect(anchor, size, size);
                if (!rect) {
                    if (typeof btn.hide === 'function') btn.hide();
                    return;
                }
                const key = `${rect.left},${rect.top},${rect.width},${rect.height}`;
                if (key === lastRect) return;
                lastRect = key;
                btn.style = buttonStyle(rect);
                if (typeof btn.show === 'function') btn.show();
            } catch (e) {
                console.warn('[wx-profile] align button failed', e);
            }
        };
        const handler = (res: any) => {
            console.info('[wx-profile] tap result', {
                errMsg: res && res.errMsg,
                errno: res && res.errno,
                hasUserInfo: !!(res && res.userInfo),
                avatarHost: (String(res && res.userInfo && res.userInfo.avatarUrl || '')
                    .match(/^https:\/\/([^/]+)/) || ['', ''])[1],
            });
            this.applyWxProfileResult(res, onAuthorized);
        };
        this.wxProfileTapHandler = handler;
        btn.onTap(handler);
        this.wxProfileRefresh();
    }

    // Cocos 世界坐标（左下原点、物理像素）换算为微信原生控件的逻辑像素（左上原点）。
    private wxNodeRect(node: Node, w: number, h: number):
        { left: number; top: number; width: number; height: number } | null {
        const wx = (globalThis as any).wx;
        if (!wx) return null;
        const info = typeof wx.getWindowInfo === 'function' ? wx.getWindowInfo() : wx.getSystemInfoSync();
        const windowW = Math.max(1, Number(info && info.windowWidth) || 0);
        const windowH = Math.max(1, Number(info && info.windowHeight) || 0);
        const dpr = Math.max(1, Number(info && info.pixelRatio) || 1);
        const scaleX = Math.max(0.0001, view.getScaleX());
        const scaleY = Math.max(0.0001, view.getScaleY());
        const viewport = view.getViewportRect();
        const world = node.getWorldPosition();
        // GameRoot 挂在 Canvas 上；Canvas 世界原点是屏幕中心，会随适配改变。
        const canvasWorld = this.node.getWorldPosition();
        const centerX = (viewport.x + (world.x - canvasWorld.x + this.W / 2) * scaleX) / dpr;
        const centerBottomY = (viewport.y + (world.y - canvasWorld.y + this.H / 2) * scaleY) / dpr;
        const width = Math.max(1, w * scaleX / dpr);
        const height = Math.max(1, h * scaleY / dpr);
        const left = centerX - width / 2;
        const top = windowH - centerBottomY - height / 2;
        if (!Number.isFinite(left) || !Number.isFinite(top)) return null;
        // 完全离开窗口时不保留可点击的隐藏区域。
        if (left + width < 0 || top + height < 0 || left > windowW || top > windowH) return null;
        return { left, top, width, height };
    }

    private applyWxProfileResult(res: any, onAuthorized: () => void): void {
        const info = res && res.userInfo;
        const errMsg = String(res && res.errMsg || '');
        if (!info && (!errMsg || errMsg.indexOf(':ok') < 0)) {
            const errno = Number(res && res.errno) || 0;
            console.warn('[wx-profile] authorization failed', errno, errMsg);
            if (errno === 104 || errMsg.indexOf('privacy permission') >= 0) {
                this.toast('请先同意隐私保护指引后再授权头像昵称');
            } else if (errno === 112 || errno === 1025 || errno === 1026
                || errMsg.indexOf('privacy') >= 0) {
                this.toast('请在微信公众平台隐私指引中声明头像、昵称');
            } else if (errMsg.indexOf('deny') >= 0 || errMsg.indexOf('cancel') >= 0) {
                this.toast('你已取消微信授权，仍可本地游玩');
            } else {
                this.toast('未完成微信授权，请稍后重试');
            }
            return;
        }
        const name = String(info && info.nickName || '')
            .replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 12);
        if (!name) {
            this.toast('未获取到微信昵称，请确认微信资料后重试');
            return;
        }
        const avatar = String(info.avatarUrl || '');
        const avatarValid = /^https:\/\/(?:thirdwx|wx)\.qlogo\.cn\//.test(avatar);
        save.nickname = name;
        save.nicknameSource = 'wechat';
        save.wxAvatarUrl = avatarValid ? avatar : '';
        persist();
        if (save.privacyConsent === 'agreed') syncLeaderboardIdentity();
        this.destroyWxProfileButton();
        onAuthorized();
        if (avatarValid) this.toast('昵称已保存，正在加载微信头像');
        else {
            console.warn('[wx-profile] avatar URL rejected', avatar);
            this.toast('微信昵称已保存，但未取得有效头像地址');
        }
    }

    private registerWxPrivacyHandler(): void {
        const wx = (globalThis as any).wx;
        if (!wx || typeof wx.onNeedPrivacyAuthorization !== 'function') return;
        try {
            wx.onNeedPrivacyAuthorization((resolve: (res: any) => void) => {
                if (typeof resolve !== 'function') return;
                this.wxPrivacyResolvers.push(resolve);
                if (this.wxPrivacyRoot && this.wxPrivacyRoot.isValid) return;
                this.showWxPrivacyConsent();
            });
        } catch (e) {
            console.warn('[wx-privacy] register failed', e);
        }
    }

    private showWxPrivacyConsent(): void {
        const W = this.W, H = this.H;
        const root = mkNode(this.root!, 'WxPrivacyConsent', 0, 0, W, H);
        root.addComponent(BlockInputEvents);
        drawBackdrop(root, W, H, { accent: '#E07850', hatch: true });
        mkCard(root, 0, 30, W - 90, 580, {
            fill: '#170E0D', topFill: '#2A1512', bottomFill: '#0B0707',
            stroke: '#9D5A45', strokeWidth: 2, radius: 16, glow: '#E07850', glowAlpha: 30,
        });
        mkLabel(root, '微 信 隐 私 保 护 提 示', 29, '#FFC857', 0, 250, W - 170, 46, { bold: true });
        mkDivider(root, 0, 212, 300);
        mkLabel(root,
            '授权微信头像与昵称前，请阅读并同意《用户隐私保护指引》。\n\n拒绝不影响正常游戏；你仍可使用本地档案和个人战绩。',
            21, '#E8DCC8', 0, 96, W - 200, 220, { lineHeight: 36 });
        const wx = (globalThis as any).wx;
        if (wx && typeof wx.openPrivacyContract === 'function') {
            const link = mkLabel(root, '查看《用户隐私保护指引》', 19, '#79BFE4', 0, -34, 360, 36);
            tap(link.node, () => {
                try { wx.openPrivacyContract({ fail: (e: any) => console.warn('[wx-privacy] open contract failed', e) }); }
                catch (e) { console.warn('[wx-privacy] open contract exception', e); }
            });
        }
        const finish = (event: 'agree' | 'disagree') => {
            const resolvers = this.wxPrivacyResolvers.splice(0);
            if (root.isValid) root.destroy();
            if (this.wxPrivacyRoot === root) this.wxPrivacyRoot = null;
            if (this.wxProfileRefresh) this.wxProfileRefresh();
            for (const resolve of resolvers) {
                try { resolve({ event }); } catch (e) { console.warn('[wx-privacy] resolve failed', e); }
            }
        };
        // 必须由玩家真实点击触发；不在启动时自动同意，也不代替玩家上报。
        mkButton(root, '同意并继续', 0, -118, () => finish('agree'),
            { variant: 'primary', width: W - 200, height: 76, fontSize: 26, icon: 'check' });
        mkButton(root, '拒绝，仅本地游玩', 0, -210, () => finish('disagree'),
            { variant: 'secondary', width: W - 200, height: 68, fontSize: 22 });
        this.wxPrivacyRoot = root;
        if (this.wxProfileRefresh) this.wxProfileRefresh();
        // 曝光上报只用于展示隐私说明，不等于同意。
        for (const resolve of this.wxPrivacyResolvers.slice()) {
            try { resolve({ event: 'exposureAuthorization' }); } catch { /* 基础库不支持时忽略 */ }
        }
    }

    private destroyAllScreens(): void {
        this.destroyWxProfileButton();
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

    private showStaminaShortage(cost = STAMINA_COST_PER_RUN): void {
        recoverStamina();
        const sec = staminaRecoverRemainSec();
        const mm = Math.floor(sec / 60), ss = sec % 60;
        this.showResourceDetails('stamina',
            `体力不足：本次挑战需要 ${cost} 点体力。下一点恢复还需 ${mm}:${`${ss}`.padStart(2, '0')}。`);
    }

    private showMail(): void {
        const W = this.W, H = this.H;
        const ov = this.openScreen('Mail', () => this.showMenu(), { theme: UI_THEMES.default });
        // 参考图中的竖长邮件窗：标题压在顶框上，中间只显示空列表，底部两个操作。
        const panelW = 520, panelH = 736, panelY = 20;
        const topY = panelY + panelH / 2;
        const block = mkNode(ov, 'MailPanelInput', 0, panelY + 60, panelW + 40, panelH + 160);
        block.addComponent(BlockInputEvents);
        const panel = mkCard(ov, 0, panelY, panelW, panelH, {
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

        const btnW = 214, btnH = 82, btnY = panelY - panelH / 2 + 104;
        const noMail = (): void => this.toast('暂无邮件');
        mkButton(ov, '全部已读', -120, btnY, noMail, {
            width: btnW, height: btnH, fontSize: 29, variant: 'secondary',
            palette: { fill: '#B9473C', stroke: '#201612', text: '#FFF4DF' }, strokeWidth: 3,
        });
        mkButton(ov, '一键领取', 120, btnY, noMail, {
            width: btnW, height: btnH, fontSize: 29, variant: 'secondary',
            palette: { fill: '#3F7C6B', stroke: '#151C18', text: '#FFF4DF' }, strokeWidth: 3,
        });
        this.mkReturnButton(panel, () => this.goBack(), 0, -panelH / 2 + 28,
            { width: 184, height: 40, fontSize: 18, flat: true });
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
                desc: `通关关卡产出：首通 +${TREASURE_FIRST_CLEAR}，重复通关 +${TREASURE_REPEAT_CLEAR}；失败不产出。可在商店购买补给，或前往抽奖获取宠物与技能道具。`,
                value: save.treasure, action: '查看商店',
            },
        }[kind];
        const W = this.W, H = this.H;
        const ov = this.openScreen('ResourceDetails', () => this.showMenu(), { theme: UI_THEMES.default });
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
        mkButton(panel, info.action, 0, -120, {
            gold: () => { this.showMenu(); this.toast('可在下方六项属性中升级'); },
            stamina: () => this.showSortie(this.highestUnlockedStage()),
            treasure: () => this.showShop(),
        }[kind], { width: 330, height: 66, fontSize: 23, variant: 'primary' });
        this.mkReturnButton(panel, () => this.goBack(), 0, -panelH / 2 + 32,
            { width: 220, height: 42, fontSize: 18, flat: true });
        animateScreenIn(ov);
    }

    private menuLocked(name: string): void {
        this.toast(`「${name}」尚未开放`);
    }

    // 主界面两侧入口图标：与底部导航「宠物」一致的实心剪影，统一走 mkIcon 语义表。
    // 只保留一层柔光与透明底，不再使用厚涂位图或黑色底板。
    private mkMenuIcon(parent: Node, key: IconKey, x: number, y: number,
        label: string, onClick: () => void, opt: { locked?: boolean; color?: string; badge?: boolean; size?: number } = {}): Node {
        const size = opt.size || ICON_SIZE.entry;
        const n = mkNode(parent, `MenuIcon_${key}`, x, y, 116, 102);
        const color = opt.locked ? '#8B867D' : (opt.color || '#FFF1DF');
        const plate = mkNode(n, 'IconPlate', 0, 14, size, size);
        const halo = mkNode(plate, 'IconHalo', 0, 1, size * 1.12, size * 1.12);
        const hg = halo.addComponent(Graphics);
        hg.fillColor = uiHex(color, opt.locked ? 0 : 20);
        hg.circle(0, 0, size * 0.46); hg.fill();
        mkIcon(plate, key, 0, 1, size, {
            state: opt.locked ? 'locked' : 'default',
            color,
            alpha: opt.locked ? 190 : 255,
        });
        if (opt.locked) mkSigil(plate, 'lock', size * 0.34, -size * 0.32, size * 0.38, '#E0D9CC', 245);
        mkLabel(n, label, 18, opt.locked ? '#8D887F' : UI.text, 0, -34, 116, 28,
            { bold: true, wrap: false, outline: true });
        if (opt.badge) {
            const dot = mkNode(n, 'NoticeDot', size * 0.36, 14 + size * 0.36, 24, 24);
            const dg = dot.addComponent(Graphics);
            dg.fillColor = uiHex('#D33A22'); dg.circle(0, 0, 11); dg.fill();
            dg.lineWidth = 2; dg.strokeColor = uiHex('#FFD18A'); dg.circle(0, 0, 11); dg.stroke();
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
        // 赤血蛮荒主 CTA：暗铜外框 + 亮桃铜到熔橙的纵向渐变 + 深棕文字。
        g.fillColor = uiHex('#2A1512'); panelPath(g, w + 18, h + 14, 14); g.fill();
        g.lineWidth = 4; g.strokeColor = uiHex('#8A4435'); panelPath(g, w + 18, h + 14, 14); g.stroke();
        g.fillColor = uiHex('#EC8B62'); panelPath(g, w, h, 10); g.fill();
        const topC = uiHex('#FFE0C2');
        const botC = uiHex('#E68057');
        const innerW = w - 8, innerH = h - 8;
        const bands = 10;
        const bh = innerH / bands;
        for (let i = 0; i < bands; i++) {
            const t = (i + 0.5) / bands;
            g.fillColor = new Color(
                Math.round(topC.r + (botC.r - topC.r) * t),
                Math.round(topC.g + (botC.g - topC.g) * t),
                Math.round(topC.b + (botC.b - topC.b) * t),
                255,
            );
            const edgeInset = i === 0 || i === bands - 1 ? 4 : 0;
            g.rect(-innerW / 2 + edgeInset, innerH / 2 - (i + 1) * bh, innerW - edgeInset * 2, bh + 0.6);
            g.fill();
        }
        // 高光扫带 + 内描边
        g.fillColor = new Color(255, 244, 226, 100);
        g.roundRect(-w / 2 + 22, h / 2 - 16, w - 44, 5, 2); g.fill();
        g.lineWidth = 2; g.strokeColor = uiHex('#FFE1C5'); panelPath(g, w - 4, h - 4, 8); g.stroke();
        // 内阴影：底部压暗一条，强化厚度
        g.fillColor = uiHex('#6E2E1E', 90);
        g.roundRect(-w / 2 + 14, -h / 2 + 8, w - 28, 7, 3); g.fill();
        for (const sx of [-1, 1]) {
            g.fillColor = uiHex('#FFE0C2');
            g.roundRect(sx * (w / 2 + 3) - 3, -15, 6, 30, 3); g.fill();
            g.fillColor = uiHex('#FFE0C2'); g.circle(sx * (w / 2 - 16), h / 2 - 13, 3); g.fill();
            g.circle(sx * (w / 2 - 16), -h / 2 + 13, 3); g.fill();
        }
        // 主副标题作为一组在按钮内水平、垂直居中。
        mkLabel(n, text, 42, '#2A1510', 0, 16, w - 64, 56, { bold: true, wrap: false });
        const subLabel = mkLabel(n, sub, 20, '#3E1C12', 0, -29, w - 48, 28,
            { bold: true, wrap: false });
        subLabel.overflow = Label.Overflow.SHRINK;
        tap(n, onClick);
        this.pressFeedback(n, 1);
        return n;
    }

    private mkAccountStatRow(parent: Node, x: number, y: number, w: number,
        key: AccountStatKey): void {
        const def = ACCOUNT_STAT_DEFS.find(d => d.key === key)!;
        const lv = getAccountStatLevel(key);
        const cost = getAccountStatUpgradeCost(key);
        // 行背景与分隔线由统一成长底板提供，避免卡片套卡片。
        const P = ACCOUNT_PANEL;
        const card = mkNode(parent, `AccountStat_${key}`, x, y, w, P.rowHeight);
        // 属性栏沿用原版透明剪影图标，缺失时回落到统一语义纹章。
        const statArt = this.sf(`staticon/${key}`);
        if (statArt) {
            const sp = mkStatIcon(card, statArt, key, -w / 2 + 25, 1, P.iconSize);
            sp.color = uiHex('#F0E2C7');
        } else mkIcon(card, key, -w / 2 + 25, 1, 31, { color: '#F0E2C7' });
        const nameLabel = this.leftLabel(card, def.name, P.nameFontSize, P.nameColor,
            P.textLeft, P.nameY, P.nameW, 30, true);
        nameLabel.enableWrapText = false;
        nameLabel.overflow = Label.Overflow.SHRINK;
        const flatBonus = key === 'attack' ? save.growthAttackBonus : key === 'hp' ? save.growthHpBonus : 0;
        const valueLabel = this.leftLabel(card, accountStatValue(key, lv, flatBonus),
            P.valueFontSize, P.valueColor, P.textLeft, P.valueY, P.valueW, 26);
        valueLabel.enableWrapText = false;
        valueLabel.overflow = Label.Overflow.SHRINK;
        const costGold = this.mkMainArtIcon(card, 'gold', P.costIconX, 0, 26, 14);
        if (costGold) costGold.node.angle = 65;
        else mkSigil(card, 'coin', P.costIconX, 0, 21, '#D3AF5D');
        mkRect(card, '#08090A', P.costX, 0, P.costW, P.costH, 255, 6, '#514435', 1);
        const costLabel = mkLabel(card, cost === null ? '满级' : GD.formatNum(cost), cost === null ? 15 : 21,
            cost === null ? UI.dim : '#FFFFFF', P.costX, 0, P.costW - 6, 36,
            { bold: true, wrap: false });
        costLabel.overflow = Label.Overflow.SHRINK;
        const plus = mkCard(card, P.plusX, 0, P.plusSize, P.plusSize, {
            fill: cost === null ? METAL.raised : STATE.plusFill,
            topFill: cost === null ? '#4A4E55' : '#6DBB96',
            stroke: cost === null ? '#6A6F78' : '#9BDDC0',
            strokeWidth: 1.5, radius: 7, shadow: false,
        });
        mkLabel(plus, cost === null ? '—' : '+', 23, cost === null ? '#8F949C' : '#F2FFF6',
            0, 1, 28, 30, { bold: true, wrap: false });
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
        const offsets = [-19, 0, 19];
        const colors = enabled ? ['#C98D27', '#F2C84D', '#FFF0A0'] : ['#554E42', '#6B6252', '#807563'];
        offsets.forEach((cx, i) => {
            g.fillColor = uiHex(colors[i], enabled ? 255 : 150);
            g.strokeColor = uiHex(enabled ? '#6D4812' : '#343029', 220);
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

        // 主界面背景：暗金纵向渐变 + 细斜纹 + 四周暗角，人物背后叠柔和暖金聚光。
        const skin = GD.skinDef(save.skins.selected);
        drawBackdrop(root, W, H, { accent: '#A95740', hatch: true, glow: false });
        const menuBg = this.sf('bg/main_blood');
        if (menuBg) {
            const bg = coverSprite(root, menuBg, W, H);
            bg.node.setSiblingIndex(1);
            setOpacity(bg.node, 200);
        }
        const heroGlow = mkNode(root, 'HeroGlow', 0, 96, W, 760);
        const heroGlowG = heroGlow.addComponent(Graphics);
        for (let i = 48; i >= 1; i--) {
            const k = i / 48;
            heroGlowG.fillColor = new Color(224, 120, 80, 2);
            heroGlowG.ellipse(0, 0, 280 * k, 350 * k);
            heroGlowG.fill();
        }
        // 立绘自带装饰边框，裁切后作为中央角色叠加；底部渐隐由暗色面板承接。
        const heroPortrait = this.sf(`skin/${skin.key}`);
        if (heroPortrait) {
            const portrait = innerPortrait(heroPortrait, 0.075, 0.045);
            const hero = mkSprite(root, portrait, 0, 96, 440, 584);
            setOpacity(hero.node, 238);
            // 复用 hero-soft 径向羽化，让矩形卡面边缘融进背景；uvRect 对齐裁切区域。
            if (this.heroEffect) {
                try {
                    if (!this.heroMat) {
                        this.heroMat = new Material();
                        this.heroMat.initialize({ effectAsset: this.heroEffect });
                    }
                    const uv = portrait && portrait.uv;
                    let uvValid = false;
                    if (uv && uv.length >= 8) {
                        let u0 = 1, v0 = 1, u1 = 0, v1 = 0;
                        for (let i = 0; i < 8; i += 2) {
                            u0 = Math.min(u0, uv[i]);
                            u1 = Math.max(u1, uv[i]);
                            v0 = Math.min(v0, uv[i + 1]);
                            v1 = Math.max(v1, uv[i + 1]);
                        }
                        // 必须是有效且有面积的 UV 范围，否则 shader 会把整张立绘 discard。
                        uvValid = [u0, v0, u1, v1].every(Number.isFinite)
                            && u1 - u0 > 0.05 && v1 - v0 > 0.05;
                        if (uvValid) this.heroMat.setProperty('uvRect', new Vec4(u0, v0, u1, v1));
                    }
                    // UV 异常时保留默认材质，至少保证人物正常显示。
                    if (uvValid) hero.customMaterial = this.heroMat;
                } catch (e) {
                    console.warn('[res] hero-soft material apply failed', e);
                }
            }
        }
        // 仅保留底部压暗承载控件；顶部改为纯透明，直接露出主界面背景。
        mkRect(root, '#0B0606', 0, -H / 2 + 180, W, 360, 92);
        if (!this.artBundle || Object.keys(this.sfs).length === 0) {
            mkLabel(root, '美术资源未加载 · 简化界面', 14, '#FF8A3D',
                0, top - 238, W - 80, 28);
        }

        // 顶部档案：头像 + 三项紧凑资源；背景与分隔条全部移除，保持纯透明。
        const profileX = -W / 2 + 66;
        const avatar = mkNode(root, 'Avatar', profileX, top - 72, 104, 104);
        // 白色六边形描边头像框（参考图样式）：深色底 + 米白描边
        const hexR = 50;
        const hx = [0, hexR * 0.866, hexR * 0.866, 0, -hexR * 0.866, -hexR * 0.866];
        const hy = [hexR, hexR * 0.5, -hexR * 0.5, -hexR, -hexR * 0.5, hexR * 0.5];
        const hg = avatar.addComponent(Graphics);
        hg.fillColor = uiHex('#15110D', 96);
        hg.moveTo(hx[0], hy[0]);
        for (let i = 1; i < 6; i++) hg.lineTo(hx[i], hy[i]);
        hg.close(); hg.fill();
        hg.lineWidth = 3;
        hg.strokeColor = uiHex('#EFE7D6', 235);
        hg.moveTo(hx[0], hy[0]);
        for (let i = 1; i < 6; i++) hg.lineTo(hx[i], hy[i]);
        hg.close(); hg.stroke();
        mkSigil(avatar, 'shield', 0, 0, 52, '#6E6250');
        const avatarImage = mkSprite(avatar, null, 0, 0, 94, 94);
        if (save.wxAvatarUrl) this.applyWxAvatar(avatarImage);
        tap(avatar, () => this.onWxProfileTap());
        this.mountWxProfileButton(avatar, 104, () => this.showMenu());
        const wxName = save.nicknameSource === 'wechat' && save.nickname ? save.nickname : '微信授权';
        const wxNameLabel = mkLabel(root, wxName, 21, save.nicknameSource === 'wechat' ? '#F4F0E8' : UI.dim,
            profileX, top - 145, 150, 32, { bold: true, wrap: false, outline: true });
        wxNameLabel.overflow = Label.Overflow.SHRINK;
        const goldBadge = mkResourceBadge(root, GD.formatNum(save.totalGold, true), -133, top - 67, 142,
            { icon: 'coin', iconFrame: this.sf('mainicon/gold'), iconW: 46, iconH: 23,
                textX: 25, textWidth: 82, fontSize: 18, fill: '#0A0404', fillAlpha: 96 });
            if (goldBadge.children[0]) goldBadge.children[0].angle = 65;
        const staminaBadge = mkResourceBadge(root, `${GD.formatNum(save.stamina, true)}/${STAMINA_MAX}`, 31, top - 67, 142,
            { icon: 'bolt', iconFrame: this.sf('mainicon/stamina'), iconW: 36, iconH: 48,
                textX: 24, textWidth: 84, fontSize: 18, color: '#77D7A5', fill: '#0A0404', fillAlpha: 96 });
        const treasureBadge = mkResourceBadge(root, GD.formatNum(save.treasure, true), 195, top - 67, 142,
            { icon: 'gem', iconFrame: this.sf('mainicon/treasure'), iconW: 34, iconH: 48,
                textX: 24, textWidth: 84, fontSize: 18, color: '#79BFE4', fill: '#0A0404', fillAlpha: 96 });
        tap(goldBadge, () => this.showResourceDetails('gold'));
        tap(staminaBadge, () => this.showResourceDetails('stamina'));
        tap(treasureBadge, () => this.showResourceDetails('treasure'));

        // ── 关卡展示区：默认选中最远的已解锁关；手动选择仍保留 ──
        const highestUnlocked = this.highestUnlockedStage();
        const requestedStage = this.menuStageId || highestUnlocked;
        const selectedStage = isStageUnlocked(requestedStage) ? requestedStage : highestUnlocked;
        this.menuStageId = selectedStage;
        const selectedDef = GD.getStageDef(selectedStage);
        const bestWave = selectedDef ? getStageProgress(selectedStage).bestWave : 0;

        // 背景遮罩层（完全透明，只保留关卡条和CTA）
        const stageBg = mkNode(root, 'StageBg', 0, -120, 480, 200);
        const bgG = stageBg.addComponent(Graphics);
        bgG.fillColor = uiHex('#1A1410', 0); bgG.roundRect(-240, -100, 480, 200, 14); bgG.fill();
        bgG.lineWidth = 2; bgG.strokeColor = uiHex('#79643D', 0); bgG.roundRect(-240, -100, 480, 200, 14); bgG.stroke();

        // 关卡切换条：保留主界面左右箭头、关卡名和最高波数。
        const switchBar = mkNode(root, 'StageSwitchBar', 0, -110, 360, 36);
        const hasPrevUnlocked = selectedStage > 1 && isStageUnlocked(selectedStage - 1);
        const hasNextUnlocked = selectedStage < GD.STAGE_DEFS.length && isStageUnlocked(selectedStage + 1);
        this.mkMenuStageArrow(switchBar, -150, 0, true, hasPrevUnlocked,
            () => {
                if (!hasPrevUnlocked) return;
                this.menuStageId = selectedStage - 1;
                this.showMenu();
            });
        this.mkMenuStageArrow(switchBar, 150, 0, false, hasNextUnlocked,
            () => {
                if (!hasNextUnlocked) return;
                this.menuStageId = selectedStage + 1;
                this.showMenu();
            });
        const stageNameLabel = mkLabel(switchBar, `第 ${selectedStage} 关`,
            TYPE.h3, UI.text, 0, 8, 160, 36, { bold: true, wrap: false, outline: true });
        stageNameLabel.overflow = Label.Overflow.SHRINK;
        mkLabel(switchBar, `最高波数 ${bestWave}`, TYPE.caption, STATE.success, 0, -18, 160, 20,
            { align: 'center', bold: true, wrap: false, outline: true });

        // 左右侧边栏（排行/成长/邮件/设置 与 商店/抽奖/签到/挂机）
        const leftX = -W / 2 + 58, rightX = W / 2 - 58;
        this.mkMenuIcon(root, 'rank', leftX, top - 315, '排行榜', () => this.showLeaderboard());
        this.mkMenuIcon(root, 'share', leftX, top - 420, '分享', () => {
            const ok = shareAppMessage({ title: `碎链者 · 我已推进到第 ${Math.max(1, Object.keys(save.stageProgress || {}).length)} 关，来挑战我` });
            if (!ok) this.toast('分享需在微信小游戏中打开');
        });
        this.mkMenuIcon(root, 'growth', leftX, top - 520, '成长',
            () => this.showAchievements(), { badge: getClaimableStageCount() > 0 });
        this.mkMenuIcon(root, 'mail', leftX, top - 625, '邮件', () => this.showMail());
        this.mkMenuIcon(root, 'settings', leftX, top - 730, '设置', () => this.showSettings());

        this.mkMenuIcon(root, 'shop', rightX, top - 315, '商店', () => this.showShop());
        this.mkMenuIcon(root, 'gacha', rightX, top - 420, '抽奖', () => this.showGacha());
        this.mkMenuIcon(root, 'signin', rightX, top - 622, '签到', () => this.showDailySign());
        const idleIcon = this.mkMenuIcon(root, 'idle', rightX, top - 720, '挂机',
            () => this.showIdleRewards());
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
            idleTimeLabel.color = uiHex(status.full ? '#F0CF72' : '#C7B48D');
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

        // CTA 主按钮：放大并水平居中，底部与属性栏保留间距。
        this.mkMainAction(root, 0, -216, 420, 104, '开始征战',
            `消耗 ${STAMINA_COST_PER_RUN} 点体力 · 每 10 波有宝箱`,
            () => this.showSortie(selectedStage));

        // 账号等级与六项属性共用一块成长底板，数值均来自当前存档。
        const AP = ACCOUNT_PANEL;
        // 属性栏整体下移靠近底部导航，保留少量间距不相互遮挡。
        const barY = -H / 2 + 321;
        const panelCenterY = barY - AP.barY;
        const attrFirstY = panelCenterY + AP.firstRowY;
        const attrRowGap = AP.rowGap;
        mkCard(root, 0, panelCenterY, AP.width, AP.height, {
            fill: METAL.base, topFill: METAL.raised, bottomFill: METAL.well,
            stroke: METAL.edgeSoft, strokeWidth: 1.6, level: 'card', shadow: false,
        });
        const accountLevelBtn = mkNode(root, 'AccountLevel', -242, barY, 190, 52);
        const levelHelp = mkNode(accountLevelBtn, 'LevelHelp', -79, 0, 30, 30);
        const helpG = levelHelp.addComponent(Graphics);
        helpG.fillColor = uiHex('#332A1B', 255);
        helpG.circle(0, 0, 12); helpG.fill();
        helpG.lineWidth = 1.6; helpG.strokeColor = uiHex('#C9AC6C', 255);
        helpG.circle(0, 0, 12); helpG.stroke();
        mkLabel(levelHelp, '?', TYPE.bodyS, '#F4D88E', 0, 1, 24, 24,
            { bold: true, wrap: false });
        tap(levelHelp, () => this.showAccountLevel());
        const levelTitle = mkLabel(accountLevelBtn,
            `Lv.${save.accountLevel} ${accountTitle(save.accountLevel)}`,
            28, '#F4E7CE', 55, 0, 230, 46, { bold: true, wrap: false, align: 'left' });
        levelTitle.overflow = Label.Overflow.SHRINK;
        // 顶部资源栏已显示军资余额，这里仅保留每秒产出；升级费用仍在右侧费用框。
        const incomeLabel = mkLabel(root, `${GD.formatNum(accountCoinsPerSecond(save.accountLevel))}/S`,
            22, '#FFFFFF', AP.balanceX, barY, 116, 36, { bold: true, wrap: false });
        incomeLabel.overflow = Label.Overflow.SHRINK;

        const levelCost = accountLevelCost(save.accountLevel);
        const barGoldArt = this.mkMainArtIcon(root, 'gold', AP.levelCostIconX, barY, 42, 23);
        if (barGoldArt) barGoldArt.node.angle = 65;
        else mkSigil(root, 'coin', AP.levelCostIconX, barY, 30, '#D3AF5D');
        mkRect(root, '#09090A', AP.levelCostX, barY, AP.levelCostW, 44, 255, 7, '#514435', 1.2);
        const levelCostLabel = mkLabel(root, levelCost === null ? '已满级' : GD.formatNum(levelCost),
            levelCost === null ? 16 : 22,
            levelCost === null ? UI.dim : '#FFFFFF',
            AP.levelCostX, barY, AP.levelCostW - 10, 36, { bold: true, wrap: false });
        levelCostLabel.overflow = Label.Overflow.SHRINK;

        const levelPlus = mkCard(root, AP.levelPlusX, barY, AP.levelPlusSize, AP.levelPlusSize, {
            fill: levelCost === null ? METAL.raised : STATE.plusFill,
            topFill: levelCost === null ? '#4A4E55' : '#72C29C',
            stroke: levelCost === null ? '#6A6F78' : '#A6E0C3', radius: 8, shadow: false,
        });
        mkLabel(levelPlus, '+', 24, levelCost === null ? '#8F949C' : '#F2FFF6',
            0, 1, 30, 32, { bold: true, wrap: false });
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
        const colW = AP.colW, colX = AP.colX;
        ACCOUNT_STAT_DEFS.forEach((def, i) => {
            const col = i % 2;
            const line = Math.floor(i / 2);
            this.mkAccountStatRow(root, colX[col], attrFirstY - line * attrRowGap, colW,
                def.key);
        });

        // 五项金属导航：宠物在技能左侧，中间「主界面」对应当前页面。
        // 五项导航统一使用与「宠物」一致的线性纹章图标，不再混用不同风格的位图。
        const nav: { key: IconKey; text: string; fn: () => void; selected?: boolean }[] = [
            { key: 'pet', text: '宠物', fn: () => this.showPets() },
            { key: 'skill', text: '技能', fn: () => this.showSkills() },
            { key: 'battle', text: '主界面', selected: true, fn: () => this.showMenu() },
            { key: 'skins', text: '皮肤', fn: () => this.showMatrixGrowth() },
            { key: 'dungeon', text: '副本', fn: () => this.showDungeon() },
        ];
        const navW = W / 5, navY = -H / 2 + 40;
        nav.forEach((item, i) => {
            const selected = item.selected === true;
            const x = (i - 2) * navW;
            const y = navY;
            // 底部导航底板改为透明：图标与文字直接叠在界面上，选中态仅用亮色与细铜线提示。
            const card = mkNode(root, `Nav_${item.text}`, x, y, navW - 8, 78);
            mkIcon(card, item.key, 0, 13, ICON_SIZE.nav, {
                state: selected ? 'active' : 'default',
            });
            if (selected) mkRect(card, '#E58961', 0, -35, 42, 3, 225, 1.5);
            mkLabel(card, item.text, 16,
                selected ? '#FFF0DC' : '#F5E7DC',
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
        drawBackdrop(root, W, H, { accent: '#A95740', hatch: true });
        mkCard(root, 0, 40, W - 80, 640, {
            fill: '#170E0D', topFill: '#2A1512', bottomFill: '#0B0707',
            stroke: '#9D5A45', strokeWidth: 2, radius: 16, glow: '#E07850', glowAlpha: 26,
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
        drawBackdrop(root, W, H, { accent: '#E07850', hatch: true });
        mkCard(root, 0, 30, W - 90, 580, {
            fill: '#170E0D', topFill: '#2A1512', bottomFill: '#0B0707',
            stroke: '#9D5A45', strokeWidth: 2, radius: 16, glow: '#E07850', glowAlpha: 30,
        });

        mkLabel(root, '隐 私 与 榜 单 授 权', 31, '#FFC857', 0, 250, W - 170, 46, { bold: true });
        mkSigil(root, 'shield', 0, 286, 30, UI.goldDeep, 190);
        mkDivider(root, 0, 212, 300);
        mkLabel(root,
            '为展示排行榜，同意后我们会收集你的微信昵称、头像与战绩，并上传到云端榜单。\n\n选择「仅本地游玩」不影响正常游戏：资料与战绩只保存在本机，仍可查看个人进度，但不参与全服排名；之后可在设置中随时开启云端榜单。',
            20, '#E8DCC8', 0, 96, W - 200, 220, { lineHeight: 34 });

        const btnW = W - 200;
        mkButton(root, '同意并继续', 0, -110, () => {
            save.privacyConsent = 'agreed';
            persist();
            setCloudEnabled(true);
            if (root.isValid) root.destroy();
            this.showMenu();
        }, { variant: 'primary', width: btnW, height: 76, fontSize: 26, icon: 'check' });

        mkButton(root, '仅本地游玩', 0, -206, () => {
            save.privacyConsent = 'local';
            persist();
            setCloudEnabled(false);
            if (root.isValid) root.destroy();
            this.showMenu();
        }, { variant: 'secondary', width: btnW, height: 68, fontSize: 22 });
    }

    // ===== 微信头像：只加载授权或榜单记录返回的 qlogo 图片 =====
    private loadAvatarFrame(url: string, forceRetry = false): Promise<SpriteFrame | null> {
        if (!url || !/^https:\/\/(?:thirdwx|wx)\.qlogo\.cn\//.test(url)) return Promise.resolve(null);
        const cached = this.avatarFrameCache.get(url);
        if (cached) return Promise.resolve(cached);
        if (this.avatarFailed.has(url) && !forceRetry) return Promise.resolve(null);
        const loading = this.avatarLoading.get(url);
        if (loading) return loading;
        this.avatarFailed.delete(url);
        console.info('[wx-avatar] load start', url);
        const promise = new Promise<SpriteFrame | null>(resolve => {
            const finish = (err: any, image: ImageAsset | null): void => {
                if (err || !image) {
                    this.avatarFailed.add(url);
                    const detail = err && (err.errMsg || err.message || String(err));
                    console.warn('[wx-avatar] load failed', detail || 'unknown error', url);
                    if (String(detail).indexOf('domain') >= 0 || String(detail).indexOf('url not in') >= 0) {
                        this.toast('头像域名未加入 downloadFile 合法域名');
                    }
                    resolve(null);
                    return;
                }
                const texture = new Texture2D();
                texture.image = image;
                const frame = new SpriteFrame();
                frame.texture = texture;
                this.avatarFrameCache.set(url, frame);
                this.avatarFailed.delete(url);
                console.info('[wx-avatar] load success', image.width, image.height);
                resolve(frame);
            };
            const wx = (globalThis as any).wx;
            if (wx && typeof wx.createImage === 'function') {
                const img = wx.createImage();
                img.onload = () => {
                    if (!img.width || !img.height) {
                        finish(new Error('empty image'), null);
                        return;
                    }
                    finish(null, new ImageAsset(img));
                };
                img.onerror = (e: any) => finish(e || new Error('image onerror'), null);
                img.src = url;
                return;
            }
            assetManager.loadRemote<ImageAsset>(url, { ext: '.png' }, (err, image) => finish(err, image));
        });
        this.avatarLoading.set(url, promise);
        promise.then(() => { if (this.avatarLoading.get(url) === promise) this.avatarLoading.delete(url); });
        return promise;
    }

    private paintAvatar(sprite: Sprite | null, url: string): void {
        if (!sprite || !sprite.isValid || !url) return;
        const cached = this.avatarFrameCache.get(url);
        if (cached) {
            sprite.spriteFrame = cached;
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            return;
        }
        void this.loadAvatarFrame(url).then(frame => {
            if (!frame || !sprite.isValid) return;
            sprite.spriteFrame = frame;
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        });
    }

    private applyWxAvatar(sprite: Sprite): void {
        this.paintAvatar(sprite, save.wxAvatarUrl);
    }

    private onWxProfileTap(): void {
        const wx = (globalThis as any).wx;
        if (!wx) {
            this.toast('微信头像昵称仅在微信小游戏内可授权');
            return;
        }
        if (typeof wx.createUserInfoButton !== 'function') {
            this.toast('当前微信版本不支持头像授权，请升级微信');
            return;
        }
        // 微信环境下头像位置覆盖了原生授权按钮；若仍走到这里，提示用户直接点击头像。
        this.toast('请点击头像唤起微信昵称、头像授权');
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

    private toast(text: string, y?: number): void {
        // 结算界面没有 overlay/menuRoot 时回退到结算面板，保证提示可见
        const parent = this.overlay && this.overlay.isValid ? this.overlay
            : this.menuRoot && this.menuRoot.isValid ? this.menuRoot
                : this.resultRoot && this.resultRoot.isValid ? this.resultRoot : null;
        if (!parent || !parent.isValid) return;
        if (this.toastNode && this.toastNode.isValid) this.toastNode.destroy();
        // 默认提示位于底部按钮上方；资源说明等提示可指定到顶部对应资源附近。
        const ty = y ?? (parent === this.resultRoot ? -this.H / 2 + 390 : -this.H / 2 + 180);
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
                    image: this.sf(`pet/${pet.key}`),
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
                image: this.sf(`skill/${def.stat}`),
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
                image: this.sf(`skill/${def.key}`),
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
                image: this.skillArt(def.key),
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

    private showCollection(kind: 'pet' | 'skill', initialOffset = 0): void {
        const W = this.W, H = this.H, top = H / 2 - wxTopInset();
        const isPet = kind === 'pet';
        const title = isPet ? '宠物' : '技能';
        const entries = this.collectionEntries(kind);
        const theme = UI_THEMES.talent;
        const ov = this.openScreen(isPet ? 'Pets' : 'Skills', () => this.showMenu(), { theme });
        mkPageHeader(ov, title, top, () => this.showMenu(), '',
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
                            this.toast(isPet ? '已卸下，宠物回到图鉴' : '已卸下');
                        });
                    }
                } else {
                    // 空槽不叠近黑色内框；名称与提示只保留一行。
                    mkSigil(card, isPet ? 'paw' : 'lock', 0, 8, 46, '#716858', 180);
                    mkLabel(card, isPet ? '空位' : '空槽', 14, '#82796A', 0, -40, 86, 22, { wrap: false });
                    tap(card, () => this.toast(isPet ? '点击下方宠物的“上阵”按钮' : '点下方图鉴条目进行装配'));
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
                this.tapInView(list.view, equipBtn, () => {
                    if (already >= 0) {
                        slots[already] = null;
                        persist();
                    } else {
                        const emptyIdx = slots.indexOf(null);
                        if (emptyIdx < 0) {
                            this.toast(isPet ? '4 个上阵位已满，请先卸下一只宠物' : '装配已满 5 个，请先卸下一个');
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

        animateScreenIn(ov);
    }

    private upgradeCollectionEntry(entry: CollectionEntry, onSuccess: () => void): void {
        if (entry.kind !== 'stat' && entry.kind !== 'skill' && entry.kind !== 'pet') return;
        const result = entry.kind === 'skill'
            ? upgradeSkill(entry.key)
            : entry.kind === 'pet'
                ? upgradePet(entry.key)
                : upgradeAccountStat(entry.key as AccountStatKey);
        if (!result.ok) {
            if (result.reason === 'poor') {
                this.toast(entry.kind === 'skill'
                    ? `同名道具不足 · 还需 ${result.shortage} 个`
                    : entry.kind === 'pet'
                        ? `同名宠物不足 · 还需 ${result.shortage} 只`
                        : `军资不足 · 还需 ${GD.formatNum(result.shortage)}`);
            } else if (result.reason === 'max') this.toast('已满级');
            else this.toast(entry.kind === 'pet' && getPetLevel(entry.key) <= 0
                ? '尚未解锁，请先通过宠物副本或抽奖获得' : '当前无法升级');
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
    private showAccountLevel(scrollToCurrent = true): void {
        const W = this.W, H = this.H, top = H / 2 - wxTopInset();
        const ov = this.openScreen('AccountLevel', () => this.showMenu(), { theme: UI_THEMES.default });
        mkPageHeader(ov, '等级', top, () => this.showMenu(), '',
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
                this.tapInView(list.view, row, () => {
                    const result = upgradeAccountLevel();
                    if (!result.ok) {
                        if (result.reason === 'poor') this.toast(`军资不足 · 还需 ${GD.formatNum(result.shortage)}`);
                        else if (result.reason === 'max') this.toast('等级已满');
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
                if (result.reason === 'poor') this.toast(`军资不足 · 还需 ${GD.formatNum(result.shortage)}`);
                else if (result.reason === 'max') this.toast('等级已满');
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
    private showDailySign(): void {
        const W = this.W, H = this.H, top = H / 2 - wxTopInset();
        const status = getDailySignStatus();
        const ov = this.openScreen('DailySign', () => this.showMenu(), { theme: UI_THEMES.default });
        mkPageHeader(ov, '签到', top, () => this.showMenu(), '',
            { ornaments: false, divider: false, theme: UI_THEMES.default });
        mkLabel(ov, `${status.year} 年 ${status.month} 月 · 已签 ${status.claimedDays.length}/${status.daysInMonth} 天`,
            27, UI.gold, 0, top - 112, W - 64, 36, { bold: true, wrap: false });
        mkLabel(ov, `距明日刷新 ${GameRoot.formatSignCountdown(status.nextInMs)}`,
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
                const petFrame = this.sf('pet/xinghuo');
                if (petFrame) {
                    const icon = mkSprite(cell, petFrame, iconX, 0, iconSize, iconSize);
                    if (claimed || missed) icon.color = new Color(150, 145, 135, iconAlpha);
                } else mkSigil(cell, 'paw', iconX, 0, iconSize, rewardColor, iconAlpha);
            } else if (reward.kind === 'skill') {
                const skillFrame = this.sf('skill/attack');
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
            : `领取今日${GameRoot.signRewardButtonText(status.reward)}`;
        mkButton(ov, btnText, 0, -H / 2 + 130, () => this.claimDailyAndRefresh(), {
            width: Math.min(520, W - 96), height: 68, fontSize: 26,
            variant: status.claimedToday ? 'disabled' : 'primary',
            enabled: !status.claimedToday,
        });
        mkLabel(ov, '每日可领一次 · 7/21日宠物材料 · 14/28日技能道具',
            15, UI.dim, 0, -H / 2 + 78, W - 54, 24, { wrap: false });
        animateScreenIn(ov);
    }

    private static signRewardButtonText(reward: SignReward): string {
        if (reward.kind === 'pet') return `宠物 ×${reward.amount}`;
        if (reward.kind === 'skill') return `技能 ×${reward.amount}`;
        return `财宝 +${reward.amount}`;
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
        if (result.reward.kind === 'treasure') {
            this.toast(`财宝 +${result.reward.amount}`);
        } else if (result.fragments && result.fragments > 0) {
            this.toast(`${result.itemName} · 战魂 +${result.fragments}`);
        } else if (result.reward.kind === 'pet') {
            this.toast(`${result.itemName} 同名宠物 ×${result.reward.amount}`);
        } else {
            this.toast(`${result.itemName} 同名技能 ×${result.reward.amount}`);
        }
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
            const frame = this.sf(`mainicon/${row.art}`);
            const icon = row.art === 'soul'
                ? this.mkSoulIcon(ov, -190, row.y, row.h)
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
                this.toast('尚未通关，暂无可领取收益');
            } else if (result.gold > 0 || result.treasure > 0 || result.soul > 0) {
                this.toast(`挂机收益：军资 +${GD.formatNum(result.gold)} · 财宝 +${result.treasure} · 战魂 +${result.soul}`);
                audioMgr.play('upgrade', 0.7, 120);
            } else {
                this.toast('收益不足 1，零头已保留并继续累计');
            }
            this.showIdleRewards();
        }, { width: 360, height: 64, fontSize: 23, variant: 'primary' });
        mkLabel(ov, '最多累计 12 小时 · 领取后自动开始下一轮',
            17, UI.muted, 0, panelY - 270, W - 70, 28, { wrap: false });
        animateScreenIn(ov);
    }

    // ===== 日常副本：宠物 / 技能 / BOSS 三线，各自掉落对应养成资源 =====
    private dungeonRewardName(kind: GD.DungeonKind): string {
        return kind === 'pet' ? '随机宠物' : kind === 'skill' ? '同名技能' : '战魂';
    }

    private dungeonRewardAmountText(def: GD.DungeonDef): string {
        if (def.kind === 'pet') return '1 只';
        if (def.kind === 'skill') return `${Math.max(1, def.tier)} 个`;
        return `+${def.rewardAmount}`;
    }

    private dungeonRewardText(def: GD.DungeonDef, settlement?: DungeonSettlement): string {
        if (def.kind === 'pet') {
            const pet = settlement?.petReward;
            if (!pet) return '随机宠物 ×1';
            if (pet.goldCompensation > 0) return `宠物已满级 · 军资 +${GD.formatNum(pet.goldCompensation)}`;
            return pet.unlocked
                ? `获得宠物「${pet.name}」`
                : `「${pet.name}」转化为同名宠物 ×1`;
        }
        if (def.kind === 'skill') {
            const reward = settlement?.skillReward;
            return reward ? `获得「${reward.name}」同名道具 ×${reward.amount}` : '随机同名技能 ×1';
        }
        return `战魂 +${def.rewardAmount}${def.treasureReward ? ` · 财宝 +${def.treasureReward}` : ''}`;
    }

    private dungeonCurrency(kind: GD.DungeonKind): { value: number; icon: SigilKind; art: string } {
        if (kind === 'pet') {
            return { value: Object.values(save.petLevels).filter(lv => lv > 0).length, icon: 'paw', art: 'pet' };
        }
        if (kind === 'skill') return { value: getTotalSkillCopies(), icon: 'book', art: 'skills' };
        return { value: save.skinFragments, icon: 'soul', art: 'soul' };
    }

    private showDungeon(): void {
        const W = this.W, H = this.H, top = H / 2 - wxTopInset();
        const theme = UI_THEMES.boss;
        const ov = this.openScreen('Dungeon', () => this.showMenu(), { theme });
        mkPageHeader(ov, '副本', top, () => this.showMenu(), '',
            { ornaments: false, divider: false, theme });

        // 规则说明与底部返回区分行，避免文字和按钮重叠。
        const bottomY = -H / 2 + BOTTOM_RETURN_BAR_HEIGHT + 18;
        mkLabel(ov, '每类副本每日 5 次 · 进入即扣次数 · 不消耗体力 · 0 点重置',
            14, '#B7AA8E', 0, bottomY, W - 56, 24, { wrap: false });

        const listTop = top - 116;
        const listBottom = -H / 2 + BOTTOM_RETURN_BAR_HEIGHT + 44;
        const listH = Math.max(220, listTop - listBottom);
        const cardW = W - 88, cardH = 238, gap = 22;
        const visibleKinds = GD.DUNGEON_KIND_ORDER.filter(GD.isDungeonKindEnabled);
        const contentH = visibleKinds.length * cardH + (visibleKinds.length - 1) * gap;
        const list = this.scrollList(ov, 0, (listTop + listBottom) / 2, W, listH, contentH);
        const thumbs: Record<GD.DungeonKind, string> = {
            pet: 'bg/battle_toxic', skill: 'bg/battle_cold', boss: 'bg/battle_blood',
        };
        visibleKinds.forEach((kind, groupIndex) => {
            // 主页直接挑战已解锁的最高档；点左侧画像可进入三档难度切换。
            const kindDefs = GD.dungeonsOfKind(kind);
            let shown = kindDefs[0];
            for (const d of kindDefs) if (isDungeonUnlocked(d)) shown = d;
            const y = contentH / 2 - cardH / 2 - groupIndex * (cardH + gap);
            const unlocked = isDungeonUnlocked(shown);
            const progress = getDungeonProgress(shown.id);
            const daily = getDungeonDailyStatus(shown.kind);
            const canChallenge = unlocked && daily.remaining > 0;
            const card = mkCard(list.content, 0, y, cardW, cardH, {
                fill: '#1C1711',
                topFill: unlocked ? '#2A2118' : '#241E18',
                bottomFill: METAL.well,
                stroke: unlocked ? UI.goldDeep : METAL.edgeSoft,
                strokeWidth: 1.35, level: 'card',
            });
            const rivets = mkNode(card, 'Rivets', 0, 0, cardW, cardH);
            const rg = rivets.addComponent(Graphics);
            for (const sx of [-1, 1]) {
                for (const sy of [-1, 1]) {
                    const rx = sx * (cardW / 2 - 17), ry = sy * (cardH / 2 - 17);
                    rg.fillColor = uiHex('#2A2821', 255);
                    rg.circle(rx, ry, 6); rg.fill();
                    rg.lineWidth = 1.4; rg.strokeColor = uiHex('#B3A47F', 190);
                    rg.circle(rx, ry, 6); rg.stroke();
                }
            }

            const leftW = 218;
            const leftX = -cardW / 2 + 16 + leftW / 2;
            const left = mkCard(card, leftX, 7, leftW, 238, {
                fill: METAL.well,
                topFill: METAL.raised,
                bottomFill: METAL.well,
                stroke: unlocked ? METAL.edge : METAL.edgeSoft,
                strokeWidth: 1, level: 'well', shadow: false,
            });
            mkLabel(left, GD.dungeonKindName(kind), 26, unlocked ? '#FFF0D2' : '#AAA08D',
                0, 91, leftW - 20, 38, { bold: true, wrap: false, outline: true });
            const thumbW = leftW - 30, thumbH = 112;
            mkRect(left, '#0B0E0A', 0, 20, thumbW + 8, thumbH + 8, 255, 3, '#3D3528', 2);
            const thumb = mkNode(left, 'DungeonThumb', 0, 20, thumbW, thumbH);
            thumb.addComponent(Mask).type = Mask.Type.GRAPHICS_RECT;
            coverSprite(thumb, this.sf(thumbs[kind]), thumbW, thumbH);
            if (!unlocked) setOpacity(thumb, 120);
            mkLabel(left, '剩余次数:', 16, '#F0E4CC', -31, -80, 108, 26,
                { align: 'right', bold: true, wrap: false, outline: true });
            mkLabel(left, `${daily.remaining}/${daily.limit}`, 20,
                daily.remaining > 0 ? '#69E184' : '#D18476', 48, -80, 76, 28,
                { align: 'left', bold: true, wrap: false, outline: true });

            const rightLeft = leftX + leftW / 2 + 18;
            const rightRight = cardW / 2 - 20;
            const rightW = Math.max(180, rightRight - rightLeft);
            const rightX = (rightLeft + rightRight) / 2;
            const outputY = 66;
            mkRect(card, '#24231E', rightX, outputY, rightW, 50, 245, 10, '#827458', 1.4);
            const outputName = this.dungeonRewardName(kind);
            const outputLabel = mkLabel(card, `产出：${outputName}`, 18, '#F1E5CE',
                rightX - 12, outputY, rightW - 82, 30,
                { align: 'left', bold: true, wrap: false });
            outputLabel.overflow = Label.Overflow.SHRINK;
            mkLabel(card, this.dungeonRewardAmountText(shown), 20, unlocked ? '#79D89B' : '#9C927F',
                rightX + rightW / 2 - 48, outputY, 82, 30,
                { align: 'right', bold: true, wrap: false });

            mkButton(card, !unlocked ? '未解锁' : daily.remaining > 0 ? '挑 战' : '已用完', rightX, -25, () => {
                audioMgr.play('click', 0.45, 60);
                if (!unlocked) {
                    this.toast(`请先通关主线第 ${shown.unlockStage} 关`);
                    return;
                }
                if (daily.remaining <= 0) {
                    this.toast('今日挑战次数已用完，0 点重置');
                    return;
                }
                this.startDungeon(shown.id);
            }, {
                width: rightW, height: 78, fontSize: TYPE.h3,
                variant: canChallenge ? 'primary' : 'secondary',
                strokeWidth: 1.8,
                bind: (node, cb) => this.tapInView(list.view, node, cb),
            });
            const detailText = !unlocked ? `通关主线第 ${shown.unlockStage} 关解锁`
                : `${shown.tier} 阶 · 今日剩余 ${daily.remaining} 次 · 查看难度`;
            mkLabel(card, detailText, 14,
                unlocked ? '#D8C9AA' : '#E0A092', rightX, -93, rightW, 24,
                { bold: true, wrap: false });
            // 进度只作为画像角标，不挤占参考图中的挑战按钮区域。
            if (progress.cleared) {
                mkSigil(left, 'check', -leftW / 2 + 20, 91, 22, '#75D894', 230);
            } else if (!unlocked) {
                mkSigil(left, 'lock', -leftW / 2 + 20, 91, 21, '#D0C3AA', 210);
            }
            // 整张卡片统一打开详情：子节点的触摸事件会冒泡到这里；
            // 挑战按钮在 TOUCH_END 停止冒泡，因此不会误开详情。
            this.tapInView(list.view, card, () => {
                audioMgr.play('click', 0.45, 60);
                this.showDungeonDetail(shown.id);
            });
        });
        animateScreenIn(ov);
    }

    private showDungeonDetail(id: number | string): void {
        const initial = GD.getDungeonDef(id);
        if (!initial || !GD.isDungeonKindEnabled(initial.kind)) {
            this.toast('该副本暂未开放');
            this.showDungeon();
            return;
        }
        const W = this.W, H = this.H, top = H / 2 - wxTopInset();
        const theme = UI_THEMES.boss;
        const ov = this.openScreen('DungeonDetail', () => this.showDungeon(), { theme });
        mkPageHeader(ov, GD.dungeonKindName(initial.kind), top, () => this.showDungeon(), '',
            { ornaments: false, divider: false, theme, backText: '返回副本' });
        const currency = this.dungeonCurrency(initial.kind);
        mkResourceBadge(ov, GD.formatNum(currency.value), W / 2 - 126, top - 112, 208,
            { icon: currency.icon, iconFrame: currency.art ? this.sf(`mainicon/${currency.art}`) : undefined,
                iconW: 38, iconH: currency.art === 'soul' ? 48 : 38,
                fontSize: 18, color: initial.color, fill: '#17120F' });

        let selected = initial;
        const draw = (): void => {
            const old = ov.getChildByName('DungeonDetailBody');
            if (old) old.destroy();
            const body = mkNode(ov, 'DungeonDetailBody', 0, 0, W, H);
            const def = selected;
            const unlocked = isDungeonUnlocked(def);
            const progress = getDungeonProgress(def.id);
            const daily = getDungeonDailyStatus(def.kind);
            const canChallenge = unlocked && daily.remaining > 0;
            const panelW = W - 64, panelH = 560;
            const switchY = -H / 2 + 244;
            const contentTop = top - 174;
            const contentBottom = switchY + 42;
            const viewH = Math.max(150, contentTop - contentBottom);
            const detailList = this.scrollList(body, 0, (contentTop + contentBottom) / 2,
                W, viewH, panelH);
            const panel = detailList.content;
            mkCard(panel, 0, 0, panelW, panelH, {
                fill: '#17130F', topFill: '#2D2318', bottomFill: '#0A0908',
                stroke: unlocked ? def.color : '#554B3E', strokeWidth: 1.8, radius: 14,
                glow: unlocked ? def.color : undefined, glowAlpha: 24, shadow: true,
            });
            const art = currency.art === 'soul'
                ? this.mkSoulIcon(panel, 0, 214, 92)
                : this.mkMainArtIcon(panel, currency.art, 0, 214, 76);
            if (art && !unlocked) art.color = new Color(120, 116, 108, 255);
            else if (!art) mkSigil(panel, currency.icon, 0, 214, 58, def.color, 240);
            mkLabel(panel, def.name, TYPE.h2, '#FFF0D6', 0, 150, panelW - 80, 46,
                { bold: true, wrap: false });
            mkChip(panel, `${def.tier} 阶试炼`, 0, 111, 128,
                { color: def.color, fill: '#100D0B', h: 30, fontSize: 16 });
            mkLabel(panel, def.desc, 19, UI.muted,
                0, 66, panelW - 86, 48, { wrap: true });
            const dividerY = 28;
            mkRect(panel, '#4B3B29', 0, dividerY, panelW - 58, 1, 180);

            const rows: { label: string; value: string; color?: string }[] = [
                { label: '首通军资', value: `+${GD.formatNum(def.firstGold, true)}`, color: UI.gold },
                { label: '重复通关军资', value: `+${GD.formatNum(def.repeatGold, true)}`, color: UI.gold },
                {
                    label: '每日挑战次数',
                    value: `剩余 ${daily.remaining}/${daily.limit} · 不耗体力`,
                    color: daily.remaining > 0 ? def.color : UI.dim,
                },
                {
                    label: '通关收益',
                    value: this.dungeonRewardText(def),
                    color: daily.remaining > 0 ? def.color : UI.dim,
                },
                {
                    label: '试炼规则',
                    value: def.ruleText || (def.kind === 'boss' ? '单一超级 BOSS · 5 分钟狂暴'
                        : `${def.waves.length} 波小怪 · 守关 BOSS`),
                },
                { label: '最佳战绩', value: progress.cleared ? `${GD.formatTime(progress.bestTimeSec)} 通关` : `最高 ${progress.bestWave}/${def.waves.length} 波` },
                {
                    label: '解锁条件',
                    value: TEST_ALL_SKILL_DUNGEONS_OPEN && def.kind === 'skill'
                        ? '测试阶段开放'
                        : def.unlockStage > 0 ? `主线第 ${def.unlockStage} 关通关` : '默认开放',
                    color: unlocked ? UI.success : UI.danger,
                },
            ];
            rows.forEach((row, i) => {
                const y = dividerY - 34 - i * 36;
                mkLabel(panel, row.label, 17, UI.muted, -panelW / 2 + 30 + 106, y, 212, 26,
                    { align: 'left', wrap: false });
                const valueLabel = mkLabel(panel, row.value, 18, row.color || UI.text,
                    20, y, panelW - 92, 28, { align: 'right', bold: true, wrap: false });
                valueLabel.overflow = Label.Overflow.SHRINK;
            });

            // 三档难度切换：无需返回上一页，已解锁状态实时显示。
            const gap = 12;
            const bw = (W - 64 - gap * 2) / 3;
            GD.dungeonsOfKind(def.kind).filter(d => GD.isDungeonKindEnabled(d.kind)).forEach((d, i) => {
                const x = (i - 1) * (bw + gap);
                const active = d.id === def.id;
                const isOpen = isDungeonUnlocked(d);
                mkButton(body, `${d.tier} 阶${isOpen ? '' : ' · 锁'}`, x, switchY, () => {
                    if (selected.id === d.id) return;
                    selected = d;
                    draw();
                }, {
                    width: bw, height: 58, fontSize: 19,
                    variant: active ? 'primary' : isOpen ? 'secondary' : 'ghost',
                });
            });

            const actionY = -H / 2 + 154;
            // 有未结账目时优先提供「放弃进行中的挑战」，否则挑战入口只会提示 busy
            const pending = hasPendingAttempt();
            mkButton(body, pending ? '放弃进行中的挑战'
                : !unlocked ? '尚未解锁' : daily.remaining > 0 ? '开始挑战 · 消耗 1 次' : '今日次数已用完',
                0, actionY, () => {
                    if (pending) {
                        const msg = abandonPendingAttempt();
                        this.toast(msg || '没有进行中的挑战');
                        if (msg) draw();
                        return;
                    }
                    if (!unlocked) {
                        this.toast(`请先通关主线第 ${def.unlockStage} 关`);
                        return;
                    }
                    if (daily.remaining <= 0) {
                        this.toast('今日挑战次数已用完，0 点重置');
                        return;
                    }
                    this.startDungeon(def.id);
                }, {
                    width: W - 64, height: 74, fontSize: 26,
                    variant: pending || canChallenge ? 'primary' : 'secondary',
                    enabled: pending ? true : unlocked,
                });
            mkLabel(body, `今日剩余 ${daily.remaining}/${daily.limit} 次 · 进入即扣除，失败或退出不返还`,
                15, UI.muted, 0, actionY - 49, W - 56, 26, { wrap: false });
        };
        draw();
        animateScreenIn(ov);
    }

    private startDungeon(id: number): void {
        if (this.stageStarting) return;
        const def = GD.getDungeonDef(id);
        if (!def || !GD.isDungeonKindEnabled(def.kind)) {
            this.toast('该副本暂未开放');
            return;
        }
        this.stageStarting = true;
        let attemptId = '';
        try {
            const begun = beginDungeonAttempt(id);
            if (!begun.ok) {
                const reason = (begun as {
                    ok: false; reason: 'invalid' | 'locked' | 'busy' | 'exhausted';
                }).reason;
                this.toast(reason === 'locked' ? '该难度尚未解锁'
                    : reason === 'busy' ? '已有正在结算的挑战'
                        : reason === 'exhausted' ? '今日挑战次数已用完，0 点重置' : '副本不存在');
                return;
            }
            attemptId = begun.attempt.id;
            if (this.menuRoot && this.menuRoot.isValid) this.menuRoot.destroy();
            this.menuRoot = null;
            if (this.overlay && this.overlay.isValid) this.overlay.destroy();
            this.overlay = null;
            this.overlayBack = null;
            if (this.resultRoot && this.resultRoot.isValid) this.resultRoot.destroy();
            this.resultRoot = null;
            this.battle = new Battle(this.root!, this.sfs,
                (r: BattleResult) => this.showResult(r),
                this.heroEffect,
                this.fxEffect,
                { def: begun.def, attemptId: begun.attempt.id, dungeon: true },
            );
        } catch (e) {
            // 战斗构造异常：回滚账目与当日次数，清掉半成品战斗层
            console.error('[battle] 副本启动失败', e);
            if (attemptId) rollbackDungeonAttempt(attemptId);
            const leftover = this.root && this.root.isValid ? this.root.getChildByName('Battle') : null;
            if (leftover && leftover.isValid) leftover.destroy();
            this.battle = null;
            this.toast('战斗启动失败，已退还本次次数');
            this.showMenu();
        } finally {
            this.stageStarting = false;
        }
    }

    // 最高已解锁关卡：解锁规则要求前一关通关，异常进度时也至少保留第 1 关。
    private highestUnlockedStage(): number {
        let highest = 1;
        for (const def of GD.STAGE_DEFS) {
            if (isStageUnlocked(def.id)) highest = def.id;
        }
        return highest;
    }

    // ===== 出征准备：仅保留每 10 波宝箱与体力开战 =====
    private showSortie(stageId: number): void {
        const requested = Math.max(1, Math.min(GD.STAGE_DEFS.length, stageId));
        const selected = isStageUnlocked(requested) ? requested : this.highestUnlockedStage();
        const progress = getStageProgress(selected);
        const unlocked = isStageUnlocked(selected);
        const W = this.W, H = this.H, top = H / 2 - wxTopInset();
        const ov = this.openScreen('Sortie', () => this.showMenu(), { theme: UI_THEMES.stage });
        const rewardCard = mkCard(ov, 0, 34, W - 72, 540, {
            fill: '#15130F', topFill: '#282319', bottomFill: '#0B0B09',
            stroke: '#7E6B49', strokeWidth: 2, radius: 10, shadow: true,
        });
        rewardCard.addComponent(BlockInputEvents);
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
        // 有未结账目时，出征位改成「放弃进行中的挑战」：否则只会一直提示 busy
        const pending = hasPendingAttempt();
        mkButton(ov, pending ? '放弃进行中的挑战' : `开始游戏 · ${STAMINA_COST_PER_RUN} 体力`, 0, actionY, () => {
            if (pending) {
                const msg = abandonPendingAttempt();
                this.toast(msg || '没有进行中的挑战');
                if (msg) this.showSortie(selected);
                return;
            }
            if (!unlocked) { this.toast('请先通关上一关'); return; }
            this.startStage(selected);
        }, {
            width: 420, height: 74, fontSize: 27,
            variant: pending ? 'danger' : 'primary', enabled: pending ? true : unlocked,
        });
        mkLabel(ov, `当前体力 ${GD.formatNum(save.stamina)} / ${STAMINA_MAX} · 体力不足时无法出征`,
            17, UI.muted, 0, actionY - 54, W - 80, 28, { wrap: false });
        this.mkReturnButton(ov, () => this.goBack(), -W / 2 + 124, 268);
        animateScreenIn(ov);
    }

    private startStage(id: number): void {
        if (this.stageStarting) return;
        this.stageStarting = true;
        let attemptId = '';
        let charged = false;
        try {
            if (!spendStaminaForRun()) {
                this.showStaminaShortage();
                return;
            }
            charged = true;
            const begun = beginStageAttempt(id);
            if (!begun.ok) {
                // 关卡校验失败时退回本次体力，避免无法挑战仍扣体力。
                refundStaminaForRun();
                const reason = (begun as { ok: false; reason: 'invalid' | 'locked' | 'busy' }).reason;
                this.toast(reason === 'locked' ? '请先通关上一关'
                    : reason === 'busy' ? '已有正在结算的关卡挑战' : '关卡不存在');
                return;
            }
            attemptId = begun.attempt.id;
            if (this.menuRoot && this.menuRoot.isValid) this.menuRoot.destroy();
            this.menuRoot = null;
            if (this.overlay && this.overlay.isValid) this.overlay.destroy();
            this.overlay = null;
            this.overlayBack = null;
            if (this.resultRoot && this.resultRoot.isValid) this.resultRoot.destroy();
            this.resultRoot = null;
            this.battle = new Battle(this.root!, this.sfs,
                (r: BattleResult) => this.showResult(r),
                this.heroEffect,
                this.fxEffect,
                { def: begun.def, attemptId: begun.attempt.id },
            );
        } catch (e) {
            // 战斗构造异常：回滚账目与体力，清掉半成品战斗层，避免本会话永久 busy
            console.error('[battle] 关卡启动失败', e);
            if (attemptId) rollbackStageAttempt(attemptId);
            if (charged) refundStaminaForRun();
            const leftover = this.root && this.root.isValid ? this.root.getChildByName('Battle') : null;
            if (leftover && leftover.isValid) leftover.destroy();
            this.battle = null;
            this.toast('战斗启动失败，已退还体力');
            this.showMenu();
        } finally {
            this.stageStarting = false;
        }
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
        // 面板输入层只拦截面板内部触摸，空白区域不再触发返回。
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
        mkLabel(titlePlate, '设 置', TYPE.h2, '#F2E8D2', 0, 1, panelW - 140, 52,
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
        tap(avatar, () => this.onWxProfileTap());
        this.mountWxProfileButton(avatar, 108, () => this.showSettings());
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

        const btnW = (panelW - 78) / 2, btnY = panelY - 198;
        mkButton(ov, '复制UID', -(btnW + 12) / 2, btnY, () => this.copyPlayerUid(),
            { width: btnW, height: 78, fontSize: 27, variant: 'danger' });
        mkButton(ov, '兑换码', (btnW + 12) / 2, btnY, () => this.menuLocked('兑换码'),
            { width: btnW, height: 78, fontSize: 27, variant: 'secondary' });
        const returnHost = mkNode(ov, 'SettingsReturnHost', 0, panelY, panelW, panelH);
        this.mkReturnButton(returnHost, () => this.goBack(), 0, -panelH / 2 + 38,
            { width: 210, height: 38, fontSize: 18, flat: true });

        const uid = getLeaderboardPlayerId();
        mkLabel(ov, `ID:${uid}`, 17, '#A9A296', 0, panelY - panelH / 2 - 37, W - 76, 26,
            { wrap: false });
        mkLabel(ov, 'BuildNo.20261212', 16, '#8F887D', 0, panelY - panelH / 2 - 64, W - 76, 24,
            { wrap: false });
        const clearBtn = mkNode(ov, 'ClearLocalData', 0, panelY - panelH / 2 - 108, 240, 42);
        const clearLabel = mkLabel(clearBtn, '清除数据', 21, '#B52C25', 0, 0, 230, 34,
            { bold: true, wrap: false });
        tap(clearBtn, () => this.showClearDataConfirm());

        animateScreenIn(ov);
    }

    private settingsVolumeRow(parent: Node, x: number, y: number, w: number,
        kind: 'sfx' | 'music', on: boolean, vol: number, onVol: (v: number) => void): void {
        mkSigil(parent, kind === 'sfx' ? 'sound' : 'music', x - w / 2 + 22, y, 38,
            on ? '#FFFFFF' : '#8A877F', 255);
        const barW = w - 90, barX = x + 38;
        const bar = mkNode(parent, `SettingsVolume_${kind}`, barX, y, barW, 54);
        const g = bar.addComponent(Graphics);
        // 骷髅就是音量滑块：独立节点跟随数值，不再固定在轨道最左侧。
        const thumb = mkNode(bar, 'SkullThumb', -barW / 2 + 12, 0, 42, 42);
        const thumbG = thumb.addComponent(Graphics);
        thumbG.fillColor = uiHex('#1D2021'); thumbG.circle(0, 0, 19); thumbG.fill();
        thumbG.lineWidth = 2; thumbG.strokeColor = uiHex('#9B9F96'); thumbG.circle(0, 0, 19); thumbG.stroke();
        mkSigil(thumb, 'skull', 0, 0, 25, '#FFFFFF', 255);
        const paint = (v: number): void => {
            g.clear();
            const left = -barW / 2 + 4, right = barW / 2 - 4;
            g.fillColor = uiHex('#151719', 250);
            g.moveTo(left, -12); g.lineTo(right - 12, -12); g.lineTo(right, 0);
            g.lineTo(right - 12, 12); g.lineTo(left, 12); g.close(); g.fill();
            g.lineWidth = 1.5; g.strokeColor = uiHex('#68675E'); g.stroke();
            if (v > 0) {
                const fillRight = left + 10 + (right - left - 22) * v;
                g.fillColor = uiHex('#FFFFFF', 245);
                g.moveTo(left + 4, -7); g.lineTo(fillRight, -7); g.lineTo(fillRight + 8, 0);
                g.lineTo(fillRight, 7); g.lineTo(left + 4, 7); g.lineTo(left - 2, 0);
                g.close(); g.fill();
                g.fillColor = uiHex('#FFFFFF', 120);
                g.rect(left + 6, 2, Math.max(0, fillRight - left - 4), 3); g.fill();
            }
            const tx = left + 10 + (right - left - 22) * v;
            thumb.setPosition(tx, 0, 0);
            thumbG.clear();
            thumbG.fillColor = uiHex(v > 0 ? '#303438' : '#1D2021');
            thumbG.circle(0, 0, 19); thumbG.fill();
            thumbG.lineWidth = 2; thumbG.strokeColor = uiHex(v > 0 ? '#D4D7C9' : '#777A72');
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
        mkScrim(wrap, W, H, { edgeAlpha: 165 });
        const panel = mkCard(wrap, 0, 20, 570, 350, {
            fill: '#17140F', topFill: '#34231C', bottomFill: '#0B0B09',
            stroke: '#A34B3E', strokeWidth: 2, glow: '#E06A5A', glowAlpha: 30,
        });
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
        mkPageHeader(ov, '隐私与排行', top, () => this.showSettings(), '',
            { theme: UI_THEMES.privacy, backText: '返回设置' });
        mkLabel(ov, agreed ? '云端榜单已开启 · 设置即时生效' : '仅本地游玩 · 可查看个人进度，不参与全服排名',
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
            mkLabel(invite, '同意后会上传微信昵称、头像、关卡波数与攻击力，可随时匿名或删除；仅本地不影响正常游玩。',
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
        }, { variant: agreed ? 'danger' : 'disabled', width: cardW, height: 76, fontSize: 22, enabled: agreed });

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
                        ? new Color(Math.round(142 + 82 * t), Math.round(45 + 105 * t), Math.round(30 + 62 * t), 255)
                        : new Color(96, 82, 77, 255);
                } else {
                    g.fillColor = new Color(34, 24, 21, 255);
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
        if (!this.applyScreenBackground(ov, 'SaveHistory', W, H)) {
            drawBackdrop(ov, W, H, { theme: UI_THEMES.history });
        }
        mkPageHeader(ov, '进度历史', H / 2, () => this.showSettings(),
            '自动备份 · 最多 3 条 · 最高进度保护',
            { theme: UI_THEMES.history, backText: '返回设置' });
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
            mkEmptyState(scroll.content, '暂无历史备份', '在设置中手动保存进度后，\n可从这里恢复最近的自动备份。', 0);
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

        animateScreenIn(ov);
    }

    // ===== 成长 / 排行 / 牢笼（对齐原版 index.html 布局、配色与文案）=====
    private leftLabel(parent: Node, text: string, size: number, color: string, leftX: number,
        y: number, w: number, h: number, bold = false): Label {
        return mkLabel(parent, text, size, color, leftX + w / 2, y, w, h, { align: 'left', bold });
    }

    private lbDisplayName(entry: { me?: boolean; name: string }): string {
        if (entry.me && !save.leaderboardAnonymous
            && save.nicknameSource === 'wechat' && save.nickname) return save.nickname;
        return entry.name;
    }

    private lbDisplayAvatar(entry: { me?: boolean; avatarUrl?: string }): string {
        if (save.leaderboardAnonymous) return '';
        if (entry.me && save.nicknameSource === 'wechat') return save.wxAvatarUrl || entry.avatarUrl || '';
        return entry.avatarUrl || '';
    }

    // 每个主界面使用独立氛围图；二级页面复用所属主界面。缺图时返回 false，由原暗色背板兜底。
    private applyScreenBackground(ov: Node, name: string, W: number, H: number): boolean {
        const backgrounds: Record<string, string> = {
            Mail: 'mail_courier',
            ResourceDetails: 'main_blood',
            AccountLevel: 'growth_moonlight',
            DailySign: 'rewards_chamber',
            IdleRewards: 'rewards_chamber',
            Dungeon: 'dungeon_abyss',
            DungeonDetail: 'dungeon_abyss',
            Sortie: 'sortie_warcamp',
            Settings: 'settings_study',
            PrivacySettings: 'settings_study',
            Shop: 'gacha_vault',
            Gacha: 'gacha_vault',
            Achievements: 'growth_moonlight',
            Leaderboard: 'ranking_hall',
            MatrixGrowth: 'weapon_shrine',
            SaveHistory: 'settings_study',
        };
        const art = name === 'Pets' ? 'pets_sanctuary'
            : name === 'Skills' ? 'skills_sanctum' : backgrounds[name];
        const frame = art ? this.sf(`bg/${art}`) : null;
        if (!frame) return false;
        const bg = coverSprite(ov, frame, W, H);
        setOpacity(bg.node, 234);
        mkRect(ov, '#080708', 0, 0, W, H, 98);
        return true;
    }

    private openScreen(name: string, onBack?: (() => void) | null,
        opt?: { accent?: string; hatch?: boolean; solid?: string; theme?: UITheme; transparent?: boolean }): Node {
        this.destroyWxProfileButton();
        this.stopShopCountdown();
        this.stopGachaCountdown();
        this.stopMenuIdleTick();
        if (this.overlay && this.overlay.isValid) this.overlay.destroy();
        const W = this.W, H = this.H;
        const ov = mkNode(this.root!, name, 0, 0, W, H);
        ov.addComponent(BlockInputEvents);
        this.overlay = ov;
        this.overlayBack = onBack || null;
        // 覆盖层保持原有整屏背景；仅显式传入 transparent 的界面（如排行榜）使用纯透明背景。
        if (opt?.transparent) {
            // 纯透明背景：不绘制任何底板。
        } else if (!this.applyScreenBackground(ov, name, W, H)) {
            if (opt?.solid) mkRect(ov, opt.solid, 0, 0, W, H, 255);
            else drawBackdrop(ov, W, H, { accent: opt?.accent, hatch: opt?.hatch === true, theme: opt?.theme });
        }
        return ov;
    }

    // 覆盖层统一返回：只由明确的返回按钮调用；没有主界面（如结算→牢笼）时重建主界面
    private goBack(): void {
        const cb = this.overlayBack;
        this.overlayBack = null;
        if (this.overlay && this.overlay.isValid) this.overlay.destroy();
        this.overlay = null;
        if (cb) cb();
        else if (!this.menuRoot || !this.menuRoot.isValid) this.showMenu();
    }

    // 所有局外返回入口统一放在底部黑色区域；保留各页面原有返回去向。
    private mkReturnButton(parent: Node, onBack: () => void, _x: number, _y?: number,
        opt: { width?: number; height?: number; fontSize?: number; text?: string; flat?: boolean } | number = {},
        _legacyHeight?: number): Node {
        const positioned = _y !== undefined && typeof opt !== 'number';
        const o = positioned ? opt as { width?: number; height?: number; fontSize?: number; text?: string; flat?: boolean } : {};
        const width = positioned ? (o.width ?? 220) : (_y ?? 220);
        const height = positioned
            ? (o.height ?? 42)
            : (typeof opt === 'number' ? opt : (_legacyHeight ?? 42));
        const text = positioned ? (o.text || '返回主界面') : '返回主界面';
        return mkBottomReturnButton(parent, onBack, text, width, height,
            positioned ? (o.fontSize ?? 18) : 18, positioned && o.flat === true);
    }

    // 裁剪视口内可上下拖动的列表
    private scrollList(parent: Node, x: number, y: number, w: number, h: number, contentH: number,
        initialOffset = 0): { view: Node; content: Node; getOffset: () => number } {
        const view = mkNode(parent, 'Scroll', x, y, w, h);
        // 列表内的触摸由滚动与条目处理，不冒泡到页面背景。
        view.addComponent(BlockInputEvents);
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
        g.fillColor = uiHex(color);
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

    // ===== 财宝商店：固定三列商品柜，每日限购 =====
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
        // 旧碎片商品已全部下架，商店只保留常用补给。
        category = 'supply';
        this.shopCategory = category;
        const status = getShopStatus(new Date(), category);
        const theme = UI_THEMES.shop;
        // 商店整屏背景与抽奖页完全一致；商品柜与标题仍保留商店自身配色。
        const ov = this.openScreen('Shop', () => this.showMenu(), { theme: UI_THEMES.talent });
        mkPageHeader(ov, '商店', top, () => this.showMenu(), '',
            { ornaments: false, divider: false, theme });
        mkResourceBadge(ov, GD.formatNum(status.treasure, true), 0, top - 116, 220,
            { icon: 'gem', iconFrame: this.sf('mainicon/treasure'), iconSize: 30,
                fontSize: 22, color: '#79BFE4', fill: '#090D10' });

        // 主面板与抽奖页同宽、同上下边界，商品和刷新栏全部收进面板内。
        const panelW = 574;
        const machineTop = top - 184;
        const machineBottom = -348;
        const machineH = Math.max(610, machineTop - machineBottom);
        const machineCY = (machineTop + machineBottom) / 2;
        mkCard(ov, 0, machineCY, panelW, machineH, {
            fill: METAL.base, topFill: METAL.raised, bottomFill: METAL.well,
            stroke: METAL.edge, strokeWidth: 2, level: 'modal',
            glow: CHAIN.gold, glowAlpha: 16, shadow: false,
        });
        // 面板空白处拦截触摸，避免点格子之间的空隙穿透到下层界面。
        const panelBlock = mkNode(ov, 'ShopPanelInput', 0, machineCY, panelW - 16, machineH - 16);
        panelBlock.addComponent(BlockInputEvents);

        // 内层商品柜和刷新栏均对齐抽奖预览区的 514px 内容宽度。
        const contentW = 514;
        const gridPad = 14;
        const gridContentW = contentW - gridPad * 2;
        const gap = 10;
        const columns = 3;
        const rows = Math.ceil(status.items.length / columns);
        const cardW = (gridContentW - gap * (columns - 1)) / columns;
        const rowGap = 10;
        // 商品柜外框顶边与抽奖奖池外框顶边使用同一基准。
        const gridTop = machineTop - 27;
        const footerH = 124;
        const footerY = machineBottom + 78;
        // 卡片底边 + 8px 柜体内边距 + 14px 栏间距 = 刷新栏顶边。
        const gridBottom = footerY + footerH / 2 + 22;
        const gridH = gridTop - gridBottom;
        const cardH = (gridH - rowGap * (rows - 1)) / rows;
        const gridCenterY = (gridTop + gridBottom) / 2;
        mkCard(ov, 0, gridCenterY, contentW, gridH + 16, {
            fill: '#110E0A', topFill: '#241C13', bottomFill: '#080706',
            stroke: '#5C4B32', strokeWidth: 1.6, radius: 10, shadow: false,
        });

        // 三列始终等宽并贴齐柜体内边距；行高承接剩余空间，内部按上下分区排版。
        status.items.forEach((item, i) => {
            const col = i % columns;
            const row = Math.floor(i / columns);
            const x = -contentW / 2 + gridPad + cardW / 2 + col * (cardW + gap);
            const y = gridTop - cardH / 2 - row * (cardH + rowGap);
            this.mkShopItemCard(ov, item, x, y, cardW, cardH);
        });

        mkCard(ov, 0, footerY, contentW, footerH, {
            fill: '#151711', topFill: '#293024', bottomFill: '#0A0B08',
            stroke: '#61745A', strokeWidth: 2, radius: 10, shadow: false,
        });
        const footerBlock = mkNode(ov, 'ShopFooterInput', 0, footerY, contentW - 12, footerH - 12);
        footerBlock.addComponent(BlockInputEvents);
        const footerTextW = 210;
        const footerTextX = -contentW / 2 + gridPad + footerTextW / 2;
        mkLabel(ov, '自动刷新倒计时', 14, UI.muted, footerTextX, footerY + 27, footerTextW, 22,
            { align: 'left', wrap: false });
        const countdown = mkLabel(ov, '00:00:00', 22, '#E9E1CF', footerTextX, footerY - 2,
            footerTextW, 28, { align: 'left', bold: true, wrap: false });
        const refreshW = 232;
        const refreshX = contentW / 2 - gridPad - refreshW / 2;
        mkButton(ov, '刷新库存', refreshX, machineBottom + 88, () => {
            const result = refreshShopStock();
            if (!result.ok) {
                this.toast(`财宝不足 · 刷新需要 ${result.cost}`);
                return;
            }
            audioMgr.play('upgrade', 0.65, 120);
            this.showShop(category);
            this.toast('已刷新今日限购次数');
        }, {
            width: refreshW, height: 78, fontSize: 22, icon: 'gem', subtitle: `${status.refreshCost} 财宝`,
            variant: 'primary', enabled: status.treasure >= status.refreshCost,
        });

        mkLabel(ov, '每日 0 点自动刷新 · 手动刷新仅重置限购',
            11, UI.dim, 0, footerY - 46, contentW - 36, 18, { wrap: false });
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

    private gachaItemVisual(kind: 'pet' | 'skill' | 'fragment', key: string): {
        icon: SigilKind;
        color: string;
        image: SpriteFrame | null;
        artKey: string;
    } {
        if (kind === 'pet') {
            const pet = PET_DEFS.find(p => p.key === key);
            if (pet) {
                return {
                    icon: pet.sigil,
                    color: pet.color,
                    image: this.sf(`pet/${pet.key}`),
                    artKey: pet.key,
                };
            }
        } else if (kind === 'skill') {
            const skill = SKILL_DEFS.find(s => s.key === key);
            if (skill) {
                return {
                    icon: STAT_ICONS[skill.stat],
                    color: '#9FD8B4',
                    image: this.sf(`skill/${skill.stat}`),
                    artKey: skill.stat,
                };
            }
        }
        return { icon: 'soul', color: '#E0C58D', image: this.sf('mainicon/soul'), artKey: key };
    }

    private showGacha(): void {
        const W = this.W, H = this.H, top = H / 2 - wxTopInset();
        this.stopGachaCountdown();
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
            fill: METAL.base, topFill: METAL.raised, bottomFill: METAL.well,
            stroke: METAL.edge, strokeWidth: 2, level: 'modal',
            glow: CHAIN.gold, glowAlpha: 18, shadow: false,
        });
        for (const sx of [-1, 1]) {
            for (const sy of [-1, 1]) {
                const screw = mkNode(ov, 'MachineScrew', sx * 258, machineCY + sy * (machineH / 2 - 28), 22, 22);
                const g = screw.addComponent(Graphics);
                g.fillColor = uiHex(CHAIN.dark, 255); g.circle(0, 0, 7); g.fill();
                g.strokeColor = uiHex(CHAIN.hi, 190); g.lineWidth = 1.2; g.circle(0, 0, 7); g.stroke();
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
        // 奖池预览：6 项技能精通与 6 只宠物交替展示，实际包含全部宠物与技能。
        const previewEntries: {
            name: string; color: string; icon: SigilKind; image: SpriteFrame | null;
            artKey: string; artKind: 'skill' | 'pet';
        }[] = [];
        for (let i = 0; i < 6; i++) {
            const skill = SKILL_DEFS[i];
            if (skill) {
                previewEntries.push({ name: skill.name, artKind: 'skill', ...this.gachaItemVisual('skill', skill.key) });
            }
            const pet = PET_DEFS[i];
            if (pet) previewEntries.push({ name: pet.name, artKind: 'pet', ...this.gachaItemVisual('pet', pet.key) });
        }
        positions.forEach(([x, y], i) => {
            const entry = previewEntries[i] || previewEntries[previewEntries.length - 1];
            const coolTone = i % 2 === 0;
            const color = entry ? entry.color : '#E6B85C';
            mkCard(ov, x, y, slotW, slotH, {
                fill: '#0B1015', topFill: coolTone ? '#182C35' : '#2B2130',
                bottomFill: '#07080A', stroke: color, strokeWidth: 1.8, radius: 8, shadow: false,
            });
            if (entry?.image) {
                if (entry.artKind === 'skill') mkSkillIcon(ov, entry.image, entry.artKey, x, y + 11, SKILL_ICON_SIZE.gacha);
                else mkSprite(ov, entry.image, x, y + 11, 62, 62);
            } else mkSigil(ov, entry ? entry.icon : 'paw', x, y + 11, 38, color, 245);
            mkLabel(ov, entry ? entry.name : '随机', 13, '#E8E0D0', x, y - 33, 86, 20,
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
        mkLabel(ov, `${free.charges}/${free.max}`, TYPE.h1, '#FFF0A8', 0, centerY + 8, 190, 54,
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
        mkLabel(ov, '奖池预览 · 宠物 / 技能各 50%', 14, '#8EA3A8', 0, screenBottom + 25, 450, 22,
            { wrap: false });

        const goY = machineBottom + 88;
        mkButton(ov, free.canDraw ? `GO · 免费 ${free.charges}` : 'GO · 恢复中', 0, goY, () => {
            this.performGacha(1, true);
        }, {
            width: 396, height: 92, fontSize: TYPE.h2,
            variant: free.canDraw ? 'hero' : 'disabled',
            strokeWidth: 2.4,
        });
        mkLabel(ov, `每2小时恢复1次 · 最多存${GACHA_FREE_MAX}次`, TYPE.micro, UI.dim,
            0, machineBottom + 177, 420, 24, { bold: true, wrap: false });

        const paidY = machineBottom - 40;
        mkButton(ov, `财宝单抽 ${GACHA_SINGLE_COST}`, -143, paidY, () => this.performGacha(1),
            { width: 266, height: 60, fontSize: 20, variant: 'secondary' });
        mkButton(ov, `财宝十连 ${GACHA_TEN_COST}`, 143, paidY, () => this.performGacha(10),
            { width: 266, height: 60, fontSize: 20, variant: 'secondary' });
        mkLabel(ov, '每次获得同名宠物或同名技能道具 · 满级后转为战魂 +5', 14, UI.dim,
            0, paidY - 56, W - 80, 26, { wrap: false });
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
        const layer = mkScrim(parent, W, H, { edgeAlpha: 150 });
        layer.name = 'GachaResult';
        layer.addComponent(BlockInputEvents);

        const rewards = result.rewards;
        const cols = 3;
        const rowCount = Math.ceil(rewards.length / cols);
        const panelW = Math.min(520, W - 56);
        const headerH = 108;
        const footerH = 96;
        const maxPanelH = Math.min(760, H - 90);
        const maxGridH = Math.max(120, maxPanelH - headerH - footerH);
        let gapX = 12;
        let gapY = 14;
        let cardW = (panelW - 48 - gapX * (cols - 1)) / cols;
        let cardH = 76;
        const rawGridH = rowCount * cardH + Math.max(0, rowCount - 1) * gapY;
        const gridScale = Math.min(1, maxGridH / Math.max(1, rawGridH));
        cardW *= gridScale;
        cardH *= gridScale;
        gapX *= gridScale;
        gapY *= gridScale;
        const gridH = rowCount * cardH + Math.max(0, rowCount - 1) * gapY;
        const panelH = Math.max(340, headerH + gridH + footerH);
        const panel = mkCard(layer, 0, 0, panelW, panelH, {
            fill: '#17140F', topFill: '#352A1C', bottomFill: '#0B0B09',
            stroke: '#D8B76A', strokeWidth: 1.8, radius: 12,
            glow: '#D8B76A', glowAlpha: 35, shadow: false,
        });
        panel.addComponent(BlockInputEvents);
        const top = panelH / 2;
        mkLabel(panel, result.draws === 10 ? '十连结果' : '抽取结果', 32, '#FFF0D2',
            0, top - 46, panelW - 90, 44, { bold: true, wrap: false });
        mkLabel(panel, `共 ${result.draws} 次 · ${result.free ? '免费抽取' : `消耗 ${result.cost} 财宝`}`,
            17, UI.muted, 0, top - 84, panelW - 80, 26, { wrap: false });

        const gridCenterY = (footerH - headerH) / 2;
        const firstRowY = gridCenterY + gridH / 2 - cardH / 2;
        rewards.forEach((item, i) => {
            const row = Math.floor(i / cols);
            const col = i % cols;
            const rowStart = row * cols;
            const rowCountThisRow = Math.min(cols, rewards.length - rowStart);
            const rowW = rowCountThisRow * cardW + (rowCountThisRow - 1) * gapX;
            const x = -rowW / 2 + cardW / 2 + col * (cardW + gapX);
            const y = firstRowY - row * (cardH + gapY);
            const visual = this.gachaItemVisual(item.kind, item.key);
            mkCard(panel, x, y, cardW, cardH, {
                fill: '#0E1012', topFill: '#202326', bottomFill: '#07080A',
                stroke: visual.color, strokeWidth: 1.3, radius: 8,
                glow: visual.color, glowAlpha: 12, shadow: false,
            });

            const iconSize = Math.min(50 * gridScale, cardH - 20);
            const iconX = x - cardW / 2 + 34 * gridScale;
            if (visual.image) {
                if (item.kind === 'skill') {
                    const icon = mkSkillIcon(panel, visual.image, visual.artKey,
                        iconX, y, SKILL_ICON_SIZE.gacha);
                    icon.node.setScale(iconSize / SKILL_ICON_SIZE.gacha,
                        iconSize / SKILL_ICON_SIZE.gacha, 1);
                } else if (item.kind === 'fragment') {
                    this.mkSoulIcon(panel, iconX, y, iconSize);
                } else mkSprite(panel, visual.image, iconX, y, iconSize, iconSize);
            } else mkSigil(panel, visual.icon, iconX, y, iconSize * 0.62, visual.color, 240);

            // 只保留图标与右侧数量；最后一行和单个奖励均按实际宽度居中。
            const countLabel = mkLabel(panel, `×${item.amount}`, 21 * gridScale,
                item.unlocked ? '#9BD46B' : UI.gold,
                x + (cardW / 2 - 36 * gridScale), y, cardW - 70 * gridScale, 32 * gridScale,
                { align: 'left', bold: true, wrap: false });
            countLabel.overflow = Label.Overflow.SHRINK;
        });

        mkButton(panel, '确认', 0, -panelH / 2 + 44, () => {
            if (layer.isValid) layer.destroy();
            this.showGacha();
        }, { width: Math.min(300, panelW - 80), height: 58, fontSize: 23, variant: 'primary' });
    }

    private mkShopItemCard(parent: Node, item: ShopItemStatus, x: number, y: number,
        w: number, h: number): void {
        const def = item.def;
        const dim = item.soldOut;
        const accent = dim ? '#555047' : def.color;
        const compact = h < 198;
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

        // 顶行与价格条分别贴齐卡片上下基准，中段图标、数量和余量作为一组居中。
        const headerY = h / 2 - (compact ? 23 : 28);
        const badgeR = compact ? 17 : 20.5;
        const badgeX = w / 2 - badgeR - (compact ? 8 : 7);
        const titleLeft = -w / 2 + 10;
        const titleRight = badgeX - badgeR - 5;
        const titleW = Math.max(48, titleRight - titleLeft);
        const nameLabel = mkLabel(card, def.name, compact ? 14 : 16,
            dim ? UI.dim : UI.text, (titleLeft + titleRight) / 2, headerY,
            titleW, compact ? 22 : 26, { align: 'left', bold: true, wrap: false });
        nameLabel.overflow = Label.Overflow.SHRINK;
        const badge = mkNode(card, 'DiscountBadge', badgeX, headerY, badgeR * 2, badgeR * 2);
        const bg = badge.addComponent(Graphics);
        bg.fillColor = uiHex('#3A2412', dim ? 150 : 245);
        bg.circle(0, 0, badgeR); bg.fill();
        bg.lineWidth = 1.8; bg.strokeColor = uiHex(dim ? '#5B5346' : '#D6A44D');
        bg.circle(0, 0, badgeR); bg.stroke();
        mkLabel(badge, shopDiscountText(def), compact ? 12 : 14,
            dim ? UI.dim : '#FFD77B', 0, 0, badgeR * 2 - 4, badgeR + 4,
            { bold: true, wrap: false });

        const priceH = compact ? 38 : 42;
        const priceY = -h / 2 + (compact ? 27 : 31);
        const priceTop = priceY + priceH / 2;
        const headerBottom = headerY - (compact ? 13 : 15);
        const middleTop = headerBottom - 4;
        const middleBottom = priceTop + 4;
        const middleAvail = Math.max(0, middleTop - middleBottom);
        const baseIconH = compact ? 28 : 48;
        const amountH = compact ? 18 : 22;
        const remainH = compact ? 15 : 18;
        const baseIconGap = compact ? 2 : 5;
        const amountRemainGap = compact ? 0 : 2;
        let iconH = Math.min(baseIconH, Math.max(0,
            middleAvail - amountH - remainH - amountRemainGap - baseIconGap));
        // 空间过少时不绘制小图标和图标间距，避免数量、余量与标题或价格重叠。
        const showIcon = iconH >= 16;
        if (!showIcon) iconH = 0;
        const iconAmountGap = showIcon ? baseIconGap : 0;
        const middleH = iconH + iconAmountGap + amountH + amountRemainGap + remainH;
        const groupTop = (middleTop + middleBottom) / 2 + middleH / 2;
        const iconY = groupTop - iconH / 2;
        const amountY = iconH > 0
            ? iconY - iconH / 2 - iconAmountGap - amountH / 2
            : groupTop - amountH / 2;
        const remainY = amountY - amountH / 2 - amountRemainGap - remainH / 2;

        if (showIcon) {
            mkRect(card, '#090C0D', 0, iconY, compact ? 42 : 64, iconH, 235, 8, accent, 1.4);
            const frame = def.kind === 'gold' ? this.sf('mainicon/gold')
                : def.kind === 'stamina' ? this.sf('mainicon/stamina')
                    : def.kind === 'skinFragments' ? this.sf('mainicon/soul') : null;
            if (def.kind === 'skinFragments' && frame) {
                this.mkSoulIcon(card, 0, iconY, iconH - 4);
            } else if (frame) {
                const frameNode = mkSprite(card, frame, 0, iconY,
                    def.kind === 'gold' ? (compact ? 40 : 54) : iconH - 6,
                    def.kind === 'gold' ? iconH * 0.58 : iconH - 6);
                if (def.kind === 'gold') frameNode.node.angle = 65;
            } else {
                mkSigil(card, def.icon, 0, iconY, Math.min(40, iconH - 6), accent, dim ? 110 : 245);
            }
        }
        const amountLabel = mkLabel(card, def.amountText, compact ? 13 : 15,
            dim ? UI.dim : '#E9DFCA', 0, amountY, w - 16, amountH,
            { bold: true, wrap: false });
        amountLabel.overflow = Label.Overflow.SHRINK;
        const remainLabel = mkLabel(card,
            item.soldOut ? '今日已售罄' : `今日剩余 ${item.remaining}/${def.dailyLimit}`,
            compact ? 10 : 12, item.soldOut ? '#D7B26B' : UI.dim,
            0, remainY, w - 14, remainH, { wrap: false });
        remainLabel.overflow = Label.Overflow.SHRINK;

        mkRect(card, '#090806', 0, priceY, w - 14, priceH, 235, 7, '#4C3C27', 1);
        const priceText = GD.formatNum(item.price);
        const priceFont = compact ? 20 : 22;
        let priceTextW = 0;
        for (const ch of priceText) {
            priceTextW += /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/.test(ch)
                ? priceFont : priceFont * 0.58;
        }
        priceTextW = Math.min(priceTextW + 4, w - 58);
        const priceGroupW = 20 + 6 + priceTextW;
        const priceGroupLeft = -priceGroupW / 2;
        mkSigil(card, 'gem', priceGroupLeft + 10, priceY, 20,
            '#79BFE4', dim ? 100 : 245);
        const priceLabel = mkLabel(card, priceText, priceFont,
            item.soldOut ? UI.dim : item.affordable ? '#EAF4FA' : '#E8897C',
            priceGroupLeft + 26 + priceTextW / 2, priceY, priceTextW, priceH - 6,
            { align: 'left', bold: true, wrap: false });
        priceLabel.overflow = Label.Overflow.SHRINK;

        if (item.soldOut) {
            const coverTop = headerBottom - 3;
            const coverBottom = priceTop + 3;
            const coverH = Math.max(30, coverTop - coverBottom);
            const coverY = (coverTop + coverBottom) / 2;
            mkRect(card, '#080807', 0, coverY, w - 14, coverH, 165, 8);
            mkLabel(card, '已售罄', compact ? 20 : 24, '#E7DCC7', 0, coverY,
                w - 20, 36, { bold: true, wrap: false });
        }
    }

    // ===== 通关奖励：居中面板，通过底部返回按钮离开 =====
    private showAchievements(initialOffset = -1): void {
        const W = this.W, H = this.H;
        const theme = UI_THEMES.achievements;
        const ov = this.openScreen('Achievements', () => this.showMenu(), { theme });
        const overall = getStageRewardSummary();

        const panelW = 680;
        const panelH = Math.max(600, H - 150);
        const panelTop = panelH / 2;
        // 成长面板整体收小，给背景与底部返回按钮留出更多空间。
        const panelScale = Math.max(0.52, Math.min(0.88, (W - 82) / panelW, (H - 220) / panelH));
        const panel = mkNode(ov, 'AchvPanel', 0, 16, panelW, panelH);
        panel.setScale(panelScale, panelScale, 1);
        panel.addComponent(BlockInputEvents);
        mkCard(panel, 0, 0, panelW, panelH, {
            fill: '#100D0D', fillAlpha: 224, topFill: '#30231D', bottomFill: '#080708',
            stroke: '#A18463', strokeWidth: 1.8, radius: 16,
            glow: '#D8B18A', glowAlpha: 30,
        });

        const top = panelH / 2;
        mkPageHeader(panel, '成长', top, null, '',
            { ornaments: false, divider: false, theme });
        mkLabel(panel, `已通关 ${overall.cleared} / 100 关 · 已领取 ${overall.claimed} 份奖励`,
            18, UI.muted, 0, top - 112, panelW - 60, 26, { bold: true });
        mkBar(panel, 0, top - 142, panelW - 104, 9, overall.cleared / overall.total, {
            from: '#6E0000', to: '#D8AE58', glow: overall.cleared >= overall.total,
        });
        mkButton(panel, overall.claimable > 0 ? `一键领取（${overall.claimable}）` : '暂无可领取奖励',
            0, top - 185, () => {
                if (this.growthAdStage !== null) return;
                const result = claimAllStageRewards();
                if (result.claimed <= 0) return;
                audioMgr.play('reward', 0.75, 120);
                this.showAchievements(initialOffset);
                this.toast(`已领取 ${result.claimed} 关 · 财宝 +${result.reward.treasure} · 攻击 +${result.reward.attack} · 生命 +${result.reward.hp}`);
            }, {
                variant: overall.claimable > 0 ? 'primary' : 'disabled',
                width: panelW - 64, height: 54, fontSize: 21, enabled: overall.claimable > 0,
            });

        this.buildAchvPage(panel, initialOffset);
        this.mkReturnButton(panel, () => this.goBack(), 0, -panelH / 2 + 32,
            { width: 220, height: 42, fontSize: 18, flat: true });
        animateScreenIn(ov);
    }

    private showLeaderboard(): void {
        const agreed = save.privacyConsent === 'agreed';
        const W = this.W, H = this.H, top = H / 2 - wxTopInset();
        // 每次从主界面进入时刷新全网数据；页签内部切换保留缓存
        const fromMenu = !(this.overlay && this.overlay.isValid && this.overlay.name === 'Leaderboard');
        // 赤血蛮荒榜单：提亮背景底色与暖铜面板，避免整页发黑。
        const lbTheme: UITheme = {
            ...UI_THEMES.leaderboard,
            accent: '#FFD0A0', deep: '#A95A43', surface: '#3B1A15',
        };
        const screen = this.openScreen('Leaderboard', () => this.showMenu(), {
            theme: lbTheme, accent: '#E58961',
        });
        if (fromMenu) {
            this.lbCache = {};
            if (agreed) syncLeaderboardIdentity();
        }
        const panelW = W - 88;
        const panelTop = top - 34, panelBottom = -H / 2 + BOTTOM_RETURN_BAR_HEIGHT + 4;
        const safeCenterY = (top - H / 2) / 2;
        // 标题外沿与底部返回区比主底板更靠外，居中时必须计入这两部分。
        const contentTop = top - 18;
        const contentBottom = -H / 2 + BOTTOM_RETURN_BAR_HEIGHT - 13;
        const lbContentH = contentTop - contentBottom;
        const safeH = top + H / 2;
        // 令左右留白与安全区内的上下留白相等；高宽接近时保留可读的最小尺寸。
        const balancedScale = (safeH - W) / Math.max(1, lbContentH - panelW);
        const lbScale = Math.max(0.78, Math.min(0.94,
            Number.isFinite(balancedScale) && balancedScale > 0 ? balancedScale : 0.88));
        const ov = mkNode(screen, 'LeaderboardContent', 0, 0, W, H);
        ov.setScale(lbScale, lbScale, 1);
        ov.setPosition(0, safeCenterY - (contentTop + contentBottom) / 2 * lbScale, 0);
        mkCard(ov, 0, (panelTop + panelBottom) / 2, panelW, panelTop - panelBottom, {
            fill: '#2A1512', topFill: '#5E2B21', bottomFill: '#1B0E0C',
            stroke: '#E0A375', strokeWidth: 2.4, radius: 12, glow: '#FFB070', glowAlpha: 30,
        });
        // 面板内部吞掉触摸，避免操作榜单时穿透到下层界面。
        const panelInputTop = contentTop;
        const panelInput = mkNode(ov, 'LeaderboardPanelInput', 0,
            (panelInputTop + panelBottom) / 2, panelW, panelInputTop - panelBottom);
        panelInput.addComponent(BlockInputEvents);
        mkRect(ov, '#D99A72', 0, panelTop - 26, panelW - 34, 2, 170);
        mkRect(ov, '#B8775C', 0, panelBottom + 16, panelW - 34, 2, 180);
        for (const sx of [-1, 1]) {
            for (const sy of [panelTop - 22, panelBottom + 22]) {
                const rivet = mkNode(ov, 'RankingRivet', sx * (panelW / 2 - 16), sy, 12, 12);
                const rg = rivet.addComponent(Graphics);
                rg.fillColor = uiHex('#F2C49F'); rg.circle(0, 0, 4); rg.fill();
                rg.fillColor = uiHex('#5A2A20'); rg.circle(1, -1, 1.5); rg.fill();
            }
        }
        mkCard(ov, 0, top - 70, panelW - 62, 104, {
            fill: '#4A241C', topFill: '#9C4E35', bottomFill: '#32160F',
            stroke: '#FFD0A0', strokeWidth: 2, radius: 10, glow: '#FFD0A0', glowAlpha: 32,
        });
        mkSigil(ov, 'trophy', 0, top - 30, 27, '#FFE1C5', 240);
        mkLabel(ov, '排 行 榜', 52, '#FFF0DC', 0, top - 69, panelW - 190, 66, { bold: true, wrap: false });
        mkLabel(ov, 'R A N K I N G', 16, '#F7C69B', 0, top - 108, 300, 24, { bold: true, wrap: false });
        const category = this.lbKind;
        const isStage = category === 'stage';
        this.leftLabel(ov, agreed ? '全服玩家永久进度' : '未开启云端榜单 · 仅显示个人进度',
            13, agreed ? '#B8F0C6' : '#FFC2B0', -W / 2 + 50, top - 139, panelW - 100, 24);

        const cacheKey = `${category}_${this.lbPeriod}`;
        const onlineData = this.lbCache[cacheKey];
        if (agreed && !onlineData && !this.lbLoading) this.loadLb(this.lbPeriod);

        const stageProgress = currentStageProgress();
        const stageScore = stageProgress.stage;
        const waveScore = stageProgress.wave;
        const powerScore = currentPowerScore();
        let myValue = isStage ? stageScore : powerScore;
        let myWave = waveScore;
        let myRank = 0;
        let subText = '';
        let raw: { rank: number; name: string; avatarUrl?: string; kills: number; time: number; speed: number;
            stage?: number; wave?: number; power?: number; me?: boolean }[] = [];

        if (agreed && onlineData?.online) {
            myValue = (isStage ? onlineData.myStage : onlineData.myPower) || 0;
            myWave = onlineData.myWave || 0;
            myRank = onlineData.myRank;
            subText = onlineData.note;
            raw = onlineData.entries.map((r, i) => ({
                rank: r.rank || i + 1, name: r.name, avatarUrl: r.avatarUrl || '',
                kills: r.kills, time: r.time,
                speed: r.speed || 1, stage: r.stage || 0, wave: r.wave || 0,
                power: r.power || 0, me: r.me === true,
            }));
        } else if (!agreed) {
            subText = '开启云端榜单后可查看全服排名';
        } else {
            subText = onlineData?.note
                || (this.lbLoading ? '正在连接全服榜单…' : '全服榜单暂未开放');
        }

        const bestLabel = isStage ? '我的关卡 / 波数' : '我的攻击力';
        mkLabel(ov, subText, 14, '#D8B9A9', 0, top - 164, W - 104, 22, { wrap: false });

        // 前三名采用金 / 银 / 铜独立奖台，冠军居中且卡面更高；只改变展示，不改变排序。
        const podium = [
            { slot: raw[1], rank: 2, x: -194, y: top - 286, w: 174, h: 214, color: '#D8ECF8', fill: '#24404F' },
            { slot: raw[0], rank: 1, x: 0, y: top - 296, w: 190, h: 244, color: '#FFE08A', fill: '#5A3B1C' },
            { slot: raw[2], rank: 3, x: 194, y: top - 286, w: 174, h: 214, color: '#F5B48A', fill: '#4A2A1D' },
        ];
        podium.forEach(p => {
            const ghost = !p.slot;
            const name = p.slot ? this.lbDisplayName(p.slot) : '虚位以待';
            const avatarUrl = p.slot ? this.lbDisplayAvatar(p.slot) : '';
            const card = mkCard(ov, p.x, p.y, p.w, p.h, {
                fill: ghost ? '#2A1813' : p.fill,
                topFill: ghost ? '#42261E' : p.color,
                bottomFill: ghost ? '#1F110E' : '#2A1712', stroke: ghost ? '#8A5A48' : p.color,
                strokeWidth: p.rank === 1 ? 2.4 : 1.8, radius: 12,
                glow: ghost ? undefined : p.color, glowAlpha: p.rank === 1 ? 64 : 38, shadow: true,
            });
            mkSigil(card, p.rank === 1 ? 'crown' : 'shield', 0, p.h / 2 - 25,
                p.rank === 1 ? 34 : 28, ghost ? '#B0806A' : p.color, 240);
            const avatarY = p.h / 2 - 58;
            const avatarR = p.rank === 1 ? 31 : 28;
            const avatar = mkNode(card, 'RankAvatar', 0, avatarY, avatarR * 2, avatarR * 2);
            const ag = avatar.addComponent(Graphics);
            ag.fillColor = uiHex(ghost ? '#2E1A14' : '#3A2119'); ag.circle(0, 0, avatarR); ag.fill();
            ag.lineWidth = 3; ag.strokeColor = uiHex(ghost ? '#8A5A48' : p.color, 235);
            ag.circle(0, 0, avatarR); ag.stroke();
            ag.lineWidth = 1; ag.circle(0, 0, avatarR - 6); ag.stroke();
            mkLabel(avatar, ghost ? '？' : (Array.from(name)[0] || '战'), 25,
                ghost ? '#B0806A' : p.color, 0, 0, avatarR * 2 - 10, 42, { bold: true, wrap: false });
            if (!ghost && avatarUrl) {
                const avatarImage = mkSprite(avatar, null, 0, 0, avatarR * 2 - 6, avatarR * 2 - 6);
                this.paintAvatar(avatarImage, avatarUrl);
            }
            const shortName = name.length > 6 ? `${name.slice(0, 6)}…` : name;
            const nameY = p.h / 2 - 110;
            mkLabel(card, shortName, 18, ghost ? '#C7A18D' : '#FFF0DC',
                0, nameY, p.w - 18, 24, { bold: !ghost, wrap: false });
            mkLabel(card, p.slot
                ? (isStage ? `第 ${p.slot.stage || 0} 关` : `${GD.formatNum(p.slot.power || 0)} 攻击`)
                : '—', 19, ghost ? '#A9806C' : p.color, 0, nameY - 26, p.w - 18, 24,
                { bold: true, wrap: false });
            mkLabel(card, p.slot && isStage
                ? `${p.slot.wave || 0} 波`
                : ghost ? '等待挑战者' : '基础攻击', 12,
            ghost ? '#A9806C' : '#E3C4B2', 0, -50, p.w - 16, 16, { wrap: false });
            mkLabel(card, `${p.rank}`, p.rank === 1 ? 40 : 36,
                ghost ? '#8A6452' : p.color, 0, -p.h / 2 + 27, 82, 38, { bold: true, wrap: false });
        });

        // 第 4 名起使用紧凑金属榜单行，显示分类主数值与另一项永久进度。
        // 固定排名卡上移，避免与底部「关卡榜 / 攻击榜」页签重叠遮挡。
        const ownH = 70, ownY = -H / 2 + 188;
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
                fill: ghost ? '#2A1813' : mine ? '#5C3A20' : (i % 2 ? '#36211A' : '#3F2820'),
                topFill: mine ? '#8A5A2E' : '#573428',
                stroke: ghost ? '#6B463A' : mine ? '#FFD0A0' : '#B57A5E',
                strokeWidth: mine ? 1.6 : 1.1, radius: 8, shadow: false,
            });
            const left = -rowW / 2 + padX;
            const medal = mkNode(row, 'RankHex', left + 22, 0, 42, 42);
            const mg = medal.addComponent(Graphics);
            mg.fillColor = uiHex(ghost ? '#3A211A' : '#7A4630');
            mg.moveTo(-18, 10); mg.lineTo(0, 20); mg.lineTo(18, 10);
            mg.lineTo(18, -10); mg.lineTo(0, -20); mg.lineTo(-18, -10); mg.close(); mg.fill();
            mg.lineWidth = 1; mg.strokeColor = uiHex(ghost ? '#6B463A' : '#D99A72'); mg.stroke();
            mkLabel(medal, `${rank}`, 18, ghost ? '#A9806C' : '#FFF0DC', 0, 0, 36, 30, { bold: true, wrap: false });
            const name = ghost ? '虚位以待' : this.lbDisplayName(slot);
            const avatarUrl = ghost ? '' : this.lbDisplayAvatar(slot);
            const avatar = mkCard(row, left + rankW + 20, 0, 38, 38, {
                fill: ghost ? '#2E1A14' : '#4A2A20', stroke: ghost ? '#6B463A' : '#E0A375',
                strokeWidth: 1.2, radius: 5, shadow: false,
            });
            mkLabel(avatar, ghost ? '' : (Array.from(name)[0] || '战'), 17,
                ghost ? '#A9806C' : '#FFF0DC', 0, 0, 32, 30, { bold: true, wrap: false });
            if (!ghost && avatarUrl) {
                const avatarImage = mkSprite(avatar, null, 0, 0, 34, 34);
                this.paintAvatar(avatarImage, avatarUrl);
            }
            const shownName = name.length > 8 ? `${name.slice(0, 8)}…` : name;
            this.leftLabel(row, shownName, 19, ghost ? '#B8907C' : '#FFF0DC',
                left + rankW + avatarW, 0, nameW, 34, !ghost && mine);
            mkLabel(row, ghost ? '—' : (isStage ? `${slot.wave || 0} 波` : '基础攻击'), 14,
                ghost ? '#A9806C' : '#E3C4B2',
                left + rankW + avatarW + nameW + detailW / 2, 0, detailW, 30, { wrap: false });
            mkLabel(row, ghost ? '—' : (isStage ? `第 ${slot.stage || 0} 关` : `${GD.formatNum(slot.power || 0)}`), 18,
                ghost ? '#A9806C' : '#FFE1C5',
                left + rankW + avatarW + nameW + detailW + valueW / 2, 0, valueW, 34,
                { align: 'right', bold: !ghost, wrap: false });
        }

        // 固定自己的排名卡，滚动榜单时仍能看到个人位置。
        const own = mkCard(ov, 0, ownY, rowW, ownH, {
            fill: '#5A341F', topFill: '#A05E36', bottomFill: '#3A1F14',
            stroke: '#FFC78F', strokeWidth: 1.8, radius: 9, glow: '#FFB070', glowAlpha: 30, shadow: false,
        });
        mkLabel(own, myRank > 0 ? `${myRank}` : '—', 25, '#FFF0DC',
            -rowW / 2 + 28, 7, 46, 36, { bold: true, wrap: false });
        this.leftLabel(own, '我的排名', 12, '#F0C7A6', -rowW / 2 + 7, -22, 58, 18);
        const myName = save.leaderboardAnonymous ? '匿名战士'
            : (save.nicknameSource === 'wechat' && save.nickname ? save.nickname : '微信玩家');
        const ownAvatarX = -rowW / 2 + 82;
        const ownAvatar = mkCard(own, ownAvatarX, 0, 46, 46, {
            fill: '#3A2119', stroke: '#FFD0A0', strokeWidth: 1.2, radius: 7, shadow: false,
        });
        mkLabel(ownAvatar, Array.from(myName)[0] || '战', 20, '#FFE1C5', 0, 0, 38, 32,
            { bold: true, wrap: false });
        if (!save.leaderboardAnonymous && save.wxAvatarUrl) {
            this.paintAvatar(mkSprite(ownAvatar, null, 0, 0, 42, 42), save.wxAvatarUrl);
        }
        this.leftLabel(own, myName, 21, '#FFF0DC', -rowW / 2 + 118, 8, 176, 32, true);
        this.leftLabel(own, bestLabel, 13, '#F0C7A6', -rowW / 2 + 118, -20, 176, 20);
        mkLabel(own, isStage ? `第 ${myValue} 关 · ${myWave} 波` : `${GD.formatNum(myValue)} 攻击`, 21, '#FFF0DC',
            rowW / 2 - 100, 0, 170, 38, { align: 'right', bold: true, wrap: false });

        const segW = 258, segY = -H / 2 + 102;
        [{ key: 'stage' as const, name: '关卡榜', icon: 'crown' as const },
            { key: 'power' as const, name: '攻击榜', icon: 'sword' as const }].forEach((item, i) => {
            const on = this.lbKind === item.key;
            const x = (i === 0 ? -1 : 1) * (segW / 2 + 6);
            const tab = mkTab(ov, item.name, x, segY, segW, 58, on, () => {
                if (this.lbKind === item.key) return;
                this.lbKind = item.key;
                this.showLeaderboard();
            }, { fontSize: 23, theme: lbTheme });
            mkSigil(tab, item.icon, -segW / 2 + 36, 1, 24, on ? '#FFF0DC' : '#D9B09C', 240);
        });
        this.mkReturnButton(screen, () => this.goBack(), 0, -H / 2 + 32,
            { width: 220, height: 42, fontSize: 18 });
        animateScreenIn(screen);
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

    // ===== 100 关纵向列表：每关一份财宝 + 攻击 + 生命，可看广告双倍 =====
    private buildAchvPage(ov: Node, initialOffset = -1): void {
        const W = ov.getComponent(UITransform)?.width || this.W;
        const H = ov.getComponent(UITransform)?.height || this.H;
        const top = H / 2;
        const cardW = W - 44;
        const gap = 10;
        const rowH = 92;
        const listTop = top - 224;
        const listBottom = -H / 2 + 104;
        const listH = Math.max(150, listTop - listBottom);
        const tracks = STAGE_REWARDS
            .map(def => getStageRewardProgress(def.stage))
            .filter((p): p is NonNullable<typeof p> => p !== null);
        const contentH = tracks.length * (rowH + gap) + 42;
        const maxScroll = Math.max(0, contentH - listH);
        let offset = Math.max(0, Math.min(maxScroll, Math.floor(initialOffset) || 0));
        if (initialOffset < 0) {
            const focusIndex = Math.max(0, tracks.findIndex(p => p.claimable || !p.cleared));
            offset = Math.max(0, Math.min(maxScroll, focusIndex * (rowH + gap) - 12));
        }
        const list = this.scrollList(ov, 0, (listTop + listBottom) / 2, W - 24,
            listH, contentH, offset);
        const bind = (node: Node, cb: () => void) => this.tapInView(list.view, node, cb);

        tracks.forEach((p, index) => {
            const def = p.def;
            const y = contentH / 2 - 12 - rowH / 2 - index * (rowH + gap);
            const card = mkCard(list.content, 0, y, cardW, rowH, {
                fill: SOLID_CARD_FILLS[index % SOLID_CARD_FILLS.length],
                stroke: p.claimable ? '#E2B85C' : p.claimed ? '#5A513D' : '#393735',
                strokeWidth: p.claimable ? 1.8 : 1,
                radius: 10,
                accent: p.claimable ? '#E8B95C' : '#6F6552',
                glow: p.claimable ? '#D8AE58' : undefined,
                glowAlpha: p.claimable ? 32 : 0,
                shadow: false,
            });

            this.leftLabel(card, `第 ${def.stage} 关`, 22,
                p.claimed ? '#A99C82' : p.claimable ? UI.gold : UI.text,
                -cardW / 2 + 22, 22, 140, 30, true);
            this.leftLabel(card, `财宝 +${def.treasure}  攻击 +${def.attack}  生命 +${def.hp}`, 15,
                p.claimed ? '#77705F' : p.claimable ? '#A9DFB9' : UI.muted,
                -cardW / 2 + 22, -17, 350, 26, p.claimable);
            mkLabel(card, p.claimed ? '已领取' : p.claimable ? '可领取' : '未通关', 14,
                p.claimed ? UI.success : p.claimable ? '#F0CE7D' : UI.dim,
                178, 22, 120, 22,
                { align: 'right', bold: p.claimable, wrap: false });

            const grant = (doubled: boolean): void => {
                const result = claimStageReward(def.stage, doubled);
                if (!result.ok || !result.reward) {
                    this.toast(result.reason === 'claimed' ? '该关奖励已领取' : '请先通关该关卡');
                    return;
                }
                audioMgr.play('reward', 0.65, 120);
                const reward = result.reward;
                if (this.overlay?.isValid && this.overlay.name === 'Achievements') {
                    this.showAchievements(list.getOffset());
                }
                this.toast(`第 ${def.stage} 关${doubled ? '双倍' : ''} · 财宝 +${reward.treasure} · 攻击 +${reward.attack} · 生命 +${reward.hp}`);
            };

            mkButton(card, p.claimed ? '已领取' : p.claimable ? '领取' : '未解锁',
                132, -18, () => {
                    if (!p.claimable || this.growthAdStage !== null) return;
                    grant(false);
                }, {
                    variant: p.claimed || !p.claimable ? 'disabled' : 'primary',
                    width: 82, height: 44, fontSize: 17,
                    enabled: p.claimable, bind,
                });
            const localAdMock = isLocalGrowthAdMock();
            mkButton(card, localAdMock ? '模拟双倍' : '广告双倍', 242, -18, () => {
                if (!p.claimable || this.growthAdStage !== null) return;
                this.growthAdStage = def.stage;
                const adPromise = localAdMock
                    ? showLocalGrowthAdMock()
                    : showRewardedAd(REWARDED_AD_UNIT_GROWTH);
                adPromise.then(adResult => {
                    if (this.growthAdStage === def.stage) this.growthAdStage = null;
                    if (adResult !== 'completed') {
                        this.toast(adResult === 'unavailable' ? '广告暂不可用，未发放双倍奖励' : '未完整观看广告，未发放双倍奖励');
                        return;
                    }
                    grant(true);
                }).catch(() => {
                    if (this.growthAdStage === def.stage) this.growthAdStage = null;
                    this.toast('广告播放失败，未发放双倍奖励');
                });
            }, {
                variant: p.claimed || !p.claimable ? 'disabled' : 'secondary',
                width: 112, height: 44, fontSize: 15,
                enabled: p.claimable, bind,
            });
        });

        mkLabel(list.content, '通关后领取 · 每关一次 · 普通领取与广告双倍二选一', 14, UI.dim,
            0, -contentH / 2 + 18, cardW, 22, { wrap: false });
    }

    // ===== 武器：圣剑 / 战意矩阵 + 皮肤，共用战魂，整页滚动 =====
    private showMatrixGrowth(initialOffset = 0): void {
        const W = this.W, H = this.H, top = H / 2 - wxTopInset();
        const ov = this.openScreen('MatrixGrowth', () => this.showMenu(), { theme: UI_THEMES.skins });
        mkPageHeader(ov, '武器', top, () => this.showMenu(), '',
            { ornaments: false, divider: false, theme: UI_THEMES.skins });
        const soulBadge = mkResourceBadge(ov, `战魂 ${GD.formatNum(save.skinFragments)}`,
            0, top - 118, 300, { icon: 'soul', iconFrame: this.sf('mainicon/soul'),
                iconW: 38, iconH: 48, color: '#E0C58D', fontSize: 19 });
        tap(soulBadge, () => this.toast('战魂可通过每 10 波宝箱与财宝商店获得', top - 166));

        // 圣剑/战意与两侧成长面板整体上移，收紧资源栏下方的空白；列表内部间距保持不变。
        const viewTop = top - 146;
        const viewBottom = -H / 2 + 96;
        const cardW = W - 64;
        const skinCardH = 184, skinGap = 16, skinStartD = 574;
        const contentH = skinStartD + GD.SKINS.length * (skinCardH + skinGap) + 24;
        const list = this.scrollList(ov, 0, (viewTop + viewBottom) / 2, W,
            viewTop - viewBottom, contentH, initialOffset);
        const cy = (distanceFromTop: number): number => contentH / 2 - distanceFromTop;
        const bind = (node: Node, cb: () => void): void => this.tapInView(list.view, node, cb);

        for (const kind of ['ult', 'rage'] as MatrixKind[]) {
            const def = MATRIX_DEFS[kind];
            const x = kind === 'ult' ? -174 : 174;
            this.mkMatrixDevice(list.content, x, cy(72), kind);
            mkLabel(list.content, kind === 'ult' ? '圣剑' : '战意', 22, def.color,
                x, cy(150), 260, 32, { bold: true, wrap: false });
        }

        const panelTopD = 180;
        const rowH = 56, rowGap = 2, panelPadY = 8;
        const visibleStats = MATRIX_DEFS.ult.stats.filter(stat => !stat.legacy);
        const panelH = panelPadY * 2 + visibleStats.length * rowH + (visibleStats.length - 1) * rowGap;
        const panelCenterD = panelTopD + panelH / 2;
        for (const kind of ['ult', 'rage'] as MatrixKind[]) {
            const def = MATRIX_DEFS[kind];
            const x = kind === 'ult' ? -174 : 174;
            mkCard(list.content, x, cy(panelCenterD), 342, panelH, {
                fill: METAL.base, topFill: METAL.raised, bottomFill: METAL.well,
                stroke: METAL.edgeSoft, strokeWidth: 1.6, level: 'card', shadow: false,
            });
            def.stats.filter(stat => !stat.legacy).forEach((stat, i) => {
                const y = cy(panelTopD + panelPadY + rowH / 2 + i * (rowH + rowGap));
                this.mkMatrixStatRow(list.content, kind, stat.key, x, y, 326, rowH, bind, () => {
                    this.showMatrixGrowth(list.getOffset());
                });
            });
        }
        mkLabel(list.content, '皮肤', 30, '#F2D99B', 0, cy(510), cardW, 36,
            { bold: true, wrap: false });
        mkLabel(list.content, '皮肤仅改变外观与武器尺寸，不影响战斗属性',
            15, UI.muted, 0, cy(540), cardW, 24, { wrap: false });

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
        const n = mkNode(parent, `MatrixDevice_${kind}`, x, y, 124, 124);
        const g = n.addComponent(Graphics);
        g.fillColor = uiHex('#111820', 240); g.circle(0, 0, 58); g.fill();
        g.lineWidth = 4; g.strokeColor = uiHex(color, 235); g.circle(0, 0, 58); g.stroke();

        const iconSize = 112;
        const iconNode = mkNode(n, 'CircleIcon', 0, 0, iconSize, iconSize);
        const mask = iconNode.addComponent(Mask);
        mask.type = Mask.Type.GRAPHICS_ELLIPSE;
        const art = mkNode(iconNode, 'IconArt', 0, 0, iconSize, iconSize);
        const skin = save.skins.selected;
        const fxKey = kind === 'ult' ? 'ultimate' : 'rage';
        const ownSf = this.sf(`fx/${skin}_${fxKey}`);
        const fxSf = ownSf || this.sf(`fx/default_${fxKey}`);
        if (fxSf) {
            // 与局内技能按钮使用同一皮肤贴图和内容框，裁成圆形后只保留武器技能图标。
            const trimMap = kind === 'ult' ? ULT_ICON_TRIM : RAGE_ICON_TRIM;
            const trim = (ownSf ? trimMap[skin] : trimMap.default) || trimMap.default;
            const [tx, ty, tw, th] = trim;
            const texW = fxSf.originalSize.width || (kind === 'ult' ? 704 : 448);
            const texH = fxSf.originalSize.height || (kind === 'ult' ? 704 : 448);
            const fit = iconSize / Math.max(tw, th);
            const offX = (texW / 2 - (tx + tw / 2)) * fit;
            const offY = ((ty + th / 2) - texH / 2) * fit;
            const icon = mkSprite(art, fxSf, offX, offY, texW * fit, texH * fit);
            icon.color = Color.WHITE;
        } else {
            mkSigil(art, kind === 'ult' ? 'sword' : 'skull', 0, 0, 58, color, 245);
        }
    }

    private mkMatrixStatRow(parent: Node, kind: MatrixKind, key: MatrixStatKey,
        x: number, y: number, w: number, rowH: number,
        bind?: (node: Node, cb: () => void) => void, onUpgraded?: () => void): void {
        const def = MATRIX_DEFS[kind];
        const stat = def.stats.find(s => s.key === key)!;
        const lv = getMatrixStatLevel(kind, key);
        const cost = getMatrixUpgradeCost(kind, key);
        const P = ACCOUNT_PANEL;
        const card = mkNode(parent, `MatrixStat_${kind}_${key}`, x, y, w, rowH);
        // 沿用主界面属性栏的配色与横向规格，进一步收紧图标和两行文字的上下间距。
        const statArt = this.sf(`staticon/${key}`);
        if (statArt) {
            const sp = mkStatIcon(card, statArt, key, P.iconX, 0, P.iconSize);
            sp.color = uiHex('#F0E2C7');
        } else if (key === 'attack' || key === 'haste' || key === 'critRate' || key === 'critDamage') {
            mkIcon(card, key, P.iconX, 0, 29, { color: '#F0E2C7' });
        } else {
            mkSigil(card, key === 'slow' ? 'shield' : 'hourglass', P.iconX, 0, 29, '#F0E2C7', 235);
        }
        const nameLabel = this.leftLabel(card, stat.name, P.nameFontSize, P.nameColor,
            P.textLeft, P.nameY, P.nameW, 30, true);
        nameLabel.enableWrapText = false;
        nameLabel.overflow = Label.Overflow.SHRINK;
        const valueLabel = this.leftLabel(card, matrixStatValue(kind, key, lv),
            P.valueFontSize, P.valueColor, P.textLeft, P.valueY, P.valueW, 26);
        valueLabel.enableWrapText = false;
        valueLabel.overflow = Label.Overflow.SHRINK;
        if (!this.mkSoulIcon(card, P.costIconX, 0, 21)) {
            mkSigil(card, 'soul', P.costIconX, 0, 21, '#E0C58D');
        }
        mkRect(card, '#08090A', P.costX, 0, P.costW, P.costH, 255, 6, '#514435', 1);
        const costLabel = mkLabel(card, cost === null ? '满级' : GD.formatNum(cost),
            cost === null ? 15 : 21, cost === null ? UI.dim : '#FFFFFF',
            P.costX, 0, P.costW - 6, 36, { bold: true, wrap: false });
        costLabel.overflow = Label.Overflow.SHRINK;
        const plus = mkCard(card, P.plusX, 0, P.plusSize, P.plusSize, {
            fill: cost === null ? METAL.raised : STATE.plusFill,
            topFill: cost === null ? '#4A4E55' : '#6DBB96',
            stroke: cost === null ? '#6A6F78' : '#9BDDC0',
            strokeWidth: 1.5, radius: 7, shadow: false,
        });
        mkLabel(plus, cost === null ? '—' : '+', 23, cost === null ? '#8F949C' : '#F2FFF6',
            0, 1, 28, 30, { bold: true, wrap: false });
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

    private buildDungeonResult(r: BattleResult, s: DungeonSettlement): void {
        const stage = r.stage!;
        const def = GD.getDungeonDef(stage.id)!;
        const W = this.W, H = this.H, top = H / 2;
        if (this.resultRoot && this.resultRoot.isValid) this.resultRoot.destroy();
        const root = mkNode(this.root!, 'DungeonResult', 0, 0, W, H);
        root.addComponent(BlockInputEvents);
        this.resultRoot = root;
        coverSprite(root, this.sf('bg/result_dawn') || this.sf('bg/main_blood') || this.sf('bg/result'), W, H);
        mkScrim(root, W, H, { edgeAlpha: 150 });
        const won = stage.won;
        const compact = H < 760;
        mkChip(root, `${GD.dungeonKindName(def.kind)} · ${def.tier} 阶`, 0, top - 54, 260,
            { color: def.color, fill: '#17130F', h: 36, fontSize: 17 });
        mkSigil(root, won ? 'crown' : 'skull', 0, top - (compact ? 88 : 102), compact ? 40 : 48,
            won ? UI.gold : UI.danger, 230);
        mkLabel(root, won ? '试炼通关' : '挑战失败', compact ? 40 : 46, won ? UI.gold : UI.danger,
            0, top - (compact ? 137 : 158), W - 60, 62, { bold: true, wrap: false });
        mkDivider(root, 0, top - (compact ? 170 : 190), 250, won ? UI.goldDeep : '#6E3E35');
        const reason = won ? (def.kind === 'boss' ? '超级 BOSS 已击破' : '守关 BOSS 已击破')
            : stage.reason === 'execution' ? '被狂暴 BOSS 近身处决'
                : stage.reason === 'timeout' ? '试炼时间耗尽'
                    : stage.reason === 'quit' ? '已主动退出' : '战斗阵亡';
        mkLabel(root, reason, 22, won ? UI.success : '#F0A092', 0, top - (compact ? 194 : 216),
            W - 70, 32, { bold: true, wrap: false });

        const statY = top - (compact ? 244 : 278);
        const statW = (W - 80) / 3;
        const statH = compact ? 76 : 86;
        const stats = [
            { label: '到达波次', value: `${stage.wave}/${stage.totalWaves}` },
            { label: '本次用时', value: GD.formatTime(r.timeSec) },
            { label: '击杀', value: GD.formatNum(r.kills) },
        ];
        stats.forEach((it, i) => {
            const x = -W / 2 + 40 + statW * (i + 0.5);
            mkCard(root, x, statY, statW - 10, statH,
                { fill: '#12100D', stroke: '#3D3327', radius: 12, shadow: false });
            mkLabel(root, it.label, 15, UI.muted, x, statY + statH / 2 - 23, statW - 18, 22);
            mkLabel(root, it.value, 23, UI.text, x, statY - 13, statW - 18, 32,
                { bold: true, wrap: false });
        });

        const cardW = W - 64;
        const cardH = compact ? 252 : 278;
        const cardY = statY - statH / 2 - (compact ? 12 : 18) - cardH / 2;
        const card = mkCard(root, 0, cardY, cardW, cardH, {
            fill: '#15110D', topFill: '#21180F',
            stroke: won ? '#7D642F' : '#653D34', radius: 16,
        });
        mkLabel(card, won ? (s.firstClear ? '首次通关奖励' : '通关奖励') : '本次未通关',
            26, won ? UI.gold : UI.danger, 0, cardH / 2 - 36, cardW - 48, 38,
            { bold: true, wrap: false });
        const rewardText = s.dailyRewarded
            ? this.dungeonRewardText(def, s)
            : won ? '本次通关奖励已发放' : '通关后可获得宠物 / 同名技能 / 战魂';
        mkLabel(card, rewardText, 21, s.dailyRewarded ? def.color : UI.muted,
            0, cardH / 2 - 70, cardW - 44, 30, { bold: true, wrap: false });
        mkRect(card, '#4A3A27', 0, cardH / 2 - 94, cardW - 52, 1, 180);
        const rows = [
            { label: '通关军资', value: `+${GD.formatNum(s.gold, true)}`, color: UI.gold },
            { label: '局内升级/刷新', value: `-${GD.formatNum(r.goldSpent || 0, true)} 军资`, color: UI.muted },
            {
                label: def.kind === 'pet' ? '宠物奖励' : def.kind === 'skill' ? '同名技能' : '战魂奖励',
                value: s.dailyRewarded
                    ? (def.kind === 'pet'
                        ? (s.petReward?.goldCompensation
                            ? `满级补偿 +${GD.formatNum(s.petReward.goldCompensation)}`
                            : `${s.petReward?.unlocked ? '解锁' : '同名 +1'} ${s.petReward?.name || ''}`)
                        : def.kind === 'skill'
                            ? (s.skillReward ? `${s.skillReward.name} ×${s.skillReward.amount}` : `同名技能 ×${Math.max(1, def.tier)} 个`)
                            : `+${s.rewardAmount}`)
                    : '未获得',
                color: s.dailyRewarded ? UI.success : UI.muted,
            },
            { label: '今日剩余', value: `${s.dailyRemaining} 次`, color: UI.muted },
            { label: '财宝', value: s.treasure > 0 ? `+${s.treasure}` : '0', color: '#79BFE4' },
        ];
        rows.forEach((row, i) => {
            const y = cardH / 2 - 122 - i * (compact ? 25 : 27);
            mkLabel(card, row.label, 17, UI.muted, -cardW / 2 + 28 + 90, y, 180, 26,
                { align: 'left', wrap: false });
            mkLabel(card, row.value, 18, row.color, 14, y, cardW - 56, 28,
                { align: 'right', bold: true, wrap: false });
        });

        this.mkReturnButton(root, () => this.showDungeon(), -W / 2 + 100, H / 2 - 54,
            { width: 168, height: 42, fontSize: 18, text: '返回副本' });
        const btnH = compact ? 68 : 76;
        const actionY = -H / 2 + 80 + btnH / 2;
        const next = GD.dungeonsOfKind(def.kind).find(d => d.tier === def.tier + 1);
        const canNext = won && next && isDungeonUnlocked(next);
        const actionText = canNext ? '挑战下一阶' : '再次挑战';
        mkButton(root, actionText, 0, actionY, () => this.startDungeon(canNext ? next!.id : def.id),
            { variant: 'primary', width: W - 64, height: btnH, fontSize: 25 });
        animateScreenIn(root);
    }

    private buildStageResult(r: BattleResult, s: StageSettlement): void {
        const stage = r.stage!;
        const def = GD.getStageDef(stage.id)!;
        const W = this.W, H = this.H, top = H / 2;
        if (this.resultRoot && this.resultRoot.isValid) this.resultRoot.destroy();
        const root = mkNode(this.root!, 'StageResult', 0, 0, W, H);
        root.addComponent(BlockInputEvents);
        this.resultRoot = root;
        coverSprite(root, this.sf('bg/result_dawn') || this.sf('bg/main_blood') || this.sf('bg/result'), W, H);
        mkScrim(root, W, H, { edgeAlpha: 150 });
        const won = stage.won;
        const compact = H < 760;
        mkChip(root, `第 ${def.id} 关`, 0, top - 54, 180,
            { color: UI.muted, fill: '#17130F', h: 36, fontSize: 17 });
        mkSigil(root, won ? 'crown' : 'skull', 0, top - (compact ? 82 : 94), compact ? 42 : 50,
            won ? UI.gold : UI.danger, 230);
        mkLabel(root, won ? '关卡胜利' : '挑战失败', compact ? 42 : 48, won ? UI.gold : UI.danger,
            0, top - (compact ? 132 : 150), W - 60, 64, { bold: true, wrap: false });
        mkDivider(root, 0, top - (compact ? 166 : 184), 250, won ? UI.goldDeep : '#6E3E35');
        const reason = won ? (def.bossKey ? '首领已击破' : '固定波次已清空')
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
            ? (s.firstClear ? `首通财宝 +${s.treasure}` : '首通财宝已领取')
            : s.refund > 0
                ? '旧门票返还 30%；局内升级与刷新已消耗的军资不返还'
                : '局内升级与刷新已消耗的军资不返还',
            18, UI.muted, 0, cardH / 2 - 70, cardW - 44, 28, { wrap: false });
        const dividerY = cardH / 2 - 96;
        mkRect(card, '#4A3A27', 0, dividerY, cardW - 52, 1, 180);
        const rows = [
            { label: '击杀 / 精英', value: `${GD.formatNum(r.kills)} / ${GD.formatNum(r.eliteKills)}` },
            { label: s.paid > 0 ? '旧门票消耗' : '出征体力', value: s.paid > 0 ? `-${GD.formatNum(s.paid, true)}` : `-${STAMINA_COST_PER_RUN}` },
            { label: '局内升级/刷新', value: `-${GD.formatNum(r.goldSpent || 0, true)} 军资`, color: UI.muted },
            { label: '通关财宝', value: won ? `+${s.treasure}` : '0', color: '#79BFE4' },
            { label: '军资净变化', value: `${s.net - (r.goldSpent || 0) >= 0 ? '+' : ''}${GD.formatNum(s.net - (r.goldSpent || 0), true)}`, color: s.net - (r.goldSpent || 0) >= 0 ? UI.success : UI.danger },
            { label: '当前军资', value: GD.formatNum(save.totalGold, true), color: UI.gold },
        ];
        const firstRowY = dividerY - 25;
        rows.forEach((row, i) => {
            const y = firstRowY - i * 25;
            mkLabel(card, row.label, 18, UI.muted, -cardW / 2 + 28 + 100, y, 200, 28, { align: 'left' });
            mkLabel(card, row.value, 20, row.color || UI.text, 0, y, cardW - 56, 28,
                { align: 'right', bold: true, wrap: false });
        });

        // 左下角返回按钮与下方重试 / 下一关操作均保留。
        const exitStageResult = (): void => {
            this.showMenu();
            if (won) this.showSortie(def.id);
        };
        this.mkReturnButton(root, exitStageResult, -W / 2 + 100, H / 2 - 54,
            { width: 168, height: 42, fontSize: 18, text: '返回关卡' });
        const actions: { text: string; primary: boolean; cb: () => void }[] = [];
        if (won && def.id < 100) actions.push({ text: '下一关', primary: true, cb: () => this.startStage(def.id + 1) });
        actions.push({ text: won ? '重打本关' : '重试本关', primary: !won || def.id === 100, cb: () => this.startStage(def.id) });
        const btnH = compact ? 70 : 78;
        const gap = 14;
        const actionY = -H / 2 + 83 + btnH / 2;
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
        // 微信分享：结算页一键分享战果；非微信环境给出提示
        const shareY = actionY - btnH / 2 - 12 - 23;
        const shareBtn = mkButton(root, '分享战果', 0, shareY, () => {
            const ok = shareAppMessage({
                title: resultShareText(won, def.id, stage.wave, Math.floor(r.kills || 0)),
            });
            if (!ok) this.toast('分享需在微信小游戏中打开');
        }, { variant: 'ghost', width: 240, height: 46, fontSize: 19 });
        if (!canShare()) shareBtn.active = false;
        animateScreenIn(root);
    }

    // ===== 结算 =====
    private showResult(r: BattleResult): void {
        const battle = this.battle;
        this.battle = null;
        if (r.stage?.dungeon) {
            const settled = settleDungeonAttempt(r.stage.attemptId, r.stage.won,
                r.timeSec, r.stage.wave, r.gold);
            // 只有首次成功结算才更新图鉴；重复结算不会重复写同一份最高等级。
            if (settled) {
                recordCardsBest(r.cards);
                persist();
            }
            setTimeout(() => {
                if (battle) battle.destroy();
                if (this.menuRoot && this.menuRoot.isValid) this.menuRoot.destroy();
                this.menuRoot = null;
                if (r.skipResult) {
                    this.showMenu();
                    if (!settled) this.toast('该副本账目已结算，未重复发放奖励');
                } else if (settled) this.buildDungeonResult(r, settled);
                else {
                    this.showDungeon();
                    this.toast('该副本账目已结算，未重复发放奖励');
                }
            }, 350);
            return;
        }
        if (r.stage) {
            const settled = settleStageAttempt(r.stage.attemptId, r.stage.won, r.timeSec, r.stage.wave, r.gold);
            if (settled) {
                recordCardsBest(r.cards);
                // 场次与最佳击杀只在这里写一次，避免重复结算重复计场
                save.totalGames += 1;
                save.bestKills = Math.max(save.bestKills, Math.floor(r.kills || 0));
                persist();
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
                if (r.skipResult) {
                    this.showMenu();
                    if (!settled) this.toast('该关卡账目已结算，未重复发放奖励');
                } else if (settled) this.buildStageResult(r, settled);
                else {
                    const stageId = r.stage!.id;
                    const won = r.stage!.won;
                    this.showMenu();
                    if (won) this.showSortie(stageId);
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
