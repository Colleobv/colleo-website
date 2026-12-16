/* Colleo — losse aankoop (e-learning of live opleiding).
   Gebruik: <button data-koop="elearning-finance" data-naam="..." data-prijs="95">  of  data-koop="sessie-2".
   Bij een live opleiding kiest de koper fysiek of webinar. De prijs wordt op de server bepaald. */
(function () {
  var css = '' +
    '.kp-back{position:fixed;inset:0;z-index:1000;background:rgba(15,22,36,.55);display:grid;place-items:center;padding:16px;overflow:auto}' +
    '.kp{position:relative;width:100%;max-width:520px;background:var(--surface,#fff);color:var(--ink,#1b2436);border-radius:22px;padding:30px 26px;box-shadow:0 30px 70px -30px rgba(27,36,54,.5);font-family:var(--font-body,"Hanken Grotesk",system-ui,sans-serif)}' +
    '.kp h3{font-family:var(--font-display,Georgia,serif);font-size:1.5rem;margin:0 0 4px;color:var(--navy,#1e2d4a)}' +
    '.kp .kp-sub{color:var(--muted,#5b6577);margin:0 0 16px;font-size:.95rem}' +
    '.kp .kp-x{position:absolute;top:14px;right:14px;border:0;background:transparent;font-size:24px;cursor:pointer;color:var(--muted,#5b6577)}' +
    '.kp label{display:block;font-weight:600;font-size:.88rem;margin:12px 0 5px}' +
    '.kp input{width:100%;box-sizing:border-box;font:inherit;font-size:16px;padding:11px 12px;border-radius:12px;border:1px solid rgba(30,45,74,.18);background:transparent;color:inherit}' +
    '.kp .kp-row{display:grid;grid-template-columns:1fr 1fr;gap:10px}.kp .kp-row.pc{grid-template-columns:1fr 2fr}' +
    '.kp .kp-sec{margin:18px 0 2px;font-weight:700;font-size:.78rem;letter-spacing:.06em;text-transform:uppercase;color:var(--accent-ink,#0f5e50)}' +
    '.kp .kp-seg{display:flex;gap:8px;margin-top:8px}.kp .kp-seg button{flex:1;font:inherit;font-size:.92rem;padding:10px;border-radius:999px;border:1px solid rgba(30,45,74,.18);background:transparent;cursor:pointer;color:inherit}' +
    '.kp .kp-seg button.on{background:var(--navy,#1e2d4a);color:#fff;border-color:var(--navy,#1e2d4a)}' +
    '.kp .kp-err{color:#b42318;font-size:.85rem;margin-top:4px}' +
    '.kp .kp-sum{display:flex;justify-content:space-between;margin-top:18px;padding-top:14px;border-top:1px solid rgba(30,45,74,.12);font-weight:600}' +
    '.kp .kp-go{width:100%;margin-top:16px;font:inherit;font-weight:600;font-size:16px;padding:13px;border:0;border-radius:999px;background:var(--navy,#1e2d4a);color:#fff;cursor:pointer}' +
    '.kp .kp-go[disabled]{opacity:.6}.kp .kp-fine{font-size:.8rem;color:var(--muted,#5b6577);margin-top:12px;line-height:1.5}.kp .kp-fine a{color:inherit;text-decoration:underline}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  // Betaalwijzen (online via Bancontact en/of overschrijving), één keer opgehaald.
  var OPTIES = { online: false, overschrijving: false };
  fetch('/api/betaalopties').then(function (r) { return r.json(); }).then(function (o) { OPTIES = o; }).catch(function () {});

  function open(btn) {
    var code = btn.getAttribute('data-koop'), naam = btn.getAttribute('data-naam') || '', prijs = btn.getAttribute('data-prijs') || '';
    var sessie = /^sessie-/.test(code), enkelOnline = code === 'sessie-5', ftype = 'prive', vorm = enkelOnline ? 'online' : '', bw = OPTIES.online ? 'online' : 'overschrijving', ov = null;
    var back = document.createElement('div'); back.className = 'kp-back';
    function render(done) {
      back.innerHTML = '<div class="kp" role="dialog" aria-modal="true"><button class="kp-x" type="button" aria-label="Sluiten">×</button>' + (done
        ? '<h3>Bedankt!</h3><p class="kp-sub">' + (ov
            ? 'Schrijf het bedrag binnen ' + ov.dagen + ' dagen over met deze gegevens. Je krijgt ze ook per e-mail, samen met je factuur.</p><div class="kp-sum" style="display:block;line-height:1.8"><div>Bedrag: <b>' + esc(ov.bedrag) + '</b></div><div>Rekeningnummer: <b>' + esc(ov.iban) + '</b></div><div>Op naam van: <b>Colleo BV</b></div><div>Mededeling: <b>' + esc(ov.mededeling) + '</b></div></div><p class="kp-sub">Zodra je betaling binnen is'
            : 'We hebben je bestelling goed ontvangen. Je krijgt per e-mail de betaalinstructies. Zodra je betaling binnen is') +
          ', ontvang je een inloglink voor je eigen portaal' + (sessie ? ' en de praktische info voor de opleiding' : ' met je e-learning') + '.</p><button class="kp-go" type="button" data-close>Terug naar de site</button>'
        : '<h3>' + (sessie ? 'Inschrijven' : 'E-learning kopen') + '</h3><p class="kp-sub">' + esc(naam) + '</p><form novalidate>' +
          '<input name="website" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-9999px;width:1px;height:1px;opacity:0">' +
          (sessie && enkelOnline ? '<div class="kp-sec">Hoe volg je de opleiding?</div><p class="kp-fine">Deze opleiding gaat enkel online door, als live webinar. Je krijgt vooraf een link.</p>' : '') +
          (sessie && !enkelOnline ? '<div class="kp-sec">Hoe volg je de opleiding?</div><div class="kp-seg" data-vorm><button type="button" data-v="fysiek"' + (vorm === 'fysiek' ? ' class="on"' : '') + '>Fysiek in Putte</button><button type="button" data-v="online"' + (vorm === 'online' ? ' class="on"' : '') + '>Live online (webinar)</button></div><div class="kp-err" data-err="vorm"></div><p class="kp-fine" style="margin-top:8px">De fysieke plaatsen gaan eerst naar deelnemers van het jaartraject; vrije plaatsen worden toegekend volgens beschikbaarheid. We bevestigen je plaats per e-mail.</p>' : '') +
          '<div class="kp-sec">Jouw gegevens</div>' +
          '<div class="kp-row"><div><label>Voornaam</label><input name="voornaam" autocomplete="given-name" required><div class="kp-err" data-err="voornaam"></div></div><div><label>Achternaam</label><input name="achternaam" autocomplete="family-name" required><div class="kp-err" data-err="achternaam"></div></div></div>' +
          '<label>E-mailadres</label><input name="email" type="email" autocomplete="email" placeholder="jij@praktijk.be" required><div class="kp-err" data-err="email"></div>' +
          '<label>RIZIV-nummer</label><input name="riziv" inputmode="numeric" placeholder="5-12345-67-527" required><div class="kp-err" data-err="riziv"></div>' +
          '<label>Gsm-nummer</label><input name="telefoon" type="tel" autocomplete="tel" placeholder="0470 12 34 56" required><div class="kp-err" data-err="telefoon"></div>' +
          '<div class="kp-sec">Facturatie</div><div class="kp-seg" data-ftype><button type="button" data-v="prive" class="' + (ftype === 'prive' ? 'on' : '') + '">Op mijn naam</button><button type="button" data-v="onderneming" class="' + (ftype === 'onderneming' ? 'on' : '') + '">Op mijn onderneming</button></div>' +
          (ftype === 'onderneming' ? '<label>Naam onderneming</label><input name="bedrijf" autocomplete="organization"><div class="kp-err" data-err="bedrijf"></div><label>Ondernemingsnummer</label><input name="ondernemingsnr" placeholder="0123.456.749"><div class="kp-err" data-err="ondernemingsnr"></div>' : '') +
          '<label>Straat en nr.</label><input name="straat" autocomplete="street-address"><div class="kp-err" data-err="straat"></div>' +
          '<div class="kp-row pc"><div><label>Postcode</label><input name="postcode" inputmode="numeric" autocomplete="postal-code"><div class="kp-err" data-err="postcode"></div></div><div><label>Gemeente</label><input name="gemeente" autocomplete="address-level2"><div class="kp-err" data-err="gemeente"></div></div></div>' +
          (OPTIES.online && OPTIES.overschrijving ? '<div class="kp-sec">Betalen</div><div class="kp-seg" data-bw><button type="button" data-v="online"' + (bw === 'online' ? ' class="on"' : '') + '>Nu online (Bancontact)</button><button type="button" data-v="overschrijving"' + (bw === 'overschrijving' ? ' class="on"' : '') + '>Met overschrijving</button></div><p class="kp-fine" style="margin-top:8px">' + (bw === 'online' ? 'Je betaalt meteen veilig met Bancontact en krijgt direct toegang.' : 'Je krijgt de factuur en de betaalgegevens per e-mail. Na ontvangst van je betaling krijg je toegang.') + '</p>' : '') +
          '<div class="kp-sum"><span>' + (OPTIES.btw && OPTIES.btw.plichtig ? 'Totaal (incl. ' + OPTIES.btw.tarief + '% btw)' : 'Totaal (geen btw)') + '</span><span>€' + esc(OPTIES.btw && OPTIES.btw.plichtig ? (Number(prijs) * (100 + OPTIES.btw.tarief) / 100).toLocaleString('nl-BE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : prijs) + '</span></div><div class="kp-err" data-err="_"></div>' +
          '<button class="kp-go" type="submit">' + (OPTIES.online && bw === 'online' ? 'Bestellen en betalen' : 'Bestelling plaatsen') + '</button>' +
          '<p class="kp-fine">Door te bestellen ga je akkoord met onze <a href="voorwaarden.html" target="_blank">algemene voorwaarden</a>. Je gegevens gebruiken we enkel voor je bestelling, factuur en accreditatie (<a href="privacy.html" target="_blank">privacyverklaring</a>).</p></form>') + '</div>';
    }
    function keep() { var f = back.querySelector('form'); var o = {}; if (f) new FormData(f).forEach(function (v, k) { o[k] = v; }); return o; }
    function restore(o) { var f = back.querySelector('form'); if (!f) return; Object.keys(o).forEach(function (k) { if (f.elements[k]) f.elements[k].value = o[k]; }); }
    function close() { back.remove(); document.removeEventListener('keydown', onKey); }
    function onKey(e) { if (e.key === 'Escape') close(); }
    render(false);
    document.body.appendChild(back); document.addEventListener('keydown', onKey);
    back.addEventListener('mousedown', function (e) { if (e.target === back) close(); });
    back.addEventListener('click', function (e) {
      if (e.target.closest('.kp-x,[data-close]')) return close();
      var b = e.target.closest('[data-ftype] button,[data-vorm] button,[data-bw] button');
      if (b) { var o = keep(), p = b.parentNode; if (p.hasAttribute('data-ftype')) ftype = b.getAttribute('data-v'); else if (p.hasAttribute('data-bw')) bw = b.getAttribute('data-v'); else vorm = b.getAttribute('data-v'); render(false); restore(o); }
    });
    back.addEventListener('submit', function (e) {
      e.preventDefault();
      var data = keep(); data.opleiding = code; data.factuur_type = ftype; data.betaalwijze = bw; if (sessie) data.vorm = vorm;
      back.querySelectorAll('.kp-err').forEach(function (x) { x.textContent = ''; });
      var go = back.querySelector('.kp-go'); go.disabled = true;
      fetch('/api/inschrijving', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { r: r, j: j }; }); })
        .then(function (x) {
          if (x.r.status === 422 && x.j.errors) { Object.keys(x.j.errors).forEach(function (k) { var el = back.querySelector('[data-err="' + k + '"]'); if (el) el.textContent = x.j.errors[k]; }); go.disabled = false; return; }
          if (!x.r.ok) throw new Error();
          if (x.j.checkout) { window.location.href = x.j.checkout; return; }
          ov = x.j.overschrijving || null;
          render(true);
        })
        .catch(function () { back.querySelector('[data-err="_"]').textContent = 'Er ging iets mis. Probeer opnieuw of mail ons op info@colleo.be.'; go.disabled = false; });
    });
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-koop]');
    if (!b) return;
    e.preventDefault(); open(b);
  });
})();
