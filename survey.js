/* =========================================================
   アンケート（survey.html）。core.js が必要です。
   答え → 会員登録（またはサインイン）→ 送信 の順です。
   最初にログインを求めると、広告から来た人はそこで離れてしまいます。
   回答は途中の分もこの端末に控えるので、Google へ行って戻っても消えません。
   ========================================================= */

const SURVEY_ID = '2027-01';
const SURVEY_CLOSES = new Date('2027-02-01T00:00:00+01:00');

/* [項目, 形, 選択肢]。言葉は i18n.js の survey.q.* と survey.o.* にあります */
const SURVEY_Q = [
  ['interests', 'multi', SURVEY_OPTIONS.interests],
  ['wish', 'text'],
  ['reasons', 'multi', SURVEY_OPTIONS.reasons],
  ['birthdate', 'date'],
  ['gender', 'one', SURVEY_OPTIONS.gender],
  ['nationality', 'country'],
  ['city', 'one', CITY_CODES],
  ['occupation', 'one', SURVEY_OPTIONS.occupation],
  ['heard', 'one', SURVEY_OPTIONS.heard]
];

const draft = () => DB.get('survey', {});
/* 「送る」を押してから30分以内だけ、サインイン後に自動で送ります。
   登録をやめた人が、後日いきなりこのページへ連れてこられないようにです */
const pending = () => Date.now() - DB.get('surveyPending', 0) < 30 * 60000;
const optionLabel = (q, v) => t(q === 'city' ? 'profile.city.' + v : 'survey.o.' + q + '.' + v);

function questionHTML([key, type, options], i, value) {
  const title = `<span class="sv__n">${i + 1}</span> ${esc(t('survey.q.' + key))}`;
  if (type === 'multi' || type === 'one') {
    const picked = [].concat(value || []);
    return `<fieldset class="sv__q" data-q="${key}">
      <legend>${title}</legend>
      ${type === 'multi' ? `<p class="sv__hint">${esc(t('survey.multi'))}</p>` : ''}
      <div class="sv__chips">${options.map(v => `
        <label class="sv__chip"><input type="${type === 'multi' ? 'checkbox' : 'radio'}" name="sv-${key}" value="${v}"${picked.includes(v) ? ' checked' : ''}><span>${esc(optionLabel(key, v))}</span></label>`).join('')}
      </div>
    </fieldset>`;
  }
  const field =
    type === 'text' ? `<textarea id="sv-${key}" rows="4" maxlength="600" placeholder="${esc(t('survey.wishPh'))}">${esc(value || '')}</textarea>` :
    type === 'date' ? `<input id="sv-${key}" type="date" min="1900-01-01" max="${birthdateMax()}" value="${esc(value || '')}">` :
    `<select id="sv-${key}">${countryOptions(value || '')}</select>`;
  return `<div class="sv__q" data-q="${key}"><label class="sv__title" for="sv-${key}">${title}</label>
    <div class="field">${field}</div></div>`;
}

function readAnswers() {
  const out = {};
  SURVEY_Q.forEach(([key, type]) => {
    if (type === 'multi') out[key] = $$(`input[name="sv-${key}"]:checked`).map(x => x.value);
    else if (type === 'one') out[key] = ($(`input[name="sv-${key}"]:checked`) || {}).value || '';
    else out[key] = $('#sv-' + key).value.trim();
  });
  return out;
}

const missing = a => SURVEY_Q.map(q => q[0]).find(k => !a[k] || !a[k].length);

function doneHTML() {
  return `<div class="sv__done">
    <h2>${esc(t('survey.thanks'))}</h2>
    <p>${esc(t('survey.thanksBody'))}</p>
    <a class="btn btn--brand" href="events.html">${esc(t('survey.seeEvents'))}</a>
    <p><button type="button" class="linkish" id="svEdit">${esc(t('survey.edit'))}</button></p>
  </div>`;
}

let sending = false;
let editing = false;

async function sendSurvey() {
  if (sending) return;
  sending = true;
  const d = draft();
  const a = d.answers;
  try {
    await callRpc('survey_submit', {
      p_survey: SURVEY_ID,
      p_answers: { interests: a.interests, wish: a.wish, reasons: a.reasons,
                   gender: a.gender, occupation: a.occupation, heard: a.heard },
      p_source: d.source || '',
      p_nationality: a.nationality, p_city: a.city, p_birthdate: a.birthdate
    });
    DB.set('survey', {});
    DB.set('surveyPending', null);
    editing = false;
    closeMemberModal();
    track('survey_submit', { survey: SURVEY_ID });
    $('#surveyBody').innerHTML = doneHTML();
    wireDone();
    window.scrollTo(0, 0);
  } catch (err) {
    toast(err.message, true);
    DB.set('surveyPending', null);
    sending = false;
    return renderSurvey();
  }
  sending = false;
}

function wireDone() {
  $('#svEdit').addEventListener('click', () => { editing = true; renderSurvey(); });
}

let renderNo = 0;

async function renderSurvey() {
  const no = ++renderNo;
  const box = $('#surveyBody');
  if (new Date() >= SURVEY_CLOSES) {
    box.innerHTML = `<p class="sv__done">${esc(t('survey.closed'))}</p>`;
    return;
  }
  const d = draft();
  let saved = null, profile = {};
  if (isSignedIn()) {
    box.innerHTML = loadingHTML();
    await loadMember();
    profile = (MEMBER && MEMBER.profile) || {};
    try { saved = await callRpc('survey_mine', { p_survey: SURVEY_ID }); }
    catch (err) { console.warn('survey not loaded:', err.message); }
    /* 待っている間に描き直しや送信が始まっていたら、そちらに任せます */
    if (no !== renderNo || sending) return;
    /* 答えて「送る」まで進んだ人が、サインインして戻ってきたところです */
    if (pending() && d.answers && !missing(d.answers)) return sendSurvey();
    if (saved && !editing) { box.innerHTML = doneHTML(); wireDone(); return; }
  }
  const value = Object.assign(
    { nationality: profile.nationality, city: profile.city, birthdate: profile.birthdate },
    saved || {}, d.answers || {});

  box.innerHTML = `<form class="sv" id="svForm" novalidate>
    ${SURVEY_Q.map((q, i) => questionHTML(q, i, value[q[0]])).join('')}
    <p class="sv__prize">${esc(t('survey.prize'))}</p>
    ${consentHTML('svConsent', 'survey.consent')}
    <button class="btn btn--brand btn--block" type="submit">${esc(t('survey.send'))}</button>
    ${isSignedIn() ? '' : `<p class="sv__hint">${esc(t('survey.needAccount'))}</p>`}
  </form>`;

  const form = $('#svForm');
  const keep = () => DB.set('survey', Object.assign(draft(), { answers: readAnswers() }));
  form.addEventListener('change', keep);
  form.addEventListener('input', keep);
  form.addEventListener('submit', e => {
    e.preventDefault();
    keep();
    const gap = missing(readAnswers()) || (($('#sv-birthdate').value > birthdateMax()) && 'birthdate');
    if (gap) {
      toast(t(gap === 'birthdate' && $('#sv-birthdate').value ? 'profile.birthInvalid' : 'survey.missing'), true);
      $(`[data-q="${gap}"]`).scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (!$('#svConsent').checked) { toast(t('consent.err'), true); $('#svConsent').focus(); return; }
    DB.set('survey', Object.assign(draft(), { lang: uiLang() }));
    DB.set('surveyPending', Date.now());
    if (isSignedIn()) sendSurvey();
    else openMemberModal('create').then(() => { $('#memberTitle').textContent = t('survey.title'); });
  });
}

document.addEventListener('DOMContentLoaded', () => {
  if (onProxy()) { location.href = nativeUrl(currentLang()); return; }
  /* どのリンクから来たか（?src=instagram など）。Google から戻ると消えるので控えます */
  const src = new URLSearchParams(location.search).get('src');
  if (src) DB.set('survey', Object.assign(draft(), { source: src.slice(0, 40) }));

  initShell();
  renderSurvey();
  document.addEventListener('member:changed', () => {
    if (isSignedIn() && pending()) { closeMemberModal(); renderSurvey(); }
  });
});
