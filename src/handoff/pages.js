import {displayStatus} from '../model/schema.js';
import {element, empty, table} from '../ui/dom.js';

// 交接页次按版式容高排布。量高为逻辑单位（约等于屏幕 px）：base 覆盖条目骨架
// （标题、源稿行、计量字段、状态行、疑点行），可变文本（标题、引用、校注）按
// 行折算；行高与每行字数随版式变化。装页时整条放入，条目不拆分；单条超容则
// 独占一页并标记 overflow，页面对象带 used/capacity 供复核。
const PAGE_CAPACITY = 960;

const LAYOUT_METRICS = {
  airy: {base: 236, line: 21, charsPerLine: 34, gap: 11},
  compact: {base: 172, line: 18, charsPerLine: 46, gap: 6}
};

function metricsFor(layout) {
  return LAYOUT_METRICS[layout] ?? LAYOUT_METRICS.airy;
}

function textLines(text, charsPerLine) {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / charsPerLine));
}

function measureRow(row, metrics) {
  let height = metrics.base;
  height += Math.max(0, textLines(row.label, metrics.charsPerLine) - 1) * metrics.line;
  height += Math.max(0, textLines(row.citation, metrics.charsPerLine) - 1) * metrics.line;
  const note = row.fields?.find(field => field.name === 'note')?.proposed ?? '';
  height += textLines(note, metrics.charsPerLine) * metrics.line;
  return height;
}

export function dividePages(rows, layout) {
  const metrics = metricsFor(layout);
  const packed = [];
  let current = null;
  for (const row of rows) {
    const height = measureRow(row, metrics);
    if (current && current.used + metrics.gap + height > PAGE_CAPACITY) {
      packed.push(current);
      current = null;
    }
    if (!current) current = {ids: [], used: 0};
    if (current.ids.length) current.used += metrics.gap;
    current.ids.push(row.id);
    current.used += height;
  }
  if (current) packed.push(current);
  return packed.map((page, index) => ({
    page: index + 1,
    start: page.ids[0],
    end: page.ids.at(-1),
    ids: page.ids,
    layout,
    used: page.used,
    capacity: PAGE_CAPACITY,
    overflow: page.used > PAGE_CAPACITY
  }));
}

export function pagesView(pages) {
  if (!pages.length) return empty('交接范围内无条目。');
  const list = element('ol', {class: 'page-index'});
  for (const page of pages) {
    const load = '（' + page.ids.length + ' 条 · 占高 ' + page.used + '/' + page.capacity +
      (page.overflow ? ' · 超容未拆' : '') + '）';
    list.append(element('li', {},
      element('strong', {}, '第 ' + page.page + ' 页'),
      element('span', {}, page.start + ' — ' + page.end),
      element('small', {class: 'muted'}, load)
    ));
  }
  return list;
}

export function previewTable(records) {
  if (!records.length) return empty('交接范围内无条目。');
  const rows = records.slice(0, 12).map(record => {
    const value = record.fields.find(field => field.name === 'value');
    const unit = record.fields.find(field => field.name === 'unit');
    const note = record.fields.find(field => field.name === 'note');
    const reading = [value?.proposed, unit?.proposed].filter(Boolean).join(' ');
    return [
      record.id,
      record.label,
      displayStatus(record.disposition),
      reading || '—',
      note?.proposed || '—'
    ];
  });
  const caption = records.length > rows.length ? '预览前 ' + rows.length + ' 条' : '交接条目';
  return table(['编号', '采样位置', '状态', '工作值', '校注摘要'], rows, caption);
}

export function formatPlacement(placement) {
  if (!placement) return '尚未签注定位';
  return placement.entryId + ' · ' + (placement.visible ? '可见' : '视口外') +
    ' · 滚动 ' + placement.scrollTop + ' px';
}
