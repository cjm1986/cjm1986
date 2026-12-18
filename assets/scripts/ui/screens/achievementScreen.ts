import { SOLID_CARD_FILLS } from '../uiCommon';
import { Label, Node } from 'cc';
import { BlockInputEvents, UITransform } from 'cc';
import { claimAllStageRewards, claimStageReward, getStageRewardProgress, getStageRewardSummary, STAGE_REWARDS } from '../../Achievements';
import { isLocalGrowthAdMock, REWARDED_AD_UNIT_GROWTH, showLocalGrowthAdMock, showRewardedAd } from '../../Ads';
import { audioMgr } from '../../AudioMgr';
import { animateScreenIn, BACK_BUTTON_PALETTE, mkBar, mkButton, mkCard, mkLabel, mkNode, mkPageHeader, UI, UI_THEMES } from '../../UIKit';

/**
 * 通关奖励：100 关纵向列表，每关财宝/攻击/生命，看广告双倍。
 *
 * 从 GameRoot.ts 迁出。界面状态仍挂在 GameRoot 上，这里只通过 host 读写。
 */
export interface AchievementScreenHost {
    W: any;
    H: any;
    openScreen: any;
    showMenu: any;
    growthAdStage: any;
    toast: any;
    mkReturnButton: any;
    goBack: any;
    scrollList: any;
    tapInView: any;
    leftLabel: any;
    overlay: any;
}

export class AchievementScreen {
    constructor(private host: AchievementScreenHost) {}

    showAchievements(initialOffset = -1): void {
        const W = this.host.W, H = this.host.H;
        const theme = UI_THEMES.achievements;
        const ov = this.host.openScreen('Achievements', () => this.host.showMenu(), { theme });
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
                if (this.host.growthAdStage !== null) return;
                const result = claimAllStageRewards();
                if (result.claimed <= 0) return;
                audioMgr.play('reward', 0.75, 120);
                this.showAchievements(initialOffset);
                this.host.toast(`已领取 ${result.claimed} 关 · 财宝 +${result.reward.treasure} · 攻击 +${result.reward.attack} · 生命 +${result.reward.hp}`);
            }, {
                variant: overall.claimable > 0 ? 'primary' : 'disabled',
                width: panelW - 64, height: 54, fontSize: 21, enabled: overall.claimable > 0,
            });

        this.buildAchvPage(panel, initialOffset);
        // 返回按钮收进成长面板内底部，不再铺屏幕底条压在主界面导航上。
        mkButton(panel, '返回主界面', 0, -panelH / 2 + 32, () => this.host.goBack(),
            { width: 220, height: 42, fontSize: 18, variant: 'secondary',
                palette: BACK_BUTTON_PALETTE, strokeWidth: 1.8 });
        animateScreenIn(ov);
    }
    buildAchvPage(ov: Node, initialOffset = -1): void {
        const W = ov.getComponent(UITransform)?.width || this.host.W;
        const H = ov.getComponent(UITransform)?.height || this.host.H;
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
        const list = this.host.scrollList(ov, 0, (listTop + listBottom) / 2, W - 24,
            listH, contentH, offset);
        const bind = (node: Node, cb: () => void) => this.host.tapInView(list.view, node, cb);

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

            this.host.leftLabel(card, `第 ${def.stage} 关`, 22,
                p.claimed ? '#A99C82' : p.claimable ? UI.gold : UI.text,
                -cardW / 2 + 22, 22, 140, 30, true);
            this.host.leftLabel(card, `财宝 +${def.treasure}  攻击 +${def.attack}  生命 +${def.hp}`, 15,
                p.claimed ? '#77705F' : p.claimable ? '#A9DFB9' : UI.muted,
                -cardW / 2 + 22, -17, 350, 26, p.claimable);
            mkLabel(card, p.claimed ? '已领取' : p.claimable ? '可领取' : '未通关', 14,
                p.claimed ? UI.success : p.claimable ? '#F0CE7D' : UI.dim,
                178, 22, 120, 22,
                { align: 'right', bold: p.claimable, wrap: false });

            const grant = (doubled: boolean): void => {
                const result = claimStageReward(def.stage, doubled);
                if (!result.ok || !result.reward) {
                    this.host.toast(result.reason === 'claimed' ? '该关奖励已领取' : '请先通关该关卡');
                    return;
                }
                audioMgr.play('reward', 0.65, 120);
                const reward = result.reward;
                if (this.host.overlay?.isValid && this.host.overlay.name === 'Achievements') {
                    this.showAchievements(list.getOffset());
                }
                this.host.toast(`第 ${def.stage} 关${doubled ? '双倍' : ''} · 财宝 +${reward.treasure} · 攻击 +${reward.attack} · 生命 +${reward.hp}`);
            };

            mkButton(card, p.claimed ? '已领取' : p.claimable ? '领取' : '未解锁',
                132, -18, () => {
                    if (!p.claimable || this.host.growthAdStage !== null) return;
                    grant(false);
                }, {
                    variant: p.claimed || !p.claimable ? 'disabled' : 'primary',
                    width: 82, height: 44, fontSize: 17,
                    enabled: p.claimable, bind,
                });
            const localAdMock = isLocalGrowthAdMock();
            mkButton(card, localAdMock ? '模拟双倍' : '广告双倍', 242, -18, () => {
                if (!p.claimable || this.host.growthAdStage !== null) return;
                this.host.growthAdStage = def.stage;
                const adPromise = localAdMock
                    ? showLocalGrowthAdMock()
                    : showRewardedAd(REWARDED_AD_UNIT_GROWTH);
                adPromise.then(adResult => {
                    if (this.host.growthAdStage === def.stage) this.host.growthAdStage = null;
                    if (adResult !== 'completed') {
                        this.host.toast(adResult === 'unavailable' ? '广告暂不可用，未发放双倍奖励' : '未完整观看广告，未发放双倍奖励');
                        return;
                    }
                    grant(true);
                }).catch(() => {
                    if (this.host.growthAdStage === def.stage) this.host.growthAdStage = null;
                    this.host.toast('广告播放失败，未发放双倍奖励');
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
}
