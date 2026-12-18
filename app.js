(() => {
  'use strict';
  const SITE_URL = 'https://haythamalboushi10-png.github.io/khadamat-jroud/';
  const ALERTS_TAB = 'تنبيهات';
  const SHIFT_LABELS = { morning: 'مناوبة صباحية', evening: 'مناوبة مسائية', night: 'مناوبة ليلية' };
  const CFG = window.APP_CONFIG;
  const $ = (id) => document.getElementById(id);
  const DEFAULT_SETTINGS = { ads_whatsapp: '963938768965' };
  const state = {
    data: {},
    settings: { ...DEFAULT_SETTINGS },
    neighborhoods: [],
    pharmacyRows: [],
    emergencyRows: [],
    ads: [],
    alerts: [],
    hapticDone: false,
    deferredInstall: null,
    swRegistration: null,
    lastRefresh: 0,
    activeView: 'home',
    activeSubview: 'emergency',
    installPromptShown: false,
    lastError: '',
    dataSource: 'none',
    pharmacyDate: '',
    pharmacyShift: 'day',
    pharmacyManual: false,
    pharmacyManualDate: ''
  };

  const text = (value, fallback = '') =>
    value == null || String(value).trim() === '' ? fallback : String(value).trim();

  const bool = (value) =>
    ['true', '1', 'yes', 'نعم', 'active', 'فعال'].includes(String(value ?? '').trim().toLowerCase());

  const escapeURL = (raw, allowed = ['https:', 'http:']) => {
    const cleaned = text(raw);
    if (!cleaned) return '';
    try {
      const u = new URL(cleaned);
      return allowed.includes(u.protocol) ? u.href : '';
    } catch {
      return '';
    }
  };

  const normalizeDigits = (raw) =>
    String(raw ?? '')
      .replace(/[٠-٩]/g, (d) => '0123456789'['٠١٢٣٤٥٦٧٨٩'.indexOf(d)])
      .replace(/[۰-۹]/g, (d) => '0123456789'['۰۱۲۳۴۵۶۷۸۹'.indexOf(d)]);

  const phoneURL = (raw) => {
    const p = normalizeDigits(raw).replace(/[\s()-]/g, '');
    return /^\+?[0-9]{5,18}$/.test(p) ? `tel:${p}` : '';
  };

  const normalizeWhatsApp = (raw) => {
    let wa = normalizeDigits(raw).replace(/[^0-9]/g, '');
    if (wa.startsWith('00')) wa = wa.slice(2);
    return /^[1-9][0-9]{7,14}$/.test(wa) ? wa : '';
  };

  const safeDate = (value) => {
    const s = normalizeDigits(String(value ?? '').trim());
    if (!s) return null;
    const m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
    if (!m) return null;
    const [y, mo, d, h, mi] = m.slice(1, 6).map((v) => (v === undefined ? 0 : Number(v)));
    if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
    return { y, mo, d, h, mi };
  };

  const damascusOffset = (date) => {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: CFG.TIME_ZONE,
      timeZoneName: 'shortOffset'
    });
    const part = fmt.formatToParts(date).find((p) => p.type === 'timeZoneName')?.value || 'GMT+3';
    const m = part.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
    if (!m) return 180;
    return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] || 0));
  };

  const damascusDateToEpoch = (p) => {
    if (!p || typeof p.y !== 'number') return NaN;
    const utc = Date.UTC(p.y, p.mo - 1, p.d, p.h || 0, p.mi || 0);
    let guess = utc - damascusOffset(new Date(utc)) * 60000;
    guess = utc - damascusOffset(new Date(guess)) * 60000;
    return guess;
  };

  const fmtDate = (epoch) => {
    if (!Number.isFinite(epoch)) return 'غير محدد';
    const date = new Intl.DateTimeFormat('ar-SY-u-nu-latn', {
      timeZone: CFG.TIME_ZONE, weekday: 'long', month: 'long', day: 'numeric'
    }).format(new Date(epoch));
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: CFG.TIME_ZONE, hour: 'numeric', minute: '2-digit', hour12: true, hourCycle: 'h12'
    }).formatToParts(new Date(epoch));
    const get = (type) => parts.find((part) => part.type === type)?.value || '';
    const period = /^p/i.test(get('dayPeriod')) ? 'مساءً' : 'صباحاً';
    const hour12 = String(Number(get('hour')) || 12);
    const minutePadded = String(get('minute')).padStart(2, '0');
    return `${date} · الساعة ${hour12}:${minutePadded} ${period}`;
  };

  const arCount = (n, one, two, few, many) =>
    n === 1 ? one : n === 2 ? two : n <= 10 ? `${n} ${few}` : `${n} ${many}`;

  const fmtRelative = (epoch) => {
    const diff = epoch - Date.now();
    if (diff <= 0) return 'الموعد انتهى';
    const mins = Math.floor(diff / 60000);
    const days = Math.floor(mins / 1440);
    const hours = Math.floor((mins % 1440) / 60);
    const rest = mins % 60;
    const d = (n) => arCount(n, 'يوم', 'يومين', 'أيام', 'يوماً');
    const h = (n) => arCount(n, 'ساعة', 'ساعتين', 'ساعات', 'ساعة');
    const m = (n) => arCount(n, 'دقيقة', 'دقيقتين', 'دقائق', 'دقيقة');
    if (days > 0) return `بعد ${d(days)}${hours ? ` و ${h(hours)}` : ''}`;
    if (hours > 0) return `بعد ${h(hours)}${rest ? ` و ${m(rest)}` : ''}`;
    return `بعد ${m(Math.max(1, rest))}`;
  };

  const fmtWaterSentence = (epoch) => {
    const parts = new Intl.DateTimeFormat('ar-SY-u-nu-latn', {
      timeZone: CFG.TIME_ZONE, weekday: 'long', day: 'numeric', month: 'long'
    }).formatToParts(new Date(epoch));
    const pick = (t) => parts.find((p) => p.type === t)?.value || '';
    const clock = new Intl.DateTimeFormat('en-US', {
      timeZone: CFG.TIME_ZONE, hour: 'numeric', minute: '2-digit', hour12: true
    }).formatToParts(new Date(epoch));
    const c = (t) => clock.find((p) => p.type === t)?.value || '';
    const period = /^p/i.test(c('dayPeriod')) ? 'مساءً' : 'صباحاً';
    return `يوم ${pick('weekday')} ${pick('day')} ${pick('month')} الساعة ${Number(c('hour')) || 12}:${c('minute').padStart(2, '0')} ${period}`;
  };

  function humanClock(raw) {
    const m = normalizeDigits(String(raw || '').trim()).match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return 'وقت غير محدد';
    const h = Number(m[1]), minute = Number(m[2]);
    const period = h < 12 ? 'صباحاً' : 'مساءً';
    const hour12 = h % 12 || 12;
    const minuteText = String(minute).padStart(2, '0');
    return `${hour12}:${minuteText} ${period}`;
  }

  function humanShiftTimes(r) {
    const start = humanClock(r.start_time);
    const end = humanClock(r.end_time);
    const times = getPharmacyTimes(r);
    const crossesMidnight = !!times && (() => {
      const startParts = normalizeDigits(String(r.start_time || '')).split(':').map(Number);
      const endParts = normalizeDigits(String(r.end_time || '')).split(':').map(Number);
      return endParts[0] * 60 + endParts[1] <= startParts[0] * 60 + startParts[1];
    })();
    return { start, end: crossesMidnight ? `${end.replace(/ صباحاً$/, '')} بعد منتصف الليل` : end, crossesMidnight };
  }

  function logTelemetry(source, raw, extra = {}) {
    try {
      const timeStr = state.lastRefresh ? fmtDate(state.lastRefresh) : 'الآن';
      console.groupCollapsed(`[خدمات جيرود | Telemetry] المصدر: ${source} | الوقت: ${timeStr}`);
      console.log('مصدر البيانات:', source);
      console.log('وقت آخر مزامنة:', timeStr);
      const counts = {};
      (CFG.DATA_TABS || []).forEach((tab) => {
        counts[tab] = Array.isArray(raw?.[tab]) ? raw[tab].length : 0;
      });
      console.table(counts);
      if (extra.rejectedAds?.length) {
        console.warn('إعلانات مستبعدة بسبب شروط الفلترة:', extra.rejectedAds);
      }
      if (extra.error) {
        console.error('تفاصيل الخطأ:', extra.error);
      }
      console.groupEnd();
    } catch {}
  }

  function parseCSV(csv) {
    const rows = [];
    let row = [];
    let field = '';
    let quoted = false;
    csv = String(csv ?? '').replace(/^\uFEFF/, '');
    for (let i = 0; i < csv.length; i++) {
      const c = csv[i];
      if (quoted) {
        if (c === '"' && csv[i + 1] === '"') {
          field += '"';
          i++;
        } else if (c === '"') {
          quoted = false;
        } else {
          field += c;
        }
      } else {
        if (c === '"' && field === '') {
          quoted = true;
        } else if (c === ',') {
          row.push(field);
          field = '';
        } else if (c === '\n') {
          row.push(field.replace(/\r$/, ''));
          if (row.some((v) => v.trim() !== '')) rows.push(row);
          row = [];
          field = '';
        } else {
          field += c;
        }
      }
    }
    row.push(field.replace(/\r$/, ''));
    if (row.some((v) => v.trim() !== '')) rows.push(row);
    if (!rows.length) return [];
    const headers = rows.shift().map((h) => h.trim());
    return rows.map((cols) => {
      const o = {};
      headers.forEach((h, i) => {
        o[h] = cols[i] ?? '';
      });
      return o;
    });
  }

  async function fetchTab(tab) {
    const bust = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const url = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(CFG.SHEET_ID)}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(tab)}&t=${bust}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), CFG.FETCH_TIMEOUT_MS);
    try {
      const r = await fetch(url, {
        signal: controller.signal,
        cache: 'no-store'
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const csv = await r.text();
      if (/<!doctype html|<html/i.test(csv.slice(0, 500))) {
        throw new Error('الشيت مقيد: اجعل المشاركة "أي شخص لديه الرابط" وانشره على الويب');
      }
      return parseCSV(csv);
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchAll() {
    if (CFG.GAS_URL) {
      const bust = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const sep = CFG.GAS_URL.includes('?') ? '&' : '?';
      const r = await fetch(`${CFG.GAS_URL}${sep}t=${bust}`, { cache: 'no-store' });
      if (r.ok) {
        const json = await r.json();
        if (json && typeof json === 'object') return json;
      }
    }
    if (!CFG.SHEET_ID || CFG.SHEET_ID.includes('PUT_')) {
      throw new Error('لم يتم إعداد مصدر Google Sheets');
    }
    const TABS = CFG.DATA_TABS.includes(ALERTS_TAB) ? CFG.DATA_TABS : [...CFG.DATA_TABS, ALERTS_TAB];
    const settled = await Promise.allSettled(
      TABS.map(async (tab) => [tab, await fetchTab(tab)])
    );
    const fulfilled = settled.filter((s) => s.status === 'fulfilled').map((s) => s.value);
    if (!fulfilled.length) {
      const firstErr =
        settled.find((s) => s.status === 'rejected')?.reason?.message ||
        'تعذر الاتصال بـ Google Sheets (تحقق من CORS أو صلاحية الشيت)';
      throw new Error(firstErr);
    }
    const result = {};
    TABS.forEach((t) => {
      result[t] = Array.isArray(state.data?.[t]) ? state.data[t] : [];
    });
    fulfilled.forEach(([tab, rows]) => {
      result[tab] = rows;
    });
    return result;
  }

  function getSettings(rows) {
    const out = { ...DEFAULT_SETTINGS };
    (rows || []).forEach((r) => {
      const k = text(r.key);
      if (k && r.value != null && String(r.value).trim() !== '') {
        out[k] = String(r.value).trim();
      }
    });
    return out;
  }

  function validateAndApply(raw, sourceLabel = 'Google Sheets') {
    const settings = getSettings(raw.Settings);
    state.settings = settings;
    state.data = raw;
    state.dataSource = sourceLabel;

    state.neighborhoods = (raw.Neighborhoods || [])
      .filter((r) => text(r.name) && bool(r.active))
      .sort((a, b) => (Number(a.sort_order) || 999) - (Number(b.sort_order) || 999))
      .map((r) => text(r.name));

    if (!state.neighborhoods.length && Array.isArray(raw.Water)) {
      const inferred = new Set();
      raw.Water.forEach((r) => {
        if (text(r.neighborhood)) inferred.add(text(r.neighborhood));
      });
      state.neighborhoods = Array.from(inferred);
    }

    state.pharmacyRows = (raw.Pharmacies || []).filter((r) => text(r.name) && bool(r.active));
    state.emergencyRows = (raw.Emergency || []).filter(
      (r) => text(r.name) && bool(r.active) && text(r.phone)
    );
    state.ads = (raw.Ads || []).filter((r) => bool(r.active));
    state.alerts = Array.isArray(raw[ALERTS_TAB]) ? raw[ALERTS_TAB] : [];

    applySettings();
    renderAll();
  }

  function applySettings() {
    const s = state.settings;
    document.title = text(s.app_name, 'خدمات جيرود');
    if ($('app-name')) $('app-name').textContent = text(s.app_name, 'خدمات جيرود');
    if ($('install-title'))
      $('install-title').textContent = text(
        s.install_prompt_title,
        'هل تريد إضافة خدمات جيرود إلى الشاشة الرئيسية؟'
      );
    if ($('install-copy'))
      $('install-copy').textContent = text(
        s.install_prompt_copy,
        'افتح التطبيق بسرعة من شاشة هاتفك.'
      );
    if ($('install-accept'))
      $('install-accept').textContent = text(s.install_prompt_add, 'إضافة إلى الشاشة الرئيسية');
    if ($('install-dismiss'))
      $('install-dismiss').textContent = text(s.install_prompt_later, 'ليس الآن');
    const logo = escapeURL(s.logo_url);
    if (logo && $('app-logo')) $('app-logo').src = logo;
    document.documentElement.style.setProperty('--primary', document.documentElement.getAttribute('data-theme') === 'dark' ? '#16A36A' : '#0E6B47');
  }

  function currentNeighborhood() {
    const saved = localStorage.getItem('jeroud-neighborhood');
    if (saved && state.neighborhoods.includes(saved)) return saved;
    return state.neighborhoods[0] || saved || '';
  }

  const norm = (s) => String(s || '').replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').toLowerCase().trim();

  function nbSaved() {
    const s = localStorage.getItem('jeroud-neighborhood');
    return s && (!state.neighborhoods.length || state.neighborhoods.includes(s)) ? s : '';
  }

  const rvIO = 'IntersectionObserver' in window
    ? new IntersectionObserver((es) => es.forEach((e) => {
        if (!e.isIntersecting) return;
        const el = e.target;
        rvIO.unobserve(el);
        el.classList.add('in');
        setTimeout(() => el.classList.remove('rv', 'rv-l', 'in'), 800);
      }), { threshold: 0.1, rootMargin: '0px 0px -5% 0px' })
    : null;

  function reveal() {
    if (!rvIO || (state.rvCalls = (state.rvCalls || 0) + 1) > 3) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    document.querySelectorAll('main .panel, #pharmacy-list > *, #emergency-list > *, #home-pharmacies > *, #home-emergency > *').forEach((el) => {
      if (el.dataset.rv) return;
      el.dataset.rv = '1';
      el.classList.add('rv');
      if (Array.prototype.indexOf.call(el.parentElement.children, el) % 2) el.classList.add('rv-l');
      rvIO.observe(el);
    });
  }

  function openPicker(first) {
    if ($('nb-sheet') || !state.neighborhoods.length) return;
    const wrap = create('div', 'nb-sheet');
    wrap.id = 'nb-sheet';
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    const card = create('div', 'nb-card');
    const input = create('input', 'field');
    input.type = 'search';
    input.placeholder = 'اكتب اسم حارتك أو حيك...';
    input.setAttribute('aria-label', 'ابحث عن حيك');
    input.autocomplete = 'off';
    const list = create('div', 'nb-list');
    const paint = () => {
      const q = norm(input.value);
      const hits = state.neighborhoods.filter((n) => !q || norm(n).includes(q));
      list.replaceChildren();
      if (!hits.length) list.append(create('p', 'muted', 'لا يوجد حي بهذا الاسم.'));
      hits.forEach((n) => {
        const b = create('button', 'nb-item', n);
        b.type = 'button';
        b.addEventListener('click', () => {
          const firstTime = !localStorage.getItem('jeroud-neighborhood');
          localStorage.setItem('jeroud-neighborhood', n);
          wrap.remove();
          renderAll();
          if (firstTime) document.dispatchEvent(new CustomEvent('jyr:nb-chosen'));
        });
        list.append(b);
      });
    };
    input.addEventListener('input', paint);
    paint();
    card.append(create('h2', '', first ? 'اختر حيك' : 'تغيير الحي'), input, list);
    if (!first) {
      const c = create('button', 'secondary-button', 'إلغاء');
      c.type = 'button';
      c.addEventListener('click', () => wrap.remove());
      card.append(c);
    }
    wrap.append(card);
    document.body.append(wrap);
    input.focus();
  }

  function create(tag, cls, content) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (content !== undefined) el.textContent = content;
    return el;
  }

  function empty(container, msg) {
    if (container) container.replaceChildren(create('div', 'empty-state', msg));
  }

  function renderWater(container, neighborhood) {
    if (!container) return;
    if (!Object.keys(state.data).length && !state.lastError) {
      return;
    }
    const target = text(neighborhood);
    const rows = (state.data.Water || []).filter(
      (r) => text(r.neighborhood) === target && text(r.next_time)
    );
    const now = Date.now();
    const parsedRows = rows
      .map((r) => {
        const parsed = safeDate(r.next_time);
        const epoch = parsed ? damascusDateToEpoch(parsed) : NaN;
        return { r, epoch };
      })
      .filter((x) => Number.isFinite(x.epoch));

    const future = parsedRows.filter((x) => x.epoch > now).sort((a, b) => a.epoch - b.epoch);
    container.replaceChildren();

    if (!future.length) {
      container.append(
        create(
          'p',
          'muted',
          parsedRows.length
            ? 'لا يوجد موعد قادم مسجل حالياً.'
            : 'لا توجد بيانات مياه مسجلة لهذا الحي.'
        )
      );
      return;
    }

    const { epoch } = future[0];
    container.append(create('div', 'big-time', fmtWaterSentence(epoch)), create('p', 'water-date', fmtRelative(epoch)));
    const share = create('a', 'small-link share-link', 'مشاركة واتساب');
    share.href = `https://wa.me/?text=${encodeURIComponent(`موعد المياه في حي ${target}: ${fmtRelative(epoch)}، ${fmtDate(epoch)}. خدمات جيرود\n${SITE_URL}`)}`;
    share.target = '_blank'; share.rel = 'noopener noreferrer';
    container.append(share);
  }

  function getPharmacyTimes(r) {
    const d = safeDate(r.date);
    const start = normalizeDigits(String(r.start_time || '').trim()).match(/^(\d{1,2}):(\d{2})$/);
    const end = normalizeDigits(String(r.end_time || '').trim()).match(/^(\d{1,2}):(\d{2})$/);
    if (!d || !start || !end) return null;
    const a = { ...d, h: Number(start[1]), mi: Number(start[2]) };
    const b = { ...d, h: Number(end[1]), mi: Number(end[2]) };
    let startEpoch = damascusDateToEpoch(a);
    let endEpoch = damascusDateToEpoch(b);
    if (endEpoch <= startEpoch) endEpoch += 86400000;
    return { startEpoch, endEpoch };
  }

  function pharmacyNow(r) {
    const t = getPharmacyTimes(r);
    return !!t && Date.now() >= t.startEpoch && Date.now() < t.endEpoch;
  }

  function shiftKind(r) {
    const t = text(r.shift_type).toLowerCase();
    if (['night', 'ليلي', 'ليلية'].includes(t)) return 'night';
    if (['evening', 'مسائي', 'مسائية'].includes(t)) return 'evening';
    if (['morning', 'صباحي', 'صباحية'].includes(t)) return 'morning';
    const m = normalizeDigits(text(r.start_time)).match(/^(\d{1,2}):/);
    const h = m ? Number(m[1]) : 8;
    if (h >= 21 || h < 4) return 'night';
    return h >= 14 ? 'evening' : 'morning';
  }

  function buzz() {
    try { if (navigator.vibrate) navigator.vibrate(30); } catch {}
  }

  function liveHaptic() {
    if (state.hapticDone) return;
    state.hapticDone = true;
    if (navigator.userActivation?.hasBeenActive) buzz();
    else document.addEventListener('pointerdown', buzz, { once: true });
  }

  function mapURL(r) {
    const lat = Number(normalizeDigits(r.latitude));
    const lon = Number(normalizeDigits(r.longitude));
    if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 &&
        text(r.latitude) !== '' && text(r.longitude) !== '') {
      return `https://www.google.com/maps?q=${lat},${lon}`;
    }
    return '';
  }

  function pharmacyCard(r, badge = '') {
    const card = create('article', 'item-card pharmacy-card');
    const head = create('h4', '');
    if (badge === 'now') {
      const dot = create('span', 'live-dot');
      dot.setAttribute('aria-hidden', 'true');
      head.append(dot);
    }
    head.append(document.createTextNode(text(r.name)));
    card.append(head);
    const label = SHIFT_LABELS[shiftKind(r)];
    card.append(create('p', '', `${text(r.neighborhood, 'الحي غير محدد')} · ${label}`));
    if (text(r.address)) card.append(create('p', '', text(r.address)));
    const times = getPharmacyTimes(r);
    const dateLabel = times ? new Intl.DateTimeFormat('ar-SY-u-nu-latn', {
      timeZone: CFG.TIME_ZONE, weekday: 'long', day: 'numeric', month: 'long'
    }).format(new Date(times.startEpoch)) : text(r.date);
    const human = humanShiftTimes(r);
    if (text(r.date)) {
      card.append(create('p', 'pharmacy-date', dateLabel));
      const timeBox = create('div', 'pharmacy-time-range');
      timeBox.append(create('span', '', `تبدأ: ${human.start}`), create('span', '', `تنتهي: ${human.end}`));
      card.append(timeBox);
    }
    if (badge === 'now') card.append(create('span', 'live-badge', 'مناوبة الآن'));
    else if (badge === 'ended') card.append(create('span', 'next-badge', 'انتهت'));
    const actions = create('div', 'item-actions');
    const tel = phoneURL(r.phone);
    if (tel) { const a = create('a', 'call-button', 'اتصال'); a.href = tel; actions.append(a); }
    const map = mapURL(r);
    if (map) {
      const a = create('a', 'small-link', 'العرض على الخريطة');
      a.href = map; a.target = '_blank'; a.rel = 'noopener noreferrer'; actions.append(a);
    }
    const share = create('button', 'small-link share-link', 'مشاركة واتساب');
    share.type = 'button';
    share.addEventListener('click', () => sharePharmacyText(r));
    actions.append(share);
    if (actions.childElementCount) card.append(actions);
    return card;
  }

  function pharmacyShareBlock(r) {
    const label = SHIFT_LABELS[shiftKind(r)];
    const parsed = getPharmacyTimes(r);
    const date = parsed ? new Intl.DateTimeFormat('ar-SY-u-nu-latn', {
      timeZone: CFG.TIME_ZONE, weekday: 'long', day: 'numeric', month: 'long'
    }).format(new Date(parsed.startEpoch)) : text(r.date);
    const human = humanShiftTimes(r);
    const lines = [text(r.name), `${label} · ${date}`, `تبدأ: ${human.start}`, `تنتهي: ${human.end}`];
    if (text(r.neighborhood)) lines.push(`الحي: ${text(r.neighborhood)}`);
    if (text(r.address)) lines.push(`العنوان: ${text(r.address)}`);
    if (text(r.phone)) lines.push(`الهاتف: ${normalizeDigits(text(r.phone))}`);
    return lines.join('\n');
  }

  function openWhatsApp(msg) {
    const a = document.createElement('a');
    a.href = `https://wa.me/?text=${encodeURIComponent(msg)}`;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.append(a);
    a.click();
    a.remove();
  }

  function sharePharmacyText(target) {
    let rows = Array.isArray(target) ? target : target ? [target] : [];
    if (!rows.length) rows = pharmacySchedule().filter((x) => x.badge === 'now').map((x) => x.r);
    if (!rows.length) return;
    const parts = [];
    if (rows.length > 1) parts.push('الصيدليات المناوبة حالياً:', '');
    parts.push(rows.map(pharmacyShareBlock).join('\n\n'), '', 'خدمات جيرود', SITE_URL);
    openWhatsApp(parts.join('\n'));
  }

  function damascusTodayKey() {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: CFG.TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    const get = (t) => parts.find((p) => p.type === t)?.value || '';
    return `${get('year')}-${get('month')}-${get('day')}`;
  }

  function dateKey(value) {
    const d = safeDate(value);
    return d ? `${String(d.y).padStart(4,'0')}-${String(d.mo).padStart(2,'0')}-${String(d.d).padStart(2,'0')}` : '';
  }

  function dateLabel(key) {
    const [y,m,d] = key.split('-').map(Number);
    const epoch = damascusDateToEpoch({y,mo:m,d,h:12,mi:0});
    const day = new Intl.DateTimeFormat('ar-SY-u-nu-latn', {timeZone:CFG.TIME_ZONE, weekday:'long', day:'numeric', month:'long'}).format(new Date(epoch));
    const diff = Math.round((Date.UTC(y,m-1,d)-Date.UTC(...damascusTodayKey().split('-').map(Number).map((v,i)=>i===1?v-1:v)))/86400000);
    return `${diff === 0 ? 'اليوم · ' : diff === 1 ? 'غداً · ' : ''}${day}`;
  }

  function damascusTomorrowKey() {
    const [y, m, d] = damascusTodayKey().split('-').map(Number);
    const t = new Date(Date.UTC(y, m - 1, d + 1));
    return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`;
  }

  function pharmacySchedule() {
    const now = Date.now();
    const today = damascusTodayKey();
    const tomorrow = damascusTomorrowKey();
    const items = state.pharmacyRows
      .map((r) => ({ r, t: getPharmacyTimes(r), key: dateKey(r.date) }))
      .filter(({ t, key }) => {
        const inRange = key === today || key === tomorrow;
        return t ? t.endEpoch > now && (t.startEpoch <= now || inRange) : inRange;
      });
    const byStart = (a, b) => a.t.startEpoch - b.t.startEpoch;
    const live = items.filter((x) => x.t && x.t.startEpoch <= now).sort(byStart);
    const upcoming = items.filter((x) => x.t && x.t.startEpoch > now).sort(byStart);
    const untimed = items.filter((x) => !x.t).sort((a, b) => a.key.localeCompare(b.key));
    const nextStart = upcoming.length ? upcoming[0].t.startEpoch : null;
    return [
      ...live.map((x) => ({ r: x.r, badge: 'now' })),
      ...upcoming.map((x) => ({ r: x.r, badge: x.t.startEpoch === nextStart ? 'next' : '' })),
      ...untimed.map((x) => ({ r: x.r, badge: '' }))
    ];
  }

  function renderPharmacies() {
    const list = $('pharmacy-list');
    if (!list) return;
    list.replaceChildren();
    const today = damascusTodayKey();
    const ended = state.pharmacyRows
      .map((r) => ({ r, t: getPharmacyTimes(r), badge: 'ended' }))
      .filter(({ r, t }) => t && t.endEpoch <= Date.now() && dateKey(r.date) === today)
      .sort((x, y) => x.t.startEpoch - y.t.startEpoch);
    const items = [...ended, ...pharmacySchedule()];
    if (!items.length) { empty(list, 'لا توجد مناوبات مسجلة لليوم أو لغدٍ.'); return; }
    items.forEach(({ r, badge }) => list.append(pharmacyCard(r, badge)));
  }

  function renderHomePharmacies() {
    const host = $('home-pharmacies');
    if (!host) return;
    host.replaceChildren();
    const items = pharmacySchedule().slice(0, 1);
    if (!items.length) { empty(host, 'لا توجد صيدليات مناوبة مسجلة حالياً.'); return; }
    items.forEach(({ r, badge }) => host.append(pharmacyCard(r, badge)));
  }

  function renderLivePharmacyBar() {
    const bar = $('live-pharmacy-bar');
    if (!bar) return;
    const live = pharmacySchedule().filter((x) => x.badge === 'now').slice(0, 1);
    bar.replaceChildren();
    if (!live.length) { bar.hidden = true; return; }
    bar.append(create('h3', 'live-bar-title', 'الصيدلية المناوبة الآن'));
    live.forEach(({ r }) => {
      const item = create('div', 'live-item');
      const head = create('div', 'live-item-head');
      const dot = create('span', 'live-dot');
      dot.setAttribute('aria-hidden', 'true');
      head.append(dot, create('strong', '', text(r.name)), create('span', 'live-kind', SHIFT_LABELS[shiftKind(r)]));
      item.append(head);
      const place = [text(r.neighborhood), text(r.address)].filter(Boolean).join(' · ');
      if (place) item.append(create('p', 'live-place', place));
      const actions = create('div', 'item-actions');
      const tel = phoneURL(r.phone);
      if (tel) {
        const a = create('a', 'call-button', 'اتصال بالصيدلية');
        a.href = tel;
        a.addEventListener('click', buzz);
        actions.append(a);
      }
      const map = mapURL(r);
      if (map) {
        const a = create('a', 'small-link', 'العرض على الخريطة');
        a.href = map; a.target = '_blank'; a.rel = 'noopener noreferrer';
        actions.append(a);
      }
      if (actions.childElementCount) item.append(actions);
      bar.append(item);
    });
    bar.hidden = false;
    liveHaptic();
  }

  function renderAlerts() {
    const card = $('alerts-card');
    const list = $('alerts-list');
    if (!card || !list) return;
    const isUrgent = (r) => text(r['النوع']) === 'عاجل';
    const rows = (state.alerts || [])
      .filter((r) => text(r['مفعل']) === 'نعم' && (text(r['العنوان']) || text(r['التفاصيل'])))
      .sort((a, b) => Number(isUrgent(b)) - Number(isUrgent(a)));
    list.replaceChildren();
    if (!rows.length) { card.hidden = true; return; }
    rows.forEach((r) => {
      const item = create('article', `item-card alert-item${isUrgent(r) ? ' urgent' : ''}`);
      if (isUrgent(r)) item.append(create('span', 'alert-badge', 'عاجل'));
      if (text(r['العنوان'])) item.append(create('h4', '', text(r['العنوان'])));
      if (text(r['التفاصيل'])) item.append(create('p', '', text(r['التفاصيل'])));
      if (text(r['التاريخ'])) item.append(create('p', 'alert-date', normalizeDigits(text(r['التاريخ']))));
      const target = text(r['رابط_او_هاتف']);
      const tel = target ? phoneURL(target) : '';
      const web = target && !tel ? escapeURL(target) : '';
      if (tel || web) {
        const actions = create('div', 'item-actions');
        const a = create('a', tel ? 'call-button' : 'small-link', text(r['نص_الزر'], tel ? 'اتصال' : 'التفاصيل'));
        a.href = tel || web;
        if (web) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
        actions.append(a);
        item.append(actions);
      }
      list.append(item);
    });
    card.hidden = false;
  }

  function setStatus(msg, spinner = false) {
    const bar = $('status-bar');
    if (!bar) return;
    bar.replaceChildren();
    if (spinner) {
      const s = create('span', 'spinner');
      s.setAttribute('role', 'img');
      s.setAttribute('aria-label', 'جارٍ التحديث');
      bar.append(s);
    }
    if (msg) bar.append(create('span', 'status-text', msg));
  }

  function setupFontSize() {
    const sel = $('font-size-select');
    const SIZES = ['normal', 'medium', 'large', 'xlarge'];
    const KEY = 'jeroud-font-size-v2';
    let saved = '';
    try {
      saved = localStorage.getItem(KEY) || '';
      if (!saved) {
        const legacy = localStorage.getItem('jeroud-font-size');
        if (legacy === 'large' || legacy === 'xlarge') saved = legacy;
      }
    } catch {}
    if (!SIZES.includes(saved)) saved = 'medium';
    document.documentElement.setAttribute('data-font-size', saved);
    if (!sel) return;
    sel.value = saved;
    sel.addEventListener('change', () => {
      const v = SIZES.includes(sel.value) ? sel.value : 'medium';
      try { localStorage.setItem(KEY, v); } catch {}
      document.documentElement.setAttribute('data-font-size', v);
    });
  }

  async function forceUpdate() {
    if (navigator.onLine === false) {
      setStatus('لا يوجد اتصال بالإنترنت، لا يمكن تحديث التطبيق الآن.');
      return;
    }
    setStatus('جارٍ تحديث التطبيق…', true);
    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
    } catch {}
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((reg) => reg.unregister()));
      }
    } catch {}
    window.location.reload();
  }

  function renderEmergency(container) {
    if (!container) return;
    container.replaceChildren();
    const query = norm($('emergency-search')?.value || '');
    const filteredEmergencyRows = state.emergencyRows.filter(r => !query ||
      norm([r.name, r.category].join(' ')).includes(query));
    if (!state.emergencyRows.length) {
      empty(container, 'لا توجد أرقام مضافة حالياً.');
      return;
    }
    if (!filteredEmergencyRows.length) {
      container.append(create('p', 'empty-state', 'ما لقينا نتيجة مطابقة. جرّب كلمة ثانية.'));
      return;
    }
    filteredEmergencyRows
      .slice()
      .sort((a, b) => (Number(a.sort_order) || 999) - (Number(b.sort_order) || 999))
      .forEach((r) => {
        const card = create('article', 'item-card');
        card.append(create('h4', '', text(r.name)));
        card.append(create('p', '', text(r.category, 'أرقام مهمة')));
        const tel = phoneURL(r.phone);
        if (tel) {
          const actions = create('div', 'item-actions');
          const a = create('a', 'call-button', `اتصال (${text(r.phone)})`);
          a.href = tel;
          actions.append(a);
          card.append(actions);
        }
        container.append(card);
      });
  }

  function evaluateAd(r, placement) {
    if (!bool(r.active)) {
      return { valid: false, reason: 'inactive' };
    }
    const rowPlace = text(r.placement);
    if (placement && rowPlace && rowPlace !== placement) {
      return { valid: false, reason: 'placement_mismatch' };
    }
    const title = text(r.title);
    const desc = text(r.description);
    const imgUrl = escapeURL(r.image_url);
    if (!title && !desc && !imgUrl) {
      return { valid: false, reason: 'empty_content' };
    }

    const now = Date.now();
    const start = safeDate(r.start_date);
    const end = safeDate(r.end_date);
    if (start && now < damascusDateToEpoch(start)) {
      return { valid: false, reason: 'not_started_yet' };
    }
    if (end && now > damascusDateToEpoch({ ...end, h: 23, mi: 59 })) {
      return { valid: false, reason: 'expired' };
    }

    return { valid: true, reason: 'ok' };
  }

  function buildAdPlaceholder() {
    const box = create('div', 'ad-placeholder');
    box.setAttribute('role', 'button');
    box.setAttribute('tabindex', '0');
    box.setAttribute('aria-label', 'اضغط للتواصل من أجل إضافة إعلان');
    const heading = create('h3', 'ad-placeholder-title', 'ضع إعلانك هنا');
    box.append(
      heading,
      create('p', '', 'أعلن عن نشاطك التجاري في خدمات جيرود.'),
      create('span', 'ad-placeholder-action', 'اضغط هنا للتواصل وإضافة إعلانك ←')
    );
    return box;
  }

  function adNode(placement) {
    const rows = state.ads
      .filter((r) => evaluateAd(r, placement).valid)
      .sort((a, b) => (Number(a.sort_order) || 999) - (Number(b.sort_order) || 999));

    if (rows.length) {
      const r = rows[0];
      const destUrl = escapeURL(r.destination_url);
      const wa = normalizeWhatsApp(state.settings.ads_whatsapp);
      const fallbackWaUrl = wa
        ? `https://wa.me/${wa}?text=${encodeURIComponent(`مرحباً، أستفسر بخصوص إعلان: ${text(r.title, 'خدمات جيرود')}`)}`
        : '';

      const a = create('a', 'ad-card');
      const finalHref = destUrl || fallbackWaUrl;
      if (finalHref) {
        a.href = finalHref;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
      } else {
        a.href = '#ads';
        a.addEventListener('click', (e) => e.preventDefault());
      }

      const imgUrl = escapeURL(r.image_url);
      const hasTextContent = Boolean(text(r.title) || text(r.description));

      if (imgUrl) {
        const img = document.createElement('img');
        img.src = imgUrl;
        img.alt = text(r.title, 'إعلان');
        img.width = 800;
        img.height = 300;
        img.onerror = () => {
          img.remove();
          if (!hasTextContent && a.parentNode) {
            a.replaceWith(buildAdPlaceholder());
          }
        };
        a.append(img);
      }

      const c = create('div', 'ad-content');
      c.append(create('span', 'ad-label', 'إعلان'));
      if (text(r.title)) c.append(create('h3', '', text(r.title)));
      if (text(r.description)) c.append(create('p', '', text(r.description)));
      a.append(c);
      return a;
    }

    return buildAdPlaceholder();
  }

  function renderAds() {
    [
      ['home-ad', 'home_banner'],
      ['home-inline-ad', 'inline_card'],
      ['water-ad', 'inline_card'],
      ['pharmacy-ad', 'inline_card'],
      ['footer-ad', 'footer']
    ].forEach(([id, p]) => {
      const el = $(id);
      if (el) el.replaceChildren(adNode(p));
    });

    const list = $('ads-list');
    if (!list) return;
    list.replaceChildren();
    const all = state.ads.filter((r) => evaluateAd(r, '').valid);
    if (!all.length) {
      empty(list, 'لا توجد إعلانات فعالة حالياً.');
      return;
    }
    all.forEach((r) => {
      const card = create('article', 'item-card');
      if (text(r.title)) card.append(create('h4', '', text(r.title)));
      if (text(r.description)) card.append(create('p', '', text(r.description)));
      const destUrl = escapeURL(r.destination_url);
      if (destUrl) {
        const actions = create('div', 'item-actions');
        const link = create('a', 'small-link', 'زيارة الرابط');
        link.href = destUrl;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        actions.append(link);
        card.append(actions);
      }
      list.append(card);
    });
  }

  function renderAll() {
    const n = nbSaved();
    ['home', 'water', 'settings'].forEach((k) => {
      if ($(`${k}-nb-name`)) $(`${k}-nb-name`).textContent = n || 'لم يُحدَّد بعد';
    });
    if (n) {
      renderWater($('home-water'), n);
      renderWater($('water-detail'), n);
    } else {
      empty($('home-water'), 'اختر حيك لعرض موعد المياه.');
      empty($('water-detail'), 'اختر حيك لعرض موعد المياه.');
      openPicker(true);
    }

    renderHomePharmacies();
    renderLivePharmacyBar();
    renderAlerts();

    const contacts = $('home-emergency');
    if (contacts) {
      contacts.replaceChildren();
      state.emergencyRows.slice(0, 4).forEach((r) => {
        const tel = phoneURL(r.phone);
        if (tel) {
          const a = create('a', '', text(r.name));
          a.href = tel;
          contacts.append(a);
        }
      });
      if (!contacts.childElementCount) empty(contacts, 'لا توجد أرقام مضافة.');
    }

    renderEmergency($('emergency-list'));
    renderPharmacies();

    renderAds();
    reveal();

    if ($('footer-status')) {
      $('footer-status').textContent = state.lastRefresh
        ? `آخر تحديث للبيانات: ${fmtDate(state.lastRefresh)}`
        : 'لم يتم تحديث البيانات بعد';
    }
  }

  function showView(name) {
    state.activeView = name;
    document.body.classList.toggle('assistant-mode', name === 'assistant');
    document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === `${name}-view`));
    document.querySelectorAll('[data-nav]').forEach((b) => b.classList.toggle('active', b.dataset.nav === name));
    window.scrollTo(0, 0);
  }

  function showSubview(name) {
    state.activeSubview = name;
    document.querySelectorAll('.subview').forEach((v) => v.classList.toggle('active', v.id === `${name}-subview`));
  }

  async function refresh({ silent = false } = {}) {
    if (state.refreshing) return;
    state.refreshing = true;
    if ($('refresh-button')) $('refresh-button').disabled = true;
    if (!silent) setStatus('جارٍ تحديث المعلومات…', true);
    $('refresh-button')?.classList.add('loading');
    try {
      const raw = await fetchAll();
      const meaningful = Object.values(raw).some((rows) => Array.isArray(rows) && rows.length);
      if (!meaningful) throw new Error('الجداول فارغة أو لم يتم نشر التبويبات بعد');

      state.lastError = '';
      const prevSnapshot = JSON.stringify(state.data);
      const nextSnapshot = JSON.stringify(raw);

      state.lastRefresh = Date.now();
      localStorage.setItem(
        CFG.CACHE_KEY,
        JSON.stringify({ savedAt: state.lastRefresh, data: raw })
      );

      if (prevSnapshot !== nextSnapshot || !Object.keys(state.data).length) {
        validateAndApply(raw, 'Google Sheets (Live)');
      } else {
        state.dataSource = 'Google Sheets (Unchanged)';
        if ($('footer-status')) {
          $('footer-status').textContent = `آخر تحديث للبيانات: ${fmtDate(state.lastRefresh)}`;
        }
      }

      const rejectedAds = (raw.Ads || [])
        .filter((r) => bool(r.active))
        .map((r) => ({ title: r.title, placement: r.placement, check: evaluateAd(r, '') }))
        .filter((x) => !x.check.valid);

      logTelemetry(state.dataSource, raw, { rejectedAds });

      setStatus(silent ? '' : 'تم تحديث المعلومات بنجاح');
      trackVisit();
    } catch (err) {
      state.lastError = err?.message || 'خطأ غير معروف';
      const cached = localStorage.getItem(CFG.CACHE_KEY);
      if (cached && !Object.keys(state.data).length) {
        try {
          const parsed = JSON.parse(cached);
          if (parsed?.data) {
            state.lastRefresh = parsed.savedAt;
            validateAndApply(parsed.data, 'LocalStorage (Fallback)');
          }
        } catch {}
      }

      if (!Object.keys(state.data).length) {
        empty($('home-water'), 'تعذر تحميل بيانات المياه. تحقق من الاتصال ثم اضغط زر التحديث.');
        renderAll();
      }

      if ($('status-bar')) {
        $('status-bar').textContent = Object.keys(state.data).length
          ? `تعذر التحديث المباشر (${state.lastError})؛ تظهر آخر بيانات محفوظة.`
          : `تعذر تحميل البيانات: ${state.lastError}`;
      }
      logTelemetry('Error / Fallback', state.data, { error: state.lastError });
    } finally {
      $('refresh-button')?.classList.remove('loading');
      if ($('refresh-button')) $('refresh-button').disabled = false;
      state.refreshing = false;
    }
  }

  function trackVisit() {
    const id =
      localStorage.getItem(CFG.USER_KEY) ||
      crypto.randomUUID?.() ||
      `${Date.now()}-${Math.random()}`;
    localStorage.setItem(CFG.USER_KEY, id);
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: CFG.TIME_ZONE }).format(new Date());
    const prev = JSON.parse(localStorage.getItem(CFG.VISIT_KEY) || '{}');
    if (prev.day !== day) {
      localStorage.setItem(CFG.VISIT_KEY, JSON.stringify({ day }));
      sendStats({ visitor_id: id, day, kind: prev.day ? 'returning' : 'new' });
    }
    const session =
      sessionStorage.getItem('jeroud-session') || crypto.randomUUID?.() || String(Date.now());
    if (!sessionStorage.getItem('jeroud-session')) {
      sessionStorage.setItem('jeroud-session', session);
    }
    if (prev.session_sent !== session) {
      const current = JSON.parse(localStorage.getItem(CFG.VISIT_KEY) || '{}');
      current.session_sent = session;
      localStorage.setItem(CFG.VISIT_KEY, JSON.stringify(current));
      sendStats({ visitor_id: id, day, kind: 'open', session_id: session });
    }
  }

  function sendStats(payload) {
    const endpoint = text(state.settings.stats_endpoint);
    if (!endpoint || !escapeURL(endpoint)) return;
    try {
      fetch(endpoint, {
        method: 'POST',
        mode: 'no-cors',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
        keepalive: true
      }).catch(() => {});
    } catch {}
  }

  function setupInstall() {
    const dialog = $('install-dialog');
    if (!dialog) return;
    const standalone =
      matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    if (standalone) {
      if ($('install-settings')) {
        $('install-settings').textContent = 'التطبيق مثبت على جهازك';
        $('install-settings').disabled = true;
      }
      return;
    }

    const ua = navigator.userAgent || '';
    const isIOS = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const IOS_HINT = 'في Safari: اضغط زر المشاركة ثم اختر «إضافة إلى الشاشة الرئيسية».';
    const DISMISS_KEY = 'jeroud-install-dismissed';
    const bannerBtn = $('install-banner-btn');
    const bannerHint = $('install-banner-hint');
    const canInstall = () => !!state.deferredInstall || isIOS;
    let delayElapsed = false;
    let autoShown = false;

    const dismissedThisSession = () => {
      try { return sessionStorage.getItem(DISMISS_KEY) === '1'; } catch { return false; }
    };

    const syncInstallUI = () => {
      if (bannerBtn) bannerBtn.hidden = !canInstall();
      if (!canInstall() && bannerHint) bannerHint.hidden = true;
    };

    const configureDialog = () => {
      const accept = $('install-accept');
      const dismiss = $('install-dismiss');
      const copy = $('install-copy');
      if (state.deferredInstall) {
        if (copy) copy.textContent = text(state.settings.install_prompt_copy, 'افتح التطبيق بسرعة من شاشة هاتفك.');
        if (accept) { accept.hidden = false; accept.textContent = 'ثبّت التطبيق الآن'; }
        if (dismiss) dismiss.textContent = text(state.settings.install_prompt_later, 'ليس الآن');
      } else if (isIOS) {
        if (copy) copy.textContent = IOS_HINT;
        if (accept) accept.hidden = true;
        if (dismiss) dismiss.textContent = 'حسناً';
      } else {
        if (copy) copy.textContent = 'التثبيت المباشر غير متاح في هذا المتصفح. افتح التطبيق عبر Chrome لتثبيته.';
        if (accept) accept.hidden = true;
        if (dismiss) dismiss.textContent = 'حسناً';
      }
    };

    const openDialog = () => {
      if (dialog.open) return;
      configureDialog();
      try { dialog.showModal(); } catch {}
    };

    const runInstall = async () => {
      const p = state.deferredInstall;
      if (!p) return;
      state.deferredInstall = null;
      syncInstallUI();
      try {
        await p.prompt();
        const choice = await p.userChoice;
        if (choice?.outcome === 'accepted') {
          try { localStorage.setItem('jeroud-installed', '1'); } catch {}
        }
      } catch {}
      syncInstallUI();
    };

    const maybeAutoShow = () => {
      if (!delayElapsed || autoShown || dialog.open) return;
      if (!canInstall() || dismissedThisSession()) return;
      if ($('nb-sheet')) { setTimeout(maybeAutoShow, 3000); return; }
      autoShown = true;
      openDialog();
    };

    syncInstallUI();
    setTimeout(() => { delayElapsed = true; maybeAutoShow(); }, 10000);

    bannerBtn?.addEventListener('click', () => {
      if (state.deferredInstall) { runInstall(); return; }
      if (isIOS && bannerHint) {
        bannerHint.textContent = IOS_HINT;
        bannerHint.hidden = false;
      }
    });

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      state.deferredInstall = e;
      syncInstallUI();
      maybeAutoShow();
    });

    window.addEventListener('appinstalled', () => {
      state.deferredInstall = null;
      try { localStorage.setItem('jeroud-installed', '1'); } catch {}
      if (bannerBtn) bannerBtn.hidden = true;
      if (bannerHint) bannerHint.hidden = true;
      if (dialog.open) dialog.close();
      if ($('install-settings')) $('install-settings').textContent = 'تمت إضافة التطبيق';
    });

    $('install-accept')?.addEventListener('click', () => {
      dialog.close();
      runInstall();
    });
    $('install-dismiss')?.addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => {
      try { sessionStorage.setItem(DISMISS_KEY, '1'); } catch {}
    });
    $('install-settings')?.addEventListener('click', openDialog);
  }

  function setupTheme() {
    const select = $('theme-select');
    if (!select) return;
    const saved = localStorage.getItem('jeroud-theme') || 'light';
    select.value = saved;
    applyTheme(saved);
    select.addEventListener('change', () => {
      localStorage.setItem('jeroud-theme', select.value);
      applyTheme(select.value);
    });
  }

  function applyTheme(theme) {
    const root = document.documentElement;
    const resolved = theme === 'system'
      ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
      : theme;
    root.setAttribute('data-theme', resolved);
    ['--bg', '--surface', '--text', '--muted', '--line', '--warning'].forEach((v) => root.style.removeProperty(v));
    const color = resolved === 'dark' ? '#0B1612' : '#F4F9F6';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', color);
    const appleStatus = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
    if (appleStatus) appleStatus.setAttribute('content', 'black-translucent');
    const toggle = $('header-theme-toggle');
    if (toggle) {
      toggle.innerHTML = resolved === 'dark'
        ? '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg>'
        : '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M20.5 15.5A8.5 8.5 0 0 1 8.5 3.5 8.5 8.5 0 1 0 20.5 15.5Z"/></svg>';
      toggle.setAttribute('aria-label', resolved === 'dark' ? 'تفعيل الوضع النهاري' : 'تفعيل الوضع الليلي');
    }
    const select = $('theme-select');
    if (select && select.value !== theme) select.value = theme;
  }

  function setupEvents() {
    document.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('.ad-placeholder')) {
        e.preventDefault();
        e.target.closest('.ad-placeholder').click();
      }
    });
    document.addEventListener('click', (e) => {
      const ad = e.target.closest('.ad-placeholder');
      if (ad) {
        const wa = normalizeWhatsApp(state.settings.ads_whatsapp);
        if (wa) {
          window.open(
            `https://wa.me/${wa}?text=${encodeURIComponent('مرحباً، أريد الإعلان في تطبيق خدمات جيرود.')}`,
            '_blank',
            'noopener'
          );
        } else if ($('status-bar')) {
          $('status-bar').textContent = state.lastError || 'التواصل لإضافة إعلان غير مفعّل بعد.';
        }
        return;
      }
      if (e.target.closest('[data-change-nb]')) {
        openPicker(false);
        return;
      }
      const nav = e.target.closest('[data-nav]');
      if (nav) {
        showView(nav.dataset.nav);
        return;
      }
      const sub = e.target.closest('[data-subview]');
      if (sub) {
        showSubview(sub.dataset.subview);
        return;
      }
    });

    $('refresh-button')?.addEventListener('click', () => refresh());
    $('emergency-search')?.addEventListener('input', () => renderEmergency($('emergency-list')));
    $('header-theme-toggle')?.addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
      const next = current === 'dark' ? 'light' : 'dark';
      localStorage.setItem('jeroud-theme', next);
      if ($('theme-select')) $('theme-select').value = next;
      applyTheme(next);
    });
    document.querySelectorAll('.force-update').forEach((btn) => btn.addEventListener('click', forceUpdate));
  }

  function setupServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker
      .register('./sw.js')
      .then((reg) => {
        state.swRegistration = reg;
        reg.update().catch(() => {});
        if (reg.waiting && $('update-banner')) $('update-banner').hidden = false;
        reg.addEventListener('updatefound', () => {
          const worker = reg.installing;
          if (worker) {
            worker.addEventListener('statechange', () => {
              if (
                worker.state === 'installed' &&
                navigator.serviceWorker.controller &&
                $('update-banner')
              ) {
                $('update-banner').hidden = false;
              }
            });
          }
        });
      })
      .catch(() => {});

    $('update-button')?.addEventListener('click', async () => {
      const waiting = state.swRegistration?.waiting;
      if (waiting) {
        waiting.postMessage({ type: 'SKIP_WAITING' });
        navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), {
          once: true
        });
      } else {
        try {
          await state.swRegistration?.update();
        } catch {}
        location.reload();
      }
    });
  }
    function buildAIContext() {
    const lines = [];
    const nl = nbSaved() || 'غير محدد';
    lines.push(`الحي المختار للمستخدم: ${nl}`);

    lines.push('\n[مواعيد المياه القادمة]:');
    const now = Date.now();
    const bestByNb = new Map();
    (state.data.Water || []).forEach((r) => {
      const nb = text(r.neighborhood);
      const parsed = nb && text(r.next_time) ? safeDate(r.next_time) : null;
      const epoch = parsed ? damascusDateToEpoch(parsed) : NaN;
      if (Number.isFinite(epoch) && epoch > now && (!bestByNb.has(nb) || epoch < bestByNb.get(nb).epoch)) {
        bestByNb.set(nb, { r, epoch });
      }
    });
    if (!bestByNb.size) {
      lines.push('- لا توجد مواعيد مياه قادمة مسجلة حالياً.');
    } else {
      bestByNb.forEach(({ r, epoch }, nb) => {
        const note = text(r.note) ? ` (ملاحظة: ${text(r.note)})` : '';
        lines.push(`- حي ${nb}: ${fmtWaterSentence(epoch)} (${fmtRelative(epoch)})${note}`);
      });
    }

    lines.push('\n[الصيدليات المناوبة اليوم وغداً]:');
    const pharm = pharmacySchedule();
    if (!pharm.length) {
      lines.push('- لا توجد مناوبات مسجلة حالياً.');
    } else {
      pharm.forEach(({ r, badge }) => {
        const human = humanShiftTimes(r);
        const status = badge === 'now' ? 'مناوبة الآن' : 'مناوبة قادمة';
        const info = [
          status,
          text(r.name),
          SHIFT_LABELS[shiftKind(r)],
          `من ${human.start} إلى ${human.end}`,
          text(r.date) ? `التاريخ: ${normalizeDigits(text(r.date))}` : '',
          text(r.neighborhood) ? `الحي: ${text(r.neighborhood)}` : '',
          text(r.address) ? `العنوان: ${text(r.address)}` : '',
          text(r.phone) ? `الهاتف: ${normalizeDigits(text(r.phone))}` : ''
        ].filter(Boolean);
        lines.push(`- ${info.join(' | ')}`);
      });
    }

    lines.push('\n[أرقام الطوارئ والخدمات]:');
    if (!state.emergencyRows.length) {
      lines.push('- لا توجد أرقام مسجلة.');
    } else {
      state.emergencyRows.forEach((r) => {
        lines.push(`- ${text(r.name)} (${text(r.category, 'خدمات')}): ${normalizeDigits(text(r.phone))}`);
      });
    }

    lines.push('\n[التنبيهات الفعالة]:');
    const alerts = (state.alerts || []).filter((r) => text(r['مفعل']) === 'نعم' && (text(r['العنوان']) || text(r['التفاصيل'])));
    if (!alerts.length) {
      lines.push('- لا توجد تنبيهات حالياً.');
    } else {
      alerts.forEach((r) => {
        lines.push(`- [${text(r['النوع'], 'تنبيه')}] ${text(r['العنوان'])}: ${text(r['التفاصيل'])}`);
      });
    }
    return lines.join('\n');
  }

  function setupAIAssistant() {
    const form = $('ai-form');
    const input = $('ai-input');
    const submit = $('ai-submit');
    const chat = $('ai-chat-area');
    const homeForm = $('ai-home-form');
    const homeInput = $('ai-home-input');
    const homeOpenButton = $('ai-open-button');
    const STORE_KEY = 'jeroud-ai-conversations-v1';
    const RATE_KEY = 'jeroud-ai-send-timestamps-v1';
    const BLOCK_KEY = 'jeroud-ai-send-block-until-v1';
    const MAX_MESSAGES = 6;
    const WINDOW_MS = 60000;
    const BLOCK_MS = 15 * 60 * 1000;
    let conversations = [];
    let activeConversationId = null;
    let sending = false;

    const safeRead = (key, fallback) => {
      try {
        const value = JSON.parse(localStorage.getItem(key) || 'null');
        return value == null ? fallback : value;
      } catch { return fallback; }
    };
    const persist = () => {
      try { localStorage.setItem(STORE_KEY, JSON.stringify(conversations)); } catch {}
    };
    const makeId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const activeConversation = () => conversations.find(c => c.id === activeConversationId) || null;
    const createConversation = () => {
      const now = Date.now();
      const conversation = { id: makeId(), title: 'محادثة جديدة', date: now, updatedAt: now, messages: [], pinned: false };
      conversations.unshift(conversation);
      activeConversationId = conversation.id;
      persist();
      renderChat();
      renderHistory();
      return conversation;
    };
    const ensureConversation = () => activeConversation() || createConversation();

    conversations = safeRead(STORE_KEY, []);
    if (!Array.isArray(conversations)) conversations = [];
    conversations = conversations.filter(c => c && typeof c.id === 'string' && Array.isArray(c.messages))
      .map(c => ({ id: c.id, title: String(c.title || 'محادثة جديدة'), date: Number(c.date) || Date.now(),
        updatedAt: Number(c.updatedAt) || Number(c.date) || Date.now(), pinned: !!c.pinned,
        messages: c.messages.filter(m => m && (m.role === 'user' || m.role === 'assistant')).map(m => ({ role: m.role, text: String(m.text || ''), timestamp: Number(m.timestamp) || Date.now() })) }));
    persist();

    const closeHistory = () => { const overlay = $('ai-history-overlay'); if (overlay) overlay.hidden = true; };
    const openHistory = () => { renderHistory(); const overlay = $('ai-history-overlay'); if (overlay) overlay.hidden = false; };
    const chatNearEnd = () => !!chat && (chat.scrollHeight - chat.scrollTop - chat.clientHeight < 110);
    const scrollChat = (force = false) => {
      if (!chat || (!force && !chatNearEnd())) return;
      chat.scrollTop = chat.scrollHeight;
    };

    function renderChat() {
      if (!chat) return;
      chat.replaceChildren();
      const conversation = activeConversation();
      if (!conversation || !conversation.messages.length) {
        const emptyState = create('div', 'ai-chat-empty');
        const symbol = create('span', 'ai-empty-symbol', '✦');
        const title = create('strong', '', 'أهلاً بك في المساعد الذكي');
        const copy = create('p', '', 'اكتب سؤالك، وسأبحث لك في معلومات خدمات جيرود.');
        emptyState.append(symbol, title, copy);
        chat.append(emptyState);
        return;
      }
      conversation.messages.forEach(message => {
        const row = create('div', `ai-message-row ${message.role === 'user' ? 'from-user' : 'from-assistant'}`);
        const bubble = create('div', `ai-message ${message.role === 'user' ? 'user-message' : 'assistant-message'}`);
        bubble.textContent = message.text;
        row.append(bubble);
        chat.append(row);
      });
      // Keep the restored conversation at its current reading position.
    }

    function renderHistory() {
      const list = $('ai-history-list');
      if (!list) return;
      list.replaceChildren();
      const sorted = [...conversations].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);
      if (!sorted.length) {
        list.append(create('p', 'ai-history-empty', 'لا توجد محادثات محفوظة بعد.'));
        return;
      }
      sorted.forEach(conversation => {
        const item = create('div', `ai-history-item${conversation.id === activeConversationId ? ' is-current' : ''}`);
        const open = create('button', 'ai-history-open');
        open.type = 'button';
        const title = create('strong', '', conversation.title);
        const date = create('span', '', new Intl.DateTimeFormat('ar-SY', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(conversation.updatedAt)));
        open.append(title, date);
        open.addEventListener('click', () => {
          activeConversationId = conversation.id;
          closeHistory();
          renderChat();
          renderHistory();
        });
        const actions = create('div', 'ai-history-actions');
        const pin = create('button', 'ai-history-action', conversation.pinned ? 'إلغاء التثبيت' : 'تثبيت');
        pin.type = 'button';
        pin.setAttribute('aria-label', conversation.pinned ? 'إلغاء تثبيت المحادثة' : 'تثبيت المحادثة');
        pin.addEventListener('click', () => {
          conversation.pinned = !conversation.pinned;
          persist(); renderHistory();
        });
        const remove = create('button', 'ai-history-action delete', 'حذف');
        remove.type = 'button';
        remove.addEventListener('click', () => {
          conversations = conversations.filter(c => c.id !== conversation.id);
          if (activeConversationId === conversation.id) activeConversationId = conversations[0]?.id || null;
          persist(); renderChat(); renderHistory();
        });
        actions.append(pin, remove);
        item.append(open, actions);
        list.append(item);
      });
    }

    function splitAssistantReplyIntoLines(message, maxWidth, font) {
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d');
      if (context) context.font = font;
      const measure = (value) => context ? context.measureText(value).width : Array.from(value).length * 8;
      const output = [];
      const paragraphs = String(message).replace(/\r\n?/g, '\n').split('\n');

      paragraphs.forEach((paragraph, paragraphIndex) => {
        if (!paragraph) {
          output.push('\u00a0');
        } else {
          const words = paragraph.trim().split(/\s+/).filter(Boolean);
          let line = '';
          words.forEach((word) => {
            const candidate = line ? `${line} ${word}` : word;
            if (line && measure(candidate) > maxWidth) {
              output.push(line);
              line = '';
            }
            if (!line && measure(word) > maxWidth) {
              let fragment = '';
              Array.from(word).forEach((character) => {
                if (fragment && measure(fragment + character) > maxWidth) {
                  output.push(fragment);
                  fragment = character;
                } else {
                  fragment += character;
                }
              });
              line = fragment;
            } else {
              line = line ? `${line} ${word}` : word;
            }
          });
          if (line) output.push(line);
        }
      });
      return output.length ? output : ['\u00a0'];
    }

    async function revealAssistantReplyByLine(bubble, message) {
      const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (reduceMotion || !bubble || !chat) {
        if (bubble) bubble.textContent = message;
        return;
      }

      const shouldFollow = chatNearEnd();
      const style = getComputedStyle(bubble);
      const font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const maxWidth = Math.max(120, Math.min(590, chat.clientWidth * 0.86 - 30));
      const lines = splitAssistantReplyIntoLines(message, maxWidth, font);
      const cursor = create('span', 'ai-line-cursor');
      cursor.setAttribute('aria-hidden', 'true');
      bubble.setAttribute('aria-label', message);
      bubble.classList.add('is-streaming');

      for (let index = 0; index < lines.length; index += 1) {
        if (!bubble.isConnected || state.activeView !== 'assistant' || document.hidden) {
          bubble.textContent = message;
          bubble.classList.remove('is-streaming');
          return;
        }
        const line = create('span', 'ai-reveal-line', lines[index]);
        line.append(cursor);
        bubble.append(line);
        const delay = lines.length > 24 ? 65 : lines.length > 12 ? 78 : 96;
        await new Promise((resolve) => setTimeout(resolve, delay));
      }

      await new Promise((resolve) => setTimeout(resolve, 190));
      cursor.remove();
      bubble.classList.remove('is-streaming');
      bubble.setAttribute('aria-label', message);
      scrollChat(shouldFollow);
    }

    function appendMessage(role, message, timestamp = Date.now(), options = {}) {
      const conversation = ensureConversation();
      const entry = { role, text: String(message), timestamp };
      conversation.messages.push(entry);
      conversation.updatedAt = timestamp;
      if (role === 'user' && conversation.messages.filter(m => m.role === 'user').length === 1) {
        conversation.title = String(message).trim().replace(/\s+/g, ' ').slice(0, 48) || 'محادثة جديدة';
      }
      persist();
      const emptyState = chat?.querySelector('.ai-chat-empty');
      if (emptyState) emptyState.remove();
      const row = create('div', `ai-message-row ${role === 'user' ? 'from-user' : 'from-assistant'}`);
      const bubble = create('div', `ai-message ${role === 'user' ? 'user-message' : 'assistant-message'}`);
      row.append(bubble);
      const followOutput = role === 'user' ? true : chatNearEnd();
      chat?.append(row);
      scrollChat(followOutput);
      renderHistory();
      if (role === 'assistant' && options.animate === true) {
        return revealAssistantReplyByLine(bubble, entry.text);
      }
      bubble.textContent = entry.text;
      return entry;
    }

    function showThinking() {
      const row = create('div', 'ai-message-row from-assistant ai-thinking-row');
      row.id = 'ai-thinking';
      const bubble = create('div', 'ai-message assistant-message ai-thinking');
      bubble.append(create('span', '', 'جارٍ التفكير'));
      const dots = create('span', 'thinking-dots');
      dots.setAttribute('aria-hidden', 'true');
      dots.append(create('i'), create('i'), create('i'));
      bubble.append(dots);
      row.append(bubble);
      const followOutput = chatNearEnd();
      chat?.append(row);
      scrollChat(followOutput);
    }

    function checkRateLimit() {
      const now = Date.now();
      let blockedUntil = Number(safeRead(BLOCK_KEY, 0)) || 0;
      if (blockedUntil > now) return false;
      if (blockedUntil) { try { localStorage.removeItem(BLOCK_KEY); } catch {} }
      let stamps = safeRead(RATE_KEY, []);
      if (!Array.isArray(stamps)) stamps = [];
      stamps = stamps.filter(t => Number.isFinite(Number(t)) && now - Number(t) < WINDOW_MS && now >= Number(t));
      if (stamps.length >= MAX_MESSAGES) {
        try { localStorage.setItem(BLOCK_KEY, String(now + BLOCK_MS)); } catch {}
        try { localStorage.setItem(RATE_KEY, JSON.stringify(stamps)); } catch {}
        return false;
      }
      stamps.push(now);
      try { localStorage.setItem(RATE_KEY, JSON.stringify(stamps)); } catch {}
      return true;
    }

    async function sendQuestion(rawQuestion) {
      const question = String(rawQuestion || '').trim();
      if (!question || sending) return;
      showView('assistant');
      ensureConversation();
      appendMessage('user', question);
      if (input) input.value = '';
      if (homeInput) homeInput.value = '';
      if (!checkRateLimit()) {
        setAssistantVisualState('error', 2200);
        assistantSound('error');
        appendMessage('assistant', 'تم إيقاف الإرسال مؤقتاً لمدة 15 دقيقة بسبب إرسال عدد كبير من الطلبات المتتالية. يمكنك المحاولة مرة أخرى بعد انتهاء المدة.');
        return;
      }
      if (navigator.onLine === false) {
        setAssistantVisualState('error', 2200);
        assistantSound('error');
        appendMessage('assistant', 'لا يوجد اتصال بالإنترنت حالياً. يمكنك تصفح مواعيد المياه والصيدليات والأرقام المحفوظة في التطبيق.');
        return;
      }

      sending = true;
      if (submit) submit.disabled = true;
      setAssistantVisualState('thinking');
      assistantSound('thinking');
      showThinking();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), CFG.FETCH_TIMEOUT_MS);
      try {
        const conversation = activeConversation();
        const recentMessages = conversation.messages.slice(-4);
        const contents = recentMessages.map((message, index) => {
          const content = { role: message.role === 'assistant' ? 'model' : 'user', parts: [{ text: message.text }] };
          if (index === recentMessages.length - 1 && message.role === 'user') {
            content.parts[0].text = 'بيانات التطبيق الحالية:\n' + buildAIContext() + '\n\n' + message.text;
          }
          return content;
        });
        const payload = {
          systemInstruction: {
            parts: [{
              text: 'أنت المساعد الذكي الودود لتطبيق "خدمات جيرود" للمطور هيثم البوشي. تحدث بأسلوب دافئ، طبيعي، وواضح. قواعدك: 1. إذا ألقى المستخدم التحية فقط (مثل مرحبا أو السلام عليكم)، ردّ التحية بلطف واسأله كيف يمكنك مساعدته اليوم في خدمات جيرود دون سرد البيانات. 2. أجب فقط على قدر سؤال المستخدم وبشكل مباشر ومختصر، معتمداً بدقة على البيانات المرفقة عند السؤال عن المياه أو الصيدليات أو الأرقام أو التنبيهات. 3. إذا سُئلت عن مطوّرك، اذكر بفخر أنه المطور هيثم البوشي. 4. تجنب استخدام الرموز التعبيرية والنجوم (**) في النص.'
            }]
          },
          contents
        };
        const res = await fetch(['https://', 'ai-proxy-pi-three.', 'vercel', '.app/api/chat'].join(''), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: controller.signal
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const json = await res.json();
        const reply = json?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!reply || !String(reply).trim()) throw new Error('empty');
        $('ai-thinking')?.remove();
        setAssistantVisualState('writing');
        assistantSound('writing');
        await appendMessage('assistant', String(reply).trim(), Date.now(), { animate: true });
        setAssistantVisualState('complete', 1800);
        assistantSound('complete');
      } catch (err) {
        $('ai-thinking')?.remove();
        setAssistantVisualState('error', 2200);
        assistantSound('error');
        appendMessage('assistant', err && err.name === 'AbortError'
          ? 'استغرق الرد وقتاً أطول من المعتاد. يرجى التحقق من الاتصال والمحاولة مرة أخرى.'
          : 'تعذر الحصول على إجابة حالياً. يرجى المحاولة مرة أخرى بعد قليل.');
      } finally {
        clearTimeout(timer);
        $('ai-thinking')?.remove();
        sending = false;
        if (submit) submit.disabled = false;
      }
    }

    [input, homeInput].filter(Boolean).forEach((field) => {
      field.addEventListener('focus', () => {
        if (!sending) setAssistantVisualState('listening');
      });
      field.addEventListener('input', () => {
        if (!sending) setAssistantVisualState(field.value.trim() ? 'listening' : 'idle');
      });
      field.addEventListener('blur', () => {
        if (!sending) setAssistantVisualState('idle');
      });
    });

    form?.addEventListener('submit', event => {
      event.preventDefault();
      const value = input.value;
      input.value = '';
      sendQuestion(value);
    });
    homeForm?.addEventListener('submit', event => {
      event.preventDefault();
      const value = homeInput.value;
      homeInput.value = '';
      sendQuestion(value);
    });
    homeOpenButton?.addEventListener('click', () => {
      showView('assistant');
      if (!activeConversation()) createConversation();
      renderChat();
      setAssistantVisualState('idle');
    });
    $('ai-new-chat')?.addEventListener('click', () => { createConversation(); closeHistory(); });
    $('ai-history-toggle')?.addEventListener('click', openHistory);
    $('ai-history-close')?.addEventListener('click', closeHistory);
    document.querySelectorAll('[data-close-history]').forEach(button => button.addEventListener('click', closeHistory));
    document.addEventListener('keydown', event => { if (event.key === 'Escape') closeHistory(); });

    if (conversations.length) {
      const latest = [...conversations].sort((a, b) => b.updatedAt - a.updatedAt)[0];
      activeConversationId = latest.id;
    }
    renderChat();
    renderHistory();
  }

  let audioCtx = null;
  let lastMoveSound = 0;
  let soundPreference = 'on';
  let assistantStatusTimer = 0;
  const activeOscillators = new Set();

  function storedSoundsEnabled() {
    try { return localStorage.getItem('jeroud-sound') !== 'off'; }
    catch { return soundPreference !== 'off'; }
  }

  function soundAllowed() {
    return storedSoundsEnabled();
  }

  function tone(from, to, duration, volume) {
    const t = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + duration);
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(gain).connect(audioCtx.destination);
    activeOscillators.add(osc);
    osc.onended = () => {
      activeOscillators.delete(osc);
      try { osc.disconnect(); gain.disconnect(); } catch {}
    };
    osc.start(t);
    osc.stop(t + duration);
  }

  function stopAllTones() {
    activeOscillators.forEach((osc) => {
      try { osc.stop(); } catch {}
    });
    activeOscillators.clear();
  }

  function resumeAudioFromGesture() {
    if (!storedSoundsEnabled()) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      audioCtx = audioCtx || new Ctx();
      if (audioCtx.state !== 'running') audioCtx.resume().catch(() => {});
    } catch {}
  }

  function clickSound() {
    if (!soundAllowed()) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      audioCtx = audioCtx || new Ctx();
      if (audioCtx.state !== 'running') audioCtx.resume().catch(() => {});
      tone(880, 620, 0.06, 0.035);
    } catch {}
  }

  function assistantSound(kind) {
    if (!storedSoundsEnabled()) return;
    const cues = {
      thinking: [590, 760, 0.11, 0.018],
      writing: [640, 790, 0.09, 0.014],
      complete: [760, 990, 0.13, 0.022],
      error: [520, 300, 0.16, 0.02],
      dragStart: [510, 690, 0.075, 0.013],
      dragSlow: [390, 470, 0.12, 0.009],
      dragMedium: [520, 760, 0.09, 0.012],
      dragFast: [740, 980, 0.065, 0.012],
      dizzy: [620, 280, 0.22, 0.014],
      recover: [360, 720, 0.18, 0.014],
      pet: [520, 820, 0.16, 0.012],
      dragEnd: [700, 900, 0.095, 0.016]
    };
    const cue = cues[kind];
    if (!cue) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      audioCtx = audioCtx || new Ctx();
      const play = () => {
        if (!storedSoundsEnabled() || !audioCtx || audioCtx.state !== 'running') return;
        try { tone(...cue); } catch {}
      };
      if (audioCtx.state === 'running') play();
      else audioCtx.resume().then(play).catch(() => {});
    } catch {}
  }

  function setAssistantVisualState(status, resetAfter = 0) {
    clearTimeout(assistantStatusTimer);
    const labels = {
      idle: 'خدمات جيرود بين يديك',
      listening: 'أستمع إلى سؤالك…',
      thinking: 'أفكر في الإجابة…',
      writing: 'أكتب الإجابة…',
      complete: 'اكتملت الإجابة',
      error: 'تعذر إكمال الطلب'
    };
    const expressions = { idle: 'normal', listening: 'attentive', thinking: 'focus', writing: 'focus', complete: 'happy', error: 'surprised' };
    document.querySelectorAll('#ai-fab, .assistant-title-icon').forEach((el) => {
      el.dataset.state = status;
      el.dataset.expression = expressions[status] || 'normal';
    });
    const subtitle = document.querySelector('.assistant-title-wrap p');
    if (subtitle) subtitle.textContent = labels[status] || labels.idle;
    if (resetAfter > 0) {
      assistantStatusTimer = setTimeout(() => setAssistantVisualState('idle'), resetAfter);
    }
  }

  function moveSound() {
    if (!audioCtx || audioCtx.state !== 'running' || !soundAllowed()) return;
    if (state.activeView === 'assistant' || Date.now() - lastMoveSound < 30000) return;
    lastMoveSound = Date.now();
    try { tone(420, 640, 0.18, 0.018); } catch {}
  }

  function setupSounds() {
    const select = $('sound-select');
    if (select) {
      try { soundPreference = localStorage.getItem('jeroud-sound') === 'off' ? 'off' : 'on'; }
      catch { soundPreference = 'on'; }
      select.value = soundPreference;
      select.addEventListener('change', () => {
        soundPreference = select.value === 'off' ? 'off' : 'on';
        try { localStorage.setItem('jeroud-sound', soundPreference); } catch {}
        if (soundPreference === 'off') {
          stopAllTones();
          if (audioCtx && audioCtx.state !== 'closed') audioCtx.suspend().catch(() => {});
        }
      });
    }
    document.addEventListener('click', (e) => {
      const fab = e.target.closest('#ai-fab');
      if (fab || e.target.closest('.assistant-bot')) return;
      if (e.target.closest('button, .call-button, .small-link, .quick-contacts a, .panel-heading a')) clickSound();
    }, true);
  }

  function setupAssistantFab() {
    const fab = $('ai-fab');
    if (!fab) return;
    const SIZE = 56;
    const EDGE = 12;
    const GAP = 12;
    const DWELL_MIN = 8000;
    const DWELL_SPAN = 2000;
    const ANCHORS = ['bl', 'ml', 'br'];
    const POSITION_KEY = 'jeroud-ai-fab-position-v1';
    const DRAG_THRESHOLD = 6;
    const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const CONTROL_SEL = '.bottom-nav, .app-header button, .app-header a, .call-button, .small-link, .share-link, .primary-button, .secondary-button, .chip, .quick-contacts a, .panel-heading a, .field, select, .update-banner:not([hidden]), .live-bar:not([hidden]), .nb-sheet';
    const TEXT_SEL = 'main h2, main h3, main h4, main p, .big-time, .live-place, .live-kind, .brand h1, .neighborhood-banner span, .neighborhood-banner strong, .status-bar, .ai-answer, .pharmacy-time-range span, .live-badge, .next-badge, .alert-badge, .live-item-head strong, .empty-state';
    let index = 0;
    let current = null;
    let frozen = false;
    let userPinned = false;
    let timer = 0;
    let resumeTimer = 0;
    let scrollTimer = 0;
    let resizeTimer = 0;
    let dragPointerId = null;
    let dragOrigin = null;
    let dragMoved = false;
    let suppressNextClick = false;
    let lastPointerSample = null;
    let lastGestureCue = 0;
    let dizzyUntil = 0;

    const navTop = () => {
      const nav = document.querySelector('.bottom-nav');
      const rect = nav?.getBoundingClientRect();
      return rect && rect.height > 0 ? rect.top : window.innerHeight;
    };

    const bounds = () => ({
      maxX: Math.max(EDGE, document.documentElement.clientWidth - SIZE - EDGE),
      maxY: Math.max(EDGE, navTop() - GAP - SIZE)
    });

    const clampPoint = (pt) => {
      const limit = bounds();
      return {
        x: Math.round(Math.max(EDGE, Math.min(Number(pt?.x) || EDGE, limit.maxX))),
        y: Math.round(Math.max(EDGE, Math.min(Number(pt?.y) || EDGE, limit.maxY)))
      };
    };

    const anchorPoint = (name) => {
      const w = document.documentElement.clientWidth;
      const h = window.innerHeight;
      const bottomY = Math.round(navTop() - GAP - SIZE);
      if (name === 'ml') {
        const mid = Math.round((h - SIZE) / 2);
        return clampPoint({ x: EDGE, y: Math.max(EDGE, Math.min(mid, bottomY - SIZE - GAP)) });
      }
      if (name === 'br') return clampPoint({ x: w - SIZE - EDGE, y: bottomY });
      return clampPoint({ x: EDGE, y: bottomY });
    };

    const protectedRects = () => {
      const list = [];
      document.querySelectorAll(CONTROL_SEL).forEach((el) => {
        if (el === fab || fab.contains(el)) return;
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) list.push(r);
      });
      const range = document.createRange();
      document.querySelectorAll(TEXT_SEL).forEach((el) => {
        try { range.selectNodeContents(el); } catch { return; }
        Array.from(range.getClientRects()).forEach((r) => {
          if (r.width > 0 && r.height > 0) list.push(r);
        });
      });
      return list;
    };

    const isBlocked = (pt, rects) => {
      const pad = 8;
      const L = pt.x - pad, T = pt.y - pad, R = pt.x + SIZE + pad, B = pt.y + SIZE + pad;
      return rects.some((r) => r.left < R && r.right > L && r.top < B && r.bottom > T);
    };

    const findSafePoint = (preferred, rects) => {
      const base = clampPoint(preferred);
      if (!isBlocked(base, rects)) return base;
      const limit = bounds();
      const step = 18;
      let best = null;
      let bestDistance = Infinity;
      for (let y = EDGE; y <= limit.maxY; y += step) {
        for (let x = EDGE; x <= limit.maxX; x += step) {
          const candidate = clampPoint({ x, y });
          const distance = (candidate.x - base.x) ** 2 + (candidate.y - base.y) ** 2;
          if (distance >= bestDistance || isBlocked(candidate, rects)) continue;
          best = candidate;
          bestDistance = distance;
        }
      }
      return best;
    };

    const pickAnchor = (start, rects) => {
      for (let step = 0; step < ANCHORS.length; step++) {
        const i = (start + step) % ANCHORS.length;
        const pt = anchorPoint(ANCHORS[i]);
        if (!isBlocked(pt, rects)) return { i, pt };
      }
      return null;
    };

    const persistPosition = (pt) => {
      try { localStorage.setItem(POSITION_KEY, JSON.stringify({ x: pt.x, y: pt.y, pinned: true })); } catch {}
    };

    const readPosition = () => {
      try {
        const saved = JSON.parse(localStorage.getItem(POSITION_KEY) || 'null');
        if (saved && saved.pinned === true && Number.isFinite(Number(saved.x)) && Number.isFinite(Number(saved.y))) {
          return { x: Number(saved.x), y: Number(saved.y) };
        }
      } catch {}
      return null;
    };

    const place = (pt, animate) => {
      if (!animate) fab.style.transition = 'none';
      fab.style.setProperty('--fab-x', `${pt.x}px`);
      fab.style.setProperty('--fab-y', `${pt.y}px`);
      current = pt;
      if (!animate) {
        void fab.offsetWidth;
        fab.style.transition = '';
      }
    };

    const reposition = (animate) => {
      if (frozen && !userPinned) return;
      const rects = protectedRects();
      if (userPinned && current) {
        const next = findSafePoint(current, rects) || pickAnchor(index, rects)?.pt || clampPoint(current);
        fab.classList.remove('is-away');
        if (next.x !== current.x || next.y !== current.y) place(next, animate);
        persistPosition(next);
        return;
      }
      const next = pickAnchor(index, rects);
      if (!next) { fab.classList.add('is-away'); return; }
      fab.classList.remove('is-away');
      if (!current || next.i !== index || next.pt.x !== current.x || next.pt.y !== current.y) {
        index = next.i;
        place(next.pt, animate);
      }
    };

    const schedule = (delay) => {
      clearTimeout(timer);
      if (reduceMotion.matches || userPinned) return;
      timer = setTimeout(advance, delay ?? DWELL_MIN + Math.random() * DWELL_SPAN);
    };

    function advance() {
      if (frozen || userPinned || document.hidden) return;
      const ae = document.activeElement;
      if (ae && /^(input|select|textarea)$/i.test(ae.tagName)) { schedule(3000); return; }
      const next = pickAnchor(index + 1, protectedRects());
      if (!next) {
        fab.classList.add('is-away');
      } else {
        fab.classList.remove('is-away');
        index = next.i;
        place(next.pt, true);
        moveSound();
      }
      schedule();
    }

    const freeze = () => {
      clearTimeout(resumeTimer);
      clearTimeout(timer);
      if (frozen) return;
      frozen = true;
      const rect = fab.getBoundingClientRect();
      const x = Math.round(rect.left);
      const y = Math.round(rect.top);
      fab.style.transition = 'none';
      fab.style.setProperty('--fab-x', `${x}px`);
      fab.style.setProperty('--fab-y', `${y}px`);
      void fab.offsetWidth;
      fab.style.transition = '';
      current = { x, y };
    };

    const release = (delay) => {
      clearTimeout(resumeTimer);
      resumeTimer = setTimeout(() => {
        frozen = false;
        reposition(true);
        schedule();
      }, delay);
    };

    const openAssistant = () => {
      showView('assistant');
    };

    fab.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'mouse' && dragPointerId === null) freeze();
    });
    fab.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'mouse' && dragPointerId === null) release(1200);
    });
    fab.addEventListener('focus', freeze);
    fab.addEventListener('blur', () => release(1200));

    fab.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
      resumeAudioFromGesture();
      dragPointerId = e.pointerId;
      dragMoved = false;
      freeze();
      const rect = fab.getBoundingClientRect();
      dragOrigin = { pointerX: e.clientX, pointerY: e.clientY, x: rect.left, y: rect.top };
      lastPointerSample = { x: e.clientX, y: e.clientY, time: performance.now() };
      fab.dataset.expression = 'attentive';
      try { fab.setPointerCapture(e.pointerId); } catch {}
    });

    fab.addEventListener('pointermove', (e) => {
      if (dragPointerId !== e.pointerId || !dragOrigin) return;
      const dx = e.clientX - dragOrigin.pointerX;
      const dy = e.clientY - dragOrigin.pointerY;
      const now = performance.now();
      let speed = 0;
      if (lastPointerSample) {
        const elapsed = Math.max(8, now - lastPointerSample.time);
        speed = Math.hypot(e.clientX - lastPointerSample.x, e.clientY - lastPointerSample.y) / elapsed * 1000;
      }
      lastPointerSample = { x: e.clientX, y: e.clientY, time: now };
      if (!dragMoved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      if (!dragMoved) assistantSound('dragStart');
      dragMoved = true;
      e.preventDefault();
      fab.classList.add('is-dragging');
      const next = clampPoint({ x: dragOrigin.x + dx, y: dragOrigin.y + dy });
      fab.style.setProperty('--fab-x', `${next.x}px`);
      fab.style.setProperty('--fab-y', `${next.y}px`);
      current = next;
      if (speed > 1050) {
        fab.dataset.expression = 'dizzy';
        dizzyUntil = now + 900;
        if (now - lastGestureCue > 520) { assistantSound('dizzy'); lastGestureCue = now; }
      } else if (speed > 520) {
        fab.dataset.expression = 'excited';
        if (now - lastGestureCue > 230) { assistantSound('dragFast'); lastGestureCue = now; }
      } else if (speed > 180) {
        fab.dataset.expression = 'happy';
        if (now - lastGestureCue > 420) { assistantSound('dragMedium'); lastGestureCue = now; }
      } else {
        fab.dataset.expression = 'attentive';
        if (now - lastGestureCue > 900) { assistantSound('dragSlow'); lastGestureCue = now; }
      }
    });

    const finishPointer = (e) => {
      if (dragPointerId !== e.pointerId) return;
      const moved = dragMoved;
      dragPointerId = null;
      dragOrigin = null;
      if (moved) {
        const rects = protectedRects();
        const safe = findSafePoint(current || { x: EDGE, y: EDGE }, rects);
        const fallback = safe || pickAnchor(index, rects)?.pt || clampPoint(current || { x: EDGE, y: EDGE });
        userPinned = true;
        frozen = false;
        fab.classList.remove('is-dragging', 'is-away');
        fab.classList.add('is-snapping');
        place(fallback, true);
        persistPosition(fallback);
        assistantSound(Date.now() < dizzyUntil ? 'recover' : 'dragEnd');
        fab.dataset.expression = Date.now() < dizzyUntil ? 'dizzy' : 'happy';
        setTimeout(() => { if (fab.isConnected) fab.dataset.expression = 'normal'; }, 900);
        suppressNextClick = true;
        fab.dataset.dragged = 'true';
        setTimeout(() => {
          fab.classList.remove('is-snapping');
        }, 320);
        setTimeout(() => {
          suppressNextClick = false;
          delete fab.dataset.dragged;
        }, 700);
        clearTimeout(timer);
        try { fab.releasePointerCapture(e.pointerId); } catch {}
      } else {
        try { fab.releasePointerCapture(e.pointerId); } catch {}
      }
      dragMoved = false;
      lastPointerSample = null;
    };

    fab.addEventListener('pointerup', finishPointer);
    fab.addEventListener('pointercancel', finishPointer);
    fab.addEventListener('click', (e) => {
      if (suppressNextClick || fab.dataset.dragged === 'true') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        return;
      }
      freeze();
      clickSound();
      fab.dataset.expression = 'happy';
      openAssistant();
      release(15000);
    });

    window.addEventListener('scroll', () => {
      fab.classList.add('is-scrolling');
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => {
        fab.classList.remove('is-scrolling');
        reposition(true);
      }, 180);
    }, { passive: true });

    const onLayoutChange = () => {
      const ae = document.activeElement;
      if (ae && /^(input|select|textarea)$/i.test(ae.tagName) && !userPinned) return;
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => reposition(false), 150);
    };
    window.addEventListener('resize', onLayoutChange);
    window.visualViewport?.addEventListener('resize', onLayoutChange);
    if ('ResizeObserver' in window && $('main')) new ResizeObserver(() => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => reposition(true), 200);
    }).observe($('main'));

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) clearTimeout(timer);
      else if (!frozen) schedule();
    });

    const savedPosition = readPosition();
    if (savedPosition) {
      userPinned = true;
      const savedSafe = findSafePoint(clampPoint(savedPosition), protectedRects());
      if (savedSafe) {
        place(savedSafe, false);
        persistPosition(savedSafe);
      } else {
        const fallback = pickAnchor(index, protectedRects())?.pt || clampPoint(savedPosition);
        place(fallback, false);
        persistPosition(fallback);
      }
    } else {
      reposition(false);
    }
    requestAnimationFrame(() => fab.classList.add('is-ready'));
    schedule();
  }


  function setupAssistantPersona() {
    const avatar = document.querySelector('.assistant-bot');
    const fab = $('ai-fab');
    if (!avatar) return;
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let idleTimer = 0;
    let resetTimer = 0;
    let lastTouch = Date.now();
    const setMood = (mood, duration = 1800) => {
      avatar.dataset.expression = mood;
      clearTimeout(resetTimer);
      if (duration) resetTimer = setTimeout(() => {
        if (!document.hidden && state.activeView === 'assistant') avatar.dataset.expression = 'normal';
      }, duration);
    };
    const pet = () => {
      lastTouch = Date.now();
      setMood('love', 1900);
      if (soundAllowed()) assistantSound('pet');
    };
    avatar.addEventListener('pointerdown', () => pet(), { passive: true });
    const idle = () => {
      clearTimeout(idleTimer);
      if (document.hidden || reduceMotion || state.activeView !== 'assistant') return;
      const elapsed = Date.now() - lastTouch;
      if (elapsed > 60000) {
        const hour = new Date().getHours();
        const isNight = hour >= 22 || hour < 7;
        const moods = isNight ? ['sleepy', 'sleepy', 'curious'] : ['curious', 'bored', 'stretch'];
        const mood = moods[Math.floor(Math.random() * moods.length)];
        setMood(mood, 2600);
      } else if (elapsed > 18000) {
        setMood('curious', 1800);
      }
      idleTimer = setTimeout(idle, 16000 + Math.random() * 9000);
    };
    document.addEventListener('visibilitychange', () => {
      clearTimeout(idleTimer);
      if (!document.hidden && state.activeView === 'assistant') { lastTouch = Date.now(); idleTimer = setTimeout(idle, 12000); }
    });
    const view = $('assistant-view');
    if (view && 'MutationObserver' in window) {
      const viewObserver = new MutationObserver(() => {
        clearTimeout(idleTimer);
        if (view.classList.contains('active') && !document.hidden) {
          lastTouch = Date.now();
          idleTimer = setTimeout(idle, 12000);
        }
      });
      viewObserver.observe(view, { attributes: true, attributeFilter: ['class'] });
    }
    const observer = new MutationObserver(() => {
      if (state.activeView === 'assistant' && !document.hidden) {
        lastTouch = Date.now();
        if (avatar.dataset.state === 'complete') setMood('happy', 1600);
      }
    });
    const chat = $('ai-chat-area');
    if (chat) observer.observe(chat, { childList: true });
    idleTimer = setTimeout(idle, 16000);
  }

  async function init() {
    setupEvents();
    setupTheme();
    setupFontSize();
    setupInstall();
    setupServiceWorker();
    setupAIAssistant();
    setupAssistantFab();
    setupSounds();
    setupAssistantPersona();

    let hasCached = false;
    try {
      const cached = localStorage.getItem(CFG.CACHE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed?.data) {
          state.lastRefresh = parsed.savedAt;
          validateAndApply(parsed.data, 'LocalStorage (Instant Cache)');
          logTelemetry('LocalStorage (Instant Cache)', parsed.data);
          hasCached = true;
        }
      }
    } catch {}

    if (!hasCached) {
      renderAll();
    }

    await refresh({ silent: hasCached });
    const repaintTimeBased = () => {
      renderLivePharmacyBar();
      renderPharmacies();
      renderHomePharmacies();
    };
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        repaintTimeBased();
        if (navigator.onLine !== false) refresh({ silent: true });
      }
    });
    window.addEventListener('focus', () => {
      if (!document.hidden && navigator.onLine !== false) refresh({ silent: true });
    });
    setInterval(repaintTimeBased, 60000);

    // Near-live Sheets sync: re-fetch every published tab without requiring a manual reload.
    // The existing refresh lock prevents overlapping requests.
    setInterval(() => {
      if (!document.hidden && navigator.onLine !== false) refresh({ silent: true });
    }, 15000);
  }

  init().catch(() => {
    if ($('status-bar')) {
      $('status-bar').textContent = 'حدث خطأ أثناء تشغيل التطبيق. حاول تحديث الصفحة.';
    }
  });
})();

(() => {
  'use strict';

  const jyr_ui_injectStyles = () => {
    if (document.getElementById('jyr_ui_styles')) return;
    const style = document.createElement('style');
    style.id = 'jyr_ui_styles';
    style.textContent = `
      .ad-slot, .ad-card, .ad-placeholder, #home-ad, #home-inline-ad, #water-ad, #pharmacy-ad, #footer-ad, [data-subview="ads"], #ads-subview {
        display: none !important;
        visibility: hidden !important;
      }
      .jyr_ui_overlay {
        position: fixed;
        inset: 0;
        z-index: 99999;
        background: rgba(15, 28, 21, 0.62);
        backdrop-filter: blur(8px);
        -webkit-backdrop-filter: blur(8px);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 16px;
        animation: jyr_ui_fadeIn 0.25s ease;
      }
      .jyr_ui_modal {
        background: var(--surface, #ffffff);
        color: var(--text, #163024);
        border: 1px solid var(--line, rgba(24, 78, 50, 0.14));
        border-radius: 24px;
        width: 100%;
        max-width: 410px;
        padding: 24px;
        box-shadow: 0 24px 60px rgba(0, 0, 0, 0.28);
        direction: rtl;
        text-align: right;
      }
      .jyr_ui_modal_header {
        display: flex;
        align-items: center;
        gap: 12px;
        margin-bottom: 12px;
      }
      .jyr_ui_modal_icon {
        width: 42px;
        height: 42px;
        border-radius: 14px;
        background: rgba(22, 163, 106, 0.12);
        color: var(--primary, #16a36a);
        display: grid;
        place-items: center;
        flex-shrink: 0;
      }
      .jyr_ui_modal h2 {
        margin: 0;
        font-size: 18.5px;
        font-weight: 750;
        line-height: 1.4;
      }
      .jyr_ui_modal p {
        margin: 0 0 16px;
        font-size: 14px;
        line-height: 1.65;
        color: var(--muted, #5b7366);
      }
      .jyr_ui_select {
        width: 100%;
        min-height: 48px;
        border: 1.5px solid var(--line, rgba(24, 78, 50, 0.2));
        background: var(--bg, #eef7f1);
        color: var(--text, #163024);
        border-radius: 14px;
        padding: 10px 14px;
        font-size: 15px;
        font-weight: 600;
        margin-bottom: 18px;
        outline: none;
      }
      .jyr_ui_select:focus {
        border-color: var(--primary, #16a36a);
      }
      .jyr_ui_steps {
        background: var(--bg, #eef7f1);
        border: 1px solid var(--line, rgba(24, 78, 50, 0.12));
        border-radius: 16px;
        padding: 14px 16px;
        margin-bottom: 18px;
        font-size: 13.5px;
        line-height: 1.7;
      }
      .jyr_ui_steps_title {
        font-weight: 700;
        color: var(--text, #163024);
        margin-bottom: 6px;
        display: block;
      }
      .jyr_ui_steps ol {
        margin: 0;
        padding-right: 18px;
        color: var(--muted, #5b7366);
      }
      .jyr_ui_actions {
        display: grid;
        gap: 10px;
      }
      .jyr_ui_btn_primary {
        min-height: 46px;
        border: none;
        border-radius: 14px;
        background: linear-gradient(135deg, #19b374, #128c5a);
        color: #ffffff;
        font-size: 14.5px;
        font-weight: 700;
        cursor: pointer;
        box-shadow: 0 8px 20px rgba(22, 163, 106, 0.26);
      }
      .jyr_ui_btn_secondary {
        min-height: 44px;
        border: 1px solid var(--line, rgba(24, 78, 50, 0.18));
        border-radius: 14px;
        background: transparent;
        color: var(--muted, #5b7366);
        font-size: 14px;
        font-weight: 600;
        cursor: pointer;
      }
      @keyframes jyr_ui_fadeIn {
        from { opacity: 0; transform: scale(0.97); }
        to { opacity: 1; transform: scale(1); }
      }
    `;
    document.head.appendChild(style);
  };

  const jyr_ui_initOnboarding = () => {
    jyr_ui_injectStyles();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', jyr_ui_initOnboarding);
  } else {
    jyr_ui_initOnboarding();
  }
})();
