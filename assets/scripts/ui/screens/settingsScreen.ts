import { Node, Sprite, director } from 'cc';
import { BlockInputEvents, Color, EventTouch, game, Graphics, Label, UITransform, Vec3 } from 'cc';
import { audioMgr } from '../../AudioMgr';
import { deleteMyLeaderboard, getLeaderboardPlayerId, setCloudEnabled, syncLeaderboardIdentity } from '../../LeaderboardService';
import { clearLocalGameData, consumeNicknameResetNotice, persist, readSaveHistory, restoreSaveHistory, save } from '../../SaveData';
import { animateScreenIn, BACK_BUTTON_PALETTE, drawBackdrop, mkButton, mkCard, mkChip, mkEmptyState, mkLabel, mkNode, mkPageHeader, mkRect, mkScrim, mkSigil, mkSprite, tap, TYPE, UI, UI_THEMES, uiHex, wxTopInset } from '../../UIKit';
import * as GD from '../../GameData';

/**
 * 设置与隐私：音量、保存进度、进度历史、清档确认、UID 复制、隐私开关。
 *
 * 从 GameRoot.ts 迁出。界面状态仍挂在 GameRoot 上，这里只通过 host 读写。
 */
export interface SettingsScreenHost {
    W: any;
    H: any;
    openScreen: any;
    showMenu: any;
    applyWxAvatar: any;
    onWxProfileTap: any;
    mountWxProfileButton: any;
    menuLocked: any;
    mkReturnButton: any;
    goBack: any;
    overlay: any;
    toast: any;
    lbCache: any;
    leftLabel: any;
    tapInView: any;
    menuRoot: any;
    root: any;
    overlayBack: any;
    applyScreenBackground: any;
    scrollList: any;
    pendingNotice: any;
}

export class SettingsScreen {
    constructor(private host: SettingsScreenHost) {}

    showSettings(): void {
        const W = this.host.W, H = this.host.H;
        const ov = this.host.openScreen('Settings', () => this.host.showMenu(), { theme: UI_THEMES.settings });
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
        if (save.wxAvatarUrl) this.host.applyWxAvatar(avatarImage);
        tap(avatar, () => this.host.onWxProfileTap());
        this.host.mountWxProfileButton(avatar, 108, () => this.showSettings());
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
        mkButton(ov, '兑换码', (btnW + 12) / 2, btnY, () => this.host.menuLocked('兑换码'),
            { width: btnW, height: 78, fontSize: 27, variant: 'secondary' });
        // 返回按钮放在面板内最下方，不再作为底条压在主界面导航上。
        mkButton(panel, '返回主界面', 0, -panelH / 2 + 27, () => this.host.goBack(),
            { width: panelW - 108, height: 44, fontSize: 19, variant: 'secondary',
                palette: BACK_BUTTON_PALETTE, strokeWidth: 1.8 });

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

    settingsVolumeRow(parent: Node, x: number, y: number, w: number,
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

    showClearDataConfirm(): void {
        const ov = this.host.overlay;
        if (!ov || !ov.isValid) return;
        const W = this.host.W, H = this.host.H;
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
            // Web / 预览环境：整页重载最彻底，模块里的内存状态也会一起重建
            const loc = (globalThis as { location?: { reload?: () => void } }).location;
            if (loc && typeof loc.reload === 'function') {
                loc.reload();
                return;
            }
            const scene = director.getScene();
            if (scene) director.loadScene(scene.name);
            else game.restart();
        }, { width: 210, height: 66, fontSize: 23, variant: 'danger' });
        animateScreenIn(wrap);
    }

    copyPlayerUid(): void {
        const uid = getLeaderboardPlayerId();
        const wx = (globalThis as any).wx;
        if (wx && typeof wx.setClipboardData === 'function') {
            wx.setClipboardData({ data: uid });
            return;
        }
        try {
            const nav = (globalThis as any).navigator;
            if (nav?.clipboard?.writeText) {
                void nav.clipboard.writeText(uid).then(() => this.host.toast('UID 已复制')).catch(() => this.host.toast(`UID：${uid}`));
                return;
            }
        } catch { /* 非安全上下文时直接展示 UID */ }
        this.host.toast(`UID：${uid}`);
    }

    // ===== 隐私与榜单设置：匿名上榜 / 不上榜 / 删除云端记录 =====
    showPrivacySettings(): void {
        const W = this.host.W, H = this.host.H, top = H / 2 - wxTopInset();
        // 从“游戏设置”进入，返回时回到设置面板而不是直接回主界面
        const ov = this.host.openScreen('PrivacySettings', () => this.showSettings(), { theme: UI_THEMES.privacy });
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
                this.host.toast('云端榜单已开启');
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
                if (!agreed) { this.host.toast('请先同意云端授权'); return; }
                save.leaderboardAnonymous = !save.leaderboardAnonymous;
                persist();
                // 立即同步云端已有记录的展示名，避免继续沿用旧昵称
                syncLeaderboardIdentity();
                this.showPrivacySettings();
            });
        this.privacyToggleRow(ov, y0 - (rowH + gap), cardW, '不上榜',
            '结算后不向云端提交关卡、波数与攻击，仍可浏览榜单', save.leaderboardOptOut, agreed, () => {
                if (!agreed) { this.host.toast('请先同意云端授权'); return; }
                save.leaderboardOptOut = !save.leaderboardOptOut;
                persist();
                // 关闭“不上榜”后把真实昵称/匿名名补同步到已有记录
                if (!save.leaderboardOptOut) syncLeaderboardIdentity();
                this.showPrivacySettings();
            });

        const delY = y0 - 2 * (rowH + gap) - 6;
        mkButton(ov, '删除我的榜单记录', 0, delY, () => {
            if (!agreed) { this.host.toast('未开启云端授权，无法删除云端记录'); return; }
            this.host.toast('正在删除云端记录…');
            deleteMyLeaderboard().then(res => {
                // 删除成功后清掉页面内与本地离线缓存，避免旧榜继续显示自己的记录
                if (res.ok) this.host.lbCache = {};
                this.host.toast(res.msg);
            });
        }, { variant: agreed ? 'danger' : 'disabled', width: cardW, height: 76, fontSize: 22, enabled: agreed });

        mkLabel(ov, '删除只清理云端榜单记录，本机战绩与存档不受影响。', 17, UI.dim,
            0, delY - 68, cardW, 40, { lineHeight: 24 });
        animateScreenIn(ov);
    }

    privacyToggleRow(parent: Node, y: number, w: number, title: string, desc: string,
        on: boolean, enabled: boolean, onTap: () => void): void {
        const row = mkCard(parent, 0, y, w, 108, {
            fill: enabled ? '#18110C' : '#141416',
            stroke: enabled && on ? '#C99B45' : '#463D33', strokeWidth: 1.4, shadow: false,
            glow: enabled && on ? '#C99B45' : undefined, glowAlpha: 20,
        });
        // 左对齐文本用 leftLabel：入参是左缘，避免按中心点定位导致文字溢出到卡片外
        const textW = w - 190;
        this.host.leftLabel(row, title, 24, enabled ? (on ? '#FFC857' : '#DDDDDD') : '#666666',
            -w / 2 + 24, 22, textW, 32, true);
        this.host.leftLabel(row, desc, 15, enabled ? '#9A8E7A' : '#555555',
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
    volumeRow(parent: Node, view: Node, x: number, y: number, w: number, label: string,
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
        this.host.tapInView(view, toggle, onToggle);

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
    showSaveHistory(): void {
        if (!this.host.menuRoot || !this.host.menuRoot.isValid) return;
        if (this.host.overlay && this.host.overlay.isValid) this.host.overlay.destroy();
        const W = this.host.W, H = this.host.H;
        const ov = mkNode(this.host.root!, 'SaveHistory', 0, 0, W, H);
        ov.addComponent(BlockInputEvents);
        this.host.overlay = ov;
        this.host.overlayBack = () => this.showSettings();
        if (!this.host.applyScreenBackground(ov, 'SaveHistory', W, H)) {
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
        const scroll = this.host.scrollList(ov, 0, (listTop + listBottom) / 2, W, listH, contentH);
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
                    if (nickFix) this.host.pendingNotice = nickFix;
                    this.host.toast('已恢复到该历史版本');
                    setTimeout(() => { this.host.showMenu(); this.showSettings(); }, 400);
                } else {
                    this.host.toast('这条历史已损坏，无法恢复');
                }
            }, { variant: 'secondary', width: 124, height: 48, fontSize: 19,
                bind: (node, cb) => this.host.tapInView(scroll.view, node, cb) });
        });

        animateScreenIn(ov);
    }
}
