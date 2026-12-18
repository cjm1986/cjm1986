import { Label, Node, Sprite, SpriteFrame } from 'cc';
import { CHEST_MAX, DEATH_ANIM_MAX, K, MOB_FOOT_ANCHOR, MOB_HARD_CAP, MOB_NODE_POOL_MAX, SPAWN_ALPHA_MIN, SPAWN_GUARD_MOB_MS, SPLIT_CHILD_HP, SPLIT_CHILD_SCALE } from './battleTypes';
import { hex, mkSprite, setOpacity, STATE } from '../UIKit';
import { UITransform } from 'cc';
import * as GD from '../GameData';
import { save, persist } from '../SaveData';
import { accountAttackBonus, ACCOUNT_BASE_ATTACK, AccountStatKey } from '../AccountGrowth';
import { mkLabel, mkNode, mkRect, tap, uiHex, UI } from '../UIKit';
import { audioMgr } from '../AudioMgr';
import type { Boss, BossTier, Chest, DeathAnim, Monster, StageBattleConfig } from './battleTypes';

/**
 * 伤害结算层：怪物受伤与处决、死亡与掉落、分裂体、BOSS 受伤与击杀登记、
 * 击杀里程碑、攻击倍率折算。
 *
 * 与副本层/弹幕层同一套约定：状态留在 Battle，这里只放结算行为，
 * Battle 保留同名公开入口，供其它子系统的 host 回调。
 */
export interface BattleDamageHost {
    clock: number;
    stageConfig: StageBattleConfig;
    monsters: Monster[];
    bosses: Boss[];
    chests: Chest[];
    deathAnims: DeathAnim[];
    dungeonBoss: Boss | null;
    dungeonSys: any;
    monsterLayer: Node;
    mobNodePool: { node: Node; sprite: Sprite }[];
    gruntFrames: SpriteFrame[];
    petBuff: any;
    runStatLevels: Record<string, number>;
    playerHP: number;
    playerMaxHP(): number;
    bricks: number;
    runRawKills: number;
    runEliteKills: number;
    runSpecialKills: number;
    runSlowMoDone: boolean;
    slowMotionUntil: number;
    reviveAdUsed: boolean;
    runAdReviveBossKill: boolean;
    runLowHpBossKill: boolean;
    wuBuffUntil: number;
    ceilingY(): number;
    fenceStopY(footDrop: number): number;
    clampToLane(x: number, bodyW: number): number;
    diffScale(): number;
    runDamageMult(): number;
    cardLvOf(key: string): number;
    isMonsterVisible(m: Monster): boolean;
    isBossVisible(b: Boss): boolean;
    isBossDungeon(): boolean;
    dungeonDef(): GD.DungeonDef | null;
    makeChest(x: number, y: number, tier: BossTier): Node;
    drawPlaceholderBody(body: Node, w: number, h: number, tier: string): void;
    clearPlaceholderBody(body: Node): void;
    playDeathAnim(...args: any[]): any;
    addMerit(dealtDamage: number): void;
    gainXp(amount: number): void;
    refundRageCdOnKill(): void;
    endStage(...args: any[]): any;
    showSaveTip(milestone: number): void;
    spawnFloat(...args: any[]): any;
    spawnShock(...args: any[]): any;
    spawnBlood(...args: any[]): any;
}

export class BattleDamage {
    private host: BattleDamageHost;

    constructor(host: BattleDamageHost) {
        this.host = host;
    }

    damageMonsterAt(index: number, damage: number, weaponSkill = false): number {
        const m = this.host.monsters[index];
        if (!m || m.spawning || !this.host.isMonsterVisible(m)) return 0;
        // 处决：血量低于 25% 的怪被任意伤害命中时直接斩杀
        if (this.host.cardLvOf('execute') > 0 && m.hp > 0 && m.hp <= m.maxHp * 0.25) {
            this.host.spawnFloat('处决', m.x, m.y + m.size * 0.42, STATE.relic, 1, 520);
            this.killMonsterAt(index);
            return 1;
        }
        // 圣剑/战意只在各自刀光的基础伤害中结算武器属性；此处保留副本技能增伤。
        if (weaponSkill && this.host.clock < this.host.wuBuffUntil) damage = Math.round(damage * 1.25);
        const eliteMult = m.tier === 'normal' ? 1 : 1 + this.host.petBuff.eliteDamagePct;
        damage = Math.max(1, Math.round(damage * this.host.diffScale() * this.host.runDamageMult() * eliteMult));
        // 试炼钟破势：易伤期间受到的伤害提高 15%
        if (this.host.clock < m.vulnUntil) damage = Math.max(1, Math.round(damage * 1.15));
        // 飘字按实际扣血显示，击杀时只显示死前剩余血量
        const shown = Math.max(0, Math.min(damage, m.hp));
        if (shown > 0) this.host.addMerit(shown);
        m.hp -= damage;
        audioMgr.play('hit', 0.45, 40);
        // 小怪不显示血条：受击帧 + 伤害飘字，不额外叠加闪白
        m.hitUntil = this.host.clock + 240;
        if (shown > 0) this.host.spawnFloat(`-${GD.formatNum(shown)}`, m.x, m.y + m.size * 0.42, '#EBD9C4', 0.75, 480);
        if (m.hp <= 0) {
            this.killMonsterAt(index);
            return 1;
        }
        return 0;
    }

    killMonsterAt(index: number): void {
        const m = this.host.monsters[index];
        if (!m) return;
        audioMgr.play('kill', 0.6, 90);
        // 战意·余怒：每次击杀扣战意剩余冷却，每轮上限 6 秒
        this.host.refundRageCdOnKill();
        // 击杀经验：普通 1、精英 3、BOSS 6、超级 BOSS 12；演武残影不掉落经验奖励
        if (m.tag !== 'shadow') this.host.gainXp(GD.xpForTier(m.tier));
        if (m.kind && m.kind !== 'normal') this.host.runSpecialKills++;
        // 不再生成几何布娃娃；原怪节点直接隐藏并回池，保留能量碎光与分裂逻辑。
        this.releaseMobNode(m.node, m.sprite);
        for (let j = 0; j < 6; j++) {
            this.host.spawnBlood(
                m.x, m.y,
                (Math.random() - 0.5) * 5,
                -Math.random() * 4 - 1,
                600,
            );
        }
        // 分裂体：死亡时左右各分出一只更小更脆的小体，小体不再二次分裂
        if (m.behavior === 'splitter' && !m.splitChild) {
            this.spawnSplitChild(m, -1);
            this.spawnSplitChild(m, 1);
        }
        this.host.monsters.splice(index, 1);
    }

    // 死亡动画：原地播放指定帧，播完淡出并回收节点（普通小怪）或销毁（首领）
    playDeathAnim(
        node: Node, sprite: Sprite, frames: SpriteFrame[],
        interval: number, fadeDur: number, tilt = 0, sink = 0, poolable = false,
        placeholderTier = 'normal',
    ): void {
        // 并发上限：集中死亡时只保留最近一批动画，超出直接回收节点
        if (this.host.deathAnims.length >= DEATH_ANIM_MAX) {
            if (poolable) this.releaseMobNode(node, sprite);
            else node.destroy();
            return;
        }
        const list = frames.filter(f => !!f);
        if (list.length > 0) sprite.spriteFrame = list[0];
        // 无死亡帧（图集缺失/加载失败）时画几何占位，保证死亡过程可见
        else {
            const ut = sprite.node.getComponent(UITransform);
            this.host.drawPlaceholderBody(
                sprite.node,
                ut ? ut.width : 96 * K,
                ut ? ut.height : 96 * K,
                placeholderTier,
            );
        }
        this.host.deathAnims.push({
            node, sprite, frames: list, idx: 0, timer: 0, interval,
            elapsed: 0, total: interval * list.length + fadeDur, fadeDur,
            tilt, baseY: sprite.node.position.y, sink, poolable,
        });
    }

    releaseMobNode(node: Node, sprite: Sprite | null): void {
        node.active = false;
        if (this.host.mobNodePool.length < MOB_NODE_POOL_MAX) {
            this.host.mobNodePool.push({ node, sprite });
        } else {
            node.destroy();
        }
    }

    // 分裂体死亡：在原位左右各生成一只更小更脆的小体，小体不再二次分裂
    spawnSplitChild(parent: Monster, dir: number): void {
        if (this.host.monsters.length >= MOB_HARD_CAP) return;
        const size = parent.size * SPLIT_CHILD_SCALE;
        const artSize = parent.artSize * SPLIT_CHILD_SCALE;
        const hp = Math.max(1, Math.ceil(parent.maxHp * SPLIT_CHILD_HP));
        const frames = parent.frames;
        const frame = frames[0] || parent.sprite.spriteFrame || this.host.gruntFrames[8] || null;
        const artHeight = parent.artHeight * SPLIT_CHILD_SCALE;
        const artWidth = frame ? artHeight * frame.rect.width / frame.rect.height : artSize;
        const footDrop = parent.footDrop * SPLIT_CHILD_SCALE;
        const spriteY = parent.staticArt ? artHeight / 2 : artSize * MOB_FOOT_ANCHOR;
        const x = this.host.clampToLane(parent.x + dir * parent.size * 0.5, size);
        // 优先复用死亡回收的节点；小体统一带一点绿色调，便于和本体区分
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
            sp.color = hex('#D6FFDC', 255);
            sp.node.angle = 0;
            sp.node.setScale(1, 1, 1);
            sp.node.setPosition(0, spriteY, 0);
            const ut = sp.node.getComponent(UITransform);
            if (ut) ut.setContentSize(artWidth, artHeight);
        } else {
            node = mkNode(this.host.monsterLayer, 'M');
            sp = mkSprite(node, frame, 0, spriteY, artWidth, artHeight);
            sp.color = hex('#D6FFDC', 255);
        }
        if (frame) this.host.clearPlaceholderBody(sp.node);
        else this.host.drawPlaceholderBody(sp.node, artSize, artSize, 'normal');
        const m: Monster = {
            node, sprite: sp, frames, x, y: parent.y, kind: 'normal', tier: 'normal', hp, maxHp: hp,
            speed: parent.speed * 1.15,
            bob: Math.random() * Math.PI * 2, frameIdx: -1, size, artSize, hitUntil: 0,
            artHeight, footDrop, staticArt: parent.staticArt, artIndex: parent.artIndex,
            walkPhase: parent.walkPhase + 0.25,
            slowUntil: 0, frostAt: 0, ultSlowUntil: 0, ultSlowRatio: 0,
            behavior: null, state: 'walk', stateUntil: 0, fireAt: 0, biteAt: 0, splitChild: true,
            spawning: true, spawnAt: this.host.clock, spawnGuard: SPAWN_GUARD_MOB_MS,
            stunUntil: 0, vulnUntil: 0,
        };
        this.host.monsters.push(m);
        const sy = Math.max(this.host.fenceStopY(footDrop), Math.min(this.host.ceilingY(), parent.y));
        node.setPosition(x, sy, 0);
        // 分裂体同样走入场淡入，避免刚裂开就被刀光秒掉
        setOpacity(node, SPAWN_ALPHA_MIN);
    }

    // ===== 射手弹丸（全部走对象池，同屏上限 PROJ_HARD_CAP）=====

    // BOSS 图鉴：击杀即写入，首杀发一次性军资并立刻落盘防重复
    recordBossCodex(b: Boss): void {
        // 关卡与副本共用同一份图鉴；首杀只发一次，重复通关不再发奖
        const key = `${b.tier}_${b.elite}`;
        if (!GD.BOSS_CODEX.some(d => d.key === key)) return;
        const entry = save.bossCodex[key] || { kills: 0, first: false };
        const isFirst = !entry.first;
        entry.kills += 1;
        entry.first = true;
        save.bossCodex[key] = entry;
        if (isFirst) {
            const reward = GD.BOSS_FIRST_KILL_GOLD[b.tier] || 0;
            save.totalGold += reward;
            this.host.spawnFloat(`首杀 · 军资 +${GD.formatNum(reward)}`, b.x, b.y + 112,
                '#FFD36B', 1.8, 1800);
            this.host.spawnShock(b.x, b.y, 360, '#FFD36B', 700);
        }
        persist();
    }

    damageBossAt(index: number, damage: number, weaponSkill = false, raw = false): number {
        const b = this.host.bosses[index];
        if (!b || b.spawning || b.dungeonExecution || !this.host.isBossVisible(b)) return 0;
        // raw=true 用于机关按最大生命百分比结算，跳过玩家倍率。
        if (!raw) {
            if (weaponSkill && this.host.clock < this.host.wuBuffUntil) damage = Math.round(damage * 1.25);
            damage = Math.max(1, Math.round(damage * this.host.diffScale() * this.host.runDamageMult()
                * (1 + this.host.petBuff.eliteDamagePct)));
        }
        const key = this.host.dungeonDef()?.key;
        // 残影演武场：演武残影存活时，首领受到的伤害降低 15%
        if (key === 'skill_1' && b === this.host.dungeonBoss
            && this.host.dungeonSys.countTaggedMonsters('shadow') > 0) {
            damage = Math.max(1, Math.round(damage * 0.85));
        }
        // 兽王围场：每名存活重甲亲卫使首领受到的伤害降低 10%（上限 20%）
        if (key === 'pet_3' && b === this.host.dungeonBoss) {
            const guards = Math.min(2, this.host.dungeonSys.countTaggedMonsters('guard'));
            if (guards > 0) damage = Math.max(1, Math.round(damage * (1 - guards * 0.1)));
        }
        // 禁武秘境：首领阶段仍有禁武碑存活时，技能伤害降低 30%
        if (key === 'skill_3' && b === this.host.dungeonBoss && weaponSkill
            && this.host.dungeonSys.bossStelesAlive() > 0) {
            damage = Math.max(1, Math.round(damage * 0.7));
        }
        // 副本机关易伤：破势/破防/虚弱期间受到的全部伤害提高 15%
        if (this.host.clock < b.vulnUntil) damage = Math.max(1, Math.round(damage * 1.15));
        const shown = Math.max(0, Math.min(damage, b.hp));
        if (shown > 0) this.host.addMerit(shown);
        b.hp -= damage;
        this.host.dungeonSys.redrawBossBar(b);
        if (b.hp > 0) return 0;
        this.host.runEliteKills++;
        // BOSS 经验：精英 3、大 BOSS 6、超级 BOSS 12
        this.host.gainXp(GD.xpForTier(b.tier));
        // 战意·余怒：击杀首领同样返还战意冷却
        this.host.refundRageCdOnKill();
        // 击杀提示统一读 BOSS 自身名字，大 BOSS / 超级 BOSS 不再串用精英图集名
        this.host.bricks += 50;
        this.recordBossCodex(b);
        // 成就事实：BOSS 死亡瞬间记录残血 1% 反杀 / 广告复活后反杀
        const hpRatio = this.host.playerHP / Math.max(1, this.host.playerMaxHP());
        const lowHpKill = this.host.playerHP > 0 && hpRatio <= 0.01;
        if (lowHpKill) this.host.runLowHpBossKill = true;
        if (this.host.reviveAdUsed) this.host.runAdReviveBossKill = true;
        this.host.spawnFloat(this.host.stageConfig
            ? `${b.name}击杀！`
            : `${b.name}击杀！+50军资`,
        b.x, b.y + 60, '#FFC857', 1.5, 1500);
        this.host.spawnShock(b.x, b.y, 300, '#FFC857', 600);
        // 饰品独立判定、独立外观：精英 18% / 大 BOSS 45% / 超级 BOSS 必掉
        const itemChance = b.tier === 'super' ? 1 : b.tier === 'big' ? 0.45 : 0.18;
        if (Math.random() < itemChance && this.host.chests.length < CHEST_MAX) {
            this.host.chests.push({
                node: this.host.makeChest(b.x + 28, b.y + 12, b.tier),
                x: b.x + 28, y: b.y + 12, age: 0, tier: b.tier,
            });
        }
        // 精英图集 5×4 没有独立死亡行，用末段 5 帧放慢播放，并缓慢倒向一侧后淡出
        const tiltDir = b.sprite.node.scale.x < 0 ? 1 : -1;
        this.host.playDeathAnim(b.node, b.sprite,
            b.staticArt ? [b.frames[0]] : b.tempArt ? b.frames.slice(0, 3) : b.frames.slice(15, 20),
            150, 320, tiltDir * 72, 30, false, b.tier);
        for (let j = 0; j < 20; j++) {
            this.host.spawnBlood(
                b.x, b.y,
                (Math.random() - 0.5) * 10,
                -Math.random() * 8 - 2,
                900,
            );
        }
        if (b.bar && b.bar.isValid) b.bar.destroy();
        this.host.bosses.splice(index, 1);
        if (this.host.dungeonBoss === b) this.host.dungeonBoss = null;
        // 章末指定 BOSS / BOSS 副本死亡立即通关；普通关仍需清完最后一波。
        // 灰烬兽栏/霜牙兽穴/残影演武场先清完首领召唤的猎犬或残影，再由波次结算通关。
        const dungeonKey = this.host.dungeonDef()?.key;
        const scriptedDungeon = dungeonKey === 'pet_1' || dungeonKey === 'pet_2' || dungeonKey === 'skill_1';
        if (this.host.isBossDungeon()
            || (!scriptedDungeon && this.host.stageConfig?.def.bossKey === `${b.tier}_${b.elite}`)) {
            this.host.endStage(true, 'boss');
            return 1;
        }
        // 超级 BOSS 被清掉即视为通关该百档，非阻塞提醒存档
        if (b.tier === 'super' && b.milestone > 0) this.host.showSaveTip(b.milestone);
        return 1;
    }

    registerKill(count: number): void {
        // 军资计数：每只怪 1 点，旧碎骨之握已迁入吸血卡
        this.host.bricks += count;
        this.host.runRawKills += count;
        // 击杀统计在全模式累计（关卡是当前唯一 PVE 入口，旧档选优也依赖该字段）
        save.totalKills += count;
        // 单局首次达到 30 杀时触发一次慢动作，本局后续不再重复
        if (!this.host.runSlowMoDone && this.host.runRawKills >= 30) {
            this.host.runSlowMoDone = true;
            this.host.slowMotionUntil = this.host.clock + 200;
        }
    }

    // 固定攻击点数（特训 + 成长页奖励）折算为普攻与技能倍率；无加成时保持原伤害。
    accountAttackMult(): number {
        return (ACCOUNT_BASE_ATTACK + accountAttackBonus(this.host.runStatLevels.attack || 0)
            + (save.growthAttackBonus || 0))
            / ACCOUNT_BASE_ATTACK
            * (1 + this.host.petBuff.atkPct);
    }
}
