(() => {
  'use strict';

  const state = {
    configured: false,
    profile: null,
    overview: null,
    users: [],
    posts: [],
    pendingKits: [],
    people: [],
    activeView: 'overview',
    userSearch: '',
    toastTimer: null,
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
    if (text.startsWith('/covers/') || text.startsWith('/assets/')) return text;
    return '';
  }

  function initials(name) {
    const first = Array.from(String(name || '').trim())[0] || '?';
    return escapeHTML(first.toUpperCase());
  }

  function avatarMarkup(user) {
    const image = safeImage(user && user.avatar);
    return `<span class="admin-avatar">${image
      ? `<img src="${escapeHTML(image)}" alt="">`
      : initials(user && user.username)}</span>`;
  }

  function formatTime(value) {
    const time = Date.parse(String(value || ''));
    if (Number.isNaN(time)) return '—';
    return new Date(time).toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function formatMoney(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return '—';
    return new Intl.NumberFormat('zh-CN', {
      style: 'currency',
      currency: 'CNY',
      maximumFractionDigits: 2,
    }).format(number);
  }

  function showToast(message, type = 'success') {
    const toast = el('adminToast');
    if (!toast) return;
    if (state.toastTimer) window.clearTimeout(state.toastTimer);
    toast.textContent = message;
    toast.hidden = false;
    toast.classList.toggle('is-error', type === 'error');
    state.toastTimer = window.setTimeout(() => {
      toast.hidden = true;
    }, 3600);
  }

  async function api(path, options = {}) {
    const response = await fetch(`/api/admin${path}`, {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...options,
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.error || data.message || `请求失败（${response.status}）`);
      error.status = response.status;
      throw error;
    }
    return data;
  }

  function setLoginError(message) {
    const error = el('loginError');
    error.textContent = message || '';
    error.hidden = !message;
  }

  function showLogin(message = '') {
    el('dashboardView').hidden = true;
    el('loginView').hidden = false;
    el('loginForm').hidden = !state.configured;
    el('loginSetup').hidden = state.configured;
    el('loginSetup').textContent = state.configured
      ? ''
      : '管理员尚未初始化。请在服务器项目目录运行：python3 admin_setup.py --data-dir data --username <账号> --password <密码>，然后刷新此页面。';
    setLoginError(message);
  }

  function updateHeader(profile) {
    const nickname = (profile && profile.nickname) || (profile && profile.username) || '管理员';
    el('adminWho').textContent = nickname;
    el('adminWho').title = profile ? `${profile.username} · ${profile.email || '无联系信息'}` : '';
  }

  function showDashboard(profile) {
    state.profile = profile || null;
    el('loginView').hidden = true;
    el('dashboardView').hidden = false;
    updateHeader(profile);
    loadOverview().catch(handleDashboardError);
  }

  function handleDashboardError(error) {
    if (error && error.status === 401) {
      state.configured = true;
      showLogin('管理员会话已过期，请重新登录。');
      return;
    }
    showToast(error.message || '数据加载失败', 'error');
  }

  async function loadOverview() {
    const data = await api('/overview');
    state.overview = data;
    state.profile = data.profile || state.profile;
    updateHeader(state.profile);
    loadMailSettings();
    loadSmsSettings();
    el('updatedAt').textContent = `UPDATED ${new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`;
    const metrics = [
      ['账户数', data.accounts, '已注册用户'],
      ['当前在线', data.online, '最近 75 秒内活跃'],
      ['模型档案', data.kitCount, `其中持有 ${data.ownedCount} 台`],
      ['已完成', data.completedCount, '全部账户合计'],
      ['累计投入', formatMoney(data.spend), '不含愿望清单'],
    ];
    el('metricGrid').innerHTML = metrics.map(([label, value, note]) => `
      <article class="metric-card">
        <small>${escapeHTML(label)}</small>
        <strong>${escapeHTML(value)}</strong>
        <span>${escapeHTML(note)}</span>
      </article>
    `).join('');
    el('overviewUsersBody').innerHTML = (data.users || []).slice(0, 6).map((user) => `
      <tr>
        <td><div class="admin-user-cell">${avatarMarkup(user)}<div><strong>${escapeHTML(user.username)}</strong><span>${escapeHTML(user.email || '无邮箱')}</span></div></div></td>
        <td class="admin-id">${escapeHTML(user.friendCode || '—')}</td>
        <td>${escapeHTML(user.ownedCount)} / ${escapeHTML(user.kitCount)}</td>
        <td>${escapeHTML(user.completedCount)}</td>
        <td>${statusBadges(user)}</td>
      </tr>
    `).join('');
    fillAnnouncement(data.announcement);
    fillProfile(data.profile);
  }

  function statusBadges(user) {
    const online = user.online
      ? '<span class="admin-badge is-online"><i class="admin-dot"></i>在线</span>'
      : '<span class="admin-badge">离线</span>';
    const disabled = user.disabled
      ? ' <span class="admin-badge is-banned">已封禁</span>'
      : '';
    return online + disabled;
  }

  async function loadUsers() {
    const data = await api('/users');
    state.users = data.users || [];
    renderUsers();
  }

  function renderUsers() {
    const query = state.userSearch.trim().toLowerCase();
    const users = state.users.filter((user) => {
      if (!query) return true;
      return [user.username, user.friendCode, user.email]
        .some((value) => String(value || '').toLowerCase().includes(query));
    });
    if (!users.length) {
      el('usersBody').innerHTML = '<tr><td colspan="7"><p class="social-empty">没有匹配的用户。</p></td></tr>';
      return;
    }
    el('usersBody').innerHTML = users.map((user) => `
      <tr>
        <td><div class="admin-user-cell">${avatarMarkup(user)}<div><strong>${escapeHTML(user.username)}</strong><span>${escapeHTML(user.friendCode || '—')}</span></div></div></td>
        <td class="admin-id">${escapeHTML(user.friendCode || '—')}</td>
        <td>${escapeHTML(user.email || '—')}</td>
        <td>${escapeHTML(user.ownedCount)} 持有 / ${escapeHTML(user.kitCount)} 档案</td>
        <td>${statusBadges(user)}</td>
        <td>${user.disabled
          ? `<span class="admin-badge is-banned" title="${escapeHTML(user.disabledReason || '')}">已封禁</span>`
          : '<span class="admin-badge">正常</span>'}</td>
        <td><div class="admin-user-actions"><button class="admin-btn admin-btn-sm ${user.disabled ? '' : 'admin-btn-danger'}" type="button" data-user-action="${user.disabled ? 'unban' : 'ban'}" data-user-id="${escapeHTML(user.id)}">${user.disabled ? '解封' : '封禁'}</button></div></td>
      </tr>
    `).join('');
  }

  async function setUserDisabled(userId, disabled, reason) {
    await api(`/users/${encodeURIComponent(userId)}/status`, {
      method: 'POST',
      body: { disabled, reason },
    });
    showToast(disabled ? '账户已封禁' : '账户已解封');
    await Promise.all([loadUsers(), loadOverview()]);
  }

  async function loadContent() {
    const [data, review] = await Promise.all([api('/posts'), api('/review')]);
    state.posts = data.posts || [];
    state.pendingKits = review.kits || [];
    const pendingPosts = state.posts.filter((post) => (post.reviewStatus || 'approved') === 'pending');
    const rejectedKits = state.pendingKits.filter((item) => (item.kit && item.kit.reviewStatus) === 'rejected').length;
    el('contentMeta').textContent = `待处理档案 ${state.pendingKits.length} 条（自动拒绝 ${rejectedKits}）· 待审动态 ${pendingPosts.length} 条 · 已隐藏 ${data.hidden || 0} 条`;
    el('pendingKitsCount').textContent = state.pendingKits.length ? `（${state.pendingKits.length}）` : '';
    el('pendingKitsList').innerHTML = state.pendingKits.length
      ? state.pendingKits.map((item) => {
        const kit = item.kit || {};
        const owner = item.owner || {};
        const cover = safeImage(kit.image);
        const photos = (kit.photos || []).map(safeImage).filter(Boolean);
        const rejected = (kit.reviewStatus || '') === 'rejected';
        return `<article class="moderation-card">
          <div class="moderation-head">
            <div class="moderation-author">
              <span class="admin-avatar">${initials(owner.username)}</span>
              <strong>${escapeHTML(owner.username || '未知用户')}</strong>
              <span>ID ${escapeHTML(owner.friendCode || '—')}</span>
              <time>${escapeHTML(formatTime(kit.submittedAt || kit.updatedAt || kit.createdAt))}</time>
            </div>
            ${rejected ? '<span class="admin-badge is-rejected">自动拒绝</span>' : '<span class="admin-badge is-pending">待审核</span>'}
          </div>
          <div class="moderation-body"><strong>${escapeHTML(kit.name || '未命名机体')}</strong> · ${escapeHTML(kit.grade || 'OTHER')} · ${escapeHTML(kit.scale || '无比例')}${kit.series ? ` · ${escapeHTML(kit.series)}` : ''}</div>
          ${kit.reviewReason ? `<div class="moderation-body">自动审核：${escapeHTML(kit.reviewReason)}</div>` : ''}
          ${kit.notes ? `<div class="moderation-body">${escapeHTML(kit.notes)}</div>` : ''}
          ${cover ? `<div class="moderation-images"><img src="${escapeHTML(cover)}" alt="模型封面" loading="lazy"></div>` : ''}
          ${photos.length ? `<div class="moderation-images">${photos.map((photo) => `<img src="${escapeHTML(photo)}" alt="模型照片" loading="lazy">`).join('')}</div>` : ''}
          <div class="moderation-foot">
            <span class="moderation-counts">图片 ${photos.length} 张</span>
            <span>
              <button class="admin-btn admin-btn-primary admin-btn-sm" type="button" data-review-type="kit" data-review-id="${escapeHTML(kit.id)}" data-review-owner="${escapeHTML(owner.id || item.userId || '')}" data-review-action="approve">${rejected ? '人工通过' : '通过'}</button>
              <button class="admin-btn admin-btn-ghost admin-btn-sm" type="button" data-review-type="kit" data-review-id="${escapeHTML(kit.id)}" data-review-owner="${escapeHTML(owner.id || item.userId || '')}" data-review-action="reject">驳回</button>
            </span>
          </div>
        </article>`;
      }).join('')
      : '<p class="admin-panel">暂时没有待处理的模型档案。</p>';
    if (!state.posts.length) {
      el('moderationList').innerHTML = '<p class="admin-panel">暂时没有模型圈动态。</p>';
      return;
    }
    el('moderationList').innerHTML = state.posts.map((post) => {
      const author = post.author || {};
      const images = (post.images || []).map(safeImage).filter(Boolean);
      const status = post.reviewStatus || 'approved';
      const reviewBadge = status === 'pending'
        ? '<span class="admin-badge is-pending">待审核</span>'
        : status === 'rejected'
          ? '<span class="admin-badge is-rejected">已驳回</span>'
          : post.hidden ? '<span class="admin-badge is-hidden">已隐藏</span>' : '';
      const reviewButtons = status === 'pending'
        ? `<button class="admin-btn admin-btn-primary admin-btn-sm" type="button" data-review-type="post" data-review-id="${escapeHTML(post.id)}" data-review-action="approve">通过</button>
           <button class="admin-btn admin-btn-ghost admin-btn-sm" type="button" data-review-type="post" data-review-id="${escapeHTML(post.id)}" data-review-action="reject">驳回</button>`
        : status === 'rejected'
          ? `<button class="admin-btn admin-btn-primary admin-btn-sm" type="button" data-review-type="post" data-review-id="${escapeHTML(post.id)}" data-review-action="approve">通过</button>
             <button class="admin-btn admin-btn-sm" type="button" data-post-action="${post.hidden ? 'show' : 'hide'}" data-post-id="${escapeHTML(post.id)}">${post.hidden ? '恢复显示' : '隐藏动态'}</button>`
          : `<button class="admin-btn admin-btn-sm" type="button" data-post-action="${post.hidden ? 'show' : 'hide'}" data-post-id="${escapeHTML(post.id)}">${post.hidden ? '恢复显示' : '隐藏动态'}</button>`;
      return `
        <article class="moderation-card ${post.hidden ? 'is-hidden' : ''}">
          <div class="moderation-head">
            <div class="moderation-author">
              <span class="admin-avatar">${initials(author.username)}</span>
              <strong>${escapeHTML(author.username || '未知用户')}</strong>
              <span>ID ${escapeHTML(author.friendCode || '—')}</span>
              <time>${escapeHTML(formatTime(post.createdAt))}</time>
            </div>
            <div>
              ${reviewBadge}
              ${reviewButtons}
            </div>
          </div>
          ${post.text ? `<div class="moderation-body">${escapeHTML(post.text)}</div>` : ''}
          ${post.reviewReason ? `<div class="moderation-body">自动审核：${escapeHTML(post.reviewReason)}</div>` : ''}
          ${images.length ? `<div class="moderation-images">${images.map((image) => `<img src="${escapeHTML(image)}" alt="动态图片" loading="lazy">`).join('')}</div>` : ''}
          <div class="moderation-foot"><span class="moderation-counts">赞 ${escapeHTML(post.likesCount || 0)} · 评论 ${escapeHTML((post.comments || []).length)}</span></div>
        </article>
      `;
    }).join('');
  }

  async function loadFeedback() {
    const [feedbackData, reportData] = await Promise.all([api('/feedback'), api('/reports')]);
    const feedback = feedbackData.feedback || [];
    const reports = reportData.reports || [];
    el('feedbackMeta').textContent = `反馈 ${feedback.length} 条 · 举报 ${reports.length} 条`;
    el('feedbackList').innerHTML = feedback.length
      ? feedback.map((item) => {
        const user = item.user || {};
        return `<article class="moderation-card">
          <div class="moderation-head">
            <div class="moderation-author">
              <span class="admin-avatar">${initials(user.username)}</span>
              <strong>${escapeHTML(user.username || '未知用户')}</strong>
              <span>${escapeHTML(item.category || '其他')}</span>
              <time>${escapeHTML(formatTime(item.createdAt))}</time>
            </div>
            <span class="admin-badge">${escapeHTML(item.status || 'open')}</span>
          </div>
          <div class="moderation-body">${escapeHTML(item.text || '')}</div>
          <div class="moderation-foot"><span>联系方式：${escapeHTML(item.contact || '未填写')}</span></div>
        </article>`;
      }).join('')
      : '<p class="admin-panel">暂时没有用户反馈。</p>';
    el('reportsList').innerHTML = reports.length
      ? reports.map((item) => {
        const reporter = item.reporter || {};
        const target = item.target || {};
        return `<article class="moderation-card">
          <div class="moderation-head">
            <div class="moderation-author">
              <span class="admin-avatar">${initials(reporter.username)}</span>
              <strong>${escapeHTML(reporter.username || '未知用户')}</strong>
              <span>举报 ${escapeHTML(target.username || item.targetId || '未知用户')}</span>
              <time>${escapeHTML(formatTime(item.createdAt))}</time>
            </div>
            <span class="admin-badge is-hidden">待处理</span>
          </div>
          <div class="moderation-body">${escapeHTML(item.reason || '')}</div>
        </article>`;
      }).join('')
      : '<p class="admin-panel">暂时没有举报。</p>';
  }

  async function setPostHidden(postId, hidden) {
    await api(`/posts/${encodeURIComponent(postId)}/visibility`, {
      method: 'POST',
      body: { hidden },
    });
    showToast(hidden ? '动态已隐藏' : '动态已恢复显示');
    await loadContent();
  }

  async function setContentReview(type, id, action, ownerId = '') {
    await api('/review', {
      method: 'POST',
      body: { type, id, ownerId, action },
    });
    showToast(action === 'approve' ? '已通过审核' : '已驳回');
    await loadContent();
  }

  async function loadPeopleAdmin() {
    const data = await api('/people');
    state.people = data.people || [];
    el('peopleMeta').textContent = `${state.people.length} 位成员`;
    el('peopleAdminList').innerHTML = state.people.map((person) => {
      const avatar = person.avatar ? escapeHTML(person.avatar) : '';
      const preview = avatar
        ? `<img src="${avatar}" alt="${escapeHTML(person.name)}头像">`
        : `<span>${escapeHTML((person.name || '?').slice(0, 1))}</span>`;
      return `<form class="people-admin-card" data-person-id="${escapeHTML(person.id)}">
        <div class="people-admin-head">
          <span class="people-admin-avatar" data-avatar-preview>${preview}</span>
          <div>
            <strong>${escapeHTML(person.name)}</strong>
            <span>${escapeHTML(person.id)}</span>
          </div>
        </div>
        <input type="hidden" name="avatar" value="${avatar}">
        <label class="admin-field" for="personName-${escapeHTML(person.id)}"><span>名称</span>
          <input id="personName-${escapeHTML(person.id)}" name="name" type="text" maxlength="50" value="${escapeHTML(person.name)}" required>
        </label>
        <label class="admin-field" for="personTitle-${escapeHTML(person.id)}"><span>身份标签</span>
          <input id="personTitle-${escapeHTML(person.id)}" name="title" type="text" maxlength="60" value="${escapeHTML(person.title || '胶圈人物')}">
        </label>
        <label class="admin-field" for="personBio-${escapeHTML(person.id)}"><span>简介</span>
          <textarea id="personBio-${escapeHTML(person.id)}" name="bio" rows="3" maxlength="500">${escapeHTML(person.bio || '')}</textarea>
        </label>
        <label class="admin-field" for="personTags-${escapeHTML(person.id)}"><span>标签（逗号分隔）</span>
          <input id="personTags-${escapeHTML(person.id)}" name="tags" type="text" maxlength="200" value="${escapeHTML((person.tags || []).join('，'))}" placeholder="KO 测评，国模锐评">
        </label>
        <label class="admin-field" for="personLink-${escapeHTML(person.id)}"><span>主页链接</span>
          <input id="personLink-${escapeHTML(person.id)}" name="link" type="url" maxlength="500" value="${escapeHTML(person.link || '')}" placeholder="https://">
        </label>
        <label class="admin-field" for="personLinks-${escapeHTML(person.id)}"><span>更多链接（每行：名称|URL）</span>
          <textarea id="personLinks-${escapeHTML(person.id)}" name="links" rows="3" maxlength="4000">${escapeHTML((person.links || []).map((item) => `${item.label || ''}|${item.url || ''}`).join('\n'))}</textarea>
        </label>
        <label class="admin-field" for="personDetail-${escapeHTML(person.id)}"><span>完整资料（可用“## 小标题”和“- 条目”）</span>
          <textarea id="personDetail-${escapeHTML(person.id)}" name="detail" rows="8" maxlength="12000">${escapeHTML(person.detail || '')}</textarea>
        </label>
        <label class="admin-field people-admin-file"><span>更换头像</span>
          <input type="file" accept="image/jpeg,image/png,image/webp" data-person-avatar-file>
        </label>
        <div class="form-actions"><button class="admin-btn admin-btn-primary" type="submit">保存人物资料</button></div>
      </form>`;
    }).join('') || '<p class="admin-panel">暂无胶圈人物。</p>';
  }

  function compressPeopleAvatar(file) {
    return new Promise((resolve, reject) => {
      if (!file || !file.type || !file.type.startsWith('image/')) {
        reject(new Error('请选择图片文件。'));
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const image = new Image();
        image.onload = () => {
          const size = 320;
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const context = canvas.getContext('2d');
          const scale = Math.max(size / image.width, size / image.height);
          const w = image.width * scale;
          const h = image.height * scale;
          context.drawImage(image, (size - w) / 2, (size - h) / 2, w, h);
          resolve(canvas.toDataURL('image/jpeg', 0.86));
        };
        image.onerror = () => reject(new Error('图片读取失败。'));
        image.src = reader.result;
      };
      reader.onerror = () => reject(new Error('图片读取失败。'));
      reader.readAsDataURL(file);
    });
  }

  async function handlePeopleFormSubmit(event) {
    event.preventDefault();
    const form = event.target;
    const personId = form.dataset.personId;
    const button = form.querySelector('button[type="submit"]');
    if (!personId || !button) return;
    button.disabled = true;
    try {
      await api(`/people/${encodeURIComponent(personId)}`, {
        method: 'PUT',
        body: {
          name: form.elements.name.value.trim(),
          title: form.elements.title.value.trim(),
          bio: form.elements.bio.value.trim(),
          tags: form.elements.tags.value.split(/[,，、\n]+/).map((tag) => tag.trim()).filter(Boolean),
          link: form.elements.link.value.trim(),
          links: form.elements.links.value.split(/\n+/).map((line) => {
            const [label, ...rest] = line.split('|');
            return { label: label.trim(), url: rest.join('|').trim() };
          }).filter((item) => item.label && item.url),
          detail: form.elements.detail.value.trim(),
          avatar: form.elements.avatar.value,
        },
      });
      showToast('胶圈人物资料已保存');
      await loadPeopleAdmin();
    } catch (error) {
      handleDashboardError(error);
    } finally {
      button.disabled = false;
    }
  }

  function setActiveView(view) {
    state.activeView = view;
    document.querySelectorAll('.admin-nav-btn').forEach((button) => {
      button.classList.toggle('is-active', button.dataset.view === view);
    });
    document.querySelectorAll('.admin-view').forEach((section) => {
      section.hidden = section.id !== `view-${view}`;
    });
    if (view === 'users') loadUsers().catch(handleDashboardError);
    if (view === 'content') loadContent().catch(handleDashboardError);
    if (view === 'people') loadPeopleAdmin().catch(handleDashboardError);
    if (view === 'feedback') loadFeedback().catch(handleDashboardError);
    if (view === 'announcement' && state.overview) fillAnnouncement(state.overview.announcement);
    if (view === 'settings' && state.profile) fillProfile(state.profile);
  }

  async function loadMailSettings() {
    try {
      const data = await api('/email');
      state.mail = data.mail;
      fillMailSettings(data.mail);
    } catch (error) {
      if (error.status !== 401) showMessage('mailError', error.message || '邮件设置加载失败。', true);
    }
  }

  function fillMailSettings(mail) {
    if (!mail) return;
    el('mailHost').value = mail.host || '';
    el('mailPort').value = mail.port || 465;
    el('mailUsername').value = mail.username || '';
    el('mailPassword').value = '';
    el('mailPassword').placeholder = mail.hasPassword ? '已有密码，留空保持不变' : '输入 SMTP 密码或授权码';
    el('mailSender').value = mail.sender || '';
    el('mailSsl').checked = Boolean(mail.ssl);
    const badge = el('mailState');
    badge.textContent = mail.configured ? '已配置' : '未配置';
    badge.classList.toggle('is-online', Boolean(mail.configured));
    if (!el('mailTestRecipient').value) {
      el('mailTestRecipient').value = (state.profile && state.profile.email) || '';
    }
  }

  async function handleMailSave(event) {
    event.preventDefault();
    hideMessage('mailError');
    hideMessage('mailSuccess');
    const host = el('mailHost').value.trim();
    const sender = el('mailSender').value.trim();
    if (!host || !sender) {
      showMessage('mailError', 'SMTP 服务器和发件人不能为空。', true);
      return;
    }
    el('mailSaveBtn').disabled = true;
    try {
      const payload = await api('/email', {
        method: 'PUT',
        body: {
          host,
          port: Number(el('mailPort').value),
          username: el('mailUsername').value.trim(),
          password: el('mailPassword').value,
          sender,
          ssl: el('mailSsl').checked,
        },
      });
      state.mail = payload.mail;
      fillMailSettings(payload.mail);
      showMessage('mailSuccess', 'SMTP 设置已保存。建议发送一封测试邮件确认。');
      showToast('邮件设置已保存');
      if (state.overview) state.overview.mailConfigured = payload.mail.configured;
    } catch (error) {
      showMessage('mailError', error.message || '邮件设置保存失败。', true);
    } finally {
      el('mailSaveBtn').disabled = false;
    }
  }

  async function handleMailTest() {
    hideMessage('mailError');
    hideMessage('mailSuccess');
    const recipient = el('mailTestRecipient').value.trim();
    if (!recipient) {
      showMessage('mailError', '请输入测试收件邮箱。', true);
      return;
    }
    el('mailTestBtn').disabled = true;
    el('mailTestBtn').textContent = '发送中…';
    try {
      const payload = await api('/email/test', {
        method: 'POST',
        body: { recipient },
      });
      showMessage('mailSuccess', payload.message || '测试邮件已发送。');
      showToast('测试邮件已发送');
    } catch (error) {
      showMessage('mailError', error.message || '测试邮件发送失败。', true);
    } finally {
      el('mailTestBtn').disabled = false;
      el('mailTestBtn').textContent = '发送测试邮件';
    }
  }

  async function loadSmsSettings() {
    try {
      const data = await api('/sms');
      state.sms = data.sms;
      fillSmsSettings(data.sms);
    } catch (error) {
      if (error.status !== 401) showMessage('smsError', error.message || '短信设置加载失败。', true);
    }
  }

  function fillSmsSettings(sms) {
    if (!sms) return;
    el('smsAccessKeyId').value = sms.accessKeyId || '';
    el('smsAccessKeySecret').value = '';
    el('smsAccessKeySecret').placeholder = sms.hasSecret ? '已有 Secret，留空保持不变' : '输入 AccessKey Secret';
    el('smsSignName').value = sms.signName || '';
    el('smsTemplateCode').value = sms.templateCode || '';
    el('smsRegionId').value = sms.regionId || 'cn-hangzhou';
    const badge = el('smsState');
    badge.textContent = sms.configured ? '已配置' : '未配置';
    badge.classList.toggle('is-online', Boolean(sms.configured));
  }

  async function handleSmsSave(event) {
    event.preventDefault();
    hideMessage('smsError');
    hideMessage('smsSuccess');
    el('smsSaveBtn').disabled = true;
    try {
      const payload = await api('/sms', {
        method: 'PUT',
        body: {
          accessKeyId: el('smsAccessKeyId').value.trim(),
          accessKeySecret: el('smsAccessKeySecret').value,
          signName: el('smsSignName').value.trim(),
          templateCode: el('smsTemplateCode').value.trim(),
          regionId: el('smsRegionId').value.trim() || 'cn-hangzhou',
        },
      });
      state.sms = payload.sms;
      fillSmsSettings(payload.sms);
      showMessage('smsSuccess', '短信设置已保存。建议发送一条测试短信确认。');
      showToast('短信设置已保存');
    } catch (error) {
      showMessage('smsError', error.message || '短信设置保存失败。', true);
    } finally {
      el('smsSaveBtn').disabled = false;
    }
  }

  async function handleSmsTest() {
    hideMessage('smsError');
    hideMessage('smsSuccess');
    const phone = el('smsTestPhone').value.trim();
    if (!/^1[3-9]\d{9}$/.test(phone)) {
      showMessage('smsError', '请输入有效的中国大陆手机号。', true);
      return;
    }
    el('smsTestBtn').disabled = true;
    el('smsTestBtn').textContent = '发送中…';
    try {
      const payload = await api('/sms/test', {
        method: 'POST',
        body: { phone },
      });
      showMessage('smsSuccess', payload.message || '测试短信已发送。');
      showToast('测试短信已发送');
    } catch (error) {
      showMessage('smsError', error.message || '测试短信发送失败。', true);
    } finally {
      el('smsTestBtn').disabled = false;
      el('smsTestBtn').textContent = '发送测试短信';
    }
  }

  function fillAnnouncement(announcement) {
    if (!announcement) return;
    el('announcementEnabled').checked = announcement.enabled !== false;
    el('announcementText').value = announcement.text || '';
    el('announcementDuration').value = announcement.duration || 5;
  }

  function fillProfile(profile) {
    if (!profile) return;
    el('adminNickname').value = profile.nickname || '';
    el('adminEmail').value = profile.email || '';
  }

  async function refreshCurrentView() {
    try {
      if (state.activeView === 'overview' || state.activeView === 'announcement') await loadOverview();
      if (state.activeView === 'users') await loadUsers();
      if (state.activeView === 'content') await loadContent();
      if (state.activeView === 'people') await loadPeopleAdmin();
      showToast('数据已刷新');
    } catch (error) {
      handleDashboardError(error);
    }
  }

  async function handleLogin(event) {
    event.preventDefault();
    setLoginError('');
    const username = el('adminUsername').value.trim();
    const password = el('adminPassword').value;
    if (!username || !password) {
      setLoginError('请输入管理员账号和密码。');
      return;
    }
    el('loginBtn').disabled = true;
    el('loginBtn').textContent = '验证中…';
    try {
      const data = await api('/login', { method: 'POST', body: { username, password } });
      showDashboard(data.profile || { username: data.username });
    } catch (error) {
      setLoginError(error.message || '登录失败。');
    } finally {
      el('loginBtn').disabled = false;
      el('loginBtn').textContent = '进入后台';
    }
  }

  async function handleLogout() {
    try {
      await api('/logout', { method: 'POST', body: {} });
    } catch (error) {
      // Cookie is cleared even if the response was interrupted.
    }
    state.profile = null;
    state.overview = null;
    state.users = [];
    state.posts = [];
    el('loginPassword').value = '';
    el('loginView').hidden = false;
    el('dashboardView').hidden = true;
    showLogin();
  }

  async function handleProfileSave(event) {
    event.preventDefault();
    const nickname = el('adminNickname').value.trim();
    const email = el('adminEmail').value.trim();
    hideMessage('profileError');
    hideMessage('profileSuccess');
    if (!nickname) {
      showMessage('profileError', '管理员昵称不能为空。', true);
      return;
    }
    el('profileSaveBtn').disabled = true;
    try {
      const data = await api('/profile', { method: 'PUT', body: { nickname, email } });
      state.profile = data.profile;
      updateHeader(data.profile);
      showMessage('profileSuccess', '管理员资料已保存。');
      showToast('管理员资料已更新');
    } catch (error) {
      showMessage('profileError', error.message || '保存失败。', true);
    } finally {
      el('profileSaveBtn').disabled = false;
    }
  }

  async function handlePasswordSave(event) {
    event.preventDefault();
    const currentPassword = el('adminCurrentPassword').value;
    const newPassword = el('adminNewPassword').value;
    const confirmPassword = el('adminConfirmPassword').value;
    hideMessage('passwordError');
    hideMessage('passwordSuccess');
    if (!currentPassword || newPassword.length < 10) {
      showMessage('passwordError', '请输入当前密码，且新密码至少 10 位。', true);
      return;
    }
    if (newPassword !== confirmPassword) {
      showMessage('passwordError', '两次输入的新密码不一致。', true);
      return;
    }
    el('passwordSaveBtn').disabled = true;
    try {
      await api('/password', { method: 'POST', body: { currentPassword, newPassword } });
      el('adminCurrentPassword').value = '';
      el('adminNewPassword').value = '';
      el('adminConfirmPassword').value = '';
      showMessage('passwordSuccess', '管理员密码已更新。');
      showToast('管理员密码已更新');
    } catch (error) {
      showMessage('passwordError', error.message || '密码修改失败。', true);
    } finally {
      el('passwordSaveBtn').disabled = false;
    }
  }

  async function handleAnnouncementSave(event) {
    event.preventDefault();
    hideMessage('announcementError');
    hideMessage('announcementSuccess');
    const text = el('announcementText').value.trim();
    const duration = Number(el('announcementDuration').value);
    if (!text) {
      showMessage('announcementError', '公告内容不能为空。', true);
      return;
    }
    if (!Number.isInteger(duration) || duration < 3 || duration > 30) {
      showMessage('announcementError', '自动关闭时长必须是 3–30 秒的整数。', true);
      return;
    }
    el('announcementSaveBtn').disabled = true;
    try {
      const data = await api('/announcement', {
        method: 'PUT',
        body: { enabled: el('announcementEnabled').checked, text, duration },
      });
      if (state.overview) state.overview.announcement = data.announcement;
      showMessage('announcementSuccess', '公告已保存，下次进入网站时生效。');
      showToast('公告已保存');
    } catch (error) {
      showMessage('announcementError', error.message || '公告保存失败。', true);
    } finally {
      el('announcementSaveBtn').disabled = false;
    }
  }

  function showMessage(id, message, isError = false) {
    const node = el(id);
    if (!node) return;
    node.textContent = message;
    node.hidden = false;
    node.classList.toggle('admin-error', isError);
    node.classList.toggle('admin-success', !isError);
  }

  function hideMessage(id) {
    const node = el(id);
    if (!node) return;
    node.hidden = true;
    node.textContent = '';
  }

  function bindEvents() {
    el('loginForm').addEventListener('submit', handleLogin);
    el('logoutBtn').addEventListener('click', handleLogout);
    el('refreshBtn').addEventListener('click', refreshCurrentView);
    el('userSearch').addEventListener('input', () => {
      state.userSearch = el('userSearch').value;
      renderUsers();
    });
    el('usersBody').addEventListener('click', async (event) => {
      const button = event.target.closest('[data-user-action]');
      if (!button) return;
      const userId = button.dataset.userId;
      const action = button.dataset.userAction;
      const user = state.users.find((item) => item.id === userId);
      if (!user) return;
      const disabling = action === 'ban';
      if (disabling && !window.confirm(`确定封禁「${user.username}」吗？封禁后该账户会立刻失去访问权限。`)) return;
      let reason = '';
      if (disabling) {
        const answer = window.prompt('封禁原因（可选，管理员可见）', user.disabledReason || '');
        if (answer === null) return;
        reason = answer;
      }
      button.disabled = true;
      try {
        await setUserDisabled(userId, disabling, reason);
      } catch (error) {
        handleDashboardError(error);
      } finally {
        button.disabled = false;
      }
    });
    document.querySelectorAll('.admin-nav-btn').forEach((button) => {
      button.addEventListener('click', () => setActiveView(button.dataset.view));
    });
    document.querySelectorAll('[data-view]').forEach((button) => {
      if (!button.classList.contains('admin-nav-btn')) {
        button.addEventListener('click', () => setActiveView(button.dataset.view));
      }
    });
    const handleReviewClick = async (event) => {
      const button = event.target.closest('[data-review-action]');
      if (!button) return;
      button.disabled = true;
      try {
        await setContentReview(
          button.dataset.reviewType,
          button.dataset.reviewId,
          button.dataset.reviewAction,
          button.dataset.reviewOwner || '',
        );
      } catch (error) {
        handleDashboardError(error);
      } finally {
        button.disabled = false;
      }
    };
    el('pendingKitsList').addEventListener('click', handleReviewClick);
    el('moderationList').addEventListener('click', async (event) => {
      if (event.target.closest('[data-review-action]')) {
        await handleReviewClick(event);
        return;
      }
      const button = event.target.closest('[data-post-action]');
      if (!button) return;
      button.disabled = true;
      try {
        await setPostHidden(button.dataset.postId, button.dataset.postAction === 'hide');
      } catch (error) {
        handleDashboardError(error);
      } finally {
        button.disabled = false;
      }
    });
    el('peopleAdminList').addEventListener('submit', handlePeopleFormSubmit);
    el('peopleAdminList').addEventListener('change', async (event) => {
      const input = event.target.closest('[data-person-avatar-file]');
      if (!input || !input.files || !input.files[0]) return;
      const form = input.closest('form');
      try {
        const avatar = await compressPeopleAvatar(input.files[0]);
        form.elements.avatar.value = avatar;
        const preview = form.querySelector('[data-avatar-preview]');
        if (preview) preview.innerHTML = `<img src="${avatar}" alt="新头像预览">`;
        showToast('头像已就绪，点击保存人物资料后生效');
      } catch (error) {
        handleDashboardError(error);
      }
    });
    el('adminProfileForm').addEventListener('submit', handleProfileSave);
    el('adminPasswordForm').addEventListener('submit', handlePasswordSave);
    el('announcementForm').addEventListener('submit', handleAnnouncementSave);
    el('mailSettingsForm').addEventListener('submit', handleMailSave);
    el('mailTestBtn').addEventListener('click', handleMailTest);
    el('smsSettingsForm').addEventListener('submit', handleSmsSave);
    el('smsTestBtn').addEventListener('click', handleSmsTest);
  }

  async function boot() {
    bindEvents();
    try {
      const response = await fetch('/api/admin/status', {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      const data = await response.json();
      state.configured = Boolean(data.configured);
      if (!state.configured) {
        showLogin();
        return;
      }
      if (data.authenticated) {
        showDashboard(data.profile);
      } else {
        showLogin();
      }
    } catch (error) {
      state.configured = true;
      showLogin('管理后台暂时无法连接，请稍后刷新。');
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
