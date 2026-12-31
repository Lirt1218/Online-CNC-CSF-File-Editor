// Optional browser smoke test: install playwright-core without saving it,
// start the production preview at 127.0.0.1:18796, then run this file with Node 22.18+.
// Requires a locally installed Chrome, or set CHROME_BIN to another executable.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { parseCsf } from '../src/utils/csf.ts';
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true
});
const errors = [];
try {
  const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 1320, height: 900 } });
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  console.log("Chrome ready");
  await page.goto('http://127.0.0.1:18796/');
  await page.getByTitle('切换界面语言 (中文 / 英文)').click();
  const fixture = { version: 3, language: 9, reserved: 123, labels: [
    { id: 'dup', name:'TXT:ORIGINAL', value:'原文', extraValue:'' },
    { id:'dup', name:'TXT:SECOND', value:'第二条', extraValue:' ', hasExtraValue:true }
  ] };
  const upload = page.locator('input[type=file]');
  await upload.setInputFiles({ name:'fixture.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(fixture)) });
  console.log("Imported fixture");
  const area = page.locator('textarea');
  await area.waitFor();
  assert.equal(await area.inputValue(), '原文');
  await area.fill('新文本 😀');
  const version = page.locator('input[type=number]');
  await version.fill('0');
  assert.equal(await version.inputValue(), '0');
  await page.getByTitle('Undo (Ctrl+Z)', { exact:true }).click();
  assert.equal(await version.inputValue(), '3');
  assert.equal(await area.inputValue(), '新文本 😀');
  await page.keyboard.press('Control+z');
  assert.equal(await area.inputValue(), '原文');
  assert.equal(await page.getByTitle('Unsaved edit').count(), 0);
  await page.keyboard.press('Control+Shift+z');
  assert.equal(await area.inputValue(), '新文本 😀');
  await page.getByTitle('Redo (Ctrl+Y)', { exact:true }).click();
  assert.equal(await version.inputValue(), '0');
  console.log("Metadata, edits, history and shortcuts passed");
  const waitName = async name => {
    try {
      await page.waitForFunction(expected => document.querySelector('input[placeholder="e.g. Name:E1"]')?.value === expected, name, {timeout: 10000});
    } catch (e) {
      console.log("Expected", name, "actual", await page.locator('input[placeholder="e.g. Name:E1"]').inputValue(), "errors", errors);
      throw e;
    }
  };
  await page.getByTitle('Clone this entry').click();
  await waitName('TXT:ORIGINAL_COPY');
  await page.getByTitle('Clone this entry').click();
  await waitName('TXT:ORIGINAL_COPY_COPY');
  await page.getByTitle('Undo (Ctrl+Z)', { exact:true }).click();
  await waitName('TXT:ORIGINAL');
  console.log("Duplicate and undo passed");
  const downloadPromise = page.waitForEvent('download');
  await page.getByTitle('Compile & Download RA2 string binary').click();
  const download = await downloadPromise;
  const bytes = await fs.readFile(await download.path());
  const parsed = parseCsf(Uint8Array.from(bytes).buffer);
  assert.equal(parsed.reserved, 123);
  assert.equal(parsed.version, 0);
  assert.equal(parsed.language, 9);
  assert.equal(parsed.labels[0].value, '新文本 😀');
  assert.equal(parsed.labels.length, 3);
  assert.equal(parsed.labels.find(l => l.name === 'TXT:SECOND').extraValue, ' ');
  await upload.setInputFiles({
    name:'bad.json', mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({ labels:[{name:'TXT:A', value:{oops:123}}] }))
  });
  await page.getByText(/Parse failed: Invalid JSON fields/).waitFor();
  assert.equal(await version.inputValue(), '0');
  assert.equal(errors.length, 0, errors.join('; '));
  console.log('PASS headless Chrome: import/edit/version 0/undo-redo/markers/shortcuts/duplicate/CSF download and readback/reject malformed JSON; no page errors');
} finally {
  await browser.close();
}
