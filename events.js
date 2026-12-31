/* =========================================================
   Asian Socials — すべてのイベント（events.html）
   core.js が必要です。

   ホームの一覧は「これから行ける回」だけを出しています。
   過去の回も見たい人のために、こちらで両方を並べます。
   ========================================================= */

/* 都市の絞り込み。開いたときは全部を出します。都市名はどの言語でも同じです */
let EV_CITY = '';
const CITY_FILTERS = [['rotterdam', 'Rotterdam'], ['amsterdam', 'Amsterdam']];

function allEventsHTML() {
  const inCity = e => !EV_CITY || e.city === EV_CITY;
  const next = upcoming().filter(inCity);
  const past = EVENTS.filter(isPast).filter(inCity).sort(byDate).reverse();

  const group = (title, list, empty, id) => `
    <h2 class="ev-group"${id ? ` id="${id}"` : ''}>${esc(title)}</h2>
    ${list.length
      ? `<div class="ev-grid">${list.map(eventCardHTML).join('')}</div>`
      : `<p class="empty">${esc(empty)}</p>`}`;

  return `
    <div class="sec__head sec__head--left">
      <h1>${esc(t('events.allTitle'))}</h1>
    </div>
    <div class="ev-filter">${[['', t('events.allCities')]].concat(CITY_FILTERS).map(([v, label]) =>
      `<button type="button" data-city="${v}" aria-pressed="${v === EV_CITY}">${esc(label)}</button>`).join('')}</div>
    ${group(t('events.upcomingTitle'), next, t('events.none'))}
    ${group(t('events.pastTitle'), past, t('events.noPast'), 'past')}`;
}

function renderAllEvents() {
  const box = $('#eventsAll');
  if (!box) return;
  /* 控えが無い初回は「ありません」ではなく、読み込み中を出します */
  box.innerHTML = contentSource === 'loading' && !EVENTS.length ? loadingHTML() : allEventsHTML();
  initShell();
}

document.addEventListener('click', e => {
  const b = e.target.closest('.ev-filter [data-city]');
  if (!b) return;
  EV_CITY = b.dataset.city;
  $('#eventsAll').innerHTML = allEventsHTML();
  $(`.ev-filter [data-city="${EV_CITY}"]`).focus({ preventScroll: true });
});

document.addEventListener('DOMContentLoaded', async () => {
  const y = $('#year'); if (y) y.textContent = new Date().getFullYear();
  initShell();

  /* 控えがあれば先に出し、読み込めたら並べ直します。
     待っている間に真っ白な画面を見せないためです。 */
  renderAllEvents();
  await loadContent().catch(() => {});
  renderAllEvents();
  if (location.hash === '#past') { const p = $('#past'); if (p) p.scrollIntoView(); }
});
