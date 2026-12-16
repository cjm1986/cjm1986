import { AssetManager, AudioClip, AudioSource, Node, assetManager, director, game, sys } from 'cc';
import { save } from './SaveData';

// ===== 统一音频入口 =====
// 资源路径集中在此表：后续替换正式素材只改这里，不动调用点
export const SFX_FILES: Record<string, string> = {
    slash: 'sfx/slash',     // 挥砍（刀光出鞘/破空）
    hit: 'sfx/hit',         // 命中小怪
    kill: 'sfx/kill',       // 击杀
    ult: 'sfx/ult',         // 圣剑释放
    click: 'sfx/click',     // 按钮点击
    upgrade: 'sfx/upgrade', // 升级成功
};
export const BGM_FILE = 'bgm_dark_loop'; // assets/audio/bgm_dark_loop.ogg

class AudioManager {
    public enabled = true;      // 战斗音效开关
    public musicEnabled = true; // 背景音乐开关
    public sfxVolume = 1;       // 0 ~ 1
    public musicVolume = 0.4;   // 0 ~ 1，默认偏轻

    private root: Node | null = null;
    private sfx: AudioSource | null = null;
    private bgm: AudioSource | null = null;
    private clips: Record<string, AudioClip> = {};
    private bgmClip: AudioClip | null = null;
    private lastPlay: Record<string, number> = {};
    private loading: Promise<void> | null = null;
    private unlocked = !sys.isBrowser;
    private wantMusic = false;

    // 创建常驻节点；H5 首次交互后再解锁播放
    init(): void {
        if (this.root && this.root.isValid) return;
        const scene = director.getScene();
        if (!scene) return;
        const n = new Node('AudioMgr');
        scene.addChild(n);
        game.addPersistRootNode(n);
        this.sfx = n.addComponent(AudioSource);

        const m = new Node('Bgm');
        n.addChild(m);
        this.bgm = m.addComponent(AudioSource);
        this.bgm.loop = true;
        this.root = n;

        if (sys.isBrowser) {
            const doc: any = (globalThis as any).document;
            if (doc && doc.addEventListener) {
                const unlock = () => {
                    this.unlocked = true;
                    if (this.wantMusic) this.playMusic();
                };
                doc.addEventListener('pointerdown', unlock);
            }
        }
    }

    // 加载 audio 资源包（bundle）；失败时静默降级，不影响游戏
    loadAll(bundle?: AssetManager.Bundle | null): Promise<void> {
        this.init();
        if (this.loading) return this.loading;
        this.loading = new Promise<void>(resolve => {
            const onBundle = (b: AssetManager.Bundle | null) => {
                if (!b) { resolve(); return; }
                const keys = Object.keys(SFX_FILES);
                let done = 0;
                const total = keys.length + 1;
                const finish = () => { if (++done >= total) resolve(); };
                for (const k of keys) {
                    b.load(SFX_FILES[k], AudioClip, (e, clip) => {
                        if (!e && clip) this.clips[k] = clip;
                        else console.warn('[audio] missing', k, e && e.message);
                        finish();
                    });
                }
                b.load(BGM_FILE, AudioClip, (e, clip) => {
                    if (!e && clip) this.bgmClip = clip;
                    else console.warn('[audio] missing bgm', e && e.message);
                    finish();
                });
            };
            if (bundle) onBundle(bundle);
            else assetManager.loadBundle('audio', (e, b) => onBundle(e ? null : b));
        });
        return this.loading;
    }

    // 播放音效：同名单次短时间连发限流，避免多道刀光叠成噪音
    play(name: string, volume = 1, throttleMs = 55): void {
        if (!this.enabled || this.sfxVolume <= 0 || !this.sfx) return;
        const clip = this.clips[name];
        if (!clip) return;
        const now = Date.now();
        if (now - (this.lastPlay[name] || 0) < throttleMs) return;
        this.lastPlay[name] = now;
        this.sfx.playOneShot(clip, Math.max(0, Math.min(1, volume)) * this.sfxVolume);
    }

    // 循环背景音乐：已在播放同一首时不重复创建实例
    playMusic(): void {
        this.init();
        this.wantMusic = true;
        if (!this.bgm || !this.bgmClip) return;
        if (!this.musicEnabled || this.musicVolume <= 0) { this.stopMusic(); return; }
        if (!this.unlocked) return;
        this.bgm.volume = Math.max(0, Math.min(1, this.musicVolume));
        if (this.bgm.playing && this.bgm.clip === this.bgmClip) return;
        this.bgm.clip = this.bgmClip;
        this.bgm.loop = true;
        this.bgm.play();
    }

    stopMusic(): void {
        if (this.bgm && this.bgm.playing) this.bgm.stop();
    }

    // 按存档同步开关与音量（进主菜单/改设置后调用）
    applyFromSave(): void {
        this.setEnabled(save.sfxOn && save.sfxVol > 0);
        this.setMusicEnabled(save.musicOn && save.musicVol > 0);
        this.setSfxVolume(save.sfxVol);
        this.setMusicVolume(save.musicVol);
    }

    setEnabled(v: boolean): void {
        this.enabled = v;
    }

    setMusicEnabled(v: boolean): void {
        this.musicEnabled = v;
        if (!v) this.stopMusic();
        else this.playMusic();
    }

    setSfxVolume(v: number): void {
        this.sfxVolume = Math.max(0, Math.min(1, v));
    }

    setMusicVolume(v: number): void {
        this.musicVolume = Math.max(0, Math.min(1, v));
        if (this.bgm) this.bgm.volume = this.musicVolume;
        if (this.musicVolume <= 0) this.stopMusic();
        else this.playMusic();
    }
}

export const audioMgr = new AudioManager();
