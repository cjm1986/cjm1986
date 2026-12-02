const { spawnSync } = require('child_process');

/** 已检测到的命令缓存 */
const commandCache = new Map();

/**
 * 检测命令是否可用
 * @param {string} command
 * @returns {boolean}
 */
function isCommandAvailable(command) {
  if (commandCache.has(command)) {
    return commandCache.get(command);
  }

  let ok = false;
  try {
    if (process.platform === 'win32') {
      const result = spawnSync('where', [command], {
        encoding: 'utf8',
        timeout: 5000,
        windowsHide: true,
        shell: true
      });
      ok = result.status === 0 && !!(result.stdout || '').trim();
    } else {
      const result = spawnSync('sh', ['-c', 'command -v ' + command], {
        encoding: 'utf8',
        timeout: 5000
      });
      ok = result.status === 0 && !!(result.stdout || '').trim();
    }
  } catch (e) {
    ok = false;
  }

  commandCache.set(command, ok);
  return ok;
}

/**
 * 从候选列表中返回第一个可用命令
 * @param {string[]} commands
 * @returns {string|null}
 */
function findFirstCommand(commands) {
  for (let i = 0; i < commands.length; i++) {
    if (isCommandAvailable(commands[i])) {
      return commands[i];
    }
  }
  return null;
}

/**
 * 执行外部命令
 * @param {string} command
 * @param {string[]} args
 * @param {number} timeout
 * @returns {{ ok: boolean, stderr: string, stdout: string }}
 */
function runCommand(command, args, timeout) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    timeout: timeout || 120000,
    windowsHide: true
  });
  return {
    ok: result.status === 0,
    stderr: (result.stderr || '').trim(),
    stdout: (result.stdout || '').trim()
  };
}

module.exports = {
  isCommandAvailable,
  findFirstCommand,
  runCommand
};
