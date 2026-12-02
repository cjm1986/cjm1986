'use strict';
const { scanAndWrite, summaryLine } = require('./common');
const PKG = 'autoatlas';

exports.onAfterBuild = async function (options, result) {
  const opt = options && options.packages && options.packages[PKG];
  if (!opt || !opt.postBuildCheck) return;
  try {
    const projectDir = (typeof Editor !== 'undefined' && Editor.Project && Editor.Project.path) || null;
    const dest = (result && result.dest) || null;
    if (!projectDir || !dest) { console.warn('[AutoAtlas] 构建后检测跳过：拿不到工程或输出目录'); return; }
    const { r, out } = scanAndWrite(projectDir, dest);
    const act = r.items.filter((x) => x.coexist && !x.ignored);
    (act.length ? console.warn : console.log)(summaryLine(r) + `，报告：${out}`);
    try { Editor.Message.send(PKG, 'report-updated'); } catch { /* 面板可选 */ }
    for (const it of act.slice(0, 20)) console.warn(`[AutoAtlas]   ${it.id}  [${it.reasons.join(',')}]`);
  } catch (e) {
    console.warn('[AutoAtlas] 构建后检测出错（不影响构建）：' + e.message);
  }
};
