/* =========================================================
   管理画面の Insights タブ。admin.js の後で読み込みます。

   上から順に
     1. Growth            会員の増え方と、回ごとの初参加・リピーター
     2. All members       会員全体の内訳
     3. Events            回ごとの比較表と「どの層がどの回を選ぶか」
     4. One event         選んだ回の内訳
   回が増えても読めるように、グラフと表は直近 INS_RECENT 回までです。
   リピートの計算には、古い回もすべて使います。

   年代・出身・街はプロフィール、性別・仕事・知ったきっかけはアンケートから。
   人数は予約した人（メールアドレス）を数え、同伴者は含みません。
   ========================================================= */

const INS_RECENT = 12;
/* 色は項目に固定します（順位が変わっても色が入れ替わらないように）。7つ目以降は灰色の Other */
const INS_COLORS = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300'];
const INS_OTHER = '#b8b2aa';

let INSIGHTS_CHARTS = [];
let INSIGHTS_PROFILES = null;
let INS_DATA = null;
let INS_EVENT = '';
let INS_SORT = 'date';
let INSIGHTS_REGION = null;

/* 国コード（'JP' など）を表示名に */
function countryName(code) {
  try {
    if (!INSIGHTS_REGION) INSIGHTS_REGION = new Intl.DisplayNames(['en'], { type: 'region' });
    return INSIGHTS_REGION.of(code) || code;
  } catch { return code; }
}

function ageBracket(birthdate) {
  const b = new Date(birthdate + 'T12:00:00');
  if (isNaN(b)) return null;
  const now = new Date();
  let age = now.getFullYear() - b.getFullYear();
  if (now.getMonth() < b.getMonth() || (now.getMonth() === b.getMonth() && now.getDate() < b.getDate())) age--;
  if (age < 20) return '< 20';
  if (age < 25) return '20–24';
  if (age < 30) return '25–29';
  if (age < 35) return '30–34';
  if (age < 40) return '35–39';
  return '40+';
}
const AGE_ORDER = ['< 20', '20–24', '25–29', '30–34', '35–39', '40+'];

const shortTitle = (title, max = 18) => {
  const s = String(title || '');
  return s.length > max ? s.slice(0, max - 1).trimEnd() + '…' : s;
};
const insMail = r => String(r.email || '').toLowerCase();
const insPct = (n, of) => of ? Math.round(n / of * 100) : null;
const insShow = v => v === null ? '—' : v + '%';
const insEn = (q, v) => I18N.en['survey.o.' + q + '.' + v] || v;

/* [見出し, 出どころ, 1人分の値を返す関数, グラフの形, 並び順] */
const INS_FIELDS = [
  ['Age', p => p.profile && p.profile.birthdate && ageBracket(p.profile.birthdate), 'bar', () => AGE_ORDER],
  ['Gender', p => p.answers && p.answers.gender && insEn('gender', p.answers.gender), 'donut', () => SURVEY_OPTIONS.gender.map(v => insEn('gender', v))],
  ['From', p => p.profile && p.profile.nationality && countryName(p.profile.nationality), 'bar'],
  ['Lives in', p => p.profile && p.profile.city && (I18N.en['profile.city.' + p.profile.city] || p.profile.city), 'donut', () => CITY_CODES.map(c => I18N.en['profile.city.' + c])],
  ['Occupation', p => p.answers && p.answers.occupation && insEn('occupation', p.answers.occupation), 'donut', () => SURVEY_OPTIONS.occupation.map(v => insEn('occupation', v))],
  ['Heard about us from', p => p.answers && p.answers.heard && insEn('heard', p.answers.heard), 'donut', () => SURVEY_OPTIONS.heard.map(v => insEn('heard', v))]
];

function insCount(values) {
  const counts = {};
  values.forEach(v => { if (v) counts[v] = (counts[v] || 0) + 1; });
  const list = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  return { list, total: list.reduce((n, x) => n + x[1], 0) };
}

/* 丸いグラフ。区切りは2pxの隙間、数字は横の一覧で読みます */
function donutSVG(parts, total) {
  const R = 46, C = 2 * Math.PI * R;
  let at = 0;
  const rings = parts.map(([label, n, color]) => {
    const len = n / total * C;
    const gap = parts.length > 1 ? 2 : 0;
    const ring = `<circle r="${R}" cx="60" cy="60" fill="none" stroke="${color}" stroke-width="18"
      stroke-dasharray="${Math.max(len - gap, .5)} ${C}" stroke-dashoffset="${-at}"><title>${esc(label)}: ${n} (${insPct(n, total)}%)</title></circle>`;
    at += len;
    return ring;
  }).join('');
  return `<svg class="donut" viewBox="0 0 120 120" role="img" aria-label="${esc(parts.map(p => p[0] + ' ' + insPct(p[1], total) + '%').join(', '))}">
    <g transform="rotate(-90 60 60)">${rings}</g></svg>`;
}

function donutHTML(parts, total) {
  return `<div class="donut-wrap">${donutSVG(parts, total)}<ul class="legend">${parts.map(([label, n, color]) =>
    `<li><i style="background:${color}"></i><span>${esc(label)}</span><em>${insPct(n, total)}% · ${n}</em></li>`).join('')}</ul></div>`;
}

function insCard([title, get, form, order], people) {
  const { list, total } = insCount(people.map(get));
  let body = '<p class="empty" style="padding:20px 0">No data yet.</p>';
  if (total && form === 'donut') {
    const keys = order();
    const colorOf = label => INS_COLORS[keys.indexOf(label)] || INS_OTHER;
    let parts = list.filter(([l]) => colorOf(l) !== INS_OTHER).map(([l, n]) => [l, n, colorOf(l)]);
    const rest = total - parts.reduce((n, p) => n + p[1], 0);
    if (rest) parts.push(['Other', rest, INS_OTHER]);
    body = donutHTML(parts, total);
  } else if (total) {
    let rows = list;
    if (order) rows = order().map(k => list.find(x => x[0] === k)).filter(Boolean);
    else if (rows.length > 7) rows = rows.slice(0, 6).concat([['Other', rows.slice(6).reduce((n, x) => n + x[1], 0)]]);
    body = `<p class="ins-top"><b>${esc(list[0][0])}</b> ${insPct(list[0][1], total)}%</p>` + rows.map(([label, n]) =>
      `<div class="svbar" title="${esc(label)}: ${n}"><span>${esc(label)}</span><i><b style="width:${insPct(n, total)}%"></b></i><em>${insPct(n, total)}% · ${n}</em></div>`).join('');
  }
  return `<div class="ins-card"><h4>${title}<span>${total} of ${people.length} people</span></h4>${body}</div>`;
}

const insCards = people => `<div class="ins-grid">${INS_FIELDS.map(f => insCard(f, people)).join('')}</div>`;

/* 回ごとの数字をまとめて作ります */
function insBuild(createdAt, survey) {
  const profiles = new Map(INSIGHTS_PROFILES.map(p => [insMail(p), p]));
  const answers = new Map(survey.map(r => [insMail(r), r.answers]));
  const person = email => ({ email, profile: profiles.get(email), answers: answers.get(email) });

  const dates = new Map();   /* その人が予約した回の開催日 */
  const evDate = new Map(EVENTS.map(e => [e.id, e.date]));
  ADMIN_RSVPS.forEach(r => {
    const k = insMail(r);
    if (!k) return;
    if (!dates.has(k)) dates.set(k, []);
    dates.get(k).push(evDate.get(r.eventId) || r.eventDate || '');
  });

  const events = EVENTS.slice().sort(byDate).map(ev => {
    const rows = ADMIN_RSVPS.filter(r => r.eventId === ev.id)
      .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    const who = [...new Set(rows.map(insMail).filter(Boolean))];
    const seats = rows.reduce((n, r) => n + (Number(r.guests) || 1), 0);
    const returning = who.filter(m => dates.get(m).some(d => d < ev.date)).length;
    const done = isPast(ev);
    const cameBack = done ? who.filter(m => dates.get(m).some(d => d > ev.date)).length : null;

    /* 満席になるまでの日数。公開日（古い回は最初の予約の日）から数えます */
    let soldDays = null, filledSeats = 0;
    if (ev.capacity && rows.length) {
      const open = Math.min(Date.parse(createdAt.get(ev.id)) || Infinity, Date.parse(rows[0].createdAt));
      for (const r of rows) {
        filledSeats += Number(r.guests) || 1;
        if (filledSeats >= ev.capacity) { soldDays = Math.max(0, Math.round((Date.parse(r.createdAt) - open) / 864e5)); break; }
      }
    }
    return {
      ev, done, seats, soldDays, people: who.map(person), bookers: who.length,
      filled: ev.capacity ? Math.min(100, insPct(seats, ev.capacity)) : null,
      returning, returningPct: insPct(returning, who.length),
      cameBack, cameBackPct: done ? insPct(cameBack, who.length) : null
    };
  });

  const past = events.filter(e => e.done).slice(-INS_RECENT);
  const recent = past.concat(events.filter(e => !e.done));
  return { events, recent, members: INSIGHTS_PROFILES.map(p => person(insMail(p))) };
}

const insSold = e => !e.ev.capacity ? 'No limit' : e.soldDays === null ? 'Not sold out' : e.soldDays === 0 ? 'Same day' : e.soldDays + ' days';

function insTop(e, field) {
  const { list, total } = insCount(e.people.map(INS_FIELDS[field][1]));
  return total ? `${esc(list[0][0])} <small>${list[0][1]}/${total}</small>` : '—';
}

function insTableHTML() {
  const key = {
    date: e => -Date.parse(e.ev.date), filled: e => -(e.filled ?? -1), sold: e => e.soldDays ?? 1e9,
    returning: e => -(e.returningPct ?? -1), cameBack: e => -(e.cameBackPct ?? -1), seats: e => -e.seats
  }[INS_SORT];
  const rows = INS_DATA.recent.slice().sort((a, b) => key(a) - key(b));
  return `<div class="ins-scroll"><table class="ins-table">
    <thead><tr><th>Event</th><th>Seats</th><th>Filled</th><th>Sold out in</th><th>Returning</th><th>Came back</th><th>Top age</th><th>Top from</th><th>Top gender</th></tr></thead>
    <tbody>${rows.map(e => `<tr${e.ev.id === INS_EVENT ? ' class="is-on"' : ''}>
      <th><button type="button" class="linkish" data-ins="${esc(e.ev.id)}">${esc(shortTitle(e.ev.title, 34))}</button><small>${esc(e.ev.date)}${e.done ? '' : ' · upcoming'}</small></th>
      <td>${e.seats}${e.ev.capacity ? ' / ' + e.ev.capacity : ''}</td><td>${insShow(e.filled)}</td><td>${insSold(e)}</td>
      <td>${insShow(e.returningPct)}</td><td>${insShow(e.cameBackPct)}</td>
      <td>${insTop(e, 0)}</td><td>${insTop(e, 2)}</td><td>${insTop(e, 1)}</td></tr>`).join('')}</tbody>
  </table></div>`;
}

/* 層ごとに、いちばん多く予約された回 */
function insSegmentsHTML() {
  const rows = [];
  [0, 1, 2, 4].forEach(f => {
    const [title, get, , order] = INS_FIELDS[f];
    const all = insCount(INS_DATA.recent.flatMap(e => e.people).map(get)).list;
    const segments = order ? order().filter(k => all.some(x => x[0] === k)) : all.slice(0, 5).map(x => x[0]);
    segments.forEach(seg => {
      const ranked = INS_DATA.recent.map(e => [e, e.people.filter(p => get(p) === seg).length])
        .filter(x => x[1]).sort((a, b) => b[1] - a[1]);
      if (!ranked.length) return;
      const [e, n] = ranked[0];
      rows.push(`<tr><td>${title}</td><th>${esc(seg)}</th><td>${esc(shortTitle(e.ev.title, 40))}</td><td>${n} of ${e.bookers}</td></tr>`);
    });
  });
  return rows.length ? `<div class="ins-scroll"><table class="ins-table">
    <thead><tr><th>Group</th><th>Who</th><th>Books this most</th><th>Bookers</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`
    : '<p class="empty">No data yet.</p>';
}

function insEventHTML() {
  const e = INS_DATA.events.find(x => x.ev.id === INS_EVENT);
  if (!e) return '';
  if (!e.bookers) return '<p class="empty">No bookings for this event.</p>';
  const split = (title, note, yes, yesLabel, noLabel) => `<div class="ins-card"><h4>${title}<span>${note}</span></h4>
    ${donutHTML([[yesLabel, yes, INS_COLORS[0]], [noLabel, e.bookers - yes, INS_COLORS[1]]].filter(p => p[1]), e.bookers)}</div>`;
  const came = e.done ? attendedFor(e.ev) : null;
  return `
    <div class="ins-stats">
      <div><b>${e.seats}${e.ev.capacity ? ' / ' + e.ev.capacity : ''}</b><span>Seats booked</span></div>
      <div><b>${insShow(e.filled)}</b><span>Filled</span></div>
      <div><b>${insSold(e)}</b><span>Sold out in</span></div>
      ${came ? `<div><b>${came}</b><span>Came</span></div>` : ''}
    </div>
    <div class="ins-grid">
      ${split('Returning', 'Had booked an earlier event', e.returning, 'Returning', 'First time')}
      ${e.done ? split('Came back', 'Booked a later event', e.cameBack, 'Came back', 'Not yet') : ''}
    </div>
    <h4 class="ins-sub">Who booked</h4>
    ${insCards(e.people)}`;
}

function insPaintEvents() {
  $('#insTable').innerHTML = insTableHTML();
  $('#insEvent').innerHTML = insEventHTML();
  $('#insPick').value = INS_EVENT;
}

function destroyInsightsCharts() {
  INSIGHTS_CHARTS.forEach(c => c.destroy());
  INSIGHTS_CHARTS = [];
}

function insCharts() {
  destroyInsightsCharts();
  if (typeof Chart === 'undefined') return;
  const axis = { grid: { display: false }, ticks: { autoSkip: false, maxRotation: 45, minRotation: 30 } };
  const count = { beginAtZero: true, ticks: { precision: 0 }, grid: { color: '#e1e0d9' } };
  const options = (legend, stacked) => ({
    responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
    plugins: { legend: { display: legend, position: 'top', labels: { boxWidth: 10, usePointStyle: true } } },
    scales: { x: Object.assign({ stacked }, axis), y: Object.assign({ stacked }, count) }
  });

  const times = INSIGHTS_PROFILES.map(p => Date.parse(p.created_at)).filter(n => !isNaN(n));
  const past = INS_DATA.events.filter(e => e.done).slice(-INS_RECENT);
  if (past.length) INSIGHTS_CHARTS.push(new Chart($('#insGrowth'), {
    type: 'line',
    data: { labels: past.map(e => shortTitle(e.ev.title)), datasets: [{ label: 'Members',
      data: past.map(e => times.filter(t => t <= Date.parse(e.ev.date + 'T23:59:59')).length),
      borderColor: INS_COLORS[0], backgroundColor: 'rgba(42,120,214,.1)', fill: true, borderWidth: 2, pointRadius: 4, pointBackgroundColor: INS_COLORS[0] }] },
    options: options(false, false)
  }));
  const booked = INS_DATA.recent.filter(e => e.bookers);
  if (booked.length) INSIGHTS_CHARTS.push(new Chart($('#insNewRepeat'), {
    type: 'bar',
    data: { labels: booked.map(e => shortTitle(e.ev.title)), datasets: [
      { label: 'First time', data: booked.map(e => e.bookers - e.returning), backgroundColor: INS_COLORS[1], borderColor: '#faf7f2', borderWidth: 1, maxBarThickness: 36 },
      { label: 'Returning', data: booked.map(e => e.returning), backgroundColor: INS_COLORS[0], borderColor: '#faf7f2', borderWidth: 1, borderRadius: 4, maxBarThickness: 36 }] },
    options: options(true, true)
  }));
}

async function renderInsights() {
  const body = $('#insightsBody');
  if (!body) return;
  if (INSIGHTS_PROFILES === null) {
    try { INSIGHTS_PROFILES = await sbSelect('profiles', 'select=email,nationality,city,birthdate,created_at'); }
    catch { INSIGHTS_PROFILES = []; }
  }
  let survey = [], created = [];
  try { survey = await callRpc('survey_rows', { p_survey: SURVEY_NOW }) || []; }
  catch (err) { console.warn('survey not loaded:', err.message); }
  try { created = await sbSelect('events', 'select=id,created_at'); }
  catch (err) { console.warn('event dates not loaded:', err.message); }

  INS_DATA = insBuild(new Map(created.map(r => [r.id, r.created_at])), survey);
  const newest = INS_DATA.recent.slice().reverse();
  if (!newest.some(e => e.ev.id === INS_EVENT)) INS_EVENT = (newest.find(e => e.bookers) || newest[0] || { ev: { id: '' } }).ev.id;

  const chart = (id, title, note, label) => `<div class="ins-card ins-card--wide"><h4>${title}<span>${note}</span></h4>
    <div class="ins-chart"><canvas id="${id}" role="img" aria-label="${label}"></canvas></div></div>`;
  body.innerHTML = `
    <div class="ins-head"><h3>Growth</h3></div>
    <div class="ins-grid">
      ${chart('insGrowth', 'Members', 'At the time of each of the last ' + INS_RECENT + ' past events', 'Line chart of member count')}
      ${chart('insNewRepeat', 'First time and returning', 'Bookers per event, recent and upcoming', 'Stacked bar chart of first-time and returning bookers')}
    </div>
    <div class="ins-head"><h3>All members</h3></div>
    ${insCards(INS_DATA.members)}
    <div class="ins-head"><h3>Events compared</h3>
      <select class="admin-select" id="insSort" aria-label="Sort events">
        ${[['date', 'Newest first'], ['seats', 'Most seats booked'], ['filled', 'Most filled'], ['sold', 'Sold out fastest'], ['returning', 'Most returning'], ['cameBack', 'Most came back']]
          .map(([v, l]) => `<option value="${v}"${v === INS_SORT ? ' selected' : ''}>${l}</option>`).join('')}
      </select></div>
    <div id="insTable"></div>
    <p class="svnote">Returning: had booked an earlier event. Came back: booked again afterwards. Companions are not counted as people.</p>
    <div class="ins-head"><h3>Who picks what</h3></div>
    ${insSegmentsHTML()}
    <div class="ins-head"><h3>One event</h3>
      <select class="admin-select" id="insPick" aria-label="Choose an event">${newest.map(e =>
        `<option value="${esc(e.ev.id)}">${esc(e.ev.date)} · ${esc(shortTitle(e.ev.title, 40))}</option>`).join('')}</select></div>
    <div id="insEvent"></div>`;

  insPaintEvents();
  insCharts();
  $('#insSort').addEventListener('change', e => { INS_SORT = e.target.value; insPaintEvents(); });
  $('#insPick').addEventListener('change', e => { INS_EVENT = e.target.value; insPaintEvents(); });
  $('#insTable').addEventListener('click', e => {
    const b = e.target.closest('[data-ins]');
    if (!b) return;
    INS_EVENT = b.dataset.ins;
    insPaintEvents();
    $('#insPick').scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
}
