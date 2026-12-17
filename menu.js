/* Colleo — menu op één plek.
   Pas hier de links aan: ze verschijnen op elke pagina in het menu bovenaan (MENU) en in de footer (FOOTER).
   Pagina's laden dit script met <script src="/menu.js"></script> en hebben een lege
   <div class="nav-links"></div> en <div class="footer-links"></div>. Ook de menuknop op gsm zit hier. */
(function () {
  var MENU = [
    ['programma.html', 'Jaarprogramma'],
    ['opleidingen.html', 'Avondopleidingen'],
    ['elearnings.html', 'E-learnings'],
    ['over-ons.html', 'Over ons'],
    ['faq.html', 'FAQ'],
    ['contact.html', 'Contact']
  ];
  var FOOTER = MENU.concat([
    ['lesgever.html', 'Word lesgever'],
    ['login.html', 'Inloggen'],
    ['voorwaarden.html', 'Voorwaarden'],
    ['privacy.html', 'Privacy']
  ]);
  // Subpagina's die in het menu bij een hoofdpagina horen.
  var HOORT_BIJ = { 'elearning': 'elearnings', 'elearning-pijn': 'elearnings', 'elearning-finance': 'elearnings', 'elearning-voeding': 'elearnings' };

  var page = (location.pathname.split('/').pop() || 'index').replace(/\.html$/, '') || 'index';
  page = HOORT_BIJ[page] || page;

  function html(list, markActive) {
    return list.map(function (l) {
      var on = markActive && l[0].replace(/\.html$/, '') === page;
      return '<a href="' + l[0] + '"' + (on ? ' class="active" aria-current="page" style="color:var(--navy)"' : '') + '>' + l[1] + '</a>';
    }).join('');
  }
  // Op gsm verdwijnt de knop "Inloggen" bovenaan (te weinig plaats); daarom staat hij dan onderaan in het uitklapmenu.
  var NAV = html(MENU, true) + '<a href="login.html" class="nav-menu-login">Inloggen</a>', FOOT = html(FOOTER, false);

  function fill() {
    document.querySelectorAll('.nav-links').forEach(function (el) { if (el.getAttribute('data-menu') !== '1') { el.innerHTML = NAV; el.setAttribute('data-menu', '1'); } });
    document.querySelectorAll('.footer-links').forEach(function (el) { if (el.getAttribute('data-menu') !== '1') { el.innerHTML = FOOT; el.setAttribute('data-menu', '1'); } });
  }

  // Menuknop (hamburger) op kleine schermen.
  var ICON_OPEN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';
  var ICON_CLOSE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>';
  function burger() {
    var cta = document.querySelector('.nav .nav-cta');
    if (!cta || !document.querySelector('.nav .nav-links') || cta.querySelector('.nav-burger')) return;
    var b = document.createElement('button');
    b.className = 'nav-burger'; b.type = 'button'; b.setAttribute('aria-label', 'Menu openen'); b.innerHTML = ICON_OPEN;
    b.addEventListener('click', function () {
      var open = document.body.classList.toggle('menu-open');
      b.innerHTML = open ? ICON_CLOSE : ICON_OPEN; b.setAttribute('aria-label', open ? 'Menu sluiten' : 'Menu openen');
    });
    cta.appendChild(b);
  }
  document.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('.nav-links a')) document.body.classList.remove('menu-open');
  });

  // Wat extra ruimte tussen de menulinks en "Inloggen".
  var st = document.createElement('style');
  st.textContent = '@media (min-width: 861px) { .nav .nav-cta { margin-left: 12px; } }'
    + ' .nav-links a.nav-menu-login { display: none; }'
    + ' @media (max-width: 520px) { body.menu-open .nav-links a.nav-menu-login { display: block; font-weight: 600; color: var(--navy, #1e2d4a); border-top: 1px solid var(--hairline-soft, rgba(30,45,74,.12)); margin-top: 6px; padding-top: 14px; } }';
  document.head.appendChild(st);

  function run() { fill(); burger(); }
  run();
  // Pagina's die met React opgebouwd worden (zoals de homepagina) tekenen het menu later.
  new MutationObserver(run).observe(document.body, { childList: true, subtree: true });
})();

/* Btw-vermelding. Colleo valt onder de vrijstellingsregeling kleine ondernemingen (art. 56bis) tot de omzet €25.000 haalt;
   daarna zijn alle prijzen exclusief 21% btw. De server beslist (/api/betaalopties → btw.plichtig).
   Gebruik: <span data-btw="excl. btw">geen btw</span> — de inhoud geldt zonder btw, data-btw zodra Colleo btw-plichtig is. */
(function () {
  var plichtig = false;
  function apply(root) {
    if (!plichtig) return;
    (root || document).querySelectorAll('[data-btw]').forEach(function (el) {
      var t = el.getAttribute('data-btw');
      if (el.textContent !== t) el.textContent = t;
    });
  }
  window.COLLEO_BTW = fetch('/api/betaalopties').then(function (r) { return r.json(); })
    .then(function (o) { return (o && o.btw) || { plichtig: false, tarief: 21 }; })
    .catch(function () { return { plichtig: false, tarief: 21 }; });
  window.COLLEO_BTW.then(function (b) {
    plichtig = !!b.plichtig;
    if (!plichtig) return;
    apply();
    new MutationObserver(function () { apply(); }).observe(document.body, { childList: true, subtree: true });
  });
})();
