import { Node, Sprite } from 'cc';
import { BlockInputEvents, Color, Graphics, Label, Mask } from 'cc';
import { audioMgr } from '../../AudioMgr';
import { Battle } from '../../Battle';
import { BattleResult } from '../../battle/battleTypes';
import { abandonPendingAttempt, beginDungeonAttempt, beginStageAttempt, DungeonSettlement, getDungeonDailyStatus, getDungeonProgress, getStageProgress, getTotalSkillCopies, hasPendingAttempt, isDungeonUnlocked, isStageUnlocked, refundStaminaForRun, rollbackDungeonAttempt, rollbackStageAttempt, save, spendStaminaForRun, STAMINA_COST_PER_RUN, STAMINA_MAX, TEST_ALL_SKILL_DUNGEONS_OPEN } from '../../SaveData';
import { animateScreenIn, BOTTOM_RETURN_BAR_HEIGHT, coverSprite, METAL, mkButton, mkCard, mkChip, mkLabel, mkNode, mkPageHeader, mkRect, mkResourceBadge, mkSigil, setOpacity, SigilKind, TYPE, UI, UI_THEMES, uiHex, wxTopInset } from '../../UIKit';
import * as GD from '../../GameData';

/**
 * 副本与出征：副本列表/详情、副本奖励文案、开始副本、关卡出征、开战。
 *
 * 从 GameRoot.ts 迁出。界面状态仍挂在 GameRoot 上，这里只通过 host 读写。
 */
export interface DungeonScreenHost {
    W: any;
    H: any;
    openScreen: any;
    showMenu: any;
    scrollList: any;
    sf: any;
    toast: any;
    tapInView: any;
    mkSoulIcon: any;
    mkMainArtIcon: any;
    stageStarting: any;
    menuRoot: any;
    overlay: any;
    overlayBack: any;
    resultRoot: any;
    battle: any;
    root: any;
    sfs: any;
    showResult: any;
    heroEffect: any;
    fxEffect: any;
    mkReturnButton: any;
    goBack: any;
    showStaminaShortage: any;
}

export class DungeonScreen {
    constructor(private host: DungeonScreenHost) {}

    dungeonRewardName(kind: GD.DungeonKind): string {
        return kind === 'pet' ? '随机宠物' : kind === 'skill' ? '同名技能' : '战魂';
    }

    dungeonRewardAmountText(def: GD.DungeonDef): string {
        if (def.kind === 'pet') return '1 只';
        if (def.kind === 'skill') return `${Math.max(1, def.tier)} 个`;
        return `+${def.rewardAmount}`;
    }

    dungeonRewardText(def: GD.DungeonDef, settlement?: DungeonSettlement): string {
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

    dungeonCurrency(kind: GD.DungeonKind): { value: number; icon: SigilKind; art: string } {
        if (kind === 'pet') {
            return { value: Object.values(save.petLevels).filter(lv => lv > 0).length, icon: 'paw', art: 'pet' };
        }
        if (kind === 'skill') return { value: getTotalSkillCopies(), icon: 'book', art: 'skills' };
        return { value: save.skinFragments, icon: 'soul', art: 'soul' };
    }

    showDungeon(): void {
        const W = this.host.W, H = this.host.H, top = H / 2 - wxTopInset();
        const theme = UI_THEMES.boss;
        const ov = this.host.openScreen('Dungeon', () => this.host.showMenu(), { theme });
        mkPageHeader(ov, '副本', top, () => this.host.showMenu(), '',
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
        const list = this.host.scrollList(ov, 0, (listTop + listBottom) / 2, W, listH, contentH);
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
            coverSprite(thumb, this.host.sf(thumbs[kind]), thumbW, thumbH);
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
                    this.host.toast(`请先通关主线第 ${shown.unlockStage} 关`);
                    return;
                }
                if (daily.remaining <= 0) {
                    this.host.toast('今日挑战次数已用完，0 点重置');
                    return;
                }
                this.startDungeon(shown.id);
            }, {
                width: rightW, height: 78, fontSize: TYPE.h3,
                variant: canChallenge ? 'primary' : 'secondary',
                strokeWidth: 1.8,
                bind: (node, cb) => this.host.tapInView(list.view, node, cb),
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
            this.host.tapInView(list.view, card, () => {
                audioMgr.play('click', 0.45, 60);
                this.showDungeonDetail(shown.id);
            });
        });
        animateScreenIn(ov);
    }

    showDungeonDetail(id: number | string): void {
        const initial = GD.getDungeonDef(id);
        if (!initial || !GD.isDungeonKindEnabled(initial.kind)) {
            this.host.toast('该副本暂未开放');
            this.showDungeon();
            return;
        }
        const W = this.host.W, H = this.host.H, top = H / 2 - wxTopInset();
        const theme = UI_THEMES.boss;
        const ov = this.host.openScreen('DungeonDetail', () => this.showDungeon(), { theme });
        mkPageHeader(ov, GD.dungeonKindName(initial.kind), top, () => this.showDungeon(), '',
            { ornaments: false, divider: false, theme, backText: '返回副本' });
        const currency = this.dungeonCurrency(initial.kind);
        mkResourceBadge(ov, GD.formatNum(currency.value), W / 2 - 126, top - 112, 208,
            { icon: currency.icon, iconFrame: currency.art ? this.host.sf(`mainicon/${currency.art}`) : undefined,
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
            const detailList = this.host.scrollList(body, 0, (contentTop + contentBottom) / 2,
                W, viewH, panelH);
            const panel = detailList.content;
            mkCard(panel, 0, 0, panelW, panelH, {
                fill: '#17130F', topFill: '#2D2318', bottomFill: '#0A0908',
                stroke: unlocked ? def.color : '#554B3E', strokeWidth: 1.8, radius: 14,
                glow: unlocked ? def.color : undefined, glowAlpha: 24, shadow: true,
            });
            const art = currency.art === 'soul'
                ? this.host.mkSoulIcon(panel, 0, 214, 92)
                : this.host.mkMainArtIcon(panel, currency.art, 0, 214, 76);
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
                        this.host.toast(msg || '没有进行中的挑战');
                        if (msg) draw();
                        return;
                    }
                    if (!unlocked) {
                        this.host.toast(`请先通关主线第 ${def.unlockStage} 关`);
                        return;
                    }
                    if (daily.remaining <= 0) {
                        this.host.toast('今日挑战次数已用完，0 点重置');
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

    startDungeon(id: number): void {
        if (this.host.stageStarting) return;
        const def = GD.getDungeonDef(id);
        if (!def || !GD.isDungeonKindEnabled(def.kind)) {
            this.host.toast('该副本暂未开放');
            return;
        }
        this.host.stageStarting = true;
        let attemptId = '';
        try {
            const begun = beginDungeonAttempt(id);
            if (!begun.ok) {
                const reason = (begun as {
                    ok: false; reason: 'invalid' | 'locked' | 'busy' | 'exhausted';
                }).reason;
                this.host.toast(reason === 'locked' ? '该难度尚未解锁'
                    : reason === 'busy' ? '已有正在结算的挑战'
                        : reason === 'exhausted' ? '今日挑战次数已用完，0 点重置' : '副本不存在');
                return;
            }
            attemptId = begun.attempt.id;
            if (this.host.menuRoot && this.host.menuRoot.isValid) this.host.menuRoot.destroy();
            this.host.menuRoot = null;
            if (this.host.overlay && this.host.overlay.isValid) this.host.overlay.destroy();
            this.host.overlay = null;
            this.host.overlayBack = null;
            if (this.host.resultRoot && this.host.resultRoot.isValid) this.host.resultRoot.destroy();
            this.host.resultRoot = null;
            this.host.battle = new Battle(this.host.root!, this.host.sfs,
                (r: BattleResult) => this.host.showResult(r),
                this.host.heroEffect,
                this.host.fxEffect,
                { def: begun.def, attemptId: begun.attempt.id, dungeon: true },
            );
        } catch (e) {
            // 战斗构造异常：回滚账目与当日次数，清掉半成品战斗层
            console.error('[battle] 副本启动失败', e);
            if (attemptId) rollbackDungeonAttempt(attemptId);
            const leftover = this.host.root && this.host.root.isValid ? this.host.root.getChildByName('Battle') : null;
            if (leftover && leftover.isValid) leftover.destroy();
            this.host.battle = null;
            this.host.toast('战斗启动失败，已退还本次次数');
            this.host.showMenu();
        } finally {
            this.host.stageStarting = false;
        }
    }

    // 最高已解锁关卡：解锁规则要求前一关通关，异常进度时也至少保留第 1 关。
    highestUnlockedStage(): number {
        let highest = 1;
        for (const def of GD.STAGE_DEFS) {
            if (isStageUnlocked(def.id)) highest = def.id;
        }
        return highest;
    }

    // ===== 出征准备：仅保留每 8 波宝箱与体力开战 =====
    showSortie(stageId: number): void {
        // 兜底：上一次进入流程若因异常中断，别让按钮永久静默失效
        this.host.stageStarting = false;
        const requested = Math.max(1, Math.min(GD.STAGE_DEFS.length, stageId));
        const selected = isStageUnlocked(requested) ? requested : this.highestUnlockedStage();
        const progress = getStageProgress(selected);
        const unlocked = isStageUnlocked(selected);
        const W = this.host.W, H = this.host.H, top = H / 2 - wxTopInset();
        const ov = this.host.openScreen('Sortie', () => this.host.showMenu(), { theme: UI_THEMES.stage });
        const rewardCard = mkCard(ov, 0, 34, W - 72, 540, {
            fill: '#15130F', topFill: '#282319', bottomFill: '#0B0B09',
            stroke: '#7E6B49', strokeWidth: 2, radius: 10, shadow: true,
        });
        rewardCard.addComponent(BlockInputEvents);
        mkLabel(ov, '每 8 波可领取通关宝箱', 22, UI.gold, 0, 260, W - 110, 34,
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
            const art = this.host.mkMainArtIcon(chest, 'chest', 0, 0, 60, 50);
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
                this.host.toast(msg || '没有进行中的挑战');
                if (msg) this.showSortie(selected);
                return;
            }
            if (!unlocked) { this.host.toast('请先通关上一关'); return; }
            this.startStage(selected);
        }, {
            width: 420, height: 74, fontSize: 27,
            variant: pending ? 'danger' : unlocked ? 'primary' : 'secondary',
            // 未解锁也保持可点，点了明确提示，避免“按了没反应”
            enabled: true,
        });
        mkLabel(ov, `当前体力 ${GD.formatNum(save.stamina)} / ${STAMINA_MAX} · 体力不足时无法出征`,
            17, UI.muted, 0, actionY - 54, W - 80, 28, { wrap: false });
        this.host.mkReturnButton(ov, () => this.host.goBack(), -W / 2 + 124, 268);
        animateScreenIn(ov);
    }

    startStage(id: number): void {
        if (this.host.stageStarting) {
            // 不静默返回：按钮点不动时要能看见原因
            this.host.toast('正在进入战斗，请稍候');
            return;
        }
        this.host.stageStarting = true;
        let attemptId = '';
        let charged = false;
        try {
            if (!spendStaminaForRun()) {
                this.host.showStaminaShortage();
                return;
            }
            charged = true;
            const begun = beginStageAttempt(id);
            if (!begun.ok) {
                // 关卡校验失败时退回本次体力，避免无法挑战仍扣体力。
                refundStaminaForRun();
                const reason = (begun as { ok: false; reason: 'invalid' | 'locked' | 'busy' }).reason;
                this.host.toast(reason === 'locked' ? '请先通关上一关'
                    : reason === 'busy' ? '已有正在结算的关卡挑战' : '关卡不存在');
                return;
            }
            attemptId = begun.attempt.id;
            if (this.host.menuRoot && this.host.menuRoot.isValid) this.host.menuRoot.destroy();
            this.host.menuRoot = null;
            if (this.host.overlay && this.host.overlay.isValid) this.host.overlay.destroy();
            this.host.overlay = null;
            this.host.overlayBack = null;
            if (this.host.resultRoot && this.host.resultRoot.isValid) this.host.resultRoot.destroy();
            this.host.resultRoot = null;
            this.host.battle = new Battle(this.host.root!, this.host.sfs,
                (r: BattleResult) => this.host.showResult(r),
                this.host.heroEffect,
                this.host.fxEffect,
                { def: begun.def, attemptId: begun.attempt.id },
            );
        } catch (e) {
            // 战斗构造异常：回滚账目与体力，清掉半成品战斗层，避免本会话永久 busy
            console.error('[battle] 关卡启动失败', e);
            // 预览环境看不到控制台时，把错误摘要留在页面上并落一份到 localStorage 方便排查
            const detail = e instanceof Error ? `${e.message}` : String(e);
            try { localStorage.setItem('__lastBattleError', `${detail}\n${(e as Error)?.stack || ''}`); } catch { /* 忽略存储异常 */ }
            if (attemptId) rollbackStageAttempt(attemptId);
            if (charged) refundStaminaForRun();
            const leftover = this.host.root && this.host.root.isValid ? this.host.root.getChildByName('Battle') : null;
            if (leftover && leftover.isValid) leftover.destroy();
            this.host.battle = null;
            this.host.toast(`战斗启动失败：${detail.slice(0, 40)}`);
            this.host.showMenu();
        } finally {
            this.host.stageStarting = false;
        }
    }

    backToMenu(): void {
        setTimeout(() => this.host.showMenu(), 0);
    }
}
