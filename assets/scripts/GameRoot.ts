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
    BATTLE_CARD_ICONS, COLLECTION_BOTTOM_PAD, COLLECTION_CARD_H, COLLECTION_CARD_W,
    COLLECTION_ROW_H, COLLECTION_TOP_PAD, STAT_ICONS,
    formatSignCountdown, lbDisplayAvatar, lbDisplayName, signRewardButtonText,
} from './ui/uiCommon';
import type { CollectionEntry } from './ui/uiCommon';
import { BattleResultScreen } from './ui/screens/battleResultScreen';
import type { BattleResultHost } from './ui/screens/battleResultScreen';
import { MenuScreen } from './ui/screens/menuScreen';
import type { MenuScreenHost } from './ui/screens/menuScreen';
import { ShopScreen } from './ui/screens/shopScreen';
import type { ShopScreenHost } from './ui/screens/shopScreen';
import { CollectionScreen } from './ui/screens/collectionScreen';
import type { CollectionScreenHost } from './ui/screens/collectionScreen';
import { DungeonScreen } from './ui/screens/dungeonScreen';
import type { DungeonScreenHost } from './ui/screens/dungeonScreen';
import { SettingsScreen } from './ui/screens/settingsScreen';
import type { SettingsScreenHost } from './ui/screens/settingsScreen';
import { PageKit } from './ui/pageKit';
import type { PageKitHost } from './ui/pageKit';
import { AchievementScreen } from './ui/screens/achievementScreen';
import type { AchievementScreenHost } from './ui/screens/achievementScreen';
import { LeaderboardScreen } from './ui/screens/leaderboardScreen';
import type { LeaderboardScreenHost } from './ui/screens/leaderboardScreen';
import { MatrixScreen } from './ui/screens/matrixScreen';
import type { MatrixScreenHost } from './ui/screens/matrixScreen';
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
    UI, UI_THEMES, UITheme, BACK_BUTTON_PALETTE, animateScreenIn, coverSprite, drawBackdrop, innerPortrait, mkBar, mkButton, mkCard, mkChip,
    mkDivider, mkEmptyState, mkLabel, mkNode, mkPageHeader, mkRect, mkResourceBadge, mkSigil,
    mkSprite, mkSkillIcon, mkStatIcon, SKILL_ICON_SIZE, SkillIconSize, mkTab, panelPath, setOpacity, tap, wxTopInset, SigilKind,
    ICON_SIGIL, ICON_SIZE, mkIcon, IconKey,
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
// 技能图标统一预载：六项特训 + 局内卡，并保留已下架旧卡的兼容资源。
const SKILL_ART_KEYS = [
    'attack', 'hp', 'haste', 'lifesteal', 'critRate', 'critDamage',
    'blades', 'bladeHaste', 'volley', 'pierce', 'width', 'pierceMastery',
    'crit', 'cardLifesteal', 'execute', 'energy', 'warcry', 'chargeCore',
    'holySwordCd', 'rageExtend', 'slow', 'range', 'frostBounce',
] as const;

// 昵称由预设词池随机生成（前缀+主体 / 主体+后缀），不再接受自由文本输入。
// 生成结果仍会走本地敏感词/同音过滤与云端 msgSecCheck 兜底。

// 通关奖励配置与领取规则统一由 Achievements.ts 提供。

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
    // 运行期异常横幅：预览环境看不到控制台时，把第一条错误钉在屏幕顶部
    private errorBanner: Node | null = null;

    private installErrorGuard(): void {
        const g = globalThis as unknown as {
            __shardErrorGuard?: boolean;
            addEventListener?: (type: string, cb: (ev: unknown) => void) => void;
        };
        if (g.__shardErrorGuard) return;
        g.__shardErrorGuard = true;
        const report = (msg: string): void => {
            try { localStorage.setItem('__lastError', msg); } catch { /* 忽略存储异常 */ }
            this.showErrorBanner(msg);
        };
        g.addEventListener?.('error', (ev) => {
            const e = ev as { message?: string; error?: Error } | null;
            report(String(e?.message || e?.error?.stack || e?.error || 'unknown error'));
        });
        g.addEventListener?.('unhandledrejection', (ev) => {
            const e = ev as { reason?: unknown } | null;
            report(`Promise: ${String(e?.reason)}`);
        });
    }

    private showErrorBanner(msg: string): void {
        const root = this.root;
        if (!root || !root.isValid) return;
        if (this.errorBanner && this.errorBanner.isValid) this.errorBanner.destroy();
        const W = this.W;
        const panelW = W - 40;
        const node = mkNode(root, 'ErrorBanner', 0, this.H / 2 - 150, panelW, 220);
        const g = node.addComponent(Graphics);
        g.fillColor = uiHex('#1A0505', 235);
        g.roundRect(-panelW / 2, -110, panelW, 220, 10);
        g.fill();
        g.strokeColor = uiHex('#FF3B2F', 220);
        g.lineWidth = 2;
        g.roundRect(-panelW / 2, -110, panelW, 220, 10);
        g.stroke();
        mkLabel(node, '运行错误 · 点击关闭', 18, '#FF6B5A', 0, 80, panelW - 40, 30, { bold: true });
        mkLabel(node, msg.slice(0, 320), 14, '#FFD9D2', 0, -8, panelW - 40, 160, { wrap: true });
        node.addComponent(BlockInputEvents);
        tap(node, () => { if (node.isValid) node.destroy(); });
        this.errorBanner = node;
    }

    onLoad(): void {
        this.installErrorGuard();
        this.resultSys = new BattleResultScreen(this as unknown as BattleResultHost);
        this.menuSys = new MenuScreen(this as unknown as MenuScreenHost);
        this.shopSys = new ShopScreen(this as unknown as ShopScreenHost);
        this.collectionSys = new CollectionScreen(this as unknown as CollectionScreenHost);
        this.dungeonSys = new DungeonScreen(this as unknown as DungeonScreenHost);
        this.settingsSys = new SettingsScreen(this as unknown as SettingsScreenHost);
        this.pageSys = new PageKit(this as unknown as PageKitHost);
        this.achvSys = new AchievementScreen(this as unknown as AchievementScreenHost);
        this.lbSys = new LeaderboardScreen(this as unknown as LeaderboardScreenHost);
        this.matrixSys = new MatrixScreen(this as unknown as MatrixScreenHost);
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
            'hero/main': 'tex/hero/hero_main',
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

    // ===== 主界面委托 =====
    // 主界面组件与主界面页已拆到 ui/screens/menuScreen.ts。
    private menuSys!: MenuScreen;
    private shopSys!: ShopScreen;

    private showMenu(): void { this.menuSys.showMenu(); }
    private menuLocked(name: string): void { this.menuSys.menuLocked(name); }
    private mkMainArtIcon(parent: Node, key: string, x: number, y: number,
        w: number, h = w): Sprite | null {
        return this.menuSys.mkMainArtIcon(parent, key, x, y, w, h);
    }
    private mkSoulIcon(parent: Node, x: number, y: number, h: number): Sprite | null {
        return this.menuSys.mkSoulIcon(parent, x, y, h);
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

        const btnW = 214, btnH = 82, btnY = panelY - panelH / 2 + 128;
        const noMail = (): void => this.toast('暂无邮件');
        mkButton(ov, '全部已读', -120, btnY, noMail, {
            width: btnW, height: btnH, fontSize: 29, variant: 'secondary',
            palette: { fill: '#B9473C', stroke: '#201612', text: '#FFF4DF' }, strokeWidth: 3,
        });
        mkButton(ov, '一键领取', 120, btnY, noMail, {
            width: btnW, height: btnH, fontSize: 29, variant: 'secondary',
            palette: { fill: '#3F7C6B', stroke: '#151C18', text: '#FFF4DF' }, strokeWidth: 3,
        });
        // 返回按钮收进邮件面板内底部，不再铺屏幕底条压在主界面导航上。
        mkButton(panel, '返回主界面', 0, -panelH / 2 + 28, () => this.goBack(),
            { width: 184, height: 40, fontSize: 18, variant: 'secondary',
                palette: BACK_BUTTON_PALETTE, strokeWidth: 1.8 });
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
        // 返回按钮收进资源面板内底部，不再铺屏幕底条压在主界面导航上。
        mkButton(panel, '返回主界面', 0, -panelH / 2 + 26, () => this.goBack(),
            { width: 220, height: 42, fontSize: 18, variant: 'secondary',
                palette: BACK_BUTTON_PALETTE, strokeWidth: 1.8 });
        animateScreenIn(ov);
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

    // ===== 图鉴/等级/签到/挂机委托 =====
    // 四类养成页已拆到 ui/screens/collectionScreen.ts。
    private collectionSys!: CollectionScreen;

    private showSkills(scrollOffset = 0): void { this.collectionSys.showSkills(scrollOffset); }
    private showPets(scrollOffset = 0): void { this.collectionSys.showPets(scrollOffset); }
    private showAccountLevel(scrollToCurrent = true): void {
        this.collectionSys.showAccountLevel(scrollToCurrent);
    }
    private showDailySign(): void { this.collectionSys.showDailySign(); }
    private showIdleRewards(): void { this.collectionSys.showIdleRewards(); }

    // ===== 副本/出征委托 =====
    // 副本列表/详情/出征已拆到 ui/screens/dungeonScreen.ts。
    private dungeonSys!: DungeonScreen;
    private settingsSys!: SettingsScreen;

    private dungeonRewardText(def: GD.DungeonDef, settlement?: DungeonSettlement): string {
        return this.dungeonSys.dungeonRewardText(def, settlement);
    }
    private showDungeon(): void { this.dungeonSys.showDungeon(); }
    private startDungeon(id: number): void { this.dungeonSys.startDungeon(id); }
    private highestUnlockedStage(): number { return this.dungeonSys.highestUnlockedStage(); }
    private showSortie(stageId: number): void { this.dungeonSys.showSortie(stageId); }
    private startStage(id: number): void { this.dungeonSys.startStage(id); }


    // ===== 游戏设置（保存进度 / 进度历史 / 音量设置）=====
    // ===== 设置委托 =====
    // 设置与隐私已拆到 ui/screens/settingsScreen.ts。
    private showSettings(): void { this.settingsSys.showSettings(); }


    // ===== 成长 / 排行 / 牢笼（对齐原版 index.html 布局、配色与文案）=====
    // ===== 页面框架委托 =====
    // 开屏/返回/滚动/进度条等页框架已拆到 ui/pageKit.ts；各页面通过 host 回调这里。
    private pageSys!: PageKit;
    private achvSys!: AchievementScreen;
    private lbSys!: LeaderboardScreen;
    private matrixSys!: MatrixScreen;

    private leftLabel(parent: Node, text: string, size: number, color: string, leftX: number,
        y: number, w: number, h: number, bold = false): Label {
        return this.pageSys.leftLabel(parent, text, size, color, leftX, y, w, h, bold);
    }
    private applyScreenBackground(ov: Node, name: string, W: number, H: number): boolean {
        return this.pageSys.applyScreenBackground(ov, name, W, H);
    }
    private openScreen(name: string, onBack?: (() => void) | null,
        opt?: { accent?: string; hatch?: boolean; solid?: string; theme?: UITheme; transparent?: boolean }): Node {
        return this.pageSys.openScreen(name, onBack, opt);
    }
    private goBack(): void { this.pageSys.goBack(); }
    private mkReturnButton(parent: Node, onBack: () => void, _x: number, _y?: number,
        opt: { width?: number; height?: number; fontSize?: number; text?: string; flat?: boolean } | number = {},
        _legacyHeight?: number): Node {
        return this.pageSys.mkReturnButton(parent, onBack, _x, _y, opt, _legacyHeight);
    }
    private scrollList(parent: Node, x: number, y: number, w: number, h: number, contentH: number,
        initialOffset = 0): { view: Node; content: Node; getOffset: () => number } {
        return this.pageSys.scrollList(parent, x, y, w, h, contentH, initialOffset);
    }
    private paintProgress(fill: Node, barW: number, y: number, ratio: number, color: string): void {
        this.pageSys.paintProgress(fill, barW, y, ratio, color);
    }
    private tapInView(view: Node, btn: Node, cb: () => void): void { this.pageSys.tapInView(view, btn, cb); }


    // ===== 财宝商店：固定三列商品柜，每日限购 =====
    // ===== 商店/召唤委托 =====
    // 商店与抽卡已拆到 ui/screens/shopScreen.ts。
    private showShop(category: ShopCategory = this.shopCategory): void {
        this.shopSys.showShop(category);
    }
    /** 六项属性对应的纹章图标（抽卡结果等处要用） */
    statIcon(key: AccountStatKey): SigilKind { return STAT_ICONS[key]; }
    private showGacha(): void { this.shopSys.showGacha(); }
    private stopShopCountdown(): void { this.shopSys.stopShopCountdown(); }
    private stopGachaCountdown(): void { this.shopSys.stopGachaCountdown(); }
    private stopMenuIdleTick(): void { this.shopSys.stopMenuIdleTick(); }


    // ===== 通关奖励：居中面板，通过底部返回按钮离开 =====
    private showAchievements(initialOffset = -1): void {
        this.achvSys.showAchievements(initialOffset);
    }


    private showLeaderboard(): void { this.lbSys.showLeaderboard(); }

    // ===== 100 关纵向列表：每关一份财宝 + 攻击 + 生命，可看广告双倍 =====

    // ===== 武器：圣剑 / 战意矩阵 + 皮肤，共用战魂，整页滚动 =====
    private showMatrixGrowth(initialOffset = 0): void { this.matrixSys.showMatrixGrowth(initialOffset); }


    // ===== 结算页委托 =====
    // 副本结算 / 关卡结算 / 通用结果入口已拆到 ui/screens/battleResultScreen.ts。
    private resultSys!: BattleResultScreen;

    private buildDungeonResult(r: BattleResult, s: DungeonSettlement): void {
        this.resultSys.buildDungeonResult(r, s);
    }
    private buildStageResult(r: BattleResult, s: StageSettlement): void {
        this.resultSys.buildStageResult(r, s);
    }
    private showResult(r: BattleResult): void { this.resultSys.showResult(r); }

}

// touched 18:31:14
