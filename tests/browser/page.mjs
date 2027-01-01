// The game as a player gets it, in a real browser. Each file here gets its own browser and server,
// so that `node --test` can run them side by side.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { launch } from '../../tools/browser.mjs';

/** A page on a throwaway server, once it has drawn something. Every test also fails on a warning. */
export async function browser(options) {
  let chrome;
  try { chrome = await launch({ width: 960, height: 540, ...options }); } catch (error) {
    if (error.code !== 'BROWSER_NOT_FOUND') throw error;
    return { test: (name) => test(name, { skip: error.message }) };
  }
  after(() => chrome.close());
  return {
    room: code => chrome.server.rooms.rooms.get(code),
    async ready(search) {
      const page = await chrome.open(search);
      await page.waitForFunction(() => globalThis.mh?.game.view, null, { timeout: 20000 });
      return page;
    },
    /** The test bed instead, once its first scene is up. */
    async bed() {
      const page = await chrome.open('', 'testbed.html');
      await page.waitForFunction(() => globalThis.tb?.bench.view, null, { timeout: 20000 });
      return page;
    },
    test: (name, body) => test(name, async () => {
      await body();
      assert.deepEqual([...new Set(chrome.problems)], [], 'nothing is logged as an error or a warning');
    }),
  };
}

/** The player's own actor, with the private half of the snapshot under `me`. */
export const me = (page) => page.evaluate(() => { const v = mh.game.view, a = v.actors.get(v.snap.slot); return { ...a, me: v.snap.me, time: v.snap.time }; });
