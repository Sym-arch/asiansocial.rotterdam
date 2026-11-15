/* =========================================================
   Asian Socials — About us (about.html)
   core.js が必要です。

   読み物が中心のページですが、En. のセクションだけは実際の回を
   並べます（events の brand 列が 'en' のもの。以前はホームにあった
   一覧を、説明を移したこちらに合わせて持ってきました）。
   ========================================================= */

/* En. の回だけを、近い順に並べます。1件も無いときは枠ごと隠します
   （空の枠は場所を取るだけで、何も伝えません） */
function renderEnEvents() {
  const box = $('#enEvents');
  if (!box) return;
  const list = upcoming().filter(ev => ev.brand === 'en');
  box.hidden = !list.length;
  if (!list.length) { box.innerHTML = ''; return; }
  box.innerHTML = list.slice(0, 3).map(ev => `
    <a class="en-event" href="${esc(eventUrl(ev.id))}">
      <span class="en-event__img">
        ${ev.image ? `<img src="${esc(ev.image)}" alt="" loading="lazy">` : ''}
      </span>
      <span class="en-event__body">
        <span class="en-event__date">${esc(fmtDate(ev, { weekday: 'short', day: 'numeric', month: 'short' }))}</span>
        <b>${esc(ev.title)}</b>
        <span class="en-event__meta">${esc(fmtTime(ev))} · ${esc(ev.venue)}</span>
      </span>
      <span class="en-event__price">${esc(priceFor(ev).label)}</span>
    </a>`).join('');
  keepLangOnLinks(box);
}

/* Hero 下の写真の帯。全部の回の参加者写真を混ぜ、毎回ちがう順に流します
   （ホームの Our Community と同じ仕組み。community.js が必要です） */
let ABOUT_PHOTOS = null;
async function renderAboutReel() {
  const reel = $('#aboutReel'), track = $('#aboutTrack');
  if (!reel || !track) return;
  if (!ABOUT_PHOTOS) {
    try { ABOUT_PHOTOS = await loadPhotos(null, 300); }
    catch (err) { ABOUT_PHOTOS = []; }
  }
  const pics = ABOUT_PHOTOS.slice();
  for (let i = pics.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pics[i], pics[j]] = [pics[j], pics[i]];
  }
  const list = pics.slice(0, 24);
  reel.hidden = !list.length;
  if (!list.length) return;
  const one = list.map(p => `<a class="reel__item" href="${esc(eventUrl(p.event_id))}#eventCommunity" tabindex="-1">
      <img src="${esc(p.url)}" alt="" loading="lazy" decoding="async"></a>`).join('');
  track.innerHTML = one + one;
  track.style.setProperty('--reel-dur', Math.max(30, list.length * 4) + 's');
  keepLangOnLinks(track);
}

document.addEventListener('DOMContentLoaded', () => {
  initShell();
  /* 控え（前回の読み込み分）があれば先に出し、読み込めたら並べ直します。
     待っている間に空のまま見せないためです（bootstrapContent が両方やります） */
  bootstrapContent(renderEnEvents);
  renderAboutReel();
});
