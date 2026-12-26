(() => {
  'use strict';
  /* 1. الثوابت والحالة العامة (Constants & State) */
  const ALERTS_TAB = 'تنبيهات';
  const SECTIONS_ORDER = [
    'القسم الأول',
    'القسم الثاني',
    'القسم الثالث',
    'القسم الرابع',
    'القسم الخامس',
    'القسم السادس'
  ];
  const SHIFT_LABELS = { morning: 'مناوبة صباحية', evening: 'مناوبة مسائية', night: 'مناوبة ليلية' };
  const CFG = window.APP_CONFIG;
  const $ = (id) => document.getElementById(id);
  const DEFAULT_SETTINGS = { ads_whatsapp: '963938768965' };
  const state = {
    data: {},
    settings: { ...DEFAULT_SETTINGS },
    neighborhoods: [],
    neighborhoodRows: [],
    sectionNeighborhoods: {},
    pharmacyRows: [],
    emergencyRows: [],
    ads: [],
    alerts: [],
    waterSearch: '',
    hapticDone: false,
    deferredInstall: null,
    swRegistration: null,
    lastRefresh: 0,
    activeView: 'home',
    activeSubview: 'emergency',
    installPromptShown: false,
        nbSkipped: false,
    lastError: '',
    dataSource: 'none',
  };

  /* 2. أدوات النصوص والتوقيت الزمني لدمشق (Utilities & Damascus Time) */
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

  function humanClock(raw, isEnd = false) {
    const m = normalizeDigits(String(raw || '').trim()).match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return 'وقت غير محدد';
    const h = Number(m[1]), minute = Number(m[2]);
    if (h === 0 && minute === 0) return '12:00 ليلاً';
    if (h === 12 && minute === 0) return '12:00 ظهراً';
    const period = h < 12 ? (isEnd && h <= 5 ? 'بعد منتصف الليل' : 'صباحاً') : 'مساءً';
    const hour12 = h % 12 || 12;
    const minuteText = String(minute).padStart(2, '0');
    return `${hour12}:${minuteText} ${period}`;
  }

  function humanShiftTimes(r) {
    const start = humanClock(r.start_time, false);
    const end = humanClock(r.end_time, true);
    const times = getPharmacyTimes(r);
    const crossesMidnight = !!times && (() => {
      const startParts = normalizeDigits(String(r.start_time || '')).split(':').map(Number);
      const endParts = normalizeDigits(String(r.end_time || '')).split(':').map(Number);
      if (endParts[0] === 0 && endParts[1] === 0) return false;
      return endParts[0] * 60 + endParts[1] <= startParts[0] * 60 + startParts[1];
    })();
    return { start, end, crossesMidnight };
  }
  /* 3. جلب البيانات والتخزين (Data Fetching & Validation) */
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
    if (CFG.WORKER_URL) {
      const workerEndpoint = `${CFG.WORKER_URL.replace(/\/+$/, '')}/data`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        const r = await fetch(workerEndpoint, { signal: controller.signal });
        if (r.ok) {
          const json = await r.json();
          if (json && typeof json === 'object' && !json.error) {
            return json;
          }
        }
      } catch {
      } finally {
        clearTimeout(timer);
      }
    }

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

      const nbRows = (raw.Neighborhoods || [])
      .filter((r) => text(r.name) && bool(r.active))
      .sort((a, b) => (Number(a.sort_order) || 999) - (Number(b.sort_order) || 999));

    state.neighborhoodRows = nbRows;
    state.neighborhoods = nbRows.map((r) => text(r.name));
    state.sectionNeighborhoods = Object.fromEntries(SECTIONS_ORDER.map((sec) => [sec, []]));

    nbRows.forEach((r) => {
      const sec = text(r.section);
      const name = text(r.name);
      if (SECTIONS_ORDER.includes(sec) && !state.sectionNeighborhoods[sec].includes(name)) {
        state.sectionNeighborhoods[sec].push(name);
      }
    });

    if (!state.neighborhoods.length && Array.isArray(raw.Water)) {
      const inferred = new Set();
      raw.Water.forEach((r) => {
        splitWaterNeighborhoods(r.neighborhood).forEach((n) => inferred.add(n));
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
    document.dispatchEvent(new CustomEvent('jyr:data-updated'));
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
  /* 4. إدارة الأقسام والأحياء وواجهة العرض (Sections, Neighborhoods & UI Helpers) */
  const norm = (s) => String(s || '').replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').toLowerCase().trim();

  function splitWaterNeighborhoods(nbStr) {
    return String(nbStr || '')
      .split(/\s*\+\s*|\s+و\s+/)
      .map((part) => text(part))
      .filter(Boolean);
  }

  function getSectionForNeighborhood(nbName) {
    const target = norm(nbName);
    if (!target) return '';
    for (const sec of SECTIONS_ORDER) {
      const list = state.sectionNeighborhoods[sec] || [];
      if (list.some((item) => norm(item) === target)) return sec;
    }
    const row = state.neighborhoodRows.find((r) => norm(r.name) === target);
    const rawSec = text(row?.section);
    return SECTIONS_ORDER.includes(rawSec) ? rawSec : '';
  }

  function getNextSection(currentSection) {
    const idx = SECTIONS_ORDER.indexOf(text(currentSection));
    if (idx === -1) return '';
    return SECTIONS_ORDER[(idx + 1) % SECTIONS_ORDER.length];
  }

  function formatSectionSummary(sec, maxVisible = 3) {
    const list = state.sectionNeighborhoods[sec] || [];
    if (!list.length) return 'لم تُضف أحياء لهذا القسم بعد';
    if (list.length <= maxVisible) return list.join('، ');
    const shown = list.slice(0, maxVisible).join('، ');
    const rest = list.length - maxVisible;
    return `${shown}، +${rest} أحياء`;
  }
  const HOOD_STORAGE_KEY = 'jeroud-push-hood';

  function savedHood() {
    let h = '';
    try { h = text(localStorage.getItem(HOOD_STORAGE_KEY)); } catch {}
    if (h) return h;
    let legacy = '';
    try { legacy = text(localStorage.getItem('jeroud-neighborhood')); } catch {}
    if (legacy && !SECTIONS_ORDER.includes(legacy) && getSectionForNeighborhood(legacy)) {
      try { localStorage.setItem(HOOD_STORAGE_KEY, legacy); } catch {}
      return legacy;
    }
    return '';
  }

  function nbSaved() {
    const h = savedHood();
    if (h) {
      const mapped = getSectionForNeighborhood(h);
      if (mapped) return mapped;
    }
    let saved = '';
    try { saved = text(localStorage.getItem('jeroud-neighborhood')); } catch {}
    if (!saved) return '';
    if (SECTIONS_ORDER.includes(saved)) return saved;
    const mapped = getSectionForNeighborhood(saved);
    if (mapped) {
      try { localStorage.setItem('jeroud-neighborhood', mapped); } catch {}
      return mapped;
    }
    return '';
  }

  function currentNeighborhood() {
    return nbSaved() || SECTIONS_ORDER[0] || '';
  }

  function openPicker(first) {
    if ($('nb-sheet')) return;
    const normAr = (s) =>
      norm(s)
        .replace(/[أإآ]/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/ى/g, 'ي')
        .replace(/[\u064B-\u065F]/g, '');

    const wrap = create('div', 'nb-sheet');
    wrap.id = 'nb-sheet';
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    const card = create('div', 'nb-card');
    const input = create('input', 'field');
    input.type = 'search';
    input.placeholder = 'ابحث باسم حيّك أو رقم القسم...';
    input.setAttribute('aria-label', 'ابحث باسم حيّك أو رقم القسم');
    input.autocomplete = 'off';
    const list = create('div', 'nb-list');
    document.body.classList.add('nb-modal-open');

    const syncSheetViewport = () => {
      const vv = window.visualViewport;
      if (vv) {
        const vh = Math.round(vv.height);
        const top = Math.round(vv.offsetTop);
        const kb = Math.max(0, Math.round(window.innerHeight - vh - top));
        wrap.style.setProperty('--nb-vh', `${vh}px`);
        wrap.style.setProperty('--nb-top', `${top}px`);
        wrap.classList.toggle('kb-open', kb > 80);
      }
    };

    const closeSheet = () => {
      document.body.classList.remove('nb-modal-open');
      window.visualViewport?.removeEventListener('resize', syncSheetViewport);
      window.visualViewport?.removeEventListener('scroll', syncSheetViewport);
      wrap.remove();
    };

    const currentH = savedHood();
    const currentSec = nbSaved();

    const paint = () => {
      const q = normAr(input.value);
      list.replaceChildren();
      let totalShown = 0;

      SECTIONS_ORDER.forEach((sec) => {
        const nbs = state.sectionNeighborhoods[sec] || [];
        const secMatches = !q || normAr(sec).includes(q);
        const filteredNbs = secMatches ? nbs : nbs.filter((nb) => normAr(nb).includes(q));

        if (!filteredNbs.length && !secMatches) return;

        const group = create('div', 'nb-sec-group');
        const header = create('div', 'nb-sec-header');
        header.append(
          create('span', '', sec),
          create('span', 'nb-sec-count', filteredNbs.length ? `${filteredNbs.length} أحياء` : '')
        );
        group.append(header);

        if (filteredNbs.length) {
          filteredNbs.forEach((hood) => {
            totalShown++;
            const isSel = currentH === hood;
            const item = create('div', `nb-item${isSel ? ' is-selected' : ''}`);
            const row = create('div', 'nb-item-row');
            const selectBtn = create('button', 'nb-item-select');
            selectBtn.type = 'button';

            const titleRow = create('div', '');
            titleRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%';
            titleRow.append(
              create('span', 'nb-item-title', hood),
              create('span', 'nb-hood-badge', sec)
            );
            selectBtn.append(titleRow);

            selectBtn.addEventListener('click', () => {
              const firstTime = !savedHood() && !nbSaved();
              try {
                localStorage.setItem(HOOD_STORAGE_KEY, hood);
                localStorage.setItem('jeroud-neighborhood', sec);
              } catch {}
              closeSheet();
              renderAll();
              document.dispatchEvent(new CustomEvent('jyr:nb-chosen'));
            });

            row.append(selectBtn);
            item.append(row);
            group.append(item);
          });
        } else {
          totalShown++;
          const isSel = !currentH && currentSec === sec;
          const item = create('div', `nb-item${isSel ? ' is-selected' : ''}`);
          const row = create('div', 'nb-item-row');
          const selectBtn = create('button', 'nb-item-select');
          selectBtn.type = 'button';
          selectBtn.append(
            create('span', 'nb-item-title', sec),
            create('span', 'nb-item-sub', 'اختر هذا القسم بالكامل')
          );
          selectBtn.addEventListener('click', () => {
            try {
              localStorage.removeItem(HOOD_STORAGE_KEY);
              localStorage.setItem('jeroud-neighborhood', sec);
            } catch {}
            closeSheet();
            renderAll();
            document.dispatchEvent(new CustomEvent('jyr:nb-chosen'));
          });
          row.append(selectBtn);
          item.append(row);
          group.append(item);
        }

        list.append(group);
      });

      if (!totalShown) {
        list.append(create('p', 'muted', 'لا يوجد حي أو قسم مطابق لبحثك.'));
      }
    };

    input.addEventListener('input', paint);
    document.addEventListener('jyr:data-updated', () => {
      if (document.body.contains(list)) paint();
    });
    paint();

    const head = create('div', 'nb-card-head');
    head.append(create('h2', '', first ? 'اختر حيّك' : 'تغيير الحي'));
    if (first) {
      const skipBtn = create('button', 'nb-skip-btn', 'تخطي');
      skipBtn.type = 'button';
      skipBtn.addEventListener('click', () => {
        state.nbSkipped = true;
        closeSheet();
        document.dispatchEvent(new CustomEvent('jyr:nb-chosen'));
      });
      head.append(skipBtn);
    }
    card.append(head, input, list);

    if (!first) {
      const c = create('button', 'secondary-button', 'إلغاء');
      c.type = 'button';
      c.addEventListener('click', closeSheet);
      card.append(c);
    }

    window.visualViewport?.addEventListener('resize', syncSheetViewport);
    window.visualViewport?.addEventListener('scroll', syncSheetViewport);
    wrap.append(card);
    document.body.append(wrap);
    syncSheetViewport();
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

  /* Central, trusted inline SVG icon set. Uses currentColor for theme adaptation. */
  function icon(name, className = 'ui-icon') {
    const paths = {
      water: '<path d="M12 3.2C9.4 7 5.8 10.4 5.8 14.2a6.2 6.2 0 0 0 12.4 0C18.2 10.4 14.6 7 12 3.2Z"/><path d="M9.2 15.2a2.8 2.8 0 0 0 2.8 2.8"/>',
      location: '<path d="M19 10.2c0 5-7 10.3-7 10.3S5 15.2 5 10.2a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.3"/>',
      live: '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 12.2 11 14.7l4.8-5"/>',
      neighborhood: '<path d="m3 10 9-7 9 7"/><path d="M5.5 9.5V20h13V9.5M9 20v-6h6v6"/>',
      clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
      calendar: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M7.5 3v4M16.5 3v4M3.5 9h17M8 13h2M14 13h2M8 16h2"/>',
      ended: '<circle cx="12" cy="12" r="9"/><path d="m8.5 8.5 7 7m0-7-7 7"/>',
      phone: '<path d="M6.6 3.5h3l1.5 4-2 1.3a11 11 0 0 0 6 6l1.3-2 4 1.5v3a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 4.6 5.7a2 2 0 0 1 2-2.2Z"/>',
      sparkle: '<path d="m12 3 1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7L12 3Z"/><path d="m19 16 .8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16Z"/>'
    };
    const span = document.createElement('span');
    span.className = className;
    span.style.display = 'inline-flex';
    span.style.verticalAlign = 'middle';
    span.style.flexShrink = '0';
    span.setAttribute('aria-hidden', 'true');
    const path = paths[name];
    if (!path) return span;
    span.innerHTML = `<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
    return span;
  }

  function iconLabel(tag, className, iconName, label) {
    const el = create(tag, className);
    el.append(icon(iconName), document.createTextNode(label));
    return el;
  }

   /* 5. قسم المياه (Water Schedule Rendering) */
  function parseWaterSlot(r) {
    const nb = text(r?.neighborhood);
    const parsed = nb && text(r?.next_time) ? safeDate(r.next_time) : null;
    if (!parsed) return null;
    const startEpoch = damascusDateToEpoch(parsed);
    if (!Number.isFinite(startEpoch)) return null;
    let endEpoch = NaN;
    const endRaw = normalizeDigits(text(r.end_time));
    const endMatch = endRaw.match(/^(\d{1,2}):(\d{2})$/);
    if (endMatch) {
      const endObj = { ...parsed, h: Number(endMatch[1]), mi: Number(endMatch[2]) };
      endEpoch = damascusDateToEpoch(endObj);
      if (endEpoch <= startEpoch) endEpoch += 86400000;
    }
    const nbs = splitWaterNeighborhoods(nb);
    const displayNb = nbs.length > 1 ? nbs.join(' + ') : (nbs[0] || nb);
    const sections = [];
    nbs.forEach((item) => {
      const sec = getSectionForNeighborhood(item);
      if (sec && !sections.includes(sec)) sections.push(sec);
    });
    const rowSec = text(r?.section);
    if (SECTIONS_ORDER.includes(rowSec) && !sections.includes(rowSec)) sections.push(rowSec);
    return { r, nb: displayNb, nbs, sections, startEpoch, endEpoch, endRaw };
  }

  function getWaterSlots() {
    const now = Date.now();
    const valid = (state.data.Water || []).map(parseWaterSlot).filter(Boolean);
    const active = valid
      .filter((s) => Number.isFinite(s.endEpoch) && s.startEpoch <= now && now < s.endEpoch)
      .sort((a, b) => a.startEpoch - b.startEpoch);
    const upcoming = valid
      .filter((s) => s.startEpoch > now)
      .sort((a, b) => a.startEpoch - b.startEpoch);
    return { active, upcoming };
  }

  function slotMatchesSection(slot, targetSec) {
    if (!slot || !targetSec) return false;
    if (slot.sections.includes(targetSec)) return true;
    const secNbs = (state.sectionNeighborhoods[targetSec] || []).map(norm);
    return slot.nbs.some((n) => secNbs.includes(norm(n)));
  }

  function getActiveSectionInfo(active) {
    const s = active[0];
    if (!s) return { slot: null, activeSection: '', nextSection: '' };
    const activeSection = s.sections[0] || '';
    const nextSection = activeSection ? getNextSection(activeSection) : '';
    return { slot: s, activeSection, nextSection };
  }

  function fmtShortWaterTime(epoch) {
    if (!Number.isFinite(epoch)) return '';
    const todayKey = damascusTodayKey();
    const tomorrowKey = damascusTomorrowKey();
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: CFG.TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(new Date(epoch));
    const get = (t) => parts.find((p) => p.type === t)?.value || '';
    const key = `${get('year')}-${get('month')}-${get('day')}`;

    const clock = new Intl.DateTimeFormat('en-US', {
      timeZone: CFG.TIME_ZONE, hour: 'numeric', minute: '2-digit', hour12: true
    }).formatToParts(new Date(epoch));
    const c = (t) => clock.find((p) => p.type === t)?.value || '';
    const period = /^p/i.test(c('dayPeriod')) ? 'مساءً' : 'صباحاً';
    const timeStr = `${Number(c('hour')) || 12}:${c('minute').padStart(2, '0')} ${period}`;

    if (key === todayKey) return `اليوم ${timeStr}`;
    if (key === tomorrowKey) return `غداً ${timeStr}`;
    const weekday = new Intl.DateTimeFormat('ar-SY-u-nu-latn', {
      timeZone: CFG.TIME_ZONE, weekday: 'long'
    }).format(new Date(epoch));
    return `${weekday} ${timeStr}`;
  }

  function createSectionNbsToggle(sectionName) {
    const nbs = state.sectionNeighborhoods[sectionName] || [];
    if (!nbs.length) return null;
    const btn = create('button', 'water-nbs-btn', 'أحياء القسم');
    btn.type = 'button';
    btn.setAttribute('aria-expanded', 'false');
    const panel = create('div', 'water-nbs-panel', nbs.join('، '));
    panel.hidden = true;
    btn.addEventListener('click', () => {
      const open = panel.hidden;
      panel.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
      btn.textContent = open ? 'إخفاء الأحياء' : 'أحياء القسم';
    });
    return { btn, panel };
  }

  function buildSectionProgress(sectionName, activeSlot) {
    const cycle = state.data?.WaterCycles?.[sectionName];
    let startEpoch = cycle?.start ? damascusDateToEpoch(safeDate(cycle.start)) : NaN;
    let endEpoch = cycle?.end ? damascusDateToEpoch(safeDate(cycle.end)) : NaN;

    if (!Number.isFinite(startEpoch) || !Number.isFinite(endEpoch) || endEpoch <= startEpoch) {
      if (!activeSlot || !Number.isFinite(activeSlot.startEpoch) || !Number.isFinite(activeSlot.endEpoch)) return null;
      startEpoch = activeSlot.startEpoch;
      endEpoch = activeSlot.endEpoch;
    }

    const totalMs = endEpoch - startEpoch;
    if (totalMs <= 0) return null;

    const elapsedMs = Math.max(0, Math.min(totalMs, Date.now() - startEpoch));
    const pct = Math.round((elapsedMs / totalMs) * 100);

       const isEndingSoon = Number.isFinite(activeSlot?.endEpoch) && (activeSlot.endEpoch - Date.now()) <= 15 * 60 * 1000 && (activeSlot.endEpoch - Date.now()) > 0;
    const wrap = create('div', `city-progress-box${isEndingSoon ? ' is-ending' : ''}`);
    const head = create('div', 'city-progress-head');

      head.append(
      create('span', '', sectionName ? `تقدم ${sectionName}` : 'تقدم القسم النشط'),
      create('span', 'water-progress-pct', `${pct}%`)
    );

    const track = create('div', 'water-progress-track');
    track.setAttribute('role', 'progressbar');
    track.setAttribute('aria-label', `تقدم دورة ${sectionName || 'القسم النشط'} الكاملة`);
    track.setAttribute('aria-valuemin', '0');
    track.setAttribute('aria-valuemax', '100');
    track.setAttribute('aria-valuenow', String(pct));

    const fill = create('div', 'water-progress-fill');
    fill.style.width = `${pct}%`;
    track.append(fill);

    wrap.append(head, track);
    return { wrap, pct };
  }
    function buildWaterTimeBlock(card, slot, extraEndNote = '') {
    const [, startRaw = ''] = normalizeDigits(text(slot.r?.next_time)).split(/\s+/);
    const endRaw = normalizeDigits(text(slot.r?.end_time));
    const dateLabel = new Intl.DateTimeFormat('ar-SY-u-nu-latn', {
      timeZone: CFG.TIME_ZONE, weekday: 'long', day: 'numeric', month: 'long'
    }).format(new Date(slot.startEpoch));

    const dateEl = iconLabel('p', 'pharmacy-date', 'calendar', dateLabel);
    dateEl.firstChild.style.marginInlineEnd = '0.35em';
    card.append(dateEl);

    const start = humanClock(startRaw, false);
    const end = humanClock(endRaw, true);
    const startParts = startRaw.split(':').map(Number);
    const endParts = endRaw.split(':').map(Number);
    const crossesMidnight =
      startParts.length === 2 &&
      endParts.length === 2 &&
      !(endParts[0] === 0 && endParts[1] === 0) &&
      endParts[0] * 60 + endParts[1] <= startParts[0] * 60 + startParts[1];
    const nextDay = crossesMidnight && endParts[0] > 5 ? ' (اليوم التالي)' : '';

    const timeBox = create('div', 'pharmacy-time-range');
    timeBox.append(create('span', '', `يبدأ: ${start}`));
    if (endRaw) {
      timeBox.append(document.createTextNode(' '), create('span', '', `ينتهي: ${end}${nextDay}${extraEndNote}`));
    }
    card.append(timeBox);
  }

  function renderHomeWater(container, sectionName) {
    if (!container) return;
    if (!Object.keys(state.data).length && !state.lastError) return;
    const targetSec = text(sectionName);
    const { active, upcoming } = getWaterSlots();
    container.replaceChildren();

    const myActive = active.find((s) => slotMatchesSection(s, targetSec));
    const myUpcoming = upcoming.find((s) => slotMatchesSection(s, targetSec));
    const card = create('article', 'item-card pharmacy-card');

    if (myActive) {
      card.classList.add('is-live');
      const head = create('h4', '');
      const dot = create('span', 'live-dot');
      dot.setAttribute('aria-hidden', 'true');
      head.append(dot, document.createTextNode(myActive.nb));

      const remMs = Number.isFinite(myActive.endEpoch) ? myActive.endEpoch - Date.now() : Infinity;
      const isEndingSoon = remMs > 0 && remMs <= 15 * 60 * 1000;
      const remLabel = Number.isFinite(myActive.endEpoch)
        ? fmtRelative(myActive.endEpoch).replace(/^بعد\s+/, ' · متبقي ')
        : '';

      card.append(
        head,
        create('span', 'live-badge pharmacy-status', isEndingSoon ? `ينتهي قريباً · ${targetSec}` : `دور المياه في ${targetSec}`)
      );
      buildWaterTimeBlock(card, myActive, remLabel);

      const prog = buildSectionProgress(targetSec, myActive);
      if (prog) card.append(prog.wrap);
    } else if (myUpcoming) {
      card.append(
        create('h4', '', myUpcoming.nb),
        create('span', 'next-badge pharmacy-status', `موعد قسمك القادم · ${targetSec}`)
      );
      buildWaterTimeBlock(card, myUpcoming);
    } else {
      const cityNow = active[0];
      const cityNext = upcoming[0];
      if (cityNow) {
        card.classList.add('is-live');
        const head = create('h4', '');
        const dot = create('span', 'live-dot');
        dot.setAttribute('aria-hidden', 'true');
        head.append(dot, document.createTextNode(cityNow.nb));

        const secName = cityNow.sections[0] || '';
        const badgeText = secName ? `دور المياه في ${secName}` : 'دور المياه الآن';

        card.append(
          head,
          create('span', 'live-badge pharmacy-status', badgeText)
        );
        buildWaterTimeBlock(card, cityNow);

        const prog = buildSectionProgress(secName, cityNow);
        if (prog) card.append(prog.wrap);
      } else if (cityNext) {
        const secName = cityNext.sections[0] || '';
        const badgeText = secName ? `الدور القادم · ${secName}` : 'الدور القادم';
        card.append(
          create('h4', '', cityNext.nb),
          create('span', 'next-badge pharmacy-status', badgeText)
        );
        buildWaterTimeBlock(card, cityNext);
      } else {
        card.append(
          create('h4', '', targetSec),
          create('p', 'muted', 'لا يوجد دور مياه مجدول حالياً')
        );
      }
    }

    container.append(card);
  }
  function renderWaterDetail(container, sectionName) {
    if (!container) return;
    if (!Object.keys(state.data).length && !state.lastError) return;
    const targetSec = text(sectionName);
    const { active, upcoming } = getWaterSlots();
    container.replaceChildren();

    const mySec = create('div', 'water-detail-section');
    mySec.append(iconLabel('h4', 'water-sec-title', 'location', `قسمك (${targetSec})`));
    const myCard = create('article', 'item-card pharmacy-card');
    const myActive = active.find((s) => slotMatchesSection(s, targetSec));
    const myUpcoming = upcoming.find((s) => slotMatchesSection(s, targetSec));
    const myNbs = state.sectionNeighborhoods[targetSec] || [];

    if (myActive) {
      myCard.classList.add('is-live');
      const head = create('h4', '');
      const dot = create('span', 'live-dot');
      dot.setAttribute('aria-hidden', 'true');
      head.append(dot, document.createTextNode(myActive.nb));

      const remMs = Number.isFinite(myActive.endEpoch) ? myActive.endEpoch - Date.now() : Infinity;
      const isEndingSoon = remMs > 0 && remMs <= 15 * 60 * 1000;
      const remLabel = Number.isFinite(myActive.endEpoch)
        ? fmtRelative(myActive.endEpoch).replace(/^بعد\s+/, ' · متبقي ')
        : '';

      myCard.append(
        head,
        create('span', 'live-badge pharmacy-status', isEndingSoon ? `ينتهي قريباً · ${targetSec}` : `دور المياه في ${targetSec}`)
      );
      if (myNbs.length) myCard.append(create('p', 'muted', myNbs.join('، ')));
      buildWaterTimeBlock(myCard, myActive, remLabel);

      const prog = buildSectionProgress(targetSec, myActive);
      if (prog) myCard.append(prog.wrap);
    } else if (myUpcoming) {
      myCard.append(
        create('h4', '', myUpcoming.nb),
        create('span', 'next-badge pharmacy-status', `موعد قسمك القادم · ${targetSec}`)
      );
      if (myNbs.length) myCard.append(create('p', 'muted', myNbs.join('، ')));
      buildWaterTimeBlock(myCard, myUpcoming);
    } else {
      myCard.append(create('h4', '', targetSec));
      if (myNbs.length) myCard.append(create('p', 'muted', myNbs.join('، ')));
      myCard.append(create('p', 'muted', 'لا يوجد دور مياه لقسمك حالياً'));
    }

    mySec.append(myCard);
    container.append(mySec);

    const otherActive = active.filter((s) => !slotMatchesSection(s, targetSec));
    if (otherActive.length) {
      const liveSec = create('div', 'water-detail-section');
      liveSec.append(iconLabel('h4', 'water-sec-title', 'live', 'دور المياه الحالي في جيرود'));
      const liveList = create('div', 'list');
      otherActive.forEach((s) => {
        const card = create('article', 'item-card pharmacy-card is-live');
        const head = create('h4', '');
        const dot = create('span', 'live-dot');
        dot.setAttribute('aria-hidden', 'true');
        head.append(dot, document.createTextNode(s.nb));

        const secName = s.sections[0] || '';
        const badgeText = secName ? `دور المياه في ${secName}` : 'دور المياه الآن';

        card.append(
          head,
          create('span', 'live-badge pharmacy-status', badgeText)
        );
        buildWaterTimeBlock(card, s);

        const prog = buildSectionProgress(secName, s);
        if (prog) card.append(prog.wrap);
        liveList.append(card);
      });
      liveSec.append(liveList);
      container.append(liveSec);
    }

    if (upcoming.length) {
      const upcSec = create('div', 'water-detail-section');
      upcSec.append(iconLabel('h4', 'water-sec-title', 'clock', 'المواعيد القادمة'));
      const upcList = create('div', 'list');
      upcoming.forEach((s) => {
        const card = create('article', 'item-card pharmacy-card');
        const secName = s.sections[0] || '';
        const badgeText = secName ? `الدور القادم · ${secName}` : 'الدور القادم';

        card.append(
          create('h4', '', s.nb),
          create('span', 'next-badge pharmacy-status', badgeText)
        );
        buildWaterTimeBlock(card, s);
        upcList.append(card);
      });
      upcSec.append(upcList);
      container.append(upcSec);
    }

    const otherSec = create('div', 'water-detail-section');
    otherSec.append(iconLabel('h4', 'water-sec-title', 'neighborhood', 'دليل الأقسام الستة'));
    const searchInput = create('input', 'field water-search-input');
    searchInput.type = 'search';
    searchInput.placeholder = 'ابحث باسم الحي أو القسم...';
    searchInput.value = state.waterSearch || '';
    const otherList = create('div', 'list');

    const normAr = (s) =>
      norm(s)
        .replace(/[أإآ]/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/ى/g, 'ي')
        .replace(/[\u064B-\u065F]/g, '');

    const paintSections = () => {
      const q = normAr(searchInput.value);
      const filtered = SECTIONS_ORDER.filter((sec) => {
        if (!q) return true;
        if (normAr(sec).includes(q)) return true;
        const nbs = state.sectionNeighborhoods[sec] || [];
        return nbs.some((nb) => normAr(nb).includes(q));
      });

      otherList.replaceChildren();
      if (!filtered.length) {
        otherList.append(create('p', 'empty-state', 'لا توجد أقسام أو أحياء مطابقة لبحثك.'));
        return;
      }

      filtered.forEach((sec) => {
        const card = create('article', 'item-card');
        const act = active.find((s) => slotMatchesSection(s, sec));
        const head = create('h4', '', sec);
        if (sec === targetSec) {
          head.append(document.createTextNode(' '), create('span', 'next-badge', 'قسمك'));
        }
        if (act) {
          head.append(document.createTextNode(' '), create('span', 'live-badge', 'دور المياه الآن'));
        }
        card.append(head);

        const nbs = state.sectionNeighborhoods[sec] || [];
        card.append(create('p', 'muted', nbs.length ? nbs.join('، ') : 'لم تُضف أحياء بعد'));
        otherList.append(card);
      });
    };

    searchInput.addEventListener('input', () => {
      state.waterSearch = searchInput.value;
      paintSections();
    });
    paintSections();
    otherSec.append(searchInput, otherList);
    container.append(otherSec);
  }

  /* 6. قسم الصيدليات المناوبة (Pharmacies Rendering & Sharing) */
  function getPharmacyTimes(r) {
    const d = safeDate(r.date);
    const start = normalizeDigits(String(r.start_time || '').trim()).match(/^(\d{1,2}):(\d{2})$/);
    const end = normalizeDigits(String(r.end_time || '').trim()).match(/^(\d{1,2}):(\d{2})$/);
    if (!d || !start || !end) return null;
    const endH = Number(end[1]), endMi = Number(end[2]);
    const a = { ...d, h: Number(start[1]), mi: Number(start[2]) };
    const b = { ...d, h: endH, mi: endMi };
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
      return `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`;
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

    const line = (cls, iconName, label) => {
      const el = iconLabel('p', cls, iconName, label);
      el.firstChild.style.marginInlineEnd = '0.35em';
      return el;
    };
    const times = getPharmacyTimes(r);

    // حالة المناوبة (تظهر دائماً)
    if (badge === 'now') card.append(create('span', 'live-badge pharmacy-status', 'مناوبة الآن'));
    else {
      const status = badge === 'ended' ? 'انتهت'
        : !times ? 'وقت المناوبة غير محدد'
     : 'مناوبة قادمة';
      card.append(create('span', 'next-badge pharmacy-status', status));
    }

    // الحي ونوع المناوبة، ثم العنوان
    const neighborhood = text(r.neighborhood);
    const placeLine = [neighborhood ? `الحي: ${neighborhood}` : '', SHIFT_LABELS[shiftKind(r)]].filter(Boolean).join(' · ');
    card.append(line('pharmacy-neighborhood', 'neighborhood', placeLine));
    if (text(r.address)) card.append(line('pharmacy-address', 'location', `العنوان: ${text(r.address)}`));

    // التاريخ ووقت البداية والنهاية
    const dateLabel = times ? new Intl.DateTimeFormat('ar-SY-u-nu-latn', {
      timeZone: CFG.TIME_ZONE, weekday: 'long', day: 'numeric', month: 'long'
    }).format(new Date(times.startEpoch)) : text(r.date);
    if (text(r.date)) card.append(line('pharmacy-date', 'calendar', dateLabel));
    if (text(r.date) || text(r.start_time) || text(r.end_time)) {
      const human = humanShiftTimes(r);
      // ما بعد الساعة 5 صباحاً لا توضّح humanClock أنه في اليوم التالي
      const endHour = Number(normalizeDigits(text(r.end_time)).split(':')[0]);
      const nextDay = human.crossesMidnight && endHour > 5 ? ' (اليوم التالي)' : '';
      const timeBox = create('div', 'pharmacy-time-range');
      timeBox.append(create('span', '', `تبدأ: ${human.start}`), document.createTextNode(' '), create('span', '', `تنتهي: ${human.end}${nextDay}`));
      card.append(timeBox);
    }

    // رقم الهاتف كنص ظاهر (كان متاحاً داخل رابط الاتصال فقط)
    const phone = normalizeDigits(text(r.phone));
    if (phone) {
      const row = line('pharmacy-phone', 'phone', 'الهاتف: ');
      const num = create('bdi', '', phone);
      num.dir = 'ltr';
      row.append(num);
      card.append(row);
    }

    const actions = create('div', 'item-actions');
    const tel = phoneURL(r.phone);
    if (tel) { const a = create('a', 'call-button', 'اتصال'); a.href = tel; actions.append(a); }
    const map = mapURL(r);
    if (map) {
      const a = create('a', 'small-link', 'العرض على الخريطة');
      a.href = map; a.target = '_blank'; a.rel = 'noopener noreferrer'; actions.append(a);
    }
    if (actions.childElementCount) card.append(actions);
    return card;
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
      ...live.map((x) => ({ r: x.r, t: x.t, key: x.key, badge: 'now' })),
      ...upcoming.map((x) => ({ r: x.r, t: x.t, key: x.key, badge: x.t.startEpoch === nextStart ? 'next' : '' })),
      ...untimed.map((x) => ({ r: x.r, t: null, key: x.key, badge: '' }))
    ];
  }

  function renderPharmacies() {
    const list = $('pharmacy-list');
    if (!list) return;
    list.replaceChildren();
    const now = Date.now();
    const today = damascusTodayKey();
    const tomorrow = damascusTomorrowKey();
    const sched = pharmacySchedule();

    const liveItems = sched.filter((x) => x.badge === 'now');
    const todayUpcoming = sched.filter((x) => x.badge !== 'now' && x.key === today);
    const tomorrowItems = sched.filter((x) => x.badge !== 'now' && x.key === tomorrow);
    const endedToday = state.pharmacyRows
      .map((r) => ({ r, t: getPharmacyTimes(r), badge: 'ended' }))
      .filter(({ r, t }) => t && t.endEpoch <= now && dateKey(r.date) === today)
      .sort((x, y) => x.t.startEpoch - y.t.startEpoch);

    const sections = [
      { title: 'الصيدليات المناوبة', items: liveItems, cls: '' },
      { title: 'قادمة اليوم', items: todayUpcoming, cls: '' },
      { title: 'مناوبات الغد', items: tomorrowItems, cls: '' },
      { title: 'مناوبات انتهت اليوم', items: endedToday, cls: 'is-ended-group' }
    ].filter((s) => s.items.length > 0);

    if (!sections.length) {
      empty(list, 'لا توجد مناوبات مسجلة لليوم أو لغدٍ.');
      return;
    }

    sections.forEach((sec) => {
      const wrap = create('div', `pharm-time-group ${sec.cls}`.trim());
      wrap.append(create('h3', 'pharm-group-title', sec.title));
      const groupList = create('div', 'list');
      sec.items.forEach(({ r, badge }) => groupList.append(pharmacyCard(r, badge)));
      wrap.append(groupList);
      list.append(wrap);
    });
  }

  function renderHomePharmacies() {
    const host = $('home-pharmacies');
    if (!host) return;
    host.replaceChildren();
    const sched = pharmacySchedule();
    const live = sched.filter((x) => x.badge === 'now');
    if (live.length) {
      live.forEach(({ r, badge }) => host.append(pharmacyCard(r, badge)));
      return;
    }
    const today = damascusTodayKey();
    const tonight = sched.filter((x) => x.key === today && x.badge !== 'now');
    const nextGroup = tonight.length ? tonight : sched.filter((x) => x.badge === 'next');
    if (!nextGroup.length) {
      empty(host, 'لا توجد صيدليات مناوبة مسجلة حالياً.');
      return;
    }
    host.append(iconLabel('h4', 'home-pharm-subhead', 'clock', 'المناوبة القادمة الليلة'));
    nextGroup.forEach(({ r, badge }) => host.append(pharmacyCard(r, badge)));
  }

  /* 7. التنبيهات وأرقام الطوارئ (Alerts & Emergency) */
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

  /* 8. التنقل، الإعدادات، والتحديث (Navigation, Settings & Refresh) */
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

    const normAr = (s) =>
      norm(s)
        .replace(/[أإآ]/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/ى/g, 'ي')
        .replace(/[\u064B-\u065F]/g, '');

    const query = normAr($('emergency-search')?.value || '');
    const filteredEmergencyRows = state.emergencyRows.filter(
      (r) => !query || normAr([r.name, r.category, r.phone, r.note].join(' ')).includes(query)
    );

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

  function renderAds() {}
  function renderAll() {
    const n = nbSaved();
    const h = savedHood();
    const displayLabel = h && n ? `${h} · ${n}` : (h || n || 'لم يُحدَّد بعد');
    ['home', 'water', 'settings'].forEach((k) => {
      if ($(`${k}-nb-name`)) $(`${k}-nb-name`).textContent = displayLabel;
    });
    if (n) {
      renderHomeWater($('home-water'), n);
      renderWaterDetail($('water-detail'), n);
    } else {
      empty($('home-water'), 'اختر حيّك لعرض موعد المياه.');
      empty($('water-detail'), 'اختر حيّك لعرض موعد المياه.');
      if (!state.nbSkipped) openPicker(true);
    }

    renderHomePharmacies();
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
    if (name && name !== 'home') {
      sendStats({ kind: 'view', section: name });
    }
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

      logTelemetry(state.dataSource, raw);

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
          ? 'تظهر آخر بيانات محفوظة'
          : 'تعذر تحميل البيانات، يرجى التحقق من الاتصال بالإنترنت';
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
    let kind = 'open';
    if (prev.day !== day) {
      localStorage.setItem(CFG.VISIT_KEY, JSON.stringify({ day }));
      kind = prev.day ? 'returning' : 'new';
    }
    sendStats({ visitor_id: id, day, kind });
  }

  function sendStats(payload) {
    const base = text(state.settings.stats_endpoint) || `${CFG.WORKER_URL.replace(/\/+$/, '')}/stats`;
    if (!escapeURL(base)) return;
    try {
      fetch(base, {
        method: 'POST',
        mode: 'no-cors',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
        keepalive: true
      }).catch(() => {});
    } catch {}
  }

  /* 9. التثبيت وعامل الخدمة (PWA Install & Service Worker) */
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
    const saved = localStorage.getItem('jeroud-theme') || 'system';
    if (select) select.value = saved;
    applyTheme(saved);
    select?.addEventListener('change', () => {
      localStorage.setItem('jeroud-theme', select.value);
      applyTheme(select.value);
    });
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      const current = localStorage.getItem('jeroud-theme') || 'system';
      if (current === 'system') applyTheme('system');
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
       if (appleStatus) appleStatus.setAttribute('content', resolved === 'dark' ? 'black-translucent' : 'default');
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
    $('update-button')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'جارٍ التحديث...';

      const reloadNow = async () => {
        try {
          if ('caches' in window) {
            const keys = await caches.keys();
            await Promise.all(keys.map((k) => caches.delete(k)));
          }
        } catch {}
        window.location.reload();
      };

      const waiting = state.swRegistration?.waiting;
      if (waiting) {
        waiting.postMessage({ type: 'SKIP_WAITING' });
        navigator.serviceWorker.addEventListener('controllerchange', reloadNow, { once: true });
        setTimeout(reloadNow, 1000);
      } else {
        try {
          await state.swRegistration?.update();
        } catch {}
        await reloadNow();
      }
    });
  }

    /* 10. المساعد الذكي وسجل المحادثات (AI Assistant & Chat History) */
  function buildAIContext() {
    const lines = [];
    const mySec = nbSaved();
    const nl = mySec || 'غير محدد';
    lines.push(`القسم المختار للمستخدم: ${nl}`);

    lines.push('\n[توزيع أحياء جيرود على الأقسام الـ 6 بالترتيب]:');
    SECTIONS_ORDER.forEach((sec) => {
      const nbs = state.sectionNeighborhoods[sec] || [];
      lines.push(`- ${sec}: ${nbs.length ? nbs.join('، ') : 'غير محدد'}`);
    });

    lines.push('\n[حالة المياه ذات الصلة]:');
    const { active, upcoming } = getWaterSlots();
    const { activeSection, nextSection } = getActiveSectionInfo(active);

    if (activeSection) {
      lines.push(`- القسم صاحب الدور حالياً: ${activeSection} | القسم التالي في الدور: ${nextSection}`);
    }

    if (!active.length && !upcoming.length) {
      lines.push(`- لا يوجد موعد مياه مسجل حالياً.`);
    } else {
      active.forEach((s) => {
        const endStr = Number.isFinite(s.endEpoch) ? ` حتى الساعة ${humanClock(s.endRaw, true)}` : '';
        const secStr = s.sections.length ? ` (${s.sections.join(' · ')})` : '';
        lines.push(`- [دور المياه الحالي في جيرود] ${s.nb}${secStr}: بدأت ${fmtWaterSentence(s.startEpoch)}${endStr}`);
      });
      const relevantUpcoming = mySec
        ? upcoming.filter((s) => slotMatchesSection(s, mySec))
        : upcoming.slice(0, 3);
      relevantUpcoming.forEach((s) => {
        const endStr = Number.isFinite(s.endEpoch) ? ` (تنتهي ${humanClock(s.endRaw, true)})` : '';
        const secStr = s.sections.length ? ` (${s.sections.join(' · ')})` : '';
        lines.push(`- [موعد قادم] ${s.nb}${secStr}: ${fmtWaterSentence(s.startEpoch)} (${fmtRelative(s.startEpoch)})${endStr}`);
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
    return lines.join('\n').slice(0, 4500);
  }

  function setupAIAssistant() {
    const form = $('ai-form');
    const input = $('ai-input');
    const submit = $('ai-submit');
    const chat = $('ai-chat-area');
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
    const chatNearBottom = (threshold = 72) => {
      if (!chat) return true;
      return chat.scrollHeight - chat.scrollTop - chat.clientHeight <= threshold;
    };
    const scrollChat = (force = false) => {
      if (chat && (force || chatNearBottom())) chat.scrollTop = chat.scrollHeight;
    };

    function renderChat() {
      if (!chat) return;
      chat.replaceChildren();
      const conversation = activeConversation();
      if (!conversation || !conversation.messages.length) {
        const emptyState = create('div', 'ai-chat-empty');
        const symbol = icon('sparkle', 'ai-empty-symbol');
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
          const rows = chat.querySelectorAll('.ai-message-row');
      const lastRow = rows[rows.length - 1];
      const prevRow = rows[rows.length - 2];
      const anchor = (lastRow?.classList.contains('from-assistant') && prevRow?.classList.contains('from-user'))
        ? prevRow
        : lastRow;
      if (anchor) {
        const chatRect = chat.getBoundingClientRect();
        const anchorRect = anchor.getBoundingClientRect();
        chat.scrollTop = Math.max(0, chat.scrollTop + (anchorRect.top - chatRect.top) - 12);
      }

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

      paragraphs.forEach((paragraph) => {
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

      const style = getComputedStyle(bubble);
      const font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const maxWidth = Math.max(120, Math.min(590, chat.clientWidth * 0.86 - 30));
      const lines = splitAssistantReplyIntoLines(message, maxWidth, font);
      const cursor = create('span', 'ai-line-cursor');
      cursor.setAttribute('aria-hidden', 'true');
      bubble.setAttribute('aria-label', message);
      bubble.classList.add('is-streaming');

           const row = bubble.closest('.ai-message-row');
      const userRow = row?.previousElementSibling;
      const anchor = userRow || row;
      if (anchor && chat) {
        const chatRect = chat.getBoundingClientRect();
        const anchorRect = anchor.getBoundingClientRect();
        const targetTop = chat.scrollTop + (anchorRect.top - chatRect.top) - 12;
        chat.scrollTo({
          top: Math.max(0, targetTop),
          behavior: 'smooth'
        });
      }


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
      const shouldFollow = chatNearBottom();
      const row = create('div', `ai-message-row ${role === 'user' ? 'from-user' : 'from-assistant'}`);
      const bubble = create('div', `ai-message ${role === 'user' ? 'user-message' : 'assistant-message'}`);
      row.append(bubble);
      chat?.append(row);
      scrollChat(shouldFollow);
      renderHistory();
      if (role === 'assistant' && options.animate === true) {
        return revealAssistantReplyByLine(bubble, entry.text);
      }
      bubble.textContent = entry.text;
      return entry;
    }

    function showThinking() {
      const shouldFollow = chatNearBottom();
      const row = create('div', 'ai-message-row from-assistant ai-thinking-row');
      row.id = 'ai-thinking';
      const bubble = create('div', 'ai-message assistant-message ai-thinking');
      bubble.append(create('span', '', 'جارٍ التفكير'));
      const dots = create('span', 'thinking-dots');
      dots.setAttribute('aria-hidden', 'true');
      dots.append(create('i'), create('i'), create('i'));
      bubble.append(dots);
      row.append(bubble);
      chat?.append(row);
      scrollChat(shouldFollow);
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
      if (!question || !/[\p{L}\p{N}]/u.test(question) || sending) return;

      const isCheck = /^(فحص_المفاتيح|رصيد_اليوم)/.test(question);
      const adminKey = isCheck ? question.replace(/^(فحص_المفاتيح|رصيد_اليوم)[:\s-]*/, '').trim().split(/\s+/)[0] : '';
      const displayQuestion = isCheck && adminKey ? question.replace(adminKey, '••••••') : question;

      showView('assistant');
      ensureConversation();
      appendMessage('user', displayQuestion);
      if (input) input.value = '';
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
      form?.classList.add('is-busy');
      setAssistantVisualState('thinking');
      assistantSound('thinking');
      showThinking();

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 25000);

      try {
        const conversation = activeConversation();
            const recentMessages = conversation.messages.slice(-3);
        const contents = recentMessages.map((message, index) => {
          const isLastUser = index === recentMessages.length - 1 && message.role === 'user';
          const rawText = isLastUser ? question : message.text;

          const cityRegex = /(مياه|ميه|مي|ماء|ضخ|دور|نوب|حي|حاره|حارة|منطق|صيدل|مناوب|دواء|علاج|رقم|ارقام|أرقام|هاتف|تلفون|تليفون|جوال|موبايل|اتصال|طوارئ|شرطه|شرطة|اسعاف|إسعاف|اطفاء|إطفاء|بلديه|بلدية|كهربا|مستوصف|مشفى|تنبيه|اعلان|إعلان|اخبار|أخبار|جيرود|ساعه|ساعة|وقت|موعد|مواعيد|اليوم|بكره|بكرة|غدا|غداً|الليله|الليلة|هلق|الان|الآن|متى|وين|اي ساعه|أي ساعة)/i;
          const hasPriorCityContext = recentMessages.slice(0, -1).some((m) => cityRegex.test(m.text));
          const needsCityData = cityRegex.test(rawText) || (hasPriorCityContext && rawText.length <= 45);

                  const cityRules =
            '[قاعدة صارمة: ادخل في الإجابة فوراً دون مقدمات أو تعليق على التعليمات. أجب في سطرين إلى 3 أسطر فقط عن العنصر المسؤول عنه حصراً ويُمنع سرد باقي القوائم. ' +
            'للمياه: إذا كان "الحي المختار للمستخدم" في البيانات هو (غير محدد) وسأل المستخدم عن حيه أو موعد المياه دون تسمية حي، فقل له بوضوح: "لم تقم بتحديد حيك بعد، يمكنك اختياره من زر (تغيير القسم) في أعلى الصفحة الرئيسية لمعرفة موعده بدقة"، ويمكنك ذكر الحي الذي يكون دور المياه فيه الآن في جيرود إن وُجد. أما إذا كان الحي محدداً فاذكر موعده فقط. ' +
            'للصيدليات: اذكر الصيدلية المناوبة الآن فقط مع عنوانها وهاتفها]:\n';

          const generalRules =
            '[قاعدة صارمة: ادخل في الإجابة فوراً من أول كلمة. ممنوع تأكيد التعليمات أو قول "بالطبع" أو "سألتزم". أجب على سؤال المستخدم أدناه مباشرة بلغة عربية واضحة ومنظمة في 4 إلى 6 أسطر قصيرة بدون نجوم أو رموز]:\n';

          const finalText = (!isCheck && isLastUser)
            ? (needsCityData
                ? cityRules + '[البيانات المرجعية]:\n' + buildAIContext() + '\n\nسؤال المستخدم:\n' + rawText
                : generalRules + 'سؤال المستخدم:\n' + rawText)
            : rawText;


          return { role: message.role === 'assistant' ? 'model' : 'user', parts: [{ text: finalText }] };
        });

        const payload = { contents };
        const reqHeaders = { 'Content-Type': 'application/json' };
        if (isCheck && adminKey) reqHeaders['X-Admin-Key'] = adminKey;

        const vercelUrl = ['https://', 'ai-proxy-pi-three.', 'vercel', '.app/api/chat'].join('');
        const workerUrl = (CFG?.WORKER_URL || '').replace(/\/+$/, '');

        const askServer = async (url) => {
          const res = await fetch(url, {
            method: 'POST',
            headers: reqHeaders,
            body: JSON.stringify(payload),
            signal: controller.signal
          });
          if (!res.ok && !(isCheck && res.status === 403)) throw new Error('HTTP ' + res.status);
          const json = await res.json();
          const textReply = json?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (!textReply || !String(textReply).trim()) throw new Error('empty');
          return String(textReply).trim();
        };

        let reply = '';
        try {
          reply = await askServer(vercelUrl);
        } catch (err) {
          if (err?.name === 'AbortError' || !workerUrl) throw err;
          reply = await askServer(workerUrl);
        }

        $('ai-thinking')?.remove();
        setAssistantVisualState('writing');
        assistantSound('writing');
        await appendMessage('assistant', reply, Date.now(), { animate: true });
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
        form?.classList.remove('is-busy');
      }
    }

      if (input) {
      input.addEventListener('focus', () => {
        if (!sending) setAssistantVisualState('listening');
      });
      input.addEventListener('input', () => {
        if (!sending) setAssistantVisualState(input.value.trim() ? 'listening' : 'idle');
      });
      input.addEventListener('blur', () => {
        if (!sending) setAssistantVisualState('idle');
      });
    }


    form?.addEventListener('submit', (event) => {
      event.preventDefault();
      const value = input.value;
      input.value = '';
      sendQuestion(value);
    });
    $('ai-new-chat')?.addEventListener('click', () => { createConversation(); closeHistory(); });
    $('ai-history-toggle')?.addEventListener('click', openHistory);
    $('ai-history-close')?.addEventListener('click', closeHistory);
    document.querySelectorAll('[data-close-history]').forEach((button) => button.addEventListener('click', closeHistory));
    document.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeHistory(); });

    if (conversations.length) {
      const latest = [...conversations].sort((a, b) => b.updatedAt - a.updatedAt)[0];
      activeConversationId = latest.id;
    }
    renderChat();
    renderHistory();
  }
   let audioCtx = null;
  const activeOscillators = new Set();
  let lastMoveSound = 0;
  let soundPreference = 'on';
  let assistantStatusTimer = 0;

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

  let audioUnlocked = false;
  function resumeAudioFromGesture() {
    if (!storedSoundsEnabled()) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      audioCtx = audioCtx || new Ctx();
      if (audioCtx.state !== 'running') audioCtx.resume().catch(() => {});

      if (!audioUnlocked) {
        const silentBuf = audioCtx.createBuffer(1, 1, 22050);
        const src = audioCtx.createBufferSource();
        src.buffer = silentBuf;
        src.connect(audioCtx.destination);
        src.start(0);
        audioUnlocked = true;
      }
    } catch {}
  }
  
  function playMobileWav(notes) {
    try {
      const sampleRate = 22050;
      const samples = [];
      notes.forEach(([f1, f2, dur, vol = 0.25, pause = 0.015]) => {
        const len = Math.floor(sampleRate * dur);
        let phase = 0;
        for (let i = 0; i < len; i++) {
          const p = i / len;
          // انتقال تردد انسيابي ناعم بدون أي اهتزاز صناعي
          const ease = 1 - Math.pow(1 - p, 2);
          const freq = f1 + (f2 - f1) * ease;
          phase += (2 * Math.PI * freq) / sampleRate;

          // غلاف صوتي زجاجي: بداية فورية ناعمة وتلاشي تدريجي طبيعي
          const attack = Math.min(1, p * 25);
          const decay = Math.pow(1 - p, 1.8);
          const env = attack * decay;

          // موجة جيبية نقية دافئة (Pure Sine)
          const val = Math.sin(phase) * env * vol;
          samples.push(Math.max(-1, Math.min(1, val)));
        }
        const pauseLen = Math.floor(sampleRate * pause);
        for (let j = 0; j < pauseLen; j++) samples.push(0);
      });

      const buffer = new ArrayBuffer(44 + samples.length * 2);
      const view = new DataView(buffer);
      const writeStr = (off, str) => { for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i)); };
      writeStr(0, 'RIFF');
      view.setUint32(4, 36 + samples.length * 2, true);
      writeStr(8, 'WAVE');
      writeStr(12, 'fmt ');
      view.setUint32(16, 16, true);
      view.setUint16(20, 1, true);
      view.setUint16(22, 1, true);
      view.setUint32(24, sampleRate, true);
      view.setUint32(28, sampleRate * 2, true);
      view.setUint16(32, 2, true);
      view.setUint16(34, 16, true);
      writeStr(36, 'data');
      view.setUint32(40, samples.length * 2, true);
      samples.forEach((s, i) => view.setInt16(44 + i * 2, s * 32767, true));

      const blob = new Blob([buffer], { type: 'audio/wav' });
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.onended = () => URL.revokeObjectURL(url);
      audio.play().catch(() => {});
    } catch {}
  }

   function assistantSound(kind) {
    if (!storedSoundsEnabled()) return;
    // الصيغة: [تردد البداية، تردد النهاية، المدة بالثانية، مستوى الصوت، وقفة الصمت]
    const sounds = {
      // لمسة فتح ناعمة وواضحة
      happy:     [[587, 659, 0.06, 0.55, 0.01], [880, 987, 0.09, 0.52, 0]],
      // نبضة انتظار واضحة تشبه قطرة ماء
      thinking:  [[523, 622, 0.08, 0.55, 0]],
      // نقرة كتابة زجاجية واضحة وخفيفة
      writing:   [[980, 1046, 0.02, 0.35, 0]],
      // نغمة اكتمال راقية ومتناغمة (Major Chord)
      complete:  [[523, 523, 0.06, 0.50, 0.01], [659, 659, 0.06, 0.50, 0.01], [784, 1046, 0.13, 0.60, 0]],
      // تنبيه خطأ هادئ وواضح
      error:     [[392, 349, 0.10, 0.55, 0.015], [329, 293, 0.14, 0.52, 0]],
      // التقاط واضح عند السحب (Pop ناعم)
      dragStart: [[480, 680, 0.045, 0.50, 0]],
      // إفلات ناعم وواضح (Tap هادئ)
      dragEnd:   [[620, 440, 0.045, 0.48, 0]]
    };
    if (sounds[kind]) playMobileWav(sounds[kind]);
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
    document.querySelectorAll('#ai-fab, .assistant-title-icon').forEach((el) => {
      el.dataset.state = status;
    });
    const subtitle = document.querySelector('.assistant-title-wrap p');
    if (subtitle) subtitle.textContent = labels[status] || labels.idle;
    if (resetAfter > 0) {
      assistantStatusTimer = setTimeout(() => setAssistantVisualState('idle'), resetAfter);
    }
  }

   function clickSound() {
    if (!soundAllowed()) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      audioCtx = audioCtx || new Ctx();
      if (audioCtx.state !== 'running') audioCtx.resume().catch(() => {});
      // نقرة زجاجية فائقة النعومة والهدوء
      tone(760, 520, 0.045, 0.02);
    } catch {}
  }

    function moveSound() {
    if (!audioCtx || audioCtx.state !== 'running' || !soundAllowed()) return;
    if (state.activeView === 'assistant' || Date.now() - lastMoveSound < 45000) return;
    lastMoveSound = Date.now();
    try {
      tone(330, 440, 0.14, 0.045);
    } catch {}
  }

  function setupSounds() {
    document.addEventListener('pointerdown', resumeAudioFromGesture, { passive: true });
    document.addEventListener('touchstart', resumeAudioFromGesture, { passive: true });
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
      if (e.target.closest('#ai-fab')) return;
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
    const callout = $('ai-fab-callout');
    let calloutShowTimer = 0;
    let calloutHideTimer = 0;
    let assistantOpenedInSession = false;

    const syncCalloutDir = (pt) => {
      if (!callout) return;
      const vw = document.documentElement.clientWidth || window.innerWidth;
      const centerX = (pt?.x ?? 0) + SIZE / 2;
      fab.dataset.calloutDir = centerX > vw / 2 ? 'left' : 'right';
    };

     const hideCallout = ({ stopFuture = false, reschedule = false } = {}) => {
      const wasVisible = fab.classList.contains('has-callout');
      clearTimeout(calloutHideTimer);
      fab.classList.remove('has-callout');
      if (stopFuture) {
        clearTimeout(calloutShowTimer);
        assistantOpenedInSession = true;
        return;
      }
      if (wasVisible || reschedule) {
        clearTimeout(calloutShowTimer);
        scheduleCallout(20000);
      }
    };

    const scheduleCallout = (delayMs) => {
      clearTimeout(calloutShowTimer);
      if (!callout || assistantOpenedInSession) return;
      calloutShowTimer = setTimeout(() => {
        if (assistantOpenedInSession || document.hidden || state.activeView !== 'home' || document.body.classList.contains('assistant-mode')) {
          scheduleCallout(20000);
          return;
        }
        const ae = document.activeElement;
        if ((ae && /^(input|select|textarea)$/i.test(ae.tagName)) || $('nb-sheet')) {
          scheduleCallout(20000);
          return;
        }
        if (dragPointerId !== null || fab.classList.contains('is-scrolling') || fab.classList.contains('is-away')) {
          scheduleCallout(20000);
          return;
        }
        syncCalloutDir(current);
        fab.classList.add('has-callout');
        clearTimeout(calloutHideTimer);
        calloutHideTimer = setTimeout(() => {
          fab.classList.remove('has-callout');
          scheduleCallout(20000);
        }, 4500);
      }, delayMs);
    };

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
            syncCalloutDir(pt);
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
            hideCallout({ stopFuture: true });
      setAssistantVisualState('complete', 1200);
      assistantSound('happy');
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
      try { fab.setPointerCapture(e.pointerId); } catch {}
    });

    fab.addEventListener('pointermove', (e) => {
      if (dragPointerId !== e.pointerId || !dragOrigin) return;
      const dx = e.clientX - dragOrigin.pointerX;
      const dy = e.clientY - dragOrigin.pointerY;
      if (!dragMoved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      if (!dragMoved) assistantSound('dragStart');
            hideCallout({ reschedule: true });
      dragMoved = true;
      e.preventDefault();
      fab.classList.add('is-dragging');
      const next = clampPoint({ x: dragOrigin.x + dx, y: dragOrigin.y + dy });
      fab.style.setProperty('--fab-x', `${next.x}px`);
      fab.style.setProperty('--fab-y', `${next.y}px`);
      current = next;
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
        assistantSound('dragEnd');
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
      openAssistant();
      release(15000);
    });

    window.addEventListener('scroll', () => {
      fab.classList.add('is-scrolling');
            hideCallout();
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => {
        fab.classList.remove('is-scrolling');
        reposition(true);
      }, 180);
    }, { passive: true });

    const onLayoutChange = () => {
            if (document.activeElement && /^(input|select|textarea)$/i.test(document.activeElement.tagName)) {
        hideCallout();
      }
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
        scheduleCallout(5000);
  }

  /* 12. نقطة الانطلاق (Initialization) */
  async function init() {
    setupEvents();
    setupTheme();
    setupFontSize();
    setupInstall();
    setupServiceWorker();
    setupAIAssistant();
    setupAssistantFab();
    setupSounds();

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
        renderPharmacies();
      renderHomePharmacies();
      const n = nbSaved();
      if (n) {
        renderHomeWater($('home-water'), n);
        renderWaterDetail($('water-detail'), n);
      }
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

    setInterval(() => {
      if (!document.hidden && navigator.onLine !== false) refresh({ silent: true });
    }, 300000);
  }
   init().catch(() => {
    if ($('status-bar')) {
      $('status-bar').textContent = 'حدث خطأ أثناء تشغيل التطبيق. حاول تحديث الصفحة.';
    }
  });

  /* ميزة رأيك يهمنا (رسالة واحدة كل 24 ساعة) */
  
  (function initFeedback() {
    const openBtn = $('open-feedback-btn');
    const dialog = $('feedback-dialog');
    const input = $('feedback-input');
    const status = $('feedback-status');
    const sendBtn = $('feedback-send-btn');
    const cancelBtn = $('feedback-cancel-btn');
    if (!openBtn || !dialog || !input || !sendBtn || !cancelBtn) return;

    const LOCK_KEY = 'jeroud-feedback-last';
    const DAY_MS = 24 * 60 * 60 * 1000;
    const CHECK_SVG =
      '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-4px;margin-inline-end:6px;color:var(--pharm)" aria-hidden="true">' +
      '<polyline points="20 6 9 17 4 12"/></svg>';

    const remainingHours = () => {
      try {
        const last = Number(localStorage.getItem(LOCK_KEY) || 0);
        const diff = Date.now() - last;
        if (last && diff < DAY_MS) return Math.ceil((DAY_MS - diff) / (60 * 60 * 1000));
      } catch {}
      return 0;
    };

    const getVisitorId = () => {
      try {
        let vid = localStorage.getItem('jeroud-visitor-id');
        if (!vid) {
          vid = 'v_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
          localStorage.setItem('jeroud-visitor-id', vid);
        }
        return vid;
      } catch {
        return '';
      }
    };

    openBtn.addEventListener('click', () => {
      const waitHrs = remainingHours();
      status.textContent = '';
      if (waitHrs > 0) {
        input.value = '';
        input.disabled = true;
        sendBtn.disabled = true;
        status.textContent = `شكراً لمساهمتك! يمكنك إرسال ملاحظة جديدة بعد ${waitHrs} ساعة.`;
      } else {
        input.disabled = false;
        sendBtn.disabled = false;
      }
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    });

    cancelBtn.addEventListener('click', () => {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
    });

    sendBtn.addEventListener('click', async () => {
      const msg = input.value.trim();
      if (msg.length < 3) {
        status.textContent = 'يرجى كتابة ملاحظة واضحة (3 أحرف على الأقل).';
        return;
      }

      sendBtn.disabled = true;
      status.textContent = 'جارٍ الإرسال...';

      try {
                const endpoint = `${String(CFG?.WORKER_URL || '').replace(/\/+$/, '')}/feedback`;
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: msg, visitor_id: getVisitorId() })
        });
        const data = await res.json().catch(() => ({}));

        if (res.ok && data.ok) {
          try { localStorage.setItem(LOCK_KEY, String(Date.now())); } catch {}
          input.value = '';
          status.innerHTML = `${CHECK_SVG}<span>تم إرسال ملاحظتك بنجاح، شكراً لاهتمامك.</span>`;
          setTimeout(() => {
            if (typeof dialog.close === 'function') dialog.close();
            else dialog.removeAttribute('open');
          }, 1400);
        } else {
          if (res.status === 429) {
            try { localStorage.setItem(LOCK_KEY, String(Date.now())); } catch {}
          }
          status.textContent = data.error || 'تعذر الإرسال حالياً، حاول لاحقاً.';
          sendBtn.disabled = false;
        }
      } catch {
        status.textContent = 'تعذر الاتصال بالخادم، تحقق من الإنترنت.';
        sendBtn.disabled = false;
      }
    });
  })();
     /* 13. نظام الإشعارات الفورية (Web Push + ربط تلقائي بالحي + الإشعار العائم + النغمة الأنيقة) */
  (function initWebPush() {
    const toggleBtn = $('push-toggle-btn');
    const scopeBtn = $('push-scope-btn');
    const statusEl = $('push-status-text');
    const toastEl = $('floating-push-toast');
    const toastTitle = $('fpt-title');
    const toastText = $('fpt-text');
    const toastClose = $('fpt-close');
    if (!toggleBtn || !statusEl) return;

    const SCOPE_KEY = 'jeroud-push-all-sections';
    let pendingAutoSubscribe = false;

    const isAllSections = () => {
      try { return localStorage.getItem(SCOPE_KEY) === '1'; } catch { return false; }
    };
    const setAllSections = (val) => {
      try { localStorage.setItem(SCOPE_KEY, val ? '1' : '0'); } catch {}
    };

    const playDopamineChime = () => {
      try {
        if (localStorage.getItem('jeroud-sound') === 'off') return;
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const now = ctx.currentTime;
        const notes = new Array(587.33, 739.99, 880.0);
        notes.forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now + idx * 0.09);
          gain.gain.setValueAtTime(0.0001, now + idx * 0.09);
          gain.gain.exponentialRampToValueAtTime(0.08, now + idx * 0.09 + 0.03);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.09 + 0.45);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + idx * 0.09);
          osc.stop(now + idx * 0.09 + 0.48);
        });
      } catch {}
    };

    let toastTimer = null;
    const showFloatingToast = (title, body, targetUrl) => {
      playDopamineChime();
      if (!toastEl || !toastTitle || !toastText) return;
      toastTitle.textContent = title || 'خدمات جيرود';
      toastText.textContent = body || '';
      toastEl.dataset.url = targetUrl || './#water';
      toastEl.hidden = false;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { toastEl.hidden = true; }, 5500);
    };

    if (toastClose) {
      toastClose.addEventListener('click', (e) => {
        e.stopPropagation();
        clearTimeout(toastTimer);
        if (toastEl) toastEl.hidden = true;
      });
    }
    if (toastEl) {
      toastEl.addEventListener('click', () => {
        const u = toastEl.dataset.url || './#water';
        toastEl.hidden = true;
        if (u.includes('#pharmacies')) document.querySelector('[data-nav="pharmacies"]')?.click();
        else if (u.includes('#water')) document.querySelector('[data-nav="water"]')?.click();
      });
    }

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', (event) => {
        if (event.data?.type === 'JEROUD_PUSH_RECEIVED') {
          showFloatingToast(event.data.title, event.data.body, event.data.url);
        }
      });
    }

    const workerBase = () => String(CFG?.WORKER_URL || '').replace(/\/+$/, '');

    const urlBase64ToUint8Array = (base64String) => {
      const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
      const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
      const rawData = atob(base64);
      const outputArray = new Uint8Array(rawData.length);
      for (let i = 0; i < rawData.length; ++i) outputArray[i] = rawData.charCodeAt(i);
      return outputArray;
    };

    const getReg = async () => {
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) return null;
      return (await navigator.serviceWorker.getRegistration()) || (await navigator.serviceWorker.ready);
    };

    const syncSubscription = async (sub) => {
      const base = workerBase();
      if (!base || !sub) return false;
      const res = await fetch(`${base}/push/subscribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subscription: sub.toJSON(),
          hood: savedHood() || '',
          section: nbSaved() || '',
          allSections: isAllSections()
        })
      });
      return res.ok;
    };
    const refreshUI = async () => {
      const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

      if (!('Notification' in window) || !('PushManager' in window)) {
        statusEl.textContent = isIOS && !isStandalone
          ? 'لتفعيل الإشعارات على أجهزة آيفون، أضف التطبيق إلى الشاشة الرئيسية أولاً.'
          : 'متصفحك الحالي لا يدعم إشعارات الخلفية.';
        toggleBtn.hidden = false;
        toggleBtn.disabled = true;
        if (scopeBtn) scopeBtn.hidden = true;
        return;
      }

      if (Notification.permission === 'denied') {
        statusEl.textContent = 'تم حظر الإشعارات من إعدادات المتصفح. يرجى السماح بها من إعدادات الموقع.';
        toggleBtn.hidden = false;
        toggleBtn.textContent = 'الإشعارات محظورة';
        toggleBtn.disabled = true;
        if (scopeBtn) scopeBtn.hidden = true;
        return;
      }

      const reg = await getReg();
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      const hood = savedHood();
      const sec = nbSaved();
      const all = isAllSections();

      if (sub) {
        toggleBtn.hidden = true;
        statusEl.textContent = all
          ? 'الإشعارات مفعّلة: تصلك مواعيد المياه لكافة أحياء جيرود، والصيدليات المناوبة والتنبيهات.'
          : hood
            ? `الإشعارات مفعّلة: تصلك مواعيد حي (${hood}) قبل ساعة وعند البدء، والصيدليات المناوبة.`
            : sec
              ? `الإشعارات مفعّلة: تصلك مواعيد (${sec}) والصيدليات المناوبة.`
              : 'الإشعارات مفعّلة، اختر حيّك من الأعلى لتصلك مواعيده.';
        if (scopeBtn) {
          scopeBtn.hidden = false;
          scopeBtn.textContent = all
            ? 'نطاق التنبيهات: كافة أحياء وأقسام جيرود (اضغط للتخصيص لحيّك فقط)'
            : `نطاق التنبيهات: حيّك (${hood || sec || 'المحدد'}) فقط (اضغط لتشمل كافة جيرود)`;
        }
      } else {
        statusEl.textContent = 'تنبيه قبل دور المياه في حيّك بساعة وعند البدء، وقبل الصيدليات المناوبة بساعة.';
        toggleBtn.hidden = false;
        toggleBtn.textContent = 'تفعيل الإشعارات';
        toggleBtn.className = 'primary-button';
        toggleBtn.disabled = false;
        if (scopeBtn) scopeBtn.hidden = true;
      }
    };

    const startSubscribeFlow = async () => {
      const hood = savedHood();
      const sec = nbSaved();
      if (!hood && !sec && !isAllSections()) {
        pendingAutoSubscribe = true;
        openPicker(false);
        return;
      }

      toggleBtn.disabled = true;
      try {
        const reg = await getReg();
        if (!reg) throw new Error('SW_UNAVAILABLE');
        const existingSub = await reg.pushManager.getSubscription();
        if (existingSub) {
          await syncSubscription(existingSub);
          await refreshUI();
          return;
        }

        const perm = await Notification.requestPermission();
        if (perm !== 'granted') {
          await refreshUI();
          return;
        }

        statusEl.textContent = 'جارٍ تفعيل الإشعارات...';
        const base = workerBase();
        const keyRes = await fetch(`${base}/push/key`);
        const keyData = await keyRes.json();
        if (!keyData?.ok || !keyData?.publicKey) throw new Error('KEY_ERROR');

        const newSub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(keyData.publicKey)
        });

        const saved = await syncSubscription(newSub);
        if (!saved) throw new Error('SAVE_ERROR');
        playDopamineChime();
        await refreshUI();
      } catch {
        statusEl.textContent = 'تعذر تفعيل الإشعارات حالياً، تأكد من الاتصال بالإنترنت وحاول مجدداً.';
        toggleBtn.disabled = false;
      }
    };

    toggleBtn.addEventListener('click', startSubscribeFlow);

    if (scopeBtn) {
      scopeBtn.addEventListener('click', async () => {
        scopeBtn.disabled = true;
        const nextVal = !isAllSections();
        setAllSections(nextVal);
        try {
          const reg = await getReg();
          const sub = reg ? await reg.pushManager.getSubscription() : null;
          if (sub) {
            await syncSubscription(sub);
            playDopamineChime();
          }
        } catch {}
        scopeBtn.disabled = false;
        await refreshUI();
      });
    }

    document.addEventListener('jyr:nb-chosen', async () => {
      if (pendingAutoSubscribe) {
        pendingAutoSubscribe = false;
        if (savedHood() || nbSaved()) {
          await startSubscribeFlow();
          return;
        }
      }
      try {
        const reg = await getReg();
        const sub = reg ? await reg.pushManager.getSubscription() : null;
        if (sub) await syncSubscription(sub);
      } catch {}
      await refreshUI();
    });

    refreshUI();
  })();
    /* 13. نظام الإشعارات الفورية عبر Firebase Cloud Messaging (FCM) */
  (function initWebPush() {
    const toggleBtn = $('push-toggle-btn');
    const scopeBtn = $('push-scope-btn');
    const statusEl = $('push-status-text');
    const toastEl = $('floating-push-toast');
    const toastTitle = $('fpt-title');
    const toastText = $('fpt-text');
    const toastClose = $('fpt-close');
    if (!toggleBtn || !statusEl) return;

    const SCOPE_KEY = 'jeroud-push-all-sections';
    const TOKEN_KEY = 'jeroud-fcm-token';
    const VAPID_PUBLIC = 'BELChO6vIcH3V_gHIUyC93Wc-pTZExA43E1tFxQBR7MpY88mIzNWTAWjjMt62IVolZ25mbhYjJpcKm2LNgL-9V8';
    let pendingAutoSubscribe = false;

    const FIREBASE_CFG = {
      apiKey: 'AIzaSyCuKMDvotgBUxqmz8WjmDddicNGlyZGU0E',
      authDomain: 'moc.ppaesaberif.duoriaj'.split('').reverse().join(''),
      projectId: 'jairoud',
      storageBucket: 'jairoud.firebasestorage.app',
      messagingSenderId: '872733832303',
      appId: '1:872733832303:web:623268d993479318b7099a'
    };

    const isAllSections = () => {
      try { return localStorage.getItem(SCOPE_KEY) === '1'; } catch { return false; }
    };
    const setAllSections = (val) => {
      try { localStorage.setItem(SCOPE_KEY, val ? '1' : '0'); } catch {}
    };
    const getSavedToken = () => {
      try { return localStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; }
    };
    const setSavedToken = (t) => {
      try { localStorage.setItem(TOKEN_KEY, t || ''); } catch {}
    };

    const playDopamineChime = () => {
      try {
        if (localStorage.getItem('jeroud-sound') === 'off') return;
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const now = ctx.currentTime;
        const notes = new Array(587.33, 739.99, 880.0);
        notes.forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now + idx * 0.09);
          gain.gain.setValueAtTime(0.0001, now + idx * 0.09);
          gain.gain.exponentialRampToValueAtTime(0.08, now + idx * 0.09 + 0.03);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.09 + 0.45);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + idx * 0.09);
          osc.stop(now + idx * 0.09 + 0.48);
        });
      } catch {}
    };

    let toastTimer = null;
    const showFloatingToast = (title, body, targetUrl) => {
      playDopamineChime();
      if (!toastEl || !toastTitle || !toastText) return;
      toastTitle.textContent = title || 'خدمات جيرود';
      toastText.textContent = body || '';
      toastEl.dataset.url = targetUrl || './#water';
      toastEl.hidden = false;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { toastEl.hidden = true; }, 5500);
    };

    if (toastClose) {
      toastClose.addEventListener('click', (e) => {
        e.stopPropagation();
        clearTimeout(toastTimer);
        if (toastEl) toastEl.hidden = true;
      });
    }
    if (toastEl) {
      toastEl.addEventListener('click', () => {
        const u = toastEl.dataset.url || './#water';
        toastEl.hidden = true;
        if (u.includes('#pharmacies')) document.querySelector('[data-nav="pharmacies"]')?.click();
        else if (u.includes('#water')) document.querySelector('[data-nav="water"]')?.click();
      });
    }

    let fcmMessaging = null;
    try {
      if (window.firebase && !firebase.apps.length) {
        firebase.initializeApp(FIREBASE_CFG);
      }
      if (window.firebase && firebase.messaging) {
        fcmMessaging = firebase.messaging();
        fcmMessaging.onMessage((payload) => {
          const title = payload.notification?.title || payload.data?.title || 'خدمات جيرود';
          const body = payload.notification?.body || payload.data?.body || '';
          const url = payload.data?.url || './#water';
          showFloatingToast(title, body, url);
        });
      }
    } catch {}
    const workerBase = () => String(CFG?.WORKER_URL || '').replace(/\/+$/, '');

    const syncTokenWithWorker = async (token) => {
      const base = workerBase();
      if (!base || !token) return false;
      const res = await fetch(`${base}/push/subscribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fcmToken: token,
          hood: savedHood() || '',
          section: nbSaved() || '',
          allSections: isAllSections()
        })
      });
      return res.ok;
    };

    const refreshUI = async () => {
      const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

      if (!('Notification' in window) || !('serviceWorker' in navigator)) {
        statusEl.textContent = isIOS && !isStandalone
          ? 'لتفعيل الإشعارات على أجهزة آيفون، أضف التطبيق إلى الشاشة الرئيسية أولاً.'
          : 'متصفحك الحالي لا يدعم إشعارات الخلفية.';
        toggleBtn.hidden = false;
        toggleBtn.disabled = true;
        if (scopeBtn) scopeBtn.hidden = true;
        return;
      }

      if (Notification.permission === 'denied') {
        statusEl.textContent = 'تم حظر الإشعارات من إعدادات المتصفح. يرجى السماح بها من إعدادات الموقع.';
        toggleBtn.hidden = false;
        toggleBtn.textContent = 'الإشعارات محظورة';
        toggleBtn.disabled = true;
        if (scopeBtn) scopeBtn.hidden = true;
        return;
      }

      const token = getSavedToken();
      const hood = savedHood();
      const sec = nbSaved();
      const all = isAllSections();

      if (Notification.permission === 'granted' && token) {
        toggleBtn.hidden = true;
        statusEl.textContent = all
          ? 'الإشعارات مفعّلة: تصلك مواعيد المياه لكافة أحياء جيرود، والصيدليات المناوبة والتنبيهات.'
          : hood
            ? `الإشعارات مفعّلة: تصلك مواعيد حي (${hood}) قبل ساعة وعند البدء، والصيدليات المناوبة.`
            : sec
              ? `الإشعارات مفعّلة: تصلك مواعيد (${sec}) والصيدليات المناوبة.`
              : 'الإشعارات مفعّلة، اختر حيّك من الأعلى لتصلك مواعيده.';
        if (scopeBtn) {
          scopeBtn.hidden = false;
          scopeBtn.textContent = all
            ? 'نطاق التنبيهات: كافة أحياء وأقسام جيرود (اضغط للتخصيص لحيّك فقط)'
            : `نطاق التنبيهات: حيّك (${hood || sec || 'المحدد'}) فقط (اضغط لتشمل كافة جيرود)`;
        }
      } else {
        statusEl.textContent = 'تنبيه قبل دور المياه في حيّك بساعة وعند البدء، وقبل الصيدليات المناوبة بساعة.';
        toggleBtn.hidden = false;
        toggleBtn.textContent = 'تفعيل الإشعارات';
        toggleBtn.className = 'primary-button';
        toggleBtn.disabled = false;
        if (scopeBtn) scopeBtn.hidden = true;
      }
    };

    const startSubscribeFlow = async () => {
      const hood = savedHood();
      const sec = nbSaved();
      if (!hood && !sec && !isAllSections()) {
        pendingAutoSubscribe = true;
        openPicker(false);
        return;
      }

      toggleBtn.disabled = true;
      try {
        if (!fcmMessaging) throw new Error('FCM_UNAVAILABLE');
        const perm = await Notification.requestPermission();
        if (perm !== 'granted') {
          await refreshUI();
          return;
        }

        statusEl.textContent = 'جارٍ تفعيل الإشعارات...';
        const swReg = await navigator.serviceWorker.register('./firebase-messaging-sw.js');
        await navigator.serviceWorker.ready;

        const token = await fcmMessaging.getToken({
          vapidKey: VAPID_PUBLIC,
          serviceWorkerRegistration: swReg
        });

        if (!token) throw new Error('NO_TOKEN');
        setSavedToken(token);

        const saved = await syncTokenWithWorker(token);
        if (!saved) throw new Error('SAVE_ERROR');

        playDopamineChime();
        await refreshUI();
      } catch {
        statusEl.textContent = 'تعذر تفعيل الإشعارات حالياً، تأكد من الاتصال بالإنترنت وحاول مجدداً.';
        toggleBtn.disabled = false;
      }
    };

    toggleBtn.addEventListener('click', startSubscribeFlow);

    if (scopeBtn) {
      scopeBtn.addEventListener('click', async () => {
        scopeBtn.disabled = true;
        const nextVal = !isAllSections();
        setAllSections(nextVal);
        try {
          const token = getSavedToken();
          if (token) {
            await syncTokenWithWorker(token);
            playDopamineChime();
          }
        } catch {}
        scopeBtn.disabled = false;
        await refreshUI();
      });
    }

    document.addEventListener('jyr:nb-chosen', async () => {
      if (pendingAutoSubscribe) {
        pendingAutoSubscribe = false;
        if (savedHood() || nbSaved()) {
          await startSubscribeFlow();
          return;
        }
      }
      try {
        const token = getSavedToken();
        if (token) await syncTokenWithWorker(token);
      } catch {}
      await refreshUI();
    });

    if (Notification.permission === 'granted' && getSavedToken() && fcmMessaging) {
      navigator.serviceWorker.register('./firebase-messaging-sw.js').then(async (swReg) => {
        const freshToken = await fcmMessaging.getToken({
          vapidKey: VAPID_PUBLIC,
          serviceWorkerRegistration: swReg
        }).catch(() => '');
        if (freshToken && freshToken !== getSavedToken()) {
          setSavedToken(freshToken);
          await syncTokenWithWorker(freshToken);
        }
      }).catch(() => {});
    }

    refreshUI();
  })();
 })();
