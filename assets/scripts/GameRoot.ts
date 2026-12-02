import {
    _decorator, AssetManager, BlockInputEvents, Component, EditBox, EffectAsset, EventTouch, Graphics, Label, Mask,
    Material, Node, ResolutionPolicy, SpriteFrame, UITransform, Vec3, assetManager, resources, view,
} from 'cc';
import * as GD from './GameData';
import {
    save, loadSave, persist, refreshSkinUnlocks, writeManualSave,
    readSaveHistory, restoreSaveHistory, AWAKEN_MAX,
    readManualSave, requestResumeRun, clearRunSnapshot, hasRunSnapshot,
} from './SaveData';
import { audioMgr } from './AudioMgr';
import { Battle, BattleResult } from './Battle';
import { fetchLeaderboard, submitRun, LBData, rankGapForRun } from './LeaderboardService';
import {
    coverSprite, hex, mkLabel, mkNode, mkRect, mkSprite, tap,
} from './UIKit';

const { ccclass } = _decorator;

const K = 1.85;
const SKIN_FILE: Record<string, string> = {
    default: 'orc_hero',
    blademaster: 'skin_blademaster',
    thrall: 'skin_thrall',
    grom: 'skin_grom',
    warchief: 'skin_warchief',
};
const FX_SUFFIX: Record<string, string> = {
    default: '',
    blademaster: '_ice',
    thrall: '_thunder',
    grom: '_blood',
    warchief: '_holy',
};

// 昵称规则：对齐微信命名规则（最多 8 字、仅中文/英文/数字、禁止符号/表情/空格/违规词）
const NICKNAME_MAX = 8;
const NICKNAME_BANNED = ['傻逼', '傻b', '沙比', '妈的', '操你', '草泥马', '贱人', '婊子', '色情', '裸聊', '赌博', '毒品', '外挂', '代练', '官方', '管理员', '客服', 'fuck', 'shit', 'bitch', 'nigger', 'admin'];

// 成就定义（与原版 index.html 一致）
const ACHIEVEMENTS: { key: string; name: string; title: string; desc: string; check: () => boolean }[] = [
    { key: 'awakened', name: '觉醒者', title: '破晓之怒', desc: '首次触发狂暴', check: () => save.ragedOnce },
    { key: 'warcry', name: '战吼不熄', title: '雷霆战吼', desc: '单局连击 50 次', check: () => save.bestCombo >= 50 },
    { key: 'chainbreaker', name: '碎链者', title: '碎链者', desc: '累计获得军资破 1万', check: () => save.lifetimeGold >= 10000 },
    { key: 'tribelight', name: '部落之光', title: '部落之光', desc: '单局击杀破 500', check: () => save.bestKills >= 500 },
    { key: 'neverYield', name: '永不为奴', title: '永不为奴', desc: '累计击杀 5000', check: () => save.totalKills >= 5000 },
    { key: 'firstBattle', name: '初战告捷', title: '裂石之勇', desc: '完成首场战斗', check: () => save.totalGames >= 1 },
    { key: 'veteran', name: '百战老兵', title: '不折之骨', desc: '累计完成 10 场战斗', check: () => save.totalGames >= 10 },
    { key: 'combo30', name: '连斩如风', title: '断风之刃', desc: '单局连击 30 次', check: () => save.bestCombo >= 30 },
    { key: 'hunter', name: '猎潮者', title: '血月猎手', desc: '累计击杀 1000', check: () => save.totalKills >= 1000 },
    { key: 'hoarder', name: '拾荒酋长', title: '黄金之手', desc: '累计获得军资 3,000', check: () => save.lifetimeGold >= 3000 },
    { key: 'breaker', name: '破阵先锋', title: '崩阵之锤', desc: '单局击杀 200', check: () => save.bestKills >= 200 },
];

const LB_PERIODS = [
    { key: 'day', name: '日 榜', desc: '本机今日单局击杀' },
    { key: 'month', name: '月 榜', desc: '本机本月战绩累计' },
    { key: 'all', name: '总 榜', desc: '本机全部单局击杀' },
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
    private artBundle: AssetManager.Bundle | null = null;
    private heroEffect: EffectAsset | null = null;
    private fxEffect: EffectAsset | null = null;
    private toastNode: Node | null = null;
    private nicknameDialog: Node | null = null;
    private nickGuard = false;
    private lbPeriod = 'day';
    private lbOnline = false;
    private lbCache: Record<string, LBData> = {};
    private lbLoading = false;
    private lbReqId = 0;
    private campTab: 'talent' | 'awaken' = 'talent';

    onLoad(): void {
        view.setDesignResolutionSize(720, 1280, ResolutionPolicy.SHOW_ALL);
        const vs = view.getVisibleSize();
        this.W = vs.width;
        this.H = vs.height;
        const ut = this.node.getComponent(UITransform);
        if (ut) ut.setContentSize(this.W, this.H);

        loadSave();
        audioMgr.init();
        audioMgr.setEnabled(save.sfxOn);
        audioMgr.setMusicEnabled(save.musicOn);
        audioMgr.setSfxVolume(save.sfxVol);
        audioMgr.setMusicVolume(save.musicVol);

        this.root = mkNode(this.node, 'Root', 0, 0, this.W, this.H);
        const loadingBg = mkRect(this.root, '#060608', 0, 0, this.W, this.H, 255);
        const loading = mkLabel(this.root, '加载中…', 28, '#FFC857', 0, 0, 400, 60);

        this.loadAssets().then(() => {
            if (loadingBg.isValid) loadingBg.destroy();
            if (loading.node.isValid) loading.node.destroy();
            this.showMenu();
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
            'atlas/mob_skel': 'tex/atlas/mob_skel_walk_4dir',
            'atlas/mob_ghoul': 'tex/atlas/mob_ghoul_walk_4dir',
            'atlas/mob_imp': 'tex/atlas/mob_imp_walk_4dir',
            'atlas/mob_murloc': 'tex/atlas/mob_murloc_walk_4dir',
            'atlas/mob_gargoyle': 'tex/atlas/mob_gargoyle_walk_4dir',
            'atlas/mob_orcgrunt': 'tex/atlas/mob_orcgrunt_walk_4dir',
            'atlas/mob_orcwarlord': 'tex/atlas/mob_orcwarlord_walk_4dir',
            'atlas/mob_dk': 'tex/atlas/mob_dk_walk_4dir',
            'atlas/mob_molten': 'tex/atlas/mob_molten_walk_4dir',
            'atlas/mob_direwolf': 'tex/atlas/mob_direwolf_walk_4dir',
            'atlas/mob_frosttroll': 'tex/atlas/mob_frosttroll_walk_4dir',
            'atlas/mob_pitlord': 'tex/atlas/mob_pitlord_walk_4dir',
            'atlas/mob_dreadlord': 'tex/atlas/mob_dreadlord_walk_4dir',
            'atlas/mob_frostgiant': 'tex/atlas/mob_frostgiant_walk_4dir',
            'atlas/mob_abom': 'tex/atlas/mob_abom_walk_4dir',
            'atlas/mob_golem': 'tex/atlas/mob_golem_walk_4dir',
            'atlas/mob_dragon': 'tex/atlas/mob_dragon_walk_4dir',
            'atlas/mob_void': 'tex/atlas/mob_void_walk_4dir',
            'atlas/mob_titan': 'tex/atlas/mob_titan_walk_4dir',
            'atlas/warrior': 'tex/atlas/orc_sample_atlas',
        };
        const skins = ['default', 'blademaster', 'thrall', 'grom', 'warchief'];
        for (const s of skins) {
            map[`bg/main_${s}`] = `tex/bg/main_bg_${s}`;
            map[`skin/${s}`] = `tex/skin/${SKIN_FILE[s]}`;
            const suf = FX_SUFFIX[s];
            map[`fx/${s}_slash`] = `tex/fx/fx_slash${suf}`;
            map[`fx/${s}_rage`] = `tex/fx/fx_rage${suf}`;
            map[`fx/${s}_ultimate`] = `tex/fx/fx_ultimate${suf}`;
        }
        // 萨尔：刀光改为雷霆贴图重染的紫色版（保留雷电纹理与透明通道）
        map['fx/thrall_slash'] = 'tex/fx/fx_slash_purple';
        for (const k of ['blademaster', 'thrall', 'grom', 'warchief']) {
            map[`atlas/${k}`] = `tex/atlas/atlas_${k}`;
        }
        // 觉醒三选一卡框：黑铁铆钉 + 熔岩裂纹内缘（九宫格，无文字）
        for (const k of ['base', 'wave', 'leech', 'haste', 'crit', 'chill']) {
            map[`ui/awaken_card_${k}`] = `tex/ui/awaken_card_${k}`;
        }
        return map;
    }

    private loadAssets(): Promise<void> {
        const map = this.artPaths();
        return new Promise<void>(resolve => {
            assetManager.loadBundle('art', (err, bundle) => {
                if (err || !bundle) {
                    console.error('[res] loadBundle art failed', err);
                    resolve();
                    return;
                }
                this.artBundle = bundle;
                const keys = Object.keys(map);
                let done = 0;
                if (!keys.length) { resolve(); return; }
                for (const key of keys) {
                    bundle.load(`${map[key]}/spriteFrame`, SpriteFrame, (e, sf) => {
                        if (!e && sf) this.sfs[key] = sf;
                        else console.warn('[res] missing', key, map[key], e && e.message);
                        done++;
                        if (done >= keys.length) resolve();
                    });
                }
            });
        })
            .then(() => audioMgr.loadAll(this.artBundle))
            .then(() => new Promise<void>(resolve => {
                resources.load('effects/hero-soft', EffectAsset, (e, ef) => {
                    if (!e && ef) this.heroEffect = ef;
                    else console.warn('[res] missing hero-soft effect', e && e.message);
                    resources.load('effects/fx-add', EffectAsset, (e2, ef2) => {
                        if (!e2 && ef2) this.fxEffect = ef2;
                        else console.warn('[res] missing fx-add effect', e2 && e2.message);
                        resolve();
                    });
                });
            }))
            .then(() => { console.log(`[res] textures ${Object.keys(this.sfs).length}`); });
    }

    private sf(key: string): SpriteFrame | null {
        return this.sfs[key] || null;
    }

    // ===== 主界面 =====
    private destroyAllScreens(): void {
        if (this.battle) { this.battle.destroy(); this.battle = null; }
        if (this.menuRoot && this.menuRoot.isValid) this.menuRoot.destroy();
        if (this.resultRoot && this.resultRoot.isValid) this.resultRoot.destroy();
        if (this.overlay && this.overlay.isValid) this.overlay.destroy();
        this.menuRoot = null;
        this.resultRoot = null;
        this.overlay = null;
    }

    private showMenu(): void {
        this.destroyAllScreens();
        refreshSkinUnlocks();
        const W = this.W, H = this.H, top = H / 2;
        const root = mkNode(this.root!, 'Menu', 0, 0, W, H);
        this.menuRoot = root;
        audioMgr.playMusic('bgm_menu', 0.45);

        const skin = GD.skinDef(save.skins.selected);
        coverSprite(root, this.sf(`bg/main_${skin.key}`), W, H);
        mkRect(root, '#000000', 0, 0, W, H, 107);

        // 标题
        mkLabel(root, '碎 链 者', Math.round(56 * K), '#FFC857', 0, top - 241, W - 40, 150, { bold: true });
        mkLabel(root, '锁链可以束缚我的双手，却锁不住部落的战吼', Math.round(15 * K), '#F5F5F5', 0, top - 323, W - 30, 44);

        // 左上版本信息（音频入口已并入「游戏设置」）
        mkLabel(root, '2026-11-30 · goldLv', Math.round(10 * K), '#8a8a8a',
            -W / 2 + 16 * K + 150 * K, top - 145 * K, 300 * K, 24 * K, { align: 'left' });
        // 右上军资余额：随时可见，与牢笼消费形成闭环
        mkLabel(root, `军资 ${GD.formatNum(save.totalGold)}`, Math.round(12 * K), '#FFC857',
            W / 2 - 16 * K - 150 * K, top - 145 * K, 300 * K, 24 * K, { align: 'right', bold: true });

        // 昵称卡：宽度与「开始战斗」按钮一致，左右边缘对齐
        const statsW = Math.min(W * 0.82, 360 * K);
        const cardW = 220 * K;
        const cardH = 96 * K;
        const card = mkRect(root, '#0A0A0C', 0, top - 243.9 * K, cardW, cardH, 214,
            0, save.nickname ? '#FFC857' : '#FF6B35', save.nickname ? 2 : 1);
        const pad = 16 * K;
        // 上行昵称 + 「修改」，下行装备的称号
        const chipW = 62 * K, chipH = 30 * K;
        const nickW = cardW - pad * 2 - chipW - 12;
        const nickLb = mkLabel(card, save.nickname || '未创建昵称', Math.round(24 * K),
            save.nickname ? '#FFC857' : '#777777',
            -cardW / 2 + pad + nickW / 2, 14 * K, nickW, 40, { align: 'left', bold: true });
        nickLb.overflow = Label.Overflow.SHRINK;
        nickLb.enableWrapText = false;
        const equipTitle = this.equippedTitle();
        if (equipTitle) {
            this.leftLabel(card, `「${equipTitle}」`, Math.round(14 * K), '#C9B58E',
                -cardW / 2 + pad, -26 * K, cardW - pad * 2, 24 * K);
        }
        const chip = mkRect(card, '#8B0000', cardW / 2 - pad - chipW / 2, 0,
            chipW, chipH, 255, 0, '#FFC857', 1);
        mkLabel(chip, save.nickname ? '修 改' : '创 建', Math.round(14 * K), '#FFC857',
            0, 0, chipW - 2, chipH, { bold: true });
        tap(card, () => this.showNicknameDialog());
        tap(chip, () => this.showNicknameDialog());

        // 三项战绩
        const stats = [
            { label: '累计军资', value: GD.formatNum(save.lifetimeGold) },
            { label: '最佳击杀', value: `${GD.formatNum(save.bestKills)} 杀` },
            { label: '最高连击', value: GD.formatNum(save.bestCombo) },
        ];
        const gap = 10 * K;
        const statW = (statsW - gap * 2) / 3;
        const statY = top - 322 * K;
        stats.forEach((s, i) => {
            const x = -statsW / 2 + i * (statW + gap) + statW / 2;
            const box = mkRect(root, '#0A0A0C', x, statY, statW, 40 * K, 189, 0, '#444444', 1);
            mkLabel(box, s.label, Math.round(10 * K), '#888888', 0, 11 * K, statW, 22 * K);
            mkLabel(box, s.value, Math.round(16 * K), '#FFC857', 0, -10 * K, statW, 28 * K, { bold: true });
        });

        const slotW = 220 * K, slotH = 56 * K;
        // 按钮排布：有续战进度时三键等间距、上下留白一致，整组重心落在中下部
        const statsBottom = top - 322 * K - 20 * K;
        const smallTop = top - H * 0.87 + 18 * K;
        let contY = 0;
        let settingsY = top - (H * 0.785 - 94 * K + 28 * K);
        let startBtnY = top - H * 0.785;
        if (hasRunSnapshot()) {
            const slotGap = Math.max(12, (statsBottom - smallTop - slotH * 3) / 4);
            const topSlotY = statsBottom - slotGap - slotH / 2;
            settingsY = topSlotY - slotH - slotGap;
            startBtnY = topSlotY;
            contY = settingsY - slotH - slotGap;
        }
        // 继续战斗：存在未完成的进度时显示
        if (hasRunSnapshot()) {
            const rs = save.run!;
            const cont = mkRect(root, '#241a10', 0, contY, slotW, slotH, 250, 0, '#FFC857', 2);
            mkLabel(cont, '继 续 游 戏', Math.round(22 * K), '#FFC857', 0, Math.round(10 * K),
                slotW - 20, Math.round(32 * K), { bold: true });
            const mm = Math.floor((rs.time || 0) / 60), ss = Math.floor((rs.time || 0) % 60);
            mkLabel(cont, `难度 Lv.${rs.diff || 0} · 存活 ${mm}:${ss < 10 ? '0' : ''}${ss}`,
                Math.round(12 * K), '#C9B58E', 0, Math.round(-14 * K), slotW - 24, Math.round(24 * K));
            tap(cont, () => this.startBattle(true));
        }

        // 游戏设置（保存进度 / 进度历史 / 音量设置）
        const settingsBtn = mkRect(root, '#2a1a12', 0, settingsY, slotW, slotH, 235, 0, '#FFC857', 2);
        mkLabel(settingsBtn, '游 戏 设 置', Math.round(22 * K), '#FFC857', 0, 0, slotW - 20, slotH, { bold: true });
        tap(settingsBtn, () => this.showSettings());

        // 开始 / 继续
        const start = mkRect(root, '#8B0000', 0, startBtnY, slotW, slotH, 255, 0, '#FFC857', 2);
        mkLabel(start, '开 始 游 戏', Math.round(26 * K), '#FFC857', 0, 0, slotW - 20, slotH, { bold: true });
        tap(start, () => this.startBattle());

        // 底部四个入口
        const btnY = top - H * 0.87;
        const small = [
            { label: '牢 笼', cx: -W / 2 + W * 0.125, cb: () => this.showCamp() },
            { label: '成 就', cx: -W / 2 + W * 0.375, cb: () => this.showAchievements() },
            { label: '皮 肤', cx: -W / 2 + W * 0.625, cb: () => this.showSkins() },
            { label: '排 行', cx: -W / 2 + W * 0.875, cb: () => this.showLeaderboard() },
        ];
        for (const b of small) {
            const btn = mkRect(root, '#2a1a12', b.cx, btnY, 90 * K, 36 * K, 235, 0, '#FF6B35', 1.5);
            mkLabel(btn, b.label, Math.round(16 * K), '#FF6B35', 0, 0, 86 * K, 34 * K, { bold: true });
            tap(btn, b.cb);
        }

        // 底部存档提示
        const hasSlot = !!readManualSave();
        mkLabel(root, `仅 1 个存档位 · 保存会覆盖${hasSlot ? ' · 已有存档' : ''}`,
            Math.round(10 * K), '#999999', 0, top - (H - 12 * K), W - 30, 26 * K);

        audioMgr.play('ui', 0.45);
    }

    // ===== 昵称创建 / 修改（规则与原版一致）=====
    private showNicknameDialog(): void {
        if (!this.menuRoot || !this.menuRoot.isValid || this.nicknameDialog) return;
        const W = this.W, H = this.H;
        const dialog = mkNode(this.menuRoot, 'NicknameDialog', 0, 0, W, H);
        dialog.addComponent(BlockInputEvents);
        mkRect(dialog, '#000000', 0, 0, W, H, 200);
        const panel = mkRect(dialog, '#141216', 0, 20, 600, 400, 248, 18, '#FFC857', 2);
        mkLabel(panel, save.nickname.trim() ? '修改昵称' : '创建昵称',
            30, '#FFC857', 0, 146, 540, 44, { bold: true });

        const box = mkRect(panel, '#060608', 0, 48, 520, 84, 255, 10, '#444444', 1.5);
        // 先脱离场景再挂 EditBox，避免组件自动生成默认 "label" 文本
        const ebNode = mkNode(null, 'EditBox', 0, 0, 480, 60);
        const textLabel = mkLabel(ebNode, '', 26, '#FFFFFF', 0, 0, 470, 52, { align: 'left' });
        const phLabel = mkLabel(ebNode, '2-8 个中文 / 英文 / 数字',
            19, '#666666', 0, 0, 470, 52, { align: 'left' });
        const eb = ebNode.addComponent(EditBox);
        eb.textLabel = textLabel;
        eb.placeholderLabel = phLabel;
        eb.placeholder = '2-8 个中文 / 英文 / 数字';
        eb.maxLength = 30; // 交给自定义规则截断，便于给出拦截提示
        eb.inputMode = EditBox.InputMode.SINGLE_LINE;
        eb.string = save.nickname || '';
        box.addChild(ebNode);
        ebNode.setPosition(0, 0, 0);

        const hint = mkLabel(panel, '昵称仅保存在本地存档', 15, '#888888', 0, -16, 520, 32);
        ebNode.on(EditBox.EventType.TEXT_CHANGED, () => {
            if (this.nickGuard) return;
            const raw = eb.string || '';
            const s = this.sanitizeNickname(raw);
            if (s.text !== raw) {
                // 延后一帧回写，避免被浏览器原生输入框的同步覆盖
                this.scheduleOnce(() => {
                    if (!eb.isValid) return;
                    this.nickGuard = true;
                    eb.string = s.text;
                    this.nickGuard = false;
                }, 0);
            }
            if (s.reason) {
                hint.string = s.reason;
                hint.color = hex('#FFB347');
            } else {
                hint.string = '昵称仅保存在本地存档';
                hint.color = hex('#888888');
            }
        }, this);
        ebNode.on(EditBox.EventType.EDITING_RETURN, () => this.commitNickname(eb, hint), this);
        // H5 端输入框是原生 input，直接在其上做实时拦截，保证超长/非法字符当场被挡掉
        this.scheduleOnce(() => {
            if (typeof document === 'undefined') return;
            const el = document.activeElement as HTMLInputElement | null;
            if (!el || el.tagName !== 'INPUT' || (el as any).__nickBound) return;
            (el as any).__nickBound = true;
            const onInput = () => {
                const s = this.sanitizeNickname(el.value);
                if (s.text !== el.value) {
                    el.value = s.text;
                    try { el.setSelectionRange(s.text.length, s.text.length); } catch (e) { /* 忽略 */ }
                    if (eb.isValid) eb.string = s.text;
                }
                if (hint.isValid) {
                    hint.string = s.reason || '昵称仅保存在本地存档';
                    hint.color = hex(s.reason ? '#FFB347' : '#888888');
                }
            };
            el.addEventListener('input', onInput);
        }, 0.25);

        const btnW = 210, btnH = 64, btnY = -136;
        const cancel = mkRect(panel, '#242428', -130, btnY, btnW, btnH, 255, 10, '#555555', 1.5);
        mkLabel(cancel, '取 消', 24, '#BBBBBB', 0, 0, btnW, btnH, { bold: true });
        tap(cancel, () => this.closeNicknameDialog());
        const ok = mkRect(panel, '#8B0000', 130, btnY, btnW, btnH, 255, 10, '#FFC857', 1.5);
        mkLabel(ok, '确 定', 24, '#FFC857', 0, 0, btnW, btnH, { bold: true });
        tap(ok, () => this.commitNickname(eb, hint));

        this.nicknameDialog = dialog;
        this.scheduleOnce(() => { try { eb.setFocus(); } catch (e) { /* 忽略 */ } }, 0.12);
    }

    private closeNicknameDialog(): void {
        if (this.nicknameDialog && this.nicknameDialog.isValid) this.nicknameDialog.destroy();
        this.nicknameDialog = null;
    }

    // 当前装备的称号（成就已解锁才生效）
    private equippedTitle(): string {
        const a = ACHIEVEMENTS.find(x => x.key === save.titleKey && x.check());
        return a ? a.title : '';
    }

    // 单个字符是否为表情/符号（微信命名规则不允许）
    private nickCharIllegal(c: string): 'emoji' | 'symbol' | 'space' | '' {
        if (/\s/.test(c)) return 'space';
        const cp = c.codePointAt(0) || 0;
        if (cp > 0xFFFF || (cp >= 0x1F000 && cp <= 0x1FAFF) || (cp >= 0x2190 && cp <= 0x2BFF)
            || cp === 0xFE0F || cp === 0x200D || cp === 0x20E3) return 'emoji';
        if (!/^[\u4e00-\u9fa5A-Za-z0-9]$/.test(c)) return 'symbol';
        return '';
    }

    // 输入时实时清洗：去掉非法字符、超长截断，并给出轻提示文案
    private sanitizeNickname(raw: string): { text: string; reason: string } {
        const chars = Array.from(raw || '');
        const kept: string[] = [];
        let emoji = false, symbol = false, space = false;
        for (const c of chars) {
            const bad = this.nickCharIllegal(c);
            if (bad === 'emoji') { emoji = true; continue; }
            if (bad === 'symbol') { symbol = true; continue; }
            if (bad === 'space') { space = true; continue; }
            kept.push(c);
        }
        let over = false;
        if (kept.length > NICKNAME_MAX) {
            kept.length = NICKNAME_MAX;
            over = true;
        }
        const text = kept.join('');
        let reason = '';
        if (emoji) reason = '昵称不能包含表情符号';
        else if (symbol) reason = '昵称不能包含特殊符号';
        else if (space) reason = '昵称不能包含空格';
        else if (over) reason = `昵称最多 ${NICKNAME_MAX} 个字，已自动截断`;
        if (!reason && NICKNAME_BANNED.some(w => text.toLowerCase().includes(w))) reason = '昵称包含违规词，请修改';
        return { text, reason };
    }

    private nicknameError(raw: string): string {
        const name = (raw || '').trim();
        if (!name) return '昵称不能为空';
        const chars = Array.from(name);
        if (chars.length < 2) return '昵称至少 2 个字';
        if (chars.length > NICKNAME_MAX) return `昵称最多 ${NICKNAME_MAX} 个字`;
        if (!/^[\u4e00-\u9fa5A-Za-z0-9]+$/.test(name)) return '仅支持中文、英文、数字，请勿使用符号或表情';
        if (NICKNAME_BANNED.some(w => name.toLowerCase().includes(w))) return '昵称包含违规词，请修改';
        return '';
    }

    private commitNickname(eb: EditBox, hint: Label): void {
        const raw = eb.string || '';
        // 保存前再校验一次：含符号/表情/空格则提示重填；超长按 8 字截断
        for (const c of Array.from(raw)) {
            const bad = this.nickCharIllegal(c);
            if (bad) {
                hint.string = bad === 'emoji' ? '昵称不能包含表情符号，请重新填写'
                    : bad === 'space' ? '昵称不能包含空格，请重新填写'
                        : '昵称不能包含特殊符号，请重新填写';
                hint.color = hex('#FF6666');
                return;
            }
        }
        let name = Array.from(raw).slice(0, NICKNAME_MAX).join('');
        const err = this.nicknameError(name);
        if (err) {
            hint.string = err;
            hint.color = hex('#FF6666');
            return;
        }
        if (name !== raw) {
            this.nickGuard = true;
            eb.string = name;
            this.nickGuard = false;
        }
        save.nickname = name;
        persist();
        audioMgr.play('ui', 0.8);
        this.closeNicknameDialog();
        this.showMenu();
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

    private startBattle(resume = false): void {
        if (resume) requestResumeRun();
        else clearRunSnapshot(); // 新开一局，弃用旧续战进度
        if (this.menuRoot && this.menuRoot.isValid) this.menuRoot.destroy();
        this.menuRoot = null;
        if (this.overlay && this.overlay.isValid) this.overlay.destroy();
        this.overlay = null;
        audioMgr.play('ui', 0.8);
        audioMgr.playMusic('bgm_battle', 0.5);
        this.battle = new Battle(this.root!, this.sfs,
            (r: BattleResult) => this.showResult(r),
            () => this.backToMenu(),
            this.heroEffect,
            this.fxEffect,
        );
    }

    private backToMenu(): void {
        setTimeout(() => this.showMenu(), 0);
    }

    // ===== 游戏设置（保存进度 / 进度历史 / 音量设置）=====
    private showSettings(): void {
        if (this.overlay && this.overlay.isValid) this.overlay.destroy();
        const W = this.W, H = this.H;
        const ov = mkNode(this.root!, 'Settings', 0, 0, W, H);
        ov.addComponent(BlockInputEvents);
        this.overlay = ov;
        mkRect(ov, '#000000', 0, 0, W, H, 189);
        const cardW = Math.min(330 * K, W - 60), cardH = 760;
        mkRect(ov, '#18110C', 0, 0, cardW, cardH, 250, 0, '#FFC857', 2);
        mkLabel(ov, '游 戏 设 置', 34, '#FFC857', 0, 330, cardW - 40, 50, { bold: true });

        // 保存进度
        const btnW = cardW - 80, btnH = 74;
        const saveBtn = mkRect(ov, '#8B0000', 0, 262, btnW, btnH, 255, 10, '#FFC857', 2);
        mkLabel(saveBtn, '保 存 进 度', 26, '#FFC857', 0, 0, btnW - 20, btnH, { bold: true });
        tap(saveBtn, () => {
            this.toast(writeManualSave() ? '进度已保存（已覆盖唯一存档位）' : '存档失败，请重试');
            audioMgr.play('ui', 0.7);
        });

        // 进度历史：回到 3 条自动备份中的任意一条
        const histCount = readSaveHistory().length;
        const histBtn = mkRect(ov, histCount ? '#2a1a12' : '#28282C', 0, 176, btnW, btnH, 255, 10,
            histCount ? '#FFC857' : '#444444', 2);
        mkLabel(histBtn, histCount ? `进 度 历 史（${histCount}）` : '进 度 历 史（空）', 24,
            histCount ? '#FFC857' : '#555555', 0, 0, btnW - 20, btnH, { bold: true });
        tap(histBtn, () => this.showSaveHistory());

        mkLabel(ov, `仅 1 个存档位 · 每次保存会保留最近 3 条进度历史`,
            15, '#888888', 0, 108, cardW - 50, 26);
        mkLabel(ov, '音 量 设 置', 24, '#FF6B35', 0, 52, cardW - 40, 36, { bold: true });

        this.volumeRow(ov, 0, -44, btnW, '背景音乐', save.musicOn, save.musicVol, (v) => {
            save.musicVol = v;
            audioMgr.setMusicVolume(v);
            persist();
        }, () => {
            save.musicOn = !save.musicOn;
            audioMgr.setMusicEnabled(save.musicOn);
            persist();
            this.showSettings();
        });

        this.volumeRow(ov, 0, -180, btnW, '战斗音效', save.sfxOn, save.sfxVol, (v) => {
            save.sfxVol = v;
            audioMgr.setSfxVolume(v);
            persist();
        }, () => {
            save.sfxOn = !save.sfxOn;
            audioMgr.setEnabled(save.sfxOn);
            persist();
            this.showSettings();
        });

        const close = mkRect(ov, '#8B0000', 0, -326, 240, 64, 255, 10, '#FFC857', 2);
        mkLabel(close, '完 成', 26, '#FFC857', 0, 0, 230, 60, { bold: true });
        tap(close, () => { if (this.overlay && this.overlay.isValid) this.overlay.destroy(); this.overlay = null; });
    }

    // ===== 进度历史：3 条自动备份，可回退 =====
    private showSaveHistory(): void {
        if (!this.menuRoot || !this.menuRoot.isValid) return;
        if (this.overlay && this.overlay.isValid) this.overlay.destroy();
        const W = this.W, H = this.H;
        const ov = mkNode(this.root!, 'SaveHistory', 0, 0, W, H);
        ov.addComponent(BlockInputEvents);
        this.overlay = ov;
        mkRect(ov, '#000000', 0, 0, W, H, 200);
        const cardW = Math.min(340 * K, W - 56);
        mkRect(ov, '#18110C', 0, 0, cardW, 760, 252, 0, '#FFC857', 2);
        mkLabel(ov, '进 度 历 史', 34, '#FFC857', 0, 330, cardW - 40, 50, { bold: true });
        mkLabel(ov, '每次写档前自动备份 · 仅保留最近 3 条', 15, '#9A8F80', 0, 288, cardW - 40, 26);

        const list = readSaveHistory();
        const fmt = (t: number) => {
            const d = new Date(t);
            const p = (n: number) => (n < 10 ? '0' + n : '' + n);
            return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
        };
        if (!list.length) {
            mkLabel(ov, '暂无历史备份', 22, '#777777', 0, 40, cardW - 60, 36);
        }
        list.forEach((e, i) => {
            const y = 180 - i * 156;
            const rowW = cardW - 40;
            const row = mkRect(ov, i === 0 ? '#241a10' : '#1C1610', 0, y, rowW, 140, 255, 10,
                i === 0 ? '#FFC857' : '#5A4A2A', i === 0 ? 2 : 1.5);
            const left = -rowW / 2 + 20;
            const infoW = rowW - 190;
            mkLabel(row, fmt(e.at), 22, '#FFC857', left + 110, 42, 220, 32, { align: 'left', bold: true });
            if (i === 0) mkLabel(row, '最新', 13, '#C9B58E', rowW / 2 - 50, 42, 60, 24, { align: 'right' });
            mkLabel(row, `最佳击杀 ${GD.formatNum(e.kills)} · 难度 Lv.${e.diff}`,
                16, '#F5F5F5', left + infoW / 2, 4, infoW, 28, { align: 'left' });
            mkLabel(row, `累计军资 ${GD.formatNum(e.gold)} · 场次 ${GD.formatNum(e.games)}`,
                14, '#9A8F80', left + infoW / 2, -28, infoW, 26, { align: 'left' });
            const btn = mkRect(row, '#8B0000', rowW / 2 - 74, -28, 120, 52, 255, 8, '#FFC857', 1.5);
            mkLabel(btn, '恢 复', 20, '#FFC857', 0, 0, 112, 48, { bold: true });
            tap(btn, () => {
                if (restoreSaveHistory(i)) {
                    this.toast('已恢复到该历史版本');
                    setTimeout(() => { this.showMenu(); this.showSettings(); }, 400);
                } else {
                    this.toast('这条历史已损坏，无法恢复');
                }
            });
        });

        const close = mkRect(ov, '#8B0000', 0, -330, 240, 64, 255, 10, '#FFC857', 2);
        mkLabel(close, '返 回', 26, '#FFC857', 0, 0, 230, 60, { bold: true });
        tap(close, () => { this.showSettings(); });
    }

    // 音量行：标签 + 开关 + 10 段可拖动音量条（对齐原版样式）
    private volumeRow(parent: Node, x: number, y: number, w: number, label: string,
        on: boolean, vol: number, onVol: (v: number) => void, onToggle: () => void): void {
        // 行内统一留白：标签左缘、音量条左右缘、开关右缘互相对齐
        const pad = 26;
        // 整行沿用开关配色：开启为红底金框金字，关闭为暗底灰框灰字
        const row = mkRect(parent, on ? '#8B0000' : '#2a2a2e', x, y, w, 128, 255, 8,
            on ? '#FFC857' : '#555555', 1.5);
        mkLabel(row, label, 22, on ? '#FFC857' : '#888888', -w / 2 + pad + 100, 34, 200, 34,
            { align: 'left', bold: true });
        const toggleW = 120, toggleH = 48;
        const toggle = mkRect(row, on ? '#6E0000' : '#1C1C20', w / 2 - pad - toggleW / 2, 34, toggleW, toggleH,
            255, 6, on ? '#FFC857' : '#555555', 1.5);
        mkLabel(toggle, on ? '开' : '关', 21, on ? '#FFC857' : '#888888', 0, 0, 110, 44, { bold: true });
        tap(toggle, onToggle);

        // 10 段音量条：点击或拖动到某一段即设定音量
        const n = 10, gap = 4, segH = 24, barH = 34, inset = 5;
        const barW = w - pad * 2;
        const segsW = barW - inset * 2;
        const segW = (segsW - gap * (n - 1)) / n;
        const bar = mkNode(row, 'VolumeBar', 0, -34, barW, barH + 14);
        mkRect(bar, '#000000', 0, 0, barW, barH, 0, 2, '#5A4A3A', 1.5);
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
                g.fillColor = hex(i < active ? (on ? '#FF6B35' : '#555555') : '#242424');
                g.rect(-segW / 2, -segH / 2, segW, segH);
                g.fill();
            });
        };
        paint(current);

        const ut = bar.getComponent(UITransform)!;
        const apply = (e: EventTouch) => {
            const p = e.getUILocation();
            const lp = ut.convertToNodeSpaceAR(new Vec3(p.x, p.y, 0));
            const v = Math.max(0.1, Math.min(1, Math.round(((lp.x + segsW / 2) / segsW) * n) / n));
            if (Math.abs(v - current) < 0.001) return;
            current = v;
            paint(v);
            onVol(v);
        };
        bar.on(Node.EventType.TOUCH_START, (e: EventTouch) => { e.propagationStopped = true; apply(e); }, this);
        bar.on(Node.EventType.TOUCH_MOVE, (e: EventTouch) => { e.propagationStopped = true; apply(e); }, this);
        bar.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
            e.propagationStopped = true;
            if (on) audioMgr.play('ui', 0.5);
        }, this);
    }

    // ===== 成就 / 排行 / 牢笼（对齐原版 index.html 布局、配色与文案）=====
    private leftLabel(parent: Node, text: string, size: number, color: string, leftX: number,
        y: number, w: number, h: number, bold = false): Label {
        return mkLabel(parent, text, size, color, leftX + w / 2, y, w, h, { align: 'left', bold });
    }

    private openScreen(name: string): Node {
        if (this.overlay && this.overlay.isValid) this.overlay.destroy();
        const W = this.W, H = this.H;
        const ov = mkNode(this.root!, name, 0, 0, W, H);
        ov.addComponent(BlockInputEvents);
        this.overlay = ov;
        mkRect(ov, '#0A0A0A', 0, 0, W, H, 242);
        return ov;
    }

    private addBackBtn(ov: Node): void {
        const back = mkRect(ov, '#8B0000', 0, -this.H / 2 + 74, 260, 70, 255, 0, '#FFC857', 2);
        mkLabel(back, '返 回', 26, '#FFC857', 0, 0, 250, 66, { bold: true });
        tap(back, () => {
            if (this.overlay && this.overlay.isValid) this.overlay.destroy();
            this.overlay = null;
        });
    }

    // 裁剪视口内可上下拖动的列表
    private scrollList(parent: Node, x: number, y: number, w: number, h: number, contentH: number):
        { view: Node; content: Node } {
        const view = mkNode(parent, 'Scroll', x, y, w, h);
        const mask = view.addComponent(Mask);
        mask.type = Mask.Type.GRAPHICS_RECT;
        const content = mkNode(view, 'Content', 0, (h - contentH) / 2, w, contentH);
        const maxScroll = Math.max(0, contentH - h);
        let startY = 0, startOffset = 0, offset = 0;
        view.on(Node.EventType.TOUCH_START, (e: EventTouch) => {
            startY = e.getUILocation().y;
            startOffset = offset;
        }, this);
        view.on(Node.EventType.TOUCH_MOVE, (e: EventTouch) => {
            offset = Math.max(0, Math.min(maxScroll, startOffset + e.getUILocation().y - startY));
            content.setPosition(0, (h - contentH) / 2 + offset, 0);
        }, this);
        return { view, content };
    }

    // 升级按钮：可用时红底金边，置灰时暗底灰边（长按连升时就地重绘）
    private paintUpgradeButton(btn: Node, active: boolean): void {
        const g = btn.getComponent(Graphics)!;
        g.clear();
        g.fillColor = hex(active ? '#8B0000' : '#242428');
        g.roundRect(-52, -18, 104, 36, 8);
        g.fill();
        g.lineWidth = 1.5;
        g.strokeColor = hex(active ? '#FFC857' : '#555555');
        g.roundRect(-52, -18, 104, 36, 8);
        g.stroke();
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

    // 长按连升：按住 380ms 后开始，每 190ms 升一级；短按只升一级。
    // step 返回 false（余额不足/满级）即自动停止；长按失败静默，不弹提示。
    private bindHoldUpgrade(btn: Node, view: Node, step: (quiet: boolean) => boolean): void {
        let delayT: any = null, repT: any = null;
        let armed = false, moved = false, sx = 0, sy = 0;
        const vut = view.getComponent(UITransform)!;
        const stop = (): void => {
            if (delayT) { clearTimeout(delayT); delayT = null; }
            if (repT) { clearInterval(repT); repT = null; }
            btn.setScale(1, 1, 1);
        };
        // 不拦截 TOUCH_START，列表仍可正常拖动滚动
        btn.on(Node.EventType.TOUCH_START, (e: EventTouch) => {
            const p = e.getUILocation();
            sx = p.x; sy = p.y; moved = false; armed = false;
            if (!vut.getBoundingBoxToWorld().contains(p)) return; // 滚出可视区不响应
            stop();
            btn.setScale(0.96, 0.96, 1);
            delayT = setTimeout(() => {
                delayT = null;
                if (moved) return;
                armed = true; // 长按已触发，松手不再补一次短按
                if (!step(true)) { stop(); return; }
                repT = setInterval(() => { if (!step(true)) stop(); }, 190);
            }, 380);
        }, btn);
        btn.on(Node.EventType.TOUCH_MOVE, (e: EventTouch) => {
            const p = e.getUILocation();
            if (Math.abs(p.x - sx) > 12 || Math.abs(p.y - sy) > 12) {
                moved = true;
                stop();
            }
        }, btn);
        btn.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
            const wasArmed = armed;
            stop();
            armed = false;
            e.propagationStopped = true;
            if (moved) return;
            if (!vut.getBoundingBoxToWorld().contains(e.getUILocation())) return;
            if (!wasArmed) step(false);
        }, btn);
        btn.on(Node.EventType.TOUCH_CANCEL, () => { stop(); armed = false; moved = true; }, btn);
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

    private showAchievements(): void {
        const W = this.W, H = this.H, top = H / 2;
        const ov = this.openScreen('Achievements');
        mkLabel(ov, '成 就', 42, '#FFC857', 0, top - 76, W - 40, 56, { bold: true });
        const unlocked = ACHIEVEMENTS.filter(a => a.check()).length;
        mkLabel(ov, `${unlocked} / ${ACHIEVEMENTS.length} · 点击已解锁成就装备称号（单选）`,
            18, '#FF6B35', 0, top - 120, W - 40, 30);

        const cardW = Math.min(W * 0.85, 620);
        const cardH = 124, gap = 16;
        const listTop = top - 152;
        const listBottom = -H / 2 + 150;
        const contentH = ACHIEVEMENTS.length * (cardH + gap) - gap;
        const list = this.scrollList(ov, 0, (listTop + listBottom) / 2, cardW + 20, listTop - listBottom, contentH);

        ACHIEVEMENTS.forEach((a, i) => {
            const ok = a.check();
            const equipped = ok && save.titleKey === a.key;
            const y = contentH / 2 - cardH / 2 - i * (cardH + gap);
            const card = mkRect(list.content, equipped ? '#2A2114' : (ok ? '#1E1E22' : '#121212'),
                0, y, cardW, cardH, 255, 0,
                ok ? '#FFC857' : '#333333', equipped ? 3 : (ok ? 2 : 1));
            mkLabel(card, ok ? '★' : '☆', 44, ok ? '#FFC857' : '#444444', -cardW / 2 + 42, 0, 60, 60, { bold: true });
            this.leftLabel(card, a.name, 28, ok ? '#FFC857' : '#666666', -cardW / 2 + 86, 26, 300, 40, true);
            this.leftLabel(card, a.desc, 20, ok ? '#F5F5F5' : '#555555', -cardW / 2 + 86, -26, 380, 32);
            mkLabel(card, `称号「${a.title}」`, 19, ok ? '#FFC857' : '#555555',
                cardW / 2 - 200, 26, 250, 32, { align: 'right' });
            // 单选勾选框
            const tick = mkRect(card, equipped ? '#FFC857' : '#000000', cardW / 2 - 42, -18,
                40, 40, equipped ? 255 : 0, 8, ok ? '#FFC857' : '#444444', 2);
            if (equipped) mkLabel(tick, '✓', 26, '#1B1206', 0, 0, 38, 38, { bold: true });
            tap(card, () => {
                if (!ok) {
                    this.toast('该成就尚未解锁');
                    return;
                }
                save.titleKey = equipped ? '' : a.key;
                persist();
                audioMgr.play('ui', 0.7);
                this.showAchievements();
            });
        });

        this.addBackBtn(ov);
    }

    private showLeaderboard(): void {
        const W = this.W, H = this.H, top = H / 2;
        // 每次从主界面进入时刷新全网数据；页签内部切换保留缓存
        const fromMenu = !(this.overlay && this.overlay.isValid && this.overlay.name === 'Leaderboard');
        const ov = this.openScreen('Leaderboard');
        if (fromMenu) this.lbCache = {};
        mkLabel(ov, '全民击杀榜', 42, '#FFC857', 0, top - 78, W - 40, 56, { bold: true });
        mkLabel(ov, this.lbOnline ? '来自全服玩家的单局战绩' : '本机战绩自动记录 · 完成一局后自动上榜',
            18, '#888888', 0, top - 122, W - 40, 30);

        // 数据源切换：本机榜 / 全网榜
        const segW = Math.min(210, (W - 60) / 2), segH = 54, segY = top - 172, segGap = 20;
        ['本 机 榜', '全 网 榜'].forEach((name, i) => {
            const on = (i === 1) === this.lbOnline;
            const x = (i === 0 ? -1 : 1) * (segW / 2 + segGap / 2);
            const chip = mkRect(ov, on ? '#8B0000' : '#1E1E22', x, segY, segW, segH, 255, 12,
                on ? '#FFC857' : '#555555', on ? 2 : 1);
            mkLabel(chip, name, 22, on ? '#FFC857' : '#999999', 0, 0, segW - 16, segH, { bold: true });
            tap(chip, () => {
                if ((i === 1) === this.lbOnline) return;
                this.lbOnline = i === 1;
                audioMgr.play('ui', 0.7);
                this.showLeaderboard();
            });
        });

        // 日 / 月 / 总 榜页签
        const cardW = Math.min(W * 0.78, 560), cardH = 92, gap = 14;
        const startY = top - 300;
        LB_PERIODS.forEach((p, i) => {
            const active = p.key === this.lbPeriod;
            const y = startY - i * (cardH + gap);
            const card = mkRect(ov, active ? '#8B0000' : '#1E1E22', 0, y, cardW, cardH, 255, 0,
                active ? '#FFC857' : '#FF6B35', active ? 2 : 1);
            const desc = this.lbOnline
                ? (p.key === 'day' ? '全服今日单局击杀' : p.key === 'month' ? '全服本月单局击杀' : '全服全部单局击杀')
                : p.desc;
            mkLabel(card, p.name, 28, '#FFC857', 0, 16, cardW - 20, 36, { bold: true });
            mkLabel(card, desc, 16, active ? '#F5F5F5' : '#888888', 0, -22, cardW - 20, 28);
            tap(card, () => { this.lbPeriod = p.key; this.showLeaderboard(); });
        });

        const cardsBottom = startY - 2 * (cardH + gap) - cardH / 2;
        const onlineData = this.lbOnline ? this.lbCache[this.lbPeriod] : null;
        if (this.lbOnline && !onlineData && !this.lbLoading) this.loadLb(this.lbPeriod);

        const fmtTime = (sec: number) => {
            const t = Math.max(0, Math.floor(sec || 0));
            return `${Math.floor(t / 60)}:${`${t % 60}`.padStart(2, '0')}`;
        };

        let myKills = Math.max(0, Math.floor(save.bestKills || 0));
        let myRank = 0;
        let subText = '';
        let emptyText = '';
        let raw: { rank: number; name: string; kills: number; time: number }[] = [];

        if (this.lbOnline) {
            if (onlineData) {
                myKills = onlineData.myKills || myKills;
                myRank = onlineData.myRank;
                subText = onlineData.note;
                emptyText = '全服榜单暂无战绩，完成一局后自动上榜';
                raw = onlineData.entries.map((r, i) => ({
                    rank: r.rank || i + 1, name: r.name, kills: r.kills, time: r.time,
                }));
            } else {
                subText = this.lbLoading ? '正在连接全服榜单…' : '全服榜单暂未开放';
                emptyText = subText;
            }
        } else {
            // 日榜取当日战绩，月榜取当月战绩（含往日），总榜取本机全部战绩
            const now = new Date();
            const localRuns = (save.topRuns || []).filter(r => {
                if (this.lbPeriod === 'all') return true;
                const d = new Date(r.at || 0);
                if (d.getFullYear() !== now.getFullYear() || d.getMonth() !== now.getMonth()) return false;
                return this.lbPeriod === 'month' || d.getDate() === now.getDate();
            }).sort((a, b) => b.kills - a.kills);
            subText = this.lbPeriod === 'day'
                ? `本机今日已记录 ${localRuns.length} 场`
                : this.lbPeriod === 'month'
                    ? `本机本月已记录 ${localRuns.length} 场 · 往日战绩顺延至此`
                    : '本机全部战绩 · 按单局击杀排序';
            emptyText = this.lbPeriod === 'day' ? '今日暂无战绩，完成一局后自动记录'
                : this.lbPeriod === 'month' ? '本月暂无战绩，完成一局后自动记录'
                    : '暂无战绩，完成一局后自动记录';
            raw = localRuns.slice(0, 10).map((r, i) => ({
                rank: i + 1,
                name: r.name || save.nickname || '无名战士',
                kills: r.kills || 0,
                time: r.time || 0,
            }));
        }

        mkLabel(ov, myRank > 0
            ? `我的排名：第 ${myRank} 名 · ${GD.formatNum(myKills)} 杀`
            : `我的最佳：${GD.formatNum(myKills)} 杀`, 18, '#888888', 0, cardsBottom - 30, W - 40, 26);
        mkLabel(ov, subText, 16, '#666666', 0, cardsBottom - 56, W - 40, 24);

        // 榜单列表：排名 / 昵称 / 击杀数 / 存活时间
        const listTop = cardsBottom - 92;
        const rowW = Math.min(W * 0.88, 640), rowH = 52;
        const rowFs = rowW >= 520 ? 19 : 17;
        const padX = 14;
        const rankW = Math.round(rowFs * 2.8);
        const nameW = Math.round(rowFs * 8.4); // 固定留 8 个汉字的位置
        const timeW = Math.round(rowFs * 4.8);
        const killsW = rowW - padX * 2 - rankW - nameW - timeW; // 余量全部给击杀数，后期大数字不被挤压

        if (!raw.length) {
            mkLabel(ov, emptyText, 18, '#888888', 0, listTop - 26, W - 80, 30);
        }
        const maxRows = Math.min(raw.length, Math.max(0, Math.floor((listTop - (-H / 2 + 150)) / rowH)));
        for (let i = 0; i < maxRows; i++) {
            const r = raw[i];
            const y = listTop - 26 - i * rowH;
            const row = mkRect(ov, i === 0 ? '#FFC857' : '#FFFFFF', 0, y, rowW, rowH - 6, i === 0 ? 26 : 8, 0);
            const left = -rowW / 2 + padX;
            const longName = r.name.length > 8;
            this.leftLabel(row, `#${r.rank}`, rowFs, i < 3 ? '#FFC857' : '#888888',
                left, 0, rankW, 40, true);
            mkLabel(row, longName ? `${r.name.slice(0, 8)}…` : r.name, longName ? rowFs - 2 : rowFs,
                '#F5F5F5', left + rankW + nameW / 2, 0, nameW, 40, { align: 'left', wrap: false });
            mkLabel(row, `${GD.formatNum(r.kills)} 杀`, rowFs, i === 0 ? '#FFC857' : '#F5F5F5',
                left + rankW + nameW + killsW / 2, 0, killsW, 40, { align: 'left', bold: true, wrap: false });
            mkLabel(row, r.time > 0 ? fmtTime(r.time) : '—', rowFs, '#888888',
                left + rankW + nameW + killsW + timeW / 2, 0, timeW, 40, { align: 'right', wrap: false });
        }

        this.addBackBtn(ov);
    }

    // 异步拉取全网榜数据，回来时仅当排行榜仍在前台才重绘
    private loadLb(period: string): void {
        const token = ++this.lbReqId;
        this.lbLoading = true;
        fetchLeaderboard(period as any).then(d => {
            if (token !== this.lbReqId) return;
            this.lbLoading = false;
            this.lbCache[period] = d;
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

    // ===== 牢笼（军营天赋）=====
    private showCamp(): void {
        const W = this.W, H = this.H, top = H / 2;
        const ov = this.openScreen('Camp');
        mkLabel(ov, '牢 笼', 42, '#FFC857', 0, top - 76, W - 40, 56, { bold: true });
        const topInfo = mkLabel(ov, this.campTab === 'awaken'
            ? `觉醒点数：${GD.formatNum(save.awakenPoints)}`
            : `军资余额：${GD.formatNum(save.totalGold)}`,
        24, '#FF6B35', 0, top - 120, W - 40, 34, { bold: true });

        // 页签：天赋 / 觉醒
        const tabs = [
            { key: 'talent' as const, name: '天赋' },
            { key: 'awaken' as const, name: '觉醒' },
        ];
        tabs.forEach((t, i) => {
            const active = this.campTab === t.key;
            const tab = mkRect(ov, active ? '#8B0000' : '#1E1E22', i === 0 ? -105 : 105, top - 166,
                200, 54, 255, 0, active ? '#FFC857' : '#FF6B35', active ? 2 : 1);
            mkLabel(tab, t.name, 24, active ? '#FFC857' : '#888888', 0, 0, 190, 50, { bold: true });
            tap(tab, () => {
                if (this.campTab === t.key) return;
                this.campTab = t.key;
                audioMgr.play('ui', 0.6);
                this.showCamp();
            });
        });

        // 觉醒页：每条觉醒各自升级，所有已升级条目都会在战斗里生效
        if (this.campTab === 'awaken') {
            const acardW = Math.min(W * 0.85, 620), acardH = 118, agap = 16;
            const alistTop = top - 202;
            const alistBottom = -H / 2 + 150;
            const acontentH = GD.RUN_UPGRADES.length * (acardH + agap) - agap;
            const alist = this.scrollList(ov, 0, (alistTop + alistBottom) / 2,
                acardW + 20, alistTop - alistBottom, acontentH);
            const colors: Record<string, string> = {
                haste: '#FF8A3D', haste2: '#FF8A3D',
                leech: '#44FF88', leech2: '#44FF88',
                crit: '#FF6666', crit2: '#FF6666',
            };
            GD.RUN_UPGRADES.forEach((u, i) => {
                const lv = save.awaken[u.key] || 0;
                const color = colors[u.key] || '#FFC857';
                const maxed = lv >= AWAKEN_MAX;
                // 每级消耗按当前等级实时计算；按钮显示与实际扣除共用此值
                const cost = GD.awakenUpgradeCost(lv);
                const canUpgrade = !maxed && save.awakenPoints >= cost;
                const y = acontentH / 2 - acardH / 2 - i * (acardH + agap);
                const card = mkRect(alist.content, '#17171A', 0, y,
                    acardW, acardH, 255, 0, color, 1.5);
                this.leftLabel(card, u.name, 27, '#FFC857', -acardW / 2 + 24, 36, 320, 34, true);
                // 当前等级效果：每级具体加成直接写在卡面
                const info = GD.awakenInfo(u.key, lv);
                const nowLabel = this.leftLabel(card, info.now, 14, '#B9B9B9',
                    -acardW / 2 + 24, 10, acardW - 48, 22);
                const nextLabel = this.leftLabel(card, info.next, 13, color,
                    -acardW / 2 + 24, -15, acardW - 200, 20);
                const lvLabel = mkLabel(card, `Lv.${lv} / ${AWAKEN_MAX}`, 21, lv > 0 ? '#FFC857' : '#777777',
                    acardW / 2 - 24 - 100, 32, 200, 32, { align: 'right', bold: true });
                // 每条觉醒独立升级：入口样式与天赋页一致，按钮上直接显示所需点数
                const upBtn = mkRect(card, canUpgrade ? '#8B0000' : '#242428', acardW / 2 - 76, -16,
                    104, 36, 255, 8, canUpgrade ? '#FFC857' : '#555555', 1.5);
                const btnLabel = mkLabel(upBtn, maxed ? 'MAX' : `升级 ${GD.formatNum(cost)}点`, 15,
                    canUpgrade ? '#FFC857' : '#777777', 0, 0, 98, 34, { bold: true });
                const barW = acardW - 48;
                const barY = -acardH / 2 + 20;
                mkRect(card, '#333333', 0, barY, barW, 8, 255);
                const fill = mkRect(card, color, -barW / 2, barY, 1, 8, 255);
                const refresh = (): void => {
                    const nl = save.awaken[u.key] || 0;
                    const nmax = nl >= AWAKEN_MAX;
                    const ncost = GD.awakenUpgradeCost(nl);
                    const can = !nmax && save.awakenPoints >= ncost;
                    const ni = GD.awakenInfo(u.key, nl);
                    lvLabel.string = `Lv.${nl} / ${AWAKEN_MAX}`;
                    lvLabel.color = hex(nl > 0 ? '#FFC857' : '#777777');
                    nowLabel.string = ni.now;
                    nextLabel.string = ni.next;
                    btnLabel.string = nmax ? 'MAX' : `升级 ${GD.formatNum(ncost)}点`;
                    btnLabel.color = hex(can ? '#FFC857' : '#777777');
                    this.paintUpgradeButton(upBtn, can);
                    this.paintProgress(fill, barW, barY, nl / AWAKEN_MAX, color);
                    topInfo.string = `觉醒点数：${GD.formatNum(save.awakenPoints)}`;
                };
                this.paintProgress(fill, barW, barY, lv / AWAKEN_MAX, color);
                const step = (quiet: boolean): boolean => {
                    const cur = save.awaken[u.key] || 0;
                    if (cur >= AWAKEN_MAX) {
                        if (!quiet) this.toast('该流派已满级');
                        return false;
                    }
                    const curCost = GD.awakenUpgradeCost(cur);
                    if (save.awakenPoints < curCost) {
                        if (!quiet) {
                            audioMgr.play('ui', 0.4);
                            this.toast('觉醒点数不足');
                        }
                        return false;
                    }
                    save.awakenPoints -= curCost;
                    save.awaken[u.key] = cur + 1;
                    persist();
                    audioMgr.play('ui', 0.8);
                    refresh();
                    return true;
                };
                this.bindHoldUpgrade(upBtn, alist.view, step);
            });
            this.addBackBtn(ov);
            return;
        }

        const cardW = Math.min(W * 0.85, 620), cardH = 118, gap = 16;
        const listTop = top - 202;
        const listBottom = -H / 2 + 150;
        const contentH = GD.PERM_UPGRADES.length * (cardH + gap) - gap;
        const list = this.scrollList(ov, 0, (listTop + listBottom) / 2, cardW + 20, listTop - listBottom, contentH);

        GD.PERM_UPGRADES.forEach((u, i) => {
            const lv = save.upgrades[u.key] || 0;
            const isMax = lv >= u.maxLv;
            const price = GD.upgradePrice(u.base, lv);
            const canUpgrade = !isMax && save.totalGold >= price;
            const y = contentH / 2 - cardH / 2 - i * (cardH + gap);
            // 与觉醒卡同一套卡面：名称 / 当前效果 / 下一级预览 / 右侧等级 / 进度条 / 右下升级钮
            const card = mkRect(list.content, '#17171A', 0, y, cardW, cardH, 255, 0,
                isMax ? '#555555' : (canUpgrade ? '#FF6B35' : '#444444'), 1.5);

            this.leftLabel(card, u.name, 27, '#FFC857', -cardW / 2 + 24, 36, 320, 34, true);
            const effLabel = this.leftLabel(card, isMax ? `${u.desc(lv)}（已满级）` : u.desc(lv),
                14, '#B9B9B9', -cardW / 2 + 24, 10, cardW - 48, 22);
            const nextLabel = this.leftLabel(card, isMax ? '已达到最高等级' : `下一级：${u.next(lv)}`,
                13, isMax ? '#777777' : '#FF6B35', -cardW / 2 + 24, -15, cardW - 200, 20);
            const lvLabel = mkLabel(card, `Lv.${lv} / ${u.maxLv}`, 21, lv > 0 ? '#FFC857' : '#777777',
                cardW / 2 - 24 - 100, 32, 200, 32, { align: 'right', bold: true });

            const barW = cardW - 48;
            const barY = -cardH / 2 + 20;
            mkRect(card, '#333333', 0, barY, barW, 8, 255);
            const fill = mkRect(card, '#FF6B35', -barW / 2, barY, 1, 8, 255);

            // 升级入口：样式、位置、置灰与提示逻辑与觉醒卡一致（货币由觉醒点改为军资）
            const upBtn = mkRect(card, canUpgrade ? '#8B0000' : '#242428', cardW / 2 - 76, -16,
                104, 36, 255, 8, canUpgrade ? '#FFC857' : '#555555', 1.5);
            const btnLabel = mkLabel(upBtn, isMax ? 'MAX' : `升级 ${GD.formatNum(price)}`, 15,
                canUpgrade ? '#FFC857' : '#777777', 0, 0, 98, 34, { bold: true });
            const refresh = (): void => {
                const nl = save.upgrades[u.key] || 0;
                const nmax = nl >= u.maxLv;
                const nprice = GD.upgradePrice(u.base, nl);
                const can = !nmax && save.totalGold >= nprice;
                lvLabel.string = `Lv.${nl} / ${u.maxLv}`;
                lvLabel.color = hex(nl > 0 ? '#FFC857' : '#777777');
                effLabel.string = nmax ? `${u.desc(nl)}（已满级）` : u.desc(nl);
                nextLabel.string = nmax ? '已达到最高等级' : `下一级：${u.next(nl)}`;
                nextLabel.color = hex(nmax ? '#777777' : '#FF6B35');
                btnLabel.string = nmax ? 'MAX' : `升级 ${GD.formatNum(nprice)}`;
                btnLabel.color = hex(can ? '#FFC857' : '#777777');
                this.paintUpgradeButton(upBtn, can);
                this.paintProgress(fill, barW, barY, nl / u.maxLv, '#FF6B35');
                topInfo.string = `军资余额：${GD.formatNum(save.totalGold)}`;
            };
            this.paintProgress(fill, barW, barY, lv / u.maxLv, '#FF6B35');
            const step = (quiet: boolean): boolean => {
                const cur = save.upgrades[u.key] || 0;
                if (cur >= u.maxLv) {
                    if (!quiet) this.toast('该天赋已满级');
                    return false;
                }
                const curPrice = GD.upgradePrice(u.base, cur);
                if (save.totalGold < curPrice) {
                    if (!quiet) {
                        audioMgr.play('ui', 0.4);
                        this.toast(`军资不足 · 还需 ${GD.formatNum(curPrice - save.totalGold)} 军资`);
                    }
                    return false;
                }
                save.totalGold -= curPrice;
                save.upgrades[u.key] = cur + 1;
                persist();
                audioMgr.play('ui', 0.8);
                refresh();
                return true;
            };
            this.bindHoldUpgrade(upBtn, list.view, step);
        });

        this.addBackBtn(ov);
    }

    // 觉醒页已取消单选勾选：所有条目各自升级，升级后全部在战斗中生效

    // ===== 皮肤 =====
    private showSkins(): void {
        const W = this.W, H = this.H, top = H / 2;
        const ov = this.openScreen('Skins');
        // 再压暗一层，避免主界面按钮透出干扰卡片
        mkRect(ov, '#000000', 0, 0, W, H, 120);
        mkLabel(ov, '皮 肤', 42, '#FFC857', 0, top - 76, W - 40, 56, { bold: true });
        mkLabel(ov, `当前：${GD.skinDef(save.skins.selected).name}`, 22, '#FF6B35', 0, top - 120, W - 40, 34);

        // 纵向单列卡片：左侧皮肤立绘，右侧名称 / 人物简介 / 属性，超出可上下拖动
        const cardW = Math.min(W * 0.85, 620);
        const cardH = 210, gap = 18;
        const listTop = top - 160;
        const listBottom = -H / 2 + 150;
        const contentH = GD.SKINS.length * (cardH + gap) - gap;
        const list = this.scrollList(ov, 0, (listTop + listBottom) / 2, cardW + 20, listTop - listBottom, contentH);

        GD.SKINS.forEach((sk, i) => {
            const unlocked = save.skins.unlocked.indexOf(sk.key) >= 0;
            const selected = save.skins.selected === sk.key;
            const y = contentH / 2 - cardH / 2 - i * (cardH + gap);

            // 选中态金色光晕
            if (selected) {
                mkRect(list.content, '#FFC857', 0, y, cardW + 14, cardH + 14, 20, 14);
                mkRect(list.content, '#FFC857', 0, y, cardW + 7, cardH + 7, 38, 12);
            }
            const card = mkRect(list.content,
                selected ? '#2A2114' : (unlocked ? '#1B161D' : '#141216'),
                0, y, cardW, cardH, 255, 10);

            // 左侧：直接使用素材自带金边的整张立绘，不再程序绘制边框
            const sf = this.sf(`skin/${sk.key}`);
            const ph = cardH - 24;
            const pw = ph * (sf && sf.rect.height > 0 ? sf.rect.width / sf.rect.height : 0.672);
            const sp = mkSprite(card, sf, -cardW / 2 + 18 + pw / 2, 0, pw, ph);
            if (!unlocked) sp.color = hex('#8A8A8A', 255);

            // 右侧文字区：名称、人物简介、属性
            const padL = 20;
            const textX = -cardW / 2 + padL + pw + 20;
            const textW = cardW - padL * 2 - pw - 20;
            this.leftLabel(card, sk.name, 28, selected ? '#FFC857' : (unlocked ? '#F2E3C6' : '#7A7A7A'),
                textX, 76, textW, 34, true);
            this.leftLabel(card, sk.lore, 14, unlocked ? '#B9B9B9' : '#5F5F5F', textX, 36, textW, 46)
                .lineHeight = 20;

            const traits = GD.skinTraits(sk.key);
            traits.slice(0, 2).forEach((t, idx) => {
                const color = !unlocked
                    ? (t.kind === 'def' ? '#4F8F68' : (t.kind === 'base' ? '#777777' : '#9C7A5A'))
                    : t.kind === 'def' ? '#5DFF8A' : (t.kind === 'base' ? '#B9B9B9' : '#FFB347');
                const text = t.kind === 'base' ? `${t.label} · ${t.value}` : `${t.label} ${t.value}`;
                this.leftLabel(card, text, 17, color, textX, 2 - idx * 26, textW, 26);
            });

            // 左下角状态角标
            const badgeText = selected ? '使用中' : (unlocked ? '点击使用' : `${GD.formatNum(sk.unlockGold)} 军资`);
            const badge = mkRect(card, selected ? '#FFC857' : '#0A0A0D',
                textX + 58, -cardH / 2 + 26, 116, 30, selected ? 210 : 190, 15,
                selected ? '#FFC857' : (unlocked ? '#6B6B6B' : '#4A4A4A'), 1);
            mkLabel(badge, badgeText, 13, selected ? '#1A1206' : (unlocked ? '#E8E8E8' : '#9A9A9A'),
                0, 0, 110, 26, { bold: selected });

            this.tapInView(list.view, card, () => {
                if (!unlocked) { audioMgr.play('ui', 0.4); return; }
                save.skins.selected = sk.key;
                persist();
                audioMgr.play('ui', 0.8);
                this.showSkins();
            });
        });

        this.addBackBtn(ov);
    }

    // ===== 结算 =====
    private showResult(r: BattleResult): void {
        const battle = this.battle;
        this.battle = null;
        // 结算时同步上报全网榜（后台静默，不阻塞结算界面）
        submitRun({ kills: Math.floor(r.kills || 0), timeSec: r.timeSec || 0, combo: r.bestCombo || 0 });
        setTimeout(() => {
            if (battle) battle.destroy();
            if (this.menuRoot && this.menuRoot.isValid) this.menuRoot.destroy();
            this.menuRoot = null;
            this.buildResult(r);
        }, 350);
    }

    private buildResult(r: BattleResult): void {
        const W = this.W, H = this.H, top = H / 2;
        const root = mkNode(this.root!, 'Result', 0, 0, W, H);
        this.resultRoot = root;
        coverSprite(root, this.sf('bg/result'), W, H);
        mkRect(root, '#000000', 0, 0, W, H, 150);

        mkLabel(root, '战 斗 结 束', 46, '#FFC857', 0, top - 210, W - 60, 64, { bold: true });
        mkLabel(root, `${GD.formatNum(Math.floor(r.kills))}`, 96, '#FFFFFF', 0, top - 340, W - 60, 120, { bold: true });
        mkLabel(root, '击杀', 22, '#BBBBBB', 0, top - 412, W - 60, 30);
        mkLabel(root, `存活 ${GD.formatTime(r.timeSec)}`, 24, '#DDDDDD', 0, top - 486, W - 60, 34);
        mkLabel(root, `最高连击 ${GD.formatNum(r.bestCombo)} · 精英击杀 ${GD.formatNum(r.eliteKills)}`, 20, '#DDDDDD', 0, top - 528, W - 60, 30);
        mkLabel(root, `本局军资 +${GD.formatNum(r.gold, true)}`, 32, '#FFC857', 0, top - 600, W - 60, 44, { bold: true });
        mkLabel(root, r.detail, 16, '#999999', 0, top - 656, W - 90, 60, { lineHeight: 24 });
        mkLabel(root, `军资余额 ${GD.formatNum(save.totalGold, true)}`, 20, '#FFE066', 0, top - 730, W - 60, 32);

        // 即时排名反馈：把本局击杀换算成与上一名/上榜线的差距，驱动再来一局
        const gap = rankGapForRun(r.kills, 'all');
        let gapTitle = '';
        let gapSub = '';
        if (gap.state === 'top') {
            if (gap.total <= 1) {
                gapTitle = '本机总榜第 1 名 · 首条纪录';
                gapSub = '再打一局，刷新自己的纪录';
            } else if (gap.leadKills > 0) {
                gapTitle = `本机总榜第 1 名 · 领先第 2 名 ${GD.formatNum(gap.leadKills)} 杀`;
                gapSub = '守住榜首，继续拉大差距';
            } else {
                gapTitle = '本机总榜并列第 1 名';
                gapSub = '再多 1 杀即可独占榜首';
            }
        } else if (gap.state === 'unranked') {
            gapTitle = `距上榜（第 10 名）还差 ${GD.formatNum(gap.needKills)} 杀`;
            gapSub = `当前本机总榜第 ${gap.rank} 名 · 上榜线 ${GD.formatNum(gap.aheadKills)} 杀`;
        } else {
            gapTitle = `距上一名还差 ${GD.formatNum(gap.gap)} 杀`;
            gapSub = `本机总榜第 ${gap.rank} 名${gap.aheadName ? ` · 反超「${gap.aheadName}」` : ''}还需 ${GD.formatNum(gap.needKills)} 杀`;
        }
        const gapY = top - 800;
        const gapW = Math.min(W * 0.86, 560);
        const gapCard = mkRect(root, '#1A1208', 0, gapY, gapW, 92, 235, 12, '#8B6A2B', 1);
        mkLabel(gapCard, gapTitle, 22, '#FFC857', 0, 14, gapW - 36, 32, { bold: true });
        mkLabel(gapCard, gapSub, 15, '#9A8E7A', 0, -18, gapW - 36, 26);
        mkLabel(root, gap.note, 13, '#666666', 0, gapY - 66, W - 100, 36, { lineHeight: 18 });

        const again = mkRect(root, '#8B0000', 0, -H / 2 + 300, 460, 92, 255, 14, '#FFC857', 3);
        mkLabel(again, '再 来 一 局', 32, '#FFC857', 0, 0, 440, 88, { bold: true });
        tap(again, () => this.startBattle());

        const back = mkRect(root, '#242428', 119, -H / 2 + 180, 222, 74, 250, 12, '#888888', 2);
        mkLabel(back, '返 回 主 界 面', 24, '#DDDDDD', 0, 0, 210, 70, { bold: true });
        tap(back, () => this.showMenu());

        // 保存进度：把本局结束时的续战快照写回存档，主界面出现「继续游戏」
        const saveBtn = mkRect(root, '#241a10', -119, -H / 2 + 180, 222, 74, 250, 12, '#FFC857', 2);
        const saveTxt = mkLabel(saveBtn, '保 存 进 度', 24, '#FFC857', 0, 0, 210, 70, { bold: true });
        let saved = false;
        tap(saveBtn, () => {
            if (saved) { this.toast('本局进度已保存'); return; }
            if (!r.snapshot) { this.toast('本局无可保存进度'); return; }
            // 覆盖式写入同一份快照，重复点击不会累加或写坏存档
            save.run = { ...r.snapshot, build: { ...r.snapshot.build } };
            persist();
            saved = true;
            saveTxt.string = '已 保 存';
            saveTxt.color = hex('#9BD46B');
            this.toast('进度已保存 · 回主界面可继续');
            audioMgr.play('ui', 0.8);
        });

        mkLabel(root, `最高击杀纪录 ${GD.formatNum(save.bestKills)}`, 18, '#888888', 0, -H / 2 + 100, W - 60, 28);
        audioMgr.play('achievement', 0.8);
    }
}
