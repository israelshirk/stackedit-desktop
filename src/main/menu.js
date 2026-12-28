const { Menu, app } = require('electron');

function buildMenu({ send, importFiles, showPrivacy }) {
  const command = (label, name, accelerator) => ({ label, accelerator, click: () => send(name) });
  const separator = { type: 'separator' };
  return Menu.buildFromTemplate([
    {
      label: app.name,
      submenu: [
        { role: 'about' },
        { label: 'Privacy Status…', click: showPrivacy },
        separator,
        command('Settings…', 'settings', 'Cmd+,'),
        separator,
        { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' },
        separator,
        { role: 'quit' },
      ],
    },
    {
      label: 'File',
      submenu: [
        command('New File', 'newFile', 'Cmd+N'),
        { label: 'Import Markdown…', accelerator: 'Cmd+O', click: importFiles },
        separator,
        command('Export as Markdown…', 'exportMarkdown', 'Cmd+Shift+E'),
        command('Export as HTML…', 'exportHtml'),
        command('Export as PDF…', 'exportPdf', 'Cmd+Shift+P'),
        command('Templates…', 'templates'),
        separator,
        command('Workspace Backup…', 'backup'),
        separator,
        command('Print…', 'print', 'Cmd+P'),
        separator,
        { role: 'close' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        command('Undo', 'undo', 'Cmd+Z'),
        command('Redo', 'redo', 'Shift+Cmd+Z'),
        separator,
        { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'pasteAndMatchStyle' }, { role: 'selectAll' },
        separator,
        { label: 'Speech', submenu: [{ role: 'startSpeaking' }, { role: 'stopSpeaking' }] },
      ],
    },
    {
      label: 'View',
      submenu: [
        command('Toggle File Explorer', 'toggleExplorer', 'Cmd+Alt+E'),
        command('Toggle Side Preview', 'toggleSidePreview', 'Cmd+Alt+P'),
        command('Toggle Reader Mode', 'toggleEditor', 'Cmd+Alt+R'),
        command('Toggle Menu Side Bar', 'toggleSideBar', 'Cmd+Alt+M'),
        separator,
        { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' },
        separator,
        { role: 'togglefullscreen' },
        ...(app.isPackaged ? [] : [separator, { role: 'toggleDevTools' }]),
      ],
    },
    { role: 'windowMenu' },
  ]);
}

function buildContextMenu(win, params) {
  const items = [];
  params.dictionarySuggestions.forEach(suggestion => items.push({
    label: suggestion,
    click: () => win.webContents.replaceMisspelling(suggestion),
  }));
  if (items.length) items.push({ type: 'separator' });
  if (params.isEditable) items.push({ role: 'cut' });
  if (params.isEditable || params.selectionText) items.push({ role: 'copy' });
  if (params.isEditable) items.push({ role: 'paste' }, { role: 'selectAll' });
  return items.length ? Menu.buildFromTemplate(items) : null;
}

module.exports = { buildMenu, buildContextMenu };
