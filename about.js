/* =========================================================
   Asian Socials — About us (about.html)
   core.js が必要です。
   ========================================================= */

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
  renderAboutReel();
});
