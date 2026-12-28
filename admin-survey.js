/* =========================================================
   管理画面の Survey タブ。admin.js の後で読み込みます。
   回答は survey_rows（運営だけが呼べます）で取り、ここで数えます。
   イベントごとの内訳は、予約のメールアドレスと回答者を突き合わせます。
   ========================================================= */

const SURVEY_NOW = '2027-01';
let SURVEY_ROWS = [];

const svEn = key => I18N.en[key] || key;
const svLabel = (q, v) => q === 'nationality' ? countryName(v) : svEn(q === 'city' ? 'profile.city.' + v : 'survey.o.' + q + '.' + v);
const svValues = (row, q) => [].concat(
  q === 'nationality' || q === 'city' ? row[q] : q === 'age' ? ageBand(row.birthdate) : row.answers[q]).filter(Boolean);

function ageBand(birth) {
  if (!birth) return '';
  const age = Math.floor((Date.now() - new Date(birth)) / 31557600000);
  return age < 25 ? '16–24' : age < 30 ? '25–29' : age < 36 ? '30–35' : age < 41 ? '36–40' : age < 51 ? '41–50' : '51+';
}

const SV_GROUPS = [
  ['interests', 'Looking forward to'], ['reasons', 'Why they join'], ['age', 'Age'], ['gender', 'Gender'],
  ['nationality', 'From'], ['city', 'Lives in'], ['occupation', 'Occupation'], ['heard', 'Heard about us']
];

function svTally(rows, q, top) {
  const counts = {};
  rows.forEach(r => svValues(r, q).forEach(v => { counts[v] = (counts[v] || 0) + 1; }));
  return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, top || 40)
    .map(([v, n]) => [q === 'age' ? v : svLabel(q, v), n, Math.round(n / rows.length * 100)]);
}

const svBars = (rows, q) => svTally(rows, q).map(([label, n, pct]) => `
  <div class="svbar"><span>${esc(label)}</span><i><b style="width:${pct}%"></b></i><em>${n} · ${pct}%</em></div>`).join('');

/* イベントごと：予約した人のうち回答した人が、どんな人たちか */
function svEventsHTML() {
  const byEmail = new Map(SURVEY_ROWS.map(r => [String(r.email).toLowerCase(), r]));
  const events = {};
  ADMIN_RSVPS.forEach(r => {
    const e = events[r.eventId] || (events[r.eventId] = { title: r.eventTitle, date: r.eventDate, emails: new Set() });
    e.emails.add(String(r.email).toLowerCase());
  });
  const cards = Object.values(events).sort((a, b) => String(b.date).localeCompare(String(a.date))).map(e => {
    const who = [...e.emails].map(m => byEmail.get(m)).filter(Boolean);
    if (!who.length) return '';
    const line = q => svTally(who, q, 3).map(([label, , pct]) => esc(label) + ' ' + pct + '%').join(' · ');
    return `<div class="svev">
      <b>${esc(e.title)}</b>
      <small>${esc(String(e.date))} — ${who.length} of ${e.emails.size} bookers answered</small>
      ${[['age', 'Age'], ['nationality', 'From'], ['gender', 'Gender'], ['occupation', 'Work'], ['reasons', 'Why']]
        .map(([q, name]) => `<p><span>${name}</span> ${line(q)}</p>`).join('')}
    </div>`;
  }).join('');
  return cards || '<div class="empty">No booker has answered yet.</div>';
}

function svPaint() {
  const box = $('#surveyAdmin');
  const rows = SURVEY_ROWS;
  const link = 'https://www.asiansocials.nl/survey.html';
  const winners = rows.filter(r => r.won);
  const wishes = rows.filter(r => r.answers.wish);
  box.innerHTML = `
    <div class="adm__bar"><h2>Survey <span class="pill">${rows.length}</span></h2>
      <button class="mini" type="button" id="svCsv">Export CSV</button></div>
    <p class="svnote">Open until 31 January 2027. Share one of these links:<br>${['instagram', 'ad', 'email'].map(x => `${esc(x)}: <code>${link}?src=${x}</code>`).join('<br>')}</p>

    <h3 class="svh">Free dinner social draw</h3>
    ${winners.length
      ? `<ul class="svwin">${winners.map(w => `<li><b>${esc(w.name || '')}</b> <a href="mailto:${esc(w.email)}">${esc(w.email)}</a></li>`).join('')}</ul>`
      : '<p class="svnote">Draws 3 people once. Organisers are left out.</p><button class="btn btn--brand btn--sm" type="button" id="svDraw">Draw 3 winners</button>'}

    ${rows.length ? `
    <h3 class="svh">All answers</h3>
    <div class="svgrid">${SV_GROUPS.map(([q, name]) => `<div><h4>${name}</h4>${svBars(rows, q)}</div>`).join('')}</div>
    <h3 class="svh">By event</h3>
    <div class="svgrid">${svEventsHTML()}</div>
    <h3 class="svh">What they want (${wishes.length})</h3>
    <ul class="svwish">${wishes.map(r => `<li>${esc(r.answers.wish)}</li>`).join('')}</ul>` : '<div class="empty">No answers yet.</div>'}`;

  $('#svCsv').addEventListener('click', svCsv);
  const draw = $('#svDraw');
  if (draw) draw.addEventListener('click', async () => {
    if (!rows.length) return toast('No answers yet.', true);
    if (!confirm('Draw 3 winners now? This cannot be redone.')) return;
    draw.disabled = true;
    try { await callRpc('survey_draw', { p_survey: SURVEY_NOW, p_count: 3 }); await refreshSurvey(); }
    catch (err) { toast(err.message, true); draw.disabled = false; }
  });
}

function svCsv() {
  if (!SURVEY_ROWS.length) return toast('Nothing to export.', true);
  /* 先頭が = などの回答は、表計算ソフトで式として動かないようにします */
  const cell = v => '"' + String(v == null ? '' : v).replace(/^([=+\-@])/, "'$1").replace(/"/g, '""') + '"';
  const cols = ['interests', 'wish', 'reasons', 'age', 'gender', 'nationality', 'city', 'occupation', 'heard'];
  const lines = [['name', 'email', 'birthdate', 'source', 'answered', ...cols].map(cell).join(',')];
  SURVEY_ROWS.forEach(r => lines.push([r.name, r.email, r.birthdate, r.source, r.created_at,
    ...cols.map(q => q === 'wish' ? r.answers.wish : svValues(r, q).map(v => q === 'age' ? v : svLabel(q, v)).join('; '))].map(cell).join(',')));
  download('asr-survey-' + SURVEY_NOW + '.csv', '\ufeff' + lines.join('\r\n'), 'text/csv;charset=utf-8');
}

async function refreshSurvey() {
  const box = $('#surveyAdmin');
  if (!box.innerHTML) box.innerHTML = loadingHTML();
  try {
    SURVEY_ROWS = await callRpc('survey_rows', { p_survey: SURVEY_NOW }) || [];
    svPaint();
  } catch (err) {
    box.innerHTML = `<div class="empty">${esc(err.message)}</div>`;
  }
}
