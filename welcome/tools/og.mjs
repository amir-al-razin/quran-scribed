/** Make the 1200x630 share image from the page's own opening.  node welcome/tools/og.mjs [site url] */
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
const cache = join(homedir(), '.cache/ms-playwright');
const chrome = readdirSync(cache).filter((d) => d.startsWith('chromium-')).sort().reverse()
  .map((d) => join(cache, d, 'chrome-linux64/chrome')).find(existsSync);
const b = await chromium.launch(chrome ? { executablePath: chrome } : {});
const p = await b.newPage({ viewport: { width: 1200, height: 630 }, reducedMotion: 'reduce', colorScheme: 'light' });
await p.goto(`${process.argv[2] || 'http://127.0.0.1:4181/'}welcome/`, { waitUntil: 'networkidle' });
await p.addStyleTag({ content: `
  .op-copy { padding: 30px 46px 0 !important } .op-copy h1 { font-size: 88px !important; white-space: nowrap } .op-copy .go, .top span { display: none !important }
  .top { left: auto !important; right: 40px !important; top: 520px !important } .top svg { width: 74px; height: 74px }
  .op-stage { width: 1110px !important; margin-top: 4px !important }
  #op-hand { --s: 800px !important; left: 4% !important; top: 80% !important }` });
await p.evaluate(() => document.fonts.ready);
await p.waitForTimeout(300);
await p.screenshot({ path: 'public/welcome-og.png' });
await b.close();
