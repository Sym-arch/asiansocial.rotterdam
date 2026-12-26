/* =========================================================
   Asian Socials — QR受付（checkin.html）
   core.js が必要です。運営と担当者専用なので英語のみです。

   使える人は、運営と、その回の担当に登録されたアカウントだけです。
   判定はすべて DB の関数で行います（25・26 の SQL）。

   QRが読めないときのために、名簿を検索して手で通す道も残しています。
   ========================================================= */

let CI_EVENTS  = [];
let CI_EVENT   = '';
let CI_TICKETS = [];
let CI_COUNTS  = { people_in: 0, people_total: 0 };
let CI_STREAM  = null;
let CI_TIMER   = null;
let CI_BUSY    = false;
let CI_DEMO    = [];

/* 練習用の回（運営にだけ出します）。名前も合言葉も架空で、DBには何も書きません。
   合言葉は checkin-test.html のQRと同じにしてください */
const CI_PRACTICE = 'practice';
const ciDemoTickets = () => [
  { id: 'demo-taro',   secret: 'ASDEMO-TARO',   holder_name: 'Test Taro',   quantity: 2, status: 'valid', checked_in_at: null },
  { id: 'demo-hanako', secret: 'ASDEMO-HANAKO', holder_name: 'Test Hanako', quantity: 1, status: 'valid', checked_in_at: null }
];

/* 本物の回は DB の関数へ、練習の回はこの画面の中だけで答えます */
async function ciRpc(name, args) {
  if (CI_EVENT !== CI_PRACTICE) return callRpc(name, args);
  const fn = name.split('?')[0];
  if (fn === 'door_list') return CI_DEMO.map(tk => ({ ...tk }));
  if (fn === 'door_counts') {
    const sum = list => list.reduce((n, tk) => n + tk.quantity, 0);
    return [{ people_in: sum(CI_DEMO.filter(tk => tk.status === 'used')), people_total: sum(CI_DEMO) }];
  }
  const tk = CI_DEMO.find(x => fn === 'door_scan' ? x.secret === args.p_secret : x.id === args.p_ticket);
  if (fn === 'door_set') {
    if (tk) Object.assign(tk, { status: args.p_in ? 'used' : 'valid', checked_in_at: args.p_in ? new Date().toISOString() : null });
    return null;
  }
  if (!tk) return [{ result: 'not_found' }];
  const result = tk.status === 'used' ? 'used' : 'ok';
  if (result === 'ok') Object.assign(tk, { status: 'used', checked_in_at: new Date().toISOString() });
  return [{ result, ticket_id: tk.id, holder: tk.holder_name, qty: tk.quantity, at_time: tk.checked_in_at }];
}

/* 受付の「今日」。朝6時までは前の日として扱います（26-door-window.sql と同じ） */
const ciToday = () => new Date(Date.now() - 6 * 3600e3).toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' });

const CI_POLL_MS = 5000;
const CI_SHOW    = 100;   /* 何千人でも画面が固まらないように、出すのはこの件数まで */
const CI_PAGE    = 1000;  /* Supabase が1回に返す上限 */
/* 結果を出しておく時間。通れないときは、少し長めにします */
const CI_SHOW_OK_MS = 1600;
const CI_SHOW_NG_MS = 2400;
/* 振動の型。通れる：短く1回。通れない：短く2回と長く1回
   （iPhone の Safari は振動に対応していません） */
const CI_BUZZ_OK = 150;
const CI_BUZZ_NG = [90, 70, 90, 70, 400];

const ciCanvas = document.createElement('canvas');
let ciLast = '', ciSeen = 0, ciModalTimer = null;

const ciIcon = paths => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"
  stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const CI_ICON_CAMERA = ciIcon('<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>');
const CI_ICON_CLOSE  = ciIcon('<path d="M6 6l12 12M18 6L6 18"/>');

function ciShell(inner) {
  return `<section class="sec sec--flush ci"><div class="wrap">${inner}</div></section>`;
}

function ciMessage(text, button) {
  return ciShell(`
    <h1 class="ci__h1">Door check-in</h1>
    <p class="ci__lead">${esc(text)}</p>
    ${button}`);
}

const ciOutButton = '<button class="mini" type="button" id="ciOut">Sign out</button>';

function pageHTML() {
  return ciShell(`
    <h1 class="ci__h1">Door check-in</h1>

    <div class="ci__controls">
      <select id="ciEvent" aria-label="Event">
        ${CI_EVENTS.map(e => `<option value="${esc(e.id)}" ${e.id === CI_EVENT ? 'selected' : ''}>
          ${esc(e.event_date ? e.event_date + ' — ' + e.title : e.title)}</option>`).join('')}
      </select>
      <button class="ci__cam" type="button" id="ciCam" aria-label="Start camera">${CI_ICON_CAMERA}</button>
    </div>

    <!-- 読み取り中は画面全体を覆い、中央にカメラの映像だけを出します -->
    <div class="ci__scan" id="ciScan" role="dialog" aria-modal="true" aria-label="Scanner" hidden>
      <button class="ci__close" type="button" id="ciClose" aria-label="Close scanner">${CI_ICON_CLOSE}</button>
      <video id="ciVideo" class="ci__video" playsinline muted></video>
    </div>

    <p class="ci__count"><b id="ciIn">0</b> of <span id="ciTotal">0</span> people in</p>

    <input class="ci__search" id="ciSearch" type="search" placeholder="Name or code" aria-label="Search name or code" autocomplete="off">
    <ul class="ci__list" id="ciList"></ul>

    <div class="ci__modal" id="ciModal" role="alert" hidden></div>

    <div class="ci__foot">${ciOutButton}</div>`);
}

function rowHTML(tk) {
  const used = tk.status === 'used';
  const off  = tk.status === 'void';
  const at = used && tk.checked_in_at
    ? new Date(tk.checked_in_at).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })
    : '';
  return `
    <li class="ci__row ${used ? 'is-in' : ''}">
      <label>
        <input type="checkbox" data-id="${esc(tk.id)}" ${used ? 'checked' : ''} ${off ? 'disabled' : ''}>
        <span class="ci__who">
          <b>${esc(personName(tk.holder_name))}</b>
          <span><span class="ci__code">#${esc(doorCode(tk.id))}</span> · ${esc(tk.quantity)} ${tk.quantity > 1 ? 'people' : 'person'}${at ? ' · ' + esc(at) : ''}${off ? ' · cancelled' : ''}</span>
        </span>
      </label>
    </li>`;
}

function paintList() {
  const list = $('#ciList');
  if (!list) return;
  const needle = $('#ciSearch').value.trim().toLowerCase().replace(/^#/, '');
  const hits = needle
    ? CI_TICKETS.filter(tk => (tk.holder_name + ' ' + doorCode(tk.id)).toLowerCase().includes(needle))
    : CI_TICKETS;
  const more = hits.length - CI_SHOW;
  list.innerHTML = (hits.length
    ? hits.slice(0, CI_SHOW).map(rowHTML).join('')
    : `<li class="ci__empty">${CI_TICKETS.length ? 'No match.' : 'No bookings for this event yet.'}</li>`)
    + (more > 0 ? `<li class="ci__empty">${more} more — search to find them.</li>` : '');
}

function paintCounts() {
  if ($('#ciIn'))    $('#ciIn').textContent = CI_COUNTS.people_in;
  if ($('#ciTotal')) $('#ciTotal').textContent = CI_COUNTS.people_total;
}

async function pullCounts() {
  const event = CI_EVENT;
  if (!event) return;
  const rows = await ciRpc('door_counts', { p_event: event });
  if (event !== CI_EVENT) return;
  CI_COUNTS = rows[0] || CI_COUNTS;
  paintCounts();
}

async function pullList() {
  const event = CI_EVENT;
  const all = [];
  for (let from = 0; event; from += CI_PAGE) {
    const page = await ciRpc(`door_list?limit=${CI_PAGE}&offset=${from}`, { p_event: event });
    all.push(...page);
    if (page.length < CI_PAGE) break;
  }
  if (event !== CI_EVENT) return;
  CI_TICKETS = all;
  paintList();
}

const reload = () => Promise.all([pullList(), pullCounts()]).catch(err => toast(err.message, true));

/* --- 結果の表示 --------------------------------------------------------- */

function hideResult() {
  clearTimeout(ciModalTimer);
  if ($('#ciModal')) $('#ciModal').hidden = true;
}

/* 画面の中央に、○×と名前・人数・回の名前を一瞬だけ出します */
function showResult(kind, { note = '', name = '', qty = 0 } = {}) {
  const box = $('#ciModal');
  if (!box) return;
  const ok = kind === 'ok';
  const event = (CI_EVENTS.find(e => e.id === CI_EVENT) || {}).title || '';
  box.innerHTML = `
    <div class="ci__card is-${kind}">
      <span class="ci__mark" aria-label="${ok ? 'Let in' : 'Do not let in'}">${ok ? '✓' : '✕'}</span>
      ${name ? `<b>${esc(personName(name))}</b>` : ''}
      ${qty ? `<span class="ci__qty">${esc(qty)} ${qty > 1 ? 'people' : 'person'}</span>` : ''}
      ${note ? `<span class="ci__note">${esc(note)}</span>` : ''}
      <span class="ci__event">${esc(event)}</span>
    </div>`;
  box.hidden = false;
  clearTimeout(ciModalTimer);
  ciModalTimer = setTimeout(hideResult, ok ? CI_SHOW_OK_MS : CI_SHOW_NG_MS);
  if (navigator.vibrate) navigator.vibrate(ok ? CI_BUZZ_OK : CI_BUZZ_NG);
}

/* --- カメラ ------------------------------------------------------------- */

async function handleCode(code) {
  /* かざしっぱなしの同じQRを「使用済み」と鳴らさないようにします */
  const now = Date.now();
  const same = code === ciLast && now - ciSeen < 2500;
  ciLast = code; ciSeen = now;
  if (same || CI_BUSY) return;

  CI_BUSY = true;
  try {
    const [r] = await ciRpc('door_scan', { p_event: CI_EVENT, p_secret: code });
    const who = { name: r.holder || '', qty: r.qty || 0 };
    if (r.result === 'ok') {
      showResult('ok', who);
      const hit = CI_TICKETS.find(tk => tk.id === r.ticket_id);
      if (hit) { hit.status = 'used'; hit.checked_in_at = r.at_time; paintList(); }
      pullCounts().catch(() => {});
    } else if (r.result === 'used') {
      const at = r.at_time ? new Date(r.at_time).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' }) : '';
      showResult('used', { ...who, note: 'Already used' + (at ? ' at ' + at : '') });
    } else if (r.result === 'wrong_event') {
      showResult('bad', { note: 'Ticket is for another event' });
    } else if (r.result === 'void') {
      showResult('bad', { ...who, note: 'Cancelled ticket' });
    } else {
      showResult('bad', { note: 'Not a valid ticket' });
    }
  } catch (err) {
    ciLast = '';   /* 通信の失敗は、同じQRをすぐ読み直せるようにします */
    showResult('bad', { note: 'Could not check — try again' });
    toast(err.message, true);
  }
  CI_BUSY = false;
}

async function scanLoop(stream) {
  const video = $('#ciVideo');
  const ctx = ciCanvas.getContext('2d', { willReadFrequently: true });
  while (CI_STREAM === stream) {
    if (video.videoWidth && !document.hidden) {
      ciCanvas.width = video.videoWidth;
      ciCanvas.height = video.videoHeight;
      ctx.drawImage(video, 0, 0);
      try {
        const found = await ZXingWASM.readBarcodes(
          ctx.getImageData(0, 0, ciCanvas.width, ciCanvas.height),
          { formats: ['QRCode'], tryHarder: true, maxNumberOfSymbols: 1 });
        if (found.length && found[0].text && CI_STREAM === stream) await handleCode(found[0].text);
      } catch (err) {
        toast('Scanner could not load. Check the connection.', true);
        stopCamera();
        return;
      }
    }
    await new Promise(r => setTimeout(r, 80));
  }
}

function stopCamera() {
  if (CI_STREAM) CI_STREAM.getTracks().forEach(tr => tr.stop());
  CI_STREAM = null;
  if ($('#ciScan')) $('#ciScan').hidden = true;
  document.body.style.overflow = '';
}

async function startCamera() {
  if (CI_STREAM) return;
  try {
    CI_STREAM = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }
    });
  } catch (err) {
    toast('Camera not available. Allow camera access in your browser.', true);
    return;
  }
  const video = $('#ciVideo');
  video.srcObject = CI_STREAM;
  $('#ciScan').hidden = false;
  document.body.style.overflow = 'hidden';
  await video.play();
  scanLoop(CI_STREAM);
}

/* --- 画面 --------------------------------------------------------------- */

function wirePage() {
  $('#ciEvent').addEventListener('change', () => {
    CI_EVENT = $('#ciEvent').value;
    CI_DEMO = ciDemoTickets();
    CI_TICKETS = []; CI_COUNTS = { people_in: 0, people_total: 0 }; ciLast = '';
    hideResult(); paintList(); paintCounts(); reload();
  });
  $('#ciCam').addEventListener('click', startCamera);
  $('#ciClose').addEventListener('click', stopCamera);
  $('#ciModal').addEventListener('click', hideResult);
  $('#ciSearch').addEventListener('input', paintList);
  $('#ciList').addEventListener('change', async e => {
    const box = e.target.closest('input[type=checkbox][data-id]');
    if (!box) return;
    box.disabled = true;
    try {
      await ciRpc('door_set', { p_ticket: box.dataset.id, p_in: box.checked });
    } catch (err) {
      toast(err.message, true);
    }
    await reload();
  });
}

function showAndWire(html) {
  stopCamera();
  clearInterval(CI_TIMER);
  $('#checkinMain').innerHTML = html;
  const out = $('#ciOut');
  if (out) out.addEventListener('click', () => { signOut(); boot(); });
  initShell();
}

async function boot() {
  if (!isSignedIn()) {
    showAndWire(ciMessage('Sign in with your staff account to start checking tickets.',
      '<button class="btn btn--brand" type="button" data-member>Sign in</button>'));
    return;
  }
  await loadMember();

  try {
    CI_EVENTS = await callRpc('my_door_events');
  } catch (err) {
    showAndWire(ciMessage('Could not load your events: ' + err.message, ciOutButton));
    return;
  }
  /* DB でも絞っていますが、画面でも今日と明日の回だけにします */
  const today = ciToday();
  const tomorrow = new Date(Date.parse(today) + 86400e3).toISOString().slice(0, 10);
  CI_EVENTS = CI_EVENTS.filter(e => e.event_date >= today && e.event_date <= tomorrow);
  if (await isAdminUser().catch(() => false)) {
    CI_EVENTS.push({ id: CI_PRACTICE, title: 'Practice — test QR', event_date: '' });
  }
  if (!CI_EVENTS.length) {
    showAndWire(ciMessage('No event to check in today or tomorrow for this account.', ciOutButton));
    return;
  }

  /* いちばん近い回を最初に選びます（並びは日付の新しい順） */
  const next = CI_EVENTS.filter(e => e.event_date).pop() || CI_EVENTS[0];
  if (!CI_EVENTS.some(e => e.id === CI_EVENT)) CI_EVENT = next.id;
  if (!CI_DEMO.length) CI_DEMO = ciDemoTickets();

  showAndWire(pageHTML());
  wirePage();
  await reload();
  /* 名簿は大きいので、数だけをこまめに、名簿は1分ごとに読み直します */
  let tick = 0;
  CI_TIMER = setInterval(() => {
    if (document.hidden) return;
    if (++tick % 12 === 0) reload();
    else pullCounts().catch(() => {});
  }, CI_POLL_MS);
}

document.addEventListener('DOMContentLoaded', () => {
  document.addEventListener('member:changed', () => { closeMemberModal(); boot(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && CI_EVENT) reload(); });
  $('#checkinMain').innerHTML = ciShell('<div class="empty">…</div>');
  document.addEventListener('keydown', e => { if (e.key === 'Escape') stopCamera(); });
  boot();
});
