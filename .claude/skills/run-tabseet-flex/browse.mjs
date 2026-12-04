#!/usr/bin/env node
// Headless Chrome driver (puppeteer-core + system Google Chrome). One-shot: runs the
// steps given as args in order, prints console errors + failed requests, exits.
//
//   node browse.mjs <step> [<step> ...]
// steps:
//   goto:<url>            navigate, wait for network idle
//   viewport:<w>x<h>      e.g. viewport:390x844 (mobile). Default 1440x900
//   wait:<ms|css>         sleep ms, or wait for selector
//   waittext:<text>       wait until body text contains <text>
//   click:<css>           click first match
//   clicktext:<text>      click the innermost visible element whose text includes <text>
//   type:<css>::<value>   focus + type (separator is '::' because selectors contain '=')
//   ss:<name>             screenshot -> shots/<name>.png (full page with ss:<name>:full)
//   text                  print document.body.innerText (first 3000 chars)
//   eval:<js>             print result of JS expression in page
//   localStorage:<k>=<v>  set localStorage key then reload
//   key:<Key>             keyboard press, puppeteer key names (Space, ArrowRight, k, Escape)
//   clickxy:<x>,<y>       mouse click at viewport coords (Flutter canvas apps)
//   semantics             Flutter web: turn on the accessibility tree (flt-semantics) so
//                         clicktext/text/eval can see widgets; run once after the app loads
//   labels                Flutter web: list semantics nodes (role + label); use with clicktext
// env: CHROME=/path/to/chrome  HEADFUL=1  SHOTS=<dir>
import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const shots = process.env.SHOTS || join(here, 'shots');
mkdirSync(shots, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: !process.env.HEADFUL,
  args: ['--no-first-run', '--no-default-browser-check'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
page.on('console', (m) => m.type() === 'error' && console.log(`[console.error] ${m.text()}`));
page.on('pageerror', (e) => console.log(`[pageerror] ${e.message}`));
page.on('requestfailed', (r) => console.log(`[requestfailed] ${r.url()} ${r.failure()?.errorText}`));
page.on('response', (r) => r.status() >= 400 && console.log(`[http ${r.status()}] ${r.url()}`));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let code = 0;
try {
  for (const step of process.argv.slice(2)) {
    const i = step.indexOf(':');
    const [cmd, arg] = i < 0 ? [step, ''] : [step.slice(0, i), step.slice(i + 1)];
    console.log(`> ${cmd}${arg ? ' ' + arg : ''}`);
    switch (cmd) {
      case 'goto': await page.goto(arg, { waitUntil: 'networkidle2', timeout: 60000 }); break;
      case 'viewport': { const [w, h] = arg.split('x').map(Number); await page.setViewport({ width: w, height: h, isMobile: w < 600, hasTouch: w < 600 }); break; }
      case 'wait': /^\d+$/.test(arg) ? await sleep(+arg) : await page.waitForSelector(arg, { timeout: 30000 }); break;
      case 'waittext': await page.waitForFunction((t) => document.body?.innerText.includes(t), { timeout: 30000 }, arg); break;
      case 'click': await page.click(arg); await sleep(500); break;
      case 'clicktext': {
        const ok = await page.evaluate((t) => {
          const els = [...document.querySelectorAll('body *')].filter((e) => {
            const r = e.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && e.innerText?.includes(t);
          });
          const leaf = els.filter((e) => !els.some((o) => o !== e && e.contains(o))).at(0);
          (leaf?.closest('button,a,[role=button],[role=tab],label') || leaf)?.click();
          return !!leaf;
        }, arg);
        if (!ok) throw new Error(`no element with text: ${arg}`);
        await sleep(700); break;
      }
      case 'type': {
        // focus() not click(): clicking can land on overlaid icons; delay lets React re-render between keys
        const j = arg.indexOf('::'); const sel = arg.slice(0, j);
        await page.waitForSelector(sel, { timeout: 30000 });
        await page.$eval(sel, (e) => e.focus());
        await page.keyboard.type(arg.slice(j + 2), { delay: 30 });
        await sleep(200); break;
      }
      case 'ss': { const [name, full] = arg.split(':'); const p = join(shots, `${name}.png`); await page.screenshot({ path: p, fullPage: full === 'full' }); console.log(`  saved ${p}`); break; }
      case 'text': console.log((await page.evaluate(() => document.body.innerText)).slice(0, 3000)); break;
      case 'eval': console.log(JSON.stringify(await page.evaluate(arg))); break;
      case 'localStorage': { const j = arg.indexOf('='); await page.evaluate((k, v) => localStorage.setItem(k, v), arg.slice(0, j), arg.slice(j + 1)); await page.reload({ waitUntil: 'networkidle2' }); break; }
      case 'key': await page.keyboard.press(arg); await sleep(400); break;
      case 'clickxy': { const [x, y] = arg.split(',').map(Number); await page.mouse.click(x, y); await sleep(800); break; }
      case 'semantics':
        await page.evaluate(() => document.querySelector('flt-semantics-placeholder')?.click());
        await sleep(1000); break;
      case 'labels': console.log(await page.evaluate(() => [...document.querySelectorAll('flt-semantics')]
        .map((e) => { const r = e.getBoundingClientRect(); const t = (e.getAttribute('aria-label') || e.innerText || '').trim().replace(/\s+/g, ' ');
          return t && r.width && r.height ? `${(e.getAttribute('role') || '-').padEnd(9)} ${t.slice(0, 70)}` : null; })
        .filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join('\n'))); break;
      default: throw new Error(`unknown step ${cmd}`);
    }
  }
} catch (e) {
  console.log(`[driver error] ${e.message}`);
  code = 1;
} finally {
  await browser.close();
}
process.exit(code);
