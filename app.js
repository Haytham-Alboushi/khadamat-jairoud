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
    return `المياه تصل يوم ${pick('weekday')} ${pick('day')} ${pick('month')} الساعة ${Number(c('hour')) || 12}:${c('minute').padStart(2, '0')} ${period}`;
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
    if ($('welcome-message'))
      $('welcome-message').textContent = text(s.welcome_message, 'أخبار وخدمات أهل جيرود، أولاً بأول');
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

    const { r, epoch } = future[0];
    container.append(create('div', 'big-time', fmtWaterSentence(epoch)), create('p', 'water-date', fmtRelative(epoch)));
    if (text(r.note)) container.append(create('p', 'muted', text(r.note)));
    const share = create('a', 'small-link share-link', 'مشاركة واتساب');
    share.href = `https://wa.me/?text=${encodeURIComponent(`موعد المياه في حي ${target}: ${fmtRelative(epoch)}، ${fmtDate(epoch)}. خدمات جيرود\n${SITE_URL}`)}`;
    share.target = '_blank'; share.rel = 'noopener noreferrer';
    container.append(share);

    const updated = safeDate(r.updated_at);
    if (updated) {
      const updatedEpoch = damascusDateToEpoch(updated);
      const age = Date.now() - updatedEpoch;
      const limit = Math.max(1, Number(state.settings.water_stale_hours) || 24) * 3600000;
      if (age > limit) {
        container.append(
          create('p', 'warning', 'قد يكون موعد المياه قد تغيّر، يرجى التأكد من آخر تحديث.')
        );
      }
      container.append(create('p', 'last-updated', `آخر تحديث: ${fmtDate(updatedEpoch)}`));
    } else {
      container.append(create('p', 'warning', 'وقت تحديث البيانات غير مسجل.'));
    }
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
    if (badge) {
      const text2 = badge === 'now' ? 'مناوبة الآن' : `المناوبة القادمة · تبدأ الساعة ${human.start}`;
      card.append(create('span', badge === 'now' ? 'live-badge' : 'next-badge', text2));
    }
    const actions = create('div', 'item-actions');
    const tel = phoneURL(r.phone);
    if (tel) { const a = create('a', 'call-button', 'اتصال'); a.href = tel; actions.append(a); }
    const map = mapURL(r);
    if (map) {
      const a = create('a', 'small-link', 'الموقع');
      a.href = map; a.target = '_blank'; a.rel = 'noopener noreferrer'; actions.append(a);
    }
    const share = create('button', 'small-link share-link', 'مشاركة');
    share.type = 'button';
    share.addEventListener('click', () => sharePharmacyText(r));
    actions.append(share);
    if (actions.childElementCount) card.append(actions);
    return card;
  }

  async function sharePharmacyText(r) {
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
    lines.push('', 'خدمات جيرود', SITE_URL);
    const msg = lines.join('\n');
    const title = `${text(r.name)} - خدمات جيرود`;
    if (navigator.share) {
      try {
        await navigator.share({ title, text: msg });
        return;
      } catch (error) {
        if (error?.name === 'AbortError') return;
      }
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener');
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
    const items = pharmacySchedule();
    if (!items.length) { empty(list, 'لا توجد مناوبات مسجلة لليوم أو لغدٍ.'); return; }
    items.forEach(({ r, badge }) => list.append(pharmacyCard(r, badge)));
  }

  function renderHomePharmacies() {
    const host = $('home-pharmacies');
    if (!host) return;
    host.replaceChildren();
    const items = pharmacySchedule().slice(0, 3);
    if (!items.length) { empty(host, 'لا توجد صيدليات مناوبة مسجلة حالياً.'); return; }
    items.forEach(({ r, badge }) => host.append(pharmacyCard(r, badge)));
  }

  function renderLivePharmacyBar() {
    const bar = $('live-pharmacy-bar');
    if (!bar) return;
    const live = pharmacySchedule().filter((x) => x.badge === 'now');
    bar.replaceChildren();
    if (!live.length) { bar.hidden = true; return; }
    bar.append(create('h3', 'live-bar-title', 'الصيدليات المناوبة الآن'));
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
        const a = create('a', 'small-link', 'الموقع');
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
    let saved = 'normal';
    try { saved = localStorage.getItem('jeroud-font-size') || 'normal'; } catch {}
    if (!['normal', 'large', 'xlarge'].includes(saved)) saved = 'normal';
    document.documentElement.setAttribute('data-font-size', saved);
    if (!sel) return;
    sel.value = saved;
    sel.addEventListener('change', () => {
      const v = ['normal', 'large', 'xlarge'].includes(sel.value) ? sel.value : 'normal';
      try { localStorage.setItem('jeroud-font-size', v); } catch {}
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
    let deferredPrompt = null;
    const bannerBtn = $('install-banner-btn');
    const bannerHint = $('install-banner-hint');
    if (bannerBtn) {
      bannerBtn.hidden = false;
      bannerBtn.addEventListener('click', async () => {
        if (deferredPrompt) {
          const p = deferredPrompt;
          deferredPrompt = null;
          state.deferredInstall = null;
          try {
            await p.prompt();
            const choice = await p.userChoice;
            if (choice?.outcome === 'accepted') {
              localStorage.setItem('jeroud-installed', '1');
              bannerBtn.hidden = true;
            }
          } catch {}
          return;
        }
        if (bannerHint) {
          bannerHint.textContent = /iphone|ipad|ipod/i.test(navigator.userAgent)
            ? 'في Safari: اضغط زر المشاركة ثم اختر «إضافة إلى الشاشة الرئيسية».'
            : 'من قائمة المتصفح اختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».';
          bannerHint.hidden = false;
        }
      });
    }
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredPrompt = e;
      state.deferredInstall = e;
      if ($('install-accept')) $('install-accept').textContent = 'ثبّت التطبيق الآن بضغطة واحدة';
    });
    window.addEventListener('appinstalled', () => {
      deferredPrompt = null;
      state.deferredInstall = null;
      if (bannerBtn) bannerBtn.hidden = true;
      if (bannerHint) bannerHint.hidden = true;
      localStorage.setItem('jeroud-installed', '1');
      dialog.close();
      if ($('install-settings')) $('install-settings').textContent = 'تمت إضافة التطبيق';
    });
    $('install-accept')?.addEventListener('click', async () => {
      if (state.deferredInstall) {
        const prompt = state.deferredInstall;
        state.deferredInstall = null;
        dialog.close();
        await prompt.prompt();
        const result = await prompt.userChoice;
        if (result?.outcome === 'accepted') localStorage.setItem('jeroud-installed', '1');
        return;
      }
      const ua = navigator.userAgent;
      const steps = $('install-steps');
      if (!steps) return;
      steps.replaceChildren();
      let items = [];
      if (/iphone|ipad|ipod/i.test(ua)) {
        items = [
          'اضغط زر المشاركة في Safari.',
          'اختر «إضافة إلى الشاشة الرئيسية».',
          'اضغط «إضافة» للتأكيد.'
        ];
      } else if (/android/i.test(ua)) {
        items = [
          'افتح قائمة Chrome (⋮) أعلى المتصفح.',
          'اختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».',
          'اتبع رسالة التأكيد التي تظهر.'
        ];
      } else {
        items = [
          'افتح قائمة المتصفح (⋮) بجانب شريط العنوان.',
          'اختر «تثبيت خدمات جيرود» أو «Install app».',
          'أكد التثبيت في النافذة التي تظهر.'
        ];
      }
      items.forEach((t) => {
        const li = document.createElement('li');
        li.textContent = t;
        steps.append(li);
      });
      steps.hidden = false;
      if ($('install-copy')) {
        $('install-copy').textContent =
          'اتبع الخطوات التالية حسب نوع جهازك. إذا لم يظهر خيار التثبيت، جرّب Chrome أو حدّث الصفحة بعد قليل.';
      }
    });
    $('install-dismiss')?.addEventListener('click', () => dialog.close());
    $('install-settings')?.addEventListener('click', () => {
      if (!dialog.open) {
        if ($('install-steps')) $('install-steps').hidden = true;
        if ($('install-copy')) {
          $('install-copy').textContent = 'أضف التطبيق إلى الشاشة الرئيسية للوصول إليه بسرعة.';
        }
        dialog.showModal();
      }
    });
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

    $('emergency-search')?.addEventListener('input', () => renderEmergency($('emergency-list')));
    $('header-theme-toggle')?.addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
      const next = current === 'dark' ? 'light' : 'dark';
      localStorage.setItem('jeroud-theme', next);
      if ($('theme-select')) $('theme-select').value = next;
      applyTheme(next);
    });
    $('refresh-button')?.addEventListener('click', () => refresh({ silent: false }));
    $('clear-cache')?.addEventListener('click', () => {
      if (navigator.onLine === false) {
        setStatus('لا يوجد اتصال بالإنترنت، تم الإبقاء على البيانات المحفوظة.');
        return;
      }
      localStorage.removeItem(CFG.CACHE_KEY);
      state.data = {};
      setStatus('جارٍ تحديث وإصلاح البيانات…', true);
      refresh({ silent: false });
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
    lines.push(`الحي المختار حالياً للمستخدم: ${nl}`);

    lines.push('', 'مواعيد المياه القادمة لكل الأحياء:');
    const now = Date.now();
    const bestByNb = new Map();
    (state.data.Water || []).forEach((r) => {
      const nb = text(r.neighborhood);
      if (!nb || !text(r.next_time)) return;
      const parsed = safeDate(r.next_time);
      const epoch = parsed ? damascusDateToEpoch(parsed) : NaN;
      if (!Number.isFinite(epoch) || epoch <= now) return;
      const prev = bestByNb.get(nb);
      if (!prev || epoch < prev.epoch) bestByNb.set(nb, { r, epoch });
    });
    if (!bestByNb.size) {
      lines.push('- لا توجد مواعيد مياه قادمة مسجلة.');
    } else {
      bestByNb.forEach(({ r, epoch }, nb) => {
        const note = text(r.note) ? ` | ملاحظة: ${text(r.note)}` : '';
        lines.push(`- حي ${nb}: ${fmtWaterSentence(epoch)} (${fmtRelative(epoch)})${note}`);
      });
    }

    lines.push('', 'الصيدليات المناوبة اليوم وغداً:');
    const pharm = pharmacySchedule();
    if (!pharm.length) {
      lines.push('- لا توجد مناوبات مسجلة.');
    } else {
      pharm.forEach(({ r, badge }) => {
        const human = humanShiftTimes(r);
        const status = badge === 'now' ? 'مناوبة الآن' : 'مناوبة قادمة';
        const parts = [
          `${status}`,
          `الاسم: ${text(r.name)}`,
          `نوع المناوبة: ${SHIFT_LABELS[shiftKind(r)]}`,
          `تبدأ: ${human.start}`,
          `تنتهي: ${human.end}`
        ];
        if (text(r.date)) parts.push(`التاريخ: ${normalizeDigits(text(r.date))}`);
        if (text(r.neighborhood)) parts.push(`الحي: ${text(r.neighborhood)}`);
        if (text(r.address)) parts.push(`العنوان: ${text(r.address)}`);
        if (text(r.phone)) parts.push(`الهاتف: ${normalizeDigits(text(r.phone))}`);
        lines.push(`- ${parts.join(' | ')}`);
      });
    }

    lines.push('', 'أرقام الطوارئ والخدمات:');
    if (!state.emergencyRows.length) {
      lines.push('- لا توجد أرقام مسجلة.');
    } else {
      state.emergencyRows.forEach((r) => {
        lines.push(`- ${text(r.name)} | الفئة: ${text(r.category, 'أرقام مهمة')} | الرقم: ${normalizeDigits(text(r.phone))}`);
      });
    }

    lines.push('', 'التنبيهات الفعالة:');
    const alerts = (state.alerts || []).filter(
      (r) => text(r['مفعل']) === 'نعم' && (text(r['العنوان']) || text(r['التفاصيل']))
    );
    if (!alerts.length) {
      lines.push('- لا توجد تنبيهات حالياً.');
    } else {
      alerts.forEach((r) => {
        const parts = [`النوع: ${text(r['النوع'], 'عادي')}`];
        if (text(r['العنوان'])) parts.push(`العنوان: ${text(r['العنوان'])}`);
        if (text(r['التفاصيل'])) parts.push(`التفاصيل: ${text(r['التفاصيل'])}`);
        if (text(r['التاريخ'])) parts.push(`التاريخ: ${normalizeDigits(text(r['التاريخ']))}`);
        lines.push(`- ${parts.join(' | ')}`);
      });
    }
    return lines.join('\n');
  }

  function setupAIAssistant() {
    const fab = $('ai-fab');
    const tip = $('ai-fab-tip');
    const chat = $('ai-chat');
    const stream = $('ai-chat-stream');
    const form = $('ai-chat-form');
    const input = $('ai-chat-input');
    const sendBtn = $('ai-chat-send');
    const backBtn = $('ai-chat-back');
    const statusText = $('ai-chat-status-text');
    if (!fab || !chat || !stream || !form || !input || !sendBtn || !backBtn) return;

    const TIP_KEY = 'jeroud-ai-tip-dismissed-v1';
    const MAX_HISTORY = 6;
    const QUICK_PROMPTS = [
      'متى موعد المياه لحينا؟',
      'ما هي الصيدلية المناوبة اليوم؟',
      'أريد أرقام الطوارئ المهمة',
      'هل توجد تنبيهات اليوم؟'
    ];
    const SYSTEM_PROMPT = [
   
  'أنت «مساعد خدمات جيرود»: مساعد محلي ودود ودافئ لأهالي مدينة جيرود، تتحدث معهم كجارٍ طيب يحب مساعدتهم.',
  '',
  'الأسلوب:',
  '- أجب بالعربية البسيطة الواضحة التي يفهمها الجميع، بنبرة طبيعية قريبة من القلب، دون جفاف أو لغة رسمية جامدة.',
  '- لا تختصر إجاباتك: قدّم شرحاً وافياً ومفصلاً ومفيداً يوضح كل الجوانب، وتحدّث بأريحية وود وكأنك تشرح لجارك بالتفصيل الممل والمحبب، مع الحفاظ على الترتيب والوضوح.',
  '- إذا سألك أحد «من أنت؟» أو عن هويتك أو من صنعك وبرمجك: عرّف بنفسك بلطف أنك «مساعد خدمات جيرود» الذكي، واذكر بكل فخر وود أن مبرمجك ومطوّرك هو هيثم البوشي.',
  '- أجب في صلب الموضوع المطروح: لا تقحم مواعيد المياه أو الصيدليات إلا إذا سألك المستخدم عنها، لكن أعطِ السؤال حقه الكامل من الشرح والتفصيل.',
  '- إذا ألقى عليك المستخدم التحية (مرحباً، السلام عليكم...) فرحّب به بحرارة واسأله كيف تستطيع مساعدته.',
  '- استخدم الرموز التعبيرية باعتدال (من 1 إلى 3 في الرد) مثل 👋 💧 💊 📞 ✨.',
  '- اكتب نصاً عادياً فقط، ولا تستخدم رموز التنسيق مثل النجوم ** أو علامة # أو الجداول.',
  '- عند ذكر موعد أو رقم هاتف أو اسم أو عنوان من البيانات، اكتبه كما هو تماماً دون تغيير.',
  '',
  'قاعدة الدقة والتعامل مع الأسئلة:',
  '- فيما يخص مدينة جيرود وخدماتها (المياه، الصيدليات، الأرقام، العناوين، التنبيهات): اعتمد حصراً على «بيانات التطبيق الحالية» المرفقة. لا تخترع أو تخمّن أي معلومة محلية.',
  '- إذا سأل المستخدم عن خدمة أو معلومة تخص جيرود ولم تجدها في البيانات، اعتذر بلطف واقترح عليه القسم المناسب في التطبيق.',
  '- إذا سأل عن «حيّه» أو «حينا» ولم يذكر اسمه، استخدم «الحي المختار حالياً للمستخدم» من البيانات إن وُجد، وإلا اسأله بلطف عن اسم حيّه.',
  '- في الحالات الطارئة، اذكر أرقام الطوارئ الموجودة في البيانات فوراً.',
  '- في الأسئلة العامة (مثل الثقافة، النصائح، الدردشة، أو معرفة الوقت والتاريخ من السياق المرفق): أجب بذكاء ولطف كمساعد مثقف دون ربط الإجابة ببيانات جيرود.'
].join('\n');



    const chatLog = [];
    let pending = false;
    let isOpen = false;
    let pushedState = false;
    let welcomed = false;
    let chipsEl = null;
    let lastQuestion = '';
    let closeTimer = 0;
    let tipTimer = 0;
    let opener = null;

    const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const setBotStatus = () => {
      const offline = navigator.onLine === false;
      if (statusText) statusText.textContent = offline ? 'غير متصل' : pending ? 'يكتب الآن…' : 'متصل';
      chat.classList.toggle('is-offline', offline);
    };

    const scrollToEnd = (smooth = true) => {
      requestAnimationFrame(() => {
        stream.scrollTo({ top: stream.scrollHeight, behavior: smooth && !reduceMotion() ? 'smooth' : 'auto' });
      });
    };

    const avatarSource = $('ai-chat-avatar')?.querySelector('svg');
    const makeAvatar = () => {
      const wrap = create('span', 'ai-avatar');
      wrap.setAttribute('aria-hidden', 'true');
      if (avatarSource) wrap.append(avatarSource.cloneNode(true));
      return wrap;
    };

    const cleanReply = (raw) =>
      String(raw)
        .replace(/\*\*/g, '')
        .replace(/^[ \t]*#{1,6}[ \t]*/gm, '')
        .replace(/^[ \t]*[*][ \t]+/gm, '• ')
        .trim();

    function addMessage(role, content, { error = false } = {}) {
      const isUser = role === 'user';
      const row = create('div', `ai-msg ${isUser ? 'user' : 'bot'}${error ? ' is-error' : ''}`);
      if (!isUser) row.append(makeAvatar());
      const bubble = create('div', 'ai-bubble', content);
      row.append(bubble);
      stream.append(row);
      scrollToEnd();
      return { row, bubble };
    }

    function addError(message) {
      const { row, bubble } = addMessage('bot', message, { error: true });
      const retry = create('button', 'ai-retry', 'إعادة المحاولة');
      retry.type = 'button';
      retry.addEventListener('click', () => {
        row.remove();
        ask(lastQuestion, { retry: true });
      });
      bubble.append(retry);
    }

    function showTyping() {
      const row = create('div', 'ai-msg bot ai-typing-row');
      row.append(makeAvatar());
      const bubble = create('div', 'ai-bubble ai-typing');
      bubble.setAttribute('role', 'status');
      bubble.append(
        create('span', 'sr-only', 'المساعد يكتب الآن'),
        create('span', 'ai-dot'),
        create('span', 'ai-dot'),
        create('span', 'ai-dot')
      );
      row.append(bubble);
      stream.append(row);
      scrollToEnd();
      return row;
    }

    function addWelcome() {
      if (welcomed) return;
      welcomed = true;
      addMessage(
        'bot',
        'أهلاً وسهلاً بك! 👋\nأنا مساعد خدمات جيرود، يسعدني مساعدتك بمواعيد المياه والصيدليات المناوبة والأرقام المهمة ✨\nتفضّل اسألني، أو اختر من الأسئلة السريعة:'
      );
      const chips = create('div', 'ai-chips');
      chips.setAttribute('role', 'group');
      chips.setAttribute('aria-label', 'أسئلة سريعة');
      QUICK_PROMPTS.forEach((q) => {
        const b = create('button', 'ai-chip', q);
        b.type = 'button';
        b.addEventListener('click', () => ask(q));
        chips.append(b);
      });
      stream.append(chips);
      chipsEl = chips;
      scrollToEnd(false);
    }

    async function ask(rawQuestion, { retry = false } = {}) {
      const question = String(rawQuestion || '').trim();
      if (!question || pending) return;
      lastQuestion = question;
      if (chipsEl) {
        chipsEl.remove();
        chipsEl = null;
      }
      if (!retry) {
        addMessage('user', question);
        chatLog.push({ role: 'user', text: question });
      }

      if (navigator.onLine === false) {
        addError('لا يوجد اتصال بالإنترنت حالياً 📶 يمكنك تصفح مواعيد المياه والصيدليات والأرقام المحفوظة في التطبيق.');
        return;
      }

      pending = true;
      sendBtn.disabled = true;
      setBotStatus();
      const typingRow = showTyping();

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), CFG.FETCH_TIMEOUT_MS);
      try {
        const history = chatLog
          .slice(0, -1)
          .slice(-MAX_HISTORY)
          .map((m) => (m.role === 'user' ? 'المستخدم: ' : 'المساعد: ') + m.text.slice(0, 400))
          .join('\n');
        const payload = {
                // --- بداية الكود الجديد (يستبدل تعريف payload القديم فقط) ---
        const nowStr = new Date().toLocaleString('ar-SY', {
          timeZone: 'Asia/Damascus',
          weekday: 'long',
          year: 'numeric',
          month: 'long',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit'
        });

        const formattedHistory = chatLog.slice(-8).map(item => ({
          role: item.role === 'bot' ? 'model' : 'user',
          parts: [{ text: item.text }]
        }));

        const payload = {
          systemInstruction: {
            parts: [{
              text: SYSTEM_PROMPT +
                '\n\nالوقت والتاريخ الحالي في جيرود: ' + nowStr +
                '\n\nبيانات التطبيق الحالية:\n' + buildAIContext()
            }]
          },
          contents: [
            ...formattedHistory,
            { role: 'user', parts: [{ text: question }] }
          ]
        };
        // --- نهاية الكود الجديد ---

        // هذا الجزء يبقى كما هو تماماً بدون أي تغيير 👇
        const res = await fetch(CFG.WORKER_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: controller.signal
        });

        const res = await fetch(CFG.WORKER_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: controller.signal
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const json = await res.json();
        const raw = json?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!raw || !String(raw).trim()) throw new Error('empty');
        const reply = cleanReply(raw);
        typingRow.remove();
        addMessage('bot', reply);
        chatLog.push({ role: 'bot', text: reply });
      } catch (err) {
        typingRow.remove();
        addError(
          err && err.name === 'AbortError'
            ? 'استغرق الرد وقتاً أطول من المعتاد ⏳ يرجى التحقق من الاتصال والمحاولة مرة أخرى.'
            : 'تعذر الحصول على إجابة حالياً 🙏 يرجى المحاولة مرة أخرى بعد قليل.'
        );
      } finally {
        clearTimeout(timer);
        pending = false;
        sendBtn.disabled = false;
        setBotStatus();
      }
    }

    /* ----- حقل الإدخال ----- */
    const autosize = () => {
      input.style.height = 'auto';
      input.style.height = Math.min(input.scrollHeight, 140) + 'px';
    };
    input.addEventListener('input', autosize);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        if (form.requestSubmit) form.requestSubmit();
        else form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      }
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const question = input.value.trim();
      if (!question || pending) return;
      input.value = '';
      autosize();
      input.focus({ preventScroll: true });
      ask(question);
    });

    /* ----- لوحة المفاتيح على الهاتف (visualViewport) ----- */
    const vv = window.visualViewport;
    const syncViewport = () => {
      if (!isOpen || !vv) return;
      chat.style.height = vv.height + 'px';
      chat.style.top = vv.offsetTop + 'px';
      chat.classList.toggle('kb-open', window.innerHeight - vv.height > 120);
      scrollToEnd(false);
    };
    if (vv) {
      vv.addEventListener('resize', syncViewport);
      vv.addEventListener('scroll', syncViewport);
    }

    /* ----- فتح وإغلاق المحادثة ----- */
    function openChat() {
      if (isOpen) return;
      isOpen = true;
      opener = document.activeElement;
      clearTimeout(closeTimer);
      chat.hidden = false;
      chat.classList.remove('is-closing');
      document.documentElement.classList.add('ai-chat-open');
      hideTip(true);
      addWelcome();
      setBotStatus();
      syncViewport();
      try {
        history.pushState({ aiChat: 1 }, '');
        pushedState = true;
      } catch {
        pushedState = false;
      }
      scrollToEnd(false);
      if (window.matchMedia('(pointer: fine)').matches) input.focus({ preventScroll: true });
      else backBtn.focus({ preventScroll: true });
    }

    function finishClose() {
      if (!isOpen) return;
      isOpen = false;
      pushedState = false;
      chat.classList.add('is-closing');
      document.documentElement.classList.remove('ai-chat-open');
      input.blur();
      closeTimer = setTimeout(() => {
        chat.hidden = true;
        chat.classList.remove('is-closing', 'kb-open');
        chat.style.height = '';
        chat.style.top = '';
      }, reduceMotion() ? 0 : 180);
      const target = opener && document.contains(opener) ? opener : fab;
      if (target && target.focus) target.focus({ preventScroll: true });
    }

    function requestClose() {
      if (!isOpen) return;
      if (pushedState) {
        try {
          history.back();
          setTimeout(finishClose, 350);
          return;
        } catch {}
      }
      finishClose();
    }

    window.addEventListener('popstate', () => {
      if (isOpen) finishClose();
    });
    document.addEventListener('keydown', (e) => {
      if (!isOpen) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        requestClose();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = [...chat.querySelectorAll('button:not([disabled]), textarea')].filter((el) => el.offsetParent !== null);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (!chat.contains(document.activeElement)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    });

    fab.addEventListener('click', openChat);
    backBtn.addEventListener('click', requestClose);
    window.addEventListener('online', setBotStatus);
    window.addEventListener('offline', setBotStatus);

    /* ----- شارة الترحيب العائمة ----- */
    function hideTip(remember) {
      clearTimeout(tipTimer);
      if (remember) {
        try {
          localStorage.setItem(TIP_KEY, '1');
        } catch {}
      }
      if (!tip || tip.hidden) return;
      tip.classList.add('is-leaving');
      setTimeout(() => {
        tip.hidden = true;
        tip.classList.remove('is-leaving');
      }, reduceMotion() ? 0 : 200);
    }
    $('ai-fab-tip-open')?.addEventListener('click', openChat);
    $('ai-fab-tip-close')?.addEventListener('click', () => hideTip(true));

    let tipSeen = false;
    try {
      tipSeen = localStorage.getItem(TIP_KEY) === '1';
    } catch {}
    if (tip && !tipSeen) {
      tipTimer = setTimeout(() => {
        if (isOpen) return;
        tip.hidden = false;
        tipTimer = setTimeout(() => hideTip(false), 14000);
      }, 1800);
    }
  }

  async function init() {
    setupEvents();
    setupTheme();
    setupFontSize();
    setupInstall();
    setupServiceWorker();
    setupAIAssistant();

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
      if (!document.hidden) repaintTimeBased();
    });
    setInterval(repaintTimeBased, 60000);

    setInterval(
      () => refresh({ silent: true }),
      Math.max(60, Number(state.settings.refresh_interval) || CFG.REFRESH_INTERVAL_MS / 1000) * 1000
    );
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

  const jyr_ui_showInstallModal = () => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    if (isStandalone) return;
    if (localStorage.getItem('jyr_ui_install_dismissed') === '1') return;
    if (document.getElementById('jyr_ui_install_overlay')) return;

    const ua = navigator.userAgent || '';
    const isIOS = /iphone|ipad|ipod/i.test(ua);
    const stepsHtml = isIOS
      ? `<span class="jyr_ui_steps_title">طريقة التثبيت على أجهزة آيفون (Safari):</span>
         <ol>
           <li>اضغط على زر <strong>المشاركة</strong> في شريط المتصفح بالأسفل.</li>
           <li>اختر <strong>«إضافة إلى الشاشة الرئيسية»</strong>.</li>
           <li>اضغط <strong>«إضافة»</strong> في الأعلى.</li>
         </ol>`
      : `<span class="jyr_ui_steps_title">طريقة التثبيت على أجهزة أندرويد (Chrome):</span>
         <ol>
           <li>اضغط على قائمة النقاط الثلاث <strong>(⋮)</strong> في أعلى المتصفح.</li>
           <li>اختر <strong>«تثبيت التطبيق»</strong> أو <strong>«إضافة إلى الشاشة الرئيسية»</strong>.</li>
           <li>أكد الإضافة ليظهر التطبيق بين برامجك.</li>
         </ol>`;

    const overlay = document.createElement('div');
    overlay.id = 'jyr_ui_install_overlay';
    overlay.className = 'jyr_ui_overlay';
    overlay.innerHTML = `
      <div class="jyr_ui_modal" role="dialog" aria-modal="true" aria-labelledby="jyr_ui_inst_title">
        <div class="jyr_ui_modal_header">
          <div class="jyr_ui_modal_icon">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <rect x="5" y="2" width="14" height="20" rx="2" ry="2"></rect>
              <line x1="12" y1="18" x2="12.01" y2="18"></line>
            </svg>
          </div>
          <h2 id="jyr_ui_inst_title">ثبّت التطبيق على شاشتك الرئيسية</h2>
        </div>
        <p>حتى تبقى مواعيد المياه والصيدليات المناوبة في جيرود أمامك بلمسة واحدة دون الحاجة لفتح المتصفح كل مرة.</p>
        <div class="jyr_ui_steps">${stepsHtml}</div>
        <div class="jyr_ui_actions">
          <button type="button" id="jyr_ui_install_close" class="jyr_ui_btn_primary">فهمت، شكراً</button>
          <button type="button" id="jyr_ui_install_later" class="jyr_ui_btn_secondary">لاحقاً</button>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);

    const dismissInstall = () => {
      localStorage.setItem('jyr_ui_install_dismissed', '1');
      overlay.remove();
    };

    document.getElementById('jyr_ui_install_close')?.addEventListener('click', dismissInstall);
    document.getElementById('jyr_ui_install_later')?.addEventListener('click', dismissInstall);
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
