const { ipcMain, dialog } = require('electron');
const Path = require('path');
const Fs = require('fs');
const { scanImageFiles } = require('./file-scanner');
const { checkAllEngines, compressImage } = require('./compress-router');
const { detectAndSaveNode, setManualNodePath, readSavedNodePath, getNodeVersion } = require('./node-finder');
const {
  openCompressPanel,
  sendFileList,
  sendProgress,
  sendResult,
  sendComplete,
  sendEngineStatus
} = require('./panel-manager');

let previewDir = null;
let activeCompression = null;

exports.methods = {
  openCompressPanel() {
    openCompressPanel();
  }
};

function getAssetsDir() {
  let projectPath = '';
  try {
    projectPath = Editor.Project.path;
  } catch (e) {
    projectPath = Path.resolve(__dirname, '..', '..', '..');
  }
  return Path.join(projectPath, 'assets');
}

async function refreshAsset(displayPath) {
  try {
    const dbUrl = 'db://assets/' + displayPath.replace(/\\/g, '/');
    await Editor.Message.request('asset-db', 'refresh-asset', dbUrl);
  } catch (e) {
    // ignore
  }
}

async function runCompression(files, params) {
  const {
    engineMode = 'auto',
    jpegQuality = 80,
    pngCompression = 9,
    webpQuality = 80,
    maxWidth = 0,
    maxHeight = 0,
    outputMode = 'overwrite',
    suffix = '_compressed',
    backupOriginals = false
  } = params;

  const cancelToken = { cancelled: false };
  activeCompression = cancelToken;
  previewDir = null;

  const results = [];
  const total = files.length;

  for (let i = 0; i < total; i++) {
    if (cancelToken.cancelled) {
      sendProgress({ current: i, total, fileName: '', status: 'cancelled' });
      break;
    }

    const file = files[i];
    const inputPath = file.path;
    const inputExt = Path.extname(file.name);
    const inputBase = Path.basename(file.name, inputExt);
    const originalSize = file.size;

    let outputPath;
    if (outputMode === 'overwrite') {
      outputPath = inputPath;
    } else if (outputMode === 'preview') {
      if (!previewDir) {
        const pluginRoot = Path.join(__dirname, '..');
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        previewDir = Path.join(pluginRoot, 'temp_' + timestamp);
      }
      try { Fs.mkdirSync(previewDir, { recursive: true }); } catch (e) { /* */ }
      outputPath = Path.join(previewDir, file.name);
    } else {
      outputPath = Path.join(Path.dirname(inputPath), inputBase + suffix + inputExt);
    }

    if (outputMode === 'overwrite' && backupOriginals) {
      try { Fs.copyFileSync(inputPath, inputPath + '.bak'); } catch (e) { /* */ }
    }

    sendProgress({
      current: i + 1,
      total,
      fileName: file.name,
      displayPath: file.displayPath,
      status: 'compressing'
    });

    let actualOutput = outputPath;
    if (outputMode === 'overwrite') {
      const tmpDir = Path.join(Path.dirname(inputPath), '.citrus-img-tmp');
      try { Fs.mkdirSync(tmpDir, { recursive: true }); } catch (e) { /* */ }
      actualOutput = Path.join(tmpDir, file.name);
    }

    const result = await compressImage({
      inputPath,
      outputPath: actualOutput,
      ext: file.ext,
      jpegQuality,
      pngCompression,
      webpQuality,
      maxWidth,
      maxHeight
    }, engineMode);

    if (result.skipped) {
      const skippedResult = {
        name: file.name,
        displayPath: file.displayPath,
        originalSize,
        compressedSize: originalSize,
        ratio: 0,
        status: 'skipped',
        error: result.error || null
      };
      results.push(skippedResult);
      sendResult(skippedResult);
      continue;
    }

    if (!result.success) {
      const errorResult = {
        name: file.name,
        displayPath: file.displayPath,
        originalSize,
        compressedSize: 0,
        ratio: 0,
        status: 'failed',
        error: result.error
      };
      results.push(errorResult);
      sendResult(errorResult);
      continue;
    }

    const compressedSize = result.compressedSize || 0;
    const ratio = originalSize > 0
      ? parseFloat(((originalSize - compressedSize) / originalSize * 100).toFixed(1))
      : 0;

    if (compressedSize >= originalSize) {
      if (actualOutput !== outputPath) {
        try { Fs.unlinkSync(actualOutput); } catch (e) { /* */ }
      }
      const skippedResult = {
        name: file.name,
        displayPath: file.displayPath,
        originalSize,
        compressedSize,
        ratio,
        status: 'skipped',
        error: null
      };
      results.push(skippedResult);
      sendResult(skippedResult);
      continue;
    }

    if (outputMode === 'overwrite') {
      try {
        Fs.copyFileSync(actualOutput, outputPath);
        Fs.unlinkSync(actualOutput);
      } catch (e) {
        outputPath = actualOutput;
      }
    }

    const successResult = {
      name: file.name,
      displayPath: file.displayPath,
      outputPath,
      originalSize,
      compressedSize,
      ratio,
      status: 'success',
      error: null
    };
    results.push(successResult);
    sendResult(successResult);

    if (outputMode === 'overwrite') {
      await refreshAsset(file.displayPath);
    }
  }

  activeCompression = null;

  const succeeded = results.filter(r => r.status === 'success');
  const failed = results.filter(r => r.status === 'failed');
  const skipped = results.filter(r => r.status === 'skipped');
  const totalBefore = results.reduce((sum, r) => sum + r.originalSize, 0);
  const totalAfter = succeeded.reduce((sum, r) => sum + r.compressedSize, 0);
  const avgRatio = totalBefore > 0
    ? parseFloat(((totalBefore - totalAfter) / totalBefore * 100).toFixed(1))
    : 0;

  sendComplete({
    success: true,
    cancelled: cancelToken.cancelled,
    results,
    summary: {
      totalBefore,
      totalAfter,
      avgRatio,
      succeedCount: succeeded.length,
      failCount: failed.length,
      skipCount: skipped.length,
      totalCount: results.length
    }
  });
}

function replyEngineStatus(event, engineMode) {
  const status = checkAllEngines(engineMode || 'auto');
  sendEngineStatus(status);
  if (event) {
    event.reply('citrus-img:engine-status', status);
  }
  return status;
}

function load() {
  ipcMain.on('citrus-img:check-engine', (event, engineMode) => {
    replyEngineStatus(event, engineMode || 'auto');
  });

  ipcMain.on('citrus-img:check-sharp', (event) => {
    replyEngineStatus(event, 'auto');
  });

  ipcMain.on('citrus-img:detect-node', (event) => {
    const result = detectAndSaveNode();
    const sharpStatus = checkAllEngines('sharp');
    event.reply('citrus-img:node-detect-result', {
      path: result.path,
      version: result.version,
      sharpOk: sharpStatus.sharp.ok,
      sharpError: sharpStatus.sharp.error || null
    });
    replyEngineStatus(event, 'auto');
  });

  ipcMain.on('citrus-img:browse-node', async (event) => {
    try {
      const dialogOptions = {
        title: 'Select Node.js Executable',
        properties: ['openFile']
      };
      if (process.platform === 'win32') {
        dialogOptions.filters = [
          { name: 'Node.js', extensions: ['exe'] },
          { name: 'All Files', extensions: ['*'] }
        ];
      }

      const result = await dialog.showOpenDialog(dialogOptions);
      if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
        event.reply('citrus-img:browse-node-result', { ok: false, path: null });
        return;
      }

      const selectedPath = result.filePaths[0];
      const setResult = setManualNodePath(selectedPath);
      const status = checkAllEngines('sharp');

      event.reply('citrus-img:browse-node-result', {
        ok: setResult.ok,
        path: selectedPath,
        version: setResult.version || getNodeVersion(selectedPath),
        error: setResult.error || null,
        sharpOk: status.sharp.ok,
        sharpError: status.sharp.error || null
      });
      sendEngineStatus(checkAllEngines('auto'));
    } catch (error) {
      event.reply('citrus-img:browse-node-result', {
        ok: false,
        path: null,
        error: error.message || String(error)
      });
    }
  });

  ipcMain.on('citrus-img:get-node-path', (event) => {
    const saved = readSavedNodePath();
    event.reply('citrus-img:node-path', {
      path: saved,
      version: saved ? getNodeVersion(saved) : null
    });
  });

  ipcMain.on('citrus-img:scan-files', async () => {
    try {
      const assetsDir = getAssetsDir();
      const files = scanImageFiles(assetsDir);
      const totalSize = files.reduce((sum, f) => sum + f.size, 0);
      sendFileList({ success: true, files, totalCount: files.length, totalSize });
    } catch (error) {
      sendFileList({ success: false, error: error.message || String(error) });
    }
  });

  ipcMain.on('citrus-img:start-compression', async (event, payload) => {
    const { files, params } = payload;
    if (!files || files.length === 0) {
      sendComplete({ success: false, error: '未选择文件' });
      return;
    }

    const engineStatus = checkAllEngines((params && params.engineMode) || 'auto');
    if (!engineStatus.ok) {
      sendComplete({ success: false, error: engineStatus.error });
      return;
    }

    await runCompression(files, params || {});
  });

  ipcMain.on('citrus-img:cancel-compression', () => {
    if (activeCompression) {
      activeCompression.cancelled = true;
    }
  });
}

function unload() {
  [
    'citrus-img:check-engine',
    'citrus-img:check-sharp',
    'citrus-img:detect-node',
    'citrus-img:browse-node',
    'citrus-img:get-node-path',
    'citrus-img:scan-files',
    'citrus-img:start-compression',
    'citrus-img:cancel-compression'
  ].forEach(ch => ipcMain.removeAllListeners(ch));
}

exports.load = load;
exports.unload = unload;
