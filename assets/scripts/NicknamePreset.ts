// 预设昵称生成：前缀+主体，或主体+后缀；可选再拼一个“·标签”。
// 昵称不再接受自由文本输入，生成结果仍会走本地敏感词/同音过滤与云端 msgSecCheck 兜底。

import { checkNicknameLocal, NICKNAME_MAX, NICKNAME_MIN, NICKNAME_SEP } from './ContentSecurity';
import { NICKNAME_BODIES, NICKNAME_PREFIXES, NICKNAME_SUFFIXES, NICKNAME_TAGS } from './NicknamePool';

function pick(list: string[]): string {
    return list[Math.floor(Math.random() * list.length)];
}

/** 随机生成一个不超过 maxLen 字的主体名。 */
export function generatePresetBase(maxLen = 6): string {
    const limit = Math.max(NICKNAME_MIN, Math.min(NICKNAME_MAX, maxLen));
    for (let i = 0; i < 40; i++) {
        const name = Math.random() < 0.5
            ? pick(NICKNAME_PREFIXES) + pick(NICKNAME_BODIES)
            : pick(NICKNAME_BODIES) + pick(NICKNAME_SUFFIXES);
        if (Array.from(name).length <= limit) return name;
    }
    return Array.from('荒原行者').slice(0, limit).join('');
}

/** 主体名 + 可选“·标签”，并保证不超过 8 字。 */
export function composePresetNickname(base: string, tag?: string): string {
    const safeBase = (base || '').trim() || '荒原行者';
    if (!tag) return Array.from(safeBase).slice(0, NICKNAME_MAX).join('');
    const tail = `${NICKNAME_SEP}${tag}`;
    const maxBase = Math.max(NICKNAME_MIN, NICKNAME_MAX - Array.from(tail).length);
    return Array.from(safeBase).slice(0, maxBase).join('') + tail;
}

/** 从已有昵称里拆出可选后缀标签；拆不出时 tag 为空。 */
export function splitPresetTag(name: string): { base: string; tag: string } {
    const text = (name || '').trim();
    for (const tag of NICKNAME_TAGS) {
        const tail = `${NICKNAME_SEP}${tag}`;
        if (text.length > tail.length && text.slice(-tail.length) === tail) {
            return { base: text.slice(0, text.length - tail.length), tag };
        }
    }
    return { base: text, tag: '' };
}

/** 生成一个可直接使用的预设昵称；极端情况下回退到固定安全名。 */
export function generatePresetNickname(tag?: string): string {
    const maxBase = tag
        ? Math.max(NICKNAME_MIN, NICKNAME_MAX - Array.from(`${NICKNAME_SEP}${tag}`).length)
        : NICKNAME_MAX;
    for (let i = 0; i < 40; i++) {
        const name = composePresetNickname(generatePresetBase(maxBase), tag);
        if (checkNicknameLocal(name).status === 'pass') return name;
    }
    const fallback = composePresetNickname('荒原行者', tag);
    return checkNicknameLocal(fallback).status === 'pass' ? fallback : '荒原行者';
}
