import { Graphics, Label, Node, SpriteFrame, UIOpacity } from 'cc';
import { BLADE_HIT_DAMAGE, DUNGEON_BOSS_ENRAGE_SEC, DUNGEON_GATE_STUN_MS, HUNT_BALLISTA_MAX_CHARGE, HUNT_STOMP_DAMAGE_RATIO, HUNT_STOMP_INTERRUPT_STAGGER_MS, HUNT_STOMP_WINDUP_MS, K } from './battleTypes';
import { audioMgr } from '../AudioMgr';
import * as GD from '../GameData';
import { save } from '../SaveData';
import {
    CHAIN, hex, mkCard, mkLabel, mkNode, mkRect, mkSigil, mkSprite, setOpacity, tap, uiHex, UI,
} from '../UIKit';
import type { Boss, BossTier, DungeonMechanic, DungeonMechanicKind, Monster } from './battleTypes';

/**
 * 副本机制层：BOSS 副本的开场、狂暴阶段、机关（门/剑冢/鼓/钟/碑/水晶/弩车）、
 * 兽巢、刻印、召唤与 BOSS 血条绘制。
 *
 * 状态仍由 Battle 持有，这里只放行为，通过 host 读写，
 * 好处是拆分不会改动任何外部字段引用，回退面最小。
 */
export interface BattleDungeonHost {
    // 画布与几何
    W: number; H: number;
    mechanicLayer: Node | null;
    fxBack: Node;
    ceilingY(): number;
    fenceStopY(drop: number): number;
    bossBarCapY(): number;
    // 时间与运行态
    clock: number;
    shake: number;
    ended: boolean;
    paused: boolean;
    stageElapsed: number;
    stageWaveIndex: number;
    stagePending: number;
    stageIntermission: number;
    stageSpawnTimer: number;
    stageBossSpawned: boolean;
    // 玩家
    player: { x: number; y: number };
    playerMaxHP(): number;
    hurtPlayer(...args: any[]): any;
    accountAttackMult(): number;
    refreshHud(...args: any[]): any;
    spawnFloat(...args: any[]): any;
    spawnShock(...args: any[]): any;
    checkDeath(): void;
    // 敌我列表
    monsters: Monster[];
    bosses: Boss[];
    dungeonBoss: Boss | null;
    dungeonExecution: BossExecutionLike | null;
    dungeonClawFx: BossClawFxLike[];
    spawnMonster(...args: any[]): any;
    spawnBoss(...args: any[]): any;
    spawnBossClaw(...args: any[]): any;
    damageMonsterAt(...args: any[]): any;
    damageBossAt(...args: any[]): any;
    registerKill(...args: any[]): any;
    rewardRunKills(...args: any[]): any;
    isMonsterVisible(...args: any[]): any;
    dungeonDef(): GD.DungeonDef | null;
    // 副本机关状态
    dungeonMechanics: DungeonMechanic[];
    dungeonDangerNode: Node | null;
    dungeonDangerG: Graphics | null;
    guardAuraNode: Node | null;
    guardAuraOp: UIOpacity | null;
    nestPhases: Record<string, { alive: number; settled: boolean }>;
    nestHasteUntil: number;
    nestHastePct: number;
    nestFury: boolean;
    sigilPhases: Record<string, { alive: number; settled: boolean }>;
    sigilHasteUntil: number;
    sigilHastePct: number;
    stelePhaseStart: Record<string, number>;
    ritualCastUntil: number;
    ritualCastDuration: number;
    ritualCastStage: 'p50' | 'p25' | '';
    ritualBellSpawned: boolean;
    huntStompUntil: number;
    huntEnraged: boolean;
    bossStaggerUntil: number;
    drumBuffUntil: number;
    wuBuffUntil: number;
    dungeonEnraged: boolean;
    dungeonNextWalkFxAt: number;
    dungeonExecutionNextHitAt: number;
    weaponSkillTimer: Record<'ult' | 'rage', number>;
    biteIntervalMs(): number;
}

/** 处决态只用到血量与位置，避免界面层依赖完整 Boss 结构 */
export interface BossExecutionLike { hp: number; maxHp: number; }
/** 爪击特效节点只用于销毁与位移 */
export interface BossClawFxLike { node: Node; }
export class BattleDungeon {
    private host: BattleDungeonHost;

    constructor(host: BattleDungeonHost) {
        this.host = host;
    }

    startBossDungeon(): void {
        const def = this.host.dungeonDef();
        if (!def) return;
        this.host.stageWaveIndex = 0;
        this.host.stagePending = 0;
        this.host.stageSpawnTimer = 0;
        this.host.stageBossSpawned = true;
        this.host.stageIntermission = 0;
        const b = this.host.spawnBoss('super', def.bossKey || 'super_lastember');
        if (!b) return;
        const hpMult = [18, 28, 42][Math.max(0, Math.min(2, def.tier - 1))];
        b.maxHp = Math.ceil(b.maxHp * hpMult);
        b.hp = b.maxHp;
        b.speed = 1.25;
        b.x = this.host.W / 2;
        const stopY = this.host.fenceStopY(b.footDrop);
        const preferredY = Math.max(stopY + 160 * K, this.host.H * 0.60);
        b.y = Math.max(stopY + 20, Math.min(this.host.ceilingY() - 150, preferredY));
        b.node.setPosition(b.x, b.y, 0);
        b.bar.setPosition(b.x, Math.min(b.y + this.bossBarOffset(b.size, b.artHeight, b.staticArt),
            this.host.bossBarCapY()), 0);
        // BOSS 副本使用屏幕顶部专属血条，隐藏头顶小血条避免重复
        b.bar.active = false;
        this.host.dungeonBoss = b;
        this.redrawBossBar(b);
        this.host.spawnFloat('5 分钟内击破 BOSS，否则它将狂暴逼近', this.host.W / 2, this.host.H * 0.66,
            '#F0C674', 1.8, 2200);
        // 首领猎场教学样板：开场装填 1 发弩炮
        if (def.key === 'boss_1') {
            this.spawnDungeonMechanic('ballista', -1, 1);
            this.host.spawnFloat('点击猎场弩炮 · 每发造成 4% 最大生命伤害',
                this.host.W / 2, this.host.H * 0.57, '#FFD36B', 1.15, 2200);
        }
    }

    updateDungeonBossState(): void {
        this.updateDungeonBossPhases();
        if (!this.host.dungeonEnraged && this.host.stageElapsed >= DUNGEON_BOSS_ENRAGE_SEC) {
            this.host.dungeonEnraged = true;
            // 真正狂暴后停止一切蓄力机关，避免与逼近处决叠加
            this.host.huntStompUntil = 0;
            this.host.ritualCastUntil = 0;
            this.clearDungeonDanger();
            // 狂暴瞬间立即结算/清空未完成的卵囊与符印事件
            this.settleAllNestOnEnrage();
            this.settleAllSigilOnEnrage();
            const b = this.host.dungeonBoss;
            if (b && b.hp > 0) {
                b.slowUntil = 0;
                b.ultSlowUntil = 0;
                this.host.spawnFloat('狂暴！BOSS 正在向你走来', this.host.W / 2, this.host.H * 0.64,
                    '#FF6B52', 2.2, 2400);
                this.host.spawnShock(b.x, b.y, 420, '#FF4433', 900);
                this.host.spawnShock(b.x, b.y, 250, '#FFD08A', 620);
                this.host.spawnBossClaw(b.x, b.y + 40, -Math.PI / 2, 1.25, true);
                audioMgr.play('ult', 0.72, 500);
                audioMgr.play('kill', 0.5, 500);
                this.host.dungeonNextWalkFxAt = this.host.clock + 1800;
                this.host.shake = Math.max(this.host.shake, 2.4);
            }
        }
    }

    // ===== 九个副本：首领阶段（70/40、50/25、60/30、80/50/25 等）=====
    updateDungeonBossPhases(): void {
        const def = this.host.dungeonDef();
        if (!def) return;
        const key = def.key;
        if (!/^(pet|skill|boss)_[123]$/.test(key)) return;
        const b = this.host.dungeonBoss;
        // 兽王围场：重甲亲卫存活时维持金色减伤光环
        if (key === 'pet_3') this.updateGuardAura(b && b.hp > 0 ? b : null);
        if (!b || b.hp <= 0) return;
        const ratio = b.hp / Math.max(1, b.maxHp);
        const hitPhase = (name: string, threshold: number): boolean => {
            if (b.phases.has(name) || ratio > threshold) return false;
            b.phases.add(name);
            return true;
        };
        if (key === 'pet_1') {
            // 70%：放开猎犬；40%：督军狂暴（攻速提升由 dungeonBossBiteInterval 读取）
            if (hitPhase('p70', 0.70)) {
                this.host.spawnFloat('督军放开了猎犬！', b.x, b.y + 120, '#FFB36B', 1.7, 1700);
                this.host.spawnShock(b.x, b.y, 280, '#FF9A4D', 620);
                this.summonDungeonMinion('fast', 'hound', 3, b);
            }
            if (hitPhase('p40', 0.40)) {
                this.host.spawnFloat('典狱长狂暴 · 攻速提升！', b.x, b.y + 120, '#FF6B52', 1.7, 1700);
                this.host.spawnShock(b.x, b.y, 340, '#FF4B3E', 720);
                this.host.shake = Math.max(this.host.shake, 1.8);
                audioMgr.play('ult', 0.55, 300);
            }
        } else if (key === 'pet_2') {
            // 70%：放狗并获得猎犬协同攻速；40%：孤注一掷，猎犬与首领一起提速
            if (hitPhase('p70', 0.70)) {
                this.host.spawnFloat('霜牙驯兽师放出了霜牙猎犬！', b.x, b.y + 120, '#A9DFFF', 1.7, 1700);
                this.host.spawnShock(b.x, b.y, 280, '#8FD4FF', 620);
                this.summonDungeonMinion('fast', 'hound', 3, b);
            }
            if (hitPhase('p40', 0.40)) {
                for (const m of this.host.monsters) if (m.tag === 'hound' && m.hp > 0) m.speed *= 1.2;
                this.host.spawnFloat('孤注一掷 · 猎犬与首领提速！', b.x, b.y + 120, '#FF8A6B', 1.7, 1700);
                this.host.spawnShock(b.x, b.y, 340, '#FF6B52', 720);
                this.host.shake = Math.max(this.host.shake, 1.8);
                audioMgr.play('ult', 0.55, 300);
            }
        } else if (key === 'pet_3') {
            // 70%：亲卫列阵；40%：冲锋号令，首领攻速与全体移速提升
            if (hitPhase('p70', 0.70)) {
                this.host.spawnFloat('兽王亲卫列阵 · 击破亲卫解除首领减伤！', b.x, b.y + 120, '#FFD36B', 1.7, 1900);
                this.host.spawnShock(b.x, b.y, 300, '#FFB347', 660);
                this.summonDungeonMinion('tank', 'guard', 2, b);
                this.summonDungeonMinion('fast', 'hunter', 3, b);
            }
            if (hitPhase('p40', 0.40)) {
                for (const m of this.host.monsters) if (m.hp > 0) m.speed *= 1.15;
                this.host.spawnFloat('兽王冲锋号令 · 首领攻速与全体移速提升！', b.x, b.y + 120, '#FF6B52', 1.7, 1900);
                this.host.spawnShock(b.x, b.y, 360, '#FF4B3E', 760);
                this.host.shake = Math.max(this.host.shake, 2);
                audioMgr.play('ult', 0.55, 320);
            }
        } else if (key === 'skill_1') {
            // 70%：召唤第一个残影；40%：第二个残影 + 教官攻速提升
            if (hitPhase('p70', 0.70)) {
                this.host.spawnFloat('幽影教官召唤演武残影！', b.x, b.y + 120, '#A9E2BC', 1.7, 1700);
                this.host.spawnShock(b.x, b.y, 280, '#8FC7A8', 620);
                this.summonDungeonMinion('normal', 'shadow', 1, b, 0.5);
            }
            if (hitPhase('p40', 0.40)) {
                this.host.spawnFloat('残影再度现身 · 教官攻速提升！', b.x, b.y + 120, '#FFB36B', 1.7, 1700);
                this.host.spawnShock(b.x, b.y, 340, '#FF9A4D', 720);
                this.summonDungeonMinion('normal', 'shadow', 1, b, 0.5);
                this.host.shake = Math.max(this.host.shake, 1.6);
            }
        } else if (key === 'skill_2') {
            // 70%：召唤试炼弟子；50% / 25%：聚气重击（可敲钟打断）
            if (hitPhase('p70', 0.70)) {
                this.host.spawnFloat('蚀空宗师召唤试炼弟子！', b.x, b.y + 120, '#FFD36B', 1.7, 1700);
                this.host.spawnShock(b.x, b.y, 280, '#FFC857', 620);
                this.summonDungeonMinion('fast', 'disciple', 2, b);
            }
            if (hitPhase('p50', 0.50)) this.startRitualCast(b, 'p50');
            if (hitPhase('p25', 0.25)) this.startRitualCast(b, 'p25');
        } else if (key === 'skill_3') {
            // 70% / 40%：双印封武；20%：禁武领域，继续提速但不再刷新石碑
            if (hitPhase('p70', 0.70)) {
                this.spawnStelePhase('p70');
                this.host.spawnFloat('禁武碑现 · 击碎石碑解除首领减伤！', b.x, b.y + 130, '#D9C8FF', 1.8, 1900);
            }
            if (hitPhase('p40', 0.40)) {
                this.spawnStelePhase('p40');
                this.host.spawnFloat('双印再封 · 首领攻速提升！', b.x, b.y + 130, '#FF9A8A', 1.7, 1800);
                this.host.spawnShock(b.x, b.y, 340, '#B99CFF', 720);
                this.host.shake = Math.max(this.host.shake, 1.8);
            }
            if (hitPhase('p20', 0.20)) {
                this.host.spawnFloat('赤旗宗师 · 禁武领域！', b.x, b.y + 130, '#FF8A6B', 1.7, 1700);
                this.host.spawnShock(b.x, b.y, 340, '#B99CFF', 720);
                audioMgr.play('ult', 0.55, 320);
            }
        } else if (key === 'boss_1') {
            // 60%：补充弩炮并开始蓄力践踏；30%：补充弩炮并负伤狂暴
            if (hitPhase('p60', 0.60)) {
                this.addBallistaCharge(1);
                if (!this.host.dungeonEnraged) this.startHuntStomp(b);
            }
            if (hitPhase('p30', 0.30)) {
                this.host.huntEnraged = true;
                this.addBallistaCharge(1);
                this.host.spawnFloat('巨孽负伤狂暴！', b.x, b.y + 130, '#FF8064', 1.7, 1700);
                this.host.spawnShock(b.x, b.y, 320, '#FF5B49', 720);
                this.host.shake = Math.max(this.host.shake, 2);
                audioMgr.play('ult', 0.55, 320);
            }
        } else if (key === 'boss_2') {
            // 70% / 40%：生成卵囊；20%：狂暴增伤且不再生成卵囊
            if (hitPhase('p70', 0.70)) this.spawnNestEggs('p70');
            if (hitPhase('p40', 0.40)) this.spawnNestEggs('p40');
            if (hitPhase('p20', 0.20)) {
                this.host.nestFury = true;
                this.host.spawnFloat('巨孽狂暴 · 伤害提高！', b.x, b.y + 130, '#FF8064', 1.7, 1700);
                this.host.spawnShock(b.x, b.y, 320, '#FF5B49', 720);
                audioMgr.play('ult', 0.55, 320);
            }
        } else if (key === 'boss_3') {
            // 80% / 50% / 25%：每轮两枚终焉符印
            if (hitPhase('p80', 0.80)) this.spawnSigilRound('p80');
            if (hitPhase('p50', 0.50)) this.spawnSigilRound('p50');
            if (hitPhase('p25', 0.25)) this.spawnSigilRound('p25');
        }
    }

    // ===== 教学样板副本：可点击场景机关 =====
    clearDungeonMechanics(): void {
        for (const m of this.host.dungeonMechanics) {
            m.dead = true;
            if (m.node && m.node.isValid) m.node.destroy();
        }
        this.host.dungeonMechanics = [];
        if (this.host.guardAuraNode && this.host.guardAuraNode.isValid) this.host.guardAuraNode.destroy();
        this.host.guardAuraNode = null;
        this.host.guardAuraOp = null;
        this.host.ritualCastUntil = 0;
        this.host.ritualCastStage = '';
        this.host.huntStompUntil = 0;
        this.clearDungeonDanger();
    }

    // 清理指定波次的机关；不传参数时清理所有波次专属机关（保留首领战与开场机关）
    clearWaveMechanics(wave?: number): void {
        for (let i = this.host.dungeonMechanics.length - 1; i >= 0; i--) {
            const m = this.host.dungeonMechanics[i];
            if (m.wave < 0) continue;
            if (wave !== undefined && m.wave !== wave) continue;
            this.removeMechanic(m);
        }
    }

    removeMechanic(m: DungeonMechanic): void {
        m.dead = true;
        const i = this.host.dungeonMechanics.indexOf(m);
        if (i >= 0) this.host.dungeonMechanics.splice(i, 1);
        if (m.node && m.node.isValid) m.node.destroy();
    }

    spawnDungeonMechanic(
        kind: DungeonMechanicKind, wave: number, charge = 1,
        opts: { x?: number; y?: number; unique?: boolean; phaseId?: string; expiresAt?: number } = {},
    ): DungeonMechanic | null {
        if (!this.host.mechanicLayer) return null;
        // 默认同类型机关同时只存在一个；卵囊/符印/禁武碑等多实例机关传 unique=false
        if (opts.unique !== false) {
            for (const old of this.host.dungeonMechanics.filter(m => m.kind === kind)) this.removeMechanic(old);
        }
        // 左右交错摆放，避开中间主战区；多实例机关使用显式坐标
        const rightSide = kind === 'gate' || kind === 'crystal' || kind === 'bell' || kind === 'stele';
        const x = opts.x !== undefined ? opts.x : (kind === 'egg' || kind === 'sigil' ? this.host.W / 2 : (rightSide ? this.host.W - 82 : 82));
        const y = opts.y !== undefined ? opts.y : Math.round(this.host.H * 0.46);
        const root = mkNode(this.host.mechanicLayer, `Mechanic_${kind}`, x, y, 132, 152);
        const halo = mkNode(root, 'Halo', 0, 8, 116, 116);
        const hg = halo.addComponent(Graphics);
        const haloColor = kind === 'gate' || kind === 'drum' ? '#FFB347'
            : kind === 'swordTomb' ? '#9BE2B8'
                : kind === 'crystal' ? '#9FDFFF'
                    : kind === 'stele' ? '#B99CFF'
                        : kind === 'egg' ? '#9BE28F'
                            : kind === 'sigil' ? '#FF7A6B' : '#FFD36B';
        hg.fillColor = hex(haloColor, 26);
        hg.circle(0, 0, 48);
        hg.fill();
        hg.lineWidth = 2;
        hg.strokeColor = hex(haloColor, 120);
        hg.circle(0, 0, 43);
        hg.stroke();
        const haloOp = setOpacity(halo, 110);
        const art = mkNode(root, 'Art', 0, 8, 96, 96);
        const g = art.addComponent(Graphics);
        this.drawMechanicArt(g, kind);
        const labelText = kind === 'gate' ? '点击断闸'
            : kind === 'swordTomb' ? '点击剑冢'
                : kind === 'ballista' ? '猎场弩炮'
                    : kind === 'crystal' ? '点击寒晶'
                        : kind === 'drum' ? '点击战鼓'
                            : kind === 'bell' ? '点击试炼钟'
                                : kind === 'stele' ? '击碎禁武碑'
                                    : kind === 'egg' ? '点击卵囊' : '点击符印';
        const label = mkLabel(root, labelText, 15, '#FFE7AE', 0, -66, 132, 22,
            { bold: true, wrap: false, outline: true });
        const m: DungeonMechanic = {
            kind, node: root, art, haloOp, label, x, y, phase: 0, wave, charge,
            phaseId: opts.phaseId, expiresAt: opts.expiresAt, dead: false,
        };
        this.host.dungeonMechanics.push(m);
        this.updateMechanicLabel(m);
        // 机关根节点不参与点击缩放，避免覆盖呼吸缩放动画
        tap(root, () => {
            if (this.host.ended || this.host.paused || m.dead) return;
            if (kind === 'gate') this.triggerGate(m);
            else if (kind === 'swordTomb') this.triggerSwordTomb(m);
            else if (kind === 'ballista') this.triggerBallista(m);
            else if (kind === 'crystal') this.triggerCrystal(m);
            else if (kind === 'drum') this.triggerDrum(m);
            else if (kind === 'bell') this.triggerBell(m);
            else if (kind === 'stele') this.triggerStele(m);
            else if (kind === 'egg') this.triggerEgg(m);
            else this.triggerSigil(m);
        }, false);
        return m;
    }

    // 机关图标全部用 Graphics 绘制，不依赖新美术素材
    drawMechanicArt(g: Graphics, kind: DungeonMechanicKind): void {
        g.clear();
        g.lineCap = Graphics.LineCap.ROUND;
        if (kind === 'gate') {
            // 断闸：两侧铁柱 + 三道横闸 + 中央锁环
            g.fillColor = hex('#3A2C1C', 255);
            g.rect(-34, -28, 8, 56); g.fill();
            g.rect(26, -28, 8, 56); g.fill();
            g.fillColor = hex('#7D5A28', 255);
            for (const gy of [-16, 0, 16]) g.rect(-30, gy - 3, 60, 6); g.fill();
            g.strokeColor = hex('#FFD36B', 230);
            g.lineWidth = 3;
            for (const gy of [-16, 0, 16]) { g.moveTo(-30, gy); g.lineTo(30, gy); g.stroke(); }
            g.strokeColor = hex('#FFE9A8', 240);
            g.lineWidth = 3.5;
            g.circle(0, 0, 11);
            g.stroke();
            g.fillColor = hex('#FFD36B', 235);
            g.circle(0, 0, 4);
            g.fill();
        } else if (kind === 'swordTomb') {
            // 剑冢：石碑 + 斜插的长剑
            g.fillColor = hex('#2C3A33', 255);
            g.roundRect(-25, -32, 50, 46, 6); g.fill();
            g.strokeColor = hex('#8FC7A8', 210);
            g.lineWidth = 2.5;
            g.roundRect(-25, -32, 50, 46, 6); g.stroke();
            g.strokeColor = hex('#D8F5E4', 255);
            g.lineWidth = 6;
            g.moveTo(0, -18); g.lineTo(0, 26); g.stroke();
            g.lineWidth = 4;
            g.moveTo(-13, 4); g.lineTo(13, 4); g.stroke();
            g.fillColor = hex('#A9E2BC', 255);
            g.moveTo(0, 34); g.lineTo(-6, 22); g.lineTo(6, 22); g.close(); g.fill();
        } else if (kind === 'ballista') {
            // 猎场弩炮：底座 + 弓臂 + 弩箭
            g.fillColor = hex('#39291A', 255);
            g.roundRect(-24, -32, 48, 14, 4); g.fill();
            g.strokeColor = hex('#C9A25E', 255);
            g.lineWidth = 5;
            g.moveTo(-24, 6); g.quadraticCurveTo(0, -16, 24, 6); g.stroke();
            g.strokeColor = hex('#F5E7C4', 255);
            g.lineWidth = 4;
            g.moveTo(0, -24); g.lineTo(0, 28); g.stroke();
            g.fillColor = hex('#FFD36B', 255);
            g.moveTo(0, 36); g.lineTo(-7, 22); g.lineTo(7, 22); g.close(); g.fill();
            g.strokeColor = hex('#8A6A3A', 220);
            g.lineWidth = 2;
            g.moveTo(-18, -16); g.lineTo(18, -16); g.stroke();
        } else if (kind === 'crystal') {
            // 寒晶：冰蓝棱柱与碎晶
            g.fillColor = hex('#3A6B85', 255);
            g.moveTo(-30, 2); g.lineTo(-20, 30); g.lineTo(-10, 4); g.close(); g.fill();
            g.fillColor = hex('#9FDFFF', 240);
            g.moveTo(0, 36); g.lineTo(18, 6); g.lineTo(0, -34); g.lineTo(-18, 6); g.close(); g.fill();
            g.strokeColor = hex('#EAF9FF', 240);
            g.lineWidth = 2.5;
            g.moveTo(0, 36); g.lineTo(18, 6); g.lineTo(0, -34); g.lineTo(-18, 6); g.close(); g.stroke();
            g.fillColor = hex('#FFFFFF', 200);
            g.moveTo(0, 26); g.lineTo(8, 8); g.lineTo(0, -10); g.close(); g.fill();
            g.fillColor = hex('#6FB8E0', 230);
            g.moveTo(26, 4); g.lineTo(34, 26); g.lineTo(18, 20); g.close(); g.fill();
        } else if (kind === 'drum') {
            // 兽王战鼓：鼓面 + 金边 + 交叉鼓槌
            g.fillColor = hex('#3A2618', 255);
            g.circle(0, -2, 26); g.fill();
            g.strokeColor = hex('#FFB347', 235);
            g.lineWidth = 4;
            g.circle(0, -2, 26); g.stroke();
            g.strokeColor = hex('#FFE7AE', 200);
            g.lineWidth = 2;
            g.circle(0, -2, 16); g.stroke();
            g.strokeColor = hex('#D8B277', 255);
            g.lineWidth = 4;
            g.moveTo(-24, 30); g.lineTo(-4, 6); g.stroke();
            g.moveTo(24, 30); g.lineTo(4, 6); g.stroke();
        } else if (kind === 'bell') {
            // 试炼钟：青铜钟body + 钟环 + 钟舌
            g.fillColor = hex('#6B5224', 255);
            g.moveTo(-10, 24); g.quadraticCurveTo(-22, 4, -24, -10);
            g.lineTo(24, -10); g.quadraticCurveTo(22, 4, 10, 24); g.close(); g.fill();
            g.strokeColor = hex('#FFD36B', 235);
            g.lineWidth = 3;
            g.moveTo(-10, 24); g.quadraticCurveTo(-22, 4, -24, -10);
            g.lineTo(24, -10); g.quadraticCurveTo(22, 4, 10, 24); g.stroke();
            g.strokeColor = hex('#FFE7AE', 230);
            g.lineWidth = 3;
            g.circle(0, 32, 7); g.stroke();
            g.fillColor = hex('#FFD36B', 245);
            g.circle(0, -18, 6); g.fill();
        } else if (kind === 'stele') {
            // 禁武碑：暗色石碑 + 紫色禁文
            g.fillColor = hex('#2A2438', 255);
            g.roundRect(-24, -32, 48, 58, 5); g.fill();
            g.strokeColor = hex('#B99CFF', 220);
            g.lineWidth = 2.5;
            g.roundRect(-24, -32, 48, 58, 5); g.stroke();
            g.strokeColor = hex('#D9C8FF', 235);
            g.lineWidth = 3;
            g.moveTo(0, 16); g.lineTo(11, 2); g.lineTo(0, -12); g.lineTo(-11, 2); g.close(); g.stroke();
            g.moveTo(-14, -24); g.lineTo(14, -24); g.stroke();
        } else if (kind === 'egg') {
            // 巢穴卵囊：暗绿囊体 + 搏动脉络
            g.fillColor = hex('#233322', 255);
            g.ellipse(0, 0, 26, 32); g.fill();
            g.strokeColor = hex('#9BE28F', 230);
            g.lineWidth = 3;
            g.ellipse(0, 0, 26, 32); g.stroke();
            g.fillColor = hex('#5FA95C', 200);
            g.ellipse(0, 0, 15, 20); g.fill();
            g.strokeColor = hex('#D8FFD2', 190);
            g.lineWidth = 2;
            g.moveTo(-16, 10); g.lineTo(-4, 0); g.lineTo(-14, -12); g.stroke();
            g.moveTo(16, 10); g.lineTo(4, 0); g.lineTo(14, -12); g.stroke();
        } else {
            // 终焉符印：菱形符文 + 内环
            g.fillColor = hex('#FF7A6B', 46);
            g.moveTo(0, 34); g.lineTo(28, 0); g.lineTo(0, -34); g.lineTo(-28, 0); g.close(); g.fill();
            g.strokeColor = hex('#FF7A6B', 235);
            g.lineWidth = 3;
            g.moveTo(0, 34); g.lineTo(28, 0); g.lineTo(0, -34); g.lineTo(-28, 0); g.close(); g.stroke();
            g.strokeColor = hex('#FFD36B', 210);
            g.lineWidth = 2;
            g.circle(0, 0, 14); g.stroke();
            g.fillColor = hex('#FFD36B', 235);
            g.circle(0, 0, 6); g.fill();
        }
    }

    updateMechanicLabel(m: DungeonMechanic): void {
        if (!m.label || !m.label.isValid) return;
        if (m.kind === 'ballista') {
            m.label.string = `猎场弩炮 ×${Math.max(0, m.charge)}`;
            m.label.color = uiHex(m.charge > 0 ? '#FFE7AE' : '#9C927F');
        }
    }

    updateDungeonMechanics(dtMs: number): void {
        this.updateHuntStomp();
        this.updateRitualCast();
        if (this.host.ended) return;
        for (const m of this.host.dungeonMechanics.slice()) {
            if (m.dead) continue;
            if (m.expiresAt && m.expiresAt > 0) {
                if (this.host.clock >= m.expiresAt) {
                    if (m.kind === 'egg') this.settleNestEggs(m.phaseId || '', false);
                    else if (m.kind === 'sigil') this.settleSigilRound(m.phaseId || '', false, false);
                    continue;
                }
                if ((m.kind === 'egg' || m.kind === 'sigil') && m.label && m.label.isValid) {
                    const sec = Math.max(0, Math.ceil((m.expiresAt - this.host.clock) / 1000));
                    const txt = m.kind === 'egg' ? `卵囊 ${sec}s` : `符印 ${sec}s`;
                    if (m.label.string !== txt) m.label.string = txt;
                }
            }
            if (!m.art || !m.art.isValid) continue;
            m.phase += dtMs;
            m.art.setPosition(0, 8 + Math.sin(m.phase / 300) * 3, 0);
            const s = 1 + Math.sin(m.phase / 260) * 0.04;
            m.art.setScale(s, s, 1);
            if (m.haloOp) m.haloOp.opacity = Math.round(95 + Math.sin(m.phase / 240) * 40);
        }
    }

    // 断闸：对屏内普通怪造成一次普攻伤害并停顿，精英/首领受 25% 伤害且不被控制
    triggerGate(m: DungeonMechanic): void {
        if (this.host.ended || this.host.paused || m.dead) return;
        this.removeMechanic(m);
        const baseDmg = BLADE_HIT_DAMAGE * this.host.accountAttackMult();
        let killed = 0, bossKilled = 0;
        for (let i = this.host.monsters.length - 1; i >= 0; i--) {
            const mon = this.host.monsters[i];
            if (!mon || mon.spawning || !this.host.isMonsterVisible(mon)) continue;
            if (mon.tier === 'normal') mon.stunUntil = Math.max(mon.stunUntil, this.host.clock + DUNGEON_BOSS_ENRAGE_SEC, DUNGEON_GATE_STUN_MS);
            killed += this.host.damageMonsterAt(i, baseDmg * (mon.tier === 'normal' ? 1 : 0.25));
            if (this.host.ended) return;
        }
        for (let j = this.host.bosses.length - 1; j >= 0; j--) {
            const b = this.host.bosses[j];
            if (!b || b.spawning) continue;
            bossKilled += this.host.damageBossAt(j, baseDmg * 0.25);
            if (this.host.ended) break;
        }
        this.host.spawnShock(this.host.player.x, this.host.H * 0.45, 420 * K, '#FFD36B', 620);
        this.host.spawnShock(this.host.player.x, this.host.H * 0.42, 220 * K, '#FF8A4D', 480);
        this.host.spawnFloat('断闸落下！', this.host.player.x, this.host.H * 0.52, '#FFD36B', 1.6, 1300);
        this.host.shake = Math.max(this.host.shake, 1.8);
        audioMgr.play('hit', 0.6, 120);
        if (killed + bossKilled > 0) {
            this.host.registerKill(killed + bossKilled);
            this.host.rewardRunKills(killed, bossKilled);
            if (!this.host.ended) this.host.checkDeath();
        }
    }

    // 剑冢：立即结束圣剑/战意的下一轮等待，不改变各自的技能属性
    triggerSwordTomb(m: DungeonMechanic): void {
        if (this.host.ended || this.host.paused || m.dead) return;
        this.removeMechanic(m);
        let reset = false;
        if (this.host.weaponSkillTimer.ult > 0) {
            this.host.weaponSkillTimer.ult = 0;
            reset = true;
        }
        if (this.host.weaponSkillTimer.rage > 0) {
            this.host.weaponSkillTimer.rage = 0;
            reset = true;
        }
        this.host.spawnShock(m.x, m.y, 240 * K, '#A9E2BC', 560);
        this.host.spawnFloat(reset ? '剑冢共鸣 · 冷却重置' : '剑冢共鸣 · 技能已就绪',
            m.x, m.y + 72, '#B8F0CE', 1.3, 1200);
        audioMgr.play('upgrade', 0.5, 100);
        this.host.refreshHud(true);
    }

    // 猎场弩炮：每发造成首领最大生命 4% 的伤害，并可打断猎场践踏
    triggerBallista(m: DungeonMechanic): void {
        if (this.host.ended || this.host.paused || m.dead) return;
        if (m.charge <= 0) {
            this.host.spawnFloat('弩炮尚未装填', m.x, m.y + 76, '#C9B58E', 0.9, 800);
            return;
        }
        const boss = this.host.dungeonBoss;
        if (!boss || boss.hp <= 0 || boss.spawning) return;
        m.charge -= 1;
        this.updateMechanicLabel(m);
        const dmg = Math.max(1, Math.round(boss.maxHp * 0.04));
        const idx = this.host.bosses.indexOf(boss);
        this.host.spawnFloat(`弩炮命中 -${GD.formatNum(dmg)}`, boss.x, boss.y + 96, '#FFD36B', 1.4, 1200);
        this.host.spawnShock(boss.x, boss.y, 260 * K, '#FFD36B', 560);
        audioMgr.play('slash', 0.6, 120);
        if (this.host.huntStompUntil > 0) {
            this.host.huntStompUntil = 0;
            this.clearDungeonDanger();
            this.host.bossStaggerUntil = this.host.clock + HUNT_STOMP_INTERRUPT_STAGGER_MS;
            this.host.spawnFloat('践踏被打断！', boss.x, boss.y + 150, '#9CE6B0', 1.5, 1300);
        }
        if (idx >= 0) this.host.damageBossAt(idx, dmg, false, true);
        if (!this.host.ended) this.host.refreshHud(true);
    }

    addBallistaCharge(n: number): void {
        const m = this.host.dungeonMechanics.find(x => x.kind === 'ballista' && !x.dead);
        if (!m) {
            this.spawnDungeonMechanic('ballista', -1, Math.min(HUNT_BALLISTA_MAX_CHARGE, n));
            return;
        }
        m.charge = Math.min(HUNT_BALLISTA_MAX_CHARGE, m.charge + n);
        m.phase = 0;
        this.updateMechanicLabel(m);
        this.host.spawnFloat(`弩炮装填 +${n}`, m.x, m.y + 76, '#FFD36B', 1.1, 1100);
    }

    startHuntStomp(b: Boss): void {
        if (this.host.huntStompUntil > 0) return;
        this.host.huntStompUntil = this.host.clock + HUNT_STOMP_WINDUP_MS;
        this.host.spawnFloat('猎场践踏蓄力中 · 点击弩炮打断！', this.host.W / 2, this.host.H * 0.62,
            '#FF8A5C', 1.6, 1700);
        this.host.spawnShock(b.x, b.y, 240, '#FF6B52', 600);
        this.ensureDungeonDangerNode();
    }

    updateHuntStomp(): void {
        if (this.host.huntStompUntil <= 0) return;
        if (this.host.clock >= this.host.huntStompUntil) {
            this.host.huntStompUntil = 0;
            this.clearDungeonDanger();
            const boss = this.host.dungeonBoss;
            const dmg = Math.max(1, Math.round(this.host.playerMaxHP() * HUNT_STOMP_DAMAGE_RATIO));
            this.host.spawnFloat('猎场践踏命中！', this.host.player.x, this.host.player.y + 190, '#FF7A5C', 1.8, 1500);
            this.host.spawnShock(this.host.player.x, this.host.player.y + 30, 280, '#FF4B3E', 650);
            this.host.shake = Math.max(this.host.shake, 2.6);
            audioMgr.play('hit', 0.7, 160);
            if (boss && boss.hp > 0) this.host.hurtPlayer(dmg, dmg, boss);
            return;
        }
        this.drawHuntDanger();
    }

    ensureDungeonDangerNode(): void {
        if (this.host.dungeonDangerNode && this.host.dungeonDangerNode.isValid) return;
        const node = mkNode(this.host.fxBack, 'DungeonDanger');
        this.host.dungeonDangerNode = node;
        this.host.dungeonDangerG = node.addComponent(Graphics);
    }

    clearDungeonDanger(): void {
        if (this.host.dungeonDangerNode && this.host.dungeonDangerNode.isValid) this.host.dungeonDangerNode.destroy();
        this.host.dungeonDangerNode = null;
        this.host.dungeonDangerG = null;
    }

    // 践踏危险区：人物正上方的半透明矩形 + 底部蓄力进度条
    drawHuntDanger(): void {
        this.drawWindupDanger(this.host.huntStompUntil, HUNT_STOMP_WINDUP_MS, '#FF3B2F', '#FF7A5C', '#FFB36B');
    }

    // 通用蓄力危险区：矩形范围 + 底部进度条；试炼场聚气沿用同一套表现
    drawWindupDanger(until: number, duration: number, zoneColor: string, edgeColor: string, barColor: string): void {
        this.ensureDungeonDangerNode();
        const g = this.host.dungeonDangerG;
        const node = this.host.dungeonDangerNode;
        if (!g || !node) return;
        const zoneW = 190 * K;
        const zoneH = Math.max(260, this.host.H * 0.42);
        node.setPosition(this.host.player.x, this.host.player.y + zoneH / 2, 0);
        const progress = Math.max(0, Math.min(1, 1 - (until - this.host.clock) / Math.max(1, duration)));
        const pulse = 0.5 + 0.5 * Math.sin(this.host.clock / 90);
        g.clear();
        g.fillColor = hex(zoneColor, Math.round(28 + pulse * 16));
        g.rect(-zoneW / 2, -zoneH / 2, zoneW, zoneH);
        g.fill();
        g.strokeColor = hex(edgeColor, 170);
        g.lineWidth = 2.5;
        g.rect(-zoneW / 2, -zoneH / 2, zoneW, zoneH);
        g.stroke();
        // 蓄力进度条贴近人物一侧
        const barW = zoneW - 16;
        g.fillColor = hex('#2A1512', 220);
        g.roundRect(-barW / 2, -zoneH / 2 + 10, barW, 8, 4);
        g.fill();
        g.fillColor = hex(barColor, 240);
        g.roundRect(-barW / 2, -zoneH / 2 + 10, Math.max(4, barW * progress), 8, 4);
        g.fill();
    }

    // 从首领身旁召唤机制随从；hpScale 用于让残影更脆
    summonDungeonMinion(kind: string, tag: string, count: number, boss: Boss, hpScale = 1): void {
        for (let i = 0; i < count; i++) {
            const x = boss.x + (i - (count - 1) / 2) * 76 * K;
            const y = Math.min(this.host.ceilingY() - 20, boss.y + 20 * K);
            if (!this.host.spawnMonster(kind, y, undefined, x)) break;
            const m = this.host.monsters[this.host.monsters.length - 1];
            if (!m) continue;
            m.tag = tag;
            if (hpScale !== 1) {
                m.maxHp = Math.max(1, Math.ceil(m.maxHp * hpScale));
                m.hp = m.maxHp;
            }
        }
    }

    countTaggedMonsters(tag: string): number {
        let n = 0;
        for (const m of this.host.monsters) if (m.tag === tag && m.hp > 0) n++;
        return n;
    }

    // 宠物/技能副本首领的攻速倍率：猎犬协同、亲卫/弟子、试炼钟、禁武石碑阶段等
    dungeonBossBiteInterval(b: Boss): number {
        const base = this.host.biteIntervalMs();
        const dungeon = this.host.dungeonDef();
        if (!dungeon || b !== this.host.dungeonBoss) return base;
        let haste = 1;
        if (dungeon.key === 'pet_1' || dungeon.key === 'pet_2') {
            haste += Math.min(0.3, this.countTaggedMonsters('hound') * 0.1);
            if (b.phases.has('p40')) haste += 0.2;
        } else if (dungeon.key === 'pet_3' && b.phases.has('p40')) {
            haste += 0.25;
        } else if (dungeon.key === 'skill_1' && b.phases.has('p40')) {
            haste += 0.15;
        } else if (dungeon.key === 'skill_2') {
            haste += Math.min(0.16, this.countTaggedMonsters('disciple') * 0.08);
        } else if (dungeon.key === 'skill_3') {
            if (b.phases.has('p40')) haste += 0.25;
            if (b.phases.has('p20')) haste += 0.2;
        }
        return Math.max(300, Math.round(base / haste));
    }

    // 宠物/技能副本首领的移速倍率：弟子协同、兽王号令、禁武领域
    dungeonBossMoveMult(b: Boss): number {
        const dungeon = this.host.dungeonDef();
        if (!dungeon || b !== this.host.dungeonBoss) return 1;
        let mult = 1;
        if (dungeon.key === 'skill_2') mult += Math.min(0.2, this.countTaggedMonsters('disciple') * 0.1);
        else if (dungeon.key === 'skill_3' && b.phases.has('p20')) mult += 0.2;
        else if (dungeon.key === 'pet_3' && b.phases.has('p40')) mult += 0.15;
        return mult;
    }

    // BOSS 副本通用急速倍率：首领猎场负伤狂暴、卵囊吞噬、符印超时
    dungeonBossHasteMult(): number {
        let mult = 1;
        const key = this.host.dungeonDef()?.key;
        if (key === 'boss_1' && this.host.huntEnraged) mult += 0.2;
        if (key === 'boss_2' && this.host.clock < this.host.nestHasteUntil) mult += this.host.nestHastePct;
        if (key === 'boss_3' && this.host.clock < this.host.sigilHasteUntil) mult += this.host.sigilHastePct;
        return mult;
    }

    // ===== 霜牙兽穴：寒晶崩塌 =====
    triggerCrystal(m: DungeonMechanic): void {
        if (this.host.ended || this.host.paused || m.dead) return;
        this.removeMechanic(m);
        const baseDmg = BLADE_HIT_DAMAGE * this.host.accountAttackMult();
        let killed = 0;
        for (let i = this.host.monsters.length - 1; i >= 0; i--) {
            const mon = this.host.monsters[i];
            if (!mon || mon.spawning) continue;
            if (mon.tier === 'normal') {
                // 全场普通怪减速 40% 持续 4 秒；屏内普通怪额外承受一次普攻伤害
                this.applyMechanicSlow(mon, 0.4, 4000);
                if (this.host.isMonsterVisible(mon)) {
                    killed += this.host.damageMonsterAt(i, baseDmg);
                    if (this.host.ended) return;
                }
            } else {
                // 精英与首领只受到短暂减速，不被冻结
                this.applyMechanicSlow(mon, 0.2, 2000);
            }
        }
        for (const b of this.host.bosses) {
            if (!b || b.spawning) continue;
            this.applyMechanicSlow(b, 0.2, 2000);
        }
        this.host.spawnShock(this.host.player.x, this.host.H * 0.45, 420 * K, '#9FDFFF', 620);
        this.host.spawnShock(this.host.player.x, this.host.H * 0.42, 220 * K, '#EAF9FF', 480);
        this.host.spawnFloat('寒晶崩塌 · 兽群减速！', this.host.player.x, this.host.H * 0.54, '#BDEBFF', 1.6, 1300);
        audioMgr.play('hit', 0.55, 140);
        if (killed > 0) {
            this.host.registerKill(killed);
            this.host.rewardRunKills(killed, 0);
            if (!this.host.ended) this.host.checkDeath();
        }
    }

    // 复用技能减速通道：40% 减速 = ultSlowRatio 0.4，持续期间不削弱更强减速
    applyMechanicSlow(target: Monster | Boss, ratio: number, durationMs: number): void {
        if (this.host.clock >= target.ultSlowUntil) target.ultSlowRatio = 0;
        target.ultSlowRatio = Math.max(target.ultSlowRatio, ratio);
        target.ultSlowUntil = Math.max(target.ultSlowUntil, this.host.clock + durationMs);
    }

    // ===== 兽王围场：兽王战鼓 =====
    triggerDrum(m: DungeonMechanic): void {
        if (this.host.ended || this.host.paused || m.dead) return;
        this.removeMechanic(m);
        this.host.drumBuffUntil = this.host.clock + 6000;
        this.host.spawnShock(this.host.player.x, this.host.player.y + 60, 260 * K, '#FFB347', 560);
        this.host.spawnFloat('兽血沸腾 · 人物与宠物攻速提升 20%',
            this.host.player.x, this.host.player.y + 150, '#FFD36B', 1.4, 1400);
        audioMgr.play('upgrade', 0.55, 100);
    }

    // ===== 精英试炼场：试炼钟 =====
    triggerBell(m: DungeonMechanic): void {
        if (this.host.ended || this.host.paused || m.dead) return;
        this.removeMechanic(m);
        const boss = this.host.dungeonBoss;
        const hasBoss = !!boss && boss.hp > 0;
        if (boss && boss.hp > 0) {
            boss.vulnUntil = Math.max(boss.vulnUntil, this.host.clock + 8000);
            if (this.host.ritualCastUntil > 0) {
                this.host.ritualCastUntil = 0;
                this.host.ritualCastStage = '';
                this.clearDungeonDanger();
                this.host.bossStaggerUntil = Math.max(this.host.bossStaggerUntil, this.host.clock + 1500);
                this.host.spawnFloat('聚气被打断！', boss.x, boss.y + 160, '#9CE6B0', 1.6, 1400);
            }
            this.host.spawnFloat('破势 · 首领受到伤害提高 15%', boss.x, boss.y + 70, '#FFD36B', 1.3, 1300);
        }
        let eliteHit = false;
        for (const mon of this.host.monsters) {
            if (mon.tier === 'normal' || mon.hp <= 0) continue;
            mon.vulnUntil = Math.max(mon.vulnUntil, this.host.clock + 8000);
            eliteHit = true;
        }
        if (eliteHit && !hasBoss) {
            this.host.spawnFloat('破势 · 精英受到伤害提高 15%',
                this.host.W / 2, this.host.H * 0.58, '#FFD36B', 1.3, 1300);
        }
        this.host.spawnShock(m.x, m.y, 300 * K, '#FFD36B', 620);
        this.host.spawnShock(this.host.player.x, this.host.H * 0.42, 240 * K, '#FFE7AE', 480);
        audioMgr.play('hit', 0.55, 120);
    }

    // ===== 禁武秘境：禁武碑 =====
    triggerStele(m: DungeonMechanic): void {
        if (this.host.ended || this.host.paused || m.dead) return;
        const phaseId = m.phaseId;
        this.removeMechanic(m);
        this.host.spawnShock(m.x, m.y, 220 * K, '#B99CFF', 540);
        audioMgr.play('hit', 0.5, 100);
        if (!phaseId) {
            // 普通波次禁武碑：获得 8 秒「武道领悟」
            this.host.wuBuffUntil = this.host.clock + 8000;
            this.host.spawnFloat('武道领悟 · 圣剑/战意伤害提高 25%',
                this.host.player.x, this.host.player.y + 155, '#D9C8FF', 1.4, 1500);
            this.host.spawnShock(this.host.player.x, this.host.player.y + 60, 240 * K, '#D9C8FF', 560);
            return;
        }
        const remain = this.host.dungeonMechanics.filter(x => x.kind === 'stele' && x.phaseId === phaseId && !x.dead).length;
        const boss = this.host.dungeonBoss;
        if (remain > 0) {
            this.host.spawnFloat(`禁武碑击碎 · 剩余 ${remain} 座`, m.x, m.y + 76, '#D9C8FF', 1.1, 1100);
            return;
        }
        if (!boss || boss.hp <= 0) return;
        // 同一阶段两座禁武碑全部击碎：首领破防 6 秒
        boss.vulnUntil = Math.max(boss.vulnUntil, this.host.clock + 6000);
        this.host.spawnFloat('禁武碑尽毁 · 首领破防 6 秒！', boss.x, boss.y + 140, '#FFD36B', 1.5, 1500);
        this.host.spawnShock(boss.x, boss.y, 300, '#B99CFF', 620);
        if (phaseId === 'p40' && this.host.clock - (this.host.stelePhaseStart['p40'] || 0) <= 10000) {
            this.host.bossStaggerUntil = Math.max(this.host.bossStaggerUntil, this.host.clock + 2000);
            this.host.spawnFloat('反击被压制 · 首领硬直 2 秒！', boss.x, boss.y + 180, '#FFE7AE', 1.4, 1400);
        }
    }

    spawnStelePhase(phaseId: string): void {
    if (!this.host.dungeonBoss) return;
        this.host.stelePhaseStart[phaseId] = this.host.clock;
        const positions = [
            { x: this.host.W * 0.24, y: this.host.H * 0.54 },
            { x: this.host.W * 0.76, y: this.host.H * 0.54 },
        ];
        for (const p of positions) {
            this.spawnDungeonMechanic('stele', -1, 1, { x: p.x, y: p.y, unique: false, phaseId });
        }
    }

    bossStelesAlive(): number {
        let n = 0;
        for (const m of this.host.dungeonMechanics) {
            if (!m.dead && m.kind === 'stele' && m.wave < 0) n++;
        }
        return n;
    }

    // ===== 精英试炼场：聚气重击（3 秒引导，可被试炼钟打断）=====
    startRitualCast(b: Boss, stage: 'p50' | 'p25'): void {
        if (this.host.ritualCastUntil > 0) {
            if (stage === 'p25') this.host.ritualCastStage = 'p25';
            return;
        }
        this.host.ritualCastDuration = 3000;
        this.host.ritualCastUntil = this.host.clock + this.host.ritualCastDuration;
        this.host.ritualCastStage = stage;
        this.host.spawnFloat('蚀空宗师开始聚气 · 敲响试炼钟打断！',
            this.host.W / 2, this.host.H * 0.62, '#FFC857', 1.7, 1800);
        this.host.spawnShock(b.x, b.y, 260, '#FFC857', 620);
        this.ensureDungeonDangerNode();
        if (!this.host.ritualBellSpawned) {
            this.host.ritualBellSpawned = true;
            this.spawnDungeonMechanic('bell', -1);
        }
    }

    updateRitualCast(): void {
        if (this.host.ritualCastUntil <= 0) return;
        if (this.host.clock >= this.host.ritualCastUntil) {
            const stage = this.host.ritualCastStage;
            this.host.ritualCastUntil = 0;
            this.host.ritualCastStage = '';
            this.clearDungeonDanger();
            const boss = this.host.dungeonBoss;
            // 最终试炼时场上仍有弟子，本次攻击伤害提高
            const amplified = stage === 'p25' && this.countTaggedMonsters('disciple') > 0;
            const dmg = Math.max(1, Math.round(this.host.playerMaxHP() * (amplified ? 0.2 : 0.14)));
            this.host.spawnFloat('聚气重击命中！', this.host.player.x, this.host.player.y + 190, '#FFB36B', 1.8, 1500);
            this.host.spawnShock(this.host.player.x, this.host.player.y + 30, 300, '#FFC857', 680);
            this.host.shake = Math.max(this.host.shake, 2.4);
            audioMgr.play('hit', 0.7, 160);
            if (boss && boss.hp > 0) this.host.hurtPlayer(dmg, dmg, boss);
            return;
        }
        this.drawWindupDanger(this.host.ritualCastUntil, this.host.ritualCastDuration, '#9B6DFF', '#C7A6FF', '#D8C8FF');
    }

    // ===== 兽王围场：重甲亲卫金色减伤光环 =====
    updateGuardAura(b: Boss | null): void {
        const guards = b && b.hp > 0 ? Math.min(2, this.countTaggedMonsters('guard')) : 0;
        if (!b || b.hp <= 0 || guards <= 0) {
            if (this.host.guardAuraNode && this.host.guardAuraNode.isValid) this.host.guardAuraNode.destroy();
            this.host.guardAuraNode = null;
            this.host.guardAuraOp = null;
            return;
        }
        if (!this.host.guardAuraNode || !this.host.guardAuraNode.isValid) {
            const spriteY = b.sprite && b.sprite.node ? b.sprite.node.position.y : b.size * 0.2;
            const node = mkNode(b.node, 'GuardAura', 0, spriteY, 4, 4);
            const g = node.addComponent(Graphics);
            const r = Math.max(42, b.size * 0.48);
            g.strokeColor = hex('#FFD36B', 220);
            g.lineWidth = 4 * K;
            g.circle(0, 0, r);
            g.stroke();
            g.strokeColor = hex('#FFF1B8', 140);
            g.lineWidth = 1.5 * K;
            g.circle(0, 0, r + 7 * K);
            g.stroke();
            mkLabel(node, '亲卫护阵', 14, '#FFE7AE', 0, r + 18 * K, 120, 20,
                { bold: true, wrap: false, outline: true });
            this.host.guardAuraNode = node;
            this.host.guardAuraOp = setOpacity(node, 190);
        }
        if (this.host.guardAuraOp) this.host.guardAuraOp.opacity = Math.round(165 + Math.sin(this.host.clock / 220) * 35);
    }

    // ===== 巨孽巢穴：巢穴卵囊 =====
    spawnNestEggs(phaseId: string): void {
        const b = this.host.dungeonBoss;
        if (!b || b.hp <= 0) return;
        this.host.nestPhases[phaseId] = { alive: 3, settled: false };
        const expiresAt = this.host.clock + 10000;
        const positions = [
            { x: this.host.W * 0.16, y: this.host.H * 0.54 },
            { x: this.host.W * 0.84, y: this.host.H * 0.54 },
            { x: this.host.W * 0.5, y: this.host.H * 0.34 },
        ];
        for (const p of positions) {
            this.spawnDungeonMechanic('egg', -1, 1, { x: p.x, y: p.y, unique: false, phaseId, expiresAt });
        }
        this.host.spawnFloat(phaseId === 'p40' ? '第二批卵囊出现 · 10 秒内全部击碎！' : '卵囊出现 · 10 秒内全部击碎！',
            this.host.W / 2, this.host.H * 0.66, '#B9F0A8', 1.7, 1900);
        this.host.spawnShock(b.x, b.y, 300, '#7FBF6A', 640);
    }

    triggerEgg(m: DungeonMechanic): void {
        if (this.host.ended || this.host.paused || m.dead) return;
        const phaseId = m.phaseId || '';
        const state = this.host.nestPhases[phaseId];
        this.removeMechanic(m);
        this.host.spawnShock(m.x, m.y, 210 * K, '#9BE28F', 520);
        audioMgr.play('hit', 0.5, 100);
        if (!state || state.settled) return;
        state.alive = Math.max(0, state.alive - 1);
        if (state.alive > 0) {
            this.host.spawnFloat(`卵囊击碎 · 剩余 ${state.alive} 枚`, m.x, m.y + 76, '#D8FFD2', 1.1, 1000);
            return;
        }
        this.settleNestEggs(phaseId, true);
    }

    // success=true：玩家击碎全部卵囊，首领不回复并虚弱 8 秒；false：到时吞噬剩余卵囊
    settleNestEggs(phaseId: string, success: boolean): void {
        const state = this.host.nestPhases[phaseId];
        if (!state || state.settled) return;
        state.settled = true;
        for (const m of this.host.dungeonMechanics.filter(x => x.kind === 'egg' && x.phaseId === phaseId)) {
            this.removeMechanic(m);
        }
        const b = this.host.dungeonBoss;
        if (!b || b.hp <= 0) return;
        if (success) {
            b.vulnUntil = Math.max(b.vulnUntil, this.host.clock + 8000);
            this.host.spawnFloat('卵囊尽毁 · 巨孽虚弱 8 秒！', b.x, b.y + 140, '#FFD36B', 1.6, 1500);
            this.host.spawnShock(b.x, b.y, 320, '#FFD36B', 660);
            audioMgr.play('upgrade', 0.55, 140);
            return;
        }
        const remain = Math.max(0, state.alive);
        if (remain <= 0) return;
        const heal = Math.max(1, Math.min(b.maxHp - b.hp, Math.round(b.maxHp * 0.03 * remain)));
        b.hp = Math.min(b.maxHp, b.hp + heal);
        this.redrawBossBar(b);
        // 每个未摧毁卵囊：攻速提高 5%，第一阶段持续 15 秒，第二阶段持续 20 秒
        const pct = 0.05 * remain;
        this.host.nestHastePct = Math.max(this.host.clock < this.host.nestHasteUntil ? this.host.nestHastePct : 0, pct);
        this.host.nestHasteUntil = this.host.clock + (phaseId === 'p40' ? 20000 : 15000);
        this.host.spawnFloat(`巨孽吞噬 ${remain} 枚卵囊 · 回复 ${Math.round(3 * remain)}% 生命`,
            b.x, b.y + 140, '#FF8A6B', 1.5, 1600);
        this.host.spawnShock(b.x, b.y, 300, '#FF6B52', 640);
        audioMgr.play('hit', 0.55, 140);
    }

    settleAllNestOnEnrage(): void {
        for (const phaseId of Object.keys(this.host.nestPhases)) {
            const state = this.host.nestPhases[phaseId];
            if (state && !state.settled) this.settleNestEggs(phaseId, false);
        }
    }

    // ===== 终焉王座：终焉符印 =====
    spawnSigilRound(phaseId: string): void {
        const b = this.host.dungeonBoss;
        if (!b || b.hp <= 0) return;
        this.host.sigilPhases[phaseId] = { alive: 2, settled: false };
        const expiresAt = this.host.clock + 12000;
        const positions = [
            { x: this.host.W * 0.24, y: this.host.H * 0.54 },
            { x: this.host.W * 0.76, y: this.host.H * 0.54 },
        ];
        for (const p of positions) {
            this.spawnDungeonMechanic('sigil', -1, 1, { x: p.x, y: p.y, unique: false, phaseId, expiresAt });
        }
        this.host.spawnFloat('终焉符印点亮 · 12 秒内全部摧毁！',
            this.host.W / 2, this.host.H * 0.66, '#FFB3A8', 1.7, 1900);
        this.host.spawnShock(b.x, b.y, 320, '#FF7A6B', 660);
    }

    triggerSigil(m: DungeonMechanic): void {
        if (this.host.ended || this.host.paused || m.dead) return;
        const phaseId = m.phaseId || '';
        const state = this.host.sigilPhases[phaseId];
        this.removeMechanic(m);
        this.host.spawnShock(m.x, m.y, 220 * K, '#FFD36B', 520);
        audioMgr.play('hit', 0.5, 100);
        if (!state || state.settled) return;
        state.alive = Math.max(0, state.alive - 1);
        if (state.alive > 0) {
            this.host.spawnFloat(`符印摧毁 · 剩余 ${state.alive} 枚`, m.x, m.y + 76, '#FFE7AE', 1.1, 1000);
            return;
        }
        this.settleSigilRound(phaseId, true, false);
    }

    // success=true：两枚符印全部摧毁，审判被打断；false：超时释放全体压制
    settleSigilRound(phaseId: string, success: boolean, byEnrage: boolean): void {
        const state = this.host.sigilPhases[phaseId];
        if (!state || state.settled) return;
        state.settled = true;
        for (const m of this.host.dungeonMechanics.filter(x => x.kind === 'sigil' && x.phaseId === phaseId)) {
            this.removeMechanic(m);
        }
        if (byEnrage) return;
        const b = this.host.dungeonBoss;
        if (success) {
            if (!b || b.hp <= 0) return;
            b.vulnUntil = Math.max(b.vulnUntil, this.host.clock + 10000);
            this.host.spawnFloat('审判被打断 · 首领破防 10 秒！', b.x, b.y + 140, '#FFD36B', 1.6, 1500);
            this.host.spawnShock(b.x, b.y, 340, '#FFD36B', 680);
            if (phaseId === 'p25') {
                this.host.bossStaggerUntil = Math.max(this.host.bossStaggerUntil, this.host.clock + 2000);
                this.host.spawnFloat('最终审判反噬 · 首领硬直 2 秒！', b.x, b.y + 180, '#FFE7AE', 1.4, 1400);
            }
            audioMgr.play('upgrade', 0.55, 140);
            return;
        }
        // 超时：首领获得 20 秒攻速强化并释放一次全体压制
        this.host.sigilHastePct = 0.2;
        this.host.sigilHasteUntil = this.host.clock + 20000;
        const dmg = Math.max(1, Math.round(this.host.playerMaxHP() * 0.14));
        this.host.spawnFloat('终焉审判降临！', this.host.player.x, this.host.player.y + 190, '#FF7A5C', 1.8, 1500);
        this.host.spawnShock(this.host.player.x, this.host.player.y + 30, 320, '#FF4B3E', 700);
        this.host.shake = Math.max(this.host.shake, 2.4);
        audioMgr.play('hit', 0.7, 160);
        if (b && b.hp > 0) this.host.hurtPlayer(dmg, dmg, b);
    }

    settleAllSigilOnEnrage(): void {
        for (const phaseId of Object.keys(this.host.sigilPhases)) {
            const state = this.host.sigilPhases[phaseId];
            if (state && !state.settled) this.settleSigilRound(phaseId, false, true);
        }
    }

    // 每个难度收尾出一只首领：100 的倍数超级 BOSS、10 的倍数大 BOSS，其余精英，撞车取更高一级
    spawnClosingBoss(level: number): void {
        if (level <= 0) return;
        const tier: BossTier = level % 100 === 0 ? 'super' : level % 10 === 0 ? 'big' : 'elite';
        this.host.spawnBoss(tier);
    }

    // 难度提升时播报首次解锁的新怪/新行为，统一用「难度 N · xxx」
    announceUnlocks(diff: number): void {
        for (const def of GD.MOB_BEHAVIOR_DEFS) {
            if (def.minDiff === diff) {
                this.host.spawnFloat(`${def.name}已解锁`, this.host.W / 2, this.host.H * 0.72, '#FFD36B', 1.5, 1600);
            }
        }
        for (const key of Object.keys(GD.MONSTER_TYPES)) {
            const t = GD.MONSTER_TYPES[key];
            if (key !== 'normal' && t.minDiff === diff) {
                this.host.spawnFloat(`${t.name}已解锁`, this.host.W / 2, this.host.H * 0.68, '#FFD36B', 1.5, 1600);
            }
        }
    }

    // 首领血条相对脚底节点的垂直偏移：贴图中心 + 半高 + 一点间距
    bossBarOffset(dw: number, artHeight = dw * 320 / 338, staticArt = false): number {
        return (staticArt ? artHeight / 2 : dw * 0.2) + artHeight / 2 + 14 * K;
    }

    redrawBossBar(b: Boss): void {
        const g = b.barFill;
        const ratio = Math.max(0, Math.min(1, b.hp / b.maxHp));
        g.clear();
        // 血条随剩余血量分段变色：高血量金色 → 中段橙色 → 低血量红色
        const fillColor = ratio > 0.7 ? '#F2C14E' : ratio > 0.4 ? '#FF8A3D' : '#FF4B3E';
        g.fillColor = hex(fillColor);
        g.rect(-b.barW / 2, -b.barH / 2, b.barW * ratio, b.barH);
        g.fill();
    }
}
