// Run the existing app closure without booting the browser, using a small form fixture.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

const source = readFileSync(join(__dirname, '..', 'app.js'), 'utf8');
const boundary = source.indexOf('  // Catch failed remote cover');
assert.ok(boundary > 0);
const image = '/covers/lib-bandai-240.jpg';
const kit = { name: '风灵高达改修型', grade: 'HG', scale: '1/144', image: '' };

function fixture(request) {
  const ui = runInNewContext(source.slice(0, boundary) +
    'apiRequest = request; showToast = closeDialog = applySharedArchive = () => {};' +
    'return {state, els, matchEditorCover, invalidateEditorMatch, useEditorCover, ' +
    'applyOcrEditValues, appendOcrItems, handleOcrEditClick, importOcrSelection};})();',
    { window: { clearTimeout }, document: {}, URL, request });
  Object.assign(ui.els, {
    editorDialog: { open: true }, nameInput: { value: kit.name }, gradeInput: { value: kit.grade },
    scaleInput: { value: kit.scale }, matchCoverBtn: {}, coverSuggestion: {}, coverPreview: {},
    coverUrl: { value: '', classList: { remove() {} } }, ocrImportBtn: {}, ocrStatus: {},
    ocrResults: { querySelector: () => null, querySelectorAll: () => [] },
  });
  ui.state.ocrItems = [];
  return ui;
}

test('manual matching previews before applying and restores the previous cover on changes', async () => {
  const ui = fixture(async (path, options) => {
    assert.equal(path, '/api/catalog/lookup');
    assert.equal(Object.keys(options.body.items[0]).sort().join(), 'grade,name,scale');
    return { results: [{ ...kit, image }] };
  });
  ui.state.draftImage = '/covers/old.jpg';
  await ui.matchEditorCover();
  assert.match(ui.els.coverSuggestion.innerHTML, /使用这张盒绘/);
  assert.equal(ui.state.draftImage, '/covers/old.jpg');
  ui.useEditorCover();
  assert.equal(ui.state.draftImage, image);
  ui.els.gradeInput.value = 'MG';
  ui.invalidateEditorMatch();
  assert.equal(ui.state.draftImage, '/covers/old.jpg');
});

test('delayed results cannot apply to another kit', async () => {
  let resolve;
  const ui = fixture(() => new Promise(done => { resolve = done; }));
  const pending = ui.matchEditorCover();
  ui.els.nameInput.value = '自由高达';
  ui.invalidateEditorMatch();
  resolve({ results: [{ ...kit, image }] });
  await pending;
  ui.useEditorCover();
  assert.equal(ui.els.coverSuggestion.hidden, true);
  assert.equal(ui.state.draftImage, '');
});

test('review is opt-in, text is escaped and confirmation affects one row', () => {
  const ui = fixture();
  const rows = [false, true].map(duplicate => ({
    duplicate, kit: { ...kit }, suggestedImage: image, needsReview: true, raw: '<img onerror=1>',
  }));
  ui.appendOcrItems(rows);
  assert.equal(rows.some(row => row.selected), false);
  assert.match(ui.els.ocrResults.innerHTML, /&lt;img onerror=1&gt;/);
  const row = { dataset: { ocrIndex: '0' }, classList: { contains: () => false } };
  ui.handleOcrEditClick({ target: { closest: s => s === '.ocr-item' ? row : s === '[data-use-cover]' } });
  assert.equal(rows[0].kit.image, image);
  assert.equal(rows[0].selected, true);
  assert.equal(rows[1].kit.image, '');
  assert.equal(rows[1].selected, false);
});

test('changing OCR identity clears the previous match and deselects the row', () => {
  const ui = fixture();
  const item = { kit: { ...kit, image }, suggestedImage: image, source: 'old' };
  ui.appendOcrItems([item]);
  const fields = { name: kit.name, grade: 'MG', scale: '1/100', image };
  ui.applyOcrEditValues({ dataset: { ocrIndex: '0' }, querySelector(selector) {
    const field = selector.split('"')[1];
    return field in fields ? { value: fields[field] } : null;
  } });
  assert.equal(item.kit.image, '');
  assert.equal(item.suggestedImage, '');
  assert.equal(item.selected, false);
  assert.equal(item.needsReview, true);
});

test('a partial import retries only the failed item', async () => {
  const attempts = [];
  const ui = fixture(async (path, { body }) => {
    attempts.push(body.id);
    if (attempts.length === 2) throw new Error('retry');
    return { revision: attempts.length };
  });
  ui.appendOcrItems(['a', 'b', 'c'].map(id => ({ kit: { ...kit, id, image } })));
  const checks = ui.state.ocrItems.map((item, i) => ({
    checked: item.selected, dataset: { ocrPick: String(i) }, closest: () => null,
  }));
  ui.els.ocrResults.querySelectorAll = () => checks.filter(check => check.checked);
  await ui.importOcrSelection();
  await ui.importOcrSelection();
  assert.deepEqual(attempts, ['a', 'b', 'c', 'b']);
});
