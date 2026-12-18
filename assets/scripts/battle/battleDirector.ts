import { Graphics, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import * as GD from '../GameData';
import { sliceAtlas } from '../Atlas';
import { hex, mkLabel, mkNode, mkRect, mkSprite, setOpacity } from '../UIKit';
import {
    BITE_INTERVAL_MS, BOSS_TEMP_TINT, DARK_MOB_ART_ENABLED, DARK_MOB_HEIGHT, K,
    MOB_ART_SCALE, MOB_BEHAVIOR_CAP, MOB_BEHAVIOR_SCALE, MOB_BEHAVIOR_TINT,
    MOB_FOOT_ANCHOR, MOB_HARD_CAP, MOB_NORMAL_BY_KIND, MOB_NORMAL_EXTRA_RATE,
    MOB_TIER_HP, MOB_TIER_KILLS, MOB_TIER_SCALE, MOB_TIER_SETS, MOB_TIER_WEIGHT,
    SPAWN_ALPHA_MIN, SPAWN_GUARD_ELITE_MS, SPAWN_GUARD_MOB_MS,
} from './battleTypes';
import type { Boss, BossTier, Monster, MobBehavior, StageBattleConfig } from './battleTypes';

/**
 * 刷怪与波次（从 Battle.ts 迁出）。
 *
 * 职责：难度曲线投影、怪物种类/品阶/行为抽签、刷怪与 BOSS 入场、
 * 波次推进与阶段结束判定。
 *
 * 状态（monsters / stageWaveIndex / stageSpawnTimer / difficulty ...）仍留在 Battle 里，
 * 这里只通过 host 读写，Battle 侧外部引用一行都不用改。
 */
export interface BattleDirectorHost {
    barLayer: any;
    bosses: any;
    bossLayer: any;
    clock: any;
    darkFrames: any;
    difficulty: any;
    dungeonBoss: any;
    dungeonSys: any;
    eliteFrames: any;
    ended: any;
    gruntFrames: any;
    H: any;
    mobFrames: any;
    mobNodePool: any;
    monsterLayer: any;
    monsters: any;
    runRawKills: any;
    shake: any;
    stageBossSpawned: any;
    stageConfig: any;
    stageElapsed: any;
    stageEliteSpawned: any;
    stageIntermission: any;
    stagePending: any;
    stageSpawnTimer: any;
    stageWaveIndex: any;
    stageWaveTimer: any;
    surviveTime: any;
    W: any;
    bossBarCapY: (...args: any[]) => any;
    ceilingY: (...args: any[]) => any;
    clampToLane: (...args: any[]) => any;
    claimWaveChest: (...args: any[]) => any;
    clearPlaceholderBody: (...args: any[]) => any;
    diffScale: (...args: any[]) => any;
    drawPlaceholderBody: (...args: any[]) => any;
    dungeonDef: (...args: any[]) => any;
    endStage: (...args: any[]) => any;
    fenceStopY: (...args: any[]) => any;
    isBossDungeon: (...args: any[]) => any;
    isSkillDungeon: (...args: any[]) => any;
    sf: (...args: any[]) => any;
    spawnFloat: (...args: any[]) => any;
}

export class BattleDirector {
    constructor(private host: BattleDirectorHost) {}

    isMainStage(): boolean {
        return !!this.host.stageConfig && this.host.stageConfig.dungeon !== true;
    }

    // 主线血量压制：每章（10 关）×1.55，抵消成长页/账号攻击的线性增长，
    // 让第 100 关普通怪维持在 3~5 刀，而不是越往后越容易被一刀清屏。
    stagePressureScale(): number {
        if (!this.isMainStage()) return 1;
        const s = Math.max(1, Math.min(100, Math.floor(this.host.difficulty)));
        // STAGE_DIFFICULTY_BOOST 是主线整体难度旋钮：调它等于调所有小怪/首领的血量曲线
        return Math.pow(1.55, (s - 1) / 10) * GD.STAGE_DIFFICULTY_BOOST;
    }

    // 同一关内随波次小幅提高血量；关底 BOSS 与小怪同口径（见 spawnBoss）。
    wavePressureScale(waveIndex = this.host.stageWaveIndex): number {
        if (!this.isMainStage()) return 1;
        const w = Math.max(0, Math.min(99, Math.floor(waveIndex)));
        return 1 + 0.005 * w;
    }

    // 同屏小怪上限：主线按 1-100 关分段提升，副本保留原曲线。
    mobCapForDiff(): number {
        const d = Math.max(1, this.host.difficulty);
        if (!this.isMainStage()) return Math.min(30, 4 + Math.floor((d - 1) / 6));
        const s = Math.min(100, d);
        let cap: number;
        if (s <= 10) cap = 8 + (s - 1) * 2 / 9;
        else if (s <= 30) cap = 10 + (s - 10) * 3 / 20;
        else if (s <= 60) cap = 13 + (s - 30) * 4 / 30;
        else if (s <= 90) cap = 17 + (s - 60) * 4 / 30;
        else cap = 21 + (s - 90) * 3 / 10;
        // 每波 10 只小怪 + 1 只小BOSS，上限必须装得下整波，否则出怪被卡住、波次空转
        cap = Math.max(cap + (GD.STAGE_MINI_BOSS_PER_WAVE ? 3 : 1), GD.STAGE_WAVE_MOB_COUNT + 3);
        return Math.max(1, Math.min(MOB_HARD_CAP, Math.round(cap)));
    }

    // 每波只有 3–8 只，适当放慢开局节奏；后期逐步缩短，最低 160ms。
    stageSpawnInterval(): number {
        if (!this.isMainStage()) return 320;
        const s = Math.max(1, Math.min(100, this.host.difficulty));
        let interval: number;
        if (s <= 10) interval = 520 - (s - 1) * 60 / 9;
        else if (s <= 30) interval = 460 - (s - 10) * 60 / 20;
        else if (s <= 60) interval = 400 - (s - 30) * 60 / 30;
        else if (s <= 90) interval = 340 - (s - 60) * 60 / 30;
        else interval = 280 - (s - 90) * 40 / 10;
        // 60 波的后段（第 49 波起）再压一档刷新间隔
        if (this.host.stageWaveIndex >= GD.STAGE_WAVES_PER_STAGE * 0.8) interval *= 0.9;
        return Math.max(160, Math.round(interval));
    }

    // 单波时间预算（秒）：固定 10 秒节拍，与关卡难度无关
    stageWaveSec(): number {
        return GD.STAGE_WAVE_SEC;
    }

    // 高关卡啃咬间隔由 1200ms 缓慢缩短到 1000ms；副本保持 1200ms。
    biteIntervalMs(): number {
        if (!this.isMainStage()) return BITE_INTERVAL_MS;
        const s = Math.max(1, Math.min(100, this.host.difficulty));
        return Math.round(BITE_INTERVAL_MS - Math.min(200, (s - 1) * 200 / 99));
    }

    // 新开局不再做任何养成折算：三围完全靠局内三选一，
    // 续战的三围等级由 applyRunSnapshot 从快照 cards 恢复。
    startStageWave(index: number): void {
        const def = this.host.stageConfig?.def;
        if (!def || index < 0 || index >= def.waves.length) return;
        this.host.stageWaveIndex = index;
        this.host.stagePending = def.waves[index];
        this.host.stageSpawnTimer = this.stageSpawnInterval();
        this.host.stageBossSpawned = false;
        this.host.stageEliteSpawned = false;
        // 本波重新计时：时间制推进的基准，不继承上一波剩余
        this.host.stageWaveTimer = 0;
        // 每波固定派一只小BOSS当小队长：与本波小怪一起进场，3 倍血 / 1.5 倍攻
        if (GD.STAGE_MINI_BOSS_PER_WAVE && this.isMainStage()) {
            this.spawnMonster('normal', undefined, 'mini');
        }
        // 精英波（12/24/36/48）开场即派精英，不再等上一波清空；末波留给关底 BOSS
        const waveNo = index + 1;
        if (this.isMainStage() && waveNo < def.waves.length
            && waveNo % GD.STAGE_ELITE_WAVE_STEP === 0) {
            this.host.stageEliteSpawned = this.spawnMonster('normal', undefined, 'elite');
        }
        // 波次专属机关不跨波保留
        this.host.dungeonSys.clearWaveMechanics();
        const dungeon = this.host.dungeonDef();
        if (dungeon?.key === 'pet_1' && index >= 1) {
            this.host.dungeonSys.spawnDungeonMechanic('gate', index);
            this.host.spawnFloat('断闸升起 · 点击落下可重创兽群',
                this.host.W / 2, this.host.H * 0.58, '#FFD36B', 1.2, 1500);
        } else if (dungeon?.key === 'pet_2' && (index === 1 || index >= 3)) {
            this.host.dungeonSys.spawnDungeonMechanic('crystal', index);
            this.host.spawnFloat('寒晶浮现 · 点击减缓兽群',
                this.host.W / 2, this.host.H * 0.58, '#BDEBFF', 1.2, 1500);
        } else if (dungeon?.key === 'pet_3' && (index === 1 || index === 3)) {
            this.host.dungeonSys.spawnDungeonMechanic('drum', index);
            this.host.spawnFloat('兽王战鼓出现 · 点击提升攻速',
                this.host.W / 2, this.host.H * 0.58, '#FFD36B', 1.2, 1500);
        } else if (dungeon?.key === 'skill_1' && index === 1) {
            this.host.dungeonSys.spawnDungeonMechanic('swordTomb', index);
            this.host.spawnFloat('剑冢残影出现 · 点击重置技能冷却',
                this.host.W / 2, this.host.H * 0.58, '#A9E2BC', 1.2, 1500);
        } else if (dungeon?.key === 'skill_3' && (index === 2 || index === 4)) {
            this.host.dungeonSys.spawnDungeonMechanic('stele', index);
            this.host.spawnFloat('禁武碑出现 · 击碎获得武道领悟',
                this.host.W / 2, this.host.H * 0.58, '#D9C8FF', 1.2, 1500);
        }
        this.host.spawnFloat(`第 ${index + 1} / ${def.waves.length} 波`, this.host.W / 2, this.host.H * 0.68,
            '#FFD36B', 1.4, 1000);
    }

    // 固定波次编队：按上阵顺序取怪物类型；未配置时沿用原随机出怪
    stageWaveMonsterKind(waveIndex: number): string {
        const def = this.host.stageConfig?.def;
        const fixed = (def as GD.DungeonDef | undefined)?.fixedWaves?.[waveIndex];
        if (def && fixed && fixed.length > 0) {
            const total = def.waves[waveIndex] || fixed.length;
            const spawned = Math.max(0, Math.min(fixed.length - 1, total - this.host.stagePending));
            return fixed[spawned] || 'normal';
        }
        return this.chooseMonsterKind(waveIndex);
    }

    updateStageSpawning(dtMs: number): void {
        const def = this.host.stageConfig?.def;
        if (!def) return;
        // BOSS 副本只有开场的一只超级 BOSS，不刷任何小怪或额外首领。
        if (this.host.isBossDungeon()) return;
        // 波次时间制：本波计时到点就推进下一波，不等场上清空；没打死的怪继续留在场上
        if (GD.STAGE_WAVE_TIME_DRIVEN) {
            this.host.stageWaveTimer += dtMs;
            if (this.isMainStage() && this.host.stageIntermission <= 0
                && this.host.stageWaveIndex < def.waves.length - 1
                && this.host.stageWaveTimer >= this.stageWaveSec() * 1000) {
                // 按时间离开本波也算打完，宝箱照发（清场路径由 checkStageEnd 发放，集合内去重）
                this.host.claimWaveChest(this.host.stageWaveIndex + 1);
                this.startStageWave(this.host.stageWaveIndex + 1);
            }
        }
        if (this.host.stageIntermission > 0) {
            this.host.stageIntermission -= dtMs;
            if (this.host.stageIntermission > 0) return;
            this.host.stageIntermission = 0;
            this.startStageWave(this.host.stageWaveIndex + 1);
        }

        const interval = this.stageSpawnInterval();
        const mobCap = Math.min(MOB_HARD_CAP, this.mobCapForDiff());
        this.host.stageSpawnTimer += dtMs;
        let burst = 0;
        while (this.host.stagePending > 0 && this.host.stageSpawnTimer >= interval
            && this.host.monsters.length < mobCap && burst < 3) {
            this.host.stageSpawnTimer -= interval;
            if (!this.spawnMonster(this.stageWaveMonsterKind(this.host.stageWaveIndex))) break;
            this.host.stagePending--;
            burst++;
        }
        if (this.host.stageSpawnTimer > interval) this.host.stageSpawnTimer = interval;

        // 主线精英波已改为波次开场即出场（见 startStageWave），这里只留技能副本的清场追加逻辑。
        const waveNumber = this.host.stageWaveIndex + 1;
        const waveCleared = this.host.stagePending === 0 && this.host.monsters.length === 0;
        // 技能副本：第 2、4 波清场后各追加一名精英教官，击杀后再进入下一波。
        if (this.host.isSkillDungeon() && waveCleared
            && !this.host.stageEliteSpawned && waveNumber < def.waves.length && waveNumber % 2 === 0) {
            this.host.stageEliteSpawned = this.spawnMonster('normal', undefined, 'elite');
            if (this.host.stageEliteSpawned) {
                this.host.spawnFloat('精英教官出现', this.host.W / 2, this.host.H * 0.64,
                    '#A9E2BC', 1.4, 1300);
                // 精英试炼场：精英出现的波次刷新试炼钟
                if (this.host.dungeonDef()?.key === 'skill_2') {
                    this.host.dungeonSys.spawnDungeonMechanic('bell', this.host.stageWaveIndex);
                    this.host.spawnFloat('试炼钟出现 · 点击可使精英破势',
                        this.host.W / 2, this.host.H * 0.56, '#FFD36B', 1.2, 1500);
                }
            }
        }

        const last = this.host.stageWaveIndex === def.waves.length - 1;
        // 技能副本必须先清完本波小怪与追加精英，再召唤守关 BOSS。
        const bossReady = !this.host.isSkillDungeon()
            || (this.host.stagePending === 0 && this.host.monsters.length === 0);
        if (last && bossReady && !this.host.stageBossSpawned) {
            this.host.stageBossSpawned = true;
            if (def.bossKey) {
                const codex = GD.BOSS_CODEX.find(x => x.key === def.bossKey);
                if (codex) this.spawnBoss(codex.tier, codex.key);
            } else {
                this.spawnBoss('elite');
            }
            if (this.host.isSkillDungeon()) {
                this.host.spawnFloat('守关宗师现身', this.host.W / 2, this.host.H * 0.64,
                    '#A9E2BC', 1.6, 1600);
            }
            // 首领登场即视为本波结束：未使用的本波机关消失，不能囤到首领战
            this.host.dungeonSys.clearWaveMechanics();
            // 残影演武场：首领登场时刷新第二个剑冢；兽王围场：首领登场刷新一次战鼓
            if (this.host.dungeonDef()?.key === 'skill_1') {
                this.host.dungeonSys.spawnDungeonMechanic('swordTomb', -1);
            } else if (this.host.dungeonDef()?.key === 'pet_3') {
                this.host.dungeonSys.spawnDungeonMechanic('drum', -1);
                this.host.spawnFloat('兽王战鼓出现 · 点击提升攻速',
                    this.host.W / 2, this.host.H * 0.58, '#FFD36B', 1.2, 1500);
            }
        }
    }

    checkStageEnd(): void {
        const def = this.host.stageConfig?.def;
        if (!def || this.host.ended) return;
        if (this.host.isBossDungeon()) {
            // 击杀由 BOSS 死亡回调立即通关；这里只兜底处理异常移除。
            if (this.host.stageBossSpawned && this.host.bosses.length === 0) this.host.endStage(true, 'boss');
            // BOSS 副本没有超时失败：5 分钟后进入狂暴，而不是按 durationSec 结算。
            return;
        }
        const last = this.host.stageWaveIndex === def.waves.length - 1;
        const waveClear = this.host.stagePending === 0 && this.host.monsters.length === 0 && this.host.bosses.length === 0
            && (!last || this.host.stageBossSpawned);
        if (waveClear) {
            this.host.claimWaveChest(this.host.stageWaveIndex + 1);
            if (last) {
                this.host.endStage(true, 'clear');
                return;
            }
            // 本波结束后未使用的断闸/剑冢随之消失
            this.host.dungeonSys.clearWaveMechanics(this.host.stageWaveIndex);
            if (this.host.stageIntermission <= 0) {
                const waveNumber = this.host.stageWaveIndex + 1;
                this.host.stageIntermission = this.isMainStage() && waveNumber % GD.WAVE_CHEST_STEP === 0 ? 2000 : 1500;
            }
        }
        // 超时上限：60 波 × 10 秒是波次节奏，关底 BOSS 再单独给 3 分钟，
        // 否则按节拍推进到最后一波时只剩几秒，首领战必然判负。
        const bossWaveGrace = GD.STAGE_WAVE_TIME_DRIVEN ? GD.STAGE_BOSS_TIME_BONUS_SEC : 0;
        if (this.host.stageElapsed >= def.durationSec + bossWaveGrace) this.host.endStage(false, 'timeout');
    }

    // 距下一波还剩几秒（时间制）；取整到秒给 HUD 用
    stageWaveCountdown(): number {
        return Math.max(0, Math.ceil(this.stageWaveSec() - this.host.stageWaveTimer / 1000));
    }

    stageRemaining(): number {
        const def = this.host.stageConfig?.def;
        if (!def) return 0;
        const last = this.host.stageWaveIndex === def.waves.length - 1;
        return this.host.stagePending + this.host.monsters.length + this.host.bosses.length
            + (last && !this.host.stageBossSpawned ? 1 : 0);
    }

    stageTitle(): string {
        const cfg = this.host.stageConfig;
        if (!cfg) return '';
        if (cfg.dungeon) {
            const dungeon = cfg.def as GD.DungeonDef;
            return `${GD.dungeonKindName(dungeon.kind).replace('副本', '')} ${dungeon.tier} 阶`;
        }
        return `第 ${cfg.def.id} 关`;
    }

    monsterHpForKind(kind: string, applyStageCurve = false): number {
        const t = GD.MONSTER_TYPES[kind] || GD.MONSTER_TYPES.normal;
        // N(S) 与玩家伤害共用；主线额外叠加关卡压制和当前波次成长。
        const stageCurve = applyStageCurve ? this.stagePressureScale() * this.wavePressureScale() : 1;
        const baseHp = this.host.diffScale() * stageCurve;
        return kind === 'tank' ? Math.max(2, Math.ceil(baseHp * t.hp)) : Math.max(1, Math.floor(baseHp * t.hp));
    }

    // 档位血量倍率：随主线关卡压制逐步压缩。
    // 主线血量曲线已经承担了「越往后越耐打」，档位倍率若原样叠乘，
    // 第 100 关普通怪 4 刀时，超级 BOSS 会需要上千刀；压缩后保留精英/首领/超级的相对层级。
    tierHpMult(base: number): number {
        const damp = Math.pow(this.stagePressureScale(), -0.6);
        return 1 + (base - 1) * damp;
    }

    chooseMonsterKind(waveIndex = Math.floor(this.host.surviveTime / 20)): string {
        const roll = Math.random();
        const fastUnlocked = !this.isMainStage()
            || this.host.difficulty >= GD.MONSTER_TYPES.fast.minDiff;
        const tankUnlocked = !this.isMainStage()
            || this.host.difficulty >= GD.MONSTER_TYPES.tank.minDiff;
        switch (waveIndex % GD.WAVE_NAMES.length) {
            case 1: return fastUnlocked && roll < 0.65 ? 'fast' : 'normal';
            case 2: return tankUnlocked && roll < 0.45 ? 'tank' : 'normal';
            case 3:
                if (fastUnlocked && roll < 0.35) return 'fast';
                return tankUnlocked && roll < 0.6 ? 'tank' : 'normal';
            default: return 'normal';
        }
    }

    // 按本局累计击杀解锁档位，再按权重抽档、抽套；仅取 down 行切图
    pickMobSet(kind: string, forceTier?: string): { setId: string; tier: string } {
        if (forceTier && MOB_TIER_SETS[forceTier]) {
            const pool = MOB_TIER_SETS[forceTier];
            return { setId: pool[Math.floor(Math.random() * pool.length)], tier: forceTier };
        }
        const unlocked = ['normal'];
        if (this.host.runRawKills >= MOB_TIER_KILLS.elite) unlocked.push('elite');
        if (this.host.runRawKills >= MOB_TIER_KILLS.boss) unlocked.push('boss');
        if (this.host.runRawKills >= MOB_TIER_KILLS.super) unlocked.push('super');
        let roll = Math.random() * unlocked.reduce((s, t) => s + MOB_TIER_WEIGHT[t], 0);
        let tier = 'normal';
        for (const t of unlocked) {
            roll -= MOB_TIER_WEIGHT[t];
            if (roll <= 0) { tier = t; break; }
        }
        if (tier === 'normal') {
            const base = MOB_NORMAL_BY_KIND[kind] || 'embergrunt';
            // 部分普通怪从完整普通池抽取，让 3 套旧图集也参与出怪；不改任何数值
            if (Math.random() < MOB_NORMAL_EXTRA_RATE) {
                const pool = MOB_TIER_SETS.normal;
                return { setId: pool[Math.floor(Math.random() * pool.length)], tier };
            }
            return { setId: base, tier };
        }
        const pool = MOB_TIER_SETS[tier];
        return { setId: pool[Math.floor(Math.random() * pool.length)], tier };
    }

    // 只做旧套名到暗黑立绘的外观映射；档位、概率、血量和速度仍由 pickMobSet 决定。
    pickDarkMobIndex(kind: string, tier: string, behavior: MobBehavior | null, setId: string): number {
        if (tier === 'mini') {
            // 小BOSS 沿用精英立绘，色调上不做额外区分
            return 6;
        }
        if (tier === 'elite') {
            if (setId === 'graveknight') return 4;
            if (setId === 'rimebrute' || setId === 'molten') return 5;
            return 6;
        }
        if (tier === 'boss') return 7;
        if (tier === 'super') return setId === 'dragon' ? 8 : 9;
        if (behavior === 'charger') return 3;
        if (behavior === 'shooter') return 2;
        if (behavior === 'splitter') return 0;
        if (kind === 'fast') return 1;
        if (kind === 'tank') return 3;
        const variation: Record<string, number> = {
            bogfin: 1, gargoyle: 3, embergrunt: 0, gravewretch: 0, cinderling: 2, skel: 1,
        };
        return variation[setId] ?? 0;
    }

    // 按难度解锁行为，并限制每种行为在普通怪中的占比不超过 25%
    pickMobBehavior(): MobBehavior | null {
        const unlocked: MobBehavior[] = [];
        for (const def of GD.MOB_BEHAVIOR_DEFS) {
            if (this.host.difficulty >= def.minDiff) unlocked.push(def.key);
        }
        if (!unlocked.length) return null;
        let normalCount = 0;
        const counts: Record<MobBehavior, number> = { charger: 0, shooter: 0, splitter: 0 };
        for (const m of this.host.monsters) {
            if (m.tier !== 'normal' || m.splitChild) continue;
            normalCount++;
            if (m.behavior) counts[m.behavior]++;
        }
        const cap = Math.max(1, Math.floor(normalCount * MOB_BEHAVIOR_CAP));
        const avail = unlocked.filter(b => counts[b] < cap);
        if (!avail.length) return null;
        return avail[Math.floor(Math.random() * avail.length)];
    }

    // 生存模式：怪物只从视野上缘进入，不在屏幕外提前生成
    spawnMonster(kind = this.chooseMonsterKind(), atY?: number, forceTier?: string, atX?: number): boolean {
        if (this.host.monsters.length >= MOB_HARD_CAP) return false;
        if (!GD.MONSTER_TYPES[kind]) kind = 'normal';
        const type = GD.MONSTER_TYPES[kind];
        // 视口上缘（世界坐标 H）之外生成，再一路走进画面
        const y = atY !== undefined
            ? atY
            : this.host.H + 60 * K + Math.random() * 40 * K;

        // 按击杀档位选一套行走图；仅有行走帧，初始取朝下第 0 帧
        const art = this.pickMobSet(kind, forceTier);
        // 行为只分配给普通档普通怪；精英/大BOSS/超级BOSS 保持原样
        const behavior = (kind === 'normal' && art.tier === 'normal') ? this.pickMobBehavior() : null;
        const size = 96 * 0.78 * K * type.scale * (behavior ? MOB_BEHAVIOR_SCALE[behavior] : 1);
        // 出生点直接钳在通道内，从最外侧出生也碰不到边框
        const x = atX !== undefined
            ? this.host.clampToLane(atX, size)
            : this.host.clampToLane(Math.random() * this.host.W, size);
        const frames = this.host.mobFrames[art.setId] || [];
        // 血量按档位几何倍率放大；移速沿用怪种基础值，不随档位放大
        // 小BOSS 走固定 3 倍，不吃 tierHpMult 的后期压缩，保证每一关都能明显感觉它在挡路
        const tierMult = art.tier === 'mini' ? MOB_TIER_HP.mini : this.tierHpMult(MOB_TIER_HP[art.tier] || 1);
        const hp = Math.max(1, Math.ceil(this.monsterHpForKind(kind, true) * tierMult));
        const artSize = size * MOB_ART_SCALE * MOB_TIER_SCALE[art.tier];
        const darkIndex = this.pickDarkMobIndex(kind, art.tier, behavior, art.setId);
        const darkFrame = DARK_MOB_ART_ENABLED ? (this.host.darkFrames[darkIndex] || null) : null;
        const frame = darkFrame || frames[0] || this.host.gruntFrames[8] || null;
        const oldW = artSize;
        const oldH = artSize;
        const artHeight = darkFrame
            ? DARK_MOB_HEIGHT[art.tier] * K * type.scale * (behavior ? MOB_BEHAVIOR_SCALE[behavior] : 1)
            : artSize;
        const artWidth = darkFrame ? artHeight * darkFrame.rect.width / darkFrame.rect.height : oldW;
        const footDrop = darkFrame ? 0 : (0.5 - MOB_FOOT_ANCHOR) * artSize;
        const spriteY = darkFrame ? artHeight / 2 : artSize * MOB_FOOT_ANCHOR;
        // 优先复用死亡动画结束回收的节点，避免每次刷怪都新建 Node
        const pooled = this.host.mobNodePool.pop();
        let node: Node;
        let sp: Sprite;
        if (pooled) {
            node = pooled.node;
            sp = pooled.sprite;
            node.active = true;
            node.setScale(1, 1, 1);
            node.angle = 0;
            setOpacity(node, 255);
            sp.spriteFrame = frame;
            sp.color = hex('#FFFFFF', 255);
            sp.node.angle = 0;
            sp.node.setScale(1, 1, 1);
            sp.node.setPosition(0, spriteY, 0);
            const ut = sp.node.getComponent(UITransform);
            if (ut) ut.setContentSize(artWidth, artHeight);
        } else {
            node = mkNode(this.host.monsterLayer, 'M');
            sp = mkSprite(node, frame, 0, spriteY, artWidth, artHeight);
        }
        // 行为区分：只换色调，不改素材；冲撞兵略大、射手略小
        if (behavior) sp.color = hex(MOB_BEHAVIOR_TINT[behavior]);
        // 图集缺图/加载失败：几何占位，仍跟随刷怪体型与受击表现
        if (frame) this.host.clearPlaceholderBody(sp.node);
        else this.host.drawPlaceholderBody(sp.node, artSize, artSize, art.tier);
        const m: Monster = {
            node, sprite: sp, frames: darkFrame ? [darkFrame] : frames, x, y, kind, tier: art.tier, hp, maxHp: hp,
            speed: (0.75 + Math.random() * 0.65) * type.speed,
            bob: Math.random() * Math.PI * 2, frameIdx: -1, size, artSize, hitUntil: 0,
            artHeight, footDrop, staticArt: !!darkFrame, artIndex: darkIndex,
            walkPhase: Math.random(),
            slowUntil: 0, frostAt: 0, ultSlowUntil: 0, ultSlowRatio: 0,
            behavior, state: 'walk', stateUntil: 0, fireAt: 0, biteAt: 0, splitChild: false,
            spawning: true, spawnAt: this.host.clock, spawnGuard: this.spawnGuardFor(art.tier),
            stunUntil: 0, vulnUntil: 0,
        };
        this.host.monsters.push(m);
        // 出生位置同样夹在栅栏线上方、顶部出生缓冲之内
        const sy = Math.max(this.host.fenceStopY(footDrop), Math.min(this.host.ceilingY(), y));
        node.setPosition(x, sy, 0);
        // 入场淡入起点；进入可视区且满保护时长后恢复 255
        setOpacity(node, SPAWN_ALPHA_MIN);
        return true;
    }

    spawnBoss(tier: BossTier = 'elite', bossKey?: string): Boss | null {
        const d = Math.max(1, this.host.difficulty);
        const fixedCodex = bossKey ? GD.BOSS_CODEX.find(x => x.key === bossKey) : undefined;
        if (fixedCodex) tier = fixedCodex.tier;
        // 首领选型只读 minDiff：难度达到后才进入池子，tier 只决定外观与强度；关卡可指定图鉴 BOSS
        const superType = GD.ELITE_TYPES[GD.ELITE_TYPES.length - 1];
        const eligible = GD.ELITE_TYPES.filter(t => t.minDiff <= d);
        let type = fixedCodex
            ? (GD.ELITE_TYPES.find(t => t.key === fixedCodex.eliteKey) || superType)
            : tier === 'super'
                ? superType
                : (eligible.length ? eligible[Math.floor(Math.random() * eligible.length)] : GD.ELITE_TYPES[0]);
        let scale = 1;
        let hpMult = 8;
        let prefix = '精英';
        let labelColor = '#FFC857';
        let barW = 40 * K;
        let barH = 5 * K;
        let fontSize = 12;
        if (tier === 'big') {
            scale = 1.22; hpMult = 32; prefix = '大BOSS'; labelColor = '#FF8A3D';
            barW = 56 * K; barH = 7 * K; fontSize = 13;
        } else if (tier === 'super') {
            type = superType;
            scale = 1.5; hpMult = 120; prefix = '超级BOSS'; labelColor = '#FF3B2F';
            barW = 76 * K; barH = 9 * K; fontSize = 15;
        }

        // 三种首领都在屏幕上方视野之外生成，再走进画面
        const y = this.host.H + (120 + (tier === 'super' ? 80 : tier === 'big' ? 40 : 0)) * K;

        // 血量：以小怪血量为基数做几何倍增；第 100 关关底 Boss 额外 3 倍血量。
        // 与小怪同口径补齐关卡压制与波次压力，避免关底 BOSS 反而比同期小怪软。
        const finalBossHpMult = this.isMainStage() && d === 100 ? 3 : 1;
        const hp = Math.ceil(this.monsterHpForKind('normal') * this.tierHpMult(hpMult)
            * this.stagePressureScale() * this.wavePressureScale() * finalBossHpMult);
        const node = mkNode(this.host.bossLayer, 'Boss');
        // 原版精英 260 宽 × 260*320/338 高（390px 画布）
        const dw = 260 * K * scale;
        const dh = dw * 320 / 338;
        const codexForKey = fixedCodex || GD.BOSS_CODEX.find(x => x.tier === tier && x.eliteKey === type.key);
        let darkIndex = codexForKey ? GD.BOSS_DARK_ART[codexForKey.key] : undefined;
        if (tier === 'super' && !fixedCodex && d >= 200) darkIndex = 9;
        const darkFrame = DARK_MOB_ART_ENABLED && darkIndex !== undefined
            ? (this.host.darkFrames[darkIndex] || null)
            : null;
        // 保持原 BOSS 的体量级别，再按每张立绘的实际宽高比展开；不改逻辑碰撞 size。
        const artHeight = darkFrame ? dh * 1.06 : dh;
        const artWidth = darkFrame ? artHeight * darkFrame.rect.width / darkFrame.rect.height : dw;
        const footDrop = darkFrame ? 0 : dw * 0.238;
        const spriteY = darkFrame ? artHeight / 2 : dw * 0.2;
        const x = this.host.clampToLane(Math.random() * this.host.W, dw);
        const shadow = mkNode(node, 'Shadow', 0, darkFrame ? -4 * K : -58 * K * scale, 96 * scale, 20 * scale);
        const sg = shadow.addComponent(Graphics);
        sg.fillColor = hex('#000000', 115);
        sg.ellipse(0, 0, 52 * K * scale, 11 * K * scale);
        sg.fill();

        // 超级 BOSS 独立表现：身后红金双环光晕
        if (tier === 'super') {
            const aura = mkNode(node, 'Aura', 0, artHeight * 0.46, dw * 1.8, dw * 1.8);
            const ag = aura.addComponent(Graphics);
            ag.strokeColor = hex('#FF3B2F', 95);
            ag.lineWidth = 7 * K;
            ag.circle(0, 0, dw * 0.52);
            ag.stroke();
            ag.strokeColor = hex('#FFC857', 70);
            ag.lineWidth = 2.5 * K;
            ag.circle(0, 0, dw * 0.62);
            ag.stroke();
        }

        // 暗黑立绘开关关闭时保留原首领/小怪图集；当前原版精英帧缺失则走 BOSS_TEMP_ART。
        let frames = darkFrame ? [darkFrame] : (this.host.eliteFrames[type.key] || []);
        let tempArt = false;
        const codex = codexForKey;
        if (!darkFrame && !frames.length && codex) {
            const mob = GD.BOSS_TEMP_ART[codex.key];
            let all = mob ? (this.host.mobFrames[mob] || []) : [];
            if (mob && !all.length) all = sliceAtlas(this.host.sf(`atlas/mob_${mob}`), 3, 4);
            const fallback = all.slice(0, 3);
            if (fallback.length) {
                // 补足 5 帧待机循环，贴合原首领动画节奏；前三帧同时用于死亡动画
                frames = [
                    fallback[0], fallback[1] || fallback[0], fallback[2] || fallback[1] || fallback[0],
                    fallback[0], fallback[1] || fallback[0],
                ];
                tempArt = true;
            }
        }
        const sp = mkSprite(node, frames[0] || null, 0, spriteY, artWidth, artHeight);
        // 临时头像按档位轻微染色：精英保持原色，大 BOSS 轻橙，超级 BOSS 轻红
        if (tempArt) sp.color = hex(BOSS_TEMP_TINT[tier] || '#FFFFFF');
        // 连临时头像都没有时才用几何身体兜底
        if (!frames.length) this.host.drawPlaceholderBody(sp.node, dw, dh, tier);

        // 血条：尺寸随级别放大，位置贴近头顶上方；不越过战斗区顶部
        const barY = this.host.dungeonSys.bossBarOffset(dw, artHeight, !!darkFrame);
        const bar = mkNode(this.host.barLayer, 'BBar', x, Math.min(y + barY, this.host.bossBarCapY()), barW + 16 * K, barH + 16 * K);
        mkRect(bar, '#060608', 0, 0, barW + 16 * K, barH + 16 * K, 199);
        mkRect(bar, '#333333', 0, 0, barW, barH, 255);
        const barFill = mkNode(bar, 'Fill', 0, 0, barW, barH).addComponent(Graphics);
        const border = mkNode(bar, 'Border').addComponent(Graphics);
        border.strokeColor = hex(labelColor);
        border.lineWidth = (tier === 'super' ? 2 : 1) * K;
        border.rect(-barW / 2, -barH / 2, barW, barH);
        border.stroke();
        const bossName = codex ? codex.name : type.name;
        const barLabel = mkLabel(bar, `${prefix} · ${bossName}`, Math.round(fontSize * K),
            labelColor, 0, 12 * K, 320, 28 * K, { bold: true });

        const b: Boss = {
            node, sprite: sp, frames, frameIdx: -1, x, y, hp, maxHp: hp,
            speed: tier === 'super' ? 0.34 : 0.45,
            color: type.color, elite: type.key, bob: Math.random() * Math.PI * 2,
            tier, name: bossName, size: dw, tempArt,
            artHeight, footDrop, staticArt: !!darkFrame, artIndex: darkIndex ?? -1,
            walkPhase: Math.random(),
            milestone: tier === 'super' ? Math.max(100, Math.ceil(d / 100) * 100) : 0,
            minDiff: codex ? codex.minDiff : type.minDiff,
            bar, barFill, barLabel, barW, barH,
            slowUntil: 0, frostAt: 0, ultSlowUntil: 0, ultSlowRatio: 0, biteAt: 0,
            spawning: true, spawnAt: this.host.clock, spawnGuard: SPAWN_GUARD_ELITE_MS,
            phases: new Set<string>(), vulnUntil: 0,
        };
        this.host.bosses.push(b);
        // 非 BOSS 类副本（宠物/技能）只有一只守关首领，记下来供阶段机制读取
        if (this.host.dungeonDef() && !this.host.isBossDungeon()) this.host.dungeonBoss = b;
        this.host.dungeonSys.redrawBossBar(b);
        node.setPosition(x, Math.min(this.host.ceilingY(), y), 0);
        // 首领入场淡入；非普通档统一 800ms 保护
        setOpacity(node, SPAWN_ALPHA_MIN);
        // BOSS 出现提示只展示名称，不展示后台难度编号。
        this.host.spawnFloat(`${prefix} ${bossName} 出现`, x, Math.min(this.host.ceilingY(), y) - dw * 0.5,
            labelColor, 1.4, 1500);
        this.host.shake = Math.max(this.host.shake, tier === 'super' ? 2.2 : tier === 'big' ? 1.6 : 1.1);
        return b;
    }

    // BOSS 副本：只有一只超级 BOSS，开场停在上方；5 分钟后才开始追踪。

    // ===== 战斗 =====
    // 可攻击标准线：怪物原点（脚底）移动到线以下、且横向进入屏内后，才可被锁定/命中。
    // 线上方仍可入场和移动，但保持不可选中、免伤与入场保护。
    spawnGuardFor(tier: string): number {
        return tier === 'normal' ? SPAWN_GUARD_MOB_MS : SPAWN_GUARD_ELITE_MS;
    }

    // 入场保护：淡入并保持免疫；满时长且进入可视区后立刻解除，返回 true 表示仍在入场
    updateSpawnEntry(m: Monster): boolean {
        if (!m.spawning) return false;
        const elapsed = this.host.clock - m.spawnAt;
        const p = Math.min(1, elapsed / Math.max(1, m.spawnGuard));
        setOpacity(m.node, Math.round(SPAWN_ALPHA_MIN + (255 - SPAWN_ALPHA_MIN) * p));
        if (elapsed < m.spawnGuard || m.y > this.host.ceilingY()) return true;
        m.spawning = false;
        setOpacity(m.node, 255);
        return false;
    }

    updateBossEntry(b: Boss): boolean {
        if (!b.spawning) return false;
        const elapsed = this.host.clock - b.spawnAt;
        const p = Math.min(1, elapsed / Math.max(1, b.spawnGuard));
        setOpacity(b.node, Math.round(SPAWN_ALPHA_MIN + (255 - SPAWN_ALPHA_MIN) * p));
        if (elapsed < b.spawnGuard || b.y > this.host.ceilingY()) return true;
        b.spawning = false;
        setOpacity(b.node, 255);
        return false;
    }

    // 场上是否有已进入可视区域的目标（没有就不放技能）
}
