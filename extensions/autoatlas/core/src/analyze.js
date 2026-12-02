'use strict';
/**
 * AutoAtlas 双重打包检测：把「工程里的图集成员」与「构建产物引用图」对齐，判断每个成员：
 *   packed（已入图集） / not_packed（未入图集，SpriteFrame 指向自身纹理） / not_in_build（未进入构建） / unknown
 * 对已入图集但构建里仍有原图/原纹理（共存）的成员，给出原因与证据等级：
 *   unreachable   构建内没有任何资源引用，也不能按路径加载 → 纯冗余（证据 A：构建引用图）
 *   direct_ref    有构建内资源直接引用原纹理/原图（证据 A），并在工程中定位到节点/组件/字段（B）
 *   path_kept     原图/原纹理在 Bundle 中保留了 path，可被 bundle.load 按路径加载（A）；结合图集「剔除」选项与脚本常量给出原因（B）
 *   unknown       信息不足（C）
 * 体积按物理文件去重；pack 合并文件不拆分归属（记入 packNote）。
 */
const path = require('path');
const fs = require('fs');
const { reachChain } = require('./build-graph');

const VERSION = '1.0.0';
const SCHEMA = 1;
const KNOWN_ENGINE_ISSUES = {
  '3.8.8': { id: 'cocos-3.8.8-autoatlas-keep', text: 'Creator 3.8.8 已知问题：自动图集成员被场景/预制体按 SpriteFrame 引用时，构建仍保留原图（论坛帖 174563，官方给出 3.8.8 临时修复包；也可回退 3.8.7）。', url: 'https://forum.cocos.org/t/topic/174563' }
};

const base = (id) => String(id).split('@')[0];

function physical(g, id) {
  const a = g.assets.get(id);
  if (!a) return { files: [], packed: false };
  return { files: [...a.importFiles, ...a.nativeFiles], packFile: a.packFile || null };
}

/** 一个日志文件可能包含多次构建；有 outputName 时只取该输出目录最后一次构建的片段。 */
function logSegment(text, outputName) {
  if (!outputName) return text;
  const key = `"outputName":"${outputName}"`;
  const at = text.lastIndexOf(key);
  if (at < 0) return null;
  const next = text.indexOf('"outputName":"', at + key.length);
  return text.slice(at, next < 0 ? undefined : next);
}

function parseBuildLog(file, outputName = null) {
  const out = [];
  let text; try { text = fs.readFileSync(file, 'utf8'); } catch { return null; }
  if (outputName && text.includes('"outputName":"')) { text = logSegment(text, outputName); if (text == null) return null; }
  const seen = new Set();
  for (const line of text.split(/\r?\n/)) {
    if (!/图集|atlas/i.test(line)) continue;
    const ids = [...line.matchAll(/asset\(([0-9a-f-]{36}(?:@[0-9a-z]+)?(?:,[0-9a-f-]{36}(?:@[0-9a-z]+)?)*)\)/gi)].map((m) => m[1].split(','));
    if (ids.length < 2) continue;
    const key = ids[0][0] + '|' + ids[1].join(',');
    if (seen.has(key)) continue; seen.add(key);
    out.push({ subject: ids[0][0], by: [...new Set(ids[1])], texture: /纹理|texture/i.test(line.split('已被')[0] || line) && ids[0][0].includes('@') });
  }
  return out;
}

/** 自动发现 Creator 构建日志：<工程>/temp/builder/log/<platform>*.log 中最新的一个。 */
function findBuildLog(projectDir, platform, outputName = null) {
  try {
    const dir = path.join(projectDir, 'temp', 'builder', 'log');
    const list = fs.readdirSync(dir).filter((n) => n.endsWith('.log') && (!platform || n.startsWith(platform))).map((n) => ({ n, t: fs.statSync(path.join(dir, n)).mtimeMs })).sort((a, b) => b.t - a.t);
    if (outputName) { for (const x of list) { const f = path.join(dir, x.n); try { if (fs.readFileSync(f, 'utf8').includes(`"outputName":"${outputName}"`)) return f; } catch { /* skip */ } } return null; }
    return list.length ? path.join(dir, list[0].n) : null;
  } catch { return null; }
}

function analyze({ g = null, p = null, buildLog = null, options = {} } = {}) {
  const items = []; // 每个图集成员一条
  const coverage = { complete: true, reasons: [] };
  if (g) for (const e of g.errors) { coverage.reasons.push('构建：' + e); }
  if (p) for (const e of p.errors) { coverage.reasons.push('工程：' + e); }
  if (g && g.approx) coverage.reasons.push('构建：部分 import 文件结构未识别，依赖按保守方式合并（只会少报「不可达」，不会多报）');
  if (g && !p) coverage.reasons.push('未提供工程目录：无法读取图集选项、无法定位节点；仅基于构建产物判断');
  if (!g) coverage.reasons.push('未提供构建目录：只能检查工程侧配置风险，无法确认构建结果');
  coverage.complete = coverage.reasons.length === 0;
  const engine = (g && g.engineVersion) || (p && p.creatorVersion) || null;
  const known = engine && KNOWN_ENGINE_ISSUES[engine];
  const logEntries = buildLog ? parseBuildLog(buildLog, options.outputName || null) : null;
  const logBySubject = new Map(); for (const e of logEntries || []) { const l = logBySubject.get(e.subject) || []; l.push(e); logBySubject.set(e.subject, l); }
  const nameOf = (u) => { if (!p) return null; const r = p.byUuid.get(u) || p.byUuid.get(base(u)); return r ? r.rel + (r.sub ? ` › ${r.sub.name || r.sub.id}` : '') : null; };

  // 成员集合：工程 pac 成员；无工程时从构建推断（SpriteFrame → 非自身纹理 → 合图图片）
  const members = [];
  if (p) {
    for (const pac of p.pacs) for (const u of pac.members) { const img = p.images.get(u); members.push({ uuid: u, rel: img.rel, sfId: img.sfId, texId: img.texId, pac, img }); }
  } else if (g) {
    for (const [id, s] of g.deps) {
      if (!id.includes('@')) continue;
      for (const t of s) if (t.includes('@') && base(t) !== base(id) && [...(g.deps.get(t) || [])].some((x) => !x.includes('@'))) {
        members.push({ uuid: base(id), rel: null, sfId: id, texId: g.assets.has(base(id) + '@6c48a') ? base(id) + '@6c48a' : null, pac: null, img: null });
        break;
      }
    }
  }
  const pacStats = new Map();
  const countedFiles = new Set();
  for (const m of members) {
    const it = { id: m.rel || m.uuid, uuid: m.uuid, image: m.rel, atlas: m.pac ? m.pac.rel : null, bundle: m.img ? m.img.bundle : null, status: 'unknown', reasons: [], evidence: 'C', bytes: 0, mainBytes: 0, byPlace: {}, files: [], locations: [], actions: [], notes: [] };
    items.push(it);
    if (!g) { it.status = 'unchecked'; continue; }
    const sf = m.sfId; const sfA = sf && g.assets.get(sf);
    const sfDeps = sf ? [...(g.deps.get(sf) || [])] : [];
    const imgP = physical(g, m.uuid); const texP = m.texId ? physical(g, m.texId) : { files: [] };
    const sfPresent = !!(sfA && (sfA.importFiles.length || sfA.packFile));
    if ([m.sfId, m.uuid, m.texId].some((x) => x && (g.missingImports.has(x) || g.missingNatives.has(x)))) { it.status = 'unknown'; it.notes.push('config 声明了它，但对应的 import/pack 或原图文件不在构建目录中，无法判断'); continue; }
    if (!sfPresent && !imgP.files.length && !texP.files.length && (g.missingBundles.length || g.errors.length)) { it.status = 'unknown'; it.notes.push('构建中没有找到它，但构建扫描不完整（有 Bundle 未分析或文件读取失败），无法确认它是否进入构建'); continue; }
    if (!sfPresent && !imgP.files.length && !texP.files.length) { it.status = 'not_in_build'; it.evidence = 'A'; it.notes.push('构建中没有该图的 SpriteFrame、纹理和原图（未被使用而被剔除，或不在任何参与构建的 Bundle 中）'); continue; }
    if (sf && g.approxIds.has(sf)) { it.status = 'unknown'; it.notes.push('它的 SpriteFrame 位于结构无法识别的合并包中，依赖是保守合并得到的，无法确认指向哪张纹理'); continue; }
    const tex = sfDeps.find((d) => d.includes('@')) || null;
    if (tex && g.approxIds.has(tex)) { it.status = 'unknown'; it.notes.push('图集纹理的依赖是保守合并得到的，无法确认入图集关系'); continue; }
    if (tex && base(tex) !== m.uuid) { const td = [...(g.deps.get(tex) || [])]; const imgDep = [...td, base(tex)].find((d) => g.assets.has(d) && g.assets.get(d).nativeFiles.length && td.includes(d)); if (!imgDep) { it.status = 'unknown'; it.notes.push('图集纹理没有解析出可用的图片（ImageAsset）依赖，无法完整验证入图集关系'); continue; } }
    if (tex && [tex, ...(g.deps.get(tex) || [])].some((x) => g.missingImports.has(x) || g.missingNatives.has(x))) { it.status = 'unknown'; it.notes.push('它的 SpriteFrame 指向的图集纹理/图片文件在构建目录中缺失，无法完整验证'); continue; }
    if (sfPresent && !tex) { it.status = 'unknown'; it.notes.push('SpriteFrame 的纹理依赖无法从构建文件中读出'); continue; }
    if (!sfPresent) { it.status = 'not_used_as_sprite'; it.evidence = 'A'; it.notes.push('构建中只有原图/纹理，没有 SpriteFrame：该图没有以 SpriteFrame 方式进入图集'); }
    else if (base(tex) === m.uuid) {
      it.status = 'not_packed'; it.evidence = 'A';
      const o = m.pac ? m.pac.options : {}; const w = m.img && m.img.trimW; const h = m.img && m.img.trimH;
      if (m.img && m.img.packable === false) it.notes.push('该 SpriteFrame 关闭了 packable，不参与合图（正常）');
      else if (o.maxWidth && w && h && (w + (o.padding || 0) * 2 > o.maxWidth || h + (o.padding || 0) * 2 > o.maxHeight) && !(o.allowRotation && h + (o.padding || 0) * 2 <= o.maxWidth && w + (o.padding || 0) * 2 <= o.maxHeight)) it.notes.push(`尺寸 ${w}×${h} 超过图集上限 ${o.maxWidth}×${o.maxHeight}，未入图集（正常，单独占一张纹理）`);
      else it.notes.push('SpriteFrame 指向自身纹理：该图未入图集（原因未知：可能空间不足或被引擎跳过）');
    } else { it.status = 'packed'; it.atlasTexture = tex; it.evidence = 'A'; }
    // 共存判定
    const pieces = [];
    if (imgP.files.length) pieces.push({ id: m.uuid, kind: 'image', ...imgP });
    if (texP.files.length || (m.texId && g.assets.get(m.texId) && g.assets.get(m.texId).packFile)) pieces.push({ id: m.texId, kind: 'texture', ...texP });
    if (m.pac) { const s = pacStats.get(m.pac.uuid) || { packed: 0, coexist: 0, atlasTextures: new Set() }; if (it.status === 'packed') { s.packed++; s.atlasTextures.add(tex); } pacStats.set(m.pac.uuid, s); }
    if (it.status !== 'packed' || !pieces.length) continue;
    it.coexist = true;
    if (m.pac) pacStats.get(m.pac.uuid).coexist++;
    it.packPlaces = [...new Set(pieces.map((pc) => g.assets.get(pc.id)).filter((a) => a && a.packRecs).flatMap((a) => a.packRecs.map((r) => r.place || 'main')))].sort();
    const ids = new Set(pieces.map((x) => x.id));
    for (const pc of pieces) for (const f of pc.files) {
      it.files.push({ file: f.file, size: f.size, place: f.place, kind: pc.kind });
      if (!countedFiles.has(f.file)) { countedFiles.add(f.file); it.bytes += f.size; if (f.place === 'main') it.mainBytes += f.size; const pk = f.place === 'subpackage' && f.subpackage ? 'subpackage:' + f.subpackage : f.place; it.byPlace[pk] = (it.byPlace[pk] || 0) + f.size; }
      if (!it.bundle) it.bundle = f.bundle;
    }
    // 多纹理格式：同一资源有多个 native 文件（如 png + astc + etc）时，单设备只加载其中一种
    let device = 0; let multi = false;
    for (const pc of pieces) {
      const imp = pc.files.filter((f) => g.assets.get(pc.id) && g.assets.get(pc.id).importFiles.some((x) => x.file === f.file));
      const nat = pc.files.filter((f) => !imp.includes(f));
      device += imp.reduce((a, f) => a + f.size, 0);
      // 只在同一 Bundle 内、扩展名互不相同（确认为压缩格式备选）时取最大值；其余（跨 Bundle 副本、同格式重复）全额累加
      const grp = new Map(); for (const f of nat) { const k = f.bundle || '?'; if (!grp.has(k)) grp.set(k, []); grp.get(k).push(f); }
      for (const fs2 of grp.values()) { const exts = fs2.map((f) => path.extname(f.file).toLowerCase()); device += fs2.length > 1 && new Set(exts).size === fs2.length ? Math.max(...fs2.map((f) => f.size)) : fs2.reduce((a, f) => a + f.size, 0); }
      if ([...new Set(nat.map((f) => f.bundle))].some((bn) => { const e = nat.filter((f) => f.bundle === bn).map((f) => path.extname(f.file).toLowerCase()); return e.length > 1 && new Set(e).size === e.length; })) multi = true;
    }
    it.deviceBytes = Math.min(device, it.bytes);
    if (multi) it.notes.push(`构建里有多种纹理格式：部署总量 ${it.bytes} B；单台设备只会下载/加载其中一种，单设备口径约 ${it.deviceBytes} B`);
    if (pieces.some((x) => x.packFile)) it.notes.push('原纹理/原图的 import 数据在合并文件中，合并文件体积未计入');
    // 外部引用者（排除自身两件）
    const ext = new Set();
    for (const pc of pieces) for (const r of g.referrers.get(pc.id) || []) if (!ids.has(r)) ext.add(r);
    const extReach = [...ext].filter((r) => g.reach.has(r));
    const pathed = pieces.filter((x) => { const a = g.assets.get(x.id); return a && a.path; });
    const dynHits = p ? dynamicHits(p, m, pathed.map((x) => g.assets.get(x.id).path)) : [];
    const uuidHits = p ? p.dynamic.filter((d) => d.kind === 'uuid' && ids.has(d.uuid) || (d.kind === 'uuid' && d.uuid === m.uuid)) : [];
    const log = (logBySubject.get(m.uuid) || []).concat(m.texId ? logBySubject.get(m.texId) || [] : []);
    if (extReach.length && extReach.every((r) => g.approxIds.has(r) || !(g.exactReach ? g.exactReach.has(r) : true))) {
      it.reasons.push('unknown'); it.notes.push('依赖图中有资源可能引用了它，但这些引用者本身或其到根的引用链来自结构无法识别的合并包（保守合并），无法确认是否直接引用');
    } else if (extReach.length) {
      const solid = extReach.filter((r) => !g.approxIds.has(r) && (g.exactReach ? g.exactReach.has(r) : true)); extReach.length = 0; extReach.push(...solid);
      it.reasons.push('direct_ref'); it.evidence = 'A';
      for (const r of extReach) it.notes.push(`构建内被 ${nameOf(r) || r} 直接引用（引用链：${reachChain(g, r).map((x) => nameOf(x) || x).join(' → ')}）`);
      if (p) for (const u of ids) for (const ref of p.refs.get(u) || []) it.locations.push({ ...ref, target: u === m.uuid ? 'image' : 'texture' });
      it.actions.push('把直接引用改为引用 SpriteFrame（如 Sprite 的 spriteFrame）；若组件必须使用 Texture2D/ImageAsset（MotionStreak、粒子、材质贴图等），把这张图移出自动图集目录，让它只以独立纹理存在。');
    } else if (pathed.length) {
      it.reasons.push('path_kept'); it.evidence = 'A';
      const o = m.pac ? m.pac.options : null;
      for (const pc of pathed) it.notes.push(`${pc.kind === 'image' ? '原图' : '原纹理'}在 Bundle「${g.assets.get(pc.id).pathBundle}」中保留了加载路径「${g.assets.get(pc.id).path}」`);
      if (o) {
        const noCull = (pathed.some((x) => x.kind === 'texture') && o.removeTextureInBundle === false) || (pathed.some((x) => x.kind === 'image') && o.removeImageInBundle === false);
        if (noCull) { it.reasons.push('bundle_no_cull'); it.notes.push(`图集 ${m.pac.rel} 未勾选 ${[o.removeTextureInBundle === false ? '「剔除纹理」(removeTextureInBundle)' : null, o.removeImageInBundle === false ? '「剔除原图」(removeImageInBundle)' : null].filter(Boolean).join('、')}，Bundle 内按设计保留（证据 B：来自 .pac 配置）`); }
        else { it.reasons.push('kept_despite_cull'); it.notes.push('图集已勾选剔除选项，但构建仍保留了原图/原纹理' + (known ? `——${known.text}` : '')); }
      }
      if (dynHits.length) { it.reasons.push('dynamic_load'); it.notes.push('脚本中发现可能按路径加载它的常量：' + dynHits.map((d) => `${d.file}:${d.line || '?'}「${d.path}」`).join('；')); }
      for (const u of ids) for (const ref of (p && p.refs.get(u)) || []) it.locations.push({ ...ref, target: u === m.uuid ? 'image' : 'texture' });
      for (const ref of (p && p.refs.get(m.sfId)) || []) it.locations.push({ ...ref, target: 'spriteFrame' });
      if (dynHits.length) it.actions.push('代码按路径加载了原图/纹理：改为加载 SpriteFrame（路径 …/spriteFrame）或从图集取帧；确认后再勾选剔除，否则会加载失败。');
      else if (it.reasons.includes('bundle_no_cull')) it.actions.push(`在 ${m.pac.rel} 勾选「剔除纹理」「剔除原图」（只影响 Bundle 内）。工具没有在脚本里找到按路径加载它的常量，但无法排除拼接/远程配置的路径，勾选后请运行一遍相关界面。`);
      else it.actions.push(known ? '升级到官方修复版本（或回退 3.8.7）后重新构建，再用本工具复查。' : '确认没有代码按路径加载原图后，检查图集剔除选项与引擎版本，重新构建复查。');
    } else if (!pieces.some((x) => g.reach.has(x.id)) && (uuidHits.length || g.approx || g.errors.length || !p || p.errors.length)) {
      it.reasons.push('unknown', 'unreferenced_in_graph'); it.evidence = g.approx ? 'B' : 'A';
      it.notes.push('已解析的构建依赖图中没有找到引用它的资源，但' + [uuidHits.length ? '脚本里出现了它的 uuid 字面量（可能用 loadAny 按 uuid 加载）：' + uuidHits.map((d) => `${d.file}:${d.line || '?'}`).join('；') : null, g.approx ? '部分 import 文件结构未识别' : null, g.errors.length ? '构建扫描有缺口（见报告末尾）' : null, !p ? '没有扫描工程（无法检查脚本是否按 uuid/路径加载）' : p.errors.length ? '工程扫描有缺口（见报告末尾）' : null].filter(Boolean).join('，') + '——无法断定它是否会在运行时加载。');
      it.actions.push('先确认代码是否按 uuid 加载它；补齐扫描缺口后重新检测。不建议手工删除构建产物中的文件。');
    } else if (!pieces.some((x) => g.reach.has(x.id))) {
      it.reasons.push('unreachable'); it.evidence = 'A';
      it.notes.push('已解析的构建依赖图中没有任何资源引用这份原图/原纹理，它也没有加载路径，工程脚本里也没有它的 uuid——正常情况下运行时不会加载它（可移除性未验证，请以修复后重新构建为准）。');
      if (p) { const sfRefs = p.refs.get(m.sfId) || []; if (sfRefs.length) { it.notes.push(`工程中对它的引用都是 SpriteFrame（用法正确，无需修改）：${sfRefs.slice(0, 3).map((r) => `${r.file} › ${r.nodePath || '?'} › ${r.component}.${r.field}`).join('；')}${sfRefs.length > 3 ? ` 等 ${sfRefs.length} 处` : ''}`); for (const r of sfRefs) it.locations.push({ ...r, target: 'spriteFrame' }); } }
      if (known) { it.reasons.push('known_engine_issue'); it.knownIssue = known.id; it.notes.push(known.text); it.actions.push('升级到官方修复版本（论坛帖 174563 的 3.8.8 修复包），或回退 Creator 3.8.7，然后重新构建并用本工具复查。不建议手工删除构建产物中的文件。'); }
      else it.actions.push('该冗余来自引擎构建行为：检查引擎版本更新说明并重新构建复查。不建议手工删除构建产物中的文件。');
    } else { it.reasons.push('unknown'); it.evidence = 'C'; it.notes.push('原图/原纹理被保留且可达，但引用来源不明（可能被 settings 预加载）'); }
    if (log.length) {
      const fromSf = log.some((e) => e.by.some((b) => (p && (p.refs.get(m.sfId) || []).length && p.byUuid.get(b))));
      it.buildLog = log.map((e) => ({ subject: e.subject, by: e.by.map((b) => nameOf(b) || b) }));
      if (it.reasons.includes('unreachable') && fromSf) it.notes.push('Creator 构建日志对它报了「已被其他资源直接使用」，但工程里引用的是 SpriteFrame、构建中原图也无人引用——这条警告不代表你的用法错了。');
      else it.notes.push('Creator 构建日志也提示了这张图被直接使用（佐证）。');
    }
    if (g.approx && it.evidence === 'A') it.evidence = 'B';
    const r0 = it.reasons[0];
    it.causeEvidence = r0 === 'direct_ref' ? 'A' : r0 === 'unreachable' ? 'A' : it.reasons.includes('bundle_no_cull') ? 'B' : it.reasons.includes('dynamic_load') ? 'B' : 'C';
    it.severity = it.reasons.includes('dynamic_load') ? 'info' : 'warn';
  }
  // 降级：覆盖不完整时 unreachable → B
  if (!coverage.complete) for (const it of items) if (it.reasons.includes('unreachable') && it.evidence === 'A' && p && p.errors.length) it.evidence = 'B';
  const atlases = p ? p.pacs.map((pac) => {
    const s = pacStats.get(pac.uuid) || { packed: 0, coexist: 0, atlasTextures: new Set() };
    const mem = items.filter((x) => x.atlas === pac.rel);
    let atlasBytes = 0; const atlasFiles = [];
    if (g) for (const t of s.atlasTextures) for (const d of [t, ...(g.deps.get(t) || [])]) for (const f of physical(g, d).files) if (!atlasFiles.includes(f.file)) { atlasFiles.push(f.file); atlasBytes += f.size; }
    const st = !g ? 'unchecked' : mem.length === 0 ? 'empty' : mem.some((x) => x.status === 'unknown') ? (s.packed > 0 ? 'partial_unknown' : 'unknown') : s.packed > 0 ? 'built' : mem.every((x) => x.status === 'not_in_build') ? 'not_in_build' : 'not_effective';
    return { atlas: pac.rel, uuid: pac.uuid, bundle: pac.bundle, options: pac.options, members: mem.length, packed: s.packed, coexist: s.coexist, status: st, atlasBytes, atlasTextures: [...s.atlasTextures] };
  }) : [];
  const unk = items.filter((x) => x.status === 'unknown');
  if (unk.length) coverage.reasons.push(`${unk.length} 个图集成员无法判断是否入图集/是否共存（见「其他图片」中状态为 unknown 的项）`);
  coverage.complete = coverage.reasons.length === 0;
  const co = items.filter((x) => x.coexist);
  const byReason = {};
  const byPlace = {}; for (const it of co) for (const [k, v] of Object.entries(it.byPlace)) byPlace[k] = (byPlace[k] || 0) + v;
  for (const it of co) { const r = it.reasons[0]; const b = byReason[r] || { count: 0, bytes: 0, mainBytes: 0 }; b.count++; b.bytes += it.bytes; b.mainBytes += it.mainBytes; byReason[r] = b; }
  const summary = {
    atlases: atlases.length, members: items.length,
    packed: items.filter((x) => x.status === 'packed').length,
    notPacked: items.filter((x) => x.status === 'not_packed').length,
    notInBuild: items.filter((x) => x.status === 'not_in_build').length,
    coexist: co.length, coexistBytes: co.reduce((s, x) => s + x.bytes, 0), coexistMainBytes: co.reduce((s, x) => s + x.mainBytes, 0),
    coexistDeviceBytes: co.reduce((s, x) => s + (x.deviceBytes ?? x.bytes), 0), byPlace,
    unreachableBytes: co.filter((x) => x.reasons[0] === 'unreachable').reduce((s, x) => s + x.bytes, 0),
    byReason
  };
  const atlasWarnings = atlases.filter((a) => a.status === 'not_effective').map((a) => ({ atlas: a.atlas, text: '图集成员在构建中都没有入图集（SpriteFrame 仍指向各自纹理）：图集可能未生效' }));
  return {
    tool: 'autoatlas', version: VERSION, schemaVersion: SCHEMA, generatedAt: new Date().toISOString(),
    input: {
      engineVersion: engine, platform: g ? g.platform : null, md5Cache: g ? g.md5Cache : null, isMiniGame: g ? g.isMiniGame : null,
      buildBytes: g ? g.totalBytes : null, buildMainBytes: g ? g.mainBytes : null, bundles: g ? g.bundles.map((b) => ({ name: b.name, place: b.place })) : [],
      missingBundles: g ? g.missingBundles : [],
      projectScanned: !!p, buildScanned: !!g, buildLog: buildLog ? path.basename(buildLog) : null
    },
    knownIssue: known || null,
    mainLimit: g && g.isMiniGame ? (MAIN_LIMITS[g.platform] || null) : null,
    coverage, summary, atlases, atlasWarnings, items
  };
}

/** 小游戏主包上限（仅作参考展示，不参与门禁；来源与日期写在报告里）。 */
const MAIN_LIMITS = {
  wechatgame: { bytes: 4 * 1048576, source: '参考：微信小游戏分包文档的主包 4MB 限制，以平台最新文档为准' },
  bytedance: { bytes: 4 * 1048576, source: '参考：抖音小游戏主包 4MB 限制，以平台最新文档为准' }
};

function dynamicHits(p, m, buildPaths) {
  const out = [];
  const img = m.rel ? m.rel.replace(/^assets\//, '') : null;
  for (const d of p.dynamic) {
    if (d.kind === 'uuid') continue;
    const dp = d.path.replace(/\/(spriteFrame|texture)$/, '');
    if (d.path.endsWith('/spriteFrame')) continue; // 加载 SpriteFrame 不需要原图路径
    for (const bp of buildPaths) {
      const bpBase = bp.replace(/\/(texture|spriteFrame)$/, '');
      if (d.kind === 'path' && (dp === bpBase || d.path === bp)) out.push(d);
      if (d.kind === 'dir' && (bp === d.path || bp.startsWith(d.path.replace(/\/$/, '') + '/'))) out.push(d);
    }
    if (img && d.kind === 'path' && img.replace(/\.[a-z]+$/i, '').endsWith(dp) && !out.includes(d)) out.push(d);
  }
  return [...new Set(out)];
}

module.exports = { analyze, parseBuildLog, findBuildLog, VERSION, SCHEMA, KNOWN_ENGINE_ISSUES };
