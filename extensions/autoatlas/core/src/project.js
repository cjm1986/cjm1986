'use strict';
/**
 * 工程侧扫描（只读）：图集 .pac、成员图片、Bundle 归属、场景/预制体/动画等序列化引用（精确到节点路径与组件字段）、脚本中的常量加载路径。
 */
const fs = require('fs');
const path = require('path');
const { walkFiles } = require('./build-graph');
const { scanScriptText } = require('./vendor/dynamic');

const SERIALIZED_EXT = new Set(['.scene', '.prefab', '.anim', '.mtl', '.json', '.atlas', '.labelatlas', '.fnt', '.pmtl', '.animask', '.graph', '.physics-material', '.effect']);
const SCRIPT_EXT = new Set(['.ts', '.js']);
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
/** Creator 类 id（脚本组件 __type__）：保留前 5 位十六进制 + 其余 base64（23 字符）。 */
function compressClassId(uuid) {
  const hex = uuid.replace(/-/g, '');
  if (hex.length !== 32) return null;
  let out = hex.slice(0, 5);
  for (let i = 5; i < 32; i += 3) { const v = parseInt(hex.slice(i, i + 3), 16); out += B64[v >> 6] + B64[v & 63]; }
  return out;
}

function readJson(abs, errs, rel) {
  try { return JSON.parse(fs.readFileSync(abs, 'utf8')); } catch (e) { errs.push(`${rel}（${e.code || 'JSON 无法解析'}）`); return null; }
}

function scanProject(projectDir, { excludes = [] } = {}) {
  const errs = [];
  const assetsDir = path.join(projectDir, 'assets');
  if (!fs.existsSync(assetsDir)) throw new Error(`未找到 assets 目录：${assetsDir}（请传入 Cocos Creator 工程根目录）`);
  const ex = excludes.map((e) => String(e).replace(/\\/g, '/').replace(/^\.?\/+/, '').replace(/\/+$/, '')).filter(Boolean).map((e) => (e.startsWith('assets/') ? e : 'assets/' + e));
  const all = walkFiles(assetsDir, errs).map((f) => ({ ...f, rel: 'assets/' + f.rel }))
    .filter((f) => !f.rel.split('/').includes('node_modules'))
    .filter((f) => !ex.some((e) => f.rel === e || f.rel.startsWith(e + '/') || f.rel.startsWith(e + '.meta')));
  const metas = new Map(); // assetRel -> meta
  const byUuid = new Map(); // uuid -> { rel, meta }
  for (const f of all) {
    if (!f.rel.endsWith('.meta')) continue;
    const m = readJson(f.abs, errs, f.rel); if (!m || !m.uuid) continue;
    const rel = f.rel.slice(0, -5);
    metas.set(rel, m);
    byUuid.set(m.uuid, { rel, meta: m });
    for (const sm of Object.values(m.subMetas || {})) if (sm && sm.uuid) byUuid.set(sm.uuid, { rel, meta: m, sub: sm });
  }
  // Bundle 归属：最近的 isBundle 目录
  const bundleDirs = [];
  for (const [rel, m] of metas) if (m.importer === 'directory' && m.userData && m.userData.isBundle) bundleDirs.push({ dir: rel, name: m.userData.bundleName || path.posix.basename(rel), configID: m.userData.bundleConfigID || null, compression: m.userData.compressionType || null });
  bundleDirs.sort((a, b) => b.dir.length - a.dir.length);
  const bundleOf = (rel) => { const b = bundleDirs.find((d) => rel.startsWith(d.dir + '/')); return b ? b.name : 'main'; };
  // 图片
  const images = new Map(); // uuid -> image
  for (const [rel, m] of metas) {
    if (m.importer !== 'image') continue;
    const subs = Object.values(m.subMetas || {});
    const tex = subs.find((s) => s.importer === 'texture');
    const sf = subs.find((s) => s.importer === 'sprite-frame');
    const ud = (sf && sf.userData) || {};
    images.set(m.uuid, { uuid: m.uuid, rel, texId: tex ? tex.uuid : null, sfId: sf ? sf.uuid : null, type: (m.userData && m.userData.type) || null,
      width: ud.rawWidth || null, height: ud.rawHeight || null, trimW: ud.width || null, trimH: ud.height || null, packable: ud.packable !== false, bundle: bundleOf(rel) });
  }
  // 图集
  const pacs = [];
  for (const [rel, m] of metas) if (m.importer === 'auto-atlas') {
    const ud = m.userData || {};
    pacs.push({ uuid: m.uuid, rel, dir: path.posix.dirname(rel), bundle: bundleOf(rel), members: [],
      options: { maxWidth: ud.maxWidth, maxHeight: ud.maxHeight, padding: ud.padding, allowRotation: ud.allowRotation, forceSquared: ud.forceSquared, powerOfTwo: ud.powerOfTwo, filterUnused: ud.filterUnused,
        removeTextureInBundle: ud.removeTextureInBundle, removeImageInBundle: ud.removeImageInBundle, removeSpriteAtlasInBundle: ud.removeSpriteAtlasInBundle, format: ud.format } });
  }
  pacs.sort((a, b) => b.dir.length - a.dir.length);
  for (const img of images.values()) {
    const p = pacs.find((x) => img.rel.startsWith(x.dir + '/'));
    if (p) { p.members.push(img.uuid); img.pac = p.uuid; }
  }
  pacs.sort((a, b) => (a.rel < b.rel ? -1 : 1));
  // 脚本类 id → 脚本文件
  const classIds = new Map();
  for (const [rel, m] of metas) if (m.importer === 'typescript' || m.importer === 'javascript') { const c = compressClassId(m.uuid); if (c) classIds.set(c, rel); }
  // 序列化引用
  const refs = new Map(); // targetUuid -> [{file, nodePath, component, field}]
  const addRef = (u, r) => { let l = refs.get(u); if (!l) { l = []; refs.set(u, l); } l.push(r); };
  const scripts = [];
  for (const f of all) {
    if (f.rel.endsWith('.meta')) continue;
    const ext = path.extname(f.rel).toLowerCase();
    if (SCRIPT_EXT.has(ext) && !f.rel.endsWith('.d.ts')) { scripts.push(f); continue; }
    if (!SERIALIZED_EXT.has(ext)) continue;
    if (f.size > 64 * 1024 * 1024) { errs.push(`${f.rel}（超过 64MB，未解析引用）`); continue; }
    let text; try { text = fs.readFileSync(f.abs, 'utf8'); } catch (e) { errs.push(`${f.rel}（${e.code}）`); continue; }
    if (!text.includes('__uuid__')) continue;
    let j; try { j = JSON.parse(text); } catch { errs.push(`${f.rel}（JSON 无法解析，引用未计入）`); continue; }
    for (const r of serializedRefs(j, classIds)) addRef(r.uuid, { file: f.rel, ...r, uuid: undefined });
  }
  // 脚本常量路径（带行号）
  const dynamic = [];
  const unresolved = [];
  for (const f of scripts) {
    let text; try { text = fs.readFileSync(f.abs, 'utf8'); } catch (e) { errs.push(`${f.rel}（${e.code}）`); continue; }
    const r = scanScriptText(text, f.rel);
    const lineOf = (s) => { const i = text.indexOf(s); return i < 0 ? null : text.slice(0, i).split('\n').length; };
    for (const p of r.constPaths) dynamic.push({ kind: 'path', path: p, file: f.rel, line: lineOf(p) });
    for (const p of r.loadDirs) dynamic.push({ kind: 'dir', path: p, file: f.rel, line: lineOf(p) });
    for (const u of r.unresolved) unresolved.push({ file: f.rel, kind: u.kind, snippet: u.snippet });
    // 按 uuid 加载（loadAny 等）：脚本里出现的 uuid 字面量
    for (const m of text.matchAll(/['"`]([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:@[0-9a-z]+)?)['"`]/gi)) dynamic.push({ kind: 'uuid', uuid: m[1].toLowerCase(), file: f.rel, line: lineOf(m[1]) });
  }
  return { projectDir, images, pacs, bundles: bundleDirs, refs, dynamic, unresolved, byUuid, errors: errs, creatorVersion: readCreatorVersion(projectDir) };
}

function readCreatorVersion(projectDir) {
  try { const p = JSON.parse(fs.readFileSync(path.join(projectDir, 'package.json'), 'utf8')); return (p.creator && p.creator.version) || null; } catch { return null; }
}

/** 序列化 JSON（场景/预制体等对象数组）中的 __uuid__ 引用 → 节点路径 + 组件 + 字段。 */
function serializedRefs(j, classIds) {
  const out = [];
  const arr = Array.isArray(j) ? j : [j];
  const nameOfType = (t) => (t && classIds.has(t) ? `${path.posix.basename(classIds.get(t)).replace(/\.(ts|js)$/, '')}（脚本）` : t || '?');
  // 反向 __id__ 边，用于找「所属节点」
  const parentOf = new Map();
  arr.forEach((o, i) => walkObj(o, [], (v, p) => { if (v && typeof v === 'object' && typeof v.__id__ === 'number' && !parentOf.has(v.__id__) && p[0] !== '_parent' && p[0] !== 'node') parentOf.set(v.__id__, i); }));
  const isNode = (o) => o && (o.__type__ === 'cc.Node' || o.__type__ === 'cc.Scene');
  const nodePath = (idx) => {
    const names = []; let x = idx; let n = 0;
    while (x != null && arr[x] && n++ < 64) {
      const o = arr[x];
      if (o.__type__ === 'cc.Scene') break;
      names.unshift(o._name || '?');
      x = o._parent ? o._parent.__id__ : null;
    }
    return names.join('/');
  };
  const owningNode = (idx) => {
    let x = idx; let n = 0;
    while (x != null && n++ < 32) {
      const o = arr[x];
      if (!o) return null;
      if (isNode(o)) return x;
      if (o.node && typeof o.node.__id__ === 'number') return o.node.__id__;
      x = parentOf.get(x);
    }
    return null;
  };
  // 预制体实例覆盖：CCPropertyOverrideInfo 的 targetInfo.localID → 实例
  arr.forEach((o, i) => {
    if (!o || typeof o !== 'object') return;
    walkObj(o, [], (v, p) => {
      if (!v || typeof v !== 'object' || typeof v.__uuid__ !== 'string') return;
      const ni = owningNode(i);
      const rec = { uuid: v.__uuid__, field: p.join('.'), component: isNode(o) ? '(节点)' : nameOfType(o.__type__), nodePath: ni != null ? nodePath(ni) : null, expectedType: v.__expectedType__ || null };
      if (o.__type__ === 'cc.CCPropertyOverrideInfo') {
        rec.component = '预制体实例覆盖';
        rec.field = Array.isArray(o.propertyPath) ? o.propertyPath.join('.') : rec.field;
      }
      if (o.__type__ === 'cc.SceneAsset' || o.__type__ === 'cc.Prefab') return; // 资源头，不是节点上的引用
      out.push(rec);
    });
  });
  return out;
}
function walkObj(o, p, cb) {
  if (!o || typeof o !== 'object') return;
  cb(o, p);
  if (typeof o.__uuid__ === 'string' || typeof o.__id__ === 'number') return;
  if (Array.isArray(o)) o.forEach((v, i) => walkObj(v, p.concat(String(i)), cb));
  else for (const [k, v] of Object.entries(o)) if (k !== '__type__') walkObj(v, p.concat(k), cb);
}

module.exports = { scanProject, serializedRefs, compressClassId };
