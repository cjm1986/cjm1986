const Path = require('path');
const Fs = require('fs');
const { TARGET_EXTS } = require('./image-formats');

/**
 * 递归扫描项目 assets 目录下的图片文件
 * @param {string} assetsDir assets 目录绝对路径
 */
function scanImageFiles(assetsDir) {
  const files = [];

  function walk(dir) {
    let entries;
    try {
      entries = Fs.readdirSync(dir, { withFileTypes: true });
    } catch (e) {
      return;
    }

    for (const entry of entries) {
      const fullPath = Path.join(dir, entry.name);

      if (entry.isDirectory()) {
        if (entry.name.startsWith('.') || entry.name === 'internal') {
          continue;
        }
        walk(fullPath);
      } else if (entry.isFile()) {
        const ext = Path.extname(entry.name).toLowerCase();
        if (!TARGET_EXTS.has(ext)) {
          continue;
        }

        let size = 0;
        try {
          size = Fs.statSync(fullPath).size;
        } catch (e) {
          continue;
        }

        files.push({
          name: entry.name,
          path: fullPath,
          displayPath: Path.relative(assetsDir, fullPath),
          ext: ext,
          size: size
        });
      }
    }
  }

  walk(assetsDir);
  files.sort((a, b) => a.displayPath.localeCompare(b.displayPath));
  return files;
}

module.exports = { scanImageFiles, TARGET_EXTS };
