/* =========================================================
   MODEL ARCHIVE
   A local-first collection log. No framework, no network calls.
   ========================================================= */
(() => {
  'use strict';

  const STORAGE_KEY = 'gunpla.archive.v1';
  const DATA_VERSION = 1;
  const MAX_NOTES = 240;
  const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
  const MAX_IMPORT_FILE_BYTES = 64 * 1024 * 1024;
  const MAX_IMPORT_CHUNK_BYTES = 4 * 1024 * 1024;
  const API_ARCHIVE = '/api/archive';
  const API_ARCHIVE_REVISION = '/api/archive/revision';
  const API_KITS = '/api/kits';
  const API_AUTH_STATUS = '/api/auth/status';
  const API_BOOTSTRAP = '/api/bootstrap';
  const API_PEOPLE = '/api/people';
  const peopleProfileCache = new Map();
  const quickSaving = new Set();
  const API_AUTH_REGISTER = '/api/auth/register';
  const API_AUTH_LOGIN = '/api/auth/login';
  const API_AUTH_LOGOUT = '/api/auth/logout';
  const API_AUTH_AVATAR = '/api/auth/avatar';
  const API_AUTH_PASSWORD = '/api/auth/password';
  const API_AUTH_ACCOUNT = '/api/auth/account';
  const API_AUTH_PRIVACY = '/api/auth/privacy';
  const API_FEEDBACK = '/api/feedback';
  const API_SOCIAL_BLOCKS = '/api/social/blocks';
  const API_SOCIAL_REPORTS = '/api/social/reports';
  const API_AUTH_EMAIL_REQUEST = '/api/auth/email/request';
  const API_AUTH_EMAIL_VERIFY = '/api/auth/email/verify';
  const API_AUTH_PHONE_REQUEST = '/api/auth/phone/request';
  const API_AUTH_PHONE_VERIFY = '/api/auth/phone/verify';
  const API_PASSWORD_FORGOT_REQUEST = '/api/auth/password/forgot/request';
  const API_PASSWORD_FORGOT_VERIFY = '/api/auth/password/forgot/verify';
  const API_SOCIAL_OVERVIEW = '/api/social/overview';
  const API_SOCIAL_FRIEND_REQUEST = '/api/social/friends/request';
  const API_SOCIAL_FRIEND_RESPOND = '/api/social/friends/respond';
  const API_SOCIAL_FRIEND_REMARK = '/api/social/friends/remark';
  const API_SOCIAL_POSTS = '/api/social/posts';
  const API_SOCIAL_CHAT = '/api/social/chat';
  const API_SOCIAL_STICKERS = '/api/social/stickers';
  const API_SOCIAL_PRESENCE = '/api/social/presence/heartbeat';
  const API_SOCIAL_OFFLINE = '/api/social/presence/offline';
  const MAX_KIT_PHOTOS = 6;
  const MAX_CIRCLE_IMAGES = 4;
  const AUTO_LANDSCAPE_KEY = 'gunpla_auto_landscape';
  const ROTATE_PROMPT_DISMISSED_KEY = 'gunpla_rotate_prompt_dismissed';
  const ROTATE_PROMPT_SEEN_KEY = 'gunpla_rotate_prompt_seen';
  const ANNOUNCEMENT_SEEN_KEY = 'gunpla_announcement_seen';
  const COLLECTION_DENSITY_KEY = 'gunpla_collection_density';
  const THEME_KEY = 'gunpla_theme';
  const FONT_SIZE_KEY = 'gunpla_font_size';
  const LANGUAGE_KEY = 'gunpla_language';
  const COLLECTION_VIEW_KEY = 'gunpla_collection_view_return';
  const SERIES_QUICK_FILTERS = {
    UC: /机动战士高达$|机动战士Z高达|机动战士高达ZZ|逆袭的夏亚|独角兽|高达UC|\bNT\b|闪光的哈萨维|F91|V高达|0080|0083|08MS|THE ORIGIN|雷霆宙域|暮光|海盗|前哨战|MOON|MISSING LINK|ADVANCE OF Z|库库鲁斯|复仇的安魂曲|银灰的幻影|贝托蒂嘉/,
    SEED: /SEED|STARGAZER|FREEDOM/,
    '00': /高达00|先驱者的觉醒/,
    水星: /水星的魔女/,
    创战: /创战|创形|模型战士|高达模型君/,
    铁血: /铁血的奥尔芬斯/,
  };
  const SHARED_POLL_MS = 6000;
  const FLASH_KEY = 'gunpla.flash';
  const COVER_CACHE_VERSION = '20261029k';
  const OFFICIAL_SERIES = [
    '机动战士高达',
    '机动战士高达 第08MS小队',
    '机动战士高达0080 口袋中的战争',
    '机动战士高达0083 星尘的回忆',
    '机动战士Z高达',
    '机动战士高达ZZ',
    '机动战士高达 逆袭的夏亚',
    '机动战士高达 逆袭的夏亚 贝托蒂嘉的子嗣',
    '机动战士高达UC',
    '机动战士高达独角兽（UC）',
    '机动战士高达NT',
    '机动战士高达 闪光的哈萨维',
    '机动战士高达F91',
    '机动战士V高达',
    '机动战士高达 暮光的阿克西斯',
    '机动战士高达 雷霆宙域',
    '机动战士高达 THE ORIGIN',
    '机动战士高达 库库鲁斯·多安的小岛',
    '机动战士高达 复仇的安魂曲',
    '机动战士高达 银灰的幻影',
    '机动战士海盗高达',
    '机动战士高达 高达前哨战',
    '机动战士高达外传 MISSING LINK',
    '机动战士MOON高达',
    'ADVANCE OF Z 在提坦斯的旗帜下',
    '机动武斗传G高达',
    '新机动战记高达W',
    '新机动战记高达W 无尽的华尔兹',
    '机动新世纪高达X',
    '∀高达',
    '机动战士高达SEED',
    '机动战士高达SEED DESTINY',
    '机动战士高达SEED C.E.73 STARGAZER',
    '机动战士高达SEED FREEDOM',
    '机动战士高达SEED FREEDOM ZERO',
    '机动战士高达SEED ASTRAY',
    '机动战士高达00',
    '机动战士高达00 先驱者的觉醒',
    '机动战士高达AGE',
    '高达Reconguista in G',
    '机动战士高达 铁血的奥尔芬斯',
    '机动战士高达 铁血的奥尔芬斯 Urdr-Hunt',
    '机动战士高达 水星的魔女',
    '机动战士高达 水星的魔女 PROLOGUE',
    '机动战士Gundam GQuuuuuuX',
    '机动战士高达RG XARX-ZERO',
    '高达 异轨征途',
    '高达创战者',
    '高达创战者TRY',
    '高达创战者 GM的逆袭',
    '高达创战者 战斗部落',
    '高达创形者',
    '高达创形者 再起',
    '高达创形者 Battlogue',
    '高达创战元宇宙',
    '高达破坏者 对战记录',
    '模型战士高达模型制作者 起始G',
    '高达模型君',
    'SD高达世界 三国创杰传',
    'SD高达世界 群英集',
    'SD高达 FORCE',
    '其他作品',
  ];
  const GRADES = {
    HG: { label: 'HG', name: 'High Grade', color: '#3d6d9e', filterLabel: 'HG' },
    RG: { label: 'RG', name: 'Real Grade', color: '#b34f3f', filterLabel: 'RG' },
    MG: { label: 'MG', name: 'Master Grade', color: '#a8792f', filterLabel: 'MG' },
    PG: { label: 'PG', name: 'Perfect Grade', color: '#735a93', filterLabel: 'PG' },
    MEGA: { label: 'MEGA', name: 'Mega Size', color: '#2f7f61', filterLabel: 'MEGA SIZE' },
    EG: { label: 'EG', name: 'Entry Grade', color: '#4f7d8c', filterLabel: 'EG' },
    SD: { label: 'SD', name: 'Super Deformed', color: '#a45d7a', filterLabel: 'SD' },
    OTHER: { label: '其他', name: 'Other', color: '#8a8a8a', filterLabel: '其他' },
  };
  const GRADE_ORDER = ['HG', 'RG', 'MG', 'PG', 'MEGA', 'EG', 'SD', 'OTHER'];

  const STATUS = {
    completed: { label: '已完成', color: '#2f7f61' },
    building: { label: '制作中', color: '#a8792f' },
    backlog: { label: '待开工', color: '#3d6d9e' },
    wishlist: { label: '愿望清单', color: '#735a93' },
  };
  const STATUS_FORM_ORDER = ['wishlist', 'backlog', 'building', 'completed'];
  const STATUS_STATS_ORDER = ['completed', 'building', 'backlog', 'wishlist'];
  const PROGRESS_STAGES = ['素组', '打磨', '喷涂', '渗线', '水贴', '消光'];
  const SEARCH_ALIASES = [
    ['独角兽', 'unicorn'],
    ['报丧女妖', 'banshee'],
    ['强袭自由', 'strike freedom'],
    ['自由高达', 'freedom'],
    ['能天使', 'exia'],
    ['沙扎比', 'sazabi'],
    ['海牛', 'hi-nu'],
    ['牛高达', 'nu gundam'],
    ['扎古', 'zaku'],
    ['卡碧尼', 'qubeley'],
    ['飞翼', 'wing'],
    ['异端', 'astray'],
    ['新安洲', 'sinanju'],
    ['刹帝利', 'kshatriya'],
    ['ν高达', 'nu gundam'],
    ['ν敢达', 'nu gundam'],
    ['高达', 'gundam'],
  ];

  const SCALES = ['1/144', '1/100', '1/60', '1/48', '1/35', '无比例'];

  const PILOT_RANKS = [
    {
      key: 'novice',
      min: 0,
      name: '模型新手',
      image: 'assets/pilot-char.jpg',
      desc: '刚刚启动机库的新驾驶员，一切从第一台机体开始。',
      prompt: '每一次开机，都是新的起点。',
    },
    {
      key: 'white',
      min: 20,
      name: '模型小白',
      image: 'assets/pilot-char.jpg',
      desc: '机库开始有了规模，门后的钢普拉世界才刚刚展开。',
      prompt: '机库已初具规模，第一段收藏轨迹已经成形。继续记录你的钢普拉故事。',
    },
    {
      key: 'expert',
      min: 40,
      name: '模型高手',
      image: 'assets/achievement-night-build.jpg',
      desc: '收藏与制作渐入佳境，每一台机体都有自己的位置。',
      prompt: '四十台机体的积累，让你的制作与收藏渐入佳境。下一台，会更好。',
    },
    {
      key: 'master',
      min: 80,
      name: '模型大师',
      image: 'assets/achievement-inspiration.jpg',
      desc: '机库规模与制作经验都达到新的高度，是时候回望来路了。',
      prompt: '八十台机体，是时间与热爱的证明。你已经拥有了自己的机库秩序。',
    },
    {
      key: 'legend',
      min: 150,
      name: '模型大神',
      image: 'assets/pilot-lalah.jpg',
      desc: '一百五十台以上的机库，传说中的钢普拉驾驶员。',
      prompt: '一百五十台以上，传奇驾驶员当之无愧。你的机库已经成为别人眼中的传说。',
    },
  ];

  const ART_THEMES = [
    { deep: '#240c0a', glow: '#ff5c47', rim: '#ffc4b8' },
    { deep: '#071b2c', glow: '#4da6ff', rim: '#b9dcff' },
    { deep: '#241a05', glow: '#ffc857', rim: '#ffe6a9' },
    { deep: '#062118', glow: '#41d69f', rim: '#b6f5dc' },
    { deep: '#170e2d', glow: '#a98bff', rim: '#ded3ff' },
    { deep: '#280c18', glow: '#ff76b7', rim: '#ffcede' },
  ];

  const SEED_KITS = [
    {
      id: 'seed-rx782',
      name: 'RX-78-2 高达 Ver.3.0',
      grade: 'MG',
      scale: '1/100',
      series: '机动战士高达',
      status: 'completed',
      rating: 5,
      price: 328,
      purchaseDate: '2026-03-18',
      buildDate: '2026-04-02',
      channel: '本地模型店',
      notes: '第一次尝试渗线和消光。腰部和肩部可动范围很惊喜，V 字天线把玩时一定要小心。',
      image: '',
      createdAt: '2026-03-18T20:40:00+08:00',
      updatedAt: '2026-04-02T22:10:00+08:00',
    },
    {
      id: 'seed-unicorn',
      name: '独角兽高达 Ver.Ka',
      grade: 'MG',
      scale: '1/100',
      series: '机动战士高达 独角兽',
      status: 'building',
      rating: 4,
      price: 528,
      purchaseDate: '2026-07-06',
      buildDate: '',
      channel: '线上旗舰店',
      notes: '目前做到精神感应框架展开位，计划追加灯组。裙甲的水贴已经完成一半。',
      image: '',
      createdAt: '2026-07-06T19:15:00+08:00',
      updatedAt: '2026-09-28T23:20:00+08:00',
    },
    {
      id: 'seed-strike-freedom',
      name: '强袭自由高达',
      grade: 'RG',
      scale: '1/144',
      series: '机动战士高达SEED DESTINY',
      status: 'completed',
      rating: 5,
      price: 158,
      purchaseDate: '2025-08-11',
      buildDate: '2025-08-20',
      channel: '模型展会',
      notes: 'RG 的分色非常细，贴纸量略大。完成后翅膀密度很满足，是柜子里的绝对主角。',
      image: '',
      createdAt: '2025-08-11T15:30:00+08:00',
      updatedAt: '2025-08-20T21:40:00+08:00',
    },
    {
      id: 'seed-red-astray',
      name: '红色异端高达',
      grade: 'MG',
      scale: '1/100',
      series: '机动战士高达SEED',
      status: 'backlog',
      rating: 0,
      price: 438,
      purchaseDate: '2026-08-14',
      buildDate: '',
      channel: '本地模型店',
      notes: '堆在盒子里很久了，准备尝试阴影喷涂。先把手头的独角兽收尾。',
      image: '',
      createdAt: '2026-08-14T18:05:00+08:00',
      updatedAt: '2026-08-14T18:05:00+08:00',
    },
    {
      id: 'seed-zaku',
      name: '扎古 II F 型',
      grade: 'HG',
      scale: '1/144',
      series: '机动战士高达',
      status: 'completed',
      rating: 4,
      price: 82,
      purchaseDate: '2024-10-05',
      buildDate: '2024-10-09',
      channel: '线上店',
      notes: '旧化入门练习，热能斧的金属效果很满意。单眼可动是个意外的小惊喜。',
      image: '',
      createdAt: '2024-10-05T14:20:00+08:00',
      updatedAt: '2024-10-09T22:00:00+08:00',
    },
    {
      id: 'seed-nu',
      name: 'ν 高达',
      grade: 'RG',
      scale: '1/144',
      series: '机动战士高达 逆袭的夏亚',
      status: 'completed',
      rating: 5,
      price: 198,
      purchaseDate: '2025-06-15',
      buildDate: '2025-07-02',
      channel: '本地模型店',
      notes: '浮游炮展开角度花了不少时间，水贴质量很好。骨架上色后层次一下子出来了。',
      image: '',
      createdAt: '2025-06-15T11:40:00+08:00',
      updatedAt: '2025-07-02T20:50:00+08:00',
    },
    {
      id: 'seed-exia',
      name: '能天使高达',
      grade: 'PG',
      scale: '1/60',
      series: '机动战士高达00',
      status: 'wishlist',
      rating: 0,
      price: 980,
      purchaseDate: '',
      buildDate: '',
      channel: '待入手',
      notes: 'PG 能天使是长期目标，等一个合适的价位。想认真做一次全件喷涂。',
      image: '',
      createdAt: '2026-05-20T22:10:00+08:00',
      updatedAt: '2026-05-20T22:10:00+08:00',
    },
    {
      id: 'seed-sazabi',
      name: '沙扎比',
      grade: 'MG',
      scale: '1/100',
      series: '机动战士高达 逆袭的夏亚',
      status: 'wishlist',
      rating: 0,
      price: 720,
      purchaseDate: '',
      buildDate: '',
      channel: '待入手',
      notes: '红色机体永远不嫌多，想把电镀红留到最后一台再挑战。',
      image: '',
      createdAt: '2026-09-02T21:05:00+08:00',
      updatedAt: '2026-09-02T21:05:00+08:00',
    },
    {
      id: 'seed-aerial',
      name: '风灵高达',
      grade: 'HG',
      scale: '1/144',
      series: '机动战士高达 水星的魔女',
      status: 'completed',
      rating: 4,
      price: 75,
      purchaseDate: '2026-01-10',
      buildDate: '2026-01-18',
      channel: '线上店',
      notes: '小而精，素组效果已经很好，适合周末速做。补色贴纸比想象中好贴。',
      image: '',
      createdAt: '2026-01-10T13:30:00+08:00',
      updatedAt: '2026-01-18T19:25:00+08:00',
    },
  ];

  const els = {};
  let artSequence = 0;
  let urlPreviewTimer = null;
  let scrollTick = false;
  let statusDetailResolver = null;

  const state = {
    kits: [],
    kitPhotos: {},
    search: '',
    grade: 'all',
    status: 'all',
    sort: 'newest',
    formMode: 'create',
    editingId: null,
    editorLastStatus: 'backlog',
    draftRating: 0,
    draftImage: '',
    featuredId: null,
    detailId: null,
    confirmAction: null,
    lastDeleted: null,
    toastTimer: null,
    toastHideTimer: null,
    toastAction: null,
    toastVersion: 0,
    storageAvailable: true,
    mode: 'local',
    revision: 0,
    lastSyncAt: 0,
    polling: false,
    pollTimer: null,
    ocrItems: [],
    ocrBusy: false,
    pollFailures: 0,
    syncRetryTimer: null,
    onlineBound: false,
    pendingSync: false,
    syncScheduleTimer: null,
    user: null,
    authStatus: null,
    authTab: 'login',
    profileAvatarDraft: undefined,
    profileBusy: false,
    draftPhotos: [],
    avatarCrop: null,
    socialOverview: null,
    selectedFriendId: null,
    friendProfile: null,
    circleImages: [],
    circlePosts: [],
    circleScope: 'all',
    friendProfilePosts: [],
    friendProfileModels: [],
    friendModelsTotal: 0,
    friendModelsHasMore: false,
    friendModelsLoadedFor: '',
    friendModelsLoading: false,
    friendModelsCache: {},
    homeFriendId: '',
    homeFriendModels: [],
    homeFriendModelsFor: '',
    homeFriendModelsRequest: '',
    homeFriendVisible: false,
    homeFriendObserver: null,
    friendDetailPhotos: [],
    chatFriend: null,
    chatFriendId: null,
    chatMessages: [],
    chatTimer: null,
    chatBusy: false,
    stickers: [],
    stickerBusy: false,
    speechRecognition: null,
    speechListening: false,
    speechBaseText: '',
    presenceTimer: null,
    announcementTimer: null,
    announcementInterval: null,
    photoLightboxImages: [],
    photoLightboxIndex: 0,
    seriesPickerTarget: null,
    seriesPickerFilter: '',
    seriesPickerQuery: '',
    socialBusy: false,
  };

  const numberFormatter = new Intl.NumberFormat('zh-CN');
  const moneyFormatter = new Intl.NumberFormat('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const HTML_ESCAPE_MAP = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  };

  /* -------------------------------------------------------
     Init
     ------------------------------------------------------- */
  async function init() {
    cacheElements();
    applyDisplayPreferences();
    applyCollectionDensity(readCollectionDensity());
    buildSelectOptions();
    bindEvents();
    bindDialogBehavior();
    bindStatusDetailEvents();
    bindAuthEvents();
    bindProfileEvents();
    bindSettingsEvents();
    bindAiAssistantEvents();
    initAutoLandscape();
    bindAutoLandscapeEvents();
    bindFriendsEvents();
    setupHomeFriendObserver();
    bindCircleEvents();
    bindAvatarCropEvents();
    bindPhotoEvents();
    bindPhotoLightboxEvents();
    bindSeriesPickerEvents();
    bindChatEvents();
    bindAchievementEvents();
    setShortcutLabel();
    setSyncStatus('connecting', '连接中');
    updateHeaderState();
    loadAnnouncementAndShow();
    registerServiceWorker();
    loadAuthPeople();
    window.addEventListener('scroll', onScroll, { passive: true });

    if (!canUseSharedApi()) {
      finishBoot();
      startLocalMode({ serverUnavailable: false });
      return;
    }

    let authStatus = null;
    let bootstrapArchive = null;
    try {
      const bootstrap = await fetchBootstrapWithRetry();
      authStatus = bootstrap.auth || bootstrap;
      bootstrapArchive = bootstrap.archive || null;
    } catch (error) {
      console.info('Account service unavailable, using local mode.', error);
      finishBoot();
      startLocalMode({ serverUnavailable: true });
      return;
    }

    state.authStatus = authStatus;
    if (!authStatus || !authStatus.authenticated) {
      finishBoot();
      showAuthScreen(authStatus || {});
      return;
    }

    state.user = authStatus.user;
    try {
      await startAccountApp(authStatus, bootstrapArchive);
    } catch (error) {
      console.warn('Could not load account archive.', error);
      finishBoot();
      showAuthScreen(authStatus, error.message || '账户档案加载失败，请刷新页面重试。');
    }
  }

  function canUseSharedApi() {
    return window.location.protocol === 'http:' || window.location.protocol === 'https:';
  }

  async function fetchBootstrapWithRetry() {
    let lastError = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        return await apiRequest(API_BOOTSTRAP, { timeout: 8000 });
      } catch (error) {
        lastError = error;
        const status = Number(error && error.status);
        if (status && status < 500 && status !== 408 && status !== 429) throw error;
        if (attempt < 2) {
          setSyncStatus('connecting', '正在重新连接…');
          await new Promise((resolve) => window.setTimeout(resolve, 450 * (attempt + 1)));
        }
      }
    }
    throw lastError || new Error('账户服务暂时不可用。');
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (window.location.protocol === 'file:') return;
    try {
      navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => {});
    } catch (error) {
      // Service workers may be unavailable in private or restricted contexts.
    }
  }

  function finishBoot() {
    document.body.classList.remove('auth-pending');
    if (els.bootScreen) els.bootScreen.hidden = true;
  }

  function startLocalMode({ serverUnavailable = false } = {}) {
    const loaded = loadInitialKits();
    state.mode = 'local';
    state.user = null;
    state.kits = loaded.kits;
    cacheKitPhotos(state.kits);
    setSyncStatus('local', '本地模式');
    configureAccountUi();
    renderAll();
    restoreCollectionViewState();
    updateActiveNav();
    updateHeaderState();

    if (loaded.recovered) {
      window.setTimeout(() => {
        showToast('本地档案读取失败，已载入示例数据。', { type: 'error', duration: 6000 });
      }, 500);
    } else if (loaded.unavailable) {
      window.setTimeout(() => {
        showToast('浏览器本地存储不可用，本次修改可能无法保留。', { type: 'error', duration: 6000 });
      }, 500);
    } else if (serverUnavailable) {
      window.setTimeout(() => {
        showToast('未连接到账户服务，当前为本机本地模式。', { type: 'error', duration: 6000 });
      }, 600);
    }
  }

  async function startAccountApp(authStatus, bootstrapArchive = null) {
    const payload = bootstrapArchive || await apiRequest(API_ARCHIVE, { timeout: 10000 });
    const next = normalizeSharedArchive(payload);
    state.mode = 'shared';
    state.user = authStatus.user || state.user;
    state.kits = next.kits;
    cacheKitPhotos(state.kits);
    state.revision = next.revision;
    state.lastSyncAt = Date.now();
    state.authStatus = authStatus;
    finishBoot();
    document.body.classList.remove('auth-mode');
    if (els.authScreen) els.authScreen.hidden = true;
    setSyncStatus('shared', '账户同步');
    configureAccountUi();
    refreshSocialOverview({ silent: true });
    startPresenceHeartbeat();
    startSharedPolling();
    renderAll();
    restoreCollectionViewState();
    updateActiveNav();
    window.setTimeout(maybeShowRotatePrompt, 700);
    updateHeaderState();
    consumeFlashNotice();
    handleModelPageQuery();
    loadPeopleSection();
  }

  function configureAccountUi() {
    const loggedIn = isSharedMode() && state.user;
    if (els.headerTools) els.headerTools.hidden = !loggedIn;
    if (els.footerAccount) {
      els.footerAccount.hidden = !loggedIn;
      els.footerLogout.hidden = !loggedIn;
      if (loggedIn) {
        els.footerUsername.textContent = state.user.username;
        els.accountMenuName.textContent = state.user.username;
        if (els.accountMenuId) els.accountMenuId.textContent = `ID ${state.user.friendCode || '—'}`;
        applyAvatarVisual(els.accountAvatarImage, els.accountAvatarFallback, state.user.avatar, state.user.username);
        applyAvatarVisual(els.footerAvatarImage, els.footerAvatarFallback, state.user.avatar, state.user.username);
        applyAvatarVisual(els.headerAvatarImage, els.headerAvatarFallback, state.user.avatar, state.user.username);
      }
    }
    if (!els.syncStatus) return;
    if (loggedIn) {
      els.syncStatus.classList.add('is-clickable');
      els.syncStatus.setAttribute('aria-haspopup', 'true');
      els.syncStatus.setAttribute('aria-label', `账户菜单：已登录 ${state.user.username}`);
    } else {
      els.syncStatus.classList.remove('is-clickable');
      els.syncStatus.setAttribute('aria-haspopup', 'false');
      els.syncStatus.setAttribute('aria-expanded', 'false');
      closeAccountMenu();
    }
  }

  function avatarInitial(username) {
    const characters = Array.from(String(username || '').trim());
    const first = characters[0] || 'P';
    return /[a-z]/i.test(first) ? first.toUpperCase() : first;
  }

  /* -------------------------------------------------------
     Friend presence
     ------------------------------------------------------- */
  function startPresenceHeartbeat() {
    stopPresenceHeartbeat();
    if (!isSharedMode() || !state.user) return;
    sendPresenceHeartbeat();
    state.presenceTimer = window.setInterval(sendPresenceHeartbeat, 25000);
  }

  async function sendPresenceHeartbeat() {
    if (!isSharedMode() || !state.user) return;
    try {
      await apiRequest(API_SOCIAL_PRESENCE, { method: 'POST', timeout: 10000 });
      if (els.friendsDialog && els.friendsDialog.open) {
        refreshSocialOverview({ silent: true });
      }
    } catch (error) {
      if (error.status === 401) stopPresenceHeartbeat();
    }
  }

  function stopPresenceHeartbeat() {
    if (state.presenceTimer) {
      window.clearInterval(state.presenceTimer);
      state.presenceTimer = null;
    }
  }

  function applyAvatarVisual(image, fallback, avatar, username) {
    if (!image || !fallback) return;
    const safe = safeImageUrl(avatar);
    if (safe) {
      image.src = safe;
      image.hidden = false;
      fallback.hidden = true;
    } else {
      image.removeAttribute('src');
      image.hidden = true;
      fallback.hidden = false;
      fallback.textContent = avatarInitial(username);
    }
  }

  function bindProfileEvents() {
    els.profileBtn.addEventListener('click', () => {
      closeAccountMenu();
      openProfileDialog();
    });
    els.avatarFile.addEventListener('change', handleAvatarFile);
    els.avatarRemoveBtn.addEventListener('click', () => {
      state.profileAvatarDraft = '';
      renderProfileAvatar();
      setAvatarStatus('已选择恢复默认头像，点击「保存头像」后生效。');
      updateAvatarSaveState();
    });
    els.avatarSaveBtn.addEventListener('click', saveProfileAvatar);
    document.querySelectorAll('[data-settings-jump]').forEach((button) => {
      button.addEventListener('click', () => setSettingsHubTab(button.dataset.settingsJump));
    });
  }

  function openProfileDialog() {
    openSettingsDialog('profile');
  }

  function fillPersonalCenterFields() {
    if (!state.user) return;
    els.settingsUsername.value = state.user.username;
    els.settingsFriendCode.value = state.user.friendCode || '';
    if (els.settingsEmail) {
      els.settingsEmail.value = state.user.email
        ? `${state.user.email}${state.user.emailVerifiedAt ? '（已验证）' : '（未验证）'}`
        : '未绑定';
    }
    if (els.settingsPhone) {
      els.settingsPhone.value = state.user.phone
        ? `${state.user.phone}${state.user.phoneVerifiedAt ? '（已验证）' : '（未验证）'}`
        : '未绑定';
    }
    if (els.settingsMailNote) {
      els.settingsMailNote.textContent = '邮箱和手机号在「安全设置」中管理。';
    }
  }

  function resetProfileDialog() {
    state.profileAvatarDraft = undefined;
    state.profileBusy = false;
    els.avatarFile.value = '';
    setAvatarStatus('');
    if (state.user) {
      fillPersonalCenterFields();
      renderProfileAvatar();
    }
    updateAvatarSaveState();
  }

  function renderProfileAvatar() {
    if (!state.user) return;
    const avatar = state.profileAvatarDraft === undefined ? state.user.avatar : state.profileAvatarDraft;
    applyAvatarVisual(els.profileAvatarImage, els.profileAvatarFallback, avatar, state.user.username);
    els.profileAvatarPreview.hidden = false;
  }

  function setAvatarStatus(message) {
    els.avatarStatus.textContent = message || '';
    els.avatarStatus.hidden = !message;
  }

  function updateAvatarSaveState() {
    const hasDraft = state.profileAvatarDraft !== undefined;
    els.avatarSaveBtn.disabled = state.profileBusy || !hasDraft;
    els.avatarSaveBtn.textContent = state.profileBusy ? '保存中…' : '保存头像';
  }

  function hideProfileError(element) {
    if (!element) return;
    element.textContent = '';
    element.hidden = true;
  }

  async function handleAvatarFile(event) {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file) return;
    setAvatarStatus('正在打开图片…');
    try {
      await openAvatarCropper(file);
    } catch (error) {
      setAvatarStatus(error.message || '头像处理失败，请换一张图片。');
    }
  }

  async function compressAvatarImage(file) {
    if (!file.type || !file.type.startsWith('image/')) {
      throw new Error('请选择 JPG、PNG 或 WebP 格式的图片。');
    }
    if (file.size > MAX_IMAGE_BYTES) {
      throw new Error('图片不能超过 10MB，请选择更小的图片。');
    }
    const dataUrl = await readFileAsDataURL(file);
    const image = await loadImage(dataUrl);
    const size = Math.min(image.naturalWidth, image.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('当前浏览器无法处理这张图片。');
    context.fillStyle = '#0b1119';
    context.fillRect(0, 0, 256, 256);
    context.drawImage(
      image,
      (image.naturalWidth - size) / 2,
      (image.naturalHeight - size) / 2,
      size,
      size,
      0,
      0,
      256,
      256,
    );
    let output = canvas.toDataURL('image/jpeg', 0.86);
    if (output.length > 800000) output = canvas.toDataURL('image/jpeg', 0.7);
    return output;
  }

  async function saveProfileAvatar() {
    if (state.profileBusy || state.profileAvatarDraft === undefined) return;
    state.profileBusy = true;
    updateAvatarSaveState();
    setAvatarStatus('正在保存头像…');
    try {
      const payload = await apiRequest(API_AUTH_AVATAR, {
        method: 'PUT',
        body: { avatar: state.profileAvatarDraft },
        timeout: 15000,
      });
      state.user = payload.user;
      state.profileAvatarDraft = undefined;
      configureAccountUi();
      renderProfileAvatar();
      setAvatarStatus('头像已更新。');
      showToast('头像已更新');
    } catch (error) {
      if (error.status === 401) {
        window.location.reload();
        return;
      }
      setAvatarStatus(error.message || '头像保存失败，请稍后重试。');
    } finally {
      state.profileBusy = false;
      updateAvatarSaveState();
    }
  }

  async function requestPhoneBindingCode() {
    if (!state.user || els.sendPhoneCodeBtn.disabled) return;
    const phone = els.bindPhoneInput.value.trim();
    if (!/^1[3-9]\d{9}$/.test(phone)) {
      setSettingsStatus(els.phoneBindStatus, '请输入有效的 11 位手机号。', 'error');
      return;
    }
    setSettingsStatus(els.phoneBindStatus, '正在发送验证码…');
    els.sendPhoneCodeBtn.disabled = true;
    try {
      await apiRequest(API_AUTH_PHONE_REQUEST, {
        method: 'POST',
        body: { phone },
        timeout: 25000,
      });
      setSettingsStatus(els.phoneBindStatus, '验证码已发送，请检查手机短信。');
      els.bindPhoneCode.focus({ preventScroll: true });
      startEmailCodeCooldown(els.sendPhoneCodeBtn, 60);
    } catch (error) {
      setSettingsStatus(els.phoneBindStatus, error.message || '验证码发送失败。', 'error');
      els.sendPhoneCodeBtn.disabled = false;
    }
  }

  async function verifyPhoneBinding() {
    if (!state.user || els.verifyPhoneBtn.disabled) return;
    const phone = els.bindPhoneInput.value.trim();
    const code = els.bindPhoneCode.value.trim();
    if (!/^1[3-9]\d{9}$/.test(phone)) {
      setSettingsStatus(els.phoneBindStatus, '请输入有效的 11 位手机号。', 'error');
      return;
    }
    if (!/^\d{6}$/.test(code)) {
      setSettingsStatus(els.phoneBindStatus, '请输入 6 位手机验证码。', 'error');
      return;
    }
    els.verifyPhoneBtn.disabled = true;
    try {
      const payload = await apiRequest(API_AUTH_PHONE_VERIFY, {
        method: 'POST',
        body: { phone, code },
        timeout: 20000,
      });
      state.user = payload.user;
      configureAccountUi();
      if (els.settingsPhone) els.settingsPhone.value = `${state.user.phone}（已验证）`;
      els.bindPhoneInput.value = '';
      els.bindPhoneCode.value = '';
      setSettingsStatus(els.phoneBindStatus, '手机号绑定成功。');
      showToast('手机号绑定成功');
    } catch (error) {
      setSettingsStatus(els.phoneBindStatus, error.message || '手机号验证失败。', 'error');
    } finally {
      els.verifyPhoneBtn.disabled = false;
    }
  }

  async function handlePasswordChange(event) {
    event.preventDefault();
    hideProfileError(els.passwordError);
    const currentPassword = els.currentPassword.value;
    const newPassword = els.newPassword.value;
    const confirmPassword = els.confirmPassword.value;
    if (!currentPassword) {
      showProfileError('请输入当前密码。');
      return;
    }
    if (newPassword.length < 8) {
      showProfileError('新密码至少需要 8 位。');
      return;
    }
    if (newPassword !== confirmPassword) {
      showProfileError('两次输入的新密码不一致。');
      els.confirmPassword.focus();
      return;
    }

    els.passwordSubmit.disabled = true;
    els.passwordSubmit.textContent = '更新中…';
    try {
      await apiRequest(API_AUTH_PASSWORD, {
        method: 'POST',
        body: { currentPassword, newPassword },
        timeout: 20000,
      });
      els.passwordForm.reset();
      showToast('密码已更新，请在其他设备使用新密码登录');
    } catch (error) {
      if (error.status === 401) {
        window.location.reload();
        return;
      }
      showProfileError(error.message || '密码修改失败，请稍后重试。');
    } finally {
      els.passwordSubmit.disabled = false;
      els.passwordSubmit.textContent = '更新密码';
    }
  }

  function showProfileError(message) {
    els.passwordError.textContent = message;
    els.passwordError.hidden = !message;
  }

  /* -------------------------------------------------------
     Avatar cropper
     ------------------------------------------------------- */
  function bindAvatarCropEvents() {
    els.avatarZoom.addEventListener('input', () => {
      if (!state.avatarCrop) return;
      state.avatarCrop.zoom = Number(els.avatarZoom.value) || 1;
      clampAvatarCropOffsets();
      drawAvatarCrop();
    });
    els.avatarCropApply.addEventListener('click', applyAvatarCrop);
    els.avatarCropDialog.addEventListener('close', () => {
      state.avatarCrop = null;
      const context = els.avatarCropCanvas.getContext('2d');
      if (context) context.clearRect(0, 0, 320, 320);
    });
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    els.avatarCropStage.addEventListener('pointerdown', (event) => {
      if (!state.avatarCrop) return;
      dragging = true;
      lastX = event.clientX;
      lastY = event.clientY;
      els.avatarCropStage.setPointerCapture(event.pointerId);
    });
    els.avatarCropStage.addEventListener('pointermove', (event) => {
      if (!dragging || !state.avatarCrop) return;
      const stageWidth = els.avatarCropStage.clientWidth || 320;
      const factor = 320 / stageWidth;
      state.avatarCrop.offsetX += (event.clientX - lastX) * factor;
      state.avatarCrop.offsetY += (event.clientY - lastY) * factor;
      lastX = event.clientX;
      lastY = event.clientY;
      clampAvatarCropOffsets();
      drawAvatarCrop();
    });
    const stopDragging = (event) => {
      if (!dragging) return;
      dragging = false;
      try {
        els.avatarCropStage.releasePointerCapture(event.pointerId);
      } catch (error) {
        // Pointer capture may already be gone.
      }
    };
    els.avatarCropStage.addEventListener('pointerup', stopDragging);
    els.avatarCropStage.addEventListener('pointercancel', stopDragging);
  }

  async function openAvatarCropper(file) {
    if (!file.type || !file.type.startsWith('image/')) {
      throw new Error('请选择 JPG、PNG 或 WebP 格式的图片。');
    }
    if (file.size > MAX_IMAGE_BYTES) {
      throw new Error('图片不能超过 10MB，请选择更小的图片。');
    }
    const dataUrl = await readFileAsDataURL(file);
    const image = await loadImage(dataUrl);
    state.avatarCrop = {
      image,
      zoom: 1,
      offsetX: 0,
      offsetY: 0,
    };
    els.avatarZoom.value = '1';
    setAvatarStatus('');
    openDialog(els.avatarCropDialog);
    window.setTimeout(() => {
      clampAvatarCropOffsets();
      drawAvatarCrop();
    }, 30);
  }

  function avatarCropMetrics() {
    const crop = state.avatarCrop;
    if (!crop || !crop.image) return null;
    const base = Math.max(320 / crop.image.naturalWidth, 320 / crop.image.naturalHeight);
    const scale = base * crop.zoom;
    return {
      width: crop.image.naturalWidth * scale,
      height: crop.image.naturalHeight * scale,
      base,
      scale,
    };
  }

  function clampAvatarCropOffsets() {
    const crop = state.avatarCrop;
    const metrics = avatarCropMetrics();
    if (!crop || !metrics) return;
    const maxX = Math.max(0, (metrics.width - 320) / 2);
    const maxY = Math.max(0, (metrics.height - 320) / 2);
    crop.offsetX = clamp(crop.offsetX, -maxX, maxX);
    crop.offsetY = clamp(crop.offsetY, -maxY, maxY);
  }

  function avatarDrawRect(targetSize) {
    const crop = state.avatarCrop;
    const metrics = avatarCropMetrics();
    if (!crop || !metrics) return null;
    const factor = targetSize / 320;
    return {
      x: ((320 - metrics.width) / 2 + crop.offsetX) * factor,
      y: ((320 - metrics.height) / 2 + crop.offsetY) * factor,
      width: metrics.width * factor,
      height: metrics.height * factor,
    };
  }

  function drawAvatarCrop() {
    const crop = state.avatarCrop;
    const canvas = els.avatarCropCanvas;
    const context = canvas.getContext('2d');
    if (!crop || !context) return;
    context.clearRect(0, 0, 320, 320);
    context.fillStyle = '#0b1119';
    context.fillRect(0, 0, 320, 320);
    const rect = avatarDrawRect(320);
    if (!rect) return;
    context.drawImage(crop.image, rect.x, rect.y, rect.width, rect.height);
  }

  function applyAvatarCrop() {
    const crop = state.avatarCrop;
    if (!crop) return;
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const context = canvas.getContext('2d');
    const rect = avatarDrawRect(256);
    if (!context || !rect) return;
    context.fillStyle = '#0b1119';
    context.fillRect(0, 0, 256, 256);
    context.drawImage(crop.image, rect.x, rect.y, rect.width, rect.height);
    state.profileAvatarDraft = canvas.toDataURL('image/jpeg', 0.88);
    renderProfileAvatar();
    updateAvatarSaveState();
    setAvatarStatus('头像范围已调整，点击「保存头像」后生效。');
    closeDialog(els.avatarCropDialog);
  }

  /* -------------------------------------------------------
     Account settings
     ------------------------------------------------------- */
  function bindSettingsEvents() {
    els.settingsBtn.addEventListener('click', () => openSettingsDialog('security'));
    els.settingsProfileTab.addEventListener('click', () => setSettingsHubTab('profile'));
    els.settingsSecurityTab.addEventListener('click', () => setSettingsHubTab('security'));
    els.settingsCircleTab.addEventListener('click', () => setSettingsHubTab('circle'));
    els.settingsDisplayTab.addEventListener('click', () => setSettingsHubTab('display'));
    els.settingsHelpTab.addEventListener('click', () => setSettingsHubTab('help'));
    els.settingsDialog.addEventListener('close', resetProfileDialog);
    els.autoLandscapeToggle.addEventListener('change', handleAutoLandscapeToggle);
    els.landscapeNowBtn.addEventListener('click', () => requestLandscapeMode());
    els.landscapeExitBtn.addEventListener('click', exitLandscapeMode);
    els.settingsOpenCircleBtn.addEventListener('click', () => {
      closeDialog(els.settingsDialog);
      openCircleDialog();
    });
    els.settingsRefreshCircleBtn.addEventListener('click', loadCircleManagement);
    els.settingsCircleList.addEventListener('click', (event) => {
      const button = event.target.closest('[data-manage-post-delete]');
      if (button) deleteManagedCirclePost(button.dataset.managePostDelete);
    });
    els.circleVisibleToggle.addEventListener('change', saveCirclePrivacy);
    if (els.modelsVisibleToggle) els.modelsVisibleToggle.addEventListener('change', saveCirclePrivacy);
    els.blockedUsersList.addEventListener('click', (event) => {
      const button = event.target.closest('[data-unblock-user]');
      if (button) unblockUser(button.dataset.unblockUser);
    });
    document.querySelectorAll('[data-theme-choice]').forEach((button) => {
      button.addEventListener('click', () => setThemePreference(button.dataset.themeChoice));
    });
    document.querySelectorAll('[data-font-choice]').forEach((button) => {
      button.addEventListener('click', () => setFontSizePreference(button.dataset.fontChoice));
    });
    els.languageSelect.addEventListener('change', () => setLanguagePreference(els.languageSelect.value));
    els.translateTextBtn.addEventListener('click', translateTextTool);
    els.feedbackForm.addEventListener('submit', submitFeedback);
    els.settingsAiBtn.addEventListener('click', () => {
      closeDialog(els.settingsDialog);
      openAiAssistant();
    });
    document.addEventListener('fullscreenchange', () => {
      if (els.settingsPanelDisplay && !els.settingsPanelDisplay.hidden) refreshLandscapeControls();
    });
    els.accountSaveBtn.addEventListener('click', saveAccountSettings);
    els.settingsFriendCode.addEventListener('input', () => {
      els.settingsFriendCode.value = els.settingsFriendCode.value.replace(/[^A-Za-z0-9]/g, '');
      setSettingsStatus(els.accountStatus, '');
    });
    els.sendEmailCodeBtn.addEventListener('click', requestEmailBindingCode);
    els.verifyEmailBtn.addEventListener('click', verifyEmailBinding);
    [els.bindEmailInput, els.bindEmailCode].forEach((input) => {
      input.addEventListener('input', () => setSettingsStatus(els.emailBindStatus, ''));
    });
    els.sendPhoneCodeBtn.addEventListener('click', requestPhoneBindingCode);
    els.verifyPhoneBtn.addEventListener('click', verifyPhoneBinding);
    [els.bindPhoneInput, els.bindPhoneCode].forEach((input) => {
      input.addEventListener('input', () => setSettingsStatus(els.phoneBindStatus, ''));
    });
    els.passwordForm.addEventListener('submit', handlePasswordChange);
    [els.currentPassword, els.newPassword, els.confirmPassword].forEach((input) => {
      input.addEventListener('input', () => hideProfileError(els.passwordError));
    });
  }

  function openSettingsDialog(tab = 'security') {
    if (!state.user) return;
    closeAccountMenu();
    resetProfileDialog();
    fillPersonalCenterFields();
    els.bindEmailInput.value = '';
    els.bindEmailCode.value = '';
    els.bindPhoneInput.value = '';
    els.bindPhoneCode.value = '';
    setSettingsStatus(els.emailBindStatus, '');
    setSettingsStatus(els.phoneBindStatus, '');
    els.passwordForm.reset();
    hideProfileError(els.passwordError);
    setSettingsHubTab(tab);
    openDialog(els.settingsDialog);
    window.setTimeout(() => {
      if (tab === 'profile') {
        els.avatarFile.closest('.profile-section')?.querySelector('label[for="avatarFile"]')?.focus?.({ preventScroll: true });
      } else {
        els.bindEmailInput.focus({ preventScroll: true });
      }
    }, 60);
  }

  function setSettingsHubTab(tab) {
    const allowed = ['profile', 'security', 'circle', 'display', 'help'];
    const selected = allowed.includes(tab) ? tab : 'security';
    const tabs = {
      profile: els.settingsProfileTab,
      security: els.settingsSecurityTab,
      circle: els.settingsCircleTab,
      display: els.settingsDisplayTab,
      help: els.settingsHelpTab,
    };
    const panels = {
      profile: els.settingsPanelProfile,
      security: els.settingsPanelSecurity,
      circle: els.settingsPanelCircle,
      display: els.settingsPanelDisplay,
      help: els.settingsPanelHelp,
    };
    Object.entries(tabs).forEach(([key, button]) => {
      button.classList.toggle('is-active', key === selected);
      button.setAttribute('aria-selected', String(key === selected));
    });
    Object.entries(panels).forEach(([key, panel]) => {
      panel.hidden = key !== selected;
    });
    if (selected === 'display') refreshLandscapeControls();
    if (selected === 'circle') {
      loadCircleManagement();
      loadPrivacySettings();
      loadBlockedUsers();
    }
    if (selected === 'display') {
      applyDisplayPreferences();
      loadTrashList();
    }
  }

  /* -------------------------------------------------------
     Android fullscreen landscape orientation
     ------------------------------------------------------- */
  function isMobileDevice() {
    const ua = navigator.userAgent || '';
    if (/Android|iPhone|iPad|iPod|Mobile|HarmonyOS|OpenHarmony/i.test(ua)) return true;
    if (navigator.userAgentData && navigator.userAgentData.mobile) return true;
    return window.matchMedia('(pointer: coarse)').matches && window.matchMedia('(max-width: 1180px)').matches;
  }

  function isPortraitViewport() {
    if (screen.orientation && typeof screen.orientation.type === 'string') {
      return screen.orientation.type.startsWith('portrait');
    }
    return window.matchMedia('(orientation: portrait)').matches;
  }

  function supportsOrientationLock() {
    return Boolean(screen.orientation && typeof screen.orientation.lock === 'function');
  }

  function autoLandscapeEnabled() {
    try {
      return window.localStorage.getItem(AUTO_LANDSCAPE_KEY) === '1';
    } catch (error) {
      return false;
    }
  }

  function setAutoLandscapePreference(enabled) {
    try {
      if (enabled) window.localStorage.setItem(AUTO_LANDSCAPE_KEY, '1');
      else window.localStorage.removeItem(AUTO_LANDSCAPE_KEY);
    } catch (error) {
      // Storage may be disabled in private mode.
    }
  }

  function refreshLandscapeControls() {
    if (!els.autoLandscapeToggle) return;
    const mobile = isMobileDevice();
    const supported = supportsOrientationLock();
    const enabled = autoLandscapeEnabled() && mobile && supported;
    els.autoLandscapeToggle.checked = enabled;
    els.autoLandscapeToggle.disabled = !mobile || !supported;
    if (!mobile) {
      els.landscapeSupportNote.textContent = '此功能仅适用于手机浏览器。电脑端会继续随窗口大小自动适配布局。';
    } else if (!supported) {
      els.landscapeSupportNote.textContent = '当前手机浏览器不支持自动方向锁定，请开启系统“自动旋转”后横向握持手机；页面会随之适配横屏。';
    } else if (!document.fullscreenElement) {
      els.landscapeSupportNote.textContent = '开启后会在首次触摸页面时尝试进入全屏横屏。手机浏览器要求一次用户手势，无法在完全无操作时强制旋转。';
    } else {
      els.landscapeSupportNote.textContent = '横屏模式已开启，再次开启前请先退出当前全屏。';
    }
    els.landscapeNowBtn.disabled = !mobile || !supported;
    els.landscapeExitBtn.disabled = false;
  }

  async function requestLandscapeMode({ silent = false } = {}) {
    if (!isMobileDevice()) {
      if (!silent) setSettingsStatus(els.landscapeStatus, '自动横屏功能适用于手机浏览器。', 'error');
      return false;
    }
    if (!supportsOrientationLock()) {
      if (!silent) setSettingsStatus(els.landscapeStatus, '当前手机浏览器不支持方向锁定，请开启系统自动旋转后横向握持手机。', 'error');
      return false;
    }
    const enteredFullscreen = !document.fullscreenElement;
    try {
      if (enteredFullscreen) {
        if (!document.documentElement.requestFullscreen) {
          throw new Error('当前浏览器不支持全屏模式。');
        }
        await document.documentElement.requestFullscreen();
      }
      await screen.orientation.lock('landscape');
      setAutoLandscapePreference(true);
      refreshLandscapeControls();
      if (els.rotatePrompt) els.rotatePrompt.hidden = true;
      setSettingsStatus(els.landscapeStatus, '已进入横屏模式。');
      return true;
    } catch (error) {
      if (enteredFullscreen && document.fullscreenElement && document.exitFullscreen) {
        try {
          await document.exitFullscreen();
        } catch (exitError) {
          // Ignore cleanup failures; the browser can still exit with the system back key.
        }
      }
      if (!silent) {
        setSettingsStatus(els.landscapeStatus, `无法进入横屏：${error.message || '浏览器拒绝了方向锁定。'}`, 'error');
      }
      setAutoLandscapePreference(false);
      refreshLandscapeControls();
      return false;
    }
  }

  async function exitLandscapeMode() {
    try {
      if (screen.orientation && typeof screen.orientation.unlock === 'function') {
        screen.orientation.unlock();
      }
      if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
      }
      setAutoLandscapePreference(false);
      refreshLandscapeControls();
      setSettingsStatus(els.landscapeStatus, '已退出横屏模式。');
    } catch (error) {
      setSettingsStatus(els.landscapeStatus, '退出横屏失败，请按系统返回键退出全屏。', 'error');
    }
  }

  async function handleAutoLandscapeToggle() {
    if (els.autoLandscapeToggle.checked) {
      const ok = await requestLandscapeMode();
      if (!ok) els.autoLandscapeToggle.checked = false;
    } else {
      await exitLandscapeMode();
    }
  }

  function initAutoLandscape() {
    refreshLandscapeControls();
    if (!autoLandscapeEnabled() || !isMobileDevice() || !supportsOrientationLock()) return;
    const tryLock = () => {
      document.removeEventListener('pointerdown', tryLock, true);
      requestLandscapeMode({ silent: true });
    };
    document.addEventListener('pointerdown', tryLock, true);
  }

  function rotatePromptDismissed() {
    try {
      return window.localStorage.getItem(ROTATE_PROMPT_DISMISSED_KEY) === '1';
    } catch (error) {
      return false;
    }
  }

  function rotatePromptSeen() {
    try {
      return window.localStorage.getItem(ROTATE_PROMPT_SEEN_KEY) === '1';
    } catch (error) {
      return false;
    }
  }

  function markRotatePromptSeen() {
    try { window.localStorage.setItem(ROTATE_PROMPT_SEEN_KEY, '1'); } catch (error) { /* ignore */ }
  }

  function setRotatePromptDismissed() {
    try { window.localStorage.setItem(ROTATE_PROMPT_DISMISSED_KEY, '1'); } catch (error) { /* ignore */ }
  }

  function hideRotatePrompt() {
    if (els.rotatePrompt) els.rotatePrompt.hidden = true;
  }

  function maybeShowRotatePrompt() {
    if (!els.rotatePrompt || !isMobileDevice() || !supportsOrientationLock()) return;
    if (!state.user || autoLandscapeEnabled() || rotatePromptDismissed() || !isPortraitViewport()) {
      hideRotatePrompt();
      return;
    }
    if (rotatePromptSeen() && els.rotatePrompt.hidden) return;
    els.rotatePrompt.hidden = false;
    markRotatePromptSeen();
  }

  async function enableAutoLandscapeFromPrompt() {
    if (!els.rotatePrompt) return;
    els.rotatePromptEnable.disabled = true;
    const ok = await requestLandscapeMode();
    els.rotatePromptEnable.disabled = false;
    if (ok) {
      hideRotatePrompt();
      return;
    }
    const copy = els.rotatePrompt.querySelector('.rotate-prompt-copy span');
    if (copy) copy.textContent = '当前浏览器无法强制横屏，请开启系统自动旋转后横向握持手机。';
  }

  function bindAutoLandscapeEvents() {
    if (!els.rotatePromptEnable) return;
    els.rotatePromptEnable.addEventListener('click', enableAutoLandscapeFromPrompt);
    els.rotatePromptDismiss.addEventListener('click', () => {
      setRotatePromptDismissed();
      hideRotatePrompt();
    });
    const update = () => {
      refreshLandscapeControls();
      maybeShowRotatePrompt();
    };
    window.addEventListener('orientationchange', update);
    if (screen.orientation && typeof screen.orientation.addEventListener === 'function') {
      screen.orientation.addEventListener('change', update);
    }
    window.setTimeout(maybeShowRotatePrompt, 900);
  }

  /* -------------------------------------------------------
     Display preferences, circle management and help
     ------------------------------------------------------- */
  const DISPLAY_LABELS = {
    zh: ['个人中心', '安全设置', '模型圈与好友', '界面与显示', '帮助与反馈'],
    en: ['Personal', 'Security', 'Circle & Friends', 'Display', 'Help & Feedback'],
  };
  const STATIC_EN = {
    概览: 'Overview',
    收藏库: 'Collection',
    数据统计: 'Analytics',
    录入机体: 'Add Model',
    录入新机体: 'Add Model',
    设置: 'Settings',
    个人中心: 'Personal',
    安全设置: 'Security',
    模型圈与好友: 'Circle & Friends',
    界面与显示: 'Display',
    帮助与反馈: 'Help & Feedback',
    主题与字号: 'Theme & Text Size',
    浅色模式: 'Light',
    深色模式: 'Dark',
    主题: 'Theme',
    字号: 'Text size',
    小: 'Small',
    标准: 'Standard',
    大: 'Large',
    特大: 'Extra large',
    语言与文本翻译: 'Language & Translation',
    界面语言: 'Interface language',
    中文: 'Chinese',
    需要翻译的文本: 'Text to translate',
    翻译: 'Translate',
    翻译成英文: 'Translate to English',
    翻译成中文: 'Translate to Chinese',
    安卓自动横屏: 'Auto Landscape',
    手机自动横屏: 'Auto Landscape',
    自动进入横屏模式: 'Enter landscape automatically',
    立即横屏: 'Landscape now',
    退出横屏: 'Exit landscape',
    个人模型圈管理: 'My Circle Posts',
    朋友权限: 'Friend Permissions',
    拉黑列表: 'Blocked Users',
    打开模型圈: 'Open Circle',
    刷新列表: 'Refresh',
    删除: 'Delete',
    解除拉黑: 'Unblock',
    人工反馈: 'Human Feedback',
    反馈类型: 'Feedback type',
    反馈内容: 'Feedback',
    联系方式: 'Contact',
    提交人工反馈: 'Submit Feedback',
    'AI 助手': 'AI Assistant',
    问题反馈: 'Problem',
    功能建议: 'Suggestion',
    内容举报: 'Report',
    账号问题: 'Account',
    其他: 'Other',
    关闭: 'Close',
  };
  const translatedTextOriginals = new WeakMap();

  function applyStaticLanguage(language) {
    if (!document.body) return;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement;
        if (!parent) return NodeFilter.FILTER_REJECT;
        if (['SCRIPT', 'STYLE', 'TEXTAREA'].includes(parent.tagName)) return NodeFilter.FILTER_REJECT;
        const text = node.nodeValue ? node.nodeValue.trim() : '';
        return text ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      },
    });
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach((node) => {
      const original = translatedTextOriginals.get(node) || node.nodeValue;
      const trimmed = original.trim();
      if (language === 'en' && STATIC_EN[trimmed]) {
        translatedTextOriginals.set(node, original);
        const leading = original.match(/^\s*/)?.[0] || '';
        const trailing = original.match(/\s*$/)?.[0] || '';
        node.nodeValue = `${leading}${STATIC_EN[trimmed]}${trailing}`;
      } else if (language !== 'en') {
        const value = translatedTextOriginals.get(node);
        if (value) {
          node.nodeValue = value;
          translatedTextOriginals.delete(node);
        }
      }
    });
  }
  const AI_FAQ = [
    {
      keys: ['录入', '添加模型', '记录模型', '新机体', '添加机体'],
      answer: '在收藏库点击「录入机体」，填写名称、级别、比例、作品出处和状态后保存。保存后点击卡片可进入该模型的独立详情页。',
    },
    {
      keys: ['绑定', '邮箱', '找回密码', '忘记密码'],
      answer: '邮箱绑定和找回密码在「设置 → 安全设置」中操作。绑定需要输入邮箱验证码；忘记密码可在登录页点击「忘记密码？」使用已验证邮箱重置。邮件发送需要管理员先配置 SMTP。',
    },
    {
      keys: ['手机号', '手机', '短信'],
      answer: '手机号绑定在「设置 → 安全设置」中操作，需要短信验证码。当前手机号不用于找回密码；密码找回仅支持已验证邮箱。',
    },
    {
      keys: ['模型圈', '好友', '隐私', '拉黑', '举报', '权限'],
      answer: '在「设置 → 模型圈与好友」中可以分别关闭模型圈与模型档案的好友查看权限、删除自己的动态、查看拉黑列表。模型档案权限关闭后，好友无法查看已审核模型的照片和制作笔记。好友主页提供举报和拉黑入口。',
    },
    {
      keys: ['深色', '暗色', '主题', '字号', '字体', '语言', '翻译', '显示'],
      answer: '在「设置 → 界面与显示」中切换浅色/深色主题、字号和界面语言，也可以使用文本翻译工具。',
    },
    {
      keys: ['横屏', '旋转', '安卓', '竖屏'],
      answer: '在「设置 → 界面与显示 → 手机自动横屏」开启即可。手机浏览器需要一次用户操作才能全屏并锁定方向；不支持锁定时，页面也会随手机旋转自动适配。',
    },
    {
      keys: ['称号', '等级', '小白', '高手', '大师', '大神'],
      answer: '称号按实际持有模型数量计算：20 台模型小白、40 台模型高手、80 台模型大师、150 台模型大神。愿望清单不计入持有数。',
    },
    {
      keys: ['备份', '导出', '导入', '数据'],
      answer: '在「设置 → 界面与显示 → 数据备份」中可以导出和导入 JSON 备份；工具栏也保留快捷按钮。建议定期导出，避免浏览器或服务器数据丢失。较大的备份会自动分批上传恢复。',
    },
    {
      keys: ['反馈', '人工', '客服', '建议'],
      answer: '可以在「设置 → 帮助与反馈 → 人工反馈」提交问题或建议，反馈会进入管理后台等待人工处理。',
    },
  ];
  const aiAssistantState = {
    drag: null,
    suppressClick: false,
    initialized: false,
  };

  function readPreference(key, fallback) {
    try {
      return window.localStorage.getItem(key) || fallback;
    } catch (error) {
      return fallback;
    }
  }

  function writePreference(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch (error) {
      // Preferences remain for this page only when storage is unavailable.
    }
  }

  function applyDisplayPreferences() {
    const theme = readPreference(THEME_KEY, 'light') === 'dark' ? 'dark' : 'light';
    const fontSize = ['small', 'normal', 'large', 'xlarge'].includes(readPreference(FONT_SIZE_KEY, 'normal'))
      ? readPreference(FONT_SIZE_KEY, 'normal')
      : 'normal';
    const language = readPreference(LANGUAGE_KEY, 'zh') === 'en' ? 'en' : 'zh';
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.fontSize = fontSize;
    document.documentElement.lang = language === 'en' ? 'en' : 'zh-CN';
    document.querySelectorAll('[data-theme-choice]').forEach((button) => {
      button.classList.toggle('is-active', button.dataset.themeChoice === theme);
    });
    document.querySelectorAll('[data-font-choice]').forEach((button) => {
      button.classList.toggle('is-active', button.dataset.fontChoice === fontSize);
    });
    if (els.languageSelect) els.languageSelect.value = language;
    const labels = DISPLAY_LABELS[language];
    [els.settingsProfileTab, els.settingsSecurityTab, els.settingsCircleTab, els.settingsDisplayTab, els.settingsHelpTab]
      .forEach((button, index) => {
        if (button && labels[index]) button.textContent = labels[index];
      });
    applyStaticLanguage(language);
  }

  function setThemePreference(theme) {
    writePreference(THEME_KEY, theme === 'dark' ? 'dark' : 'light');
    applyDisplayPreferences();
  }

  function setFontSizePreference(size) {
    writePreference(FONT_SIZE_KEY, ['small', 'normal', 'large', 'xlarge'].includes(size) ? size : 'normal');
    applyDisplayPreferences();
  }

  function setLanguagePreference(language) {
    writePreference(LANGUAGE_KEY, language === 'en' ? 'en' : 'zh');
    applyDisplayPreferences();
  }

  async function translateTextTool() {
    const text = els.translationInput.value.trim();
    if (!text) {
      els.translationOutput.textContent = '请先输入需要翻译的文本。';
      return;
    }
    const target = els.translationTarget.value === 'zh' ? 'zh-CN' : 'en';
    const source = target === 'en' ? 'zh-CN' : 'en';
    els.translateTextBtn.disabled = true;
    els.translateTextBtn.textContent = '翻译中…';
    els.translationOutput.textContent = '';
    try {
      const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent(`${source}|${target}`)}`;
      const response = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error('翻译服务暂时不可用');
      const payload = await response.json();
      const translated = payload && payload.responseData && payload.responseData.translatedText;
      if (!translated) throw new Error('没有获取到翻译结果');
      els.translationOutput.textContent = translated;
    } catch (error) {
      els.translationOutput.textContent = `翻译失败：${error.message || '请稍后重试'}`;
    } finally {
      els.translateTextBtn.disabled = false;
      els.translateTextBtn.textContent = '翻译';
    }
  }

  async function loadCircleManagement() {
    if (!state.user) return;
    els.settingsCircleStatus.hidden = true;
    try {
      const payload = await apiRequest(API_SOCIAL_POSTS, { timeout: 15000 });
      const ownPosts = (payload.posts || []).filter((post) => post.userId === state.user.id);
      if (!ownPosts.length) {
        els.settingsCircleList.innerHTML = '<p class="settings-empty-note">你还没有发布过模型圈动态。</p>';
        return;
      }
      els.settingsCircleList.innerHTML = ownPosts.map((post) => {
        const text = String(post.text || '').trim() || '（图片动态）';
        const images = Array.isArray(post.images) ? post.images.length : 0;
        return `<article class="settings-circle-item">
          <div class="settings-circle-copy">
            <strong>${escapeHTML(truncate(text, 52))}</strong>
            <span>${formatSocialTime(post.createdAt)} · 赞 ${post.likesCount || 0} · 评论 ${(post.comments || []).length}${images ? ` · ${images} 张图片` : ''}</span>
          </div>
          <button class="text-btn" type="button" data-manage-post-delete="${escapeHTML(post.id)}">删除</button>
        </article>`;
      }).join('');
    } catch (error) {
      els.settingsCircleList.innerHTML = `<p class="settings-empty-note">${escapeHTML(error.message || '模型圈加载失败')}</p>`;
    }
  }

  async function deleteManagedCirclePost(postId) {
    if (!postId || !window.confirm('确定删除这条模型圈动态吗？')) return;
    try {
      await apiRequest(`${API_SOCIAL_POSTS}/${encodeURIComponent(postId)}`, { method: 'DELETE', timeout: 15000 });
      setSettingsStatus(els.settingsCircleStatus, '动态已删除。');
      await loadCircleManagement();
    } catch (error) {
      setSettingsStatus(els.settingsCircleStatus, error.message || '删除失败。', 'error');
    }
  }

  async function loadPrivacySettings() {
    try {
      const payload = await apiRequest(API_AUTH_PRIVACY, { timeout: 15000 });
      const privacy = payload.privacy || {};
      els.circleVisibleToggle.checked = privacy.showCircleToFriends !== false;
      if (els.modelsVisibleToggle) els.modelsVisibleToggle.checked = privacy.showModelsToFriends !== false;
    } catch (error) {
      setSettingsStatus(els.circlePrivacyStatus, error.message || '隐私设置加载失败。', 'error');
    }
  }

  async function saveCirclePrivacy() {
    try {
      const payload = await apiRequest(API_AUTH_PRIVACY, {
        method: 'PUT',
        body: {
          showCircleToFriends: els.circleVisibleToggle.checked,
          showModelsToFriends: els.modelsVisibleToggle ? els.modelsVisibleToggle.checked : true,
        },
        timeout: 15000,
      });
      const privacy = payload.privacy || {};
      els.circleVisibleToggle.checked = privacy.showCircleToFriends !== false;
      if (els.modelsVisibleToggle) els.modelsVisibleToggle.checked = privacy.showModelsToFriends !== false;
      setSettingsStatus(
        els.circlePrivacyStatus,
        privacy.showCircleToFriends
          ? '其他用户现在可以在胶友模型圈和好友模型圈看到你的动态。'
          : '已关闭：你的动态不会出现在胶友模型圈和好友模型圈。',
      );
      if (els.modelsPrivacyStatus) {
        setSettingsStatus(
          els.modelsPrivacyStatus,
          privacy.showModelsToFriends !== false
            ? '好友现在可以查看你已审核的模型档案、照片和制作笔记。'
            : '已关闭：好友无法查看你的模型档案、照片和制作笔记。',
        );
      }
    } catch (error) {
      if (els.modelsPrivacyStatus) setSettingsStatus(els.modelsPrivacyStatus, error.message || '隐私设置保存失败。', 'error');
      setSettingsStatus(els.circlePrivacyStatus, error.message || '隐私设置保存失败。', 'error');
      await loadPrivacySettings();
    }
  }

  function renderTrashList(items) {
    if (!els.settingsTrashList) return;
    if (!items.length) {
      els.settingsTrashList.innerHTML = '<p class="settings-empty-note">回收站是空的。</p>';
      return;
    }
    els.settingsTrashList.innerHTML = items.map((item) => {
      const grade = GRADES[item.grade] || GRADES.OTHER;
      const status = STATUS[item.status] || STATUS.backlog;
      return `
        <article class="trash-item">
          <div class="trash-item-copy">
            <strong>${escapeHTML(item.name || '未命名机体')}</strong>
            <span>${escapeHTML(grade.label)} · ${escapeHTML(item.scale || '无比例')} · ${escapeHTML(status.label)} · 照片 ${Number(item.photoCount) || 0} 张 · ${escapeHTML(formatSocialTime(item.deletedAt))}</span>
          </div>
          <div class="trash-item-actions">
            <button class="btn btn-ghost btn-sm" type="button" data-trash-restore="${escapeHTML(item.trashId)}">恢复</button>
            <button class="btn btn-ghost-danger btn-sm" type="button" data-trash-delete="${escapeHTML(item.trashId)}">彻底删除</button>
          </div>
        </article>
      `;
    }).join('');
  }

  async function loadTrashList() {
    if (!els.settingsTrashList) return;
    if (!isSharedMode()) {
      els.settingsTrashList.innerHTML = '<p class="settings-empty-note">回收站适用于登录后的账户档案。</p>';
      return;
    }
    els.settingsTrashList.innerHTML = '<p class="settings-empty-note">正在加载回收站…</p>';
    try {
      const payload = await apiRequest('/api/trash', { timeout: 12000 });
      renderTrashList(Array.isArray(payload.items) ? payload.items : []);
    } catch (error) {
      if (error.status === 401) {
        window.location.reload();
        return;
      }
      els.settingsTrashList.innerHTML = `<p class="settings-empty-note">${escapeHTML(error.message || '回收站加载失败。')}</p>`;
    }
  }

  async function restoreTrashItem(trashId) {
    if (!trashId) return;
    try {
      const result = await apiRequest(`/api/trash/${encodeURIComponent(trashId)}/restore`, {
        method: 'POST',
        body: {},
        expectedRevision: state.revision,
        timeout: 30000,
      });
      if (state.lastDeleted && state.lastDeleted.trashId === trashId) state.lastDeleted = null;
      applySharedArchive(result);
      setSettingsStatus(els.settingsTrashStatus, '模型档案已恢复。');
      await loadTrashList();
      showToast('已从回收站恢复模型档案');
    } catch (error) {
      if (!(await recoverArchiveConflict(error))) {
        setSettingsStatus(els.settingsTrashStatus, error.message || '恢复失败，请稍后重试。', 'error');
      }
      await loadTrashList();
    }
  }

  async function deleteTrashItem(trashId) {
    if (!trashId) return;
    if (!window.confirm('彻底删除后将无法恢复，确定清除这条档案吗？')) return;
    try {
      const payload = await apiRequest(`/api/trash/${encodeURIComponent(trashId)}`, { method: 'DELETE', timeout: 12000 });
      renderTrashList(Array.isArray(payload.items) ? payload.items : []);
      setSettingsStatus(els.settingsTrashStatus, '回收站记录已彻底删除。');
    } catch (error) {
      setSettingsStatus(els.settingsTrashStatus, error.message || '删除失败，请稍后重试。', 'error');
    }
  }

  async function clearTrash() {
    if (!els.settingsTrashList) return;
    if (!window.confirm('确定清空回收站吗？其中的模型档案和照片都将无法恢复。')) return;
    try {
      await apiRequest('/api/trash', { method: 'DELETE', timeout: 12000 });
      renderTrashList([]);
      setSettingsStatus(els.settingsTrashStatus, '回收站已清空。');
    } catch (error) {
      setSettingsStatus(els.settingsTrashStatus, error.message || '清空失败，请稍后重试。', 'error');
    }
  }

  async function loadBlockedUsers() {
    try {
      const payload = await apiRequest(API_SOCIAL_BLOCKS, { timeout: 15000 });
      const blocked = payload.blocked || [];
      if (!blocked.length) {
        els.blockedUsersList.innerHTML = '<p class="settings-empty-note">没有被拉黑的用户。</p>';
        return;
      }
      els.blockedUsersList.innerHTML = blocked.map((user) => `
        <article class="blocked-user-item">
          ${avatarMarkup(user, 'social-avatar')}
          <div class="settings-circle-copy"><strong>${escapeHTML(socialDisplayName(user))}</strong><span>ID ${escapeHTML(user.friendCode || '—')}</span></div>
          <button class="text-btn" type="button" data-unblock-user="${escapeHTML(user.id)}">解除拉黑</button>
        </article>
      `).join('');
    } catch (error) {
      els.blockedUsersList.innerHTML = `<p class="settings-empty-note">${escapeHTML(error.message || '拉黑列表加载失败')}</p>`;
    }
  }

  async function unblockUser(userId) {
    if (!userId) return;
    try {
      await apiRequest(`${API_SOCIAL_BLOCKS}/${encodeURIComponent(userId)}`, { method: 'DELETE', timeout: 15000 });
      await loadBlockedUsers();
      showToast('已解除拉黑');
    } catch (error) {
      showToast(error.message || '解除拉黑失败', { type: 'error' });
    }
  }

  async function submitFeedback(event) {
    event.preventDefault();
    const text = els.feedbackText.value.trim();
    if (!text) {
      setSettingsStatus(els.feedbackStatus, '请填写反馈内容。', 'error');
      return;
    }
    els.feedbackSubmitBtn.disabled = true;
    try {
      await apiRequest(API_FEEDBACK, {
        method: 'POST',
        body: {
          category: els.feedbackCategory.value,
          text,
          contact: els.feedbackContact.value.trim(),
        },
        timeout: 20000,
      });
      els.feedbackForm.reset();
      setSettingsStatus(els.feedbackStatus, '反馈已提交，感谢你的帮助！');
    } catch (error) {
      setSettingsStatus(els.feedbackStatus, error.message || '反馈提交失败。', 'error');
    } finally {
      els.feedbackSubmitBtn.disabled = false;
    }
  }

  /* -------------------------------------------------------
     Floating AI assistant with draggable avatar
     ------------------------------------------------------- */
  function appendAiMessage(text, role = 'bot') {
    const message = document.createElement('div');
    message.className = `ai-message is-${role}`;
    message.textContent = text;
    els.aiMessages.appendChild(message);
    els.aiMessages.scrollTop = els.aiMessages.scrollHeight;
  }

  function answerAiQuestion(question) {
    const text = String(question || '').trim();
    if (!text) return '';
    const match = AI_FAQ.find((item) => item.keys.some((keyword) => text.includes(keyword)));
    if (match) return match.answer;
    return '我暂时没有找到完全匹配的操作指引。你可以试试：\n· 「设置 → 帮助与反馈 → 人工反馈」提交问题\n· 询问「如何录入模型」「怎么绑定邮箱」「安卓横屏」「好友权限」\n我会继续为你提供站内功能指引。';
  }

  function askAi(question) {
    appendAiMessage(question, 'user');
    els.aiInput.value = '';
    window.setTimeout(() => {
      appendAiMessage(answerAiQuestion(question), 'bot');
    }, 260);
  }

  function openAiAssistant() {
    els.aiAssistantPanel.hidden = false;
    if (!aiAssistantState.initialized) {
      appendAiMessage('你好，我是模型小助手。可以帮你了解录入模型、账号安全、模型圈、好友权限、主题显示和安卓横屏等功能。你想问什么？', 'bot');
      aiAssistantState.initialized = true;
    }
    window.setTimeout(() => els.aiInput.focus({ preventScroll: true }), 80);
  }

  function closeAiAssistant() {
    els.aiAssistantPanel.hidden = true;
  }

  function clampAiPosition(left, top) {
    const rect = els.aiAssistantBtn.getBoundingClientRect();
    const margin = 10;
    return {
      left: Math.max(margin, Math.min(window.innerWidth - rect.width - margin, left)),
      top: Math.max(margin, Math.min(window.innerHeight - rect.height - margin, top)),
    };
  }

  function setAiButtonPosition(left, top) {
    const position = clampAiPosition(left, top);
    els.aiAssistantBtn.style.left = `${position.left}px`;
    els.aiAssistantBtn.style.top = `${position.top}px`;
    els.aiAssistantBtn.style.right = 'auto';
    els.aiAssistantBtn.style.bottom = 'auto';
  }

  function restoreAiPosition() {
    try {
      const saved = JSON.parse(window.localStorage.getItem('gunpla_ai_position') || 'null');
      if (saved && Number.isFinite(saved.left) && Number.isFinite(saved.top)) {
        setAiButtonPosition(saved.left, saved.top);
      }
    } catch (error) {
      // Ignore malformed saved positions.
    }
  }

  function resetAiPosition() {
    els.aiAssistantBtn.style.left = '';
    els.aiAssistantBtn.style.top = '';
    els.aiAssistantBtn.style.right = '';
    els.aiAssistantBtn.style.bottom = '';
    try { window.localStorage.removeItem('gunpla_ai_position'); } catch (error) { /* ignore */ }
  }

  function bindAiAssistantEvents() {
    restoreAiPosition();
    els.aiAssistantBtn.addEventListener('click', (event) => {
      if (aiAssistantState.suppressClick) {
        event.preventDefault();
        return;
      }
      if (els.aiAssistantPanel.hidden) openAiAssistant();
      else closeAiAssistant();
    });
    els.aiAssistantBtn.addEventListener('dblclick', resetAiPosition);
    els.aiAssistantBtn.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      const rect = els.aiAssistantBtn.getBoundingClientRect();
      aiAssistantState.drag = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        left: rect.left,
        top: rect.top,
        moved: false,
      };
      els.aiAssistantBtn.setPointerCapture(event.pointerId);
      els.aiAssistantBtn.classList.add('is-dragging');
    });
    els.aiAssistantBtn.addEventListener('pointermove', (event) => {
      const drag = aiAssistantState.drag;
      if (!drag || drag.pointerId !== event.pointerId) return;
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
      if (drag.moved) {
        event.preventDefault();
        setAiButtonPosition(drag.left + dx, drag.top + dy);
      }
    });
    els.aiAssistantBtn.addEventListener('pointerup', (event) => {
      const drag = aiAssistantState.drag;
      if (!drag || drag.pointerId !== event.pointerId) return;
      aiAssistantState.drag = null;
      els.aiAssistantBtn.classList.remove('is-dragging');
      try { els.aiAssistantBtn.releasePointerCapture(event.pointerId); } catch (error) { /* ignore */ }
      if (drag.moved) {
        aiAssistantState.suppressClick = true;
        const rect = els.aiAssistantBtn.getBoundingClientRect();
        setAiButtonPosition(rect.left, rect.top);
        try {
          window.localStorage.setItem('gunpla_ai_position', JSON.stringify({ left: rect.left, top: rect.top }));
        } catch (error) {
          // Position is still applied for this page.
        }
        window.setTimeout(() => { aiAssistantState.suppressClick = false; }, 50);
      }
    });
    els.aiAssistantBtn.addEventListener('pointercancel', () => {
      aiAssistantState.drag = null;
      els.aiAssistantBtn.classList.remove('is-dragging');
    });
    els.aiAssistantClose.addEventListener('click', closeAiAssistant);
    els.aiForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const question = els.aiInput.value.trim();
      if (question) askAi(question);
    });
    els.aiQuickActions.addEventListener('click', (event) => {
      const button = event.target.closest('[data-ai-question]');
      if (button) askAi(button.dataset.aiQuestion);
    });
    window.addEventListener('resize', () => {
      if (!els.aiAssistantBtn.style.left) return;
      const rect = els.aiAssistantBtn.getBoundingClientRect();
      setAiButtonPosition(rect.left, rect.top);
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !els.aiAssistantPanel.hidden) closeAiAssistant();
    });
  }

  function setSettingsStatus(element, message, type = 'success') {
    if (!element) return;
    element.textContent = message || '';
    element.hidden = !message;
    element.classList.toggle('is-error', type === 'error');
  }

  async function saveAccountSettings() {
    if (!state.user || els.accountSaveBtn.disabled) return;
    const friendCode = els.settingsFriendCode.value.trim();
    if (!/^[A-Za-z0-9]{4,20}$/.test(friendCode)) {
      setSettingsStatus(els.accountStatus, '唯一ID只能使用大小写字母和数字，长度 4–20 位。', 'error');
      return;
    }
    els.accountSaveBtn.disabled = true;
    els.accountSaveBtn.textContent = '保存中…';
    try {
      const payload = await apiRequest(API_AUTH_ACCOUNT, {
        method: 'PUT',
        body: { friendCode },
        timeout: 15000,
      });
      state.user = payload.user;
      configureAccountUi();
      fillPersonalCenterFields();
      setSettingsStatus(els.accountStatus, '个人资料已保存。');
      showToast('个人资料已更新');
    } catch (error) {
      if (error.status === 401) {
        window.location.reload();
        return;
      }
      setSettingsStatus(els.accountStatus, error.message || '保存失败，请稍后重试。', 'error');
    } finally {
      els.accountSaveBtn.disabled = false;
      els.accountSaveBtn.textContent = '保存资料';
    }
  }

  function startEmailCodeCooldown(button, seconds = 60) {
    if (!button) return;
    const original = button.dataset.originalText || button.textContent;
    button.dataset.originalText = original;
    button.dataset.cooldown = 'true';
    let remaining = seconds;
    button.textContent = `${remaining} 秒后重发`;
    button.disabled = true;
    const timer = window.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        window.clearInterval(timer);
        button.disabled = false;
        button.textContent = original;
        button.dataset.cooldown = 'false';
        return;
      }
      button.textContent = `${remaining} 秒后重发`;
    }, 1000);
  }

  async function requestEmailBindingCode() {
    if (!state.user || els.sendEmailCodeBtn.disabled) return;
    const email = els.bindEmailInput.value.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) {
      setSettingsStatus(els.emailBindStatus, '请输入有效的邮箱地址。', 'error');
      return;
    }
    setSettingsStatus(els.emailBindStatus, '正在发送验证码…');
    els.sendEmailCodeBtn.disabled = true;
    try {
      await apiRequest(API_AUTH_EMAIL_REQUEST, {
        method: 'POST',
        body: { email },
        timeout: 20000,
      });
      setSettingsStatus(els.emailBindStatus, '验证码已发送，请检查邮箱和垃圾邮件。');
      els.bindEmailCode.focus({ preventScroll: true });
      startEmailCodeCooldown(els.sendEmailCodeBtn, 60);
    } catch (error) {
      setSettingsStatus(els.emailBindStatus, error.message || '验证码发送失败。', 'error');
      els.sendEmailCodeBtn.disabled = false;
    }
  }

  async function verifyEmailBinding() {
    if (!state.user || els.verifyEmailBtn.disabled) return;
    const email = els.bindEmailInput.value.trim();
    const code = els.bindEmailCode.value.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) {
      setSettingsStatus(els.emailBindStatus, '请输入有效的邮箱地址。', 'error');
      return;
    }
    if (!/^\d{6}$/.test(code)) {
      setSettingsStatus(els.emailBindStatus, '请输入 6 位邮箱验证码。', 'error');
      return;
    }
    els.verifyEmailBtn.disabled = true;
    try {
      const payload = await apiRequest(API_AUTH_EMAIL_VERIFY, {
        method: 'POST',
        body: { email, code },
        timeout: 20000,
      });
      state.user = payload.user;
      configureAccountUi();
      if (els.settingsEmail) els.settingsEmail.value = `${state.user.email}（已验证）`;
      els.bindEmailInput.value = '';
      els.bindEmailCode.value = '';
      setSettingsStatus(els.emailBindStatus, '邮箱绑定成功，现在可以通过邮箱找回密码。');
      showToast('邮箱绑定成功');
    } catch (error) {
      setSettingsStatus(els.emailBindStatus, error.message || '邮箱验证失败。', 'error');
    } finally {
      els.verifyEmailBtn.disabled = false;
    }
  }

  /* -------------------------------------------------------
     Friends
     ------------------------------------------------------- */
  function avatarMarkup(user, className = 'social-avatar', { presence = false } = {}) {
    const safe = safeImageUrl(user && user.avatar);
    const initial = escapeHTML(avatarInitial(user && user.username));
    const online = Boolean(user && user.online);
    const presenceClass = presence ? ` presence-avatar ${online ? 'is-online' : 'is-offline'}` : '';
    const dot = presence ? '<i class="presence-dot" aria-hidden="true"></i>' : '';
    return `<span class="${className}${presenceClass}">${safe
      ? `<img src="${escapeHTML(safe)}" alt="">`
      : `<span>${initial}</span>`}${dot}</span>`;
  }

  function socialDisplayName(user) {
    if (!user) return '未知用户';
    return user.remark || user.username || '未知用户';
  }

  function formatSocialTime(value) {
    const time = Date.parse(String(value || ''));
    if (Number.isNaN(time)) return '';
    try {
      return new Date(time).toLocaleString('zh-CN', {
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch (error) {
      return '';
    }
  }

  function bindFriendsEvents() {
    els.friendsBtn.addEventListener('click', openFriendsDialog);
    els.friendsTabs.addEventListener('click', (event) => {
      const button = event.target.closest('[data-friends-tab]');
      if (!button) return;
      setFriendsTab(button.dataset.friendsTab);
    });
    els.friendAddForm.addEventListener('submit', sendFriendRequest);
    els.friendRequestList.addEventListener('click', (event) => {
      const button = event.target.closest('[data-friend-response]');
      if (!button) return;
      handleFriendRequestAction(button.dataset.requestId, button.dataset.friendResponse);
    });
    els.friendsList.addEventListener('click', (event) => {
      const chatButton = event.target.closest('[data-friend-chat]');
      if (chatButton) {
        openChat(chatButton.dataset.friendChat);
        return;
      }
      const remarkButton = event.target.closest('[data-friend-remark]');
      if (remarkButton) {
        editFriendRemark(remarkButton.dataset.friendRemark);
        return;
      }
      const card = event.target.closest('[data-friend-id]');
      if (card) openFriendProfile(card.dataset.friendId);
    });
    els.homeFriendPicker.addEventListener('click', (event) => {
      const chip = event.target.closest('[data-home-friend-id]');
      if (!chip) return;
      const friendId = chip.dataset.homeFriendId;
      if (!friendId || friendId === state.homeFriendId) return;
      state.homeFriendId = friendId;
      state.homeFriendVisible = true;
      state.homeFriendModelsFor = '';
      renderHomeFriendArchives();
    });
    els.homeFriendModels.addEventListener('click', (event) => {
      const openAll = event.target.closest('[data-home-friend-open]');
      if (openAll) {
        openHomeFriendModels(openAll.dataset.homeFriendOpen).catch(() => {});
        return;
      }
      const retry = event.target.closest('[data-home-friend-retry]');
      if (retry) {
        loadHomeFriendModels(retry.dataset.homeFriendRetry).catch(() => {});
        return;
      }
      const modelCard = event.target.closest('[data-friend-model-id]');
      if (modelCard) {
        openFriendModelDetail(state.homeFriendId, modelCard.dataset.friendModelId);
      }
    });
    els.homeFriendModels.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const modelCard = event.target.closest('[data-friend-model-id]');
      if (!modelCard) return;
      event.preventDefault();
      openFriendModelDetail(state.homeFriendId, modelCard.dataset.friendModelId);
    });
    els.friendProfileContent.addEventListener('click', (event) => {
      const chatButton = event.target.closest('[data-friend-chat]');
      if (chatButton) {
        openChat(chatButton.dataset.friendChat);
        return;
      }
      const viewButton = event.target.closest('[data-friend-view]');
      if (viewButton) {
        const view = viewButton.dataset.friendView;
        els.friendProfileContent.querySelectorAll('[data-friend-view]').forEach((button) => {
          const active = button.dataset.friendView === view;
          button.classList.toggle('is-active', active);
          button.setAttribute('aria-selected', String(active));
        });
        els.friendProfileContent.querySelectorAll('[data-friend-panel]').forEach((panel) => {
          panel.hidden = panel.dataset.friendPanel !== view;
        });
        if (view === 'models' && state.friendModelsLoadedFor !== state.selectedFriendId && !state.friendModelsLoading) {
          loadFriendModels(state.selectedFriendId).catch(() => {});
        }
        return;
      }
      if (event.target.closest('[data-friend-models-more]')) {
        loadFriendModels(state.selectedFriendId, { append: true }).catch(() => {});
        return;
      }
      if (event.target.closest('[data-friend-models-retry]')) {
        loadFriendModels(state.selectedFriendId, { append: state.friendProfileModels.length > 0 }).catch(() => {});
        return;
      }
      const modelCard = event.target.closest('[data-friend-model-id]');
      if (modelCard) {
        openFriendModelDetail(state.selectedFriendId, modelCard.dataset.friendModelId);
        return;
      }
      const reportButton = event.target.closest('[data-friend-report]');
      if (reportButton) {
        reportFriend(reportButton.dataset.friendReport);
        return;
      }
      const blockButton = event.target.closest('[data-friend-block]');
      if (blockButton) {
        blockFriend(blockButton.dataset.friendBlock);
        return;
      }
      if (event.target.closest('[data-friend-back]')) {
        state.selectedFriendId = null;
        state.friendProfile = null;
        setFriendsTab('list');
      }
    });
    els.friendsDialog.addEventListener('close', () => {
      state.selectedFriendId = null;
      state.friendProfile = null;
    });
  }

  async function openFriendsDialog() {
    if (!state.user) return;
    openDialog(els.friendsDialog);
    await refreshSocialOverview();
    const overview = state.socialOverview;
    setFriendsTab(overview && overview.unread > 0 ? 'requests' : 'list');
  }

  async function refreshSocialOverview({ silent = false } = {}) {
    if (!state.user) return;
    try {
      const overview = await apiRequest(API_SOCIAL_OVERVIEW, { timeout: 15000 });
      state.socialOverview = overview;
      updateFriendBadge();
      renderFriendRequests();
      renderFriendsList();
      renderHomeFriendArchives();
      if (els.settingsMailNote) {
        els.settingsMailNote.textContent = overview.mailConfigured
          ? '外部邮件通知已配置；站内好友申请也会同步显示。'
          : '站内好友申请可用；外部邮件需服务器配置 SMTP 后才会发送。';
      }
      if (els.friendsMailState) {
        els.friendsMailState.textContent = overview.mailConfigured ? '站内 + 邮箱' : '站内通知';
      }
    } catch (error) {
      if (!silent && els.friendRequestList) {
        els.friendRequestList.innerHTML = `<p class="social-empty">好友信息加载失败：${escapeHTML(error.message || '请稍后重试')}</p>`;
      }
    }
  }

  function renderHomeFriendArchives() {
    if (!els.homeFriendPicker || !els.homeFriendModels) return;
    const friends = (state.socialOverview && state.socialOverview.friends) || [];
    if (!friends.length) {
      state.homeFriendId = '';
      state.homeFriendModels = [];
      state.homeFriendModelsFor = '';
      els.homeFriendMeta.textContent = '暂无好友';
      els.homeFriendPicker.innerHTML = '<p class="social-empty">添加好友后，可以在这里直接选择查看对方的模型档案。</p>';
      els.homeFriendModels.innerHTML = '';
      return;
    }
    if (!friends.some((friend) => friend.id === state.homeFriendId)) {
      state.homeFriendId = friends[0].id;
    }
    els.homeFriendMeta.textContent = `${friends.length} 位好友 · 选择查看`;
    els.homeFriendPicker.innerHTML = friends.map((friend) => {
      const active = friend.id === state.homeFriendId;
      return `<button class="home-friend-chip ${active ? 'is-active' : ''}" type="button" data-home-friend-id="${escapeHTML(friend.id)}" aria-pressed="${active}">
        ${avatarMarkup(friend, 'social-avatar home-friend-avatar')}
        <span>${escapeHTML(socialDisplayName(friend))}</span>
      </button>`;
    }).join('');
    if (state.homeFriendModelsFor !== state.homeFriendId && state.homeFriendVisible) {
      loadHomeFriendModels(state.homeFriendId).catch(() => {});
    }
  }

  function setupHomeFriendObserver() {
    if (!els.friendArchivesSection) return;
    if (state.homeFriendObserver || state.homeFriendVisible) return;
    if (!('IntersectionObserver' in window)) {
      state.homeFriendVisible = true;
      return;
    }
    state.homeFriendObserver = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      state.homeFriendVisible = true;
      if (state.homeFriendObserver) {
        state.homeFriendObserver.disconnect();
        state.homeFriendObserver = null;
      }
      if (state.homeFriendId && state.homeFriendModelsFor !== state.homeFriendId) {
        loadHomeFriendModels(state.homeFriendId).catch(() => {});
      }
    }, { rootMargin: '320px 0px' });
    state.homeFriendObserver.observe(els.friendArchivesSection);
  }

  async function loadHomeFriendModels(friendId) {
    if (!friendId || !els.homeFriendModels) return;
    const requestToken = `${friendId}:${Date.now()}`;
    state.homeFriendModelsRequest = requestToken;
    state.homeFriendModelsFor = friendId;
    els.homeFriendModels.classList.add('is-loading');
    els.homeFriendModels.innerHTML = '<p class="social-empty">正在加载好友模型档案…</p>';
    try {
      const payload = await apiRequest(`/api/social/friends/${encodeURIComponent(friendId)}/models?limit=8&offset=0`, { timeout: 12000 });
      if (state.homeFriendModelsRequest !== requestToken || state.homeFriendId !== friendId) return;
      const models = Array.isArray(payload.models) ? payload.models : [];
      const total = Number(payload.total) || models.length;
      state.homeFriendModels = models;
      if (!models.length) {
        els.homeFriendModels.innerHTML = '<p class="social-empty">对方模型库里还没有档案。</p>';
        return;
      }
      els.homeFriendModels.innerHTML = `
        ${renderFriendModelCards(models)}
        <div class="home-friend-archive-foot">
          <span>已显示 ${models.length} / ${total} 台</span>
          <button class="text-btn" type="button" data-home-friend-open="${escapeHTML(friendId)}">查看全部档案 →</button>
        </div>
      `;
    } catch (error) {
      if (state.homeFriendModelsRequest !== requestToken) return;
      els.homeFriendModels.innerHTML = `<p class="social-empty">${escapeHTML(error.message || '好友模型档案加载失败')}</p>
        <div class="home-friend-archive-foot"><button class="text-btn" type="button" data-home-friend-retry="${escapeHTML(friendId)}">重新加载</button></div>`;
    } finally {
      els.homeFriendModels.classList.remove('is-loading');
    }
  }

  async function openHomeFriendModels(friendId) {
    if (!friendId) return;
    await openFriendsDialog();
    setFriendsTab('list');
    await openFriendProfile(friendId, { view: 'models' });
  }

  function updateFriendBadge() {
    const requestCount = state.socialOverview ? Number(state.socialOverview.unread || 0) : 0;
    const chatCount = state.socialOverview ? Number(state.socialOverview.chatUnread || 0) : 0;
    const count = requestCount + chatCount;
    if (els.friendBadge) {
      els.friendBadge.textContent = String(count > 99 ? '99+' : count);
      els.friendBadge.hidden = count <= 0;
    }
    if (els.friendsRequestCount) {
      els.friendsRequestCount.textContent = String(requestCount > 99 ? '99+' : requestCount);
      els.friendsRequestCount.hidden = requestCount <= 0;
    }
  }

  function setFriendsTab(tab) {
    const allowed = new Set(['requests', 'list', 'add']);
    if (!allowed.has(tab)) tab = 'list';
    state.selectedFriendId = tab === 'list' ? state.selectedFriendId : null;
    els.friendsTabs.querySelectorAll('[data-friends-tab]').forEach((button) => {
      const active = button.dataset.friendsTab === tab;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    els.friendsRequestsPanel.hidden = tab !== 'requests';
    els.friendsListPanel.hidden = tab !== 'list';
    els.friendAddPanel.hidden = tab !== 'add';
    els.friendsProfilePanel.hidden = true;
  }

  function renderFriendRequests() {
    if (!els.friendRequestList) return;
    const requests = (state.socialOverview && state.socialOverview.incoming) || [];
    if (!requests.length) {
      els.friendRequestList.innerHTML = '<p class="social-empty">暂无好友申请。把唯一ID发给朋友，或到「添加好友」中发送申请。</p>';
      return;
    }
    els.friendRequestList.innerHTML = requests.map((request) => {
      const sender = request.fromUser || {};
      return `
        <article class="friend-request-card">
          ${avatarMarkup(sender)}
          <div class="friend-request-body">
            <div class="friend-request-title">
              <strong>${escapeHTML(sender.username || '未知用户')}</strong>
              <span>ID ${escapeHTML(sender.friendCode || '—')}</span>
            </div>
            <p class="friend-request-time">${escapeHTML(formatSocialTime(request.createdAt))} · 好友申请</p>
            ${request.message ? `<p class="friend-request-message">“${escapeHTML(request.message)}”</p>` : ''}
            <div class="friend-request-actions">
              <button class="btn btn-primary btn-sm" type="button" data-friend-response="accept" data-request-id="${escapeHTML(request.id)}">同意</button>
              <button class="btn btn-ghost btn-sm" type="button" data-friend-response="reject" data-request-id="${escapeHTML(request.id)}">拒绝</button>
            </div>
          </div>
        </article>
      `;
    }).join('');
  }

  function renderFriendsList() {
    if (!els.friendsList) return;
    const friends = (state.socialOverview && state.socialOverview.friends) || [];
    if (els.friendsCount) els.friendsCount.textContent = `${friends.length} 位`;
    if (!friends.length) {
      els.friendsList.innerHTML = '<p class="social-empty">还没有好友。发送好友申请，或把你的唯一ID分享给朋友。</p>';
      return;
    }
    els.friendsList.innerHTML = friends.map((friend) => `
      <article class="friend-card" data-friend-id="${escapeHTML(friend.id)}" tabindex="0">
        ${avatarMarkup(friend, 'social-avatar social-avatar-lg', { presence: true })}
        <div class="friend-card-body">
          <strong>${escapeHTML(socialDisplayName(friend))}</strong>
          <span>${escapeHTML(friend.username || '')} · ID ${escapeHTML(friend.friendCode || '—')} · <b class="friend-presence-label ${friend.online ? 'is-online' : 'is-offline'}">${friend.online ? '在线' : '离线'}</b></span>
          ${friend.unread > 0 ? `<span class="friend-unread">${friend.unread} 条新消息</span>` : ''}
        </div>
        <div class="friend-card-actions">
          <button class="text-btn" type="button" data-friend-chat="${escapeHTML(friend.id)}">聊天</button>
          <button class="text-btn" type="button" data-friend-remark="${escapeHTML(friend.id)}">备注</button>
          <span class="friend-card-enter">查看主页</span>
        </div>
      </article>
    `).join('');
  }

  async function sendFriendRequest(event) {
    event.preventDefault();
    setSettingsStatus(els.friendAddError, '');
    setSettingsStatus(els.friendAddStatus, '');
    const code = els.friendCodeInput.value.trim();
    if (!/^[A-Za-z0-9]{4,20}$/.test(code)) {
      setSettingsStatus(els.friendAddError, '请输入对方 4–20 位字母或数字的唯一ID。', 'error');
      return;
    }
    els.friendAddBtn.disabled = true;
    els.friendAddBtn.textContent = '发送中…';
    try {
      const payload = await apiRequest(API_SOCIAL_FRIEND_REQUEST, {
        method: 'POST',
        body: { friendCode: code, message: els.friendMessageInput.value.trim() },
        timeout: 20000,
      });
      setSettingsStatus(els.friendAddStatus, payload.emailSent
        ? '好友申请已发送，对方会收到邮件和站内通知。'
        : '好友申请已发送，对方会在站内申请邮件中看到。');
      els.friendCodeInput.value = '';
      els.friendMessageInput.value = '';
      await refreshSocialOverview({ silent: true });
    } catch (error) {
      if (error.status === 401) {
        window.location.reload();
        return;
      }
      setSettingsStatus(els.friendAddError, error.message || '好友申请发送失败。', 'error');
    } finally {
      els.friendAddBtn.disabled = false;
      els.friendAddBtn.textContent = '发送好友申请';
    }
  }

  async function handleFriendRequestAction(requestId, action) {
    if (!requestId || !['accept', 'reject'].includes(action)) return;
    try {
      const payload = await apiRequest(API_SOCIAL_FRIEND_RESPOND, {
        method: 'POST',
        body: { requestId, action },
        timeout: 20000,
      });
      showToast(action === 'accept' ? '已添加好友' : '已拒绝好友申请');
      if (payload.emailSent) showToast('处理结果已发送到对方邮箱');
      await refreshSocialOverview({ silent: true });
      if (action === 'accept') setFriendsTab('list');
    } catch (error) {
      showToast(error.message || '处理好友申请失败', { type: 'error' });
    }
  }

  async function reportFriend(friendId) {
    const friend = ((state.socialOverview && state.socialOverview.friends) || []).find((item) => item.id === friendId);
    if (!friend) return;
    const reason = window.prompt(`举报「${socialDisplayName(friend)}」的原因`, '');
    if (reason === null) return;
    if (!reason.trim()) {
      showToast('请填写举报原因', { type: 'error' });
      return;
    }
    try {
      await apiRequest(API_SOCIAL_REPORTS, {
        method: 'POST',
        body: { userId: friendId, reason: reason.trim() },
        timeout: 15000,
      });
      showToast('举报已提交，管理员会尽快处理');
    } catch (error) {
      showToast(error.message || '举报提交失败', { type: 'error' });
    }
  }

  async function blockFriend(friendId) {
    const friend = ((state.socialOverview && state.socialOverview.friends) || []).find((item) => item.id === friendId);
    if (!friend) return;
    if (!window.confirm(`确定拉黑「${socialDisplayName(friend)}」吗？\n拉黑后会解除好友关系，并阻止对方再次申请或发送消息。`)) return;
    try {
      await apiRequest(API_SOCIAL_BLOCKS, {
        method: 'POST',
        body: { userId: friendId },
        timeout: 15000,
      });
      state.selectedFriendId = null;
      state.friendProfile = null;
      await refreshSocialOverview({ silent: true });
      setFriendsTab('list');
      showToast('已拉黑该用户');
    } catch (error) {
      showToast(error.message || '拉黑失败', { type: 'error' });
    }
  }

  async function editFriendRemark(friendId) {
    const friend = ((state.socialOverview && state.socialOverview.friends) || []).find((item) => item.id === friendId);
    if (!friend) return;
    const next = window.prompt('设置好友备注（留空恢复用户名）', friend.remark || '');
    if (next === null) return;
    try {
      await apiRequest(API_SOCIAL_FRIEND_REMARK, {
        method: 'PUT',
        body: { friendId, remark: next.trim() },
        timeout: 15000,
      });
      await refreshSocialOverview({ silent: true });
      if (state.selectedFriendId === friendId) await openFriendProfile(friendId);
      showToast('好友备注已更新');
    } catch (error) {
      showToast(error.message || '备注保存失败', { type: 'error' });
    }
  }

  async function openFriendProfile(friendId, { view = 'circle' } = {}) {
    if (!friendId) return;
    state.selectedFriendId = friendId;
    els.friendsRequestsPanel.hidden = true;
    els.friendsListPanel.hidden = true;
    els.friendAddPanel.hidden = true;
    els.friendsProfilePanel.hidden = false;
    els.friendsTabs.querySelectorAll('[data-friends-tab]').forEach((button) => {
      button.classList.remove('is-active');
      button.setAttribute('aria-selected', 'false');
    });
    els.friendProfileContent.innerHTML = '<p class="social-empty">正在加载好友主页…</p>';
    try {
      const payload = await apiRequest(`/api/social/friends/${encodeURIComponent(friendId)}`, { timeout: 12000 });
      state.friendProfile = payload.friend;
      state.friendProfilePosts = payload.posts || [];
      state.friendProfileModels = [];
      state.friendModelsTotal = Number(payload.modelCount) || 0;
      state.friendModelsLoadedFor = '';
      state.friendModelsLoading = false;
      state.friendModelsHasMore = false;
      const friend = payload.friend;
      const circleVisible = payload.circleVisible !== false;
      const modelsVisible = payload.modelsVisible !== false;
      if (view === 'models' && !modelsVisible) view = 'circle';
      els.friendProfileContent.innerHTML = `
        <button class="text-btn friend-profile-back" type="button" data-friend-back>← 返回好友列表</button>
        <header class="friend-profile-head">
          ${avatarMarkup(friend, 'social-avatar social-avatar-xl', { presence: true })}
          <div>
            <h3>${escapeHTML(socialDisplayName(friend))}</h3>
            <p>${escapeHTML(friend.username || '')} · ID ${escapeHTML(friend.friendCode || '—')} · <b class="friend-presence-label ${friend.online ? 'is-online' : 'is-offline'}">${friend.online ? '在线' : '离线'}</b></p>
            <p class="friend-profile-since">成为好友：${escapeHTML(formatSocialTime(friend.since))}</p>
          </div>
          <div class="friend-profile-actions">
            <button class="btn btn-primary btn-sm friend-profile-chat" type="button" data-friend-chat="${escapeHTML(friend.id)}">发消息</button>
            <button class="btn btn-ghost btn-sm" type="button" data-friend-report="${escapeHTML(friend.id)}">举报</button>
            <button class="btn btn-ghost-danger btn-sm" type="button" data-friend-block="${escapeHTML(friend.id)}">拉黑</button>
          </div>
        </header>
        <div class="friend-profile-tabs" role="tablist" aria-label="好友内容">
          <button class="friend-profile-tab is-active" type="button" data-friend-view="circle" role="tab" aria-selected="true">模型圈 <b>${state.friendProfilePosts.length}</b></button>
          <button class="friend-profile-tab" type="button" data-friend-view="models" role="tab" aria-selected="false" ${modelsVisible ? '' : 'disabled'}>模型档案 <b data-friend-model-count>${state.friendModelsTotal}</b></button>
        </div>
        <div data-friend-panel="circle">
          ${circleVisible
            ? `<div class="friend-profile-feed-head"><p class="section-kicker">FRIEND'S CIRCLE</p><span>${payload.posts.length} 条动态</span></div>
               <div class="circle-feed friend-circle-feed" id="friendProfileFeed"></div>`
            : '<div class="social-empty friend-circle-private">对方已关闭好友查看模型圈。</div>'}
        </div>
        <div data-friend-panel="models" hidden>
          ${modelsVisible
            ? '<div id="friendProfileModels"><p class="social-empty">点击「模型档案」页签加载对方模型。</p></div>'
            : '<div class="social-empty friend-models-private">对方已关闭模型档案查看权限。</div>'}
        </div>
      `;
      if (circleVisible) {
        renderSocialPostCards(payload.posts, document.getElementById('friendProfileFeed'), { allowDelete: false });
      }
      if (view === 'models' && modelsVisible) {
        const modelsTab = els.friendProfileContent.querySelector('[data-friend-view="models"]');
        if (modelsTab) modelsTab.click();
      }
    } catch (error) {
      if (error.status === 401) {
        window.location.reload();
        return;
      }
      els.friendProfileContent.innerHTML = `<p class="social-empty">${escapeHTML(error.message || '好友主页加载失败')}</p>`;
    }
  }

  function paintFriendModelsPanel(container) {
    if (!container) return;
    const count = document.querySelector('[data-friend-model-count]');
    if (count) count.textContent = String(state.friendModelsTotal);
    const more = state.friendModelsHasMore
      ? `<div class="friend-models-more"><button class="text-btn" type="button" data-friend-models-more>加载更多（已显示 ${state.friendProfileModels.length} / ${state.friendModelsTotal}）</button></div>`
      : '';
    container.innerHTML = `${renderFriendModelCards(state.friendProfileModels)}${more}`;
  }

  async function loadFriendModels(friendId, { append = false } = {}) {
    const container = document.getElementById('friendProfileModels');
    if (!container) return;
    if (state.friendModelsLoading) return;
    state.friendModelsLoading = true;
    state.friendModelsLoadedFor = friendId;
    const cached = !append ? state.friendModelsCache[friendId] : null;
    const offset = append ? state.friendProfileModels.length : 0;
    if (!append) {
      state.friendProfileModels = cached ? cached.models.slice() : [];
      state.friendModelsTotal = cached ? cached.total : state.friendModelsTotal;
      state.friendModelsHasMore = cached ? cached.hasMore : false;
      if (cached) {
        paintFriendModelsPanel(container);
      } else {
        container.innerHTML = '<p class="social-empty">正在加载模型档案…</p>';
      }
    }
    container.classList.add('is-loading');
    try {
      const payload = await apiRequest(`/api/social/friends/${encodeURIComponent(friendId)}/models?limit=16&offset=${offset}`, { timeout: 12000 });
      if (state.selectedFriendId !== friendId || !document.getElementById('friendProfileModels')) return;
      const models = Array.isArray(payload.models) ? payload.models : [];
      state.friendProfileModels = append ? [...state.friendProfileModels, ...models] : models;
      state.friendModelsTotal = Number(payload.total) || state.friendProfileModels.length;
      state.friendModelsHasMore = Boolean(payload.hasMore);
      state.friendModelsCache[friendId] = {
        models: state.friendProfileModels.slice(),
        total: state.friendModelsTotal,
        hasMore: state.friendModelsHasMore,
        at: Date.now(),
      };
      paintFriendModelsPanel(container);
    } catch (error) {
      if (state.selectedFriendId !== friendId) return;
      if (state.friendProfileModels.length) {
        container.insertAdjacentHTML('beforeend', `<div class="friend-models-more"><button class="text-btn" type="button" data-friend-models-retry>刷新失败，点击重试</button></div>`);
      } else {
        container.innerHTML = `<p class="social-empty">${escapeHTML(error.message || '模型档案加载失败')}</p><div class="friend-models-more"><button class="text-btn" type="button" data-friend-models-retry>重新加载</button></div>`;
      }
    } finally {
      state.friendModelsLoading = false;
      container.classList.remove('is-loading');
    }
  }

  function renderFriendModelCards(models) {
    if (!models || !models.length) {
      return '<p class="social-empty">对方的模型库还没有档案。</p>';
    }
    return `<div class="friend-model-grid">${models.map((model) => {
      const grade = GRADES[model.grade] || GRADES.OTHER;
      const status = STATUS[model.status] || STATUS.backlog;
      return `<article class="friend-model-card" data-friend-model-id="${escapeHTML(model.id)}" tabindex="0">
        <div class="friend-model-cover" style="--grade-color:${grade.color}">${coverMarkup(model)}</div>
        <div class="friend-model-body">
          <p class="friend-model-series">${escapeHTML(model.series || '出处未记录')}</p>
          <h4>${escapeHTML(model.name || '未命名机体')}</h4>
          <div class="friend-model-meta"><span>${escapeHTML(grade.label)} · ${escapeHTML(model.scale || '无比例')}</span><em class="status-pill status-${escapeHTML(model.status)}">${escapeHTML(status.label)}</em></div>
        </div>
      </article>`;
    }).join('')}</div>`;
  }

  function progressStepsMarkup(stages) {
    const selected = new Set(Array.isArray(stages) ? stages : []);
    return `<div class="progress-steps">${PROGRESS_STAGES.map((stage) => (
      `<span class="progress-step${selected.has(stage) ? ' is-done' : ''}">${escapeHTML(stage)}</span>`
    )).join('')}</div>`;
  }

  async function openFriendModelDetail(friendId, kitId) {
    if (!friendId || !kitId) return;
    els.detailContent.innerHTML = '<p class="social-empty">正在加载好友模型档案…</p>';
    openDialog(els.detailDialog);
    try {
      const payload = await apiRequest(`/api/social/friends/${encodeURIComponent(friendId)}/models/${encodeURIComponent(kitId)}`, { timeout: 20000 });
      const model = payload.model;
      const grade = GRADES[model.grade] || GRADES.OTHER;
      const status = STATUS[model.status] || STATUS.backlog;
      const photos = (Array.isArray(model.photos) ? model.photos : []).map(safeImageUrl).filter(Boolean);
      state.friendDetailPhotos = photos;
      els.detailContent.innerHTML = `
        <div class="detail-layout">
          <div class="detail-cover" style="--grade-color:${grade.color}">
            ${coverMarkup(model)}
            <div class="detail-cover-meta"><span>FRIEND'S ARCHIVE</span><span>${escapeHTML(grade.label)} / ${escapeHTML(model.scale || 'NO SCALE')}</span></div>
          </div>
          <div class="detail-body">
            <div class="detail-badges">
              <span class="grade-pill" style="--grade-color:${grade.color}">${escapeHTML(grade.label)}</span>
              <span class="status-pill status-${escapeHTML(model.status)}">${escapeHTML(status.label)}</span>
            </div>
            <h2>${escapeHTML(model.name || '未命名机体')}</h2>
            <p class="detail-series">${escapeHTML(model.series || '作品出处未记录')}</p>
            <div class="detail-rating">${starsMarkup(Number(model.rating) || 0)}<span>${Number(model.rating) > 0 ? `${Number(model.rating).toFixed(1)} / 5` : '尚未评分'}</span></div>
            <div class="detail-specs">
              <div class="spec-item"><span>GRADE / 级别</span><strong>${escapeHTML(grade.name)}</strong></div>
              <div class="spec-item"><span>SCALE / 比例</span><strong>${escapeHTML(model.scale || '无比例')}</strong></div>
              <div class="spec-item"><span>BUILD / 完成日期</span><strong>${escapeHTML(model.buildDate || '—')}</strong></div>
              <div class="spec-item"><span>UPDATED / 最近更新</span><strong>${escapeHTML(formatSocialTime(model.updatedAt || model.createdAt))}</strong></div>
            </div>
            <div class="detail-progress"><h4>PROGRESS / 制作进度</h4>${progressStepsMarkup(model.progress)}</div>
            <div class="detail-notes"><h4>NOTES / 制作笔记</h4><p class="${model.notes ? '' : 'is-empty'}">${escapeHTML(model.notes || '对方没有留下制作笔记。')}</p></div>
            ${photos.length ? `<div class="detail-gallery"><h4>PHOTOS / 模型照片</h4><div class="detail-gallery-grid">${photos.map((photo, index) => `<button type="button" data-friend-kit-photo="${index}" aria-label="查看第 ${index + 1} 张照片"><img src="${escapeHTML(photo)}" alt="模型照片 ${index + 1}" loading="lazy" decoding="async"></button>`).join('')}</div></div>` : ''}
          </div>
        </div>
      `;
    } catch (error) {
      els.detailContent.innerHTML = `<p class="social-empty">${escapeHTML(error.message || '好友模型档案加载失败')}</p>`;
    }
  }

  function renderSocialPostCards(posts, container, { allowDelete = true } = {}) {
    if (!container) return;
    if (!posts || !posts.length) {
      container.innerHTML = '<p class="social-empty">这里还没有动态。发布第一条模型圈吧。</p>';
      return;
    }
    container.innerHTML = posts.map((post) => {
      const author = post.author || {};
      const own = post.userId === (state.user && state.user.id);
      const comments = Array.isArray(post.comments) ? post.comments : [];
      const likeCount = Number(post.likesCount) || 0;
      const liked = Boolean(post.likedByMe);
      const reviewBadge = post.reviewStatus === 'pending'
        ? `<span class="review-badge is-pending" title="${escapeHTML(post.reviewReason || '等待管理员审核')}">审核中</span>`
        : post.reviewStatus === 'rejected'
          ? `<span class="review-badge is-rejected" title="${escapeHTML(post.reviewReason || '未通过自动审核')}">未通过</span>`
          : '';
      return `
        <article class="social-post" data-post-id="${escapeHTML(post.id)}">
          <header class="social-post-head">
            ${avatarMarkup(author, 'social-avatar', { presence: true })}
            <div>
              <strong>${escapeHTML(author.username || '未知用户')}</strong>
              <span>ID ${escapeHTML(author.friendCode || '—')} · ${escapeHTML(formatSocialTime(post.createdAt))}</span>
            </div>
            ${reviewBadge}
            ${allowDelete && own ? '<button class="text-btn social-post-delete" type="button" data-delete-post="' + escapeHTML(post.id) + '">删除</button>' : ''}
          </header>
          ${post.text ? `<p class="social-post-text">${escapeHTML(post.text).replace(/\n/g, '<br>')}</p>` : ''}
          ${post.images && post.images.length ? `<div class="social-post-images is-${Math.min(4, post.images.length)}" data-photo-group="post-${escapeHTML(post.id)}">${post.images.map((image, index) => {
            const safe = safeImageUrl(image);
            return safe ? `<button class="social-photo-view" type="button" data-photo-view="${index}" aria-label="查看第 ${index + 1} 张模型照片"><img src="${escapeHTML(safe)}" alt="模型照片" loading="lazy"></button>` : '';
          }).join('')}</div>` : ''}
          <div class="social-post-actions">
            <button class="social-like ${liked ? 'is-liked' : ''}" type="button" data-like-post="${escapeHTML(post.id)}" aria-label="${liked ? '取消点赞' : '点赞'}">
              <span aria-hidden="true">${liked ? '♥' : '♡'}</span>
              <b>${likeCount}</b>
            </button>
            <span class="social-comment-count">评论 ${comments.length}</span>
          </div>
          <div class="social-comments">
            ${comments.map((comment) => {
              const commentAuthor = comment.author || {};
              return `<div class="social-comment">
                ${avatarMarkup(commentAuthor, 'social-avatar social-avatar-xs')}
                <div>
                  <p><strong>${escapeHTML(commentAuthor.username || '好友')}</strong><span>${escapeHTML(formatSocialTime(comment.createdAt))}</span></p>
                  <div>${escapeHTML(comment.text || '').replace(/\n/g, '<br>')}</div>
                </div>
              </div>`;
            }).join('')}
            <form class="social-comment-form" data-comment-post="${escapeHTML(post.id)}">
              <input type="text" maxlength="240" placeholder="评论这台模型…" aria-label="评论内容">
              <button type="submit">发送</button>
            </form>
          </div>
        </article>
      `;
    }).join('');
  }

  /* -------------------------------------------------------
     Friends' model circle
     ------------------------------------------------------- */
  function bindCircleEvents() {
    els.circleBtn.addEventListener('click', openCircleDialog);
    document.querySelectorAll('[data-open-circle]').forEach((button) => {
      button.addEventListener('click', () => openCircleDialog(button.dataset.openCircle));
    });
    els.circleImages.addEventListener('change', handleCircleImageFiles);
    els.circleImagePreview.addEventListener('click', (event) => {
      const button = event.target.closest('[data-circle-image-remove]');
      if (!button) return;
      const index = Number(button.dataset.circleImageRemove);
      if (Number.isInteger(index)) {
        state.circleImages.splice(index, 1);
        renderCircleImagePreview();
      }
    });
    els.circlePostBtn.addEventListener('click', publishCirclePost);
    els.circleScopeTabs.addEventListener('click', (event) => {
      const button = event.target.closest('[data-circle-scope]');
      if (!button) return;
      setCircleScope(button.dataset.circleScope);
    });
    els.circleFeed.addEventListener('click', (event) => {
      const button = event.target.closest('[data-delete-post]');
      if (button) deleteCirclePost(button.dataset.deletePost);
    });
    els.circleDialog.addEventListener('close', resetCircleComposer);
    document.addEventListener('click', (event) => {
      const likeButton = event.target.closest('[data-like-post]');
      if (likeButton) likeSocialPost(likeButton.dataset.likePost, likeButton);
    });
    document.addEventListener('submit', (event) => {
      const form = event.target.closest('[data-comment-post]');
      if (form) submitSocialComment(event, form);
    });
  }

  async function openCircleDialog(scope = null) {
    if (!state.user) return;
    if (scope === 'all' || scope === 'friends') state.circleScope = scope;
    resetCircleComposer();
    openDialog(els.circleDialog);
    setCircleScope(state.circleScope);
  }

  function setCircleScope(scope) {
    if (scope !== 'all' && scope !== 'friends') scope = 'all';
    state.circleScope = scope;
    els.circleScopeTabs.querySelectorAll('[data-circle-scope]').forEach((button) => {
      const active = button.dataset.circleScope === scope;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-selected', String(active));
    });
    if (els.circleFeedKicker) {
      els.circleFeedKicker.textContent = scope === 'all' ? 'ALL PILOTS FEED' : 'FRIENDS FEED';
    }
    if (els.circleFeedMeta) {
      els.circleFeedMeta.textContent = scope === 'all' ? '全站动态 · 按时间倒序' : '仅好友动态 · 按时间倒序';
    }
    loadCirclePosts();
  }

  function resetCircleComposer() {
    state.circleImages = [];
    els.circleText.value = '';
    els.circleImages.value = '';
    els.circleImagePreview.innerHTML = '';
    setSettingsStatus(els.circleStatus, '');
  }

  async function loadCirclePosts() {
    const scope = state.circleScope;
    const requestToken = `${scope}:${Date.now()}`;
    state.circleScopeRequest = requestToken;
    els.circleFeed.innerHTML = `<p class="social-empty">正在加载${scope === 'all' ? '胶友' : '好友'}模型圈…</p>`;
    try {
      const payload = await apiRequest(`${API_SOCIAL_POSTS}?scope=${encodeURIComponent(scope)}`, { timeout: 20000 });
      if (state.circleScopeRequest !== requestToken || state.circleScope !== scope) return;
      state.circlePosts = payload.posts || [];
      if (!state.circlePosts.length) {
        els.circleFeed.innerHTML = `<p class="social-empty">${scope === 'all' ? '胶友模型圈还没有动态，发布第一条吧。' : '好友模型圈还没有动态。'}</p>`;
        return;
      }
      renderCircleFeed();
    } catch (error) {
      if (state.circleScopeRequest !== requestToken) return;
      if (error.status === 401) {
        window.location.reload();
        return;
      }
      els.circleFeed.innerHTML = `<p class="social-empty">${escapeHTML(error.message || '模型圈加载失败')}</p>`;
    }
  }

  function renderCircleFeed() {
    renderSocialPostCards(state.circlePosts, els.circleFeed, { allowDelete: true });
  }

  async function handleCircleImageFiles(event) {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (!files.length) return;
    const remaining = MAX_CIRCLE_IMAGES - state.circleImages.length;
    if (remaining <= 0) {
      setSettingsStatus(els.circleStatus, `最多只能添加 ${MAX_CIRCLE_IMAGES} 张图片。`, 'error');
      return;
    }
    setSettingsStatus(els.circleStatus, '正在处理图片…');
    for (const file of files.slice(0, remaining)) {
      try {
        const data = await compressImage(file);
        state.circleImages.push(data);
      } catch (error) {
        setSettingsStatus(els.circleStatus, error.message || '图片处理失败。', 'error');
      }
    }
    if (state.circleImages.length >= MAX_CIRCLE_IMAGES) {
      setSettingsStatus(els.circleStatus, `已达到 ${MAX_CIRCLE_IMAGES} 张图片上限。`);
    } else {
      setSettingsStatus(els.circleStatus, '');
    }
    renderCircleImagePreview();
  }

  function renderCircleImagePreview() {
    els.circleImagePreview.innerHTML = state.circleImages.map((image, index) => `
      <span class="circle-image-thumb">
        <img src="${escapeHTML(safeImageUrl(image))}" alt="待发布图片">
        <button type="button" data-circle-image-remove="${index}" aria-label="移除图片">×</button>
      </span>
    `).join('');
  }

  async function publishCirclePost() {
    if (state.socialBusy) return;
    const text = els.circleText.value.trim();
    if (!text && !state.circleImages.length) {
      setSettingsStatus(els.circleStatus, '请填写文案或添加图片。', 'error');
      return;
    }
    state.socialBusy = true;
    els.circlePostBtn.disabled = true;
    els.circlePostBtn.textContent = '发布中…';
    try {
      const response = await apiRequest(API_SOCIAL_POSTS, {
        method: 'POST',
        body: { text, images: state.circleImages },
        timeout: 30000,
      });
      resetCircleComposer();
      await loadCirclePosts();
      const reviewStatus = response && response.post ? response.post.reviewStatus : '';
      if (reviewStatus === 'rejected') {
        const reason = response.post.reviewReason || '包含敏感内容';
        showToast(`动态未通过自动审核：${reason}`, { type: 'error', duration: 9000 });
      } else if (reviewStatus === 'pending') {
        showToast('动态已保存，等待管理员人工复核');
      } else {
        showToast('动态已发布并公开展示');
      }
    } catch (error) {
      if (error.status === 401) {
        window.location.reload();
        return;
      }
      setSettingsStatus(els.circleStatus, error.message || '发布失败，请稍后重试。', 'error');
    } finally {
      state.socialBusy = false;
      els.circlePostBtn.disabled = false;
      els.circlePostBtn.textContent = '发布';
    }
  }

  async function deleteCirclePost(postId) {
    if (!postId || !window.confirm('删除这条模型圈动态？')) return;
    try {
      await apiRequest(`${API_SOCIAL_POSTS}/${encodeURIComponent(postId)}`, { method: 'DELETE', timeout: 15000 });
      await loadCirclePosts();
      showToast('动态已删除');
    } catch (error) {
      showToast(error.message || '删除失败', { type: 'error' });
    }
  }

  async function likeSocialPost(postId, button) {
    if (!postId) return;
    if (button) button.disabled = true;
    try {
      await apiRequest(`${API_SOCIAL_POSTS}/${encodeURIComponent(postId)}/like`, {
        method: 'POST',
        timeout: 15000,
      });
      await refreshSocialAfterPostChange();
    } catch (error) {
      if (button) button.disabled = false;
      showToast(error.message || '点赞失败', { type: 'error' });
    }
  }

  async function submitSocialComment(event, form) {
    event.preventDefault();
    const postId = form.dataset.commentPost;
    const input = form.querySelector('input');
    const text = input ? input.value.trim() : '';
    if (!text || !postId) return;
    const button = form.querySelector('button');
    if (button) button.disabled = true;
    try {
      await apiRequest(`${API_SOCIAL_POSTS}/${encodeURIComponent(postId)}/comments`, {
        method: 'POST',
        body: { text },
        timeout: 15000,
      });
      if (input) input.value = '';
      await refreshSocialAfterPostChange();
    } catch (error) {
      if (button) button.disabled = false;
      showToast(error.message || '评论失败', { type: 'error' });
    }
  }

  async function refreshSocialAfterPostChange() {
    if (els.friendsDialog.open && state.selectedFriendId && els.friendsProfilePanel && !els.friendsProfilePanel.hidden) {
      await openFriendProfile(state.selectedFriendId);
    } else if (els.circleDialog.open) {
      await loadCirclePosts();
    }
  }

  /* -------------------------------------------------------
     Friends chat
     ------------------------------------------------------- */
  function bindChatEvents() {
    els.chatForm.addEventListener('submit', sendChatMessage);
    els.chatDialog.addEventListener('close', closeChat);
    els.chatStickerToggle.addEventListener('click', toggleChatStickerPanel);
    els.chatStickerFile.addEventListener('change', addChatStickerFile);
    els.chatStickerGrid.addEventListener('click', (event) => {
      const deleteButton = event.target.closest('[data-sticker-delete]');
      if (deleteButton) {
        deleteChatSticker(deleteButton.dataset.stickerDelete);
        return;
      }
      const stickerButton = event.target.closest('[data-sticker-id]');
      if (stickerButton) sendChatSticker(stickerButton.dataset.stickerId);
    });
    els.chatVoiceBtn.addEventListener('click', toggleVoiceInput);
    if (!getSpeechRecognition()) {
      els.chatVoiceBtn.disabled = true;
      els.chatVoiceBtn.title = '当前浏览器不支持语音转文字';
    }
  }

  async function openChat(friendId) {
    if (!friendId || !state.user) return;
    stopVoiceInput();
    state.chatFriendId = friendId;
    closeAllChatTimers();
    openDialog(els.chatDialog);
    els.chatHead.innerHTML = '<p class="social-empty">正在打开聊天…</p>';
    els.chatMessages.innerHTML = '<p class="social-empty">正在加载消息…</p>';
    els.chatStickerPanel.hidden = true;
    els.chatStickerToggle.setAttribute('aria-expanded', 'false');
    setChatStickerStatus('');
    setSettingsStatus(els.chatStatus, '');
    try {
      await loadChatMessages();
      loadChatStickers();
      state.chatTimer = window.setInterval(() => {
        if (els.chatDialog.open && !state.chatBusy) loadChatMessages({ silent: true });
      }, 4000);
      window.setTimeout(() => els.chatInput.focus({ preventScroll: true }), 80);
    } catch (error) {
      els.chatMessages.innerHTML = `<p class="social-empty">${escapeHTML(error.message || '聊天加载失败')}</p>`;
    }
  }

  async function loadChatMessages({ silent = false } = {}) {
    const friendId = state.chatFriendId;
    if (!friendId) return;
    state.chatBusy = true;
    try {
      const payload = await apiRequest(`${API_SOCIAL_CHAT}/${encodeURIComponent(friendId)}`, { timeout: 15000 });
      state.chatFriend = payload.friend;
      state.chatMessages = payload.messages || [];
      if (!silent) renderChatHead();
      renderChatMessages();
      refreshSocialOverview({ silent: true });
    } finally {
      state.chatBusy = false;
    }
  }

  function renderChatHead() {
    const friend = state.chatFriend;
    if (!friend) return;
    els.chatHead.innerHTML = `
      ${avatarMarkup(friend, 'social-avatar social-avatar-lg', { presence: true })}
      <div>
        <strong>${escapeHTML(socialDisplayName(friend))}</strong>
        <span>ID ${escapeHTML(friend.friendCode || '—')} · <b class="friend-presence-label ${friend.online ? 'is-online' : 'is-offline'}">${friend.online ? '在线' : '离线'}</b> · 好友私聊</span>
      </div>
    `;
  }

  function renderChatMessages() {
    const messages = state.chatMessages;
    if (!messages.length) {
      els.chatMessages.innerHTML = '<p class="social-empty">还没有聊天记录，先打个招呼吧。</p>';
      return;
    }
    els.chatMessages.innerHTML = messages.map((message) => {
      const own = message.from === (state.user && state.user.id);
      const sticker = message.image ? safeImageUrl(message.image) : '';
      return `
        <div class="chat-message ${own ? 'is-own' : 'is-friend'}">
          ${own ? '' : avatarMarkup(state.chatFriend, 'social-avatar', { presence: true })}
          ${sticker
            ? `<div class="chat-sticker-bubble"><img src="${escapeHTML(sticker)}" alt="表情包"><span>${escapeHTML(formatSocialTime(message.createdAt))}</span></div>`
            : `<div class="chat-bubble">
                <p>${escapeHTML(message.text || '').replace(/\n/g, '<br>')}</p>
                <span>${escapeHTML(formatSocialTime(message.createdAt))}</span>
              </div>`}
        </div>
      `;
    }).join('');
    els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
  }

  async function sendChatMessage(event) {
    event.preventDefault();
    const text = els.chatInput.value.trim();
    if (!text || !state.chatFriendId || state.chatBusy) return;
    state.chatBusy = true;
    els.chatSendBtn.disabled = true;
    try {
      await apiRequest(`${API_SOCIAL_CHAT}/${encodeURIComponent(state.chatFriendId)}`, {
        method: 'POST',
        body: { text },
        timeout: 15000,
      });
      els.chatInput.value = '';
      await loadChatMessages({ silent: true });
      await refreshSocialOverview({ silent: true });
    } catch (error) {
      setSettingsStatus(els.chatStatus, error.message || '消息发送失败。', 'error');
    } finally {
      state.chatBusy = false;
      els.chatSendBtn.disabled = false;
      els.chatInput.focus({ preventScroll: true });
    }
  }

  function closeAllChatTimers() {
    if (state.chatTimer) {
      window.clearInterval(state.chatTimer);
      state.chatTimer = null;
    }
  }

  function closeChat() {
    stopVoiceInput();
    closeAllChatTimers();
    state.chatFriend = null;
    state.chatFriendId = null;
    state.chatMessages = [];
    state.chatBusy = false;
    state.stickers = [];
    state.stickerBusy = false;
    els.chatInput.value = '';
    els.chatStickerPanel.hidden = true;
    els.chatStickerToggle.setAttribute('aria-expanded', 'false');
    setChatStickerStatus('');
    setSettingsStatus(els.chatStatus, '');
    refreshSocialOverview({ silent: true });
  }

  /* -------------------------------------------------------
     Custom chat stickers
     ------------------------------------------------------- */
  function setChatStickerStatus(message, type = 'success') {
    if (!els.chatStickerStatus) return;
    els.chatStickerStatus.textContent = message || '';
    els.chatStickerStatus.hidden = !message;
    els.chatStickerStatus.classList.toggle('is-error', type === 'error');
  }

  function toggleChatStickerPanel() {
    const willOpen = els.chatStickerPanel.hidden;
    els.chatStickerPanel.hidden = !willOpen;
    els.chatStickerToggle.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    if (willOpen) {
      setChatStickerStatus('');
      loadChatStickers();
    }
  }

  async function loadChatStickers() {
    try {
      const payload = await apiRequest(API_SOCIAL_STICKERS, { timeout: 15000 });
      state.stickers = Array.isArray(payload.stickers) ? payload.stickers : [];
      renderChatStickers();
    } catch (error) {
      if (error.status === 401) {
        window.location.reload();
        return;
      }
      setChatStickerStatus(error.message || '表情包加载失败。', 'error');
    }
  }

  function renderChatStickers() {
    if (!state.stickers.length) {
      els.chatStickerGrid.innerHTML = '<p class="chat-sticker-empty">还没有表情包，点击下方「添加表情」上传第一张。</p>';
      return;
    }
    els.chatStickerGrid.innerHTML = state.stickers.map((sticker) => {
      const image = safeImageUrl(sticker.image);
      if (!image) return '';
      return `
        <div class="chat-sticker-item">
          <button class="chat-sticker-send" type="button" data-sticker-id="${escapeHTML(sticker.id)}" aria-label="发送表情包">
            <img src="${escapeHTML(image)}" alt="表情包" loading="lazy">
          </button>
          <button class="chat-sticker-delete" type="button" data-sticker-delete="${escapeHTML(sticker.id)}" aria-label="删除这个表情包">×</button>
        </div>
      `;
    }).join('');
  }

  async function addChatStickerFile(event) {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file) return;
    if (state.stickerBusy) return;
    setChatStickerStatus('正在处理表情图片…');
    try {
      const image = await compressStickerImage(file);
      state.stickerBusy = true;
      const payload = await apiRequest(API_SOCIAL_STICKERS, {
        method: 'POST',
        body: { image },
        timeout: 20000,
      });
      state.stickerBusy = false;
      state.stickers.push(payload.sticker);
      renderChatStickers();
      setChatStickerStatus('表情包已添加，点击可直接发送。');
    } catch (error) {
      state.stickerBusy = false;
      setChatStickerStatus(error.message || '表情包添加失败。', 'error');
    }
  }

  async function compressStickerImage(file) {
    if (!file.type || !file.type.startsWith('image/')) {
      throw new Error('请选择 JPG、PNG 或 WebP 图片。');
    }
    if (file.size > MAX_IMAGE_BYTES) {
      throw new Error('图片不能超过 10MB。');
    }
    const dataUrl = await readFileAsDataURL(file);
    const image = await loadImage(dataUrl);
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('当前浏览器无法处理这张图片。');
    context.clearRect(0, 0, 256, 256);
    const ratio = Math.min(256 / image.naturalWidth, 256 / image.naturalHeight);
    const width = Math.max(1, Math.round(image.naturalWidth * ratio));
    const height = Math.max(1, Math.round(image.naturalHeight * ratio));
    context.drawImage(image, (256 - width) / 2, (256 - height) / 2, width, height);
    let output = canvas.toDataURL('image/png');
    if (output.length > 1000000) output = canvas.toDataURL('image/jpeg', 0.86);
    return output;
  }

  async function sendChatSticker(stickerId) {
    if (!stickerId || !state.chatFriendId || state.stickerBusy) return;
    const sticker = state.stickers.find((item) => item.id === stickerId);
    if (!sticker) return;
    state.stickerBusy = true;
    try {
      await apiRequest(`${API_SOCIAL_CHAT}/${encodeURIComponent(state.chatFriendId)}`, {
        method: 'POST',
        body: { sticker: sticker.image },
        timeout: 20000,
      });
      els.chatStickerPanel.hidden = true;
      els.chatStickerToggle.setAttribute('aria-expanded', 'false');
      await loadChatMessages({ silent: true });
      await refreshSocialOverview({ silent: true });
    } catch (error) {
      setChatStickerStatus(error.message || '表情发送失败。', 'error');
    } finally {
      state.stickerBusy = false;
    }
  }

  async function deleteChatSticker(stickerId) {
    if (!stickerId || !window.confirm('删除这个表情包？')) return;
    try {
      await apiRequest(`${API_SOCIAL_STICKERS}/${encodeURIComponent(stickerId)}`, {
        method: 'DELETE',
        timeout: 15000,
      });
      state.stickers = state.stickers.filter((item) => item.id !== stickerId);
      renderChatStickers();
      setChatStickerStatus('表情包已删除。');
    } catch (error) {
      setChatStickerStatus(error.message || '删除失败。', 'error');
    }
  }

  /* -------------------------------------------------------
     Chat speech-to-text
     ------------------------------------------------------- */
  function getSpeechRecognition() {
    return window.SpeechRecognition || window.webkitSpeechRecognition || null;
  }

  function stopVoiceInput() {
    if (state.speechRecognition && state.speechListening) {
      try {
        state.speechRecognition.stop();
      } catch (error) {
        // Recognition may already be stopped.
      }
    }
    state.speechListening = false;
    if (els.chatVoiceBtn) {
      els.chatVoiceBtn.classList.remove('is-listening');
      els.chatVoiceBtn.setAttribute('aria-pressed', 'false');
    }
  }

  function toggleVoiceInput() {
    if (!state.chatFriendId) return;
    const Recognition = getSpeechRecognition();
    if (!Recognition) {
      setSettingsStatus(els.chatStatus, '当前浏览器不支持语音转文字，请使用 Chrome / Edge 或手动输入。', 'error');
      return;
    }
    if (state.speechListening) {
      stopVoiceInput();
      return;
    }

    const recognition = new Recognition();
    let hadError = false;
    state.speechRecognition = recognition;
    state.speechBaseText = els.chatInput.value.trim();
    recognition.lang = 'zh-CN';
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      state.speechListening = true;
      els.chatVoiceBtn.classList.add('is-listening');
      els.chatVoiceBtn.setAttribute('aria-pressed', 'true');
      setSettingsStatus(els.chatStatus, '正在听，请说话…');
    };
    recognition.onresult = (event) => {
      let finalText = '';
      let interimText = '';
      for (let index = 0; index < event.results.length; index += 1) {
        const result = event.results[index];
        const transcript = result[0] ? result[0].transcript : '';
        if (result.isFinal) finalText += transcript;
        else interimText += transcript;
      }
      const recognized = `${finalText}${interimText}`.trim();
      if (recognized) {
        els.chatInput.value = [state.speechBaseText, recognized].filter(Boolean).join(' ');
      }
    };
    recognition.onerror = (event) => {
      hadError = true;
      const messages = {
        'not-allowed': '麦克风权限被拒绝，请在浏览器设置中允许使用麦克风。',
        'audio-capture': '没有找到可用的麦克风。',
        'no-speech': '没有听到语音，请重试。',
        network: '语音识别网络暂时不可用。',
        aborted: '语音识别已停止。',
      };
      setSettingsStatus(els.chatStatus, messages[event.error] || '语音识别失败，请重试。', 'error');
    };
    recognition.onend = () => {
      state.speechListening = false;
      state.speechRecognition = null;
      els.chatVoiceBtn.classList.remove('is-listening');
      els.chatVoiceBtn.setAttribute('aria-pressed', 'false');
      if (!hadError) {
        setSettingsStatus(els.chatStatus, '');
        els.chatInput.focus({ preventScroll: true });
      }
    };

    try {
      recognition.start();
    } catch (error) {
      state.speechRecognition = null;
      setSettingsStatus(els.chatStatus, error.message || '无法启动语音识别。', 'error');
    }
  }

  function consumeFlashNotice() {
    try {
      const message = window.sessionStorage.getItem(FLASH_KEY);
      if (message) {
        window.sessionStorage.removeItem(FLASH_KEY);
        window.setTimeout(() => showToast(message), 350);
      }
    } catch (error) {
      // sessionStorage is optional.
    }
  }

  function cacheElements() {
    const byId = (id) => document.getElementById(id);

    els.siteHeader = byId('siteHeader');
    els.main = byId('top');
    els.collectionSection = byId('collection');
    els.friendArchivesSection = byId('friendArchives');
    els.homeFriendPicker = byId('homeFriendPicker');
    els.homeFriendModels = byId('homeFriendModels');
    els.homeFriendMeta = byId('homeFriendMeta');
    els.peopleSection = byId('people');
    els.peopleGrid = byId('peopleGrid');
    els.peopleCount = byId('peopleCount');
    els.analyticsSection = byId('analytics');
    els.heroSection = document.querySelector('.hero');
    els.navLinks = Array.from(document.querySelectorAll('[data-nav]'));
    els.syncStatus = byId('syncStatus');
    els.syncStatusText = byId('syncStatusText');
    els.headerAvatarImage = byId('headerAvatarImage');
    els.headerAvatarFallback = byId('headerAvatarFallback');
    els.headerTools = byId('headerTools');
    els.settingsBtn = byId('settingsBtn');
    els.friendsBtn = byId('friendsBtn');
    els.circleBtn = byId('circleBtn');
    els.circleScopeTabs = byId('circleScopeTabs');
    els.circleFeedKicker = byId('circleFeedKicker');
    els.circleFeedMeta = byId('circleFeedMeta');
    els.friendBadge = byId('friendBadge');
    els.accountMenu = byId('accountMenu');
    els.accountMenuName = byId('accountMenuName');
    els.accountMenuId = byId('accountMenuId');
    els.accountAvatarImage = byId('accountAvatarImage');
    els.accountAvatarFallback = byId('accountAvatarFallback');
    els.profileBtn = byId('profileBtn');
    els.logoutBtn = byId('logoutBtn');
    els.footerAccount = byId('footerAccount');
    els.footerUsername = byId('footerUsername');
    els.footerAvatarImage = byId('footerAvatarImage');
    els.footerAvatarFallback = byId('footerAvatarFallback');
    els.footerLogout = byId('footerLogout');

    els.settingsDialog = byId('settingsDialog');
    els.settingsProfileTab = byId('settingsProfileTab');
    els.settingsSecurityTab = byId('settingsSecurityTab');
    els.settingsDisplayTab = byId('settingsDisplayTab');
    els.settingsCircleTab = byId('settingsCircleTab');
    els.settingsHelpTab = byId('settingsHelpTab');
    els.settingsPanelProfile = byId('settingsPanelProfile');
    els.settingsPanelSecurity = byId('settingsPanelSecurity');
    els.settingsPanelDisplay = byId('settingsPanelDisplay');
    els.settingsPanelCircle = byId('settingsPanelCircle');
    els.settingsPanelHelp = byId('settingsPanelHelp');
    els.settingsCircleList = byId('settingsCircleList');
    els.settingsCircleStatus = byId('settingsCircleStatus');
    els.settingsOpenCircleBtn = byId('settingsOpenCircleBtn');
    els.settingsRefreshCircleBtn = byId('settingsRefreshCircleBtn');
    els.circleVisibleToggle = byId('circleVisibleToggle');
    els.circlePrivacyStatus = byId('circlePrivacyStatus');
    els.modelsVisibleToggle = byId('modelsVisibleToggle');
    els.modelsPrivacyStatus = byId('modelsPrivacyStatus');
    els.blockedUsersList = byId('blockedUsersList');
    els.languageSelect = byId('languageSelect');
    els.translationInput = byId('translationInput');
    els.translationTarget = byId('translationTarget');
    els.translateTextBtn = byId('translateTextBtn');
    els.translationOutput = byId('translationOutput');
    els.feedbackForm = byId('feedbackForm');
    els.feedbackCategory = byId('feedbackCategory');
    els.feedbackText = byId('feedbackText');
    els.feedbackContact = byId('feedbackContact');
    els.feedbackStatus = byId('feedbackStatus');
    els.feedbackSubmitBtn = byId('feedbackSubmitBtn');
    els.settingsAiBtn = byId('settingsAiBtn');
    els.aiAssistantBtn = byId('aiAssistantBtn');
    els.aiAssistantPanel = byId('aiAssistantPanel');
    els.aiAssistantClose = byId('aiAssistantClose');
    els.aiMessages = byId('aiMessages');
    els.aiQuickActions = byId('aiQuickActions');
    els.aiForm = byId('aiForm');
    els.aiInput = byId('aiInput');
    els.aiSendBtn = byId('aiSendBtn');
    els.autoLandscapeToggle = byId('autoLandscapeToggle');
    els.landscapeNowBtn = byId('landscapeNowBtn');
    els.landscapeExitBtn = byId('landscapeExitBtn');
    els.landscapeStatus = byId('landscapeStatus');
    els.landscapeSupportNote = byId('landscapeSupportNote');
    els.rotatePrompt = byId('rotatePrompt');
    els.rotatePromptEnable = byId('rotatePromptEnable');
    els.rotatePromptDismiss = byId('rotatePromptDismiss');
    els.settingsUsername = byId('settingsUsername');
    els.profileAvatarPreview = byId('profileAvatarPreview');
    els.profileAvatarImage = byId('profileAvatarImage');
    els.profileAvatarFallback = byId('profileAvatarFallback');
    els.avatarFile = byId('avatarFile');
    els.avatarRemoveBtn = byId('avatarRemoveBtn');
    els.avatarSaveBtn = byId('avatarSaveBtn');
    els.avatarStatus = byId('avatarStatus');
    els.passwordForm = byId('passwordForm');
    els.currentPassword = byId('currentPassword');
    els.newPassword = byId('newPassword');
    els.confirmPassword = byId('confirmPassword');
    els.passwordError = byId('passwordError');
    els.passwordSubmit = byId('passwordSubmit');

    els.photoFile = byId('photoFile');
    els.photoGrid = byId('photoGrid');
    els.photoCount = byId('photoCount');
    els.photoFeedback = byId('photoFeedback');

    els.settingsFriendCode = byId('settingsFriendCode');
    els.settingsEmail = byId('settingsEmail');
    els.accountStatus = byId('accountStatus');
    els.accountSaveBtn = byId('accountSaveBtn');
    els.settingsMailNote = byId('settingsMailNote');
    els.bindEmailInput = byId('bindEmailInput');
    els.bindEmailCode = byId('bindEmailCode');
    els.sendEmailCodeBtn = byId('sendEmailCodeBtn');
    els.verifyEmailBtn = byId('verifyEmailBtn');
    els.emailBindStatus = byId('emailBindStatus');
    els.settingsPhone = byId('settingsPhone');
    els.bindPhoneInput = byId('bindPhoneInput');
    els.bindPhoneCode = byId('bindPhoneCode');
    els.sendPhoneCodeBtn = byId('sendPhoneCodeBtn');
    els.verifyPhoneBtn = byId('verifyPhoneBtn');
    els.phoneBindStatus = byId('phoneBindStatus');
    els.forgotPasswordBtn = byId('forgotPasswordBtn');
    els.forgotPasswordDialog = byId('forgotPasswordDialog');
    els.forgotPasswordForm = byId('forgotPasswordForm');
    els.forgotUsername = byId('forgotUsername');
    els.forgotEmail = byId('forgotEmail');
    els.forgotCode = byId('forgotCode');
    els.forgotNewPassword = byId('forgotNewPassword');
    els.forgotConfirmPassword = byId('forgotConfirmPassword');
    els.forgotSendCodeBtn = byId('forgotSendCodeBtn');
    els.forgotResetBtn = byId('forgotResetBtn');
    els.forgotError = byId('forgotError');
    els.forgotStatus = byId('forgotStatus');

    els.friendsDialog = byId('friendsDialog');
    els.friendsTabs = byId('friendsTabs');
    els.friendsRequestCount = byId('friendsRequestCount');
    els.friendsRequestsPanel = byId('friendsRequestsPanel');
    els.friendsListPanel = byId('friendsListPanel');
    els.friendAddPanel = byId('friendAddPanel');
    els.friendsProfilePanel = byId('friendsProfilePanel');
    els.friendRequestList = byId('friendRequestList');
    els.friendsList = byId('friendsList');
    els.friendsCount = byId('friendsCount');
    els.friendsMailState = byId('friendsMailState');
    els.friendProfileContent = byId('friendProfileContent');
    els.friendAddForm = byId('friendAddForm');
    els.friendCodeInput = byId('friendCodeInput');
    els.friendMessageInput = byId('friendMessageInput');
    els.friendAddError = byId('friendAddError');
    els.friendAddStatus = byId('friendAddStatus');
    els.friendAddBtn = byId('friendAddBtn');

    els.circleDialog = byId('circleDialog');
    els.circleText = byId('circleText');
    els.circleImages = byId('circleImages');
    els.circleImagePreview = byId('circleImagePreview');
    els.circleStatus = byId('circleStatus');
    els.circlePostBtn = byId('circlePostBtn');
    els.circleFeed = byId('circleFeed');

    els.chatDialog = byId('chatDialog');
    els.chatHead = byId('chatHead');
    els.chatMessages = byId('chatMessages');
    els.chatForm = byId('chatForm');
    els.chatInput = byId('chatInput');
    els.chatSendBtn = byId('chatSendBtn');
    els.chatStatus = byId('chatStatus');
    els.chatStickerToggle = byId('chatStickerToggle');
    els.chatStickerPanel = byId('chatStickerPanel');
    els.chatStickerGrid = byId('chatStickerGrid');
    els.chatStickerFile = byId('chatStickerFile');
    els.chatStickerStatus = byId('chatStickerStatus');
    els.chatVoiceBtn = byId('chatVoiceBtn');

    els.avatarCropDialog = byId('avatarCropDialog');
    els.avatarCropStage = byId('avatarCropStage');
    els.avatarCropCanvas = byId('avatarCropCanvas');
    els.avatarZoom = byId('avatarZoom');
    els.avatarCropApply = byId('avatarCropApply');

    els.photoLightbox = byId('photoLightbox');
    els.photoLightboxImage = byId('photoLightboxImage');
    els.photoLightboxPrev = byId('photoLightboxPrev');
    els.photoLightboxNext = byId('photoLightboxNext');
    els.photoLightboxCaption = byId('photoLightboxCaption');

    els.seriesPickerBtn = byId('seriesPickerBtn');
    els.seriesPickerDialog = byId('seriesPickerDialog');
    els.seriesPickerSearch = byId('seriesPickerSearch');
    els.seriesPickerQuick = byId('seriesPickerQuick');
    els.seriesPickerMeta = byId('seriesPickerMeta');
    els.seriesPickerList = byId('seriesPickerList');

    els.authScreen = byId('authScreen');
    els.bootScreen = byId('bootScreen');
    els.authTabs = byId('authTabs');
    els.loginTab = byId('loginTab');
    els.registerTab = byId('registerTab');
    els.loginForm = byId('loginForm');
    els.registerForm = byId('registerForm');
    els.loginUsername = byId('loginUsername');
    els.loginPassword = byId('loginPassword');
    els.loginSubmit = byId('loginSubmit');
    els.loginError = byId('loginError');
    els.registerUsername = byId('registerUsername');
    els.registerFriendCode = byId('registerFriendCode');
    els.registerPassword = byId('registerPassword');
    els.registerConfirm = byId('registerConfirm');
    els.registerSubmit = byId('registerSubmit');
    els.registerError = byId('registerError');
    els.authSetup = byId('authSetup');
    els.authLocalUrl = byId('authLocalUrl');
    els.firstAccountNote = byId('firstAccountNote');
    els.legacyKitCount = byId('legacyKitCount');

    els.importBtn = byId('importBtn');
    els.exportBtn = byId('exportBtn');
    els.mobileImportBtn = byId('mobileImportBtn');
    els.mobileExportBtn = byId('mobileExportBtn');
    els.settingsTrashList = byId('settingsTrashList');
    els.settingsTrashRefreshBtn = byId('settingsTrashRefreshBtn');
    els.settingsTrashClearBtn = byId('settingsTrashClearBtn');
    els.settingsTrashStatus = byId('settingsTrashStatus');
    els.ocrBtn = byId('ocrBtn');
    els.ocrDialog = byId('ocrDialog');
    els.ocrDrop = byId('ocrDrop');
    els.ocrFiles = byId('ocrFiles');
    els.ocrQueue = byId('ocrQueue');
    els.ocrResults = byId('ocrResults');
    els.ocrStatus = byId('ocrStatus');
    els.ocrRescanBtn = byId('ocrRescanBtn');
    els.ocrImportBtn = byId('ocrImportBtn');
    els.addBtn = byId('addBtn');
    els.heroAddBtn = byId('heroAddBtn');
    els.randomBtn = byId('randomBtn');

    els.featuredSerial = byId('featuredSerial');
    els.featuredArt = byId('featuredArt');
    els.featuredRate = byId('featuredRate');
    els.featuredRateBar = byId('featuredRateBar');
    els.featuredStatus = byId('featuredStatus');
    els.featuredName = byId('featuredName');
    els.featuredMeta = byId('featuredMeta');
    els.featuredOpen = byId('featuredOpen');

    els.statTotal = byId('statTotal');
    els.statTotalFoot = byId('statTotalFoot');
    els.statRate = byId('statRate');
    els.statRateBar = byId('statRateBar');
    els.statRateFoot = byId('statRateFoot');
    els.statSpend = byId('statSpend');
    els.statSpendFoot = byId('statSpendFoot');
    els.statRating = byId('statRating');
    els.statRatingStars = byId('statRatingStars');
    els.statRatingFoot = byId('statRatingFoot');

    els.resultCount = byId('resultCount');
    els.filterSummary = byId('filterSummary');
    els.clearFilters = byId('clearFilters');
    els.searchInput = byId('searchInput');
    els.searchShortcut = byId('searchShortcut');
    els.gradeFilter = byId('gradeFilter');
    els.statusFilter = byId('statusFilter');
    els.sortFilter = byId('sortFilter');

    els.collectionGrid = byId('collectionGrid');
    els.emptyState = byId('emptyState');
    els.emptyTitle = byId('emptyTitle');
    els.emptyText = byId('emptyText');
    els.emptyActionBtn = byId('emptyActionBtn');
    els.emptyClearBtn = byId('emptyClearBtn');

    els.gradeChart = byId('gradeChart');
    els.statusDonut = byId('statusDonut');
    els.donutTotal = byId('donutTotal');
    els.statusLegend = byId('statusLegend');
    els.recentList = byId('recentList');
    els.resetBtn = byId('resetBtn');

    els.editorDialog = byId('editorDialog');
    els.editorKicker = byId('editorKicker');
    els.editorTitle = byId('editorTitle');
    els.kitForm = byId('kitForm');
    els.coverPreview = byId('coverPreview');
    els.coverFile = byId('coverFile');
    els.coverReset = byId('coverReset');
    els.matchCoverBtn = byId('matchCoverBtn');
    els.coverSuggestion = byId('coverSuggestion');
    els.coverUrl = byId('coverUrl');
    els.coverFeedback = byId('coverFeedback');
    els.nameInput = byId('nameInput');
    els.duplicateWarning = byId('duplicateWarning');
    els.progressOptions = byId('progressOptions');
    els.gradeInput = byId('gradeInput');
    els.scaleInput = byId('scaleInput');
    els.seriesInput = byId('seriesInput');
    els.statusInput = byId('statusInput');
    els.ratingReadout = byId('ratingReadout');
    els.ratingPicker = byId('ratingPicker');
    els.priceInput = byId('priceInput');
    els.purchaseDateInput = byId('purchaseDateInput');
    els.buildDateInput = byId('buildDateInput');
    els.channelInput = byId('channelInput');
    els.notesInput = byId('notesInput');
    els.notesCount = byId('notesCount');
    els.formError = byId('formError');
    els.formDelete = byId('formDelete');
    els.saveBtn = byId('saveBtn');
    els.editorBody = document.querySelector('.editor-body');

    els.detailDialog = byId('detailDialog');
    els.detailContent = byId('detailContent');
    els.confirmDialog = byId('confirmDialog');
    els.confirmTitle = byId('confirmTitle');
    els.confirmMessage = byId('confirmMessage');
    els.confirmCancel = byId('confirmCancel');
    els.confirmOk = byId('confirmOk');
    els.statusDetailDialog = byId('statusDetailDialog');
    els.statusDetailForm = byId('statusDetailForm');
    els.statusDetailTitle = byId('statusDetailTitle');
    els.statusDetailNote = byId('statusDetailNote');
    els.statusPurchaseDateField = byId('statusPurchaseDateField');
    els.statusPurchaseDate = byId('statusPurchaseDate');
    els.statusPurchasePriceField = byId('statusPurchasePriceField');
    els.statusPurchasePrice = byId('statusPurchasePrice');
    els.statusBuildDateField = byId('statusBuildDateField');
    els.statusBuildDate = byId('statusBuildDate');
    els.statusDetailError = byId('statusDetailError');
    els.statusDetailConfirm = byId('statusDetailConfirm');

    els.toast = byId('toast');
    els.toastMark = byId('toastMark');
    els.toastMessage = byId('toastMessage');
    els.toastAction = byId('toastAction');
    els.toastClose = byId('toastClose');
    els.importFile = byId('importFile');
    els.seriesSuggestions = byId('seriesSuggestions');
    els.achievementDialog = byId('achievementDialog');
    els.achievementImage = byId('achievementImage');
    els.achievementStamp = byId('achievementStamp');
    els.achievementTitle = byId('achievementTitle');
    els.achievementDesc = byId('achievementDesc');
    els.achievementPrompt = byId('achievementPrompt');
    els.achievementProgress = byId('achievementProgress');
    els.announcementDialog = byId('announcementDialog');
    els.announcementMessage = byId('announcementMessage');
    els.announcementCountdown = byId('announcementCountdown');
    els.announcementBar = byId('announcementBar');
  }

  function buildSelectOptions() {
    const gradeFilterOptions = GRADE_ORDER
      .map((key) => `<option value="${key}">${escapeHTML(GRADES[key].filterLabel)}</option>`)
      .join('');
    const gradeFormOptions = GRADE_ORDER
      .map((key) => `<option value="${key}">${escapeHTML(GRADES[key].label)} · ${escapeHTML(GRADES[key].name)}</option>`)
      .join('');
    const statusFilterOptions = STATUS_FORM_ORDER
      .map((key) => `<option value="${key}">${escapeHTML(STATUS[key].label)}</option>`)
      .join('');
    const statusFormOptions = STATUS_FORM_ORDER
      .map((key) => `<option value="${key}">${escapeHTML(STATUS[key].label)}</option>`)
      .join('');
    const scaleOptions = SCALES
      .map((scale) => `<option value="${escapeHTML(scale)}">${escapeHTML(scale)}</option>`)
      .join('');

    els.gradeFilter.insertAdjacentHTML('beforeend', gradeFilterOptions);
    els.gradeInput.innerHTML = gradeFormOptions;
    els.statusFilter.insertAdjacentHTML('beforeend', statusFilterOptions);
    els.statusInput.innerHTML = statusFormOptions;
    els.scaleInput.innerHTML = scaleOptions;
    if (els.seriesSuggestions) {
      els.seriesSuggestions.innerHTML = OFFICIAL_SERIES
        .map((series) => `<option value="${escapeHTML(series)}"></option>`)
        .join('');
    }
  }

  /* -------------------------------------------------------
     Authentication
     ------------------------------------------------------- */
  function bindAuthEvents() {
    els.loginTab.addEventListener('click', () => switchAuthTab('login'));
    els.registerTab.addEventListener('click', () => switchAuthTab('register'));
    els.loginForm.addEventListener('submit', handleLoginSubmit);
    els.registerForm.addEventListener('submit', handleRegisterSubmit);
    els.forgotPasswordBtn.addEventListener('click', openForgotPasswordDialog);
    els.forgotPasswordForm.addEventListener('submit', handleForgotPasswordReset);
    els.forgotSendCodeBtn.addEventListener('click', requestForgotPasswordCode);
    els.loginUsername.addEventListener('input', () => hideAuthError(els.loginError));
    els.loginPassword.addEventListener('input', () => hideAuthError(els.loginError));
    els.registerUsername.addEventListener('input', () => hideAuthError(els.registerError));
    els.registerFriendCode.addEventListener('input', () => {
      els.registerFriendCode.value = els.registerFriendCode.value.replace(/[^A-Za-z0-9]/g, '');
      hideAuthError(els.registerError);
    });
    els.registerPassword.addEventListener('input', () => hideAuthError(els.registerError));
    els.registerConfirm.addEventListener('input', () => hideAuthError(els.registerError));

    els.syncStatus.addEventListener('click', (event) => {
      if (!isSharedMode() || !state.user) return;
      event.stopPropagation();
      if (event.target.closest('.header-avatar')) {
        closeAccountMenu();
        openProfileDialog();
        return;
      }
      toggleAccountMenu();
    });
    els.logoutBtn.addEventListener('click', handleLogout);
    els.footerLogout.addEventListener('click', handleLogout);
    document.addEventListener('click', (event) => {
      if (els.accountMenu.hidden) return;
      if (!event.target.closest('.account-wrap')) closeAccountMenu();
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !els.accountMenu.hidden) {
        closeAccountMenu();
        els.syncStatus.focus();
      }
    });
  }

  function showAuthScreen(status = {}, message = '') {
    state.authStatus = status;
    finishBoot();
    document.body.classList.add('auth-mode');
    if (els.authScreen) els.authScreen.hidden = false;
    closeAccountMenu();

    const setupRequired = Boolean(status.setupRequired);
    els.authSetup.hidden = !setupRequired;
    els.authTabs.hidden = setupRequired;
    els.loginForm.hidden = setupRequired;
    els.registerForm.hidden = setupRequired;
    if (setupRequired) {
      els.authLocalUrl.textContent = status.localUrl || 'http://127.0.0.1:8000/';
      return;
    }

    const canRegister = status.canRegister !== false;
    els.registerTab.hidden = !canRegister;
    els.registerTab.disabled = !canRegister;
    const firstAccount = Number(status.accounts || 0) === 0;
    const claimCount = Number(status.legacyKitCount || 0);
    els.firstAccountNote.hidden = !(firstAccount && canRegister);
    if (!els.firstAccountNote.hidden) {
      els.firstAccountNote.innerHTML = claimCount > 0
        ? `这是本站第一个账户。注册后会继承当前机库中的 <b>${claimCount}</b> 条收藏。`
        : '这是本站第一个账户。';
    }

    switchAuthTab(status.claimableLegacy || firstAccount ? 'register' : 'login', { focus: false });
    if (message) {
      const target = state.authTab === 'register' ? els.registerError : els.loginError;
      setAuthError(target, message);
    }
    window.setTimeout(() => {
      const field = state.authTab === 'register' ? els.registerUsername : els.loginUsername;
      if (field && !field.closest('form').hidden) field.focus({ preventScroll: true });
    }, 80);
  }

  function switchAuthTab(tab, { focus = true } = {}) {
    state.authTab = tab;
    const isRegister = tab === 'register';
    els.loginTab.classList.toggle('is-active', !isRegister);
    els.registerTab.classList.toggle('is-active', isRegister);
    els.loginTab.setAttribute('aria-selected', String(!isRegister));
    els.registerTab.setAttribute('aria-selected', String(isRegister));
    els.loginForm.hidden = isRegister;
    els.registerForm.hidden = !isRegister;
    hideAuthError(els.loginError);
    hideAuthError(els.registerError);
    if (focus) {
      window.setTimeout(() => {
        const field = isRegister ? els.registerUsername : els.loginUsername;
        if (field) field.focus({ preventScroll: true });
      }, 20);
    }
  }

  function setAuthError(element, message) {
    if (!element) return;
    element.textContent = message;
    element.hidden = !message;
  }

  function hideAuthError(element) {
    if (!element) return;
    element.textContent = '';
    element.hidden = true;
  }

  /* -------------------------------------------------------
     Password recovery through a verified email
     ------------------------------------------------------- */
  function openForgotPasswordDialog() {
    els.forgotPasswordForm.reset();
    const typed = els.loginUsername ? els.loginUsername.value.trim() : '';
    if (typed) els.forgotUsername.value = typed;
    setAuthError(els.forgotError, '');
    setSettingsStatus(els.forgotStatus, '');
    openDialog(els.forgotPasswordDialog);
  }

  async function requestForgotPasswordCode() {
    if (els.forgotSendCodeBtn.disabled) return;
    const username = els.forgotUsername.value.trim();
    const email = els.forgotEmail.value.trim();
    setAuthError(els.forgotError, '');
    setSettingsStatus(els.forgotStatus, '');
    if (!username) {
      setAuthError(els.forgotError, '请输入用户名。');
      return;
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) {
      setAuthError(els.forgotError, '请输入该账户已验证的邮箱地址。');
      return;
    }
    els.forgotSendCodeBtn.disabled = true;
    setSettingsStatus(els.forgotStatus, '正在发送验证码…');
    try {
      const payload = await apiRequest(API_PASSWORD_FORGOT_REQUEST, {
        method: 'POST',
        body: { username, email },
        timeout: 25000,
      });
      setSettingsStatus(els.forgotStatus, payload.message || '如果信息匹配，验证码已发送。');
      els.forgotCode.focus({ preventScroll: true });
      startEmailCodeCooldown(els.forgotSendCodeBtn, 60);
    } catch (error) {
      setAuthError(els.forgotError, error.message || '验证码发送失败。');
      els.forgotSendCodeBtn.disabled = false;
    }
  }

  async function handleForgotPasswordReset(event) {
    event.preventDefault();
    if (els.forgotResetBtn.disabled) return;
    const username = els.forgotUsername.value.trim();
    const email = els.forgotEmail.value.trim();
    const code = els.forgotCode.value.trim();
    const newPassword = els.forgotNewPassword.value;
    const confirmPassword = els.forgotConfirmPassword.value;
    setAuthError(els.forgotError, '');
    setSettingsStatus(els.forgotStatus, '');
    if (!username || !email) {
      setAuthError(els.forgotError, '请填写用户名和绑定邮箱。');
      return;
    }
    if (!/^\d{6}$/.test(code)) {
      setAuthError(els.forgotError, '请输入 6 位邮箱验证码。');
      return;
    }
    if (newPassword.length < 8) {
      setAuthError(els.forgotError, '新密码至少需要 8 位。');
      return;
    }
    if (newPassword !== confirmPassword) {
      setAuthError(els.forgotError, '两次输入的新密码不一致。');
      return;
    }
    els.forgotResetBtn.disabled = true;
    els.forgotResetBtn.textContent = '重置中…';
    try {
      const payload = await apiRequest(API_PASSWORD_FORGOT_VERIFY, {
        method: 'POST',
        body: { username, email, code, newPassword },
        timeout: 20000,
      });
      closeDialog(els.forgotPasswordDialog);
      switchAuthTab('login');
      els.loginUsername.value = username;
      hideAuthError(els.loginError);
      showToast(payload.message || '密码已重置，请使用新密码登录');
      els.loginPassword.focus({ preventScroll: true });
    } catch (error) {
      setAuthError(els.forgotError, error.message || '密码重置失败。');
    } finally {
      els.forgotResetBtn.disabled = false;
      els.forgotResetBtn.textContent = '重置密码';
    }
  }

  function setAuthBusy(button, busy, busyLabel, idleLabel) {
    button.disabled = busy;
    button.textContent = busy ? busyLabel : idleLabel;
  }

  async function handleLoginSubmit(event) {
    event.preventDefault();
    hideAuthError(els.loginError);
    const username = els.loginUsername.value.trim();
    const password = els.loginPassword.value;
    if (!username || !password) {
      setAuthError(els.loginError, '请输入用户名和密码。');
      return;
    }

    setAuthBusy(els.loginSubmit, true, '登录中…', '登录机库');
    try {
      await apiRequest(API_AUTH_LOGIN, {
        method: 'POST',
        body: { username, password },
        timeout: 15000,
      });
      window.location.reload();
    } catch (error) {
      setAuthError(els.loginError, error.message || '登录失败，请稍后重试。');
      setAuthBusy(els.loginSubmit, false, '登录中…', '登录机库');
    }
  }

  async function handleRegisterSubmit(event) {
    event.preventDefault();
    hideAuthError(els.registerError);
    const username = els.registerUsername.value.trim();
    const friendCode = els.registerFriendCode.value.trim();
    const password = els.registerPassword.value;
    const confirm = els.registerConfirm.value;
    if (username.length < 2 || username.length > 24) {
      setAuthError(els.registerError, '用户名需为 2–24 位。');
      return;
    }
    if (friendCode && !/^[A-Za-z0-9]{4,20}$/.test(friendCode)) {
      setAuthError(els.registerError, '唯一ID只能使用大小写字母和数字，长度 4–20 位。');
      els.registerFriendCode.focus();
      return;
    }
    if (password.length < 8) {
      setAuthError(els.registerError, '密码至少需要 8 位。');
      return;
    }
    if (password !== confirm) {
      setAuthError(els.registerError, '两次输入的密码不一致。');
      els.registerConfirm.focus();
      return;
    }

    setAuthBusy(els.registerSubmit, true, '创建中…', '创建账户');
    try {
      const payload = await apiRequest(API_AUTH_REGISTER, {
        method: 'POST',
        body: { username, friendCode, password },
        timeout: 15000,
      });
      try {
        const claimed = Number(payload && payload.claimed) || 0;
        window.sessionStorage.setItem(
          FLASH_KEY,
          claimed > 0
            ? `注册成功，首次账户已继承 ${claimed} 条收藏。`
            : '注册成功，欢迎来到你的专属机库。',
        );
      } catch (error) {
        // sessionStorage is optional.
      }
      window.location.reload();
    } catch (error) {
      setAuthError(els.registerError, error.message || '注册失败，请稍后重试。');
      setAuthBusy(els.registerSubmit, false, '创建中…', '创建账户');
    }
  }

  function toggleAccountMenu() {
    if (!isSharedMode() || !state.user) return;
    const willOpen = els.accountMenu.hidden;
    els.accountMenu.hidden = !willOpen;
    els.syncStatus.setAttribute('aria-expanded', String(willOpen));
  }

  function closeAccountMenu() {
    if (!els.accountMenu) return;
    els.accountMenu.hidden = true;
    if (els.syncStatus) els.syncStatus.setAttribute('aria-expanded', 'false');
  }

  async function handleLogout() {
    closeAccountMenu();
    stopPresenceHeartbeat();
    els.logoutBtn.disabled = true;
    els.footerLogout.disabled = true;
    try {
      await apiRequest(API_SOCIAL_OFFLINE, { method: 'POST', timeout: 5000 }).catch(() => {});
      await apiRequest(API_AUTH_LOGOUT, { method: 'POST', timeout: 8000 });
      window.location.reload();
    } catch (error) {
      console.warn('Logout failed.', error);
      showToast(error.message || '退出登录失败，请稍后重试。', { type: 'error' });
      els.logoutBtn.disabled = false;
      els.footerLogout.disabled = false;
    }
  }

  /* -------------------------------------------------------
     Seed data + persistence
     ------------------------------------------------------- */
  function seedKits() {
    return SEED_KITS.map((kit) => ({ ...kit }));
  }

  function makeId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return `kit-${window.crypto.randomUUID()}`;
    }
    return `kit-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
  }

  function loadInitialKits() {
    let raw = null;
    try {
      raw = window.localStorage.getItem(STORAGE_KEY);
    } catch (error) {
      console.warn('Local storage is unavailable.', error);
      return { kits: seedKits(), unavailable: true };
    }

    if (raw === null) {
      return { kits: seedKits(), seeded: true };
    }

    try {
      const parsed = JSON.parse(raw);
      const list = Array.isArray(parsed) ? parsed : parsed && parsed.kits;
      if (!Array.isArray(list)) {
        throw new Error('Invalid archive format');
      }

      const cleaned = [];
      const seenIds = new Set();
      for (const item of list) {
        const kit = normalizeKit(item);
        if (!kit) continue;
        if (seenIds.has(kit.id)) kit.id = makeId();
        seenIds.add(kit.id);
        cleaned.push(kit);
      }

      if (!cleaned.length && list.length > 0) {
        throw new Error('No valid records found');
      }

      return { kits: cleaned };
    } catch (error) {
      console.warn('Could not read saved archive, using seed data.', error);
      return { kits: seedKits(), recovered: true };
    }
  }

  function persistKits() {
    try {
      const payload = {
        version: DATA_VERSION,
        updatedAt: new Date().toISOString(),
        kits: kitsWithPhotos(),
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      state.storageAvailable = true;
      return true;
    } catch (error) {
      console.warn('Could not save archive.', error);
      state.storageAvailable = false;
      return false;
    }
  }

  /* -------------------------------------------------------
     Shared archive API / sync
     ------------------------------------------------------- */
  function isSharedMode() {
    return state.mode === 'shared';
  }

  async function apiRequest(path, { method = 'GET', body = null, timeout = 15000, expectedRevision = null } = {}) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeout);
    try {
      const headers = {};
      if (body !== null) headers['Content-Type'] = 'application/json';
      if (expectedRevision !== null && expectedRevision !== undefined) {
        headers['X-Expected-Revision'] = String(expectedRevision);
      }
      const response = await fetch(path, {
        method,
        cache: 'no-store',
        signal: controller.signal,
        headers: Object.keys(headers).length ? headers : undefined,
        body: body !== null ? JSON.stringify(body) : undefined,
      });

      const text = await response.text();
      let payload = null;
      if (text) {
        try {
          payload = JSON.parse(text);
        } catch (error) {
          throw new Error('服务器返回了无法解析的数据。');
        }
      }
      if (!response.ok) {
        const requestError = new Error(
          (payload && payload.error) || `服务器请求失败（${response.status}）`,
        );
        requestError.status = response.status;
        throw requestError;
      }
      return payload;
    } catch (error) {
      if (error.name === 'AbortError') {
        throw new Error('请求超时，请检查网络连接。');
      }
      throw error;
    } finally {
      window.clearTimeout(timer);
    }
  }

  async function loadSharedArchive() {
    const payload = await apiRequest(API_ARCHIVE, { timeout: 10000 });
    return normalizeSharedArchive(payload);
  }

  function normalizeSharedArchive(payload) {
    if (!payload || !Array.isArray(payload.kits)) {
      throw new Error('账户档案数据格式不正确。');
    }

    const kits = [];
    const seenIds = new Set();
    for (const item of payload.kits) {
      const kit = normalizeKit(item);
      if (!kit || seenIds.has(kit.id)) continue;
      seenIds.add(kit.id);
      kits.push(kit);
    }

    const revisionNumber = Number(payload.revision);
    return {
      kits,
      revision: Number.isFinite(revisionNumber) ? Math.max(0, Math.trunc(revisionNumber)) : 0,
    };
  }

  function cacheKitPhotos(kits) {
    const photos = {};
    for (const kit of kits) {
      if (Array.isArray(kit.photos) && kit.photos.length) {
        photos[kit.id] = kit.photos;
        kit.photos = [];
      }
    }
    state.kitPhotos = photos;
  }

  function kitsWithPhotos(kits = state.kits) {
    const photoMap = state.kitPhotos || {};
    return kits.map((kit) => (
      photoMap[kit.id] ? { ...kit, photos: photoMap[kit.id] } : kit
    ));
  }

  function applySharedArchive(payload, { render = true } = {}) {
    const next = normalizeSharedArchive(payload);
    state.kits = next.kits;
    state.revision = next.revision;
    state.lastSyncAt = Date.now();
    cacheKitPhotos(state.kits);
    setSyncStatus('shared', '账户同步');
    if (render) renderAll();
    return next;
  }

  function isArchiveConflict(error) {
    return Boolean(error && error.status === 409 && /其他设备/.test(String(error.message || '')));
  }

  async function recoverArchiveConflict(error) {
    if (!isArchiveConflict(error)) return false;
    showToast('数据已在其他设备更新，正在加载最新版本，请确认后重试。', { type: 'error', duration: 7000 });
    try {
      const payload = await apiRequest(API_ARCHIVE, { timeout: 12000 });
      applySharedArchive(payload);
    } catch (syncError) {
      console.warn('Conflict refresh failed.', syncError);
    }
    return true;
  }

  function setSyncStatus(kind, label) {
    if (!els.syncStatus || !els.syncStatusText) return;
    els.syncStatus.dataset.state = kind;
    els.syncStatusText.textContent = label;

    let description = '';
    if (kind === 'shared') {
      const syncTime = state.lastSyncAt
        ? new Date(state.lastSyncAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
        : '';
      const username = state.user ? `：${state.user.username}` : '';
      description = `已登录${username} · 账户数据每 6 秒自动同步${syncTime ? ` · 最后同步 ${syncTime}` : ''}`;
    } else if (kind === 'offline') {
      description = '账户服务连接已中断，正在重试；修改可能会失败';
    } else if (kind === 'connecting') {
      description = '正在连接账户服务';
    } else {
      description = '本地模式：未连接账户服务，数据仅保存在当前浏览器';
    }

    els.syncStatus.title = description;
    els.syncStatus.setAttribute('aria-label', kind === 'shared' && state.user
      ? `账户菜单：已登录 ${state.user.username}`
      : `账户状态：${description}`);
  }

  function startSharedPolling() {
    if (state.pollTimer) return;
    state.pollTimer = window.setInterval(() => pollShared(), SHARED_POLL_MS);
    const refresh = () => {
      if (state.mode === 'shared') pollShared({ announce: false });
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) refresh();
    });
    if (!state.onlineBound) {
      state.onlineBound = true;
      window.addEventListener('online', () => {
        if (state.mode !== 'shared') return;
        window.clearTimeout(state.syncRetryTimer);
        state.syncRetryTimer = null;
        state.pollFailures = 0;
        setSyncStatus('connecting', '网络已恢复，正在同步…');
        pollShared({ announce: false });
      });
      window.addEventListener('offline', () => {
        if (state.mode === 'shared') setSyncStatus('offline', '网络已断开');
      });
    }
  }

  function scheduleSyncRetry(delay) {
    if (state.mode !== 'shared' || !navigator.onLine) return;
    window.clearTimeout(state.syncRetryTimer);
    state.syncRetryTimer = window.setTimeout(() => {
      state.syncRetryTimer = null;
      pollShared({ announce: false });
    }, delay);
  }

  async function pollShared({ announce = true } = {}) {
    if (state.mode !== 'shared' || state.polling || document.hidden) return;
    if (document.querySelector('dialog[open]')) {
      state.pendingSync = true;
      return;
    }

    window.clearTimeout(state.syncRetryTimer);
    state.syncRetryTimer = null;
    const wasOffline = els.syncStatus && els.syncStatus.dataset.state === 'offline';
    state.polling = true;
    try {
      const revisionPayload = await apiRequest(API_ARCHIVE_REVISION, { timeout: 6000 });
      const remoteRevision = Number(revisionPayload && revisionPayload.revision);
      state.lastSyncAt = Date.now();
      if (Number.isFinite(remoteRevision) && remoteRevision === state.revision) {
        state.pollFailures = 0;
        state.pendingSync = false;
        setSyncStatus('shared', '账户同步');
        if (wasOffline) showToast('网络已恢复，账户连接正常');
        return;
      }

      const payload = await apiRequest(API_ARCHIVE, { timeout: 10000 });
      const next = normalizeSharedArchive(payload);
      state.lastSyncAt = Date.now();
      state.pollFailures = 0;
      const changed = next.revision !== state.revision;
      if (changed) {
        state.kits = next.kits;
        cacheKitPhotos(state.kits);
        state.revision = next.revision;
        state.pendingSync = false;
        setSyncStatus('shared', '账户同步');
        renderAll();
        if (announce) showToast('已同步此账户的最新数据');
      } else {
        setSyncStatus('shared', '账户同步');
      }
    } catch (error) {
      if (error.status === 401) {
        window.location.reload();
        return;
      }
      state.pollFailures += 1;
      setSyncStatus('offline', '连接中断');
      if (wasOffline === false) {
        showToast('账户服务连接已中断，正在自动重试…', { type: 'error', duration: 5000 });
      }
      const retryDelay = Math.min(30000, 2500 * (2 ** Math.min(state.pollFailures - 1, 3)));
      scheduleSyncRetry(retryDelay);
    } finally {
      state.polling = false;
    }
  }

  function scheduleSharedSync(delay = 300) {
    if (state.mode !== 'shared') return;
    window.clearTimeout(state.syncScheduleTimer);
    state.syncScheduleTimer = window.setTimeout(() => {
      if (!document.querySelector('dialog[open]')) pollShared({ announce: false });
    }, delay);
  }

  function setSaveBusy(busy) {
    if (!els.saveBtn) return;
    els.saveBtn.disabled = busy;
    els.saveBtn.textContent = busy
      ? '保存中…'
      : state.formMode === 'edit' ? '保存修改' : '保存档案';
  }

  function normalizeKit(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;

    const name = String(raw.name || '').trim().slice(0, 60);
    if (!name) return null;

    const grade = Object.prototype.hasOwnProperty.call(GRADES, raw.grade) ? raw.grade : 'OTHER';
    const status = Object.prototype.hasOwnProperty.call(STATUS, raw.status) ? raw.status : 'backlog';
    const ratingNumber = Number(raw.rating);
    const rating = Number.isFinite(ratingNumber) ? clamp(Math.round(ratingNumber), 0, 5) : 0;
    const rawPrice = raw.price;
    const priceNumber = Number(rawPrice);
    const price = rawPrice === '' || rawPrice === null || rawPrice === undefined || !Number.isFinite(priceNumber)
      ? null
      : Math.max(0, Math.round(priceNumber * 100) / 100);

    const id = typeof raw.id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(raw.id)
      ? raw.id
      : makeId();

    const createdAt = normalizeTimestamp(raw.createdAt) || new Date().toISOString();
    const updatedAt = normalizeTimestamp(raw.updatedAt) || createdAt;

    return {
      id,
      name,
      grade,
      scale: String(raw.scale || '无比例').trim().slice(0, 12) || '无比例',
      series: String(raw.series || '').trim().slice(0, 40),
      status,
      rating,
      progress: Array.isArray(raw.progress)
        ? PROGRESS_STAGES.filter((stage) => raw.progress.includes(stage))
        : [],
      price,
      purchaseDate: sanitizeDate(raw.purchaseDate),
      buildDate: sanitizeDate(raw.buildDate),
      channel: String(raw.channel || '').trim().slice(0, 30),
      notes: String(raw.notes || '').trim().slice(0, MAX_NOTES),
      image: safeImageUrl(raw.image),
      photos: Array.isArray(raw.photos)
        ? raw.photos.map((photo) => safeImageUrl(photo)).filter(Boolean).slice(0, MAX_KIT_PHOTOS)
        : [],
      createdAt,
      updatedAt,
      reviewStatus: ['pending', 'approved', 'rejected'].includes(raw.reviewStatus) ? raw.reviewStatus : 'approved',
      reviewSource: String(raw.reviewSource || '').slice(0, 20),
      reviewReason: String(raw.reviewReason || '').slice(0, 300),
      submittedAt: normalizeTimestamp(raw.submittedAt) || '',
      reviewedAt: normalizeTimestamp(raw.reviewedAt) || '',
    };
  }

  function normalizeTimestamp(value) {
    if (!value) return '';
    const time = Date.parse(String(value));
    return Number.isNaN(time) ? '' : new Date(time).toISOString();
  }

  /* -------------------------------------------------------
     Rendering — overall
     ------------------------------------------------------- */
  /* -------------------------------------------------------
     Pilot rank titles
     ------------------------------------------------------- */
  function getHeldKits() {
    return state.kits.filter((kit) => kit.status !== 'wishlist');
  }

  function getHeldKitCount() {
    return getHeldKits().length;
  }

  function getPilotRank(count) {
    const total = Math.max(0, Number(count) || 0);
    let index = 0;
    PILOT_RANKS.forEach((rank, position) => {
      if (total >= rank.min) index = position;
    });
    const current = PILOT_RANKS[index];
    const next = PILOT_RANKS[index + 1] || null;
    const remaining = next ? Math.max(0, next.min - total) : 0;
    const span = next ? next.min - current.min : 0;
    const progress = next ? Math.min(1, Math.max(0, (total - current.min) / span)) : 1;
    return { current, next, total, remaining, progress, index };
  }

  function bindAchievementEvents() {
    els.achievementDialog.addEventListener('close', () => {
      els.achievementDialog.classList.remove('is-showing');
    });
    els.announcementDialog.addEventListener('close', clearAnnouncementTimers);
  }

  function showAchievementUnlock(rank, total) {
    if (!rank || !els.achievementDialog) return;
    els.achievementImage.src = rank.image;
    els.achievementImage.alt = `${rank.name}成就配图`;
    els.achievementStamp.textContent = rank.name;
    els.achievementTitle.textContent = rank.name;
    els.achievementDesc.textContent = rank.desc;
    els.achievementPrompt.textContent = rank.prompt;
    els.achievementProgress.textContent = `已持有 ${total} 台机体 · 达成「${rank.name}」`;
    els.achievementDialog.classList.add('is-showing');
    openDialog(els.achievementDialog);
  }

  function maybeCelebrateRank(previousIndex) {
    const info = getPilotRank(getHeldKitCount());
    if (info.index <= previousIndex) return;
    const unlocked = PILOT_RANKS[info.index];
    window.setTimeout(() => showAchievementUnlock(unlocked, info.total), 420);
  }

  /* -------------------------------------------------------
     Entry announcement
     ------------------------------------------------------- */
  function announcementSignature(text) {
    let hash = 2166136261;
    for (let index = 0; index < text.length; index += 1) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(36);
  }

  function announcementWasSeen(signature) {
    try {
      return window.localStorage.getItem(ANNOUNCEMENT_SEEN_KEY) === signature;
    } catch (error) {
      return false;
    }
  }

  function markAnnouncementSeen(signature) {
    try { window.localStorage.setItem(ANNOUNCEMENT_SEEN_KEY, signature); } catch (error) { /* ignore */ }
  }

  function clearAnnouncementTimers() {
    if (state.announcementTimer) {
      window.clearTimeout(state.announcementTimer);
      state.announcementTimer = null;
    }
    if (state.announcementInterval) {
      window.clearInterval(state.announcementInterval);
      state.announcementInterval = null;
    }
  }

  function loadAnnouncementAndShow() {
    const fallback = {
      enabled: true,
      text: '本网站所有内容目前仅用于学术交流与测试，无其他商业用途！！！',
      duration: 5,
    };
    fetch('/api/site/announcement', { headers: { Accept: 'application/json' }, cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error('announcement unavailable'))))
      .then((payload) => {
        const announcement = payload && payload.announcement ? payload.announcement : fallback;
        if (announcement.enabled !== false) showAnnouncement(announcement);
      })
      .catch(() => showAnnouncement(fallback));
  }

  function showAnnouncement(settings = {}) {
    if (!els.announcementDialog || els.announcementDialog.open) return;
    const message = String(settings.text || '').trim() || '本网站所有内容目前仅用于学术交流与测试，无其他商业用途！！！';
    const signature = announcementSignature(message);
    if (announcementWasSeen(signature)) return;
    markAnnouncementSeen(signature);
    const duration = Math.max(3, Math.min(30, Number(settings.duration) || 5));
    if (els.announcementMessage) els.announcementMessage.textContent = message;
    clearAnnouncementTimers();
    let remaining = duration;
    const paint = () => {
      if (els.announcementCountdown) {
        els.announcementCountdown.textContent = `${remaining} 秒后自动关闭`;
      }
      if (els.announcementBar) {
        els.announcementBar.style.width = `${(remaining / duration) * 100}%`;
      }
    };
    paint();
    openDialog(els.announcementDialog);
    state.announcementInterval = window.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        clearAnnouncementTimers();
        closeDialog(els.announcementDialog);
        return;
      }
      paint();
    }, 1000);
    state.announcementTimer = window.setTimeout(() => {
      clearAnnouncementTimers();
      closeDialog(els.announcementDialog);
    }, duration * 1000);
  }

  function renderAll() {
    renderStats();
    renderFeatured();
    renderCollection();
    renderAnalytics();
  }

  function renderStats() {
    const metrics = computeMetrics();

    els.statTotal.textContent = pad2(metrics.total);
    els.statTotalFoot.textContent = `今年新增 ${metrics.thisYear} 台`;
    els.statRate.textContent = String(metrics.completionRate);
    els.statRateBar.style.width = `${metrics.completionRate}%`;
    els.statRateFoot.textContent = `已完成 ${metrics.completed} · 在制 ${metrics.building}`;
    els.statSpend.textContent = formatMoney(metrics.spend);
    els.statSpendFoot.textContent = metrics.wishlist
      ? `不含 ${metrics.wishlist} 台愿望清单`
      : '全部为自有模型';
    els.statRating.textContent = metrics.averageRating === null ? '—' : metrics.averageRating.toFixed(1);
    els.statRatingFoot.textContent = metrics.ratedCount
      ? `基于 ${metrics.ratedCount} 台已完成机体`
      : '暂无评分';
    els.statRatingStars.innerHTML = miniStarsMarkup(metrics.averageRating || 0);
  }

  function computeMetrics() {
    const total = state.kits.length;
    const counts = countStatuses(state.kits);
    const owned = state.kits.filter((kit) => kit.status !== 'wishlist');
    const spend = owned.reduce((sum, kit) => sum + (Number.isFinite(kit.price) ? kit.price : 0), 0);
    const rated = state.kits.filter((kit) => kit.status === 'completed' && kit.rating > 0);
    const averageRating = rated.length
      ? rated.reduce((sum, kit) => sum + kit.rating, 0) / rated.length
      : null;
    const completionRate = owned.length
      ? Math.round((counts.completed / owned.length) * 100)
      : 0;
    const thisYear = owned.filter((kit) => getYear(kit.purchaseDate) === new Date().getFullYear()).length;

    return {
      total,
      completed: counts.completed,
      building: counts.building,
      backlog: counts.backlog,
      wishlist: counts.wishlist,
      spend,
      completionRate,
      averageRating,
      ratedCount: rated.length,
      thisYear,
    };
  }

  function countStatuses(kits) {
    return kits.reduce((counts, kit) => {
      if (Object.prototype.hasOwnProperty.call(counts, kit.status)) counts[kit.status] += 1;
      return counts;
    }, { completed: 0, building: 0, backlog: 0, wishlist: 0 });
  }

  function renderFeatured() {
    const kit = getFeaturedKit();
    const metrics = computeMetrics();
    els.featuredRate.textContent = String(metrics.completionRate);
    els.featuredRateBar.style.width = `${metrics.completionRate}%`;

    if (!kit) {
      state.featuredId = null;
      els.featuredSerial.textContent = 'UNIT / ---';
      els.featuredStatus.hidden = true;
      els.featuredName.textContent = '等待第一台机体入库';
      els.featuredMeta.textContent = '点击「录入新机体」建立你的第一份档案';
      els.featuredOpen.innerHTML = `录入第一台 ${arrowUpRightIcon()}`;
      els.featuredArt.innerHTML = coverPlaceholderMarkup();
      return;
    }

    state.featuredId = kit.id;
    els.featuredSerial.textContent = `UNIT / ${serialFor(kit)}`;
    els.featuredStatus.hidden = false;
    els.featuredStatus.className = `status-pill status-${kit.status}`;
    els.featuredStatus.textContent = STATUS[kit.status].label;
    els.featuredName.textContent = kit.name;
    els.featuredMeta.textContent = [
      GRADES[kit.grade].label,
      kit.scale,
      kit.series || '出处未记录',
    ].join(' · ');
    els.featuredOpen.innerHTML = `查看档案 ${arrowUpRightIcon()}`;
    els.featuredArt.innerHTML = coverMarkup(kit);
  }

  function getFeaturedKit() {
    if (!state.kits.length) return null;
    const completed = state.kits.filter((kit) => kit.status === 'completed');
    if (completed.length) {
      return completed
        .slice()
        .sort((a, b) => {
          const dateCompare = parseTime(b.buildDate) - parseTime(a.buildDate);
          return dateCompare || parseTime(b.createdAt) - parseTime(a.createdAt);
        })[0];
    }
    return state.kits.slice().sort((a, b) => parseTime(b.createdAt) - parseTime(a.createdAt))[0];
  }

  /* -------------------------------------------------------
     Rendering — collection
     ------------------------------------------------------- */
  function readCollectionDensity() {
    try {
      const saved = window.localStorage.getItem(COLLECTION_DENSITY_KEY);
      return ['large', 'normal', 'compact'].includes(saved) ? saved : 'normal';
    } catch (error) {
      return 'normal';
    }
  }

  function applyCollectionDensity(value, persist = false) {
    const selected = ['large', 'normal', 'compact'].includes(value) ? value : 'normal';
    if (!els.collectionGrid) return;
    els.collectionGrid.dataset.density = selected;
    document.querySelectorAll('[data-density]').forEach((button) => {
      const active = button.dataset.density === selected;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    if (persist) {
      try { window.localStorage.setItem(COLLECTION_DENSITY_KEY, selected); } catch (error) { /* ignore */ }
    }
  }

  async function loadAuthPeople() {
    const container = document.getElementById('authPeopleCards');
    if (!container) return;
    try {
      const payload = await apiRequest(API_PEOPLE, { timeout: 6000 });
      const people = Array.isArray(payload.people) ? payload.people : [];
      if (!people.length) return;
      container.innerHTML = people.map((person) => {
        const name = String(person.name || '未命名').slice(0, 50);
        const title = String(person.title || '胶圈人物').slice(0, 60);
        const avatar = safeImageUrl(person.avatar);
        return `<article class="auth-pilot-card">
          ${avatar ? `<img src="${escapeHTML(avatar)}" alt="${escapeHTML(name)}头像" decoding="async">` : `<span class="auth-pilot-fallback">${escapeHTML(name.slice(0, 1))}</span>`}
          <div><strong>${escapeHTML(name)}</strong><span>${escapeHTML(title)}</span></div>
        </article>`;
      }).join('');
    } catch (error) {
      // Keep the static fallback cards when the public people endpoint is unavailable.
    }
  }

  function renderPeopleProfileDetail(detail) {
    const lines = String(detail || '').split(/\r?\n/);
    let html = '';
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      if (line.startsWith('## ')) {
        html += `<h4>${escapeHTML(line.slice(3))}</h4>`;
      } else if (line.startsWith('- ')) {
        html += `<p class="people-detail-line">• ${escapeHTML(line.slice(2))}</p>`;
      } else {
        html += `<p>${escapeHTML(line)}</p>`;
      }
    }
    return html || '<p>暂无详细资料。</p>';
  }

  function openPeopleProfile(personId) {
    const person = peopleProfileCache.get(String(personId || ''));
    const dialog = document.getElementById('peopleProfileDialog');
    if (!person || !dialog) return;
    const name = String(person.name || '未命名').slice(0, 50);
    const title = String(person.title || '胶圈人物').slice(0, 60);
    const bio = String(person.bio || '').slice(0, 500);
    const detail = String(person.detail || '').slice(0, 12000);
    const avatar = safeImageUrl(person.avatar);
    document.getElementById('peopleProfileName').textContent = name;
    document.getElementById('peopleProfileRole').textContent = title;
    document.getElementById('peopleProfileBio').textContent = bio || '暂无简介';
    document.getElementById('peopleProfileBio').hidden = !bio;
    const avatarBox = document.getElementById('peopleProfileAvatar');
    avatarBox.innerHTML = avatar
      ? `<img src="${escapeHTML(avatar)}" alt="${escapeHTML(name)}头像" decoding="async">`
      : `<span>${escapeHTML(name.slice(0, 1))}</span>`;
    const tags = Array.isArray(person.tags) ? person.tags.slice(0, 8) : [];
    document.getElementById('peopleProfileTags').innerHTML = tags
      .map((tag) => `<span class="people-tag">${escapeHTML(String(tag).slice(0, 20))}</span>`)
      .join('');
    const extraLinks = (Array.isArray(person.links) ? person.links : [])
      .filter((item) => item && /^https?:\/\//i.test(String(item.url || '').trim()))
      .slice(0, 8);
    const linksBox = document.getElementById('peopleProfileLinks');
    linksBox.innerHTML = extraLinks.map((item) => (
      `<a class="people-profile-link-chip" href="${escapeHTML(String(item.url).trim())}" target="_blank" rel="noopener noreferrer">${escapeHTML(String(item.label || '相关链接').slice(0, 40))} <span aria-hidden="true">↗</span></a>`
    )).join('');
    linksBox.hidden = extraLinks.length === 0;
    document.getElementById('peopleProfileDetail').innerHTML = renderPeopleProfileDetail(detail);
    const link = document.getElementById('peopleProfileLink');
    const href = String(person.link || '').trim();
    if (/^https?:\/\//i.test(href)) {
      link.href = href;
      link.hidden = false;
    } else {
      link.removeAttribute('href');
      link.hidden = true;
    }
    openDialog(dialog);
  }

  function handlePeopleGridClick(event) {
    const trigger = event.target.closest('[data-people-profile]');
    if (!trigger) return;
    event.preventDefault();
    openPeopleProfile(trigger.getAttribute('data-people-profile'));
  }

  function handlePeopleGridKeydown(event) {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const trigger = event.target.closest('[data-people-profile]');
    if (!trigger) return;
    event.preventDefault();
    openPeopleProfile(trigger.getAttribute('data-people-profile'));
  }

  async function loadPeopleSection() {
    if (!els.peopleGrid) return;
    try {
      const payload = await apiRequest(API_PEOPLE, { timeout: 8000 });
      const people = Array.isArray(payload.people) ? payload.people : [];
      if (!people.length) return;
      if (!els.peopleGrid.dataset.profileBound) {
        els.peopleGrid.addEventListener('click', handlePeopleGridClick);
        els.peopleGrid.addEventListener('keydown', handlePeopleGridKeydown);
        els.peopleGrid.dataset.profileBound = '1';
      }
      peopleProfileCache.clear();
      for (const person of people) {
        peopleProfileCache.set(String(person.id || ''), person);
      }
      if (els.peopleCount) els.peopleCount.textContent = String(people.length).padStart(2, '0');
      els.peopleGrid.innerHTML = people.map((person) => {
        const name = String(person.name || '未命名').slice(0, 50);
        const title = String(person.title || '胶圈人物').slice(0, 60);
        const bio = String(person.bio || '').slice(0, 500);
        const avatar = safeImageUrl(person.avatar);
        const tags = Array.isArray(person.tags) ? person.tags.slice(0, 8) : [];
        const hasDetail = Boolean(String(person.detail || '').trim());
        const link = String(person.link || '').trim();
        const linkHref = /^https?:\/\//i.test(link) ? link : '';
        const extraLinks = (Array.isArray(person.links) ? person.links : [])
          .filter((item) => item && /^https?:\/\//i.test(String(item.url || '').trim()))
          .slice(0, 8);
        const fallback = escapeHTML(name.slice(0, 1));
        const profileAttrs = hasDetail
          ? ` data-people-profile="${escapeHTML(String(person.id || ''))}" role="button" tabindex="0" aria-label="查看${escapeHTML(name)}的完整资料"`
          : '';
        return `<article class="people-card">
          <div class="people-avatar${hasDetail ? ' is-profile-trigger' : ''}"${profileAttrs}>${avatar ? `<img src="${escapeHTML(avatar)}" alt="${escapeHTML(name)}头像" loading="lazy" decoding="async">` : fallback}</div>
          <div class="people-copy">
            <p class="people-role">${escapeHTML(title)}</p>
            <h3>${escapeHTML(name)}</h3>
            <p class="people-bio">${escapeHTML(bio || '暂无介绍')}</p>
            ${tags.length ? `<div class="people-tags">${tags.map((tag) => `<span class="people-tag">${escapeHTML(String(tag).slice(0, 20))}</span>`).join('')}</div>` : ''}
            ${(hasDetail || linkHref || extraLinks.length) ? `<div class="people-card-actions">
              ${extraLinks.map((item) => `<a class="people-profile-link people-profile-battle" href="${escapeHTML(String(item.url).trim())}" target="_blank" rel="noopener noreferrer">▶ ${escapeHTML(String(item.label || '相关视频').slice(0, 40))} <span aria-hidden="true">↗</span></a>`).join('')}
              ${hasDetail ? `<button class="people-profile-link" type="button" data-people-profile="${escapeHTML(String(person.id || ''))}">完整资料 <span aria-hidden="true">↗</span></button>` : ''}
              ${linkHref ? `<a class="people-profile-link" href="${escapeHTML(linkHref)}" target="_blank" rel="noopener noreferrer">B站主页 <span aria-hidden="true">↗</span></a>` : ''}
            </div>` : ''}
          </div>
        </article>`;
      }).join('');
    } catch (error) {
      // Keep the server-rendered fallback cards when the endpoint is unavailable.
    }
  }

  function renderCollection() {
    const list = getVisibleKits();
    const filtering = hasActiveFilters();

    els.resultCount.textContent = pad2(list.length);
    els.filterSummary.textContent = buildFilterSummary();
    els.clearFilters.hidden = !filtering;

    if (!list.length) {
      els.collectionGrid.innerHTML = '';
      els.emptyState.hidden = false;
      renderEmptyState(filtering);
    } else {
      els.emptyState.hidden = true;
      els.collectionGrid.innerHTML = list
        .map((kit, index) => renderKitCard(kit, index))
        .join('');
      markPortraitCovers(els.collectionGrid);
    }
  }

  function renderEmptyState(filtering) {
    const noData = state.kits.length === 0;

    if (noData) {
      els.emptyTitle.textContent = '机库还没有档案';
      els.emptyText.textContent = '录入第一台高达模型，开始建立你的专属图鉴。';
      els.emptyActionBtn.textContent = '录入第一台';
      els.emptyClearBtn.hidden = !filtering;
    } else {
      els.emptyTitle.textContent = '没有找到匹配的档案';
      els.emptyText.textContent = '换个关键词，或清除筛选条件再看看。';
      els.emptyActionBtn.textContent = '清除筛选';
      els.emptyClearBtn.hidden = true;
    }
  }

  function renderKitCard(kit, index) {
    const meta = GRADES[kit.grade];
    const status = STATUS[kit.status];
    const serial = serialFor(kit);
    const dateLabel = kit.purchaseDate
      ? `入库 ${formatMonth(kit.purchaseDate)}`
      : kit.status === 'wishlist'
        ? '愿望清单'
        : `归档 ${formatMonth(kit.createdAt)}`;
    const priceMarkup = kit.price === null
      ? '<span class="kit-price is-empty">价格未记录</span>'
      : `<span class="kit-price">¥ ${formatMoney(kit.price)}</span>`;
    const reviewBadge = kit.reviewStatus === 'pending'
      ? `<span class="review-badge is-pending" title="${escapeHTML(kit.reviewReason || '等待管理员审核')}">审核中</span>`
      : kit.reviewStatus === 'rejected'
        ? `<span class="review-badge is-rejected" title="${escapeHTML(kit.reviewReason || '未通过自动审核')}">未通过</span>`
        : '';
    const statusOptions = STATUS_FORM_ORDER.map((key) => (
      `<option value="${key}"${key === kit.status ? ' selected' : ''}>${escapeHTML(STATUS[key].label)}</option>`
    )).join('');
    const stars = Array.from({ length: 5 }, (_, index) => {
      const value = index + 1;
      return `<button class="quick-star${value <= kit.rating ? ' on' : ''}" type="button" data-quick-rating="${value}" aria-label="评 ${value} 星" title="评 ${value} 星">★</button>`;
    }).join('');

    return `
      <article class="kit-card" role="button" tabindex="0"
        data-id="${escapeHTML(kit.id)}"
        aria-label="查看 ${escapeHTML(kit.name)} 的档案"
        style="--i:${Math.min(index, 8)}">
        <div class="kit-media" style="--grade-color:${meta.color}">
          ${coverMarkup(kit)}
          <span class="grade-badge">${escapeHTML(meta.label)}</span>
          <span class="status-pill status-${kit.status} on-image media-status">${escapeHTML(status.label)}</span>
          <div class="media-caption">
            <span>NO. ${serial}</span>
            <span>${escapeHTML(kit.scale)} / ${escapeHTML(meta.label)}</span>
          </div>
        </div>
        <div class="kit-body">
          <p class="kit-series">${escapeHTML(kit.series || '出处未记录')}</p>
          <h3 class="kit-title">${escapeHTML(kit.name)}</h3>
          <div class="kit-meta">
            ${reviewBadge}
            <span class="kit-date">${escapeHTML(dateLabel)}</span>
          </div>
          <div class="kit-quick-controls">
            <div class="kit-quick-rating" role="group" aria-label="快速评分">
              <span class="kit-quick-label">评分</span>${stars}
            </div>
            <label class="kit-quick-status">
              <span class="kit-quick-label">状态</span>
              <select data-quick-status aria-label="更改完成状态">${statusOptions}</select>
            </label>
          </div>
          <div class="kit-footer">
            ${priceMarkup}
            <span class="kit-open">查看档案 ${arrowUpRightIcon()}</span>
          </div>
        </div>
      </article>
    `;
  }

  function askStatusDetails({ fromStatus, toStatus, kit = {} }) {
    const needPurchase = fromStatus === 'wishlist' && toStatus !== 'wishlist';
    const needBuild = toStatus === 'completed' && !kit.buildDate;
    if (!needPurchase && !needBuild) return Promise.resolve(null);
    return new Promise((resolve) => {
      if (statusDetailResolver) {
        const previous = statusDetailResolver;
        statusDetailResolver = null;
        previous(null);
      }
      statusDetailResolver = resolve;
      els.statusPurchaseDateField.hidden = !needPurchase;
      els.statusPurchasePriceField.hidden = !needPurchase;
      els.statusBuildDateField.hidden = !needBuild;
      els.statusPurchaseDate.value = localISODate();
      els.statusPurchasePrice.value = needPurchase && kit.price !== null && kit.price !== undefined
        ? String(kit.price)
        : '';
      els.statusBuildDate.value = needBuild ? (kit.buildDate || localISODate()) : (kit.buildDate || '');
      els.statusDetailTitle.textContent = needPurchase ? '确认购买信息' : '确认完成日期';
      if (needPurchase && needBuild) {
        els.statusDetailNote.textContent = '从愿望清单转为已完成，请确认实际购买日期、金额和完成日期。';
      } else if (needPurchase) {
        els.statusDetailNote.textContent = '从愿望清单转为已购买，请确认实际购买日期和金额。';
      } else {
        els.statusDetailNote.textContent = '将制作状态改为已完成，请确认完成日期。';
      }
      setSettingsStatus(els.statusDetailError, '');
      openDialog(els.statusDetailDialog);
      window.setTimeout(() => {
        const first = [els.statusPurchaseDate, els.statusPurchasePrice, els.statusBuildDate]
          .find((input) => input && !input.closest('.field').hidden);
        first?.focus({ preventScroll: true });
      }, 60);
    });
  }

  async function quickUpdateKit(kitId, patch) {
    const index = state.kits.findIndex((kit) => kit.id === kitId);
    if (index === -1 || quickSaving.has(kitId)) return;
    const nextPatch = {};
    if (Object.prototype.hasOwnProperty.call(patch, 'rating')) {
      nextPatch.rating = Math.max(0, Math.min(5, Math.round(Number(patch.rating) || 0)));
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'status')) {
      if (!Object.prototype.hasOwnProperty.call(STATUS, patch.status)) return;
      nextPatch.status = patch.status;
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'purchaseDate')) {
      nextPatch.purchaseDate = sanitizeDate(patch.purchaseDate);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'buildDate')) {
      nextPatch.buildDate = sanitizeDate(patch.buildDate);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'price')) {
      if (patch.price === null || patch.price === '') {
        nextPatch.price = null;
      } else {
        const priceNumber = Number(patch.price);
        if (!Number.isFinite(priceNumber) || priceNumber < 0) return;
        nextPatch.price = Math.round(priceNumber * 100) / 100;
      }
    }
    if (!Object.keys(nextPatch).length) return;

    const previous = { ...state.kits[index] };
    const message = Object.prototype.hasOwnProperty.call(nextPatch, 'rating')
      ? (nextPatch.rating ? `已评分：${nextPatch.rating} 星` : '已清除评分')
      : `状态已改为「${STATUS[nextPatch.status].label}」`;

    if (!isSharedMode()) {
      state.kits[index] = {
        ...state.kits[index],
        ...nextPatch,
        updatedAt: new Date().toISOString(),
      };
      const ok = persistKits();
      renderAll();
      showToast(ok ? message : `${message}，但浏览器本地保存失败。`, { type: ok ? undefined : 'error' });
      return;
    }

    quickSaving.add(kitId);
    state.kits[index] = { ...state.kits[index], ...nextPatch };
    renderAll();
    try {
      const result = await apiRequest(`${API_KITS}/${encodeURIComponent(kitId)}`, {
        method: 'PATCH',
        body: nextPatch,
        timeout: 12000,
        expectedRevision: state.revision,
      });
      const currentIndex = state.kits.findIndex((kit) => kit.id === kitId);
      if (result && result.kit && currentIndex !== -1) {
        const updated = normalizeKit({ ...state.kits[currentIndex], ...result.kit, photos: [] });
        if (updated) state.kits[currentIndex] = updated;
      }
      const nextRevision = Number(result && result.revision);
      if (Number.isFinite(nextRevision)) state.revision = Math.max(0, Math.trunc(nextRevision));
      state.lastSyncAt = Date.now();
      renderAll();
      showToast(message);
    } catch (error) {
      const currentIndex = state.kits.findIndex((kit) => kit.id === kitId);
      if (currentIndex !== -1) state.kits[currentIndex] = previous;
      renderAll();
      if (!(await recoverArchiveConflict(error))) {
        showToast(error.message || '快捷修改失败，请稍后重试。', { type: 'error' });
      }
    } finally {
      quickSaving.delete(kitId);
    }
  }

  function compactSearchText(value) {
    return String(value || '').normalize('NFKC').toLowerCase()
      .replace(/[\s\-_·•.,，。:：;；/\\|'"“”‘’()（）\[\]【】+]/g, '');
  }

  function buildKitSearchIndex(kit) {
    const grade = GRADES[kit.grade] || GRADES.OTHER;
    const status = STATUS[kit.status] || STATUS.backlog;
    const fields = [
      kit.name,
      kit.series,
      kit.scale,
      kit.channel,
      kit.notes,
      ...(Array.isArray(kit.progress) ? kit.progress : []),
      grade.label,
      grade.name,
      status.label,
      formatDate(kit.purchaseDate),
      formatDate(kit.buildDate),
    ];
    let compact = compactSearchText(fields.join(' '));
    const aliasTerms = [];
    for (const [alias, equivalent] of SEARCH_ALIASES) {
      const aliasCompact = compactSearchText(alias);
      const equivalentCompact = compactSearchText(equivalent);
      if (compact.includes(aliasCompact) || compact.includes(equivalentCompact)) {
        aliasTerms.push(alias, equivalent);
      }
    }
    if (aliasTerms.length) compact = `${compact} ${compactSearchText(aliasTerms.join(' '))}`;
    return compact;
  }

  function getSearchQueryTokens(query) {
    const rawTokens = String(query || '').trim().split(/[\s,，;；|/]+/).filter(Boolean);
    const gradePrefixes = Object.keys(GRADES).filter((grade) => grade !== 'OTHER').map((grade) => grade.toLowerCase());
    const tokens = [];
    for (const raw of rawTokens) {
      const compact = compactSearchText(raw);
      if (!compact) continue;
      let split = false;
      for (const grade of gradePrefixes) {
        if (compact.startsWith(grade) && compact.length > grade.length) {
          tokens.push(grade, compact.slice(grade.length));
          split = true;
          break;
        }
      }
      if (!split) tokens.push(compact);
    }
    return tokens;
  }

  function duplicateModelKey(kit) {
    let name = compactSearchText(kit.name);
    const grade = String(kit.grade || 'OTHER').toLowerCase();
    if (name.startsWith(grade) && name.length > grade.length) name = name.slice(grade.length);
    return `${name}|${grade}|${String(kit.scale || '无比例')}`;
  }

  function getVisibleKits() {
    const query = state.search.trim();
    const queryTokens = getSearchQueryTokens(query);
    let list = state.kits.filter((kit) => {
      if (state.grade !== 'all' && kit.grade !== state.grade) return false;
      if (state.status !== 'all' && kit.status !== state.status) return false;
      if (queryTokens.length) {
        const haystack = buildKitSearchIndex(kit);
        if (!queryTokens.every((token) => haystack.includes(token))) return false;
      }
      return true;
    });

    list = list.slice();
    switch (state.sort) {
      case 'oldest':
        list.sort((a, b) => kitDateValue(a) - kitDateValue(b));
        break;
      case 'rating':
        list.sort((a, b) => (b.rating - a.rating) || (kitDateValue(b) - kitDateValue(a)));
        break;
      case 'price':
        list.sort((a, b) => ((b.price || 0) - (a.price || 0)) || (kitDateValue(b) - kitDateValue(a)));
        break;
      case 'name':
        list.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'));
        break;
      case 'newest':
      default:
        list.sort((a, b) => kitDateValue(b) - kitDateValue(a));
        break;
    }
    return list;
  }

  function hasActiveFilters() {
    return Boolean(state.search.trim()) || state.grade !== 'all' || state.status !== 'all';
  }

  function buildFilterSummary() {
    if (!hasActiveFilters()) return '全部机体';
    const parts = [];
    if (state.search.trim()) parts.push(`搜索「${truncate(state.search.trim(), 12)}」`);
    if (state.grade !== 'all') parts.push(GRADES[state.grade].filterLabel);
    if (state.status !== 'all') parts.push(STATUS[state.status].label);
    return parts.join(' · ');
  }

  function resetFilters() {
    state.search = '';
    state.grade = 'all';
    state.status = 'all';
    els.searchInput.value = '';
    els.gradeFilter.value = 'all';
    els.statusFilter.value = 'all';
    renderCollection();
  }

  /* -------------------------------------------------------
     Rendering — analytics
     ------------------------------------------------------- */
  function renderAnalytics() {
    renderGradeChart();
    renderStatusChart();
    renderRecentList();
  }

  function renderGradeChart() {
    const counts = GRADE_ORDER.reduce((result, grade) => {
      result[grade] = 0;
      return result;
    }, {});
    state.kits.forEach((kit) => {
      counts[kit.grade] = (counts[kit.grade] || 0) + 1;
    });

    const present = GRADE_ORDER.filter((grade) => counts[grade] > 0);
    if (!present.length) {
      els.gradeChart.innerHTML = '<div class="panel-empty">还没有可统计的机体档案</div>';
      return;
    }

    const max = Math.max(...present.map((grade) => counts[grade]));
    els.gradeChart.innerHTML = present.map((grade) => {
      const meta = GRADES[grade];
      const width = Math.max(7, Math.round((counts[grade] / max) * 100));
      return `
        <div class="grade-row" style="--bar-color:${meta.color}">
          <span class="grade-label">
            <i></i>
            <b>${escapeHTML(meta.label)}</b>
            <span>${escapeHTML(meta.name)}</span>
          </span>
          <span class="grade-track"><i class="grade-fill" style="width:${width}%"></i></span>
          <span class="grade-count">${String(counts[grade]).padStart(2, '0')}</span>
        </div>
      `;
    }).join('');
  }

  function renderStatusChart() {
    const counts = countStatuses(state.kits);
    const total = state.kits.length;
    els.donutTotal.textContent = String(total);

    const present = STATUS_STATS_ORDER.filter((key) => counts[key] > 0);
    if (present.length && total > 0) {
      let cursor = 0;
      const segments = present.map((key, index) => {
        const start = cursor;
        cursor += (counts[key] / total) * 100;
        const end = index === present.length - 1 ? 100 : cursor;
        return `${STATUS[key].color} ${start.toFixed(2)}% ${end.toFixed(2)}%`;
      });
      els.statusDonut.style.background = `conic-gradient(${segments.join(', ')})`;
    } else {
      els.statusDonut.style.background = '';
    }

    els.statusLegend.innerHTML = STATUS_STATS_ORDER.map((key) => `
      <li style="--dot-color:${STATUS[key].color}">
        <i></i>
        <span>${escapeHTML(STATUS[key].label)}</span>
        <b>${String(counts[key]).padStart(2, '0')}</b>
      </li>
    `).join('');
  }

  function renderRecentList() {
    if (!state.kits.length) {
      els.recentList.innerHTML = '<li class="panel-empty">还没有归档记录</li>';
      return;
    }

    const recent = state.kits
      .slice()
      .sort((a, b) => parseTime(b.createdAt) - parseTime(a.createdAt))
      .slice(0, 3);

    els.recentList.innerHTML = recent.map((kit) => {
      const meta = GRADES[kit.grade];
      return `
        <li>
          <button class="recent-item" type="button" data-id="${escapeHTML(kit.id)}" aria-label="查看 ${escapeHTML(kit.name)} 的档案">
            <span class="recent-thumb" style="--grade-color:${meta.color}">${coverMarkup(kit)}</span>
            <span class="recent-main">
              <strong>${escapeHTML(kit.name)}</strong>
              <span>${escapeHTML(meta.label)} / ${escapeHTML(kit.scale)} · ${formatDate(kit.createdAt)}</span>
            </span>
            <span class="recent-arrow">${arrowUpRightIcon()}</span>
          </button>
        </li>
      `;
    }).join('');
  }

  /* -------------------------------------------------------
     Detail dialog
     ------------------------------------------------------- */
  function saveCollectionViewState() {
    try {
      sessionStorage.setItem(COLLECTION_VIEW_KEY, JSON.stringify({
        search: state.search,
        grade: state.grade,
        status: state.status,
        sort: state.sort,
        scrollY: window.scrollY || 0,
        savedAt: Date.now(),
      }));
    } catch (error) {
      // Ignore storage restrictions; returning to home still works.
    }
  }

  function restoreCollectionViewState() {
    let view = null;
    try {
      const raw = sessionStorage.getItem(COLLECTION_VIEW_KEY);
      sessionStorage.removeItem(COLLECTION_VIEW_KEY);
      if (raw) view = JSON.parse(raw);
    } catch (error) {
      view = null;
    }
    if (!view || typeof view !== 'object') return;
    if (Number(view.savedAt) && Date.now() - Number(view.savedAt) > 30 * 60 * 1000) return;
    const grades = ['all', ...Object.keys(GRADES)];
    const statuses = ['all', ...Object.keys(STATUS)];
    const sorts = ['newest', 'oldest', 'rating', 'price', 'name'];
    state.search = typeof view.search === 'string' ? view.search : '';
    state.grade = grades.includes(view.grade) ? view.grade : 'all';
    state.status = statuses.includes(view.status) ? view.status : 'all';
    state.sort = sorts.includes(view.sort) ? view.sort : 'newest';
    els.searchInput.value = state.search;
    els.gradeFilter.value = state.grade;
    els.statusFilter.value = state.status;
    els.sortFilter.value = state.sort;
    renderCollection();
    const scrollY = Math.max(0, Number(view.scrollY) || 0);
    window.requestAnimationFrame(() => window.scrollTo({ top: scrollY, behavior: 'auto' }));
  }

  function openDetail(kitId) {
    const kit = state.kits.find((entry) => entry.id === kitId);
    if (!kit) return;
    saveCollectionViewState();
    window.location.href = `/model/${encodeURIComponent(kit.id)}`;
  }

  function handleModelPageQuery() {
    const params = new URLSearchParams(window.location.search);
    const returnTo = params.get('returnTo');
    if (returnTo && /^\/model\/[A-Za-z0-9_-]{1,80}$/.test(returnTo)) {
      window.location.replace(returnTo);
      return true;
    }
    const editId = params.get('edit');
    if (editId) {
      const kit = state.kits.find((entry) => entry.id === editId);
      window.history.replaceState({}, '', '/');
      if (kit) openEditor(kit.id);
      return false;
    }
    return false;
  }

  /* -------------------------------------------------------
     Editor
     ------------------------------------------------------- */
  function getSelectedProgressStages() {
    if (!els.progressOptions) return [];
    return Array.from(els.progressOptions.querySelectorAll('input[data-progress-stage]:checked'))
      .map((input) => input.dataset.progressStage)
      .filter((stage) => PROGRESS_STAGES.includes(stage));
  }

  function syncProgressOptions(stages = []) {
    if (!els.progressOptions) return;
    const selected = new Set(Array.isArray(stages) ? stages : []);
    els.progressOptions.querySelectorAll('input[data-progress-stage]').forEach((input) => {
      input.checked = selected.has(input.dataset.progressStage);
    });
  }

  function updateDuplicateWarning() {
    if (!els.duplicateWarning) return;
    const name = els.nameInput.value.trim();
    if (!name) {
      els.duplicateWarning.hidden = true;
      return;
    }
    const key = duplicateModelKey({
      name,
      grade: els.gradeInput.value,
      scale: els.scaleInput.value,
    });
    const duplicate = state.kits.find((kit) => kit.id !== state.editingId && duplicateModelKey(kit) === key);
    if (!duplicate) {
      els.duplicateWarning.hidden = true;
      return;
    }
    const grade = GRADES[duplicate.grade] || GRADES.OTHER;
    els.duplicateWarning.textContent = `已拥有相似模型：${duplicate.name}（${grade.label} · ${duplicate.scale || '无比例'}）。如为重复购买请确认。`;
    els.duplicateWarning.hidden = false;
  }

  function openEditor(kitId = null) {
    const kit = kitId ? state.kits.find((entry) => entry.id === kitId) : null;
    state.formMode = kit ? 'edit' : 'create';
    state.editingId = kit ? kit.id : null;
    state.editorLastStatus = kit ? kit.status : 'backlog';
    state.draftRating = kit ? kit.rating : 0;
    state.draftImage = kit ? safeImageUrl(kit.image) : '';
    const storedPhotos = kit && state.kitPhotos && state.kitPhotos[kit.id] ? state.kitPhotos[kit.id] : [];
    state.draftPhotos = storedPhotos.slice(0, MAX_KIT_PHOTOS);

    els.kitForm.reset();
    beforeBoxArt = null;
    els.matchCoverBtn.parentElement.hidden = !isSharedMode();
    clearCoverSuggestion();
    window.clearTimeout(urlPreviewTimer);
    els.editorKicker.textContent = kit ? 'EDIT RECORD / 修改档案' : 'NEW RECORD / 新建档案';
    els.editorTitle.textContent = kit ? '修改机体档案' : '录入新机体';
    els.formDelete.hidden = !kit;
    els.saveBtn.textContent = kit ? '保存修改' : '保存档案';
    els.saveBtn.disabled = false;
    els.notesCount.textContent = '0';
    els.formError.hidden = true;
    els.nameInput.classList.remove('is-invalid');
    els.coverUrl.classList.remove('is-invalid');
    setCoverFeedback('');

    els.nameInput.value = kit ? kit.name : '';
    els.gradeInput.value = kit ? kit.grade : 'HG';
    els.scaleInput.value = kit ? kit.scale : '1/144';
    els.seriesInput.value = kit ? kit.series : '';
    els.statusInput.value = kit ? kit.status : 'backlog';
    syncProgressOptions(kit && Array.isArray(kit.progress) ? kit.progress : []);
    updateDuplicateWarning();
    els.priceInput.value = kit && kit.price !== null ? String(kit.price) : '';
    els.purchaseDateInput.value = kit ? kit.purchaseDate : localISODate();
    els.buildDateInput.value = kit ? kit.buildDate : '';
    els.channelInput.value = kit ? kit.channel : '';
    els.notesInput.value = kit ? kit.notes : '';
    els.notesCount.textContent = String(els.notesInput.value.length);
    const existingImage = kit ? safeImageUrl(kit.image) : '';
    els.coverUrl.value = /^https?:\/\//i.test(existingImage) ? existingImage : '';
    els.coverFile.value = '';
    els.photoFile.value = '';
    renderPhotoEditor();
    setPhotoFeedback('');

    updateRatingUI();
    updateCoverPreview();
    clearFormError();
    openDialog(els.editorDialog);
    if (els.editorBody) els.editorBody.scrollTop = 0;

    window.setTimeout(() => {
      els.nameInput.focus({ preventScroll: true });
    }, 60);
  }

  function updateRatingUI() {
    const stars = Array.from(els.ratingPicker.querySelectorAll('.rating-star'));
    stars.forEach((star) => {
      const value = Number(star.dataset.rating);
      star.classList.toggle('is-active', value <= state.draftRating);
      star.setAttribute('aria-pressed', value <= state.draftRating ? 'true' : 'false');
    });
    els.ratingReadout.textContent = state.draftRating > 0
      ? `${state.draftRating} / 5`
      : '未评分';
  }

  function coverKey(kit) {
    return JSON.stringify([kit.name.trim(), kit.grade, kit.scale]);
  }

  function editorIdentity() {
    return { name: els.nameInput.value.trim(), grade: els.gradeInput.value, scale: els.scaleInput.value };
  }

  function boxArtChoice(cover) {
    const src = safeImageUrl(cover.suggestedImage || cover.image);
    if (!src) return '';
    const title = cover.coverTitle || cover.name || '候选盒绘';
    const info = [cover.source, cover.grade, cover.scale].filter(Boolean).join(' · ');
    return '<div class="box-art-choice">' +
      '<button type="button" data-photo-view="0" aria-label="放大候选盒绘">' +
      '<img src="' + escapeHTML(src) + '" alt="候选盒绘"></button>' +
      '<div><small>' + escapeHTML(info) + '</small><strong>' + escapeHTML(title) + '</strong>' +
      '<button type="button" class="btn btn-primary btn-sm" data-use-cover>使用这张盒绘</button></div></div>';
  }

  async function findBoxArt(kit) {
    const { name, grade, scale } = kit;
    const data = await apiRequest('/api/catalog/lookup', {
      method: 'POST', body: { items: [{ name, grade, scale }] }, timeout: 60000,
    });
    const result = (data.results || [])[0];
    if (!result || !safeImageUrl(result.suggestedImage || result.image)) {
      throw new Error(result?.message || '未找到对应盒绘。请补充型号、版本或检查级别和比例。');
    }
    return result;
  }

  let coverRequest = 0;
  let editorSuggestion = null;
  let beforeBoxArt = null;

  function invalidateEditorMatch() {
    clearCoverSuggestion();
    if (!beforeBoxArt) return;
    state.draftImage = beforeBoxArt.image;
    els.coverUrl.value = beforeBoxArt.url;
    beforeBoxArt = null;
    updateCoverPreview();
    setCoverFeedback('机体信息已变更，已撤销本次盒绘选择。请重新匹配。');
  }

  function clearCoverSuggestion() {
    coverRequest += 1;
    editorSuggestion = null;
    els.coverSuggestion.hidden = true;
    els.coverSuggestion.textContent = '';
    els.matchCoverBtn.disabled = false;
  }

  async function matchEditorCover() {
    clearCoverSuggestion();
    const kit = editorIdentity();
    const request = coverRequest;
    const panel = els.coverSuggestion;
    panel.hidden = false;
    if (!kit.name) {
      panel.textContent = '请先填写机体名称。';
      els.nameInput.focus();
      return;
    }
    els.matchCoverBtn.disabled = true;
    panel.textContent = '正在匹配盒绘…';
    try {
      const result = await findBoxArt(kit);
      if (request !== coverRequest || !els.editorDialog.open || coverKey(kit) !== coverKey(editorIdentity())) return;
      editorSuggestion = { ...result, key: coverKey(kit) };
      panel.innerHTML = boxArtChoice(result);
    } catch (error) {
      if (request === coverRequest) panel.textContent = error.message || '查找失败，请重试。';
    } finally {
      if (request === coverRequest) els.matchCoverBtn.disabled = false;
    }
  }

  function useEditorCover() {
    const choice = editorSuggestion;
    if (!choice || choice.key !== coverKey(editorIdentity())) return;
    if (!beforeBoxArt) beforeBoxArt = { image: state.draftImage, url: els.coverUrl.value };
    window.clearTimeout(urlPreviewTimer);
    els.coverUrl.value = '';
    els.coverUrl.classList.remove('is-invalid');
    state.draftImage = safeImageUrl(choice.suggestedImage || choice.image);
    updateCoverPreview();
    clearCoverSuggestion();
    setCoverFeedback('已选用盒绘，保存档案后生效。');
    showToast('已选用盒绘，保存档案后生效');
  }

  function updateCoverPreview() {
    const image = safeImageUrl(state.draftImage);
    els.coverPreview.innerHTML = image
      ? `<img src="${escapeHTML(image)}" alt="封面预览">`
      : coverPlaceholderMarkup();
  }

  function setCoverFeedback(message, type = 'success') {
    if (!els.coverFeedback) return;
    els.coverFeedback.hidden = !message;
    els.coverFeedback.textContent = message || '';
    els.coverFeedback.classList.toggle('is-error', type === 'error');
  }

  function bindPhotoEvents() {
    els.photoFile.addEventListener('change', handlePhotoFiles);
    els.photoGrid.addEventListener('click', (event) => {
      const button = event.target.closest('[data-photo-remove]');
      if (!button) return;
      const index = Number(button.dataset.photoRemove);
      if (!Number.isInteger(index)) return;
      state.draftPhotos.splice(index, 1);
      renderPhotoEditor();
      setPhotoFeedback('已移除照片，保存档案后生效。');
    });
  }

  function bindPhotoLightboxEvents() {
    document.addEventListener('click', (event) => {
      if (event.target.closest('[data-photo-remove]')) return;
      const trigger = event.target.closest('[data-photo-view]');
      if (!trigger) return;
      event.preventDefault();
      const group = trigger.closest('[data-photo-group]');
      const sources = (group ? Array.from(group.querySelectorAll('img')) : [trigger.querySelector('img')])
        .map((image) => (image && (image.currentSrc || image.src)) || '')
        .filter(Boolean);
      if (!sources.length) return;
      openPhotoLightbox(sources, Number(trigger.dataset.photoView) || 0);
    });
    els.photoLightboxPrev.addEventListener('click', () => stepPhotoLightbox(-1));
    els.photoLightboxNext.addEventListener('click', () => stepPhotoLightbox(1));
    els.photoLightbox.addEventListener('click', (event) => {
      if (event.target === els.photoLightbox) closeDialog(els.photoLightbox);
    });
    document.addEventListener('keydown', (event) => {
      if (!els.photoLightbox.open) return;
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        stepPhotoLightbox(-1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        stepPhotoLightbox(1);
      }
    });
  }

  function openPhotoLightbox(sources, index) {
    state.photoLightboxImages = Array.isArray(sources) ? sources.filter(Boolean) : [];
    if (!state.photoLightboxImages.length) return;
    state.photoLightboxIndex = Math.max(0, Math.min(state.photoLightboxImages.length - 1, Number(index) || 0));
    renderPhotoLightbox();
    openDialog(els.photoLightbox);
  }

  function renderPhotoLightbox() {
    const images = state.photoLightboxImages;
    if (!images.length) return;
    const index = state.photoLightboxIndex;
    els.photoLightboxImage.src = images[index];
    els.photoLightboxImage.alt = `模型照片 ${index + 1}`;
    els.photoLightboxCaption.textContent = `${index + 1} / ${images.length}`;
    els.photoLightboxPrev.disabled = images.length <= 1;
    els.photoLightboxNext.disabled = images.length <= 1;
  }

  function stepPhotoLightbox(direction) {
    const images = state.photoLightboxImages;
    if (images.length <= 1) return;
    state.photoLightboxIndex = (state.photoLightboxIndex + direction + images.length) % images.length;
    renderPhotoLightbox();
  }

  /* -------------------------------------------------------
     Series picker
     ------------------------------------------------------- */
  function bindSeriesPickerEvents() {
    els.seriesPickerBtn.addEventListener('click', () => openSeriesPicker(els.seriesInput));
    els.seriesPickerSearch.addEventListener('input', () => {
      state.seriesPickerQuery = els.seriesPickerSearch.value.trim();
      renderSeriesPicker();
    });
    els.seriesPickerQuick.addEventListener('click', (event) => {
      const button = event.target.closest('[data-series-filter]');
      if (!button) return;
      state.seriesPickerFilter = button.dataset.seriesFilter || '';
      els.seriesPickerQuick.querySelectorAll('[data-series-filter]').forEach((chip) => {
        chip.classList.toggle('is-active', chip === button);
      });
      renderSeriesPicker();
    });
    els.seriesPickerList.addEventListener('click', (event) => {
      const button = event.target.closest('[data-series-value]');
      if (!button) return;
      const target = state.seriesPickerTarget || els.seriesInput;
      target.value = button.dataset.seriesValue;
      target.dispatchEvent(new Event('input', { bubbles: true }));
      closeDialog(els.seriesPickerDialog);
      target.focus({ preventScroll: true });
    });
    els.seriesPickerDialog.addEventListener('close', () => {
      state.seriesPickerFilter = '';
      state.seriesPickerQuery = '';
      els.seriesPickerSearch.value = '';
      els.seriesPickerQuick.querySelectorAll('[data-series-filter]').forEach((chip) => {
        chip.classList.toggle('is-active', (chip.dataset.seriesFilter || '') === '');
      });
    });
    document.addEventListener('click', (event) => {
      const quickButton = event.target.closest('[data-series-pick-row]');
      if (!quickButton) return;
      const row = quickButton.closest('tr');
      const input = row && row.querySelector('[data-field="series"]');
      if (input) openSeriesPicker(input);
    });
  }

  function openSeriesPicker(target) {
    state.seriesPickerTarget = target || els.seriesInput;
    state.seriesPickerFilter = '';
    state.seriesPickerQuery = '';
    els.seriesPickerSearch.value = '';
    els.seriesPickerQuick.querySelectorAll('[data-series-filter]').forEach((chip) => {
      chip.classList.toggle('is-active', (chip.dataset.seriesFilter || '') === '');
    });
    renderSeriesPicker();
    openDialog(els.seriesPickerDialog);
    window.setTimeout(() => els.seriesPickerSearch.focus({ preventScroll: true }), 80);
  }

  function renderSeriesPicker() {
    const query = state.seriesPickerQuery.toLowerCase();
    const filter = state.seriesPickerFilter;
    const filterPattern = filter ? SERIES_QUICK_FILTERS[filter] : null;
    const selected = String((state.seriesPickerTarget || els.seriesInput).value || '').trim();
    let options = OFFICIAL_SERIES.filter((series) => {
      if (filterPattern && !filterPattern.test(series)) return false;
      return !query || series.toLowerCase().includes(query);
    });
    const exact = options.includes(state.seriesPickerQuery);
    if (state.seriesPickerQuery && !exact) {
      options = [...options, state.seriesPickerQuery];
    }
    els.seriesPickerMeta.textContent = query
      ? `找到 ${options.length} 个匹配作品`
      : `共 ${options.length} 个官方作品建议`;
    if (!options.length) {
      els.seriesPickerList.innerHTML = '<p class="series-picker-empty">没有匹配项，可以直接使用自定义名称。</p>';
      return;
    }
    els.seriesPickerList.innerHTML = options.map((series) => {
      const custom = series === state.seriesPickerQuery && !OFFICIAL_SERIES.includes(series);
      return `<button class="series-option${series === selected ? ' is-selected' : ''}${custom ? ' is-custom' : ''}" type="button" data-series-value="${escapeHTML(series)}">
        <span>${escapeHTML(series)}</span>
        ${custom ? '<small>自定义</small>' : (series === selected ? '<small>已选择</small>' : '')}
      </button>`;
    }).join('');
  }

  function renderPhotoEditor() {
    if (!els.photoGrid) return;
    const photos = state.draftPhotos || [];
    els.photoCount.textContent = String(photos.length);
    if (!photos.length) {
      els.photoGrid.innerHTML = '<p class="record-photo-empty">还没有模型照片，添加后会在档案详情中展示。</p>';
      return;
    }
    els.photoGrid.innerHTML = photos.map((photo, index) => `
      <figure class="record-photo-item">
        <button class="record-photo-view" type="button" data-photo-view="${index}" aria-label="查看第 ${index + 1} 张照片">
          <img src="${escapeHTML(photo)}" alt="模型照片 ${index + 1}">
        </button>
        <button type="button" data-photo-remove="${index}" aria-label="移除第 ${index + 1} 张照片">×</button>
      </figure>
    `).join('');
  }

  function setPhotoFeedback(message, type = 'success') {
    if (!els.photoFeedback) return;
    els.photoFeedback.hidden = !message;
    els.photoFeedback.textContent = message || '';
    els.photoFeedback.classList.toggle('is-error', type === 'error');
  }

  async function handlePhotoFiles(event) {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (!files.length) return;
    const remaining = MAX_KIT_PHOTOS - state.draftPhotos.length;
    if (remaining <= 0) {
      setPhotoFeedback(`最多只能添加 ${MAX_KIT_PHOTOS} 张模型照片。`, 'error');
      return;
    }
    setPhotoFeedback('正在压缩照片…');
    for (const file of files.slice(0, remaining)) {
      try {
        const data = await compressImage(file);
        state.draftPhotos.push(data);
      } catch (error) {
        setPhotoFeedback(error.message || '照片处理失败。', 'error');
      }
    }
    renderPhotoEditor();
    setPhotoFeedback(`已添加 ${state.draftPhotos.length} / ${MAX_KIT_PHOTOS} 张照片。`);
  }

  function setDraftRating(value) {
    state.draftRating = clamp(value, 0, 5);
    updateRatingUI();
  }

  function clearFormError() {
    els.formError.hidden = true;
    els.formError.textContent = '';
  }

  function showFormError(message, field = null) {
    els.formError.textContent = message;
    els.formError.hidden = false;
    if (field) {
      field.classList.add('is-invalid');
      field.focus({ preventScroll: false });
    }
  }

  async function handleFormSubmit(event) {
    event.preventDefault();
    if (els.saveBtn.disabled) return;
    clearFormError();
    els.nameInput.classList.remove('is-invalid');
    els.coverUrl.classList.remove('is-invalid');
    const previousRankIndex = getPilotRank(getHeldKitCount()).index;

    const name = els.nameInput.value.trim();
    if (!name) {
      showFormError('请填写机体名称，例如「RX-78-2 高达」。', els.nameInput);
      return;
    }

    const typedImageUrl = els.coverUrl.value.trim();
    let image = state.draftImage || '';
    if (typedImageUrl) {
      const safe = safeImageUrl(typedImageUrl);
      if (!safe) {
        showFormError('封面链接需要以 http:// 或 https:// 开头，或直接上传图片。', els.coverUrl);
        return;
      }
      image = safe;
    } else {
      image = safeImageUrl(image);
    }

    const purchaseDate = sanitizeDate(els.purchaseDateInput.value);
    const buildDate = sanitizeDate(els.buildDateInput.value);
    if (purchaseDate && buildDate && buildDate < purchaseDate) {
      showFormError('完成日期不能早于购入日期。', els.buildDateInput);
      return;
    }

    const priceRaw = els.priceInput.value.trim();
    let price = null;
    if (priceRaw !== '') {
      const priceNumber = Number(priceRaw);
      if (!Number.isFinite(priceNumber) || priceNumber < 0) {
        showFormError('请输入有效的入手价格。', els.priceInput);
        return;
      }
      price = Math.round(priceNumber * 100) / 100;
    }

    const now = new Date().toISOString();
    const payload = {
      name: name.slice(0, 60),
      grade: els.gradeInput.value,
      scale: els.scaleInput.value,
      series: els.seriesInput.value.trim().slice(0, 40),
      status: els.statusInput.value,
      rating: state.draftRating,
      progress: getSelectedProgressStages(),
      price,
      purchaseDate,
      buildDate,
      channel: els.channelInput.value.trim().slice(0, 30),
      notes: els.notesInput.value.trim().slice(0, MAX_NOTES),
      image,
      photos: state.draftPhotos.slice(0, MAX_KIT_PHOTOS),
      updatedAt: now,
    };

    const isEdit = state.formMode === 'edit';
    const savedKitId = isEdit ? state.editingId : makeId();

    if (isSharedMode()) {
      if (isEdit && !state.editingId) {
        showFormError('这条档案已经不存在，请关闭窗口后刷新。');
        return;
      }

      setSaveBusy(true);
      try {
        const result = isEdit
          ? await apiRequest(`${API_KITS}/${encodeURIComponent(state.editingId)}`, {
            method: 'PUT',
            body: payload,
            expectedRevision: state.revision,
          })
          : await apiRequest(API_KITS, {
            method: 'POST',
            body: {
              ...payload,
              id: savedKitId,
              createdAt: now,
            },
            expectedRevision: state.revision,
          });

        closeDialog(els.editorDialog);
        if (!isEdit) resetFilters();
        applySharedArchive(result);
        const savedKit = (result.kits || []).find((kit) => kit.id === savedKitId);
        if (savedKit && savedKit.reviewStatus === 'rejected') {
          showToast(`未通过自动审核：${savedKit.reviewReason || '包含敏感内容'}`, { type: 'error', duration: 9000 });
        } else if (savedKit && savedKit.reviewStatus === 'pending') {
          showToast('已保存，等待管理员人工复核');
        } else {
          showToast(isEdit
            ? `「${truncate(payload.name, 24)}」已更新并公开展示`
            : `已录入「${truncate(payload.name, 24)}」并公开展示`);
        }
        if (!isEdit) maybeCelebrateRank(previousRankIndex);
      } catch (error) {
        console.warn('Account save failed.', error);
        if (error.status === 401) {
          window.location.reload();
          return;
        }
        if (isArchiveConflict(error)) {
          showFormError('数据已在其他设备更新。你的修改尚未保存，已加载最新版本，请确认后重试。', null);
          await recoverArchiveConflict(error);
          els.formError.scrollIntoView({ block: 'nearest' });
          return;
        }
        showFormError(`保存失败：${error.message}`, null);
        els.formError.scrollIntoView({ block: 'nearest' });
      } finally {
        setSaveBusy(false);
      }
      return;
    }

    if (isEdit) {
      const index = state.kits.findIndex((kit) => kit.id === state.editingId);
      if (index === -1) {
        showFormError('这条档案已经不存在，请重新打开。');
        return;
      }
      const savedPhotos = payload.photos || [];
      state.kits[index] = {
        ...state.kits[index],
        ...payload,
        photos: [],
      };
      state.kitPhotos[state.editingId] = savedPhotos;
    } else {
      const id = makeId();
      const savedPhotos = payload.photos || [];
      state.kits.unshift({
        ...payload,
        photos: [],
        id,
        createdAt: now,
      });
      state.kitPhotos[id] = savedPhotos;
    }

    const ok = persistKits();
    closeDialog(els.editorDialog);
    if (!isEdit) resetFilters();
    renderAll();

    if (ok) {
      showToast(isEdit ? `「${truncate(payload.name, 24)}」档案已更新` : `已录入「${truncate(payload.name, 24)}」`);
    } else {
      showToast('档案已更新，但浏览器本地保存失败。请尽快导出备份。', { type: 'error', duration: 7000 });
    }
    if (!isEdit) maybeCelebrateRank(previousRankIndex);
  }

  /* -------------------------------------------------------
     Delete / confirm
     ------------------------------------------------------- */
  function requestDelete(kitId) {
    const kit = state.kits.find((entry) => entry.id === kitId);
    if (!kit) return;

    askConfirm({
      title: '删除这条档案？',
      message: `即将从机库中移除「${kit.name}」。删除后可以在提示条中撤销。`,
      confirmText: '删除档案',
      danger: true,
      onConfirm: () => performDelete(kit.id),
    });
  }

  async function performDelete(kitId) {
    const index = state.kits.findIndex((kit) => kit.id === kitId);
    if (index === -1) return;
    const removed = state.kits[index];

    if (isSharedMode()) {
      try {
        const result = await apiRequest(`${API_KITS}/${encodeURIComponent(kitId)}`, {
          method: 'DELETE',
          expectedRevision: state.revision,
        });
        state.lastDeleted = {
          kit: { ...removed, photos: state.kitPhotos[kitId] || [] },
          index,
          trashId: result && result.trashId ? result.trashId : '',
        };
        closeDialog(els.detailDialog);
        closeDialog(els.editorDialog);
        applySharedArchive(result);
        showToast(`已删除「${truncate(removed.name, 22)}」`, {
          duration: 8000,
          actionLabel: '撤销',
          onAction: undoDelete,
        });
      } catch (error) {
        console.warn('Shared delete failed.', error);
        if (!(await recoverArchiveConflict(error))) {
          showToast(`删除失败：${error.message}`, { type: 'error', duration: 6000 });
        }
      }
      return;
    }

    state.kits.splice(index, 1);
    state.lastDeleted = { kit: { ...removed, photos: state.kitPhotos[kitId] || [] }, index };
    delete state.kitPhotos[kitId];
    closeDialog(els.detailDialog);
    closeDialog(els.editorDialog);
    const ok = persistKits();
    renderAll();

    showToast(`已删除「${truncate(removed.name, 22)}」`, {
      type: ok ? 'success' : 'error',
      duration: 8000,
      actionLabel: '撤销',
      onAction: undoDelete,
    });
  }

  async function undoDelete() {
    if (!state.lastDeleted) return;
    const { kit, index, trashId } = state.lastDeleted;

    if (isSharedMode()) {
      try {
        const result = trashId
          ? await apiRequest(`/api/trash/${encodeURIComponent(trashId)}/restore`, {
            method: 'POST',
            body: {},
            expectedRevision: state.revision,
          })
          : await apiRequest(API_KITS, {
            method: 'POST',
            body: { ...kit, photos: state.kitPhotos[kit.id] || kit.photos || [] },
            expectedRevision: state.revision,
          });
        state.lastDeleted = null;
        applySharedArchive(result);
        showToast(`已恢复「${truncate(kit.name, 22)}」`);
      } catch (error) {
        console.warn('Shared undo failed.', error);
        if (!(await recoverArchiveConflict(error))) {
          showToast(`撤销失败：${error.message}`, { type: 'error', duration: 6000 });
        }
      }
      return;
    }

    state.lastDeleted = null;
    if (!state.kits.some((entry) => entry.id === kit.id)) {
      state.kits.splice(Math.min(index, state.kits.length), 0, kit);
      const photos = Array.isArray(kit.photos) ? kit.photos : [];
      if (photos.length) state.kitPhotos[kit.id] = photos;
    }
    const ok = persistKits();
    renderAll();
    if (ok) {
      showToast(`已恢复「${truncate(kit.name, 22)}」`);
    } else {
      showToast('已恢复到当前页面，但浏览器本地保存失败。', { type: 'error' });
    }
  }

  function askConfirm({ title, message, confirmText = '确认', danger = true, onConfirm }) {
    els.confirmTitle.textContent = title;
    els.confirmMessage.textContent = message;
    els.confirmOk.textContent = confirmText;
    els.confirmOk.className = `btn ${danger ? 'btn-danger' : 'btn-primary'}`;
    els.confirmOk.disabled = false;
    state.confirmAction = onConfirm;
    openDialog(els.confirmDialog);
    window.setTimeout(() => els.confirmCancel.focus({ preventScroll: true }), 40);
  }

  /* -------------------------------------------------------
     Import / export / reset
     ------------------------------------------------------- */
  function exportArchive() {
    const payload = {
      app: 'MODEL ARCHIVE',
      version: DATA_VERSION,
      exportedAt: new Date().toISOString(),
      kits: kitsWithPhotos(),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `gunpla-archive-${localISODate()}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    showToast(`已导出 ${state.kits.length} 条档案备份`);
  }

  function splitImportKits(kits, maxBytes = MAX_IMPORT_CHUNK_BYTES) {
    const chunks = [];
    let current = [];
    let currentBytes = 2;
    for (const kit of kits) {
      const kitBytes = new Blob([JSON.stringify(kit)]).size + 2;
      if (current.length && currentBytes + kitBytes > maxBytes) {
        chunks.push(current);
        current = [];
        currentBytes = 2;
      }
      current.push(kit);
      currentBytes += kitBytes;
    }
    if (current.length) chunks.push(current);
    return chunks;
  }

  async function importArchiveInBatches(kits) {
    const expectedRevision = state.revision;
    const started = await apiRequest(`${API_ARCHIVE}/import/start`, {
      method: 'POST',
      body: {},
      timeout: 15000,
    });
    const uploadId = started && started.uploadId;
    if (!uploadId) throw new Error('服务器未返回恢复会话。');
    const chunks = splitImportKits(kits);
    const base = `${API_ARCHIVE}/import/${encodeURIComponent(uploadId)}`;
    try {
      for (const chunk of chunks) {
        await apiRequest(`${base}/chunk`, {
          method: 'POST',
          body: { kits: chunk },
          timeout: 60000,
        });
      }
      return await apiRequest(`${base}/commit`, {
        method: 'POST',
        body: {},
        timeout: 180000,
        expectedRevision,
      });
    } catch (error) {
      apiRequest(base, { method: 'DELETE', timeout: 10000 }).catch(() => {});
      throw error;
    }
  }

  async function handleImportFile(file) {
    if (!file) return;
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      showToast(`备份文件过大，请选择小于 ${Math.floor(MAX_IMPORT_FILE_BYTES / (1024 * 1024))}MB 的 JSON 文件。`, { type: 'error' });
      return;
    }

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const list = Array.isArray(parsed) ? parsed : parsed && parsed.kits;
      if (!Array.isArray(list)) throw new Error('Invalid JSON structure');

      const imported = [];
      const seenIds = new Set();
      for (const item of list) {
        const kit = normalizeKit(item);
        if (!kit) continue;
        if (seenIds.has(kit.id)) kit.id = makeId();
        seenIds.add(kit.id);
        imported.push(kit);
      }

      if (!imported.length) {
        showToast('没有找到可导入的档案，请检查备份文件。', { type: 'error' });
        return;
      }

      askConfirm({
        title: '导入这份备份？',
        message: `将从备份中恢复 ${imported.length} 条档案，并替换当前账户的 ${state.kits.length} 条记录。`,
        confirmText: '确认导入',
        danger: false,
        onConfirm: async () => {
          if (isSharedMode()) {
            try {
              const result = await importArchiveInBatches(imported);
              state.lastDeleted = null;
              resetFilters();
              applySharedArchive(result);
              showToast(`已导入 ${imported.length} 条档案`);
            } catch (error) {
              console.warn('Shared import failed.', error);
              if (isArchiveConflict(error)) {
                await recoverArchiveConflict(error);
              } else {
                showToast(error.message || '导入失败，请稍后重试。', { type: 'error', duration: 7000 });
              }
            }
            return;
          }

          state.kits = imported;
          cacheKitPhotos(state.kits);
          state.lastDeleted = null;
          const ok = persistKits();
          resetFilters();
          renderAll();
          if (ok) {
            showToast(`已导入 ${imported.length} 条档案`);
          } else {
            showToast('导入成功，但浏览器本地保存失败。请导出备份后重试。', { type: 'error' });
          }
        },
      });
    } catch (error) {
      console.warn('Import failed.', error);
      showToast('导入失败，请确认选择的是本网站导出的 JSON 备份。', { type: 'error' });
    }
  }

  /* -------------------------------------------------------
     Order screenshot import (Windows OCR via /api/ocr/scan)
     ------------------------------------------------------- */
  const OCR_MAX_FILES = 10;
  const OCR_MAX_BYTES = 10 * 1024 * 1024;
  const OCR_SCAN_TIMEOUT = 180000;
  const OCR_FILE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/bmp', 'image/tiff'];

  function isOcrImage(file) {
    const type = String((file && file.type) || '').toLowerCase();
    if (OCR_FILE_TYPES.includes(type)) return true;
    return /\.(png|jpe?g|webp|bmp|tiff?)$/i.test((file && file.name) || '');
  }

  function openOcrDialog() {
    if (!isSharedMode()) {
      showToast('截图录入需要先在本机启动网站（serve.py）并登录。', { type: 'error', duration: 6500 });
      return;
    }
    resetOcrDialog();
    openDialog(els.ocrDialog);
  }

  function resetOcrDialog() {
    state.ocrItems = [];
    state.ocrBusy = false;
    els.ocrQueue.innerHTML = '';
    els.ocrQueue.hidden = true;
    els.ocrResults.innerHTML = '';
    els.ocrResults.hidden = true;
    els.ocrStatus.textContent = '';
    if (els.ocrRescanBtn) {
      els.ocrRescanBtn.disabled = true;
      els.ocrRescanBtn.textContent = '重新识别选中';
    }
    els.ocrImportBtn.disabled = true;
    els.ocrImportBtn.textContent = '导入选中';
    els.ocrFiles.value = '';
  }

  async function handleOcrFiles(fileList) {
    const files = Array.from(fileList || []).filter(isOcrImage);
    if (!files.length) {
      showToast('请选择 PNG / JPG / WebP 格式的订单截图。', { type: 'error' });
      return;
    }
    if (state.ocrBusy) {
      showToast('正在识别上一批截图，请稍候。');
      return;
    }
    if (els.ocrResults.querySelector('.is-editing')) {
      showToast('请先保存或取消当前修改。');
      return;
    }
    const picked = [];
    for (const file of files) {
      if (picked.length >= OCR_MAX_FILES) {
        showToast(`一次最多识别 ${OCR_MAX_FILES} 张截图，多余的已跳过。`);
        break;
      }
      if (file.size > OCR_MAX_BYTES) {
        showToast(`「${truncate(file.name, 18)}」超过 10MB，已跳过。`, { type: 'error', duration: 6000 });
        continue;
      }
      picked.push(file);
    }
    if (picked.length) await scanOcrFiles(picked);
  }

  async function scanOcrFiles(files) {
    state.ocrBusy = true;
    for (let index = 0; index < files.length; index += 1) {
      const file = files[index];
      const chip = addOcrChip(file);
      setOcrChipState(chip, 'working', '识别中');
      els.ocrStatus.textContent = `正在识别 ${index + 1}/${files.length}：${truncate(file.name, 26)}`;
      try {
        const payload = await scanOcrFile(file);
        const items = payload.items || [];
        setOcrChipState(chip, 'done', items.length ? `已识别 ${items.length} 台` : '无结果');
        if (items.length) {
          appendOcrItems(items, file);
        } else {
          showToast(`「${truncate(file.name, 18)}」没有识别到商品标题。`, { type: 'error', duration: 6000 });
        }
      } catch (error) {
        setOcrChipState(chip, 'error', '失败');
        console.warn('OCR scan failed.', error);
        showToast(error.message || '截图识别失败。', { type: 'error', duration: 7000 });
      }
    }
    state.ocrBusy = false;
    els.ocrStatus.textContent = '';
    updateOcrImportState();
  }

  function addOcrChip(file) {
    els.ocrQueue.hidden = false;
    const chip = document.createElement('span');
    chip.className = 'ocr-file';
    chip.dataset.state = 'waiting';
    chip.innerHTML = `<span class="ocr-file-name">${escapeHTML(truncate(file.name, 24))}</span><span class="ocr-file-state">等待</span>`;
    els.ocrQueue.appendChild(chip);
    return chip;
  }

  function setOcrChipState(chip, stateName, label) {
    chip.dataset.state = stateName;
    const node = chip.querySelector('.ocr-file-state');
    if (node) node.textContent = label;
  }

  async function scanOcrFile(file, { refresh = false } = {}) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), OCR_SCAN_TIMEOUT);
    try {
      const scanUrl = refresh
        ? `/api/ocr/scan?refresh=1&t=${Date.now()}`
        : '/api/ocr/scan';
      const response = await fetch(scanUrl, {
        method: 'POST',
        cache: 'no-store',
        signal: controller.signal,
        headers: { 'Content-Type': file.type || 'image/png' },
        body: file,
      });
      const text = await response.text();
      let payload = null;
      if (text) {
        try {
          payload = JSON.parse(text);
        } catch (error) {
          throw new Error('服务器返回了无法解析的数据。');
        }
      }
      if (!response.ok) {
        throw new Error((payload && payload.error) || `识别失败（${response.status}）`);
      }
      return payload || {};
    } catch (error) {
      if (error.name === 'AbortError') throw new Error('识别超时，请重试。');
      throw error;
    } finally {
      window.clearTimeout(timer);
    }
  }

  function ocrGradeOptions(selected) {
    return Object.entries(GRADES).map(([key, grade]) => (
      `<option value="${escapeHTML(key)}"${key === selected ? ' selected' : ''}>${escapeHTML(grade.label)} · ${escapeHTML(grade.name)}</option>`
    )).join('');
  }

  function ocrStatusOptions(selected) {
    return Object.entries(STATUS).map(([key, status]) => (
      `<option value="${escapeHTML(key)}"${key === selected ? ' selected' : ''}>${escapeHTML(status.label)}</option>`
    )).join('');
  }

  function ocrItemMarkup(item, index) {
    const kit = item.kit;
    const grade = GRADES[kit.grade] || GRADES.OTHER;
    const image = safeImageUrl(kit.image);
    const price = item.price === null || item.price === undefined ? '' : String(Math.round(Number(item.price) * 100) / 100);
    const needsReview = !item.imported && (item.needsReview ?? /差异较大|疑似包含多台|未匹配/.test(item.notes || ''));
    const candidate = item.suggestedImage && !item.imported ? boxArtChoice({ ...kit, ...item }) : '';
    const coverValue = /^data:/i.test(String(kit.image || '')) ? '' : String(kit.image || '');
    return `
      <article class="ocr-item${item.imported ? ' is-imported' : ''}${item.duplicate ? ' is-duplicate' : ''}${item.manual ? ' is-manual' : ''}" data-ocr-index="${index}">
        <input class="ocr-pick" type="checkbox" data-ocr-pick="${index}" ${item.imported ? 'disabled' : ''} ${item.selected ? 'checked' : ''} aria-label="导入 ${escapeHTML(kit.name || '机体')}">
        ${image ? '<button type="button" class="ocr-thumb" data-photo-view="0" aria-label="放大当前盒绘"><img src="' + escapeHTML(image) + '" alt="机体盒绘"></button>'
          : '<div class="ocr-thumb"><span>' + escapeHTML(grade.label || 'OTHER') + '</span></div>'}
        <div class="ocr-info">
          <div class="ocr-title-row">
            <h4>${escapeHTML(kit.name || '未命名机体')}</h4>
            <button class="text-btn ocr-edit-toggle" type="button" data-ocr-edit title="修改这条识别结果">修改信息</button>
          </div>
          <p class="ocr-meta">
            <span>${escapeHTML(grade.label || 'OTHER')} · ${escapeHTML(kit.scale || '无比例')}</span>
            <span>${escapeHTML((STATUS[kit.status] || STATUS.backlog).label)}</span>
            ${kit.series ? `<span>${escapeHTML(kit.series)}</span>` : '<span>出处未识别</span>'}
            ${price ? `<span>¥${escapeHTML(price)}</span>` : ''}
            ${item.imported ? '<span class="ocr-tag">已导入</span>' : ''}
            ${needsReview ? '<span class="ocr-tag is-warn">请核对</span>' : ''}
            ${item.manual ? '<span class="ocr-tag is-manual">已修改</span>' : ''}
            ${item.duplicate ? '<span class="ocr-tag">档案里已有</span>' : ''}
          </p>
          <p class="ocr-official">${escapeHTML(item.official || '资料库未匹配')}${item.source ? ` · ${escapeHTML(item.source)}` : ''}${item.notes ? ` · ${escapeHTML(item.notes)}` : ''}</p>
          ${item.raw ? '<details class="ocr-evidence"><summary>核对识别原文</summary><p>' + escapeHTML(item.raw) + '</p></details>' : ''}
        </div>
        ${candidate}
        <div class="ocr-editor">
          <div class="ocr-editor-grid">
            <label class="ocr-edit-field is-wide"><span>机体名称</span><input type="text" maxlength="60" data-ocr-field="name" value="${escapeHTML(kit.name || '')}"></label>
            <label class="ocr-edit-field"><span>级别</span><select data-ocr-field="grade">${ocrGradeOptions(kit.grade)}</select></label>
            <label class="ocr-edit-field"><span>比例</span><input type="text" maxlength="12" data-ocr-field="scale" value="${escapeHTML(kit.scale || '')}" placeholder="1/144"></label>
            <label class="ocr-edit-field is-wide"><span>作品出处</span><input type="text" maxlength="40" data-ocr-field="series" value="${escapeHTML(kit.series || '')}" placeholder="例如：机动战士高达"></label>
            <label class="ocr-edit-field"><span>制作状态</span><select data-ocr-field="status">${ocrStatusOptions(kit.status)}</select></label>
            <label class="ocr-edit-field"><span>实付价格</span><input type="number" min="0" step="0.01" data-ocr-field="price" value="${escapeHTML(price)}" placeholder="留空不记录"></label>
            <label class="ocr-edit-field is-wide"><span>封面链接</span><input type="text" maxlength="2000" data-ocr-field="image" value="${escapeHTML(coverValue)}" placeholder="留空移除当前封面"></label>
            <label class="ocr-edit-field is-wide"><span>官方名称</span><input type="text" maxlength="120" data-ocr-field="official" value="${escapeHTML(item.official || '')}" placeholder="资料库匹配到的官方名称"></label>
            <label class="ocr-edit-field"><span>图片来源</span><input type="text" maxlength="120" data-ocr-field="source" value="${escapeHTML(item.source || '')}" placeholder="识别来源"></label>
            <label class="ocr-edit-field"><span>识别备注</span><input type="text" maxlength="240" data-ocr-field="notes" value="${escapeHTML(item.notes || '')}" placeholder="例如：请核对 / 已手动修改"></label>
          </div>
          <div class="ocr-editor-actions">
            <button class="btn btn-primary btn-sm" type="button" data-ocr-save>保存修改</button>
            <button class="btn btn-ghost btn-sm" type="button" data-ocr-search-cover>匹配盒绘</button>
            <button class="btn btn-ghost btn-sm" type="button" data-ocr-cancel>取消</button>
          </div>
        </div>
      </article>`;
  }

  function renderOcrItems() {
    els.ocrResults.innerHTML = state.ocrItems.map((item, index) => ocrItemMarkup(item, index)).join('');
    els.ocrResults.hidden = state.ocrItems.length === 0;
    updateOcrImportState();
  }

  function appendOcrItems(items, sourceFile = null) {
    for (const item of items) {
      if (!item || !item.kit) continue;
      item.selected = !item.duplicate && !item.needsReview;
      item.sourceFile = sourceFile;
      item.sourceName = sourceFile ? sourceFile.name : '';
      state.ocrItems.push(item);
    }
    renderOcrItems();
  }

  async function rescanOcrSelection() {
    if (state.ocrBusy) return;
    const inputs = Array.from(els.ocrResults.querySelectorAll('input[data-ocr-pick]:checked'));
    if (!inputs.length) {
      showToast('请先勾选需要重新识别的结果。', { type: 'error' });
      return;
    }
    const sourceFiles = [];
    const seen = new Set();
    for (const input of inputs) {
      const item = state.ocrItems[Number(input.dataset.ocrPick)];
      if (item && item.sourceFile && !seen.has(item.sourceFile)) {
        seen.add(item.sourceFile);
        sourceFiles.push(item.sourceFile);
      }
    }
    if (!sourceFiles.length) {
      showToast('当前结果没有对应的原订单截图，无法重新识别。', { type: 'error', duration: 6000 });
      return;
    }
    state.ocrBusy = true;
    els.ocrRescanBtn.textContent = '重新识别中…';
    updateOcrImportState();
    let scanned = 0;
    let total = 0;
    const failures = [];
    try {
      for (let index = 0; index < sourceFiles.length; index += 1) {
        const file = sourceFiles[index];
        els.ocrStatus.textContent = `正在重新识别 ${index + 1}/${sourceFiles.length}：${truncate(file.name, 26)}`;
        try {
          const payload = await scanOcrFile(file, { refresh: true });
          const items = payload.items || [];
          state.ocrItems = state.ocrItems.filter((entry) => entry.sourceFile !== file);
          for (const item of items) {
            item.selected = !item.duplicate && !item.needsReview;
            item.sourceFile = file;
            item.sourceName = file.name;
            state.ocrItems.push(item);
          }
          scanned += 1;
          total += items.length;
        } catch (error) {
          failures.push(error.message || '重新识别失败');
        }
      }
      renderOcrItems();
      updateOcrImportState();
      if (total) {
        showToast(`已重新识别 ${scanned} 张截图，共 ${total} 台机体`);
      } else {
        showToast(failures[0] || '没有重新识别到内容。', { type: 'error', duration: 7000 });
      }
    } finally {
      state.ocrBusy = false;
      els.ocrRescanBtn.textContent = '重新识别选中';
      els.ocrStatus.textContent = '';
      updateOcrImportState();
    }
  }

  function applyOcrEditValues(row) {
    const index = Number(row.dataset.ocrIndex);
    const item = state.ocrItems[index];
    if (!item || !item.kit) return null;
    const field = (name) => row.querySelector(`[data-ocr-field="${name}"]`);
    const nameInput = field('name');
    const name = nameInput ? nameInput.value.trim() : '';
    if (!name) {
      nameInput?.focus();
      showToast('机体名称不能为空。', { type: 'error' });
      return null;
    }
    const gradeSelect = field('grade');
    const scaleInput = field('scale');
    const seriesInput = field('series');
    const statusSelect = field('status');
    const priceInput = field('price');
    const imageInput = field('image');
    const officialInput = field('official');
    const sourceInput = field('source');
    const notesInput = field('notes');
    const rawPrice = priceInput ? priceInput.value.trim() : '';
    const priceNumber = rawPrice === '' ? null : Number(rawPrice);
    const price = priceNumber === null || !Number.isFinite(priceNumber) || priceNumber < 0
      ? null
      : Math.round(priceNumber * 100) / 100;
    const previousKey = coverKey(item.kit);
    const previousImage = item.kit.image;
    item.kit = {
      ...item.kit,
      name: name.slice(0, 60),
      grade: gradeSelect && Object.prototype.hasOwnProperty.call(GRADES, gradeSelect.value) ? gradeSelect.value : (item.kit.grade || 'OTHER'),
      scale: scaleInput ? scaleInput.value.trim().slice(0, 12) || '无比例' : item.kit.scale,
      series: seriesInput ? seriesInput.value.trim().slice(0, 40) : item.kit.series,
      status: statusSelect && Object.prototype.hasOwnProperty.call(STATUS, statusSelect.value) ? statusSelect.value : (item.kit.status || 'backlog'),
      image: imageInput ? imageInput.value.trim() : item.kit.image,
      price,
    };
    item.price = price;
    item.official = officialInput ? officialInput.value.trim().slice(0, 120) : item.official;
    item.source = sourceInput ? sourceInput.value.trim().slice(0, 120) : item.source;
    item.notes = notesInput ? notesInput.value.trim().slice(0, 240) : item.notes;
    if (previousKey !== coverKey(item.kit)) {
      if (previousImage === item.kit.image) item.kit.image = '';
      item.suggestedImage = '';
      item.official = '';
      item.coverTitle = '';
      item.source = '';
      item.notes = '';
      item.duplicate = state.kits.some((kit) => duplicateModelKey(kit) === duplicateModelKey(item.kit));
      item.selected = false;
      item.needsReview = !item.kit.image;
    } else if (previousImage !== item.kit.image) {
      item.suggestedImage = '';
      item.source = '';
      item.needsReview = !item.kit.image;
    }
    if (item.needsReview) item.selected = false;
    item.manual = true;
    return item;
  }

  function saveOcrItemEdit(row) {
    const item = applyOcrEditValues(row);
    if (item) refreshOcrRow(row, item);
  }

  function refreshOcrRow(row, item) {
    row.outerHTML = ocrItemMarkup(item, Number(row.dataset.ocrIndex));
    updateOcrImportState();
  }

  async function searchOcrCover(row) {
    if (!row || state.ocrBusy || els.ocrResults.querySelectorAll('.is-editing').length > 1) {
      showToast('请先保存其他行的修改。');
      return;
    }
    const item = applyOcrEditValues(row);
    if (!item) return;
    const button = row.querySelector('[data-ocr-search-cover]');
    button.textContent = '搜索中…';
    row.querySelector('.ocr-editor').inert = true;
    state.ocrBusy = true;
    updateOcrImportState();
    try {
      const result = await findBoxArt(item.kit);
      if (!row.isConnected) return;
      item.suggestedImage = result.suggestedImage || result.image;
      item.coverTitle = result.coverTitle || result.name;
      item.source = result.source || '';
      item.official = result.name || '';
      item.needsReview = true;
      item.selected = false;
      refreshOcrRow(row, item);
    } catch (error) {
      showToast(error.message || '查找失败，请重试。', { type: 'error', duration: 7000 });
      if (row.isConnected) refreshOcrRow(row, item);
    } finally {
      state.ocrBusy = false;
      updateOcrImportState();
    }
  }

  function handleOcrEditClick(event) {
    const row = event.target.closest('.ocr-item');
    if (!row) return false;
    const item = state.ocrItems[Number(row.dataset.ocrIndex)];
    if (!item || item.imported || state.ocrBusy || event.target.closest('details, [data-photo-view]')) return true;
    if (event.target.closest('[data-use-cover]')) {
      if (row.classList.contains('is-editing')) {
        showToast('请先保存修改，再确认盒绘。');
        return true;
      }
      item.kit.image = safeImageUrl(item.suggestedImage);
      item.suggestedImage = '';
      item.manual = true;
      item.needsReview = false;
      item.selected = !item.duplicate;
      item.notes = (item.notes || '').replace(/候选封面待确认，未自动写入|资料库未匹配/g, '').replace(/^；|；$/g, '');
      refreshOcrRow(row, item);
      return true;
    }
    if (event.target.closest('.box-art-choice')) return true;
    const editButton = event.target.closest('[data-ocr-edit]');
    if (editButton) {
      if (row.classList.contains('is-editing')) saveOcrItemEdit(row);
      else {
        row.classList.add('is-editing');
        editButton.textContent = '保存修改';
        updateOcrImportState();
      }
      return true;
    }
    if (event.target.closest('[data-ocr-search-cover]')) {
      searchOcrCover(row);
      return true;
    }
    if (event.target.closest('[data-ocr-save]')) {
      saveOcrItemEdit(row);
      return true;
    }
    if (event.target.closest('[data-ocr-cancel]')) {
      refreshOcrRow(row, item);
      return true;
    }
    return Boolean(event.target.closest('.ocr-editor'));
  }

  function updateOcrImportState() {
    const picks = els.ocrResults.querySelectorAll('input[data-ocr-pick]:checked').length;
    const disabled = picks === 0 || state.ocrBusy || Boolean(els.ocrResults.querySelector('.is-editing'));
    els.ocrImportBtn.disabled = disabled;
    els.ocrImportBtn.textContent = picks ? `导入选中（${picks}）` : '导入选中';
    if (els.ocrRescanBtn) {
      els.ocrRescanBtn.disabled = disabled;
    }
  }

  async function importOcrSelection() {
    if (state.ocrBusy || els.ocrResults.querySelector('.is-editing')) return;
    const inputs = Array.from(els.ocrResults.querySelectorAll('input[data-ocr-pick]:checked'));
    if (!inputs.length) return;
    state.ocrBusy = true;
    updateOcrImportState();
    let snapshot = null;
    let imported = 0;
    const failures = [];
    let conflictError = null;
    for (let index = 0; index < inputs.length; index += 1) {
      const pick = inputs[index];
      const item = state.ocrItems[Number(pick.dataset.ocrPick)];
      if (!item || !item.kit || item.imported) continue;
      els.ocrStatus.textContent = `正在写入档案 ${index + 1}/${inputs.length}…`;
      try {
        snapshot = await apiRequest(API_KITS, {
          method: 'POST',
          body: item.kit,
          timeout: 20000,
          expectedRevision: state.revision,
        });
        const nextRevision = Number(snapshot && snapshot.revision);
        if (Number.isFinite(nextRevision)) state.revision = Math.max(0, Math.trunc(nextRevision));
        imported += 1;
        item.selected = false;
        item.imported = true;
        pick.checked = false;
        pick.disabled = true;
        pick.closest('.ocr-item')?.classList.add('is-imported');
      } catch (error) {
        if (isArchiveConflict(error)) {
          conflictError = error;
          break;
        }
        failures.push(error.message || '写入失败');
      }
    }
    state.ocrBusy = false;
    els.ocrStatus.textContent = '';
    if (conflictError) {
      await recoverArchiveConflict(conflictError);
      snapshot = null;
      failures.push('数据已在其他设备更新，请检查后重试');
    }
    if (snapshot) applySharedArchive(snapshot);
    if (imported) {
      showToast(`已导入 ${imported} 台机体${failures.length ? `，${failures.length} 台失败` : ''}`, {
        type: failures.length ? 'error' : 'success',
      });
    } else {
      showToast(failures[0] || '没有写入任何档案。', { type: 'error', duration: 7000 });
    }
    if (!failures.length) {
      closeDialog(els.ocrDialog);
    } else {
      updateOcrImportState();
    }
  }

  function requestReset() {
    askConfirm({
      title: '恢复示例数据？',
      message: `当前账户的 ${state.kits.length} 条记录将被替换为 9 条示例数据。建议先导出备份。`,
      confirmText: '恢复示例',
      danger: true,
      onConfirm: async () => {
        if (isSharedMode()) {
          try {
            const result = await apiRequest(API_ARCHIVE, {
              method: 'PUT',
              body: { kits: seedKits() },
              expectedRevision: state.revision,
            });
            state.lastDeleted = null;
            resetFilters();
            applySharedArchive(result);
            showToast('当前账户已恢复为示例数据');
          } catch (error) {
            console.warn('Account reset failed.', error);
            if (!(await recoverArchiveConflict(error))) {
              showToast(`恢复失败：${error.message}`, { type: 'error', duration: 6000 });
            }
          }
          return;
        }

        state.kits = seedKits();
        state.kitPhotos = {};
        state.lastDeleted = null;
        const ok = persistKits();
        resetFilters();
        renderAll();
        if (ok) {
          showToast('示例数据已恢复');
        } else {
          showToast('示例数据已载入，但浏览器本地保存失败。', { type: 'error' });
        }
      },
    });
  }

  /* -------------------------------------------------------
     Toast
     ------------------------------------------------------- */
  function showToast(message, options = {}) {
    const {
      type = 'success',
      duration = options.actionLabel ? 8000 : 4200,
      actionLabel = '',
      onAction = null,
    } = options;

    const version = ++state.toastVersion;
    window.clearTimeout(state.toastTimer);
    window.clearTimeout(state.toastHideTimer);

    els.toast.hidden = false;
    els.toast.classList.toggle('is-error', type === 'error');
    els.toast.classList.remove('is-visible');
    els.toastMessage.textContent = message;

    if (actionLabel && typeof onAction === 'function') {
      els.toastAction.hidden = false;
      els.toastAction.textContent = actionLabel;
      state.toastAction = onAction;
    } else {
      els.toastAction.hidden = true;
      state.toastAction = null;
    }

    // Force the transition to replay when a toast replaces another one.
    void els.toast.offsetWidth;
    els.toast.classList.add('is-visible');

    state.toastTimer = window.setTimeout(() => {
      if (version === state.toastVersion) hideToast();
    }, duration);
  }

  function hideToast() {
    state.toastVersion += 1;
    window.clearTimeout(state.toastTimer);
    window.clearTimeout(state.toastHideTimer);
    els.toast.classList.remove('is-visible');
    state.toastAction = null;
    state.toastHideTimer = window.setTimeout(() => {
      els.toast.hidden = true;
    }, 260);
  }

  /* -------------------------------------------------------
     Generated cover art
     ------------------------------------------------------- */
  function coverPlaceholderMarkup() {
    return `<div class="cover-placeholder" role="img" aria-label="未录入封面，请录入图片">
      <span class="cover-placeholder-icon" aria-hidden="true">
        <svg viewBox="0 0 32 32" fill="none"><rect x="3.5" y="5.5" width="25" height="21" rx="3" stroke="currentColor" stroke-width="1.4"/><circle cx="11" cy="12.5" r="2.5" stroke="currentColor" stroke-width="1.3"/><path d="m6.5 23 6.2-6.2 4.5 4.5 3.2-3.2 5.1 5.1" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </span>
      <strong>请录入图片</strong>
      <small>ADD COVER IMAGE</small>
    </div>`;
  }

  function coverMarkup(kit) {
    let image = safeImageUrl(kit.image);
    if (!image) return coverPlaceholderMarkup();
    if (/^\/covers\//i.test(image)) image += `?v=${encodeURIComponent(COVER_CACHE_VERSION)}`;
    return `<img class="cover-img" src="${escapeHTML(image)}" alt="" loading="lazy" decoding="async">`;
  }

  function markCoverOrientation(img) {
    if (!img || !img.closest) return;
    const media = img.closest('.kit-media');
    if (!media || !img.naturalWidth || !img.naturalHeight) return;
    const portrait = img.naturalHeight > img.naturalWidth * 1.08;
    media.classList.toggle('is-portrait-cover', portrait);
    const card = media.closest('.kit-card');
    if (card) card.classList.toggle('is-portrait-card', portrait);
    if (portrait) {
      media.style.setProperty('--portrait-ratio', `${img.naturalWidth} / ${img.naturalHeight}`);
      const source = (img.currentSrc || img.src || '').replace(/"/g, '\\"');
      media.style.setProperty('--cover-src', `url("${source}")`);
    } else {
      media.style.removeProperty('--portrait-ratio');
      media.style.removeProperty('--cover-src');
    }
    const grid = media.closest('.collection-grid');
    if (grid) grid.classList.toggle('has-portrait-cards', Boolean(grid.querySelector('.kit-card.is-portrait-card')));
  }

  function markPortraitCovers(container = els.collectionGrid) {
    if (!container) return;
    container.querySelectorAll('.cover-img').forEach((img) => {
      if (img.complete && img.naturalWidth) markCoverOrientation(img);
    });
    container.classList.toggle('has-portrait-cards', Boolean(container.querySelector('.kit-card.is-portrait-card')));
  }

  function buildCoverArt(kit) {
    const meta = GRADES[kit.grade] || GRADES.OTHER;
    const seed = hashString(`${kit.id || ''}|${kit.name || ''}`);
    const theme = ART_THEMES[seed % ART_THEMES.length];
    const serial = serialFor(kit);
    const uid = `g${++artSequence}`;
    const glyph = meta.label;
    const glyphSize = glyph.length >= 4 ? 138 : glyph.length === 3 ? 165 : 205;
    const headShift = (seed % 23) - 11;
    const headScale = (0.94 + (seed % 8) * 0.012).toFixed(3);
    const headTilt = ((seed % 7) - 3) * 0.45;
    const scaleText = escapeHTML(kit.scale || '无比例');

    return `
      <svg class="generated-svg" viewBox="0 0 800 500" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id="bg${uid}" x1="0" y1="0" x2="0.95" y2="0.95">
            <stop offset="0" stop-color="#070b11"/>
            <stop offset="0.52" stop-color="${theme.deep}"/>
            <stop offset="1" stop-color="#05080c"/>
          </linearGradient>
          <radialGradient id="glow${uid}" cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" stop-color="${theme.glow}" stop-opacity="0.52"/>
            <stop offset="0.48" stop-color="${theme.glow}" stop-opacity="0.14"/>
            <stop offset="1" stop-color="${theme.glow}" stop-opacity="0"/>
          </radialGradient>
          <radialGradient id="vignette${uid}" cx="0.5" cy="0.45" r="0.72">
            <stop offset="0.45" stop-color="#05080c" stop-opacity="0"/>
            <stop offset="1" stop-color="#05080c" stop-opacity="0.72"/>
          </radialGradient>
          <linearGradient id="sweep${uid}" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stop-color="${theme.glow}" stop-opacity="0"/>
            <stop offset="0.5" stop-color="${theme.glow}" stop-opacity="0.6"/>
            <stop offset="1" stop-color="${theme.glow}" stop-opacity="0"/>
          </linearGradient>
          <pattern id="grid${uid}" width="38" height="38" patternUnits="userSpaceOnUse">
            <path d="M38 0H0V38" fill="none" stroke="#d7e5f3" stroke-opacity="0.055" stroke-width="1"/>
          </pattern>
        </defs>

        <rect width="800" height="500" fill="url(#bg${uid})"/>
        <rect width="800" height="500" fill="url(#grid${uid})"/>
        <circle cx="610" cy="230" r="365" fill="url(#glow${uid})"/>
        <path d="M-20 470 300 12h74L66 500Z" fill="${theme.glow}" opacity="0.045"/>
        <path d="M116 500 432 0h2L118 500Z" fill="#ffffff" opacity="0.04"/>

        <g fill="none">
          <circle cx="610" cy="242" r="236" stroke="${theme.rim}" stroke-opacity="0.09" stroke-dasharray="2 11"/>
          <circle cx="610" cy="242" r="289" stroke="${theme.rim}" stroke-opacity="0.045"/>
          <path d="M344 242h-48M878 242h48M610 27v-34M610 491v-34" stroke="${theme.rim}" stroke-opacity="0.2" stroke-width="1"/>
          <path d="M362 100c80-76 224-88 324-10" stroke="url(#sweep${uid})" stroke-width="1.5"/>
        </g>

        <g font-family="Cascadia Code, Consolas, monospace">
          <text x="36" y="92" fill="#e5eef8" fill-opacity="0.58" font-size="10" letter-spacing="3.3">MODEL ARCHIVE / UNIT ${serial}</text>
          <path d="M36 106H189" stroke="${theme.glow}" stroke-opacity="0.55"/>
          <text x="36" y="130" fill="${theme.rim}" fill-opacity="0.48" font-size="8" letter-spacing="2.2">MOBILE SUIT RECORD / ${serial}</text>
          <text x="36" y="160" fill="#dce8f4" fill-opacity="0.24" font-size="8" letter-spacing="2">SCALE ${scaleText}</text>
          <text x="768" y="92" text-anchor="end" fill="#e5eef8" fill-opacity="0.4" font-size="9" letter-spacing="2.2">ARCHIVE 01</text>
          <path d="M636 106H768" stroke="#e5eef8" stroke-opacity="0.14"/>
          <text x="768" y="130" text-anchor="end" fill="${theme.rim}" fill-opacity="0.32" font-size="8" letter-spacing="1.8">SYS / HANGAR</text>
        </g>

        <text x="28" y="403" fill="${theme.rim}" fill-opacity="0.075" stroke="${theme.rim}" stroke-opacity="0.115" stroke-width="1"
          font-family="Bahnschrift, Arial Narrow, sans-serif" font-weight="800" font-size="${glyphSize}" letter-spacing="-8">${escapeHTML(glyph)}</text>

        <g opacity="0.7">
          <path d="M20 48V20h28M752 20h28v28M780 452v28h-28M48 480H20v-28" fill="none" stroke="#e6eff8" stroke-opacity="0.18" stroke-width="1"/>
        </g>

        <g transform="translate(${610 + headShift} 248) rotate(${headTilt}) scale(${headScale})">
          ${mechaHeadSvg(theme)}
        </g>

        <path d="M0 414H800" stroke="${theme.rim}" stroke-opacity="0.07"/>
        <circle cx="735" cy="424" r="3" fill="${theme.glow}" opacity="0.55"/>
        <circle cx="735" cy="424" r="8" fill="none" stroke="${theme.glow}" stroke-opacity="0.2"/>
        <text x="752" y="428" fill="${theme.rim}" fill-opacity="0.28" font-family="Cascadia Code, Consolas, monospace" font-size="7" letter-spacing="1.5">SYNC</text>

        <rect width="800" height="500" fill="url(#vignette${uid})"/>
      </svg>
    `;
  }

  function mechaHeadSvg(theme) {
    return `
      <path d="M0 -214 11 -205 6 -134 0 -145 -6 -134 -11 -205Z" fill="${theme.rim}" opacity="0.78"/>
      <path d="M-17 -126 -192 -232 -151 -168 -27 -90Z" fill="#e8eef6"/>
      <path d="M-31 -140 -174 -220 -149 -182 -37 -108Z" fill="${theme.glow}" opacity="0.9"/>
      <path d="M17 -126 192 -232 151 -168 27 -90Z" fill="#e8eef6"/>
      <path d="M31 -140 174 -220 149 -182 37 -108Z" fill="${theme.glow}" opacity="0.9"/>
      <path d="M-40 126 -31 177H31L40 126Z" fill="#0b1119" stroke="#5f6e82" stroke-width="2"/>
      <path d="M-19 132v34M0 136v34M19 132v34" stroke="${theme.glow}" stroke-width="1" opacity="0.28"/>
      <path d="M0 -158 86 -128 116 -61 103 45 64 110 0 144 -64 110 -103 45 -116 -61 -86 -128Z" fill="#111a25" stroke="#bcc9d8" stroke-width="2.5"/>
      <path d="M-114 -57 -86 -124 -63 -111 -73 25 -95 12Z" fill="${theme.glow}" opacity="0.2"/>
      <path d="M114 -57 86 -124 63 -111 73 25 95 12Z" fill="${theme.glow}" opacity="0.2"/>
      <path d="M-72 -95 0 -121 72 -95 59 -43 0 -60 -59 -43Z" fill="#dae3ee"/>
      <path d="M0 -158 11 -122 6 -64 0 -51 -6 -64 -11 -122Z" fill="${theme.glow}"/>
      <path d="M-3 -153 -2 -71" stroke="#ffffff" stroke-opacity="0.5" stroke-width="1.2"/>
      <path d="M-81 -37 -13 -55 -13 -26 -70 -10Z" fill="${theme.glow}"/>
      <path d="M81 -37 13 -55 13 -26 70 -10Z" fill="${theme.glow}"/>
      <path d="M-78 -35 -16 -52" stroke="#ffffff" stroke-opacity="0.8" stroke-width="1.4"/>
      <path d="M78 -35 16 -52" stroke="#ffffff" stroke-opacity="0.8" stroke-width="1.4"/>
      <path d="M-12 -59 12 -59 17 9 0 25 -17 9Z" fill="#b9c6d4"/>
      <path d="M-100 3 -62 -5 -47 64 -74 94 -94 55Z" fill="#657386"/>
      <path d="M100 3 62 -5 47 64 74 94 94 55Z" fill="#657386"/>
      <path d="M-36 18 36 18 28 58 0 79 -28 58Z" fill="#8997a8"/>
      <path d="M-20 31H20M-24 41H24M-17 51H17" stroke="#3d4a5a" stroke-width="3"/>
      <path d="M-25 56 0 102 25 56" fill="none" stroke="${theme.glow}" stroke-width="3"/>
      <path d="M-124 -23h23v62h-23z" fill="#1a2431" stroke="#8391a3" stroke-width="2"/>
      <path d="M124 -23h-23v62h23z" fill="#1a2431" stroke="#8391a3" stroke-width="2"/>
      <path d="M-118 28h12M106 28h12" stroke="${theme.glow}" stroke-width="2"/>
      <path d="M-112 75 -88 82 -77 112 -102 101Z" fill="#dae3ee" opacity="0.82"/>
      <path d="M112 75 88 82 77 112 102 101Z" fill="#dae3ee" opacity="0.82"/>
      <path d="M-88 -118 -40 -134" stroke="#ffffff" stroke-opacity="0.22" stroke-width="2"/>
      <path d="M-60 114 0 136 60 114" fill="none" stroke="#ffffff" stroke-opacity="0.1" stroke-width="1.5"/>
    `;
  }

  /* -------------------------------------------------------
     Dialog helpers
     ------------------------------------------------------- */
  function openDialog(dialog) {
    if (!dialog) return;
    if (!dialog.open) {
      dialog.showModal();
    }
    syncModalLock();
  }

  function closeDialog(dialog) {
    if (!dialog) return;
    if (dialog.open) dialog.close();
    syncModalLock();
  }

  function syncModalLock() {
    const hasOpenDialog = Array.from(document.querySelectorAll('dialog')).some((dialog) => dialog.open);
    document.body.classList.toggle('modal-open', hasOpenDialog);
  }

  function settleStatusDetails(result) {
    const resolve = statusDetailResolver;
    statusDetailResolver = null;
    closeDialog(els.statusDetailDialog);
    if (resolve) resolve(result);
  }

  function bindStatusDetailEvents() {
    if (!els.statusDetailForm) return;
    els.statusDetailForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const purchaseVisible = !els.statusPurchaseDateField.hidden;
      const buildVisible = !els.statusBuildDateField.hidden;
      const result = {};
      if (purchaseVisible) {
        const purchaseDate = els.statusPurchaseDate.value;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(purchaseDate)) {
          setSettingsStatus(els.statusDetailError, '请选择购买日期。', 'error');
          els.statusPurchaseDate.focus({ preventScroll: true });
          return;
        }
        result.purchaseDate = purchaseDate;
        const priceRaw = els.statusPurchasePrice.value.trim();
        if (priceRaw === '') {
          result.price = null;
        } else {
          const priceNumber = Number(priceRaw);
          if (!Number.isFinite(priceNumber) || priceNumber < 0) {
            setSettingsStatus(els.statusDetailError, '请输入有效的入手价格。', 'error');
            els.statusPurchasePrice.focus({ preventScroll: true });
            return;
          }
          result.price = Math.round(priceNumber * 100) / 100;
        }
      }
      if (buildVisible) {
        const buildDate = els.statusBuildDate.value;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(buildDate)) {
          setSettingsStatus(els.statusDetailError, '请选择完成日期。', 'error');
          els.statusBuildDate.focus({ preventScroll: true });
          return;
        }
        result.buildDate = buildDate;
      }
      settleStatusDetails(result);
    });
    els.statusDetailDialog.addEventListener('close', () => {
      if (!statusDetailResolver) return;
      const resolve = statusDetailResolver;
      statusDetailResolver = null;
      resolve(null);
    });
  }

  function bindDialogBehavior() {
    document.querySelectorAll('dialog').forEach((dialog) => {
      dialog.addEventListener('click', (event) => {
        if (event.target === dialog) {
          dialog.close();
          return;
        }
        const closeTrigger = event.target.closest('[data-close]');
        if (closeTrigger && dialog.contains(closeTrigger)) {
          dialog.close();
        }
      });
      dialog.addEventListener('close', () => {
        syncModalLock();
        scheduleSharedSync();
      });
    });

    els.editorDialog.addEventListener('close', () => {
      state.editingId = null;
      state.draftImage = '';
      state.draftRating = 0;
      state.formMode = 'create';
      updateRatingUI();
      clearFormError();
    });

    els.detailDialog.addEventListener('close', () => {
      state.detailId = null;
    });

    els.confirmDialog.addEventListener('close', () => {
      state.confirmAction = null;
    });

    els.confirmCancel.addEventListener('click', () => {
      state.confirmAction = null;
      closeDialog(els.confirmDialog);
    });

    els.confirmOk.addEventListener('click', async () => {
      const action = state.confirmAction;
      state.confirmAction = null;
      closeDialog(els.confirmDialog);
      if (typeof action !== 'function') return;
      els.confirmOk.disabled = true;
      try {
        await action();
      } catch (error) {
        console.error('Confirmed action failed.', error);
        showToast(error.message || '操作失败，请稍后重试。', { type: 'error' });
      } finally {
        els.confirmOk.disabled = false;
      }
    });
  }

  /* -------------------------------------------------------
     Events
     ------------------------------------------------------- */
  function bindEvents() {
    els.addBtn.addEventListener('click', () => openEditor());
    els.heroAddBtn.addEventListener('click', () => openEditor());
    els.randomBtn.addEventListener('click', openRandomKit);
    document.querySelectorAll('[data-density]').forEach((button) => {
      button.addEventListener('click', () => applyCollectionDensity(button.dataset.density, true));
    });

    els.exportBtn.addEventListener('click', exportArchive);
    els.importBtn.addEventListener('click', () => {
      els.importFile.click();
    });
    if (els.mobileExportBtn) els.mobileExportBtn.addEventListener('click', () => els.exportBtn.click());
    if (els.mobileImportBtn) els.mobileImportBtn.addEventListener('click', () => els.importBtn.click());
    if (els.settingsTrashRefreshBtn) els.settingsTrashRefreshBtn.addEventListener('click', loadTrashList);
    if (els.settingsTrashClearBtn) els.settingsTrashClearBtn.addEventListener('click', clearTrash);
    if (els.settingsTrashList) {
      els.settingsTrashList.addEventListener('click', (event) => {
        const restoreButton = event.target.closest('[data-trash-restore]');
        if (restoreButton) {
          restoreTrashItem(restoreButton.dataset.trashRestore);
          return;
        }
        const deleteButton = event.target.closest('[data-trash-delete]');
        if (deleteButton) deleteTrashItem(deleteButton.dataset.trashDelete);
      });
    }
    els.importFile.addEventListener('change', (event) => {
      const file = event.target.files && event.target.files[0];
      if (file) handleImportFile(file);
      event.target.value = '';
    });

    if (els.ocrBtn) els.ocrBtn.addEventListener('click', openOcrDialog);
    if (els.ocrFiles) {
      els.ocrFiles.addEventListener('change', (event) => {
        const files = Array.from(event.target.files || []);
        event.target.value = '';
        handleOcrFiles(files);
      });
    }
    if (els.ocrDrop) {
      ['dragenter', 'dragover'].forEach((name) => {
        els.ocrDrop.addEventListener(name, (event) => {
          event.preventDefault();
          els.ocrDrop.classList.add('is-drag');
        });
      });
      ['dragleave', 'dragend'].forEach((name) => {
        els.ocrDrop.addEventListener(name, () => els.ocrDrop.classList.remove('is-drag'));
      });
      els.ocrDrop.addEventListener('drop', (event) => {
        event.preventDefault();
        els.ocrDrop.classList.remove('is-drag');
        const files = event.dataTransfer ? event.dataTransfer.files : null;
        if (files && files.length) handleOcrFiles(files);
      });
    }
    if (els.ocrResults) {
      els.ocrResults.addEventListener('change', (event) => {
        if (event.target && event.target.matches && event.target.matches('input[data-ocr-pick]')) {
          const index = Number(event.target.dataset.ocrPick);
          if (state.ocrItems[index]) state.ocrItems[index].selected = event.target.checked;
          updateOcrImportState();
        }
      });
      els.ocrResults.addEventListener('click', (event) => {
        if (!event.target || !event.target.closest) return;
        if (event.target.matches('input[data-ocr-pick]')) return;
        const row = event.target.closest('.ocr-item');
        if (!row) return;
        if (handleOcrEditClick(event)) return;
        const selection = window.getSelection ? String(window.getSelection() || '') : '';
        if (selection) return;
        const pick = row.querySelector('input[data-ocr-pick]');
        if (!pick || pick.disabled) return;
        pick.checked = !pick.checked;
        const index = Number(pick.dataset.ocrPick);
        if (state.ocrItems[index]) state.ocrItems[index].selected = pick.checked;
        updateOcrImportState();
      });
    }
    if (els.ocrRescanBtn) els.ocrRescanBtn.addEventListener('click', rescanOcrSelection);
    if (els.ocrImportBtn) els.ocrImportBtn.addEventListener('click', importOcrSelection);
    els.resetBtn.addEventListener('click', requestReset);

    els.featuredOpen.addEventListener('click', () => {
      if (state.featuredId) {
        openDetail(state.featuredId);
      } else {
        openEditor();
      }
    });

    els.searchInput.addEventListener('input', () => {
      state.search = els.searchInput.value;
      renderCollection();
    });

    els.gradeFilter.addEventListener('change', () => {
      state.grade = els.gradeFilter.value;
      renderCollection();
    });

    els.statusFilter.addEventListener('change', () => {
      state.status = els.statusFilter.value;
      renderCollection();
    });

    els.sortFilter.addEventListener('change', () => {
      state.sort = els.sortFilter.value;
      renderCollection();
    });

    els.clearFilters.addEventListener('click', resetFilters);
    els.emptyClearBtn.addEventListener('click', resetFilters);
    els.emptyActionBtn.addEventListener('click', () => {
      if (state.kits.length === 0) {
        openEditor();
      } else {
        resetFilters();
      }
    });

    els.collectionGrid.addEventListener('click', (event) => {
      const star = event.target.closest('[data-quick-rating]');
      if (star) {
        event.preventDefault();
        event.stopPropagation();
        const card = star.closest('.kit-card');
        if (!card) return;
        const kit = state.kits.find((entry) => entry.id === card.dataset.id);
        if (!kit) return;
        const value = Number(star.dataset.quickRating) || 0;
        quickUpdateKit(card.dataset.id, { rating: value === kit.rating ? 0 : value });
        return;
      }
      if (event.target.closest('.kit-quick-controls')) {
        event.stopPropagation();
        return;
      }
      const card = event.target.closest('.kit-card');
      if (!card) return;
      openDetail(card.dataset.id);
    });

    els.collectionGrid.addEventListener('change', async (event) => {
      const select = event.target.closest('[data-quick-status]');
      if (!select) return;
      event.stopPropagation();
      const card = select.closest('.kit-card');
      if (!card) return;
      const kit = state.kits.find((entry) => entry.id === card.dataset.id);
      if (!kit) return;
      const nextStatus = select.value;
      const previousStatus = kit.status;
      if (nextStatus === previousStatus) return;
      const details = await askStatusDetails({
        fromStatus: previousStatus,
        toStatus: nextStatus,
        kit,
      });
      if (details === null && (
        (previousStatus === 'wishlist' && nextStatus !== 'wishlist')
        || (nextStatus === 'completed' && !kit.buildDate)
      )) {
        select.value = previousStatus;
        return;
      }
      quickUpdateKit(card.dataset.id, {
        status: nextStatus,
        ...(details || {}),
      });
    });

    els.collectionGrid.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      if (event.target.closest('.kit-quick-controls')) return;
      const card = event.target.closest('.kit-card');
      if (!card) return;
      event.preventDefault();
      openDetail(card.dataset.id);
    });

    els.recentList.addEventListener('click', (event) => {
      const item = event.target.closest('.recent-item');
      if (!item) return;
      openDetail(item.dataset.id);
    });

    els.detailContent.addEventListener('click', (event) => {
      const photoButton = event.target.closest('[data-friend-kit-photo]');
      if (photoButton) {
        openPhotoLightbox(state.friendDetailPhotos, Number(photoButton.dataset.friendKitPhoto) || 0);
        return;
      }
      const actionButton = event.target.closest('[data-detail-action]');
      if (!actionButton) return;
      const kitId = state.detailId;
      if (!kitId) return;
      const action = actionButton.dataset.detailAction;
      if (action === 'edit') {
        closeDialog(els.detailDialog);
        openEditor(kitId);
      } else if (action === 'delete') {
        requestDelete(kitId);
      }
    });

    bindEditorEvents();
    bindToastEvents();
    bindKeyboardShortcuts();
  }

  function bindEditorEvents() {
    const ratingButtons = Array.from(els.ratingPicker.querySelectorAll('.rating-star'));
    ratingButtons.forEach((button) => {
      button.addEventListener('click', () => {
        const value = Number(button.dataset.rating);
        setDraftRating(value === state.draftRating ? 0 : value);
      });
      button.addEventListener('mouseenter', () => {
        const value = Number(button.dataset.rating);
        ratingButtons.forEach((other) => {
          other.classList.toggle('is-preview', Number(other.dataset.rating) <= value);
        });
      });
    });
    els.ratingPicker.addEventListener('mouseleave', () => {
      ratingButtons.forEach((button) => button.classList.remove('is-preview'));
    });

    els.nameInput.addEventListener('input', () => {
      els.nameInput.classList.remove('is-invalid');
      if (!state.draftImage) updateCoverPreview();
      updateDuplicateWarning();
    });

    els.gradeInput.addEventListener('change', () => {
      if (!state.draftImage) updateCoverPreview();
      updateDuplicateWarning();
    });

    els.scaleInput.addEventListener('change', () => {
      if (!state.draftImage) updateCoverPreview();
      updateDuplicateWarning();
    });

    els.statusInput.addEventListener('change', async () => {
      const nextStatus = els.statusInput.value;
      const previousStatus = state.editorLastStatus || 'backlog';
      if (nextStatus === previousStatus) return;
      if (previousStatus === 'wishlist' && nextStatus !== 'wishlist') {
        const priceRaw = els.priceInput.value.trim();
        const priceNumber = Number(priceRaw);
        const details = await askStatusDetails({
          fromStatus: previousStatus,
          toStatus: nextStatus,
          kit: {
            buildDate: els.buildDateInput.value,
            price: priceRaw !== '' && Number.isFinite(priceNumber) ? priceNumber : null,
          },
        });
        if (!details) {
          els.statusInput.value = previousStatus;
          return;
        }
        if (details.purchaseDate) els.purchaseDateInput.value = details.purchaseDate;
        if (Object.prototype.hasOwnProperty.call(details, 'price')) {
          els.priceInput.value = details.price === null ? '' : String(details.price);
        }
        if (details.buildDate) els.buildDateInput.value = details.buildDate;
      } else if (nextStatus === 'completed' && !els.buildDateInput.value) {
        els.buildDateInput.value = localISODate();
      }
      state.editorLastStatus = els.statusInput.value;
    });

    els.notesInput.addEventListener('input', () => {
      els.notesCount.textContent = String(els.notesInput.value.length);
    });

    els.matchCoverBtn.addEventListener('click', matchEditorCover);
    els.coverSuggestion.addEventListener('click', (event) => {
      if (event.target.closest('[data-use-cover]')) useEditorCover();
    });
    els.editorDialog.addEventListener('close', clearCoverSuggestion);
    els.nameInput.addEventListener('input', invalidateEditorMatch);
    els.gradeInput.addEventListener('change', invalidateEditorMatch);
    els.scaleInput.addEventListener('change', invalidateEditorMatch);
    els.coverUrl.addEventListener('input', () => {
      beforeBoxArt = null;
      clearCoverSuggestion();
      els.coverUrl.classList.remove('is-invalid');
      setCoverFeedback('');
      window.clearTimeout(urlPreviewTimer);
      urlPreviewTimer = window.setTimeout(() => {
        state.draftImage = els.coverUrl.value.trim();
        updateCoverPreview();
      }, 220);
    });

    els.coverFile.addEventListener('change', async (event) => {
      const file = event.target.files && event.target.files[0];
      if (!file) return;
      try {
        const dataUrl = await compressImage(file);
        beforeBoxArt = null;
        clearCoverSuggestion();
        window.clearTimeout(urlPreviewTimer);
        state.draftImage = dataUrl;
        els.coverUrl.value = '';
        setCoverFeedback('封面照片已更新，保存档案后生效。');
        updateCoverPreview();
      } catch (error) {
        console.warn('Image processing failed.', error);
        setCoverFeedback(error.message || '图片处理失败，请换一张图片试试。', 'error');
      } finally {
        event.target.value = '';
      }
    });

    els.coverReset.addEventListener('click', () => {
      beforeBoxArt = null;
      clearCoverSuggestion();
      window.clearTimeout(urlPreviewTimer);
      state.draftImage = '';
      els.coverUrl.value = '';
      els.coverFile.value = '';
      els.coverUrl.classList.remove('is-invalid');
      setCoverFeedback('');
      updateCoverPreview();
    });

    els.formDelete.addEventListener('click', () => {
      if (state.editingId) requestDelete(state.editingId);
    });

    els.kitForm.addEventListener('submit', handleFormSubmit);
  }

  function bindToastEvents() {
    els.toastClose.addEventListener('click', hideToast);
    els.toastAction.addEventListener('click', () => {
      const action = state.toastAction;
      hideToast();
      if (typeof action === 'function') action();
    });
  }

  function bindKeyboardShortcuts() {
    document.addEventListener('keydown', (event) => {
      if (document.body.classList.contains('auth-mode') || document.body.classList.contains('auth-pending')) {
        return;
      }
      const isTyping = isTypingTarget(event.target);
      const hasDialog = Boolean(document.querySelector('dialog[open]'));

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && !hasDialog) {
        event.preventDefault();
        els.searchInput.focus();
        els.searchInput.select();
        return;
      }

      if (event.key === '/' && !isTyping && !hasDialog) {
        event.preventDefault();
        els.searchInput.focus();
        els.searchInput.select();
        return;
      }

      if (event.key === 'Escape' && document.activeElement === els.searchInput && els.searchInput.value) {
        state.search = '';
        els.searchInput.value = '';
        renderCollection();
      }
    });
  }

  function openRandomKit() {
    if (!state.kits.length) {
      openEditor();
      return;
    }
    const kit = state.kits[Math.floor(Math.random() * state.kits.length)];
    openDetail(kit.id);
  }

  function setShortcutLabel() {
    const isMac = /Mac|iPhone|iPad|iPod/.test(navigator.platform);
    els.searchShortcut.textContent = isMac ? '⌘ K' : 'Ctrl K';
  }

  /* -------------------------------------------------------
     Header / scroll position
     ------------------------------------------------------- */
  function onScroll() {
    updateHeaderState();
    if (scrollTick) return;
    scrollTick = true;
    window.requestAnimationFrame(() => {
      updateActiveNav();
      scrollTick = false;
    });
  }

  function updateHeaderState() {
    els.siteHeader.classList.toggle('is-scrolled', window.scrollY > 12);
  }

  function updateActiveNav() {
    if (!els.collectionSection || !els.analyticsSection) return;
    const marker = window.scrollY + window.innerHeight * 0.34;
    let active = 'top';
    if (marker >= els.analyticsSection.offsetTop - 30) {
      active = 'analytics';
    } else if (els.peopleSection && marker >= els.peopleSection.offsetTop - 30) {
      active = 'people';
    } else if (els.friendArchivesSection && marker >= els.friendArchivesSection.offsetTop - 30) {
      active = 'friendArchives';
    } else if (marker >= els.collectionSection.offsetTop - 30) {
      active = 'collection';
    }
    els.navLinks.forEach((link) => {
      link.classList.toggle('is-active', link.dataset.nav === active);
    });
  }

  /* -------------------------------------------------------
     Image compression
     ------------------------------------------------------- */
  async function compressImage(file) {
    if (!file.type || !file.type.startsWith('image/')) {
      throw new Error('请选择 JPG、PNG 或 WebP 格式的图片。');
    }
    if (file.size > MAX_IMAGE_BYTES) {
      throw new Error('图片不能超过 10MB，请压缩后再上传。');
    }

    const dataUrl = await readFileAsDataURL(file);
    const image = await loadImage(dataUrl);
    const maxWidth = 1000;
    const maxHeight = 760;
    const ratio = Math.min(1, maxWidth / image.naturalWidth, maxHeight / image.naturalHeight);
    const width = Math.max(1, Math.round(image.naturalWidth * ratio));
    const height = Math.max(1, Math.round(image.naturalHeight * ratio));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('当前浏览器无法处理这张图片。');
    context.fillStyle = '#0b1119';
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);

    let output = canvas.toDataURL('image/jpeg', 0.82);
    if (output.length > 720000) {
      output = canvas.toDataURL('image/jpeg', 0.62);
    }
    return output;
  }

  function readFileAsDataURL(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('读取图片失败，请重试。'));
      reader.readAsDataURL(file);
    });
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('图片解码失败，请换一张图片试试。'));
      image.src = src;
    });
  }

  /* -------------------------------------------------------
     Small utilities
     ------------------------------------------------------- */
  function escapeHTML(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/[&<>"']/g, (character) => HTML_ESCAPE_MAP[character]);
  }

  function safeImageUrl(value) {
    const safe = String(value || '').trim();
    if (!safe) return '';
    if (/^data:image\/(?:png|jpe?g|webp|gif);base64,[a-z0-9+/=\s]+$/i.test(safe)) {
      return safe;
    }
    if (/^\/covers\/[a-z0-9._-]+\.(?:png|jpe?g|webp)$/i.test(safe)) {
      return safe;
    }
    if (/^\/assets\/[a-z0-9._-]+\.(?:png|jpe?g|webp|gif)$/i.test(safe)) {
      return safe;
    }
    try {
      const url = new URL(safe);
      if (url.protocol === 'http:' || url.protocol === 'https:') return url.href;
    } catch (error) {
      // Invalid URLs are treated as no image.
    }
    return '';
  }

  function sanitizeDate(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || '').trim());
    if (!match) return '';
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const date = new Date(year, month - 1, day);
    if (
      date.getFullYear() !== year ||
      date.getMonth() !== month - 1 ||
      date.getDate() !== day
    ) {
      return '';
    }
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  function dateParts(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''));
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    return { year, month, day };
  }

  function formatDate(value) {
    const parts = dateParts(value);
    if (!parts) return '未记录';
    return `${parts.year}.${String(parts.month).padStart(2, '0')}.${String(parts.day).padStart(2, '0')}`;
  }

  function formatMonth(value) {
    const parts = dateParts(value);
    if (!parts) return '未记录';
    return `${parts.year}.${String(parts.month).padStart(2, '0')}`;
  }

  function getYear(value) {
    const parts = dateParts(value);
    return parts ? parts.year : null;
  }

  function parseTime(value) {
    if (!value) return 0;
    const parsed = Date.parse(String(value));
    return Number.isNaN(parsed) ? 0 : parsed;
  }

  function kitDateValue(kit) {
    return parseTime(kit.purchaseDate || kit.createdAt);
  }

  function localISODate(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function serialFor(kit) {
    const seed = hashString(kit.id || '');
    return String((seed % 900) + 100);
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

  function starsMarkup(rating, large = false) {
    const rounded = clamp(Math.round(rating), 0, 5);
    const stars = Array.from({ length: 5 }, (_, index) => (
      `<i class="${index < rounded ? 'on' : ''}">★</i>`
    )).join('');
    return `<span class="stars${large ? ' stars-large' : ''}" role="img" aria-label="${rounded} 星，共 5 星">${stars}</span>`;
  }

  function miniStarsMarkup(rating) {
    const rounded = clamp(Math.round(rating), 0, 5);
    return Array.from({ length: 5 }, (_, index) => (
      `<i class="${index < rounded ? 'on' : ''}">★</i>`
    )).join('');
  }

  function pad2(value) {
    return String(Math.max(0, Number(value) || 0)).padStart(2, '0');
  }

  function formatMoney(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return '0';
    const rounded = Math.round(number * 100) / 100;
    return Number.isInteger(rounded) ? numberFormatter.format(rounded) : moneyFormatter.format(rounded);
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function truncate(value, maxLength) {
    const text = String(value || '');
    return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text;
  }

  function isTypingTarget(target) {
    if (!target) return false;
    const tagName = target.tagName;
    return tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT' || target.isContentEditable;
  }

  function arrowUpRightIcon() {
    return '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M7 17 17 7m0 0H8m9 0v9" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }

  // Catch failed remote cover images and reveal the generated artwork underneath.
  document.addEventListener('error', (event) => {
    const target = event.target;
    if (target && target.classList && target.classList.contains('cover-img')) {
      target.classList.add('is-broken');
    }
  }, true);

  document.addEventListener('load', (event) => {
    const target = event.target;
    if (target && target.classList && target.classList.contains('cover-img')) {
      markCoverOrientation(target);
    }
  }, true);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
