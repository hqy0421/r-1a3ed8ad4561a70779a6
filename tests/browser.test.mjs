import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {openProof, startChromium} from './chromium.mjs';

test('Chromium 审改、键盘切组、实测、下载与复开', async () => {
  const runtime = await startChromium();
  try {
    const {page} = await openProof(runtime.browser, runtime.url, {acceptDownloads: true});
    const pageErrors = [];
    page.on('pageerror', err => pageErrors.push(err.message));
    await page.getByRole('textbox', {name: 'S01 拟改值'}).fill('32.18');
    await page.getByRole('textbox', {name: 'S01 拟改值'}).press('Tab');
    await page.getByLabel('S01 拟改单元', {exact: true}).press('Alt+ArrowDown');
    await page.getByRole('heading', {name: '流速校样'}).waitFor();
    const browser = await page.context().newCDPSession(page);
    const nodes = (await browser.send('Accessibility.getFullAXTree')).nodes;
    assert.ok(nodes.some(node => node.name?.value === 'T01 拟改值' && !node.ignored));
    await page.getByRole('button', {name: '打开浏览器实验台'}).click();
    await page.getByRole('button', {name: '录下一组'}).click();
    const samples = page.locator('[data-lab-report="runs"] tbody tr');
    await samples.first().waitFor();
    assert.match(await samples.first().innerText(), /沉积/);
    assert.match(await samples.first().innerText(), /\d\.\d ms/);
    assert.match(await page.locator('[data-lab-report="layout"]').innerText(), /DOM 控件/);
    await page.getByRole('button', {name: '核定切组预算'}).click();
    await page.getByRole('button', {name: '盐度', exact: true}).click();
    const anchorBefore = await page.evaluate(() => {
      const scroller = document.querySelector('[data-proof-scroll]');
      scroller.scrollTop = 1400;
      const top = scroller.querySelector('[data-sticky]').getBoundingClientRect().bottom;
      const card = [...document.querySelectorAll('[data-proof-card]')].find(node =>
        node.getBoundingClientRect().bottom > top
      );
      return {id: card.dataset.proofCard, offset: card.getBoundingClientRect().top - top};
    });
    await page.getByLabel('校样版式').selectOption('compact');
    const anchorAfter = await page.evaluate(id => {
      const scroller = document.querySelector('[data-proof-scroll]');
      const card = document.querySelector('[data-proof-card="' + id + '"]');
      const top = scroller.querySelector('[data-sticky]').getBoundingClientRect().bottom;
      const rect = card.getBoundingClientRect();
      return {
        offset: rect.top - top,
        visible: rect.bottom > top && rect.top < scroller.getBoundingClientRect().bottom
      };
    }, anchorBefore.id);
    assert.ok(anchorAfter.visible, '切版式后锚定条目应在视口内');
    assert.ok(Math.abs(anchorAfter.offset - anchorBefore.offset) < 24,
      '切版式后锚定条目相对视口位置应保持：' + anchorBefore.offset + ' → ' + anchorAfter.offset);
    await page.getByRole('button', {name: '交接预览'}).click();
    const downloading = page.waitForEvent('download');
    await page.getByRole('button', {name: '下载交接'}).click();
    const downloaded = await downloading;
    const bytes = await readFile(await downloaded.path());
    const pack = JSON.parse(bytes.toString('utf8'));
    assert.equal(pack.records.length, 36);
    assert.equal(pack.records[0].fields.find(field => field.name === 'value').proposed, '32.18');
    assert.equal(pack.settings.layout, 'compact');
    assert.deepEqual(pack.pages.flatMap(page => page.ids), pack.records.map(record => record.id));
    assert.ok(pack.pages.some(page => page.ids.length !== 6), '页次不应固定每页六条');
    assert.ok(pack.pages.every(page => page.used <= page.capacity || page.ids.length === 1),
      '多条页不应超出版式容高');
    const receiver = await openProof(runtime.browser, runtime.url);
    await receiver.page.getByLabel('交接文件').setInputFiles({
      name: downloaded.suggestedFilename(), mimeType: 'application/json', buffer: bytes
    });
    await receiver.page.getByText('已打开 盐度 交接校样', {exact: true}).waitFor();
    assert.equal(await receiver.page.getByRole('textbox', {name: 'S01 拟改值'}).inputValue(), '32.18');
    assert.deepEqual(pageErrors, []);
    console.log('Chromium', runtime.browser.version(), 'AX 节点', nodes.length,
      '切组', (await samples.first().innerText()).replace(/\s+/g, ' '));
  } finally {
    await runtime.close();
  }
});
