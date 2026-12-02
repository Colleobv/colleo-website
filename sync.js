/* Colleo — voortgang per account.
   Ingelogde cursist: de middleware zet window.__COLLEO klaar (naam, keuze, toegang en bewaarde voortgang).
   Dit script zet die voortgang klaar voor de pagina en stuurt elke wijziging terug naar de server (/api/data),
   zodat de voortgang op elk toestel dezelfde is.
   Demo (window.__COLLEO_DEMO): voorbeeldgegevens enkel in het geheugen; niets wordt bewaard. */
(function () {
  var C = window.__COLLEO, DEMO = window.__COLLEO_DEMO;
  if (!C && !DEMO) return;
  var EIGEN = /^(colleo_progress_v1|colleo_auth_v1|colleo_mod3_[a-z0-9_-]+)$/i;
  var proto = Storage.prototype, oSet = proto.setItem, oGet = proto.getItem, oDel = proto.removeItem;

  if (DEMO) {
    var mem = {
      colleo_auth_v1: JSON.stringify({ name: "An Peeters", email: "", riziv: "5-12345-67-527" }),
      colleo_progress_v1: JSON.stringify({ sessions: { 1: { status: "done" }, 2: { status: "done" }, 3: { status: "busy" } }, checks: { verbetertraject: true }, counts: { patienten: 6 } }),
    };
    proto.getItem = function (k) { return this === window.localStorage && EIGEN.test(k) ? (k in mem ? mem[k] : null) : oGet.call(this, k); };
    proto.setItem = function (k, v) { if (this === window.localStorage && EIGEN.test(k)) { mem[k] = String(v); return; } oSet.call(this, k, v); };
    proto.removeItem = function (k) { if (this === window.localStorage && EIGEN.test(k)) { delete mem[k]; return; } oDel.call(this, k); };
    document.addEventListener("DOMContentLoaded", function () {
      document.body.classList.add("demo");
      var st = document.createElement("style");
      st.textContent =
        "body.demo main{pointer-events:none;user-select:none}" +
        "body.demo .plan-more,body.demo #handleidingen,body.demo #certCard,body.demo .ptop-nav,body.demo #logout,body.demo .user-chip .rz{display:none!important}" +
        "body.demo .sess-list>*:nth-child(n+4){display:none}" +
        ".demo-band{position:sticky;top:0;z-index:50;background:#1e2d4a;color:#fff;text-align:center;padding:12px 16px;font:500 15px/1.4 'Hanken Grotesk',system-ui,sans-serif}" +
        ".demo-band a{color:#3ecfb2;font-weight:600;margin-left:10px;white-space:nowrap}";
      document.head.appendChild(st);
      var b = document.createElement("div");
      b.className = "demo-band";
      b.innerHTML = "Dit is een voorbeeld van het cursistenportaal. Na je inschrijving volg je hier je eigen traject. <a href='/#voordeel'>Schrijf je in</a><a href='/login'>Inloggen</a>";
      document.body.insertBefore(b, document.body.firstChild);
    });
    return;
  }

  // ---- ingelogde cursist ----
  try {
    // ander account op dit toestel? Eerst de lokale voortgang van de vorige gebruiker wissen.
    if (oGet.call(localStorage, "colleo_owner") !== C.email) {
      for (var i = localStorage.length - 1; i >= 0; i--) { var k = localStorage.key(i); if (EIGEN.test(k)) oDel.call(localStorage, k); }
      oSet.call(localStorage, "colleo_owner", C.email);
    }
    // voortgang van de server klaarzetten (server is de bron)
    Object.keys(C.data || {}).forEach(function (k) { if (EIGEN.test(k) && C.data[k] != null) oSet.call(localStorage, k, C.data[k]); });
    // naam, e-mail en RIZIV komen uit de inschrijving; eigen voorkeuren uit het profiel blijven behouden
    var au = {}; try { au = JSON.parse(oGet.call(localStorage, "colleo_auth_v1")) || {}; } catch (e) {}
    au.name = au.name && au.name !== "Cursist" ? au.name : (C.naam || "Cursist");
    au.email = C.email; au.riziv = C.riziv || au.riziv || "";
    oSet.call(localStorage, "colleo_auth_v1", JSON.stringify(au));
  } catch (e) {}

  var wachtrij = {}, timer = null;
  function verstuur(blijf) {
    timer = null;
    var items = Object.keys(wachtrij).map(function (k) { return { sleutel: k, waarde: wachtrij[k] }; });
    wachtrij = {};
    if (!items.length) return;
    fetch("/api/data", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: items }), keepalive: !!blijf, credentials: "same-origin" }).catch(function () {});
  }
  function zet(k, v) { wachtrij[k] = v; if (!timer) timer = setTimeout(verstuur, 800); }
  proto.setItem = function (k, v) { oSet.call(this, k, v); if (this === window.localStorage && EIGEN.test(k)) zet(k, String(v)); };
  proto.removeItem = function (k) { oDel.call(this, k); if (this === window.localStorage && EIGEN.test(k)) zet(k, null); };
  window.addEventListener("pagehide", function () { if (timer) { clearTimeout(timer); verstuur(true); } });

  // uitloggen = ook de sessie op de server beëindigen
  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("#logout,[data-logout]");
    if (!t) return;
    e.preventDefault(); e.stopImmediatePropagation();
    verstuur(true);
    location.href = "/api/logout";
  }, true);
})();
