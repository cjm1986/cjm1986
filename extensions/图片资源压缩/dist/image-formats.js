/** JPEG 相关扩展名 */
const JPEG_EXTS = new Set(['.jpg', '.jpeg', '.jpe', '.jfif']);

/** 插件扫描/处理的图片扩展名 */
const TARGET_EXTS = new Set(['.png', '.webp', ...JPEG_EXTS]);

/**
 * 是否为 JPEG 格式扩展名
 * @param {string} ext
 */
function isJpegExt(ext) {
  return JPEG_EXTS.has((ext || '').toLowerCase());
}

module.exports = {
  JPEG_EXTS,
  TARGET_EXTS,
  isJpegExt
};
