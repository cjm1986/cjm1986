const Fs = require('fs');
const Path = require('path');
const { findFirstCommand, runCommand } = require('./command-utils');

/** Linux JPG 工具缓存 */
let linuxJpegTool = null;

/**
 * 转义 PowerShell 单引号字符串
 * @param {string} value
 */
function escapePsSingleQuote(value) {
  return (value || '').replace(/'/g, "''");
}

/**
 * 确保输出目录存在
 * @param {string} outputPath
 */
function ensureOutputDir(outputPath) {
  Fs.mkdirSync(Path.dirname(outputPath), { recursive: true });
}

/**
 * Windows: PowerShell + System.Drawing 压缩 JPG
 */
function compressJpegWindows(inputPath, outputPath, quality) {
  const q = Math.max(1, Math.min(100, quality || 80));
  const input = escapePsSingleQuote(Path.resolve(inputPath));
  const output = escapePsSingleQuote(Path.resolve(outputPath));

  const script = [
    "$ErrorActionPreference = 'Stop'",
    'Add-Type -AssemblyName System.Drawing',
    '$input = \'' + input + '\'',
    '$output = \'' + output + '\'',
    '$dir = Split-Path $output -Parent',
    'if ($dir -and -not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }',
    '$img = [System.Drawing.Image]::FromFile($input)',
    'try {',
    '  $encoder = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq \'image/jpeg\' }',
    '  $encParams = New-Object System.Drawing.Imaging.EncoderParameters(1)',
    '  $encParams.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, ' + q + ')',
    '  $img.Save($output, $encoder, $encParams)',
    '} finally {',
    '  $img.Dispose()',
    '}'
  ].join('\n');

  const result = runCommand('powershell.exe', [
    '-NoProfile',
    '-ExecutionPolicy', 'Bypass',
    '-Command', script
  ]);

  if (!result.ok) {
    throw new Error(result.stderr || result.stdout || 'PowerShell JPG 压缩失败');
  }
  if (!Fs.existsSync(outputPath)) {
    throw new Error('JPG 输出文件未生成');
  }
}

/**
 * macOS: sips 压缩 JPG
 */
function compressJpegMac(inputPath, outputPath, quality) {
  const q = Math.max(1, Math.min(100, quality || 80));
  ensureOutputDir(outputPath);

  const result = runCommand('sips', [
    '-s', 'format', 'jpeg',
    '-s', 'formatOptions', String(q),
    inputPath,
    '--out', outputPath
  ]);

  if (!result.ok) {
    throw new Error(result.stderr || 'sips JPG 压缩失败');
  }
  if (!Fs.existsSync(outputPath)) {
    throw new Error('JPG 输出文件未生成');
  }
}

/**
 * ImageMagick 压缩 JPG（Linux / macOS 备用）
 */
function compressJpegImageMagick(command, inputPath, outputPath, quality) {
  const q = Math.max(1, Math.min(100, quality || 80));
  ensureOutputDir(outputPath);

  const result = runCommand(command, [
    inputPath,
    '-quality', String(q),
    '-strip',
    outputPath
  ]);

  if (!result.ok) {
    throw new Error(result.stderr || command + ' JPG 压缩失败');
  }
  if (!Fs.existsSync(outputPath)) {
    throw new Error('JPG 输出文件未生成');
  }
}

/**
 * jpegoptim 压缩 JPG（Linux）
 */
function compressJpegOptim(inputPath, outputPath, quality) {
  const q = Math.max(1, Math.min(100, quality || 80));
  ensureOutputDir(outputPath);
  Fs.copyFileSync(inputPath, outputPath);

  const result = runCommand('jpegoptim', [
    '--max=' + q,
    '--strip-all',
    '-f',
    outputPath
  ]);

  if (!result.ok) {
    try { Fs.unlinkSync(outputPath); } catch (e) { /* */ }
    throw new Error(result.stderr || 'jpegoptim JPG 压缩失败');
  }
}

/**
 * 获取 Linux 上可用的 JPG 压缩工具
 * @returns {{ type: string, command: string }|null}
 */
function getLinuxJpegTool() {
  if (linuxJpegTool !== null) {
    return linuxJpegTool;
  }

  const magick = findFirstCommand(['magick', 'convert']);
  if (magick) {
    linuxJpegTool = { type: 'imagemagick', command: magick };
    return linuxJpegTool;
  }

  if (findFirstCommand(['jpegoptim'])) {
    linuxJpegTool = { type: 'jpegoptim', command: 'jpegoptim' };
    return linuxJpegTool;
  }

  linuxJpegTool = false;
  return null;
}

/**
 * Linux 压缩 JPG
 */
function compressJpegLinux(inputPath, outputPath, quality) {
  const tool = getLinuxJpegTool();
  if (!tool) {
    throw new Error(
      'Linux 未找到 JPG 压缩工具。请安装 ImageMagick 或 jpegoptim：\n' +
      '  sudo apt install imagemagick\n' +
      '  或 sudo apt install jpegoptim'
    );
  }

  if (tool.type === 'imagemagick') {
    compressJpegImageMagick(tool.command, inputPath, outputPath, quality);
    return;
  }

  compressJpegOptim(inputPath, outputPath, quality);
}

/**
 * 检测当前平台 JPG 压缩是否可用
 * @returns {{ ok: boolean, method?: string, error?: string }}
 */
function checkJpegSupport() {
  if (process.platform === 'win32') {
    return { ok: true, method: 'PowerShell System.Drawing' };
  }
  if (process.platform === 'darwin') {
    if (findFirstCommand(['sips'])) {
      return { ok: true, method: 'macOS sips' };
    }
    const magick = findFirstCommand(['magick', 'convert']);
    if (magick) {
      return { ok: true, method: 'ImageMagick (' + magick + ')' };
    }
    return { ok: false, error: 'macOS 未找到 sips 或 ImageMagick' };
  }
  if (process.platform === 'linux') {
    const tool = getLinuxJpegTool();
    if (tool) {
      return { ok: true, method: tool.type === 'imagemagick' ? tool.command : 'jpegoptim' };
    }
    return {
      ok: false,
      error: 'Linux 请安装 ImageMagick 或 jpegoptim（PNG 压缩仍可用）'
    };
  }
  return { ok: false, error: '不支持的平台: ' + process.platform };
}

/**
 * 压缩 JPG 文件
 */
function compressJpegFile(inputPath, outputPath, quality) {
  if (process.platform === 'win32') {
    compressJpegWindows(inputPath, outputPath, quality);
    return;
  }
  if (process.platform === 'darwin') {
    if (findFirstCommand(['sips'])) {
      compressJpegMac(inputPath, outputPath, quality);
      return;
    }
    const magick = findFirstCommand(['magick', 'convert']);
    if (magick) {
      compressJpegImageMagick(magick, inputPath, outputPath, quality);
      return;
    }
    throw new Error('macOS 未找到 sips 或 ImageMagick');
  }
  if (process.platform === 'linux') {
    compressJpegLinux(inputPath, outputPath, quality);
    return;
  }
  throw new Error('不支持的平台: ' + process.platform);
}

module.exports = {
  checkJpegSupport,
  compressJpegFile
};
