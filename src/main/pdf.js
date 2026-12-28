// Local replacement for the wkhtmltopdf server of stackedit.io.
const { randomUUID } = require('node:crypto');
const { writeFile } = require('node:fs/promises');
const path = require('node:path');
const { PRINT_SCHEME } = require('./network');

const PAGE_SIZES = ['A3', 'A4', 'Legal', 'Letter'];
const DEFAULT_MARGIN = 25;
const MAX_MARGIN = 100;
const MM_PER_INCH = 25.4;
const MAX_HTML_LENGTH = 100 * 1024 * 1024;

// Documents are rendered without scripts, and can only use what they embed.
const PRINT_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'";

function toPrintOptions(options = {}) {
  const margin = (value) => {
    const parsed = Number.parseFloat(value);
    const mm = Number.isFinite(parsed) ? Math.min(Math.max(parsed, 0), MAX_MARGIN) : DEFAULT_MARGIN;
    return mm / MM_PER_INCH;
  };
  const { pageSize, marginTop, marginRight, marginBottom, marginLeft } = options || {};
  return {
    pageSize: PAGE_SIZES.includes(pageSize) ? pageSize : 'Letter',
    printBackground: true,
    generateTaggedPDF: true,
    margins: {
      top: margin(marginTop),
      right: margin(marginRight),
      bottom: margin(marginBottom),
      left: margin(marginLeft),
    },
  };
}

function toFileName(name, extension) {
  // Finder does not allow slashes and colons, a leading dot would hide the file
  const safe = `${name || ''}`.replace(/[/:\\\x00-\x1f\x7f]+/g, ' ').trim().replace(/^\.+/, '').slice(0, 200);
  return `${safe || 'Untitled'}.${extension}`;
}

async function renderPdf(html, options) {
  if (typeof html !== 'string' || html.length > MAX_HTML_LENGTH) throw new Error('Document can not be exported.');
  const { BrowserWindow, session } = require('electron');
  // Not prefixed by `persist:`, so nothing is written to disk
  const printSession = session.fromPartition(`print-${randomUUID()}`, { cache: false });
  printSession.protocol.handle(PRINT_SCHEME, ({ url }) => (new URL(url).pathname === '/'
    ? new Response(html, {
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': PRINT_CSP },
    })
    : new Response(null, { status: 404 })));
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      session: printSession, sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false,
    },
  });
  try {
    await win.loadURL(`${PRINT_SCHEME}://document/`);
    return await win.webContents.printToPDF(toPrintOptions(options));
  } finally {
    win.destroy();
    printSession.protocol.unhandle(PRINT_SCHEME);
  }
}

async function exportPdf(parentWindow, { html, name, options }) {
  const { app, dialog } = require('electron');
  const pdf = await renderPdf(html, options);
  const { canceled, filePath } = await dialog.showSaveDialog(parentWindow, {
    defaultPath: path.join(app.getPath('documents'), toFileName(name, 'pdf')),
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  if (canceled || !filePath) return false;
  await writeFile(filePath, pdf);
  return true;
}

module.exports = { exportPdf, renderPdf, toPrintOptions, toFileName };
