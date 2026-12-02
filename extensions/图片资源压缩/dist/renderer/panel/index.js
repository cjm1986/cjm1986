const { ipcRenderer } = require('electron');
const { isJpegExt } = require('../../../dist/image-formats');

function getLang() {
  const match = window.location.search.match(/lang=([^&]+)/);
  return match ? decodeURIComponent(match[1]) : 'en';
}

function getI18n() {
  const lang = getLang();
  try {
    if (lang && lang.toLowerCase().startsWith('zh')) {
      return require('../../../i18n/zh.js');
    }
  } catch (error) {
    // fall through
  }
  return require('../../../i18n/en.js');
}

const I18N = getI18n();

function t(key) {
  return I18N[key] || key;
}

function tReplace(key, map) {
  let text = t(key);
  for (const k in map) {
    text = text.replace('{' + k + '}', map[k]);
  }
  return text;
}

const oneClickBtn = document.getElementById('oneClickBtn');
const engineStatusEl = document.getElementById('engineStatus');
const nodeSection = document.getElementById('nodeSection');
const resizeField = document.getElementById('resizeField');
const nodePathInput = document.getElementById('nodePathInput');
const detectNodeBtn = document.getElementById('detectNodeBtn');
const browseNodeBtn = document.getElementById('browseNodeBtn');
const nodeStatus = document.getElementById('nodeStatus');
const scanBtn = document.getElementById('scanBtn');
const scanSummary = document.getElementById('scanSummary');
const fileActions = document.getElementById('fileActions');
const selectAllBtn = document.getElementById('selectAllBtn');
const deselectAllBtn = document.getElementById('deselectAllBtn');
const selectAllPngBtn = document.getElementById('selectAllPngBtn');
const selectAllJpgBtn = document.getElementById('selectAllJpgBtn');
const selectAllWebpBtn = document.getElementById('selectAllWebpBtn');
const selectedCount = document.getElementById('selectedCount');
const fileListWrapper = document.getElementById('fileListWrapper');
const fileList = document.getElementById('fileList');
const fileSearchInput = document.getElementById('fileSearchInput');

const jpegQuality = document.getElementById('jpegQuality');
const jpegQualityValue = document.getElementById('jpegQualityValue');
const pngCompression = document.getElementById('pngCompression');
const pngCompressionValue = document.getElementById('pngCompressionValue');
const webpQuality = document.getElementById('webpQuality');
const webpQualityValue = document.getElementById('webpQualityValue');
const maxWidthInput = document.getElementById('maxWidthInput');
const maxHeightInput = document.getElementById('maxHeightInput');

const outputModeRadios = document.getElementsByName('outputMode');
const suffixField = document.getElementById('suffixField');
const suffixInput = document.getElementById('suffixInput');
const backupField = document.getElementById('backupField');
const backupCheckbox = document.getElementById('backupCheckbox');

const progressSection = document.getElementById('progressSection');
const progressBar = document.getElementById('progressBar');
const progressText = document.getElementById('progressText');
const cancelBtn = document.getElementById('cancelBtn');
const actionRow = document.getElementById('actionRow');
const compressBtn = document.getElementById('compressBtn');
const previewBtn = document.getElementById('previewBtn');
const resultsSection = document.getElementById('resultsSection');
const resultsSummary = document.getElementById('resultsSummary');
const resultsBody = document.getElementById('resultsBody');

let engineReady = false;
let engineInfo = { activeMode: 'builtin', builtin: { png: true, jpeg: true, webp: false }, sharp: { ok: false } };
let allFiles = [];
let selectedSet = new Set();
let isCompressing = false;

function formatSize(bytes) {
  if (bytes === 0) return '0 ' + t('bytes');
  if (bytes < 1024) return bytes + ' ' + t('bytes');
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(2) + ' ' + t('kilobytes');
  if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(2) + ' ' + t('megabytes');
  return (bytes / (1024 * 1024 * 1024)).toFixed(2) + ' ' + t('gigabytes');
}

function setupCollapsible(headerId, toggleId, bodyId) {
  const header = document.getElementById(headerId);
  const toggle = document.getElementById(toggleId);
  const body = document.getElementById(bodyId);
  if (!header || !body) return;

  header.addEventListener('click', () => {
    const collapsed = body.classList.toggle('is-collapsed');
    toggle.textContent = collapsed ? '▶' : '▼';
  });
}

setupCollapsible('settingsSectionHeader', 'settingsToggle', 'settingsSectionBody');

function getEngineMode() {
  const el = document.querySelector('input[name="engineMode"]:checked');
  return el ? el.value : 'auto';
}

function isProcessable(file) {
  const mode = getEngineMode();
  if (mode === 'sharp') return true;
  if (file.ext === '.png') return true;
  if (isJpegExt(file.ext)) return engineInfo.builtin.jpeg !== false;
  if (file.ext === '.webp') return !!engineInfo.builtin.webp;
  return false;
}

function updateEngineUi() {
  const mode = getEngineMode();
  const needNode = mode === 'sharp' || mode === 'auto';
  nodeSection.classList.toggle('is-hidden', !needNode);
  resizeField.classList.toggle('is-hidden', mode === 'builtin');
  refreshEngineStatus();
}

function refreshEngineStatus() {
  ipcRenderer.send('citrus-img:check-engine', getEngineMode());
}

function updateButtonState() {
  const canCompress = !isCompressing && engineReady && selectedSet.size > 0;
  compressBtn.disabled = !canCompress;
  compressBtn.textContent = tReplace('compress-selected', { count: String(selectedSet.size) });
  previewBtn.disabled = !canCompress;
  oneClickBtn.disabled = isCompressing || !engineReady;
}

function updateSelectedCount() {
  let selectedSize = 0;
  for (const path of selectedSet) {
    const file = allFiles.find(f => f.path === path);
    if (file) selectedSize += file.size;
  }
  selectedCount.textContent = tReplace('selected-count', {
    count: String(selectedSet.size),
    total: String(allFiles.length),
    size: formatSize(selectedSize)
  });
  updateButtonState();
}

/**
 * 将文件加入选中集合
 * @param {object[]} files
 */
function addFilesToSelection(files) {
  files.forEach(function (f) {
    selectedSet.add(f.path);
  });
}

/** 全选当前扫描到的全部图片 */
function selectAllFiles() {
  addFilesToSelection(allFiles);
  renderFileList();
}

/** 取消全选 */
function deselectAllFiles() {
  selectedSet.clear();
  renderFileList();
}

/** 按扩展名全选 */
function selectFilesByExt(matchFn) {
  addFilesToSelection(allFiles.filter(matchFn));
  renderFileList();
}

function createFileRow(file) {
  const row = document.createElement('div');
  row.className = 'file-row';
  if (selectedSet.has(file.path)) {
    row.classList.add('is-selected');
  }

  const checkCol = document.createElement('div');
  checkCol.className = 'col-check';
  const check = document.createElement('span');
  check.className = 'custom-check';
  if (selectedSet.has(file.path)) {
    check.classList.add('is-checked');
  }
  checkCol.appendChild(check);

  const nameCol = document.createElement('div');
  nameCol.className = 'col-name';
  nameCol.textContent = file.name;
  nameCol.title = file.name;

  const pathCol = document.createElement('div');
  pathCol.className = 'col-path';
  pathCol.textContent = file.displayPath;
  pathCol.title = file.displayPath;

  const sizeCol = document.createElement('div');
  sizeCol.className = 'col-size';
  sizeCol.textContent = formatSize(file.size);
  if (file.size > 1024 * 1024) sizeCol.classList.add('size-large');
  if (file.size > 10 * 1024 * 1024) sizeCol.classList.add('size-huge');

  row.appendChild(checkCol);
  row.appendChild(nameCol);
  row.appendChild(pathCol);
  row.appendChild(sizeCol);

  row.addEventListener('click', () => {
    if (isCompressing) return;
    if (selectedSet.has(file.path)) {
      selectedSet.delete(file.path);
      row.classList.remove('is-selected');
      check.classList.remove('is-checked');
    } else {
      selectedSet.add(file.path);
      row.classList.add('is-selected');
      check.classList.add('is-checked');
    }
    updateSelectedCount();
  });

  return row;
}

function renderFileList() {
  fileList.innerHTML = '';

  if (allFiles.length === 0) {
    fileListWrapper.classList.add('is-hidden');
    fileActions.classList.add('is-hidden');
    return;
  }

  fileListWrapper.classList.remove('is-hidden');
  fileActions.classList.remove('is-hidden');

  const filterText = (fileSearchInput.value || '').trim().toLowerCase();
  let filteredFiles = allFiles;
  if (filterText) {
    filteredFiles = allFiles.filter(function (f) {
      return f.name.toLowerCase().indexOf(filterText) !== -1 ||
        f.displayPath.toLowerCase().indexOf(filterText) !== -1;
    });
  }

  const pngFiles = filteredFiles.filter(f => f.ext === '.png');
  const jpgFiles = filteredFiles.filter(f => isJpegExt(f.ext));
  const webpFiles = filteredFiles.filter(f => f.ext === '.webp');

  function renderCategory(labelKey, files) {
    if (files.length === 0) return;
    const header = document.createElement('div');
    header.className = 'category-header';
    header.textContent = t(labelKey) + ' (' + files.length + ')';
    fileList.appendChild(header);
    files.forEach(function (file) {
      fileList.appendChild(createFileRow(file));
    });
  }

  renderCategory('category-png', pngFiles);
  renderCategory('category-jpg', jpgFiles);
  renderCategory('category-webp', webpFiles);
  updateSelectedCount();
}

function getCompressionParams(outputModeOverride) {
  const outputMode = outputModeOverride ||
    document.querySelector('input[name="outputMode"]:checked').value;

  return {
    engineMode: getEngineMode(),
    jpegQuality: parseInt(jpegQuality.value, 10),
    pngCompression: parseInt(pngCompression.value, 10),
    webpQuality: parseInt(webpQuality.value, 10),
    maxWidth: parseInt(maxWidthInput.value, 10) || 0,
    maxHeight: parseInt(maxHeightInput.value, 10) || 0,
    outputMode: outputMode,
    suffix: outputMode === 'new' ? suffixInput.value : '_compressed',
    backupOriginals: outputMode === 'overwrite' && backupCheckbox.checked
  };
}

function startCompression(files, params) {
  if (isCompressing || !files || files.length === 0 || !engineReady) return;

  isCompressing = true;
  updateButtonState();
  progressSection.classList.remove('is-hidden');
  actionRow.classList.add('is-hidden');
  resultsSection.classList.add('is-hidden');

  ipcRenderer.send('citrus-img:start-compression', {
    files: files,
    params: params
  });
}

function handleScanResult(data) {
  scanBtn.disabled = false;

  if (!data.success) {
    scanSummary.textContent = data.error || t('no-files-found');
    scanSummary.style.color = '#f87171';
    return;
  }

  allFiles = data.files;
  selectedSet.clear();

  if (allFiles.length === 0) {
    scanSummary.textContent = t('no-files-found');
    scanSummary.style.color = '#9ca3af';
    fileListWrapper.classList.add('is-hidden');
    fileActions.classList.add('is-hidden');
  } else {
    scanSummary.textContent = tReplace('scan-summary', {
      count: String(data.totalCount),
      totalSize: formatSize(data.totalSize)
    });
    scanSummary.style.color = '#93c5fd';
    renderFileList();
  }
}

function renderResults(data) {
  const { results, summary, cancelled } = data;
  let summaryHTML = '';

  summaryHTML += '<span class="summary-stat">' +
    tReplace('summary-before', { size: formatSize(summary.totalBefore) }) + '</span>';
  summaryHTML += '<span class="summary-stat">' +
    tReplace('summary-after', { size: formatSize(summary.totalAfter) }) + '</span>';

  if (summary.avgRatio > 0) {
    summaryHTML += '<span class="summary-stat is-green">' +
      tReplace('summary-ratio', { ratio: summary.avgRatio + '%' }) + '</span>';
  }
  if (summary.succeedCount > 0) {
    summaryHTML += '<span class="summary-stat is-green">' +
      tReplace('summary-succeeded', { count: String(summary.succeedCount) }) + '</span>';
  }
  if (summary.failCount > 0) {
    summaryHTML += '<span class="summary-stat is-red">' +
      tReplace('summary-failed', { count: String(summary.failCount) }) + '</span>';
  }
  if (summary.skipCount > 0) {
    summaryHTML += '<span class="summary-stat" style="color:#fbbf24">' +
      tReplace('summary-skipped', { count: String(summary.skipCount) }) + '</span>';
  }
  if (cancelled) {
    summaryHTML += '<span class="summary-stat" style="color:#93c5fd">' +
      tReplace('compression-cancelled', {
        processed: String(results.length),
        total: String(summary.totalCount)
      }) + '</span>';
  }

  resultsSummary.innerHTML = summaryHTML;
  resultsBody.innerHTML = '';

  results.forEach(function (r) {
    const row = document.createElement('tr');

    const nameCell = document.createElement('td');
    nameCell.className = 'cell-name';
    nameCell.textContent = r.name;
    nameCell.title = r.displayPath || r.name;

    const beforeCell = document.createElement('td');
    beforeCell.className = 'cell-size';
    beforeCell.textContent = formatSize(r.originalSize);

    const afterCell = document.createElement('td');
    afterCell.className = 'cell-size';
    afterCell.textContent = r.status === 'success' ? formatSize(r.compressedSize) : '—';

    const ratioCell = document.createElement('td');
    ratioCell.className = 'cell-ratio';
    if (r.status === 'success') {
      ratioCell.textContent = r.ratio + '%';
      if (r.ratio > 20) ratioCell.classList.add('is-positive');
      else if (r.ratio > 0) ratioCell.classList.add('is-neutral');
    } else {
      ratioCell.textContent = '—';
    }

    const statusCell = document.createElement('td');
    const badge = document.createElement('span');
    badge.className = 'status-badge';

    if (r.status === 'success') {
      badge.classList.add('is-success');
      badge.textContent = t('status-success');
    } else if (r.status === 'failed') {
      badge.classList.add('is-failed');
      badge.textContent = t('status-failed');
      badge.title = r.error || '';
      badge.addEventListener('click', function () {
        if (r.error) alert(tReplace('error-compress', { error: r.error }));
      });
    } else if (r.status === 'skipped') {
      badge.classList.add('is-skipped');
      badge.textContent = t('status-skipped');
    } else {
      badge.textContent = t('status-cancelled');
    }

    statusCell.appendChild(badge);
    row.appendChild(nameCell);
    row.appendChild(beforeCell);
    row.appendChild(afterCell);
    row.appendChild(ratioCell);
    row.appendChild(statusCell);
    resultsBody.appendChild(row);
  });
}

// ---- 事件绑定 ----

oneClickBtn.addEventListener('click', function () {
  if (isCompressing || !engineReady) return;

  scanBtn.disabled = true;
  scanSummary.textContent = t('scanning');
  resultsSection.classList.add('is-hidden');

  ipcRenderer.once('citrus-img:file-list', function (event, data) {
    handleScanResult(data);
    if (!data.success || !data.files || data.files.length === 0) return;

    const processable = data.files.filter(isProcessable);
    if (!processable.length) {
      alert(t('no-files-found'));
      return;
    }

    const confirmed = confirm(tReplace('one-click-confirm', {
      count: String(processable.length)
    }));
    if (!confirmed) return;

    allFiles = data.files;
    selectedSet.clear();
    processable.forEach(function (f) {
      selectedSet.add(f.path);
    });
    renderFileList();

    const params = getCompressionParams('overwrite');
    startCompression(processable, params);
  });

  ipcRenderer.send('citrus-img:scan-files');
});

scanBtn.addEventListener('click', function () {
  if (isCompressing) return;
  scanBtn.disabled = true;
  scanSummary.textContent = t('scanning');
  resultsSection.classList.add('is-hidden');
  ipcRenderer.send('citrus-img:scan-files');
});

selectAllBtn.addEventListener('click', function () {
  if (isCompressing) return;
  selectAllFiles();
});

deselectAllBtn.addEventListener('click', function () {
  if (isCompressing) return;
  deselectAllFiles();
});

selectAllPngBtn.addEventListener('click', function () {
  if (isCompressing) return;
  selectFilesByExt(function (f) { return f.ext === '.png'; });
});

selectAllJpgBtn.addEventListener('click', function () {
  if (isCompressing) return;
  selectFilesByExt(function (f) { return isJpegExt(f.ext); });
});

selectAllWebpBtn.addEventListener('click', function () {
  if (isCompressing) return;
  selectFilesByExt(function (f) { return f.ext === '.webp'; });
});

fileSearchInput.addEventListener('input', renderFileList);

jpegQuality.addEventListener('input', function () {
  jpegQualityValue.textContent = jpegQuality.value;
});
pngCompression.addEventListener('input', function () {
  pngCompressionValue.textContent = pngCompression.value;
});
webpQuality.addEventListener('input', function () {
  webpQualityValue.textContent = webpQuality.value;
});

outputModeRadios.forEach(function (radio) {
  radio.addEventListener('change', function () {
    if (radio.value === 'overwrite') {
      suffixField.classList.add('is-hidden');
      backupField.classList.remove('is-hidden');
    } else {
      suffixField.classList.remove('is-hidden');
      backupField.classList.add('is-hidden');
    }
  });
});

document.getElementsByName('engineMode').forEach(function (radio) {
  radio.addEventListener('change', updateEngineUi);
});

compressBtn.addEventListener('click', function () {
  const selectedFiles = allFiles.filter(f => selectedSet.has(f.path));
  startCompression(selectedFiles, getCompressionParams());
});

previewBtn.addEventListener('click', function () {
  const selectedFiles = allFiles.filter(f => selectedSet.has(f.path));
  const params = getCompressionParams('preview');
  startCompression(selectedFiles, params);
});

cancelBtn.addEventListener('click', function () {
  ipcRenderer.send('citrus-img:cancel-compression');
  cancelBtn.disabled = true;
  cancelBtn.textContent = t('compressing');
});

// ---- IPC ----

function setNodeStatus(path, version, isError) {
  nodePathInput.value = path || '';
  nodeStatus.classList.remove('is-error', 'is-ok');

  if (!path) {
    nodeStatus.textContent = t('node-not-found');
    nodeStatus.classList.add('is-error');
    return;
  }

  if (isError) {
    nodeStatus.textContent = path;
    nodeStatus.classList.add('is-error');
    return;
  }

  nodeStatus.textContent = tReplace('node-detected', {
    version: version || '',
    path: path
  });
  nodeStatus.classList.add('is-ok');
}

detectNodeBtn.addEventListener('click', function () {
  ipcRenderer.send('citrus-img:detect-node');
});

browseNodeBtn.addEventListener('click', function () {
  ipcRenderer.send('citrus-img:browse-node');
});

ipcRenderer.on('citrus-img:node-path', function (event, data) {
  if (data.path) {
    setNodeStatus(data.path, data.version, false);
  }
});

ipcRenderer.on('citrus-img:node-detect-result', function (event, data) {
  if (data.path) {
    setNodeStatus(data.path, data.version, !data.sharpOk);
  } else {
    setNodeStatus(null, null, true);
  }
  if (data.sharpError && getEngineMode() === 'sharp') {
    setEngineStatus({ ok: false, error: data.sharpError });
  } else {
    refreshEngineStatus();
  }
});

ipcRenderer.on('citrus-img:browse-node-result', function (event, data) {
  if (data.ok && data.path) {
    setNodeStatus(data.path, data.version, !data.sharpOk);
  } else if (data.error) {
    setNodeStatus(data.error, null, true);
  }
  refreshEngineStatus();
});

function setEngineStatus(data) {
  engineReady = !!data.ok;
  engineInfo = {
    activeMode: data.activeMode,
    sharp: data.sharp || {},
    builtin: data.builtin || {}
  };

  engineStatusEl.classList.remove('is-error', 'is-ok');
  if (!data.ok) {
    engineStatusEl.textContent = data.error || t('engine-not-ready');
    engineStatusEl.classList.add('is-error');
    engineStatusEl.title = data.error || '';
  } else if (data.activeMode === 'sharp') {
    let text = t('engine-active-sharp');
    if (data.sharp && data.sharp.nodeVersion) {
      text += ' (' + data.sharp.nodeVersion + ')';
    }
    engineStatusEl.textContent = text;
    engineStatusEl.classList.add('is-ok');
  } else if (data.activeMode === 'builtin' && data.builtin && data.builtin.methods) {
    engineStatusEl.textContent = tReplace('engine-active-builtin', {
      methods: data.builtin.methods.join(' | ')
    });
    engineStatusEl.classList.add('is-ok');
    if (data.builtin.error) {
      engineStatusEl.title = data.builtin.error;
    }
  } else {
    engineStatusEl.textContent = t('engine-ready');
    engineStatusEl.classList.add('is-ok');
  }
  updateButtonState();
}

ipcRenderer.on('citrus-img:engine-status', function (event, data) {
  setEngineStatus(data);
});

ipcRenderer.on('citrus-img:sharp-status', function (event, data) {
  setEngineStatus(data);
});

ipcRenderer.on('citrus-img:file-list', function (event, data) {
  handleScanResult(data);
});

ipcRenderer.on('citrus-img:compression-progress', function (event, data) {
  const pct = data.total > 0 ? ((data.current / data.total) * 100).toFixed(1) : 0;
  progressBar.style.width = pct + '%';

  if (data.status === 'cancelled') {
    progressText.textContent = tReplace('compression-cancelled', {
      processed: String(data.current),
      total: String(data.total)
    });
  } else {
    progressText.textContent = tReplace('progress-status', {
      current: String(data.current),
      total: String(data.total),
      fileName: data.fileName
    });
  }
});

ipcRenderer.on('citrus-img:compression-complete', function (event, data) {
  isCompressing = false;
  progressSection.classList.add('is-hidden');
  actionRow.classList.remove('is-hidden');
  cancelBtn.disabled = false;
  cancelBtn.textContent = t('cancel-compression');
  updateButtonState();

  if (!data.success) {
    if (data.error) alert(data.error);
    return;
  }

  resultsSection.classList.remove('is-hidden');
  renderResults(data);
});

// ---- 初始化 ----

function applyI18n() {
  document.querySelectorAll('[data-i18n]').forEach(function (el) {
    el.textContent = t(el.getAttribute('data-i18n'));
  });
  document.querySelectorAll('[data-i18n-placeholder]').forEach(function (el) {
    el.setAttribute('placeholder', t(el.getAttribute('data-i18n-placeholder')));
  });
}

applyI18n();
ipcRenderer.send('citrus-img:get-node-path');
updateEngineUi();
ipcRenderer.send('citrus-img:detect-node');
updateButtonState();
