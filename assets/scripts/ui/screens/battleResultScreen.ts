import { BlockInputEvents, Node } from 'cc';
import * as GD from '../../GameData';
import {
    BATTLE_BOTTOM_LIFT, BATTLE_TOP_GAP, BG_THEMES, HUD_TOP_LIFT,
} from '../../battle/battleTypes';
import type { BattleResult } from '../../battle/battleTypes';
import {
    persist, recordCardsBest, save, settleDungeonAttempt, settleStageAttempt,
    STAMINA_COST_PER_RUN, isDungeonUnlocked,
} from '../../SaveData';
import type { DungeonSettlement, StageSettlement } from '../../SaveData';
import { currentPowerScore, currentStageProgress, submitRun } from '../../LeaderboardService';
import { canShare, resultShareText, shareAppMessage } from '../../WxShare';
import {
    UI, animateScreenIn, coverSprite, mkButton, mkCard, mkChip, mkDivider,
    mkLabel, mkNode, mkRect, mkScrim, mkSigil,
} from '../../UIKit';

/**
 * 战斗结算页（从 GameRoot.ts 迁出）。
 *
 * 三种结算：副本结算、关卡结算、通用结果入口。
 * 界面状态（resultRoot / menuRoot / W / H）仍挂在 GameRoot 上，这里只通过 host 读写。
 */
export interface BattleResultHost {
    W: any;
    battle: any;
    H: any;
    resultRoot: any;
    root: any;
    menuRoot: any;
    sf: (...args: any[]) => any;
    dungeonRewardText: (...args: any[]) => any;
    mkReturnButton: (...args: any[]) => any;
    showDungeon: (...args: any[]) => any;
    startDungeon: (...args: any[]) => any;
    showMenu: (...args: any[]) => any;
    showSortie: (...args: any[]) => any;
    startStage: (...args: any[]) => any;
    toast: (...args: any[]) => any;
}

export class BattleResultScreen {
    constructor(private host: BattleResultHost) {}

    buildDungeonResult(r: BattleResult, s: DungeonSettlement): void {
        const stage = r.stage!;
        const def = GD.getDungeonDef(stage.id)!;
        const W = this.host.W, H = this.host.H, top = H / 2;
        if (this.host.resultRoot && this.host.resultRoot.isValid) this.host.resultRoot.destroy();
        const root = mkNode(this.host.root!, 'DungeonResult', 0, 0, W, H);
        root.addComponent(BlockInputEvents);
        this.host.resultRoot = root;
        coverSprite(root, this.host.sf('bg/result_dawn') || this.host.sf('bg/main_blood') || this.host.sf('bg/result'), W, H);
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
            ? this.host.dungeonRewardText(def, s)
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

        this.host.mkReturnButton(root, () => this.host.showDungeon(), -W / 2 + 100, H / 2 - 54,
            { width: 168, height: 42, fontSize: 18, text: '返回副本' });
        const btnH = compact ? 68 : 76;
        const actionY = -H / 2 + 80 + btnH / 2;
        const next = GD.dungeonsOfKind(def.kind).find(d => d.tier === def.tier + 1);
        const canNext = won && next && isDungeonUnlocked(next);
        const actionText = canNext ? '挑战下一阶' : '再次挑战';
        mkButton(root, actionText, 0, actionY, () => this.host.startDungeon(canNext ? next!.id : def.id),
            { variant: 'primary', width: W - 64, height: btnH, fontSize: 25 });
        animateScreenIn(root);
    }

    buildStageResult(r: BattleResult, s: StageSettlement): void {
        const stage = r.stage!;
        const def = GD.getStageDef(stage.id)!;
        const W = this.host.W, H = this.host.H, top = H / 2;
        if (this.host.resultRoot && this.host.resultRoot.isValid) this.host.resultRoot.destroy();
        const root = mkNode(this.host.root!, 'StageResult', 0, 0, W, H);
        root.addComponent(BlockInputEvents);
        this.host.resultRoot = root;
        coverSprite(root, this.host.sf('bg/result_dawn') || this.host.sf('bg/main_blood') || this.host.sf('bg/result'), W, H);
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
            this.host.showMenu();
            if (won) this.host.showSortie(def.id);
        };
        this.host.mkReturnButton(root, exitStageResult, -W / 2 + 100, H / 2 - 54,
            { width: 168, height: 42, fontSize: 18, text: '返回关卡' });
        const actions: { text: string; primary: boolean; cb: () => void }[] = [];
        if (won && def.id < 100) actions.push({ text: '下一关', primary: true, cb: () => this.host.startStage(def.id + 1) });
        actions.push({ text: won ? '重打本关' : '重试本关', primary: !won || def.id === 100, cb: () => this.host.startStage(def.id) });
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
            if (!ok) this.host.toast('分享需在微信小游戏中打开');
        }, { variant: 'ghost', width: 240, height: 46, fontSize: 19 });
        if (!canShare()) shareBtn.active = false;
        animateScreenIn(root);
    }

    // ===== 结算 =====
    showResult(r: BattleResult): void {
        const battle = this.host.battle;
        this.host.battle = null;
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
                if (this.host.menuRoot && this.host.menuRoot.isValid) this.host.menuRoot.destroy();
                this.host.menuRoot = null;
                if (r.skipResult) {
                    this.host.showMenu();
                    if (!settled) this.host.toast('该副本账目已结算，未重复发放奖励');
                } else if (settled) this.buildDungeonResult(r, settled);
                else {
                    this.host.showDungeon();
                    this.host.toast('该副本账目已结算，未重复发放奖励');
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
                if (this.host.menuRoot && this.host.menuRoot.isValid) this.host.menuRoot.destroy();
                this.host.menuRoot = null;
                if (r.skipResult) {
                    this.host.showMenu();
                    if (!settled) this.host.toast('该关卡账目已结算，未重复发放奖励');
                } else if (settled) this.buildStageResult(r, settled);
                else {
                    const stageId = r.stage!.id;
                    const won = r.stage!.won;
                    this.host.showMenu();
                    if (won) this.host.showSortie(stageId);
                    this.host.toast('该关卡账目已结算，未重复发放奖励');
                }
            }, 350);
            return;
        }
        // 无尽模式已移除；非关卡结果只返回主界面，不再创建旧无尽结算或续战入口。
        if (battle) battle.destroy();
        this.host.showMenu();
    }
}