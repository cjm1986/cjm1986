'use strict';
/** 报告：完整 Markdown（本地使用）与脱敏 Markdown（可直接贴论坛/群）。 */
const REASON = {
  unreachable: '构建依赖图中无引用的原图（可移除性未验证）',
  direct_ref: '被组件直接引用原纹理/原图',
  path_kept: 'Bundle 内保留了可按路径加载的原图/原纹理',
  unknown: '原因不明'
};
/** 论坛版只保留这些引擎组件的引擎字段名，其余一律写「字段」 */
const ENGINE_FIELDS = {
  'cc.Sprite': ['spriteFrame', '_spriteFrame', 'customMaterial'], 'cc.MotionStreak': ['texture', '_texture'],
  'cc.ParticleSystem2D': ['spriteFrame', '_spriteFrame', 'texture', '_texture', 'custom'], 'cc.ParticleSystem': ['renderer', 'mainTexture'],
  'cc.Mask': ['spriteFrame', '_spriteFrame'], 'cc.Button': ['normalSprite', 'pressedSprite', 'hoverSprite', 'disabledSprite', '_normalSprite', '_pressedSprite', '_hoverSprite', '_disabledSprite'],
  'cc.Label': ['font', '_font'], 'cc.RichText': ['imageAtlas', '_imageAtlas'], 'cc.TiledMap': ['_tmxFile'], 'cc.Material': ['_props', 'textures'],
  'cc.MeshRenderer': ['_materials'], 'cc.SkinnedMeshRenderer': ['_materials'], 'cc.PageViewIndicator': ['spriteFrame'], 'cc.EditBox': ['_backgroundImage']
};
const SUB = {
  known_engine_issue: '与引擎已知问题一致',
  bundle_no_cull: '图集未勾选 Bundle 剔除选项',
  kept_despite_cull: '已勾选剔除仍被保留',
  dynamic_load: '脚本中有按路径加载的常量',
  unreferenced_in_graph: '依赖图中无引用但无法排除动态加载'
};
const STATUS = { packed: '已入图集', not_packed: '未入图集', not_in_build: '未进入构建', not_used_as_sprite: '非 SpriteFrame 方式使用', unknown: '无法判断', unchecked: '未检查（无构建）' };
const EVI = { A: 'A 构建产物直接证明', B: 'B 结合工程配置推断', C: 'C 信息不足' };

function fmt(n) {
  if (n == null) return '-';
  const a = Math.abs(n);
  const s = a >= 1048576 ? (a / 1048576).toFixed(2) + ' MB' : a >= 1024 ? (a / 1024).toFixed(1) + ' KB' : a + ' B';
  return (n < 0 ? '-' : '') + s;
}
const esc = (s) => String(s == null ? '' : s).replace(/\|/g, '\\|').replace(/\n/g, ' ');

function header(r, forum) {
  const i = r.input; const s = r.summary;
  const L = [];
  L.push(`# AutoAtlas 双重打包检测报告${forum ? '（已脱敏）' : ''}`);
  L.push('');
  L.push(`- 工具：autoatlas v${r.version}${forum ? '' : ` · 生成于 ${r.generatedAt}`}`);
  L.push(`- 引擎：${i.engineVersion || '未知'} · 平台：${i.platform || '未知'} · md5Cache：${i.md5Cache == null ? '-' : i.md5Cache ? '开' : '关'}${i.buildBytes != null ? ` · 构建总计 ${fmt(i.buildBytes)}${i.isMiniGame ? `（主包 ${fmt(i.buildMainBytes)}）` : ''}` : ''}`);
  if (i.isMiniGame && i.buildMainBytes != null && r.mainLimit) L.push(`- 主包 ${fmt(i.buildMainBytes)} / 上限 ${fmt(r.mainLimit.bytes)}（${r.mainLimit.source}）`);
  L.push(`- 输入：${i.projectScanned ? '工程' : ''}${i.projectScanned && i.buildScanned ? ' + ' : ''}${i.buildScanned ? '构建产物' : ''}${i.buildLog ? ' + 构建日志' : ''}`);
  L.push('');
  const active = r.items.filter((x) => x.coexist && !x.ignored);
  const ignoredN = r.items.filter((x) => x.coexist && x.ignored).length;
  if (!i.buildScanned) L.push('> 未提供构建目录：只列出图集与成员，无法判断是否双重打包。');
  else if (!active.length && !r.coverage.complete) L.push(`> ⚠️ 扫描不完整，**无法确认**是否存在双重打包${ignoredN ? `（另有 ${ignoredN} 项已忽略）` : ''}：见文末「扫描不完整」。`);
  else if (!active.length && ignoredN) L.push(`> ✅ 没有未忽略的双重打包（已忽略 ${ignoredN} 项，仍在构建中）。`);
  else if (!active.length) L.push(`> ✅ 未发现双重打包：${s.packed} 张已入图集的图片在构建中都没有残留原图/原纹理。`);
  else {
    const tot = active.reduce((a, x) => a + x.bytes, 0); const dev = active.reduce((a, x) => a + (x.deviceBytes ?? x.bytes), 0);
    const pl = {}; for (const x of active) for (const [k, v] of Object.entries(x.byPlace || {})) pl[k] = (pl[k] || 0) + v;
    const subKeys = Object.keys(pl).filter((k) => k.startsWith('subpackage:')).sort(); const subAlias = (k) => String(subKeys.indexOf(k) + 1);
    const PN = { main: '主包', subpackage: '分包', remote: '远程' };
    L.push(`> ⚠️ 发现 **${active.length}** 张图片同时以「图集」和「原图/原纹理」进入构建：原图共存 **${fmt(tot)}**${Object.keys(pl).length > 1 || i.isMiniGame ? `（${Object.entries(pl).map(([k, v]) => `${k.startsWith('subpackage:') ? '分包 ' + (forum ? subAlias(k) : k.slice(11)) : PN[k] || k} ${fmt(v)}`).join(' / ')}）` : ''}${dev !== tot ? `，单设备口径 ${fmt(dev)}` : ''}。可移除性未验证，修改后请重新构建复查。${r.coverage.complete ? '' : '（扫描不完整，可能还有遗漏）'}`);
  }
  if (r.knownIssue && active.some((x) => x.reasons.includes('known_engine_issue') || x.reasons.includes('kept_despite_cull'))) L.push(`>\n> ℹ️ ${r.knownIssue.text}`);
  L.push('');
  L.push(`| 图集 | 成员 | 已入图集 | 未入图集 | 未进构建 | 双重打包 | 体积 |`);
  L.push(`|---|---|---|---|---|---|---|`);
  L.push(`| ${s.atlases} | ${s.members} | ${s.packed} | ${s.notPacked} | ${s.notInBuild} | ${s.coexist} | ${fmt(s.coexistBytes)} |`);
  L.push('');
  if (Object.keys(s.byReason).length) {
    L.push('| 原因 | 数量 | 体积 | 其中主包 |'); L.push('|---|---|---|---|');
    for (const [k, v] of Object.entries(s.byReason)) L.push(`| ${REASON[k] || k} | ${v.count} | ${fmt(v.bytes)} | ${fmt(v.mainBytes)} |`);
    L.push('');
  }
  return L;
}

function toMarkdown(r) {
  const L = header(r, false);
  if (r.gate) { L.push('## CI 门禁'); L.push(''); for (const l of r.gate.lines) L.push('- ' + l); L.push(''); }
  const co = r.items.filter((x) => x.coexist);
  if (co.length) {
    L.push('## 双重打包明细'); L.push('');
    for (const it of co) {
      L.push(`### ${it.ignored ? '〔已忽略〕' : ''}${it.id}`);
      L.push('');
      L.push(`- 图集：${it.atlas || '-'} · Bundle：${it.bundle || '-'} · 多占：**${fmt(it.bytes)}**${it.baseline ? ` · 基线：${{ new: '新增', grown: '增长', known: '已知' }[it.baseline]}` : ''}`);
      L.push(`- 原因：${REASON[it.reasons[0]] || it.reasons[0]}${it.reasons.slice(1).map((x) => ` / ${SUB[x] || x}`).join('')}`);
      L.push(`- 证据：共存事实 ${EVI[it.evidence]} · 原因判断 ${EVI[it.causeEvidence] || '-'} · 可移除性：未验证 · 复测：修改后重新构建再跑一次`);
      if (it.ignored) L.push(`- 忽略理由：${it.ignored.reason}${it.ignored.until ? `（至 ${it.ignored.until}）` : ''}`);
      for (const n of it.notes) L.push(`- ${n}`);
      if (it.locations.length) {
        L.push(''); L.push('| 位置 | 节点 | 组件.字段 | 引用的是 |'); L.push('|---|---|---|---|');
        for (const l of it.locations) L.push(`| ${esc(l.file)} | ${esc(l.nodePath || '-')} | ${esc(l.component)}.${esc(l.field)} | ${{ image: '原图 ImageAsset', texture: '原纹理 Texture2D', spriteFrame: 'SpriteFrame（正确）' }[l.target]} |`);
      }
      L.push(''); L.push('**修复建议（工具不会自动修改）：**');
      for (const a of it.actions) L.push(`1. ${a}`);
      L.push('');
      L.push('<details><summary>构建中的残留文件</summary>'); L.push('');
      for (const f of it.files) L.push(`- ${f.file}（${fmt(f.size)}，${f.kind === 'image' ? '原图' : '原纹理'}，${f.place}）`);
      L.push(''); L.push('</details>'); L.push('');
    }
  }
  L.push('## 图集一览'); L.push('');
  L.push('| 图集 | Bundle | 状态 | 成员 | 已入 | 双重 | 图集纹理体积 | 剔除纹理/原图 |'); L.push('|---|---|---|---|---|---|---|---|');
  const AST = { built: '已生成', unknown: '无法判断', partial_unknown: '已生成（部分成员无法判断）', empty: '无成员', not_in_build: '未进构建', not_effective: '⚠️ 未生效', unchecked: '-' };
  for (const a of r.atlases) L.push(`| ${esc(a.atlas)} | ${esc(a.bundle)} | ${AST[a.status]} | ${a.members} | ${a.packed} | ${a.coexist} | ${fmt(a.atlasBytes)} | ${a.bundle === 'main' ? '主包不适用' : `${a.options.removeTextureInBundle ? '✓' : '✗'} / ${a.options.removeImageInBundle ? '✓' : '✗'}`} |`);
  L.push('');
  const others = r.items.filter((x) => !x.coexist && x.status !== 'packed');
  if (others.length) {
    L.push('## 其它成员状态（无需处理，供核对）'); L.push('');
    for (const it of others) L.push(`- ${it.id}：${STATUS[it.status] || it.status}${it.notes.length ? ' — ' + it.notes.join('；') : ''}`);
    L.push('');
  }
  for (const w of r.atlasWarnings) L.push(`- ⚠️ ${w.atlas}：${w.text}`);
  footer(L, r);
  return L.join('\n');
}

function footer(L, r) {
  L.push('## 说明'); L.push('');
  if (!r.coverage.complete) { L.push('**扫描不完整，结论已降级：**'); for (const x of r.coverage.reasons.slice(0, 20)) L.push(`- ${x}`); L.push(''); }
  L.push('- 「双重打包」= 图片已合入自动图集，但构建里仍有它的原图（ImageAsset）或原纹理（Texture2D）文件。');
  L.push('- 证据 A：直接由构建产物的引用关系/文件证明；B：结合工程配置或脚本推断；C：信息不足。');
  L.push('- 本工具只读，不修改工程和构建产物；不建议手工删除构建文件，请按建议修改后重新构建复查。');
  L.push('- 跨 Bundle 重复、未使用资源、主包预算等请用「包体医生」。');
}

/** 脱敏：文件名/目录/节点名/uuid/脚本名全部替换为编号，只保留结构、体积与结论。 */
function toForumMarkdown(r) {
  const alias = new Map(); let ni = 0; let ai = 0; let bi = 0;
  const img = (id) => { if (!alias.has('i:' + id)) alias.set('i:' + id, `图片${String(++ni).padStart(2, '0')}${(/\.[a-z0-9]+$/i.exec(id) || [''])[0]}`); return alias.get('i:' + id); };
  const atl = (id) => { if (!id) return '-'; if (!alias.has('a:' + id)) alias.set('a:' + id, `图集${String.fromCharCode(65 + (ai++ % 26))}${ai > 26 ? ai : ''}`); return alias.get('a:' + id); };
  const bun = (n) => { if (!n || ['main', 'resources', 'internal'].includes(n)) return n || '-'; if (!alias.has('b:' + n)) alias.set('b:' + n, `bundle${++bi}`); return alias.get('b:' + n); };
  const comp = (c) => (/^cc\.[A-Za-z0-9]+$/.test(c) ? c : c === '预制体实例覆盖' || c === '(节点)' ? c : '自定义组件');
  const fileKind = (f) => (/\.scene$/.test(f) ? '场景' : /\.prefab$/.test(f) ? '预制体' : /\.anim$/.test(f) ? '动画' : /\.mtl$/.test(f) ? '材质' : '资源');
  const L = header(r, true);
  const co = r.items.filter((x) => x.coexist && !x.ignored);
  if (co.length) {
    L.push('| 图片 | 图集 | Bundle | 多占 | 原因 | 证据 | 引用位置 |'); L.push('|---|---|---|---|---|---|---|');
    for (const it of co) {
      const locs = it.locations.filter((l) => l.target !== 'spriteFrame');
      const sfl = it.locations.filter((l) => l.target === 'spriteFrame');
      const fld = (l) => ((ENGINE_FIELDS[l.component] || []).includes(String(l.field)) ? l.field : '字段');
      const where = locs.length ? locs.map((l) => `${fileKind(l.file)}·${(l.nodePath || '').split('/').filter(Boolean).length}级节点·${comp(l.component)}.${fld(l)}→${l.target === 'texture' ? 'Texture2D' : 'ImageAsset'}`).join('<br>') : sfl.length ? `仅 SpriteFrame 引用 ×${sfl.length}` : '-';
      L.push(`| ${img(it.id)} | ${atl(it.atlas)} | ${bun(it.bundle)} | ${fmt(it.bytes)} | ${REASON[it.reasons[0]] || it.reasons[0]}${it.reasons.slice(1).map((x) => ' / ' + (SUB[x] || x)).join('')} | ${it.evidence}/${it.causeEvidence || '-'} | ${where} |`);
    }
    L.push('');
  }
  L.push('| 图集 | Bundle | 状态 | 成员 | 已入 | 双重 | 剔除纹理/原图 |'); L.push('|---|---|---|---|---|---|---|');
  for (const a of r.atlases) L.push(`| ${atl(a.atlas)} | ${bun(a.bundle)} | ${a.status} | ${a.members} | ${a.packed} | ${a.coexist} | ${a.bundle === 'main' ? '-' : `${a.options.removeTextureInBundle ? '✓' : '✗'}/${a.options.removeImageInBundle ? '✓' : '✗'}`} |`);
  L.push('');
  if (!r.coverage.complete) L.push(`> 扫描不完整（${r.coverage.reasons.length} 项），结论已降级。`);
  L.push('> 已脱敏：文件名、目录、节点名、脚本名、uuid 均已替换为编号。由 autoatlas（免费、只读）生成。');
  return L.join('\n');
}

function toDiffMarkdown(d) {
  const L = ['# AutoAtlas 构建对比', ''];
  for (const w of d.warnings) L.push(`> ⚠️ ${w}`);
  if (d.warnings.length) L.push('');
  L.push('| | 修复前 | 修复后 | 变化 |'); L.push('|---|---|---|---|');
  L.push(`| 双重打包图片 | ${d.before.coexist} | ${d.after.coexist} | ${d.delta.coexist >= 0 ? '+' : ''}${d.delta.coexist} |`);
  L.push(`| 双重打包体积 | ${fmt(d.before.coexistBytes)} | ${fmt(d.after.coexistBytes)} | ${fmt(d.delta.coexistBytes)} |`);
  if (d.delta.buildBytes != null) L.push(`| 构建总体积 | ${fmt(d.before.buildBytes)} | ${fmt(d.after.buildBytes)} | ${fmt(d.delta.buildBytes)} |`);
  if (d.delta.buildMainBytes != null) L.push(`| 主包体积 | ${fmt(d.before.buildMainBytes)} | ${fmt(d.after.buildMainBytes)} | ${fmt(d.delta.buildMainBytes)} |`);
  L.push('');
  if (d.resolved.length) { L.push(`## ✅ 已消除（${d.resolved.length}）`); for (const x of d.resolved) L.push(`- ${x.id}（${fmt(x.bytes)}，原因：${REASON[x.reason] || x.reason}）`); L.push(''); }
  if (d.uncomparable && d.uncomparable.length) { L.push(`## ❔ 无法比较（${d.uncomparable.length}）`); for (const x of d.uncomparable) L.push(`- ${x.id}（旧 ${fmt(x.bytes)}）：${x.why}`); L.push(''); }
  if (d.configChanges && d.configChanges.length) { L.push('## 配置变化（结果变化可能来自这里）'); for (const x of d.configChanges) L.push(`- ${x}`); L.push(''); }
  if (d.added.length) { L.push(`## ⚠️ 新出现（${d.added.length}）`); for (const x of d.added) L.push(`- ${x.id}（${fmt(x.bytes)}，原因：${REASON[x.reason] || x.reason}）`); L.push(''); }
  if (d.changed.length) { L.push(`## 变化（${d.changed.length}）`); for (const x of d.changed) L.push(`- ${x.id}：${fmt(x.before)} → ${fmt(x.after)}${x.mainBefore !== x.mainAfter ? `（主包 ${fmt(x.mainBefore)} → ${fmt(x.mainAfter)}）` : ''}${x.reasonBefore !== x.reasonAfter ? `，原因 ${x.reasonBefore} → ${x.reasonAfter}` : ''}`); L.push(''); }
  if (d.statusChanged.length) { L.push('## 成员状态变化'); for (const x of d.statusChanged) L.push(`- ${x.id}：${STATUS[x.before] || x.before} → ${STATUS[x.after] || x.after}`); L.push(''); }
  L.push(`仍存在：${d.still} 项。`);
  return L.join('\n');
}

module.exports = { toMarkdown, toForumMarkdown, toDiffMarkdown, fmt, REASON };
