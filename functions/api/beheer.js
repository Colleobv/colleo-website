// GET  /api/beheer            — alle inschrijvingen + totalen (enkel beheer)
// POST /api/beheer {id, status?, opmerking?} — status of notitie aanpassen
//   status "betaald" geeft toegang tot de gekozen e-learnings en mailt een inloglink; "geannuleerd" neemt de toegang weg.
// POST /api/beheer {id, actie: "inloglink"} — maakt een inloglink (7 dagen geldig) om zelf door te sturen
import { appDb, json, isAdmin, sameOrigin, clean, adminEmail, OPLEIDINGEN, ELEARNINGS, SESSIES, VORMEN, PRIJS, geefToegang, neemToegangWeg, maakInloglink } from "./_app.js";
import { stuurMail, inlogMail, mailKlaar } from "./_mail.js";

const STATUSSEN = ["nieuw", "betaald", "geannuleerd"];

export async function onRequestGet({ request, env }) {
  if (!(await isAdmin(request, env))) return json({ error: "auth" }, 401);
  const d = await appDb(env);
  if (!d) return json({ error: "no_db", message: "De database (STATS_DB) is niet gekoppeld." }, 503);
  const { results } = await d.prepare(`SELECT * FROM inschrijving ORDER BY ts DESC LIMIT 5000`).all();
  const { results: toegang } = await d.prepare(`SELECT email, item, tot, inschrijving_id FROM toegang`).all();
  return json({ opleidingen: OPLEIDINGEN, elearnings: ELEARNINGS, sessies: SESSIES, vormen: VORMEN, prijzen: PRIJS, statussen: STATUSSEN, inschrijvingen: results || [], toegang: toegang || [], mail: mailKlaar(env) });
}

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ error: "origin" }, 403);
  if (!(await isAdmin(request, env))) return json({ error: "auth" }, 401);
  const d = await appDb(env);
  if (!d) return json({ error: "no_db" }, 503);
  let b = {};
  try { b = await request.json(); } catch { return json({ error: "body" }, 400); }
  if (b.actie === "testmail") {
    const to = adminEmail(env);
    if (!mailKlaar(env)) return json({ ok: false, reden: "De mailinstellingen (SMTP_HOST, SMTP_USER, SMTP_PASS) zijn niet volledig." });
    const link = new URL("/login", request.url).toString();
    const r = await stuurMail(env, { to, ...inlogMail({ voornaam: "Koen", link, welkom: true, items: [OPLEIDINGEN.jaartraject.naam, "E-learning: " + ELEARNINGS.voeding.naam] }) });
    return json({ ...r, to });
  }
  const id = String(b.id || "");
  if (!id) return json({ error: "id" }, 400);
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
  if (b.status === "betaald" && voor?.status !== "betaald") {
    const items = await geefToegang(d, row);
    if (mailKlaar(env)) {
      const link = await maakInloglink(d, request, row.email, 7 * 24 * 60, true);
      const namen = [OPLEIDINGEN[row.opleiding]?.naam, ...items.map((x) => "E-learning: " + ELEARNINGS[x].naam)].filter((v, i, a) => v && a.indexOf(v) === i);
      mail = await stuurMail(env, { to: row.email, ...inlogMail({ voornaam: row.voornaam, link, welkom: true, items: namen }) });
    }
  } else if (b.status && b.status !== "betaald" && voor?.status === "betaald") {
    await neemToegangWeg(d, id);
  }
  return json({ ok: true, inschrijving: row, mail });
}
