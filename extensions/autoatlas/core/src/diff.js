'use strict';
/** 两次 report.json 对比（修复前 / 修复后）。只有新报告给出可靠的“非共存”结论时才算已消除。 */
const RELIABLE = new Set(['packed', 'not_packed', 'not_in_build', 'not_used_as_sprite']);
const OPT_KEYS = ['removeTextureInBundle', 'removeImageInBundle', 'removeSpriteAtlasInBundle', 'filterUnused', 'maxWidth', 'maxHeight', 'padding', 'allowRotation', 'forceSquared', 'powerOfTwo', 'format'];

function diffReports(a, b) {
  for (const [n, r] of [['旧', a], ['新', b]]) if (!r || r.tool !== 'autoatlas' || !Array.isArray(r.items)) throw new Error(`${n}报告不是 autoatlas 的 report.json`);
  const warn = [];
  const ia = a.input || {}; const ib = b.input || {};
  if (ia.platform !== ib.platform) warn.push(`构建平台不同：${ia.platform} → ${ib.platform}`);
  if (ia.md5Cache !== ib.md5Cache) warn.push(`md5Cache 设置不同：${ia.md5Cache} → ${ib.md5Cache}（文件名不同不影响结论）`);
  if (ia.engineVersion !== ib.engineVersion) warn.push(`引擎版本：${ia.engineVersion} → ${ib.engineVersion}`);
  if (ia.projectScanned !== ib.projectScanned || ia.buildScanned !== ib.buildScanned) warn.push('两次扫描的输入范围不同（工程/构建是否提供），结果不能直接比较');
  if (!b.coverage.complete) warn.push(`新报告扫描不完整（${b.coverage.reasons.length} 项），“已消除”只统计有可靠证据的项`);
  if (!a.coverage.complete) warn.push('旧报告扫描不完整，“新出现”可能是旧报告漏扫');
  const bn = (r) => new Map((r.input.bundles || []).map((x) => [x.name, x.place]));
  const ba = bn(a); const bb = bn(b);
  for (const [k, v] of ba) if (!bb.has(k)) warn.push(`Bundle ${k} 在新构建中不存在`); else if (bb.get(k) !== v) warn.push(`Bundle ${k} 归属变化：${v} → ${bb.get(k)}`);
  for (const k of bb.keys()) if (!ba.has(k)) warn.push(`新构建多了 Bundle ${k}`);
  for (const m of ib.missingBundles || []) warn.push(`新构建缺少 Bundle ${m.name}（未分析）`);
  const config = [];
  const cmpCfg = !!(ia.projectScanned && ib.projectScanned);
  const atA = new Map((a.atlases || []).map((x) => [x.atlas, x]));
  for (const x of b.atlases || []) {
    const o = atA.get(x.atlas);
    if (!o) { if (cmpCfg) config.push(`新增图集 ${x.atlas}`); continue; }
    for (const k of OPT_KEYS) if (o.options && x.options && o.options[k] !== x.options[k]) config.push(`${x.atlas}：${k} ${o.options[k]} → ${x.options[k]}`);
    if (o.bundle !== x.bundle) config.push(`${x.atlas}：所在 Bundle ${o.bundle} → ${x.bundle}`);
  }
  for (const k of atA.keys()) if (!(b.atlases || []).some((x) => x.atlas === k) && cmpCfg) config.push(`图集 ${k} 已不存在`);
  if (ia.projectScanned && ib.projectScanned === false) config.push('新报告没有扫描工程，无法比较图集配置');
  const A = new Map(a.items.filter((x) => x.coexist).map((x) => [x.id, x]));
  const Ball = new Map(b.items.map((x) => [x.id, x]));
  const B = new Map(b.items.filter((x) => x.coexist).map((x) => [x.id, x]));
  const resolved = []; const uncomparable = [];
  for (const x of A.values()) {
    if (B.has(x.id)) continue;
    const nb = Ball.get(x.id);
    const rec = { id: x.id, bytes: x.bytes, reason: x.reasons[0] };
    if (nb && ib.buildScanned && RELIABLE.has(nb.status) && nb.evidence === 'A') resolved.push({ ...rec, nowStatus: nb.status });
    else uncomparable.push({ ...rec, why: !nb ? '新报告中没有这张图（可能排除了目录、换了工程或扫描不完整）' : `新报告中状态为 ${nb.status}${nb.evidence !== 'A' ? `、证据 ${nb.evidence}` : ''}，无法确认已消除` });
  }
  const added = [...B.values()].filter((x) => !A.has(x.id)).map((x) => ({ id: x.id, bytes: x.bytes, reason: x.reasons[0] }));
  const changed = [...B.values()].filter((x) => A.has(x.id) && (A.get(x.id).bytes !== x.bytes || A.get(x.id).mainBytes !== x.mainBytes || A.get(x.id).reasons.join() !== x.reasons.join())).map((x) => ({ id: x.id, before: A.get(x.id).bytes, after: x.bytes, mainBefore: A.get(x.id).mainBytes, mainAfter: x.mainBytes, reasonBefore: A.get(x.id).reasons.join('+'), reasonAfter: x.reasons.join('+') }));
  const still = [...B.values()].filter((x) => A.has(x.id)).length;
  const sa = a.summary; const sb = b.summary;
  const statusA = new Map(a.items.map((x) => [x.id, x.status]));
  const statusChanged = b.items.filter((x) => statusA.has(x.id) && statusA.get(x.id) !== x.status).map((x) => ({ id: x.id, before: statusA.get(x.id), after: x.status }));
  return {
    tool: 'autoatlas-diff', warnings: warn, configChanges: config,
    before: { generatedAt: a.generatedAt, coexist: sa.coexist, coexistBytes: sa.coexistBytes, buildBytes: ia.buildBytes, buildMainBytes: ia.buildMainBytes, complete: a.coverage.complete },
    after: { generatedAt: b.generatedAt, coexist: sb.coexist, coexistBytes: sb.coexistBytes, buildBytes: ib.buildBytes, buildMainBytes: ib.buildMainBytes, complete: b.coverage.complete },
    delta: { coexist: sb.coexist - sa.coexist, coexistBytes: sb.coexistBytes - sa.coexistBytes, buildBytes: ib.buildBytes != null && ia.buildBytes != null ? ib.buildBytes - ia.buildBytes : null, buildMainBytes: ib.buildMainBytes != null && ia.buildMainBytes != null ? ib.buildMainBytes - ia.buildMainBytes : null },
    resolved, uncomparable, added, changed, still, statusChanged
  };
}
module.exports = { diffReports };
