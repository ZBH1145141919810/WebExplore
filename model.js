(() => {
  'use strict';

  const GRADES = {
    HG: { label: 'HG', name: 'High Grade', color: '#3d6d9e' },
    RG: { label: 'RG', name: 'Real Grade', color: '#b34f3f' },
    MG: { label: 'MG', name: 'Master Grade', color: '#a8792f' },
    PG: { label: 'PG', name: 'Perfect Grade', color: '#735a93' },
    MEGA: { label: 'MEGA', name: 'Mega Size', color: '#2f7f61' },
    EG: { label: 'EG', name: 'Entry Grade', color: '#4f7d8c' },
    SD: { label: 'SD', name: 'Super Deformed', color: '#a45d7a' },
    OTHER: { label: '其他', name: 'Other', color: '#8a8a8a' },
  };

  const STATUS = {
    completed: { label: '已完成', color: '#2f7f61' },
    building: { label: '制作中', color: '#a8792f' },
    backlog: { label: '待开工', color: '#3d6d9e' },
    wishlist: { label: '愿望清单', color: '#735a93' },
  };

  const state = {
    kit: null,
    kits: [],
    photos: [],
    photoIndex: 0,
  };

  const el = (id) => document.getElementById(id);

  function escapeHTML(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (character) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    })[character]);
  }

  function safeImage(value) {
    const text = String(value || '').trim();
    if (/^data:image\/(?:png|jpe?g|webp|gif);base64,/i.test(text)) return text;
    if (/^https?:\/\//i.test(text)) return text;
    if (/^\/covers\/[a-zA-Z0-9._-]+\.(?:png|jpe?g|webp)$/i.test(text)) return text;
    return '';
  }

  function formatDate(value) {
    const match = String(value || '').match(/(20\d{2})\D(\d{1,2})\D(\d{1,2})/);
    if (!match) return '未记录';
    return `${match[1]}.${String(match[2]).padStart(2, '0')}.${String(match[3]).padStart(2, '0')}`;
  }

  function formatDateTime(value) {
    const time = Date.parse(String(value || ''));
    if (Number.isNaN(time)) return '未记录';
    return new Date(time).toLocaleString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function formatMoney(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return '未记录';
    return new Intl.NumberFormat('zh-CN', {
      style: 'currency',
      currency: 'CNY',
      maximumFractionDigits: 2,
    }).format(number);
  }

  function hashString(value) {
    let hash = 2166136261;
    const text = String(value || '');
    for (let index = 0; index < text.length; index += 1) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  }

  function serialFor(kit) {
    return String((hashString(`${kit.id || ''}|${kit.name || ''}`) % 900) + 100);
  }

  function starsMarkup(rating) {
    const rounded = Math.max(0, Math.min(5, Math.round(Number(rating) || 0)));
    const stars = Array.from({ length: 5 }, (_, index) => (
      `<i class="${index < rounded ? 'on' : ''}">★</i>`
    )).join('');
    return `<span class="model-stars" role="img" aria-label="${rounded} 星，共 5 星">${stars}</span>`;
  }

  function avatarMarkup(user) {
    const safe = safeImage(user && user.avatar);
    const initial = escapeHTML(Array.from(String((user && user.username) || 'P'))[0].toUpperCase());
    return `<span class="model-user-avatar">${safe
      ? `<img src="${escapeHTML(safe)}" alt="">`
      : initial}</span><span>${escapeHTML((user && user.username) || '')}</span>`;
  }

  function parseKitId() {
    const match = window.location.pathname.match(/^\/model\/([^/]+)\/?$/);
    if (match) return decodeURIComponent(match[1]);
    return new URLSearchParams(window.location.search).get('id') || '';
  }

  function redirectToLogin() {
    const target = window.location.pathname;
    window.location.replace(`/?returnTo=${encodeURIComponent(target)}`);
  }

  async function getJSON(url) {
    const response = await fetch(url, {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.error || data.message || `请求失败（${response.status}）`);
      error.status = response.status;
      throw error;
    }
    return data;
  }

  function showError(message) {
    el('modelLoading').hidden = true;
    el('modelContent').hidden = true;
    el('modelError').hidden = false;
    el('modelErrorText').textContent = message;
  }

  function renderUser(user) {
    if (!user) return;
    el('modelUser').innerHTML = avatarMarkup(user);
  }

  function renderHero(kit, index, total) {
    const meta = GRADES[kit.grade] || GRADES.OTHER;
    const status = STATUS[kit.status] || STATUS.backlog;
    const image = safeImage(kit.image);
    const cover = image
      ? `<img class="model-cover-image" src="${escapeHTML(image)}" alt="${escapeHTML(kit.name)} 封面" decoding="async">`
      : `<div class="model-cover-placeholder" role="img" aria-label="未录入封面，请录入图片">
          <svg viewBox="0 0 32 32" fill="none" aria-hidden="true"><rect x="3.5" y="5.5" width="25" height="21" rx="3" stroke="currentColor" stroke-width="1.4"/><circle cx="11" cy="12.5" r="2.5" stroke="currentColor" stroke-width="1.3"/><path d="m6.5 23 6.2-6.2 4.5 4.5 3.2-3.2 5.1 5.1" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
          <strong>请录入图片</strong>
          <small>ADD COVER IMAGE</small>
        </div>`;
    const rating = Number(kit.rating) || 0;
    const progress = Array.isArray(kit.progress) ? kit.progress : [];
    el('modelHero').innerHTML = `
      <div class="model-hero">
        <div class="model-cover-card">
          ${cover}
          <div class="model-cover-overlay"><span>MODEL ARCHIVE / UNIT FILE</span><span>NO. ${serialFor(kit)}</span></div>
          <span class="model-cover-watermark">HANGAR / ${escapeHTML(kit.scale || 'NO SCALE')}</span>
          <div class="model-cover-bottom">
            <div><span>GRADE</span><strong>${escapeHTML(meta.label)} · ${escapeHTML(meta.name)}</strong></div>
            <span>${escapeHTML(kit.scale || '无比例')}</span>
          </div>
        </div>
        <div class="model-info-card">
          <div class="model-badge-row">
            <span class="model-grade" style="--grade-color:${meta.color}">${escapeHTML(meta.label)}</span>
            <span class="model-status" style="--status-color:${status.color}">${escapeHTML(status.label)}</span>
            <span class="model-kicker" style="margin-left:auto">UNIT / ${serialFor(kit)}</span>
          </div>
          <h1>${escapeHTML(kit.name)}</h1>
          <p class="model-series">${escapeHTML(kit.series || '作品出处未记录')}</p>
          <div class="model-rating">${starsMarkup(rating)}<span>${rating > 0 ? `${rating.toFixed(1)} / 5` : '尚未评分'}</span></div>
          <div class="model-actions">
            <a class="model-btn model-btn-primary" href="/">← 返回机库</a>
            <a class="model-btn" href="/?edit=${encodeURIComponent(kit.id)}">编辑档案</a>
            ${kit.status === 'wishlist' ? '<span class="model-btn" style="cursor:default;color:#735a93">愿望清单</span>' : ''}
          </div>
          <div class="model-divider"></div>
          <div class="model-specs">
            <div class="model-spec"><span>GRADE / 级别</span><strong>${escapeHTML(meta.label)} · ${escapeHTML(meta.name)}</strong></div>
            <div class="model-spec"><span>SCALE / 比例</span><strong>${escapeHTML(kit.scale || '未记录')}</strong></div>
            <div class="model-spec"><span>PURCHASE / 购入日期</span><strong>${formatDate(kit.purchaseDate)}</strong></div>
            <div class="model-spec"><span>BUILD / 完成日期</span><strong>${formatDate(kit.buildDate)}</strong></div>
            <div class="model-spec"><span>PRICE / 入手价</span><strong class="is-price">${kit.price === null || kit.price === undefined ? '未记录' : formatMoney(kit.price)}</strong></div>
            <div class="model-spec"><span>CHANNEL / 购买渠道</span><strong>${escapeHTML(kit.channel || '未记录')}</strong></div>
          </div>
          <div class="model-progress">
            <div class="model-progress-head"><span>PROGRESS / 制作进度</span><b>${progress.length ? `${progress.length} / 6` : '未记录'}</b></div>
            <div class="progress-steps">${['素组', '打磨', '喷涂', '渗线', '水贴', '消光'].map((stage) => `<span class="progress-step${progress.includes(stage) ? ' is-done' : ''}">${stage}</span>`).join('')}</div>
          </div>
          <div class="model-file-meta">
            <span>档案位置 <b>第 ${index + 1} / ${total} 台</b></span>
            <span>收录时间 <b>${formatDateTime(kit.createdAt)}</b></span>
            <span>最近更新 <b>${formatDateTime(kit.updatedAt || kit.createdAt)}</b></span>
          </div>
        </div>
      </div>
    `;
  }

  function renderNotes(kit) {
    el('modelNotes').innerHTML = `
      <section class="model-section">
        <div class="model-section-head">
          <div><p class="model-kicker">NOTES / 制作手记</p><h2>关于这台机体</h2></div>
          <span>${kit.notes ? `${String(kit.notes).length} 字` : 'EMPTY'}</span>
        </div>
        <p class="model-notes-text ${kit.notes ? '' : 'is-empty'}">${kit.notes ? escapeHTML(kit.notes) : '还没有留下制作笔记。'}</p>
      </section>
    `;
  }

  function renderPhotos(kit) {
    const photos = (Array.isArray(kit.photos) ? kit.photos : []).map(safeImage).filter(Boolean);
    state.photos = photos;
    if (!photos.length) {
      el('modelPhotos').innerHTML = `
        <section class="model-section">
          <div class="model-section-head"><div><p class="model-kicker">PHOTOS / 模型照片</p><h2>机库留影</h2></div><span>0 张</span></div>
          <p class="model-notes-text is-empty">这台机体还没有上传照片。返回档案编辑后可以添加最多 6 张。</p>
        </section>
      `;
      return;
    }
    el('modelPhotos').innerHTML = `
      <section class="model-section">
        <div class="model-section-head"><div><p class="model-kicker">PHOTOS / 模型照片</p><h2>机库留影</h2></div><span>${photos.length} 张 · 点击查看</span></div>
        <div class="model-photo-grid">
          ${photos.map((photo, index) => `<button class="model-photo" type="button" data-photo-index="${index}" aria-label="查看第 ${index + 1} 张照片"><img src="${escapeHTML(photo)}" alt="模型照片 ${index + 1}" loading="lazy"></button>`).join('')}
        </div>
      </section>
    `;
  }

  function renderRelated(kit) {
    const related = state.kits.filter((item) => item.id !== kit.id && item.series && item.series === kit.series).slice(0, 3);
    if (!related.length) {
      el('modelRelated').innerHTML = '';
      return;
    }
    el('modelRelated').innerHTML = `
      <section class="model-section">
        <div class="model-section-head"><div><p class="model-kicker">SERIES / 同系列</p><h2>同一作品的其他机体</h2></div><span>${escapeHTML(kit.series)}</span></div>
        <div class="model-related-grid">
          ${related.map((item) => {
            const image = safeImage(item.image);
            const meta = GRADES[item.grade] || GRADES.OTHER;
            return `<a class="model-related-card" href="/model/${encodeURIComponent(item.id)}">
              <span class="model-related-art" style="--related-color:${meta.color}">${image ? `<img src="${escapeHTML(image)}" alt="">` : escapeHTML(meta.label)}</span>
              <span class="model-related-copy"><strong>${escapeHTML(item.name)}</strong><span>${escapeHTML(meta.label)} · ${escapeHTML(item.scale || '无比例')}</span></span>
            </a>`;
          }).join('')}
        </div>
      </section>
    `;
  }

  function renderPager(kit) {
    const index = state.kits.findIndex((item) => item.id === kit.id);
    const previous = index > 0 ? state.kits[index - 1] : null;
    const next = index >= 0 && index < state.kits.length - 1 ? state.kits[index + 1] : null;
    if (!previous && !next) {
      el('modelPager').hidden = true;
      return;
    }
    el('modelPager').hidden = false;
    el('modelPager').innerHTML = `
      ${previous ? `<a href="/model/${encodeURIComponent(previous.id)}"><span>PREVIOUS / 上一台</span><strong>← ${escapeHTML(previous.name)}</strong></a>` : '<span></span>'}
      ${next ? `<a class="is-next" href="/model/${encodeURIComponent(next.id)}"><span>NEXT / 下一台</span><strong>${escapeHTML(next.name)} →</strong></a>` : '<span></span>'}
    `;
  }

  function renderModel(kit, index, total) {
    renderHero(kit, index, total);
    renderNotes(kit);
    renderPhotos(kit);
    renderRelated(kit);
    renderPager(kit);
    el('modelCrumb').textContent = kit.name;
    el('modelContent').hidden = false;
    el('modelLoading').hidden = true;
    document.title = `${kit.name} · 模型档案库`;
  }

  function openPhotoViewer(index) {
    if (!state.photos.length) return;
    state.photoIndex = Math.max(0, Math.min(state.photos.length - 1, Number(index) || 0));
    el('photoViewer').hidden = false;
    document.body.style.overflow = 'hidden';
    paintPhotoViewer();
  }

  function paintPhotoViewer() {
    el('photoViewerImage').src = state.photos[state.photoIndex];
    el('photoViewerCounter').textContent = `${state.photoIndex + 1} / ${state.photos.length}`;
    el('photoViewerPrev').disabled = state.photos.length <= 1;
    el('photoViewerNext').disabled = state.photos.length <= 1;
  }

  function closePhotoViewer() {
    el('photoViewer').hidden = true;
    document.body.style.overflow = '';
  }

  function stepPhoto(direction) {
    if (state.photos.length <= 1) return;
    state.photoIndex = (state.photoIndex + direction + state.photos.length) % state.photos.length;
    paintPhotoViewer();
  }

  function bindViewer() {
    document.addEventListener('click', (event) => {
      const trigger = event.target.closest('[data-photo-index]');
      if (trigger) openPhotoViewer(trigger.dataset.photoIndex);
    });
    el('photoViewerClose').addEventListener('click', closePhotoViewer);
    el('photoViewerPrev').addEventListener('click', () => stepPhoto(-1));
    el('photoViewerNext').addEventListener('click', () => stepPhoto(1));
    el('photoViewer').addEventListener('click', (event) => {
      if (event.target === el('photoViewer')) closePhotoViewer();
    });
    document.addEventListener('keydown', (event) => {
      if (el('photoViewer').hidden) return;
      if (event.key === 'Escape') closePhotoViewer();
      if (event.key === 'ArrowLeft') stepPhoto(-1);
      if (event.key === 'ArrowRight') stepPhoto(1);
    });
  }

  async function boot() {
    const kitId = parseKitId();
    if (!kitId) {
      showError('链接中没有机体编号，请从机库重新进入。');
      return;
    }
    bindViewer();
    try {
      const auth = await getJSON('/api/auth/status');
      if (!auth.authenticated) {
        redirectToLogin();
        return;
      }
      renderUser(auth.user);
      const archive = await getJSON('/api/archive');
      state.kits = Array.isArray(archive.kits) ? archive.kits : [];
      const kit = state.kits.find((item) => item.id === kitId);
      if (!kit) {
        showError('这台机体可能已被删除，或者不属于当前账户。');
        return;
      }
      state.kit = kit;
      renderModel(kit, state.kits.indexOf(kit), state.kits.length);
    } catch (error) {
      if (error.status === 401) {
        redirectToLogin();
        return;
      }
      showError(error.message || '档案加载失败，请稍后重试。');
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

  document.addEventListener('load', (event) => {
    const target = event.target;
    if (!target || !target.classList || !target.classList.contains('model-cover-image')) return;
    if (!target.naturalWidth || !target.naturalHeight) return;
    const card = target.closest('.model-cover-card');
    if (!card) return;
    const portrait = target.naturalHeight > target.naturalWidth * 1.08;
    card.classList.toggle('is-portrait-cover', portrait);
    if (portrait) {
      const source = (target.currentSrc || target.src || '').replace(/"/g, '\\"');
      card.style.setProperty('--cover-src', `url("${source}")`);
    } else {
      card.style.removeProperty('--cover-src');
    }
  }, true);

  if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => {});
  }
})();
