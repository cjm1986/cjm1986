'use strict';
const { loadBuild } = require('./build-graph');
const { scanProject } = require('./project');
const { analyze, findBuildLog, VERSION } = require('./analyze');
/** 一站式：工程目录 + 构建目录 → 报告对象（只读）。 */
function run({ projectDir = null, buildDir = null, buildLog = undefined, excludes = [] } = {}) {
  if (!projectDir && !buildDir) throw new Error('需要工程目录或构建目录');
  const g = buildDir ? loadBuild(buildDir) : null;
  const p = projectDir ? scanProject(projectDir, { excludes }) : null;
  const log = buildLog === undefined ? (projectDir ? findBuildLog(projectDir, g && g.platform, buildDir ? require('path').basename(buildDir) : null) : null) : buildLog;
  return analyze({ g, p, buildLog: log, options: { outputName: buildDir ? require('path').basename(buildDir) : null } });
}
module.exports = { run, VERSION };
