const assert = require('node:assert/strict');
const http = require('node:http');
const { after, before, describe, test } = require('node:test');
const { launch, quit, createProfile, removeProfile, stubDialogs, setText } = require('./helpers');

describe('network isolation', () => {
  let profile; let app; let page; let server; let port; const hits = [];
  before(async () => {
    server = http.createServer((req, res) => { hits.push(req.url); res.end('leaked'); });
    server.on('connection', () => hits.push('connection'));
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    ({ port } = server.address());
    profile = createProfile();
    ({ app, page } = await launch(profile));
  });
  after(async () => {
    await quit(app);
    server.close();
    removeProfile(profile);
  });

  test('control: the test server detects requests', async () => {
    assert.equal(await (await fetch(`http://127.0.0.1:${port}/control`)).text(), 'leaked');
    assert.ok(hits.includes('/control'));
    hits.length = 0;
  });

  test('a hostile document can not reach the network', async () => {
    const url = `http://127.0.0.1:${port}`;
    await setText(page, [
      `![pixel](${url}/img)`, '', `<img src="${url}/raw">`, `<iframe src="${url}/frame"></iframe>`,
      `<svg><image xlink:href="${url}/svg"></image></svg>`, `<img src=x onerror="fetch('${url}/xss')">`,
      `<script>fetch('${url}/script')</script>`, `<div style="background:url(${url}/css)">x</div>`, '',
      '```mermaid', 'graph LR', `A[<img src='${url}/mermaid'>] --> B`, `click A "${url}/click"`, '```', '',
    ].join('\n'));
    await page.locator('.preview__inner-2 img').first().waitFor({ state: 'attached' });
    await page.waitForTimeout(1500);
    assert.deepEqual(hits, []);
  });

  test('page scripts can not reach the network', async () => {
    const results = await page.evaluate(async (base) => {
      const attempt = async fn => { try { await fn(); return 'reached'; } catch { return 'blocked'; } };
      const load = (tag, props) => new Promise((resolve, reject) => {
        const elt = Object.assign(document.createElement(tag), props, { onload: resolve, onerror: reject });
        document.head.appendChild(elt);
        setTimeout(reject, 1500);
      });
      return Promise.all([
        attempt(() => fetch(`${base}/fetch`, { mode: 'no-cors' })),
        attempt(() => new Promise((resolve, reject) => {
          const ws = new WebSocket(base.replace('http', 'ws'));
          ws.onopen = resolve; ws.onerror = reject; ws.onclose = reject;
        })),
        attempt(() => load('script', { src: `${base}/js` })),
        attempt(() => load('link', { rel: 'stylesheet', href: `${base}/css` })),
        attempt(() => load('link', { rel: 'prefetch', href: `${base}/prefetch` })),
        attempt(async () => { navigator.sendBeacon(`${base}/beacon`, 'x'); throw new Error('checked by the server'); }),
      ]);
    }, `http://127.0.0.1:${port}`);
    await page.waitForTimeout(500);
    assert.deepEqual(new Set(results), new Set(['blocked']));
    assert.deepEqual(hits, []);
  });

  test('blocking does not depend on the content security policy', async () => {
    // Requests made by the browser process bypass the CSP, only the session rules apply
    const outcome = await app.evaluate(async ({ session, net }, url) => {
      const attempts = [
        () => session.defaultSession.fetch(url),
        () => net.fetch(url),
        () => session.fromPartition('other').fetch(url),
      ];
      return Promise.all(attempts.map(fn => fn().then(() => 'reached', () => 'blocked')));
    }, `http://127.0.0.1:${port}/main`);
    assert.deepEqual(outcome, ['blocked', 'blocked', 'blocked']);
    assert.deepEqual(hits, []);
  });

  test('host names do not resolve', async () => {
    const outcome = await app.evaluate(({ session }) =>
      session.defaultSession.resolveHost('example.com').then(() => 'resolved', () => 'failed'));
    assert.equal(outcome, 'failed');
  });

  test('PDF rendering can not reach the network', async () => {
    await stubDialogs(app, { showSaveDialog: { canceled: true } });
    const result = await page.evaluate(async (base) => {
      try {
        await window.desktop.exportPdf({ name: 'x', options: {}, html: `<link rel="stylesheet" href="${base}/pdf.css"><img src="${base}/pdf.png"><meta http-equiv="refresh" content="0;url=${base}/refresh">` });
        return 'done';
      } catch (err) { return err.message; }
    }, `http://127.0.0.1:${port}`).catch(err => err.message);
    assert.ok(result);
    assert.deepEqual(hits, []);
  }, { timeout: 15000 });

  test('links and navigations ask before leaving the app', async () => {
    await stubDialogs(app, { showMessageBox: { response: 1 } });
    await page.evaluate((url) => { window.open(url); window.location.href = `${url}/navigate`; }, `http://127.0.0.1:${port}`);
    await page.waitForTimeout(500);
    const dialogs = await app.evaluate(() => global.shownDialogs.length);
    assert.equal(dialogs, 2);
    assert.ok(page.url().startsWith('stackedit://app/'));
    assert.equal(app.windows().length, 1);
    assert.deepEqual(hits, []);
  });

  test('exposes nothing but the bridge to the page', async () => {
    const exposed = await page.evaluate(() => ({
      node: typeof window.require + typeof window.process, bridge: Object.keys(window.desktop).sort(),
    }));
    assert.deepEqual(exposed, { node: 'undefinedundefined', bridge: ['exportPdf', 'onCommand', 'onFlush', 'ready', 'saveFile'] });
  });
});
