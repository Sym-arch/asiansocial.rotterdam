/* =========================================================
   ヘッダーの最初の表示（</header> のすぐ後で読み込みます）

   ページを移るたびにヘッダーは描き直されます。本体の core.js を待つと、
   一瞬「ログイン前」の形が見えるので、この端末の記録だけで先に整えます。
   通信はしません。中身は後から core.js が入れます。
   ========================================================= */
(function () {
  try {
    var read = function (n) { return JSON.parse(localStorage.getItem('asr.' + n) || 'null'); };
    var session = read('session');
    var host = document.querySelector('.header__inner');
    if (!session || !session.access_token || !host || document.querySelector('.nav--admin')) return;
    document.documentElement.classList.add('is-in');
    var me = read('me');
    var menu = document.createElement('div');
    menu.className = 'usermenu';
    menu.innerHTML = '<button class="usermenu__btn" type="button" aria-haspopup="true" aria-expanded="false" aria-label="Account"></button>' +
                     '<div class="usermenu__panel" hidden></div>';
    menu.firstChild.textContent = me && me.email === session.email ? me.initials : '';
    host.appendChild(menu);
  } catch (e) { /* 読めなければ、core.js が後から整えます */ }
})();
