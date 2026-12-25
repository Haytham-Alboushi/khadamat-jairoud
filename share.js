(() => {
  'use strict';

  const SHARE_ICON =
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/>' +
    '<line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>' +
    '</svg>';

  const APP_URL = ['https://', 'haytham-alboushi.', 'github.io', '/khadamat-jairoud/'].join('');
  const WA_BASE = ['https://', 'wa.me', '/?text='].join('');

  const CARD_SELECTORS = [
    '#water-detail .item-card',
    '#water-detail article',
    '#water-detail .water-card',
    '#home-water .item-card',
    '#home-water article',
    '#pharmacy-list .item-card',
    '#pharmacy-list .pharmacy-card',
    '#pharmacy-list article',
    '#home-pharmacies .item-card',
    '#home-pharmacies .pharmacy-card',
    '#home-pharmacies article',
    '#emergency-list .item-card'
  ].join(', ');

   const NO_DATA_PATTERN = /(لا يوجد|لا توجد|لا تتوفر|لم يُحدد|لم يحدد|لم يتم تحديد|غير مسجل|غير مجدول|ليس لحيك|ليس لقسمك|ليس لـ)/i;
  const TIME_PATTERN = /(\d{1,2}:\d{2}|صباحاً|صباحا|مساءً|مساء|ظهراً|ليلاً|منتصف الليل)/;
  const PHONE_PATTERN = /(الهاتف|هاتف|موبايل|09\d{7,}|011\d{6,})/i;
  const PHARMACY_BOXES = '#pharmacy-list, #home-pharmacies';
  const INLINE_TAGS = /^(B|STRONG|EM|I|U|BDI|BDO|MARK)$/;

  // تسميات الحقول كما قد تظهر داخل بطاقة الصيدلية
  const FIELD_LABELS = {
    name: 'اسم الصيدلية|الاسم',
    area: 'الحي|المنطقة',
    address: 'العنوان|الموقع',
    date: 'تاريخ المناوبة|التاريخ',
    start: 'وقت البداية|وقت البدء|بداية المناوبة|البداية|من الساعة|تبدأ',
    end: 'وقت النهاية|وقت الانتهاء|نهاية المناوبة|النهاية|إلى الساعة|حتى الساعة|تنتهي',
    phone: 'رقم الهاتف|الهاتف|هاتف|رقم الموبايل|موبايل'
  };
  const ANY_LABEL = new RegExp(`^(${Object.values(FIELD_LABELS).join('|')})\\s*[:：]?$`);

  const CLOCK = /\d{1,2}:\d{2}(?:\s*(?:صباحاً|صباحا|مساءً|مساءا|مساء|ظهراً|ليلاً|ص|م)(?!\p{L}))?/gu;
  const DATE_VALUE = /\d{4}[-\/.]\d{1,2}[-\/.]\d{1,2}|\d{1,2}[-\/.]\d{1,2}[-\/.]\d{2,4}|\d{1,2}\s+(?:كانون|شباط|آذار|نيسان|أيار|حزيران|تموز|آب|أيلول|تشرين|يناير|فبراير|مارس|أبريل|مايو|يونيو|يوليو|أغسطس|سبتمبر|أكتوبر|نوفمبر|ديسمبر)/;
  const PHONE_VALUE = /(?<!\d)(?:\+963[\d\s-]{7,11}\d|09\d{2}[\s-]?\d{3}[\s-]?\d{3}|011[\s-]?\d{6,7})(?!\d)/;

  // تحويل الأرقام العربية إلى لاتينية لأغراض المطابقة
  function toLatinDigits(text) {
    return text.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
  }

  // استخراج الأسطر من البنية نفسها، لأن innerText على نسخة غير معروضة لا يحفظ الأسطر
  function extractLines(root) {
    let text = '';
    const walk = (node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        text += node.nodeValue.replace(/\s+/g, ' ');
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const isBlock = !INLINE_TAGS.test(node.tagName);
      if (isBlock) text += '\n';
      node.childNodes.forEach(walk);
      if (isBlock) text += '\n';
    };
    walk(root);

    const lines = [];
    text.split(/[\n•|·]/).map((l) => l.trim()).filter(Boolean).forEach((line) => {
      // دمج التسمية المنفصلة مع قيمتها: "الحي:" ثم "القصور"
      const prev = lines[lines.length - 1];
      const bare = prev && prev.replace(/^[^\p{L}\p{N}]+/u, '');
      if (prev && (/[:：]$/.test(prev) || ANY_LABEL.test(bare))) {
        lines[lines.length - 1] = `${prev.replace(/\s*[:：]$/, '')}: ${line}`;
      } else {
        lines.push(line);
      }
    });
    return lines;
  }

  function formatPharmacyMessage(card) {
    const clone = card.cloneNode(true);
    const telLink = clone.querySelector('a[href^="tel:"]');
    let phone = telLink ? telLink.getAttribute('href').replace(/^tel:/i, '').trim() : '';

    clone.querySelectorAll('.item-actions, .wa-share-btn, button, a[href^="tel:"], svg, script, style, [hidden]')
      .forEach((el) => el.remove());
    // الروابط الأخرى: نحذف روابط الإجراءات فقط، لأن العنوان أو الاسم قد يكون رابطاً
    clone.querySelectorAll('a').forEach((a) => {
      if (/^\s*(اتصال|اتصل|مشاركة|الخريطة|الاتجاهات)/.test(a.textContent)) a.remove();
    });

    const data = {};
    const heading = clone.querySelector('h1, h2, h3, h4, h5, h6, .item-title, .pharmacy-name');
    if (heading) data.name = heading.textContent.replace(/\s+/g, ' ').trim();

    const badgeTexts = new Set();
    clone.querySelectorAll('.badge').forEach((el) => extractLines(el).forEach((l) => badgeTexts.add(l)));

    const extras = [];
    extractLines(clone).forEach((raw) => {
      const line = raw.replace(/^[^\p{L}\p{N}+]+/u, '');
      if (!line || line === data.name || NO_DATA_PATTERN.test(line)) return;
      const latin = toLatinDigits(line);

      // 1) حقل له تسمية صريحة
      for (const [key, labels] of Object.entries(FIELD_LABELS)) {
        const match = line.match(new RegExp(`^(?:${labels})(?:\\s*[:：]\\s*|\\s+(?=[\\d٠-٩+]))(.+)$`));
        if (match) {
          if (key === 'phone') phone = phone || match[1].trim();
          else data[key] = data[key] || match[1].trim();
          return;
        }
      }

      // 2) استنتاج من شكل القيمة
      const times = latin.match(CLOCK) || [];
      const date = latin.match(DATE_VALUE);
      const tel = latin.match(PHONE_VALUE);
      if (times.length >= 2 || date || tel) {
        if (times.length >= 2) {
          data.start = data.start || times[0];
          data.end = data.end || times[1];
        }
        if (date) data.date = data.date || (times.length ? date[0] : line);
        if (tel) phone = phone || tel[0];
        return;
      }
      if (!data.name && /صيدلية/.test(line) && !/مناوب[ةه]?\s+(اليوم|الليلة)/.test(line)) {
        data.name = line;
      } else if (!data.area && /^(حي|الحي)\s/.test(line)) {
        data.area = line.replace(/^(حي|الحي)\s+/, '');
      } else if (!data.address && /(شارع|جانب|بجانب|قرب|مقابل|ساحة|دوار|طريق)/.test(line)) {
        data.address = line;
      } else if (!badgeTexts.has(raw)) {
        extras.push(line);
      }
    });

    if (!data.name) data.name = extras.shift();
    if (!data.name) return '';

    const rows = [
      ['🏥 الصيدلية', data.name],
      ['🏘️ الحي', data.area],
      ['📍 العنوان', data.address],
      ['📅 تاريخ المناوبة', data.date],
      ['🕘 وقت البداية', data.start],
      ['🕗 وقت النهاية', data.end],
      ['📞 الهاتف', phone]
    ].filter(([, value]) => value)
      .map(([label, value]) => `${label}: ${value}`);

    if (extras.length) rows.push('', ...extras.map((l) => `ℹ️ ${l}`));

    return wrapMessage('💊 *صيدلية مناوبة - خدمات جيرود*', rows);
  }

  function wrapMessage(title, lines) {
    return [
      title,
      '',
      lines.join('\n'),
      '',
      '🤖 اسأل المساعد الذكي عن مواعيد المياه والصيدليات والأرقام عبر تطبيق خدمات جيرود:',
      APP_URL
    ].join('\n');
  }

  function isCardEmpty(el) {
    if (!el || el.querySelector('.skeleton-loader, .empty-state')) return true;
    let txt = (el.innerText || '').trim();

    if (el.closest(PHARMACY_BOXES)) {
      txt = extractLines(el)
        .filter((l) => !(/(هاتف|موبايل|العنوان|الحي)/.test(l) && NO_DATA_PATTERN.test(l)))
        .join('\n');
      txt = toLatinDigits(txt);
    }

    const isHomeWater = el.id === 'home-water' || Boolean(el.closest('#home-water'));
    if (isHomeWater) {
      txt = extractLines(el)
        .filter((l) => !/(ليس لحيك|ليس لقسمك|ليس لـ)/.test(l))
        .join('\n');
    }

    if (!txt || NO_DATA_PATTERN.test(txt) || !/\d/.test(txt)) return true;

    const isAnyWater = isHomeWater || el.id === 'water-detail' || Boolean(el.closest('#water-detail'));
    if (isAnyWater && !TIME_PATTERN.test(txt)) return true;

    return false;
  }

    function formatWaterShareMessage(lines) {
    const clean = [];
    const endLine = lines.find((l) => /^تنتهي\s+/.test(l));
    const startLine = lines.find((l) => /^بدأت\s+/.test(l));
    const remLine = lines.find((l) => /^متبقي\s+/.test(l));
    const cityNowLine = lines.find((l) => /^تضخ الآن(?:\s+في)?\s*:/.test(l));
    const cityNextLine = lines.find((l) => /^الدور القادم\s*:/.test(l));

    if (cityNowLine) {
      clean.push(cityNowLine.replace(/^تضخ الآن(?:\s+في)?\s*:/, 'دور المياه الآن:'));
      if (startLine && endLine) {
        clean.push(`من ${startLine.replace(/^بدأت\s+/, '')} حتى ${endLine.replace(/^تنتهي\s+/, '')}`);
      } else if (endLine) {
        clean.push(endLine);
      }
      if (remLine) clean.push(remLine);
      return wrapMessage('💧 *مواعيد المياه - خدمات جيرود*', clean);
    }

    if (endLine) {
      const hood = lines[0] && !/^القسم\s+/.test(lines[0]) ? lines[0] : '';
      const sec = document.getElementById('home-nb-name')?.textContent?.trim();
      const secTag = sec && !/لم يُحدَّد/.test(sec) && !hood.includes(sec) ? ` (${sec})` : '';
      if (hood) clean.push(`دور المياه الآن: ${hood}${secTag}`);
      if (startLine) {
        clean.push(`من ${startLine.replace(/^بدأت\s+/, '')} حتى ${endLine.replace(/^تنتهي\s+/, '')}`);
      } else {
        clean.push(endLine);
      }
      if (remLine) clean.push(remLine);
      return wrapMessage('💧 *مواعيد المياه - خدمات جيرود*', clean);
    }

    if (cityNextLine) {
      clean.push(cityNextLine);
      return wrapMessage('💧 *مواعيد المياه - خدمات جيرود*', clean);
    }

    const fallback = lines.filter(
      (l) => !/(ليس لحيك|ليس لقسمك|ليس لـ|لا يوجد ضخ|لم تُضف)/.test(l) &&
             !/^القسم\s+(الأول|الثاني|الثالث|الرابع|الخامس|السادس)$/.test(l)
    );
    if (!fallback.length) return '';
    return wrapMessage('💧 *مواعيد المياه - خدمات جيرود*', fallback);
  }

  function formatCardMessage(card) {
    if (card.closest(PHARMACY_BOXES)) return formatPharmacyMessage(card);

    const clone = card.cloneNode(true);

    let emergencyPhone = '';
    const telLink = clone.querySelector('a[href^="tel:"]');
    if (telLink) {
      emergencyPhone = telLink.getAttribute('href').replace(/^tel:/i, '').trim();
    }

    clone.querySelectorAll('.item-actions, .wa-share-btn, button, a, .badge, .water-progress-wrap, .water-nbs-panel').forEach((el) => el.remove());

    const lines = extractLines(clone);
    const isHomeWater = card.id === 'home-water' || Boolean(card.closest('#home-water'));
    const isWater = isHomeWater || card.id === 'water-detail' || Boolean(card.closest('#water-detail'));

    if (isWater) return formatWaterShareMessage(lines);
    if (!lines.length) return '';

    if (emergencyPhone && !lines.some((l) => l.includes(emergencyPhone))) {
      lines.push(`الهاتف: ${emergencyPhone}`);
    }

    return wrapMessage('📌 *خدمات جيرود*', lines);
  }

  function openWhatsApp(message) {
    const url = WA_BASE + encodeURIComponent(message);
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  const COPY_ICON =
    '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>' +
    '</svg>';

  function addBtnToElement(container) {
    if (!container || container.querySelector('.wa-share-btn, .share-link')) return;
    if (isCardEmpty(container)) return;

    let actions = container.querySelector('.item-actions');
    if (!actions) {
      actions = document.createElement('div');
      actions.className = 'item-actions';
      container.appendChild(actions);
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'secondary-button wa-share-btn';
    btn.innerHTML = `${SHARE_ICON}<span>مشاركة واتساب</span>`;
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const msg = formatCardMessage(container);
      if (msg) openWhatsApp(msg);
    });

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'secondary-button copy-share-btn';
    copyBtn.innerHTML = `${COPY_ICON}<span>نسخ</span>`;
    copyBtn.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const msg = formatCardMessage(container);
      if (!msg) return;
      try {
        await navigator.clipboard.writeText(msg);
        const label = copyBtn.querySelector('span');
        if (label) label.textContent = 'تم النسخ ✓';
        setTimeout(() => { if (label) label.textContent = 'نسخ'; }, 1800);
      } catch {}
    });

    actions.append(btn, copyBtn);
  }

  function attachShareButtons() {
    document.querySelectorAll(CARD_SELECTORS).forEach((card) => {
      // تجاهل العنصر المتداخل داخل بطاقة أخرى حتى لا يتكرر الزر
      if (!card.parentElement.closest(CARD_SELECTORS)) addBtnToElement(card);
    });

    ['home-water', 'water-detail'].forEach((id) => {
      const box = document.getElementById(id);
      if (box && !box.querySelector('.item-card, article, .water-card')) {
        addBtnToElement(box);
      }
    });
  }

  function initShare() {
    attachShareButtons();
    const mainEl = document.getElementById('main');
    if (mainEl) {
      const observer = new MutationObserver(attachShareButtons);
      observer.observe(mainEl, { childList: true, subtree: true });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initShare, { once: true });
  } else {
    initShare();
  }
})();
