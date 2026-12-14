/* Colleo — fragmentspeler.
   Speelt één stuk (data-start tot data-end, in seconden) uit een lange YouTube-opname af,
   met een eigen tijdlijn die enkel dat stuk toont. De YouTube-tijdlijn is verborgen,
   zodat de cursist niet buiten het fragment kan spoelen. */
(function () {
  var apiKlaar = null;
  function laadApi() {
    if (apiKlaar) return apiKlaar;
    apiKlaar = new Promise(function (ok) {
      if (window.YT && window.YT.Player) return ok();
      var vorige = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = function () { if (vorige) vorige(); ok(); };
      var s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; document.head.appendChild(s);
    });
    return apiKlaar;
  }

  var css = document.createElement('style');
  css.textContent =
    '.fplayer{margin-top:22px;border-radius:18px;overflow:hidden;background:var(--navy,#1e2d4a);box-shadow:var(--shadow-md)}' +
    '.fplayer .video{margin:0;border-radius:0;box-shadow:none;position:relative}' +
    '.fplayer .video iframe,.fplayer .video>div{position:absolute;inset:0;width:100%;height:100%;border:0}' +
    '.fplayer .fklik{position:absolute;inset:0;z-index:2;cursor:pointer;background:transparent;border:0}' +
    '.fbar{display:flex;align-items:center;gap:12px;padding:10px 14px;color:#fff;font:600 13px/1 Inter,system-ui,sans-serif}' +
    '.fbar button{background:none;border:0;color:#fff;cursor:pointer;padding:4px;display:grid;place-items:center;border-radius:8px}' +
    '.fbar button:hover,.fbar button:focus-visible{background:rgba(255,255,255,.14)}' +
    '.fbar input[type=range]{flex:1;accent-color:var(--accent,#3fc6a8);height:4px;cursor:pointer}' +
    '.fbar .ft{font-variant-numeric:tabular-nums;white-space:nowrap;opacity:.9}' +
    '.fbar select{background:transparent;color:#fff;border:1px solid rgba(255,255,255,.3);border-radius:8px;padding:3px 4px;font:inherit}' +
    '.fbar select option{color:#000}' +
    '.fplayer:fullscreen{display:flex;flex-direction:column;border-radius:0}' +
    '.fplayer:fullscreen .video{flex:1;aspect-ratio:auto}';
  document.head.appendChild(css);

  var I = {
    play: '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>',
    pause: '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>',
    vol: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 9v6h4l5 4V5L8 9z" fill="currentColor"/><path d="M16 8.5a5 5 0 0 1 0 7"/></svg>',
    mute: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 9v6h4l5 4V5L8 9z" fill="currentColor"/><path d="M17 9l5 6M22 9l-5 6"/></svg>',
    full: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>'
  };
  function mmss(s) { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }

  function maakSpeler(b) {
    var start = +b.dataset.start, eind = +b.dataset.end, duur = eind - start;
    var wrap = document.createElement('div'); wrap.className = 'fplayer';
    wrap.innerHTML = '<div class="video"><div></div><button class="fklik" type="button" aria-label="Afspelen of pauzeren"></button></div>' +
      '<div class="fbar"><button class="fpp" type="button" aria-label="Pauzeren">' + I.pause + '</button>' +
      '<span class="ft">0:00 / ' + mmss(duur) + '</span>' +
      '<input type="range" min="0" max="' + duur + '" step="1" value="0" aria-label="Positie in het fragment">' +
      '<select aria-label="Snelheid"><option value="1">1×</option><option value="1.25">1,25×</option><option value="1.5">1,5×</option><option value="2">2×</option></select>' +
      '<button class="fvol" type="button" aria-label="Geluid uit">' + I.vol + '</button>' +
      '<button class="ffs" type="button" aria-label="Volledig scherm">' + I.full + '</button></div>';
    b.replaceWith(wrap);
    if (window.colleoTrack) window.colleoTrack('video', b.dataset.title);

    var el = wrap.querySelector('.video>div'), pp = wrap.querySelector('.fpp'), tijd = wrap.querySelector('.ft'),
      bal = wrap.querySelector('input'), snel = wrap.querySelector('select'), vol = wrap.querySelector('.fvol'),
      fs = wrap.querySelector('.ffs'), klik = wrap.querySelector('.fklik');
    var speler = null, sleept = false, klaar = false;

    laadApi().then(function () {
      speler = new YT.Player(el, {
        host: 'https://www.youtube-nocookie.com', videoId: b.dataset.yt,
        playerVars: { start: start, end: eind, autoplay: 1, controls: 0, rel: 0, modestbranding: 1, disablekb: 1, fs: 0, iv_load_policy: 3, playsinline: 1 },
        events: {
          onReady: function () { try { speler.getIframe().title = b.dataset.title; } catch (x) {} speler.playVideo(); },
          onStateChange: function (e) {
            var speelt = e.data === YT.PlayerState.PLAYING;
            pp.innerHTML = speelt ? I.pause : I.play; pp.setAttribute('aria-label', speelt ? 'Pauzeren' : 'Afspelen');
            if (e.data === YT.PlayerState.ENDED) einde();
          }
        }
      });
    });

    function einde() { klaar = true; speler.pauseVideo(); speler.seekTo(start, true); speler.pauseVideo(); bal.value = duur; toon(duur); }
    function toon(t) { tijd.textContent = mmss(t) + ' / ' + mmss(duur); }
    setInterval(function () {
      if (!speler || !speler.getCurrentTime || sleept) return;
      var t = speler.getCurrentTime() - start;
      if (t >= duur - 0.3 && speler.getPlayerState() === YT.PlayerState.PLAYING) return einde();
      if (t < -1) { speler.seekTo(start, true); t = 0; }
      if (!klaar) { bal.value = Math.max(0, t); toon(t); }
    }, 250);

    function wissel() {
      if (!speler || !speler.getPlayerState) return;
      if (speler.getPlayerState() === YT.PlayerState.PLAYING) speler.pauseVideo();
      else { if (klaar) { klaar = false; speler.seekTo(start, true); } speler.playVideo(); }
    }
    pp.addEventListener('click', wissel); klik.addEventListener('click', wissel);
    bal.addEventListener('input', function () { sleept = true; toon(+bal.value); });
    bal.addEventListener('change', function () { sleept = false; klaar = false; if (speler) speler.seekTo(start + +bal.value, true); });
    snel.addEventListener('change', function () { if (speler) speler.setPlaybackRate(+snel.value); });
    vol.addEventListener('click', function () {
      if (!speler) return;
      if (speler.isMuted()) { speler.unMute(); vol.innerHTML = I.vol; vol.setAttribute('aria-label', 'Geluid uit'); }
      else { speler.mute(); vol.innerHTML = I.mute; vol.setAttribute('aria-label', 'Geluid aan'); }
    });
    fs.addEventListener('click', function () {
      if (document.fullscreenElement) document.exitFullscreen(); else if (wrap.requestFullscreen) wrap.requestFullscreen();
    });
  }

  // Vangt de klik op het startbeeld op vóór de gewone YouTube-speler van de pagina.
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.video.facade');
    if (!b || !b.dataset.end || !b.dataset.start) return;
    e.stopImmediatePropagation(); e.preventDefault();
    maakSpeler(b);
  }, true);
})();
