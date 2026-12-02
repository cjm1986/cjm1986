// vendored from 包体医生 product/src/dynamic.js（只读复制，勿在此修改核心语义；同步时整体覆盖）
'use strict';
/**
 * 动态加载路径扫描（正则 + 浅层启发式，非完整 TS AST）。
 * 只提取「可确定」的常量路径；无法解析的表达式记入 unresolved，供 needs_review。
 */
const PATH_LIT = String.raw`['"\`]([^'"\`\n]+)['"\`]`;

function scanScriptText(text, fileHint = '') {
  const constPaths = new Set();
  const loadDirs = new Set();
  const bundles = new Set();
  const scenes = new Set();
  const unresolved = [];

  const addPath = (p) => {
    if (!p || p.includes('${') || p.includes('{')) return false;
    const clean = p.replace(/^\/+/, '').replace(/\\/g, '/');
    if (!clean || clean.length > 260) return false;
    constPaths.add(clean);
    return true;
  };

  const markUnresolved = (kind, snippet) => {
    unresolved.push({ kind, file: fileHint || null, snippet: String(snippet).slice(0, 120) });
  };
  // 首参必须是「完整」的字面量：'prefix/' + name 这类拼接不是常量路径，记为未解析
  const LIT_RE = new RegExp(`^\\s*${PATH_LIT}(?=\\s*(?:,|$))`);
  const litOf = (arg) => arg.match(LIT_RE);

  // resources.load / resources.loadDir
  for (const m of text.matchAll(/\bresources\s*\.\s*load(?:Dir)?\s*\(\s*([^)]{0,200})/g)) {
    const arg = m[1];
    const lit = litOf(arg);
    if (lit) {
      if (/\.loadDir\s*\(/.test(m[0]) || /loadDir/.test(m[0].slice(0, 40))) loadDirs.add(lit[1]);
      else addPath(lit[1]);
    } else if (/^\s*[A-Za-z_$]/.test(arg) || /\+/.test(arg) || /`/.test(arg) && /\$\{/.test(arg)) {
      markUnresolved('resources.load_nonconst', m[0]);
    }
  }
  // fix loadDir detection: separate pass
  for (const m of text.matchAll(/\bresources\s*\.\s*loadDir\s*\(\s*([^)]{0,200})/g)) {
    const lit = litOf(m[1]);
    if (lit) loadDirs.add(lit[1]);
    else markUnresolved('resources.loadDir_nonconst', m[0]);
  }
  for (const m of text.matchAll(/\bresources\s*\.\s*load\s*\(\s*([^)]{0,200})/g)) {
    const lit = litOf(m[1]);
    if (lit) addPath(lit[1]);
    else if (!/^\s*\)/.test(m[1])) markUnresolved('resources.load_nonconst', m[0]);
  }

  // assetManager.loadBundle('name')
  for (const m of text.matchAll(/\bassetManager\s*\.\s*loadBundle\s*\(\s*([^)]{0,200})/g)) {
    const lit = litOf(m[1]);
    if (lit) bundles.add(lit[1]);
    else markUnresolved('loadBundle_nonconst', m[0]);
  }

  // bundle.load / bundle.loadDir — 任意标识符.load（常见：bundle.load('x')）
  for (const m of text.matchAll(/\b([A-Za-z_$][\w$]*)\s*\.\s*load(?:Dir)?\s*\(\s*([^)]{0,200})/g)) {
    const recv = m[1];
    if (recv === 'resources' || recv === 'assetManager') continue;
    const isDir = /\.loadDir\s*\(/.test(m[0]);
    const lit = litOf(m[2]);
    if (lit) {
      if (isDir) loadDirs.add(lit[1]);
      else addPath(lit[1]);
    } else markUnresolved(isDir ? 'bundle.loadDir_nonconst' : 'bundle.load_nonconst', m[0]);
  }

  // director.loadScene / loadScene(
  for (const m of text.matchAll(/\b(?:director\s*\.\s*)?loadScene\s*\(\s*([^)]{0,200})/g)) {
    const lit = litOf(m[1]);
    if (lit) scenes.add(lit[1]);
    else markUnresolved('loadScene_nonconst', m[0]);
  }

  // 常量字符串拼接：'a/' + 'b' 或 "a" + "b"（仅字面量相加，不做变量）
  for (const m of text.matchAll(/['"]([^'"\n]+)['"]\s*\+\s*['"]([^'"\n]+)['"]/g)) {
    addPath(m[1] + m[2]);
  }
  // 模板字面量无插值：`foo/bar`
  for (const m of text.matchAll(/`([^`${}\n]+)`/g)) addPath(m[1]);

  // 简单数组字面量路径：['a/b', "c/d"]
  for (const m of text.matchAll(/\[\s*((?:['"][^'"\n]+['"]\s*,?\s*){1,40})\]/g)) {
    for (const lit of m[1].matchAll(/['"]([^'"\n]+)['"]/g)) {
      if (lit[1].includes('/') || lit[1].length >= 3) addPath(lit[1]);
    }
  }

  // 含 ${} 的模板字符串在 load 调用附近
  for (const m of text.matchAll(/\.(?:load|loadDir|loadBundle|loadScene)\s*\(\s*`[^`]*\$\{[^`]*`/g)) {
    markUnresolved('template_interpolation', m[0]);
  }

  return {
    constPaths: [...constPaths],
    loadDirs: [...loadDirs],
    bundles: [...bundles],
    scenes: [...scenes],
    unresolved
  };
}

function scanScripts(scriptAssets) {
  const merged = { constPaths: new Set(), loadDirs: new Set(), bundles: new Set(), scenes: new Set(), unresolved: [] };
  for (const a of scriptAssets) {
    let text = '';
    try { text = require('fs').readFileSync(a.path, 'utf8'); } catch { continue; }
    const r = scanScriptText(text, a.rel || a.path);
    for (const p of r.constPaths) merged.constPaths.add(p);
    for (const p of r.loadDirs) merged.loadDirs.add(p);
    for (const p of r.bundles) merged.bundles.add(p);
    for (const p of r.scenes) merged.scenes.add(p);
    for (const u of r.unresolved) merged.unresolved.push(u);
  }
  return {
    constPaths: [...merged.constPaths],
    loadDirs: [...merged.loadDirs],
    bundles: [...merged.bundles],
    scenes: [...merged.scenes],
    unresolved: merged.unresolved.slice(0, 100)
  };
}

/** 判断 loadPath / 文件是否被动态扫描结果覆盖 */
function matchesDynamic(loadPath, baseName, dyn) {
  const hits = [];
  const candidates = [loadPath, baseName].filter(Boolean);
  for (const p of dyn.constPaths) {
    for (const c of candidates) {
      if (p === c || p.endsWith('/' + c) || p.endsWith(c)) hits.push({ type: 'const_path', path: p });
    }
  }
  for (const d of dyn.loadDirs) {
    if (loadPath === d || (loadPath && loadPath.startsWith(d.replace(/\/$/, '') + '/'))) {
      hits.push({ type: 'loadDir', path: d });
    }
  }
  return hits;
}

module.exports = { scanScriptText, scanScripts, matchesDynamic };
