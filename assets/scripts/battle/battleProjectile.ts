import { Graphics, Label, Material, Node, SpriteFrame } from 'cc';
import { BLADE_HIT_DAMAGE, K, PROJ_HARD_CAP, PROJ_HIT_R, PROJ_SPEED, RAGE_WAVE_SCALE, SKIN_SLASH_ALIGN, SLOW_RATIO, ULT_WAVE_SCALE, WAVE_ACTIVE_MAX, WEAPON_ANCHOR_Y, WEAPON_LEN } from './battleTypes';
import { Sprite } from 'cc';
import { accountCritRateBonus } from '../AccountGrowth';
import { ultSlowRatio, ultSlowDurationMs } from '../MatrixGrowth';
import * as GD from '../GameData';
import { save } from '../SaveData';
import {
    CHAIN, hex, mkLabel, mkNode, mkRect, mkSprite, setOpacity, uiHex, UI,
} from '../UIKit';
import { audioMgr } from '../AudioMgr';
import type { BladeWave, Boss, Monster, MobProjectile } from './battleTypes';

/**
 * 刀光与弹幕层：普攻/技能刀光的发射与飞行、穿透与回响、冰霜减速、灼土、
 * 待发弹队列，以及射手弹丸的对象池与命中判定。
 *
 * 状态仍由 Battle 持有（刀光数组、节点池、霜面 Graphics 等），
 * 这里只放行为，通过 host 读写，因此外部引用无需改动。
 */
export interface BattleProjectileHost {
    W: number; H: number;
    clock: number;
    ended: boolean;
    difficulty: number;
    atkScale(): number;
    accountAttackMult(): number;
    runStatLevels: Record<string, number>;
    petBuff: any;
    weaponSkillTimer: Record<'ult' | 'rage', number>;
    player: { x: number; y: number };
    cam: Node;
    // 目标与可见性
    monsters: Monster[];
    bosses: Boss[];
    hasVisibleTarget(): boolean;
    isMonsterVisible(...args: any[]): any;
    isBossVisible(...args: any[]): any;
    // 伤害与结算
    cardLvOf(key: string): number;
    itemLvOf(key: string): number;
    damageMonsterAt(...args: any[]): any;
    damageBossAt(...args: any[]): any;
    critDamageNow(): number;
    critBossDamageNow(): number;
    registerKill(...args: any[]): any;
    rewardRunKills(...args: any[]): any;
    checkDeath(): void;
    hurtPlayer(...args: any[]): any;
    contactInvulnUntil: number;
    // 表现
    spawnFloat(...args: any[]): any;
    spawnShock(...args: any[]): any;
    skillPulse: number;
    skillShotOrigin(...args: any[]): any;
    skillShotFlight(...args: any[]): any;
    ultSpriteAngle(...args: any[]): any;
    sf(key: string): SpriteFrame | null;
    fxMat: Material | null;
    ceilingY(): number;
    // 刀光与弹丸状态
    waveLayer: Node;
    wavePool: { node: Node; sprite: Sprite }[];
    bladeWaves: BladeWave[];
    pendingShots: any[];
    scorches: any[];
    frostG: Graphics | null;
    projectileLayer: Node;
    projectilePool: Node[];
    projectiles: MobProjectile[];
}

export class BattleProjectile {
    private host: BattleProjectileHost;

    constructor(host: BattleProjectileHost) {
        this.host = host;
    }

    fireBaseWave(): void {
        // 标准线内没有可攻击目标时，不生成新一轮普攻刀光。
        if (!this.host.hasVisibleTarget()) return;
        // 暴击率 = 爆发「毁灭·暴击」+ 处决刃 + 基础特训爆率
        const critRate = Math.min(0.95, this.host.cardLvOf('crit') * 0.03 + this.host.itemLvOf('edge') * 0.08
            + accountCritRateBonus(this.host.runStatLevels.critRate || 0)
            + this.host.petBuff.critRateAdd);
        const isCrit = critRate > 0 && Math.random() < critRate;
        // 刀光道数：基础 2 道 + 裂空卡 + 万刃齐射卡
        const count = Math.max(1, 2 + this.host.cardLvOf('blades') + this.host.cardLvOf('volley'));
        const dmg = isCrit ? this.host.critDamageNow() : BLADE_HIT_DAMAGE * this.host.accountAttackMult();
        const bossDmg = isCrit ? this.host.critBossDamageNow() : BLADE_HIT_DAMAGE * this.host.accountAttackMult();
        let startDelay = 0;
        for (const p of this.host.pendingShots) startDelay = Math.max(startDelay, p.delay + 20);
        // 同轮齐射共用同一个 claimed 集合实例，保证每道刀光优先锁不同目标
        const claimed = new Set<Monster | Boss>();
        for (let i = 0; i < count; i++) {
            // 出刀时再各自锁怪取角（aimAngleForShot），这里只排队
            this.host.pendingShots.push({
                delay: startDelay,
                damage: dmg, bossDamage: bossDmg, lane: 0,
                shotIdx: i, claimed,
            });
        }
    }

    // 出刀瞬间各自独立选怪：小怪+首领按距离排序，优先未在本轮被锁定的目标，不够才重复
    aimAngleForShot(shot: {
        claimed: Set<Monster | Boss>; shotIdx: number;
    }, origin?: { x: number; y: number }): number {
        const cx = origin?.x ?? this.host.player.x;
        const originY = origin?.y ?? this.host.player.y + 70;
        const list: (Monster | Boss)[] = [];
        // 所有攻击共用可攻击标准线：线上方或入场保护中的敌人不会被选中。
        for (const m of this.host.monsters) {
            if (!m.spawning && this.host.isMonsterVisible(m)) list.push(m);
        }
        for (const b of this.host.bosses) {
            if (!b.spawning && this.host.isBossVisible(b)) list.push(b);
        }
        if (!list.length) return Math.PI / 2;
        // 排序参考点固定为「人物出刀点」到目标的距离，而不是刀光当前位置
        list.sort((a, b) => ((a.x - cx) ** 2 + (a.y - originY) ** 2)
            - ((b.x - cx) ** 2 + (b.y - originY) ** 2));
        // 优先本轮还没锁过的最近目标；本轮目标已锁满时按序号回绕取第 k 个
        const k = shot.claimed.size;
        const target = list.find(t => !shot.claimed.has(t)) || list[k % list.length];
        // 目标不够、多道刀光锁到同一只怪时，仅做小幅错开（±12°），避免完全重叠
        const duplicated = shot.claimed.has(target);
        shot.claimed.add(target);
        const dx = target.x - cx, dy = target.y - originY;
        let angle = Math.abs(dx) + Math.abs(dy) > 1 ? Math.atan2(dy, dx) : Math.PI / 2;
        if (duplicated) angle += (shot.shotIdx % 2 === 0 ? 1 : -1) * (12 * Math.PI / 180);
        return angle;
    }

    // 发射一道刀光：普通攻击、圣剑、战意共用同一飞行、命中与回收链路
    fireWave(angle: number, damage: number, pierce: number, bossDamage: number, speedBonus: number,
        lane = 0, opts: { skill?: 'ult' | 'rage'; origin?: { x: number; y: number } } = {}): boolean {
        // 最终发射门槛：标准线内无可攻击目标时，普攻与武器技能都不空放。
        if (!this.host.hasVisibleTarget()) return false;
        const skill = opts.skill;
        this.host.skillPulse = 1;
        if (!Number.isFinite(angle)) angle = Math.PI / 2;
        // 达到上限时优先回收普通刀光；全是技能波时才回收最老的一道。
        while (this.host.bladeWaves.length >= WAVE_ACTIVE_MAX) {
            let removeAt = this.host.bladeWaves.findIndex(w => !w.skill);
            if (removeAt < 0) removeAt = 0;
            const [removed] = this.host.bladeWaves.splice(removeAt, 1);
            if (!removed) break;
            this.releaseWave(removed);
        }
        // 优先复用飞行体池节点；普通刀光与两把武器技能分别使用自己的贴图
        const pooled = this.host.wavePool.pop();
        let node: Node;
        let sp: Sprite;
        const skin = save.skins.selected;
        const skillFx = skill === 'ult' ? 'ultimate' : 'rage';
        const waveSf = skill
            ? (this.host.sf(`fx/${skin}_${skillFx}`) || this.host.sf(`fx/default_${skillFx}`))
            : this.host.sf(`fx/${skin}_slash`);
        if (pooled) {
            node = pooled.node;
            sp = pooled.sprite;
            node.active = true;
            node.setScale(1, 1, 1);
            sp.enabled = true;
            sp.spriteFrame = waveSf;
        } else {
            node = mkNode(this.host.waveLayer, skill ? 'SkillWave' : 'Wave');
            sp = mkSprite(node, waveSf, 0, 0, WEAPON_LEN, WEAPON_LEN);
            if (this.host.fxMat) sp.customMaterial = this.host.fxMat;
        }
        // 宽度卡只放大人物刀光；技能保持自身素材的原有尺寸比例。
        const fxScale = (skill === 'ult' ? ULT_WAVE_SCALE : skill === 'rage' ? RAGE_WAVE_SCALE : 1)
            * GD.skinWeaponLength(skin);
        const wScale = (skill ? 1 : 1 + this.host.cardLvOf('width') * 0.12) * fxScale;
        node.setScale(wScale, wScale, 1);
        // 锚点：0.5=图案中心，旋转与缩放都绕该点；非 0.5 时按比例偏移贴图
        const anchorShiftY = (0.5 - WEAPON_ANCHOR_Y) * WEAPON_LEN * fxScale;
        if (sp.node) sp.node.setPosition(0, anchorShiftY, 0);
        sp.enabled = true;
        sp.color = hex('#FFFFFF', 255);
        const origin = opts.origin || this.host.skillShotOrigin(angle);
        const x = origin.x - Math.sin(angle) * lane;
        const y = origin.y + Math.cos(angle) * lane;
        node.setPosition(x, y, 0);
        const { speed, life } = this.host.skillShotFlight(speedBonus);
        this.host.bladeWaves.push({
            node, sprite: sp, x, y,
            vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
            angle, life,
            pierce, bossDamage,
            prevX: x, prevY: y,
            damage, hitMonsters: new Set(), hitBosses: new Set(),
            bounces: this.host.cardLvOf('frostBounce'),
            lastHitSlowed: false,
            skill,
        });
        return true;
    }

    // 点到线段的最短距离平方：刀波按飞行轨迹扫掠判定，而不是只看当前帧位置
    private static segDist2(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
        const dx = x2 - x1, dy = y2 - y1;
        const len2 = dx * dx + dy * dy;
        let t = len2 > 0 ? ((px - x1) * dx + (py - y1) * dy) / len2 : 0;
        t = Math.max(0, Math.min(1, t));
        const cx = x1 + dx * t, cy = y1 + dy * t;
        return (px - cx) ** 2 + (py - cy) ** 2;
    }

    updateBladeWaves(dtMs: number): void {
        let killed = 0, bossKilled = 0;
        const margin = 300 * K;
        const minX = this.host.cam.x - this.host.W / 2 - margin;
        const maxX = this.host.cam.x + this.host.W / 2 + margin;
        const minY = this.host.cam.y - this.host.H / 2 - margin;
        const align = SKIN_SLASH_ALIGN[save.skins.selected] || SKIN_SLASH_ALIGN.default;
        for (let i = this.host.bladeWaves.length - 1; i >= 0; i--) {
            const w = this.host.bladeWaves[i];
            w.x += w.vx * dtMs / 1000;
            w.y += w.vy * dtMs / 1000;
            const slashOffset = w.skill ? 0 : align.offset * K;
            const drawX = w.x - Math.cos(w.angle) * slashOffset;
            const drawY = w.y - Math.sin(w.angle) * slashOffset;
            w.node.setPosition(drawX, drawY, 0);
            // 普通刀光使用弧口校准；圣剑素材有独立的固有朝向，战意沿用旋转方向。
            w.node.angle = w.skill === 'ult'
                ? Math.atan2(w.vy, w.vx) * 180 / Math.PI - 90 + this.host.ultSpriteAngle()
                : (w.angle - align.rotation + Math.PI) * 180 / Math.PI;
            w.life -= dtMs;
            // 判定半径与刀光视觉同步：宽度卡与皮肤刀长一起放大，避免「刀光扫过却不掉血」。
            // 技能刀光保持自身素材尺寸，不吃宽度卡。
            const hitWidthMult = w.skill
                ? 1
                : (1 + this.host.cardLvOf('width') * 0.12) * GD.skinWeaponLength(save.skins.selected);
            // 命中判定：用逻辑位置的上一帧→当前帧扫掠，同时覆盖脚底与身体中心两个圆心
            for (let j = this.host.monsters.length - 1; j >= 0 && w.life > 0 && w.pierce > 0; j--) {
                const m = this.host.monsters[j];
                if (w.hitMonsters.has(m) || m.spawning) continue;
                if (!this.host.isMonsterVisible(m)) continue;
                const bodyY = m.y + m.size * 0.24;
                const hitR2 = ((28 * K + m.size * 0.12) * hitWidthMult) ** 2;
                const d = Math.min(
                    BattleProjectile.segDist2(m.x, m.y, w.prevX, w.prevY, w.x, w.y),
                    BattleProjectile.segDist2(m.x, bodyY, w.prevX, w.prevY, w.x, w.y),
                );
                if (d <= hitR2) {
                    const hitIndex = w.hitMonsters.size + w.hitBosses.size;
                    w.hitMonsters.add(m);
                    if (this.host.clock < m.slowUntil) w.lastHitSlowed = true;
                    this.tryChillMonster(m);
                    if (w.skill === 'ult') this.applyUltSlow(m);
                    killed += this.host.damageMonsterAt(j, w.damage * this.pierceHitScale(hitIndex), !!w.skill);
                    w.pierce--;
                    // 穿透耗尽后只停止造成伤害，刀光继续飞完剩余射程，保证高攻速下能看清多道
                    if (w.pierce <= 0) w.pierce = 0;
                    // 批次 1 命中后处理：圣剑减冷却 / 千刃折返 / 静电附着；折返时本轮扫描结束
                    if (this.onWaveHitMonster(w, m)) break;
                }
            }
            for (let j = this.host.bosses.length - 1; j >= 0 && w.life > 0 && w.pierce > 0; j--) {
                const b = this.host.bosses[j];
                if (w.hitBosses.has(b) || b.spawning) continue;
                if (!this.host.isBossVisible(b)) continue;
                if (BattleProjectile.segDist2(b.x, b.y, w.prevX, w.prevY, w.x, w.y) <= (46 * K * hitWidthMult) ** 2) {
                    const hitIndex = w.hitMonsters.size + w.hitBosses.size;
                    w.hitBosses.add(b);
                    if (this.host.clock < b.slowUntil) w.lastHitSlowed = true;
                    this.tryChillBoss(b);
                    if (w.skill === 'ult') this.applyUltSlow(b);
                    bossKilled += this.host.damageBossAt(j, w.bossDamage * this.pierceHitScale(hitIndex), !!w.skill);
                    // 命中首领同样消耗穿透，与小怪分支一致；否则穿透卡在 BOSS 身上会白嫖
                    w.pierce--;
                    if (w.pierce <= 0) w.pierce = 0;
                    if (this.onWaveHitBoss(w, b)) break;
                }
            }
            // 刀光可以打掉射手弹丸：弹丸体积小，拦截不消耗穿透
            for (let k = this.host.projectiles.length - 1; k >= 0 && w.life > 0; k--) {
                const p = this.host.projectiles[k];
                if (BattleProjectile.segDist2(p.x, p.y, w.prevX, w.prevY, w.x, w.y) <= (PROJ_HIT_R * K) ** 2) {
                    this.releaseProjectile(k);
                }
            }
            // 电弧跃迁：命中减速目标且穿透耗尽后，掉头飞向一个未命中的目标，只触发一次；
            // 静电引燃解锁后不再要求目标处于减速状态。
            const igniteLv = this.host.cardLvOf('staticIgnite');
            if (w.pierce <= 0 && w.bounces > 0 && (w.lastHitSlowed || igniteLv > 0) && w.life > 0) {
                const t = this.bounceTargetFor(w);
                if (t) {
                    const ang = Math.atan2(t.y - w.y, t.x - w.x);
                    const spd = Math.hypot(w.vx, w.vy) || 900 * K;
                    w.angle = ang;
                    w.vx = Math.cos(ang) * spd;
                    w.vy = Math.sin(ang) * spd;
                    w.pierce = 1;
                    w.life = Math.max(w.life, 350);
                    // 静电引燃：每次弹射后刀光伤害 +10%/级
                    if (igniteLv > 0) {
                        const k = 1 + igniteLv * 0.1;
                        w.damage *= k;
                        w.bossDamage *= k;
                    }
                    w.bounced = true;
                }
                w.bounces--;
                w.lastHitSlowed = false;
            }
            w.prevX = w.x;
            w.prevY = w.y;
            if (w.life <= 0 || w.x < minX || w.x > maxX || w.y < minY || w.y > this.host.ceilingY()) {
                this.releaseWave(w);
                this.host.bladeWaves.splice(i, 1);
            }
        }
        if (killed + bossKilled > 0) {
            this.host.registerKill(killed + bossKilled);
            this.host.rewardRunKills(killed, bossKilled);
            this.host.checkDeath();
        }
    }

    // ===== 批次 1 刀光钩子：未拿到对应卡时全部直接短路 =====
    // 圣剑·连射：普攻（非技能刀光）每次命中扣 0.1s/级 圣剑冷却
    onBladeHitWeaponSkill(): void {
        const lv = this.host.cardLvOf('holySwordCd');
        if (lv <= 0) return;
        this.host.weaponSkillTimer.ult = Math.max(0, this.host.weaponSkillTimer.ult - lv * 100);
    }

    // 静电附着：弹射命中时按概率挂 35% 减速（复用已有的技能减速字段，不新增状态）
    tryStaticCling(target: Monster | Boss): void {
        const lv = this.host.cardLvOf('staticCling');
        if (lv <= 0) return;
        if (this.host.clock < target.ultSlowUntil) return;
        if (Math.random() >= 0.15 + lv * 0.1) return;
        target.ultSlowRatio = 0.35;
        target.ultSlowUntil = this.host.clock + 1500;
    }

    // 千刃·回响：普通刀光首次命中时按概率原路折返，回程伤害减半，每道只折返一次。
    // 返回 true 表示本帧已经反向，外层扫描需要立即停止。
    tryEchoWave(w: BladeWave): boolean {
        if (w.skill || w.echoed) return false;
        const lv = this.host.cardLvOf('bladeEcho');
        if (lv <= 0) return false;
        if (Math.random() >= 0.05 + lv * 0.2) return false;
        w.echoed = true;
        w.angle += Math.PI;
        w.vx = -w.vx;
        w.vy = -w.vy;
        w.damage *= 0.5;
        w.bossDamage *= 0.5;
        w.pierce = 1;
        w.hitMonsters.clear();
        w.hitBosses.clear();
        w.life = Math.max(w.life, 420);
        this.host.spawnFloat('回响', w.x, w.y + 20, '#FFD37A', 1, 520);
        return true;
    }

    onWaveHitMonster(w: BladeWave, m: Monster): boolean {
        if (!w.skill) this.onBladeHitWeaponSkill();
        if (w.bounced) this.tryStaticCling(m);
        return this.tryEchoWave(w);
    }

    onWaveHitBoss(w: BladeWave, b: Boss): boolean {
        if (!w.skill) this.onBladeHitWeaponSkill();
        if (w.bounced) this.tryStaticCling(b);
        return this.tryEchoWave(w);
    }

    // 审判·天穹的焦土：2 秒内每 0.5 秒对范围内小怪结算一次，用现有冲击波做轻表现。
    addScorch(x: number, y: number, damage: number, durationMs: number): void {
        this.host.scorches.push({ x, y, until: this.host.clock + durationMs, nextTickAt: this.host.clock + 500, damage });
        this.host.spawnShock(x, y, 110 * K, '#FF8A2B', 320);
    }

    updateScorches(): void {
        if (this.host.scorches.length === 0) return;
        const r2 = (120 * K) ** 2;
        for (let i = this.host.scorches.length - 1; i >= 0; i--) {
            const s = this.host.scorches[i];
            if (this.host.clock >= s.until) { this.host.scorches.splice(i, 1); continue; }
            if (this.host.clock < s.nextTickAt) continue;
            s.nextTickAt = this.host.clock + 500;
            this.host.spawnShock(s.x, s.y, 80 * K, '#FF7A3C', 220);
            for (let j = this.host.monsters.length - 1; j >= 0; j--) {
                const m = this.host.monsters[j];
                const dx = m.x - s.x, dy = m.y - s.y;
                if (dx * dx + dy * dy > r2) continue;
                this.host.damageMonsterAt(j, s.damage, true);
            }
        }
    }

    // 弹射目标：未命中的可见小怪/首领里取最近的一只
    bounceTargetFor(w: BladeWave): { x: number; y: number } | null {
        let best: { x: number; y: number } | null = null;
        let bestD = Infinity;
        for (const m of this.host.monsters) {
            if (w.hitMonsters.has(m) || m.spawning || !this.host.isMonsterVisible(m)) continue;
            const d = (m.x - w.x) ** 2 + (m.y - w.y) ** 2;
            if (d < bestD) { bestD = d; best = { x: m.x, y: m.y }; }
        }
        for (const b of this.host.bosses) {
            if (w.hitBosses.has(b) || b.spawning || !this.host.isBossVisible(b)) continue;
            const d = (b.x - w.x) ** 2 + (b.y - w.y) ** 2;
            if (d < bestD) { bestD = d; best = { x: b.x, y: b.y }; }
        }
        return best;
    }

    // 贯穿衰减：只有投入「破甲·穿透」后才出现，后续命中每层 -12%；
    // 拿到专属「贯穿斩」后不再衰减
    pierceHitScale(hitIndex: number): number {
        if (hitIndex <= 0) return 1;
        if (this.host.cardLvOf('pierceMastery') > 0) return 1;
        if (this.host.cardLvOf('pierce') <= 0) return 1;
        return Math.pow(0.88, hitIndex);
    }

    // 刀光回收：隐藏节点并放回池，池满才销毁
    releaseWave(w: BladeWave): void {
        w.node.active = false;
        if (this.host.wavePool.length < WAVE_ACTIVE_MAX) {
            this.host.wavePool.push({ node: w.node, sprite: w.sprite });
        } else {
            w.node.destroy();
        }
    }

    // 刀光链：待发射队列出刀时逐道取角
    updatePendingShots(dtMs: number): void {
        for (let i = 0; i < this.host.pendingShots.length; i++) {
            const s = this.host.pendingShots[i];
            s.delay -= dtMs;
            if (s.delay <= 0) {
                // 每道刀光出刀瞬间各自锁最近的、本轮未锁定的怪，按目标方向发射
                const angle = this.aimAngleForShot(s);
                const fired = this.fireWave(angle, s.damage, 1 + this.host.cardLvOf('pierce'), s.bossDamage, 0, s.lane);
                if (fired) audioMgr.play('slash', 0.5, 45);
                this.host.pendingShots.splice(i, 1);
                i--;
            }
        }
    }

    // ===== 霜附·减速：命中几率触发，目标减速 50%（基础几率由局内卡决定，霜牙宠物额外加几率）=====
    rollChill(): boolean {
        const lv = this.host.cardLvOf('slow');
        const base = lv > 0 ? Math.min(0.7, 0.25 + 0.15 * (lv - 1)) : 0;
        const chance = Math.min(0.85, base + this.host.petBuff.slowChance);
        if (chance <= 0) return false;
        return Math.random() < chance;
    }

    tryChillMonster(m: Monster): void {
        if (m.spawning) return;
        if (!this.rollChill()) return;
        // 新触发才重新淡入，叠加触发只刷新时间
        if (this.host.clock >= m.slowUntil) m.frostAt = this.host.clock;
        // 普通怪 2 秒，精英/首领档 1 秒
        m.slowUntil = Math.max(m.slowUntil, this.host.clock + (m.tier === 'normal' ? 2000 : 1000));
    }

    tryChillBoss(b: Boss): void {
        if (b.spawning) return;
        if (!this.rollChill()) return;
        if (this.host.clock >= b.slowUntil) b.frostAt = this.host.clock;
        b.slowUntil = Math.max(b.slowUntil, this.host.clock + 1000);
    }

    // 大招矩阵减速：比例与持续时间分别由「减速」「时长」等级决定。
    applyUltSlow(m: Monster | Boss): void {
        const ratio = ultSlowRatio(save.matrixLevels.ult.slow || 0);
        const duration = ultSlowDurationMs(save.matrixLevels.ult.duration || 0);
        if (ratio <= 0 || duration <= 0 || m.spawning) return;
        if (this.host.clock >= m.slowUntil && this.host.clock >= m.ultSlowUntil) m.frostAt = this.host.clock;
        m.ultSlowRatio = ratio;
        m.ultSlowUntil = Math.max(m.ultSlowUntil, this.host.clock + duration);
    }

    mobMoveScale(m: Monster | Boss): number {
        const chill = this.host.clock < m.slowUntil ? SLOW_RATIO : 1;
        const ult = this.host.clock < m.ultSlowUntil ? 1 - Math.max(0, Math.min(0.6, m.ultSlowRatio)) : 1;
        return Math.min(chill, ult);
    }

    // 脚底霜面：整层一个 Graphics，每帧按被减速目标重绘，不产生独立节点
    drawChillGround(): void {
        const g = this.host.frostG;
        if (!g) return;
        g.clear();
        for (const m of this.host.monsters) this.paintFrost(g, m.x, m.y, m.artSize, m.slowUntil, m.frostAt);
        for (const b of this.host.bosses) this.paintFrost(g, b.x, b.y, b.size, b.slowUntil, b.frostAt);
    }

    paintFrost(g: Graphics, x: number, y: number, size: number, until: number, at: number): void {
        const remain = until - this.host.clock;
        if (at <= 0 || remain <= -260) return;
        const fadeIn = Math.min(1, Math.max(0, (this.host.clock - at) / 150));
        const fadeOut = remain > 0 ? 1 : Math.max(0, 1 + remain / 260);
        const a = fadeIn * fadeOut;
        if (a <= 0.01) return;
        const rx = Math.max(14, size * 0.32), ry = Math.max(5, size * 0.12);
        // 扁圆浅蓝白霜面，低透明度，不发光
        g.fillColor = hex('#9FDFFF', Math.round(30 * a));
        g.ellipse(x, y + 1, rx, ry);
        g.fill();
        g.fillColor = hex('#EAF9FF', Math.round(38 * a));
        g.ellipse(x, y + 1, rx * 0.66, ry * 0.66);
        g.fill();
        g.fillColor = hex('#FFFFFF', Math.round(70 * a));
        g.circle(x - rx * 0.55, y + 1.5, 1.8);
        g.fill();
        g.circle(x + rx * 0.5, y + 2.5, 1.5);
        g.fill();
    }

    makeProjectileNode(): Node {
        const n = mkNode(this.host.projectileLayer, 'Proj');
        const g = n.addComponent(Graphics);
        g.fillColor = hex('#B8FFD0', 235);
        g.circle(0, 0, 7 * K);
        g.fill();
        g.strokeColor = hex('#2E7A4A', 230);
        g.lineWidth = 2.5;
        g.circle(0, 0, 9.5 * K);
        g.stroke();
        return n;
    }

    fireProjectile(m: Monster): void {
        if (this.host.projectiles.length >= PROJ_HARD_CAP) return;
        const node = this.host.projectilePool.pop() || this.makeProjectileNode();
        node.active = true;
        const sx = m.x;
        const sy = m.y + m.size * 0.24;
        const tx = this.host.player.x;
        const ty = this.host.player.y + 40 * K;
        const dx = tx - sx, dy = ty - sy;
        const len = Math.max(1, Math.hypot(dx, dy));
        // 伤害沿用现有接触伤害公式：基础攻击 × 难度攻击倍率，命中后受 500ms 无敌间隔限制
        const baseAtk = 5 + Math.min(10, Math.floor(this.host.difficulty / 4));
        const dmg = Math.round(baseAtk * this.host.atkScale());
        const p: MobProjectile = {
            node, x: sx, y: sy,
            vx: dx / len * PROJ_SPEED * K,
            vy: dy / len * PROJ_SPEED * K,
            dmg,
        };
        node.setPosition(sx, sy, 0);
        this.host.projectiles.push(p);
    }

    releaseProjectile(index: number): void {
        const p = this.host.projectiles[index];
        if (!p) return;
        this.host.projectiles.splice(index, 1);
        p.node.active = false;
        if (this.host.projectilePool.length < PROJ_HARD_CAP) this.host.projectilePool.push(p.node);
        else p.node.destroy();
    }

    updateProjectiles(dtMs: number): void {
        const hitR2 = (PROJ_HIT_R * K) ** 2;
        for (let i = this.host.projectiles.length - 1; i >= 0; i--) {
            const p = this.host.projectiles[i];
            p.x += p.vx * dtMs / 1000;
            p.y += p.vy * dtMs / 1000;
            p.node.setPosition(p.x, p.y, 0);
            const dx = p.x - this.host.player.x;
            const dy = p.y - (this.host.player.y + 40 * K);
            if (dx * dx + dy * dy <= hitR2) {
                if (this.host.clock >= this.host.contactInvulnUntil) this.host.hurtPlayer(p.dmg);
                this.releaseProjectile(i);
                if (this.host.ended) return;
                continue;
            }
            if (p.y < -this.host.H / 2 - 60 || p.y > this.host.ceilingY() || p.x < -this.host.W / 2 - 60 || p.x > this.host.W / 2 + 60) {
                this.releaseProjectile(i);
            }
        }
    }
}
