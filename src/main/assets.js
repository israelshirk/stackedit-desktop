// Serves the bundled StackEdit build on stackedit://app/
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { APP_ORIGIN } = require('./network');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

const PAGE_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "worker-src 'self'",
  "style-src 'self' 'unsafe-inline'", // KaTeX, Mermaid and Vue set inline styles
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'none'",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

// Handlebars compiles templates with `new Function`. Only the isolated template worker
// is allowed to, it has no DOM and no access to the documents besides the exported one.
const WORKER_CSP = "default-src 'none'; script-src 'self' 'unsafe-eval'; connect-src 'none'";

function resolveAsset(rootDir, url) {
  const { origin, protocol, host, pathname } = new URL(url);
  if (origin !== APP_ORIGIN && `${protocol}//${host}` !== APP_ORIGIN) return null;
  let relative;
  try {
    relative = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (relative.includes('\0')) return null;
  const file = path.join(rootDir, relative === '/' ? 'index.html' : relative);
  return file.startsWith(rootDir + path.sep) ? file : null;
}

function headersFor(file) {
  return {
    'Content-Type': MIME_TYPES[path.extname(file)] || 'application/octet-stream',
    'Content-Security-Policy': /^templateWorker-[\w-]+\.js$/.test(path.basename(file)) ? WORKER_CSP : PAGE_CSP,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Opener-Policy': 'same-origin',
  };
}

function createAssetHandler(rootDir) {
  return async ({ url, method }) => {
    const file = method === 'GET' ? resolveAsset(rootDir, url) : null;
    if (!file) return new Response(null, { status: 404 });
    try {
      return new Response(await readFile(file), { headers: headersFor(file) });
    } catch {
      return new Response(null, { status: 404 });
    }
  };
}

module.exports = { createAssetHandler, resolveAsset, headersFor };
