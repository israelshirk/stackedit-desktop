const assert = require('node:assert/strict');
const { readFileSync, readdirSync, existsSync, mkdirSync, statSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const { afterEach, beforeEach, describe, test } = require('node:test');
const { launch, quit, createProfile, removeProfile, clickMenu, stubDialogs, setText } = require('./helpers');

// Every test here is about a way to lose edits
describe('data safety', () => {
  let profile; let app; let page;
  beforeEach(async () => {
    profile = createProfile();
    ({ app, page } = await launch(profile));
  });
  afterEach(async () => {
    await stubDialogs(app, { showMessageBox: { response: 1 } }).catch(() => {}); // Close Anyway
    await quit(app);
    removeProfile(profile);
  });

  const editorText = async () => (await page.locator('.editor__inner').textContent()).trim();
  const requestQuit = () => app.evaluate(({ app: electronApp }) => { setTimeout(() => electronApp.quit(), 0); });
  const quitAndReopen = async () => {
    const closed = app.waitForEvent('close');
    await requestQuit();
    await closed;
    ({ app, page } = await launch(profile));
  };
  const typeAtEnd = async (text) => {
    // Not a click, Playwright holds them after a cancelled navigation
    await page.evaluate(() => document.querySelector('.editor__inner').focus());
    await page.keyboard.press('ControlOrMeta+End');
    await page.waitForTimeout(150);
    await page.keyboard.insertText(text);
  };
  const dialogs = () => app.evaluate(() => global.shownDialogs.map(({ options }) => options.detail));
  const importText = (name, text) => app.evaluate(({ BrowserWindow }, payload) => {
    BrowserWindow.getAllWindows()[0].webContents.send('app:command', 'importMarkdown', payload);
  }, { name, text });

  test('links to a heading or to the app do not disable saving', async () => {
    await setText(page, '# Title\n\n[anchor](#title) [home](/) [other](notes.md) [empty]()\n');
    for (const name of ['home', 'other', 'empty', 'anchor']) {
      await page.locator('.preview__inner-2 a', { hasText: name }).click();
      await page.waitForTimeout(200);
    }
    assert.equal(await page.evaluate(() => window.location.hash), '#title');
    // Same with a navigation that is cancelled by the main process
    await stubDialogs(app, { showMessageBox: { response: 1 } });
    await page.evaluate(() => { window.location.href = 'https://a.example/'; });
    await page.waitForTimeout(300);
    assert.equal((await dialogs()).length, 1);
    await typeAtEnd('after the click');
    await quitAndReopen();
    assert.ok((await editorText()).endsWith('after the click'));
  });

  test('large documents are complete after quitting immediately', async () => {
    // Slightly below the import limit, then above it
    await importText('Large', `![x](data:image/png;base64,${'A'.repeat(4990000)})\n\nlast line `);
    await page.waitForFunction(() => document.querySelector('.editor__inner').textContent.includes('last line'), null, { timeout: 15000 });
    await typeAtEnd(`${'B'.repeat(20000)} typed at the end`);
    await quitAndReopen();
    const text = await editorText();
    assert.ok(text.length > 5010000, `only ${text.length} characters left`);
    assert.ok(text.endsWith('typed at the end'), text.slice(-60));
  });

  test('a failing disk is reported, and saving is retried', async () => {
    await setText(page, 'before');
    await page.waitForTimeout(1300);
    await page.evaluate(() => {
      const { put } = IDBObjectStore.prototype;
      window.repairDisk = () => { IDBObjectStore.prototype.put = put; };
      IDBObjectStore.prototype.put = function failingPut(...args) {
        const request = put.apply(this, args);
        setTimeout(() => { try { this.transaction.abort(); } catch { /* Done */ } }, 0);
        request.onsuccess = () => { try { this.transaction.abort(); } catch { /* Done */ } };
        return request;
      };
    });
    await setText(page, 'edited while the disk is full');
    await page.locator('.notification__item', { hasText: 'could not be saved' }).waitFor();
    await stubDialogs(app, { showMessageBox: { response: 0 } }); // Keep Open
    await requestQuit();
    await page.waitForTimeout(800);
    assert.equal((await dialogs()).length, 1);
    await page.evaluate(() => window.repairDisk());
    await quitAndReopen();
    assert.equal(await editorText(), 'edited while the disk is full');
  });

  test('a title refused by a dialog holds the window', async () => {
    await page.locator('.navigation-bar__title--input').fill('Visit 12/05');
    await stubDialogs(app, { showMessageBox: { response: 0 } });
    await requestQuit();
    await page.waitForTimeout(800);
    assert.deepEqual(await dialogs(), ['A dialog is still open.']);
  });

  test('links of comments do not replace the editor', async () => {
    await setText(page, 'Some text');
    await page.keyboard.press('ControlOrMeta+A');
    await page.locator('.editor .new-discussion-button').click();
    await page.keyboard.insertText('[home](/) and [site](https://a.example/)');
    await page.locator('.comment--new .button', { hasText: 'Ok' }).last().click();
    await stubDialogs(app, { showMessageBox: { response: 1 } });
    await page.evaluate(() => { window.isSamePage = true; });
    for (const name of ['home', 'site']) await page.locator('.editor .comment a', { hasText: name }).first().evaluate(elt => elt.click());
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => window.isSamePage), true);
    assert.deepEqual(await dialogs(), ['https://a.example/']);
  });

  test('a comment being written holds the window', async () => {
    await setText(page, 'Some text');
    await page.keyboard.press('ControlOrMeta+A');
    await page.locator('.editor .new-discussion-button').click();
    await page.keyboard.insertText('Draft');
    await stubDialogs(app, { showMessageBox: { response: 0 } });
    await requestQuit();
    await page.waitForTimeout(800);
    assert.deepEqual(await dialogs(), ['You are still writing a comment.']);
  });

  test('new files are never created in the trash', async () => {
    await clickMenu(app, 'View', 'Toggle File Explorer');
    await page.locator('.explorer .side-title__button--delete').click();
    await page.waitForTimeout(500);
    const states = () => page.evaluate(() => document.querySelector('.app').__vue__.$store.state.file);
    const { itemsById, currentId } = await states();
    assert.equal(Object.values(itemsById).filter(({ parentId }) => parentId === 'trash').length, 1);
    assert.notEqual(itemsById[currentId].parentId, 'trash');
    // Open the trashed file on purpose, then ask for a new one
    await page.evaluate(() => {
      const { $store } = document.querySelector('.app').__vue__;
      $store.commit('file/setCurrentId', $store.getters['file/items'].find(({ parentId }) => parentId === 'trash').id);
    });
    await page.waitForTimeout(300);
    await clickMenu(app, 'File', 'New File');
    await page.waitForTimeout(500);
    const after = await states();
    assert.equal(after.itemsById[after.currentId].parentId, null);
  });

  test('exports write nothing before a location is chosen', async () => {
    const downloads = path.join(profile, 'Downloads');
    mkdirSync(downloads);
    await app.evaluate(({ app: electronApp, dialog, session }, dir) => {
      electronApp.setPath('downloads', dir);
      session.defaultSession.setDownloadPath(dir);
      global.written = [];
      dialog.showSaveDialog = async () => {
        await new Promise((resolve) => { setTimeout(resolve, 500); });
        global.written.push(process.getBuiltinModule('node:fs').readdirSync(dir));
        return { canceled: true, filePath: '' };
      };
    }, downloads);
    await clickMenu(app, 'File', 'Export as Markdown…');
    await clickMenu(app, 'File', 'Workspace Backup…');
    await page.locator('.menu-entry', { hasText: 'Export workspace backup' }).click();
    for (let i = 0; i < 50 && (await app.evaluate(() => global.written.length)) < 2; i += 1) await page.waitForTimeout(100);
    assert.deepEqual(await app.evaluate(() => global.written), [[], []]);
    // Downloads started by the page itself are refused
    await page.evaluate(() => {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob(['private']));
      link.download = 'x.txt';
      link.click();
    });
    await page.waitForTimeout(1000);
    assert.deepEqual(readdirSync(downloads), []);
  });

  test('backups can be restored, without deleted items', async () => {
    const file = path.join(profile, 'backup.json');
    await setText(page, 'Contains \uFFFD on purpose');
    await page.evaluate(() => {
      const { $store } = document.querySelector('.app').__vue__;
      $store.commit('folder/setItem', { id: 'deletedfolder', name: 'Deleted' });
    });
    await page.waitForTimeout(1300);
    await page.evaluate(() => document.querySelector('.app').__vue__.$store.commit('folder/deleteItem', 'deletedfolder'));
    await typeAtEnd(' and a last word');
    await stubDialogs(app, { showSaveDialog: { canceled: false, filePath: file } });
    await clickMenu(app, 'File', 'Workspace Backup…');
    await page.locator('.menu-entry', { hasText: 'Export workspace backup' }).click();
    for (let i = 0; i < 50 && !(existsSync(file) && statSync(file).size); i += 1) await page.waitForTimeout(100);
    await page.waitForTimeout(300);
    const backup = JSON.parse(readFileSync(file, 'utf8'));
    assert.ok(!backup.deletedfolder, 'the marker of a deleted folder is exported');
    // Backups made by StackEdit do contain markers
    backup.deletedfolder = { id: 'deletedfolder', type: 'folder', tx: 3 };
    writeFileSync(file, JSON.stringify(backup));

    await quit(app);
    removeProfile(`${profile}/IndexedDB`);
    ({ app, page } = await launch(profile));
    assert.ok(!(await editorText()).includes('on purpose'));
    await clickMenu(app, 'File', 'Workspace Backup…');
    await page.locator('#import-backup-file-input').setInputFiles(file);
    await page.locator('.notification__item', { hasText: 'was imported' }).waitFor();
    const { files, folders, texts } = await page.evaluate(() => {
      const { getters } = document.querySelector('.app').__vue__.$store;
      return { files: getters['file/items'], folders: getters['folder/items'], texts: getters['content/items'].map(({ text }) => text) };
    });
    assert.ok(texts.some(text => text.includes('Contains \uFFFD on purpose and a last word')), JSON.stringify(texts).slice(0, 300));
    assert.equal(folders.length, 0);
    assert.ok(files.every(({ name }) => name !== 'Untitled'));
  });
});
