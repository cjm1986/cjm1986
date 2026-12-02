const Fs = require('fs');
const Path = require('path');
const { spawn, spawnSync } = require('child_process');
const {
  EXT_ROOT,
  findNodeExecutable,
  detectAndSaveNode,
  getDefaultNodeHint
} = require('./node-finder');

const SHARP_PATH = Path.join(EXT_ROOT, 'node_modules', 'sharp');
const WORKER_SCRIPT = Path.join(EXT_ROOT, 'scripts', 'compress-worker.js');

/**
 * 构建 sharp 加载测试脚本
 */
function buildSharpTestScript() {
  const sharpRequire = JSON.stringify(SHARP_PATH);
  return 'require(' + sharpRequire + '); process.stdout.write("ok")';
}

/**
 * 检测 sharp 是否可用（通过系统 Node 子进程验证）
 */
function checkSharpAvailable() {
  const nodeModulesDir = Path.join(EXT_ROOT, 'node_modules');
  if (!Fs.existsSync(nodeModulesDir)) {
    const installHint = process.platform === 'win32'
      ? '运行 install.bat'
      : '运行 ./install.sh';
    return {
      ok: false,
      error: 'node_modules 不存在。请在扩展目录执行 npm install 或 ' + installHint
    };
  }
  if (!Fs.existsSync(SHARP_PATH)) {
    return {
      ok: false,
      error: 'sharp 未安装。请在 extensions/Citrus_ImageCompression 目录执行 npm install'
    };
  }
  if (!Fs.existsSync(WORKER_SCRIPT)) {
    return {
      ok: false,
      error: '压缩脚本缺失: scripts/compress-worker.js'
    };
  }

  const detected = detectAndSaveNode();
  const nodePath = detected.path;

  if (!nodePath) {
    const hint = getDefaultNodeHint();
    return {
      ok: false,
      error: '未找到 Node.js。请点击「自动检测」或「浏览」手动选择 node（常见路径: ' + hint + '）'
    };
  }

  const testResult = spawnSync(nodePath, ['-e', buildSharpTestScript()], {
    cwd: EXT_ROOT,
    encoding: 'utf8',
    timeout: 20000,
    windowsHide: true
  });

  if (testResult.status !== 0) {
    const detail = (testResult.stderr || testResult.stdout || '').trim();
    let error = 'sharp 在 Node.js 中加载失败: ' + detail;
    if (process.platform === 'linux' || process.platform === 'darwin') {
      error += '\n请在扩展目录重新执行: npm install';
    }
    return {
      ok: false,
      error: error,
      nodePath: nodePath
    };
  }

  return {
    ok: true,
    nodePath: nodePath,
    nodeVersion: detected.version || null,
    platform: process.platform
  };
}

/**
 * 通过系统 Node 子进程压缩单张图片
 */
function compressImage(options) {
  const nodePath = findNodeExecutable();
  if (!nodePath) {
    return Promise.resolve({
      success: false,
      error: '未找到 Node.js。请在面板中手动选择 node 可执行文件'
    });
  }

  return new Promise(function (resolve) {
    const configJson = JSON.stringify(options);

    const child = spawn(nodePath, [WORKER_SCRIPT, configJson], {
      cwd: EXT_ROOT,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: Object.assign({}, process.env, {
        PATH: process.env.PATH || ''
      })
    });

    let stdout = '';
    let stderr = '';

    child.stdout.on('data', function (chunk) {
      stdout += chunk.toString();
    });
    child.stderr.on('data', function (chunk) {
      stderr += chunk.toString();
    });

    child.on('error', function (err) {
      resolve({ success: false, error: err.message || String(err) });
    });

    child.on('close', function (code) {
      if (code !== 0) {
        resolve({
          success: false,
          error: stderr.trim() || ('压缩进程退出，代码: ' + code)
        });
        return;
      }

      try {
        resolve(JSON.parse(stdout.trim()));
      } catch (e) {
        resolve({
          success: false,
          error: '压缩结果解析失败: ' + stdout
        });
      }
    });
  });
}

module.exports = {
  checkSharpAvailable,
  compressImage
};
