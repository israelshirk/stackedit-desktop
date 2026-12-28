const assert = require('node:assert/strict');
const { mkdtempSync, writeFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { resolveAsset, headersFor } = require('../../src/main/assets');
const { readMarkdown } = require('../../src/main/files');
const { isLocalUrl, lockSession } = require('../../src/main/network');
const { toPrintOptions } = require('../../src/main/pdf');
const { toFileName } = require('../../src/main/save');

test('only bundled and in-memory URLs are local', () => {
  for (const url of ['stackedit://app/', 'stackedit://app/assets/a.js', 'blob:stackedit://app/1', 'data:image/png;base64,AA', 'stackedit-print://document/']) {
    assert.ok(isLocalUrl(url), url);
  }
  for (const url of ['https://stackedit.io/', 'http://127.0.0.1/', 'ws://localhost/', 'wss://a.b/', 'file:///etc/passwd', 'ftp://a/',
    'stackedit://evil/', 'blob:https://a.b/1', 'chrome://gpu', 'devtools://x', '', 'nonsense']) {
    assert.ok(!isLocalUrl(url), url);
  }
});

test('sessions cancel remote requests and deny permissions', () => {
  const handlers = {};
  lockSession({
    webRequest: { onBeforeRequest: (fn) => { handlers.request = fn; } },
    setPermissionRequestHandler: (fn) => { handlers.permission = fn; },
    setPermissionCheckHandler: (fn) => { handlers.check = fn; },
    setDevicePermissionHandler: (fn) => { handlers.device = fn; },
  });
  const cancelled = (url) => { let result; handlers.request({ url }, (res) => { result = res.cancel; }); return result; };
  assert.equal(cancelled('https://a.b/'), true);
  assert.equal(cancelled('stackedit://app/'), false);
  for (const name of ['media', 'geolocation', 'notifications', 'openExternal', 'clipboard-read']) assert.equal(handlers.check(null, name), false);
  assert.equal(handlers.device({}), false);
});

test('assets can not escape the bundle', () => {
  const root = path.resolve('/bundle');
  assert.equal(resolveAsset(root, 'stackedit://app/'), path.join(root, 'index.html'));
  assert.equal(resolveAsset(root, 'stackedit://app/assets/a.js'), path.join(root, 'assets/a.js'));
  for (const url of ['stackedit://app/..%2f..%2fetc/passwd', 'stackedit://app/%2e%2e%2f%2e%2e%2fetc', 'stackedit://app/a%00.js', 'stackedit://app/%ff', 'stackedit://evil/index.html']) {
    const file = resolveAsset(root, url);
    assert.ok(file === null || file.startsWith(root + path.sep), `${url} -> ${file}`);
  }
});

test('only the template worker may evaluate code', () => {
  assert.match(headersFor('/x/templateWorker-Ab_1.js')['Content-Security-Policy'], /unsafe-eval/);
  for (const file of ['/x/index.html', '/x/index-1.js']) {
    const csp = headersFor(file)['Content-Security-Policy'];
    assert.doesNotMatch(csp, /unsafe-eval|https?:|\*/);
    assert.match(csp, /connect-src 'none'/);
  }
});

test('print options are sanitized', () => {
  const inches = mm => mm / 25.4;
  assert.deepEqual(toPrintOptions(null).margins, { top: inches(25), right: inches(25), bottom: inches(25), left: inches(25) });
  const options = toPrintOptions({ pageSize: 'Tabloid', marginTop: '10', marginLeft: -5, marginRight: 1e9, marginBottom: 0 });
  assert.equal(options.pageSize, 'Letter');
  assert.deepEqual(options.margins, { top: inches(10), right: inches(100), bottom: 0, left: 0 });
});

test('file names are safe', () => {
  assert.equal(toFileName('a/b:c', 'pdf'), 'a b c.pdf');
  assert.ok(!/[/\\:]/.test(toFileName('../../x', 'pdf')));
  assert.ok(!toFileName('.hidden', 'pdf').startsWith('.'));
  assert.equal(toFileName('', 'md'), 'Untitled.md');
});

test('imports decode UTF-8 strictly', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'stackedit-unit-'));
  try {
    const file = (name, data) => { writeFileSync(path.join(dir, name), data); return path.join(dir, name); };
    assert.deepEqual(await readMarkdown(file('Note.v2.md', 'é\r\nb\r')), { name: 'Note.v2', text: 'é\nb\n' });
    await assert.rejects(readMarkdown(file('b.md', Buffer.from([0xff, 0xfe]))), /not a UTF-8/);
    await assert.rejects(readMarkdown(file('c.md', Buffer.alloc(21 * 1024 * 1024))), /too large/);
    await assert.rejects(readMarkdown(dir), /not a file/);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
