const sharpMod = require('./image-compressor');
const builtinMod = require('./builtin-compressor');

/**
 * 检测压缩引擎状态
 * @param {string} engineMode auto | sharp | builtin
 */
function checkAllEngines(engineMode) {
  const sharp = sharpMod.checkSharpAvailable();
  const builtin = builtinMod.checkEngineAvailable();
  const mode = engineMode || 'auto';

  let activeMode = null;
  let ok = false;
  let error = null;

  if (mode === 'sharp') {
    ok = sharp.ok;
    activeMode = 'sharp';
    error = sharp.ok ? null : sharp.error;
  } else if (mode === 'builtin') {
    ok = builtin.ok;
    activeMode = 'builtin';
    error = builtin.ok ? null : builtin.error;
  } else {
    if (sharp.ok) {
      ok = true;
      activeMode = 'sharp';
    } else if (builtin.ok) {
      ok = true;
      activeMode = 'builtin';
      error = builtin.error || null;
    } else {
      error = sharp.error || builtin.error || '无可用压缩引擎';
    }
  }

  return {
    ok: ok,
    activeMode: activeMode,
    engineMode: mode,
    sharp: sharp,
    builtin: builtin,
    error: error
  };
}

/**
 * 压缩单张图片（按引擎模式路由）
 * @param {object} options
 * @param {string} engineMode
 */
async function compressImage(options, engineMode) {
  const status = checkAllEngines(engineMode);

  if (!status.ok) {
    return { success: false, error: status.error || '无可用压缩引擎' };
  }

  if (status.activeMode === 'sharp') {
    return sharpMod.compressImage(options);
  }

  return builtinMod.compressImage(options);
}

module.exports = {
  checkAllEngines,
  compressImage
};
