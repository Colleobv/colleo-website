// GET  /api/beheer            — alle inschrijvingen + totalen (enkel beheer)
// POST /api/beheer {id, status?, opmerking?} — status of notitie aanpassen
//   status "betaald" geeft toegang tot de gekozen e-learnings en mailt een inloglink; "geannuleerd" neemt de toegang weg.
// POST /api/beheer {id, actie: "feedbackverwijder"} — één feedbackantwoord definitief verwijderen
// POST /api/beheer {id, actie: "inloglink"} — maakt een inloglink (7 dagen geldig) om zelf door te sturen
import { webinarLinks, geldigeLink } from "./_app.js";
import { appDb, json, isAdmin, sameOrigin, clean, adminEmail, OPLEIDINGEN, ELEARNINGS, SESSIES, VORMEN, PRIJS, geefToegang, neemToegangWeg, maakInloglink } from "./_app.js";
import { stuurMail, inlogMail, mailKlaar } from "./_mail.js";
import { voorbeeldHerinnering } from "./_herinnering.js";
import { naBetaling, maakFactuur, billitKlaar, mollieKlaar, overschrijvingKlaar, controleerOverschrijvingen, koppelBillitMelding } from "./_betaling.js";

const STATUSSEN = ["nieuw", "betaald", "geannuleerd"];

export async function onRequestGet({ request, env }) {
  if (!(await isAdmin(request, env))) return json({ error: "auth" }, 401);
  const d = await appDb(env);
  if (!d) return json({ error: "no_db", message: "De database (STATS_DB) is niet gekoppeld." }, 503);
  const { results } = await d.prepare(`SELECT * FROM inschrijving ORDER BY ts DESC LIMIT 5000`).all();
  const { results: toegang } = await d.prepare(`SELECT email, item, tot, inschrijving_id FROM toegang`).all();
  const links = await webinarLinks(d);
  const { results: fb } = await d.prepare(`SELECT * FROM feedback ORDER BY ts DESC LIMIT 2000`).all();
  const feedback = (fb || []).map((r) => { let a = {}; try { a = JSON.parse(r.antwoorden); } catch {} return { ...r, antwoorden: a }; });
  return json({ opleidingen: OPLEIDINGEN, elearnings: ELEARNINGS, sessies: SESSIES, vormen: VORMEN, prijzen: PRIJS, statussen: STATUSSEN, inschrijvingen: results || [], toegang: toegang || [], feedback, webinarlinks: links, mail: mailKlaar(env), mollie: mollieKlaar(env), billit: billitKlaar(env), overschrijving: overschrijvingKlaar(env) });
}

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ error: "origin" }, 403);
  if (!(await isAdmin(request, env))) return json({ error: "auth" }, 401);
  const d = await appDb(env);
  if (!d) return json({ error: "no_db" }, 503);
  let b = {};
  try { b = await request.json(); } catch { return json({ error: "body" }, 400); }
  if (b.actie === "feedbackverwijder") {
    await d.prepare(`DELETE FROM feedback WHERE id = ?`).bind(String(b.id || "")).run();
    return json({ ok: true });
  }
  if (b.actie === "testmail") {
    const to = adminEmail(env);
    if (!mailKlaar(env)) return json({ ok: false, reden: "De mailinstellingen (SMTP_HOST, SMTP_USER, SMTP_PASS) zijn niet volledig." });
    const link = new URL("/login", request.url).toString();
    const r = await stuurMail(env, { to, ...inlogMail({ voornaam: "Koen", link, welkom: true, items: [OPLEIDINGEN.jaartraject.naam, "E-learning: " + ELEARNINGS.voeding.naam] }) });
    return json({ ...r, to });
  }
  if (b.actie === "webinarlinks") {
    const fout = [];
    for (const nr of Object.keys(SESSIES)) {
      const v = String((b.links || {})[nr] || "").trim();
      if (!v) { await d.prepare(`DELETE FROM webinar_link WHERE sessie = ?`).bind(nr).run(); continue; }
      const url = geldigeLink(v);
      if (!url) { fout.push(SESSIES[nr].naam); continue; }
      await d.prepare(`INSERT INTO webinar_link (sessie, url, ts) VALUES (?1, ?2, ?3) ON CONFLICT(sessie) DO UPDATE SET url = excluded.url, ts = excluded.ts`).bind(nr, url, Date.now()).run();
    }
    return json({ ok: !fout.length, fout, webinarlinks: await webinarLinks(d) });
  }
  if (b.actie === "testherinnering") {
    const to = adminEmail(env);
    if (!mailKlaar(env)) return json({ ok: false, reden: "De mailinstellingen zijn niet volledig." });
    try { return json({ ...(await stuurMail(env, { to, ...voorbeeldHerinnering(String(b.sessie || "1"), !!b.online) })), to }); }
    catch (e) { return json({ ok: false, reden: "Versturen lukte niet (" + e.message + ").", to }); }
  }
  if (b.actie === "controleer") {
    if (!billitKlaar(env)) return json({ ok: false, fout: "Billit is nog niet gekoppeld." });
    return json({ ok: true, ...(await controleerOverschrijvingen(env, d, request)) });
  }
  if (b.actie === "billitmelding") {
    if (!billitKlaar(env)) return json({ ok: false, fout: "Billit is nog niet gekoppeld." });
    try { return json({ ok: true, antwoord: await koppelBillitMelding(env, request) }); } catch (e) { return json({ ok: false, fout: e.message }); }
  }
  const id = String(b.id || "");
  if (!id) return json({ error: "id" }, 400);
  if (b.actie === "factuur") {
    if (!billitKlaar(env)) return json({ ok: false, fout: "Billit is nog niet gekoppeld (BILLIT_API_KEY en BILLIT_PARTY_ID)." });
    const row = await d.prepare(`SELECT * FROM inschrijving WHERE id = ?`).bind(id).first();
    if (!row) return json({ error: "onbekend" }, 404);
    if (row.factuur_id) return json({ ok: false, fout: "Er bestaat al een factuur (Billit " + row.factuur_id + ")." });
    return json({ factuur: await maakFactuur(env, d, row), inschrijving: await d.prepare(`SELECT * FROM inschrijving WHERE id = ?`).bind(id).first() });
  }
  if (b.actie === "verwijder") {
    // Definitief verwijderen (bv. testinschrijvingen): inschrijving, toegang en verstuurde herinneringen.
    const row = await d.prepare(`SELECT email FROM inschrijving WHERE id = ?`).bind(id).first();
    if (!row) return json({ error: "onbekend" }, 404);
    await d.batch([
      d.prepare(`DELETE FROM toegang WHERE inschrijving_id = ?`).bind(id),
      d.prepare(`DELETE FROM herinnering WHERE inschrijving_id = ?`).bind(id),
      d.prepare(`DELETE FROM inschrijving WHERE id = ?`).bind(id),
    ]);
    return json({ ok: true });
  }
  if (b.actie === "inloglink") {
    const row = await d.prepare(`SELECT email, status FROM inschrijving WHERE id = ?`).bind(id).first();
    if (!row) return json({ error: "onbekend" }, 404);
    return json({ ok: true, link: await maakInloglink(d, request, row.email, 7 * 24 * 60, true) });
  }
  const voor = await d.prepare(`SELECT status FROM inschrijving WHERE id = ?`).bind(id).first();
  const sets = [], args = [];
  if (b.status !== undefined) {
    if (!STATUSSEN.includes(b.status)) return json({ error: "status" }, 400);
    sets.push("status = ?"); args.push(b.status);
  }
  if (b.opmerking !== undefined) { sets.push("opmerking = ?"); args.push(clean(b.opmerking, 1000) || null); }
  if (!sets.length) return json({ error: "niets" }, 400);
  sets.push("gewijzigd = ?"); args.push(Date.now());
  const res = await d.prepare(`UPDATE inschrijving SET ${sets.join(", ")} WHERE id = ?`).bind(...args, id).run();
  if (!res.meta?.changes) return json({ error: "onbekend" }, 404);
  const row = await d.prepare(`SELECT * FROM inschrijving WHERE id = ?`).bind(id).first();
  let mail = null;
  let factuur = null;
  if (b.status === "betaald" && voor?.status !== "betaald") {
    // Manueel op "Betaald" (bv. overschrijving): toegang + welkomstmail; factuur enkel als je dat aanvinkt.
    const r = await naBetaling(env, d, request, row, { factuur: !!b.factuur });
    mail = r.mail; factuur = r.factuur;
  } else if (b.status && b.status !== "betaald" && voor?.status === "betaald") {
    await neemToegangWeg(d, id);
  }
  return json({ ok: true, inschrijving: await d.prepare(`SELECT * FROM inschrijving WHERE id = ?`).bind(id).first(), mail, factuur });
}
