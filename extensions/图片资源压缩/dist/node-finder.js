const Fs = require('fs');
const Path = require('path');
const Os = require('os');
const { spawnSync } = require('child_process');

/** 扩展根目录 */
const EXT_ROOT = Path.join(__dirname, '..');
const NODE_CONFIG_FILE = Path.join(EXT_ROOT, 'node-path.json');

/** 手动/自动检测到的 Node 路径缓存 */
let cachedNodePath = null;

/**
 * 读取保存的 Node 路径配置
 * @returns {string|null}
 */
function readSavedNodePath() {
  try {
    if (!Fs.existsSync(NODE_CONFIG_FILE)) {
      return null;
    }
    const data = JSON.parse(Fs.readFileSync(NODE_CONFIG_FILE, 'utf8'));
    if (data && data.nodePath && Fs.existsSync(data.nodePath)) {
      return data.nodePath;
    }
  } catch (e) {
    // ignore
  }
  return null;
}

/**
 * 保存 Node 路径到配置文件
 * @param {string} nodePath
 */
function saveNodePath(nodePath) {
  Fs.writeFileSync(NODE_CONFIG_FILE, JSON.stringify({ nodePath: nodePath }, null, 2), 'utf8');
  cachedNodePath = nodePath;
}

/**
 * 清除 Node 路径缓存
 */
function clearNodeCache() {
  cachedNodePath = null;
}

/**
 * 验证 node 可执行文件是否有效
 * @param {string} nodePath
 * @returns {boolean}
 */
function verifyNodeExecutable(nodePath) {
  if (!nodePath || !Fs.existsSync(nodePath)) {
    return false;
  }
  try {
    const result = spawnSync(nodePath, ['-v'], {
      encoding: 'utf8',
      timeout: 5000,
      windowsHide: true
    });
    return result.status === 0;
  } catch (e) {
    return false;
  }
}

/**
 * 获取 Node 版本号
 * @param {string} nodePath
 * @returns {string|null}
 */
function getNodeVersion(nodePath) {
  try {
    const result = spawnSync(nodePath, ['-v'], {
      encoding: 'utf8',
      timeout: 5000,
      windowsHide: true
    });
    if (result.status === 0) {
      return (result.stdout || '').trim();
    }
  } catch (e) {
    // ignore
  }
  return null;
}

/**
 * 从 Windows 注册表读取环境变量
 */
function readRegValue(key, name) {
  try {
    const result = spawnSync('reg', ['query', key, '/v', name], {
      encoding: 'utf8',
      timeout: 5000,
      windowsHide: true,
      shell: true
    });
    if (result.status !== 0 || !result.stdout) {
      return null;
    }
    const match = result.stdout.match(new RegExp(name + '\\s+REG_\\w+\\s+(.+)', 'i'));
    return match ? match[1].trim() : null;
  } catch (e) {
    return null;
  }
}

/**
 * 展开 Windows 环境变量
 */
function expandWinEnv(value) {
  if (!value) return value;
  return value.replace(/%([^%]+)%/g, function (_, name) {
    return process.env[name] || readRegValue('HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment', name) || ('%' + name + '%');
  });
}

/**
 * 通过 shell 解析 node 路径（macOS / Linux）
 * @returns {string|null}
 */
function resolveNodeViaShell() {
  const shells = process.platform === 'darwin'
    ? ['/bin/zsh', '/bin/bash', 'sh']
    : ['sh', '/bin/bash', '/bin/zsh'];

  for (let i = 0; i < shells.length; i++) {
    const shell = shells[i];
    if (shell !== 'sh' && !Fs.existsSync(shell)) {
      continue;
    }
    try {
      const result = spawnSync(shell, ['-lc', 'command -v node'], {
        encoding: 'utf8',
        timeout: 8000
      });
      if (result.status === 0 && result.stdout) {
        const p = result.stdout.trim().split('\n')[0].trim();
        if (p && Fs.existsSync(p)) {
          return p;
        }
      }
    } catch (e) {
      // try next shell
    }
  }
  return null;
}

/**
 * 扫描 nvm 安装的 node 版本（取最新）
 * @returns {string[]}
 */
function findNvmNodePaths() {
  const home = process.env.HOME || Os.homedir();
  const nvmDir = process.env.NVM_DIR || Path.join(home, '.nvm');
  const versionsDir = Path.join(nvmDir, 'versions', 'node');
  const paths = [];

  try {
    if (!Fs.existsSync(versionsDir)) {
      return paths;
    }
    const versions = Fs.readdirSync(versionsDir).sort().reverse();
    versions.forEach(function (ver) {
      const nodePath = Path.join(versionsDir, ver, 'bin', 'node');
      if (Fs.existsSync(nodePath)) {
        paths.push(nodePath);
      }
    });
  } catch (e) {
    // ignore
  }

  return paths;
}

/**
 * 收集 macOS / Linux 上可能的 node 路径
 * @returns {string[]}
 */
function collectUnixNodeCandidates() {
  const candidates = [];
  const seen = new Set();
  const home = process.env.HOME || Os.homedir();

  function add(candidate) {
    if (!candidate) return;
    const p = candidate.trim();
    if (!p) return;
    const key = p;
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push(p);
  }

  add(readSavedNodePath());
  add(resolveNodeViaShell());

  // PATH 环境变量
  const pathEnv = process.env.PATH || '';
  const sep = process.platform === 'win32' ? ';' : ':';
  pathEnv.split(sep).forEach(function (dir) {
    if (!dir) return;
    add(Path.join(dir.trim(), 'node'));
  });

  // nvm
  findNvmNodePaths().forEach(add);

  // 常见路径
  const common = [
    '/usr/local/bin/node',
    '/usr/bin/node',
    '/opt/homebrew/bin/node',
    '/opt/local/bin/node',
    '/snap/bin/node',
    Path.join(home, '.fnm', 'current', 'bin', 'node'),
    Path.join(home, '.local', 'share', 'fnm', 'current', 'bin', 'node'),
    Path.join(home, '.volta', 'bin', 'node'),
    Path.join(home, '.asdf', 'shims', 'node'),
    Path.join(home, '.nodenv', 'shims', 'node'),
    Path.join(home, '.n', 'bin', 'node')
  ];

  if (process.platform === 'darwin') {
    common.push(
      '/usr/local/opt/node/bin/node',
      '/opt/homebrew/opt/node/bin/node'
    );
  }

  common.forEach(add);

  // which node
  try {
    const whichResult = spawnSync('which', ['node'], {
      encoding: 'utf8',
      timeout: 5000
    });
    if (whichResult.status === 0 && whichResult.stdout) {
      add(whichResult.stdout.trim());
    }
  } catch (e) {
    // ignore
  }

  return candidates;
}

/**
 * 收集 Windows 上可能的 node.exe 路径
 * @returns {string[]}
 */
function collectWindowsNodeCandidates() {
  const candidates = [];
  const seen = new Set();

  function add(candidate) {
    if (!candidate) return;
    let p = candidate.trim();
    if (!p) return;
    if (!p.toLowerCase().endsWith('.exe')) {
      p = Path.join(p, 'node.exe');
    }
    const key = p.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push(p);
  }

  add(readSavedNodePath());

  const pathEnv = process.env.PATH || process.env.Path || '';
  pathEnv.split(';').forEach(function (dir) {
    add(Path.join(expandWinEnv(dir.trim()), 'node.exe'));
  });

  const machinePath = readRegValue(
    'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment',
    'Path'
  );
  const userPath = readRegValue('HKCU\\Environment', 'Path');
  [machinePath, userPath].forEach(function (p) {
    if (!p) return;
    expandWinEnv(p).split(';').forEach(function (dir) {
      add(Path.join(dir.trim(), 'node.exe'));
    });
  });

  [
    readRegValue('HKLM\\SOFTWARE\\Node.js', 'InstallPath'),
    readRegValue('HKLM\\SOFTWARE\\WOW6432Node\\Node.js', 'InstallPath'),
    readRegValue('HKCU\\SOFTWARE\\Node.js', 'InstallPath')
  ].forEach(function (ip) {
    if (ip) add(Path.join(expandWinEnv(ip), 'node.exe'));
  });

  [
    Path.join(process.env.ProgramFiles || 'C:\\Program Files', 'nodejs', 'node.exe'),
    Path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'nodejs', 'node.exe'),
    Path.join(process.env.LOCALAPPDATA || '', 'Programs', 'node', 'node.exe'),
    Path.join(process.env.USERPROFILE || '', 'scoop', 'apps', 'nodejs', 'current', 'node.exe'),
    Path.join(process.env.LOCALAPPDATA || '', 'Volta', 'bin', 'node.exe')
  ].forEach(add);

  const nvmHome = process.env.NVM_HOME || Path.join(process.env.APPDATA || '', 'nvm');
  const nvmSymlink = process.env.NVM_SYMLINK || readRegValue('HKCU\\Environment', 'NVM_SYMLINK');
  add(nvmSymlink ? Path.join(nvmSymlink, 'node.exe') : null);

  try {
    const whereResult = spawnSync('where', ['node'], {
      encoding: 'utf8',
      timeout: 5000,
      windowsHide: true,
      shell: true
    });
    if (whereResult.status === 0 && whereResult.stdout) {
      whereResult.stdout.trim().split(/\r?\n/).forEach(add);
    }
  } catch (e) {
    // ignore
  }

  return candidates;
}

/**
 * 查找系统 Node.js 可执行文件
 * @returns {string|null}
 */
function findNodeExecutable() {
  if (cachedNodePath && verifyNodeExecutable(cachedNodePath)) {
    return cachedNodePath;
  }

  const candidates = process.platform === 'win32'
    ? collectWindowsNodeCandidates()
    : collectUnixNodeCandidates();

  for (let i = 0; i < candidates.length; i++) {
    if (verifyNodeExecutable(candidates[i])) {
      cachedNodePath = candidates[i];
      return candidates[i];
    }
  }

  return null;
}

/**
 * 获取平台默认 Node 提示路径
 */
function getDefaultNodeHint() {
  if (process.platform === 'win32') {
    return 'C:\\Program Files\\nodejs\\node.exe';
  }
  if (process.platform === 'darwin') {
    return '/usr/local/bin/node 或 /opt/homebrew/bin/node';
  }
  return '/usr/bin/node 或 /usr/local/bin/node';
}

/**
 * 自动检测 Node 并保存
 */
function detectAndSaveNode() {
  clearNodeCache();
  const saved = readSavedNodePath();
  if (saved && verifyNodeExecutable(saved)) {
    cachedNodePath = saved;
    return { path: saved, version: getNodeVersion(saved) };
  }

  const found = findNodeExecutable();
  if (found) {
    saveNodePath(found);
    return { path: found, version: getNodeVersion(found) };
  }

  return { path: null, version: null };
}

/**
 * 设置手动指定的 Node 路径
 */
function setManualNodePath(nodePath) {
  if (!nodePath || !Fs.existsSync(nodePath)) {
    return { ok: false, error: 'Node 路径不存在: ' + nodePath };
  }
  if (!verifyNodeExecutable(nodePath)) {
    return { ok: false, error: '无效的可执行文件，请选择 node 可执行文件' };
  }
  saveNodePath(nodePath);
  return { ok: true, version: getNodeVersion(nodePath) };
}

module.exports = {
  EXT_ROOT,
  findNodeExecutable,
  verifyNodeExecutable,
  getNodeVersion,
  getDefaultNodeHint,
  readSavedNodePath,
  saveNodePath,
  clearNodeCache,
  detectAndSaveNode,
  setManualNodePath
};
