const { existsSync, mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { _electron } = require('playwright-core');

const root = path.join(__dirname, '../..');
const createProfile = () => mkdtempSync(path.join(tmpdir(), 'stackedit-e2e-'));
const removeProfile = dir => rmSync(dir, { recursive: true, force: true, maxRetries: 5 });

/** Launch the app on an isolated profile. */
async function launch(profile, args = []) {
  if (process.platform === 'darwin' && !process.env.E2E_ON_THIS_DESKTOP) {
    throw new Error('These tests open windows and take the focus. Use `npm run test:e2e`, which runs them on a virtual display.');
  }
  const isFirstLaunch = !existsSync(path.join(profile, 'Local Storage'));
  // Playwright sometimes misses the start of the app and waits forever, although the page is loaded
  const start = () => _electron.launch({
    executablePath: require('electron'), args: [root, `--user-data-dir=${profile}`, ...args], timeout: 5000,
  });
  const app = await start().catch((err) => {
    console.warn(`Launching again: ${err.message.split('\n')[0]}`);
    return start();
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', err => errors.push(String(err)));
  try {
    await page.waitForSelector('.editor__inner', { timeout: 10000 });
  } catch (err) {
    app.process().kill('SIGKILL');
    throw err;
  }
  // Finish the welcome tour
  if (isFirstLaunch) {
    await page.locator('.tour .button', { hasText: 'Skip' }).first().click();
    await page.locator('.tour').waitFor({ state: 'detached' });
  }
  return { app, page, errors };
}

/** Click a menu item by label. */
const clickMenu = (app, menu, item) => app.evaluate(({ Menu }, [menuLabel, itemLabel]) => {
  const parent = Menu.getApplicationMenu().items.find(({ label }) => label === menuLabel);
  parent.submenu.items.find(({ label }) => label === itemLabel).click();
}, [menu, item]);

/** Answer the next native dialogs without showing them. */
const stubDialogs = (app, answers) => app.evaluate(({ dialog }, values) => {
  global.shownDialogs = [];
  Object.entries(values).forEach(([method, answer]) => {
    dialog[method] = async (...args) => {
      global.shownDialogs.push({ method, options: args[args.length - 1] });
      return answer;
    };
  });
}, answers);

/** Replace the content of the current document, through a paste so that newlines are kept. */
async function setText(page, text) {
  await page.locator('.editor__inner').click();
  await page.waitForFunction(() => document.activeElement.classList.contains('editor__inner'));
  await page.keyboard.press('ControlOrMeta+A');
  await page.waitForTimeout(150); // The editor saves the selection asynchronously
  await page.evaluate((value) => {
    // Synthetic event: the clipboard of the user is left alone
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', value);
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  }, text);
  await page.waitForTimeout(700); // Preview refresh is debounced
  const content = await page.locator('.editor__inner').textContent();
  if (content.trim() !== text.trim()) throw new Error(`Unexpected editor content: ${content.slice(0, 200)}`);
}

/** Quit normally, or force it so that a failing test can not hang the suite. */
async function quit(app) {
  const child = app.process();
  const timeoutId = setTimeout(() => child.kill('SIGKILL'), 8000);
  await app.close().catch(() => {});
  clearTimeout(timeoutId);
}

module.exports = { launch, quit, createProfile, removeProfile, clickMenu, stubDialogs, setText };
