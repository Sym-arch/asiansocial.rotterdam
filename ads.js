/* =========================================================
   広告の表示（core.js の後に読み込みます）
     ・イベント一覧（events.html）の一番上のバナー（#adBanner があるページ）
     ・ホームを途中までスクロールしたときのポップアップ（1回の訪問で1回）
   どちらを出すかはサーバー（next_ad）が決め、表示回数が均等になります。
   数えるのは回数だけで、Cookie も人の情報も使いません。
   ========================================================= */
(function () {
  if (!supabaseReady()) return;

  /* 会員のログインには関係ないので、いつも公開用の鍵で呼びます */
  const rpc = (name, body, keepalive) => {
    const s = CONFIG.supabase;
    return fetch(s.url.replace(/\/+$/, '') + '/rest/v1/rpc/' + name, {
      method: 'POST',
      keepalive: Boolean(keepalive),
      headers: { apikey: s.anonKey, Authorization: 'Bearer ' + s.anonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
  };
  const hit = (ad, kind) => rpc('ad_hit', { p_ad: ad.id, p_kind: kind }, true).catch(() => {});

  async function pick(slot) {
    try {
      const res = await rpc('next_ad', { p_slot: slot });
      const ad = res.ok ? (await res.json())[0] : null;
      return ad && /^https?:\/\//i.test(ad.link) ? ad : null;
    } catch { return null; }
  }

  /* オランダでは広告と分かる表示が要るので、小さく「Ad」を添えます */
  const adHTML = ad => `
    <a class="ad__link" href="${esc(ad.link)}" target="_blank" rel="noopener sponsored">
      <img src="${esc(ad.image)}" alt="${esc(ad.advertiser)}">
    </a>
    <span class="ad__tag">Ad</span>`;

  function countClicks(box, ad) {
    const a = box.querySelector('.ad__link');
    a.addEventListener('click', () => hit(ad, 'click'));
    a.addEventListener('auxclick', e => { if (e.button === 1) hit(ad, 'click'); });
  }

  async function banner(box) {
    const ad = await pick('banner');
    if (!ad) return;
    box.innerHTML = `<div class="ad__frame">${adHTML(ad)}</div>`;
    countClicks(box, ad);
    /* 画像が出て、半分以上が画面に入ったときを「表示1回」とします */
    box.querySelector('img').addEventListener('load', () => {
      const seen = new IntersectionObserver(entries => {
        if (entries.some(en => en.intersectionRatio >= .5)) { seen.disconnect(); hit(ad, 'view'); }
      }, { threshold: .5 });
      seen.observe(box);
    });
    box.hidden = false;
  }

  const POP_KEY = 'as_ad_popup';
  const popupSeen = () => { try { return sessionStorage.getItem(POP_KEY); } catch { return null; } };

  function popup() {
    let ad = null, loading = false;
    const onScroll = async () => {
      const room = document.documentElement.scrollHeight - innerHeight;
      if (room <= 0 || scrollY / room < .45 || loading) return;
      /* ログインやレビューの画面が開いている間は、重ねません */
      if (document.querySelector('.modal.is-open')) return;
      loading = true;
      ad = await pick('popup');
      if (!ad) return removeEventListener('scroll', onScroll);
      const img = new Image();
      img.onload = () => {
        if (document.querySelector('.modal.is-open')) { loading = false; return; }
        removeEventListener('scroll', onScroll);
        open(ad);
      };
      img.src = ad.image;
    };
    addEventListener('scroll', onScroll, { passive: true });
  }

  function open(ad) {
    const el = document.createElement('div');
    el.className = 'adpop';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', 'Advertisement');
    el.innerHTML = `<div class="adpop__panel" tabindex="-1">
        <button class="adpop__close" type="button" aria-label="Close">
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
            <path d="M1 1l12 12M13 1L1 13" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
          </svg>
        </button>
        ${adHTML(ad)}
      </div>`;
    const close = () => { el.remove(); removeEventListener('keydown', onKey); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    el.addEventListener('click', e => {
      if (e.target === el || e.target.closest('.adpop__close')) close();
      else if (e.target.closest('.ad__link')) setTimeout(close, 0);
    });
    addEventListener('keydown', onKey);
    document.body.appendChild(el);
    countClicks(el, ad);
    try { sessionStorage.setItem(POP_KEY, '1'); } catch { /* 覚えられなくても出せます */ }
    /* バツに直接合わせると、開いた瞬間に赤い枠が付くので、広告の箱に合わせます */
    el.querySelector('.adpop__panel').focus({ preventScroll: true });
    hit(ad, 'view');
  }

  document.addEventListener('DOMContentLoaded', () => {
    const box = document.getElementById('adBanner');
    if (box) banner(box);
    if (document.body.dataset.adPopup !== undefined && !popupSeen()) popup();
  });
})();
