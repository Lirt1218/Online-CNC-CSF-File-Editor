// Optional visual smoke test; uses local production preview and Chrome, no external assets.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
const out = process.env.CSF_SCREENSHOT_DIR || '/tmp/csf-editor-layout-20261231';
await fs.mkdir(out,{recursive:true});
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless:true
});
try {
  for (const [name, viewport] of [['desktop',{width:1440,height:900}],['mobile',{width:390,height:844}]]) {
    const page=await browser.newPage({viewport,deviceScaleFactor:1});
    page.setDefaultTimeout(12000);
    const errors=[], remoteRequests=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('request',req=>{if (new URL(req.url()).hostname!=='127.0.0.1') remoteRequests.push(req.url());});
    await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
    await page.goto('http://127.0.0.1:18796/');
    assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).backgroundColor),'rgb(26, 30, 32)');
    await page.screenshot({path:path.join(out,`${name}-welcome.png`),fullPage:true});
    await page.getByRole('button',{name:'加载示例',exact:true}).click();
    await page.locator('textarea').waitFor();
    await page.getByRole('button',{name:'全展开',exact:true}).click();
    if (await page.locator('.notice button').isVisible()) await page.locator('.notice button').click({timeout:1000}).catch(()=>{});
    await page.locator('.string-select').filter({hasText:'GUI:Loading'}).click();
    assert.equal(await page.locator('#label-key').inputValue(),'GUI:Loading');
    const layout=await page.evaluate(()=>{
      const nav=document.querySelector('.navigator').getBoundingClientRect();
      const inspector=document.querySelector('.inspector').getBoundingClientRect();
      return {width:document.documentElement.scrollWidth, inner:innerWidth, nav:{x:nav.x,y:nav.y,w:nav.width},inspector:{x:inspector.x,y:inspector.y,w:inspector.width}, panel:getComputedStyle(document.querySelector('.navigator')).backgroundColor};
    });
    assert.ok(layout.width<=layout.inner,`${name} horizontal overflow: ${JSON.stringify(layout)}`);
    assert.equal(layout.panel,'rgb(36, 42, 44)');
    if (name==='desktop') assert.ok(layout.inspector.x>layout.nav.x);
    else assert.ok(layout.inspector.y>layout.nav.y);
    await page.screenshot({path:path.join(out,`${name}-editor.png`),fullPage:true});
    await page.locator('input[type=search]').fill('Tesla');
    assert.ok(await page.locator('.string-row').count()>0);
    await page.getByRole('button',{name:'列表',exact:true}).click();
    assert.ok(await page.locator('.string-row').count()>0);
    await page.getByRole('button',{name:'清除搜索'}).click();
    await page.getByTitle('切换界面语言 (中文 / 英文)').click();
    await page.getByRole('heading',{name:/String inspector/}).waitFor();
    assert.equal(errors.length,0,errors.join('; '));
    assert.equal(remoteRequests.length,0,remoteRequests.join('; '));
    console.log(name,JSON.stringify(layout),'PASS (search, categories, flat layout, bilingual UI, no external resources)');
    await page.close();
  }
} finally { await browser.close(); }
console.log('Screenshots:',out);
