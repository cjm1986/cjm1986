'use strict';
// Creator 3.x 扩展入口。核心逻辑在 ./core（与 CLI 相同代码），这里只做菜单与面板。
const path = require('path');
const { latestBuild, scanAndWrite, summaryLine } = require('./common');
let last = null;

function report(r, out) {
  last = { report: r, out };
  console[r.items.some((x) => x.coexist && !x.ignored) ? 'warn' : 'log'](summaryLine(r) + `，报告：${path.join(out, 'report.md')}`);
  try { Editor.Message.send('autoatlas', 'panel-refresh'); } catch { /* panel optional */ }
  try { Editor.Panel.open('autoatlas'); } catch { /* ignore */ }
}

exports.methods = {
  runLatest() {
    try {
      const p = Editor.Project.path; const b = latestBuild(p);
      if (!b) { console.warn('[AutoAtlas] build/ 下没有找到构建结果，请先构建；现在只检查图集配置'); }
      const { r, out } = scanAndWrite(p, b); report(r, out);
    } catch (e) { console.error('[AutoAtlas] ' + e.message); }
  },
  runProject() {
    try { const { r, out } = scanAndWrite(Editor.Project.path, null); report(r, out); } catch (e) { console.error('[AutoAtlas] ' + e.message); }
  },
  openPanel() { try { Editor.Panel.open('autoatlas'); } catch (e) { console.error('[AutoAtlas] ' + e.message); } },
  getReport() {
    // 以磁盘上的 report.json 为准：构建后检测（在构建进程里运行）也会写这个文件，避免面板显示旧结果
    try { return JSON.parse(require('fs').readFileSync(path.join(Editor.Project.path, 'autoatlas-report', 'report.json'), 'utf8')); } catch { return last ? last.report : null; }
  },
  reportUpdated() { try { Editor.Message.send('autoatlas', 'panel-refresh'); } catch { /* panel optional */ } },
  async openReportDir() {
    const d = path.join(Editor.Project.path, 'autoatlas-report');
    if (!require('fs').existsSync(d)) return false;
    try { await require('electron').shell.openPath(d); return true; } catch (e) { console.error('[AutoAtlas] ' + e.message); return false; }
  },
  async locate(uuid) {
    // 只改变选中状态，不修改资源
    if (typeof uuid !== 'string' || !/^[0-9a-f-]{36}(@[0-9a-z]+)?$/i.test(uuid)) return false;
    try { Editor.Selection.clear('asset'); } catch { /* ignore */ }
    Editor.Selection.select('asset', uuid);
    try { Editor.Message.send('assets', 'twinkle', uuid); } catch { /* optional */ }
    return true;
  }
};
exports.load = function () {};
exports.unload = function () { last = null; };
