(() => {
  'use strict';

  const SHARE_ICON =
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/>' +
    '<line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>' +
    '</svg>';

  const APP_URL = ['https://', 'haytham-alboushi.', 'github.io', '/khadamat-jairoud/'].join('');
  const WA_BASE = ['https://', 'wa.me', '/?text='].join('');

  const TARGET_SELECTORS = [
    '#water-detail .item-card',
    '#home-water .item-card',
    '#pharmacy-list .item-card',
    '#home-pharmacies .item-card',
    '#emergency-list .item-card',
    '#home-emergency .item-card'
  ].join(', ');

  const EMPTY_PATTERN = /(لا يوجد|غير مسجل|غير محدد|لا تتوفر|قريباً|انتهى الدور|لم يُحدد|لم يحدد)/i;
  const PHONE_PATTERN = /(الهاتف|هاتف|موبايل|09\d{7,}|011\d{6,})/i;

  function formatCardMessage(card) {
    const isPharmacy = Boolean(card.closest('#pharmacy-list, #home-pharmacies'));
    const clone = card.cloneNode(true);

    let emergencyPhone = '';
    if (!isPharmacy) {
      const telLink = clone.querySelector('a[href^="tel:"]');
      if (telLink) {
        emergencyPhone = telLink.getAttribute('href').replace(/^tel:/i, '').trim();
      }
    }

    clone.querySelectorAll('.item-actions, .wa-share-btn, button, a, .badge').forEach((el) => el.remove());

    const lines = (clone.innerText || '')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => {
        if (!line) return false;
        if (isPharmacy && PHONE_PATTERN.test(line)) return false;
        return true;
      });

    if (!lines.length) return '';

    if (emergencyPhone && !lines.some((l) => l.includes(emergencyPhone))) {
      lines.push(`الهاتف: ${emergencyPhone}`);
    }

    return [
      '📌 *خدمات جيرود*',
      '',
      lines.join('\n'),
      '',
      '🤖 اسأل المساعد الذكي عن مواعيد المياه والصيدليات والأرقام عبر تطبيق خدمات جيرود:',
      APP_URL
    ].join('\n');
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

  function attachShareButtons() {
    document.querySelectorAll(TARGET_SELECTORS).forEach((card) => {
      if (card.querySelector('.wa-share-btn')) return;

      const rawText = card.innerText || '';
      if (!rawText.trim() || EMPTY_PATTERN.test(rawText)) return;

      let actions = card.querySelector('.item-actions');
      if (!actions) {
        actions = document.createElement('div');
        actions.className = 'item-actions';
        card.appendChild(actions);
      }

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'secondary-button wa-share-btn';
      btn.innerHTML = `${SHARE_ICON}<span>مشاركة واتساب</span>`;
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const msg = formatCardMessage(card);
        if (msg) openWhatsApp(msg);
      });

      actions.appendChild(btn);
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
