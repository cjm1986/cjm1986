const { BrowserWindow } = require('electron');
const Path = require('path');

let panel = null;
let pendingResults = null;

/**
 * 打开图片压缩面板
 */
function openCompressPanel() {
  if (panel) {
    panel.show();
    return;
  }

  const win = panel = new BrowserWindow({
    width: 960,
    height: 900,
    minWidth: 720,
    minHeight: 560,
    resizable: true,
    autoHideMenuBar: true,
    minimizable: true,
    maximizable: false,
    fullscreenable: false,
    show: false,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false
    }
  });

  win.on('ready-to-show', () => win.show());
  win.setMenuBarVisibility(false);
  win.on('closed', () => {
    panel = null;
  });

  win.webContents.once('did-finish-load', () => {
    if (pendingResults) {
      const channel = pendingResults.channel;
      const data = pendingResults.data;
      pendingResults = null;
      win.webContents.send(channel, data);
    }
  });

  const filePath = Path.join(__dirname, './renderer/panel/index.html');
  const lang = (Editor && Editor.I18n && Editor.I18n.getLanguage)
    ? Editor.I18n.getLanguage()
    : 'en';
  win.loadURL(`file://${filePath}?lang=${lang}`);
}

function sendToPanel(channel, data) {
  if (panel && panel.webContents) {
    panel.webContents.send(channel, data);
    return;
  }
  pendingResults = { channel, data };
}

function sendFileList(data) {
  sendToPanel('citrus-img:file-list', data);
}

function sendProgress(data) {
  sendToPanel('citrus-img:compression-progress', data);
}

function sendResult(data) {
  sendToPanel('citrus-img:compression-result', data);
}

function sendComplete(data) {
  sendToPanel('citrus-img:compression-complete', data);
}

function sendEngineStatus(data) {
  sendToPanel('citrus-img:engine-status', data);
  sendToPanel('citrus-img:sharp-status', data);
}

module.exports = {
  openCompressPanel,
  sendFileList,
  sendProgress,
  sendResult,
  sendComplete,
  sendEngineStatus,
  sendSharpStatus: sendEngineStatus
};
