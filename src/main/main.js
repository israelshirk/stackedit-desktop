const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, session, shell, systemPreferences } = require('electron');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { createAssetHandler } = require('./assets');
const { readMarkdown, MARKDOWN_EXTENSIONS } = require('./files');
const { buildMenu, buildContextMenu } = require('./menu');
const { APP_ORIGIN, APP_SCHEME, PRINT_SCHEME, applySwitches, lockSession } = require('./network');
const { exportPdf, toFileName } = require('./pdf');

const FLUSH_TIMEOUT = 5000;
const MAX_LINK_LENGTH = 1500;

// Would let any local process drive the page. The other debugging switches are disabled by fuses.
if (app.isPackaged && ['remote-debugging-port', 'remote-debugging-pipe'].some(name => app.commandLine.hasSwitch(name))) {
  app.exit(1);
}

applySwitches(app.commandLine);
app.enableSandbox();
protocol.registerSchemesAsPrivileged([
  { scheme: APP_SCHEME, privileges: { standard: true, secure: true, codeCache: true } },
  { scheme: PRINT_SCHEME, privileges: { standard: true, secure: true } },
]);

let mainWindow = null;
let rendererReady = false;
let isQuitting = false;
let blockedRequests = 0;
const pendingCommands = [];

// ---- Renderer communication

const isAppFrame = event => event.senderFrame
  && event.senderFrame === event.sender.mainFrame
  && event.senderFrame.url.startsWith(`${APP_ORIGIN}/`)
  && mainWindow && event.sender === mainWindow.webContents;

function send(name, payload) {
  if (mainWindow && rendererReady) {
    mainWindow.webContents.send('app:command', name, payload);
    return;
  }
  // The window may be closed or still loading
  pendingCommands.push([name, payload]);
  if (!mainWindow && app.isReady()) createMainWindow();
}

ipcMain.on('app:ready', (event) => {
  if (!isAppFrame(event)) return;
  rendererReady = true;
  pendingCommands.splice(0).forEach(([name, payload]) => send(name, payload));
});

ipcMain.handle('pdf:export', (event, request) => {
  if (!isAppFrame(event)) throw new Error('Unauthorized.');
  return exportPdf(mainWindow, request || {});
});

// ---- Files

async function importPath(filePath) {
  try {
    send('importMarkdown', await readMarkdown(filePath));
  } catch (err) {
    send('error', err.message);
  }
}

async function importFiles() {
  const options = {
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Markdown', extensions: MARKDOWN_EXTENSIONS }],
  };
  const { filePaths } = await (mainWindow
    ? dialog.showOpenDialog(mainWindow, options)
    : dialog.showOpenDialog(options));
  for (const filePath of filePaths) await importPath(filePath);
}

// ---- Privacy

const getFileVaultStatus = () => new Promise((resolve) => {
  execFile('/usr/bin/fdesetup', ['status'], { timeout: 5000 }, (err, stdout) => {
    if (/FileVault is On/i.test(stdout)) resolve('on');
    else if (/FileVault is Off/i.test(stdout)) resolve('off');
    else resolve('unknown');
  });
});

async function showPrivacy() {
  const fileVault = await getFileVaultStatus();
  dialog.showMessageBox({
    type: fileVault === 'on' ? 'info' : 'warning',
    message: 'Privacy Status',
    detail: [
      `Network: blocked (${blockedRequests} request${blockedRequests === 1 ? '' : 's'} refused since launch)`,
      `Disk encryption (FileVault): ${fileVault}`,
      `Documents: ${app.getPath('userData')}`,
      '',
      'Exports and workspace backups are regular files. They are not encrypted by this app.',
    ].join('\n'),
  });
}

async function warnIfDiskIsNotEncrypted() {
  if (await getFileVaultStatus() !== 'off') return;
  dialog.showMessageBox({
    type: 'warning',
    message: 'FileVault is turned off',
    detail: 'StackEdit Desktop relies on disk encryption to protect your documents. Turn on FileVault in System Settings › Privacy & Security before storing sensitive information.',
  });
}

async function openExternal(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return;
  }
  if (!['https:', 'http:', 'mailto:'].includes(parsed.protocol)) return;
  const { href, host } = parsed;
  // What can not be shown entirely could carry data out unnoticed
  if (href.length > MAX_LINK_LENGTH) {
    dialog.showMessageBox(mainWindow, {
      type: 'warning',
      message: 'This link was not opened',
      detail: `It is too long to be shown entirely (${href.length} characters).${host ? `\n\nSite: ${host}` : ''}`,
    });
    return;
  }
  const { response } = await dialog.showMessageBox(mainWindow, {
    type: 'question',
    message: host ? `Open this link to ${host} outside of StackEdit?` : 'Open this link outside of StackEdit?',
    detail: href,
    buttons: ['Open', 'Cancel'],
    defaultId: 1,
    cancelId: 1,
  });
  if (response === 0) shell.openExternal(href);
}

// ---- Window

const windowStateFile = () => path.join(app.getPath('userData'), 'window-state.json');

function readWindowState() {
  try {
    const { width, height, x, y } = JSON.parse(fs.readFileSync(windowStateFile(), 'utf8'));
    if ([width, height, x, y].every(Number.isInteger)) {
      const { screen } = require('electron');
      const area = screen.getDisplayMatching({ width, height, x, y }).workArea;
      const isVisible = x < area.x + area.width && x + width > area.x && y >= area.y && y < area.y + area.height;
      return isVisible ? { width, height, x, y } : { width, height };
    }
  } catch { /* First launch */ }
  return { width: 1280, height: 860 };
}

/** Ask the page to persist pending edits. Resolves to an error message, or null. */
const flush = win => new Promise((resolve) => {
  const finish = (error) => {
    clearTimeout(timeoutId);
    ipcMain.removeListener('app:flushed', onFlushed);
    resolve(error);
  };
  const onFlushed = (event, error) => {
    if (isAppFrame(event)) finish(error);
  };
  const timeoutId = setTimeout(() => finish('The editor is not responding.'), FLUSH_TIMEOUT);
  ipcMain.on('app:flushed', onFlushed);
  win.webContents.send('app:flush');
});

async function closeWindow(win) {
  const error = rendererReady && !win.webContents.isCrashed() ? await flush(win) : null;
  if (error) {
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning',
      message: 'Some changes are not saved',
      detail: error,
      buttons: ['Keep Open', 'Close Anyway'],
      defaultId: 0,
      cancelId: 0,
    });
    if (response === 0) {
      isQuitting = false;
      return;
    }
  }
  if (!win.isFullScreen()) {
    try {
      fs.writeFileSync(windowStateFile(), JSON.stringify(win.getNormalBounds()));
    } catch { /* Not critical */ }
  }
  win.webContents.session.flushStorageData();
  win.destroy();
  if (isQuitting) app.quit();
}

function createMainWindow() {
  rendererReady = false;
  const win = new BrowserWindow({
    ...readWindowState(),
    minWidth: 480,
    minHeight: 360,
    title: app.name,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      devTools: !app.isPackaged,
      spellcheck: true, // Uses the macOS spell checker, which is local
    },
  });
  mainWindow = win;

  let isClosing = false;
  win.on('close', (event) => {
    event.preventDefault();
    if (isClosing) return;
    isClosing = true;
    closeWindow(win).finally(() => { isClosing = false; });
  });
  win.on('closed', () => {
    mainWindow = null;
    rendererReady = false;
  });
  win.once('ready-to-show', () => win.show());
  // Only once another page is there. Links start navigations that are cancelled or stay in the page.
  win.webContents.on('did-navigate', () => { rendererReady = false; });
  win.webContents.on('context-menu', (event, params) => {
    const menu = buildContextMenu(win, params);
    if (menu) menu.popup({ window: win });
  });
  win.webContents.on('render-process-gone', async (event, { reason }) => {
    rendererReady = false;
    if (reason === 'clean-exit') return;
    await dialog.showMessageBox({ type: 'error', message: 'The editor stopped unexpectedly', detail: 'It will be reloaded. Your files are saved every second.' });
    if (!win.isDestroyed()) win.webContents.reload();
  });
  win.loadURL(`${APP_ORIGIN}/`);
}

// Applies to every page, including the hidden one that renders PDFs
app.on('web-contents-created', (event, contents) => {
  contents.on('will-navigate', (navigation) => {
    const { protocol: scheme, host, pathname } = new URL(navigation.url);
    if (scheme === `${APP_SCHEME}:` && host === 'app' && pathname === '/') return; // Reload
    navigation.preventDefault();
    openExternal(navigation.url);
  });
  contents.on('will-attach-webview', webview => webview.preventDefault());
  contents.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: 'deny' };
  });
  contents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
});

app.on('session-created', (created) => {
  lockSession(created, { onBlocked: () => { blockedRequests += 1; } });
});

// ---- Application

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) {
      createMainWindow();
      return;
    }
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
  });

  app.on('open-file', (event, filePath) => {
    event.preventDefault();
    importPath(filePath);
  });
  app.on('before-quit', () => { isQuitting = true; });
  app.on('window-all-closed', () => { /* Stay in the Dock like other Mac apps */ });
  app.on('activate', () => {
    if (!mainWindow) createMainWindow();
  });

  app.whenReady().then(() => {
    // Documents are only readable by the current user
    fs.chmodSync(app.getPath('userData'), 0o700);
    // macOS would otherwise keep pictures of the windows to restore them
    if (process.platform === 'darwin') systemPreferences.setUserDefault('NSQuitAlwaysKeepsWindows', 'boolean', false);

    session.defaultSession.protocol.handle(APP_SCHEME, createAssetHandler(path.join(__dirname, '../../dist/renderer')));
    session.defaultSession.on('will-download', (event, item) => {
      if (!item.getURL().startsWith(`blob:${APP_ORIGIN}/`)) {
        event.preventDefault();
        return;
      }
      const extension = path.extname(item.getFilename()).slice(1) || 'txt';
      const name = item.getFilename().slice(0, -(extension.length + 1));
      item.setSaveDialogOptions({ defaultPath: path.join(app.getPath('documents'), toFileName(name, extension)) });
    });

    Menu.setApplicationMenu(buildMenu({ send, importFiles, showPrivacy }));
    app.setAboutPanelOptions({
      applicationName: app.name,
      credits: 'Offline build of StackEdit.\nStackEdit © Dock5 Software Ltd., Apache License 2.0.\nOriginal desktop wrapper © Sanjay Sunil, MIT License.',
    });
    createMainWindow();
    warnIfDiskIsNotEncrypted();
  });
}
