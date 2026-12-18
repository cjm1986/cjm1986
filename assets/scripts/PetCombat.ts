import { Graphics, Label, Material, Node, Sprite, SpriteFrame } from 'cc';
import { Mask } from 'cc';
import { getPetLevel } from './SaveData';
import {
    PetCombatDef, PetCombatStats, PetSkillProfile,
    petCombatDef, petCombatStats, petDefinition, petSkillProfile,
} from './Pets';
import { hex, mkLabel, mkNode, mkSigil, mkSprite, setOpacity, tap } from './UIKit';

// Battle 把怪物/BOSS 的结构收敛成宠物系统需要的最小目标接口。
export interface PetTarget {
    x: number;
    y: number;
    hp: number;
    maxHp?: number;
    size: number;
    spawning?: boolean;
    dungeonExecution?: boolean;
}

export interface PetDamageResult {
    killed: boolean;
    boss: boolean;
}

export interface PetCombatHost {
    readonly clock: number;
    readonly playerX: number;
    readonly playerY: number;
    playerMaxHP(): number;
    playerDamageMult(): number;
    petTargets(): PetTarget[];
    damagePetTarget(target: PetTarget, rawDamage: number): PetDamageResult;
    slowPetTarget(target: PetTarget, durationMs: number): void;
    stunPetTarget(target: PetTarget, durationMs: number): void;
    healPlayerByPet(percent: number): number;
    grantPetGold(level: number): number;
    recordPetKills(normal: number, boss: number): void;
    petFloat(text: string, x: number, y: number, color: string, scale?: number): void;
    onPetAliveChanged(): void;
    isBattleEnded(): boolean;
    petFxMaterial(): Material | null;
    // 副本机关提供的攻速倍率（如兽王战鼓的兽血效果），默认 1
    petHasteMult(): number;
    // 批次 1 宠物卡（兽群·号令 / 狂化 / 共生）；未拿到对应卡时返回 0
    petCardMods(): {
        atkPct: number; hastePct: number; critRate: number; critDamage: number;
        healPct: number; burstPct: number;
    };
    // 兽群·共生：宠物阵亡自爆，对周围敌人结算一次范围伤害
    petDeathBurst(x: number, y: number): void;
    // 局内宠物在圣剑/战意按钮左右上角的世界坐标站位（下标 0～3）
    petHudSlotPosition(index: number): { x: number; y: number };
    // 点击局内宠物头像查看只读描述；不参与战斗指令。
    showPetInfo(key: string): void;
}

interface PetState {
    def: PetCombatDef;
    stats: PetCombatStats;
    root: Node;
    sprite: Sprite;
    bar: Graphics;
    reviveLabel: Label;
    x: number;
    y: number;
    ox: number;
    oy: number;
    hp: number;
    maxHp: number;
    // 生命比例（0..1）：玩家生命在局内成长后按比例同步到新上限，避免开局快照固定
    hpRatio: number;
    alive: boolean;
    respawnAt: number;
    attackMs: number;
    nextSkillAt: number;
    hasteUntil: number;
    lunge: number;
    hitUntil: number;
}

interface PetProjectile {
    node: Node;
    g: Graphics;
    x: number;
    y: number;
    target: PetTarget;
    speed: number;
    damage: number;
    color: string;
    accent: string;
    shape: PetSkillProfile['shot'];
    radius: number;
}

interface PetStrike {
    born: number;
    start: number;
    at: number;
    x: number;
    y: number;
    radius: number;
    damage: number;
    color: string;
    profile: PetSkillProfile;
    source: PetState | null;
    node: Node;
    g: Graphics;
}

interface PetDot {
    target: PetTarget;
    kind: 'burn' | 'poison' | 'bleed';
    color: string;
    damagePerTick: number;
    until: number;
    nextTickAt: number;
}

interface PetShock {
    node: Node;
    g: Graphics;
    r: number;
    maxR: number;
    life: number;
    maxLife: number;
    color: string;
    quake: boolean;
    seed: number;
}

interface PetBolt {
    node: Node;
    g: Graphics;
    paths: { x: number; y: number }[][];
    life: number;
    maxLife: number;
    color: string;
}

interface PetFlash {
    node: Node;
    sprite: Sprite;
    life: number;
    maxLife: number;
    size: number;
    grow: number;
    spin: number;
}

interface PetParticle {
    x: number;
    y: number;
    vx: number;
    vy: number;
    gravity: number;
    size: number;
    life: number;
    maxLife: number;
    color: string;
    shape: 'shard' | 'spark' | 'dust';
}

const REVIVE_MS = 20000;
const PET_AVATAR_D = 50;      // 局内宠物头像可视直径
const PET_AVATAR_RING = 28;   // 头像外框半径
const PET_HP_RING_R = 31.5;   // 环绕头像外框的血条半径
const PET_REVIVE_Y = -43;     // 复活倒计时相对头像中心的位置

// 灰炉/星火/雷耳的独立战斗切片。暂停、选卡和结束后 Battle 不再调用 update。
export class PetCombatManager {
    private layer: Node;
    private projectileLayer: Node;
    private fxLayer: Node;
    private states: PetState[] = [];
    private projectiles: PetProjectile[] = [];
    private strikes: PetStrike[] = [];
    private shocks: PetShock[] = [];
    private bolts: PetBolt[] = [];
    private dots: PetDot[] = [];
    private particles: PetParticle[] = [];
    private flashes: PetFlash[] = [];
    private particleG: Graphics | null = null;
    private castFlashes = new Map<string, number>();

    constructor(private host: PetCombatHost, parent: Node,
        private assets: Record<string, SpriteFrame>) {
        this.layer = mkNode(parent, 'Pets');
        this.projectileLayer = mkNode(parent, 'PetProjectiles');
        this.fxLayer = mkNode(parent, 'PetFx');
    }

    start(slotKeys: (string | null)[]): void {
        this.clear();
        const activeDefs = (slotKeys.filter(Boolean) as string[])
            .filter(key => getPetLevel(key) > 0 && !!petDefinition(key))
            .slice(0, 4)
            .map(key => ({ pet: petDefinition(key)!, def: petCombatDef(key)! }));
        activeDefs.forEach(({ pet, def }, index) => {
            const level = getPetLevel(def.key);
            const stats = petCombatStats(def.key, level)!;
            // 固定站位：圣剑与战意按钮的左右上角，不再跟随或冲刺
            const slot = this.host.petHudSlotPosition(index);
            const x = slot.x;
            const y = slot.y;
            const root = mkNode(this.layer, `Pet_${def.key}`, x, y, 76, 96);
            tap(root, () => this.host.showPetInfo(def.key), false);
            // 圆形外框：暗底 + 宠物主题色内圈；外圈血条由 PetHpRing 动态绘制
            const frame = mkNode(root, 'PetFrame', 0, 0, 76, 76);
            const fg = frame.addComponent(Graphics);
            fg.fillColor = hex('#0C0A0A', 226);
            fg.circle(0, 0, PET_AVATAR_RING + 2);
            fg.fill();
            fg.strokeColor = hex(pet.color, 220);
            fg.lineWidth = 2;
            fg.circle(0, 0, PET_AVATAR_RING - 1.5);
            fg.stroke();
            // 只显示宠物头像：圆形遮罩裁切，不再使用战斗立绘
            const portraitNode = mkNode(root, 'PetPortrait', 0, 0, PET_AVATAR_D, PET_AVATAR_D);
            const mask = portraitNode.addComponent(Mask);
            mask.type = Mask.Type.GRAPHICS_ELLIPSE;
            const artNode = mkNode(portraitNode, 'PortraitArt', 0, 0, PET_AVATAR_D, PET_AVATAR_D);
            const portraitSf = this.assets[`pet/${def.key}`] || null;
            let sprite: Sprite;
            if (portraitSf) {
                sprite = mkSprite(artNode, portraitSf, 0, 0, PET_AVATAR_D, PET_AVATAR_D);
            } else {
                sprite = mkSprite(artNode, null, 0, 0, PET_AVATAR_D, PET_AVATAR_D);
                mkSigil(artNode, pet.sigil, 0, 0, 34, pet.color, 245);
            }
            const barNode = mkNode(root, 'PetHpRing', 0, 0, 76, 76);
            const bar = barNode.addComponent(Graphics);
            const reviveLabel = mkLabel(root, '', 13, '#F2D38B', 0, PET_REVIVE_Y, 92, 18,
                { bold: true, wrap: false, outline: true });
            const maxHp = Math.max(1, Math.round(this.host.playerMaxHP() * stats.hpPct));
            this.states.push({
                def, stats, root, sprite, bar, reviveLabel,
                x, y, ox: 0, oy: 0, hp: maxHp, maxHp, hpRatio: 1, alive: true, respawnAt: 0,
                attackMs: 0, nextSkillAt: this.host.clock + 4500 + index * 700,
                hasteUntil: 0, lunge: 0, hitUntil: 0,
            });
            reviveLabel.node.active = false;
            this.drawHpBar(this.states[this.states.length - 1]);
        });
        // Battle 构造函数还会创建技能/宝箱层；开局后把宠物三层提到世界节点顶部。
        for (const root of [this.layer, this.projectileLayer, this.fxLayer]) {
            const parent = root.parent;
            if (parent) root.setSiblingIndex(parent.children.length - 1);
        }
        this.host.onPetAliveChanged();
    }

    clear(): void {
        for (const root of [this.layer, this.projectileLayer, this.fxLayer]) {
            if (!root.isValid) continue;
            for (const child of root.children.slice()) child.destroy();
        }
        this.states = [];
        this.projectiles = [];
        this.strikes = [];
        this.shocks = [];
        this.bolts = [];
        this.dots = [];
        this.particles = [];
        this.flashes = [];
        this.particleG = null;
        this.castFlashes.clear();
    }

    alive(key: string): boolean {
        const s = this.states.find(pet => pet.def.key === key);
        return s ? s.alive : true;
    }

    // 普通接触伤害由存活宠物分摊；返回实际被宠物吸收的数量，溢出仍由玩家承担。
    absorbPlayerDamage(raw: number): number {
        const alive = this.states.filter(s => s.alive && s.hp > 0);
        if (alive.length === 0 || !(raw > 0)) return 0;
        const requested = Math.max(1, Math.round(raw * 0.35));
        let pool = requested;
        const weights = alive.map(s => petDefinition(s.def.key)?.type === 'defense' ? 3 : 1);
        const totalWeight = weights.reduce((a, b) => a + b, 0);
        let absorbed = 0;
        alive.forEach((s, i) => {
            if (pool <= 0) return;
            const desired = Math.max(1, Math.round(requested * weights[i] / totalWeight));
            // 减伤只减少宠物自身生命消耗；能承接多少玩家伤害仍受剩余生命上限约束。
            const capacity = s.hp / Math.max(0.05, 1 - s.stats.reduction);
            const share = Math.max(0, Math.min(pool, desired, capacity));
            if (share <= 0) return;
            pool -= share;
            const dealt = share * (1 - s.stats.reduction);
            s.hp = Math.max(0, s.hp - dealt);
            s.hpRatio = s.hp / Math.max(1, s.maxHp);
            absorbed += share;
            s.hitUntil = this.host.clock + 180;
            this.host.petFloat(`-${Math.round(dealt)}`, s.x, s.y + 62, '#FF9E8C', 0.75);
            if (s.hp <= 0) this.killPet(s);
        });
        return absorbed;
    }

    // 玩家生命在局内会持续成长（升级/生命卡/特训）：宠物按比例同步到新上限，
    // 而不是固定成开局快照，否则宠物血量永远停在第一秒。
    private syncMaxHp(): void {
        const hostMax = Math.max(1, this.host.playerMaxHP());
        for (const s of this.states) {
            const next = Math.max(1, Math.round(hostMax * s.stats.hpPct));
            if (next === s.maxHp) continue;
            const ratio = Math.max(0, Math.min(1, s.hpRatio));
            s.maxHp = next;
            if (s.alive) s.hp = Math.max(1, Math.min(next, Math.round(next * ratio)));
            this.drawHpBar(s);
        }
    }

    update(dtMs: number): void {
        if (this.host.isBattleEnded()) return;
        const dt = Math.min(50, Math.max(0, dtMs));
        this.syncMaxHp();
        const targets = this.host.petTargets();
        for (const s of this.states) {
            if (!s.root.isValid) continue;
            if (!s.alive) {
                const left = Math.max(0, s.respawnAt - this.host.clock);
                s.reviveLabel.string = `复活 ${Math.ceil(left / 1000)}s`;
                if (this.host.clock >= s.respawnAt) this.revivePet(s);
                continue;
            }
            s.sprite.color = this.host.clock < s.hitUntil
                ? hex('#FFC2B4', 255) : hex('#FFFFFF', 255);
            // 固定站位：不跟随移动、不左右翻转；仅保留攻击/施法时的轻微缩放反馈
            s.lunge = Math.max(0, s.lunge - dt);
            s.root.setPosition(s.x, s.y, 0);
            const castUntil = this.castFlashes.get(s.def.key) || 0;
            const casting = this.host.clock < castUntil;
            const castScale = casting ? 1 + Math.sin((castUntil - this.host.clock) / 420 * Math.PI) * 0.07 : 1;
            const attackScale = s.lunge > 0 ? 1 + Math.min(0.06, s.lunge / 140 * 0.05) : 1;
            const rootScale = castScale * attackScale;
            s.root.setScale(rootScale, rootScale, 1);
            const target = this.nearest(s.x, s.y, targets);
            if (target) {
                // 兽群·号令：攻速 +15%/级（除在累积时间上，数值越大出手越快）
                s.attackMs += dt * Math.max(1, this.host.petHasteMult())
                    / (1 + this.host.petCardMods().hastePct);
                if (s.attackMs >= s.stats.interval * 1000 / (this.host.clock < s.hasteUntil ? 1.25 : 1)) {
                    s.attackMs = 0;
                    this.fireNormal(s, target);
                }
                if (this.host.clock >= s.nextSkillAt) {
                    this.castSkill(s, target, targets);
                    s.nextSkillAt = this.host.clock + s.stats.skillCd * 1000;
                }
            } else {
                s.attackMs = 0;
            }
            this.drawHpBar(s);
        }
        this.updateProjectiles(dt);
        this.updateDots();
        this.updateStrikes();
        this.updateVisuals(dt);
        for (const [key, until] of this.castFlashes) {
            if (this.host.clock >= until) this.castFlashes.delete(key);
        }
    }

    // 结束后只更新已有视觉效果，不再索敌、攻击或产生新的战斗结算。
    updateVisuals(dtMs: number): void {
        const dt = Math.min(50, Math.max(0, dtMs));
        this.updateShocks(dt);
        this.updateBolts(dt);
        this.updateParticles(dt);
        this.updateFlashes(dt);
    }

    private nearest(x: number, y: number, targets: PetTarget[],
        excluded = new Set<PetTarget>(), maxDist = Infinity): PetTarget | null {
        let best: PetTarget | null = null;
        let bestD = maxDist * maxDist;
        for (const t of targets) {
            if (t.hp <= 0 || t.spawning || t.dungeonExecution || excluded.has(t)) continue;
            const d = (t.x - x) ** 2 + (t.y - y) ** 2;
            if (d <= bestD) { bestD = d; best = t; }
        }
        return best;
    }

    private rawAttack(s: PetState, mult: number): number {
        // 兽群·号令：宠物伤害 +10%/级（未拿到卡时为 0，不影响现有强度）
        return Math.max(0.01, this.host.playerDamageMult() * mult * (1 + this.host.petCardMods().atkPct));
    }

    private rollCrit(s: PetState, raw: number): number {
        // 兽群·狂化：宠物爆率 +8%/级、爆伤 +0.3/级
        const mods = this.host.petCardMods();
        const rate = Math.min(0.95, s.stats.critRate + mods.critRate);
        return Math.random() < rate ? raw * (s.stats.critDamage + mods.critDamage) : raw;
    }

    private fireNormal(s: PetState, target: PetTarget): void {
        s.lunge = 140;
        const profile = petSkillProfile(s.def.key);
        const damage = this.rollCrit(s, this.rawAttack(s, s.stats.attackPct));
        const radius = profile.shot === 'rock' || profile.shot === 'orb' ? 8
            : profile.shot === 'feather' || profile.shot === 'coin' ? 6 : 6.5;
        const node = mkNode(this.projectileLayer, `PetShot_${s.def.key}`, s.x, s.y + 24, 20, 20);
        const g = node.addComponent(Graphics);
        this.drawShot(g, profile.shot, profile.color, profile.accent, radius, 0);
        this.projectiles.push({
            node, g, x: s.x, y: s.y + 24, target, speed: 980,
            damage, color: profile.color, accent: profile.accent, shape: profile.shot, radius,
        });
    }

    // 每种弹体使用简单几何形状，不引入额外贴图资源。
    private drawShot(g: Graphics, shape: PetSkillProfile['shot'], color: string,
        accent: string, r: number, angle: number): void {
        g.clear();
        g.fillColor = hex(color, 70);
        g.circle(0, 0, r * 1.8);
        g.fill();
        g.fillColor = hex(color, 240);
        g.strokeColor = hex(accent, 220);
        g.lineWidth = 1.2;
        if (shape === 'fire' || shape === 'venom') {
            g.moveTo(0, r * 1.55);
            g.bezierCurveTo(-r * 1.2, r * 0.35, -r * 0.8, -r * 0.8, 0, -r * 1.45);
            g.bezierCurveTo(r * 0.9, -r * 0.55, r * 1.2, r * 0.45, 0, r * 1.55);
            g.fill();
            g.stroke();
            g.fillColor = hex(accent, 235);
            g.circle(0, r * 0.15, r * 0.42);
            g.fill();
        } else if (shape === 'fang') {
            g.moveTo(0, -r * 1.5); g.lineTo(r * 0.72, r * 1.1); g.lineTo(0, r * 0.55);
            g.lineTo(-r * 0.72, r * 1.1); g.close(); g.fill(); g.stroke();
        } else if (shape === 'shadow') {
            g.circle(0, 0, r); g.fill();
            g.strokeColor = hex(accent, 160);
            g.moveTo(-r * 1.4, -r * 0.3); g.lineTo(r * 1.3, r * 0.55);
            g.moveTo(-r * 0.9, r * 0.9); g.lineTo(r * 0.8, -r * 1.1); g.stroke();
        } else if (shape === 'bolt') {
            g.moveTo(r * 0.25, -r * 1.5); g.lineTo(-r * 0.8, r * 0.15);
            g.lineTo(-r * 0.05, r * 0.1); g.lineTo(-r * 0.3, r * 1.5);
            g.lineTo(r * 0.9, -r * 0.25); g.lineTo(r * 0.12, -r * 0.15);
            g.close(); g.fill(); g.stroke();
        } else if (shape === 'rock' || shape === 'coin') {
            const sides = shape === 'coin' ? 10 : 6;
            for (let i = 0; i < sides; i++) {
                const a = angle + i / sides * Math.PI * 2;
                const rr = r * (shape === 'rock' && i % 2 ? 0.82 : 1.1);
                const px = Math.cos(a) * rr, py = Math.sin(a) * rr;
                if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
            }
            g.close(); g.fill(); g.stroke();
            if (shape === 'coin') {
                g.strokeColor = hex(accent, 230);
                g.circle(0, 0, r * 0.55); g.stroke();
            }
        } else if (shape === 'ice') {
            for (let i = 0; i < 3; i++) {
                const a = angle + i * Math.PI / 3;
                g.moveTo(-Math.cos(a) * r * 1.35, -Math.sin(a) * r * 1.35);
                g.lineTo(Math.cos(a) * r * 1.35, Math.sin(a) * r * 1.35);
            }
            g.stroke();
            g.fillColor = hex(accent, 220); g.circle(0, 0, r * 0.42); g.fill();
        } else if (shape === 'feather') {
            g.ellipse(0, 0, r * 0.55, r * 1.5); g.fill(); g.stroke();
            g.moveTo(0, -r * 1.3); g.lineTo(0, r * 1.4); g.stroke();
        } else {
            g.circle(0, 0, r); g.fill(); g.stroke();
            g.strokeColor = hex(accent, 150);
            g.circle(0, 0, r * 0.55); g.stroke();
        }
    }

    private castSkill(s: PetState, primary: PetTarget, targets: PetTarget[]): void {
        const damage = this.rawAttack(s, s.stats.skillPct);
        const profile = petSkillProfile(s.def.key);
        this.castFlashes.set(s.def.key, this.host.clock + 460);
        this.applySelfEffect(s, profile);
        this.addShock(s.x, s.y + 12, 58, profile.color, 300, false);
        if (profile.form === 'quake') {
            this.areaDamage(s, primary.x, primary.y, s.def.skillRadius, damage, profile);
            this.playQuakeFx(s, primary.x, primary.y, s.def.skillRadius, profile);
            this.host.petFloat(profile.name, s.x, s.y + 84, profile.accent, 1);
            return;
        }
        if (profile.form === 'nova') {
            this.areaDamage(s, primary.x, primary.y, s.def.skillRadius, damage, profile);
            this.addFlash(primary.x, primary.y + 24, s.def.skillRadius * 2.1,
                'fx/default_ultimate', profile.color, 460, 1.3, 18);
            this.host.petFloat(profile.name, s.x, s.y + 84, profile.accent, 1);
            return;
        }
        if (profile.form === 'meteor') {
            for (let i = 0; i < 3; i++) {
                const tx = primary.x + (i - 1) * 72;
                const ty = primary.y + (i % 2) * 44;
                const start = this.host.clock + i * 240;
                const node = mkNode(this.fxLayer, 'PetMeteorWarning', tx, ty, 4, 4);
                const g = node.addComponent(Graphics);
                this.strikes.push({
                    born: this.host.clock, start, at: start + 430, x: tx, y: ty,
                    radius: s.def.skillRadius, damage, color: profile.color, profile, source: s, node, g,
                });
            }
            this.addShock(s.x, s.y + 20, 64, profile.accent, 360);
            this.host.petFloat(profile.name, s.x, s.y + 84, profile.accent, 1);
            return;
        }
        this.castChain(s, primary, targets, damage, profile);
    }

    private castChain(s: PetState, primary: PetTarget, targets: PetTarget[], damage: number,
        profile: PetSkillProfile): void {
        const hit = new Set<PetTarget>();
        const hitList: PetTarget[] = [];
        const paths: { x: number; y: number }[][] = [];
        const origin = { x: s.x, y: s.y + 26 };
        // Graphics 挂在世界坐标节点下，路径必须使用相对特效节点的本地坐标。
        const toLocal = (p: { x: number; y: number }) => ({ x: p.x - origin.x, y: p.y - origin.y });
        const node = mkNode(this.fxLayer, 'PetChain', origin.x, origin.y);
        const g = node.addComponent(Graphics);
        let previous = { x: 0, y: 0 };
        let current: PetTarget | null = primary;
        for (let jump = 0; jump < 4 && current && !this.host.isBattleEnded(); jump++) {
            hit.add(current);
            hitList.push(current);
            const end = toLocal({ x: current.x, y: current.y + 24 });
            const segment = this.lightningPath(previous, end, 6, 13 - jump * 2);
            paths.push(segment);
            if (jump < 3) {
                const branchAt = segment[Math.max(1, Math.floor(segment.length * 0.55))];
                const angle = Math.atan2(end.y - previous.y, end.x - previous.x)
                    + (Math.random() < 0.5 ? 1 : -1) * (0.55 + Math.random() * 0.45);
                const branchEnd = {
                    x: branchAt.x + Math.cos(angle) * (34 + Math.random() * 38),
                    y: branchAt.y + Math.sin(angle) * (34 + Math.random() * 38),
                };
                paths.push(this.lightningPath(branchAt, branchEnd, 4, 8));
            }
            this.damageOne(current, damage, profile.color);
            this.addShock(current.x, current.y + 20, 42 + jump * 5, profile.accent, 230, false);
            previous = end;
            current = this.nearest(current.x, current.y, targets, hit, 280);
        }
        this.bolts.push({ node, g, paths, life: 340, maxLife: 340, color: profile.color });
        this.addFlash(primary.x, primary.y + 24, 230,
            profile.effect === 'stun' ? 'fx/stormtongue_ultimate' : 'fx/default_ultimate',
            profile.color, 420, 1.25, 32);
        this.updateBolts(0);
        this.burstParticles(primary.x, primary.y + 24, 8, profile.accent, 'spark', 110, 150);
        this.applyTargetEffects(hitList, damage, profile);
        this.host.petFloat(profile.name, s.x, s.y + 84, profile.accent, 1);
    }

    private lightningPath(from: { x: number; y: number }, to: { x: number; y: number },
        segments: number, jitter: number): { x: number; y: number }[] {
        const points = [{ x: from.x, y: from.y }];
        const dx = to.x - from.x, dy = to.y - from.y;
        const len = Math.max(1, Math.hypot(dx, dy));
        const nx = -dy / len, ny = dx / len;
        for (let i = 1; i < segments; i++) {
            const t = i / segments;
            const offset = (Math.random() - 0.5) * jitter * 2;
            points.push({
                x: from.x + dx * t + nx * offset,
                y: from.y + dy * t + ny * offset,
            });
        }
        points.push({ x: to.x, y: to.y });
        return points;
    }

    private updateProjectiles(dtMs: number): void {
        for (let i = this.projectiles.length - 1; i >= 0; i--) {
            const p = this.projectiles[i];
            if (!p.node.isValid || p.target.hp <= 0 || p.target.spawning) {
                if (p.node.isValid) p.node.destroy();
                this.projectiles.splice(i, 1);
                continue;
            }
            const tx = p.target.x, ty = p.target.y + 22;
            const dx = tx - p.x, dy = ty - p.y;
            const dist = Math.hypot(dx, dy);
            const step = p.speed * dtMs / 1000;
            if (dist <= step + 14) {
                this.damageOne(p.target, p.damage, p.color);
                this.addShock(tx, ty, 30, p.color, 180);
                p.node.destroy();
                this.projectiles.splice(i, 1);
                continue;
            }
            const nx = dx / Math.max(1, dist), ny = dy / Math.max(1, dist);
            p.x += nx * step;
            p.y += ny * step;
            p.node.setPosition(p.x, p.y, 0);
            this.drawShot(p.g, p.shape, p.color, p.accent, p.radius,
                Math.atan2(ny, nx) + Math.PI / 2);
        }
    }

    private updateStrikes(): void {
        for (let i = this.strikes.length - 1; i >= 0; i--) {
            const s = this.strikes[i];
            const remain = s.at - this.host.clock;
            const g = s.g;
            g.clear();
            if (remain > 0) {
                const warn = Math.max(0, Math.min(1, 1 - remain / 670));
                const pulse = 0.55 + Math.sin(this.host.clock / 55) * 0.2;
                g.fillColor = hex(s.profile.color, Math.round(12 + warn * 20));
                g.circle(0, 0, s.radius * (0.72 + warn * 0.28));
                g.fill();
                g.lineWidth = 2;
                g.strokeColor = hex(s.profile.accent, Math.round(70 + 140 * warn * pulse));
                g.circle(0, 0, s.radius * (0.82 + (1 - warn) * 0.18));
                g.stroke();
                const cross = 12 + warn * 12;
                g.moveTo(-cross, 0); g.lineTo(cross, 0);
                g.moveTo(0, -cross); g.lineTo(0, cross);
                g.stroke();
                if (this.host.clock >= s.start) {
                    const fall = Math.max(0, Math.min(1, 1 - remain / 430));
                    const dy = 300 * (1 - fall) ** 2;
                    const size = 12 + fall * 13;
                    g.fillColor = hex(s.profile.color, 90);
                    g.circle(18 * (1 - fall), dy + 18, size * 1.7);
                    g.fill();
                    g.fillColor = hex(s.profile.accent, 245);
                    g.circle(0, dy, size);
                    g.fill();
                    g.fillColor = hex(s.profile.color, 210);
                    g.circle(-4, dy + 3, size * 0.66);
                    g.fill();
                }
                continue;
            }
            this.addFlash(s.x, s.y + 22, s.radius * 2.5, 'fx/default_rage', s.profile.color, 480, 1.45, -24);
            this.areaDamage(s.source, s.x, s.y, s.radius, s.damage, s.profile, true);
            s.node.destroy();
            this.strikes.splice(i, 1);
        }
    }

    private areaDamage(source: PetState | null, x: number, y: number, radius: number,
        damage: number, profile: PetSkillProfile, meteor = false): void {
        const targets = this.host.petTargets();
        const hit: PetTarget[] = [];
        const r2 = radius * radius;
        for (const t of targets) {
            if (this.host.isBattleEnded()) break;
            if (t.hp <= 0 || t.spawning || t.dungeonExecution) continue;
            if ((t.x - x) ** 2 + (t.y - y) ** 2 > r2) continue;
            this.damageOne(t, damage, profile.color);
            hit.push(t);
        }
        this.applyTargetEffects(hit, damage, profile);
        this.addShock(x, y, radius, profile.color, meteor ? 560 : 480, false);
        if (meteor) {
            this.addShock(x, y, radius * 0.52, profile.accent, 260, false);
            this.burstParticles(x, y, 18, profile.color, 'spark', 250, 330);
            this.burstParticles(x, y, 8, profile.shot === 'coin' ? '#F0C95E' : '#6E5142',
                profile.shot === 'coin' ? 'spark' : 'shard',
                profile.shot === 'coin' ? 150 : 180, 420);
        } else {
            this.burstParticles(x, y, 12, profile.color,
                profile.effect === 'poison' ? 'dust' : 'shard', 150, 300);
        }
        if (source) source.lunge = 220;
    }

    private playQuakeFx(s: PetState, x: number, y: number, radius: number,
        profile: PetSkillProfile): void {
        s.lunge = 280;
        this.addFlash(x, y + 24, radius * 2.25, 'fx/default_rage', profile.color, 560, 1.35, 18);
        this.addShock(x, y, radius, profile.color, 620, true);
        this.addShock(x, y, radius * 0.66, profile.accent, 360, false);
        this.burstParticles(x, y, 16, profile.color, 'shard', 160, 300);
        this.burstParticles(x, y, 10, profile.accent, 'dust', 90, 180);
    }

    private applySelfEffect(s: PetState, profile: PetSkillProfile): void {
        if (profile.effect === 'heal') {
            const healed = this.host.healPlayerByPet(0.03);
            if (healed > 0) this.host.petFloat(`主人 +${Math.round(healed)}`, s.x, s.y + 62, '#A9E8B8', 0.8);
        } else if (profile.effect === 'haste') {
            s.hasteUntil = this.host.clock + 4000;
            this.addShock(s.x, s.y, 62, profile.accent, 360, false);
        } else if (profile.effect === 'gold') {
            const gold = this.host.grantPetGold(s.stats.level);
            if (gold > 0) this.host.petFloat(`军资 +${gold}`, s.x, s.y + 62, '#F0C95E', 0.8);
        }
    }

    private applyTargetEffects(targets: PetTarget[], damage: number, profile: PetSkillProfile): void {
        if (profile.effect === 'heal' || profile.effect === 'haste' || profile.effect === 'gold') return;
        for (const t of targets) {
            if (t.hp <= 0 || t.spawning || t.dungeonExecution) continue;
            if (profile.effect === 'burn' || profile.effect === 'poison' || profile.effect === 'bleed') {
                const ratio = profile.effect === 'bleed' ? 0.09 : profile.effect === 'poison' ? 0.07 : 0.08;
                this.addDot(t, profile.effect, Math.max(1, damage * ratio), profile.color);
                if (profile.effect === 'poison') this.host.slowPetTarget(t, 1800);
            } else if (profile.effect === 'slow') {
                this.host.slowPetTarget(t, 2000);
            } else if (profile.effect === 'stun') {
                this.host.stunPetTarget(t, 650);
            } else if (profile.effect === 'execute') {
                const maxHp = Math.max(1, t.maxHp || t.hp);
                if (t.hp > 0 && t.hp / maxHp < 0.3) {
                    this.damageOne(t, damage * 0.35, profile.accent);
                    this.addShock(t.x, t.y + 20, 52, profile.accent, 240, false);
                }
            }
        }
    }

    private addDot(target: PetTarget, kind: PetDot['kind'], tickDamage: number, color: string): void {
        const existing = this.dots.find(d => d.target === target && d.kind === kind);
        if (existing) {
            existing.until = this.host.clock + 3000;
            existing.damagePerTick = Math.max(existing.damagePerTick, tickDamage);
            return;
        }
        if (this.dots.length >= 120) this.dots.shift();
        this.dots.push({
            target, kind, color, damagePerTick: tickDamage,
            until: this.host.clock + 3000, nextTickAt: this.host.clock + 500,
        });
    }

    private updateDots(): void {
        for (let i = this.dots.length - 1; i >= 0; i--) {
            const d = this.dots[i];
            if (this.host.clock >= d.until || d.target.hp <= 0) {
                this.dots.splice(i, 1);
                continue;
            }
            if (this.host.clock >= d.nextTickAt) {
                d.nextTickAt += 500;
                this.damageOne(d.target, d.damagePerTick, d.color);
            }
        }
    }

    private damageOne(target: PetTarget, raw: number, color: string): void {
        const result = this.host.damagePetTarget(target, Math.max(0.01, raw));
        if (result.killed) this.host.recordPetKills(result.boss ? 0 : 1, result.boss ? 1 : 0);
    }

    private killPet(s: PetState): void {
        if (!s.alive) return;
        s.alive = false;
        s.hp = 0;
        s.hpRatio = 0;
        s.respawnAt = this.host.clock + REVIVE_MS;
        s.reviveLabel.string = '复活 20s';
        s.reviveLabel.node.active = true;
        s.lunge = 0;
        s.root.setScale(1, 1, 1);
        // 兽群·共生：阵亡自爆，对周围敌人结算一次范围伤害（未拿到卡时内部直接短路）
        this.host.petDeathBurst(s.x, s.y);
        // 头像压暗但保持外框与复活倒计时清晰
        s.sprite.color = hex('#77736F', 255);
        setOpacity(s.sprite.node, 150);
        this.drawHpBar(s);
        this.host.petFloat(`${petDefinition(s.def.key)?.name || '宠物'}倒下`,
            s.x, s.y + 82, '#C9B58E', 0.9);
        this.host.onPetAliveChanged();
    }

    private revivePet(s: PetState): void {
        s.alive = true;
        s.maxHp = Math.max(1, Math.round(this.host.playerMaxHP() * s.stats.hpPct));
        s.hp = Math.round(s.maxHp * 0.5);
        s.hpRatio = 0.5;
        s.attackMs = 0;
        s.nextSkillAt = this.host.clock + 1200;
        s.reviveLabel.node.active = false;
        s.sprite.color = hex('#FFFFFF', 255);
        s.root.setScale(1, 1, 1);
        setOpacity(s.sprite.node, 255);
        this.addShock(s.x, s.y, 90, '#A9E8B8', 480);
        this.host.petFloat('重新出战', s.x, s.y + 82, '#B7E9C1', 0.9);
        this.drawHpBar(s);
        this.host.onPetAliveChanged();
    }

    // 宠物血条改为头像外圈：暗色圆环轨道 + 按生命比例环绕的彩色圆弧，从正上方顺时针填充。
    private drawHpBar(s: PetState): void {
        const g = s.bar;
        g.clear();
        if (!s.alive) return;
        const ratio = Math.max(0, Math.min(1, s.hp / Math.max(1, s.maxHp)));
        g.strokeColor = hex('#1A1210', 225);
        g.lineWidth = 5;
        g.circle(0, 0, PET_HP_RING_R);
        g.stroke();
        if (ratio <= 0) return;
        const color = s.def.kind === 'guard' ? '#D8C08A'
            : s.def.kind === 'meteor' ? '#E8A25C' : '#82E7FF';
        const start = Math.PI / 2;
        const sweep = -Math.PI * 2 * ratio;
        const seg = Math.max(3, Math.ceil(56 * ratio));
        g.strokeColor = hex(color, 255);
        g.lineWidth = 4.2;
        g.moveTo(Math.cos(start) * PET_HP_RING_R, Math.sin(start) * PET_HP_RING_R);
        for (let i = 1; i <= seg; i++) {
            const a = start + sweep * i / seg;
            g.lineTo(Math.cos(a) * PET_HP_RING_R, Math.sin(a) * PET_HP_RING_R);
        }
        g.stroke();
    }

    private addShock(x: number, y: number, maxR: number, color: string, life: number,
        quake = false): void {
        const node = mkNode(this.fxLayer, quake ? 'PetQuake' : 'PetShock', x, y, 4, 4);
        const g = node.addComponent(Graphics);
        this.shocks.push({
            node, g, r: 4, maxR, life, maxLife: life, color, quake,
            seed: Math.random() * 1000,
        });
        if (this.shocks.length > 28) {
            const old = this.shocks.shift();
            if (old?.node.isValid) old.node.destroy();
        }
        // 释放当帧立即绘制，避免同帧击杀导致战斗结束时特效还没出现过。
        this.updateShocks(0);
    }

    private updateShocks(dtMs: number): void {
        for (let i = this.shocks.length - 1; i >= 0; i--) {
            const s = this.shocks[i];
            s.life -= dtMs;
            const p = 1 - Math.max(0, s.life) / s.maxLife;
            const ease = 1 - (1 - p) ** 3;
            s.r = s.maxR * ease;
            s.g.clear();
            const fade = Math.max(0, 1 - p);
            s.g.lineWidth = s.quake ? 5 - p * 3 : 3;
            s.g.strokeColor = hex(s.color, Math.round(200 * fade));
            s.g.circle(0, 0, s.r);
            s.g.stroke();
            s.g.lineWidth = 1.5;
            s.g.strokeColor = hex('#FFF0C0', Math.round(105 * fade));
            s.g.circle(0, 0, s.r * 0.84);
            s.g.stroke();
            if (s.quake) {
                // 地裂只在震地环扩散时出现，固定随机种子避免每帧改变形状。
                const cracks = 9;
                s.g.lineWidth = 2;
                s.g.strokeColor = hex('#8C744D', Math.round(180 * fade));
                for (let c = 0; c < cracks; c++) {
                    const a = (c / cracks) * Math.PI * 2 + s.seed % 0.4;
                    const r0 = s.r * 0.42;
                    const r1 = s.r * (0.8 + ((c * 37) % 17) / 50);
                    const mx = Math.cos(a + 0.12) * (r0 + r1) * 0.5;
                    const my = Math.sin(a + 0.12) * (r0 + r1) * 0.5;
                    s.g.moveTo(Math.cos(a) * r0, Math.sin(a) * r0 * 0.55);
                    s.g.lineTo(mx, my * 0.55);
                    s.g.lineTo(Math.cos(a - 0.08) * r1, Math.sin(a - 0.08) * r1 * 0.55);
                }
                s.g.stroke();
            }
            if (s.life <= 0) {
                s.node.destroy();
                this.shocks.splice(i, 1);
            }
        }
    }

    private updateBolts(dtMs: number): void {
        for (let i = this.bolts.length - 1; i >= 0; i--) {
            const b = this.bolts[i];
            b.life -= dtMs;
            b.g.clear();
            if (b.life > 0) {
                const fade = Math.min(1, b.life / b.maxLife * 1.8);
                const flicker = 0.78 + Math.sin(this.host.clock / 31) * 0.18;
                const trace = (width: number, color: string, alpha: number): void => {
                    b.g.lineWidth = width;
                    b.g.strokeColor = hex(color, Math.round(alpha * fade * flicker));
                    for (const path of b.paths) {
                        for (let p = 1; p < path.length; p++) {
                            b.g.moveTo(path[p - 1].x, path[p - 1].y);
                            b.g.lineTo(path[p].x, path[p].y);
                        }
                    }
                    b.g.stroke();
                };
                trace(8, '#527CFF', 55);
                trace(4, b.color, 190);
                trace(1.5, '#FFFFFF', 235);
            } else {
                b.node.destroy();
                this.bolts.splice(i, 1);
            }
        }
    }

    private burstParticles(x: number, y: number, count: number, color: string,
        shape: PetParticle['shape'], speed: number, life: number): void {
        for (let i = 0; i < count; i++) {
            if (this.particles.length >= 180) this.particles.shift();
            const angle = Math.random() * Math.PI * 2;
            const velocity = speed * (0.35 + Math.random() * 0.65);
            const maxLife = life * (0.65 + Math.random() * 0.55);
            this.particles.push({
                x, y,
                vx: Math.cos(angle) * velocity,
                vy: Math.sin(angle) * velocity * 0.62 + speed * 0.25,
                gravity: shape === 'dust' ? -35 : shape === 'shard' ? 520 : 150,
                size: shape === 'dust' ? 5 + Math.random() * 8 : 2 + Math.random() * 4,
                life: maxLife, maxLife, color, shape,
            });
        }
        if (!this.particleG || !this.particleG.isValid) {
            const node = mkNode(this.fxLayer, 'PetParticles');
            this.particleG = node.addComponent(Graphics);
        }
        this.updateParticles(0);
    }

    private addFlash(x: number, y: number, size: number, artKey: string,
        tint: string, life: number, grow: number, spin: number): void {
        const sf = this.assets[artKey] || this.assets['fx/default_ultimate'];
        if (!sf) return;
        const node = mkNode(this.fxLayer, `PetFlash_${artKey}`, x, y, size, size);
        const sprite = mkSprite(node, sf, 0, 0, size, size);
        const mat = this.host.petFxMaterial();
        if (mat) sprite.customMaterial = mat;
        sprite.color = hex(tint, 230);
        setOpacity(node, 235);
        node.setScale(0.62, 0.62, 1);
        this.flashes.push({ node, sprite, life, maxLife: life, size, grow, spin });
        if (this.flashes.length > 12) {
            const old = this.flashes.shift();
            if (old?.node.isValid) old.node.destroy();
        }
    }

    private updateFlashes(dtMs: number): void {
        for (let i = this.flashes.length - 1; i >= 0; i--) {
            const f = this.flashes[i];
            f.life -= dtMs;
            const p = 1 - Math.max(0, f.life) / f.maxLife;
            const scale = 0.62 + (f.grow - 0.62) * (1 - (1 - p) ** 3);
            f.node.setScale(scale, scale, 1);
            f.node.angle += f.spin * dtMs / 1000;
            setOpacity(f.node, Math.round(235 * (1 - p) ** 1.35));
            if (f.life <= 0) {
                f.node.destroy();
                this.flashes.splice(i, 1);
            }
        }
    }

    private updateParticles(dtMs: number): void {
        const g = this.particleG;
        if (!g || !g.isValid) return;
        g.clear();
        const dt = dtMs / 1000;
        for (let i = this.particles.length - 1; i >= 0; i--) {
            const p = this.particles[i];
            p.life -= dtMs;
            if (p.life <= 0) {
                this.particles.splice(i, 1);
                continue;
            }
            p.vy -= p.gravity * dt;
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.vx *= 0.985;
            const alpha = Math.max(0, p.life / p.maxLife);
            g.fillColor = hex(p.color, Math.round(220 * alpha));
            if (p.shape === 'spark') {
                g.circle(p.x, p.y, p.size * alpha);
                g.fill();
                g.lineWidth = 1.5;
                g.strokeColor = hex(p.color, Math.round(90 * alpha));
                g.moveTo(p.x, p.y);
                g.lineTo(p.x - p.vx * 0.025, p.y - p.vy * 0.025);
                g.stroke();
            } else if (p.shape === 'shard') {
                g.moveTo(p.x - p.size, p.y - p.size * 0.4);
                g.lineTo(p.x + p.size * 0.7, p.y);
                g.lineTo(p.x - p.size * 0.2, p.y + p.size * 0.55);
                g.close();
                g.fill();
            } else {
                g.circle(p.x, p.y, p.size * (1.5 - alpha * 0.5));
                g.fill();
            }
        }
    }
}
