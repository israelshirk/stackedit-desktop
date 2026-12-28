const assert = require('node:assert/strict');
const { readFileSync, writeFileSync, existsSync, statSync } = require('node:fs');
const path = require('node:path');
const { after, before, describe, test } = require('node:test');
const { launch, quit, createProfile, removeProfile, clickMenu, stubDialogs, setText } = require('./helpers');

const waitFor = async (check, message, timeout = 10000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.fail(message);
};

describe('editor', () => {
  let profile; let app; let page; let errors;
  before(async () => {
    profile = createProfile();
    ({ app, page, errors } = await launch(profile));
  });
  after(async () => {
    await quit(app);
    removeProfile(profile);
  });
  const preview = selector => page.locator(`.preview__inner-2 ${selector}`);

  test('renders markdown, math, diagrams, music and code', async () => {
    await setText(page, [
      '# Visit note', '', '**bold** ==mark== H~2~O x^2^ :smile: [^1] and [link](#visit-note)', '', '[^1]: Footnote', '',
      '- [x] done', '- [ ] todo', '', '|a|b|', '|:-:|--|', '|1|2|', '', '$E=mc^2$', '',
      '```js', 'const a = 1;', '```', '', '```mermaid', 'graph LR', 'A[Start] --> B[End]', '```', '',
      '```abc', 'X:1', 'K:C', 'CDEF|', '```', '',
    ].join('\n'));
    await preview('.katex').first().waitFor();
    await preview('svg[id^=mermaid]').waitFor();
    await preview('.abc-notation-block svg').waitFor();
    assert.equal(await preview('h1').textContent(), 'Visit note');
    assert.equal(await preview('h1').getAttribute('id'), 'visit-note');
    assert.equal(await preview('mark').textContent(), 'mark');
    assert.equal(await preview('sub').first().textContent(), '2');
    assert.ok((await preview('p').first().textContent()).includes('😄'));
    assert.equal(await preview('input[type=checkbox]').count(), 2);
    assert.equal(await preview('td').first().getAttribute('align'), 'center');
    assert.ok(await preview('.token.keyword').count() > 0);
    assert.equal(await preview('a', { hasText: 'link' }).first().getAttribute('href') !== null, true);
    assert.equal(await page.locator('.preview__inner-2 a[href="#visit-note"]').count(), 1);
    assert.ok((await preview('svg[id^=mermaid]').textContent()).includes('Start'));
  });

  test('has no cloud entry left in the menu', async () => {
    await page.locator('.navigation-bar__button--stackedit').click();
    const text = await page.locator('.side-bar').innerText();
    for (const word of ['Google', 'Synchronize', 'Publish', 'Workspaces', 'Accounts', 'Badges', 'sponsor']) {
      assert.ok(!text.includes(word), `${word} is still in the menu`);
    }
    assert.ok(text.includes('this Mac'));
    await page.locator('.navigation-bar__button--stackedit').click();
  });

  test('exports to PDF without a server', async () => {
    const file = path.join(profile, 'export.pdf');
    await stubDialogs(app, { showSaveDialog: { canceled: false, filePath: file } });
    await clickMenu(app, 'File', 'Export as PDF…');
    await page.locator('.modal .button--resolve').click();
    await waitFor(() => existsSync(file) && statSync(file).size > 0, 'PDF was not written');
    const pdf = readFileSync(file);
    assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
    assert.ok(pdf.includes('KaTeX'), 'KaTeX fonts are not embedded');
  });

  test('exports self-contained HTML', async () => {
    const file = path.join(profile, 'export.html');
    await app.evaluate(({ session }, savePath) => {
      session.defaultSession.once('will-download', (event, item) => item.setSavePath(savePath));
    }, file);
    await clickMenu(app, 'File', 'Export as HTML…');
    await page.locator('.modal .button--resolve').click();
    await waitFor(() => existsSync(file) && statSync(file).size > 0, 'HTML was not written');
    await page.waitForTimeout(300);
    const html = readFileSync(file, 'utf8');
    assert.ok(html.includes('Visit note') && html.includes('<svg'));
    assert.ok(!/<(link|script|img|iframe)\b[^>]*https?:/.test(html), 'export loads remote resources');
    assert.ok(!/url\((?!["']?(data:|#))/.test(html), 'export styles load remote resources');
  });

  test('HTML exports do not load remote content', async () => {
    const file = path.join(profile, 'remote.html');
    await setText(page, ['![chart](https://a.example/x.png)', '', '<iframe src="//b.example/f"></iframe>', '',
      '<svg><image xlink:href="https://c.example/i.png"></image><rect fill="url(https://d.example/#a)"></rect></svg>', '',
      '<table background="https://e.example/bg.png"><tr><td>cell</td></tr></table>', '',
      '```mermaid', '%%{init: {"themeCSS": ".node { background: u\\\\72l(https://f.example/) }"}}%%', 'graph LR',
      `A["<img srcset='x 1x, https://g.example/a.png 2x'>"] --> B`, 'style B fill:#fff', '```', '',
      '![kept](data:image/gif;base64,R0lGODlhAQABAAAAACw=)', ''].join('\n'));
    await app.evaluate(({ session }, savePath) => {
      session.defaultSession.once('will-download', (event, item) => item.setSavePath(savePath));
    }, file);
    await clickMenu(app, 'File', 'Export as HTML…');
    await page.locator('.modal .button--resolve').click();
    await waitFor(() => existsSync(file) && statSync(file).size > 0, 'HTML was not written');
    await page.waitForTimeout(300);
    const html = readFileSync(file, 'utf8');
    assert.ok(html.includes('<a href="https://a.example/x.png">chart</a>'), 'picture is not replaced by a link');
    assert.ok(html.includes('src="data:image/gif'), 'embedded picture is lost');
    assert.ok(/<svg[^>]*id="mermaid/.test(html), 'diagram is lost');
    assert.ok(!/srcset=|[fg]\.example/.test(html), 'diagram loads remote resources');
    assert.ok(html.includes('Content-Security-Policy'));
    assert.ok(!/(src|background|xlink:href|fill)="[^"]*example/.test(html), 'export loads remote resources');
  });

  test('imports a file and refuses unreadable ones', async () => {
    const good = path.join(profile, 'Imported note.md');
    const bad = path.join(profile, 'binary.md');
    writeFileSync(good, '# From disk\r\n\r\nLine\r\n');
    writeFileSync(bad, Buffer.from([0xff, 0xfe, 0x00, 0x80]));
    await stubDialogs(app, { showOpenDialog: { canceled: false, filePaths: [good] } });
    await clickMenu(app, 'File', 'Import Markdown…');
    await page.locator('.preview__inner-2 h1', { hasText: 'From disk' }).waitFor();
    assert.equal(await page.locator('.navigation-bar__title--input').inputValue(), 'Imported note');
    await stubDialogs(app, { showOpenDialog: { canceled: false, filePaths: [bad] } });
    await clickMenu(app, 'File', 'Import Markdown…');
    await page.locator('.notification__item', { hasText: 'not a UTF-8' }).waitFor();
  });

  test('comments work without an account', async () => {
    await page.locator('.editor__inner').click();
    await page.keyboard.press('ControlOrMeta+A');
    await page.locator('.editor .new-discussion-button').click();
    await page.keyboard.insertText('Check dosage');
    await page.locator('.comment--new .button', { hasText: 'Ok' }).last().click();
    await page.locator('.comment', { hasText: 'Check dosage' }).first().waitFor();
    assert.ok((await page.locator('.comment', { hasText: 'Check dosage' }).first().innerText()).includes('Me'));
  });

  test('menu undo reverts typing', async () => {
    await clickMenu(app, 'File', 'New File');
    await page.waitForTimeout(500);
    await setText(page, 'first');
    await page.waitForTimeout(1100);
    await page.keyboard.insertText(' second');
    await page.waitForTimeout(300);
    await clickMenu(app, 'Edit', 'Undo');
    await page.waitForTimeout(300);
    assert.equal((await page.locator('.editor__inner').textContent()).trim(), 'first');
  });

  test('raised no error', () => assert.deepEqual(errors, []));
});
