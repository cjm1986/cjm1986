import { save } from '../SaveData';
import type { SignReward } from '../SaveData';

/**
 * UI 通用纯函数（从 GameRoot.ts 迁出）。
 *
 * 这里只放不依赖任何界面状态的小工具：给按钮算文案、算倒计时、
 * 给排行榜算展示用的昵称与头像。放一起是为了让各页面共用，
 * 又不必为了一个字符串格式化去引用整个 GameRoot。
 */

/** 签到奖励按钮上的文字 */
export function signRewardButtonText(reward: SignReward): string {
    if (reward.kind === 'pet') return `宠物 ×${reward.amount}`;
    if (reward.kind === 'skill') return `技能 ×${reward.amount}`;
    return `财宝 +${reward.amount}`;
}

/** 剩余刷新时间：HH:MM:SS，跨天按自然时长倒计时 */
export function formatSignCountdown(ms: number): string {
    const total = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return `${`${h}`.padStart(2, '0')}:${`${m}`.padStart(2, '0')}:${`${s}`.padStart(2, '0')}`;
}

/** 排行榜里展示的昵称：本人且用微信昵称时显示真实昵称 */
export function lbDisplayName(entry: { me?: boolean; name: string }): string {
    if (entry.me && !save.leaderboardAnonymous
        && save.nicknameSource === 'wechat' && save.nickname) return save.nickname;
    return entry.name;
}

/** 排行榜里展示的头像：匿名时留空 */
export function lbDisplayAvatar(entry: { me?: boolean; avatarUrl?: string }): string {
    if (save.leaderboardAnonymous) return '';
    if (entry.me && save.nicknameSource === 'wechat') return save.wxAvatarUrl || entry.avatarUrl || '';
    return entry.avatarUrl || '';
}