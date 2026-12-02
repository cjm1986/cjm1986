// vendored from 包体医生 product/src/util.js（只读复制，勿在此修改核心语义；同步时整体覆盖）
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

// 版本库元数据目录：任何扫描（工程 / 构建产物）都不应计入，直接剪枝不进入
const VCS_DIRS = new Set(['.svn', '.git', '.hg', '.bzr']);

function walk(dir, out = [], ignore = () => false, root = dir) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const e of entries) {
    const full = path.join(dir, e.name);
    const rel = toPosix(path.relative(root, full));
    if (e.isDirectory() && VCS_DIRS.has(e.name)) continue;
    if (ignore(rel, e.isDirectory())) continue;
    if (e.isDirectory()) walk(full, out, ignore, root);
    else if (e.isFile()) out.push(full);
  }
  return out;
}

function toPosix(p) { return p.split(path.sep).join('/'); }

function md5File(file) {
  try { return crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex'); } catch { return null; }
}

/** v0.6.2：区分读取失败与解析失败 → { value, error: null|'read'|'parse', code } */
function readJsonStatus(file) {
  let txt;
  try { txt = fs.readFileSync(file, 'utf8'); } catch (e) { return { value: null, error: 'read', code: e.code || e.message }; }
  try { return { value: JSON.parse(txt), error: null }; } catch (e) { return { value: null, error: 'parse', code: 'JSON' }; }
}

function readJsonSafe(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

/** Minimal glob -> RegExp: supports **, *, ? */
function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        i++;
        if (glob[i + 1] === '/') { i++; re += '(?:.*/)?'; } else re += '.*';
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else if ('\\^$+.()|{}[]'.includes(c)) re += '\\' + c;
    else re += c;
  }
  return new RegExp('^' + re + '$');
}

function makeMatcher(globs) {
  const res = (globs || []).map(globToRegExp);
  return (rel) => res.some((r) => r.test(rel));
}

function formatBytes(n) {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1024 / 1024).toFixed(2) + ' MB';
}

function isPow2(n) { return n > 0 && (n & (n - 1)) === 0; }

/**
 * 用户排除目录 → 判断函数 (relToProject, isDir)。
 *  - 不含 '/' 的条目：任意层级同名目录，如 "svn_repo"、"art_src"
 *  - 含 '/' 的条目：相对工程根的目录路径（可省略 assets/ 前缀），如 "assets/third/old"
 *  - 含 * ? 的条目：按 glob 匹配目录路径
 */
function makeDirExcluder(list) {
  const names = new Set(), prefixes = [], globs = [];
  for (let raw of list || []) {
    if (typeof raw !== 'string') continue;
    let e = raw.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
    if (!e) continue;
    if (/[*?]/.test(e)) { globs.push(globToRegExp(e.startsWith('assets/') || e.startsWith('**') ? e : 'assets/' + e)); continue; }
    if (!e.includes('/')) { names.add(e); continue; }
    prefixes.push(e.startsWith('assets/') ? e : 'assets/' + e);
  }
  return (rel, isDir) => {
    if (!isDir) return false;
    const name = rel.slice(rel.lastIndexOf('/') + 1);
    if (names.has(name)) return true;
    if (prefixes.some((p) => rel === p || rel.startsWith(p + '/'))) return true;
    return globs.some((g) => g.test(rel));
  };
}

/** v0.6.3：流式 MD5（不把整个文件读进内存）。返回 { hex } 或 { error: code }。 */
function hashFileStream(file, signal) {
  return new Promise((resolve) => {
    const h = crypto.createHash('md5');
    if (signal && signal.aborted) { resolve({ aborted: true }); return; } // 取消在建流之前判断，避免无人监听的 open 错误
    let s;
    try { s = fs.createReadStream(file, { highWaterMark: 1024 * 1024 }); } catch (e) { resolve({ error: e.code || e.message }); return; }
    const onAbort = () => s.destroy(abortError());
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    const done = (r) => { if (signal) signal.removeEventListener('abort', onAbort); resolve(r); };
    s.on('data', (c) => h.update(c));
    s.on('error', (e) => done(e && e.name === 'AbortError' ? { aborted: true } : { error: e.code || e.message }));
    s.on('end', () => done({ hex: h.digest('hex') }));
  });
}
function abortError() { const e = new Error('扫描已取消'); e.name = 'AbortError'; return e; }
/** 有界并发流式哈希：返回 Map(abs → hex|null)，errors Map(abs → code)。取消时抛 AbortError。 */
async function hashMany(files, { concurrency = 8, signal, onProgress } = {}) {
  const out = new Map(); const errors = new Map();
  let i = 0, done = 0, bytes = 0;
  const list = [...new Set(files.map((f) => (typeof f === "string" ? f : f.abs)))].map((abs) => ({ abs }));
  const worker = async () => {
    while (i < list.length) {
      if (signal && signal.aborted) return;
      const f = list[i++];
      const r = await hashFileStream(f.abs, signal);
      if (r.aborted) return;
      if (r.hex) out.set(f.abs, r.hex); else { out.set(f.abs, null); errors.set(f.abs, r.error); }
      done++;
      if (onProgress && (done % 50 === 0 || done === list.length)) onProgress({ files: done, total: list.length });
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, list.length)) }, worker));
  if (signal && signal.aborted) throw abortError();
  return { hashes: out, errors };
}
module.exports = { hashFileStream, hashMany, abortError, VCS_DIRS, makeDirExcluder, UUID_RE, walk, toPosix, md5File, readJsonSafe, readJsonStatus, globToRegExp, makeMatcher, formatBytes, isPow2 };
