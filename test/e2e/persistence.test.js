const assert = require('node:assert/strict');
const { statSync } = require('node:fs');
const { describe, test } = require('node:test');
const { launch, quit, createProfile, removeProfile } = require('./helpers');

describe('persistence', () => {
  test('keeps the last keystrokes when quitting immediately, and protects the profile', async () => {
    const profile = createProfile();
    try {
      let { app, page } = await launch(profile);
      await page.locator('.editor__inner').click();
      await page.keyboard.press('ControlOrMeta+A');
      await page.keyboard.insertText('typed right before quitting');
      const closed = app.waitForEvent('close');
      await app.evaluate(({ app: electronApp }) => { setTimeout(() => electronApp.quit(), 0); });
      await closed;
      assert.equal(statSync(profile).mode & 0o777, 0o700);
      ({ app, page } = await launch(profile));
      assert.equal((await page.locator('.editor__inner').textContent()).trim(), 'typed right before quitting');
      await quit(app);
    } finally {
      removeProfile(profile);
    }
  });
});
