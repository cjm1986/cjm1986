const Fs = require('fs');
const Path = require('path');
const { isJpegExt } = require('./image-formats');
const { compressPngFile } = require('./png-zlib');
const { checkJpegSupport, compressJpegFile } = require('./jpeg-system');
const { checkWebpSupport, compressWebpFile } = require('./webp-system');

/**
 * 获取平台名称
 */
function getPlatformLabel() {
  if (process.platform === 'win32') return 'Windows';
  if (process.platform === 'darwin') return 'macOS';
  if (process.platform === 'linux') return 'Linux';
  return process.platform;
}

/**
 * 检测内置压缩引擎是否可用
 * @returns {{ ok: boolean, error?: string, platform?: string, png?: boolean, jpeg?: boolean, webp?: boolean, methods?: string[] }}
 */
function checkEngineAvailable() {
  const platform = getPlatformLabel();
  const jpeg = checkJpegSupport();
  const webp = checkWebpSupport();
  const methods = ['PNG (zlib)'];

  if (jpeg.ok) {
    methods.push('JPEG (' + jpeg.method + ')');
  }
  if (webp.ok) {
    methods.push('WebP (' + webp.method + ')');
  }

  // PNG 全平台可用；至少有一种格式可用即视为就绪
  const ok = true;

  let error = null;
  if (!jpeg.ok) {
    error = jpeg.error;
  }

  return {
    ok: ok,
    platform: platform,
    png: true,
    jpeg: jpeg.ok,
    webp: webp.ok,
    methods: methods,
    error: error
  };
}

/**
 * 压缩单张图片
 * @param {object} options
 */
async function compressImage(options) {
  const {
    inputPath,
    outputPath,
    ext,
    jpegQuality = 80,
    pngCompression = 9,
    webpQuality = 80
  } = options;

  const lowerExt = (ext || Path.extname(inputPath)).toLowerCase();

  try {
    if (lowerExt === '.png') {
      compressPngFile(inputPath, outputPath, pngCompression);
    } else if (isJpegExt(lowerExt)) {
      const jpeg = checkJpegSupport();
      if (!jpeg.ok) {
        return { success: false, skipped: true, error: jpeg.error };
      }
      compressJpegFile(inputPath, outputPath, jpegQuality);
    } else if (lowerExt === '.webp') {
      const webp = checkWebpSupport();
      if (!webp.ok) {
        return {
          success: false,
          skipped: true,
          error: '未安装 ImageMagick 或 webp 工具，WebP 已跳过'
        };
      }
      compressWebpFile(inputPath, outputPath, webpQuality);
    } else {
      return { success: false, error: '不支持的格式: ' + lowerExt };
    }

    const compressedSize = Fs.statSync(outputPath).size;
    return { success: true, compressedSize: compressedSize };
  } catch (error) {
    return { success: false, error: error.message || String(error) };
  }
}

module.exports = {
  checkEngineAvailable,
  compressImage
};
