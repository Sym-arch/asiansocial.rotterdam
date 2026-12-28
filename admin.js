/* =========================================================
   Asian Socials — 管理画面（admin.html / admin.asiansocials.nl）
   core.js が必要です。運営専用なので英語のみです。

   以前はトップページの中のモーダルでした。別ページに分けた理由:
   - 表や入力欄を画面いっぱいに使える
   - 画面ごとに URL があり、戻るボタンも効く（#events / #event/<id>/bookings / #email）
   - 管理画面のコードを、トップを開く全員に読ませずに済む

   admin.asiansocials.nl は www とは別のドメイン扱いなので、
   ログインはそれぞれ別です（ブラウザが保存場所をドメインごとに分けるため）。
   ここで一度サインインすれば、この端末では次から入ったままです。
   ========================================================= */

/* 「サインインしている」は「管理者である」ではありません。
   会員も同じ仕組みでサインインするので、admins テーブルに
   載っているかをサーバに聞いて決めます。 */
let isAdmin = false;
let ADMIN_RSVPS = [];   // every booking, read from Supabase once signed in
let ADMIN_ORGS = [];
let IS_OWNER = false;

async function refreshAdminFlag() {
  if (!isSignedIn()) { isAdmin = false; return false; }
  try { isAdmin = await isAdminUser(); }
  catch { isAdmin = false; }          /* 確かめられないときは開けません */
  return isAdmin;
}

/* ---------------------------------------------------------
   入口（サインイン前・管理者でないとき）
   --------------------------------------------------------- */
function gateHTML(kind) {
  const body = kind === 'signin'
    ? `<p class="ci__lead">Sign in with your organiser account.</p>
       <button class="btn btn--brand" type="button" data-member>Sign in</button>`
    : kind === 'denied'
      ? `<p class="ci__lead">This account is not an organiser account.</p>
         <button class="mini" type="button" data-admin-out>Sign out</button>`
      : `<p class="ci__lead">Checking your account…</p>`;
  return `<h1 class="ci__h1">Admin</h1>${body}`;
}

function showGate(kind) {
  $('#adminApp').hidden = true;
  const gate = $('#adminGate');
  gate.hidden = false;
  gate.innerHTML = gateHTML(kind);
  initMemberLinks();          /* 差し込んだ Sign in ボタンに会員モーダルを繋ぎます */
}

/* サインインの状態が変わるたびに、ここで出し分けます */
async function gate() {
  if (!isSignedIn()) { isAdmin = false; showGate('signin'); return; }
  showGate('checking');
  if (!(await refreshAdminFlag())) { showGate('denied'); return; }

  /* サインインに使った会員モーダルが開いたままだと、管理画面の上に残ります */
  closeMemberModal();
  $('#adminGate').hidden = true;
  $('#adminApp').hidden = false;
  $('#adminWho').textContent = signedInAs();

  await loadContent().catch(err => toast('Could not load events: ' + err.message, true));
  applyRoute();
  refreshRsvps();
  loadMemberStats();
  loadCheckins().then(c => { PAST_ADMIN.checkins = c; renderAdmin(); }).catch(() => {});
}

/* ---------------------------------------------------------
   画面の切り替え。URL の # で覚えるので、再読み込みや戻るボタンが効きます
     #events / #new / #event/<id>/<edit|bookings|staff|media> / #email / #ads / #insights / #team
   --------------------------------------------------------- */
const SUBS = ['edit', 'bookings', 'staff', 'media'];
/* 作り替える前の URL をブックマークしていた場合の行き先 */
const OLD_HASH = { rsvps: 'events', past: 'events', doorstaff: 'events', newsletter: 'email', organisers: 'team' };
let ROUTE = { view: 'events', id: '', sub: 'edit' };
let FORM_FOR = null;   /* 入力欄に読み込んである回。null はまだ何も入れていない */

function parseRoute() {
  const [a, b, c] = location.hash.slice(1).split('/');
  if (a === 'new') return { view: 'event', id: '', sub: 'edit' };
  if (a === 'event' && b) return { view: 'event', id: decodeURIComponent(b), sub: SUBS.includes(c) ? c : 'edit' };
  const view = OLD_HASH[a] || a;
  return { view: ['email', 'ads', 'insights', 'survey', 'team'].includes(view) ? view : 'events', id: '', sub: 'edit' };
}

const eventHash = (id, sub) => '#event/' + encodeURIComponent(id) + '/' + sub;

function applyRoute() {
  const before = JSON.stringify(ROUTE);
  ROUTE = parseRoute();
  let ev = ROUTE.id ? findEvent(ROUTE.id) : null;
  if (ROUTE.id && !ev) ROUTE = { view: 'events', id: '', sub: 'edit' };
  /* 終わった回に受付担当は要りません */
  if (ev && isPast(ev) && ROUTE.sub === 'staff') ROUTE.sub = 'edit';

  const { view, id, sub } = ROUTE;
  $$('.adm__menu [data-menu]').forEach(x =>
    x.classList.toggle('is-on', x.dataset.menu === (view === 'event' ? 'events' : view)));
  $$('.tabpane').forEach(p => p.classList.toggle('is-on', p.dataset.pane === view));
  $$('.adm__sub').forEach(p => { p.hidden = p.dataset.subpane !== sub; });
  $('#adminEventTabs').hidden = !id;
  $$('#adminEventTabs [data-sub]').forEach(a => {
    a.href = eventHash(id, a.dataset.sub);
    a.classList.toggle('is-on', a.dataset.sub === sub);
    a.hidden = a.dataset.sub === 'staff' && !!ev && isPast(ev);
  });

  /* 同じ回の入力欄は読み直しません。書きかけが消えるためです */
  if (view === 'event' && FORM_FOR !== id) { eventFormFill(ev); FORM_FOR = id; }
  if (view !== 'event') FORM_FOR = null;
  if (before !== JSON.stringify(ROUTE)) window.scrollTo(0, 0);

  if (!isAdmin) return;
  renderAdmin();
  if (view === 'email') renderNewsletterEvents();
  if (view === 'insights') { renderKpi(); renderInsights(); }
  if (view === 'team') refreshOrganisers();
  if (view === 'ads') refreshAds();
  if (view === 'survey') refreshSurvey();
  if (view === 'event' && id && sub === 'staff') refreshStaff();
  if (view === 'event' && id && sub === 'media') { renderMedia(); refreshPastAdmin(); }
}

/* ---------------------------------------------------------
   Door staff（回ごとの受付担当）
   --------------------------------------------------------- */
async function refreshStaff() {
  const event = ROUTE.id;
  const box = $('#adminStaffList');
  try {
    const rows = event ? await callRpc('staff_list', { p_event: event }) : [];
    if (event !== ROUTE.id) return;
    $('#dsCount').textContent = rows.length;
    box.innerHTML = rows.length ? rows.map(s => `
      <div class="admin-row">
        <div class="admin-row__main">
          <strong>${esc(s.name || s.email)}</strong>
          ${s.name ? `<span>${esc(s.email)}</span>` : ''}
        </div>
        <div class="admin-row__act">
          <button class="mini mini--danger" type="button" data-del-staff="${esc(s.user_id)}">Remove</button>
        </div>
      </div>`).join('') : '<div class="empty">Nobody yet. Organisers can always scan.</div>';
  } catch (err) {
    $('#dsCount').textContent = '0';
    box.innerHTML = `<div class="empty">${esc(err.message)}</div>`;
  }
}

/* ---------------------------------------------------------
   写真・感想と来場人数（回ごと）
   予約した人数・受付でチェックインした人数・実際に来た人数・
   写真・感想をまとめて扱います。来た人数は、あとで分析に使うために残します。

   - 予約した人数 … rsvps の人数の合計
   - チェックイン … tickets の status が used の人数（受付ページで付けたもの）
   - 実際に来た人数 … 手で入れた数（events.attendance）。空ならチェックインの数を使う
   --------------------------------------------------------- */
let PAST_ADMIN = { photos: [], reviews: [], checkins: {}, cmReady: true };

/** 回ごとのチェックイン人数。tickets を1回だけ読んで数えます */
async function loadCheckins() {
  const rows = await sbSelect('tickets', 'select=event_id,quantity,status');
  const out = {};
  rows.forEach(r => {
    if (r.status !== 'used' || !r.event_id) return;
    out[r.event_id] = (out[r.event_id] || 0) + (Number(r.quantity) || 1);
  });
  return out;
}

const seatsFor = id => ADMIN_RSVPS.filter(r => r.eventId === id)
  .reduce((n, r) => n + (Number(r.guests) || 1), 0);

/* 実際に来た人数。手で入れた数があればそれを、無ければチェックインの数 */
const attendedFor = ev => (ev.attendance ?? null) !== null
  ? Number(ev.attendance)
  : (PAST_ADMIN.checkins[ev.id] || 0);

async function refreshPastAdmin() {
  const [cm, checkins] = await Promise.all([
    Promise.all([loadPhotos(null, 500), loadReviews(null, 500)])
      .then(([photos, reviews]) => ({ photos, reviews, cmReady: true }))
      .catch(() => ({ photos: [], reviews: [], cmReady: false })),
    loadCheckins().catch(() => ({}))
  ]);
  PAST_ADMIN = Object.assign({}, cm, { checkins });
  renderMedia();
}

function renderMedia() {
  const box = $('#eventMedia');
  const ev = ROUTE.view === 'event' && findEvent(ROUTE.id);
  if (!box || !ev) return;
  const photos  = PAST_ADMIN.photos.filter(p => p.event_id === ev.id);
  const reviews = PAST_ADMIN.reviews.filter(r => r.event_id === ev.id);
  const booked  = seatsFor(ev.id);
  const checked = PAST_ADMIN.checkins[ev.id] || 0;
  const manual  = ev.attendance ?? '';
  const rate    = booked ? Math.round(attendedFor(ev) / booked * 100) + '%' : '—';

  box.innerHTML = (PAST_ADMIN.cmReady ? '' :
      '<div class="notice">Photos and reviews are not set up yet — run supabase/19-community-posts.sql.</div>') +
    /* 来場の数字は、終わった回にだけ出します */
    (!isPast(ev) ? '' : `
          <div class="pe__stats">
            <div><b>${booked}</b><span>Seats booked</span></div>
            <div><b>${checked}</b><span>Checked in at the door</span></div>
            <div><b>${rate}</b><span>Show-up rate</span></div>
          </div>
          <div class="pe__att">
            <label for="att-${esc(ev.id)}">Actual attendance</label>
            <input id="att-${esc(ev.id)}" type="number" min="0" step="1" inputmode="numeric"
                   value="${esc(manual)}" placeholder="${checked}">
            <button class="mini" type="button" data-save-att="${esc(ev.id)}">Save</button>
            <small>Leave empty to use the door check-ins (${checked}).</small>
          </div>`) + `
          <div class="admin-head"><h4>Photos</h4>
            ${PAST_ADMIN.cmReady ? `<label class="btn btn--brand btn--sm pe__add">
              <input type="file" accept="image/*" multiple hidden data-add-photos="${esc(ev.id)}">
              <span>Add photos</span></label>` : ''}</div>
          ${photos.length ? `<div class="cm-admin-photos">${photos.map(p => `
            <figure>
              <a href="${esc(p.url)}" target="_blank" rel="noopener"><img ${thumbAttr(p.url)} alt="" loading="lazy"></a>
              <button class="mini mini--danger" type="button" data-cm-admin-photo="${esc(p.id)}">Delete</button>
            </figure>`).join('')}</div>` : '<div class="empty">No photos yet.</div>'}

          <div class="admin-head"><h4>Reviews</h4></div>
          ${reviews.length ? `<div class="admin-list">${reviews.map(r => `
            <div class="admin-row">
              <div class="admin-row__main">
                <strong>${avatarHTML(r.initials, r.nationality)} ${esc(r.body)}</strong>
                <span>${esc(new Date(r.created_at).toLocaleDateString('en-GB'))}</span>
              </div>
              <div class="admin-row__act">
                <button class="mini mini--danger" type="button" data-cm-admin-review="${esc(r.id)}">Delete</button>
              </div>
            </div>`).join('')}</div>` : '<div class="empty">No reviews yet.</div>'}`;

  /* 写真を選んだら、その場で縮めて順に送ります */
  $$('#eventMedia [data-add-photos]').forEach(input => input.addEventListener('change', async () => {
    const files = [...input.files];
    const eventId = input.dataset.addPhotos;
    input.value = '';
    if (!files.length) return;
    const label = input.nextElementSibling;
    let done = 0;
    for (const f of files) {
      label.textContent = 'Uploading ' + (done + 1) + '/' + files.length + '…';
      try { await uploadCommunityPhoto(eventId, f); done++; }
      catch (err) { toast(err.message, true); break; }
    }
    label.textContent = 'Add photos';
    if (done) toast(done + ' photo(s) added.');
    refreshPastAdmin();
  }));
}

/* 実際に来た人数を保存します（events.attendance）。空欄は「未入力」に戻します */
async function saveAttendance(eventId, value) {
  await ensureSession();
  const n = String(value).trim() === '' ? null : Math.max(0, parseInt(value, 10) || 0);
  const res = await fetch(sbUrl('events', 'id=eq.' + encodeURIComponent(eventId)), {
    method: 'PATCH',
    headers: Object.assign(sbHeaders(), { Prefer: 'return=minimal' }),
    body: JSON.stringify({ attendance: n })
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    if (/attendance/.test(text)) throw new Error('Run supabase/20-event-attendance.sql first.');
    throw new Error('Could not save (' + res.status + ').');
  }
  const ev = findEvent(eventId);
  if (ev) ev.attendance = n;
  saveEvents();
}

/* ---------------------------------------------------------
   Organisers
   --------------------------------------------------------- */
function renderOrganisers() {
  const box = $('#adminOrgList');
  if (!box) return;
  $('#aoCount').textContent = ADMIN_ORGS.length;
  const me = (SESSION && SESSION.user_id) || '';

  /* 招待と削除はオーナーだけです。押せない操作は並べません */
  const form = $('#adminOrgForm');
  if (form) form.hidden = !IS_OWNER;

  box.innerHTML = ADMIN_ORGS.length ? ADMIN_ORGS.map(a => {
    const owner = a.role === 'owner';
    const canRemove = IS_OWNER && !owner && a.user_id !== me;
    return `
    <div class="admin-row">
      <div class="admin-row__main">
        <strong>${esc(a.name || a.email)}
          ${owner ? '<span class="pill">owner</span>' : ''}
          ${a.user_id === me ? '<span class="pill">you</span>' : ''}</strong>
        <span>${a.name ? esc(a.email) + ' · ' : ''}${esc(a.note || '—')} · added ${esc(new Date(a.created_at).toLocaleDateString('en-GB'))}</span>
      </div>
      <div class="admin-row__act">
        ${canRemove
          ? `<button class="mini mini--danger" type="button" data-del-org="${esc(a.user_id)}">Remove</button>`
          : ''}
      </div>
    </div>`; }).join('') : '<div class="empty">Could not read the organiser list.</div>';
}

async function refreshOrganisers() {
  if (!isAdmin) return;
  try {
    /* 古いセッションには user_id が入っていません。
       先に確定させないと、自分の行に「Remove」が出てしまいます。 */
    await ensureUserId();
    ADMIN_ORGS = await adminList();
    const me = (SESSION && SESSION.user_id) || '';
    IS_OWNER = ADMIN_ORGS.some(a => a.user_id === me && a.role === 'owner');
    renderOrganisers();
  } catch (err) {
    ADMIN_ORGS = [];
    $('#adminOrgList').innerHTML = `<div class="empty">${esc(err.message)}</div>`;
    $('#aoCount').textContent = '0';
  }
}

/** Pull the booking list; without a valid session RLS returns nothing. */
async function refreshRsvps() {
  if (!isAdmin) return;
  try {
    ADMIN_RSVPS = await loadRsvps();
    renderAdmin();
  } catch (err) {
    toast('Could not load the bookings: ' + err.message, true);
  }
}

/** 予約の表とリマインダーが見ているイベント（開いている回） */
const rsvpFilter = () => ROUTE.id;

/* ---------------------------------------------------------
   上の数字（全体）
   回ごとの数字は、Events の各行と Past events の中に出します。
   ここには、運営全体の調子が一目で分かるものだけを置きます。
   - Upcoming events … これからの回の数
   - Members … 会員の総数と、この30日で増えた数
   --------------------------------------------------------- */
let MEMBER_STATS = null;   /* { total, recent } */

async function loadMemberStats() {
  try {
    const rows = await sbSelect('profiles', 'select=created_at');
    const since = Date.now() - 30 * 864e5;
    MEMBER_STATS = { total: rows.length, recent: rows.filter(r => new Date(r.created_at).getTime() >= since).length };
  } catch (err) {
    MEMBER_STATS = null;
  }
  renderKpi();
}

function renderKpi() {
  /* 箱には入れず、左に大きく並べます。数字が2つだけなので、見出しのように読ませます */
  $('#adminKpi').innerHTML = `
    <div class="kpi-big"><b>${upcoming().length}</b><span>Upcoming events</span></div>
    <div class="kpi-big"><b>${MEMBER_STATS ? MEMBER_STATS.total : '—'}</b><span>Members${MEMBER_STATS && MEMBER_STATS.recent ? ' · +' + MEMBER_STATS.recent + ' in 30 days' : ''}</span></div>`;
}

/* ---------------------------------------------------------
   EMAIL
   会員全員（配信停止していない人）へのお知らせです。件名と本文が基本で、
   これからの回は付けたいときだけ選びます。
   送信そのものは /api/newsletter（サーバー側）が行います。
   --------------------------------------------------------- */
function renderNewsletterEvents() {
  const box = $('#nlEvents');
  if (!box) return;
  /* 画面を開き直しても、選んだものは残します */
  const picked = new Set($$('#nlEvents input:checked').map(c => c.value));
  const list = upcoming();
  box.innerHTML = list.length ? list.map(ev => `
    <label class="nl-event">
      <input type="checkbox" value="${esc(ev.id)}"${picked.has(ev.id) ? ' checked' : ''}>
      <span class="nl-event__img">${ev.image ? `<img src="${esc(ev.image)}" alt="" loading="lazy">` : ''}</span>
      <span class="nl-event__body">
        <b>${esc(ev.title)}</b>
        <span>${esc(fmtDate(ev, { day: 'numeric', month: 'short' }))} · ${esc(ev.venue)}</span>
      </span>
    </label>`).join('') : '<p class="empty">No upcoming events.</p>';
  updateNlCount();
}

function updateNlCount() {
  $('#nlCount').textContent = $$('#nlEvents input[type=checkbox]:checked').length;
}

async function submitEmail(btn, test) {
  const ids = $$('#nlEvents input[type=checkbox]:checked').map(c => c.value);
  const subject = $('#nlSubject').value.trim();
  const message = $('#nlIntro').value.trim();
  if (!subject) return toast('Write a subject line first.', true);
  if (!message) return toast('Write a message first.', true);

  if (!test) {
    let recipients = 0;
    try {
      const rows = await sbSelect('profiles', 'select=id&marketing_opt_out=eq.false');
      recipients = rows.length;
    } catch { /* 数えられなくても、送る前の確認はできます */ }
    const ask = `Send "${subject}" to` +
      (recipients ? ` ${recipients} member(s)` : ' every member who hasn’t unsubscribed') +
      `?\n\nThey receive it straight away.`;
    if (!confirm(ask)) return;
  }

  const was = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Sending…';
  try {
    const out = await sendNewsletter(ids, subject, message, test);
    if (test && !out.recipients) throw new Error('No member profile found for your account.');
    toast(test ? 'Test sent to ' + signedInAs() + '.' : 'Sent to ' + (out.recipients || 0) + ' member(s).');
  } catch (err) {
    toast(err.message, true);
  } finally {
    btn.disabled = false; btn.textContent = was;
  }
}

function wireNewsletter() {
  $('#nlEvents').addEventListener('change', updateNlCount);
  $('#nlSend').addEventListener('click', e => submitEmail(e.currentTarget, false));
  $('#nlTest').addEventListener('click', e => submitEmail(e.currentTarget, true));
}

/* ---------------------------------------------------------
   INSIGHTS タブ
   予約の記録とプロフィールから、6つの指標を出します。
   - リピート率（一度予約した人のうち、別の回も予約した人の割合）
   - 国籍別構成
   - 年代別構成
   - メンバー数の推移 × イベント開催履歴（1つの線グラフに。横軸はイベントの
     開催順。各イベントの時点での会員の累計数を線でつなぐと、
     どの回のあとに増えたかが見えます）
   - 初参加者・リピーター比率（イベントごと。そのイベントが各人にとって
     何回目の予約だったかで、初参加／リピーターに分けて積み上げます）

   データは他のタブで読み込んだ ADMIN_RSVPS を使い回し、プロフィールだけ
   ここで読みます（国籍・生年月日・登録日）。重い集計ではないので、
   画面に出すたびに作り直します。
   --------------------------------------------------------- */
let INSIGHTS_CHARTS = [];
let INSIGHTS_PROFILES = null;   /* [{nationality, birthdate, created_at}, ...] */

function destroyInsightsCharts() {
  INSIGHTS_CHARTS.forEach(c => c.destroy());
  INSIGHTS_CHARTS = [];
}

/* 国コード（'JP' など）を表示名に。対応していないブラウザでは
   コードのまま出します（admin は社内用なので、それで十分です） */
function countryName(code) {
  try {
    if (!INSIGHTS_REGION) INSIGHTS_REGION = new Intl.DisplayNames(['en'], { type: 'region' });
    return INSIGHTS_REGION.of(code) || code;
  } catch { return code; }
}
let INSIGHTS_REGION = null;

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

/* 短いイベント名（グラフの横軸用）。長いタイトルは折り返すと読めないので
   ある程度で切ります */
function shortTitle(title, max = 18) {
  const s = String(title || '');
  return s.length > max ? s.slice(0, max - 1).trimEnd() + '…' : s;
}

function barChart(canvas, labels, data, label, color) {
  return new Chart(canvas, {
    type: 'bar',
    data: { labels, datasets: [{ label, data, backgroundColor: color || '#c10e2e', borderRadius: 4, maxBarThickness: 36 }] },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        y: { beginAtZero: true, ticks: { precision: 0 }, grid: { color: '#e1e0d9' } },
        x: { grid: { display: false }, ticks: { autoSkip: false, maxRotation: 45, minRotation: labels.length > 4 ? 30 : 0 } }
      }
    }
  });
}

function lineChart(canvas, labels, data, label) {
  return new Chart(canvas, {
    type: 'line',
    data: { labels, datasets: [{
      label, data, borderColor: '#c10e2e', backgroundColor: 'rgba(193,14,46,.08)',
      fill: true, tension: 0, pointRadius: 4, pointBackgroundColor: '#c10e2e', borderWidth: 2
    }] },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        y: { beginAtZero: true, ticks: { precision: 0 }, grid: { color: '#e1e0d9' } },
        x: { grid: { display: false }, ticks: { autoSkip: false, maxRotation: 45, minRotation: 30 } }
      }
    }
  });
}

function stackedBarChart(canvas, labels, newData, repeatData) {
  return new Chart(canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        { label: 'First-timers', data: newData, backgroundColor: '#c10e2e', borderRadius: 3 },
        { label: 'Repeat bookers', data: repeatData, backgroundColor: '#2f2840', borderRadius: 3 }
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: true, position: 'top', labels: { boxWidth: 10, usePointStyle: true } } },
      scales: {
        x: { stacked: true, grid: { display: false }, ticks: { autoSkip: false, maxRotation: 45, minRotation: 30 } },
        y: { stacked: true, beginAtZero: true, ticks: { precision: 0 }, grid: { color: '#e1e0d9' } }
      }
    }
  });
}

async function renderInsights() {
  const body = $('#insightsBody');
  if (!body) return;
  if (typeof Chart === 'undefined') { body.innerHTML = '<div class="empty">Charts could not load.</div>'; return; }

  if (INSIGHTS_PROFILES === null) {
    try { INSIGHTS_PROFILES = await sbSelect('profiles', 'select=email,nationality,city,birthdate,created_at'); }
    catch { INSIGHTS_PROFILES = []; }
  }

  let survey = [];
  try { survey = await callRpc('survey_rows', { p_survey: SURVEY_NOW }) || []; }
  catch (err) { console.warn('survey not loaded:', err.message); }

  /* --- リピート率: メールアドレスごとの予約件数を束ねます --- */
  const byEmail = new Map();
  ADMIN_RSVPS.forEach(r => {
    const k = String(r.email || '').toLowerCase();
    if (!k) return;
    byEmail.set(k, (byEmail.get(k) || 0) + 1);
  });
  const bookers = byEmail.size;
  const repeaters = [...byEmail.values()].filter(n => n >= 2).length;
  const repeatRate = bookers ? Math.round((repeaters / bookers) * 100) : 0;

  /* --- メンバー数の推移 × イベント開催履歴 ---
     開催日の順に並べたイベントごとに、「そのイベントの日の時点で、
     それまでに登録していた会員が何人いたか」を数えます。
     まだ来ていない回は会員数が増えようがないので外します。 */
  const pastSorted = EVENTS.filter(isPast).sort(byDate);
  const createdTimes = INSIGHTS_PROFILES.map(p => Date.parse(p.created_at)).filter(n => !isNaN(n)).sort((a, b) => a - b);
  const memberLabels = [], memberCounts = [];
  pastSorted.forEach(ev => {
    const cutoff = Date.parse(ev.date + 'T23:59:59');
    if (isNaN(cutoff)) return;
    const count = createdTimes.filter(t => t <= cutoff).length;
    memberLabels.push(shortTitle(ev.title));
    memberCounts.push(count);
  });

  /* --- 初参加者・リピーター比率（イベントごと） ---
     その人にとって、これが（これまでの予約の中で）いちばん早いイベントなら
     初参加、そうでなければリピーターとして数えます。 */
  const firstEventByEmail = new Map();
  ADMIN_RSVPS.forEach(r => {
    const k = String(r.email || '').toLowerCase();
    if (!k) return;
    const d = r.eventDate || '';
    const cur = firstEventByEmail.get(k);
    if (!cur || d < cur) firstEventByEmail.set(k, d);
  });
  const allSorted = EVENTS.slice().sort(byDate);
  const nfLabels = [], nfNew = [], nfRepeat = [];
  allSorted.forEach(ev => {
    const rows = ADMIN_RSVPS.filter(r => r.eventId === ev.id);
    if (!rows.length) return;
    let n = 0, rep = 0;
    const seen = new Set();
    rows.forEach(r => {
      const k = String(r.email || '').toLowerCase();
      if (!k || seen.has(k)) return;
      seen.add(k);
      if (firstEventByEmail.get(k) === ev.date) n++; else rep++;
    });
    nfLabels.push(shortTitle(ev.title)); nfNew.push(n); nfRepeat.push(rep);
  });

  body.innerHTML = `
    <div class="ins-head">
      <h3>Who they are</h3>
      <select class="admin-select" id="insWho" aria-label="Show which people">${insightsWhoOptions()}</select>
    </div>
    <div id="insPeople"></div>
    <div class="ins-head"><h3>Bookings and growth</h3></div>
    <div class="ins-grid">
      <div class="ins-card ins-card--stat">
        <h4>Repeat rate<span>Bookers who came back for another event</span></h4>
        <div class="ins-stat">${repeatRate}%</div>
        <p class="ins-stat__note">${repeaters} of ${bookers} bookers have booked more than once</p>
      </div>
      <div class="ins-card ins-card--wide">
        <h4>Member growth<span>Members registered by the time of each past event</span></h4>
        ${memberLabels.length
          ? `<div class="ins-chart"><canvas id="insGrowth" role="img" aria-label="Line chart of cumulative member count across past events"></canvas></div>`
          : `<p class="empty" style="padding:30px 0">No past events yet.</p>`}
      </div>
      <div class="ins-card ins-card--wide">
        <h4>First-timers vs. repeat bookers<span>Per event, in date order</span></h4>
        <div class="ins-chart"><canvas id="insNewRepeat" role="img" aria-label="Stacked bar chart of first-time versus repeat bookers per event"></canvas></div>
      </div>
    </div>`;

  const who = $('#insWho');
  const paint = () => { INSIGHTS_WHO = who.value; paintPeople(survey); };
  who.addEventListener('change', paint);
  paint();

  destroyInsightsCharts();
  if (memberLabels.length) INSIGHTS_CHARTS.push(lineChart($('#insGrowth'), memberLabels, memberCounts, 'Members'));
  INSIGHTS_CHARTS.push(stackedBarChart($('#insNewRepeat'), nfLabels, nfNew, nfRepeat));
}

/* ---------------------------------------------------------
   Who they are：会員全体か、選んだ回を予約した人の内訳
   年代・出身・街はプロフィールから、性別・仕事・知ったきっかけは
   アンケートの回答から取ります。割合は「答えた人」を100%にします
   --------------------------------------------------------- */
let INSIGHTS_WHO = '';

function insightsWhoOptions() {
  const events = new Map();
  ADMIN_RSVPS.forEach(r => events.set(r.eventId, { title: r.eventTitle, date: String(r.eventDate || '') }));
  return '<option value="">All members</option>' + [...events]
    .sort((x, y) => y[1].date.localeCompare(x[1].date))
    .map(([id, e]) => `<option value="${esc(id)}"${id === INSIGHTS_WHO ? ' selected' : ''}>Booked: ${esc(e.date)} · ${esc(shortTitle(e.title, 40))}</option>`).join('');
}

function breakdownHTML(title, source, values, order) {
  const counts = {};
  values.forEach(v => { if (v) counts[v] = (counts[v] || 0) + 1; });
  const total = Object.values(counts).reduce((n, x) => n + x, 0);
  let list = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const top = list[0];
  if (order) list = order.filter(k => counts[k]).map(k => [k, counts[k]]);
  /* 長くなる項目（出身国など）は上から6つにして、残りはまとめます */
  else if (list.length > 7) list = list.slice(0, 6).concat([['Other', list.slice(6).reduce((n, x) => n + x[1], 0)]]);
  const pct = n => Math.round(n / total * 100);
  return `<div class="ins-card">
    <h4>${title}<span>${total} ${source}</span></h4>
    ${total ? `<p class="ins-top"><b>${esc(top[0])}</b> ${pct(top[1])}%</p>
      ${list.map(([label, n]) => `<div class="svbar"><span>${esc(label)}</span><i><b style="width:${pct(n)}%"></b></i><em>${pct(n)}% · ${n}</em></div>`).join('')}`
      : '<p class="empty" style="padding:20px 0">No data yet.</p>'}
  </div>`;
}

function paintPeople(survey) {
  const booked = INSIGHTS_WHO && new Set(ADMIN_RSVPS.filter(r => r.eventId === INSIGHTS_WHO).map(r => String(r.email || '').toLowerCase()));
  const pick = rows => booked ? rows.filter(r => booked.has(String(r.email || '').toLowerCase())) : rows;
  const people = pick(INSIGHTS_PROFILES);
  const answers = pick(survey);
  const said = q => answers.map(r => r.answers[q] && (I18N.en['survey.o.' + q + '.' + r.answers[q]] || r.answers[q]));
  $('#insPeople').innerHTML = `
    ${booked ? `<p class="svnote">${booked.size} people booked. Each card shows those we have that information for.</p>` : ''}
    <div class="ins-grid">
      ${breakdownHTML('Age', 'profiles', people.map(p => p.birthdate && ageBracket(p.birthdate)), AGE_ORDER)}
      ${breakdownHTML('Gender', 'survey answers', said('gender'))}
      ${breakdownHTML('From', 'profiles', people.map(p => p.nationality && countryName(p.nationality)))}
      ${breakdownHTML('Lives in', 'profiles', people.map(p => p.city && (I18N.en['profile.city.' + p.city] || p.city)))}
      ${breakdownHTML('Occupation', 'survey answers', said('occupation'))}
      ${breakdownHTML('Heard about us from', 'survey answers', said('heard'))}
    </div>`;
}

function renderAdmin() {
  if (!isAdmin) return;

  renderKpi();

  const next = upcoming();
  const past = EVENTS.filter(isPast).sort(byDate).reverse();
  $('#aeCount').textContent = next.length;
  $('#apCount').textContent = past.length;
  $('#adminUpcoming').innerHTML = next.length ? next.map(adminCardHTML).join('') : '<div class="empty">No upcoming events.</div>';
  $('#adminPast').innerHTML = past.length ? past.map(adminCardHTML).join('') : '<div class="empty">No past events yet.</div>';
  renderEventHead();

  const pick = rsvpFilter();
  const rs = ADMIN_RSVPS.filter(r => r.eventId === pick);
  const cnt = $('#rsvpCount');
  if (cnt) {
    const heads = rs.reduce((n, r) => n + (Number(r.guests) || 1), 0);
    cnt.textContent = rs.length
      ? rs.length + ' · ' + heads + (heads > 1 ? ' people' : ' person')
      : 'none';
  }
  $('#rsvpTable').innerHTML = rs.length ? `
    <thead><tr><th>Received</th><th>Name</th><th>Email</th><th>Pax</th><th></th></tr></thead>
    <tbody>${rs.map(r => `<tr>
      <td>${esc(new Date(r.createdAt).toLocaleDateString('en-GB'))}</td>
      <td>${esc(r.name)}</td>
      <td><a href="mailto:${esc(r.email)}">${esc(r.email)}</a></td>
      <td>${esc(r.guests)}</td>
      <td><button class="mini mini--danger" type="button" data-del-rsvp="${esc(r.id)}">✕</button></td>
    </tr>`).join('')}</tbody>` : '<tbody><tr><td><div class="empty">No bookings yet.</div></td></tr></tbody>';
}

/* 回ごとの操作。詳細画面の上に出します */
function eventActionsHTML(ev) {
  return `
    <a class="mini" href="${esc(publicEventUrl(ev.id))}" target="_blank" rel="noopener">View page</a>
    ${isPast(ev) ? '' : `<button class="mini" type="button" data-toggle-closed="${esc(ev.id)}">${ev.registrationClosed ? 'Reopen registration' : 'Close registration'}</button>`}
    <button class="mini mini--danger" type="button" data-del-ev="${esc(ev.id)}">Delete</button>`;
}

/* 来場者向けの一覧と同じ形のカード */
function adminCardHTML(ev) {
  const done = isPast(ev);
  const plain = mdPlain(ev.description).replace(/\s+/g, ' ');
  const count = done ? attendedFor(ev) + ' came' : seatsFor(ev.id) + (ev.capacity ? ' / ' + ev.capacity : '') + ' booked';
  return `<div class="adm-card">
    <a class="ev-card" href="${esc(eventHash(ev.id, 'edit'))}">
      <span class="ev-card__img">
        ${ev.image ? `<img src="${esc(ev.image)}" alt="" loading="lazy">` : ''}
        ${!done && ev.registrationClosed ? '<span class="ev-card__tag">Closed</span>' : ''}
      </span>
      <span class="ev-card__date">
        <span>${esc(fmtDate(ev, { weekday: 'short', day: 'numeric', month: 'short' }))}</span>
        <span>${esc(ev.start)}</span>
      </span>
      <h3>${esc(ev.title)}</h3>
      <p>${esc(plain.length > 118 ? plain.slice(0, 118) + '…' : plain)}</p>
      <span class="ev-card__foot"><span>${esc(ev.venue)}</span><b>${esc(count)}</b></span>
    </a>
  </div>`;
}

function renderEventHead() {
  const box = $('#adminEventHead');
  const ev = ROUTE.view === 'event' && ROUTE.id && findEvent(ROUTE.id);
  if (!ev) { box.innerHTML = ROUTE.view === 'event' ? '<h2>New event</h2>' : ''; return; }
  box.innerHTML = `
    ${ev.image ? `<img src="${esc(ev.image)}" alt="">` : ''}
    <div>
      <h2>${esc(ev.title)}</h2>
      <p>${esc(fmtDate(ev))} · ${esc(fmtTime(ev))} · ${esc(ev.venue)}</p>
      <p><b>${ADMIN_RSVPS.filter(r => r.eventId === ev.id).length} bookings · ${seatsFor(ev.id)} seats${ev.capacity ? ' / ' + ev.capacity : ''}</b></p>
      <div class="admin-row__act">${eventActionsHTML(ev)}</div>
    </div>`;
}

/* イベントページは www 側にあります。admin.asiansocials.nl の上で
   相対パスのまま開くと、転送を1回挟むので、最初から www を指します */
function publicEventUrl(id) {
  return isLocalHost() ? eventUrl(id) : CONFIG.siteUrl + '/e/' + encodeURIComponent(id);
}

/* チェックが外れている項目の入力欄は出しません。
   使わない欄が並んでいると、入れるべきか迷わせるためです。 */
function syncPriceOptions() {
  $('#aeMemberWrap').hidden = !$('#aeMemberOn').checked;
  $('#aeEarlyWrap').hidden  = !$('#aeEarlyOn').checked;
}

function eventFormFill(ev) {
  $('#aeId').value = ev ? ev.id : '';
  $('#aeTitle').value = ev ? ev.title : '';
  $('#aeDate').value = ev ? ev.date : '';
  $('#aeStart').value = ev ? ev.start : '19:00';
  $('#aeEnd').value = ev ? (ev.end || '') : '22:00';
  $('#aeVenue').value = ev ? ev.venue : '';
  $('#aeAddr').value = ev ? (ev.address || '') : '';
  $('#aePrice').value       = ev ? centsToInput(ev.priceCents) : '0';
  $('#aeMemberOn').checked  = !!(ev && ev.memberDiscount);
  $('#aeMemberPrice').value = ev ? centsToInput(ev.priceMemberCents) : '';
  $('#aeEarlyOn').checked   = !!(ev && ev.earlyBird);
  $('#aeEarlyPrice').value  = ev ? centsToInput(ev.priceEarlyCents) : '';
  $('#aeEarlyUntil').value  = (ev && ev.earlyBirdUntil) || '';
  $('#aeEarlyLimit').value  = (ev && ev.earlyBirdLimit != null) ? ev.earlyBirdLimit : '';
  syncPriceOptions();
  $('#aeDesc').value = ev ? ev.description : '';
  $('#aeFile').value = '';
  $('#aeImgClear').checked = false;
  $('#aeImgClearWrap').hidden = !(ev && ev.image);
  $('#aeImgState').textContent = ev && ev.image
    ? 'A photo is attached. Pick a new file to replace it.'
    : (supabaseReady() ? 'Uploaded to your Supabase bucket.' : 'Kept in this browser until Supabase is configured.');
  $('#aeSubmit').textContent = ev ? 'Save changes' : 'Publish event';
  $('#adminEventReset').textContent = ev ? 'Undo changes' : 'Clear form';
}

function toCsv(rows) {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]);
  const cell = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  return [cols.join(','), ...rows.map(r => cols.map(c => cell(r[c])).join(','))].join('\r\n');
}

/* ---------------------------------------------------------
   Wiring
   --------------------------------------------------------- */
document.addEventListener('DOMContentLoaded', () => {
  initShell();
  applyRoute();
  wireNewsletter();

  /* 「View site」は www へ。ローカルでは同じフォルダのトップへ */
  const site = $('#adminSite');
  if (site) site.href = isLocalHost() ? 'index.html' : CONFIG.siteUrl + '/';

  /* Click delegation */
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-admin-out],[data-del-ev],[data-toggle-closed],[data-del-rsvp],[data-del-org],[data-del-staff],[data-cm-admin-review],[data-cm-admin-photo],[data-save-att]');
    if (!t) return;

    if (t.dataset.toggleClosed) {
      const ev = findEvent(t.dataset.toggleClosed);
      if (!ev) return;
      const next = !ev.registrationClosed;
      t.disabled = true;
      setRegistrationClosed(t.dataset.toggleClosed, next)
        .then(() => { renderAdmin(); toast(next ? 'Registration closed.' : 'Registration reopened.'); })
        .catch(err => { t.disabled = false; toast(err.message, true); });
      return;
    }

    if (t.dataset.saveAtt) {
      const input = document.getElementById('att-' + t.dataset.saveAtt);
      saveAttendance(t.dataset.saveAtt, input ? input.value : '')
        .then(() => { toast('Attendance saved.'); renderMedia(); renderAdmin(); })
        .catch(err => toast(err.message, true));
      return;
    }
    if (t.dataset.cmAdminReview) {
      if (!confirm('Delete this review? It disappears from the site straight away.')) return;
      deleteCommunityReview(t.dataset.cmAdminReview)
        .then(() => { toast('Review deleted.'); refreshPastAdmin(); })
        .catch(err => toast(err.message, true));
      return;
    }
    if (t.dataset.cmAdminPhoto) {
      const p = PAST_ADMIN.photos.find(x => x.id === t.dataset.cmAdminPhoto);
      if (!p || !confirm('Delete this photo? It disappears from the site straight away.')) return;
      deleteCommunityPhoto(p)
        .then(() => { toast('Photo deleted.'); refreshPastAdmin(); })
        .catch(err => toast(err.message, true));
      return;
    }

    if (t.hasAttribute('data-admin-out')) {
      signOut(); isAdmin = false; ADMIN_RSVPS = [];
      showGate('signin');
      return;
    }
    if (t.dataset.delEv) {
      /* 削除は予約にも波及します。何人ぶんが消えるのかを先に見せます */
      const ev = findEvent(t.dataset.delEv);
      const booked = ADMIN_RSVPS.filter(r => r.eventId === t.dataset.delEv);
      const heads = booked.reduce((n, r) => n + (Number(r.guests) || 1), 0);
      const warn = booked.length
        ? `

${booked.length} booking(s) for ${heads} people will be removed from the door list, and their tickets stop working. Paid orders are marked cancelled — this does not refund anyone.`
        : '';
      if (!confirm(`Delete "${(ev && ev.title) || 'this event'}"?` + warn)) return;
      const gone = t.dataset.delEv;
      EVENTS = EVENTS.filter(x => x.id !== gone);
      ADMIN_RSVPS = ADMIN_RSVPS.filter(r => r.eventId !== gone);
      saveEvents(); renderAdmin();
      if (ROUTE.id === gone) location.hash = '#events';
      dropEvent(gone)
        .then(() => refreshRsvps())
        .catch(err => toast(err.message, true));
      toast('Event deleted.');
      return;
    }
    if (t.dataset.delOrg) {
      const who = ADMIN_ORGS.find(a => a.user_id === t.dataset.delOrg);
      if (!confirm('Remove ' + (who ? who.email : 'this organiser') +
                   '?\n\nThey keep their member account, but lose access to the admin panel.')) return;
      adminRemove(t.dataset.delOrg)
        .then(refreshOrganisers)
        .then(() => toast('Organiser removed.'))
        .catch(err => toast(err.message, true));
      return;
    }
    if (t.dataset.delStaff) {
      if (!confirm('Remove this person from the door team for this event?')) return;
      callRpc('staff_remove', { p_event: ROUTE.id, p_user: t.dataset.delStaff })
        .then(refreshStaff)
        .catch(err => toast(err.message, true));
      return;
    }
    if (t.dataset.delRsvp) {
      if (!confirm('Delete this RSVP?')) return;
      const goneRsvp = t.dataset.delRsvp;
      ADMIN_RSVPS = ADMIN_RSVPS.filter(x => x.id !== goneRsvp);
      RSVPS = RSVPS.filter(x => x.id !== goneRsvp); saveRsvps(); renderAdmin();
      deleteRsvp(goneRsvp).catch(err => toast(err.message, true));
      return;
    }
  });

  window.addEventListener('hashchange', applyRoute);
  $('#adminStaffForm').addEventListener('submit', async e => {
    e.preventDefault();
    const email = $('#dsEmail').value.trim();
    const eventId = ROUTE.id;
    if (!eventId) return toast('Open an event first.', true);
    if (!isEmail(email)) return toast('Enter a valid email address.', true);

    const btn = $('#dsSubmit'), label = btn.textContent;
    btn.disabled = true; btn.textContent = 'Sending…';
    try {
      await adminAddDoorStaff(email, eventId);
      $('#dsEmail').value = '';
      toast(email + ' added. We emailed them the scanner link.');
    } catch (err) {
      toast(err.message, true);
    }
    await refreshStaff();
    btn.disabled = false; btn.textContent = label;
  });

  $('#adminOrgForm').addEventListener('submit', async e => {
    e.preventDefault();
    const email = $('#aoEmail').value.trim();
    if (!isEmail(email)) return toast('Enter a valid email address.', true);

    const btn = $('#aoSubmit'), label = btn.textContent;
    btn.disabled = true; btn.textContent = 'Sending…';
    try {
      const out = await adminInvite(email, $('#aoNote').value.trim());
      $('#aoEmail').value = ''; $('#aoNote').value = '';
      await refreshOrganisers();
      toast(out.existed
        ? email + ' is now an organiser. We emailed them a password link.'
        : 'Invitation sent to ' + email + '. They set their own password.');
    } catch (err) {
      toast(err.message, true);
    }
    btn.disabled = false; btn.textContent = label;
  });

  /* Event form */
  $('#adminEventReset').addEventListener('click', () => eventFormFill(findEvent(ROUTE.id) || null));
  $('#aeMemberOn').addEventListener('change', syncPriceOptions);
  $('#aeEarlyOn').addEventListener('change', syncPriceOptions);
  $('#adminEventForm').addEventListener('submit', async e => {
    e.preventDefault();
    const required = ['#aeTitle', '#aeDate', '#aeStart', '#aeVenue', '#aeDesc'];
    if (required.some(sel => !$(sel).value.trim()))
      return toast('Fill in title, date, start time, venue and description.', true);

    /* チェックが入っているのに金額が空だと、表示側でどう出すか決められません */
    if ($('#aeMemberOn').checked && !$('#aeMemberPrice').value.trim())
      return toast('Member discount is ticked — fill in the member price.', true);
    if ($('#aeEarlyOn').checked && !$('#aeEarlyPrice').value.trim())
      return toast('Early bird is ticked — fill in the price.', true);
    if ($('#aeEarlyOn').checked && !$('#aeEarlyUntil').value && !$('#aeEarlyLimit').value.trim())
      return toast('Early bird is ticked — set a last day, a ticket limit, or both.', true);
    if ($('#aeEarlyOn').checked && $('#aeEarlyUntil').value > $('#aeDate').value)
      return toast('The early bird last day is after the event date — check the year.', true);

    const id = $('#aeId').value;
    const existing = EVENTS.find(x => x.id === id);
    const btn = $('#aeSubmit'), label = btn.textContent;
    const file = $('#aeFile').files[0];

    let image = $('#aeImgClear').checked ? '' : (existing ? existing.image : '');
    if (file) {
      btn.disabled = true; btn.textContent = 'Uploading photo…';
      try { image = await uploadImage(file); }
      catch (err) { btn.disabled = false; btn.textContent = label; return toast(err.message, true); }
      btn.disabled = false; btn.textContent = label;
    }

    const rec = {
      id: id || uid(),
      title: $('#aeTitle').value.trim(),
      date: $('#aeDate').value,
      start: $('#aeStart').value,
      end: $('#aeEnd').value,
      venue: $('#aeVenue').value.trim(),
      address: $('#aeAddr').value.trim(),
      brand:            'asian-social',
      priceCents:       inputToCents($('#aePrice').value),
      currency:         'EUR',
      memberDiscount:   $('#aeMemberOn').checked,
      priceMemberCents: $('#aeMemberOn').checked ? inputToCents($('#aeMemberPrice').value) : null,
      earlyBird:        $('#aeEarlyOn').checked,
      priceEarlyCents:  $('#aeEarlyOn').checked ? inputToCents($('#aeEarlyPrice').value) : null,
      earlyBirdUntil:   $('#aeEarlyOn').checked ? ($('#aeEarlyUntil').value || null) : null,
      earlyBirdLimit:   $('#aeEarlyOn').checked && $('#aeEarlyLimit').value.trim()
                           ? Math.max(1, parseInt($('#aeEarlyLimit').value, 10) || 1) : null,
      image,
      description: $('#aeDesc').value.trim()
    };
    /* 先に Supabase へ保存し、通ってから画面に出します。
       逆にすると、保存に失敗しても一覧には残り、再読み込みで消えます。 */
    btn.disabled = true; btn.textContent = 'Saving…';
    try {
      await pushEvent(rec);
    } catch (err) {
      btn.disabled = false; btn.textContent = label;
      return toast('Not saved: ' + err.message, true);
    }
    btn.disabled = false; btn.textContent = label;

    if (existing) Object.assign(existing, rec); else EVENTS.push(rec);
    saveEvents();
    FORM_FOR = null;
    if (existing) applyRoute(); else location.hash = '#events';
    toast(existing ? 'Event updated' : 'Event published');
    /* 新しいページや日付の変更に、Google が早く気づくように */
    notifyGoogle();
  });

  /* Reminders + exports */
  /* 実際に参加者へ届くので、押した瞬間には送りません。
     何人に送るのかを見せてから送ります。 */
  $('#sendReminder').addEventListener('click', async (e) => {
    const ev = findEvent(rsvpFilter());
    if (!ev) return toast('Pick an event first.', true);
    const list = ADMIN_RSVPS.filter(r => r.eventId === ev.id);
    const heads = new Set(list.map(r => String(r.email || '').toLowerCase())).size;
    if (!heads) return toast('Nobody has booked this event yet.', true);

    const ask = `Send a reminder for "${ev.title}" to ${heads} ${heads > 1 ? 'people' : 'person'}?

They receive it straight away.`;
    if (!confirm(ask)) return;

    const btn = e.currentTarget;
    btn.disabled = true;
    const was = btn.textContent;
    btn.textContent = 'Sending…';
    try {
      const out = await sendEventReminder(ev.id);
      toast('Reminder sent to ' + (out.recipients || heads) + ' attendee(s).');
    } catch (err) {
      toast(err.message, true);
    } finally {
      btn.disabled = false; btn.textContent = was;
    }
  });

  $('#copyEmails').addEventListener('click', async () => {
    const ev = findEvent(rsvpFilter());
    const list = ev ? ADMIN_RSVPS.filter(r => r.eventId === ev.id) : [];
    const emails = [...new Set(list.map(r => r.email))].join(', ');
    if (!emails) return toast('No addresses for that event.', true);
    try { await navigator.clipboard.writeText(emails); toast('Copied ' + list.length + ' address(es).'); }
    catch { prompt('Copy the addresses:', emails); }
  });

  const exportCsv = ev => {
    const rows = ev ? ADMIN_RSVPS.filter(r => r.eventId === ev.id) : ADMIN_RSVPS;
    if (!rows.length) return toast('Nothing to export.', true);
    const slug = ev ? '-' + String(ev.title).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) : '';
    download('asr-rsvps' + slug + '.csv', toCsv(rows), 'text/csv;charset=utf-8');
  };
  $('#exportRsvp').addEventListener('click', () => { const ev = findEvent(rsvpFilter()); if (ev) exportCsv(ev); });
  $('#exportAll').addEventListener('click', () => exportCsv(null));

  /* サインイン・サインアウトのたびに出し分け直します */
  document.addEventListener('member:changed', gate);
  gate();
});
