// node shoot.mjs <page.html> <outdir> <spec> [spec …]
//   spec = <hash>[@action;action…]   e.g.  v1/1/40/color/dark   or   v1/1/40@find=rad;wait=200   or  v1/1@click=[data-room=kundenportal];wait=300
//   actions: click=<css>  key=<Key>  find=<text>  hover=<css>  wait=<ms>  scroll=<css>,<px>
//   Screenshots go to <outdir>/<spec with other characters replaced by _>.png, 1320 px wide. All specs run in parallel.
import { createRequire } from 'node:module'; import fs from 'node:fs'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
const { chromium } = createRequire(import.meta.url)('playwright-core');
const [page, out, ...specs] = process.argv.slice(2), url = pathToFileURL(path.resolve(page)).href; fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ executablePath: process.env.HOME + '/Library/Caches/ms-playwright/chromium_headless_shell-1228/chrome-headless-shell-mac-arm64/chrome-headless-shell' });
const one = async (spec) => {
  const [hash, acts = ''] = spec.split('@'), p = await b.newPage({ viewport: { width: 1320, height: 985 } }); p.setDefaultTimeout(4000);
  p.on('pageerror', (e) => console.log('PAGE ERROR', spec, e.message)); p.on('console', (m) => m.type() === 'error' && console.log('CONSOLE', spec, m.text()));
  try {
    await p.goto(url + '#' + hash); await p.waitForTimeout(700);
    for (const a of acts.split(';').filter(Boolean)) { const i = a.indexOf('='), n = a.slice(0, i), v = a.slice(i + 1);
      if (n === 'click') await p.click(v); else if (n === 'key') await p.keyboard.press(v); else if (n === 'find') await p.fill('#find', v); else if (n === 'hover') await p.hover(v); else if (n === 'wait') await p.waitForTimeout(+v); else if (n === 'scroll') { const [s, y] = v.split(','); await p.evaluate(([s, y]) => { document.querySelector(s).scrollTop = +y; }, [s, y]); } }
    const f = path.join(out, spec.replace(/[^\w-]+/g, '_').slice(0, 90) + '.png'); await p.screenshot({ path: f }); console.log(f);
  } catch (e) { console.log('FAILED', spec, e.message.split('\n')[0]); }
  await p.close();
};
for (let i = 0; i < specs.length; i += 6) await Promise.all(specs.slice(i, i + 6).map(one));
await b.close();
