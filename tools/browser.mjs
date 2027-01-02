// A real Chrome or Edge on a throwaway server, for screenshots and the browser test.
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { serve } from '../server/index.mjs';

const BROWSERS = [
  process.env.CHROME,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium',
];

/** Let the game's pending frame finish before a test or capture takes over the scene. */
export function stopFrames(page) {
  return page.evaluate(() => new Promise((done) => {
    requestAnimationFrame(done);
    window.requestAnimationFrame = () => 0;
  }));
}

/**
 * Starting a match locks the mouse, and even a hidden browser may take hold of the real one. Test
 * pages get a pretend lock, so that whoever is using the computer keeps their mouse.
 */
function pretendPointerLock() {
  let held = null;
  const set = (element) => { held = element; queueMicrotask(() => document.dispatchEvent(new Event('pointerlockchange'))); };
  Object.defineProperty(Document.prototype, 'pointerLockElement', { configurable: true, get: () => held });
  Element.prototype.requestPointerLock = function () { set(this); return Promise.resolve(); };
  Document.prototype.exitPointerLock = () => set(null);
}

/** Scripts go straight into the mine unless they ask for the `ride` down, in seconds. */
export async function launch({ width = 1600, height = 900, ride = 0 } = {}) {
  const executablePath = BROWSERS.find((p) => p && existsSync(p));
  if (!executablePath) {
    const error = new Error('No Chrome or Edge found. Set CHROME to one.');
    error.code = 'BROWSER_NOT_FOUND';
    throw error;
  }
  const server = await serve({ port: 0, log: () => {}, ride });
  let browser;
  try {
    browser = await chromium.launch({ executablePath, headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : []), '--mute-audio', '--autoplay-policy=no-user-gesture-required'] });
  } catch (error) {
    await server.close();
    throw error;
  }
  const problems = [];
  const open = async (search = '', file = '') => {
    const page = await browser.newPage({ viewport: { width, height } });
    try {
      await page.addInitScript(pretendPointerLock);
      await page.addInitScript((on) => localStorage.setItem('mimic-hunt', JSON.stringify({ ...JSON.parse(localStorage.getItem('mimic-hunt') ?? '{}'), ride: on })), ride > 0);
      page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(`${m.type()}: ${m.text()}`); });
      page.on('pageerror', (e) => problems.push(`uncaught: ${e.stack ?? e}`));
      await page.goto(`http://localhost:${server.port}/${file}?debug${search}`);
      return page;
    } catch (error) {
      await page.close();
      throw error;
    }
  };
  const close = async () => {
    try { await browser.close(); } finally { await server.close(); }
  };
  return { open, problems, server, close };
}
