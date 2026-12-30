/* Only selected files reach these parsers. No network, HTML rendering or storage. */
(function (root) {
  'use strict';
  const fields = {
    title: ['title', 'name', 'product', 'productname', '商品标题', '商品名称', '商品名', '宝贝标题', '商品', '产品名称', '模型名称'],
    date: ['date', 'purchasedate', 'ordertime', '下单日期', '购买时间', '下单时间', '订单创建时间', '付款时间', '日期', '购买日期', '订单时间'],
    price: ['price', 'total', 'amount', '实付款', '实付金额', '实付', '订单金额', '金额', '总价', '价格', '购买价格'],
    quantity: ['quantity', 'qty', 'count', '数量', '购买数量', '商品数量'],
    status: ['status', 'orderstatus', '交易状态', '订单状态', '状态'],
    order: ['order', 'orderid', 'orderno', '订单号', '订单编号', '子订单编号', '交易单号'],
    productCode: ['productcode', 'sku', 'jan', '商品编号', '商品编码', '产品编号', '商品id'],
    grade: ['grade', '等级', '级别'], scale: ['scale', '比例'], brand: ['brand', '品牌', '制造商'],
  };
  const privateLabel = /(收货人|收件人|收货地址|收货信息|配送地址|地址|姓名|电话|运单|联系|手机号|邮箱|昵称|验证码|密码|recipient|address|phone|email|shipping|ship to|customer|password).*/i;
  const number = /(?:订单(?:编号|号|id)|order\s*(?:id|no\.?|#))[:：\s#]*([\w-]{5,80})/i;
  const date = /20\d\d[-./年]\d\d?[-./月]\d\d?日?/;
  const status = /已付款|已支付|待发货|已发货|运输中|待收货|已签收|交易成功|已完成|退款成功|已退款|已取消|交易关闭|预售|预订|refunded|shipped|delivered|cancelled|\bpaid\b/i;
  const model = /万代|高达|敢达|模型|机娘|手办|水贴|水口钳|拼装|四驱车|gundam|gunpla|bandai|model kit|(?:^|\s)(?:HG\w{0,4}|RG|MGEX|MGSD|MG|PGU?|EG|FM|SD)(?![a-z])/i;
  const tidy = v => String(v ?? '').normalize('NFKC').trim();
  function safeTitle(v) {
    return tidy(v).split(/[\r\n]/)[0].replace(privateLabel, '').replace(number, '')
      .split(/(?:\+?86[- ]?)?1[3-9][\d* -]{9,12}|[\w.+-]+@[\w.-]+/)[0]
      .replace(/https?:\/\/\S+|[\w.+-]+@[\w.-]+|1[3-9][\d* -]{9,12}|\d{8,}|[\w一-龥]*\*{2,}\w*|[<>]/g, ' ')
      .replace(/\s+/g, ' ').trim().slice(0, 150);
  }
  async function fingerprint(input) {
    if (!/^[\w-]{5,80}$/.test(input) || !root.crypto?.subtle) return '';
    const hash = await root.crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
    return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('');
  }
  async function row(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const values = {};
    for (const [k, v] of Object.entries(raw)) {
      const name = Object.keys(fields).find(n => fields[n].includes(tidy(k).toLowerCase().replace(/[\s_-]|\(元\)/g, '')));
      if (name && ['number', 'string'].includes(typeof v)) values[name] = tidy(v);
    }
    const title = safeTitle(values.title);
    if (!title) return null;
    const out = { title, orderRef: await fingerprint(values.order || '') };
    if (values.date) out.date = values.date.match(date)?.[0] || 'invalid';
    if (values.status) out.status = values.status.match(status)?.[0] || '';
    if (values.price) out.price = values.price.replace(/[,￥¥元\s]/g, '').match(/^\d{1,8}(?:\.\d{1,2})?$/)?.[0] ?? '';
    if (values.quantity) out.quantity = /^\d{1,3}$/.test(values.quantity) ? values.quantity : 'invalid';
    if (/^[A-Za-z0-9:/ ]{2,20}$/.test(values.grade || '')) out.grade = values.grade.toUpperCase();
    if (/^(1\/\d{2,3}|无比例)$/.test(values.scale || '')) out.scale = values.scale;
    if (/^[a-z0-9:-]{1,48}$/i.test(values.productCode || '') && !/^1[3-9]\d{9}$/.test(values.productCode)) out.productCode = values.productCode;
    if (values.brand) out.brand = values.brand.match(/万代|bandai|田宫|tamiya|寿屋|kotobukiya|长谷川|青岛社|摩动核|良笑社|龙桃子|大班|模寿/i)?.[0] || '';
    return out;
  }
  function csv(text, sep) {
    let quoted = false, field = '', line = [];
    const result = [];
    for (let i = 0; i <= text.length; i++) {
      const c = text[i] ?? '\n';
      if (c === '"') {
        if (quoted && text[i + 1] === '"') { field += '"'; i++; } else quoted = !quoted;
      } else if (!quoted && (c === sep || c === '\n')) {
        line.push(field.trim()); field = '';
        if (line.length > 150) throw Error('订单列数过多。');
        if (c === '\n') { if (line.some(Boolean)) result.push(line); line = []; }
      } else field += c;
    }
    if (quoted || !result.length) throw Error('请检查表头和 CSV 引号。');
    const header = result.shift();
    return result.map(cols => Object.fromEntries(header.map((key, i) => [key, cols[i]])));
  }
  function textRows(text) {
    // Some receipts put the order number below the product title.
    const markers = [...text.matchAll(/^(?:订单(?:编号|号|ID)|order (?:id|no))\s*[:：#]/gim)];
    const groups = [];
    if (markers.length < 2) groups.push(text);
    else {
      const endsWithNumber = model.test(text.slice(0, markers[0].index));
      let start = 0;
      for (let i = 1; i < markers.length; i++) {
        const prev = markers[i - 1].index;
        const between = text.slice(prev, markers[i].index);
        const nextTitle = endsWithNumber ? between.split('\n').find(line => model.test(line)) : '';
        const end = nextTitle ? prev + between.indexOf(nextTitle) : markers[i].index;
        groups.push(text.slice(start, end));
        start = end;
      }
      groups.push(text.slice(start));
    }
    return groups.flatMap(group => {
      const lines = group.split(/\r?\n/).map(s => tidy(s).replace(privateLabel, '')).filter(Boolean);
      const info = lines.join('\n');
      const titles = lines.filter(s => model.test(s) && !/推荐|退换说明|广告|猜你喜欢/.test(s));
      return titles.map(title => {
        const part = titles.length === 1 ? info : title;
        return {
          title: title.replace(/^(商品名称|商品标题|商品名|商品|名称)\s*:/, ''),
          date: info.match(date)?.[0], order: info.match(number)?.[1],
          status: part.match(status)?.[0], quantity: part.match(/(?:数量\s*:?\s*|[×*]|(?:^|\s)x)(\d{1,3})\b/i)?.[1],
          price: part.match(/(?:实付(?:金额|款)?|总价)\s*[:：]?\s*[¥￥]?\s*([\d,.]+)/)?.[1] || part.match(/[¥￥]\s*([\d,.]+)/)?.[1],
        };
      });
    });
  }
  function emailText(text, depth = 0) {
    if (depth > 5) return '';
    const split = text.search(/\r?\n\r?\n/);
    if (split < 0) return '';
    const head = text.slice(0, split).replace(/\r?\n[ \t]+/g, ' ');
    let body = text.slice(split).trim();
    if (/content-disposition:\s*attachment/i.test(head)) return '';
    const boundary = head.match(/boundary\s*=\s*"?([^";\s]+)/i)?.[1];
    if (boundary) {
      const parts = body.split('--' + boundary).slice(1, 50);
      const plain = parts.find(p => /content-type:\s*text\/plain/i.test(p) && !/disposition:\s*attachment/i.test(p));
      return (plain ? [plain] : parts).map(p => emailText(p.trim(), depth + 1)).join('\n');
    }
    if (/content-type:/i.test(head) && !/content-type:\s*text\/(plain|html)/i.test(head)) return '';
    const decode = s => new TextDecoder(head.match(/charset=["']?([\w-]+)/i)?.[1] || 'utf-8')
      .decode(Uint8Array.from(s, c => c.charCodeAt(0)));
    if (/transfer-encoding:\s*base64/i.test(head)) body = decode(atob(body.replace(/\s/g, '')));
    if (/transfer-encoding:\s*quoted-printable/i.test(head)) {
      body = decode(body.replace(/=\r?\n/g, '').replace(/=([a-f0-9]{2})/ig, (_, h) => String.fromCharCode(parseInt(h, 16))));
    }
    return body.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
      .replace(/<(br|\/p|\/div|\/tr|\/td)\b[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ').replace(/&yen;/gi, '¥');
  }
  async function parse(text, ext) {
    text = text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
    let input;
    if (ext === 'json') {
      const data = JSON.parse(text);
      input = Array.isArray(data) ? data : (data?.orders ?? data?.items ?? [data]);
    } else if (ext === 'csv' || ext === 'tsv') {
      input = csv(text, ext === 'tsv' || text.split('\n')[0].includes('\t') ? '\t' : ',');
    } else if (ext === 'eml' || ext === 'txt') {
      input = textRows(ext === 'eml' ? emailText(text) : text);
    } else throw Error('请使用 CSV、TSV、JSON、TXT 或 EML。');
    if (!Array.isArray(input) || input.length > 200) throw Error('每份文件最多处理 200 条订单，请分批导入。');
    const rows = (await Promise.all(input.map(row))).filter(Boolean);
    if (!rows.length) throw Error('未找到商品名称。请检查文件表头或邮件正文。');
    return rows;
  }
  function productLink(value, provided) {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) throw Error('请粘贴 HTTPS 商品链接。');
    const official = /(^|\.)bandaihobbysite\.cn$/i.test(url.hostname) && url.pathname.match(/\/detail\/id\/(\d+)\/?$/);
    const slug = url.pathname.split('/').filter(Boolean).pop() || '';
    const title = safeTitle(provided || url.searchParams.get('title') || url.searchParams.get('name') ||
      (/[a-z]{2,}-/i.test(slug) ? decodeURIComponent(slug).replace(/\.html?$/, '').replace(/-/g, ' ') : ''));
    if (!title && !official) throw Error('链接中没有商品名称，请补充商品标题。不会读取购物网站。');
    return { title: title || '万代模型', productCode: official ? 'bandai:' + official[1] : '' };
  }
  function allowed(grant, source, automatic = false) {
    if (!grant || grant.paused || grant.used || !grant.sources.includes(source)) return false;
    return !automatic || source === 'folder' && ['open', 'daily', 'weekly'].includes(grant.frequency);
  }
  const api = { parse, textRows, row, productLink, allowed };
  if (typeof module !== 'undefined') module.exports = api;
  else root.OrderInput = api;
})(globalThis);
