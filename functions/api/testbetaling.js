// GET /api/testbetaling[?email=…] — enkel beheer: maakt een inschrijving "Testbetaling" van €1 en stuurt door naar Mollie.
// Zo test je de hele flow: betaling → melding van Mollie → status "betaald" → welkomstmail → factuur in Billit.
// Standaard op naam en adres van Colleo BV, met info@colleo.be als e-mailadres.
import { appDb, json, isAdmin, OPLEIDINGEN, clean, validEmail } from "./_app.js";
import { mollieKlaar, maakBetaling } from "./_betaling.js";

export async function onRequestGet({ request, env }) {
  if (!(await isAdmin(request, env))) return json({ error: "auth", message: "Log eerst in op /beheer met info@colleo.be." }, 401);
  if (!mollieKlaar(env)) return json({ error: "geen_mollie", message: "MOLLIE_API_KEY ontbreekt in Cloudflare." }, 503);
  const d = await appDb(env);
  if (!d) return json({ error: "no_db" }, 503);

  const q = clean(new URL(request.url).searchParams.get("email"), 160).toLowerCase();
  const email = validEmail(q) ? q : "info@colleo.be";
  const id = crypto.randomUUID();
  await d.prepare(
    `INSERT INTO inschrijving (id, ts, opleiding, voornaam, achternaam, email, factuur_type, bedrijf, straat, postcode, gemeente, land, bedrag, status, opmerking, betaalwijze)
     VALUES (?1,?2,'testbetaling','Test','Colleo',?3,'prive',NULL,'Weidestraat 36','2600','Antwerpen','België',?4,'nieuw','Testbetaling €1 (controle betaalflow)','online')`
  ).bind(id, Date.now(), email, OPLEIDINGEN.testbetaling.prijs * 100).run();
  const row = await d.prepare(`SELECT * FROM inschrijving WHERE id = ?`).bind(id).first();
  try {
    const checkout = await maakBetaling(env, d, request, row);
    if (!checkout) return json({ error: "geen_link" }, 502);
    return Response.redirect(checkout, 302);
  } catch (e) {
    await d.prepare(`UPDATE inschrijving SET opmerking = ? WHERE id = ?`).bind(`Testbetaling mislukt: ${String(e.message).slice(0, 200)}`, id).run();
    return json({ error: "mollie", message: e.message }, 502);
  }
}
