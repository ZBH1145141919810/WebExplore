const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const input = require('../order-input.js');

test('permission gate rejects disabled, consumed, paused, out of scope and implicit automation', () => {
  const grant = { frequency: 'manual', sources: ['files', 'folder'] };
  assert.equal(input.allowed(null, 'files'), false);
  assert.equal(input.allowed(grant, 'files'), true);
  assert.equal(input.allowed(grant, 'mail'), false);
  assert.equal(input.allowed(grant, 'folder', true), false);
  assert.equal(input.allowed({ ...grant, paused: true }, 'files'), false);
  assert.equal(input.allowed({ ...grant, used: true }, 'files'), false);
  assert.equal(input.allowed({ ...grant, frequency: 'weekly' }, 'folder', true), true);
});

test('CSV supports Chinese headers and quoted commas, removes personal columns and hashes order numbers', async () => {
  const csv = '\ufeff商品名称,购买日期,实付金额（元）,数量,订单状态,订单号,收件人,地址\r\n' +
    '"HG 1/144 飞升自由高达, 万代",2026-12-25,"1,230.09",2,已签收,34567890123,张三,某街道';
  const [row] = await input.parse(csv, 'csv');
  assert.equal(row.price, '1230.09');
  assert.equal(row.quantity, '2');
  assert.equal(row.status, '已签收');
  assert.match(row.orderRef, /^[0-9a-f]{64}$/);
  assert.doesNotMatch(JSON.stringify(row), /34567890123|张三|某街道/);
  assert.match(row.title, /, 万代/);
});

test('JSON never passes hidden fields, contact details or arbitrary URLs to the service', async () => {
  const [row] = await input.parse(JSON.stringify({ orders: [{ title: 'HG 风灵高达 收货人:张三 13300000000',
    email: 'user@example.org', notes: '私人备注', image: 'https://example.org/photo', score: 100 }] }), 'json');
  assert.deepEqual(row, { title: 'HG 风灵高达', orderRef: '' });
});

test('TSV and text files support separate product rows', async () => {
  const items = await input.parse('title\tgrade\tscale\n自由高达\tMG\t1/100\n牛高达\tRG\t1/144', 'tsv');
  assert.equal(items[1].grade, 'RG');
  const txt = await input.parse('万代 HG 1/144 风灵高达改修型\nHGUC Ez8 高达', 'txt');
  assert.equal(txt.length, 2);
});

test('MIME mail processes the text body only', async () => {
  const body = '商品名称: HG 1/144 风灵高达改修型\n订单号: ABC12345\n2026-12-25\n已付款\n实付: ￥120.88';
  const mail = 'To: user@example.com\r\nContent-Type: multipart/mixed; boundary="box"\r\n\r\n' +
    '--box\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n' +
    Buffer.from(body).toString('base64') + '\r\n--box\r\nContent-Disposition: attachment\r\n\r\n万代 高达\r\n--box--';
  const rows = await input.parse(mail, 'eml');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].price, '120.88');
  assert.equal(rows[0].date, '2026-12-25');
  assert.doesNotMatch(JSON.stringify(rows), /example\.com|ABC12345/);
});

test('offline URL parsing extracts catalog IDs and discards tracking parameters', () => {
  const bandai = input.productLink('https://www.bandaihobbysite.cn/index/index/detail/id/240?tracking=x', '');
  assert.equal(bandai.productCode, 'bandai:240');
  assert.equal(input.productLink('https://shop.example/item?title=HG%20Aerial&private=x', '').title, 'HG Aerial');
  assert.throws(() => input.productLink('https://shop.example/123', ''));
  assert.throws(() => input.productLink('javascript:alert(1)', 'HG Aerial'));
});

test('malformed or oversized files fail rather than creating invented rows', async () => {
  await assert.rejects(input.parse('invalid', 'json'));
  await assert.rejects(input.parse('name\n"unclosed', 'csv'));
  await assert.rejects(input.parse(JSON.stringify(new Array(201).fill({ title: 'HG' })), 'json'));
  await assert.rejects(input.parse('phone,email\n13300000000,user@example.org', 'csv'));
});

const root = join(__dirname, '..');
const html = readFileSync(join(root, 'index.html'), 'utf8');
const script = readFileSync(join(root, 'order-center.js'), 'utf8');
test('all static controls exist, IDs are unique and consent is opt-in', () => {
  const ids = Array.from(html.matchAll(/\bid="([\w-]+)"/g), m => m[1]);
  for (const [, id] of script.matchAll(/\bel\('([\w-]+)'\)/g)) {
    if (id !== 'odFeedback') assert.equal(ids.filter(value => value === id).length, 1, id);
  }
  const consent = html.slice(html.indexOf('id="orderConsent"'), html.indexOf('id="orderHub"'));
  assert.doesNotMatch(consent, /\bchecked\b/);
  assert.ok(html.indexOf('src="order-input.js') < html.indexOf('src="order-center.js'));
  assert.ok(html.indexOf('src="order-center.js') < html.indexOf('src="app.js'));
});

test('the real scan loop does not read dropped files before permission and server checks', async () => {
  let reads = 0, sent = [];
  const file = { name: 'orders.csv', size: 10, arrayBuffer() { reads++; return new TextEncoder().encode('title\nHG Aerial'); } };
  const nodes = new Map();
  const document = { getElementById(id) {
    if (!nodes.has(id)) nodes.set(id, { querySelector: () => ({}), querySelectorAll: () => [],
      classList: { toggle() {} }, reset() {}, replaceChildren() {} });
    return nodes.get(id);
  } };
  const grant = { sources: ['files'], frequency: 'manual', range: ['2026-12-01', '2026-12-30'] };
  const run = async (next, permission) => {
    const context = { window: { OrderInput: input }, document, navigator: {}, AbortController,
      setTimeout, clearTimeout, TextDecoder, grantValue: next, fetch: async url => {
        const action = url.split('/').at(-1);
        sent.push(action);
        const refused = action === 'check' && !permission;
        return { ok: !refused, status: refused ? 403 : 200, json: async () =>
          ({ grant, rows: [], ids: [], added: 0, skipped: 1, duplicates: 0, ticket: 'job', error: 'revoked' }) };
      } };
    runInNewContext(script.replace('  window.OrderCenter =', '  grant = grantValue; app = {userId:"a", showToast() {}}; window.scan = scan; window.OrderCenter ='), context);
    return context.window.scan('files', [file]);
  };
  await assert.rejects(run(null, false));
  assert.deepEqual(sent, []);
  await assert.rejects(run(grant, false));
  assert.equal(reads, 0);
  assert.equal(sent.includes('scan'), false);
  sent = [];
  await run(grant, true);
  assert.equal(reads, 1);
  assert.deepEqual(sent, ['begin', 'check', 'check', 'scan', 'finish', 'list']);
});
