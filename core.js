/* =========================================================
   Asian Socials — shared core
   Loaded by every page (index.html / event.html / booked.html)
   ========================================================= */

const CONFIG = {
  /* Where every form submission is delivered. */
  contactEmail: 'info@asiansocials.nl',
  orgName: 'Asian Socials',
  /* 公開ドメイン。www.asiansocials.nl と asiansocial-rotterdam.vercel.app の
     両方で同じ内容が出るため、canonical はこちらに寄せています。
     ドメインを変えるときは index/event.html の canonical・og:url・構造化データ、
     robots.txt、sitemap.xml も合わせて差し替えてください */
  siteUrl: 'https://www.asiansocials.nl',
  /* 管理画面は別のサブドメインです（admin.html）。vercel.json で振り分けています */
  adminUrl: 'https://admin.asiansocials.nl/',
  timezone: 'Europe/Amsterdam',

  /* Admin sign-in uses Supabase Auth (email + password) — see README.
     Create the account in the Supabase dashboard and keep sign-ups disabled. */

  /* --- Email delivery (optional, pick ONE; see README.md) ---------------
     1) EmailJS  → sends a confirmation to the attendee AND a copy to you.
     2) Formspree → forwards the submission to your inbox.
     If both are empty the site falls back to a pre-filled mail draft. */
  emailjs: {
    /* public key: meant to be visible in the browser. Lock it down with
       Allowed Origins in the EmailJS dashboard (Account -> Security). */
    publicKey:        'WHpmrGhiE_fnmgVIf',
    serviceId:        'service_4qjs2t6',
    rsvpTemplateId:   'template_tzbl1vq',   // 予約確認（参加者宛 + Bcc）
    contactTemplateId:'template_0ffqo56'    // パートナー問い合わせ（自分宛）
  },
  formspreeEndpoint: '',    // e.g. 'https://formspree.io/f/xxxxxxx'

  /* --- Image uploads (Supabase Storage) --------------------------------
     Photos are uploaded from the Admin panel, never pasted as URLs.
     Fill these in and every upload lands in your Supabase bucket and is
     served from its public URL. Leave them empty and photos are kept in
     the admin's own browser instead (fine for testing, not for a live site).
     Setup steps are in README.md. */
  supabase: {
    url:     'https://wbdeeltqrmilmxmatdge.supabase.co',
    /* anon key: public by design, safe to ship in the browser.
       NEVER put the service_role key here. */
    anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndiZGVlbHRxcm1pbG14bWF0ZGdlIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODgxMDMyOTEsImV4cCI6MjEwMzY3OTI5MX0.Xl81j-lH-eH1k1Y5k4QLp-cpIWA3l5y7zKDc0u2rQ0s',
    bucket:  'event-photos' // must be a PUBLIC storage bucket
  }
};

/* ---------------------------------------------------------
   Storage
   --------------------------------------------------------- */
const DB = {
  key: n => 'asr.' + n,
  get(name, fallback) {
    try { const v = localStorage.getItem(DB.key(name)); return v ? JSON.parse(v) : fallback; }
    catch { return fallback; }
  },
  set(name, value) {
    try { localStorage.setItem(DB.key(name), JSON.stringify(value)); return true; }
    catch (e) { toast('Storage is full — try removing uploaded photos.', true); return false; }
  }
};

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/* ---------------------------------------------------------
   Seed content (first visit only)
   --------------------------------------------------------- */
/* No demo content: everything is created from the Admin panel. */
const SEED_EVENTS = [];

let EVENTS = DB.get('events', null) || SEED_EVENTS.slice();
let RSVPS  = DB.get('rsvps',  []);
if (!DB.get('events', null)) DB.set('events', EVENTS);

const saveEvents = () => DB.set('events', EVENTS);
const saveRsvps  = () => DB.set('rsvps',  RSVPS);

/* ---------------------------------------------------------
   Small helpers
   --------------------------------------------------------- */
const $  = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/* Parse "YYYY-MM-DD" + "HH:MM" as a local date (never UTC-shifted). */
function toDate(dateStr, timeStr) {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  const [hh, mm] = String(timeStr || '00:00').split(':').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0);
}
const startOf = ev => toDate(ev.date, ev.start);
/* 23:00–04:00 のように日をまたぐ回は、終わりを翌日にします。
   同じ日の 04:00 とすると、始まる前に「終了」になります */
const endOf = ev => {
  const end = toDate(ev.date, ev.end || ev.start);
  if (ev.end && end <= startOf(ev)) end.setDate(end.getDate() + 1);
  return end;
};
const isPast  = ev => endOf(ev).getTime() < Date.now();

/* 日付を表示するロケール。英語は日/月/年で読む欧州式にします（米国式と紛れるため） */
const dateLocale = () => {
  const l = currentLang();
  return l === 'en' ? 'en-GB' : l;
};

const fmtDate = (ev, opt) => startOf(ev).toLocaleDateString(dateLocale(),
  opt || { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const fmtLong = ev => fmtDate(ev, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const fmtTime = ev => ev.start + (ev.end ? '–' + ev.end : '');

const byDate = (a, b) => startOf(a) - startOf(b);
const upcoming = () => EVENTS.filter(e => !isPast(e)).sort(byDate);
const findEvent = id => EVENTS.find(e => e.id === id);

/* =========================================================
   イベント説明のマークダウン
   AI が書いた説明文（見出し・太字・箇条書き）をそのまま貼れるようにします。
   ライブラリは入れません。ビルドの無いサイトに外部スクリプトを足すと、
   読み込み失敗で説明文ごと消える危険があるうえ、使う記法はごく一部だからです。
   先に esc() で全部エスケープしてから記法だけを戻すので、
   説明文に <script> などが書かれても HTML としては動きません。
   ========================================================= */
function mdInline(escaped) {
  return escaped
    /* リンクは http(s) と mailto だけ。javascript: などは文字のまま残します */
    .replace(/\[([^\]]+)\]\(((?:https?:\/\/|mailto:)[^\s)]+)\)/g,
      '<a href="$2" target="_blank" rel="noopener">$1</a>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*(?=\S)(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/__(?=\S)(.+?)__/g, '<strong>$1</strong>')
    /* 斜体は * だけ。_ は URL や名前の中に普通に出てくるので拾いません */
    .replace(/(^|[^*\w])\*(?=\S)([^*]+?)\*(?!\w)/g, '$1<em>$2</em>');
}

const MD_LIST = /^\s*(?:([-*+•・])|(\d+)[.)])\s+(.*)$/;
const MD_RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;

function mdToHtml(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let para = [], list = null;   /* list = { tag, items } */
  const flushPara = () => {
    if (para.length) out.push('<p>' + para.map(l => mdInline(esc(l))).join('<br>') + '</p>');
    para = [];
  };
  const flushList = () => {
    if (list) out.push(`<${list.tag}>` + list.items.map(i => '<li>' + mdInline(esc(i)) + '</li>').join('') + `</${list.tag}>`);
    list = null;
  };
  for (const raw of lines) {
    const line = raw.trimEnd();
    let m;
    if (!line.trim()) { flushPara(); flushList(); continue; }
    /* 区切り線は箇条書きより先に見ます（「- - -」が箇条書きに取られないように） */
    if (MD_RULE.test(line)) { flushPara(); flushList(); out.push('<hr>'); continue; }
    if ((m = line.match(/^\s*(#{1,6})\s+(.*?)\s*#*\s*$/))) {
      flushPara(); flushList();
      /* ページ側に「About this event」の h2 があるので、# と ## は h3、それ以下は h4 */
      const tag = m[1].length <= 2 ? 'h3' : 'h4';
      out.push(`<${tag}>${mdInline(esc(m[2]))}</${tag}>`);
      continue;
    }
    if ((m = line.match(MD_LIST))) {
      flushPara();
      const tag = m[2] ? 'ol' : 'ul';
      if (list && list.tag !== tag) flushList();
      if (!list) list = { tag, items: [] };
      list.items.push(m[3]);
      continue;
    }
    if ((m = line.match(/^\s*>\s?(.*)$/))) {
      flushPara(); flushList();
      out.push('<blockquote>' + mdInline(esc(m[1])) + '</blockquote>');
      continue;
    }
    /* 箇条書きの直後の字下げ行は、前の項目の続きとして扱います */
    if (list && /^\s{2,}\S/.test(raw)) { list.items[list.items.length - 1] += ' ' + line.trim(); continue; }
    flushList();
    para.push(line.trim());
  }
  flushPara(); flushList();
  return out.join('\n');
}

/* カードの抜粋・カレンダー・メール用。記号を外して普通の文章に戻します */
function mdPlain(text) {
  return String(text || '').replace(/\r\n?/g, '\n').split('\n').map(l => l
    .replace(MD_RULE, '')
    .replace(/^\s*#{1,6}\s+/, '')
    .replace(/^\s*[-*+]\s+/, '• ')
    .replace(/^\s*>\s?/, '')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '$1 ($2)')
    .replace(/\*\*(.+?)\*\*|__(.+?)__/g, '$1$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/(^|[^*\w])\*(?=\S)([^*]+?)\*(?!\w)/g, '$1$2')
  ).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/* ヒーローのリード文。見出しや区切り線を飛ばして、最初の本文を1行だけ取ります */
function mdLead(text) {
  const lines = String(text || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const body = lines.find(l => !/^#{1,6}\s/.test(l) && !MD_RULE.test(l)) || '';
  return mdPlain(body).replace(/^•\s*/, '');
}

/* Shared card markup — used by the home rails and by the sub-pages. */
function eventCardHTML(ev) {
  const done = isPast(ev);
  const plain = mdPlain(ev.description).replace(/\s+/g, ' ');
  const teaser = plain.length > 118 ? esc(plain.slice(0, 118)) + '…' : esc(plain);
  return `<a class="ev-card${done ? ' is-past' : ''}" href="${esc(eventUrl(ev.id))}">
    <span class="ev-card__img">
      ${ev.image ? `<img src="${esc(ev.image)}" alt="${esc(ev.title)}" loading="lazy">` : ''}
      ${done ? `<span class="ev-card__tag">${esc(t('card.past'))}</span>` : ''}
    </span>
    <span class="ev-card__date">
      <span>${esc(fmtDate(ev, { weekday: 'short', day: 'numeric', month: 'short' }))}</span>
      <span>${esc(ev.start)}</span>
    </span>
    <h3>${esc(ev.title)}</h3>
    <p>${teaser}</p>
    <span class="ev-card__foot">
      <span>${esc(ev.venue)}</span>
      <b>${done ? esc(t('card.finished')) : esc(priceFor(ev).label)}</b>
    </span>
  </a>`;
}

function toast(msg, isErr) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.toggle('is-err', !!isErr);
  el.classList.add('is-on');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove('is-on'), 4200);
}

function download(filename, content, mime) {
  const blob = new Blob([content], { type: mime || 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/* ---------------------------------------------------------
   Photo uploads
   Admin picks a file; it goes to Supabase Storage when configured,
   otherwise it stays in this browser as a data URL.
   --------------------------------------------------------- */
const supabaseReady = () => {
  const s = CONFIG.supabase || {};
  return Boolean(s.url && s.anonKey && s.bucket);
};

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error('Could not read that file.'));
    r.readAsDataURL(file);
  });
}

/**
 * Upload one image and return the URL to store on the event / article.
 * @returns {Promise<string>}
 */
async function uploadImage(file) {
  if (!file) return '';
  if (!/^image\//.test(file.type)) throw new Error('That file is not an image.');

  const s = CONFIG.supabase;
  let name = Date.now().toString(36) + '-' +
             file.name.toLowerCase().replace(/[^a-z0-9.\-]+/g, '-').replace(/^-+|-+$/g, '');

  /* 写真は配信量がそのまま利用枠に響くので、縮めて JPEG にしてから置きます
     （shrinkImage は community.js。管理画面では読み込まれています） */
  if (typeof shrinkImage === 'function') {
    const small = await shrinkImage(file, 1600, 0.85);
    if (small !== file) {
      file = small;
      name = name.replace(/\.[a-z0-9]+$/, '') + '.jpg';
    }
  }

  if (supabaseReady()) {
    const base = s.url.replace(/\/+$/, '');
    /* バケットへの書き込みは管理者だけに絞るので、匿名キーではなく
       ログイン中のトークンで送ります（未ログインなら匿名キーに戻ります）。 */
    await ensureSession();
    const res = await fetch(`${base}/storage/v1/object/${encodeURIComponent(s.bucket)}/${encodeURIComponent(name)}`, {
      method: 'POST',
      headers: {
        apikey: s.anonKey,
        Authorization: 'Bearer ' + sbToken(),
        'Content-Type': file.type,
        /* No x-upsert: an upsert is checked against the UPDATE policy, which
           would force a second policy in Supabase. File names already carry a
           timestamp, so a plain insert never collides. */
        'cache-control': 'max-age=31536000'
      },
      body: file
    });
    if (!res.ok) {
      const detail = (await res.text().catch(() => '')).slice(0, 160);
      throw new Error(`Upload failed (${res.status}). ${detail}`);
    }
    return `${base}/storage/v1/object/public/${s.bucket}/${name}`;
  }

  /* No storage configured — keep it in this browser. */
  if (file.size > 1.6 * 1024 * 1024)
    throw new Error('Without Supabase configured, photos must be under 1.6 MB.');
  return fileToDataUrl(file);
}

const slug = s => String(s).replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').toLowerCase();
const isEmail = s => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s));

/**
 * 計測へ1件送ります（GTM の dataLayer に積むだけ）。
 * GTM 側でタグを公開していなければ、ここは何も起こしません。
 * 計測の失敗で予約や決済が止まらないよう、必ず握りつぶします。
 */
function track(event, params) {
  try {
    /* Google タグ（gtag）があれば、そちらで送ります。これなら GTM 側で
       タグを作らなくても GA4 に届きます。本番で確かめた結果、dataLayer に
       積むだけでは届きませんでした（受け取るタグが無いため）。

       注意: 同じイベント名の GA4 タグを GTM 側にも作ると、二重に数えられます。 */
    if (typeof gtag === 'function') {
      gtag('event', event, params || {});
      return;
    }
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push(Object.assign({ event: event }, params || {}));
  } catch (err) {
    console.warn('track failed:', err.message);
  }
}
/* 古い予約には、名前の代わりにメールアドレスが入っています。
   券面や受付名簿にアドレスをそのまま大きく出したくないので、
   @ より前だけにします。行そのものは set_my_name が直します。 */
const personName = s => {
  const v = String(s == null ? '' : s).trim();
  return isEmail(v) ? v.split('@')[0] : v;
};
/* イベントのページは /e/<id> です。この住所だけ、サーバー側が
   そのイベント固有の見出し・説明・写真・構造化データを付けて返します
   （api/event-page.mjs）。古い /event.html?id=... は転送されます。 */
const eventUrl = id => '/e/' + encodeURIComponent(id);
/* Absolute URL against the page the visitor is on — works on any domain,
   so emails can link back without hard-coding the host. */
const absUrl = path => new URL(path, location.href).href;

/* ---------------------------------------------------------
   Calendar links (Google Calendar / .ics)
   --------------------------------------------------------- */
const pad = n => String(n).padStart(2, '0');
function stampLocal(d) {
  return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + 'T' +
         pad(d.getHours()) + pad(d.getMinutes()) + '00';
}

function eventDetailsText(ev) {
  return [
    mdPlain(ev.description),
    '',
    'Venue: ' + ev.venue,
    ev.address ? 'Address: ' + ev.address : '',
    'Price: ' + priceFor(ev).label,
    '',
    'Hosted by ' + CONFIG.orgName + ' · ' + CONFIG.contactEmail
  ].filter(Boolean).join('\n');
}

function googleCalendarUrl(ev) {
  const s = startOf(ev);
  const e = ev.end ? endOf(ev) : new Date(s.getTime() + 2 * 3600 * 1000);
  const p = new URLSearchParams({
    action: 'TEMPLATE',
    text: ev.title + ' | ' + CONFIG.orgName,
    dates: stampLocal(s) + '/' + stampLocal(e),
    ctz: CONFIG.timezone,
    details: eventDetailsText(ev),
    location: [ev.venue, ev.address].filter(Boolean).join(', '),
    sprop: 'website:' + CONFIG.siteUrl
  });
  return 'https://calendar.google.com/calendar/render?' + p.toString();
}

function mailtoUrl(to, subject, body) {
  return 'mailto:' + to + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
}
function gmailComposeUrl({ to, bcc, subject, body }) {
  const p = new URLSearchParams({ view: 'cm', fs: '1', tf: '1' });
  if (to) p.set('to', to);
  if (bcc) p.set('bcc', bcc);
  p.set('su', subject); p.set('body', body);
  return 'https://mail.google.com/mail/?' + p.toString();
}

/* ---------------------------------------------------------
   Email delivery
   --------------------------------------------------------- */
let emailjsReady = null;
function loadEmailJs() {
  if (emailjsReady) return emailjsReady;
  emailjsReady = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/@emailjs/browser@4/dist/email.min.js';
    s.onload = () => { try { window.emailjs.init({ publicKey: CONFIG.emailjs.publicKey }); resolve(window.emailjs); } catch (e) { reject(e); } };
    s.onerror = reject;
    document.head.appendChild(s);
  });
  return emailjsReady;
}

/**
 * Deliver a submission to CONFIG.contactEmail.
 * @returns {Promise<'emailjs'|'formspree'|'manual'>}
 */
async function deliver(kind, params) {
  const ej = CONFIG.emailjs;
  if (ej.publicKey && ej.serviceId) {
    const tpl = kind === 'rsvp' ? (ej.rsvpTemplateId || ej.contactTemplateId) : (ej.contactTemplateId || ej.rsvpTemplateId);
    if (tpl) {
      const lib = await loadEmailJs();
      await lib.send(ej.serviceId, tpl, Object.assign({ to_email: CONFIG.contactEmail }, params));
      return 'emailjs';
    }
  }
  if (CONFIG.formspreeEndpoint) {
    const res = await fetch(CONFIG.formspreeEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(params)
    });
    if (!res.ok) throw new Error('Formspree responded ' + res.status);
    return 'formspree';
  }
  return 'manual';
}

/* ---------------------------------------------------------
   RSVP — shared by the home page and the event page
   --------------------------------------------------------- */
function rsvpConfirmationBody(rsvp, ev) {
  return `Hi ${rsvp.name},

You're booked for:

  ${ev.title}
  ${fmtLong(ev)}
  ${fmtTime(ev)} (${CONFIG.timezone})
  ${ev.venue}${ev.address ? ', ' + ev.address : ''}
  ${priceFor(ev).label} · ${rsvp.guests} ${rsvp.guests > 1 ? 'people' : 'person'}

Add it to your calendar:
${googleCalendarUrl(ev)}

${mdPlain(ev.description)}

See you there!
${CONFIG.orgName}
${CONFIG.contactEmail}`;
}

/**
 * Validate, store and deliver an RSVP, then hand back where to go next.
 * @returns {Promise<{rsvp:object, mode:string}>}  throws Error(message) on invalid input
 */
async function submitRsvp(input) {
  const ev = findEvent(input.eventId);
  const guests = Number(input.guests) || 1;
  if (!ev) throw new Error(t('rsvp.err.event'));
  if (ev.registrationClosed) throw new Error(t('rsvp.err.closed'));

  /* サインイン済みなら入力させない。
     未サインインなら、予約と同時に無料会員を作ります。 */
  if (isSignedIn()) {
    const known = (MEMBER && MEMBER.profile && MEMBER.profile.name || '').trim();
    const given = String(input.name || '').trim();
    /* 登録済みの人には名前を聞きません（予約の手間を増やさないため）。
       プロフィールに名前が無い古いアカウントだけ、メールアドレスの前半を
       名前の代わりにします。名前は「Your details」でいつでも直せます。 */
    const fallback = personName(signedInAs());

    input = Object.assign({}, input, { name: known || given || fallback, email: signedInAs() });

    /* 名前を初めて教えてもらったので控えます。次回から聞きません */
    if (!known && given) {
      try { await saveProfile({ name: given, locale: currentLang() }); }
      catch (err) { console.warn('name not saved:', err.message); }
    }
  } else {
    if (!input.name || !input.email) throw new Error(t('rsvp.err.required'));
    if (!isEmail(input.email)) throw new Error(t('rsvp.err.email'));
    if (!passwordOk(input.password)) throw new Error(t('account.err.password'));
    try {
      await signUp(input.email, input.password, input.name);
    } catch (err) {
      /* 既存のアドレスなら、パスワードを推測させずサインインへ向けます */
      if (/already|registered|exists/i.test(err.message)) throw new Error(t('rsvp.err.exists'));
      throw err;
    }
  }

  if (!input.name || !input.email) throw new Error(t('rsvp.err.required'));
  if (!isEmail(input.email)) throw new Error(t('rsvp.err.email'));

  const rsvp = {
    id: uid(), eventId: ev.id, eventTitle: ev.title, eventDate: ev.date,
    name: input.name, email: input.email, guests,
    createdAt: new Date().toISOString()
  };
  RSVPS.push(rsvp); saveRsvps();

  /* the booking belongs in the table; the confirmation email is the backstop
     if the write fails, so never block the visitor on it */
  if (supabaseReady()) {
    sbInsert('rsvps', {
      id: rsvp.id, event_id: ev.id, event_title: ev.title, event_date: ev.date,
      name: rsvp.name, email: rsvp.email, guests
    }).catch(err => console.warn('rsvp not stored:', err.message));

    /* 発券も同じく「失敗しても予約は通す」扱いにします。
       チケットが出なくても受付の名簿で入場できるためです。 */
    try {
      const issued = await issueTicket(ev, rsvp);
      rsvp.ticketSecret = issued.secret;
    } catch (err) {
      console.warn('ticket not issued:', err.message);
    }
  }

  let mode = 'manual';
  try {
    mode = await deliver('rsvp', {
      type: 'RSVP',
      to_email: CONFIG.contactEmail,
      reply_to: rsvp.email,
      attendee_email: rsvp.email,
      name: rsvp.name, email: rsvp.email, guests: String(guests),
      event_title: ev.title,
      event_date: fmtLong(ev),
      event_time: fmtTime(ev),
      event_venue: [ev.venue, ev.address].filter(Boolean).join(', '),
      event_price: priceFor(ev).label,
      calendar_link: googleCalendarUrl(ev),
      /* absolute URLs so the confirmation email can link and show images */
      first_name: rsvp.name.split(' ')[0],
      event_url: absUrl(eventUrl(ev.id)),
      /* 背景写真（bg-*.jpg）はサイトから外したので、写真の無い回は OGP 画像で代用します */
      event_image: /^https?:/i.test(ev.image || '') ? ev.image : absUrl('assets/og-image.jpg'),
      logo_url: absUrl('assets/logo.jpg'),
      site_url: absUrl('index.html'),
      subject: `[RSVP] ${ev.title} — ${rsvp.name} (${guests})`
    });
  } catch (err) {
    console.warn('Email delivery failed:', err);
    mode = 'manual';
  }
  track('rsvp_free', {
    items: [{ item_id: ev.id, item_name: ev.title, quantity: Number(guests) || 1 }]
  });
  return { rsvp, mode };
}

const bookedUrl = (rsvp, mode) => {
  const lang = uiLang();
  return 'booked.html?id=' + encodeURIComponent(rsvp.id) + '&m=' + mode +
         (lang === 'en' ? '' : '&lang=' + lang) +
         (rsvp.ticketSecret ? '&t=' + encodeURIComponent(rsvp.ticketSecret) : '');
};

/* ---------------------------------------------------------
   Shared content (Supabase tables)
   Events and articles have to be the same for every visitor, so they live
   in Supabase. localStorage is only a cache, which also keeps the site
   readable if the request fails.
   --------------------------------------------------------- */
/* --- Admin sign-in (Supabase Auth) ---------------------------------------
   Attendee names and emails are personal data, so the rsvps table can only
   be read by a signed-in user. Everything public keeps using the anon key. */
let SESSION = DB.get('session', null);

const authBase = () => CONFIG.supabase.url.replace(/\/+$/, '') + '/auth/v1';
const isSignedIn = () => Boolean(SESSION && SESSION.access_token);
const signedInAs = () => (SESSION && SESSION.email) || '';

function storeSession(data, email) {
  SESSION = {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    /* トークン更新のレスポンスに user が無いことがあるので、前の値を残します */
    user_id: (data.user && data.user.id) || (SESSION && SESSION.user_id) || '',
    email: (data.user && data.user.email) || (SESSION && SESSION.email) || email || '',
    expires_at: Date.now() + ((data.expires_in || 3600) - 60) * 1000
  };
  DB.set('session', SESSION);
  return SESSION;
}

async function refreshSession() {
  if (!SESSION || !SESSION.refresh_token) return false;
  const res = await fetch(authBase() + '/token?grant_type=refresh_token', {
    method: 'POST',
    headers: { apikey: CONFIG.supabase.anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh_token: SESSION.refresh_token })
  });
  if (!res.ok) { signOut(); return false; }
  storeSession(await res.json(), SESSION.email);
  return true;
}

/** Renew the token shortly before it expires so a long admin session keeps working. */
async function ensureSession() {
  if (!SESSION) return false;
  if (Date.now() < (SESSION.expires_at || 0)) return true;
  return refreshSession();
}

/* ---------------------------------------------------------
   会員のサインアップとサインイン（メール＋パスワード）

   当初は6桁コードにしていましたが、パスワードに戻しました。
   見慎れていた問題が2つあったためです。
   - Supabase の OTP を 6桁にしても、メール本文のテンプレートを
     {{ .Token }} に変えない限り送られるのはリンクです。
     実際に送信ログを見ると "Your sign-in link" が届いていました
   - コード方式自体が見慣れないという声もありました

   パスワードなら、確認メールも再設定メールも
   「リンクを押す」で正しく成立し、既存のテンプレートがそのまま使えます。
   --------------------------------------------------------- */

const MIN_PASSWORD = 8;

/**
 * パスワードの決まり。8文字以上で、英字と数字を両方含むこと。
 * 登録・予約時の登録・再設定の3か所で同じ判定を使います。
 * 場所ごとに書くと、どこか1つだけ緩いまま残ります。
 */
function passwordOk(pw) {
  const s = String(pw || '');
  return s.length >= MIN_PASSWORD && /[A-Za-z]/.test(s) && /[0-9]/.test(s);
}

/** アカウントを作ってそのままサインインする。 */
async function signUp(email, password, name) {
  if (!isEmail(email)) throw new Error(t('rsvp.err.email'));
  if (!passwordOk(password)) throw new Error(t('account.err.password'));

  const res = await fetch(authBase() + '/signup', {
    method: 'POST',
    headers: { apikey: CONFIG.supabase.anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: email.trim(),
      password: password,
      data: { name: (name || '').trim() }
    })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.msg || data.error_description || data.error || 'Could not create the account.');

  /* メール確認を必須にしている場合、ここではまだトークンが返りません。
     そのときは続けてサインインを試します。 */
  if (data.access_token) {
    SESSION = null;
    storeSession(data, email);
    await loadMember();
    track('sign_up', { method: 'password' });
    return SESSION;
  }
  return signIn(email, password);
}

/**
 * 有料の回で、まだアカウントが無い人のための下ごしらえ。
 * 決済の前にアカウントを用意します。決済が済んだあとに、誰の支払いかを
 * 結びつけるためです。
 *
 * すでに同じアドレスで登録済みのことがあります。入力されたパスワードで
 * サインインできればそのまま決済へ進み、できなければサインインを促します。
 * ここで行き止まりにすると、当日その場で払えません。
 */
async function signUpForBooking(email, password, name) {
  const mail = String(email || '').trim();
  if (!isEmail(mail)) throw new Error(t('rsvp.err.email'));
  if (!passwordOk(password)) throw new Error(t('account.err.password'));

  try {
    await signUp(mail, password, name);
  } catch (err) {
    if (!/already|registered|exists/i.test(err.message)) throw err;
    try {
      await signIn(mail, password);
    } catch (e2) {
      /* 呼び出し側がサインインの案内を出せるように、種類を添えます */
      const needsSignIn = new Error(t('rsvp.err.exists'));
      needsSignIn.code = 'sign_in_needed';
      throw needsSignIn;
    }
  }

  /* 名前を控えます。無いと券面と受付名簿がメールアドレスになります */
  const given = String(name || '').trim();
  if (given) {
    try { await saveProfile({ name: given, locale: currentLang() }); }
    catch (err) { console.warn('name not saved:', err.message); }
  }
  return SESSION;
}

/** メールとパスワードでサインインする。 */
async function signIn(email, password) {
  const res = await fetch(authBase() + '/token?grant_type=password', {
    method: 'POST',
    headers: { apikey: CONFIG.supabase.anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: String(email).trim(), password: password })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || data.msg || t('account.err.signin'));
  }
  SESSION = null;                 /* 別人のセッションが残らないように */
  storeSession(data, email);
  await loadMember();
  return SESSION;
}

/**
 * パスワード再設定のリンクを送る。
 * 登録済みかどうかは返しません（会員名簿を推測されないため）。
 */
/** そのメールアドレスの会員が居るか。居ないなら送っても届きません。 */
async function accountExists(email) {
  const res = await fetch(sbUrl('rpc/account_exists'), {
    method: 'POST',
    headers: { apikey: CONFIG.supabase.anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_email: String(email).trim() })
  });
  if (!res.ok) throw new Error('lookup failed (' + res.status + ')');
  return await res.json() === true;
}

/**
 * パスワード再設定のメールを送ります。
 *
 * Supabase の SMTP 経由（/auth/v1/recover）は使いません。そこが落ちて
 * いて "Error sending recovery email" を返し、一通も出ていませんでした。
 * 予約の確認メールで動いている Resend 側に寄せています。
 *
 * 失敗は握り潰しません。以前は catch で捨てていたので、届いていない
 * のに「送りました」と出ていました。
 */
async function sendPasswordReset(email) {
  if (!isEmail(email)) throw new Error(t('rsvp.err.email'));
  const res = await fetch('/api/reset', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email.trim() })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (data.error === 'not_configured') throw new Error('Email sending is not set up yet.');
    throw new Error(data.message || data.error || 'Could not send the email. Please try again.');
  }
  return true;
}

/* ---------------------------------------------------------
   有料チケット（Stripe）

   ブラウザから送るのは「どのイベントか」「何名か」だけです。
   金額はサーバー側でDBから引き直します。
   --------------------------------------------------------- */

const isPaid = ev => (ev && ev.priceCents || 0) > 0;

/** 決済画面のURLを受け取ります。 */
async function startCheckout(eventId, quantity) {
  /* 期限切れのまま送ると、サーバ側で 401 になります。ここで作り直せたか
     どうかを見て、「サインインし直してください」とはっきり伝えます。 */
  if (!(await ensureSession())) throw new Error(t('account.err.signin'));
  const res = await fetch('/api/checkout', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + (SESSION ? SESSION.access_token : '')
    },
    body: JSON.stringify({ eventId, quantity: Number(quantity) || 1, lang: uiLang() })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (data.error === 'sold_out')         throw new Error(t('rsvp.err.soldOut'));
    if (data.error === 'registration_closed') throw new Error(t('rsvp.err.closed'));
    if (data.error === 'sign_in_required') throw new Error(t('account.err.signin'));
    if (data.error === 'not_configured')   throw new Error('Payments are not set up yet.');
    throw new Error(data.message || data.error || 'Could not open the payment page.');
  }
  return data.url;
}

/**
 * そのイベントの予約者へリマインダーを送ります（主催者のみ）。
 * 宛先はサーバが名簿から作ります。ここからは渡しません。
 * @returns {Promise<{sent:number, recipients:number}>}
 */
/* イベントを公開・更新したら、Google にサイトマップを読み直してもらいます
   （api/notify-google.mjs）。失敗しても公開そのものは済んでいるので、
   画面には出さずに記録だけ残します。 */
async function notifyGoogle() {
  try {
    await ensureSession();
    const res = await fetch('/api/notify-google', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + (SESSION ? SESSION.access_token : '') }
    });
    const data = await res.json().catch(() => ({}));
    console.info('notify-google:', res.status, data);
    return data;
  } catch (err) {
    console.warn('notify-google failed:', err.message);
    return null;
  }
}

async function sendEventReminder(eventId) {
  await ensureSession();
  const res = await fetch('/api/reminder', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + (SESSION ? SESSION.access_token : '')
    },
    body: JSON.stringify({ eventId })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (data.error === 'not_an_organiser')  throw new Error('You are not an organiser on this site.');
    if (data.error === 'sign_in_required')  throw new Error('Please sign in again.');
    if (data.error === 'not_configured')    throw new Error('Email sending is not set up yet.');
    throw new Error(data.message || data.error || 'Could not send the reminder.');
  }
  return data;
}

/** これからのイベントを会員に知らせるメール（配信停止していない人にだけ届きます）。 */
async function sendNewsletter(eventIds, subject, intro, test) {
  await ensureSession();
  const res = await fetch('/api/newsletter', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + (SESSION ? SESSION.access_token : '')
    },
    body: JSON.stringify({ eventIds, subject, intro, test: !!test })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (data.error === 'not_an_organiser')  throw new Error('You are not an organiser on this site.');
    if (data.error === 'sign_in_required')  throw new Error('Please sign in again.');
    if (data.error === 'not_configured')    throw new Error('Email sending is not set up yet.');
    if (data.error === 'missing_message')   throw new Error('Write a message first.');
    if (data.error === 'missing_subject')   throw new Error('Write a subject line first.');
    throw new Error(data.message || data.error || 'Could not send the newsletter.');
  }
  return data;
}

/** 決済から戻ってきたとき、発券を待ちます。 */
async function fetchOrderBySession(sessionId, tries = 8) {
  for (let i = 0; i < tries; i++) {
    const res = await fetch('/api/order?session=' + encodeURIComponent(sessionId));
    if (res.status === 202) { await wait(1200); continue; }
    if (!res.ok) throw new Error('order lookup failed (' + res.status + ')');
    return res.json();
  }
  /* 送られてくるのが遅いだけのこともあるので、失敗とは呼びません */
  return { pending: true };
}

/* ---------------------------------------------------------
   注文とチケット

   まだお金は扱いません。無料イベントだけで
   発券 → 表示 → 入場 まで通しきります。

   チケットのURLに入る secret は、知っている人だけが
   開ける鍵です。当日の入口でログインを求めるのは
   現実的ではないので、メールのリンクだけで開けます。
   --------------------------------------------------------- */

/** 推測できない長い乱数。URLを総当たりされても当たらない長さにします。 */
function newSecret() {
  const a = new Uint8Array(24);
  crypto.getRandomValues(a);
  return Array.from(a, b => b.toString(16).padStart(2, '0')).join('');
}

const ticketUrl = (secret) => {
  const u = new URL('ticket.html', location.href);
  const lang = uiLang();
  if (lang !== 'en') u.searchParams.set('lang', lang);
  /* 鍵はハッシュで渡します。理由は ticket.js の先頭に書いてあります */
  u.hash = secret;
  return u.href;
};

/**
 * 予約から注文と1枚のチケットを作ります。
 * 失敗しても予約自体は成立させます（呼び出し側で catch）。
 */
async function issueTicket(ev, rsvp) {
  const secret = newSecret();
  const orderId = 'o' + rsvp.id;

  /* 同じ予約から二度目に呼ばれることがあります（あとからの発券）。
     注文だけ先にできている場合は、それを使って先へ進みます */
  await sbInsert('orders', {
    id: orderId,
    user_id: (SESSION && SESSION.user_id) || null,
    email: rsvp.email,
    name: rsvp.name,
    event_id: ev.id,
    event_title: ev.title,
    event_date: ev.date,
    quantity: rsvp.guests,
    unit_price_cents: 0,
    total_cents: 0,
    tier_at_purchase: memberTier(),
    status: 'paid'
  }).catch(err => {
    if (!/409|duplicate/i.test(err.message)) throw err;
  });

  await sbInsert('tickets', {
    id: 't' + rsvp.id,
    order_id: orderId,
    user_id: (SESSION && SESSION.user_id) || null,
    email: rsvp.email,
    event_id: ev.id,
    event_title: ev.title,
    event_date: ev.date,
    holder_name: rsvp.name,
    quantity: rsvp.guests,
    secret: secret,
    status: 'valid'
  });

  return { secret, url: ticketUrl(secret) };
}

/* --- 管理者の管理 -------------------------------------------------------
   admins は「自分の行しか読めない」ので、一覧も追加もサーバ側の関数を
   通します。関数の入口で管理者かどうかを見ています（08-admin-manage.sql）。 */

async function callRpc(name, body) {
  if (!(await ensureSession())) throw new Error('Please sign in again.');
  const res = await fetch(sbUrl('rpc/' + name), {
    method: 'POST', headers: sbHeaders(), body: JSON.stringify(body || {})
  });
  const text = await res.text();
  if (!res.ok) {
    /* Postgres の raise exception は message に入ってきます。
       そのまま出すと読めないので、こちら側の言葉に直します。 */
    let code = '';
    try { code = (JSON.parse(text).message || '').trim(); } catch { code = text; }
    throw new Error(code || (name + ' → ' + res.status));
  }
  return text ? JSON.parse(text) : null;
}

/**
 * 自分の予約を取り消します。
 * 鍵を知っているだけでは通りません。サインインしている本人だけです。
 * 転送されたスクリーンショットで他人の予約を消せてしまうためです。
 */
async function cancelMyBooking(secret) {
  try { return await callRpc('cancel_my_booking', { p_secret: secret }); }
  catch (err) { throw new Error(CANCEL_ERRORS[err.message] || err.message); }
}

const CANCEL_ERRORS = {
  sign_in_required: 'Please sign in with the account you booked with.',
  no_such_ticket:   'We could not find that booking.',
  not_your_booking: 'That booking belongs to another account.',
  already_used:     'You have already been checked in at the door.',
  event_passed:     'This event has already happened.'
};

const ADMIN_ERRORS = {
  not_an_organiser:    'You are not an organiser.',
  owner_only:          'Only the owner can add or remove organisers.',
  cannot_remove_self:  'You cannot remove yourself.',
  cannot_remove_owner: 'The owner cannot be removed.',
  last_organiser:      'This is the only organiser. Add someone else first.'
};
const adminError = err => new Error(ADMIN_ERRORS[err.message] || err.message);

/**
 * 主催者の一覧。
 * admin_list はメールアドレスしか返しません（auth.users が出どころ）。
 * 表示は名前のほうが分かるので、profiles から引いて添えます。
 * 管理者は profiles を読めます（03-members.sql）。
 */
async function adminList() {
  let rows;
  try { rows = await callRpc('admin_list'); }
  catch (err) { throw adminError(err); }
  if (!rows.length) return rows;

  try {
    const ids = rows.map(r => r.user_id).join(',');
    const profiles = await sbSelect('profiles', 'select=id,name&id=in.(' + ids + ')');
    const byId = new Map(profiles.map(p => [p.id, p.name]));
    rows.forEach(r => { r.name = (byId.get(r.user_id) || '').trim(); });
  } catch (err) {
    /* 名前が引けなくても一覧は出します */
    console.warn('organiser names failed:', err.message);
  }
  return rows;
}
/**
 * 主催者を招きます。
 * 相手のアカウントが無ければ作り、本人がパスワードを決めるリンクを送ります。
 * こちらでパスワードを作って渡す形にはしません。
 */
async function adminInvite(email, note) {
  await ensureSession();
  const res = await fetch('/api/organiser', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + (SESSION ? SESSION.access_token : '')
    },
    body: JSON.stringify({ email, note: note || '' })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (data.error === 'not_an_organiser') throw new Error('You are not an organiser.');
    if (data.error === 'owner_only')        throw new Error('Only the owner can invite organisers.');
    if (data.error === 'sign_in_required')  throw new Error('Please sign in again.');
    if (data.error === 'not_configured')    throw new Error('Email sending is not set up yet.');
    if (data.error === 'bad_email')         throw new Error('That email address does not look right.');
    throw new Error(data.message || data.error || 'Could not send the invitation.');
  }
  return data;
}
/** 受付担当を1回ぶん追加します。アカウントが無ければサーバー側で作ります。 */
async function adminAddDoorStaff(email, eventId) {
  if (!(await ensureSession())) throw new Error('Please sign in again.');
  const res = await fetch('/api/organiser', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + SESSION.access_token },
    body: JSON.stringify({ email, eventId })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || data.error || 'Could not add this person.');
  return data;
}

async function adminRemove(userId) {
  try { return await callRpc('admin_remove', { p_user_id: userId }); }
  catch (err) { throw adminError(err); }
}

/**
 * 受付で使う短い番号（例 A7K2）。
 * チケットの id から毎回同じ4文字を作るので、DB に列を足さずに済みます。
 * 券面と受付の名簿の両方で同じ関数を使います。
 * 0/O・1/I・2/Z・5/S・8/B は暗がりや口頭で取り違えるので外してあります。
 */
const DOOR_ALPHABET = 'ACDEFGHJKLMNPQRTUVWXY34679';
function doorCode(id) {
  const s = String(id || '');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  h >>>= 0;
  let out = '';
  for (let i = 0; i < 4; i++) {
    out += DOOR_ALPHABET[h % DOOR_ALPHABET.length];
    h = Math.floor(h / DOOR_ALPHABET.length);
  }
  return out;
}

/** 会員番号の表記（12 → "No. 0012"）。会員証と受付名簿で揃えます。 */
const fmtMemberNo = n => n ? 'No. ' + String(n).padStart(4, '0') : '';

/** secret だけでチケットを読みます（ログイン不要）。 */
async function fetchTicket(secret) {
  const res = await fetch(sbUrl('rpc/get_ticket'), {
    method: 'POST',
    headers: { apikey: CONFIG.supabase.anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_secret: secret })
  });
  if (!res.ok) throw new Error('ticket read failed (' + res.status + ')');
  const rows = await res.json();
  return rows[0] || null;
}

/* ---------------------------------------------------------
   会員モーダル

   会員ページは作りません。入口は予約フォームであって、
   「Membership」を押して登録する人はほとんどいないためです。
   ここは「戻ってきた会員が履歴を見る場所」と
   「予約の途中でサインインする場所」だけを担います。

   マークアップを各HTMLに書くと三重管理になるので、
   ここで組み立てて全ページに共通で入れます。
   --------------------------------------------------------- */

let MEMBER_MODE = 'signin';   /* 'signin' | 'create' | 'forgot' | 'sent' */

function memberModalEl() {
  let el = $('#memberModal');
  if (el) return el;
  el = document.createElement('div');
  el.className = 'modal modal--sm';
  el.id = 'memberModal';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.innerHTML =
    '<div class="modal__scrim" data-close></div>' +
    '<div class="modal__panel">' +
      '<div class="modal__head"><h3 id="memberTitle"></h3>' +
        '<button class="modal__close" type="button" data-close aria-label="Close">\u2715</button></div>' +
      '<div class="modal__body" id="memberBody"></div>' +
    '</div>';
  document.body.appendChild(el);
  el.addEventListener('click', e => {
    if (e.target === el || e.target.closest('[data-close]')) closeMemberModal();
  });
  return el;
}

function closeMemberModal() {
  const el = $('#memberModal');
  if (el) el.classList.remove('is-open');
  document.body.style.overflow = '';
}

/** サインイン済みなら会員証、未サインインならフォーム。 */
async function openMemberModal(mode) {
  MEMBER_MODE = mode || (isSignedIn() ? 'card' : 'signin');
  const el = memberModalEl();
  el.classList.add('is-open');
  document.body.style.overflow = 'hidden';
  await renderMemberModal();
}

async function renderMemberModal() {
  const body = $('#memberBody');
  if (!body) return;

  const head = $('#memberTitle');
  /* 管理画面から開いたときに「My bookings」と出ると、何のサインインか分かりません */
  if (head) head.textContent = document.body.classList.contains('admin-body') ? 'Organiser sign-in' : t('account.title');

  if (isSignedIn()) {
    body.innerHTML = loadingHTML();
    let [, rsvps, tickets] = await Promise.all([
      loadMember(), loadMyRsvps(), loadMyTickets()
    ]);

    /* 名前の代わりにメールアドレスが入っている行があれば、黙って直します。
       本人が気づいて操作するものではないので、開いたときに済ませます。
       14-holder-name.sql が未適用なら、そのままの表示で続けます。 */
    const myName = ((MEMBER && MEMBER.profile && MEMBER.profile.name) || '').trim();
    const stale = myName && (rsvps.some(r => isEmail(r.name || '')) ||
                             tickets.some(tk => isEmail(tk.holder_name || '')));
    if (stale) {
      try {
        await callRpc('set_my_name', { p_name: myName });
        const fresh = await Promise.all([loadMyRsvps(), loadMyTickets()]);
        rsvps = fresh[0]; tickets = fresh[1];
      } catch (err) {
        console.warn('name sync failed:', err.message);
      }
    }

    body.innerHTML = memberCardHTML(rsvps, tickets);
    wireMemberCard();
  } else {
    body.innerHTML = memberAuthHTML();
    wireMemberAuth();
  }
}

/**
 * 会員証。
 *
 * 画面上のカードなので、紙のカードに見えるところまで作ります。
 * 和紙の地、筆書きの名前、押した印、そして影。ここを素っ気ない箱に
 * すると「登録して何が手に入るのか」が伝わりません。
 *
 * @param rsvps   予約の一覧
 * @param tickets 自分のチケット（secret 込み）。予約と event_id で突き合わせます
 */
/* マイページに出している予約。あとから発券するときに参照します */
let MY_RSVPS = [];

/**
 * 予約にチケットが無いときに、その場で発券します。
 *
 * 無料の回だけです。有料の回はお金を受け取ってからサーバ側で作ります。
 * ここで作れるようにすると、払わずにチケットが出てしまいます。
 *
 * 予約した時に発券が失敗していた回や、発券の仕組みを入れる前の予約も、
 * これで開けるようになります。
 */
async function ensureTicket(ev, r) {
  if (isPaid(ev)) throw new Error(t('account.ticketPaid'));
  try {
    const issued = await issueTicket(ev, {
      id:     r.id,
      email:  r.email || signedInAs(),
      /* 予約に入っているのがアドレスなら、プロフィールの名前を優先します。
         ここで拾わないと、直したはずの券面にまたアドレスが載ります。 */
      name:   (!isEmail(r.name || '') && r.name) ||
              (MEMBER && MEMBER.profile && MEMBER.profile.name) ||
              personName(r.name || signedInAs()),
      guests: r.guests || 1
    });
    return issued.secret;
  } catch (err) {
    /* すでに同じ id のチケットがあると入りません。自分の分から拾い直します */
    const mine = await loadMyTickets();
    const tk = mine.find(x => String(x.id) === 't' + r.id) ||
               mine.find(x => x.event_id === r.event_id);
    if (tk) return tk.secret;
    /* DB の文言をそのまま見せても、読む人には何のことか分かりません */
    console.warn('ticket open failed:', err.message);
    throw new Error(t('account.ticketFailed'));
  }
}

/* =========================================================
   プロフィールの任意項目（国籍・住んでいる都市・生年月日）
   18-profile-details.sql を流すまでは列が無いので、入力欄そのものを出しません。
   列が無いのに保存ボタンだけ出ると、押しても必ず失敗するためです。
   ========================================================= */
const hasProfileDetails = p => !!p && Object.prototype.hasOwnProperty.call(p, 'birthdate');

/* 国は ISO の2文字コードで持ち、表示名はブラウザに訳させます（Intl.DisplayNames）。
   国名を3言語ぶん抱えずに済み、表記の揺れで集計が割れることもありません。
   アジアの国を上にまとめるのは、このコミュニティで選ばれる国の大半だからです。 */
const ASIA_CODES = ['CN','HK','MO','TW','JP','KR','KP','MN','VN','TH','KH','LA','MM','MY','SG','ID',
  'PH','BN','TL','IN','PK','BD','LK','NP','BT','MV','AF','KZ','UZ','TM','KG','TJ'];
const OTHER_CODES = ['AD','AE','AG','AL','AM','AO','AR','AT','AU','AZ','BA','BB','BE','BF','BG','BH','BI',
  'BJ','BO','BR','BS','BW','BY','BZ','CA','CD','CF','CG','CH','CI','CL','CM','CO','CR','CU','CV','CY',
  'CZ','DE','DJ','DK','DM','DO','DZ','EC','EE','EG','ER','ES','ET','FI','FJ','FM','FR','GA','GB','GD',
  'GE','GH','GM','GN','GQ','GR','GT','GW','GY','HN','HR','HT','HU','IE','IL','IQ','IR','IS','IT','JM',
  'JO','KE','KI','KM','KN','KW','LB','LC','LI','LR','LS','LT','LU','LV','LY','MA','MC','MD','ME','MG',
  'MH','MK','ML','MR','MT','MU','MW','MX','MZ','NA','NE','NG','NI','NL','NO','NR','NZ','OM','PA','PE',
  'PG','PL','PS','PT','PW','PY','QA','RO','RS','RU','RW','SA','SB','SC','SD','SE','SI','SK','SL','SM',
  'SN','SO','SR','SS','ST','SV','SY','SZ','TD','TG','TN','TO','TR','TT','TV','TZ','UA','UG','US','UY',
  'VA','VC','VE','VU','WS','XK','YE','ZA','ZM','ZW'];
const CITY_CODES = ['rotterdam', 'amsterdam', 'delft', 'the-hague', 'utrecht', 'eindhoven', 'other-nl', 'abroad'];

/* アンケートの選択肢。回答のページと管理画面の集計の両方で使います */
const SURVEY_OPTIONS = {
  interests: ['dinner', 'tasting', 'workshop', 'festival', 'tea', 'language', 'party', 'karaoke', 'games', 'sports', 'running', 'outdoor', 'networking', 'premium'],
  reasons: ['friends', 'cultures', 'interests', 'food', 'culture', 'career', 'dating', 'languages', 'fun'],
  gender: ['male', 'female', 'nonbinary', 'other', 'na'],
  occupation: ['student', 'parttime', 'fulltime', 'owner', 'freelance', 'looking', 'na'],
  heard: ['meetup', 'whatsapp', 'instagram', 'friend', 'event', 'website'],
};

function countryName(code) {
  try {
    return new Intl.DisplayNames([currentLang()], { type: 'region' }).of(code) || code;
  } catch (err) {
    return code;
  }
}

function countryOptions(selected) {
  const byName = codes => codes.map(c => [c, countryName(c)])
    .sort((a, b) => a[1].localeCompare(b[1], currentLang()));
  const opt = ([c, n]) => `<option value="${c}"${c === selected ? ' selected' : ''}>${esc(n)}</option>`;
  return `<option value="">${esc(t('profile.choose'))}</option>
    <optgroup label="${esc(t('profile.asia'))}">${byName(ASIA_CODES).map(opt).join('')}</optgroup>
    <optgroup label="${esc(t('profile.allCountries'))}">${byName(OTHER_CODES).map(opt).join('')}</optgroup>`;
}

/* 16歳未満は、EU の規則で保護者の同意が要ります。ここで選べなくしておきます */
function birthdateMax() {
  const d = new Date();
  d.setFullYear(d.getFullYear() - 16);
  return d.toISOString().slice(0, 10);
}

function aboutBlockHTML(profile) {
  if (!hasProfileDetails(profile)) return '';
  return `
    <div class="acct-block about" id="mcAbout">
      <h2>${esc(t('profile.about'))}</h2>

      <div class="about__grid">
        <div class="field">
          <label for="mcNat">${esc(t('profile.nationality'))}</label>
          <select id="mcNat">${countryOptions(profile.nationality || '')}</select>
        </div>
        <div class="field">
          <label for="mcCity">${esc(t('profile.city'))}</label>
          <select id="mcCity">
            <option value="">${esc(t('profile.choose'))}</option>
            ${CITY_CODES.map(c => `<option value="${c}"${profile.city === c ? ' selected' : ''}>${esc(t('profile.city.' + c))}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="mcBirth">${esc(t('profile.birthdate'))}</label>
          <input id="mcBirth" type="date" min="1900-01-01" max="${birthdateMax()}" value="${esc(profile.birthdate || '')}">
        </div>
      </div>
      <div class="about__act">
        <button class="btn btn--brand btn--sm" type="button" id="mcAboutSave">${esc(t('account.save'))}</button>
      </div>
    </div>`;
}

function wireAboutBlock() {
  const box = $('#mcAbout');
  if (!box) return;

  $('#mcAboutSave').addEventListener('click', async () => {
    const btn = $('#mcAboutSave');
    const birth = $('#mcBirth').value;
    if (birth && (birth > birthdateMax() || birth < '1900-01-01')) {
      return toast(t('profile.birthInvalid'), true);
    }
    btn.disabled = true;
    try {
      /* 空欄は null で送ります。空の文字列を入れると「答えた」扱いになり、集計が狂います */
      await saveProfile({
        nationality: $('#mcNat').value || null,
        city: $('#mcCity').value || null,
        birthdate: birth || null
      });
      toast(t('account.saved'));
    } catch (err) { toast(err.message, true); }
    btn.disabled = false;
  });
}

function memberCardHTML(rsvps, tickets) {
  /* 予約の画面は予約だけにします。サインアウトは設定の画面にあります。
     管理画面のサインイン欄だけは、ここから出られるように残します */
  const admin = document.body.classList.contains('admin-body');
  MY_RSVPS = rsvps || [];
  const profile = (MEMBER && MEMBER.profile) || {};
  const name = profile.name || profile.email || signedInAs();

  /* 予約からチケットを引く手がかりを二つ持ちます。
     ふつうは回（event_id）で引けますが、同じ回に二度予約した行や、
     event_id が入っていないチケットでは引けません。無料予約のチケットは
     id が 't' + 予約の id なので、そちらからも引けるようにします。 */
  const byEvent = new Map();
  const byId    = new Map();
  (tickets || []).forEach(tk => {
    if (tk.event_id && !byEvent.has(tk.event_id)) byEvent.set(tk.event_id, tk);
    byId.set(String(tk.id), tk);
  });
  const ticketFor = r => byId.get('t' + r.id) || (r.event_id ? byEvent.get(r.event_id) : null) || null;

  /* いま存在する回の予約だけを出します。
     予約はイベントへの外部キーを張っていないので、イベントが消えても
     行としては残ります。event_id が空のまま残っている行もあります。
     どちらも、開く先も日付の裏付けも無い「読めない予約」です。

     はじめは event_id が空の行を「判断できないので残す」扱いにして
     いましたが、それだと消えた回の予約が古い名前のまま出続けました。

     イベントの読み込みに失敗したときだけ絞りません。全部消えたように
     見えるほうが、古い行が1つ残るより困るためです。 */
  const known = contentSource === 'supabase'
    ? new Set(EVENTS.map(e => e.id))
    : null;
  const shown = known
    ? rsvps.filter(r => r.event_id && known.has(r.event_id))
    : rsvps;

  if (known && shown.length !== rsvps.length) {
    console.info('bookings hidden (event no longer exists):',
      rsvps.filter(r => !(r.event_id && known.has(r.event_id)))
           .map(r => ({ id: r.id, event_id: r.event_id, title: r.event_title })));
  }

  /* リンクが出ない予約があったら、理由を追えるように書き出します。
     「チケットが無い」のか「突き合わせに失敗した」のかで直す場所が違います */
  const noTicket = shown.filter(r => !ticketFor(r));
  if (noTicket.length) {
    console.info('bookings with no ticket link:',
      noTicket.map(r => ({ rsvp: r.id, event_id: r.event_id })),
      'my tickets:', (tickets || []).map(tk => ({ id: tk.id, event_id: tk.event_id, status: tk.status })));
  }

  /* 過去の予約も残して見せます。「行ったことがある回」を本人が
     振り返れるように、終わった回を消さずに下へまとめます */
  const dateOf = r => { const ev = findEvent(r.event_id); return (ev && ev.date) || r.event_date || ''; };
  const pastRow = r => { const ev = findEvent(r.event_id); return ev ? isPast(ev) : false; };
  const coming = shown.filter(r => !pastRow(r)).sort((a, b) => dateOf(a).localeCompare(dateOf(b)));
  const gone   = shown.filter(pastRow).sort((a, b) => dateOf(b).localeCompare(dateOf(a)));

  const bookingRow = r => {
    const tk = ticketFor(r);
    /* 控えてある名前は予約した当時のものです。イベント名を変えると
       ここだけ古い名前で残ります。いまある回は、いまの名前で出します。 */
    const ev = findEvent(r.event_id);
    const title = (ev && ev.title) || r.event_title || '\u2014';
    const date = (ev && ev.date) || r.event_date;
    const when = date
      ? new Date(date).toLocaleDateString(dateLocale(), { year: 'numeric', month: 'long', day: 'numeric' })
      : '';
    const past = pastRow(r);
    return `<li>
      <div class="acct-list__main">
        <b>${esc(title)}</b>
        <span>${esc(when)} \u00b7 ${esc(r.guests)} ${esc(t(r.guests > 1 ? 'meta.people' : 'meta.person'))}</span>
      </div>
      ${past ? '' : tk
        ? `<a class="acct-ticket" href="ticket.html#${encodeURIComponent(tk.secret)}">
             ${esc(t('account.openTicket'))}</a>`
        : (ev && !isPaid(ev) && !isPast(ev))
          /* 無料の回でチケットが無いときは、押された時点で作ります */
          ? `<button class="acct-ticket" type="button" data-ticket="${esc(r.id)}">
               ${esc(t('account.openTicket'))}</button>`
          : ''}
    </li>`;
  };

  return `
    <div class="acct-block">
      <h2>${esc(t('account.upcoming'))}</h2>
      ${coming.length
        ? `<ul class="acct-list">${coming.map(bookingRow).join('')}</ul>`
        : `<p style="color:var(--muted)">${esc(t('account.noBookings'))}
             <a href="index.html#events">${esc(t('account.seeEvents'))}</a></p>
           ${suggestHTML()}`}
    </div>

    ${gone.length ? `
    <div class="acct-block">
      <h2>${esc(t('account.past'))}</h2>
      <ul class="acct-list acct-list--past">${gone.map(bookingRow).join('')}</ul>
    </div>` : ''}

    ${admin ? `<div class="acct-foot">
      <button class="mini" type="button" id="mcSignOut">${esc(t('account.signout'))}</button>
    </div>` : ''}`;
}

function memberForgotHTML() {
  return `
    <h2 style="font-size:1.3rem;font-weight:500;margin:0 0 10px">
      ${esc(t('forgot.title'))}</h2>
    <p style="color:var(--muted);font-size:.9rem;margin:0 0 22px">${esc(t('forgot.body'))}</p>

    <div class="field">
      <label for="mfEmail">${esc(t('rsvp.email'))}</label>
      <input id="mfEmail" type="email" autocomplete="email" inputmode="email">
    </div>

    <button class="btn btn--brand btn--block" type="button" id="mfSubmit" style="margin-top:20px">
      ${esc(t('forgot.send'))}</button>

    <p class="acct-swap">
      <button type="button" class="linkish" id="mfBack">${esc(t('forgot.back'))}</button>
    </p>`;
}

function memberSentHTML() {
  return `
    <h2 style="font-size:1.3rem;font-weight:500;margin:0 0 10px">
      ${esc(t('forgot.sentTitle'))}</h2>
    <p style="color:var(--muted);font-size:.9rem;margin:0 0 22px">${esc(t('forgot.sentBody'))}</p>
    <button class="btn btn--line btn--block" type="button" id="mfBack">${esc(t('forgot.back'))}</button>`;
}

/**
 * 予約・会員登録の同意欄。
 * ポリシーは別タブで開きます。同じタブで開くと、入力中の内容が消えます。
 */
function consentHTML(id, key) {
  const lang = uiLang();
  const href = 'policy.html' + (lang === 'en' ? '' : '?lang=' + lang);
  const link = `<a href="${esc(href)}" target="_blank" rel="noopener">${esc(t('consent.policy'))}</a>`;
  return `<label class="consent" for="${id}">
      <input type="checkbox" id="${id}">
      <span>${esc(t(key)).split('{policy}').join(link)}</span>
    </label>`;
}

function memberAuthHTML() {
  if (MEMBER_MODE === 'forgot') return memberForgotHTML();
  if (MEMBER_MODE === 'sent')   return memberSentHTML();
  const creating = MEMBER_MODE === 'create';
  return `
    <h2 style="font-size:1.3rem;font-weight:500;margin:0 0 18px">
      ${esc(t(creating ? 'account.create' : 'account.signin.title'))}</h2>

    <button class="btn btn--line btn--block acct-google" type="button" id="mmGoogle">
      <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M17.64 9.2045c0-.6381-.0573-1.2518-.1636-1.8409H9v3.4814h4.8445c-.2086 1.125-.8427 2.0782-1.7959 2.7164v2.2581h2.9087c1.7018-1.5668 2.6836-3.8741 2.6836-6.615z" fill="#4285F4"/><path d="M9 18c2.43 0 4.4673-.8059 5.9564-2.1805l-2.9087-2.2581c-.8059.5404-1.8368.8591-3.0477.8591-2.3441 0-4.3277-1.5831-5.0359-3.7104H.9573v2.3318C2.4382 15.9832 5.4818 18 9 18z" fill="#34A853"/><path d="M3.9641 10.71c-.18-.5404-.2823-1.1177-.2823-1.71s.1023-1.1696.2823-1.71V4.9582H.9573A8.9965 8.9965 0 000 9c0 1.4523.3477 2.8268.9573 4.0418L3.9641 10.71z" fill="#FBBC05"/><path d="M9 3.5795c1.3214 0 2.5077.4541 3.4405 1.346l2.5813-2.5813C13.4632.8918 11.426 0 9 0 5.4818 0 2.4382 2.0168.9573 4.9582L3.9641 7.29C4.6723 5.1627 6.6559 3.5795 9 3.5795z" fill="#EA4335"/></svg>
      <span>${esc(t('account.google'))}</span>
    </button>
    <p class="acct-or"><span>${esc(t('account.or'))}</span></p>

    ${creating ? `
    <div class="field">
      <label for="mmName">${esc(t('account.name'))}</label>
      <input id="mmName" type="text" autocomplete="name">
    </div>` : ''}

    <div class="field">
      <label for="mmEmail">${esc(t('rsvp.email'))}</label>
      <input id="mmEmail" type="email" autocomplete="email" inputmode="email">
    </div>

    <div class="field">
      <label for="mmPass">${esc(t('account.password'))}</label>
      <input id="mmPass" type="password" autocomplete="${creating ? 'new-password' : 'current-password'}"
             placeholder="${creating ? esc(t('account.passwordPh')) : ''}">
    </div>

    ${creating ? consentHTML('mmConsent', 'consent.account') : ''}

    <button class="btn btn--brand btn--block" type="button" id="mmSubmit" style="margin-top:20px">
      ${esc(t(creating ? 'account.createBtn' : 'account.signinBtn'))}</button>

    <p class="acct-swap">
      ${esc(t(creating ? 'account.haveAccount' : 'account.noAccount'))}
      <button type="button" class="linkish" id="mmSwap">
        ${esc(t(creating ? 'account.toSignin' : 'account.toCreate'))}</button>
    </p>
    ${creating ? '' : `<p class="acct-swap">
      <button type="button" class="linkish" id="mmForgot">${esc(t('account.forgot'))}</button></p>`}`;
}

function wireMemberAuth() {
  const google = $('#mmGoogle');
  if (google) google.addEventListener('click', signInWithGoogle);

  /* 「忘れた」と「送りました」は入力の意味が違うので、別に配線します */
  if (MEMBER_MODE === 'forgot' || MEMBER_MODE === 'sent') {
    const back = $('#mfBack');
    if (back) back.addEventListener('click', () => {
      MEMBER_MODE = 'signin';
      renderMemberModal();
    });

    const send = $('#mfSubmit');
    if (send) {
      const go = async () => {
        const email = $('#mfEmail').value.trim();
        if (!isEmail(email)) return toast(t('rsvp.err.email'), true);

        const label = send.textContent;
        send.disabled = true; send.textContent = t('forgot.checking');
        try {
          if (!(await accountExists(email))) {
            toast(t('forgot.noAccount'), true);
            send.disabled = false; send.textContent = label;
            return;
          }
          await sendPasswordReset(email);
          MEMBER_MODE = 'sent';
          await renderMemberModal();
          return;
        } catch (err) {
          toast(err.message, true);
        }
        send.disabled = false; send.textContent = label;
      };
      send.addEventListener('click', go);
      $('#memberBody').addEventListener('keydown', e => {
        if (e.key === 'Enter' && e.target.matches('input')) go();
      });
    }
    return;
  }

  const submit = async () => {
    const btn = $('#mmSubmit'), label = btn.textContent;
    const creating = MEMBER_MODE === 'create';
    const agreed = $('#mmConsent');
    if (creating && agreed && !agreed.checked) { toast(t('consent.err'), true); agreed.focus(); return; }
    btn.disabled = true;
    btn.textContent = t(creating ? 'account.creating' : 'account.signingIn');
    try {
      if (creating) {
        await signUp($('#mmEmail').value, $('#mmPass').value, ($('#mmName') || {}).value);
        toast(t('account.welcome'));
      } else {
        await signIn($('#mmEmail').value, $('#mmPass').value);
      }
      await renderMemberModal();
      document.dispatchEvent(new CustomEvent('member:changed'));
      return;
    } catch (err) {
      toast(err.message, true);
    }
    btn.disabled = false; btn.textContent = label;
  };

  $('#mmSubmit').addEventListener('click', submit);
  $('#memberBody').addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.matches('input')) submit();
  });
  $('#mmSwap').addEventListener('click', () => {
    MEMBER_MODE = MEMBER_MODE === 'create' ? 'signin' : 'create';
    renderMemberModal();
  });
  const forgot = $('#mmForgot');
  if (forgot) forgot.addEventListener('click', () => {
    MEMBER_MODE = 'forgot';
    renderMemberModal().then(() => {
      /* サインイン欄に入れかけていたものを引き継ぎます */
      const typed = $('#mmEmail');
      const box = $('#mfEmail');
      if (box) { if (typed && typed.value) box.value = typed.value; box.focus(); }
    });
  });
}

/* =========================================================
   Your details（details.html）
   名前・国籍・住んでいる都市・生年月日。
   予約の一覧（profile.html）とは分けました。予約を見に来た人に
   入力欄を並べると、どこを見ればいいのか分かりにくくなるためです。
   ========================================================= */
/* 予約が無いときに出す、直近の2件 */
function suggestHTML() {
  const list = upcoming().filter(ev => !ev.registrationClosed).slice(0, 2);
  if (!list.length) return '';
  return `<div class="acct-suggest">${list.map(ev => `
    <a href="${esc(eventUrl(ev.id))}">
      <span class="acct-suggest__img">${ev.image ? `<img src="${esc(ev.image)}" alt="" loading="lazy">` : ''}</span>
      <span class="acct-suggest__date">${esc(fmtDate(ev, { day: 'numeric', month: 'short' }))}</span>
      <b>${esc(ev.title)}</b>
    </a>`).join('')}</div>`;
}

/* 会員カード。設定の画面に出します */
function cardHTML() {
  const profile = (MEMBER && MEMBER.profile) || {};
  const ship = (MEMBER && MEMBER.membership) || {};
  const memberNo = fmtMemberNo(ship.member_no);
  const since = ship.started_at
    ? new Date(ship.started_at).toLocaleDateString(dateLocale(), { year: 'numeric', month: 'long' })
    : '';
  return `
    <section class="mcard" aria-label="${esc(t('account.card'))}">
      <span class="mcard__ring" aria-hidden="true"></span>
      <div class="mcard__top"><span>Asian Socials</span><span>Rotterdam · Amsterdam</span></div>
      <div>
        ${memberNo ? `<div class="mcard__no">${esc(memberNo)}</div>` : ''}
        <div class="mcard__name">${esc(profile.name || profile.email || signedInAs())}</div>
        <div class="mcard__meta">
          <span>${esc(t(memberTier() === 'premium' ? 'account.tier.premium' : 'account.tier.free'))}</span>
          ${since ? `<span>${esc(t('account.since'))} ${esc(since)}</span>` : ''}
        </div>
      </div>
    </section>`;
}

function detailsHTML(profile) {
  return `
    ${cardHTML()}
    <div class="acct-block">
      <h2>${esc(t('account.name'))}</h2>
      <!-- ふだんは表示だけにします。保存ボタンが出たままだと、
           何か書きかけのように見えます -->
      <div class="namebox" id="mcNameView">
        <span class="namebox__value">${esc(profile.name || '\u2014')}</span>
        <button class="mini" type="button" id="mcEdit">${esc(t('account.edit'))}</button>
      </div>
      <div id="mcNameEdit" hidden>
        <div class="field">
          <label for="mcName" class="sr-only">${esc(t('account.name'))}</label>
          <input id="mcName" type="text" value="${esc(profile.name || '')}" placeholder="${esc(t('account.namePh'))}">
        </div>
        <div class="namebox__act">
          <button class="mini" type="button" id="mcSave">${esc(t('account.save'))}</button>
          <button class="linkish" type="button" id="mcCancel">${esc(t('account.cancel'))}</button>
        </div>
      </div>
    </div>

    ${aboutBlockHTML(profile)}

    <div class="acct-foot">
      <button class="mini" type="button" id="dtSignOut">${esc(t('account.signout'))}</button>
    </div>`;
}

function wireDetails() {
  $('#dtSignOut').addEventListener('click', () => { signOut(); location.href = homeUrl(); });
  /* 名前は「編集」を押したときだけ書き換えられるようにします */
  const nameView = $('#mcNameView'), nameEdit = $('#mcNameEdit');
  const showEdit = on => { if (nameView && nameEdit) { nameView.hidden = on; nameEdit.hidden = !on; } };
  const editBtn = $('#mcEdit');
  if (editBtn) editBtn.addEventListener('click', () => {
    showEdit(true);
    const box = $('#mcName');
    if (box) { box.focus(); box.select(); }
  });
  const cancelBtn = $('#mcCancel');
  if (cancelBtn) cancelBtn.addEventListener('click', () => {
    const box = $('#mcName');
    if (box) box.value = (MEMBER && MEMBER.profile && MEMBER.profile.name) || '';
    showEdit(false);
  });

  const saveBtn = $('#mcSave');
  if (saveBtn) saveBtn.addEventListener('click', async () => {
    const btn = $('#mcSave');
    btn.disabled = true;
    try {
      const given = $('#mcName').value.trim();
      await saveProfile({ name: given, locale: currentLang() });
      const shown = $('#mcNameView .namebox__value');
      if (shown) shown.textContent = given || '\u2014';
      showEdit(false);
      toast(t('account.saved'));
      document.dispatchEvent(new CustomEvent('member:changed'));
    } catch (err) { toast(err.message, true); }
    btn.disabled = false;
  });
  wireAboutBlock();
}

function wireMemberCard() {

  /* 無料の回でチケットがまだ無い予約。押されたら作って、そのまま開きます */
  $$('[data-ticket]').forEach(btn => btn.addEventListener('click', async () => {
    const r  = MY_RSVPS.find(x => String(x.id) === btn.dataset.ticket);
    const ev = r && findEvent(r.event_id);
    if (!r || !ev) return;
    const was = btn.textContent;
    btn.disabled = true; btn.textContent = t('account.openingTicket');
    try {
      location.href = ticketUrl(await ensureTicket(ev, r));
    } catch (err) {
      toast(err.message, true);
      btn.disabled = false; btn.textContent = was;
    }
  }));

  const out = $('#mcSignOut');
  if (out) out.addEventListener('click', () => {
    signOut();
    location.href = homeUrl();
  });
}

/* ---------------------------------------------------------
   会員データ
   --------------------------------------------------------- */
let MEMBER = null;   /* { profile, membership } */

/**
 * 古いセッションには user_id が入っていません。
 * 保存する前に作られたものが localStorage に残っているためで、
 * その状態で user_id を使うと問い合わせが空振りします。
 * 足りなければ取り直して保存し直します。
 */
async function ensureUserId() {
  if (!SESSION) return '';
  if (SESSION.user_id) return SESSION.user_id;
  try {
    const res = await fetch(authBase() + '/user', {
      headers: { apikey: CONFIG.supabase.anonKey, Authorization: 'Bearer ' + SESSION.access_token }
    });
    if (!res.ok) return '';
    const u = await res.json();
    SESSION.user_id = u.id || '';
    SESSION.email   = u.email || SESSION.email;
    DB.set('session', SESSION);
    return SESSION.user_id;
  } catch (err) {
    return '';
  }
}

/** いまサインインしている人が管理者か。 */
async function isAdminUser() {
  if (!(await ensureSession())) return false;
  const id = await ensureUserId();
  if (!id) return false;
  const rows = await sbSelect('admins', 'user_id=eq.' + encodeURIComponent(id));
  return rows.length > 0;
}

/** サインイン中の会員のプロフィールと会員ランクを読む。 */
async function loadMember() {
  if (!(await ensureSession())) { MEMBER = null; return null; }
  const uid = await ensureUserId();
  if (!uid) { MEMBER = null; return null; }
  const id = encodeURIComponent(uid);
  try {
    const [profiles, memberships] = await Promise.all([
      sbSelect('profiles', 'id=eq.' + id),
      sbSelect('memberships', 'user_id=eq.' + id)
    ]);
    MEMBER = { profile: profiles[0] || null, membership: memberships[0] || null };
  } catch (err) {
    console.warn('member load failed:', err.message);
    MEMBER = null;
  }
  return MEMBER;
}

/** 'guest' | 'free' | 'premium' */
function memberTier() {
  if (!isSignedIn()) return 'guest';
  return (MEMBER && MEMBER.membership && MEMBER.membership.tier) || 'free';
}

/** 名前・言語と、任意の3項目（国籍・都市・生年月日）だけ更新できます（他の列はDB側で拒否されます）。 */
async function saveProfile(fields) {
  if (!(await ensureSession())) throw new Error('Not signed in.');
  const uid = await ensureUserId();
  const res = await fetch(sbUrl('profiles', 'id=eq.' + encodeURIComponent(uid)), {
    method: 'PATCH',
    headers: Object.assign(sbHeaders(), { Prefer: 'return=minimal' }),
    body: JSON.stringify(fields)
  });
  if (!res.ok) throw new Error('Could not save (' + res.status + ')');
  if (MEMBER && MEMBER.profile) Object.assign(MEMBER.profile, fields);

  /* 予約とチケットに残っている名前も揃えます。ここを飛ばすと、
     プロフィールだけ直って券面はアドレスのまま、になります。 */
  if (fields && fields.name) {
    try { await callRpc('set_my_name', { p_name: fields.name }); }
    catch (err) { console.warn('name not synced to tickets:', err.message); }
  }
}

/**
 * 自分の予約。メールアドレスで突き合わせるので、
 * アカウントを作る前にした予約も出てきます。
 */
/**
 * 自分のチケット（secret 込み）。
 * secret は列の権限から外してあるので、素の select では取れません。
 * 自分の分だけを返す関数をサーバに置いてあります（07-my-tickets.sql）。
 */
async function loadMyTickets() {
  if (!(await ensureSession())) return [];
  try {
    const res = await fetch(sbUrl('rpc/my_tickets'), {
      method: 'POST', headers: sbHeaders(), body: '{}'
    });
    if (!res.ok) throw new Error('my_tickets → ' + res.status);
    return await res.json();
  } catch (err) {
    /* 関数がまだ無い環境でも会員証は出したいので、黙って空にします */
    console.warn('tickets load failed:', err.message);
    return [];
  }
}

async function loadMyRsvps() {
  if (!(await ensureSession())) return [];
  try {
    /* 自分のアドレスの予約だけを取ります。以前は絞らずに読んでいて、
       権限側も「サインインしていれば全件」だったため、他の人の予約まで
       マイページに並んでいました。権限は 15-rsvp-privacy.sql で直します。 */
    const mine = signedInAs();
    if (!mine) return [];
    return await sbSelect('rsvps',
      'email=ilike.' + encodeURIComponent(mine) + '&order=event_date.desc');
  } catch (err) {
    console.warn('bookings load failed:', err.message);
    return [];
  }
}

/**
 * サインアウトしたあとの行き先。
 * その場に留まると、もう見られないものが並んだままになります。
 * 読み込み直すので、価格や会員向けの表示も一緒に戻ります。
 */
function homeUrl() {
  const u = new URL('index.html', location.href);
  const lang = uiLang();
  if (lang !== 'en') u.searchParams.set('lang', lang);
  u.hash = '';
  return u.href;
}

function signOut() {
  if (SESSION && SESSION.access_token) {
    fetch(authBase() + '/logout', {
      method: 'POST',
      headers: { apikey: CONFIG.supabase.anonKey, Authorization: 'Bearer ' + SESSION.access_token }
    }).catch(() => {});
  }
  SESSION = null;
  MEMBER = null;
  DB.set('session', null);
  DB.set('me', null);
}

const sbToken = () => (isSignedIn() ? SESSION.access_token : CONFIG.supabase.anonKey);
const sbHeaders = () => ({
  apikey: CONFIG.supabase.anonKey,
  Authorization: 'Bearer ' + sbToken(),
  'Content-Type': 'application/json'
});
const sbUrl = (table, query) =>
  CONFIG.supabase.url.replace(/\/+$/, '') + '/rest/v1/' + table + (query ? '?' + query : '');

const wait = ms => new Promise(r => setTimeout(r, ms));

/* PostgREST answers 404 for a moment while it reloads its schema cache
   (which a request for a table that does not exist triggers), so one retry
   keeps an unrelated table from being taken down with it. */
async function sbSelect(table, query, attempt = 0) {
  /* 呼び出し側が select= を指定していればそれを使います。
     tickets は列単位で権限を絞っているため、select=* だと
     secret まで要求したことになって 403 になります。 */
  const hasSelect = query && /(^|&)select=/.test(query);
  const q = hasSelect ? query : ('select=*' + (query ? '&' + query : ''));
  const res = await fetch(sbUrl(table, q), { headers: sbHeaders() });
  if (res.ok) return res.json();
  if (attempt < 2 && (res.status === 404 || res.status >= 500)) {
    await wait(600 * (attempt + 1));
    return sbSelect(table, query, attempt + 1);
  }
  throw new Error(table + ' read failed (' + res.status + ')');
}
async function sbUpsert(table, row) {
  const res = await fetch(sbUrl(table), {
    method: 'POST',
    headers: Object.assign(sbHeaders(), { Prefer: 'resolution=merge-duplicates,return=minimal' }),
    body: JSON.stringify(row)
  });
  if (!res.ok) throw new Error(table + ' save failed (' + res.status + '). ' + (await res.text()).slice(0, 140));
}
async function sbInsert(table, row) {
  const res = await fetch(sbUrl(table), {
    method: 'POST',
    headers: Object.assign(sbHeaders(), { Prefer: 'return=minimal' }),
    body: JSON.stringify(row)
  });
  if (!res.ok) throw new Error(table + ' insert failed (' + res.status + '). ' + (await res.text()).slice(0, 140));
}
async function sbDelete(table, id) {
  const res = await fetch(sbUrl(table, 'id=eq.' + encodeURIComponent(id)), {
    method: 'DELETE', headers: sbHeaders()
  });
  if (!res.ok) throw new Error(table + ' delete failed (' + res.status + ')');
}

/* "start" and "end" are reserved words in SQL, so the columns are named differently */
const evFromRow = r => ({
  id: r.id, title: r.title, date: r.date, start: r.start_time, end: r.end_time,
  venue: r.venue, address: r.address, city: r.city || '', price: r.price, image: r.image, description: r.description,
  /* DB は 'en-community'、画面は 'en' を使います。ここで橋渡ししないと、
     En. の回を保存するたびに check 制約で弾かれます（03-members.sql）。 */
  brand: r.brand === 'en-community' ? 'en' : (r.brand || 'asian-social'),
  priceCents:       r.price_cents || 0,
  currency:         r.currency || 'EUR',
  memberDiscount:   !!r.member_discount,
  priceMemberCents: r.price_member_cents,
  earlyBird:        !!r.early_bird,
  priceEarlyCents:  r.price_early_cents,
  earlyBirdUntil:   r.early_bird_until,
  earlyBirdLimit:   r.early_bird_limit ?? null,
  capacity:         r.capacity,
  /* 募集を手動で締め切ったか（24-registration-controls.sql）。日付とは別に、
     管理者がいつでも止められるようにするための列です */
  registrationClosed: !!r.registration_closed,
  /* 実際に来た人数（20-event-attendance.sql）。書くのは管理画面の Past Events だけで、
     イベントの保存（evToRow）には含めません。列が無い環境でも保存が通るようにするためです */
  attendance:       r.attendance ?? null
});
const evToRow = e => ({
  id: e.id, title: e.title, date: e.date, start_time: e.start, end_time: e.end,
  venue: e.venue, address: e.address, city: e.city || null, image: e.image, description: e.description,
  brand: e.brand === 'en' ? 'en-community' : (e.brand || 'asian-social'),
  /* price は表示用の自由入力だった列。金額の計算は price_cents 側で行い、
     price には整形した文字列を入れて古い表示との互換を保ちます。 */
  price: priceLabel(e.priceCents || 0, e.currency || 'EUR'),
  price_cents:        e.priceCents || 0,
  currency:           e.currency || 'EUR',
  member_discount:    !!e.memberDiscount,
  price_member_cents: e.memberDiscount ? (e.priceMemberCents ?? null) : null,
  early_bird:         !!e.earlyBird,
  price_early_cents:  e.earlyBird ? (e.priceEarlyCents ?? null) : null,
  early_bird_until:   e.earlyBird ? (e.earlyBirdUntil || null) : null,
  early_bird_limit:   e.earlyBird ? (e.earlyBirdLimit ?? null) : null
});

/* ---------------------------------------------------------
   価格

   金額はセントの整数で持ちます。表示するときだけ割ります。
   --------------------------------------------------------- */

const CURRENCY_SIGN = { EUR: '\u20ac', USD: '$', GBP: '\u00a3', JPY: '\u00a5' };

/** 1250 → "€12.50" / 0 → "Free" */
function priceLabel(cents, currency) {
  const n = Number(cents) || 0;
  if (n <= 0) return t('price.free');
  const sign = CURRENCY_SIGN[currency || 'EUR'] || (currency || '') + ' ';
  const s = (n / 100).toFixed(2).replace(/\.00$/, '');
  return sign + s;
}

/** Admin の入力欄用。1250 → "12.50" */
const centsToInput = cents =>
  (cents === null || cents === undefined || cents === '') ? '' : String(Number(cents) / 100);

/** "12.50" → 1250。四捨五入するので 12.505 のような入力でもずれません。 */
const inputToCents = v => Math.max(0, Math.round((parseFloat(String(v).replace(',', '.')) || 0) * 100));

/** 早割が今日まだ有効か。 */
function earlyBirdActive(ev) {
  if (!ev || !ev.earlyBird) return false;
  if (!ev.earlyBirdUntil && ev.earlyBirdLimit == null) return false;
  if (ev.earlyBirdFull) return false;            /* 枚数の上限に達した回 */
  if (!ev.earlyBirdUntil) return true;
  const [y, m, d] = String(ev.earlyBirdUntil).split('-').map(Number);
  /* その日の終わりまで有効にします。締切当日に買えないのは不親切なので */
  return Date.now() <= new Date(y, (m || 1) - 1, d || 1, 23, 59, 59).getTime();
}

/**
 * その訪問者に適用される価格を決めます。
 * 割引が重なったときは一番安いものを採ります。会員なのに高い、が起きないためです。
 * @returns {{cents:number, label:string, base:number, baseLabel:string, reason:string}}
 */
function priceFor(ev, tier) {
  const cur  = (ev && ev.currency) || 'EUR';
  const base = (ev && ev.priceCents) || 0;
  const who  = tier || (typeof memberTier === 'function' ? memberTier() : 'guest');

  const options = [{ cents: base, reason: '' }];
  if (ev && ev.memberDiscount && ev.priceMemberCents != null && who !== 'guest') {
    options.push({ cents: ev.priceMemberCents, reason: 'member' });
  }
  if (earlyBirdActive(ev) && ev.priceEarlyCents != null) {
    options.push({ cents: ev.priceEarlyCents, reason: 'early' });
  }
  const best = options.reduce((a, b) => (b.cents < a.cents ? b : a));

  return {
    cents: best.cents,
    label: priceLabel(best.cents, cur),
    base: base,
    baseLabel: priceLabel(base, cur),
    reason: best.cents < base ? best.reason : ''
  };
}
let contentSource = supabaseReady() ? 'loading' : 'local';

/* 枚数の上限でアーリーバードが終わった回の id（28-early-bird-full.sql） */
async function loadEarlyBirdFull() {
  try {
    const key = CONFIG.supabase.anonKey;
    const res = await fetch(sbUrl('rpc/early_bird_full'), {
      method: 'POST', body: '{}',
      headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }
    });
    return res.ok ? await res.json() : null;
  } catch { return null; }
}

/* 参加者の写真の一覧用の小さい版。元のファイル名の .jpg を .thumb.jpg にした場所に置きます */
const thumbPath = p => String(p).replace(/\.jpg$/i, '.thumb.jpg');
/* 小さい版がまだ無い写真は、元の写真を出します */
const thumbAttr = url => `src="${esc(thumbPath(url))}" data-full="${esc(url)}"`;
document.addEventListener('error', e => {
  const img = e.target;
  if (img.tagName === 'IMG' && img.dataset.full) {
    img.src = img.dataset.full;
    img.removeAttribute('data-full');
  }
}, true);

/* 読み込み中の、波打つ3つの点 */
const loadingHTML = () => '<div class="dots" role="status" aria-label="Loading"><i></i><i></i><i></i></div>';

/**
 * Pull the events from Supabase into EVENTS.
 * 読めなかったときは、この端末に残っている前回の内容をそのまま使います。
 * 真っ白になるより、少し古いものが出ているほうがましです。
 */
async function loadContent() {
  if (!supabaseReady()) return false;
  let loaded = 0;
  try {
    const [rows, full] = await Promise.all([sbSelect('events', 'order=date.asc'), loadEarlyBirdFull()]);
    EVENTS = rows.map(evFromRow);
    /* 確かめられなかったときは通常の価格を出します。決済より安く見せないためです */
    EVENTS.forEach(ev => { ev.earlyBirdFull = ev.earlyBirdLimit != null && (!full || full.includes(ev.id)); });
    DB.set('events', EVENTS);
    loaded++;
  } catch (err) {
    console.warn('events: using the cached copy —', err.message);
  }
  contentSource = loaded ? 'supabase' : 'cache';
  return loaded > 0;
}

/* Admin writes: keep the local copy and the table in step. */
/**
 * イベントを Supabase に保存します。
 *
 * 書き込みは管理者のサインイン済みセッションでしか通りません（02-lockdown.sql）。
 * トークンは1時間で切れるので、送る前に必ず入れ直します。ここを省くと、
 * 管理画面を開いたまましばらく経ったあとの保存が 401 で落ちます。
 */
async function pushEvent(rec) {
  if (!supabaseReady()) return;
  if (!(await ensureSession())) throw new Error('Your sign-in has expired. Sign in again, then save.');
  await sbUpsert('events', evToRow(rec));
}
/**
 * イベントを消します。
 * 予約とチケットは events への外部キーを張っていないので、消しても
 * 残ります。DB 側にも後始末のトリガーを入れてありますが、そちらが
 * 未適用の環境でも揃うように、ここでも片付けます。
 */
async function dropEvent(id) {
  if (!supabaseReady()) return;
  if (!(await ensureSession())) throw new Error('Your sign-in has expired. Sign in again, then delete.');
  await sbDelete('events', id);
  /* 受付名簿から消します。失敗しても、イベントの削除は成立させます */
  try {
    await fetch(sbUrl('rsvps?event_id=eq.' + encodeURIComponent(id)), {
      method: 'DELETE', headers: sbHeaders()
    });
  } catch (err) {
    console.warn('rsvp cleanup failed:', err.message);
  }
}

/** 募集を締め切る／再開する（events.registration_closed）。保存フォームとは別の、
    一発で切り替えるボタン用です */
async function setRegistrationClosed(id, closed) {
  if (!supabaseReady()) return;
  if (!(await ensureSession())) throw new Error('Your sign-in has expired. Sign in again, then try again.');
  const res = await fetch(sbUrl('events', 'id=eq.' + encodeURIComponent(id)), {
    method: 'PATCH',
    headers: Object.assign(sbHeaders(), { Prefer: 'return=minimal' }),
    body: JSON.stringify({ registration_closed: !!closed })
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    if (/registration_closed/.test(text)) throw new Error('Run supabase/24-registration-controls.sql first.');
    throw new Error('Could not save (' + res.status + ').');
  }
  const ev = findEvent(id);
  if (ev) ev.registrationClosed = !!closed;
}

/**
 * Draw once from the cache so the page is never blank, then redraw with
 * whatever Supabase returns.
 */
/** Every booking in the table. Requires a signed-in admin (RLS). */
async function loadRsvps() {
  if (!supabaseReady() || !(await ensureSession())) return [];
  const rows = await sbSelect('rsvps', 'order=created_at.desc');
  return rows.map(r => ({
    id: r.id, eventId: r.event_id, eventTitle: r.event_title, eventDate: r.event_date,
    name: r.name, email: r.email, guests: r.guests, createdAt: r.created_at
  }));
}
const deleteRsvp = id => sbDelete('rsvps', id);

function bootstrapContent(render) {
  render();
  loadContent().then(() => render());
}

/* ---------------------------------------------------------
   Language switcher
   English is the site itself. The other languages are served through
   Google's translation proxy, so event text written in the Admin panel
   gets translated too — nothing has to be maintained per language.
   --------------------------------------------------------- */
/* 既定は英語です。増やすときは i18n.js に同じキーを足してから足してください。
   訳の無い言語を並べると、選んだのに英語のまま、という見え方になります。 */
const LANGS = [
  { code: 'en', label: 'English',    short: 'EN' },
  { code: 'ja', label: '日本語',      short: 'JA' },
  { code: 'nl', label: 'Nederlands', short: 'NL' }
];

const TRANSLATE_HOST = '.translate.goog';

/* いま Google 翻訳のプロキシ越しに読まれているか */
const onProxy = () => location.hostname.endsWith(TRANSLATE_HOST);

/* プロキシが翻訳している言語 */
function proxyLang() {
  if (!onProxy()) return 'en';
  return new URLSearchParams(location.search).get('_x_tr_tl') || 'en';
}

/* 自前ドメインでの表示言語（?lang=xx）。フォーム周りだけこれで訳します。 */
function uiLang() {
  /* 英語だけで出すページ（アンケート）は <html data-only="en"> で決めます */
  if (document.documentElement.dataset.only) return document.documentElement.dataset.only;
  const code = new URLSearchParams(location.search).get('lang');
  return (code && I18N[code]) ? code : 'en';
}

/* 訪問者がいま実際に読んでいる言語（プロキシ経由でも自前でも） */
const currentLang = () => (onProxy() ? proxyLang() : uiLang());

/**
 * 自前の翻訳を引く。無いキーは英語にフォールバックします。
 * @param {string} key   i18n.js のキー
 * @param {object} [vars] {name:'Tai'} のように {name} を差し替える
 */
function t(key, vars) {
  const dict = I18N[currentLang()] || I18N.en;
  let out = (dict && dict[key]) || I18N.en[key] || key;
  if (vars) Object.keys(vars).forEach(k => { out = out.split('{' + k + '}').join(vars[k]); });
  return out;
}

/* The original (untranslated) address of the page being viewed. */
function originalUrl() {
  const u = new URL(location.href);
  const strip = p => { ['_x_tr_sl', '_x_tr_tl', '_x_tr_hl', '_x_tr_pto', 'lang'].forEach(k => p.delete(k)); };
  if (!onProxy()) {
    strip(u.searchParams);
    return u.href;
  }
  /* the proxy encodes "." as "-" and a real "-" as "--" */
  const host = u.hostname.slice(0, -TRANSLATE_HOST.length)
    .replace(/--|-/g, m => (m === '--' ? '-' : '.'));
  const p = new URLSearchParams(u.search);
  strip(p);
  const q = p.toString();
  return 'https://' + host + u.pathname + (q ? '?' + q : '') + u.hash;
}

/**
 * 同じページを「自前ドメイン ＋ ?lang=xx」で開くURL。
 * 翻訳ページからフォームへ渡すための出口です。
 * @param {string} code 言語コード
 * @param {string} [hash] '#book' など
 */
function nativeUrl(code, hash) {
  const u = new URL(originalUrl());
  if (code && code !== 'en' && I18N[code]) u.searchParams.set('lang', code);
  u.hash = hash || '';
  return u.href;
}

/* サイト内リンクに ?lang= を引き継ぐ（自前翻訳のUIを保つため） */
function keepLangOnLinks(root) {
  const code = uiLang();
  if (onProxy() || code === 'en') return;
  $$('a[href]', root || document).forEach(a => {
    const href = a.getAttribute('href');
    /* 外部リンク・メール・ページ内アンカー・言語メニューは触らない */
    if (!href || a.dataset.lang || /^(#|mailto:|tel:|https?:|\/\/)/i.test(href)) return;
    /* document.baseURI は <base href> があればそれを基準にします。
       location.href を基準にすると、/e/<id> のようなページ上では
       about.html が /e/about.html になってしまい 404 になります */
    const u = new URL(href, document.baseURI);
    u.searchParams.set('lang', code);
    a.setAttribute('href', u.pathname + u.search + u.hash);
  });
}

/* Same page, read through Google Translate in the chosen language. */
/**
 * 言語メニューの行き先。
 *
 * 以前は Google 翻訳のプロキシへ飛ばしていました。やめた理由は、
 * このサイトの中身の多くが JavaScript で後から描かれるからです。
 * プロキシは最初に届いた HTML を訳す作りなので後の文字を取りこぼし、
 * 実測では本文が英語のまま、日付だけ日本語という状態になっていました。
 * 訳しきれない翻訳は、訳さないより読みにくくなります。
 *
 * いまは自前の訳を ?lang= で出します。訳はすべて i18n.js にあります。
 */
function translatedUrl(code) {
  return nativeUrl(code, location.hash.slice(1));
}

/**
 * data-i18n / data-i18n-ph の付いた要素を自前の訳に差し替える。
 * 翻訳ページでは Google がすでに訳しているので何もしません。
 */
function applyI18n(root) {
  if (onProxy() || uiLang() === 'en') return;
  const box = root || document;
  $$('[data-i18n]', box).forEach(el => { el.textContent = t(el.dataset.i18n); });
  /* <br> や <em> を含む見出し用。訳は自分たちで書いたものだけです */
  $$('[data-i18n-html]', box).forEach(el => { el.innerHTML = t(el.dataset.i18nHtml); });

  /* タブに出る文字。共有したときに最初に見られるので、ここも訳します。
     イベントのページだけは、あとから催しの名前で上書きされます。 */
  const titleKey = document.body && document.body.dataset.i18nTitle;
  if (titleKey) document.title = t(titleKey);

  /* 読み上げソフトとブラウザに、いまの言語を伝えます。
     ここが en のままだと、日本語が英語として読まれ、
     ブラウザが「翻訳しますか」と重ねて聞いてきます。 */
  document.documentElement.lang = uiLang();
  $$('[data-i18n-ph]', box).forEach(el => { el.placeholder = t(el.dataset.i18nPh); });
}


/* ナビの Membership はページ遷移ではなくモーダルを開きます */
/**
 * 同じ登録を二度しないための札。
 *
 * initShell() は内容を描き直すたびに呼ばれます（キャッシュで一度、
 * Supabase から届いてもう一度）。素直に addEventListener すると
 * リスナーが積み上がり、開いてすぐ閉じる＝押しても何も起きない、
 * という形で壊れます。ハンバーガーと言語メニューが実際にそうなっていました。
 */
const BOUND = new Set();
/* ---------------------------------------------------------
   Cookie の同意

   既定は「拒否」で、各ページの <head> で Consent Mode v2 に伝えてあります。
   ここでは、その選択を尋ねる帯と、あとから変えるための導線を出します。

   オランダの当局は「拒否が受け入れと同じくらい選びやすいこと」と
   「あとから簡単に撤回できること」を求めています。そのため
   2つのボタンは同じ見た目にし、フッターにいつでも開ける導線を置きます。
   --------------------------------------------------------- */
const CONSENT_KEY = 'asr:consent';

function consentStored() {
  try { return localStorage.getItem(CONSENT_KEY) || ''; }
  catch (err) { return ''; }
}

/** 選択を保存して、計測へ伝えます。 */
function consentApply(choice) {
  const granted = choice === 'granted';
  try { localStorage.setItem(CONSENT_KEY, granted ? 'granted' : 'denied'); }
  catch (err) { console.warn('consent not stored:', err.message); }
  if (typeof gtag === 'function') {
    gtag('consent', 'update', { analytics_storage: granted ? 'granted' : 'denied' });
  }
}

function consentBarHTML() {
  const lang = uiLang();
  const href = 'policy.html' + (lang === 'en' ? '' : '?lang=' + lang) + '#privacy';
  return `<div class="cookie__inner">
      <p class="cookie__text">
        ${esc(t('consent.body'))}
        <a href="${esc(href)}">${esc(t('consent.more'))}</a>
      </p>
      <div class="cookie__act">
        <button class="btn btn--line btn--sm" type="button" data-consent="denied">
          ${esc(t('consent.decline'))}</button>
        <button class="btn btn--line btn--sm" type="button" data-consent="granted">
          ${esc(t('consent.accept'))}</button>
      </div>
    </div>`;
}

function consentOpen() {
  let bar = $('#cookieBar');
  if (!bar) {
    bar = document.createElement('div');
    bar.className = 'cookie';
    bar.id = 'cookieBar';
    bar.setAttribute('role', 'dialog');
    bar.setAttribute('aria-label', 'Cookies');
    document.body.appendChild(bar);
    bar.addEventListener('click', e => {
      const btn = e.target.closest('[data-consent]');
      if (!btn) return;
      consentApply(btn.dataset.consent);
      /* 選び終えたら帯を閉じるだけです。通知は出しません。
         あとから変えたい人には、フッターの「Cookie settings」があります。 */
      bar.classList.remove('is-open');
    });
  }
  bar.innerHTML = consentBarHTML();
  bar.classList.add('is-open');
}

/** まだ選んでいない人にだけ尋ね、フッターに変更用の導線を足します。 */
function consentInit() {
  if (consentStored() !== 'granted' && consentStored() !== 'denied') consentOpen();

  const foot = document.querySelector('.footer__bottom');
  if (foot && !$('#cookieSettings')) {
    const b = document.createElement('button');
    b.id = 'cookieSettings';
    b.className = 'linkish';
    b.type = 'button';
    b.textContent = t('consent.settings');
    b.addEventListener('click', consentOpen);
    foot.appendChild(b);
  }
}

function bindOnce(key, fn) {
  if (BOUND.has(key)) return;
  BOUND.add(key);
  fn();
}

function initMemberLinks() {
  $$('[data-member]').forEach(el => {
    if (el.dataset.memberBound) return;
    el.dataset.memberBound = '1';
    el.addEventListener('click', e => {
      e.preventDefault();
      openMemberModal(el.dataset.member === 'create' ? 'create' : undefined);
    });
  });
  bindOnce('member-esc', () => {
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') closeMemberModal();
    });
  });
}

const isLocalHost = () => /^(localhost|127\.|0\.0\.0\.0|\[?::1)/.test(location.hostname) || location.protocol === 'file:';

/**
 * ヘッダーの会員リンクの文字を、いまの状態に合わせます。
 * 「Membership」だけだと、入る場所なのか自分の情報なのか分かりません。
 */
/* ---------------------------------------------------------
   スマホのメニュー。右から開き、上にアカウントの欄を置きます
   --------------------------------------------------------- */
function initDrawer(nav, burger) {
  const drawer = !nav.classList.contains('nav--admin');
  const veil = document.createElement('div');
  veil.className = 'nav-veil';
  const set = open => {
    nav.classList.toggle('is-open', open);
    burger.setAttribute('aria-expanded', String(open));
    if (!drawer) return;
    document.body.classList.toggle('nav-open', open);
    if (open) syncDrawer();
  };
  if (drawer) {
    nav.insertAdjacentHTML('afterbegin',
      '<button class="nav__close" type="button" aria-label="Close menu">\u00d7</button><div class="nav__me"></div>');
    nav.insertAdjacentHTML('beforeend', langRowHTML());
    nav.after(veil);
    veil.addEventListener('click', () => set(false));
    document.addEventListener('keydown', e => { if (e.key === 'Escape') set(false); });
    matchMedia('(min-width:821px)').addEventListener('change', () => set(false));
    document.addEventListener('member:changed', syncDrawer);
  }
  burger.addEventListener('click', () => set(!nav.classList.contains('is-open')));
  nav.addEventListener('click', e => {
    if (e.target.closest('a, .nav__close, [data-member]')) set(false);
  });
}

const initialsOf = name => String(name).split('@')[0].trim().split(/[\s._-]+/)
  .filter(Boolean).slice(0, 2).map(w => Array.from(w)[0].toUpperCase()).join('');

async function syncDrawer() {
  const box = $('.nav__me');
  if (!box) return;
  document.documentElement.classList.toggle('is-in', isSignedIn());
  if (!isSignedIn()) {
    const menu = $('.usermenu');
    if (menu) menu.remove();
    box.innerHTML = `<button class="btn btn--brand btn--block" type="button" data-member>${esc(t('account.signin'))}</button>`;
    initMemberLinks();
    return;
  }
  const paint = () => {
    /* 会員の情報が届くまでは、前に控えた内容を出します。メールの頭文字が一瞬出ないようにです */
    const saved = DB.get('me', null);
    const mine = saved && saved.email === signedInAs() ? saved : null;
    const profile = (MEMBER && MEMBER.profile) || null;
    const name = profile ? (profile.name || profile.email || signedInAs()) : (mine ? mine.name : signedInAs());
    const no = profile ? fmtMemberNo(MEMBER.membership && MEMBER.membership.member_no) : (mine ? mine.no : '');
    const initials = profile || mine ? initialsOf(name) : '';
    if (profile) DB.set('me', { email: signedInAs(), name, no, initials });
    box.innerHTML = `
      <span class="nav__avatar" aria-hidden="true">${esc(initials)}</span>
      <b class="nav__name">${esc(name)}</b>
      ${no ? `<span class="nav__no">${esc(no)}</span>` : ''}
      <a class="nav__settings" href="details.html">${esc(t('nav.settings'))}</a>`;
    keepLangOnLinks(box);
    paintUserMenu(name, no, initials);
  };
  paint();
  if (!MEMBER) { await loadMember(); if (isSignedIn()) paint(); }
}

/* PC の右上。イニシャルの丸を押すと、アカウントの欄が開きます */
function paintUserMenu(name, no, initials) {
  let menu = $('.usermenu');
  if (!menu) {
    const host = $('.header__inner');
    if (!host) return;
    host.insertAdjacentHTML('beforeend', `
      <div class="usermenu">
        <button class="usermenu__btn" type="button" aria-haspopup="true" aria-expanded="false" aria-label="Account"></button>
        <div class="usermenu__panel" hidden></div>
      </div>`);
    menu = $('.usermenu');
  }
  const btn = menu.querySelector('.usermenu__btn');
  const panel = menu.querySelector('.usermenu__panel');
  btn.textContent = initials;
  panel.innerHTML = `
    <b class="usermenu__name">${esc(name)}</b>
    ${no ? `<span class="usermenu__no">${esc(no)}</span>` : ''}
    <a class="usermenu__settings" href="details.html">${esc(t('nav.settings'))}</a>
    <hr>
    <a href="profile.html">${esc(t('account.mine'))}</a>
    <button type="button" class="usermenu__admin" hidden>Admin</button>
    ${langRowHTML()}`;
  keepLangOnLinks(panel);
  bindOnce('usermenu', () => {
    const show = open => {
      const p = $('.usermenu__panel'), b = $('.usermenu__btn');
      if (!p) return;
      /* 運営かどうかは、ヘッダーの Admin ボタンの判定をそのまま使います */
      const admin = $('#adminOpen');
      p.querySelector('.usermenu__admin').hidden = !admin || admin.hidden;
      p.hidden = !open;
      b.setAttribute('aria-expanded', String(open));
    };
    document.addEventListener('click', e => {
      if (e.target.closest('.usermenu__admin')) { location.href = adminUrl(); return; }
      const p = $('.usermenu__panel');
      show(!!e.target.closest('.usermenu__btn') && !!p && p.hidden);
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') show(false); });
  });
}

/* メニューの中の言語の切り替え。小さい丸の国旗と EN / JA / NL */
const LANG_FLAGS = { en: 'gb', ja: 'jp', nl: 'nl' };
function langRowHTML() {
  const active = currentLang();
  return `<div class="langrow" aria-label="Language">${LANGS.map(l => `
    <a href="${esc(translatedUrl(l.code))}" data-lang="${l.code}" class="${l.code === active ? 'is-on' : ''}">
      <img src="https://cdn.jsdelivr.net/npm/flag-icons@7.2.3/flags/1x1/${LANG_FLAGS[l.code]}.svg" alt="" width="16" height="16">${l.short}</a>`).join('')}</div>`;
}

function syncAccountLink() {
  $$('.nav__acc').forEach(el => {
    el.textContent = isSignedIn() ? t('account.mine') : t('account.signin');
    el.classList.toggle('is-guest', !isSignedIn());
  });
}

document.addEventListener('member:changed', syncAccountLink);

function initLangMenu() {
  const box = $('#lang'), btn = $('#langBtn'), menu = $('#langMenu');
  if (!box || !btn || !menu) return;

  const active = currentLang();
  const activeLang = LANGS.find(l => l.code === active) || LANGS[0];
  btn.textContent = activeLang.short;
  btn.setAttribute('aria-label', 'Language: ' + activeLang.label);

  menu.innerHTML = LANGS.map(l =>
    `<li><a href="${esc(translatedUrl(l.code))}" data-lang="${l.code}"
        class="${l.code === active ? 'is-on' : ''}">${esc(l.label)}</a></li>`).join('');

  const close = () => { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
  const open  = () => { menu.hidden = false; btn.setAttribute('aria-expanded', 'true'); };
  close();

  bindOnce('lang-menu', () => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      menu.hidden ? open() : close();
    });
    document.addEventListener('click', e => { if (!box.contains(e.target)) close(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  });

  /* the proxy cannot reach a machine that is not on the public internet */
  if (isLocalHost()) {
    menu.addEventListener('click', e => {
      const a = e.target.closest('a[data-lang]');
      if (!a || a.dataset.lang === 'en') return;
      e.preventDefault();
      close();
      toast('Translation works on the live domain, not on localhost.', true);
    });
  }
}

/* ---------------------------------------------------------
   ヘッダーの Admin ボタン

   管理画面は admin.asiansocials.nl（admin.html）に分けました。
   どのページでも、管理者だと確かめられたときだけボタンを出し、
   押されたらそちらへ送ります。
   向こうは別ドメイン扱いなので、初回はもう一度サインインが要ります。
   --------------------------------------------------------- */
function adminUrl() {
  return isLocalHost() ? 'admin.html' : CONFIG.adminUrl;
}

function initAdminEntry() {
  const btn = $('#adminOpen');
  if (!btn) return;

  const show = ok => { btn.hidden = !ok; };

  /* 「この端末で前に入った」ではなく「いまサインインしている人」で決めます。
     端末の目印で出すと、主催者が一度使った端末に入口が残ります。 */
  const check = () => isAdminUser().then(show).catch(() => show(false));
  check();
  document.addEventListener('member:changed', check);

  btn.addEventListener('click', () => {
    /* 翻訳プロキシの上からでも、管理画面は本来のドメインで開きます */
    location.href = adminUrl();
  });
}

/* ---------------------------------------------------------
   Google でサインイン

   Supabase 側で Google プロバイダを有効にし（Google Cloud Console で作った
   OAuth クライアントID／シークレットを登録）、このサイトの URL を
   Redirect URLs に許可しておく必要があります。ここではその先の
   「飛ばす」「戻ってきたら受け取る」だけをします。
   --------------------------------------------------------- */
function signInWithGoogle() {
  const back = location.href.split('#')[0];
  location.href = authBase() + '/authorize?provider=google&redirect_to=' + encodeURIComponent(back);
}

/* JWT の中身（ペイロード）だけを、署名を確かめずに読みます。
   ここでは自分の Supabase が返したばかりのトークンを読むだけなので、
   改ざんの心配をする相手がいません（なりすましの材料にはできません）。 */
function decodeJwt(token) {
  try {
    const b64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(decodeURIComponent(atob(b64).split('').map(c =>
      '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2)).join('')));
  } catch { return null; }
}

/* Google から戻ってきたときは、URL に #access_token=... が付いています。
   ページを開くたびに一度だけ確かめ、あればセッションにして URL から消します。
   トークンの中身から読めるので、確定のための通信は要りません。 */
function completeGoogleSignIn() {
  const hash = location.hash.slice(1);
  if (!/(^|&)access_token=/.test(hash)) return false;
  const params = new URLSearchParams(hash);
  const access_token = params.get('access_token');
  const refresh_token = params.get('refresh_token');
  if (!access_token) return false;

  /* そのままだと再読み込みやブックマークで混乱するので、すぐ消します */
  history.replaceState(null, '', location.pathname + location.search);

  const payload = decodeJwt(access_token);
  if (!payload) return false;
  const email = payload.email || '';

  SESSION = null;   /* 別人のセッションが残らないように */
  storeSession({
    access_token, refresh_token,
    expires_in: Number(params.get('expires_in')) || 3600,
    user: { id: payload.sub, email }
  }, email);

  /* アンケートの途中で Google へ行った人が、別のページに戻されたときは連れ戻します */
  if (Date.now() - DB.get('surveyPending', 0) < 30 * 60000 && !/survey\.html$/.test(location.pathname)) {
    location.replace('survey.html');
    return true;
  }
  document.dispatchEvent(new CustomEvent('member:changed'));
  toast(t('account.googleWelcome'));
  loadMember().then(() => document.dispatchEvent(new CustomEvent('member:changed')));
  return true;
}

/* ---------------------------------------------------------
   参加した回のレビューのお願い
   開催日から1日あけて（2日後から）、サインインしている人に中央の窓で
   一度だけ聞きます。聞くのは直近に予約した回だけで、もう書いた回と
   閉じた回には出しません。投稿先はイベントページの感想と同じです。
   --------------------------------------------------------- */
const REVIEW_KEY = 'as_review_asked';
const REVIEW_AFTER_DAYS = 2;
let reviewChecking = false;

function reviewAsked() {
  try { return JSON.parse(localStorage.getItem(REVIEW_KEY)) || []; } catch (err) { return []; }
}

async function maybeAskReview() {
  /* 管理・チケット（受付で見せる画面）・予約直後の画面では出しません */
  const quiet = () => document.body.classList.contains('admin-body') ||
    $('#ticketMain') || /booked/.test(location.pathname) || $('.modal.is-open');
  if (reviewChecking || !isSignedIn() || $('#reviewModal') || quiet()) return;
  reviewChecking = true;
  try {
    if (!(await ensureSession())) return;
    if (contentSource !== 'supabase' && !(await loadContent())) return;
    const [rsvps, tickets] = await Promise.all([loadMyRsvps(), loadMyTickets()]);

    /* 券がすべて取り消しになっている回は、参加していないものとします */
    const live = new Set(tickets.filter(x => x.status !== 'void').map(x => x.event_id));
    const gone = new Set(tickets.filter(x => x.status === 'void' && !live.has(x.event_id)).map(x => x.event_id));
    const booked = new Set([...rsvps.map(r => r.event_id), ...live].filter(id => id && !gone.has(id)));

    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' });
    const cutoff = new Date(Date.parse(today) - REVIEW_AFTER_DAYS * 86400e3).toISOString().slice(0, 10);
    const last = EVENTS.filter(e => booked.has(e.id) && e.date && e.date <= cutoff)
      .sort((a, b) => b.date.localeCompare(a.date))[0];
    if (!last || reviewAsked().includes(last.id)) return;

    const mine = await callRpc('my_community_posts', { p_event: last.id });
    if (mine && mine.reviews && mine.reviews.length) return;
    if (!quiet()) openReviewModal(last);
  } catch (err) {
    console.warn('review prompt skipped:', err.message);
  } finally {
    reviewChecking = false;
  }
}

function openReviewModal(ev) {
  const el = document.createElement('div');
  el.className = 'modal modal--sm is-open';
  el.id = 'reviewModal';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-labelledby', 'reviewTitle');
  const date = new Date(ev.date).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'long', year: 'numeric' });
  el.innerHTML = `
    <div class="modal__scrim" data-close></div>
    <div class="modal__panel">
      <div class="modal__head"><h3 id="reviewTitle">${esc(t('ask.title'))}</h3>
        <button class="modal__close" type="button" data-close aria-label="Close">\u2715</button></div>
      <form class="modal__body ask">
        <p class="ask__event">${esc(ev.title)}</p>
        <p class="ask__date">${esc(date)}</p>
        <textarea rows="4" minlength="2" maxlength="1000" required
          aria-label="${esc(t('cm.writeReview'))}" placeholder="${esc(t('cm.reviewPh'))}"></textarea>
        <div class="ask__act">
          <button class="btn btn--brand btn--sm" type="submit">${esc(t('cm.postReview'))}</button>
          <button class="linkish" type="button" data-close>${esc(t('ask.later'))}</button>
        </div>
      </form>
    </div>`;

  const close = () => {
    try { localStorage.setItem(REVIEW_KEY, JSON.stringify(reviewAsked().concat(ev.id))); } catch (err) {}
    el.remove();
    document.body.style.overflow = '';
  };
  el.addEventListener('click', e => { if (e.target.closest('[data-close]')) close(); });
  el.querySelector('form').addEventListener('submit', async e => {
    e.preventDefault();
    const text = el.querySelector('textarea').value.trim();
    if (text.length < 2) return;
    const button = el.querySelector('[type=submit]');
    button.disabled = true;
    try {
      await ensureSession();
      await sbInsert('event_reviews', { event_id: ev.id, body: text });
      close();
      toast(t('cm.reviewPosted'));
    } catch (err) {
      toast(t('cm.err.post'), true);
      button.disabled = false;
    }
  });
  document.body.appendChild(el);
  document.body.style.overflow = 'hidden';
}

document.addEventListener('member:changed', () => setTimeout(maybeAskReview, 1200));

/* ---------------------------------------------------------
   Shared UI wiring (header menu, reveal-on-scroll, year)
   --------------------------------------------------------- */
function initShell() {
  completeGoogleSignIn();
  const y = $('#year'); if (y) y.textContent = new Date().getFullYear();
  initLangMenu();
  initMemberLinks();
  keepLangOnLinks();
  applyI18n();

  const nav = $('#nav'), burger = $('#burger');
  if (nav && burger) bindOnce('burger', () => initDrawer(nav, burger));
  syncAccountLink();
  if (nav && !nav.classList.contains('nav--admin')) syncDrawer();
  bindOnce('admin-entry', initAdminEntry);
  bindOnce('review-ask', () => setTimeout(maybeAskReview, 1200));
  /* 管理ページには解析を入れていないので、Cookie の同意を聞く理由がありません */
  if (!document.body.classList.contains('admin-body')) bindOnce('consent', consentInit);

  const rev = new IntersectionObserver((entries, obs) => {
    entries.forEach(en => { if (en.isIntersecting) { en.target.classList.add('is-in'); obs.unobserve(en.target); } });
  }, { threshold: .12 });
  $$('.reveal').forEach(el => rev.observe(el));
}
