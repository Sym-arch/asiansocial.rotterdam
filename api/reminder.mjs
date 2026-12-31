/* =========================================================
   POST /api/reminder   { eventId }
   そのイベントを予約した人へ、開催前の案内を送ります。

   これまでは Gmail の下書きを開く方式でした。下書きは本文が
   ただの文字なので、カレンダーの登録先を長い URL のまま貼るしか
   なく、読みづらいものになっていました。ここから送れば、
   確認メールと同じ体裁でボタンとして置けます。

   宛先はサーバ側で名簿から作ります。ブラウザから宛先を受け取ると、
   管理画面を開けた人が任意の相手へ当団体名で送れてしまいます。

   一人ずつ別便で送ります。BCC でまとめると、返信や転送のときに
   他の参加者のアドレスが見えることがあります。
   ========================================================= */

import {
  send, sb, missingEnv, userFromToken, readJson,
  priceFor, priceLabel, sendMailBatch, env, mdPlain
} from './_lib.mjs';

export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'method_not_allowed' });

  const missing = missingEnv('SUPABASE_URL', 'SERVICE_KEY', 'RESEND_KEY');
  if (missing) return send(res, 500, { error: 'not_configured', missing });

  let body;
  try { body = await readJson(req); }
  catch { return send(res, 400, { error: 'bad_request' }); }

  const eventId = String(body.eventId || '');
  if (!eventId) return send(res, 400, { error: 'missing_event' });

  try {
    /* --- 主催者本人か ---------------------------------------------------- */
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const user  = await userFromToken(token);
    if (!user || !user.id) return send(res, 401, { error: 'sign_in_required' });

    const admins = await sb('admins?select=user_id&user_id=eq.' + encodeURIComponent(user.id));
    if (!admins.length) return send(res, 403, { error: 'not_an_organiser' });

    /* --- 何を、誰に ------------------------------------------------------ */
    const events = await sb('events?select=*&id=eq.' + encodeURIComponent(eventId));
    const ev = events[0];
    if (!ev) return send(res, 404, { error: 'event_not_found' });

    const rows = await sb(
      'rsvps?select=name,email,guests&event_id=eq.' + encodeURIComponent(eventId)
    );

    /* チケットの控え。確認メールを送ったときの住所は、いまはもう
       引けません（旧ドメインを畳んだため）。案内と一緒に、新しい
       住所のチケットを届けます。 */
    let ticketBy = new Map();
    try {
      const tickets = await sb(
        'tickets?select=email,secret,created_at&status=eq.valid&event_id=eq.' + encodeURIComponent(eventId)
      );
      for (const t of tickets || []) {
        const key = String(t.email || '').trim().toLowerCase();
        if (!key || !t.secret || ticketBy.has(key)) continue;
        ticketBy.set(key, { secret: t.secret, moved: issuedBeforeMove(t.created_at) });
      }
    } catch (err) {
      /* 引けなくても案内そのものは送ります */
      console.error('ticket lookup failed:', err.message);
    }

    /* 同じ人が二度予約していても、届くのは1通です */
    const byEmail = new Map();
    for (const r of rows) {
      const key = String(r.email || '').trim().toLowerCase();
      if (!key || !key.includes('@')) continue;
      if (!byEmail.has(key)) byEmail.set(key, { email: r.email.trim(), name: r.name || '', key });
    }
    const people = [...byEmail.values()];
    if (!people.length) return send(res, 200, { sent: 0, recipients: 0 });

    /* --- 送る ------------------------------------------------------------ */
    const origin   = env('SITE_URL') || 'https://www.asiansocials.nl';
    const calendar = googleCalendarUrl(ev, origin);
    const subject  = 'Reminder: ' + (ev.title || 'our next meetup') + ' — ' + longDate(ev.date);

    const result = await sendMailBatch(people.map(p => ({
      to: p.email,
      subject,
      html: reminderHTML({
        ev, name: p.name, calendar, origin,
        ticket: ticketBy.get(p.key) || null
      })
    })));

    return send(res, 200, { sent: result.sent || people.length, recipients: people.length });
  } catch (err) {
    console.error('reminder failed:', err.message);
    return send(res, 500, { error: 'reminder_failed', message: err.message });
  }
}

/* --- 日付まわり ---------------------------------------------------------
   イベントの時刻は現地の壁掛け時計の時刻です。ctz を付けて渡せば
   Google 側が解釈してくれるので、こちらで時差を計算しません。 */

const TZ = 'Europe/Amsterdam';

/* ドメインを www.symarch-llc.com から www.asiansocials.nl へ移した時刻。
   これより前に発行したチケットのメールには、もう開けない住所が
   入っています。その人にだけ、住所が変わった旨を添えます。

   古いチケットが全部使われたら、この定数と
   reminderHTML の moved 分岐は消して構いません。 */
const MOVED_AT = Date.parse('2026-11-07T17:00:00Z');

function issuedBeforeMove(createdAt) {
  const t = Date.parse(createdAt || '');
  return !isNaN(t) && t < MOVED_AT;
}

function longDate(date) {
  if (!date) return '';
  const d = new Date(date + 'T12:00:00Z');
  if (isNaN(d)) return date;
  return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
}

function plusTwoHours(hm) {
  const [h, m] = String(hm || '19:00').split(':').map(Number);
  return String((h + 2) % 24).padStart(2, '0') + ':' + String(m || 0).padStart(2, '0');
}

function stamp(date, hm) {
  return String(date).replace(/-/g, '') + 'T' + String(hm).replace(':', '') + '00';
}

/* 日をまたぐ回の終わりは翌日の日付です */
function endDay(date, start, end) {
  if (String(end) > String(start)) return date;
  return new Date(Date.parse(date + 'T00:00:00Z') + 86400e3).toISOString().slice(0, 10);
}

function googleCalendarUrl(ev, origin) {
  const start = ev.start_time || '19:00';
  const end   = ev.end_time || plusTwoHours(start);
  const price = priceFor(ev, 'guest');
  const p = new URLSearchParams({
    action: 'TEMPLATE',
    text: (ev.title || '') + ' | Asian Socials',
    dates: stamp(ev.date, start) + '/' + stamp(endDay(ev.date, start, end), end),
    ctz: TZ,
    details: [
      mdPlain(ev.description),
      '',
      'Venue: ' + (ev.venue || ''),
      ev.address ? 'Address: ' + ev.address : '',
      'Price: ' + priceLabel(price.cents, ev.currency || 'EUR'),
      '',
      'Hosted by Asian Socials · info@asiansocials.nl'
    ].filter(Boolean).join('\n'),
    location: [ev.venue, ev.address].filter(Boolean).join(', '),
    sprop: 'website:' + origin
  });
  return 'https://calendar.google.com/calendar/render?' + p.toString();
}

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function reminderHTML({ ev, name, calendar, origin, ticket }) {
  const first = String(name || '').split(' ')[0] || 'there';
  const when  = [longDate(ev.date),
                 [ev.start_time, ev.end_time].filter(Boolean).join('–')]
                  .filter(Boolean).join(' · ');
  const price = priceFor(ev, 'guest');

  return `
  <div style="margin:0;padding:32px 12px;background:#f2ece3;font-family:Helvetica,Arial,sans-serif">
    <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"
           style="width:600px;max-width:100%;margin:0 auto;background:#faf7f2">
      <tr><td style="padding:30px 32px 0">
        <div style="font-size:11px;font-weight:bold;letter-spacing:2.4px;text-transform:uppercase;color:#c10e2e">
          Coming up</div>
        <h1 style="margin:16px 0 0;font-size:34px;line-height:1.1;color:#0e0b14">See you soon, ${esc(first)}.</h1>
        <p style="margin:18px 0 0;font-size:16px;line-height:1.6;color:#3a3348">
          Just a quick reminder about ${esc(ev.title || 'our next meetup')}.</p>
      </td></tr>

      <tr><td style="padding:26px 32px 0">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
               style="font-size:15px;color:#0e0b14">
          <tr><td style="padding:11px 0;border-top:1px solid #ddd5c8;width:96px;font-size:10px;
                         letter-spacing:1.8px;text-transform:uppercase;color:#7a7288">When</td>
              <td style="padding:11px 0;border-top:1px solid #ddd5c8">${esc(when)}</td></tr>
          <tr><td style="padding:11px 0;border-top:1px solid #ddd5c8;font-size:10px;
                         letter-spacing:1.8px;text-transform:uppercase;color:#7a7288">Where</td>
              <td style="padding:11px 0;border-top:1px solid #ddd5c8">${esc(ev.venue || '')}${ev.address ? ', ' + esc(ev.address) : ''}</td></tr>
          <tr><td style="padding:11px 0;border-top:1px solid #ddd5c8;border-bottom:1px solid #ddd5c8;
                         font-size:10px;letter-spacing:1.8px;text-transform:uppercase;color:#7a7288">Tickets</td>
              <td style="padding:11px 0;border-top:1px solid #ddd5c8;border-bottom:1px solid #ddd5c8">
                ${esc(priceLabel(price.cents, ev.currency || 'EUR'))}</td></tr>
        </table>
      </td></tr>

      ${ticket ? `
      <tr><td style="padding:26px 32px 0">
        ${ticket.moved ? `
        <p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#3a3348">
          We have moved to a new address while renovating the site:
          <strong style="color:#0e0b14">asiansocials.nl</strong>.
          The ticket link in your old confirmation email no longer opens &mdash;
          please use this one instead. It is the same ticket.</p>` : ''}
        <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
          <td bgcolor="#0e0b14" style="padding:0">
            <a href="${origin}/ticket.html#${esc(ticket.secret)}"
               style="display:inline-block;padding:15px 30px;color:#fff;text-decoration:none;
                      font-size:14px;font-weight:bold">Open your ticket</a>
          </td>
        </tr></table>
      </td></tr>` : ''}

      <tr><td style="padding:26px 32px 0">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
          <td bgcolor="#c10e2e" style="padding:0">
            <a href="${calendar}"
               style="display:inline-block;padding:15px 30px;color:#fff;text-decoration:none;
                      font-size:14px;font-weight:bold">Add to Google Calendar</a>
          </td>
        </tr></table>
      </td></tr>

      <tr><td style="padding:30px 32px 34px">
        <p style="margin:0;font-size:16px;line-height:1.6;color:#3a3348">
          Can't make it any more? Just reply to this email so we can free up your spot.</p>
        <p style="margin:22px 0 0;font-size:16px;color:#3a3348">
          See you in Rotterdam,<br><strong style="color:#0e0b14">Asian Socials</strong></p>
        <p style="margin:20px 0 0;font-size:12px;color:#9a93a6">
          <a href="${origin}" style="color:#9a93a6">${esc(String(origin).replace(/^https?:\/\//, ''))}</a></p>
      </td></tr>
    </table>
  </div>`;
}
