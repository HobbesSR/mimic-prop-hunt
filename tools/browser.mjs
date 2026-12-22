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

export async function launch({ width = 1600, height = 900 } = {}) {
  const executablePath = BROWSERS.find((p) => p && existsSync(p));
  if (!executablePath) throw new Error('No Chrome or Edge found. Set CHROME to one.');
  const server = await serve({ port: 0, log: () => {} });
  const browser = await chromium.launch({ executablePath, headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : []), '--mute-audio', '--autoplay-policy=no-user-gesture-required'] });
  const problems = [];
  const open = async (search = '') => {
    const page = await browser.newPage({ viewport: { width, height } });
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(`${m.type()}: ${m.text()}`); });
    page.on('pageerror', (e) => problems.push(`uncaught: ${e.stack ?? e}`));
    await page.goto(`http://localhost:${server.port}/?debug${search}`);
    return page;
  };
  return { open, problems, server, close: async () => { await browser.close(); await server.close(); } };
}
