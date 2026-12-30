/* Smart order center. The account session and HttpOnly device grant are both required. */
(() => {
  'use strict';
  const input = window.OrderInput;
  const el = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);
  const origins = { images: '订单截图', files: '订单文件', mail: '购物邮件', folder: '指定文件夹', link: '商品链接' };
  const rates = { once: '仅一次', open: '每次打开', daily: '每天', weekly: '每周', manual: '仅手动' };
  const stages = { pending: '待确认', added: '已入库', ignored: '已忽略', alert: '请核对变更' };
  const device = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform)
    ? 'mobile' : 'desktop';
  const folders = typeof window.showDirectoryPicker === 'function' && !!window.indexedDB;
  const scope = el('odScope'), hub = el('orderHub'), consent = el('orderConsent');
  const edit = el('odEditForm'), cards = el('odCards');
  const photos = new Map(), selected = new Set();
  let app, data = {}, rows = [], grant, active = null, table = false, limit = 36, bound = false;
  let editId, timer, polling, scheduleBusy = false, writing = false, visibleRows = [];
  let previousDevice = '', scannedOnOpen = false;
  const promptError = msg => {
    if (hub.open) el('odNotice').textContent = msg;
    else if (el('settingsDialog').open) el('odFeedback')?.replaceChildren(msg);
    else app.showToast(msg, { type: 'error', duration: 6500 });
  };
  const safe = fn => async (...args) => {
    try { await fn(...args); } catch (err) {
      if (err.name !== 'AbortError') promptError(err.message || '操作失败，请重试。');
    }
  };

  async function api(action, body = {}, job = null, binary = false) {
    const headers = { 'X-Order-Account': app.userId, 'Content-Type': binary ? body.type : 'application/json' };
    if (job) {
      headers['X-Order-Source'] = job.source;
      headers['X-Order-Scan'] = job.ticket || '';
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), binary ? 190000 : 45000);
    const abort = () => controller.abort();
    if (job && action !== 'finish') {
      if (job.cancel.signal.aborted) controller.abort();
      job.cancel.signal.addEventListener('abort', abort, { once: true });
    }
    try {
      const url = action === 'classic' ? '/api/ocr/scan' : '/api/orders/' + action;
      const response = await fetch(url, { method: 'POST', headers, cache: 'no-store', credentials: 'same-origin',
        signal: controller.signal, body: binary ? body : JSON.stringify(body) });
      const result = await response.json();
      if (!response.ok) {
        const e = Error(result.error || '无法访问订单中心。');
        e.status = response.status;
        if (e.status === 403 && job) job.cancel.abort();
        throw e;
      }
      if (result.archive) app.applySharedArchive(result.archive);
      return result;
    } catch (e) {
      if (controller.signal.aborted) throw Error(job?.cancel.signal.aborted ? '扫描已停止。' : '处理超时，请刷新结果后再重试。');
      if (e instanceof SyntaxError || e instanceof TypeError) throw Error('连接失败，请检查网络并刷新结果。');
      throw e;
    } finally {
      clearTimeout(timeout);
      job?.cancel.signal.removeEventListener('abort', abort);
    }
  }

  // Only the chosen directory handle is remembered, never order files, paths or OCR text.
  function folderStore(op, handle) {
    if (!folders) return Promise.resolve(null);
    return new Promise((resolve, reject) => {
      const req = indexedDB.open('model-order-folders', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('folders');
      req.onerror = () => reject(Error('浏览器无法保存文件夹授权。'));
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('folders', op === 'get' ? 'readonly' : 'readwrite');
        const store = tx.objectStore('folders');
        const request = op === 'put' ? store.put({ id: grant.id, handle }, app.userId)
          : op === 'get' ? store.get(app.userId) : store.delete(app.userId);
        tx.oncomplete = () => { db.close(); resolve(request.result); };
        tx.onabort = tx.onerror = () => { db.close(); reject(Error('无法更新本地文件夹权限。')); };
      };
    });
  }
  function clearView() {
    photos.clear(); rows = []; selected.clear(); visibleRows = []; cards.replaceChildren();
    el('odLinkForm').reset(); edit.reset();
    for (const field of document.querySelectorAll('#odPickers input[type=file]')) field.value = '';
  }
  function accept(result) {
    data = result;
    grant = data.grant;
    if (previousDevice && grant?.id !== previousDevice) {
      stop();
      clearView();
      folderStore('delete').catch(() => {});
    }
    previousDevice = grant?.id || '';
    if (!grant) {
      clearView();
      app.closeDialog(el('orderEdit'));
      app.closeDialog(hub);
    }
    if (data.rows) {
      rows = data.rows;
      const pending = new Set(rows.filter(r => r.stage === 'pending').map(r => r.id));
      for (const id of selected) if (!pending.has(id)) selected.delete(id);
    }
  }
  async function refresh() {
    const d = await api('list');
    accept(d);
    render();
  }
  async function open() {
    if (!app) return;
    accept(await api('status'));
    if (!grant) return showConsent();
    await refresh();
    app.openDialog(hub);
  }
  function changeScope() {
    const f = scope.elements;
    const sources = Array.from(scope.querySelectorAll('[name=source]:checked'), n => n.value);
    const custom = f.period.value === 'custom';
    el('odDates').hidden = !custom;
    f.from.required = f.to.required = custom;
    for (const option of f.frequency.options) {
      option.disabled = !sources.includes('folder') && !['manual', 'once'].includes(option.value);
    }
    if (f.frequency.selectedOptions[0]?.disabled) f.frequency.value = 'manual';
    const images = sources.includes('images') || sources.includes('folder');
    el('odUploadOption').hidden = !images;
    if (!images) f.imageUpload.checked = false;
    el('odUploadNote').textContent = images
      ? ('TextDetector' in window ? '优先使用浏览器 OCR。' : '此浏览器没有可用的本地 OCR，处理图片需要单独同意。') +
        '本站仅临时处理图片，不调用外部 AI。'
      : '订单文件和邮件仅在当前浏览器提取商品字段。';
  }
  function showConsent() {
    scope.reset();
    const f = scope.elements;
    el('odConsentError').textContent = '';
    el('odDeviceNote').textContent = '当前为' + (device === 'mobile' ? '手机或平板' : '电脑') +
      '。每台设备须分别授权。选择所有设备也只启用本机，其他已授权设备保留各自范围。';
    for (const radio of scope.querySelectorAll('[name=scope]')) {
      radio.disabled = !['all', 'current', device].includes(radio.value);
      radio.checked = grant?.scope === radio.value;
    }
    for (const box of scope.querySelectorAll('[name=source]')) {
      box.disabled = box.value === 'folder' && !folders;
      box.checked = !box.disabled && !!grant?.sources.includes(box.value);
    }
    const folder = scope.querySelector('[value=folder]');
    folder.parentElement.lastChild.textContent = folders ? '指定本地文件夹' : '文件夹 · 浏览器不支持';
    if (grant) {
      for (const k of ['period', 'frequency', 'from', 'to']) f[k].value = grant[k] || '';
      for (const k of ['autoAdd', 'undated', 'imageUpload']) f[k].checked = grant[k];
    }
    changeScope();
    app.openDialog(consent);
    scope.querySelector('.od-body').scrollTop = 0;
  }
  async function authorize(event) {
    event.preventDefault();
    const form = new FormData(scope);
    const sources = form.getAll('source');
    const warn = el('odConsentError');
    const submit = scope.querySelector('[type=submit]');
    submit.disabled = true;
    try {
      if (!sources.length) throw Error('请至少选择一种来源。');
      if (sources.length === 1 && sources[0] === 'images' && !form.has('imageUpload') && !window.TextDetector)
        throw Error('本浏览器无法在本地识别截图。如不想将图片发至本站，可改用订单文件。');
      stop();
      const result = await api('authorize', {
        agree: true, scope: form.get('scope'), device, sources, period: form.get('period'),
        frequency: form.get('frequency'), from: form.get('from'), to: form.get('to'),
        autoAdd: form.has('autoAdd'), imageUpload: form.has('imageUpload'), undated: form.has('undated'),
      });
      accept(result);
      await refresh();
      app.closeDialog(consent);
      if (el('settingsDialog').open) app.closeDialog(el('settingsDialog'));
      el('odNotice').textContent = sources.includes('folder') ? '请选择专用订单文件夹，浏览器会单独请求目录读取权限。' : '授权已开启，请选择要处理的订单。';
      app.openDialog(hub);
    } catch (error) { warn.textContent = error.message; warn.scrollIntoView({ block: 'nearest' }); }
    finally { submit.disabled = false; }
  }

  function render() {
    if (!grant) return;
    const hold = grant.paused || grant.used;
    el('odRange').textContent = grant.range.join(' 至 ') + ' · ' + rates[grant.frequency] + (grant.autoAdd ? ' · 允许高可信入库' : ' · 确认后入库');
    el('odDateHint').textContent = grant.undated
      ? '缺少日期的手动导入项将标记为待核对。'
      : '无日期的订单将被跳过。请保留下单日期，或在授权里允许手动核对无日期商品。';
    el('odHold').hidden = !hold;
    el('odHoldNote').textContent = grant.paused ? '扫描已暂停。' : '单次扫描已结束，已有结果仍可核对。';
    el('odPickers').hidden = hold;
    for (const btn of el('odInputs').querySelectorAll('[data-source]')) {
      btn.hidden = !grant.sources.includes(btn.dataset.source);
      if (btn.id === 'odRepeat' || btn.id === 'odFolder') btn.hidden ||= !folders;
    }
    el('odClassic').hidden = !grant.sources.includes('images') || !grant.imageUpload || grant.frequency !== 'manual';
    el('odLinkForm').hidden = true;
    const total = stage => rows.filter(r => r.stage === stage).length;
    el('odTotals').innerHTML = [['待确认', total('pending')], ['已新增', rows.reduce((n,r) => n + (r.addedAt ? r.quantity : 0), 0)],
      ['退款与变更', total('alert')], ['已忽略', total('ignored')]].map(([key,n]) =>
      `<div><strong>${n}</strong><span>${key}</span></div>`).join('');
    renderRows();
  }
  function badge(row) {
    const level = row.score >= data.high ? 'high' : row.score >= data.medium ? 'mid' : 'low';
    return `<span class="od-score od-${level}">${row.score}% · ${({ high: '高可信', mid: '建议确认', low: '需手选' })[level]}</span>`;
  }
  function photo(src, label, fallback) {
    const valid = /^\/covers\/[\w.-]+\.(?:png|jpe?g|webp)$/i.test(src) || /^data:image\/(?:jpeg|webp|png);base64,/.test(src);
    return `<figure>${valid ? '<button type="button" data-od-zoom><img src="' + esc(src) + '" alt="' + label + '" loading="lazy"></button>' : '<span>' + fallback + '</span>'}<figcaption>${label}</figcaption></figure>`;
  }
  const button = (action, label, primary = false) => `<button type="button" class="btn btn-sm ${primary ? 'btn-primary' : 'btn-ghost'}" data-act="${action}">${label}</button>`;
  function card(r) {
    const pending = r.stage === 'pending';
    const amount = r.price == null ? '价格未识别' : '¥' + r.price.toFixed(2);
    const source = origins[r.source] || '';
    const info = [r.line || r.grade, r.scale, r.edition, r.modelCode, r.productCode, r.brand, r.series].filter(Boolean).map(esc).join(' · ');
    const check = pending ? `<input type="checkbox" data-select aria-label="选中 ${esc(r.name)}" ${selected.has(r.id) ? 'checked' : ''}>` : '';
    const actions = [];
    if (pending) {
      actions.push(button('confirm', r.duplicate ? '再购入' : '确认入库', true), button('edit', '修改匹配'));
      if (r.candidate) actions.push(button('use', '选择候选图'));
      actions.push(button('ignore', '忽略'));
    } else if (r.stage === 'alert') actions.push(button('ignore', '已知悉'));
    else if (r.stage === 'ignored' && r.category === '模型本体' && !r.addedAt && !['已取消','已退款'].includes(r.orderStatus)) actions.push(button('restore', '恢复待确认'));
    actions.push(button('delete', '删除记录'));
    const comparison = photo(photos.get(r.id), '原商品图', '无本机预览') + photo(r.image || r.candidate, r.candidate ? '候选盒绘' : '匹配封面', '可自行上传');
    return `<article class="od-card" data-id="${r.id}">
      <div class="od-comparison">${comparison}</div>
      <div class="od-main"><div class="od-row"><label>${check}<b>${esc(r.name)}</b></label>${badge(r)}</div>
      <p>${info}</p><p>${esc(r.reason)}${r.coverTitle ? ' · ' + esc(r.coverTitle) : ''}</p>
      ${r.duplicate && !r.inArchive ? '<strong class="od-mid">机库已有相同模型</strong>' : ''}
      ${r.stage === 'alert' ? '<strong class="od-low">请核对是否移除已有收藏，系统不会自动删除。</strong>' : ''}</div>
      <div class="od-meta"><b>${amount} · ×${r.quantity}</b><p>${esc(r.purchaseDate || '日期待补')} · ${source}</p>
      <p>${esc(r.category)} · ${esc(r.orderStatus)} → ${esc(r.suggestion)} · ${stages[r.stage]}</p></div>
      <div class="od-actions">${actions.join('')}</div></article>`;
  }
  function renderRows() {
    const filter = el('odFilter').value;
    const results = rows.filter(r => filter === 'all' || r.stage === filter);
    visibleRows = results.slice(0, limit);
    cards.classList.toggle('od-table', table);
    el('odView').textContent = table ? '卡片视图' : '表格视图';
    const header = '<div class="od-table-head"><b>图片对比</b><b>模型与匹配度</b><b>订单信息</b><b>操作</b></div>';
    cards.innerHTML = results.length ? header + visibleRows.map(card).join('') +
      (results.length > limit ? button('more', '显示更多') : '') :
      '<p class="od-empty">当前没有符合条件的模型。可切换筛选条件或导入订单。</p>';
    updateSelection();
  }
  function updateSelection() {
    const candidates = visibleRows.filter(r => r.stage === 'pending' && !r.duplicate && r.score >= data.medium);
    el('odAll').checked = !!candidates.length && candidates.every(r => selected.has(r.id));
    el('odConfirm').disabled = el('odIgnore').disabled = !selected.size || writing;
    el('odConfirm').textContent = selected.size ? '确认入库（' + selected.size + '）' : '确认入库';
  }

  function stop() {
    if (active) active.cancel.abort();
  }
  function progress(text, count, total) {
    el('odStep').textContent = text;
    const bar = el('odProgress').querySelector('progress');
    bar.max = total || 1;
    bar.value = count || 0;
  }
  const ext = name => String(name).split('.').pop().toLowerCase();
  const isImage = file => /^(png|jpe?g|webp|bmp|tiff?)$/.test(ext(file.name));
  const fileSource = file => isImage(file) ? 'images' : ext(file.name) === 'eml' ? 'mail' : 'files';
  async function check(job) {
    if (job.cancel.signal.aborted || job.automatic && document.hidden) throw Error('本次扫描已停止。');
    await api('check', {}, job);
    job.cancel.signal.throwIfAborted?.();
  }
  async function localImage(file, job) {
    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
      if (bitmap.width * bitmap.height > 24000000) throw Error('图片过大，请先缩小。');
      const canvas = document.createElement('canvas');
      const ratio = Math.min(1, 480 / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
      canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      if (!job.automatic && hub.open) job.thumb = canvas.toDataURL('image/jpeg', .72);
      if (!window.TextDetector) return null;
      const blocks = await new window.TextDetector().detect(bitmap);
      const text = blocks.map(b => b.rawValue).join('\n');
      const items = await Promise.all(input.textRows(text).map(input.row));
      return items.filter(Boolean).length ? items.filter(Boolean) : null;
    } catch { return null; }
    finally { bitmap?.close(); }
  }
  async function processFile(job, file, index, count, classic) {
    const label = (index + 1) + '/' + count + ' · ';
    job.thumb = '';
    if (job.source === 'link') {
      const fields = input.productLink(file.url, file.title);
      const item = await input.row({ ...fields, date: file.date });
      return api('scan', { items: [item] }, job);
    }
    if (file.kind === 'file') file = await file.getFile();
    if (job.source !== 'folder' && fileSource(file) !== job.source) throw Error('文件类型与授权来源不一致。');
    if (job.source === 'folder' && fileSource(file) === 'mail') throw Error('邮件需单独选择。');
    if (file.size > (isImage(file) ? 10 : 2) * 1024 * 1024) throw Error('文件过大，请缩小或拆分。');
    if (!file.size) throw Error('文件为空。');
    let items;
    if (isImage(file)) {
      progress(label + '读取图片与提取商品信息', index, count);
      if (!classic) items = await localImage(file, job);
      if (!items) {
        if (!grant.imageUpload) throw Error('本机未能识别，未授权发送图片。可改用订单文件。');
        await check(job);
        progress(label + '本站 OCR · 识别机体、匹配盒绘并检测重复', index, count);
        return api(classic ? 'classic' : 'scan', file, job, true);
      }
    } else {
      const type = ext(file.name);
      if (!['csv','tsv','json','txt','eml'].includes(type)) throw Error('不支持的文件类型。');
      const bytes = await file.arrayBuffer();
      let text = new TextDecoder().decode(bytes);
      if (text.includes('\uFFFD')) text = new TextDecoder('gb18030').decode(bytes);
      progress(label + '提取商品信息', index, count);
      try { items = await input.parse(text, type); }
      catch (err) { throw Error(err instanceof SyntaxError ? 'JSON 文件格式错误。' : '请检查文件格式、表头或邮件正文。'); }
    }
    await check(job);
    progress(label + '识别机体、匹配盒绘并检测重复', index, count);
    return api('scan', { items }, job);
  }

  async function scan(source, files, { automatic = false, classic = false, directory = null } = {}) {
    if (active) throw Error('已有扫描任务正在进行。');
    if (!input.allowed(grant, source, automatic)) throw Error('此来源未获授权或单次授权已用完。');
    if (!directory && (!files.length || files.length > 30)) throw Error('每批请选择 1 至 30 个文件。');
    const job = { source, automatic, cancel: new AbortController() };
    active = job;
    el('odProgress').hidden = false;
    el('odPickers').inert = true;
    el('odNotice').textContent = '';
    let errors = [], found = 0, added = 0, duplicate = 0, skipped = 0, imported = false, complete = false;
    try {
      progress('核对访问范围', 0, files.length);
      const started = await api('begin', { source, automatic }, job);
      job.ticket = started.ticket;
      if (directory) {
        await check(job);
        progress('读取所选文件夹', 0, 1);
        let seen = 0;
        for await (const entry of directory.values()) {
          if (job.cancel.signal.aborted || automatic && document.hidden) throw Error('已停止读取文件夹。');
          if (++seen > 2000) throw Error('请使用只存放订单的小型文件夹。');
          if (entry.kind !== 'file') continue;
          if (['csv', 'tsv', 'json', 'txt'].includes(ext(entry.name)) ||
              (isImage(entry) && (grant.imageUpload || window.TextDetector))) files.push(entry);
          if (files.length > 30) throw Error('文件夹中的订单超过 30 份，请拆分后再扫描。');
        }
        if (!files.length) throw Error('所选文件夹没有可识别的订单文件。');
      }
      for (let i = 0; i < files.length; i++) {
        await check(job);
        progress('读取订单 ' + (i + 1) + '/' + files.length, i, files.length);
        try {
          const result = await processFile(job, files[i], i, files.length, classic);
          if (classic) { complete = true; return result; }
          imported = true;
          found += result.ids.length; added += result.added;
          duplicate += result.duplicates; skipped += result.skipped;
          if (job.thumb && hub.open && result.ids.length === 1) photos.set(result.ids[0], job.thumb);
          job.thumb = '';
          progress('已核对 ' + (i + 1) + '/' + files.length + ' 份订单', i + 1, files.length);
        } catch (error) {
          if (classic || job.cancel.signal.aborted || [401, 403].includes(error.status)) throw error;
          errors.push('第 ' + (i + 1) + ' 份 · ' + error.message);
        }
      }
      complete = true;
    } finally {
      const aborted = !complete || job.cancel.signal.aborted;
      if (job.ticket) {
        try { await api('finish', { aborted, errors: errors.length }, job); }
        catch { if (!aborted) errors.push('未能更新扫描历史，请刷新。'); }
      }
      active = null;
      el('odProgress').hidden = true;
      el('odPickers').inert = false;
      if (!classic && grant && (!job.cancel.signal.aborted || hub.open)) {
        if (imported) { selected.clear(); el('odFilter').value = 'pending'; }
        await refresh();
      }
      if (complete && !classic) {
        const msg = `处理完成 · 新结果 ${found} · 重复 ${duplicate} · 跳过 ${skipped} · 新增收藏 ${added} 台`;
        el('odNotice').textContent = [msg, ...errors.slice(0, 3), ...(skipped || !found && !duplicate
          ? ['未识别的商品、超出范围或缺少日期的订单可能被跳过。可调整授权后重试。'] : [])].join('　');
        app.showToast(errors.length ? msg + ' · ' + errors.length + ' 项异常' : msg, { duration: 5500 });
        if (hub.open && found) el('odTotals').scrollIntoView({ block: 'nearest' });
      }
    }
  }
  async function pickFolder() {
    if (!folders || !input.allowed(grant, 'folder')) throw Error('当前设备未授权文件夹。');
    const handle = await showDirectoryPicker({ mode: 'read', id: 'model-orders' });
    if (!confirm('只读取「' + handle.name + '」首层的订单文件和已允许的图片。请确认这是订单专用目录。')) return;
    const current = await api('status');
    if (current.grant?.id !== grant?.id || !input.allowed(current.grant, 'folder')) throw Error('当前设备授权已改变。');
    if (grant.frequency !== 'once') await folderStore('put', handle);
    scannedOnOpen = true;
    await scan('folder', [], { directory: handle, automatic: grant.frequency !== 'manual' && grant.frequency !== 'once' });
  }
  async function repeat(automatic = false) {
    const d = await api('status');
    accept(d);
    if (!input.allowed(grant, 'folder', automatic)) return;
    const saved = await folderStore('get');
    if (!saved || saved.id !== grant.id || await saved.handle.queryPermission({ mode: 'read' }) !== 'granted') {
      if (!automatic) throw Error('请重新选择专用订单文件夹并授予读取权限。');
      return;
    }
    scannedOnOpen = true;
    await scan('folder', [], { automatic, directory: saved.handle });
  }
  async function scheduled() {
    if (active || scheduleBusy || document.hidden || !folders || !input.allowed(grant, 'folder', true)) return;
    const delay = { daily: 86400, weekly: 604800, open: 0 }[grant.frequency];
    if (grant.frequency === 'open' && scannedOnOpen || Date.now() / 1000 < grant.lastAuto + delay) return;
    scheduleBusy = true;
    try { await repeat(true); }
    finally { scheduleBusy = false; }
  }

  function openEdit(r) {
    editId = r.id;
    edit.reset();
    el('odProduct').innerHTML = '<option value="">保留当前信息</option>' + (data.catalog || []).map(item =>
      '<option value="' + esc(item.id) + '">' + esc([item.grade, item.scale, item.name].join(' ')) + '</option>').join('');
    for (const k of ['name', 'grade', 'scale', 'series', 'quantity', 'purchaseDate', 'price']) edit.elements[k].value = r[k] ?? '';
    el('odEditError').textContent = '';
    app.openDialog(el('orderEdit'));
  }
  async function saveEdit(event) {
    event.preventDefault();
    const submit = edit.querySelector('[type=submit]');
    submit.disabled = true;
    try {
      const f = edit.elements;
      const fields = Object.fromEntries(['name','grade','scale','series','quantity','price','purchaseDate'].map(k => [k, f[k].value]));
      if (f.product.value) fields.product = f.product.value;
      if (f.clear.checked) fields.image = '';
      else if (f.cover.files.length) fields.image = await app.compressImage(f.cover.files[0]);
      await action('edit', [editId], fields);
      app.closeDialog(el('orderEdit'));
    } catch (err) { el('odEditError').textContent = err.message; }
    finally { submit.disabled = false; }
  }
  async function action(type, ids, fields) {
    if (writing || !ids.length) return;
    if (ids.length > 100) throw Error('每次最多确认 100 条，请分批处理。');
    const targets = rows.filter(r => ids.includes(r.id));
    if (type === 'confirm' && targets.some(r => r.score < data.medium || r.duplicate || r.quantity > 1)) {
      const n = targets.reduce((sum, r) => sum + r.quantity, 0);
      if (!confirm('选中项含低匹配度、重复或多件商品。请核对名称和图片，确认新建 ' + n + ' 台收藏？')) return;
    }
    if (type === 'delete' && !confirm('删除本条识别记录？不会删除已入库的收藏。')) return;
    writing = true; updateSelection();
    try {
      const res = await api(type, { ids, fields });
      if (type === 'confirm') {
        el('odNotice').textContent = '本次新增 ' + res.added + ' 台收藏，已交由网站审核。';
        app.showToast('已新增 ' + res.added + ' 台收藏');
      }
      ids.forEach(id => { selected.delete(id); if (type === 'delete') photos.delete(id); });
      await refresh();
    } finally { writing = false; updateSelection(); }
  }
  async function handleCard(event) {
    const item = event.target.closest('[data-id]');
    const type = event.target.closest('[data-act]')?.dataset.act;
    if (type === 'more') { limit += 36; renderRows(); return; }
    if (!item) return;
    const r = rows.find(row => row.id === item.dataset.id);
    if (!r) return;
    const zoom = event.target.closest('[data-od-zoom]');
    if (zoom) return app.openPhotoLightbox([zoom.querySelector('img').src], 0);
    if (!type) return;
    if (type === 'edit') return openEdit(r);
    if (type === 'use') return action('edit', [r.id], { name: r.name, grade: r.grade, scale: r.scale,
      series: r.series, purchaseDate: r.purchaseDate, price: r.price, quantity: r.quantity, image: r.candidate });
    await action(type, [r.id]);
  }

  async function privacy() {
    const panel = el('odPrivacy');
    panel.textContent = '加载本账号授权…';
    try {
      accept(await api('status'));
      if (grant) accept(await api('list'));
      const devices = data.devices.map(d => `<div class="od-log">
        <b>${d.device === 'mobile' ? '手机 / 平板' : '电脑'} · ${d.id.slice(0, 6)} ${d.id === grant?.id ? '（本机）' : ''}</b>
        <span>${d.paused ? '已暂停' : d.used ? '单次已结束' : rates[d.frequency]} · ${d.range.join(' 至 ')}</span>
        <p>${d.sources.map(s => origins[s]).join('、')} · ${d.autoAdd ? '高可信自动入库' : '手动确认'} · ${d.imageUpload ? '允许本站 OCR' : '图片仅在本机处理'}</p>
        <small>最近扫描　${d.last ? d.last.slice(0, 16).replace('T',' ') : '暂无'}</small>
        <button type="button" class="text-btn" data-revoke="${d.id}">撤销此设备</button></div>`).join('');
      const logs = (data.history || []).map(h => `<div class="od-log"><b>${h.at.slice(0,16).replace('T',' ')} · ${origins[h.source]}</b>
        <p>${h.stopped ? '已停止' : h.automatic ? '自动' : '手动'} · 处理 ${h.files} 份 · 新结果 ${h.found} · 跳过 ${h.skipped} · 重复 ${h.duplicates} · 自动入库 ${h.added} 台 · 异常 ${h.errors}</p></div>`).join('');
      panel.innerHTML = `<p>本机${!grant ? '未开启' : grant.paused ? '已暂停' : grant.used ? '单次授权已用完' : '已开启'} · ${data.count} 条识别记录</p>
        <div class="od-buttons">${button('scope', grant ? '修改访问范围' : '开启智能识别', true)}
        ${grant ? button('open', '查看待确认模型') + button('pause', grant.paused ? '恢复扫描' : '暂停扫描') : ''}</div>
        <p class="od-note" id="odFeedback">当前未连接任何购物平台或邮箱。平台订单请使用截图、导出文件或商品链接。授权调整后需要重新选择文件夹。</p>
        <h4>已授权设备</h4>${devices || '<p>暂无设备</p>'}
        <h4>扫描历史 · 最近 50 次</h4>${logs || '<p>本设备授权后可查看同步的扫描历史。</p>'}
        <div class="od-buttons">${button('revoke', '撤销全部授权') + button('erase', '删除识别数据') + button('clear', '清除本地缓存')}</div>
        <small>撤销会立即停止本网站的后续读取与写入，浏览器文件夹权限可在浏览器网站设置中移除。删除识别数据会清空账号的待确认结果、历史和去重记录，已入库收藏不受影响。</small>`;
    } catch (e) { panel.textContent = e.message; }
  }
  async function manage(event) {
    const target = event.target.closest('button');
    if (!target) return;
    const cmd = target.dataset.act;
    const revoke = target.dataset.revoke;
    if (cmd === 'scope') return showConsent();
    if (cmd === 'open') { app.closeDialog(el('settingsDialog')); return open(); }
    if (cmd === 'clear') {
      stop(); clearView(); await folderStore('delete');
      el('odFeedback').textContent = '已清除本机预览和文件夹记录。'; return;
    }
    if (cmd === 'erase') {
      if (!confirm('清空账号下全部识别结果和历史？收藏不受影响。')) return;
      stop(); await api('erase', { confirm: true }); clearView();
    } else if (cmd === 'pause') {
      stop(); await api('pause', { paused: !grant.paused });
    } else if (cmd === 'revoke' || revoke) {
      if (!confirm(revoke ? '撤销该设备的订单授权？' : '撤销本账号全部订单授权并停止扫描？')) return;
      if (!revoke || revoke === grant?.id) stop();
      accept(await api('revoke', { device: revoke || 'all' }));
      if (!grant) await folderStore('delete');
    }
    await privacy();
  }
  function bind() {
    bound = true;
    scope.addEventListener('change', changeScope);
    scope.addEventListener('submit', authorize);
    el('odCustomize').onclick = () => {
      el('odSources').scrollIntoView({ block: 'start' });
      el('odSources').querySelector('input').focus({ preventScroll: true });
    };
    el('odPrivacy').onclick = safe(manage);
    el('odEnable').onclick = showConsent;
    el('odManage').onclick = () => { app.closeDialog(hub); app.openSettingsDialog('orders'); };
    el('odStop').onclick = () => {
      stop();
      el('odNotice').textContent = '扫描已停止，已处理的结果保留在订单中心。';
    };
    el('odClassic').onclick = () => { app.closeDialog(hub); app.openOcrDialog(); };
    el('odFolder').onclick = safe(pickFolder);
    el('odRepeat').onclick = safe(() => repeat());
    el('odLinkButton').onclick = () => { el('odLinkForm').hidden = !el('odLinkForm').hidden; };
    el('odLinkForm').onsubmit = safe(async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const fields = Object.fromEntries(new FormData(form));
      input.productLink(fields.url, fields.title);
      await scan('link', [fields]); form.reset();
    });
    for (const btn of el('odInputs').querySelectorAll('[data-pick]')) {
      const field = el(btn.dataset.pick);
      btn.onclick = () => { if (input.allowed(grant, btn.dataset.source)) field.click(); };
      field.onchange = safe(async () => {
        const files = Array.from(field.files);
        field.value = '';
        if (files.length) await scan(btn.dataset.source, files);
      });
    }
    const drop = el('odDrop');
    drop.ondragover = e => { e.preventDefault(); drop.classList.add('is-drag'); };
    drop.ondragleave = () => drop.classList.remove('is-drag');
    drop.ondrop = safe(async e => {
      e.preventDefault(); drop.classList.remove('is-drag');
      const files = Array.from(e.dataTransfer.files);
      if (!files.length) return;
      const sources = new Set(files.map(fileSource));
      if (sources.size !== 1) throw Error('请按来源分批拖入截图、文件或邮件。');
      await scan(fileSource(files[0]), files);
    });
    el('odView').onclick = () => { table = !table; renderRows(); };
    el('odRefresh').onclick = safe(refresh);
    el('odFilter').onchange = () => { selected.clear(); limit = 36; renderRows(); };
    cards.onclick = safe(handleCard);
    cards.onchange = e => {
      if (!e.target.matches('[data-select]')) return;
      const id = e.target.closest('[data-id]').dataset.id;
      if (e.target.checked) selected.add(id); else selected.delete(id);
      updateSelection();
    };
    let gesture;
    cards.addEventListener('touchstart', e => {
      const row = e.target.closest('[data-id]');
      gesture = row && e.touches.length === 1 && !e.target.closest('button,label,input') ?
        { id: row.dataset.id, x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
    }, { passive: true });
    cards.addEventListener('touchcancel', () => { gesture = null; });
    cards.addEventListener('touchend', safe(async e => {
      if (!gesture) return;
      const { id, x, y } = gesture; gesture = null;
      const dx = e.changedTouches[0].clientX - x;
      if (Math.abs(dx) < 90 || Math.abs(e.changedTouches[0].clientY - y) > 32) return;
      if (rows.find(r => r.id === id)?.stage === 'pending') await action(dx > 0 ? 'confirm' : 'ignore', [id]);
    }), { passive: true });
    el('odAll').onchange = e => {
      selected.clear();
      if (e.target.checked) for (const r of visibleRows) {
        if (r.stage === 'pending' && !r.duplicate && r.score >= data.medium && selected.size < 100) selected.add(r.id);
      }
      renderRows();
    };
    el('odConfirm').onclick = safe(() => action('confirm', [...selected]));
    el('odIgnore').onclick = safe(() => action('ignore', [...selected]));
    el('odProduct').onchange = () => {
      const chosen = data.catalog.find(item => item.id === el('odProduct').value);
      if (!chosen) return;
      for (const k of ['name','grade','scale','series']) edit.elements[k].value = chosen[k];
      edit.elements.clear.checked = false;
      edit.elements.cover.value = '';
    };
    for (const field of ['name','grade','scale']) edit.elements[field].oninput = () => { el('odProduct').value = ''; };
    edit.onsubmit = saveEdit;
    el('orderEdit').addEventListener('close', () => edit.reset());
    hub.addEventListener('close', () => {
      if (!active?.automatic) stop();
      clearView();
      el('odNotice').textContent = '';
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && active?.automatic) stop();
      if (!document.hidden) safe(scheduled)();
    });
    window.addEventListener('pagehide', () => { stop(); clearView(); });
  }
  async function start(bridge) {
    app = bridge;
    if (!bound) bind();
    clearInterval(timer); clearInterval(polling);
    timer = setInterval(safe(scheduled), 60000);
    polling = setInterval(async () => {
      if (!hub.open || document.hidden || writing || active || el('orderEdit').open || consent.open) return;
      try {
        const result = await api('list');
        if (!hub.open || writing || active) return;
        const changed = JSON.stringify(rows) !== JSON.stringify(result.rows) || grant?.id !== result.grant?.id || grant?.paused !== result.grant?.paused;
        accept(result);
        if (changed) { selected.clear(); render(); }
      } catch (error) {
        if (error.status === 403 || error.status === 401) { stop(); clearView(); app.closeDialog(hub); }
      }
    }, 20000);
    try { accept(await api('status')); await scheduled(); }
    catch { /* A missing service or revoked grant never opens consent automatically. */ }
  }
  window.OrderCenter = { start, open: safe(open), privacy, stop,
    classic: file => scan('images', [file], { classic: true }) };
})();
