// vendored from 包体医生 product/src/buildformat.js（只读复制，勿在此修改核心语义；同步时整体覆盖）
'use strict';
/**
 * Cocos Creator 3.x 构建产物格式解析（只读）。
 * 解析规则逐条对照 cocos-engine v3.8.0 运行时源码：
 *  - cocos/asset/asset-manager/config.ts      processOptions / _initPath / _initPackage / _initVersion / _initRedirect
 *  - cocos/core/utils/decode-uuid.ts          22 位 base64 压缩 uuid 解码
 *  - cocos/asset/asset-manager/url-transformer.ts combine(): `${base}/${uuid.slice(0,2)}/${uuid}${.ver}${ext}`，ttf 为 `${uuid}${.ver}/${name}`
 *  - cocos/asset/asset-manager/downloader.ts  bundle 配置 `config.${ver}.json` / `index.${ver}.js`
 *  - platforms/minigame/common/engine/AssetManager.js  isZip → `res.${zipVersion}.zip`
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { walk, toPosix, readJsonSafe, readJsonStatus } = require('./util');

const BASE64_KEYS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
const B64 = new Array(123).fill(64);
for (let i = 0; i < 64; i++) B64[BASE64_KEYS.charCodeAt(i)] = i;
const HEX = '0123456789abcdef';

/** 与 engine decodeUuid 等价：只解码 22 位主体，保留 @子资源后缀；其他长度原样返回。 */
function decodeUuid(s) {
  s = String(s);
  const [main] = s.split('@');
  if (main.length !== 22) return s;
  let hex = main[0] + main[1];
  for (let i = 2; i < 22; i += 2) {
    const l = B64[main.charCodeAt(i)]; const r = B64[main.charCodeAt(i + 1)];
    hex += HEX[l >> 2] + HEX[((l & 3) << 2) | (r >> 4)] + HEX[r & 0xf];
  }
  const u = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  return s.replace(main, u);
}
/** decodeUuid 的逆运算（用于生成回归样本）。 */
function encodeUuid(u) {
  const [main, ...rest] = String(u).split('@');
  const hex = main.replace(/-/g, '');
  if (hex.length !== 32) return u;
  let out = hex.slice(0, 2);
  for (let i = 2; i < 32; i += 3) {
    const v = parseInt(hex.slice(i, i + 3), 16);
    out += BASE64_KEYS[v >> 6] + BASE64_KEYS[v & 63];
  }
  return [out, ...rest].join('@');
}

/**
 * 按 processOptions 语义把 config.json 规范化：uuid 全部解码；release(debug:false) 下 paths/scenes/packs/versions/redirect 中的数字是 uuids 下标；
 * debug 下这些字段直接写 uuid（可能是压缩形式）。
 */
function normalizeConfig(raw) {
  const debug = raw.debug !== false;
  const rawUuids = raw.uuids || [];
  const uuids = rawUuids.map(decodeUuid);
  const byRaw = new Map(rawUuids.map((u, i) => [String(u), uuids[i]]));
  const ref = (x) => {
    if (!debug && (typeof x === 'number' || /^\d+$/.test(String(x))) && uuids[Number(x)] !== undefined) return uuids[Number(x)];
    if (byRaw.has(String(x))) return byRaw.get(String(x));
    return decodeUuid(x);
  };
  const types = raw.types || [];
  const assets = new Map(); // uuid -> info
  const get = (u) => { let a = assets.get(u); if (!a) { a = { uuid: u }; assets.set(u, a); } return a; };
  for (const u of uuids) get(u);
  for (const [k, v] of Object.entries(raw.paths || {})) {
    const u = ref(k); const a = get(u);
    a.path = v[0]; a.type = !debug && typeof v[1] === 'number' ? types[v[1]] || String(v[1]) : v[1]; a.isSubAsset = v.length === 3;
  }
  const scenes = {};
  for (const [name, u] of Object.entries(raw.scenes || {})) { scenes[name] = ref(u); get(scenes[name]).scene = name; }
  const packs = {};
  for (const [pid, members] of Object.entries(raw.packs || {})) {
    packs[pid] = members.map(ref);
    for (const m of packs[pid]) (get(m).packs = get(m).packs || []).push(pid);
  }
  const versions = { import: new Map(), native: new Map() };
  for (const folder of ['import', 'native']) {
    const e = (raw.versions && raw.versions[folder]) || [];
    for (let i = 0; i + 1 < e.length; i += 2) {
      const k = String(e[i]);
      const id = packs[k] ? k : ref(e[i]);
      versions[folder].set(id, String(e[i + 1]));
    }
  }
  const deps = raw.deps || [];
  const redirect = new Map();
  const r = raw.redirect || [];
  for (let i = 0; i + 1 < r.length; i += 2) {
    const u = ref(r[i]);
    const target = typeof r[i + 1] === 'number' || /^\d+$/.test(String(r[i + 1])) ? deps[Number(r[i + 1])] : r[i + 1];
    redirect.set(u, target);
    get(u).redirect = target;
  }
  for (const [ext, list] of Object.entries(raw.extensionMap || {})) for (const u of list) get(ref(u)).extension = ext;
  return {
    name: raw.name, debug, importBase: raw.importBase || 'import', nativeBase: raw.nativeBase || 'native',
    deps, uuids, assets, scenes, packs, versions, redirect,
    isZip: !!raw.isZip, zipVersion: raw.zipVersion || null, hasPreloadScript: !!raw.hasPreloadScript
  };
}

/** 读取 settings：3.6+ 为 src/settings[.ver].json（分类嵌套）；更早为 src/settings[.ver].js（window._CCSettings 扁平）。 */
function readSettings(buildDir, index, errs) {
  const dir = path.join(buildDir, 'src');
  // v0.6.2：有扫描索引时只读取索引内的普通文件（索引已跳过符号链接与排除目录）
  let names;
  if (index) names = index.files.filter((f) => /^src\/[^/]+$/.test(f.rel)).map((f) => f.rel.slice(4));
  else {
    if (!fs.existsSync(dir)) return null;
    try { names = fs.readdirSync(dir); } catch (e) { if (errs) errs.push(`src/（${e.code || e.message}）`); return null; }
  }
  const jsonName = names.find((n) => /^settings(\.[0-9a-z]+)?\.json$/i.test(n));
  if (jsonName) {
    const st = readJsonStatus(path.join(dir, jsonName));
    if (st.value && typeof st.value === 'object' && !Array.isArray(st.value)) {
      try { return normalizeSettings(st.value, `src/${jsonName}`, 'json-nested'); } catch (e) { if (errs) errs.push(`src/${jsonName}（${e.code === 'EBADSETTINGS' ? e.message : '结构无效'}）`); }
    } else if (errs) errs.push(`src/${jsonName}（${st.error === 'read' ? st.code : st.error ? '无法解析' : '结构无效'}）`);
  }
  const jsName = names.find((n) => /^settings(\.[0-9a-z]+)?\.js$/i.test(n));
  if (jsName) {
    try {
      const ctx = { window: {}, globalThis: {} }; ctx.self = ctx.window;
      vm.runInNewContext(fs.readFileSync(path.join(dir, jsName), 'utf8'), ctx, { timeout: 200 });
      const s = ctx.window._CCSettings || ctx._CCSettings;
      if (s && typeof s === 'object' && !Array.isArray(s)) {
        try { return normalizeSettings(s, `src/${jsName}`, 'js-flat'); } catch (e) { if (errs) errs.push(`src/${jsName}（${e.code === 'EBADSETTINGS' ? e.message : '结构无效'}）`); return null; }
      }
      if (errs) errs.push(`src/${jsName}（未找到有效 _CCSettings）`);
    } catch (e) { if (errs) errs.push(`src/${jsName}（${e.code || '无法解析'}）`); }
  }
  return null;
}
function normalizeSettings(s, file, format) {
  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const nested = format === 'json-nested' || isObj(s.engine) || s.assets !== undefined;
  const A = nested ? (s.assets === undefined ? {} : s.assets) : s;
  // v0.6.3：被消费字段逐项校验（显式 null 也视为无效，仅缺省字段按未知处理）；类型异常抛出 → readSettings 记为「结构无效」（统计不完整），不中止扫描
  const bad = (k) => { const e = new Error(`settings.${k} 结构无效`); e.code = 'EBADSETTINGS'; throw e; };
  if (!A || typeof A !== 'object' || Array.isArray(A)) bad('assets');
  const strArr = (k) => { const v = A[k]; if (v === undefined) return; if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) bad(k); };
  strArr('remoteBundles'); strArr('projectBundles');
  if (A.subpackages !== undefined && (!Array.isArray(A.subpackages) || A.subpackages.some((x) => typeof x !== 'string' && !(isObj(x) && typeof x.name === 'string')))) bad('subpackages');
  if (A.preloadBundles !== undefined && (!Array.isArray(A.preloadBundles) || A.preloadBundles.some((x) => typeof x !== 'string' && !(x && typeof x === 'object' && typeof x.bundle === 'string')))) bad('preloadBundles');
  if (A.bundleVers !== undefined && (!isObj(A.bundleVers) || Object.values(A.bundleVers).some((x) => typeof x !== 'string'))) bad('bundleVers');
  if (A.server !== undefined && typeof A.server !== 'string') bad('server');
  for (const k of ['engine', 'physics', 'launch', 'splashScreen']) if (s[k] !== undefined && !isObj(s[k])) bad(k);
  const typed = (o, k, t, name) => { if (o && o[k] !== undefined && typeof o[k] !== t) bad(name); };
  typed(s.splashScreen, 'base64src', 'string', 'splashScreen.base64src');
  typed(s.engine, 'debug', 'boolean', 'engine.debug'); typed(s.physics, 'physicsEngine', 'string', 'physics.physicsEngine');
  typed(s.launch, 'launchScene', 'string', 'launch.launchScene'); typed(s, 'CocosEngine', 'string', 'CocosEngine');
  if (!nested) { typed(s, 'debug', 'boolean', 'debug'); typed(s, 'launchScene', 'string', 'launchScene'); }
  const subs = (Array.isArray(A.subpackages) ? A.subpackages : []).map((x) => (typeof x === 'string' ? x : x && x.name)).filter(Boolean);
  return {
    file, format: nested ? 'json-nested' : 'js-flat',
    engineVersion: s.CocosEngine || null,
    debug: nested ? (s.engine ? !!s.engine.debug : null) : (s.debug === undefined ? null : !!s.debug),
    physicsEngine: nested ? (s.physics && s.physics.physicsEngine) || null : null,
    remoteBundles: A.remoteBundles || [], subpackages: subs, bundleVers: A.bundleVers || {},
    preloadBundles: (A.preloadBundles || []).map((x) => (typeof x === 'string' ? x : x.bundle)),
    projectBundles: A.projectBundles || [], server: A.server || '',
    launchScene: nested ? (s.launch && s.launch.launchScene) || null : s.launchScene || null,
    splashBase64Bytes: nested && s.splashScreen && s.splashScreen.base64src ? s.splashScreen.base64src.length : 0
  };
}

/** 读取 zip 中央目录（不解压）。 */
function readZipEntries(file) {
  try {
    const buf = fs.readFileSync(file);
    let eocd = -1;
    for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) return null;
    const n = buf.readUInt16LE(eocd + 10); let off = buf.readUInt32LE(eocd + 16);
    const out = [];
    for (let k = 0; k < n; k++) {
      if (buf.readUInt32LE(off) !== 0x02014b50) break;
      const csize = buf.readUInt32LE(off + 20), usize = buf.readUInt32LE(off + 24);
      const nl = buf.readUInt16LE(off + 28), el = buf.readUInt16LE(off + 30), cl = buf.readUInt16LE(off + 32);
      const name = buf.toString('utf8', off + 46, off + 46 + nl);
      if (!name.endsWith('/')) out.push({ name, compressed: csize, uncompressed: usize });
      off += 46 + nl + el + cl;
    }
    return out;
  } catch { return null; }
}

const ASSET_FILE_RE = /^(.+?)(?:\.([0-9a-f]{5,32}))?\.([a-z0-9]+)$/i;

/** 解析一个 bundle 目录下的物理文件 → 归属（config/index/zip/pack/import/native/orphan/stale）。 */
function attributeBundleFiles(bundleDir, relPrefix, cfg, index) {
  const files = index ? index.under(relPrefix) : walk(bundleDir).map((f) => ({ abs: f, rel: toPosix(path.relative(bundleDir, f)), size: fs.statSync(f).size }));
  const out = [];
  for (const f of files) {
    const full = relPrefix + '/' + f.rel;
    const parts = f.rel.split('/');
    const base = parts[parts.length - 1];
    let rec = { file: full, size: f.size, role: 'other', ids: [], evidence: 'A' };
    if (parts.length === 1 && /^config(\.[0-9a-z]+)?\.json$/i.test(base)) rec.role = 'config';
    else if (parts.length === 1 && /^index(\.[0-9a-z]+)?\.js$/i.test(base)) rec.role = 'script';
    else if (parts.length === 1 && /^res(\.[0-9a-z]+)?\.zip$/i.test(base)) {
      rec.role = 'zip';
      const entries = readZipEntries(f.abs) || [];
      rec.zipEntries = entries.length; rec.zipUncompressed = entries.reduce((s, e) => s + e.uncompressed, 0);
      rec.ids = [...cfg.assets.keys()].filter((u) => !cfg.redirect.has(u));
    } else if ((parts[0] === cfg.importBase || parts[0] === cfg.nativeBase) && parts.length >= 3) {
      const folder = parts[0] === cfg.importBase ? 'import' : 'native';
      // ttf: native/xx/<uuid>[.ver]/<name>.ttf
      let id; let ver = null;
      if (parts.length === 4) { const m = /^(.+?)(?:\.([0-9a-f]{5,32}))?$/i.exec(parts[2]); id = m[1]; ver = m[2] || null; }
      else { const m = ASSET_FILE_RE.exec(base); id = m ? m[1] : base; ver = m ? m[2] || null : null; if (m && !cfg.assets.has(id) && !cfg.packs[id] && cfg.assets.has(m[1] + '.' + m[2])) { id = m[1] + '.' + m[2]; ver = null; } }
      const expectVer = cfg.versions[folder].get(id) || null;
      if (folder === 'import' && cfg.packs[id]) { rec.role = 'pack'; rec.ids = cfg.packs[id]; rec.packId = id; }
      else if (cfg.assets.has(id)) { rec.role = folder; rec.ids = [id]; }
      else { rec.role = 'orphan'; rec.ids = [id]; rec.evidence = 'A'; rec.note = 'config.json 中不存在该 id（可能是旧构建残留或非 Creator 生成）'; }
      if (rec.role !== 'orphan' && (expectVer || ver) && expectVer !== ver) {
        rec.role = 'stale'; rec.note = `md5 版本不匹配：文件 .${ver || '(无)'}，config 期望 .${expectVer || '(无)'}，运行时不会加载此文件`;
      }
      rec.ver = ver;
    }
    out.push(rec);
  }
  return out;
}

/** 找出所有 bundle：assets/<name>、subpackages/<name>、remote/<name>（以及任意含 Creator config 的目录）。 */
function findBundles(buildDir, settings, index, errs) {
  const found = [];
  const cands = index ? index.files.filter((x) => !/(^|\/)(import|native)\//.test(x.rel)).map((x) => x.abs) : walk(buildDir, [], (rel, isDir) => isDir && /(^|\/)(import|native)$/.test(rel));
  // v0.6.2：同一目录可能有多个 config.<ver>.json（旧构建残留）——先按目录收集，再优先选 settings.bundleVers 声明的版本
  const byDir = new Map();
  for (const f of cands) {
    const rel = toPosix(path.relative(buildDir, f));
    if (!/(^|\/)config(\.[0-9a-z]+)?\.json$/i.test(rel)) continue;
    const dir = path.posix.dirname(rel);
    const st = readJsonStatus(f);
    // v0.6.2：读取失败一律记录；解析失败只在 Bundle 位置（assets/、subpackages/、remote/ 下的 <bundle>/config*.json）记录，避免普通 config.json 误报
    const bundleLike = /^(assets|subpackages|remote)\/[^/]+\/config(\.[0-9a-z]+)?\.json$/i.test(rel);
    if (errs && st.error === 'read') errs.push(`${rel}（${st.code}，Bundle 归属可能缺失）`);
    else if (errs && st.error === 'parse' && bundleLike) errs.push(`${rel}（无法解析，Bundle 归属可能缺失）`);
    const raw = st.value;
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.uuids) || !('importBase' in raw || 'nativeBase' in raw)) {
      if (errs && !st.error && bundleLike) errs.push(`${rel}（结构无法识别，Bundle 归属可能缺失）`);
      continue;
    }
    if (!byDir.has(dir)) byDir.set(dir, []);
    byDir.get(dir).push({ rel, raw });
  }
  for (const [dir, list] of [...byDir.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    list.sort((a, b) => a.rel.localeCompare(b.rel));
    const nameOf = (x) => x.raw.name || path.posix.basename(dir);
    const verOf = (x) => (/config\.([0-9a-z]+)\.json$/i.exec(x.rel) || [])[1] || null;
    const declaredOf = (x) => (settings && settings.bundleVers ? settings.bundleVers[nameOf(x)] || null : null);
    const pick = list.find((x) => declaredOf(x) && verOf(x) === declaredOf(x)) || list[0];
    const name = nameOf(pick);
    // v0.6.2 第 5 轮：规范化失败（成员结构异常）→ 记录并跳过该 Bundle，不中止扫描
    let cfg;
    try { cfg = normalizeConfig(pick.raw); } catch (e) { if (errs) errs.push(`${pick.rel}（结构无法识别，Bundle 归属可能缺失）`); continue; }
    found.push({ name, dir, configFile: pick.rel, configVer: verOf(pick), declaredVer: declaredOf(pick), cfg,
      otherConfigs: list.filter((x) => x !== pick).map((x) => x.rel) });
  }
  return found;
}

module.exports = { decodeUuid, encodeUuid, normalizeConfig, readSettings, normalizeSettings, readZipEntries, attributeBundleFiles, findBundles };
