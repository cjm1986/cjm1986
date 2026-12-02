import { AssetManager } from 'cc';

// 音频系统暂停使用：所有音效与背景音乐不再加载、不再播放，待后续重新设计。
class AudioManager {
    public enabled = false;      // 战斗音效
    public musicEnabled = false; // 背景音乐
    public sfxVolume = 1;        // 音效音量（0.1 ~ 1）
    public musicVolume = 1;      // 音乐音量（0.1 ~ 1）

    init(): void {}

    loadAll(_bundle: AssetManager.Bundle | null): Promise<void> {
        return Promise.resolve();
    }

    play(_name: string, _volume = 1, _throttleMs = 55): void {}

    playMusic(_name: string, _volume = 0.5): void {}

    stopMusic(): void {}

    setEnabled(v: boolean): void {
        this.enabled = v;
    }

    setMusicEnabled(v: boolean): void {
        this.musicEnabled = v;
    }

    setSfxVolume(v: number): void {
        this.sfxVolume = Math.max(0, Math.min(1, v));
    }

    setMusicVolume(v: number): void {
        this.musicVolume = Math.max(0, Math.min(1, v));
    }
}

export const audioMgr = new AudioManager();
