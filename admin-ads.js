/* =========================================================
   管理画面の Ads タブ（core.js と admin.js の後に読み込みます）
   登録・停止・削除と、広告ごとの表示回数／クリック回数の確認です。
   ========================================================= */

let ADS = [];
let AD_EDIT = null;   /* 編集中の広告。新規のときは null */

const AD_MAX_KB = 500;
const adTooBig = file => Boolean(file) && file.size > AD_MAX_KB * 1024;
const adTooBigText = file => 'This image is ' + Math.ceil(file.size / 1024) + ' KB. The limit is ' + AD_MAX_KB + ' KB.';

const AD_SIZE = {
  banner: 'Recommended 1200 × 300 px (4:1).',
  popup:  'Recommended 1080 × 1080 px (square) or 1080 × 1350 px.'
};

function adStatus(ad) {
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' });
  if (!ad.active) return 'Paused';
  if (ad.start_date && ad.start_date > today) return 'Scheduled';
  if (ad.end_date && ad.end_date < today) return 'Ended';
  return 'Live';
}

const adRate = (clicks, views) => views ? (clicks / views * 100).toFixed(1) + '%' : '—';

function adRowHTML(ad) {
  const status = adStatus(ad);
  const period = ad.start_date && ad.end_date ? ad.start_date + ' – ' + ad.end_date
    : ad.start_date ? 'From ' + ad.start_date
    : ad.end_date ? 'Until ' + ad.end_date
    : 'No end date';
  return `<div class="adrow">
    <img class="adrow__img" src="${esc(ad.image)}" alt="">
    <div class="adrow__body">
      <b>${esc(ad.advertiser)} <span class="pill${status === 'Live' ? ' pill--orange' : ''}">${status}</span></b>
      <small>${esc(period)}${ad.fee_memo ? ' · ' + esc(ad.fee_memo) : ''}</small>
      <small>${esc(ad.link)}</small>
      <div class="adrow__nums">
        <span><b>${ad.views}</b> views</span>
        <span><b>${ad.clicks}</b> clicks</span>
        <span><b>${adRate(ad.clicks, ad.views)}</b> click rate</span>
      </div>
      <div class="adrow__act">
        <button class="mini" type="button" data-ad-edit="${esc(ad.id)}">Edit</button>
        <button class="mini" type="button" data-ad-toggle="${esc(ad.id)}">${ad.active ? 'Pause' : 'Resume'}</button>
        <button class="mini mini--danger" type="button" data-ad-del="${esc(ad.id)}">Delete</button>
      </div>
    </div>
  </div>`;
}

function renderAds() {
  $('#adList').innerHTML = [['banner', 'Banners'], ['popup', 'Popups']].map(([slot, title]) => {
    const list = ADS.filter(a => a.slot === slot);
    return `<div class="admin-head"><h4>${title}</h4><span class="pill">${list.length}</span></div>` +
      (list.length ? list.map(adRowHTML).join('') : '<div class="empty">No ads yet.</div>');
  }).join('');
}

async function refreshAds() {
  try {
    const [rows, totals] = await Promise.all([
      sbSelect('ads', 'order=created_at.desc'),
      callRpc('ad_totals')
    ]);
    const byId = new Map((totals || []).map(t => [t.ad_id, t]));
    ADS = rows.map(a => Object.assign(a, {
      views:  Number((byId.get(a.id) || {}).views || 0),
      clicks: Number((byId.get(a.id) || {}).clicks || 0)
    }));
    renderAds();
  } catch (err) {
    $('#adList').innerHTML = '<div class="empty">Could not load ads.</div>';
    toast(err.message, true);
  }
}

function adFormOpen(ad) {
  AD_EDIT = ad || null;
  const form = $('#adForm');
  form.reset();
  if (ad) {
    $('#adName').value  = ad.advertiser;
    $('#adSlot').value  = ad.slot;
    $('#adLink').value  = ad.link;
    $('#adStart').value = ad.start_date || '';
    $('#adEnd').value   = ad.end_date || '';
    $('#adFee').value   = ad.fee_memo || '';
  }
  adHint();
  form.hidden = false;
  form.scrollIntoView({ block: 'nearest' });
}

function adHint() {
  $('#adImageHint').textContent = AD_SIZE[$('#adSlot').value] + ' Max ' + AD_MAX_KB + ' KB.' +
    (AD_EDIT ? ' Leave empty to keep the current image.' : '');
}

async function adSave(e) {
  e.preventDefault();
  const file = $('#adImage').files[0];
  const link = $('#adLink').value.trim();
  const start = $('#adStart').value, end = $('#adEnd').value;
  if (!$('#adName').value.trim()) return toast('Enter the advertiser name.', true);
  if (!/^https?:\/\/.+/i.test(link)) return toast('The link must start with https://', true);
  if (!file && !AD_EDIT) return toast('Choose an image.', true);
  if (adTooBig(file)) return toast(adTooBigText(file), true);
  if (start && end && end < start) return toast('The end date is before the start date.', true);

  const btn = $('#adSubmit');
  const was = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Saving…';
  try {
    const row = {
      advertiser: $('#adName').value.trim(),
      slot: $('#adSlot').value,
      image: file ? await uploadImage(file) : AD_EDIT.image,
      link,
      start_date: start || null,
      end_date: end || null,
      fee_memo: $('#adFee').value.trim() || null
    };
    if (AD_EDIT) await sbUpsert('ads', Object.assign({ id: AD_EDIT.id, active: AD_EDIT.active }, row));
    else await sbInsert('ads', row);
    $('#adForm').hidden = true;
    toast('Saved.');
    await refreshAds();
  } catch (err) {
    toast(err.message, true);
  } finally {
    btn.disabled = false; btn.textContent = was;
  }
}

async function adListClick(e) {
  const btn = e.target.closest('[data-ad-edit],[data-ad-toggle],[data-ad-del]');
  if (!btn) return;
  const { adEdit, adToggle, adDel } = btn.dataset;
  const ad = ADS.find(a => a.id === (adEdit || adToggle || adDel));
  if (!ad) return;
  if (adEdit) return adFormOpen(ad);
  if (adDel && !confirm(`Delete the ad from "${ad.advertiser}"?\n\nIts view and click counts are deleted too.`)) return;

  btn.disabled = true;
  try {
    if (adDel) await sbDelete('ads', ad.id);
    else {
      const { views, clicks, created_at, ...row } = ad;
      await sbUpsert('ads', Object.assign(row, { active: !ad.active }));
    }
    await refreshAds();
  } catch (err) {
    btn.disabled = false;
    toast(err.message, true);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  $('#adNew').addEventListener('click', () => adFormOpen(null));
  $('#adCancel').addEventListener('click', () => { $('#adForm').hidden = true; });
  $('#adSlot').addEventListener('change', adHint);
  /* 大きすぎる画像は、選んだ時点で知らせます */
  $('#adImage').addEventListener('change', e => {
    const file = e.target.files[0];
    if (adTooBig(file)) { toast(adTooBigText(file), true); e.target.value = ''; }
  });
  $('#adForm').addEventListener('submit', adSave);
  $('#adList').addEventListener('click', adListClick);
});
