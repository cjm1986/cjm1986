'use strict';
/** 忽略清单 / 基线 / CI 阈值。全部只作用于报告对象，不修改工程。 */
const fs = require('fs');

function parseSize(s) {
  const m = /^\s*(\d+(?:\.\d+)?)\s*(b|kb|k|mb|m)?\s*$/i.exec(String(s));
  if (!m) throw new Error(`无法识别的体积：${s}（示例：0、200KB、1.5MB）`);
  const n = Number(m[1]); const u = (m[2] || 'b').toLowerCase();
  return Math.round(n * (u.startsWith('m') ? 1048576 : u.startsWith('k') ? 1024 : 1));
}

/** 忽略清单：{ schemaVersion:1, ignore:[{ image:'assets/a.png' | 'assets/dir/', reason:'必填', until?:'YYYY-MM-DD' }] } */
function loadIgnore(file) {
  let j;
  try { j = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { throw new Error(`忽略清单无法读取：${file}（${e.code || 'JSON 无法解析'}）`); }
  const list = Array.isArray(j) ? j : j.ignore;
  if (!Array.isArray(list)) throw new Error('忽略清单格式：{ "ignore": [ { "image": "assets/…", "reason": "…" } ] }');
  return list.map((x, i) => {
    if (!x || typeof x.image !== 'string' || !x.image.trim()) throw new Error(`忽略清单第 ${i + 1} 项缺少 image`);
    if (typeof x.reason !== 'string' || !x.reason.trim()) throw new Error(`忽略清单第 ${i + 1} 项（${x.image}）必须写 reason：为什么可以接受这份重复`);
    if (x.until && !/^\d{4}-\d{2}-\d{2}$/.test(x.until)) throw new Error(`忽略清单第 ${i + 1} 项 until 格式应为 YYYY-MM-DD`);
    return { image: x.image.replace(/\\/g, '/').trim(), reason: x.reason.trim(), until: x.until || null };
  });
}

function applyIgnore(report, rules, today = new Date().toISOString().slice(0, 10)) {
  const used = new Set();
  for (const it of report.items) {
    if (!it.coexist) continue;
    const r = rules.find((x) => (x.image.endsWith('/') ? String(it.id).startsWith(x.image) : it.id === x.image || it.uuid === x.image));
    if (!r) continue;
    used.add(r);
    if (r.until && r.until < today) { it.ignoreExpired = { reason: r.reason, until: r.until }; continue; }
    it.ignored = { reason: r.reason, until: r.until };
  }
  report.ignoreRules = rules.map((r) => ({ ...r, matched: used.has(r) }));
  return report;
}

const inMain = (x) => (x.files || []).some((f) => f.place === 'main') || (x.packPlaces || []).includes('main') || (x.mainBytes || 0) > 0;
function applyBaseline(report, baseline) {
  if (!baseline || baseline.tool !== 'autoatlas' || !Array.isArray(baseline.items)) throw new Error('基线文件不是 autoatlas 报告（report.json）');
  const old = new Map(baseline.items.filter((x) => x.coexist).map((x) => [x.id, x]));
  for (const it of report.items) {
    if (!it.coexist) continue;
    const o = old.get(it.id);
    if (!o) { it.baseline = 'new'; continue; }
    it.baselineInMain = inMain(o); it.baselineBytes = o.bytes; it.baselineMainBytes = o.mainBytes || 0;
    it.baseline = it.bytes > o.bytes || (it.mainBytes || 0) > (o.mainBytes || 0) ? 'grown' : 'known';
  }
  report.baseline = { generatedAt: baseline.generatedAt, engineVersion: baseline.input && baseline.input.engineVersion, coexist: baseline.summary.coexist, coexistBytes: baseline.summary.coexistBytes };
  return report;
}

/** 门禁计费：无基线=全部；有基线=新增项全额 + 增长项只计增量（按 scope 分别比较）。 */
function chargeOf(it, scope, hasBaseline) {
  const cur = scope === 'main' ? (it.mainBytes || 0) : it.bytes;
  if (!hasBaseline || it.baseline === 'new' || !it.baseline) return cur;
  const old = scope === 'main' ? (it.baselineMainBytes || 0) : (it.baselineBytes || 0);
  return Math.max(0, cur - old);
}

/** 计算 CI 门禁：返回 { failed, lines } */
function gate(report, { failOver = null, scope = 'all', failOnNew = false, failOnIncomplete = false } = {}) {
  if (failOnNew && !report.baseline) throw new Error('--fail-on-new 需要同时提供 --baseline');
  const active = report.items.filter((x) => x.coexist && !x.ignored);
  const hb = !!report.baseline;
  const bytes = active.reduce((s, x) => s + chargeOf(x, scope, hb), 0);
  const lines = []; let failed = false;
  if (failOver != null) {
    const over = bytes > failOver;
    lines.push(`${over ? '✗' : '✓'} 双重打包体积${hb ? '（相对基线：新增项全额 + 增长项增量）' : ''}${scope === 'main' ? '（仅主包）' : ''} ${bytes} B，阈值 ${failOver} B`);
    failed = failed || over;
  }
  if (failOnNew) {
 const inScope = (x) => scope !== 'main' || inMain(x);
    const n = active.filter((x) => (x.baseline === 'new' && inScope(x)) || (scope === 'main' && x.baseline && x.baseline !== 'new' && inMain(x) && !x.baselineInMain) || (x.baseline === 'grown' && chargeOf(x, scope, true) > 0));
    lines.push(`${n.length ? '✗' : '✓'} 相对基线新增/增长 ${n.length} 项${n.length ? '：' + n.slice(0, 5).map((x) => x.id).join('、') : ''}`);
    failed = failed || n.length > 0;
  }
  if (failOnIncomplete && !report.coverage.complete) { lines.push('✗ 扫描不完整：' + report.coverage.reasons.slice(0, 3).join('；')); failed = true; }
  const expired = report.items.filter((x) => x.ignoreExpired);
  if (expired.length) lines.push(`! ${expired.length} 条忽略规则已过期，已重新计入`);
  report.gate = { failed, bytes, scope, lines };
  return report.gate;
}

module.exports = { parseSize, loadIgnore, applyIgnore, applyBaseline, gate };
