'use strict';
/**
 * 构建产物 → 资源引用图（只读）。
 *  - 每个 Bundle 的 config 规范化后，逐个读取 import/ 下的 JSON（独立文件与 pack 合并文件）。
 *  - 依赖边：
 *      编译格式 [ver, sharedUuids, ...]：独立文件 → sharedUuids 全部是该资源的依赖；
 *        pack 文件 → 第 6 段为每个成员一项，成员最后一段是 sharedUuids 下标（精确）；结构不符时回退为「整包成员共享全部依赖」（保守）。
 *      Texture2D 合并包 {type:'cc.Texture2D', data:[[base,[imageUuid]], ...]}：data[i] 对应 packs[i]（精确）。
 *      非编译格式（debug 构建）：收集所有 "__uuid__" 值（保守）。
 *  - 根：场景、所有带 path 的资源（可按路径加载）、settings 中 builtinAssets / preloadAssets、internal Bundle 全部。
 *  - 可达性从根沿依赖边传播。只有「无任何根可达」时才判为不可达（宁可漏报不可误报）。
 */
const fs = require('fs');
const path = require('path');
const { decodeUuid, readSettings, findBundles, attributeBundleFiles } = require('./vendor/buildformat');
const { toPosix } = require('./vendor/util');

const IMPORT_READ_LIMIT = 64 * 1024 * 1024; // 单个 import JSON 超过 64MB 不读取（记为不完整）

function walkFiles(root, errs) {
  const out = [];
  const rec = (dir) => {
    let ents;
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { errs.push(`${toPosix(path.relative(root, dir)) || '.'}（${e.code || e.message}）`); return; }
    ents.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of ents) {
      if (e.name.startsWith('._') || e.name === '.DS_Store') continue; // macOS 元数据
      if (/^\.(git|svn|hg|bzr)$/.test(e.name)) continue;
      const full = path.join(dir, e.name);
      if (e.isSymbolicLink()) { errs.push(`${toPosix(path.relative(root, full))}（符号链接，已跳过）`); continue; }
      if (e.isDirectory()) rec(full);
      else if (e.isFile()) { let size = 0; try { size = fs.statSync(full).size; } catch (er) { errs.push(`${toPosix(path.relative(root, full))}（${er.code}）`); continue; } out.push({ abs: full, rel: toPosix(path.relative(root, full)), size }); }
    }
  };
  rec(root);
  return out;
}

function makeIndex(files) {
  return { files, under(prefix) { const p = prefix + '/'; return files.filter((f) => f.rel.startsWith(p)).map((f) => ({ abs: f.abs, rel: f.rel.slice(p.length), size: f.size })); } };
}

/** 小游戏分包：game.json subpackages；remote/ 为远程；其余主包。web 构建无主包概念（place 仍记 main，budget 标记不适用）。 */
function placement(buildDir, errs) {
  const gj = path.join(buildDir, 'game.json');
  let subs = []; let isMiniGame = false;
  if (fs.existsSync(gj)) {
    isMiniGame = true;
    try {
      const j = JSON.parse(fs.readFileSync(gj, 'utf8'));
      const list = j.subpackages || j.subPackages || [];
      if (Array.isArray(list)) subs = list.filter((s) => s && typeof s.root === 'string').map((s) => ({ name: s.name || s.root, root: toPosix(s.root).replace(/^\.?\/+/, '').replace(/\/$/, '') }));
    } catch (e) { errs.push('game.json 无法解析（分包归属未知）'); }
  }
  const placeOf = (rel) => {
    if (rel === 'remote' || rel.startsWith('remote/')) return { place: 'remote' };
    const s = subs.find((x) => rel === x.root || rel.startsWith(x.root + '/'));
    return s ? { place: 'subpackage', subpackage: s.name } : { place: 'main' };
  };
  return { isMiniGame, subs, placeOf };
}

/** 从一个 import JSON 的文本 + 成员列表推导每个成员的依赖。返回 { byMember: Map<id, Set<id>>, approx: bool } */
function depsOfImport(text, members, isPack) {
  const byMember = new Map(members.map((m) => [m, new Set()]));
  let j; let approx = false; const approxM = new Set();
  try { j = JSON.parse(text); } catch { j = undefined; }
  const addAll = (ids, guess) => { for (const m of members) { if (guess) approxM.add(m); for (const d of ids) byMember.get(m).add(d); } };
  if (Array.isArray(j) && (Array.isArray(j[1]) || j[1] === 0) && typeof j[0] === 'number') {
    const shared = Array.isArray(j[1]) ? j[1].map((x) => decodeUuid(String(x))) : [];
    if (!isPack) addAll(shared);
    else if (Array.isArray(j[5]) && j[5].length === members.length && j[5].every((x) => Array.isArray(x))) {
      j[5].forEach((entry, i) => {
        const idx = entry[entry.length - 1];
        if (Array.isArray(idx) && idx.every((n) => Number.isInteger(n) && n >= 0 && n < shared.length)) for (const n of idx) byMember.get(members[i]).add(shared[n]);
        else { approx = true; approxM.add(members[i]); for (const d of shared) byMember.get(members[i]).add(d); }
      });
    } else { approx = true; addAll(shared, members.length > 1); }
  } else if (j && typeof j === 'object' && !Array.isArray(j) && Array.isArray(j.data) && typeof j.type === 'string') {
    if (j.data.length === members.length) j.data.forEach((entry, i) => { for (const s of collectStrings(entry)) byMember.get(members[i]).add(decodeUuid(s)); });
    else { approx = true; addAll(collectStrings(j.data).map(decodeUuid), members.length > 1); }
  } else {
    approx = true;
    const ids = [];
    for (const m of text.matchAll(/"__uuid__"\s*:\s*"([^"]+)"/g)) ids.push(decodeUuid(m[1]));
    for (const m of text.matchAll(/"([0-9A-Za-z+/=\-@.]{9,64})"/g)) ids.push(decodeUuid(m[1]));
    addAll(ids, true);
  }
  return { byMember, approx, approxMembers: approxM };
}
function collectStrings(x, out = []) {
  if (typeof x === 'string') out.push(x);
  else if (Array.isArray(x)) for (const y of x) collectStrings(y, out);
  else if (x && typeof x === 'object') for (const y of Object.values(x)) collectStrings(y, out);
  return out;
}

function readEngineInfo(buildDir, settings) {
  let engineVersion = null; let platform = null; let debug = null;
  try {
    const dir = path.join(buildDir, 'src');
    const f = fs.readdirSync(dir).find((n) => /^settings(\.[0-9a-z]+)?\.json$/i.test(n));
    if (f) { const s = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); engineVersion = s.CocosEngine || null; platform = (s.engine && s.engine.platform) || null; debug = s.engine ? s.engine.debug : null; }
  } catch { /* ignore */ }
  return { engineVersion, platform, debug };
}

function loadBuild(buildDir) {
  const errs = [];
  if (!fs.existsSync(buildDir) || !fs.statSync(buildDir).isDirectory()) throw new Error(`构建目录不存在：${buildDir}`);
  const files = walkFiles(buildDir, errs);
  const index = makeIndex(files);
  const settings = readSettings(buildDir, index, errs);
  if (!settings) throw new Error(`不是可识别的 Creator 构建目录（缺少可解析的 src/settings*.json）：${buildDir}`);
  const bundles = findBundles(buildDir, settings, index, errs).filter((b) => {
    if (b.declaredVer && b.configVer !== b.declaredVer) { errs.push(`Bundle ${b.name}：settings 声明 config 版本 ${b.declaredVer}，但构建中只有 ${b.configFile}（可能是旧构建残留），该 Bundle 未分析`); return false; }
    return true;
  });
  if (!bundles.length) throw new Error(`构建目录中没有找到任何 Bundle（config*.json）：${buildDir}`);
  const place = placement(buildDir, errs);
  const info = readEngineInfo(buildDir, settings);
  const assets = new Map(); // id -> { id, bundle, path, type, importFiles:[], nativeFiles:[], packs:[], redirect }
  const deps = new Map(); // id -> Set(id)
  let approx = false; const approxIds = new Set(); // 依赖是保守合并得到的资源：只能扩大可达性，不能用来确认关系
  const md5Cache = bundles.some((b) => b.configVer) ;
  const getA = (id) => { let a = assets.get(id); if (!a) { a = { id, bundles: [], importFiles: [], nativeFiles: [], packs: [] }; assets.set(id, a); } return a; };
  const addDep = (from, to) => { if (from === to) return; let s = deps.get(from); if (!s) { s = new Set(); deps.set(from, s); } s.add(to); };
  const packFiles = [];
  const bundleOut = [];
  for (const b of bundles) {
    const recs = attributeBundleFiles(path.join(buildDir, b.dir), b.dir, b.cfg, index);
    const pl = place.placeOf(b.dir);
    bundleOut.push({ name: b.name, dir: b.dir, configFile: b.configFile, ...pl, deps: b.cfg.deps, isZip: b.cfg.isZip });
    for (const [id, inf] of b.cfg.assets) {
      if (inf.redirect) { getA(id).redirectFrom = (getA(id).redirectFrom || []).concat(b.name); continue; }
      const a = getA(id);
      a.bundles.push(b.name);
      if (inf.path) a.path = inf.path, a.pathBundle = b.name;
      if (inf.type) a.type = inf.type;
      if (inf.scene) a.scene = inf.scene;
      if (inf.packs) a.packs.push(...inf.packs.map((p) => b.name + ':' + p));
    }
    for (const r of recs) {
      const fp = place.placeOf(r.file);
      const fileRec = { file: r.file, size: r.size, bundle: b.name, ...fp };
      if (r.role === 'import' || r.role === 'native') {
        for (const id of r.ids) getA(id)[r.role === 'import' ? 'importFiles' : 'nativeFiles'].push(fileRec);
        if (r.role === 'import') packFiles.push({ ...fileRec, members: r.ids, isPack: false });
      } else if (r.role === 'pack') packFiles.push({ ...fileRec, members: r.ids, isPack: true, packId: r.packId });
      else if (r.role === 'stale' || r.role === 'orphan') errs.push(`${r.file}（${r.role === 'stale' ? 'md5 版本与 config 不符的残留文件' : 'config 中无此 id 的残留文件'}，未计入）`);
    }
    if (b.cfg.isZip) errs.push(`Bundle ${b.name} 为 zip 压缩，import 依赖无法逐个读取（结论降级）`);
  }
  for (const pf of packFiles) {
    const abs = path.join(buildDir, pf.file);
    if (pf.size > IMPORT_READ_LIMIT) { errs.push(`${pf.file}（超过 64MB，未解析依赖）`); continue; }
    let text;
    try { text = fs.readFileSync(abs, 'utf8'); } catch (e) { errs.push(`${pf.file}（${e.code}）`); continue; }
    if (!pf.isPack && text.includes('"cc.ImageAsset"')) for (const m of pf.members) getA(m).expectsNative = true;
    const r = depsOfImport(text, pf.members, pf.isPack);
    if (r.approx) approx = true;
    for (const m of r.approxMembers) approxIds.add(m);
    for (const [m, s] of r.byMember) for (const d of s) addDep(m, d);
    if (pf.isPack) for (const m of pf.members) { const a = getA(m); if (!a.packFile) a.packFile = pf.file; (a.packRecs = a.packRecs || []).push({ file: pf.file, place: pf.place, bundle: pf.bundle }); }
  }
  // 校验 config 声明的 import / pack 是否真的在磁盘上（缺失则不能给出可靠结论）
  const packIds = new Set(packFiles.filter((x) => x.isPack).map((x) => x.bundle + ':' + x.packId));
  const missingImports = new Set();
  for (const [id, a] of assets) {
    if (!a.bundles.length) continue;
    if (a.bundles.every((bn) => packIds.has(bn + ':' + id))) continue; // 合并包自身的 id
    // 按 Bundle 分别校验：每个声明它（非 redirect）的 Bundle 都要有自己的 import 或 pack
    for (const bn of new Set(a.bundles)) {
      if (bundles.some((b) => b.name === bn && b.cfg.isZip)) continue;
      const ok = a.importFiles.some((f) => f.bundle === bn) || (a.packRecs || []).some((r) => r.bundle === bn) || a.packs.some((k) => k.startsWith(bn + ':') && packIds.has(k));
      if (!ok) { missingImports.add(id); (a.missingIn = a.missingIn || []).push(bn + ':import'); }
    }
  }
  // native 文件：ImageAsset 必须有原图文件；md5 模式下 config.versions.native 也声明了哪些资源有 native
  for (const b of bundles) {
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(buildDir, b.configFile), 'utf8'));
      const nv = raw.versions && raw.versions.native;
      if (Array.isArray(nv)) for (let k = 0; k < nv.length; k += 2) { const u = typeof nv[k] === 'number' ? raw.uuids[nv[k]] : nv[k]; if (u != null) { const id = decodeUuid(String(u)); if (assets.has(id)) assets.get(id).expectsNative = true; } }
    } catch { /* config 已在前面解析过，这里失败只是少一项校验 */ }
  }
  const missingNatives = new Set();
  for (const [id, a] of assets) if (a.expectsNative) for (const bn of new Set(a.bundles)) if (!a.nativeFiles.some((f) => f.bundle === bn) && !bundles.some((b) => b.name === bn && b.cfg.isZip)) { missingNatives.add(id); (a.missingIn = a.missingIn || []).push(bn + ':native'); }
  if (missingNatives.size) errs.push(`${missingNatives.size} 个资源应有原图/原生文件但构建目录里没有（构建目录可能被裁剪或拷贝不全），相关结论降级为未知`);
  if (missingImports.size) errs.push(`${missingImports.size} 个资源在 config 中声明但 import/pack 文件缺失（构建目录可能被裁剪或拷贝不全），相关结论降级为未知`);
  // 根
  const roots = new Set();
  for (const [id, a] of assets) {
    if (a.path || a.scene) roots.add(id);
    if (a.bundles.includes('internal')) roots.add(id);
  }
  const eng = settingsRaw(buildDir);
  const found = new Set(bundles.map((b) => b.name));
  const remote = new Set(eng.remoteBundles || []);
  const missingBundles = [...new Set([...(eng.projectBundles || []), ...remote])].filter((n) => !found.has(n)).map((n) => ({ name: n, remote: remote.has(n) }));
  for (const m of missingBundles) errs.push(`Bundle ${m.name} 已在 settings 中声明但构建目录里没有找到${m.remote ? '（远程 Bundle，需要把远程服务器上的文件放回 remote/ 才能分析）' : ''}，其中的资源未分析`);
  for (const u of [...(eng.builtinAssets || []), ...(eng.preloadAssets || [])]) roots.add(decodeUuid(String(u)));
  // 可达性
  const reach = new Map(); // id -> 第一个到达它的父（用于解释）
  const queue = [];
  for (const r of roots) { reach.set(r, null); queue.push(r); }
  while (queue.length) {
    const x = queue.shift();
    for (const d of deps.get(x) || []) if (!reach.has(d)) { reach.set(d, x); queue.push(d); }
  }
  // 仅沿精确边的可达集合（保守合并成员的依赖不扩展）：用于确认 A 级引用原因
  const exactReach = new Map([...roots].map((r) => [r, null])); { const q2 = [...roots];
  while (q2.length) { const x = q2.shift(); if (approxIds.has(x)) continue;
    for (const d of deps.get(x) || []) if (!exactReach.has(d)) { exactReach.set(d, x); q2.push(d); } }
  }
  const referrers = new Map();
  for (const [from, s] of deps) for (const to of s) { let r = referrers.get(to); if (!r) { r = new Set(); referrers.set(to, r); } r.add(from); }
  const totalBytes = files.reduce((s, f) => s + f.size, 0);
  const mainBytes = files.filter((f) => place.placeOf(f.rel).place === 'main').reduce((s, f) => s + f.size, 0);
  return {
    buildDir, ...info, md5Cache, isMiniGame: place.isMiniGame, subpackages: place.subs,
    bundles: bundleOut, missingBundles, missingImports, missingNatives, approxIds, assets, deps, referrers, roots, reach, exactReach, approx, errors: errs,
    totalBytes, mainBytes, fileCount: files.length
  };
}

function settingsRaw(buildDir) {
  try {
    const dir = path.join(buildDir, 'src');
    const f = fs.readdirSync(dir).find((n) => /^settings(\.[0-9a-z]+)?\.json$/i.test(n));
    if (!f) return {};
    const s = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    const a = s.assets || {};
    return { builtinAssets: (s.engine && s.engine.builtinAssets) || [], preloadAssets: a.preloadAssets || [], projectBundles: Array.isArray(a.projectBundles) ? a.projectBundles : [], remoteBundles: Array.isArray(a.remoteBundles) ? a.remoteBundles : [] };
  } catch { return {}; }
}

/** 解释可达路径：返回从根到 id 的链（最多 12 跳）。 */
function reachChain(g, id) {
  const chain = []; let x = id; let n = 0;
  const par = g.exactReach && g.exactReach.has(id) ? g.exactReach : g.reach;
  while (x != null && n++ < 12) { chain.unshift(x); x = par.get(x); }
  return chain;
}

module.exports = { loadBuild, depsOfImport, reachChain, walkFiles };
