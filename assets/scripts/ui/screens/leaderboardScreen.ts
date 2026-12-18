import { Label, Node } from 'cc';
import { BlockInputEvents, Graphics } from 'cc';
import { currentPowerScore, currentStageProgress, fetchLeaderboard, syncLeaderboardIdentity } from '../../LeaderboardService';
import { save } from '../../SaveData';
import { lbDisplayAvatar, lbDisplayName } from '../../ui/uiCommon';
import { animateScreenIn, BOTTOM_RETURN_BAR_HEIGHT, mkCard, mkLabel, mkNode, mkRect, mkSigil, mkSprite, mkTab, UI_THEMES, uiHex, UITheme, wxTopInset } from '../../UIKit';
import * as GD from '../../GameData';

/**
 * 排行榜：周期切换、榜单渲染、异步拉取重绘。
 *
 * 从 GameRoot.ts 迁出。界面状态仍挂在 GameRoot 上，这里只通过 host 读写。
 */
export interface LeaderboardScreenHost {
    W: any;
    H: any;
    overlay: any;
    openScreen: any;
    showMenu: any;
    lbCache: any;
    lbKind: any;
    leftLabel: any;
    lbPeriod: any;
    lbLoading: any;
    paintAvatar: any;
    scrollList: any;
    mkReturnButton: any;
    goBack: any;
    lbReqId: any;
}

export class LeaderboardScreen {
    constructor(private host: LeaderboardScreenHost) {}

    showLeaderboard(): void {
        const agreed = save.privacyConsent === 'agreed';
        const W = this.host.W, H = this.host.H, top = H / 2 - wxTopInset();
        // 每次从主界面进入时刷新全网数据；页签内部切换保留缓存
        const fromMenu = !(this.host.overlay && this.host.overlay.isValid && this.host.overlay.name === 'Leaderboard');
        // 赤血蛮荒榜单：提亮背景底色与暖铜面板，避免整页发黑。
        const lbTheme: UITheme = {
            ...UI_THEMES.leaderboard,
            accent: '#FFD0A0', deep: '#A95A43', surface: '#3B1A15',
        };
        const screen = this.host.openScreen('Leaderboard', () => this.host.showMenu(), {
            theme: lbTheme, accent: '#E58961',
        });
        if (fromMenu) {
            this.host.lbCache = {};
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
        const category = this.host.lbKind;
        const isStage = category === 'stage';
        this.host.leftLabel(ov, agreed ? '全服玩家永久进度' : '未开启云端榜单 · 仅显示个人进度',
            13, agreed ? '#B8F0C6' : '#FFC2B0', -W / 2 + 50, top - 139, panelW - 100, 24);

        const cacheKey = `${category}_${this.host.lbPeriod}`;
        const onlineData = this.host.lbCache[cacheKey];
        if (agreed && !onlineData && !this.host.lbLoading) this.loadLb(this.host.lbPeriod);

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
                || (this.host.lbLoading ? '正在连接全服榜单…' : '全服榜单暂未开放');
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
            const name = p.slot ? lbDisplayName(p.slot) : '虚位以待';
            const avatarUrl = p.slot ? lbDisplayAvatar(p.slot) : '';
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
                this.host.paintAvatar(avatarImage, avatarUrl);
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
        const list = this.host.scrollList(ov, 0, (listTop + listBottom) / 2, rowW + 12, listH, contentH);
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
            const name = ghost ? '虚位以待' : lbDisplayName(slot);
            const avatarUrl = ghost ? '' : lbDisplayAvatar(slot);
            const avatar = mkCard(row, left + rankW + 20, 0, 38, 38, {
                fill: ghost ? '#2E1A14' : '#4A2A20', stroke: ghost ? '#6B463A' : '#E0A375',
                strokeWidth: 1.2, radius: 5, shadow: false,
            });
            mkLabel(avatar, ghost ? '' : (Array.from(name)[0] || '战'), 17,
                ghost ? '#A9806C' : '#FFF0DC', 0, 0, 32, 30, { bold: true, wrap: false });
            if (!ghost && avatarUrl) {
                const avatarImage = mkSprite(avatar, null, 0, 0, 34, 34);
                this.host.paintAvatar(avatarImage, avatarUrl);
            }
            const shownName = name.length > 8 ? `${name.slice(0, 8)}…` : name;
            this.host.leftLabel(row, shownName, 19, ghost ? '#B8907C' : '#FFF0DC',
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
        this.host.leftLabel(own, '我的排名', 12, '#F0C7A6', -rowW / 2 + 7, -22, 58, 18);
        const myName = save.leaderboardAnonymous ? '匿名战士'
            : (save.nicknameSource === 'wechat' && save.nickname ? save.nickname : '微信玩家');
        const ownAvatarX = -rowW / 2 + 82;
        const ownAvatar = mkCard(own, ownAvatarX, 0, 46, 46, {
            fill: '#3A2119', stroke: '#FFD0A0', strokeWidth: 1.2, radius: 7, shadow: false,
        });
        mkLabel(ownAvatar, Array.from(myName)[0] || '战', 20, '#FFE1C5', 0, 0, 38, 32,
            { bold: true, wrap: false });
        if (!save.leaderboardAnonymous && save.wxAvatarUrl) {
            this.host.paintAvatar(mkSprite(ownAvatar, null, 0, 0, 42, 42), save.wxAvatarUrl);
        }
        this.host.leftLabel(own, myName, 21, '#FFF0DC', -rowW / 2 + 118, 8, 176, 32, true);
        this.host.leftLabel(own, bestLabel, 13, '#F0C7A6', -rowW / 2 + 118, -20, 176, 20);
        mkLabel(own, isStage ? `第 ${myValue} 关 · ${myWave} 波` : `${GD.formatNum(myValue)} 攻击`, 21, '#FFF0DC',
            rowW / 2 - 100, 0, 170, 38, { align: 'right', bold: true, wrap: false });

        const segW = 258, segY = -H / 2 + 102;
        [{ key: 'stage' as const, name: '关卡榜', icon: 'crown' as const },
            { key: 'power' as const, name: '攻击榜', icon: 'sword' as const }].forEach((item, i) => {
            const on = this.host.lbKind === item.key;
            const x = (i === 0 ? -1 : 1) * (segW / 2 + 6);
            const tab = mkTab(ov, item.name, x, segY, segW, 58, on, () => {
                if (this.host.lbKind === item.key) return;
                this.host.lbKind = item.key;
                this.showLeaderboard();
            }, { fontSize: 23, theme: lbTheme });
            mkSigil(tab, item.icon, -segW / 2 + 36, 1, 24, on ? '#FFF0DC' : '#D9B09C', 240);
        });
        this.host.mkReturnButton(screen, () => this.host.goBack(), 0, -H / 2 + 32,
            { width: 220, height: 42, fontSize: 18 });
        animateScreenIn(screen);
    }

    // 异步拉取全网榜数据，回来时仅当排行榜仍在前台才重绘
    loadLb(period: string): void {
        const cacheKey = `${this.host.lbKind}_${period}`;
        const token = ++this.host.lbReqId;
        this.host.lbLoading = true;
        fetchLeaderboard(period as any, this.host.lbKind).then(d => {
            if (token !== this.host.lbReqId) return;
            this.host.lbLoading = false;
            this.host.lbCache[cacheKey] = d;
            if (this.host.overlay && this.host.overlay.isValid && this.host.overlay.name === 'Leaderboard') {
                this.showLeaderboard();
            }
        }).catch(e => {
            if (token !== this.host.lbReqId) return;
            this.host.lbLoading = false;
            console.warn('[LB] load failed', e);
            if (this.host.overlay && this.host.overlay.isValid && this.host.overlay.name === 'Leaderboard') {
                this.showLeaderboard();
            }
        });
    }

}
