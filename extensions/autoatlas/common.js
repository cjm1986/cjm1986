'use strict';
// 扩展与构建钩子共用：找构建目录、运行检测、写报告。只读，除报告目录外不写任何文件。
const fs = require('fs');
const path = require('path');
const core = () => require('./core/src/index');

function isBuildDir(d) {
  try { return fs.existsSync(path.join(d, 'src')) && fs.readdirSync(path.join(d, 'src')).some((n) => /^settings(\.[0-9a-f]+)?\.json$/.test(n)); } catch { return false; }
}
function latestBuild(projectDir) {
  const root = path.join(projectDir, 'build');
  let list = [];
  try { list = fs.readdirSync(root).map((n) => path.join(root, n)).filter(isBuildDir); } catch { return null; }
  const t = (d) => { try { const s = fs.readdirSync(path.join(d, 'src')).find((n) => /^settings/.test(n)); return fs.statSync(path.join(d, 'src', s)).mtimeMs; } catch { return 0; } };
  list.sort((a, b) => t(b) - t(a));
  return list[0] || null;
}
function scanAndWrite(projectDir, buildDir) {
  const { run } = core();
  const { toMarkdown, toForumMarkdown } = require('./core/src/report');
  const { loadIgnore, applyIgnore } = require('./core/src/policy');
  const r = run({ projectDir, buildDir: buildDir || null });
  const ig = path.join(projectDir, 'autoatlas.ignore.json');
  if (fs.existsSync(ig)) applyIgnore(r, loadIgnore(ig));
  const out = path.join(projectDir, 'autoatlas-report');
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(r, null, 2));
  fs.writeFileSync(path.join(out, 'report.md'), toMarkdown(r));
  fs.writeFileSync(path.join(out, 'report.forum.md'), toForumMarkdown(r));
  return { r, out };
}
function summaryLine(r) {
  const { fmt } = require('./core/src/report');
  const act = r.items.filter((x) => x.coexist && !x.ignored);
  if (!r.input.buildScanned) return `[AutoAtlas] 图集 ${r.summary.atlases}，成员 ${r.summary.members}（未检查构建）`;
  if (!act.length && !r.coverage.complete) return '[AutoAtlas] ⚠ 扫描不完整，无法确认是否存在双重打包（见报告末尾）';
  if (!act.length && r.items.some((x) => x.coexist)) return `[AutoAtlas] ✓ 没有未忽略的双重打包（已忽略 ${r.items.filter((x) => x.coexist).length} 项）`;
  return act.length ? `[AutoAtlas] ⚠ ${act.length} 张图集图片仍保留原图/原纹理，多占 ${fmt(act.reduce((s, x) => s + x.bytes, 0))}` : `[AutoAtlas] ✓ 未发现双重打包（已入图集 ${r.summary.packed} 张）`;
}
module.exports = { latestBuild, scanAndWrite, summaryLine, isBuildDir };
