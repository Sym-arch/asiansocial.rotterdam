/* =========================================================
   Asian Socials — QR受付（checkin.html）
   core.js が必要です。運営と担当者専用なので英語のみです。

   使える人は、運営と、その回の担当に登録されたアカウントだけです。
   判定はすべて DB の関数で行います（25-door-staff.sql）。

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
const ciCanvas   = document.createElement('canvas');
let ciLast = '', ciSeen = 0;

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
      <button class="btn btn--brand" type="button" id="ciCam">Start camera</button>
    </div>

    <video id="ciVideo" class="ci__video" playsinline muted hidden></video>
    <div class="ci__result" id="ciResult" role="status" aria-live="assertive" hidden></div>

    <div class="ci__bar">
      <p class="ci__count"><b id="ciIn">0</b> of <span id="ciTotal">0</span> people in</p>
    </div>

    <input class="ci__search" id="ciSearch" type="search" placeholder="Name or code" aria-label="Search name or code" autocomplete="off">
    <ul class="ci__list" id="ciList"></ul>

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
  if (!CI_EVENT) return;
  const rows = await ciRpc('door_counts', { p_event: CI_EVENT });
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

/* --- カメラ ------------------------------------------------------------- */

function showResult(kind, title, detail) {
  const box = $('#ciResult');
  box.hidden = false;
  box.className = 'ci__result is-' + kind;
  box.innerHTML = `<b>${esc(title)}</b>${detail ? `<span>${esc(detail)}</span>` : ''}`;
}

async function handleCode(code) {
  /* かざしっぱなしの同じQRを「使用済み」と鳴らさないようにします */
  const now = Date.now();
  const same = code === ciLast && now - ciSeen < 2500;
  ciLast = code; ciSeen = now;
  if (same || CI_BUSY) return;

  CI_BUSY = true;
  showResult('wait', 'Checking…');
  try {
    const [r] = await ciRpc('door_scan', { p_event: CI_EVENT, p_secret: code });
    const who = r.holder ? `${personName(r.holder)} · ${r.qty} ${r.qty > 1 ? 'people' : 'person'}` : '';
    if (r.result === 'ok') {
      showResult('ok', `Let in ${r.qty}`, who);
      const hit = CI_TICKETS.find(tk => tk.id === r.ticket_id);
      if (hit) { hit.status = 'used'; hit.checked_in_at = r.at_time; paintList(); }
      pullCounts().catch(() => {});
    } else if (r.result === 'used') {
      const at = r.at_time ? new Date(r.at_time).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' }) : '';
      showResult('used', 'Already used' + (at ? ' at ' + at : ''), who);
    } else if (r.result === 'wrong_event') {
      showResult('bad', 'Ticket is for another event');
    } else if (r.result === 'void') {
      showResult('bad', 'Cancelled ticket', who);
    } else {
      showResult('bad', 'Not a valid ticket');
    }
    if (navigator.vibrate) navigator.vibrate(r.result === 'ok' ? 100 : [100, 80, 100]);
  } catch (err) {
    ciLast = '';   /* 通信の失敗は、同じQRをすぐ読み直せるようにします */
    showResult('bad', 'Could not check — try again', err.message);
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
        showResult('bad', 'Scanner could not load', 'Check the connection, or use the search below.');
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
  if ($('#ciVideo')) $('#ciVideo').hidden = true;
  if ($('#ciCam'))   $('#ciCam').textContent = 'Start camera';
}

async function startCamera() {
  if (CI_STREAM) { stopCamera(); return; }
  try {
    CI_STREAM = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }
    });
  } catch (err) {
    showResult('bad', 'Camera not available', 'Allow camera access in your browser, or use the search below.');
    return;
  }
  const video = $('#ciVideo');
  video.srcObject = CI_STREAM;
  video.hidden = false;
  await video.play();
  $('#ciCam').textContent = 'Stop camera';
  $('#ciResult').hidden = true;
  scanLoop(CI_STREAM);
}

/* --- 画面 --------------------------------------------------------------- */

function wirePage() {
  $('#ciEvent').addEventListener('change', () => {
    CI_EVENT = $('#ciEvent').value;
    CI_DEMO = ciDemoTickets();
    CI_TICKETS = []; CI_COUNTS = { people_in: 0, people_total: 0 }; ciLast = '';
    $('#ciResult').hidden = true;
    paintList(); paintCounts(); reload();
  });
  $('#ciCam').addEventListener('click', startCamera);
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
  boot();
});
