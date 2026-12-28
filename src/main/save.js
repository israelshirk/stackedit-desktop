const { writeFile } = require('node:fs/promises');
const path = require('node:path');

const FORMATS = { md: 'Markdown', html: 'HTML', json: 'JSON', pdf: 'PDF' };

function toFileName(name, extension) {
  // Finder does not allow slashes and colons, a leading dot would hide the file
  const safe = `${name || ''}`.replace(/[/:\\\x00-\x1f\x7f]+/g, ' ').trim().replace(/^\.+/, '').slice(0, 200);
  return `${safe || 'Untitled'}.${extension}`;
}

/**
 * Ask where to save, then write. Chromium downloads are not used: they write a hidden copy in
 * the Downloads folder while the dialog is open, which stays there if the app is killed.
 */
async function saveAs(parentWindow, { name, extension, data }) {
  const { app, dialog } = require('electron');
  const { canceled, filePath } = await dialog.showSaveDialog(parentWindow, {
    defaultPath: path.join(app.getPath('documents'), toFileName(name, extension)),
    filters: [{ name: FORMATS[extension], extensions: [extension] }],
  });
  if (canceled || !filePath) return false;
  await writeFile(filePath, data);
  return true;
}

function saveText(parentWindow, { name, extension, text }) {
  if (typeof text !== 'string' || !['md', 'html', 'json'].includes(extension)) throw new Error('File can not be exported.');
  return saveAs(parentWindow, { name, extension, data: text });
}

module.exports = { saveAs, saveText, toFileName };
