const Fs = require('fs');
const Path = require('path');
const { findFirstCommand, runCommand } = require('./command-utils');

/** WebP 工具缓存 */
let webpTool = undefined;

/**
 * 获取 WebP 压缩工具
 * @returns {{ type: string, command: string }|null}
 */
function getWebpTool() {
  if (webpTool !== undefined) {
    return webpTool;
  }

  const magick = findFirstCommand(['magick', 'convert']);
  if (magick) {
    webpTool = { type: 'imagemagick', command: magick };
    return webpTool;
  }

  if (findFirstCommand(['cwebp'])) {
    webpTool = { type: 'cwebp', command: 'cwebp' };
    return webpTool;
  }

  webpTool = null;
  return null;
}

/**
 * 检测 WebP 压缩是否可用
 * @returns {{ ok: boolean, method?: string }}
 */
function checkWebpSupport() {
  const tool = getWebpTool();
  if (tool) {
    return { ok: true, method: tool.command };
  }
  return { ok: false };
}

/**
 * ImageMagick 压缩 WebP
 */
function compressWebpImageMagick(command, inputPath, outputPath, quality) {
  const q = Math.max(1, Math.min(100, quality || 80));
  Fs.mkdirSync(Path.dirname(outputPath), { recursive: true });

  const result = runCommand(command, [
    inputPath,
    '-quality', String(q),
    '-define', 'webp:method=6',
    outputPath
  ]);

  if (!result.ok) {
    throw new Error(result.stderr || command + ' WebP 压缩失败');
  }
  if (!Fs.existsSync(outputPath)) {
    throw new Error('WebP 输出文件未生成');
  }
}

/**
 * cwebp 压缩 WebP（先转 PNG 再压回，适用于部分环境）
 */
function compressWebpCwebp(inputPath, outputPath, quality) {
  const q = Math.max(1, Math.min(100, quality || 80));
  Fs.mkdirSync(Path.dirname(outputPath), { recursive: true });

  const result = runCommand('cwebp', [
    '-q', String(q),
    '-m', '6',
    inputPath,
    '-o', outputPath
  ]);

  if (!result.ok) {
    throw new Error(result.stderr || 'cwebp WebP 压缩失败');
  }
  if (!Fs.existsSync(outputPath)) {
    throw new Error('WebP 输出文件未生成');
  }
}

/**
 * 压缩 WebP 文件
 */
function compressWebpFile(inputPath, outputPath, quality) {
  const tool = getWebpTool();
  if (!tool) {
    throw new Error(
      '未找到 WebP 压缩工具。请安装 ImageMagick 或 libwebp：\n' +
      '  macOS: brew install imagemagick  或  brew install webp\n' +
      '  Linux: sudo apt install imagemagick  或  sudo apt install webp'
    );
  }

  if (tool.type === 'imagemagick') {
    compressWebpImageMagick(tool.command, inputPath, outputPath, quality);
    return;
  }

  compressWebpCwebp(inputPath, outputPath, quality);
}

module.exports = {
  checkWebpSupport,
  compressWebpFile
};
